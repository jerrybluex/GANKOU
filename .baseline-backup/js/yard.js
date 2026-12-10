/**
 * 6大航运公司 PBR 涂装集装箱堆场 (含深压筋凹凸法线与粗糙度贴图) 与东区防尘苫布散货堆垛
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  function seededNoise(seed) {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  function buildYard(scene, registry) {
    const THREE = window.THREE;
    const CONFIG = window.PortTwin.CONFIG;
    const Textures = window.PortTwin.Textures;

    const yardGroup = new THREE.Group();
    yardGroup.name = 'ContainerYard';
    scene.add(yardGroup);

    const liveries = CONFIG.CONTAINER_LIVERIES;
    const pbrMaps = Textures.getContainerPBRMaps();
    const buckets = liveries.map(() => []);

    const boxW = 2.44;
    const boxH = 2.6;
    const gapX = 3.15;
    const gapZ = 13.4;
    let totalBoxes = 0;

    CONFIG.YARD_BLOCKS.forEach((block, bIdx) => {
      const startX = block.x - ((block.cols - 1) * gapX) * 0.5;
      const startZ = block.z - ((block.rows - 1) * gapZ) * 0.5;

      for (let r = 0; r < block.rows; r++) {
        const rowSeed = bIdx * 100 + r * 17;
        for (let c = 0; c < block.cols; c++) {
          const cellSeed = rowSeed + c * 31;
          const occupancy = seededNoise(cellSeed);
          if (occupancy < 0.16) continue;

          const tiers = 1 + Math.floor(seededNoise(cellSeed + 7) * block.maxTier);
          const is20Pair = !block.has40ft || seededNoise(cellSeed + 19) > 0.72;

          for (let t = 0; t < tiers; t++) {
            const y = CONFIG.DECK_Y + boxH * 0.5 + t * boxH;
            const x = startX + c * gapX;
            const zBase = startZ + r * gapZ;

            if (is20Pair) {
              [-3.15, 3.15].forEach((dz, halfIdx) => {
                if (t === tiers - 1 && halfIdx === 1 && seededNoise(cellSeed + t * 11) > 0.65) return;
                const liveryIdx = Math.floor(seededNoise(cellSeed + t * 23 + halfIdx * 5) * liveries.length);
                buckets[liveryIdx].push({ x, y, z: zBase + dz, len: 6.05 });
                totalBoxes++;
              });
            } else {
              const liveryIdx = Math.floor(seededNoise(cellSeed + t * 29) * liveries.length);
              buckets[liveryIdx].push({ x, y, z: zBase, len: 12.2 });
              totalBoxes++;
            }
          }
        }
      }
    });

    // 按 6 个航运涂装分批实例化，兼顾真实航企 Logo 细节与 60fps 性能
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();

    liveries.forEach((liv, idx) => {
      const list = buckets[idx];
      if (!list.length) return;

      const mat = new THREE.MeshStandardMaterial({
        map: Textures.createContainerLiveryTexture(liv),
        normalMap: pbrMaps.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: pbrMaps.roughnessMap,
        roughness: 0.72,
        metalness: 0.26,
      });

      const inst = new THREE.InstancedMesh(unitBoxGeo, mat, list.length);
      inst.castShadow = true;
      inst.receiveShadow = true;

      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        dummy.position.set(p.x, p.y, p.z);
        dummy.scale.set(boxW, boxH, p.len);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      yardGroup.add(inst);
    });

    // 东侧绿色防尘苫布覆盖散货堆垛（带压绳箍条细节，对应图3右侧）
    const tarpMat = new THREE.MeshStandardMaterial({
      color: 0x248647,
      roughness: 0.68,
      metalness: 0.06,
    });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x1b3022, roughness: 0.85 });
    const moundGeo = new THREE.CylinderGeometry(3.8, 4.6, 16, 12, 1, false, 0, Math.PI);
    moundGeo.rotateZ(Math.PI / 2);
    moundGeo.rotateY(Math.PI / 2);

    for (let col = 0; col < 2; col++) {
      for (let row = 0; row < 5; row++) {
        const mx = 228 + col * 14;
        const mz = 46 + row * 21;
        const mound = new THREE.Mesh(moundGeo, tarpMat);
        mound.scale.set(1.0, 0.78, 1.0);
        mound.position.set(mx, CONFIG.DECK_Y, mz);
        mound.castShadow = true;
        mound.receiveShadow = true;
        yardGroup.add(mound);

        // 苫布压绳肋条
        [-5, 0, 5].forEach((sz) => {
          const rib = new THREE.Mesh(new THREE.TorusGeometry(3.85, 0.08, 4, 14, Math.PI), strapMat);
          rib.scale.set(1.0, 0.78, 1.0);
          rib.position.set(mx, CONFIG.DECK_Y, mz + sz);
          yardGroup.add(rib);
        });
      }
    }

    // 堆场区域点击热区
    const zoneHotspots = [
      {
        id: 'ZONE_A',
        title: 'A区西集装箱堆场',
        subtitle: '重箱出口区 · A1-A4 贝位',
        x: -145,
        z: 100,
        w: 132,
        d: 145,
        utilization: '78.4%',
        teu: Math.floor(totalBoxes * 0.42),
        rtgs: 'R201 - R204',
      },
      {
        id: 'ZONE_B',
        title: 'B区东集装箱堆场',
        subtitle: '进口/中转箱区 · B1-B6 贝位',
        x: 78,
        z: 100,
        w: 220,
        d: 145,
        utilization: '82.1%',
        teu: Math.floor(totalBoxes * 0.58),
        rtgs: 'R205 - R212',
      },
    ];

    zoneHotspots.forEach((zh) => {
      const hitPlane = new THREE.Mesh(
        new THREE.BoxGeometry(zh.w, 0.4, zh.d),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitPlane.position.set(zh.x, CONFIG.DECK_Y + 0.25, zh.z);
      hitPlane.userData.pickable = {
        type: 'zone',
        id: zh.id,
        title: zh.title,
        subtitle: zh.subtitle,
        focusPoint: [zh.x, CONFIG.DECK_Y + 8, zh.z],
        cameraOffset: [-60, 72, 95],
        getTelemetry() {
          return [
            { label: '在场箱量', value: `${zh.teu} TEU` },
            { label: '堆场利用率', value: zh.utilization },
            { label: '配置场桥', value: zh.rtgs },
            { label: '最高堆层', value: '5 层' },
            { label: '温控冷箱区', value: '正常运行' },
          ];
        },
      };
      yardGroup.add(hitPlane);
      if (registry) {
        registry.pickables.push(hitPlane);
      }
    });

    return {
      group: yardGroup,
      totalBoxes,
    };
  }

  window.PortTwin.Yard = { buildYard };
})();
