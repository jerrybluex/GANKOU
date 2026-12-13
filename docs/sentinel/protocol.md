# 电子哨兵 · 孪生消息协议 v2

孪生、固定端 ESP32-S3 边缘哨兵、狗背 ESP32 便携基准采样盒、外部判定内核之间的唯一契约。改字段先改本文件，再改代码。

## 连接

- 地址：`ws://127.0.0.1:8080/ws`（或同局域网 IP，由 `node server.mjs` 提供，零依赖，断外网可用）
- 帧：UTF-8 文本，每帧一个 JSON 对象
- 中枢行为：任一连接发来的消息**原样广播给其余所有连接**，补 `ts`（缺省时）和 `from`（发送方角色），并追加到 `data/trace/<YYYY-MM-DD>.jsonl` 留痕；当 `terminal` / `kernel` 客户端全部断开时，中枢广播 `link: { state: "offline", reason: "terminal_disconnected" }`
- 连上后先发一次 `hello`

## 公共字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `type` | string | 消息类型，见下 |
| `ts` | number | 毫秒时间戳（Unix epoch） |
| `from` | string | 中枢填写：`twin` / `kernel` / `terminal` / `mobile` / `mock` / `hub` |
| `point` | string | 测点编号，取自 `js/sentinel/points.js`，现场 3 实装点为 `SS-01.TEMP`、`YD-01.PM10`、`SS-03.PD` |

## 消息类型

### hello（任意方 → 中枢）
- 固定端边缘哨兵：`{ "type": "hello", "role": "terminal", "name": "esp32-s3-fixed" }`
- 狗背便携基准采样盒：`{ "type": "hello", "role": "mobile", "name": "esp32-unitree-ref" }`
- 外部 Python/边缘判定内核：`{ "type": "hello", "role": "kernel", "name": "judge-core" }`

### sample（固定端 terminal → 全体）测点原始值
```json
{ "type": "sample", "point": "SS-01.TEMP", "value": 45.2, "seq": 10233, "aux": "11.24 mA", "ts": 1789000000000 }
```
`seq` 为终端逐点自增序号，用于断网补传去重。断网补传时额外带 `"replay": true`。`aux` 为可选辅助量（如回路毫安值、风向等）。

### ai_status（固定端 terminal / kernel → 全体）端侧轻量 AI 状态（第一/三幕右屏大字显示）
```json
{
  "type": "ai_status",
  "point": "SS-01.TEMP",
  "model_ver": "iforest-v2-cal",
  "infer_ms": 1.8,
  "anomaly_score": 0.11,
  "z_score": 0.42,
  "state": "normal",
  "ts": 1789000000000
}
```
`state` 取值：`normal` / `suspect` / `untrusted`。

### mobile_sample（狗背 mobile → 全体）便携基准盒实时采样（第四/五幕）
```json
{
  "type": "mobile_sample",
  "dog_id": "unitree-01",
  "target_point": "SS-01.TEMP",
  "state": "sampling",
  "value": 45.2,
  "unit": "℃",
  "aux_pm10": 62.4,
  "battery_pct": 86,
  "ts": 1789000000000
}
```
`state` 取值：`idle`（待命）/ `enroute`（赴场中）/ `sampling`（架前 30 cm 定点采样中）/ `done`（本轮采样完成）。

### mobile_cmd（孪生 twin → 狗背 mobile）调度指令
```json
{
  "type": "mobile_cmd",
  "dog_id": "unitree-01",
  "target_point": "SS-01.TEMP",
  "action": "start_sample",
  "duration_s": 15,
  "ts": 1789000000000
}
```
`action` 取值：`start_sample` / `return_home`。

### terminal（固定端 terminal → 全体）终端自检与三点标定状态（第一幕）
```json
{
  "type": "terminal",
  "voltage_v": 24.08,
  "mcu_temp_c": 38.4,
  "firmware": "ESP32-S3-v2.0-edge",
  "wdt_resets": 0,
  "sd_usage_pct": 12.4,
  "rs485_latency_ms": 14,
  "analog_ma": [{ "point": "SS-01.TEMP", "ma": 11.24, "ref_ma": 11.25, "err_pct": 0.06 }]
}
```

### verdict（内核/终端 → 全体）三态判定 + 证据包
```json
{
  "type": "verdict",
  "point": "SS-01.TEMP",
  "conclusion": "suspect",
  "evidence": {
    "trigger_rules": ["L2.baseline_deviation", "L4.unsupervised_score_high"],
    "channels": ["SS-01.TEMP", "SS-03.PD"],
    "window": { "start": 1789000000000, "end": 1789000060000, "samples": 60 },
    "features": [{ "name": "z", "value": 4.7, "threshold": 3.0 }],
    "baseline_version": "slow-day_normal-v1 / fast-esp32-v1",
    "confidence": 0.91,
    "confidence_source": "L2 与 L4 一致支持",
    "actions": ["生成可疑复核工单", "联动转保守侧"]
  }
}
```
`conclusion` 取值：`normal` / `suspect` / `untrusted`。`untrusted` 时可带 `"takeover": "人工" | "<替代测点编号>"`。

### alarm（内核/终端 → 全体）告警
```json
{ "type": "alarm", "id": "AL-0031", "level": 2, "point": "SS-01.TEMP", "rule": "L2.baseline_deviation", "text": "零点缓慢漂移持续越限", "suppressed": false }
```
`level`：1 不可信 / 2 可疑 / 3 提示。告警洪水合并时 `suppressed: true` 并带 `"merged_into": "AL-0029"`。

### workorder（内核或孪生 → 全体）“派单—狗核—人修”工单状态变化
```json
{ "type": "workorder", "id": "WO-20261211-0001", "point": "SS-01.TEMP", "level": 2, "status": "dispatched", "assignee": "运维工程师", "note": "管理员已审证派单" }
```
`status` 顺序：`new`（待管理员审核）→ `dispatched`（已派单给工程师）→ `inspecting`（机器狗采样核查中）→ `repairing`（实锤故障·人工维修中）→ `closed`（复测通过·已闭环）。兼容旧版 `processing` / `backfilled` 状态值。

### inject / clear（孪生 → 离线演练）演练注入与复归
`{ "type": "inject", "run_id": "RUN-...", "scenario": "TC-01", "point": "SS-01.TEMP" }` / `{ "type": "clear", "run_id": "...", "point": "SS-01.TEMP" }`

### link（终端/中枢 → 全体）链路状态，用于第五幕断网补传
```json
{ "type": "link", "state": "offline" }
{ "type": "link", "state": "replay", "expected": 26, "replayed": 18, "duplicates": 0 }
{ "type": "link", "state": "online", "expected": 26, "replayed": 26, "duplicates": 0 }
```

## 孪生端行为约定（按测点接管）

- 收到 `from === 'terminal'` 或 `from === 'kernel'` 的测点帧 → 仅对该测点启用真实流接管（Per-Point Live Override），其余未接入硬件的背景测点仍由演示内核保持绿态运行，顶部状态切为“实物在线（LIVE）”。
- 收到 `mobile_sample`（`state === 'sampling' | 'done'`）→ 自动弹出“固定哨兵 vs 移动基准”双曲线实时对比窗并自动执行双分支残差判别；触发 3D 巡检机器狗模型移至目标测点前采样。
- 连接中枢失败或未收到任何真实设备消息时，孪生运行在演示模式（所发消息 `from` 为 `mock`），支持离线全流程排练演练。
