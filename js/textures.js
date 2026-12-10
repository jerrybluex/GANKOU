/**
 * 4A 级高精度程序化 PBR 纹理与切线空间法线贴图工厂
 * 提供 Sobel 高度转切线空间 RGB 法线生成器、512x512 无缝周期江面水波法线贴图、
 * 集装箱深压筋法线/粗糙度贴图、风化混凝土贴图集、焊接工业钢板法线、船壳钢板法线、抛石岩块贴图及体积云贴图。
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  const cache = new Map();

  function makeCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }

  /**
   * Sobel 卷积：将灰度高度图画布转换为标准切线空间 RGB 法线贴图
   */
  function heightCanvasToNormalTexture(heightCanvas, strength = 2.6, repeatX = 1, repeatY = 1) {
    const THREE = window.THREE;
    const w = heightCanvas.width;
    const h = heightCanvas.height;
    const srcCtx = heightCanvas.getContext('2d');
    const src = srcCtx.getImageData(0, 0, w, h).data;

    const outCanvas = makeCanvas(w, h);
    const outCtx = outCanvas.getContext('2d');
    const outImg = outCtx.createImageData(w, h);
    const dst = outImg.data;

    function sample(x, y) {
      const xx = ((x % w) + w) % w;
      const yy = ((y % h) + h) % h;
      return src[(yy * w + xx) * 4] / 255.0;
    }

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const tl = sample(x - 1, y - 1);
        const t = sample(x, y - 1);
        const tr = sample(x + 1, y - 1);
        const l = sample(x - 1, y);
        const r = sample(x + 1, y);
        const bl = sample(x - 1, y + 1);
        const b = sample(x, y + 1);
        const br = sample(x + 1, y + 1);

        const dX = tr + 2.0 * r + br - (tl + 2.0 * l + bl);
        const dY = bl + 2.0 * b + br - (tl + 2.0 * t + tr);

        let nx = -dX * strength;
        let ny = -dY * strength;
        let nz = 1.0;
        const len = Math.hypot(nx, ny, nz);
        nx /= len;
        ny /= len;
        nz /= len;

        const idx = (y * w + x) * 4;
        dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
        dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        dst[idx + 3] = 255;
      }
    }
    outCtx.putImageData(outImg, 0, 0);

    const tex = new THREE.CanvasTexture(outCanvas);
    if (repeatX > 1 || repeatY > 1) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
    }
    tex.anisotropy = 4;
    return tex;
  }

  /**
   * 512x512 无缝周期江面水波法线贴图（供 Three.js Water.js 实时镜面反射折射使用）
   */
  function createWaterNormalMap() {
    if (cache.has('waterNormals')) return cache.get('waterNormals');
    const THREE = window.THREE;
    const size = 512;
    const hCanvas = makeCanvas(size, size);
    const ctx = hCanvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const TAU = Math.PI * 2;

    // 确定性伪随机（LCG），保证每次刷新江面形态一致
    let seed = 20261209;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const waves = [];
    let total = 0;
    for (let i = 0; i < 26; i++) {
      const mag = 1 + Math.floor(rnd() * 21); // 波数 1..21
      const ang = rnd() * TAU;
      let kx = Math.round(Math.cos(ang) * mag);
      const ky = Math.round(Math.sin(ang) * mag);
      if (kx === 0 && ky === 0) kx = 1;
      const k = Math.hypot(kx, ky);
      const amp = 1 / Math.pow(k, 1.25);
      waves.push({ kx, ky, amp, ph: rnd() * TAU });
      total += amp;
    }

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        // 26 个整数波矢正弦叠加：整数波矢保证四边无缝，k^-1.25 振幅谱给出自然的宽频涌浪
        // （旧实现只有 6 个低频分量，画面上就是等间距的斜条纹）
        let h = 0;
        for (let i = 0; i < waves.length; i++) {
          const w = waves[i];
          h += w.amp * Math.sin(TAU * (u * w.kx + v * w.ky) + w.ph);
        }
        const val = Math.max(0, Math.min(255, Math.round((h / total * 0.5 + 0.5) * 255)));
        const idx = (y * size + x) * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    const normalTex = heightCanvasToNormalTexture(hCanvas, 3.2, 1, 1);
    normalTex.wrapS = THREE.RepeatWrapping;
    normalTex.wrapT = THREE.RepeatWrapping;
    cache.set('waterNormals', normalTex);
    return normalTex;
  }

  /**
   * 集装箱真实切线空间法线贴图 (normalMap) + 粗糙度贴图 (roughnessMap)
   */
  function getContainerPBRMaps() {
    if (cache.has('containerPBR')) return cache.get('containerPBR');
    const THREE = window.THREE;

    const hCanvas = makeCanvas(512, 256);
    const hctx = hCanvas.getContext('2d');
    hctx.fillStyle = '#7c7c7c';
    hctx.fillRect(0, 0, 512, 256);

    // 梯形压筋瓦楞波纹
    for (let x = 24; x < 488; x += 14) {
      const grad = hctx.createLinearGradient(x, 0, x + 14, 0);
      grad.addColorStop(0.0, '#2e2e2e');
      grad.addColorStop(0.24, '#e6e6e6');
      grad.addColorStop(0.68, '#e6e6e6');
      grad.addColorStop(1.0, '#2e2e2e');
      hctx.fillStyle = grad;
      hctx.fillRect(x, 18, 14, 220);
    }

    // 门框角柱与上下加强纵梁
    hctx.fillStyle = '#f5f5f5';
    hctx.fillRect(0, 0, 512, 16);
    hctx.fillRect(0, 240, 512, 16);
    hctx.fillRect(0, 0, 20, 256);
    hctx.fillRect(492, 0, 20, 256);

    // 端门垂直锁杆浮雕
    hctx.fillStyle = '#ffffff';
    hctx.fillRect(442, 16, 6, 224);
    hctx.fillRect(468, 16, 6, 224);

    const normalMap = heightCanvasToNormalTexture(hCanvas, 2.5, 1, 1);

    const roughCanvas = makeCanvas(512, 256);
    const rctx = roughCanvas.getContext('2d');
    rctx.fillStyle = '#a6a6a6';
    rctx.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 950; i++) {
      const rx = (i * 89) % 512;
      const ry = (i * 47) % 256;
      const v = 135 + ((i * 29) % 75);
      rctx.fillStyle = `rgb(${v},${v},${v})`;
      rctx.fillRect(rx, ry, 9, 4);
    }
    rctx.fillStyle = '#707070';
    rctx.fillRect(0, 0, 512, 16);
    rctx.fillRect(0, 240, 512, 16);

    const roughnessMap = new THREE.CanvasTexture(roughCanvas);
    roughnessMap.anisotropy = 4;

    const maps = { normalMap, roughnessMap };
    cache.set('containerPBR', maps);
    return maps;
  }

  /**
   * 8 大航运公司高精做旧集装箱涂装漫反射贴图
   */
  function createContainerLiveryTexture(livery) {
    const key = 'livery_' + livery.key;
    if (cache.has(key)) return cache.get(key);
    const THREE = window.THREE;
    const canvas = makeCanvas(512, 256);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = livery.bg;
    ctx.fillRect(0, 0, 512, 256);

    for (let x = 24; x < 488; x += 14) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.fillRect(x, 18, 5, 220);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(x + 5, 18, 4, 220);
    }

    // 自然海风盐雾与刮擦微锈渍
    for (let i = 0; i < 520; i++) {
      const rx = (i * 113) % 512;
      const ry = 20 + ((i * 61) % 214);
      ctx.fillStyle = i % 4 === 0 ? 'rgba(130,68,36,0.08)' : i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(18,22,26,0.055)';
      ctx.fillRect(rx, ry, 11, 3);
    }

    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.fillRect(0, 0, 512, 16);
    ctx.fillRect(0, 240, 512, 16);
    ctx.fillRect(0, 0, 20, 256);
    ctx.fillRect(492, 0, 20, 256);

    ctx.fillStyle = 'rgba(20, 24, 28, 0.62)';
    ctx.fillRect(2, 2, 14, 14);
    ctx.fillRect(496, 2, 14, 14);
    ctx.fillRect(2, 240, 14, 14);
    ctx.fillRect(496, 240, 14, 14);

    ctx.save();
    if (livery.key === 'maersk') {
      ctx.fillStyle = livery.accent;
      ctx.beginPath();
      ctx.arc(72, 128, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = livery.bg;
      ctx.beginPath();
      for (let i = 0; i < 14; i++) {
        const ang = (i * Math.PI) / 7 - Math.PI / 2;
        const r = i % 2 === 0 ? 17 : 6;
        const px = 72 + Math.cos(ang) * r;
        const py = 128 + Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    } else if (livery.key === 'hapag') {
      ctx.fillStyle = '#163554';
      ctx.fillRect(36, 98, 260, 56);
    } else if (livery.key === 'cmacgm') {
      ctx.fillStyle = '#e13a3e';
      ctx.fillRect(36, 158, 190, 8);
    }

    ctx.fillStyle = livery.text;
    ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const textX = livery.key === 'maersk' ? 108 : 48;
    ctx.fillText(livery.name, textX, 126);

    ctx.fillStyle = livery.accent;
    ctx.globalAlpha = 0.88;
    ctx.font = 'bold 14px Consolas, monospace';
    ctx.fillText('YMLU 482910 4', 356, 50);
    ctx.fillText('45G1 · 32.5T', 356, 70);
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    cache.set(key, tex);
    return tex;
  }

  function createContainerTexture() {
    return createContainerLiveryTexture({
      key: 'default_neutral',
      name: 'YANG LUO PORT',
      bg: '#dce2e8',
      text: '#1d3654',
      accent: '#234f7d',
    });
  }

  /**
   * 焊接工业钢结构 PBR 贴图组（供朱红岸桥与场桥钢箱梁表面呈现焊缝与漆面质感）
   */
  function createSteelPBR() {
    if (cache.has('steelPBR')) return cache.get('steelPBR');
    const THREE = window.THREE;

    const hCanvas = makeCanvas(256, 256);
    const hctx = hCanvas.getContext('2d');
    hctx.fillStyle = '#808080';
    hctx.fillRect(0, 0, 256, 256);

    // 钢板拼缝与铆接凸缘线
    hctx.strokeStyle = '#4e4e4e';
    hctx.lineWidth = 3;
    for (let g = 0; g <= 256; g += 64) {
      hctx.beginPath();
      hctx.moveTo(g, 0);
      hctx.lineTo(g, 256);
      hctx.moveTo(0, g);
      hctx.lineTo(256, g);
      hctx.stroke();
    }
    for (let i = 0; i < 1200; i++) {
      const x = (i * 59) % 256;
      const y = (i * 107) % 256;
      const v = 122 + ((i * 17) % 14);
      hctx.fillStyle = `rgb(${v},${v},${v})`;
      hctx.fillRect(x, y, 3, 3);
    }

    const normalMap = heightCanvasToNormalTexture(hCanvas, 1.4, 3, 3);

    const roughC = makeCanvas(256, 256);
    const rctx = roughC.getContext('2d');
    rctx.fillStyle = '#626262';
    rctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 650; i++) {
      const x = (i * 47) % 256;
      const y = (i * 83) % 256;
      const v = 80 + ((i * 23) % 52);
      rctx.fillStyle = `rgb(${v},${v},${v})`;
      rctx.fillRect(x, y, 8, 8);
    }
    const roughnessMap = new THREE.CanvasTexture(roughC);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(3, 3);

    const res = { normalMap, roughnessMap };
    cache.set('steelPBR', res);
    return res;
  }

  /**
   * 岸桥暖米白机房外立面精细纹理：红蓝双弧太极港徽 + "阳逻港 Yangluo Port" + 散热百叶 + 底部深灰收边
   */
  function createMachineryHouseTexture() {
    if (cache.has('machineryHouse')) return cache.get('machineryHouse');
    const THREE = window.THREE;
    const canvas = makeCanvas(1024, 512);
    const ctx = canvas.getContext('2d');

    // 暖米白工业夹芯板底色
    ctx.fillStyle = '#f3f1ea';
    ctx.fillRect(0, 0, 1024, 512);

    ctx.fillStyle = '#dcd8ce';
    ctx.fillRect(0, 0, 1024, 24);
    ctx.fillStyle = '#2d333b';
    ctx.fillRect(0, 476, 1024, 36);

    for (let x = 48; x < 1024; x += 48) {
      ctx.fillStyle = 'rgba(116, 114, 106, 0.22)';
      ctx.fillRect(x, 24, 2, 452);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fillRect(x + 2, 24, 2, 452);
    }

    // 检修门
    ctx.fillStyle = '#e4e1d8';
    ctx.fillRect(58, 206, 86, 252);
    ctx.strokeStyle = '#9ca2aa';
    ctx.lineWidth = 4;
    ctx.strokeRect(58, 206, 86, 252);
    ctx.fillStyle = '#4f5d6e';
    ctx.fillRect(126, 326, 10, 22);

    // 双散热百叶格栅
    [766, 890].forEach((lx) => {
      ctx.fillStyle = '#2a313b';
      ctx.fillRect(lx, 124, 96, 174);
      ctx.fillStyle = '#536070';
      for (let y = 134; y < 290; y += 14) {
        ctx.fillRect(lx + 6, y, 84, 6);
      }
      ctx.strokeStyle = '#b4b8bc';
      ctx.lineWidth = 3;
      ctx.strokeRect(lx, 124, 96, 174);
    });

    // 红蓝双弧太极/海浪圆形港徽（呼应参考图）
    ctx.save();
    ctx.translate(252, 232);
    ctx.fillStyle = '#d62820';
    ctx.beginPath();
    ctx.arc(0, 0, 62, Math.PI * 0.92, Math.PI * 2.02);
    ctx.quadraticCurveTo(22, -16, -6, 4);
    ctx.quadraticCurveTo(-34, 22, -60, 14);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#173c5e';
    ctx.beginPath();
    ctx.arc(0, 0, 62, -Math.PI * 0.04, Math.PI * 0.92);
    ctx.quadraticCurveTo(-24, 18, 6, -4);
    ctx.quadraticCurveTo(36, -24, 61, -8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f3f1ea';
    ctx.beginPath();
    ctx.arc(10, -14, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#173c5e';
    ctx.font = 'bold 104px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('阳逻港', 345, 214);

    ctx.fillStyle = '#b82a1e';
    ctx.font = 'bold 46px "Segoe UI", Arial, sans-serif';
    ctx.fillText('Yangluo Port', 350, 312);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    cache.set('machineryHouse', tex);
    return tex;
  }

  function createBoomSignTexture(code) {
    const key = 'boomSign_' + code;
    if (cache.has(key)) return cache.get(key);
    const THREE = window.THREE;
    const canvas = makeCanvas(256, 96);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#d9381e';
    ctx.fillRect(0, 0, 256, 96);

    ctx.strokeStyle = 'rgba(255, 215, 95, 0.88)';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 88);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 54px "Segoe UI", Consolas, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(code, 128, 50);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    cache.set(key, tex);
    return tex;
  }

  /**
   * 码头/堆场混凝土面 PBR (map + normalMap + roughnessMap)
   *
   * 1 个 tile = 16m x 16m (1024px => 64px/m)，板缝 4m 一道。
   * 关键约束：tile 会在 428m 的场坪上重复约 27 次，因此贴图内只放**低对比度**细节
   * （细骨料、细板缝、微裂纹、小油渍），大尺度的脏污/泛白/积水交给顶点色承担，
   * 否则重复的色块会形成"盖章"图案。
   * 旧实现把 2px 骨料按 repeat(16,10) 铺到 428x204m 上，噪点被拉伸成米级方块，
   * 加上 3.3m 间距的高对比板缝，整体呈"科幻网格地板"。
   */
  function createConcretePBR() {
    if (cache.has('concretePBR')) return cache.get('concretePBR');
    const THREE = window.THREE;
    const S = 1024; // 16m @ 64px/m
    const SLAB = 256; // 4m 一块板

    const mapC = makeCanvas(S, S);
    const mctx = mapC.getContext('2d');
    const hC = makeCanvas(S, S);
    const hctx = hC.getContext('2d');
    const rC = makeCanvas(S, S);
    const rctx = rC.getContext('2d');

    // 真实港口混凝土反照率：中性偏暖的中灰，不是发蓝的亮白
    mctx.fillStyle = '#8c8e8a';
    mctx.fillRect(0, 0, S, S);
    hctx.fillStyle = '#808080';
    hctx.fillRect(0, 0, S, S);
    rctx.fillStyle = '#e6e6e6';
    rctx.fillRect(0, 0, S, S);

    // 逐板色差：4x4 = 16 块，每块明度偏移约 +-3%
    for (let by = 0; by < 4; by++) {
      for (let bx = 0; bx < 4; bx++) {
        const d = ((bx * 7 + by * 13) % 11) - 5; // -5..+5
        const a = Math.abs(d) * 0.006;
        mctx.fillStyle = d > 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
        mctx.fillRect(bx * SLAB, by * SLAB, SLAB, SLAB);
      }
    }

    // 骨料：1px 随机点（约 1.5cm），低对比度
    for (let i = 0; i < 60000; i++) {
      const x = (i * 73) % S;
      const y = (i * 137) % S;
      const up = (i * 29) % 3 === 0;
      mctx.fillStyle = up ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
      mctx.fillRect(x, y, 1, 1);
      const hv = 118 + ((i * 37) % 20);
      hctx.fillStyle = `rgba(${hv},${hv},${hv},0.35)`;
      hctx.fillRect(x, y, 1, 1);
    }

    // 小油渍：半径小、对比度低，避免在 27 次重复中形成可辨认的图案
    for (let i = 0; i < 18; i++) {
      const px = (i * 271) % S;
      const py = (i * 419) % S;
      const rad = 8 + ((i * 17) % 22);
      const g = mctx.createRadialGradient(px, py, rad * 0.2, px, py, rad);
      g.addColorStop(0.0, 'rgba(30, 28, 26, 0.20)');
      g.addColorStop(1.0, 'rgba(30, 28, 26, 0.0)');
      mctx.fillStyle = g;
      mctx.beginPath();
      mctx.arc(px, py, rad, 0, Math.PI * 2);
      mctx.fill();

      const rg = rctx.createRadialGradient(px, py, rad * 0.2, px, py, rad);
      rg.addColorStop(0.0, 'rgba(140, 140, 140, 0.35)');
      rg.addColorStop(1.0, 'rgba(140, 140, 140, 0.0)');
      rctx.fillStyle = rg;
      rctx.beginPath();
      rctx.arc(px, py, rad, 0, Math.PI * 2);
      rctx.fill();
    }

    // 微裂纹：细、暗、短
    for (let i = 0; i < 7; i++) {
      let x = (i * 149) % S;
      let y = (i * 251) % S;
      mctx.strokeStyle = 'rgba(60, 60, 60, 0.28)';
      mctx.lineWidth = 1;
      mctx.beginPath();
      mctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += ((i * 13 + k * 57) % 60) - 30;
        y += ((i * 29 + k * 83) % 60) - 30;
        mctx.lineTo(x, y);
      }
      mctx.stroke();
    }

    // 板缝：每 4m (256px) 一道。线宽 1.5px ≈ 2.3cm、alpha 低，
    // 远看会被 mipmap 抹平（真实场坪从空中看就是一片灰），近看才显出板块
    for (let g = 0; g <= S; g += SLAB) {
      mctx.strokeStyle = 'rgba(58, 58, 60, 0.34)';
      mctx.lineWidth = 1.5;
      mctx.beginPath();
      mctx.moveTo(g, 0);
      mctx.lineTo(g, S);
      mctx.moveTo(0, g);
      mctx.lineTo(S, g);
      mctx.stroke();

      hctx.strokeStyle = '#3a3a3a';
      hctx.lineWidth = 2;
      hctx.beginPath();
      hctx.moveTo(g, 0);
      hctx.lineTo(g, S);
      hctx.moveTo(0, g);
      hctx.lineTo(S, g);
      hctx.stroke();

      // 缝边积水：粗糙度略降
      rctx.strokeStyle = 'rgba(150, 150, 150, 0.5)';
      rctx.lineWidth = 5;
      rctx.beginPath();
      rctx.moveTo(g, 0);
      rctx.lineTo(g, S);
      rctx.moveTo(0, g);
      rctx.lineTo(S, g);
      rctx.stroke();
    }

    const map = new THREE.CanvasTexture(mapC);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(1, 1);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;

    const normalMap = heightCanvasToNormalTexture(hC, 1.0, 1, 1);
    normalMap.wrapS = THREE.RepeatWrapping;
    normalMap.wrapT = THREE.RepeatWrapping;

    const roughnessMap = new THREE.CanvasTexture(rC);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(1, 1);

    const res = { map, normalMap, roughnessMap, metersPerTile: 16 };
    cache.set('concretePBR', res);
    return res;
  }

  function createYardConcreteTexture() {
    return createConcretePBR().map;
  }

  /**
   * 江滩抛石护坡岩块 PBR (map + normalMap)
   */
  function createRiprapPBR() {
    if (cache.has('riprapPBR')) return cache.get('riprapPBR');
    const THREE = window.THREE;
    const mapC = makeCanvas(256, 256);
    const mctx = mapC.getContext('2d');
    const hC = makeCanvas(256, 256);
    const hctx = hC.getContext('2d');

    mctx.fillStyle = '#6d6961';
    mctx.fillRect(0, 0, 256, 256);
    hctx.fillStyle = '#404040';
    hctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 240; i++) {
      const cx = (i * 89) % 256;
      const cy = (i * 53) % 256;
      const rx = 7 + (i % 9);
      const ry = 5 + ((i * 3) % 7);
      const shade = 92 + ((i * 23) % 52);
      mctx.fillStyle = `rgb(${shade},${shade - 4},${shade - 10})`;
      mctx.beginPath();
      mctx.ellipse(cx, cy, rx, ry, (i % 6) * 0.5, 0, Math.PI * 2);
      mctx.fill();

      hctx.fillStyle = `rgb(${155 + (i % 75)},${155 + (i % 75)},${155 + (i % 75)})`;
      hctx.beginPath();
      hctx.ellipse(cx, cy, rx - 1, ry - 1, (i % 6) * 0.5, 0, Math.PI * 2);
      hctx.fill();
    }

    const map = new THREE.CanvasTexture(mapC);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(8, 2);
    map.colorSpace = THREE.SRGBColorSpace;

    const normalMap = heightCanvasToNormalTexture(hC, 2.8, 8, 2);
    const res = { map, normalMap };
    cache.set('riprapPBR', res);
    return res;
  }

  /**
   * 船壳焊接钢板 PBR (normalMap + roughnessMap)
   */
  function createHullPBR() {
    if (cache.has('hullPBR')) return cache.get('hullPBR');
    const THREE = window.THREE;
    const hC = makeCanvas(256, 128);
    const hctx = hC.getContext('2d');
    hctx.fillStyle = '#808080';
    hctx.fillRect(0, 0, 256, 128);
    hctx.strokeStyle = '#4a4a4a';
    hctx.lineWidth = 2;
    for (let x = 0; x <= 256; x += 32) {
      hctx.beginPath();
      hctx.moveTo(x, 0);
      hctx.lineTo(x, 128);
      hctx.stroke();
    }
    for (let y = 0; y <= 128; y += 32) {
      hctx.beginPath();
      hctx.moveTo(0, y);
      hctx.lineTo(256, y);
      hctx.stroke();
    }
    const normalMap = heightCanvasToNormalTexture(hC, 1.3, 4, 1);

    const rC = makeCanvas(256, 128);
    const rctx = rC.getContext('2d');
    rctx.fillStyle = '#7c7c7c';
    rctx.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 400; i++) {
      const v = 90 + ((i * 31) % 60);
      rctx.fillStyle = `rgb(${v},${v},${v})`;
      rctx.fillRect((i * 43) % 256, (i * 29) % 128, 6, 3);
    }
    const roughnessMap = new THREE.CanvasTexture(rC);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(4, 1);

    const res = { normalMap, roughnessMap };
    cache.set('hullPBR', res);
    return res;
  }

  function createPileTexture() {
    if (cache.has('pileTex')) return cache.get('pileTex');
    const THREE = window.THREE;
    const canvas = makeCanvas(128, 256);
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#9fa5ab');
    grad.addColorStop(0.55, '#8c9298');
    grad.addColorStop(0.72, '#4d584b');
    grad.addColorStop(1.0, '#2c352d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 256);

    for (let i = 0; i < 650; i++) {
      const x = (i * 41) % 128;
      const y = (i * 83) % 256;
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      ctx.fillRect(x, y, 3, 5);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    cache.set('pileTex', tex);
    return tex;
  }

  function createChevronTexture() {
    if (cache.has('chevron')) return cache.get('chevron');
    const THREE = window.THREE;
    const canvas = makeCanvas(256, 64);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f3b21a';
    ctx.fillRect(0, 0, 256, 64);

    ctx.fillStyle = '#1b1f24';
    for (let x = -64; x < 320; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 64);
      ctx.lineTo(x + 16, 64);
      ctx.lineTo(x + 48, 0);
      ctx.lineTo(x + 32, 0);
      ctx.closePath();
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    cache.set('chevron', tex);
    return tex;
  }

  function createRoadTexture() {
    if (cache.has('road')) return cache.get('road');
    const THREE = window.THREE;
    const canvas = makeCanvas(256, 256);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#484e57';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 2000; i++) {
      const x = (i * 67) % 256;
      const y = (i * 113) % 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.07)';
      ctx.fillRect(x, y, 2, 2);
    }

    ctx.fillStyle = 'rgba(24, 28, 34, 0.28)';
    ctx.fillRect(46, 0, 32, 256);
    ctx.fillRect(178, 0, 32, 256);

    ctx.fillStyle = '#e8edf2';
    ctx.fillRect(10, 0, 6, 256);
    ctx.fillRect(240, 0, 6, 256);

    ctx.fillStyle = '#f2b824';
    for (let y = 8; y < 256; y += 44) {
      ctx.fillRect(125, y, 6, 24);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 14);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    cache.set('road', tex);
    return tex;
  }

  function createSolarRoofTexture() {
    if (cache.has('solarRoof')) return cache.get('solarRoof');
    const THREE = window.THREE;
    const canvas = makeCanvas(512, 512);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#aab3bd';
    ctx.fillRect(0, 0, 512, 512);

    for (let x = 0; x < 512; x += 16) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.10)';
      ctx.fillRect(x, 0, 4, 512);
    }

    for (let row = 28; row < 480; row += 56) {
      for (let col = 28; col < 480; col += 88) {
        ctx.fillStyle = '#131c2b';
        ctx.fillRect(col, row, 74, 40);
        ctx.strokeStyle = '#5a6879';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(col, row, 74, 40);
        ctx.strokeStyle = 'rgba(130, 185, 235, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(col + 37, row);
        ctx.lineTo(col + 37, row + 40);
        ctx.moveTo(col, row + 20);
        ctx.lineTo(col + 74, row + 20);
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    cache.set('solarRoof', tex);
    return tex;
  }

  function createGrassEmbankmentTexture() {
    if (cache.has('grass')) return cache.get('grass');
    const THREE = window.THREE;
    const canvas = makeCanvas(256, 256);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#4b7b39';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 4200; i++) {
      const x = (i * 97) % 256;
      const y = (i * 53) % 256;
      const g = 90 + ((i * 31) % 58);
      const r = Math.floor(g * 0.64);
      const b = Math.floor(g * 0.42);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x, y, 4, 3);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 2);
    tex.colorSpace = THREE.SRGBColorSpace;
    cache.set('grass', tex);
    return tex;
  }

  function createWakeTexture() {
    if (cache.has('wake')) return cache.get('wake');
    const THREE = window.THREE;
    const canvas = makeCanvas(256, 128);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 128);

    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1;
      const grad = ctx.createLinearGradient(256, 64, 0, 64 + sign * 58);
      grad.addColorStop(0.0, 'rgba(245, 252, 255, 0.72)');
      grad.addColorStop(0.45, 'rgba(230, 245, 255, 0.32)');
      grad.addColorStop(1.0, 'rgba(220, 240, 255, 0.0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(254, 64);
      ctx.lineTo(10, 64 + sign * 56);
      ctx.lineTo(10, 64 + sign * 30);
      ctx.lineTo(254, 64);
      ctx.closePath();
      ctx.fill();
    }

    const centerGrad = ctx.createLinearGradient(256, 64, 30, 64);
    centerGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.55)');
    centerGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = centerGrad;
    ctx.beginPath();
    ctx.ellipse(175, 64, 85, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    cache.set('wake', tex);
    return tex;
  }

  function createGlowTexture() {
    if (cache.has('glow')) return cache.get('glow');
    const THREE = window.THREE;
    const canvas = makeCanvas(128, 128);
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0.0, 'rgba(255, 245, 220, 1.0)');
    grad.addColorStop(0.28, 'rgba(255, 225, 165, 0.55)');
    grad.addColorStop(1.0, 'rgba(255, 200, 120, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    cache.set('glow', tex);
    return tex;
  }

  /**
   * 对岸城市楼体立面贴图 + 夜间窗光自发光贴图。
   * 贴图 1 个周期 = 10 列窗 x 26 层，由 buildFarShore 按每栋楼的真实尺寸计算 UV repeat。
   * 画布左上角保留一块 16x16 的纯色区，供屋顶面采样（屋顶不开窗）。
   */
  function createCityWindowTexture() {
    if (cache.has('cityWindow')) return cache.get('cityWindow');
    const THREE = window.THREE;
    const W = 256;
    const H = 512;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext('2d');
    const eCanvas = makeCanvas(W, H);
    const ectx = eCanvas.getContext('2d');

    ctx.fillStyle = '#aab2bb';
    ctx.fillRect(0, 0, W, H);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, W, H);

    // 楼层分隔带
    for (let y = 0; y < H; y += 16) {
      ctx.fillStyle = 'rgba(116, 124, 134, 0.32)';
      ctx.fillRect(0, y, W, 2);
    }

    // 窗格阵列
    const cols = 10;
    const rows = 26;
    const cw = W / cols;
    const ch = H / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cw + cw * 0.22;
        const y = r * ch + ch * 0.24;
        const w = cw * 0.62;
        const h = ch * 0.56;
        ctx.fillStyle = 'rgba(62, 74, 90, 0.85)';
        ctx.fillRect(x, y, w, h);

        // 夜间亮灯：约 52% 的窗亮
        if ((r * 31 + c * 17) % 100 < 52) {
          const warm = (r * 13 + c * 7) % 100;
          const col = warm < 70 ? '255,214,150' : '206,224,255';
          ectx.fillStyle = `rgba(${col},0.95)`;
          ectx.fillRect(x, y, w, h);
        }
      }
    }

    // 屋顶采样区：左上角 16x16 纯色（画布 y 小 = UV v 大）
    ctx.fillStyle = '#8f979f';
    ctx.fillRect(0, 0, 16, 16);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, 16, 16);

    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;

    const emissiveMap = new THREE.CanvasTexture(eCanvas);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
    emissiveMap.wrapS = THREE.RepeatWrapping;
    emissiveMap.wrapT = THREE.RepeatWrapping;

    const res = { map, emissiveMap, cols, rows };
    cache.set('cityWindow', res);
    return res;
  }

  /**
   * 工业涂装冷轧钢结构 PBR 贴图组（细微漆面颗粒 + 2x2 钢板焊接拼缝 + 铆钉阵列 + 轻微露底金属刮痕）
   * 配合模型米制等比 UV 投影使用，避免在长箱梁/门腿上被拉伸成条纹。
   */
  function createPaintedSteelPBR(baseColor, wear) {
    const key = 'paintedSteel_' + baseColor.toString(16) + '_' + wear.toFixed(2);
    if (cache.has(key)) return cache.get(key);
    const THREE = window.THREE;
    const S = 512;

    const base = new THREE.Color(baseColor);
    const baseR = Math.round(base.r * 255);
    const baseG = Math.round(base.g * 255);
    const baseB = Math.round(base.b * 255);

    const mapC = makeCanvas(S, S);
    const mctx = mapC.getContext('2d');
    const hC = makeCanvas(S, S);
    const hctx = hC.getContext('2d');
    const rC = makeCanvas(S, S);
    const rctx = rC.getContext('2d');

    // 1. 细腻冷轧金属漆底与等向微颗粒（ImageData 一次写入，低对比度 ±4 亮度，无方向性长条纹）
    const mapImg = mctx.createImageData(S, S);
    const hImg = hctx.createImageData(S, S);
    const rImg = rctx.createImageData(S, S);
    const md = mapImg.data;
    const hd = hImg.data;
    const rd = rImg.data;

    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        // 确定性哈希微颗粒
        let n = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
        n = Math.imul(n ^ (n >>> 13), 1274126177);
        const micro = ((n ^ (n >>> 16)) & 0xff) / 255 - 0.5; // [-0.5, 0.5]

        const deltaC = Math.round(micro * 8); // ±4 亮度
        const idx = (y * S + x) * 4;
        md[idx] = Math.max(0, Math.min(255, baseR + deltaC));
        md[idx + 1] = Math.max(0, Math.min(255, baseG + deltaC));
        md[idx + 2] = Math.max(0, Math.min(255, baseB + deltaC));
        md[idx + 3] = 255;

        const hv = Math.round(128 + micro * 6); // ±3 高度
        hd[idx] = hv;
        hd[idx + 1] = hv;
        hd[idx + 2] = hv;
        hd[idx + 3] = 255;

        // 光滑半哑金属漆底 #585858 (88) + 柔和周期光泽微变 [76..100]
        const sheen =
          Math.sin((x / S) * Math.PI * 2) * Math.cos((y / S) * Math.PI * 2) * 8 +
          Math.sin(((x + y) / S) * Math.PI * 4) * 4;
        const rv = Math.round(Math.max(76, Math.min(100, 88 + sheen + micro * 4)));
        rd[idx] = rv;
        rd[idx + 1] = rv;
        rd[idx + 2] = rv;
        rd[idx + 3] = 255;
      }
    }
    mctx.putImageData(mapImg, 0, 0);
    hctx.putImageData(hImg, 0, 0);
    rctx.putImageData(rImg, 0, 0);

    // 2. 2x2 钢板焊接拼缝（g = 0, 256, 512）
    const seams = [0, 256, 512];
    for (let si = 0; si < seams.length; si++) {
      const g = seams[si];
      // Albedo: 2px 深色拼缝 + 紧邻 1px 金属高光倒角
      mctx.fillStyle = 'rgba(14, 18, 22, 0.24)';
      mctx.fillRect(g - 1, 0, 2, S);
      mctx.fillRect(0, g - 1, S, 2);
      mctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      mctx.fillRect(g + 1, 0, 1, S);
      mctx.fillRect(0, g + 1, S, 1);

      // Height: 2px 焊缝微凸 (#9c9c9c) + 1px 细凹槽 (#606060)
      hctx.fillStyle = '#9c9c9c';
      hctx.fillRect(g - 1, 0, 2, S);
      hctx.fillRect(0, g - 1, S, 2);
      hctx.fillStyle = '#606060';
      hctx.fillRect(g + 1, 0, 1, S);
      hctx.fillRect(0, g + 1, S, 1);

      // Roughness: 拼缝凹槽略粗糙 (#8c8c8c)
      rctx.fillStyle = '#8c8c8c';
      rctx.fillRect(g - 1, 0, 3, S);
      rctx.fillRect(0, g - 1, S, 3);
    }

    // 3. 沿拼缝两侧内缩 12px、间隔 32px 绘制精致金属铆钉/螺栓点
    function drawRivet(rx, ry) {
      mctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
      mctx.beginPath();
      mctx.arc(rx + 0.8, ry + 0.8, 2.2, 0, Math.PI * 2);
      mctx.fill();

      mctx.fillStyle = 'rgba(255, 255, 255, 0.20)';
      mctx.beginPath();
      mctx.arc(rx - 0.6, ry - 0.6, 1.8, 0, Math.PI * 2);
      mctx.fill();

      hctx.fillStyle = '#c6c6c6';
      hctx.beginPath();
      hctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
      hctx.fill();

      rctx.fillStyle = '#2c2c2c';
      rctx.beginPath();
      rctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
      rctx.fill();
    }

    const panelLines = [0, 256];
    for (let pi = 0; pi < panelLines.length; pi++) {
      const line = panelLines[pi];
      const leftX = (line - 12 + S) % S;
      const rightX = (line + 12) % S;
      for (let pos = 16; pos < S; pos += 32) {
        drawRivet(leftX, pos);
        drawRivet(rightX, pos);
        drawRivet(pos, leftX);
        drawRivet(pos, rightX);
      }
    }

    // 4. 少量细微银灰露底金属刮痕（沿拼缝边缘点缀，无棕色斑块或长条）
    if (wear > 0) {
      const scuffCount = Math.round(28 * wear);
      mctx.lineCap = 'round';
      for (let i = 0; i < scuffCount; i++) {
        const edge = i % 2 === 0 ? 256 : 0;
        const along = (i * 139 + 29) % S;
        const offset = ((i * 17) % 9) - 4;
        const len = 3 + (i % 7);
        const horizontal = i % 4 < 2;
        const sx = horizontal ? along : (edge + offset + S) % S;
        const sy = horizontal ? (edge + offset + S) % S : along;

        mctx.strokeStyle = 'rgba(175, 186, 198, 0.20)';
        mctx.lineWidth = 1.1;
        mctx.beginPath();
        mctx.moveTo(sx, sy);
        mctx.lineTo(sx + (horizontal ? len : 1), sy + (horizontal ? 1 : len));
        mctx.stroke();

        rctx.strokeStyle = '#2c2c2c';
        rctx.lineWidth = 1.4;
        rctx.beginPath();
        rctx.moveTo(sx, sy);
        rctx.lineTo(sx + (horizontal ? len : 1), sy + (horizontal ? 1 : len));
        rctx.stroke();
      }
    }

    const map = new THREE.CanvasTexture(mapC);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;

    const normalMap = heightCanvasToNormalTexture(hC, 1.35, 1, 1);
    normalMap.wrapS = THREE.RepeatWrapping;
    normalMap.wrapT = THREE.RepeatWrapping;

    const roughnessMap = new THREE.CanvasTexture(rC);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.anisotropy = 4;

    const res = { map, normalMap, roughnessMap };
    cache.set(key, res);
    return res;
  }

  /**
   * 256x256 无缝平铺江面船尾泡沫纹理（R: 镂空蕾丝气泡网 / G: 翻涌白水 FBM / B: 低频扰动噪声）
   */
  function createWaterFoamTexture() {
    if (cache.has('waterFoam')) return cache.get('waterFoam');
    const THREE = window.THREE;
    const S = 256;
    const canvas = makeCanvas(S, S);
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(S, S);
    const data = img.data;

    function hash2(ix, iy, period, seed) {
      const px = ((ix % period) + period) % period;
      const py = ((iy % period) + period) % period;
      let h = (px * 374761393 + py * 668265263 + seed * 1442695041) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    }

    function periodicNoise(u, v, freq, seed) {
      const x = u * freq;
      const y = v * freq;
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = x - ix;
      const fy = y - iy;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const n00 = hash2(ix, iy, freq, seed);
      const n10 = hash2(ix + 1, iy, freq, seed);
      const n01 = hash2(ix, iy + 1, freq, seed);
      const n11 = hash2(ix + 1, iy + 1, freq, seed);
      const nx0 = n00 + (n10 - n00) * sx;
      const nx1 = n01 + (n11 - n01) * sx;
      return nx0 + (nx1 - nx0) * sy;
    }

    function periodicWorley(u, v, cells, seed) {
      const x = u * cells;
      const y = v * cells;
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      let minD1 = 9.0;
      let minD2 = 9.0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = ix + dx;
          const cy = iy + dy;
          const jx = cx + 0.15 + 0.7 * hash2(cx, cy, cells, seed);
          const jy = cy + 0.15 + 0.7 * hash2(cx, cy, cells, seed + 19);
          const d = Math.hypot(x - jx, y - jy);
          if (d < minD1) {
            minD2 = minD1;
            minD1 = d;
          } else if (d < minD2) {
            minD2 = d;
          }
        }
      }
      return { d1: minD1, edge: minD2 - minD1 };
    }

    for (let y = 0; y < S; y++) {
      const v = y / S;
      for (let x = 0; x < S; x++) {
        const u = x / S;

        // R: 镂空蕾丝状白沫与气泡网
        const c1 = periodicWorley(u, v, 10, 11);
        const c2 = periodicWorley(u, v, 20, 37);
        const web1 = Math.max(0, 1.0 - c1.edge * 3.1);
        const web2 = Math.max(0, 1.0 - c2.edge * 2.6);
        const bubbles = Math.max(0, 1.0 - c2.d1 * 2.2) * 0.45;
        const lacy = Math.min(1, web1 * 0.68 + web2 * 0.48 + bubbles);

        // G: 翻涌浓密白水浪团 (multi-octave periodic FBM)
        const fbm =
          periodicNoise(u, v, 4, 5) * 0.45 +
          periodicNoise(u, v, 8, 17) * 0.30 +
          periodicNoise(u, v, 16, 41) * 0.17 +
          periodicNoise(u, v, 32, 73) * 0.08;
        const boil = Math.max(0, Math.min(1, (fbm - 0.18) * 1.45));

        // B: 低频扰动噪声
        const warp =
          periodicNoise(u, v, 3, 97) * 0.65 +
          periodicNoise(u, v, 6, 131) * 0.35;

        const idx = (y * S + x) * 4;
        data[idx] = Math.round(lacy * 255);
        data[idx + 1] = Math.round(boil * 255);
        data[idx + 2] = Math.round(warp * 255);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    cache.set('waterFoam', tex);
    return tex;
  }

  /**
   * 128x128 船尾飞溅水花粒子贴图（中心柔和白水雾 + 周边散落水珠与白沫点，边缘半径 56px 内衰减至 0）
   */
  function createSprayParticleTexture() {
    if (cache.has('sprayParticle')) return cache.get('sprayParticle');
    const THREE = window.THREE;
    const S = 128;
    const canvas = makeCanvas(S, S);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, S, S);

    // 中心柔和白水雾
    const core = ctx.createRadialGradient(64, 64, 2, 64, 64, 34);
    core.addColorStop(0.0, 'rgba(255, 255, 255, 0.88)');
    core.addColorStop(0.42, 'rgba(242, 250, 255, 0.42)');
    core.addColorStop(1.0, 'rgba(230, 246, 255, 0.0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(64, 64, 34, 0, Math.PI * 2);
    ctx.fill();

    // 周边 9 颗大小不一的清晰小水珠/白沫点（严格限制在半径 56px 以内）
    const droplets = [
      { dx: -16, dy: -12, r: 9.5, a: 0.78 },
      { dx: 18, dy: -9, r: 8.0, a: 0.72 },
      { dx: -9, dy: 18, r: 10.0, a: 0.75 },
      { dx: 15, dy: 14, r: 7.5, a: 0.68 },
      { dx: -26, dy: 4, r: 6.5, a: 0.60 },
      { dx: 25, dy: -2, r: 6.0, a: 0.56 },
      { dx: 3, dy: -25, r: 7.0, a: 0.64 },
      { dx: -4, dy: 27, r: 6.2, a: 0.58 },
      { dx: 20, dy: -22, r: 4.8, a: 0.50 },
    ];
    for (let i = 0; i < droplets.length; i++) {
      const d = droplets[i];
      const cx = 64 + d.dx;
      const cy = 64 + d.dy;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, d.r);
      g.addColorStop(0.0, `rgba(255, 255, 255, ${d.a})`);
      g.addColorStop(0.55, `rgba(240, 250, 255, ${d.a * 0.48})`);
      g.addColorStop(1.0, 'rgba(230, 246, 255, 0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, d.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 径向遮罩确保半径 >= 56px 处 alpha 严格归 0
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createRadialGradient(64, 64, 18, 64, 64, 56);
    mask.addColorStop(0.0, 'rgba(255,255,255,1.0)');
    mask.addColorStop(0.7, 'rgba(255,255,255,0.75)');
    mask.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, S, S);
    ctx.globalCompositeOperation = 'source-over';

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    cache.set('sprayParticle', tex);
    return tex;
  }

  /**
   * 斯堪尼亚 R450 高顶前额 "Van de Walle" 标志贴图（白底 + 银灰椭圆弧环 + 深炭灰字标）
   */
  function createTruckRoofBrowTexture() {
    if (cache.has('truckRoofBrow')) return cache.get('truckRoofBrow');
    const THREE = window.THREE;
    const W = 512;
    const H = 160;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f4f6f8';
    ctx.fillRect(0, 0, W, H);

    // 银灰椭圆弧环背景（呼应实车高顶标志）
    ctx.save();
    ctx.translate(W * 0.5, H * 0.54);
    ctx.strokeStyle = '#adb5bf';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.ellipse(0, 0, 176, 62, -0.05, Math.PI * 0.62, Math.PI * 1.92);
    ctx.stroke();

    ctx.strokeStyle = '#bfc7d0';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(0, 0, 176, 62, -0.05, Math.PI * 0.14, Math.PI * 0.48);
    ctx.stroke();

    // 右下角细弧切线
    ctx.strokeStyle = '#f4f6f8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-140, 44);
    ctx.lineTo(-104, 58);
    ctx.moveTo(96, 48);
    ctx.lineTo(132, 30);
    ctx.stroke();
    ctx.restore();

    // "Van de Walle" 深炭灰粗体文字
    ctx.fillStyle = '#1b2026';
    ctx.font = '800 44px "Segoe UI", "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Van de Walle', W * 0.51, H * 0.54);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    cache.set('truckRoofBrow', tex);
    return tex;
  }

  /**
   * 斯堪尼亚前脸 "SCANIA" 金属立体字标贴图
   */
  function createTruckFrontBadgeTexture() {
    if (cache.has('truckFrontBadge')) return cache.get('truckFrontBadge');
    const THREE = window.THREE;
    const W = 512;
    const H = 160;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f4f6f8';
    ctx.fillRect(0, 0, W, H);

    ctx.font = '900 72px "Segoe UI", "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 微弱底影突出金属铭牌厚度
    ctx.fillStyle = 'rgba(20, 26, 34, 0.25)';
    ctx.fillText('SCANIA', W * 0.5 + 2, H * 0.54 + 3);

    const grad = ctx.createLinearGradient(0, H * 0.25, 0, H * 0.8);
    grad.addColorStop(0.0, '#b5bec8');
    grad.addColorStop(0.45, '#7e8894');
    grad.addColorStop(0.55, '#646e7a');
    grad.addColorStop(1.0, '#aab3bd');
    ctx.fillStyle = grad;
    ctx.fillText('SCANIA', W * 0.5, H * 0.53);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    cache.set('truckFrontBadge', tex);
    return tex;
  }

  /**
   * 法国/欧盟白底蓝边前牌照贴图 ("F | FW-733-QX | 35")
   */
  function createTruckPlateTexture() {
    if (cache.has('truckPlate')) return cache.get('truckPlate');
    const THREE = window.THREE;
    const W = 256;
    const H = 64;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f7f9fb';
    ctx.fillRect(0, 0, W, H);

    // 左右蓝色欧盟标识条
    ctx.fillStyle = '#1448a8';
    ctx.fillRect(3, 3, 28, H - 6);
    ctx.fillRect(W - 31, 3, 28, H - 6);

    ctx.fillStyle = '#ffd54a';
    ctx.beginPath();
    ctx.arc(17, 19, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('F', 17, 44);
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.fillText('35', W - 17, 40);

    // 居中车牌号
    ctx.fillStyle = '#15181c';
    ctx.font = '900 32px "Consolas", "Arial", sans-serif';
    ctx.fillText('FW-733-QX', W * 0.5, H * 0.54);

    ctx.strokeStyle = '#252a30';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, W - 3, H - 3);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    cache.set('truckPlate', tex);
    return tex;
  }

  /**
   * 卡车中网深色蜂窝格栅贴图
   */
  function createTruckGrilleMeshTexture() {
    if (cache.has('truckGrilleMesh')) return cache.get('truckGrilleMesh');
    const THREE = window.THREE;
    const S = 256;
    const canvas = makeCanvas(S, S);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#15191f';
    ctx.fillRect(0, 0, S, S);

    ctx.fillStyle = '#090b0e';
    const stepX = 16;
    const stepY = 14;
    for (let row = -1; row <= S / stepY + 1; row++) {
      const ox = (row % 2) * (stepX * 0.5);
      for (let col = -1; col <= S / stepX + 1; col++) {
        const cx = col * stepX + ox;
        const cy = row * stepY;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const ang = (k * Math.PI) / 3 + Math.PI / 6;
          const px = cx + Math.cos(ang) * 5.6;
          const py = cy + Math.sin(ang) * 5.6;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 2);
    tex.anisotropy = 4;
    cache.set('truckGrilleMesh', tex);
    return tex;
  }

  /**
   * 牵引车头侧门涂装贴图（红灰动态条纹 + "Van de Walle" + 车门缝/拉手 + ANGLES MORTS 警示标）
   * flipSide=false 对应 -X 副驾侧（左后右前）；flipSide=true 对应 +X 主驾侧（左前右后），文字均正向可读
   */
  function createTruckSideLiveryTexture(flipSide = false) {
    const key = flipSide ? 'truckSideLivery_R' : 'truckSideLivery_L';
    if (cache.has(key)) return cache.get(key);
    const THREE = window.THREE;
    const S = 512;
    const canvas = makeCanvas(S, S);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f4f6f8';
    ctx.fillRect(0, 0, S, S);

    // 1. 车尾侧向上掠起的鲜红 + 深炭灰动态弧带（随左右侧镜像位置）
    ctx.save();
    if (flipSide) {
      ctx.translate(S, 0);
      ctx.scale(-1, 1);
    }

    // 深炭灰斜弧底带
    ctx.fillStyle = '#232830';
    ctx.beginPath();
    ctx.moveTo(0, 355);
    ctx.quadraticCurveTo(135, 315, 225, 165);
    ctx.lineTo(185, 165);
    ctx.quadraticCurveTo(105, 285, 0, 315);
    ctx.closePath();
    ctx.fill();

    // 鲜红主斜掠条纹
    ctx.fillStyle = '#d61f26';
    ctx.beginPath();
    ctx.moveTo(0, 415);
    ctx.quadraticCurveTo(155, 365, 252, 188);
    ctx.lineTo(220, 188);
    ctx.quadraticCurveTo(130, 330, 0, 365);
    ctx.closePath();
    ctx.fill();

    // 上部细灰动态流线
    ctx.strokeStyle = '#9ea6b0';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(12, 115);
    ctx.quadraticCurveTo(140, 88, 265, 110);
    ctx.stroke();

    // 车门纵缝与黑色拉手
    ctx.strokeStyle = 'rgba(30, 36, 44, 0.28)';
    ctx.lineWidth = 3;
    ctx.strokeRect(185, 195, 270, 290);
    ctx.fillStyle = '#1b2026';
    ctx.fillRect(212, 325, 36, 12);

    // 车门前下部 "ANGLES MORTS" 黄红盲区警示贴标
    ctx.fillStyle = '#f3c623';
    ctx.fillRect(392, 332, 38, 54);
    ctx.strokeStyle = '#d61f26';
    ctx.lineWidth = 3;
    ctx.strokeRect(392, 332, 38, 54);
    ctx.fillStyle = '#1c2026';
    ctx.fillRect(403, 344, 16, 22);
    ctx.fillStyle = '#d61f26';
    ctx.fillRect(396, 372, 30, 9);
    ctx.restore();

    // 2. 车门中部 "Van de Walle" 正向可读文字
    ctx.fillStyle = '#1b2026';
    ctx.font = '800 32px "Segoe UI", "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textX = flipSide ? 245 : 267;
    ctx.fillText('Van de Walle', textX, 272);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    cache.set(key, tex);
    return tex;
  }

  /**
   * 现代前置舰桥集装箱船白色上建正/侧立面贴图（3层甲板分隔线 + 3排x7列内凹方形舷窗 + 夜景自发光）
   */
  function createShipAccommodationTexture() {
    if (cache.has('shipAccommodation')) return cache.get('shipAccommodation');
    const THREE = window.THREE;
    const W = 512;
    const H = 256;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext('2d');
    const eCanvas = makeCanvas(W, H);
    const ectx = eCanvas.getContext('2d');

    ctx.fillStyle = '#f0f3f6';
    ctx.fillRect(0, 0, W, H);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, W, H);

    // 3 层甲板细水平分隔线与淡淡阴影
    const rows = 3;
    const cols = 7;
    const rowH = H / rows;
    const colW = W / cols;

    for (let r = 0; r < rows; r++) {
      const sepY = Math.round(r * rowH);
      ctx.fillStyle = 'rgba(120, 132, 146, 0.25)';
      ctx.fillRect(0, sepY, W, 3);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.fillRect(0, sepY + 3, W, 2);

      for (let c = 0; c < cols; c++) {
        const wx = Math.round(c * colW + colW * 0.28);
        const wy = Math.round(r * rowH + rowH * 0.30);
        const ww = Math.round(colW * 0.44);
        const wh = Math.round(rowH * 0.40);

        // 内凹窗框阴影
        ctx.fillStyle = 'rgba(84, 96, 110, 0.42)';
        ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
        // 深灰蓝窗玻璃
        ctx.fillStyle = '#142230';
        ctx.fillRect(wx, wy, ww, wh);
        // 顶部微弱玻璃反光
        ctx.fillStyle = 'rgba(165, 200, 230, 0.16)';
        ctx.fillRect(wx + 2, wy + 2, ww - 4, Math.max(3, Math.round(wh * 0.24)));

        // 约 55% 舷窗夜间亮暖光
        if ((r * 23 + c * 17 + 5) % 100 < 55) {
          ectx.fillStyle = (r + c) % 3 === 0 ? '#fff2cf' : '#ffd898';
          ectx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        }
      }
    }

    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;

    const emissiveMap = new THREE.CanvasTexture(eCanvas);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;

    const res = { map, emissiveMap };
    cache.set('shipAccommodation', res);
    return res;
  }

  /**
   * 现代前置舰桥全景驾驶室环绕宽窗贴图（10扇倾斜宽窗 + 细斜立柱 + 夜间仪表暗暖光）
   */
  function createShipBridgeWindowTexture() {
    if (cache.has('shipBridgeWindow')) return cache.get('shipBridgeWindow');
    const THREE = window.THREE;
    const W = 512;
    const H = 128;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext('2d');
    const eCanvas = makeCanvas(W, H);
    const ectx = eCanvas.getContext('2d');

    ctx.fillStyle = '#f1f4f7';
    ctx.fillRect(0, 0, W, H);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, W, H);

    // 上下黑色窗沿框带
    ctx.fillStyle = '#1d242d';
    ctx.fillRect(0, 14, W, 8);
    ctx.fillRect(0, H - 26, W, 10);

    // 10 扇连续宽窗 + 细立柱分隔
    const panes = 10;
    const padX = 14;
    const spanW = (W - padX * 2) / panes;
    const topY = 20;
    const botY = H - 24;

    for (let i = 0; i < panes; i++) {
      const x0 = padX + i * spanW + 3;
      const x1 = padX + (i + 1) * spanW - 3;

      ctx.fillStyle = '#0d1a27';
      ctx.beginPath();
      ctx.moveTo(x0, topY);
      ctx.lineTo(x1, topY);
      ctx.lineTo(x1 - 3, botY);
      ctx.lineTo(x0 + 3, botY);
      ctx.closePath();
      ctx.fill();

      // 窗玻璃斜反光
      ctx.fillStyle = 'rgba(160, 200, 232, 0.16)';
      ctx.fillRect(x0 + 4, topY + 4, Math.max(4, (x1 - x0) * 0.45), 10);

      // 夜间驾驶台暖琥珀 / 微青仪表微光
      ectx.fillStyle = i % 3 === 1 ? 'rgba(130, 205, 225, 0.55)' : 'rgba(255, 210, 138, 0.70)';
      ectx.fillRect(x0 + 4, topY + 6, x1 - x0 - 8, botY - topY - 12);
    }

    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;

    const emissiveMap = new THREE.CanvasTexture(eCanvas);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;

    const res = { map, emissiveMap };
    cache.set('shipBridgeWindow', res);
    return res;
  }

  /**
   * 船体舷侧白色文字标识贴图（透明底 alphaTest 镂空：船名 + 英文航线 + 船籍港/载重线 + 吃水标尺）
   */
  function createShipHullTextTexture(cnName, enSubtitle = 'YANGTZE SHIPPING', registryPort = 'WUHAN · 阳逻港') {
    const key = `shipHullText_${cnName}_${enSubtitle}_${registryPort}`;
    if (cache.has(key)) return cache.get(key);
    const THREE = window.THREE;
    const W = 1024;
    const H = 160;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    // 左侧（船艉向）：船籍港与载重线圆环标志
    ctx.strokeStyle = 'rgba(245, 248, 252, 0.92)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(54, 78, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(28, 78);
    ctx.lineTo(80, 78);
    ctx.stroke();

    ctx.fillStyle = '#f5f8fc';
    ctx.font = 'bold 20px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(registryPort, 92, 68);
    ctx.fillStyle = 'rgba(225, 234, 244, 0.85)';
    ctx.font = 'bold 16px "Segoe UI", Arial, sans-serif';
    ctx.fillText('IMO 9684210', 92, 96);

    // 中部：醒目中文船名 + 宽字距英文航线名
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 54px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(cnName, W * 0.50, 62);

    ctx.fillStyle = 'rgba(235, 242, 250, 0.95)';
    ctx.font = '800 24px "Segoe UI", Arial, sans-serif';
    ctx.fillText(enSubtitle.toUpperCase(), W * 0.50, 114);

    // 右侧（船艏向）：球鼻艏标志 + 吃水刻度标尺
    ctx.strokeStyle = 'rgba(245, 248, 252, 0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(W - 88, 62, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W - 88, 62, 4, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#f5f8fc';
    ctx.textAlign = 'right';
    ctx.font = 'bold 18px Consolas, Arial, sans-serif';
    ctx.fillText('6M', W - 26, 48);
    ctx.fillText('4M', W - 26, 86);
    ctx.fillText('2M', W - 26, 124);
    for (let y = 44; y <= 128; y += 14) {
      ctx.fillRect(W - 20, y, y % 28 === 16 ? 12 : 7, 3);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    cache.set(key, tex);
    return tex;
  }

  window.PortTwin.Textures = {
    createWaterNormalMap,
    getContainerPBRMaps,
    createContainerLiveryTexture,
    createContainerTexture,
    createSteelPBR,
    createPaintedSteelPBR,
    createMachineryHouseTexture,
    createBoomSignTexture,
    createConcretePBR,
    createYardConcreteTexture,
    createRiprapPBR,
    createHullPBR,
    createPileTexture,
    createChevronTexture,
    createRoadTexture,
    createSolarRoofTexture,
    createGrassEmbankmentTexture,
    createCityWindowTexture,
    createWakeTexture,
    createWaterFoamTexture,
    createSprayParticleTexture,
    createTruckRoofBrowTexture,
    createTruckFrontBadgeTexture,
    createTruckPlateTexture,
    createTruckGrilleMeshTexture,
    createTruckSideLiveryTexture,
    createShipAccommodationTexture,
    createShipBridgeWindowTexture,
    createShipHullTextTexture,
    createGlowTexture,
  };
})();
