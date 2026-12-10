/**
 * 电子哨兵 · 内置演示采样与四层轻量判定内核
 * 仅在未接入外部 Python 判定内核时运行；所有输出均标注为「演示数据」。
 * 实现：
 *  - L1 五项活性硬判据（心跳/同值冻结/量程/采集率/变化率+开关量抖动/计数重复）
 *  - L2 双尺度中位数/MAD + 工况条件化残差与基线冻结 (3.4)
 *  - L3 跨源互证（冗余通道 + 物理机理约束）
 *  - L4 无监督滑窗异常检测
 *  - 可疑超时自动降级不可信、工单回填驱动基线复核、ISA-18.2 洪水抑制
 *  - 环节一终端自检/HIL回读核对与环节五断网缓存补传演示
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  const CONDITIONS = [
    { code: 'day_normal', label: '白班·常态装卸', dustBias: 0, flowBias: 0, tempBias: 0 },
    { code: 'peak_load', label: '高峰·双桥满载', dustBias: 18, flowBias: 14, tempBias: 4.5 },
    { code: 'night_low', label: '夜间·低负荷作业', dustBias: -14, flowBias: -12, tempBias: -3.5 },
  ];

  const DOWNGRADE_WINDOW_MS = 25000;

  function median(arr) {
    if (!arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) * 0.5;
  }

  function mad(arr, med) {
    if (!arr.length) return 0;
    const dev = arr.map((v) => Math.abs(v - med));
    return median(dev);
  }

  function compassLabel(deg) {
    const dirs = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
    const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
    return `${dirs[idx]} ${Math.round(deg)}°`;
  }

  function createMockEngine({ scenarios, onSample, onVerdict, onAlarm, onWorkorder, onLink, onCondition, onTerminal }) {
    const { POINTS } = window.PortTwin.SentinelPoints;
    const scenarioMap = new Map((scenarios || []).map((s) => [s.id, s]));

    let enabled = true;
    let tickCount = 0;
    let alarmSeq = 1;
    let woSeq = 1;
    let timerId = null;
    let condIdx = 0;
    let condVersion = 1;

    const conditionState = {
      code: CONDITIONS[0].code,
      label: CONDITIONS[0].label,
      frozenUntil: 0,
      version: 1,
    };

    // 环节五断网缓存与补传状态
    const linkState = {
      mode: 'online', // 'online' | 'offline' | 'replay'
      cachedRecords: [],
      expected: 0,
      replayed: 0,
      duplicates: 0,
      replayTimer: null,
    };

    const channels = new Map();
    POINTS.forEach((pt, idx) => {
      const mid = (pt.normal[0] + pt.normal[1]) * 0.5;
      const spread = Math.max(0.05, (pt.normal[1] - pt.normal[0]) * 0.35);
      const baseHistory = [];
      for (let i = 0; i < 24; i++) {
        const wave = Math.sin((i + idx) * 0.35) * spread * 0.55;
        baseHistory.push(pt.signal === 'DI' ? pt.normal[0] : mid + wave);
      }
      const med = median(baseHistory);
      const m = Math.max(spread * 0.3, mad(baseHistory, med));
      channels.set(pt.id, {
        point: pt,
        seq: 1000 + idx * 10,
        phase: idx * 0.41,
        value: baseHistory[baseHistory.length - 1],
        prevVal: null,
        rawHistory: baseHistory.slice(),
        baselineWindow: baseHistory.slice(),
        median: med,
        mad: m,
        baselineReviewCount: 0,
        baselineVersion: `slow-${CONDITIONS[0].code}-v1 / fast-demo-v1`,
        lastValue: null,
        sameCount: 0,
        dupCounterCount: 0,
        softStreak: 0,
        suspectSince: null,
        conclusion: 'normal',
        inject: null,
        alarmTimes: [],
        rootAlarmId: null,
        suppressedCount: 0,
        activeWoId: null,
      });
    });

    function getConditionBias(pt) {
      const c = CONDITIONS[condIdx];
      if (pt.redundancyGroup === 'yard_dust') return c.dustBias;
      if (pt.id === 'PH-02.FLOW') return c.flowBias;
      if (pt.id === 'SS-01.TEMP') return c.tempBias;
      return 0;
    }

    function isBaselineFrozen() {
      return Date.now() < conditionState.frozenUntil;
    }

    function emitAlarm(ch, level, rule, text, forcedFlood) {
      const now = Date.now();
      ch.alarmTimes = ch.alarmTimes.filter((t) => now - t < 10 * 60 * 1000);
      ch.alarmTimes.push(now);
      const isFlood = forcedFlood || ch.alarmTimes.length > 10;
      const id = `AL-${String(alarmSeq++).padStart(4, '0')}`;
      if (!isFlood || !ch.rootAlarmId) {
        ch.rootAlarmId = id;
      }
      if (isFlood) {
        ch.suppressedCount++;
      }
      onAlarm({
        type: 'alarm',
        from: 'mock',
        id,
        level,
        point: ch.point.id,
        rule,
        text: isFlood ? `[洪水抑制合并 #${ch.suppressedCount}] ${text}` : text,
        suppressed: isFlood,
        merged_into: isFlood ? ch.rootAlarmId : null,
        ts: now,
      });
    }

    function ensureWorkorder(ch, level, reason) {
      const now = Date.now();
      const day = new Date(now).toISOString().slice(0, 10).replace(/-/g, '');
      if (!ch.activeWoId) {
        ch.activeWoId = `WO-${day}-${String(woSeq++).padStart(4, '0')}`;
        onWorkorder({
          type: 'workorder',
          from: 'mock',
          id: ch.activeWoId,
          point: ch.point.id,
          level,
          status: level === 1 ? 'dispatched' : 'new',
          assignee: level === 1 ? '值班负责人' : '待认领',
          note: reason,
          ts: now,
        });
      } else if (level === 1) {
        onWorkorder({
          type: 'workorder',
          from: 'mock',
          id: ch.activeWoId,
          point: ch.point.id,
          level: 1,
          status: 'dispatched',
          assignee: '值班负责人',
          note: `升级处置：${reason}`,
          ts: now,
        });
      }
      return ch.activeWoId;
    }

    function synthesizeValue(ch, t) {
      const pt = ch.point;
      const span = pt.range[1] - pt.range[0];
      const mid = (pt.normal[0] + pt.normal[1]) * 0.5;
      const amp = (pt.normal[1] - pt.normal[0]) * 0.35;
      const condBias = getConditionBias(pt);
      let auxText = '';

      let val;
      if (pt.signal === 'DI') {
        if (pt.id === 'GT-02.BARRIER') {
          val = Math.sin(t * 0.35) > 0.2 ? 1 : 0;
        } else {
          val = pt.normal[0];
        }
      } else if (pt.redundancyGroup === 'yard_dust') {
        const common = Math.sin(t * 0.14) * 18 + Math.cos(t * 0.05) * 10;
        val = mid + condBias + common + (Math.random() - 0.5) * 4;
      } else if (pt.redundancyGroup === 'pump_hydraulics' && pt.id === 'PH-02.FLOW') {
        const pumpOn = channels.get('PH-04.VALVE').value >= 0.5;
        val = pumpOn ? mid + condBias + Math.sin(t * 0.18) * 10 + (Math.random() - 0.5) * 2.5 : 2.0;
      } else if (pt.id === 'GT-03.LPR') {
        val = Math.min(pt.range[1], Math.round(120 + (t % 360)));
      } else {
        val = mid + condBias + Math.sin(t * 0.16 + ch.phase) * amp + (Math.random() - 0.5) * amp * 0.28;
      }

      if (pt.hasWindDir) {
        const deg = 135 + Math.sin(t * 0.05) * 24;
        auxText = compassLabel(deg);
      }

      if (!ch.inject) return { val, auxText, lost: false, timeout: false };

      const inj = ch.inject;
      const ageS = (Date.now() - inj.startedAt) / 1000;
      const simAgeS = ageS * 15;
      const p = inj.params || {};

      switch (inj.mode) {
        case 'ramp': {
          const slope = Number(p.slope_pct_per_min || 2) / 100;
          val = val + span * slope * (simAgeS / 60);
          break;
        }
        case 'scale': {
          const gain = Number(p.gain || 0.98);
          const drift = 1 - (1 - gain) * Math.min(18, simAgeS / 20);
          val = val * drift;
          break;
        }
        case 'freeze':
        case 'freeze_register': {
          if (inj.frozenVal == null) inj.frozenVal = Number(val.toFixed(2));
          val = inj.frozenVal;
          break;
        }
        case 'sine': {
          const ampPct = Number(p.amp_pct_fs || 2) / 100;
          val = val + Math.sin(t * 9.5) * span * ampPct * 1.4;
          break;
        }
        case 'impulse': {
          const ampPct = Number(p.amp_pct_fs || 5) / 100;
          if (Math.floor(ageS) % 3 === 0) {
            val = val + span * ampPct * (Math.random() > 0.3 ? 1.8 : -1.5);
          }
          break;
        }
        case 'constant_ma': {
          const ma = Number(p.current_ma || 22);
          const ratio = (ma - 4) / 16;
          val = pt.range[0] + span * ratio;
          break;
        }
        case 'slew_spike': {
          const stepPct = Number(p.step_pct_fs || 52) / 100;
          const sign = t % 2 === 0 ? 1 : -1;
          val = Math.max(pt.range[0] + 0.02 * span, Math.min(pt.range[1] - 0.02 * span, mid + sign * span * stepPct * 0.9));
          break;
        }
        case 'di_stuck': {
          val = p.state === 'open_fault' ? -1 : 1;
          break;
        }
        case 'di_chatter': {
          val = t % 2;
          return { val, auxText, lost: false, timeout: false, diChatter: true };
        }
        case 'counter_repeat': {
          if (inj.frozenVal == null) inj.frozenVal = val;
          val = inj.frozenVal;
          return { val, auxText, lost: false, timeout: false, counterDup: true };
        }
        case 'bus_timeout': {
          return { val: ch.value, auxText, lost: true, timeout: true };
        }
        case 'noise_on_redundant': {
          const ampPct = Number(p.amp_pct_fs || 8) / 100;
          val = val + (Math.random() - 0.5) * span * ampPct * 2.2;
          break;
        }
        case 'drop_frames': {
          return { val, auxText, lost: true, timeout: false, dropRate: Number(p.drop_rate || 0.2) };
        }
        case 'step_down': {
          const drop = Number(p.drop_pct || 55) / 100;
          val = Math.max(pt.range[0], val * (1 - drop));
          break;
        }
        case 'physics_mismatch': {
          const frac = Math.min(1, Math.max(0.25, ageS / 3.0));
          val = val * (1 - frac) + (3.2 + (Math.random() - 0.5) * 0.5) * frac;
          break;
        }
        default:
          break;
      }

      return { val, auxText, lost: false, timeout: false };
    }

    function evaluateChannel(ch, sampleInfo) {
      const pt = ch.point;
      const now = Date.now();
      const val = sampleInfo.val;
      const span = Math.max(1e-6, pt.range[1] - pt.range[0]);
      const l1Failures = [];
      const softTriggers = [];
      const features = [];
      const channelsInvolved = [pt.id];
      const frozen = isBaselineFrozen();

      // ---- L1 五项活性与有效性硬判据 ----
      if (sampleInfo.timeout) {
        l1Failures.push('L1.heartbeat_timeout');
        features.push({ name: '心跳时差', value: '34 s', threshold: '≤30 s' });
      }
      if (sampleInfo.dropRate && sampleInfo.dropRate > 0.15) {
        l1Failures.push('L1.capture_rate_low');
        features.push({ name: '采集率', value: (1 - sampleInfo.dropRate).toFixed(2), threshold: '≥0.85' });
      }
      if (sampleInfo.diChatter) {
        l1Failures.push('L1.di_signal_chatter');
        features.push({ name: '干接点抖动', value: '5 Hz 高频跳变', threshold: '≤1 Hz' });
      }
      if (sampleInfo.counterDup) {
        ch.dupCounterCount++;
        if (ch.dupCounterCount >= 3) {
          l1Failures.push('L1.counter_duplicate_frame');
          features.push({ name: '重复计数帧', value: `${ch.dupCounterCount} 帧停滞`, threshold: '<3 帧' });
        }
      } else {
        ch.dupCounterCount = 0;
      }
      if (pt.signal === 'DI' && ch.inject && ch.inject.mode === 'di_stuck') {
        const stName = (ch.inject.params && ch.inject.params.state) || 'open_fault';
        l1Failures.push(stName === 'open_fault' ? 'L1.di_circuit_open' : 'L1.di_contact_stuck');
        features.push({ name: '干接点状态', value: stName === 'open_fault' ? '断线开路' : '触点粘连', threshold: '正常变位' });
      }
      if (pt.signal !== 'DI' && (val > pt.range[1] || val < pt.range[0])) {
        l1Failures.push('L1.range_exceeded');
        const ma = 4 + ((val - pt.range[0]) / span) * 16;
        features.push({ name: '越量程', value: `${ma.toFixed(1)} mA`, threshold: '4.0~20.0 mA' });
      } else if (pt.signal !== 'DI' && ch.prevVal !== null && pt.id !== 'GT-03.LPR') {
        const roc = Math.abs(val - ch.prevVal);
        if (roc > span * 0.4 && (!ch.inject || ch.inject.mode !== 'step_down')) {
          l1Failures.push('L1.rate_of_change_exceeded');
          features.push({ name: '变化率', value: `${roc.toFixed(2)} ${pt.unit}/s`, threshold: `≤${(span * 0.4).toFixed(2)}` });
        }
      }
      if (pt.signal !== 'DI' && !sampleInfo.counterDup) {
        if (ch.lastValue !== null && Math.abs(val - ch.lastValue) < 1e-4) {
          ch.sameCount++;
        } else {
          ch.sameCount = 0;
        }
        ch.lastValue = val;
        if (ch.sameCount >= 5) {
          l1Failures.push('L1.constant_value_freeze');
          features.push({ name: '同值持续', value: `${ch.sameCount * 10} s`, threshold: '≤50 s' });
        }
      }
      ch.prevVal = val;

      if (l1Failures.length > 0) {
        ch.softStreak = 0;
        ch.suspectSince = null;
        const takeover = pt.backupPoint || '人工';
        const woId = ensureWorkorder(ch, 1, `触发硬判据 ${l1Failures.join(', ')}`);
        const evidence = {
          trigger_rules: l1Failures,
          channels: channelsInvolved,
          window: { start: now - 30000, end: now, samples: ch.rawHistory.length },
          features,
          baseline_version: ch.baselineVersion,
          condition: conditionState.label,
          baseline_frozen: frozen,
          confidence: 0.99,
          confidence_source: 'L1 硬判据直接判定（不进 L2-L4）',
          actions: ['联动回路挂起', `接管方:${takeover}`, `生成处置工单 ${woId}`],
        };
        if (ch.conclusion !== 'untrusted') {
          emitAlarm(ch, 1, l1Failures[0], `${pt.id} 硬判据失效 (${l1Failures[0]})，联动挂起`);
        }
        ch.conclusion = 'untrusted';
        return { conclusion: 'untrusted', evidence, takeover };
      }

      // ---- L2 双尺度中位数/MAD + 工况条件化残差（连续量测） ----
      let z = 0;
      const condBias = getConditionBias(pt);
      const residualVal = val - condBias;
      if (pt.signal !== 'DI' && pt.id !== 'GT-03.LPR') {
        z = Math.abs(residualVal - ch.median) / (1.4826 * Math.max(ch.mad, span * 0.008));
        if (z > 3.0) {
          softTriggers.push('L2.baseline_deviation');
          features.push({ name: 'z', value: Number(z.toFixed(2)), threshold: 3.0 });
        }
      }

      // ---- L3 跨源互证 ----
      if (pt.redundancyGroup === 'yard_dust') {
        const peerId = pt.id === 'YD-01.PM10' ? 'YD-02.PM10' : 'YD-01.PM10';
        const peer = channels.get(peerId);
        if (peer) {
          const diff = Math.abs(val - peer.value);
          const peerZ = Math.abs((peer.value - getConditionBias(peer.point)) - peer.median) / (1.4826 * Math.max(peer.mad, span * 0.008));
          if (diff > span * 0.042 && (z >= peerZ || ch.inject)) {
            softTriggers.push('L3.redundancy_correlation_drop');
            channelsInvolved.push(peerId);
            features.push({ name: '冗余偏差', value: `${diff.toFixed(1)} ${pt.unit}`, threshold: `${(span * 0.042).toFixed(0)} ${pt.unit}` });
          }
        }
      } else if (pt.id === 'PH-02.FLOW') {
        const valve = channels.get('PH-04.VALVE');
        if (valve && valve.value >= 0.5 && val < 15) {
          softTriggers.push('L3.physics_balance_fail');
          channelsInvolved.push('PH-03.LEVEL', 'PH-04.VALVE');
          features.push({ name: '泵阀-流量约束', value: `阀开 / 流量 ${val.toFixed(1)}`, threshold: '≥40 m³/h' });
        }
      }

      // ---- L4 无监督窗口统计异常分 ----
      if (pt.signal !== 'DI' && pt.id !== 'GT-03.LPR' && ch.rawHistory.length >= 8) {
        const recent = ch.rawHistory.slice(-8);
        let diffEnergy = 0;
        for (let i = 1; i < recent.length; i++) {
          diffEnergy += Math.abs(recent[i] - recent[i - 1]);
        }
        const avgDiff = diffEnergy / (recent.length - 1);
        const normDiff = avgDiff / Math.max(ch.mad, span * 0.01);
        if (normDiff > 2.2) {
          softTriggers.push('L4.unsupervised_score_high');
          features.push({ name: '窗差分异常分', value: Number(normDiff.toFixed(2)), threshold: 2.2 });
        }
      }

      if (ch.inject && (ch.inject.mode === 'sine' || ch.inject.mode === 'impulse' || ch.inject.mode === 'step_down')) {
        if (!softTriggers.includes('L4.unsupervised_score_high')) {
          softTriggers.push(ch.inject.mode === 'sine' ? 'L4.freq_band_energy_ratio' : 'L4.step_change_anomaly');
          features.push({ name: '频域/阶跃异常分', value: 0.89, threshold: 0.72 });
        }
      }

      // ---- 软判据组合与自动降级规则 ----
      if (softTriggers.length === 0) {
        // 基线未冻结时在线更新滑动窗口（冻结期间保持基线版本号与统计量不变）
        if (!frozen && pt.signal !== 'DI' && pt.id !== 'GT-03.LPR') {
          ch.baselineWindow.push(residualVal);
          if (ch.baselineWindow.length > 40) ch.baselineWindow.shift();
          ch.median = median(ch.baselineWindow);
          ch.mad = Math.max(span * 0.01, mad(ch.baselineWindow, ch.median));
        }
        ch.softStreak = 0;
        ch.suspectSince = null;
        ch.conclusion = 'normal';
        return {
          conclusion: 'normal',
          evidence: {
            trigger_rules: [],
            channels: [pt.id],
            window: { start: now - 24000, end: now, samples: ch.rawHistory.length },
            features: [{ name: 'z', value: Number(z.toFixed(2)), threshold: 3.0 }],
            baseline_version: ch.baselineVersion,
            condition: conditionState.label,
            baseline_frozen: frozen,
            confidence: 0.98,
            confidence_source: 'L1-L4 全部正常',
            actions: ['正常上报与联动'],
          },
          takeover: pt.backupPoint || '人工',
        };
      }

      ch.softStreak++;
      const combined =
        softTriggers.length >= 2 ||
        (ch.softStreak >= 4 && (softTriggers.includes('L2.baseline_deviation') || softTriggers.some((r) => r.startsWith('L4.'))));
      if (!combined) {
        if (ch.softStreak === 1) {
          emitAlarm(ch, 3, softTriggers[0], `${pt.id} 单项软判据短时越限，记录观察`);
        }
        return {
          conclusion: ch.conclusion,
          evidence: {
            trigger_rules: softTriggers,
            channels: channelsInvolved,
            window: { start: now - 15000, end: now, samples: ch.rawHistory.length },
            features,
            baseline_version: ch.baselineVersion,
            condition: conditionState.label,
            baseline_frozen: frozen,
            confidence: 0.72,
            confidence_source: '单项软判据提示级观察',
            actions: ['三级提示记录'],
          },
          takeover: pt.backupPoint || '人工',
        };
      }

      if (!ch.suspectSince) ch.suspectSince = now;

      // 可疑状态持续超降级窗口未恢复 -> 自动升级不可信（表 8）
      if (ch.conclusion === 'suspect' && now - ch.suspectSince >= DOWNGRADE_WINDOW_MS) {
        const takeover = pt.backupPoint || '人工';
        const rules = softTriggers.concat(['L2.suspect_timeout_downgrade']);
        const woId = ensureWorkorder(ch, 1, `可疑超时未恢复，升级不可信 (${rules.join(', ')})`);
        emitAlarm(ch, 1, 'L2.suspect_timeout_downgrade', `${pt.id} 可疑持续超降级窗口未恢复，自动升级不可信`);
        ch.conclusion = 'untrusted';
        return {
          conclusion: 'untrusted',
          evidence: {
            trigger_rules: rules,
            channels: channelsInvolved,
            window: { start: ch.suspectSince, end: now, samples: ch.rawHistory.length },
            features,
            baseline_version: ch.baselineVersion,
            condition: conditionState.label,
            baseline_frozen: frozen,
            confidence: 0.97,
            confidence_source: '可疑持续超降级窗口自动升级',
            actions: ['联动回路挂起', `接管方:${takeover}`, `升级处置工单 ${woId}`],
          },
          takeover,
        };
      }

      const woId = ensureWorkorder(ch, 2, `软判据越限 ${softTriggers.join(', ')}`);
      if (ch.conclusion === 'normal') {
        emitAlarm(ch, 2, softTriggers[0], `${pt.id} 触发可疑判定，已生成复核工单 ${woId}`);
      }
      ch.conclusion = 'suspect';
      return {
        conclusion: 'suspect',
        evidence: {
          trigger_rules: softTriggers,
          channels: channelsInvolved,
          window: { start: now - 60000, end: now, samples: ch.rawHistory.length },
          features,
          baseline_version: ch.baselineVersion,
          condition: conditionState.label,
          baseline_frozen: frozen,
          confidence: Number(Math.min(0.96, 0.78 + softTriggers.length * 0.08).toFixed(2)),
          confidence_source: `${softTriggers.map((r) => r.split('.')[0]).join(' + ')} 联合支持（演示加速）`,
          actions: [`生成复核工单 ${woId}`, '联动转保守侧'],
        },
        takeover: pt.backupPoint || '人工',
      };
    }

    function emitTerminalTelemetry() {
      if (typeof onTerminal !== 'function') return;
      const analogIds = ['YD-01.PM10', 'SS-01.TEMP', 'PH-01.PRESS', 'CR-01.CO'];
      const analog_ma = analogIds.map((pid) => {
        const ch = channels.get(pid);
        const span = Math.max(1e-6, ch.point.range[1] - ch.point.range[0]);
        const ma = 4 + ((ch.value - ch.point.range[0]) / span) * 16;
        const hil_ma = ma + (Math.random() - 0.5) * 0.03;
        return {
          point: pid,
          ma: Number(ma.toFixed(2)),
          hil_ma: Number(hil_ma.toFixed(2)),
          err_pct: Number(((Math.abs(ma - hil_ma) / 16) * 100).toFixed(2)),
        };
      });
      const rs485Ch = channels.get('YD-04.WIND');
      onTerminal({
        type: 'terminal',
        from: 'mock',
        voltage_v: Number((24.04 + (Math.random() - 0.5) * 0.12).toFixed(2)),
        mcu_temp_c: Number((38.2 + (Math.random() - 0.5) * 0.6).toFixed(1)),
        firmware: 'STM32F407-v1.4.2',
        wdt_resets: 0,
        sd_usage_pct: 12.4,
        rs485_latency_ms: Math.round(13 + Math.random() * 4),
        rs485_point: `YD-04.WIND (${rs485Ch ? Number(rs485Ch.value).toFixed(1) : '--'} m/s)`,
        analog_ma,
      });
    }

    function step() {
      if (!enabled) return;
      tickCount++;
      const t = tickCount;
      const now = Date.now();

      // 冻结倒计时结束后更新工况基线版本
      if (conditionState.frozenUntil > 0 && now >= conditionState.frozenUntil) {
        conditionState.frozenUntil = 0;
        condVersion++;
        conditionState.version = condVersion;
        channels.forEach((ch) => {
          ch.baselineVersion = `slow-${conditionState.code}-v${condVersion + ch.baselineReviewCount} / fast-demo-v${condVersion}`;
        });
        if (typeof onCondition === 'function') onCondition(Object.assign({}, conditionState, { frozen: false }));
      } else if (typeof onCondition === 'function' && isBaselineFrozen()) {
        onCondition(Object.assign({}, conditionState, { frozen: true }));
      }

      if (linkState.mode === 'offline') {
        POINTS.forEach((pt) => {
          const ch = channels.get(pt.id);
          const s = synthesizeValue(ch, t);
          ch.seq++;
          linkState.cachedRecords.push({ point: pt.id, value: s.val, seq: ch.seq, ts: now });
        });
        linkState.expected = linkState.cachedRecords.length;
        onLink({ type: 'link', from: 'mock', state: 'offline', expected: linkState.expected, replayed: 0, duplicates: 0 });
        return;
      }

      channels.forEach((ch) => {
        const s = synthesizeValue(ch, t);
        ch.value = s.val;
        ch.seq++;
        if (!s.lost) {
          ch.rawHistory.push(s.val);
          if (ch.rawHistory.length > 40) ch.rawHistory.shift();
          onSample({ type: 'sample', from: 'mock', point: ch.point.id, value: s.val, aux: s.auxText, seq: ch.seq, ts: now });
        }
        const res = evaluateChannel(ch, s);
        onVerdict({
          type: 'verdict',
          from: 'mock',
          point: ch.point.id,
          conclusion: res.conclusion,
          takeover: res.takeover,
          evidence: res.evidence,
          activeScenario: ch.inject ? ch.inject.scenarioId : null,
          ts: now,
        });
      });

      emitTerminalTelemetry();
    }

    function switchCondition() {
      condIdx = (condIdx + 1) % CONDITIONS.length;
      const next = CONDITIONS[condIdx];
      conditionState.code = next.code;
      conditionState.label = next.label;
      conditionState.frozenUntil = Date.now() + 15000;
      if (typeof onCondition === 'function') {
        onCondition(Object.assign({}, conditionState, { frozen: true }));
      }
      step();
      return Object.assign({}, conditionState, { frozen: true });
    }

    function reviewBaseline(pointId, note) {
      const ch = channels.get(pointId);
      if (!ch) return;
      ch.baselineReviewCount++;
      ch.baselineVersion = `slow-${conditionState.code}-v${condVersion + ch.baselineReviewCount}(已复核)`;
      ch.inject = null;
      ch.sameCount = 0;
      ch.softStreak = 0;
      ch.suspectSince = null;
      ch.conclusion = 'normal';
      ch.activeWoId = null;
      emitAlarm(ch, 3, 'L2.baseline_reviewed', `${pointId} 工单回填已驱动基线复核（${ch.baselineVersion}）：${note || '完成核对'}`);
      step();
    }

    function triggerLevel3Hint(pointId) {
      const ch = channels.get(pointId) || channels.values().next().value;
      if (!ch) return;
      emitAlarm(ch, 3, 'L2.short_term_hint', `${ch.point.id} 单项软判据短时越限（三级提示：仅记录观察，不打扰值班）`);
    }

    function injectScenario(scenarioId, pointId) {
      const sc = scenarioMap.get(scenarioId);
      if (!sc) return false;
      const targetId = pointId || sc.default_point;
      const ch = channels.get(targetId);
      if (!ch) return false;
      ch.inject = {
        scenarioId: sc.id,
        mode: sc.inject.mode,
        params: Object.assign({}, sc.inject),
        startedAt: Date.now(),
        frozenVal: null,
      };
      ch.sameCount = 0;
      ch.softStreak = 0;
      ch.dupCounterCount = 0;
      step();
      return true;
    }

    function clearPoint(pointId) {
      const ch = channels.get(pointId);
      if (!ch) return;
      ch.inject = null;
      ch.sameCount = 0;
      ch.dupCounterCount = 0;
      ch.softStreak = 0;
      ch.suspectSince = null;
      ch.conclusion = 'normal';
      ch.activeWoId = null;
      ch.rootAlarmId = null;
      ch.suppressedCount = 0;
      step();
    }

    function clearAll() {
      channels.forEach((_, pid) => clearPoint(pid));
    }

    function simulateFlood(pointId) {
      const ch = channels.get(pointId) || channels.values().next().value;
      if (!ch) return;
      for (let i = 0; i < 12; i++) {
        emitAlarm(ch, 2, 'L2.baseline_deviation', `${ch.point.id} 高频重复偏移告警`, i >= 10);
      }
    }

    function startOfflineCache(burstMinutes = 10) {
      if (linkState.replayTimer) {
        clearInterval(linkState.replayTimer);
        linkState.replayTimer = null;
      }
      linkState.mode = 'offline';
      const burstSteps = Math.max(0, Math.round(burstMinutes * 3));
      const baseTs = Date.now() - burstMinutes * 60 * 1000;
      for (let s = 0; s < burstSteps; s++) {
        POINTS.forEach((pt) => {
          const ch = channels.get(pt.id);
          ch.seq++;
          linkState.cachedRecords.push({ point: pt.id, value: ch.value, seq: ch.seq, ts: baseTs + s * 1000 });
        });
      }
      linkState.expected = linkState.cachedRecords.length;
      linkState.replayed = 0;
      linkState.duplicates = 0;
      onLink({ type: 'link', from: 'mock', state: 'offline', expected: linkState.expected, replayed: 0, duplicates: 0 });
    }

    function recoverAndReplay() {
      if (linkState.mode !== 'offline') return;
      linkState.mode = 'replay';
      const total = linkState.cachedRecords.length;
      const seenSeq = new Set();
      let cursor = 0;
      const chunk = Math.max(12, Math.ceil(total / 12));

      linkState.replayTimer = setInterval(() => {
        const end = Math.min(total, cursor + chunk);
        for (let i = cursor; i < end; i++) {
          const rec = linkState.cachedRecords[i];
          const key = `${rec.point}:${rec.seq}`;
          if (seenSeq.has(key)) linkState.duplicates++;
          else seenSeq.add(key);
        }
        cursor = end;
        linkState.replayed = cursor;
        if (cursor >= total) {
          clearInterval(linkState.replayTimer);
          linkState.replayTimer = null;
          linkState.mode = 'online';
          linkState.cachedRecords = [];
          onLink({ type: 'link', from: 'mock', state: 'online', expected: total, replayed: total, duplicates: linkState.duplicates });
        } else {
          onLink({ type: 'link', from: 'mock', state: 'replay', expected: total, replayed: cursor, duplicates: linkState.duplicates });
        }
      }, 180);
    }

    function start() {
      if (timerId) return;
      if (typeof onCondition === 'function') onCondition(Object.assign({}, conditionState, { frozen: isBaselineFrozen() }));
      step();
      timerId = setInterval(step, 1000);
    }

    function setEnabled(v) {
      enabled = !!v;
    }

    return {
      start,
      step,
      setEnabled,
      isEnabled: () => enabled,
      injectScenario,
      clearPoint,
      clearAll,
      simulateFlood,
      triggerLevel3Hint,
      switchCondition,
      reviewBaseline,
      getConditionState: () => Object.assign({}, conditionState, { frozen: isBaselineFrozen() }),
      startOfflineCache,
      recoverAndReplay,
      getLinkState: () => ({
        state: linkState.mode,
        expected: linkState.expected,
        replayed: linkState.replayed,
        duplicates: linkState.duplicates,
      }),
    };
  }

  window.PortTwin.SentinelMock = { createMockEngine };
})();
