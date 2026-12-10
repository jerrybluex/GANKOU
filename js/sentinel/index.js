/**
 * 电子哨兵总控集成模块
 * 串联：Points / Facilities / Markers / WebSocket Client / Mock Engine / Sentinel Panel
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  async function init({ scene, camera, controls, renderer, registry, hud }) {
    const PointsMod = window.PortTwin.SentinelPoints;
    const FacMod = window.PortTwin.SentinelFacilities;
    const MarkersMod = window.PortTwin.SentinelMarkers;
    const ClientMod = window.PortTwin.SentinelClient;
    const MockMod = window.PortTwin.SentinelMock;
    const PanelMod = window.PortTwin.SentinelPanel;

    if (!PointsMod || !FacMod || !MarkersMod || !ClientMod || !MockMod || !PanelMod) {
      return null;
    }

    // 1. 注册五区域机位预设，补齐变电所/泵房/廊道/闸口地磅低模
    PointsMod.registerCameraPresets();
    FacMod.buildFacilities(scene, registry);
    const scenarios = await PointsMod.loadScenarios();

    let mockEngine = null;
    let client = null;
    let panel = null;
    let markers = null;

    function handleInject(scenarioId, pointId) {
      const sc = scenarios.find((s) => s.id === scenarioId);
      const pid = pointId || (sc ? sc.default_point : 'YD-01.PM10');
      const runId = `RUN-${Date.now()}`;
      if (client) {
        client.send({
          type: 'inject',
          run_id: runId,
          scenario: scenarioId,
          point: pid,
          params: sc ? sc.inject : {},
        });
      }
      if (mockEngine && mockEngine.isEnabled()) {
        mockEngine.injectScenario(scenarioId, pid);
      }
      const pk = markers ? markers.getPickInfo(pid) : null;
      if (pk && hud && typeof hud.selectPick === 'function') {
        hud.selectPick(pk, true);
      }
    }

    function handleClearPoint(pointId) {
      if (client) {
        client.send({ type: 'clear', run_id: `CLR-${Date.now()}`, point: pointId });
      }
      if (mockEngine && mockEngine.isEnabled()) {
        mockEngine.clearPoint(pointId);
      }
    }

    function handleClearAll() {
      if (client) {
        client.send({ type: 'clear', run_id: `CLR-${Date.now()}`, point: '*' });
      }
      if (mockEngine && mockEngine.isEnabled()) {
        mockEngine.clearAll();
      }
    }

    // 2. 创建 20 个测点 3D 信标与空间标牌
    markers = MarkersMod.createMarkers({
      scene,
      camera,
      registry,
      markersLayer: document.getElementById('markers-layer'),
      onSelectPoint(pickInfo, doFly) {
        if (hud && typeof hud.selectPick === 'function') hud.selectPick(pickInfo, doFly);
      },
      onQuickInject(pointId) {
        const sc = scenarios.find((s) => s.default_point === pointId) || scenarios[0];
        handleInject(sc ? sc.id : 'TC-01', pointId);
      },
      onClearPoint: handleClearPoint,
    });

    // 3. 创建左侧哨兵看板与故障注入面板
    panel = PanelMod.createPanel({
      scenarios,
      markers,
      onInject: handleInject,
      onClearPoint: handleClearPoint,
      onClearAll: handleClearAll,
      onFocusZone(zoneId) {
        if (hud && typeof hud.setCameraPreset === 'function') hud.setCameraPreset(zoneId);
      },
      onFocusPoint(pointId) {
        const pk = markers.getPickInfo(pointId);
        if (pk && hud && typeof hud.selectPick === 'function') hud.selectPick(pk, true);
      },
      onWorkorderAdvance(wo) {
        if (wo.status === 'backfilled' && mockEngine && mockEngine.isEnabled()) {
          mockEngine.reviewBaseline(wo.point, wo.note);
        }
        if (client) {
          client.send({
            type: 'workorder',
            id: wo.id,
            point: wo.point,
            level: wo.level,
            status: wo.status,
            assignee: wo.assignee,
            note: wo.note,
          });
        }
      },
      onSimulateFlood(pointId) {
        if (mockEngine) mockEngine.simulateFlood(pointId);
      },
      onTriggerHint3(pointId) {
        if (mockEngine) mockEngine.triggerLevel3Hint(pointId);
      },
      onSwitchCondition() {
        if (mockEngine) mockEngine.switchCondition();
      },
      onOfflineStart() {
        if (mockEngine) mockEngine.startOfflineCache(10);
      },
      onOfflineRecover() {
        if (mockEngine) mockEngine.recoverAndReplay();
      },
    });

    window.addEventListener('sentinel:focus-zone', (e) => {
      const zoneId = e && e.detail ? e.detail.zoneId : null;
      if (zoneId && hud && typeof hud.setCameraPreset === 'function') {
        hud.setCameraPreset(zoneId);
      }
    });

    // 同步顶部"标牌"按钮
    const btnLabels = document.getElementById('btn-labels');
    if (btnLabels) {
      btnLabels.addEventListener('click', () => {
        setTimeout(() => {
          if (hud && hud.state) markers.setLabelsVisible(hud.state.showLabels);
        }, 0);
      });
    }

    function dispatchIncomingMessage(msg) {
      if (!msg || !msg.type) return;
      // 一旦收到外部真实内核消息，暂停本地 mock 判定避免覆盖真实判定
      if (msg.from === 'kernel' && mockEngine && mockEngine.isEnabled()) {
        mockEngine.setEnabled(false);
        panel.setDataSource('kernel', true);
      }

      if (msg.type === 'sample' && msg.point != null && msg.value != null) {
        markers.pushSample(msg.point, Number(msg.value), msg.aux);
      } else if (msg.type === 'verdict' && msg.point) {
        markers.setVerdict(msg.point, msg.conclusion, msg.evidence, msg.takeover, msg.activeScenario);
        panel.showReviewToast(msg.point, msg.conclusion, msg.takeover);
        panel.renderCountsAndReview();
      } else if (msg.type === 'alarm') {
        panel.pushAlarm(msg);
      } else if (msg.type === 'workorder') {
        panel.upsertWorkorder(msg);
      } else if (msg.type === 'link') {
        panel.updateLinkState(msg);
      } else if (msg.type === 'terminal') {
        panel.updateTerminalState(msg, msg.from === 'terminal');
      }
    }

    // 4. 启动内置演示判定内核
    mockEngine = MockMod.createMockEngine({
      scenarios,
      onSample: dispatchIncomingMessage,
      onVerdict: dispatchIncomingMessage,
      onAlarm: dispatchIncomingMessage,
      onWorkorder: dispatchIncomingMessage,
      onLink: dispatchIncomingMessage,
      onCondition(cond) {
        panel.updateConditionState(cond);
      },
      onTerminal(msg) {
        dispatchIncomingMessage(msg);
      },
    });
    mockEngine.start();

    // 5. 连接本地 WebSocket 中枢 (/ws)
    client = ClientMod.createClient({
      onMessage: dispatchIncomingMessage,
      onStatus({ connected, kernelOnline }) {
        panel.setDataSource(kernelOnline ? 'kernel' : 'mock', connected);
      },
    });

    function update(dt, elapsed) {
      if (markers) markers.update(dt, elapsed);
    }

    return {
      update,
      inject: handleInject,
      clearPoint: handleClearPoint,
      clearAll: handleClearAll,
      getMarkers: () => markers,
      getPanel: () => panel,
      getMock: () => mockEngine,
      getClient: () => client,
      getScenarios: () => scenarios,
    };
  }

  window.PortTwin.Sentinel = { init };
})();
