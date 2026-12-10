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
        { mat: headlightMat, dayIntensity: 0.0, nightIntensity: 2.4 },
        { mat: taillightMat, dayIntensity: 0.0, nightIntensity: 1.8 }
      );
    }

    const dockedShips = [];
    const riverShips = [];
    const trucks = [];
    const radars = [];

    // 1. 4艘在泊集装箱船 (Z = -73)
    CONFIG.DOCKED_SHIPS.forEach((spec, idx) => {
      const { group: ship, radar } = createSculptedContainerShip(spec, {
        containerMaterials,
        hullPBR,
        superMat,
        deckMat,
        lifeboatMat,
        winMat,
        navGreenMat,
        navRedMat,
      });
      ship.position.set(spec.x, CONFIG.WATER_Y, spec.z);
      trafficGroup.add(ship);
      if (radar) radars.push(radar);

      const pickInfo = {
        type: 'ship',
        id: spec.id,
        title: spec.name,
        subtitle: `${spec.berth} · 在泊集装箱支线船`,
        focusPoint: [spec.x, 8, spec.z],
        cameraOffset: [-48, 28, 52],
        spec,
        getTelemetry() {
          return [
            { label: '当前泊位', value: spec.berth },
            { label: '船长 / 船宽', value: `${spec.length}m / ${spec.beam}m` },
            { label: '装卸进度', value: `${spec.progress}% (${spec.doneTeu}/${spec.totalTeu} TEU)` },
            { label: '航线', value: '武汉阳逻 ↔ 上海外高桥' },
            { label: '船舶状态', value: '靠泊装卸作业中' },
          ];
        },
      };
      ship.userData.pickable = pickInfo;
      ship.traverse((m) => {
        if (m.isMesh) m.userData.pickable = pickInfo;
      });
      if (registry) {
        registry.pickables.push(ship);
        registry.shipMap.set(spec.id, { group: ship, spec, pickInfo });
      }
      dockedShips.push({ group: ship, spec, phase: idx * 1.3 });
    });

    // 2. 东区散货码头靠泊散货船
    const eastBulkShip = createSculptedBargeMesh({
      length: 76,
      beam: 14,
      hullColor: 0x354352,
      isCargoFull: true,
      superMat,
      winMat,
    });
    eastBulkShip.position.set(290, CONFIG.WATER_Y, -68);
    eastBulkShip.rotation.y = 0.22;
    trafficGroup.add(eastBulkShip);
    dockedShips.push({ group: eastBulkShip, spec: { z: -68 }, phase: 2.7 });

    // 3. 长江航道分道船舶与锚泊船群（同向车道等速等距，互不追尾穿模）
    const wakeMat = new THREE.MeshBasicMaterial({
      map: Textures.createWakeTexture(),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const downstreamLanes = [-114, -134, -154, -174];
    const upstreamLanes = [-225, -247, -269, -291];
    const laneSpeedsDown = [7.2, 8.6, 6.4, 9.2];
    const laneSpeedsUp = [6.8, 8.1, 7.5, 9.0];

    for (let i = 0; i < 28; i++) {
      const isAnchored = i >= 20;
      const isContainerBarge = i % 3 === 0;
      const len = 36 + ((i * 19) % 34);
      const beam = 7.8 + ((i * 7) % 4.0);
      const hullColors = [0x1b4869, 0x2a4b3d, 0x404a56, 0x732a24, 0x245680];

      const vessel = isContainerBarge
        ? createRiverFeederMesh(len, beam, hullColors[i % hullColors.length], containerMaterials, superMat, winMat)
        : createSculptedBargeMesh({
            length: len,
            beam,
            hullColor: hullColors[i % hullColors.length],
            isCargoFull: i % 2 === 0,
            superMat,
            winMat,
          });

      let dir = 1;
      let laneZ = -125;
      let speed = 0;
      let startX = 0;

      if (isAnchored) {
        const aIdx = i - 20; // 0..7
        const col = aIdx % 4;
        const row = Math.floor(aIdx / 4);
        laneZ = -192 - row * 18;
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
        wake = createWakeMesh(len, beam, wakeMat);
        vessel.add(wake);
      }

      trafficGroup.add(vessel);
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
    const cabColors = [0xf2f5f8, 0x185fa8, 0xd96220, 0xc7281e];
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x191c20, roughness: 0.88 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xc8cfd8, roughness: 0.3, metalness: 0.8 });
    const chassisMat = new THREE.MeshStandardMaterial({ color: 0x2c323a, roughness: 0.62, metalness: 0.38 });
    const trailerFrameMat = new THREE.MeshStandardMaterial({ color: 0xb92b22, roughness: 0.45, metalness: 0.35 });
    const chevronMat = new THREE.MeshStandardMaterial({ map: Textures.createChevronTexture(), roughness: 0.55 });

    for (let i = 0; i < truckCount; i++) {
      const routeIdx = i % routes.length;
      const route = routes[routeIdx];
      const hasBox = i % 3 !== 2;
      const cabColor = cabColors[i % cabColors.length];
      const boxMat = containerMaterials[i % containerMaterials.length];

      const meshParts = createArticulatedTruckMesh({
        cabColor,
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

      // 计算无初始冲突的均匀环线起点
      const countInRoute = Math.ceil(truckCount / routes.length);
      const slotInRoute = Math.floor(i / routes.length);
      let sDist = ((slotInRoute / countInRoute) * route.totalLength + routeIdx * 28) % route.totalLength;
      sDist = findClearSpawnDist(route, sDist, trucks);

      const maxSpeed = 10.8 + (i % 3) * 1.1;
      const truckState = {
        id: `T${String(i + 1).padStart(2, '0')}`,
        index: i,
        group: meshParts.root,
        tractor: meshParts.tractorGroup,
        trailer: meshParts.trailerGroup,
        boxMesh: meshParts.boxMesh,
        containerMaterials,
        liveryIdx: i % containerMaterials.length,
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
        visitedPier: false,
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
      };

      applyArticulatedPose(truckState, CONFIG.DECK_Y);

      const pickInfo = {
        type: 'truck',
        id: truckState.id,
        title: `港内集卡 ${truckState.id}`,
        subtitle: '6×4 牵引头 + 40ft 鹅颈骨架半挂车',
        focusPoint: [0, CONFIG.DECK_Y + 3, 0],
        cameraOffset: [-18, 12, 22],
        getFocusPoint() {
          return [meshParts.root.position.x, meshParts.root.position.y + 2, meshParts.root.position.z];
        },
        getTelemetry() {
          const statusStr = truckState.parkedAtCrane
            ? `与 ${truckState.assignedCrane.state.id} 协同装卸中`
            : truckState.assignedCrane
            ? `前往 ${truckState.assignedCrane.state.id} 泊位对位`
            : truckState.yielding
            ? '路口 / 跟车智能礼让'
            : '港内通道正常巡航';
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

      meshParts.root.userData.pickable = pickInfo;
      meshParts.root.traverse((m) => {
        if (m.isMesh) m.userData.pickable = pickInfo;
      });
      if (registry) {
        registry.pickables.push(meshParts.root);
      }

      trucks.push(truckState);
    }

    function update(dt, elapsed, simSpeed, stsList) {
      const effDt = dt * simSpeed;
      if (effDt <= 0) return;

      for (let i = 0; i < radars.length; i++) {
        radars[i].rotation.y += effDt * 2.6;
      }

      for (let i = 0; i < dockedShips.length; i++) {
        const s = dockedShips[i];
        s.group.position.y = CONFIG.WATER_Y + Math.sin(elapsed * 1.2 + s.phase) * 0.08;
        s.group.rotation.z = Math.sin(elapsed * 0.9 + s.phase) * 0.007;
      }

      for (let i = 0; i < riverShips.length; i++) {
        const rs = riverShips[i];
        if (!rs.anchored) {
          rs.group.position.x += rs.dir * rs.speed * effDt;
          if (rs.group.position.x > 490) rs.group.position.x = -490;
          if (rs.group.position.x < -490) rs.group.position.x = 490;
          if (rs.wake) {
            rs.wake.scale.x = 0.94 + Math.sin(elapsed * 3.5 + rs.phase) * 0.06;
          }
        }
        rs.group.position.y = CONFIG.WATER_Y + Math.sin(elapsed * 1.35 + rs.phase) * 0.085;
      }

      // 子步进物理更新（步长 <= 0.05s，防止高倍速下跨步穿模）
      const subSteps = Math.max(1, Math.ceil(effDt / 0.05));
      const stepDt = effDt / subSteps;
      for (let s = 0; s < subSteps; s++) {
        stepTruckTraffic(trucks, stepDt, CONFIG, stsList);
      }

      // 同步刹车灯亮度与旋转车轮姿态
      for (let i = 0; i < trucks.length; i++) {
        const tr = trucks[i];
        const braking = tr.yielding || tr.parkedAtCrane || tr.speed < 2.0;
        tr.brakeMat.emissiveIntensity = braking ? 2.4 : 0.35;
        for (let w = 0; w < tr.wheels.length; w++) {
          tr.wheels[w].rotation.x = tr.wheelAngle;
        }
      }
    }

    return {
      group: trafficGroup,
      dockedShips,
      riverShips,
      trucks,
      update,
    };
  }

  /**
   * 构造高精细 6x4 牵引车头 + 40ft 鹅颈骨架式半挂车（独立铰接旋转）
   */
  function createArticulatedTruckMesh({
    cabColor,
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

    const cabMat = new THREE.MeshStandardMaterial({ color: cabColor, roughness: 0.34, metalness: 0.28 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x132230, roughness: 0.1, metalness: 0.86 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8dfe6, roughness: 0.2, metalness: 0.92 });
    const amberMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });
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

    function addWheel(parent, x, y, z) {
      const wg = new THREE.Group();
      wg.position.set(x, y, z);
      const tire = new THREE.Mesh(tireGeo, wheelMat);
      tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, rimMat);
      const hub = new THREE.Mesh(hubGeo, chassisMat);
      wg.add(tire, rim, hub);
      parent.add(wg);
      wheels.push(wg);
    }

    // ==================== A. 牵引车头组 (中心在鞍座 X=0, Z=0，朝向 +Z) ====================
    const tractorGroup = new THREE.Group();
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

    // 塑形挤压驾驶室侧面轮廓（含微倾前挡风与圆润车顶）
    const cabProfile = new THREE.Shape();
    cabProfile.moveTo(-0.95, 1.08); // 驾驶室后下角
    cabProfile.lineTo(1.72, 1.08); // 驾驶室前下角
    cabProfile.lineTo(1.78, 1.98); // 前中格栅转折
    cabProfile.lineTo(1.52, 3.05); // 前倾风挡上沿
    cabProfile.quadraticCurveTo(1.38, 3.28, 1.08, 3.3); // 车顶前圆角
    cabProfile.lineTo(-0.82, 3.3); // 车顶后沿
    cabProfile.quadraticCurveTo(-0.95, 3.28, -0.95, 3.08);
    cabProfile.closePath();

    const cabGeo = new THREE.ExtrudeGeometry(cabProfile, {
      depth: 2.34,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    // 旋转使 Shape 的 +X 对应朝前 +Z，宽度沿 X 居中
    cabGeo.translate(0, 0, -1.17);
    cabGeo.rotateY(-Math.PI / 2);

    const cabBody = new THREE.Mesh(cabGeo, cabMat);
    cabBody.position.set(0, 0, 2.55);
    cabBody.castShadow = true;
    cabBody.receiveShadow = true;
    tractorGroup.add(cabBody);

    // 驾驶室顶部空气导流罩 + 黄色示廓灯
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.65, 1.65), cabMat);
    spoiler.position.set(0, 3.62, 2.58);
    spoiler.rotation.x = 0.24;
    spoiler.castShadow = true;
    tractorGroup.add(spoiler);

    [-0.85, 0, 0.85].forEach((cx) => {
      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.08), amberMat);
      marker.position.set(cx, 3.35, 3.92);
      tractorGroup.add(marker);
    });

    // 全景倾斜前挡风玻璃 + 黑色侧窗 + 遮阳眉
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.96, 0.08), glassMat);
    windshield.position.set(0, 2.56, 4.2);
    windshield.rotation.x = -0.23;
    tractorGroup.add(windshield);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.18, 0.24), chassisMat);
    visor.position.set(0, 3.08, 4.18);
    visor.rotation.x = 0.15;
    tractorGroup.add(visor);

    [-1.23, 1.23].forEach((sx) => {
      const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.78, 1.32), glassMat);
      sideWin.position.set(sx, 2.6, 3.15);
      tractorGroup.add(sideWin);
    });

    // 前脸深色进气中网 + 镀铬横饰条 + 车标
    const grilleBox = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.84, 0.1), chassisMat);
    grilleBox.position.set(0, 1.54, 4.35);
    tractorGroup.add(grilleBox);

    [1.3, 1.52, 1.74].forEach((gy) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.06, 0.12), chromeMat);
      bar.position.set(0, gy, 4.37);
      tractorGroup.add(bar);
    });

    // 重型钢制前保险杠 + 嵌入式大灯 + 转向灯 + 黄色号牌
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.42, 0.36), chassisMat);
    frontBumper.position.set(0, 0.84, 4.34);
    frontBumper.castShadow = true;
    tractorGroup.add(frontBumper);

    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.16, 0.05), amberMat);
    plate.position.set(0, 0.82, 4.53);
    tractorGroup.add(plate);

    [-0.94, 0.94].forEach((lx) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.2, 0.08), headlightMat);
      hl.position.set(lx, 0.9, 4.5);
      const turn = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.08), amberMat);
      turn.position.set(lx + (lx > 0 ? 0.22 : -0.22), 0.9, 4.49);
      tractorGroup.add(hl, turn);
    });

    // 门架式双外后视镜臂
    [-1.36, 1.36].forEach((mx) => {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.06), chassisMat);
      arm.position.set(mx * 0.94, 2.78, 3.85);
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.46, 0.18), chassisMat);
      mirror.position.set(mx, 2.55, 3.92);
      const wideMirror = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 0.16), chassisMat);
      wideMirror.position.set(mx, 2.18, 3.92);
      tractorGroup.add(arm, mirror, wideMirror);
    });

    // 驾驶室后置镀铬竖排气管 + 铝合金油箱 + 轮眉挡泥板
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 2.35, 8), chromeMat);
    exhaust.position.set(0.96, 2.3, 1.38);
    tractorGroup.add(exhaust);

    [-0.92, 0.92].forEach((tx) => {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.45, 10), chromeMat);
      tank.rotation.x = Math.PI / 2;
      tank.position.set(tx, 0.72, 1.05);
      tractorGroup.add(tank);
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
    trailerGroup.add(boxMesh);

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

  function buildSmoothedRightLaneRoute(name, pts, laneOffset, cornerRadius) {
    const n = pts.length;
    // 1. 计算每条直道向右偏移后的射线交点作为新多边形角点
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

    // 2. 用二次贝塞尔圆弧倒角替换每个 90° 转角
    const polyPts = [];
    const arcSubdiv = 10;
    for (let i = 0; i < n; i++) {
      const pPrev = offsetCorners[(i - 1 + n) % n];
      const pCurr = offsetCorners[i];
      const pNext = offsetCorners[(i + 1) % n];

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

    // 3. 构建累计弧长线段表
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
   * 子步进防穿模车流调度：岸桥协同预约停靠 + 同向跟车间距控制 + 交叉/转弯扫尾防碰撞礼让 + 死锁消解
   */
  function stepTruckTraffic(trucks, stepDt, CONFIG, stsList) {
    const pierZ = CONFIG.PIER.TRUCK_LANE_Z;
    const pierLaneZ = pierZ + 2.55; // -47.45

    for (let i = 0; i < trucks.length; i++) {
      const tr = trucks[i];
      if (tr.craneCooldown > 0) {
        tr.craneCooldown = Math.max(0, tr.craneCooldown - stepDt);
      }

      // 若已停稳在岸桥下等待/进行抓放箱，保持静止直到岸桥放行
      if (tr.parkedAtCrane) {
        if (!tr.assignedCrane || !tr.assignedCrane.state.active) {
          tr.releaseFromCrane();
        } else {
          tr.speed = 0;
          tr.yielding = false;
          continue;
        }
      }

      // 在码头前沿东行车道上预约前方待车岸桥
      const kp = tr.pts.kingpin;
      const onPierEastLane = Math.abs(kp.z - pierLaneZ) < 0.55 && tr.pts.tx > 0.92;
      if (!onPierEastLane && tr.assignedCrane && !tr.parkedAtCrane) {
        // 驶离码头时取消未完成预约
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
          const stopX = crane.state.x + 4.45; // 半挂车箱体居中于岸桥中心线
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

      let targetSpeed = tr.maxSpeed;
      let yielding = false;

      // 若已预约岸桥，逼近目标停车点时平滑减速停稳
      if (tr.assignedCrane && tr.targetStopX !== null) {
        const dxToStop = tr.targetStopX - kp.x;
        if (dxToStop <= 0.35 && dxToStop >= -1.2) {
          tr.dist = (tr.dist + dxToStop) % tr.route.totalLength;
          applyArticulatedPose(tr, CONFIG.DECK_Y);
          tr.speed = 0;
          tr.parkedAtCrane = true;
          tr.yielding = false;
          continue;
        } else if (dxToStop < 18.0 && dxToStop > 0) {
          const approachCap = Math.max(1.8, tr.maxSpeed * (dxToStop / 18.0));
          if (approachCap < targetSpeed) targetSpeed = approachCap;
        } else if (dxToStop < -1.2) {
          if (tr.assignedCrane.state.assignedTruck === tr) {
            tr.assignedCrane.state.assignedTruck = null;
          }
          tr.assignedCrane = null;
          tr.targetStopX = null;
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
            if (fwd > -0.8 && fwd < 23.0 && lat < 3.4) {
              if (fwd < minSameLaneFwd) minSameLaneFwd = fwd;
            }
          } else if (headingDot < -0.72) {
            // 对向直行及大角度错位双车道（中心距 5.1m）：仅真实入侵本车道才制动
            if (fwd > -0.8 && fwd < 16.0 && lat < 3.1) {
              if (fwd < minCrossFwd) minCrossFwd = fwd;
            }
          } else {
            if (fwd > -1.2 && fwd < 19.5 && lat < 4.5) {
              if (fwd < minCrossFwd) minCrossFwd = fwd;
            }
          }
        }

        if (minSameLaneFwd < 23.0) {
          if (minSameLaneFwd <= 6.4) {
            targetSpeed = 0;
            yielding = true;
          } else {
            const ratio = (minSameLaneFwd - 6.4) / (23.0 - 6.4);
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

      tr.yielding = yielding;
      if (targetSpeed === 0) {
        tr.speed = Math.max(0, tr.speed - 22.0 * stepDt);
      } else if (tr.speed > targetSpeed) {
        tr.speed = Math.max(targetSpeed, tr.speed - 16.0 * stepDt);
      } else {
        tr.speed = Math.min(targetSpeed, tr.speed + 6.5 * stepDt);
      }
    }

    for (let i = 0; i < trucks.length; i++) {
      const tr = trucks[i];
      if (tr.parkedAtCrane) continue;
      if (tr.speed > 0.001) {
        const moveDist = tr.speed * stepDt;
        tr.dist = (tr.dist + moveDist) % tr.route.totalLength;
        tr.wheelAngle += moveDist / 0.5;
        applyArticulatedPose(tr, CONFIG.DECK_Y);

        // 返回堆场南侧通道时更新提/落箱状态，为码头提供源源不断的空车与重车流
        const kp = tr.pts.kingpin;
        if (kp.z > 90 && tr.pts.tx < -0.8 && tr.visitedPier) {
          tr.visitedPier = false;
          tr.yardCycles++;
          const nextLoaded = (tr.index + tr.yardCycles) % 2 === 0;
          const nextLiv = (tr.index + tr.yardCycles * 3) % tr.containerMaterials.length;
          tr.setLoaded(nextLoaded, nextLiv);
        }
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

  function createSculptedContainerShip(spec, mats) {
    const THREE = window.THREE;
    const { length, beam, hullColor, bootColor } = spec;
    const g = new THREE.Group();

    const hullMat = new THREE.MeshStandardMaterial({
      color: hullColor,
      normalMap: mats.hullPBR.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: mats.hullPBR.roughnessMap,
      roughness: 0.5,
      metalness: 0.36,
    });
    const bootMat = new THREE.MeshStandardMaterial({ color: bootColor, roughness: 0.6 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.4 });

    const bootGeo = createHullExtrude(length * 0.98, beam * 0.98, 1.35, 0.2);
    const bootMesh = new THREE.Mesh(bootGeo, bootMat);
    bootMesh.position.y = -0.35;
    g.add(bootMesh);

    const stripeGeo = createHullExtrude(length * 0.99, beam * 0.99, 0.28, 0.1);
    const stripeMesh = new THREE.Mesh(stripeGeo, stripeMat);
    stripeMesh.position.y = 1.05;
    g.add(stripeMesh);

    const hullGeo = createHullExtrude(length, beam, 3.1, 0.32);
    const hullMesh = new THREE.Mesh(hullGeo, hullMat);
    hullMesh.position.y = 1.35;
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    g.add(hullMesh);

    const deckGeo = createHullExtrude(length * 0.94, beam * 0.9, 0.25, 0.08);
    const deckMesh = new THREE.Mesh(deckGeo, mats.deckMat);
    deckMesh.position.y = 4.45;
    g.add(deckMesh);

    const bowDeckGeo = createHullExtrude(length * 0.22, beam * 0.72, 1.35, 0.15);
    const bowDeck = new THREE.Mesh(bowDeckGeo, hullMat);
    bowDeck.position.set(length * 0.34, 4.45, 0);
    g.add(bowDeck);

    const fwdMast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 5.2, 6), mats.superMat);
    fwdMast.position.set(length * 0.42, 8.2, 0);
    g.add(fwdMast);

    const sternX = -length * 0.33;
    const tier1 = new THREE.Mesh(new THREE.BoxGeometry(11.2, 4.6, beam * 0.84), mats.superMat);
    tier1.position.set(sternX, 6.8, 0);
    tier1.castShadow = true;
    g.add(tier1);

    const tier2 = new THREE.Mesh(new THREE.BoxGeometry(9.2, 3.6, beam * 0.78), mats.superMat);
    tier2.position.set(sternX + 0.4, 10.9, 0);
    tier2.castShadow = true;
    g.add(tier2);

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.8, beam + 1.8), mats.superMat);
    bridge.position.set(sternX + 0.9, 14.1, 0);
    bridge.castShadow = true;
    g.add(bridge);

    const win = new THREE.Mesh(new THREE.BoxGeometry(7.0, 1.15, beam + 1.5), mats.winMat);
    win.position.set(sternX + 0.95, 14.3, 0);
    g.add(win);

    [-beam * 0.48, beam * 0.48].forEach((bz) => {
      const boat = new THREE.Mesh(new THREE.CapsuleGeometry(0.65, 2.6, 4, 8), mats.lifeboatMat);
      boat.rotation.z = Math.PI / 2;
      boat.position.set(sternX - 1.5, 9.8, bz);
      g.add(boat);
    });

    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.35, 4.5, 10), bootMat);
    funnel.position.set(sternX - 4.2, 14.8, 0);
    g.add(funnel);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.28, 6.2, 6), mats.superMat);
    mast.position.set(sternX + 0.8, 18.2, 0);
    g.add(mast);

    const radar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 0.36), mats.superMat);
    radar.position.set(sternX + 0.8, 21.1, 0);
    g.add(radar);

    const portLight = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 6), mats.navRedMat);
    portLight.position.set(sternX + 1.0, 14.8, -(beam * 0.5 + 0.9));
    const stbdLight = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 6), mats.navGreenMat);
    stbdLight.position.set(sternX + 1.0, 14.8, beam * 0.5 + 0.9);
    g.add(portLight, stbdLight);

    const boxGeo = new THREE.BoxGeometry(11.6, 2.55, 2.42);
    const cols = 4;
    const bays = Math.floor((length * 0.54) / 12.6);
    const startBayX = -length * 0.14;

    for (let b = 0; b < bays; b++) {
      for (let c = 0; c < cols; c++) {
        const tiers = 1 + ((b + c) % 3);
        for (let t = 0; t < tiers; t++) {
          const mat = mats.containerMaterials[(b * 5 + c * 3 + t) % mats.containerMaterials.length];
          const box = new THREE.Mesh(boxGeo, mat);
          box.position.set(startBayX + b * 12.6, 5.85 + t * 2.58, (c - (cols - 1) * 0.5) * 2.68);
          box.castShadow = true;
          box.receiveShadow = true;
          g.add(box);
        }
      }
    }

    return { group: g, radar };
  }

  function createRiverFeederMesh(length, beam, hullColor, containerMaterials, superMat, winMat) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.52, metalness: 0.2 });

    const hull = new THREE.Mesh(createHullExtrude(length, beam, 2.4, 0.22), hullMat);
    hull.position.y = 0.2;
    hull.castShadow = true;
    g.add(hull);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(6.5, 5.0, beam * 0.78), superMat);
    cabin.position.set(-length * 0.34, 4.9, 0);
    g.add(cabin);

    const win = new THREE.Mesh(new THREE.BoxGeometry(6.6, 1.1, beam * 0.72), winMat);
    win.position.set(-length * 0.34, 6.2, 0);
    g.add(win);

    const boxGeo = new THREE.BoxGeometry(8.8, 2.35, 2.35);
    for (let i = 0; i < 6; i++) {
      const bx = -length * 0.08 + (i % 3) * 9.5;
      const bz = (Math.floor(i / 3) - 0.5) * 2.75;
      const box = new THREE.Mesh(boxGeo, containerMaterials[i % containerMaterials.length]);
      box.position.set(bx, 3.85, bz);
      g.add(box);
    }

    return g;
  }

  function createSculptedBargeMesh({ length, beam, hullColor, isCargoFull, superMat, winMat }) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.62, metalness: 0.18 });
    const coamingMat = new THREE.MeshStandardMaterial({ color: 0x6f7780, roughness: 0.75 });
    const holdMat = new THREE.MeshStandardMaterial({ color: isCargoFull ? 0x2c3035 : 0x6c6152, roughness: 0.94 });

    const hull = new THREE.Mesh(createHullExtrude(length, beam, 2.1, 0.2), hullMat);
    hull.position.y = 0.15;
    hull.castShadow = true;
    g.add(hull);

    const coaming = new THREE.Mesh(new THREE.BoxGeometry(length * 0.64, 0.85, beam * 0.78), coamingMat);
    coaming.position.set(length * 0.04, 2.55, 0);
    g.add(coaming);

    const cargoGeo = new THREE.CylinderGeometry(beam * 0.33, beam * 0.36, length * 0.6, 10, 1, false, 0, Math.PI);
    cargoGeo.rotateZ(Math.PI / 2);
    const cargo = new THREE.Mesh(cargoGeo, holdMat);
    cargo.scale.set(1, 0.52, 1);
    cargo.position.set(length * 0.04, 2.5, 0);
    g.add(cargo);

    const house = new THREE.Mesh(new THREE.BoxGeometry(5.6, 4.2, beam * 0.74), superMat);
    house.position.set(-length * 0.35, 4.2, 0);
    g.add(house);

    const win = new THREE.Mesh(new THREE.BoxGeometry(5.7, 0.9, beam * 0.68), winMat);
    win.position.set(-length * 0.35, 5.25, 0);
    g.add(win);

    return g;
  }

  function createWakeMesh(shipLen, beam, wakeMat) {
    const THREE = window.THREE;
    const geo = new THREE.PlaneGeometry(shipLen * 1.15, beam * 2.4);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, wakeMat);
    mesh.position.set(-shipLen * 0.92, 0.09, 0);
    return mesh;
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
