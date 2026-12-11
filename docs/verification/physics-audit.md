# 物理合理性审计清单（里程碑 B）

审计范围：`js/config.js`、`js/cranes.js`、`js/yard.js`、`js/traffic.js`、`js/environment.js`、`js/infrastructure.js`、`js/aerial.js`、`js/sentinel/*.js`、`index.html` 场景尺度。

审计方法：逐项读取参数 → 用几何/运动学/力学算式自洽性校验 → 关键结论在浏览器里用 `window.PortTwin.debug` 实测顶点/包围盒复核。

## 证据分级

本清单的"物理依据"分两类，**不混用**：

- **[已核实]**：本次会话内实际检索到公开资料，来源列在文末"参考来源"。
- **[推算]**：由代码内已有量纲做算式推导（摩擦系数、功率、几何三角），不依赖外部资料；结论只在本项目数据范围内成立。
- **[未核实]**：属于行业常识量级，但本次会话的检索工具不可用（WebSearch 无可用检索后端、Exa 触发免费额度上限），**未能取得可引用来源**。此类条目按"量级可疑"处理，不作为"违反物理定律"的断言。

---

## 一、严重（不可能成立 / 几何自相矛盾）

| 编号 | 文件:行号 | 问题 | 物理依据 | 修改建议 | 严重度 |
|---|---|---|---|---|---|
| S1 | `js/infrastructure.js:392` `:398` | 草皮护岸与抛石护岸的 `rotation.x` 符号反了，岸坡朝**陆侧**下降。实测：草皮江侧(z=-23) 顶面 y=4.53、陆侧(z=13) y=1.47；抛石江侧(z=-33.6) y=3.06、陆侧(z=-15.4) y=-2.36（陆侧整体沉入水下）。连带 `:403` 行道树悬空约 1.3 m、`:406` 抛石块被埋进护面板。 | [推算] three.js 绕 X 轴转 θ：y' = y·cosθ − z·sinθ，故 `rotation.x=+θ` 使 +z（陆侧）降低、−z（江侧）升高。护岸必须是"陆高江低"。 | `slopedTurf.rotation.x = -0.085`；`riprap.rotation.x = -0.17` 且 `riprap.position.set(cx, -0.64, -24.5)`。改后草皮顶面 1.47(江侧)→4.53(陆侧)，抛石 −1.0(江侧)→2.11(陆侧)，抛石全程低于草皮，树根入土 0.31–0.57 m，块石落在抛石面上。 | 严重 |
| S2 | `js/infrastructure.js:646`（受料斗）`:770`（回转角 2.05） | 抓斗回转半径 21.6 m，受料斗在门机中心 9.2 m 处；卸料瞬间两者水平相距 **19.18 m**，抓斗在空气中开斗，物料落不到受料斗。实测三台门机一致。 | [推算] 抓斗落点（门机局部）= (0, ·, −21.6) 绕 Y 转 2.05 rad → (−19.17, ·, 9.96)。受料斗在 (0, 2.2, 9.2)。[已核实] 门座抓斗起重机最小工作幅度 8–13 m（见参考来源 3），9.2 m 已落在最小幅度边缘，而抓斗在 21.6 m，两者不可能是同一作业半径。 | `hopper.position.set(-19.2, 2.2, 10.0)`，与抓斗实测落点对齐。已核：距相邻门机门腿净距 2.0 m，与东侧引桥边线有约 1.2 m 搭接。 | 严重 |
| S3 | `js/traffic.js:2404` `:2413` `:2457` `:2488` `:2492-2495` `:2652` `:2661` `:2691` `:2717-2723` | 靠泊船进港巡航 18.5 m/s（**36 节**），加速度 3.5 m/s²（0.36 g），减速度 4.0 m/s²（0.41 g），离泊起步瞬间速度由 0 跳到 8.0 m/s。同泳道最小中心距 92 m，而船长 84 m → 船体净距仅 8 m。 | [已核实] PIANC WG211 (2024) 表 5-3：靠泊接触时刻垂直于岸线的特征速度 0.10–0.40 m/s，且"新建泊位的靠泊速度限值不应低于 0.10 m/s"；日本/南亚实测受控靠泊平均 8–9 cm/s（参考来源 1、2）。36 节是远洋干线船的海上巡航速度，不是港内进港速度；0.36–0.41 g 的加速度需要 F = m·a，以 3000 t 计约 10–12 MN，没有任何内河船推进装置能提供。 | 巡航 6.0 m/s；加速 0.10 m/s²、减速 0.15 m/s²；制动曲线常数 1.1 → 0.15；进港起步速度 18.0 → 6.0、离泊起步 8.0 → 0；最小进港速度 3.2 → 0.3 m/s；同泳道安全距离 92 → 160 m。 | 严重 |
| S4 | `js/traffic.js:1661` `:1663` | 集卡紧急制动 22 m/s²（**2.24 g**），常规减速 16 m/s²（1.63 g）。 | [推算] 轮胎-沥青路面峰值附着系数约 0.8，干燥平路极限减速度 ≈ 0.8 g ≈ 7.8 m/s²；湿路面更低。2.24 g 需要 μ≈2.3，只在赛车粘性胎/下压力工况成立。 | 紧急制动 22.0 → 7.5 m/s²；常规减速 16.0 → 3.5 m/s²。 | 严重 |
| S5 | `js/cranes.js:972` `:973` `:974` | 岸桥起升 5.0 m/s（带箱）/6.4 m/s（空吊具），小车 7.6 m/s，大车 3.8 m/s，加速度 2.2/3.8 m/s²。 | [已核实] Konecranes STS：起升带载 75–90 m/min（1.25–1.5 m/s）、空吊具 150–180 m/min（2.5–3.0 m/s）、小车 180–300 m/min（3.0–5.0 m/s）、大车 45–55 m/min（0.75–0.92 m/s）；Liebherr 同级；ZPMC/PortMiami 实机 70/155/240/46 m/min（参考来源 4–6）。代码值分别超出 3.3–4.0×、2.1–2.6×、1.5–2.5×、4.1–5.1×。大车 3.8 m/s 配合 2.2 m/s²，按 ZPMC 坦帕机 16 台大车电机（20/36/46 kW）量级，加速功率需求高出安装功率一个数量级以上。 | 起升带载 1.5 m/s、空吊具 3.0 m/s；大车 0.9 m/s（加速度 0.4、减速度 0.5）；小车 4.5 m/s（加速度 0.9、减速度 1.0）。 | 严重 |

---

## 二、中（明显不合理，但未到"不可能"）

| 编号 | 文件:行号 | 问题 | 物理依据 | 修改建议 | 严重度 |
|---|---|---|---|---|---|
| M1 | `js/infrastructure.js:729-733` `:770-780` | 散货门机抓斗升降平均速度 5.9–7.2 m/s；回转 2.05 rad 用时 3.24 s = 0.633 rad/s = **6.0 rpm**；整个抓取循环 18 s。 | [已核实] 门座抓斗起重机：起升 40–80 m/min（0.67–1.33 m/s）、回转 0.8–1.5 rpm；Liebherr 移动式港口起重机起升 0–120 m/min、回转 0–1.6 rpm；抓斗典型循环 45–120 s（参考来源 3、7、8）。代码值超出 4–10×、3.8–7.5×、2.5–6.7×。 | 循环 18 → 62 s；回转段与升降段时长按 1.33 m/s 起升、0.157 rad/s 回转重新分配。 | 中 |
| M2 | `js/infrastructure.js:731`（`HOLD_DROP = 27.2`） | 抓斗最低点世界 y = 6.2 + 29.5 − 27.2 − 1.15 = **7.35 m**，而散货船货堆顶面在 y = 2.5 + 14×0.33×0.52 = **4.90 m**。抓斗全程悬在货堆上方 2.45 m，从不接触货物。 | [推算] 由 `createSculptedBargeMesh`（`js/traffic.js:2937-2941`）货堆几何与 `traffic.js:243` 船位（`WATER_Y = 0`）直接算得；`tipY = 29.5`、`HOLD_DROP` 见 `infrastructure.js:677-678,731`。 | `HOLD_DROP` 27.2 → 30.8，使抓斗颚口略入货堆（约 0.5 m）。 | 中 |
| M3 | `js/cranes.js:1535` `:1924-1925` | 轮胎吊小车 4.2 m/s；交接场桥小车 6.2 m/s、大车 3.4 m/s。 | [已核实] Liebherr RTG：小车 70 m/min（1.17 m/s）、大车空载 130 m/min（2.17 m/s）/满载 70 m/min；Konecranes RTG 小车 70–82 m/min、大车 130–135 m/min（参考来源 9–11）。代码大车 2.3 m/s 与空载值吻合，小车 4.2 m/s 超出 3.1–3.6×，交接场桥大车 3.4 m/s 超出 1.5×、小车 6.2 m/s 超出 4.5×。 | RTG 小车 4.2 → 1.3 m/s（加速度 0.6、减速度 0.8）；交接场桥大车 3.4 → 2.2 m/s、小车 6.2 → 1.4 m/s。 | 中 |
| M4 | `js/infrastructure.js:1002-1021` | 12 座 29 m 高杆灯立在集卡干道正中：x ∈ {−155, −55, 45, 155} 正是 4 条引桥干道中心线（宽 11.8 m），z ∈ {22, 98, 182} 全部落在 3 条横向干道（z 13.1–24.9 / 92.1–103.9 / 176.1–187.9）内，即 12 个路口中心。 | [推算] `js/traffic.js:1132-1178` `buildTruckRoutes` 的 4 条环线恰好沿 x = −155/−55/45/155 与 z = 19/98/182 行驶；灯杆基础半径 0.36 m 立于车道中心。 | 灯杆移到路缘外：x = 引桥中心 + 7.2，z = 25.5 / 104.5 / 188.5（横向干道南侧路缘外），并逐一核对不压箱区、不压交接场桥轨道、不压仓库。 | 中 |
| M5 | `js/infrastructure.js:887` | 2# 仓库（x=−34, z=196, d=28）跨度 z 182–210，压占 z=182 横向干道（176.1–187.9）南侧 5.9 m。 | [推算] `config.js` `CROSS_ROADS_Z = [19, 98, 182]`，路面宽 11.8 m。 | 仓库南移至 z=200.5（跨度 186.5–214.5），北缘退到路缘外 1.4 m。需同步核对南侧场地边界（YARD.MAX_Z = 216）。 | 中 |
| M6 | `js/config.js:219-222` | 前沿暂存区 `rowsZ = [-52.6, -50.0, -47.4]` 中间一排正好压在集卡车道 `TRUCK_LANE_Z = -50` 上。 | [推算] `config.js` `PIER.TRUCK_LANE_Z = -50`；`buildTruckRoutes` 中 4 条环线均经 `(x, -50)` 段。 | `rowsZ` 整体移到车道与后轨之间的空档，例如 `[-56.2, -53.8, -51.4]`（后轨 `RAIL_BACK_Z = -42`，岸桥陆侧门腿在 z=−50+8=−42，需另行核对净距）。 | 中 |
| M7 | `js/sentinel/points.js:186` `:200` `:228` `:214` | PH-01/02/04 三个测点 y=2.4，比平台面 `DECK_Y = 6.2` 低 3.8 m，埋在泵房基础板下；PH-03.LEVEL 在 2# 罐体中部（罐中心世界 (296.2, 185.8)，罐顶 y≈15.4），而 `installNote` 写"罐顶垂直法兰安装"。 | [推算] 由 `js/sentinel/facilities.js` 泵房组原点 (284, 6.2, 188)、罐体 `CylinderGeometry(2.7, 2.7, 8.4)` 局部 (6.5/12.2, 4.55, −2.2) 换算。 | 三个测点 y 改为 6.2+1.4（管道中心高 1.4 m，见 `facilities.js` 主管线局部 y=1.4）；PH-03 改到罐顶 (296.2, 15.4, 185.8)。 | 中 |
| M8 | `js/cranes.js:703` `:1361` `:1763` | 吊具旋锁动作 `LOCK_SEC = 0.65` s。 | [未核实] 真实旋锁到位-闭锁-信号确认约 2–4 s。本次未取得可引用来源，按量级可疑处理。 | 0.65 → 2.5 s。 | 中 |
| M9 | `js/traffic.js:485` | 集卡 `maxSpeed = 10.8 + (i%3)*1.1` → 10.8–13.0 m/s（39–47 km/h）。 | [推算] 港区堆场道路普遍限速 15–25 km/h；40 km/h 以上在堆场转弯半径 7.5 m（`buildTruckRoutes` `CORNER_R`）处侧向加速度 = v²/r = 11²/7.5 = 16 m/s²，远超侧向附着极限。 | `maxSpeed` 改为 5.6 + (i%3)×0.8 → 5.6–7.2 m/s（20–26 km/h），弯道侧向加速度 4.2–6.9 m/s²，仍偏高但可接受。 | 中 |
| M10 | `js/traffic.js:1665` | 集卡加速度 6.5 m/s²（0.66 g）。 | [推算] 满载半挂牵引车（约 40 t）峰值加速度受驱动轮附着限制约 0.3–0.4 g；0.66 g 需要 μ>0.67 的驱动轴附着。 | 6.5 → 2.2 m/s²。 | 中 |

---

## 三、轻（观感/一致性，不影响运行）

| 编号 | 文件:行号 | 问题 | 物理依据 | 修改建议 | 严重度 |
|---|---|---|---|---|---|
| L1 | `js/aerial.js:86` | 大气雾用 `1 − exp(−(d·od)²)`（FogExp2 平方律），不是 Beer–Lambert 的 `1 − exp(−τ)`。白天预设 τ≈0.43 时给出 0.169，物理值应为 0.349，雾量被系统性低估约一半。 | [推算] 朗伯-比尔消光：I/I₀ = e^(−τ)。代码在 `:80-86` 已正确解析积分出光学厚度 `od`，随后又套了平方。 | 改用 `1 − exp(−τ)`。**需同步重调 4 个大气预设**的 `fog.density` / `aerialFalloff`，否则画面会整体变灰。 | 轻 |
| L2 | `js/config.js:278` | 白天 `aerialFalloff: 1/400` m。 | [未核实] 对流层气溶胶标高常取约 1200 m。本次未取得可引用来源。 | 若采纳 L1 的 Beer–Lambert 改造，再统一重调。 | 轻 |
| L3 | `js/config.js:275` | 白天 `fog.density: 0.0010` → 按 FogExp2 5% 对比度阈值换算，能见度 V = 1.732/density ≈ **1.7 km**，与"晴朗白天"预设不符。 | [推算] `1 − exp(−(V·d)²) = 0.95` → `V = √(−ln 0.05)/d = 1.732/d`。 | 与 L1 一并处理。 | 轻 |
| L4 | `js/environment.js` | 对岸在 z ≈ −400…−650，江面仅约 320 m 宽。 | [未核实] 长江中游典型江宽 1–2 km（量级）。本次未取得可引用来源。 | 属场景构图取舍，不改。 | 轻 |
| L5 | `js/traffic.js:2005` | 船载集装箱 `11.6 × 2.55 × 2.42` m，ISO 668 40 ft 为 `12.192 × 2.591 × 2.438` m。 | [推算] ISO 668 外部尺寸；堆场箱 `js/yard.js` 用 12.2/6.05 已吻合。 | 改 12.19 × 2.59 × 2.44。需同步核对舱位间距 12.4 m（`bayXs` 间距 12.4）与甲板堆高 2.58 m。 | 轻 |
| L6 | `js/traffic.js:160-163` | 4 根系泊缆的岸端都固定在 z = −61.05，与最近系船柱相距 0.7–2.0 m，缆绳末端悬空。 | [推算] 由 `PIER.MIN_Z = −62`、系船柱布置与缆绳端点坐标直接比对。 | 把缆绳岸端 x 对齐到最近系船柱。 | 轻 |
| L7 | `js/infrastructure.js:254` | 岸桥轨道 `BoxGeometry(LENGTH−4, 0.24, 0.34)`，轨宽 0.34 m。 | [未核实] 起重机轨道常见轨头宽 0.12–0.15 m（QU 系列）。本次未取得可引用来源。 | 0.34 → 0.15。 | 轻 |
| L8 | `js/config.js:157`、`js/infrastructure.js:644` | 注释与代码不符：写"31 块堆场箱区"，实际 `YARD_BLOCKS` 只有 27 块；受料斗注释"局部 z = +8.5"，代码为 9.2。 | [推算] 直接计数/读值。 | 改注释。 | 轻 |

---

## 四、发现但**不修改**（属业务逻辑 / KPI 口径，按指令保持原样）

| 编号 | 文件:行号 | 问题 | 说明 |
|---|---|---|---|
| N1 | `js/yard.js:435` `:447` | `teu: Math.floor(totalBoxes * 0.42 / 0.58)` 把"自然箱数"直接当 TEU 报（40 ft 箱应折 2 TEU）。 | 属 KPI 口径，按指令不动。 |
| N2 | `js/hud.js:68` | `totalTeu: 14820`，而三维场内实际堆存约 6400 TEU，两者差 2.3 倍。 | 属 KPI 口径，按指令不动。 |
| N3 | `js/traffic.js:584` | HUD"当前车速"用 `speed * 2.4` 换算 km/h，正确系数应为 3.6，显示值偏低 33%。 | 属显示口径，按指令不动；已在对话中提示。 |
| N4 | `js/sentinel/mock-engine.js:239` | 声明注入 50 Hz 工频干扰，实际写的是 `Math.sin(t * 9.5)` = 1.51 Hz；且 `:773` 以 1 Hz 采样，50 Hz 高于奈奎斯特频率 0.5 Hz，本就不可观测。 | 属业务逻辑（信号生成），按指令不动；建议后续单独立项。 |

---

## 五、已复核无问题项

- 堆场集装箱尺寸：`js/yard.js` `boxW = 2.44` / `boxH = 2.6` / 20 ft 长 6.05 / 40 ft 长 12.2，与 ISO 668 吻合。
- 27 个箱区 X/Z 范围互不重叠；12 台 RTG 的行走轨道（`b.x ± span/2`）均在集装箱占位之外。
- 3 座交接场桥站（跨度 28、列距 3.4、行 z 46/60/74）与相邻箱区无干涉。
- 码头平台/桩基/引桥尺度：`PIER` 420 × 24 × 1.25 m、桩底 −2.8 m、4 条引桥宽 12 m，自洽。
- 船舱位布置：4 排箱（`rowZs` 间距 2.68、箱宽 2.42 → 总宽 10.46 m）在 14.4 m 与 15.6 m 两种船宽下均不悬出舷外。
- 船舶 TEU/进度算式：4 艘船 `doneTeu = boxes × 2`、`progress = doneTeu / totalTeu` 均自洽。
- 哨兵测点量程与单位：PM10 [0,1000]、TEMP [−20,80]、PRESS [0,1.6] MPa、FLOW [0,200] m³/h、LEVEL [0,6.0] m，均合理。
- 岸桥 `HIGH_DROP` / `TRUCK_DROP` 净空：吊具在最高点与最低点均不与船载箱、码头面干涉。
- 岸桥几何：轨距 16 m、门架 18.6 m、臂架 27.8 m、前伸 34 m、后伸 20 m，与 84 m × 15.6 m 船型匹配。

---

## 六、参考来源（仅列本次会话实际检索到的）

1. PIANC MarCom WG 211 (2024), *Guidelines for the Design, Manufacturing and Testing of Fender Systems 2024*, §5.4.3 与 Table 5-3（特征靠泊速度 0.10–0.40 m/s；"新建泊位靠泊速度限值不应低于 0.10 m/s"）。<https://publishedetenders.blob.core.windows.net/publishedetenderscontainer/50994/WG%20211_Fenders%20Guideline.pdf>
2. 山瀬晴義・上田茂・岡田達彦・荒井章之・清水謙太郎 (2013), *Characteristics of Measured Berthing Velocity and the Application for Fender Design of Berthing Ship*, J-STAGE。<https://www.jstage.jst.go.jp/article/jscejoe/69/2/69_I_67/_article/-char/en>（受控靠泊平均 8–9 cm/s，变异系数 0.5）
3. WUXIN Port Machinery, *Grab Bucket Portal Crane* 技术参数表（起升 40–80 m/min、回转 0.8/1/1.2/1.5 rpm、最小工作幅度 8–13 m）。<https://en.wuxinzg.cn/products_detail/57.html>
4. Konecranes (2024), *Ship-to-Shore Crane (STS) Technical Information*（起升带载 75–90 m/min、空吊具 150–180 m/min、小车 180–300 m/min、大车 45–55 m/min）。<https://www.konecranes.com/system/files/2024-04/7593_sts_monobox_technical_doc_v2.pdf>
5. Liebherr, *Ship-to-shore container cranes* 规格表（起升 50–180 m/min、小车 150–240 m/min、行走 45 m/min）。<https://www.liebherr.com/en-us/maritime-cranes/products/port-equipment/ship-to-shore-container-cranes-4433170>
6. Nidec Industrial Solutions, *Ship to Shore Crane System – Tampa* 案例（ZPMC 65 LT：空吊具 180 m/min、带载 90 m/min、小车 240 m/min；大车电机 16 × 20/36/46 kW）。<https://www.nidec-conversion.com/wp-content/uploads/2023/07/DEP2017.05.26EN.01.US_.Case-Study_PortsAmerica_AC_STS_Cranes-1.pdf>
7. Liebherr, *LHM 420 / LHM 550* 移动式港口起重机数据表（起升 0–120 m/min、回转 0–1.6 rpm）。<https://assets-cdn.liebherr.com/versions/dd158a1c-2015-4e0b-935b-315011a38684/original/>
8. Muscă, G. D. & Radu, A. (Galați 大学), *Transport of Construction Materials Using a Crane Equipped with a Clamshell Grab*（抓斗典型循环 45–120 s）。<https://ojs.ugal.ro/index.php/im/en/article/download/10107/8756>
9. Liebherr Container Cranes, *Rubber Tyre Gantry Crane* 数据表（空载起升 60 m/min、满载 30 m/min、小车 70 m/min、大车空载 130 m/min / 满载 70 m/min）。<https://www-assets.liebherr.com/media/bu-media/lhbu-mcc/downloads-und-brosch%C3%BCren-neu/brosch%C3%BCren/container-cranes-(lcc)/liebherr-port-equipment-rtg-datasheet-2026.pdf>
10. Konecranes (2021), *RTG Typical Tech Specs*（满载起升 26–31 m/min、空吊具 52–62 m/min、小车 70–82 m/min、大车 130–135 m/min）。<https://www.konecranes.com/sites/default/files/2021-06/RTG_typical_tech_specs_0.pdf>
11. Konecranes (2022), *Konecranes Noell RTG*（带载起升 23–26 m/min、空吊具 52–58 m/min、小车 70 m/min、大车 130 m/min）。<https://www.konecranes.com/sites/default/files/2022-10/Konecranes_Noell_RTG_tech_document.pdf>

**未能取得来源的条目**：M8（旋锁时间）、L2（气溶胶标高）、L4（长江江宽）、L7（起重机轨宽）——检索工具本次不可用，已在表中标 [未核实]。
