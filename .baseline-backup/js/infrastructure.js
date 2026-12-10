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
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0xc8ccd0,
      map: concretePBR.map,
      normalMap: concretePBR.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: concretePBR.roughnessMap,
      roughness: 0.9,
      metalness: 0.04,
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
    const roadMat = new THREE.MeshStandardMaterial({
      map: Textures.createRoadTexture(),
      roughness: 0.82,
      metalness: 0.06,
    });

    buildHighPilePier(group, CONFIG, Textures, concreteMat, pierSideMat, pileMat, railMat);
    buildMooringRopes(group, CONFIG);
    buildTrestlesAndEmbankment(group, CONFIG, Textures, concreteMat, pierSideMat, pileMat, roadMat);
    buildMainYardApron(group, CONFIG, concreteMat, roadMat);
    buildEastBulkTerminal(group, CONFIG, pierSideMat, pileMat, registry);
    buildPortBuildingsAndLights(group, CONFIG, Textures, registry);

    return group;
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

      const rail = new THREE.Mesh(new THREE.BoxGeometry(LENGTH - 4, 0.24, 0.34), railMat);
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

    // 临江橙红救生圈站
    const buoyMat = new THREE.MeshStandardMaterial({ color: 0xef4423, roughness: 0.4 });
    const buoyGeo = new THREE.TorusGeometry(0.38, 0.1, 8, 16);
    for (let x = -180; x <= 180; x += 45) {
      const buoy = new THREE.Mesh(buoyGeo, buoyMat);
      buoy.position.set(x, deckY + 0.9, MIN_Z + 0.75);
      parent.add(buoy);
    }
  }

  /**
   * 4艘靠泊集装箱船与码头系船柱之间的悬垂系泊缆绳
   */
  function buildMooringRopes(parent, CONFIG) {
    const THREE = window.THREE;
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xd9cbb8, roughness: 0.85 });

    CONFIG.DOCKED_SHIPS.forEach((s) => {
      const anchors = [
        [s.x + s.length * 0.38, 5.2, s.z + s.beam * 0.38, s.x + s.length * 0.46, CONFIG.DECK_Y + 0.7, -61.05],
        [s.x + s.length * 0.28, 4.6, s.z + s.beam * 0.45, s.x + s.length * 0.22, CONFIG.DECK_Y + 0.7, -61.05],
        [s.x - s.length * 0.36, 4.8, s.z + s.beam * 0.44, s.x - s.length * 0.44, CONFIG.DECK_Y + 0.7, -61.05],
        [s.x - s.length * 0.25, 4.6, s.z + s.beam * 0.46, s.x - s.length * 0.16, CONFIG.DECK_Y + 0.7, -61.05],
      ];
      anchors.forEach(([x1, y1, z1, x2, y2, z2]) => {
        const p1 = new THREE.Vector3(x1, y1, z1);
        const p2 = new THREE.Vector3(x2, y2, z2);
        const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
        mid.y -= 0.75; // 悬链线微垂
        const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.06, 5, false), ropeMat);
        parent.add(tube);
      });
    });
  }

  /**
   * 4座引桥 + PBR 抛石护岸岩块群 + 实例化 3D 树木
   */
  function buildTrestlesAndEmbankment(parent, CONFIG, Textures, concreteMat, sideMat, pileMat, roadMat) {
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

      const roadStrip = new THREE.Mesh(new THREE.PlaneGeometry(t.width - 2.2, spanLen - 1), roadMat);
      roadStrip.rotation.x = -Math.PI / 2;
      roadStrip.position.set(t.x, deckY + 0.032, centerZ);
      roadStrip.receiveShadow = true;
      parent.add(roadStrip);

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
      slopedTurf.rotation.x = 0.085;
      slopedTurf.receiveShadow = true;
      parent.add(slopedTurf);

      const riprap = new THREE.Mesh(new THREE.BoxGeometry(w, 2.4, 18), riprapMat);
      riprap.position.set(cx, 0.35, -24.5);
      riprap.rotation.x = 0.17;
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

  function buildMainYardApron(parent, CONFIG, concreteMat, roadMat) {
    const THREE = window.THREE;
    const deckY = CONFIG.DECK_Y;
    const { MIN_X, MAX_X, MIN_Z, MAX_Z, CROSS_ROADS_Z } = CONFIG.YARD;
    const w = MAX_X - MIN_X;
    const d = MAX_Z - MIN_Z;
    const cx = (MIN_X + MAX_X) * 0.5;
    const cz = (MIN_Z + MAX_Z) * 0.5;

    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 7.4, d), concreteMat);
    base.position.set(cx, deckY - 3.7, cz);
    base.receiveShadow = true;
    parent.add(base);

    CONFIG.TRESTLES.forEach((t) => {
      const road = new THREE.Mesh(new THREE.PlaneGeometry(11.8, d - 6), roadMat);
      road.rotation.x = -Math.PI / 2;
      road.position.set(t.x, deckY + 0.03, cz);
      road.receiveShadow = true;
      parent.add(road);
    });

    CROSS_ROADS_Z.forEach((rz) => {
      const crossRoad = new THREE.Mesh(new THREE.PlaneGeometry(11.8, w - 10), roadMat);
      crossRoad.rotation.x = -Math.PI / 2;
      crossRoad.rotation.z = Math.PI / 2;
      crossRoad.position.set(cx, deckY + 0.036, rz);
      crossRoad.receiveShadow = true;
      parent.add(crossRoad);
    });

    const runwayMat = new THREE.MeshStandardMaterial({ color: 0x858a92, roughness: 0.9 });
    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xe6ad24 });
    CONFIG.YARD_BLOCKS.forEach((b) => {
      const halfSpan = b.cols <= 3 ? 11 : b.cols === 4 ? 12 : 13;
      const runLen = b.rows * 13.4;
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
  }

  function buildEastBulkTerminal(parent, CONFIG, sideMat, pileMat, registry) {
    const THREE = window.THREE;
    const deckY = CONFIG.DECK_Y;

    const eastJetty = new THREE.Mesh(new THREE.BoxGeometry(104, 1.3, 24), sideMat);
    eastJetty.position.set(276, deckY - 0.65, -48);
    eastJetty.rotation.y = 0.22;
    eastJetty.castShadow = true;
    eastJetty.receiveShadow = true;
    parent.add(eastJetty);

    const eastBridge = new THREE.Mesh(new THREE.BoxGeometry(14, 1.1, 66), sideMat);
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

    const jibRed = new THREE.MeshStandardMaterial({ color: 0xc93522, roughness: 0.36, metalness: 0.42 });
    const jibBlue = new THREE.MeshStandardMaterial({ color: 0x265e96, roughness: 0.45, metalness: 0.25 });
    const steelCable = new THREE.MeshStandardMaterial({ color: 0x2f353d, metalness: 0.85 });

    [255, 280, 305].forEach((x, idx) => {
      const z = -47 - idx * 5.5;
      const jg = new THREE.Group();
      jg.position.set(x, deckY, z);
      jg.rotation.y = 0.22 + (idx % 2) * 0.32;

      [-3.2, 3.2].forEach((lx) => {
        [-3.2, 3.2].forEach((lz) => {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.8, 9.5, 0.8), jibRed);
          leg.position.set(lx, 4.75, lz);
          leg.castShadow = true;
          jg.add(leg);
        });
      });

      const ring = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 1.4, 12), jibRed);
      ring.position.y = 9.8;
      jg.add(ring);

      const house = new THREE.Mesh(new THREE.BoxGeometry(5.6, 5.2, 6.8), jibBlue);
      house.position.y = 13.0;
      house.castShadow = true;
      jg.add(house);

      const aFrame = new THREE.Mesh(new THREE.BoxGeometry(1.0, 9.5, 1.0), jibRed);
      aFrame.position.set(0, 19.5, 1.5);
      aFrame.rotation.x = -0.22;
      jg.add(aFrame);

      const boom = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 28), jibRed);
      boom.position.set(0, 22.5, -10.0);
      boom.rotation.x = 0.56;
      boom.castShadow = true;
      jg.add(boom);

      const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 18, 4), steelCable);
      stay.position.set(0, 26.8, -8.5);
      stay.rotation.x = 1.28;
      jg.add(stay);

      parent.add(jg);
    });

    const eastLand = new THREE.Mesh(new THREE.BoxGeometry(118, 7.4, 204), sideMat);
    eastLand.position.set(270, deckY - 3.7, 114);
    eastLand.receiveShadow = true;
    parent.add(eastLand);

    const siloBodyMat = new THREE.MeshStandardMaterial({ color: 0xe3e8ee, roughness: 0.48, metalness: 0.2 });
    const siloTopMat = new THREE.MeshStandardMaterial({ color: 0x1b78cc, roughness: 0.4, metalness: 0.32 });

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
  }

  /**
   * 蓝色光伏 CFS 仓库、玻璃幕墙调度中心、智慧卡口与带体积光锥的高杆灯塔
   */
  function buildPortBuildingsAndLights(parent, CONFIG, Textures, registry) {
    const THREE = window.THREE;
    const deckY = CONFIG.DECK_Y;

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6ecf2, roughness: 0.62 });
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
      roughness: 0.38,
      metalness: 0.4,
    });
    if (registry) {
      registry.nightEmissives.push({ mat: glassMat, dayIntensity: 0.0, nightIntensity: 0.95 });
    }

    const warehouses = [
      { x: -34, z: 146, w: 26, h: 10.5, d: 54 },
      { x: -34, z: 196, w: 26, h: 10.5, d: 28 },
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
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x0f62b5, roughness: 0.35, metalness: 0.28 });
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
          float rim = pow(abs(dot(normalize(vNormal), vd)), 1.6);
          float vFade = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          float alpha = rim * vFade * 0.22;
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
      opacity: 0.88,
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
      [-155, 22],
      [-55, 22],
      [45, 22],
      [155, 22],
      [-155, 98],
      [-55, 98],
      [45, 98],
      [155, 98],
      [-155, 182],
      [-55, 182],
      [45, 182],
      [155, 182],
    ];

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

      if (!isPierPole && idx % 3 === 0 && registry) {
        const pl = new THREE.PointLight(0xffd799, 0, 130, 1.35);
        pl.position.set(mx, deckY + height - 1, mz);
        pl.userData.nightIntensity = 62;
        parent.add(pl);
        registry.nightLights.push(pl);
      }
    });
  }

  window.PortTwin.Infrastructure = { buildInfrastructure };
})();
