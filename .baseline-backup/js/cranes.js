/**
 * 博物馆级高精度阳逻港朱红岸桥 (STS A101-A108) 与八字人字腿场桥 (RTG R201-R212)
 * 1. 门架结构优化：下横梁沿轨道 X 向布置、门框净空 (14.4m宽 x 17.8m高) 无斜撑/爬梯遮挡，集卡畅通无穿模。
 * 2. 真实装卸车协同状态机：A102-A107 在集卡通道 Z=+2.55 (世界 Z=-47.45) 与半挂集卡精准对位交接集装箱，
 *    自动完成「卸船装车」(空车进->吊箱落车->放行) 与「提箱装船」(重车进->抓箱起升->放行->装船) 双向闭环。
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  function buildCranes(scene, registry) {
    const THREE = window.THREE;
    const CONFIG = window.PortTwin.CONFIG;
    const Textures = window.PortTwin.Textures;

    const cranesGroup = new THREE.Group();
    cranesGroup.name = 'Cranes';
    scene.add(cranesGroup);

    const steelPBR = Textures.createSteelPBR();
    const redMat = new THREE.MeshStandardMaterial({
      color: CONFIG.COLORS.CRANE_RED,
      normalMap: steelPBR.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: steelPBR.roughnessMap,
      roughness: 0.42,
      metalness: 0.48,
    });
    const darkRedMat = new THREE.MeshStandardMaterial({
      color: CONFIG.COLORS.CRANE_DARK_RED,
      normalMap: steelPBR.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: steelPBR.roughnessMap,
      roughness: 0.48,
      metalness: 0.5,
    });
    const yellowMat = new THREE.MeshStandardMaterial({
      color: CONFIG.COLORS.CRANE_YELLOW,
      roughness: 0.4,
      metalness: 0.28,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: CONFIG.COLORS.CRANE_WHITE,
      roughness: 0.42,
      metalness: 0.2,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x2a3038,
      roughness: 0.32,
      metalness: 0.85,
    });
    const rubberMat = new THREE.MeshStandardMaterial({
      color: 0x1b1e22,
      roughness: 0.9,
      metalness: 0.05,
    });
    const cabGlassMat = new THREE.MeshStandardMaterial({
      color: 0x17324d,
      roughness: 0.08,
      metalness: 0.9,
      emissive: 0xffe4a0,
      emissiveIntensity: 0.0,
    });
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff2a1a,
      emissive: 0xff2211,
      emissiveIntensity: 0.55,
      roughness: 0.2,
    });
    const boomWorkLightMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xffd27a,
      emissiveIntensity: 0.0,
      roughness: 0.25,
    });
    if (registry) {
      registry.nightEmissives.push(
        { mat: cabGlassMat, dayIntensity: 0.0, nightIntensity: 0.95 },
        { mat: beaconMat, dayIntensity: 0.55, nightIntensity: 3.4 },
        { mat: boomWorkLightMat, dayIntensity: 0.0, nightIntensity: 2.8 }
      );
    }

    const houseSideMat = new THREE.MeshStandardMaterial({
      map: Textures.createMachineryHouseTexture(),
      roughness: 0.4,
      metalness: 0.16,
    });
    const houseMaterials = [houseSideMat, houseSideMat, whiteMat, whiteMat, whiteMat, whiteMat];

    const chevronMat = new THREE.MeshStandardMaterial({
      map: Textures.createChevronTexture(),
      roughness: 0.48,
      metalness: 0.2,
    });

    const pbrMaps = Textures.getContainerPBRMaps();
    const containerMaterials = CONFIG.CONTAINER_LIVERIES.map(
      (liv) =>
        new THREE.MeshStandardMaterial({
          map: Textures.createContainerLiveryTexture(liv),
          normalMap: pbrMaps.normalMap,
          normalScale: new THREE.Vector2(0.85, 0.85),
          roughnessMap: pbrMaps.roughnessMap,
          roughness: 0.72,
          metalness: 0.26,
        })
    );

    const stsList = [];
    const rtgList = [];

    CONFIG.STS_CRANES.forEach((spec, index) => {
      const sts = createSingleSTSCrane(spec, index, {
        CONFIG,
        Textures,
        redMat,
        darkRedMat,
        yellowMat,
        whiteMat,
        steelMat,
        cabGlassMat,
        beaconMat,
        boomWorkLightMat,
        houseMaterials,
        chevronMat,
        containerMaterials,
      });
      cranesGroup.add(sts.group);
      stsList.push(sts);
      if (registry) {
        registry.pickables.push(sts.group);
        registry.stsMap.set(spec.id, sts);
      }
    });

    CONFIG.RTG_CRANES.forEach((spec, index) => {
      const rtg = createSingleRTGCrane(spec, index, {
        CONFIG,
        redMat,
        darkRedMat,
        yellowMat,
        whiteMat,
        steelMat,
        rubberMat,
        cabGlassMat,
        chevronMat,
        containerMat: containerMaterials[(index + 1) % containerMaterials.length],
      });
      cranesGroup.add(rtg.group);
      rtgList.push(rtg);
      if (registry) {
        registry.pickables.push(rtg.group);
      }
    });

    function update(dt, elapsed, simSpeed, onTransferComplete) {
      const effDt = dt * simSpeed;
      for (let i = 0; i < stsList.length; i++) {
        stsList[i].update(effDt, elapsed, onTransferComplete);
      }
      for (let i = 0; i < rtgList.length; i++) {
        rtgList[i].update(effDt, elapsed);
      }
    }

    return {
      group: cranesGroup,
      stsList,
      rtgList,
      update,
    };
  }

  function createSingleSTSCrane(spec, index, mats) {
    const THREE = window.THREE;
    const {
      CONFIG,
      Textures,
      redMat,
      darkRedMat,
      yellowMat,
      whiteMat,
      steelMat,
      cabGlassMat,
      beaconMat,
      boomWorkLightMat,
      houseMaterials,
      chevronMat,
      containerMaterials,
    } = mats;

    const root = new THREE.Group();
    root.position.set(spec.x, CONFIG.DECK_Y, CONFIG.PIER.TRUCK_LANE_Z);

    const legHalfX = 6.4;
    const railHalfZ = CONFIG.PIER.RAIL_GAUGE * 0.5; // 8.0m
    const portalY = 17.8;
    const boomY = 27.8;
    const apexY = 47.4;

    function addStrut(p1, p2, w, d, mat, round = false) {
      const v1 = new THREE.Vector3(p1[0], p1[1], p1[2]);
      const v2 = new THREE.Vector3(p2[0], p2[1], p2[2]);
      const dir = new THREE.Vector3().subVectors(v2, v1);
      const len = dir.length();
      const geo = round
        ? new THREE.CylinderGeometry(w * 0.5, w * 0.5, len, 6)
        : new THREE.BoxGeometry(w, len, d);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(v1).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      return mesh;
    }

    // 1. 8轮多级平衡大车台车组 + 沿轨道 X 向布置的门腿下横梁（确保 Z=-7.2..+7.2 集卡门洞彻底净空）
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 10);
    wheelGeo.rotateX(Math.PI / 2);

    [-railHalfZ, railHalfZ].forEach((lz) => {
      [-legHalfX, legHalfX].forEach((lx) => {
        const bogie = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.1, 1.25), darkRedMat);
        bogie.position.set(lx, 1.05, lz);
        bogie.castShadow = true;
        root.add(bogie);

        [-2.0, -0.7, 0.7, 2.0].forEach((wx) => {
          const wheel = new THREE.Mesh(wheelGeo, steelMat);
          wheel.position.set(lx + wx, 0.44, lz);
          root.add(wheel);
        });

        [-2.95, 2.95].forEach((bx) => {
          const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.55, 0.95), yellowMat);
          bumper.position.set(lx + bx, 0.72, lz);
          root.add(bumper);
        });
      });

      // 沿轨道 X 方向连接前腿或后腿的粗大联系横梁 (Sill Beam)
      const railSill = new THREE.Mesh(new THREE.BoxGeometry(legHalfX * 2 + 5.6, 1.15, 1.3), redMat);
      railSill.position.set(0, 1.85, lz);
      railSill.castShadow = true;
      root.add(railSill);
    });

    // 陆侧电动高压电缆卷盘（位于后轨道外侧 z = +8.55，完全不侵入通道）
    const reel = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.95, 14), yellowMat);
    reel.rotation.z = Math.PI / 2;
    reel.position.set(-legHalfX - 1.25, 2.5, railHalfZ + 0.55);
    reel.castShadow = true;
    root.add(reel);

    // 2. 四根微内倾箱型门腿 + 轨道面/高空区斜撑（底部门洞 14.4m x 17.8m 彻底无遮挡）
    const topLegX = 5.1;
    const topLegZ = 7.2;
    [-1, 1].forEach((sx) => {
      [-1, 1].forEach((sz) => {
        addStrut([sx * legHalfX, 1.9, sz * railHalfZ], [sx * topLegX, boomY, sz * topLegZ], 1.25, 1.25, redMat);
      });
      // 高空区联系横梁 (y = 17.8m)
      addStrut([sx * 5.65, portalY, -7.6], [sx * 5.65, portalY, 7.6], 0.92, 0.92, redMat);
      // 仅在 17.8m 以上高位做斜撑，不穿入下方集卡通道
      addStrut([sx * 5.65, portalY, -7.4], [sx * topLegX, boomY, 0], 0.44, 0.44, redMat, true);
      addStrut([sx * 5.65, portalY, 7.4], [sx * topLegX, boomY, 0], 0.44, 0.44, redMat, true);
    });

    // 海侧与陆侧门框纵向 K 型撑 + 横梁（处于 z = ±7.6 轨面外侧，不影响集卡通行）
    [-1, 1].forEach((sz) => {
      const rz = sz * (railHalfZ - 0.35);
      const tz = sz * topLegZ;
      addStrut([-5.55, portalY, tz], [5.55, portalY, tz], 1.05, 1.05, redMat);
      addStrut([-topLegX, boomY - 0.5, tz], [topLegX, boomY - 0.5, tz], 1.2, 1.2, redMat);
      addStrut([-legHalfX, 2.2, rz], [-5.55, portalY, tz], 0.45, 0.45, redMat, true);
      addStrut([legHalfX, 2.2, rz], [5.55, portalY, tz], 0.45, 0.45, redMat, true);
      // 门脚角隅加强斜撑
      addStrut([-3.2, 2.0, rz], [-6.1, 6.2, rz], 0.52, 0.52, redMat, true);
      addStrut([3.2, 2.0, rz], [6.1, 6.2, rz], 0.52, 0.52, redMat, true);
    });

    // 3. 折返式黄色安全爬梯与休息平台（全段贴靠陆侧轨道外沿 z = +8.3，彻底避开集卡车道）
    const stairZ = railHalfZ + 0.32;
    const midLand = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 1.15), yellowMat);
    midLand.position.set(0.2, 9.8, stairZ);
    root.add(midLand);
    addStrut([-5.4, 2.2, stairZ], [-0.9, 9.8, stairZ], 0.18, 0.58, yellowMat);
    addStrut([1.3, 9.8, stairZ], [5.2, portalY, topLegZ + 0.6], 0.18, 0.58, yellowMat);
    addStrut([5.2, portalY, topLegZ + 0.6], [0.5, boomY - 0.6, topLegZ + 0.5], 0.18, 0.58, yellowMat);

    // 4. 上部 A 字型顶架 + 双滑轮座 + 红色航空障碍灯
    [-1, 1].forEach((sx) => {
      addStrut([sx * topLegX, boomY, -topLegZ], [sx * 4.4, apexY, -1.2], 1.02, 1.02, redMat);
      addStrut([sx * topLegX, boomY, topLegZ], [sx * 4.4, apexY, -1.2], 1.02, 1.02, redMat);

      const sheaveBox = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.7, 2.4), darkRedMat);
      sheaveBox.position.set(sx * 4.4, apexY + 0.4, -1.2);
      root.add(sheaveBox);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 8), beaconMat);
      beacon.position.set(sx * 4.4, apexY + 1.55, -1.2);
      root.add(beacon);
    });
    const apexBeam = new THREE.Mesh(new THREE.BoxGeometry(10.2, 1.15, 2.0), redMat);
    apexBeam.position.set(0, apexY, -1.2);
    apexBeam.castShadow = true;
    root.add(apexBeam);

    // 5. 双箱型水平悬臂大梁 (Z = -46 前伸至 +28 后伸)
    const boomLen = 74;
    const boomCenterZ = -9;
    [-4.3, 4.3].forEach((gx) => {
      const girder = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.15, boomLen), redMat);
      girder.position.set(gx, boomY, boomCenterZ);
      girder.castShadow = true;
      girder.receiveShadow = true;
      root.add(girder);
    });
    for (let z = -44; z <= 26; z += 10) {
      const tie = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.72, 0.72), redMat);
      tie.position.set(0, boomY + 0.55, z);
      root.add(tie);
    }

    // 6. 前后斜拉钢拉杆
    [-4.3, 4.3].forEach((gx) => {
      addStrut([gx, apexY + 0.2, -1.2], [gx, boomY + 0.9, -43.0], 0.22, 0.22, redMat, true);
      addStrut([gx, apexY + 0.2, -1.2], [gx, boomY + 0.9, -24.5], 0.2, 0.2, redMat, true);
      addStrut([gx, apexY + 0.2, -1.2], [gx, boomY + 0.9, 25.2], 0.22, 0.22, redMat, true);
    });

    // 7. 悬臂编号牌
    const signMat = new THREE.MeshStandardMaterial({
      map: Textures.createBoomSignTexture(spec.id),
      roughness: 0.42,
    });
    [-4.94, 4.94].forEach((sx) => {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 2.05), signMat);
      sign.position.set(sx, boomY, -24);
      sign.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      root.add(sign);
    });

    // 8. 标志性白色机房 ("阳逻港 Yangluo Port") + 顶部暖通机组
    const house = new THREE.Mesh(new THREE.BoxGeometry(8.6, 5.5, 13.0), houseMaterials);
    house.position.set(0, boomY + 3.85, 9.6);
    house.castShadow = true;
    house.receiveShadow = true;
    root.add(house);

    [-2.1, 2.1].forEach((hx) => {
      const hvac = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 3.2), whiteMat);
      hvac.position.set(hx, boomY + 7.05, 8.8);
      root.add(hvac);
    });

    // 9. 黄色全程检修走道与护栏
    [-5.35, 5.35].forEach((wx) => {
      const walkway = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 62), yellowMat);
      walkway.position.set(wx, boomY - 0.65, -7);
      root.add(walkway);

      const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 62), yellowMat);
      handrail.position.set(wx + (wx > 0 ? 0.4 : -0.4), boomY + 0.45, -7);
      root.add(handrail);
    });

    const midPlatform = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.25, 1.5), yellowMat);
    midPlatform.position.set(0, portalY + 0.5, -topLegZ - 0.75);
    root.add(midPlatform);

    [-34, -18, 0].forEach((lz) => {
      const lightBar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 0.65), boomWorkLightMat);
      lightBar.position.set(0, boomY - 1.15, lz);
      root.add(lightBar);
    });

    for (let z = -34; z <= -8; z += 4.0) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.08, 4, 10, Math.PI), steelMat);
      loop.position.set(-4.35, boomY - 1.15, z);
      loop.rotation.y = Math.PI / 2;
      loop.rotation.z = Math.PI;
      root.add(loop);
    }

    // 10. 动态作业机构：小车 + 驾驶室 + 滑轮头块 + 钢丝绳 + 斑马纹吊具 + 品牌集装箱
    const trolleyGroup = new THREE.Group();
    trolleyGroup.position.set(0, boomY - 0.8, -23);
    root.add(trolleyGroup);

    const trolleyFrame = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.15, 5.6), yellowMat);
    trolleyFrame.castShadow = true;
    trolleyGroup.add(trolleyFrame);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.4, 2.7), whiteMat);
    cab.position.set(2.5, -2.05, 0.6);
    trolleyGroup.add(cab);
    const cabWin = new THREE.Mesh(new THREE.BoxGeometry(2.16, 1.4, 2.2), cabGlassMat);
    cabWin.position.set(2.5, -2.15, 0.6);
    trolleyGroup.add(cabWin);

    const ropeUnitGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.0, 4);
    const ropes = [];
    [
      [-2.2, -1.1],
      [2.2, -1.1],
      [-2.2, 1.1],
      [2.2, 1.1],
    ].forEach(([rx, rz]) => {
      const rope = new THREE.Mesh(ropeUnitGeo, steelMat);
      rope.position.set(rx, -0.5, rz);
      trolleyGroup.add(rope);
      ropes.push(rope);
    });

    const spreaderGroup = new THREE.Group();
    trolleyGroup.add(spreaderGroup);

    const headblock = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.65, 2.4), yellowMat);
    headblock.position.y = 0.65;
    spreaderGroup.add(headblock);

    const spreaderBeam = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.72, 2.55), chevronMat);
    spreaderBeam.castShadow = true;
    spreaderGroup.add(spreaderBeam);

    [-6.1, 6.1].forEach((fx) => {
      [-1.25, 1.25].forEach((fz) => {
        const flip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.72, 0.25), steelMat);
        flip.position.set(fx, -0.45, fz);
        spreaderGroup.add(flip);
      });
    });

    // 注意：集卡东行车头沿 +X，箱长 12.0m 沿 X 轴放置，因此吊具下箱体亦沿 X 轴 (12.0 x 2.59 x 2.44)
    const carriedBox = new THREE.Mesh(new THREE.BoxGeometry(12.0, 2.59, 2.44), containerMaterials[index % containerMaterials.length]);
    carriedBox.position.y = -1.72;
    carriedBox.castShadow = true;
    spreaderGroup.add(carriedBox);

    // A102..A107 位于引桥环路 [-155, +155] 内部，启用真实集卡协同状态机；
    // A101 (-175) 位于最西侧泊位，执行船-码头前沿暂存区装卸循环；A108 默认待命。
    const truckSyncEnabled = spec.x > -150 && spec.x < 150;
    const SHIP_Z = -23.0;
    const LANE_Z = truckSyncEnabled ? 2.55 : -5.5; // 精确对应东行集卡车道 Z = -50 + 2.55 = -47.45
    const HIGH_DROP = 9.2;
    const SHIP_DROP = 19.6;
    const TRUCK_DROP = 22.505; // 27.0 - 22.505 - 1.72 = 2.775m，与半挂车箱体中心高度完全贴合
    const BUFFER_DROP = 22.8;

    const initialMode = index % 2 === 0 ? 'unload' : 'load';
    const initialPhase = !spec.active
      ? 'IDLE'
      : truckSyncEnabled
      ? initialMode === 'unload'
        ? 'SHIP_LOWER'
        : 'WAIT_TRUCK'
      : 'SHIP_LOWER';

    const state = {
      id: spec.id,
      x: spec.x,
      berth: spec.berth,
      active: spec.active,
      truckSyncEnabled,
      mode: initialMode, // 'unload' (船->空车) | 'load' (重车->船)
      phase: initialPhase,
      trolleyZ: initialPhase === 'WAIT_TRUCK' ? LANE_Z : SHIP_Z,
      dropDist: HIGH_DROP,
      carrying: false,
      liveryIdx: index % containerMaterials.length,
      assignedTruck: null,
      phaseLabel: !spec.active ? '待命检修' : initialPhase === 'WAIT_TRUCK' ? '待车对位(重车)' : '船舱落钩抓箱',
      teuCount: 142 + index * 19,
      containerNo: `CSNU${418200 + index * 137}`,
      efficiency: spec.active ? 32 + (index % 4) * 2 : 0,
    };

    function setCarriedLivery(livIdx) {
      state.liveryIdx = livIdx % containerMaterials.length;
      carriedBox.material = containerMaterials[state.liveryIdx];
    }

    function applyKinematics() {
      trolleyGroup.position.z = state.trolleyZ;
      spreaderGroup.position.y = -state.dropDist;
      carriedBox.visible = state.carrying;

      const ropeLen = Math.max(1.2, state.dropDist - 0.35);
      for (let i = 0; i < ropes.length; i++) {
        ropes[i].scale.y = ropeLen;
        ropes[i].position.y = -ropeLen * 0.5;
      }
    }

    function canAcceptTruck(truck) {
      if (!state.active || !state.truckSyncEnabled) return false;
      if (state.phase !== 'WAIT_TRUCK' || state.assignedTruck !== null) return false;
      return state.mode === 'unload' ? !truck.hasBox : truck.hasBox;
    }

    function assignTruck(truck) {
      state.assignedTruck = truck;
    }

    function update(effDt, _elapsed, onTransferComplete) {
      if (!state.active) {
        state.phaseLabel = '远程停机待命';
        // 若停机前正绑定车辆且吊具在高位，释放车辆防止卡死道路
        if (state.assignedTruck && state.dropDist <= 13.5) {
          state.assignedTruck.releaseFromCrane();
          state.assignedTruck = null;
        }
        applyKinematics();
        return;
      }

      const dropRate = 5.4 * effDt;
      const trolleyRate = 6.2 * effDt;

      // 无集卡通道的边泊岸桥 A101：船 <-> 前沿暂存区
      if (!state.truckSyncEnabled) {
        if (state.phase === 'SHIP_LOWER') {
          state.trolleyZ = SHIP_Z;
          state.carrying = false;
          state.dropDist = Math.min(SHIP_DROP, state.dropDist + dropRate);
          state.phaseLabel = '船舱落钩抓箱';
          if (state.dropDist >= SHIP_DROP - 0.01) {
            state.carrying = true;
            setCarriedLivery((state.liveryIdx + 1) % containerMaterials.length);
            state.phase = 'SHIP_HOIST';
          }
        } else if (state.phase === 'SHIP_HOIST') {
          state.dropDist = Math.max(HIGH_DROP, state.dropDist - dropRate);
          state.phaseLabel = '重箱起升出海';
          if (state.dropDist <= HIGH_DROP + 0.01) state.phase = 'TROLLEY_TO_LANE';
        } else if (state.phase === 'TROLLEY_TO_LANE') {
          state.trolleyZ = Math.min(LANE_Z, state.trolleyZ + trolleyRate);
          state.phaseLabel = '横移至前沿暂存区';
          if (state.trolleyZ >= LANE_Z - 0.01) state.phase = 'TRUCK_LOWER';
        } else if (state.phase === 'TRUCK_LOWER') {
          state.dropDist = Math.min(BUFFER_DROP, state.dropDist + dropRate);
          state.phaseLabel = '暂存区精准落箱';
          if (state.dropDist >= BUFFER_DROP - 0.01) {
            state.carrying = false;
            state.teuCount += 2;
            state.containerNo = `YMLU${Math.floor(400000 + ((state.teuCount * 73) % 599999))}`;
            if (typeof onTransferComplete === 'function') {
              onTransferComplete(state, '船->前沿暂存区', '暂存区');
            }
            state.phase = 'TRUCK_HOIST_CLEAR';
          }
        } else if (state.phase === 'TRUCK_HOIST_CLEAR') {
          state.dropDist = Math.max(HIGH_DROP, state.dropDist - dropRate);
          state.phaseLabel = '空吊具回升';
          if (state.dropDist <= HIGH_DROP + 0.01) state.phase = 'TROLLEY_TO_SHIP';
        } else {
          state.trolleyZ = Math.max(SHIP_Z, state.trolleyZ - trolleyRate);
          state.phaseLabel = '空车返回船侧';
          if (state.trolleyZ <= SHIP_Z + 0.01) state.phase = 'SHIP_LOWER';
        }
        applyKinematics();
        return;
      }

      // 真实岸桥 <-> 集卡握手协同状态机
      if (state.phase === 'SHIP_LOWER') {
        state.trolleyZ = SHIP_Z;
        state.dropDist = Math.min(SHIP_DROP, state.dropDist + dropRate);
        if (state.mode === 'unload') {
          state.carrying = false;
          state.phaseLabel = '船舱对位落钩';
          if (state.dropDist >= SHIP_DROP - 0.01) {
            state.carrying = true;
            setCarriedLivery((state.liveryIdx + 1) % containerMaterials.length);
            state.containerNo = `YMLU${Math.floor(400000 + ((state.teuCount * 73) % 599999))}`;
            state.phase = 'SHIP_HOIST';
          }
        } else {
          state.carrying = true;
          state.phaseLabel = '重箱落入船舱';
          if (state.dropDist >= SHIP_DROP - 0.01) {
            state.carrying = false;
            state.teuCount += 2;
            if (typeof onTransferComplete === 'function') {
              onTransferComplete(state, '提箱装船完成', '船舱贝位');
            }
            state.mode = 'unload';
            state.phase = 'SHIP_LOWER'; // 紧接着在船上抓下一个进口箱卸车
          }
        }
      } else if (state.phase === 'SHIP_HOIST') {
        state.dropDist = Math.max(HIGH_DROP, state.dropDist - dropRate);
        state.phaseLabel = state.carrying ? '重箱起升出海' : '空吊具起升';
        if (state.dropDist <= HIGH_DROP + 0.01) {
          state.phase = 'TROLLEY_TO_LANE';
        }
      } else if (state.phase === 'TROLLEY_TO_LANE') {
        state.trolleyZ = Math.min(LANE_Z, state.trolleyZ + trolleyRate);
        state.phaseLabel = state.carrying ? '吊箱横移至车道' : '空吊具移向车道';
        if (state.trolleyZ >= LANE_Z - 0.01) {
          state.phase = 'WAIT_TRUCK';
        }
      } else if (state.phase === 'WAIT_TRUCK') {
        state.trolleyZ = LANE_Z;
        state.dropDist = HIGH_DROP;
        const tr = state.assignedTruck;
        if (tr) {
          state.phaseLabel = tr.parkedAtCrane
            ? `${tr.id} 已停稳对位`
            : `等待 ${tr.id} 驶入对位`;
          if (tr.parkedAtCrane && tr.speed < 0.05) {
            state.phase = 'TRUCK_LOWER';
          }
        } else {
          state.phaseLabel = state.mode === 'unload' ? '待空板集卡进位' : '待重箱集卡进位';
        }
      } else if (state.phase === 'TRUCK_LOWER') {
        const tr = state.assignedTruck;
        state.dropDist = Math.min(TRUCK_DROP, state.dropDist + dropRate);
        state.phaseLabel = state.mode === 'unload'
          ? `向 ${tr ? tr.id : ''} 精准落箱`
          : `从 ${tr ? tr.id : ''} 锁扣抓箱`;

        if (state.dropDist >= TRUCK_DROP - 0.01) {
          if (state.mode === 'unload') {
            state.carrying = false;
            if (tr) tr.setLoaded(true, state.liveryIdx);
            state.teuCount += 2;
            if (typeof onTransferComplete === 'function') {
              onTransferComplete(state, '卸船装车', tr ? tr.id : '集卡');
            }
          } else {
            if (tr) {
              setCarriedLivery(tr.liveryIdx);
              tr.setLoaded(false, tr.liveryIdx);
            }
            state.carrying = true;
            if (typeof onTransferComplete === 'function') {
              onTransferComplete(state, '车上提箱', tr ? tr.id : '集卡');
            }
          }
          state.phase = 'TRUCK_HOIST_CLEAR';
        }
      } else if (state.phase === 'TRUCK_HOIST_CLEAR') {
        state.dropDist = Math.max(HIGH_DROP, state.dropDist - dropRate);
        state.phaseLabel = state.carrying ? '重箱起升离车' : '空吊具抬升';
        // 吊具离开安全净空后即放行集卡驶离
        if (state.assignedTruck && state.dropDist <= 13.5) {
          state.assignedTruck.releaseFromCrane();
          state.assignedTruck = null;
        }
        if (state.dropDist <= HIGH_DROP + 0.01) {
          if (state.mode === 'unload') {
            state.mode = 'load';
            state.phase = 'WAIT_TRUCK';
          } else {
            state.phase = 'TROLLEY_TO_SHIP';
          }
        }
      } else if (state.phase === 'TROLLEY_TO_SHIP') {
        state.trolleyZ = Math.max(SHIP_Z, state.trolleyZ - trolleyRate);
        state.phaseLabel = '重箱横移至船侧';
        if (state.trolleyZ <= SHIP_Z + 0.01) {
          state.phase = 'SHIP_LOWER';
        }
      }

      applyKinematics();
    }

    const pickInfo = {
      type: 'sts',
      id: spec.id,
      title: `岸桥 ${spec.id}`,
      subtitle: `${spec.berth} · 集装箱装卸桥`,
      focusPoint: [spec.x, CONFIG.DECK_Y + 20, CONFIG.PIER.TRUCK_LANE_Z - 10],
      cameraOffset: [-42, 26, 48],
      state,
      toggleActive() {
        state.active = !state.active;
        state.efficiency = state.active ? 32 + (index % 4) * 2 : 0;
        return state.active;
      },
      getTelemetry() {
        return [
          { label: '运行状态', value: state.active ? '车桥协同作业中' : '停机待命' },
          { label: '作业模式', value: !state.truckSyncEnabled ? '船↔前沿暂存' : state.mode === 'unload' ? '卸船装车 (船→车)' : '提箱装船 (车→船)' },
          { label: '当前动作', value: state.phaseLabel },
          { label: '协同集卡', value: state.assignedTruck ? state.assignedTruck.id : '--' },
          { label: '小车外伸距', value: `${(state.trolleyZ + 23).toFixed(1)} m` },
          { label: '吊具高度', value: `${(27.0 - state.dropDist).toFixed(1)} m` },
          { label: '本班累计', value: `${state.teuCount} TEU` },
          { label: '作业效率', value: `${state.efficiency} TEU/h` },
        ];
      },
    };
    root.userData.pickable = pickInfo;
    root.traverse((obj) => {
      if (obj.isMesh) obj.userData.pickable = pickInfo;
    });

    applyKinematics();
    return { group: root, state, pickInfo, canAcceptTruck, assignTruck, update };
  }

  /**
   * 构造八字人字腿轮胎式龙门吊 (RTG)
   */
  function createSingleRTGCrane(spec, index, mats) {
    const THREE = window.THREE;
    const { CONFIG, redMat, darkRedMat, yellowMat, whiteMat, steelMat, rubberMat, cabGlassMat, chevronMat, containerMat } =
      mats;

    const root = new THREE.Group();
    root.position.set(spec.x, CONFIG.DECK_Y, spec.z);

    const halfSpan = spec.span * 0.5;
    const halfW = 4.2;
    const topHalfW = 2.6;
    const gantryH = 17.6;

    function addBeam(p1, p2, w, d, mat) {
      const v1 = new THREE.Vector3(p1[0], p1[1], p1[2]);
      const v2 = new THREE.Vector3(p2[0], p2[1], p2[2]);
      const dir = new THREE.Vector3().subVectors(v2, v1);
      const len = dir.length();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, len, d), mat);
      mesh.position.copy(v1).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      return mesh;
    }

    const tireGeo = new THREE.CylinderGeometry(0.75, 0.75, 0.65, 12);
    tireGeo.rotateZ(Math.PI / 2);

    [-halfSpan, halfSpan].forEach((sx) => {
      const sill = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.15, halfW * 2 + 2.2), darkRedMat);
      sill.position.set(sx, 1.25, 0);
      sill.castShadow = true;
      root.add(sill);

      [-halfW, halfW].forEach((wz) => {
        [-0.45, 0.45].forEach((dx) => {
          const tire = new THREE.Mesh(tireGeo, rubberMat);
          tire.position.set(sx + dx, 0.75, wz);
          root.add(tire);
        });
        const fender = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.35, 1.7), yellowMat);
        fender.position.set(sx, 1.55, wz);
        root.add(fender);

        addBeam([sx, 1.6, wz], [sx, gantryH, (wz > 0 ? 1 : -1) * topHalfW], 0.88, 0.88, redMat);
      });

      const endBeam = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.3, topHalfW * 2 + 1.4), redMat);
      endBeam.position.set(sx, gantryH, 0);
      root.add(endBeam);
    });

    const genHouse = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.4, 4.6), whiteMat);
    genHouse.position.set(-halfSpan - 0.8, 3.0, 0);
    genHouse.castShadow = true;
    root.add(genHouse);

    const eHouse = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 5.2), whiteMat);
    eHouse.position.set(-halfSpan + 1.4, gantryH + 1.6, 0);
    eHouse.castShadow = true;
    root.add(eHouse);

    [-topHalfW + 0.55, topHalfW - 0.55].forEach((bz) => {
      const girder = new THREE.Mesh(new THREE.BoxGeometry(spec.span + 1.6, 1.4, 0.9), redMat);
      girder.position.set(0, gantryH, bz);
      girder.castShadow = true;
      root.add(girder);
    });

    const catwalk = new THREE.Mesh(new THREE.BoxGeometry(spec.span, 0.18, 0.75), yellowMat);
    catwalk.position.set(0, gantryH + 0.78, topHalfW + 0.45);
    root.add(catwalk);
    addBeam([halfSpan + 0.75, 1.8, halfW - 0.6], [halfSpan + 0.65, gantryH, topHalfW], 0.45, 0.15, yellowMat);

    const trolley = new THREE.Group();
    trolley.position.set(0, gantryH - 0.5, 0);
    root.add(trolley);

    const tBody = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.85, 4.0), yellowMat);
    trolley.add(tBody);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.7, 1.7), cabGlassMat);
    cab.position.set(1.25, -1.25, 1.6);
    trolley.add(cab);

    const ropeGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 4);
    const rL = new THREE.Mesh(ropeGeo, steelMat);
    const rR = new THREE.Mesh(ropeGeo, steelMat);
    trolley.add(rL, rR);

    const spreader = new THREE.Group();
    trolley.add(spreader);

    const sBar = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.55, 6.2), chevronMat);
    spreader.add(sBar);

    const box = new THREE.Mesh(new THREE.BoxGeometry(2.44, 2.6, 6.1), containerMat);
    box.position.y = -1.55;
    spreader.add(box);

    const state = {
      id: spec.id,
      block: spec.block,
      active: index % 5 !== 4,
      phase: (index * 0.21) % 1,
      zBase: spec.z,
      trolleyX: 0,
      drop: 5.5,
      teuCount: 84 + index * 11,
    };

    function update(effDt, elapsed) {
      if (state.active) {
        state.phase = (state.phase + effDt * 0.06) % 1.0;
        root.position.z = state.zBase + Math.sin(elapsed * 0.14 + index) * 8.5;
        state.trolleyX = Math.sin(state.phase * Math.PI * 2) * (halfSpan - 3.6);
        const hoistWave = Math.max(0, Math.sin(state.phase * Math.PI * 4));
        state.drop = 4.2 + hoistWave * 5.2;
        box.visible = state.phase < 0.55;
      }

      trolley.position.x = state.trolleyX;
      spreader.position.y = -state.drop;
      const rLen = Math.max(1.0, state.drop - 0.3);
      rL.scale.y = rLen;
      rR.scale.y = rLen;
      rL.position.set(-0.9, -rLen * 0.5, 0);
      rR.position.set(0.9, -rLen * 0.5, 0);
    }

    const pickInfo = {
      type: 'rtg',
      id: spec.id,
      title: `场桥 ${spec.id}`,
      subtitle: `${spec.block} 箱区 · 轮胎式龙门吊 (RTG)`,
      focusPoint: [spec.x, CONFIG.DECK_Y + 9, spec.z],
      cameraOffset: [26, 20, 32],
      state,
      toggleActive() {
        state.active = !state.active;
        return state.active;
      },
      getTelemetry() {
        return [
          { label: '运行状态', value: state.active ? '堆场倒箱/提箱中' : '驻车待命' },
          { label: '负责箱区', value: `${spec.block} 区` },
          { label: '跨距', value: `${spec.span} m` },
          { label: '大车坐标 Z', value: `${root.position.z.toFixed(1)} m` },
          { label: '小车偏移 X', value: `${state.trolleyX.toFixed(1)} m` },
          { label: '本班作业', value: `${state.teuCount} TEU` },
        ];
      },
    };
    root.userData.pickable = pickInfo;
    root.traverse((obj) => {
      if (obj.isMesh) obj.userData.pickable = pickInfo;
    });

    update(0, 0);
    return { group: root, state, pickInfo, update };
  }

  window.PortTwin.Cranes = { buildCranes };
})();
