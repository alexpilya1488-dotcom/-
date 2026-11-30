// мир режима «Десант»: местность, лес, тюрьма, коллизии, подкоп, стройка
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { scene, V3, clamp, R2, pbr, triMat, tex, audio, pick, fx, boom } from './core.js';

// ---------- раскладка (метры; север — −z) ----------
export const PR = { x0: -90, x1: 90, z0: -65, z1: 65, wallH: 5.2, wallT: .6, seg: 4 };
export const BLK = [{ name: 'Блок А', x0: -62, x1: -12, z0: -42, z1: -22 }, { name: 'Блок Б', x0: 12, x1: 62, z0: -42, z1: -22 }];
export const CELL = { w: 4, n: 12, depth: 6.4, h: 3.6 };   // камеры вдоль коридора с обеих сторон
export const FRIEND = { blk: 1, side: 'n', i: 8 };
export const LZ = new V3(-255, 0, -245);   // поляна с вертолётом
export const DZ = new V3(-330, 0, -150);   // рекомендуемая точка приземления
export const holes = [];   // проломы в земле и полу камер (подкоп)
const holeU = { value: Array.from({ length: 16 }, () => new THREE.Vector4(0, 0, 0, 0)) };
export function addHole(x, z, r) { holes.push({ x, z, r }); holeU.value[Math.min(15, holes.length - 1)].set(x, z, r, 1); }
function holeMat(m) {   // материал земли/пола с вырезом для подкопа
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => { prev && prev.call(m, sh, r); sh.uniforms.uHoles = holeU;
    if (!sh.vertexShader.includes('vWP')) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    const decl = sh.fragmentShader.includes('varying vec3 vWP') ? '' : 'varying vec3 vWP;';
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${decl}\nuniform vec4 uHoles[16];`).replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nfor (int i = 0; i < 16; i++) { vec4 h = uHoles[i]; if (h.w > .5 && distance(vWP.xz, h.xy) < h.z) discard; }');
  };
  const key = m.customProgramCacheKey?.() || ''; m.customProgramCacheKey = () => key + 'holes'; return m;
}

// ---------- коллизии: боксы по сетке ----------
export const cols = []; const grid = new Map(), GS = 8;
const gk = (i, j) => i * 100003 + j;
export function addCol(min, max, o = {}) {
  const c = { min: min.clone(), max: max.clone(), alive: true, ...o }; cols.push(c);
  for (let i = Math.floor(c.min.x / GS); i <= Math.floor(c.max.x / GS); i++) for (let j = Math.floor(c.min.z / GS); j <= Math.floor(c.max.z / GS); j++) { const k = gk(i, j); (grid.get(k) || grid.set(k, []).get(k)).push(c); }
  return c;
}
export function colsNear(x, z, r = 1) { const out = new Set(); for (let i = Math.floor((x - r) / GS); i <= Math.floor((x + r) / GS); i++) for (let j = Math.floor((z - r) / GS); j <= Math.floor((z + r) / GS); j++) for (const c of grid.get(gk(i, j)) || []) if (c.alive) out.add(c); return out; }
// капсула: вытолкнуть из боксов по горизонтали (если перекрываются по высоте)
export function collide(p, rad, h) {
  for (const c of colsNear(p.x, p.z, rad + .5)) {
    if (p.y + h < c.min.y || p.y > c.max.y - .35) continue;   // невысокие препятствия (ступень) перешагиваем
    const cx = clamp(p.x, c.min.x, c.max.x), cz = clamp(p.z, c.min.z, c.max.z), dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= rad * rad) continue;
    if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (rad - d) / d; p.x += dx * k; p.z += dz * k; }
    else { const ox = Math.min(p.x - c.min.x, c.max.x - p.x), oz = Math.min(p.z - c.min.z, c.max.z - p.z); if (ox < oz) p.x = p.x - c.min.x < c.max.x - p.x ? c.min.x - rad : c.max.x + rad; else p.z = p.z - c.min.z < c.max.z - p.z ? c.min.z - rad : c.max.z + rad; }
  }
}
// опора под ногами: крыши боксов (ящики, мешки), земля
export function groundAt(x, z, y = 99) { let g = hAt(x, z); const rp = BUILD.ramps.length ? rampAt(x, z, y) : null; if (rp !== null && rp > g) g = rp; for (const c of colsNear(x, z, .3)) if (x > c.min.x - .2 && x < c.max.x + .2 && z > c.min.z - .2 && z < c.max.z + .2 && c.max.y <= y + .45 && c.max.y > g) g = c.max.y; return g; }
// луч: ближайшее пересечение с боксами (seeThru — пропускать решётки для видимости и пуль)
const _inv = new V3();
export function rayCols(o, d, maxT, seeThru = true) {
  let best = maxT, hit = null, hitAx = 'y'; const steps = Math.ceil(maxT / GS) + 1, seen = new Set();
  for (let s = 0; s <= steps; s++) { const t = Math.min(maxT, s * GS), x = o.x + d.x * t, z = o.z + d.z * t;
    for (const c of colsNear(x, z, GS * .75)) { if (seen.has(c)) continue; seen.add(c); if (seeThru && c.bars) continue;
      let t0 = 0, t1 = best, ax0 = 'y'; for (const ax of ['x', 'y', 'z']) { const inv = 1 / (d[ax] || 1e-9); let a = (c.min[ax] - o[ax]) * inv, b = (c.max[ax] - o[ax]) * inv; if (a > b) [a, b] = [b, a]; if (a > t0) { t0 = a; ax0 = ax; } t1 = Math.min(t1, b); if (t0 > t1) break; }
      if (t0 <= t1 && t0 < best) { best = t0; hit = c; hitAx = ax0; } }
    if (hit && best < t) break; }
  if (!hit) return null; const n = new V3(); n[hitAx] = -Math.sign(d[hitAx]) || 1;
  return { t: best, c: hit, n };
}

// ---------- местность ----------
export function hAt(x, z) {
  const dp = Math.max(Math.abs(x) - 140, Math.abs(z) - 120, 0), k = clamp((dp - 40) / 180, 0, 1), dl = Math.hypot(x - LZ.x, z - LZ.z), kl = clamp((dl - 40) / 60, 0, 1);
  return k * kl * (6 * Math.sin(x * .0061 + 1.3) * Math.sin(z * .0047) + 3.5 * Math.sin(x * .013 + z * .009) + 1.4 * Math.sin(x * .041) * Math.cos(z * .037) + 4);
}
export let terrain = null;
function buildTerrain() {
  const S = 2600, N = 200, g = new THREE.PlaneGeometry(S, S, N, N).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, hAt(p.getX(i), p.getZ(i)));
  g.computeVertexNormals(); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 14, p.getZ(i) / 14);
  const m = holeMat(pbr('aerial_grass_rock', 1, { rough: 1, color: 0xa9ae98 }));
  terrain = new THREE.Mesh(g, m); terrain.receiveShadow = true; scene.add(terrain);
  // дальний пояс: размытая трава
  const far = new THREE.Mesh(new THREE.RingGeometry(1290, 9000, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5c6646, roughness: 1 })); far.position.y = -.3; scene.add(far);
}
// ---------- лес: ели и берёзы (инстансы) ----------
export const trees = [];
function buildForest() {
  const trunkG = new THREE.CylinderGeometry(.12, .3, 1, 7).translate(0, .5, 0), barkM = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 1 });
  const crown = []; for (let i = 0; i < 5; i++) { const c = new THREE.ConeGeometry(2.4 - i * .4, 2.6, 9, 1).translate(0, 2.6 + i * 1.55, 0), pos = c.attributes.position; for (let k = 0; k < pos.count; k++) { const r = .82 + Math.random() * .3; pos.setX(k, pos.getX(k) * r); pos.setZ(k, pos.getZ(k) * r); } crown.push(c); }
  const crownG = mergeGeometries(crown); crownG.computeVertexNormals(); const col = new Float32Array(crownG.attributes.position.count * 3), cc = new THREE.Color();
  for (let k = 0; k < col.length / 3; k++) { cc.setHSL(.27 + R2() * .03, .32 + R2() * .08, .13 + Math.random() * .06 + crownG.attributes.position.getY(k) * .005).convertSRGBToLinear(); col.set([cc.r, cc.g, cc.b], k * 3); }
  crownG.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const crownM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, flatShading: true });
  const spots = [];
  const okAt = (x, z) => !(Math.abs(x) < 125 && Math.abs(z) < 105) && Math.hypot(x - LZ.x, z - LZ.z) > 38 && !(Math.abs(x) < 9 && z > 60) && Math.hypot(x - DZ.x, z - DZ.z) > 70;
  for (let i = 0; i < 2600 && spots.length < 1500; i++) { const x = R2() * 1200, z = R2() * 1200; const belt = Math.sin(x * .004) * Math.cos(z * .005) + Math.sin((x + z) * .011) * .5; if (belt < -.15 && Math.abs(x) + Math.abs(z) > 300) continue; if (!okAt(x, z)) continue; spots.push([x, z]); }
  // опушки у тюрьмы: лес вплотную к северу — укрытие для подкопа
  for (let i = 0; i < 260; i++) { const x = R2() * 220, z = -112 - Math.random() * 130; if (okAt(x, z)) spots.push([x, z]); }
  for (let i = 0; i < 160; i++) { const x = -110 - Math.random() * 170, z = R2() * 200; if (okAt(x, z)) spots.push([x, z]); }
  const trunk = new THREE.InstancedMesh(trunkG, barkM, spots.length), cr = new THREE.InstancedMesh(crownG, crownM, spots.length), m = new THREE.Matrix4(), q = new THREE.Quaternion();
  spots.forEach(([x, z], i) => { const s = .8 + Math.random() * .7, y = hAt(x, z) - .1; q.setFromEuler(new THREE.Euler(0, Math.random() * 6, 0)); m.compose(new V3(x, y, z), q, new V3(1, 4.5 * s, 1)); trunk.setMatrixAt(i, m); m.compose(new V3(x, y, z), q, new V3(s, s * (1 + Math.random() * .25), s)); cr.setMatrixAt(i, m);
    trees.push({ x, z, r: .4 * s }); addCol(new V3(x - .3, y, z - .3), new V3(x + .3, y + 6, z + .3), { tree: true }); });
  for (const o of [trunk, cr]) { o.castShadow = true; o.receiveShadow = true; scene.add(o); }
  // кусты и камни
  const rockG = new THREE.DodecahedronGeometry(1, 1), rp = rockG.attributes.position; for (let k = 0; k < rp.count; k++) rp.setXYZ(k, rp.getX(k) * (1 + R2() * .18), rp.getY(k) * (.6 + R2() * .1), rp.getZ(k) * (1 + R2() * .18)); rockG.computeVertexNormals();
  const rocks = new THREE.InstancedMesh(rockG, new THREE.MeshStandardMaterial({ color: 0x7c776c, roughness: .95 }), 140);
  for (let i = 0; i < 140; i++) { let x, z; do { x = R2() * 700; z = R2() * 700; } while (!okAt(x, z)); const s = .3 + Math.random() * 1.1; m.compose(new V3(x, hAt(x, z), z), q.setFromEuler(new THREE.Euler(R2(), Math.random() * 6, R2())), new V3(s, s, s)); rocks.setMatrixAt(i, m); }
  rocks.castShadow = true; scene.add(rocks);
}

// ---------- тюрьма ----------
export const segs = [];   // разрушаемые сегменты стен (С4, РПГ)
export const cells = [];
let M = null;
const box = (w, h, d, x, y, z, mat, cast = true) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; scene.add(o); return o; };
function segWall(x0, x1, y0, y1, z0, z1, mat, o) { const c = solid(x0, x1, y0, y1, z0, z1, mat, { seg: true, ...o }); c.center = new V3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); segs.push(c); return c; }
function run(x0, x1, y0, y1, z0, z1, mat, o) {   // длинная стена кусками по 4 м — рушится по месту
  const lx = x1 - x0, lz = z1 - z0, n = Math.max(1, Math.round(Math.max(lx, lz) / 4));
  for (let i = 0; i < n; i++) lx >= lz ? segWall(x0 + lx * i / n, x0 + lx * (i + 1) / n, y0, y1, z0, z1, mat, o) : segWall(x0, x1, y0, y1, z0 + lz * i / n, z0 + lz * (i + 1) / n, mat, o);
}
function solid(x0, x1, y0, y1, z0, z1, mat, o = {}) { const m = box(x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, mat, o.cast ?? true); const c = addCol(new V3(x0, y0, z0), new V3(x1, y1, z1), { mesh: m, ...o }); m.userData.col = c; return c; }
function chainTex() { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.strokeStyle = 'rgba(190,195,200,1)'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, 32); x.lineTo(32, 0); x.lineTo(64, 32); x.lineTo(32, 64); x.closePath(); x.stroke(); x.beginPath(); x.moveTo(0, 0); x.lineTo(2, 2); x.stroke(); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; }
function wallLine(x0, z0, x1, z1, gap = null) {   // ограда из сегментов по 4 м с колючей проволокой
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.round(L / PR.seg), dx = (x1 - x0) / n, dz = (z1 - z0) / n, horiz = Math.abs(dz) < 1e-6, T = PR.wallT / 2;
  for (let i = 0; i < n; i++) { const ax = x0 + dx * i, az = z0 + dz * i, bx = ax + dx, bz = az + dz, mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (gap && Math.abs((horiz ? mx : mz) - gap) < 4.1) continue;
    const c = horiz ? solid(Math.min(ax, bx), Math.max(ax, bx), 0, PR.wallH, mz - T, mz + T, M.wall, { seg: true, hp: 220 }) : solid(mx - T, mx + T, 0, PR.wallH, Math.min(az, bz), Math.max(az, bz), M.wall, { seg: true, hp: 220 });
    c.center = new V3(mx, PR.wallH / 2, mz); c.horiz = horiz; segs.push(c);
    const cap = box(horiz ? PR.seg + .02 : .8, .18, horiz ? .8 : PR.seg + .02, mx, PR.wallH + .09, mz, M.conc); c.extra = [cap];
    for (let k = 0; k < 2; k++) { const post = box(.06, .9, .06, mx + (horiz ? (k - .5) * PR.seg : 0), PR.wallH + .6, mz + (horiz ? 0 : (k - .5) * PR.seg), M.steel, false); c.extra.push(post); }
    const coil = new THREE.Mesh(M.coilG, M.wire); coil.position.set(mx, PR.wallH + .55, mz); coil.rotation.y = horiz ? 0 : Math.PI / 2; scene.add(coil); c.extra.push(coil);
  }
}
function tower(x, z) {
  const k0 = scene.children.length;
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const leg = box(.25, 7, .25, x + a * 1.6, 3.5, z + b * 1.6, M.steel); }
  addCol(new V3(x - 1.9, 0, z - 1.9), new V3(x + 1.9, 2, z + 1.9), { tower: true, low: true });
  box(4.4, .25, 4.4, x, 7.1, z, M.conc); for (const [w, d, ox, oz] of [[4.4, .1, 0, 2.15], [4.4, .1, 0, -2.15], [.1, 4.4, 2.15, 0], [.1, 4.4, -2.15, 0]]) box(w, 1.1, d, x + ox, 7.75, z + oz, M.wall);
  box(4.9, .2, 4.9, x, 10.1, z, M.roof); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(.12, 1.9, .12, x + a * 2.1, 9.1, z + b * 2.1, M.steel);
  const lamp = box(.5, .4, .7, x + (x > 0 ? -2.2 : 2.2), 8.6, z + (z > 0 ? -2.2 : 2.2), M.steel); const lens = new THREE.Mesh(new THREE.CircleGeometry(.2, 16), new THREE.MeshStandardMaterial({ color: 0xfff6dd, emissive: 0xfff2cc, emissiveIntensity: 2 })); lens.position.set(0, 0, .36); lamp.add(lens); lamp.lookAt(0, 0, 0);
  // лестница на вышку
  for (let k = 0; k < 14; k++) box(.9, .05, .05, x + (x > 0 ? -1.9 : 1.9), .4 + k * .5, z, M.steel, false);
  const tg = new THREE.Group(); tg.position.set(x, 0, z); for (const o of scene.children.slice(k0)) { o.position.x -= x; o.position.z -= z; tg.add(o); } scene.add(tg);
  towers.push({ g: tg, x, z, hp: 200, dead: false, fall: 0, dir: new V3(R2(), 0, R2()).normalize(), col: cols[cols.length - 1] });
  return new V3(x, 7.2, z);
}
function cellBlock(B, bi) {
  const { x0, x1, z0, z1 } = B, H = 4.4, T = .4, cz0 = z0 + CELL.depth + T, cz1 = z1 - CELL.depth - T;   // коридор между рядами камер
  // наружные стены с высокими зарешеченными окнами; торцевые двери в коридор
  run(x0, x1, 0, H, z0, z0 + T, M.wallB, { blk: bi, hp: 150 }); run(x0, x1, 0, H, z1 - T, z1, M.wallB, { blk: bi, hp: 150 });
  for (const x of [x0, x1 - T]) { run(x, x + T, 0, H, z0, cz0, M.wallB, { blk: bi, hp: 150 }); run(x, x + T, 0, H, cz1, z1, M.wallB, { blk: bi, hp: 150 }); solid(x, x + T, 2.4, H, cz0, cz1, M.wallB, { blk: bi });
    const d = solid(x, x + T, 0, 2.4, cz0, cz1, M.door, { blk: bi, door: true, seg: true, hp: 100 }); d.center = new V3(x + T / 2, 1.2, (cz0 + cz1) / 2); segs.push(d); }
  box(x1 - x0 + .4, .35, z1 - z0 + .4, (x0 + x1) / 2, H + .17, (z0 + z1) / 2, M.roofB);
  addCol(new V3(x0, H, z0), new V3(x1, H + .4, z1), { roof: true });
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), M.floor); fl.position.set((x0 + x1) / 2, .04, (z0 + z1) / 2); fl.receiveShadow = true; scene.add(fl);
  for (let i = 0; i < 6; i++) { const L = new THREE.Mesh(new THREE.BoxGeometry(1.2, .06, .25), M.lamp); L.position.set(x0 + (i + .5) * (x1 - x0) / 6, H - .05, (cz0 + cz1) / 2); scene.add(L); }
  // камеры
  for (const side of ['n', 's']) for (let i = 0; i < CELL.n; i++) {
    const cx0 = x0 + 1 + i * CELL.w, cx1 = cx0 + CELL.w, za = side === 'n' ? z0 + T : cz1, zb = side === 'n' ? cz0 : z1 - T, zf = side === 'n' ? cz0 : cz1;
    segWall(cx0 - .12, cx0 + .12, 0, H, za, zb, M.wallC, { blk: bi, hp: 120 }); if (i === CELL.n - 1) segWall(cx1 - .12, cx1 + .12, 0, H, za, zb, M.wallC, { blk: bi, hp: 120 });
    const doorX = cx0 + CELL.w / 2; segWall(cx0 + .12, doorX - .7, 0, H, zf - .12, zf + .12, M.wallC, { blk: bi, hp: 120 }); segWall(doorX + .7, cx1 - .12, 0, H, zf - .12, zf + .12, M.wallC, { blk: bi, hp: 120 }); solid(doorX - .7, doorX + .7, 2.4, H, zf - .12, zf + .12, M.wallC, { blk: bi });
    // решётчатая дверь
    const bars = new THREE.Group(); for (let k = 0; k < 9; k++) { const b = new THREE.Mesh(M.barG, M.steel); b.position.set(-.6 + k * .15, 1.2, 0); bars.add(b); } for (const y of [.1, 1.2, 2.3]) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.4, .06, .06), M.steel); b.position.set(0, y, 0); bars.add(b); }
    bars.position.set(doorX, 0, zf); scene.add(bars); const bc = addCol(new V3(doorX - .7, 0, zf - .08), new V3(doorX + .7, 2.4, zf + .08), { bars: true, mesh: bars, seg: true, hp: 90, cellDoor: true }); bc.center = new V3(doorX, 1.2, zf); segs.push(bc);
    // нары, унитаз
    const bx = (cx0 + cx1) / 2 + .9, bz = side === 'n' ? za + 1.3 : zb - 1.3; box(.9, .45, 2, bx + .4, .45, (za + zb) / 2, M.bunk); box(.8, .12, 1.9, bx + .4, .74, (za + zb) / 2, M.mattress);
    box(.45, .45, .55, cx0 + .6, .23, side === 'n' ? za + .5 : zb - .5, M.steelL);
    const cell = { blk: bi, side, i, x0: cx0 + .12, x1: cx1 - .12, z0: Math.min(za, zb), z1: Math.max(za, zb), door: bc, center: new V3((cx0 + cx1) / 2, 0, (za + zb) / 2) }; cells.push(cell);
  }
}
function building(x0, x1, z0, z1, h, mat, roofMat, o = {}) {
  solid(x0, x1, 0, h, z0, z1, mat, o); box(x1 - x0 + .6, .3, z1 - z0 + .6, (x0 + x1) / 2, h + .15, (z0 + z1) / 2, roofMat);
  const winG = new THREE.BoxGeometry(1.4, 1.2, .08), wm = new THREE.MeshStandardMaterial({ color: 0x1d242c, roughness: .2, metalness: .5 });
  for (let f = 0; f < Math.floor(h / 3.3); f++) for (let x = x0 + 2; x < x1 - 1.5; x += 3.2) for (const z of [z0 - .04, z1 + .04]) { const w = new THREE.Mesh(winG, wm); w.position.set(x, 1.7 + f * 3.3, z); scene.add(w); }
}
export const guardPosts = [], towers = [], barrels = [];
function buildPrison() {
  const c = new THREE.Color();
  M = { wall: triMat('concrete_wall_006', .22, { color: 0xc8c4ba }), wallB: triMat('concrete_wall_006', .3, { color: 0xb6b2a8 }), wallC: triMat('concrete_wall_006', .35, { color: 0xd8d4cb, ns: .6 }),
    conc: triMat('concrete_floor_worn_001', .3), roof: triMat('rusty_corrugated_iron', .3, { metal: .3, rough: .7 }), roofB: triMat('concrete_floor_worn_001', .15, { color: 0x9a968e }),
    floor: holeMat(pbr('dirty_tiles', 1, { rough: .8 })), door: triMat('painted_metal_shutter', .4, { metal: .4, rough: .55 }), bunk: new THREE.MeshStandardMaterial({ color: 0x4a5058, metalness: .6, roughness: .5 }),
    mattress: new THREE.MeshStandardMaterial({ color: 0x6a6a5a, roughness: 1 }), steel: new THREE.MeshStandardMaterial({ color: 0x5e6266, metalness: .75, roughness: .45 }), steelL: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: .7, roughness: .3 }),
    wire: new THREE.MeshStandardMaterial({ color: 0x8e9296, metalness: .8, roughness: .4 }), lamp: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dd, emissiveIntensity: 3 }),
    barG: new THREE.CylinderGeometry(.018, .018, 2.4, 6), admin: triMat('concrete_wall_006', .3, { color: 0xd6cfc0 }), brick: triMat('wood_planks', .4, { color: 0x8a7a66 }) };
  M.floor.map.repeat.set(12, 4); M.floor.normalMap.repeat.set(12, 4);
  { const pts = []; for (let i = 0; i <= 160; i++) { const a = i / 160 * Math.PI * 2 * 18; pts.push(new V3(-PR.seg / 2 + PR.seg * i / 160, Math.sin(a) * .28, Math.cos(a) * .28)); } M.coilG = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 320, .012, 4); }
  // двор: асфальт
  const yard = new THREE.Mesh(new THREE.PlaneGeometry(PR.x1 - PR.x0, PR.z1 - PR.z0, 1, 1).rotateX(-Math.PI / 2), holeMat(pbr('asphalt_02', 1, { rough: .95, color: 0xb0aca4 }))); yard.material.map.repeat.set(14, 10); yard.material.normalMap.repeat.set(14, 10); yard.position.y = .03; yard.receiveShadow = true; scene.add(yard);
  // внешняя стена с воротами на юге
  wallLine(PR.x0, PR.z0, PR.x1, PR.z0); wallLine(PR.x1, PR.z1, PR.x0, PR.z1, 0); wallLine(PR.x0, PR.z1, PR.x0, PR.z0); wallLine(PR.x1, PR.z0, PR.x1, PR.z1);
  { const g = solid(-4, 4, 0, 4.6, PR.z1 - .25, PR.z1 + .25, M.door, { seg: true, hp: 260, gate: true }); g.center = new V3(0, 2.3, PR.z1); segs.push(g); box(.8, 6, .8, -4.4, 3, PR.z1, M.conc); box(.8, 6, .8, 4.4, 3, PR.z1, M.conc); box(9.6, .7, .8, 0, 6.2, PR.z1, M.conc); }
  for (const [x, z] of [[PR.x0 + 6, PR.z0 + 6], [PR.x1 - 6, PR.z0 + 6], [PR.x0 + 6, PR.z1 - 6], [PR.x1 - 6, PR.z1 - 6]]) guardPosts.push(tower(x, z));
  BLK.forEach(cellBlock);
  building(-25, 25, 22, 40, 7, M.admin, M.roofB); building(52, 82, 26, 52, 4.5, M.admin, M.roof, { barracks: true });
  building(10, 20, 60, 64, 3.2, M.admin, M.roof);   // КПП у ворот изнутри
  building(-12, -4, 70, 78, 3, M.admin, M.roof);   // будка охраны снаружи
  // прогулочный дворик: сетка-рабица
  const chain = new THREE.MeshStandardMaterial({ map: chainTex(), transparent: true, alphaTest: .4, side: THREE.DoubleSide, metalness: .6, roughness: .5 });
  const fence = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), m = new THREE.Mesh(new THREE.PlaneGeometry(L, 3.5), chain.clone()); m.material.map = chain.map.clone(); m.material.map.repeat.set(L / .5, 3.5 / .5); m.position.set((ax + bx) / 2, 1.75, (az + bz) / 2); m.rotation.y = Math.atan2(-(bz - az), bx - ax); scene.add(m);
    for (let t = 0; t <= L; t += 3) box(.07, 3.6, .07, ax + (bx - ax) * t / L, 1.8, az + (bz - az) * t / L, M.steel, false);
    addCol(new V3(Math.min(ax, bx) - .05, 0, Math.min(az, bz) - .05), new V3(Math.max(ax, bx) + .05, 3.5, Math.max(az, bz) + .05), { bars: true }); };
  fence(-50, -8, -10, -8); fence(-50, 12, -10, 12); fence(-50, -8, -50, 12); fence(-10, -8, -10, 4);
  // фонари во дворе
  for (const [x, z] of [[-30, 0], [30, 0], [0, -12], [0, 50], [-60, 50], [60, -55], [-75, -10], [75, 10]]) { box(.2, 9, .2, x, 4.5, z, M.steel); const h = box(1.2, .25, .5, x, 9, z, M.steel); const g = new THREE.Mesh(new THREE.PlaneGeometry(1, .4), M.lamp); g.rotation.x = Math.PI / 2; g.position.set(x, 8.86, z); scene.add(g); addCol(new V3(x - .15, 0, z - .15), new V3(x + .15, 9, z + .15)); }
  // машина охраны у КПП (ящики-заглушки — мешки и бочки)
  for (let i = 0; i < 8; i++) solid(-70 + i * 1.6, -68.6 + i * 1.6, 0, .9, 30, 31, triMat('wood_planks', .6), { low: true });
  { const red = new THREE.MeshStandardMaterial({ color: 0x8a1f16, roughness: .55, metalness: .5 }), band = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: .5, metalness: .6 });
    for (const [x, z] of [[48, 30], [49.2, 30.6], [48.4, 31.7], [-28, 46], [-27, 46.8], [70, -10], [-82, 30], [30, 58]]) { const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .9, 18), red); b.position.y = .45; g.add(b); for (const y of [.2, .7]) { const r = new THREE.Mesh(new THREE.TorusGeometry(.305, .015, 6, 24).rotateX(Math.PI / 2), band); r.position.y = y; g.add(r); }
      g.position.set(x, 0, z); g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); scene.add(g); const c = addCol(new V3(x - .3, 0, z - .3), new V3(x + .3, .9, z + .3), { barrel: true, mesh: g, hp: 30, low: true }); c.center = new V3(x, .5, z); barrels.push(c); } }
  // дорога от ворот на юг
  const road = new THREE.Mesh(new THREE.PlaneGeometry(9, 760).rotateX(-Math.PI / 2), pbr('asphalt_02', 1, { rough: .95, color: 0x9a968e })); road.material.map.repeat.set(1.5, 120); road.material.normalMap.repeat.set(1.5, 120); road.position.set(0, .05, PR.z1 + 380); road.receiveShadow = true; scene.add(road);
  // грунтовка к поляне с вертолётом
  const dirt = pbr('gravel_floor_03', 1, { rough: 1, color: 0xb8ad98 }); const path = new THREE.CatmullRomCurve3([new V3(-6, .06, PR.z1 + 30), new V3(-120, .06, 60), new V3(-150, .06, -120), new V3(LZ.x, .06, LZ.z)]);
  const pg = new THREE.TubeGeometry(path, 120, 2.2, 2, false); const pm = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), dirt);
  { const pts = path.getSpacedPoints(120), pos = [], uvs = [], idx = []; for (let i = 0; i < pts.length; i++) { const p = pts[i], t = path.getTangentAt(i / (pts.length - 1)), n = new V3(-t.z, 0, t.x).normalize(); for (const s of [-1, 1]) { const q = p.clone().addScaledVector(n, s * 2.4); pos.push(q.x, hAt(q.x, q.z) + .07, q.z); uvs.push(s * .5 + .5, i * .9); } if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); dirt.side = THREE.DoubleSide; const m = new THREE.Mesh(g, dirt); m.receiveShadow = true; scene.add(m); }
  // площадка вертолёта: «H»
  const pad = new THREE.Mesh(new THREE.CircleGeometry(11, 40).rotateX(-Math.PI / 2), pbr('gravel_floor_03', 1, { rough: 1, color: 0xa49a88 })); pad.material.map.repeat.set(4, 4); pad.position.set(LZ.x, hAt(LZ.x, LZ.z) + .06, LZ.z); scene.add(pad);
}

// ---------- подкоп ----------
export const TUN = { nodes: [], pits: [], meshes: [], face: null, dir: new V3(), active: false, len: 0, broke: null };
let tunM = null, woodM = null;
const TW = 1.35, TH = 1.7, PIT_R = 1.1, PIT_D = 2.1;
export function tunFloor(p) {   // высота пола и смещение от оси, если точка в подкопе (null — нет)
  let pitB = null, segB = null;
  for (const pit of TUN.pits) { const r = Math.hypot(p.x - pit.x, p.z - pit.z); if (r < PIT_R) { const y = hAt(pit.x, pit.z) - PIT_D * clamp(1 - (r - .25) / (PIT_R - .25), 0, 1); if (!pitB || y < pitB.y) pitB = { y, off: 0, seg: -1, pit }; } }
  const N = TUN.nodes; for (let i = 0; i < N.length - 1; i++) { const a = N[i], b = N[i + 1], ab = new V3().subVectors(b, a), L2 = ab.x * ab.x + ab.z * ab.z; if (L2 < 1e-6) continue;
    const t = clamp(((p.x - a.x) * ab.x + (p.z - a.z) * ab.z) / L2, 0, 1), cx = a.x + ab.x * t, cz = a.z + ab.z * t, off = Math.hypot(p.x - cx, p.z - cz);
    if (off < TW / 2 + .15) { const y = a.y + ab.y * t; if (Math.abs(y - p.y) < 1.4 && (!segB || off < segB.off)) segB = { y, off, seg: i, t, cx, cz }; } }
  if (pitB && segB && Math.abs(segB.y - p.y) < .8) return segB;   // в яме на уровне хода — пол хода
  return pitB || segB;
}
export function tunConstrain(p, prev) {   // внутри подкопа: держать между стенками, не дальше забоя
  const f = tunFloor(p); if (!f) { const q = tunFloor(prev); if (q) { p.x = prev.x; p.z = prev.z; return q; } return null; }
  if (f.seg >= 0 && f.off > TW / 2 - .3 && !TUN.pits.some(q => Math.hypot(p.x - q.x, p.z - q.z) < PIT_R - .2)) { const k = (TW / 2 - .3) / f.off; p.x = f.cx + (p.x - f.cx) * k; p.z = f.cz + (p.z - f.cz) * k; }
  return f;
}
function segMesh(a, b) {
  const d = new V3().subVectors(b, a), L = d.length(); if (L < .05) return null;
  const g = new THREE.Group(); g.position.copy(a).add(b).multiplyScalar(.5); g.lookAt(b.x, b.y, b.z);
  const shell = new THREE.Mesh(new THREE.BoxGeometry(TW, TH, L + .35), tunM); shell.position.y = TH / 2; shell.receiveShadow = true; g.add(shell);
  for (let s = -L / 2 + .4; s < L / 2; s += 1.4) { for (const x of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(.12, TH - .05, .12), woodM); post.position.set(x * (TW / 2 - .08), TH / 2, s); g.add(post); } const beam = new THREE.Mesh(new THREE.BoxGeometry(TW - .05, .12, .14), woodM); beam.position.set(0, TH - .08, s); g.add(beam); }
  scene.add(g); return g;
}
function pitMesh(x, z, up = false) {
  const g = new THREE.Group(), y0 = hAt(x, z); g.position.set(x, y0, z);
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(PIT_R, .35, PIT_D, 18, 1, true), tunM); cone.position.y = -PIT_D / 2; g.add(cone);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(.6, 14).rotateX(-Math.PI / 2), tunM); bottom.position.y = -PIT_D + .02; g.add(bottom);
  if (!up) { const mound = new THREE.Mesh(new THREE.SphereGeometry(1.5, 14, 8, 0, 6.3, 0, 1.2), new THREE.MeshStandardMaterial({ map: tex('coast_sand_01_diff', 2), color: 0x7a6248, roughness: 1 })); mound.scale.set(1.1, .25, .8); mound.position.set(1.9, -.05, .6); g.add(mound); g.userData.mound = mound; }
  scene.add(g); return g;
}
export function tunStart(p, yaw) {   // начать подкоп: яма у ног
  const x = p.x - Math.sin(yaw) * 1.4, z = p.z - Math.cos(yaw) * 1.4;
  TUN.active = true; addHole(x, z, PIT_R - .05); TUN.pits.push({ x, z, mesh: pitMesh(x, z) });
  TUN.nodes = [new V3(x, hAt(x, z) - PIT_D, z), new V3(x - Math.sin(yaw) * .6, hAt(x, z) - PIT_D, z - Math.cos(yaw) * .6)]; TUN.face = TUN.nodes[1]; TUN.dir.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  audio.play(pick('land1', 'land2'), { g: .9, pos: new V3(x, 0, z), ref: 6 });
}
let tunAcc = 0, lastSeg = null, scoopT = 0;
// копать в направлении взгляда (pitch — вверх/вниз), speed — м/с
export function tunDig(dt, yaw, pitch, speed, who) {
  if (!TUN.active) return null;
  const N = TUN.nodes, face = N[N.length - 1], base = N[N.length - 2];
  const want = new V3(-Math.sin(yaw), 0, -Math.cos(yaw));
  if (TUN.dir.dot(want) < .2) want.copy(TUN.dir);   // поворачивать не круче ~80°
  TUN.dir.lerp(want, Math.min(1, dt * 1.5)).setY(0).normalize(); want.copy(TUN.dir);
  const dy = clamp(pitch, -.45, .55); const step = speed * dt; face.addScaledVector(want, step * Math.cos(dy)); face.y += step * Math.sin(dy); if (pitch <= .3) face.y = Math.min(face.y, hAt(face.x, face.z) - TH - .15); face.y = Math.max(face.y, hAt(face.x, face.z) - 6);
  TUN.len += step; tunAcc += step; scoopT -= dt;
  if (scoopT <= 0) { scoopT = .75; audio.play(pick('land1', 'land2'), { g: .55, rate: .8 + Math.random() * .3, pos: face, ref: 5 }); audio.play(pick('walk1', 'walk2', 'walk3'), { g: .35, rate: .7, at: .25, pos: face, ref: 5 }); fx('dust', face.clone().add(new V3(0, .5, 0)), .6, 1.1, new V3(R2(), .3, R2()), 0x6a5540); }
  if (lastSeg) { scene.remove(lastSeg); lastSeg = null; }
  if (face.distanceTo(base) > 1.6) { const m = segMesh(base, face); TUN.meshes.push(m); N.push(face.clone()); lastSeg = null; }
  else lastSeg = segMesh(base, face);
  // выход на поверхность: потолок забоя выше земли (или пола камеры)
  const top = face.y + TH, g = hAt(face.x, face.z);
  if (top > g + .02 && pitch > .3 && (!TUN.broke || TUN.broke.distanceTo(face) > 3)) { TUN.broke = face.clone(); addHole(face.x, face.z, .75); TUN.pits.push({ x: face.x, z: face.z, up: true, mesh: pitMesh(face.x, face.z, true) }); audio.play('wooddrop', { g: 1, rate: .7, pos: face }); for (let i = 0; i < 8; i++) fx('dust', new V3(face.x, g + .3, face.z), 1, 1.6, new V3(R2() * 2, 1.5, R2() * 2), 0x8a7a64); return 'broke'; }
  return 'dig';
}

// ---------- стройка: сетка 2,2 м, этажи по 2,4 м — всё стыкуется ----------
export const GRID = 2.2, LH = 2.4;
export const BUILD = { kinds: [
  { id: 'wall', name: 'Стена', cost: 4, res: 'planks', grid: 'edge' },
  { id: 'door', name: 'Проём', cost: 3, res: 'planks', grid: 'edge' },
  { id: 'floor', name: 'Пол', cost: 4, res: 'planks', grid: 'cell' },
  { id: 'ramp', name: 'Пандус', cost: 5, res: 'planks', grid: 'cell' },
  { id: 'bags', name: 'Мешки', cost: 1, res: 'bags', size: [1.8, .9, .6] },
  { id: 'crate', name: 'Ящик', cost: 2, res: 'planks', size: [1, 1, 1] },
  { id: 'ladder', name: 'Лестница', cost: 1, res: 'ladder', size: [.6, 6, .12] }], placed: [], occ: new Map(), ramps: [] };
let ghost = null, woodB = null, woodD = null, steelB = null;
const plankWall = (g, w, h, x0 = -w / 2, y0 = 0, gapX = null) => { // доски вертикально, две поперечины, стойки по краям
  const n = Math.round(w / .22); for (let i = 0; i < n; i++) { const x = x0 + (i + .5) * w / n; if (gapX && x > gapX[0] && x < gapX[1] && y0 < 2.1) continue; const p = new THREE.Mesh(new THREE.BoxGeometry(w / n - .012, h, .05), i % 3 ? woodB : woodD); p.position.set(x, y0 + h / 2, 0); g.add(p); }
};
export function buildMesh(kind, ok = true, preview = false) {
  if (!woodB) { woodB = triMat('wood_planks', .9); woodD = triMat('wood_planks', .9, { color: 0xc9b8a0 }); steelB = new THREE.MeshStandardMaterial({ color: 0x5a5e62, metalness: .7, roughness: .5 }); }
  const g = new THREE.Group(), B = (w, h, d, x, y, z, m = woodB, rx = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.x = rx; g.add(o); return o; };
  if (kind === 'wall' || kind === 'door') { const W = GRID, gap = kind === 'door' ? [-.55, .55] : null;
    if (gap) { plankWall(g, W, LH - 2.1, -W / 2, 2.1); for (const [a, b] of [[-W / 2, -.55], [.55, W / 2]]) { const n = Math.round((b - a) / .22); for (let i = 0; i < n; i++) { const p = new THREE.Mesh(new THREE.BoxGeometry((b - a) / n - .012, 2.1, .05), i % 3 ? woodB : woodD); p.position.set(a + (i + .5) * (b - a) / n, 1.05, 0); g.add(p); } } B(.12, 2.12, .12, -.6, 1.06, 0, woodD); B(.12, 2.12, .12, .6, 1.06, 0, woodD); B(1.32, .12, .12, 0, 2.12, 0, woodD); }
    else plankWall(g, W, LH);
    for (const y of [.35, LH - .35]) B(W, .12, .06, 0, y, .055, woodD); for (const x of [-W / 2 + .05, W / 2 - .05]) B(.1, LH, .1, x, LH / 2, 0, woodD); }
  if (kind === 'floor') { for (let i = 0; i < 10; i++) B(GRID / 10 - .01, .06, GRID, -GRID / 2 + (i + .5) * GRID / 10, -.03, 0, i % 3 ? woodB : woodD); for (const z of [-GRID / 2 + .1, 0, GRID / 2 - .1]) B(GRID, .1, .1, 0, -.11, z, woodD); }
  if (kind === 'ramp') { const L = Math.hypot(GRID, LH), a = Math.atan2(LH, GRID); const r = new THREE.Group(); r.rotation.x = a; r.position.set(0, 0, GRID / 2); g.add(r);
    for (let i = 0; i < 12; i++) { const p = new THREE.Mesh(new THREE.BoxGeometry(GRID - .04, .05, L / 12 - .015), i % 3 ? woodB : woodD); p.position.set(0, .03, -(i + .5) * L / 12); r.add(p); }
    for (const x of [-GRID / 2 + .06, GRID / 2 - .06]) { const sgr = new THREE.Mesh(new THREE.BoxGeometry(.1, .18, L), woodD); sgr.position.set(x, -.06, -L / 2); r.add(sgr); } B(.1, LH, .1, -GRID / 2 + .06, LH / 2, -GRID / 2 + .06, woodD); B(.1, LH, .1, GRID / 2 - .06, LH / 2, -GRID / 2 + .06, woodD); }
  if (kind === 'bags') { const bm = new THREE.MeshStandardMaterial({ map: tex('terlenka_diff', 1), color: 0xa89a74, roughness: 1 }); for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - (r % 2); i++) { const b = new THREE.Mesh(new THREE.CapsuleGeometry(.14, .3, 4, 8).rotateZ(Math.PI / 2).scale(1, .75, 1.6), bm); b.position.set(-.66 + i * .44 + (r % 2) * .22, .14 + r * .28, 0); g.add(b); } }
  if (kind === 'ladder') { for (const x of [-.25, .25]) B(.06, 6, .08, x, 3, 0); for (let k = 0; k < 18; k++) { const r = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, .5, 6).rotateZ(Math.PI / 2), steelB); r.position.set(0, .3 + k * .32, 0); g.add(r); } }
  if (kind === 'crate') { B(1, 1, 1, 0, .5, 0); for (const y of [.05, .95]) B(1.02, .08, 1.02, 0, y, 0, woodD); }
  g.traverse(o => { if (o.isMesh) { o.castShadow = !preview; o.receiveShadow = true; if (preview) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = .5; o.material.depthWrite = false; o.material.emissive = new THREE.Color(ok ? 0x2a7a3a : 0x9a1a1a); } } });
  return g;
}
export function buildGhost(kind, pos, yaw, ok) { if (ghost && ghost.userData.kind !== kind + ok) { scene.remove(ghost); ghost = null; } if (!ghost) { ghost = buildMesh(kind, ok, true); ghost.userData.kind = kind + ok; scene.add(ghost); } ghost.position.copy(pos); ghost.rotation.y = yaw; ghost.visible = true; }
export function hideGhost() { if (ghost) ghost.visible = false; }
// куда встанет деталь: по точке прицела, направлению взгляда и уже построенному рядом
export function snapBuild(kind, aim, fwd, standY, extraYaw = 0) {
  const K = BUILD.kinds.find(k => k.id === kind);
  if (!K.grid) { const p = aim.clone(); p.x = Math.round(p.x * 4) / 4; p.z = Math.round(p.z * 4) / 4; p.y = groundAt(p.x, p.z, aim.y + .5); const yaw = Math.atan2(-fwd.x, -fwd.z) + extraYaw; return { pos: p, yaw, ok: canFree(kind, p) }; }
  const ix = Math.floor(aim.x / GRID), iz = Math.floor(aim.z / GRID), cx = (ix + .5) * GRID, cz = (iz + .5) * GRID;
  // основание: как у соседних построек (чтобы этажи совпадали), иначе — земля
  let base = null; for (const o of BUILD.placed) if (o.grid && Math.abs(o.ix - ix) <= 1 && Math.abs(o.iz - iz) <= 1) { base = o.base; break; }
  if (base === null) base = Math.round(Math.max(hAt(cx, cz), hAt(ix * GRID, iz * GRID), hAt((ix + 1) * GRID, (iz + 1) * GRID)) * 10) / 10;
  const minL = Math.max(0, Math.round((standY - base) / LH));
  let lvl = kind === 'floor' ? Math.round((aim.y - base) / LH) : Math.floor((aim.y - base + .2) / LH); lvl = clamp(Math.max(lvl, kind === 'floor' ? 0 : minL), 0, 4);
  const y = base + lvl * LH, ax = Math.abs(fwd.x) > Math.abs(fwd.z);
  let pos, yaw, key;
  if (K.grid === 'edge') { if (ax) { const e = aim.x / GRID - ix < .5 ? ix : ix + 1; pos = new V3(e * GRID, y, cz); yaw = Math.PI / 2; key = `x${e}:${iz}:${lvl}`; } else { const e = aim.z / GRID - iz < .5 ? iz : iz + 1; pos = new V3(cx, y, e * GRID); yaw = 0; key = `z${ix}:${e}:${lvl}`; } }
  else { pos = new V3(cx, y, cz); key = `c${kind === 'floor' ? 'f' : 'r'}${ix}:${iz}:${lvl}`;
    yaw = kind === 'ramp' ? (ax ? (fwd.x > 0 ? -Math.PI / 2 : Math.PI / 2) : (fwd.z > 0 ? Math.PI : 0)) + Math.round(extraYaw / (Math.PI / 2)) * Math.PI / 2 : 0; }
  let ok = !BUILD.occ.has(key);
  if (ok) { const hx = K.grid === 'edge' ? (ax ? .15 : GRID / 2 - .1) : GRID / 2 - .15, hz = K.grid === 'edge' ? (ax ? GRID / 2 - .1 : .15) : GRID / 2 - .15;
    for (const c of colsNear(pos.x, pos.z, GRID)) { if (c.built || c.tree && K.grid !== 'cell') continue; if (pos.x + hx > c.min.x && pos.x - hx < c.max.x && pos.z + hz > c.min.z && pos.z - hz < c.max.z && y + (kind === 'floor' ? .05 : LH - .1) > c.min.y && y + .1 < c.max.y) { ok = false; break; } } }
  return { pos, yaw, ok, key, ix, iz, lvl, base };
}
function canFree(kind, pos) { const s = BUILD.kinds.find(k => k.id === kind).size, r = Math.max(s[0], s[2]) / 2; for (const c of colsNear(pos.x, pos.z, r + .2)) { if (c.tree || kind === 'ladder') continue; if (pos.x + r * .7 > c.min.x && pos.x - r * .7 < c.max.x && pos.z + r * .7 > c.min.z && pos.z - r * .7 < c.max.z && pos.y < c.max.y - .1) return false; } return true; }
export function place(kind, sn) {
  const { pos, yaw } = sn, g = buildMesh(kind); g.position.copy(pos); g.rotation.y = yaw; scene.add(g);
  const o = { kind, mesh: g, pos: pos.clone(), yaw, cols: [], grid: !!sn.key, ix: sn.ix, iz: sn.iz, lvl: sn.lvl, base: sn.base, key: sn.key };
  const col = (x0, x1, y0, y1, z0, z1, low = false) => { const c = addCol(new V3(x0, y0, z0), new V3(x1, y1, z1), { built: true, mesh: g, low, hp: 70, piece: o }); o.cols.push(c); return c; };
  const H = GRID / 2, T = .11, y = pos.y, ax = Math.abs(Math.sin(yaw)) > .5;
  if (kind === 'wall') ax ? col(pos.x - T, pos.x + T, y, y + LH, pos.z - H, pos.z + H) : col(pos.x - H, pos.x + H, y, y + LH, pos.z - T, pos.z + T);
  if (kind === 'door') { for (const [a, b] of [[-H, -.55], [.55, H]]) ax ? col(pos.x - T, pos.x + T, y, y + LH, pos.z + a, pos.z + b) : col(pos.x + a, pos.x + b, y, y + LH, pos.z - T, pos.z + T); ax ? col(pos.x - T, pos.x + T, y + 2.1, y + LH, pos.z - .55, pos.z + .55) : col(pos.x - .55, pos.x + .55, y + 2.1, y + LH, pos.z - T, pos.z + T); }
  if (kind === 'floor') col(pos.x - H, pos.x + H, y - .14, y + .02, pos.z - H, pos.z + H, true);
  if (kind === 'ramp') { o.dir = new V3(-Math.sin(yaw), 0, -Math.cos(yaw)); BUILD.ramps.push(o); }
  if (kind === 'bags' || kind === 'crate') { const s = BUILD.kinds.find(k => k.id === kind).size, c = Math.abs(Math.cos(yaw)), sn2 = Math.abs(Math.sin(yaw)), hx = (s[0] * c + s[2] * sn2) / 2, hz = (s[0] * sn2 + s[2] * c) / 2; col(pos.x - hx, pos.x + hx, y, y + s[1], pos.z - hz, pos.z + hz, true); }
  if (o.key) BUILD.occ.set(o.key, o);
  BUILD.placed.push(o); audio.play(kind === 'bags' ? pick('land1', 'land2') : 'wooddrop', { g: .8, pos, ref: 6 }); audio.play('lever2', { g: .4, rate: .8, at: .2, pos, ref: 6 });
  return o;
}
// высота пандуса под ногами
export function rampAt(x, z, y) { let best = null; for (const r of BUILD.ramps) { if (r.dead) continue; const dx = x - r.pos.x, dz = z - r.pos.z, u = dx * r.dir.x + dz * r.dir.z, v = Math.abs(dx * r.dir.z - dz * r.dir.x); if (Math.abs(u) > GRID / 2 || v > GRID / 2) continue; const h = r.pos.y + (u / GRID + .5) * LH; if (h <= y + .7 && (best === null || h > best)) best = h; } return best; }

// ---------- разрушения ----------
const decG = new THREE.CircleGeometry(1, 12), holeTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(10,8,6,1)'); g.addColorStop(.35, 'rgba(30,26,22,.9)'); g.addColorStop(.6, 'rgba(70,64,56,.5)'); g.addColorStop(1, 'rgba(90,84,76,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); for (let i = 0; i < 6; i++) { x.strokeStyle = 'rgba(20,18,16,.6)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(32, 32); let a = Math.random() * 6.3, px = 32, py = 32; for (let k = 0; k < 5; k++) { a += (Math.random() - .5) * .8; px += Math.cos(a) * 5; py += Math.sin(a) * 5; x.lineTo(px, py); } x.stroke(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const decals = { hole: new THREE.InstancedMesh(decG, new THREE.MeshStandardMaterial({ map: holeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 1 }), 700), scorch: new THREE.InstancedMesh(decG, new THREE.MeshStandardMaterial({ map: holeTex, transparent: true, opacity: .85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 1, color: 0x9a9088 }), 160), i: { hole: 0, scorch: 0 } };
for (const k of ['hole', 'scorch']) { decals[k].count = 0; decals[k].frustumCulled = false; decals[k].renderOrder = 3; }
const _dq = new THREE.Quaternion(), _dm = new THREE.Matrix4(), _z = new V3(0, 0, 1);
export function decal(p, n, size, kind = 'hole') {
  const im = decals[kind]; if (!im.parent) scene.add(im); const i = decals.i[kind]++ % im.instanceMatrix.count; im.count = Math.min(im.instanceMatrix.count, im.count + 1);
  _dq.setFromUnitVectors(_z, n).multiply(new THREE.Quaternion().setFromAxisAngle(_z, Math.random() * 6.3)); _dm.compose(p.clone().addScaledVector(n, .015), _dq, new V3(size, size, size)); im.setMatrixAt(i, _dm); im.instanceMatrix.needsUpdate = true;
}
// обломки: куски стены с простой физикой
const chunks = [], chunkG = new THREE.DodecahedronGeometry(.5, 0), slabG = new THREE.BoxGeometry(1, 1, 1);
export function spawnChunks(c, from, n, mat) {
  const sz = new V3().subVectors(c.max, c.min);
  for (let i = 0; i < n; i++) { const m = new THREE.Mesh(Math.random() < .55 ? slabG : chunkG, mat); const s = .18 + Math.random() * .45; m.scale.set(s * (.8 + Math.random()), s * (.5 + Math.random() * .6), s * (.8 + Math.random()));
    m.position.set(c.min.x + Math.random() * sz.x, c.min.y + Math.random() * sz.y, c.min.z + Math.random() * sz.z); m.rotation.set(R2() * 3, R2() * 3, R2() * 3); m.castShadow = true; m.receiveShadow = true; scene.add(m);
    const v = m.position.clone().sub(from); v.y = Math.max(v.y, 0); v.normalize().multiplyScalar(4 + Math.random() * 9).add(new V3(R2() * 2, 2 + Math.random() * 4, R2() * 2));
    chunks.push({ m, v, w: new V3(R2() * 8, R2() * 8, R2() * 8), rest: false }); }
  while (chunks.length > 420) { const o = chunks.shift(); scene.remove(o.m); }
}
export function updDebris(dt) {
  for (const k of chunks) { if (k.rest) continue; k.v.y -= 9.81 * dt; k.m.position.addScaledVector(k.v, dt); k.m.rotation.x += k.w.x * dt; k.m.rotation.y += k.w.y * dt; k.m.rotation.z += k.w.z * dt;
    const g = hAt(k.m.position.x, k.m.position.z) + k.m.scale.y * .35; if (k.m.position.y < g) { k.m.position.y = g; if (Math.abs(k.v.y) > 1.5) { k.v.y = -k.v.y * .3; k.v.x *= .6; k.v.z *= .6; k.w.multiplyScalar(.5); if (Math.random() < .25) audio.play(pick('metal1', 'wooddrop'), { g: .15, rate: .6 + Math.random() * .3, pos: k.m.position, ref: 5 }); } else { k.rest = true; } } }
  for (const t of towers) if (t.dead && t.fall < 1) { t.fall = Math.min(1, t.fall + dt * (.4 + t.fall * 1.6)); const a = t.fall * t.fall * 1.45; t.g.rotation.set(t.dir.z * a, 0, -t.dir.x * a); if (t.fall >= 1) { audio.play('rumble', { g: 1, rate: .9, pos: new V3(t.x, 0, t.z), ref: 30 }); for (let i = 0; i < 10; i++) fx('dust', new V3(t.x + t.dir.x * 6, .5, t.z + t.dir.z * 6), 4, 4, new V3(R2() * 4, 1, R2() * 4), 0xa69e90); } }
}
function destroySeg(c, from) {
  if (c.piece) { for (const k of c.piece.cols) k.alive = false; c.piece.dead = true; if (c.piece.key) BUILD.occ.delete(c.piece.key); }
  c.alive = false; if (c.mesh) c.mesh.visible = false; for (const e of c.extra || []) e.visible = false;
  const ctr = new V3().addVectors(c.min, c.max).multiplyScalar(.5), vol = (c.max.x - c.min.x) * (c.max.y - c.min.y) * (c.max.z - c.min.z);
  const mat = c.built ? triMat('wood_planks', .8) : c.bars ? M.steel : c.door || c.gate ? M.door : c.mesh?.material || M.conc;
  spawnChunks(c, from, clamp(Math.round(vol * (c.bars ? .5 : 2.2)), 5, 26), mat);
  if (!c.bars && !c.built && !c.barrel) { const rub = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 1), M.conc); rub.scale.set((c.max.x - c.min.x) * .55 + .5, .35, (c.max.z - c.min.z) * .55 + .5); rub.position.set(ctr.x, .1, ctr.z); rub.castShadow = true; rub.receiveShadow = true; scene.add(rub); }
  for (let i = 0; i < 8; i++) fx('dust', ctr.clone().add(new V3(R2(), Math.random() * 2, R2())), 3.2, 4.5, new V3(R2() * 3, 1, R2() * 3), 0xa69e90);
  audio.play(c.bars ? 'metaldrop' : 'rumble', { g: .9, rate: c.bars ? .6 : 1.2, pos: ctr, ref: 15 });
}
// урон по площади: power — сила, R — радиус; стены трескаются и рушатся, вышки падают, бочки взрываются
export function damageArea(p, R, power) {
  const out = { towers: [], barrels: [] };
  for (const c of [...colsNear(p.x, p.z, R + 3)]) { if (!c.alive || !(c.seg || c.built || c.barrel)) continue;
    const cp = new V3(clamp(p.x, c.min.x, c.max.x), clamp(p.y, c.min.y, c.max.y), clamp(p.z, c.min.z, c.max.z)), d = p.distanceTo(cp); if (d > R) continue;
    const dmg = power * (1 - d / R) * (c.built ? 2 : 1); c.hp = (c.hp ?? 100) - dmg;
    if (c.hp <= 0) { if (c.barrel) { c.alive = false; c.mesh.visible = false; out.barrels.push(c); } else destroySeg(c, p); }
    else if (dmg > 12 && !c.bars) { const n = new V3().subVectors(p, cp); n.y = 0; if (n.lengthSq() < 1e-4) n.set(1, 0, 0); n.normalize(); n.set(Math.abs(n.x) > Math.abs(n.z) ? Math.sign(n.x) : 0, 0, Math.abs(n.x) > Math.abs(n.z) ? 0 : Math.sign(n.z)); decal(cp, n, .4 + dmg / 120, 'scorch'); spawnChunks({ min: cp.clone().addScalar(-.3), max: cp.clone().addScalar(.3) }, p, 3, c.mesh?.material || M.conc); } }
  for (const t of towers) { if (t.dead) continue; const d = Math.hypot(p.x - t.x, p.z - t.z); if (d < R + 2.2 && p.y < 9) { t.hp -= power * (1 - Math.min(1, d / (R + 2.2))); if (t.hp <= 0) { t.dead = true; t.dir.set(t.x - p.x, 0, t.z - p.z).normalize(); if (t.col) t.col.alive = false; out.towers.push(t); audio.play('metaldrop', { g: 1, rate: .5, pos: new V3(t.x, 4, t.z), ref: 25 }); } } }
  if (p.y < hAt(p.x, p.z) + 1.2) decal(new V3(p.x, hAt(p.x, p.z) + .06, p.z), new V3(0, 1, 0), 1 + power / 120, 'scorch');
  return out;
}
export function breach(p, R) { return damageArea(p, R, 400); }
// пролом: стена делится на куски вокруг дыры (слева, справа, снизу, сверху) — в дыру видно и можно стрелять
export function punchHole(c, p, w, h) {
  if (!c || !c.alive || c.bars || c.barrel || c.built || !c.seg) return false;
  const ex = c.max.x - c.min.x, ez = c.max.z - c.min.z, alongX = ex >= ez, thin = Math.min(ex, ez); if (thin > 1.2) return false;
  const u0 = alongX ? c.min.x : c.min.z, u1 = alongX ? c.max.x : c.max.z, v0 = c.min.y, v1 = c.max.y;
  const uc = clamp(alongX ? p.x : p.z, u0, u1), vc = clamp(p.y, v0, v1), a = Math.max(u0, uc - w / 2), b = Math.min(u1, uc + w / 2), lo = Math.max(v0, vc - h / 2), hi = Math.min(v1, vc + h / 2);
  const mat = c.mesh?.material || M.conc, flags = { seg: true, hp: c.hp, blk: c.blk, door: c.door, gate: c.gate, cellDoor: c.cellDoor, holed: true };
  const piece = (pu0, pu1, pv0, pv1) => { if (pu1 - pu0 < .08 || pv1 - pv0 < .08) return; const n = alongX ? solid(pu0, pu1, pv0, pv1, c.min.z, c.max.z, mat, flags) : solid(c.min.x, c.max.x, pv0, pv1, pu0, pu1, mat, flags); n.center = new V3().addVectors(n.min, n.max).multiplyScalar(.5); segs.push(n); };
  piece(u0, a, v0, v1); piece(b, u1, v0, v1); piece(a, b, v0, lo); piece(a, b, hi, v1);
  c.alive = false; if (c.mesh) c.mesh.visible = false;
  // рваный край: подпалины по обе стороны, куски, пыль
  const ctr = alongX ? new V3((a + b) / 2, (lo + hi) / 2, (c.min.z + c.max.z) / 2) : new V3((c.min.x + c.max.x) / 2, (lo + hi) / 2, (a + b) / 2);
  for (const sgn of [-1, 1]) { const n = alongX ? new V3(0, 0, sgn) : new V3(sgn, 0, 0), off = n.clone().multiplyScalar(thin / 2);
    for (let i = 0; i < 7; i++) { const ang = i / 7 * Math.PI * 2, rr = Math.max(w, h) * .55; const q = ctr.clone().add(off); if (alongX) { q.x += Math.cos(ang) * rr * w / Math.max(w, h); } else q.z += Math.cos(ang) * rr * w / Math.max(w, h); q.y += Math.sin(ang) * rr * h / Math.max(w, h); if (q.y > v0 + .05 && q.y < v1 - .05) decal(q, n, .22 + Math.random() * .2, 'scorch'); } }
  spawnChunks({ min: ctr.clone().addScalar(-Math.min(w, h) / 2), max: ctr.clone().addScalar(Math.min(w, h) / 2) }, p, Math.round(4 + w * h * 6), mat);
  for (let i = 0; i < 5; i++) fx('dust', ctr.clone().add(new V3(R2() * .4, R2() * .4, R2() * .4)), 1.6, 3, new V3(R2() * 2, .6, R2() * 2), 0xa69e90);
  audio.play('rumble', { g: .5, rate: 1.4, pos: ctr, ref: 10 });
  return true;
}

export function buildWorld() { buildTerrain(); buildPrison(); buildForest();
  tunM = new THREE.MeshStandardMaterial({ map: tex('coast_sand_01_diff', 1), normalMap: tex('coast_sand_01_nor', 1, false), color: 0x6e5842, roughness: 1, side: THREE.BackSide, envMapIntensity: .05 });
  woodM = triMat('wood_planks', .9, { color: 0x9a8064 }); }
export const friendCell = () => cells.find(c => c.blk === FRIEND.blk && c.side === FRIEND.side && c.i === FRIEND.i);
export function inCell(p) { return cells.find(c => p.x > c.x0 && p.x < c.x1 && p.z > c.z0 && p.z < c.z1); }
export function inPrison(p) { return p.x > PR.x0 && p.x < PR.x1 && p.z > PR.z0 && p.z < PR.z1; }
