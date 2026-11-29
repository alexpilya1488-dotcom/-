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
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .52;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, 1, .05, 70000);
scene.add(camera);

function canvasTex(w, h, fn, srgb = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

// ---------- небо, солнце, дымка ----------
const sunDir = new V3().setFromSphericalCoords(1, (90 - 36) * D2R, 205 * D2R);
const sky = new Sky(); sky.scale.setScalar(60000); scene.add(sky);
{
  const u = sky.material.uniforms;
  u.turbidity.value = 2; u.rayleigh.value = 1.15; u.mieCoefficient.value = .003; u.mieDirectionalG.value = .86;
  u.sunPosition.value.copy(sunDir);
  if (u.cloudCoverage) { u.cloudCoverage.value = .26; u.cloudDensity.value = .45; u.cloudElevation.value = .55; }
}
// небо темнее и насыщеннее: свой множитель поверх модели атмосферы
sky.material.uniforms.uSkyK = { value: .52 };
sky.material.fragmentShader = 'uniform float uSkyK;\n' + sky.material.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );', 'float lumS = dot( texColor, vec3( .2126, .7152, .0722 ) ); texColor = mix( vec3( lumS ), texColor, 1.02 ) * uSkyK; gl_FragColor = vec4( max( texColor, 0.0 ), 1.0 );');
sky.material.needsUpdate = true;
scene.fog = new THREE.FogExp2(0x8a9198, .000034);
const hemi = new THREE.HemisphereLight(0xc6cfd8, 0x57524a, 1.15); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe2c2, 3.1);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -450, right: 450, top: 450, bottom: -450, near: 10, far: 7000 });
sun.shadow.bias = -.0003; sun.shadow.normalBias = 1.5; sun.shadow.radius = 2.5;
scene.add(sun, sun.target);
export const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(128, 128, (x, w) => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,250,235,1)'); g.addColorStop(.12, 'rgba(255,238,200,.85)'); g.addColorStop(.35, 'rgba(255,214,150,.22)'); g.addColorStop(1, 'rgba(255,200,140,0)'); x.fillStyle = g; x.fillRect(0, 0, w, w); }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
sunGlow.scale.setScalar(5200); sunGlow.renderOrder = -1; scene.add(sunGlow);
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
// box — точный прямоугольник дома {ang, hw, hd}; без него — круг (башни, памятники)
function addCollider(x, z, rad, h, box = null) {
  const x0 = Math.floor((x - rad) / CG), x1 = Math.floor((x + rad) / CG), z0 = Math.floor((z - rad) / CG), z1 = Math.floor((z + rad) / CG);
  const c = { x, z, rad, h }; if (box) Object.assign(c, { ca: Math.cos(box.ang), sa: Math.sin(box.ang), hw: box.hw, hd: box.hd, pitch: box.pitch || 0, h0: box.h0 || h });
  for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const k = i + ',' + j; (colGrid.get(k) || colGrid.set(k, []).get(k)).push(c); }
  return c;
}
function hitBuilding(p, skip = null) {
  const a = colGrid.get(Math.floor(p.x / CG) + ',' + Math.floor(p.z / CG)); if (!a) return null;
  for (const b of a) {
    if (b === skip || p.y >= b.h) continue;
    const dx = p.x - b.x, dz = p.z - b.z;
    if (b.hw === undefined) { if (dx * dx + dz * dz < b.rad * b.rad) return b; continue; }
    const lx = dx * b.ca - dz * b.sa, lz = dx * b.sa + dz * b.ca;
    if (Math.abs(lx) > b.hw || Math.abs(lz) > b.hd) continue;
    if (b.pitch && p.y > b.h0 && p.y - b.h0 > b.pitch * (1 - Math.abs(lz) / b.hd)) continue;   // над скатом крыши
    return b;
  }
  return null;
}
export const BUILDINGS = [];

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
export const nightU = { value: 0 };   // 0 — день, 1 — ночь: в окнах загорается свет
function facadeMaterial(instanced, color = 0xffffff, kind = 2) {
  const m = new THREE.MeshStandardMaterial({ map: facadeTex, color, roughness: .85, metalness: .02 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uNight = nightU;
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
    sh.fragmentShader = 'uniform float uNight; varying vec2 vF; varying float vRoof; varying float vKind;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
      vec2 fuvF = vec2((fract(vF.x) + vKind) / 3.0, fract(vF.y));
      vec4 sampledDiffuseColor = textureGrad(map, fuvF, dFdx(vF) * vec2(1.0 / 3.0, 1.0), dFdy(vF) * vec2(1.0 / 3.0, 1.0));
      if (vRoof > .5) sampledDiffuseColor = vec4(.34, .34, .35, 1.0);
      if (vRoof < .5 && vF.y < .26) sampledDiffuseColor.rgb *= .78;
      diffuseColor *= sampledDiffuseColor;
      if (uNight > 0.0 && vRoof < .5) {   // ночью часть окон светится тёплым или холодным светом
        vec2 cell = floor(vF * 4.0) + vKind * 17.0; float hw = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        float win = step(.03, sampledDiffuseColor.b - sampledDiffuseColor.r);
        vec3 lit = hw < .22 ? vec3(1.0, .72, .38) : hw < .3 ? vec3(.75, .85, 1.0) : vec3(0.0);
        totalEmissiveRadiance += win * lit * 1.6 * uNight;
      }`);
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
    if ((fbm(x / 2600 + 3, z / 2600) > .56 && r > 9800) || inPark(x, z)) c.lerp(forest, .85);
    const cityK = clamp((9600 - r) / 1400, 0, 1) * (inPark(x, z) ? .2 : 1);
    const urban = cityC.clone().lerp(new THREE.Color(0x3f5a34), clamp(n3 * 1.3 - .25, 0, .75));
    c.lerp(urban, cityK * (.85 + n2 * .15));
    if (nearAirfield(x, z, 200)) c.setRGB(.36, .5, .25);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  gg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const detail = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#d9d9d9'; x.fillRect(0, 0, w, h); for (let i = 0; i < 9000; i++) { const v = 170 + Math.random() * 85 | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); } });
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping; detail.repeat.set(G / 180, G / 180);
  const noiseTex = (seed, fn) => canvasTex(512, 512, fn, true);
  const grassT = noiseTex(1, (x, w, h) => { x.fillStyle = '#d8d8d0'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) { const v = 150 + Math.random() * 105 | 0, g = Math.min(255, v + 10 + Math.random() * 20 | 0); x.strokeStyle = `rgba(${v - 20},${g},${v - 40},.55)`; x.lineWidth = 1; const px = Math.random() * w, py = Math.random() * h, a = -Math.PI / 2 + (Math.random() - .5) * .9, L = 2 + Math.random() * 6; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * L, py + Math.sin(a) * L); x.stroke(); }
    for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(${120 + Math.random() * 60 | 0},${110 + Math.random() * 40 | 0},70,.25)`; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 4 + Math.random() * 14, 0, 7); x.fill(); } });
  const dirtT = noiseTex(2, (x, w, h) => { x.fillStyle = '#c4ad8c'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 20000; i++) { const v = 120 + Math.random() * 110 | 0; x.fillStyle = `rgba(${v},${v * .86 | 0},${v * .66 | 0},.5)`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(90,80,70,${Math.random() * .4})`; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 0, 7); x.fill(); } });
  const paveT = noiseTex(3, (x, w, h) => { x.fillStyle = '#c9c8c4'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 24000; i++) { const v = 150 + Math.random() * 90 | 0; x.fillStyle = `rgba(${v},${v},${v - 4},.45)`; x.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
    x.strokeStyle = 'rgba(60,60,60,.35)'; x.lineWidth = 1.2; for (let i = 0; i < 40; i++) { let px = Math.random() * w, py = Math.random() * h; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += (Math.random() - .5) * 40; py += (Math.random() - .5) * 40; x.lineTo(px, py); } x.stroke(); }
    for (let i = 0; i < 30; i++) { x.fillStyle = `rgba(40,40,40,${.1 + Math.random() * .15})`; x.beginPath(); x.ellipse(Math.random() * w, Math.random() * h, 8 + Math.random() * 30, 5 + Math.random() * 16, Math.random() * 3, 0, 7); x.fill(); } });
  const macroT = canvasTex(256, 256, (x, w, h) => { const im = x.createImageData(w, h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = (j * w + i) * 4; im.data[k] = fbm(i / 22, j / 22) * 255; im.data[k + 1] = vnoise(i / 9 + 5, j / 9) * 255; im.data[k + 2] = vnoise(i / 4 + 11, j / 4) * 255; im.data[k + 3] = 255; } x.putImageData(im, 0, 0); }, false);
  for (const t of [grassT, dirtT, paveT, macroT]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  const groundMat = new THREE.MeshStandardMaterial({ map: detail, vertexColors: true, roughness: 1 });
  groundMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { tGrass: { value: grassT }, tDirt: { value: dirtT }, tPave: { value: paveT }, tMacro: { value: macroT } });
    sh.vertexShader = 'varying vec3 vGW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vGW = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = 'uniform sampler2D tGrass, tDirt, tPave, tMacro; varying vec3 vGW;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
      vec2 gp = vGW.xz; float gr = length(gp);
      vec3 mc = texture2D(tMacro, gp / 520.0).rgb, mc2 = texture2D(tMacro, gp / 83.0 + .31).rgb;
      vec3 grass = texture2D(tGrass, gp / 6.0).rgb * mix(.85, 1.15, texture2D(tGrass, gp / 37.0 + .5).g);
      vec3 dirt = texture2D(tDirt, gp / 8.0).rgb, pave = texture2D(tPave, gp / 5.0).rgb;
      float city = clamp((9600.0 - gr) / 1400.0, 0.0, 1.0);
      float dirtK = smoothstep(.58, .78, mc2.g) * (1.0 - city * .5) + smoothstep(.7, .9, mc.r) * .5;
      vec3 nat = mix(grass, dirt * vec3(1.25, 1.1, 1.0), clamp(dirtK, 0.0, 1.0));
      float paveK = city * smoothstep(.42, .6, mc2.r);
      vec3 det = mix(nat, pave * 1.05, paveK);
      float far = smoothstep(500.0, 2600.0, distance(vGW, cameraPosition));
      diffuseColor.rgb *= mix(det * 1.05, vec3(.95), far);
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .59, .11))), diffuseColor.rgb, .68);   // приглушённые, «плёночные» цвета земли`);
  };
  const ground = new THREE.Mesh(gg, groundMat);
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
      const r0 = Math.hypot(gx, gz); if (r0 > 9400) continue;   // компактный город
      const n = r0 < 3200 ? 2 : (rnd() < .5 ? 2 : 1);
      for (let k = 0; k < n; k++) {
        const x = gx + (rnd() - .5) * 170, z = gz + (rnd() - .5) * 170, r = Math.hypot(x, z);
        const dens = r < 8200 ? .93 : .45 * (1 - (r - 8200) / 1200); if (rnd() > dens) continue;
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
        const cbox = addCollider(x, z, Math.hypot(w, d) * .5, h + (roof === 'pitch' ? d * .32 : .4), { ang, hw: w / 2, hd: d / 2, pitch: roof === 'pitch' ? d * .32 : 0, h0: h });
        BUILDINGS.push({ x, z, w, d, h, ang, roof, col: cbox });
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

  // деревья: ели, сосны, берёзы, липы и клёны с объёмной листвой
  buildTrees();
  setLoad(.55); await tick();

  buildKremlin(); setLoad(.62); await tick();
  for (const [x, z, h, s, ry] of STALIN) stalinTower(x, z, h, s, ry);
  buildCity(); buildOstankino(); setLoad(.72); await tick();
  buildAirfield(); setLoad(.82); await tick();
  flushBatches();
  ROADS.length = 0; for (const q of RINGS) ROADS.push({ kind: 'ring', r: q.r, w: q.w }); for (let i = 0; i < 11; i++) ROADS.push({ kind: 'rad', a: i / 11 * Math.PI * 2 + .2, r0: 2100, len: 24000 });
}

// ---------- деревья: атлас листвы и коры, участки по 2 км, тени только рядом ----------
const TREE_CHUNKS = [];
const TREE_CHUNK = 2000, TREE_VIEW = 6500;
function shade(hex, k) { const c = new THREE.Color(hex); c.offsetHSL(0, 0, k); return '#' + c.getHexString(); }
function blob(detail, rough, seedOff) {
  const g = new THREE.IcosahedronGeometry(1, detail), a = g.attributes.position, seen = new Map();
  for (let i = 0; i < a.count; i++) { const key = `${a.getX(i).toFixed(3)},${a.getY(i).toFixed(3)},${a.getZ(i).toFixed(3)}`; if (!seen.has(key)) seen.set(key, 1 - rough + vnoise(a.getX(i) * 2.3 + seedOff, a.getZ(i) * 2.3 + a.getY(i)) * rough * 2); const s = seen.get(key); a.setXYZ(i, a.getX(i) * s, a.getY(i) * s, a.getZ(i) * s); }
  g.computeVertexNormals(); return g.toNonIndexed();
}
// атлас 512×256: слева листва с прозрачностью, справа сверху кора, справа снизу берёста, угол — сплошная хвоя
const treeAtlas = canvasTex(512, 256, (x) => {
  x.clearRect(0, 0, 512, 256);
  for (let i = 0; i < 1300; i++) { const px = Math.random() * 256, py = Math.random() * 256, s = 4 + Math.random() * 8, k = Math.random();
    x.fillStyle = k < .15 ? '#e8f0c8' : k < .6 ? '#c8d8a8' : '#9cb080'; x.save(); x.translate(px, py); x.rotate(Math.random() * 3.14); x.beginPath(); x.ellipse(0, 0, s, s * .5, 0, 0, 7); x.fill(); x.restore(); }
  x.fillStyle = '#6a5040'; x.fillRect(256, 0, 128, 128); for (let i = 0; i < 300; i++) { x.fillStyle = Math.random() < .5 ? '#4a382c' : '#7a604c'; x.fillRect(256 + Math.random() * 128, Math.random() * 128, 2, 6 + Math.random() * 12); }
  x.fillStyle = '#ecebe4'; x.fillRect(256, 128, 128, 128); for (let i = 0; i < 60; i++) { x.fillStyle = Math.random() < .7 ? '#26231f' : '#8a857c'; x.fillRect(256 + Math.random() * 128, 128 + Math.random() * 128, 6 + Math.random() * 20, 2 + Math.random() * 3); }
  x.fillStyle = '#ffffff'; x.fillRect(384, 0, 128, 256);
});
function region(g, u0, v0, u1, v1, color) {
  const uv = g.attributes.uv, n = g.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color(color);
  for (let i = 0; i < n; i++) { uv.setXY(i, u0 + (u1 - u0) * (uv.getX(i) % 1), v0 + (v1 - v0) * (uv.getY(i) % 1)); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); return g;
}
const LEAF = [0, 0, .5, 1], BARK = [.5, .5, .75, 1], BIRCH = [.5, 0, .75, .5], SOLID = [.76, .02, .98, .98];
function treeGeos() {
  const ni = g => g.toNonIndexed();
  const spruce = mergeGeometries([
    region(ni(new THREE.CylinderGeometry(.25, .4, 3, 6).translate(0, 1.5, 0)), ...BARK, 0xffffff),
    ...[[3.4, 6, 5], [2.7, 5.2, 8.6], [1.8, 4.6, 11.8], [.9, 3, 14.6]].map(([r, h, y]) => region(ni(new THREE.ConeGeometry(r, h, 8).translate(0, y, 0)), ...SOLID, 0x2a4a2e))]);
  const pine = mergeGeometries([
    region(ni(new THREE.CylinderGeometry(.22, .35, 14, 7).translate(0, 7, 0)), ...BARK, 0xc8784a),
    region(blob(0, .1, 3).scale(2, 1.2, 2).translate(0, 14.2, 0), ...SOLID, 0x2c4422),
    region(blob(1, .3, 21).scale(2.8, 1.8, 2.8).translate(0, 14.5, 0), ...LEAF, 0x4a6a34)]);
  const birch = mergeGeometries([
    region(ni(new THREE.CylinderGeometry(.14, .22, 9, 7).translate(0, 4.5, 0)), ...BIRCH, 0xffffff),
    region(blob(0, .1, 4).scale(1.5, 2.8, 1.5).translate(0, 9.2, 0), ...SOLID, 0x3e5a2a),
    region(blob(1, .25, 5).scale(2.4, 4.2, 2.4).translate(0, 9.5, 0), ...LEAF, 0x86b048)]);
  const broad = mergeGeometries([
    region(ni(new THREE.CylinderGeometry(.18, .32, 7, 7).translate(0, 3.5, 0)), ...BARK, 0xffffff),
    region(blob(0, .1, 3).scale(3, 3.2, 3).translate(0, 8.2, 0), ...SOLID, 0x2c4420),
    region(blob(1, .22, 1).scale(3.6, 3.8, 3.6).translate(0, 8.6, 0), ...LEAF, 0x5a8438),
    region(blob(1, .25, 7).scale(2.4, 2.6, 2.4).translate(1.8, 7.2, .8), ...LEAF, 0x5a8438)]);
  return { spruce, pine, birch, broad };
}
function buildTrees() {
  treeAtlas.wrapS = treeAtlas.wrapT = THREE.ClampToEdgeWrapping;
  const mat = new THREE.MeshStandardMaterial({ map: treeAtlas, vertexColors: true, alphaTest: .4, side: THREE.DoubleSide, roughness: .9 });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: treeAtlas, alphaTest: .4, side: THREE.DoubleSide });
  const G = treeGeos(), chunks = new Map();
  const okSpot = (x, z, pad) => riverDist(x, z) > RIVER_W / 2 + pad && !nearAirfield(x, z, 300) && !hitBuilding(new V3(x, 2, z));
  const add = (kind, x, z, s) => { const k = Math.floor(x / TREE_CHUNK) + ',' + Math.floor(z / TREE_CHUNK); let c = chunks.get(k); if (!c) chunks.set(k, c = { cx: (Math.floor(x / TREE_CHUNK) + .5) * TREE_CHUNK, cz: (Math.floor(z / TREE_CHUNK) + .5) * TREE_CHUNK, kinds: {} }); (c.kinds[kind] ||= []).push({ x, z, s, a: rnd() * 6 }); };
  // лесопарки: густо
  for (const p of PARKS) { const n = Math.round(Math.PI * p.r * p.r / 1600); for (let i = 0; i < n; i++) { const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * p.r, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; if (!okSpot(x, z, 25)) continue; const t = rnd(); add(t < .35 ? 'broad' : t < .65 ? 'birch' : t < .85 ? 'pine' : 'spruce', x, z, .75 + rnd() * .55); } }
  // леса за МКАД
  for (let tries = 0, n = 0; n < 26000 && tries < 500000; tries++) {
    const x = (rnd() - .5) * 52000, z = (rnd() - .5) * 52000, r = Math.hypot(x, z);
    if (!(fbm(x / 2600 + 3, z / 2600) > .56 && r > 10800 && r < 26000) || !okSpot(x, z, 140)) continue;
    const t = rnd(); add(t < .42 ? 'spruce' : t < .68 ? 'pine' : t < .9 ? 'birch' : 'broad', x, z, .75 + rnd() * .6); n++;
  }
  // дворы и бульвары
  for (let tries = 0, n = 0; n < 9000 && tries < 250000; tries++) {
    const x = (rnd() - .5) * 21000, z = (rnd() - .5) * 21000, r = Math.hypot(x, z);
    if (r > 10400 || vnoise(x / 260, z / 260) < .58 || RINGS.some(q => Math.abs(r - q.r) < q.w / 2 + 8) || LANDMARK_CLEAR.some(q => (x - q.x) ** 2 + (z - q.z) ** 2 < q.r * q.r) || !okSpot(x, z, 30)) continue;
    const t = rnd(); add(t < .55 ? 'broad' : t < .85 ? 'birch' : 'spruce', x, z, .7 + rnd() * .5); n++;
  }
  for (const q of RINGS.slice(0, 1)) for (let a = 0; a < Math.PI * 2; a += 22 / q.r) for (const off of [-q.w / 2 - 9, q.w / 2 + 9]) { const x = Math.cos(a) * (q.r + off), z = Math.sin(a) * (q.r + off); if (okSpot(x, z, 20)) add('broad', x, z, .78 + rnd() * .2); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c3 = new THREE.Color(), Yax = new V3(0, 1, 0);
  for (const c of chunks.values()) {
    c.meshes = [];
    for (const kind in c.kinds) {
      const list = c.kinds[kind], im = new THREE.InstancedMesh(G[kind], mat, list.length);
      list.forEach((t, i) => { m4.compose(new V3(t.x, 0, t.z), q.setFromAxisAngle(Yax, t.a), new V3(t.s, t.s * (.9 + (i % 7) * .04), t.s)); im.setMatrixAt(i, m4); im.setColorAt(i, c3.setHSL(.25 + ((i * 13) % 10) / 300, .1 + ((i * 7) % 10) / 60, .8 + ((i * 37) % 100) / 600)); });
      im.customDepthMaterial = depth; im.receiveShadow = true; im.castShadow = false; im.computeBoundingSphere(); scene.add(im); c.meshes.push(im);
    }
    TREE_CHUNKS.push(c);
  }
}
let treeAt = new V3(1e9, 0, 0);
export function updateTreeShadows(p) {
  if (p.distanceTo(treeAt) < 60) return; treeAt.copy(p);
  for (const c of TREE_CHUNKS) {
    const dx = Math.max(0, Math.abs(p.x - c.cx) - TREE_CHUNK / 2), dz = Math.max(0, Math.abs(p.z - c.cz) - TREE_CHUNK / 2), d = Math.hypot(dx, dz);
    const vis = d < TREE_VIEW + Math.max(0, p.y * 2), shadow = d < 450 && p.y < 900;
    for (const m of c.meshes) { m.visible = vis; m.castShadow = shadow; }
  }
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
