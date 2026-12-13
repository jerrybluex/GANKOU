/**
 * 港口 4A 级高精度土建与环境微细节
 * 包含：法线/粗糙度 PBR 混凝土高桩码头、船舶系泊缆绳、救生圈、抛石岩块群、
 * 4座引桥、斜坡草坪护岸与多簇树木、体积光锥高杆照明塔及东区散货筒仓群。
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  function buildInfrastructure(scene, registry) {
    const THREE = window.THREE;
    const CONFIG = window.PortTwin.CONFIG;
    const Textures = window.PortTwin.Textures;

    const group = new THREE.Group();
    group.name = 'Infrastructure';
    scene.add(group);

    const concretePBR = Textures.createConcretePBR();
    const M = concretePBR.metersPerTile; // 16m
    // 三处混凝土面尺寸相差一个量级（码头 420x24 / 引桥 12x50.5 / 场坪 428x204），
    // 必须各自设定贴图 repeat，否则同一张贴图会被拉伸成不同的"格子"尺度
    const pierMat = makeSurfaceMaterial(THREE, concretePBR, {
      repeat: [CONFIG.PIER.LENGTH / M, CONFIG.PIER.WIDTH / M],
      color: 0xb4b6b2,
      roughness: 0.93,
      normalScale: 0.85,
    });
    const trestleMat = makeSurfaceMaterial(THREE, concretePBR, {
      repeat: [12 / M, 50.5 / M],
      color: 0xb0b2ae,
      roughness: 0.93,
      normalScale: 0.85,
    });
    const yardMat = makeSurfaceMaterial(THREE, concretePBR, {
      repeat: [(CONFIG.YARD.MAX_X - CONFIG.YARD.MIN_X) / M, (CONFIG.YARD.MAX_Z - CONFIG.YARD.MIN_Z) / M],
      color: 0xaeafab,
      roughness: 0.94,
      normalScale: 0.9,
      vertexColors: true,
    });
    const pierSideMat = new THREE.MeshStandardMaterial({
      color: 0xa6abb1,
      normalMap: concretePBR.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.88,
      metalness: 0.05,
    });
    const pileMat = new THREE.MeshStandardMaterial({
      map: Textures.createPileTexture(),
      roughness: 0.9,
      metalness: 0.04,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x3b424a,
      roughness: 0.3,
      metalness: 0.85,
    });
    const roadTex = Textures.createRoadTexture();

    buildHighPilePier(group, CONFIG, Textures, pierMat, pierSideMat, pileMat, railMat);
    buildTrestlesAndEmbankment(group, CONFIG, Textures, trestleMat, pierSideMat, pileMat, roadTex);
    buildMainYardApron(group, CONFIG, yardMat, pierMat, roadTex);
    const bulkUpdater = buildEastBulkTerminal(group, CONFIG, pierSideMat, pileMat, registry, concretePBR);
    buildPortBuildingsAndLights(group, CONFIG, Textures, registry);
    buildHinterlandAndAccessRoad(group, CONFIG, Textures, pierSideMat, roadTex, registry);

    // 岸桥大车台车组脚下与引桥根部的接触暗部（消除"浮在地面上"的塑料感）
    CONFIG.STS_CRANES.forEach((c) => {
      [CONFIG.PIER.RAIL_FRONT_Z, CONFIG.PIER.RAIL_BACK_Z].forEach((rz) => {
        addGroundAOPatch(group, THREE, c.x, rz, 21, 5, CONFIG.DECK_Y + 0.12, 0.45, 1.6);
      });
    });
    CONFIG.TRESTLES.forEach((t) => {
      addGroundAOPatch(group, THREE, t.x, 13, t.width + 4, 8, CONFIG.DECK_Y + 0.12, 0.32, 2.5);
    });

    // 土建全部为静态几何（夜间精灵/光锥/点光源/东区散货门机回转部由 dynamic 单独控制），按材质合并降低 draw call
    window.PortTwin.mergeStatic(group);

    function update(dt, _elapsed, simSpeed, eastBulkBerth) {
      if (bulkUpdater) bulkUpdater(dt * (simSpeed !== undefined ? simSpeed : 1), eastBulkBerth);
    }

    return { group, update };
  }

  /**
   * 地面接触暗部贴片：在物体脚下铺一块纯黑软边矩形，用普通混合实现"乘算变暗"。
   * falloff 是世界坐标下的边缘过渡宽度（米），与贴片长宽无关，
   * 因此大箱区与小台车组得到同样宽度的柔和过渡。
   */
  function addGroundAOPatch(parent, THREE, x, z, w, d, y, opacity, falloff) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uHalfSize: { value: new THREE.Vector2(w * 0.5, d * 0.5) },
        uFalloff: { value: falloff },
        uOpacity: { value: opacity },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec2 uHalfSize; uniform float uFalloff; uniform float uOpacity; varying vec2 vUv;
        void main(){
          vec2 edge = uHalfSize - abs(vUv - 0.5) * 2.0 * uHalfSize;
          float f = clamp(min(edge.x, edge.y) / uFalloff, 0.0, 1.0);
          gl_FragColor = vec4(0.0, 0.0, 0.0, uOpacity * f * f * (3.0 - 2.0 * f));
        }`,
      transparent: true,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /**
   * 按真实尺度克隆一套 PBR 贴图并生成材质。
   * repeat 由调用方按"贴图 1 个 tile 代表多少米"与"面有多大"计算。
   * 克隆出的贴图与原贴图共用同一个 Source（repeat 只是 UV 变换，不属于 WebGL 采样器参数），
   * 因此不会重复占用显存。
   */
  function makeSurfaceMaterial(THREE, pbr, opts) {
    const repeat = opts.repeat || [1, 1];
    const map = pbr.map.clone();
    const normalMap = pbr.normalMap.clone();
    const roughnessMap = pbr.roughnessMap ? pbr.roughnessMap.clone() : null;

    [map, normalMap, roughnessMap].forEach((t) => {
      if (!t) return;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeat[0], repeat[1]);
      t.needsUpdate = true;
    });

    return new THREE.MeshStandardMaterial({
      color: opts.color !== undefined ? opts.color : 0xffffff,
      map,
      normalMap,
      normalScale: new THREE.Vector2(opts.normalScale || 0.9, opts.normalScale || 0.9),
      roughnessMap: roughnessMap || undefined,
      roughness: opts.roughness !== undefined ? opts.roughness : 0.92,
      metalness: opts.metalness !== undefined ? opts.metalness : 0.03,
      vertexColors: !!opts.vertexColors,
    });
  }

  /**
   * 路面平面。标线贴图里的黄虚线周期固定为 256px 贴图高度，
   * 因此必须按道路实际长度设置 repeat，才能让虚线间距与真实道路一致。
   */
  function makeRoadPlane(THREE, roadTex, width, length, x, y, z, rotated) {
    const tex = roadTex.clone();
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, Math.max(1, length / 12));
    tex.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.82,
      metalness: 0.06,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), mat);
    mesh.rotation.x = -Math.PI / 2;
    if (rotated) mesh.rotation.z = Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    return mesh;
  }

  /**
   * 高桩混凝土码头：420m x 24m，含纵横承台梁、384根水痕桩基、黄黑安全缘石、防撞护舷与救生圈
   */
  function buildHighPilePier(parent, CONFIG, Textures, concreteMat, sideMat, pileMat, railMat) {
    const THREE = window.THREE;
    const { MIN_X, MAX_X, MIN_Z, MAX_Z, LENGTH, WIDTH, THICKNESS, RAIL_FRONT_Z, RAIL_BACK_Z, TRUCK_LANE_Z } =
      CONFIG.PIER;
    const centerZ = (MIN_Z + MAX_Z) * 0.5;
    const deckY = CONFIG.DECK_Y;

    const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(LENGTH, THICKNESS, WIDTH), concreteMat);
    pierDeck.position.set(0, deckY - THICKNESS * 0.5, centerZ);
    pierDeck.receiveShadow = true;
    pierDeck.castShadow = true;
    parent.add(pierDeck);

    const chevronMat = new THREE.MeshStandardMaterial({
      map: Textures.createChevronTexture(),
      roughness: 0.62,
    });
    const copingFront = new THREE.Mesh(new THREE.BoxGeometry(LENGTH, 0.38, 0.72), chevronMat);
    copingFront.position.set(0, deckY + 0.14, MIN_Z + 0.36);
    copingFront.receiveShadow = true;
    parent.add(copingFront);

    const copingBack = new THREE.Mesh(new THREE.BoxGeometry(LENGTH, 0.36, 0.85), sideMat);
    copingBack.position.set(0, deckY + 0.12, MAX_Z - 0.42);
    copingBack.receiveShadow = true;
    parent.add(copingBack);

    const crossBeamGeo = new THREE.BoxGeometry(1.05, 0.85, WIDTH - 0.8);
    const numBents = 64;
    const beamInst = new THREE.InstancedMesh(crossBeamGeo, sideMat, numBents);
    beamInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < numBents; i++) {
      const x = MIN_X + 3.5 + (i * (LENGTH - 7)) / (numBents - 1);
      dummy.position.set(x, deckY - THICKNESS - 0.35, centerZ);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      beamInst.setMatrixAt(i, dummy.matrix);
    }
    beamInst.instanceMatrix.needsUpdate = true;
    parent.add(beamInst);

    const zRows = [-60.4, -56.4, -52.2, -47.8, -43.6, -39.6];
    zRows.forEach((rz) => {
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(LENGTH - 4, 0.65, 0.85), sideMat);
      stringer.position.set(0, deckY - THICKNESS - 0.45, rz);
      parent.add(stringer);
    });

    const pileTopY = deckY - THICKNESS - 0.5;
    const pileHeight = pileTopY - CONFIG.PILE_BOTTOM_Y;
    const pileGeo = new THREE.CylinderGeometry(0.46, 0.52, pileHeight, 10);
    const pileInst = new THREE.InstancedMesh(pileGeo, pileMat, numBents * zRows.length);
    pileInst.castShadow = true;
    pileInst.receiveShadow = true;

    let idx = 0;
    for (let i = 0; i < numBents; i++) {
      const x = MIN_X + 3.5 + (i * (LENGTH - 7)) / (numBents - 1);
      for (let r = 0; r < zRows.length; r++) {
        dummy.position.set(x, CONFIG.PILE_BOTTOM_Y + pileHeight * 0.5, zRows[r]);
        dummy.updateMatrix();
        pileInst.setMatrixAt(idx++, dummy.matrix);
      }
    }
    pileInst.instanceMatrix.needsUpdate = true;
    parent.add(pileInst);

    const railBedMat = new THREE.MeshStandardMaterial({ color: 0x767c84, roughness: 0.8 });
    [RAIL_FRONT_Z, RAIL_BACK_Z].forEach((rz) => {
      const bed = new THREE.Mesh(new THREE.BoxGeometry(LENGTH - 4, 0.08, 1.3), railBedMat);
      bed.position.set(0, deckY + 0.04, rz);
      parent.add(bed);

      // 轨头宽 0.34 → 0.15 m（审计 L7：按起重机轨道常见轨头宽的量级修正，未取得可引用来源）
      const rail = new THREE.Mesh(new THREE.BoxGeometry(LENGTH - 4, 0.24, 0.15), railMat);
      rail.position.set(0, deckY + 0.16, rz);
      rail.receiveShadow = true;
      parent.add(rail);
    });

    // 码头集卡主通道标线 (Z = -50，净宽 9.6m)
    const laneMat = new THREE.MeshBasicMaterial({ color: 0xecf1f7 });
    const yellowMat = new THREE.MeshBasicMaterial({ color: 0xf0b526 });
    [-4.8, 4.8].forEach((dz) => {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(LENGTH - 12, 0.24), laneMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, deckY + 0.028, TRUCK_LANE_Z + dz);
      parent.add(line);
    });
    for (let x = -196; x <= 196; x += 12) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 0.2), yellowMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(x, deckY + 0.032, TRUCK_LANE_Z);
      parent.add(dash);
    }

    const fenderGeo = new THREE.BoxGeometry(2.5, 1.45, 0.72);
    const fenderMat = new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.92 });
    const bollardGeo = new THREE.CylinderGeometry(0.24, 0.34, 0.9, 10);
    const bollardMat = new THREE.MeshStandardMaterial({ color: 0xf2b418, roughness: 0.42, metalness: 0.25 });

    const fenderCount = 34;
    const fenderInst = new THREE.InstancedMesh(fenderGeo, fenderMat, fenderCount);
    const bollardInst = new THREE.InstancedMesh(bollardGeo, bollardMat, fenderCount);
    for (let i = 0; i < fenderCount; i++) {
      const x = MIN_X + 10 + (i * (LENGTH - 20)) / (fenderCount - 1);
      dummy.position.set(x, deckY - 1.2, MIN_Z - 0.36);
      dummy.updateMatrix();
      fenderInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x + 2.5, deckY + 0.45, MIN_Z + 0.95);
      dummy.updateMatrix();
      bollardInst.setMatrixAt(i, dummy.matrix);
    }
    fenderInst.instanceMatrix.needsUpdate = true;
    bollardInst.instanceMatrix.needsUpdate = true;
    parent.add(fenderInst, bollardInst);

    // 东段 4# 泊位前沿暂存箱位安全线框
    if (CONFIG.APRON_STAGING) {
      const boxLineMat = new THREE.MeshBasicMaterial({ color: 0xf0b526 });
      CONFIG.APRON_STAGING.baysX.forEach((bx) => {
        CONFIG.APRON_STAGING.rowsZ.forEach((rz) => {
          [
            [bx, rz - 1.32, 12.2, 0.14],
            [bx, rz + 1.32, 12.2, 0.14],
          ].forEach(([lx, lz, lw, ld]) => {
            const mark = new THREE.Mesh(new THREE.PlaneGeometry(lw, ld), boxLineMat);
            mark.rotation.x = -Math.PI / 2;
            mark.position.set(lx, deckY + 0.025, lz);
            parent.add(mark);
          });
        });
      });
    }
  }

  /**
   * 4座引桥 + PBR 抛石护岸岩块群 + 实例化 3D 树木
   */
  function buildTrestlesAndEmbankment(parent, CONFIG, Textures, concreteMat, sideMat, pileMat, roadTex) {
    const THREE = window.THREE;
    const deckY = CONFIG.DECK_Y;
    const spanLen = 50.5;
    const centerZ = -13.0;

    CONFIG.TRESTLES.forEach((t) => {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(t.width, 1.1, spanLen), concreteMat);
      deck.position.set(t.x, deckY - 0.55, centerZ);
      deck.castShadow = true;
      deck.receiveShadow = true;
      parent.add(deck);

      parent.add(makeRoadPlane(THREE, roadTex, t.width - 2.2, spanLen - 1, t.x, deckY + 0.032, centerZ, false));

      [-t.width * 0.5 + 0.35, t.width * 0.5 - 0.35].forEach((dx) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.78, spanLen), sideMat);
        rail.position.set(t.x + dx, deckY + 0.39, centerZ);
        rail.castShadow = true;
        parent.add(rail);
      });

      for (let z = -34; z <= 8; z += 10.5) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(t.width - 0.6, 0.75, 1.1), sideMat);
        cap.position.set(t.x, deckY - 1.35, z);
        parent.add(cap);

        [-t.width * 0.34, t.width * 0.34].forEach((dx) => {
          const pH = deckY - 1.5 - CONFIG.PILE_BOTTOM_Y;
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, pH, 10), pileMat);
          col.position.set(t.x + dx, CONFIG.PILE_BOTTOM_Y + pH * 0.5, z);
          col.castShadow = true;
          parent.add(col);
        });
      }
    });

    const quayWall = new THREE.Mesh(new THREE.BoxGeometry(432, 7.6, 3.2), sideMat);
    quayWall.position.set(-2, 2.8, 12.2);
    quayWall.receiveShadow = true;
    parent.add(quayWall);

    const grassMat = new THREE.MeshStandardMaterial({
      map: Textures.createGrassEmbankmentTexture(),
      color: 0xb2b7a4,
      roughness: 0.94,
    });
    const riprapPBR = Textures.createRiprapPBR();
    const riprapMat = new THREE.MeshStandardMaterial({
      map: riprapPBR.map,
      normalMap: riprapPBR.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.94,
    });

    const grassSegments = [
      { minX: -214, maxX: -163 },
      { minX: -147, maxX: -63 },
      { minX: -47, maxX: 37 },
      { minX: 53, maxX: 147 },
      { minX: 163, maxX: 208 },
    ];

    const treePositions = [];
    const boulderPositions = [];

    grassSegments.forEach((seg) => {
      const w = seg.maxX - seg.minX;
      const cx = (seg.minX + seg.maxX) * 0.5;

      const slopedTurf = new THREE.Mesh(new THREE.BoxGeometry(w, 1.6, 36), grassMat);
      slopedTurf.position.set(cx, 2.2, -5.0);
      // 绕 X 轴负向倾斜：陆侧(+z)抬高、江侧(-z)降低，岸坡朝江面下降
      slopedTurf.rotation.x = -0.085;
      slopedTurf.receiveShadow = true;
      parent.add(slopedTurf);

      const riprap = new THREE.Mesh(new THREE.BoxGeometry(w, 2.4, 18), riprapMat);
      riprap.position.set(cx, -0.64, -24.5);
      riprap.rotation.x = -0.17;
      riprap.receiveShadow = true;
      parent.add(riprap);

      for (let tx = seg.minX + 6; tx <= seg.maxX - 6; tx += 11) {
        treePositions.push([tx, 3.5, 4.5 + ((Math.abs(tx) * 7) % 4)]);
      }
      for (let bx = seg.minX + 3; bx <= seg.maxX - 3; bx += 4.2) {
        boulderPositions.push([bx, 0.3 + ((Math.abs(bx) * 3) % 4) * 0.12, -26 - ((Math.abs(bx) * 5) % 4)]);
      }
    });

    for (let tx = -205; tx <= 200; tx += 16) {
      if (tx >= 14 && tx <= 76) continue;
      treePositions.push([tx, deckY, 211]);
    }
    for (let tz = 24; tz <= 195; tz += 18) {
      treePositions.push([-212, deckY, tz]);
    }

    buildInstancedTrees(parent, treePositions);
    buildInstancedBoulders(parent, boulderPositions);
  }

  function buildInstancedBoulders(parent, coords) {
    const THREE = window.THREE;
    if (!coords.length) return;
    const geo = new THREE.DodecahedronGeometry(1.15, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0x746f66, roughness: 0.94 });
    const inst = new THREE.InstancedMesh(geo, mat, coords.length);
    inst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    coords.forEach(([x, y, z], i) => {
      const s = 0.7 + ((i * 17) % 6) * 0.15;
      dummy.position.set(x, y, z);
      dummy.scale.set(s * 1.3, s * 0.72, s * 1.1);
      dummy.rotation.set(i * 0.5, i * 1.2, i * 0.3);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    parent.add(inst);
  }

  function buildInstancedTrees(parent, coords) {
    const THREE = window.THREE;
    if (!coords.length) return;

    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 2.4, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.95 });
    const crownGeo = new THREE.DodecahedronGeometry(2.1, 1);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x3f7535, roughness: 0.88 });

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, coords.length);
    const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, coords.length);
    crownInst.castShadow = true;
    crownInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const greens = [0x3b6e32, 0x487f3c, 0x325e2b, 0x528842];

    coords.forEach(([x, y, z], i) => {
      const s = 0.82 + ((i * 19) % 5) * 0.11;
      dummy.position.set(x, y + 1.1 * s, z);
      dummy.scale.set(s, s, s);
      dummy.rotation.y = i * 1.1;
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, y + 3.2 * s, z);
      dummy.scale.set(s * 1.1, s * 0.95, s * 1.1);
      dummy.updateMatrix();
      crownInst.setMatrixAt(i, dummy.matrix);

      color.setHex(greens[i % greens.length]);
      crownInst.setColorAt(i, color);
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    parent.add(trunkInst, crownInst);
  }

  function buildMainYardApron(parent, CONFIG, yardMat, sideMat, roadTex) {
    const THREE = window.THREE;
    const deckY = CONFIG.DECK_Y;
    const { MIN_X, MAX_X, MIN_Z, MAX_Z, CROSS_ROADS_Z } = CONFIG.YARD;
    const w = MAX_X - MIN_X;
    const d = MAX_Z - MIN_Z;
    const cx = (MIN_X + MAX_X) * 0.5;
    const cz = (MIN_Z + MAX_Z) * 0.5;

    // 场坪顶面：细分平面 + 顶点色，承载低频脏污/泛白/积水色调变化。
    // 这是打破 16m 贴图 tile 在 428m 上重复 27 次所形成"盖章感"的主要手段，且不增加 draw call。
    const topGeo = new THREE.PlaneGeometry(w, d, 64, 32);
    const pos = topGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getY(i);
      const t = 0.5 + 0.5 * Math.sin(vx * 0.031 + Math.cos(vz * 0.017) * 2.1);
      const u = 0.5 + 0.5 * Math.sin(vz * 0.009 - vx * 0.006);
      const shade = 0.9 + 0.07 * t + 0.05 * u;
      colors[i * 3] = shade * 1.01;
      colors[i * 3 + 1] = shade;
      colors[i * 3 + 2] = shade * 0.96;
    }
    topGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const apronTop = new THREE.Mesh(topGeo, yardMat);
    apronTop.rotation.x = -Math.PI / 2;
    apronTop.position.set(cx, deckY, cz);
    apronTop.receiveShadow = true;
    parent.add(apronTop);

    // 侧面与底面仍用盒子，顶面被上面的平面盖住（低 2cm 避免 z-fighting）
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 7.4, d), sideMat);
    base.position.set(cx, deckY - 3.7 - 0.02, cz);
    base.receiveShadow = true;
    parent.add(base);

    CONFIG.TRESTLES.forEach((t) => {
      parent.add(makeRoadPlane(THREE, roadTex, 11.8, d - 6, t.x, deckY + 0.03, cz, false));
    });

    CROSS_ROADS_Z.forEach((rz) => {
      parent.add(makeRoadPlane(THREE, roadTex, 11.8, w - 10, cx, deckY + 0.036, rz, true));
    });

    const runwayMat = new THREE.MeshStandardMaterial({ color: 0x858a92, roughness: 0.9 });
    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xe6ad24 });
    CONFIG.YARD_BLOCKS.forEach((b) => {
      if (!b.hasRtg) return;
      const halfSpan = b.span ? b.span * 0.5 : b.cols <= 3 ? 11 : b.cols === 4 ? 12 : 13;
      const runLen = b.rows * 12.8;
      [-halfSpan, halfSpan].forEach((dx) => {
        const track = new THREE.Mesh(new THREE.PlaneGeometry(1.5, runLen), runwayMat);
        track.rotation.x = -Math.PI / 2;
        track.position.set(b.x + dx, deckY + 0.025, b.z);
        track.receiveShadow = true;
        parent.add(track);

        const guide = new THREE.Mesh(new THREE.PlaneGeometry(0.18, runLen), yellowLineMat);
        guide.rotation.x = -Math.PI / 2;
        guide.position.set(b.x + dx + (dx > 0 ? -0.9 : 0.9), deckY + 0.032, b.z);
        parent.add(guide);
      });
    });

    // 3座跨道堆场交接场桥轮胎跑道与交接箱位标线
    if (Array.isArray(CONFIG.TRANSFER_STATIONS)) {
      CONFIG.TRANSFER_STATIONS.forEach((st) => {
        const halfSpan = st.span * 0.5;
        const runLen = 44;
        [-halfSpan, halfSpan].forEach((dx) => {
          const track = new THREE.Mesh(new THREE.PlaneGeometry(1.5, runLen), runwayMat);
          track.rotation.x = -Math.PI / 2;
          track.position.set(st.x + dx, deckY + 0.025, st.z);
          track.receiveShadow = true;
          parent.add(track);

          const guide = new THREE.Mesh(new THREE.PlaneGeometry(0.18, runLen), yellowLineMat);
          guide.rotation.x = -Math.PI / 2;
          guide.position.set(st.x + dx + (dx > 0 ? -0.9 : 0.9), deckY + 0.032, st.z);
          parent.add(guide);
        });
        // 交接车道停车安全框线 (stopZ = bayZ + 4.45 -> 车箱落在 bayZ = st.z)
        [-1.3, 1.3].forEach((dx) => {
          const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 12.6), yellowLineMat);
          mark.rotation.x = -Math.PI / 2;
          mark.position.set(st.laneX + dx, deckY + 0.04, st.z);
          parent.add(mark);
        });
      });
    }

    buildPedestrianWalkways(parent, deckY);
  }

  /**
   * 港内非机动人行/巡检步道与斑马线（机器狗与巡检人员专用，沿车行道外侧布设，仅直角横穿马路）
   */
  function buildPedestrianWalkways(parent, deckY) {
    const THREE = window.THREE;
    const grp = new THREE.Group();
    grp.name = 'PedestrianWalkways';
    parent.add(grp);

    const walkMat = new THREE.MeshStandardMaterial({ color: 0x3b6352, roughness: 0.88, metalness: 0.04 });
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    const WALK_Y = deckY + 0.038;
    const STRIPE_Y = deckY + 0.042;

    function addFlat(w, d, x, y, z, mat) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, z);
      m.receiveShadow = true;
      grp.add(m);
    }

    // 水平或竖直步道段：绿色防滑面 + 两侧白色边线
    function addWalkwaySeg(x1, z1, x2, z2, width = 2.2) {
      const horizontal = Math.abs(z2 - z1) < 1e-3;
      const len = horizontal ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
      if (len < 0.2) return;
      const cx = (x1 + x2) * 0.5;
      const cz = (z1 + z2) * 0.5;
      if (horizontal) {
        addFlat(len, width, cx, WALK_Y, cz, walkMat);
        addFlat(len, 0.12, cx, STRIPE_Y, cz - width * 0.5 + 0.06, stripeMat);
        addFlat(len, 0.12, cx, STRIPE_Y, cz + width * 0.5 - 0.06, stripeMat);
      } else {
        addFlat(width, len, cx, WALK_Y, cz, walkMat);
        addFlat(0.12, len, cx - width * 0.5 + 0.06, STRIPE_Y, cz, stripeMat);
        addFlat(0.12, len, cx + width * 0.5 - 0.06, STRIPE_Y, cz, stripeMat);
      }
    }

    // 斑马线：walkAlongX=true 表示步道东西向横穿南北向车道（条纹沿 Z 向、沿 X 排列）
    function addZebraCrossing(cx, cz, span, barLen, walkAlongX) {
      const n = Math.max(1, Math.floor(span / 1.2));
      const start = -((n - 1) * 1.2) * 0.5;
      for (let i = 0; i < n; i++) {
        const off = start + i * 1.2;
        if (walkAlongX) addFlat(0.55, barLen, cx + off, STRIPE_Y, cz, stripeMat);
        else addFlat(barLen, 0.55, cx, STRIPE_Y, cz + off, stripeMat);
      }
    }

    const ROAD_XS = [-155, -55, 45, 155];
    // 南侧路缘步道 Z=174.4 与中部路缘步道 Z=106.4（分段避开 4 条南北向车道）
    [174.4, 106.4].forEach((wz) => {
      const segs = [[-165.6, -161.2], [-148.8, -61.2], [-48.8, 38.8], [51.2, 148.8], [161.2, 242.0]];
      segs.forEach(([a, b]) => addWalkwaySeg(a, wz, b, wz));
      ROAD_XS.forEach((rx) => addZebraCrossing(rx, wz, 11.4, 3.0, true));
    });

    // 西 T1 路缘步道 X=-164.5
    addWalkwaySeg(-164.5, 54.0, -164.5, 91.8);
    addWalkwaySeg(-164.5, 104.2, -164.5, 175.5);
    addZebraCrossing(-164.5, 98, 11.4, 3.0, false);
    // 横穿 T1 抵达 YD-01 / YD-04 路侧坪
    [55.2, 134.8].forEach((wz) => {
      addWalkwaySeg(-163.4, wz, -161.2, wz);
      addZebraCrossing(-155, wz, 11.4, 3.0, true);
      addWalkwaySeg(-148.8, wz, -145.6, wz);
    });

    // 西 T2 路缘步道 X=-63.5
    addWalkwaySeg(-63.5, 105.3, -63.5, 175.5);

    // 东 T3 路缘步道 X=53.8
    addWalkwaySeg(53.8, 54.0, 53.8, 91.8);
    addWalkwaySeg(53.8, 104.2, 53.8, 175.5);
    addZebraCrossing(53.8, 98, 11.4, 3.0, false);

    // 变电所周边环形步道（待命区 → 南侧 → 东侧 → 闸口西坪，全程不上车道）
    addWalkwaySeg(-17.5, 206.0, -17.5, 212.6);
    addWalkwaySeg(-18.6, 211.5, 17.1, 211.5);
    addWalkwaySeg(16.0, 194.4, 16.0, 212.6);
    addWalkwaySeg(14.9, 195.5, 21.6, 195.5);

    // 待命区北向连接南侧步道（直角横穿 Z=182 横路）
    addWalkwaySeg(-17.5, 188.2, -17.5, 206.0);
    addZebraCrossing(-17.5, 182, 11.4, 3.0, false);

    // 闸口东侧坪连接（直角横穿 Z=182 横路）
    addWalkwaySeg(70.0, 188.2, 70.0, 201.5);
    addZebraCrossing(70.0, 182, 11.4, 3.0, false);

    // 东区步道 X=242（连接泵房与廊道坪）
    addWalkwaySeg(242.0, 105.3, 242.0, 200.6);
    addWalkwaySeg(240.9, 199.5, 262.0, 199.5);
  }

  function buildEastBulkTerminal(parent, CONFIG, sideMat, pileMat, registry, concretePBR) {
    const THREE = window.THREE;
    const deckY = CONFIG.DECK_Y;

    // 东侧平台与引桥是大面积水平混凝土面，原先用无贴图的 sideMat，
    // 在俯视机位下读作一块发白的纯色板。改用与其他混凝土面同一套 PBR，按各自尺寸设定 repeat。
    const M = concretePBR.metersPerTile;
    const eastJettyMat = makeSurfaceMaterial(THREE, concretePBR, {
      repeat: [104 / M, 24 / M],
      color: 0xb2b4b0,
      roughness: 0.93,
      normalScale: 0.85,
    });
    const eastBridgeMat = makeSurfaceMaterial(THREE, concretePBR, {
      repeat: [14 / M, 66 / M],
      color: 0xb0b2ae,
      roughness: 0.93,
      normalScale: 0.85,
    });

    const eastJetty = new THREE.Mesh(new THREE.BoxGeometry(104, 1.3, 24), eastJettyMat);
    eastJetty.position.set(276, deckY - 0.65, -48);
    eastJetty.rotation.y = 0.22;
    eastJetty.castShadow = true;
    eastJetty.receiveShadow = true;
    parent.add(eastJetty);

    const eastBridge = new THREE.Mesh(new THREE.BoxGeometry(14, 1.1, 66), eastBridgeMat);
    eastBridge.position.set(238, deckY - 0.55, -8);
    eastBridge.rotation.y = -0.35;
    eastBridge.receiveShadow = true;
    parent.add(eastBridge);

    for (let i = 0; i < 12; i++) {
      const px = 234 + i * 7.8;
      const pz = -54 + (i - 5) * -1.7;
      const pH = deckY - 1.2 - CONFIG.PILE_BOTTOM_Y;
      const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, pH, 8), pileMat);
      pile.position.set(px, CONFIG.PILE_BOTTOM_Y + pH * 0.5, pz);
      parent.add(pile);
    }

    const jibRed = new THREE.MeshStandardMaterial({ color: 0xc93522, roughness: 0.34, metalness: 0.26 });
    const jibBlue = new THREE.MeshStandardMaterial({ color: 0x265e96, roughness: 0.38, metalness: 0.24 });
    const steelCable = new THREE.MeshStandardMaterial({ color: 0x2f353d, metalness: 0.85 });
    const hopperMat = new THREE.MeshStandardMaterial({ color: 0x454f59, roughness: 0.65, metalness: 0.45 });
    const grabMat = new THREE.MeshStandardMaterial({ color: 0x272c33, roughness: 0.55, metalness: 0.65 });
    const cabMat = new THREE.MeshStandardMaterial({ color: 0xdde2e6, roughness: 0.45, metalness: 0.15 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x16283a, roughness: 0.12, metalness: 0.6 });

    const bulkCranes = [];
    const jettyYaw = 0.22;

    // ---- 门座抓斗起重机主要尺寸 ----
    // 依据检索到的厂商参数（详见 docs/verification/portal-crane-reference.md）：
    // 轨距/基距 10.5 m、门架下净空 6–9 m、尾径 6.5–9.5 m、四连杆（人字架+拉杆+象鼻梁+臂架）水平变幅。
    const GAUGE = 10.5; // 轨距：海侧/陆侧两轨中心距
    const BASE = 10.5; // 基距：同一条轨上两门腿中心距
    const LEG_W = 1.1;
    const BOGIE_H = 1.2;
    const LEG_TOP = 9.4; // 门腿顶 = 门架下净空
    const FRAME_H = 1.7; // 上横梁高度
    const FRAME_TOP = LEG_TOP + FRAME_H;
    const DRUM_R = 2.7; // 支承圆筒
    const DRUM_TOP = FRAME_TOP + 1.5;
    const BEARING_R = 3.1; // 回转支承
    const BEARING_H = 0.45;
    const PLAT_Y = DRUM_TOP + BEARING_H; // 转台底面
    const PLAT_H = 0.6;
    const PLAT_TOP = PLAT_Y + PLAT_H;

    // 臂尖吊点（运动学接口）。工作幅度 16.0 m = 门机中心到散货船中线的垂直距离，
    // 回转角 0 时抓斗正落在货堆中线上；受料斗位置按同一半径、回转 2.05 rad 反算。
    // 改 tipZ 必须同步改受料斗，并复验抓斗落点与货堆/料斗的对位。
    const tipY = 29.5;
    const tipZ = -16.0;
    const BOOM_FOOT = [0, PLAT_TOP + 0.55, -3.4];
    const BOOM_TIP = [0, 27.4, -12.8];
    const TRUNK_REAR = [0, 29.2, -7.6];
    const AFRAME_APEX = [0, 26.6, 1.2];

    const BGU = window.ThreeExtras && window.ThreeExtras.BufferGeometryUtils;
    function mergeGeos(list) {
      if (BGU && typeof BGU.mergeGeometries === 'function') {
        const g = BGU.mergeGeometries(list, false);
        if (g) return g;
      }
      return list[0]; // 退化：仅在 BufferGeometryUtils 缺失时发生
    }

    // 在 a→b 之间放一根箱形梁。长度方向沿局部 z，lookAt 让 +z 指向 b；
    // w 是水平宽度，d 是梁所在竖直面内的截面高度。必须在加入父节点之前调用。
    function beam(group, mat, a, b, w, d, shadow) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, d, len), mat);
      m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      m.lookAt(b[0], b[1], b[2]);
      m.castShadow = !!shadow;
      m.receiveShadow = true;
      group.add(m);
      return m;
    }

    // 轨道：三台门机共用一对，沿平台长边方向，铺在平台顶面上
    const railGroup = new THREE.Group();
    railGroup.position.set(290.85, deckY, -54.93);
    railGroup.rotation.y = jettyYaw;
    [-GAUGE / 2, GAUGE / 2].forEach((rz) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(70, 0.16, 0.15), grabMat);
      rail.position.set(0, 0.08, rz);
      rail.receiveShadow = true;
      railGroup.add(rail);
    });
    parent.add(railGroup);

    // 三台门机沿轨道布置：沿船身方向相对船中 -18 / +2 / +22 m（散货船货舱 x∈[-19.8, 25.8]）。
    // 原 255/280/305 是按河岸等距摆的，1# 机落点在货舱外 15 m，2#/3# 落在货堆侧坡外。
    [271.32, 290.84, 310.36].forEach((x, idx) => {
      const z = -50.66 - idx * 4.36;
      const jg = new THREE.Group();
      jg.position.set(x, deckY, z);
      jg.rotation.y = jettyYaw;

      // ---- 门架（不回转）：行走台车 + 门腿 + 上横梁 + 支承圆筒 + 回转支承 ----
      [-BASE / 2, BASE / 2].forEach((lx) => {
        [-GAUGE / 2, GAUGE / 2].forEach((lz) => {
          const bogie = new THREE.Mesh(new THREE.BoxGeometry(3.4, BOGIE_H - 0.16, 1.2), grabMat);
          bogie.position.set(lx, 0.16 + (BOGIE_H - 0.16) / 2, lz);
          bogie.castShadow = true;
          jg.add(bogie);

          const leg = new THREE.Mesh(new THREE.BoxGeometry(LEG_W, LEG_TOP - BOGIE_H, LEG_W), jibRed);
          leg.position.set(lx, BOGIE_H + (LEG_TOP - BOGIE_H) / 2, lz);
          leg.castShadow = true;
          jg.add(leg);
        });
      });

      // 上横梁：两条主梁（沿轨道方向）+ 两条端梁（垂直轨道方向）+ 中央主梁
      [-GAUGE / 2, GAUGE / 2].forEach((lz) => {
        const main = new THREE.Mesh(new THREE.BoxGeometry(BASE + LEG_W, FRAME_H, 1.2), jibRed);
        main.position.set(0, LEG_TOP + FRAME_H / 2, lz);
        main.castShadow = true;
        jg.add(main);
      });
      [-BASE / 2, BASE / 2].forEach((lx) => {
        const end = new THREE.Mesh(new THREE.BoxGeometry(1.2, FRAME_H, GAUGE + LEG_W), jibRed);
        end.position.set(lx, LEG_TOP + FRAME_H / 2, 0);
        end.castShadow = true;
        jg.add(end);
      });
      const centerBeam = new THREE.Mesh(new THREE.BoxGeometry(BASE + LEG_W, FRAME_H, 1.6), jibRed);
      centerBeam.position.set(0, LEG_TOP + FRAME_H / 2, 0);
      jg.add(centerBeam);

      // 支承圆筒：下端插入中央主梁，上端托回转支承
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(DRUM_R, DRUM_R, DRUM_TOP - LEG_TOP - 0.5, 20), jibRed);
      drum.position.y = (DRUM_TOP + LEG_TOP + 0.5) / 2;
      drum.castShadow = true;
      jg.add(drum);

      const bearing = new THREE.Mesh(new THREE.CylinderGeometry(BEARING_R, BEARING_R, BEARING_H, 24), grabMat);
      bearing.position.y = DRUM_TOP + BEARING_H / 2;
      jg.add(bearing);

      // 码头陆侧受料斗：抓斗在回转角 2.05 rad 时落点为门机局部 (-14.19, ·, 7.38)，
      // 受料斗必须放在同一回转半径上，否则抓斗在空气中开斗
      const hopper = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 1.1, 3.6, 8), hopperMat);
      hopper.position.set(-14.2, 2.2, 7.4);
      hopper.castShadow = true;
      jg.add(hopper);

      // ---- 回转上部（随 turretGroup 转动）----
      const turretGroup = new THREE.Group();
      turretGroup.userData.dynamic = true;
      jg.add(turretGroup);

      // 静态上部先放进 upper 再合并，避免 dynamic 子树里的几十个零件各占一次 draw call
      const upper = new THREE.Group();
      turretGroup.add(upper);

      const platform = new THREE.Mesh(new THREE.BoxGeometry(7.6, PLAT_H, 11.0), jibRed);
      platform.position.set(0, PLAT_Y + PLAT_H / 2, 1.3);
      platform.castShadow = true;
      upper.add(platform);

      // 机房
      const house = new THREE.Mesh(new THREE.BoxGeometry(5.4, 4.4, 6.6), jibBlue);
      house.position.set(0, PLAT_TOP + 2.2, 1.6);
      house.castShadow = true;
      upper.add(house);

      // 配重：转台尾部，尾径约 6.8 m
      const counter = new THREE.Mesh(new THREE.BoxGeometry(5.8, 2.6, 1.8), hopperMat);
      counter.position.set(0, PLAT_TOP + 1.3, 5.7);
      counter.castShadow = true;
      upper.add(counter);

      // 司机室：前右侧外挑，能看清泊位装卸
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.3, 2.6), cabMat);
      cab.position.set(3.5, PLAT_TOP + 2.6, -3.6);
      cab.castShadow = true;
      upper.add(cab);
      const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.1, 2.66), glassMat);
      cabGlass.position.set(3.5, PLAT_TOP + 2.95, -3.6);
      upper.add(cabGlass);
      const cabBracket = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.5, 0.6), jibRed);
      cabBracket.position.set(3.0, PLAT_TOP + 0.75, -3.6);
      upper.add(cabBracket);

      // 人字架：前后两条斜腿在顶部交汇，顶部设起升导向滑轮与拉杆铰点
      [-3.0, 3.0].forEach((sx) => {
        beam(upper, jibRed, [sx, PLAT_TOP, -2.2], [sx * 0.3, AFRAME_APEX[1], AFRAME_APEX[2]], 0.7, 0.8, true);
        beam(upper, jibRed, [sx, PLAT_TOP, 5.0], [sx * 0.3, AFRAME_APEX[1], AFRAME_APEX[2]], 0.7, 0.8, true);
      });
      const apexBeam = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 1.1), jibRed);
      apexBeam.position.set(AFRAME_APEX[0], AFRAME_APEX[1], AFRAME_APEX[2]);
      upper.add(apexBeam);
      // 人字架中部平台（变幅齿条机构所在）
      const midPlat = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.2, 3.2), grabMat);
      midPlat.position.set(0, 20.0, 1.4);
      upper.add(midPlat);

      // 臂架：下铰点在前横梁上，上端与象鼻梁铰接
      beam(upper, jibRed, BOOM_FOOT, BOOM_TIP, 1.5, 1.7, true);
      // 象鼻梁：后端接拉杆、中部铰接臂架、前端为吊点，三段构成一个刚性三角
      beam(upper, jibRed, TRUNK_REAR, BOOM_TIP, 1.2, 1.3, true);
      beam(upper, jibRed, BOOM_TIP, [0, tipY, tipZ], 1.2, 1.3, true);
      beam(upper, jibRed, TRUNK_REAR, [0, tipY, tipZ], 0.5, 0.5, false);
      // 刚性大拉杆：人字架顶 → 象鼻梁后端
      [-0.9, 0.9].forEach((sx) => {
        beam(upper, jibRed, [sx, AFRAME_APEX[1], AFRAME_APEX[2]], [sx * 0.6, TRUNK_REAR[1], TRUNK_REAR[2]], 0.28, 0.28, false);
      });
      // 起升钢丝绳：人字架顶滑轮 → 臂头滑轮 → 象鼻梁前端吊点滑轮
      beam(upper, steelCable, [0, AFRAME_APEX[1] + 0.6, AFRAME_APEX[2]], [0, BOOM_TIP[1] + 1.1, BOOM_TIP[2]], 0.1, 0.1, false);
      beam(upper, steelCable, [0, BOOM_TIP[1] + 1.1, BOOM_TIP[2]], [0, tipY + 0.75, tipZ], 0.1, 0.1, false);
      const sheave = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.5, 16), grabMat);
      sheave.rotation.z = Math.PI / 2;
      sheave.position.set(0, tipY, tipZ);
      upper.add(sheave);

      // 转台栏杆
      const railY = PLAT_TOP + 1.1;
      [[-3.7, -4.1, 3.7, -4.1], [3.7, -4.1, 3.7, 6.7], [3.7, 6.7, -3.7, 6.7], [-3.7, 6.7, -3.7, -4.1]].forEach(([x1, z1, x2, z2]) => {
        beam(upper, jibBlue, [x1, railY, z1], [x2, railY, z2], 0.08, 0.08, false);
      });

      window.PortTwin.mergeStatic(upper);

      // 起升钢丝绳：四绳（两起升两开闭）。运动学接口——几何为单位高度、中心在原点，
      // update 里只改 scale.y 和 position.y，所以不能加进 upper 合并。
      const ropeGeos = [];
      [[-0.28, -0.2], [0.28, -0.2], [-0.28, 0.2], [0.28, 0.2]].forEach(([rx, rz]) => {
        const g = new THREE.CylinderGeometry(0.05, 0.05, 1.0, 6);
        g.translate(rx, 0, rz);
        ropeGeos.push(g);
      });
      const rope = new THREE.Mesh(mergeGeos(ropeGeos), steelCable);
      rope.position.set(0, tipY - 5.0, tipZ);
      turretGroup.add(rope);

      // 双瓣抓斗：两瓣绕 x 轴开闭（update 驱动 jawL / jawR 的 rotation.x）。
      // 斗瓣下缘在原点下方 1.22 m；HOLD_DROP 按这个偏移反算货堆入土深度，改斗瓣必须同步改。
      const grab = new THREE.Group();
      grab.position.set(0, tipY - 10.0, tipZ);
      const grabHead = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.8, 1.3), jibRed);
      grabHead.position.y = 0.45;
      grab.add(grabHead);

      const jawL = new THREE.Group();
      const jawR = new THREE.Group();
      [jawL, jawR].forEach((jaw, j) => {
        const s = j === 0 ? -1 : 1;
        // 三段逐段外倾再收口，合成一条弧形斗壳
        const seg1 = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.55, 0.2), grabMat);
        seg1.position.set(0, -0.05, s * 0.3);
        seg1.rotation.x = -s * 0.5;
        const seg2 = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.55, 0.2), grabMat);
        seg2.position.set(0, -0.55, s * 0.58);
        seg2.rotation.x = -s * 0.1;
        const seg3 = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 0.2), grabMat);
        seg3.position.set(0, -0.98, s * 0.5);
        seg3.rotation.x = s * 0.6;
        jaw.add(seg1, seg2, seg3);
        window.PortTwin.mergeStatic(jaw);
        grab.add(jaw);
      });
      turretGroup.add(grab);

      parent.add(jg);
      bulkCranes.push({
        turretGroup,
        rope,
        grab,
        jawL,
        jawR,
        tipY,
        tipZ,
        phase: (idx * 0.34) % 1,
        angle: 0,
        drop: 9.0,
        openFactor: 0,
        parked: false,
      });
    });

    if (registry) {
      registry.bulkCranes = bulkCranes;
      registry.areBulkCranesClear = function () {
        for (let i = 0; i < bulkCranes.length; i++) {
          if (bulkCranes[i].angle < 1.75 || bulkCranes[i].drop > 10.5) return false;
        }
        return true;
      };
    }

    function smoothstep01(t) {
      const c = Math.max(0, Math.min(1, t));
      return c * c * (3 - 2 * c);
    }

    function updateBulkCranes(effDt, eastBulkBerth) {
      if (effDt <= 0) return;
      const shipReady = !eastBulkBerth || eastBulkBerth.isReadyForCranes();
      const SAFE_DROP = 9.0;
      const HOPPER_DROP = 21.8;
      const SLEW_ANGLE = 2.05;

      // 抓斗下放深度跟随货堆顶面：颚口咬入货堆约 0.5 m。
      // 抓斗原点世界 y = deckY + tipY − drop，颚口下缘再低 1.22 m（见抓斗建模）。
      // 原来写死 30.8，按满载货堆算出的颚口落点还悬在堆顶上方 1 m 以上，
      // 卸到后段货堆变低后离得更远，抓斗全程不接触货物。
      const cargoTopY =
        eastBulkBerth && typeof eastBulkBerth.getCargoTopY === 'function'
          ? eastBulkBerth.getCargoTopY()
          : CONFIG.WATER_Y + 2.5;
      const HOLD_DROP = Math.max(26, Math.min(34, deckY + tipY - 1.22 - (cargoTopY - 0.5)));

      // 但时序边界不能跟着货堆走：卸一抓后货堆变低、HOLD_DROP 变大、归一化边界随之前移，
      // 会把刚跨过 dumpAt 的抓斗重新"吞"回边界之前，下一帧再次触发卸料——
      // 实测 4 抓在 0.5 s 内被连锁扣光。故时序按"空舱最深下放"这个常量算，
      // 实际下放深度用锁存的 bc.holdDrop（见下）；峰值速度 1.5×(32.1−9)/segDown = 1.33 m/s 不超限。
      const TIMING_HOLD_DROP = 32.1;

      // 各段时长由「行程 ÷ 实机速度」算得，不写死相位比例：
      // 门座抓斗起重机起升 40–80 m/min（上限 1.33 m/s）、回转 0.8–1.5 rpm（上限 0.157 rad/s）。
      // 段内用 smoothstep01 缓动，其峰值速率是平均的 1.5 倍，所以平均速度取上限的 2/3，峰值才不超上限。
      // 起升段行程按 TIMING_HOLD_DROP 计算，不随货堆高度抖动。
      const HOIST_SPEED = 0.887; // m/s，峰值 1.33 m/s（80 m/min）
      const SLEW_SPEED = 0.1047; // rad/s，峰值 0.157 rad/s ≈ 1.5 rpm
      const DIG_SEC = 1.44; // 抓斗闭合切入货堆
      const DUMP_SEC = 1.44; // 开斗卸料
      const segDown = (TIMING_HOLD_DROP - SAFE_DROP) / HOIST_SPEED;
      const segSlew = SLEW_ANGLE / SLEW_SPEED;
      const segHopper = (HOPPER_DROP - SAFE_DROP) / HOIST_SPEED;
      const cycleSec = segDown * 2 + segHopper * 2 + segSlew * 2 + DIG_SEC + DUMP_SEC;

      // 归一化相位边界
      const b1 = segDown / cycleSec;
      const b2 = (segDown + DIG_SEC) / cycleSec;
      const b3 = (segDown * 2 + DIG_SEC) / cycleSec;
      const b4 = (segDown * 2 + DIG_SEC + segSlew) / cycleSec;
      const b5 = (segDown * 2 + DIG_SEC + segSlew + segHopper) / cycleSec;
      const b6 = (segDown * 2 + DIG_SEC + segSlew + segHopper + DUMP_SEC) / cycleSec;
      const b7 = (segDown * 2 + DIG_SEC + segSlew + segHopper * 2 + DUMP_SEC) / cycleSec;
      const dumpAt = (b5 + b6) / 2; // 开斗卸料段中点

      for (let i = 0; i < bulkCranes.length; i++) {
        const bc = bulkCranes[i];
        if (!shipReady) {
          // 散货船离泊/进港期间：先平滑抬起抓斗至安全高空，再回转停靠至陆侧角度 2.05
          if (bc.drop > SAFE_DROP + 0.05) {
            bc.drop = Math.max(SAFE_DROP, bc.drop - HOIST_SPEED * effDt);
          } else {
            bc.drop = SAFE_DROP;
            bc.angle = Math.min(SLEW_ANGLE, bc.angle + SLEW_SPEED * effDt);
          }
          bc.openFactor = Math.max(0, bc.openFactor - 2.0 * effDt);
          // 停靠态（回转角 2.05、抓斗在安全高度）正好等于"回转返回"段的起点，
          // 从这里恢复循环不会让抓斗瞬移（原写死 0.78 落在旧边界的卸料后提升段，恢复时会跳 12.8 m）
          bc.phase = b7;
        } else {
          const prevP = bc.phase;
          bc.phase = (bc.phase + effDt / cycleSec) % 1.0;
          const p = bc.phase;

          // 货堆顶面在卸料瞬间下跳 0.246 m/抓。若另一台抓斗正处在下放途中，直接改设定值
          // 会让位置单帧跳变（实测折算 6.4 m/s 尖峰）。故只在抓斗停到料斗上方之后
          // （p ≥ b5）锁存下一次下放深度；下放段内设定值恒定，速度曲线不受卸料事件影响。
          if (p >= b5 || typeof bc.holdDrop !== 'number') bc.holdDrop = HOLD_DROP;

          // 跨越 dumpAt 完成一次开斗卸料进受料斗
          if (prevP < dumpAt && p >= dumpAt && eastBulkBerth && typeof eastBulkBerth.onGrabUnloaded === 'function') {
            eastBulkBerth.onGrabUnloaded();
          }

          let angle = 0;
          let drop = SAFE_DROP;
          let openFactor = 0.0;

          if (p < b1) {
            drop = SAFE_DROP + (bc.holdDrop - SAFE_DROP) * smoothstep01(p / b1);
            openFactor = 1.0 - smoothstep01(p / b1) * 0.4;
          } else if (p < b2) {
            drop = bc.holdDrop;
            openFactor = 0.6 * (1.0 - smoothstep01((p - b1) / (b2 - b1)));
          } else if (p < b3) {
            drop = bc.holdDrop - (bc.holdDrop - SAFE_DROP) * smoothstep01((p - b2) / (b3 - b2));
          } else if (p < b4) {
            angle = SLEW_ANGLE * smoothstep01((p - b3) / (b4 - b3));
            drop = SAFE_DROP;
          } else if (p < b5) {
            angle = SLEW_ANGLE;
            drop = SAFE_DROP + (HOPPER_DROP - SAFE_DROP) * smoothstep01((p - b4) / (b5 - b4));
          } else if (p < b6) {
            angle = SLEW_ANGLE;
            drop = HOPPER_DROP;
            openFactor = smoothstep01((p - b5) / (b6 - b5));
          } else if (p < b7) {
            angle = SLEW_ANGLE;
            drop = HOPPER_DROP - (HOPPER_DROP - SAFE_DROP) * smoothstep01((p - b6) / (b7 - b6));
            openFactor = 1.0;
          } else {
            angle = SLEW_ANGLE * (1.0 - smoothstep01((p - b7) / (1.0 - b7)));
            drop = SAFE_DROP;
            openFactor = 1.0;
          }

          bc.angle = angle;
          bc.drop = drop;
          bc.openFactor = openFactor;
        }

        bc.turretGroup.rotation.y = bc.angle;
        const rLen = Math.max(1.5, bc.drop - 0.4);
        bc.rope.scale.y = rLen;
        bc.rope.position.y = bc.tipY - rLen * 0.5;
        bc.grab.position.y = bc.tipY - bc.drop;
        bc.jawL.rotation.x = 0.12 + bc.openFactor * 0.42;
        bc.jawR.rotation.x = -(0.12 + bc.openFactor * 0.42);
      }
    }

    const eastLand = new THREE.Mesh(new THREE.BoxGeometry(118, 7.4, 204), sideMat);
    eastLand.position.set(270, deckY - 3.7 - 0.02, 114);
    eastLand.receiveShadow = true;
    parent.add(eastLand);

    // 东区陆域顶面改用与主堆场一致的风化混凝土 PBR + 低频顶点色（X ∈ [212, 329] 无缝衔接主堆场）
    const eastLandMat = makeSurfaceMaterial(THREE, concretePBR, {
      repeat: [117 / M, 204 / M],
      color: 0xaeafab,
      roughness: 0.94,
      normalScale: 0.9,
      vertexColors: true,
    });
    const eastTopGeo = new THREE.PlaneGeometry(117, 204, 24, 32);
    const eastPos = eastTopGeo.attributes.position;
    const eastColors = new Float32Array(eastPos.count * 3);
    for (let i = 0; i < eastPos.count; i++) {
      const vx = eastPos.getX(i);
      const vz = eastPos.getY(i);
      const t = 0.5 + 0.5 * Math.sin(vx * 0.031 + Math.cos(vz * 0.017) * 2.1);
      const u = 0.5 + 0.5 * Math.sin(vz * 0.009 - vx * 0.006);
      const shade = 0.9 + 0.07 * t + 0.05 * u;
      eastColors[i * 3] = shade * 1.01;
      eastColors[i * 3 + 1] = shade;
      eastColors[i * 3 + 2] = shade * 0.96;
    }
    eastTopGeo.setAttribute('color', new THREE.BufferAttribute(eastColors, 3));
    const eastLandTop = new THREE.Mesh(eastTopGeo, eastLandMat);
    eastLandTop.rotation.x = -Math.PI / 2;
    eastLandTop.position.set(270.5, deckY, 114);
    eastLandTop.receiveShadow = true;
    parent.add(eastLandTop);

    const siloBodyMat = new THREE.MeshStandardMaterial({ color: 0xe3e8ee, roughness: 0.48, metalness: 0.2 });
    const siloTopMat = new THREE.MeshStandardMaterial({ color: 0x2f6396, roughness: 0.45, metalness: 0.25 });

    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 3; c++) {
        const sx = 266 + c * 17;
        const sz = 44 + r * 18;
        const silo = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 6.8, 28, 22), siloBodyMat);
        silo.position.set(sx, deckY + 14, sz);
        silo.castShadow = true;
        silo.receiveShadow = true;
        parent.add(silo);

        const cap = new THREE.Mesh(new THREE.CylinderGeometry(7.05, 7.05, 3.0, 22), siloTopMat);
        cap.position.set(sx, deckY + 29.4, sz);
        parent.add(cap);

        const cone = new THREE.Mesh(new THREE.ConeGeometry(7.05, 3.2, 22), siloBodyMat);
        cone.position.set(sx, deckY + 32.5, sz);
        parent.add(cone);
      }
    }

    const conveyor = new THREE.Mesh(new THREE.BoxGeometry(46, 3.2, 4.2), siloTopMat);
    conveyor.position.set(283, deckY + 34.4, 53);
    conveyor.castShadow = true;
    parent.add(conveyor);

    function makeSafeShedTex(w, h, drawFn, repeatX = 1, repeatY = 1) {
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

    function buildEastBulkWarehouse() {
      const shedGrp = new THREE.Group();
      shedGrp.name = 'EastBulkWarehouse';
      shedGrp.position.set(284, deckY, 134);
      parent.add(shedGrp);

      function addShedBox(w, h, d, x, y, z, mat, cast = true) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z);
        m.castShadow = cast;
        m.receiveShadow = true;
        shedGrp.add(m);
        return m;
      }

      // 1. 程序化工业纹理（无 2D 上下文时自动降级为纯色材质）
      const shedCladTex = makeSafeShedTex(256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#dce4ec';
        ctx.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 16) {
          ctx.fillStyle = '#eef3f8';
          ctx.fillRect(x, 0, 5, h);
          ctx.fillStyle = '#b9c4d1';
          ctx.fillRect(x + 8, 0, 4, h);
        }
        ctx.fillStyle = 'rgba(72, 86, 102, 0.24)';
        ctx.fillRect(0, 126, w, 3);
        ctx.fillRect(0, 248, w, 8);
      }, 8, 1);

      const shutterTex = makeSafeShedTex(128, 128, (ctx, w, h) => {
        ctx.fillStyle = '#4f5a66';
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h - 14; y += 8) {
          ctx.fillStyle = '#626f7d';
          ctx.fillRect(0, y, w, 4);
          ctx.fillStyle = '#333b44';
          ctx.fillRect(0, y + 4, w, 2);
        }
        ctx.fillStyle = '#eab308';
        ctx.fillRect(0, h - 12, w, 12);
        ctx.fillStyle = '#1b1f24';
        for (let x = -16; x < w + 16; x += 24) {
          ctx.beginPath();
          ctx.moveTo(x, h);
          ctx.lineTo(x + 10, h);
          ctx.lineTo(x + 18, h - 12);
          ctx.lineTo(x + 8, h - 12);
          ctx.closePath();
          ctx.fill();
        }
      });

      const shedSignTex = makeSafeShedTex(1024, 128, (ctx, w, h) => {
        ctx.fillStyle = '#1e4f82';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#eab308';
        ctx.fillRect(0, 8, w, 6);
        ctx.fillStyle = '#113459';
        ctx.fillRect(0, h - 12, w, 12);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 38px "Microsoft YaHei", "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('1# 封闭散货环保库   |   BULK CARGO WAREHOUSE', w * 0.5, 64);
      });

      const shedLouverTex = makeSafeShedTex(128, 128, (ctx, w, h) => {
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

      const dadoMat = new THREE.MeshStandardMaterial({ color: 0x8a9096, roughness: 0.9, metalness: 0.04 });
      const shedCladMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        map: shedCladTex || null,
        roughness: 0.52,
        metalness: 0.22,
      });
      const shedGableMat = new THREE.MeshStandardMaterial({ color: 0xd9e1ea, roughness: 0.54, metalness: 0.2 });
      const shedRoofMat = new THREE.MeshStandardMaterial({ color: 0x55687c, roughness: 0.44, metalness: 0.34 });
      const shedSteelMat = new THREE.MeshStandardMaterial({ color: 0x34404d, roughness: 0.42, metalness: 0.68 });
      const shedBlueMat = new THREE.MeshStandardMaterial({ color: 0x24598c, roughness: 0.44, metalness: 0.24 });
      const shedSignMat = new THREE.MeshStandardMaterial({
        color: shedSignTex ? 0xffffff : 0x24598c,
        map: shedSignTex || null,
        roughness: 0.42,
        metalness: 0.22,
      });
      const shutterMat = new THREE.MeshStandardMaterial({
        color: shutterTex ? 0xffffff : 0x525d69,
        map: shutterTex || null,
        roughness: 0.48,
        metalness: 0.45,
      });
      const shedLouverMat = new THREE.MeshStandardMaterial({
        color: shedLouverTex ? 0xffffff : 0x3b444f,
        map: shedLouverTex || null,
        roughness: 0.55,
        metalness: 0.45,
      });
      const shedYellowMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.42, metalness: 0.18 });
      const skylightMat = new THREE.MeshStandardMaterial({
        color: 0x9ab8d0,
        roughness: 0.3,
        metalness: 0.15,
        emissive: 0xffd79b,
        emissiveIntensity: 0.0,
      });
      const shedGlassMat = new THREE.MeshStandardMaterial({
        color: 0x20466b,
        roughness: 0.14,
        metalness: 0.8,
        emissive: 0xffd796,
        emissiveIntensity: 0.0,
      });
      const dockLightMat = new THREE.MeshStandardMaterial({
        color: 0xfff3d4,
        emissive: 0xffdf9a,
        emissiveIntensity: 0.25,
        roughness: 0.25,
      });
      if (registry && Array.isArray(registry.nightEmissives)) {
        registry.nightEmissives.push(
          { mat: shedGlassMat, dayIntensity: 0.0, nightIntensity: 0.72 },
          { mat: skylightMat, dayIntensity: 0.0, nightIntensity: 0.25 },
          { mat: dockLightMat, dayIntensity: 0.25, nightIntensity: 1.6 }
        );
      }

      // 2. 下部钢筋混凝土防撞挡料墙 (y=0..2.8m) + 附墙柱墩 + 西侧装车地面引导标线
      addShedBox(42.3, 2.8, 54.3, 0, 1.4, 0, dadoMat);
      addShedBox(42.6, 0.22, 54.6, 0, 2.85, 0, shedSteelMat, false);

      const gridZ = [-27, -18, -9, 0, 9, 18, 27];
      gridZ.forEach((gz) => {
        // 东侧全 7 跨柱墩与钢柱；西侧避让 Z=0 中门，用 ±3.5 门柱代替
        addShedBox(0.55, 2.85, 0.75, 21.15, 1.425, gz, dadoMat, false);
        addShedBox(0.45, 8.85, 0.55, 21.12, 7.2, gz, shedSteelMat);
        addShedBox(0.16, 11.4, 0.16, 21.38, 5.7, gz + 0.42, shedSteelMat, false); // 雨水管

        if (gz !== 0) {
          addShedBox(0.55, 2.85, 0.75, -21.15, 1.425, gz, dadoMat, false);
          addShedBox(0.45, 8.85, 0.55, -21.12, 7.2, gz, shedSteelMat);
          addShedBox(0.16, 11.4, 0.16, -21.38, 5.7, gz - 0.42, shedSteelMat, false);
        }
      });
      [-3.5, 3.5].forEach((mz) => {
        addShedBox(0.5, 2.85, 0.65, -21.15, 1.425, mz, dadoMat, false);
        addShedBox(0.42, 8.85, 0.5, -21.12, 7.2, mz, shedSteelMat);
      });

      // 3. 上部压型彩钢墙体 (y=2.8..11.6m) + 高窗采光带 + 檐口蓝腰带与西立面大牌
      addShedBox(42.0, 8.8, 54.0, 0, 7.2, 0, shedCladMat);
      addShedBox(42.6, 1.0, 54.6, 0, 11.1, 0, shedBlueMat, false);
      // 西立面面向主堆场与廊道的标识长牌 (X=-21.34)
      addShedBox(0.14, 1.04, 34.0, -21.34, 11.1, 0, shedSignMat, false);

      // 东西两侧 & 南山墙高窗采光带 (y=8.4..10.1m)
      [-21.05, 21.05].forEach((wx) => {
        addShedBox(0.18, 1.65, 50.4, wx, 9.25, 0, shedGlassMat, false);
        addShedBox(0.26, 0.14, 51.0, wx, 8.4, 0, shedSteelMat, false);
        addShedBox(0.26, 0.14, 51.0, wx, 10.1, 0, shedSteelMat, false);
      });
      addShedBox(36.0, 1.65, 0.18, 0, 9.25, 27.05, shedGlassMat, false);
      addShedBox(36.6, 0.14, 0.26, 0, 8.4, 27.05, shedSteelMat, false);
      addShedBox(36.6, 0.14, 0.26, 0, 10.1, 27.05, shedSteelMat, false);

      // 南北山墙工业排风百叶（北墙 X=-12/+1 避让 X=+16 南斜栈桥）
      [-12, 1].forEach((bx) => {
        addShedBox(4.8, 2.2, 0.24, bx, 6.7, -27.06, shedLouverMat, false);
      });
      [-11, 11].forEach((bx) => {
        addShedBox(4.8, 2.2, 0.24, bx, 6.7, 27.06, shedLouverMat, false);
      });

      // 4. 西立面 3 座散货装车卷帘门 + 悬挑雨棚 + 防撞柱 + 地面车位框线 (X=-21)
      [-13.5, 0, 13.5].forEach((dz) => {
        // 深钢门套 + 卷帘门扇
        addShedBox(0.36, 5.65, 6.5, -21.16, 2.825, dz, shedSteelMat, false);
        addShedBox(0.24, 5.4, 6.0, -21.2, 2.7, dz, shutterMat, false);
        // 门楣悬挑雨棚 + 斜拉钢拉杆
        const canopy = addShedBox(2.6, 0.18, 6.8, -22.5, 5.72, dz, shedBlueMat);
        canopy.rotation.z = 0.12;
        [-2.8, 2.8].forEach((rodZ) => {
          const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.9, 6), shedSteelMat);
          rod.position.set(-22.2, 6.65, dz + rodZ);
          rod.rotation.z = -0.78;
          shedGrp.add(rod);
        });
        // 防爆投光灯 + 两侧安全黄防撞柱
        addShedBox(0.28, 0.22, 1.1, -21.4, 6.08, dz, dockLightMat, false);
        [-3.45, 3.45].forEach((bz) => {
          const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.35, 10), shedYellowMat);
          bollard.position.set(-21.9, 0.675, dz + bz);
          shedGrp.add(bollard);
        });
        // 门前西侧地坪黄色装车停靠标线 (X ∈ [-28, -22])
        [-3.1, 3.1].forEach((lz) => {
          addShedBox(6.2, 0.03, 0.18, -24.8, 0.02, dz + lz, shedYellowMat, false);
        });
        addShedBox(0.18, 0.03, 6.38, -27.8, 0.02, dz, shedYellowMat, false);
      });

      // 西北角人员检修安全门与抑尘控制箱
      addShedBox(0.24, 2.5, 1.5, -21.22, 1.25, -22.5, shedYellowMat, false);
      addShedBox(1.1, 0.1, 2.0, -21.75, 2.65, -22.5, shedBlueMat, false).rotation.z = 0.16;
      addShedBox(0.55, 1.6, 1.1, -21.45, 0.8, -20.2, dadoMat);

      // 5. 双坡大跨度钢屋面 + 三角山墙 + 通长屋脊通风气楼
      const roofAngle = Math.atan2(5.2, 21.8);
      [-1, 1].forEach((side) => {
        const slope = new THREE.Group();
        slope.position.set(side * 10.9, 14.2, 0);
        slope.rotation.z = -side * roofAngle;
        shedGrp.add(slope);

        const slab = new THREE.Mesh(new THREE.BoxGeometry(22.7, 0.24, 55.4), shedRoofMat);
        slab.castShadow = true;
        slab.receiveShadow = true;
        slope.add(slab);

        gridZ.forEach((gz) => {
          const seam = new THREE.Mesh(new THREE.BoxGeometry(22.7, 0.18, 0.12), shedSteelMat);
          seam.position.set(0, 0.16, gz);
          slope.add(seam);
        });
        [-13.5, 13.5].forEach((lz) => {
          const sky = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.06, 2.4), skylightMat);
          sky.position.set(0, 0.13, lz);
          slope.add(sky);
        });
      });

      // 南北三角山墙封板 (ExtrudeGeometry)
      const gableShape = new THREE.Shape();
      gableShape.moveTo(-21.1, 11.55);
      gableShape.lineTo(21.1, 11.55);
      gableShape.lineTo(0, 16.8);
      gableShape.closePath();
      const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.42, bevelEnabled: false });
      gableGeo.translate(0, 0, -0.21);
      [-26.8, 26.8].forEach((gz) => {
        const gMesh = new THREE.Mesh(gableGeo, shedGableMat);
        gMesh.position.set(0, 0, gz);
        gMesh.castShadow = true;
        gMesh.receiveShadow = true;
        shedGrp.add(gMesh);
      });

      // 通长屋脊通风气楼 (Z ∈ [-21, +21], 宽 4.6m, y=16.7..18.6m)
      addShedBox(4.8, 0.26, 42.6, 0, 16.82, 0, shedSteelMat, false);
      [-2.15, 2.15].forEach((lx) => {
        addShedBox(0.24, 1.65, 42.0, lx, 17.7, 0, shedLouverMat);
      });
      [-21.0, 21.0].forEach((ez) => {
        addShedBox(4.6, 1.65, 0.24, 0, 17.7, ez, shedBlueMat, false);
      });
      [-1.25, 1.25].forEach((cx) => {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.2, 43.0), shedRoofMat);
        cap.position.set(cx, 18.72, 0);
        cap.rotation.z = cx < 0 ? 0.22 : -0.22;
        cap.castShadow = true;
        shedGrp.add(cap);
      });
      [-15, -5, 5, 15].forEach((vz) => {
        const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.7, 10), shedSteelMat);
        vent.position.set(0, 19.25, vz);
        shedGrp.add(vent);
      });

      // 东南角屋顶检修垂直护笼爬梯
      [-0.25, 0.25].forEach((lz) => {
        addShedBox(0.08, 11.4, 0.08, 21.35, 5.8, 24.5 + lz, shedYellowMat, false);
      });
      const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 8.6, 8), shedYellowMat);
      cage.position.set(21.45, 7.2, 24.5);
      shedGrp.add(cage);
    }

    buildEastBulkWarehouse();

    return updateBulkCranes;
  }

  /**
   * 蓝色光伏 CFS 仓库、玻璃幕墙调度中心、智慧卡口与带体积光锥的高杆灯塔
   */
  function buildPortBuildingsAndLights(parent, CONFIG, Textures, registry) {
    const THREE = window.THREE;
    const deckY = CONFIG.DECK_Y;

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xd9dee3, roughness: 0.66 });
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x627080, roughness: 0.52, metalness: 0.38 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x1c4670,
      roughness: 0.08,
      metalness: 0.9,
      emissive: 0xffe2a8,
      emissiveIntensity: 0.0,
    });
    const solarRoofMat = new THREE.MeshStandardMaterial({
      map: Textures.createSolarRoofTexture(),
      color: 0xb9c0c8,
      roughness: 0.62,
      metalness: 0.12,
    });
    if (registry) {
      registry.nightEmissives.push({ mat: glassMat, dayIntensity: 0.0, nightIntensity: 0.95 });
    }

    const warehouses = [
      { x: -34, z: 146, w: 26, h: 10.5, d: 54 },
      // 2# 仓库原 z=196（墙体 182–210）压占 z=182 横向干道（176.1–187.9）南侧 5.9 m。
      // 路缘 187.9 到海关围栏基座 215.32 只有 27.4 m，28 m 进深 + 1.4 m 屋檐放不下，
      // 故进深缩到 25 m、中心移到 201.4：墙体 188.9–213.9（北墙离路缘 1.0 m），
      // 屋檐 188.2–214.6（北檐离路缘 0.3 m、南檐离围栏 0.72 m），全部退出路面。
      { x: -34, z: 201.4, w: 26, h: 10.5, d: 25 },
    ];
    warehouses.forEach((wh) => {
      const body = new THREE.Mesh(new THREE.BoxGeometry(wh.w, wh.h, wh.d), wallMat);
      body.position.set(wh.x, deckY + wh.h * 0.5, wh.z);
      body.castShadow = true;
      body.receiveShadow = true;
      parent.add(body);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(wh.w + 1.4, 1.0, wh.d + 1.4), solarRoofMat);
      roof.position.set(wh.x, deckY + wh.h + 0.5, wh.z);
      roof.castShadow = true;
      parent.add(roof);

      for (let dz = -wh.d * 0.36; dz <= wh.d * 0.36; dz += 9) {
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.4, 4.2), doorMat);
        door.position.set(wh.x + wh.w * 0.5 + 0.1, deckY + 2.2, wh.z + dz);
        parent.add(door);
      }
    });

    const hqGroup = new THREE.Group();
    hqGroup.position.set(-196, deckY, 198);
    const hqBase = new THREE.Mesh(new THREE.BoxGeometry(28, 15, 16), wallMat);
    hqBase.position.y = 7.5;
    hqBase.castShadow = true;
    hqBase.receiveShadow = true;
    hqGroup.add(hqBase);

    const hqGlass = new THREE.Mesh(new THREE.BoxGeometry(26.2, 11.5, 16.5), glassMat);
    hqGlass.position.y = 8.4;
    hqGroup.add(hqGlass);

    const hqTop = new THREE.Mesh(new THREE.BoxGeometry(22, 3.6, 12), wallMat);
    hqTop.position.y = 16.8;
    hqTop.castShadow = true;
    hqGroup.add(hqTop);
    parent.add(hqGroup);

    const gateGroup = new THREE.Group();
    gateGroup.position.set(45, deckY, 204);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2a5f95, roughness: 0.45, metalness: 0.2 });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(46, 1.8, 12.5), canopyMat);
    canopy.position.y = 8.4;
    canopy.castShadow = true;
    gateGroup.add(canopy);

    for (let gx = -18; gx <= 18; gx += 9) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 8.2, 2.4), wallMat);
      pillar.position.set(gx, 4.1, 0);
      pillar.castShadow = true;
      gateGroup.add(pillar);
    }
    parent.add(gateGroup);

    // 体积光锥材质（柔和渐变圆锥，日落/夜景自动点亮）
    const coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xffdca0) },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec3 vd = normalize(vViewPos);
          // 锥面正对视线处（锥体中心）最厚，轮廓边缘趋近于 0，避免出现硬边实心三角形
          float shell = pow(abs(dot(normalize(vNormal), vd)), 1.8);
          // 沿锥高：灯头（vUv.y = 1）最亮，向地面平滑衰减到 0
          float hFade = smoothstep(0.0, 0.95, vUv.y);
          // 贴近灯头的一小段再收一点，避免顶点处出现亮点硬边
          float tipFade = 1.0 - smoothstep(0.9, 1.0, vUv.y);
          float alpha = shell * hFade * tipFade * 0.13;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });

    const mastMat = new THREE.MeshStandardMaterial({ color: 0xd9e0e7, roughness: 0.4, metalness: 0.62 });
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d1,
      emissive: 0xffd27d,
      emissiveIntensity: 0.0,
      roughness: 0.2,
    });
    if (registry) {
      registry.nightEmissives.push({ mat: lampMat, dayIntensity: 0.0, nightIntensity: 3.0 });
    }
    const glowTex = Textures.createGlowTexture();
    const glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffdea0,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const mastPositions = [
      [-190, -40],
      [-115, -40],
      [-38, -40],
      [48, -40],
      [135, -40],
      [196, -40],
      // 堆场 12 座高杆灯原先立在 4 条引桥干道（x=-155/-55/45/155）与 3 条横向干道
      // （z=19/98/182）的 12 个路口内，灯杆基础半径 0.36 m 位于行车道内。
      // 移到路缘外：x 偏出引桥干道中心 7.2 m（干道半宽 5.9 m），z 偏出横向干道南缘 0.6 m。
      // x=-55 那一列取路西侧（-62.2）而非东侧（-47.8）：
      // 东侧在 z=188.5 会穿透 2# 仓库屋檐（屋檐条 x 自 -47.7 起），
      // 在 z=104.5 会落在哨兵测点 (-47.5, 105.5) 的地标环内。
      [-147.8, 25.5],
      [-62.2, 25.5],
      [52.2, 25.5],
      [162.2, 25.5],
      [-147.8, 104.5],
      [-62.2, 104.5],
      [52.2, 104.5],
      [162.2, 104.5],
      [-147.8, 188.5],
      [-62.2, 188.5],
      [52.2, 188.5],
      [162.2, 188.5],
    ];

    // 夜间点光源单独成组：白天整组不可见，three.js 便不会把它们计入逐片元光照循环
    const nightLightGroup = new THREE.Group();
    nightLightGroup.name = 'NightPointLights';
    nightLightGroup.visible = false;
    parent.add(nightLightGroup);
    if (registry) {
      registry.nightLightGroups = registry.nightLightGroups || [];
      registry.nightLightGroups.push(nightLightGroup);
    }

    mastPositions.forEach(([mx, mz], idx) => {
      const isPierPole = mz < 0;
      const height = isPierPole ? 18 : 29;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.36, height, 8), mastMat);
      pole.position.set(mx, deckY + height * 0.5, mz);
      pole.castShadow = !isPierPole;
      parent.add(pole);

      const head = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.55, 1.6), lampMat);
      head.position.set(mx, deckY + height, mz);
      parent.add(head);

      const sprite = new THREE.Sprite(glowMat);
      sprite.position.set(mx, deckY + height + 0.5, mz);
      sprite.scale.set(isPierPole ? 12 : 18, isPierPole ? 12 : 18, 1);
      sprite.visible = false;
      parent.add(sprite);

      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(isPierPole ? 9 : 14, height - 1, 16, 1, true),
        coneMat
      );
      cone.position.set(mx, deckY + (height - 1) * 0.5, mz);
      cone.visible = false;
      parent.add(cone);

      if (registry) {
        registry.nightSprites.push(sprite);
        registry.volumetricCones.push(cone);
      }

      // 每根灯杆都挂一盏真实点光源：原先只有 4 根有，其余 14 根只有光晕和光锥，地面不亮
      if (registry) {
        const pl = new THREE.PointLight(0xffd799, 0, 150, 1.3);
        pl.position.set(mx, deckY + height - 1, mz);
        pl.userData.nightIntensity = isPierPole ? 38 : 62;
        nightLightGroup.add(pl);
        registry.nightLights.push(pl);
      }
    });
  }

  /**
   * 长江南岸后方陆域、港区围栏、港前卡口广场、四车道疏港大道与东西疏港快速路
   */
  function buildHinterlandAndAccessRoad(parent, CONFIG, Textures, sideMat, _roadTex, registry) {
    const THREE = window.THREE;
    const deckY = CONFIG.DECK_Y;

    const grp = new THREE.Group();
    grp.name = 'SouthHinterlandAndRoad';
    parent.add(grp);

    const grassBaseTex = Textures && typeof Textures.createGrassEmbankmentTexture === 'function'
      ? Textures.createGrassEmbankmentTexture()
      : null;
    function cloneGrassMat(repX, repY, colorHex = 0x9aa48a) {
      let map = null;
      if (grassBaseTex) {
        map = grassBaseTex.clone();
        map.wrapS = THREE.RepeatWrapping;
        map.wrapT = THREE.RepeatWrapping;
        map.repeat.set(repX, repY);
        map.needsUpdate = true;
      }
      return new THREE.MeshStandardMaterial({
        map: map || null,
        color: colorHex,
        roughness: 0.96,
        metalness: 0.02,
      });
    }

    const landH = 7.2;
    const landCenterY = deckY - 0.08 - landH * 0.5;
    const southLandMat = cloneGrassMat(180, 48, 0x96a187);
    const wingLandMat = cloneGrassMat(80, 10, 0x9aa58b);
    const slopeBankMat = cloneGrassMat(90, 2, 0xa8af99);

    function addLandBox(w, d, x, z, mat) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, landH, d), mat);
      m.position.set(x, landCenterY, z);
      m.receiveShadow = true;
      grp.add(m);
    }

    // 1. 南岸广阔后方陆域 (X ∈ [-2400, 2400], Z ∈ [216, 1400]) 与东西两翼延续陆岸
    addLandBox(4800, 1184, 0, 808, southLandMat);
    addLandBox(2184, 204, -1308, 114, wingLandMat);
    addLandBox(2071, 204, 1364.5, 114, wingLandMat);

    // 东西两翼沿江缓坡草岸 (Z ∈ [-12, 12]，避开 [-216, 329] 港区岸线)
    [
      { x: -1308, w: 2184 },
      { x: 1364.5, w: 2071 },
    ].forEach((b) => {
      const bank = new THREE.Mesh(new THREE.BoxGeometry(b.w, 1.8, 36), slopeBankMat);
      bank.position.set(b.x, 2.2, -5.0);
      bank.rotation.x = -0.085;
      bank.receiveShadow = true;
      grp.add(bank);
    });

    // 2. 港区南边界海关监管围栏 (Z = 215.5，让开卡口通道 X ∈ [19, 71])
    const fenceBaseMat = new THREE.MeshStandardMaterial({ color: 0x7d848c, roughness: 0.88 });
    const fenceSteelMat = new THREE.MeshStandardMaterial({ color: 0x2d3748, roughness: 0.48, metalness: 0.65 });
    [
      { x1: -214, x2: 19 },
      { x1: 71, x2: 326 },
    ].forEach((seg) => {
      const len = seg.x2 - seg.x1;
      const cx = (seg.x1 + seg.x2) * 0.5;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(len, 0.55, 0.36), fenceBaseMat);
      plinth.position.set(cx, deckY + 0.275, 215.5);
      grp.add(plinth);
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.14), fenceSteelMat);
      topRail.position.set(cx, deckY + 2.1, 215.5);
      grp.add(topRail);
      const midRail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.12), fenceSteelMat);
      midRail.position.set(cx, deckY + 1.35, 215.5);
      grp.add(midRail);
      for (let px = seg.x1; px <= seg.x2; px += 8) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.75, 0.14), fenceSteelMat);
        post.position.set(px, deckY + 1.35, 215.5);
        grp.add(post);
      }
    });

    // 3. 港前卡口广场、四车道疏港大道与东西疏港快速路
    const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x3b414a, roughness: 0.86, metalness: 0.04 });
    const whiteMarkMat = new THREE.MeshBasicMaterial({ color: 0xe8edf2 });
    const yellowMarkMat = new THREE.MeshBasicMaterial({ color: 0xf2b824 });
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x9aa2ab, roughness: 0.86 });
    const guardrailMat = new THREE.MeshStandardMaterial({ color: 0xb8c2cc, roughness: 0.4, metalness: 0.72 });
    const medianMat = cloneGrassMat(2, 16, 0x4f783e);

    function addRoadSurf(w, d, x, y, z, mat) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, z);
      m.receiveShadow = true;
      grp.add(m);
      return m;
    }

    // 港前卡口沥青广场 (X ∈ [22, 68], Z ∈ [188, 242])
    addRoadSurf(46, 54, 45, deckY + 0.024, 215, asphaltMat);
    // 5 座卡口柱脚混凝土安全岛 (X = 27, 36, 45, 54, 63)
    [-18, -9, 0, 9, 18].forEach((gx) => {
      const island = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.18, 15.0), curbMat);
      island.position.set(45 + gx, deckY + 0.09, 202);
      island.receiveShadow = true;
      grp.add(island);
    });
    // 卡口广场车道分界线、中央双黄实线、停止线与进出地面箭头
    addRoadSurf(0.18, 52, 44.75, deckY + 0.032, 215, yellowMarkMat);
    addRoadSurf(0.18, 52, 45.25, deckY + 0.032, 215, yellowMarkMat);
    [27, 63].forEach((bx) => addRoadSurf(0.18, 52, bx, deckY + 0.032, 215, whiteMarkMat));
    [36, 54].forEach((lx) => {
      for (let z = 191; z <= 239; z += 7) {
        addRoadSurf(0.16, 3.2, lx, deckY + 0.032, z, whiteMarkMat);
      }
    });
    // 闸前停止线 & 进出方向箭头
    addRoadSurf(16.0, 0.35, 53.5, deckY + 0.033, 211.5, whiteMarkMat);
    addRoadSurf(16.0, 0.35, 36.5, deckY + 0.033, 193.5, whiteMarkMat);
    function addLaneArrow(ax, az, dirZ) {
      addRoadSurf(0.32, 3.4, ax, deckY + 0.033, az, whiteMarkMat);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.35, 3), whiteMarkMat);
      tip.rotation.x = dirZ > 0 ? Math.PI / 2 : -Math.PI / 2;
      tip.scale.set(1, 1, 0.05);
      tip.position.set(ax, deckY + 0.036, az + dirZ * 2.1);
      grp.add(tip);
    }
    [49.5, 58.5].forEach((ax) => addLaneArrow(ax, 224, -1));
    [31.5, 40.5].forEach((ax) => addLaneArrow(ax, 224, 1));

    // 南北四车道疏港大道 (X = 45, Z ∈ [242, 412], 宽 24m -> X ∈ [33, 57])
    addRoadSurf(24, 170, 45, deckY + 0.028, 327, asphaltMat);
    // 中央绿化隔离带 (Z ∈ [250, 384]) + 两侧路缘石 + 护栏
    const median = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.28, 134), medianMat);
    median.position.set(45, deckY + 0.14, 317);
    median.receiveShadow = true;
    grp.add(median);
    addRoadSurf(0.18, 146, 44.75, deckY + 0.034, 315, yellowMarkMat);
    addRoadSurf(0.18, 146, 45.25, deckY + 0.034, 315, yellowMarkMat);
    [33.3, 56.7].forEach((ex) => {
      addRoadSurf(0.18, 146, ex, deckY + 0.034, 315, whiteMarkMat);
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 146), curbMat);
      curb.position.set(ex + (ex < 45 ? -0.45 : 0.45), deckY + 0.12, 315);
      grp.add(curb);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 146), guardrailMat);
      rail.position.set(ex + (ex < 45 ? -0.85 : 0.85), deckY + 0.65, 315);
      grp.add(rail);
    });
    [39.2, 50.8].forEach((lx) => {
      for (let z = 246; z <= 382; z += 8) {
        addRoadSurf(0.16, 3.6, lx, deckY + 0.034, z, whiteMarkMat);
      }
    });

    // 东西疏港快速路 (Z = 400, X ∈ [-900, 900], 宽 24m -> Z ∈ [388, 412])
    addRoadSurf(1800, 24, 0, deckY + 0.03, 400, asphaltMat);
    // 十字/T 口东西侧分道双黄实线（避开 X ∈ [33, 57] 路口区）
    [
      { x1: -900, x2: 33 },
      { x1: 57, x2: 900 },
    ].forEach((seg) => {
      const len = seg.x2 - seg.x1;
      const cx = (seg.x1 + seg.x2) * 0.5;
      addRoadSurf(len, 0.18, cx, deckY + 0.036, 399.75, yellowMarkMat);
      addRoadSurf(len, 0.18, cx, deckY + 0.036, 400.25, yellowMarkMat);
      [388.3, 411.7].forEach((ez) => addRoadSurf(len, 0.18, cx, deckY + 0.036, ez, whiteMarkMat));
      for (let dx = seg.x1 + 8; dx < seg.x2 - 6; dx += 14) {
        addRoadSurf(5.5, 0.16, dx, deckY + 0.036, 394.2, whiteMarkMat);
        addRoadSurf(5.5, 0.16, dx, deckY + 0.036, 405.8, whiteMarkMat);
      }
      // 东西快速路波形护栏（北侧避开路口 X ∈ [33, 57]，南侧连续到 [-900, 900]）
      const northRail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.28, 0.12), guardrailMat);
      northRail.position.set(cx, deckY + 0.65, 387.4);
      grp.add(northRail);
    });
    const southRail = new THREE.Mesh(new THREE.BoxGeometry(1800, 0.28, 0.12), guardrailMat);
    southRail.position.set(0, deckY + 0.65, 412.6);
    grp.add(southRail);

    // 4. 门架式高速指路牌 (Z = 274，位于闸口机位 Z=250 后方)
    const signFrameMat = guardrailMat;
    [32.2, 57.8].forEach((px) => {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 8.6, 10), signFrameMat);
      leg.position.set(px, deckY + 4.3, 274);
      leg.castShadow = true;
      grp.add(leg);
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(27.2, 0.45, 0.45), signFrameMat);
    beam.position.set(45, deckY + 8.1, 274);
    grp.add(beam);

    let gantryTex = null;
    if (typeof document !== 'undefined' && document.createElement) {
      const c = document.createElement('canvas');
      if (c && typeof c.getContext === 'function') {
        c.width = 1024;
        c.height = 192;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#0c5c3a';
          ctx.fillRect(0, 0, 1024, 192);
          ctx.strokeStyle = '#f8fafc';
          ctx.lineWidth = 8;
          ctx.strokeRect(10, 10, 1004, 172);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 52px "Microsoft YaHei", "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('阳逻港智慧卡口 ↑     |     疏港快速路 ↓', 512, 74);
          ctx.fillStyle = '#fde047';
          ctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
          ctx.fillText('YANGLUO SMART GATE 30m     ·     PORT EXPRESSWAY', 512, 138);
          gantryTex = new THREE.CanvasTexture(c);
          gantryTex.colorSpace = THREE.SRGBColorSpace;
          gantryTex.anisotropy = 4;
        }
      }
    }
    const gantrySignMat = new THREE.MeshStandardMaterial({
      color: gantryTex ? 0xffffff : 0x0c5c3a,
      map: gantryTex || null,
      roughness: 0.45,
      metalness: 0.12,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(19.5, 3.2, 0.25), gantrySignMat);
    signBoard.position.set(45, deckY + 8.3, 274);
    grp.add(signBoard);

    // 5. 疏港大道与快速路路灯（夜间自动亮起）
    const roadLampMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d1,
      emissive: 0xffd27d,
      emissiveIntensity: 0.0,
      roughness: 0.25,
    });
    if (registry && Array.isArray(registry.nightEmissives)) {
      registry.nightEmissives.push({ mat: roadLampMat, dayIntensity: 0.0, nightIntensity: 2.2 });
    }
    function addStreetLamp(lx, lz, armDirX, armDirZ) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.18, 9.2, 8), signFrameMat);
      pole.position.set(lx, deckY + 4.6, lz);
      grp.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(armDirX ? 2.4 : 0.12, 0.14, armDirZ ? 2.4 : 0.12), signFrameMat);
      arm.position.set(lx + armDirX * 1.1, deckY + 9.0, lz + armDirZ * 1.1);
      grp.add(arm);
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.18, 0.45), roadLampMat);
      bulb.position.set(lx + armDirX * 2.1, deckY + 8.88, lz + armDirZ * 2.1);
      grp.add(bulb);
    }
    for (let z = 254; z <= 382; z += 32) {
      addStreetLamp(31.8, z, 1, 0);
      addStreetLamp(58.2, z, -1, 0);
    }
    for (let x = -380; x <= 440; x += 64) {
      if (x >= 20 && x <= 70) continue;
      addStreetLamp(x, 386.8, 0, 1);
      addStreetLamp(x, 413.2, 0, -1);
    }

    // 6. 疏港大道行道树 + 后方物流园区远景厂房与林带（Z ∈ [445, 580]）
    const extraTrees = [];
    for (let z = 248; z <= 380; z += 16) {
      extraTrees.push([25, deckY, z]);
      extraTrees.push([65, deckY, z]);
    }
    for (let x = -460; x <= 480; x += 34) {
      if (x >= 10 && x <= 80) continue;
      extraTrees.push([x, deckY, 422 + ((Math.abs(x) * 3) % 10)]);
    }
    buildInstancedTrees(grp, extraTrees);

    const bgRoofMat = new THREE.MeshStandardMaterial({ color: 0x3a6491, roughness: 0.55 });
    const bgWallMat = new THREE.MeshStandardMaterial({ color: 0xd0d6de, roughness: 0.65 });
    [
      { x: -165, z: 485, w: 68, h: 12, d: 34 },
      { x: -72, z: 505, w: 74, h: 13.5, d: 38 },
      { x: 145, z: 490, w: 76, h: 13, d: 36 },
      { x: 255, z: 515, w: 62, h: 11.5, d: 32 },
    ].forEach((b) => {
      const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), bgWallMat);
      body.position.set(b.x, deckY + b.h * 0.5, b.z);
      grp.add(body);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.2, 0.9, b.d + 1.2), bgRoofMat);
      roof.position.set(b.x, deckY + b.h + 0.45, b.z);
      grp.add(roof);
    });
  }

  window.PortTwin.Infrastructure = { buildInfrastructure, addGroundAOPatch };
})();
