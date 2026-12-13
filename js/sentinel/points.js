/**
 * 电子哨兵测点表、五区域机位定义与共享故障用例加载器
 * 注意：禁止在模块顶层直接访问 window.THREE。
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  const ZONES = [
    {
      id: 'yard',
      name: '堆场区',
      badgePos: [-45, 22, 102],
      camera: { label: '堆场区', pos: [-130, 82, 218], target: [25, 10, 96], fov: 44 },
    },
    {
      id: 'substation',
      name: '变电所',
      badgePos: [0, 18, 201],
      camera: { label: '变电所', pos: [-34, 30, 246], target: [0, 10, 200], fov: 40 },
    },
    {
      id: 'pumphouse',
      name: '泵房区',
      badgePos: [284, 19, 188],
      camera: { label: '泵房区', pos: [242, 34, 242], target: [284, 11, 188], fov: 40 },
    },
    {
      id: 'corridor',
      name: '廊道区',
      badgePos: [284, 18, 86],
      camera: { label: '廊道区', pos: [232, 36, 134], target: [284, 12, 86], fov: 42 },
    },
    {
      id: 'gate',
      name: '闸口区',
      badgePos: [45, 17, 204],
      camera: { label: '闸口区', pos: [8, 30, 250], target: [45, 11, 202], fov: 40 },
    },
  ];

  // 20 个测点（覆盖方案表 10 五大区域与表 13 传感器点表，pos.y 为相对于 DECK_Y 的高程偏移）
  const POINTS = [
    // 1. 堆场 (yard)
    {
      id: 'YD-01.PM10',
      name: '堆场西扬尘浓度',
      zone: 'yard',
      sensorType: '激光散射粉尘仪',
      signal: 'RS485',
      unit: 'µg/m³',
      range: [0, 1000],
      normal: [58, 128],
      pos: [-147.5, 4.5, 58],
      redundancyGroup: 'yard_dust',
      backupPoint: 'YD-02.PM10',
      isLiveTarget: true,
      installNote: '立杆顶部，进气口朝下45°，RS485光电隔离',
    },
    {
      id: 'YD-02.PM10',
      name: '堆场东扬尘浓度',
      zone: 'yard',
      sensorType: '激光散射粉尘仪',
      signal: '4-20mA',
      unit: 'µg/m³',
      range: [0, 1000],
      normal: [56, 125],
      pos: [52.5, 4.5, 58],
      redundancyGroup: 'yard_dust',
      backupPoint: 'YD-01.PM10',
      installNote: '与YD-01间距200m满足冗余比对条件',
    },
    {
      id: 'YD-03.NOISE',
      name: '堆场环境噪声',
      zone: 'yard',
      sensorType: '声级计变送器',
      signal: '4-20mA',
      unit: 'dB',
      range: [30, 120],
      normal: [58, 76],
      pos: [-47.5, 4.2, 105.5],
      redundancyGroup: null,
      backupPoint: '人工',
      installNote: '立杆2.8m，远离场桥鸣笛直吹区',
    },
    {
      id: 'YD-04.WIND',
      name: '堆场气象风速风向',
      zone: 'yard',
      sensorType: '超声波风速风向仪',
      signal: 'RS485',
      unit: 'm/s',
      hasWindDir: true,
      range: [0, 30],
      normal: [2.2, 6.8],
      pos: [-147.2, 6.2, 138],
      redundancyGroup: null,
      backupPoint: '人工',
      installNote: '立杆顶端6m，高于遮挡物1.5m，485光电隔离',
    },
    {
      id: 'YD-05.VSPD',
      name: '堆场通道视频测速',
      zone: 'yard',
      sensorType: '智能测速球机',
      signal: 'RS485',
      unit: 'km/h',
      range: [0, 60],
      normal: [12, 26],
      pos: [52.5, 5.5, 138],
      redundancyGroup: null,
      backupPoint: '人工',
      installNote: '俯角22°覆盖横道集卡车流',
    },

    // 2. 变电所 (substation, 中心 X=0, Z=201)
    {
      id: 'SS-01.TEMP',
      name: '1#主变绕组温度',
      zone: 'substation',
      sensorType: '铂电阻温度变送器',
      signal: '4-20mA',
      unit: '℃',
      range: [-20, 80],
      normal: [42, 58],
      pos: [-8.5, 4.6, 199],
      redundancyGroup: 'ss_thermal',
      backupPoint: 'SS-04.ELEC',
      isLiveTarget: true,
      installNote: '柜内上侧探头插入≥50mm，屏蔽层单端接地，两点比对合格',
    },
    {
      id: 'SS-02.HUM',
      name: '开关柜内湿度',
      zone: 'substation',
      sensorType: '温湿度变送器',
      signal: '4-20mA',
      unit: '%RH',
      range: [0, 100],
      normal: [38, 56],
      pos: [12.8, 4.2, 199],
      redundancyGroup: null,
      backupPoint: '人工',
      installNote: '配电室母线柜中部，防凝露监测',
    },
    {
      id: 'SS-03.PD',
      name: '开关柜局放开关量',
      zone: 'substation',
      sensorType: '局放告警干接点',
      signal: 'DI',
      unit: '状态',
      range: [0, 1],
      normal: [0, 0],
      pos: [12.8, 4.2, 203.5],
      redundancyGroup: null,
      backupPoint: '人工',
      isLiveTarget: true,
      installNote: '光耦隔离干接点，常态断开(0)',
    },
    {
      id: 'SS-04.ELEC',
      name: '互感器485电表',
      zone: 'substation',
      sensorType: '多功能电力仪表',
      signal: 'RS485',
      unit: 'A',
      range: [0, 600],
      normal: [185, 290],
      pos: [-2.5, 4.6, 205],
      redundancyGroup: 'ss_thermal',
      backupPoint: 'SS-01.TEMP',
      installNote: 'Modbus RTU从站地址04，波特率9600',
    },

    // 3. 泵房 (pumphouse, 中心 X=284, Z=188)
    {
      id: 'PH-01.PRESS',
      name: '供水主管压力',
      zone: 'pumphouse',
      sensorType: '压力变送器',
      signal: '4-20mA',
      unit: 'MPa',
      range: [0, 1.6],
      normal: [0.58, 0.84],
      pos: [274, 2.4, 195.2],
      redundancyGroup: 'pump_hydraulics',
      backupPoint: 'PH-02.FLOW',
      installNote: '取压口垂直安装加缓冲弯管，两线制4-20mA',
    },
    {
      id: 'PH-02.FLOW',
      name: '供水管道流量',
      zone: 'pumphouse',
      sensorType: '电磁流量计',
      signal: '4-20mA',
      unit: 'm³/h',
      range: [0, 200],
      normal: [78, 118],
      pos: [281, 2.4, 195.2],
      redundancyGroup: 'pump_hydraulics',
      backupPoint: 'PH-03.LEVEL',
      installNote: '满管水平直管段，与液位/泵阀建立物料约束',
    },
    {
      id: 'PH-03.LEVEL',
      name: '蓄水罐液位',
      zone: 'pumphouse',
      sensorType: '雷达液位计',
      signal: '4-20mA',
      unit: 'm',
      range: [0, 6.0],
      normal: [3.2, 4.8],
      pos: [295, 9.2, 188],
      redundancyGroup: 'pump_hydraulics',
      backupPoint: '人工',
      installNote: '罐顶垂直法兰安装，避开进水落流区',
    },
    {
      id: 'PH-04.VALVE',
      name: '泵阀运行开关量',
      zone: 'pumphouse',
      sensorType: '阀门限位干接点',
      signal: 'DI',
      unit: '状态',
      range: [0, 1],
      normal: [1, 1],
      pos: [286, 2.4, 192.2],
      redundancyGroup: 'pump_hydraulics',
      backupPoint: '人工',
      installNote: '运行态闭合(1)，与流量构成机理互证',
    },

    // 4. 廊道 (corridor, 中心 X=284, Z=86)
    {
      id: 'CR-01.CO',
      name: '廊道一氧化碳',
      zone: 'corridor',
      sensorType: '电化学CO变送器',
      signal: '4-20mA',
      unit: 'ppm',
      range: [0, 500],
      normal: [4, 24],
      pos: [270, 8.0, 86],
      redundancyGroup: 'corridor_gas',
      backupPoint: 'CR-02.GAS',
      installNote: '距廊道顶0.3m，避开送风口死区',
    },
    {
      id: 'CR-02.GAS',
      name: '廊道可燃气体',
      zone: 'corridor',
      sensorType: '催化燃烧气体探头',
      signal: '4-20mA',
      unit: '%LEL',
      range: [0, 100],
      normal: [1.5, 6.5],
      pos: [284, 8.0, 86],
      redundancyGroup: 'corridor_gas',
      backupPoint: 'CR-01.CO',
      installNote: '隔爆接线盒，屏蔽层控制柜端单点接地',
    },
    {
      id: 'CR-03.DOOR',
      name: '廊道安全门磁',
      zone: 'corridor',
      sensorType: '防爆门磁开关',
      signal: 'DI',
      unit: '状态',
      range: [0, 1],
      normal: [1, 1],
      pos: [258, 4.2, 88.5],
      redundancyGroup: null,
      backupPoint: '人工',
      installNote: '检修门闭合为1，断线故障可秒级检出',
    },
    {
      id: 'CR-04.LIGHT',
      name: '廊道照明状态',
      zone: 'corridor',
      sensorType: '照明电流辅助接点',
      signal: 'DI',
      unit: '状态',
      range: [0, 1],
      normal: [1, 1],
      pos: [298, 8.0, 86],
      redundancyGroup: null,
      backupPoint: '人工',
      installNote: '接触器辅助触点回采，去抖计数',
    },

    // 5. 闸口 (gate, 中心 X=45, Z=204)
    {
      id: 'GT-01.WEIGHT',
      name: '汽车衡磅秤称重',
      zone: 'gate',
      sensorType: '数字称重传感器',
      signal: 'RS485',
      unit: 't',
      range: [0, 50],
      normal: [14, 38],
      pos: [40.5, 1.8, 195],
      redundancyGroup: 'gate_traffic',
      backupPoint: 'GT-03.LPR',
      installNote: '秤台下安装，防剪切偏载，485数字量输出',
    },
    {
      id: 'GT-02.BARRIER',
      name: '道闸栏杆限位',
      zone: 'gate',
      sensorType: '霍尔限位干接点',
      signal: 'DI',
      unit: '状态',
      range: [0, 1],
      normal: [0, 1],
      pos: [49.5, 2.8, 201],
      redundancyGroup: 'gate_traffic',
      backupPoint: '人工',
      installNote: '栏杆起落限位开关量，具备防抖滤波',
    },
    {
      id: 'GT-03.LPR',
      name: '车牌识别计数',
      zone: 'gate',
      sensorType: '高清车牌识别仪',
      signal: 'RS485',
      unit: '辆',
      range: [0, 9999],
      normal: [120, 480],
      pos: [45, 7.6, 198.5],
      redundancyGroup: 'gate_traffic',
      backupPoint: 'GT-01.WEIGHT',
      installNote: '卡口龙门架横梁下挂，触发过车累计计数',
    },
  ];

  // 与 scenarios/index.json 保持一致，防止脱离 HTTP 服务直开时加载失败
  const FALLBACK_SCENARIOS = [
    { id: 'TC-01', name: '零点漂移', fault_type: 'zero_drift', signal_kind: '4-20mA', default_point: 'YD-01.PM10', inject: { mode: 'ramp', slope_pct_per_min: 2, duration_s: 300 }, expected_conclusion: 'suspect', expected_detect_s: 180, rules: ['L2.baseline_deviation', 'L3.redundancy_correlation_drop'], description: '模拟量输出叠加 +2%/min 斜坡，持续 5 min' },
    { id: 'TC-02', name: '量程漂移', fault_type: 'span_drift', signal_kind: '4-20mA', default_point: 'SS-01.TEMP', inject: { mode: 'scale', gain: 0.98, duration_s: 600 }, expected_conclusion: 'suspect', expected_detect_s: 300, rules: ['L2.baseline_deviation', 'L4.unsupervised_score_high'], description: '模拟量输出按 0.98 比例压缩，持续 10 min' },
    { id: 'TC-03', name: '数据冻结(模拟量)', fault_type: 'freeze_analog', signal_kind: '4-20mA', default_point: 'PH-01.PRESS', inject: { mode: 'freeze', duration_s: 600 }, expected_conclusion: 'untrusted', expected_detect_s: 60, rules: ['L1.constant_value_freeze'], description: '模拟量输出保持常量，持续 10 min' },
    { id: 'TC-04', name: '数据冻结(485)', fault_type: 'freeze_rs485', signal_kind: 'RS485', default_point: 'YD-04.WIND', inject: { mode: 'freeze_register', duration_s: 600 }, expected_conclusion: 'untrusted', expected_detect_s: 60, rules: ['L1.constant_value_freeze'], description: '485 从站寄存器返回固定值，响应正常' },
    { id: 'TC-05', name: '工频干扰', fault_type: 'power_line_hum', signal_kind: '4-20mA', default_point: 'CR-01.CO', inject: { mode: 'sine', freq_hz: 50, amp_pct_fs: 2, duration_s: 240 }, expected_conclusion: 'suspect', expected_detect_s: 120, rules: ['L4.freq_band_energy_ratio', 'L2.fast_baseline_jitter'], description: '模拟量输出叠加 50 Hz 干扰，幅值 2% FS' },
    { id: 'TC-06', name: '宽带噪声脉冲', fault_type: 'impulse_noise', signal_kind: '4-20mA', default_point: 'YD-01.PM10', inject: { mode: 'impulse', amp_pct_fs: 5, interval_s: 30, duration_s: 240 }, expected_conclusion: 'suspect', expected_detect_s: 120, rules: ['L4.unsupervised_score_high', 'L3.consistency_vote_fail'], description: '模拟量输出随机脉冲，幅值 5% FS，间隔 30 s' },
    { id: 'TC-07', name: '越量程', fault_type: 'over_range', signal_kind: '4-20mA', default_point: 'PH-02.FLOW', inject: { mode: 'constant_ma', current_ma: 22, range_ma: 20 }, expected_conclusion: 'untrusted', expected_detect_s: 5, rules: ['L1.range_exceeded'], description: '模拟量输出设定 22 mA（量程 20 mA）' },
    { id: 'TC-08', name: '变位器断线', fault_type: 'di_open', signal_kind: 'DI', default_point: 'CR-03.DOOR', inject: { mode: 'di_stuck', state: 'open_fault' }, expected_conclusion: 'untrusted', expected_detect_s: 10, rules: ['L1.di_circuit_open'], description: '干接点通道断开' },
    { id: 'TC-09', name: '变位器粘连', fault_type: 'di_stuck_closed', signal_kind: 'DI', default_point: 'SS-03.PD', inject: { mode: 'di_stuck', state: 'closed_stuck' }, expected_conclusion: 'untrusted', expected_detect_s: 10, rules: ['L1.di_contact_stuck'], description: '干接点通道常闭' },
    { id: 'TC-10', name: '通信中断', fault_type: 'comm_loss', signal_kind: 'RS485', default_point: 'SS-04.ELEC', inject: { mode: 'bus_timeout' }, expected_conclusion: 'untrusted', expected_detect_s: 30, rules: ['L1.heartbeat_timeout'], description: '485 总线停止响应' },
    { id: 'TC-11', name: '单路串扰', fault_type: 'single_channel_crosstalk', signal_kind: '4-20mA', default_point: 'YD-01.PM10', inject: { mode: 'noise_on_redundant', amp_pct_fs: 8, duration_s: 240 }, expected_conclusion: 'suspect', expected_detect_s: 120, rules: ['L3.redundancy_correlation_drop', 'L4.unsupervised_score_high'], description: '一路叠加噪声，冗余另一路正常' },
    { id: 'TC-12', name: '丢包', fault_type: 'packet_loss', signal_kind: 'RS485', default_point: 'GT-01.WEIGHT', inject: { mode: 'drop_frames', drop_rate: 0.2 }, expected_conclusion: 'untrusted', expected_detect_s: 60, rules: ['L1.capture_rate_low'], description: '485 轮询丢帧率提升至 20%' },
    { id: 'TC-13', name: '雾炮喷淋阶跃干扰', fault_type: 'mist_cannon_step', signal_kind: '4-20mA', default_point: 'YD-01.PM10', inject: { mode: 'step_down', drop_pct: 55, duration_s: 180 }, expected_conclusion: 'suspect', expected_detect_s: 90, rules: ['L3.redundancy_correlation_drop', 'L4.step_change_anomaly'], description: '雾炮喷淋导致读数阶跃压低，冗余测点正常' },
    { id: 'TC-14', name: '液位流量机理失衡', fault_type: 'mass_balance_violation', signal_kind: '4-20mA', default_point: 'PH-02.FLOW', inject: { mode: 'physics_mismatch', flow_bias: -60, duration_s: 240 }, expected_conclusion: 'suspect', expected_detect_s: 120, rules: ['L3.physics_balance_fail', 'L2.baseline_deviation'], description: '泵阀开启液位下降但流量计失真' },
    { id: 'TC-15', name: '开关量抖动/跳变', fault_type: 'di_chatter', signal_kind: 'DI', default_point: 'CR-04.LIGHT', inject: { mode: 'di_chatter', freq_hz: 5 }, expected_conclusion: 'untrusted', expected_detect_s: 10, rules: ['L1.di_signal_chatter'], description: '廊道照明/道闸限位干接点高频抖动跳变' },
    { id: 'TC-16', name: '计数数据重复', fault_type: 'counter_duplicate', signal_kind: 'RS485', default_point: 'GT-03.LPR', inject: { mode: 'counter_repeat', repeat_frames: 6 }, expected_conclusion: 'untrusted', expected_detect_s: 60, rules: ['L1.counter_duplicate_frame'], description: '闸口车牌计数连续上报重复帧' },
    { id: 'TC-17', name: '变化率越限野值', fault_type: 'rate_of_change_spike', signal_kind: '4-20mA', default_point: 'PH-01.PRESS', inject: { mode: 'slew_spike', step_pct_fs: 52 }, expected_conclusion: 'untrusted', expected_detect_s: 5, rules: ['L1.rate_of_change_exceeded'], description: '单步斜率超过物理极限判野值' },
  ];

  function registerCameraPresets() {
    const CONFIG = window.PortTwin.CONFIG;
    if (!CONFIG || !CONFIG.CAMERAS) return;
    ZONES.forEach((z) => {
      CONFIG.CAMERAS[z.id] = z.camera;
    });
  }

  async function loadScenarios() {
    try {
      const res = await fetch('./scenarios/index.json', { cache: 'no-store' });
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list) && list.length > 0) return list;
      }
    } catch (e) {
      // 忽略本地 file:// 或离线降级
    }
    return FALLBACK_SCENARIOS.slice();
  }

  const POINT_MAP = new Map(POINTS.map((p) => [p.id, p]));
  const ZONE_MAP = new Map(ZONES.map((z) => [z.id, z]));

  window.PortTwin.SentinelPoints = {
    ZONES,
    ZONE_MAP,
    POINTS,
    POINT_MAP,
    FALLBACK_SCENARIOS,
    registerCameraPresets,
    loadScenarios,
  };
})();
