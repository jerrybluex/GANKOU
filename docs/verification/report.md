# 写实度重构 · 全量验收报告（Task 10）

验收日期：2026-12-13
验收对象：`docs/superpowers/plans/2026-12-09-port-realism.md` Task 10 第 1–3 步
验收人：Claude（会话内自动化）

## 1. 环境

| 项 | 值 |
|---|---|
| GPU | NVIDIA GeForce RTX 5060 Ti（ANGLE D3D11，`WEBGL_debug_renderer_info`） |
| 视口 | 1600×900，`devicePixelRatio` = 1 |
| Three.js | r162（`vendor/three` 本地副本） |
| 画质 | 极致（GTAO + Bloom + FilmicGrade 全开，阴影 4096² PCFSoft） |
| 浏览器 | Playwright Chromium（无头），通过 `http://127.0.0.1:8080/` 加载 |

## 2. 方法

- **像素探针**：`window.PortTwin.debug.probe(points)` —— 场景渲染到 `FloatType` RT 后按
  NDC 坐标回读**线性** RGB（未经色调映射/调色），与计划书口径一致。
- **统计**：`window.PortTwin.debug.stats()` —— `renderer.info.autoReset = false` 后的
  **整帧跨所有 pass** 的 draw call 总数与 FPS。
- **截图**：Playwright `page.screenshot()`，viewport 1600×900，保存到
  `docs/verification/final-<atmo>-<cam>.png`（按 `.gitignore` 不入库，可随时重生成）。
- **相机**：`CONFIG.CAMERAS` 的 6 个预设 {overview, cranes, pier, yard, river, east}；
  HUD 相机坞只暴露 6 个哨兵机位，验收机位用 `debug.camera` 直接摆位。
- **大气**：点击 `[data-atmo]` 按钮切换 {day, golden, mist, night}。

## 3. A1–A7 验收结果

| 编号 | 标准 | 实测 | 判定 |
|---|---|---|---|
| A1 | 天空有可见色相渐变 | 见 3.1 | **通过** |
| A2 | 江面有波纹结构且呈浑浊色 | 见 3.2 | **通过** |
| A3 | 地面无米级方格网 | 见 3.3 | **通过（意图口径，原数值口径不可直接复现，已注明）** |
| A4 | 无硬边白色矩形 | 场景 18 个 Sprite 全部为 additive/半透明灯光光晕；24 张截图目视无硬边矩形 | **通过** |
| A5 | 对岸城市有窗光与分层 | 夜景各图对岸楼体可见点状窗格自发光；近岸仓库—中层住宅—远景塔楼三层可辨 | **通过（目视）** |
| A6 | ≥45 FPS 且整帧 draw call < 6000 | 见 3.4 | **通过** |
| A7 | 夜间光锥柔和 | 夜景各图（overview/yard/cranes）灯下光锥为软边圆锥，无硬边实心三角形 | **通过（目视）** |

### 3.1 A1 天空色相梯度（overview，day，x=0 竖向取点）

| NDC y | rgb（线性） | B−R |
|---|---|---|
| 0.95（近天顶） | 0.424, 0.591, 0.745 | **+0.321** |
| 0.85 | 0.530, 0.633, 0.724 | +0.194 |
| 0.75（近地平线） | 0.485, 0.579, 0.668 | **+0.183** |

最大单通道 0.76 ≤ 1.6 ✓；天顶更深、近地平线更亮，构成可见色相梯度 ✓。

> 口径说明：Task 2 当时的探针点 `(0, 0.30)` 在当前 overview 构图下已落到场景几何
> （河面/船体，rgb 0.228/0.121/0.143），因此改为对天空区域取点；判定标准
> （B−R > 0.06、任一通道 ≤ 1.6）不变。

### 3.2 A2 江面（river，day）

- `size` uniform 遍历值 = **12** ✓。
- 相邻水面对 `(-0.6,-0.7)` vs `(-0.58,-0.7)`：
  `[0.0979, 0.1498, 0.1982]` vs `[0.0939, 0.1368, 0.1642]`，
  **ΔB = 0.034 > 0.01**（存在波纹结构）✓；
  全部采样通道 ≤ 0.20 < 1.2 ✓；G > R ✓。

> 口径说明：Task 3 原始探针点 `(0,-0.05)` 一带在当前时刻被靠泊船体占据
> （相邻点差 < 0.002），故挪到画面左下开阔水面。计划书 Task 3 正文已说明
> 掠射角下水色由反射天穹决定，不应断言"水色偏绿"。

### 3.3 A3 地面无米级方格网

**目视（24 张截图）**：场坪无间距均匀的方格网；近景可见板缝细线、油渍/补丁与轮迹。

**原自相关口径不可直接复现**：Task 4 的固定扫描线（`y = 0.62h` 自底回读）在当前构图
横穿集装箱堆垛与厂房，测得 `bestLag = 158 / 160`、`ratio = 2.259`——峰值落在搜索范围
上限，属大尺度亮度趋势而非纹理周期，不反映地面纹理。

**替代测量（已注明方法偏差）**：临时俯视相机（24 m 高，A1/A2 箱区之间的 RTG 作业道），
射线确认 34/41 采样落在场坪面（y = 6.65）；水平扫描线高通（减 65 px 滑动均值）后
自相关峰值 `lag = 116 px ≈ 2.5 m`。俯视截图人工核对：该周期为**道路黄色虚线标线与
人行横道线**（`.playwright-mcp/a3-topdown-gap.png`），并非纹理重复网格；开阔场坪
本身呈低频污渍 + 细板缝。

判定：以"无米级方格网"的意图口径通过；原 `ratio < 1.2` 数值口径在现有场景内容下
不再可复现，本报告不伪造该读数。

### 3.4 A6 性能门禁（Task 8 Step 8 口径）

overview 机位静止（≥5 s）实测：

| 指标 | 实测 | 门限 | 判定 |
|---|---|---|---|
| 整帧 draw call（avg） | **4101** | < 6000 | ✓ |
| 整帧 draw call（max） | **4900** | < 6000 | ✓ |
| 整帧 draw call（min） | 2832 | — | — |
| FPS | **48.8** | ≥ 45 | ✓ |

三相位调度循环（静止）：4878（重算 GTAO GBuffer）/ 4551（重算水面反射）/ 2829（两者复用）。
相机移动时两者强制逐帧重算：整帧约 **6603 calls**（低于改造前静止基线 9438，且高于门限
属交互态；静止门禁口径不受影响），移动 FPS 实测约 29.6（改造前基线 22）。

基线对比：改造前 overview 静止 **9438 calls / 22 FPS**（计划书头部的 19289 calls / 18 FPS
为写实度重构前基线，两者均已被本次改动超越）。详见提交 `b9d1417`。

## 4. 24 张验收截图索引

| 大气 \ 机位 | overview | cranes | pier | yard | river | east |
|---|---|---|---|---|---|---|
| day | final-day-overview.png | final-day-cranes.png | final-day-pier.png | final-day-yard.png | final-day-river.png | final-day-east.png |
| golden | final-golden-overview.png | final-golden-cranes.png | final-golden-pier.png | final-golden-yard.png | final-golden-river.png | final-golden-east.png |
| mist | final-mist-overview.png | final-mist-cranes.png | final-mist-pier.png | final-mist-yard.png | final-mist-river.png | final-mist-east.png |
| night | final-night-overview.png | final-night-cranes.png | final-night-pier.png | final-night-yard.png | final-night-river.png | final-night-east.png |

全部位于 `docs/verification/`；按 `.gitignore`（`docs/verification/*.png`）不入版本库。

## 5. 与基线对比结论

对照 `baseline-01-day-overview.png`（写实度重构前，HUD 显示 19 FPS）：

- 基线天空近白、无色相；当前天空呈天顶深蓝 → 近地平线亮白的连续梯度（A1 数值支撑）。
- 基线地面贴图可见明显重复铺贴；当前场坪为低频污渍 + 细板缝，无规则方格（A3 目视）。
- 基线钢结构为平涂材质；当前 PBR 金属/涂装/混凝土分级明显（截图对照）。
- 基线与当前对照的静止性能：19289/9438 → **4101 calls**，18/22 → **48.8 FPS**。

## 6. 复现命令

```js
// A1 天空（overview, day）
window.PortTwin.debug.probe([[0.0, 0.95], [0.0, 0.85], [0.0, 0.75]])

// A2 江面（river, day）
window.PortTwin.debug.probe([[-0.6, -0.7], [-0.58, -0.7]])

// A6 门禁（overview 静止 ≥5 s）
window.PortTwin.debug.stats()
```

截图脚本（Playwright 一次跑完 24 张）：

```js
for (const atmo of ['day', 'golden', 'mist', 'night']) {
  for (const cam of ['overview', 'cranes', 'pier', 'yard', 'river', 'east']) {
    await page.evaluate(async ({ atmo, cam }) => {
      document.querySelector(`[data-atmo="${atmo}"]`).click();
      const p = window.PortTwin.CONFIG.CAMERAS[cam];
      const d = window.PortTwin.debug;
      d.camera.position.set(p.pos[0], p.pos[1], p.pos[2]);
      d.camera.fov = p.fov || 44;
      d.camera.updateProjectionMatrix();
      d.controls.target.set(p.target[0], p.target[1], p.target[2]);
      d.controls.update();
      await new Promise((r) => setTimeout(r, 900));
    }, { atmo, cam });
    await page.screenshot({ path: `docs/verification/final-${atmo}-${cam}.png` });
  }
}
```

## 7. 会话内复核（性能改动回归）

- 正常加载后控制台 **0 错误**（`b9d1417` 前的 `reflectThisFrame` 报错已随修复消除）。
- 集卡点选：点击投影到屏幕的集卡网格，检查器卡片正常打开（layer 1 变更后 HUD 射线已开启 layer 1）。
- 静止相机 day/night 全景、移动相机转向：无 AO 方斑、无反射拖影。
