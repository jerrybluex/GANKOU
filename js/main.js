/**
 * 阳逻港 4A 级数字孪生主渲染管线
 * 管线顺序：RenderPass -> GTAOPass (接触环境光遮蔽) -> UnrealBloomPass -> FilmicGradePass (CAS锐化+电影分色调色+暗角) -> OutputPass
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  function createFilmicGradeShader(THREE) {
    return {
      uniforms: {
        tDiffuse: { value: null },
        uResolution: { value: new THREE.Vector2(1920, 1080) },
        uContrast: { value: 1.07 },
        uSaturation: { value: 1.08 },
        uWarmth: { value: 0.03 },
        uVignette: { value: 0.14 },
        uSharpen: { value: 0.26 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uResolution;
        uniform float uContrast;
        uniform float uSaturation;
        uniform float uWarmth;
        uniform float uVignette;
        uniform float uSharpen;
        varying vec2 vUv;

        void main() {
          vec2 px = 1.0 / max(uResolution, vec2(1.0));
          vec4 base = texture2D(tDiffuse, vUv);
          vec3 c = base.rgb;

          // 5-tap Contrast Adaptive Sharpening (CAS 轻度锐化，突出钢索、瓦楞与栏杆微细节)
          if (uSharpen > 0.001) {
            vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb;
            vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
            vec3 e = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb;
            vec3 w = texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb;
            vec3 avg = (n + s + e + w) * 0.25;
            vec3 diff = c - avg;
            float edgeClamp = 1.0 - smoothstep(0.04, 0.24, length(diff));
            c += diff * uSharpen * edgeClamp;
          }

          // 电影感微对比度与饱和度调整
          c = max(vec3(0.0), (c - 0.5) * uContrast + 0.5);
          float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(luma), c, uSaturation);

          // 高光暖金 / 阴影冷蓝电影分离色调
          float hi = smoothstep(0.35, 0.95, luma);
          float lo = 1.0 - smoothstep(0.02, 0.45, luma);
          c += vec3(0.06, 0.03, -0.04) * uWarmth * hi;
          c += vec3(-0.02, 0.0, 0.035) * lo;

          // 轻度镜头暗角
          vec2 d = vUv - 0.5;
          float vig = 1.0 - dot(d, d) * uVignette * 1.65;
          c *= clamp(vig, 0.65, 1.0);

          gl_FragColor = vec4(max(c, vec3(0.0)), base.a);
        }
      `,
    };
  }

  function init() {
    const THREE = window.THREE;
    const OrbitControls = window.OrbitControls;
    const ThreePost = window.ThreePost;
    const CONFIG = window.PortTwin.CONFIG;

    if (!THREE || !OrbitControls) {
      throw new Error('Three.js 或 OrbitControls 未能正确挂载');
    }

    // 大气透视必须在任何材质首次编译之前安装（覆盖 ShaderChunk 的 fog 片段）
    if (window.PortTwin.Aerial) window.PortTwin.Aerial.install(THREE);

    const container = document.getElementById('viewport');
    const loadingEl = document.getElementById('loading-screen');
    const loadingStatus = document.getElementById('loading-status');
    if (loadingStatus) loadingStatus.textContent = '正在初始化港区监测三维场景与五区域测点...';

    const scene = new THREE.Scene();

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = CONFIG.ATMOSPHERES.day.exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const initCam = CONFIG.CAMERAS.overview;
    const camera = new THREE.PerspectiveCamera(initCam.fov, window.innerWidth / window.innerHeight, 1.0, 3200);
    camera.position.set(initCam.pos[0], initCam.pos[1], initCam.pos[2]);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(initCam.target[0], initCam.target[1], initCam.target[2]);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.minDistance = 22;
    controls.maxDistance = 740;
    controls.maxPolarAngle = Math.PI * 0.482;
    controls.update();

    const registry = {
      pickables: [],
      stsMap: new Map(),
      shipMap: new Map(),
      nightEmissives: [],
      nightSprites: [],
      volumetricCones: [],
      nightLights: [],
    };

    const env = window.PortTwin.Environment.createEnvironment(scene, renderer, registry);
    const infra = window.PortTwin.Infrastructure.buildInfrastructure(scene, registry);
    const yard = window.PortTwin.Yard.buildYard(scene, registry);
    const traffic = window.PortTwin.Traffic.buildTraffic(scene, registry);
    const cranes = window.PortTwin.Cranes.buildCranes(scene, registry);

    // 给全场景材质注入大气透视共享 uniform（高度雾 + 太阳前向散射）
    if (window.PortTwin.Aerial) window.PortTwin.Aerial.patchScene(scene);

    // 4A 级多重后期处理管线
    let composer = null;
    let gtaoPass = null;
    let bloomPass = null;
    let gradePass = null;
    let bloomEnabled = true;
    let highQuality = true;

    if (ThreePost && ThreePost.EffectComposer && ThreePost.RenderPass && ThreePost.UnrealBloomPass && ThreePost.OutputPass) {
      try {
        const samples = renderer.capabilities && renderer.capabilities.isWebGL2 ? 4 : 0;
        const rt = new THREE.WebGLRenderTarget(
          Math.floor(window.innerWidth * dpr),
          Math.floor(window.innerHeight * dpr),
          {
            type: THREE.HalfFloatType,
            samples,
          }
        );
        composer = new ThreePost.EffectComposer(renderer, rt);
        composer.setPixelRatio(dpr);
        composer.setSize(window.innerWidth, window.innerHeight);

        const renderPass = new ThreePost.RenderPass(scene, camera);
        composer.addPass(renderPass);

        // GTAOPass：集装箱缝隙、卡车底盘与高桩连接处实时环境光遮蔽
        if (ThreePost.GTAOPass) {
          try {
            gtaoPass = new ThreePost.GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
            gtaoPass.output = ThreePost.GTAOPass.OUTPUT.Default;
            gtaoPass.updateGtaoMaterial({
              radius: 1.4,
              distanceExponent: 2.0,
              thickness: 1.6,
              scale: 1.0,
              samples: 12,
              distanceFallOff: 1.0,
            });
            gtaoPass.blendIntensity = 0.9;
            // GTAO 的法线/深度预通道会把半透明物体（光晕 Sprite、体积光锥、水花、标线）也当实体渲染，
            // 在它们背后生成一圈方形暗斑。预通道里把这些"软"物体整体隐藏。
            const origOverride = typeof gtaoPass.overrideVisibility === 'function' ? gtaoPass.overrideVisibility.bind(gtaoPass) : null;
            const origRestore = typeof gtaoPass.restoreVisibility === 'function' ? gtaoPass.restoreVisibility.bind(gtaoPass) : null;
            if (origOverride && origRestore) {
              const hiddenSoft = [];
              gtaoPass.overrideVisibility = function () {
                origOverride();
                hiddenSoft.length = 0;
                this.scene.traverse((o) => {
                  if (!o.material || !o.visible) return;
                  const mats = Array.isArray(o.material) ? o.material : [o.material];
                  const soft = o.isSprite || mats.some((m) => m.transparent || m.depthWrite === false || m.blending === THREE.AdditiveBlending);
                  if (soft) {
                    o.visible = false;
                    hiddenSoft.push(o);
                  }
                });
              };
              gtaoPass.restoreVisibility = function () {
                for (const o of hiddenSoft) o.visible = true;
                hiddenSoft.length = 0;
                origRestore();
              };
            }
            composer.addPass(gtaoPass);
          } catch (gtaoErr) {
            console.warn('GTAOPass skipped:', gtaoErr);
            gtaoPass = null;
          }
        }

        bloomPass = new ThreePost.UnrealBloomPass(
          new THREE.Vector2(window.innerWidth, window.innerHeight),
          CONFIG.ATMOSPHERES.day.bloomStrength,
          0.42,
          CONFIG.ATMOSPHERES.day.bloomThreshold
        );
        composer.addPass(bloomPass);

        if (ThreePost.ShaderPass) {
          gradePass = new ThreePost.ShaderPass(createFilmicGradeShader(THREE));
          gradePass.uniforms.uResolution.value.set(window.innerWidth * dpr, window.innerHeight * dpr);
          composer.addPass(gradePass);
        }

        const outputPass = new ThreePost.OutputPass();
        composer.addPass(outputPass);
      } catch (postErr) {
        console.warn('EffectComposer init failed, falling back to direct render:', postErr);
        composer = null;
        gtaoPass = null;
        bloomPass = null;
        gradePass = null;
      }
    }

    function applyAtmosphere(mode) {
      env.setAtmosphere(mode);
      const preset = CONFIG.ATMOSPHERES[mode] || CONFIG.ATMOSPHERES.day;
      if (bloomPass) {
        bloomPass.strength = preset.bloomStrength;
        bloomPass.threshold = preset.bloomThreshold;
      }
      if (gradePass) {
        gradePass.uniforms.uContrast.value = preset.gradeContrast;
        gradePass.uniforms.uSaturation.value = preset.gradeSaturation;
        gradePass.uniforms.uWarmth.value = preset.gradeWarmth;
        gradePass.uniforms.uVignette.value = preset.gradeVignette;
      }
    }

    function setBloomEnabled(enabled) {
      bloomEnabled = !!enabled;
      if (bloomPass) bloomPass.enabled = bloomEnabled;
    }

    function setHighQuality(enabled) {
      highQuality = !!enabled;
      if (gtaoPass) gtaoPass.enabled = highQuality;
      if (gradePass) gradePass.enabled = highQuality;
    }

    // 三档画质：极致（全分辨率 + GTAO + 泛光）/ 均衡（GTAO 半分辨率）/ 流畅（关闭 GTAO 与泛光）
    function applyQuality(level) {
      const ratio = level === 'ultra' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      renderer.setPixelRatio(ratio);
      renderer.setSize(window.innerWidth, window.innerHeight);
      setHighQuality(level !== 'fast');
      setBloomEnabled(level !== 'fast');
      if (composer) {
        composer.setPixelRatio(ratio);
        composer.setSize(window.innerWidth, window.innerHeight);
      }
      // 必须放在 composer.setSize 之后，否则会被 composer 覆盖回全分辨率
      if (gtaoPass) {
        const scale = level === 'balanced' ? 0.5 : 1;
        gtaoPass.setSize(Math.round(window.innerWidth * scale), Math.round(window.innerHeight * scale));
      }
      if (gradePass) {
        gradePass.uniforms.uResolution.value.set(window.innerWidth * ratio, window.innerHeight * ratio);
      }
    }

    applyAtmosphere('day');

    const hud = window.PortTwin.HUD.createHUD({
      scene,
      camera,
      controls,
      renderer,
      env: { setAtmosphere: applyAtmosphere },
      setBloomEnabled,
      setHighQuality,
      setQuality: applyQuality,
      hasComposer: !!composer,
      hasGTAO: !!gtaoPass,
      cranes,
      yard,
      traffic,
      registry,
    });

    let sentinel = null;
    if (window.PortTwin.Sentinel && typeof window.PortTwin.Sentinel.init === 'function') {
      Promise.resolve(
        window.PortTwin.Sentinel.init({ scene, camera, controls, renderer, registry, hud })
      ).then((inst) => {
        sentinel = inst;
        if (window.PortTwin.debug) window.PortTwin.debug.sentinel = inst;
      });
    }

    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (composer) composer.setSize(w, h);
      if (gtaoPass) gtaoPass.setSize(w, h);
      if (bloomPass) bloomPass.setSize(w, h);
      if (gradePass) gradePass.uniforms.uResolution.value.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
    });

    // 验收/调试接口：像素探针 + 渲染统计（供 docs/verification 的可复现读数使用）
    renderer.info.autoReset = false;

    function probe(points) {
      const w = renderer.domElement.width;
      const h = renderer.domElement.height;
      const rt = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.FloatType,
        colorSpace: THREE.LinearSRGBColorSpace,
      });
      const prevTarget = renderer.getRenderTarget();
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      const out = [];
      const buf = new Float32Array(4);
      points.forEach((p) => {
        const x = Math.max(0, Math.min(w - 1, Math.round((p[0] * 0.5 + 0.5) * w)));
        const y = Math.max(0, Math.min(h - 1, Math.round((p[1] * 0.5 + 0.5) * h)));
        renderer.readRenderTargetPixels(rt, x, y, 1, 1, buf);
        out.push({ x: p[0], y: p[1], rgb: [buf[0], buf[1], buf[2]] });
      });
      renderer.setRenderTarget(prevTarget);
      rt.dispose();
      return out;
    }

    window.PortTwin.debug = {
      scene,
      camera,
      renderer,
      controls,
      registry,
      probe,
      stats() {
        return {
          calls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          fps: currentFps,
        };
      },
    };

    let prevTime = performance.now();
    let elapsed = 0;
    let frameCount = 0;
    let fpsTimer = 0;
    let currentFps = 60;
    let firstFrameRendered = false;

    function animate(now) {
      requestAnimationFrame(animate);
      renderer.info.reset();

      const rawDt = Math.min(0.1, (now - prevTime) / 1000);
      prevTime = now;

      frameCount++;
      fpsTimer += rawDt;
      if (fpsTimer >= 0.5) {
        currentFps = Math.round(frameCount / fpsTimer);
        frameCount = 0;
        fpsTimer = 0;
      }

      const simFactor = hud.state.paused ? 0 : hud.state.simSpeed;
      const simDt = rawDt * simFactor;
      elapsed += simDt;

      if (controls.target.y < 1.0) controls.target.y = 1.0;

      env.update(elapsed, camera);
      if (infra && typeof infra.update === 'function') {
        infra.update(rawDt, elapsed, simFactor, registry.eastBulkBerth);
      }
      traffic.update(rawDt, elapsed, simFactor, cranes.stsList, cranes.transferRtgList, hud.onPortEvent);
      cranes.update(rawDt, elapsed, simFactor, hud.onCraneTransfer);
      controls.update();
      if (sentinel) sentinel.update(rawDt, elapsed);
      hud.update(rawDt, elapsed, currentFps);

      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      if (!firstFrameRendered) {
        firstFrameRendered = true;
        if (loadingEl) {
          loadingEl.classList.add('fade-out');
          setTimeout(() => {
            loadingEl.style.display = 'none';
          }, 420);
        }
      }
    }

    requestAnimationFrame(animate);
  }

  window.PortTwin.init = init;
})();
