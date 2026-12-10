# 电子哨兵 · 孪生消息协议 v1

孪生、判定内核、采集终端、HIL 仿真盒之间的唯一契约。改字段先改本文件，再改代码。

## 连接

- 地址：`ws://127.0.0.1:8080/ws`（由 `node server.mjs` 提供，零依赖，断网可用）
- 帧：UTF-8 文本，每帧一个 JSON 对象
- 中枢行为：任一连接发来的消息**原样广播给其余所有连接**，补 `ts`（缺省时）和 `from`（发送方角色），并追加到 `data/trace/<YYYY-MM-DD>.jsonl` 留痕
- 连上后先发一次 `hello`

Python 示例（判定内核侧，需 `pip install websockets`）：

```python
import asyncio, json, websockets
async def main():
    async with websockets.connect("ws://127.0.0.1:8080/ws") as ws:
        await ws.send(json.dumps({"type": "hello", "role": "kernel", "name": "judge-core"}))
        async for raw in ws:
            msg = json.loads(raw)
            if msg["type"] == "inject": ...
asyncio.run(main())
```

## 公共字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `type` | string | 消息类型，见下 |
| `ts` | number | 毫秒时间戳（Unix epoch） |
| `from` | string | 中枢填写：`twin` / `kernel` / `terminal` / `hil` / `mock` |
| `point` | string | 测点编号，取自 `js/sentinel/points.js`，如 `YD-01.PM10` |

## 消息类型

### hello（任意方 → 中枢）
`{ "type": "hello", "role": "kernel", "name": "judge-core" }`

### sample（终端 → 全体）测点原始值
```json
{ "type": "sample", "point": "YD-01.PM10", "value": 86.4, "seq": 10233, "aux": "东南 135°", "ts": 1789000000000 }
```
`seq` 为终端逐点自增序号，用于补传去重。断网补传时额外带 `"replay": true`。`aux` 为可选辅助量（如风速测点附带风向）。

### terminal（终端 → 全体）终端自检与 HIL 回读核对（环节一）
```json
{
  "type": "terminal",
  "voltage_v": 24.08,
  "mcu_temp_c": 38.4,
  "firmware": "v1.4.2",
  "wdt_resets": 0,
  "sd_usage_pct": 12.4,
  "rs485_latency_ms": 14,
  "analog_ma": [{ "point": "YD-01.PM10", "ma": 5.48, "hil_ma": 5.47, "err_pct": 0.06 }]
}
```

### verdict（内核 → 全体）三态判定 + 证据包（方案表9）
```json
{
  "type": "verdict",
  "point": "YD-01.PM10",
  "conclusion": "suspect",
  "evidence": {
    "trigger_rules": ["L2.baseline_deviation", "L3.consistency_vote_fail"],
    "channels": ["YD-01.PM10", "YD-02.PM10"],
    "window": { "start": 1789000000000, "end": 1789000210000, "samples": 211 },
    "features": [{ "name": "z", "value": 4.7, "threshold": 3.0 }],
    "baseline_version": "slow-20260914-v7 / fast-20260914-1023-v3",
    "confidence": 0.91,
    "confidence_source": "L2 与 L3 一致支持",
    "actions": ["生成复核工单 WO-20260914-0031", "联动转保守侧"]
  }
}
```
`conclusion` 取值：`normal` / `suspect` / `untrusted`。`untrusted` 时可带 `"takeover": "人工" | "<替代测点编号>"`。

### alarm（内核 → 全体）告警（方案表14）
```json
{ "type": "alarm", "id": "AL-0031", "level": 2, "point": "YD-01.PM10", "rule": "L2.baseline_deviation", "text": "基线偏离持续 180 s", "suppressed": false }
```
`level`：1 不可信 / 2 可疑 / 3 提示。告警洪水合并时 `suppressed: true` 并带 `"merged_into": "AL-0029"`。

### workorder（内核或孪生 → 全体）工单状态变化
```json
{ "type": "workorder", "id": "WO-20260914-0031", "point": "YD-01.PM10", "level": 2, "status": "dispatched", "assignee": "值班员A", "note": "" }
```
`status` 顺序：`new` → `dispatched` → `processing` → `backfilled` → `closed`。回填时 `note` 写现场核对结论。

### inject（孪生 → HIL / 内核）注入故障用例
```json
{ "type": "inject", "run_id": "RUN-1789000000000", "scenario": "TC-01", "point": "YD-01.PM10", "params": { "slope_pct_per_min": 2, "duration_s": 300 } }
```
`scenario` 对应 `scenarios/TC-xx.json`；`params` 缺省时取用例文件里的默认值。HIL 盒与内核都读同一份故障用例文件。

### clear（孪生 → HIL / 内核）撤销注入
`{ "type": "clear", "run_id": "RUN-1789000000000", "point": "YD-01.PM10" }`

### link（终端 → 全体）链路状态，用于环节五断网补传
```json
{ "type": "link", "state": "offline" }
{ "type": "link", "state": "replay", "expected": 600, "replayed": 342, "duplicates": 0 }
{ "type": "link", "state": "online", "expected": 600, "replayed": 600, "duplicates": 0 }
```

## 孪生端行为约定

- 收到 `verdict` → 对应测点着色（绿/黄/红），证据包挂到点击详情
- 收到 `alarm` / `workorder` → 进入看板；工单按钮推进状态时由孪生发 `workorder`
- 连接中枢失败或未收到任何 `kernel` 消息时，孪生可切到**演示模式**（内置简化判定），界面显著标注"演示数据"，所发消息 `from` 为 `mock`
