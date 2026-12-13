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

    // 臂尖吊点：运动学接口，勿改。受料斗位置（抓斗回转 2.05 rad 的落点）、
    // HOLD_DROP / HOPPER_DROP 都按这组数算，改了抓斗就对不上货堆和料斗。
    const tipY = 29.5;
    const tipZ = -21.6;
    const BOOM_FOOT = [0, PLAT_TOP + 0.55, -3.4];
    const BOOM_TIP = [0, 27.4, -18.4];
    const TRUNK_REAR = [0, 29.2, -13.2];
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
    railGroup.position.set(280, deckY, -52.5);
    railGroup.rotation.y = jettyYaw;
    [-GAUGE / 2, GAUGE / 2].forEach((rz) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(78, 0.16, 0.15), grabMat);
      rail.position.set(0, 0.08, rz);
      rail.receiveShadow = true;
      railGroup.add(rail);
    });
    parent.add(railGroup);

    [255, 280, 305].forEach((x, idx) => {
      const z = -47 - idx * 5.5;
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

      // 码头陆侧受料斗：抓斗在回转角 2.05 rad 时落点为门机局部 (-19.17, ·, 9.96)，
      // 受料斗必须放在同一回转半径上，否则抓斗在空气中开斗
      const hopper = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 1.1, 3.6, 8), hopperMat);
      hopper.position.set(-19.2, 2.2, 10.0);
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
      // 斗瓣下缘保持在原点下方约 1.15 m，与 HOLD_DROP 算出的货堆入土深度一致，勿加深。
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
      const HOLD_DROP = 30.8;
      const HOPPER_DROP = 21.8;
      const SLEW_ANGLE = 2.05;

      // 各段时长由「行程 ÷ 实机速度」算得，不写死相位比例：
      // 门座抓斗起重机起升 40–80 m/min（上限 1.33 m/s）、回转 0.8–1.5 rpm（上限 0.157 rad/s）。
      // 段内用 smoothstep01 缓动，其峰值速率是平均的 1.5 倍，所以平均速度取上限的 2/3，峰值才不超上限。
      // 这样 HOLD_DROP / HOPPER_DROP 改动后各段时长自动跟随，不会出现速度失配。
      const HOIST_SPEED = 0.887; // m/s，峰值 1.33 m/s（80 m/min）
      const SLEW_SPEED = 0.1047; // rad/s，峰值 0.157 rad/s ≈ 1.5 rpm
      const DIG_SEC = 1.44; // 抓斗闭合切入货堆
      const DUMP_SEC = 1.44; // 开斗卸料
      const segDown = (HOLD_DROP - SAFE_DROP) / HOIST_SPEED;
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

          // 跨越 dumpAt 完成一次开斗卸料进受料斗
          if (prevP < dumpAt && p >= dumpAt && eastBulkBerth && typeof eastBulkBerth.onGrabUnloaded === 'function') {
            eastBulkBerth.onGrabUnloaded();
          }

          let angle = 0;
          let drop = SAFE_DROP;
          let openFactor = 0.0;

          if (p < b1) {
            drop = SAFE_DROP + (HOLD_DROP - SAFE_DROP) * smoothstep01(p / b1);
            openFactor = 1.0 - smoothstep01(p / b1) * 0.4;
          } else if (p < b2) {
            drop = HOLD_DROP;
            openFactor = 0.6 * (1.0 - smoothstep01((p - b1) / (b2 - b1)));
          } else if (p < b3) {
            drop = HOLD_DROP - (HOLD_DROP - SAFE_DROP) * smoothstep01((p - b2) / (b3 - b2));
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
    eastLand.position.set(270, deckY - 3.7, 114);
    eastLand.receiveShadow = true;
    parent.add(eastLand);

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

    const shedMat = new THREE.MeshStandardMaterial({
      color: 0xd5dce3,
      roughness: 0.58,
      emissive: 0xffd79b,
      emissiveIntensity: 0,
    });
    if (registry) {
      registry.nightEmissives.push({ mat: shedMat, dayIntensity: 0, nightIntensity: 0.18 });
    }
    const shed1 = new THREE.Mesh(new THREE.BoxGeometry(42, 12, 54), shedMat);
    shed1.position.set(284, deckY + 6, 134);
    shed1.castShadow = true;
    shed1.receiveShadow = true;
    parent.add(shed1);

    const shedRoof = new THREE.Mesh(new THREE.BoxGeometry(43.2, 1.4, 55.2), siloTopMat);
    shedRoof.position.set(284, deckY + 12.6, 134);
    parent.add(shedRoof);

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
      // 南移到 200.5：墙体 186.5–214.5，南墙距海关围栏（z=215.5，基座 215.32）0.82 m，
      // 且在 YARD.MAX_Z = 216 之内。墙体北缘仍探入路缘 1.4 m——路缘到围栏只有 27.4 m，
      // 比 28 m 墙体窄 0.6 m，无法完全退出路面。
      { x: -34, z: 200.5, w: 26, h: 10.5, d: 28 },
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

  window.PortTwin.Infrastructure = { buildInfrastructure, addGroundAOPatch };
})();
