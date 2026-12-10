# 阳逻港数字孪生 · 写实度重构设计

日期：2026-12-09
状态：待实现
范围：路线 1（纯程序化，不引入外部二进制素材）

---

## 1. 背景与实测诊断

项目是一个 Three.js r162 的港口数字孪生单页应用（`index.html` + `js/*.js`，无构建步骤）。
2026-12-09 通过 `node server.mjs` 起本地服务，用 Chrome / Playwright 驱动实测，
对 6 个相机机位 × 4 种大气预设逐张截图，并把关键对象渲染到 `FloatType` RT 回读像素。

结论：**"不逼真"是可定位的若干具体缺陷，不是主观感觉。** 按画面占比排序：

### D1 天空在可见高度带内过曝成无彩色白（根因）

Three.js `Sky.js`（Preetham 物理天空）本身算得对，实测线性 RGB：

| 采样 | 线性 RGB | 判定 |
|---|---|---|
| 天顶（正上方） | `0.599, 0.952, 1.360` | ✅ 标准蓝 |
| 地平线附近（0–10°仰角） | `1.86, 1.88, 1.90` | ❌ 无彩色、过曝 |

`config.js` 的 6 个机位俯仰角全部落在 `-25° ~ +10°`，**永远只能看到地平线那条已经饱和成纯白、
且失去色相的窄带**。天顶的蓝色再正确也进不了画面。

### D2 江面被同一条白带染白

`Water.js` 的片元着色器在掠射角下 `reflectance → 1`，江面 = 天空的镜面镜像。
天空白 → 江面白。这是画面上第二大面积的死白。

同时 `Water` 的 `size` uniform 保持默认 `1.0`（`environment.js:165` 未传该参数）。
按 `Water.js:162` 的 `getNoise(worldPosition.xz * size)` 与 `getNoise` 内部的 `/103` 除法，
主导波纹周期 = `103 / size` 米 = **103 m**——比真实长江涌浪大一个量级，
在画面上表现为横贯江面的巨大灰白条带。

### D3 雾把远景洗白

`FogExp2` 密度 `0.00054`，雾色 `0xc6e0f3`（近白）。400 m 外的一切失去层次。

### D4 云层是硬边白方块

`textures.js:createCloudTexture()` 用 7 个 radial gradient 画云团，但画布 256×128 未清空到全透明
以外的正确状态，且 Sprite 尺寸极大（`environment.js:398`，scale 最大 382×144），
在画面里就是几个硬边白色矩形。隐藏全部 Sprite 后方块立即消失。

### D5 码头面 / 堆场地面像"科幻网格地板"

`textures.js:createConcretePBR()` 把 512×512 画布上撒 8000 个 **2×2 像素**的骨料噪点，
按 `repeat(16, 10)` 平铺到 428×204 m 的场坪上。噪点被拉伸成米级方块，
再叠加 64 px 间隔的伸缩缝网格 → 规整方格网。基色 `#b9bdc2` 偏亮偏蓝，整体像发光地板。

### D6 远景是模型感来源

- 对岸城市 = 120 个纯色 Box（`environment.js:464`），无窗户、无层次、无大气透视。
- 远岸林带 = `ConeGeometry` 圆锥（`environment.js:446`）。

### D7 接触暗部缺失

物体与地面之间没有接触暗部（阴影有但对比弱），整体"漂浮"。

### D8 帧率 15 FPS

RTX 5060 Ti 实测：4325 个 mesh / 2701 个 geometry / 4096² 阴影 + GTAO + Bloom。
其中岸桥、场桥、建筑全是逐个 `new THREE.Mesh` 的静态方块。

---

## 2. 目标与验收标准

**目标**：在同一套程序化代码内（不引入外部二进制素材），把"白天空 + 白江面 + 网格地板 + 积木远景"
这四类破绽全部消掉，产出可截图验收的写实度跃升。

**验收标准（全部可客观测量）**

| 编号 | 标准 |
|---|---|
| A1 | 6 个机位 × 4 个大气预设共 24 张截图，地平线天空呈**有色**渐变（不再是无彩色过曝），肉眼可辨蓝/暖/灰 |
| A2 | 江面在近岸可见独立波纹结构（周期 5–15 m），且水色为浑浊青灰而非纯白 |
| A3 | 场坪/码头面无米级方格网；可见 3–5 m 混凝土板块缝、轮胎痕、油渍、修补块 |
| A4 | 截图内无硬边白色矩形（云） |
| A5 | 对岸城市有窗格细节与分层雾化，非纯色方块 |
| A6 | 1600×900 下稳定 ≥ 45 FPS（极致档），整帧跨所有 pass 的 draw call 从 **19289** 降到 **< 6000** |

> A6 的口径在实现阶段修正过：最初写的"从 ~4300 降到 < 900"把**场景网格数**（4325 个 Mesh）
> 误当成了 **draw call 数**。`renderer.info.autoReset = false` 后的实测基线是 19289 calls/帧
> （主通道 + 阴影 + 水面镜像 + GTAO 法线 + Bloom 共 4~5 遍场景绘制），单 pass 口径下不可能低于 ~4000。
| A7 | 四态大气均可用；夜间体积光锥不再是硬边实心三角形 |

---

## 3. 设计

### 3.1 新增 `js/skydome.js`：可见天穹（解耦"物理天空"与"看得见的天空"）

**动机**：物理 `Sky.js` 继续负责 PMREM 环境光（它算得对、用于打光），
但**不再**直接作为可见背景。背景改由一个自绘天穹承担，从而完全控制地平线的色相与亮度。

- 几何：`BoxGeometry(1,1,1)` × `scale 4500`，`BackSide`，`depthWrite:false`，
  顶点着色器沿用 `Sky.js` 的 `gl_Position.z = gl_Position.w` 推到远平面。
- 渲染顺序：`renderOrder = -1000`，保证最先绘制且不写深度。
- 片元着色器（uniform 全部来自大气预设）：
  - `uZenith` / `uHorizon` / `uGround`：天顶色、地平色、地平线以下（江雾/地面反照）色。
  - 垂直渐变 `mix(horizon, zenith, pow(smoothstep(0,1,h), 0.42))`。
  - `uHazeColor` + `uHazeStrength`：地平线附近抬升一层**有色**薄雾，与 `scene.fog.color` 严格同色。
  - 太阳：`uSunDir` 方向的盘（`pow(dot, 4000)`）+ 两级辉光（`pow(dot, 90)` / `pow(dot, 6)`）。
  - 云：4 阶 value-noise FBM，投影到 `dir.xz / max(dir.y, 0.06)`（地平线方向被压扁，符合透视），
    与 `uCloudAmount` / `uCloudColor` / `uSunDir` 调制（日落时云底染暖色）。
  - 输出不做雾（`fog:false`），但地平线色 = 雾色，保证与场景雾无缝衔接。
- 导出：`buildSkyDome(THREE)` → `{ mesh, setPreset(preset, sunDir) }`。
- `environment.js` 中：保留 `physicalSky`（不设为 visible）仅用于 `rebuildPMREM`；
  可见背景交给天穹。`scene.background` 设为 `null`（天穹本身就是背景）。

### 3.2 `js/environment.js`：江面与雾

- `Water` 构造时显式传 `size: 12` → 主导波纹周期 `103/12 ≈ 8.6 m`。
- `distortionScale` 由 2.35 降到 1.1（波更短，法线扰动需同比减小）。
- 水色改为浑浊青灰，逐预设：`day 0x2f4f4a` / `golden 0x2a3a44` / `mist 0x46565c` / `night 0x0a1a24`。
- 雾密度：`day 0.00054→0.00022`，`golden 0.00068→0.00030`，`mist 0.00155→0.00090`，`night 0.00095→0.00042`。
- 雾色改为与天穹 `uHorizon` 同源（同一组常量），避免"雾色与天空色不同源"造成的接缝。

### 3.3 `js/textures.js`：程序化贴图工厂重做

**约束：全部程序化，不引入外部图片文件。**

#### 3.3.1 `createConcretePBR()` 重写为"8 m 见方的码头面"

- 画布 1024×1024 代表 **8 m × 8 m**（128 px/m）。
- 板缝：每 4 m 一道（512 px），凹槽进高度图 3 px，漫反射压暗。
- 骨料：1–2 px 随机点（≈1–1.5 cm），不再使用 2 px 方块。
- **逐板色差**：把画布切成 4×4 共 16 块，每块整体明度随机偏移 ±6%，消除"同一张贴图"的死板。
- 裂缝：8 条随机折线（细、暗）。
- 油渍/柴油斑：24 个不规则暗色 blob（径向渐变 + 随机形变）。
- 轮胎痕：2 条平行深色弧带（低 alpha 叠加）。
- 修补块：3 个不同明度的矩形区域（沥青补丁）。
- 积水：靠板缝的低洼处，roughness 降低（0.95→0.55），漫反射略暗。
- 粗糙度图：基线 0.92，轮迹/油渍处 0.7，积水处 0.5。
- 返回 `{ map, normalMap, roughnessMap }`，`repeat` 由使用方按真实尺度设置（贴图本身 repeat=1）。

#### 3.3.2 `createRoadTexture()` 重写

当前缺陷：贴图内含"横断面"元素（两侧白边线、中间黄虚线）却沿**长度方向**平铺
（`repeat.set(1, 14)`），导致每 14 m 重复出现一组完整的边线 → 道路出现规律横向白条。

- 拆成两张：`createRoadSurfaceTexture()`（纯沥青面，纵向可无缝平铺）
  与 `createRoadMarkingTexture()`（边线/中心线，沿 V 方向连续）。
- 沥青面：深灰 `#3c4046` 基底 + 骨料 + 轮迹压深 + 补丁 + 纵向施工缝。
- 标线：白色实线边线 + 黄色虚线中线，画成沿 V 连续、沿 U 只有一条线的贴图。

#### 3.3.3 新增 `createPaintedSteelPBR(baseColor, wearAmount)`

用于岸桥/场桥钢结构分区：
- 漫反射：底色 + 沿板边的漆膜不均 + 掉漆露底的锈斑（暗红棕）+ 顺重力方向的锈流痕。
- 高度图：钢板拼缝 + 焊缝凸起 + 铆钉点 → 法线。
- 粗糙度：漆面 0.35，锈蚀处 0.85。
- 返回 `{ map, normalMap, roughnessMap }`，供 `redMat` / `darkRedMat` / `yellowMat` 使用。

#### 3.3.4 新增 `createCityWindowTexture()`

远岸城市窗户贴图：程序化生成楼体立面的窗格阵列（部分窗亮、随机），配 `emissiveMap` 供夜间点亮。

### 3.4 `js/infrastructure.js`：地面铺装与材质分区

- 新增工具 `makeSurfaceMaterial(pbr, { repeat:[x,y], color, roughness, metalness, normalScale })`：
  克隆贴图并设置各自 `repeat`，让不同尺度的面（码头 24 m 宽 / 场坪 204 m 深）都有正确的贴图尺度。
- 码头面：独立材质，`repeat` 按 420×24 m / 8 m ≈ `(52.5, 3)`。
- 场坪：独立材质，`repeat` 按 428×204 m / 8 m ≈ `(53.5, 25.5)`。
- **大尺度脏污**：场坪顶面由 `BoxGeometry` 改为 `PlaneGeometry(w, d, 64, 32)` + **顶点色**，
  顶点色承载低频的油污/泛白/积水色调变化 → 消除贴图重复感（不额外加 draw call）。
- 码头面同样加顶点色变化（低频条纹 + 系缆点油污）。
- 引桥道路 / 场坪道路改用 §3.3.2 的面层 + 标线两张贴图。
- 远岸林带：圆锥 → 2–3 个压扁多面体组成的树冠簇，随机高度/色相。
- 远岸城市：接 `createCityWindowTexture()`，`emissiveMap` + `emissiveIntensity` 随日夜切换；
  建筑分 3 个深度带，越远越降饱和 + 提亮（大气透视）。

### 3.5 `js/cranes.js`：钢构材质分区

- `redMat` / `darkRedMat` / `yellowMat` 改用 §3.3.3 的带磨损漆面贴图。
- `steelMat`（机械灰）用磨损钢贴图（高 metalness 0.85 / roughness 0.32）。
- `whiteMat`（机房）保留高反照纯色，但补 `createMachineryHouseTexture()` 的方向贴图。
- 涂装分区对应真实岸桥：主梁红、机械走道黄、机房白、走行机构灰。

### 3.6 `js/environment.js`：云层

- **删除** 16 个云 Sprite 与 `buildCloudLayer()`（同时消除 D4 硬边方块与 16 个 draw call）。
- 云带改为天穹着色器内的 FBM（§3.1）。
- `textures.js:createCloudTexture()` 保留但不再被调用（不删除无关代码，但会标注为废弃）；
  实际上若确认无其他引用则一并移除。

### 3.7 接触暗部

- GTAO 参数按真实尺度重调：`radius 2.2 → 1.4`，`distanceExponent 1.7 → 2.0`，
  `thickness 2.4 → 1.6`，`blendIntensity 0.65 → 0.85`。
- 岸桥/场桥/箱堆脚下追加 **AO 贴片**（复用 `buildWaterContactAO` 的径向渐变做法，
  改为椭圆、贴合地面高度、乘算混合），消除"漂浮感"。

### 3.8 性能

- **静态几何合并**：`cranes.js` 中每台岸桥/场桥的静态构件（主梁、腿、斜撑、机房、走道…）
  按材质合并为一个 `BufferGeometry`（`BufferGeometryUtils.mergeGeometries`），
  保留需要独立动画的节点（小车、吊具、绳索、轮胎组）。
- `infrastructure.js` 中同材质的静态方块（`sideMat` 系）合并。
- 4 盏夜间 `PointLight` 在白天从场景中移除（而非 intensity=0），减少着色器分支。
- 阴影：保留 4096² 但缩小正交范围到实际作业区；小型构件（栏杆、灯杆、瓶子）不投影。
- `EffectComposer` 的 `GTAOPass` 以半分辨率渲染（`setSize(w/2, h/2)`）。
- 画质档位（`btn-quality`）三档联动：`极致`（全开）/ `均衡`（GTAO 半分辨率、Bloom 弱）/
  `流畅`（关 GTAO 与 Bloom、阴影 2048）。

### 3.9 夜间体积光锥

`infrastructure.js` 的锥体着色器改为**边缘越薄越亮**的软体积近似：
沿锥面法线与视线夹角做幂次衰减 + 沿锥高做双重 smoothstep + 距离衰减，
去掉硬边实心三角形的观感。锥体 `openEnded` 保留。

---

## 4. 接口与数据流

```
config.js (ATMOSPHERES 增补 sky/water/fog 参数)
      │
      ├─> environment.js ── buildSkyDome() ──> skydome.js (可见背景 + 云 + 太阳)
      │        │                    │
      │        │                    └── setPreset(preset, sunDir)
      │        ├── Water (size/distortionScale/waterColor/sunDirection)
      │        ├── FogExp2 (color/density，与天穹 horizon 同源)
      │        ├── rebuildPMREM()  ← 仍用 physicalSky (仅打光)
      │        └── buildFarShore() ← 城市窗光贴图 + 分层雾化 + 树冠簇
      │
      ├─> textures.js  ← createConcretePBR / createRoadSurfaceTexture /
      │                   createRoadMarkingTexture / createPaintedSteelPBR /
      │                   createCityWindowTexture
      │
      ├─> infrastructure.js ← makeSurfaceMaterial() 设定各面 repeat + 顶点色脏污
      └─> cranes.js      ← 磨损漆面材质 + 每台吊机静态件合并
```

无新增构建步骤、无新增运行时外部依赖、无新增全局命名空间（仍为 `window.PortTwin.*`）。

---

## 5. 风险与对策

| 风险 | 对策 |
|---|---|
| 天穹着色器与场景雾不同步 → 出现接缝 | 雾色与天穹 `uHorizon` 用同一常量来源，`setPreset` 里一次性写入 |
| 顶点色脏污与贴图叠加后过暗 | 顶点色以 1.0 为中心做 ±12% 偏移，不整体压暗 |
| 合并几何后动画节点丢失 | 只合并确认静态的构件；小车/吊具/绳索/轮胎保持独立对象 |
| 贴图显存膨胀 | 混凝土 1024²、其余 ≤512²；按材质克隆贴图总数控制在 ~20 张以内 |
| 帧率回退 | 每完成一个 P0/P1 项立即截图 + 读 `renderer.info`，低于阈值立即回退该项 |

---

## 6. 明确不做（YAGNI）

- 不引入外部 3D 模型、HDRI、贴图文件（用户已明确选择"纯程序化"）。
- 不重写业务逻辑：吞吐量 KPI、事件流水、装卸状态机、拾取交互、相机预设、HUD 一律不动。
- 不新增 UI 控件（除既有 `btn-quality` 复用为三档画质）。
- 不做物理引擎、粒子系统、动态水面模拟。
- 不改 `server.mjs`、不改 importmap 结构。
