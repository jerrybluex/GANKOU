/**
 * 可见天穹 (Visible Sky Dome)
 *
 * 存在的理由：Three.js Sky.js 的 Preetham 物理天空在地平线附近输出无色相过曝白
 * (实测线性 RGB 1.86/1.88/1.90)，而本项目 6 个机位的俯仰角全部落在 -25°~+10°，
 * 永远只能看到这条白带。Sky.js 本身算得对，继续保留用于 PMREM 打光；
 * 可见背景改由本模块的自绘天穹承担，从而完全控制地平线的色相与亮度。
 *
 * 几何：半径 3000 的球体，每帧跟随相机（球心 == 相机位置），
 *       因此 fragment 中 normalize(worldPos - cameraPosition) 就是精确的视线方向。
 * 渲染：depthTest=false / depthWrite=false / renderOrder=-1000 -> 最先绘制且不写深度。
 *       顶点着色器用 .xyww 把 z 钉在远平面，避免 Water.js 镜像通道的斜裁剪投影把它裁掉。
 *
 * 4A 化升级（2026-12-09）：
 *   - 三段式垂直渐变（地平线 / 中层 / 天顶），避免"一层牛奶"的平涂感
 *   - 太阳侧地平线前向散射增亮 + 三级日冕
 *   - 低层积云：域扭曲 FBM + 朝太阳方向偏移采样做自阴影（云底暗、迎光面亮、银边）
 *   - 高层卷云：各向异性拉伸噪声，薄而宽
 *   - 云被地平线薄雾吃掉（与 scene.fog.color 同色），远云不发白
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  const DOME_RADIUS = 3000;

  function buildSkyDome(THREE) {
    const uniforms = {
      uZenith: { value: new THREE.Color(0x2f6fbd) },
      uHorizon: { value: new THREE.Color(0x9dc4e2) },
      uGround: { value: new THREE.Color(0x5e6c72) },
      uHaze: { value: new THREE.Color(0xb9d3e8) },
      uHazeStrength: { value: 0.42 },
      uSunColor: { value: new THREE.Color(0xfff3de) },
      uSunDir: { value: new THREE.Vector3(0.5, 0.4, -0.7).normalize() },
      uSunGlow: { value: 0.55 },
      uSunDisc: { value: 5.0 },
      uCloudAmount: { value: 0.42 },
      uCloudColor: { value: new THREE.Color(0xfdfefe) },
      uCloudDark: { value: new THREE.Color(0x9fb3c4) },
      uCloudSpeed: { value: 0.004 },
      uTime: { value: 0 },
    };

    const material = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vec4 clip = projectionMatrix * viewMatrix * wp;
          gl_Position = clip.xyww;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uHaze;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform vec3 uCloudColor;
        uniform vec3 uCloudDark;
        uniform float uHazeStrength;
        uniform float uSunGlow;
        uniform float uSunDisc;
        uniform float uCloudAmount;
        uniform float uCloudSpeed;
        uniform float uTime;
        varying vec3 vWorldPos;

        float hash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash(i);
          float b = hash(i + vec2(1.0, 0.0));
          float c = hash(i + vec2(0.0, 1.0));
          float d = hash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 5; i++) {
            v += a * vnoise(p);
            p = p * 2.03 + vec2(11.7, 5.3);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vWorldPos - cameraPosition);
          float h = d.y;
          vec3 sunDir = normalize(uSunDir);
          float sd = max(dot(d, sunDir), 0.0);

          // 三段式垂直渐变：地平线 -> 中层 -> 天顶
          float t = clamp(h, 0.0, 1.0);
          vec3 mid = mix(uHorizon, uZenith, 0.5);
          vec3 col = mix(uHorizon, mid, smoothstep(0.0, 0.18, t));
          col = mix(col, uZenith, smoothstep(0.12, 0.78, t));

          // 太阳一侧的地平线前向散射增亮
          col += uSunColor * pow(sd, 4.0) * 0.16 * (1.0 - t);

          // 太阳：盘 + 三级日冕
          float disc = smoothstep(0.99950, 0.99985, sd);
          float glow = pow(sd, 220.0) * 0.70 + pow(sd, 28.0) * 0.22 + pow(sd, 5.0) * 0.08;

          // 云：低层积云（域扭曲 + 朝太阳偏移采样做自阴影）+ 高层卷云
          float cloudAlpha = 0.0;
          vec3 cloudCol = vec3(0.0);
          if (uCloudAmount > 0.001 && h > 0.0) {
            vec2 drift = vec2(uTime * uCloudSpeed, uTime * uCloudSpeed * 0.45);

            vec2 cp = d.xz / (h + 0.09);
            vec2 q = cp * 0.62 + drift;
            vec2 warp = vec2(fbm(q * 1.7 + 3.1), fbm(q * 1.7 + 9.4)) - 0.5;
            float f = fbm(q + warp * 0.55);
            float cov = smoothstep(0.52 - uCloudAmount * 0.24, 0.78, f);

            vec2 sunXZ = normalize(sunDir.xz + vec2(1e-4));
            float f2 = fbm(q + warp * 0.55 + sunXZ * 0.22);
            float lit = clamp(0.55 + (f - f2) * 2.2, 0.0, 1.0);
            vec3 cc = mix(uCloudDark, uCloudColor, lit);
            cc += uSunColor * pow(sd, 7.0) * 0.35;
            cc = mix(cc, uHaze, exp(-h * 9.0) * 0.55);

            float fade = smoothstep(0.015, 0.16, h);
            float cumulus = cov * clamp(uCloudAmount * 1.5, 0.0, 1.0) * fade;

            vec2 cp2 = d.xz / (h + 0.05);
            float c2 = fbm(cp2 * vec2(0.35, 1.15) + vec2(drift.x * 0.6, 0.0) + 17.0);
            float cirrus = smoothstep(0.52, 0.86, c2) * 0.32 * smoothstep(0.05, 0.35, h) * uCloudAmount;

            cloudAlpha = max(cumulus, cirrus);
            cloudCol = mix(cc, uCloudColor, cirrus * (1.0 - cumulus));
          }

          col += uSunColor * (disc * uSunDisc + glow * uSunGlow) * (1.0 - cloudAlpha * 0.75);
          col = mix(col, cloudCol, cloudAlpha);

          // 地平线有色薄雾（与 scene.fog.color 同色，保证与场景雾无缝衔接）
          float haze = exp(-abs(h) * 11.0) * uHazeStrength;
          col = mix(col, uHaze, haze);

          // 地平线以下：远水/陆域被大气吃掉后的颜色（偏雾色，避免水面被远裁剪面切掉时露黑）
          col = mix(col, mix(uHaze, uGround, 0.3), smoothstep(0.0, -0.10, h));

          gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
        }
      `,
    });

    const mesh = new THREE.Mesh(new THREE.SphereGeometry(DOME_RADIUS, 96, 48), material);
    mesh.name = 'SkyDome';
    mesh.renderOrder = -1000;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    function setPreset(preset, sunDir) {
      const sky = preset.sky;
      uniforms.uZenith.value.setHex(sky.zenith);
      uniforms.uHorizon.value.setHex(sky.horizon);
      uniforms.uGround.value.setHex(sky.ground);
      uniforms.uHaze.value.setHex(sky.haze);
      uniforms.uHazeStrength.value = sky.hazeStrength;
      uniforms.uSunColor.value.setHex(preset.sunColor);
      uniforms.uSunDir.value.copy(sunDir).normalize();
      uniforms.uSunGlow.value = sky.sunGlow;
      uniforms.uSunDisc.value = sky.sunDisc;
      uniforms.uCloudAmount.value = sky.cloudAmount;
      uniforms.uCloudColor.value.setHex(sky.cloudColor);
      uniforms.uCloudDark.value.setHex(sky.cloudDark);
      uniforms.uCloudSpeed.value = sky.cloudSpeed;
    }

    return { mesh, setPreset, material };
  }

  window.PortTwin.SkyDome = { buildSkyDome, DOME_RADIUS };
})();
