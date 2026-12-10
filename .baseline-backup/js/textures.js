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

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        // 多频整数周期正弦叠加，保证四边无缝平铺
        let h = 0;
        h += Math.sin(TAU * (u * 2 + v * 1)) * 0.28;
        h += Math.cos(TAU * (u * 3 - v * 2 + 0.3)) * 0.22;
        h += Math.sin(TAU * (u * 5 + v * 4 + 0.7)) * 0.16;
        h += Math.cos(TAU * (u * 8 - v * 6 + 0.2)) * 0.12;
        h += Math.sin(TAU * (u * 13 + v * 11)) * 0.08;
        h += Math.cos(TAU * (u * 21 - v * 17 + 0.4)) * 0.05;

        const val = Math.max(0, Math.min(255, Math.round((h * 0.5 + 0.5) * 255)));
        const idx = (y * size + x) * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    const normalTex = heightCanvasToNormalTexture(hCanvas, 2.4, 1, 1);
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
   * 岸桥白色机房外立面精细纹理："阳逻港 Yangluo Port"
   */
  function createMachineryHouseTexture() {
    if (cache.has('machineryHouse')) return cache.get('machineryHouse');
    const THREE = window.THREE;
    const canvas = makeCanvas(1024, 512);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#eff3f8';
    ctx.fillRect(0, 0, 1024, 512);

    ctx.fillStyle = '#cfd7e2';
    ctx.fillRect(0, 0, 1024, 24);
    ctx.fillRect(0, 484, 1024, 28);

    for (let x = 48; x < 1024; x += 48) {
      ctx.fillStyle = 'rgba(110, 128, 148, 0.25)';
      ctx.fillRect(x, 24, 2, 460);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.fillRect(x + 2, 24, 2, 460);
    }

    ctx.fillStyle = '#dce3ec';
    ctx.fillRect(58, 210, 86, 256);
    ctx.strokeStyle = '#9aa8b8';
    ctx.lineWidth = 4;
    ctx.strokeRect(58, 210, 86, 256);
    ctx.fillStyle = '#4f5d6e';
    ctx.fillRect(126, 330, 10, 22);

    [760, 885].forEach((lx) => {
      ctx.fillStyle = '#2d3947';
      ctx.fillRect(lx, 126, 98, 176);
      ctx.fillStyle = '#536478';
      for (let y = 136; y < 294; y += 14) {
        ctx.fillRect(lx + 6, y, 86, 6);
      }
      ctx.strokeStyle = '#b4c0ce';
      ctx.lineWidth = 3;
      ctx.strokeRect(lx, 126, 98, 176);
    });

    ctx.save();
    ctx.translate(250, 240);
    ctx.strokeStyle = '#0d5ea8';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(0, 0, 56, Math.PI * 0.12, Math.PI * 1.48);
    ctx.stroke();
    ctx.fillStyle = '#1890ff';
    ctx.beginPath();
    ctx.arc(12, -12, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#0c3766';
    ctx.font = 'bold 104px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('阳逻港', 345, 220);

    ctx.fillStyle = '#255c94';
    ctx.font = 'bold 46px "Segoe UI", Arial, sans-serif';
    ctx.fillText('Yangluo Port', 350, 318);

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

    ctx.fillStyle = '#d62e1f';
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
   * 风化混凝土场坪 4A PBR 贴图组 (map + normalMap + roughnessMap)
   */
  function createConcretePBR() {
    if (cache.has('concretePBR')) return cache.get('concretePBR');
    const THREE = window.THREE;

    const mapC = makeCanvas(512, 512);
    const mctx = mapC.getContext('2d');
    const heightC = makeCanvas(512, 512);
    const hctx = heightC.getContext('2d');
    const roughC = makeCanvas(512, 512);
    const rctx = roughC.getContext('2d');

    mctx.fillStyle = '#b9bdc2';
    mctx.fillRect(0, 0, 512, 512);
    hctx.fillStyle = '#828282';
    hctx.fillRect(0, 0, 512, 512);
    rctx.fillStyle = '#d4d4d4';
    rctx.fillRect(0, 0, 512, 512);

    // 骨料肌理与湿痕斑块
    for (let i = 0; i < 8000; i++) {
      const x = (i * 73) % 512;
      const y = (i * 137) % 512;
      const v = 158 + ((i * 29) % 48);
      mctx.fillStyle = `rgb(${v},${v + 1},${v + 2})`;
      mctx.fillRect(x, y, 2, 2);

      const hv = 112 + ((i * 37) % 34);
      hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hctx.fillRect(x, y, 2, 2);
    }

    // 微湿润高光区与胎印粗糙变化
    for (let i = 0; i < 36; i++) {
      const px = (i * 131) % 512;
      const py = (i * 197) % 512;
      const rad = 18 + (i % 24);
      mctx.fillStyle = 'rgba(90, 96, 102, 0.09)';
      mctx.beginPath();
      mctx.arc(px, py, rad, 0, Math.PI * 2);
      mctx.fill();

      rctx.fillStyle = 'rgba(135, 135, 135, 0.45)';
      rctx.beginPath();
      rctx.arc(px, py, rad, 0, Math.PI * 2);
      rctx.fill();
    }

    // 板块伸缩缝凹槽
    mctx.strokeStyle = 'rgba(70, 75, 84, 0.48)';
    mctx.lineWidth = 2;
    hctx.strokeStyle = '#2c2c2c';
    hctx.lineWidth = 3;
    for (let g = 0; g <= 512; g += 64) {
      mctx.beginPath();
      mctx.moveTo(g, 0);
      mctx.lineTo(g, 512);
      mctx.moveTo(0, g);
      mctx.lineTo(512, g);
      mctx.stroke();

      hctx.beginPath();
      hctx.moveTo(g, 0);
      hctx.lineTo(g, 512);
      hctx.moveTo(0, g);
      hctx.lineTo(512, g);
      hctx.stroke();
    }

    const map = new THREE.CanvasTexture(mapC);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(16, 10);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;

    const normalMap = heightCanvasToNormalTexture(heightC, 1.8, 16, 10);

    const roughnessMap = new THREE.CanvasTexture(roughC);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(16, 10);

    const res = { map, normalMap, roughnessMap };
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

    ctx.fillStyle = '#1670c4';
    ctx.fillRect(0, 0, 512, 512);

    for (let x = 0; x < 512; x += 16) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(x, 0, 4, 512);
    }

    for (let row = 28; row < 480; row += 56) {
      for (let col = 28; col < 480; col += 88) {
        ctx.fillStyle = '#0f233c';
        ctx.fillRect(col, row, 74, 40);
        ctx.strokeStyle = '#7bb4eb';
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

  /**
   * 柔美体积感积云贴图
   */
  function createCloudTexture() {
    if (cache.has('cloud')) return cache.get('cloud');
    const THREE = window.THREE;
    const canvas = makeCanvas(256, 128);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 128);

    const puffs = [
      [128, 68, 52],
      [84, 72, 40],
      [172, 74, 42],
      [104, 52, 38],
      [152, 54, 36],
      [54, 80, 28],
      [204, 82, 26],
    ];
    puffs.forEach(([x, y, r]) => {
      const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
      g.addColorStop(0.0, 'rgba(255, 255, 255, 0.78)');
      g.addColorStop(0.55, 'rgba(248, 252, 255, 0.36)');
      g.addColorStop(1.0, 'rgba(248, 252, 255, 0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    cache.set('cloud', tex);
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

  window.PortTwin.Textures = {
    createWaterNormalMap,
    getContainerPBRMaps,
    createContainerLiveryTexture,
    createContainerTexture,
    createSteelPBR,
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
    createCloudTexture,
    createWakeTexture,
    createGlowTexture,
  };
})();
