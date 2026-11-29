import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = s => document.querySelector(s);
const V3 = THREE.Vector3, clamp = THREE.MathUtils.clamp, D2R = Math.PI / 180;
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
const tick = () => new Promise(r => setTimeout(r, 0));
const setLoad = f => { $('#loadBar').style.width = Math.round(f * 100) + '%'; };

// ---------- случайность и шум (детерминированные — город одинаковый при каждом запуске) ----------
let seed = 20261129;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y) => vnoise(x, y) * .5 + vnoise(x * 2.1, y * 2.1) * .3 + vnoise(x * 4.3, y * 4.3) * .2;

// ---------- рендер ----------
const cv = $('#cv');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .58;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, 1, .05, 70000);
scene.add(camera);

function canvasTex(w, h, fn, srgb = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

// ---------- небо, солнце, дымка ----------
const sunDir = new V3().setFromSphericalCoords(1, (90 - 36) * D2R, 205 * D2R);
const sky = new Sky(); sky.scale.setScalar(60000); scene.add(sky);
{
  const u = sky.material.uniforms;
  u.turbidity.value = 2.4; u.rayleigh.value = 1.9; u.mieCoefficient.value = .004; u.mieDirectionalG.value = .86;
  u.sunPosition.value.copy(sunDir);
  if (u.cloudCoverage) { u.cloudCoverage.value = .26; u.cloudDensity.value = .45; u.cloudElevation.value = .55; }
}
scene.fog = new THREE.FogExp2(0xaec3d8, .000026);
const hemi = new THREE.HemisphereLight(0xd4e6ff, 0x6a5e48, 1.25); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0dc, 3.4);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -450, right: 450, top: 450, bottom: -450, near: 10, far: 7000 });
sun.shadow.bias = -.0003; sun.shadow.normalBias = 1.5;
scene.add(sun, sun.target);
{ // отражения неба на стекле, воде, металле
  const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene(), s2 = new Sky();
  s2.scale.setScalar(1000); s2.material.uniforms.sunPosition.value.copy(sunDir);
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) s2.material.uniforms[k].value = sky.material.uniforms[k].value;
  if (s2.material.uniforms.cloudCoverage) s2.material.uniforms.cloudCoverage.value = 0;
  es.add(s2);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(900, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4a4a40 })); ground.position.y = -20; es.add(ground);
  scene.environment = pm.fromScene(es, 0, 1, 2000).texture;
  scene.environmentIntensity = .9;
}

// ---------- география (метры: x — восток, z — юг; Кремль в начале координат) ----------
const RIVER_PTS = [[-18000, -5200], [-13000, -3400], [-9500, -1600], [-6800, -1500], [-5000, -700], [-4300, 700], [-5000, 2400], [-5600, 4100], [-4600, 5100], [-3300, 4500], [-2700, 2900], [-1900, 1400], [-900, 650], [0, 430], [1100, 650], [2100, 1500], [3400, 2700], [5100, 4100], [7400, 4900], [10300, 4400], [13800, 6000], [18500, 8200]];
const riverCurve = new THREE.CatmullRomCurve3(RIVER_PTS.map(([x, z]) => new V3(x, 0, z)), false, 'centripetal');
const RIVER_W = 210;
const riverSamples = riverCurve.getSpacedPoints(1400);
const riverHash = new Map(), RH = 600;
riverSamples.forEach(p => { const k = Math.floor(p.x / RH) + ',' + Math.floor(p.z / RH); (riverHash.get(k) || riverHash.set(k, []).get(k)).push(p); });
function riverDist(x, z) {
  const cx = Math.floor(x / RH), cz = Math.floor(z / RH); let d = 1e9;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = riverHash.get((cx + i) + ',' + (cz + j)); if (a) for (const p of a) { const q = (p.x - x) ** 2 + (p.z - z) ** 2; if (q < d) d = q; } }
  return Math.sqrt(d);
}
const PARKS = [{ x: -5300, z: 5900, r: 800 }, { x: 8600, z: -2600, r: 1800 }, { x: 4200, z: -10800, r: 2300 }, { x: -800, z: 12200, r: 1500 }, { x: -1600, z: 2300, r: 480 }, { x: -9800, z: -4800, r: 1300 }];
const inPark = (x, z) => PARKS.some(p => (x - p.x) ** 2 + (z - p.z) ** 2 < p.r * p.r);
export const ROADS = [];
const RINGS = [{ r: 2100, w: 46 }, { r: 4700, w: 52 }, { r: 10600, w: 70 }];
const LANDMARK_CLEAR = [{ x: 100, z: 0, r: 650 }, { x: -4450, z: -1250, r: 520 }, { x: -6200, z: 6450, r: 520 }, { x: 1200, z: -9200, r: 320 }];
const STALIN = [[-6200, 6450, 240, 1.55, .1], [1400, 760, 176, 1, .4], [-3700, 150, 198, 1.05, -.2], [-2500, 1650, 172, 1, .3], [-2650, -950, 156, .95, 0], [2600, -2650, 136, .85, .6], [1900, -1550, 138, .9, .2]];
// аэродром (в стороне Внуково), полоса смотрит на город
const AIR = new V3(-14200, 0, 9600);
const RWY_DIR = new V3(-AIR.x, 0, -AIR.z).normalize(), RWY_PERP = new V3(-RWY_DIR.z, 0, RWY_DIR.x);
const RWY_LEN = 2600, RWY_W = 45, RWY_YAW = Math.atan2(-RWY_DIR.x, -RWY_DIR.z);
const rw = (along, side = 0, alt = 0) => AIR.clone().addScaledVector(RWY_DIR, along).addScaledVector(RWY_PERP, side).setY(alt);
const onRunway = (x, z) => { const dx = x - AIR.x, dz = z - AIR.z, a = dx * RWY_DIR.x + dz * RWY_DIR.z, s = dx * RWY_PERP.x + dz * RWY_PERP.z; return Math.abs(a) < RWY_LEN / 2 && Math.abs(s) < RWY_W / 2 + 4; };
const nearAirfield = (x, z, pad = 600) => { const dx = x - AIR.x, dz = z - AIR.z, a = dx * RWY_DIR.x + dz * RWY_DIR.z, s = dx * RWY_PERP.x + dz * RWY_PERP.z; return Math.abs(a) < RWY_LEN / 2 + pad && s > -pad * .6 && s < 700 + pad * .4; };

// ---------- столкновения со зданиями ----------
const colGrid = new Map(), CG = 250;
function addCollider(x, z, rad, h) {
  const x0 = Math.floor((x - rad) / CG), x1 = Math.floor((x + rad) / CG), z0 = Math.floor((z - rad) / CG), z1 = Math.floor((z + rad) / CG);
  for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const k = i + ',' + j; (colGrid.get(k) || colGrid.set(k, []).get(k)).push({ x, z, rad, h }); }
}
function hitBuilding(p) {
  const a = colGrid.get(Math.floor(p.x / CG) + ',' + Math.floor(p.z / CG)); if (!a) return null;
  for (const b of a) if (p.y < b.h && (p.x - b.x) ** 2 + (p.z - b.z) ** 2 < b.rad * b.rad) return b;
  return null;
}

// ---------- материалы ----------
// атлас фасадов: 0 — панельный дом, 1 — кирпичный, 2 — классический (центр)
const facadeTex = canvasTex(1536, 512, (x, W, h) => {
  const w = 512;
  const noise = (ox, a) => { for (let i = 0; i < 5000; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * a})`; x.fillRect(ox + Math.random() * w, Math.random() * h, 2, 2); } };
  const win = (wx, wy, ww, wh, frame) => {
    const g = x.createLinearGradient(0, wy, 0, wy + wh); g.addColorStop(0, '#6d8299'); g.addColorStop(.55, '#33404f'); g.addColorStop(1, '#222a33');
    x.fillStyle = frame; x.fillRect(wx - 3, wy - 3, ww + 6, wh + 6); x.fillStyle = g; x.fillRect(wx, wy, ww, wh);
    x.fillStyle = 'rgba(255,255,255,.16)'; x.fillRect(wx, wy, ww * .4, wh); x.fillStyle = frame; x.fillRect(wx + ww / 2 - 2, wy, 4, wh); x.fillRect(wx, wy + wh * .32, ww, 3);
    if (Math.random() < .2) { x.fillStyle = Math.random() < .5 ? 'rgba(255,240,200,.35)' : 'rgba(180,200,255,.25)'; x.fillRect(wx, wy, ww, wh); }
  };
  // панель: светлые плиты со швами, балконы
  x.fillStyle = '#ecebe6'; x.fillRect(0, 0, w, h); noise(0, .04);
  for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
    const px = b * 128, py = f * 128;
    x.fillStyle = 'rgba(0,0,0,.12)'; x.fillRect(px, py, 128, 2); x.fillRect(px, py, 2, 128);
    win(px + 30, py + 34, 52, 58, '#f4f3ef');
    if (b % 2 === 1) { x.fillStyle = '#d9d6cf'; x.fillRect(px + 14, py + 92, 100, 26); x.fillStyle = 'rgba(0,0,0,.15)'; x.fillRect(px + 14, py + 116, 100, 3); }
  }
  // кирпич: кладка, окна с белыми рамами
  { const ox = 512; x.fillStyle = '#9c5a43'; x.fillRect(ox, 0, w, h);
    for (let y = 0; y < h; y += 8) for (let xx = (y / 8) % 2 ? -8 : 0; xx < w; xx += 16) { const v = 130 + Math.random() * 50 | 0; x.fillStyle = `rgb(${v},${v * .55 | 0},${v * .42 | 0})`; x.fillRect(ox + xx + 1, y + 1, 14, 6); }
    for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) win(ox + b * 128 + 34, f * 128 + 30, 58, 70, '#e8e4dc');
    noise(ox, .06); }
  // классика: штукатурка, карнизы, пилястры, высокие окна
  { const ox = 1024; x.fillStyle = '#f1e7d2'; x.fillRect(ox, 0, w, h); noise(ox, .05);
    for (let f = 0; f < 4; f++) { x.fillStyle = '#fbf6ec'; x.fillRect(ox, f * 128 + 118, w, 10); x.fillStyle = 'rgba(0,0,0,.1)'; x.fillRect(ox, f * 128 + 127, w, 2);
      for (let b = 0; b < 4; b++) { x.fillStyle = '#faf4e6'; x.fillRect(ox + b * 128, f * 128, 12, 128); win(ox + b * 128 + 40, f * 128 + 18, 48, 82, '#fbf7ee'); x.fillStyle = '#fbf6ec'; x.fillRect(ox + b * 128 + 34, f * 128 + 10, 60, 7); } } }
});
facadeTex.anisotropy = 8;
function facadeMaterial(instanced, color = 0xffffff, kind = 2) {
  const m = new THREE.MeshStandardMaterial({ map: facadeTex, color, roughness: .85, metalness: .02 });
  m.onBeforeCompile = sh => {
    const mat = instanced ? 'modelMatrix * instanceMatrix' : 'modelMatrix';
    sh.vertexShader = (instanced ? 'attribute float aKind;\n' : '') + 'varying vec2 vF; varying float vRoof; varying float vKind;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
    {
      vec4 wpF = ${mat} * vec4(position, 1.0);
      vec3 wnF = normalize(mat3(${mat}) * normal);
      vec2 tF = normalize(vec2(-wnF.z, wnF.x) + 1e-5);
      vRoof = abs(wnF.y) > .5 ? 1.0 : 0.0;
      vF = vec2(dot(wpF.xz, tF) / 46.0, wpF.y / 13.6);
      vKind = ${instanced ? 'aKind' : kind.toFixed(1)};
    }`);
    sh.fragmentShader = 'varying vec2 vF; varying float vRoof; varying float vKind;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
      vec2 fuvF = vec2((fract(vF.x) + vKind) / 3.0, fract(vF.y));
      vec4 sampledDiffuseColor = textureGrad(map, fuvF, dFdx(vF) * vec2(1.0 / 3.0, 1.0), dFdy(vF) * vec2(1.0 / 3.0, 1.0));
      if (vRoof > .5) sampledDiffuseColor = vec4(.34, .34, .35, 1.0);
      if (vRoof < .5 && vF.y < .26) sampledDiffuseColor.rgb *= .78;
      diffuseColor *= sampledDiffuseColor;`);
  };
  return m;
}
const glassMat = new THREE.MeshStandardMaterial({ color: 0x8aa6c2, metalness: .9, roughness: .07, envMapIntensity: 1.3 });
const goldGlass = new THREE.MeshStandardMaterial({ color: 0xc9a868, metalness: .95, roughness: .1 });
const gold = new THREE.MeshStandardMaterial({ color: 0xffc95a, metalness: 1, roughness: .18 });
const brick = new THREE.MeshStandardMaterial({ color: 0xa63a2a, roughness: .85 });
const greenRoof = new THREE.MeshStandardMaterial({ color: 0x2f5e43, roughness: .6, metalness: .2 });
const whiteStone = new THREE.MeshStandardMaterial({ color: 0xeeeae2, roughness: .75 });
const ruby = new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xc00000, emissiveIntensity: 1.2, roughness: .3 });
const concrete = new THREE.MeshStandardMaterial({ color: 0xd7d4cd, roughness: .8 });
const asphalt = new THREE.MeshStandardMaterial({ color: 0x3c3e42, roughness: .95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

// сборщик статических мешей по материалам (меньше отрисовок)
const batches = new Map();
function put(geo, mat, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  const m = new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(sx, sy, sz));
  g.applyMatrix4(m);
  (batches.get(mat) || batches.set(mat, []).get(mat)).push(g);
}
function flushBatches(castShadow = true) {
  for (const [mat, list] of batches) { const mesh = new THREE.Mesh(mergeGeometries(list), mat); mesh.castShadow = castShadow; mesh.receiveShadow = true; scene.add(mesh); }
  batches.clear();
}
const BOX = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0);
const CYL = (rt, rb, seg = 16) => new THREE.CylinderGeometry(rt, rb, 1, seg).translate(0, .5, 0);
const CONE = (seg = 16) => new THREE.ConeGeometry(1, 1, seg).translate(0, .5, 0);
const SPH = new THREE.SphereGeometry(1, 20, 14);

// ---------- построение мира ----------
async function buildWorld() {
  // земля
  const G = 100000, SEG = 260;
  const gg = new THREE.PlaneGeometry(G, G, SEG, SEG).rotateX(-Math.PI / 2);
  const pos = gg.attributes.position, cols = new Float32Array(pos.count * 3), c = new THREE.Color(), cityC = new THREE.Color(0x6e6c66), field = new THREE.Color(), forest = new THREE.Color(0x2f4a26);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), r = Math.hypot(x, z), n = fbm(x / 3000, z / 3000), n2 = vnoise(x / 700, z / 700), n3 = vnoise(x / 260, z / 260);
    field.setRGB(.33 + n2 * .14, .42 + n * .12, .2 + n2 * .06);
    if (vnoise(x / 1500 + 9, z / 1500) > .72) field.lerp(new THREE.Color(0x9a8a5a), .6);
    c.copy(field);
    if ((fbm(x / 2600 + 3, z / 2600) > .56 && r > 10800) || inPark(x, z)) c.lerp(forest, .85);
    const cityK = clamp((11800 - r) / 1800, 0, 1) * (inPark(x, z) ? .2 : 1);
    const urban = cityC.clone().lerp(new THREE.Color(0x3f5a34), clamp(n3 * 1.3 - .25, 0, .75));
    c.lerp(urban, cityK * (.85 + n2 * .15));
    if (nearAirfield(x, z, 200)) c.setRGB(.36, .5, .25);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  gg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const detail = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#d9d9d9'; x.fillRect(0, 0, w, h); for (let i = 0; i < 9000; i++) { const v = 170 + Math.random() * 85 | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); } });
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping; detail.repeat.set(G / 180, G / 180);
  const ground = new THREE.Mesh(gg, new THREE.MeshStandardMaterial({ map: detail, vertexColors: true, roughness: 1 }));
  ground.receiveShadow = true; scene.add(ground);
  setLoad(.15); await tick();

  // река
  {
    const N = riverSamples.length, P = new Float32Array(N * 6), I = [];
    for (let i = 0; i < N; i++) {
      const t = riverCurve.getTangentAt(i / (N - 1)), nx = -t.z, nz = t.x, p = riverSamples[i];
      P.set([p.x + nx * RIVER_W / 2, .6, p.z + nz * RIVER_W / 2, p.x - nx * RIVER_W / 2, .6, p.z - nz * RIVER_W / 2], i * 6);
      if (i < N - 1) { const a = i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(P, 3)); rg.setIndex(I); rg.computeVertexNormals();
    const water = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: 0x1d3644, roughness: .05, metalness: .05, envMapIntensity: 1.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    water.receiveShadow = true; scene.add(water);
  }
  // кольцевые дороги и вылетные магистрали
  for (const { r, w } of RINGS) { const m = new THREE.Mesh(new THREE.RingGeometry(r - w / 2, r + w / 2, 360).rotateX(-Math.PI / 2), asphalt); m.position.y = .35; m.receiveShadow = true; scene.add(m); }
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * Math.PI * 2 + .2, len = 24000, m = new THREE.Mesh(new THREE.PlaneGeometry(38, len).rotateX(-Math.PI / 2), asphalt);
    m.position.set(Math.cos(a) * (2100 + len / 2), .3, Math.sin(a) * (2100 + len / 2)); m.rotation.y = -a + Math.PI / 2; m.receiveShadow = true; scene.add(m);
  }
  setLoad(.25); await tick();

  // жилые кварталы
  {
    const list = [];
    const PAL_P = [0xffffff, 0xf3efe4, 0xe7edf3, 0xf4e9e2, 0xeceee6, 0xdfe5ea];
    const PAL_C = [0xf2c97a, 0xf4e2b8, 0xe9b3a0, 0xf6efe0, 0xe8c48e, 0xd9e0c8, 0xf0d0a8];
    const STEP = 230;
    for (let gx = -13000; gx <= 13000; gx += STEP) for (let gz = -13000; gz <= 13000; gz += STEP) {
      const r0 = Math.hypot(gx, gz); if (r0 > 13200) continue;
      const n = r0 < 3200 ? 2 : (rnd() < .5 ? 2 : 1);
      for (let k = 0; k < n; k++) {
        const x = gx + (rnd() - .5) * 170, z = gz + (rnd() - .5) * 170, r = Math.hypot(x, z);
        const dens = r < 10400 ? .93 : .32 * (1 - (r - 10400) / 2800); if (rnd() > dens) continue;
        if (riverDist(x, z) < RIVER_W / 2 + 70) continue;
        if (inPark(x, z) || nearAirfield(x, z)) continue;
        if (RINGS.some(q => Math.abs(r - q.r) < q.w / 2 + 35)) continue;
        if (LANDMARK_CLEAR.some(q => (x - q.x) ** 2 + (z - q.z) ** 2 < q.r * q.r)) continue;
        if (STALIN.some(([sx, sz]) => (x - sx) ** 2 + (z - sz) ** 2 < 230 * 230)) continue;
        let w, d, h, col, kind, roof = 'flat';
        if (r < 3200) { w = 40 + rnd() * 50; d = 22 + rnd() * 30; h = 16 + rnd() * 18 + (rnd() < .08 ? 20 : 0); kind = rnd() < .8 ? 2 : 1; col = kind === 2 ? PAL_C[(rnd() * PAL_C.length) | 0] : 0xffffff; roof = rnd() < .6 ? 'pitch' : 'flat'; }
        else if (r < 10600) {
          const t = rnd(); d = 12 + rnd() * 3;
          if (t < .28) { h = 15.5; w = 60 + rnd() * 30; kind = 1; col = 0xffffff; }            // кирпичная пятиэтажка
          else if (t < .62) { h = 28 + (rnd() < .5 ? 0 : 3); w = 90 + rnd() * 70; kind = 0; col = PAL_P[(rnd() * PAL_P.length) | 0]; } // панельная девятиэтажка
          else if (t < .84) { h = 47 + rnd() * 6; w = 70 + rnd() * 60; kind = 0; col = PAL_P[(rnd() * PAL_P.length) | 0]; }           // 16–17 этажей
          else if (t < .93) { h = 70 + rnd() * 25; w = 26 + rnd() * 8; d = 24 + rnd() * 8; kind = 0; col = PAL_P[(rnd() * PAL_P.length) | 0]; } // башня
          else { h = 14 + rnd() * 10; w = 40 + rnd() * 40; d = 20 + rnd() * 20; kind = 2; col = PAL_C[(rnd() * PAL_C.length) | 0]; roof = 'pitch'; }
        } else { w = 10 + rnd() * 8; d = 9 + rnd() * 6; h = 6 + rnd() * 5; kind = rnd() < .5 ? 1 : 2; col = kind === 2 ? PAL_C[(rnd() * PAL_C.length) | 0] : 0xffffff; roof = 'pitch'; }
        const ang = Math.round(Math.atan2(z, x) / (Math.PI / 8)) * (Math.PI / 8) + (rnd() - .5) * .3 + (rnd() < .5 ? Math.PI / 2 : 0);
        list.push({ x, z, w, d, h, ang, col, kind, roof });
        addCollider(x, z, Math.max(w, d) * .5, h + (roof === 'pitch' ? d * .3 : 3));
      }
    }
    const geo = BOX.clone(); const kinds = new Float32Array(list.length);
    const im = new THREE.InstancedMesh(geo, facadeMaterial(true), list.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c3 = new THREE.Color(), Y = new V3(0, 1, 0);
    list.forEach((b, i) => { m4.compose(new V3(b.x, 0, b.z), q.setFromAxisAngle(Y, b.ang), new V3(b.w, b.h, b.d)); im.setMatrixAt(i, m4); im.setColorAt(i, c3.setHex(b.col)); kinds[i] = b.kind; });
    geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(kinds, 1));
    im.castShadow = true; im.receiveShadow = true; scene.add(im);
    // надстройки на плоских крышах (машинные отделения, выходы)
    const flat = list.filter(b => b.roof === 'flat' && b.h > 14), extra = [];
    for (const b of flat) { const nS = b.w > 70 ? 3 : b.w > 40 ? 2 : 1; for (let s = 0; s < nS; s++) { const off = (s - (nS - 1) / 2) * b.w / nS; extra.push({ x: b.x + Math.cos(b.ang) * off, z: b.z - Math.sin(b.ang) * off, y: b.h, w: 6 + rnd() * 4, d: Math.min(b.d * .6, 7), hh: 2.6 + rnd() * 1.4, ang: b.ang }); } }
    const ri = new THREE.InstancedMesh(BOX, new THREE.MeshStandardMaterial({ color: 0x8e8c86, roughness: .9 }), extra.length);
    extra.forEach((e, i) => { m4.compose(new V3(e.x, e.y, e.z), q.setFromAxisAngle(Y, e.ang), new V3(e.w, e.hh, e.d)); ri.setMatrixAt(i, m4); });
    ri.castShadow = true; ri.receiveShadow = true; scene.add(ri);
    // скатные металлические крыши (зелёные, красные, серые)
    const prism = new THREE.BufferGeometry();
    { const P = [-.5, 0, -.5, .5, 0, -.5, 0, 1, -.5, -.5, 0, .5, .5, 0, .5, 0, 1, .5]; const I = [0, 2, 1, 3, 4, 5, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 4, 0, 1, 4, 0, 4, 3];
      const pos = []; for (const i of I) pos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); prism.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); prism.computeVertexNormals(); }
    const pitched = list.filter(b => b.roof === 'pitch'), RC = [0x3d6b4a, 0x8a3b30, 0x6f7377, 0x4b5f6e, 0x5c6b3a];
    const pr = new THREE.InstancedMesh(prism, new THREE.MeshStandardMaterial({ roughness: .55, metalness: .35 }), pitched.length);
    pitched.forEach((b, i) => { m4.compose(new V3(b.x, b.h, b.z), q.setFromAxisAngle(Y, b.ang + Math.PI / 2), new V3(b.d * 1.04, b.d * .32, b.w * 1.02)); pr.setMatrixAt(i, m4); pr.setColorAt(i, c3.setHex(RC[(rnd() * RC.length) | 0])); });
    pr.castShadow = true; pr.receiveShadow = true; scene.add(pr);
  }
  setLoad(.45); await tick();

  // лес
  {
    const cone = new THREE.ConeGeometry(3.6, 11, 7).translate(0, 8.5, 0), trunk = new THREE.CylinderGeometry(.45, .55, 3.2, 5).translate(0, 1.6, 0);
    const paint = (g, hex) => { const n = g.attributes.position.count, a = new Float32Array(n * 3), cc = new THREE.Color(hex); for (let i = 0; i < n; i++) a.set([cc.r, cc.g, cc.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
    const tg = mergeGeometries([paint(cone.toNonIndexed(), 0x2d5a2a), paint(trunk.toNonIndexed(), 0x5a3f2a)]);
    const N = 16000, im = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, flatShading: true }), N);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c3 = new THREE.Color(); let k = 0, tries = 0;
    while (k < N && tries < 400000) {
      tries++;
      const far = rnd() < .55, x = (rnd() - .5) * (far ? 52000 : 21000), z = (rnd() - .5) * (far ? 52000 : 21000), r = Math.hypot(x, z);
      const yard = r < 10400 && vnoise(x / 260, z / 260) > .62 && rnd() < .55 && !RINGS.some(q => Math.abs(r - q.r) < 60) && !LANDMARK_CLEAR.some(q => (x - q.x) ** 2 + (z - q.z) ** 2 < q.r * q.r);
      const ok = (fbm(x / 2600 + 3, z / 2600) > .56 && r > 10800 && r < 26000) || inPark(x, z) || yard;
      if (!ok || riverDist(x, z) < 160 || nearAirfield(x, z, 300)) continue;
      const s = .7 + rnd() * .9;
      m4.compose(new V3(x, 0, z), q.setFromAxisAngle(new V3(0, 1, 0), rnd() * 6), new V3(s, s * (.8 + rnd() * .5), s));
      im.setMatrixAt(k, m4); im.setColorAt(k, c3.setHSL(.27 + rnd() * .06, .35 + rnd() * .2, .55 + rnd() * .3)); k++;
    }
    im.count = k; scene.add(im);
  }
  setLoad(.55); await tick();

  buildKremlin(); setLoad(.62); await tick();
  for (const [x, z, h, s, ry] of STALIN) stalinTower(x, z, h, s, ry);
  buildCity(); buildOstankino(); setLoad(.72); await tick();
  buildAirfield(); setLoad(.82); await tick();
  flushBatches();
  ROADS.length = 0; for (const q of RINGS) ROADS.push({ kind: 'ring', r: q.r, w: q.w }); for (let i = 0; i < 11; i++) ROADS.push({ kind: 'rad', a: i / 11 * Math.PI * 2 + .2, r0: 2100, len: 24000 });
}

function buildKremlin() {
  const K = [[-340, -50], [-130, -290], [190, -260], [340, -60], [270, 180], [-30, 270], [-290, 160]];
  const fac = facadeMaterial(false, 0xf0d39a, 2);
  for (let i = 0; i < K.length; i++) {
    const [ax, az] = K[i], [bx, bz] = K[(i + 1) % K.length], L = Math.hypot(bx - ax, bz - az), ang = Math.atan2(-(bz - az), bx - ax);
    put(BOX, brick, (ax + bx) / 2, 0, (az + bz) / 2, ang, L, 17, 6);
    for (let t = .08; t < .95; t += .055) put(BOX, brick, ax + (bx - ax) * t, 17, az + (bz - az) * t, ang, 2.2, 2.6, 6.4); // зубцы
    const towers = [[ax, az, 42], [(ax + bx) / 2, (az + bz) / 2, i === 3 ? 0 : 34]];
    for (const [tx, tz, th] of towers) {
      if (!th) continue;
      put(BOX, brick, tx, 0, tz, ang, 14, th, 14); put(BOX, brick, tx, th, tz, ang, 10, 8, 10);
      put(CONE(4), greenRoof, tx, th + 8, tz, ang + Math.PI / 4, 8, 18, 8); put(new THREE.OctahedronGeometry(1), ruby, tx, th + 28, tz, 0, 2, 2.6, .8);
      addCollider(tx, tz, 9, th + 30);
    }
    addCollider((ax + bx) / 2, (az + bz) / 2, L / 2, 18);
  }
  // Спасская башня на стороне Красной площади
  { const [ax, az] = K[3], [bx, bz] = K[4], tx = (ax + bx) / 2, tz = (az + bz) / 2;
    put(BOX, brick, tx, 0, tz, 0, 18, 36, 18); put(BOX, whiteStone, tx, 36, tz, 0, 14, 10, 14); put(BOX, brick, tx, 46, tz, 0, 11, 12, 11);
    put(CONE(8), greenRoof, tx, 58, tz, 0, 7, 16, 7); put(new THREE.OctahedronGeometry(1), ruby, tx, 77, tz, 0, 2.6, 3.4, 1); addCollider(tx, tz, 11, 79);
    put(CYL(2.6, 2.6, 24), whiteStone, tx + 9.1, 24, tz, Math.PI / 2, 1, .5, 1, 0, Math.PI / 2); }
  // дворцы и соборы внутри
  put(BOX, fac, -80, 0, 110, -.35, 125, 26, 52); put(BOX, greenRoof, -80, 26, 110, -.35, 120, 4, 48); addCollider(-80, 110, 70, 32);
  put(BOX, fac, 120, 0, -120, .6, 110, 22, 40); put(CYL(14, 14, 20), greenRoof, 150, 22, -110, 0, 1, 9, 1); put(SPH, greenRoof, 150, 31, -110, 0, 14, 8, 14); addCollider(120, -120, 60, 36);
  const cath = (x, z, s = 1) => {
    put(BOX, whiteStone, x, 0, z, .2, 26 * s, 24 * s, 30 * s); addCollider(x, z, 18 * s, 50 * s);
    for (const [dx, dz, big] of [[0, 0, 1], [-8, -9, 0], [8, -9, 0], [-8, 9, 0], [8, 9, 0]]) {
      const r = (big ? 6 : 4) * s; put(CYL(r * .8, r * .8, 12), whiteStone, x + dx * s, 24 * s, z + dz * s, 0, 1, (big ? 10 : 7) * s, 1);
      put(SPH, gold, x + dx * s, 24 * s + (big ? 10 : 7) * s + r * .6, z + dz * s, 0, r, r * 1.35, r);
      put(CONE(8), gold, x + dx * s, 24 * s + (big ? 10 : 7) * s + r * 1.8, z + dz * s, 0, r * .25, r * 1.2, r * .25);
    }
  };
  cath(-10, -30); cath(40, 30, .9); cath(-60, -10, .8);
  put(CYL(9, 11, 8), whiteStone, 60, 0, -40, 0, 1, 62, 1); put(CYL(7, 9, 8), whiteStone, 60, 62, -40, 0, 1, 18, 1); put(SPH, gold, 60, 86, -40, 0, 7, 9, 7); put(CONE(8), gold, 60, 93, -40, 0, 1.4, 8, 1.4); addCollider(60, -40, 12, 100);
  // Красная площадь, ГУМ, Исторический музей, Мавзолей, Покровский собор
  const [ax, az] = K[3], [bx, bz] = K[4], sx = (ax + bx) / 2 + 170, sz = (az + bz) / 2 - 20, sqAng = Math.atan2(-(bz - az), bx - ax);
  const sq = new THREE.Mesh(new THREE.PlaneGeometry(470, 160).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8b6b5c, roughness: .9, polygonOffset: true, polygonOffsetFactor: -2 }));
  sq.position.set(sx - 60, .4, sz); sq.rotation.y = sqAng + Math.PI / 2; sq.receiveShadow = true; scene.add(sq);
  put(BOX, facadeMaterial(false, 0xf3e6cf, 2), sx + 50, 0, sz - 10, sqAng + Math.PI / 2, 250, 22, 90); addCollider(sx + 50, sz - 10, 125, 26);
  put(BOX, brick, sx - 110, 0, sz - 250, sqAng, 60, 30, 26); put(CONE(4), greenRoof, sx - 110, 30, sz - 250, sqAng, 8, 18, 8); addCollider(sx - 110, sz - 250, 35, 50);
  put(BOX, new THREE.MeshStandardMaterial({ color: 0x5a1e1e, roughness: .6 }), sx - 75, 0, sz + 10, sqAng, 24, 6, 24); put(BOX, new THREE.MeshStandardMaterial({ color: 0x5a1e1e, roughness: .6 }), sx - 75, 6, sz + 10, sqAng, 14, 5, 14);
  { // Покровский собор
    const bx0 = sx - 20, bz0 = sz + 175, cols = [0xd94a3a, 0x3a9a5a, 0x2f6fd0, 0xf0c040, 0xe07a2a, 0x2a8a8a, 0xc23a6a, 0x7ab040];
    put(BOX, brick, bx0, 0, bz0, 0, 50, 14, 50); addCollider(bx0, bz0, 30, 60);
    put(CYL(8, 9, 8), brick, bx0, 14, bz0, 0, 1, 26, 1); put(CONE(8), new THREE.MeshStandardMaterial({ color: 0xe9d9b0, roughness: .6 }), bx0, 40, bz0, 0, 8, 16, 8); put(SPH, gold, bx0, 57, bz0, 0, 2.4, 3, 2.4);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2, r = i % 2 ? 15 : 19, x = bx0 + Math.cos(a) * r, z = bz0 + Math.sin(a) * r, hh = i % 2 ? 22 : 28, dm = new THREE.MeshStandardMaterial({ color: cols[i], roughness: .45, metalness: .2 });
      put(CYL(4.2, 4.6, 10), brick, x, 14, z, 0, 1, hh - 14, 1); put(SPH, dm, x, hh + 3, z, 0, 5.2, 6.8, 5.2); put(CONE(10), dm, x, hh + 8, z, 0, 1.8, 6, 1.8); put(SPH, gold, x, hh + 14.5, z, 0, .9, .9, .9);
    }
  }
}

function stalinTower(x, z, h, s, ry) {
  const fac = facadeMaterial(false, 0xe8d6b4, 2);
  const tiers = [[60, .36], [42, .22], [30, .14], [20, .08]];
  let y = 0;
  for (const [w, f] of tiers) { put(BOX, fac, x, y, z, ry, w * s, h * f, w * s); y += h * f; put(BOX, whiteStone, x, y - 1, z, ry, (w + 3) * s, 2, (w + 3) * s); }
  put(CYL(5 * s, 9 * s, 8), fac, x, y, z, ry, 1, h * .05, 1); y += h * .05;
  put(CONE(8), gold, x, y, z, ry, 3.2 * s, h * .15, 3.2 * s); put(new THREE.OctahedronGeometry(1), gold, x, y + h * .15 + 3 * s, z, ry, 3 * s, 4 * s, 1.2 * s);
  addCollider(x, z, 34 * s, h * .45); addCollider(x, z, 15 * s, h);
  for (const side of [-1, 1]) {
    const dx = Math.cos(ry) * side * 62 * s, dz = -Math.sin(ry) * side * 62 * s;
    put(BOX, fac, x + dx, 0, z + dz, ry, 64 * s, h * .26, 40 * s); put(BOX, fac, x + dx * 1.15, h * .26, z + dz * 1.15, ry, 22 * s, h * .1, 22 * s);
    put(CONE(4), greenRoof, x + dx * 1.15, h * .36, z + dz * 1.15, ry + Math.PI / 4, 12 * s, 14 * s, 12 * s);
    addCollider(x + dx, z + dz, 36 * s, h * .4);
  }
}

function buildCity() {
  const cx = -4450, cz = -1250;
  const T = [ // dx, dz, w, d, h, вид
    [0, 0, 42, 42, 374, 'tri'], [-70, 40, 36, 36, 300, 'tri'], [80, -30, 40, 40, 338, 'merc'], [150, 60, 44, 44, 354, 'box'], [200, -10, 40, 40, 302, 'box'],
    [-130, -60, 38, 38, 255, 'twist'], [-20, -120, 46, 46, 239, 'box'], [60, 120, 38, 50, 268, 'box'], [-150, 90, 36, 36, 210, 'box'], [120, -130, 36, 36, 245, 'box'],
    [250, 100, 34, 34, 190, 'box'], [-220, -10, 30, 30, 160, 'box']
  ];
  for (const [dx, dz, w, d, h, kind] of T) {
    const x = cx + dx, z = cz + dz;
    if (kind === 'tri') { put(CYL(w * .55, w * .7, 3), glassMat, x, 0, z, .4, 1, h * .93, 1); put(CONE(6), whiteStone, x, h * .93, z, 0, 2.5, h * .07, 2.5); }
    else if (kind === 'merc') { put(CYL(w * .3, w * .75, 4), goldGlass, x, 0, z, Math.PI / 4, 1, h, 1); }
    else if (kind === 'twist') { const n = 26; for (let i = 0; i < n; i++) put(BOX, glassMat, x, h / n * i, z, i * .045, w, h / n * .96, d * .8); }
    else { put(BOX, glassMat, x, 0, z, .1, w, h, d); put(BOX, concrete, x, h, z, .1, w * .7, 6, d * .7); }
    addCollider(x, z, Math.max(w, d) * .62, h + 4);
  }
  // подиум-торговый центр
  put(BOX, glassMat, cx + 40, 0, cz + 10, .1, 260, 24, 140);
}

function buildOstankino() {
  const x = 1200, z = -9200;
  put(CYL(14, 32, 10), concrete, x, 0, z, 0, 1, 63, 1);
  put(CYL(5, 13, 16), concrete, x, 63, z, 0, 1, 270, 1);
  put(CYL(18, 18, 24), new THREE.MeshStandardMaterial({ color: 0x8a3a2a, roughness: .5, metalness: .3 }), x, 328, z, 0, 1, 16, 1);
  put(CYL(15, 15, 24), glassMat, x, 344, z, 0, 1, 10, 1);
  put(CYL(4.2, 5, 16), concrete, x, 333, z, 0, 1, 52, 1);
  const red = new THREE.MeshStandardMaterial({ color: 0xd63a2a, roughness: .6 });
  for (let i = 0; i < 10; i++) put(CYL(2.2 - i * .12, 2.4 - i * .12, 8), i % 2 ? whiteStone : red, x, 385 + i * 15.5, z, 0, 1, 15.5, 1);
  addCollider(x, z, 34, 70); addCollider(x, z, 20, 390); addCollider(x, z, 7, 540);
}

let runwayLights = null;
function buildAirfield() {
  const rwyTex = canvasTex(128, 4096, (x, w, h) => {
    x.fillStyle = '#3a3c3f'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 6000; i++) { const v = 45 + Math.random() * 30 | 0; x.fillStyle = `rgb(${v},${v},${v + 2})`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    x.fillStyle = '#e8e8e2';
    const px = h / RWY_LEN;
    for (let y = 60 * px; y < h - 60 * px; y += 52 * px) x.fillRect(w / 2 - 1.5, y, 3, 30 * px);   // осевая
    for (const end of [0, 1]) {
      const y0 = end ? h - 8 * px - 46 * px : 8 * px;
      for (let k = 0; k < 8; k++) { const xx = 6 + k * 7.2 + (k >= 4 ? 22 : 0); x.fillRect(xx, y0, 4.5, 46 * px); } // «зебра»
      const yA = end ? h - 380 * px - 60 * px : 380 * px; x.fillRect(22, yA, 12, 60 * px); x.fillRect(w - 34, yA, 12, 60 * px); // зона приземления
    }
    x.fillRect(2, 0, 2, h); x.fillRect(w - 4, 0, 2, h);
  });
  rwyTex.anisotropy = 8;
  const rwyMat = new THREE.MeshStandardMaterial({ map: rwyTex, roughness: .9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const rwy = new THREE.Mesh(new THREE.PlaneGeometry(RWY_W, RWY_LEN).rotateX(-Math.PI / 2), rwyMat);
  rwy.position.set(AIR.x, .45, AIR.z); rwy.rotation.y = RWY_YAW; rwy.receiveShadow = true; scene.add(rwy);
  const pl = (along, side, w, l, mat, y = .42) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), mat); const p = rw(along, side, y); m.position.copy(p); m.rotation.y = RWY_YAW; m.receiveShadow = true; scene.add(m); };
  const taxi = new THREE.MeshStandardMaterial({ color: 0x45474a, roughness: .95, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  pl(0, 190, 23, RWY_LEN - 200, taxi); for (const a of [-1150, -400, 400, 1150]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(190, 23).rotateX(-Math.PI / 2), taxi); m.position.copy(rw(a, 95, .43)); m.rotation.y = RWY_YAW; scene.add(m); }
  pl(-200, 420, 420, 260, new THREE.MeshStandardMaterial({ color: 0x8c8c88, roughness: .9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  const at = (along, side) => rw(along, side);
  { const p = at(-200, 600); put(BOX, glassMat, p.x, 0, p.z, RWY_YAW, 300, 22, 60); put(BOX, concrete, p.x, 22, p.z, RWY_YAW, 310, 3, 66); addCollider(p.x, p.z, 160, 26); }
  { const p = at(350, 560); put(CYL(5, 7, 12), concrete, p.x, 0, p.z, 0, 1, 42, 1); put(CYL(9, 7, 12), glassMat, p.x, 42, p.z, 0, 1, 7, 1); put(CYL(10, 10, 12), concrete, p.x, 49, p.z, 0, 1, 1.5, 1); addCollider(p.x, p.z, 10, 52); }
  for (const a of [-900, -760, -620]) { const p = at(a, 520); put(BOX, concrete, p.x, 0, p.z, RWY_YAW, 60, 10, 70); put(new THREE.CylinderGeometry(30, 30, 70, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9aa3a8, metalness: .6, roughness: .4 }), p.x, 10, p.z, RWY_YAW, 1, .35, 1); addCollider(p.x, p.z, 45, 22); }
  // огни полосы и подхода
  const pts = [];
  for (let a = -RWY_LEN / 2; a <= RWY_LEN / 2; a += 60) for (const s of [-1, 1]) pts.push([rw(a, s * (RWY_W / 2 + 1.5), .8), 0xfff2cc]);
  for (let s = -20; s <= 20; s += 4) { pts.push([rw(-RWY_LEN / 2 - 2, s, .8), 0x40ff70]); pts.push([rw(RWY_LEN / 2 + 2, s, .8), 0xff3030]); }
  for (let d = 60; d <= 600; d += 60) for (let s = -6; s <= 6; s += 3) pts.push([rw(-RWY_LEN / 2 - d, s, 1.5), 0xffffff]);
  const im = new THREE.InstancedMesh(new THREE.SphereGeometry(.7, 6, 4), new THREE.MeshBasicMaterial({ toneMapped: false }), pts.length), m4 = new THREE.Matrix4(), c3 = new THREE.Color();
  pts.forEach(([p, c], i) => { im.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)); im.setColorAt(i, c3.setHex(c).multiplyScalar(3)); });
  scene.add(im); runwayLights = im;
}


export { THREE, V3, clamp, D2R, store, tick, setLoad, rnd, hash, vnoise, fbm, renderer, scene, camera, canvasTex, sunDir, sky, sun, hemi,
  riverDist, RIVER_W, PARKS, inPark, RINGS, LANDMARK_CLEAR, STALIN, AIR, RWY_DIR, RWY_PERP, RWY_LEN, RWY_W, RWY_YAW, rw, onRunway, nearAirfield,
  addCollider, hitBuilding, buildWorld, glassMat, concrete, put, flushBatches, BOX, CYL, CONE, SPH };
export const getRunwayLights = () => runwayLights;
