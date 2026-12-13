/**
 * 智慧港口孪生 HUD、射线拾取、3D 空间标签投影、平滑镜头飞行与快捷交互
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  function createHUD({
    scene,
    camera,
    controls,
    renderer,
    env,
    setBloomEnabled,
    setHighQuality,
    setQuality,
    hasComposer,
    hasGTAO,
    cranes,
    yard,
    traffic,
    registry,
  }) {
    const THREE = window.THREE;
    const CONFIG = window.PortTwin.CONFIG;

    const dom = {
      hudRoot: document.getElementById('hud-root'),
      markersLayer: document.getElementById('markers-layer'),
      simClock: document.getElementById('sim-clock'),
      fpsBadge: document.getElementById('fps-badge'),
      atmoGroup: document.getElementById('atmo-group'),
      btnPlay: document.getElementById('btn-play'),
      btnSpeed: document.getElementById('btn-speed'),
      btnQuality: document.getElementById('btn-quality'),
      btnBloom: document.getElementById('btn-bloom'),
      btnLabels: document.getElementById('btn-labels'),
      btnHud: document.getElementById('btn-hud'),
      kpiTeu: document.getElementById('kpi-teu'),
      kpiShips: document.getElementById('kpi-ships'),
      kpiCranes: document.getElementById('kpi-cranes'),
      kpiYardBar: document.getElementById('kpi-yard-bar'),
      kpiYardPct: document.getElementById('kpi-yard-pct'),
      quickStsList: document.getElementById('quick-sts-list'),
      quickShipList: document.getElementById('quick-ship-list'),
      eventLog: document.getElementById('event-log'),
      inspectorCard: document.getElementById('inspector-card'),
      inspTitle: document.getElementById('insp-title'),
      inspSubtitle: document.getElementById('insp-subtitle'),
      inspRows: document.getElementById('insp-rows'),
      inspFocus: document.getElementById('insp-focus'),
      inspToggle: document.getElementById('insp-toggle'),
      inspClose: document.getElementById('insp-close'),
      cameraDock: document.getElementById('camera-dock'),
      btnTour: document.getElementById('btn-tour'),
    };

    const state = {
      paused: false,
      simSpeed: 1,
      highQuality: !!hasComposer,
      bloom: !!hasComposer,
      showLabels: true,
      hudHidden: false,
      autoTour: false,
      atmosphere: 'day',
      totalTeu: 14820,
      simSeconds: 9 * 3600 + 42 * 60,
      selectedPick: null,
      followingPick: false,
    };

    if (dom.btnQuality && !hasComposer) {
      dom.btnQuality.classList.remove('active');
      dom.btnQuality.disabled = true;
      dom.btnQuality.textContent = '画质:标准';
    } else if (dom.btnQuality && !hasGTAO) {
      dom.btnQuality.textContent = '画质:高';
    }

    if (!hasComposer && dom.btnBloom) {
      dom.btnBloom.classList.remove('active');
      dom.btnBloom.disabled = true;
      dom.btnBloom.title = '后处理模块未启用';
    }

    // 3D 选中脉冲光环
    const ringGeo = new THREE.RingGeometry(8.5, 10.2, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const selectionRing = new THREE.Mesh(ringGeo, ringMat);
    selectionRing.visible = false;
    scene.add(selectionRing);

    let flyAnim = null;

    function flyTo(posArr, targetArr, fov, duration = 1.05) {
      flyAnim = {
        elapsed: 0,
        duration,
        startPos: camera.position.clone(),
        startTarget: controls.target.clone(),
        startFov: camera.fov,
        endPos: new THREE.Vector3(posArr[0], posArr[1], posArr[2]),
        endTarget: new THREE.Vector3(targetArr[0], targetArr[1], targetArr[2]),
        endFov: fov || 44,
      };
    }

    function setCameraPreset(key) {
      const preset = CONFIG.CAMERAS[key];
      if (!preset) return;
      state.followingPick = false;
      flyTo(preset.pos, preset.target, preset.fov, 1.1);

      dom.cameraDock.querySelectorAll('[data-cam]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.cam === key);
      });
    }

    controls.addEventListener('start', () => {
      flyAnim = null;
      state.followingPick = false;
    });

    // 顶部控制栏交互
    dom.atmoGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-atmo]');
      if (!btn) return;
      state.atmosphere = btn.dataset.atmo;
      env.setAtmosphere(state.atmosphere);
      dom.atmoGroup.querySelectorAll('[data-atmo]').forEach((b) => {
        b.classList.toggle('active', b.dataset.atmo === state.atmosphere);
      });
    });

    dom.btnPlay.addEventListener('click', () => {
      state.paused = !state.paused;
      dom.btnPlay.textContent = state.paused ? '▶ 继续' : '⏸ 暂停';
      dom.btnPlay.classList.toggle('active', state.paused);
    });

    const speedSteps = [1, 2, 4];
    dom.btnSpeed.addEventListener('click', () => {
      const idx = (speedSteps.indexOf(state.simSpeed) + 1) % speedSteps.length;
      state.simSpeed = speedSteps[idx];
      dom.btnSpeed.textContent = `${state.simSpeed}x`;
    });

    if (dom.btnQuality) {
      const QUALITY_CYCLE = ['ultra', 'balanced', 'fast'];
      const QUALITY_LABEL = { ultra: '极致', balanced: '均衡', fast: '流畅' };
      let qualityIndex = 0;
      dom.btnQuality.addEventListener('click', () => {
        if (!hasComposer) return;
        qualityIndex = (qualityIndex + 1) % QUALITY_CYCLE.length;
        const level = QUALITY_CYCLE[qualityIndex];
        dom.btnQuality.classList.toggle('active', level === 'ultra');
        dom.btnQuality.textContent = '画质:' + QUALITY_LABEL[level];
        if (typeof setQuality === 'function') {
          setQuality(level);
        }
      });
    }

    if (dom.btnBloom) {
      dom.btnBloom.addEventListener('click', () => {
        if (!hasComposer) return;
        state.bloom = !state.bloom;
        dom.btnBloom.classList.toggle('active', state.bloom);
        if (typeof setBloomEnabled === 'function') {
          setBloomEnabled(state.bloom);
        }
      });
    }

    dom.btnLabels.addEventListener('click', () => {
      state.showLabels = !state.showLabels;
      dom.btnLabels.classList.toggle('active', state.showLabels);
      dom.markersLayer.style.display = state.showLabels ? 'block' : 'none';
    });

    dom.btnHud.addEventListener('click', () => {
      state.hudHidden = !state.hudHidden;
      dom.hudRoot.classList.toggle('hud-collapsed', state.hudHidden);
      dom.btnHud.textContent = state.hudHidden ? '展开面板' : '收起面板';
    });

    dom.cameraDock.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cam]');
      if (!btn) return;
      setCameraPreset(btn.dataset.cam);
    });

    dom.btnTour.addEventListener('click', () => {
      state.autoTour = !state.autoTour;
      controls.autoRotate = state.autoTour;
      controls.autoRotateSpeed = 0.55;
      dom.btnTour.classList.toggle('active', state.autoTour);
    });

    function renderQuickLists() {
      dom.quickStsList.innerHTML = '';
      cranes.stsList.forEach((c) => {
        const chip = document.createElement('button');
        chip.className = 'quick-chip' + (c.state.active ? ' running' : '');
        chip.dataset.stsId = c.state.id;
        chip.innerHTML = `<span class="dot"></span><span>${c.state.id}</span>`;
        chip.addEventListener('click', () => selectPick(c.pickInfo, true));
        dom.quickStsList.appendChild(chip);
      });

      dom.quickShipList.innerHTML = '';
      CONFIG.DOCKED_SHIPS.forEach((s) => {
        const entry = registry.shipMap.get(s.id);
        if (!entry) return;
        const row = document.createElement('button');
        row.className = 'ship-chip';
        row.dataset.shipId = s.id;
        row.innerHTML = `<span class="ship-name">${s.name}</span><span class="berth-tag">${s.berth}</span>`;
        row.addEventListener('click', () => selectPick(entry.pickInfo, true));
        dom.quickShipList.appendChild(row);
      });
    }
    renderQuickLists();

    const markers = [];
    function initMarkers() {
      dom.markersLayer.innerHTML = '';
      cranes.stsList.forEach((c) => {
        const el = document.createElement('button');
        el.className = 'marker-badge marker-sts';
        el.textContent = c.state.id;
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          selectPick(c.pickInfo, true);
        });
        dom.markersLayer.appendChild(el);
        markers.push({
          el,
          getWorldPos: () => new THREE.Vector3(c.state.x, CONFIG.DECK_Y + 51.5, CONFIG.PIER.TRUCK_LANE_Z - 4),
          maxDist: 560,
        });
      });

      CONFIG.DOCKED_SHIPS.forEach((s) => {
        const entry = registry.shipMap.get(s.id);
        if (!entry) return;
        const el = document.createElement('button');
        el.className = 'marker-badge marker-ship';
        el.textContent = s.name;
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          selectPick(entry.pickInfo, true);
        });
        dom.markersLayer.appendChild(el);
        markers.push({
          el,
          shipEntry: entry,
          getWorldPos: () =>
            new THREE.Vector3(entry.group.position.x, entry.group.position.y + 19.8, entry.group.position.z),
          isVisible: () => entry.group.visible,
          maxDist: 640,
        });
      });

      const zoneLabels = [
        { text: 'A区西堆场', pos: [-145, CONFIG.DECK_Y + 20, 102] },
        { text: 'B区东堆场', pos: [78, CONFIG.DECK_Y + 20, 102] },
        { text: '东区散货/筒仓', pos: [275, CONFIG.DECK_Y + 39, 48] },
      ];
      zoneLabels.forEach((zl) => {
        const el = document.createElement('div');
        el.className = 'marker-badge marker-zone';
        el.textContent = zl.text;
        dom.markersLayer.appendChild(el);
        markers.push({
          el,
          worldPos: new THREE.Vector3(zl.pos[0], zl.pos[1], zl.pos[2]),
          maxDist: 750,
        });
      });
    }
    initMarkers();

    // Raycaster 鼠标点选
    const raycaster = new THREE.Raycaster();
    raycaster.layers.enable(1); // 车辆网格在 layer 1（水体反射跳过），点选仍要能命中它们
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    const canvasEl = renderer.domElement;

    canvasEl.addEventListener('pointerdown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
    });

    canvasEl.addEventListener('pointerup', (e) => {
      if (e.button !== 0) return;
      const moveDist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moveDist > 5) return;

      const rect = canvasEl.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(registry.pickables, true);
      if (hits.length > 0) {
        const pickInfo = hits[0].object.userData.pickable;
        if (pickInfo) {
          selectPick(pickInfo, false);
          return;
        }
      }
      clearSelection();
    });

    function selectPick(pickInfo, doFly) {
      state.selectedPick = pickInfo;
      dom.inspectorCard.classList.remove('hidden');
      dom.inspTitle.textContent = pickInfo.title;
      dom.inspSubtitle.textContent = pickInfo.subtitle;
      dom.inspToggle.style.display = typeof pickInfo.toggleActive === 'function' ? 'inline-flex' : 'none';
      dom.inspRows.dataset.sentinelSig = '';
      updateInspectorRows(false);

      if (doFly) {
        focusSelected();
      }
    }

    function clearSelection() {
      state.selectedPick = null;
      state.followingPick = false;
      selectionRing.visible = false;
      dom.inspectorCard.classList.add('hidden');
    }

    function focusSelected() {
      const p = state.selectedPick;
      if (!p) return;
      const fp = typeof p.getFocusPoint === 'function' ? p.getFocusPoint() : p.focusPoint;
      const off =
        typeof p.getCameraOffset === 'function' ? p.getCameraOffset() : p.cameraOffset || [-35, 24, 42];
      flyTo([fp[0] + off[0], fp[1] + off[1], fp[2] + off[2]], fp, 42, 0.9);
      if (p.type === 'truck' || p.type === 'sentinel_rover') {
        state.followingPick = true;
      }
    }

    dom.inspFocus.addEventListener('click', focusSelected);
    dom.inspClose.addEventListener('click', clearSelection);
    dom.inspToggle.addEventListener('click', () => {
      const p = state.selectedPick;
      if (!p || typeof p.toggleActive !== 'function') return;
      const nowActive = p.toggleActive();
      pushLog(`${p.id} ${nowActive ? '恢复自动装卸作业' : '已切换为远程停机待命'}`);
      refreshQuickChipStates();
      updateInspectorRows();
    });

    function refreshQuickChipStates() {
      dom.quickStsList.querySelectorAll('[data-sts-id]').forEach((chip) => {
        const c = registry.stsMap.get(chip.dataset.stsId);
        if (c) chip.classList.toggle('running', c.state.active);
      });
    }

    function updateInspectorRows(isTick) {
      const p = state.selectedPick;
      if (!p) return;
      if (typeof p.renderInspector === 'function') {
        p.renderInspector(dom.inspRows, !!isTick);
        return;
      }
      if (p.berth) {
        dom.inspTitle.textContent = p.berth.vesselName;
      }
      const rows = p.getTelemetry();
      dom.inspRows.innerHTML = rows
        .map((r) => `<div class="insp-row"><span class="k">${r.label}</span><span class="v">${r.value}</span></div>`)
        .join('');

      if (typeof p.toggleActive === 'function' && p.state) {
        dom.inspToggle.textContent = p.state.active ? '暂停该设备' : '启动作业';
      }
    }

    const logs = [
      'A104 岸桥完成 40ft 出口箱装船作业',
      '汉亚直航 02 靠泊 3# 泊位联检放行',
      'R207 场桥完成 B2 区翻箱调度',
    ];
    function renderLogs() {
      dom.eventLog.innerHTML = logs.map((t) => `<div class="log-item">${t}</div>`).join('');
    }
    function pushLog(msg) {
      const hh = String(Math.floor(state.simSeconds / 3600) % 24).padStart(2, '0');
      const mm = String(Math.floor((state.simSeconds % 3600) / 60)).padStart(2, '0');
      logs.unshift(`[${hh}:${mm}] ${msg}`);
      if (logs.length > 5) logs.length = 5;
      renderLogs();
    }
    renderLogs();

    function onCraneTransfer(craneState, actionLabel, targetName) {
      state.totalTeu += 2;
      const act = actionLabel || '装卸作业';
      const dst = targetName || craneState.containerNo;
      pushLog(`${craneState.id} ${act} ↔ ${dst} (+2 TEU)`);
    }

    function onPortEvent(msg) {
      if (msg) pushLog(msg);
    }

    const camKeys = ['overview', 'yard', 'substation', 'pumphouse', 'corridor', 'gate'];
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.key >= '1' && e.key <= '6') {
        setCameraPreset(camKeys[Number(e.key) - 1]);
      } else if (e.code === 'Space') {
        e.preventDefault();
        dom.btnPlay.click();
      } else if (e.key === 'h' || e.key === 'H') {
        dom.btnHud.click();
      } else if (e.key === 'Escape') {
        clearSelection();
      }
    });

    const yardPct = Math.min(95, Math.round((yard.totalBoxes / 6200) * 100));
    dom.kpiYardBar.style.width = `${yardPct}%`;
    dom.kpiYardPct.textContent = `${yardPct}% (${yard.totalBoxes} 箱)`;

    const projVec = new THREE.Vector3();
    let domTimer = 0;

    function update(dt, elapsed, fps) {
      if (flyAnim) {
        // 跟拍目标在飞行途中移动时，落点跟着目标走，落地即可无缝跟拍
        if (state.followingPick && state.selectedPick && typeof state.selectedPick.getFocusPoint === 'function') {
          const fp = state.selectedPick.getFocusPoint();
          flyAnim.endPos.x += fp[0] - flyAnim.endTarget.x;
          flyAnim.endPos.y += fp[1] - flyAnim.endTarget.y;
          flyAnim.endPos.z += fp[2] - flyAnim.endTarget.z;
          flyAnim.endTarget.set(fp[0], fp[1], fp[2]);
        }
        flyAnim.elapsed += dt;
        const rawT = Math.min(1, flyAnim.elapsed / flyAnim.duration);
        const ease = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

        camera.position.lerpVectors(flyAnim.startPos, flyAnim.endPos, ease);
        controls.target.lerpVectors(flyAnim.startTarget, flyAnim.endTarget, ease);
        camera.fov = THREE.MathUtils.lerp(flyAnim.startFov, flyAnim.endFov, ease);
        camera.updateProjectionMatrix();

        if (rawT >= 1) flyAnim = null;
      } else if (state.followingPick && state.selectedPick && typeof state.selectedPick.getFocusPoint === 'function') {
        const fp = state.selectedPick.getFocusPoint();
        const deltaX = fp[0] - controls.target.x;
        const deltaZ = fp[2] - controls.target.z;
        controls.target.set(fp[0], fp[1], fp[2]);
        camera.position.x += deltaX;
        camera.position.z += deltaZ;
        if (typeof state.selectedPick.getCameraOffset === 'function') {
          // 目标给出当前通视机位，镜头平滑贴过去（机位被遮挡时会自动换位）
          const off = state.selectedPick.getCameraOffset();
          const k = 1 - Math.exp(-dt * 3.5);
          camera.position.x += (fp[0] + off[0] - camera.position.x) * k;
          camera.position.y += (fp[1] + off[1] - camera.position.y) * k;
          camera.position.z += (fp[2] + off[2] - camera.position.z) * k;
        }
      }

      if (state.selectedPick) {
        const fp =
          typeof state.selectedPick.getFocusPoint === 'function'
            ? state.selectedPick.getFocusPoint()
            : state.selectedPick.focusPoint;
        const ringY =
          state.selectedPick.type === 'ship'
            ? CONFIG.WATER_Y + 0.35
            : state.selectedPick.type === 'sentinel_point'
            ? fp[1] - 0.3
            : CONFIG.DECK_Y + 0.18;
        selectionRing.visible = true;
        selectionRing.position.set(fp[0], ringY, fp[2]);
        const s =
          state.selectedPick.type === 'ship'
            ? 2.4
            : state.selectedPick.type === 'zone'
            ? 4.8
            : state.selectedPick.type === 'sentinel_point'
            ? 0.35
            : 1.05;
        const pulse = s * (1 + Math.sin(elapsed * 4.5) * 0.08);
        selectionRing.scale.set(pulse, 1, pulse);
      }

      if (state.showLabels) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        for (let i = 0; i < markers.length; i++) {
          const m = markers[i];
          if (typeof m.isVisible === 'function' && !m.isVisible()) {
            m.el.style.display = 'none';
            continue;
          }
          if (m.shipEntry && m.shipEntry.berth) {
            const b = m.shipEntry.berth;
            const cnt = b.getTotalBoxCount();
            const act = b.status === 'DOCKED'
              ? `${b.mission === 'UNLOAD' ? '卸' : '装'} ${cnt}/${b.fullCapacity}箱`
              : b.status === 'PREPARING_DEPART' || b.status === 'UNBERTHING' || b.status === 'SAILING_OUT'
              ? `${b.mission === 'UNLOAD' ? '卸空' : '装满'}离泊`
              : '进港靠泊';
            m.el.textContent = `${b.vesselName} · ${act}`;
          }
          const wp = typeof m.getWorldPos === 'function' ? m.getWorldPos() : m.worldPos;
          const dist = camera.position.distanceTo(wp);
          projVec.copy(wp).project(camera);
          const visible =
            projVec.z < 1 &&
            dist < m.maxDist &&
            projVec.x > -1.05 &&
            projVec.x < 1.05 &&
            projVec.y > -1.05 &&
            projVec.y < 1.05;
          if (visible) {
            const sx = (projVec.x * 0.5 + 0.5) * vw;
            const sy = (-projVec.y * 0.5 + 0.5) * vh;
            m.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
            m.el.style.opacity = dist > m.maxDist * 0.72 ? '0.45' : '1';
            m.el.style.display = 'block';
          } else {
            m.el.style.display = 'none';
          }
        }
      }

      if (!state.paused) {
        state.simSeconds += dt * state.simSpeed * 12;
      }

      domTimer += dt;
      if (domTimer >= 0.2) {
        domTimer = 0;
        const hh = String(Math.floor(state.simSeconds / 3600) % 24).padStart(2, '0');
        const mm = String(Math.floor((state.simSeconds % 3600) / 60)).padStart(2, '0');
        const ss = String(Math.floor(state.simSeconds % 60)).padStart(2, '0');
        dom.simClock.textContent = `${hh}:${mm}:${ss}`;
        dom.fpsBadge.textContent = `${fps} FPS`;
        dom.kpiTeu.textContent = state.totalTeu.toLocaleString();

        const activeSts = cranes.stsList.filter((c) => c.state.active).length;
        const transferCount = Array.isArray(cranes.transferRtgList)
          ? cranes.transferRtgList.filter((r) => r.state.active).length
          : 0;
        const activeRtg = cranes.rtgList.filter((r) => r.state.active).length + transferCount;
        const totalRtg = cranes.rtgList.length + (Array.isArray(cranes.transferRtgList) ? cranes.transferRtgList.length : 0);
        dom.kpiCranes.textContent = `${activeSts}/8 岸桥 · ${activeRtg}/${totalRtg} 场桥`;

        const dockedCount = Array.isArray(registry.berths)
          ? registry.berths.filter((b) => b.status === 'DOCKED' || b.status === 'PREPARING_DEPART').length
          : CONFIG.DOCKED_SHIPS.length;
        dom.kpiShips.textContent = `${dockedCount}/${CONFIG.DOCKED_SHIPS.length} 在泊 · ${traffic.riverShips.length} 江面`;

        dom.quickShipList.querySelectorAll('[data-ship-id]').forEach((row) => {
          const entry = registry.shipMap.get(row.dataset.shipId);
          if (!entry || !entry.berth) return;
          const b = entry.berth;
          const nameEl = row.querySelector('.ship-name');
          const tagEl = row.querySelector('.berth-tag');
          if (nameEl) nameEl.textContent = b.vesselName;
          if (tagEl) {
            const cnt = b.getTotalBoxCount();
            if (b.status === 'DOCKED') {
              tagEl.textContent = `${b.mission === 'UNLOAD' ? '卸船' : '装船'} ${cnt}/${b.fullCapacity}`;
            } else if (b.status === 'PREPARING_DEPART' || b.status === 'UNBERTHING' || b.status === 'SAILING_OUT') {
              tagEl.textContent = b.mission === 'UNLOAD' ? '卸空离泊' : '满载离泊';
            } else {
              tagEl.textContent = '新船进港';
            }
          }
        });

        if (state.selectedPick) {
          updateInspectorRows(true);
        }
      }
    }

    return {
      state,
      dom,
      flyTo,
      selectPick,
      clearSelection,
      setCameraPreset,
      onCraneTransfer,
      onPortEvent,
      update,
    };
  }

  window.PortTwin.HUD = { createHUD };
})();
