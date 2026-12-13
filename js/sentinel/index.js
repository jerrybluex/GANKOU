/**
 * 电子哨兵总控集成模块
 * 串联：Points / Facilities / Markers / Rover / WebSocket Client / Mock Engine / Sentinel Panel
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  async function init({ scene, camera, controls, renderer, registry, hud }) {
    const PointsMod = window.PortTwin.SentinelPoints;
    const FacMod = window.PortTwin.SentinelFacilities;
    const MarkersMod = window.PortTwin.SentinelMarkers;
    const RoverMod = window.PortTwin.SentinelRover;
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
    let rover = null;
    const livePointSet = new Set();

    function handleInject(scenarioId, pointId) {
      const sc = scenarios.find((s) => s.id === scenarioId);
      const pid = pointId || (sc ? sc.default_point : 'SS-01.TEMP');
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
      if (rover) rover.returnHome();
    }

    // 2. 创建 20 个测点 3D 信标与空间标牌 + 3D 宇树移动载具
    markers = MarkersMod.createMarkers({
      scene,
      camera,
      registry,
      markersLayer: document.getElementById('markers-layer'),
      onSelectPoint(pickInfo, doFly) {
        if (pickInfo && pickInfo.id && panel && typeof panel.setFlowTarget === 'function') {
          panel.setFlowTarget(pickInfo.id);
        }
        if (pickInfo && pickInfo.id && mockEngine && typeof mockEngine.setAiFocusPoint === 'function') {
          mockEngine.setAiFocusPoint(pickInfo.id);
        }
        if (hud && typeof hud.selectPick === 'function') hud.selectPick(pickInfo, doFly);
      },
      onQuickInject(pointId) {
        const sc = scenarios.find((s) => s.default_point === pointId) || scenarios[0];
        handleInject(sc ? sc.id : 'TC-01', pointId);
      },
      onClearPoint: handleClearPoint,
    });

    if (RoverMod && typeof RoverMod.createRover === 'function') {
      rover = RoverMod.createRover({
        scene,
        camera,
        registry,
        markersLayer: document.getElementById('markers-layer'),
        getPointPos(pointId) {
          const pt = PointsMod.POINT_MAP.get(pointId);
          return pt ? pt.pos : null;
        },
        onSelectRover(pickInfo) {
          if (pickInfo && hud && typeof hud.selectPick === 'function') hud.selectPick(pickInfo, true);
        },
      });
    }

    // 3. 创建左侧哨兵看板与双曲线对比弹窗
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
        if (panel && typeof panel.setFlowTarget === 'function') panel.setFlowTarget(pointId);
        if (mockEngine && typeof mockEngine.setAiFocusPoint === 'function') mockEngine.setAiFocusPoint(pointId);
        const pk = markers.getPickInfo(pointId);
        if (pk && hud && typeof hud.selectPick === 'function') hud.selectPick(pk, true);
      },
      onFlowTargetChange(pointId) {
        if (mockEngine && typeof mockEngine.setAiFocusPoint === 'function') mockEngine.setAiFocusPoint(pointId);
        const pk = markers.getPickInfo(pointId);
        if (pk && hud && typeof hud.selectPick === 'function') hud.selectPick(pk, true);
      },
      onFocusRover() {
        if (rover && hud && typeof hud.selectPick === 'function') {
          const pk = rover.getPickInfo();
          if (pk) hud.selectPick(pk, true);
        }
      },
      onWorkorderAdvance(wo) {
        if (wo.status === 'inspecting') {
          if (rover) {
            rover.dispatchTo(wo.point);
            if (hud && typeof hud.selectPick === 'function') {
              const pk = rover.getPickInfo();
              if (pk) hud.selectPick(pk, true);
            }
          }
          if (client) {
            client.send({
              type: 'mobile_cmd',
              dog_id: 'unitree-01',
              target_point: wo.point,
              action: 'start_sample',
              duration_s: 15,
            });
          }
          // 若无真实狗背 ESP32 在线，触发演示采样
          if ((!client || !client.hasMobile()) && mockEngine) {
            mockEngine.startMockMobileInspect(wo.point, true);
          }
        } else if (wo.status === 'closed') {
          if (rover) rover.returnHome();
          if (client) {
            client.send({
              type: 'mobile_cmd',
              dog_id: 'unitree-01',
              target_point: wo.point,
              action: 'return_home',
            });
          }
          if (mockEngine && mockEngine.isEnabled()) {
            mockEngine.reviewBaseline(wo.point, wo.note);
          }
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
      onFlowAction(stage, pointId) {
        const ptId = pointId || 'SS-01.TEMP';
        if (stage === 2) {
          const wo = panel.getActiveWorkorderFor(ptId);
          if (wo) {
            wo.status = 'dispatched';
            wo.assignee = '运维工程师';
            wo.note = '管理员已审证派单，准备机器狗核查';
            wo.updatedAt = Date.now();
            panel.upsertWorkorder(wo);
            if (client) {
              client.send({ type: 'workorder', id: wo.id, point: wo.point, level: wo.level, status: wo.status, assignee: wo.assignee, note: wo.note });
            }
          }
        } else if (stage === 3) {
          const wo = panel.getActiveWorkorderFor(ptId);
          if (wo) {
            wo.status = 'inspecting';
            wo.note = '调度宇树载具携便携基准盒现场采样 15s';
            wo.updatedAt = Date.now();
            panel.upsertWorkorder(wo);
            if (client) {
              client.send({ type: 'workorder', id: wo.id, point: wo.point, level: wo.level, status: wo.status, assignee: wo.assignee, note: wo.note });
            }
          }
          panel.openCompareModal(ptId);
          const targetPt = PointsMod.POINT_MAP.get(ptId);
          if (targetPt && hud && typeof hud.setCameraPreset === 'function') {
            hud.setCameraPreset(targetPt.zone);
          }
          if (rover) {
            rover.dispatchTo(ptId);
          }
          if (client && client.hasMobile()) {
            client.send({ type: 'mobile_cmd', dog_id: 'unitree-01', target_point: ptId, action: 'start_sample', duration_s: 15 });
          } else if (mockEngine) {
            mockEngine.startMockMobileInspect(ptId, true);
          }
        } else if (stage === 5) {
          const wo = panel.getActiveWorkorderFor(ptId);
          if (wo) {
            wo.status = 'closed';
            wo.note = '零位漂移校回，双曲线重合复测合格';
            wo.updatedAt = Date.now();
            panel.upsertWorkorder(wo);
            if (client) {
              client.send({ type: 'workorder', id: wo.id, point: wo.point, level: wo.level, status: wo.status, assignee: wo.assignee, note: wo.note });
            }
          }
          if (rover) rover.returnHome();
          if (mockEngine && mockEngine.isEnabled()) mockEngine.reviewBaseline(ptId, '复测重合闭环归档');
          panel.resetCompareState(ptId);
          panel.updateFlowStepper();
          panel.refreshDeviceCards();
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
        if (mockEngine) mockEngine.startOfflineCache(25);
      },
      onOfflineRecover() {
        if (mockEngine) mockEngine.recoverAndReplay();
      },
      onSimDrift(pointId) {
        const ptId = pointId || 'SS-01.TEMP';
        if (mockEngine) mockEngine.startMockDrift(ptId);
        const pk = markers.getPickInfo(ptId);
        if (pk && hud && typeof hud.selectPick === 'function') hud.selectPick(pk, true);
      },
      onSimMobile(pointId, isRealFault) {
        const targetPt = PointsMod.POINT_MAP.get(pointId);
        if (targetPt && hud && typeof hud.setCameraPreset === 'function') {
          hud.setCameraPreset(targetPt.zone);
        }
        if (rover) {
          rover.dispatchTo(pointId);
        }
        if (client && client.hasMobile()) {
          client.send({
            type: 'mobile_cmd',
            dog_id: 'unitree-01',
            target_point: pointId,
            action: 'start_sample',
            duration_s: 15,
          });
        } else if (mockEngine) {
          mockEngine.startMockMobileInspect(pointId, isRealFault !== false);
        }
      },
      onSimRepair(pointId) {
        if (mockEngine) mockEngine.startMockRepair(pointId);
      },
      onSimRealOver(pointId) {
        if (mockEngine) {
          mockEngine.startMockDrift(pointId);
          setTimeout(() => {
            if (rover) rover.dispatchTo(pointId);
            mockEngine.startMockMobileInspect(pointId, false);
          }, 3200);
        }
      },
      onCompareVerdict({ point, branch, delta, fixedVal, mobileVal }) {
        if (branch === 'sensor_fault') {
          const st = markers.getPointState(point);
          const ev = Object.assign({}, (st && st.evidence) || {}, {
            trigger_rules: ['L2.baseline_deviation', 'L3.mobile_cross_verify_fail'],
            channels: [point, 'unitree-01.MLX90614'],
            features: [{ name: '双曲线偏差 |Δ|', value: Number(delta.toFixed(1)), threshold: 5.0 }],
            confidence: 0.99,
            confidence_source: '机器狗物理跨源比对实锤',
            actions: ['联动回路挂起', '生成硬件维修工单'],
          });
          if (mockEngine && typeof mockEngine.confirmFaultUntrusted === 'function') {
            mockEngine.confirmFaultUntrusted(point);
          }
          markers.setVerdict(point, 'untrusted', ev, '人工', 'TC-01');
          panel.showReviewToast(point, 'untrusted', '人工');
          panel.renderCountsAndReview();
          panel.pushAlarm({
            id: `AL-DOG-${Date.now().toString().slice(-4)}`,
            level: 1,
            point,
            rule: 'L3.mobile_cross_verify_fail',
            text: `${point} 双曲线实锤偏差 ${delta.toFixed(1)}，升级一级不可信（固定=${fixedVal.toFixed(1)}, 基准=${mobileVal.toFixed(1)}）`,
            ts: Date.now(),
          });
        } else if (branch === 'recovered') {
          const ev = {
            trigger_rules: [],
            channels: [point, 'unitree-01.MLX90614'],
            features: [{ name: '复测残差 |Δ|', value: Number(delta.toFixed(1)), threshold: 2.0 }],
            confidence: 0.98,
            confidence_source: '人工维修后双曲线重合复测合格',
            actions: ['恢复正常上报与联动'],
          };
          markers.setVerdict(point, 'normal', ev, null, null);
          panel.renderCountsAndReview();
          if (rover) rover.returnHome();
        }
      },
    });

    window.addEventListener('sentinel:focus-zone', (e) => {
      const zoneId = e && e.detail ? e.detail.zoneId : null;
      if (zoneId && hud && typeof hud.setCameraPreset === 'function') {
        hud.setCameraPreset(zoneId);
      }
    });

    const btnLabels = document.getElementById('btn-labels');
    if (btnLabels) {
      btnLabels.addEventListener('click', () => {
        setTimeout(() => {
          if (hud && hud.state) {
            markers.setLabelsVisible(hud.state.showLabels);
            if (rover) rover.setLabelVisible(hud.state.showLabels);
          }
        }, 0);
      });
    }

    function dispatchIncomingMessage(msg) {
      if (!msg || !msg.type) return;

      // 按测点粒度接管（Per-Point Live Override）：保留其余背景测点动态运行
      const isLiveHardware = msg.from === 'terminal' || msg.from === 'kernel';
      if (isLiveHardware) {
        const ptId = msg.point;
        if (ptId) {
          livePointSet.add(ptId);
          if (mockEngine) mockEngine.markLivePoint(ptId);
        }
        panel.setDataSource('kernel', true, livePointSet.size);
      }

      if (msg.type === 'sample' && msg.point != null && msg.value != null) {
        const val = Number(msg.value);
        markers.pushSample(msg.point, val, msg.aux);
        panel.pushFixedSampleForCompare(msg.point, val);
        if (msg.point === 'SS-01.TEMP' || msg.point === 'YD-01.PM10' || msg.point === 'SS-03.PD') {
          panel.refreshDeviceCards();
        }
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
      } else if (msg.type === 'ai_status') {
        panel.updateAiStatus(msg);
      } else if (msg.type === 'mobile_sample') {
        panel.handleMobileSample(msg);
        if (rover) {
          if (msg.state === 'enroute') rover.dispatchTo(msg.target_point);
          else if (msg.state === 'sampling') rover.setSampling(true, msg.value, msg.target_point);
          else if (msg.state === 'done') rover.setSampling(false, msg.value, msg.target_point);
          else if (msg.state === 'idle') rover.returnHome();
        }
      }
    }

    // 4. 启动内置演示判定内核（与真实测点自动隔离）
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
      onAiStatus(msg) {
        dispatchIncomingMessage(msg);
      },
      onMobileSample(msg) {
        dispatchIncomingMessage(msg);
      },
      getRoverState: () => (rover ? rover.getState() : null),
    });
    mockEngine.start();

    // 5. 连接本地 WebSocket 中枢 (/ws)
    client = ClientMod.createClient({
      onMessage: dispatchIncomingMessage,
      onStatus({ connected, kernelOnline, terminalOnline }) {
        const isLive = kernelOnline || terminalOnline || livePointSet.size > 0;
        panel.setDataSource(isLive ? 'kernel' : 'mock', connected, livePointSet.size);
      },
    });

    function update(dt, elapsed) {
      if (markers) markers.update(dt, elapsed);
      if (rover) rover.update(dt, elapsed);
    }

    return {
      update,
      inject: handleInject,
      clearPoint: handleClearPoint,
      clearAll: handleClearAll,
      getMarkers: () => markers,
      getRover: () => rover,
      getPanel: () => panel,
      getMock: () => mockEngine,
      getClient: () => client,
      getScenarios: () => scenarios,
    };
  }

  window.PortTwin.Sentinel = { init };
})();
