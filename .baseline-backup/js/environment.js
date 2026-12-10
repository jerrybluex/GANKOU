/**
 * 4A 级写实环境引擎
 * 1. Three.js 物理散射大气 (Sky.js) + 实时平面镜面反射长江水体 (Water.js) + 码头/船体水线接触阴影 AO
 * 2. 基于真实物理 Sky 实时烘焙的 PMREM IBL 环境反射贴图 + 三点户外光照（4K 阴影主阳 + 天光补光）
 * 3. 高空流云层、北岸多层次生态林带/天际线、盘旋江鸥群与四态电影光照切换（晴朗白天/黄金日落/江面薄雾/智慧夜景）
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  function createEnvironment(scene, renderer, registry) {
    const THREE = window.THREE;
    const ThreeExtras = window.ThreeExtras || {};
    const CONFIG = window.PortTwin.CONFIG;
    const Textures = window.PortTwin.Textures;

    const envGroup = new THREE.Group();
    envGroup.name = 'Environment';
    scene.add(envGroup);

    // 1. 指数大气雾
    const fog = new THREE.FogExp2(CONFIG.ATMOSPHERES.day.fogColor, CONFIG.ATMOSPHERES.day.fogDensity);
    scene.fog = fog;
    scene.background = new THREE.Color(CONFIG.ATMOSPHERES.day.skyHorizon);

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
    } else {
      fallbackSkyUniforms = {
        uTopColor: { value: new THREE.Color(CONFIG.ATMOSPHERES.day.skyTop) },
        uHorizonColor: { value: new THREE.Color(CONFIG.ATMOSPHERES.day.skyHorizon) },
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
          new THREE.MeshBasicMaterial({ color: preset.waterDeep, side: THREE.DoubleSide })
        );
        bounce.rotation.x = -Math.PI / 2;
        bounce.position.y = -2;
        iblScene.add(bounce);
      } else {
        const skyGeo = new THREE.SphereGeometry(40, 20, 14);
        const skyMat = new THREE.ShaderMaterial({
          side: THREE.BackSide,
          uniforms: {
            uTop: { value: new THREE.Color(preset.skyTop) },
            uHorizon: { value: new THREE.Color(preset.skyHorizon) },
            uWater: { value: new THREE.Color(preset.waterDeep) },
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
    const waterGeo = new THREE.PlaneGeometry(1850, 980);

    if (ThreeExtras.Water) {
      const waterNormals = Textures.createWaterNormalMap();
      planarWater = new ThreeExtras.Water(waterGeo, {
        textureWidth: 512,
        textureHeight: 512,
        waterNormals,
        sunDirection: new THREE.Vector3(0.5, 0.4, 0.5).normalize(),
        sunColor: CONFIG.ATMOSPHERES.day.sunColor,
        waterColor: CONFIG.ATMOSPHERES.day.waterColor,
        distortionScale: CONFIG.ATMOSPHERES.day.waterDistortion,
        fog: true,
      });
      planarWater.rotation.x = -Math.PI / 2;
      planarWater.position.set(25, CONFIG.WATER_Y, -195);
      envGroup.add(planarWater);
    } else {
      fallbackWaterUniforms = {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.5, 0.4, 0.5).normalize() },
        uSunColor: { value: new THREE.Color(0xfff3de) },
        uDeepColor: { value: new THREE.Color(CONFIG.ATMOSPHERES.day.waterDeep) },
        uShallowColor: { value: new THREE.Color(CONFIG.ATMOSPHERES.day.waterShallow) },
        uSkyReflect: { value: new THREE.Color(CONFIG.ATMOSPHERES.day.waterSkyReflect) },
      };
      const fbMat = new THREE.ShaderMaterial({
        uniforms: fallbackWaterUniforms,
        vertexShader: `varying vec3 vWp; void main(){ vec4 wp=modelMatrix*vec4(position,1.0); vWp=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`,
        fragmentShader: `
          uniform vec3 uDeepColor, uShallowColor, uSkyReflect; varying vec3 vWp;
          void main(){
            float ch = smoothstep(-35.0, -140.0, vWp.z);
            gl_FragColor = vec4(mix(uShallowColor, uDeepColor, ch) * 0.75 + uSkyReflect * 0.25, 1.0);
          }
        `,
      });
      const fbMesh = new THREE.Mesh(waterGeo, fbMat);
      fbMesh.rotation.x = -Math.PI / 2;
      fbMesh.position.set(25, CONFIG.WATER_Y, -195);
      envGroup.add(fbMesh);
    }

    // 码头下方、引桥下方与船体周边水面柔化接触阴影 AO 裙边（提升水陆贴合真实感）
    buildWaterContactAO(envGroup, CONFIG, Textures);

    // 6. 高空柔云带、北岸生态林带与城市天际线、盘旋江鸥
    const cloudSprites = buildCloudLayer(envGroup, Textures);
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

      fog.color.setHex(preset.fogColor);
      fog.density = preset.fogDensity;
      scene.background.setHex(preset.skyHorizon);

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
        physicalSky.visible = !isDarkSky;
        const u = physicalSky.material.uniforms;
        u.turbidity.value = preset.turbidity;
        u.rayleigh.value = preset.rayleigh;
        u.mieCoefficient.value = preset.mieCoefficient;
        u.mieDirectionalG.value = preset.mieDirectionalG;
        u.sunPosition.value.copy(sunDir).multiplyScalar(400);
      } else if (fallbackSkyUniforms) {
        fallbackSkyUniforms.uTopColor.value.setHex(preset.skyTop);
        fallbackSkyUniforms.uHorizonColor.value.setHex(preset.skyHorizon);
        fallbackSkyUniforms.uSunDir.value.copy(keyDir);
        fallbackSkyUniforms.uSunColor.value.setHex(preset.sunColor);
      }

      nightStars.visible = isDarkSky;

      if (planarWater) {
        const wu = planarWater.material.uniforms;
        wu.sunDirection.value.copy(keyDir).normalize();
        wu.sunColor.value.setHex(preset.sunColor);
        wu.waterColor.value.setHex(preset.waterColor);
        wu.distortionScale.value = preset.waterDistortion;
      } else if (fallbackWaterUniforms) {
        fallbackWaterUniforms.uSunDir.value.copy(keyDir);
        fallbackWaterUniforms.uSunColor.value.setHex(preset.sunColor);
        fallbackWaterUniforms.uDeepColor.value.setHex(preset.waterDeep);
        fallbackWaterUniforms.uShallowColor.value.setHex(preset.waterShallow);
        fallbackWaterUniforms.uSkyReflect.value.setHex(preset.waterSkyReflect);
      }

      for (let i = 0; i < cloudSprites.length; i++) {
        cloudSprites[i].sprite.visible = !isDarkSky;
        cloudSprites[i].mat.opacity = 0.55 * preset.cloudDensity;
        cloudSprites[i].mat.color.setHex(mode === 'golden' ? 0xffcaa0 : 0xffffff);
      }

      renderer.toneMappingExposure = preset.exposure;
      rebuildPMREM(preset, sunDir);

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
        }
      }
    }

    function update(elapsed) {
      if (planarWater) {
        planarWater.material.uniforms.time.value = elapsed * 0.45;
      }
      if (fallbackWaterUniforms) {
        fallbackWaterUniforms.uTime.value = elapsed;
      }
      // 轻柔飘动的云带
      for (let i = 0; i < cloudSprites.length; i++) {
        const c = cloudSprites[i];
        c.sprite.position.x = c.baseX + ((elapsed * c.speed) % 1400) - 700;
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

    // 4座引桥接触暗影
    CONFIG.TRESTLES.forEach((t) => {
      const tAO = new THREE.Mesh(new THREE.PlaneGeometry(20, 56), aoMat);
      tAO.rotation.x = -Math.PI / 2;
      tAO.position.set(t.x, 0.045, -13);
      parent.add(tAO);
    });

    // 4艘靠泊集装箱船接触暗影
    CONFIG.DOCKED_SHIPS.forEach((s) => {
      const sAO = new THREE.Mesh(new THREE.PlaneGeometry(s.length * 1.18, s.beam * 1.65), aoMat);
      sAO.rotation.x = -Math.PI / 2;
      sAO.position.set(s.x, 0.05, s.z);
      parent.add(sAO);
    });
  }

  /**
   * 远景柔和积云粒子带
   */
  function buildCloudLayer(parent, Textures) {
    const THREE = window.THREE;
    const tex = Textures.createCloudTexture();
    const items = [];
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      const baseX = (i * 110) % 1400;
      const y = 145 + (i % 4) * 28;
      const z = -520 - (i % 5) * 95;
      const scale = 190 + (i % 4) * 65;
      sprite.position.set(baseX - 700, y, z);
      sprite.scale.set(scale * 1.8, scale * 0.65, 1);
      parent.add(sprite);
      items.push({ sprite, mat, baseX, speed: 1.6 + (i % 3) * 0.6 });
    }
    return items;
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

    const shoreMat = new THREE.MeshStandardMaterial({ color: 0x4b683e, roughness: 0.95 });
    const bankEdgeMat = new THREE.MeshStandardMaterial({ color: 0x938b7a, roughness: 0.96 });

    const farLand = new THREE.Mesh(new THREE.BoxGeometry(1750, 4.8, 250), shoreMat);
    farLand.position.set(25, 1.8, -485);
    parent.add(farLand);

    const beachSlope = new THREE.Mesh(new THREE.BoxGeometry(1750, 2.2, 26), bankEdgeMat);
    beachSlope.position.set(25, 0.7, -365);
    beachSlope.rotation.x = 0.09;
    parent.add(beachSlope);

    const treeGeo = new THREE.ConeGeometry(3.2, 7.8, 6);
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x3b6331, roughness: 0.9 });
    const treeCount = 260;
    const treeInst = new THREE.InstancedMesh(treeGeo, treeMat, treeCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < treeCount; i++) {
      const tx = -520 + (i * 1060) / treeCount + Math.sin(i * 17) * 6;
      const tz = -376 - ((i * 29) % 36);
      const s = 0.8 + ((i * 13) % 7) * 0.14;
      dummy.position.set(tx, 3.8 + s * 2.2, tz);
      dummy.scale.set(s, s, s);
      dummy.rotation.y = i * 0.7;
      dummy.updateMatrix();
      treeInst.setMatrixAt(i, dummy.matrix);
    }
    treeInst.instanceMatrix.needsUpdate = true;
    parent.add(treeInst);

    const cityGeo = new THREE.BoxGeometry(1, 1, 1);
    const cityMat = new THREE.MeshStandardMaterial({
      color: 0xcbd4de,
      roughness: 0.82,
      emissive: 0xffd28c,
      emissiveIntensity: 0.0,
    });
    if (registry) {
      registry.nightEmissives.push({ mat: cityMat, dayIntensity: 0.0, nightIntensity: 0.32 });
    }

    const buildingCount = 120;
    const cityInst = new THREE.InstancedMesh(cityGeo, cityMat, buildingCount);
    const color = new THREE.Color();
    const tones = [0xc5cfd9, 0xb5c0cb, 0xd4dce4, 0xa8b4c0];
    for (let i = 0; i < buildingCount; i++) {
      const cluster = i < 65 ? -290 + ((i * 43) % 240) : 130 + ((i * 53) % 290);
      const zPos = -418 - ((i * 41) % 125);
      const w = 10 + ((i * 19) % 14);
      const d = 10 + ((i * 23) % 12);
      const h = 14 + ((i * 67) % 52);
      dummy.position.set(cluster, 3.6 + h * 0.5, zPos);
      dummy.scale.set(w, h, d);
      dummy.rotation.y = ((i % 5) - 2) * 0.06;
      dummy.updateMatrix();
      cityInst.setMatrixAt(i, dummy.matrix);
      color.setHex(tones[i % tones.length]);
      cityInst.setColorAt(i, color);
    }
    cityInst.instanceMatrix.needsUpdate = true;
    if (cityInst.instanceColor) cityInst.instanceColor.needsUpdate = true;
    parent.add(cityInst);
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
