/**
 * ESP32 双端实物联调与无硬件彩排模拟器
 * 模拟两块物理 ESP32 同时接入 ws://127.0.0.1:8080/ws：
 *  1) 固定端 ESP32-S3 (role: "terminal")：推送 SS-01.TEMP / YD-01.PM10 / SS-03.PD 与 ai_status
 *  2) 狗背便携基准采样盒 (role: "mobile")：响应平台 mobile_cmd 或自动执行 enroute -> sampling -> done
 *
 * 用法：
 *   node tools/esp32-sim.mjs --auto   # 自动跑完 60 分钟剧本核心数字流（约 10 秒）
 *   node tools/esp32-sim.mjs          # 保持实时在线并响应平台派单调度，Ctrl+C 退出
 */

const WS_URL = `ws://127.0.0.1:${process.env.PORT || 8080}/ws`;
const isAuto = process.argv.includes('--auto');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function connectClient(role, name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const timer = setTimeout(() => reject(new Error(`${role} connect timeout`)), 5000);
    ws.onopen = () => {
      clearTimeout(timer);
      ws.send(JSON.stringify({ type: 'hello', role, name }));
      resolve(ws);
    };
    ws.onerror = (err) => {
      clearTimeout(timer);
      reject(err);
    };
  });
}

async function main() {
  const fixedWs = await connectClient('terminal', 'esp32-s3-fixed');
  const mobileWs = await connectClient('mobile', 'esp32-unitree-ref');

  let seq = 2000;
  let tempVal = 45.2;
  let dustVal = 68.5;
  let diVal = 0;
  let verdictState = 'normal';
  let mobileBusy = false;

  function sendFixed(obj) {
    if (fixedWs.readyState === 1) fixedWs.send(JSON.stringify(obj));
  }

  function sendMobile(obj) {
    if (mobileWs.readyState === 1) mobileWs.send(JSON.stringify(obj));
  }

  async function runMobileCycle(targetPoint = 'SS-01.TEMP', isFault = true) {
    if (mobileBusy) return;
    mobileBusy = true;
    const refVal = targetPoint === 'YD-01.PM10' ? 74.0 : 45.2;
    const base = isFault ? refVal : tempVal;

    sendMobile({ type: 'mobile_sample', dog_id: 'unitree-01', target_point: targetPoint, state: 'enroute', value: base, unit: '℃', aux_pm10: 64.0, battery_pct: 86 });
    await sleep(isAuto ? 400 : 1800);

    const steps = isAuto ? 8 : 12;
    for (let i = 0; i < steps; i++) {
      const val = Number((base + (Math.random() - 0.5) * 0.3).toFixed(1));
      sendMobile({ type: 'mobile_sample', dog_id: 'unitree-01', target_point: targetPoint, state: 'sampling', value: val, unit: '℃', aux_pm10: 63.8, battery_pct: 86 });
      await sleep(isAuto ? 180 : 900);
    }

    sendMobile({ type: 'mobile_sample', dog_id: 'unitree-01', target_point: targetPoint, state: 'done', value: Number(base.toFixed(1)), unit: '℃', aux_pm10: 64.1, battery_pct: 85 });
    mobileBusy = false;
  }

  mobileWs.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data);
      if (m.type === 'mobile_cmd') {
        if (m.action === 'start_sample') {
          runMobileCycle(m.target_point || 'SS-01.TEMP', true);
        } else if (m.action === 'return_home') {
          sendMobile({ type: 'mobile_sample', dog_id: 'unitree-01', target_point: m.target_point || 'SS-01.TEMP', state: 'idle', value: 45.2, unit: '℃', battery_pct: 85 });
        }
      }
    } catch (e) {
      // ignore invalid frames
    }
  };

  function emitLiveTick() {
    seq++;
    const ma = 4 + ((tempVal - -20) / 100) * 16;
    sendFixed({ type: 'sample', point: 'SS-01.TEMP', value: Number(tempVal.toFixed(1)), seq, aux: `${ma.toFixed(2)} mA` });
    sendFixed({ type: 'sample', point: 'YD-01.PM10', value: Number((dustVal + (Math.random() - 0.5) * 3).toFixed(1)), seq });
    sendFixed({ type: 'sample', point: 'SS-03.PD', value: diVal, seq });
    const zScore = verdictState === 'normal' ? 0.42 : verdictState === 'suspect' ? 4.71 : 5.4;
    const score = verdictState === 'normal' ? 0.11 : verdictState === 'suspect' ? 0.81 : 0.93;
    sendFixed({ type: 'ai_status', point: 'SS-01.TEMP', model_ver: 'iforest-v2-cal', infer_ms: 1.8, anomaly_score: score, z_score: zScore, state: verdictState });
    sendFixed({
      type: 'terminal',
      voltage_v: 24.08,
      mcu_temp_c: 38.4,
      firmware: 'ESP32-S3-v2.0-edge',
      wdt_resets: 0,
      sd_usage_pct: 12.4,
      rs485_latency_ms: 13,
      rs485_point: `YD-01.PM10 (${dustVal.toFixed(1)} µg/m³)`,
      analog_ma: [{ point: 'SS-01.TEMP', ma: Number(ma.toFixed(2)), ref_ma: Number(ma.toFixed(2)), err_pct: 0.08 }],
    });
  }

  if (!isAuto) {
    console.log('[esp32-sim] 双端模拟在线中 (SS-01.TEMP, YD-01.PM10, SS-03.PD)，等待平台调度或 Ctrl+C 退出...');
    emitLiveTick();
    setInterval(emitLiveTick, 1000);
    return;
  }

  // --auto 自动化全流程自测
  console.log('[esp32-sim] 1/5 上线推送正常三实装点 + 端侧 AI (1.8ms)...');
  emitLiveTick();
  await sleep(500);

  console.log('[esp32-sim] 2/5 模拟拧零位电位器缓慢漂移至 74.8℃ -> 报可疑(黄) + 派单...');
  for (const v of [52.0, 61.5, 69.2, 74.8]) {
    tempVal = v;
    emitLiveTick();
    await sleep(200);
  }
  verdictState = 'suspect';
  emitLiveTick();
  sendFixed({
    type: 'verdict',
    point: 'SS-01.TEMP',
    conclusion: 'suspect',
    evidence: {
      trigger_rules: ['L2.baseline_deviation', 'L4.unsupervised_score_high'],
      channels: ['SS-01.TEMP', 'SS-03.PD'],
      window: { start: Date.now() - 60000, end: Date.now(), samples: 60 },
      features: [{ name: 'z', value: 4.71, threshold: 3.0 }],
      baseline_version: 'slow-day_normal-v1 / fast-esp32-v1',
      confidence: 0.91,
      confidence_source: 'L2 + L4 端侧无监督一致支持',
      actions: ['生成可疑复核工单', '联动转保守侧'],
    },
  });
  sendFixed({ type: 'alarm', id: 'AL-SIM-01', level: 2, point: 'SS-01.TEMP', rule: 'L2.baseline_deviation', text: '零点缓慢漂移持续越限', suppressed: false });
  sendFixed({ type: 'workorder', id: 'WO-SIM-0001', point: 'SS-01.TEMP', level: 2, status: 'dispatched', assignee: '运维工程师', note: '管理员已派单，调度机器狗核查' });
  await sleep(400);

  console.log('[esp32-sim] 3/5 狗背移动基准盒采样比对 (45.2℃ vs 74.8℃)...');
  const tickTimer = setInterval(emitLiveTick, 250);
  await runMobileCycle('SS-01.TEMP', true);
  clearInterval(tickTimer);
  verdictState = 'untrusted';
  emitLiveTick();
  await sleep(300);

  console.log('[esp32-sim] 4/5 模拟人工拧回零位 -> 双曲线重合恢复绿态...');
  for (const v of [62.0, 51.0, 45.3]) {
    tempVal = v;
    emitLiveTick();
    await sleep(200);
  }
  verdictState = 'normal';
  emitLiveTick();
  sendFixed({
    type: 'verdict',
    point: 'SS-01.TEMP',
    conclusion: 'normal',
    evidence: { trigger_rules: [], channels: ['SS-01.TEMP', 'unitree-01.MLX90614'], features: [{ name: '复测残差', value: 0.1, threshold: 2.0 }], confidence: 0.98, confidence_source: '维修复测合格', actions: ['恢复正常联动'] },
  });
  sendFixed({ type: 'workorder', id: 'WO-SIM-0001', point: 'SS-01.TEMP', level: 2, status: 'closed', assignee: '硬件维修工程师 A', note: '零位漂移校回，复测温差 0.1℃' });

  console.log('[esp32-sim] 5/5 模拟 TF 卡断网 26 条零重复补传...');
  sendFixed({ type: 'link', state: 'offline', expected: 26, replayed: 0, duplicates: 0 });
  await sleep(250);
  sendFixed({ type: 'link', state: 'replay', expected: 26, replayed: 14, duplicates: 0 });
  await sleep(200);
  sendFixed({ type: 'link', state: 'online', expected: 26, replayed: 26, duplicates: 0 });
  await sleep(300);

  console.log('[esp32-sim] OK 全流程消息验证完成!');
  fixedWs.close();
  mobileWs.close();
  setTimeout(() => process.exit(0), 100);
}

main().catch((err) => {
  console.error('[esp32-sim] ERROR:', err);
  process.exit(1);
});
