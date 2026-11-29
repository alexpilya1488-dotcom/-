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
let pixelRatio = Math.min(devicePixelRatio || 1, 1.5);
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
const facadeTex = canvasTex(512, 512, (x, w, h) => {
  x.fillStyle = '#f2efe8'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 4000; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * .05})`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  const bays = 4, floors = 4, bw = w / bays, fh = h / floors;
  for (let f = 0; f < floors; f++) for (let b = 0; b < bays; b++) {
    const wx = b * bw + bw * .2, wy = f * fh + fh * .28, ww = bw * .6, wh = fh * .5;
    const g = x.createLinearGradient(0, wy, 0, wy + wh); g.addColorStop(0, '#5b6f86'); g.addColorStop(1, '#2a3544');
    x.fillStyle = g; x.fillRect(wx, wy, ww, wh);
    x.fillStyle = 'rgba(255,255,255,.18)'; x.fillRect(wx, wy, ww * .45, wh);
    x.fillStyle = '#d8d3c8'; x.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
  }
  x.fillStyle = 'rgba(0,0,0,.06)'; for (let f = 0; f < floors; f++) x.fillRect(0, f * fh + fh * .9, w, fh * .06);
  x.fillStyle = '#7d7f80'; x.fillRect(0, 0, 14, 14); // крыша
});
facadeTex.wrapS = facadeTex.wrapT = THREE.RepeatWrapping;
function facadeMaterial(instanced, color = 0xffffff) {
  const m = new THREE.MeshStandardMaterial({ map: facadeTex, color, roughness: .82, metalness: .02 });
  m.onBeforeCompile = sh => {
    const mat = instanced ? 'modelMatrix * instanceMatrix' : 'modelMatrix';
    sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
    {
      vec4 wpF = ${mat} * vec4(position, 1.0);
      vec3 wnF = normalize(mat3(${mat}) * normal);
      vec2 tF = normalize(vec2(-wnF.z, wnF.x) + 1e-5);
      vMapUv = abs(wnF.y) > .5 ? vec2(.012, .988) : vec2(dot(wpF.xz, tF) / 46.0, wpF.y / 13.6);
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
    const PAL_C = [0xe7cf9a, 0xe9e1cf, 0xd9c0a0, 0xf0ead8, 0xd7b48a, 0xc98f6e, 0xe4d7c0];
    const PAL_M = [0xeeeae2, 0xdcdcd6, 0xe3dccd, 0xcfd2d4, 0xd6cbb6, 0xb9bec2, 0xe9e4d6, 0xc7b8a2];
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
        let w, d, h, col;
        if (r < 3200) { w = 40 + rnd() * 50; d = 22 + rnd() * 30; h = 16 + rnd() * 18 + (rnd() < .08 ? 20 : 0); col = PAL_C[(rnd() * PAL_C.length) | 0]; }
        else if (r < 10600) {
          const t = rnd(); w = 50 + rnd() * 90; d = 13 + rnd() * 6;
          h = t < .45 ? 27 + rnd() * 4 : t < .78 ? 45 + rnd() * 8 : t < .9 ? 66 + rnd() * 22 : 12 + rnd() * 6;
          if (t > .78 && t < .9) { w = 26 + rnd() * 10; d = 22 + rnd() * 8; }
          col = PAL_M[(rnd() * PAL_M.length) | 0];
        } else { w = 10 + rnd() * 8; d = 9 + rnd() * 6; h = 6 + rnd() * 6; col = PAL_M[(rnd() * PAL_M.length) | 0]; }
        const ang = Math.round(Math.atan2(z, x) / (Math.PI / 8)) * (Math.PI / 8) + (rnd() - .5) * .3 + (rnd() < .5 ? Math.PI / 2 : 0);
        list.push({ x, z, w, d, h, ang, col });
        addCollider(x, z, Math.max(w, d) * .5, h);
      }
    }
    const im = new THREE.InstancedMesh(BOX, facadeMaterial(true), list.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c3 = new THREE.Color();
    list.forEach((b, i) => { m4.compose(new V3(b.x, 0, b.z), q.setFromAxisAngle(new V3(0, 1, 0), b.ang), new V3(b.w, b.h, b.d)); im.setMatrixAt(i, m4); im.setColorAt(i, c3.setHex(b.col)); });
    im.castShadow = true; im.receiveShadow = true; scene.add(im);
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
}

function buildKremlin() {
  const K = [[-340, -50], [-130, -290], [190, -260], [340, -60], [270, 180], [-30, 270], [-290, 160]];
  const fac = facadeMaterial(false, 0xf0dca0);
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
  put(BOX, facadeMaterial(false, 0xe9dcc4), sx + 50, 0, sz - 10, sqAng + Math.PI / 2, 250, 22, 90); addCollider(sx + 50, sz - 10, 125, 26);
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
  const fac = facadeMaterial(false, 0xe0cfae);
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

// ---------- самолёт ----------
const plane = new THREE.Group(); scene.add(plane);
const parts = {};
function shapeGeo(pts, depth) { const s = new THREE.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: .03, bevelSize: .03, bevelSegments: 1 }); g.rotateX(Math.PI / 2); g.translate(0, depth / 2, 0); return g; }
function buildPlane() {
  const paint = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, metalness: .25, roughness: .3 });
  const stripe = new THREE.MeshStandardMaterial({ color: 0xc8202a, metalness: .3, roughness: .35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2e35, metalness: .5, roughness: .5 });
  const ext = new THREE.Group(); plane.add(ext); parts.ext = ext;
  const prof = [[0, -4.75], [.32, -4.55], [.6, -4.15], [.72, -3.4], [.8, -1.6], [.78, .2], [.62, 2.6], [.36, 4.9], [.14, 6.3]];
  const fus = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 28).rotateX(Math.PI / 2);
  const f = new THREE.Mesh(fus, paint); f.castShadow = true; ext.add(f);
  const cowl = new THREE.Mesh(new THREE.LatheGeometry([[0, -4.78], [.33, -4.56], [.61, -4.14], [.735, -3.35]].map(([r, y]) => new THREE.Vector2(r, y)), 28).rotateX(Math.PI / 2), stripe); ext.add(cowl);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(.785, .79, .35, 28, 1, true).rotateX(Math.PI / 2), stripe); band.position.z = 1.2; ext.add(band);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), new THREE.MeshStandardMaterial({ color: 0x1c2a38, metalness: .9, roughness: .04, transparent: true, opacity: .5 }));
  canopy.scale.set(.66, .52, 1.5); canopy.position.set(0, .55, -1.35); ext.add(canopy);
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(shapeGeo([[0, -.55], [s * 6.6, -.2], [s * 6.6, .75], [0, 1.25]], .16), paint); w.position.y = -.38; w.rotation.z = s * .06; w.castShadow = true; ext.add(w);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(.09, 8, 6), new THREE.MeshBasicMaterial({ color: s < 0 ? 0xff2020 : 0x20ff40, toneMapped: false })); tip.position.set(s * 6.62, .02, .1); ext.add(tip);
    const st = new THREE.Mesh(shapeGeo([[0, 4.9], [s * 2.2, 5.3], [s * 2.2, 5.9], [0, 6.1]], .1), paint); st.position.y = .15; ext.add(st);
  }
  const fin = new THREE.Mesh(new THREE.BoxGeometry(.12, 1.7, 1.25), paint); fin.position.set(0, 1.05, 5.6); fin.rotation.x = -.42; fin.castShadow = true; ext.add(fin);
  const finS = new THREE.Mesh(new THREE.BoxGeometry(.13, .4, 1.0), stripe); finS.position.set(0, 1.55, 5.85); finS.rotation.x = -.42; ext.add(finS);
  const prop = new THREE.Group(); prop.position.z = -4.8; ext.add(prop); parts.prop = prop;
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(.13, 1.0, .04).translate(0, .5, 0), dark); b.rotation.z = i * Math.PI * 2 / 3; prop.add(b); }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.02, 32), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0, depthWrite: false })); disc.position.z = -4.82; ext.add(disc); parts.disc = disc;
  // шасси
  parts.gear = [];
  for (const [x, z, len] of [[0, -3.1, .9], [-1.7, .35, .82], [1.7, .35, .82]]) {
    const g = new THREE.Group(); g.position.set(x, -.62, z); ext.add(g);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(.05, .06, len, 8).translate(0, -len / 2, 0), dark); g.add(leg);
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .18, 16).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x151515, roughness: .9 })); wh.position.y = -len - .2; g.add(wh);
    g.traverse(o => o.castShadow = true); parts.gear.push(g);
  }
  parts.body = [f, cowl, band, canopy, fin, finS];
  ext.children.forEach(o => { if (o.geometry && o.geometry.type === 'ExtrudeGeometry' && Math.abs(o.position.y - .15) < .01) parts.body.push(o); });
  // кабина
  const cab = new THREE.Group(); plane.add(cab); parts.cab = cab;
  const interior = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: .75, metalness: .1 });
  const glare = new THREE.MeshStandardMaterial({ color: 0x141619, roughness: .95 });
  const frameM = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: .7, metalness: .3 });
  const rod = (a, b, r, mat) => { const d = new V3().subVectors(b, a), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), mat); m.position.copy(a).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize()); cab.add(m); return m; };
  const panel = new THREE.Mesh(new THREE.BoxGeometry(1.4, .44, .1), interior); panel.position.set(0, .6, -2.0); panel.rotation.x = -.2; cab.add(panel);
  const gl = new THREE.Mesh(new THREE.BoxGeometry(1.46, .05, .34), glare); gl.position.set(0, .835, -1.98); cab.add(gl);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(1.46, .07, .03), glare); lip.position.set(0, .81, -1.81); cab.add(lip);
  instrCanvas.width = 1024; instrCanvas.height = 304;
  instrTex = new THREE.CanvasTexture(instrCanvas); instrTex.colorSpace = THREE.SRGBColorSpace; instrTex.anisotropy = 8;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.34, .398), new THREE.MeshBasicMaterial({ map: instrTex, toneMapped: false }));
  face.position.set(0, .605, -1.945); face.rotation.x = -.2; cab.add(face);
  // фонарь: тонкие стойки, дуга над головой, рамы боковых окон
  for (const s of [-1, 1]) {
    rod(new V3(s * .7, .84, -1.86), new V3(s * .5, 1.26, -1.3), .013, frameM);
    rod(new V3(s * .5, 1.26, -1.3), new V3(s * .5, 1.22, -.35), .016, frameM);
    rod(new V3(s * .72, .8, -1.86), new V3(s * .74, .78, -.3), .025, frameM);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(.05, .7, 1.7), interior); wall.position.set(s * .76, .45, -1.1); cab.add(wall);
  }
  rod(new V3(-.5, 1.26, -1.3), new V3(.5, 1.26, -1.3), .018, frameM);
  const ped = new THREE.Mesh(new THREE.BoxGeometry(.22, .24, .6), interior); ped.position.set(0, .22, -1.55); cab.add(ped);
  const thr = new THREE.Group(); thr.position.set(0, .34, -1.6); cab.add(thr); parts.thrLever = thr;
  const tl = new THREE.Mesh(new THREE.BoxGeometry(.025, .16, .025).translate(0, .08, 0), new THREE.MeshStandardMaterial({ color: 0x999999, metalness: .8, roughness: .3 })); thr.add(tl);
  const tk = new THREE.Mesh(new THREE.SphereGeometry(.032, 12, 8), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: .4 })); tk.position.y = .17; thr.add(tk);
  const gearLever = new THREE.Mesh(new THREE.BoxGeometry(.02, .08, .02), new THREE.MeshStandardMaterial({ color: 0xaaaaaa, metalness: .8 })); gearLever.position.set(.55, .36, -1.93); cab.add(gearLever); parts.gearLever = gearLever;
  const gk = new THREE.Mesh(new THREE.CylinderGeometry(.024, .024, .016, 14).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xeeeeee })); gk.position.y = .045; gearLever.add(gk);
  // нос самолёта перед стеклом (капот)
  const hood = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf4f6f8, metalness: .25, roughness: .3 }));
  hood.scale.set(.6, .17, 1.6); hood.position.set(0, .6, -3.9); cab.add(hood);
  
  // штурвал перед левым креслом
  const yokeBase = new THREE.Group(); yokeBase.position.set(-.3, .63, -1.95); cab.add(yokeBase); parts.yoke = yokeBase;
  const col = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, .34, 10).rotateX(Math.PI / 2).translate(0, 0, .17), new THREE.MeshStandardMaterial({ color: 0x777b82, metalness: .8, roughness: .3 })); yokeBase.add(col);
  const wheel = new THREE.Group(); wheel.position.z = .33; yokeBase.add(wheel); parts.wheel = wheel;
  const blk = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: .55 });
  const hub = new THREE.Mesh(new THREE.BoxGeometry(.11, .07, .05), blk); wheel.add(hub);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(.36, .035, .035), blk); bar.position.y = -.01; wheel.add(bar);
  for (const s of [-1, 1]) { const grip = new THREE.Mesh(new THREE.CapsuleGeometry(.022, .11, 4, 8), blk); grip.position.set(s * .18, .03, 0); wheel.add(grip); }
  const logo = new THREE.Mesh(new THREE.CircleGeometry(.022, 16), new THREE.MeshBasicMaterial({ color: 0xc8202a })); logo.position.z = .026; wheel.add(logo);
  cab.traverse(o => { if (o.isMesh) o.castShadow = false; });
}

// ---------- приборы ----------
const instrCanvas = document.createElement('canvas'); let instrTex = null;
function dial(x, cx, cy, r, label) {
  const g = x.createRadialGradient(cx, cy - r * .3, r * .1, cx, cy, r); g.addColorStop(0, '#22262d'); g.addColorStop(1, '#090a0c');
  x.fillStyle = '#3a3e45'; x.beginPath(); x.arc(cx, cy, r + 6, 0, 7); x.fill();
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
  if (label) { x.fillStyle = '#9aa3b0'; x.font = '600 13px Manrope, sans-serif'; x.textAlign = 'center'; x.fillText(label, cx, cy + r * .5); }
}
function ticks(x, cx, cy, r, a0, a1, n, major, labels) {
  x.strokeStyle = '#e8eaee'; x.fillStyle = '#e8eaee'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * i / n, big = i % major === 0, r0 = r * (big ? .8 : .88);
    x.lineWidth = big ? 2.4 : 1.2; x.beginPath(); x.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); x.lineTo(cx + Math.cos(a) * r * .97, cy + Math.sin(a) * r * .97); x.stroke();
    if (big && labels) { x.font = `700 ${Math.round(r * .19)}px "JetBrains Mono", monospace`; x.fillText(labels(i), cx + Math.cos(a) * r * .63, cy + Math.sin(a) * r * .63); }
  }
}
function needle(x, cx, cy, r, a, color = '#ffffff', w = 4) {
  x.save(); x.translate(cx, cy); x.rotate(a); x.fillStyle = color; x.beginPath(); x.moveTo(-r * .12, -w / 2); x.lineTo(r * .86, -1); x.lineTo(r * .86, 1); x.lineTo(-r * .12, w / 2); x.fill(); x.restore();
  x.fillStyle = '#555'; x.beginPath(); x.arc(cx, cy, 6, 0, 7); x.fill();
}
function drawInstruments() {
  const x = instrCanvas.getContext('2d'), W = instrCanvas.width, H = instrCanvas.height;
  x.fillStyle = '#1b1e23'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#23272e'; for (let i = 0; i < 6; i++) { x.beginPath(); x.arc(14 + i * 4, 14, 1.5, 0, 7); x.fill(); }
  const r = 64, y = 150, X0 = 84, DX = 144, spd = st.vel.length() * 3.6, alt = st.pos.y, vs = st.vel.y;
  // скорость
  dial(x, X0, y, r, 'км/ч'); const sa = a => -Math.PI * 1.25 + clamp(a, 0, 500) / 500 * Math.PI * 1.75 * 1.0;
  x.lineWidth = 6; for (const [a, b, c] of [[80, 160, '#e8e8e8'], [120, 330, '#3fc35a'], [330, 420, '#f2c230']]) { x.strokeStyle = c; x.beginPath(); x.arc(X0, y, r * .93, sa(a), sa(b)); x.stroke(); }
  x.strokeStyle = '#e8484a'; x.beginPath(); x.arc(X0, y, r * .93, sa(420), sa(426)); x.stroke();
  ticks(x, X0, y, r, sa(0), sa(500), 20, 4, i => i * 25); needle(x, X0, y, r, sa(spd));
  // авиагоризонт
  { const cx = X0 + DX, cy = y; x.save(); x.beginPath(); x.arc(cx, cy, r, 0, 7); x.clip(); x.translate(cx, cy); x.rotate(-st.bank); const py = st.pitch / D2R * 2.2;
    x.fillStyle = '#3a7bc8'; x.fillRect(-r * 2, -r * 2 + py, r * 4, r * 2); x.fillStyle = '#7a5532'; x.fillRect(-r * 2, py, r * 4, r * 2);
    x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.moveTo(-r * 2, py); x.lineTo(r * 2, py); x.stroke();
    x.lineWidth = 1.5; x.font = '600 10px "JetBrains Mono"'; x.fillStyle = '#fff'; x.textAlign = 'left';
    for (let p = -30; p <= 30; p += 10) if (p) { const yy = py - p * 2.2, wl = Math.abs(p) % 20 ? 14 : 24; x.beginPath(); x.moveTo(-wl, yy); x.lineTo(wl, yy); x.stroke(); x.fillText(Math.abs(p), wl + 3, yy + 3); }
    x.restore();
    x.save(); x.translate(cx, cy); x.strokeStyle = '#ffffff'; x.lineWidth = 2; x.beginPath(); x.arc(0, 0, r * .9, -Math.PI * .83, -Math.PI * .17); x.stroke();
    for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { const t = (a - 90) * D2R, l = a % 30 ? 6 : 11; x.beginPath(); x.moveTo(Math.cos(t) * r * .9, Math.sin(t) * r * .9); x.lineTo(Math.cos(t) * (r * .9 - l), Math.sin(t) * (r * .9 - l)); x.stroke(); }
    x.rotate(-st.bank); x.fillStyle = '#ffffff'; x.beginPath(); x.moveTo(0, -r * .88); x.lineTo(-5, -r * .78); x.lineTo(5, -r * .78); x.fill(); x.rotate(st.bank);
    x.strokeStyle = '#ffb547'; x.lineWidth = 4; x.beginPath(); x.moveTo(-r * .55, 0); x.lineTo(-r * .18, 0); x.lineTo(-r * .08, 8); x.moveTo(r * .55, 0); x.lineTo(r * .18, 0); x.lineTo(r * .08, 8); x.stroke();
    x.fillStyle = '#ffb547'; x.beginPath(); x.arc(0, 0, 3.5, 0, 7); x.fill(); x.restore();
    x.strokeStyle = '#3a3e45'; x.lineWidth = 8; x.beginPath(); x.arc(cx, cy, r + 2, 0, 7); x.stroke(); }
  // высотомер
  { const cx = X0 + DX * 2; dial(x, cx, y, r, 'м'); ticks(x, cx, y, r, -Math.PI / 2, Math.PI * 1.5, 50, 5, i => i / 5 < 10 ? i / 5 : '');
    needle(x, cx, y, r * .62, -Math.PI / 2 + (alt % 10000) / 10000 * Math.PI * 2, '#ffffff', 7); needle(x, cx, y, r, -Math.PI / 2 + (alt % 1000) / 1000 * Math.PI * 2, '#ffffff', 3.5);
    x.fillStyle = '#000'; x.fillRect(cx - 30, y + 14, 60, 20); x.fillStyle = '#5df08a'; x.font = '700 15px "JetBrains Mono"'; x.textAlign = 'center'; x.fillText(Math.max(0, Math.round(alt)), cx, y + 25); }
  // курс
  { const cx = X0 + DX * 3; dial(x, cx, y, r); x.save(); x.translate(cx, y); x.rotate(-st.heading);
    x.strokeStyle = '#e8eaee'; x.fillStyle = '#e8eaee'; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let d = 0; d < 360; d += 5) { const a = d * D2R - Math.PI / 2, big = d % 30 === 0; x.lineWidth = big ? 2 : 1; x.beginPath(); x.moveTo(Math.cos(a) * r * (big ? .78 : .86), Math.sin(a) * r * (big ? .78 : .86)); x.lineTo(Math.cos(a) * r * .96, Math.sin(a) * r * .96); x.stroke();
      if (big) { x.save(); x.rotate(d * D2R); x.font = `700 ${d % 90 ? 12 : 16}px "JetBrains Mono"`; x.fillStyle = d % 90 ? '#e8eaee' : '#ffb547'; x.fillText({ 0: 'С', 90: 'В', 180: 'Ю', 270: 'З' }[d] || d / 10, 0, -r * .6); x.restore(); } }
    x.restore();
    x.fillStyle = '#ffb547'; x.beginPath(); x.moveTo(cx, y - r + 2); x.lineTo(cx - 6, y - r + 14); x.lineTo(cx + 6, y - r + 14); x.fill();
    x.strokeStyle = '#ffb547'; x.lineWidth = 3; x.beginPath(); x.moveTo(cx, y - 18); x.lineTo(cx, y + 20); x.moveTo(cx - 16, y - 2); x.lineTo(cx + 16, y - 2); x.moveTo(cx - 7, y + 16); x.lineTo(cx + 7, y + 16); x.stroke(); }
  // вариометр
  { const cx = X0 + DX * 4; dial(x, cx, y, r, 'м/с'); const va = v => Math.PI + clamp(v, -20, 20) / 20 * Math.PI * .85;
    ticks(x, cx, y, r, va(-20), va(20), 20, 5, i => Math.abs(i * 2 - 20)); needle(x, cx, y, r, va(vs)); }
  // двигатель
  { const cx = X0 + DX * 5; dial(x, cx, y, r, 'об/мин ×100'); const rpm = 7 + st.thr * 20 + st.vel.length() * .02;
    const ra = v => -Math.PI * 1.25 + clamp(v, 0, 30) / 30 * Math.PI * 1.5;
    x.lineWidth = 6; x.strokeStyle = '#3fc35a'; x.beginPath(); x.arc(cx, y, r * .93, ra(10), ra(25)); x.stroke(); x.strokeStyle = '#e8484a'; x.beginPath(); x.arc(cx, y, r * .93, ra(27), ra(28)); x.stroke();
    ticks(x, cx, y, r, ra(0), ra(30), 15, 5, i => i * 2); needle(x, cx, y, r, ra(rpm));
    x.fillStyle = '#ffb547'; x.font = '700 13px "JetBrains Mono"'; x.textAlign = 'center'; x.fillText(Math.round(st.thr * 100) + '%', cx, y + 30); }
  // табло
  { const bx = 880; x.fillStyle = '#0d0f12'; x.fillRect(bx - 10, 30, 150, 244);
    x.font = '700 12px Manrope'; x.textAlign = 'left'; x.fillStyle = '#9aa3b0'; x.fillText('ШАССИ', bx, 50);
    const gc = st.gearPos > .98 ? '#3fe068' : st.gearPos < .02 ? '#33363b' : '#ff4a3a';
    for (let i = 0; i < 3; i++) { x.fillStyle = gc; x.beginPath(); x.arc(bx + 20 + i * 36, 72, 11, 0, 7); x.fill(); }
    x.fillStyle = '#9aa3b0'; x.fillText('ЗАКРЫЛКИ', bx, 108); x.fillStyle = '#e8eaee'; x.font = '700 20px "JetBrains Mono"'; x.fillText(['0°', '15°', '30°'][st.flaps], bx, 132);
    x.font = '700 12px Manrope';
    const lamp = (txt, on, c, yy) => { x.fillStyle = on ? c : '#22252a'; x.fillRect(bx, yy, 124, 26); x.fillStyle = on ? '#111' : '#555'; x.textAlign = 'center'; x.fillText(txt, bx + 62, yy + 17); x.textAlign = 'left'; };
    lamp('ТОРМОЗ', st.brake, '#ffb547', 148); lamp('СВАЛИВАНИЕ', st.stall && !st.onGround, '#ff4a3a', 182); lamp('ЗЕМЛЯ', st.onGround, '#3fe068', 216);
    x.fillStyle = '#9aa3b0'; x.fillText('КРЕН ' + Math.round(st.bank / D2R) + '°', bx, 262); }
  instrTex.needsUpdate = true;
}

// ---------- состояние полёта ----------
const AC = { m: 2350, S: 17.5, Tmax: 9200, CL0: .3, CLa: 5.1, CD0: .03, K: .052, aStall: .27, gearH: 1.74, bellyH: .82 };
const st = { pos: new V3(), vel: new V3(), q: new THREE.Quaternion(), w: new V3(), thr: 0, gear: true, gearPos: 1, flaps: 0, flapPos: 0, brake: false, onGround: true, stall: false, bank: 0, pitch: 0, heading: 0, alpha: 0, crashed: null, touchVs: 0, lift: 0 };
const input = { pitch: 0, roll: 0, kPitch: 0, kRoll: 0, gyro: false, gPitch: 0, gRoll: 0 };
const _f = new V3(), _u = new V3(), _r = new V3(), _vd = new V3(), _F = new V3(), _tmp = new V3(), _qi = new THREE.Quaternion(), _dq = new THREE.Quaternion();

function physics(dt) {
  if (st.crashed) return;
  _f.set(0, 0, -1).applyQuaternion(st.q); _u.set(0, 1, 0).applyQuaternion(st.q); _r.set(1, 0, 0).applyQuaternion(st.q);
  st.bank = Math.atan2(-_r.y, _u.y); st.pitch = Math.asin(clamp(_f.y, -1, 1)); st.heading = (Math.atan2(_f.x, -_f.z) + Math.PI * 2) % (Math.PI * 2);
  const V = st.vel.length(); _qi.copy(st.q).invert(); const vb = _tmp.copy(st.vel).applyQuaternion(_qi);
  const alpha = V > 2 ? Math.atan2(-vb.y, -vb.z) : 0, beta = V > 2 ? Math.atan2(vb.x, -vb.z) : 0; st.alpha = alpha;
  const rho = 1.225 * Math.exp(-st.pos.y / 8500), qd = .5 * rho * V * V;
  st.gearPos += ((st.gear ? 1 : 0) - st.gearPos) * Math.min(1, dt * .55) + Math.sign((st.gear ? 1 : 0) - st.gearPos) * dt * .05; st.gearPos = clamp(st.gearPos, 0, 1);
  st.flapPos += clamp(st.flaps / 2 - st.flapPos, -dt * .3, dt * .3);
  const aS = AC.aStall + st.flapPos * .03, flapCL = st.flapPos * .5;
  let CL; const absA = Math.abs(alpha);
  if (absA < aS) CL = AC.CL0 + AC.CLa * alpha + flapCL;
  else { const peak = AC.CL0 * Math.sign(alpha) + AC.CLa * aS * Math.sign(alpha) + flapCL; CL = peak * Math.max(.4, 1 - (absA - aS) * 2.4); }
  CL = clamp(CL, -1.3, 2.1); st.stall = absA > aS * .9 && V > 8;
  const CD = AC.CD0 + AC.K * CL * CL + st.gearPos * .02 + st.flapPos * .04 + (absA > aS ? .06 : 0);
  _F.set(0, -AC.m * 9.81, 0);
  if (V > .5) {
    _vd.copy(st.vel).divideScalar(V);
    const liftDir = _tmp.crossVectors(_r, _vd).normalize(), L = qd * AC.S * CL;
    _F.addScaledVector(liftDir, L); st.lift = liftDir.y * L;
    _F.addScaledVector(_vd, -qd * AC.S * CD);
    _F.addScaledVector(_r, -beta * qd * AC.S * 1.2);
  } else st.lift = 0;
  _F.addScaledVector(_f, st.thr * AC.Tmax * Math.max(.4, 1 - V / 200));
  st.vel.addScaledVector(_F, dt / AC.m);

  // земля
  const contact = st.gearPos > .9 ? AC.gearH : AC.bellyH;
  if (st.pos.y + st.vel.y * dt <= contact) {
    if (!st.onGround) {
      const vs = st.vel.y;
      if (riverDist(st.pos.x, st.pos.z) < RIVER_W / 2) return crash('Посадка на воду');
      if (st.gearPos <= .9 && V > 12) return crash('Посадка без шасси');
      if (vs < -4.2) return crash('Слишком жёсткая посадка');
      if (Math.abs(st.bank) > .22) return crash('Удар крылом о землю');
      if (st.pitch < -.1) return crash('Удар носом о землю');
      st.touchVs = vs; st.touched = true;
    }
    st.onGround = true; st.pos.y = contact; if (st.vel.y < 0) st.vel.y = 0;
    const N = Math.max(0, AC.m * 9.81 - st.lift);
    const fh = _tmp.set(_f.x, 0, _f.z).normalize(), rh = new V3(-fh.z, 0, fh.x);
    let vf = st.vel.dot(fh), vr = st.vel.dot(rh);
    const dec = (.022 + (st.brake ? .5 : 0)) * N / AC.m * dt;
    vf = Math.abs(vf) <= dec ? 0 : vf - Math.sign(vf) * dec;
    vr *= Math.max(0, 1 - dt * 10);
    const vy = st.vel.y; st.vel.copy(fh).multiplyScalar(vf).addScaledVector(rh, vr); st.vel.y = vy;
    if (st.gearPos <= .9 && V < 12 && !st.crashed) return crash('Посадка без шасси');
  } else if (st.pos.y > contact + .3) st.onGround = false;
  st.pos.addScaledVector(st.vel, dt);

  // вращение
  const eff = clamp(qd / (.5 * 1.225 * 42 * 42), 0, 1.6);
  const pIn = clamp(input.pitch + input.kPitch + (input.gyro ? input.gPitch : 0), -1, 1);
  const rIn = clamp(input.roll + input.kRoll + (input.gyro ? input.gRoll : 0), -1, 1);
  let tx, ty, tz;
  if (st.onGround) {
    tx = pIn > 0 && eff > .55 ? pIn * .3 * Math.min(eff, 1.2) : (st.pitch > .01 ? -.3 : 0);
    if (st.pitch < 0) tx = -st.pitch * 6;
    ty = -rIn * .5 * clamp(V / 6, 0, 1);
    tz = st.bank * 6;
    if (st.pitch > .25) return crash('Удар хвостом о полосу');
  } else {
    const ef = Math.min(eff, 1.25);
    tx = (pIn * .55 + (.05 - alpha) * 1.6) * ef - (absA > aS ? (absA - aS) * 2 * Math.sign(alpha) : 0);
    tz = (-rIn * 1.15 + st.bank * .12 * (1 - Math.abs(rIn))) * ef;
    ty = -beta * 2.4 * eff + (eff < .3 ? 0 : 0);
  }
  const k = Math.min(1, dt * 5);
  st.w.x += (tx - st.w.x) * k; st.w.y += (ty - st.w.y) * k; st.w.z += (tz - st.w.z) * k;
  _dq.setFromEuler(new THREE.Euler(st.w.x * dt, st.w.y * dt, st.w.z * dt, 'XYZ')); st.q.multiply(_dq).normalize();

  if (hitBuilding(st.pos)) return crash('Столкновение со зданием');
  if (st.pos.y > 7000) st.vel.y = Math.min(st.vel.y, 0);
}

// ---------- миссии ----------
const C = { city: new V3(-4450, 0, -1250), kremlin: new V3(100, 0, 0), mgu: new V3(-6200, 0, 6450), ost: new V3(1200, 0, -9200) };
const at = (x, z, alt) => new V3(x, alt, z);
const circle = (c, r, alt, n, a0 = 0) => Array.from({ length: n }, (_, i) => { const a = a0 + i / n * Math.PI * 2; return at(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r, alt); });
const MISSIONS = [
  { id: 'takeoff', name: 'Первый взлёт', text: 'Самолёт на полосе. Плавно дайте полный газ, на скорости около 150 км/ч возьмите штурвал на себя. После отрыва уберите шасси и пройдите три кольца набора высоты.', start: 'runway', rings: [rw(1700, 0, 50), rw(3600, 0, 180), rw(5800, 0, 330)], finish: 'rings', par: 75 },
  { id: 'circuit', name: 'Круг над аэродромом', text: 'Классическая «коробочка»: взлёт, разворот влево, полёт параллельно полосе, заход на посадку. Не забудьте выпустить шасси и закрылки перед посадкой, затормозите до полной остановки на полосе.', start: 'runway', rings: [rw(2600, 0, 150), rw(4300, -900, 300), rw(3200, -2300, 350), rw(0, -2300, 350), rw(-2700, -2100, 300), rw(-3900, -800, 220), rw(-3400, 0, 150)], finish: 'land', par: 330 },
  { id: 'kremlin', name: 'Курс на Кремль', text: 'Вы в воздухе на подлёте к Москве. Пройдите над Москва-Сити, гостиницей «Украина», высоткой МИДа и снизьтесь над Кремлём. Последнее кольцо — над Красной площадью.', start: { pos: at(-10500, 4200, 520), toward: at(-4450, -1250, 460), speed: 62, gear: false, flaps: 0, thr: .62 }, rings: [at(-4450, -1250, 460), at(-3700, 150, 290), at(-2500, 1650, 260), at(100, 0, 200), at(520, 120, 150)], finish: 'rings', par: 170 },
  { id: 'slalom', name: 'Слалом в Москва-Сити', text: 'Опасная миссия: кольца висят между небоскрёбами на высоте 120–200 м. Держите скорость около 200 км/ч и следите за крыльями.', start: { pos: at(-7600, -2900, 220), toward: at(-4700, -1450, 170), speed: 55, gear: false, flaps: 1, thr: .55 }, rings: [at(-4800, -1500, 170), at(-4560, -1180, 150), at(-4330, -1350, 130), at(-4100, -1080, 160), at(-3800, -900, 200)], finish: 'rings', par: 80 },
  { id: 'mgu', name: 'Воробьёвы горы', text: 'Облетите главное здание МГУ вокруг шпиля и пройдите низко над излучиной Москвы-реки у Лужников.', start: { pos: at(-2500, 2600, 380), toward: at(-5800, 5600, 300), speed: 58, gear: false, flaps: 0, thr: .55 }, rings: [...circle(C.mgu, 650, 300, 6, -2.4), at(-4700, 4000, 110), at(-3300, 4100, 100)], finish: 'rings', par: 150 },
  { id: 'ostankino', name: 'Вокруг Останкино', text: 'Сделайте полный круг вокруг Останкинской башни на высоте её смотровой площадки — 340 метров.', start: { pos: at(500, -4200, 420), toward: at(1200, -8400, 340), speed: 60, gear: false, flaps: 0, thr: .58 }, rings: circle(C.ost, 620, 340, 8, Math.PI / 2), finish: 'rings', par: 140 },
  { id: 'landing', name: 'Посадка', text: 'Вы на прямой в 7 км от полосы, шасси убраны. Выпустите шасси и закрылки, держите скорость 160–180 км/ч и снижение 2–4 м/с. Коснитесь полосы мягко и затормозите.', start: { pos: rw(-8200, 0, 430), toward: rw(0, 0, 0), speed: 60, gear: false, flaps: 0, thr: .4 }, rings: [rw(-5000, 0, 270), rw(-2800, 0, 150)], finish: 'land', par: 150 },
  { id: 'free', name: 'Свободный полёт', text: 'Никаких заданий: взлетайте и летайте над Москвой сколько хотите.', start: 'runway', rings: [], finish: 'none', par: 0 }
];
let mission = null, ringMeshes = [], ringIdx = 0, mTime = 0, mDone = false;
const ringGeo = new THREE.TorusGeometry(34, 2.2, 10, 40);
const ringMatNext = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb547).multiplyScalar(2.2), toneMapped: false, transparent: true, opacity: .95 });
const ringMatLater = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false, transparent: true, opacity: .35 });
function startMission(m) {
  mission = m; ringIdx = 0; mTime = 0; mDone = false;
  ringMeshes.forEach(r => scene.remove(r)); ringMeshes = [];
  m.rings.forEach((p, i) => {
    const r = new THREE.Mesh(ringGeo, ringMatLater); r.position.copy(p);
    const prev = i ? m.rings[i - 1] : (m.start === 'runway' ? rw(-RWY_LEN / 2, 0, 0) : m.start.pos);
    r.lookAt(_tmp.copy(p).multiplyScalar(2).sub(prev).setY(p.y)); scene.add(r); ringMeshes.push(r);
  });
  Object.assign(st, { thr: 0, w: new V3(), crashed: null, touched: false, touchVs: 0, brake: false });
  if (m.start === 'runway') {
    st.pos.copy(rw(-RWY_LEN / 2 + 90, 0, AC.gearH)); st.vel.set(0, 0, 0);
    st.q.setFromEuler(new THREE.Euler(0, RWY_YAW, 0)); st.gear = true; st.gearPos = 1; st.flaps = 1; st.flapPos = .5; st.onGround = true;
  } else {
    const s = m.start; st.pos.copy(s.pos); const dir = _tmp.copy(s.toward).sub(s.pos).setY(0).normalize();
    st.q.setFromEuler(new THREE.Euler(0, Math.atan2(-dir.x, -dir.z), 0)); st.vel.copy(dir).multiplyScalar(s.speed);
    st.gear = s.gear; st.gearPos = s.gear ? 1 : 0; st.flaps = s.flaps; st.flapPos = s.flaps / 2; st.thr = s.thr; st.onGround = false;
  }
  setThrottleUI(st.thr); updateButtons(); updRings();
  $('#obj').textContent = m.name;
  input.gPitch0 = null;
  qualityT = 0; qualityN = 0;
}
function updRings() { ringMeshes.forEach((r, i) => { r.visible = i >= ringIdx; r.material = i === ringIdx ? ringMatNext : ringMatLater; }); }
function missionTick(dt) {
  if (!mission || mDone) return;
  mTime += dt;
  if (st.crashed) { mDone = true; setTimeout(() => showResult(false, st.crashed), 1600); return; }
  if (ringIdx < mission.rings.length && st.pos.distanceTo(mission.rings[ringIdx]) < 40) { ringIdx++; updRings(); beep(); }
  const ringsDone = ringIdx >= mission.rings.length;
  if (mission.finish === 'rings' && ringsDone && mission.rings.length) { mDone = true; setTimeout(() => showResult(true), 600); }
  if (mission.finish === 'land' && ringsDone && st.onGround && st.touched && st.vel.length() < 2.5) {
    mDone = true;
    if (onRunway(st.pos.x, st.pos.z) && st.gearPos > .9) setTimeout(() => showResult(true), 600); else setTimeout(() => showResult(false, 'Посадка мимо полосы'), 600);
  }
}
function navTarget() {
  if (!mission) return null;
  if (ringIdx < mission.rings.length) return mission.rings[ringIdx];
  if (mission.finish === 'land') return rw(-RWY_LEN / 2 + 300, 0, 0);
  return null;
}

// ---------- камера ----------
let view = 'cockpit';
const eye = new V3(-.3, .93, -1.18), chase = new V3(), chaseLook = new V3();
function updCamera(dt) {
  plane.position.copy(st.pos); plane.quaternion.copy(st.q);
  if (view === 'cockpit') {
    camera.fov = camera.aspect > 1.3 ? 52 : 70; camera.position.copy(eye).applyQuaternion(st.q).add(st.pos); camera.quaternion.copy(st.q);
    camera.rotateX(-.1);
    parts.cab.visible = true; parts.body.forEach(o => o.visible = false);
  } else {
    camera.fov = camera.aspect > 1.3 ? 50 : 62; parts.body.forEach(o => o.visible = true);
    const back = _tmp.set(0, 3.2, 15).applyQuaternion(st.q); back.y = Math.max(back.y, 2.2);
    const want = st.pos.clone().add(back); if (chase.lengthSq() === 0 || dt === 0) chase.copy(want);
    chase.lerp(want, Math.min(1, dt * 5)); if (chase.y < 1.5) chase.y = 1.5;
    camera.position.copy(chase); chaseLook.copy(st.pos).addScaledVector(_f, 8); camera.lookAt(chaseLook);
    parts.cab.visible = false;
  }
  camera.updateProjectionMatrix();
  sky.position.copy(camera.position);
  const fx = Math.round(st.pos.x / 8) * 8, fz = Math.round(st.pos.z / 8) * 8;
  sun.target.position.set(fx, 0, fz); sun.position.set(fx, 0, fz).addScaledVector(sunDir, 3500);
}

// ---------- анимация модели ----------
function updModel(dt) {
  parts.prop.rotation.z += (st.thr * 55 + 6) * dt * (st.crashed ? 0 : 1);
  parts.disc.material.opacity = view === 'cockpit' ? 0 : clamp(st.thr * .3, 0, .22);
  const g = st.gearPos;
  parts.gear.forEach((leg, i) => { leg.rotation.x = (1 - g) * (i ? -1.45 : 1.45); leg.visible = g > .02; });
  parts.thrLever.rotation.x = -.6 + st.thr * 1.1;
  const pIn = clamp(input.pitch + input.kPitch + (input.gyro ? input.gPitch : 0), -1, 1), rIn = clamp(input.roll + input.kRoll + (input.gyro ? input.gRoll : 0), -1, 1);
  parts.yoke.position.z = -1.95 + pIn * .07; parts.wheel.rotation.z = -rIn * .9;
  parts.gearLever.rotation.x = st.gear ? .5 : -.5;
}

// ---------- интерфейс ----------
const thrEl = $('#thr'), thrKnob = $('#thrKnob'), thrFill = $('#thrFill');
function setThrottleUI(v) { st.thr = clamp(v, 0, 1); const h = thrEl.clientHeight - 26; thrKnob.style.bottom = (st.thr * h) + 'px'; thrFill.style.height = (st.thr * 100) + '%'; thrKnob.textContent = Math.round(st.thr * 100) + '%'; }
let thrPid = null;
const thrFrom = e => { const r = thrEl.getBoundingClientRect(); setThrottleUI(1 - (e.clientY - r.top - 13) / (r.height - 26)); };
thrEl.addEventListener('pointerdown', e => { thrPid = e.pointerId; thrEl.setPointerCapture(e.pointerId); thrFrom(e); });
thrEl.addEventListener('pointermove', e => { if (e.pointerId === thrPid) thrFrom(e); });
thrEl.addEventListener('pointerup', () => thrPid = null); thrEl.addEventListener('pointercancel', () => thrPid = null);
const joy = $('#joy'), stick = $('#stick'); let joyPid = null;
const joyFrom = e => {
  const r = joy.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, R = r.width / 2 - 20;
  let dx = (e.clientX - cx) / R, dy = (e.clientY - cy) / R; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
  stick.style.transform = `translate(${dx * R}px,${dy * R}px)`;
  input.roll = Math.sign(dx) * dx * dx * .85 + dx * .15; input.pitch = Math.sign(dy) * dy * dy * .85 + dy * .15;
};
joy.addEventListener('pointerdown', e => { joyPid = e.pointerId; joy.setPointerCapture(e.pointerId); joyFrom(e); });
joy.addEventListener('pointermove', e => { if (e.pointerId === joyPid) joyFrom(e); });
const joyEnd = () => { joyPid = null; input.pitch = input.roll = 0; stick.style.transform = ''; };
joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd);
let warnMsg = null, warnT = 0;
function flash(msg) { warnMsg = msg; warnT = 2; }
function toggleGear() {
  if (st.onGround && st.gear) { flash('Шасси нельзя убрать на земле'); return; }
  st.gear = !st.gear; updateButtons(); click();
}
function cycleFlaps() { st.flaps = (st.flaps + 1) % 3; updateButtons(); click(); }
function updateButtons() {
  $('#bGear').textContent = st.gear ? 'Шасси ▼' : 'Шасси ▲'; $('#bGear').classList.toggle('on', st.gear);
  $('#bFlaps').textContent = 'Закр ' + ['0°', '15°', '30°'][st.flaps]; $('#bFlaps').classList.toggle('amber', st.flaps > 0);
  $('#bBrake').classList.toggle('amber', st.brake);
  $('#bView').textContent = view === 'cockpit' ? 'Кабина' : 'Снаружи';
  $('#bGyro').classList.toggle('on', input.gyro);
}
$('#bGear').addEventListener('click', toggleGear);
$('#bFlaps').addEventListener('click', cycleFlaps);
const bB = $('#bBrake');
bB.addEventListener('pointerdown', e => { e.preventDefault(); st.brake = true; updateButtons(); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) bB.addEventListener(ev, () => { st.brake = false; updateButtons(); });
$('#bView').addEventListener('click', () => { view = view === 'cockpit' ? 'chase' : 'cockpit'; chase.set(0, 0, 0); updateButtons(); });
$('#bGyro').addEventListener('click', async () => {
  if (!input.gyro && typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) { try { if (await DeviceOrientationEvent.requestPermission() !== 'granted') return; } catch { return; } }
  input.gyro = !input.gyro; input.gPitch0 = null; input.gPitch = input.gRoll = 0; updateButtons();
});
addEventListener('deviceorientation', e => {
  if (!input.gyro || e.beta == null) return;
  const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  let roll, pitch;
  if (ang === 90) { roll = e.beta; pitch = -e.gamma; } else if (ang === 270 || ang === -90) { roll = -e.beta; pitch = e.gamma; } else { roll = e.gamma; pitch = e.beta; }
  if (input.gPitch0 == null) input.gPitch0 = pitch;
  input.gRoll = clamp(roll / 35, -1, 1); input.gPitch = clamp((pitch - input.gPitch0) / 30, -1, 1);
});
const keys = new Set();
const KM = { 'ц': 'w', 'ф': 'a', 'ы': 's', 'в': 'd', 'и': 'b', 'п': 'g', 'а': 'f', 'с': 'c', 'з': 'p' };
addEventListener('keydown', e => {
  const k = e.key.length === 1 ? (KM[e.key.toLowerCase()] || e.key.toLowerCase()) : e.key;
  if (state !== 'fly') return;
  if (k === 'g') toggleGear(); else if (k === 'f') cycleFlaps(); else if (k === 'c') $('#bView').click(); else if (k === 'p' || k === 'Escape') pause();
  else if (k === 'b') { st.brake = true; updateButtons(); }
  keys.add(k); if (k.startsWith('Arrow') || k === ' ') e.preventDefault();
});
addEventListener('keyup', e => { const k = e.key.length === 1 ? (KM[e.key.toLowerCase()] || e.key.toLowerCase()) : e.key; keys.delete(k); if (k === 'b') { st.brake = false; updateButtons(); } });
addEventListener('blur', () => keys.clear());
function keyInput(dt) {
  const tp = (keys.has('s') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('w') || keys.has('ArrowUp') ? 1 : 0);
  const tr = (keys.has('d') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('a') || keys.has('ArrowLeft') ? 1 : 0);
  input.kPitch += (tp * .8 - input.kPitch) * Math.min(1, dt * 6); input.kRoll += (tr * .9 - input.kRoll) * Math.min(1, dt * 6);
  if (keys.has('Shift')) setThrottleUI(st.thr + dt * .5); if (keys.has('Control')) setThrottleUI(st.thr - dt * .5);
}

// ---------- звук ----------
let ac = null, eng = null;
function audioStart() {
  if (ac) { ac.resume?.(); return; }
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
  const master = ac.createGain(); master.gain.value = .5; master.connect(ac.destination);
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600; lp.connect(master);
  const o1 = ac.createOscillator(), o2 = ac.createOscillator(), g1 = ac.createGain(); o1.type = 'sawtooth'; o2.type = 'square'; g1.gain.value = .12;
  o1.connect(g1); o2.connect(g1); g1.connect(lp); o1.start(); o2.start();
  const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const ns = ac.createBufferSource(); ns.buffer = buf; ns.loop = true; const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = .6; const gw = ac.createGain(); gw.gain.value = 0;
  ns.connect(bp); bp.connect(gw); gw.connect(master); ns.start();
  eng = { o1, o2, g1, gw, lp, master };
}
function audioTick() {
  if (!eng) return; const t = ac.currentTime, V = st.vel.length(), on = state === 'fly' && !st.crashed;
  eng.o1.frequency.setTargetAtTime(42 + st.thr * 70 + V * .12, t, .2); eng.o2.frequency.setTargetAtTime(84 + st.thr * 140 + V * .24, t, .2);
  eng.g1.gain.setTargetAtTime(on ? .06 + st.thr * .1 : 0, t, .2); eng.lp.frequency.setTargetAtTime(380 + st.thr * 900, t, .2);
  eng.gw.gain.setTargetAtTime(on ? clamp(V / 120, 0, 1) * .08 : 0, t, .3);
}
function beep() { if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; o.type = 'sine'; g.gain.setValueAtTime(.15, ac.currentTime); g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + .35); o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + .4); }
function click() { if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 220; o.type = 'square'; g.gain.setValueAtTime(.05, ac.currentTime); g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + .08); o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + .1); }
function crash(why) {
  if (st.crashed) return; st.crashed = why; st.vel.set(0, 0, 0); st.thr = 0;
  if (ac) { const len = ac.sampleRate, b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2; const s = ac.createBufferSource(), g = ac.createGain(); g.gain.value = .6; s.buffer = b; s.connect(g); g.connect(ac.destination); s.start(); }
  boom();
}
let fire = null;
function boom() {
  if (fire) scene.remove(fire);
  const tex = canvasTex(64, 64, (x, w) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff6d0'); g.addColorStop(.3, '#ffb040'); g.addColorStop(.7, '#c0401088'); g.addColorStop(1, '#00000000'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
  fire = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); fire.position.copy(st.pos); fire.scale.setScalar(4); fire.userData.t = 0; scene.add(fire);
}

// ---------- экраны ----------
let state = 'load';
const screens = ['menu', 'brief', 'pause', 'result'];
function show(name) { for (const s of screens) $('#' + s).hidden = s !== name; const fly = name === null; $('#hud').hidden = !fly; $('#ctl').hidden = !fly; }
const best = JSON.parse(store.get('msk-best', '{}') || '{}');
function renderMenu() {
  $('#missions').replaceChildren(...MISSIONS.map((m, i) => {
    const b = document.createElement('button'); b.className = 'card';
    const t = document.createElement('b'); t.textContent = `${i + 1}. ${m.name}`;
    const s = document.createElement('span'); s.textContent = m.text.split('. ')[0] + '.';
    const r = document.createElement('span'); r.className = 'best'; r.textContent = best[m.id] ? '★'.repeat(best[m.id]) + '☆'.repeat(3 - best[m.id]) : (m.finish === 'none' ? 'Без оценки' : 'Не пройдено');
    b.append(t, s, r); b.addEventListener('click', () => brief(m)); return b;
  }));
}
function brief(m) { mission = m; $('#bTitle').textContent = m.name; $('#bText').textContent = m.text; show('brief'); state = 'brief'; }
function fly() { audioStart(); startMission(mission); state = 'fly'; show(null); last = performance.now(); }
function pause() { if (state !== 'fly') return; state = 'pause'; show('pause'); $('#pQual').textContent = `Графика: ${renderer.shadowMap.enabled ? 'тени включены' : 'тени выключены для скорости'}, разрешение ×${pixelRatio}.`; }
function resume() { state = 'fly'; show(null); last = performance.now(); }
function showResult(ok, why) {
  state = 'result';
  const t = Math.round(mTime), m = mission;
  let stars = 0, text = '';
  if (ok) {
    stars = 1; if (m.par && t <= m.par) stars++;
    if (m.finish === 'land') { const v = Math.abs(st.touchVs); if (v < 1.6) stars++; text = `Время ${fmt(t)} (норматив ${fmt(m.par)}). Касание полосы ${v.toFixed(1)} м/с — ${v < 1.6 ? 'мягко, как у профи' : v < 2.8 ? 'нормально' : 'жестковато'}.`; }
    else { if (m.par && t <= m.par * .8) stars++; text = `Все кольца пройдены за ${fmt(t)} (норматив ${fmt(m.par)}).`; }
    stars = Math.min(3, stars);
    if ((best[m.id] || 0) < stars) { best[m.id] = stars; store.set('msk-best', JSON.stringify(best)); }
  } else text = why + '. Попробуйте ещё раз.';
  $('#resTitle').textContent = ok ? 'Миссия выполнена' : 'Миссия провалена';
  $('#resStars').textContent = ok ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '';
  $('#resText').textContent = text;
  const i = MISSIONS.indexOf(m); $('#resNext').hidden = !ok || i >= MISSIONS.length - 1;
  show('result');
}
const fmt = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
$('#bStart').addEventListener('click', fly);
$('#bBack').addEventListener('click', () => { renderMenu(); show('menu'); state = 'menu'; });
$('#pResume').addEventListener('click', resume);
$('#pRestart').addEventListener('click', fly);
$('#pMenu').addEventListener('click', () => { renderMenu(); show('menu'); state = 'menu'; });
$('#bPause').addEventListener('click', pause);
$('#resRetry').addEventListener('click', fly);
$('#resMenu').addEventListener('click', () => { renderMenu(); show('menu'); state = 'menu'; });
$('#resNext').addEventListener('click', () => brief(MISSIONS[MISSIONS.indexOf(mission) + 1]));
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---------- HUD ----------
let hudT = 0;
function updHud(dt) {
  hudT += dt; if (hudT < .1) return; hudT = 0;
  $('#rSpd').textContent = Math.round(st.vel.length() * 3.6) + ' км/ч';
  $('#rAlt').textContent = Math.round(Math.max(0, st.pos.y - (st.onGround ? AC.gearH : 0))) + ' м';
  $('#rVs').textContent = (st.vel.y >= 0 ? '+' : '') + st.vel.y.toFixed(1) + ' м/с';
  const tg = navTarget(), nav = $('#nav');
  if (tg) {
    nav.hidden = false; const dx = tg.x - st.pos.x, dz = tg.z - st.pos.z, brg = Math.atan2(dx, -dz), rel = brg - st.heading;
    $('#navArrow').style.transform = `rotate(${rel}rad)`;
    const d = Math.hypot(dx, dz), dAlt = Math.round(tg.y - st.pos.y);
    $('#navTxt').textContent = (d > 1000 ? (d / 1000).toFixed(1) + ' км' : Math.round(d) + ' м') + (ringIdx < mission.rings.length ? ` · ${Math.round(tg.y)} м ${dAlt > 15 ? '↑' : dAlt < -15 ? '↓' : '='}` : ' · полоса');
    $('#obj').textContent = ringIdx < mission.rings.length ? `${mission.name}: кольцо ${ringIdx + 1}/${mission.rings.length}` : (mission.finish === 'land' ? 'Посадка на полосу и полная остановка' : mission.name);
  } else { nav.hidden = true; $('#obj').textContent = mission ? mission.name : ''; }
  let w = null, amber = false;
  if (warnT > 0) { w = warnMsg; amber = true; }
  else if (st.crashed) w = 'АВАРИЯ: ' + st.crashed;
  else if (st.stall && !st.onGround) w = 'СВАЛИВАНИЕ — ОТДАЙТЕ ШТУРВАЛ';
  else if (!st.onGround && !st.gear && st.pos.y < 120 && st.vel.y < -1 && st.vel.length() < 65) { w = 'ВЫПУСТИТЕ ШАССИ'; amber = true; }
  else if (!st.onGround && st.pos.y < 60 && st.vel.y < -6) w = 'ЗЕМЛЯ! ТЯНИ!';
  const we = $('#warn'); we.hidden = !w; if (w) { we.textContent = w; we.classList.toggle('amber', amber); we.style.opacity = (performance.now() / 300 | 0) % 2 || amber ? 1 : .55; }
}

// ---------- цикл ----------
let last = performance.now(), acc = 0, frame = 0, qualityT = 0, qualityN = 0;
function resize() {
  renderer.setPixelRatio(pixelRatio); renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); setThrottleUI(st.thr);
}
addEventListener('resize', resize);
function loop(t) {
  const dt = Math.min(.05, (t - last) / 1000); last = t;
  if (state === 'fly') {
    keyInput(dt);
    acc += dt; let n = 0; while (acc >= 1 / 120 && n < 10) { physics(1 / 120); acc -= 1 / 120; n++; }
    missionTick(dt); warnT = Math.max(0, warnT - dt); updHud(dt);
    qualityT += dt; qualityN++;
    if (qualityT > 4) { const fps = qualityN / qualityT; qualityT = 0; qualityN = 0; if (fps < 30 && renderer.shadowMap.enabled) { renderer.shadowMap.enabled = false; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); } else if (fps < 30 && pixelRatio > 1) { pixelRatio = 1; resize(); } }
  }
  if (fire) { fire.userData.t += dt; fire.scale.setScalar(4 + fire.userData.t * 30); fire.material.opacity = Math.max(0, 1 - fire.userData.t / 2.5); }
  updCamera(state === 'fly' ? dt : 0); updModel(dt);
  if (state === 'fly' && view === 'cockpit' && (frame++ % 2 === 0)) drawInstruments();
  if (runwayLights) runwayLights.visible = Math.hypot(camera.position.x - AIR.x, camera.position.z - AIR.z) < 15000;
  audioTick();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

// ---------- запуск ----------
(async () => {
  resize(); setLoad(.05); await tick();
  buildPlane();
  await buildWorld();
  // начальная картинка за меню — самолёт на полосе
  mission = MISSIONS[0]; startMission(MISSIONS[0]); ringMeshes.forEach(r => r.visible = false);
  view = 'chase'; updCamera(0); view = 'cockpit';
  drawInstruments(); setLoad(1);
  $('#load').hidden = true; renderMenu(); show('menu'); state = 'menu';
  requestAnimationFrame(loop);
  if (location.search.includes('debug')) window.__sim = { st, input, setThrottleUI, MISSIONS, brief, fly, camera, renderer, set view(v) { view = v; } };
  if ('serviceWorker' in navigator && window.isSecureContext && !window.Capacitor && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
