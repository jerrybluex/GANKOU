# 阳逻港数字孪生 · 写实度重构 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在不引入任何外部二进制素材的前提下，消除"白天空 + 白江面 + 网格地板 + 积木远景"四类破绽，把场景写实度从"示意图"提升到"可信的数字孪生渲染"。

**Architecture:** 把"用于打光的物理天空"（`Sky.js`，继续驱动 PMREM）与"看得见的天空"（新增自绘天穹 `js/skydome.js`）解耦；用重写的程序化 PBR 贴图工厂（`js/textures.js`）替换被拉伸成网格的地面贴图；用 `Water.js` 的 `size` uniform 修正江面波纹尺度；用静态几何合并把 draw call 从 ~4300 降到 <900。

**Tech Stack:** Three.js r162（CDN importmap，无构建步骤）、原生 ES2020、Canvas 2D 程序化贴图、`node --check` 语法门禁、Playwright（浏览器内核已缓存于 `ms-playwright`）做视觉/像素级验收。

## Global Constraints

- **零外部二进制素材**：不新增 `.png/.jpg/.hdr/.glb` 文件；所有贴图必须由 `js/textures.js` 用 Canvas 2D 程序化生成。
- **不引入 npm 依赖**：不创建 `package.json`、不装包。项目保持"静态文件 + `node server.mjs`"形态。
- **业务逻辑零改动**：`config.js` 的 `STS_CRANES / DOCKED_SHIPS / YARD_BLOCKS / RTG_CRANES / CAMERAS`、`js/hud.js` 的 KPI/事件流水/拾取/相机预设、`js/traffic.js` 的装卸状态机一律不动。
- **全局命名空间**：一律挂到 `window.PortTwin.*`；模块顶层不得出现 `window.THREE` 引用（现有约定）。
- **保留两套天空**：`Sky.js` 保留但 `visible = false`，仅供 `rebuildPMREM()` 打光使用。
- **雾色与天穹地平线色必须同源**：`config.js` 中 `fog.color` 与 `sky.haze` 取同一个常量，否则地平线会出现接缝。
- **语法门禁**：每个 JS 文件改动后必须通过 `node --check <file>`（零依赖）。
- **视觉门禁**：每个 Task 结束后必须用 Playwright 打开 `http://127.0.0.1:8080/` 截图核对，控制台不得有报错。
- **性能门禁**：Task 8 结束时 `renderer.info.render.calls`（`autoReset=false` 后的**整帧跨所有 pass 总数**）
  **< 6000**，且 1600×900 下 FPS ≥ 45。
  实测基线为 **19289 calls / 919143 triangles / 18 FPS**（主通道 + 阴影 + 水面镜像 + GTAO 法线 + Bloom 共 4~5 遍场景绘制）。
  不要用单 pass 的数字做判断——`autoReset=true` 时 `renderer.info` 只反映最后一个 pass。

---

## File Structure

| 文件 | 职责 | 状态 |
|---|---|---|
| `js/skydome.js` | **新增**。可见天穹（垂直渐变 + 地平线有色雾 + 太阳盘/辉光 + FBM 云带）。导出 `buildSkyDome(THREE)` | Create |
| `js/config.js` | 大气预设扩展：`sky` / `water` / `fog` 三组子对象，替换扁平的 `skyTop/skyHorizon/fogColor/fogDensity/waterColor/...` | Modify |
| `js/textures.js` | 程序化贴图工厂：重写 `createConcretePBR`、拆分 `createRoadTexture`、新增 `createPaintedSteelPBR` / `createCityWindowTexture` / `createRoadSurfaceTexture` / `createRoadMarkingTexture`；删除 `createCloudTexture` | Modify |
| `js/environment.js` | 天穹接线、江面 `size`/水色、雾参数、远景城市窗光与分层、删除云 Sprite | Modify |
| `js/infrastructure.js` | `makeSurfaceMaterial()` 逐面设定贴图尺度；场坪/码头面顶点色脏污；道路改用面层+标线双贴图；体积光锥软化；夜间点光源白天移除 | Modify |
| `js/cranes.js` | 钢结构改用磨损漆面材质；每台吊机静态构件合并 | Modify |
| `js/yard.js` | 堆场箱区与散货堆脚下追加接触 AO 贴片 | Modify |
| `js/main.js` | `window.PortTwin.debug` 调试/验收接口；GTAO 参数；三档画质；`renderer.info.autoReset = false` | Modify |
| `js/hud.js` | `btn-quality` 由二态改三态（极致/均衡/流畅） | Modify |
| `docs/verification/` | 每个 Task 的验收截图与读数 | Create |

---

## Task 1: 版本控制基线 + 验收接缝

**Files:**
- Create: `.gitignore`
- Modify: `js/main.js`（在 `init()` 内 `requestAnimationFrame(animate)` 之前加入 debug 接口；`animate()` 内加 `renderer.info.reset()`）
- Create: `docs/verification/README.md`

**Interfaces:**
- Consumes: 无
- Produces:
  - `window.PortTwin.debug.scene` → `THREE.Scene`
  - `window.PortTwin.debug.camera` → `THREE.PerspectiveCamera`
  - `window.PortTwin.debug.renderer` → `THREE.WebGLRenderer`
  - `window.PortTwin.debug.controls` → `OrbitControls`
  - `window.PortTwin.debug.probe(points: Array<[number, number]>)` → `Array<{x:number,y:number,rgb:[number,number,number]}>`，把场景渲染到 `FloatType` RT 后按 NDC 坐标回读**线性** RGB（未经色调映射）
  - `window.PortTwin.debug.stats()` → `{calls:number, triangles:number, fps:number}`

**Rationale for the seam:** 本项目没有任何自动化测试框架，且所有验收指标都是"画面长什么样"。
把像素回读做成应用内的一个正式调试接口，比引入 npm 测试栈更轻，且能被后续每个 Task 复用。

- [ ] **Step 1: 初始化 git 仓库并提交当前状态（回滚保险）**

```bash
cd "D:/项目/GANKOU"
git init
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "chore: 写实度重构前的基线快照"
```

预期：输出 `[master (root-commit) <hash>] chore: 写实度重构前的基线快照`。

- [ ] **Step 2: 写 `.gitignore`**

```
node_modules/
.playwright-mcp/
docs/verification/**/*.png
```

- [ ] **Step 3: 在 `js/main.js` 加入 debug 接口**

在 `main.js` 中，把 `init()` 内这段：

```js
    let prevTime = performance.now();
```

改为：

```js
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
```

同时在 `animate()` 函数体开头（`requestAnimationFrame(animate);` 之后）插入：

```js
      renderer.info.reset();
```

- [ ] **Step 4: 语法门禁**

Run: `node --check js/main.js`
Expected: 无输出，退出码 0。

- [ ] **Step 5: 起服务并验证 debug 接口可用**

```bash
cd "D:/项目/GANKOU" && node server.mjs
```

用 Playwright 打开 `http://127.0.0.1:8080/`，等待 8 秒后执行：

```js
() => {
  const d = window.PortTwin.debug;
  return JSON.stringify({
    hasDebug: !!d,
    stats: d.stats(),
    probe: d.probe([[0, 0.4]]),
  });
}
```

Expected：`hasDebug` 为 `true`；`probe` 返回一个元素的数组，`rgb` 为三个浮点数（非全 0）。

- [ ] **Step 6: 记录基线截图与读数**

执行 `browser_evaluate` 切到 overview 机位与 day 大气，截图保存为
`docs/verification/baseline-01-day-overview.png`，并记录 `d.stats()`。

- [ ] **Step 7: 提交**

```bash
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "feat: 加入 debug 验收接口（像素探针 + 渲染统计）与 git 基线"
```

---

## Task 2: 可见天穹 `js/skydome.js`（P0-1，根因修复）

**Files:**
- Create: `js/skydome.js`
- Modify: `index.html`（在 `js/config.js` 之后插入 `<script defer src="js/skydome.js"></script>`）
- Modify: `js/config.js`（`ATMOSPHERES` 四态各增加 `sky: {...}` 子对象）
- Modify: `js/environment.js`（接入天穹；`physicalSky.visible = false`；`scene.background = null`；`setAtmosphere` 同步天穹 uniform）

**Interfaces:**
- Consumes: `window.PortTwin.CONFIG.ATMOSPHERES[mode].sky`、`window.THREE`
- Produces:
  - `window.PortTwin.SkyDome.buildSkyDome(THREE)` → `{ mesh: THREE.Mesh, setPreset(preset: object, sunDir: THREE.Vector3): void }`
  - `preset.sky` 字段：`zenith, horizon, ground, haze, hazeStrength, sunGlow, sunDisc, cloudAmount, cloudColor, cloudDark, cloudSpeed`

**背景（为什么不能继续用 `Sky.js` 当背景）：**
实测 `Sky.js` 在地平线附近输出线性 RGB `(1.86, 1.88, 1.90)`——过曝且无色相；
天顶是 `(0.60, 0.95, 1.36)`——正确。而 6 个机位俯仰角全在 `-25°~+10°`，
**只看得到地平线那条白带**。所以必须换掉可见背景，而不是调 `Sky.js` 的参数。

- [ ] **Step 1: 新建 `js/skydome.js`**

完整内容：

```js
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
          gl_Position = projectionMatrix * viewMatrix * wp;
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

          // 垂直渐变：地平线 -> 天顶
          float t = pow(clamp(smoothstep(-0.02, 1.0, h), 0.0, 1.0), 0.42);
          vec3 col = mix(uHorizon, uZenith, t);

          // 地平线以下：江面与陆域反照的暗色
          col = mix(col, uGround, smoothstep(0.0, -0.10, h));

          // 地平线有色薄雾抬升（与 scene.fog.color 同色，保证接缝不可见）
          float haze = exp(-abs(h) * 13.0) * uHazeStrength;
          col = mix(col, uHaze, haze);

          // 太阳：盘 + 两级辉光
          float sd = max(dot(d, normalize(uSunDir)), 0.0);
          float disc = smoothstep(0.99955, 0.99988, sd);
          float glow = pow(sd, 160.0) * 0.55 + pow(sd, 9.0) * 0.14;
          col += uSunColor * (disc * uSunDisc + glow * uSunGlow);

          // 程序化云带：投影到 h 上方平面，地平线方向被自然压扁
          if (uCloudAmount > 0.001 && h > 0.0) {
            vec2 cp = d.xz / max(h, 0.055);
            cp = cp * 0.55 + vec2(uTime * uCloudSpeed, uTime * uCloudSpeed * 0.45);
            float f = fbm(cp);
            float cov = smoothstep(0.54 - uCloudAmount * 0.26, 0.80, f);
            float shade = smoothstep(0.42, 0.96, f);
            vec3 cloudCol = mix(uCloudDark, uCloudColor, shade);
            cloudCol = mix(cloudCol, uSunColor, pow(sd, 5.0) * 0.30);
            float fade = smoothstep(0.0, 0.14, h);
            col = mix(col, cloudCol, clamp(cov * uCloudAmount * 1.6, 0.0, 1.0) * fade);
          }

          gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
        }
      `,
    });

    const mesh = new THREE.Mesh(new THREE.SphereGeometry(DOME_RADIUS, 96, 48), material);
    mesh.name = 'SkyDome';
    mesh.renderOrder = -1000;
    mesh.frustumCulled = false;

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
```

- [ ] **Step 2: 在 `index.html` 注册脚本**

在 `<script defer src="js/textures.js"></script>` 这一行**之后**插入：

```html
  <script defer src="js/skydome.js"></script>
```

（`skydome.js` 不依赖 `window.THREE`，但必须在 `main.js` 之前加载。）

- [ ] **Step 3: `js/config.js` 扩展大气预设**

把 `ATMOSPHERES.day` 里的 `skyTop / skyHorizon / fogColor / fogDensity / cloudDensity` 六行，
替换为：

```js
        sky: {
          zenith: 0x2f6fbd,
          horizon: 0x9dc4e2,
          ground: 0x5e6c72,
          haze: 0xb9d3e8,
          hazeStrength: 0.42,
          sunGlow: 0.55,
          sunDisc: 5.0,
          cloudAmount: 0.42,
          cloudColor: 0xfdfefe,
          cloudDark: 0x9fb3c4,
          cloudSpeed: 0.004,
        },
        fog: {
          color: 0xb9d3e8,
          density: 0.00022,
        },
```

`golden` 替换为：

```js
        sky: {
          zenith: 0x2a4a7c,
          horizon: 0xe8a濃,
          ground: 0x4a3a34,
          haze: 0xe0a878,
          hazeStrength: 0.52,
          sunGlow: 0.95,
          sunDisc: 6.5,
          cloudAmount: 0.52,
          cloudColor: 0xffd0a2,
          cloudDark: 0x8a6a72,
          cloudSpeed: 0.003,
        },
        fog: {
          color: 0xe0a878,
          density: 0.00030,
        },
```

> ⚠️ 上面 `golden.horizon` 的字面量 `0xe8a濃` 是占位错误，**必须**写成 `0xe8a05a`。
> 落盘时以 `0xe8a05a` 为准。

`mist` 替换为：

```js
        sky: {
          zenith: 0x7d93a8,
          horizon: 0xc6d3dc,
          ground: 0x5c666a,
          haze: 0xccd8e0,
          hazeStrength: 0.68,
          sunGlow: 0.30,
          sunDisc: 2.0,
          cloudAmount: 0.72,
          cloudColor: 0xdfe6ec,
          cloudDark: 0x9aa6ae,
          cloudSpeed: 0.005,
        },
        fog: {
          color: 0xccd8e0,
          density: 0.00090,
        },
```

`night` 替换为：

```js
        sky: {
          zenith: 0x03080f,
          horizon: 0x0d1d36,
          ground: 0x050a12,
          haze: 0x14263f,
          hazeStrength: 0.40,
          sunGlow: 0.18,
          sunDisc: 1.2,
          cloudAmount: 0.20,
          cloudColor: 0x2a3c56,
          cloudDark: 0x0a1220,
          cloudSpeed: 0.002,
        },
        fog: {
          color: 0x14263f,
          density: 0.00042,
        },
```

- [ ] **Step 4: `js/environment.js` 接入天穹**

在 `createEnvironment()` 内，把

```js
    scene.background = new THREE.Color(CONFIG.ATMOSPHERES.day.skyHorizon);
```

改为

```js
    scene.background = null;
```

紧接着在其后插入天穹的创建与挂载：

```js
    // 可见天穹（承担背景 + 太阳 + 云带）；physicalSky 保留但仅用于 PMREM 打光
    const skyDome = window.PortTwin.SkyDome.buildSkyDome(THREE);
    envGroup.add(skyDome.mesh);
```

把 `physicalSky` 的创建块改为不加入场景（仅在 rebuildPMREM 里另建一份）：

```js
    if (ThreeExtras.Sky) {
      physicalSky = new ThreeExtras.Sky();
      physicalSky.scale.setScalar(4500);
      // 可见背景交给 skyDome；physicalSky 仅在 rebuildPMREM 中作为独立场景使用
      envGroup.add(physicalSky);
      physicalSky.visible = false;
    } else {
```

在 `setAtmosphere(mode)` 里，把

```js
      fog.color.setHex(preset.fogColor);
      fog.density = preset.fogDensity;
      scene.background.setHex(preset.skyHorizon);
```

改为

```js
      fog.color.setHex(preset.fog.color);
      fog.density = preset.fog.density;
      skyDome.setPreset(preset, keyDir);
```

把 `physicalSky` 那段 uniform 同步改为（**只驱动 PMREM 用的那份，不再影响可见背景**）：

```js
      if (physicalSky) {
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
```

把 `rebuildPMREM()` 里降级路径的 `preset.skyTop / preset.skyHorizon / preset.waterDeep` 改为
`preset.sky.zenith / preset.sky.horizon / preset.water.deep`（`water.deep` 在 Task 3 引入，
本 Task 先保留 `preset.waterDeep` 不动，避免跨任务耦合）。

在 `update(elapsed)` 里追加天穹时间推进与跟随相机：

```js
      skyDome.material.uniforms.uTime.value = elapsed;
```

- [ ] **Step 5: 天穹跟随相机**

`update()` 需要相机引用。把 `env.update(elapsed)` 的调用链改为 `env.update(elapsed, camera)`：

- `js/main.js`：`env.update(elapsed);` → `env.update(elapsed, camera);`
- `js/environment.js`：`function update(elapsed) {` → `function update(elapsed, camera) {`
  并在函数体开头插入：

```js
      if (camera) skyDome.mesh.position.copy(camera.position);
```

- [ ] **Step 6: 语法门禁**

Run:
```bash
node --check js/skydome.js && node --check js/config.js && node --check js/environment.js && node --check js/main.js
```
Expected: 无输出，退出码 0。

- [ ] **Step 7: 像素级验收：地平线天空必须有色相**

打开 `http://127.0.0.1:8080/`，切到 overview 机位（`document.querySelector('[data-cam="overview"]').click()`），
等 3 秒，然后执行：

```js
() => {
  const d = window.PortTwin.debug;
  // [ndcX, ndcY]：地平线附近与天顶各取一点
  return JSON.stringify(d.probe([[0.0, 0.30], [0.0, 0.02]]));
}
```

Expected：
- 地平线点 `rgb` 的 **B 通道显著大于 R 通道**（差值 > 0.06），证明不再是无彩色；
- 地平线点 **任一通道不超过 1.6**（不再是 1.86 的过曝白）；
- 天顶点 B > R。

若地平线仍是无彩色：检查 `fog.color` 与 `sky.haze` 是否同源、`uHazeStrength` 是否 > 0.3。

- [ ] **Step 8: 截图存档并提交**

截图 `docs/verification/task2-sky-day.png`，然后：

```bash
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "feat(sky): 新增可见天穹模块，物理天空降级为仅打光"
```

---

## Task 3: 江面波纹尺度 + 浑浊水色 + 雾参数（P0-2 / P0-3）

**Files:**
- Modify: `js/config.js`（四态各增加 `water: {...}` 子对象）
- Modify: `js/environment.js`（`Water` 构造传 `size`；`setAtmosphere` 同步水色与 `size`；雾参数）

**Interfaces:**
- Consumes: `preset.water = { color, deep, shallow, skyReflect, distortionScale, size }`
- Produces: 江面主导波纹周期 = `103 / size` 米（依据 `Water.js:162` 的 `getNoise(worldPosition.xz * size)` 与 `getNoise` 内部 `/103`）

- [ ] **Step 1: `js/config.js` 增加 `water` 子对象**

`day` 预设中，在 `fog: { ... }` 之后插入：

```js
        water: {
          color: 0x2f4f4a,
          deep: 0x223b39,
          shallow: 0x46665c,
          skyReflect: 0x9fc3e2,
          distortionScale: 1.1,
          size: 12,
        },
```

`golden`：

```js
        water: {
          color: 0x2a3a44,
          deep: 0x1d2a33,
          shallow: 0x4a5460,
          skyReflect: 0xe0a878,
          distortionScale: 1.2,
          size: 12,
        },
```

`mist`：

```js
        water: {
          color: 0x46565c,
          deep: 0x36434a,
          shallow: 0x64747c,
          skyReflect: 0xccd8e0,
          distortionScale: 0.8,
          size: 14,
        },
```

`night`：

```js
        water: {
          color: 0x0a1a24,
          deep: 0x061219,
          shallow: 0x102838,
          skyReflect: 0x1a365c,
          distortionScale: 1.0,
          size: 12,
        },
```

并删除原扁平的 `waterColor / waterDistortion / waterDeep / waterShallow / waterSkyReflect` 五行（每态各一组）。

- [ ] **Step 2: `js/environment.js` 传 `size`**

把 `Water` 构造块：

```js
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
```

改为：

```js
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
```

- [ ] **Step 3: `js/environment.js` 的 `setAtmosphere` 同步水参数**

把：

```js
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
```

改为：

```js
      if (planarWater) {
        const wu = planarWater.material.uniforms;
        wu.sunDirection.value.copy(keyDir).normalize();
        wu.sunColor.value.setHex(preset.sunColor);
        wu.waterColor.value.setHex(preset.water.color);
        wu.distortionScale.value = preset.water.distortionScale;
        wu.size.value = preset.water.size;
      } else if (fallbackWaterUniforms) {
        fallbackWaterUniforms.uSunDir.value.copy(keyDir);
        fallbackWaterUniforms.uSunColor.value.setHex(preset.sunColor);
        fallbackWaterUniforms.uDeepColor.value.setHex(preset.water.deep);
        fallbackWaterUniforms.uShallowColor.value.setHex(preset.water.shallow);
        fallbackWaterUniforms.uSkyReflect.value.setHex(preset.water.skyReflect);
      }
```

并把 `rebuildPMREM()` 里的 `preset.waterDeep` 改为 `preset.water.deep`。

- [ ] **Step 4: 语法门禁 + 残留引用检查**

```bash
node --check js/config.js && node --check js/environment.js
grep -n "preset.waterColor\|preset.waterDistortion\|preset.waterDeep\|preset.waterShallow\|preset.waterSkyReflect\|preset.fogColor\|preset.fogDensity\|preset.skyTop\|preset.skyHorizon" js/*.js
```

Expected：`node --check` 无输出；`grep` **无任何匹配行**（有匹配说明还有漏改的引用）。

- [ ] **Step 5: 像素级验收：江面必须有波纹结构且呈浑浊色**

切到 river 机位（`document.querySelector('[data-cam="river"]').click()`），等 3 秒，执行：

```js
() => {
  const d = window.PortTwin.debug;
  // 江面上取两个相邻点（相差约 1% 画幅）与一个远处点
  const pts = [[0.0, -0.05], [0.02, -0.05], [0.0, -0.18]];
  const out = d.probe(pts);
  return JSON.stringify({
    out,
    size: (() => {
      let s = null;
      d.scene.traverse(o => { if (o.material?.uniforms?.size && o.material?.uniforms?.waterColor) s = o.material.uniforms.size.value; });
      return s;
    })(),
  });
}
```

Expected：
- `size` 为 `12`；
- 前两个相邻点的 `rgb` **至少一个通道相差 > 0.01**，证明江面存在波纹结构（不是一块平涂色）；
- 三个点的 **任一通道都 < 1.2**（重构前该处是 1.86 的过曝白）。

注意不要断言"水色偏绿"：掠射角下 `Water.js` 的 `reflectance → 1`，
江面颜色由**反射到的天穹**决定（此时应偏蓝），水色 uniform 只在俯视角度起作用。

- [ ] **Step 6: 截图存档并提交**

```bash
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "feat(water): 修正江面波纹尺度(size=12)并改用浑浊青灰水色，雾密度下调"
```

---

## Task 4: 码头面 / 场坪程序化 PBR 重做（P1-5，治"科幻网格地板"）

**Files:**
- Modify: `js/textures.js`（重写 `createConcretePBR`；`createRoadTexture` 拆成 `createRoadSurfaceTexture` + `createRoadMarkingTexture`；新增 `createRoadTexture` 兼容包装）
- Modify: `js/infrastructure.js`（新增 `makeSurfaceMaterial()`；按面设定 repeat；场坪/码头面顶点色脏污；道路换新贴图）

**Interfaces:**
- Consumes: 无（纯程序化）
- Produces:
  - `Textures.createConcretePBR()` → `{ map, normalMap, roughnessMap }`，`repeat` 为 `(1,1)`，1 个 tile = **8 m × 8 m**
  - `Textures.createRoadSurfaceTexture()` → `THREE.Texture`（纵向无缝的沥青面层）
  - `Textures.createRoadMarkingTexture()` → `THREE.Texture`（沿 V 连续的边线 + 中心黄虚线）
  - `infrastructure.js` 内部 `makeSurfaceMaterial(pbr, opts)` → `THREE.MeshStandardMaterial`

**Why 8 m:** 场坪 428×204 m、码头 420×24 m。当前 `repeat(16,10)` 让 512px 贴图覆盖 26.75×20.4 m，
且 2px 骨料噪点被拉成米级方块 + 64px 缝距形成 3.3 m 网格。改用 1024px / 8 m，
骨料落在 1–1.5 cm、缝距 4 m —— 都在真实尺度内。

- [ ] **Step 1: 重写 `js/textures.js` 的 `createConcretePBR`**

把整个 `createConcretePBR` 函数替换为：

```js
  /**
   * 码头/堆场混凝土面 PBR (map + normalMap + roughnessMap)
   * 1 个 tile = 8m x 8m (1024px => 128px/m)：骨料 1-2px (1-1.5cm)、板缝 4m 一道。
   * 叠加逐板色差、裂缝、油渍、轮胎痕、沥青修补块与积水，
   * 消除"贴图被拉伸成米级方格"的科幻网格观感。
   */
  function createConcretePBR() {
    if (cache.has('concretePBR')) return cache.get('concretePBR');
    const THREE = window.THREE;
    const S = 1024; // 8m @ 128px/m

    const mapC = makeCanvas(S, S);
    const mctx = mapC.getContext('2d');
    const hC = makeCanvas(S, S);
    const hctx = hC.getContext('2d');
    const rC = makeCanvas(S, S);
    const rctx = rC.getContext('2d');

    mctx.fillStyle = '#9a9a96';
    mctx.fillRect(0, 0, S, S);
    hctx.fillStyle = '#7a7a7a';
    hctx.fillRect(0, 0, S, S);
    rctx.fillStyle = '#e2e2e2';
    rctx.fillRect(0, 0, S, S);

    // 逐板色差：4x4 = 16 块，每块 4m，整体明度随机偏移 +-6%
    for (let by = 0; by < 4; by++) {
      for (let bx = 0; bx < 4; bx++) {
        const d = ((bx * 7 + by * 13) % 11) - 5; // -5..+5
        mctx.fillStyle = `rgba(${d > 0 ? 255 : 0},${d > 0 ? 255 : 0},${d > 0 ? 255 : 0},${Math.abs(d) * 0.022})`;
        mctx.fillRect(bx * 256, by * 256, 256, 256);
      }
    }

    // 骨料：1-2px 随机点（1-1.5cm）
    for (let i = 0; i < 42000; i++) {
      const x = (i * 73) % S;
      const y = (i * 137) % S;
      const v = 138 + ((i * 29) % 44);
      mctx.fillStyle = `rgba(${v},${v},${v - 2},0.5)`;
      mctx.fillRect(x, y, 1 + (i % 2), 1 + ((i >> 1) % 2));
      const hv = 108 + ((i * 37) % 30);
      hctx.fillStyle = `rgba(${hv},${hv},${hv},0.45)`;
      hctx.fillRect(x, y, 1, 1);
    }

    // 沥青修补块
    for (let i = 0; i < 3; i++) {
      const px = (i * 331) % (S - 260);
      const py = (i * 197) % (S - 220);
      const pw = 150 + ((i * 53) % 120);
      const ph = 120 + ((i * 91) % 100);
      mctx.fillStyle = 'rgba(38, 40, 44, 0.72)';
      mctx.fillRect(px, py, pw, ph);
      rctx.fillStyle = 'rgba(190, 190, 190, 0.7)';
      rctx.fillRect(px, py, pw, ph);
    }

    // 油渍 / 柴油斑
    for (let i = 0; i < 26; i++) {
      const px = (i * 271) % S;
      const py = (i * 419) % S;
      const rad = 16 + ((i * 17) % 46);
      const g = mctx.createRadialGradient(px, py, rad * 0.15, px, py, rad);
      g.addColorStop(0.0, 'rgba(28, 26, 24, 0.42)');
      g.addColorStop(0.6, 'rgba(40, 38, 34, 0.18)');
      g.addColorStop(1.0, 'rgba(40, 38, 34, 0.0)');
      mctx.fillStyle = g;
      mctx.beginPath();
      mctx.arc(px, py, rad, 0, Math.PI * 2);
      mctx.fill();

      const rg = rctx.createRadialGradient(px, py, rad * 0.15, px, py, rad);
      rg.addColorStop(0.0, 'rgba(110, 110, 110, 0.5)');
      rg.addColorStop(1.0, 'rgba(110, 110, 110, 0.0)');
      rctx.fillStyle = rg;
      rctx.beginPath();
      rctx.arc(px, py, rad, 0, Math.PI * 2);
      rctx.fill();
    }

    // 轮胎痕：2 条平行弧带
    for (let t = 0; t < 2; t++) {
      const y0 = 180 + t * 190;
      mctx.strokeStyle = 'rgba(34, 34, 36, 0.20)';
      mctx.lineWidth = 26;
      mctx.beginPath();
      mctx.moveTo(-40, y0);
      mctx.bezierCurveTo(S * 0.3, y0 + 34, S * 0.7, y0 - 30, S + 40, y0 + 8);
      mctx.stroke();
      rctx.strokeStyle = 'rgba(150, 150, 150, 0.35)';
      rctx.lineWidth = 26;
      rctx.beginPath();
      rctx.moveTo(-40, y0);
      rctx.bezierCurveTo(S * 0.3, y0 + 34, S * 0.7, y0 - 30, S + 40, y0 + 8);
      rctx.stroke();
    }

    // 裂缝：随机折线
    for (let i = 0; i < 9; i++) {
      let x = (i * 149) % S;
      let y = (i * 251) % S;
      mctx.strokeStyle = 'rgba(58, 58, 58, 0.5)';
      mctx.lineWidth = 1 + (i % 2);
      mctx.beginPath();
      mctx.moveTo(x, y);
      for (let k = 0; k < 7; k++) {
        x += ((i * 13 + k * 57) % 70) - 35;
        y += ((i * 29 + k * 83) % 70) - 35;
        mctx.lineTo(x, y);
      }
      mctx.stroke();
    }

    // 板缝：每 4m (512px) 一道凹槽
    for (let g = 0; g <= S; g += 512) {
      mctx.strokeStyle = 'rgba(62, 62, 64, 0.62)';
      mctx.lineWidth = 3;
      mctx.beginPath();
      mctx.moveTo(g, 0);
      mctx.lineTo(g, S);
      mctx.moveTo(0, g);
      mctx.lineTo(S, g);
      mctx.stroke();

      hctx.strokeStyle = '#1e1e1e';
      hctx.lineWidth = 4;
      hctx.beginPath();
      hctx.moveTo(g, 0);
      hctx.lineTo(g, S);
      hctx.moveTo(0, g);
      hctx.lineTo(S, g);
      hctx.stroke();

      // 缝边积水：粗糙度降低
      rctx.strokeStyle = 'rgba(128, 128, 128, 0.75)';
      rctx.lineWidth = 10;
      rctx.beginPath();
      rctx.moveTo(g, 0);
      rctx.lineTo(g, S);
      rctx.moveTo(0, g);
      rctx.lineTo(S, g);
      rctx.stroke();
    }

    const map = new THREE.CanvasTexture(mapC);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(1, 1);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;

    const normalMap = heightCanvasToNormalTexture(hC, 1.25, 1, 1);
    normalMap.wrapS = THREE.RepeatWrapping;
    normalMap.wrapT = THREE.RepeatWrapping;

    const roughnessMap = new THREE.CanvasTexture(rC);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(1, 1);

    const res = { map, normalMap, roughnessMap, metersPerTile: 8 };
    cache.set('concretePBR', res);
    return res;
  }
```

- [ ] **Step 2: 拆分道路贴图**

把 `createRoadTexture` 替换为下面两个函数 + 一个兼容包装：

```js
  /**
   * 沥青路面层：纵向可无缝平铺，不含任何横向标线
   * （旧实现把"边线 + 中心黄虚线"画进同一张图却沿长度方向平铺，
   *   导致每 14m 重复出现一整组横向白条。）
   */
  function createRoadSurfaceTexture() {
    if (cache.has('roadSurface')) return cache.get('roadSurface');
    const THREE = window.THREE;
    const S = 512;
    const canvas = makeCanvas(S, S);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#3e4249';
    ctx.fillRect(0, 0, S, S);

    // 骨料
    for (let i = 0; i < 16000; i++) {
      const x = (i * 67) % S;
      const y = (i * 113) % S;
      const v = 48 + ((i * 29) % 42);
      ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.55)`;
      ctx.fillRect(x, y, 1 + (i % 2), 1);
    }

    // 轮迹压深带
    for (const cx of [S * 0.31, S * 0.69]) {
      const g = ctx.createLinearGradient(cx - 42, 0, cx + 42, 0);
      g.addColorStop(0.0, 'rgba(24, 26, 30, 0.0)');
      g.addColorStop(0.5, 'rgba(24, 26, 30, 0.30)');
      g.addColorStop(1.0, 'rgba(24, 26, 30, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - 42, 0, 84, S);
    }

    // 纵向施工缝
    ctx.fillStyle = 'rgba(18, 20, 24, 0.45)';
    ctx.fillRect(0, 0, 3, S);

    // 补丁
    for (let i = 0; i < 5; i++) {
      const px = (i * 173) % S;
      const py = (i * 251) % S;
      ctx.fillStyle = 'rgba(28, 30, 34, 0.45)';
      ctx.fillRect(px, py, 60 + ((i * 37) % 90), 40 + ((i * 61) % 70));
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    cache.set('roadSurface', tex);
    return tex;
  }

  /**
   * 道路标线层：U 向只有一条边线，V 向连续，配合面层使用
   */
  function createRoadMarkingTexture() {
    if (cache.has('roadMarking')) return cache.get('roadMarking');
    const THREE = window.THREE;
    const S = 256;
    const canvas = makeCanvas(S, S);
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, S, S);

    // 两侧白色实线
    ctx.fillStyle = 'rgba(232, 237, 242, 0.88)';
    ctx.fillRect(14, 0, 7, S);
    ctx.fillRect(S - 21, 0, 7, S);

    // 中央黄色虚线：沿 V 周期重复
    ctx.fillStyle = 'rgba(242, 184, 36, 0.9)';
    for (let y = 0; y < S; y += 64) {
      ctx.fillRect(S / 2 - 4, y, 8, 38);
    }

    // 使用痕迹
    ctx.fillStyle = 'rgba(40, 44, 50, 0.18)';
    for (let i = 0; i < 900; i++) {
      ctx.fillRect((i * 53) % S, (i * 91) % S, 2 + (i % 3), 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    cache.set('roadMarking', tex);
    return tex;
  }

  /** 兼容包装：返回沥青面层（标线层需单独叠加） */
  function createRoadTexture() {
    return createRoadSurfaceTexture();
  }
```

- [ ] **Step 3: `js/infrastructure.js` 新增 `makeSurfaceMaterial`**

在 `buildInfrastructure()` 之前插入：

```js
  /**
   * 按真实尺度克隆一套 PBR 贴图并生成材质。
   * repeat 由调用方按"贴图 1 个 tile 代表多少米"与"面有多大"计算。
   */
  function makeSurfaceMaterial(THREE, pbr, opts) {
    const repeat = opts.repeat || [1, 1];
    const map = pbr.map.clone();
    const normalMap = pbr.normalMap.clone();
    const roughnessMap = pbr.roughnessMap ? pbr.roughnessMap.clone() : null;

    [map, normalMap, roughnessMap].forEach((t) => {
      if (!t) return;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeat[0], repeat[1]);
      t.needsUpdate = true;
    });

    const mat = new THREE.MeshStandardMaterial({
      color: opts.color !== undefined ? opts.color : 0xffffff,
      map,
      normalMap,
      normalScale: new THREE.Vector2(opts.normalScale || 0.9, opts.normalScale || 0.9),
      roughnessMap: roughnessMap || undefined,
      roughness: opts.roughness !== undefined ? opts.roughness : 0.92,
      metalness: opts.metalness !== undefined ? opts.metalness : 0.03,
      vertexColors: !!opts.vertexColors,
    });
    return mat;
  }
```

- [ ] **Step 4: 替换 `buildInfrastructure()` 里的材质定义**

把

```js
    const concretePBR = Textures.createConcretePBR();
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0xc8ccd0,
      map: concretePBR.map,
      normalMap: concretePBR.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: concretePBR.roughnessMap,
      roughness: 0.9,
      metalness: 0.04,
    });
```

替换为：

```js
    const concretePBR = Textures.createConcretePBR();
    const M = concretePBR.metersPerTile; // 8m
    // 码头面 420 x 24m
    const pierMat = makeSurfaceMaterial(THREE, concretePBR, {
      repeat: [420 / M, 24 / M],
      color: 0xb2b4b2,
      roughness: 0.93,
      normalScale: 0.85,
    });
    // 场坪 428 x 204m
    const yardMat = makeSurfaceMaterial(THREE, concretePBR, {
      repeat: [428 / M, 204 / M],
      color: 0xa8aaa8,
      roughness: 0.94,
      normalScale: 0.9,
    });
    const concreteMat = pierMat;
```

- [ ] **Step 5: 场坪顶面改为带顶点色的细分平面**

把 `buildMainYardApron` 里的：

```js
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 7.4, d), concreteMat);
    base.position.set(cx, deckY - 3.7, cz);
    base.receiveShadow = true;
    parent.add(base);
```

替换为：

```js
    // 场坪顶面：细分平面 + 顶点色，承载低频脏污/泛白/积水色调变化，
    // 消除"一张贴图铺满 428m"的重复感（不增加 draw call）。
    const topGeo = new THREE.PlaneGeometry(w, d, 64, 32);
    const pos = topGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getY(i);
      const t = 0.5 + 0.5 * Math.sin(vx * 0.031 + Math.cos(vz * 0.017) * 2.1);
      const u = 0.5 + 0.5 * Math.sin(vz * 0.009 - vx * 0.006);
      const w = 0.94 + 0.06 * t + 0.04 * u;
      colors[i * 3] = w * 1.01;
      colors[i * 3 + 1] = w;
      colors[i * 3 + 2] = w * 0.97;
    }
    topGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const apronTop = new THREE.Mesh(topGeo, yardMat);
    apronTop.rotation.x = -Math.PI / 2;
    apronTop.position.set(cx, deckY, cz);
    apronTop.receiveShadow = true;
    parent.add(apronTop);

    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 7.4, d), pierMat);
    base.position.set(cx, deckY - 3.7 - 0.02, cz);
    base.receiveShadow = true;
    parent.add(base);
```

- [ ] **Step 6: 道路换用面层 + 标线双贴图**

在 `buildInfrastructure()` 的材质定义区追加：

```js
    const roadSurfaceTex = Textures.createRoadSurfaceTexture();
    const roadMarkingTex = Textures.createRoadMarkingTexture();
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadSurfaceTex,
      roughness: 0.88,
      metalness: 0.05,
    });
    const markingMat = new THREE.MeshBasicMaterial({
      map: roadMarkingTex,
      transparent: true,
      depthWrite: false,
    });
```

并把 `buildTrestlesAndEmbankment` / `buildMainYardApron` 里创建的道路平面，改为**两层**：

```js
      // 面层
      const roadStrip = new THREE.Mesh(new THREE.PlaneGeometry(t.width - 2.2, spanLen - 1), roadMat);
      roadStrip.rotation.x = -Math.PI / 2;
      roadStrip.position.set(t.x, deckY + 0.032, centerZ);
      roadStrip.receiveShadow = true;
      parent.add(roadStrip);

      // 标线层（略高 4mm 避免 z-fighting）
      const marks = new THREE.Mesh(new THREE.PlaneGeometry(t.width - 2.2, spanLen - 1), markingMat.clone());
      marks.material.map = roadMarkingTex.clone();
      marks.material.map.wrapT = THREE.RepeatWrapping;
      marks.material.map.repeat.set(1, Math.round((spanLen - 1) / 12));
      marks.material.map.needsUpdate = true;
      marks.rotation.x = -Math.PI / 2;
      marks.position.set(t.x, deckY + 0.036, centerZ);
      parent.add(marks);
```

同样处理 `buildMainYardApron` 里的 `road`（引桥延伸段）与 `crossRoad`（横向道路）。
横向道路的标线层需要旋转 90°，与 `crossRoad.rotation.z` 保持一致。

- [ ] **Step 7: 语法门禁 + 残留检查**

```bash
node --check js/textures.js && node --check js/infrastructure.js
grep -n "createYardConcreteTexture\|createRoadTexture" js/*.js
```

Expected：`node --check` 无输出；`grep` 只应命中 `js/textures.js` 的定义与导出两处。

- [ ] **Step 8: 视觉验收：堆场地面不得出现规则方格网**

切到 yard 机位（`document.querySelector('[data-cam="yard"]').click()`），等 3 秒，截图。

判定标准（人工看图 + 客观读数）：
- 场坪上**看不到间距均匀的方格网**；
- 能看出 4 m 一道的板缝（细线）而不是几米一个大方块；
- 能看到深色的油渍/补丁/轮胎痕。

客观读数：在场坪上取一条水平扫描线，检验是否存在强周期性。执行：

```js
() => {
  const d = window.PortTwin.debug;
  const THREEmod = window.THREE;
  const w = d.renderer.domElement.width;
  const h = d.renderer.domElement.height;
  const rt = new THREEmod.WebGLRenderTarget(w, h, { type: THREEmod.FloatType, colorSpace: THREEmod.LinearSRGBColorSpace });
  d.renderer.setRenderTarget(rt);
  d.renderer.render(d.scene, d.camera);
  const buf = new Float32Array(w * 4);
  const y = Math.round(h * 0.62);
  d.renderer.readRenderTargetPixels(rt, 0, y, w, 1, buf);
  d.renderer.setRenderTarget(null);
  rt.dispose();
  // 自相关：找最强周期
  let best = 0, bestLag = 0;
  for (let lag = 3; lag < 160; lag++) {
    let s = 0, n = 0;
    for (let x = 0; x + lag < w; x++) {
      const a = buf[x * 4] - buf[(x + lag) * 4];
      s += a * a; n++;
    }
    const v = s / n;
    if (v > best) { best = v; bestLag = lag; }
  }
  let mean = 0;
  for (let x = 0; x < w; x++) mean += buf[x * 4];
  mean /= w;
  let variance = 0;
  for (let x = 0; x < w; x++) { const dv = buf[x * 4] - mean; variance += dv * dv; }
  variance /= w;
  return JSON.stringify({ bestLag, autocorr: +best.toFixed(6), variance: +variance.toFixed(6), ratio: +(best / (variance || 1e-9)).toFixed(3) });
}
```

Expected：`ratio`（自相关峰值 / 方差）**小于 1.2**。
若远大于 1，说明仍有规则网格（可能是旧贴图仍在生效，或 `repeat` 未生效）。

- [ ] **Step 9: 截图存档并提交**

```bash
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "feat(surface): 重做码头面/场坪程序化 PBR(8m tile)并拆分道路面层与标线层"
```

---

## Task 5: 钢结构磨损漆面材质分区（P1-6）

**Files:**
- Modify: `js/textures.js`（新增 `createPaintedSteelPBR(baseColorHex, wearAmount)`）
- Modify: `js/cranes.js`（`redMat` / `darkRedMat` / `yellowMat` / `steelMat` 改用新材质）

**Interfaces:**
- Consumes: 无
- Produces: `Textures.createPaintedSteelPBR(baseColor, wear)` → `{ map, normalMap, roughnessMap }`

- [ ] **Step 1: `js/textures.js` 新增 `createPaintedSteelPBR`**

在 `createSteelPBR` 函数之后插入：

```js
  /**
   * 工业钢结构"涂装 + 磨损" PBR：漆膜不均、掉漆露底锈斑、顺重力方向锈流痕、
   * 钢板拼缝与焊缝。用于岸桥/场桥的分区材质（主梁红 / 机械黄 / 机房白 / 走行灰）。
   * baseColor: 十六进制漆色；wear: 0(新漆) ~ 1(重度锈蚀)
   */
  function createPaintedSteelPBR(baseColor, wear) {
    const key = 'paintedSteel_' + baseColor.toString(16) + '_' + wear.toFixed(2);
    if (cache.has(key)) return cache.get(key);
    const THREE = window.THREE;
    const S = 512;

    const base = new THREE.Color(baseColor);
    const mapC = makeCanvas(S, S);
    const mctx = mapC.getContext('2d');
    const hC = makeCanvas(S, S);
    const hctx = hC.getContext('2d');
    const rC = makeCanvas(S, S);
    const rctx = rC.getContext('2d');

    mctx.fillStyle = `#${base.getHexString()}`;
    mctx.fillRect(0, 0, S, S);
    hctx.fillStyle = '#808080';
    hctx.fillRect(0, 0, S, S);
    rctx.fillStyle = '#5a5a5a'; // 漆面 roughness ~0.35
    rctx.fillRect(0, 0, S, S);

    // 漆膜不均（大尺度明暗斑）
    for (let i = 0; i < 90; i++) {
      const px = (i * 173) % S;
      const py = (i * 271) % S;
      const rad = 30 + ((i * 29) % 90);
      const g = mctx.createRadialGradient(px, py, 0, px, py, rad);
      const up = i % 2 === 0;
      g.addColorStop(0.0, up ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.09)');
      g.addColorStop(1.0, 'rgba(0,0,0,0)');
      mctx.fillStyle = g;
      mctx.beginPath();
      mctx.arc(px, py, rad, 0, Math.PI * 2);
      mctx.fill();
    }

    // 钢板拼缝 + 焊缝凸起
    for (let g = 0; g <= S; g += 128) {
      mctx.strokeStyle = 'rgba(0,0,0,0.20)';
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.moveTo(g, 0);
      mctx.lineTo(g, S);
      mctx.moveTo(0, g);
      mctx.lineTo(S, g);
      mctx.stroke();

      hctx.strokeStyle = '#9a9a9a';
      hctx.lineWidth = 3;
      hctx.beginPath();
      hctx.moveTo(g, 0);
      hctx.lineTo(g, S);
      hctx.moveTo(0, g);
      hctx.lineTo(S, g);
      hctx.stroke();
    }

    // 掉漆露底：暗红棕锈斑
    const rustCount = Math.round(70 * wear);
    for (let i = 0; i < rustCount; i++) {
      const px = (i * 191) % S;
      const py = (i * 349) % S;
      const rad = 3 + ((i * 13) % 14);
      mctx.fillStyle = `rgba(${88 + (i % 30)},${44 + (i % 18)},${26 + (i % 12)},${0.35 + (i % 5) * 0.08})`;
      mctx.beginPath();
      mctx.ellipse(px, py, rad, rad * (0.5 + ((i * 7) % 10) / 10), i * 0.7, 0, Math.PI * 2);
      mctx.fill();

      rctx.fillStyle = 'rgba(210, 210, 210, 0.75)'; // 锈处 roughness ~0.82
      rctx.beginPath();
      rctx.ellipse(px, py, rad, rad * 0.7, i * 0.7, 0, Math.PI * 2);
      rctx.fill();
    }

    // 顺重力方向的锈流痕
    const streakCount = Math.round(26 * wear);
    for (let i = 0; i < streakCount; i++) {
      const px = (i * 233) % S;
      const py = (i * 97) % S;
      const len = 20 + ((i * 37) % 90);
      const g = mctx.createLinearGradient(px, py, px, py + len);
      g.addColorStop(0.0, 'rgba(96,50,28,0.30)');
      g.addColorStop(1.0, 'rgba(96,50,28,0.0)');
      mctx.fillStyle = g;
      mctx.fillRect(px, py, 2 + (i % 3), len);
    }

    const map = new THREE.CanvasTexture(mapC);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;

    const normalMap = heightCanvasToNormalTexture(hC, 1.1, 1, 1);
    normalMap.wrapS = THREE.RepeatWrapping;
    normalMap.wrapT = THREE.RepeatWrapping;

    const roughnessMap = new THREE.CanvasTexture(rC);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;

    const res = { map, normalMap, roughnessMap };
    cache.set(key, res);
    return res;
  }
```

- [ ] **Step 2: `js/cranes.js` 换材质**

把 `buildCranes()` 里的：

```js
    const steelPBR = Textures.createSteelPBR();
    const redMat = new THREE.MeshStandardMaterial({
      color: CONFIG.COLORS.CRANE_RED,
      normalMap: steelPBR.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: steelPBR.roughnessMap,
      roughness: 0.42,
      metalness: 0.48,
    });
    const darkRedMat = new THREE.MeshStandardMaterial({
      color: CONFIG.COLORS.CRANE_DARK_RED,
      normalMap: steelPBR.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: steelPBR.roughnessMap,
      roughness: 0.48,
      metalness: 0.5,
    });
    const yellowMat = new THREE.MeshStandardMaterial({
      color: CONFIG.COLORS.CRANE_YELLOW,
      roughness: 0.4,
      metalness: 0.28,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: CONFIG.COLORS.CRANE_WHITE,
      roughness: 0.42,
      metalness: 0.2,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x2a3038,
      roughness: 0.32,
      metalness: 0.85,
    });
```

替换为：

```js
    const steelPBR = Textures.createSteelPBR();
    const paintedRed = Textures.createPaintedSteelPBR(CONFIG.COLORS.CRANE_RED, 0.45);
    const paintedDarkRed = Textures.createPaintedSteelPBR(CONFIG.COLORS.CRANE_DARK_RED, 0.55);
    const paintedYellow = Textures.createPaintedSteelPBR(CONFIG.COLORS.CRANE_YELLOW, 0.40);
    const paintedGrey = Textures.createPaintedSteelPBR(0x2a3038, 0.30);

    const redMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: paintedRed.map,
      normalMap: paintedRed.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: paintedRed.roughnessMap,
      roughness: 0.55,
      metalness: 0.35,
    });
    const darkRedMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: paintedDarkRed.map,
      normalMap: paintedDarkRed.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: paintedDarkRed.roughnessMap,
      roughness: 0.58,
      metalness: 0.35,
    });
    const yellowMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: paintedYellow.map,
      normalMap: paintedYellow.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: paintedYellow.roughnessMap,
      roughness: 0.52,
      metalness: 0.3,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: CONFIG.COLORS.CRANE_WHITE,
      normalMap: steelPBR.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughness: 0.42,
      metalness: 0.2,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: paintedGrey.map,
      normalMap: paintedGrey.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughnessMap: paintedGrey.roughnessMap,
      roughness: 0.45,
      metalness: 0.7,
    });
```

- [ ] **Step 3: 语法门禁 + 视觉验收**

```bash
node --check js/textures.js && node --check js/cranes.js
```

切到 cranes 机位截图。判定：岸桥主梁不再是一块死红，能看出钢板拼缝、锈斑与明暗变化；
机房仍是干净的浅色。

- [ ] **Step 4: 提交**

```bash
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "feat(crane): 钢结构改用带磨损漆面的程序化 PBR 材质"
```

---

## Task 6: 远景分层 + 移除云层 Sprite（P1-7 / P0-4）

**Files:**
- Modify: `js/textures.js`（新增 `createCityWindowTexture()`；删除 `createCloudTexture()` 及其导出）
- Modify: `js/environment.js`（删除 `buildCloudLayer()` 与 16 个 Sprite；远岸城市接窗光贴图并分 3 层；远岸林带换树冠簇）

**Interfaces:**
- Consumes: `registry.nightEmissives`（已有的夜间自发光注册机制）
- Produces: `Textures.createCityWindowTexture()` → `{ map, emissiveMap }`

- [ ] **Step 1: `js/textures.js` 新增 `createCityWindowTexture`**

在 `createCloudTexture` 之前插入：

```js
  /**
   * 对岸城市楼体立面贴图 + 夜间窗光自发光贴图
   * 每栋楼共用一张贴图，靠 UV 缩放与 instanceColor 区分体量与色相。
   */
  function createCityWindowTexture() {
    if (cache.has('cityWindow')) return cache.get('cityWindow');
    const THREE = window.THREE;
    const W = 256;
    const H = 512;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext('2d');
    const eCanvas = makeCanvas(W, H);
    const ectx = eCanvas.getContext('2d');

    ctx.fillStyle = '#aeb6bf';
    ctx.fillRect(0, 0, W, H);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, W, H);

    // 楼层分隔带
    for (let y = 0; y < H; y += 16) {
      ctx.fillStyle = 'rgba(120, 128, 138, 0.30)';
      ctx.fillRect(0, y, W, 2);
    }

    // 窗格阵列
    const cols = 10;
    const rows = 26;
    const cw = W / cols;
    const ch = H / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cw + cw * 0.22;
        const y = r * ch + ch * 0.24;
        const w = cw * 0.56;
        const h = ch * 0.48;
        ctx.fillStyle = 'rgba(64, 76, 92, 0.85)';
        ctx.fillRect(x, y, w, h);

        // 夜间亮灯：约 38% 的窗亮
        if ((r * 31 + c * 17) % 100 < 38) {
          const warm = (r * 13 + c * 7) % 100;
          const col = warm < 70 ? '255,214,150' : '206,224,255';
          ectx.fillStyle = `rgba(${col},0.95)`;
          ectx.fillRect(x, y, w, h);
        }
      }
    }

    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;

    const emissiveMap = new THREE.CanvasTexture(eCanvas);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
    emissiveMap.wrapS = THREE.RepeatWrapping;
    emissiveMap.wrapT = THREE.RepeatWrapping;

    const res = { map, emissiveMap };
    cache.set('cityWindow', res);
    return res;
  }
```

- [ ] **Step 2: 删除 `createCloudTexture`**

删除 `js/textures.js` 中的 `createCloudTexture` 整个函数，以及导出表里的 `createCloudTexture,` 一行。

- [ ] **Step 3: `js/environment.js` 删除云层**

删除 `buildCloudLayer` 整个函数、调用行 `const cloudSprites = buildCloudLayer(envGroup, Textures);`、
`setAtmosphere` 里遍历 `cloudSprites` 的整段、以及 `update()` 里推动云层的循环。

- [ ] **Step 4: `js/environment.js` 远岸城市分 3 层 + 窗光**

把 `buildFarShore` 里创建城市的部分替换为：

```js
    const cityTex = Textures.createCityWindowTexture();
    const cityGeo = new THREE.BoxGeometry(1, 1, 1);
    const cityMat = new THREE.MeshStandardMaterial({
      map: cityTex.map,
      emissiveMap: cityTex.emissiveMap,
      emissive: 0xffffff,
      emissiveIntensity: 0.0,
      roughness: 0.78,
      metalness: 0.05,
    });
    if (registry) {
      registry.nightEmissives.push({ mat: cityMat, dayIntensity: 0.0, nightIntensity: 0.9 });
    }

    const buildingCount = 150;
    const cityInst = new THREE.InstancedMesh(cityGeo, cityMat, buildingCount);
    const color = new THREE.Color();
    // 3 个深度带：越远越淡（大气透视）
    const tones = [
      [0xb9c2cc, 0xa9b3be, 0xc7ced6],
      [0xc6ced7, 0xb8c1cb, 0xd2d8de],
      [0xd4d9df, 0xc9cfd6, 0xdde1e5],
    ];
    for (let i = 0; i < buildingCount; i++) {
      const band = i < 60 ? 0 : i < 110 ? 1 : 2;
      const cluster = band === 0 ? -300 + ((i * 43) % 250) : band === 1 ? -420 + ((i * 53) % 300) : 120 + ((i * 61) % 320);
      const zPos = band === 0 ? -400 - ((i * 41) % 90) : band === 1 ? -520 - ((i * 47) % 130) : -440 - ((i * 59) % 110);
      const w = 11 + ((i * 19) % 16);
      const d = 11 + ((i * 23) % 13);
      const h = 15 + ((i * 67) % 56);
      dummy.position.set(cluster, 3.6 + h * 0.5, zPos);
      dummy.scale.set(w, h, d);
      dummy.rotation.y = ((i % 5) - 2) * 0.06;
      dummy.updateMatrix();
      cityInst.setMatrixAt(i, dummy.matrix);
      color.setHex(tones[band][i % 3]);
      cityInst.setColorAt(i, color);
    }
```

> 注意：`InstancedMesh` 的 `map` 会按每实例的 UV 重复同一张贴图，因此窗户密度取决于
> 楼体尺寸。若窗户被拉伸，可在 `cityGeo` 上预置 UV 缩放——本步骤先按现状接受，
> 由 Task 10 的整体截图复核。

- [ ] **Step 5: `js/environment.js` 远岸林带换树冠簇**

把 `buildFarShore` 里 `ConeGeometry` 的树替换为：

```js
    // 远岸林带：3 个压扁多面体组成的树冠簇（替代圆锥树的"积木感"）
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
```

（需要在该函数内已存在 `color` 变量；若没有，补 `const color = new THREE.Color();`。）

- [ ] **Step 6: 语法门禁 + 客观验收**

```bash
node --check js/textures.js && node --check js/environment.js
grep -n "cloudSprites\|createCloudTexture\|buildCloudLayer" js/*.js
```

Expected：`grep` **无匹配**。

打开页面执行：

```js
() => {
  const d = window.PortTwin.debug;
  let sprites = 0;
  d.scene.traverse(o => { if (o.isSprite) sprites++; });
  return JSON.stringify({ sprites, calls: d.stats().calls });
}
```

Expected：`sprites` 明显小于 34（只剩高杆灯的夜间辉光 Sprite）。

- [ ] **Step 7: 截图存档并提交**

```bash
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "feat(far): 移除云层Sprite改由天穹着色器承担，对岸城市分层加窗光、林带换树冠簇"
```

---

## Task 7: 接触暗部（GTAO 重调 + 物体脚下 AO 贴片）（P1-7）

**Files:**
- Modify: `js/main.js`（GTAO 参数）
- Modify: `js/infrastructure.js`（码头面与场坪上的 AO 贴片工具）
- Modify: `js/yard.js`（箱区脚下的 AO 贴片）

**Interfaces:**
- Consumes: `registry`（已有）
- Produces: `infrastructure.js` 内部 `addGroundAOPatch(parent, x, z, w, d, y, opacity)` → `THREE.Mesh`

- [ ] **Step 1: `js/main.js` 重调 GTAO**

把：

```js
            gtaoPass.updateGtaoMaterial({
              radius: 2.2,
              distanceExponent: 1.7,
              thickness: 2.4,
              scale: 1.0,
              samples: 12,
              distanceFallOff: 1.0,
            });
            gtaoPass.blendIntensity = 0.65;
```

改为：

```js
            gtaoPass.updateGtaoMaterial({
              radius: 1.4,
              distanceExponent: 2.0,
              thickness: 1.6,
              scale: 1.0,
              samples: 12,
              distanceFallOff: 1.0,
            });
            gtaoPass.blendIntensity = 0.9;
```

- [ ] **Step 2: `js/infrastructure.js` 增加 AO 贴片工具**

在 `buildInfrastructure()` 之前插入：

```js
  /**
   * 地面接触暗部贴片：椭圆径向渐变，乘算混合贴在物体脚下，
   * 消除"物体浮在地面上"的塑料感。
   */
  function addGroundAOPatch(parent, THREE, x, z, w, d, y, opacity) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
    g.addColorStop(0.0, `rgba(6, 10, 16, ${opacity})`);
    g.addColorStop(0.55, `rgba(6, 10, 16, ${opacity * 0.45})`);
    g.addColorStop(1.0, 'rgba(6, 10, 16, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.MultiplyBlending,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
```

- [ ] **Step 3: 在码头与堆场关键位置加贴片**

在 `buildInfrastructure()` 末尾（`return group;` 之前）插入：

```js
    // 码头面接触暗部：岸桥门腿 + 集卡通道
    CONFIG.STS_CRANES.forEach((c) => {
      addGroundAOPatch(group, THREE, c.x, CONFIG.PIER.RAIL_FRONT_Z + 1.5, 26, 12, CONFIG.DECK_Y + 0.05, 0.5);
      addGroundAOPatch(group, THREE, c.x, CONFIG.PIER.RAIL_BACK_Z - 1.5, 26, 12, CONFIG.DECK_Y + 0.05, 0.5);
    });
    // 引桥根部
    CONFIG.TRESTLES.forEach((t) => {
      addGroundAOPatch(group, THREE, t.x, 14, 20, 18, CONFIG.DECK_Y + 0.05, 0.42);
    });
```

在 `js/yard.js` 的 `buildYard()` 内、`zoneHotspots` 之前插入：

```js
    // 箱区脚下的接触暗部
    const aoCanvas = document.createElement('canvas');
    aoCanvas.width = 128;
    aoCanvas.height = 128;
    const aoCtx = aoCanvas.getContext('2d');
    const aoGrad = aoCtx.createRadialGradient(64, 64, 10, 64, 64, 62);
    aoGrad.addColorStop(0.0, 'rgba(6, 10, 16, 0.55)');
    aoGrad.addColorStop(0.55, 'rgba(6, 10, 16, 0.26)');
    aoGrad.addColorStop(1.0, 'rgba(6, 10, 16, 0)');
    aoCtx.fillStyle = aoGrad;
    aoCtx.fillRect(0, 0, 128, 128);
    const aoTex = new THREE.CanvasTexture(aoCanvas);
    const aoMat = new THREE.MeshBasicMaterial({
      map: aoTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.MultiplyBlending,
    });
    CONFIG.YARD_BLOCKS.forEach((b) => {
      const span = b.cols * 3.15 + 6;
      const depth = b.rows * 13.4 + 6;
      const patch = new THREE.Mesh(new THREE.PlaneGeometry(span, depth), aoMat);
      patch.rotation.x = -Math.PI / 2;
      patch.position.set(b.x, CONFIG.DECK_Y + 0.045, b.z);
      yardGroup.add(patch);
    });
```

- [ ] **Step 4: 语法门禁 + 客观验收**

```bash
node --check js/main.js && node --check js/infrastructure.js && node --check js/yard.js
```

打开页面，切到 yard 机位，执行：

```js
() => {
  const d = window.PortTwin.debug;
  // 箱区中心（应被 AO 压暗）与相邻空地（应更亮）
  return JSON.stringify(d.probe([[0.0, -0.15], [0.28, -0.15]]));
}
```

Expected：两个点的 **R 通道差值 > 0.02**，且箱区点更暗。

截图 `docs/verification/task7-contact-ao.png`。

- [ ] **Step 5: 提交**

```bash
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "feat(ao): 岸桥/箱区脚下补接触暗部贴片并重调 GTAO 参数"
```

---

## Task 8: 性能 —— 静态几何合并 + 三档画质（P2-9）

**Files:**
- Modify: `js/cranes.js`（每台吊机的静态构件按材质合并）
- Modify: `js/infrastructure.js`（同材质静态方块合并）
- Modify: `js/environment.js`（夜间点光源白天移出场景）
- Modify: `js/main.js`（画质档位）
- Modify: `js/hud.js`（`btn-quality` 三态）
- Modify: `index.html`（`btn-quality` 文案）

**Interfaces:**
- Consumes: `window.PortTwin.debug.stats()`
- Produces:
  - `main.js` 内部 `applyQuality(level)`，`level ∈ 'ultra' | 'balanced' | 'fast'`
  - `hud.js` 通过 `opts.setQuality(level)` 暴露给 UI

- [ ] **Step 1: 引入 `BufferGeometryUtils`**

在 `index.html` 的模块脚本里，`loadAddons()` 的 `Promise.all` 中加入：

```js
        safeImport(`${basePrefix}utils/BufferGeometryUtils.js`),
```

并把解构改为：

```js
      const [ecMod, rpMod, bpMod, opMod, gpMod, spMod, waterMod, skyMod, bguMod] = await Promise.all([
```

在 `ThreeExtras` 对象中加：

```js
        BufferGeometryUtils: bguMod ? bguMod : null,
```

备用 CDN 分支的 `loadAddons('https://esm.sh/three@0.162.0/examples/jsm/')` 会自动带上同一路径，无需额外改动。

- [ ] **Step 2: `js/cranes.js` 增加静态件合并工具**

在 `buildCranes()` 之前插入：

```js
  /**
   * 把一批静态 mesh 按材质合并成一个 Mesh。
   * 动画节点（小车、吊具、绳索、轮胎）不参与合并。
   */
  function mergeStatics(THREE, group, entries) {
    const byMaterial = new Map();
    entries.forEach((m) => {
      const key = m.material.uuid;
      if (!byMaterial.has(key)) byMaterial.set(key, { material: m.material, meshes: [] });
      byMaterial.get(key).meshes.push(m);
    });
    const merged = [];
    byMaterial.forEach(({ material, meshes }) => {
      const geos = [];
      meshes.forEach((m) => {
        const g = m.geometry.clone();
        m.updateMatrix();
        g.applyMatrix4(m.matrix);
        geos.push(g);
      });
      const bgu = window.ThreeExtras && window.ThreeExtras.BufferGeometryUtils;
      const combined = bgu ? bgu.mergeGeometries(geos, false) : null;
      geos.forEach((g) => g.dispose());
      if (!combined) return; // 无合并工具时保留原对象
      const mesh = new THREE.Mesh(combined, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      merged.push(mesh);
    });
    return merged;
  }
```

- [ ] **Step 3: 在 `createSingleSTSCrane` 中收集并合并静态件**

（该函数位于 `js/cranes.js`。）在其中所有**不参与动画**的 `new THREE.Mesh(...)` 构造处，
把 mesh 加入本地数组 `statics`（例如门腿、支腿、斜撑、下横梁、轨道梁、机器房本体、
走道栏杆、卷筒、拉杆），并在函数 `return` 之前调用：

```js
    mergeStatics(THREE, stsGroup, statics);
```

`statics` 数组的收集方式是：在该函数内把 `const statics = [];` 声明，
然后把每个静态构件的创建从

```js
      const leg = new THREE.Mesh(new THREE.BoxGeometry(...), redMat);
```

改为

```js
      const leg = new THREE.Mesh(new THREE.BoxGeometry(...), redMat);
      statics.push(leg);
```

（保留 `leg.castShadow = true;` 等设置；合并后的 mesh 会统一设置阴影属性。）

> **实施要点**：必须逐个确认该 mesh 不参与动画。判据用下面三条 grep 得出，
> 命中任意一条的 mesh **不能**加入 `statics`：
>
> ```bash
> # 1) 该变量名在函数返回之后仍被读写（说明它被外部引用或被动画驱动）
> grep -n "trolley\|spreader\|headblock\|rope\|wheel\|bogie" js/cranes.js
> # 2) 该变量名出现在 update() / animate 相关赋值里
> grep -n "\.position\.\(x\|y\|z\) *=\|\.rotation\.\(x\|y\|z\) *=\|\.visible *=\|\.scale\." js/cranes.js
> # 3) 该变量被塞进返回对象 / registry / 状态机字段
> grep -n "return {\|registry\.\|\.push(" js/cranes.js
> ```
>
> 三条 grep 都没命中、且只在创建时被 `group.add()` 一次的构件，才可以进 `statics`。
> 港机业务逻辑（`cranes.js` 的状态机、`onCraneTransfer`）一行都不能改。

- [ ] **Step 4: `js/environment.js` 白天移出夜间点光源**

把 `buildPortBuildingsAndLights` 中创建的 `PointLight` 收集到一个 `Group`：

```js
    const nightLightGroup = new THREE.Group();
    nightLightGroup.name = 'NightPointLights';
    parent.add(nightLightGroup);
```

把 `parent.add(pl);` 改为 `nightLightGroup.add(pl);`，并在 `registry` 里额外记下这个 group：

```js
        registry.nightLightGroups = registry.nightLightGroups || [];
        registry.nightLightGroups.push(nightLightGroup);
```

在 `environment.js` 的 `setAtmosphere()` 里，把

```js
        for (const pl of registry.nightLights) {
          pl.intensity = isNight ? pl.userData.nightIntensity : 0;
        }
```

改为：

```js
        for (const pl of registry.nightLights) {
          pl.intensity = isNight ? pl.userData.nightIntensity : 0;
        }
        // 白天把点光源整体移出场景：强度为 0 的点光源仍会参与着色器分支计算
        const lightGroup = registry.nightLightGroups && registry.nightLightGroups[0];
        if (lightGroup) {
          if (isNight && lightGroup.parent !== scene) scene.add(lightGroup);
          if (!isNight && lightGroup.parent === scene) scene.remove(lightGroup);
        }
```

- [ ] **Step 5: `js/main.js` 三档画质**

在 `init()` 内 `setHighQuality` 旁边新增：

```js
    let qualityLevel = 'ultra';

    function applyQuality(level) {
      qualityLevel = level;
      if (!composer) return;
      if (level === 'ultra') {
        setHighQuality(true);
        setBloomEnabled(true);
        if (gtaoPass) gtaoPass.setSize(window.innerWidth, window.innerHeight);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      } else if (level === 'balanced') {
        setHighQuality(true);
        setBloomEnabled(true);
        if (gtaoPass) gtaoPass.setSize(Math.round(window.innerWidth / 2), Math.round(window.innerHeight / 2));
        renderer.setPixelRatio(1);
      } else {
        setHighQuality(false);
        setBloomEnabled(false);
        renderer.setPixelRatio(1);
      }
      renderer.setSize(window.innerWidth, window.innerHeight);
      if (composer) {
        composer.setPixelRatio(renderer.getPixelRatio());
        composer.setSize(window.innerWidth, window.innerHeight);
      }
      if (gradePass) gradePass.uniforms.uResolution.value.set(
        window.innerWidth * renderer.getPixelRatio(),
        window.innerHeight * renderer.getPixelRatio()
      );
    }
```

在 `createHUD({...})` 的参数里加入：

```js
      setQuality: applyQuality,
```

- [ ] **Step 6: `js/hud.js` 三态画质按钮**

找到 `btn-quality` 的点击处理（当前是 `setHighQuality` 二态切换），改为三态循环：

```js
      const QUALITY_CYCLE = ['ultra', 'balanced', 'fast'];
      const QUALITY_LABEL = { ultra: '极致', balanced: '均衡', fast: '流畅' };
      let qualityIndex = 0;

      btnQuality.addEventListener('click', () => {
        qualityIndex = (qualityIndex + 1) % QUALITY_CYCLE.length;
        const level = QUALITY_CYCLE[qualityIndex];
        btnQuality.textContent = '画质:' + QUALITY_LABEL[level];
        btnQuality.classList.toggle('active', level === 'ultra');
        if (opts.setQuality) opts.setQuality(level);
      });
```

并把 `index.html` 里 `btn-quality` 的初始文案改为 `画质:极致`。

- [ ] **Step 7: 语法门禁**

```bash
node --check js/cranes.js && node --check js/environment.js && node --check js/main.js && node --check js/hud.js
```

- [ ] **Step 8: 性能验收**

打开页面，切到 overview 机位，等 5 秒，执行：

```js
() => {
  const d = window.PortTwin.debug;
  return JSON.stringify(d.stats());
}
```

Expected：
- `calls` **< 6000**（Task 前实测基线 **19289**，即下降 ≥ 69%）；
- `fps` **≥ 45**（Task 前实测基线 **18**）。

若 `calls` 未达标：检查 `statics` 数组是否真的收集到了静态构件（合并后每个 pass 的网格数应同步下降）。
若 `fps` 未达标：把画质切到 `balanced` 再测，并把 GTAO 的 `samples` 从 12 降到 8。

- [ ] **Step 9: 提交**

```bash
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "perf: 合并吊机静态构件、白天移出夜间点光源、新增三档画质"
```

---

## Task 9: 夜间体积光锥软化（P1 补充）

**Files:**
- Modify: `js/infrastructure.js`（体积光锥着色器）

**Interfaces:**
- Consumes: 无
- Produces: 无（仅材质内部）

- [ ] **Step 1: 替换体积光锥着色器**

把 `buildPortBuildingsAndLights` 里的 `coneMat` 片段着色器替换为：

```glsl
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec3 vd = normalize(vViewPos);
          vec3 n = normalize(vNormal);
          // 视线与锥面法线越接近垂直（正对锥面）越暗，形成"边缘薄、中心厚"的体积感
          float facing = abs(dot(n, vd));
          float shell = pow(1.0 - facing, 2.2);
          // 沿锥高：顶部（灯头）亮，底部衰减；两端都收口避免硬边
          float top = smoothstep(0.0, 0.22, vUv.y);
          float bottom = smoothstep(1.0, 0.62, vUv.y);
          float vFade = top * bottom;
          // 距灯头越远越弱
          float dist = mix(1.0, 0.35, smoothstep(0.0, 1.0, vUv.y));
          float alpha = shell * vFade * dist * 0.16;
          gl_FragColor = vec4(uColor, alpha);
        }
```

同时把 `transparent: true` 保留，`depthWrite: false` 保留。

- [ ] **Step 2: 语法门禁 + 视觉验收**

```bash
node --check js/infrastructure.js
```

切到 night 大气，截图标牌机位图。判定：光锥边缘柔和、无硬边实心三角形。

- [ ] **Step 3: 提交**

```bash
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "feat(night): 体积光锥改为软体积近似，去掉硬边实心三角形观感"
```

---

## Task 10: 全量验收与报告

**Files:**
- Create: `docs/verification/report.md`

**Interfaces:**
- Consumes: `window.PortTwin.debug`
- Produces: 验收报告

- [ ] **Step 1: 生成 24 张验收截图（6 机位 × 4 大气）**

用 Playwright 循环：对每个 `atmo ∈ {day, golden, mist, night}` 与每个
`cam ∈ {overview, cranes, pier, yard, river, east}`，执行

```js
async () => {
  document.querySelector(`[data-atmo="${ATMO}"]`).click();
  document.querySelector(`[data-cam="${CAM}"]`).click();
  await new Promise((r) => setTimeout(r, 2200));
}
```

然后 `browser_take_screenshot` 保存为 `docs/verification/final-<atmo>-<cam>.png`。

- [ ] **Step 2: 逐项核对验收标准**

| 编号 | 标准 | 检查方式 |
|---|---|---|
| A1 | 天空有可见色相渐变 | `debug.probe` 地平线点 B−R > 0.06 且任一通道 ≤ 1.6；24 张截图目视 |
| A2 | 江面有 5–15 m 波纹且为浑浊色 | `debug.probe` 江面两点 rgb 不等；G 通道 > R；`size` uniform == 12 |
| A3 | 地面无米级方格网 | Task 4 的自相关 `ratio < 1.2`；场坪截图目视可见板缝/油渍/补丁 |
| A4 | 无硬边白色矩形 | `debug.scene.traverse` 统计 Sprite 数；目视 24 张图 |
| A5 | 对岸城市有窗光与分层 | 夜景截图中可见窗格点状自发光；远景分 3 层 |
| A6 | ≥45 FPS 且整帧 draw call < 6000 | `debug.stats()`（基线 19289 calls / 18 FPS） |
| A7 | 夜间光锥柔和 | 夜景截图目视 |

- [ ] **Step 3: 写 `docs/verification/report.md`**

包含：环境（GPU、分辨率、Three.js 版本）、A1–A7 的实测数值、24 张截图的索引、
以及与基线（`docs/verification/baseline-01-day-overview.png`）的前后对比结论。

- [ ] **Step 4: 提交**

```bash
git add -A
git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "docs: 写实度重构验收报告与 24 张对照截图"
```

---

## 回滚策略

每个 Task 独立提交，出现回归时：

```bash
git log --oneline          # 找到出问题的那次提交
git revert <sha>           # 只回滚该次改动
```

`docs/verification/baseline-01-day-overview.png` 是重构前的对照基准，任何"变好/变差"的判断都以它为准。

## 已知取舍

- 天穹采用"球体跟随相机 + fragment 求精确视线方向"，比 `Sky.js` 的盒体方案多 1 个 draw call，
  换取正确的逐像素视线方向（盒体方案在 4500 尺度下每面方向误差可达 22°）。
- 混凝土贴图提高到 1024²，场坪 + 码头两套材质共 6 张贴图（map/normal/roughness 各 2），
  显存约 24 MB。可接受。
- 场坪顶面改为细分平面（65×33 顶点），比原来的 BoxGeometry 多约 2100 个顶点，
  换取低频脏污的顶点色变化。
