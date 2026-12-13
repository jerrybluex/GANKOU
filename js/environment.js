/**
 * 4A 级写实环境引擎
 * 1. 自绘可见天穹 (skydome.js) + 实时平面镜面反射长江水体 (Water.js) + 码头/船体水线接触阴影 AO
 * 2. 基于真实物理 Sky (仅作光源，不可见) 实时烘焙的 PMREM IBL 环境反射贴图 + 三点户外光照（4K 阴影主阳 + 天光补光）
 * 3. 北岸多层次生态林带/天际线、盘旋江鸥群与四态电影光照切换（晴朗白天/黄金日落/江面薄雾/智慧夜景）
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  /**
   * 长江水体片元着色器（替换 Water.js 默认实现）
   * - 四个尺度的法线贴图叠加（细浪 6.5m / 小涌 19m / 涌浪 57m / 长涌 170m tile），远处逐级淡出避免闪烁
   * - 物理菲涅尔 rf0=0.02：俯视看浑浊水色，掠射才变成镜面（旧实现 rf0=0.3，满江都是岸桥的红色倒影）
   * - 太阳碎光（三个高光瓣）+ 阴影遮蔽（船体/码头投在水面的暗部）
   */
  const WATER_FRAGMENT_SHADER = /* glsl */ `
    uniform sampler2D mirrorSampler;
    uniform sampler2D normalSampler;
    uniform float alpha;
    uniform float time;
    uniform float size;
    uniform float distortionScale;
    uniform vec3 sunColor;
    uniform vec3 sunDirection;
    uniform vec3 eye;
    uniform vec3 waterColor;
    uniform vec3 uWaterDeep;
    uniform vec3 uWaterShallow;
    uniform float uWaterChop;
    uniform float uWaterGlitter;

    varying vec4 mirrorCoord;
    varying vec4 worldPosition;

    #include <common>
    #include <packing>
    #include <bsdfs>
    #include <fog_pars_fragment>
    #include <logdepthbuf_pars_fragment>
    #include <lights_pars_begin>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>

    vec2 waveSample( vec2 p, vec2 flow ) {
      return texture2D( normalSampler, p + flow ).xy * 2.0 - 1.0;
    }

    void main() {
      #include <logdepthbuf_fragment>

      vec3 toEye = eye - worldPosition.xyz;
      float dist = length( toEye );
      vec3 V = toEye / max( dist, 0.001 );
      vec2 p = worldPosition.xz;
      float t = time;

      float fadeA = 1.0 / ( 1.0 + dist / 150.0 );
      float fadeB = 1.0 / ( 1.0 + dist / 520.0 );

      // 四层法线叠加自西向东 (+X) 长江主水流 + 斜向风浪交错干涉
      vec2 n = vec2( 0.0 );
      n += waveSample( p / 7.5, vec2( -t * 0.16, t * 0.055 ) ) * 0.36 * fadeA;
      n += waveSample( p / 21.0 + 0.37, vec2( -t * 0.105, -t * 0.042 ) ) * 0.48 * fadeA;
      n += waveSample( p / 52.0 + 0.71, vec2( -t * 0.058, t * 0.025 ) ) * 0.56 * fadeB;
      n += waveSample( p / 135.0 + 0.13, vec2( -t * 0.028, -t * 0.011 ) ) * 0.46;
      n *= uWaterChop;

      vec3 N = normalize( vec3( n.x, 1.0, n.y ) );
      float cosT = max( dot( V, N ), 0.0 );
      float fresnel = 0.02 + 0.98 * pow( 1.0 - cosT, 5.0 );

      vec2 muv = mirrorCoord.xy / mirrorCoord.w;
      vec2 off = N.xz * distortionScale * ( 0.0055 + 0.75 / ( dist + 30.0 ) );
      vec3 refl = texture2D( mirrorSampler, muv + off ).rgb * 0.5
        + texture2D( mirrorSampler, muv + off * 1.6 + vec2( 0.0012, 0.0006 ) ).rgb * 0.25
        + texture2D( mirrorSampler, muv + off * 0.5 - vec2( 0.0010, 0.0008 ) ).rgb * 0.25;

      float shadowMask = getShadowMask();

      // 水体本色：俯视看浑浊浅色，掠射看深色 + 波峰动态明暗层
      float crest = smoothstep( 0.28, 0.78, length( n ) );
      vec3 body = mix( uWaterDeep, uWaterShallow, pow( cosT, 0.65 ) );
      body *= 0.42 + 0.58 * max( dot( N, sunDirection ), 0.0 );
      body += waterColor * 0.06 + uWaterShallow * crest * 0.11;

      vec3 H = normalize( V + sunDirection );
      float ndh = max( dot( N, H ), 0.0 );
      float spec = pow( ndh, 900.0 ) * 14.0 + pow( ndh, 120.0 ) * 0.9 + pow( ndh, 24.0 ) * 0.11;

      vec3 col = mix( body, refl, fresnel ) + sunColor * ( spec * uWaterGlitter + crest * 0.045 ) * shadowMask;
      col *= mix( 0.62, 1.0, shadowMask );

      gl_FragColor = vec4( col, alpha );

      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }
  `;

  function createEnvironment(scene, renderer, registry) {
    const THREE = window.THREE;
    const ThreeExtras = window.ThreeExtras || {};
    const CONFIG = window.PortTwin.CONFIG;
    const Textures = window.PortTwin.Textures;

    const envGroup = new THREE.Group();
    envGroup.name = 'Environment';
    scene.add(envGroup);

    // 1. 指数大气雾
    const fog = new THREE.FogExp2(CONFIG.ATMOSPHERES.day.fog.color, CONFIG.ATMOSPHERES.day.fog.density);
    scene.fog = fog;
    scene.background = null;

    // 可见天穹（承担背景 + 太阳 + 云带）；physicalSky 保留但仅用于 PMREM 打光
    const skyDome = window.PortTwin.SkyDome.buildSkyDome(THREE);
    envGroup.add(skyDome.mesh);

    // 2. 三点户外物理光照（半球天光 + 4K 主太阳光 + 反向天光冷补光）
    const hemiLight = new THREE.HemisphereLight(0x9bd2ff, 0x55584b, 0.72);
    scene.add(hemiLight);

    const maxTex = renderer.capabilities ? renderer.capabilities.maxTextureSize : 2048;
    const shadowSize = Math.min(4096, maxTex >= 4096 ? 4096 : 2048);

    const sunLight = new THREE.DirectionalLight(0xfff3de, 3.1);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    sunLight.shadow.camera.near = 25;
    sunLight.shadow.camera.far = 720;
    sunLight.shadow.camera.left = -265;
    sunLight.shadow.camera.right = 265;
    sunLight.shadow.camera.top = 225;
    sunLight.shadow.camera.bottom = -170;
    sunLight.shadow.bias = -0.00032;
    sunLight.shadow.normalBias = 0.032;
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight(0x8cc2f5, 0.55);
    fillLight.castShadow = false;
    scene.add(fillLight);

    // 3. 物理天空 (Sky.js) 或降级自定义散射穹顶
    let physicalSky = null;
    let fallbackSkyUniforms = null;

    if (ThreeExtras.Sky) {
      physicalSky = new ThreeExtras.Sky();
      physicalSky.scale.setScalar(4500);
      envGroup.add(physicalSky);
      physicalSky.visible = false; // 可见背景交给 skyDome；此对象仅作 PMREM 光源
    } else {
      fallbackSkyUniforms = {
        uTopColor: { value: new THREE.Color(CONFIG.ATMOSPHERES.day.sky.zenith) },
        uHorizonColor: { value: new THREE.Color(CONFIG.ATMOSPHERES.day.sky.horizon) },
        uSunDir: { value: new THREE.Vector3(1, 0.5, 1).normalize() },
        uSunColor: { value: new THREE.Color(0xfff3de) },
      };
      const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: fallbackSkyUniforms,
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uTopColor;
          uniform vec3 uHorizonColor;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          varying vec3 vWorldPos;
          void main() {
            vec3 d = normalize(vWorldPos);
            float h = clamp(d.y, 0.0, 1.0);
            vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.5));
            float sa = max(dot(d, uSunDir), 0.0);
            col += uSunColor * pow(sa, 12.0) * 0.28 + uSunColor * pow(sa, 200.0) * 0.85;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
      envGroup.add(new THREE.Mesh(new THREE.SphereGeometry(1400, 32, 20), skyMat));
    }

    // 夜景星空穹顶（仅夜景模式显隐）
    const nightStars = createStarfield(THREE);
    nightStars.visible = false;
    envGroup.add(nightStars);

    // 4. PMREM 环境反射贴图生成器
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    let currentEnvRT = null;

    function rebuildPMREM(preset, sunDir) {
      const iblScene = new THREE.Scene();
      if (ThreeExtras.Sky && !preset.nightLights) {
        const iblSky = new ThreeExtras.Sky();
        iblSky.scale.setScalar(200);
        const u = iblSky.material.uniforms;
        u.turbidity.value = preset.turbidity;
        u.rayleigh.value = preset.rayleigh;
        u.mieCoefficient.value = preset.mieCoefficient;
        u.mieDirectionalG.value = preset.mieDirectionalG;
        u.sunPosition.value.copy(sunDir).multiplyScalar(100);
        iblScene.add(iblSky);

        // 下半球江水反射面，提供自然的底部环境反弹
        const bounce = new THREE.Mesh(
          new THREE.CircleGeometry(180, 24),
          new THREE.MeshBasicMaterial({ color: preset.water.deep, side: THREE.DoubleSide })
        );
        bounce.rotation.x = -Math.PI / 2;
        bounce.position.y = -2;
        iblScene.add(bounce);
      } else {
        const skyGeo = new THREE.SphereGeometry(40, 20, 14);
        const skyMat = new THREE.ShaderMaterial({
          side: THREE.BackSide,
          uniforms: {
            uTop: { value: new THREE.Color(preset.sky.zenith) },
            uHorizon: { value: new THREE.Color(preset.sky.horizon) },
            uWater: { value: new THREE.Color(preset.water.deep) },
          },
          vertexShader: `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
          fragmentShader: `
            uniform vec3 uTop, uHorizon, uWater; varying vec3 vP;
            void main(){
              vec3 d = normalize(vP);
              gl_FragColor = vec4(d.y>=0.0 ? mix(uHorizon, uTop, pow(d.y,0.55)) : mix(uHorizon*0.7, uWater, pow(-d.y,0.45)), 1.0);
            }
          `,
        });
        iblScene.add(new THREE.Mesh(skyGeo, skyMat));
      }

      const nextRT = pmremGenerator.fromScene(iblScene, 0.035);
      if (currentEnvRT) currentEnvRT.dispose();
      currentEnvRT = nextRT;
      scene.environment = currentEnvRT.texture;
      if ('environmentIntensity' in scene) {
        scene.environmentIntensity = preset.envIntensity;
      }
    }

    // 5. 实时平面镜面反射长江水体 (Three.js Water.js) + 降级水体着色器
    let planarWater = null;
    let fallbackWaterUniforms = null;
    let reflectThisFrame = true; // main.js 每帧设置：静止相机下本帧是否重算水面反射
    const waterGeo = new THREE.PlaneGeometry(8000, 3600);

    if (ThreeExtras.Water) {
      const waterNormals = Textures.createWaterNormalMap();
      planarWater = new ThreeExtras.Water(waterGeo, {
        textureWidth: 512,
        textureHeight: 512,
        waterNormals,
        sunDirection: new THREE.Vector3(0.5, 0.4, 0.5).normalize(),
        sunColor: CONFIG.ATMOSPHERES.day.sunColor,
        waterColor: CONFIG.ATMOSPHERES.day.water.color,
        distortionScale: CONFIG.ATMOSPHERES.day.water.distortionScale,
        fog: true,
      });
      // size 决定波纹周期：Water.js getNoise() 内部按 103/size 分频，
      // 默认 1.0 => 103m 的巨浪（画面表现为横贯江面的灰白条带）。
      planarWater.material.uniforms.size.value = CONFIG.ATMOSPHERES.day.water.size;
      // 自定义片元着色器：多尺度波纹 + 物理菲涅尔(rf0=0.02) + 太阳碎光 + 阴影遮蔽
      planarWater.material.uniforms.uWaterDeep = { value: new THREE.Color(CONFIG.ATMOSPHERES.day.water.deep) };
      planarWater.material.uniforms.uWaterShallow = { value: new THREE.Color(CONFIG.ATMOSPHERES.day.water.shallow) };
      planarWater.material.uniforms.uWaterChop = { value: CONFIG.ATMOSPHERES.day.water.chop };
      planarWater.material.uniforms.uWaterGlitter = { value: CONFIG.ATMOSPHERES.day.water.glitter };
      planarWater.material.fragmentShader = WATER_FRAGMENT_SHADER;
      planarWater.material.needsUpdate = true;
      planarWater.receiveShadow = true;
      planarWater.rotation.x = -Math.PI / 2;
      planarWater.position.set(25, CONFIG.WATER_Y, -1500);
      envGroup.add(planarWater);

      // 反射要把整个场景重画进 512px 贴图（约 1400 draw calls），是逐帧最大开销之一。
      // 相机静止时按 main.js 的三相位调度隔帧更新（与 GTAO 预通道错开）；
      // 相机移动时必须逐帧更新，否则反射按旧视角错位、水面拖影。
      // GTAO 的法线覆盖通道也会触发本回调，材质不同直接返回（该通道里水面已被隐藏）。
      const lastWaterPos = new THREE.Vector3();
      const lastWaterQuat = new THREE.Quaternion();
      let waterCamValid = false;
      const origWaterBeforeRender = planarWater.onBeforeRender;
      planarWater.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
        if (material !== planarWater.material) return;
        const camMoved =
          !waterCamValid ||
          camera.position.distanceToSquared(lastWaterPos) > 1e-6 ||
          Math.abs(camera.quaternion.dot(lastWaterQuat)) < 0.9999995;
        if (camMoved) {
          lastWaterPos.copy(camera.position);
          lastWaterQuat.copy(camera.quaternion);
          waterCamValid = true;
        }
        if (!camMoved && !reflectThisFrame) return;
        origWaterBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
      };
    } else {
      fallbackWaterUniforms = {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.5, 0.4, 0.5).normalize() },
        uSunColor: { value: new THREE.Color(0xfff3de) },
        uDeepColor: { value: new THREE.Color(CONFIG.ATMOSPHERES.day.water.deep) },
        uShallowColor: { value: new THREE.Color(CONFIG.ATMOSPHERES.day.water.shallow) },
        uSkyReflect: { value: new THREE.Color(CONFIG.ATMOSPHERES.day.water.skyReflect) },
      };
      const fbMat = new THREE.ShaderMaterial({
        uniforms: fallbackWaterUniforms,
        vertexShader: `varying vec3 vWp; void main(){ vec4 wp=modelMatrix*vec4(position,1.0); vWp=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`,
        fragmentShader: `
          uniform float uTime; uniform vec3 uDeepColor, uShallowColor, uSkyReflect; varying vec3 vWp;
          void main(){
            float ch = smoothstep(-35.0, -140.0, vWp.z);
            float w = 0.5 + 0.5 * sin(vWp.x * 0.14 - uTime * 1.8 + sin(vWp.z * 0.09) * 1.6);
            vec3 baseCol = mix(uShallowColor, uDeepColor, ch) * (0.72 + w * 0.09) + uSkyReflect * 0.25;
            gl_FragColor = vec4(baseCol, 1.0);
          }
        `,
      });
      const fbMesh = new THREE.Mesh(waterGeo, fbMat);
      fbMesh.rotation.x = -Math.PI / 2;
      fbMesh.position.set(25, CONFIG.WATER_Y, -1500);
      envGroup.add(fbMesh);
    }

    // 码头下方、引桥下方与船体周边水面柔化接触阴影 AO 裙边（提升水陆贴合真实感）
    buildWaterContactAO(envGroup, CONFIG, Textures);

    // 6. 北岸生态林带与城市天际线、盘旋江鸥（云带由天穹着色器承担，不再使用 Sprite）
    buildFarShore(envGroup, registry);
    const gulls = buildRiverGulls(envGroup);

    // 7. 太阳角度转世界坐标方向
    function computeSunVector(elevationDeg, azimuthDeg) {
      const phi = THREE.MathUtils.degToRad(90 - elevationDeg);
      const theta = THREE.MathUtils.degToRad(azimuthDeg);
      const vec = new THREE.Vector3();
      vec.setFromSphericalCoords(1, phi, theta);
      return vec;
    }

    // 8. 切换四态氛围模式
    function setAtmosphere(mode) {
      const preset = CONFIG.ATMOSPHERES[mode] || CONFIG.ATMOSPHERES.day;
      const isNight = !!preset.nightLights;
      const isDarkSky = mode === 'night';

      const sunDir = computeSunVector(preset.sunElevation, preset.sunAzimuth);
      const keyDir = isDarkSky ? computeSunVector(36, 320) : sunDir;

      fog.color.setHex(preset.fog.color);
      fog.density = preset.fog.density;
      skyDome.setPreset(preset, keyDir);

      hemiLight.color.setHex(preset.hemiSky);
      hemiLight.groundColor.setHex(preset.hemiGround);
      hemiLight.intensity = preset.hemiIntensity;

      sunLight.color.setHex(preset.sunColor);
      sunLight.intensity = preset.sunIntensity;
      sunLight.position.copy(keyDir).multiplyScalar(280);

      fillLight.color.setHex(preset.fillColor);
      fillLight.intensity = preset.fillIntensity;
      fillLight.position.set(-keyDir.x * 200, 120, -keyDir.z * 200);

      if (physicalSky) {
        // physicalSky 不可见（visible=false），这里的 uniform 只为 PMREM 打光服务
        const u = physicalSky.material.uniforms;
        u.turbidity.value = preset.turbidity;
        u.rayleigh.value = preset.rayleigh;
        u.mieCoefficient.value = preset.mieCoefficient;
        u.mieDirectionalG.value = preset.mieDirectionalG;
        u.sunPosition.value.copy(sunDir).multiplyScalar(400);
      } else if (fallbackSkyUniforms) {
        fallbackSkyUniforms.uTopColor.value.setHex(preset.sky.zenith);
        fallbackSkyUniforms.uHorizonColor.value.setHex(preset.sky.horizon);
        fallbackSkyUniforms.uSunDir.value.copy(keyDir);
        fallbackSkyUniforms.uSunColor.value.setHex(preset.sunColor);
      }

      nightStars.visible = isDarkSky;

      if (planarWater) {
        const wu = planarWater.material.uniforms;
        wu.sunDirection.value.copy(keyDir).normalize();
        wu.sunColor.value.setHex(preset.sunColor);
        wu.waterColor.value.setHex(preset.water.color);
        wu.distortionScale.value = preset.water.distortionScale;
        wu.size.value = preset.water.size;
        if (wu.uWaterDeep) {
          wu.uWaterDeep.value.setHex(preset.water.deep);
          wu.uWaterShallow.value.setHex(preset.water.shallow);
          wu.uWaterChop.value = preset.water.chop;
          wu.uWaterGlitter.value = preset.water.glitter;
        }
      } else if (fallbackWaterUniforms) {
        fallbackWaterUniforms.uSunDir.value.copy(keyDir);
        fallbackWaterUniforms.uSunColor.value.setHex(preset.sunColor);
        fallbackWaterUniforms.uDeepColor.value.setHex(preset.water.deep);
        fallbackWaterUniforms.uShallowColor.value.setHex(preset.water.shallow);
        fallbackWaterUniforms.uSkyReflect.value.setHex(preset.water.skyReflect);
      }

      renderer.toneMappingExposure = preset.exposure;
      rebuildPMREM(preset, sunDir);

      // 大气透视：太阳方向 + 高度雾参数
      if (window.PortTwin.Aerial) {
        window.PortTwin.Aerial.setSun(keyDir, preset.aerialSunTint !== undefined ? preset.aerialSunTint : preset.sunColor, {
          falloff: preset.aerialFalloff,
          base: 0,
          inscatter: preset.aerialInscatter,
          maxOpacity: preset.aerialMaxOpacity,
        });
      }

      if (registry) {
        for (const item of registry.nightEmissives) {
          item.mat.emissiveIntensity = isNight ? item.nightIntensity : item.dayIntensity;
        }
        for (const sprite of registry.nightSprites) {
          sprite.visible = isNight;
        }
        for (const cone of registry.volumetricCones) {
          cone.visible = isNight;
        }
        for (const pl of registry.nightLights) {
          pl.intensity = isNight ? pl.userData.nightIntensity : 0;
          // 车灯挂在每辆车的牵引头上、不在 NightPointLights 组里，白天必须逐盏隐藏
          pl.visible = isNight;
        }
        // 白天整组隐藏点光源：强度为 0 的点光源仍会参与着色器分支计算
        const lightGroup = registry.nightLightGroups && registry.nightLightGroups[0];
        if (lightGroup) lightGroup.visible = isNight;

        if (Array.isArray(registry.wakeUniforms)) {
          const wakePreset =
            mode === 'golden'
              ? { color: 0xffe5c8, opacity: 0.86 }
              : mode === 'mist'
                ? { color: 0xdbe7ef, opacity: 0.82 }
                : mode === 'night'
                  ? { color: 0x4c6278, opacity: 0.55 }
                  : { color: 0xf4faff, opacity: 0.92 };
          for (let i = 0; i < registry.wakeUniforms.length; i++) {
            const wu = registry.wakeUniforms[i];
            if (wu.uFoamColor) wu.uFoamColor.value.setHex(wakePreset.color);
            if (wu.uFoamOpacity) wu.uFoamOpacity.value = wakePreset.opacity;
          }
        }
      }
    }

    function update(elapsed, camera) {
      if (camera) skyDome.mesh.position.copy(camera.position);
      skyDome.material.uniforms.uTime.value = elapsed;
      if (planarWater) {
        planarWater.material.uniforms.time.value = elapsed * 1.15;
      }
      if (fallbackWaterUniforms) {
        fallbackWaterUniforms.uTime.value = elapsed;
      }
      // 江鸥盘旋与扇翅
      for (let i = 0; i < gulls.length; i++) {
        const g = gulls[i];
        const ang = elapsed * g.speed + g.phase;
        const nx = g.cx + Math.cos(ang) * g.rx;
        const nz = g.cz + Math.sin(ang) * g.rz;
        g.group.position.set(nx, g.y + Math.sin(elapsed * 1.4 + g.phase) * 1.6, nz);
        g.group.rotation.y = -ang;
        const flap = Math.sin(elapsed * 9.5 + g.phase * 3.0) * 0.48;
        g.wingL.rotation.z = flap;
        g.wingR.rotation.z = -flap;
      }
    }

    return {
      group: envGroup,
      setAtmosphere,
      update,
      // main.js 每帧调用：静止相机下本帧是否重算水面反射（与 GTAO 预通道错开相位）
      setWaterReflectThisFrame(enabled) {
        reflectThisFrame = !!enabled;
      },
    };
  }

  /**
   * 码头底部、引桥与靠泊船舶下方柔边水面接触阴影 AO
   */
  function buildWaterContactAO(parent, CONFIG, Textures) {
    const THREE = window.THREE;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 18, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(3, 10, 18, 0.72)');
    grad.addColorStop(0.6, 'rgba(5, 14, 24, 0.36)');
    grad.addColorStop(1.0, 'rgba(5, 14, 24, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const aoTex = new THREE.CanvasTexture(canvas);
    const aoMat = new THREE.MeshBasicMaterial({
      map: aoTex,
      transparent: true,
      depthWrite: false,
    });

    // 码头高桩水下接触暗影带
    const pierAO = new THREE.Mesh(new THREE.PlaneGeometry(450, 42), aoMat);
    pierAO.rotation.x = -Math.PI / 2;
    pierAO.position.set(0, 0.045, -50);
    parent.add(pierAO);

    // 4座引桥接触暗影（在泊船舶水面暗影已随船体迁移至 traffic.js）
    CONFIG.TRESTLES.forEach((t) => {
      const tAO = new THREE.Mesh(new THREE.PlaneGeometry(20, 56), aoMat);
      tAO.rotation.x = -Math.PI / 2;
      tAO.position.set(t.x, 0.045, -13);
      parent.add(tAO);
    });
  }

  /**
   * 夜景星空粒子层
   */
  function createStarfield(THREE) {
    const count = 450;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = ((i * 137.5) % 360) * (Math.PI / 180);
      const phi = (0.12 + ((i * 29) % 70) / 100) * Math.PI * 0.5;
      const r = 980;
      pos[i * 3] = r * Math.cos(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi);
      pos[i * 3 + 2] = r * Math.cos(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: 0xdbeafe, size: 2.2, sizeAttenuation: false, fog: false });
    return new THREE.Points(geo, mat);
  }

  /**
   * 长江北岸生态林带与多层次城市建筑组团
   */
  function buildFarShore(parent, registry) {
    const THREE = window.THREE;
    const Textures = window.PortTwin.Textures;

    const shoreMat = new THREE.MeshStandardMaterial({ color: 0x4b683e, roughness: 0.95 });
    const bankEdgeMat = new THREE.MeshStandardMaterial({ color: 0x938b7a, roughness: 0.96 });

    const farLand = new THREE.Mesh(new THREE.BoxGeometry(9000, 4.8, 250), shoreMat);
    farLand.position.set(25, 1.8, -485);
    parent.add(farLand);

    const beachSlope = new THREE.Mesh(new THREE.BoxGeometry(9000, 2.2, 26), bankEdgeMat);
    beachSlope.position.set(25, 0.7, -365);
    beachSlope.rotation.x = 0.09;
    parent.add(beachSlope);

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    // 远岸林带：压扁的多面体树冠簇（替代圆锥树的"积木感"）
    const crownGeo = new THREE.IcosahedronGeometry(2.6, 0);
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x40663a, roughness: 0.92 });
    const treeCount = 320;
    const treeInst = new THREE.InstancedMesh(crownGeo, treeMat, treeCount);
    for (let i = 0; i < treeCount; i++) {
      const tx = -560 + (i * 1060) / treeCount + Math.sin(i * 17) * 7;
      const tz = -374 - ((i * 29) % 42);
      const s = 0.7 + ((i * 13) % 9) * 0.13;
      dummy.position.set(tx, 3.6 + s * 1.4, tz);
      dummy.scale.set(s * 1.35, s * 0.8, s * 1.2);
      dummy.rotation.set(i * 0.31, i * 0.7, i * 0.19);
      dummy.updateMatrix();
      treeInst.setMatrixAt(i, dummy.matrix);
      const shade = 0.82 + ((i * 7) % 9) * 0.045;
      color.setRGB(shade * 0.42, shade * 0.62, shade * 0.36);
      treeInst.setColorAt(i, color);
    }
    treeInst.instanceMatrix.needsUpdate = true;
    if (treeInst.instanceColor) treeInst.instanceColor.needsUpdate = true;
    parent.add(treeInst);

    // 对岸城市：合并为单一几何体，按每栋楼的真实尺寸计算窗格 UV
    // （用 InstancedMesh 套同一张贴图会让 15m 的楼和 70m 的楼显示同样多的楼层）
    const cityTex = Textures.createCityWindowTexture();
    const cityMat = new THREE.MeshStandardMaterial({
      map: cityTex.map,
      emissiveMap: cityTex.emissiveMap,
      emissive: 0xffffff,
      emissiveIntensity: 0.0,
      roughness: 0.78,
      metalness: 0.05,
      vertexColors: true,
    });
    if (registry) {
      registry.nightEmissives.push({ mat: cityMat, dayIntensity: 0.0, nightIntensity: 1.5 });
    }

    // 3 个深度带：越远越淡（大气透视）
    const tones = [
      [0xb9c2cc, 0xa9b3be, 0xc7ced6],
      [0xc6ced7, 0xb8c1cb, 0xd2d8de],
      [0xd4d9df, 0xc9cfd6, 0xdde1e5],
    ];
    const buildings = [];
    const buildingCount = 150;
    for (let i = 0; i < buildingCount; i++) {
      const band = i < 60 ? 0 : i < 110 ? 1 : 2;
      const cluster = band === 0 ? -300 + ((i * 43) % 250) : band === 1 ? -420 + ((i * 53) % 300) : 120 + ((i * 61) % 320);
      const zPos = band === 0 ? -400 - ((i * 41) % 90) : band === 1 ? -520 - ((i * 47) % 130) : -440 - ((i * 59) % 110);
      const w = 11 + ((i * 19) % 16);
      const d = 11 + ((i * 23) % 13);
      const h = 15 + ((i * 67) % 56);
      buildings.push({
        x: cluster,
        y: 3.6 + h * 0.5,
        z: zPos,
        w,
        h,
        d,
        rotY: ((i % 5) - 2) * 0.06,
        tone: tones[band][i % 3],
        seed: i,
      });
    }
    parent.add(new THREE.Mesh(buildCityGeometry(THREE, buildings, cityTex), cityMat));
  }

  /**
   * 把多栋楼合并成一个 BufferGeometry，UV 按真实开间/层高铺设：
   * 每 3.2m 一列窗、每 3.4m 一层；屋顶面采样贴图左上角的纯色区。
   * 每栋楼带随机 UV 偏移，避免相邻楼的窗格对齐成一片。
   */
  function buildCityGeometry(THREE, buildings, cityTex) {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const bp = box.attributes.position;
    const bn = box.attributes.normal;
    const bu = box.attributes.uv;
    const bi = box.index;

    const positions = [];
    const normals = [];
    const uvs = [];
    const colors = [];
    const indices = [];
    const c = new THREE.Color();

    buildings.forEach((b) => {
      const base = positions.length / 3;
      const cos = Math.cos(b.rotY);
      const sin = Math.sin(b.rotY);
      c.setHex(b.tone);

      for (let i = 0; i < bp.count; i++) {
        const lx = bp.getX(i) * b.w;
        const ly = bp.getY(i) * b.h;
        const lz = bp.getZ(i) * b.d;
        positions.push(lx * cos + lz * sin + b.x, ly + b.y, -lx * sin + lz * cos + b.z);

        const nx = bn.getX(i);
        const ny = bn.getY(i);
        const nz = bn.getZ(i);
        normals.push(nx * cos + nz * sin, ny, -nx * sin + nz * cos);

        if (Math.abs(ny) > 0.5) {
          uvs.push(0.03, 0.985); // 屋顶
        } else {
          const faceW = Math.abs(nx) > 0.5 ? b.d : b.w;
          // 贴图 1 个周期 = cols 列窗 x rows 层，所以"一列窗 3.2m"只占 1/cols 个 u。
          // 立面 UV 限制在 [0.1, 0.95] 内：既碰不到左上角的屋顶纯色采样区，也不会回绕。
          const uSpan = faceW / (3.2 * cityTex.cols);
          const vSpan = b.h / (3.4 * cityTex.rows);
          const u0 = 0.1 + ((b.seed * 0.37) % 1) * Math.max(0, 0.88 - uSpan);
          const v0 = 0.1 + ((b.seed * 0.61) % 1) * Math.max(0, 0.85 - vSpan);
          uvs.push(u0 + bu.getX(i) * uSpan, v0 + bu.getY(i) * vSpan);
        }
        colors.push(c.r, c.g, c.b);
      }
      for (let i = 0; i < bi.count; i++) indices.push(base + bi.getX(i));
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    box.dispose();
    return geo;
  }

  /**
   * 16 只盘旋扇翅的江鸥群（增添生命力与空间尺度感）
   */
  function buildRiverGulls(parent) {
    const THREE = window.THREE;
    const mat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide });
    const bodyGeo = new THREE.BoxGeometry(0.24, 0.14, 0.72);
    const wingGeo = new THREE.PlaneGeometry(0.95, 0.28);
    wingGeo.rotateX(-Math.PI / 2);

    const gulls = [];
    for (let i = 0; i < 16; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, mat);
      const wingL = new THREE.Mesh(wingGeo, mat);
      wingL.position.set(-0.52, 0.04, 0);
      const wingR = new THREE.Mesh(wingGeo, mat);
      wingR.position.set(0.52, 0.04, 0);
      g.add(body, wingL, wingR);
      parent.add(g);

      gulls.push({
        group: g,
        wingL,
        wingR,
        cx: -140 + (i % 5) * 75,
        cz: -85 - (i % 4) * 35,
        y: 34 + (i % 5) * 6.5,
        rx: 28 + (i % 3) * 14,
        rz: 18 + (i % 4) * 9,
        speed: 0.24 + (i % 3) * 0.07,
        phase: i * 1.1,
      });
    }
    return gulls;
  }

  window.PortTwin.Environment = { createEnvironment };
})();
