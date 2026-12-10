/**
 * 电子哨兵 · 左侧监控看板、故障用例注入、工单闭环、留痕导出与试验报表弹窗
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  const WO_FLOW = ['new', 'dispatched', 'processing', 'backfilled', 'closed'];
  const WO_LABEL = {
    new: '新建',
    dispatched: '已派单',
    processing: '处置中',
    backfilled: '已回填',
    closed: '已关闭',
  };
  const LEVEL_LABEL = { 1: '一级·不可信', 2: '二级·可疑', 3: '三级·提示' };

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
    onWorkorderAdvance,
    onSimulateFlood,
    onTriggerHint3,
    onSwitchCondition,
    onOfflineStart,
    onOfflineRecover,
  }) {
    const { POINTS, ZONES } = window.PortTwin.SentinelPoints;

    const alarms = [];
    const workorders = new Map();
    const lastToastState = new Map();
    let terminalData = null;
    let terminalIsLive = false;
    let activeZone = 'all';
    let dataSourceMode = 'mock'; // 'mock' | 'kernel'

    const dom = {
      tabBtns: document.querySelectorAll('[data-panel-tab]'),
      paneSentinel: document.getElementById('tab-sentinel'),
      panePort: document.getElementById('tab-port'),
      sourceBadge: document.getElementById('sentinel-source-badge'),
      demoBanner: document.getElementById('sentinel-demo-banner'),
      cntNormal: document.getElementById('cnt-normal'),
      cntSuspect: document.getElementById('cnt-suspect'),
      cntUntrusted: document.getElementById('cnt-untrusted'),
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
      btnClearAll: document.getElementById('btn-sentinel-clear-all'),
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

    // 2. 填充区域筛选芯片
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

    // 3. 填充测点与故障用例下拉框
    if (dom.pointSelect) {
      dom.pointSelect.innerHTML = POINTS.map(
        (p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.id)} · ${escapeHtml(p.name)}</option>`
      ).join('');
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
        renderAlarms();
        renderWorkorders();
        if (typeof onClearAll === 'function') onClearAll();
      });
    }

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

    if (dom.btnSwitchCondition) {
      dom.btnSwitchCondition.addEventListener('click', () => {
        if (typeof onSwitchCondition === 'function') onSwitchCondition();
      });
    }

    if (dom.btnFloodTest) {
      dom.btnFloodTest.addEventListener('click', () => {
        const ptId = dom.pointSelect ? dom.pointSelect.value : 'YD-01.PM10';
        if (typeof onSimulateFlood === 'function') onSimulateFlood(ptId);
      });
    }

    if (dom.btnOfflineStart) {
      dom.btnOfflineStart.addEventListener('click', () => {
        if (typeof onOfflineStart === 'function') onOfflineStart();
      });
    }
    if (dom.btnOfflineRecover) {
      dom.btnOfflineRecover.addEventListener('click', () => {
        if (typeof onOfflineRecover === 'function') onOfflineRecover();
      });
    }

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
        const idx = WO_FLOW.indexOf(wo.status);
        if (idx < 0 || idx >= WO_FLOW.length - 1) return;
        const nextStatus = WO_FLOW[idx + 1];
        const card = btn.closest('.wo-item');
        const noteEl = card ? card.querySelector('.wo-note-input') : null;
        const noteVal = noteEl ? noteEl.value.trim() : wo.note;
        wo.status = nextStatus;
        wo.note = noteVal || (nextStatus === 'backfilled' ? '现场万用表/传感器核对完成，已驱动基线复核' : wo.note);
        wo.updatedAt = Date.now();
        renderWorkorders();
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
        data_source: dataSourceMode === 'kernel' ? 'realtime_kernel' : 'demo_mock',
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
        alarms.forEach((a) => {
          rows.push(['告警', formatTime(a.ts), a.id, a.point, LEVEL_LABEL[a.level] || a.level, a.rule || '', a.text || '']);
        });
        workorders.forEach((w) => {
          rows.push(['工单', formatTime(w.ts), w.id, w.point, `L${w.level}`, WO_LABEL[w.status] || w.status, w.note || '']);
        });
        markers.getAllStates().forEach(({ point, state }) => {
          const rules = state.evidence && Array.isArray(state.evidence.trigger_rules) ? state.evidence.trigger_rules.join('|') : '';
          rows.push(['测点状态', formatTime(state.updatedAt), '-', point.id, state.conclusion, rules, `值=${Number(state.value).toFixed(2)} ${point.unit}`]);
        });
        const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const tag = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        downloadFile(`sentinel-trace-${tag}.csv`, csv, 'text/csv;charset=utf-8');
      });
    }

    function setDataSource(mode, wsConnected) {
      dataSourceMode = mode;
      if (dom.sourceBadge) {
        if (mode === 'kernel') {
          dom.sourceBadge.textContent = '实时内核 · 实测流';
          dom.sourceBadge.className = 'stat-chip sentinel-chip-live';
        } else {
          dom.sourceBadge.textContent = wsConnected ? '演示模式·演示数据(WS已连)' : '演示模式·演示数据';
          dom.sourceBadge.className = 'stat-chip sentinel-chip-demo';
        }
      }
      if (dom.demoBanner) {
        if (mode === 'kernel') {
          dom.demoBanner.textContent = '已接入外部实时判定内核：孪生着色与证据包来自实时判定流。';
          dom.demoBanner.classList.add('live-kernel');
        } else {
          dom.demoBanner.textContent = '当前为内置演示判定（演示数据）：供现场演练与离线验证，实测指标以 7.3 表为准。';
          dom.demoBanner.classList.remove('live-kernel');
        }
      }
    }

    function renderCountsAndReview() {
      const c = markers.getSummaryCounts();
      if (dom.cntNormal) dom.cntNormal.textContent = String(c.normal);
      if (dom.cntSuspect) dom.cntSuspect.textContent = String(c.suspect);
      if (dom.cntUntrusted) dom.cntUntrusted.textContent = String(c.untrusted);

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
        .map((a) => {
          return `
            <div class="alarm-item lv-${a.level}${a.suppressed ? ' is-suppressed' : ''}">
              <div class="alarm-head">
                <span>${escapeHtml(LEVEL_LABEL[a.level] || '告警')} · ${escapeHtml(a.point)}</span>
                <span>${escapeHtml(formatTime(a.ts))}</span>
              </div>
              <div>${escapeHtml(a.text)}</div>
            </div>
          `;
        })
        .join('');
    }

    function upsertWorkorder(wo) {
      const prev = workorders.get(wo.id);
      workorders.set(wo.id, Object.assign({}, prev || {}, wo));
      renderWorkorders();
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
          const idx = WO_FLOW.indexOf(w.status);
          const nextStatus = idx >= 0 && idx < WO_FLOW.length - 1 ? WO_FLOW[idx + 1] : null;
          return `
            <div class="wo-item">
              <div class="wo-top">
                <span>${escapeHtml(w.id)} · ${escapeHtml(w.point)}</span>
                <span class="wo-status-tag">${escapeHtml(WO_LABEL[w.status] || w.status)}</span>
              </div>
              <div class="review-item-sub">${escapeHtml(w.note || '')} · 责任人:${escapeHtml(w.assignee || '值班员')}</div>
              ${
                nextStatus === 'backfilled'
                  ? `<input class="wo-note-input" type="text" placeholder="输入现场核对回填结论..." value="${escapeHtml(w.note || '')}" />`
                  : ''
              }
              ${
                nextStatus
                  ? `<button type="button" class="btn-mini" data-wo-next="${escapeHtml(w.id)}">推进 → ${escapeHtml(WO_LABEL[nextStatus])}</button>`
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
          link.state === 'offline' ? '断网缓存中（本地暂存）' : link.state === 'replay' ? '断网恢复 · 按序补传中...' : '链路正常（在线实时）';
        dom.linkStateText.textContent = label;
      }
      if (dom.linkProgressText) {
        dom.linkProgressText.textContent = `产生:${link.expected || 0} 条 · 已补:${link.replayed || 0} · 重复:${link.duplicates || 0}`;
      }
    }

    // ---- 试验报表模态框（环节二跑批 + 环节三对照 + 表26 知识产权边界） ----
    let currentReportTab = 'batch';
    async function renderReportTab(tab) {
      currentReportTab = tab;
      dom.modalTabs.forEach((b) => b.classList.toggle('active', b.dataset.reportTab === tab));
      if (!dom.modalBody) return;

      if (tab === 'batch') {
        let reportData = null;
        try {
          const r = await fetch('./data/batch-report.json', { cache: 'no-store' });
          if (r.ok) reportData = await r.json();
        } catch (e) {
          reportData = null;
        }
        const isMeasured = reportData && reportData.status === 'measured';
        const rows = reportData && Array.isArray(reportData.cases)
          ? reportData.cases
          : (scenarios || []).slice(0, 12).map((s) => ({
              id: s.id,
              fault_type: s.name,
              expected: s.expected_conclusion,
              actual: '【待实测】',
              detect_s: `≤${s.expected_detect_s}s`,
              hit: '【待实测】',
            }));
        const banner = isMeasured
          ? '<div class="demo-banner live-kernel">已加载本地跑批实测成绩单（data/batch-report.json）。</div>'
          : '<div class="demo-banner">【演示占位模板】尚未写入实测成绩（data/batch-report.json status=pending），实测值按方案 7.3 严禁伪造，均标为【待实测】。</div>';
        const sum = (reportData && reportData.summary) || {
          detection_rate: { value: '【待实测】', target: '≥ 90%' },
          false_alarm_rate: { value: '【待实测】', target: '≤ 2%' },
          avg_detect_delay_s: { value: '【待实测】', target: '≤ 60 s' },
        };
        const comp = (reportData && Array.isArray(reportData.comparison) && reportData.comparison) || [
          { group: '组A（固定人工阈值）', detection_rate: '【待实测】', false_alarm_rate: '【待实测】', avg_delay: '【待实测】' },
          { group: '组B（自学习基线+跨源互证）', detection_rate: '【待实测】', false_alarm_rate: '【待实测】', avg_delay: '【待实测】' },
        ];
        dom.modalBody.innerHTML = `
          ${banner}
          <div class="tri-grid" style="margin-top:8px;">
            <div class="tri-card tri-normal"><div class="num">${escapeHtml(sum.detection_rate.value)}</div><div class="lbl">分类型检出率 (${escapeHtml(sum.detection_rate.target)})</div></div>
            <div class="tri-card tri-suspect"><div class="num">${escapeHtml(sum.false_alarm_rate.value)}</div><div class="lbl">正常工况误报率 (${escapeHtml(sum.false_alarm_rate.target)})</div></div>
            <div class="tri-card tri-untrusted"><div class="num">${escapeHtml(sum.avg_detect_delay_s.value)}</div><div class="lbl">平均检出时延 (${escapeHtml(sum.avg_detect_delay_s.target)})</div></div>
          </div>
          <table class="report-table">
            <thead><tr><th>对照分组（环节二现场两组对比）</th><th>检出率</th><th>误报率</th><th>平均检出时延</th></tr></thead>
            <tbody>
              ${comp.map((g) => `<tr><td>${escapeHtml(g.group)}</td><td>${escapeHtml(g.detection_rate)}</td><td>${escapeHtml(g.false_alarm_rate)}</td><td>${escapeHtml(g.avg_delay)}</td></tr>`).join('')}
            </tbody>
          </table>
          <table class="report-table">
            <thead><tr><th>用例号</th><th>故障类型</th><th>期望判定</th><th>实测判定</th><th>检出时延</th><th>通过状态</th></tr></thead>
            <tbody>
              ${rows
                .map(
                  (r) => `<tr><td>${escapeHtml(r.id)}</td><td>${escapeHtml(r.fault_type)}</td><td>${escapeHtml(r.expected)}</td><td>${escapeHtml(r.actual)}</td><td>${escapeHtml(r.detect_s)}</td><td>${escapeHtml(r.hit)}</td></tr>`
                )
                .join('')}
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
          <div class="demo-banner${isKpiMeasured ? ' live-kernel' : ''}">${isKpiMeasured ? '已加载方案表 33 实测指标记录。' : '【待实测模板】方案表 33 全部 11 项关键指标，赛前实测后填入 data/kpi-summary.json。'}</div>
          <table class="report-table">
            <thead><tr><th>指标</th><th>定义与计算方法</th><th>目标值</th><th>实测值</th><th>测试方法</th></tr></thead>
            <tbody>
              ${rows
                .map(
                  (r) => `<tr><td>${escapeHtml(r.metric)}</td><td>${escapeHtml(r.calc)}</td><td>${escapeHtml(r.target)}</td><td>${escapeHtml(r.measured)}</td><td>${escapeHtml(r.method)}</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
        `;
      } else if (tab === 'terminal') {
        const td = terminalData;
        const banner = terminalIsLive
          ? '<div class="demo-banner live-kernel">已接入采集终端实时自检流（from: terminal）。</div>'
          : '<div class="demo-banner">【演示数据】采集终端上电/周期自检 + 四路 4-20 mA / 一路 RS485 / HIL 回读一致性比对（环节一）。</div>';
        const analogRows = (td && Array.isArray(td.analog_ma) ? td.analog_ma : []).map(
          (a) => `<tr><td>${escapeHtml(a.point)}</td><td>${escapeHtml(a.ma)} mA</td><td>${escapeHtml(a.hil_ma)} mA</td><td>${escapeHtml(a.err_pct)}% (&le;0.5%)</td></tr>`
        ).join('');
        dom.modalBody.innerHTML = `
          ${banner}
          <table class="report-table">
            <thead><tr><th>终端自检项</th><th>当前状态 / 读数</th><th>规约要求（表12）</th></tr></thead>
            <tbody>
              <tr><td>供电电压</td><td>${td ? escapeHtml(td.voltage_v) + ' V' : '--'}</td><td>DC 24 V 隔离输入</td></tr>
              <tr><td>MCU 温度 / 固件版本</td><td>${td ? escapeHtml(td.mcu_temp_c) + ' ℃ · ' + escapeHtml(td.firmware) : '--'}</td><td>周期自检随帧上报</td></tr>
              <tr><td>看门狗复位 / SD 缓存占用</td><td>${td ? escapeHtml(td.wdt_resets) + ' 次 · ' + escapeHtml(td.sd_usage_pct) + '%' : '--'}</td><td>容量 ≥7 天环形缓存</td></tr>
              <tr><td>RS485 主站轮询</td><td>${td ? escapeHtml(td.rs485_point || 'YD-04.WIND') + ' · 时延 ' + escapeHtml(td.rs485_latency_ms) + ' ms' : '--'}</td><td>光电隔离，连续轮询无丢帧</td></tr>
            </tbody>
          </table>
          <table class="report-table">
            <thead><tr><th>4-20 mA 模拟通道</th><th>采集终端读数</th><th>HIL 回读基准</th><th>通道误差</th></tr></thead>
            <tbody>${analogRows || '<tr><td colspan="4">等待采样...</td></tr>'}</tbody>
          </table>
        `;
      } else if (tab === 'cross') {
        let crossData = null;
        try {
          const r = await fetch('./data/cross-verify.json', { cache: 'no-store' });
          if (r.ok) crossData = await r.json();
        } catch (e) {
          crossData = null;
        }
        const isCrossMeasured = crossData && crossData.status === 'measured';
        const rows = crossData && Array.isArray(crossData.items)
          ? crossData.items
          : [
              { fault: '零点漂移（变送器微调零位螺钉）', sim_s: '【待实测】', real_s: '【待实测】', diff: '【待实测】', tol: '≤20%', reason: '接入真实采集链路后核算' },
              { fault: '数据冻结（断开写值通路/锁定寄存器）', sim_s: '【待实测】', real_s: '【待实测】', diff: '【待实测】', tol: '≤20%', reason: '接入真实采集链路后核算' },
              { fault: '干扰受扰（喷雾/加热/遮挡）', sim_s: '【待实测】', real_s: '【待实测】', diff: '【待实测】', tol: '≤20%', reason: '接入真实采集链路后核算' },
            ];
        dom.modalBody.innerHTML = `
          <div class="demo-banner${isCrossMeasured ? ' live-kernel' : ''}">${isCrossMeasured ? '已加载仿真—实物对照实测数据（data/cross-verify.json）' : '【演示占位模板】环节三对照结论须由现场实物实验产生，不可取自仿真结果（方案 6.2）。'}</div>
          <table class="report-table">
            <thead><tr><th>故障类别（实物手法）</th><th>仿真预测时延</th><th>实物实测时延</th><th>偏差</th><th>容差要求</th><th>偏差归因</th></tr></thead>
            <tbody>
              ${rows
                .map(
                  (r) => `<tr><td>${escapeHtml(r.fault)}</td><td>${escapeHtml(r.sim_s)}</td><td>${escapeHtml(r.real_s)}</td><td>${escapeHtml(r.diff)}</td><td>${escapeHtml(r.tol)}</td><td>${escapeHtml(r.reason)}</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
        `;
      } else {
        dom.modalBody.innerHTML = `
          <div class="demo-banner live-kernel">依据《2026 年世界职业院校技能大赛实施方案》与备赛方案表 26 如实划分自主开发边界：</div>
          <table class="report-table">
            <thead><tr><th>模块</th><th>自主程度</th><th>说明与归属</th></tr></thead>
            <tbody>
              <tr><td>三维渲染引擎底座</td><td>开源工具（MIT）</td><td>Three.js r162 本地离线部署，仅作工具载体，不作创新点申报</td></tr>
              <tr><td>孪生体数据绑定与三态着色</td><td>参赛队自主开发</td><td>20测点点表模型、五区域场景补全、三态着色与证据包检查器、工单闭环看板</td></tr>
              <tr><td>共享故障用例库与通信协议</td><td>参赛队自主开发</td><td>scenarios/TC-01~TC-17 与 docs/sentinel/protocol.md，孪生/HIL/内核共用</td></tr>
              <tr><td>WebSocket 留痕中枢</td><td>参赛队自主开发</td><td>server.mjs 零依赖本地中枢，离线可用，留痕落盘 data/trace/*.jsonl</td></tr>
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
    if (dom.modalClose && dom.modal) {
      dom.modalClose.addEventListener('click', () => dom.modal.classList.add('hidden'));
    }
    dom.modalTabs.forEach((b) => {
      b.addEventListener('click', () => renderReportTab(b.dataset.reportTab));
    });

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
      if (dom.modal && !dom.modal.classList.contains('hidden') && currentReportTab === 'terminal') {
        renderReportTab('terminal');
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
            ? `<strong>${escapeHtml(pointId)} 数据不可信</strong> · 联动挂起，接管方：${escapeHtml(takeover || '人工')}`
            : `<strong>复核提示：${escapeHtml(pointId)} 判定为可疑</strong> · 联动转保守侧，请核对证据包`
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
      setTimeout(() => {
        if (toast.parentNode) toast.remove();
      }, 7000);
    }

    setDataSource('mock', false);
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
      showReviewToast,
      getSnapshot: buildTraceSnapshot,
    };
  }

  window.PortTwin.SentinelPanel = { createPanel };
})();
