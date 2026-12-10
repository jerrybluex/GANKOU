/**
 * 静态几何按材质合并工具
 * 把同一容器内「同材质 + 同阴影标志 + 同属性布局」的静态 Mesh 烘焙到容器局部空间后合并为一个 Mesh，
 * 以成倍降低 draw call；动画节点 (userData.dynamic) 与合并边界 (userData.mergeBoundary) 保持原样。
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  function mergeStatic(container) {
    const THREE = window.THREE;
    const BGU = window.ThreeExtras && window.ThreeExtras.BufferGeometryUtils;
    if (!THREE || !container || !BGU || typeof BGU.mergeGeometries !== 'function') return container;

    container.updateWorldMatrix(true, true);

    const removedGeometries = [];

    function isMergeable(obj) {
      if (!obj.isMesh || obj.isInstancedMesh) return false;
      if (obj.visible === false) return false;
      if (obj.children.length > 0) return false; // 带子节点的 Mesh 一旦被移除会连带丢失子树
      if (obj.userData && obj.userData.pickable) return false;
      const mat = obj.material;
      if (!mat || Array.isArray(mat) || mat.transparent) return false;
      return true;
    }

    function groupKey(obj) {
      const geo = obj.geometry;
      const attrs = Object.keys(geo.attributes).sort().join(',');
      return (
        obj.material.uuid +
        '|' + obj.castShadow +
        '|' + obj.receiveShadow +
        '|' + attrs +
        '|' + (geo.index ? 'indexed' : 'nonindexed')
      );
    }

    function mergeScope(scope) {
      const groups = new Map();
      const subScopes = [];

      function walk(node) {
        const ud = node.userData;
        if (ud && ud.dynamic === true) return;
        if (ud && ud.mergeBoundary === true) {
          subScopes.push(node);
          return;
        }
        if (node.visible === false) return;
        if (node.isSprite || node.isPoints || node.isLine || node.isLineSegments) return;

        if (node.isMesh) {
          if (isMergeable(node)) {
            const key = groupKey(node);
            let list = groups.get(key);
            if (!list) {
              list = [];
              groups.set(key, list);
            }
            list.push(node);
          }
          return;
        }

        for (let i = 0; i < node.children.length; i++) walk(node.children[i]);
      }

      for (let i = 0; i < scope.children.length; i++) walk(scope.children[i]);

      groups.forEach((list) => {
        if (list.length < 2) return;

        const inverse = new THREE.Matrix4().copy(scope.matrixWorld).invert();
        const geos = [];
        for (let i = 0; i < list.length; i++) {
          const rel = new THREE.Matrix4().copy(inverse).multiply(list[i].matrixWorld);
          geos.push(list[i].geometry.clone().applyMatrix4(rel));
        }

        let merged = null;
        try {
          merged = BGU.mergeGeometries(geos, false);
        } catch (err) {
          merged = null;
        }
        if (!merged) return; // 合并失败：保留原网格

        const first = list[0];
        const mergedMesh = new THREE.Mesh(merged, first.material);
        mergedMesh.castShadow = first.castShadow;
        mergedMesh.receiveShadow = first.receiveShadow;
        scope.add(mergedMesh);

        for (let i = 0; i < list.length; i++) {
          const mesh = list[i];
          removedGeometries.push(mesh.geometry);
          if (mesh.parent) mesh.parent.remove(mesh);
        }
      });

      for (let i = 0; i < subScopes.length; i++) mergeScope(subScopes[i]);
    }

    mergeScope(container);

    if (removedGeometries.length > 0) {
      let root = container;
      while (root.parent) root = root.parent;

      const live = new Set();
      root.traverse((obj) => {
        if (obj.isMesh && obj.geometry) live.add(obj.geometry);
      });
      for (let i = 0; i < removedGeometries.length; i++) {
        const geo = removedGeometries[i];
        if (!live.has(geo)) geo.dispose();
      }
    }

    return container;
  }

  window.PortTwin.mergeStatic = mergeStatic;
})();
