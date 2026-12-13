/**
 * 电子哨兵 · 极简卡片式监控看板、5步业务闭环、双曲线实时比对与 v2 试验报表
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  const WO_FLOW = ['new', 'dispatched', 'inspecting', 'repairing', 'closed'];
  const WO_LABEL = {
    new: '待管理员审核',
    dispatched: '已派单给工程师',
    inspecting: '机器狗核查中',
    repairing: '实锤·人工维修中',
    closed: '复测通过·已闭环',
  };
  const WO_ACTION_LABEL = {
    dispatched: '管理员确认派单',
    inspecting: '调度机器狗采样核查',
    repairing: '实锤转人工维修',
    closed: '复测通过·回填归档',
  };
  const LEVEL_LABEL = { 1: '一级·不可信', 2: '二级·可疑', 3: '三级·提示' };
  const DOG_STATE_LABEL = {
    idle: '待命',
    enroute: '赴场中',
    sampling: '采样中',
    done: '已完成',
  };
  const DOG_FULL_LABEL = {
    idle: '待命区就绪（蓝灯待机）',
    enroute: '宇树载具赴架前行进中...',
    sampling: '架前 30cm 定点采样中（青灯闪烁）',
    done: '15s 采样完成（绿灯回传）',
  };
  const STATE_ZH = {
    normal: '正常',
    suspect: '可疑',
    untrusted: '不可信',
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(ts) {
    const d = new Date(ts || Date.now());
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function createPanel({
    scenarios,
    markers,
    onInject,
    onClearPoint,
    onClearAll,
    onFocusZone,
    onFocusPoint,
    onFocusRover,
    onFlowTargetChange,
    onWorkorderAdvance,
    onFlowAction,
    onSimulateFlood,
    onTriggerHint3,
    onSwitchCondition,
    onOfflineStart,
    onOfflineRecover,
    onSimDrift,
    onSimMobile,
    onSimRepair,
    onSimRealOver,
    onCompareVerdict,
  }) {
    const { POINTS, ZONES, POINT_MAP } = window.PortTwin.SentinelPoints;

    const alarms = [];
    const workorders = new Map();
    const lastToastState = new Map();
    const compareLogs = [];
    let terminalData = null;
    let terminalIsLive = false;
    let latestAiStatus = null;
    let mobileBoxBattery = 86;
    let activeZone = 'all';
    let dataSourceMode = 'mock';
    let currentFlowStage = 1;
    let flowTargetPoint = 'SS-01.TEMP';
    const ZONE_NAME_MAP = new Map(ZONES.map((z) => [z.id, z.name]));

    const compareState = {
      targetPoint: 'SS-01.TEMP',
      fixedSeries: [],
      mobileSeries: [],
      lastFixedVal: null,
      lastMobileVal: null,
      dogState: 'idle',
      lastBranch: null, // 'sensor_fault' | 'real_incident' | 'recovered' | null
      sampleCount: 0,
      hasNotifiedFault: false,
      userClosed: false,
    };

    const dom = {
      tabBtns: document.querySelectorAll('[data-panel-tab]'),
      paneSentinel: document.getElementById('tab-sentinel'),
      panePort: document.getElementById('tab-port'),
      sourceBadge: document.getElementById('sentinel-source-badge'),
      modePill: document.getElementById('sentinel-mode-pill'),
      cntNormal: document.getElementById('cnt-normal'),
      cntSuspect: document.getElementById('cnt-suspect'),
      cntUntrusted: document.getElementById('cnt-untrusted'),
      flowBadge: document.getElementById('sentinel-flow-badge'),
      flowTargetSelect: document.getElementById('sentinel-flow-target'),
      flowSteps: document.querySelectorAll('#sentinel-flow-steps .flow-step'),
      btnFlowNext: document.getElementById('btn-flow-next'),
      btnOpenCompare: document.getElementById('btn-open-compare'),
      btnClearAll: document.getElementById('btn-sentinel-clear-all'),
      devGrid: document.querySelector('.device-grid'),
      devCardTemp: document.getElementById('dev-card-temp'),
      devValTemp: document.getElementById('dev-val-temp'),
      devSubTemp: document.getElementById('dev-sub-temp'),
      devCardDust: document.getElementById('dev-card-dust'),
      devValDust: document.getElementById('dev-val-dust'),
      devSubDust: document.getElementById('dev-sub-dust'),
      devCardDi: document.getElementById('dev-card-di'),
      devValDi: document.getElementById('dev-val-di'),
      devSubDi: document.getElementById('dev-sub-di'),
      devCardRover: document.getElementById('dev-card-rover'),
      devValRover: document.getElementById('dev-val-rover'),
      devSubRover: document.getElementById('dev-sub-rover'),
      aiLineEl: document.getElementById('sentinel-ai-line'),
      condLabel: document.getElementById('sentinel-cond-label'),
      baselineBadge: document.getElementById('sentinel-baseline-badge'),
      btnSwitchCondition: document.getElementById('btn-switch-condition'),
      zoneFilterRow: document.getElementById('sentinel-zone-filters'),
      reviewList: document.getElementById('sentinel-review-list'),
      pointSelect: document.getElementById('sentinel-point-select'),
      scenarioSelect: document.getElementById('sentinel-scenario-select'),
      scenarioDesc: document.getElementById('sentinel-scenario-desc'),
      btnInject: document.getElementById('btn-sentinel-inject'),
      btnClearPt: document.getElementById('btn-sentinel-clear-pt'),
      btnSimRealOver: document.getElementById('btn-sim-real-over'),
      alarmList: document.getElementById('sentinel-alarm-list'),
      btnHint3: document.getElementById('btn-sentinel-hint3'),
      btnFloodTest: document.getElementById('btn-sentinel-flood'),
      woList: document.getElementById('sentinel-wo-list'),
      btnExportJson: document.getElementById('btn-export-json'),
      btnExportCsv: document.getElementById('btn-export-csv'),
      linkStateText: document.getElementById('sentinel-link-state'),
      linkProgressText: document.getElementById('sentinel-link-progress'),
      btnOfflineStart: document.getElementById('btn-offline-start'),
      btnOfflineRecover: document.getElementById('btn-offline-recover'),
      btnShowAllBadges: document.getElementById('btn-sentinel-allbadges'),
      toastLayer: document.getElementById('sentinel-toast-layer'),
      btnOpenReports: document.getElementById('btn-sentinel-reports'),
      modal: document.getElementById('sentinel-report-modal'),
      modalClose: document.getElementById('btn-report-close'),
      modalBody: document.getElementById('sentinel-report-body'),
      modalTabs: document.querySelectorAll('[data-report-tab]'),
      compareModal: document.getElementById('sentinel-compare-modal'),
      compareClose: document.getElementById('btn-compare-close'),
      compareSubtitle: document.getElementById('compare-subtitle'),
      compareValFixed: document.getElementById('compare-val-fixed'),
      compareValMobile: document.getElementById('compare-val-mobile'),
      compareValDelta: document.getElementById('compare-val-delta'),
      compareBanner: document.getElementById('compare-verdict-banner'),
      compareChartWrap: document.getElementById('compare-chart-wrap'),
      compareDogStatus: document.getElementById('compare-dog-status'),
      btnCompareSample: document.getElementById('btn-compare-sim-sample'),
      btnCompareExport: document.getElementById('btn-compare-export'),
      btnSceneMenu: document.getElementById('btn-scene-menu'),
      scenePopover: document.getElementById('scene-settings-popover'),
      btnOpenDemoDock: document.getElementById('btn-open-demo-dock'),
      btnCloseDemoDock: document.getElementById('btn-close-demo-dock'),
      demoDock: document.getElementById('sentinel-demo-dock'),
      btnDemoDrift: document.getElementById('btn-demo-drift'),
      btnDemoMobile: document.getElementById('btn-demo-mobile'),
      btnDemoRepair: document.getElementById('btn-demo-repair'),
    };

    // 1. 左侧标签页切换（电子哨兵 / 港口运营）
    dom.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.panelTab;
        dom.tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.panelTab === target));
        if (dom.paneSentinel) dom.paneSentinel.classList.toggle('hidden', target !== 'sentinel');
        if (dom.panePort) dom.panePort.classList.toggle('hidden', target !== 'port');
      });
    });

    // 2. 2×2 现场实装设备卡点击飞镜头
    if (dom.devGrid) {
      dom.devGrid.addEventListener('click', (e) => {
        const card = e.target.closest('[data-dev-focus]');
        if (!card) return;
        const target = card.dataset.devFocus;
        if (target === 'ROVER') {
          if (typeof onFocusRover === 'function') onFocusRover();
        } else if (typeof onFocusPoint === 'function') {
          onFocusPoint(target);
        }
      });
    }

    function applyCardState(cardEl, subEl, prefix, state) {
      if (!cardEl) return;
      const conc = state ? state.conclusion : 'normal';
      cardEl.classList.remove('state-normal', 'state-suspect', 'state-untrusted');
      cardEl.classList.add(`state-${conc}`);
      if (subEl) subEl.textContent = `${prefix} · ${STATE_ZH[conc] || conc}`;
    }

    function refreshDeviceCards() {
      const stTemp = markers.getPointState('SS-01.TEMP');
      const stDust = markers.getPointState('YD-01.PM10');
      const stDi = markers.getPointState('SS-03.PD');

      if (stTemp && dom.devValTemp) {
        dom.devValTemp.textContent = `${Number(stTemp.value).toFixed(1)} ℃`;
        applyCardState(dom.devCardTemp, dom.devSubTemp, 'SS-01', stTemp);
      }
      if (stDust && dom.devValDust) {
        dom.devValDust.textContent = `${Math.round(Number(stDust.value))} µg/m³`;
        applyCardState(dom.devCardDust, dom.devSubDust, 'YD-01', stDust);
      }
      if (stDi && dom.devValDi) {
        dom.devValDi.textContent = Number(stDi.value) >= 0.5 ? '闭合(1)' : '断开(0)';
        applyCardState(dom.devCardDi, dom.devSubDi, 'SS-03', stDi);
      }
      if (dom.devValRover) {
        dom.devValRover.textContent = DOG_STATE_LABEL[compareState.dogState] || compareState.dogState;
      }
      if (dom.devSubRover) {
        const valTxt = compareState.lastMobileVal != null && compareState.dogState !== 'idle' ? `基准 ${compareState.lastMobileVal.toFixed(1)} ℃ · ` : '';
        dom.devSubRover.textContent = `${valTxt}基准盒 ${mobileBoxBattery}%`;
      }
    }

    // 3. 5 步业务闭环状态同步与主引导大按钮
    function getActiveWorkorderFor(pointId) {
      const list = Array.from(workorders.values())
        .filter((w) => w.point === pointId && w.status !== 'closed')
        .sort((a, b) => (b.ts || 0) - (a.ts || 0));
      return list[0] || null;
    }

    function computeFlowStage() {
      const st = markers.getPointState(flowTargetPoint);
      const conc = st ? st.conclusion : 'normal';
      const wo = getActiveWorkorderFor(flowTargetPoint);

      if (compareState.targetPoint === flowTargetPoint && compareState.lastBranch === 'recovered' && (wo || conc === 'normal')) return 5;
      if (conc === 'untrusted' || (wo && wo.status === 'repairing') || (compareState.targetPoint === flowTargetPoint && compareState.lastBranch === 'sensor_fault')) return 4;
      if (wo && (wo.status === 'dispatched' || wo.status === 'inspecting')) return 3;
      if (conc === 'suspect' || (wo && wo.status === 'new')) return 2;
      return 1;
    }

    function setFlowTarget(pointId) {
      if (!pointId || !POINT_MAP.has(pointId)) return;
      flowTargetPoint = pointId;
      if (dom.flowTargetSelect) dom.flowTargetSelect.value = pointId;
      if (compareState.targetPoint !== pointId) {
        resetCompareState(pointId);
      }
      updateFlowStepper();
      renderCompareModal();
    }

    if (dom.flowTargetSelect) {
      dom.flowTargetSelect.innerHTML = ZONES.map((z) => {
        const pts = POINTS.filter((p) => p.zone === z.id);
        return `<optgroup label="${escapeHtml(z.name)}">${pts
          .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${escapeHtml(p.id)})</option>`)
          .join('')}</optgroup>`;
      }).join('');
      dom.flowTargetSelect.value = flowTargetPoint;
      dom.flowTargetSelect.addEventListener('change', () => {
        const ptId = dom.flowTargetSelect.value;
        setFlowTarget(ptId);
        if (typeof onFlowTargetChange === 'function') onFlowTargetChange(ptId);
      });
    }

    function updateFlowStepper() {
      currentFlowStage = computeFlowStage();
      if (dom.flowBadge) dom.flowBadge.textContent = `第 ${currentFlowStage}/5 步`;
      const pt = POINT_MAP.get(flowTargetPoint) || POINTS[0];
      const zoneName = ZONE_NAME_MAP.get(pt.zone) || pt.zone;
      const shortName = pt.name.length > 6 ? pt.id.split('.')[0] : pt.name;

      dom.flowSteps.forEach((el) => {
        const s = Number(el.dataset.step);
        const dot = el.querySelector('.step-dot');
        el.classList.remove('is-done', 'is-active', 'is-warn', 'is-fault');
        if (s < currentFlowStage) {
          el.classList.add('is-done');
          if (dot) dot.textContent = '✓';
        } else if (s === currentFlowStage) {
          el.classList.add('is-active');
          if (s === 2) el.classList.add('is-warn');
          if (s === 4) el.classList.add('is-fault');
          if (dot) dot.textContent = String(s);
        } else {
          if (dot) dot.textContent = String(s);
        }
      });

      if (!dom.btnFlowNext) return;
      dom.btnFlowNext.className = 'flow-primary-btn';
      if (currentFlowStage === 1) {
        dom.btnFlowNext.disabled = true;
        dom.btnFlowNext.classList.add('is-idle');
        dom.btnFlowNext.textContent = `● 监测正常 · 持续守望 [${shortName}]`;
      } else if (currentFlowStage === 2) {
        dom.btnFlowNext.disabled = false;
        dom.btnFlowNext.classList.add('is-amber');
        dom.btnFlowNext.textContent = `① 管理员审核并派单 (${pt.id.split('.')[0]})`;
      } else if (currentFlowStage === 3) {
        dom.btnFlowNext.disabled = false;
        dom.btnFlowNext.textContent =
          compareState.dogState === 'sampling' || compareState.dogState === 'enroute'
            ? `⏳ 机器狗正赶往 [${zoneName}] 采样...`
            : `② 调度机器狗前往 [${zoneName}] 比对`;
      } else if (currentFlowStage === 4) {
        dom.btnFlowNext.disabled = true;
        dom.btnFlowNext.classList.add('is-fault-wait');
        dom.btnFlowNext.textContent = `● 实锤故障 · 等待现场校零修复 [${shortName}]`;
      } else {
        dom.btnFlowNext.disabled = false;
        dom.btnFlowNext.classList.add('is-green');
        dom.btnFlowNext.textContent = '③ 复测通过 · 归档闭环';
      }
    }

    if (dom.btnFlowNext) {
      dom.btnFlowNext.addEventListener('click', () => {
        if (dom.btnFlowNext.disabled) return;
        if (typeof onFlowAction === 'function') onFlowAction(currentFlowStage, flowTargetPoint);
      });
    }

    // 顶部 ⚙ 场景设置折叠菜单 & 右下独立彩排演示台开关
    if (dom.btnSceneMenu && dom.scenePopover) {
      const closeSceneMenu = () => {
        dom.scenePopover.classList.add('hidden');
        dom.btnSceneMenu.classList.remove('active');
      };
      dom.btnSceneMenu.addEventListener('click', (e) => {
        e.stopPropagation();
        const willShow = dom.scenePopover.classList.contains('hidden');
        dom.scenePopover.classList.toggle('hidden', !willShow);
        dom.btnSceneMenu.classList.toggle('active', willShow);
      });
      document.addEventListener('click', (e) => {
        if (!dom.scenePopover.classList.contains('hidden') && !e.target.closest('.scene-menu-wrap')) {
          closeSceneMenu();
        }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !dom.scenePopover.classList.contains('hidden')) {
          closeSceneMenu();
        }
      });
    }

    if (dom.btnOpenDemoDock && dom.demoDock) {
      dom.btnOpenDemoDock.addEventListener('click', () => {
        const willShow = dom.demoDock.classList.contains('hidden');
        dom.demoDock.classList.toggle('hidden', !willShow);
        dom.btnOpenDemoDock.classList.toggle('active', willShow);
      });
    }
    if (dom.btnCloseDemoDock && dom.demoDock) {
      dom.btnCloseDemoDock.addEventListener('click', () => {
        dom.demoDock.classList.add('hidden');
        if (dom.btnOpenDemoDock) dom.btnOpenDemoDock.classList.remove('active');
      });
    }

    if (dom.btnDemoDrift) {
      dom.btnDemoDrift.addEventListener('click', () => {
        if (typeof onSimDrift === 'function') onSimDrift(flowTargetPoint);
      });
    }
    if (dom.btnDemoMobile) {
      dom.btnDemoMobile.addEventListener('click', () => {
        if (typeof onSimMobile === 'function') onSimMobile(flowTargetPoint, true);
      });
    }
    if (dom.btnDemoRepair) {
      dom.btnDemoRepair.addEventListener('click', () => {
        if (typeof onSimRepair === 'function') onSimRepair(flowTargetPoint);
      });
    }

    // 4. 区域筛选与折叠抽屉内辅助工具
    if (dom.zoneFilterRow) {
      const chips = [{ id: 'all', name: '全部20点' }].concat(ZONES.map((z) => ({ id: z.id, name: z.name })));
      dom.zoneFilterRow.innerHTML = chips
        .map((c) => `<button type="button" class="zone-chip${c.id === 'all' ? ' active' : ''}" data-zone="${c.id}">${escapeHtml(c.name)}</button>`)
        .join('');
      dom.zoneFilterRow.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-zone]');
        if (!btn) return;
        activeZone = btn.dataset.zone;
        dom.zoneFilterRow.querySelectorAll('.zone-chip').forEach((b) => b.classList.toggle('active', b.dataset.zone === activeZone));
        markers.setZoneFilter(activeZone);
        if (activeZone !== 'all' && typeof onFocusZone === 'function') {
          onFocusZone(activeZone);
        } else if (activeZone === 'all' && typeof onFocusZone === 'function') {
          onFocusZone('overview');
        }
        renderCountsAndReview();
      });
    }

    if (dom.pointSelect) {
      dom.pointSelect.innerHTML = POINTS.map(
        (p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.id)} · ${escapeHtml(p.name)}</option>`
      ).join('');
      dom.pointSelect.value = 'SS-01.TEMP';
    }
    if (dom.scenarioSelect && Array.isArray(scenarios)) {
      dom.scenarioSelect.innerHTML = scenarios
        .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.id)} ${escapeHtml(s.name)} (${escapeHtml(s.signal_kind)})</option>`)
        .join('');
      const syncScenario = () => {
        const sc = scenarios.find((s) => s.id === dom.scenarioSelect.value);
        if (!sc) return;
        if (dom.pointSelect && sc.default_point) dom.pointSelect.value = sc.default_point;
        if (dom.scenarioDesc) {
          dom.scenarioDesc.textContent = `${sc.description || ''}（期望：${sc.expected_conclusion === 'untrusted' ? '不可信' : '可疑'} · ≤${sc.expected_detect_s}s）`;
        }
      };
      dom.scenarioSelect.addEventListener('change', syncScenario);
      syncScenario();
    }

    if (dom.btnInject) {
      dom.btnInject.addEventListener('click', () => {
        const scId = dom.scenarioSelect ? dom.scenarioSelect.value : 'TC-01';
        const ptId = dom.pointSelect ? dom.pointSelect.value : undefined;
        if (typeof onInject === 'function') onInject(scId, ptId);
      });
    }
    if (dom.btnClearPt) {
      dom.btnClearPt.addEventListener('click', () => {
        const ptId = dom.pointSelect ? dom.pointSelect.value : undefined;
        if (ptId && typeof onClearPoint === 'function') onClearPoint(ptId);
      });
    }
    if (dom.btnClearAll) {
      dom.btnClearAll.addEventListener('click', () => {
        alarms.length = 0;
        workorders.clear();
        resetCompareState(flowTargetPoint);
        renderAlarms();
        renderWorkorders();
        if (typeof onClearAll === 'function') onClearAll();
        updateFlowStepper();
        refreshDeviceCards();
      });
    }

    if (dom.btnSimRealOver) dom.btnSimRealOver.addEventListener('click', () => { if (typeof onSimRealOver === 'function') onSimRealOver(flowTargetPoint); });

    if (dom.btnShowAllBadges) {
      let showAll = false;
      dom.btnShowAllBadges.addEventListener('click', () => {
        showAll = !showAll;
        dom.btnShowAllBadges.classList.toggle('active', showAll);
        markers.setShowAllNormalBadges(showAll);
      });
    }
    if (dom.btnHint3) {
      dom.btnHint3.addEventListener('click', () => {
        const ptId = dom.pointSelect ? dom.pointSelect.value : 'YD-01.PM10';
        if (typeof onTriggerHint3 === 'function') onTriggerHint3(ptId);
      });
    }
    if (dom.btnSwitchCondition) dom.btnSwitchCondition.addEventListener('click', () => { if (typeof onSwitchCondition === 'function') onSwitchCondition(); });
    if (dom.btnFloodTest) {
      dom.btnFloodTest.addEventListener('click', () => {
        const ptId = dom.pointSelect ? dom.pointSelect.value : 'YD-01.PM10';
        if (typeof onSimulateFlood === 'function') onSimulateFlood(ptId);
      });
    }
    if (dom.btnOfflineStart) dom.btnOfflineStart.addEventListener('click', () => { if (typeof onOfflineStart === 'function') onOfflineStart(); });
    if (dom.btnOfflineRecover) dom.btnOfflineRecover.addEventListener('click', () => { if (typeof onOfflineRecover === 'function') onOfflineRecover(); });

    if (dom.reviewList) {
      dom.reviewList.addEventListener('click', (e) => {
        const item = e.target.closest('[data-point-id]');
        if (!item) return;
        if (typeof onFocusPoint === 'function') onFocusPoint(item.dataset.pointId);
      });
    }

    if (dom.woList) {
      dom.woList.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-wo-next]');
        if (!btn) return;
        const id = btn.dataset.woNext;
        const wo = workorders.get(id);
        if (!wo) return;
        let idx = WO_FLOW.indexOf(wo.status);
        if (idx < 0) idx = 0;
        if (idx >= WO_FLOW.length - 1) return;
        const nextStatus = WO_FLOW[idx + 1];
        const card = btn.closest('.wo-item');
        const noteEl = card ? card.querySelector('.wo-note-input') : null;
        const noteVal = noteEl ? noteEl.value.trim() : wo.note;
        wo.status = nextStatus;
        if (nextStatus === 'dispatched') {
          wo.assignee = '运维工程师';
          wo.note = noteVal || '管理员已审证派单，准备机器狗核查';
        } else if (nextStatus === 'inspecting') {
          wo.note = noteVal || '调度宇树载具携便携基准盒现场采样 15s';
          openCompareModal(wo.point);
        } else if (nextStatus === 'repairing') {
          wo.note = noteVal || '双曲线实锤故障，硬件工程师进场维修';
        } else if (nextStatus === 'closed') {
          wo.note = noteVal || '查 24V 供电正常，零位漂移校回，双曲线重合复测合格';
        }
        wo.updatedAt = Date.now();
        renderWorkorders();
        updateFlowStepper();
        if (typeof onWorkorderAdvance === 'function') onWorkorderAdvance(wo);
      });
    }

    function buildTraceSnapshot() {
      const states = markers.getAllStates().map(({ point, state }) => ({
        point: point.id,
        zone: point.zone,
        conclusion: state.conclusion,
        value: state.value,
        evidence: state.evidence,
        takeover: state.takeover,
      }));
      return {
        exported_at: new Date().toISOString(),
        data_source: dataSourceMode === 'kernel' ? 'realtime_hardware' : 'demo_mock',
        ai_status: latestAiStatus,
        compare_logs: compareLogs.slice(),
        points: states,
        alarms: alarms.slice(),
        workorders: Array.from(workorders.values()),
      };
    }

    if (dom.btnExportJson) {
      dom.btnExportJson.addEventListener('click', () => {
        const snap = buildTraceSnapshot();
        const tag = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        downloadFile(`sentinel-trace-${tag}.json`, JSON.stringify(snap, null, 2), 'application/json;charset=utf-8');
      });
    }

    if (dom.btnExportCsv) {
      dom.btnExportCsv.addEventListener('click', () => {
        const rows = [['记录类型', '时间', '编号', '测点', '等级/结论', '规则/状态', '详情']];
        alarms.forEach((a) => rows.push(['告警', formatTime(a.ts), a.id, a.point, LEVEL_LABEL[a.level] || a.level, a.rule || '', a.text || '']));
        workorders.forEach((w) => rows.push(['工单', formatTime(w.ts), w.id, w.point, `L${w.level}`, WO_LABEL[w.status] || w.status, w.note || '']));
        compareLogs.forEach((c) => rows.push(['双曲线核查', formatTime(c.ts), '-', c.point, c.branchLabel, `|Δ|=${c.delta}`, `固定=${c.fixedVal}, 基准=${c.mobileVal}`]));
        markers.getAllStates().forEach(({ point, state }) => {
          const rules = state.evidence && Array.isArray(state.evidence.trigger_rules) ? state.evidence.trigger_rules.join('|') : '';
          rows.push(['测点状态', formatTime(state.updatedAt), '-', point.id, state.conclusion, rules, `值=${Number(state.value).toFixed(2)} ${point.unit}`]);
        });
        const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const tag = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        downloadFile(`sentinel-trace-${tag}.csv`, csv, 'text/csv;charset=utf-8');
      });
    }

    function setDataSource(mode, wsConnected, liveCount = 0) {
      dataSourceMode = mode;
      if (dom.modePill) {
        if (mode === 'kernel') {
          dom.modePill.textContent = liveCount > 0 ? `实物在线 LIVE · ${liveCount}实装点` : '实物在线 LIVE';
          dom.modePill.classList.add('is-live');
        } else {
          dom.modePill.textContent = wsConnected ? '离线彩排模式（中枢已连）' : '离线彩排模式';
          dom.modePill.classList.remove('is-live');
        }
      }
      if (dom.sourceBadge) {
        if (mode === 'kernel') {
          dom.sourceBadge.textContent = liveCount > 0 ? `实物在线·${liveCount}实装点` : '实物在线·LIVE';
          dom.sourceBadge.className = 'stat-chip sentinel-chip-live';
        } else {
          dom.sourceBadge.textContent = wsConnected ? '离线彩排·WS已连' : '离线彩排·演示';
          dom.sourceBadge.className = 'stat-chip sentinel-chip-demo';
        }
      }
    }

    function updateAiStatus(msg) {
      if (!msg) return;
      latestAiStatus = msg;
      if (dom.aiLineEl) {
        const ms = msg.infer_ms != null ? Number(msg.infer_ms).toFixed(1) : '--';
        const sc = msg.anomaly_score != null ? Number(msg.anomaly_score).toFixed(2) : '--';
        const zv = msg.z_score != null ? Number(msg.z_score).toFixed(2) : '--';
        dom.aiLineEl.textContent = `耗时 ${ms} ms · 分 ${sc} · z ${zv}`;
      }
    }

    // ---- 双曲线比对弹窗 ----
    function getCompareTolerance(ptId) {
      const pt = POINT_MAP.get(ptId);
      if (!pt) return { faultTol: 5.0, recTol: 2.0, digits: 1, unit: '' };
      if (pt.signal === 'DI') return { faultTol: 0.4, recTol: 0.2, digits: 0, unit: '状态' };
      if (pt.id === 'SS-01.TEMP') return { faultTol: 5.0, recTol: 2.0, digits: 1, unit: pt.unit };
      if (pt.id === 'YD-01.PM10' || pt.id === 'YD-02.PM10') return { faultTol: 80, recTol: 25, digits: 1, unit: pt.unit };
      const span = Math.max(1e-6, pt.range[1] - pt.range[0]);
      const digits = span <= 10 ? 2 : span <= 100 ? 1 : 0;
      return {
        faultTol: Number((span * 0.08).toFixed(digits)),
        recTol: Number((span * 0.03).toFixed(digits)),
        digits,
        unit: pt.unit,
      };
    }

    function fmtCompareVal(val, pt, tol) {
      if (val == null || Number.isNaN(val)) return '--';
      if (pt && pt.signal === 'DI') return Number(val) >= 0.5 ? '闭合(1)' : '断开(0)';
      return `${Number(val).toFixed(tol.digits)} ${pt ? pt.unit : tol.unit}`;
    }

    function resetCompareState(ptId) {
      compareState.targetPoint = ptId || 'SS-01.TEMP';
      compareState.fixedSeries = [];
      compareState.mobileSeries = [];
      compareState.lastFixedVal = null;
      compareState.lastMobileVal = null;
      compareState.dogState = 'idle';
      compareState.lastBranch = null;
      compareState.sampleCount = 0;
      compareState.hasNotifiedFault = false;
      compareState.userClosed = false;
    }

    function renderCompareChartSvg() {
      const w = 760;
      const h = 210;
      const padL = 44;
      const padR = 16;
      const padT = 18;
      const padB = 24;
      const cw = w - padL - padR;
      const ch = h - padT - padB;

      const fs = compareState.fixedSeries;
      const ms = compareState.mobileSeries;
      const all = fs.concat(ms).filter((v) => v != null && !Number.isNaN(v));
      let minV = all.length ? Math.min(...all) : 0;
      let maxV = all.length ? Math.max(...all) : 100;
      const spanRange = Math.max(0.5, maxV - minV);
      const margin = spanRange < 1 ? 0.4 : spanRange * 0.18;
      minV -= margin;
      maxV += margin;

      const toX = (idx, n) => padL + (n > 1 ? (idx / (n - 1)) * cw : cw * 0.5);
      const toY = (v) => padT + ch - ((v - minV) / Math.max(1e-6, maxV - minV)) * ch;

      const buildPath = (arr) =>
        arr
          .map((v, i) => (v == null ? null : `${i === 0 ? 'M' : 'L'}${toX(i, arr.length).toFixed(1)},${toY(v).toFixed(1)}`))
          .filter(Boolean)
          .join(' ');

      const gridLines = [0, 0.25, 0.5, 0.75, 1]
        .map((r) => {
          const y = padT + ch * (1 - r);
          const val = (minV + (maxV - minV) * r).toFixed(1);
          return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.18)" stroke-dasharray="3,3" />
                  <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" fill="#94a3b8" font-size="10" text-anchor="end">${val}</text>`;
        })
        .join('');

      const pathFixed = buildPath(fs);
      const pathMobile = buildPath(ms);

      return `
        <svg viewBox="0 0 ${w} ${h}" width="100%" height="210">
          ${gridLines}
          <g font-size="11" font-family="sans-serif">
            <rect x="${padL}" y="2" width="12" height="3" fill="#fb923c" />
            <text x="${padL + 18}" y="8" fill="#fdba74">架上固定传感器</text>
            <rect x="${padL + 130}" y="2" width="12" height="3" fill="#22d3ee" />
            <text x="${padL + 148}" y="8" fill="#67e8f9">机器狗现场实测</text>
          </g>
          ${pathFixed ? `<path d="${pathFixed}" fill="none" stroke="#fb923c" stroke-width="2.8" stroke-linejoin="round" />` : ''}
          ${pathMobile ? `<path d="${pathMobile}" fill="none" stroke="#22d3ee" stroke-width="2.8" stroke-linejoin="round" />` : ''}
        </svg>
      `;
    }

    function renderCompareModal() {
      if (!dom.compareModal) return;
      const pt = POINT_MAP.get(compareState.targetPoint) || POINTS[0];
      const tol = getCompareTolerance(pt.id);
      if (dom.compareSubtitle) {
        dom.compareSubtitle.textContent = `目标测点：${pt.id}（${pt.name}）· 允许误差 ≤${tol.faultTol} ${tol.unit}`;
      }
      const fVal = compareState.lastFixedVal;
      const mVal = compareState.lastMobileVal;
      const delta = fVal != null && mVal != null ? Math.abs(fVal - mVal) : null;

      if (dom.compareValFixed) dom.compareValFixed.textContent = fmtCompareVal(fVal, pt, tol);
      if (dom.compareValMobile) dom.compareValMobile.textContent = fmtCompareVal(mVal, pt, tol);
      if (dom.compareValDelta) dom.compareValDelta.textContent = delta != null ? `${delta.toFixed(tol.digits)} ${tol.unit}` : '--';
      if (dom.compareDogStatus) {
        dom.compareDogStatus.textContent = `宇树载具状态：${DOG_FULL_LABEL[compareState.dogState] || compareState.dogState} · 基准盒电量 ${mobileBoxBattery}%`;
      }
      if (dom.compareChartWrap) {
        dom.compareChartWrap.innerHTML = renderCompareChartSvg();
      }
      if (dom.compareBanner) {
        dom.compareBanner.className = 'compare-verdict-banner';
        if (compareState.lastBranch === 'sensor_fault') {
          dom.compareBanner.classList.add('is-fault');
          dom.compareBanner.textContent = `结论：传感器漂移/异常故障（两者相差 ${delta != null ? delta.toFixed(tol.digits) : '--'} ${tol.unit}，不是真实工况超限）→ 已升级红色不可信，请人工维修`;
        } else if (compareState.lastBranch === 'real_incident') {
          dom.compareBanner.classList.add('is-real');
          dom.compareBanner.textContent = `结论：两者一致越限（相差 ${delta != null ? delta.toFixed(tol.digits) : '--'} ${tol.unit}）→ 现场真实工况异常险情！请立即应急处置`;
        } else if (compareState.lastBranch === 'recovered') {
          dom.compareBanner.classList.add('is-ok');
          dom.compareBanner.textContent = `结论：已修好！两条线重新重合（相差 ${delta != null ? delta.toFixed(tol.digits) : '--'} ${tol.unit} ≤ ${tol.recTol}）→ 测点恢复正常（绿）`;
        } else {
          dom.compareBanner.textContent =
            compareState.dogState === 'sampling'
              ? '正在架前 30 cm 现场采样 15 秒，两条曲线实时绘制中...'
              : '等待机器狗现场采样（点击下方“下发采样指令”或由左栏第 3 步调度出动）...';
        }
      }
    }

    function openCompareModal(pointId) {
      if (pointId && pointId !== compareState.targetPoint) {
        resetCompareState(pointId);
      }
      compareState.userClosed = false;
      if (dom.compareModal) dom.compareModal.classList.remove('hidden');
      renderCompareModal();
    }

    function pushFixedSampleForCompare(pointId, val) {
      if (pointId !== compareState.targetPoint) return;
      compareState.lastFixedVal = Number(val);
      if (compareState.hasNotifiedFault || (dom.compareModal && !dom.compareModal.classList.contains('hidden'))) {
        compareState.fixedSeries.push(Number(val));
        if (compareState.fixedSeries.length > 40) compareState.fixedSeries.shift();
        if (compareState.mobileSeries.length < compareState.fixedSeries.length && compareState.lastMobileVal != null) {
          compareState.mobileSeries.push(compareState.lastMobileVal);
          if (compareState.mobileSeries.length > 40) compareState.mobileSeries.shift();
        }
        const tol = getCompareTolerance(pointId);
        if (compareState.hasNotifiedFault && compareState.lastMobileVal != null) {
          const delta = Math.abs(Number(val) - compareState.lastMobileVal);
          if (delta <= tol.recTol && compareState.lastBranch !== 'recovered') {
            compareState.lastBranch = 'recovered';
            compareLogs.unshift({
              ts: Date.now(),
              point: pointId,
              branch: 'recovered',
              branchLabel: '修复后复测重合',
              fixedVal: Number(val).toFixed(1),
              mobileVal: compareState.lastMobileVal.toFixed(1),
              delta: delta.toFixed(1),
            });
            if (typeof onCompareVerdict === 'function') {
              onCompareVerdict({ point: pointId, branch: 'recovered', delta, fixedVal: Number(val), mobileVal: compareState.lastMobileVal });
            }
            updateFlowStepper();
          }
        }
      }
      if (dom.compareModal && !dom.compareModal.classList.contains('hidden')) {
        renderCompareModal();
      }
    }

    function handleMobileSample(msg) {
      if (!msg) return;
      const ptId = msg.target_point || compareState.targetPoint || 'SS-01.TEMP';
      const prevState = compareState.dogState;
      if (msg.battery_pct != null) mobileBoxBattery = msg.battery_pct;
      if (ptId !== compareState.targetPoint) {
        resetCompareState(ptId);
      } else if ((prevState === 'idle' || prevState === 'done') && (msg.state === 'enroute' || msg.state === 'sampling')) {
        compareState.userClosed = false;
      }
      compareState.dogState = msg.state || 'sampling';

      if (msg.state === 'sampling' || msg.state === 'done') {
        if (!compareState.userClosed && dom.compareModal && dom.compareModal.classList.contains('hidden')) {
          dom.compareModal.classList.remove('hidden');
        }
        const mVal = Number(msg.value);
        compareState.lastMobileVal = mVal;
        const st = markers.getPointState(ptId);
        const fVal = compareState.lastFixedVal != null ? compareState.lastFixedVal : st ? Number(st.value) : mVal;
        compareState.lastFixedVal = fVal;
        compareState.fixedSeries.push(fVal);
        compareState.mobileSeries.push(mVal);
        if (compareState.fixedSeries.length > 40) compareState.fixedSeries.shift();
        if (compareState.mobileSeries.length > 40) compareState.mobileSeries.shift();
        compareState.sampleCount++;

        const tol = getCompareTolerance(ptId);
        const delta = Math.abs(fVal - mVal);
        if ((msg.state === 'done' || compareState.sampleCount >= 8) && !compareState.hasNotifiedFault) {
          if (delta > tol.faultTol) {
            compareState.lastBranch = 'sensor_fault';
            compareState.hasNotifiedFault = true;
            workorders.forEach((w) => {
              if (w.point === ptId && w.status !== 'closed') {
                w.status = 'repairing';
                w.assignee = '硬件维修工程师 A';
                w.note = `双曲线实锤偏差 ${delta.toFixed(tol.digits)} ${tol.unit}，转人工排查校零`;
                w.updatedAt = Date.now();
              }
            });
            renderWorkorders();
            compareLogs.unshift({
              ts: Date.now(),
              point: ptId,
              branch: 'sensor_fault',
              branchLabel: '实锤仪表零漂故障',
              fixedVal: fVal.toFixed(1),
              mobileVal: mVal.toFixed(1),
              delta: delta.toFixed(1),
            });
            if (typeof onCompareVerdict === 'function') {
              onCompareVerdict({ point: ptId, branch: 'sensor_fault', delta, fixedVal: fVal, mobileVal: mVal });
            }
          } else {
            const pt = POINT_MAP.get(ptId);
            if (pt && (fVal > pt.normal[1] || fVal < pt.normal[0])) {
              compareState.lastBranch = 'real_incident';
              compareLogs.unshift({
                ts: Date.now(),
                point: ptId,
                branch: 'real_incident',
                branchLabel: '真实工况超限险情',
                fixedVal: fVal.toFixed(1),
                mobileVal: mVal.toFixed(1),
                delta: delta.toFixed(1),
              });
              if (typeof onCompareVerdict === 'function') {
                onCompareVerdict({ point: ptId, branch: 'real_incident', delta, fixedVal: fVal, mobileVal: mVal });
              }
            }
          }
        }
      }
      renderCompareModal();
      refreshDeviceCards();
      updateFlowStepper();
    }

    if (dom.btnOpenCompare) dom.btnOpenCompare.addEventListener('click', () => openCompareModal(flowTargetPoint));
    if (dom.compareClose && dom.compareModal) {
      const closeCompare = () => {
        compareState.userClosed = true;
        dom.compareModal.classList.add('hidden');
      };
      dom.compareClose.addEventListener('click', closeCompare);
      dom.compareModal.addEventListener('click', (e) => {
        if (e.target === dom.compareModal) closeCompare();
      });
    }
    if (dom.btnCompareSample) dom.btnCompareSample.addEventListener('click', () => { if (typeof onSimMobile === 'function') onSimMobile(compareState.targetPoint, true); });
    if (dom.btnCompareExport) {
      dom.btnCompareExport.addEventListener('click', () => {
        const snap = {
          exported_at: new Date().toISOString(),
          target_point: compareState.targetPoint,
          latest_fixed: compareState.lastFixedVal,
          latest_mobile: compareState.lastMobileVal,
          branch: compareState.lastBranch,
          logs: compareLogs,
        };
        downloadFile(`sentinel-compare-${compareState.targetPoint}.json`, JSON.stringify(snap, null, 2), 'application/json;charset=utf-8');
      });
    }

    function renderCountsAndReview() {
      const c = markers.getSummaryCounts();
      if (dom.cntNormal) dom.cntNormal.textContent = String(c.normal);
      if (dom.cntSuspect) dom.cntSuspect.textContent = String(c.suspect);
      if (dom.cntUntrusted) dom.cntUntrusted.textContent = String(c.untrusted);
      refreshDeviceCards();
      updateFlowStepper();

      if (!dom.reviewList) return;
      const abnormal = markers
        .getAllStates()
        .filter(({ point, state }) => state.conclusion !== 'normal' && (activeZone === 'all' || point.zone === activeZone))
        .sort((a, b) => (a.state.conclusion === 'untrusted' ? -1 : 1));

      if (abnormal.length === 0) {
        dom.reviewList.innerHTML = '<div class="empty-hint">当前所选区域测点全部正常</div>';
        return;
      }

      dom.reviewList.innerHTML = abnormal
        .map(({ point, state }) => {
          const isUntrusted = state.conclusion === 'untrusted';
          const tag = isUntrusted ? `不可信 · 挂起 · 接管:${state.takeover || point.backupPoint || '人工'}` : '可疑 · 待复核';
          const rules = state.evidence && Array.isArray(state.evidence.trigger_rules) ? state.evidence.trigger_rules.join(', ') : '';
          return `
            <button type="button" class="review-item${isUntrusted ? ' is-untrusted' : ''}" data-point-id="${escapeHtml(point.id)}">
              <div class="review-item-top"><span>${escapeHtml(point.id)}</span><span>${escapeHtml(tag)}</span></div>
              <div class="review-item-sub">${escapeHtml(point.name)} · ${escapeHtml(rules || '查看证据包')}</div>
            </button>
          `;
        })
        .join('');
    }

    function pushAlarm(alarm) {
      alarms.unshift(alarm);
      if (alarms.length > 24) alarms.length = 24;
      renderAlarms();
    }

    function renderAlarms() {
      if (!dom.alarmList) return;
      if (alarms.length === 0) {
        dom.alarmList.innerHTML = '<div class="empty-hint">暂无告警（正常工况静默）</div>';
        return;
      }
      dom.alarmList.innerHTML = alarms
        .slice(0, 12)
        .map((a) => `
          <div class="alarm-item lv-${a.level}${a.suppressed ? ' is-suppressed' : ''}">
            <div class="alarm-head">
              <span>${escapeHtml(LEVEL_LABEL[a.level] || '告警')} · ${escapeHtml(a.point)}</span>
              <span>${escapeHtml(formatTime(a.ts))}</span>
            </div>
            <div>${escapeHtml(a.text)}</div>
          </div>
        `)
        .join('');
    }

    function upsertWorkorder(wo) {
      const prev = workorders.get(wo.id);
      workorders.set(wo.id, Object.assign({}, prev || {}, wo));
      renderWorkorders();
      updateFlowStepper();
    }

    function renderWorkorders() {
      if (!dom.woList) return;
      const list = Array.from(workorders.values()).sort((a, b) => (b.ts || 0) - (a.ts || 0));
      if (list.length === 0) {
        dom.woList.innerHTML = '<div class="empty-hint">暂无工单（可疑/不可信自动派单）</div>';
        return;
      }
      dom.woList.innerHTML = list
        .slice(0, 8)
        .map((w) => {
          let idx = WO_FLOW.indexOf(w.status);
          if (idx < 0) idx = 0;
          const nextStatus = idx < WO_FLOW.length - 1 ? WO_FLOW[idx + 1] : null;
          const actLabel = nextStatus ? WO_ACTION_LABEL[nextStatus] || `推进 → ${WO_LABEL[nextStatus]}` : '';
          return `
            <div class="wo-item">
              <div class="wo-top">
                <span>${escapeHtml(w.id)} · ${escapeHtml(w.point)}</span>
                <span class="wo-status-tag">${escapeHtml(WO_LABEL[w.status] || w.status)}</span>
              </div>
              <div class="review-item-sub">${escapeHtml(w.note || '')} · 责任人:${escapeHtml(w.assignee || '管理员')}</div>
              ${
                nextStatus === 'closed'
                  ? `<input class="wo-note-input" type="text" placeholder="输入现场维修与复测结论..." value="${escapeHtml(w.note || '')}" />`
                  : ''
              }
              ${
                nextStatus
                  ? `<button type="button" class="btn-mini" data-wo-next="${escapeHtml(w.id)}">${escapeHtml(actLabel)}</button>`
                  : ''
              }
            </div>
          `;
        })
        .join('');
    }

    function updateLinkState(link) {
      if (!link) return;
      if (dom.linkStateText) {
        const label =
          link.state === 'offline' ? '断网缓存中' : link.state === 'replay' ? '断网恢复补传中' : '网络在线';
        dom.linkStateText.textContent = label;
      }
      if (dom.linkProgressText) {
        dom.linkProgressText.textContent = `已存:${link.expected || 0} 条 · 已补:${link.replayed || 0} · 重复:${link.duplicates || 0}`;
      }
    }

    // ---- 试验报表模态框（v2 五大模块） ----
    let currentReportTab = 'dualbox';
    async function renderReportTab(tab) {
      currentReportTab = tab;
      dom.modalTabs.forEach((b) => b.classList.toggle('active', b.dataset.reportTab === tab));
      if (!dom.modalBody) return;

      if (tab === 'dualbox') {
        const td = terminalData;
        const banner = terminalIsLive
          ? '<div class="demo-banner live-kernel">已接入固定端 ESP32-S3 实时自检流（from: terminal）。</div>'
          : '<div class="demo-banner">【演练状态】固定端 ESP32-S3（架上采集+调理标定）与狗背 ESP32 移动基准盒（两点比对）状态总览。</div>';
        const analogRows = (td && Array.isArray(td.analog_ma) ? td.analog_ma : []).map(
          (a) => `<tr><td>${escapeHtml(a.point)}</td><td>${escapeHtml(a.ma)} mA</td><td>${escapeHtml(a.ref_ma)} mA</td><td>${escapeHtml(a.err_pct)}% (&le;0.5%)</td></tr>`
        ).join('');
        dom.modalBody.innerHTML = `
          ${banner}
          <table class="report-table">
            <thead><tr><th>终端与载具自检项</th><th>当前状态 / 读数</th><th>v2 方案规格要求</th></tr></thead>
            <tbody>
              <tr><td>固定端主控与供电</td><td>${td ? escapeHtml(td.firmware) + ' · ' + escapeHtml(td.voltage_v) + ' V' : 'ESP32-S3-N16R8 · 待机'}</td><td>DC 24 V 隔离输入，现场焊 4–20 mA 精密调理子板</td></tr>
              <tr><td>MCU 温度 / TF 卡断网缓存</td><td>${td ? escapeHtml(td.mcu_temp_c) + ' ℃ · 已用 ' + escapeHtml(td.sd_usage_pct) + '%' : '--'}</td><td>按序号 seq 本地环形缓存，恢复 100% 零重复补传</td></tr>
              <tr><td>RS485 光电隔离轮询</td><td>${td ? escapeHtml(td.rs485_point || 'YD-01.PM10') + ' · 时延 ' + escapeHtml(td.rs485_latency_ms) + ' ms' : '--'}</td><td>光电隔离 Modbus RTU 主站（粉尘仪）</td></tr>
              <tr><td>狗背移动基准盒</td><td>${escapeHtml(DOG_FULL_LABEL[compareState.dogState] || '待命')} · 电量 ${mobileBoxBattery}%</td><td>仅挂狗背（架上不装），MLX90614 红外 + PMS5003 粉尘</td></tr>
            </tbody>
          </table>
          <table class="report-table">
            <thead><tr><th>4–20 mA 模拟通道</th><th>ESP32 换算电流</th><th>万用表参考基准</th><th>三点标定误差</th></tr></thead>
            <tbody>${analogRows || '<tr><td colspan="4">等待采样...</td></tr>'}</tbody>
          </table>
        `;
      } else if (tab === 'ai') {
        const ai = latestAiStatus || { model_ver: 'iforest-v2-demo', infer_ms: '--', anomaly_score: '--', z_score: '--', state: 'normal' };
        const rows = markers.getAllStates().filter((s) => s.point.isLiveTarget);
        dom.modalBody.innerHTML = `
          <div class="demo-banner live-kernel">第一幕由 PC 采样 1 分钟正常工况在线拟合轻量无监督参数并下发 ESP32-S3，端侧实时计算异常分。</div>
          <div class="tri-grid" style="margin-top:8px;">
            <div class="tri-card tri-normal"><div class="num">${escapeHtml(ai.infer_ms)} ms</div><div class="lbl">单帧端侧推理耗时</div></div>
            <div class="tri-card tri-suspect"><div class="num">${escapeHtml(ai.anomaly_score)}</div><div class="lbl">最新无监督异常分</div></div>
            <div class="tri-card tri-untrusted"><div class="num">${escapeHtml(ai.z_score)}</div><div class="lbl">双尺度稳健 z 值</div></div>
          </div>
          <table class="report-table">
            <thead><tr><th>现场实装测点</th><th>当前数值</th><th>三态判定</th><th>触发规则（证据包）</th></tr></thead>
            <tbody>
              ${rows.map(({ point, state }) => {
                const rules = state.evidence && Array.isArray(state.evidence.trigger_rules) && state.evidence.trigger_rules.length ? state.evidence.trigger_rules.join(', ') : 'L1-L4 全部通过';
                return `<tr><td>${escapeHtml(point.id)} · ${escapeHtml(point.name)}</td><td>${Number(state.value).toFixed(1)} ${escapeHtml(point.unit)}</td><td>${escapeHtml(state.conclusion)}</td><td>${escapeHtml(rules)}</td></tr>`;
              }).join('')}
            </tbody>
          </table>
        `;
      } else if (tab === 'compare') {
        dom.modalBody.innerHTML = `
          <div class="demo-banner live-kernel">第四/五幕核心凭证：采用“N+1 全港共用移动基准”防止同源共因失效，双曲线实锤后再由人工带表修复。</div>
          <table class="report-table">
            <thead><tr><th>时间</th><th>目标测点</th><th>固定端报出</th><th>移动基准实测</th><th>物理差值</th><th>自动定性结论</th></tr></thead>
            <tbody>
              ${
                compareLogs.length
                  ? compareLogs.map((c) => `<tr><td>${escapeHtml(formatTime(c.ts))}</td><td>${escapeHtml(c.point)}</td><td>${escapeHtml(c.fixedVal)}</td><td>${escapeHtml(c.mobileVal)}</td><td>${escapeHtml(c.delta)}</td><td>${escapeHtml(c.branchLabel)}</td></tr>`).join('')
                  : '<tr><td colspan="6">尚无核查记录：请在左栏第 3 步点击“② 调度机器狗前往对应区域比对”。</td></tr>'
              }
            </tbody>
          </table>
        `;
      } else if (tab === 'kpi') {
        let kpiData = null;
        try {
          const r = await fetch('./data/kpi-summary.json', { cache: 'no-store' });
          if (r.ok) kpiData = await r.json();
        } catch (e) {
          kpiData = null;
        }
        const isKpiMeasured = kpiData && kpiData.status === 'measured';
        const rows = (kpiData && Array.isArray(kpiData.rows) && kpiData.rows) || [];
        dom.modalBody.innerHTML = `
          <div class="demo-banner${isKpiMeasured ? ' live-kernel' : ''}">${isKpiMeasured ? '已加载 v2 备赛方案 7.3 节实测指标记录。' : '【待实测模板】v2 备赛方案 7.3 节全部 7 项物理实测指标，赛前实测后填入 data/kpi-summary.json。'}</div>
          <table class="report-table">
            <thead><tr><th>指标</th><th>定义与计算方法</th><th>目标值</th><th>实测值</th><th>测试方法</th></tr></thead>
            <tbody>
              ${rows.map((r) => `<tr><td>${escapeHtml(r.metric)}</td><td>${escapeHtml(r.calc)}</td><td>${escapeHtml(r.target)}</td><td>${escapeHtml(r.measured)}</td><td>${escapeHtml(r.method)}</td></tr>`).join('')}
            </tbody>
          </table>
        `;
      } else {
        dom.modalBody.innerHTML = `
          <div class="demo-banner live-kernel">依据《2026 年世界职业院校技能大赛实施方案》与 v2 备赛方案 4.5 节如实界定自主开发与载具边界：</div>
          <table class="report-table">
            <thead><tr><th>模块</th><th>自主程度</th><th>说明与归属</th></tr></thead>
            <tbody>
              <tr><td>固定端 ESP32-S3 边缘盒硬件与固件</td><td>完全自主开发</td><td>工业底板 PCB、现场焊接 4–20 mA 调理子板、TF 卡补传、端侧轻量 AI 推理</td></tr>
              <tr><td>狗背 ESP32 便携基准采样盒</td><td>完全自主开发</td><td>MLX90614 非接触红外 + PMS5003 校准固件、RGB 状态灯环、mobile_sample 协议</td></tr>
              <tr><td>孪生业务绑定、双曲线比对与中枢</td><td>参赛队自主开发</td><td>20 测点绑定、三态着色、派单-狗核-人修工单流、双曲线判别弹窗、server.mjs 留痕</td></tr>
              <tr><td>三维渲染引擎底座</td><td>开源工具（MIT）</td><td>Three.js r162 本地离线渲染底座，仅作载体，不作创新点申报</td></tr>
              <tr><td>宇树机器狗本体与工业传感器</td><td>第三方既有/外购</td><td>宇树机器狗仅作为现成移动载具（无 SLAM/避障），标准传感器与仪表均为外购</td></tr>
            </tbody>
          </table>
        `;
      }
    }

    if (dom.btnOpenReports && dom.modal) {
      dom.btnOpenReports.addEventListener('click', () => {
        dom.modal.classList.remove('hidden');
        renderReportTab(currentReportTab);
      });
    }
    if (dom.modalClose && dom.modal) dom.modalClose.addEventListener('click', () => dom.modal.classList.add('hidden'));
    dom.modalTabs.forEach((b) => b.addEventListener('click', () => renderReportTab(b.dataset.reportTab)));

    function updateConditionState(cond) {
      if (!cond) return;
      if (dom.condLabel) dom.condLabel.textContent = `工况: ${cond.label || '--'}`;
      if (dom.baselineBadge) {
        const frozen = !!cond.frozen;
        dom.baselineBadge.textContent = frozen ? '工况切换 · 基线冻结中' : `基线在线学习 v${cond.version || 1}`;
        dom.baselineBadge.classList.toggle('frozen', frozen);
      }
    }

    function updateTerminalState(msg, isLive) {
      terminalData = msg;
      terminalIsLive = !!isLive;
      if (dom.modal && !dom.modal.classList.contains('hidden') && currentReportTab === 'dualbox') {
        renderReportTab('dualbox');
      }
    }

    function showReviewToast(pointId, conclusion, takeover) {
      const prev = lastToastState.get(pointId) || 'normal';
      lastToastState.set(pointId, conclusion);
      if (!dom.toastLayer || conclusion === 'normal' || prev === conclusion) return;

      const isUntrusted = conclusion === 'untrusted';
      const toast = document.createElement('div');
      toast.className = `sentinel-toast${isUntrusted ? ' is-untrusted' : ''}`;
      toast.innerHTML = `
        <span>${
          isUntrusted
            ? `<strong>${escapeHtml(pointId)} 实锤不可信</strong> · 请安排现场维修校零（接管方：${escapeHtml(takeover || '人工')}）`
            : `<strong>发现可疑：${escapeHtml(pointId)} 出现异常波动</strong> · 请点击左栏“① 管理员审核并派单”`
        }</span>
        <div class="toast-actions">
          <button type="button" class="btn-mini" data-toast-focus="${escapeHtml(pointId)}">查看证据</button>
          <button type="button" class="btn-mini" data-toast-close="1">忽略</button>
        </div>
      `;
      toast.addEventListener('click', (e) => {
        if (e.target.closest('[data-toast-focus]')) {
          if (typeof onFocusPoint === 'function') onFocusPoint(pointId);
          toast.remove();
        } else if (e.target.closest('[data-toast-close]')) {
          toast.remove();
        }
      });
      dom.toastLayer.appendChild(toast);
      while (dom.toastLayer.children.length > 3) dom.toastLayer.firstChild.remove();
      setTimeout(() => { if (toast.parentNode) toast.remove(); }, 7000);
    }

    setDataSource('mock', false, 0);
    renderCountsAndReview();
    renderAlarms();
    renderWorkorders();
    updateLinkState({ state: 'online', expected: 0, replayed: 0, duplicates: 0 });

    return {
      setDataSource,
      renderCountsAndReview,
      pushAlarm,
      upsertWorkorder,
      updateLinkState,
      updateConditionState,
      updateTerminalState,
      updateAiStatus,
      handleMobileSample,
      pushFixedSampleForCompare,
      openCompareModal,
      resetCompareState,
      setFlowTarget,
      refreshDeviceCards,
      updateFlowStepper,
      getActiveWorkorderFor,
      showReviewToast,
      getSnapshot: buildTraceSnapshot,
    };
  }

  window.PortTwin.SentinelPanel = { createPanel };
})();
