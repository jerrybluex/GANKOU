/**
 * 博物馆级高精度阳逻港朱红岸桥 (STS A101-A108)、堆场轮胎式龙门吊 (RTG R201-R212) 与跨道集卡交接场桥 (R301-R303)
 * 1. 全设备采用平滑梯形/S曲线加减速与末端缓降软着陆控制器 (stepAxis)，触箱/落箱前后强制执行旋锁停顿。
 * 2. 岸桥实时对接泊位船舶动态贝位槽 (BerthController)，遵守同泊位双桥 >= 24.8m 防碰硬互锁，并在船尾/船艏安全区间外不落钩。
 * 3. 12台主堆场场桥净高 20.2m，按 YardGrid 真实抓放箱；3台跨道交接场桥在南行干道完成集卡重/空箱真实吊装交接。
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  /**
   * 平滑梯形加减速轴向运动控制器（支持末端缓降软着陆）
   */
  function stepAxis(pos, vel, target, dt, cfg) {
    const diff = target - pos;
    const dist = Math.abs(diff);
    const snapDist = cfg.snapDist !== undefined ? cfg.snapDist : 0.02;

    if (dist <= snapDist) {
      return { pos: target, vel: 0, arrived: true, accelSign: 0 };
    }

    const dir = diff > 0 ? 1 : -1;
    const maxSpeed = cfg.maxSpeed;
    const accel = cfg.accel;
    const decel = cfg.decel;
    const creepDist = cfg.creepDist || 0;
    const creepSpeed = cfg.creepSpeed || 0.75;

    let desiredMag = Math.min(maxSpeed, Math.sqrt(2 * decel * dist + creepSpeed * creepSpeed * 0.25));
    if (creepDist > 0 && dist < creepDist) {
      const creepMag = creepSpeed + (maxSpeed - creepSpeed) * (dist / creepDist) * 0.45;
      desiredMag = Math.min(desiredMag, Math.max(creepSpeed, creepMag));
    }

    const targetVel = dir * desiredMag;
    let nextVel = vel;
    if (nextVel < targetVel) {
      nextVel = Math.min(targetVel, nextVel + accel * dt);
    } else if (nextVel > targetVel) {
      nextVel = Math.max(targetVel, nextVel - decel * dt);
    }

    let nextPos = pos + nextVel * dt;
    const accelSign = nextVel - vel;

    if ((target - pos) * (target - nextPos) <= 0 || Math.abs(target - nextPos) <= snapDist) {
      nextPos = target;
      nextVel = 0;
      return { pos: nextPos, vel: 0, arrived: true, accelSign: 0 };
    }

    return { pos: nextPos, vel: nextVel, arrived: false, accelSign };
  }

  function applySteelMetricUVs(root, matSet, tileSize = 3.2) {
    if (!root || !matSet || matSet.size === 0) return;
    root.traverse((obj) => {
      if (!obj.isMesh || Array.isArray(obj.material) || !matSet.has(obj.material)) return;
      const geo = obj.geometry;
      if (!geo || (geo.userData && geo.userData.__metricUVDone)) return;
      const pos = geo.attributes && geo.attributes.position;
      const norm = geo.attributes && geo.attributes.normal;
      const uv = geo.attributes && geo.attributes.uv;
      if (!pos || !uv) return;

      if (geo.type === 'CylinderGeometry' && geo.parameters) {
        const r = Math.max(geo.parameters.radiusTop || 0, geo.parameters.radiusBottom || 0, 0.25);
        const h = geo.parameters.height || 1;
        const uScale = Math.max(0.25, (2 * Math.PI * r) / tileSize);
        const vScale = Math.max(0.25, h / tileSize);
        for (let i = 0; i < uv.count; i++) {
          uv.setXY(i, uv.getX(i) * uScale, uv.getY(i) * vScale);
        }
      } else if (norm) {
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const y = pos.getY(i);
          const z = pos.getZ(i);
          const nx = Math.abs(norm.getX(i));
          const ny = Math.abs(norm.getY(i));
          const nz = Math.abs(norm.getZ(i));
          if (nx >= ny && nx >= nz) {
            uv.setXY(i, z / tileSize, y / tileSize);
          } else if (ny >= nx && ny >= nz) {
            uv.setXY(i, x / tileSize, z / tileSize);
          } else {
            uv.setXY(i, x / tileSize, y / tileSize);
          }
        }
      }

      uv.needsUpdate = true;
      geo.userData = geo.userData || {};
      geo.userData.__metricUVDone = true;
    });
  }

  function buildCranes(scene, registry) {
    const THREE = window.THREE;
    const CONFIG = window.PortTwin.CONFIG;
    const Textures = window.PortTwin.Textures;

    const cranesGroup = new THREE.Group();
    cranesGroup.name = 'Cranes';
    scene.add(cranesGroup);

    const steelPBR = Textures.createSteelPBR();
    const paintedRed = Textures.createPaintedSteelPBR(0xd9381e, 0.30);
    const paintedDarkRed = Textures.createPaintedSteelPBR(0xb02a16, 0.35);
    const paintedYellow = Textures.createPaintedSteelPBR(0xe8ab22, 0.28);
    const paintedGrey = Textures.createPaintedSteelPBR(0x5a6572, 0.25);

    const redMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: paintedRed.map,
      normalMap: paintedRed.normalMap,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: paintedRed.roughnessMap,
      roughness: 0.88,
      metalness: 0.20,
      clearcoat: 0.48,
      clearcoatRoughness: 0.20,
      envMapIntensity: 1.2,
    });
    const darkRedMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: paintedDarkRed.map,
      normalMap: paintedDarkRed.normalMap,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: paintedDarkRed.roughnessMap,
      roughness: 0.90,
      metalness: 0.22,
      clearcoat: 0.42,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.15,
    });
    const yellowMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: paintedYellow.map,
      normalMap: paintedYellow.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughnessMap: paintedYellow.roughnessMap,
      roughness: 0.85,
      metalness: 0.20,
      clearcoat: 0.46,
      clearcoatRoughness: 0.20,
      envMapIntensity: 1.15,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xf3f1ea,
      normalMap: steelPBR.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.38,
      metalness: 0.16,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: paintedGrey.map,
      normalMap: paintedGrey.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughnessMap: paintedGrey.roughnessMap,
      roughness: 0.82,
      metalness: 0.78,
      envMapIntensity: 1.35,
    });
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: 0x242a30,
      roughness: 0.52,
      metalness: 0.65,
    });
    const steelMatSet = new Set([redMat, darkRedMat, yellowMat, whiteMat, steelMat]);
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

    const berthMap = new Map();
    if (registry && Array.isArray(registry.berths)) {
      registry.berths.forEach((b) => berthMap.set(b.id, b));
    }
    const yardGrid = registry ? registry.yardGrid : null;

    const stsList = [];
    const rtgList = [];
    const transferRtgList = [];

    CONFIG.STS_CRANES.forEach((spec, index) => {
      const sts = createSingleSTSCrane(spec, index, {
        CONFIG,
        Textures,
        redMat,
        darkRedMat,
        yellowMat,
        whiteMat,
        steelMat,
        darkSteelMat,
        steelMatSet,
        cabGlassMat,
        beaconMat,
        boomWorkLightMat,
        houseMaterials,
        chevronMat,
        containerMaterials,
        berthMap,
        yardGrid,
        registry,
        stsList,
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
        steelMatSet,
        rubberMat,
        cabGlassMat,
        chevronMat,
        containerMaterials,
        yardGrid,
        rtgList,
      });
      cranesGroup.add(rtg.group);
      rtgList.push(rtg);
      if (registry) {
        registry.pickables.push(rtg.group);
      }
    });

    if (Array.isArray(CONFIG.TRANSFER_STATIONS)) {
      CONFIG.TRANSFER_STATIONS.forEach((spec, index) => {
        const tRtg = createTransferRTGCrane(spec, index, {
          CONFIG,
          redMat,
          darkRedMat,
          yellowMat,
          whiteMat,
          steelMat,
          steelMatSet,
          rubberMat,
          cabGlassMat,
          chevronMat,
          containerMaterials,
          yardGrid,
        });
        cranesGroup.add(tRtg.group);
        transferRtgList.push(tRtg);
        if (registry) {
          registry.pickables.push(tRtg.group);
        }
      });
    }

    function update(dt, elapsed, simSpeed, onTransferComplete) {
      const effDt = dt * simSpeed;
      for (let i = 0; i < stsList.length; i++) {
        stsList[i].update(effDt, elapsed, onTransferComplete);
      }
      for (let i = 0; i < rtgList.length; i++) {
        rtgList[i].update(effDt, elapsed);
      }
      for (let i = 0; i < transferRtgList.length; i++) {
        transferRtgList[i].update(effDt, elapsed, onTransferComplete);
      }
    }

    return {
      group: cranesGroup,
      stsList,
      rtgList,
      transferRtgList,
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
      darkSteelMat,
      steelMatSet,
      cabGlassMat,
      beaconMat,
      boomWorkLightMat,
      houseMaterials,
      chevronMat,
      containerMaterials,
      berthMap,
      yardGrid,
      registry,
      stsList,
    } = mats;

    const root = new THREE.Group();
    root.position.set(spec.x, CONFIG.DECK_Y, CONFIG.PIER.TRUCK_LANE_Z);

    // 门架扩宽：net inner clearance >= 14.1m，确保 12.4m 吊具与 12.0m 集装箱全高程净空无穿模
    const legHalfX = 8.0;
    const topLegX = 7.65;
    const railHalfZ = CONFIG.PIER.RAIL_GAUGE * 0.5; // 8.0m
    const portalY = 18.6;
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

    // 1. 8轮重型台车组 + 深炭灰轮组护罩 + 低位拱角门框下横梁
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 10);
    wheelGeo.rotateX(Math.PI / 2);

    [-railHalfZ, railHalfZ].forEach((lz) => {
      [-legHalfX, legHalfX].forEach((lx) => {
        const bogie = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.95, 1.35), darkRedMat);
        bogie.position.set(lx, 1.32, lz);
        bogie.castShadow = true;
        root.add(bogie);

        // 底部深炭灰轮组护罩裙板
        const skirt = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.75, 1.42), darkSteelMat);
        skirt.position.set(lx, 0.68, lz);
        skirt.castShadow = true;
        root.add(skirt);

        [-1.7, -0.6, 0.6, 1.7].forEach((wx) => {
          const wheel = new THREE.Mesh(wheelGeo, steelMat);
          wheel.position.set(lx + wx, 0.44, lz);
          root.add(wheel);
        });

        [-2.42, 2.42].forEach((bx) => {
          const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.55, 0.95), yellowMat);
          bumper.position.set(lx + bx, 0.72, lz);
          root.add(bumper);
        });
      });

      const railSill = new THREE.Mesh(new THREE.BoxGeometry(legHalfX * 2 + 4.8, 1.15, 1.35), redMat);
      railSill.position.set(0, 2.05, lz);
      railSill.castShadow = true;
      root.add(railSill);
    });

    const reel = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.95, 14), yellowMat);
    reel.rotation.z = Math.PI / 2;
    reel.position.set(-legHalfX - 1.15, 2.5, railHalfZ + 0.55);
    reel.castShadow = true;
    root.add(reel);

    // 2. 四根粗壮箱型门腿 + 跨道低位拱形联系梁 + 巨型单对角斜箱撑
    const topLegZ = 7.2;
    const portalLegX = 7.77;
    [-1, 1].forEach((sx) => {
      [-1, 1].forEach((sz) => {
        addStrut([sx * legHalfX, 2.1, sz * railHalfZ], [sx * topLegX, boomY, sz * topLegZ], 1.22, 1.22, redMat);
      });
      // 低位重型联系梁 (y=6.4，梁底净高 5.9m > 4.07m 集卡) + 拱形腋角加强筋
      const lowTie = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, railHalfZ * 2), redMat);
      lowTie.position.set(sx * 7.85, 6.4, 0);
      lowTie.castShadow = true;
      root.add(lowTie);
      [-1, 1].forEach((sz) => {
        addStrut([sx * 7.85, 4.4, sz * 7.6], [sx * 7.85, 6.4, sz * 5.2], 0.85, 0.85, redMat);
      });

      // 中高位横向门架联系梁 (y=18.6)
      addStrut([sx * portalLegX, portalY, -7.6], [sx * portalLegX, portalY, 7.6], 0.92, 0.92, redMat);

      // 标志性巨型对角斜箱撑（陆侧下部 -> 海侧大梁下方，水平 X=±7.75 不干涉 ±6.2 吊具）
      addStrut([sx * 7.85, 6.8, 7.6], [sx * 7.65, boomY - 0.8, -7.2], 0.86, 0.86, redMat);
    });

    [-1, 1].forEach((sz) => {
      const rz = sz * (railHalfZ - 0.35);
      const tz = sz * topLegZ;
      addStrut([-portalLegX, portalY, tz], [portalLegX, portalY, tz], 1.05, 1.05, redMat);
      addStrut([-topLegX, boomY - 0.5, tz], [topLegX, boomY - 0.5, tz], 1.2, 1.2, redMat);
      addStrut([-legHalfX, 2.4, rz], [-portalLegX, portalY, tz], 0.45, 0.45, redMat, true);
      addStrut([legHalfX, 2.4, rz], [portalLegX, portalY, tz], 0.45, 0.45, redMat, true);
      addStrut([-4.6, 2.2, rz], [-7.85, 6.2, rz], 0.5, 0.5, redMat, true);
      addStrut([4.6, 2.2, rz], [7.85, 6.2, rz], 0.5, 0.5, redMat, true);
    });

    // 3. 陆侧外挂多层之字形检修扶梯塔 (沿陆侧门腿外侧 z=+8.6)
    const stairZ = railHalfZ + 0.55;
    [6.6, 12.6, 18.6, 24.4].forEach((ly, li) => {
      const lx = li % 2 === 0 ? 5.6 : -5.6;
      const plat = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.22, 1.1), yellowMat);
      plat.position.set(lx, ly, stairZ);
      root.add(plat);
    });
    addStrut([-6.6, 2.4, stairZ], [5.6, 6.6, stairZ], 0.2, 0.65, redMat);
    addStrut([5.6, 6.6, stairZ], [-5.6, 12.6, stairZ], 0.2, 0.65, redMat);
    addStrut([-5.6, 12.6, stairZ], [5.6, 18.6, stairZ], 0.2, 0.65, redMat);
    addStrut([5.6, 18.6, stairZ], [-5.6, 24.4, stairZ], 0.2, 0.65, redMat);
    addStrut([-5.6, 24.4, stairZ], [0.5, boomY - 0.4, topLegZ + 0.6], 0.2, 0.65, yellowMat);

    // 4. 非对称海侧高耸直立门塔 + 陆侧粗壮后斜撑 + 塔顶检修平台与航空障碍灯
    const towerSeaZ = -6.2;
    const upperDeckY = boomY + 5.8;
    [-1, 1].forEach((sx) => {
      // 海侧门塔主柱几乎垂直微内收直达塔顶
      addStrut([sx * topLegX, boomY, -topLegZ], [sx * 4.5, apexY, towerSeaZ], 1.15, 1.15, redMat);
      // 陆侧门腿向上延伸至机房顶部高度，再大角度斜拉至海侧塔顶
      addStrut([sx * topLegX, boomY, topLegZ], [sx * topLegX, upperDeckY + 0.4, topLegZ], 1.15, 1.15, redMat);
      addStrut([sx * topLegX, upperDeckY, topLegZ], [sx * 4.5, apexY, towerSeaZ], 0.96, 0.96, redMat);
      // 中高层门塔水平联系梁
      addStrut([sx * 6.5, upperDeckY, -6.8], [sx * topLegX, upperDeckY, topLegZ], 0.85, 0.85, redMat);

      const sheaveBox = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.7, 2.4), darkRedMat);
      sheaveBox.position.set(sx * 4.5, apexY + 0.4, towerSeaZ);
      root.add(sheaveBox);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 8), beaconMat);
      beacon.position.set(sx * 4.5, apexY + 2.3, towerSeaZ);
      root.add(beacon);
    });
    const apexBeam = new THREE.Mesh(new THREE.BoxGeometry(10.4, 1.15, 2.2), redMat);
    apexBeam.position.set(0, apexY, towerSeaZ);
    apexBeam.castShadow = true;
    root.add(apexBeam);

    // 塔顶检修平台、黄色护栏与顶部小型检修悬臂吊
    const apexPlat = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.26, 2.8), darkSteelMat);
    apexPlat.position.set(0, apexY + 1.0, towerSeaZ);
    const apexRail = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.85, 0.1), yellowMat);
    apexRail.position.set(0, apexY + 1.5, towerSeaZ - 1.35);
    const apexJib = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 3.2), redMat);
    apexJib.position.set(0, apexY + 2.1, towerSeaZ - 0.6);
    apexJib.rotation.x = 0.35;
    root.add(apexPlat, apexRail, apexJib);

    // 5. 双箱型水平悬臂大梁 (Z = -46 前伸至 +28 后伸) + 海侧上方标志性开放式三角钢桁架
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

    // 海侧上方开放式红色三角钢桁架 (z = -45.5 .. -8.5, 上弦高 boomY + 4.3)
    const trussTopY = boomY + 4.3;
    const trussNodesZ = [-43.0, -39.5, -36.0, -32.5, -29.0, -25.5, -22.0, -18.5, -15.0, -11.5];
    [-4.3, 4.3].forEach((gx) => {
      // 上弦杆 + 前斜端杆 + 近塔端衔接杆
      addStrut([gx, boomY + 0.8, -45.5], [gx, trussTopY, -43.0], 0.48, 0.48, redMat);
      addStrut([gx, trussTopY, -43.0], [gx, trussTopY, -11.5], 0.52, 0.52, redMat);
      addStrut([gx, trussTopY, -11.5], [gx, boomY + 1.0, -8.0], 0.5, 0.5, redMat);

      // 锯齿形三角斜腹杆 (Warren Truss)
      for (let ti = 0; ti < trussNodesZ.length - 1; ti++) {
        const zA = trussNodesZ[ti];
        const zB = trussNodesZ[ti + 1];
        const zMid = (zA + zB) * 0.5;
        addStrut([gx, trussTopY, zA], [gx, boomY + 0.8, zMid], 0.34, 0.34, redMat);
        addStrut([gx, boomY + 0.8, zMid], [gx, trussTopY, zB], 0.34, 0.34, redMat);
      }
    });
    for (let ti = 0; ti < trussNodesZ.length; ti += 2) {
      const topTie = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.38, 0.38), redMat);
      topTie.position.set(0, trussTopY, trussNodesZ[ti]);
      root.add(topTie);
    }

    // 海侧臂端重型防撞缓冲端架与黄色检修护栏
    const tipFrame = new THREE.Mesh(new THREE.BoxGeometry(9.8, 2.2, 2.2), redMat);
    tipFrame.position.set(0, boomY - 0.1, -45.2);
    const tipGuard = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.85, 0.12), yellowMat);
    tipGuard.position.set(0, boomY + 1.4, -46.2);
    root.add(tipFrame, tipGuard);

    // 6. 双组前后斜拉钢拉杆（前拉杆直连海侧桁架上弦节点）
    [-4.3, 4.3].forEach((gx) => {
      addStrut([gx, apexY - 0.3, towerSeaZ], [gx, trussTopY, -41.5], 0.24, 0.24, redMat, true);
      addStrut([gx, apexY - 0.3, towerSeaZ], [gx, trussTopY, -25.5], 0.22, 0.22, redMat, true);
      addStrut([gx, apexY - 0.3, towerSeaZ], [gx, boomY + 0.9, 24.5], 0.24, 0.24, redMat, true);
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

    // 8. 后置单座高架暖米白主机械房（带深炭灰钢托架 + 屋顶检修护栏）
    const rearTray = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.85, 10.4), darkSteelMat);
    rearTray.position.set(0, boomY + 1.2, 14.8);
    const house = new THREE.Mesh(new THREE.BoxGeometry(8.6, 6.4, 9.6), houseMaterials);
    house.position.set(0, boomY + 4.8, 14.8);
    house.castShadow = true;
    house.receiveShadow = true;
    root.add(rearTray, house);

    // 后主机械房屋顶检修护栏
    [-4.2, 4.2].forEach((rx) => {
      const rSide = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.95, 9.4), whiteMat);
      rSide.position.set(rx, boomY + 8.5, 14.8);
      root.add(rSide);
    });
    [10.1, 19.5].forEach((rz) => {
      const rEnd = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.95, 0.1), whiteMat);
      rEnd.position.set(0, boomY + 8.5, rz);
      root.add(rEnd);
    });

    // 9. 黄色检修走道与护栏 + 连续黑色悬垂拖链电缆弧环
    [-5.35, 5.35].forEach((wx) => {
      const walkway = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 62), yellowMat);
      walkway.position.set(wx, boomY - 0.65, -7);
      root.add(walkway);

      const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 62), yellowMat);
      handrail.position.set(wx + (wx > 0 ? 0.4 : -0.4), boomY + 0.45, -7);
      root.add(handrail);
    });

    const midPlatform = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.25, 1.5), yellowMat);
    midPlatform.position.set(0, portalY + 0.5, -topLegZ - 0.75);
    root.add(midPlatform);

    [-34, -18, 0].forEach((lz) => {
      const lightBar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 0.65), boomWorkLightMat);
      lightBar.position.set(0, boomY - 1.15, lz);
      root.add(lightBar);
    });

    // 海侧与陆侧大梁下方连续黑色垂悬拖链电缆环
    [-38, -33.5, -29, -24.5, -20, -15.5, -11, 11.5, 16, 20.5, 25].forEach((cz) => {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.11, 5, 12, Math.PI), darkSteelMat);
      loop.position.set(-4.35, boomY - 1.05, cz);
      loop.rotation.y = Math.PI / 2;
      loop.rotation.z = Math.PI;
      root.add(loop);
    });

    // 10. 动态作业机构：橘红/黄混合小车 + 白红悬挂司机室 + 黄红头块 + 斑马纹吊具 + 品牌集装箱
    const TROLLEY_Y = boomY - 0.8; // 27.0m 相对码头甲板高程
    const trolleyGroup = new THREE.Group();
    trolleyGroup.position.set(0, TROLLEY_Y, 2.55);
    trolleyGroup.userData.dynamic = true;
    root.add(trolleyGroup);

    const trolleyFrame = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.05, 5.6), redMat);
    trolleyFrame.castShadow = true;
    const trolleyTop = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.35, 5.0), yellowMat);
    trolleyTop.position.y = 0.62;
    trolleyGroup.add(trolleyFrame, trolleyTop);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.2, 2.7), whiteMat);
    cab.position.set(2.5, -1.95, 0.6);
    const cabBase = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.36, 2.8), redMat);
    cabBase.position.set(2.5, -3.1, 0.6);
    const cabWin = new THREE.Mesh(new THREE.BoxGeometry(2.16, 1.35, 2.2), cabGlassMat);
    cabWin.position.set(2.5, -2.05, 0.6);
    trolleyGroup.add(cab, cabBase, cabWin);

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
    const sheaveGuard = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.45, 1.8), redMat);
    sheaveGuard.position.y = 1.1;
    spreaderGroup.add(headblock, sheaveGuard);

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

    const carriedBox = new THREE.Mesh(
      new THREE.BoxGeometry(12.0, 2.59, 2.44),
      containerMaterials[index % containerMaterials.length]
    );
    carriedBox.position.y = -1.72;
    carriedBox.castShadow = true;
    spreaderGroup.add(carriedBox);

    // 关键高度与坐标基准
    const LANE_Z = 2.55; // 东行集卡车道 Z = -47.45 (相对 -50.0)
    const HIGH_DROP = 10.6; // 安全净空吊距：头块顶 17.375m < 门框 18.6m；箱底 19.585m > 船3层箱顶 12.3m
    const TRUCK_DROP = 22.505; // 27.0 - 22.505 - 1.72 = 2.775m 精准贴合半挂车集装箱中心
    // M8：旋锁到位-闭锁-信号确认按实机 2–4 s 量级取 2.5 s（原 0.65 s 不真实）
    const LOCK_SEC = 2.5;

    const truckSyncEnabled = !spec.apronStaging && !!spec.berthId;
    const isApronStaging = !!spec.apronStaging;
    const startGantryX = spec.x;
    const initBerth = spec.berthId ? berthMap.get(spec.berthId) || null : null;
    const initMode = initBerth && initBerth.mission === 'LOAD' ? 'load' : 'unload';

    const state = {
      id: spec.id,
      x: startGantryX,
      gantryTargetX: startGantryX,
      gantryVel: 0,
      trolleyZ: LANE_Z,
      trolleyVel: 0,
      dropDist: HIGH_DROP,
      hoistVel: 0,
      hoistSpeed: 0, // 供验收审计查看实时垂向速度
      swayZ: 0,
      swayX: 0,
      berth: spec.berth,
      berthId: spec.berthId || null,
      bayIndices: spec.bayIndices || [],
      pairSide: spec.pairSide || null,
      partnerId: spec.partnerId || null,
      active: spec.active,
      truckSyncEnabled,
      isApronStaging,
      mode: initMode, // 严格同步所属泊位航次任务：'unload' | 'load'
      phase: spec.active ? 'INIT' : 'BERTH_WAITING',
      carrying: false,
      liveryIdx: index % containerMaterials.length,
      assignedTruck: null,
      shipSlot: null,
      apronSlot: null,
      targetShipDrop: 23.0,
      targetApronDrop: 23.5,
      targetLaneZ: LANE_Z,
      lockTimer: 0,
      phaseLabel: !spec.active ? '待命检修' : '初始化对位中',
      teuCount: 142 + index * 19,
      containerNo: `CSNU${418200 + index * 137}`,
      efficiency: spec.active ? 38 + (index % 4) * 2 : 0,
    };

    if (spec.active && !isApronStaging && truckSyncEnabled) {
      state.phase = state.mode === 'unload' ? 'PICK_SHIP_SLOT' : 'WAIT_TRUCK';
    } else if (spec.active && isApronStaging) {
      state.phase = state.mode === 'unload' ? 'PICK_SHIP_SLOT' : 'PICK_APRON_SLOT';
    }

    function getBerth() {
      return state.berthId ? berthMap.get(state.berthId) || null : null;
    }

    function getAllowedBays() {
      if (!state.bayIndices || state.bayIndices.length === 0) return [];
      const partner = state.partnerId && registry && registry.stsMap ? registry.stsMap.get(state.partnerId) : null;
      if (!partner) return state.bayIndices.slice();
      const berth = getBerth();
      if (!berth) return state.bayIndices.slice();

      const allowed = [];
      for (let i = 0; i < state.bayIndices.length; i++) {
        const bIdx = state.bayIndices[i];
        const baySlot = berth.ship.slots.find((s) => s.bay === bIdx);
        if (!baySlot) continue;
        const bx = baySlot.worldX;
        if (Math.abs(bx - partner.state.x) >= 23.8 && Math.abs(bx - partner.state.gantryTargetX) >= 23.8) {
          allowed.push(bIdx);
        }
      }
      // 若互锁限制所有贝位，至少保留最外侧安全贝位
      if (allowed.length === 0) {
        allowed.push(state.pairSide === 'west' ? state.bayIndices[0] : state.bayIndices[state.bayIndices.length - 1]);
      }
      return allowed;
    }

    function setCarriedLivery(livIdx) {
      state.liveryIdx = livIdx % containerMaterials.length;
      carriedBox.material = containerMaterials[state.liveryIdx];
    }

    function applyKinematics() {
      root.position.x = state.x;
      trolleyGroup.position.z = state.trolleyZ;
      spreaderGroup.position.y = -state.dropDist;
      spreaderGroup.rotation.x = state.swayZ;
      spreaderGroup.rotation.z = state.swayX;
      carriedBox.visible = state.carrying;

      const ropeLen = Math.max(1.2, state.dropDist - 0.35);
      for (let i = 0; i < ropes.length; i++) {
        ropes[i].scale.y = ropeLen;
        ropes[i].position.y = -ropeLen * 0.5;
      }
    }

    function isClearOfShip() {
      if (!state.active) return true;
      return (
        state.trolleyZ >= -2.0 &&
        state.dropDist <= HIGH_DROP + 0.25 &&
        state.phase !== 'SHIP_LOWER' &&
        state.phase !== 'SHIP_LOCK' &&
        state.phase !== 'SHIP_HOIST'
      );
    }

    function canAcceptTruck(truck) {
      if (!state.active || !state.truckSyncEnabled) return false;
      if (state.phase !== 'WAIT_TRUCK' || state.assignedTruck !== null) return false;
      if (state.mode === 'unload') {
        // 已从船上抓下的最后吊箱在船舶PREPARING_DEPART/离泊期间仍必须安全落到空车，杜绝孤儿挂箱
        return state.carrying && !truck.hasBox;
      }
      const berth = getBerth();
      if (!berth || !berth.canReserveNewLoad(state.bayIndices, stsList)) return false;
      return !state.carrying && truck.hasBox;
    }

    function assignTruck(truck) {
      state.assignedTruck = truck;
    }

    function releaseResources() {
      const berth = getBerth();
      if (state.shipSlot && berth) {
        berth.releaseSlot(state.shipSlot, state.id);
        state.shipSlot = null;
      }
      if (state.apronSlot && yardGrid) {
        yardGrid.releaseSlot(state.apronSlot, state.id);
        state.apronSlot = null;
      }
    }

    function computeShipDrop(berth, slot, isPick) {
      const centerWorldY = isPick ? berth.getSlotTopCenterY(slot) : berth.getNextSlotCenterY(slot);
      const centerLocalY = centerWorldY - CONFIG.DECK_Y;
      return TROLLEY_Y - 1.72 - centerLocalY;
    }

    function computeApronDrop(slot, isPick) {
      const centerWorldY = isPick ? yardGrid.getSlotTopCenterY(slot) : yardGrid.getNextSlotCenterY(slot);
      const centerLocalY = centerWorldY - CONFIG.DECK_Y;
      return TROLLEY_Y - 1.72 - centerLocalY;
    }

    function updateSway(effDt, accelZ, accelX) {
      const factor = state.carrying ? 0.008 : 0.003;
      const targetZ = Math.max(-0.045, Math.min(0.045, -accelZ * factor));
      const targetX = Math.max(-0.045, Math.min(0.045, accelX * factor));
      const blend = Math.min(1, effDt * 5.0);
      state.swayZ += (targetZ - state.swayZ) * blend;
      state.swayX += (targetX - state.swayX) * blend;
    }

    function update(effDt, _elapsed, onTransferComplete) {
      if (effDt <= 0) {
        applyKinematics();
        return;
      }
      const berth = getBerth();
      state.hoistSpeed = 0;

      if (!state.active || !berth) {
        state.phaseLabel = !state.active ? '远程停机待命' : '无在泊船舶待命';
        releaseResources();
        if (state.assignedTruck && state.dropDist <= HIGH_DROP + 2.5) {
          state.assignedTruck.releaseFromCrane();
          state.assignedTruck = null;
        }
        // P1：安全收回段与工作段空载上限对齐（起升 3.0 m/s / 小车 4.5 m/s）
        if (state.dropDist > HIGH_DROP + 0.02) {
          const h = stepAxis(state.dropDist, state.hoistVel, HIGH_DROP, effDt, { maxSpeed: 3.0, accel: 3.0, decel: 3.8 });
          state.dropDist = h.pos;
          state.hoistVel = h.vel;
          state.hoistSpeed = Math.abs(h.vel);
        } else if (Math.abs(state.trolleyZ - LANE_Z) > 0.02) {
          const t = stepAxis(state.trolleyZ, state.trolleyVel, LANE_Z, effDt, { maxSpeed: 4.5, accel: 0.9, decel: 1.0 });
          state.trolleyZ = t.pos;
          state.trolleyVel = t.vel;
        }
        updateSway(effDt, 0, 0);
        applyKinematics();
        return;
      }

      const shipReady = berth.isReadyForCranes();

      // 若船舶正在离泊/航行中，允许完成在途卸船交车或装船收尾，其余空吊具安全收回待命
      if (!shipReady) {
        const finishingInFlightLoad =
          state.carrying &&
          state.mode === 'load' &&
          (berth.status === 'DOCKED' || berth.status === 'PREPARING_DEPART') &&
          ['PICK_SHIP_SLOT', 'GANTRY_TO_SHIP', 'TROLLEY_TO_SHIP', 'SHIP_LOWER', 'SHIP_LOCK', 'SHIP_HOIST'].includes(
            state.phase
          );
        const finishingInFlightUnload =
          state.carrying &&
          state.mode === 'unload' &&
          ['SHIP_HOIST', 'TROLLEY_TO_LANE', 'WAIT_TRUCK', 'PICK_APRON_SLOT', 'GANTRY_TO_APRON', 'TRUCK_LOWER', 'TRUCK_LOCK', 'TRUCK_HOIST_CLEAR'].includes(
            state.phase
          );
        const finishingEmptyHoist = !state.carrying && state.phase === 'SHIP_HOIST';

        if (!finishingInFlightLoad && !finishingInFlightUnload && !finishingEmptyHoist) {
          if (state.assignedTruck && state.dropDist <= HIGH_DROP + 2.5) {
            state.assignedTruck.releaseFromCrane();
            state.assignedTruck = null;
          }
          if (state.shipSlot && state.phase !== 'SHIP_LOWER' && state.phase !== 'SHIP_LOCK') {
            berth.releaseSlot(state.shipSlot, state.id);
            state.shipSlot = null;
          }
          if (state.apronSlot && yardGrid && !state.carrying) {
            yardGrid.releaseSlot(state.apronSlot, state.id);
            state.apronSlot = null;
          }
          if (state.phase !== 'BERTH_WAITING') {
            state.phase = 'BERTH_WAITING';
          }
        }
      }

      if (state.phase === 'BERTH_WAITING') {
        state.phaseLabel = berth.status === 'DOCKED' ? '任务待命就绪' : '泊位换船中 · 岸桥避让待命';
        // P1：待命避让段同样按工作段空载上限（起升 3.0 m/s / 小车 4.5 m/s）
        if (state.dropDist > HIGH_DROP + 0.02) {
          const h = stepAxis(state.dropDist, state.hoistVel, HIGH_DROP, effDt, { maxSpeed: 3.0, accel: 3.0, decel: 3.8 });
          state.dropDist = h.pos;
          state.hoistVel = h.vel;
          state.hoistSpeed = Math.abs(h.vel);
        } else if (Math.abs(state.trolleyZ - LANE_Z) > 0.02) {
          const t = stepAxis(state.trolleyZ, state.trolleyVel, LANE_Z, effDt, { maxSpeed: 4.5, accel: 0.9, decel: 1.0 });
          state.trolleyZ = t.pos;
          state.trolleyVel = t.vel;
          updateSway(effDt, t.accelSign / effDt, 0);
        } else if (shipReady) {
          state.carrying = false;
          state.mode = berth.mission === 'LOAD' ? 'load' : 'unload';
          if (state.mode === 'unload') {
            if (berth.reserveUnloadSlot(getAllowedBays(), state.id)) {
              // 立即释放仅做试探，进入 PICK_SHIP_SLOT 分配
            }
            const hasMine = berth.ship.slots.some(
              (s) => s.reservedBy === state.id || (s.reservedBy === null && s.stack.length > 0 && state.bayIndices.includes(s.bay))
            );
            // 释放上面的试探锁
            berth.ship.slots.forEach((s) => {
              if (s.reservedBy === state.id) s.reservedBy = null;
            });
            if (hasMine) {
              state.phase = 'PICK_SHIP_SLOT';
            }
          } else {
            const hasCap = berth.canReserveNewLoad(state.bayIndices, stsList);
            if (hasCap) {
              state.phase = isApronStaging ? 'PICK_APRON_SLOT' : 'WAIT_TRUCK';
            }
          }
        }
        applyKinematics();
        return;
      }

      // 平滑梯形加减速运动参数，取岸桥厂商实机量级：
      // 起升带载 75–90 m/min、空吊具 150–180 m/min、小车 180–300 m/min、大车 45–55 m/min
      const maxHoist = state.carrying ? 1.5 : 3.0;
      const gantryCfg = { maxSpeed: 0.9, accel: 0.4, decel: 0.5 };
      const trolleyCfg = { maxSpeed: 4.5, accel: 0.9, decel: 1.0 };

      if (state.phase === 'PICK_SHIP_SLOT') {
        state.phaseLabel = '规划船舱贝位';
        const allowed = getAllowedBays();
        const allowPrep = state.mode === 'load' && state.carrying;
        const slot =
          state.mode === 'unload'
            ? berth.reserveUnloadSlot(allowed, state.id)
            : berth.reserveLoadSlot(allowed, state.id, allowPrep);

        if (slot) {
          state.shipSlot = slot;
          state.gantryTargetX = slot.worldX;
          state.targetShipDrop = computeShipDrop(berth, slot, state.mode === 'unload');
          state.phase = 'GANTRY_TO_SHIP';
        } else if (!state.carrying) {
          // 本侧负责贝位已空/已满，平稳退回车道待命等伙伴完成最后几箱
          state.phase = 'BERTH_WAITING';
        }
      } else if (state.phase === 'GANTRY_TO_SHIP') {
        state.dropDist = HIGH_DROP;
        const gTarget = state.shipSlot ? state.shipSlot.worldX : state.x;
        state.gantryTargetX = gTarget;
        // 严格防撞：同泊位另一岸桥距离低于 23.6m 时暂停靠近
        const partner = state.partnerId && registry && registry.stsMap ? registry.stsMap.get(state.partnerId) : null;
        let blocked = false;
        if (partner) {
          const nextDir = Math.sign(gTarget - state.x);
          if (Math.abs(state.x + nextDir * 0.5 - partner.state.x) < 23.6 && Math.abs(gTarget - partner.state.x) < Math.abs(state.x - partner.state.x)) {
            blocked = true;
          }
        }
        if (!blocked) {
          const res = stepAxis(state.x, state.gantryVel, gTarget, effDt, gantryCfg);
          state.x = res.pos;
          state.gantryVel = res.vel;
          updateSway(effDt, 0, res.accelSign / effDt);
          state.phaseLabel = `大车对位贝位 (${gTarget.toFixed(0)}m)`;
          if (res.arrived) {
            state.phase = 'TROLLEY_TO_SHIP';
          }
        } else {
          state.gantryVel = 0;
          state.phaseLabel = '双桥防碰安全礼让';
        }
      } else if (state.phase === 'TROLLEY_TO_SHIP') {
        state.dropDist = HIGH_DROP;
        const targetZ = state.shipSlot ? state.shipSlot.worldZ - CONFIG.PIER.TRUCK_LANE_Z : -21.0;
        const res = stepAxis(state.trolleyZ, state.trolleyVel, targetZ, effDt, trolleyCfg);
        state.trolleyZ = res.pos;
        state.trolleyVel = res.vel;
        updateSway(effDt, res.accelSign / effDt, 0);
        state.phaseLabel = state.carrying ? '重箱稳速横移至船位' : '空具横移至船位';
        if (res.arrived) {
          state.targetShipDrop = computeShipDrop(berth, state.shipSlot, state.mode === 'unload');
          state.phase = 'SHIP_LOWER';
        }
      } else if (state.phase === 'SHIP_LOWER') {
        const res = stepAxis(state.dropDist, state.hoistVel, state.targetShipDrop, effDt, {
          maxSpeed: maxHoist,
          accel: 3.2,
          decel: 4.0,
          creepDist: 1.8,
          creepSpeed: 0.78,
        });
        state.dropDist = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        updateSway(effDt, 0, 0);
        state.phaseLabel = state.mode === 'unload' ? '缓降对位船箱抓箱' : '重箱缓降贴合船贝';
        if (res.arrived) {
          state.lockTimer = 0;
          state.phase = 'SHIP_LOCK';
        }
      } else if (state.phase === 'SHIP_LOCK') {
        state.hoistVel = 0;
        state.hoistSpeed = 0;
        state.swayZ *= 0.8;
        state.swayX *= 0.8;
        state.lockTimer += effDt;
        state.phaseLabel = state.mode === 'unload' ? '旋锁闭锁抓取中' : '旋锁开锁落箱中';
        if (state.lockTimer >= LOCK_SEC) {
          if (state.mode === 'unload') {
            const taken = berth.takeContainer(state.shipSlot);
            if (taken) {
              setCarriedLivery(taken.liveryIdx);
              state.carrying = true;
              state.containerNo = `YMLU${Math.floor(400000 + ((state.teuCount * 73) % 599999))}`;
            }
          } else {
            berth.putContainer(state.shipSlot, state.liveryIdx);
            state.carrying = false;
            state.teuCount += 2;
            berth.onMoveCompleted();
            if (typeof onTransferComplete === 'function') {
              onTransferComplete(state, '装船落贝', `${berth.vesselName}`);
            }
          }
          berth.releaseSlot(state.shipSlot, state.id);
          state.shipSlot = null;
          state.phase = 'SHIP_HOIST';
        }
      } else if (state.phase === 'SHIP_HOIST') {
        const res = stepAxis(state.dropDist, state.hoistVel, HIGH_DROP, effDt, {
          maxSpeed: maxHoist,
          accel: 3.0,
          decel: 3.8,
          creepDist: 1.2,
          creepSpeed: 1.2,
        });
        state.dropDist = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        state.phaseLabel = state.carrying ? '重箱平稳起升出海' : '空具起升至净空';
        if (res.arrived) {
          if (state.mode === 'unload' && state.carrying) {
            if (isApronStaging) {
              state.phase = 'PICK_APRON_SLOT';
            } else {
              state.targetLaneZ = LANE_Z;
              state.phase = 'TROLLEY_TO_LANE';
            }
          } else {
            // 装船落贝完成后空吊具返回车道侧继续接下一重箱（若整船已装满则回车道待命）
            state.targetLaneZ = LANE_Z;
            if (isApronStaging && berth.isReadyForCranes() && berth.getTotalBoxCount() < berth.fullCapacity) {
              state.phase = 'PICK_APRON_SLOT';
            } else {
              state.phase = 'TROLLEY_TO_LANE';
            }
          }
        }
      } else if (state.phase === 'PICK_APRON_SLOT') {
        // 仅 4# 泊位东侧 A108 岸桥对接真实 APRON_4 暂存区
        if (!yardGrid) {
          state.phase = 'BERTH_WAITING';
        } else if (state.mode === 'load' && (!berth.isReadyForCranes() || berth.getTotalBoxCount() >= berth.fullCapacity)) {
          state.phase = 'BERTH_WAITING';
        } else {
          const slot =
            state.mode === 'unload'
              ? yardGrid.reserveTransferPlace(CONFIG.APRON_STAGING.id, state.id)
              : yardGrid.reserveTransferPick(CONFIG.APRON_STAGING.id, state.id);
          if (slot) {
            state.apronSlot = slot;
            state.gantryTargetX = slot.x;
            state.targetLaneZ = slot.z - CONFIG.PIER.TRUCK_LANE_Z;
            state.targetApronDrop = computeApronDrop(slot, state.mode === 'load');
            state.phase = 'GANTRY_TO_APRON';
          } else {
            state.phase = 'BERTH_WAITING';
          }
        }
      } else if (state.phase === 'GANTRY_TO_APRON') {
        state.dropDist = HIGH_DROP;
        const res = stepAxis(state.x, state.gantryVel, state.gantryTargetX, effDt, gantryCfg);
        state.x = res.pos;
        state.gantryVel = res.vel;
        updateSway(effDt, 0, res.accelSign / effDt);
        state.phaseLabel = '大车移向东前沿暂存区';
        if (res.arrived) {
          state.phase = 'TROLLEY_TO_LANE';
        }
      } else if (state.phase === 'TROLLEY_TO_LANE') {
        state.dropDist = HIGH_DROP;
        const targetZ = isApronStaging && state.apronSlot ? state.targetLaneZ : LANE_Z;
        const res = stepAxis(state.trolleyZ, state.trolleyVel, targetZ, effDt, trolleyCfg);
        state.trolleyZ = res.pos;
        state.trolleyVel = res.vel;
        updateSway(effDt, res.accelSign / effDt, 0);
        state.phaseLabel = state.carrying ? '重箱横移至车道上空' : '空具横移至车道待命';
        if (res.arrived) {
          if (isApronStaging) {
            if (state.apronSlot) {
              state.phase = 'TRUCK_LOWER';
            } else {
              state.phase = 'BERTH_WAITING';
            }
          } else if (state.mode === 'unload' && state.carrying) {
            // 即使船已空离泊，手上的最后一箱也必须在车道上交给空集卡
            state.phase = 'WAIT_TRUCK';
          } else if (berth.isReadyForCranes() && berth.canReserveNewLoad(state.bayIndices, stsList)) {
            state.phase = 'WAIT_TRUCK';
          } else {
            state.phase = 'BERTH_WAITING';
          }
        }
      } else if (state.phase === 'WAIT_TRUCK') {
        state.trolleyZ = LANE_Z;
        state.dropDist = HIGH_DROP;
        updateSway(effDt, 0, 0);
        const holdFinalUnloadBox = state.mode === 'unload' && state.carrying;
        const canContinueLoad = state.mode === 'load' && !state.carrying && berth.canReserveNewLoad(state.bayIndices, stsList);

        if (!holdFinalUnloadBox && !canContinueLoad && !state.assignedTruck) {
          state.phase = 'BERTH_WAITING';
        } else {
          const tr = state.assignedTruck;
          if (tr) {
            state.phaseLabel = tr.parkedAtCrane ? `${tr.id} 已停稳对位` : `等待 ${tr.id} 驶入对位`;
            if (tr.parkedAtCrane && tr.speed < 0.05) {
              state.phase = 'TRUCK_LOWER';
            }
          } else {
            state.phaseLabel = holdFinalUnloadBox ? '高位悬箱 · 待空板集卡' : '待重箱集卡进位';
          }
        }
      } else if (state.phase === 'TRUCK_LOWER') {
        const targetDrop = isApronStaging ? state.targetApronDrop : TRUCK_DROP;
        const tr = state.assignedTruck;
        const res = stepAxis(state.dropDist, state.hoistVel, targetDrop, effDt, {
          maxSpeed: maxHoist,
          accel: 3.2,
          decel: 4.0,
          creepDist: 1.8,
          creepSpeed: 0.78,
        });
        state.dropDist = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        updateSway(effDt, 0, 0);
        state.phaseLabel = isApronStaging
          ? state.mode === 'unload'
            ? '暂存区缓降落箱'
            : '暂存区缓降抓箱'
          : state.mode === 'unload'
          ? `向 ${tr ? tr.id : ''} 缓降落箱`
          : `从 ${tr ? tr.id : ''} 缓降抓箱`;
        if (res.arrived) {
          state.lockTimer = 0;
          state.phase = 'TRUCK_LOCK';
        }
      } else if (state.phase === 'TRUCK_LOCK') {
        state.hoistVel = 0;
        state.hoistSpeed = 0;
        state.swayZ *= 0.8;
        state.swayX *= 0.8;
        state.lockTimer += effDt;
        state.phaseLabel = state.mode === 'unload' ? '旋锁开锁交箱中' : '旋锁闭锁提箱中';
        if (state.lockTimer >= LOCK_SEC) {
          if (isApronStaging && state.apronSlot && yardGrid) {
            if (state.mode === 'unload') {
              yardGrid.pushTop(state.apronSlot, state.liveryIdx);
              state.carrying = false;
              state.teuCount += 2;
              berth.onMoveCompleted();
              if (typeof onTransferComplete === 'function') {
                onTransferComplete(state, '卸船进暂存区', '东前沿堆场');
              }
            } else {
              const popped = yardGrid.popTop(state.apronSlot);
              if (popped) setCarriedLivery(popped.liveryIdx);
              state.carrying = true;
            }
            yardGrid.releaseSlot(state.apronSlot, state.id);
            state.apronSlot = null;
          } else {
            const tr = state.assignedTruck;
            if (state.mode === 'unload') {
              state.carrying = false;
              if (tr) tr.setLoaded(true, state.liveryIdx);
              state.teuCount += 2;
              berth.onMoveCompleted();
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
          }
          state.phase = 'TRUCK_HOIST_CLEAR';
        }
      } else if (state.phase === 'TRUCK_HOIST_CLEAR') {
        const res = stepAxis(state.dropDist, state.hoistVel, HIGH_DROP, effDt, {
          maxSpeed: maxHoist,
          accel: 3.0,
          decel: 3.8,
          creepDist: 1.2,
          creepSpeed: 1.2,
        });
        state.dropDist = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        state.phaseLabel = state.carrying ? '重箱离车稳速起升' : '空具抬升至安全净空';

        // 吊具离车至安全净空后放行集卡
        if (state.assignedTruck && state.dropDist <= 14.5) {
          state.assignedTruck.releaseFromCrane();
          state.assignedTruck = null;
        }
        if (res.arrived) {
          if (state.carrying) {
            // 装船模式：刚从重车/暂存区抓箱，前往选贝位装船
            state.phase = 'PICK_SHIP_SLOT';
          } else if (berth.isReadyForCranes() && berth.mission === 'UNLOAD') {
            // 卸船模式：继续回船上卸下一箱
            state.phase = 'PICK_SHIP_SLOT';
          } else {
            state.phase = 'BERTH_WAITING';
          }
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
      getFocusPoint() {
        return [state.x, CONFIG.DECK_Y + 20, CONFIG.PIER.TRUCK_LANE_Z - 10];
      },
      toggleActive() {
        state.active = !state.active;
        state.efficiency = state.active ? 32 + (index % 4) * 2 : 0;
        return state.active;
      },
      getTelemetry() {
        const berth = getBerth();
        return [
          { label: '运行状态', value: state.active ? '车桥/船泊协同作业中' : '停机待命' },
          { label: '协同泊位', value: berth ? `${berth.berthLabel} (${berth.vesselName})` : '--' },
          { label: '作业模式', value: isApronStaging ? '船↔东前沿暂存' : state.mode === 'unload' ? '卸船装车 (船→车)' : '提箱装船 (车→船)' },
          { label: '当前动作', value: state.phaseLabel },
          { label: '协同集卡', value: state.assignedTruck ? state.assignedTruck.id : '--' },
          { label: '大车坐标 X', value: `${state.x.toFixed(1)} m` },
          { label: '小车外伸距', value: `${(state.trolleyZ + 23).toFixed(1)} m` },
          { label: '吊具净高', value: `${(TROLLEY_Y - state.dropDist).toFixed(1)} m` },
          { label: '本班累计', value: `${state.teuCount} TEU` },
        ];
      },
    };
    applySteelMetricUVs(root, steelMatSet, 3.2);
    window.PortTwin.mergeStatic(root);

    root.userData.pickable = pickInfo;
    root.traverse((obj) => {
      if (obj.isMesh) obj.userData.pickable = pickInfo;
    });

    applyKinematics();
    return { group: root, state, pickInfo, canAcceptTruck, assignTruck, isClearOfShip, update };
  }

  /**
   * 构造 20.2m 净高八字人字腿轮胎式龙门吊 (RTG R201-R212) - 真实 YardGrid 抓放箱状态机
   */
  function createSingleRTGCrane(spec, index, mats) {
    const THREE = window.THREE;
    const {
      CONFIG,
      redMat,
      darkRedMat,
      yellowMat,
      whiteMat,
      steelMat,
      steelMatSet,
      rubberMat,
      cabGlassMat,
      chevronMat,
      containerMaterials,
      yardGrid,
      rtgList,
    } = mats;

    const root = new THREE.Group();
    root.position.set(spec.x, CONFIG.DECK_Y, spec.z);

    const halfSpan = spec.span * 0.5;
    const halfW = 4.2;
    const topHalfW = 2.6;
    const gantryH = 20.2; // 真实 5+1 场桥净高（5层箱顶 13.0m，安全横移箱底 >= 14.25m）
    const TROLLEY_Y = gantryH - 0.5; // 19.7m
    const SAFE_DROP = 2.6;
    // M8：旋锁到位-闭锁-信号确认按实机 2–4 s 量级取 2.5 s（原 0.65 s 不真实）
    const LOCK_SEC = 2.5;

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
    trolley.position.set(0, TROLLEY_Y, 0);
    trolley.userData.dynamic = true;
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

    const sBar = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.55, 6.1), chevronMat);
    spreader.add(sBar);

    const box = new THREE.Mesh(
      new THREE.BoxGeometry(2.44, 2.6, 6.1),
      containerMaterials[(index + 1) % containerMaterials.length]
    );
    box.position.y = -1.55;
    box.castShadow = true;
    spreader.add(box);

    const state = {
      id: spec.id,
      block: spec.block,
      rowRange: spec.rowRange || null,
      active: index % 5 !== 4,
      z: spec.z,
      gantryTargetZ: spec.z,
      gantryVel: 0,
      trolleyX: 0,
      trolleyVel: 0,
      drop: SAFE_DROP,
      hoistVel: 0,
      hoistSpeed: 0,
      carrying: false,
      liveryIdx: (index + 1) % containerMaterials.length,
      boxLen: 6.1,
      phase: 'PICK_JOB',
      srcSlot: null,
      dstSlot: null,
      targetDrop: SAFE_DROP,
      timer: (index * 0.4) % 1.2,
      // P2 配套：起升速度回落后，纯机械循环仍约 50–80 s；实机台时 15–25 自然箱/h，
      // 差距主要来自交箱/派工等待。每完成一抓后插入 100–140 s 派工间隔（逐台错相），
      // 使台时效率落在 16–24 箱/h；不改变任何运动速度。
      jobIdle: 0,
      teuCount: 84 + index * 11,
    };

    function applyKinematics() {
      root.position.z = state.z;
      trolley.position.x = state.trolleyX;
      spreader.position.y = -state.drop;
      box.visible = state.carrying;

      const scaleZ = state.boxLen / 6.1;
      sBar.scale.set(1, 1, scaleZ);
      box.scale.set(1, 1, scaleZ);

      const rLen = Math.max(1.0, state.drop - 0.3);
      rL.scale.y = rLen;
      rR.scale.y = rLen;
      rL.position.set(-0.9, -rLen * 0.5, 0);
      rR.position.set(0.9, -rLen * 0.5, 0);
    }

    function releaseSlots() {
      if (!yardGrid) return;
      if (state.srcSlot) {
        yardGrid.releaseSlot(state.srcSlot, state.id);
        state.srcSlot = null;
      }
      if (state.dstSlot) {
        yardGrid.releaseSlot(state.dstSlot, state.id);
        state.dstSlot = null;
      }
    }

    function computeSlotDrop(slot, isPick) {
      const centerWorldY = isPick ? yardGrid.getSlotTopCenterY(slot) : yardGrid.getNextSlotCenterY(slot);
      const centerLocalY = centerWorldY - CONFIG.DECK_Y;
      return TROLLEY_Y - 1.55 - centerLocalY;
    }

    function update(effDt) {
      if (effDt <= 0) {
        applyKinematics();
        return;
      }
      state.hoistSpeed = 0;

      if (!state.active || !yardGrid) {
        if (state.drop > SAFE_DROP + 0.02 && !state.carrying) {
          // P2 残余：非激活安全收回段空载起升同样回落到 60 m/min（1.0 m/s）量级
          const h = stepAxis(state.drop, state.hoistVel, SAFE_DROP, effDt, { maxSpeed: 1.0, accel: 0.5, decel: 0.6 });
          state.drop = h.pos;
          state.hoistVel = h.vel;
          state.hoistSpeed = Math.abs(h.vel);
        }
        applyKinematics();
        return;
      }

      // 大车 2.3 m/s 与 Liebherr / Konecranes RTG 空载 130 m/min 吻合；
      // 小车按实机 70 m/min 修正（4.2 m/s 超出 3.6 倍）
      const gantryCfg = { maxSpeed: 2.3, accel: 1.5, decel: 1.8 };
      const trolleyCfg = { maxSpeed: 1.3, accel: 0.6, decel: 0.8 };

      if (state.phase === 'PICK_JOB') {
        state.timer -= effDt;
        if (state.jobIdle > 0) {
          state.jobIdle = Math.max(0, state.jobIdle - effDt);
        } else if (state.timer <= 0) {
          const isSlotSafeFromSiblings = (slot) => {
            if (!Array.isArray(rtgList)) return true;
            for (let j = 0; j < rtgList.length; j++) {
              const other = rtgList[j];
              if (!other || other.state === state || other.state.block !== state.block) continue;
              if (
                Math.abs(slot.z - other.state.z) < 12.6 ||
                Math.abs(slot.z - other.state.gantryTargetZ) < 12.6 ||
                (other.state.dstSlot && Math.abs(slot.z - other.state.dstSlot.z) < 12.6)
              ) {
                return false;
              }
            }
            return true;
          };
          const job = yardGrid.reserveJob(state.block, state.rowRange, state.id, isSlotSafeFromSiblings);
          if (job) {
            state.srcSlot = job.srcSlot;
            state.dstSlot = job.dstSlot;
            state.boxLen = job.srcSlot.len;
            state.gantryTargetZ = job.srcSlot.z;
            state.phase = 'GANTRY_TO_SRC';
            state.jobIdle = 100 + ((index * 17) % 41); // 下一抓前的派工/交箱等待
          } else {
            state.timer = 1.0;
          }
        }
      } else if (state.phase === 'GANTRY_TO_SRC') {
        state.drop = SAFE_DROP;
        state.gantryTargetZ = state.srcSlot.z;
        const res = stepAxis(state.z, state.gantryVel, state.srcSlot.z, effDt, gantryCfg);
        state.z = res.pos;
        state.gantryVel = res.vel;
        if (res.arrived) state.phase = 'TROLLEY_TO_SRC';
      } else if (state.phase === 'TROLLEY_TO_SRC') {
        state.drop = SAFE_DROP;
        const localX = state.srcSlot.x - spec.x;
        const res = stepAxis(state.trolleyX, state.trolleyVel, localX, effDt, trolleyCfg);
        state.trolleyX = res.pos;
        state.trolleyVel = res.vel;
        if (res.arrived) {
          state.targetDrop = computeSlotDrop(state.srcSlot, true);
          state.phase = 'LOWER_SRC';
        }
      } else if (state.phase === 'LOWER_SRC') {
        // P2：RTG 起升回落实机量级——满载 30 m/min（0.5 m/s）、空载 60 m/min（1.0 m/s）
        const res = stepAxis(state.drop, state.hoistVel, state.targetDrop, effDt, {
          maxSpeed: 1.0,
          accel: 0.5,
          decel: 0.6,
          creepDist: 1.6,
          creepSpeed: 0.72,
        });
        state.drop = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        if (res.arrived) {
          state.timer = 0;
          state.phase = 'LOCK_SRC';
        }
      } else if (state.phase === 'LOCK_SRC') {
        state.hoistVel = 0;
        state.timer += effDt;
        if (state.timer >= LOCK_SEC) {
          const popped = yardGrid.popTop(state.srcSlot);
          if (popped) {
            state.liveryIdx = popped.liveryIdx;
            box.material = containerMaterials[state.liveryIdx];
            state.carrying = true;
          }
          yardGrid.releaseSlot(state.srcSlot, state.id);
          state.srcSlot = null;
          state.phase = 'HOIST_SRC';
        }
      } else if (state.phase === 'HOIST_SRC') {
        const res = stepAxis(state.drop, state.hoistVel, SAFE_DROP, effDt, {
          maxSpeed: 0.5,
          accel: 0.3,
          decel: 0.5,
          creepDist: 1.0,
          creepSpeed: 1.1,
        });
        state.drop = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        if (res.arrived) state.phase = 'GANTRY_TO_DST';
      } else if (state.phase === 'GANTRY_TO_DST') {
        state.drop = SAFE_DROP;
        state.gantryTargetZ = state.dstSlot.z;
        const res = stepAxis(state.z, state.gantryVel, state.dstSlot.z, effDt, gantryCfg);
        state.z = res.pos;
        state.gantryVel = res.vel;
        if (res.arrived) state.phase = 'TROLLEY_TO_DST';
      } else if (state.phase === 'TROLLEY_TO_DST') {
        state.drop = SAFE_DROP;
        const localX = state.dstSlot.x - spec.x;
        const res = stepAxis(state.trolleyX, state.trolleyVel, localX, effDt, trolleyCfg);
        state.trolleyX = res.pos;
        state.trolleyVel = res.vel;
        if (res.arrived) {
          state.targetDrop = computeSlotDrop(state.dstSlot, false);
          state.phase = 'LOWER_DST';
        }
      } else if (state.phase === 'LOWER_DST') {
        const res = stepAxis(state.drop, state.hoistVel, state.targetDrop, effDt, {
          maxSpeed: 0.5,
          accel: 0.3,
          decel: 0.5,
          creepDist: 1.6,
          creepSpeed: 0.7,
        });
        state.drop = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        if (res.arrived) {
          state.timer = 0;
          state.phase = 'UNLOCK_DST';
        }
      } else if (state.phase === 'UNLOCK_DST') {
        state.hoistVel = 0;
        state.timer += effDt;
        if (state.timer >= LOCK_SEC) {
          if (state.carrying) {
            yardGrid.pushTop(state.dstSlot, state.liveryIdx);
            state.carrying = false;
            state.teuCount += state.boxLen > 9 ? 2 : 1;
          }
          yardGrid.releaseSlot(state.dstSlot, state.id);
          state.dstSlot = null;
          state.phase = 'HOIST_DST';
        }
      } else if (state.phase === 'HOIST_DST') {
        const res = stepAxis(state.drop, state.hoistVel, SAFE_DROP, effDt, {
          maxSpeed: 1.0,
          accel: 0.5,
          decel: 0.6,
          creepDist: 1.0,
          creepSpeed: 1.1,
        });
        state.drop = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        if (res.arrived) {
          state.timer = 0.6;
          state.phase = 'PICK_JOB';
        }
      } else {
        releaseSlots();
        state.phase = 'PICK_JOB';
      }

      applyKinematics();
    }

    const pickInfo = {
      type: 'rtg',
      id: spec.id,
      title: `场桥 ${spec.id}`,
      subtitle: `${spec.block} 箱区 · 轮胎式龙门吊 (RTG)`,
      focusPoint: [spec.x, CONFIG.DECK_Y + 10, spec.z],
      cameraOffset: [26, 20, 32],
      state,
      getFocusPoint() {
        return [spec.x, CONFIG.DECK_Y + 10, state.z];
      },
      toggleActive() {
        state.active = !state.active;
        return state.active;
      },
      getTelemetry() {
        return [
          { label: '运行状态', value: state.active ? (state.phase === 'PICK_JOB' && state.jobIdle > 0 ? '等待派工/交箱' : '实时抓放倒箱中') : '驻车待命' },
          { label: '负责箱区', value: `${spec.block} 区` },
          { label: '跨距 / 净高', value: `${spec.span} m / ${gantryH} m` },
          { label: '大车坐标 Z', value: `${state.z.toFixed(1)} m` },
          { label: '小车偏移 X', value: `${state.trolleyX.toFixed(1)} m` },
          { label: '吊具净高', value: `${(TROLLEY_Y - state.drop).toFixed(1)} m` },
          { label: '本班作业', value: `${state.teuCount} TEU` },
        ];
      },
    };
    applySteelMetricUVs(root, steelMatSet, 3.2);
    window.PortTwin.mergeStatic(root);

    root.userData.pickable = pickInfo;
    root.traverse((obj) => {
      if (obj.isMesh) obj.userData.pickable = pickInfo;
    });

    applyKinematics();
    return { group: root, state, pickInfo, update };
  }

  /**
   * 构造跨道堆场集卡交接场桥 (R301-R303)
   * 直接在南行集卡车道与紧邻交接箱区 (T1-T3) 之间执行真实集装箱抓放，消除途中瞬变。
   */
  function createTransferRTGCrane(spec, index, mats) {
    const THREE = window.THREE;
    const {
      CONFIG,
      redMat,
      darkRedMat,
      yellowMat,
      whiteMat,
      steelMat,
      steelMatSet,
      rubberMat,
      cabGlassMat,
      chevronMat,
      containerMaterials,
      yardGrid,
      rtgList,
    } = mats;

    const root = new THREE.Group();
    root.position.set(spec.x, CONFIG.DECK_Y, spec.z);

    const halfSpan = spec.span * 0.5; // 14.0m
    const halfW = 4.2;
    const topHalfW = 2.6;
    const gantryH = 20.2;
    const TROLLEY_Y = gantryH - 0.5; // 19.7m
    const SAFE_DROP = 2.6;
    const TRUCK_DROP = 19.7 - 1.55 - 2.775; // 15.375m 精准对齐南行集卡车箱中心
    // M8：旋锁到位-闭锁-信号确认按实机 2–4 s 量级取 2.5 s（原 0.65 s 不真实）
    const LOCK_SEC = 2.5;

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

    const LANE_LOCAL_X = spec.laneX - spec.x; // 约 +3.95m
    const DOCK_BAY_Z = spec.z; // 60.0m
    const STOP_Z = DOCK_BAY_Z + 4.45; // 64.45m，确保集卡 40ft 箱中心恰好停在 Z=60.0m

    const trolley = new THREE.Group();
    trolley.position.set(LANE_LOCAL_X, TROLLEY_Y, 0);
    trolley.userData.dynamic = true;
    root.add(trolley);

    const tBody = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.85, 5.2), yellowMat);
    trolley.add(tBody);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.7, 1.7), cabGlassMat);
    cab.position.set(1.25, -1.25, 2.2);
    trolley.add(cab);

    const ropeGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 4);
    const rL = new THREE.Mesh(ropeGeo, steelMat);
    const rR = new THREE.Mesh(ropeGeo, steelMat);
    trolley.add(rL, rR);

    const spreader = new THREE.Group();
    trolley.add(spreader);

    const sBar = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.55, 12.2), chevronMat);
    spreader.add(sBar);

    const box = new THREE.Mesh(
      new THREE.BoxGeometry(2.44, 2.6, 12.0),
      containerMaterials[(index + 2) % containerMaterials.length]
    );
    box.position.y = -1.55;
    box.castShadow = true;
    spreader.add(box);

    const state = {
      id: spec.id,
      block: spec.blockId,
      active: true,
      z: DOCK_BAY_Z,
      gantryVel: 0,
      trolleyX: LANE_LOCAL_X,
      trolleyVel: 0,
      drop: SAFE_DROP,
      hoistVel: 0,
      hoistSpeed: 0,
      carrying: false,
      liveryIdx: (index + 2) % containerMaterials.length,
      phase: 'IDLE_WAIT_TRUCK',
      assignedTruck: null,
      jobMode: 'import', // 'import' (车->场) | 'export' (场->车)
      targetSlot: null,
      targetBayDrop: SAFE_DROP,
      timer: 0,
      teuCount: 120 + index * 17,
    };

    function applyKinematics() {
      root.position.z = state.z;
      trolley.position.x = state.trolleyX;
      spreader.position.y = -state.drop;
      box.visible = state.carrying;

      const rLen = Math.max(1.0, state.drop - 0.3);
      rL.scale.y = rLen;
      rR.scale.y = rLen;
      rL.position.set(-0.9, -rLen * 0.5, 0);
      rR.position.set(0.9, -rLen * 0.5, 0);
    }

    function canAcceptTruck(_truck) {
      if (!state.active || !yardGrid) return false;
      return state.phase === 'IDLE_WAIT_TRUCK' && state.assignedTruck === null;
    }

    function assignTruck(truck) {
      state.assignedTruck = truck;
      state.jobMode = truck.hasBox ? 'import' : 'export';
    }

    function computeSlotDrop(slot, isPick) {
      const centerWorldY = isPick ? yardGrid.getSlotTopCenterY(slot) : yardGrid.getNextSlotCenterY(slot);
      const centerLocalY = centerWorldY - CONFIG.DECK_Y;
      return TROLLEY_Y - 1.55 - centerLocalY;
    }

    function update(effDt, _elapsed, onTransferComplete) {
      if (effDt <= 0) {
        applyKinematics();
        return;
      }
      state.hoistSpeed = 0;

      if (!state.active || !yardGrid) {
        if (state.assignedTruck && state.drop <= SAFE_DROP + 0.5) {
          state.assignedTruck.releaseFromYardCrane();
          state.assignedTruck = null;
        }
        applyKinematics();
        return;
      }

      // 交接场桥与 RTG 同属轮胎式场桥，按实机量级修正（大车 130 m/min、小车 70 m/min）
      const gantryCfg = { maxSpeed: 2.2, accel: 2.2, decel: 2.6 };
      const trolleyCfg = { maxSpeed: 1.4, accel: 3.4, decel: 3.8 };
      // P3：起升按同型 RTG 实机量级修正——满载 33 m/min（0.55 m/s）、空载 66 m/min（1.1 m/s）
      const hoistMaxSpeed = state.carrying ? 0.55 : 1.1;
      const hoistAccel = state.carrying ? 0.3 : 0.5;
      const hoistDecel = state.carrying ? 0.5 : 0.6;

      if (state.phase === 'IDLE_WAIT_TRUCK') {
        state.drop = SAFE_DROP;
        // 确保场桥回到车道正上方待车
        if (Math.abs(state.z - DOCK_BAY_Z) > 0.03) {
          const g = stepAxis(state.z, state.gantryVel, DOCK_BAY_Z, effDt, gantryCfg);
          state.z = g.pos;
          state.gantryVel = g.vel;
        } else if (Math.abs(state.trolleyX - LANE_LOCAL_X) > 0.03) {
          const t = stepAxis(state.trolleyX, state.trolleyVel, LANE_LOCAL_X, effDt, trolleyCfg);
          state.trolleyX = t.pos;
          state.trolleyVel = t.vel;
        } else if (state.assignedTruck && state.assignedTruck.parkedAtYardCrane) {
          const tr = state.assignedTruck;
          if (tr.hasBox) {
            state.jobMode = 'import';
            state.targetSlot = yardGrid.reserveTransferPlace(spec.blockId, state.id);
            if (!state.targetSlot) {
              // 极罕见情况兜底释放
              tr.releaseFromYardCrane();
              state.assignedTruck = null;
            } else {
              state.phase = 'TRUCK_LOWER';
            }
          } else {
            state.jobMode = 'export';
            state.targetSlot = yardGrid.reserveTransferPick(spec.blockId, state.id);
            if (!state.targetSlot) {
              tr.releaseFromYardCrane();
              state.assignedTruck = null;
            } else {
              state.phase = 'GANTRY_TO_BAY';
            }
          }
        }
      } else if (state.phase === 'TRUCK_LOWER') {
        const res = stepAxis(state.drop, state.hoistVel, TRUCK_DROP, effDt, {
          maxSpeed: hoistMaxSpeed,
          accel: hoistAccel,
          decel: hoistDecel,
          creepDist: 1.8,
          creepSpeed: 0.78,
        });
        state.drop = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        if (res.arrived) {
          state.timer = 0;
          state.phase = 'TRUCK_LOCK';
        }
      } else if (state.phase === 'TRUCK_LOCK') {
        state.hoistVel = 0;
        state.timer += effDt;
        if (state.timer >= LOCK_SEC) {
          const tr = state.assignedTruck;
          if (state.jobMode === 'import') {
            if (tr) {
              state.liveryIdx = tr.liveryIdx;
              box.material = containerMaterials[state.liveryIdx];
              tr.setLoaded(false, tr.liveryIdx);
              if (typeof onTransferComplete === 'function') {
                onTransferComplete(state, '场桥接卸重箱', tr.id);
              }
            }
            state.carrying = true;
          } else {
            state.carrying = false;
            if (tr) {
              tr.setLoaded(true, state.liveryIdx);
              if (typeof onTransferComplete === 'function') {
                onTransferComplete(state, '场桥发箱装车', tr.id);
              }
            }
            state.teuCount += 2;
          }
          state.phase = 'TRUCK_HOIST_CLEAR';
        }
      } else if (state.phase === 'TRUCK_HOIST_CLEAR') {
        const res = stepAxis(state.drop, state.hoistVel, SAFE_DROP, effDt, {
          maxSpeed: hoistMaxSpeed,
          accel: hoistAccel,
          decel: hoistDecel,
          creepDist: 1.0,
          creepSpeed: 1.1,
        });
        state.drop = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        if (state.assignedTruck && state.drop <= 8.0) {
          state.assignedTruck.releaseFromYardCrane();
          state.assignedTruck = null;
        }
        if (res.arrived) {
          if (state.assignedTruck) {
            state.assignedTruck.releaseFromYardCrane();
            state.assignedTruck = null;
          }
          if (state.jobMode === 'import' && state.targetSlot) {
            state.phase = 'GANTRY_TO_BAY';
          } else {
            state.phase = 'IDLE_WAIT_TRUCK';
          }
        }
      } else if (state.phase === 'GANTRY_TO_BAY') {
        state.drop = SAFE_DROP;
        const res = stepAxis(state.z, state.gantryVel, state.targetSlot.z, effDt, gantryCfg);
        state.z = res.pos;
        state.gantryVel = res.vel;
        if (res.arrived) state.phase = 'TROLLEY_TO_BAY';
      } else if (state.phase === 'TROLLEY_TO_BAY') {
        state.drop = SAFE_DROP;
        const localX = state.targetSlot.x - spec.x;
        const res = stepAxis(state.trolleyX, state.trolleyVel, localX, effDt, trolleyCfg);
        state.trolleyX = res.pos;
        state.trolleyVel = res.vel;
        if (res.arrived) {
          state.targetBayDrop = computeSlotDrop(state.targetSlot, state.jobMode === 'export');
          state.phase = 'BAY_LOWER';
        }
      } else if (state.phase === 'BAY_LOWER') {
        const res = stepAxis(state.drop, state.hoistVel, state.targetBayDrop, effDt, {
          maxSpeed: hoistMaxSpeed,
          accel: hoistAccel,
          decel: hoistDecel,
          creepDist: 1.6,
          creepSpeed: 0.78,
        });
        state.drop = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        if (res.arrived) {
          state.timer = 0;
          state.phase = 'BAY_LOCK';
        }
      } else if (state.phase === 'BAY_LOCK') {
        state.hoistVel = 0;
        state.timer += effDt;
        if (state.timer >= LOCK_SEC) {
          if (state.jobMode === 'import') {
            yardGrid.pushTop(state.targetSlot, state.liveryIdx);
            state.carrying = false;
            state.teuCount += 2;
          } else {
            const popped = yardGrid.popTop(state.targetSlot);
            if (popped) {
              state.liveryIdx = popped.liveryIdx;
              box.material = containerMaterials[state.liveryIdx];
              state.carrying = true;
            }
          }
          yardGrid.releaseSlot(state.targetSlot, state.id);
          state.targetSlot = null;
          state.phase = 'BAY_HOIST';
        }
      } else if (state.phase === 'BAY_HOIST') {
        const res = stepAxis(state.drop, state.hoistVel, SAFE_DROP, effDt, {
          maxSpeed: hoistMaxSpeed,
          accel: hoistAccel,
          decel: hoistDecel,
          creepDist: 1.0,
          creepSpeed: 1.1,
        });
        state.drop = res.pos;
        state.hoistVel = res.vel;
        state.hoistSpeed = Math.abs(res.vel);
        if (res.arrived) {
          if (state.jobMode === 'export' && state.carrying) {
            state.phase = 'GANTRY_RETURN_TO_TRUCK';
          } else {
            state.phase = 'IDLE_WAIT_TRUCK';
          }
        }
      } else if (state.phase === 'GANTRY_RETURN_TO_TRUCK') {
        state.drop = SAFE_DROP;
        const res = stepAxis(state.z, state.gantryVel, DOCK_BAY_Z, effDt, gantryCfg);
        state.z = res.pos;
        state.gantryVel = res.vel;
        if (res.arrived) state.phase = 'TROLLEY_RETURN_TO_TRUCK';
      } else if (state.phase === 'TROLLEY_RETURN_TO_TRUCK') {
        state.drop = SAFE_DROP;
        const res = stepAxis(state.trolleyX, state.trolleyVel, LANE_LOCAL_X, effDt, trolleyCfg);
        state.trolleyX = res.pos;
        state.trolleyVel = res.vel;
        if (res.arrived) state.phase = 'TRUCK_LOWER';
      }

      applyKinematics();
    }

    const pickInfo = {
      type: 'rtg',
      id: spec.id,
      title: `交接场桥 ${spec.id}`,
      subtitle: `${spec.name} · 集卡-堆场交接门机`,
      focusPoint: [spec.x, CONFIG.DECK_Y + 10, spec.z],
      cameraOffset: [26, 20, 32],
      state,
      getFocusPoint() {
        return [spec.x, CONFIG.DECK_Y + 10, state.z];
      },
      toggleActive() {
        state.active = !state.active;
        return state.active;
      },
      getTelemetry() {
        return [
          { label: '运行状态', value: state.active ? '集卡交接作业中' : '驻车待命' },
          { label: '协同箱区', value: spec.name },
          { label: '协同集卡', value: state.assignedTruck ? state.assignedTruck.id : '--' },
          { label: '大车坐标 Z', value: `${state.z.toFixed(1)} m` },
          { label: '小车偏移 X', value: `${state.trolleyX.toFixed(1)} m` },
          { label: '吊具净高', value: `${(TROLLEY_Y - state.drop).toFixed(1)} m` },
          { label: '本班作业', value: `${state.teuCount} TEU` },
        ];
      },
    };
    applySteelMetricUVs(root, steelMatSet, 3.2);
    window.PortTwin.mergeStatic(root);

    root.userData.pickable = pickInfo;
    root.traverse((obj) => {
      if (obj.isMesh) obj.userData.pickable = pickInfo;
    });

    applyKinematics();
    return {
      group: root,
      state,
      pickInfo,
      laneX: spec.laneX,
      stopZ: STOP_Z,
      canAcceptTruck,
      assignTruck,
      update,
    };
  }

  window.PortTwin.Cranes = { buildCranes };
})();
