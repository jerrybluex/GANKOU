/**
 * 电子哨兵 · 宇树四足巡检机器狗（工业高精度程序化建模）+ 狗背便携基准采样盒
 * 外观对标参考图：流线八角银灰机身、UNITREE 侧板铭牌、前脸深度双目/主摄、
 * 顶置四立柱圆柱防撞笼、外露齿环髋关节电机、三段式反屈弧形机械腿与双尾天线。
 * 严守规则：禁止在模块顶层直接访问 window.THREE；不修改任何既有建模文件。
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  const MODE_LABEL = {
    idle: '待命区就绪',
    enroute: '赴场核查中',
    sampling: '定点采样中',
    done: '采样完成',
    returning: '返回待命区',
  };

  function createUnitreeSideTexture(THREE) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    // 拉丝银灰渐变底
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#eef2f7');
    grad.addColorStop(0.45, '#d5dce5');
    grad.addColorStop(1, '#aeb7c4');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 128);

    // 顶部暗灰镶边与 UNITREE 标识
    ctx.fillStyle = '#535c68';
    ctx.fillRect(18, 12, 476, 26);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 22px "Segoe UI", Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('U N I T R E E', 175, 26);

    // 中部电池锁扣横槽视觉刻线
    ctx.fillStyle = '#8b95a5';
    ctx.fillRect(110, 66, 292, 22);
    ctx.fillStyle = '#687382';
    ctx.fillRect(122, 72, 268, 10);

    // 细微边框线
    ctx.strokeStyle = '#6e7785';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 8, 492, 112);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function createRover({ scene, camera, registry, markersLayer, getPointPos, onSelectRover }) {
    const THREE = window.THREE;
    const CONFIG = window.PortTwin.CONFIG || { DECK_Y: 6.2 };
    if (!THREE || !scene) {
      return {
        dispatchTo() {},
        setSampling() {},
        returnHome() {},
        setLabelVisible() {},
        getPickInfo: () => null,
        update() {},
        getState: () => ({ mode: 'idle' }),
      };
    }

    const deckY = Number(CONFIG.DECK_Y || 0);
    // 放置在变电所西侧前排开阔地面（“3 变电所”视角前排直接可见）
    const homePos = new THREE.Vector3(-19, deckY, 206);

    const group = new THREE.Group();
    group.name = 'UnitreePatrolRover';
    group.position.copy(homePos);

    const roverReg = { x: homePos.x, z: homePos.z, vx: 0, vz: 0, radius: 1.5, mode: 'idle' };
    if (registry) registry.rover = roverReg;

    // 港区静态障碍物包络表（集装箱区、场桥轨道、建筑、闸岛、雾炮车），用于局部避障与绕行校验
    const STATIC_OBSTACLES = [];
    function addStaticAABB(minX, maxX, minZ, maxZ) {
      STATIC_OBSTACLES.push({ minX, maxX, minZ, maxZ });
    }
    const _boxW = 2.44;
    const _gapX = 2.74;
    const _gapZ = 12.8;
    const _boxLen = 12.2;
    (CONFIG.YARD_BLOCKS || []).forEach((b) => {
      const halfW = ((b.cols - 1) * _gapX + _boxW) * 0.5;
      const halfD = ((b.rows - 1) * _gapZ + _boxLen) * 0.5;
      addStaticAABB(b.x - halfW, b.x + halfW, b.z - halfD, b.z + halfD);
    });
    (CONFIG.TRANSFER_STATIONS || []).forEach((st) => {
      addStaticAABB(
        Math.min(...st.colsX) - _boxW * 0.5,
        Math.max(...st.colsX) + _boxW * 0.5,
        Math.min(...st.rowsZ) - 6.0,
        Math.max(...st.rowsZ) + 6.0
      );
    });
    addStaticAABB(-47, -21, 119, 173);       // CFS_WH1
    addStaticAABB(-47, -21, 182, 210);       // CFS_WH2
    addStaticAABB(-210, -182, 190, 206);     // HQ
    addStaticAABB(-14.7, 13.1, 192.3, 209.7); // SUBSTATION
    addStaticAABB(18.1, 22.9, 202.2, 205.8); // GATE_BOOTH
    [-18, -9, 0, 9, 18].forEach((gx) => {
      addStaticAABB(45 + gx - 0.8, 45 + gx + 0.8, 194.5, 209.5); // GATE_ISLAND
    });
    addStaticAABB(267, 301, 178, 198);       // PUMPHOUSE
    addStaticAABB(263, 305, 107, 161);       // EAST_SHED
    addStaticAABB(249.3, 316.5, 82, 91.5);   // CORRIDOR_BODY
    addStaticAABB(-148.8, -146.2, 62.4, 66.6); // MIST_CANNON

    function isStaticBlocked(x, z, margin = 0.9) {
      if (x < -212 || x > 324 || z < 14 || z > 214) return true;
      for (let i = 0; i < STATIC_OBSTACLES.length; i++) {
        const ob = STATIC_OBSTACLES[i];
        if (x > ob.minX - margin && x < ob.maxX + margin && z > ob.minZ - margin && z < ob.maxZ + margin) {
          return true;
        }
      }
      return false;
    }

    // 线段与静态障碍包络（按 margin 外扩）的精确相交判定：离散采样会漏掉贴身处擦过包络角的极短截段
    function isSegmentStaticBlocked(ax, az, bx, bz, margin) {
      if (bx < -212 || bx > 324 || bz < 14 || bz > 214) return true;
      const dx = bx - ax;
      const dz = bz - az;
      for (let i = 0; i < STATIC_OBSTACLES.length; i++) {
        const ob = STATIC_OBSTACLES[i];
        let t0 = 0;
        let t1 = 1;
        if (Math.abs(dx) < 1e-9) {
          if (ax <= ob.minX - margin || ax >= ob.maxX + margin) continue;
        } else {
          let ta = (ob.minX - margin - ax) / dx;
          let tb = (ob.maxX + margin - ax) / dx;
          if (ta > tb) { const s = ta; ta = tb; tb = s; }
          if (ta > t0) t0 = ta;
          if (tb < t1) t1 = tb;
          if (t0 >= t1) continue;
        }
        if (Math.abs(dz) < 1e-9) {
          if (az <= ob.minZ - margin || az >= ob.maxZ + margin) continue;
        } else {
          let ta = (ob.minZ - margin - az) / dz;
          let tb = (ob.maxZ + margin - az) / dz;
          if (ta > tb) { const s = ta; ta = tb; tb = s; }
          if (ta > t0) t0 = ta;
          if (tb < t1) t1 = tb;
          if (t0 >= t1) continue;
        }
        return true;
      }
      return false;
    }

    // 机动车沥青车道与卡口广场范围：机器狗仅允许在斑马线处直角横穿，禁止顺车道行走或避让时误入
    const CAR_ROAD_RECTS = [
      { minX: -160.9, maxX: -149.1, minZ: -38, maxZ: 212 },
      { minX: -60.9, maxX: -49.1, minZ: -38, maxZ: 212 },
      { minX: 39.1, maxX: 50.9, minZ: -38, maxZ: 212 },
      { minX: 149.1, maxX: 160.9, minZ: -38, maxZ: 212 },
      { minX: -211, maxX: 207, minZ: 13.1, maxZ: 24.9 },
      { minX: -211, maxX: 207, minZ: 92.1, maxZ: 103.9 },
      { minX: -211, maxX: 207, minZ: 176.1, maxZ: 187.9 },
      { minX: 22, maxX: 68, minZ: 188, maxZ: 242 },
    ];

    function isOnCarRoad(x, z, pad = 0.25) {
      for (let i = 0; i < CAR_ROAD_RECTS.length; i++) {
        const r = CAR_ROAD_RECTS[i];
        if (x > r.minX - pad && x < r.maxX + pad && z > r.minZ - pad && z < r.maxZ + pad) return true;
      }
      return false;
    }

    function isSegmentCrossingRoad(ax, az, bx, bz) {
      for (let i = 0; i <= 4; i++) {
        const s = i / 4;
        if (isOnCarRoad(ax + (bx - ax) * s, az + (bz - az) * s, 0)) return true;
      }
      return false;
    }

    function isSegmentStaticClear(ax, az, bx, bz, margin = 0.9) {
      const steps = 6;
      for (let i = 0; i <= steps; i++) {
        const s = i / steps;
        if (isStaticBlocked(ax + (bx - ax) * s, az + (bz - az) * s, margin)) return false;
      }
      return true;
    }

    // 1. 待命区停靠标线地贴
    const padRing = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.3, 36),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78, side: THREE.DoubleSide })
    );
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.set(homePos.x, deckY + 0.06, homePos.z);
    scene.add(padRing);

    const padInner = new THREE.Mesh(
      new THREE.CircleGeometry(2.4, 32),
      new THREE.MeshBasicMaterial({ color: 0x0284c7, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
    );
    padInner.rotation.x = -Math.PI / 2;
    padInner.position.set(homePos.x, deckY + 0.05, homePos.z);
    scene.add(padInner);

    // 2. PBR 工业涂装材质库
    const silverMat = new THREE.MeshStandardMaterial({ color: 0xd8dfe8, metalness: 0.62, roughness: 0.28 });
    const titaniumMat = new THREE.MeshStandardMaterial({ color: 0x6b7482, metalness: 0.52, roughness: 0.42 });
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x1e242e, metalness: 0.46, roughness: 0.45 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x090d14, metalness: 0.88, roughness: 0.08 });
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x15181f, metalness: 0.05, roughness: 0.9 });
    const sideTex = createUnitreeSideTexture(THREE);
    const sidePanelMat = new THREE.MeshStandardMaterial({ map: sideTex, metalness: 0.45, roughness: 0.34 });

    // 机器狗精细模型根节点（设计空间 1 unit = 1m，等比放大 2.65x 以匹配 420m 港区醒目展示）
    const MODEL_SCALE = 2.65;
    const modelRoot = new THREE.Group();
    modelRoot.scale.setScalar(MODEL_SCALE);
    group.add(modelRoot);

    // ---------------------------------------------------------
    // A. 流线八角倒角机身（Torso）
    // ---------------------------------------------------------
    const torsoShape = new THREE.Shape();
    torsoShape.moveTo(-0.46, -0.075);
    torsoShape.lineTo(0.45, -0.085);
    torsoShape.lineTo(0.51, -0.03);
    torsoShape.lineTo(0.49, 0.085);
    torsoShape.lineTo(0.42, 0.115);
    torsoShape.lineTo(-0.44, 0.105);
    torsoShape.lineTo(-0.51, 0.045);
    torsoShape.lineTo(-0.50, -0.04);
    torsoShape.closePath();

    const torsoGeo = new THREE.ExtrudeGeometry(torsoShape, {
      depth: 0.29,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.016,
      bevelSegments: 2,
    });
    torsoGeo.translate(0, 0, -0.145);
    torsoGeo.rotateY(-Math.PI / 2); // +X_shape -> +Z_forward

    const torsoMesh = new THREE.Mesh(torsoGeo, silverMat);
    torsoMesh.position.set(0, 0.70, 0);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    modelRoot.add(torsoMesh);

    // 机身腹底炭黑护板 + 散热凸耳
    const belly = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.78), darkMetalMat);
    belly.position.set(0, 0.59, 0);
    modelRoot.add(belly);

    [-0.25, 0.25].forEach((bz) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.035, 0.12), titaniumMat);
      fin.position.set(0, 0.585, bz);
      modelRoot.add(fin);
    });

    // 机身两侧 UNITREE 铭牌侧板 + 电池锁扣条
    [-0.165, 0.165].forEach((sx) => {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.145, 0.62), sidePanelMat);
      plate.position.set(sx, 0.705, 0);
      modelRoot.add(plate);

      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 0.30), silverMat);
      handle.position.set(sx > 0 ? sx + 0.008 : sx - 0.008, 0.695, 0);
      modelRoot.add(handle);
    });

    // 机身前后四具横向内嵌齿环电机鼓
    [-0.41, 0.41].forEach((mz) => {
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.38, 22), titaniumMat);
      drum.rotation.z = Math.PI / 2;
      drum.position.set(0, 0.68, mz);
      modelRoot.add(drum);

      // 黑色机械齿环装饰圈
      [-0.16, 0.16].forEach((rx) => {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.097, 0.097, 0.032, 20), darkMetalMat);
        ring.rotation.z = Math.PI / 2;
        ring.position.set(rx, 0.68, mz);
        modelRoot.add(ring);
      });
    });

    // 尾部双外张天线（参考图机身中后段上方两根斜天线）
    [-0.075, 0.075].forEach((ax) => {
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.01, 0.13, 8), darkMetalMat);
      ant.position.set(ax, 0.85, -0.34);
      ant.rotation.z = ax > 0 ? -0.32 : 0.32;
      ant.rotation.x = -0.25;
      modelRoot.add(ant);
    });

    // ---------------------------------------------------------
    // B. 流线前脸头罩 + 顶置四立柱圆柱防撞笼（最核心视觉识别点）
    // ---------------------------------------------------------
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.71, 0.52);
    modelRoot.add(headGroup);

    // 银色头罩本体
    const headShape = new THREE.Shape();
    headShape.moveTo(-0.07, -0.105);
    headShape.lineTo(0.055, -0.105);
    headShape.lineTo(0.115, -0.02);
    headShape.lineTo(0.105, 0.085);
    headShape.lineTo(0.035, 0.145);
    headShape.lineTo(-0.07, 0.145);
    headShape.closePath();

    const headGeo = new THREE.ExtrudeGeometry(headShape, {
      depth: 0.175,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.014,
      bevelSegments: 2,
    });
    headGeo.translate(0, 0, -0.0875);
    headGeo.rotateY(-Math.PI / 2);

    const headMesh = new THREE.Mesh(headGeo, silverMat);
    headMesh.castShadow = true;
    headGroup.add(headMesh);

    // 前额深黑传感器凹槽
    const browSlot = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.032, 0.03), darkMetalMat);
    browSlot.position.set(0, 0.085, 0.092);
    browSlot.rotation.x = -0.35;
    headGroup.add(browSlot);

    // 下颚银圈主摄像头 + 高光黑曜石镜头
    const camBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.028, 20), silverMat);
    camBezel.rotation.x = Math.PI / 2;
    camBezel.position.set(0, -0.015, 0.112);
    headGroup.add(camBezel);

    const camLens = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.032, 18), glassMat);
    camLens.rotation.x = Math.PI / 2;
    camLens.position.set(0, -0.015, 0.116);
    headGroup.add(camLens);

    // 标志性顶置圆柱传感器 + 四立柱防撞笼
    const lidarBaseY = 0.145;
    const lidarZ = -0.01;

    // 底部银色法兰盘
    const lowerFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.024, 24), silverMat);
    lowerFlange.position.set(0, lidarBaseY + 0.012, lidarZ);
    headGroup.add(lowerFlange);

    // 中部高光黑曜石激光雷达鼓
    const lidarDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.145, 24), glassMat);
    lidarDrum.position.set(0, lidarBaseY + 0.095, lidarZ);
    headGroup.add(lidarDrum);

    // 雷达鼓上下细银环
    [0.032, 0.158].forEach((ry) => {
      const trim = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.014, 24), silverMat);
      trim.position.set(0, lidarBaseY + ry, lidarZ);
      headGroup.add(trim);
    });

    // 顶部宽檐银色防撞顶盖
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.105, 0.026, 26), silverMat);
    topCap.position.set(0, lidarBaseY + 0.18, lidarZ);
    topCap.castShadow = true;
    headGroup.add(topCap);

    // 四根均匀环绕的炭黑防撞立柱
    for (let i = 0; i < 4; i++) {
      const ang = (Math.PI / 4) + (i * Math.PI) / 2;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.165, 10), darkMetalMat);
      post.position.set(Math.cos(ang) * 0.088, lidarBaseY + 0.095, lidarZ + Math.sin(ang) * 0.088);
      headGroup.add(post);
    }

    // ---------------------------------------------------------
    // C. 四条三段式反屈机械腿（大腿后倾 + 优雅弧形小腿前弓 + 橡胶圆球脚）
    // ---------------------------------------------------------
    // 预先构建反屈弧形小腿 ExtrudeGeometry
    const shinShape = new THREE.Shape();
    shinShape.moveTo(-0.026, 0.02);
    shinShape.lineTo(0.026, 0.02);
    shinShape.quadraticCurveTo(0.045, -0.10, 0.016, -0.22);
    shinShape.quadraticCurveTo(-0.008, -0.29, 0.024, -0.348);
    shinShape.lineTo(-0.024, -0.348);
    shinShape.quadraticCurveTo(-0.042, -0.28, -0.016, -0.19);
    shinShape.quadraticCurveTo(0.006, -0.09, -0.026, 0.02);
    shinShape.closePath();

    const shinGeo = new THREE.ExtrudeGeometry(shinShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.005,
      bevelSegments: 2,
    });
    shinGeo.translate(0, 0, -0.02);
    shinGeo.rotateY(-Math.PI / 2);

    const THIGH_BASE_RX = 0.52;  // 大腿向后下方倾斜 (~30°)
    const SHIN_BASE_RX = -0.97;  // 小腿相对大腿前折，使小腿整体向前下方优雅伸展
    const legJoints = [];

    const legSpecs = [
      { name: 'FL', side: -1, z: 0.41, phase: 0 },
      { name: 'FR', side: 1, z: 0.41, phase: Math.PI },
      { name: 'RL', side: -1, z: -0.41, phase: Math.PI },
      { name: 'RR', side: 1, z: -0.41, phase: 0 },
    ];

    legSpecs.forEach((spec) => {
      const hipX = spec.side * 0.215;
      const thighPivot = new THREE.Group();
      thighPivot.position.set(hipX, 0.68, spec.z);
      thighPivot.rotation.x = THIGH_BASE_RX;
      modelRoot.add(thighPivot);

      // 外侧大号圆盘关节盖 + 3道竖向黑色散热槽
      const hipCap = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.108, 0.072, 22), titaniumMat);
      hipCap.rotation.z = Math.PI / 2;
      hipCap.position.set(spec.side * 0.02, 0, 0);
      hipCap.castShadow = true;
      thighPivot.add(hipCap);

      [-0.036, 0, 0.036].forEach((vz) => {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.09, 0.014), darkMetalMat);
        vent.position.set(spec.side * 0.056, 0, vz);
        thighPivot.add(vent);
      });

      // 大腿臂（从髋部锥形收束至膝盖）
      const thighArm = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.044, 0.36, 14), titaniumMat);
      thighArm.position.set(spec.side * 0.015, -0.175, 0);
      thighArm.castShadow = true;
      thighPivot.add(thighArm);

      // 膝关节碳黑铰链鼓
      const kneePivot = new THREE.Group();
      kneePivot.position.set(spec.side * 0.015, -0.35, 0);
      kneePivot.rotation.x = SHIN_BASE_RX;
      thighPivot.add(kneePivot);

      const kneeJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.072, 16), darkMetalMat);
      kneeJoint.rotation.z = Math.PI / 2;
      kneePivot.add(kneeJoint);

      // 弧形银色小腿主架
      const shinMesh = new THREE.Mesh(shinGeo, silverMat);
      shinMesh.castShadow = true;
      kneePivot.add(shinMesh);

      // 小腿内侧细黑色连杆
      const innerStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.28, 8), darkMetalMat);
      innerStrut.position.set(-spec.side * 0.022, -0.15, -0.015);
      kneePivot.add(innerStrut);

      // 参考图小腿下段 4 个减重圆点凹饰
      for (let d = 0; d < 4; d++) {
        const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 8), darkMetalMat);
        dot.rotation.z = Math.PI / 2;
        dot.position.set(0, -0.215 - d * 0.026, -0.005);
        kneePivot.add(dot);
      }

      // 脚踝银色收口环 + 橡胶圆球脚垫
      const ankleCup = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 0.04, 16), silverMat);
      ankleCup.position.set(0, -0.338, 0);
      kneePivot.add(ankleCup);

      const footPad = new THREE.Mesh(new THREE.SphereGeometry(0.056, 16, 12), rubberMat);
      footPad.scale.set(1.0, 0.85, 1.05);
      footPad.position.set(0, -0.365, 0);
      footPad.castShadow = true;
      kneePivot.add(footPad);

      legJoints.push({ thighPivot, kneePivot, phase: spec.phase });
    });

    // ---------------------------------------------------------
    // D. 狗背自研便携基准采样盒（嵌于中后背平台，高辨识度发光指示）
    // ---------------------------------------------------------
    const refBoxMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.95,
      roughness: 0.2,
      metalness: 0.18,
      transparent: true,
      opacity: 0.92,
    });
    const refBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.125, 0.32), refBoxMat);
    refBox.position.set(0, 0.875, -0.12);
    refBox.castShadow = true;
    modelRoot.add(refBox);

    // 盒侧小镜头与散热格（象征 MLX90614 + PMS5003）
    const irEye = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.03, 14), glassMat);
    irEye.rotation.x = Math.PI / 2;
    irEye.position.set(0, 0.88, 0.045);
    modelRoot.add(irEye);

    const ledRingMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const ledRing = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.016, 10, 24), ledRingMat);
    ledRing.rotation.x = Math.PI / 2;
    ledRing.position.set(0, 0.945, -0.12);
    modelRoot.add(ledRing);

    // 柔和半透明高空定位光柱（大屏全景找狗利器）
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beaconBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.48, 10.5, 14, 1, true), beaconMat);
    beaconBeam.position.set(0, 8.2, -0.32);
    group.add(beaconBeam);

    // 随动脚底脉冲雷达圈
    const footHaloMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.68, side: THREE.DoubleSide });
    const footHalo = new THREE.Mesh(new THREE.RingGeometry(1.65, 2.15, 32), footHaloMat);
    footHalo.rotation.x = -Math.PI / 2;
    footHalo.position.y = 0.08;
    group.add(footHalo);

    // 红外非接触测温扫描光锥
    const scanBeamMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const scanBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 1.15, 6.8, 18, 1, true), scanBeamMat);
    scanBeam.rotation.x = Math.PI / 2;
    scanBeam.position.set(0, 2.32, 4.9);
    scanBeam.visible = false;
    group.add(scanBeam);

    // 射线拾取包络球
    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(3.5, 10, 8),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitMesh.position.y = 1.8;
    group.add(hitMesh);

    scene.add(group);

    // ---------------------------------------------------------
    // E. 状态控制、空间标牌与步态运动学
    // ---------------------------------------------------------
    // 20 个测点安全非机动停靠位（全部落在非机动人行道/场坪边缘，绝不占行车道，贴近设备且零穿模）
    const POINT_STAND_MAP = {
      'YD-01.PM10': { pos: [-146.4, 55.2], node: 'W_T1_N' },
      'YD-02.PM10': { pos: [54.6, 55.8], node: 'E_T3_N' },
      'YD-03.NOISE': { pos: [-45.2, 108.0], node: 'M_A2_SE' },
      'YD-04.WIND': { pos: [-147.1, 134.8], node: 'W_T1_S' },
      'YD-05.VSPD': { pos: [53.8, 134.8], node: 'E_T3_S' },
      'SS-01.TEMP': { pos: [-16.2, 199], node: 'HOME' },
      'SS-02.HUM': { pos: [15.8, 199], node: 'SUB_E' },
      'SS-03.PD': { pos: [15.8, 203.5], node: 'SUB_E' },
      'SS-04.ELEC': { pos: [-2.5, 211.5], node: 'SUB_S' },
      'PH-01.PRESS': { pos: [274, 199.5], node: 'PUMP_S' },
      'PH-02.FLOW': { pos: [281, 199.5], node: 'PUMP_S' },
      'PH-03.LEVEL': { pos: [302.5, 188.5], node: 'PUMP_E_TANK' },
      'PH-04.VALVE': { pos: [286, 199.2], node: 'PUMP_S' },
      'CR-01.CO': { pos: [271.5, 92.5], node: 'CORR_M' },
      'CR-02.GAS': { pos: [285.5, 92.5], node: 'CORR_M' },
      'CR-03.DOOR': { pos: [258.0, 92.5], node: 'CORR_W' },
      'CR-04.LIGHT': { pos: [294.5, 92.5], node: 'CORR_E' },
      'GT-01.WEIGHT': { pos: [20.5, 195.5], node: 'GATE_W_PAD' },
      'GT-02.BARRIER': { pos: [70.0, 201.0], node: 'GATE_E_S' },
      'GT-03.LPR': { pos: [70.0, 194.5], node: 'GATE_E_N' },
    };

    // 港内无障碍非机动巡检路网（沿车行道外侧缘石与人行带布设，仅直角横穿马路，绝不顺车道占行）
    const ROAD_NODES = {
      HOME: [-19, 206],
      SUB_SW: [-17.5, 211.5],
      SUB_S: [-2.5, 211.5],
      SUB_SE: [16.0, 211.5],
      SUB_E: [16.0, 203.5],
      SUB_NE: [16.0, 195.5],
      S_SUBW: [-17.5, 174.4],
      GATE_W_PAD: [20.5, 195.5],
      S_T3: [53.8, 174.4],
      S_GATE_E: [70.0, 174.4],
      GATE_E_N: [70.0, 194.5],
      GATE_E_S: [70.0, 201.0],
      W_T1_N: [-164.5, 55.2],
      M_A1: [-164.5, 106.4],
      W_T1_S: [-164.5, 134.8],
      S_A1: [-164.5, 174.4],
      M_A2: [-63.5, 106.4],
      M_A2_SE: [-45.2, 106.4],
      S_A2: [-63.5, 174.4],
      E_T3_N: [53.8, 55.8],
      M_T3: [53.8, 106.4],
      E_T3_S: [53.8, 134.8],
      M_EAST: [242.0, 106.4],
      S_EAST: [242.0, 174.4],
      CORR_W: [258.0, 92.5],
      CORR_M: [276.0, 92.5],
      CORR_E: [294.5, 92.5],
      PUMP_W: [242.0, 199.5],
      PUMP_S: [274.0, 199.5],
      PUMP_E: [296.0, 199.5],
      PUMP_SE: [302.5, 199.5],
      PUMP_E_TANK: [302.5, 188.5],
    };
    const ROAD_EDGES = [
      ['HOME', 'S_SUBW'],
      ['HOME', 'SUB_SW'],
      ['SUB_SW', 'SUB_S'],
      ['S_A1', 'S_A2'],
      ['S_A2', 'S_SUBW'],
      ['SUB_S', 'SUB_SE'],
      ['SUB_SE', 'SUB_E'],
      ['SUB_E', 'SUB_NE'],
      ['SUB_NE', 'GATE_W_PAD'],
      ['S_SUBW', 'S_T3'],
      ['S_T3', 'S_GATE_E'],
      ['S_GATE_E', 'GATE_E_N'],
      ['GATE_E_N', 'GATE_E_S'],
      ['S_GATE_E', 'S_EAST'],
      ['M_A1', 'M_A2'],
      ['M_A2', 'M_A2_SE'],
      ['M_A2_SE', 'M_T3'],
      ['M_T3', 'M_EAST'],
      ['W_T1_N', 'M_A1'],
      ['M_A1', 'W_T1_S'],
      ['W_T1_S', 'S_A1'],
      ['M_A2', 'S_A2'],
      ['E_T3_N', 'M_T3'],
      ['M_T3', 'E_T3_S'],
      ['E_T3_S', 'S_T3'],
      ['M_EAST', 'S_EAST'],
      ['S_EAST', 'PUMP_W'],
      ['M_EAST', 'CORR_W'],
      ['CORR_W', 'CORR_M'],
      ['CORR_M', 'CORR_E'],
      ['PUMP_W', 'PUMP_S'],
      ['PUMP_S', 'PUMP_E'],
      ['PUMP_E', 'PUMP_SE'],
      ['PUMP_SE', 'PUMP_E_TANK'],
    ];

    const ADJ = {};
    Object.keys(ROAD_NODES).forEach((k) => { ADJ[k] = []; });
    ROAD_EDGES.forEach(([a, b]) => {
      const pa = ROAD_NODES[a];
      const pb = ROAD_NODES[b];
      if (!pa || !pb) return;
      const w = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
      ADJ[a].push({ to: b, w });
      ADJ[b].push({ to: a, w });
    });

    function shortestNodePath(startId, endId) {
      if (!ROAD_NODES[startId] || !ROAD_NODES[endId]) return [];
      if (startId === endId) return [startId];
      const dist = {};
      const prev = {};
      const visited = new Set();
      Object.keys(ROAD_NODES).forEach((k) => { dist[k] = Infinity; });
      dist[startId] = 0;

      while (visited.size < Object.keys(ROAD_NODES).length) {
        let u = null;
        let best = Infinity;
        for (const k of Object.keys(ROAD_NODES)) {
          if (!visited.has(k) && dist[k] < best) {
            best = dist[k];
            u = k;
          }
        }
        if (!u || u === endId) break;
        visited.add(u);
        for (const edge of ADJ[u]) {
          const alt = best + edge.w;
          if (alt < dist[edge.to]) {
            dist[edge.to] = alt;
            prev[edge.to] = u;
          }
        }
      }
      const seq = [];
      let cur = endId;
      while (cur) {
        seq.unshift(cur);
        if (cur === startId) break;
        cur = prev[cur];
      }
      return seq[0] === startId ? seq : [endId];
    }

    function pickStartNode(fromPos) {
      if ((mode === 'enroute' || mode === 'returning') && activeFromNode && activeToNode && ROAD_NODES[activeFromNode] && ROAD_NODES[activeToNode]) {
        const pA = ROAD_NODES[activeFromNode];
        const pB = ROAD_NODES[activeToNode];
        const dA = Math.hypot(fromPos.x - pA[0], fromPos.z - pA[1]);
        const dB = Math.hypot(fromPos.x - pB[0], fromPos.z - pB[1]);
        return dA <= dB ? activeFromNode : activeToNode;
      }
      if (currentNodeId && ROAD_NODES[currentNodeId]) {
        const pn = ROAD_NODES[currentNodeId];
        if (Math.hypot(fromPos.x - pn[0], fromPos.z - pn[1]) < 18.0) return currentNodeId;
      }
      let bestId = 'HOME';
      let bestD = Infinity;
      for (const [id, pt] of Object.entries(ROAD_NODES)) {
        const d = Math.hypot(fromPos.x - pt[0], fromPos.z - pt[1]);
        if (d < bestD) { bestD = d; bestId = id; }
      }
      return bestId;
    }

    function buildWaypointsTo(endNodeId, finalX, finalZ) {
      const startId = pickStartNode(group.position);
      const nodeSeq = shortestNodePath(startId, endNodeId);
      const pts = [];
      nodeSeq.forEach((nid) => {
        const c = ROAD_NODES[nid];
        pts.push({ vec: new THREE.Vector3(c[0], deckY, c[1]), node: nid });
      });
      pts.push({ vec: new THREE.Vector3(finalX, deckY, finalZ), node: endNodeId });

      // 剔除与当前位置或前一点距离 < 0.5m 的冗余路点
      const filtered = [];
      let prevVec = group.position;
      for (let i = 0; i < pts.length; i++) {
        if (Math.hypot(pts[i].vec.x - prevVec.x, pts[i].vec.z - prevVec.z) >= 0.5) {
          filtered.push(pts[i]);
          prevVec = pts[i].vec;
        }
      }
      if (filtered.length === 0) {
        filtered.push({ vec: new THREE.Vector3(finalX, deckY, finalZ), node: endNodeId });
      }
      return filtered;
    }

    let mode = 'idle'; // 'idle' | 'enroute' | 'sampling' | 'done' | 'returning'
    let targetPointId = 'SS-01.TEMP';
    let pendingSampleState = null; // 'sampling' | 'done' | null
    let lastMobileVal = null;
    let labelsVisible = true;
    let travelSpeed = 10.0;
    let currentSpeed = 0;
    let gaitPhase = 0;
    let currentNodeId = 'HOME';
    let activeFromNode = 'HOME';
    let activeToNode = 'HOME';
    let waypoints = [];
    let wpIndex = 0;
    let detourPoints = [];
    let blockedTimer = 0;
    let lastSteerSide = 1;
    // 绕行规划冷却 + 无进展看门狗：杜绝"规划→下一帧即丢弃→再规划"的原地活锁
    let detourCooldown = 0;
    let noProgressTimer = 0;
    let progX = 0;
    let progZ = 0;
    const targetStandPos = homePos.clone();
    const targetLookPos = new THREE.Vector3(-8.5, deckY + 2.2, 199);

    const pickInfo = {
      type: 'sentinel_rover',
      id: 'UNITREE-01',
      title: '宇树巡检机器狗 + 便携基准盒',
      subtitle: '第三方移动载具 · 自研 ESP32+MLX90614+PMS5003',
      focusPoint: [homePos.x, homePos.y + 1.9, homePos.z],
      cameraOffset: [-10, 6.5, 11.5],
      getFocusPoint() {
        return getFocusPoint();
      },
      getCameraOffset() {
        return getCameraOffset();
      },
      getTelemetry() {
        return [];
      },
      renderInspector(containerEl, isTick) {
        if (!containerEl) return;
        const sig = `rover|${mode}|${targetPointId}|${lastMobileVal}`;
        if (isTick && containerEl.dataset.sentinelSig === sig) return;
        containerEl.dataset.sentinelSig = sig;
        containerEl.innerHTML = `
          <div class="sentinel-insp-head">
            <span class="state-pill state-normal">${MODE_LABEL[mode] || mode}</span>
            <span class="insp-live-val">${lastMobileVal != null ? Number(lastMobileVal).toFixed(1) : '--'}</span>
          </div>
          <div class="sentinel-insp-meta">N+1 独立移动基准裁判（防同源共因失效）</div>
          <div class="evidence-box">
            <div class="evidence-title">移动基准载体与硬件状态</div>
            <div class="ev-row"><span>载具定位</span><code>宇树机器狗（第三方现成载具，无SLAM）</code></div>
            <div class="ev-row"><span>自研基准盒</span><code>ESP32 + MLX90614 红外 + PMS5003</code></div>
            <div class="ev-row"><span>当前任务点</span><code>${targetPointId}</code></div>
            <div class="ev-row"><span>最新基准读数</span><code>${lastMobileVal != null ? Number(lastMobileVal).toFixed(1) : '待采样'}</code></div>
          </div>
          <div class="sentinel-insp-note">平时停靠变电所西南待命区，接到派单后赴目标架前 30 cm 采样 15 秒实锤比对。</div>
        `;
      },
    };
    hitMesh.userData.pickable = pickInfo;
    if (registry && Array.isArray(registry.pickables)) {
      registry.pickables.push(hitMesh);
    }

    let badge = null;
    if (markersLayer) {
      badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'marker-badge rover-badge';
      badge.textContent = '宇树移动基准 · 待命';
      badge.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (typeof onSelectRover === 'function') onSelectRover(getPickInfo());
      });
      markersLayer.appendChild(badge);
    }

    function syncBadgeText() {
      if (!badge) return;
      const valStr = lastMobileVal != null && (mode === 'sampling' || mode === 'done') ? ` · ${Number(lastMobileVal).toFixed(1)}` : '';
      badge.textContent = `宇树移动基准 · ${MODE_LABEL[mode] || mode}${valStr}`;
      badge.classList.toggle('is-active', mode === 'enroute' || mode === 'sampling');
    }

    function setBoxColor(hex) {
      refBoxMat.color.setHex(hex);
      refBoxMat.emissive.setHex(hex);
      ledRingMat.color.setHex(hex);
      beaconMat.color.setHex(hex);
      footHaloMat.color.setHex(hex);
    }

    function calcRemainingPathLen() {
      if (wpIndex >= waypoints.length) return 0;
      let len = 0;
      let prev = group.position;
      for (let i = wpIndex; i < waypoints.length; i++) {
        len += Math.hypot(waypoints[i].vec.x - prev.x, waypoints[i].vec.z - prev.z);
        prev = waypoints[i].vec;
      }
      return len;
    }

    function startRouteTo(endNodeId, standX, standZ, nextMode) {
      const wps = buildWaypointsTo(endNodeId, standX, standZ);
      waypoints = wps;
      wpIndex = 0;
      detourPoints = [];
      blockedTimer = 0;
      detourCooldown = 0;
      noProgressTimer = 0;
      progX = group.position.x;
      progZ = group.position.z;
      activeFromNode = currentNodeId || pickStartNode(group.position);
      activeToNode = wps[0].node || endNodeId;
      currentNodeId = endNodeId;
      targetStandPos.set(standX, deckY, standZ);

      const totalLen = calcRemainingPathLen();
      travelSpeed = Math.min(13.5, Math.max(8.0, 8.0 + Math.max(0, totalLen - 30) * 0.02));
      if (mode !== 'enroute' && mode !== 'returning') {
        currentSpeed = 0;
      }
      mode = nextMode;
      scanBeam.visible = false;
    }

    function dispatchTo(pointId) {
      const nextPointId = pointId || 'SS-01.TEMP';
      // 幂等保护：重复收到同一目标的 enroute 帧不打断、不重规划折返
      if ((mode === 'enroute' || mode === 'sampling') && targetPointId === nextPointId) {
        return;
      }
      targetPointId = nextPointId;
      pendingSampleState = null;
      const standInfo = POINT_STAND_MAP[targetPointId];
      const pPos = typeof getPointPos === 'function' ? getPointPos(targetPointId) : null;
      if (standInfo && ROAD_NODES[standInfo.node]) {
        startRouteTo(standInfo.node, standInfo.pos[0], standInfo.pos[1], 'enroute');
        if (pPos) {
          targetLookPos.set(pPos[0], deckY + 2.2, pPos[2]);
        } else {
          targetLookPos.set(standInfo.pos[0], deckY + 2.2, standInfo.pos[1] - 4);
        }
      } else if (pPos) {
        const ptVec = new THREE.Vector3(pPos[0], deckY, pPos[2]);
        const dir = new THREE.Vector3().subVectors(homePos, ptVec);
        if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
        dir.normalize();
        const fallbackPos = ptVec.clone().addScaledVector(dir, 5.8);
        startRouteTo(pickStartNode(ptVec), fallbackPos.x, fallbackPos.z, 'enroute');
        targetLookPos.set(pPos[0], deckY + 2.2, pPos[2]);
      }
      setBoxColor(0x3b82f6);
      syncBadgeText();
    }

    function setSampling(active, val, pointId) {
      if (val != null) lastMobileVal = val;
      const desiredState = active ? 'sampling' : 'done';
      // 若尚未出动或目标已变，先按路网派往对应测点并排队采样态，绝不原地/半路开灯假采
      if (pointId && pointId !== targetPointId) {
        dispatchTo(pointId);
        pendingSampleState = desiredState;
        return;
      }
      if (mode === 'idle' || mode === 'returning') {
        dispatchTo(pointId || targetPointId);
        pendingSampleState = desiredState;
        return;
      }
      // 若仍在赶路途中，绝不中途刹停：排队等待抵达目标停靠位后再切采样
      if (mode === 'enroute') {
        pendingSampleState = desiredState;
        return;
      }
      pendingSampleState = null;
      if (active) {
        mode = 'sampling';
        scanBeam.visible = true;
        setBoxColor(0x06b6d4);
      } else {
        scanBeam.visible = false;
        mode = 'done';
        setBoxColor(0x22c55e);
      }
      syncBadgeText();
    }

    function returnHome() {
      pendingSampleState = null;
      startRouteTo('HOME', homePos.x, homePos.z, 'returning');
      targetLookPos.set(homePos.x + 8, deckY + 2.0, homePos.z - 6);
      setBoxColor(0x38bdf8);
      syncBadgeText();
    }

    function setLabelVisible(v) {
      labelsVisible = !!v;
      if (badge && !labelsVisible) badge.style.display = 'none';
    }

    function getFocusPoint() {
      pickInfo.focusPoint[0] = group.position.x;
      pickInfo.focusPoint[1] = group.position.y + 1.9;
      pickInfo.focusPoint[2] = group.position.z;
      return pickInfo.focusPoint;
    }

    function getPickInfo() {
      getFocusPoint();
      return pickInfo;
    }

    // —— 跟拍机位：保证相机到机器狗的视线不被建筑/箱区遮挡 ——
    // 距离取 24（大于 OrbitControls.minDistance 22），避免机位被控制器推回
    const CAM_DIST = 24;
    const CAM_ELEVS = [0.42, 0.8]; // 约 24° / 46° 俯角
    const CAM_AZ_STEPS = [0, 0.79, -0.79, 1.57, -1.57, 2.36, -2.36, 3.14];
    const CAM_BASE_AZ = Math.atan2(-10, 11.5); // 首次聚焦沿用原机位方位
    const CAM_CHECK_INTERVAL = 400; // ms，跟拍期间限频复检
    let occluders = null;
    let activeOffset = null;
    let lastOffsetCheck = -Infinity;
    const losRay = new THREE.Raycaster();
    losRay.layers.enable(1); // 车辆网格在 layer 1（水体反射跳过），遮挡检查仍需要看见它们
    const losFrom = new THREE.Vector3();
    const losTo = new THREE.Vector3();
    const losDir = new THREE.Vector3();

    function collectOccluders() {
      const list = [];
      scene.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        const mat = o.material;
        if (!mat || mat.visible === false || mat.transparent || mat.depthWrite === false) return;
        for (let p = o.parent; p; p = p.parent) {
          if (p === group) return;
        }
        list.push(o);
      });
      return list;
    }

    function isSightClear(from, to) {
      if (!occluders) occluders = collectOccluders();
      losDir.subVectors(to, from);
      const len = losDir.length();
      losDir.divideScalar(len);
      losRay.set(from, losDir);
      losRay.near = 0;
      losRay.far = len;
      return losRay.intersectObjects(occluders, false).length === 0;
    }

    function getCameraOffset() {
      const now = performance.now();
      losFrom.set(group.position.x, group.position.y + 1.9, group.position.z);
      if (activeOffset && now - lastOffsetCheck < CAM_CHECK_INTERVAL) return activeOffset;
      lastOffsetCheck = now;
      // 当前机位仍通视就沿用，避免跟拍途中来回摆动
      if (activeOffset) {
        losTo.set(losFrom.x + activeOffset[0], losFrom.y + activeOffset[1], losFrom.z + activeOffset[2]);
        if (isSightClear(losFrom, losTo)) return activeOffset;
      }
      // 被遮挡时从当前方位开始就近换位，先抬高俯角，再逐步绕开
      const startAz = activeOffset ? Math.atan2(activeOffset[0], activeOffset[2]) : CAM_BASE_AZ;
      for (let i = 0; i < CAM_AZ_STEPS.length; i++) {
        const az = startAz + CAM_AZ_STEPS[i];
        for (let e = 0; e < CAM_ELEVS.length; e++) {
          const flat = Math.cos(CAM_ELEVS[e]) * CAM_DIST;
          losTo.set(
            losFrom.x + Math.sin(az) * flat,
            losFrom.y + Math.sin(CAM_ELEVS[e]) * CAM_DIST,
            losFrom.z + Math.cos(az) * flat
          );
          if (isSightClear(losFrom, losTo)) {
            activeOffset = [losTo.x - losFrom.x, losTo.y - losFrom.y, losTo.z - losFrom.z];
            return activeOffset;
          }
        }
      }
      return activeOffset || pickInfo.cameraOffset;
    }

    function resetLegsToStand() {
      legJoints.forEach((j) => {
        j.thighPivot.rotation.x = THIGH_BASE_RX;
        j.kneePivot.rotation.x = SHIN_BASE_RX;
      });
      group.position.y = deckY;
      modelRoot.rotation.x = 0;
      currentSpeed = 0;
    }

    const projVec = new THREE.Vector3();
    const labelWorldPos = new THREE.Vector3();

    function distPointToSeg2D(px, pz, ax, az, bx, bz) {
      const vx = bx - ax;
      const vz = bz - az;
      const l2 = vx * vx + vz * vz;
      if (l2 < 1e-8) return Math.hypot(px - ax, pz - az);
      const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2));
      return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
    }

    function distToTruckHull(px, pz, tr, leadSec = 0) {
      if (!tr || !tr.pts) return Infinity;
      const pts = tr.pts;
      let sx = 0;
      let sz = 0;
      if (leadSec > 0 && tr.speed > 0.5) {
        sx = pts.tx * tr.speed * leadSec;
        sz = pts.tz * tr.speed * leadSec;
      }
      const d1 = distPointToSeg2D(px, pz, pts.front.x + sx, pts.front.z + sz, pts.kingpin.x + sx, pts.kingpin.z + sz);
      const d2 = distPointToSeg2D(px, pz, pts.kingpin.x + sx, pts.kingpin.z + sz, pts.rear.x + sx, pts.rear.z + sz);
      return d1 < d2 ? d1 : d2;
    }

    function minAllTruckDist(px, pz, leadSec = 0) {
      const trucks = registry && Array.isArray(registry.trucks) ? registry.trucks : null;
      if (!trucks || trucks.length === 0) return { dist: Infinity, truck: null };
      let bestD = Infinity;
      let bestTr = null;
      for (let i = 0; i < trucks.length; i++) {
        const d = distToTruckHull(px, pz, trucks[i], leadSec);
        if (d < bestD) {
          bestD = d;
          bestTr = trucks[i];
        }
      }
      return { dist: bestD, truck: bestTr };
    }

    function findBlockingTruck(dirX, dirZ) {
      const trucks = registry && Array.isArray(registry.trucks) ? registry.trucks : null;
      if (!trucks || trucks.length === 0) return null;
      const rightX = -dirZ;
      const rightZ = dirX;
      let bestTr = null;
      let bestScore = Infinity;
      for (let i = 0; i < trucks.length; i++) {
        const tr = trucks[i];
        if (!tr || !tr.pts) continue;
        const pts = tr.pts;
        const curD = distToTruckHull(group.position.x, group.position.z, tr, 0);
        const samples = [
          pts.front,
          pts.kingpin,
          { x: (pts.kingpin.x + pts.mid.x) * 0.5, z: (pts.kingpin.z + pts.mid.z) * 0.5 },
          pts.mid,
          { x: (pts.mid.x + pts.rear.x) * 0.5, z: (pts.mid.z + pts.rear.z) * 0.5 },
          pts.rear,
        ];
        let minFwd = Infinity;
        for (let k = 0; k < samples.length; k++) {
          const vx = samples[k].x - group.position.x;
          const vz = samples[k].z - group.position.z;
          const fwd = vx * dirX + vz * dirZ;
          const lat = Math.abs(vx * rightX + vz * rightZ);
          if (fwd >= -0.5 && fwd <= 10.5 && lat < 3.6 && fwd < minFwd) {
            minFwd = fwd;
          }
        }
        if (minFwd < Infinity || curD < 3.6) {
          const s = minFwd < Infinity ? minFwd : curD;
          if (s < bestScore) {
            bestScore = s;
            bestTr = tr;
          }
        }
      }
      return bestTr;
    }

    function planTruckDetour(blockingTr, goalX, goalZ) {
      if (!blockingTr || !blockingTr.pts) return false;
      const trucks = registry && Array.isArray(registry.trucks) ? registry.trucks : [];
      const bPts = blockingTr.pts;
      const dirX = bPts.tx;
      const dirZ = bPts.tz;
      let fX = bPts.front.x;
      let fZ = bPts.front.z;
      let rX = bPts.rear.x;
      let rZ = bPts.rear.z;

      // 合并同向排队静止/缓行车队，一次性绕过整列堵车
      let expanded = true;
      let guard = 0;
      while (expanded && guard < 4) {
        expanded = false;
        guard++;
        for (let i = 0; i < trucks.length; i++) {
          const o = trucks[i];
          if (!o || o === blockingTr || !o.pts || o.speed >= 2.0) continue;
          const dot = o.pts.tx * dirX + o.pts.tz * dirZ;
          if (dot <= 0.85) continue;
          if (Math.hypot(o.pts.front.x - rX, o.pts.front.z - rZ) < 9.5 &&
              Math.hypot(o.pts.rear.x - fX, o.pts.rear.z - fZ) > Math.hypot(rX - fX, rZ - fZ) + 1.0) {
            rX = o.pts.rear.x;
            rZ = o.pts.rear.z;
            expanded = true;
          }
          if (Math.hypot(o.pts.rear.x - fX, o.pts.rear.z - fZ) < 9.5 &&
              Math.hypot(o.pts.front.x - rX, o.pts.front.z - rZ) > Math.hypot(fX - rX, fZ - rZ) + 1.0) {
            fX = o.pts.front.x;
            fZ = o.pts.front.z;
            expanded = true;
          }
        }
      }

      const perpX = -dirZ;
      const perpZ = dirX;
      const midX = (fX + rX) * 0.5;
      const midZ = (fZ + rZ) * 0.5;
      const dogSide = ((group.position.x - midX) * perpX + (group.position.z - midZ) * perpZ) >= 0 ? 1 : -1;
      const goalSide = ((goalX - midX) * perpX + (goalZ - midZ) * perpZ) >= 0 ? 1 : -1;

      const candidates = [];
      // 方案 1：车尾绕行（优先推荐，安全不抢行）
      const rearMidX = rX - dirX * 4.4;
      const rearMidZ = rZ - dirZ * 4.4;
      candidates.push({
        pts: dogSide === goalSide
          ? [{ x: rearMidX + perpX * dogSide * 3.6, z: rearMidZ + perpZ * dogSide * 3.6 }]
          : [
              { x: rearMidX + perpX * dogSide * 3.6, z: rearMidZ + perpZ * dogSide * 3.6 },
              { x: rearMidX + perpX * goalSide * 3.6, z: rearMidZ + perpZ * goalSide * 3.6 },
            ],
        bonus: -3.0,
      });

      // 方案 2：车头绕行（仅允许对低速/静止卡车绕前，禁止从高速来车车前抢切）
      if (blockingTr.speed < 1.2) {
        const frontMidX = fX + dirX * 5.0;
        const frontMidZ = fZ + dirZ * 5.0;
        candidates.push({
          pts: dogSide === goalSide
            ? [{ x: frontMidX + perpX * dogSide * 3.6, z: frontMidZ + perpZ * dogSide * 3.6 }]
            : [
                { x: frontMidX + perpX * dogSide * 3.6, z: frontMidZ + perpZ * dogSide * 3.6 },
                { x: frontMidX + perpX * goalSide * 3.6, z: frontMidZ + perpZ * goalSide * 3.6 },
              ],
          bonus: 0,
        });
      }

      // 方案 3 & 4：左右侧平行让道绕行（适合沿行车线同向/对向挡道场景）
      [1, -1].forEach((side) => {
        const pRear = { x: rX - dirX * 2.5 + perpX * side * 4.4, z: rZ - dirZ * 2.5 + perpZ * side * 4.4 };
        const pFront = { x: fX + dirX * 3.0 + perpX * side * 4.4, z: fZ + dirZ * 3.0 + perpZ * side * 4.4 };
        const dRear = Math.hypot(group.position.x - pRear.x, group.position.z - pRear.z);
        const dFront = Math.hypot(group.position.x - pFront.x, group.position.z - pFront.z);
        candidates.push({
          pts: dRear <= dFront ? [pRear, pFront] : [pFront, pRear],
          bonus: 1.0,
        });
      });

      let bestCand = null;
      let bestCost = Infinity;

      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        const pts = cand.pts;
        let valid = true;
        let prevX = group.position.x;
        let prevZ = group.position.z;
        let cost = cand.bonus;

        for (let k = 0; k < pts.length; k++) {
          const p = pts[k];
          // 绕行点必须真正需要走一段：落在自身 2.4m 内的点会在下一帧被"已到达"判定丢弃，形成原地反复规划
          if (Math.hypot(p.x - group.position.x, p.z - group.position.z) < 2.4) {
            valid = false;
            break;
          }
          if (isStaticBlocked(p.x, p.z, 0.95) || minAllTruckDist(p.x, p.z, 0).dist < 2.8) {
            valid = false;
            break;
          }
          if (!isSegmentStaticClear(prevX, prevZ, p.x, p.z, 0.9)) {
            valid = false;
            break;
          }
          cost += Math.hypot(p.x - prevX, p.z - prevZ);
          if (isOnCarRoad(p.x, p.z, 0)) cost += 8.0;
          prevX = p.x;
          prevZ = p.z;
        }
        if (!valid) continue;
        if (!isSegmentStaticClear(prevX, prevZ, goalX, goalZ, 0.9)) continue;
        // 确保末段回到主路点时不再穿过该卡车/车队自身
        if (distPointToSeg2D((prevX + goalX) * 0.5, (prevZ + goalZ) * 0.5, fX, fZ, rX, rZ) < 2.2) continue;

        cost += Math.hypot(goalX - prevX, goalZ - prevZ);
        if (cost < bestCost) {
          bestCost = cost;
          bestCand = pts;
        }
      }

      if (!bestCand) return false;
      detourPoints = bestCand.map((p) => new THREE.Vector3(p.x, deckY, p.z));
      return true;
    }

    const STEER_ANGLES = [0, 0.38, -0.38, 0.78, -0.78, 1.18, -1.18, 1.57, -1.57, 2.0, -2.0];

    function computeAvoidanceMotion(targetX, targetZ, baseSpeed) {
      const dx = targetX - group.position.x;
      const dz = targetZ - group.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1e-4) {
        return { dirX: Math.sin(group.rotation.y), dirZ: Math.cos(group.rotation.y), speedCap: baseSpeed, blocked: false, straight: true };
      }
      const desX = dx / dist;
      const desZ = dz / dist;

      // 近场探针：与步进判定同一边际（0.85）且用精确线段相交，保证选中的方向在贴身 1.5m 内真的走得动，
      // 否则会挑到"1.8m 探针在包络外、贴身处却擦过障碍角"的方向，步进被拦后原地卡死。
      // 探针长度不得超过到目标的距离，否则贴近障碍物的停靠位/路点会被误判为"前方有阻挡"
      const nearLen = Math.min(1.5, dist);
      const nearStepClear = (ux, uz) =>
        !isSegmentStaticBlocked(group.position.x, group.position.z, group.position.x + ux * nearLen, group.position.z + uz * nearLen, 0.85);

      // 直行前向无静态阻挡且与卡车保持安全包络时直接全速通过
      let straightClear = nearStepClear(desX, desZ) &&
        isSegmentStaticClear(group.position.x, group.position.z, group.position.x + desX * Math.min(4.5, dist), group.position.z + desZ * Math.min(4.5, dist), 0.9);
      if (straightClear) {
        const probes = [1.5, 3.5, 6.0];
        for (let k = 0; k < probes.length; k++) {
          const dStep = Math.min(probes[k], dist);
          const px = group.position.x + desX * dStep;
          const pz = group.position.z + desZ * dStep;
          if (minAllTruckDist(px, pz, 0).dist < 3.2 ||
              minAllTruckDist(px, pz, 0.35).dist < 3.1 ||
              minAllTruckDist(px, pz, 0.7).dist < 3.0) {
            straightClear = false;
            break;
          }
        }
      }
      if (straightClear) {
        return { dirX: desX, dirZ: desZ, speedCap: baseSpeed, blocked: false, straight: true };
      }

      // 11 方向射线局部动态转向避障（不在斑马线横穿段时，绝不转向驶入机动车道）
      const needRoadCross = isOnCarRoad(group.position.x, group.position.z, 0) ||
        isSegmentCrossingRoad(group.position.x, group.position.z, targetX, targetZ);
      let bestAng = 0;
      let bestScore = -Infinity;
      let foundRay = false;

      for (let i = 0; i < STEER_ANGLES.length; i++) {
        const ang = STEER_ANGLES[i];
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rx = desX * ca - desZ * sa;
        const rz = desX * sa + desZ * ca;
        const lookSteps = [1.8, 3.6, 5.4];
        let ok = true;
        let minRayTruckDist = Infinity;

        if (!nearStepClear(rx, rz)) continue;

        for (let k = 0; k < lookSteps.length; k++) {
          const ld = lookSteps[k];
          const px = group.position.x + rx * ld;
          const pz = group.position.z + rz * ld;
          if (isStaticBlocked(px, pz, 0.9)) {
            if (k < 2) { ok = false; break; }
            minRayTruckDist = Math.min(minRayTruckDist, 2.5);
            continue;
          }
          const d0 = minAllTruckDist(px, pz, 0).dist;
          const dp = minAllTruckDist(px, pz, 0.45).dist;
          const dm = Math.min(d0, dp);
          if (d0 < 2.45 || (k < 2 && dm < 2.55)) {
            ok = false;
            break;
          }
          if (dm < minRayTruckDist) minRayTruckDist = dm;
        }
        if (!ok) continue;
        if (!needRoadCross &&
            (isOnCarRoad(group.position.x + rx * 1.8, group.position.z + rz * 1.8, 0.15) ||
             isOnCarRoad(group.position.x + rx * 3.6, group.position.z + rz * 3.6, 0.15))) {
          continue;
        }

        const sameSideBonus = ang !== 0 && (ang * lastSteerSide > 0) ? 0.25 : 0;
        const score = Math.cos(ang) * 4.0 + Math.min(minRayTruckDist, 7.0) * 0.35 + sameSideBonus;
        if (score > bestScore) {
          bestScore = score;
          bestAng = ang;
          foundRay = true;
        }
      }

      if (!foundRay) {
        return { dirX: desX, dirZ: desZ, speedCap: 0, blocked: true, straight: false };
      }
      if (Math.abs(bestAng) > 0.2) {
        lastSteerSide = bestAng > 0 ? 1 : -1;
      }
      const ca = Math.cos(bestAng);
      const sa = Math.sin(bestAng);
      const dirX = desX * ca - desZ * sa;
      const dirZ = desX * sa + desZ * ca;
      const steerCap = Math.min(8.5, baseSpeed * Math.max(0.55, Math.cos(bestAng * 0.5)));
      return { dirX, dirZ, speedCap: steerCap, blocked: false, straight: false };
    }

    function update(dt, elapsed) {
      const safeDt = Math.min(0.1, dt || 0.016);

      if (mode === 'enroute' || mode === 'returning') {
        // 无进展看门狗：6 秒内位移不足 0.6m 视为卡死，丢弃当前绕行点并进入冷却，让主路点直行/重新规划生效
        if (Math.hypot(group.position.x - progX, group.position.z - progZ) >= 0.6) {
          progX = group.position.x;
          progZ = group.position.z;
          noProgressTimer = 0;
        } else {
          noProgressTimer += safeDt;
        }
        detourCooldown = Math.max(0, detourCooldown - safeDt);
        if (noProgressTimer >= 6.0) {
          noProgressTimer = 0;
          if (detourPoints.length > 0) {
            detourPoints = [];
            detourCooldown = Math.max(detourCooldown, 2.0);
          }
        }

        while (detourPoints.length > 0) {
          const dp = detourPoints[0];
          if (Math.hypot(dp.x - group.position.x, dp.z - group.position.z) <= 1.6 ||
              minAllTruckDist(dp.x, dp.z, 0).dist < 2.3) {
            detourPoints.shift();
          } else {
            break;
          }
        }
        const wpReachR = detourPoints.length > 0 ? 1.6 : 0.45;
        while (wpIndex < waypoints.length - 1) {
          const wp = waypoints[wpIndex];
          if (Math.hypot(wp.vec.x - group.position.x, wp.vec.z - group.position.z) <= wpReachR) {
            activeFromNode = wp.node || activeToNode;
            wpIndex++;
            activeToNode = waypoints[wpIndex].node || activeToNode;
          } else {
            break;
          }
        }

        const remTotal = calcRemainingPathLen();
        let desiredSpeed = travelSpeed;
        if (remTotal < 8.0) {
          desiredSpeed = Math.min(desiredSpeed, Math.max(2.6, (remTotal / 8.0) * travelSpeed));
        }
        if (detourPoints.length === 0 && wpIndex + 1 < waypoints.length) {
          const curWp = waypoints[wpIndex].vec;
          const nextWp = waypoints[wpIndex + 1].vec;
          const v1x = curWp.x - group.position.x;
          const v1z = curWp.z - group.position.z;
          const dToCorner = Math.hypot(v1x, v1z);
          if (dToCorner > 1e-4 && dToCorner < 7.0) {
            const v2x = nextWp.x - curWp.x;
            const v2z = nextWp.z - curWp.z;
            const d2 = Math.hypot(v2x, v2z);
            if (d2 > 1e-4) {
              const dot = (v1x / dToCorner) * (v2x / d2) + (v1z / dToCorner) * (v2z / d2);
              if (dot < 0.82) {
                desiredSpeed = Math.min(desiredSpeed, Math.max(4.5, travelSpeed * 0.55));
              }
            }
          }
        }

        const hasTarget = wpIndex < waypoints.length;
        const activeTarget = detourPoints.length > 0 ? detourPoints[0] : (hasTarget ? waypoints[wpIndex].vec : targetStandPos);
        const avoid = hasTarget
          ? computeAvoidanceMotion(activeTarget.x, activeTarget.z, desiredSpeed)
          : { dirX: Math.sin(group.rotation.y), dirZ: Math.cos(group.rotation.y), speedCap: 0, blocked: false };

        desiredSpeed = Math.min(desiredSpeed, avoid.speedCap);

        if (avoid.blocked || currentSpeed < 0.8) {
          blockedTimer += safeDt;
        } else {
          blockedTimer = Math.max(0, blockedTimer - safeDt * 2.0);
        }

        if (hasTarget && detourPoints.length === 0) {
          const goalVec = waypoints[wpIndex].vec;
          const gdx = goalVec.x - group.position.x;
          const gdz = goalVec.z - group.position.z;
          const gLen = Math.hypot(gdx, gdz) || 1;
          const blockingTr = findBlockingTruck(gdx / gLen, gdz / gLen);
          if (blockingTr) {
            const dBlocker = distToTruckHull(group.position.x, group.position.z, blockingTr, 0);
            const slowAhead = blockingTr.speed < 1.5 && dBlocker <= 8.5;
            // 仅在直行确实受阻或彻底无路可走时才绕行，且两次规划之间必须冷却，
            // 否则会把"直行明明可通过"的场景反复改成绕行，造成原地抖动
            const needDetour = (avoid.blocked && blockedTimer >= 0.35) || (slowAhead && !avoid.straight);
            if (needDetour && detourCooldown <= 0) {
              detourCooldown = 1.5;
              if (planTruckDetour(blockingTr, goalVec.x, goalVec.z)) {
                blockedTimer = 0;
                const dp0 = detourPoints[0];
                const reAvoid = computeAvoidanceMotion(dp0.x, dp0.z, travelSpeed);
                desiredSpeed = Math.min(travelSpeed, reAvoid.speedCap);
                avoid.dirX = reAvoid.dirX;
                avoid.dirZ = reAvoid.dirZ;
                avoid.blocked = reAvoid.blocked;
              }
            }
          }
        }

        if (currentSpeed < desiredSpeed) {
          currentSpeed = Math.min(desiredSpeed, currentSpeed + 12.0 * safeDt);
        } else {
          const decelRate = desiredSpeed === 0 ? 26.0 : 16.0;
          currentSpeed = Math.max(desiredSpeed, currentSpeed - decelRate * safeDt);
        }

        let lastDirX = avoid.dirX;
        let lastDirZ = avoid.dirZ;

        if (hasTarget) {
          if (detourPoints.length === 0 && wpIndex === waypoints.length - 1 && !avoid.blocked &&
              Math.abs(avoid.dirX - (activeTarget.x - group.position.x) / (Math.hypot(activeTarget.x - group.position.x, activeTarget.z - group.position.z) || 1)) < 0.05) {
            const fdx = targetStandPos.x - group.position.x;
            const fdz = targetStandPos.z - group.position.z;
            const fDist = Math.hypot(fdx, fdz);
            const stepD = currentSpeed * safeDt;
            if (fDist <= Math.max(0.15, stepD)) {
              const curTruckD = minAllTruckDist(group.position.x, group.position.z, 0).dist;
              const nextTruckD = minAllTruckDist(targetStandPos.x, targetStandPos.z, 0).dist;
              if (nextTruckD >= 2.2 || nextTruckD > curTruckD) {
                group.position.x = targetStandPos.x;
                group.position.z = targetStandPos.z;
                wpIndex = waypoints.length;
              } else {
                // 停靠位被卡车占住：必须刹停并累计阻塞计时，否则会原地"空跑"且永远不触发绕行/看门狗
                currentSpeed = 0;
                blockedTimer += safeDt;
              }
            } else if (stepD > 1e-4) {
              const nx = fdx / fDist;
              const nz = fdz / fDist;
              const nextX = group.position.x + nx * stepD;
              const nextZ = group.position.z + nz * stepD;
              const curTruckD = minAllTruckDist(group.position.x, group.position.z, 0).dist;
              const nextTruckD = minAllTruckDist(nextX, nextZ, 0).dist;
              if (!isStaticBlocked(nextX, nextZ, 0.85) && (nextTruckD >= 2.2 || nextTruckD > curTruckD + 1e-4)) {
                group.position.x = nextX;
                group.position.z = nextZ;
                lastDirX = nx;
                lastDirZ = nz;
              } else {
                currentSpeed = 0;
              }
            }
          } else if (currentSpeed > 1e-4) {
            const stepD = currentSpeed * safeDt;
            const nextX = group.position.x + avoid.dirX * stepD;
            const nextZ = group.position.z + avoid.dirZ * stepD;
            const curTruckD = minAllTruckDist(group.position.x, group.position.z, 0).dist;
            const nextTruckD = minAllTruckDist(nextX, nextZ, 0).dist;
            if (!isStaticBlocked(nextX, nextZ, 0.85) && (nextTruckD >= 2.2 || nextTruckD > curTruckD + 1e-4)) {
              group.position.x = nextX;
              group.position.z = nextZ;
            } else {
              currentSpeed = 0;
              blockedTimer += safeDt;
            }
            if (detourPoints.length === 0 && wpIndex < waypoints.length - 1 &&
                Math.hypot(waypoints[wpIndex].vec.x - group.position.x, waypoints[wpIndex].vec.z - group.position.z) <= wpReachR) {
              activeFromNode = waypoints[wpIndex].node || activeToNode;
              wpIndex++;
              activeToNode = waypoints[wpIndex].node || activeToNode;
            }
          }
        }

        if (wpIndex < waypoints.length) {
          const desiredYaw = Math.atan2(lastDirX, lastDirZ);
          let diffYaw = desiredYaw - group.rotation.y;
          while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
          while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
          group.rotation.y += diffYaw * Math.min(1, safeDt * 10);

          if (currentSpeed < 0.25) {
            const settle = Math.min(1, safeDt * 12);
            legJoints.forEach((j) => {
              j.thighPivot.rotation.x += (THIGH_BASE_RX - j.thighPivot.rotation.x) * settle;
              j.kneePivot.rotation.x += (SHIN_BASE_RX - j.kneePivot.rotation.x) * settle;
            });
            group.position.y += (deckY - group.position.y) * settle;
            modelRoot.rotation.x += (0 - modelRoot.rotation.x) * settle;
          } else {
            // 与地面行进速度耦合的四足对角小跑（Trot）步态：摆动前迈同步抬腿，消除悬空滑行
            gaitPhase += safeDt * Math.max(5.5, currentSpeed * 1.45);
            const strideAmp = Math.min(1.0, Math.max(0.25, currentSpeed / 8.5));
            legJoints.forEach((j) => {
              const ph = gaitPhase + j.phase;
              const swing = Math.sin(ph);
              const lift = Math.max(0, -Math.cos(ph));
              j.thighPivot.rotation.x = THIGH_BASE_RX + swing * 0.36 * strideAmp;
              j.kneePivot.rotation.x = SHIN_BASE_RX - lift * 0.46 * strideAmp;
            });
            group.position.y = deckY + Math.abs(Math.sin(gaitPhase)) * 0.04 * strideAmp;
            modelRoot.rotation.x = 0.035 * strideAmp;
          }
        } else {
          detourPoints = [];
          blockedTimer = 0;
          group.position.copy(targetStandPos);
          resetLegsToStand();
          if (mode === 'enroute') {
            const lookVec = new THREE.Vector3().subVectors(targetLookPos, group.position);
            group.rotation.y = Math.atan2(lookVec.x, lookVec.z);
            const arrivedState = pendingSampleState || 'sampling';
            pendingSampleState = null;
            if (arrivedState === 'done') {
              mode = 'done';
              scanBeam.visible = false;
              setBoxColor(0x22c55e);
            } else {
              mode = 'sampling';
              scanBeam.visible = true;
              setBoxColor(0x06b6d4);
            }
          } else {
            mode = 'idle';
            group.rotation.y = Math.PI * 0.72;
            setBoxColor(0x0ea5e9);
          }
          syncBadgeText();
        }
      } else if (mode === 'sampling') {
        resetLegsToStand();
        const lookVec = new THREE.Vector3().subVectors(targetLookPos, group.position);
        group.rotation.y = Math.atan2(lookVec.x, lookVec.z);
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 9);
        refBoxMat.emissiveIntensity = 0.8 + pulse * 1.1;
        scanBeamMat.opacity = 0.24 + pulse * 0.36;
        footHalo.scale.setScalar(1.0 + pulse * 0.22);
      } else {
        const idlePulse = 0.5 + 0.5 * Math.sin(elapsed * 3.2);
        refBoxMat.emissiveIntensity = 0.8 + idlePulse * 0.35;
        footHalo.scale.setScalar(1.0 + idlePulse * 0.12);
      }

      const curYaw = group.rotation.y;
      const movingVel = (mode === 'enroute' || mode === 'returning') ? currentSpeed : 0;
      roverReg.x = group.position.x;
      roverReg.z = group.position.z;
      roverReg.vx = Math.sin(curYaw) * movingVel;
      roverReg.vz = Math.cos(curYaw) * movingVel;
      roverReg.mode = mode;

      if (badge && camera && labelsVisible) {
        labelWorldPos.set(group.position.x, group.position.y + 4.3, group.position.z);
        const dist = camera.position.distanceTo(labelWorldPos);
        projVec.copy(labelWorldPos).project(camera);
        if (projVec.z < 1 && dist < 950 && Math.abs(projVec.x) < 1.04 && Math.abs(projVec.y) < 1.04) {
          const sx = (projVec.x * 0.5 + 0.5) * window.innerWidth;
          const sy = (-projVec.y * 0.5 + 0.5) * window.innerHeight;
          badge.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
          badge.style.display = 'block';
        } else {
          badge.style.display = 'none';
        }
      }
    }

    group.rotation.y = Math.PI * 0.72;

    return {
      dispatchTo,
      setSampling,
      returnHome,
      setLabelVisible,
      getPickInfo,
      update,
      getState: () => ({ mode, targetPointId }),
    };
  }

  window.PortTwin.SentinelRover = { createRover };
})();
