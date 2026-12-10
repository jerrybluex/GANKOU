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
    // 3. 综合廊道 (X=284, Z=86, 长 56m x 宽 9m)
    // ---------------------------------------------------------
    const corr = new THREE.Group();
    corr.name = 'Facility_Corridor';
    corr.position.set(284, deckY, 86);
    root.add(corr);

    // 4对架空支墩
    [-22, -7.5, 7.5, 22].forEach((px) => {
      [-2.1, 2.1].forEach((pz) => {
        addBox(corr, 0.9, 3.0, 0.9, px, 1.5, pz, padMat);
      });
      addBox(corr, 1.1, 0.6, 5.4, px, 3.1, 0, darkSteelMat, false);
    });
    // 封闭式管廊主体
    addBox(corr, 54, 3.6, 5.4, 0, 5.2, 0, wallMat);
    addBox(corr, 54.6, 0.5, 5.8, 0, 7.2, 0, trimBlueMat);
    // 侧面观察窗带
    [-16, -5.5, 5.5, 16].forEach((wx) => {
      addBox(corr, 6.5, 1.0, 5.55, wx, 5.4, 0, winMat, false);
    });
    // 西端检修楼梯平台与安全门（CR-03.DOOR 门磁所在）
    addBox(corr, 3.6, 0.35, 3.4, -27.2, 3.3, 2.5, darkSteelMat);
    addBox(corr, 0.35, 2.4, 1.6, -26.8, 4.6, 2.5, cautionMat, false);
    // 顶部通风帽
    [-14, 0, 14].forEach((vx) => {
      addBox(corr, 1.8, 0.7, 1.8, vx, 7.8, 0, darkSteelMat, false);
    });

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
    // 4组智能道闸机箱与红白栏杆
    [-13.5, -4.5, 4.5, 13.5].forEach((gx) => {
      addBox(gate, 0.55, 1.25, 0.55, gx + 2.1, 0.625, -3, cautionMat);
      addBox(gate, 4.0, 0.14, 0.12, gx, 1.05, -3, whiteMat, false);
      addBox(gate, 1.8, 0.16, 0.14, gx + 0.9, 1.05, -3, barrierRedMat, false);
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
