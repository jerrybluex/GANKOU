/**
 * 电子哨兵 · 五区域工业低模设施补全
 * 仅在现有港区空地增建：变电所、泵房、综合廊道、闸口地磅/道闸、堆场监测立杆与雾炮车
 * 静态几何最后调用 mergeStatic 控制 draw call。
 * 注意：禁止在模块顶层直接访问 window.THREE。
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  function buildFacilities(scene, registry) {
    const THREE = window.THREE;
    const CONFIG = window.PortTwin.CONFIG;
    const deckY = CONFIG.DECK_Y;

    const root = new THREE.Group();
    root.name = 'SentinelFacilities';
    scene.add(root);

    // 共享工业材质（贴合现有港口涂装风格）
    const padMat = new THREE.MeshStandardMaterial({ color: 0x7e8792, roughness: 0.88, metalness: 0.05 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xd6dce2, roughness: 0.62, metalness: 0.08 });
    const trimBlueMat = new THREE.MeshStandardMaterial({ color: 0x2a5f95, roughness: 0.44, metalness: 0.22 });
    const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x3b444f, roughness: 0.45, metalness: 0.72 });
    const pipeBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d70b8, roughness: 0.36, metalness: 0.42 });
    const pipeRedMat = new THREE.MeshStandardMaterial({ color: 0xb93429, roughness: 0.38, metalness: 0.38 });
    const tankBodyMat = new THREE.MeshStandardMaterial({ color: 0xe4e9ef, roughness: 0.42, metalness: 0.28 });
    const cautionMat = new THREE.MeshStandardMaterial({ color: 0xe5a21a, roughness: 0.48, metalness: 0.15 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.75 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45, metalness: 0.1 });
    const barrierRedMat = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.4, metalness: 0.2 });
    const winMat = new THREE.MeshStandardMaterial({
      color: 0x204568,
      roughness: 0.14,
      metalness: 0.82,
      emissive: 0xffdf9e,
      emissiveIntensity: 0.0,
    });
    if (registry && Array.isArray(registry.nightEmissives)) {
      registry.nightEmissives.push({ mat: winMat, dayIntensity: 0.0, nightIntensity: 0.85 });
    }

    function addBox(parent, w, h, d, x, y, z, mat, cast = true) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    }

    function addCyl(parent, rTop, rBot, h, seg, x, y, z, mat, cast = true) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    }

    const UP_AXIS = new THREE.Vector3(0, 1, 0);
    const PI_X_AXIS = new THREE.Vector3(1, 0, 0);

    function orientAlongSegment(mesh, p1, p2) {
      const v1 = new THREE.Vector3(p1[0], p1[1], p1[2]);
      const v2 = new THREE.Vector3(p2[0], p2[1], p2[2]);
      const delta = new THREE.Vector3().subVectors(v2, v1);
      const len = delta.length();
      if (len < 1e-4) return 0;
      mesh.position.addVectors(v1, v2).multiplyScalar(0.5);
      const dir = delta.multiplyScalar(1 / len);
      if (dir.y < -0.9999) {
        mesh.quaternion.setFromAxisAngle(PI_X_AXIS, Math.PI);
      } else if (dir.y < 0.9999) {
        mesh.quaternion.setFromUnitVectors(UP_AXIS, dir);
      }
      return len;
    }

    function addStrut(parent, p1, p2, w, d, mat, cast = true) {
      const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
      if (len < 1e-4) return null;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, d), mat);
      orientAlongSegment(m, p1, p2);
      m.castShadow = cast;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    }

    function addPipe(parent, p1, p2, r, seg, mat, cast = true) {
      const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
      if (len < 1e-4) return null;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
      orientAlongSegment(m, p1, p2);
      m.castShadow = cast;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    }

    function makeSafeCanvasTex(w, h, drawFn, repeatX = 1, repeatY = 1) {
      if (typeof document === 'undefined' || !document.createElement) return null;
      const canvas = document.createElement('canvas');
      if (!canvas || typeof canvas.getContext !== 'function') return null;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      drawFn(ctx, w, h);
      const tex = new THREE.CanvasTexture(canvas);
      if (repeatX !== 1 || repeatY !== 1) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    }

    // ---------------------------------------------------------
    // 1. 变电所 (X=0, Z=201, 占地 30m x 18m)
    // ---------------------------------------------------------
    const sub = new THREE.Group();
    sub.name = 'Facility_Substation';
    sub.position.set(0, deckY, 201);
    root.add(sub);

    addBox(sub, 30, 0.35, 18, 0, 0.175, 0, padMat, false);
    // 配电室主体（东侧）
    addBox(sub, 12.5, 6.2, 11, 6.5, 3.45, 0, wallMat);
    addBox(sub, 13.1, 0.7, 11.6, 6.5, 6.75, 0, trimBlueMat);
    // 配电室百叶门与开关柜观测窗
    addBox(sub, 0.25, 3.6, 3.4, 12.8, 2.2, -1.8, darkSteelMat, false);
    addBox(sub, 0.25, 3.6, 3.4, 12.8, 2.2, 2.4, darkSteelMat, false);
    addBox(sub, 7.6, 1.3, 0.2, 6.5, 4.4, 5.55, winMat, false);
    // 2台室外油浸主变压器（西侧）
    [-9.2, -3.6].forEach((tx) => {
      addBox(sub, 3.8, 0.4, 4.4, tx, 0.55, -1.5, padMat, false);
      addBox(sub, 2.8, 3.0, 3.2, tx, 2.25, -1.5, darkSteelMat);
      // 散热片
      for (let f = -1.1; f <= 1.1; f += 0.55) {
        addBox(sub, 3.3, 2.2, 0.14, tx, 2.2, -1.5 + f, darkSteelMat, false);
      }
      // 油枕 + 高压瓷套管
      const cons = addCyl(sub, 0.45, 0.45, 2.4, 10, tx, 4.1, -1.5, darkSteelMat, false);
      cons.rotation.z = Math.PI / 2;
      [-0.7, 0, 0.7].forEach((bx) => {
        addCyl(sub, 0.13, 0.16, 1.1, 8, tx + bx, 4.2, -0.5, whiteMat, false);
      });
    });
    // 门型构架 + 黄黑安全围栏
    [-11.5, -1.2].forEach((px) => {
      addBox(sub, 0.38, 7.5, 0.38, px, 4.1, -5.8, poleMat);
    });
    addBox(sub, 11.4, 0.35, 0.35, -6.35, 7.4, -5.8, poleMat);
    addBox(sub, 29.4, 0.9, 0.14, 0, 0.8, 8.7, cautionMat, false);
    addBox(sub, 29.4, 0.9, 0.14, 0, 0.8, -8.7, cautionMat, false);
    addBox(sub, 0.14, 0.9, 17.4, -14.7, 0.8, 0, cautionMat, false);
    // 互感器计量柜（SS-04.ELEC 所在）
    addBox(sub, 2.2, 3.2, 1.6, -2.5, 1.95, 4.2, darkSteelMat);
    addBox(sub, 2.3, 0.35, 1.7, -2.5, 3.65, 4.2, trimBlueMat, false);

    // ---------------------------------------------------------
    // 2. 泵房 (X=284, Z=188, 占地 34m x 20m)
    // ---------------------------------------------------------
    const pump = new THREE.Group();
    pump.name = 'Facility_PumpHouse';
    pump.position.set(284, deckY, 188);
    root.add(pump);

    addBox(pump, 34, 0.35, 20, 0, 0.175, 0, padMat, false);
    // 泵房厂房（西侧）
    addBox(pump, 15, 5.8, 12, -6.5, 3.25, 0, wallMat);
    addBox(pump, 15.8, 0.75, 12.8, -6.5, 6.45, 0, trimBlueMat);
    addBox(pump, 4.2, 3.8, 0.25, -8.5, 2.25, 6.05, darkSteelMat, false);
    addBox(pump, 9.5, 1.4, 0.2, -5.0, 4.3, 6.05, winMat, false);
    // 2座立式高位蓄水罐（东侧）
    [6.5, 12.2].forEach((cx) => {
      addCyl(pump, 2.7, 2.7, 8.4, 16, cx, 4.55, -2.2, tankBodyMat);
      addCyl(pump, 2.85, 2.85, 0.55, 16, cx, 8.9, -2.2, trimBlueMat, false);
      // 液位视窗条
      addBox(pump, 0.32, 6.2, 0.25, cx, 4.5, 0.55, pipeBlueMat, false);
    });
    // 室外供水主管与消防管道 + 离心泵
    const mainPipe = addCyl(pump, 0.35, 0.35, 16, 10, -1, 1.4, -7.2, pipeBlueMat);
    mainPipe.rotation.z = Math.PI / 2;
    const firePipe = addCyl(pump, 0.26, 0.26, 14, 10, -2, 1.1, 7.2, pipeRedMat);
    firePipe.rotation.z = Math.PI / 2;
    [-6.5, -2.5, 1.5].forEach((vx) => {
      addBox(pump, 1.6, 1.1, 1.4, vx, 0.9, 4.2, pipeBlueMat);
      addCyl(pump, 0.45, 0.45, 0.25, 10, vx, 1.85, 4.2, pipeRedMat, false);
    });

    // ---------------------------------------------------------
    // 3. 综合廊道 (X=284, Z=86) 现代化封闭钢桁架皮带廊道综合体
    // ---------------------------------------------------------
    const corr = new THREE.Group();
    corr.name = 'Facility_Corridor';
    corr.position.set(284, deckY, 86);
    root.add(corr);

    function buildCorridorComplex(parent) {
      const Textures = window.PortTwin.Textures || null;

      // 3.1 程序化贴图与专用 PBR 材质（带无 Canvas 上下文兜底）
      const corrugatedTex = makeSafeCanvasTex(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#dde4ec';
        ctx.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 16) {
          ctx.fillStyle = '#edf2f7';
          ctx.fillRect(x, 0, 5, h);
          ctx.fillStyle = '#bcc6d2';
          ctx.fillRect(x + 8, 0, 4, h);
        }
        // 水平钢板搭接缝与沿海轻度风化压边
        ctx.fillStyle = 'rgba(72, 86, 102, 0.25)';
        ctx.fillRect(0, 126, w, 3);
        ctx.fillRect(0, 248, w, 8);
      }, 6, 1);

      const corridorSignTex = makeSafeCanvasTex(1024, 128, (ctx, w, h) => {
        ctx.fillStyle = '#1b4d80';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#eab308';
        ctx.fillRect(0, 8, w, 6);
        ctx.fillStyle = '#0f3358';
        ctx.fillRect(0, h - 14, w, 14);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 34px "Microsoft YaHei", "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('散货封闭综合廊道 · 1#皮带栈桥   |   ENCLOSED CONVEYOR GALLERY', w * 0.5, 62);
        // 分段刻度线
        ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
        for (let x = 36; x < w; x += 72) {
          ctx.fillRect(x, 18, 2, 16);
          ctx.fillRect(x, h - 34, 2, 16);
        }
      });

      const louverTex = makeSafeCanvasTex(128, 128, (ctx, w, h) => {
        ctx.fillStyle = '#313a45';
        ctx.fillRect(0, 0, w, h);
        for (let y = 8; y < h - 6; y += 12) {
          ctx.fillStyle = '#1a2028';
          ctx.fillRect(6, y, w - 12, 5);
          ctx.fillStyle = '#627080';
          ctx.fillRect(6, y + 5, w - 12, 3);
        }
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, w - 4, h - 4);
      });

      const gratingTex = makeSafeCanvasTex(128, 128, (ctx, w, h) => {
        ctx.fillStyle = '#505c69';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#8b97a6';
        for (let i = 0; i < w; i += 16) ctx.fillRect(i, 0, 3, h);
        for (let j = 0; j < h; j += 16) ctx.fillRect(0, j, w, 3);
      }, 16, 1);

      const steelPbr = Textures && typeof Textures.createSteelPBR === 'function' ? Textures.createSteelPBR() : null;
      const chevronTex = Textures && typeof Textures.createChevronTexture === 'function' ? Textures.createChevronTexture() : null;

      const corrCladMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        map: corrugatedTex || null,
        roughness: 0.52,
        metalness: 0.24,
      });
      const corrRoofMat = new THREE.MeshStandardMaterial({ color: 0x55687c, roughness: 0.44, metalness: 0.35 });
      const signBandMat = new THREE.MeshStandardMaterial({
        color: corridorSignTex ? 0xffffff : 0x1b4d80,
        map: corridorSignTex || null,
        roughness: 0.42,
        metalness: 0.22,
      });
      const louverMat = new THREE.MeshStandardMaterial({
        color: louverTex ? 0xffffff : 0x3b444f,
        map: louverTex || null,
        roughness: 0.55,
        metalness: 0.45,
      });
      const gratingMat = new THREE.MeshStandardMaterial({
        color: gratingTex ? 0xffffff : 0x6d7987,
        map: gratingTex || null,
        roughness: 0.48,
        metalness: 0.58,
      });
      const trussSteelMat = new THREE.MeshStandardMaterial({
        color: 0x34404d,
        normalMap: steelPbr ? steelPbr.normalMap : null,
        roughnessMap: steelPbr ? steelPbr.roughnessMap : null,
        roughness: 0.42,
        metalness: 0.68,
      });
      const galvSteelMat = new THREE.MeshStandardMaterial({ color: 0x9aa7b5, roughness: 0.36, metalness: 0.72 });
      const safetyYellowMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.42, metalness: 0.18 });
      const chevronMat = new THREE.MeshStandardMaterial({
        color: chevronTex ? 0xffffff : 0xe5a21a,
        map: chevronTex || null,
        roughness: 0.48,
        metalness: 0.15,
      });
      const beltMat = new THREE.MeshStandardMaterial({ color: 0x1e2329, roughness: 0.85, metalness: 0.08 });
      const cargoMat = new THREE.MeshStandardMaterial({ color: 0x4b433b, roughness: 0.94, metalness: 0.02 });
      const corrGlassMat = new THREE.MeshStandardMaterial({
        color: 0x1e4468,
        roughness: 0.12,
        metalness: 0.78,
        transparent: true,
        opacity: 0.44,
        emissive: 0xffd896,
        emissiveIntensity: 0.0,
      });
      const interiorLedMat = new THREE.MeshStandardMaterial({
        color: 0xfff3d1,
        emissive: 0xffdf9a,
        emissiveIntensity: 0.35,
        roughness: 0.25,
      });
      const beaconRedMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xff2a2a,
        emissiveIntensity: 0.4,
        roughness: 0.2,
      });
      if (registry && Array.isArray(registry.nightEmissives)) {
        registry.nightEmissives.push(
          { mat: corrGlassMat, dayIntensity: 0.0, nightIntensity: 0.45 },
          { mat: interiorLedMat, dayIntensity: 0.35, nightIntensity: 1.5 },
          { mat: beaconRedMat, dayIntensity: 0.4, nightIntensity: 2.0 }
        );
      }

      // 3.2 场地混凝土检修地坪、排水篦子与 3 座门式钢支架
      const concPbr = Textures && typeof Textures.createConcretePBR === 'function' ? Textures.createConcretePBR() : null;
      let corrApronMat = padMat;
      if (concPbr && concPbr.map) {
        const tileM = concPbr.metersPerTile || 16;
        const cMap = concPbr.map.clone();
        const cNorm = concPbr.normalMap ? concPbr.normalMap.clone() : null;
        const cRough = concPbr.roughnessMap ? concPbr.roughnessMap.clone() : null;
        [cMap, cNorm, cRough].forEach((t) => {
          if (!t) return;
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(68 / tileM, 15 / tileM);
          t.needsUpdate = true;
        });
        corrApronMat = new THREE.MeshStandardMaterial({
          color: 0xa0a39f,
          map: cMap,
          normalMap: cNorm || undefined,
          roughnessMap: cRough || undefined,
          roughness: 0.93,
          metalness: 0.04,
        });
      }
      addBox(parent, 68, 0.24, 15, -1.5, 0.12, 0, corrApronMat, false);
      // 路缘石与巡检通道标线
      [-7.4, 7.4].forEach((cz) => {
        addBox(parent, 68.2, 0.26, 0.28, -1.5, 0.18, cz, galvSteelMat, false);
      });
      addBox(parent, 62, 0.03, 0.48, -1.5, 0.255, 0, gratingMat, false);
      [-5.6, 5.6].forEach((lz) => {
        addBox(parent, 64, 0.02, 0.18, -1.5, 0.25, lz, cautionMat, false);
      });

      function addPortalBent(bx) {
        [-2.95, 2.95].forEach((pz) => {
          // 台阶式混凝土防撞底座 + 黄黑警示带 + 地脚钢板
          addBox(parent, 1.5, 0.45, 1.5, bx, 0.36, pz, padMat, false);
          addBox(parent, 1.15, 0.95, 1.15, bx, 0.98, pz, padMat);
          addBox(parent, 1.2, 0.32, 1.2, bx, 0.98, pz, chevronMat, false);
          addBox(parent, 0.72, 0.1, 0.72, bx, 1.48, pz, trussSteelMat, false);
        });
        // 微倾重型 H 钢柱 + 顶横梁 + 横向 X 交叉斜撑
        addStrut(parent, [bx, 1.52, -2.95], [bx, 3.95, -2.45], 0.32, 0.32, trussSteelMat);
        addStrut(parent, [bx, 1.52, 2.95], [bx, 3.95, 2.45], 0.32, 0.32, trussSteelMat);
        addBox(parent, 0.36, 0.38, 5.5, bx, 3.95, 0, trussSteelMat);
        addStrut(parent, [bx, 1.68, -2.85], [bx, 3.85, 2.38], 0.14, 0.14, trussSteelMat, false);
        addStrut(parent, [bx, 1.68, 2.85], [bx, 3.85, -2.38], 0.14, 0.14, trussSteelMat, false);
        // 纵桥向两侧八字腋撑
        [-2.45, 2.45].forEach((bz) => {
          addStrut(parent, [bx, 2.85, bz], [bx - 1.35, 3.98, bz], 0.14, 0.14, trussSteelMat, false);
          addStrut(parent, [bx, 2.85, bz], [bx + 1.35, 3.98, bz], 0.14, 0.14, trussSteelMat, false);
        });
      }
      [-15.5, -1.5, 12.5].forEach(addPortalBent);

      // 3.3 51.8m 主封闭华伦式钢桁架皮带廊道 (X ∈ [-27.3, +24.5], 14 个 3.7m 节间)
      const X0 = -27.3;
      const BAY = 3.7;
      const BAYS = 14;
      const X_END = X0 + BAY * BAYS; // +24.5
      const X_MID = (X0 + X_END) * 0.5; // -1.4
      const SPAN = X_END - X0; // 51.8
      const Y_BOT = 4.08;
      const Y_TOP = 7.02;
      const Z_TRUSS = 2.74;

      // 上下主弦杆
      [-Z_TRUSS, Z_TRUSS].forEach((tz) => {
        addBox(parent, SPAN + 0.3, 0.24, 0.24, X_MID, Y_BOT, tz, trussSteelMat);
        addBox(parent, SPAN + 0.3, 0.24, 0.24, X_MID, Y_TOP, tz, trussSteelMat);
      });

      // 竖腹杆、横梁与华伦式斜腹杆
      for (let i = 0; i <= BAYS; i++) {
        const vx = X0 + i * BAY;
        [-Z_TRUSS, Z_TRUSS].forEach((tz) => {
          addBox(parent, 0.18, Y_TOP - Y_BOT, 0.18, vx, (Y_BOT + Y_TOP) * 0.5, tz, trussSteelMat, false);
        });
        addBox(parent, 0.22, 0.24, Z_TRUSS * 2, vx, 3.96, 0, trussSteelMat, false);

        if (i < BAYS) {
          const nx = vx + BAY;
          // 底面水平 X 风撑
          addStrut(parent, [vx, 3.96, -2.55], [nx, 3.96, 2.55], 0.1, 0.1, trussSteelMat, false);
          addStrut(parent, [vx, 3.96, 2.55], [nx, 3.96, -2.55], 0.1, 0.1, trussSteelMat, false);

          // 北侧完整华伦斜撑
          if (i % 2 === 0) {
            addStrut(parent, [vx, Y_BOT, -Z_TRUSS], [nx, Y_TOP, -Z_TRUSS], 0.16, 0.16, trussSteelMat, false);
          } else {
            addStrut(parent, [vx, Y_TOP, -Z_TRUSS], [nx, Y_BOT, -Z_TRUSS], 0.16, 0.16, trussSteelMat, false);
          }

          // 南侧华伦斜撑（第 0 节间预留给 CR-03.DOOR 防爆安全门门洞框，避免斜杆穿门）
          if (i === 0) {
            addBox(parent, 0.18, 2.6, 0.18, -26.85, 5.2, Z_TRUSS, trussSteelMat, false);
            addBox(parent, 0.18, 2.6, 0.18, -25.1, 5.2, Z_TRUSS, trussSteelMat, false);
            addBox(parent, 2.0, 0.2, 0.2, -25.98, 6.45, Z_TRUSS, trussSteelMat, false);
          } else if (i % 2 === 0) {
            addStrut(parent, [vx, Y_BOT, Z_TRUSS], [nx, Y_TOP, Z_TRUSS], 0.16, 0.16, trussSteelMat, false);
          } else {
            addStrut(parent, [vx, Y_TOP, Z_TRUSS], [nx, Y_BOT, Z_TRUSS], 0.16, 0.16, trussSteelMat, false);
          }
        }
      }

      // 围护底板、下墙裙、上下装饰带、双坡屋面
      addBox(parent, SPAN, 0.2, 5.3, X_MID, 4.1, 0, galvSteelMat);
      [-2.48, 2.48].forEach((wz) => {
        addBox(parent, SPAN, 1.15, 0.16, X_MID, 4.68, wz, corrCladMat);
      });
      // 上部海事蓝檐口与标牌带（y=6.35..7.05）
      addBox(parent, SPAN, 0.72, 0.18, X_MID, 6.7, 2.52, signBandMat);
      addBox(parent, SPAN, 0.72, 0.18, X_MID, 6.7, -2.52, trimBlueMat);
      // 端封板
      [-27.2, 24.4].forEach((ex) => {
        addBox(parent, 0.16, 2.95, 5.1, ex, 5.65, 0, corrCladMat, false);
      });

      // 南北通长半透明采光观察窗带（各仅 1 块透明玻璃降低透明批次数）
      [-2.46, 2.46].forEach((gz) => {
        addBox(parent, SPAN - 0.6, 1.06, 0.08, X_MID, 5.8, gz, corrGlassMat, false);
        addBox(parent, SPAN, 0.1, 0.24, X_MID, 5.25, gz, trussSteelMat, false);
        addBox(parent, SPAN, 0.1, 0.24, X_MID, 6.35, gz, trussSteelMat, false);
      });

      // 双坡立边咬合屋面（檐口 y=7.05, z=±2.88 -> 屋脊 y=7.72, z=0）
      const roofAngle = Math.atan2(0.67, 2.88);
      const roofSlopeW = 3.04;
      [-1, 1].forEach((side) => {
        const slopeGrp = new THREE.Group();
        slopeGrp.position.set(X_MID, 7.385, side * 1.44);
        slopeGrp.rotation.x = side * roofAngle;
        parent.add(slopeGrp);
        addBox(slopeGrp, SPAN + 0.5, 0.14, roofSlopeW, 0, 0, 0, corrRoofMat);
        for (let i = 0; i <= BAYS; i++) {
          const sx = -SPAN * 0.5 + i * BAY;
          addBox(slopeGrp, 0.08, 0.2, roofSlopeW, sx, 0.06, 0, galvSteelMat, false);
        }
      });
      addBox(parent, SPAN + 0.6, 0.16, 0.44, X_MID, 7.76, 0, trimBlueMat, false);

      // 内部可视皮带机、槽形托辊、散货流与 LED 照明灯带（透过窗带清晰可见）
      [-0.78, 0.78].forEach((bz) => {
        addBox(parent, SPAN - 1.0, 0.18, 0.1, X_MID, 5.15, bz, trussSteelMat, false);
      });
      addBox(parent, SPAN - 1.2, 0.14, 1.4, X_MID, 5.36, 0, beltMat, false);
      addBox(parent, SPAN - 1.8, 0.24, 0.96, X_MID, 5.52, 0, cargoMat, false);
      for (let rx = X0 + 1.8; rx < X_END - 0.8; rx += 3.7) {
        addBox(parent, 0.12, 0.95, 1.65, rx, 4.72, 0, galvSteelMat, false);
        addCyl(parent, 0.12, 0.12, 1.56, 8, rx, 5.24, 0, galvSteelMat, false).rotation.x = Math.PI / 2;
      }
      for (let lx = X0 + 2.2; lx < X_END - 1.2; lx += 4.2) {
        addBox(parent, 1.4, 0.08, 0.24, lx, 6.9, 0, interiorLedMat, false);
      }

      // 4 座屋顶防爆通风帽（避开测点）
      [-19.5, -7.0, 7.0, 19.5].forEach((vx) => {
        addBox(parent, 1.15, 0.28, 1.15, vx, 7.82, 0, galvSteelMat, false);
        addCyl(parent, 0.48, 0.48, 0.42, 10, vx, 8.12, 0, louverMat, false);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.78, 0.36, 12), corrRoofMat);
        cap.position.set(vx, 8.46, 0);
        parent.add(cap);
      });

      // 3 处屋脊哨兵传感器实体安装基座与接线盒（精确对齐 CR-01/02/04）
      [-14, 0, 14].forEach((sx) => {
        addBox(parent, 0.64, 0.22, 0.64, sx, 7.86, 0, galvSteelMat, false);
        addCyl(parent, 0.06, 0.08, 0.32, 8, sx, 8.05, 0, galvSteelMat, false);
        addBox(parent, 0.32, 0.28, 0.22, sx + 0.36, 7.96, 0.2, safetyYellowMat, false);
      });

      // 3.4 南侧悬挑检修步道与下挂综合管架
      // 悬挑钢格栅走道 (x ∈ [-24.2, +24.5], z ∈ [+2.75, +3.90], y = 4.05)
      const catLen = X_END - -24.2;
      const catMidX = (-24.2 + X_END) * 0.5;
      addBox(parent, catLen, 0.1, 1.15, catMidX, 4.05, 3.32, gratingMat);
      for (let cx = -23.6; cx <= X_END; cx += BAY) {
        addBox(parent, 0.14, 0.14, 1.2, cx, 3.96, 3.34, trussSteelMat, false);
        addStrut(parent, [cx, 3.2, 2.74], [cx, 3.95, 3.85], 0.1, 0.1, trussSteelMat, false);
        // 安全黄护栏立柱
        addBox(parent, 0.07, 1.12, 0.07, cx, 4.62, 3.86, safetyYellowMat, false);
      }
      // 连续扶手、中横杆与踢脚板
      addBox(parent, catLen, 0.06, 0.06, catMidX, 5.15, 3.86, safetyYellowMat, false);
      addBox(parent, catLen, 0.05, 0.05, catMidX, 4.65, 3.86, safetyYellowMat, false);
      addBox(parent, catLen, 0.14, 0.04, catMidX, 4.18, 3.86, safetyYellowMat, false);
      // 检修壁灯与消防栓箱
      [-18, -6, 6, 18].forEach((lx) => {
        addBox(parent, 0.42, 0.14, 0.16, lx, 5.45, 2.6, interiorLedMat, false);
      });
      [-12, 10].forEach((fx) => {
        addBox(parent, 0.72, 0.92, 0.24, fx, 4.75, 2.64, pipeRedMat, false);
      });

      // 下挂综合管架 (x ∈ [-27.0, +24.5], y = 3.15..3.72)
      const pipeMidX = (-27.0 + X_END) * 0.5;
      const pipeLen = X_END - -27.0;
      for (let hx = -25.5; hx <= 23.0; hx += 7.4) {
        addBox(parent, 0.12, 0.12, 3.4, hx, 3.16, 0.05, trussSteelMat, false);
        addBox(parent, 0.1, 0.78, 0.1, hx, 3.55, -1.55, trussSteelMat, false);
        addBox(parent, 0.1, 0.78, 0.1, hx, 3.55, 1.65, trussSteelMat, false);
      }
      // 红消防主管（z=+1.25）、蓝抑尘/供水主管（z=+0.15）与热膨胀Π型补偿弯（x=+5.5）
      addPipe(parent, [-27.0, 3.42, 1.25], [3.5, 3.42, 1.25], 0.16, 10, pipeRedMat);
      addPipe(parent, [7.5, 3.42, 1.25], [X_END, 3.42, 1.25], 0.16, 10, pipeRedMat);
      addPipe(parent, [3.5, 3.42, 1.25], [3.5, 3.42, 2.45], 0.16, 10, pipeRedMat, false);
      addPipe(parent, [3.5, 3.42, 2.45], [7.5, 3.42, 2.45], 0.16, 10, pipeRedMat, false);
      addPipe(parent, [7.5, 3.42, 2.45], [7.5, 3.42, 1.25], 0.16, 10, pipeRedMat, false);

      addPipe(parent, [-27.0, 3.44, 0.15], [3.8, 3.44, 0.15], 0.2, 10, pipeBlueMat);
      addPipe(parent, [7.2, 3.44, 0.15], [X_END, 3.44, 0.15], 0.2, 10, pipeBlueMat);
      addPipe(parent, [3.8, 3.44, 0.15], [3.8, 3.44, 1.45], 0.2, 10, pipeBlueMat, false);
      addPipe(parent, [3.8, 3.44, 1.45], [7.2, 3.44, 1.45], 0.2, 10, pipeBlueMat, false);
      addPipe(parent, [7.2, 3.44, 1.45], [7.2, 3.44, 0.15], 0.2, 10, pipeBlueMat, false);

      for (let fx = -24; fx <= 22; fx += 9) {
        if (fx > 2 && fx < 9) continue;
        addCyl(parent, 0.23, 0.23, 0.1, 10, fx, 3.42, 1.25, galvSteelMat, false).rotation.z = Math.PI / 2;
        addCyl(parent, 0.27, 0.27, 0.1, 10, fx, 3.44, 0.15, galvSteelMat, false).rotation.z = Math.PI / 2;
      }
      // 双层动力与 RS485 通信桥架 (z=-1.15)
      addBox(parent, pipeLen, 0.14, 0.62, pipeMidX, 3.34, -1.15, galvSteelMat, false);
      addBox(parent, pipeLen, 0.12, 0.56, pipeMidX, 3.68, -1.15, galvSteelMat, false);

      // 3.5 西端 T1 转运/拉紧塔 + CR-03.DOOR 防爆安全门 + 双跑检修钢梯
      const t1X = -31.0;
      const t1W = 7.4;
      const t1D = 7.6;
      [-t1W * 0.46, t1W * 0.46].forEach((dx) => {
        [-t1D * 0.46, t1D * 0.46].forEach((dz) => {
          addBox(parent, 0.9, 0.85, 0.9, t1X + dx, 0.55, dz, chevronMat, false);
          addBox(parent, 0.36, 4.0, 0.36, t1X + dx, 2.0, dz, trussSteelMat);
        });
      });
      // T1 底层交叉撑与重锤式皮带拉紧机构
      addStrut(parent, [t1X - 3.4, 0.8, -3.5], [t1X - 3.4, 3.9, 3.5], 0.14, 0.14, trussSteelMat, false);
      addStrut(parent, [t1X - 3.4, 0.8, 3.5], [t1X - 3.4, 3.9, -3.5], 0.14, 0.14, trussSteelMat, false);
      addBox(parent, 1.6, 1.4, 2.0, t1X - 0.5, 1.35, 0, darkSteelMat);
      addBox(parent, 2.4, 0.25, 2.4, t1X - 0.5, 3.85, 0, trussSteelMat, false);
      addCyl(parent, 0.5, 0.5, 2.2, 12, t1X + 1.4, 3.2, 0, pipeBlueMat).rotation.x = Math.PI / 2;

      // T1 上部封闭转运房 (y=4.0..10.8) + 蓝女儿墙 (y=10.8..11.6)
      addBox(parent, t1W, 6.8, t1D, t1X, 7.4, 0, corrCladMat);
      addBox(parent, t1W + 0.25, 0.5, t1D + 0.25, t1X, 7.1, 0, trimBlueMat, false);
      addBox(parent, t1W + 0.3, 0.85, t1D + 0.3, t1X, 11.2, 0, trimBlueMat);
      addBox(parent, t1W - 0.3, 0.15, t1D - 0.3, t1X, 11.6, 0, corrRoofMat, false);
      // 观测窗与散热百叶
      addBox(parent, 3.2, 1.1, t1D + 0.12, t1X, 8.6, 0, winMat, false);
      addBox(parent, t1W + 0.12, 1.8, 2.6, t1X, 5.8, -1.6, louverMat, false);
      // 西山墙挑出电动葫芦工字梁 + 屋顶护栏
      addBox(parent, 3.4, 0.3, 0.24, t1X - t1W * 0.5 - 1.2, 10.6, 0, safetyYellowMat);
      addBox(parent, t1W, 0.95, 0.08, t1X, 12.1, -t1D * 0.48, safetyYellowMat, false);
      addBox(parent, t1W, 0.95, 0.08, t1X, 12.1, t1D * 0.48, safetyYellowMat, false);
      addBox(parent, 0.08, 0.95, t1D, t1X - t1W * 0.48, 12.1, 0, safetyYellowMat, false);
      // T1 屋顶脉冲布袋除尘器与排风筒
      addBox(parent, 2.5, 2.0, 2.2, t1X + 0.6, 12.6, -1.6, galvSteelMat);
      const t1Hopper = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.35, 0.9, 8), trussSteelMat);
      t1Hopper.position.set(t1X + 0.6, 11.9, -1.6);
      parent.add(t1Hopper);
      addCyl(parent, 0.28, 0.28, 3.0, 10, t1X + 0.6, 13.5, -2.5, galvSteelMat, false);
      addPipe(parent, [t1X + 1.8, 12.6, -1.2], [-26.2, 7.6, -1.2], 0.24, 10, galvSteelMat, false);
      addCyl(parent, 0.14, 0.14, 0.3, 8, t1X - 2.6, 11.8, 2.6, beaconRedMat, false);

      // 东南角检修平台 (x ∈ [-27.3, -24.2], z ∈ [+2.2, +4.4], y = 3.95) 与梯口衔接台 + 防爆安全门 (CR-03.DOOR)
      addBox(parent, 3.2, 0.18, 2.25, -25.75, 3.95, 3.3, gratingMat);
      addBox(parent, 1.8, 0.18, 1.25, -25.1, 3.95, 4.95, gratingMat);
      [-27.1, -24.3].forEach((px) => {
        addBox(parent, 0.22, 3.85, 0.22, px, 2.0, 4.25, trussSteelMat);
      });
      addBox(parent, 0.2, 3.85, 0.2, -24.3, 2.0, 5.45, trussSteelMat, false);
      addBox(parent, 3.2, 0.06, 0.06, -25.75, 5.05, 4.38, safetyYellowMat, false);
      addBox(parent, 0.06, 0.06, 2.2, -27.25, 5.05, 3.3, safetyYellowMat, false);
      addBox(parent, 1.8, 0.06, 0.06, -25.1, 5.05, 5.5, safetyYellowMat, false);
      addBox(parent, 0.06, 0.06, 1.15, -25.95, 5.05, 4.95, safetyYellowMat, false);
      // 防爆安全门 (-26.0, 4.0..6.2, z=+2.55) + 门磁盒与雨棚
      addBox(parent, 1.55, 2.35, 0.24, -26.0, 5.18, 2.55, trussSteelMat, false);
      addBox(parent, 1.25, 2.15, 0.14, -26.0, 5.12, 2.64, safetyYellowMat, false);
      addCyl(parent, 0.22, 0.22, 0.18, 12, -26.0, 5.55, 2.65, winMat, false).rotation.x = Math.PI / 2;
      addBox(parent, 1.85, 0.1, 0.72, -26.0, 6.42, 2.86, trimBlueMat, false).rotation.x = 0.22;
      addBox(parent, 0.22, 0.34, 0.16, -25.25, 4.65, 2.72, galvSteelMat, false);
      addCyl(parent, 0.08, 0.08, 0.14, 8, -25.25, 5.95, 2.74, beaconRedMat, false);

      // 双跑折返检修钢梯 (z ∈ [+4.4, +5.5])
      function buildStairFlight(x1, y1, x2, y2, steps) {
        const zCenter = 4.95;
        [-0.48, 0.48].forEach((dz) => {
          addStrut(parent, [x1, y1, zCenter + dz], [x2, y2, zCenter + dz], 0.1, 0.16, trussSteelMat, false);
          addStrut(parent, [x1, y1 + 1.05, zCenter + dz], [x2, y2 + 1.05, zCenter + dz], 0.06, 0.06, safetyYellowMat, false);
          addStrut(parent, [x1, y1 + 0.55, zCenter + dz], [x2, y2 + 0.55, zCenter + dz], 0.04, 0.04, safetyYellowMat, false);
        });
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          const sx = x1 + (x2 - x1) * t;
          const sy = y1 + (y2 - y1) * t;
          addBox(parent, 0.3, 0.06, 0.92, sx, sy, zCenter, gratingMat, false);
        }
      }
      buildStairFlight(-24.2, 3.95, -20.8, 2.0, 8);
      addBox(parent, 1.6, 0.14, 1.2, -20.0, 2.0, 4.95, gratingMat);
      [-20.65, -19.35].forEach((lx) => {
        addBox(parent, 0.16, 1.9, 0.16, lx, 1.0, 4.45, trussSteelMat, false);
        addBox(parent, 0.16, 1.9, 0.16, lx, 1.0, 5.45, trussSteelMat, false);
      });
      addBox(parent, 1.6, 0.06, 0.06, -20.0, 3.05, 5.5, safetyYellowMat, false);
      buildStairFlight(-19.2, 2.0, -16.4, 0.14, 7);

      // 3.6 东端 T2 主驱动转运塔与南北双斜栈桥
      const t2X = 28.5;
      const t2W = 8.0;
      const t2D = 8.2;
      [-t2W * 0.45, t2W * 0.45].forEach((dx) => {
        [-t2D * 0.45, t2D * 0.45].forEach((dz) => {
          addBox(parent, 0.95, 0.85, 0.95, t2X + dx, 0.55, dz, chevronMat, false);
          addBox(parent, 0.4, 4.0, 0.4, t2X + dx, 2.0, dz, trussSteelMat);
        });
      });
      // 底层双溜槽卸料斗 + 地面边缘监测控制柜
      [-1.5, 1.5].forEach((dz) => {
        const chute = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 0.55, 2.4, 4), darkSteelMat);
        chute.position.set(t2X, 2.6, dz);
        chute.rotation.y = Math.PI / 4;
        parent.add(chute);
      });
      addBox(parent, 1.1, 1.75, 0.8, t2X - 2.4, 1.12, 3.2, whiteMat);
      addBox(parent, 1.2, 0.16, 0.9, t2X - 2.4, 2.04, 3.2, trimBlueMat, false);
      addBox(parent, 0.16, 0.16, 0.16, t2X - 2.4, 1.7, 3.64, beaconRedMat, false);

      // T2 两层封闭转运塔体 (y=4.0..12.8) + 双道海事蓝建筑带 + 观测窗 + 东侧爬梯
      addBox(parent, t2W, 8.8, t2D, t2X, 8.4, 0, corrCladMat);
      [6.4, 10.6].forEach((by) => {
        addBox(parent, t2W + 0.28, 0.6, t2D + 0.28, t2X, by, 0, trimBlueMat, false);
      });
      addBox(parent, t2W + 0.34, 0.85, t2D + 0.34, t2X, 13.2, 0, trimBlueMat);
      addBox(parent, t2W - 0.3, 0.16, t2D - 0.3, t2X, 13.6, 0, corrRoofMat, false);
      addBox(parent, 3.8, 1.2, t2D + 0.12, t2X, 8.8, 0, winMat, false);
      addBox(parent, t2W + 0.12, 2.0, 2.8, t2X, 5.2, 1.8, louverMat, false);
      addBox(parent, 3.6, 0.32, 0.26, t2X + t2W * 0.5 + 1.3, 12.5, 0, safetyYellowMat);
      // 东侧带护笼垂直钢爬梯
      [-0.25, 0.25].forEach((lz) => {
        addBox(parent, 0.08, 13.2, 0.08, t2X + t2W * 0.5 + 0.35, 6.8, lz, safetyYellowMat, false);
      });
      addCyl(parent, 0.45, 0.45, 9.8, 8, t2X + t2W * 0.5 + 0.45, 8.3, 0, safetyYellowMat, false);
      // 屋顶安全护栏 + 旋风/袋式组合除尘器与排风筒 + 航空灯
      addBox(parent, t2W, 0.95, 0.08, t2X, 14.1, -t2D * 0.48, safetyYellowMat, false);
      addBox(parent, t2W, 0.95, 0.08, t2X, 14.1, t2D * 0.48, safetyYellowMat, false);
      addBox(parent, 3.0, 2.4, 2.4, t2X - 0.8, 14.8, -1.2, galvSteelMat);
      addCyl(parent, 0.72, 0.72, 2.4, 12, t2X + 1.6, 14.8, -1.2, trussSteelMat);
      addCyl(parent, 0.34, 0.34, 3.2, 10, t2X + 1.6, 15.8, -2.2, galvSteelMat, false);
      addCyl(parent, 0.16, 0.16, 0.32, 8, t2X + 3.2, 13.8, 3.2, beaconRedMat, false);

      // 通用斜栈桥构造器（局部沿 +Z 延伸，含两侧华伦斜桁架、围护箱体、窗带与坡屋面）
      function buildInclinedGallery(xPos, z1, y1, z2, y2, width, height) {
        const dz = z2 - z1;
        const dy = y2 - y1;
        const len = Math.hypot(dz, dy);
        const angle = -Math.atan2(dy, dz); // +z 端更高时为负绕X旋转
        const grp = new THREE.Group();
        grp.position.set(xPos, (y1 + y2) * 0.5, (z1 + z2) * 0.5);
        grp.rotation.x = angle;
        parent.add(grp);

        addBox(grp, width, height, len, 0, 0, 0, corrCladMat);
        addBox(grp, width + 0.3, 0.45, len + 0.1, 0, height * 0.5 - 0.18, 0, trimBlueMat, false);
        addBox(grp, width + 0.45, 0.25, len + 0.2, 0, height * 0.5 + 0.22, 0, corrRoofMat, false);
        addBox(grp, width + 0.1, 0.72, len - 0.8, 0, 0.1, 0, corrGlassMat, false);

        // 两侧外露斜桁架纵弦与斜腹杆
        const hw = width * 0.5 + 0.14;
        const hh = height * 0.5;
        const segs = Math.max(4, Math.round(len / 3.2));
        [-hw, hw].forEach((sx) => {
          addBox(grp, 0.16, 0.16, len, sx, -hh, 0, trussSteelMat, false);
          addBox(grp, 0.16, 0.16, len, sx, hh, 0, trussSteelMat, false);
          for (let s = 0; s <= segs; s++) {
            const sz = -len * 0.5 + (s / segs) * len;
            addBox(grp, 0.14, height, 0.14, sx, 0, sz, trussSteelMat, false);
            if (s < segs) {
              const nz = -len * 0.5 + ((s + 1) / segs) * len;
              if (s % 2 === 0) addStrut(grp, [sx, -hh, sz], [sx, hh, nz], 0.12, 0.12, trussSteelMat, false);
              else addStrut(grp, [sx, hh, sz], [sx, -hh, nz], 0.12, 0.12, trussSteelMat, false);
            }
          }
        });
      }

      // 北侧筒仓进料斜栈桥（X=-1.0 对齐中筒仓南壁 (-1.0, 10.2, -18.2) -> 主廊道 (-1.0, 5.6, -2.4)）
      buildInclinedGallery(-1.0, -18.2, 10.2, -2.4, 5.6, 3.2, 2.7);
      addBox(parent, 3.8, 3.3, 0.6, -1.0, 10.2, -17.3, trussSteelMat, false);
      // 北斜桥中间 H 钢支架 (z=-10.5)
      [-1.5, 1.5].forEach((sx) => {
        addBox(parent, 0.55, 0.85, 0.55, -1.0 + sx, 0.5, -10.5, chevronMat, false);
        addBox(parent, 0.26, 6.2, 0.26, -1.0 + sx, 3.6, -10.5, galvSteelMat);
      });
      addBox(parent, 3.5, 0.3, 0.35, -1.0, 6.65, -10.5, trussSteelMat, false);

      // 南侧入库转运斜栈桥（X=+16.0 从主廊道高挑 (+16.0, 6.5, +2.4) 净空跨过悬挑步道 -> 散货库房 shed1 (+16.0, 9.1, +21.2)）
      buildInclinedGallery(16.0, 2.4, 6.5, 21.2, 9.1, 3.4, 2.5);
      addBox(parent, 4.0, 3.1, 0.65, 16.0, 9.1, 20.9, trimBlueMat, false);
      // 南斜桥中间门架支墩 (z=+11.8)
      [-1.7, 1.7].forEach((sx) => {
        addBox(parent, 0.8, 0.7, 0.8, 16.0 + sx, 0.45, 11.8, chevronMat, false);
        addBox(parent, 0.28, 5.8, 0.28, 16.0 + sx, 3.6, 11.8, trussSteelMat);
      });
      addBox(parent, 3.8, 0.32, 0.4, 16.0, 6.45, 11.8, trussSteelMat, false);
      addStrut(parent, [14.3, 1.2, 11.8], [17.7, 6.3, 11.8], 0.12, 0.12, trussSteelMat, false);
      addStrut(parent, [17.7, 1.2, 11.8], [14.3, 6.3, 11.8], 0.12, 0.12, trussSteelMat, false);
    }

    buildCorridorComplex(corr);

    // ---------------------------------------------------------
    // 4. 闸口增强 (X=45, Z=204 既有卡口棚旁加地磅、道闸、岗亭)
    // ---------------------------------------------------------
    const gate = new THREE.Group();
    gate.name = 'Facility_GateExtras';
    gate.position.set(45, deckY, 204);
    root.add(gate);

    // 2条主通道汽车衡地磅台 (相对 X=-4.5/+4.5, Z=-9 -> 世界 X=40.5/49.5, Z=195)
    [-4.5, 4.5].forEach((gx) => {
      addBox(gate, 3.6, 0.22, 13.5, gx, 0.11, -9, darkSteelMat, false);
      addBox(gate, 0.18, 0.28, 13.6, gx - 1.85, 0.14, -9, cautionMat, false);
      addBox(gate, 0.18, 0.28, 13.6, gx + 1.85, 0.14, -9, cautionMat, false);
    });
    // 4组智能道闸机箱与可动态抬落红白栏杆
    if (registry) registry.gateBarriers = registry.gateBarriers || [];
    [-13.5, -4.5, 4.5, 13.5].forEach((gx) => {
      addBox(gate, 0.55, 1.25, 0.55, gx + 2.1, 0.625, -3, cautionMat);
      const pivot = new THREE.Group();
      pivot.position.set(gx + 2.1, 1.05, -3);
      pivot.userData.dynamic = true;
      gate.add(pivot);

      addBox(pivot, 4.2, 0.14, 0.12, -2.1, 0, 0, whiteMat, false);
      addBox(pivot, 1.0, 0.16, 0.14, -1.0, 0, 0, barrierRedMat, false);
      addBox(pivot, 1.0, 0.16, 0.14, -3.1, 0, 0, barrierRedMat, false);

      if (registry) {
        registry.gateBarriers.push({
          x: 45 + gx,
          z: 204 - 3,
          pivot,
          angle: 0,
        });
      }
    });
    // 龙门车牌识别摄像机
    [-4.5, 4.5].forEach((gx) => {
      addBox(gate, 0.65, 0.45, 0.9, gx, 7.2, -5.5, whiteMat, false);
    });
    // 闸口值班亭
    addBox(gate, 4.8, 3.4, 3.6, -24.5, 1.7, 0, wallMat);
    addBox(gate, 5.2, 0.5, 4.0, -24.5, 3.6, 0, trimBlueMat);
    addBox(gate, 4.9, 1.3, 2.2, -24.5, 2.1, 0, winMat, false);

    // ---------------------------------------------------------
    // 5. 堆场监测点硬件（立杆、传感器箱、雾炮抑尘装置）
    // ---------------------------------------------------------
    const dustPoles = [
      { x: -147.5, z: 58, h: 4.5 },
      { x: 52.5, z: 58, h: 4.5 },
      { x: -47.5, z: 105.5, h: 4.2 },
      { x: -147.2, z: 138, h: 6.2 },
      { x: 52.5, z: 138, h: 5.5 },
    ];
    dustPoles.forEach((dp) => {
      addCyl(root, 0.12, 0.16, dp.h, 8, dp.x, deckY + dp.h * 0.5, dp.z, poleMat);
      addBox(root, 0.65, 0.75, 0.45, dp.x, deckY + 1.5, dp.z + 0.25, whiteMat, false);
      addBox(root, 0.9, 0.08, 0.65, dp.x, deckY + dp.h + 0.1, dp.z, trimBlueMat, false);
    });

    // 堆场西移动式雾炮抑尘车（呼应方案 1.2 雾炮喷淋干扰场景）
    const mistCannon = new THREE.Group();
    mistCannon.name = 'Facility_MistCannon';
    mistCannon.position.set(-147.5, deckY, 64.5);
    root.add(mistCannon);
    addBox(mistCannon, 2.6, 0.9, 4.2, 0, 0.65, 0, cautionMat);
    addBox(mistCannon, 1.6, 1.2, 1.6, 0, 1.7, 0.6, darkSteelMat);
    const barrel = addCyl(mistCannon, 0.48, 0.62, 2.4, 12, 0, 2.4, -0.4, pipeBlueMat);
    barrel.rotation.x = Math.PI * 0.36;

    // 对静态设施做材质合并，尽量不增加 draw call
    if (typeof window.PortTwin.mergeStatic === 'function') {
      window.PortTwin.mergeStatic(root);
    }

    return { group: root };
  }

  window.PortTwin.SentinelFacilities = { buildFacilities };
})();
