/**
 * 高精细港口动态船舶与铰接式集卡交通系统
 * 1. 4艘流线型弯曲船壳在泊集装箱支线船（带旋转雷达、救生艇、多涂装叠箱）
 * 2. 28艘分道航行与锚泊江轮/散货驳船（独立分道间距控制，杜绝江面船只重叠穿模）
 * 3. 18辆真铰接式港口集装箱半挂卡车（独立牵引车头 + 鹅颈骨架半挂车 + 转动车轮 + 亮红刹车灯）：
 *    采用靠右双车道分离、圆弧倒角平滑路径、拖挂牵引角真实随动、子步进防穿越与多点防碰撞礼让算法，彻底杜绝穿模。
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  function buildTraffic(scene, registry) {
    const THREE = window.THREE;
    const CONFIG = window.PortTwin.CONFIG;
    const Textures = window.PortTwin.Textures;

    const trafficGroup = new THREE.Group();
    trafficGroup.name = 'Traffic';
    scene.add(trafficGroup);

    const pbrMaps = Textures.getContainerPBRMaps();
    const hullPBR = Textures.createHullPBR();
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

    const superMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.48, metalness: 0.1 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x38454f, roughness: 0.8 });
    const lifeboatMat = new THREE.MeshStandardMaterial({ color: 0xe85a1b, roughness: 0.4 });
    const winMat = new THREE.MeshStandardMaterial({
      color: 0x13273a,
      roughness: 0.12,
      metalness: 0.85,
      emissive: 0xffd996,
      emissiveIntensity: 0.0,
    });

    // 现代前置舰桥集装箱船共享材质包
    const shipWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f4f7, roughness: 0.42, metalness: 0.08 });
    const shipDarkAccentMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.55, metalness: 0.32 });
    const shipDavitMat = new THREE.MeshStandardMaterial({ color: 0xd9a726, roughness: 0.45, metalness: 0.25 });
    const shipAccomTex = Textures.createShipAccommodationTexture();
    const shipAccomMat = new THREE.MeshStandardMaterial({
      map: shipAccomTex.map,
      emissive: 0xffe0a3,
      emissiveMap: shipAccomTex.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.44,
      metalness: 0.08,
    });
    const shipBridgeTex = Textures.createShipBridgeWindowTexture();
    const shipBridgeWinMat = new THREE.MeshStandardMaterial({
      map: shipBridgeTex.map,
      emissive: 0xffe4aa,
      emissiveMap: shipBridgeTex.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.22,
      metalness: 0.35,
    });

    const navGreenMat = new THREE.MeshBasicMaterial({ color: 0x22ff66 });
    const navRedMat = new THREE.MeshBasicMaterial({ color: 0xff3322 });
    const headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfff8e0,
      emissive: 0xffe8a6,
      emissiveIntensity: 0.0,
    });
    const taillightMat = new THREE.MeshStandardMaterial({
      color: 0xcc2222,
      emissive: 0xff2222,
      emissiveIntensity: 0.0,
    });

    if (registry) {
      registry.nightEmissives.push(
        { mat: winMat, dayIntensity: 0.0, nightIntensity: 0.95 },
        { mat: shipAccomMat, dayIntensity: 0.0, nightIntensity: 0.9 },
        { mat: shipBridgeWinMat, dayIntensity: 0.0, nightIntensity: 0.9 },
        { mat: headlightMat, dayIntensity: 0.65, nightIntensity: 2.8 },
        { mat: taillightMat, dayIntensity: 0.0, nightIntensity: 1.8 }
      );
    }

    const wakeMats = createWakeMaterials(THREE, Textures, registry);
    const shipMats = {
      whiteMat: shipWhiteMat,
      darkAccentMat: shipDarkAccentMat,
      davitMat: shipDavitMat,
      accomMat: shipAccomMat,
      bridgeWinMat: shipBridgeWinMat,
      Textures,
    };

    const aoCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    let shipAoMat = null;
    if (aoCanvas && typeof aoCanvas.getContext === 'function') {
      aoCanvas.width = 128;
      aoCanvas.height = 128;
      const actx = aoCanvas.getContext('2d');
      if (actx) {
        const grad = actx.createRadialGradient(64, 64, 18, 64, 64, 62);
        grad.addColorStop(0.0, 'rgba(3, 10, 18, 0.72)');
        grad.addColorStop(0.6, 'rgba(5, 14, 24, 0.36)');
        grad.addColorStop(1.0, 'rgba(5, 14, 24, 0.0)');
        actx.fillStyle = grad;
        actx.fillRect(0, 0, 128, 128);
        shipAoMat = new THREE.MeshBasicMaterial({
          map: new THREE.CanvasTexture(aoCanvas),
          transparent: true,
          depthWrite: false,
        });
      }
    }
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xd9cbb8, roughness: 0.85 });

    const dockedShips = [];
    const berths = [];
    const riverShips = [];
    const trucks = [];
    const radars = [];

    // 1. 4个集装箱泊位与全生命周期靠离泊调度器 (进港道 Z=-92, 泊位 Z=-70.6, 出港道 Z=-110)
    CONFIG.DOCKED_SHIPS.forEach((spec, idx) => {
      const shipObj = createSculptedContainerShip(spec, {
        containerMaterials,
        hullPBR,
        superMat,
        deckMat,
        lifeboatMat,
        winMat,
        shipMats,
        navGreenMat,
        navRedMat,
        wakeMats,
        shipAoMat,
      });
      const ship = shipObj.group;
      ship.position.set(spec.x, CONFIG.WATER_Y, spec.z);
      trafficGroup.add(ship);
      if (shipObj.radar) {
        shipObj.radar.userData.dynamic = true; // 雷达天线逐帧旋转
        radars.push(shipObj.radar);
      }
      // 必须在标记 pickable 之前合并：pickable 网格按规则不参与合并；cargoGroup/waterAO/wake/radar 均已标记 dynamic
      window.PortTwin.mergeStatic(ship);

      // 泊位动态系泊缆绳（仅靠妥时显示）
      const mooringGroup = new THREE.Group();
      mooringGroup.userData.dynamic = true;
      // 岸端 x 吸附到最近系船柱：柱位与 infrastructure.js 的 34 根实例一致
      // （MIN_X+10 起、间距 (LENGTH-20)/33，z = MIN_Z+0.95 = -61.05）
      const bollardX = (x) => {
        const { MIN_X, LENGTH } = CONFIG.PIER;
        const pitch = (LENGTH - 20) / 33;
        const i = Math.max(0, Math.min(33, Math.round((x - MIN_X - 10) / pitch)));
        return MIN_X + 10 + i * pitch;
      };
      const anchors = [
        [spec.x + spec.length * 0.36, 5.0, spec.z + spec.beam * 0.38, bollardX(spec.x + spec.length * 0.44), CONFIG.DECK_Y + 0.7, -61.05],
        [spec.x + spec.length * 0.24, 4.6, spec.z + spec.beam * 0.45, bollardX(spec.x + spec.length * 0.18), CONFIG.DECK_Y + 0.7, -61.05],
        [spec.x - spec.length * 0.36, 4.8, spec.z + spec.beam * 0.42, bollardX(spec.x - spec.length * 0.44), CONFIG.DECK_Y + 0.7, -61.05],
        [spec.x - spec.length * 0.22, 4.6, spec.z + spec.beam * 0.45, bollardX(spec.x - spec.length * 0.14), CONFIG.DECK_Y + 0.7, -61.05],
      ];
      anchors.forEach(([x1, y1, z1, x2, y2, z2]) => {
        const p1 = new THREE.Vector3(x1, y1, z1);
        const p2 = new THREE.Vector3(x2, y2, z2);
        const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
        mid.y -= 0.72;
        const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.06, 5, false), ropeMat);
        mooringGroup.add(tube);
      });
      trafficGroup.add(mooringGroup);

      const berth = createBerthController(spec, idx, shipObj, mooringGroup, CONFIG, containerMaterials);
      berths.push(berth);

      const pickInfo = {
        type: 'ship',
        id: spec.id,
        title: spec.name,
        subtitle: `${spec.berth} · 集装箱班轮`,
        focusPoint: [spec.x, 8, spec.z],
        cameraOffset: [-48, 28, 52],
        spec,
        berth,
        getFocusPoint() {
          return [ship.position.x, Math.max(4, ship.position.y + 8), ship.position.z];
        },
        getTelemetry() {
          const statusMap = {
            DOCKED: berth.mission === 'UNLOAD' ? '靠泊卸船作业中' : '靠泊装船作业中',
            PREPARING_DEPART: berth.mission === 'UNLOAD' ? '已卸空 · 解缆离泊中' : '已装满 · 解缆离泊中',
            UNBERTHING: '离泊驶出护舷中',
            SAILING_OUT: '离港驶向下游航道',
            INBOUND_QUEUE: '外档候泊进港中',
            APPROACHING: '沿进港道减速靠泊',
            BERTHING: '侧推贴靠护舷中',
          };
          const boxCount = berth.getTotalBoxCount();
          return [
            { label: '当前船舶', value: berth.vesselName },
            { label: '所属泊位', value: berth.berthLabel },
            { label: '本航次任务', value: berth.mission === 'UNLOAD' ? '进口卸空 (卸至 0 箱离泊)' : `出口装满 (装至 ${berth.fullCapacity} 箱离泊)` },
            { label: '船舶状态', value: statusMap[berth.status] || berth.status },
            { label: '甲板实箱数', value: `${boxCount} / ${berth.fullCapacity} 箱 (${berth.progress}%)` },
            { label: '累计换船轮次', value: `${berth.turnarounds} 艘次` },
          ];
        },
      };
      ship.userData.pickable = pickInfo;
      ship.traverse((m) => {
        if (m.isMesh) m.userData.pickable = pickInfo;
      });
      if (registry) {
        registry.pickables.push(ship);
        registry.shipMap.set(spec.id, { group: ship, spec, pickInfo, berth });
      }
      dockedShips.push({ group: ship, spec, phase: idx * 1.3, berth });
    });

    if (registry) {
      registry.berths = berths;
    }

    // 2. 东区散货码头靠泊散货船 + 真实卸空离泊/满载进港控制器 (registry.eastBulkBerth)
    const eastBulkShipRes = createSculptedBargeMesh(
      {
        length: 76,
        beam: 14,
        hullColor: 0x354352,
        isCargoFull: true,
        superMat,
        winMat,
        wakeMats,
        shipAoMat,
        hullTextTex: Textures.createShipHullTextTexture('长江散货 01', 'YANGTZE BULK'),
      },
      true
    );
    const eastBulkShip = eastBulkShipRes.group;
    eastBulkShip.position.set(285.4, CONFIG.WATER_Y, -70.2);
    eastBulkShip.rotation.y = 0.22;
    trafficGroup.add(eastBulkShip);
    window.PortTwin.mergeStatic(eastBulkShip);

    const eastBulkMooring = new THREE.Group();
    eastBulkMooring.userData.dynamic = true;
    [
      [262, 4.2, -62, 260, CONFIG.DECK_Y + 0.6, -56],
      [304, 4.2, -71, 302, CONFIG.DECK_Y + 0.6, -63],
    ].forEach(([x1, y1, z1, x2, y2, z2]) => {
      const p1 = new THREE.Vector3(x1, y1, z1);
      const p2 = new THREE.Vector3(x2, y2, z2);
      const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
      mid.y -= 0.6;
      eastBulkMooring.add(
        new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(p1, mid, p2), 6, 0.06, 5, false), ropeMat)
      );
    });
    trafficGroup.add(eastBulkMooring);

    const eastBulkBerth = createEastBulkBerthController(eastBulkShipRes, eastBulkMooring, CONFIG, registry);
    if (registry) {
      registry.eastBulkBerth = eastBulkBerth;
      const bulkPickInfo = {
        type: 'ship',
        id: 'EAST_BULK',
        title: eastBulkBerth.vesselName,
        subtitle: '东区散货泊位 · 江海散货船',
        focusPoint: [285.4, 7, -70.2],
        cameraOffset: [-42, 26, 48],
        getFocusPoint() {
          return [eastBulkShip.position.x, 7, eastBulkShip.position.z];
        },
        getTelemetry() {
          return [
            { label: '当前船舶', value: eastBulkBerth.vesselName },
            { label: '作业状态', value: eastBulkBerth.status === 'DOCKED' ? '散货门机卸船中' : '离/靠泊调头中' },
            { label: '剩余货舱量', value: `${Math.round((eastBulkBerth.grabsRemaining / eastBulkBerth.maxGrabs) * 100)}% (${eastBulkBerth.grabsRemaining}/${eastBulkBerth.maxGrabs} 抓)` },
            { label: '已周转航次', value: `${eastBulkBerth.turnarounds} 艘次` },
          ];
        },
      };
      eastBulkShip.userData.pickable = bulkPickInfo;
      eastBulkShip.traverse((m) => {
        if (m.isMesh) m.userData.pickable = bulkPickInfo;
      });
      registry.pickables.push(eastBulkShip);
    }
    dockedShips.push({ group: eastBulkShip, spec: { z: -70.2 }, phase: 2.7, berth: eastBulkBerth, isEastBulk: true });

    // 3. 长江航道分道船舶与锚泊船群（与 Z=-92 进港道 / Z=-110 出港道完全分层隔离）
    const downstreamLanes = [-128, -148, -168, -188];
    const upstreamLanes = [-242, -264, -286, -308];
    const laneSpeedsDown = [7.2, 8.6, 6.4, 9.2];
    const laneSpeedsUp = [6.8, 8.1, 7.5, 9.0];

    const riverVesselNames = [
      { cn: '长江集运 18', en: 'YANGTZE LINE' },
      { cn: '中远海运 22', en: 'COSCO SHIPPING' },
      { cn: '武汉新港 15', en: 'WUHAN PORT' },
      { cn: '鄂沪快航 07', en: 'YANGTZE EXPRESS' },
      { cn: '江海直达 11', en: 'RIVER-SEA LINK' },
      { cn: '长航货运 03', en: 'CHANGHANG CARGO' },
    ];

    for (let i = 0; i < 28; i++) {
      const isAnchored = i >= 20;
      const isContainerBarge = i % 2 === 0;
      const len = 36 + ((i * 19) % 34);
      const beam = 7.8 + ((i * 7) % 4.0);
      const containerHullColors = [0x1b2026, 0x20262e, 0x171c22, 0x232931];
      const bargeHullColors = [0x262d36, 0x2c3640, 0x1e262e, 0x323b46, 0x232c35];
      const nameSpec = riverVesselNames[i % riverVesselNames.length];

      const vessel = isContainerBarge
        ? createRiverFeederMesh(len, beam, containerHullColors[i % containerHullColors.length], containerMaterials, shipMats, navRedMat, navGreenMat, nameSpec)
        : createSculptedBargeMesh({
            length: len,
            beam,
            hullColor: bargeHullColors[i % bargeHullColors.length],
            isCargoFull: i % 2 === 0,
            superMat,
            winMat,
            hullTextTex: Textures.createShipHullTextTexture(nameSpec.cn, nameSpec.en),
          });

      let dir = 1;
      let laneZ = -148;
      let speed = 0;
      let startX = 0;

      if (isAnchored) {
        const aIdx = i - 20; // 0..7
        const col = aIdx % 4;
        const row = Math.floor(aIdx / 4);
        laneZ = -206 - row * 18;
        startX = -270 + col * 175 + row * 55;
        speed = 0;
      } else {
        const isDown = i % 2 === 0;
        const laneIdx = Math.floor(i / 2) % 4;
        const slotInLane = Math.floor(i / 8); // 每条泳道最多 2-3 艘
        dir = isDown ? 1 : -1;
        laneZ = isDown ? downstreamLanes[laneIdx] : upstreamLanes[laneIdx];
        speed = isDown ? laneSpeedsDown[laneIdx] : laneSpeedsUp[laneIdx];
        startX = -380 + slotInLane * 310 + laneIdx * 65;
        if (startX > 460) startX -= 920;
      }

      vessel.position.set(startX, CONFIG.WATER_Y, laneZ);
      vessel.rotation.y = dir > 0 ? 0 : Math.PI;

      let wake = null;
      if (!isAnchored) {
        wake = createWakeMesh(len, beam, wakeMats, i * 1.37);
        wake.userData.dynamic = true; // 尾迹逐帧缩放
        vessel.add(wake);
      }

      trafficGroup.add(vessel);
      window.PortTwin.mergeStatic(vessel);
      riverShips.push({
        group: vessel,
        wake,
        dir,
        speed,
        baseZ: laneZ,
        phase: i * 0.83,
        anchored: isAnchored,
      });
    }

    // 4. 高精细真铰接式港内集卡车队（18辆，靠右分道 + 圆角平滑转向 + 拖挂随动 + 防穿模礼让）
    const routes = buildTruckRoutes(CONFIG);
    const truckCount = 18;
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x191c20, roughness: 0.88 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xc8cfd8, roughness: 0.3, metalness: 0.8 });
    const chassisMat = new THREE.MeshStandardMaterial({ color: 0x2c323a, roughness: 0.62, metalness: 0.38 });
    const trailerFrameMat = new THREE.MeshStandardMaterial({ color: 0xb92b22, roughness: 0.45, metalness: 0.35 });
    const chevronMat = new THREE.MeshStandardMaterial({ map: Textures.createChevronTexture(), roughness: 0.55 });

    // 共享斯堪尼亚 R450 Highline 牵引车头材质包（白红涂装，全队共享以利静态合批）
    const cabRoofLightMat = new THREE.MeshStandardMaterial({
      color: 0xf6fbff,
      emissive: 0xdff0ff,
      emissiveIntensity: 0.55,
      roughness: 0.15,
    });
    if (registry) {
      registry.nightEmissives.push({ mat: cabRoofLightMat, dayIntensity: 0.55, nightIntensity: 2.6 });
    }
    const cabMats = {
      whiteMat: new THREE.MeshPhysicalMaterial({
        color: 0xf4f6f8,
        roughness: 0.24,
        metalness: 0.08,
        clearcoat: 0.65,
        clearcoatRoughness: 0.14,
      }),
      redMat: new THREE.MeshPhysicalMaterial({
        color: 0xd61f26,
        roughness: 0.26,
        metalness: 0.12,
        clearcoat: 0.62,
        clearcoatRoughness: 0.16,
      }),
      darkTrimMat: new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.58, metalness: 0.22 }),
      grilleMeshMat: new THREE.MeshStandardMaterial({
        map: Textures.createTruckGrilleMeshTexture(),
        roughness: 0.62,
        metalness: 0.28,
      }),
      glassMat: new THREE.MeshPhysicalMaterial({
        color: 0x101f2e,
        roughness: 0.06,
        metalness: 0.25,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.6,
      }),
      chromeMat: new THREE.MeshStandardMaterial({ color: 0xdde3ea, roughness: 0.18, metalness: 0.9 }),
      amberMat: new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.35,
        roughness: 0.3,
      }),
      roofLightMat: cabRoofLightMat,
      roofBrowMat: new THREE.MeshStandardMaterial({
        map: Textures.createTruckRoofBrowTexture(),
        roughness: 0.28,
        metalness: 0.08,
      }),
      frontBadgeMat: new THREE.MeshStandardMaterial({
        map: Textures.createTruckFrontBadgeTexture(),
        roughness: 0.28,
        metalness: 0.14,
      }),
      plateMat: new THREE.MeshStandardMaterial({
        map: Textures.createTruckPlateTexture(),
        roughness: 0.36,
        metalness: 0.06,
      }),
      sideLeftMat: new THREE.MeshStandardMaterial({
        map: Textures.createTruckSideLiveryTexture(false),
        roughness: 0.26,
        metalness: 0.08,
      }),
      sideRightMat: new THREE.MeshStandardMaterial({
        map: Textures.createTruckSideLiveryTexture(true),
        roughness: 0.26,
        metalness: 0.08,
      }),
    };

    const externalRoutes = buildExternalGateRoutes();
    const externalTruckCount = 8;

    function spawnTruck({ id, route, routeIdx, sDist, hasBox, liveryIdx, maxSpeed, isExternalGate }) {
      const boxMat = containerMaterials[liveryIdx % containerMaterials.length];
      const meshParts = createArticulatedTruckMesh({
        cabMats,
        hasBox,
        boxMat,
        wheelMat,
        rimMat,
        chassisMat,
        trailerFrameMat,
        chevronMat,
        headlightMat,
        taillightMat,
      });
      trafficGroup.add(meshParts.root);

      // 大灯真实光束：原先只有灯罩自发光，路面和前方箱体都不受光。
      // 挂在牵引头上（牵引头相对车根节点偏航），target 一并入组以便随车更新世界矩阵。
      if (registry) {
        const beam = new THREE.SpotLight(0xfff1d6, 0, 46, 0.62, 0.55, 1.4);
        beam.position.set(0, 0.95, 4.62);
        beam.target.position.set(0, 0.1, 24);
        beam.userData.nightIntensity = 30;
        meshParts.tractorGroup.add(beam, beam.target);
        registry.nightLights.push(beam);
      }

      const truckState = {
        id,
        index: trucks.length,
        routeIdx,
        isExternalGate: !!isExternalGate,
        inTurnaround: false,
        group: meshParts.root,
        tractor: meshParts.tractorGroup,
        trailer: meshParts.trailerGroup,
        boxMesh: meshParts.boxMesh,
        containerMaterials,
        liveryIdx: liveryIdx % containerMaterials.length,
        wheels: meshParts.wheels,
        brakeLights: meshParts.brakeLights,
        brakeMat: meshParts.brakeMat,
        route,
        dist: sDist,
        speed: maxSpeed * 0.75,
        maxSpeed,
        wheelAngle: 0,
        hasBox,
        assignedCrane: null,
        targetStopX: null,
        parkedAtCrane: false,
        craneCooldown: 0,
        assignedYardCrane: null,
        targetStopZ: null,
        parkedAtYardCrane: false,
        yardCooldown: 0,
        visitedPier: false,
        passedPier: false,
        yardCycles: 0,
        yielding: false,
        pts: {
          front: { x: 0, z: 0 },
          kingpin: { x: 0, z: 0 },
          mid: { x: 0, z: 0 },
          rear: { x: 0, z: 0 },
          tx: 0,
          tz: 1,
        },
        setLoaded(loaded, newLiveryIdx) {
          this.hasBox = !!loaded;
          if (typeof newLiveryIdx === 'number') {
            this.liveryIdx = newLiveryIdx % this.containerMaterials.length;
          }
          if (this.boxMesh) {
            this.boxMesh.visible = this.hasBox;
            if (this.hasBox) {
              this.boxMesh.material = this.containerMaterials[this.liveryIdx];
            }
          }
        },
        releaseFromCrane() {
          this.assignedCrane = null;
          this.targetStopX = null;
          this.parkedAtCrane = false;
          this.craneCooldown = 2.2;
          this.visitedPier = true;
        },
        releaseFromYardCrane() {
          this.assignedYardCrane = null;
          this.targetStopZ = null;
          this.parkedAtYardCrane = false;
          this.yardCooldown = 3.0;
          this.visitedPier = false;
          this.passedPier = false;
          this.yardCycles++;
        },
      };

      applyArticulatedPose(truckState, CONFIG.DECK_Y);

      const pickInfo = {
        type: 'truck',
        id: truckState.id,
        title: isExternalGate ? `疏港外集卡 ${truckState.id}` : `港内集卡 ${truckState.id}`,
        subtitle: isExternalGate ? '进出智慧卡口 · 6×4 牵引头 + 40ft 骨架挂车' : '6×4 牵引头 + 40ft 鹅颈骨架半挂车',
        focusPoint: [0, CONFIG.DECK_Y + 3, 0],
        cameraOffset: [-18, 12, 22],
        getFocusPoint() {
          return [meshParts.root.position.x, meshParts.root.position.y + 2, meshParts.root.position.z];
        },
        getTelemetry() {
          let statusStr;
          if (isExternalGate) {
            const kz = truckState.pts.kingpin.z;
            if (kz >= 190 && kz <= 212) statusStr = '通过智慧卡口称重识别';
            else if (kz > 212) statusStr = truckState.pts.tz < 0 ? '疏港大道进港中' : '疏港大道出港离场';
            else statusStr = '港内堆场转运作业中';
          } else {
            statusStr = truckState.parkedAtCrane
              ? `在岸桥 ${truckState.assignedCrane.state.id} 下装卸`
              : truckState.assignedCrane
              ? `前往岸桥 ${truckState.assignedCrane.state.id} 对位`
              : truckState.parkedAtYardCrane
              ? `在场桥 ${truckState.assignedYardCrane.state.id} 下交接`
              : truckState.assignedYardCrane
              ? `前往场桥 ${truckState.assignedYardCrane.state.id} 对位`
              : truckState.yielding
              ? '路口 / 跟车智能礼让'
              : '港内通道正常巡航';
          }
          return [
            { label: '车辆编号', value: truckState.id },
            { label: '运行线路', value: route.name },
            { label: '运行状态', value: statusStr },
            { label: '装载状态', value: truckState.hasBox ? '重箱运输 (40ft)' : '骨架空板待装' },
            { label: '当前车速', value: `${(truckState.speed * 2.4).toFixed(1)} km/h` },
            { label: '实时坐标', value: `X:${meshParts.root.position.x.toFixed(0)} Z:${meshParts.root.position.z.toFixed(0)}` },
          ];
        },
      };

      // 必须在标记 pickable 之前合并：pickable 网格按规则不参与合并
      window.PortTwin.mergeStatic(meshParts.root);

      meshParts.root.userData.pickable = pickInfo;
      meshParts.root.traverse((m) => {
        if (m.isMesh) m.userData.pickable = pickInfo;
      });
      if (registry) {
        registry.pickables.push(meshParts.root);
      }

      trucks.push(truckState);
    }

    for (let i = 0; i < truckCount; i++) {
      const routeIdx = i % routes.length;
      const route = routes[routeIdx];
      const countInRoute = Math.ceil(truckCount / routes.length);
      const slotInRoute = Math.floor(i / routes.length);
      let sDist = ((slotInRoute / countInRoute) * route.totalLength + routeIdx * 28) % route.totalLength;
      sDist = findClearSpawnDist(route, sDist, trucks);

      spawnTruck({
        id: `T${String(i + 1).padStart(2, '0')}`,
        route,
        routeIdx,
        sDist,
        hasBox: i % 3 !== 2,
        liveryIdx: i % containerMaterials.length,
        // 港区堆场道路限速 15–25 km/h：5.6–7.2 m/s（20–26 km/h）。
        // 原 10.8–13.0 m/s 在 7.5 m 转弯半径处侧向加速度达 16 m/s²，远超轮胎附着极限。
        maxSpeed: 5.6 + (i % 3) * 0.8,
        isExternalGate: false,
      });
    }

    // 8 台外集卡沿东西疏港快速路与疏港大道持续进出智慧卡口
    for (let g = 0; g < externalTruckCount; g++) {
      const eIdx = g % externalRoutes.length;
      const route = externalRoutes[eIdx];
      const slot = Math.floor(g / externalRoutes.length);
      const count = externalTruckCount / externalRoutes.length;
      const phaseOffset = eIdx === 0 ? 575 : 676; // 保证开机即可见一辆车正在过卡口进港
      let sDist = ((slot / count) * route.totalLength + phaseOffset) % route.totalLength;
      sDist = findClearSpawnDist(route, sDist, trucks);

      spawnTruck({
        id: `G${String(g + 1).padStart(2, '0')}`,
        route,
        routeIdx: routes.length + eIdx,
        sDist,
        hasBox: g % 4 !== 3,
        liveryIdx: (g * 3 + 2) % containerMaterials.length,
        maxSpeed: 11.4 + (g % 3) * 0.9,
        isExternalGate: true,
      });
    }

    if (registry) registry.trucks = trucks;

    let wakeTime = 0;

    function update(dt, elapsed, simSpeed, stsList, transferRtgList, onPortEvent) {
      const effDt = dt * simSpeed;
      if (effDt <= 0) return;

      wakeTime += effDt;
      if (wakeMats && wakeMats.shared) {
        wakeMats.shared.uTime.value = wakeTime;
      }

      for (let i = 0; i < radars.length; i++) {
        radars[i].rotation.y += effDt * 2.6;
      }

      // 更新 4 座集装箱泊位与东区散货泊位靠离泊全生命周期
      for (let i = 0; i < berths.length; i++) {
        berths[i].update(effDt, elapsed, berths, stsList, onPortEvent, eastBulkBerth);
      }
      if (eastBulkBerth) {
        eastBulkBerth.update(effDt, elapsed, berths, onPortEvent);
      }

      for (let i = 0; i < riverShips.length; i++) {
        const rs = riverShips[i];
        const bobY = Math.sin(elapsed * 1.35 + rs.phase) * 0.085;
        if (!rs.anchored) {
          rs.group.position.x += rs.dir * rs.speed * effDt;
          if (rs.group.position.x > 490) rs.group.position.x = -490;
          if (rs.group.position.x < -490) rs.group.position.x = 490;
          if (rs.wake) {
            setWakeIntensity(rs.wake, 0.94 + Math.sin(elapsed * 3.5 + rs.phase) * 0.06);
            rs.wake.position.y = (rs.wake.userData.baseY || 0.15) - bobY;
          }
        }
        rs.group.position.y = CONFIG.WATER_Y + bobY;
      }

      // 子步进物理更新（步长 <= 0.05s，防止高倍速下跨步穿模）
      const subSteps = Math.max(1, Math.ceil(effDt / 0.05));
      const stepDt = effDt / subSteps;
      const roverState = registry ? registry.rover : null;
      for (let s = 0; s < subSteps; s++) {
        stepTruckTraffic(trucks, stepDt, CONFIG, stsList, transferRtgList, berths, roverState);
      }

      // 同步刹车灯亮度与旋转车轮姿态
      for (let i = 0; i < trucks.length; i++) {
        const tr = trucks[i];
        const braking = tr.yielding || tr.parkedAtCrane || tr.parkedAtYardCrane || tr.speed < 2.0;
        tr.brakeMat.emissiveIntensity = braking ? 2.4 : 0.35;
        for (let w = 0; w < tr.wheels.length; w++) {
          tr.wheels[w].rotation.x = tr.wheelAngle;
        }
      }

      // 智慧卡口 4 组道闸自动感应抬杆与落杆
      const barriers = registry && Array.isArray(registry.gateBarriers) ? registry.gateBarriers : null;
      if (barriers) {
        for (let i = 0; i < barriers.length; i++) {
          const b = barriers[i];
          let triggered = false;
          for (let j = 0; j < trucks.length; j++) {
            const pts = trucks[j].pts;
            const checkPts = [pts.front, pts.kingpin, pts.rear];
            for (let k = 0; k < checkPts.length; k++) {
              const p = checkPts[k];
              if (Math.abs(p.x - b.x) < 3.4 && p.z >= b.z - 13.0 && p.z <= b.z + 13.0) {
                triggered = true;
                break;
              }
            }
            if (triggered) break;
          }
          const targetAngle = triggered ? 1.38 : 0;
          const step = 3.8 * effDt;
          if (b.angle < targetAngle) b.angle = Math.min(targetAngle, b.angle + step);
          else if (b.angle > targetAngle) b.angle = Math.max(targetAngle, b.angle - step);
          if (b.pivot) b.pivot.rotation.z = -b.angle;
        }
      }
    }

    return {
      group: trafficGroup,
      dockedShips,
      berths,
      riverShips,
      trucks,
      update,
    };
  }

  /**
   * 构造高精细 6x4 斯堪尼亚 R450 Highline 牵引车头 + 40ft 鹅颈骨架式半挂车（独立铰接旋转）
   */
  function createArticulatedTruckMesh({
    cabMats,
    hasBox,
    boxMat,
    wheelMat,
    rimMat,
    chassisMat,
    trailerFrameMat,
    chevronMat,
    headlightMat,
    taillightMat,
  }) {
    const THREE = window.THREE;
    const root = new THREE.Group();

    const cabWhiteMat = cabMats.whiteMat;
    const cabRedMat = cabMats.redMat;
    const cabDarkTrimMat = cabMats.darkTrimMat;
    const glassMat = cabMats.glassMat;
    const chromeMat = cabMats.chromeMat;
    const amberMat = cabMats.amberMat;
    const roofLightMat = cabMats.roofLightMat;
    // 每辆车独立的刹车灯材质（踩刹车/礼让时实时变亮）
    const brakeMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      emissive: 0xff1e1e,
      emissiveIntensity: 0.35,
      roughness: 0.25,
    });

    const wheels = [];
    const tireGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.32, 14);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.35, 10);
    rimGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.38, 8);
    hubGeo.rotateZ(Math.PI / 2);

    // 同一条车轴上的车轮共轴，绕同一条 X 轴线滚动。
    // 因此按"车轴线 (y, z)"把整轴车轮合并成"轮胎 / 轮辋+轮毂"两个网格：
    // 22 个车轮 × 3 个网格 → 6 条车轴 × 2 个网格，滚动效果完全一致，draw call 降为 1/5.5。
    const axleMap = new Map();
    function addWheel(parent, x, y, z) {
      const key = parent.uuid + '|' + y + '|' + z;
      if (!axleMap.has(key)) axleMap.set(key, { parent, y, z, xs: [] });
      axleMap.get(key).xs.push(x);
    }

    function buildAxleWheels() {
      const bgu = window.ThreeExtras && window.ThreeExtras.BufferGeometryUtils;
      const copiesOf = (geo, xs) => xs.map((x) => geo.clone().translate(x, 0, 0));
      const mergeAll = (geos) => {
        if (!bgu) return null;
        const merged = bgu.mergeGeometries(geos, false);
        geos.forEach((g) => g.dispose());
        return merged;
      };

      axleMap.forEach(({ parent, y, z, xs }) => {
        const tireGeoMerged = mergeAll(copiesOf(tireGeo, xs));
        const rimGeoMerged = mergeAll([...copiesOf(rimGeo, xs), ...copiesOf(hubGeo, xs)]);

        if (tireGeoMerged && rimGeoMerged) {
          const tire = new THREE.Mesh(tireGeoMerged, wheelMat);
          tire.position.set(0, y, z);
          tire.castShadow = true;
          const rim = new THREE.Mesh(rimGeoMerged, rimMat);
          rim.position.set(0, y, z);
          [tire, rim].forEach((m) => {
            m.userData.dynamic = true; // 整轴车轮绕车轴线滚动
            parent.add(m);
            wheels.push(m);
          });
        } else {
          // 无合并工具时退化为逐轮网格
          xs.forEach((x) => {
            [
              [tireGeo, wheelMat, true],
              [rimGeo, rimMat, false],
              [hubGeo, rimMat, false],
            ].forEach(([geo, mat, cast]) => {
              const m = new THREE.Mesh(geo, mat);
              m.position.set(x, y, z);
              m.castShadow = cast;
              m.userData.dynamic = true;
              parent.add(m);
              wheels.push(m);
            });
          });
        }
      });
    }

    // ==================== A. 牵引车头组 (中心在鞍座 X=0, Z=0，朝向 +Z，Scania R450 Highline) ====================
    const tractorGroup = new THREE.Group();
    tractorGroup.userData.mergeBoundary = true; // 牵引头相对车根节点偏航，单独成合并边界
    root.add(tractorGroup);

    // 牵引车大梁纵梁与底盘
    [-0.45, 0.45].forEach((lx) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 6.2), chassisMat);
      rail.position.set(lx, 0.92, 1.1);
      tractorGroup.add(rail);
    });

    // 鞍座（第五轮牵引盘）
    const fifthWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.58, 0.16, 12), chassisMat);
    fifthWheel.position.set(0, 1.18, 0);
    tractorGroup.add(fifthWheel);

    // 1. 高顶一体化 Highline 白色驾驶室主体
    const cabProfile = new THREE.Shape();
    cabProfile.moveTo(-1.02, 0.96);
    cabProfile.lineTo(1.60, 0.96);
    cabProfile.lineTo(1.64, 1.56);
    cabProfile.lineTo(1.56, 2.12);
    cabProfile.lineTo(1.36, 3.16);
    cabProfile.lineTo(1.26, 3.68);
    cabProfile.quadraticCurveTo(1.18, 3.88, 0.94, 3.90);
    cabProfile.lineTo(-0.88, 3.90);
    cabProfile.quadraticCurveTo(-1.02, 3.88, -1.02, 3.70);
    cabProfile.closePath();

    const cabGeo = new THREE.ExtrudeGeometry(cabProfile, {
      depth: 2.28,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    // 旋转使 Shape 的 +X 对应朝前 +Z，宽度沿 X 对称居中
    cabGeo.translate(0, 0, -1.14);
    cabGeo.rotateY(-Math.PI / 2);

    const cabBody = new THREE.Mesh(cabGeo, cabWhiteMat);
    cabBody.position.set(0, 0, 2.72);
    cabBody.castShadow = true;
    cabBody.receiveShadow = true;
    tractorGroup.add(cabBody);

    // 后部左右集成白色侧导流翼板 + 顶后空气导流唇 + 鞭状天线
    [-1.17, 1.17].forEach((wx) => {
      const sideWing = new THREE.Mesh(new THREE.BoxGeometry(0.10, 2.65, 0.34), cabWhiteMat);
      sideWing.position.set(wx, 2.38, 1.78);
      sideWing.castShadow = true;
      tractorGroup.add(sideWing);
    });
    const roofLip = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.14, 0.72), cabWhiteMat);
    roofLip.position.set(0, 3.97, 2.02);
    roofLip.rotation.x = 0.08;
    roofLip.castShadow = true;
    tractorGroup.add(roofLip);

    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.56, 6), cabDarkTrimMat);
    antenna.position.set(-0.78, 4.18, 2.35);
    tractorGroup.add(antenna);

    // 2. 高顶前额区域："Van de Walle" 标志板 + 左右黑框顶灯 + 鲜红前额饰带
    const roofBrow = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.44), cabMats.roofBrowMat);
    roofBrow.position.set(0, 3.58, 4.08);
    roofBrow.rotation.x = -0.18;
    tractorGroup.add(roofBrow);

    [-0.90, 0.90].forEach((lx) => {
      const yaw = lx > 0 ? 0.14 : -0.14;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.06), cabDarkTrimMat);
      frame.position.set(lx, 3.56, 4.06);
      frame.rotation.set(-0.18, yaw, 0);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.07), roofLightMat);
      lens.position.set(lx, 3.56, 4.065);
      lens.rotation.set(-0.18, yaw, 0);
      tractorGroup.add(frame, lens);
    });

    const redBrowBand = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.14, 0.14), cabRedMat);
    redBrowBand.position.set(0, 3.22, 4.15);
    tractorGroup.add(redBrowBand);
    [-1.18, 1.18].forEach((bx) => {
      const browCap = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.14, 0.40), cabRedMat);
      browCap.position.set(bx, 3.22, 3.98);
      tractorGroup.add(browCap);
    });

    // 3. 黑色遮阳板 + 大倾角全景风挡 + 双雨刮器 + 侧窗 + 双体白色后视镜 + 补盲照地镜
    const visor = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.16, 0.22), cabDarkTrimMat);
    visor.position.set(0, 3.07, 4.21);
    visor.rotation.x = 0.14;
    tractorGroup.add(visor);

    const windshieldFrame = new THREE.Mesh(new THREE.BoxGeometry(2.24, 1.02, 0.06), cabDarkTrimMat);
    windshieldFrame.position.set(0, 2.60, 4.235);
    windshieldFrame.rotation.x = -0.20;
    tractorGroup.add(windshieldFrame);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.94, 0.06), glassMat);
    windshield.position.set(0, 2.60, 4.25);
    windshield.rotation.x = -0.20;
    tractorGroup.add(windshield);

    [-0.46, 0.46].forEach((wx) => {
      const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.04, 0.05), cabDarkTrimMat);
      wiper.position.set(wx, 2.18, 4.35);
      wiper.rotation.z = wx < 0 ? 0.04 : -0.04;
      tractorGroup.add(wiper);
    });

    [-1.215, 1.215].forEach((sx) => {
      const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.78, 1.28), glassMat);
      sideWin.position.set(sx, 2.62, 3.22);
      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.84, 0.14), cabDarkTrimMat);
      bPillar.position.set(sx, 2.62, 2.54);
      tractorGroup.add(sideWin, bPillar);
    });

    // 左右白色涂装空气动力学双体后视镜
    [-1, 1].forEach((side) => {
      const mx = side * 1.39;
      const armTop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.06), cabDarkTrimMat);
      armTop.position.set(side * 1.28, 3.04, 3.76);
      const armBot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.06), cabDarkTrimMat);
      armBot.position.set(side * 1.28, 2.40, 3.76);

      const mainPod = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.22), cabWhiteMat);
      mainPod.position.set(mx, 2.92, 3.82);
      const mainFace = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 0.05), cabDarkTrimMat);
      mainFace.position.set(mx, 2.92, 3.72);

      const widePod = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.28, 0.20), cabWhiteMat);
      widePod.position.set(side * 1.38, 2.48, 3.82);
      const wideFace = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.22, 0.05), cabDarkTrimMat);
      wideFace.position.set(side * 1.38, 2.48, 3.73);

      tractorGroup.add(armTop, armBot, mainPod, mainFace, widePod, wideFace);
    });

    // 副驾侧风挡右上角黑色补盲照地镜（面向车头左上角）
    const kerbArm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.14), cabDarkTrimMat);
    kerbArm.position.set(-0.78, 3.06, 4.24);
    const kerbMirror = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.14), cabDarkTrimMat);
    kerbMirror.position.set(-0.68, 2.96, 4.30);
    kerbMirror.rotation.z = 0.25;
    tractorGroup.add(kerbArm, kerbMirror);

    // 4. 斯堪尼亚倒梯形多层前格栅、"SCANIA" 字标与日行灯
    const cowlTrim = new THREE.Mesh(new THREE.BoxGeometry(2.20, 0.09, 0.10), cabDarkTrimMat);
    cowlTrim.position.set(0, 2.13, 4.34);
    tractorGroup.add(cowlTrim);

    [-0.90, 0.90].forEach((lx) => {
      const drlFrame = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.13, 0.08), cabDarkTrimMat);
      drlFrame.position.set(lx, 1.97, 4.39);
      const drlLens = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.09, 0.09), roofLightMat);
      drlLens.position.set(lx, 1.97, 4.395);
      tractorGroup.add(drlFrame, drlLens);
    });

    const frontBadge = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 0.28), cabMats.frontBadgeMat);
    frontBadge.position.set(0, 1.95, 4.415);
    tractorGroup.add(frontBadge);

    const grilleBacking = new THREE.Mesh(new THREE.BoxGeometry(1.62, 1.06, 0.08), cabMats.grilleMeshMat);
    grilleBacking.position.set(0, 1.32, 4.38);
    tractorGroup.add(grilleBacking);

    [
      [1.70, 1.54],
      [1.44, 1.40],
      [1.18, 1.28],
      [0.92, 1.14],
    ].forEach(([gy, gw]) => {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(gw, 0.12, 0.08), cabWhiteMat);
      slat.position.set(0, gy, 4.425);
      tractorGroup.add(slat);
    });

    [-0.88, 0.88].forEach((cx) => {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.92, 0.10), cabWhiteMat);
      cheek.position.set(cx, 1.36, 4.39);
      cheek.rotation.z = cx > 0 ? 0.14 : -0.14;
      tractorGroup.add(cheek);
    });

    // 中格栅右侧红盾狮鹫徽标 + 左下 R450 银标
    const scaniaCrest = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.04), cabRedMat);
    scaniaCrest.position.set(0.72, 1.44, 4.45);
    const r450Badge = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.03), chromeMat);
    r450Badge.position.set(-0.68, 0.78, 4.47);
    tractorGroup.add(scaniaCrest, r450Badge);

    // 5. 全红低矮前保险杠 + 灯眉 + 暖白主大灯 + 雾灯 + 欧盟车牌 FW-733-QX
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.48, 0.32), cabRedMat);
    frontBumper.position.set(0, 0.62, 4.36);
    frontBumper.castShadow = true;
    tractorGroup.add(frontBumper);

    const bumperLip = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.12, 0.34), cabRedMat);
    bumperLip.position.set(0, 0.40, 4.38);
    tractorGroup.add(bumperLip);

    const lowerIntake = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.14, 0.08), cabDarkTrimMat);
    lowerIntake.position.set(0, 0.56, 4.50);
    tractorGroup.add(lowerIntake);

    [-0.92, 0.92].forEach((lx) => {
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.18), cabRedMat);
      brow.position.set(lx, 1.01, 4.42);
      const hlBezel = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.22, 0.08), cabDarkTrimMat);
      hlBezel.position.set(lx, 0.85, 4.47);
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.15, 0.08), headlightMat);
      hl.position.set(lx, 0.86, 4.49);
      const turn = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.08), amberMat);
      turn.position.set(lx, 0.76, 4.49);
      const fogLamp = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.11, 0.07), roofLightMat);
      fogLamp.position.set(lx, 0.58, 4.49);
      tractorGroup.add(brow, hlBezel, hl, turn, fogLamp);
    });

    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.14), cabMats.plateMat);
    plate.position.set(0, 0.54, 4.535);
    tractorGroup.add(plate);

    // 6. 鲜红前轮眉弧框 + 银色双层登车踏板
    [-1.18, 1.18].forEach((fx) => {
      const archTop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 1.24), cabRedMat);
      archTop.position.set(fx, 1.12, 2.85);
      const archFront = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.52, 0.18), cabRedMat);
      archFront.position.set(fx, 0.86, 3.44);
      const archRear = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.68, 0.18), cabRedMat);
      archRear.position.set(fx, 0.78, 2.26);
      tractorGroup.add(archTop, archFront, archRear);
    });

    [-1.14, 1.14].forEach((sx) => {
      [0.52, 0.80].forEach((sy) => {
        const step = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.42), chromeMat);
        step.position.set(sx, sy, 3.68);
        tractorGroup.add(step);
      });
    });

    // 7. 车身侧涂装板（Van de Walle + 红灰斜纹 + 盲区贴，置于 ±1.22 车体外侧 1cm 防遮挡）与白色侧裙导流板
    const leftSideDecal = new THREE.Mesh(new THREE.PlaneGeometry(2.34, 1.88), cabMats.sideLeftMat);
    leftSideDecal.position.set(-1.230, 1.92, 2.94);
    leftSideDecal.rotation.y = -Math.PI / 2;
    tractorGroup.add(leftSideDecal);

    const rightSideDecal = new THREE.Mesh(new THREE.PlaneGeometry(2.34, 1.88), cabMats.sideRightMat);
    rightSideDecal.position.set(1.230, 1.92, 2.94);
    rightSideDecal.rotation.y = Math.PI / 2;
    tractorGroup.add(rightSideDecal);

    [-1.14, 1.14].forEach((sx) => {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.64, 1.98), cabWhiteMat);
      skirt.position.set(sx, 0.74, 1.08);
      skirt.castShadow = true;
      const skirtStripe = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 1.98), cabRedMat);
      skirtStripe.position.set(sx, 0.45, 1.08);
      tractorGroup.add(skirt, skirtStripe);
    });

    // 后双轴轮眉挡泥板
    [-1.08, 1.08].forEach((fx) => {
      const fender = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 2.55), chassisMat);
      fender.position.set(fx, 1.12, -1.0);
      tractorGroup.add(fender);
    });

    // 6x4 车轮：前单轮 + 后双轴双胎
    [-1.12, 1.12].forEach((wx) => addWheel(tractorGroup, wx, 0.5, 2.85));
    [-1.18, -0.82, 0.82, 1.18].forEach((wx) => {
      addWheel(tractorGroup, wx, 0.5, -0.35);
      addWheel(tractorGroup, wx, 0.5, -1.65);
    });

    // ==================== B. 40ft 鹅颈骨架半挂车组 (绕鞍座原点铰接旋转) ====================
    const trailerGroup = new THREE.Group();
    trailerGroup.userData.mergeBoundary = true; // 半挂车相对车根节点铰接偏航，单独成合并边界
    root.add(trailerGroup);

    // 双工字钢主纵梁 + 鹅颈段
    [-0.58, 0.58].forEach((gx) => {
      const mainBeam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 10.6), trailerFrameMat);
      mainBeam.position.set(gx, 1.24, -6.1);
      mainBeam.castShadow = true;
      trailerGroup.add(mainBeam);

      const neck = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 2.2), trailerFrameMat);
      neck.position.set(gx, 1.32, 0.1);
      trailerGroup.add(neck);
    });

    // 前/中/后横梁托架与黄色锁扣角柱
    [0.85, -3.5, -7.2, -11.2].forEach((bz) => {
      const bolster = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.18, 0.28), trailerFrameMat);
      bolster.position.set(0, 1.38, bz);
      trailerGroup.add(bolster);
    });

    // 收起状态的机械支撑腿 + 银色防钻入侧护栏
    [-0.92, 0.92].forEach((sx) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.16), chassisMat);
      leg.position.set(sx, 0.82, -2.5);
      trailerGroup.add(leg);

      [0.65, 0.92].forEach((ry) => {
        const guard = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 4.2), chromeMat);
        guard.position.set(sx * 1.22, ry, -4.6);
        trailerGroup.add(guard);
      });
    });

    // 尾灯/刹车灯与防钻入斜纹杠
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.26, 0.22), chevronMat);
    rearBumper.position.set(0, 0.78, -10.52);
    trailerGroup.add(rearBumper);

    const brakeLights = [];
    [-0.94, 0.94].forEach((bx) => {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.08), taillightMat);
      tl.position.set(bx, 1.18, -10.52);
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.09), brakeMat);
      bl.position.set(bx + (bx > 0 ? -0.3 : 0.3), 1.18, -10.53);
      trailerGroup.add(tl, bl);
      brakeLights.push(bl);
    });

    // 半挂车 3 轴 12 轮双胎组
    [-1.18, -0.82, 0.82, 1.18].forEach((wx) => {
      [-7.2, -8.4, -9.6].forEach((wz) => {
        addWheel(trailerGroup, wx, 0.5, wz);
      });
    });

    // 40ft 品牌涂装集装箱（始终创建以支持岸桥/堆场实时装卸切换显隐与涂装）
    const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(2.44, 2.59, 12.0), boxMat);
    boxMesh.position.set(0, 1.48 + 1.295, -4.45);
    boxMesh.castShadow = true;
    boxMesh.receiveShadow = true;
    boxMesh.visible = !!hasBox;
    boxMesh.userData.dynamic = true; // 显隐与涂装材质随装卸实时切换
    trailerGroup.add(boxMesh);

    buildAxleWheels();

    // 整车网格放到 layer 1：主相机与阴影相机可见，水体反射的镜像相机只看 layer 0，
    // 避免 26 辆车在 512px 反射图里重复画上千个 draw call（车在反射里只有几像素）。
    // 注：车体构件每件材质独立，按材质合并无收益，故不做 mergeStatic。
    root.traverse((o) => {
      if (o.isMesh) o.layers.set(1);
    });

    return {
      root,
      tractorGroup,
      trailerGroup,
      boxMesh,
      wheels,
      brakeLights,
      brakeMat,
    };
  }

  /**
   * 构造靠右分道 + 平滑圆弧倒角路径
   * 保证双向来车横向分离 4.3m（每侧右偏 2.15m），转弯半径 6.5m
   */
  function buildTruckRoutes(CONFIG) {
    const pierZ = CONFIG.PIER.TRUCK_LANE_Z; // -50
    const LANE_OFFSET = 2.55;
    const CORNER_R = 7.5;

    const rawRoutes = [
      {
        name: '西线环道 (1#引桥 ↔ 2#引桥)',
        pts: [
          [-155, 19],
          [-155, pierZ],
          [-55, pierZ],
          [-55, 98],
          [-155, 98],
        ],
      },
      {
        name: '中线环道 (2#引桥 ↔ 3#引桥)',
        pts: [
          [-55, 19],
          [-55, pierZ],
          [45, pierZ],
          [45, 98],
          [-55, 98],
        ],
      },
      {
        name: '东线环道 (3#引桥 ↔ 4#引桥)',
        pts: [
          [45, 19],
          [45, pierZ],
          [155, pierZ],
          [155, 182],
          [45, 182],
        ],
      },
      {
        name: '全港大环线 (1#引桥 ↔ 4#引桥)',
        pts: [
          [-155, 182],
          [-155, pierZ],
          [155, pierZ],
          [155, 182],
        ],
      },
    ];

    return rawRoutes.map((r) => buildSmoothedRightLaneRoute(r.name, r.pts, LANE_OFFSET, CORNER_R));
  }

  function buildExternalGateRoutes() {
    const rawExternal = [
      {
        name: '东疏港进出港环线 (快速路东 ↔ 智慧卡口 ↔ 东堆场)',
        r: 7.5,
        pts: [
          [480, 395],
          [49.5, 395],
          [49.5, 201],
          [49.5, 184.55],
          [157.55, 184.55],
          [157.55, 95.45],
          [42.45, 95.45],
          [42.45, 186],
          [40.5, 195],
          [40.5, 201],
          [40.5, 405],
          [480, 405],
          [520, 405],
          [520, 395],
        ],
      },
      {
        name: '西疏港进出港环线 (快速路西 ↔ 智慧卡口 ↔ 中西堆场)',
        r: 7.5,
        pts: [
          [-480, 405],
          [49.5, 405],
          [49.5, 201],
          [49.5, 179.45],
          [-52.45, 179.45],
          [-52.45, 100.55],
          [42.45, 100.55],
          [42.45, 186],
          [40.5, 195],
          [40.5, 201],
          [40.5, 395],
          [-480, 395],
          [-520, 395],
          [-520, 405],
        ],
      },
    ];
    return rawExternal.map((e) => smoothPolygonRoute(e.name, e.pts, e.r));
  }

  function smoothPolygonRoute(name, corners, cornerRadius) {
    const n = corners.length;
    // 用二次贝塞尔圆弧倒角替换每个转角
    const polyPts = [];
    const arcSubdiv = 10;
    for (let i = 0; i < n; i++) {
      const pPrev = corners[(i - 1 + n) % n];
      const pCurr = corners[i];
      const pNext = corners[(i + 1) % n];

      const vInX = pCurr[0] - pPrev[0];
      const vInZ = pCurr[1] - pPrev[1];
      const lenIn = Math.hypot(vInX, vInZ);

      const vOutX = pNext[0] - pCurr[0];
      const vOutZ = pNext[1] - pCurr[1];
      const lenOut = Math.hypot(vOutX, vOutZ);

      const r = Math.min(cornerRadius, lenIn * 0.35, lenOut * 0.35);
      const pStart = [pCurr[0] - (vInX / lenIn) * r, pCurr[1] - (vInZ / lenIn) * r];
      const pEnd = [pCurr[0] + (vOutX / lenOut) * r, pCurr[1] + (vOutZ / lenOut) * r];

      for (let k = 0; k <= arcSubdiv; k++) {
        const t = k / arcSubdiv;
        const mt = 1 - t;
        polyPts.push([
          mt * mt * pStart[0] + 2 * mt * t * pCurr[0] + t * t * pEnd[0],
          mt * mt * pStart[1] + 2 * mt * t * pCurr[1] + t * t * pEnd[1],
        ]);
      }
    }

    // 构建累计弧长线段表
    const segs = [];
    let totalLength = 0;
    for (let i = 0; i < polyPts.length; i++) {
      const a = polyPts[i];
      const b = polyPts[(i + 1) % polyPts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.05) continue;
      segs.push({
        ax: a[0],
        az: a[1],
        bx: b[0],
        bz: b[1],
        tx: (b[0] - a[0]) / len,
        tz: (b[1] - a[1]) / len,
        len,
        accStart: totalLength,
      });
      totalLength += len;
    }

    return { name, segs, totalLength };
  }

  function buildSmoothedRightLaneRoute(name, pts, laneOffset, cornerRadius) {
    const n = pts.length;
    // 计算每条直道向右偏移后的射线交点作为新多边形角点
    const offsetCorners = [];
    for (let i = 0; i < n; i++) {
      const pPrev = pts[(i - 1 + n) % n];
      const pCurr = pts[i];
      const pNext = pts[(i + 1) % n];

      const d1x = pCurr[0] - pPrev[0];
      const d1z = pCurr[1] - pPrev[1];
      const len1 = Math.hypot(d1x, d1z);
      const u1x = d1x / len1;
      const u1z = d1z / len1;
      // 右侧法向量: (-tz, tx)
      const n1x = -u1z;
      const n1z = u1x;

      const d2x = pNext[0] - pCurr[0];
      const d2z = pNext[1] - pCurr[1];
      const len2 = Math.hypot(d2x, d2z);
      const u2x = d2x / len2;
      const u2z = d2z / len2;
      const n2x = -u2z;
      const n2z = u2x;

      // 两条直交/非平行偏移直线的交点
      const a1 = [pCurr[0] + n1x * laneOffset, pCurr[1] + n1z * laneOffset];
      const a2 = [pCurr[0] + n2x * laneOffset, pCurr[1] + n2z * laneOffset];
      const det = u1x * (-u2z) - u1z * (-u2x);
      if (Math.abs(det) < 1e-4) {
        offsetCorners.push(a1);
      } else {
        const rhsX = a2[0] - a1[0];
        const rhsZ = a2[1] - a1[1];
        const t = (rhsX * (-u2z) - rhsZ * (-u2x)) / det;
        offsetCorners.push([a1[0] + u1x * t, a1[1] + u1z * t]);
      }
    }

    return smoothPolygonRoute(name, offsetCorners, cornerRadius);
  }

  function sampleRouteByDistance(route, dist) {
    const L = route.totalLength;
    let d = dist % L;
    if (d < 0) d += L;

    for (let i = 0; i < route.segs.length; i++) {
      const s = route.segs[i];
      if (d <= s.accStart + s.len || i === route.segs.length - 1) {
        const local = Math.max(0, Math.min(1, (d - s.accStart) / s.len));
        return {
          x: s.ax + (s.bx - s.ax) * local,
          z: s.az + (s.bz - s.az) * local,
          tx: s.tx,
          tz: s.tz,
        };
      }
    }
    const s0 = route.segs[0];
    return { x: s0.ax, z: s0.az, tx: s0.tx, tz: s0.tz };
  }

  /**
   * 确保初始生成位置不与任何已生成卡车重叠
   */
  function findClearSpawnDist(route, baseDist, existingTrucks) {
    for (let attempt = 0; attempt < 18; attempt++) {
      const candDist = (baseDist + attempt * 24) % route.totalLength;
      const kp = sampleRouteByDistance(route, candDist);
      const rear = sampleRouteByDistance(route, candDist - 9.0);
      let ok = true;
      for (let j = 0; j < existingTrucks.length; j++) {
        const ot = existingTrucks[j];
        const d1 = Math.hypot(kp.x - ot.pts.kingpin.x, kp.z - ot.pts.kingpin.z);
        const d2 = Math.hypot(kp.x - ot.pts.rear.x, kp.z - ot.pts.rear.z);
        const d3 = Math.hypot(rear.x - ot.pts.kingpin.x, rear.z - ot.pts.kingpin.z);
        if (Math.min(d1, d2, d3) < 22.0) {
          ok = false;
          break;
        }
      }
      if (ok) return candDist;
    }
    return baseDist;
  }

  /**
   * 更新牵引头与鹅颈半挂车的真实铰接位置与偏航角，并刷新 4 个防碰撞关键采样点
   */
  function applyArticulatedPose(tr, deckY) {
    const kp = sampleRouteByDistance(tr.route, tr.dist);
    const axleTarget = sampleRouteByDistance(tr.route, tr.dist - 8.4);

    const tractorYaw = Math.atan2(kp.tx, kp.tz);
    const dx = kp.x - axleTarget.x;
    const dz = kp.z - axleTarget.z;
    const trailerYaw = Math.hypot(dx, dz) > 0.1 ? Math.atan2(dx, dz) : tractorYaw;

    tr.group.position.set(kp.x, deckY, kp.z);
    tr.tractor.rotation.y = tractorYaw;
    tr.trailer.rotation.y = trailerYaw;

    const rtx = Math.sin(trailerYaw);
    const rtz = Math.cos(trailerYaw);

    tr.pts.kingpin.x = kp.x;
    tr.pts.kingpin.z = kp.z;
    tr.pts.front.x = kp.x + kp.tx * 4.4;
    tr.pts.front.z = kp.z + kp.tz * 4.4;
    tr.pts.mid.x = kp.x - rtx * 4.5;
    tr.pts.mid.z = kp.z - rtz * 4.5;
    tr.pts.rear.x = kp.x - rtx * 10.4;
    tr.pts.rear.z = kp.z - rtz * 10.4;
    tr.pts.tx = kp.tx;
    tr.pts.tz = kp.tz;
  }

  /**
   * 计算给定集卡是否需在前方交接场桥切换重/空状态（TOS 智能车流配平）
   */
  function shouldTruckUseTransferCrane(tr, berths) {
    if (!Array.isArray(berths) || berths.length === 0) return !!tr.visitedPier;
    const rIdx = tr.routeIdx;
    if (rIdx >= 0 && rIdx <= 2 && berths[rIdx]) {
      const b = berths[rIdx];
      const desiredLoaded = b.mission === 'LOAD';
      return tr.hasBox !== desiredLoaded;
    }
    // 3#全港大环线：若刚在码头装卸过则切换；若空车/重车分布偏向与在泊需求失衡则顺路调整
    if (tr.visitedPier) return true;
    let loadCount = 0;
    let unloadCount = 0;
    for (let i = 0; i < Math.min(3, berths.length); i++) {
      if (berths[i].mission === 'LOAD') loadCount++;
      else unloadCount++;
    }
    if (loadCount === 3 && !tr.hasBox) return true;
    if (unloadCount === 3 && tr.hasBox) return true;
    return false;
  }

  /**
   * 子步进防穿模车流调度：岸桥 & 交接场桥双端协同预约停靠 + TOS 智能配平 + 同向跟车 + 路口礼让
   */
  function stepTruckTraffic(trucks, stepDt, CONFIG, stsList, transferRtgList, berths, roverState) {
    const pierZ = CONFIG.PIER.TRUCK_LANE_Z;
    const pierLaneZ = pierZ + 2.55; // -47.45

    for (let i = 0; i < trucks.length; i++) {
      const tr = trucks[i];
      if (tr.craneCooldown > 0) {
        tr.craneCooldown = Math.max(0, tr.craneCooldown - stepDt);
      }
      if (tr.yardCooldown > 0) {
        tr.yardCooldown = Math.max(0, tr.yardCooldown - stepDt);
      }

      // 若已停稳在岸桥下等待/进行抓放箱，保持静止直到岸桥放行
      if (tr.parkedAtCrane) {
        if (!tr.assignedCrane || !tr.assignedCrane.state.active) {
          if (tr.assignedCrane && tr.assignedCrane.state.assignedTruck === tr) {
            tr.assignedCrane.state.assignedTruck = null;
          }
          tr.releaseFromCrane();
        } else {
          tr.speed = 0;
          tr.yielding = false;
          continue;
        }
      }

      // 若已停稳在堆场交接场桥下等待抓放箱，保持静止直到场桥放行
      if (tr.parkedAtYardCrane) {
        if (!tr.assignedYardCrane || !tr.assignedYardCrane.state.active) {
          if (tr.assignedYardCrane && tr.assignedYardCrane.state.assignedTruck === tr) {
            tr.assignedYardCrane.state.assignedTruck = null;
          }
          tr.releaseFromYardCrane();
        } else {
          tr.speed = 0;
          tr.yielding = false;
          continue;
        }
      }

      // 1) 在码头前沿东行车道上预约前方待车岸桥（外集卡不参与岸桥/交接场桥队列，专心进出卡口与疏港转运）
      const kp = tr.pts.kingpin;
      const onPierEastLane = !tr.isExternalGate && Math.abs(kp.z - pierLaneZ) < 0.55 && tr.pts.tx > 0.92;
      if (onPierEastLane) {
        tr.passedPier = true;
      }
      if (!onPierEastLane && tr.assignedCrane && !tr.parkedAtCrane) {
        if (tr.assignedCrane.state.assignedTruck === tr) {
          tr.assignedCrane.state.assignedTruck = null;
        }
        tr.assignedCrane = null;
        tr.targetStopX = null;
      }

      if (onPierEastLane && !tr.assignedCrane && tr.craneCooldown <= 0 && Array.isArray(stsList)) {
        let bestCrane = null;
        let bestDx = 999;
        for (let c = 0; c < stsList.length; c++) {
          const crane = stsList[c];
          if (!crane.canAcceptTruck(tr)) continue;
          const stopX = crane.state.x + 4.45; // 半挂车箱体居中于岸桥当前大车中心线
          const dx = stopX - kp.x;
          if (dx >= 10.0 && dx <= 52.0 && dx < bestDx) {
            bestDx = dx;
            bestCrane = crane;
          }
        }
        if (bestCrane) {
          bestCrane.assignTruck(tr);
          tr.assignedCrane = bestCrane;
          tr.targetStopX = bestCrane.state.x + 4.45;
        }
      }

      // 2) 在堆场南行干道上根据泊位任务需求动态决定是否进交接场桥 (R301-R303) 切换重/空状态
      const onSouthboundLane = !tr.isExternalGate && tr.pts.tz > 0.92 && kp.z >= 25.0 && kp.z <= 80.0;
      if (!onSouthboundLane && tr.assignedYardCrane && !tr.parkedAtYardCrane) {
        if (tr.assignedYardCrane.state.assignedTruck === tr) {
          tr.assignedYardCrane.state.assignedTruck = null;
        }
        tr.assignedYardCrane = null;
        tr.targetStopZ = null;
      }

      if (
        onSouthboundLane &&
        (tr.visitedPier || tr.passedPier) &&
        !tr.assignedCrane &&
        !tr.assignedYardCrane &&
        tr.yardCooldown <= 0 &&
        Array.isArray(transferRtgList)
      ) {
        if (shouldTruckUseTransferCrane(tr, berths)) {
          for (let y = 0; y < transferRtgList.length; y++) {
            const yCrane = transferRtgList[y];
            if (Math.abs(kp.x - yCrane.laneX) >= 0.65) continue;
            if (!yCrane.canAcceptTruck(tr)) continue;
            const dz = yCrane.stopZ - kp.z;
            if (dz >= 8.0 && dz <= 44.0) {
              yCrane.assignTruck(tr);
              tr.assignedYardCrane = yCrane;
              tr.targetStopZ = yCrane.stopZ;
              break;
            }
          }
        } else if (kp.z > 65.0) {
          // 状态已匹配泊位所需（无需倒箱）则清标直接南下环回，避免阻塞后续车流
          tr.visitedPier = false;
          tr.passedPier = false;
        }
      }

      let targetSpeed = tr.maxSpeed;
      let yielding = false;

      // 外集卡在智慧卡口称重与车牌识别区平滑减速，并在远端幕外调头换装重/空箱
      if (tr.isExternalGate) {
        if (kp.z >= 190.0 && kp.z <= 208.0) {
          targetSpeed = Math.min(targetSpeed, 4.2);
        }
        if (Math.abs(kp.x) > 505) {
          if (!tr.inTurnaround) {
            tr.inTurnaround = true;
            const nextLoaded = tr.yardCycles % 3 !== 2;
            tr.setLoaded(nextLoaded, tr.liveryIdx + 1);
            tr.yardCycles++;
          }
        } else {
          tr.inTurnaround = false;
        }
      }

      // 若已预约岸桥，逼近目标停车点时平滑减速停稳
      if (tr.assignedCrane && tr.targetStopX !== null) {
        if (!tr.assignedCrane.canAcceptTruck(tr) && tr.assignedCrane.state.assignedTruck !== tr) {
          tr.assignedCrane = null;
          tr.targetStopX = null;
        } else {
          tr.targetStopX = tr.assignedCrane.state.x + 4.45;
          const dxToStop = tr.targetStopX - kp.x;
          // 到位判据用「剩余距离 ≤ 本步行驶距离」而不是固定 0.35 m：
          // 固定阈值会把最后 0.35 m 一次性补齐，按位置差分算出的车速会虚高到 8 m/s
          if (dxToStop <= tr.speed * stepDt && dxToStop >= -1.2) {
            tr.dist = (tr.dist + dxToStop) % tr.route.totalLength;
            applyArticulatedPose(tr, CONFIG.DECK_Y);
            tr.speed = 0;
            tr.parkedAtCrane = true;
            tr.yielding = false;
            continue;
          } else if (dxToStop < 18.0 && dxToStop > 0) {
            // 制动曲线 v=√(2·a·d)，a 取常规减速度 3.5 m/s²，按下一步的位置取值：
            // 离散跟踪若按当前位置取值，车速会被 3.5·dt 的减速下限拖在曲线后面，
            // 到停车点时还剩 1 m/s 左右，到位那一步的瞬时减速度仍有 25–40 m/s²
            const approachCap = Math.sqrt(2 * 3.5 * (dxToStop - tr.speed * stepDt));
            if (approachCap < targetSpeed) targetSpeed = approachCap;
          } else if (dxToStop < -1.2) {
            if (tr.assignedCrane.state.assignedTruck === tr) {
              tr.assignedCrane.state.assignedTruck = null;
            }
            tr.assignedCrane = null;
            tr.targetStopX = null;
          }
        }
      }

      // 若已预约交接场桥，逼近目标停车点时平滑减速停稳
      if (tr.assignedYardCrane && tr.targetStopZ !== null) {
        const dzToStop = tr.targetStopZ - kp.z;
        // 同上：到位时补齐的距离不超过一步行驶距离
        if (dzToStop <= tr.speed * stepDt && dzToStop >= -1.2) {
          tr.dist = (tr.dist + dzToStop) % tr.route.totalLength;
          applyArticulatedPose(tr, CONFIG.DECK_Y);
          tr.speed = 0;
          tr.parkedAtYardCrane = true;
          tr.yielding = false;
          continue;
        } else if (dzToStop < 18.0 && dzToStop > 0) {
          // 同上：按 3.5 m/s² 制动曲线减速到停车点
          const approachCap = Math.sqrt(2 * 3.5 * (dzToStop - tr.speed * stepDt));
          if (approachCap < targetSpeed) targetSpeed = approachCap;
        } else if (dzToStop < -1.2) {
          if (tr.assignedYardCrane.state.assignedTruck === tr) {
            tr.assignedYardCrane.state.assignedTruck = null;
          }
          tr.assignedYardCrane = null;
          tr.targetStopZ = null;
        }
      }

      const fx = tr.pts.front.x;
      const fz = tr.pts.front.z;
      const tx = tr.pts.tx;
      const tz = tr.pts.tz;
      const rx = -tz;
      const rz = tx;

      // 沿自身前方弯曲轨迹的 3 点预瞄
      const probe10 = sampleRouteByDistance(tr.route, tr.dist + 10.0);
      const probe16 = sampleRouteByDistance(tr.route, tr.dist + 16.0);
      const probe22 = sampleRouteByDistance(tr.route, tr.dist + 22.0);

      for (let j = 0; j < trucks.length; j++) {
        if (i === j) continue;
        const other = trucks[j];
        const oPts = [other.pts.front, other.pts.kingpin, other.pts.mid, other.pts.rear];
        const headingDot = tx * other.pts.tx + tz * other.pts.tz;

        let minSameLaneFwd = 999;
        let minCrossFwd = 999;

        for (let k = 0; k < oPts.length; k++) {
          const ox = oPts[k].x;
          const oz = oPts[k].z;
          const vx = ox - fx;
          const vz = oz - fz;
          const fwd = vx * tx + vz * tz;
          const lat = Math.abs(vx * rx + vz * rz);

          // 弯道预瞄探针：仅同向排队进入 minSameLaneFwd，交叉/对角入弯进入 minCrossFwd 走死锁礼让裁判
          const probes = [
            { p: probe10, r: 4.0, d: 6.0 },
            { p: probe16, r: 3.6, d: 12.0 },
            { p: probe22, r: 3.2, d: 18.0 },
          ];
          for (let q = 0; q < probes.length; q++) {
            const pr = probes[q];
            const pDot = pr.p.tx * other.pts.tx + pr.p.tz * other.pts.tz;
            if (pDot > -0.75 && Math.hypot(ox - pr.p.x, oz - pr.p.z) < pr.r) {
              if (pDot > 0.35) {
                if (pr.d < minSameLaneFwd) minSameLaneFwd = pr.d;
              } else {
                if (pr.d < minCrossFwd) minCrossFwd = pr.d;
              }
            }
          }

          if (headingDot > 0.38) {
            // 同向跟驰/并线：放宽至 4.8m 覆盖弯道并入挂车尾部，杜绝直角转弯并线擦碰
            if (fwd > -1.2 && fwd < 24.0 && lat < 4.8) {
              if (fwd < minSameLaneFwd) minSameLaneFwd = fwd;
            }
          } else if (headingDot < -0.72) {
            // 对向直行及大角度错位双车道（中心距 5.1m）：仅真实入侵本车道才制动
            if (fwd > -0.8 && fwd < 16.0 && lat < 3.1) {
              if (fwd < minCrossFwd) minCrossFwd = fwd;
            }
          } else {
            if (fwd > -1.2 && fwd < 19.5 && lat < 4.8) {
              if (fwd < minCrossFwd) minCrossFwd = fwd;
            }
          }
        }

        if (minSameLaneFwd < 24.0) {
          if (minSameLaneFwd <= 7.2) {
            targetSpeed = 0;
            yielding = true;
          } else {
            const ratio = (minSameLaneFwd - 7.2) / (24.0 - 7.2);
            const cap = Math.min(other.speed + 0.5, tr.maxSpeed * ratio);
            if (cap < targetSpeed) {
              targetSpeed = Math.max(0, cap);
              yielding = true;
            }
          }
        }

        if (minCrossFwd < 19.5) {
          const ox = other.pts.front.x;
          const oz = other.pts.front.z;
          const oProbe10 = sampleRouteByDistance(other.route, other.dist + 10.0);
          const myPts = [tr.pts.front, tr.pts.kingpin, tr.pts.mid, tr.pts.rear];
          let oMinCrossFwd = 999;
          for (let k = 0; k < myPts.length; k++) {
            const mx = myPts[k].x - ox;
            const mz = myPts[k].z - oz;
            const oFwd = mx * other.pts.tx + mz * other.pts.tz;
            const oLat = Math.abs(mx * (-other.pts.tz) + mz * other.pts.tx);
            if (oFwd > -1.2 && oFwd < 19.5 && oLat < 4.5) {
              if (oFwd < oMinCrossFwd) oMinCrossFwd = oFwd;
            }
            if (Math.hypot(myPts[k].x - oProbe10.x, myPts[k].z - oProbe10.z) < 3.6) {
              if (6.0 < oMinCrossFwd) oMinCrossFwd = 6.0;
            }
          }
          // 优先让已经更深入冲突区的车辆先行；仅当双方都停住或距离几乎相等时按编号打破对称僵局
          const otherCloser = minCrossFwd > oMinCrossFwd + 1.2;
          const otherInsideFirst = minCrossFwd < 7.5 && other.speed > 0.8 && tr.speed > other.speed;
          let shouldYield = true;
          if (oMinCrossFwd >= 19.5) {
            shouldYield = true; // 单向阻挡，我方让行
          } else if (otherCloser && !otherInsideFirst) {
            shouldYield = false; // 对方离冲突点更远，我方先行清空路口
          } else if (Math.abs(minCrossFwd - oMinCrossFwd) <= 1.2 || (tr.speed < 0.8 && other.speed < 0.8)) {
            shouldYield = i > j;
          }
          if (shouldYield) {
            targetSpeed = 0;
            yielding = true;
          }
        }
      }

      // 机器狗防穿模避让：车道内或正主动抢道横穿时提前减速/急停；已停在路边礼让的机器狗不触发路口死锁
      if (roverState && Number.isFinite(roverState.x) && Number.isFinite(roverState.z)) {
        const rvx = roverState.x - fx;
        const rvz = roverState.z - fz;
        const rFwd = rvx * tx + rvz * tz;
        const signedLat = rvx * rx + rvz * rz;
        const rLat = Math.abs(signedLat);
        const rVx = roverState.vx || 0;
        const rVz = roverState.vz || 0;
        const roverSpeed = Math.hypot(rVx, rVz);
        const latSign = signedLat >= 0 ? 1 : -1;
        const intoLane = -latSign * (rVx * rx + rVz * rz);
        const probe4 = sampleRouteByDistance(tr.route, tr.dist + 4.5);
        let minRoverFwd = 999;

        if (rLat < 2.55) {
          if (rFwd > 0.2 && rFwd < 24.0 && !(rLat > 2.15 && intoLane < -0.5)) {
            minRoverFwd = Math.min(minRoverFwd, rFwd);
          }
        } else if (rLat < 3.8 && roverSpeed > 0.8 && intoLane > 0.4) {
          if (rFwd > 2.0 && rFwd < 24.0) minRoverFwd = Math.min(minRoverFwd, rFwd);
        }

        const rProbes = [
          { p: probe4, r: 3.7, d: 4.5 },
          { p: probe10, r: 3.7, d: 10.0 },
          { p: probe16, r: 3.6, d: 16.0 },
        ];
        for (let q = 0; q < rProbes.length; q++) {
          const pr = rProbes[q];
          const dProbe = Math.hypot(roverState.x - pr.p.x, roverState.z - pr.p.z);
          if (dProbe < 2.55 || (dProbe < pr.r && roverSpeed > 0.8)) {
            if (pr.d < minRoverFwd) minRoverFwd = pr.d;
          }
        }
        if (minRoverFwd <= 8.0) {
          targetSpeed = 0;
          yielding = true;
        } else if (minRoverFwd < 24.0) {
          const rRatio = (minRoverFwd - 8.0) / (24.0 - 8.0);
          const rCap = tr.maxSpeed * rRatio;
          if (rCap < targetSpeed) {
            targetSpeed = Math.max(0, rCap);
            yielding = true;
          }
        }
      }

      tr.yielding = yielding;
      // 轮胎-沥青路面峰值附着系数约 0.8，干燥平路极限减速度 ≈ 7.8 m/s²，取 7.5 m/s²。
      // 避让机器狗同样受轮胎附着限制，不能超过这个值（原 14 m/s² 相当于 1.4 g，实测制动 p99 超标）
      if (targetSpeed === 0) {
        tr.speed = Math.max(0, tr.speed - 7.5 * stepDt);
      } else if (tr.speed > targetSpeed) {
        tr.speed = Math.max(targetSpeed, tr.speed - 3.5 * stepDt);
      } else {
        // 满载半挂牵引车（约 40 t）峰值加速度受驱动轮附着限制约 0.3–0.4 g，取 2.2 m/s²
        tr.speed = Math.min(targetSpeed, tr.speed + 2.2 * stepDt);
      }
    }

    for (let i = 0; i < trucks.length; i++) {
      const tr = trucks[i];
      if (tr.parkedAtCrane || tr.parkedAtYardCrane) continue;
      if (tr.speed > 0.001) {
        const moveDist = tr.speed * stepDt;
        tr.dist = (tr.dist + moveDist) % tr.route.totalLength;
        tr.wheelAngle += moveDist / 0.5;
        applyArticulatedPose(tr, CONFIG.DECK_Y);
      }
    }
  }

  /**
   * 生成光滑外飘流线型船体截面形状 (+X 为尖锐船艏，-X 为圆角方艉)
   */
  function createHullExtrude(length, beam, depth, bevelSize = 0.35) {
    const THREE = window.THREE;
    const hL = length * 0.5;
    const hB = beam * 0.5;

    const shape = new THREE.Shape();
    shape.moveTo(-hL * 0.96, -hB * 0.72);
    shape.quadraticCurveTo(-hL, 0, -hL * 0.96, hB * 0.72);
    shape.lineTo(-hL * 0.7, hB);
    shape.lineTo(hL * 0.42, hB);
    shape.bezierCurveTo(hL * 0.74, hB * 0.9, hL * 0.92, hB * 0.35, hL, 0);
    shape.bezierCurveTo(hL * 0.92, -hB * 0.35, hL * 0.74, -hB * 0.9, hL * 0.42, -hB);
    shape.lineTo(-hL * 0.7, -hB);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: bevelSize,
      bevelSize: bevelSize * 0.65,
      bevelSegments: 2,
      curveSegments: 10,
    });
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  /**
   * 构造从 0.27*L 向上流畅外飘抬升的深黑高船艏舷墙与船艏红水线底边
   */
  /**
   * 沿船舶上建后墙 YZ 平面构造连续不断头的斜梯 + 外侧护栏与端立柱
   */
  function addShipStairFlight(parent, x, y1, z1, y2, z2, stairMat, railMat) {
    const THREE = window.THREE;
    const v1 = new THREE.Vector3(x, y1, z1);
    const v2 = new THREE.Vector3(x, y2, z2);
    const dir = new THREE.Vector3().subVectors(v2, v1);
    const len = dir.length();
    if (len < 0.05) return;
    const axisY = new THREE.Vector3(0, 1, 0);
    const unitDir = dir.clone().normalize();

    const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.42, len, 0.22), stairMat);
    stringer.position.copy(v1).addScaledVector(dir, 0.5);
    stringer.quaternion.setFromUnitVectors(axisY, unitDir);
    parent.add(stringer);

    const railX = x - 0.22;
    const r1 = new THREE.Vector3(railX, y1 + 0.72, z1);
    const r2 = new THREE.Vector3(railX, y2 + 0.72, z2);
    const rDir = new THREE.Vector3().subVectors(r2, r1);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, rDir.length(), 0.06), railMat);
    rail.position.copy(r1).addScaledVector(rDir, 0.5);
    rail.quaternion.setFromUnitVectors(axisY, unitDir);
    parent.add(rail);

    [
      [y1, z1],
      [y2, z2],
    ].forEach(([py, pz]) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.06), railMat);
      post.position.set(railX, py + 0.36, pz);
      parent.add(post);
    });
  }

  function getShipEnglishSubtitle(name) {
    if (!name) return 'YANGTZE CONTAINER LINE';
    if (name.indexOf('长江集运') !== -1) return 'YANGTZE EXPRESS';
    if (name.indexOf('汉亚直航') !== -1) return 'HAN-ASIA DIRECT';
    if (name.indexOf('江海联运') !== -1) return 'RIVER-SEA LINK';
    if (name.indexOf('阳逻快线') !== -1) return 'YANGLUO EXPRESS';
    if (name.indexOf('中远') !== -1) return 'COSCO SHIPPING';
    if (name.indexOf('武汉新港') !== -1) return 'WUHAN NEW PORT';
    if (name.indexOf('鄂沪快航') !== -1) return 'E-HU EXPRESS';
    if (name.indexOf('长航') !== -1) return 'CHANGHANG LINE';
    if (name.indexOf('阳逻集韵') !== -1) return 'YANGLUO LINE';
    if (name.indexOf('江海直达') !== -1) return 'RIVER-SEA DIRECT';
    return 'YANGTZE CONTAINER LINE';
  }

  function createBowFlareMesh(length, beam, hullMat, bootMat) {
    const THREE = window.THREE;
    const flareGroup = new THREE.Group();
    const stations = 8;
    const xStart = length * 0.27;
    const xEnd = length * 0.506;
    const hB = beam * 0.5;

    function hullHalfWidthAt(t, top) {
      const baseCurve = Math.pow(Math.max(0, 1 - t * (top ? 0.94 : 0.99)), top ? 0.62 : 0.78);
      return Math.max(top ? 0.26 : 0.16, hB * baseCurve);
    }

    const pos = [];
    const uvs = [];
    function pushTri(a, b, c, uva, uvb, uvc) {
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      uvs.push(uva[0], uva[1], uvb[0], uvb[1], uvc[0], uvc[1]);
    }
    function pushQuad(p00, p10, p11, p01, u0, u1, v0, v1) {
      pushTri(p00, p10, p11, [u0, v0], [u1, v0], [u1, v1]);
      pushTri(p00, p11, p01, [u0, v0], [u1, v1], [u0, v1]);
    }

    for (let i = 0; i < stations; i++) {
      const t0 = i / stations;
      const t1 = (i + 1) / stations;
      const x0 = xStart + (xEnd - xStart) * t0;
      const x1 = xStart + (xEnd - xStart) * t1;
      const yb = 1.45;
      const yt0 = 4.50 + 2.25 * Math.pow(t0, 1.32);
      const yt1 = 4.50 + 2.25 * Math.pow(t1, 1.32);

      const wb0 = hullHalfWidthAt(t0, false);
      const wb1 = hullHalfWidthAt(t1, false);
      const wt0 = hullHalfWidthAt(t0, true);
      const wt1 = hullHalfWidthAt(t1, true);

      // 左舷 (-Z) 与右舷 (+Z) 外飘侧板
      pushQuad([x0, yb, wb0], [x1, yb, wb1], [x1, yt1, wt1], [x0, yt0, wt0], t0, t1, 0, 1);
      pushQuad([x1, yb, -wb1], [x0, yb, -wb0], [x0, yt0, -wt0], [x1, yt1, -wt1], t1, t0, 0, 1);
      // 甲板顶缘封盖
      pushQuad([x0, yt0, wt0], [x1, yt1, wt1], [x1, yt1, -wt1], [x0, yt0, -wt0], t0, t1, 0, 1);

      if (i === 0) {
        pushQuad([x0, yb, -wb0], [x0, yb, wb0], [x0, yt0, wt0], [x0, yt0, -wt0], 0, 1, 0, 1);
      }
      if (i === stations - 1) {
        pushQuad([x1, yb, wb1], [x1, yb, -wb1], [x1, yt1, -wt1], [x1, yt1, wt1], 0, 1, 0, 1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();

    const bowMesh = new THREE.Mesh(geo, hullMat);
    bowMesh.castShadow = true;
    bowMesh.receiveShadow = true;
    flareGroup.add(bowMesh);

    // 船艏水线红边（前端略微上翘）
    if (bootMat) {
      const bootPos = [];
      const bootUv = [];
      const bStations = 4;
      for (let i = 0; i < bStations; i++) {
        const t0 = i / bStations;
        const t1 = (i + 1) / bStations;
        const s0 = 0.45 + 0.55 * t0;
        const s1 = 0.45 + 0.55 * t1;
        const x0 = xStart + (xEnd - xStart) * s0;
        const x1 = xStart + (xEnd - xStart) * s1;
        const w0 = hullHalfWidthAt(s0, false) + 0.08;
        const w1 = hullHalfWidthAt(s1, false) + 0.08;
        const y0 = -0.25;
        const y1a = 1.28 + 0.45 * t0 * t0;
        const y1b = 1.28 + 0.45 * t1 * t1;

        bootPos.push(
          x0, y0, w0, x1, y0, w1, x1, y1b, w1,
          x0, y0, w0, x1, y1b, w1, x0, y1a, w0,
          x1, y0, -w1, x0, y0, -w0, x0, y1a, -w0,
          x1, y0, -w1, x0, y1a, -w0, x1, y1b, -w1
        );
        for (let k = 0; k < 12; k++) bootUv.push(0.5, 0.5);
      }
      const bootGeo = new THREE.BufferGeometry();
      bootGeo.setAttribute('position', new THREE.Float32BufferAttribute(bootPos, 3));
      bootGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bootUv, 2));
      bootGeo.computeVertexNormals();
      flareGroup.add(new THREE.Mesh(bootGeo, bootMat));
    }

    return flareGroup;
  }

  function createSculptedContainerShip(spec, mats) {
    const THREE = window.THREE;
    const { length, beam } = spec;
    const baysCount = spec.bays || 4;
    const g = new THREE.Group();
    const sm = mats.shipMats || {};
    const whiteMat = sm.whiteMat || mats.superMat;
    const darkAccentMat = sm.darkAccentMat || mats.deckMat;
    const davitMat = sm.davitMat || mats.lifeboatMat;
    const accomMat = sm.accomMat || whiteMat;
    const bridgeWinMat = sm.bridgeWinMat || mats.winMat;

    // 深炭黑钢壳 + 醒目红色水线（对照现代前置舰桥集装箱船参考图）
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x1b2026,
      normalMap: mats.hullPBR.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: mats.hullPBR.roughnessMap,
      roughness: 0.54,
      metalness: 0.34,
    });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0xb82924, roughness: 0.55, metalness: 0.12 });

    // D1：水线下船底加深到满载吃水 4.2 m（顶面位置不变，外观/干舷不受影响）
    // 原 depth=1.48 / y=-0.30：顶面 y=1.38、底面 y=-0.50；新 depth=5.18 / y=-4.00：底面 y=-4.20
    const bootGeo = createHullExtrude(length * 0.99, beam * 0.99, 5.18, 0.2);
    const bootMesh = new THREE.Mesh(bootGeo, bootMat);
    bootMesh.position.y = -4.00;
    g.add(bootMesh);

    const hullGeo = createHullExtrude(length, beam, 3.15, 0.32);
    const hullMesh = new THREE.Mesh(hullGeo, hullMat);
    hullMesh.position.y = 1.35;
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    g.add(hullMesh);

    // 尖锐高挑外飘深黑船艏
    g.add(createBowFlareMesh(length, beam, hullMat, bootMat));

    const deckGeo = createHullExtrude(length * 0.94, beam * 0.9, 0.25, 0.08);
    const deckMesh = new THREE.Mesh(deckGeo, mats.deckMat);
    deckMesh.position.y = 4.45;
    g.add(deckMesh);

    // 货舱两舷浅灰白色甲板围板/系固护边
    [-beam * 0.46, beam * 0.46].forEach((cz) => {
      const coaming = new THREE.Mesh(new THREE.BoxGeometry(length * 0.62, 0.42, 0.42), whiteMat);
      coaming.position.set(-length * 0.04, 4.62, cz);
      g.add(coaming);
    });

    // 船艏前置白色多层上建 + 全景翼桥（严格预留第 3/1 贝位抓箱净空）
    const bowBridgeX = length * 0.36;
    const t1Len = length >= 80 ? 8.4 : 7.2;
    const brLen = length >= 80 ? 6.6 : 5.6;

    const accomBlock = new THREE.Mesh(new THREE.BoxGeometry(t1Len, 6.6, beam * 0.78), accomMat);
    accomBlock.position.set(bowBridgeX, 7.9, 0);
    accomBlock.castShadow = true;
    accomBlock.receiveShadow = true;
    g.add(accomBlock);

    // 上建后侧连续三段之字形外扶梯 + 走廊平台护栏 + 左下侧黄色吊臂（全段贯通不断头）
    const aftWallX = bowBridgeX - t1Len * 0.5;
    [6.80, 9.05].forEach((ly) => {
      const ledge = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.16, beam * 0.74), whiteMat);
      ledge.position.set(aftWallX - 0.44, ly, 0);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, beam * 0.74), whiteMat);
      rail.position.set(aftWallX - 0.86, ly + 0.38, 0);
      g.add(ledge, rail);
    });
    [-1, 1].forEach((side) => {
      const zInner = side * 0.75;
      const zOuter = side * (beam * 0.25);
      const stairX = aftWallX - 0.44;
      addShipStairFlight(g, stairX, 4.58, zInner, 6.80, zOuter, whiteMat, whiteMat);
      addShipStairFlight(g, stairX, 6.80, zOuter, 9.05, zInner, whiteMat, whiteMat);
      addShipStairFlight(g, stairX, 9.05, zInner, 11.35, zOuter, whiteMat, whiteMat);
    });
    const davitBase = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.35, 0.55), davitMat);
    davitBase.position.set(aftWallX - 0.45, 5.4, -beam * 0.36);
    const davitArm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.28, 0.32), davitMat);
    davitArm.position.set(aftWallX - 1.05, 6.25, -beam * 0.36);
    davitArm.rotation.z = -0.35;
    g.add(davitBase, davitArm);

    // 顶层环绕全景驾驶室 + 全宽悬挑翼桥（向后延展至 aftWallX - 0.88 接住顶层扶梯）+ 防晒檐顶
    const bridgeTerrace = new THREE.Mesh(new THREE.BoxGeometry(t1Len + 1.6, 0.35, beam + 2.2), whiteMat);
    bridgeTerrace.position.set(bowBridgeX - 0.08, 11.35, 0);
    bridgeTerrace.castShadow = true;
    g.add(bridgeTerrace);

    const bridgeCabin = new THREE.Mesh(new THREE.BoxGeometry(brLen, 1.9, beam + 2.0), bridgeWinMat);
    bridgeCabin.position.set(bowBridgeX + 0.4, 12.45, 0);
    bridgeCabin.castShadow = true;
    g.add(bridgeCabin);

    const bridgeRoof = new THREE.Mesh(new THREE.BoxGeometry(brLen + 1.1, 0.32, beam + 2.5), whiteMat);
    bridgeRoof.position.set(bowBridgeX + 0.5, 13.55, 0);
    bridgeRoof.castShadow = true;
    g.add(bridgeRoof);

    // 罗经甲板白色雷达基座、主桅、卫星球罩与旋转雷达天线
    const radarPedestal = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.2, 1.6), whiteMat);
    radarPedestal.position.set(bowBridgeX + 0.3, 14.3, 0);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.28, 4.6, 6), whiteMat);
    mast.position.set(bowBridgeX + 0.3, 16.5, 0);
    const mastYard = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 3.2), whiteMat);
    mastYard.position.set(bowBridgeX + 0.3, 17.6, 0);
    const satcom = new THREE.Mesh(new THREE.SphereGeometry(0.52, 10, 8), whiteMat);
    satcom.position.set(bowBridgeX - 0.9, 14.2, beam * 0.18);
    const radar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 0.36), whiteMat);
    radar.position.set(bowBridgeX + 0.3, 18.8, 0);
    g.add(radarPedestal, mast, mastYard, satcom, radar);

    const portLight = new THREE.Mesh(new THREE.SphereGeometry(0.30, 6, 6), mats.navRedMat);
    portLight.position.set(bowBridgeX + 0.4, 13.5, -(beam * 0.5 + 1.25));
    const stbdLight = new THREE.Mesh(new THREE.SphereGeometry(0.30, 6, 6), mats.navGreenMat);
    stbdLight.position.set(bowBridgeX + 0.4, 13.5, beam * 0.5 + 1.25);
    g.add(portLight, stbdLight);

    // 船艉紧凑双排烟/系泊塔 (-X 船尾)
    const sternTowerX = -length * 0.445;
    [-beam * 0.34, beam * 0.34].forEach((tz) => {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(2.4, 4.8, 1.8), whiteMat);
      tower.position.set(sternTowerX, 7.0, tz);
      tower.castShadow = true;
      const cowl = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.7, 1.9), darkAccentMat);
      cowl.position.set(sternTowerX, 9.7, tz);
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.9, 8), darkAccentMat);
      pipe.position.set(sternTowerX, 10.3, tz);
      g.add(tower, cowl, pipe);
    });
    const sternParapet = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.85, beam * 0.68), whiteMat);
    sternParapet.position.set(-length * 0.455, 5.0, 0);
    g.add(sternParapet);

    // 动态船载集装箱货舱组（不合并进静态船体，支持岸桥逐个真实抓放）
    const cargoGroup = new THREE.Group();
    cargoGroup.userData.dynamic = true;
    g.add(cargoGroup);

    // ISO 668 40 ft 外部尺寸 12.192 × 2.591 × 2.438 m（原 11.6 × 2.55 × 2.42）。
    // 舱位间距 12.4 m 留 0.21 m 间隙、列距 2.68 m 留 0.24 m 间隙，均不冲突；
    // 层间距 2.58 m 小于箱高 2.59 m，同步改为 2.59 m 避免上下层互相嵌入。
    const boxGeo = new THREE.BoxGeometry(12.19, 2.59, 2.44);
    const bayXs = baysCount === 4 ? [-18.6, -6.2, 6.2, 18.6] : [-6.2, 6.2];
    const rowZs = [-4.02, -1.34, 1.34, 4.02];
    const slots = [];

    for (let b = 0; b < bayXs.length; b++) {
      for (let r = 0; r < rowZs.length; r++) {
        slots.push({
          bay: b,
          row: r,
          localX: bayXs[b],
          localZ: rowZs[r],
          worldX: spec.x + bayXs[b],
          worldZ: spec.z + rowZs[r],
          maxTier: 3,
          stack: [],
          reservedBy: null,
        });
      }
    }

    function resetCargo(mission, targetCount, seedOffset) {
      while (cargoGroup.children.length > 0) {
        cargoGroup.remove(cargoGroup.children[0]);
      }
      for (let i = 0; i < slots.length; i++) {
        slots[i].stack.length = 0;
        slots[i].reservedBy = null;
      }

      const count = Math.max(0, Math.min(slots.length * 3, targetCount || 0));
      if (count === 0) return;

      // 左右半区均衡排箱序，确保双岸桥同时都有箱可卸或有位可装
      const bayOrder = baysCount === 4 ? [0, 2, 1, 3] : [0, 1];
      let placed = 0;
      for (let tier = 0; tier < 3 && placed < count; tier++) {
        for (let r = 0; r < rowZs.length && placed < count; r++) {
          for (let bi = 0; bi < bayOrder.length && placed < count; bi++) {
            const bay = bayOrder[bi];
            const slot = slots.find((s) => s.bay === bay && s.row === r);
            if (!slot) continue;
            const liveryIdx = (seedOffset + bay * 5 + r * 3 + tier) % mats.containerMaterials.length;
            const box = new THREE.Mesh(boxGeo, mats.containerMaterials[liveryIdx]);
            box.position.set(slot.localX, 5.85 + tier * 2.59, slot.localZ);
            box.castShadow = true;
            box.receiveShadow = true;
            cargoGroup.add(box);
            slot.stack.push({ mesh: box, liveryIdx });
            placed++;
          }
        }
      }
    }

    const initMission = spec.mission || 'UNLOAD';
    const initBoxes = typeof spec.initialBoxes === 'number' ? spec.initialBoxes : slots.length;
    resetCargo(initMission, initBoxes, spec.x & 255);

    // 随船移动的水线 AO 暗影与航行尾迹
    let waterAO = null;
    if (mats.shipAoMat) {
      waterAO = new THREE.Mesh(new THREE.PlaneGeometry(length * 1.18, beam * 1.65), mats.shipAoMat);
      waterAO.rotation.x = -Math.PI / 2;
      waterAO.position.set(0, 0.05, 0);
      waterAO.userData.dynamic = true;
      g.add(waterAO);
    }

    let wake = null;
    if (mats.wakeMats) {
      wake = createWakeMesh(length, beam, mats.wakeMats, (spec.x || 0) * 0.17);
      wake.userData.dynamic = true;
      wake.visible = false;
      g.add(wake);
    }

    // 两舷平直船壳白色船名与刻度标识（动态标记支持换船实时换名，两舷均正向可读）
    const TexturesRef = sm.Textures || window.PortTwin.Textures;
    const hullTextMat = new THREE.MeshStandardMaterial({
      map: TexturesRef.createShipHullTextTexture(spec.name || '长江集运 01', getShipEnglishSubtitle(spec.name)),
      alphaTest: 0.18,
      transparent: false,
      roughness: 0.45,
      metalness: 0.05,
    });
    const textZ = beam * 0.5 + 0.235;
    const textW = length * 0.52;
    const textH = 2.05;
    const hullTextStbd = new THREE.Mesh(new THREE.PlaneGeometry(textW, textH), hullTextMat);
    hullTextStbd.position.set(-length * 0.06, 2.95, textZ);
    hullTextStbd.userData.dynamic = true;
    const hullTextPort = new THREE.Mesh(new THREE.PlaneGeometry(textW, textH), hullTextMat);
    hullTextPort.position.set(-length * 0.06, 2.95, -textZ);
    hullTextPort.rotation.y = Math.PI;
    hullTextPort.userData.dynamic = true;
    g.add(hullTextStbd, hullTextPort);

    function setVesselName(newName) {
      hullTextMat.map = TexturesRef.createShipHullTextTexture(newName, getShipEnglishSubtitle(newName));
      hullTextMat.needsUpdate = true;
    }

    return {
      group: g,
      radar,
      hullMat,
      bootMat,
      cargoGroup,
      boxGeo,
      slots,
      resetCargo,
      setVesselName,
      waterAO,
      wake,
    };
  }

  /**
   * 单泊位全生命周期靠离泊调度器（由真实甲板实箱数量 0 / fullCapacity 严格驱动）
   */
  function createBerthController(spec, berthIdx, shipObj, mooringGroup, CONFIG, containerMaterials) {
    const fullCapacity = spec.fullCapacity || shipObj.slots.length;
    const initMission = spec.mission || 'UNLOAD';
    const maxLoadTier = Math.max(1, Math.min(3, Math.ceil(fullCapacity / shipObj.slots.length)));

    const berth = {
      id: spec.id,
      berthLabel: spec.berth,
      vesselName: spec.name,
      dockX: spec.x,
      dockZ: spec.z,
      length: spec.length,
      beam: spec.beam,
      bays: spec.bays || 4,
      mission: initMission, // 'UNLOAD' (卸空至 0 箱离泊) | 'LOAD' (装满至 fullCapacity 离泊)
      fullCapacity,
      maxLoadTier,
      status: 'DOCKED',
      movesDone: 0,
      movesTarget: fullCapacity,
      totalTeu: fullCapacity * 2,
      doneTeu: 0,
      progress: 0,
      turnarounds: 0,
      // D2/D3：载重吃水偏移（空载 +0.25 m 上浮、满载 -0.25 m 下压）；波浪浮沉见 update 的 bobY
      draftOffset: 0,
      speed: 0,
      stateTimer: 0,
      queueTimer: 0,
      berthStartX: spec.x,
      rosterIndex: berthIdx,
      ship: shipObj,
      mooringGroup,

      getTotalBoxCount() {
        let count = 0;
        for (let i = 0; i < shipObj.slots.length; i++) {
          count += shipObj.slots[i].stack.length;
        }
        return count;
      },

      isTaskComplete() {
        const count = berth.getTotalBoxCount();
        return berth.mission === 'UNLOAD' ? count <= 0 : count >= berth.fullCapacity;
      },

      isReadyForCranes() {
        return berth.status === 'DOCKED' && !berth.isTaskComplete();
      },

      countInFlightLoads(stsList) {
        if (!Array.isArray(stsList)) return 0;
        let inflight = 0;
        for (let i = 0; i < stsList.length; i++) {
          const st = stsList[i].state;
          if (st.berthId !== berth.id || !st.active || st.mode !== 'load') continue;
          if (st.carrying || st.assignedTruck !== null || st.phase === 'TRUCK_LOWER' || st.phase === 'TRUCK_LOCK' || st.phase === 'SHIP_LOWER' || st.phase === 'SHIP_LOCK') {
            inflight++;
          }
        }
        return inflight;
      },

      canReserveNewLoad(allowedBays, stsList) {
        if (!berth.isReadyForCranes() || berth.mission !== 'LOAD') return false;
        const projected = berth.getTotalBoxCount() + berth.countInFlightLoads(stsList);
        if (projected >= berth.fullCapacity) return false;
        for (let i = 0; i < shipObj.slots.length; i++) {
          const s = shipObj.slots[i];
          if (allowedBays && allowedBays.indexOf(s.bay) === -1) continue;
          if (s.reservedBy === null && s.stack.length < berth.maxLoadTier) return true;
        }
        return false;
      },

      refreshMetrics() {
        const count = berth.getTotalBoxCount();
        // D2：吃水随载货量线性变化——空载上浮 +0.25 m、满载下压 -0.25 m（总变化 0.5 m，
        // 与 600 t / (1.025×1114 m²) ≈ 0.53 m 同量级）；波浪浮沉 bobY 在外层 update 另加。
        const loadRatio = berth.fullCapacity > 0 ? Math.max(0, Math.min(1, count / berth.fullCapacity)) : 0;
        berth.draftOffset = (0.5 - loadRatio) * 0.5;
        berth.movesDone = berth.mission === 'UNLOAD' ? berth.fullCapacity - count : count;
        berth.doneTeu = berth.movesDone * 2;
        berth.progress = Math.min(100, Math.max(0, Math.round((berth.movesDone / berth.fullCapacity) * 100)));
      },

      refreshDraft() {
        berth.refreshMetrics();
      },

      getSlotTopCenterY(slot) {
        const tierIdx = Math.max(0, slot.stack.length - 1);
        return CONFIG.WATER_Y + berth.draftOffset + 5.85 + tierIdx * 2.59;
      },

      getNextSlotCenterY(slot) {
        const tierIdx = slot.stack.length;
        return CONFIG.WATER_Y + berth.draftOffset + 5.85 + tierIdx * 2.59;
      },

      getMaxStackTopY() {
        let maxT = 0;
        for (let i = 0; i < shipObj.slots.length; i++) {
          if (shipObj.slots[i].stack.length > maxT) maxT = shipObj.slots[i].stack.length;
        }
        if (maxT === 0) return CONFIG.WATER_Y + 4.8;
        return CONFIG.WATER_Y + berth.draftOffset + 5.85 + (maxT - 1) * 2.59 + 1.295;
      },

      releaseSlot(slot, craneId) {
        if (slot && (!craneId || slot.reservedBy === craneId)) {
          slot.reservedBy = null;
        }
      },

      reserveUnloadSlot(allowedBays, craneId) {
        if (!berth.isReadyForCranes() || berth.mission !== 'UNLOAD') return null;
        let best = null;
        for (let i = 0; i < shipObj.slots.length; i++) {
          const s = shipObj.slots[i];
          if (s.reservedBy !== null || s.stack.length < 1) continue;
          if (allowedBays && allowedBays.indexOf(s.bay) === -1) continue;
          if (!best || s.stack.length > best.stack.length) {
            best = s;
          }
        }
        if (best) best.reservedBy = craneId;
        return best;
      },

      reserveLoadSlot(allowedBays, craneId, allowPreparatory) {
        if (berth.status !== 'DOCKED' && !(allowPreparatory && berth.status === 'PREPARING_DEPART')) {
          return null;
        }
        if (berth.mission !== 'LOAD') return null;
        let best = null;
        for (let i = 0; i < shipObj.slots.length; i++) {
          const s = shipObj.slots[i];
          if (s.reservedBy !== null || s.stack.length >= berth.maxLoadTier) continue;
          if (allowedBays && allowedBays.indexOf(s.bay) === -1) continue;
          if (!best || s.stack.length < best.stack.length) {
            best = s;
          }
        }
        if (best) best.reservedBy = craneId;
        return best;
      },

      takeContainer(slot) {
        if (!slot || slot.stack.length === 0) return null;
        const item = slot.stack.pop();
        if (item.mesh && item.mesh.parent) {
          item.mesh.parent.remove(item.mesh);
        }
        berth.refreshMetrics();
        return { liveryIdx: item.liveryIdx };
      },

      putContainer(slot, liveryIdx) {
        if (!slot) return null;
        const liv = (typeof liveryIdx === 'number' ? liveryIdx : 0) % containerMaterials.length;
        const THREE = window.THREE;
        const mesh = new THREE.Mesh(shipObj.boxGeo, containerMaterials[liv]);
        const tier = slot.stack.length;
        mesh.position.set(slot.localX, 5.85 + tier * 2.59, slot.localZ);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        shipObj.cargoGroup.add(mesh);
        slot.stack.push({ mesh, liveryIdx: liv });
        berth.refreshMetrics();
        return CONFIG.WATER_Y + berth.draftOffset + 5.85 + tier * 2.59;
      },

      onMoveCompleted() {
        berth.refreshMetrics();
      },

      update(effDt, elapsed, allBerths, stsList, onPortEvent, eastBulkBerth) {
        const g = shipObj.group;
        const bobY = Math.sin(elapsed * 1.15 + berthIdx * 1.3) * 0.04;
        const rollZ = Math.sin(elapsed * 0.85 + berthIdx * 1.3) * 0.005;

        const trafficBerths = eastBulkBerth ? [...allBerths, eastBulkBerth] : allBerths;

        if (berth.status === 'DOCKED') {
          g.visible = true;
          mooringGroup.visible = true;
          if (shipObj.wake) shipObj.wake.visible = false;
          g.position.set(berth.dockX, CONFIG.WATER_Y + berth.draftOffset + bobY, berth.dockZ);
          g.rotation.set(0, 0, rollZ);

          if (berth.isTaskComplete()) {
            // 确保没有任何所属岸桥正在船舱上方落钩或闭锁，避免空等/冲突
            let activeOverHold = false;
            if (Array.isArray(stsList)) {
              for (let i = 0; i < stsList.length; i++) {
                const c = stsList[i];
                if (
                  c.state.berthId === berth.id &&
                  (c.state.phase === 'SHIP_LOWER' || c.state.phase === 'SHIP_LOCK')
                ) {
                  activeOverHold = true;
                  break;
                }
              }
            }
            if (!activeOverHold) {
              berth.status = 'PREPARING_DEPART';
              berth.stateTimer = 0;
              if (typeof onPortEvent === 'function') {
                const reason = berth.mission === 'UNLOAD' ? '已全船卸空' : '已全船装满';
                onPortEvent(`${berth.vesselName} ${reason}，准备离泊 (${berth.berthLabel})`);
              }
            }
          }
        } else if (berth.status === 'PREPARING_DEPART') {
          berth.stateTimer += effDt;
          g.position.set(berth.dockX, CONFIG.WATER_Y + berth.draftOffset + bobY, berth.dockZ);
          g.rotation.set(0, 0, rollZ);
          mooringGroup.visible = true;

          let allCranesClear = true;
          if (Array.isArray(stsList)) {
            for (let i = 0; i < stsList.length; i++) {
              const c = stsList[i];
              if (c.state.berthId === berth.id && !c.isClearOfShip()) {
                allCranesClear = false;
                break;
              }
            }
          }

          let channelBusy = false;
          for (let i = 0; i < trafficBerths.length; i++) {
            const ob = trafficBerths[i];
            if (ob === berth) continue;
            if (ob.status === 'APPROACHING' || ob.status === 'BERTHING') {
              const ox = ob.ship.group.position.x;
              if (ox > berth.dockX - 105 && ox < berth.dockX + 65) {
                channelBusy = true;
                break;
              }
            }
            if (ob.status === 'UNBERTHING' || ob.status === 'SAILING_OUT') {
              const ox = ob.ship.group.position.x;
              if (ox > berth.dockX - 85 && ox < berth.dockX + 105) {
                channelBusy = true;
                break;
              }
            }
          }

          if (allCranesClear && !channelBusy && berth.stateTimer >= 1.0) {
            mooringGroup.visible = false;
            berth.status = 'UNBERTHING';
            berth.stateTimer = 0;
            if (typeof onPortEvent === 'function') {
              onPortEvent(`${berth.vesselName} 解缆离泊驶入出港航道`);
            }
          }
        } else if (berth.status === 'UNBERTHING') {
          mooringGroup.visible = false;
          if (shipObj.wake) {
            shipObj.wake.visible = true;
            setWakeIntensity(shipObj.wake, 0.45);
          }
          // S3：横移+外摆合计约 48.3 m，smoothstep 峰值速率 1.5×均速。
          // 原 8.5 s 时峰值 8.53 m/s，超出港内 6.0 m/s 上限（此前审计误归因为江面航道船）；
          // 12.5 s 后峰值 5.80 m/s。
          const dur = 12.5;
          berth.stateTimer = Math.min(dur, berth.stateTimer + effDt);
          const t = berth.stateTimer / dur;
          const ease = t * t * (3 - 2 * t);
          g.position.set(
            berth.dockX + ease * 28.0,
            CONFIG.WATER_Y + berth.draftOffset + bobY,
            berth.dockZ + (-110.0 - berth.dockZ) * ease
          );
          g.rotation.set(0, Math.sin(t * Math.PI) * 0.24, rollZ * 0.5);

          if (t >= 1) {
            berth.status = 'SAILING_OUT';
            berth.speed = 0; // 解缆横移结束时速度为 0，离泊从静止起步
            g.rotation.set(0, 0, 0);
          }
        } else if (berth.status === 'SAILING_OUT') {
          mooringGroup.visible = false;
          if (shipObj.wake) {
            shipObj.wake.visible = true;
            setWakeIntensity(shipObj.wake, Math.min(1.0, berth.speed / 6.0) * (0.92 + Math.sin(elapsed * 3.5 + berthIdx) * 0.06));
          }
          // 港内离泊：巡航 6.0 m/s（约 11.7 节），自力加速度 0.10 m/s²
          berth.speed = Math.min(6.0, berth.speed + 0.10 * effDt);
          g.position.x += berth.speed * effDt;
          g.position.y = CONFIG.WATER_Y + berth.draftOffset + bobY;
          g.position.z = -110.0;

          if (g.position.x > 510) {
            berth.status = 'INBOUND_QUEUE';
            berth.queueTimer = 3.0;
            berth.turnarounds++;
            g.visible = false;

            const roster = CONFIG.VESSEL_ROSTER || [];
            if (roster.length > 0) {
              berth.rosterIndex = (berth.rosterIndex + CONFIG.DOCKED_SHIPS.length) % roster.length;
              const nextSpec = roster[berth.rosterIndex];
              berth.vesselName = nextSpec.name;
              const darkHulls = [0x1b2026, 0x20262e, 0x171c22, 0x232931];
              shipObj.hullMat.color.setHex(darkHulls[berth.turnarounds % darkHulls.length]);
              shipObj.bootMat.color.setHex(0xb82924);
              if (typeof shipObj.setVesselName === 'function') {
                shipObj.setVesselName(nextSpec.name);
              }
            }
            // 新进港船舶任务严格交替：刚卸空走 -> 新空船来装满；刚装满走 -> 新满船来卸空
            berth.mission = berth.mission === 'UNLOAD' ? 'LOAD' : 'UNLOAD';
            const startBoxes = berth.mission === 'UNLOAD' ? berth.fullCapacity : 0;
            shipObj.resetCargo(berth.mission, startBoxes, berth.turnarounds * 17 + berthIdx * 9);
            berth.refreshMetrics();
          }
        } else if (berth.status === 'INBOUND_QUEUE') {
          mooringGroup.visible = false;
          g.visible = false;
          berth.queueTimer = Math.max(0, berth.queueTimer - effDt);
          let laneClear = true;
          for (let i = 0; i < trafficBerths.length; i++) {
            const ob = trafficBerths[i];
            if (ob === berth) continue;
            if (ob.status === 'APPROACHING' && ob.ship.group.position.x < -390) {
              laneClear = false;
              break;
            }
          }
          if (berth.queueTimer <= 0 && laneClear) {
            berth.status = 'APPROACHING';
            berth.speed = 6.0; // 进港道入口即按港内巡航速度入场
            g.visible = true;
            g.position.set(-510, CONFIG.WATER_Y + berth.draftOffset, -92.0);
            g.rotation.set(0, 0, 0);
            if (typeof onPortEvent === 'function') {
              const cargoTag = berth.mission === 'UNLOAD' ? '满载进港' : '空船进港待装';
              onPortEvent(`${berth.vesselName} ${cargoTag}靠向 ${berth.berthLabel}`);
            }
          }
        } else if (berth.status === 'APPROACHING') {
          mooringGroup.visible = false;
          if (shipObj.wake) {
            shipObj.wake.visible = true;
            setWakeIntensity(shipObj.wake, Math.min(1.0, berth.speed / 6.0));
          }
          const targetX = berth.dockX - 24.0;
          const distRem = Math.max(0, targetX - g.position.x);

          let aheadGap = 999;
          for (let i = 0; i < trafficBerths.length; i++) {
            const ob = trafficBerths[i];
            if (ob === berth) continue;
            if (ob.status === 'APPROACHING' || ob.status === 'BERTHING') {
              const dx = ob.ship.group.position.x - g.position.x;
              if (dx > 0 && dx < aheadGap) aheadGap = dx;
            } else if (ob.status === 'UNBERTHING') {
              const dx = ob.ship.group.position.x - g.position.x;
              // 探测窗放宽到 280 m：从 6.0 m/s 以 0.15 m/s² 减速到 0 需 120 m，
              // 再加 160 m 安全距离，低于 280 m 才看得见就来不及停船
              if (dx > -40 && dx < 280 && dx < aheadGap) aheadGap = Math.max(0, dx);
            }
          }

          // 两条约束都按 0.15 m/s² 的制动曲线取速度：v = √(2·a·d)，
          // 保证船在到达目标点 / 进入 160 m 安全距离前一定能减到 0
          let desiredSpeed = Math.min(6.0, Math.max(0.3, Math.sqrt(2 * 0.15 * distRem)));
          desiredSpeed = Math.min(desiredSpeed, Math.sqrt(2 * 0.15 * Math.max(0, aheadGap - 160)));
          if (berth.speed > desiredSpeed) {
            berth.speed = Math.max(desiredSpeed, berth.speed - 0.15 * effDt);
          } else {
            berth.speed = Math.min(desiredSpeed, berth.speed + 0.10 * effDt);
          }

          g.position.x += berth.speed * effDt;
          g.position.y = CONFIG.WATER_Y + berth.draftOffset + bobY;
          g.position.z = -92.0;

          if (g.position.x >= targetX) {
            let berthBlocked = false;
            for (let i = 0; i < trafficBerths.length; i++) {
              const ob = trafficBerths[i];
              if (ob !== berth && ob.status === 'UNBERTHING') {
                if (Math.abs(ob.dockX - berth.dockX) < 110) berthBlocked = true;
              }
            }
            if (!berthBlocked) {
              berth.status = 'BERTHING';
              berth.stateTimer = 0;
              berth.berthStartX = g.position.x;
            }
          }
        } else if (berth.status === 'BERTHING') {
          mooringGroup.visible = false;
          if (shipObj.wake) {
            shipObj.wake.visible = true;
            setWakeIntensity(shipObj.wake, 0.35 * (1.0 - berth.stateTimer / 9.5));
          }
          const dur = 9.5;
          berth.stateTimer = Math.min(dur, berth.stateTimer + effDt);
          const t = berth.stateTimer / dur;
          const ease = t * t * (3 - 2 * t);
          g.position.set(
            berth.berthStartX + (berth.dockX - berth.berthStartX) * ease,
            CONFIG.WATER_Y + berth.draftOffset + bobY,
            -92.0 + (berth.dockZ + 92.0) * ease
          );
          g.rotation.set(0, -Math.sin(t * Math.PI) * 0.2, rollZ * 0.4);

          if (t >= 1) {
            berth.status = 'DOCKED';
            mooringGroup.visible = true;
            if (shipObj.wake) shipObj.wake.visible = false;
            g.position.set(berth.dockX, CONFIG.WATER_Y + berth.draftOffset + bobY, berth.dockZ);
            g.rotation.set(0, 0, rollZ);
            if (typeof onPortEvent === 'function') {
              onPortEvent(`${berth.vesselName} 靠妥 ${berth.berthLabel} (${berth.mission === 'UNLOAD' ? '开始卸船' : '开始装船'})`);
            }
          }
        }
      },
    };

    berth.refreshMetrics();
    return berth;
  }

  /**
   * 东区散货码头泊位全生命周期控制器（卸空货舱 -> 门机避让 -> 解缆离泊 -> 满载新船进港）
   */
  function createEastBulkBerthController(shipObj, mooringGroup, CONFIG, registry) {
    const g = shipObj.group;
    const dockX = 285.4;
    const dockZ = -70.2;
    const dockYaw = 0.22;
    const names = ['长江散货 01', '汉阳矿运 05', '鄂东能源 09'];

    const bulk = {
      id: 'EAST_BULK',
      vesselName: names[0],
      dockX,
      dockZ,
      status: 'DOCKED',
      maxGrabs: 9,
      grabsRemaining: 4,
      turnarounds: 0,
      speed: 0,
      stateTimer: 0,
      queueTimer: 0,
      berthStartX: dockX,
      ship: shipObj,
      mooringGroup,

      isReadyForCranes() {
        return bulk.status === 'DOCKED' && bulk.grabsRemaining > 0;
      },

      syncCargoVisual() {
        if (!shipObj.cargoMesh) return;
        const ratio = Math.max(0, bulk.grabsRemaining / bulk.maxGrabs);
        shipObj.cargoMesh.visible = bulk.grabsRemaining > 0;
        shipObj.cargoMesh.scale.y = 0.08 + 0.48 * ratio;
      },

      // 货堆顶面世界高程：抓斗下放深度要跟着它走，否则卸到后段抓斗悬在舱底上方
      getCargoTopY() {
        const m = shipObj.cargoMesh;
        if (!m || !m.visible) return CONFIG.WATER_Y;
        return g.position.y + m.position.y + m.geometry.parameters.radiusTop * m.scale.y;
      },

      onGrabUnloaded() {
        if (bulk.status !== 'DOCKED') return;
        bulk.grabsRemaining = Math.max(0, bulk.grabsRemaining - 1);
        bulk.syncCargoVisual();
      },

      update(effDt, elapsed, containerBerths, onPortEvent) {
        const bobY = Math.sin(elapsed * 1.15 + 2.7) * 0.05;
        const rollZ = Math.sin(elapsed * 0.85 + 2.7) * 0.006;

        if (bulk.status === 'DOCKED') {
          g.visible = true;
          mooringGroup.visible = true;
          if (shipObj.wake) shipObj.wake.visible = false;
          g.position.set(dockX, CONFIG.WATER_Y + bobY, dockZ);
          g.rotation.set(0, dockYaw, rollZ);

          if (bulk.grabsRemaining <= 0) {
            bulk.status = 'PREPARING_DEPART';
            bulk.stateTimer = 0;
            if (typeof onPortEvent === 'function') {
              onPortEvent(`${bulk.vesselName} 散货卸空准备离泊 (东区散货泊位)`);
            }
          }
        } else if (bulk.status === 'PREPARING_DEPART') {
          bulk.stateTimer += effDt;
          g.position.set(dockX, CONFIG.WATER_Y + bobY, dockZ);
          g.rotation.set(0, dockYaw, rollZ);
          mooringGroup.visible = true;

          const cranesClear =
            registry && typeof registry.areBulkCranesClear === 'function' ? registry.areBulkCranesClear() : true;
          let channelBusy = false;
          if (Array.isArray(containerBerths)) {
            for (let i = 0; i < containerBerths.length; i++) {
              const ob = containerBerths[i];
              if (ob.status === 'APPROACHING' || ob.status === 'BERTHING' || ob.status === 'UNBERTHING' || ob.status === 'SAILING_OUT') {
                const ox = ob.ship.group.position.x;
                if (ox > 165 && ox < 385) {
                  channelBusy = true;
                  break;
                }
              }
            }
          }
          if (cranesClear && !channelBusy && bulk.stateTimer >= 1.2) {
            mooringGroup.visible = false;
            bulk.status = 'UNBERTHING';
            bulk.stateTimer = 0;
          }
        } else if (bulk.status === 'UNBERTHING') {
          mooringGroup.visible = false;
          if (shipObj.wake) {
            shipObj.wake.visible = true;
            setWakeIntensity(shipObj.wake, 0.45);
          }
          // S3：横移+外摆合计约 51.1 m，峰值速率 1.5×均速。
          // 原 9.0 s 时峰值 8.51 m/s，超出港内 6.0 m/s 上限；13.0 s 后峰值 5.90 m/s。
          const dur = 13.0;
          bulk.stateTimer = Math.min(dur, bulk.stateTimer + effDt);
          const t = bulk.stateTimer / dur;
          const ease = t * t * (3 - 2 * t);
          g.position.set(dockX + ease * 32.0, CONFIG.WATER_Y + bobY, dockZ + (-110.0 - dockZ) * ease);
          g.rotation.set(0, dockYaw * (1 - ease), rollZ * 0.4);
          if (t >= 1) {
            bulk.status = 'SAILING_OUT';
            bulk.speed = 0; // 解缆横移结束时速度为 0，离泊从静止起步
            g.rotation.set(0, 0, 0);
          }
        } else if (bulk.status === 'SAILING_OUT') {
          mooringGroup.visible = false;
          if (shipObj.wake) {
            shipObj.wake.visible = true;
            setWakeIntensity(shipObj.wake, Math.min(1.0, bulk.speed / 6.0) * 0.92);
          }
          // 港内离泊：巡航 6.0 m/s，自力加速度 0.10 m/s²
          bulk.speed = Math.min(6.0, bulk.speed + 0.10 * effDt);
          g.position.x += bulk.speed * effDt;
          g.position.y = CONFIG.WATER_Y + bobY;
          g.position.z = -110.0;

          if (g.position.x > 510) {
            bulk.status = 'INBOUND_QUEUE';
            bulk.queueTimer = 4.0;
            bulk.turnarounds++;
            bulk.vesselName = names[bulk.turnarounds % names.length];
            bulk.grabsRemaining = bulk.maxGrabs;
            bulk.syncCargoVisual();
            g.visible = false;
          }
        } else if (bulk.status === 'INBOUND_QUEUE') {
          mooringGroup.visible = false;
          g.visible = false;
          bulk.queueTimer = Math.max(0, bulk.queueTimer - effDt);
          let laneClear = true;
          if (Array.isArray(containerBerths)) {
            for (let i = 0; i < containerBerths.length; i++) {
              const ob = containerBerths[i];
              if (ob.status === 'APPROACHING' && ob.ship.group.position.x < -390) {
                laneClear = false;
                break;
              }
            }
          }
          if (bulk.queueTimer <= 0 && laneClear) {
            bulk.status = 'APPROACHING';
            bulk.speed = 6.0; // 进港道入口即按港内巡航速度入场
            g.visible = true;
            g.position.set(-510, CONFIG.WATER_Y, -92.0);
            g.rotation.set(0, 0, 0);
            if (typeof onPortEvent === 'function') {
              onPortEvent(`${bulk.vesselName} 满载进港靠向东区散货泊位`);
            }
          }
        } else if (bulk.status === 'APPROACHING') {
          mooringGroup.visible = false;
          if (shipObj.wake) {
            shipObj.wake.visible = true;
            setWakeIntensity(shipObj.wake, Math.min(1.0, bulk.speed / 6.0));
          }
          const targetX = dockX - 28.0;
          const distRem = Math.max(0, targetX - g.position.x);
          let aheadGap = 999;
          if (Array.isArray(containerBerths)) {
            for (let i = 0; i < containerBerths.length; i++) {
              const ob = containerBerths[i];
              if (ob.status === 'APPROACHING' || ob.status === 'BERTHING') {
                const dx = ob.ship.group.position.x - g.position.x;
                if (dx > 0 && dx < aheadGap) aheadGap = dx;
              }
            }
          }
          // 与集装箱泊位同一条制动曲线：v = √(2·a·d)，a = 0.15 m/s²，安全距离 160 m
          let desiredSpeed = Math.min(6.0, Math.max(0.3, Math.sqrt(2 * 0.15 * distRem)));
          desiredSpeed = Math.min(desiredSpeed, Math.sqrt(2 * 0.15 * Math.max(0, aheadGap - 160)));
          bulk.speed = bulk.speed > desiredSpeed
            ? Math.max(desiredSpeed, bulk.speed - 0.15 * effDt)
            : Math.min(desiredSpeed, bulk.speed + 0.10 * effDt);
          g.position.x += bulk.speed * effDt;
          g.position.y = CONFIG.WATER_Y + bobY;
          g.position.z = -92.0;

          if (g.position.x >= targetX) {
            bulk.status = 'BERTHING';
            bulk.stateTimer = 0;
            bulk.berthStartX = g.position.x;
          }
        } else if (bulk.status === 'BERTHING') {
          mooringGroup.visible = false;
          if (shipObj.wake) {
            shipObj.wake.visible = true;
            setWakeIntensity(shipObj.wake, 0.35 * (1.0 - bulk.stateTimer / 9.5));
          }
          const dur = 9.5;
          bulk.stateTimer = Math.min(dur, bulk.stateTimer + effDt);
          const t = bulk.stateTimer / dur;
          const ease = t * t * (3 - 2 * t);
          g.position.set(
            bulk.berthStartX + (dockX - bulk.berthStartX) * ease,
            CONFIG.WATER_Y + bobY,
            -92.0 + (dockZ + 92.0) * ease
          );
          g.rotation.set(0, dockYaw * ease, rollZ * 0.4);
          if (t >= 1) {
            bulk.status = 'DOCKED';
            mooringGroup.visible = true;
            if (shipObj.wake) shipObj.wake.visible = false;
            g.position.set(dockX, CONFIG.WATER_Y + bobY, dockZ);
            g.rotation.set(0, dockYaw, rollZ);
            if (typeof onPortEvent === 'function') {
              onPortEvent(`${bulk.vesselName} 靠妥东区码头开始散货卸船`);
            }
          }
        }
      },
    };

    bulk.syncCargoVisual();
    return bulk;
  }

  function createRiverFeederMesh(length, beam, hullColor, containerMaterials, shipMats, navRedMat, navGreenMat, nameSpec) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.56, metalness: 0.32 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0xb82924, roughness: 0.56, metalness: 0.12 });
    const whiteMat = shipMats.whiteMat;
    const darkAccentMat = shipMats.darkAccentMat;
    const accomMat = shipMats.accomMat;
    const bridgeWinMat = shipMats.bridgeWinMat;

    // D1：水线下船底加深到吃水 4.0 m（顶面 y=0.88 不变，外观不受影响）
    const boot = new THREE.Mesh(createHullExtrude(length * 0.99, beam * 0.99, 4.52, 0.18), bootMat);
    boot.position.y = -3.82;
    g.add(boot);

    const hull = new THREE.Mesh(createHullExtrude(length, beam, 2.35, 0.22), hullMat);
    hull.position.y = 0.85;
    hull.castShadow = true;
    g.add(hull);

    // 两舷平直船壳白色船名与刻度标识
    const TexturesRef = shipMats.Textures || window.PortTwin.Textures;
    if (TexturesRef && nameSpec) {
      const textMat = new THREE.MeshStandardMaterial({
        map: TexturesRef.createShipHullTextTexture(nameSpec.cn, nameSpec.en),
        alphaTest: 0.18,
        transparent: false,
        roughness: 0.45,
        metalness: 0.05,
      });
      const tz = beam * 0.5 + 0.17;
      const tw = length * 0.52;
      const th = 1.50;
      const sText = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), textMat);
      sText.position.set(-length * 0.06, 2.05, tz);
      const pText = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), textMat);
      pText.position.set(-length * 0.06, 2.05, -tz);
      pText.rotation.y = Math.PI;
      g.add(sText, pText);
    }

    // 高船艏外飘前段
    const bowFlare = createBowFlareMesh(length, beam, hullMat, bootMat);
    bowFlare.scale.y = 0.72;
    bowFlare.position.y = 0.45;
    g.add(bowFlare);

    // 货舱两舷白色护边
    [-beam * 0.46, beam * 0.46].forEach((cz) => {
      const coaming = new THREE.Mesh(new THREE.BoxGeometry(length * 0.62, 0.28, 0.32), whiteMat);
      coaming.position.set(-length * 0.06, 3.35, cz);
      g.add(coaming);
    });

    // 前置白色多层带窗舰桥与全景翼桥
    const bowBridgeX = length * 0.34;
    const accomW = Math.max(4.4, length * 0.105);
    const accom = new THREE.Mesh(new THREE.BoxGeometry(accomW, 4.4, beam * 0.76), accomMat);
    accom.position.set(bowBridgeX, 5.4, 0);
    accom.castShadow = true;
    g.add(accom);

    // 航道集装箱船后墙连续两段外扶梯（主甲板 y=3.35 -> 中层平台 y=5.50 -> 驾驶室露台 y=7.72）
    const feederAftX = bowBridgeX - accomW * 0.5;
    const midLedge = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.14, beam * 0.70), whiteMat);
    midLedge.position.set(feederAftX - 0.36, 5.50, 0);
    const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.60, beam * 0.70), whiteMat);
    midRail.position.set(feederAftX - 0.70, 5.82, 0);
    g.add(midLedge, midRail);
    [-1, 1].forEach((side) => {
      const zIn = side * 0.55;
      const zOut = side * (beam * 0.24);
      const sx = feederAftX - 0.36;
      addShipStairFlight(g, sx, 3.35, zIn, 5.50, zOut, whiteMat, whiteMat);
      addShipStairFlight(g, sx, 5.50, zOut, 7.72, zIn, whiteMat, whiteMat);
    });

    const brTerrace = new THREE.Mesh(new THREE.BoxGeometry(accomW + 1.4, 0.28, beam + 1.4), whiteMat);
    brTerrace.position.set(bowBridgeX - 0.1, 7.72, 0);
    const brCab = new THREE.Mesh(new THREE.BoxGeometry(accomW * 0.84, 1.45, beam + 1.2), bridgeWinMat);
    brCab.position.set(bowBridgeX + 0.2, 8.58, 0);
    const brRoof = new THREE.Mesh(new THREE.BoxGeometry(accomW + 0.6, 0.25, beam + 1.6), whiteMat);
    brRoof.position.set(bowBridgeX + 0.3, 9.42, 0);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 3.2, 6), whiteMat);
    mast.position.set(bowBridgeX + 0.2, 11.1, 0);
    g.add(brTerrace, brCab, brRoof, mast);

    if (navRedMat && navGreenMat) {
      const pl = new THREE.Mesh(new THREE.SphereGeometry(0.22, 5, 5), navRedMat);
      pl.position.set(bowBridgeX + 0.2, 9.3, -(beam * 0.5 + 0.75));
      const sl = new THREE.Mesh(new THREE.SphereGeometry(0.22, 5, 5), navGreenMat);
      sl.position.set(bowBridgeX + 0.2, 9.3, beam * 0.5 + 0.75);
      g.add(pl, sl);
    }

    // 船艉左右紧凑双排烟塔
    const sternX = -length * 0.44;
    [-beam * 0.32, beam * 0.32].forEach((tz) => {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(1.7, 3.2, 1.2), whiteMat);
      tower.position.set(sternX, 4.8, tz);
      const cowl = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.55, 1.3), darkAccentMat);
      cowl.position.set(sternX, 6.65, tz);
      g.add(tower, cowl);
    });

    // 3层 x 3列饱满彩色集装箱货堆（覆盖 -0.38*L .. +0.22*L）
    const cargoSpan = length * 0.54;
    const bays = Math.max(2, Math.min(4, Math.floor(cargoSpan / 7.2)));
    const boxLen = Math.min(8.6, (cargoSpan - 0.8) / bays);
    const cols = 3;
    const boxW = Math.min(2.35, (beam * 0.80) / cols);
    const boxH = 2.15;
    const boxGeo = new THREE.BoxGeometry(boxLen * 0.95, boxH, boxW * 0.92);
    const startBayX = -length * 0.34 + boxLen * 0.5;

    for (let t = 0; t < 3; t++) {
      for (let b = 0; b < bays; b++) {
        for (let c = 0; c < cols; c++) {
          const bx = startBayX + b * boxLen;
          const bz = (c - (cols - 1) * 0.5) * boxW;
          const matIdx = (b * 5 + c * 3 + t * 2 + Math.round(length)) % containerMaterials.length;
          const box = new THREE.Mesh(boxGeo, containerMaterials[matIdx]);
          box.position.set(bx, 4.25 + t * (boxH + 0.05), bz);
          g.add(box);
        }
      }
    }

    return g;
  }

  function createSculptedBargeMesh({ length, beam, hullColor, isCargoFull, superMat, winMat, wakeMats, shipAoMat, hullTextTex }, withDetail) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.62, metalness: 0.22 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x9b2420, roughness: 0.58, metalness: 0.1 });
    const coamingMat = new THREE.MeshStandardMaterial({ color: 0x6f7780, roughness: 0.75 });
    const holdMat = new THREE.MeshStandardMaterial({ color: isCargoFull ? 0x2c3035 : 0x6c6152, roughness: 0.94 });

    // D1：水线下船底加深到吃水 4.0 m（顶面 y=0.76 不变，外观不受影响）
    const boot = new THREE.Mesh(createHullExtrude(length * 0.985, beam * 0.985, 4.44, 0.16), bootMat);
    boot.position.y = -3.84;
    g.add(boot);

    const hull = new THREE.Mesh(createHullExtrude(length, beam, 1.8, 0.2), hullMat);
    hull.position.y = 0.65;
    hull.castShadow = true;
    g.add(hull);

    if (hullTextTex) {
      const textMat = new THREE.MeshStandardMaterial({
        map: hullTextTex,
        alphaTest: 0.18,
        transparent: false,
        roughness: 0.48,
        metalness: 0.05,
      });
      const tz = beam * 0.5 + 0.155;
      const tw = length * 0.52;
      const th = 1.18;
      const sText = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), textMat);
      sText.position.set(-length * 0.06, 1.60, tz);
      const pText = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), textMat);
      pText.position.set(-length * 0.06, 1.60, -tz);
      pText.rotation.y = Math.PI;
      g.add(sText, pText);
    }

    const coaming = new THREE.Mesh(new THREE.BoxGeometry(length * 0.64, 0.85, beam * 0.78), coamingMat);
    coaming.position.set(length * 0.04, 2.55, 0);
    g.add(coaming);

    const cargoGeo = new THREE.CylinderGeometry(beam * 0.33, beam * 0.36, length * 0.6, 10, 1, false, 0, Math.PI);
    cargoGeo.rotateZ(Math.PI / 2);
    const cargo = new THREE.Mesh(cargoGeo, holdMat);
    cargo.scale.set(1, 0.52, 1);
    cargo.position.set(length * 0.04, 2.5, 0);
    if (withDetail) cargo.userData.dynamic = true;
    g.add(cargo);

    const house = new THREE.Mesh(new THREE.BoxGeometry(5.6, 4.2, beam * 0.74), superMat);
    house.position.set(-length * 0.35, 4.2, 0);
    g.add(house);

    const win = new THREE.Mesh(new THREE.BoxGeometry(5.7, 0.9, beam * 0.68), winMat);
    win.position.set(-length * 0.35, 5.25, 0);
    g.add(win);

    if (!withDetail) {
      return g;
    }

    if (shipAoMat) {
      const waterAO = new THREE.Mesh(new THREE.PlaneGeometry(length * 1.15, beam * 1.65), shipAoMat);
      waterAO.rotation.x = -Math.PI / 2;
      waterAO.position.set(0, 0.05, 0);
      waterAO.userData.dynamic = true;
      g.add(waterAO);
    }

    let wake = null;
    if (wakeMats) {
      wake = createWakeMesh(length, beam, wakeMats, 2.7);
      wake.userData.dynamic = true;
      wake.visible = false;
      g.add(wake);
    }

    return { group: g, cargoMesh: cargo, hullMat, coamingMat, wake };
  }

  function createWakeMaterials(THREE, Textures, registry) {
    const foamTex = Textures.createWaterFoamTexture();
    const sprayTex = Textures.createSprayParticleTexture();
    const aerialShared = window.PortTwin.Aerial && window.PortTwin.Aerial.shared ? window.PortTwin.Aerial.shared : null;
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

    const wakeSharedUniforms = {
      uTime: { value: 0 },
      uFoamColor: { value: new THREE.Color(0xf4faff) },
      uFoamOpacity: { value: 0.92 },
      uPointScale: { value: 540 * dpr },
    };

    if (registry) {
      registry.wakeUniforms = registry.wakeUniforms || [];
      registry.wakeUniforms.push(wakeSharedUniforms);
    }

    const fallbackAerialDir = { value: new THREE.Vector3(0.4, 0.5, 0.6).normalize() };
    const fallbackAerialColor = { value: new THREE.Color(0xfff0d8) };
    const fallbackAerialParams = { value: new THREE.Vector4(1 / 400, 0, 0.55, 0.96) };

    const surfaceUniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: wakeSharedUniforms.uTime,
        uFoamColor: wakeSharedUniforms.uFoamColor,
        uFoamOpacity: wakeSharedUniforms.uFoamOpacity,
        uFoamMap: { value: foamTex },
        uAerialSunDir: aerialShared ? aerialShared.uAerialSunDir : fallbackAerialDir,
        uAerialSunColor: aerialShared ? aerialShared.uAerialSunColor : fallbackAerialColor,
        uAerialParams: aerialShared ? aerialShared.uAerialParams : fallbackAerialParams,
      },
    ]);
    // UniformsUtils.merge 会深拷贝 uniform 对象，必须重新指向共享引用以支持实时动画与氛围切换
    surfaceUniforms.uTime = wakeSharedUniforms.uTime;
    surfaceUniforms.uFoamColor = wakeSharedUniforms.uFoamColor;
    surfaceUniforms.uFoamOpacity = wakeSharedUniforms.uFoamOpacity;
    if (aerialShared) {
      surfaceUniforms.uAerialSunDir = aerialShared.uAerialSunDir;
      surfaceUniforms.uAerialSunColor = aerialShared.uAerialSunColor;
      surfaceUniforms.uAerialParams = aerialShared.uAerialParams;
    }

    const surfaceMat = new THREE.ShaderMaterial({
      uniforms: surfaceUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader: /* glsl */ `
        attribute float aPhase;
        varying vec2 vUv;
        varying float vPhase;
        #include <fog_pars_vertex>
        void main() {
          vUv = uv;
          vPhase = aPhase;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uFoamColor;
        uniform float uFoamOpacity;
        uniform sampler2D uFoamMap;
        varying vec2 vUv;
        varying float vPhase;
        #include <fog_pars_fragment>

        void main() {
          float along = clamp(1.0 - vUv.x, 0.0, 1.0);
          float across = (vUv.y - 0.5) * 2.0;
          float absAcross = abs(across);

          vec2 uv1 = vec2(
            along * 3.8 - uTime * 1.25 + vPhase,
            across * 1.65 + 0.5 + sin(along * 6.0 - uTime * 1.8 + vPhase) * 0.04
          );
          vec2 uv2 = vec2(
            along * 7.4 - uTime * 1.95 - vPhase * 0.7,
            across * 2.8 + 0.5 - sin(along * 9.0 - uTime * 2.2) * 0.03
          );
          vec3 f1 = texture2D(uFoamMap, uv1).rgb;
          vec3 f2 = texture2D(uFoamMap, uv2).rgb;

          // 1. 船尾螺旋桨翻涌白水核心 (Propeller Boil)
          float boilWidth = mix(0.15, 0.34, pow(along, 0.75));
          float boilDist = absAcross + (f1.b - 0.5) * 0.10;
          float boilMask = 1.0 - smoothstep(boilWidth * 0.35, boilWidth, boilDist);
          float boilLenFade = smoothstep(0.0, 0.04, along) * (1.0 - smoothstep(0.32, 0.95, along));
          float nearStern = 1.0 - smoothstep(0.05, 0.22, along);
          float boilTex = mix(
            smoothstep(0.24, 0.78, f1.r * 0.58 + f2.g * 0.56),
            0.68 + 0.32 * f2.g,
            nearStern
          );
          float boil = boilMask * boilLenFade * boilTex * 1.0;

          // 2. 两侧扩散碎浪花带 (Kelvin V-Wake Foam)
          float vLine = 0.16 + 0.70 * pow(along, 0.84) + (f1.b - 0.5) * 0.09;
          float vBand = mix(0.08, 0.22, along);
          float vDist = abs(absAcross - vLine);
          float vEnv = 1.0 - smoothstep(vBand * 0.18, vBand, vDist);
          float ripple = 0.55 + 0.45 * sin((along * 26.0 - absAcross * 14.0) - uTime * 3.2 + f1.b * 4.0);
          float vFoam = smoothstep(0.24, 0.76, f1.r * 0.65 + f2.r * 0.45) * ripple;
          float vLenFade = smoothstep(0.01, 0.08, along) * (1.0 - smoothstep(0.45, 0.98, along));
          float vWake = vEnv * vFoam * vLenFade * 0.84;

          // 边缘羽化，杜绝平面边线
          float edgeGuard =
            smoothstep(0.0, 0.03, along) *
            (1.0 - smoothstep(0.85, 1.0, along)) *
            (1.0 - smoothstep(0.80, 0.97, absAcross));

          float foamVal = clamp(max(boil, vWake) + boil * vWake * 0.25, 0.0, 1.0) * edgeGuard;
          float alpha = foamVal * uFoamOpacity;
          if (alpha < 0.008) discard;

          float crestMask = smoothstep(0.42, 0.88, max(boil, vWake));
          vec3 tintBody = uFoamColor * vec3(0.84, 0.93, 0.98);
          vec3 col = mix(tintBody, uFoamColor, crestMask);
          gl_FragColor = vec4(col, alpha);
          #include <fog_fragment>
        }
      `,
    });

    const sprayUniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: wakeSharedUniforms.uTime,
        uFoamColor: wakeSharedUniforms.uFoamColor,
        uFoamOpacity: wakeSharedUniforms.uFoamOpacity,
        uPointScale: wakeSharedUniforms.uPointScale,
        uSprayMap: { value: sprayTex },
        uAerialSunDir: aerialShared ? aerialShared.uAerialSunDir : fallbackAerialDir,
        uAerialSunColor: aerialShared ? aerialShared.uAerialSunColor : fallbackAerialColor,
        uAerialParams: aerialShared ? aerialShared.uAerialParams : fallbackAerialParams,
      },
    ]);
    sprayUniforms.uTime = wakeSharedUniforms.uTime;
    sprayUniforms.uFoamColor = wakeSharedUniforms.uFoamColor;
    sprayUniforms.uFoamOpacity = wakeSharedUniforms.uFoamOpacity;
    sprayUniforms.uPointScale = wakeSharedUniforms.uPointScale;
    if (aerialShared) {
      sprayUniforms.uAerialSunDir = aerialShared.uAerialSunDir;
      sprayUniforms.uAerialSunColor = aerialShared.uAerialSunColor;
      sprayUniforms.uAerialParams = aerialShared.uAerialParams;
    }

    const sprayMat = new THREE.ShaderMaterial({
      uniforms: sprayUniforms,
      transparent: true,
      depthWrite: false,
      fog: true,
      vertexShader: /* glsl */ `
        attribute vec4 aEmit;
        attribute vec4 aSeed;
        uniform float uTime;
        uniform float uPointScale;
        varying float vAlpha;
        varying float vRot;
        #include <fog_pars_vertex>
        void main() {
          float age = fract(uTime * aSeed.y + aSeed.x);
          vec3 pos = vec3(
            aEmit.x - age * aEmit.w,
            4.0 * aEmit.z * age * (1.0 - age) + 0.12,
            aEmit.y + aSeed.z * pow(age, 0.85)
          );
          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = clamp(aSeed.w * (0.65 + 0.75 * age) * uPointScale / max(-mvPosition.z, 1.0), 1.5, 34.0);
          vAlpha = smoothstep(0.0, 0.14, age) * (1.0 - smoothstep(0.50, 1.0, age));
          vRot = aSeed.x * 6.283185 + age * 2.4;
          #include <fog_vertex>
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uFoamColor;
        uniform float uFoamOpacity;
        uniform sampler2D uSprayMap;
        varying float vAlpha;
        varying float vRot;
        #include <fog_pars_fragment>
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float cs = cos(vRot);
          float sn = sin(vRot);
          vec2 rUv = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) + 0.5;
          if (rUv.x < 0.0 || rUv.x > 1.0 || rUv.y < 0.0 || rUv.y > 1.0) discard;
          vec4 tex = texture2D(uSprayMap, rUv);
          float alpha = tex.a * vAlpha * uFoamOpacity * 0.92;
          if (alpha < 0.015) discard;
          gl_FragColor = vec4(uFoamColor * tex.rgb, alpha);
          #include <fog_fragment>
        }
      `,
    });

    const sideFoamMat = new THREE.ShaderMaterial({
      uniforms: surfaceUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader: /* glsl */ `
        attribute float aPhase;
        varying vec2 vUv;
        varying float vPhase;
        #include <fog_pars_vertex>
        void main() {
          vUv = uv;
          vPhase = aPhase;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uFoamColor;
        uniform float uFoamOpacity;
        uniform sampler2D uFoamMap;
        varying vec2 vUv;
        varying float vPhase;
        #include <fog_pars_fragment>

        void main() {
          // vUv.x: 0 (船艏) -> 1 (船尾); vUv.y: 0 (紧贴船体) -> 1 (外侧江面)
          float along = clamp(vUv.x, 0.0, 1.0);
          float outDist = clamp(vUv.y, 0.0, 1.0);

          vec2 uv1 = vec2(along * 6.5 - uTime * 1.75 + vPhase, outDist * 1.45 + 0.15);
          vec2 uv2 = vec2(along * 11.5 - uTime * 2.45 - vPhase * 0.6, outDist * 2.2);
          vec3 f1 = texture2D(uFoamMap, uv1).rgb;
          vec3 f2 = texture2D(uFoamMap, uv2).rgb;

          float bowFade = smoothstep(0.0, 0.07, along);
          float sternFade = 1.0 - smoothstep(0.86, 1.0, along);
          float foamTex = smoothstep(0.18, 0.75, f1.r * 0.60 + f2.g * 0.52);

          // 1. 紧贴船舷水线的剧烈碎白沫核心带
          float hullEdge = (1.0 - smoothstep(0.04, 0.36, outDist + (f1.b - 0.5) * 0.14)) * (0.55 + 0.45 * foamTex);
          // 2. 自船艏/船肩向外斜向扩散的开尔文侧浪波纹
          float waveCrest = 0.5 + 0.5 * sin(along * 18.0 - outDist * 11.0 - uTime * 3.8 + f1.b * 3.2);
          float shoulderBand = (1.0 - smoothstep(0.18, 0.94, outDist + (f2.b - 0.5) * 0.22)) * (1.0 - smoothstep(0.78, 0.98, outDist));
          float sideRipple = shoulderBand * foamTex * (0.38 + 0.62 * waveCrest);

          float combined = clamp(max(hullEdge, sideRipple * 0.92), 0.0, 1.0);
          float alpha = bowFade * sternFade * combined * uFoamOpacity * 0.94;
          if (alpha < 0.008) discard;

          vec3 col = mix(uFoamColor * vec3(0.84, 0.93, 0.98), uFoamColor, smoothstep(0.38, 0.88, max(hullEdge, waveCrest * foamTex)));
          gl_FragColor = vec4(col, alpha);
          #include <fog_fragment>
        }
      `,
    });

    return {
      surfaceMat,
      sideFoamMat,
      sprayMat,
      shared: wakeSharedUniforms,
    };
  }

  function setWakeIntensity(wakeGroup, sx) {
    if (!wakeGroup) return;
    if (wakeGroup.userData && wakeGroup.userData.sternGroup) {
      wakeGroup.userData.sternGroup.scale.x = sx;
    } else {
      wakeGroup.scale.x = sx;
    }
    if (wakeGroup.userData && wakeGroup.userData.sideFoamGroup) {
      const sf = wakeGroup.userData.sideFoamGroup;
      sf.visible = sx > 0.10;
      sf.scale.z = 1.0;
    }
  }

  function createWakeMesh(shipLen, beam, wakeMats, phase = 0) {
    const THREE = window.THREE;
    const wakeGroup = new THREE.Group();
    wakeGroup.position.set(-shipLen * 0.46, 0.15, 0);
    wakeGroup.userData.baseY = 0.15;

    const sternGroup = new THREE.Group();
    wakeGroup.add(sternGroup);
    wakeGroup.userData.sternGroup = sternGroup;

    const wakeLen = shipLen * 1.35;
    const wakeWidth = beam * 2.6;
    const geo = new THREE.PlaneGeometry(wakeLen, wakeWidth, 1, 1);
    geo.rotateX(-Math.PI / 2);
    // 前端 x=0 严格锁在船尾，缩放 scale.x 时尾迹从船尾向后伸展而不脱节
    geo.translate(-wakeLen * 0.5, 0, 0);
    const vCount = geo.attributes.position.count;
    const phases = new Float32Array(vCount);
    for (let i = 0; i < vCount; i++) phases[i] = phase;
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const wakePlane = new THREE.Mesh(geo, wakeMats.surfaceMat);
    wakePlane.renderOrder = 2;
    sternGroup.add(wakePlane);

    // 3D 船尾飞溅水花粒子
    const count = shipLen >= 60 ? 72 : 52;
    const positions = new Float32Array(count * 3);
    const emits = new Float32Array(count * 4);
    const seeds = new Float32Array(count * 4);

    let rng = ((Math.round((shipLen * 17 + beam * 31 + phase * 97) * 100) | 0) ^ 0x9e3779b9) >>> 0;
    function nextRand() {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    }

    const heightScale = Math.max(0.85, Math.min(1.45, beam / 10.0));
    const widthScale = beam / 10.0;

    for (let i = 0; i < count; i++) {
      const startX = -1.6 + nextRand() * 2.0;
      const startZ = (nextRand() * 2.0 - 1.0) * beam * 0.30;
      const peakH = (0.55 + nextRand() * 1.05) * heightScale;
      const trailLen = shipLen * (0.22 + nextRand() * 0.30);

      const phaseOffset = nextRand();
      const rate = 0.62 + nextRand() * 0.55;
      const sideSign = startZ >= 0 ? 1 : -1;
      const sideDrift = sideSign * (0.4 + nextRand() * 1.6) * widthScale;
      const baseSize = 1.8 + nextRand() * 1.9;

      positions[i * 3] = startX;
      positions[i * 3 + 1] = 0.2;
      positions[i * 3 + 2] = startZ;

      emits[i * 4] = startX;
      emits[i * 4 + 1] = startZ;
      emits[i * 4 + 2] = peakH;
      emits[i * 4 + 3] = trailLen;

      seeds[i * 4] = phaseOffset;
      seeds[i * 4 + 1] = rate;
      seeds[i * 4 + 2] = sideDrift;
      seeds[i * 4 + 3] = baseSize;
    }

    const sprayGeo = new THREE.BufferGeometry();
    sprayGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    sprayGeo.setAttribute('aEmit', new THREE.BufferAttribute(emits, 4));
    sprayGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    sprayGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(-shipLen * 0.35, 0.8, 0), shipLen * 0.7);

    const sprayPoints = new THREE.Points(sprayGeo, wakeMats.sprayMat);
    sprayPoints.renderOrder = 3;
    sternGroup.add(sprayPoints);

    // 船侧水线白沫浪带（紧贴船艏至船尾两侧轮廓，保持不被 sternGroup.scale.x 压缩）
    if (wakeMats.sideFoamMat) {
      const sideFoamGroup = new THREE.Group();
      wakeGroup.add(sideFoamGroup);
      wakeGroup.userData.sideFoamGroup = sideFoamGroup;

      const hL = shipLen * 0.5;
      const hB = beam * 0.5;
      function hullEdgeZ(shipX) {
        if (shipX >= hL * 0.42) {
          const u = Math.min(1, Math.max(0, (shipX - hL * 0.42) / (hL * 0.58)));
          const omt = 1 - u;
          // 对应 createHullExtrude 船艏三次贝塞尔外轮廓 Z(u)
          return (
            omt * omt * omt * hB +
            3 * omt * omt * u * (hB * 0.9) +
            3 * omt * u * u * (hB * 0.35)
          );
        }
        if (shipX <= -hL * 0.70) {
          const u = Math.min(1, Math.max(0, (-shipX - hL * 0.70) / (hL * 0.26)));
          return hB * (1 - 0.28 * u);
        }
        return hB;
      }

      const segs = 18;
      const sfPos = [];
      const sfUv = [];
      const sfPhase = [];
      const stripWidth = beam * 0.85;

      [-1, 1].forEach((side) => {
        for (let i = 0; i < segs; i++) {
          const a0 = i / segs; // 0 = 船艏, 1 = 船尾
          const a1 = (i + 1) / segs;
          const sx0 = hL * (0.98 - 1.90 * a0);
          const sx1 = hL * (0.98 - 1.90 * a1);
          // 转换到 wakeGroup 局部坐标（wakeGroup.x = -0.46 * shipLen）
          const lx0 = sx0 + shipLen * 0.46;
          const lx1 = sx1 + shipLen * 0.46;

          const in0 = Math.max(0.05, hullEdgeZ(sx0) - 0.14);
          const in1 = Math.max(0.05, hullEdgeZ(sx1) - 0.14);
          const out0 = in0 + stripWidth * (0.35 + 0.65 * Math.pow(a0, 0.72));
          const out1 = in1 + stripWidth * (0.35 + 0.65 * Math.pow(a1, 0.72));

          const zIn0 = side * in0;
          const zIn1 = side * in1;
          const zOut0 = side * out0;
          const zOut1 = side * out1;

          // 严格保持正面法线朝 +Y（消除原实现背面剔除）
          if (side > 0) {
            sfPos.push(
              lx0, 0.0, zIn0, lx1, 0.0, zOut1, lx0, 0.0, zOut0,
              lx0, 0.0, zIn0, lx1, 0.0, zIn1, lx1, 0.0, zOut1
            );
            sfUv.push(a0, 0, a1, 1, a0, 1, a0, 0, a1, 0, a1, 1);
          } else {
            sfPos.push(
              lx0, 0.0, zIn0, lx0, 0.0, zOut0, lx1, 0.0, zOut1,
              lx0, 0.0, zIn0, lx1, 0.0, zOut1, lx1, 0.0, zIn1
            );
            sfUv.push(a0, 0, a0, 1, a1, 1, a0, 0, a1, 1, a1, 0);
          }
          for (let k = 0; k < 6; k++) sfPhase.push(phase + (side > 0 ? 0.5 : 0.0));
        }
      });

      const sfGeo = new THREE.BufferGeometry();
      sfGeo.setAttribute('position', new THREE.Float32BufferAttribute(sfPos, 3));
      sfGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sfUv, 2));
      sfGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(sfPhase, 1));
      const sideFoamMesh = new THREE.Mesh(sfGeo, wakeMats.sideFoamMat);
      sideFoamMesh.renderOrder = 2;
      sideFoamGroup.add(sideFoamMesh);

      // 船艏破浪 + 左右两舷 3D 飞溅水花粒子
      const sideCount = shipLen >= 60 ? 64 : 44;
      const ssPos = new Float32Array(sideCount * 3);
      const ssEmit = new Float32Array(sideCount * 4);
      const ssSeed = new Float32Array(sideCount * 4);
      for (let i = 0; i < sideCount; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        const a = 0.02 + nextRand() * 0.72; // 集中于船艏至中后段水线
        const sx = hL * (0.98 - 1.90 * a);
        const lx = sx + shipLen * 0.46;
        const edgeZ = hullEdgeZ(sx);
        const startZ = side * (edgeZ + 0.15 + nextRand() * 0.25);
        const bowBoost = a < 0.25 ? 1.35 : 0.75;
        const peakH = (0.45 + nextRand() * 0.75) * heightScale * bowBoost;
        const trailLen = shipLen * (0.08 + nextRand() * 0.14);

        ssPos[i * 3] = lx;
        ssPos[i * 3 + 1] = 0.22;
        ssPos[i * 3 + 2] = startZ;

        ssEmit[i * 4] = lx;
        ssEmit[i * 4 + 1] = startZ;
        ssEmit[i * 4 + 2] = peakH;
        ssEmit[i * 4 + 3] = trailLen;

        ssSeed[i * 4] = nextRand();
        ssSeed[i * 4 + 1] = 0.75 + nextRand() * 0.65;
        ssSeed[i * 4 + 2] = side * (1.8 + nextRand() * 3.2) * widthScale;
        ssSeed[i * 4 + 3] = 1.7 + nextRand() * 1.8;
      }
      const ssGeo = new THREE.BufferGeometry();
      ssGeo.setAttribute('position', new THREE.BufferAttribute(ssPos, 3));
      ssGeo.setAttribute('aEmit', new THREE.BufferAttribute(ssEmit, 4));
      ssGeo.setAttribute('aSeed', new THREE.BufferAttribute(ssSeed, 4));
      ssGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(shipLen * 0.46, 0.8, 0), shipLen * 0.72);
      const sideSprayPoints = new THREE.Points(ssGeo, wakeMats.sprayMat);
      sideSprayPoints.renderOrder = 3;
      sideFoamGroup.add(sideSprayPoints);
    }

    return wakeGroup;
  }

  // 导出内部路径及防碰撞辅助函数供无渲染仿真校验使用
  window.PortTwin.Traffic = {
    buildTraffic,
    _internal: {
      buildTruckRoutes,
      sampleRouteByDistance,
      findClearSpawnDist,
      applyArticulatedPose,
      stepTruckTraffic,
    },
  };
})();
