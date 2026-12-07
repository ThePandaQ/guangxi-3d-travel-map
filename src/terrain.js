// 全息地形：DEM 高程位移 + 全息着色（等高线/网格/坡度/菲涅尔/扫描束）
//          + 显眼的市界区域划分 + 投影底座
import * as THREE from 'three';
import GEO from '../data/geo_world.json';
import DEM from '../data/dem.json';
import REG from '../data/regions.json';

const S = GEO.scale;
const KX = Math.cos(23.6 * Math.PI / 180);
const LNG_C = 108.8, LAT_C = 23.6;
export function toWorld(lng, lat) {
  // x = 东，y = 上，z = 南（北 → -Z）。右手系下这样才不会产生东西镜像
  return [(lng - LNG_C) * KX * S, -(lat - LAT_C) * S];
}

// ---------- 解码 ----------
function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const demBytes = b64ToBytes(DEM.data);
const demU16 = new Uint16Array(demBytes.buffer, demBytes.byteOffset, demBytes.length / 2);
const DW = DEM.w, DH = DEM.h;
const maskBytes = b64ToBytes(REG.mask);
const cityIdBytes = b64ToBytes(REG.cityId);
const cityBorderBytes = b64ToBytes(REG.cityBorder);
const provBorderBytes = b64ToBytes(REG.provBorder);
const W2 = REG.w2, H2 = REG.h2;

const WX0 = toWorld(DEM.lng0, DEM.lat0)[0], WX1 = toWorld(DEM.lng1, DEM.lat1)[0];
const WZ0 = toWorld(DEM.lng0, DEM.lat0)[1], WZ1 = toWorld(DEM.lng1, DEM.lat1)[1];

/** 垂直夸张：每米对应的世界单位（1 单位 ≈ 1.11 km） */
export const H_SCALE = 0.030;

// 约定：u 自西向东 0→1；v 自南向北 0→1。DEM 图像第 0 行是北。
function demNorm(u, v) {
  const x = Math.min(DW - 1, Math.max(0, Math.round(u * (DW - 1))));
  const y = Math.min(DH - 1, Math.max(0, Math.round((1 - v) * (DH - 1))));
  return demU16[y * DW + x] / 65535;
}
function maskAt(u, v) {
  const x = Math.min(DW - 1, Math.max(0, Math.round(u * (DW - 1))));
  const y = Math.min(DH - 1, Math.max(0, Math.round((1 - v) * (DH - 1))));
  return maskBytes[y * DW + x] / 255;
}
function uvOf(lng, lat) {
  return [(lng - DEM.lng0) / (DEM.lng1 - DEM.lng0), (lat - DEM.lat0) / (DEM.lat1 - DEM.lat0)];
}
function uvOfWorld(x, z) {
  // v：0=南缘(WZ0) → 1=北缘(WZ1)，与 Z 的正负号无关
  return [(x - WX0) / (WX1 - WX0), (z - WZ0) / (WZ1 - WZ0)];
}
function heightAtUV(u, v) {
  return (DEM.hmin + demNorm(u, v) * (DEM.hmax - DEM.hmin)) * H_SCALE;
}
/** 经纬度处的地表高度（世界单位）；省域外（含海）返回 null。
 *  海岸线上的点在 512×448 掩膜下可能落到"海"像素，故做小邻域搜索兜底。 */
export function terrainY(lng, lat) {
  const [u, v] = uvOf(lng, lat);
  if (maskAt(u, v) > 0.5) return heightAtUV(u, v);
  const du = 2.5 / DW, dv = 2.5 / DH;
  for (let r = 1; r <= 3; r++) {
    let best = null;
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const uu = u + i * du, vv = v + j * dv;
        if (maskAt(uu, vv) > 0.5) {
          const h = heightAtUV(uu, vv);
          if (best == null || h > best) best = h;
        }
      }
    }
    if (best != null) return best;
  }
  return null;
}
/** 该点所属市（1..14），不在省域内返回 0 */
export function cityIdAt(lng, lat) {
  const [u, v] = uvOf(lng, lat);
  const x = Math.min(W2 - 1, Math.max(0, Math.round(u * (W2 - 1))));
  const y = Math.min(H2 - 1, Math.max(0, Math.round((1 - v) * (H2 - 1))));
  return cityIdBytes[y * W2 + x];
}

// ---------- 地形网格 ----------
// 注意：height 必须传绝对值。WZ1-WZ0 为负（北=-Z），若直接传入会让 PlaneGeometry 的
// 顶点行序反转，导致 uv.y 与南北方向相反 —— 掩膜/市界/市色调全部上下颠倒。
const SEG_X = 528, SEG_Z = 416;
const geo = new THREE.PlaneGeometry(WX1 - WX0, Math.abs(WZ1 - WZ0), SEG_X, SEG_Z);
geo.rotateX(-Math.PI / 2);
geo.translate((WX0 + WX1) / 2, 0, (WZ0 + WZ1) / 2);

{
  const pos = geo.attributes.position;
  const hAttr = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const [u, v] = uvOfWorld(pos.getX(i), pos.getZ(i));   // z 越大越靠北 → v 越大
    const m = maskAt(u, v);
    pos.setY(i, m > 0.5 ? heightAtUV(u, v) : -0.6);
    hAttr[i] = demNorm(u, v);
  }
  geo.setAttribute('aH', new THREE.BufferAttribute(hAttr, 1));
  geo.computeVertexNormals();
}

// ---------- 纹理 ----------
const mkTex = (bytes, w, h, filter) => {
  const t = new THREE.DataTexture(bytes, w, h, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = filter; t.minFilter = filter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
};
const maskTex = mkTex(maskBytes, DW, DH, THREE.LinearFilter);
const cityIdTex = mkTex(cityIdBytes, W2, H2, THREE.NearestFilter);
const cityBorderTex = mkTex(cityBorderBytes, W2, H2, THREE.LinearFilter);
const provBorderTex = mkTex(provBorderBytes, W2, H2, THREE.LinearFilter);

export const holoUniforms = {
  uTime: { value: 0 },
  uMask: { value: maskTex },
  uCityId: { value: cityIdTex },
  uCityBorder: { value: cityBorderTex },
  uProvBorder: { value: provBorderTex },
  uScan: { value: 0 },
  uReveal: { value: 1 },
  uCam: { value: new THREE.Vector3() },
  uDim: { value: 0 },
  uFocusCity: { value: 0 },
};

const holoVert = `
attribute float aH;
varying vec3 vW; varying vec2 vUv; varying float vH; varying vec3 vN;
void main(){
  vUv = uv; vH = aH;
  vec4 w = modelMatrix * vec4(position,1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const holoFrag = `
precision highp float;
uniform float uTime, uScan, uReveal, uDim, uFocusCity;
uniform sampler2D uMask, uCityId, uCityBorder, uProvBorder;
uniform vec3 uCam;
varying vec3 vW; varying vec2 vUv; varying float vH; varying vec3 vN;

vec3 ramp(float t){
  vec3 c0=vec3(0.004,0.020,0.055);
  vec3 c1=vec3(0.006,0.055,0.125);
  vec3 c2=vec3(0.014,0.170,0.240);
  vec3 c3=vec3(0.090,0.380,0.320);
  vec3 c4=vec3(0.600,0.620,0.470);
  t = clamp(t,0.,1.);
  if(t<0.25) return mix(c0,c1,t/0.25);
  if(t<0.50) return mix(c1,c2,(t-0.25)/0.25);
  if(t<0.78) return mix(c2,c3,(t-0.50)/0.28);
  return mix(c3,c4,(t-0.78)/0.22);
}

vec3 hue2rgb(float h){
  return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
}
// 每市一个明显不同的色相（黄金角分布，相邻市不易撞色）
vec3 cityHue(float id){
  vec3 c = hue2rgb(fract(id * 0.61803398875 + 0.08));
  return mix(vec3(0.5), c, 0.78);     // 略降饱和，保留全息感
}

void main(){
  vec2 muv = vec2(vUv.x, 1.0 - vUv.y);
  float m = texture2D(uMask, muv).r;
  if(m < 0.015) discard;

  vec2 c = vUv - 0.5;
  float rr = length(c) * 1.42;
  float reveal = smoothstep(0.0, 0.12, uReveal * 1.25 - rr);
  if(reveal < 0.01) discard;

  float h = clamp(vH * 1.25, 0.0, 1.0);
  vec3 col = ramp(h);

  // ---- 市域划分 ----
  float cid = texture2D(uCityId, muv).r * 255.0;
  float bd = pow(texture2D(uCityBorder, muv).r, 1.6);
  float pbd = pow(texture2D(uProvBorder, muv).r, 1.4);

  // 等高线
  float cl = h * 18.0;
  float grad = fwidth(cl);
  float cw = max(grad * 1.1, 1e-4);
  float line = 1.0 - smoothstep(0.0, cw, abs(fract(cl - 0.5) - 0.5));
  line *= smoothstep(0.0010, 0.0050, grad) * (1.0 - smoothstep(0.10, 0.32, grad));
  col += vec3(0.30,0.95,0.90) * line * 0.30;

  // 经纬网格
  vec2 g = vUv * vec2(34.0, 30.0);
  vec2 gw = max(fwidth(g), vec2(1e-4));
  vec2 gd = abs(fract(g - 0.5) - 0.5) / gw;
  float grid = 1.0 - smoothstep(0.0, 1.0, min(gd.x, gd.y));
  col += vec3(0.12,0.55,0.85) * grid * 0.06;

  // 坡度明暗
  vec3 N = normalize(vN);
  float lam = clamp(dot(N, normalize(vec3(-0.45, 0.80, 0.40))), 0.0, 1.0);
  col *= 0.55 + 0.75 * lam;

  // 按市上色：保留地形明暗（lum），只替换色相 → 各市区域一眼可分
  if(cid > 0.5){
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, cityHue(cid) * (0.12 + 2.9 * lum), 0.70);
  }

  // 菲涅尔
  vec3 V = normalize(uCam - vW);
  float fr = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.6);
  col += vec3(0.16,0.60,0.80) * fr * 0.26;

  // 扫描束
  float sd = (vUv.y - uScan);
  float beam = exp(-sd*sd*2600.0) + 0.35*exp(-sd*sd*220.0)*step(sd,0.0);
  col += vec3(0.35,0.90,0.95) * beam * 0.42;

  float sl = 0.5 + 0.5*sin(vW.y*7.0 - uTime*3.0);
  col *= 0.92 + 0.08*sl;

  // 市界：亮青白发光带；省界：更亮的金色描边
  col += vec3(0.75,1.00,1.00) * bd * 0.95;
  col += vec3(1.00,0.74,0.26) * pbd * 0.95;

  // 省域边缘辉光
  float edge = smoothstep(0.015,0.40,m) * (1.0 - smoothstep(0.40,0.95,m));
  col += vec3(0.25,0.80,0.95) * edge * 0.32;

  // 聚焦：当前站所属市提亮，其余压暗
  float focus = (uFocusCity > 0.5 && abs(cid - uFocusCity) > 0.5) ? 1.0 : 0.0;
  col *= mix(1.0, 0.45, focus * uDim);

  col *= mix(1.0, 0.72, uDim);

  float alpha = clamp(0.92 + max(edge, bd)*0.08, 0.0, 1.0) * reveal;
  gl_FragColor = vec4(col, alpha);
}`;

export const terrainMat = new THREE.ShaderMaterial({
  uniforms: holoUniforms,
  vertexShader: holoVert,
  fragmentShader: holoFrag,
  transparent: true,
  side: THREE.DoubleSide,
});

export const terrain = new THREE.Mesh(geo, terrainMat);
terrain.renderOrder = 1;

export const wireMat = new THREE.MeshBasicMaterial({
  color: 0x4fd8f0, wireframe: true, transparent: true, opacity: 0.028,
  depthWrite: false, blending: THREE.AdditiveBlending,
});
export const terrainWire = new THREE.Mesh(geo, wireMat);
terrainWire.position.y = 0.12;
terrainWire.renderOrder = 2;

// ---------- 省界轮廓线（含海岛）----------
export function buildBorderLine() {
  const grp = new THREE.Group();
  const mat = new THREE.LineBasicMaterial({
    color: 0x9feaf5, transparent: true, opacity: 0.75, depthWrite: false,
  });
  GEO.provRings.forEach((ring) => {
    const pts = ring.map((p) => {
      const [u, v] = uvOfWorld(p[0], p[1]);
      const y = maskAt(u, v) > 0.5 ? heightAtUV(u, v) + 1.1 : 0.2;
      return new THREE.Vector3(p[0], y, p[1]);
    });
    grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
  });
  return grp;
}

// ---------- 投影底座 ----------
export function buildProjector() {
  const grp = new THREE.Group();
  const CX = (WX0 + WX1) / 2, CZ = (WZ0 + WZ1) / 2;
  // 环半径取底板内切圆，确保环完全落在底板内，不在板外形成多余区域
  const R = Math.min(WX1 - WX0, WZ1 - WZ0) / 2 * 0.96;
  const y0 = -34;

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x39d6ff, transparent: true, opacity: 0.30, side: THREE.DoubleSide,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const rings = [];
  [1.0, 0.82, 0.64, 0.46, 0.28].forEach((k, i) => {
    const g = new THREE.RingGeometry(R * k - 1.4, R * k, 128);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, ringMat.clone());
    m.material.opacity = 0.20 - i * 0.03;
    m.position.set(CX, y0, CZ);
    grp.add(m);
    rings.push(m);
  });

  {
    const pts = [];
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const r0 = R * 1.0, r1 = R * (i % 6 === 0 ? 1.07 : 1.03);
      pts.push(new THREE.Vector3(CX + Math.cos(a) * r0, y0, CZ + Math.sin(a) * r0));
      pts.push(new THREE.Vector3(CX + Math.cos(a) * r1, y0, CZ + Math.sin(a) * r1));
    }
    grp.add(new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x39d6ff, transparent: true, opacity: 0.26, depthWrite: false })));
  }

  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uTime: holoUniforms.uTime },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      varying vec2 vUv; uniform float uTime;
      void main(){
        float a = pow(1.0 - vUv.y, 1.8) * 0.11;
        a *= 0.75 + 0.25*sin(vUv.y*38.0 - uTime*5.0);
        gl_FragColor = vec4(0.25,0.85,1.0, a);
      }`,
  });
  [[WX0, WZ0], [WX1, WZ0], [WX0, WZ1], [WX1, WZ1], [CX, CZ]].forEach(([x, z], i) => {
    const r = i === 4 ? 26 : 9;
    const g = new THREE.CylinderGeometry(r * 0.35, r, Math.abs(y0) + 6, 24, 1, true);
    const m = new THREE.Mesh(g, beamMat);
    m.position.set(x, y0 / 2 + 3, z);
    grp.add(m);
  });

  // 矩形网格：贴合地形范围（不再用远超地形的方形大网格）
  const gw = (WX1 - WX0) * 1.06, gd = (WZ1 - WZ0) * 1.06;
  const gp = [];
  const N = 34;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    gp.push(new THREE.Vector3(CX - gw / 2 + t * gw, y0 - 0.5, CZ - gd / 2),
            new THREE.Vector3(CX - gw / 2 + t * gw, y0 - 0.5, CZ + gd / 2));
  }
  for (let j = 0; j <= N; j++) {
    const t = j / N;
    gp.push(new THREE.Vector3(CX - gw / 2, y0 - 0.5, CZ - gd / 2 + t * gd),
            new THREE.Vector3(CX + gw / 2, y0 - 0.5, CZ - gd / 2 + t * gd));
  }
  const grid = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(gp),
    new THREE.LineBasicMaterial({ color: 0x1f8fbf, transparent: true, opacity: 0.16, depthWrite: false }));
  grp.add(grid);

  // 底板描边
  const bp = [
    new THREE.Vector3(CX - gw / 2, y0 - 0.4, CZ - gd / 2), new THREE.Vector3(CX + gw / 2, y0 - 0.4, CZ - gd / 2),
    new THREE.Vector3(CX + gw / 2, y0 - 0.4, CZ + gd / 2), new THREE.Vector3(CX - gw / 2, y0 - 0.4, CZ + gd / 2),
    new THREE.Vector3(CX - gw / 2, y0 - 0.4, CZ - gd / 2),
  ];
  grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(bp),
    new THREE.LineBasicMaterial({ color: 0x39d6ff, transparent: true, opacity: 0.38, depthWrite: false })));

  return { group: grp, rings, ringMat, CX, CZ, R, y0 };
}

export { DW, DH, WX0, WX1, WZ0, WZ1 };
