/**
 * 大气透视 (Aerial Perspective)
 *
 * 4A 游戏画面里"远处发灰发蓝、越远越淡、迎着太阳方向偏暖"的那层空气感，
 * Three.js 自带的 FogExp2 做不到 —— 它只按视距做均匀指数衰减，既不管高度，
 * 也不管视线与太阳的夹角。本模块在**不改动任何材质代码**的前提下：
 *
 *   1. 覆盖 THREE.ShaderChunk 的 fog_* 四个片段（所有内置材质与带 fog 的 ShaderMaterial 都会走这里）；
 *   2. 用解析积分实现"指数高度雾"：视线穿过密度随高度指数衰减的大气层，
 *      光学厚度 od = exp(-k·h0) · (1 - exp(-k·dy·t)) / (k·dy)；
 *   3. 雾色朝太阳方向按 pow(dot(ray, sun), 6) 混入暖色（米氏前向散射近似）；
 *   4. 通过共享 uniform 对象给每个材质注入参数，一次 setSun() 全场景生效。
 *
 * 必须在任何材质首次编译之前调用 install(THREE)（main.js 在建场景之前调用）。
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  const shared = {
    uAerialSunDir: { value: null },
    uAerialSunColor: { value: null },
    // x: 高度衰减系数 k (1/m)  y: 基准高度 (m)  z: 太阳前向散射强度  w: 雾不透明度上限
    uAerialParams: { value: null },
  };

  let installed = false;

  function install(THREE) {
    if (installed) return;
    installed = true;

    shared.uAerialSunDir.value = new THREE.Vector3(0.4, 0.5, 0.6).normalize();
    shared.uAerialSunColor.value = new THREE.Color(0xfff0d8);
    shared.uAerialParams.value = new THREE.Vector4(1 / 140, 0, 0.55, 0.97);

    THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogViewPos;
#endif
`;

    THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogViewPos = mvPosition.xyz;
#endif
`;

    THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogViewPos;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  uniform vec3 uAerialSunDir;
  uniform vec3 uAerialSunColor;
  uniform vec4 uAerialParams;
#endif
`;

    THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  float aerialDist = length( vFogViewPos );
  // 视空间 -> 世界方向（viewMatrix 的旋转部分求逆 = 转置，右乘即可）
  vec3 aerialRay = normalize( ( vec4( vFogViewPos, 0.0 ) * viewMatrix ).xyz );
  float aerialK = max( uAerialParams.x, 1e-5 );
  float aerialH0 = clamp( cameraPosition.y - uAerialParams.y, -40.0, 4000.0 );
  float aerialDy = aerialRay.y;
  float aerialOd;
  if ( abs( aerialDy ) > 1e-3 ) {
    float e = exp( clamp( - aerialK * aerialDy * aerialDist, -24.0, 24.0 ) );
    aerialOd = exp( - aerialK * aerialH0 ) * ( 1.0 - e ) / ( aerialK * aerialDy );
  } else {
    aerialOd = exp( - aerialK * aerialH0 ) * aerialDist;
  }
  aerialOd = max( aerialOd, 0.0 );
  #ifdef FOG_EXP2
    // 朗伯-比尔消光：透过率 I/I0 = exp(-τ)，τ = 消光系数 × 沿视线积分的光学厚度。
    // 原先再套一层平方（1 - exp(-τ²)）会把 τ<1 处的雾量系统性压低约一半。
    float fogFactor = 1.0 - exp( - fogDensity * aerialOd );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, aerialOd );
  #endif
  float aerialSun = pow( max( dot( aerialRay, uAerialSunDir ), 0.0 ), 6.0 );
  vec3 aerialColor = mix( fogColor, uAerialSunColor, clamp( aerialSun * uAerialParams.z, 0.0, 1.0 ) );
  fogFactor = min( fogFactor, uAerialParams.w );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, aerialColor, fogFactor );
#endif
`;
  }

  function patchMaterial(mat) {
    if (!mat || mat.userData.__aerialPatched) return;
    mat.userData.__aerialPatched = true;
    if (mat.fog === false) return;
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = function (shader, renderer) {
      if (typeof prev === 'function') prev.call(this, shader, renderer);
      shader.uniforms.uAerialSunDir = shared.uAerialSunDir;
      shader.uniforms.uAerialSunColor = shared.uAerialSunColor;
      shader.uniforms.uAerialParams = shared.uAerialParams;
    };
    mat.needsUpdate = true;
  }

  function patchScene(scene) {
    scene.traverse((obj) => {
      const m = obj.material;
      if (!m) return;
      if (Array.isArray(m)) m.forEach(patchMaterial);
      else patchMaterial(m);
    });
  }

  /**
   * @param {THREE.Vector3} sunDir  指向太阳的单位向量
   * @param {number} sunTintHex     太阳方向雾色
   * @param {{falloff?:number, base?:number, inscatter?:number, maxOpacity?:number}} opts
   */
  function setSun(sunDir, sunTintHex, opts) {
    if (!installed) return;
    shared.uAerialSunDir.value.copy(sunDir).normalize();
    shared.uAerialSunColor.value.setHex(sunTintHex);
    const p = shared.uAerialParams.value;
    if (opts) {
      if (opts.falloff !== undefined) p.x = opts.falloff;
      if (opts.base !== undefined) p.y = opts.base;
      if (opts.inscatter !== undefined) p.z = opts.inscatter;
      if (opts.maxOpacity !== undefined) p.w = opts.maxOpacity;
    }
  }

  window.PortTwin.Aerial = { install, patchScene, patchMaterial, setSun, shared };
})();
