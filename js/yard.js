/**
 * 动态可抓放集装箱堆场网格系统 (YardGrid) + 8大航运公司 PBR 涂装堆垛 + 东区散货苫布堆垛
 * 支持主堆场 RTG 倒箱、3座跨道交接场桥 (T1-T3) 集卡装卸以及 4# 泊位东前沿暂存区 (APRON_4) 实时增减箱。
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
    const gapX = 2.74;
    const gapZ = 12.8;
    let totalBoxes = 0;

    const slotsByBlock = new Map();
    const allSlots = [];

    function registerSlot(slot) {
      allSlots.push(slot);
      if (!slotsByBlock.has(slot.blockId)) {
        slotsByBlock.set(slot.blockId, []);
      }
      slotsByBlock.get(slot.blockId).push(slot);
    }

    // 1. 构建主堆场 10 大箱区 (YARD_BLOCKS) 实时槽位网格
    CONFIG.YARD_BLOCKS.forEach((block, bIdx) => {
      const startX = block.x - ((block.cols - 1) * gapX) * 0.5;
      const startZ = block.z - ((block.rows - 1) * gapZ) * 0.5;

      for (let r = 0; r < block.rows; r++) {
        const rowSeed = bIdx * 100 + r * 17;
        for (let c = 0; c < block.cols; c++) {
          const cellSeed = rowSeed + c * 31;
          const occupancy = seededNoise(cellSeed);
          const is20Pair = !block.has40ft || seededNoise(cellSeed + 19) > 0.48;
          const x = startX + c * gapX;
          const zBase = startZ + r * gapZ;

          if (is20Pair) {
            [-3.08, 3.08].forEach((dz, halfIdx) => {
              const slot = {
                blockId: block.id,
                row: r,
                col: c,
                half: halfIdx,
                x,
                z: zBase + dz,
                len: 6.05,
                orientX: false,
                maxTier: block.maxTier,
                stack: [],
                reservedBy: null,
              };
              if (occupancy >= 0.04) {
                const tiers = Math.min(
                  block.maxTier,
                  3 + Math.floor(seededNoise(cellSeed + 7 + halfIdx) * Math.max(1, block.maxTier - 2))
                );
                for (let t = 0; t < tiers; t++) {
                  if (t === tiers - 1 && halfIdx === 1 && seededNoise(cellSeed + t * 11) > 0.72) continue;
                  const y = CONFIG.DECK_Y + boxH * 0.5 + slot.stack.length * boxH;
                  const liveryIdx = Math.floor(seededNoise(cellSeed + t * 23 + halfIdx * 5) * liveries.length);
                  const entry = { x: slot.x, y, z: slot.z, len: slot.len, orientX: false, slot, liveryIdx };
                  const instIdx = buckets[liveryIdx].length;
                  buckets[liveryIdx].push(entry);
                  slot.stack.push({ liveryIdx, instIdx });
                  totalBoxes++;
                }
              }
              registerSlot(slot);
            });
          } else {
            const slot = {
              blockId: block.id,
              row: r,
              col: c,
              half: 0,
              x,
              z: zBase,
              len: 12.2,
              orientX: false,
              maxTier: block.maxTier,
              stack: [],
              reservedBy: null,
            };
            if (occupancy >= 0.04) {
              const tiers = Math.min(
                block.maxTier,
                3 + Math.floor(seededNoise(cellSeed + 7) * Math.max(1, block.maxTier - 2))
              );
              for (let t = 0; t < tiers; t++) {
                const y = CONFIG.DECK_Y + boxH * 0.5 + t * boxH;
                const liveryIdx = Math.floor(seededNoise(cellSeed + t * 29) * liveries.length);
                const entry = { x: slot.x, y, z: slot.z, len: slot.len, orientX: false, slot, liveryIdx };
                const instIdx = buckets[liveryIdx].length;
                buckets[liveryIdx].push(entry);
                slot.stack.push({ liveryIdx, instIdx });
                totalBoxes++;
              }
            }
            registerSlot(slot);
          }
        }
      }
    });

    // 2. 构建 3 座跨道集卡交接站箱区 (T1-T3, 40ft 纵向沿 Z 摆放)
    if (Array.isArray(CONFIG.TRANSFER_STATIONS)) {
      CONFIG.TRANSFER_STATIONS.forEach((st, stIdx) => {
        for (let r = 0; r < st.rowsZ.length; r++) {
          for (let c = 0; c < st.colsX.length; c++) {
            const slot = {
              blockId: st.blockId,
              row: r,
              col: c,
              half: 0,
              x: st.colsX[c],
              z: st.rowsZ[r],
              len: 12.0,
              orientX: false,
              maxTier: st.maxTier,
              stack: [],
              reservedBy: null,
            };
            const initTiers = 3; // 初始 3 层（每站 27 箱 / 容量 45 箱），确保双层大航次纯装/纯卸不断档不爆仓
            for (let t = 0; t < initTiers; t++) {
              const y = CONFIG.DECK_Y + boxH * 0.5 + t * boxH;
              const liveryIdx = (stIdx * 3 + r * 2 + c + t) % liveries.length;
              const instIdx = buckets[liveryIdx].length;
              buckets[liveryIdx].push({ x: slot.x, y, z: slot.z, len: slot.len, orientX: false, slot, liveryIdx });
              slot.stack.push({ liveryIdx, instIdx });
              totalBoxes++;
            }
            registerSlot(slot);
          }
        }
      });
    }

    // 3. 构建 4# 泊位东前沿暂存箱位 (APRON_4, 40ft 横向沿 X 摆放，供 A108 真实倒箱)
    if (CONFIG.APRON_STAGING) {
      const ap = CONFIG.APRON_STAGING;
      for (let r = 0; r < ap.rowsZ.length; r++) {
        for (let c = 0; c < ap.baysX.length; c++) {
          const slot = {
            blockId: ap.id,
            row: r,
            col: c,
            half: 0,
            x: ap.baysX[c],
            z: ap.rowsZ[r],
            len: 12.0,
            orientX: true,
            maxTier: ap.maxTier,
            stack: [],
            reservedBy: null,
          };
          const initTiers = 3; // 初始 3 层（共 18 箱 / 容量 30 箱），满足 4# 泊位 12 箱双层整船装满或卸空需求
          for (let t = 0; t < initTiers; t++) {
            const y = CONFIG.DECK_Y + boxH * 0.5 + t * boxH;
            const liveryIdx = (c * 3 + r + t) % liveries.length;
            const instIdx = buckets[liveryIdx].length;
            buckets[liveryIdx].push({ x: slot.x, y, z: slot.z, len: slot.len, orientX: true, slot, liveryIdx });
            slot.stack.push({ liveryIdx, instIdx });
            totalBoxes++;
          }
          registerSlot(slot);
        }
      }
    }

    // 4. 创建 8 套涂装 InstancedMesh，并各自预留 96 个零缩放备用实例槽支持长时间连续增减箱
    const SPARE_SLOTS = 96;
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();
    const instMeshes = [];
    const freePools = [];

    function writeSlotMatrix(inst, instIdx, x, y, z, len, orientX) {
      dummy.position.set(x, y, z);
      if (orientX) {
        dummy.scale.set(len, boxH, boxW);
      } else {
        dummy.scale.set(boxW, boxH, len);
      }
      dummy.updateMatrix();
      inst.setMatrixAt(instIdx, dummy.matrix);
      inst.instanceMatrix.needsUpdate = true;
    }

    function hideInstance(inst, instIdx) {
      dummy.position.set(0, -100, 0);
      dummy.scale.set(0, 0, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(instIdx, dummy.matrix);
      inst.instanceMatrix.needsUpdate = true;
    }

    liveries.forEach((liv, idx) => {
      const list = buckets[idx];
      const capacity = list.length + SPARE_SLOTS;

      const mat = new THREE.MeshStandardMaterial({
        map: Textures.createContainerLiveryTexture(liv),
        color: 0xdcdcdc,
        normalMap: pbrMaps.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: pbrMaps.roughnessMap,
        roughness: 0.8,
        metalness: 0.12,
      });

      const inst = new THREE.InstancedMesh(unitBoxGeo, mat, capacity);
      inst.castShadow = true;
      inst.receiveShadow = true;

      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        writeSlotMatrix(inst, i, p.x, p.y, p.z, p.len, p.orientX);
      }
      const pool = [];
      for (let i = list.length; i < capacity; i++) {
        hideInstance(inst, i);
        pool.push(i);
      }

      yardGroup.add(inst);
      instMeshes.push(inst);
      freePools.push(pool);
    });

    // 5. YardGrid 动态作业协调 API
    const yardGrid = {
      boxH,
      boxW,
      getSlotTopCenterY(slot) {
        if (!slot || slot.stack.length === 0) return CONFIG.DECK_Y + boxH * 0.5;
        return CONFIG.DECK_Y + boxH * 0.5 + (slot.stack.length - 1) * boxH;
      },
      getNextSlotCenterY(slot) {
        return CONFIG.DECK_Y + boxH * 0.5 + (slot ? slot.stack.length : 0) * boxH;
      },
      getMaxStackTopY(blockId, rowRange) {
        const list = slotsByBlock.get(blockId) || [];
        let maxT = 0;
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (rowRange && (s.row < rowRange[0] || s.row > rowRange[1])) continue;
          if (s.stack.length > maxT) maxT = s.stack.length;
        }
        return CONFIG.DECK_Y + maxT * boxH;
      },
      releaseSlot(slot, craneId) {
        if (slot && (!craneId || slot.reservedBy === craneId)) {
          slot.reservedBy = null;
        }
      },
      reserveJob(blockId, rowRange, craneId, slotFilter) {
        const list = slotsByBlock.get(blockId) || [];
        const srcCands = [];
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (s.reservedBy !== null) continue;
          if (rowRange && (s.row < rowRange[0] || s.row > rowRange[1])) continue;
          if (slotFilter && !slotFilter(s)) continue;
          if (s.stack.length >= 1) srcCands.push(s);
        }
        if (!srcCands.length) return null;
        // 优先从最高垛位取箱
        srcCands.sort((a, b) => b.stack.length - a.stack.length);
        const pickIdx = Math.floor(seededNoise(Date.now() * 0.001 + srcCands.length) * Math.min(4, srcCands.length));
        const src = srcCands[pickIdx] || srcCands[0];

        const dstCands = [];
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (s === src || s.reservedBy !== null) continue;
          if (rowRange && (s.row < rowRange[0] || s.row > rowRange[1])) continue;
          if (slotFilter && !slotFilter(s)) continue;
          if (Math.abs(s.len - src.len) > 0.5) continue;
          if (s.stack.length < s.maxTier) dstCands.push(s);
        }
        if (!dstCands.length) return null;
        // 优先放入较矮的不同垛位
        dstCands.sort((a, b) => a.stack.length - b.stack.length);
        const dstIdx = Math.floor(seededNoise(Date.now() * 0.002 + dstCands.length) * Math.min(5, dstCands.length));
        const dst = dstCands[dstIdx] || dstCands[0];

        src.reservedBy = craneId;
        dst.reservedBy = craneId;
        return { srcSlot: src, dstSlot: dst };
      },
      reserveTransferPick(blockId, craneId, filterFn) {
        const list = slotsByBlock.get(blockId) || [];
        const cands = [];
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (s.reservedBy !== null || s.stack.length < 1) continue;
          if (filterFn && !filterFn(s)) continue;
          cands.push(s);
        }
        if (!cands.length) return null;
        cands.sort((a, b) => b.stack.length - a.stack.length);
        const picked = cands[0];
        picked.reservedBy = craneId;
        return picked;
      },
      reserveTransferPlace(blockId, craneId, filterFn) {
        const list = slotsByBlock.get(blockId) || [];
        const cands = [];
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (s.reservedBy !== null || s.stack.length >= s.maxTier) continue;
          if (filterFn && !filterFn(s)) continue;
          cands.push(s);
        }
        if (!cands.length) return null;
        cands.sort((a, b) => a.stack.length - b.stack.length);
        const picked = cands[0];
        picked.reservedBy = craneId;
        return picked;
      },
      popTop(slot) {
        if (!slot || slot.stack.length === 0) return null;
        const centerY = CONFIG.DECK_Y + boxH * 0.5 + (slot.stack.length - 1) * boxH;
        const item = slot.stack.pop();
        hideInstance(instMeshes[item.liveryIdx], item.instIdx);
        freePools[item.liveryIdx].push(item.instIdx);
        return { liveryIdx: item.liveryIdx, len: slot.len, centerY };
      },
      pushTop(slot, liveryIdx) {
        if (!slot) return null;
        let liv = (typeof liveryIdx === 'number' ? liveryIdx : 0) % liveries.length;
        if (freePools[liv].length === 0) {
          // 若当前涂装备用池耗尽，借用存在空余实例的涂装
          for (let alt = 0; alt < liveries.length; alt++) {
            if (freePools[alt].length > 0) {
              liv = alt;
              break;
            }
          }
        }
        if (freePools[liv].length === 0) return null;
        const instIdx = freePools[liv].pop();
        const centerY = CONFIG.DECK_Y + boxH * 0.5 + slot.stack.length * boxH;
        writeSlotMatrix(instMeshes[liv], instIdx, slot.x, centerY, slot.z, slot.len, slot.orientX);
        slot.stack.push({ liveryIdx: liv, instIdx });
        return centerY;
      },
    };

    if (registry) {
      registry.yardGrid = yardGrid;
    }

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

        [-5, 0, 5].forEach((sz) => {
          const rib = new THREE.Mesh(new THREE.TorusGeometry(3.85, 0.08, 4, 14, Math.PI), strapMat);
          rib.scale.set(1.0, 0.78, 1.0);
          rib.position.set(mx, CONFIG.DECK_Y, mz + sz);
          yardGroup.add(rib);
        });
      }
    }

    // 箱区脚下的接触暗部：整块箱区投影范围压暗，边缘 3m 平滑过渡
    if (window.PortTwin.Infrastructure && window.PortTwin.Infrastructure.addGroundAOPatch) {
      CONFIG.YARD_BLOCKS.forEach((b) => {
        window.PortTwin.Infrastructure.addGroundAOPatch(
          yardGroup,
          THREE,
          b.x,
          b.z,
          b.cols * gapX + 6,
          b.rows * gapZ + 6,
          CONFIG.DECK_Y + 0.12,
          0.42,
          3.0
        );
      });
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
      yardGrid,
    };
  }

  window.PortTwin.Yard = { buildYard };
})();
