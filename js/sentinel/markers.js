/**
 * 电子哨兵 · 测点三维信标、三态着色、空间投影标牌与判定证据包详情渲染
 * 注意：禁止在模块顶层直接访问 window.THREE。
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  const STATE_META = {
    normal: { label: '正常', colorHex: 0x22c55e, css: '#22c55e', interlock: '正常参与联动与统计' },
    suspect: { label: '可疑', colorHex: 0xf59e0b, css: '#f59e0b', interlock: '可信度降级 · 联动转保守侧' },
    untrusted: { label: '不可信', colorHex: 0xef4444, css: '#ef4444', interlock: '数据不可信 · 联动挂起' },
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(ts) {
    if (!ts) return '--';
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function formatValue(point, val, aux) {
    if (val == null || Number.isNaN(val)) return '--';
    if (point.signal === 'DI') {
      return Number(val) >= 0.5 ? '闭合(1)' : '断开(0)';
    }
    const r = point.range[1] - point.range[0];
    const digits = r <= 10 ? 2 : r <= 100 ? 1 : 0;
    const base = `${Number(val).toFixed(digits)} ${point.unit}`;
    return aux ? `${base} · ${aux}` : base;
  }

  function renderSparklineSvg(point, state) {
    const samples = state.history || [];
    const w = 252;
    const h = 58;
    const min = point.range[0];
    const max = point.range[1];
    const span = Math.max(1e-6, max - min);

    const nLo = point.normal[0];
    const nHi = point.normal[1];
    const yHi = h - ((nHi - min) / span) * (h - 8) - 4;
    const yLo = h - ((nLo - min) / span) * (h - 8) - 4;
    const bandY = Math.min(yHi, yLo);
    const bandH = Math.max(3, Math.abs(yLo - yHi));

    let pathD = '';
    if (samples.length > 0) {
      const step = samples.length > 1 ? w / (samples.length - 1) : w;
      pathD = samples
        .map((v, idx) => {
          const x = (idx * step).toFixed(1);
          const clamped = Math.max(min - span * 0.12, Math.min(max + span * 0.12, v));
          const norm = (clamped - min) / span;
          const y = Math.max(2, Math.min(h - 2, h - norm * (h - 8) - 4)).toFixed(1);
          return `${idx === 0 ? 'M' : 'L'}${x},${y}`;
        })
        .join(' ');
    }

    const stroke = (STATE_META[state.conclusion] || STATE_META.normal).css;
    return `
      <svg class="sentinel-spark" viewBox="0 0 ${w} ${h}" width="100%" height="${h}">
        <rect x="0" y="${bandY.toFixed(1)}" width="${w}" height="${bandH.toFixed(1)}" fill="rgba(34,197,94,0.13)" />
        <line x1="0" y1="${bandY.toFixed(1)}" x2="${w}" y2="${bandY.toFixed(1)}" stroke="rgba(34,197,94,0.35)" stroke-dasharray="3,3" stroke-width="1" />
        <line x1="0" y1="${(bandY + bandH).toFixed(1)}" x2="${w}" y2="${(bandY + bandH).toFixed(1)}" stroke="rgba(34,197,94,0.35)" stroke-dasharray="3,3" stroke-width="1" />
        ${pathD ? `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round" />` : ''}
      </svg>
    `;
  }

  function buildEvidenceHtml(point, st) {
    const meta = STATE_META[st.conclusion] || STATE_META.normal;
    const ev = st.evidence || {};
    const rules = Array.isArray(ev.trigger_rules) && ev.trigger_rules.length ? ev.trigger_rules.join(', ') : '无越限（L1-L4 全通过）';
    const channels = Array.isArray(ev.channels) && ev.channels.length ? ev.channels.join(', ') : point.id;
    const win = ev.window
      ? `${formatTime(ev.window.start)} ~ ${formatTime(ev.window.end)} / ${ev.window.samples || 0} 点`
      : `实时滑窗 / ${st.history.length} 点`;
    const featuresText =
      Array.isArray(ev.features) && ev.features.length
        ? ev.features.map((f) => `${f.name}=${f.value} (门限 ${f.threshold})`).join('；')
        : '所有特征处于自学习基线带内';
    const baseline = ev.baseline_version || 'slow-init-v1 / fast-init-v1';
    const condLabel = ev.condition ? `${ev.condition}${ev.baseline_frozen ? '（基线冻结中）' : '（在线学习）'}` : '白班·常态装卸';
    const conf = ev.confidence != null ? `${Number(ev.confidence).toFixed(2)} (${ev.confidence_source || '四层联合'})` : '0.98 (基线一致)';
    const actions = Array.isArray(ev.actions) && ev.actions.length ? ev.actions.join('；') : meta.interlock;
    const takeoverLine =
      st.conclusion === 'untrusted'
        ? `<div class="ev-takeover">接管方：<strong>${escapeHtml(st.takeover || point.backupPoint || '人工')}</strong></div>`
        : '';

    return `
      <div class="sentinel-insp-head">
        <span class="state-pill state-${st.conclusion}">${meta.label}</span>
        <span class="insp-live-val">${escapeHtml(formatValue(point, st.value, st.auxText))}</span>
      </div>
      <div class="sentinel-insp-meta">${escapeHtml(point.sensorType)} · ${escapeHtml(point.signal)} · 量程 ${point.range[0]}~${point.range[1]} ${escapeHtml(point.unit)}</div>
      <div class="sentinel-insp-interlock state-text-${st.conclusion}">${escapeHtml(meta.interlock)}</div>
      ${takeoverLine}
      <div class="spark-wrap">
        <div class="spark-caption"><span>实时采样波形（绿带：正常工况）</span><span>${st.activeScenario ? '注入:' + escapeHtml(st.activeScenario) : '常态运行'}</span></div>
        ${renderSparklineSvg(point, st)}
      </div>
      <div class="evidence-box">
        <div class="evidence-title">判定证据包（方案表9）</div>
        <div class="ev-row"><span>conclusion</span><code>${escapeHtml(st.conclusion)} (${meta.label})</code></div>
        <div class="ev-row"><span>trigger_rules</span><code>${escapeHtml(rules)}</code></div>
        <div class="ev-row"><span>channels</span><code>${escapeHtml(channels)}</code></div>
        <div class="ev-row"><span>window</span><code>${escapeHtml(win)}</code></div>
        <div class="ev-row"><span>features</span><code>${escapeHtml(featuresText)}</code></div>
        <div class="ev-row"><span>baseline_ver</span><code>${escapeHtml(baseline)}</code></div>
        <div class="ev-row"><span>condition</span><code>${escapeHtml(condLabel)}</code></div>
        <div class="ev-row"><span>confidence</span><code>${escapeHtml(conf)}</code></div>
        <div class="ev-row"><span>actions</span><code>${escapeHtml(actions)}</code></div>
      </div>
      <div class="sentinel-insp-note">${escapeHtml(point.installNote)}</div>
      <div class="sentinel-insp-btns">
        <button type="button" class="hud-btn hud-btn-solo" data-sentinel-act="quick-inject" data-point-id="${escapeHtml(point.id)}">快速注入测试</button>
        <button type="button" class="hud-btn hud-btn-solo" data-sentinel-act="clear-point" data-point-id="${escapeHtml(point.id)}">撤销并复归</button>
      </div>
    `;
  }

  function createMarkers({ scene, camera, registry, markersLayer, onSelectPoint, onQuickInject, onClearPoint }) {
    const THREE = window.THREE;
    const CONFIG = window.PortTwin.CONFIG;
    const { POINTS, ZONES, ZONE_MAP } = window.PortTwin.SentinelPoints;

    const beaconGroup = new THREE.Group();
    beaconGroup.name = 'SentinelBeacons';
    beaconGroup.userData.dynamic = true;
    scene.add(beaconGroup);

    const sphereGeo = new THREE.SphereGeometry(0.55, 14, 12);
    const haloGeo = new THREE.RingGeometry(1.15, 1.65, 24);
    haloGeo.rotateX(-Math.PI / 2);
    const hitGeo = new THREE.SphereGeometry(2.5, 8, 6);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    const pointEntries = new Map();
    const badgeList = [];
    let activeZoneFilter = 'all';
    let showAllNormalBadges = false;
    let labelsVisible = true;

    POINTS.forEach((pt) => {
      const wx = pt.pos[0];
      const wy = CONFIG.DECK_Y + pt.pos[1];
      const wz = pt.pos[2];

      const holder = new THREE.Group();
      holder.position.set(wx, wy, wz);
      holder.userData.dynamic = true;
      beaconGroup.add(holder);

      const orbMat = new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x22c55e,
        emissiveIntensity: 1.25,
        roughness: 0.25,
        metalness: 0.15,
      });
      const orb = new THREE.Mesh(sphereGeo, orbMat);
      holder.add(orb);

      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.position.y = -0.3;
      holder.add(halo);

      const hit = new THREE.Mesh(hitGeo, hitMat);
      holder.add(hit);

      const st = {
        id: pt.id,
        conclusion: 'normal',
        value: (pt.normal[0] + pt.normal[1]) * 0.5,
        auxText: '',
        history: [],
        evidence: null,
        takeover: pt.backupPoint || '人工',
        activeScenario: null,
        updatedAt: Date.now(),
        lastSig: '',
      };

      const zoneObj = ZONE_MAP.get(pt.zone);
      const pickInfo = {
        type: 'sentinel_point',
        id: pt.id,
        title: `${pt.id} · ${pt.name}`,
        subtitle: `${zoneObj ? zoneObj.name : pt.zone} · ${pt.sensorType}`,
        focusPoint: [wx, wy, wz],
        cameraOffset: [-22, 16, 26],
        getTelemetry() {
          return [];
        },
        renderInspector(containerEl, isTick) {
          if (!containerEl) return;
          const sig = `${pt.id}|${st.conclusion}|${Number(st.value).toFixed(2)}|${st.activeScenario || ''}|${st.updatedAt}`;
          if (isTick && containerEl.dataset.sentinelSig === sig) return;
          containerEl.dataset.sentinelSig = sig;
          containerEl.innerHTML = buildEvidenceHtml(pt, st);
        },
      };
      hit.userData.pickable = pickInfo;
      if (registry && Array.isArray(registry.pickables)) {
        registry.pickables.push(hit);
      }

      // 空间投影标牌
      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'marker-badge sentinel-badge state-normal';
      badge.textContent = `${pt.id} · ${formatValue(pt, st.value)}`;
      badge.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (typeof onSelectPoint === 'function') onSelectPoint(pickInfo, true);
      });
      if (markersLayer) markersLayer.appendChild(badge);

      const entry = {
        point: pt,
        state: st,
        holder,
        orb,
        orbMat,
        halo,
        haloMat,
        pickInfo,
        badge,
        worldPos: new THREE.Vector3(wx, wy + 1.1, wz),
      };
      pointEntries.set(pt.id, entry);
      badgeList.push(entry);
    });

    // 五个区域级导览标牌
    const zoneBadges = [];
    ZONES.forEach((z) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'marker-badge marker-zone sentinel-zone-badge';
      el.textContent = z.name;
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        window.dispatchEvent(new CustomEvent('sentinel:focus-zone', { detail: { zoneId: z.id } }));
      });
      if (markersLayer) markersLayer.appendChild(el);
      zoneBadges.push({
        zone: z,
        el,
        worldPos: new THREE.Vector3(z.badgePos[0], CONFIG.DECK_Y + z.badgePos[1], z.badgePos[2]),
      });
    });

    // 右侧检查器内部按钮事件委托（只绑一次，不随 0.2s 刷新丢监听）
    const inspRowsEl = document.getElementById('insp-rows');
    if (inspRowsEl) {
      inspRowsEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-sentinel-act]');
        if (!btn) return;
        const pid = btn.dataset.pointId;
        const act = btn.dataset.sentinelAct;
        if (act === 'quick-inject' && typeof onQuickInject === 'function') onQuickInject(pid);
        if (act === 'clear-point' && typeof onClearPoint === 'function') onClearPoint(pid);
      });
    }

    function applyStateVisual(entry) {
      const st = entry.state;
      const meta = STATE_META[st.conclusion] || STATE_META.normal;
      entry.orbMat.color.setHex(meta.colorHex);
      entry.orbMat.emissive.setHex(meta.colorHex);
      entry.haloMat.color.setHex(meta.colorHex);

      entry.badge.className = `marker-badge sentinel-badge state-${st.conclusion}`;
      if (st.conclusion === 'untrusted') {
        const takeover = st.takeover || entry.point.backupPoint || '人工';
        entry.badge.textContent = `${entry.point.id} · 数据不可信 · 联动挂起 · 接管:${takeover}`;
      } else if (st.conclusion === 'suspect') {
        entry.badge.textContent = `${entry.point.id} · 可疑 · 待复核 (${formatValue(entry.point, st.value, st.auxText)})`;
      } else {
        entry.badge.textContent = `${entry.point.id} · ${formatValue(entry.point, st.value, st.auxText)}`;
      }
    }

    function pushSample(pointId, value, auxText) {
      const entry = pointEntries.get(pointId);
      if (!entry) return;
      entry.state.value = value;
      if (auxText !== undefined) entry.state.auxText = auxText;
      entry.state.history.push(value);
      if (entry.state.history.length > 40) entry.state.history.shift();
      entry.state.updatedAt = Date.now();
      applyStateVisual(entry);
    }

    function setVerdict(pointId, conclusion, evidence, takeover, activeScenario) {
      const entry = pointEntries.get(pointId);
      if (!entry) return;
      entry.state.conclusion = conclusion || 'normal';
      if (evidence !== undefined) entry.state.evidence = evidence;
      if (takeover !== undefined) entry.state.takeover = takeover;
      if (activeScenario !== undefined) entry.state.activeScenario = activeScenario;
      entry.state.updatedAt = Date.now();
      applyStateVisual(entry);
    }

    function setZoneFilter(zoneId) {
      activeZoneFilter = zoneId || 'all';
    }

    function setShowAllNormalBadges(v) {
      showAllNormalBadges = !!v;
    }

    function setLabelsVisible(v) {
      labelsVisible = !!v;
      badgeList.forEach((b) => {
        if (!labelsVisible) b.badge.style.display = 'none';
      });
      zoneBadges.forEach((zb) => {
        if (!labelsVisible) zb.el.style.display = 'none';
      });
    }

    const projVec = new THREE.Vector3();
    function update(dt, elapsed) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      badgeList.forEach((entry, idx) => {
        const st = entry.state;
        const matchZone = activeZoneFilter === 'all' || entry.point.zone === activeZoneFilter;
        entry.holder.visible = matchZone || st.conclusion !== 'normal';

        if (st.conclusion === 'untrusted') {
          const flash = 0.5 + 0.5 * Math.sin(elapsed * 9.5 + idx);
          const s = 1.35 + flash * 0.75;
          entry.halo.scale.set(s, 1, s);
          entry.haloMat.opacity = 0.45 + flash * 0.5;
          entry.orbMat.emissiveIntensity = 1.6 + flash * 1.4;
          entry.orb.scale.setScalar(1.25 + flash * 0.2);
        } else if (st.conclusion === 'suspect') {
          const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.2 + idx);
          const s = 1.15 + pulse * 0.45;
          entry.halo.scale.set(s, 1, s);
          entry.haloMat.opacity = 0.4 + pulse * 0.4;
          entry.orbMat.emissiveIntensity = 1.3 + pulse * 0.8;
          entry.orb.scale.setScalar(1.12);
        } else {
          entry.halo.scale.set(1, 1, 1);
          entry.haloMat.opacity = matchZone ? 0.48 : 0.2;
          entry.orbMat.emissiveIntensity = 0.95;
          entry.orb.scale.setScalar(1.0);
        }

        if (!labelsVisible) return;
        const dist = camera.position.distanceTo(entry.worldPos);
        const shouldShow =
          st.conclusion !== 'normal' ||
          showAllNormalBadges ||
          (activeZoneFilter !== 'all' && matchZone) ||
          dist < 165;

        if (!shouldShow) {
          entry.badge.style.display = 'none';
          return;
        }
        projVec.copy(entry.worldPos).project(camera);
        if (projVec.z < 1 && dist < 560 && Math.abs(projVec.x) < 1.04 && Math.abs(projVec.y) < 1.04) {
          const sx = (projVec.x * 0.5 + 0.5) * vw;
          const sy = (-projVec.y * 0.5 + 0.5) * vh;
          entry.badge.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
          entry.badge.style.display = 'block';
        } else {
          entry.badge.style.display = 'none';
        }
      });

      if (!labelsVisible) return;
      zoneBadges.forEach((zb) => {
        const dist = camera.position.distanceTo(zb.worldPos);
        projVec.copy(zb.worldPos).project(camera);
        if (projVec.z < 1 && dist < 820 && Math.abs(projVec.x) < 1.05 && Math.abs(projVec.y) < 1.05) {
          const sx = (projVec.x * 0.5 + 0.5) * vw;
          const sy = (-projVec.y * 0.5 + 0.5) * vh;
          zb.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
          zb.el.style.display = 'block';
        } else {
          zb.el.style.display = 'none';
        }
      });
    }

    function getPickInfo(pointId) {
      const e = pointEntries.get(pointId);
      return e ? e.pickInfo : null;
    }

    function getPointState(pointId) {
      const e = pointEntries.get(pointId);
      return e ? e.state : null;
    }

    function getSummaryCounts() {
      let normal = 0;
      let suspect = 0;
      let untrusted = 0;
      pointEntries.forEach((e) => {
        if (e.state.conclusion === 'untrusted') untrusted++;
        else if (e.state.conclusion === 'suspect') suspect++;
        else normal++;
      });
      return { normal, suspect, untrusted, total: pointEntries.size };
    }

    function getAllStates() {
      const out = [];
      pointEntries.forEach((e) => out.push({ point: e.point, state: e.state }));
      return out;
    }

    return {
      pushSample,
      setVerdict,
      setZoneFilter,
      setShowAllNormalBadges,
      setLabelsVisible,
      update,
      getPickInfo,
      getPointState,
      getSummaryCounts,
      getAllStates,
    };
  }

  window.PortTwin.SentinelMarkers = { createMarkers };
})();
