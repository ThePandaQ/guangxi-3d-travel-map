import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SPOTS, TIERS, KINDS } from './spots.js';
import GEO from '../data/geo_world.json';
import PHOTOS from '../photos_data.json';
import audio from './audio.js';
import DEM from '../data/dem.json';
import MASK from '../data/mask.json';
import {
  toWorld, terrainY, cityIdAt, terrain, terrainWire, holoUniforms,
  buildBorderLine, buildProjector,
  WX0, WX1, WZ0, WZ1,
} from './terrain.js';

// ---------- 渲染器 ----------
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({
  canvas, antialias: true, alpha: false, powerPreference: 'high-performance'
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050a14);
scene.fog = new THREE.Fog(0x050a14, 1400, 4200);

const camera = new THREE.PerspectiveCamera(38, 1, 1, 9000);

// ---------- 辉光后期 ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.42, 0.55, 0.72);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ---------- 灯光 ----------
scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x1a2433, 0.75));
const sun = new THREE.DirectionalLight(0xfff2d6, 1.55);
sun.position.set(-260, 520, 340);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -520; sun.shadow.camera.right = 520;
sun.shadow.camera.top = 460; sun.shadow.camera.bottom = -460;
sun.shadow.camera.near = 100; sun.shadow.camera.far = 1500;
sun.shadow.bias = -0.0005;
scene.add(sun);
const rim = new THREE.DirectionalLight(0x6fb6ff, 0.5);
rim.position.set(400, 200, -300);
scene.add(rim);

// ---------- 全息地形（DEM 高程 + 全息着色） ----------
scene.add(terrain);
scene.add(terrainWire);
scene.add(buildBorderLine());
const projector = buildProjector();
scene.add(projector.group);

// 底座光晕
{
  // 底板贴合地形范围（原来 R*2.6 的方形板远超地形，形成多余的外围地盘）
  const g = new THREE.PlaneGeometry((WX1 - WX0) * 1.06, (WZ1 - WZ0) * 1.06);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      varying vec2 vUv;
      void main(){
        // 矩形柔边：靠近边缘渐隐，不留硬边
        vec2 e = min(vUv, 1.0 - vUv);
        float a = smoothstep(0.0, 0.16, min(e.x, e.y));
        gl_FragColor = vec4(0.03,0.20,0.32, a*0.26);
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(projector.CX, projector.y0 - 0.2, projector.CZ);
  scene.add(mesh);
}

// 悬浮数据微粒
const motes = (() => {
  const N = 420;
  const pos = new Float32Array(N * 3);
  const seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = WX0 + Math.random() * (WX1 - WX0);
    pos[i * 3 + 1] = Math.random() * 90 - 6;
    pos[i * 3 + 2] = WZ0 + Math.random() * (WZ1 - WZ0);
    seed[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: holoUniforms.uTime },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aSeed; uniform float uTime; varying float vA;
      void main(){
        vec3 p = position;
        p.y = mod(p.y + uTime * (4.0 + aSeed*6.0), 96.0) - 6.0;
        vA = (0.35 + 0.65*aSeed) * smoothstep(-6.0, 10.0, p.y) * (1.0 - smoothstep(70.0, 90.0, p.y));
        vec4 mv = modelViewMatrix * vec4(p,1.0);
        gl_PointSize = (1.4 + aSeed*2.0) * (300.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * vA;
        gl_FragColor = vec4(0.35,0.80,0.95, a*0.45);
      }`,
  });
  const pts = new THREE.Points(g, m);
  pts.renderOrder = 3;
  scene.add(pts);
  return pts;
})();

// ---------- 文字精灵（屏幕尺寸恒定） ----------
function makeTextSprite(text, opts = {}) {
  const fs = opts.fs || 44, pad = 12;
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const font = `600 ${fs}px "Microsoft YaHei","PingFang SC",sans-serif`;
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + pad * 2;
  const h = fs + pad * 2;
  c.width = w; c.height = h;
  g.font = font; g.textBaseline = 'middle'; g.textAlign = 'center';
  if (opts.bg) {
    g.fillStyle = opts.bg;
    const r = h / 2;
    g.beginPath(); g.moveTo(r, 0); g.arcTo(w, 0, w, h, r); g.arcTo(w, h, 0, h, r);
    g.arcTo(0, h, 0, 0, r); g.arcTo(0, 0, w, 0, r); g.closePath(); g.fill();
  }
  g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 8;
  g.fillStyle = opts.color || '#ffffff';
  g.fillText(text, w / 2, h / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  const mat = new THREE.SpriteMaterial({
    map: tex, transparent: true, depthTest: false, depthWrite: false,
    sizeAttenuation: false
  });
  const sp = new THREE.Sprite(mat);
  sp.userData.cw = w; sp.userData.ch = h;
  sp.userData.px = opts.px || 26;
  sp.renderOrder = opts.order || 5;
  return sp;
}

// ---------- 标签（统一挂到 scene，由避让算法接管位置与显隐） ----------
const labels = [];

GEO.cities.forEach((c) => {
  const [x, z] = toWorld(c.center[0], c.center[1]);
  const sp = makeTextSprite(c.name, { fs: 40, color: '#ffffff', bg: 'rgba(6,14,26,0.74)', px: 25, order: 4 });
  scene.add(sp);
  labels.push({
    sp, pin: null, prio: 500, off: null, tOp: 1, want: 1, shown: 1, hold: 0, always: true,
    anchor: new THREE.Vector3(x, terrainY(c.center[0], c.center[1]) + 5, z), worldOff: 0
  });
});

// ---------- 图钉 ----------
const pins = [];
const pinGroup = new THREE.Group();
scene.add(pinGroup);

// 悬浮棱角体：八面体（钻石形），不用圆柱立柱
const gemGeo = new THREE.OctahedronGeometry(1, 0);
const tetherGeo = new THREE.CylinderGeometry(0.16, 0.16, 1, 6, 1, true);
tetherGeo.translate(0, 0.5, 0);
const ringGeo = new THREE.RingGeometry(3.4, 5.2, 40);
ringGeo.rotateX(-Math.PI / 2);
const haloTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.16)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();

// 悬浮高度与棱角体尺寸按层级区分
const PIN_H = { 3: 46, 2: 31, 1: 19 };
const GEM_S = { 3: 6.4, 2: 5.0, 1: 3.8 };

// 全息光柱材质：自下而上渐隐 + 流动光纹
const beamShader = (col, glow) => new THREE.ShaderMaterial({
  uniforms: { uCol: { value: col }, uGlow: { value: glow }, uTime: holoUniforms.uTime },
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `
    uniform vec3 uCol; uniform float uGlow, uTime; varying vec2 vUv;
    void main(){
      float a = mix(0.10, 0.55, vUv.y);
      a *= 0.80 + 0.20*sin(vUv.y*30.0 - uTime*6.0);
      a *= 0.65 + uGlow*0.75;
      gl_FragColor = vec4(uCol * (1.05 + uGlow*0.65), a);
    }`,
});

SPOTS.forEach((sp) => {
  const t = TIERS[sp.tier];
  const [x, z] = toWorld(sp.lng, sp.lat);
  const h = PIN_H[sp.tier];
  const col = new THREE.Color(t.color);
  // 立于真实地表（海岸线兜底）；略微抬升避免与海面/地表重合闪烁
  const baseY = (terrainY(sp.lng, sp.lat) ?? 0) + 0.9;
  const g = new THREE.Group();
  g.position.set(x, baseY, z);

  // 地面细光丝（仅作定位参考，很淡）
  const stemMat = beamShader(col, 0);
  const stem = new THREE.Mesh(tetherGeo, stemMat);
  stem.scale.set(1, h, 1);
  stem.renderOrder = 6;
  g.add(stem);

  // 悬浮棱角体：八面体，平面着色保留棱角
  const headMat = new THREE.MeshStandardMaterial({
    color: col, emissive: col, emissiveIntensity: 0.55, roughness: 0.25, metalness: 0.2,
    flatShading: true, transparent: true, opacity: 0.96,
  });
  const head = new THREE.Mesh(gemGeo, headMat);
  const gs = GEM_S[sp.tier];
  head.scale.set(gs * 0.78, gs * 1.18, gs * 0.78);   // 拉长成钻石形
  head.position.y = h;
  head.renderOrder = 7;
  g.add(head);

  // 棱角体线框勾边，强化"棱角"观感
  const edgeMat = new THREE.LineBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false,
  });
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(gemGeo), edgeMat);
  head.add(edges);

  // 常亮底座圆盘（让图钉在起伏地形上始终可辨）
  const discMat = new THREE.MeshBasicMaterial({
    color: col, transparent: true, opacity: 0.55, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.6, 28).rotateX(-Math.PI / 2), discMat);
  disc.position.y = 0.25;
  disc.renderOrder = 5;
  g.add(disc);

  // 底部脉冲环
  const ringMat = new THREE.MeshBasicMaterial({
    color: col, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.35;
  g.add(ring);

  // 头部光晕（当前站才显示）
  const haloMat = new THREE.SpriteMaterial({
    map: haloTex, color: col, transparent: true, opacity: 0, depthWrite: false,
    depthTest: false, blending: THREE.AdditiveBlending
  });
  const halo = new THREE.Sprite(haloMat);
  halo.position.y = h;
  halo.scale.set(16, 16, 1);
  halo.renderOrder = 20;
  g.add(halo);

  // 当前站点光源
  const light = new THREE.PointLight(col, 0, 90, 1.6);
  light.position.y = h;
  g.add(light);

  // 名称标签（挂在 scene，位置由避让算法决定）
  const label = makeTextSprite(sp.name, {
    fs: 34, color: '#ffffff', bg: 'rgba(12,20,32,0.78)', px: 26, order: 8
  });
  scene.add(label);

  pinGroup.add(g);
  pins.push({
    spot: sp, group: g, stem, head, ring, halo, light, label, edges, edgeMat,
    stemMat, headMat, ringMat, haloMat, baseH: h, baseColor: col,
    world: new THREE.Vector3(x, baseY + h, z), baseY, cityId: cityIdAt(sp.lng, sp.lat), gemS: gs,
    glow: 0, fromGlow: 0, targetGlow: 0, glowT: 1, hover: 0
  });
  labels.push({
    sp: label, pin: pins[pins.length - 1], prio: 10 + sp.tier * 5,
    off: null, tOp: 1, want: 1, shown: 1, hold: 0,
    anchor: new THREE.Vector3(x, baseY + h, z), worldOff: 0
  });
});

// ---------- 标签避让 ----------
// 屏幕尺寸恒定 + 贪心放置：当前站优先，其次按层级；冲突则上下挪位，仍冲突则淡出
const OFFS = [0, -30, 30, -60, 60, -90];
const HOLD = 4;              // 滞回次数（配合每 3 帧评估一次 ≈ 0.2s）
let declutterTick = 0;
const _v = new THREE.Vector3();
let hoverId = null;

function layoutLabelScales() {
  const fovK = lastH / (2 * Math.tan(camera.fov * Math.PI / 360));
  if (!(fovK > 0)) return;
  labels.forEach((L) => {
    const h = L.sp.userData.px / fovK;
    L.sp.scale.set(h * (L.sp.userData.cw / L.sp.userData.ch), h, 1);
  });
}

function declutter() {
  const W = lastW, H = lastH;
  if (W < 2 || H < 2) return;
  const fovK = H / (2 * Math.tan(camera.fov * Math.PI / 360));
  // 世界 Y 轴在屏幕上的投影系数：相机越接近俯视，世界 Y 越不产生屏幕位移
  const sinP = Math.max(0.08, Math.sin(ctrl.polar));
  const items = [];
  for (const L of labels) {
    if (L.pin && !L.pin.group.visible) { L.want = 0; continue; }
    const v = _v.copy(L.anchor).project(camera);
    if (v.z > 1 || v.z < -1) { L.want = 0; continue; }
    const sx = (v.x * 0.5 + 0.5) * W;
    const sy = (-v.y * 0.5 + 0.5) * H;
    const sw = L.sp.scale.x * fovK;
    const sh = L.sp.scale.y * fovK;
    if (sx < -sw || sx > W + sw || sy < -sh || sy > H + sh) { L.want = 0; continue; }
    const d = camera.position.distanceTo(L.anchor);
    // 点位增多后按缩放级别收缩低层级标签：远景只留顶级名片与市名，放大后再出现经典/秘境
    const focus = L.pin && (L.pin.spot.id === activeId || L.pin.spot.id === hoverId);
    // 航线模式下只保留路线站点与市名，避免上百个景点标签压住红线
    if (L.pin && document.body.classList.contains("route-mode") &&
        !routeState.ids.includes(L.pin.spot.id) && !focus) {
      L.want = 0; continue;
    }
    if (L.pin && !focus) {
      const maxD = L.pin.spot.tier === 3 ? Infinity : L.pin.spot.tier === 2 ? 1150 : 760;
      if (d > maxD) { L.want = 0; continue; }
    }
    items.push({ L, sx, sy, sw, sh, d });
  }
  items.sort((a, b) => {
    const pa = a.L.prio + (a.L.pin && a.L.pin.spot.id === activeId ? 1000 : 0) +
      (a.L.pin && a.L.pin.spot.id === hoverId ? 500 : 0);
    const pb = b.L.prio + (b.L.pin && b.L.pin.spot.id === activeId ? 1000 : 0) +
      (b.L.pin && b.L.pin.spot.id === hoverId ? 500 : 0);
    return pb !== pa ? pb - pa : a.sy - b.sy;
  });
  // 精确计算：把候选偏移换算成世界 Y 偏移后真实投影。
  // （不能用「屏幕 Y 减偏移像素」近似 —— 世界 Y 偏移会因透视同时改变屏幕 X）
  const _pp = new THREE.Vector3();
  const rectOf = (it, off) => {
    const wy = off * it.d / (fovK * sinP);
    _pp.set(it.L.anchor.x, it.L.anchor.y + wy, it.L.anchor.z).project(camera);
    const sx = (_pp.x * 0.5 + 0.5) * W;
    const sy = (-_pp.y * 0.5 + 0.5) * H;
    return { x0: sx - it.sw / 2 - 3, x1: sx + it.sw / 2 + 3,
             y0: sy - it.sh / 2 - 2, y1: sy + it.sh / 2 + 2, L: it.L };
  };
  const prioOf = (L) => L.prio +
    (L.pin && L.pin.spot.id === activeId ? 1000 : 0) +
    (L.pin && L.pin.spot.id === hoverId ? 500 : 0);

  const placed = [];
  const tryPlace = (it, ignoreResv) => {
    const L = it.L;
    const order = L.off != null ? [L.off, ...OFFS.filter((o) => o !== L.off)] : OFFS;
    for (const o of order) {
      const r = rectOf(it, o);
      let hit = false;
      for (const p of placed) {
        if (p.L === L) continue;
        if (ignoreResv && p.resv) continue;
        if (r.x0 < p.x1 && r.x1 > p.x0 && r.y0 < p.y1 && r.y1 > p.y0) { hit = true; break; }
      }
      if (!hit) { L.off = o; L.want = 1; L.worldOff = o * it.d / (fovK * sinP); placed.push(r); return true; }
    }
    L.want = 0;
    return false;
  };

  // 第 0 阶段：市名标签优先占位，且始终可见（不允许被景点标签挤掉）
  for (const it of items) {
    if (!it.L.always) continue;
    const L = it.L;
    const order = L.off != null ? [L.off, ...OFFS.filter((o) => o !== L.off)] : OFFS;
    for (const o of order) {
      const r = rectOf(it, o);
      if (!placed.some((p) => r.x0 < p.x1 && r.x1 > p.x0 && r.y0 < p.y1 && r.y1 > p.y0)) { placed.push(r); break; }
    }
    L.off = order[0]; L.want = 1; L.shown = 1; L.worldOff = L.off * it.d / (fovK * sinP);
  }
  // 第 1 阶段：当前站 / 悬停站优先占位（不被其它标签挤开）
  for (const it of items) {
    const L = it.L;
    if (L.always) continue;
    if (L.pin && (L.pin.spot.id === activeId || L.pin.spot.id === hoverId)) tryPlace(it, true);
  }
  // 第 2 阶段：其余仍显示的标签先占住原位（避免新标签压到正在淡出的标签上）。
  // 但若它与已放置的高优先标签（当前站/市名）冲突，则不预占，让其重新找位置或隐藏。
  for (const it of items) {
    const L = it.L;
    if (L.always) continue;
    if (L.pin && (L.pin.spot.id === activeId || L.pin.spot.id === hoverId)) continue;
    if (L.sp.material.opacity > 0.08 && L.off != null) {
      const r = rectOf(it, L.off);
      const clash = placed.some((p) => r.x0 < p.x1 && r.x1 > p.x0 && r.y0 < p.y1 && r.y1 > p.y0);
      if (!clash) { r.resv = true; placed.push(r); }
    }
  }
  // 第 3 阶段：其余标签按优先级贪心放置
  for (const it of items) {
    const L = it.L;
    if (L.always) continue;
    if (L.pin && (L.pin.spot.id === activeId || L.pin.spot.id === hoverId)) continue;
    tryPlace(it, false);
  }
  // 滞回：目标状态需连续保持若干次评估才生效，避免镜头飞行中标签反复闪进闪出
  for (const L of labels) {
    if (L.want === L.shown) { L.hold = 0; }
    else if (++L.hold >= HOLD) { L.shown = L.want; L.hold = 0; }
    L.tOp = L.shown ? 1 : 0;
  }
}

// ---------- 相机控制 ----------
const ctrl = {
  target: new THREE.Vector3(0, 0, 0),
  dist: 980, polar: 0.88, azim: 0.0,
  tTarget: new THREE.Vector3(0, 0, 0), tDist: 980, tPolar: 0.88, tAzim: 0.0,
  dragging: false, mode: 'pan', lastX: 0, lastY: 0, moved: 0, userActive: false
};

function applyCamera() {
  const sp = Math.sin(ctrl.polar), cp = Math.cos(ctrl.polar);
  camera.position.set(
    ctrl.target.x + ctrl.dist * sp * Math.sin(ctrl.azim),
    ctrl.target.y + ctrl.dist * cp,
    ctrl.target.z + ctrl.dist * sp * Math.cos(ctrl.azim)
  );
  camera.lookAt(ctrl.target);
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  ctrl.dragging = true; ctrl.moved = 0;
  ctrl.lastX = e.clientX; ctrl.lastY = e.clientY;
  ctrl.mode = (e.button === 2 || e.shiftKey) ? 'orbit' : 'pan';
  ctrl.userActive = true;
  if (tour.playing) stopTour('user');
});
canvas.addEventListener('pointermove', (e) => {
  if (!ctrl.dragging) { hoverTest(e); return; }
  const dx = e.clientX - ctrl.lastX, dy = e.clientY - ctrl.lastY;
  ctrl.lastX = e.clientX; ctrl.lastY = e.clientY;
  ctrl.moved += Math.abs(dx) + Math.abs(dy);
  if (ctrl.mode === 'orbit') {
    ctrl.tAzim -= dx * 0.006;
    ctrl.tPolar = Math.max(0.25, Math.min(1.42, ctrl.tPolar - dy * 0.005));
  } else {
    const k = ctrl.dist * 0.00115;
    const ca = Math.cos(ctrl.azim), sa = Math.sin(ctrl.azim);
    ctrl.tTarget.x -= (dx * ca + dy * sa) * k;
    ctrl.tTarget.z -= (-dx * sa + dy * ca) * k;
    clampTarget();
  }
});
function endDrag(e) {
  if (!ctrl.dragging) return;
  ctrl.dragging = false;
  try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
  if (ctrl.moved < 5 && e.type === 'pointerup') clickTest(e);
  clearTimeout(ctrl.idleT);
  ctrl.idleT = setTimeout(() => { ctrl.userActive = false; }, 1200);
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  ctrl.userActive = true;
  if (tour.playing) stopTour('user');
  const f = Math.exp(e.deltaY * 0.0012);
  ctrl.tDist = Math.max(170, Math.min(2200, ctrl.tDist * f));
  clearTimeout(ctrl.idleT);
  ctrl.idleT = setTimeout(() => { ctrl.userActive = false; }, 1200);
}, { passive: false });

function clampTarget() {
  ctrl.tTarget.x = Math.max(-430, Math.min(330, ctrl.tTarget.x));
  ctrl.tTarget.z = Math.max(-260, Math.min(300, ctrl.tTarget.z));
}

// 触屏双指缩放
let pinch = null;
canvas.addEventListener('touchstart', (e) => {
  if (e.touches.length === 2) {
    pinch = { d: Math.hypot(e.touches[0].clientX - e.touches[1].clientX,
      e.touches[0].clientY - e.touches[1].clientY) };
  }
}, { passive: true });
canvas.addEventListener('touchmove', (e) => {
  if (pinch && e.touches.length === 2) {
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX,
      e.touches[0].clientY - e.touches[1].clientY);
    ctrl.tDist = Math.max(170, Math.min(2200, ctrl.tDist * (pinch.d / d)));
    pinch.d = d;
    ctrl.userActive = true;
    if (tour.playing) stopTour('user');
  }
}, { passive: true });
canvas.addEventListener('touchend', () => { pinch = null; }, { passive: true });

// ---------- 拾取（屏幕空间，避免逐帧射线求交导致悬停迟钝） ----------
// 每帧只投影当前站点头球；命中用屏幕像素距离，区域比模型本身大，鼠标一靠近立即响应。
const _pq = new THREE.Vector3();
let pinScreen = [];
function updatePinScreen() {
  const cv = canvas.getBoundingClientRect();
  pinScreen.length = 0;
  for (const p of pins) {
    if (!p.group.visible) continue;
    _pq.set(p.group.position.x, p.group.position.y + p.head.position.y, p.group.position.z).project(camera);
    if (_pq.z > 1 || _pq.z < -1) continue;
    const x = (_pq.x * 0.5 + 0.5) * cv.width;
    const y = (-_pq.y * 0.5 + 0.5) * cv.height;
    if (x < -40 || x > cv.width + 40 || y < -40 || y > cv.height + 40) continue;
    pinScreen.push({ pin: p, x, y });
  }
}
function pickAt(e) {
  const r = canvas.getBoundingClientRect();
  const mx = e.clientX - r.left, my = e.clientY - r.top;
  const R = e.pointerType === 'touch' ? 40 : 26;   // 放大命中区
  let best = null, bd = R * R;
  for (const it of pinScreen) {
    const dx = it.x - mx, dy = it.y - my;
    const d2 = dx * dx + dy * dy;
    if (d2 < bd) { bd = d2; best = it.pin; }
  }
  return best;
}
// ---------- 图钉旁景点信息弹窗 ----------
let popupId = null;
let popupPhoto = 0;
let popupSlide = null;
const popupEl = document.getElementById('spotPopup');
const popupLinkEl = document.getElementById('popupLink');
const plLine = popupLinkEl.querySelector('.pl-line');
const plArrow = popupLinkEl.querySelector('.pl-arrow');
const plDot = popupLinkEl.querySelector('.pl-dot');

function showSpotPopup(id, tourMode = false) {
  const sp = SPOTS.find((x) => x.id === id);
  if (!sp) return;
  const t = TIERS[sp.tier];
  const photos = PHOTOS[id] || [];
  popupId = id;
  popupPhoto = 0;
  popupEl.classList.toggle('tour-mode', !!tourMode);
  popupEl.style.setProperty('--tc', t.color);
  const detailHtml = tourMode ? `
      <div class="sp-detail">
        <h4>▸ 核心看点</h4>
        <ul>${(sp.highlights || []).map((x) => '<li>' + x + '</li>').join('')}</ul>
      </div>
      <div class="sp-detail">
        <h4>▸ 实用贴士</h4>
        <ul>${(sp.tips || []).map((x) => '<li>' + x + '</li>').join('')}</ul>
      </div>` : '';
  popupEl.innerHTML = `
    <div class="sp-photo">
      <img src="${photos[0]?.d || ''}" alt="${sp.name}实拍">
      <span class="sp-cap"></span>
      ${photos.length > 1 ? '<span class="sp-idx">1 / ' + photos.length + ' ›</span>' : ''}
    </div>
    <button class="sp-close" title="关闭">×</button>
    <div class="sp-body">
      <div class="sp-tier"><i></i>${t.name} · ${sp.grade}</div>
      <h3>${sp.name}</h3>
      <div class="sp-loc">${sp.city} · ${sp.county}<span class="sp-kind">${KINDS[sp.kind]?.name || ''}</span></div>
      <div class="sp-tag">${sp.tag}</div>
      <p class="sp-brief">${sp.brief}</p>
      <div class="sp-meta"><span><b>最佳</b> ${sp.best}</span><span><b>门票</b> ${sp.ticket}</span></div>
      ${detailHtml}
      <div class="sp-actions">
        <button class="sp-more">查看全部详情 ›</button>
        <button class="sp-route${routeState.ids.includes(id) ? ' on' : ''}">${routeState.ids.includes(id) ? '✓ 已加入路线' : '＋ 加入路线'}</button>
      </div>
    </div>
    ${tourMode ? '<div class="sp-scanline"></div>' : ''}`;
  const cap = popupEl.querySelector('.sp-cap');
  const shortCap = (t) => (t || '').length > 22 ? (t || '').slice(0, 22) + '…' : (t || '');
  if (cap) cap.textContent = shortCap(photos[0]?.t) || sp.name + ' 实拍';
  // 点击照片打开大图查看器
  popupEl.querySelector('.sp-photo').addEventListener('click', (e) => {
    if (e.target.closest('.sp-idx')) return;
    e.stopPropagation(); audio.sfx.click(); openLightbox(id, popupPhoto);
  });
  const idxBtn = popupEl.querySelector('.sp-idx');
  if (idxBtn) idxBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.sfx.click();
    popupPhoto = (popupPhoto + 1) % photos.length;
    if (lbEl.classList.contains('show') && lbSpot === id) { lbIdx = popupPhoto; renderLightbox(); }
    const im = popupEl.querySelector('.sp-photo img');
    if (im) im.src = photos[popupPhoto].d;
    cap.textContent = shortCap(photos[popupPhoto].t) || sp.name + ' 实拍';
    idxBtn.textContent = (popupPhoto + 1) + ' / ' + photos.length + ' ›';
  });
  popupEl.querySelector('.sp-close').addEventListener('click', (e) => {
    e.stopPropagation(); audio.sfx.click(); hideSpotPopup();
  });
  popupEl.querySelector('.sp-more').addEventListener('click', (e) => {
    e.stopPropagation(); audio.sfx.click();
    if (document.body.classList.contains('sb-collapsed')) setSidebar(false);
    hideSpotPopup(); canvas.focus();
  });
  popupEl.querySelector('.sp-route').addEventListener('click', (e) => {
    e.stopPropagation(); audio.sfx.click(); toggleRouteSpot(id);
  });
  popupEl.classList.add('show');

  if (tourMode) {
    // ---- 弹窗宽度 = 照片原始宽度（限屏幕内），不再固定 ----
    const im0 = popupEl.querySelector('.sp-photo img');
    if (im0.complete && im0.naturalWidth) fitPhoto(popupEl);
    else if (im0) im0.addEventListener('load', () => fitPhoto(popupEl), { once: true });
  } else {
    popupEl.style.removeProperty('--pw');
    popupEl.style.removeProperty('--par');
  }
  positionPopup();

  // ---- 全息扫描：按文字体量算时长；扫到哪一行，那一行才出现 ----
  if (tourMode) {
    const startScan = () => requestAnimationFrame(() => {
      const body = popupEl.querySelector('.sp-body');
      if (!body) return;
      const rows = [...body.children];
      const total = rows.reduce((n, e) => n + e.getBoundingClientRect().height + 4, 0) || 1;
      const popRect = popupEl.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      // 扫描起点 = 照片底部（绝不扫照片），终点 = 内容区底部
      const from = Math.max(0, Math.round(bodyRect.top - popRect.top));
      const to = Math.round(bodyRect.bottom - popRect.top);
      popupEl.style.setProperty('--scanFrom', from + 'px');
      popupEl.style.setProperty('--scanTo', to + 'px');
      // 扫描速度约 150px/s，区间限制 1.2~4.2s
      const scanDur = Math.max(1.2, Math.min(4.2, total / 150));
      popupEl.style.setProperty('--scanDur', scanDur + 's');
      let acc = 0;
      rows.forEach((e) => {
        const h = e.getBoundingClientRect().height + 4;
        // 文字延迟 = 扫描线走到该行顶部的时间（再加 0.06s 缓冲由 CSS 处理）
        e.style.setProperty('--dl', (acc / total * scanDur).toFixed(3) + 's');
        e.style.setProperty('--sd', Math.max(0.12, (h / total) * scanDur).toFixed(3) + 's');
        acc += h;
      });
    });
    const scanImg = popupEl.querySelector('.sp-photo img');
    if (scanImg && !scanImg.complete) scanImg.addEventListener('load', startScan, { once: true });
    else startScan();
  }

  // ---- 照片轮播：均分导览时长，不循环回首张 ----
  if (popupSlide) { clearInterval(popupSlide); popupSlide = null; }
  if (tourMode && photos.length > 1) {
    const per = (TOUR_DWELL * 1000 - 400) / photos.length;   // 留 0.4s 给切换
    let n = 1;
    popupSlide = setInterval(() => {
      if (!popupId || popupId !== id || n >= photos.length) {
        clearInterval(popupSlide); popupSlide = null; return;
      }
      popupPhoto = n++;
      const im = popupEl.querySelector('.sp-photo img');
      if (im) { im.onload = () => { fitPhoto(popupEl); positionPopup(); }; im.src = photos[popupPhoto].d; }
      const cp = popupEl.querySelector('.sp-cap');
      if (cp) cp.textContent = shortCap(photos[popupPhoto].t) || sp.name + ' 实拍';
      const ix = popupEl.querySelector('.sp-idx');
      if (ix) ix.textContent = (popupPhoto + 1) + ' / ' + photos.length + ' ›';
    }, per);
  }
}
function hideSpotPopup() {
  popupId = null;
  popupEl.classList.remove('show');
  popupEl.classList.remove('tour-mode');
  hidePopupLink();
  if (popupSlide) { clearInterval(popupSlide); popupSlide = null; }
}
function hidePopupLink() {
  popupLinkEl.classList.remove('show');
  plLine.setAttribute('points', '');
  plArrow.setAttribute('points', '');
  plDot.setAttribute('cx', '0');
  plDot.setAttribute('cy', '0');
}

// ---------- 大图查看器 ----------
const lbEl = document.getElementById('lightbox');
const lbImg = lbEl.querySelector('.lb-img');
const lbCap = lbEl.querySelector('.lb-cap');
const lbCount = lbEl.querySelector('.lb-count');
let lbSpot = null, lbIdx = 0;

function openLightbox(id, idx = 0) {
  const photos = PHOTOS[id] || [];
  if (!photos.length) return;
  lbSpot = id; lbIdx = idx;
  renderLightbox();
  lbEl.classList.add('show');
}
function renderLightbox() {
  const sp = SPOTS.find((x) => x.id === lbSpot);
  const photos = PHOTOS[lbSpot] || [];
  if (!photos.length) { closeLightbox(); return; }
  lbIdx = (lbIdx + photos.length) % photos.length;
  lbImg.src = photos[lbIdx].d;
  lbImg.alt = (sp ? sp.name : '') + ' 实拍 ' + (lbIdx + 1);
  lbCap.textContent = photos[lbIdx].t || (sp ? sp.name : '') + ' 实拍';
  lbCount.textContent = (lbIdx + 1) + ' / ' + photos.length;
  lbEl.querySelector('.lb-tip').style.display = photos.length > 1 ? 'block' : 'none';
}
function closeLightbox() { lbEl.classList.remove('show'); lbSpot = null; }

lbEl.querySelector('.lb-close').addEventListener('click', () => { audio.sfx.click(); closeLightbox(); });
// 点击图片直接切下一张（无单独按钮）
lbImg.addEventListener('click', (e) => {
  e.stopPropagation();
  const n = (PHOTOS[lbSpot] || []).length;
  if (n <= 1) return;
  audio.sfx.click(); lbIdx++; renderLightbox();
});
lbEl.addEventListener('click', (e) => { if (e.target === lbEl) closeLightbox(); });
window.addEventListener('keydown', (e) => {
  if (!lbEl.classList.contains('show')) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowRight') { lbIdx++; renderLightbox(); }
  if (e.key === 'ArrowLeft') { lbIdx--; renderLightbox(); }
});
function fitPhoto(el) {
  const im = el.querySelector('.sp-photo img');
  if (!im || !im.naturalWidth) return;
  const maxW = Math.min(window.innerWidth * 0.72, 900);
  const w = Math.max(280, Math.min(im.naturalWidth, maxW));
  el.style.setProperty('--pw', Math.round(w) + 'px');
  el.style.setProperty('--par', im.naturalWidth + '/' + im.naturalHeight);
}
function positionPopup() {
  const it = pinScreen.find((x) => x.pin.spot.id === popupId);
  if (!it) { popupEl.classList.remove('show'); hidePopupLink(); return; }
  popupEl.classList.add('show');
  const cv = canvas.getBoundingClientRect();
  const w = popupEl.offsetWidth, h = popupEl.offsetHeight;
  // 与棱角标志保持明显间距，让用户能同时看到景点在地图上的位置
  const GAP = 78, PAD = 10;
  const roomR = cv.width - it.x, roomL = it.x;
  let side;
  if (roomR >= w + GAP + PAD) side = 1;
  else if (roomL >= w + GAP + PAD) side = -1;
  else side = roomR >= roomL ? 1 : -1;
  let left = side === 1 ? it.x + GAP : it.x - GAP - w;
  let top = it.y - h * 0.38;
  left = Math.max(PAD, Math.min(cv.width - w - PAD, left));
  top = Math.max(PAD, Math.min(cv.height - h - PAD, top));
  // 若屏幕太窄导致弹窗水平方向仍盖住标志，则改到标志上方或下方
  const overlapsX = it.x > left - 14 && it.x < left + w + 14;
  if (overlapsX) {
    const below = it.y + 58, above = it.y - h - 58;
    if (below + h <= cv.height - PAD) top = below;
    else if (above >= PAD) top = above;
  }
  popupEl.style.left = Math.round(left) + 'px';
  popupEl.style.top = Math.round(top) + 'px';
  updatePopupLink(it.x, it.y, left, top, w, h);
}
// 细折线 + 箭头：从棱角标志指向弹窗边缘；每帧随镜头和弹窗位置更新
function updatePopupLink(sx, sy, left, top, w, h) {
  const toRight = left + w / 2 >= sx;
  const ex = toRight ? left : left + w;
  // 让箭头落点相对图钉错开一点，保证折线一定看得出“折”，而不是一条直线
  let ey = Math.max(top + 22, Math.min(top + h - 22, sy + (top + h / 2 >= sy ? 24 : -24)));
  if (Math.abs(ey - sy) < 10) ey = Math.max(top + 22, Math.min(top + h - 22, sy + (top + h / 2 >= sy ? -24 : 24)));
  const dir = ex >= sx ? 1 : -1;
  const stubX = sx + dir * 18;
  const baseX = ex - dir * 8;
  plLine.setAttribute('points', [
    `${sx},${sy}`, `${stubX},${sy}`, `${stubX},${ey}`, `${baseX},${ey}`
  ].join(' '));
  const arrow = dir > 0
    ? `${ex},${ey} ${ex - 9},${ey - 5} ${ex - 9},${ey + 5}`
    : `${ex},${ey} ${ex + 9},${ey - 5} ${ex + 9},${ey + 5}`;
  plArrow.setAttribute('points', arrow);
  plDot.setAttribute('cx', sx);
  plDot.setAttribute('cy', sy);
  popupLinkEl.classList.add('show');
}

let lastHoverId = null;
function hoverTest(e) {
  const p = pickAt(e);
  hoverId = p ? p.spot.id : null;
  if (hoverId && hoverId !== lastHoverId) audio.sfx.hover();
  lastHoverId = hoverId;
  canvas.style.cursor = p ? 'pointer' : (ctrl.dragging ? 'grabbing' : 'grab');
}
function clickTest(e) {
  const p = pickAt(e);
  if (p) { audio.sfx.click(); goTo(p.spot.id, { fromUser: true }); showSpotPopup(p.spot.id); }
  else if (popupId) hideSpotPopup();
}

// ---------- 路线规划 ----------
const ROUTE_PRESETS = [
  { id: "guilin", name: "桂北山水经典", desc: "漓江·遇龙河·梯田", ids: ["lijiang", "yulonghe", "photo-shili-hualang", "photo-yangshuo-west", "longji"] },
  { id: "nanning", name: "南宁城市人文", desc: "博物馆·老街·夜市", ids: ["museum-gx", "museum-gx-nature", "museum-nanning", "sanjie", "food-nanning-zhongshan", "qingxiushan"] },
  { id: "liuzhou", name: "柳州工业烟火", desc: "工业·夜景·螺蛳粉", ids: ["museum-liuzhou-industry", "photo-liuzhou-yaobu", "photo-liuzhou-maanshan", "food-liuzhou-qingyun"] },
  { id: "coast", name: "北部湾滨海线", desc: "银滩·涠洲·侨港", ids: ["yintan", "weizhou", "laojie", "food-beihai-qiaogang", "photo-beihai-guantaoling", "photo-beihai-liuxia"] },
  { id: "west", name: "桂西秘境线", desc: "瀑布·田园·峡谷", ids: ["detian", "mingshi", "tongling", "equan", "jiuzhou"] },
  { id: "museum", name: "广西博物馆之旅", desc: "6 家一级/二级馆", ids: ["museum-gx", "minzu", "museum-nanning", "museum-liuzhou-industry", "museum-guilin", "museum-guihai-beilin"] },
  { id: "food", name: "广西吃货专线", desc: "6 城小吃一网打尽", ids: ["food-guilin-mifen", "food-nanning-zhongshan", "food-liuzhou-qingyun", "food-beihai-qiaogang", "food-wuzhou-bingquan", "food-yulin-cross"] },
  { id: "red", name: "左右江红色线", desc: "百色·龙州·友谊关", ids: ["baisecheng", "museum-baise", "photo-baise-jiefang", "longzhou", "youyiguan"] }
];

const CITY_EN = {
  "桂林": "GUILIN", "南宁": "NANNING", "柳州": "LIUZHOU", "北海": "BEIHAI",
  "崇左": "CHONGZUO", "百色": "BAISE", "贺州": "HEZHOU", "河池": "HECHI",
  "钦州": "QINZHOU", "防城港": "FANGCHENGANG", "梧州": "WUZHOU", "玉林": "YULIN",
  "贵港": "GUIGANG", "来宾": "LAIBIN"
};

const routeGroup = new THREE.Group();
routeGroup.name = "travel-route";
scene.add(routeGroup);
const routeState = { ids: [], curve: null, pulse: null, pulseT: 0, arrows: [] };
const routeArrowTex = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 64, 64);
  g.beginPath();
  g.moveTo(32, 5); g.lineTo(57, 56); g.lineTo(32, 43); g.lineTo(7, 56);
  g.closePath();
  g.fillStyle = "#e8483c";
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = "rgba(255,210,200,0.9)";
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  return tex;
})();
const _routeP = new THREE.Vector3(), _routeT = new THREE.Vector3();

function routePin(id) { return pins.find((p) => p.spot.id === id); }
function distKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
function routeStats(ids) {
  let km = 0;
  for (let i = 1; i < ids.length; i++) {
    const a = SPOTS.find((s) => s.id === ids[i - 1]), b = SPOTS.find((s) => s.id === ids[i]);
    if (a && b) km += distKm(a, b);
  }
  km = Math.round(km * 1.18);
  const hours = km / 65 + Math.max(0, ids.length - 1) * 0.45;
  return { km, hours, days: Math.max(1, Math.ceil(hours / 8)) };
}
function optimizeOrder(ids) {
  if (ids.length < 3) return ids.slice();
  const pool = ids.slice(1), out = [ids[0]];
  while (pool.length) {
    const last = SPOTS.find((s) => s.id === out[out.length - 1]);
    let bi = 0, bd = Infinity;
    pool.forEach((id, i) => {
      const s = SPOTS.find((x) => x.id === id);
      const d = last && s ? distKm(last, s) : 0;
      if (d < bd) { bd = d; bi = i; }
    });
    out.push(pool.splice(bi, 1)[0]);
  }
  const d = (a, b) => {
    const x = SPOTS.find((s) => s.id === a), y = SPOTS.find((s) => s.id === b);
    return x && y ? distKm(x, y) : 0;
  };
  let improved = true, guard = 0;
  while (improved && guard++ < 40) {
    improved = false;
    for (let i = 1; i < out.length - 1; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i - 1], b = out[i], c = out[j], e = out[j + 1];
        const before = d(a, b) + (e ? d(c, e) : 0);
        const after = d(a, c) + (e ? d(b, e) : 0);
        if (after + 0.001 < before) {
          out.splice(i, j - i + 1, ...out.slice(i, j + 1).reverse());
          improved = true;
        }
      }
    }
  }
  return out;
}
function sizeScreenSprite(sp) {
  const H = lastH || canvas.clientHeight || 860;
  const fovK = H / (2 * Math.tan(camera.fov * Math.PI / 360));
  const h = (sp.userData.px || 20) / fovK;
  const aspect = (sp.userData.cw || 1) / (sp.userData.ch || 1);
  sp.scale.set(h * aspect, h, 1);
}
function makeRoutePlate(zh, en) {
  const fs = 26, sub = 10, padX = 9, padY = 5;
  const c = document.createElement("canvas");
  const g = c.getContext("2d");
  const f1 = `700 ${fs}px "Microsoft YaHei","PingFang SC",sans-serif`;
  const f2 = `500 ${sub}px "Microsoft YaHei","PingFang SC",sans-serif`;
  g.font = f1; const w1 = g.measureText(zh).width;
  g.font = f2; const w2 = g.measureText(en).width;
  const w = Math.ceil(Math.max(w1, w2)) + padX * 2;
  const h = fs + sub + padY * 2 + 3;
  c.width = w; c.height = h;
  g.fillStyle = "rgba(206,28,22,0.96)";
  g.fillRect(0, 0, w, h);
  g.strokeStyle = "rgba(255,150,140,0.9)";
  g.lineWidth = 1;
  g.strokeRect(0.5, 0.5, w - 1, h - 1);
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = "#ffffff"; g.font = f1;
  g.fillText(zh, w / 2, padY + fs / 2);
  g.fillStyle = "rgba(255,225,220,0.92)"; g.font = f2;
  g.fillText(en, w / 2, padY + fs + sub / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  const mat = new THREE.SpriteMaterial({
    map: tex, transparent: true, depthTest: false, depthWrite: false,
    sizeAttenuation: false
  });
  const sp = new THREE.Sprite(mat);
  sp.userData.cw = w; sp.userData.ch = h; sp.userData.px = 42;
  sp.renderOrder = 62;
  return sp;
}
function clearRouteVisual() {
  for (const c of [...routeGroup.children]) {
    routeGroup.remove(c);
    if (c.geometry) c.geometry.dispose();
    if (c.material) {
      if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
      else c.material.dispose();
    }
  }
  routeState.curve = null;
  routeState.pulse = null;
  routeState.arrows = [];
}
function buildRouteVisual() {
  clearRouteVisual();
  const ids = routeState.ids;
  if (ids.length < 2) return;
  const points = [];
  for (let s = 0; s < ids.length - 1; s++) {
    const a = SPOTS.find((x) => x.id === ids[s]), b = SPOTS.find((x) => x.id === ids[s + 1]);
    if (!a || !b) continue;
    const seg = distKm(a, b);
    const steps = Math.max(8, Math.min(60, Math.round(seg / 12)));
    for (let i = 0; i < steps; i++) {
      if (s > 0 && i === 0) continue;
      const t = i / steps;
      const lng = a.lng + (b.lng - a.lng) * t, lat = a.lat + (b.lat - a.lat) * t;
      const [x, z] = toWorld(lng, lat);
      points.push(new THREE.Vector3(x, terrainY(lng, lat) + 12, z));
    }
  }
  const last = SPOTS.find((x) => x.id === ids[ids.length - 1]);
  if (last) {
    const [x, z] = toWorld(last.lng, last.lat);
    points.push(new THREE.Vector3(x, terrainY(last.lng, last.lat) + 12, z));
  }
  if (points.length < 2) return;

  const curve = new THREE.CatmullRomCurve3(points, false, "centripetal", 0.35);
  routeState.curve = curve;

  // 《流浪地球》式细红线：主线约 2px，外层只留极弱暗红光晕
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xe33a30, transparent: true, opacity: 0.96, depthWrite: false, depthTest: false,
    blending: THREE.NormalBlending
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xb83a30, transparent: true, opacity: 0.10, depthWrite: false, depthTest: false,
    blending: THREE.NormalBlending
  });
  const casingMat = new THREE.MeshBasicMaterial({
    color: 0x1c0f0e, transparent: true, opacity: 0.5, depthWrite: false, depthTest: false,
    blending: THREE.NormalBlending
  });
  const core = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(100, points.length * 3), 1.15, 6, false), coreMat);
  const glow = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(100, points.length * 3), 4.5, 6, false), glowMat);
  const casing = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(100, points.length * 3), 2.5, 6, false), casingMat);
  core.renderOrder = 31; glow.renderOrder = 30; casing.renderOrder = 29;
  routeGroup.add(casing, glow, core);

  // 沿线方向箭头：相机朝向的红色箭头精灵，屏幕角度跟随路线切线
  routeState.arrows = [];
  const len = curve.getLength();
  const arrowN = Math.max(3, Math.min(26, Math.round(len / 55)));
  for (let i = 1; i < arrowN; i++) {
    const t = i / arrowN;
    const mat = new THREE.SpriteMaterial({
      map: routeArrowTex, transparent: true, opacity: 0.95,
      depthWrite: false, depthTest: false, sizeAttenuation: false
    });
    const arrow = new THREE.Sprite(mat);
    arrow.userData.px = 17;
    sizeScreenSprite(arrow);
    arrow.position.copy(curve.getPointAt(t));
    arrow.renderOrder = 32;
    routeGroup.add(arrow);
    routeState.arrows.push({ sp: arrow, t });
  }

  // 站点序号：红色小牌，不再使用高亮橙色圆点
  ids.forEach((id, i) => {
    const p = routePin(id);
    if (!p) return;
    const label = makeTextSprite(String(i + 1), {
      fs: 30, color: "#ffffff", bg: "rgba(206,28,22,0.95)", px: 23, order: 60
    });
    label.position.set(p.world.x, p.world.y + 24, p.world.z);
    sizeScreenSprite(label);
    routeGroup.add(label);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff3b30, transparent: true, opacity: 0.42, side: THREE.DoubleSide,
      depthWrite: false, depthTest: false
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(4.5, 6.8, 24), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(p.world.x, p.baseY + 2.5, p.world.z);
    routeGroup.add(ring);
  });

  // 起点 / 终点红色城市牌（中文 + 拼音），对应参考图中的「杭州 HANGZHOU」
  const first = SPOTS.find((x) => x.id === ids[0]);
  const lastSpot = SPOTS.find((x) => x.id === ids[ids.length - 1]);
  const addPlate = (sp) => {
    if (!sp) return;
    const p = routePin(sp.id);
    if (!p) return;
    const city = sp.city.replace("市", "");
    const plate = makeRoutePlate(city, CITY_EN[city] || "");
    plate.position.set(p.world.x, p.world.y + 46, p.world.z);
    sizeScreenSprite(plate);
    routeGroup.add(plate);
  };
  addPlate(first);
  if (lastSpot && lastSpot.city !== first?.city) addPlate(lastSpot);

  // 沿路线移动的扫描光点：缩小、降亮，变成导航脉冲
  const pulseMat = new THREE.SpriteMaterial({
    map: haloTex, color: 0xffd8cf, transparent: true, opacity: 0.72,
    depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending
  });
  const pulse = new THREE.Sprite(pulseMat);
  pulse.scale.set(12, 12, 1);
  pulse.renderOrder = 61;
  pulse.position.copy(curve.getPointAt(0));
  routeGroup.add(pulse);
  routeState.pulse = pulse;
  routeState.pulseT = 0;
}
function saveRoute() {
  try { localStorage.setItem("gx-route-v1", JSON.stringify(routeState.ids)); } catch (_) {}
}
function refreshRouteButtons() {
  const inRoute = (id) => routeState.ids.includes(id);
  const sb = document.getElementById("btnAddRoute");
  if (sb) {
    const on = activeId ? inRoute(activeId) : false;
    sb.textContent = on ? "✓ 已在路线中" : "＋ 加入路线规划";
    sb.classList.toggle("on", on);
  }
  const pb = popupEl.querySelector(".sp-route");
  if (pb && popupId) {
    const on = inRoute(popupId);
    pb.textContent = on ? "✓ 已加入路线" : "＋ 加入路线";
    pb.classList.toggle("on", on);
  }
}
function updateRouteUI() {
  const ids = routeState.ids, st = routeStats(ids);
  const on = ids.length >= 2;
  document.body.classList.toggle("route-mode", on);
  const countEl = document.getElementById("rpCount"), statEl = document.getElementById("rpStat");
  if (countEl) countEl.textContent = ids.length + " 站";
  if (statEl) statEl.textContent = ids.length >= 2
    ? `约 ${st.km} km · 驾车 ${st.hours.toFixed(1)} h · 建议 ${st.days} 天`
    : "至少选择 2 站";
  const list = document.getElementById("rpList");
  if (list) {
    list.innerHTML = ids.map((id, i) => {
      const sp = SPOTS.find((s) => s.id === id);
      return `<li class="rp-item" data-id="${id}"><span class="idx">${i + 1}</span>
        <span class="nm">${sp ? sp.name : id}</span><span class="cty">${sp ? sp.city : ""}</span>
        <button title="从路线移除">×</button></li>`;
    }).join("");
    list.querySelectorAll(".rp-item").forEach((li) => {
      li.querySelector("button").addEventListener("click", (e) => {
        e.stopPropagation(); audio.sfx.click();
        routeState.ids = routeState.ids.filter((x) => x !== li.dataset.id);
        buildRouteVisual(); updateRouteUI(); saveRoute();
      });
    });
  }
  const empty = document.getElementById("rpEmpty");
  if (empty) empty.style.display = ids.length ? "none" : "block";
  document.querySelectorAll(".rp-preset").forEach((b) => {
    const p = ROUTE_PRESETS.find((x) => x.id === b.dataset.route);
    b.classList.toggle("on", !!p && p.ids.join(",") === ids.join(","));
  });
  const btn = document.getElementById("btnRoute");
  if (btn) btn.classList.toggle("on", ids.length >= 2);
  refreshRouteButtons();
}
function setRoute(ids, opts = {}) {
  routeState.ids = [...new Set(ids)].filter((id) => SPOTS.some((s) => s.id === id)).slice(0, 14);
  buildRouteVisual();
  updateRouteUI();
  saveRoute();
  if (opts.fit && routeState.ids.length >= 2) fitRoute();
}
function toggleRouteSpot(id) {
  const has = routeState.ids.includes(id);
  if (has) routeState.ids = routeState.ids.filter((x) => x !== id);
  else {
    if (routeState.ids.length >= 14) { toast("一条路线最多 14 站"); return; }
    routeState.ids.push(id);
  }
  buildRouteVisual(); updateRouteUI(); saveRoute();
  if (!has) openRoutePanel();
  toast(has ? "已从路线移除" : "已加入路线：" + (SPOTS.find((s) => s.id === id)?.name || id));
}
function fitRoute() {
  if (routeState.ids.length < 2) return;
  const pts = routeState.ids.map(routePin).filter(Boolean).map((p) => p.world);
  if (pts.length < 2) return;
  const box = new THREE.Box3().setFromPoints(pts);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const span = Math.max(size.x, size.z, 60);
  ctrl.tTarget.set(center.x, Math.max(0, center.y * 0.45), center.z);
  ctrl.tDist = Math.max(360, Math.min(2200, span * 2.2));
  ctrl.tPolar = 0.86;
  clampTarget();
}
function openRoutePanel() {
  document.getElementById("routePanel")?.classList.add("show");
}
function closeRoutePanel() {
  document.getElementById("routePanel")?.classList.remove("show");
}
function initRouteUI() {
  const presets = document.getElementById("rpPresets");
  if (presets) {
    presets.innerHTML = ROUTE_PRESETS.map((p) =>
      `<button class="rp-preset" data-route="${p.id}"><b>${p.name}</b><span>${p.desc}</span></button>`).join("");
    presets.querySelectorAll(".rp-preset").forEach((b) => {
      b.addEventListener("click", () => {
        audio.sfx.select();
        const p = ROUTE_PRESETS.find((x) => x.id === b.dataset.route);
        if (p) { setRoute(p.ids, { fit: true }); openRoutePanel(); }
      });
    });
  }
  document.getElementById("btnRoute")?.addEventListener("click", () => {
    audio.sfx.toggle();
    const panel = document.getElementById("routePanel");
    panel?.classList.toggle("show");
  });
  document.getElementById("rpClose")?.addEventListener("click", () => { audio.sfx.click(); closeRoutePanel(); });
  document.getElementById("rpOptimize")?.addEventListener("click", () => {
    audio.sfx.click();
    if (routeState.ids.length < 3) { toast("至少 3 站才能排序"); return; }
    setRoute(optimizeOrder(routeState.ids));
    toast("已按距离智能排序");
  });
  document.getElementById("rpFit")?.addEventListener("click", () => { audio.sfx.click(); fitRoute(); });
  document.getElementById("rpClear")?.addEventListener("click", () => {
    audio.sfx.click();
    routeState.ids = [];
    buildRouteVisual(); updateRouteUI(); saveRoute();
    toast("路线已清空");
  });
  try {
    const saved = JSON.parse(localStorage.getItem("gx-route-v1") || "[]");
    if (Array.isArray(saved) && saved.length >= 2) setRoute(saved);
  } catch (_) {}
}

// ---------- 导览状态 ----------
const TOUR_DWELL = 6.5;   // 每站停留秒数（秒）
const tour = { playing: false, idx: 0, timer: 0, dwell: 0 };
let activeId = null;

function setActive(id) {
  activeId = id;
  pins.forEach((p) => {
    const on = p.spot.id === id;
    const tg = on ? 1 : 0;
    if (p.targetGlow !== tg) {
      p.fromGlow = p.glow;
      p.targetGlow = tg;
      p.glowT = 0;
    }
  });
  renderSidebar(id);
  // 导览中：每个站在图钉旁弹出全息扫描信息卡
  if (tour.playing) showSpotPopup(id, true);
  renderList();
}

function flyToPin(p, opts = {}) {
  const tierDist = { 3: 300, 2: 285, 1: 270 }[p.spot.tier];
  ctrl.tTarget.set(p.world.x, p.baseY + p.baseH * 0.5, p.world.z);
  ctrl.tDist = opts.overview ? 980 : tierDist;
  ctrl.tPolar = 0.98;
  ctrl.tAzim = opts.azim != null ? opts.azim : (ctrl.tAzim);
  clampTarget();
}

export function goTo(id, opts = {}) {
  const i = SPOTS.findIndex((s) => s.id === id);
  if (i < 0) return;
  tour.idx = i;
  const p = pins[i];
  flyToPin(p, opts);
  setActive(id);
  // 侧栏默认收起，只在用户点伸缩键或弹窗「查看全部详情」时展开
}

function stopTour(reason) {
  if (!tour.playing) return;
  tour.playing = false;
  updateTourBtn();
  if (popupId && popupEl.classList.contains('tour-mode')) hideSpotPopup();
  if (reason === 'user') toast('已暂停导览，可自由拖动地图');
}

function startTour() {
  tour.playing = true;
  tour.dwell = 0;
  // 导览会跨全部站点，先把类型筛选复位，避免飞到被隐藏的图钉
  const k = document.body.dataset.kindFilter || 'all';
  if (k !== 'all') {
    document.querySelectorAll('[data-kind]').forEach((x) => x.classList.remove('on'));
    document.querySelector('[data-kind="all"]').classList.add('on');
    applyKindFilter('all');
  }
  // 从当前站继续；若在末尾则从头
  if (tour.idx >= SPOTS.length - 1 && activeId === SPOTS[SPOTS.length - 1].id) tour.idx = 0;
  const p = pins[tour.idx];
  flyToPin(p);
  setActive(p.spot.id);
  updateTourBtn();
}

function stepTour(dir) {
  tour.idx = (tour.idx + dir + SPOTS.length) % SPOTS.length;
  const p = pins[tour.idx];
  flyToPin(p);
  setActive(p.spot.id);
  tour.dwell = 0;
}

// ---------- UI ----------
const $ = (id) => document.getElementById(id);
const sidebar = $('sidebar');
const listEl = $('spotList');
const detailEl = $('detail');

function setSidebar(collapsed) {
  document.body.classList.toggle('sb-collapsed', collapsed);
  audio.sfx.toggle();
  $('sbToggle').setAttribute('aria-expanded', String(!collapsed));
  sbOffTarget = collapsed ? 0 : measureSidebar();
}

function renderList() {
  const q = ($('search').value || '').trim().toLowerCase();
  const tierFilter = document.body.dataset.tierFilter || '0';
  const kindFilter = document.body.dataset.kindFilter || 'all';
  listEl.innerHTML = '';
  SPOTS.forEach((sp, i) => {
    if (tierFilter !== '0' && String(sp.tier) !== tierFilter) return;
    if (kindFilter !== 'all' && sp.kind !== kindFilter) return;
    const kindName = KINDS[sp.kind]?.name || '';
    if (q && !(sp.name + sp.city + sp.tag + sp.county + kindName).toLowerCase().includes(q)) return;
    const li = document.createElement('li');
    li.className = 'spot-item' + (sp.id === activeId ? ' on' : '');
    li.dataset.id = sp.id;
    const t = TIERS[sp.tier];
    li.innerHTML = `
      <span class="dot" style="background:${t.color}"></span>
      <span class="si-main">
        <span class="si-name">${sp.name}</span>
        <span class="si-sub">${sp.city} · ${sp.county} · ${kindName}</span>
      </span>
      <span class="si-tag">${sp.tag}</span>
      <span class="si-num">${String(i + 1).padStart(2, '0')}</span>`;
    li.addEventListener('click', () => { audio.sfx.select(); if (tour.playing) stopTour('user'); goTo(sp.id, { fromUser: true }); });
    listEl.appendChild(li);
  });
}

// 类型筛选同时作用于地图：非当前类型的图钉与标签隐藏，避免 113 站同时堆叠
function applyKindFilter(kind) {
  document.body.dataset.kindFilter = kind;
  for (const p of pins) {
    const ok = kind === 'all' || p.spot.kind === kind;
    p.group.visible = ok;
    p.label.visible = ok;
    const L = labels.find((x) => x.pin === p);
    if (L && !ok) {
      L.want = 0; L.shown = 0; L.hold = 0;
      L.sp.material.opacity = 0;
    }
  }
  renderList();
  // 当前站不属于筛选类型时，自动落到该类型第一站，避免镜头仍停在隐藏图钉上
  if (kind !== 'all') {
    const act = SPOTS.find((s) => s.id === activeId);
    if (!act || act.kind !== kind) {
      const first = SPOTS.find((s) => s.kind === kind);
      if (first) { hideSpotPopup(); goTo(first.id); }
    }
  }
}

function renderSidebar(id) {
  const sp = SPOTS.find((s) => s.id === id);
  if (!sp) return;
  const t = TIERS[sp.tier];
  const photos = PHOTOS[sp.id] || [];
  const idx = SPOTS.findIndex((s) => s.id === id);
  detailEl.innerHTML = `
    <div class="d-head">
      <div class="d-tier" style="--tc:${t.color}">
        <span class="d-tier-dot"></span>${t.name}
        <span class="d-grade">${sp.grade}</span>
      </div>
      <h2>${sp.name}</h2>
      <div class="d-loc">${sp.city} · ${sp.county}<span class="d-kind">${KINDS[sp.kind]?.name || ''}</span>　<span class="d-coord">${sp.lat.toFixed(3)}°N, ${sp.lng.toFixed(3)}°E</span></div>
      <div class="d-tagline">${sp.tag}</div>
    </div>
    <div class="d-body">
      <p class="d-brief">${sp.brief}</p>
      <div class="d-photos">
        ${photos.map((p, i) => `
          <figure class="d-photo">
            <img src="${p.d}" alt="${sp.name}实拍 ${i + 1}" loading="lazy" decoding="async">
            <figcaption>
              <span class="cap-title">${p.t || sp.name}</span>
              <a class="cap-src" href="${p.u}" target="_blank" rel="noopener noreferrer">图片来源 ↗</a>
            </figcaption>
          </figure>`).join('')}
      </div>
      <div class="d-meta">
        <div><b>最佳季节</b><span>${sp.best}</span></div>
        <div><b>门票参考</b><span>${sp.ticket}</span></div>
      </div>
      <button class="d-route${routeState.ids.includes(sp.id) ? ' on' : ''}" id="btnAddRoute">
        ${routeState.ids.includes(sp.id) ? '✓ 已在路线中' : '＋ 加入路线规划'}
      </button>
      <h3>主要看点</h3>
      <ul class="d-hl">${sp.highlights.map((h) => `<li>${h}</li>`).join('')}</ul>
      <h3>游玩 Tips</h3>
      <ul class="d-tips">${sp.tips.map((h) => `<li>${h}</li>`).join('')}</ul>
      <div class="d-nav">
        <button id="btnPrev">← 上一站</button>
        <span class="d-pos">${idx + 1} / ${SPOTS.length}</span>
        <button id="btnNext">下一站 →</button>
      </div>
    </div>`;
  $('btnPrev').onclick = () => { audio.sfx.click(); if (tour.playing) stopTour('user'); stepTour(-1); };
  $('btnNext').onclick = () => { audio.sfx.click(); if (tour.playing) stopTour('user'); stepTour(1); };
  $('btnAddRoute').onclick = () => { audio.sfx.click(); toggleRouteSpot(sp.id); };
  detailEl.scrollTop = 0;
}

function updateTourBtn() {
  const b = $('btnTour');
  b.textContent = tour.playing ? '⏸ 暂停导览' : '▶ 自动导览';
  b.classList.toggle('on', tour.playing);
}

let toastT = 0;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), 2200);
}

$('btnTour').addEventListener('click', () => {
  audio.sfx.toggle();
  tour.playing ? stopTour('user') : startTour();
});
$('sbToggle').addEventListener('click', () => {
  setSidebar(!document.body.classList.contains('sb-collapsed'));
});
$('btnReset').addEventListener('click', () => {
  audio.sfx.click();
  if (tour.playing) stopTour('user');
  ctrl.tTarget.set(0, 0, 0); ctrl.tDist = 980; ctrl.tPolar = 0.88; ctrl.tAzim = 0;
});
$('search').addEventListener('input', renderList);
$('search').addEventListener('focus', () => audio.sfx.hover());
document.querySelectorAll('[data-tier]').forEach((b) => {
  b.addEventListener('click', () => {
    audio.sfx.select();
    document.querySelectorAll('[data-tier]').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    document.body.dataset.tierFilter = b.dataset.tier;
    renderList();
  });
});
document.querySelectorAll('[data-kind]').forEach((b) => {
  b.addEventListener('click', () => {
    audio.sfx.select();
    document.querySelectorAll('[data-kind]').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    applyKindFilter(b.dataset.kind);
  });
});
window.addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowRight') { if (tour.playing) stopTour('user'); stepTour(1); }
  if (e.key === 'ArrowLeft') { if (tour.playing) stopTour('user'); stepTour(-1); }
  if (e.key === ' ') { e.preventDefault(); tour.playing ? stopTour('user') : startTour(); }
});

// 图例按钮配色（data-tier="0" 为"全部"，无对应层级）
document.querySelectorAll('[data-tier]').forEach((b) => {
  const t = TIERS[+b.dataset.tier];
  if (t) b.style.setProperty('--tc', t.color);
});

// ---------- 尺寸 ----------
// 画布始终铺满视口，尺寸只在窗口真正变化时重设；
// 侧栏开合通过相机视口偏移（view offset）让内容避开侧栏，不触发任何缓冲区重建 → 无闪烁
let lastW = 0, lastH = 0;
let sbOff = 0, sbOffTarget = 0, sbOffApplied = -1;
const sidebarEl = document.getElementById('sidebar');

function measureSidebar() {
  // 侧栏宽度不受 transform 影响
  return Math.round(sidebarEl.getBoundingClientRect().width);
}

function updateViewOffset() {
  const w = lastW, h = lastH;
  if (w < 2 || h < 2) return;
  camera.aspect = w / h;
  camera.fov = w < 720 ? 46 : 38;
  // 仅在桌面宽度下让位；窄屏侧栏为全屏浮层
  if (w > 640 && sbOff > 0.5) {
    camera.setViewOffset(w, h, -sbOff / 2, 0, w, h);
  } else {
    camera.clearViewOffset();
  }
  camera.updateProjectionMatrix();
  sbOffApplied = sbOff;
}

function resize() {
  const w = Math.round(canvas.clientWidth), h = Math.round(canvas.clientHeight);
  if (w < 2 || h < 2) return;
  if (w === lastW && h === lastH) return;
  lastW = w; lastH = h;
  const pr = Math.min(window.devicePixelRatio || 1, 2);
  if (renderer.getPixelRatio() !== pr) renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  bloom.resolution.set(w, h);
  updateViewOffset();
  layoutLabelScales();
  routeGroup.children.forEach((c) => { if (c.isSprite && c.userData.cw) sizeScreenSprite(c); });
}
new ResizeObserver(resize).observe(canvas);
window.addEventListener('resize', resize);

// ---------- 主循环 ----------
const clock = new THREE.Clock();
let lastT = 0;

// 发光过渡：按真实时间缓动，不受帧率影响（卡顿时也准点完成）
const GLOW_DUR = 0.42;
function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

function frame() {
  requestAnimationFrame(frame);
  const raw = clock.getDelta();
  const adt = Math.min(raw, 0.5);  // 按真实时间推进，容忍卡顿
  const dt = adt;
  lastT += adt;

  // 相机平滑（按真实时间推进，容忍卡顿）
  const k = 1 - Math.pow(0.0016, adt);
  ctrl.target.lerp(ctrl.tTarget, k);
  ctrl.dist += (ctrl.tDist - ctrl.dist) * k;
  ctrl.polar += (ctrl.tPolar - ctrl.polar) * k;
  ctrl.azim += (ctrl.tAzim - ctrl.azim) * k;
  // 收敛后精确锁定：指数趋近会无限漂移，导致标签位置持续微动而反复重排
  if (ctrl.target.distanceToSquared(ctrl.tTarget) < 0.01) ctrl.target.copy(ctrl.tTarget);
  if (Math.abs(ctrl.dist - ctrl.tDist) < 0.02) ctrl.dist = ctrl.tDist;
  if (Math.abs(ctrl.polar - ctrl.tPolar) < 0.0005) ctrl.polar = ctrl.tPolar;
  if (Math.abs(ctrl.azim - ctrl.tAzim) < 0.0005) ctrl.azim = ctrl.tAzim;

  // 侧栏开合：视口偏移平滑跟随（只改投影矩阵，不重建缓冲区）
  if (sbOff !== sbOffTarget) {
    sbOff += (sbOffTarget - sbOff) * (1 - Math.pow(0.0004, adt));
    if (Math.abs(sbOff - sbOffTarget) < 0.4) sbOff = sbOffTarget;
  }
  if (Math.abs(sbOff - sbOffApplied) > 0.05) updateViewOffset();

  applyCamera();
  updatePinScreen();
  if (popupId) positionPopup();

  // 路线上的全息扫描光点
  if (routeState.curve && routeState.pulse) {
    routeState.pulseT = (routeState.pulseT + adt * 0.085) % 1;
    routeState.pulse.position.copy(routeState.curve.getPointAt(routeState.pulseT));
  }
  if (routeState.curve && routeState.arrows.length) {
    const cv = canvas.getBoundingClientRect();
    for (const a of routeState.arrows) {
      _routeP.copy(a.sp.position).project(camera);
      _routeT.copy(a.sp.position).addScaledVector(routeState.curve.getTangentAt(a.t), 10).project(camera);
      const dx = (_routeT.x - _routeP.x) * cv.width;
      const dy = -(_routeT.y - _routeP.y) * cv.height;
      a.sp.material.rotation = Math.atan2(dx, -dy);
    }
  }

  // 导览推进
  if (tour.playing) {
    tour.dwell += adt;
    if (tour.dwell > TOUR_DWELL) stepTour(1);
  }

  // 图钉动画
  const pulse = (lastT * 0.9) % 1;
  pins.forEach((p) => {
    if (p.targetGlow !== p.fromGlow) {
      p.glowT = Math.min(1, (p.glowT ?? 1) + adt / GLOW_DUR);
      p.glow = p.fromGlow + (p.targetGlow - p.fromGlow) * easeOutCubic(p.glowT);
      if (p.glowT >= 1) { p.glow = p.targetGlow; p.fromGlow = p.targetGlow; }
    }
    const g = p.glow;
    // 悬浮：上下轻微浮动 + 自转（棱角体转动时棱线扫过，立体感更强）
    const bob = Math.sin(lastT * 1.7 + p.spot.lng * 3.0) * 1.3;
    const floatY = p.baseH + bob + g * 2.2;
    p.head.position.y = floatY;
    p.head.rotation.y = lastT * (0.55 + (p.spot.tier === 3 ? 0.25 : 0)) + p.spot.lat;
    p.halo.position.y = floatY;

    // 当前站：自身发光 —— 棱角体自发光拉满 + 尺寸呼吸 + 勾边加亮 + 光晕 + 点光源 + 脉冲环
    p.stemMat.uniforms.uGlow.value = g;
    p.headMat.emissiveIntensity = 0.55 + g * 2.3 + p.hover * 0.9;
    p.edgeMat.opacity = 0.55 + g * 0.45;
    // 悬停：棱角体放大 0.5 倍并加亮勾边
    p.hover += ((p.spot.id === hoverId ? 1 : 0) - p.hover) * (1 - Math.pow(1e-30, adt));
    if (Math.abs(p.hover - (p.spot.id === hoverId ? 1 : 0)) < 0.004) p.hover = p.spot.id === hoverId ? 1 : 0;
    const hov = 1 + 0.5 * p.hover;
    const breathe = 1 + g * (0.30 + 0.10 * Math.sin(lastT * 3.2));
    p.head.scale.set(p.gemS * 0.78 * breathe * hov, p.gemS * 1.18 * breathe * hov, p.gemS * 0.78 * breathe * hov);
    p.edgeMat.opacity = 0.55 + g * 0.45 + p.hover * 0.45;
    p.haloMat.opacity = g * (0.62 + 0.18 * Math.sin(lastT * 3.2));
    const hs = 15 + g * 7 * (0.9 + 0.1 * Math.sin(lastT * 3.2));
    p.halo.scale.set(hs, hs, 1);
    p.light.intensity = g * 260;
    p.ringMat.opacity = g * 0.85 * (1 - pulse);
    const rs = 1 + pulse * 2.6;
    p.ring.scale.set(rs, 1, rs);
    // 非当前站在导览时略微压暗，突出当前站
    const dim = tour.playing && !g ? 0.55 : 1;
    p.headMat.opacity = 0.96 * dim;
    // 光丝长度随悬浮高度变化
    p.stem.scale.y = Math.max(0.1, floatY - p.gemS * 1.18);
  });

  // 标签：锚点跟随图钉顶部（并让出标签自身半高，避免压住头球），再叠加避让偏移
  labels.forEach((L) => {
    if (L.pin) {
      const d = camera.position.distanceTo(L.anchor);
      const sinP = Math.max(0.08, Math.sin(ctrl.polar));
      L.anchor.y = L.pin.baseY + L.pin.head.position.y + L.pin.gemS * 1.18 + 2.2 +
        (L.sp.scale.y * d) / (2 * sinP);
    }
    L.sp.position.set(L.anchor.x, L.anchor.y + L.worldOff, L.anchor.z);
    const m = L.sp.material;
    m.opacity += (L.tOp - m.opacity) * 0.22;
    m.visible = m.opacity > 0.02;
  });
  if (declutterTick++ % 3 === 0) declutter();

  holoUniforms.uTime.value = lastT;
  holoUniforms.uCam.value.copy(camera.position);
  holoUniforms.uScan.value = (lastT * 0.22) % 1.35 - 0.18;
  holoUniforms.uReveal.value = Math.min(1, lastT / 2.2);
  holoUniforms.uDim.value += ((tour.playing ? 1 : 0) - holoUniforms.uDim.value) * 0.08;
  const fp = pins.find((x) => x.spot.id === activeId);
  holoUniforms.uFocusCity.value = fp ? fp.cityId : 0;
  // 底座环缓慢反向旋转
  projector.rings.forEach((r, i) => { r.rotation.y = lastT * (i % 2 ? -0.05 : 0.08); });
  composer.render();
}

// ---------- 音频：首次交互解锁（浏览器自动播放策略）+ 启动音效 ----------
audio.init().then(() => {
  if (window.__GX_LIBRARY__ && window.__GX_LIBRARY__.length) {
    const n = audio.music.loadEmbedded(window.__GX_LIBRARY__);
    if (n) setTimeout(() => toast('已载入 ' + n + ' 首内置歌曲'), 500);
  }
});
const unlock = () => { audio.resume(); };
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) =>
  window.addEventListener(ev, unlock, { once: false, passive: true }));
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && popupId) hideSpotPopup(); });

// ---------- 音乐播放器界面 ----------
(function setupPlayer() {
  const nameEl = $('auName'), progEl = $('auProg'), timeEl = $('auTime');
  const playBtn = $('auPlay'), sfxBtn = $('auSfx'), listEl = $('auTracks');
  const volEl = $('auVol'), countEl = $('auCount'), fileEl = $('auFile');
  const barEl = $('auBar'), audioEl = $('audio');
  const fmt = (t) => {
    if (!isFinite(t) || t < 0) return '0:00';
    const m = Math.floor(t / 60), s2 = Math.floor(t % 60);
    return m + ':' + String(s2).padStart(2, '0');
  };

  function render() {
    const tr = audio.music.tracks[audio.music.cur];
    nameEl.textContent = tr ? tr.name : '添加歌曲后即可播放';
    playBtn.textContent = audio.music.playing ? '❚❚' : '▶';
    playBtn.classList.toggle('on', audio.music.playing);
    sfxBtn.classList.toggle('on', audio.state.sfxOn);
    sfxBtn.classList.toggle('off', !audio.state.sfxOn);
    countEl.textContent = audio.music.tracks.length + ' 首';
    listEl.innerHTML = '';
    audio.music.tracks.forEach((t, i) => {
      const li = document.createElement('li');
      li.className = i === audio.music.cur ? 'on' : '';
      const tag = (t.kind === 'gen' ? '内置' : '本地') + (t.lrc ? ' · 词' : '') + (t.error ? ' · 无法解码' : '');
      li.innerHTML = `<i>${String(i + 1).padStart(2, '0')}</i><span></span><em>${tag}</em><button class="au-del" title="删除《">×</button>`;
      li.querySelector('span').textContent = t.name;
      li.querySelector('.au-del').title = '删除《' + t.name + '》';
      li.querySelector('.au-del').addEventListener('click', (e) => {
        e.stopPropagation();
        audio.sfx.toggle();
        audio.music.remove(i);
        toast('已删除《' + t.name + '》');
      });
      li.addEventListener('click', () => { audio.sfx.select(); audio.music.select(i); });
      listEl.appendChild(li);
    });
  }
  audio.onChange(render);

  const lyrEl = $('auLyric');
  const lp = lyrEl.querySelector('.lp'), lc = lyrEl.querySelector('.lc'), ln = lyrEl.querySelector('.ln');
  function tick() {
    const p = audio.music.progress;
    const pct = p.dur > 0 ? Math.min(100, (p.t / p.dur) * 100) : 0;
    progEl.style.width = pct + '%';
    timeEl.textContent = p.loop ? fmt(p.t) + ' ↻' : fmt(p.t) + ' / ' + fmt(p.dur);
    // 歌词同步
    const L = audio.music.lyricAt(p.t);
    lyrEl.classList.toggle('show', !!L.has);
    if (L.has) {
      if (lp.textContent !== L.prev) lp.textContent = L.prev || '';
      if (lc.textContent !== L.cur) lc.textContent = L.cur || '';
      if (ln.textContent !== L.next) ln.textContent = L.next || '';
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  $('auPrev').addEventListener('click', () => { audio.sfx.click(); audio.music.prev(); });
  $('auNext').addEventListener('click', () => { audio.sfx.click(); audio.music.next(); });
  playBtn.addEventListener('click', () => { audio.sfx.toggle(); audio.music.toggle(); });
  sfxBtn.addEventListener('click', () => { audio.setSfx(!audio.state.sfxOn); audio.sfx.click(); });
  $('auList').addEventListener('click', () => { audio.sfx.toggle(); listEl.classList.toggle('show'); });
  volEl.addEventListener('input', () => audio.music.setVolume(+volEl.value / 100));
  const sfxVolEl = $('auSfxVol'), sfxPctEl = $('auSfxPct');
  sfxVolEl.addEventListener('input', () => {
    audio.setSfxVolume(+sfxVolEl.value / 100);
    sfxPctEl.textContent = sfxVolEl.value + '%';
  });

  // 进度条点击跳转（仅本地曲目可精确跳转）
  barEl.addEventListener('click', (e) => {
    const tr = audio.music.tracks[audio.music.cur];
    if (!tr || tr.kind !== 'file' || !tr.el || !isFinite(tr.el.duration)) return;
    const r = barEl.getBoundingClientRect();
    tr.el.currentTime = ((e.clientX - r.left) / r.width) * tr.el.duration;
  });

  // 添加歌曲：文件选择 + 拖拽
  const addFiles = async (files) => {
    const r = await audio.music.addFiles(files);
    if (r.audio) {
      audio.sfx.click();
      audio.music.select(audio.music.tracks.length - r.audio);
      toast(r.lyrics ? `已添加 ${r.audio} 首歌曲，并匹配 ${r.lyrics} 份歌词` : `已添加 ${r.audio} 首歌曲`);
    } else if (r.lyrics) {
      audio.sfx.click();
      toast(`已载入 ${r.lyrics} 份歌词` + (audio.music.tracks.some((t) => t.lrc) ? '' : '（未找到同名歌曲）'));
    } else {
      toast('未识别到可用的音频或歌词文件');
    }
  };
  fileEl.addEventListener('change', () => { addFiles(fileEl.files); fileEl.value = ''; });

  // 扫描本文件：选择文件夹，批量导入
  const dirEl = $('auDir');
  dirEl.addEventListener('change', async () => {
    if (!dirEl.files.length) return;
    addFiles(dirEl.files);
    dirEl.value = '';
  });

  // 一键清空：先确认，避免误删
  $('auClear').addEventListener('click', () => {
    const n = audio.music.tracks.length;
    if (!n) { toast('列表已经是空的'); return; }
    if (!window.confirm(`确定删除全部 ${n} 首歌曲吗？`)) return;
    audio.sfx.toggle();
    audio.music.clearAll();
    toast(`已清空 ${n} 首歌曲`);
  });

  // 保存曲库到地图：生成自带歌曲的新 HTML（真正持久，不依赖浏览器存储）
  $('auSave').addEventListener('click', async () => {
    audio.sfx.click();
    const list = await audio.music.exportLibrary();
    if (!list.length) { toast('列表里还没有歌曲'); return; }
    toast('正在打包曲库，请稍候…');
    try {
      // 用 DOM 克隆后再序列化，避免 esbuild 压缩代码中的特殊序列被误伤
      const clone = document.documentElement.cloneNode(true);
      const tag = document.createElement('script');
      tag.setAttribute('data-gx-library', '1');
      tag.textContent = 'window.__GX_LIBRARY__=' + JSON.stringify(list).replace(/</g, '\\u003c') + ';';
      clone.querySelector('body').appendChild(tag);
      const out = '<!DOCTYPE html>\n' + clone.outerHTML;
      const blob = new Blob([out], { type: 'text/html;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '广西3D旅行导览地图_含曲库.html';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      toast('已生成自带歌曲的地图文件');
    } catch (e) { toast('打包失败：' + String(e.message || e).slice(0, 30)); }
  });

  // 扫描本电脑：系统目录选择器（用户从任意盘符/文件夹选择），递归扫描
  $('auScanPC').addEventListener('click', async () => {
    audio.sfx.click();
    if (typeof window.showDirectoryPicker !== 'function') {
      toast('此浏览器不支持目录扫描，请用「扫描本文件」');
      return;
    }
    try {
      toast('请在弹出的窗口中选择要扫描的文件夹…');
      const handle = await window.showDirectoryPicker({ id: 'gx-music', mode: 'read' });
      const r = await audio.music.scanDirectory(handle);
      if (r.audio) {
        audio.sfx.click();
        audio.music.select(audio.music.tracks.length - r.audio);
        toast(r.lyrics ? `扫描完成：${r.audio} 首歌曲，${r.lyrics} 份歌词` : `扫描完成：${r.audio} 首歌曲`);
      } else toast('所选文件夹内未找到可播放的音频文件');
    } catch (e) {
      if (e && e.name !== 'AbortError') toast('扫描失败：' + String(e.message || e).slice(0, 40));
    }
  });
  ['dragenter', 'dragover'].forEach((ev) => audioEl.addEventListener(ev, (e) => {
    e.preventDefault(); audioEl.classList.add('drop');
  }));
  ['dragleave', 'drop'].forEach((ev) => audioEl.addEventListener(ev, (e) => {
    e.preventDefault(); audioEl.classList.remove('drop');
  }));
  audioEl.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));
  // 整个窗口也接受拖入
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });

  render();
})();

// ---------- 启动 ----------
window.__gxAudio = audio;
$('stationCount').textContent = SPOTS.length + ' 站';
resize();
sbOff = sbOffTarget = measureSidebar();
updateViewOffset();
layoutLabelScales();
initRouteUI();
applyKindFilter(document.body.dataset.kindFilter || 'all');
updateTourBtn();
setActive(SPOTS[0].id);
ctrl.target.copy(ctrl.tTarget);
ctrl.dist = ctrl.tDist = 980;
applyCamera();
frame();

// 暴露给测试
window.__gx = {
  SPOTS, KINDS, PHOTOS, pins, ctrl, tour, labels, audio,
  goTo, startTour, stopTour, stepTour, setSidebar, applyKindFilter,
  ROUTE_PRESETS, routeState, setRoute, toggleRouteSpot, optimizeOrder, routeStats, fitRoute,
  get activeId() { return activeId; },
  project(id) {
    const p = pins.find((x) => x.spot.id === id);
    const v = p.world.clone().project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
  },
  glowOf(id) { const p = pins.find((x) => x.spot.id === id); return p ? p.glow : -1; },
  renderer, scene, camera
};
