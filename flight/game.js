import { THREE, V3, clamp, D2R, store, tick, setLoad, rnd, renderer, scene, camera, canvasTex, sunDir, sky, sun, riverDist, RIVER_W, ROADS, AIR, RWY_DIR, RWY_LEN, RWY_YAW, rw, hitBuilding, buildWorld, getRunwayLights, updateTreeShadows, sunGlow, hemi, nightU, D2R as _D2R, BUILDINGS } from './world.js';
import { plane, parts, buildPlane, drawInstruments, physics, AC, st, input, setCrashHandler } from './plane.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { buildPickup, buildAK as buildAKModel, buildIgla, iglaLamp, buildMissile, buildGeran, buildGeranJet, buildFpv, buildInterceptor, buildRoofPost, carGeometries, buildSoldier, buildRaider, buildVasilek, buildLaunchSite, buildSVD, buildRPG, buildAGS, buildGrenade, buildDocs, buildCache, buildGarage } from './models.js';

const $ = s => document.querySelector(s);
const ov = $('#ov'), o2 = ov.getContext('2d');
let SW = innerWidth, SH = innerHeight, pixelRatio = Math.min(devicePixelRatio || 1, 1.5);
const Y = new V3(0, 1, 0);
const R2 = () => Math.random() - .5;
const fwdOf = yaw => new V3(-Math.sin(yaw), 0, -Math.cos(yaw));

// ---------- общие текстуры и эффекты ----------
const ringTex = canvasTex(128, 128, (x, w) => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(.72, 'rgba(255,255,255,0)'); g.addColorStop(.86, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
let shake = 0;
const puffTex = canvasTex(64, 64, (x, w) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(.4, '#ffffffaa'); g.addColorStop(1, '#ffffff00'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
const fireTex = canvasTex(64, 64, (x, w) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fffbe0'); g.addColorStop(.25, '#ffcf60'); g.addColorStop(.55, '#ff6a20cc'); g.addColorStop(1, '#40100000'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
const FX = [], _fxc = new V3(), plumes = [];
const fireMat = { color: new THREE.Color(1, 1, 1) };   // общий множитель яркости огня
function fx(kind, pos, size, life, vel = null, color = null) {
  const add = kind === 'fire' || kind === 'spark' || kind === 'flash' || kind === 'ring';
  const m = new THREE.SpriteMaterial({ map: kind === 'ring' ? ringTex : add ? fireTex : puffTex, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, color: color ?? (kind === 'smoke' ? 0x4a4a4a : kind === 'dust' ? 0x9a8a70 : kind === 'debris' ? 0x1e1a16 : kind === 'ring' ? 0xfff0d8 : 0xffffff), opacity: kind === 'smoke' ? .75 : 1 });
  if (add) m.color.multiplyScalar(fireMat.color.r);
  const s = new THREE.Sprite(m); s.position.copy(pos); s.scale.setScalar(size); scene.add(s); if (kind === 'bsmoke') { m.rotation = Math.random() * 6; }
  FX.push({ p: pos.clone(), spin: R2() * .6, s, kind, life, max: life, size, vel: vel || new V3(0, kind === 'smoke' ? 3 : 0, 0), grow: kind === 'smoke' ? 2.2 : kind === 'fire' ? 1.8 : kind === 'ring' ? 14 : kind === 'debris' ? 0 : 1 });
}
function updFx(dt) {
  for (let i = plumes.length - 1; i >= 0; i--) { const q = plumes[i]; q.t -= dt; q.acc += dt; if (q.t <= 0) { plumes.splice(i, 1); continue; }   // гриб: столб дыма поднимается из очага
    while (q.acc > .07) { q.acc -= .07; fx('bsmoke', q.p.clone().add(new V3(R2() * 2 * q.k, Math.random() * 2, R2() * 2 * q.k)), (2.6 + Math.random() * 2) * q.k, 9 + Math.random() * 6, new V3(R2() * 2, 7 + Math.random() * 5, R2() * 2)); } }
  for (let i = FX.length - 1; i >= 0; i--) {
    const f = FX[i]; f.life -= dt;
    if (f.life <= 0) { scene.remove(f.s); f.s.material.dispose(); FX.splice(i, 1); continue; }
    const k = 1 - f.life / f.max; f.p.addScaledVector(f.vel, dt);
    if (f.kind === 'bsmoke') {   // чёрный дым: тормозится воздухом, всплывает, сносится ветром, светлеет и расплывается
      f.vel.multiplyScalar(Math.max(0, 1 - dt * 1.5)); f.vel.y += dt * 2.6 * (1 - k); f.vel.addScaledVector(OP.wind, dt * .4);
      f.s.material.rotation += f.spin * dt; f.s.material.color.setRGB(.07 + k * .2, .066 + k * .19, .062 + k * .18);
    }
    if (f.kind === 'spark' || f.kind === 'debris') f.vel.y -= 9.8 * dt;
    if (f.kind === 'debris') { f.vel.multiplyScalar(1 - dt * .6); if (f.s.position.y < .2) { f.s.position.y = .2; f.vel.set(0, 0, 0); } else if (Math.random() < dt * 14) fx('smoke', f.s.position.clone(), 1.1, 1.4, new V3(0, .6, 0), 0x3a3632); }
    const sc = f.size * (f.kind === 'bsmoke' ? 1 + 3.4 * Math.sqrt(k) : 1 + k * f.grow); f.s.scale.setScalar(sc);
    const tc = _fxc.copy(camera.position).sub(f.p), dc = tc.length(); f.s.position.copy(f.p).addScaledVector(tc, Math.min(sc * .38, dc * .3) / Math.max(dc, .001));   // спрайт ближе к камере — не режется стенами
    f.s.material.opacity = f.kind === 'bsmoke' ? (k < .06 ? k / .06 * .9 : .9 * Math.pow(1 - k, 1.4)) : f.kind === 'smoke' ? .7 * (1 - k) : f.kind === 'dust' ? .6 * (1 - k) : f.kind === 'ring' ? .55 * (1 - k) : f.kind === 'debris' ? 1 : (1 - k * k);
  }
}
const flashLight = new THREE.PointLight(0xffa050, 0, 320, 1.4); scene.add(flashLight); let flashT = 0;
const muzzleLight = new THREE.PointLight(0xffb060, 0, 14, 2); scene.add(muzzleLight);
function explosion(pos, big = 1) {
  const k = big, R = (a) => (Math.random() - .5) * a;
  fx('flash', pos, 11 * k, .2); fx('flash', pos, 5 * k, .45);
  fx('ring', pos.clone(), 3 * k, .38);   // ударная волна
  for (let i = 0; i < 8 + k * 7; i++) fx('fire', pos.clone().add(new V3(R(4 * k), R(3 * k) + k, R(4 * k))), (3.5 + Math.random() * 4) * k, .55 + Math.random() * .7, new V3(R(14 * k), Math.random() * 9 * k, R(14 * k)));
  for (let i = 0; i < 10 + k * 8; i++) { const dir = new V3(R(2), Math.random() * .8, R(2)).normalize(); fx('bsmoke', pos.clone().addScaledVector(dir, Math.random() * 2 * k), (3 + Math.random() * 3) * k, 7 + Math.random() * 6, dir.multiplyScalar(6 + Math.random() * 9 * k)); }
  plumes.push({ p: pos.clone(), t: 1.6 + k, acc: 0, k: clamp(k, .5, 2.5) });
  for (let i = 0; i < 14 + k * 8; i++) fx('spark', pos.clone(), .7, .9 + Math.random() * .8, new V3(R(70), Math.random() * 45, R(70)));
  for (let i = 0; i < 6 + k * 8; i++) fx('debris', pos.clone(), .35 + Math.random() * .5, 2.2 + Math.random() * 1.5, new V3(R(34 * k), 8 + Math.random() * 22 * k, R(34 * k)));
  if (pos.y < 8) for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; fx('dust', pos.clone().setY(.6), 4 * k, 2.6, new V3(Math.cos(a) * 16 * k, .6, Math.sin(a) * 16 * k)); }
  flashLight.position.copy(pos); flashLight.intensity = 1400 * k; flashT = .38;
  const d = pos.distanceTo(camera.position); shake = Math.max(shake, clamp(k * 1.4 * (1 - d / 700), 0, 2));
  sfx.boom(pos, k);
}
const columns = [];
function smokeColumn(pos) { columns.push({ pos: pos.clone(), t: 70, acc: 0 }); }
function updColumns(dt) {
  for (let i = columns.length - 1; i >= 0; i--) {
    const c = columns[i]; c.t -= dt; c.acc += dt; if (c.t <= 0) { columns.splice(i, 1); continue; }
    if (c.acc > .35) { c.acc = 0; fx('smoke', c.pos.clone().add(new V3((Math.random() - .5) * 8, 0, (Math.random() - .5) * 8)), 9, 9, new V3(2 + Math.random(), 6 + Math.random() * 3, (Math.random() - .5)), 0x2e2e2e); if (Math.random() < .5) fx('fire', c.pos.clone().add(new V3((Math.random() - .5) * 6, 1, (Math.random() - .5) * 6)), 5, .7, new V3(0, 4, 0)); }
  }
}

// ---------- машины на дорогах ----------
let carMesh = null; const cars = [], carMeshes = [];
function buildCars() {
  const G = carGeometries(), kinds = [['sedan', .58], ['hatch', .27], ['van', .15]];
  const COLS = [0xe8e8e8, 0x1a1a1a, 0x8a8f96, 0xb02020, 0x1e3a6a, 0xd8c8a0, 0x2e5a3a, 0xf0f0f0, 0x3a3a40, 0xc9a34a, 0x6a7a8a, 0x5a2a2a];
  for (const road of ROADS) {
    const n = road.kind === 'ring' ? Math.round(road.r * Math.PI * 2 / 140) : 70;
    for (let i = 0; i < n; i++) {
      const dir = i % 2 ? 1 : -1, lane = (road.kind === 'ring' ? road.w : 38) * (rnd() < .5 ? .14 : .32) * dir, r = rnd();
      const kind = r < kinds[0][1] ? 0 : r < kinds[0][1] + kinds[1][1] ? 1 : 2;
      cars.push({ road, dir, lane, kind, p: road.kind === 'ring' ? rnd() * Math.PI * 2 : rnd() * road.len, v: 14 + rnd() * 12, col: kind === 2 ? (rnd() < .6 ? 0xf0f0f0 : COLS[(rnd() * COLS.length) | 0]) : COLS[(rnd() * COLS.length) | 0], x: 0, z: 0, yaw: 0 });
    }
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .28, metalness: .55, envMapIntensity: 1.1 });
  kinds.forEach(([k], ki) => { const list = cars.filter(c => c.kind === ki), m = new THREE.InstancedMesh(G[k], mat, list.length);
    const c3 = new THREE.Color(); list.forEach((c, i) => { c.mesh = m; c.idx = i; m.setColorAt(i, c3.setHex(c.col)); });
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); carMeshes.push(m); });
  carMesh = new THREE.Group();   // для тепловизора: все машины разом
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s1 = new V3(1, 1, 1), _p = new V3();
function updCars(dt) {
  if (!carMeshes.length) return;
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i], r = c.road; let x, z, yaw;
    if (r.kind === 'ring') {
      c.p += c.dir * c.v / r.r * dt; const rr = r.r + c.lane; x = Math.cos(c.p) * rr; z = Math.sin(c.p) * rr;
      const tx = -Math.sin(c.p) * c.dir, tz = Math.cos(c.p) * c.dir; yaw = Math.atan2(-tx, -tz);
    } else {
      c.p += c.dir * c.v * dt; if (c.p > r.len) c.p -= r.len; if (c.p < 0) c.p += r.len;
      const ca = Math.cos(r.a), sa = Math.sin(r.a), d = r.r0 + c.p; x = ca * d - sa * c.lane; z = sa * d + ca * c.lane;
      yaw = Math.atan2(-ca * c.dir, -sa * c.dir);
    }
    c.x = x; c.z = z; c.yaw = yaw; _m4.compose(_p.set(x, 0, z), _q.setFromAxisAngle(Y, yaw), _s1); c.mesh.setMatrixAt(c.idx, _m4);
  }
  for (const m of carMeshes) m.instanceMatrix.needsUpdate = true;
  if (night && carLights) {   // фары и стоп-сигналы
    const a = carLights.geometry.attributes.position.array;
    for (let i = 0; i < cars.length; i++) { const c = cars[i], x = c.x, z = c.z, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      a[i * 6] = x - fx * 2.3; a[i * 6 + 1] = .8; a[i * 6 + 2] = z - fz * 2.3; a[i * 6 + 3] = x + fx * 2.25; a[i * 6 + 4] = .85; a[i * 6 + 5] = z + fz * 2.25; }
    carLights.geometry.attributes.position.needsUpdate = true;
  }
}

// ---------- пикап МОГ ----------
const truck = { g: new THREE.Group(), pos: new V3(), yaw: 0, v: 0, steer: 0, wheels: [], gunYawG: null, gunPitchG: null, muzzle: new THREE.Object3D() };
function buildTruck() { scene.add(truck.g); buildPickup(truck); }
function truckPhysics(dt, thr, steerIn) {
  const t = truck;
  const accel = thr > 0 ? (t.v < 0 ? 14 : 6.5) : thr < 0 ? (t.v > 0 ? 14 : 4) : 0;
  t.v += thr * accel * dt; t.v -= t.v * (thr === 0 ? .7 : .05) * dt;
  t.v = clamp(t.v, -8, 30); if (Math.abs(t.v) < .05 && thr === 0) t.v = 0;
  t.steer += (steerIn * .6 / (1 + Math.abs(t.v) * .04) - t.steer) * Math.min(1, dt * 6);
  t.yaw -= t.v * Math.tan(t.steer) / 3.2 * dt;
  const f = fwdOf(t.yaw), np = t.pos.clone().addScaledVector(f, t.v * dt);
  const blocked = hitBuilding(new V3(np.x + f.x * 2.4 * Math.sign(t.v), 1, np.z + f.z * 2.4 * Math.sign(t.v))) || riverDist(np.x, np.z) < RIVER_W / 2 + 3 || Math.hypot(np.x, np.z) > 30000;
  if (blocked) { if (Math.abs(t.v) > 8) sfx.thud(); t.v = -t.v * .25; } else t.pos.copy(np);
  t.g.position.copy(t.pos); t.g.rotation.set(0, t.yaw, 0);
  t.g.position.y = Math.sin(performance.now() / 90) * Math.min(.03, Math.abs(t.v) * .002);
  t.wheels.forEach((w, i) => { w.spin.rotation.x -= t.v / .43 * dt; if (i < 2) w.steer.rotation.y = t.steer; });
  if (Math.abs(t.v) > 6 && Math.random() < dt * 10) fx('dust', t.pos.clone().addScaledVector(f, -2.8).setY(.6), 2.2, 1.6, new V3(0, 1, 0));
}

// ---------- оружие ----------
const WEAP = {
  mg: { name: 'ДШК 12,7 мм', rate: 10, speed: 840, spread: .0028, dmg: 2.4, tracerEvery: 1, kick: .006 },
  svd: { name: 'СВД 7,62 мм', rate: 2.4, speed: 830, spread: .0005, dmg: 6, reload: 2.6, tracerEvery: 1, kick: .02 },
  ak: { name: 'АК-74 5,45 мм', rate: 10, speed: 880, spread: .0042, dmg: 1, reload: 2.4, tracerEvery: 1, kick: .012 },
  air: { name: 'Курсовые пулемёты', rate: 18, speed: 950, spread: .003, dmg: 1.8, tracerEvery: 1, kick: 0 }
};
const INV = { svd: false, rpg: 0, ags: false, gren: 2, fpv: 0, mor: 0 };
const W = { pgun: 'ak', svdAmmo: 10, agsAmmo: 0, agsBox: 29, agsT: 0, morBox: 0, morT: 0, morQ: 0, morCool: 0, morAim: new V3(), rpgT: 0, grenT: 0, kick: 0, kickY: 0, lastShot: -99, mag: 0, weapon: 'gun', iglaT: 0, cool: 0, heat: 0, over: false, ammo: 30, reloadT: 0, shots: 0, firing: false, zoom: false, recoil: 0 };
const bullets = [];
const tracerMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(.09, .09, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .14, .08).multiplyScalar(5), toneMapped: false }), 700);
tracerMesh.frustumCulled = false; tracerMesh.count = 0; scene.add(tracerMesh);
function shoot(origin, dir, baseVel, w) {
  const d = dir.clone(); d.x += (Math.random() - .5) * w.spread * 2; d.y += (Math.random() - .5) * w.spread * 2; d.z += (Math.random() - .5) * w.spread * 2; d.normalize();
  W.shots++; if (!w.ai) W.lastShot = performance.now() / 1000;
  bullets.push({ ai: !!w.ai, p: origin.clone(), v: d.multiplyScalar(w.speed).add(baseVel || new V3()), life: 3.2, dmg: w.dmg * (w.ai ? 1 : UP.dmg), tracer: W.shots % w.tracerEvery === 0 });
}
const _seg = new V3(), _rel = new V3();
function updBullets(dt) {
  let tc = 0;
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i], p0 = b.p.clone();
    b.v.y -= 9.81 * dt; b.p.addScaledVector(b.v, dt); b.life -= dt;
    let hit = false;
    _seg.subVectors(b.p, p0); const L2 = _seg.lengthSq();
    for (const d of drones) {
      if (d.dead) continue;
      _rel.subVectors(d.pos, p0); const t = clamp(_rel.dot(_seg) / L2, 0, 1);
      const dx = p0.x + _seg.x * t - d.pos.x, dy = p0.y + _seg.y * t - d.pos.y, dz = p0.z + _seg.z * t - d.pos.z;
      if (dx * dx + dy * dy + dz * dz < d.r * d.r) { hitDrone(d, b.dmg, b.p, b.ai); hit = true; break; }
    }
    if (!hit && mode === 'swat') {
      if (!b.ai) for (const T of SWT.terr) { if (!T.alive) continue; const f = T.mesh.position, a0 = _rel.set(f.x, f.y + .35, f.z), seg = _seg;   // пуля игрока: попадание в корпус
        const t2 = clamp(_tmp.subVectors(a0, p0).dot(seg) / L2, 0, 1), cx = p0.x + seg.x * t2 - f.x, cz = p0.z + seg.z * t2 - f.z, cy = p0.y + seg.y * t2 - f.y;
        if (cx * cx + cz * cz < .1 && cy > .1 && cy < 1.85) { killTerr(T, p0); flashWarn('Террорист обезврежен', true); hit = true; break; } }
      if (!hit && !b.ai) for (const H of SWT.hostages) { if (!H.alive) continue; const f = H.g.position; const t2 = clamp(_tmp.set(f.x - p0.x, f.y + .6 - p0.y, f.z - p0.z).dot(_seg) / L2, 0, 1), cx = p0.x + _seg.x * t2 - f.x, cz = p0.z + _seg.z * t2 - f.z; if (cx * cx + cz * cz < .08) { hostageDown(H); hit = true; break; } }
      if (!hit) { const hh = segHouse(p0, b.p); if (hh) { b.p.copy(hh.at); if (hh.kind === 'glass') breakGlass(hh.t, p0); else { fx('dust', b.p.clone(), .7, .45, null, 0xb4aa9a); if (Math.random() < .3) spawnDebris(b.p.clone(), b.v.clone().setLength(-2).add(new V3(R2(), 1.5, R2())), .05, 0x9a9080); hit = true; } } }
    }
    if (!hit && b.p.y < 0) { fx('dust', b.p.clone().setY(.3), 1.2, .6); hit = true; }
    if (!hit && hitBuilding(b.p)) { fx('dust', b.p.clone(), 1, .5, null, 0xbbbbbb); hit = true; }
    if (hit || b.life <= 0) { bullets.splice(i, 1); continue; }
    if (b.tracer && tc < 700) {
      const len = clamp(b.v.length() * .022, 2, 20);
      _m4.compose(b.p.clone().addScaledVector(b.v, -.011), _q.setFromUnitVectors(new V3(0, 0, 1), b.v.clone().normalize()), new V3(1, 1, len)); tracerMesh.setMatrixAt(tc++, _m4);
    }
  }
  tracerMesh.count = tc; tracerMesh.instanceMatrix.needsUpdate = true;
}
const muzzleFlash = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireTex, color: new THREE.Color(0xffb070).multiplyScalar(2.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); muzzleFlash.visible = false; scene.add(muzzleFlash);

// автомат в руках (вид от первого лица)
const ak = new THREE.Group();
function buildAK() {
  buildAKModel(ak); ak.position.set(.2, -.22, -.42); ak.rotation.y = -.04; ak.visible = false; camera.add(ak);
  buildIgla(igla); igla.visible = false; camera.add(igla);
  buildSVD(svdM); svdM.visible = false; camera.add(svdM); buildRPG(rpgM); rpgM.visible = false; camera.add(rpgM); buildAGS(agsG); agsG.visible = false; scene.add(agsG); buildVasilek(morG); morG.visible = false; scene.add(morG); morMark.visible = false; morMark.renderOrder = 5; scene.add(morMark);
}
const igla = new THREE.Group(), svdM = new THREE.Group(), rpgM = new THREE.Group(), agsG = new THREE.Group(), morG = new THREE.Group();
const morMark = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.7, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, opacity: .75, depthWrite: false, depthTest: false, fog: false }));

// ---------- ПЗРК «Игла» / ракеты перехватчика: захват и самонаведение ----------
const MSL = { lockT: 0, target: null, beepT: 0, cool: 0 }, LOCK_TIME = 1.1, missiles = [];
const mslProto = new THREE.Group();
buildMissile(mslProto);
{ const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireTex, color: new THREE.Color(1, .8, .5).multiplyScalar(2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); flame.position.z = .95; flame.scale.setScalar(.9); flame.name = 'flame'; mslProto.add(flame); }
mslProto.scale.setScalar(1.4);
function aimRay() {
  if (mode === 'plane') return { o: st.pos.clone(), f: new V3(0, 0, -1).applyQuaternion(st.q) };
  return { o: camera.position.clone(), f: camera.getWorldDirection(new V3()) };
}
function lockTick(dt) {
  MSL.cool -= dt;
  const active = mode === 'plane' ? !st.crashed : W.weapon === 'msl' && W.iglaT <= 0;
  if (UP.msl <= 0 || state !== 'play' || !active) { MSL.target = null; MSL.lockT = 0; audio.lockTone(0); return; }
  const { o, f } = aimRay(); let best = null, ba = mode === 'plane' ? .1 : .075;
  for (const d of drones) {
    if (d.dead || d.state !== 'fly' || missiles.some(m => m.target === d)) continue; const to = d.pos.clone().sub(o), dist = to.length(); if (dist > 3200 || dist < 25) continue;
    const a = Math.acos(clamp(to.dot(f) / dist, -1, 1)); if (a < ba) { ba = a; best = d; }
  }
  if (best !== MSL.target) { MSL.target = best; MSL.lockT = 0; }
  if (!best) { audio.lockTone(mode === 'plane' ? 0 : .5); return; }
  const was = MSL.lockT >= LOCK_TIME; MSL.lockT += dt; const locked = MSL.lockT >= LOCK_TIME;
  audio.lockTone(locked ? 2 : 1, MSL.lockT / LOCK_TIME);
  if (locked && !was) flashWarn('Захват цели — пуск!', true);
}
function launchMissile() {
  if (state !== 'play' || MSL.cool > 0) return;
  if (UP.msl <= 0) { flashWarn('Ракет нет', true); return; }
  if (!MSL.target || MSL.lockT < LOCK_TIME) { flashWarn('Нет захвата: держите цель в прицеле', true); return; }
  const { o, f } = aimRay(); const pos = mode === 'plane' ? o.clone().addScaledVector(f, 4).add(new V3(0, -.8, 0)) : camera.localToWorld(new V3(.11, -.08, -1.3));
  const vel = f.clone().multiplyScalar(45).add(mode === 'plane' ? st.vel : new V3());
  const mesh = mslProto.clone(); scene.add(mesh);
  missiles.push({ pos, vel, target: MSL.target, mesh, life: 11, arm: .25, age: 0, voice: audio.missileVoice() });
  UP.msl--; MSL.cool = .6; MSL.lockT = 0; MSL.target = null; audio.lockTone(0);
  if (mode === 'mog') { W.iglaT = UP.msl > 0 ? 3.2 : 0; if (UP.msl > 0) setTimeout(() => sfx.reloadTube(), 900); }
  fx('smoke', pos.clone(), 3, 2.5, new V3(0, 1, 0), 0xcfcfcf); fx('flash', pos.clone(), 2, .12);
  sfx.launch(); subButtons();
}
const _tmp = new V3();
function updMissiles(dt) {
  for (let i = missiles.length - 1; i >= 0; i--) {
    const m = missiles[i]; m.life -= dt; m.arm -= dt; m.age += dt;
    const sp = Math.min(560, m.vel.length() + 420 * dt);
    const dir = m.vel.clone().normalize(), t = m.target;
    if (t && !t.dead && m.arm < .1) {
      const dist = t.pos.distanceTo(m.pos), aim = t.pos.clone().addScaledVector(t.vel, dist / Math.max(sp, 150));
      const want = aim.sub(m.pos).normalize(), ang = Math.acos(clamp(dir.dot(want), -1, 1)), maxA = 3.2 * dt;
      if (ang > 1e-4) dir.lerp(want, Math.min(1, maxA / ang)).normalize();
    } else if (m.arm < 0) dir.y -= .02 * dt;
    const p0 = m.pos.clone(); m.vel.copy(dir).multiplyScalar(sp); m.pos.addScaledVector(m.vel, dt);
    if (m.age > 2.6) m.mesh.getObjectByName('flame').visible = false;
    if (m.age < 2.6 && Math.random() < .9) fx('smoke', m.pos.clone().addScaledVector(dir, -1.4), 1.4, 2.2, new V3((Math.random() - .5), .6, (Math.random() - .5)), 0xd8d8d8);
    m.mesh.position.copy(m.pos); _tmp.copy(m.pos).sub(dir); m.mesh.lookAt(_tmp);
    if (m.voice) audio.missileTick(m);
    let boom = false;
    if (m.arm < 0) for (const d of drones) { if (d.dead || boom) continue;
      // неконтактный взрыватель: ближайшая точка отрезка полёта за кадр
      _seg.subVectors(m.pos, p0); const L2 = _seg.lengthSq() || 1, k = clamp(_rel.subVectors(d.pos, p0).dot(_seg) / L2, 0, 1), cp = p0.clone().addScaledVector(_seg, k);
      if (d.pos.distanceToSquared(cp) < (d.r + 6) ** 2) { m.pos.copy(cp); boom = true; const fly = d.state === 'fly'; hitDrone(d, 99, m.pos); if (fly && d.type === 'uav') explosion(d.pos.clone(), .9); } }
    if (boom || m.pos.y < .5 || m.life <= 0 || (m.arm < 0 && hitBuilding(m.pos))) {
      if (!boom) explosion(m.pos.clone().setY(Math.max(1, m.pos.y)), .6); else { fx('flash', m.pos.clone(), 7, .15); fx('smoke', m.pos.clone(), 6, 4, null, 0x555555); }
      scene.remove(m.mesh); m.voice?.stop(); missiles.splice(i, 1);
    }
  }
}

// ---------- беспилотники ----------
const specks = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 3), 3)), new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, color: 0x2a2c30, transparent: true, opacity: .85, depthWrite: false }));
specks.frustumCulled = false; scene.add(specks);
function updSpecks() {   // далёкий БПЛА — тёмная точка на небе, как его видит глаз
  const a = specks.geometry.attributes.position.array; let n = 0;
  for (const d of drones) { if (d.dead || n >= 64) continue; const dist = d.pos.distanceTo(camera.position); if (dist < 350 || dist > 6000) continue; a[n * 3] = d.pos.x; a[n * 3 + 1] = d.pos.y; a[n * 3 + 2] = d.pos.z; n++; }
  specks.geometry.setDrawRange(0, n); specks.geometry.attributes.position.needsUpdate = true; specks.material.color.set(night ? 0x000000 : 0x2a2c30); specks.visible = !night;
}
const drones = [];
const UAV_PROTO = new THREE.Group(), FPV_PROTO = new THREE.Group();
const JET_PROTO = new THREE.Group();
function buildDroneModels() { buildGeran(UAV_PROTO); buildGeranJet(JET_PROTO); buildFpv(FPV_PROTO); }
function spawnUav(fast = false) {
  const target = new V3((Math.random() - .5) * 6000, 0, (Math.random() - .5) * 6000);   // цели в городе
  let pos;
  if (mode !== 'plane') {   // маршрут проходит в 120–800 м от игрока
    const me = truckOrPlayer(), a = Math.random() * Math.PI * 2, off = 120 + Math.random() * 680;
    const via = new V3(me.x + Math.cos(a) * off, 0, me.z + Math.sin(a) * off), dir = via.clone().sub(target).setY(0);
    const L = dir.length(); dir.normalize(); pos = target.clone().addScaledVector(dir, L + 2600 + Math.random() * 2200);
    pos.y = (mode === 'op' ? Math.max(70, me.y + 25) : 60) + Math.random() * 160;
  } else { const a = Math.random() * Math.PI * 2; pos = target.clone().add(new V3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(9000 + Math.random() * 4000)); pos.y = 150 + Math.random() * 450; }
  const mesh = (fast ? JET_PROTO : UAV_PROTO).clone(); scene.add(mesh);
  const speed = fast ? 70 : 42 + Math.random() * 10;
  drones.push({ type: 'uav', fast, pos, vel: target.clone().setY(pos.y).sub(pos).normalize().multiplyScalar(speed), speed, alt: pos.y, target, hp: fast ? 8 : 6, r: 2.4, mesh, t: Math.random() * 10, state: 'fly', spin: 0 });
}
function fpvWaypoint(c) { const a = Math.random() * Math.PI * 2, d = 250 + Math.random() * 450; return new V3(c.x + Math.cos(a) * d, Math.max(45, c.y + 25) + Math.random() * 35, c.z + Math.sin(a) * d); }
function los(a, b, steps = 12) { for (let i = 1; i < steps; i++) { const t = i / steps; if (hitBuilding(new V3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t))) return false; } return true; }
function fpvSees(d, me, dist) {   // дальность обнаружения: стрельба выдаёт, движущийся пикап заметнее, ночью хуже видно
  let det = 320; if (performance.now() / 1000 - W.lastShot < 3) det += 300; if (sub === 'truck' && Math.abs(truck.v) > 3) det += 160; if (night && performance.now() / 1000 - W.lastShot > 3) det *= .55;
  return dist < det && los(d.pos, me);
}
function spawnFpv() {
  const c = truckOrPlayer(), a = Math.random() * Math.PI * 2, d = 650 + Math.random() * 500;
  const pos = new V3(c.x + Math.cos(a) * d, 35 + Math.random() * 50, c.z + Math.sin(a) * d);
  const mesh = FPV_PROTO.clone(); scene.add(mesh);
  drones.push({ type: 'fpv', pos, vel: new V3(), speed: 27 + Math.random() * 8, hp: 1, r: 1.1, mesh, t: Math.random() * 10, state: 'fly', jink: new V3(), hunt: 'search', wp: fpvWaypoint(c), seenT: 0, lostT: 0, scanT: 0 });
}
const truckOrPlayer = () => (mode === 'plane' ? st.pos : mode === 'raid' && sub === 'raid' ? RD.pos.clone() : sub === 'truck' ? truck.pos.clone().setY(1.6) : player.pos.clone().setY(player.pos.y + 1.2));
function hitDrone(d, dmg, at, ai = false) {
  d.hp -= dmg; fx('spark', at.clone(), .8, .35, new V3((Math.random() - .5) * 10, Math.random() * 8, (Math.random() - .5) * 10)); sfx.tick();
  if (d.hp > 0 || d.state !== 'fly') return;
  if (ai) { allyKills++; flashWarn('Союзный расчёт сбил ' + (d.type === 'fpv' ? 'FPV' : 'БПЛА'), true); } else { kills++; score += d.type === 'fpv' ? 150 : d.fast ? 200 : 100; } hud();
  if (d.type === 'fpv') { explosion(d.pos.clone(), .6); removeDrone(d); }
  else { d.state = 'fall'; d.spin = (Math.random() - .5) * 6; fx('fire', d.pos.clone(), 3, .6); sfx.boom(d.pos, .4); }
}
function removeDrone(d) { d.dead = true; scene.remove(d.mesh); }
const _look = new V3();
function updDrones(dt) {
  const me = truckOrPlayer();
  for (const d of drones) {
    if (d.dead) continue; d.t += dt;
    if (d.type === 'uav') {
      if (d.state === 'fly') {
        const to = d.target.clone().setY(d.alt).sub(d.pos); const hd = Math.hypot(to.x, to.z);
        const alt = hd < 1500 ? Math.max(25, d.alt * hd / 1500) : d.alt + Math.sin(d.t * .4) * 15;
        to.y = (alt - d.pos.y) * 3; to.normalize().multiplyScalar(d.speed);
        to.x += Math.sin(d.t * .7) * 3; d.vel.lerp(to, Math.min(1, dt * .6));
        d.pos.addScaledVector(d.vel, dt);
        if (hd < 70 || d.pos.y < 8) { explosion(d.pos.clone(), 2.2); smokeColumn(d.pos.clone().setY(2)); removeDrone(d); leaks++; hud(); flashWarn('БПЛА прорвался к цели!', true); continue; }
      } else {
        d.vel.y -= 9.81 * dt; d.vel.multiplyScalar(1 - dt * .2); d.pos.addScaledVector(d.vel, dt);
        if (Math.random() < dt * 25) fx('smoke', d.pos.clone(), 2, 2.5, new V3(0, 1, 0), 0x333333);
        if (Math.random() < dt * 12) fx('fire', d.pos.clone(), 1.6, .3);
        if (d.pos.y < 1 || hitBuilding(d.pos)) { explosion(d.pos.clone().setY(Math.max(1, d.pos.y)), 1.4); removeDrone(d); continue; }
      }
      d.mesh.position.copy(d.pos); _look.copy(d.pos).add(d.vel); d.mesh.lookAt(_look); d.mesh.rotateY(Math.PI);
      if (d.state === 'fall') d.mesh.rotateZ(d.t * d.spin);
      d.mesh.children.find(c => c.name === 'prop').rotation.z += dt * (d.state === 'fly' ? 90 : 10);
    } else {
      const to = me.clone().sub(d.pos), dist = to.length();
      if (dist < 3.2) { fpvBlast(d); continue; }
      if (UP.jam && !d.jammed && dist < 160 && Math.random() < dt * .22 * UP.jam) { d.jammed = 1.5 + Math.random(); flashWarn('РЭБ: FPV потерял связь', true); }
      if (d.jammed) { d.jammed -= dt; d.vel.y -= 9.81 * dt; d.vel.multiplyScalar(1 - dt * .4); d.pos.addScaledVector(d.vel, dt); if (d.pos.y < .5 || hitBuilding(d.pos) || d.jammed <= 0) { explosion(d.pos.clone().setY(Math.max(.5, d.pos.y)), .6); removeDrone(d); kills++; score += 120; } else { d.mesh.position.copy(d.pos); d.mesh.rotation.z += dt * 8; } continue; }
      d.scanT -= dt;
      if (d.scanT <= 0) { d.scanT = .4; const sees = fpvSees(d, me, dist);
        if (d.hunt === 'search' && sees) { d.hunt = 'attack'; flashWarn('FPV заметил вас!'); }
        else if (d.hunt === 'attack') { if (sees || dist < 60) { d.lostT = 0; d.last = me.clone(); } else if ((d.lostT += .4) > 5) { d.hunt = 'search'; d.wp = fpvWaypoint(d.last || me); } } }
      if (d.hunt === 'search') {   // барражирует, ищет цель
        const tw = d.wp.clone().sub(d.pos); if (tw.length() < 40) d.wp = fpvWaypoint(me);
        d.vel.lerp(tw.normalize().multiplyScalar(d.speed * .6), Math.min(1, dt * .8)); d.pos.addScaledVector(d.vel, dt);
        if (d.pos.y < .5 || hitBuilding(d.pos)) { explosion(d.pos.clone(), .7); removeDrone(d); continue; }
        d.mesh.position.copy(d.pos); d.mesh.rotation.set(-clamp(d.vel.length() * .02, 0, .6), Math.atan2(-d.vel.x, -d.vel.z), 0); continue;
      }
      if (Math.random() < dt * 1.5) d.jink.set((Math.random() - .5) * 14, (Math.random() - .5) * 6, (Math.random() - .5) * 14);
      const desired = to.normalize().multiplyScalar(d.speed * (dist < 120 ? 1.35 : 1)).add(dist > 40 ? d.jink : new V3());
      if (dist > 200) desired.y += (Math.max(35, me.y + 12) - d.pos.y) * .4;
      d.vel.lerp(desired, Math.min(1, dt * (dist < 120 ? 2.4 : 1.2))); d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < .5 || hitBuilding(d.pos)) { explosion(d.pos.clone(), .7); removeDrone(d); continue; }
      d.mesh.position.copy(d.pos); d.mesh.rotation.set(-clamp(d.vel.length() * .02, 0, .6), Math.atan2(-d.vel.x, -d.vel.z), 0);
    }
  }
  for (let i = drones.length - 1; i >= 0; i--) if (drones[i].dead) drones.splice(i, 1);
}
function fpvBlast(d) {
  explosion(d.pos.clone(), .8); removeDrone(d);
  const me = truckOrPlayer(), dist = me.distanceTo(d.pos), dmg = Math.round(clamp(55 * (1 - dist / 9), 0, 55) * (sub === 'truck' ? .7 : 1) * UP.armor);
  if (dmg > 0) { hp -= dmg; hurt = 1; flashWarn(`Попадание FPV: −${dmg}`); hud(); if (hp <= 0) gameOver('Вас поразил FPV-дрон'); }
}

// ---------- оператор FPV-перехватчика ----------
const OP = { b: null, pad: null, ant: new V3(), yaw: 0, stock: 0, link: 'radio', props: new THREE.Group(), jam: [], wind: new V3() };
scene.add(OP.props);
const ICP = { m: 1.6, twr: 3.7, cda: .028, rate: 11, tilt: 1.1, yawRate: 3.2, cable: 8000, range: 4200, fiberDrag: 1.6 };
const IC = { on: false, link: 'radio', pos: new V3(), vel: new V3(), q: new THREE.Quaternion(), w: new V3(), heading: 0, motor: 0, bat: 1, t: 0, sig: 1, lostT: 0, dead: 0, acro: true,
  fail: false, held: { t: 0, r: 0, p: 0, y: 0 }, cableLen: 0, broken: false, landed: true, mesh: null, inJam: false };
const CAM_TILT = new THREE.Quaternion().setFromAxisAngle(new V3(1, 0, 0), 26 * Math.PI / 180);
const icProto = new THREE.Group();
const CABLE_MAX = 2400, cable = { pts: [], line: null };
{ const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CABLE_MAX * 3), 3)); g.setDrawRange(0, 0);
  cable.line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xe8e4d8, transparent: true, opacity: .8 })); cable.line.frustumCulled = false; scene.add(cable.line); }
function clearCable() { cable.pts.length = 0; cable.line.geometry.setDrawRange(0, 0); }
function updCable(dt) {   // кабель сматывается с катушки и ложится на крыши и землю
  const n = cable.pts.length; if (!n) return; const a = cable.line.geometry.attributes.position.array;
  for (let i = 0; i < n; i++) { const c = cable.pts[i];
    if (!c.rest) { c.vy -= 9.81 * dt * .25; c.vy = Math.max(c.vy, -4); c.p.y += c.vy * dt; const b = hitBuilding(c.p); if (b) { c.p.y = b.h; c.rest = true; } else if (c.p.y <= .05) { c.p.y = .05; c.rest = true; } }
    a[i * 3] = c.p.x; a[i * 3 + 1] = c.p.y; a[i * 3 + 2] = c.p.z; }
  let k = n; if (IC.on && IC.link === 'fiber' && !IC.broken && k < CABLE_MAX) { a[k * 3] = IC.pos.x; a[k * 3 + 1] = IC.pos.y; a[k * 3 + 2] = IC.pos.z; k++; }
  cable.line.geometry.setDrawRange(0, k); cable.line.geometry.attributes.position.needsUpdate = true;
}
function onRoof(p, m = 0) { const b = OP.b; if (!b) return false; const dx = p.x - b.x, dz = p.z - b.z, lx = dx * Math.cos(b.ang) - dz * Math.sin(b.ang), lz = dx * Math.sin(b.ang) + dz * Math.cos(b.ang); return Math.abs(lx) < b.w / 2 - m && Math.abs(lz) < b.d / 2 - m; }
const roofW = (lx, ly, lz) => { const b = OP.b, c = Math.cos(b.ang), s = Math.sin(b.ang); return new V3(b.x + c * lx + s * lz, b.h + ly, b.z - s * lx + c * lz); };
function startOp() {
  let best = null, bs = 1e9;
  for (const b of BUILDINGS) { if (b.roof !== 'flat' || b.h < 44 || b.w < 60) continue; const r = Math.hypot(b.x, b.z); if (r < 4900 || r > 7600) continue;
    const sc = Math.abs(Math.atan2(b.z, b.x) - 2.45) * 1200 + Math.abs(r - 6200) * .3; if (sc < bs) { bs = sc; best = b; } }
  OP.b = best || BUILDINGS.find(b => b.roof === 'flat' && b.h > 40);
  const b = OP.b; OP.props.clear(); OP.props.position.set(b.x, b.h, b.z); OP.props.rotation.set(0, b.ang, 0); OP.props.visible = true;
  const padL = buildRoofPost(OP.props, b.w, b.d); OP.pad = roofW(padL.x, padL.y, padL.z); OP.ant = roofW(b.w / 2 - 2, 5.4, b.d / 2 - 1.2);
  player.pos.copy(roofW(b.w / 2 - 4, 0, 0)); const toC = new V3(-player.pos.x, 0, -player.pos.z); look.yaw = OP.yaw = Math.atan2(-toC.x, -toC.z); look.pitch = .12;
  OP.stock = 5; OP.link = 'radio'; sub = 'foot'; truck.g.visible = false; plane.visible = false; ak.visible = true;
  OP.jam = []; for (let i = 0; i < 3; i++) { const a = OP.yaw + Math.PI + (Math.random() - .5) * 2.4, d = 1500 + Math.random() * 2600; OP.jam.push({ x: player.pos.x - Math.sin(a) * d, z: player.pos.z - Math.cos(a) * d, r: 550 + Math.random() * 450 }); }
  OP.wind.set((Math.random() - .5) * 8, 0, (Math.random() - .5) * 8);
  if (!IC.mesh) { buildInterceptor(icProto); IC.mesh = icProto; scene.add(icProto); }
}
function launchIC() {
  if (OP.stock <= 0) { flashWarn('Перехватчики закончились', true); return; }
  if (IC.dead > 0) return;
  OP.stock--; Object.assign(IC, { hp: 3, endWhy: '', on: true, link: OP.link, motor: 0, bat: 1, t: 0, sig: 1, lostT: 0, dead: 0, fail: false, cableLen: 0, broken: false, landed: true, inJam: false });
  IC.pos.copy(OP.pad).y += .06; IC.vel.set(0, 0, 0); IC.w.set(0, 0, 0); IC.heading = look.yaw; IC.q.setFromAxisAngle(Y, IC.heading); IC.held = { t: 0, r: 0, p: 0, y: 0 };
  IC.mesh.getObjectByName('ant').visible = IC.link === 'radio'; IC.mesh.getObjectByName('spool').visible = IC.link === 'fiber';
  clearCable(); if (IC.link === 'fiber') cable.pts.push({ p: OP.ant.clone(), vy: 0, rest: true }, { p: IC.pos.clone(), vy: 0, rest: true });
  IC.lastCable = IC.pos.clone(); scopeOff(); sub = 'fpv'; W.firing = false; ak.visible = false; setupControls(); sfx.click();
  flashWarn(IC.link === 'fiber' ? 'Оптоволокно: кабель 8 км' : 'Радио: избегайте РЭБ', true);
}
function endFlight(why, abort = false, lost = false) {
  if (!IC.on || IC.dead > 0) return;
  IC.quick = !lost; IC.dead = lost ? 1.4 : .01; IC.endWhy = why; IC.fail = true;
}
function finishFlight() {
  IC.on = false; IC.dead = 0; sub = 'foot'; ak.visible = true; setupControls(); flashWarn(IC.endWhy || 'Полёт завершён', true); hud();
}
function icDetonate() {
  if (!IC.on || IC.dead > 0) return;
  if (mode === 'swat') { explosion(IC.pos.clone(), 1.3); const k = swatBlast(IC.pos.clone(), .9); endFlight(k ? `Поражено целей: ${k}` : 'Подрыв: цели не поражены'); return; }
  explosion(IC.pos.clone(), .7); let hit = false;
  for (const d of drones) if (!d.dead && d.pos.distanceTo(IC.pos) < d.r + 7) { hitDrone(d, 99, IC.pos); hit = true; }
  endFlight(hit ? 'Цель поражена' : 'Подрыв: мимо');
}
// сигнал радиоканала: расстояние, прямая видимость сквозь дома, РЭБ, многолучёвость
function icSignal(dt) {
  if (IC.link === 'fiber') { IC.inJam = false; return IC.broken ? 0 : 1; }
  const d = IC.pos.distanceTo(OP.ant), steps = 14; let blk = 0;
  for (let i = 1; i < steps; i++) { const t = i / steps; if (hitBuilding(new V3(OP.ant.x + (IC.pos.x - OP.ant.x) * t, OP.ant.y + (IC.pos.y - OP.ant.y) * t, OP.ant.z + (IC.pos.z - OP.ant.z) * t))) blk++; }
  let q = clamp(1.12 - (d / (ICP.range * UP.ant)) ** 2, 0, 1) * (1 - Math.min(.85, blk * .22));
  IC.inJam = false;
  for (const j of OP.jam) { const dj = Math.hypot(IC.pos.x - j.x, IC.pos.z - j.z); if (dj < j.r) { IC.inJam = true; q *= .08 + .92 * (dj / j.r) ** 2 * (UP.ant > 1 ? 1.2 : 1); } }
  return clamp(q * (.9 + .1 * Math.random()), 0, 1);
}
function icTick(dt, kx, ky, ax, ay) {
  if (IC.dead > 0) { IC.dead -= dt; IC.vel.y -= 9.81 * dt; IC.pos.addScaledVector(IC.vel, dt); if (IC.dead <= 0) finishFlight(); return; }
  if (keys.has('Shift') || keys.has('w')) { joyL.y = clamp(joyL.y - dt * 1.2, -1, 1); joyL.render(); } if (keys.has('Control') || keys.has('s')) { joyL.y = clamp(joyL.y + dt * 1.2, -1, 1); joyL.render(); }
  const inp = { t: stickThr(), r: clamp(joyR.x + ax, -1, 1), p: clamp(joyR.y + ay, -1, 1), y: clamp(joyL.x + (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0), -1, 1) };
  const q = icSignal(dt); IC.sig += (q - IC.sig) * Math.min(1, dt * 5); IC.sig = Number.isFinite(IC.sig) ? clamp(IC.sig, 0, 1) : 1;
  if (Math.random() < IC.sig * 1.25) IC.held = inp;   // потеря пакетов: управление «залипает»
  if (IC.sig < .1) { IC.lostT += dt; if (IC.lostT > .7 && !IC.fail) { IC.fail = true; flashWarn(IC.link === 'fiber' ? 'ОБРЫВ КАБЕЛЯ' : 'СИГНАЛ ПОТЕРЯН — failsafe'); } } else IC.lostT = Math.max(0, IC.lostT - dt);
  let n = 0; IC.acc = (IC.acc || 0) + dt; while (IC.acc >= 1 / 240 && n < 16) { icPhysics(1 / 240, IC.fail ? { t: 0, r: 0, p: 0, y: 0 } : IC.held); IC.acc -= 1 / 240; n++; if (!IC.on || IC.dead > 0) break; }
  IC.t += dt; IC.bat -= dt * (.12 + Math.pow(IC.motor, 1.4) * .88) / (200 * UP.bat);
  if (IC.bat <= 0 && !IC.fail) { IC.bat = 0; IC.fail = true; flashWarn('Аккумулятор разряжен'); }
  if (IC.fail && IC.landed) endFlight(IC.link === 'fiber' && IC.broken ? 'Обрыв кабеля' : 'Связь потеряна', false, true);
  // оптоволокно: точки кабеля, длина, сопротивление
  if (IC.link === 'fiber' && !IC.broken) {
    const dd = IC.pos.distanceTo(IC.lastCable); if (dd > 5) { IC.cableLen += dd; IC.lastCable.copy(IC.pos); if (cable.pts.length < CABLE_MAX - 2) cable.pts.push({ p: IC.pos.clone(), vy: 0, rest: false }); }
    if (IC.cableLen > ICP.cable) { IC.broken = true; IC.sig = 0; IC.fail = true; flashWarn('Кабель закончился — обрыв'); }
  }
  IC.mesh.position.copy(IC.pos); IC.mesh.quaternion.copy(IC.q);
  for (const c of IC.mesh.children) if (c.name === 'prop') c.material.opacity = .15 + IC.motor * .3;
}
const _qe = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _eu = new THREE.Euler(0, 0, 0, 'YXZ'), _up = new V3(), _wd = new V3();
function icPhysics(dt, c) {
  // команды: в СТАБ — углы наклона, в АКРО — угловые скорости
  if (IC.acro) { const ex = v => v * (.3 + .7 * v * v); _wd.set(ex(c.p) * ICP.rate, -ex(c.y) * ICP.rate * .6, -ex(c.r) * ICP.rate); }
  else {
    IC.heading -= c.y * ICP.yawRate * dt;
    _qd.setFromEuler(_eu.set(c.p * ICP.tilt, IC.heading, -c.r * ICP.tilt, 'YXZ'));
    _qe.copy(IC.q).invert().multiply(_qd); if (_qe.w < 0) { _qe.x *= -1; _qe.y *= -1; _qe.z *= -1; _qe.w *= -1; }
    const sn = Math.hypot(_qe.x, _qe.y, _qe.z), ang = 2 * Math.atan2(sn, _qe.w);
    _wd.set(_qe.x, _qe.y, _qe.z).multiplyScalar(sn > 1e-6 ? ang / sn * 9 : 0); _wd.clampLength(0, ICP.rate);
  }
  IC.w.lerp(_wd, Math.min(1, dt * 30));   // регулятор угловых скоростей с запаздыванием моторов
  const wl = IC.w.length(); if (wl > 1e-6) { _qe.setFromAxisAngle(_wd.copy(IC.w).divideScalar(wl), wl * dt); IC.q.multiply(_qe).normalize(); }
  // тяга: кривая газа (40% ручки ≈ висение), инерция моторов, просадка батареи
  const hover = 1 / (ICP.twr * UP.thrust), tc = c.t < .5 ? c.t / .5 * hover : hover + (c.t - .5) / .5 * (1 - hover);   // стик в центре ≈ висение
  IC.motor += (tc - IC.motor) * Math.min(1, dt / .03);
  const m = ICP.m + (IC.link === 'fiber' ? .35 : 0), thrust = IC.motor * ICP.m * 9.81 * ICP.twr * UP.thrust * (.78 + .22 * IC.bat);
  _up.set(0, 1, 0).applyQuaternion(IC.q);
  const rel = IC.vel.clone().sub(OP.wind).add(new V3((Math.random() - .5) * 3, (Math.random() - .5) * 1.5, (Math.random() - .5) * 3)), rv = rel.length();
  const F = _up.clone().multiplyScalar(thrust).add(new V3(0, -m * 9.81, 0)).addScaledVector(rel, -ICP.cda * .6 * rv * (1 + (1 - Math.abs(_up.y)) * .6));
  if (IC.link === 'fiber' && !IC.broken && rv > .5) F.addScaledVector(IC.vel, -Math.min(4, IC.cableLen / 2000) * ICP.fiberDrag / Math.max(1, IC.vel.length()) * .5);
  const p0 = IC.pos.clone();
  IC.vel.addScaledVector(F, dt / m); IC.pos.addScaledVector(IC.vel, dt);
  // земля, крыши, дома
  const roofY = onRoof(IC.pos) ? OP.b.h + .05 : null, floor = roofY ?? 0;
  if (IC.pos.y <= floor + .05) {
    const sp = IC.vel.length(); IC.pos.y = floor + .05;
    if (sp > 7 || _up.y < .5) { if (mode === 'swat') { icDetonate(); return; } explosion(IC.pos.clone(), .5); endFlight('Перехватчик разбит'); return; }
    IC.vel.multiplyScalar(.2); IC.vel.y = Math.max(0, IC.vel.y); IC.landed = thrust < m * 9.81 * 1.02;
  } else IC.landed = false;
  const b = hitBuilding(IC.pos); if (b && !(roofY !== null)) { IC.pos.copy(p0); explosion(IC.pos.clone(), .5); endFlight('Удар о здание'); return; }
  if (mode === 'swat') {   // удар о стену — подрыв; стекло разбивается, дрон влетает внутрь
    const hh = houseHit(IC.pos);
    if (hh) { if (hh.kind === 'glass') { breakGlass(hh.t, p0); IC.vel.multiplyScalar(.8); } else { IC.pos.copy(p0); icDetonate(); return; } }
    for (const T of SWT.terr) if (T.alive && T.mesh.position.clone().setY(T.mesh.position.y + 1).distanceToSquared(IC.pos) < 1.6) { icDetonate(); return; }
  }
  // таран: боевая часть с неконтактным взрывателем
  for (const d of drones) if (!d.dead && d.pos.distanceToSquared(IC.pos) < (d.r + 1.6) ** 2) { icDetonate(); return; }
}
// ---------- экранное меню FPV (OSD) и помехи аналогового видео ----------
const noiseCv = [0, 1, 2].map(() => { const c = document.createElement('canvas'); c.width = 240; c.height = 135; const x = c.getContext('2d'), im = x.createImageData(240, 135);
  for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } x.putImageData(im, 0, 0); return c; });
function drawOSD() {
  const sig = clamp(IC.sig || 0, 0, 1), radio = IC.link === 'radio', bad = radio ? Math.pow(1 - sig, 1.3) : (IC.broken ? 1 : 0);
  const cvEl = renderer.domElement, kpx = cvEl.width / SW;
  if (radio && bad > .25) for (let i = 0; i < 1 + (bad * 4 | 0); i++) {   // срывы строк
    const y = Math.random() * SH, h = 4 + Math.random() * 30 * bad, sh = (Math.random() - .5) * 60 * bad;
    try { o2.drawImage(cvEl, 0, y * kpx, cvEl.width, h * kpx, sh, y, SW, h); } catch {}
  }
  if (radio) { o2.save(); o2.globalCompositeOperation = 'saturation'; o2.globalAlpha = Math.min(1, bad * 1.4); o2.fillStyle = '#808080'; o2.fillRect(0, 0, SW, SH); o2.restore(); }
  const na = IC.dead > 0 && !IC.quick || IC.fail && radio && !IC.quick ? 1 : radio ? .05 + bad * .9 : .0;
  if (na > 0) { o2.save(); o2.globalAlpha = na; o2.imageSmoothingEnabled = false; o2.drawImage(noiseCv[(Math.random() * 3) | 0], Math.random() * -40, Math.random() * -30, SW + 60, SH + 40); o2.restore(); }
  if (IC.dead > 0) { o2.fillStyle = '#fff'; o2.font = '800 22px "JetBrains Mono", monospace'; o2.textAlign = 'center'; o2.fillText(IC.endWhy === 'Цель поражена' || (IC.endWhy || '').startsWith('Поражено') ? 'ЦЕЛЬ ПОРАЖЕНА' : (IC.endWhy || '').startsWith('Подрыв') ? 'ПОДРЫВ' : 'НЕТ СИГНАЛА', SW / 2, SH / 2); return; }
  // авиагоризонт и прицельная метка
  const cx = SW / 2, cy = SH / 2; _eu.setFromQuaternion(IC.q, 'YXZ');
  const pxd = SH / 2 / Math.tan(camera.fov * _D2R / 2), hy = cy + Math.tan(_eu.x + 26 * _D2R) * pxd;
  o2.save(); o2.translate(cx, hy); o2.rotate(-_eu.z); o2.strokeStyle = '#ffffffcc'; o2.lineWidth = 2; o2.beginPath(); o2.moveTo(-120, 0); o2.lineTo(-40, 0); o2.moveTo(40, 0); o2.lineTo(120, 0); o2.stroke(); o2.restore();
  o2.strokeStyle = '#fff'; o2.lineWidth = 2; o2.beginPath(); o2.moveTo(cx - 10, cy); o2.lineTo(cx + 10, cy); o2.moveTo(cx, cy - 10); o2.lineTo(cx, cy + 10); o2.stroke();
  const out = (t, x, y, al = 'left', col = '#fff') => { o2.textAlign = al; o2.lineWidth = 3; o2.strokeStyle = '#000a'; o2.strokeText(t, x, y); o2.fillStyle = col; o2.fillText(t, x, y); };
  o2.font = '700 13px "JetBrains Mono", monospace';
  const L = 14, T = 78, B = SH - 26, RX = SW - 14, RY = 2 * Math.min(54, SH * .14) + 44;
  const volt = (3.5 + .7 * IC.bat) * 4 - IC.motor * .6, tm = Math.floor(IC.t / 60) + ':' + String(Math.floor(IC.t % 60)).padStart(2, '0');
  out(radio ? `LQ ${Math.round(sig * 100)}%` : `ОПТ ${(IC.cableLen / 1000).toFixed(2)}/${ICP.cable / 1000} км`, L, T, 'left', radio && sig < .4 ? '#ff5a4a' : '#fff');
  out(`${volt.toFixed(1)} В`, L, T + 18, 'left', IC.bat < .25 ? '#ff5a4a' : '#fff'); out(tm, L, T + 36);
  out(IC.acro ? 'АКРО' : 'СТАБ', cx, 64, 'center');
  out(`${Math.round(IC.vel.length() * 3.6)} км/ч`, RX, RY, 'right'); out(`${Math.round(IC.pos.y)} м`, RX, RY + 18, 'right');
  const home = Math.round(Math.hypot(IC.pos.x - player.pos.x, IC.pos.z - player.pos.z)); out(`⌂ ${home} м`, RX, RY + 36, 'right');
  out(`ГАЗ ${Math.round(stickThr() * 100)}%`, L, T + 54);
  const warns = []; if (IC.inJam) warns.push('РЭБ'); if (radio && sig < .35) warns.push('СЛАБЫЙ СИГНАЛ'); if (IC.bat < .2) warns.push('НИЗКИЙ ЗАРЯД'); if (!radio && IC.cableLen > ICP.cable * .85) warns.push('КАБЕЛЬ НА ИСХОДЕ'); if (IC.fail) warns.push('FAILSAFE');
  if (warns.length && (performance.now() / 300 | 0) % 2) { o2.font = '800 16px "JetBrains Mono", monospace'; out(warns.join(' · '), cx, cy + 60, 'center', '#ff5a4a'); }
}

// ---------- «Налётчик»: БПЛА самолётного типа ----------
const RS = { g: new THREE.Group(), start: new V3(), yaw: 0 }; scene.add(RS.g); RS.g.visible = false;
const RDP = { m: 24, S: .78, CL0: .22, CLa: 5.2, aStall: .26, CD0: .028, K: .055, T: 215, Vp: 90 };
const RD = { on: false, stock: 0, pos: new V3(), vel: new V3(), q: new THREE.Quaternion(), w: new V3(), motor: 0, bat: 1, t: 0, dead: 0, stab: true, mesh: null, endWhy: '', chase: new V3(), alpha: 0, stall: false };
function startRaid() {
  const p = findFree(-6400, 5200); RS.g.clear(); RS.g.position.copy(p); RS.yaw = Math.atan2(p.x, p.z); RS.g.rotation.y = RS.yaw; RS.g.visible = true;
  RS.g.updateMatrixWorld(true); const st0 = buildLaunchSite(RS.g); RS.start = RS.g.localToWorld(st0.clone());
  player.pos.copy(RS.g.localToWorld(new V3(5.5, 0, 2.5))); look.yaw = RS.yaw; look.pitch = .2; sub = 'foot'; truck.g.visible = false; plane.visible = false;
  RD.stock = 6; RD.stab = false; if (!RD.mesh) { RD.mesh = new THREE.Group(); buildRaider(RD.mesh); scene.add(RD.mesh); } RD.mesh.visible = true; placeRaiderOnRail();
  OP.jam = []; OP.wind.set((Math.random() - .5) * 8, 0, (Math.random() - .5) * 8);
}
function placeRaiderOnRail() { RD.mesh.position.copy(RS.g.localToWorld(new V3(0, 1.32, 1.2))); RD.mesh.quaternion.setFromEuler(new THREE.Euler(.17, RS.yaw, 0, 'YXZ')); RD.mesh.visible = RD.stock > 0; }
function launchRaid() {
  if (RD.stock <= 0) { flashWarn('«Налётчики» закончились', true); return; }
  if (RD.dead > 0) return;
  RD.stock--; Object.assign(RD, { hp: 2, on: true, motor: 1, bat: 1, t: 0, dead: 0, endWhy: '', stall: false });
  RD.pos.copy(RS.start); RD.q.setFromEuler(new THREE.Euler(.17, RS.yaw, 0, 'YXZ')); RD.vel.set(0, 0, -32).applyQuaternion(RD.q); RD.w.set(0, 0, 0); RD.chase.set(0, 0, 0);
  scopeOff(); sub = 'raid'; view = 'tp'; W.firing = false; ak.visible = false; holdThrottle(true); joyL.y = -1; joyL.render(); setupControls();
  sfx.launch(); fx('smoke', RS.start.clone(), 3, 2.5, new V3(0, 1, 0), 0xcfcfcf); flashWarn('Катапульта — пуск!', true);
}
function rdEnd(why, abort = false) { if (!RD.on || RD.dead > 0) return; RD.dead = why.startsWith('Потеря') ? 1.6 : .01; RD.endWhy = why; }
function rdFinish() { RD.on = false; RD.dead = 0; sub = 'foot'; view = 'fp'; if (mode === 'swat') subButtons(); ak.visible = true; holdThrottle(false); placeRaiderOnRail(); setupControls(); flashWarn(RD.endWhy || 'Полёт завершён', true); hud(); }
function rdDetonate() {
  if (!RD.on || RD.dead > 0) return;
  if (mode === 'swat') { explosion(RD.pos.clone(), 2.2); const k = swatBlast(RD.pos.clone(), 2.5); RD.mesh.visible = false; rdEnd(k ? `Поражено целей: ${k}` : 'Подрыв: цели не поражены'); return; }   // боевая часть вдвое мощнее FPV
  explosion(RD.pos.clone(), 1.1); let hit = false;
  for (const d of drones) if (!d.dead && d.pos.distanceTo(RD.pos) < d.r + 10) { hitDrone(d, 99, RD.pos); hit = true; }
  RD.mesh.visible = false; rdEnd(hit ? 'Цель поражена' : 'Подрыв: мимо');
}
const _rq = new THREE.Quaternion(), _rv = new V3(), _rf = new V3(), _rr = new V3(), _ru = new V3();
function rdTick(dt, ax, ay) {
  if (RD.dead > 0) { RD.dead -= dt; if (RD.mesh.visible) { RD.vel.y -= 9.81 * dt; RD.pos.addScaledVector(RD.vel, dt); RD.mesh.position.copy(RD.pos); } if (RD.dead <= 0) rdFinish(); return; }
  if (keys.has('Shift') || keys.has('w')) { joyL.y = clamp(joyL.y - dt * 1.2, -1, 1); joyL.render(); } if (keys.has('Control') || keys.has('s')) { joyL.y = clamp(joyL.y + dt * 1.2, -1, 1); joyL.render(); }
  const c = { t: stickThr(), r: clamp(joyR.x + ax, -1, 1), p: clamp(joyR.y + ay, -1, 1), y: clamp(joyL.x + (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0), -1, 1) };
  let n = 0; RD.acc = (RD.acc || 0) + dt; while (RD.acc >= 1 / 120 && n < 10) { rdPhysics(1 / 120, c); RD.acc -= 1 / 120; n++; if (RD.dead > 0) break; }
  RD.t += dt; RD.bat -= dt * (.15 + RD.motor * .85) / 600; if (RD.bat <= 0) { RD.bat = 0; RD.motor = 0; }
  RD.mesh.position.copy(RD.pos); RD.mesh.quaternion.copy(RD.q); RD.mesh.getObjectByName('prop').rotation.z += RD.motor * 120 * dt;
}
function rdPhysics(dt, c) {
  const q = RD.q, inv = _rq.copy(q).invert(), vb = _rv.copy(RD.vel).sub(OP.wind).applyQuaternion(inv), V = Math.max(.1, vb.length());
  const alpha = Math.atan2(-vb.y, -vb.z), beta = Math.atan2(vb.x, -vb.z), qd = .6 * V * V;
  const aA = Math.abs(alpha), stall = aA > RDP.aStall;
  const CL = stall ? Math.sign(alpha) * (RDP.CL0 + RDP.CLa * RDP.aStall) * Math.max(.35, 1 - (aA - RDP.aStall) * 2.2) : RDP.CL0 + RDP.CLa * alpha;
  _rf.set(0, 0, -1).applyQuaternion(q); _rr.set(1, 0, 0).applyQuaternion(q); _ru.set(0, 1, 0).applyQuaternion(q);
  const vdir = RD.vel.clone().sub(OP.wind).normalize(), liftDir = new V3().crossVectors(_rr, vdir).normalize();
  const F = liftDir.multiplyScalar(qd * RDP.S * CL).addScaledVector(vdir, -qd * RDP.S * (RDP.CD0 + RDP.K * CL * CL + (stall ? .12 : 0))).addScaledVector(_rr, -qd * RDP.S * .9 * beta);
  const tc = c.t; RD.motor += (tc * (RD.bat > 0 ? 1 : 0) - RD.motor) * Math.min(1, dt * 4);
  F.addScaledVector(_rf, RD.motor * RDP.T * Math.max(0, 1 - V / RDP.Vp)); F.y -= RDP.m * 9.81;
  RD.vel.addScaledVector(F, dt / RDP.m); const p0 = RD.pos.clone(); RD.pos.addScaledVector(RD.vel, dt);
  // повороты: автопилот держит крен, хвост разворачивает нос по потоку, при сваливании нос опускается
  const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'), bank = e.z, eff = clamp(V / 30, .15, 1.2);
  const wx = (c.p * 1.9 - alpha * 2.2 * (RD.stab ? 1 : .6) + (stall ? -1.6 : 0)) * eff;
  const wz = RD.stab ? clamp((-c.r * 1.05 - bank) * 3.2, -3, 3) * eff : -c.r * 3.2 * eff;
  const wy = (-c.y * .7 - beta * 3) * eff;
  RD.w.lerp(new V3(wx, wy, wz), Math.min(1, dt * 12)); const wl = RD.w.length(); if (wl > 1e-6) { _rq.setFromAxisAngle(RD.w.clone().divideScalar(wl), wl * dt); q.multiply(_rq).normalize(); }
  RD.alpha = alpha; RD.stall = stall && V < 30;
  // столкновения и таран
  if (mode === 'swat') {
    const hh = houseHit(RD.pos);
    if (hh) { if (hh.kind === 'glass') { breakGlass(hh.t, p0); RD.vel.multiplyScalar(.85); } else { RD.pos.copy(p0); rdDetonate(); return; } }
    for (const T of SWT.terr) if (T.alive && T.mesh.position.clone().setY(T.mesh.position.y + 1).distanceToSquared(RD.pos) < 3) { rdDetonate(); return; }
    if (RD.pos.y < .6 && RD.t > 1) { RD.pos.y = .6; rdDetonate(); return; }
  }
  if (RD.pos.y < .6) { explosion(RD.pos.clone().setY(1), 1); RD.mesh.visible = false; rdEnd('«Налётчик» разбился'); return; }
  if (RD.t > .6 && hitBuilding(RD.pos)) { RD.pos.copy(p0); explosion(RD.pos.clone(), 1); RD.mesh.visible = false; rdEnd('Удар о здание'); return; }
  for (const d of drones) if (!d.dead && d.pos.distanceToSquared(RD.pos) < (d.r + 4) ** 2) { rdDetonate(); return; }
  if (RD.pos.distanceTo(RS.start) > 16000) rdEnd('Потеря связи: слишком далеко');
}
function raidCamera(dt) {
  if (RD.dead <= 0) RD.mesh.visible = view !== 'fp';   // из носовой камеры свой корпус и боевая часть не видны
  if (view === 'fp') { camera.fov = camera.aspect > 1.3 ? 70 : 85; camera.position.copy(new V3(0, -.05, -.8).applyQuaternion(RD.q).add(RD.pos)); camera.quaternion.copy(RD.q); return; }
  camera.fov = camera.aspect > 1.3 ? 60 : 72;
  const back = new V3(0, .9, 4.2).applyQuaternion(RD.q); back.y = Math.max(back.y, .7); const want = RD.pos.clone().add(back);
  if (RD.chase.lengthSq() === 0) RD.chase.copy(want); RD.chase.lerp(want, Math.min(1, dt * 6)); RD.chase.y = Math.max(1.5, RD.chase.y);
  camera.position.copy(RD.chase); camera.lookAt(RD.pos.clone().add(new V3(0, 0, -10).applyQuaternion(RD.q)));
}
function raidControls() {
  const fl = sub === 'raid';
  $('#look').hidden = fl; $('#thr').hidden = true; $('#pbtns').hidden = true; $('#joyR').hidden = !fl; $('#joyL').hidden = false; $('#joyL').style.left = '';
  $('#joyLab').textContent = fl ? 'Газ ↕ · руль направления ↔' : 'Ходьба'; $('#joyR .lab').textContent = 'Тангаж ↕ · крен ↔';
  if (joyL.hold !== fl) holdThrottle(fl); if (fl) { joyL.y = -1; joyL.render(); }
  $('#bAim').hidden = fl; $('#bExit').hidden = false;
  Object.assign($('#rbtns').style, fl ? { top: 'calc(env(safe-area-inset-top) + 52px)', left: 'calc(env(safe-area-inset-left) + 100px)', bottom: 'auto', right: 'auto', flexDirection: 'row' } : { top: '', left: '', bottom: '', right: '', flexDirection: '' });
  Object.assign(fireBtn.style, fl ? { right: 'calc(env(safe-area-inset-right) + min(42vh,160px) + 34px)', bottom: 'calc(env(safe-area-inset-bottom) + 24px)' } : { right: '', bottom: '' });
  subButtons();
}
function drawRaidOSD() {
  const cx = SW / 2, cy = SH / 2, out = (t, x, y, al = 'left', col = '#fff') => { o2.textAlign = al; o2.lineWidth = 3; o2.strokeStyle = '#000a'; o2.strokeText(t, x, y); o2.fillStyle = col; o2.fillText(t, x, y); };
  if (RD.dead > 0) { o2.font = '800 22px "JetBrains Mono", monospace'; out(RD.endWhy === 'Цель поражена' ? 'ЦЕЛЬ ПОРАЖЕНА' : 'НЕТ СИГНАЛА', cx, cy, 'center'); return; }
  if (view === 'fp') { const e = new THREE.Euler().setFromQuaternion(RD.q, 'YXZ'), pxd = SH / 2 / Math.tan(camera.fov * _D2R / 2), hy = cy + Math.tan(e.x) * pxd;
    o2.save(); o2.translate(cx, hy); o2.rotate(-e.z); o2.strokeStyle = '#ffffffcc'; o2.lineWidth = 2; o2.beginPath(); o2.moveTo(-140, 0); o2.lineTo(-40, 0); o2.moveTo(40, 0); o2.lineTo(140, 0); o2.stroke(); o2.restore();
    o2.strokeStyle = '#fff'; o2.lineWidth = 2; o2.beginPath(); o2.arc(cx, cy, 12, 0, 7); o2.stroke(); }
  o2.font = '700 13px "JetBrains Mono", monospace'; const T = 78, RX = SW - 14, RY = 2 * Math.min(54, SH * .14) + 44;
  out(`${Math.round(RD.vel.length() * 3.6)} км/ч`, RX, RY, 'right', RD.stall ? '#ff5a4a' : '#fff'); out(`${Math.round(RD.pos.y)} м`, RX, RY + 18, 'right');
  out(`АКБ ${Math.round(RD.bat * 100)}%`, 14, T); out(`ГАЗ ${Math.round(stickThr() * 100)}%`, 14, T + 18); out(`запас ${RD.stock}`, 14, T + 36); out(`⌂ ${(RD.pos.distanceTo(RS.start) / 1000).toFixed(1)} км`, RX, RY + 36, 'right');
  out(RD.stab ? 'СТАБ' : 'РУЧН', cx, 64, 'center');
  if (RD.stall && (performance.now() / 300 | 0) % 2) { o2.font = '800 16px "JetBrains Mono", monospace'; out('СВАЛИВАНИЕ', cx, cy + 60, 'center', '#ff5a4a'); }
}

// ---------- режим «Спецоперация»: посёлок с вооружёнными террористами, ударные БПЛА полиции, разрушаемость ----------
const SWT = { lamps: [], garages: [], hostages: [], docs: [], cache: null, mtype: 'clear', got: 0, failT: 0, cops: [], teams: [], g: new THREE.Group(), houses: [], tiles: [], terr: [], cars: [], trees: [], fences: [], fires: [], police: [], lights: [], mission: 0, nextT: 0, done: false, C: new V3(), collapse: [] };
scene.add(SWT.g);
const HW = 10, HD = 7.5, TILE = 1.25, WTH = .3, ROWS = [[0, .9], [.9, 2.0], [2.9, .9], [3.8, 2.0]], RH = 2.3, TOP = 5.8;
const STAIR = { x0: -4.7, x1: -3.45, z0: -2.6, z1: 1.25, y1: 3.09, n: 16 };
const PART_X = .65, PART_DZ = 0;   // межкомнатная стена с дверью (локальные координаты)   // лестница в доме (локальные координаты)
// опора под ногами в деревне: земля, пол, ступени лестницы, плиты второго этажа
function swFloor(p, y) {
  let s = 0;
  for (const h of SWT.houses) { const l = p.clone().applyMatrix4(h.inv); if (Math.abs(l.x) > HW / 2 - .05 || Math.abs(l.z) > HD / 2 - .05) continue;
    s = Math.max(s, .2); const r = stairY(l);
    if (r !== null && r <= y + .5) s = Math.max(s, r);
    if (y > 2.5) { const i = Math.floor((l.x + HW / 2) / 2.5), j = Math.floor((l.z + HD / 2) / 2.5), sl = h.slabs[clamp(i, 0, 3) * 3 + clamp(j, 0, 2)]; if (sl && sl.alive) s = Math.max(s, STAIR.y1); }
  }
  return s;
}
function stairY(l) { return l.x > STAIR.x0 && l.x < STAIR.x1 && l.z > STAIR.z0 - .05 && l.z < STAIR.z1 + .05 ? .2 + clamp((l.z - STAIR.z0) / (STAIR.z1 - STAIR.z0), 0, 1) * (STAIR.y1 - .2) : null; }
function underStair(p, y) { for (const h of SWT.houses) { const r = stairY(p.clone().applyMatrix4(h.inv)); if (r !== null && r > y + .5 && r < y + 1.9) return true; } return false; }
const swMats = {
  wall: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .9, metalness: 0 }),
  frame: new THREE.MeshStandardMaterial({ color: 0xece9e2, roughness: .6, metalness: .05 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x9fb2c2, roughness: .03, metalness: .1, envMapIntensity: 1.4, transparent: true, opacity: .28, depthWrite: false }),
  roof: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .55, metalness: .35 }),
  slab: new THREE.MeshStandardMaterial({ color: 0x9a968e, roughness: .95 }),
  debris: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .95 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x7a5a38, roughness: .9 }),
  bark: new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 1 }),
  leaf: new THREE.MeshStandardMaterial({ color: 0x46703a, roughness: .85 })
};
const nonIdx = g => g.toNonIndexed();
const swGeo = {
  short: new THREE.BoxGeometry(TILE, .9, WTH), tall: new THREE.BoxGeometry(TILE, 2.0, WTH), shortS: new THREE.BoxGeometry(TILE / 2 + .005, .45 + .005, WTH), tallS: new THREE.BoxGeometry(TILE / 2 + .005, 1.0 + .005, WTH),
  frame: mergeGeometries([new THREE.BoxGeometry(TILE, .25, WTH).translate(0, 1 - .125, 0), new THREE.BoxGeometry(TILE, .1, WTH + .06).translate(0, -1 + .05, 0), new THREE.BoxGeometry(.22, 2, WTH).translate(-TILE / 2 + .11, 0, 0), new THREE.BoxGeometry(.22, 2, WTH).translate(TILE / 2 - .11, 0, 0), new THREE.BoxGeometry(.05, 1.65, .06).translate(0, -.05, 0)].map(nonIdx)),
  glass: new THREE.BoxGeometry(TILE - .44, 1.65, .03).translate(0, -.05, 0), slab: new THREE.BoxGeometry(2.5 + .01, .34, 2.5 + .01),
  roof: new THREE.BoxGeometry(TILE, .12, Math.hypot(HD / 2 + .45, RH) / 3 + .02)
};
const CAP = { slab: 160, short: 8, tall: 8, shortS: 1900, tallS: 1900, frame: 340, glass: 340, roof: 520, debris: 3000 };
const swIM = {};
for (const k of ['slab', 'short', 'tall', 'shortS', 'tallS', 'frame', 'glass', 'roof']) { const m = new THREE.InstancedMesh(swGeo[k], k === 'frame' ? swMats.frame : k === 'glass' ? swMats.glass : k === 'roof' ? swMats.roof : k === 'slab' ? swMats.slab : swMats.wall, CAP[k]); m.count = 0; m.castShadow = k !== 'glass'; m.receiveShadow = true; m.frustumCulled = false; SWT.g.add(m); swIM[k] = m; }
const debrisIM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), swMats.debris, CAP.debris); debrisIM.castShadow = true; debrisIM.receiveShadow = true; debrisIM.frustumCulled = false; SWT.g.add(debrisIM);
const debris = []; let debrisN = 0; const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
for (let i = 0; i < CAP.debris; i++) debrisIM.setMatrixAt(i, ZERO);
const _dc = new THREE.Color();
function spawnDebris(p, v, size, color) {   // обломок: кирпич, штукатурка, черепица, стекло
  const i = debrisN++ % CAP.debris; const d = debris[i] || (debris[i] = { p: new V3(), v: new V3(), q: new THREE.Quaternion(), w: new V3(), s: new V3(), rest: false });
  d.p.copy(p); d.v.copy(v); d.q.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)); d.w.set(R2() * 14, R2() * 14, R2() * 14); d.s.set(size * (.6 + Math.random() * .8), size * (.4 + Math.random() * .6), size * (.6 + Math.random() * .8)); d.rest = false;
  debrisIM.setColorAt(i, _dc.setHex(color).multiplyScalar(.75 + Math.random() * .3)); debrisIM.instanceColor.needsUpdate = true;
}
const _dq = new THREE.Quaternion();
function updDebris(dt) {
  let ch = false;
  for (let i = 0; i < debris.length; i++) { const d = debris[i]; if (!d || d.rest) continue; ch = true;
    d.v.y -= 9.81 * dt; d.p.addScaledVector(d.v, dt); const wl = d.w.length(); if (wl > .01) { _dq.setFromAxisAngle(_tmp.copy(d.w).divideScalar(wl), wl * dt); d.q.premultiply(_dq); }
    const fl = d.s.y / 2; if (d.p.y < fl) { d.p.y = fl; d.v.y *= -.22; d.v.x *= .55; d.v.z *= .55; d.w.multiplyScalar(.5); if (d.v.lengthSq() < .25) d.rest = true; }
    debrisIM.setMatrixAt(i, _m4.compose(d.p, d.q, d.s)); }
  if (ch) debrisIM.instanceMatrix.needsUpdate = true;
}
// ---------- дом из плиток: каждая стена, окно и черепица разрушаются отдельно ----------
function addHouse(lx, lz, yaw, color, roofColor) {
  const C = SWT.C, h = { dmg: 0, pos: new V3(C.x + lx, 0, C.z + lz), yaw, m: new THREE.Matrix4(), inv: new THREE.Matrix4(), grid: {}, roof: {}, stat: new THREE.Group(), dead: 0, total: 0, collapsed: false, color };
  h.m.compose(h.pos, new THREE.Quaternion().setFromAxisAngle(Y, yaw), _s1); h.inv.copy(h.m).invert();
  const sides = { front: { n: 8, yaw: 0 }, back: { n: 8, yaw: Math.PI }, left: { n: 6, yaw: Math.PI / 2 }, right: { n: 6, yaw: -Math.PI / 2 } };
  const lpos = (side, c) => side === 'front' ? [-HW / 2 + TILE * (c + .5), -HD / 2 + WTH / 2] : side === 'back' ? [HW / 2 - TILE * (c + .5), HD / 2 - WTH / 2] : side === 'left' ? [-HW / 2 + WTH / 2, HD / 2 - TILE * (c + .5)] : [HW / 2 - WTH / 2, -HD / 2 + TILE * (c + .5)];
  for (const [side, sd] of Object.entries(sides)) { h.grid[side] = [];
    for (let r = 0; r < 4; r++) { h.grid[side][r] = [];
      for (let c = 0; c < sd.n; c++) {
        const [x, z] = lpos(side, c), tall = r % 2 === 1, door = side === 'front' && c === 3 && r < 2;
        const win = tall && !door && (sd.n === 8 ? c % 2 === 1 : (c === 1 || c === 4));
        const lm = new THREE.Matrix4().compose(new V3(x, ROWS[r][0] + ROWS[r][1] / 2, z), new THREE.Quaternion().setFromAxisAngle(Y, sd.yaw), _s1), wm = h.m.clone().multiply(lm);
        const t = { h, side, r, c, win, door, alive: true, glass: win, wm, center: new V3().setFromMatrixPosition(wm), out: new V3(0, 0, -1).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(Y, sd.yaw + yaw)), lx: x, lz: z };
        if (win) { t.fi = swIM.frame.count++; t.gi = swIM.glass.count++; swIM.frame.setMatrixAt(t.fi, wm); swIM.glass.setMatrixAt(t.gi, wm); }
        else { t.mk = tall ? 'tallS' : 'shortS'; t.sub = []; const rh = ROWS[r][1];
          for (let j = 0; j < 2; j++) for (let i2 = 0; i2 < 2; i2++) { const wm2 = wm.clone().multiply(new THREE.Matrix4().makeTranslation((i2 - .5) * TILE / 2, (j - .5) * rh / 2, 0));
            const sb = { alive: true, idx: swIM[t.mk].count++, center: new V3().setFromMatrixPosition(wm2) }; swIM[t.mk].setMatrixAt(sb.idx, wm2); swIM[t.mk].setColorAt(sb.idx, _dc.setHex(door ? 0x4a3020 : color).multiplyScalar(.88 + Math.random() * .16)); t.sub.push(sb); } }
        h.grid[side][r][c] = t; SWT.tiles.push(t); h.total++;
      } } }
  // скатная крыша из черепицы
  const run = HD / 2 + .45, sl = Math.hypot(run, RH), a = Math.atan2(RH, run);
  for (const s of [-1, 1]) { h.roof[s] = [];
    for (let r = 0; r < 3; r++) { h.roof[s][r] = [];
      for (let c = 0; c < 8; c++) { const tt = (r + .5) / 3;
        const lm = new THREE.Matrix4().compose(new V3(-HW / 2 - .2 + (HW + .4) / 8 * (c + .5), TOP + RH * tt + .06, s * run * (1 - tt)), new THREE.Quaternion().setFromEuler(new THREE.Euler(s < 0 ? -a : a, 0, 0)), new V3((HW + .4) / 8 / TILE, 1, 1)), wm = h.m.clone().multiply(lm);
        const t = { h, roofT: true, s, r, c, alive: true, wm, center: new V3().setFromMatrixPosition(wm), ri: swIM.roof.count++ };
        swIM.roof.setMatrixAt(t.ri, wm); swIM.roof.setColorAt(t.ri, _dc.setHex(roofColor).multiplyScalar(.9 + Math.random() * .15)); h.roof[s][r][c] = t; SWT.tiles.push(t); h.total++;
      } } }
  // перекрытия, фронтоны, мебель
  const st = h.stat; st.position.copy(h.pos); st.rotation.y = yaw; SWT.g.add(st); const roofM = new THREE.MeshStandardMaterial({ color: roofColor, roughness: .55, metalness: .35 });
  const box = (w, hh, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; st.add(m); return m; };
  h.slabs = []; for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const wm = h.m.clone().multiply(new THREE.Matrix4().makeTranslation(-HW / 2 + 1.25 + i * 2.5, 2.92, -HD / 2 + 1.25 + j * 2.5)); const sl = { h, i, j, alive: true, idx: swIM.slab.count++, center: new V3().setFromMatrixPosition(wm) }; if (i === 0 && j < 2) { sl.alive = false; swIM.slab.setMatrixAt(sl.idx, ZERO); } else swIM.slab.setMatrixAt(sl.idx, wm); h.slabs.push(sl); }
  h.slab = { set visible(v) { if (!v) for (const sl of h.slabs) killSlab(sl); } };   // межэтажное перекрытие из плит
  { const ceil = new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: .95 }); box(7.3, .06, HD - .4, 1.15, 2.72, 0, ceil); box(2.3, .06, 2.3, -3.65, 2.72, 2.4, ceil); }   // потолок первого этажа (с проёмом)
  { // деревянная лестница на второй этаж вдоль левой стены
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a5a40, roughness: .75 }), n = STAIR.n, run = (STAIR.z1 - STAIR.z0) / n, rise = (STAIR.y1 - .2) / n, sx = (STAIR.x0 + STAIR.x1) / 2, sw = STAIR.x1 - STAIR.x0;
    for (let k = 0; k < n; k++) { box(sw, .05, run + .03, sx, .2 + rise * (k + 1) - .025, STAIR.z0 + run * (k + .5), wood); box(sw - .04, rise, .03, sx, .2 + rise * (k + .5), STAIR.z0 + run * k + .015, wood); }
    const len = Math.hypot(STAIR.z1 - STAIR.z0, STAIR.y1 - .2), ang = Math.atan2(STAIR.y1 - .2, STAIR.z1 - STAIR.z0);
    for (const x of [STAIR.x0 + .04, STAIR.x1 - .04]) { const m = box(.07, .28, len, x, (STAIR.y1 + .2) / 2 - .12, (STAIR.z0 + STAIR.z1) / 2, wood); m.rotation.x = -ang; }   // косоуры
    const rail = (x0, z0, x1, z1, y0, y1) => { const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, m = box(.05, .05, Math.hypot(dx, dy, dz), (x0 + x1) / 2, (y0 + y1) / 2 + .9, (z0 + z1) / 2, wood); m.rotation.set(-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0, 'YXZ'); };
    rail(STAIR.x1 - .04, STAIR.z0, STAIR.x1 - .04, STAIR.z1, .2, STAIR.y1);   // перила лестницы
    for (let k = 0; k <= 6; k++) { const z = STAIR.z0 + (STAIR.z1 - STAIR.z0) * k / 6; box(.04, .9, .04, STAIR.x1 - .04, .2 + (STAIR.y1 - .2) * k / 6 + .45, z, wood); }
    rail(-2.48, -HD / 2 + .35, -2.48, 1.25, STAIR.y1, STAIR.y1); rail(STAIR.x1, 1.25, -2.48, 1.25, STAIR.y1, STAIR.y1);   // ограждение проёма на втором этаже
    for (let k = 0; k <= 5; k++) box(.04, .9, .04, -2.48, STAIR.y1 + .45, -HD / 2 + .35 + (1.25 + HD / 2 - .35) * k / 5, wood);
  } box(HW + .2, .2, HD + .2, 0, .1, 0, swMats.slab); box(HW - .1, .2, HD - .1, 0, TOP + .1, 0, swMats.slab);
  const gab = new THREE.Shape(); gab.moveTo(-run + .45, 0); gab.lineTo(run - .45, 0); gab.lineTo(0, RH - .1); gab.lineTo(-run + .45, 0);
  for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.ExtrudeGeometry(gab, { depth: WTH, bevelEnabled: false }).rotateY(Math.PI / 2), new THREE.MeshStandardMaterial({ color, roughness: .9 })); m.position.set(s * (HW / 2) - (s > 0 ? WTH : 0), TOP, 0); m.castShadow = true; st.add(m); }
  const brickM = new THREE.MeshStandardMaterial({ color: 0x8a4a36, roughness: .9 });
  box(.7, 2.2, .7, 2.6, TOP + RH * .55 + .6, 1.2, brickM); box(.85, .1, .85, 2.6, TOP + RH * .55 + 1.75, 1.2, swMats.slab);   // труба
  box(2.4, .1, 1.3, -.62, 2.35, -HD / 2 - .62, roofM); for (const sx of [-1.6, .36]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, 2.3, 8), swMats.frame); m.position.set(sx, 1.15, -HD / 2 - 1.15); m.castShadow = true; st.add(m); }   // козырёк над дверью
  box(1.3, .2, .9, -.62, .1, -HD / 2 - .55, swMats.slab);   // крыльцо
  for (const s2 of [-1, 1]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, HW + .4, 8).rotateZ(Math.PI / 2), swMats.frame); m.position.set(0, TOP - .02, s2 * (run - .02)); st.add(m); }   // водостоки
  const furn = new THREE.MeshStandardMaterial({ color: 0x6a5040, roughness: .8 }), sofa = new THREE.MeshStandardMaterial({ color: 0x4a5a6a, roughness: 1 });
  const partM = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(.92), roughness: .9 }), doorM = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: .7 }), knobM = new THREE.MeshStandardMaterial({ color: 0xc9b27a, roughness: .3, metalness: .8 });
  const zIn = HD / 2 - WTH, dz0 = PART_DZ - .5, dz1 = PART_DZ + .5; h.doors = [];
  const mkDoor = (hx, hz, w, hh, axis, sign) => {   // створка на петлях; axis 'x' — вдоль стены X, 'z' — вдоль Z
    const pv = new THREE.Group(); pv.position.set(hx, 0, hz); st.add(pv); const leaf = new THREE.Mesh(new THREE.BoxGeometry(axis === 'x' ? w : .05, hh, axis === 'x' ? .05 : w), doorM); leaf.position.set(axis === 'x' ? w / 2 : 0, hh / 2, axis === 'x' ? 0 : w / 2); leaf.castShadow = true; pv.add(leaf);
    const kn = new THREE.Mesh(new THREE.SphereGeometry(.035, 8, 6), knobM); kn.position.set(axis === 'x' ? w - .1 : .05, hh * .47, axis === 'x' ? .05 : w - .1); pv.add(kn);
    const d = { h, pv, open: 0, sign, broken: false, world: new V3(axis === 'x' ? hx + w / 2 : hx, 1, axis === 'x' ? hz : hz + w / 2).applyMatrix4(h.m) }; h.doors.push(d); return d; };
  for (const fy of [.2, STAIR.y1]) {
    box(1.6, .75, .9, -1.7, fy + .38, 1.2, furn); box(2.2, .8, .9, 2.4, fy + .4, 2.4, sofa); box(.5, 1.9, .9, 4.2, fy + .95, -2.6, furn);
    const top = fy < 1 ? 2.72 : TOP, hh = top - fy;   // стена между комнатами с дверным проёмом и дверью
    box(.1, hh, dz0 + zIn, PART_X, fy + hh / 2, (-zIn + dz0) / 2, partM); box(.1, hh, zIn - dz1, PART_X, fy + hh / 2, (zIn + dz1) / 2, partM); box(.1, hh - 2.1, 1, PART_X, fy + 2.1 + (hh - 2.1) / 2, PART_DZ, partM);
    const d = mkDoor(PART_X, dz0, 1, 2.08, 'z', fy < 1 ? 1 : -1); d.fy = fy; d.inner = true; d.pv.position.y = fy;
    for (const lx of [-1.6, 2.7]) {   // потолочные лампы
      const ly = top - .02, shade = box(.32, .1, .32, lx, ly - .2, fy < 1 ? 0 : -.4, new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: .6 })); shade.castShadow = false;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(.07, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffc070, emissiveIntensity: 6 })); bulb.position.set(lx, ly - .3, fy < 1 ? 0 : -.4); st.add(bulb);
      box(.015, .18, .015, lx, ly - .09, fy < 1 ? 0 : -.4, knobM).castShadow = false;
      SWT.lamps.push({ h, p: new V3(lx, ly - .45, fy < 1 ? 0 : -.4).applyMatrix4(h.m), bulb });
    }
  }
  { // входная дверь: проём вместо коричневой плитки, перемычка и створка, открывается внутрь
    for (const r of [0, 1]) { const t = h.grid.front[r][3]; for (const sb of t.sub) { sb.alive = false; swIM[t.mk].setMatrixAt(sb.idx, ZERO); } t.alive = false; t.doorway = true; h.total--; }
    box(TILE, .7, WTH, -TILE / 2 - .0, 2.55, -HD / 2 + WTH / 2, new THREE.MeshStandardMaterial({ color, roughness: .9 }));
    box(TILE + .12, .08, .12, -TILE / 2, 2.22, -HD / 2 + WTH / 2 - .1, doorM);
    const d = mkDoor(-TILE + .03, -HD / 2 + WTH / 2, TILE - .08, 2.18, 'x', -1); d.front = true; d.fy = .2; d.pv.position.y = .02; h.fdoor = d;
  }
  SWT.houses.push(h); return h;
}
function doorOpen(d) { return d.broken || d.open > .6; }
function doorsTick(dt) {   // двери открываются сами, когда подходит человек
  const who = [player.pos]; for (const c of SWT.cops) if (c.alive) who.push(c.g.position); for (const T of SWT.terr) if (T.alive && T.walkTo) who.push(T.mesh.position);
  for (const h of SWT.houses) { if (!h.doors || Math.abs(h.pos.x - player.pos.x) > 140 || Math.abs(h.pos.z - player.pos.z) > 140) continue;
    for (const d of h.doors) { if (d.broken) continue; let want = 0; for (const p of who) if (Math.abs(p.y + 1 - d.fy - 1) < 1.6 && Math.hypot(p.x - d.world.x, p.z - d.world.z) < 2.3) { want = 1; break; }
      const o0 = d.open; d.open = clamp(d.open + (want ? 2.2 : -1.2) * dt, 0, 1); if (o0 === 0 && d.open > 0) audio.play('lever1', { g: .35, rate: .7, dest: sfx.at(d.world, 6).dest }); if (o0 > .05 && d.open === 0) audio.play('wooddrop', { g: .35, rate: 1.3, dest: sfx.at(d.world, 6).dest });
      d.pv.rotation.y = d.sign * d.open * 1.5 * (d.front ? 1 : 1); } }
}
function killSlab(sl, from = null) {
  if (!sl.alive) return; sl.alive = false; swIM.slab.setMatrixAt(sl.idx, ZERO); swIM.slab.instanceMatrix.needsUpdate = true; sl.h.dmg += .5;
  for (let i = 0; i < 6; i++) spawnDebris(sl.center.clone().add(new V3(R2() * 2, 0, R2() * 2)), new V3(R2() * 3, -1 + Math.random() * 3, R2() * 3).add(from ? sl.center.clone().sub(from).setLength(3) : new V3()), .3 + Math.random() * .35, 0x8e8a82);
  fx('dust', sl.center.clone(), 3, 3, new V3(0, -.5, 0), 0x9a958c);
}
function tileHide(t) {   // убрать плитку из инстансов
  if (t.roofT) swIM.roof.setMatrixAt(t.ri, ZERO), swIM.roof.instanceMatrix.needsUpdate = true;
  else if (t.win) { swIM.frame.setMatrixAt(t.fi, ZERO); swIM.glass.setMatrixAt(t.gi, ZERO); swIM.frame.instanceMatrix.needsUpdate = swIM.glass.instanceMatrix.needsUpdate = true; }
  else { for (const sb of t.sub) if (sb.alive) { sb.alive = false; swIM[t.mk].setMatrixAt(sb.idx, ZERO); } swIM[t.mk].instanceMatrix.needsUpdate = true; }
}
function destroySub(t, sb, from, force = 1) {   // выбить четверть плитки: кусок стены
  if (!sb.alive) return false; sb.alive = false; swIM[t.mk].setMatrixAt(sb.idx, ZERO); swIM[t.mk].instanceMatrix.needsUpdate = true; t.h.dmg += .25;
  const dir0 = sb.center.clone().sub(from).normalize(), col0 = t.door ? 0x4a3020 : t.h.color;
  for (let i = 0; i < 3; i++) spawnDebris(sb.center.clone().add(new V3(R2() * .4, R2() * .4, R2() * .4)), dir0.clone().multiplyScalar(4 + Math.random() * 8 * force).add(new V3(R2() * 3, 2 + Math.random() * 4, R2() * 3)), .16 + Math.random() * .24, col0);   // куски кладки
  for (let i = 0; i < 4; i++) spawnDebris(sb.center.clone().add(new V3(R2() * .5, R2() * .5, R2() * .5)), dir0.clone().multiplyScalar(6 + Math.random() * 12 * force).add(new V3(R2() * 5, 1 + Math.random() * 6, R2() * 5)), .05 + Math.random() * .07, i % 2 ? 0x8a8478 : col0);   // крошка и щебень
  fx('dust', sb.center.clone().addScaledVector(t.out, .4), 1.8 + Math.random(), 2.6, dir0.clone().multiplyScalar(1.5).add(new V3(R2(), .6, R2())), 0xa49a8a);
  if (t.sub.every(x => !x.alive)) { t.alive = false; t.h.dead++; }
  return true;
}
function breakGlass(t, from) {
  if (!t.glass) return; t.glass = false; swIM.glass.setMatrixAt(t.gi, ZERO); swIM.glass.instanceMatrix.needsUpdate = true;
  for (let i = 0; i < 7; i++) spawnDebris(t.center.clone().add(new V3(R2(), R2() * 1.2, R2())), t.out.clone().multiplyScalar(-2 - Math.random() * 3).add(from ? t.center.clone().sub(from).setLength(4) : new V3()).add(new V3(R2() * 3, Math.random() * 2, R2() * 3)), .12, 0x9fb4c8);
  sfx.glass(t.center);
}
function destroyTile(t, from, force = 1) {
  if (!t.alive) return false;
  if (t.sub) { for (const sb of t.sub) destroySub(t, sb, from || t.center.clone().add(t.out), force); return true; }
  t.alive = false; t.h.dead++; t.h.dmg++; tileHide(t);
  const col = t.roofT ? 0x8a3b2a : t.door ? 0x5a3a22 : t.h.color, n = t.roofT ? 3 : 5;
  for (let i = 0; i < n; i++) { const dir = t.center.clone().sub(from || t.center.clone().add(t.out || Y)).normalize(); spawnDebris(t.center.clone().add(new V3(R2(), R2(), R2())), dir.multiplyScalar(4 + Math.random() * 9 * force).add(new V3(R2() * 4, 2 + Math.random() * 5, R2() * 4)), .25 + Math.random() * .35, col); }
  if (t.win) breakGlass(t, from);
  return true;
}
// столкновение с домами: стены, перекрытия, крыша; в выбитые окна и проломы можно влететь
function segHouse(a, b) {   // первая точка отрезка внутри стены или стекла (шаг 0,25 м, только у ближних домов)
  if (!SWT.houses.some(h => Math.abs((a.x + b.x) / 2 - h.pos.x) < 9 + Math.abs(a.x - b.x) / 2 && Math.abs((a.z + b.z) / 2 - h.pos.z) < 9 + Math.abs(a.z - b.z) / 2)) return null;
  const n = Math.min(80, Math.ceil(a.distanceTo(b) / .25)), q = new V3();
  for (let i = 1; i <= n; i++) { q.lerpVectors(a, b, i / n); const hh = houseHit(q); if (hh) { hh.at = q.clone(); return hh; } }
  return null;
}
function houseHit(p) {
  for (const h of SWT.houses) {
    if (Math.abs(p.x - h.pos.x) > 9 || Math.abs(p.z - h.pos.z) > 9) continue;
    const l = _tmp.copy(p).applyMatrix4(h.inv), x = l.x, y = l.y, z = l.z;
    if (Math.abs(x) > HW / 2 + .5 || Math.abs(z) > HD / 2 + .5 || y > TOP + RH + .3 || y < 0) continue;
    if (y < TOP) {
      if (Math.abs(x) > HW / 2 + .02 || Math.abs(z) > HD / 2 + .02) continue;
      if (Math.abs(y - 2.92) < .17 && !h.collapsed) { const sl = h.slabs[clamp(Math.floor((x + HW / 2) / 2.5), 0, 3) * 3 + clamp(Math.floor((z + HD / 2) / 2.5), 0, 2)]; if (sl.alive) return { h, kind: 'slab', sl }; }
      const row = y < .9 ? 0 : y < 2.9 ? 1 : y < 3.8 ? 2 : 3, rb = ROWS[row][0];
      let side = null, c = 0, u = 0;
      if (z < -HD / 2 + WTH) { side = 'front'; c = Math.floor((x + HW / 2) / TILE); u = x - (-HW / 2 + TILE * (c + .5)); }
      else if (z > HD / 2 - WTH) { side = 'back'; c = Math.floor((HW / 2 - x) / TILE); u = (HW / 2 - TILE * (c + .5)) - x; }
      else if (x < -HW / 2 + WTH) { side = 'left'; c = Math.floor((HD / 2 - z) / TILE); u = (HD / 2 - TILE * (c + .5)) - z; }
      else if (x > HW / 2 - WTH) { side = 'right'; c = Math.floor((z + HD / 2) / TILE); u = z - (-HD / 2 + TILE * (c + .5)); }
      if (!side) { if (!h.collapsed && Math.abs(x - PART_X) < .07 && h.doors) { const fl = y >= 2.76 ? STAIR.y1 : .2, top = y >= 2.76 ? TOP : 2.72, d = h.doors.find(q => q.inner && q.fy === fl);
          if (y > fl && y < top && !(Math.abs(z - PART_DZ) < .5 && y - fl < 2.1 && d && doorOpen(d))) return { h, kind: 'part' }; } continue; }
      const t = h.grid[side][row]?.[clamp(c, 0, h.grid[side][row].length - 1)];
      if (t && t.doorway && h.fdoor && !doorOpen(h.fdoor) && y < 2.2) return { h, kind: 'part' };
      if (!t || !t.alive) continue;
      if (t.win) { const v = y - rb; if (Math.abs(u) < TILE / 2 - .22 && v > .12 && v < 1.72) { if (t.glass) return { h, kind: 'glass', t }; continue; } }
      if (t.sub) { const sb = t.sub[(y - rb >= ROWS[row][1] / 2 ? 2 : 0) + (u >= 0 ? 1 : 0)]; if (!sb.alive) continue; }
      return { h, kind: 'wall', t };
    }
    const run = HD / 2 + .45, rh = TOP + RH * (1 - Math.abs(z) / run);   // крыша
    if (Math.abs(x) < HW / 2 + .2 && Math.abs(z) < run && y < rh + .12) {
      if (y > rh - .35) { const s = z < 0 ? -1 : 1, r = clamp(Math.floor((1 - Math.abs(z) / run) * 3), 0, 2), c = clamp(Math.floor((x + HW / 2 + .2) / ((HW + .4) / 8)), 0, 7), t = h.roof[s][r][c]; if (t.alive) return { h, kind: 'wall', t }; }
      if (Math.abs(x) > HW / 2 - WTH && !h.collapsed) return { h, kind: 'wall' };
    }
  }
  return garageHit(p);
}
function freeSpot(p) { const q = p.clone(); for (let i = 0; i < 12 && houseHit(q); i++) { const h = SWT.houses.reduce((a, b) => a.pos.distanceTo(q) < b.pos.distanceTo(q) ? a : b); q.add(q.clone().sub(h.pos).setY(0).normalize().multiplyScalar(.5)); } return q; }
function garageHit(p) {
  for (const G of SWT.garages) { if (Math.abs(p.x - G.g.position.x) > 5 || Math.abs(p.z - G.g.position.z) > 5) continue;
    const l = _tmp.copy(p).applyMatrix4(G.inv), { W, D, H } = G.g.userData.size; if (Math.abs(l.x) > W / 2 + .12 || Math.abs(l.z) > D / 2 + .12 || l.y > H + .2 || l.y < 0) continue;
    if (!G.broken) return { kind: 'wall', garage: G };
    if (Math.abs(l.x) > W / 2 - .15 || l.z > D / 2 - .15) return { kind: 'wall', garage: G }; }
  return null;
}
function breakGarage(G, p, k = 1) {
  if (G.broken) return; G.broken = true; { const q = sfx.at(G.g.position, 30); audio.play('garage', { g: 1.2, rate: .8, at: q.at, dest: q.dest }); } G.g.userData.gate.visible = false; G.g.userData.roof.visible = false;
  for (let i = 0; i < 26; i++) spawnDebris(G.g.position.clone().add(new V3(R2() * 3, 1 + Math.random() * 2, R2() * 5)), new V3().subVectors(G.g.position, p).setY(0).setLength(4 + Math.random() * 8 * k).add(new V3(R2() * 4, 3 + Math.random() * 5, R2() * 4)), .15 + Math.random() * .4, i % 3 ? 0x8a8e8c : 0x3a3a3c);
  SWT.fires.push({ p: G.g.position.clone().setY(1), t: 25 + Math.random() * 20, acc: 0 });
}
function shielded(a, b, skipH = null) { const d = a.distanceTo(b), n = Math.ceil(d / .45); for (let i = 1; i < n; i++) { const h = houseHit(new V3().lerpVectors(a, b, i / n)); if (h && (h.kind === 'wall' || h.kind === 'slab' || h.kind === 'part') && !(skipH && h.h === skipH && i > n - 6)) return true; } return false; }
// взрыв боевой части: проломы, стёкла, черепица, обрушение, пожар, машины, деревья, заборы, люди
function swatBlast(p, k = 1) {
  for (const h of SWT.houses) for (const d of h.doors || []) if (!d.broken && d.world.distanceTo(p) < 3.2 * k + 1) { d.broken = true; d.pv.visible = false; spawnDebris(d.world.clone(), d.world.clone().sub(p).setLength(6), .4, 0x6b4a32); }
  let broke = 0, kills = 0; const alive0 = swAlive();
  const inside = SWT.houses.filter(h => { const l = p.clone().applyMatrix4(h.inv); return Math.abs(l.x) < HW / 2 && Math.abs(l.z) < HD / 2 && l.y < TOP + RH; });   // в замкнутом объёме ударная волна сильнее
  for (const t of SWT.tiles) { if (!t.alive) continue; const d = t.center.distanceTo(p), R = 2.8 * k * (inside.includes(t.h) ? 1.5 : 1);
    if (inside.includes(t.h) && t.win && t.glass) breakGlass(t, p);
    if (t.sub) { if (d < R + 1.2) for (const sb of t.sub) { if (!sb.alive) continue; const ds = sb.center.distanceTo(p), Rn = R * (.62 + Math.random() * .6); if (ds < Rn && Math.random() < 1.1 - (ds / Rn) ** 2) { destroySub(t, sb, p, k); broke++; } } continue; }   // неровный край пролома
    if (d < R && Math.random() < 1.15 - (d / R) ** 2) { if (destroyTile(t, p, k)) broke++; }
    else if (t.win && t.glass && d < 3.4 * k * 2.6) breakGlass(t, p); }
  for (const h of SWT.houses) for (const sl of h.slabs) if (sl.alive && sl.center.distanceTo(p) < 2.4 * k && Math.random() < .8) killSlab(sl, p);
  for (const G of SWT.garages) if (G.g.position.distanceTo(p) < 5.5 * k) breakGarage(G, p, k);
  if (SWT.cache && !SWT.cache.dead && SWT.cache.g.position.distanceTo(p) < 4 * k) destroyCache(p);
  for (const H of SWT.hostages) if (H.alive && H.g.position.clone().setY(1).distanceTo(p) < (shielded(p, H.g.position.clone().setY(1)) ? 2 : 5.5) * k) hostageDown(H);
  for (const h of SWT.houses) { if (!h.collapsed && h.dmg > h.total * .3) startCollapse(h); }
  if (broke >= 6) SWT.fires.push({ p: freeSpot(p), t: 35 + Math.random() * 25, acc: 0 });
  for (const T of SWT.terr) { if (!T.alive) continue; const tp = T.mesh.position.clone().add(new V3(0, 1.1, 0)), d = tp.distanceTo(p);
    if (d < (shielded(p, tp) ? 2.3 : 6.2) * k) { killTerr(T, p); kills++; } }
  kills = Math.max(kills, alive0 - swAlive());
  for (const c of SWT.cars) if (!c.wreck && c.mesh.position.distanceTo(p) < 7.5 * k) wreckCar(c, p);
  for (const tr of SWT.trees) { const d = tr.g.position.distanceTo(p.clone().setY(0)); if (d < 2.4 * k && !tr.gone) shatterTree(tr, p); else if (d < 7 * k && !tr.fall) { tr.fall = 0.001; tr.axis = new V3().subVectors(tr.g.position, p).setY(0).normalize().cross(Y).negate(); } }
  for (const f of SWT.fences) if (f.mesh.visible && f.mesh.position.distanceTo(p) < 4.5 * k) { f.mesh.visible = false; for (let i = 0; i < 6; i++) spawnDebris(f.mesh.position.clone().add(new V3(R2() * 2, .6, R2() * 2)), new V3().subVectors(f.mesh.position, p).setY(0).setLength(6 + Math.random() * 6).add(new V3(0, 3 + Math.random() * 4, 0)), .35, 0x7a5a38); }
  return kills;
}
function startCollapse(h) {   // обрушение: верхние ряды и крыша падают каскадом
  h.collapsed = true; h.slab.visible = false; const list = SWT.tiles.filter(t => t.h === h && t.alive).sort((a, b) => b.center.y - a.center.y);
  list.forEach((t, i) => SWT.collapse.push({ t, at: i * .02 + Math.random() * .3 }));
  for (const T of SWT.terr) if (T.alive && T.h === h) killTerr(T, h.pos.clone().setY(3));
  for (let i = 0; i < 16; i++) fx('dust', h.pos.clone().add(new V3(R2() * 12, 1 + Math.random() * 4, R2() * 10)), 7, 6, new V3(R2() * 4, 1.5, R2() * 4), 0xa89a86);
  h.stat.children.forEach(o => { if (o.geometry?.type === 'ExtrudeGeometry') o.visible = false; });
  SWT.fires.push({ p: h.pos.clone().setY(1.5), t: 60, acc: 0, big: true }); plumes.push({ p: h.pos.clone().setY(3), t: 4, acc: 0, k: 2.2 }); sfx.collapse(h.pos);
}
// полиция: прячется за машинами и стенами, выглядывает, стреляет только по видимым целям, группы продвигаются и зачищают дома
function copScan(c, base) {
  c.target = null; let bd = 1e9;
  for (const T of SWT.terr) { if (!T.alive || (T.state !== 'peek' && !T.outside) || T.h.collapsed) continue; const tp = T.mesh.position.clone().add(new V3(0, 1.45, 0)), d = tp.distanceTo(base); if (d > 170 || d > bd) continue; if (!shielded(base, tp)) { bd = d; c.target = T; } }
}
function copFire(c, base, dt) {
  c.cool -= dt; c.pause -= dt;
  const T = c.target; if (!T || !T.alive || (T.state !== 'peek' && !T.outside)) return false;
  const tp = T.mesh.position.clone().add(new V3(0, 1.45, 0)), to = tp.clone().sub(base); c.g.rotation.y = Math.atan2(-to.x, -to.z); c.g.userData.arms.rotation.x = Math.atan2(to.y, Math.hypot(to.x, to.z));
  if (c.pause > 0 || c.cool > 0) return true; c.cool = .11 + Math.random() * .06; c.burst++;
  if (c.burst > 3 + Math.random() * 4) { c.burst = 0; c.pause = .6 + Math.random() * 1.6; return true; }
  const o = c.g.userData.muzzle.getWorldPosition(new V3()), d = to.length(), miss = .6 + d * .02;
  shoot(o, tp.clone().add(new V3(R2() * miss, R2() * miss, R2() * miss)).sub(o).normalize(), null, ALLY_AK); if (Math.random() < .5) sfx.distGun(o, false);
  if (Math.random() < c.acc * 80 / Math.max(30, d)) { killTerr(T, o, true); flashWarn('Полиция обезвредила террориста', true); }
  return true;
}
function coverFor(obj, from) { return obj.clone().add(obj.clone().sub(from).setY(0).normalize().multiplyScalar(1.7)).setY(0); }   // точка за укрытием, со стороны от угрозы
function poseSoldier(g, crouch, ph = 0, amt = 0) {   // бёдра и колени сгибаются, корпус опускается, стопы остаются на земле
  const L = g.userData.legs; if (!L) return;
  L.forEach((l, i) => { const w = Math.sin(ph + (i ? Math.PI : 0)) * amt; l.hip.rotation.x = crouch * 1.25 + w * .55; l.knee.rotation.x = -crouch * 2.1 - Math.max(0, -w) * .8; });
  const th = crouch * 1.25, tk = th - crouch * 2.1; g.userData.body.position.y = -(.89 - (.4 * Math.cos(th) + .49 * Math.cos(tk))) * .98;
  g.userData.lean && (g.userData.lean.rotation.x = -crouch * .22);
}
function addCop(pos, face, team = null) {
  const g = new THREE.Group(); buildSoldier(g, 'police'); g.position.copy(pos); SWT.g.add(g); SWT.police.push(g);
  const c = { crouch: 1, walk: 0, g, alive: true, cover: pos.clone(), face: face.clone(), state: 'cover', t: Math.random() * 3, cool: 0, burst: 0, pause: 0, target: null, scan: Math.random(), acc: .0025, team, fallT: 0 };
  SWT.cops.push(c); return c;
}
function policeTick(dt) {
  for (const c of SWT.cops) {
    if (!c.alive) { if (c.fallT < 1) { c.fallT = Math.min(1, c.fallT + dt * 2); c.g.rotation.x = -c.fallT * Math.PI / 2; poseSoldier(c.g, 0); } continue; }
    if (c.inside) continue;
    const body = c.g.userData.body;
    if (c.state === 'move') {   // перебежка пригнувшись к следующему укрытию
      const to = c.dest.clone().sub(c.g.position).setY(0), d = to.length();
      if (d < .3) { c.state = 'cover'; c.cover.copy(c.dest); c.t = 1 + Math.random() * 2; } else { const np = c.g.position.clone().addScaledVector(to.normalize(), Math.min(d, 2.1 * dt)); if (!houseHit(np.clone().setY(1))) c.g.position.copy(np); else c.dest.copy(c.g.position); c.g.rotation.y = Math.atan2(-to.x, -to.z); }
      c.crouch += (.45 - c.crouch) * Math.min(1, dt * 6); c.walk = (c.walk || 0) + dt * 9; poseSoldier(c.g, c.crouch, c.walk, .9); continue;
    }
    c.t -= dt; c.scan -= dt;
    const tside = new V3(-(c.face.z - c.cover.z), 0, c.face.x - c.cover.x).normalize(), peekPos = c.cover.clone().addScaledVector(tside, c.peekSide || 1.3);
    const moving = c.g.position.distanceTo(c.state === 'cover' ? c.cover : peekPos) > .15; c.walk = (c.walk || 0) + dt * (moving ? 9 : 0);
    if (c.state === 'cover') { c.g.position.lerp(c.cover, Math.min(1, dt * 5)); c.crouch += (1 - c.crouch) * Math.min(1, dt * 6); poseSoldier(c.g, c.crouch, c.walk, moving ? .6 : 0); if (c.t <= 0) { c.state = 'peek'; c.t = 2 + Math.random() * 2.5; c.peekSide = Math.random() < .5 ? 1.3 : -1.3; } }
    else { c.g.position.lerp(peekPos, Math.min(1, dt * 5)); c.crouch += (.12 - c.crouch) * Math.min(1, dt * 6); poseSoldier(c.g, c.crouch, c.walk, moving ? .6 : 0);
      if (c.scan <= 0) { c.scan = .7 + Math.random() * .4; copScan(c, c.g.position.clone().add(new V3(0, 1.5, 0))); }
      const firing = copFire(c, c.g.position.clone().add(new V3(0, 1.5, 0)), dt);
      if (!firing) { const f = c.face.clone().sub(c.g.position); c.g.rotation.y = Math.atan2(-f.x, -f.z); }
      if (c.t <= 0) { c.state = 'cover'; c.t = 1.5 + Math.random() * 3; } }
  }
  // группы: держат дом под огнём, когда окна молчат — перебежка ближе; у дома — светошумовая и зачистка
  for (const tm of SWT.teams) {
    const live = tm.members.filter(m => m.alive); if (!live.length) continue;
    if (!tm.house || tm.house.collapsed || !SWT.terr.some(T => T.alive && T.h === tm.house)) {
      const cen = live[0].g.position; tm.house = SWT.houses.filter(h => !h.collapsed && SWT.terr.some(T => T.alive && T.h === h)).sort((a, b) => a.pos.distanceTo(cen) - b.pos.distanceTo(cen))[0] || null; tm.state = 'hold'; tm.quiet = 0;
      if (!tm.house) continue;
    }
    const H = tm.house, door = H.grid.front[0][3], doorP = door.center.clone().setY(0).addScaledVector(door.out, 2.4);
    if (tm.state === 'hold') {
      const loud = SWT.terr.some(T => T.alive && T.h === H && T.state === 'peek'); tm.quiet = loud ? 0 : tm.quiet + dt;
      if (tm.quiet > 9 && live.every(m => m.state !== 'move')) {
        const lead = live[0].g.position, dist = lead.distanceTo(doorP);
        if (dist < 9) { tm.state = 'breach'; tm.t = 2; for (const [i, m] of live.entries()) { m.state = 'move'; m.dest = doorP.clone().add(new V3(R2() * 2, 0, R2() * 2)).addScaledVector(door.out, i * .6); } continue; }
        // следующее укрытие: машина, дерево или угол дома ближе к цели
        const cands = [...SWT.cars.map(c => c.mesh.position), ...SWT.trees.filter(t => !t.gone).map(t => t.g.position), ...SWT.houses.filter(h => h !== H && !h.collapsed).flatMap(h => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => new V3(a * (HW / 2 + .6), 0, b * (HD / 2 + .6)).applyMatrix4(h.m))), doorP];
        let best = null, bs = 1e9; for (const q of cands) { const dq = q.distanceTo(doorP), step = q.distanceTo(lead); if (dq < dist - 5 && step < 30 && step + dq < bs) { bs = step + dq; best = q; } }
        best = best || lead.clone().lerp(doorP, .45);
        for (const [i, m] of live.entries()) { m.state = 'move'; m.dest = (best === doorP ? doorP.clone() : coverFor(best, H.pos)).add(new V3(R2() * 1.6, 0, R2() * 1.6)); m.face.copy(H.pos); }
        tm.quiet = 0;
      }
    } else if (tm.state === 'breach') {
      if (live.some(m => m.state === 'move')) continue; tm.t -= dt;
      if (tm.t <= 0) { fx('flash', door.center.clone(), 4, .2); sfx.flashbang(door.center); destroyTile(door, door.center.clone().addScaledVector(door.out, 2), .6); destroyTile(H.grid.front[1][3], door.center.clone().addScaledVector(door.out, 2), .6);
        for (const m of live) { m.inside = true; m.g.position.copy(H.pos).add(new V3(R2() * 6, Math.random() < .5 ? 0 : 2.92, R2() * 4)); poseSoldier(m.g, .3); }
        tm.state = 'clear'; flashWarn('Полиция зачищает дом', true); }
    } else if (tm.state === 'clear') {
      const foes = SWT.terr.filter(T => T.alive && T.h === H);
      if (Math.random() < dt * 6) { const a = live[(Math.random() * live.length) | 0].g.position.clone().add(new V3(0, 1.4, 0)); shoot(a, new V3(R2(), R2() * .3, R2()).normalize(), null, ALLY_AK); sfx.distGun(a, false); }
      for (const T of foes) if (Math.random() < dt * .12 * live.length / 3) killTerr(T, H.pos, true);
      if (foes.length && Math.random() < dt * .02) { const m = live[(Math.random() * live.length) | 0]; m.alive = false; m.inside = false; m.fallT = 0; flashWarn('Полицейский ранен'); }
      if (!foes.length || H.collapsed) { for (const [i, m] of live.entries()) { m.inside = false; m.g.position.copy(doorP).add(new V3(R2() * 2, 0, R2() * 2)); m.cover.copy(m.g.position); m.state = 'cover'; } flashWarn('Дом зачищен', true); score += 400; hud(); tm.house = null; }
    }
  }
}
function killTerr(T, from, quiet = false) { if (!T.alive) return; T.alive = false; T.fallT = 0; T.fallDir = Math.atan2(T.mesh.position.x - from.x, T.mesh.position.z - from.z); score += quiet ? 150 : 300; hud(); }
function wreckCar(c, p) {
  c.wreck = true; c.mesh.material.color.set(0x1b1714); c.mesh.material.roughness = 1; c.mesh.material.metalness = .15;
  c.vy = 4 + Math.random() * 3; c.spin = new V3(R2() * 2, R2() * 1.5, R2() * 2); c.boomT = 1 + Math.random() * 2;
  SWT.fires.push({ p: c.mesh.position.clone().setY(1), t: 30 + Math.random() * 20, acc: 0 });
  for (let i = 0; i < 8; i++) spawnDebris(c.mesh.position.clone().setY(1), new V3().subVectors(c.mesh.position, p).setY(0).setLength(5 + Math.random() * 8).add(new V3(R2() * 4, 4 + Math.random() * 5, R2() * 4)), .3, i < 3 ? 0x9fb4c8 : c.col);
}
function shatterTree(tr, p) { tr.gone = true; tr.g.visible = false; for (let i = 0; i < 10; i++) spawnDebris(tr.g.position.clone().add(new V3(R2(), 1 + Math.random() * 4, R2())), new V3().subVectors(tr.g.position, p).setY(0).setLength(4 + Math.random() * 8).add(new V3(R2() * 3, 3 + Math.random() * 5, R2() * 3)), .4, i < 4 ? 0x4a3a2a : 0x3f6a2c); }
function swatTree(x, z) {
  const g = new THREE.Group(); g.position.set(SWT.C.x + x, 0, SWT.C.z + z); const hgt = 4 + Math.random() * 2.5;
  const tr = new THREE.Mesh(new THREE.CylinderGeometry(.14, .26, hgt, 8).translate(0, hgt / 2, 0), swMats.bark); tr.castShadow = true; g.add(tr);
  for (let i = 0; i < 5; i++) { let gg = new THREE.IcosahedronGeometry(1.2 + Math.random() * 1.1, 3); gg.deleteAttribute('uv'); gg.deleteAttribute('normal'); gg = mergeVertices(gg); const pa = gg.attributes.position; for (let k = 0; k < pa.count; k++) { const v = new V3().fromBufferAttribute(pa, k); v.multiplyScalar(1 + (Math.sin(v.x * 3.1 + v.y * 2.3) * Math.cos(v.z * 2.7 - v.y) ) * .12 + Math.random() * .05); pa.setXYZ(k, v.x, v.y, v.z); } gg.computeVertexNormals(); const c = new THREE.Mesh(gg, swMats.leaf); c.position.set(R2() * 1.6, hgt - .3 + Math.random() * 1.6, R2() * 1.6); c.castShadow = true; g.add(c); }
  g.rotation.y = Math.random() * 6; SWT.g.add(g); SWT.trees.push({ g, fall: 0, gone: false });
}
function swatFence(x, z, yaw, len) {
  const parts = [new THREE.BoxGeometry(len, .08, .05).translate(0, .45, 0), new THREE.BoxGeometry(len, .08, .05).translate(0, 1.05, 0)];
  for (let i = 0; i <= len / .18; i++) parts.push(new THREE.BoxGeometry(.09, 1.35, .025).translate(-len / 2 + i * .18, .68, .04));
  const m = new THREE.Mesh(mergeGeometries(parts.map(nonIdx)), swMats.wood); m.position.set(SWT.C.x + x, 0, SWT.C.z + z); m.rotation.y = yaw; m.castShadow = true; SWT.g.add(m); SWT.fences.push({ mesh: m });
}
let swCarG = null;
function swatCar(x, z, yaw, col, kind = 'sedan', police = false) {
  swCarG = swCarG || carGeometries();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, color: col, roughness: .3, metalness: .55, envMapIntensity: 1.1 });
  const m = new THREE.Mesh(swCarG[kind], mat); m.position.set(SWT.C.x + x, 0, SWT.C.z + z); m.rotation.y = yaw; m.castShadow = true; m.receiveShadow = true; SWT.g.add(m);
  const c = { mesh: m, col, wreck: false, vy: 0, police };
  if (police) {   // полицейская: синяя полоса, «люстра» с мигалками
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.72, .16, 3.2), new THREE.MeshStandardMaterial({ color: 0x1846b8, roughness: .4 })); stripe.position.set(0, .78, 0); m.add(stripe);
    const bar = new THREE.Group(); bar.position.set(0, 1.47, -.1); m.add(bar);
    const lb = new THREE.Mesh(new THREE.BoxGeometry(.5, .1, .22), new THREE.MeshBasicMaterial({ color: new THREE.Color(.2, .4, 1).multiplyScalar(6), toneMapped: false })), lr = lb.clone(); lr.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .12, .08).multiplyScalar(6), toneMapped: false });
    lb.position.x = -.28; lr.position.x = .28; bar.add(lb, lr);
    for (const [m, col] of [[lb, 0x3a6dff], [lr, 0xff2a1a]]) { const hs = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: new THREE.Color(col).multiplyScalar(2.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); hs.scale.setScalar(2.6); m.add(hs); }
    SWT.lights.push({ lb, lr, ph: Math.random() * 6, car: m });
  }
  SWT.cars.push(c); return c;
}
function swatPerson(x, z, yaw, kind) { const g = new THREE.Group(); buildSoldier(g, kind); g.position.set(SWT.C.x + x, 0, SWT.C.z + z); g.rotation.y = yaw; SWT.g.add(g); return g; }
function clearSwat() {
  for (const h of SWT.houses) SWT.g.remove(h.stat);
  for (const o of [...SWT.g.children]) if (!Object.values(swIM).includes(o) && o !== debrisIM) SWT.g.remove(o);
  for (const k in swIM) swIM[k].count = 0; for (let i = 0; i < CAP.debris; i++) debrisIM.setMatrixAt(i, ZERO); debrisIM.instanceMatrix.needsUpdate = true; debris.length = 0; debrisN = 0;
  Object.assign(SWT, { lamps: [], houses: [], tiles: [], terr: [], cars: [], trees: [], fences: [], fires: [], police: [], lights: [], collapse: [], cops: [], teams: [], garages: [], hostages: [], docs: [], cache: null, hostH: null, got: 0, failT: 0, outT: 0, done: false, nextT: 0 });
  for (const q of projs) scene.remove(q.mesh); projs.length = 0; agsG.visible = false; morG.visible = false; morMark.visible = false;
}
let cityObjs = [];
function setCityVisible(v) { for (const o of cityObjs) o.visible = v; for (const m of carMeshes) m.visible = v; if (!v) nightFx.visible = false; else nightFx.visible = night; }
const ruralMats = {
  gravel: new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#7d7466'; x.fillRect(0, 0, w, h); for (let i = 0; i < 5000; i++) { const v = 80 + Math.random() * 110 | 0; x.fillStyle = `rgb(${v},${v * .94 | 0},${v * .84 | 0})`; const r = .6 + Math.random() * 2.2; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, r, 0, 7); x.fill(); } }), roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  mud: new THREE.MeshStandardMaterial({ color: 0x3e3226, roughness: .9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  track: new THREE.MeshStandardMaterial({ color: 0x2e261e, roughness: .85, transparent: true, opacity: .75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  puddle: new THREE.MeshStandardMaterial({ color: 0x252b30, roughness: .04, metalness: .35, envMapIntensity: 1.5, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }),
  stone: new THREE.MeshStandardMaterial({ color: 0x7a766e, roughness: .95 }),
  bark: new THREE.MeshStandardMaterial({ color: 0x3e3226, roughness: 1 }), crown: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .9 }), pine: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .9 })
};
ruralMats.gravel.map.wrapS = ruralMats.gravel.map.wrapT = THREE.RepeatWrapping;
function blob(r, n = 16, j = .35) { const sh = new THREE.Shape(); for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, rr = r * (1 - j / 2 + Math.random() * j); i ? sh.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : sh.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } return new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2); }
function ribbon(pts, w, mat, y = .03) {   // полоса по точкам (дорога, колея)
  const pos = [], uv = []; let L = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], t = new V3().subVectors(b, a).setY(0).normalize(), n = new V3(-t.z, 0, t.x); if (i) L += pts[i].distanceTo(pts[i - 1]);
    const l = pts[i].clone().addScaledVector(n, w / 2), r = pts[i].clone().addScaledVector(n, -w / 2); pos.push(l.x, y, l.z, r.x, y, r.z); uv.push(0, L / 4, w / 4, L / 4); }
  const idx = []; for (let i = 0; i < pts.length - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; SWT.g.add(m); return m;
}
function curve(a, b, bend) { const out = [], mid = a.clone().lerp(b, .5).add(bend); for (let i = 0; i <= 16; i++) { const t = i / 16; out.push(a.clone().multiplyScalar((1 - t) ** 2).addScaledVector(mid, 2 * t * (1 - t)).addScaledVector(b, t * t)); } return out; }
function buildCountryside(x0, x1, z0, z1) {
  const C = SWT.C, W2 = (p) => new V3(C.x + p[0], 0, C.z + p[1]);
  // гравийная дорога: одна дорога из леса через всю деревню
  const road = []; for (let x = x0 - 420; x <= x1 + 20; x += 10) road.push(W2([x, Math.sin(x * .012) * 3 * (x < x0 ? 1 : 0)]));
  ribbon(road, 6.5, ruralMats.gravel, .025);
  // следы машин оцепления: от дороги к каждой машине, по две колеи
  for (const c of SWT.cars.filter(c => c.police)) { const p = c.mesh.position, from = new V3(clamp(p.x, C.x + x0 - 60, C.x + x1), 0, C.z);
    for (const off of [-.8, .8]) { const side = new V3(-(p.z - from.z), 0, p.x - from.x).normalize().multiplyScalar(off); ribbon(curve(from.clone().add(side), p.clone().add(side), new V3(R2() * 14, 0, R2() * 14)), .32, ruralMats.track, .04); } }
  for (const off of [-1.4, 1.4]) ribbon(road.map(q => q.clone().add(new V3(0, 0, off))), .3, ruralMats.track, .035);
  // грязь, лужи, камни
  for (let i = 0; i < 34; i++) { const m = new THREE.Mesh(blob(1.5 + Math.random() * 4), ruralMats.mud); m.position.copy(W2([x0 - 60 + Math.random() * (x1 - x0 + 120), R2() * (z1 - z0 + 40)])).setY(.02); m.rotation.y = Math.random() * 6; m.receiveShadow = true; SWT.g.add(m); }
  for (let i = 0; i < 16; i++) { const m = new THREE.Mesh(blob(.8 + Math.random() * 2.2, 18, .5), ruralMats.puddle); const q = i < 8 ? W2([x0 - 200 + Math.random() * (x1 - x0 + 200), R2() * 5]) : W2([x0 - 40 + Math.random() * (x1 - x0 + 80), R2() * (z1 - z0)]); m.position.copy(q).setY(.045); m.rotation.y = Math.random() * 6; SWT.g.add(m); }
  { const n = 520, im = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), ruralMats.stone, n); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new V3();
    for (let i = 0; i < n; i++) { const onRoad = i < 260, p = onRoad ? road[(Math.random() * road.length) | 0].clone().add(new V3(R2() * 8, 0, (Math.random() < .5 ? -1 : 1) * (2.8 + Math.random() * 2))) : W2([x0 - 80 + Math.random() * (x1 - x0 + 160), R2() * (z1 - z0 + 60)]);
      const s0 = .05 + Math.random() ** 3 * .45; sc.set(s0 * (1 + Math.random()), s0 * (.5 + Math.random() * .5), s0 * (1 + Math.random())); q.setFromEuler(new THREE.Euler(Math.random() * 3, Math.random() * 6, Math.random() * 3)); im.setMatrixAt(i, m4.compose(p.setY(sc.y * .4), q, sc)); }
    im.castShadow = true; im.receiveShadow = true; SWT.g.add(im); }
  // лес вокруг деревни: лиственные и ели, просека под дорогу
  const crownG = mergeGeometries([0, 1, 2].map(k => { let g = new THREE.IcosahedronGeometry(1.6 - k * .25, 2); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g); const pa = g.attributes.position; for (let i = 0; i < pa.count; i++) { const v = new V3().fromBufferAttribute(pa, i); v.multiplyScalar(1 + Math.sin(v.x * 3 + v.y * 2 + k) * .1); pa.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g.translate(R2() * 1.2, k * .9, R2() * 1.2); }));
  const pineG = mergeGeometries([0, 1, 2, 3].map(k => new THREE.ConeGeometry(1.9 - k * .4, 2.4, 9).translate(0, k * 1.5, 0).toNonIndexed()));
  const trunkG = new THREE.CylinderGeometry(.13, .24, 1, 7).translate(0, .5, 0);
  const spots = []; const ax = (x1 - x0) / 2 + 70, az = (z1 - z0) / 2 + 55, cxL = (x0 + x1) / 2;
  for (let i = 0; i < 1500 && spots.length < 900; i++) { const a = Math.random() * Math.PI * 2, r = 1 + Math.random() ** .7 * 1.6, x = cxL + Math.cos(a) * ax * r, z = Math.sin(a) * az * r; if (Math.abs(z - Math.sin(x * .012) * 3) < 9 && x < x0) continue; spots.push([x, z, Math.random() < .45]); }
  const mk = (geo, mat, n) => { const im = new THREE.InstancedMesh(geo, mat, n); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; SWT.g.add(im); return im; };
  const tr = mk(trunkG, ruralMats.bark, spots.length), cr = mk(crownG, ruralMats.crown, spots.filter(s => !s[2]).length), pn = mk(pineG, ruralMats.pine, spots.filter(s => s[2]).length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c3 = new THREE.Color(); let ci = 0, pi = 0;
  spots.forEach(([x, z, pine], i) => { const h = pine ? 9 + Math.random() * 8 : 6 + Math.random() * 5, p = W2([x, z]), yaw = q.setFromAxisAngle(Y, Math.random() * 6);
    tr.setMatrixAt(i, m4.compose(p, yaw, new V3(1, pine ? h * .55 : h * .7, 1)));
    if (pine) { const s = h / 7; pn.setMatrixAt(pi, m4.compose(p.clone().setY(h * .32), yaw, new V3(s, s, s))); pn.setColorAt(pi++, c3.setHSL(.36, .25, .18 + Math.random() * .06)); }
    else { const s = .9 + Math.random() * .9; cr.setMatrixAt(ci, m4.compose(p.clone().setY(h * .62), yaw, new V3(s * 1.5, s * 1.3, s * 1.5))); cr.setColorAt(ci++, c3.setHSL(.24 + Math.random() * .06, .3, .2 + Math.random() * .08)); } });
}
const MTYPES = ['clear', 'docs', 'hostage', 'cache'], MNAME = { clear: 'Зачистка', docs: 'Документы', hostage: 'Заложники', cache: 'Склад оружия' };
const MTEXT = { clear: 'Обезвредить всех вооружённых террористов', docs: 'Найти и забрать 3 папки с документами в домах и гаражах', hostage: 'Освободить двоих заложников: обезвредить террористов в их доме, заложники должны остаться живы', cache: 'Уничтожить склад оружия в одном из гаражей' };
function hostageDown(H) { if (!H.alive) return; H.alive = false; H.fallT = 0; flashWarn('Погиб заложник!'); }
function destroyCache(p) { if (SWT.cache.dead) return; SWT.cache.dead = true; SWT.cache.g.visible = false; explosion(SWT.cache.g.position.clone().setY(1), 2); SWT.fires.push({ p: SWT.cache.g.position.clone().setY(1), t: 60, acc: 0, big: true }); for (let i = 0; i < 8; i++) setTimeout(() => SWT.cache && explosion(SWT.cache.g.position.clone().add(new V3(R2() * 4, 1 + Math.random() * 3, R2() * 4)), .35 + Math.random() * .4), 300 + i * 260 + Math.random() * 300); flashWarn('Склад уничтожен — детонация боеприпасов', true); }
function startSwat(n = 1) {
  clearSwat(); applyKit(); SWT.mission = n; SWT.g.visible = true; SWT.mtype = MTYPES[(n - 1) % 4];
  SWT.C.copy(findFree(11800, -2600)); const C = SWT.C;
  const nh = Math.min(10, 5 + n), PLASTER = [0xc9c0b0, 0xb8ab98, 0xb0b4ac, 0xc2b6a4, 0xa59886, 0xbdb3a6], ROOF = [0x6e3a2e, 0x4e584a, 0x5c5f62, 0x5f3229];
  for (let i = 0; i < nh; i++) {   // улица вдоль X: дома по обе стороны, фасадом к улице
    const north = i % 2 === 0, col = Math.floor(i / 2), x = -50 + col * 23 + R2() * 4, z = north ? 15 : -15;
    addHouse(x, z, north ? 0 : Math.PI, PLASTER[(Math.random() * PLASTER.length) | 0], ROOF[(Math.random() * ROOF.length) | 0]);
    const s = north ? 1 : -1;   // двор: забор, деревья, машина
    swatFence(x, z - s * 7.5, 0, 9); swatFence(x - 8, z, Math.PI / 2, 13); swatFence(x + 8, z, Math.PI / 2, 13);
    swatTree(x - 6 + R2(), z + s * 4.5); swatTree(x + 6 + R2(), z - s * 2 + R2() * 2);
    if (i % 2 === 0 || Math.random() < .4) { const gg = new THREE.Group(); buildGarage(gg, [0xa07a60, 0x9a9488, 0x8a6a58][(Math.random() * 3) | 0]); gg.position.set(C.x + x + 11, 0, C.z + z + s * 3); gg.rotation.y = north ? 0 : Math.PI; gg.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); SWT.g.add(gg); gg.updateMatrixWorld(true); SWT.garages.push({ g: gg, inv: gg.matrixWorld.clone().invert(), broken: false }); }
    if (Math.random() < .7) swatCar(x + 5, z - s * 5.6, Math.PI / 2 + R2() * .4, [0x2a2a2e, 0xe8e8e8, 0x8a8f96, 0x6a1a1a, 0x1e3a6a][(Math.random() * 5) | 0], Math.random() < .3 ? 'van' : 'sedan');
  }
  for (const k in swIM) { swIM[k].instanceMatrix.needsUpdate = true; if (swIM[k].instanceColor) swIM[k].instanceColor.needsUpdate = true; }
  // цели миссии
  const mt = SWT.mtype;
  if (mt === 'docs') { const spots = [...SWT.houses.slice(0, 4).map((h, k) => (k % 2 ? new V3(.6 + Math.random() * 2.6, STAIR.y1 + .05, R2() * 1.2) : new V3(-1.7 + R2() * .5, .97, 1.2 + R2() * .2)).applyMatrix4(h.m)), ...SWT.garages.map(G => new V3(R2() * 1.5, .05, R2() * 3).applyMatrix4(G.g.matrixWorld))].sort(() => Math.random() - .5).slice(0, 3);
    for (const q of spots) { const g = new THREE.Group(); buildDocs(g); g.position.copy(q); const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: 0xffd27a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); glow.scale.setScalar(.9); glow.position.y = .15; g.add(glow); SWT.g.add(g); SWT.docs.push({ g, got: false }); } }
  if (mt === 'cache' && SWT.garages.length) { const G = SWT.garages[(Math.random() * SWT.garages.length) | 0], g = new THREE.Group(); buildCache(g); g.position.copy(new V3(0, 0, .8).applyMatrix4(G.g.matrixWorld)); g.rotation.y = G.g.rotation.y; SWT.g.add(g); SWT.cache = { g, G, dead: false }; }
  // террористы у окон
  const wins = SWT.tiles.filter(t => t.win && !(t.side === 'left' && t.c === 4)).sort(() => Math.random() - .5), nT = Math.min(wins.length, 4 + n * 2);
  if (mt === 'hostage') { const H = SWT.houses[(Math.random() * SWT.houses.length) | 0]; wins.sort((a, b) => (b.h === H) - (a.h === H));
    for (let i = 0; i < 2; i++) { const g = new THREE.Group(); buildSoldier(g, 'civil'); g.userData.arms.visible = false; g.position.copy(new V3(R2() * 5, i ? 2.98 : .2, R2() * 3).applyMatrix4(H.m)); g.rotation.y = Math.random() * 6; SWT.g.add(g); poseSoldier(g, .9); SWT.hostages.push({ g, h: H, alive: true, fallT: 0 }); }
    SWT.hostH = H; }
  for (let i = 0; i < nT; i++) { const t = wins[i], g = new THREE.Group(); buildSoldier(g, 'terror'); SWT.g.add(g);
    const fy = t.r >= 2 ? 2.92 : .2, inward = t.out.clone().negate();
    const T = { canExit: Math.random() < .35, h: t.h, tile: t, mesh: g, alive: true, state: 'hide', t: 1 + Math.random() * 4, cool: 0, peek: t.center.clone().addScaledVector(inward, .55).setY(fy), hide: t.center.clone().addScaledVector(inward, 1.9).setY(fy), burst: 0, hp: 1 };
    g.position.copy(T.hide); g.rotation.y = Math.atan2(-t.out.x, -t.out.z) + Math.PI; SWT.terr.push(T); }
  // оцепление: кольцо полицейских машин вокруг посёлка, у каждой — бойцы в укрытии; три группы для зачистки
  const xs = SWT.houses.map(h => h.pos.x - C.x), x0 = Math.min(...xs) - 34, x1 = Math.max(...xs) + 34, z0 = -50, z1 = 50, cx = x0 - 12;
  const ring = []; for (let x = x0; x <= x1 + .1; x += (x1 - x0) / 4) ring.push([x, z0], [x, z1]); ring.push([x0, -14], [x0, 14], [x1, -14], [x1, 14]);
  for (const [x, z] of ring) { const car = swatCar(x, z, Math.atan2(x - (x0 + x1) / 2, z) + Math.PI / 2 + R2() * .6, 0xf2f2f2, 'sedan', true);
    const cp = car.mesh.position, ctr = new V3(C.x + (x0 + x1) / 2, 0, C.z);
    if (Math.random() < .8) addCop(coverFor(cp.clone().add(new V3(R2() * 2.2, 0, R2() * 2.2)), ctr), ctr); }
  swatCar(cx - 10, -4, Math.PI / 2, 0x1d2a44, 'van', true); swatCar(cx - 10, 5, Math.PI / 2, 0x26302a, 'van', true);
  const bar = new THREE.MeshStandardMaterial({ map: canvasTex(128, 16, (x, w, h) => { for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#e6e2da' : '#9a2a20'; x.fillRect(i * 16, 0, 16, h); } }), roughness: .7 });
  for (const z of [-20, -11, 11, 20]) { const m = new THREE.Mesh(new THREE.BoxGeometry(.3, .9, 3.2), bar); m.position.set(C.x + x0 + 4, .45, C.z + z); m.castShadow = true; SWT.g.add(m); }
  for (const [tx, tz] of [[x0 + 6, -6], [x0 + (x1 - x0) / 2, z0 + 8], [x0 + (x1 - x0) / 2, z1 - 8]]) { const tm = { members: [], house: null, state: 'hold', quiet: 0, t: 0 };
    for (let i = 0; i < 3; i++) { const c = addCop(new V3(C.x + tx + R2() * 3, 0, C.z + tz + R2() * 3), new V3(C.x + (x0 + x1) / 2, 0, C.z), tm); c.acc = .004; tm.members.push(c); } SWT.teams.push(tm); }
  OP.b = null; OP.pad = new V3(C.x + cx - 6, .05, C.z + .5); OP.ant = new V3(C.x + cx - 10, 3.4, C.z - 4); OP.jam = []; OP.wind.set(R2() * 6, 0, R2() * 6);
  OP.stock = 2 + (INV.fpv || 0); INV.fpv = 0; OP.link = 'radio'; OP.yaw = -Math.PI / 2;
  player.pos.set(C.x + cx - 6, 0, C.z - 2); player.vy = 0; look.yaw = -Math.PI / 2; look.pitch = .05; sub = 'foot'; truck.g.visible = false; plane.visible = false;
  if (!IC.mesh) { buildInterceptor(icProto); IC.mesh = icProto; scene.add(icProto); }
  // катапульта крылатого ударного БПЛА — позади оцепления
  buildCountryside(x0, x1, z0, z1);
  RS.g.clear(); RS.g.position.set(C.x + cx - 250, 0, C.z + 8); RS.yaw = -Math.PI / 2; RS.g.rotation.y = RS.yaw; RS.g.visible = true; RS.g.updateMatrixWorld(true); RS.start = RS.g.localToWorld(buildLaunchSite(RS.g).clone());
  if (!RD.mesh) { RD.mesh = new THREE.Group(); buildRaider(RD.mesh); scene.add(RD.mesh); } RD.stock = 1; RD.on = false; RD.dead = 0; RD.stab = false; placeRaiderOnRail();
  banner(`Операция ${n}: ${MNAME[mt]}`, MTEXT[mt]); setTimeout(() => state === 'play' && mode === 'swat' && flashWarn(`${nT} террористов · FPV: ${OP.stock} · крыло: 1`, true), 3500);
}
const swAlive = () => SWT.terr.filter(T => T.alive).length;
const roomLights = [0, 1, 2, 3].map(() => { const l = new THREE.PointLight(0xffc27a, 0, 9, 1.6); l.castShadow = false; scene.add(l); return l; });
function roomLightTick() {
  const me = camera.position, near = mode === 'swat' ? SWT.lamps.filter(L => !L.h.collapsed && L.bulb.visible).sort((a, b) => a.p.distanceToSquared(me) - b.p.distanceToSquared(me)).slice(0, 4) : [];
  roomLights.forEach((l, i) => { const L = near[i]; if (!L || L.p.distanceTo(me) > 60) { l.intensity = 0; return; } l.position.copy(L.p); l.intensity = night ? 9 : 4; });
}
const copLights = [0, 1, 2, 3].map(() => { const l = new THREE.PointLight(0x2f62ff, 0, 34, 1.7); scene.add(l); return l; });
function swatTick(dt) {
  updDebris(dt);
  for (const L of SWT.lights) { L.ph += dt * 9; const a = Math.sin(L.ph) > 0; L.lb.visible = a; L.lr.visible = !a; }
  // четыре настоящих источника света у ближайших мигалок — синие и красные блики на стенах и земле
  const near = SWT.lights.filter(L => !SWT.cars.find(c => c.mesh === L.car)?.wreck).sort((a, b) => a.car.position.distanceToSquared(camera.position) - b.car.position.distanceToSquared(camera.position));
  copLights.forEach((pl, i) => { const L = near[i]; if (!L) { pl.intensity = 0; return; } pl.position.copy(L.car.position).add(new V3(0, 2, 0)); const blue = Math.sin(L.ph) > 0; pl.color.setHex(blue ? 0x2f62ff : 0xff2214); pl.intensity = (night ? 260 : 90) * (.75 + .25 * Math.abs(Math.sin(L.ph * 2))); });
  for (let i = SWT.collapse.length - 1; i >= 0; i--) { const c = SWT.collapse[i]; c.at -= dt; if (c.at <= 0) { destroyTile(c.t, c.t.h.pos.clone().setY(8), .3); SWT.collapse.splice(i, 1); } }
  for (let i = SWT.fires.length - 1; i >= 0; i--) { const f = SWT.fires[i]; f.t -= dt; f.acc += dt; if (f.t <= 0) { SWT.fires.splice(i, 1); continue; }
    if (f.acc > (f.big ? .12 : .22)) { f.acc = 0; const fp = f.p.clone().add(new V3(R2() * (f.big ? 7 : 1.5), Math.random() * (f.big ? 3 : 1), R2() * (f.big ? 6 : 1.5))); if (!houseHit(fp)) fx('fire', fp, f.big ? 3.4 : 1.9, .8, new V3(0, 3, 0)); if (Math.random() < .5) fx('bsmoke', f.p.clone().add(new V3(R2() * 1.5, 2, R2() * 1.5)), f.big ? 4 : 2.4, 10, new V3(R2(), 3 + Math.random() * 2, R2())); } }
  for (const c of SWT.cars) if (c.wreck) { if (c.vy !== 0 || c.mesh.position.y > 0) { c.vy -= 9.81 * dt; c.mesh.position.y = Math.max(0, c.mesh.position.y + c.vy * dt); c.mesh.rotation.x += c.spin.x * dt; c.mesh.rotation.z += c.spin.z * dt; if (c.mesh.position.y <= 0) { c.vy = 0; c.spin.multiplyScalar(0); } }
    if (c.boomT > 0 && (c.boomT -= dt) <= 0) explosion(c.mesh.position.clone().setY(1), .6); }
  for (const tr of SWT.trees) if (tr.fall > 0 && tr.fall < 1) { tr.fall = Math.min(1, tr.fall + dt * (.6 + tr.fall * 2.5)); tr.g.quaternion.setFromAxisAngle(tr.axis, tr.fall * 1.45); }
  // террористы: прячутся, выглядывают в окна, стреляют очередями по дрону, иногда по оцеплению
  const drone = IC.on && IC.dead <= 0 ? IC.pos : RD.on && RD.dead <= 0 ? RD.pos : null, droneV = IC.on ? IC.vel : RD.vel;
  for (const T of SWT.terr) {
    if (!T.alive) { if (T.fallT < 1) { T.fallT = Math.min(1, T.fallT + dt * 2.5); T.mesh.rotation.set(-T.fallT * Math.PI / 2, T.fallDir, 0, 'YXZ'); T.mesh.position.y = Math.max(T.mesh.position.y - dt * 1.2, T.peek.y); } continue; }
    if (T.h.collapsed) continue;
    T.t -= dt;
    if (T.walkTo) {   // выход во двор и обратно: идёт по точкам через дверь
      const wp = T.walkTo[0], to = wp.clone().sub(T.mesh.position).setY(0), d = to.length(); T.mesh.rotation.y = Math.atan2(-to.x, -to.z); T.ph = (T.ph || 0) + dt * 9; poseSoldier(T.mesh, .15, T.ph, .9);
      if (d < .25) { T.walkTo.shift(); if (!T.walkTo.length) { T.walkTo = null; T.t = T.outside ? 6 + Math.random() * 6 : 2; } } else T.mesh.position.addScaledVector(to.normalize(), Math.min(d, 2.4 * dt));
      continue;
    }
    if (T.canExit && T.state === 'hide' && T.t <= 0 && !T.outside && Math.random() < .35) { const door = T.h.grid.front[0][3], din = door.center.clone().addScaledVector(door.out, -1.2).setY(0), dout = door.center.clone().addScaledVector(door.out, 3 + Math.random() * 3).add(new V3(R2() * 5, 0, R2() * 5)).setY(0);
      T.outside = true; T.state = 'peek'; T.walkTo = [T.hide.clone().setY(0), din, dout]; T.outPos = dout; continue; }
    if (T.outside && T.t <= 0) { const door = T.h.grid.front[0][3]; T.outside = false; T.state = 'hide'; T.walkTo = [door.center.clone().addScaledVector(door.out, -1.2).setY(0), T.hide.clone()]; continue; }
    if (!T.outside) { const want = T.state === 'peek' ? T.peek : T.hide; T.mesh.position.lerp(want, Math.min(1, dt * 4)); }
    T.cr = (T.cr ?? 1) + ((T.state === 'peek' ? 0 : .85) - (T.cr ?? 1)) * Math.min(1, dt * 6); poseSoldier(T.mesh, T.cr);
    if (!T.outside && T.t <= 0) { T.state = T.state === 'peek' ? 'hide' : 'peek'; T.t = T.state === 'peek' ? 1.5 + Math.random() * 2.5 : 1.5 + Math.random() * 3.5; T.burst = 0; }
    if (T.state !== 'peek') continue;
    const muzzle = T.mesh.position.clone().add(new V3(0, 1.45, 0)), out = T.outside ? (drone ? drone.clone().sub(muzzle).setY(0).normalize() : T.tile.out) : T.tile.out;
    T.scan = (T.scan ?? Math.random()) - dt;
    if (T.scan <= 0) { T.scan = .6 + Math.random() * .4; T.aim = null; T.victim = null; let n = 0;
      if (drone && drone.distanceTo(muzzle) < 260 && drone.clone().sub(muzzle).dot(out) > 0 && !shielded(muzzle, drone)) T.aim = 'drone';
      else for (const m of SWT.cops.filter(m => m.alive && !m.inside && m.state !== 'cover' && m.g.position.distanceTo(muzzle) < 150 && (T.outside || m.g.position.clone().sub(muzzle).dot(out) > 0)).sort((a, b) => a.g.position.distanceTo(muzzle) - b.g.position.distanceTo(muzzle))) {
        if (++n > 3) break; if (!shielded(muzzle, m.g.position.clone().add(new V3(0, 1.2, 0)))) { T.victim = m; T.aim = 'cop'; break; } } }
    let target = null, victim = null;
    if (T.scan > .5 && !T.aim && sub === 'foot' && player.pos.distanceTo(muzzle) < 130 && (T.outside || player.pos.clone().sub(muzzle).dot(out) > 0) && !shielded(muzzle, player.pos.clone().setY(player.pos.y + 1.4))) T.aim = 'player';
    if (T.aim === 'drone' && drone) target = drone;
    else if (T.aim === 'player' && sub === 'foot') { target = player.pos.clone().setY(player.pos.y + 1.3); T.los = (T.los ?? 0) - dt; if (T.los <= 0) { T.los = .2; T.see = (T.outside || target.clone().sub(muzzle).dot(out) > 0) && !shielded(muzzle, target); } if (!T.see) { T.aim = null; target = null; } }
    else if (T.aim === 'cop' && T.victim?.alive && T.victim.state !== 'cover') { victim = T.victim; target = victim.g.position.clone().add(new V3(0, 1.2, 0)); }
    if (!target) continue;
    if (!T.outside && T.tile.glass) breakGlass(T.tile, muzzle.clone().addScaledVector(out, -2));
    const to = target.clone().sub(muzzle); T.mesh.rotation.y = Math.atan2(-to.x, -to.z); T.mesh.userData.arms.rotation.x = Math.atan2(to.y, Math.hypot(to.x, to.z));
    T.cool -= dt; if (T.cool > 0) continue; T.cool = .1 + Math.random() * .05; T.burst++;
    if (T.burst > 4 + Math.random() * 6) { T.cool = .8 + Math.random(); T.burst = 0; continue; }
    const o = T.mesh.userData.muzzle.getWorldPosition(new V3()), miss = target === drone ? 1.5 + to.length() * .025 : 3;
    shoot(o, target.clone().add(new V3(R2() * miss, R2() * miss, R2() * miss)).sub(o).normalize(), null, ALLY_AK);
    if (T.aim === 'player' && T.see && Math.random() < .09 * clamp(40 / Math.max(10, to.length()), .4, 1.6)) { const d = hurtP(6 + Math.random() * 7); flashWarn('Вы ранены: −' + d); }
    if (Math.random() < .5) sfx.distGun(o, false);
    if (victim && Math.random() < (victim.state === 'move' ? .012 : .006)) { victim.alive = false; victim.fallT = 0; flashWarn('Полицейский ранен'); }
    if (target === drone && RD.on && !IC.on) { if (Math.random() < clamp(.025 * 40 / Math.max(15, to.length()), .003, .035) * (RD.vel.length() > 30 ? .4 : 1)) { RD.hp = (RD.hp ?? 2) - 1; flashWarn(RD.hp > 0 ? 'Попадание по крылу!' : 'Крыло сбито', RD.hp > 0); if (RD.hp <= 0) { explosion(RD.pos.clone(), .6); RD.mesh.visible = false; rdEnd('Крылатый БПЛА сбит'); } } }
    else if (target === drone) { const pHit = clamp(.035 * 40 / Math.max(15, to.length()), .004, .05) * (droneV.length() > 22 ? .35 : 1);
      if (Math.random() < pHit) { IC.hp = (IC.hp ?? 3) - 1; IC.sig = Math.min(IC.sig, .25); flashWarn(IC.hp > 0 ? `Попадание по дрону! Прочность ${IC.hp}/3` : 'Дрон сбит', IC.hp > 0); if (IC.hp <= 0) { explosion(IC.pos.clone(), .4); endFlight('Дрон сбит из стрелкового оружия'); } } }
  }
  policeTick(dt); doorsTick(dt); roomLightTick();
  // документы: подобрать, подойдя вплотную
  for (const d of SWT.docs) { if (d.got) continue; d.g.rotation.y += dt; if (sub === 'foot' && Math.hypot(player.pos.x - d.g.position.x, player.pos.z - d.g.position.z) < 1.6 && d.g.position.y - player.pos.y < 2 && d.g.position.y - player.pos.y > -.3) { d.got = true; d.g.visible = false; SWT.got++; score += 300; sfx.click(); flashWarn(`Документы: ${SWT.got} из ${SWT.docs.length}`, true); hud(); } }
  for (const H of SWT.hostages) if (!H.alive && H.fallT < 1) { H.fallT = Math.min(1, H.fallT + dt * 2); H.g.rotation.x = -H.fallT * Math.PI / 2; poseSoldier(H.g, 0); }
  updProjs(dt);
  const mt = SWT.mtype, hostAlive = SWT.hostages.every(H => H.alive);
  const goal = mt === 'clear' ? SWT.terr.length && swAlive() === 0 : mt === 'docs' ? SWT.docs.length && SWT.got === SWT.docs.length : mt === 'cache' ? SWT.cache?.dead : hostAlive && SWT.hostH && !SWT.terr.some(T => T.alive && T.h === SWT.hostH);
  if (!SWT.done && !SWT.failT && mt === 'hostage' && !hostAlive) { SWT.failT = 6; banner('Операция провалена', 'Заложник погиб. Операция начнётся заново'); score = Math.max(0, score - 500); hud(); }
  if (SWT.failT && (SWT.failT -= dt) <= 0 && !IC.on && !RD.on) { SWT.failT = 0; startSwat(SWT.mission); return; }
  if (!SWT.done && !SWT.failT && goal) { SWT.done = true; SWT.nextT = 5; const rew = 1500 * SWT.mission; score += rew; banner('Операция выполнена', `${MNAME[mt]} · награда +${rew} очков`); hud(); }
  if (SWT.done && (SWT.nextT -= dt) <= 0 && !IC.on && !RD.on && state === 'play') { SWT.nextT = 1e9; openShop(true); }
  if (!SWT.done && !SWT.outT && OP.stock <= 0 && !IC.on && RD.stock <= 0 && !RD.on && swAlive() > 0) { SWT.outT = 1; flashWarn('Дроны закончились — продолжайте зачистку пешком'); }
  if (hp <= 0) gameOver('Вы тяжело ранены');
}

// ---------- снаряды игрока и осколки ----------
const projs = [], grenProto = new THREE.Group(); buildGrenade(grenProto);
function fireProj(type, o, v) {
  let mesh;
  if (type === 'gren') { mesh = grenProto.clone(); mesh.scale.setScalar(1.6); }
  else if (type === 'mor') { mesh = new THREE.Group(); const m1 = new THREE.MeshStandardMaterial({ color: 0x3e4a34, roughness: .5, metalness: .4 }); mesh.add(new THREE.Mesh(new THREE.SphereGeometry(.041, 12, 10).scale(1, 1, 2.6), m1)); const tail = new THREE.Mesh(new THREE.CylinderGeometry(.016, .016, .16, 8).rotateX(Math.PI / 2), m1); tail.position.z = .15; mesh.add(tail); for (let k = 0; k < 4; k++) { const f = new THREE.Mesh(new THREE.BoxGeometry(.004, .07, .07), m1); f.position.z = .21; f.rotation.z = k * Math.PI / 4; mesh.add(f); } }
  else { mesh = new THREE.Mesh(new THREE.CylinderGeometry(type === 'rpg' ? .032 : .02, type === 'rpg' ? .032 : .02, type === 'rpg' ? .5 : .12, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: type === 'rpg' ? 0x4c5a34 : 0x6a6a5a, roughness: .6 })); }
  mesh.position.copy(o); scene.add(mesh); projs.push({ type, pos: o.clone(), vel: v.clone(), mesh, whistle: false, life: type === 'gren' ? 3.2 : type === 'mor' ? 25 : 8, spin: new V3(R2() * 20, R2() * 20, R2() * 20) });
}
function fragment(p, r, k = 1) {   // осколки: поражают без укрытия, звенят и свистят
  for (let i = 0; i < 18; i++) fx('spark', p.clone(), .45, .5 + Math.random() * .4, new V3(R2() * 90, Math.random() * 40, R2() * 90));
  for (const T of SWT.terr) { if (!T.alive) continue; const tp = T.mesh.position.clone().add(new V3(0, 1, 0)), d = tp.distanceTo(p); if (d < r && !shielded(p, tp) && Math.random() < 1.2 - d / r) { killTerr(T, p); } }
  for (const H of SWT.hostages) { if (!H.alive) continue; const tp = H.g.position.clone().add(new V3(0, .7, 0)), d = tp.distanceTo(p); if (d < r * .8 && !shielded(p, tp) && Math.random() < 1 - d / r) hostageDown(H); }
  const me = player.pos.clone().setY(player.pos.y + 1.2), dm = me.distanceTo(p); if (sub === 'foot' && dm < r && !shielded(p, me)) { const dmg = Math.round(60 * (1 - dm / r) * KIT_ARM[KIT.armor].k); if (dmg > 3) { hp -= dmg; hurt = 1; flashWarn(`Осколочное ранение: −${dmg}`); hud(); } }
  sfx.shrapnel(p, k);
}
function projBoom(q) {
  const p = q.pos.clone(); scene.remove(q.mesh);
  if (q.type === 'rpg') { explosion(p, 1.1); swatBlast(p, .85); fragment(p, 6, 1); }
  else if (q.type === 'ags') { explosion(p, .5); swatBlast(p, .32); fragment(p, 5, .6); }
  else if (q.type === 'mor') { explosion(p, 1.35); swatBlast(p, .95); fragment(p, 12, 1.4); }
  else { explosion(p, .55); swatBlast(p, .3); fragment(p, 8, 1); }
}
function updProjs(dt) {
  for (let i = projs.length - 1; i >= 0; i--) { const q = projs[i]; q.life -= dt; const p0 = q.pos.clone();
    q.vel.y -= 9.81 * dt * (q.type === 'rpg' ? .35 : q.type === 'mor' ? MOR_G : 1);
    if (q.type === 'mor' && !q.whistle && q.vel.y < 0 && q.pos.y < -q.vel.y * 2.2) { q.whistle = true; sfx.whistle(q.pos); } q.pos.addScaledVector(q.vel, dt); q.mesh.position.copy(q.pos);
    if (q.type === 'gren') { q.mesh.rotation.x += q.spin.x * dt; q.mesh.rotation.z += q.spin.z * dt; } else q.mesh.lookAt(q.pos.clone().add(q.vel));
    if (q.type === 'rpg' && Math.random() < .9) fx('smoke', q.pos.clone(), .9, 1.6, new V3(R2(), .5, R2()), 0xbdbdbd);
    let boom = q.life <= 0 && q.type === 'gren' || q.life <= 0;
    const hh = houseHit(q.pos);
    if (hh) { if (hh.kind === 'glass') { breakGlass(hh.t, p0); q.vel.multiplyScalar(.85); } else if (q.type === 'gren') { q.pos.copy(p0); q.vel.multiplyScalar(-.3); q.vel.y = Math.abs(q.vel.y) * .3; sfx.bounce(q.pos); } else { q.pos.copy(p0); boom = true; } }
    if (q.pos.y < .06) { if (q.type === 'gren') { if (q.vel.y < -1.5) sfx.bounce(q.pos); q.pos.y = .06; q.vel.y = Math.abs(q.vel.y) * .3; q.vel.x *= .55; q.vel.z *= .55; } else boom = true; }
    if (q.type !== 'gren') for (const T of SWT.terr) if (T.alive && T.mesh.position.clone().setY(T.mesh.position.y + 1).distanceToSquared(q.pos) < .8) boom = true;
    if (boom) { projs.splice(i, 1); projBoom(q); }
  }
}
function throwGrenade() {
  if (mode !== 'swat' || sub !== 'foot' || state !== 'play' || W.grenT > 0) return;
  if (INV.gren <= 0) { flashWarn('Гранат нет — купите в магазине', true); return; }
  INV.gren--; W.grenT = 1.1; const f = camera.getWorldDirection(new V3()); fireProj('gren', camera.localToWorld(new V3(.2, -.1, -.5)), f.multiplyScalar(17).add(new V3(0, 4, 0))); audio.play('whoosh', { g: .6, rate: 1.2 }); audio.play('lever2', { g: .4, rate: 1.6 }); subButtons();
}
const MOR_G = 2.4, MOR_EL = 1.05;   // ускоренная баллистика мины и угол возвышения
function morRange() { return clamp(25 * Math.pow(20, (look.pitch + .35) / .85), 25, 500); }
function morLoad() { if (W.morT > 0 || INV.mor <= 0) return; INV.mor--; W.morT = 3.2; audio.play('metaldrop', { g: .6, rate: .7 }); audio.play('lever1', { g: .8, rate: .8, at: 1.1 }); audio.play('lever2', { g: .8, rate: .75, at: 2.4 }); subButtons(); }
function morShot() {   // выстрел: мина по навесной траектории в точку прицеливания с рассеиванием
  const o = morG.userData.pitch.localToWorld(new V3(0, 0, -1.5)), to = W.morAim.clone(), dist = Math.hypot(to.x - o.x, to.z - o.z) * (1 + R2() * .035);
  const dir = new V3(to.x - o.x, 0, to.z - o.z).normalize().applyAxisAngle(Y, R2() * .012), g = 9.81 * MOR_G, v = Math.sqrt(g * dist / Math.sin(2 * MOR_EL));
  fireProj('mor', o, dir.multiplyScalar(v * Math.cos(MOR_EL)).setY(v * Math.sin(MOR_EL)));
  fx('flash', o.clone(), 2.2, .12); fx('smoke', o.clone(), 3, 2.5, new V3(0, 1.5, 0), 0xc8c4bc); fx('dust', morG.position.clone().setY(.2), 3, 1.6, new V3(0, .4, 0), 0x9a8a70);
  sfx.mortar(); W.recoil = 1; shake = Math.max(shake, .35);
}
function cycleGun() {
  if (mode !== 'swat' || sub !== 'foot' || W.morQ > 0) return;
  const own = ['ak', INV.svd && 'svd', INV.rpg > 0 && 'rpg', INV.ags && 'ags', (INV.mor > 0 || W.morBox > 0) && 'mor'].filter(Boolean), cur = own.indexOf(W.pgun);
  if (W.pgun === 'ak' || W.pgun === 'svd') W[W.pgun + 'Ammo'] = W.ammo;
  W.pgun = own[(cur + 1) % own.length]; if (W.pgun === 'ak') W.ammo = W.akAmmo ?? 30; if (W.pgun === 'svd') W.ammo = W.svdAmmo ?? 10;
  W.reloadT = 0; scopeOff(); sfx.click(); if (W.pgun === 'mor' && W.morBox <= 0) morLoad(); subButtons();
}
// магазин: оружие и снаряжение за очки
const KIT = (() => { try { return { armor: 1, svd: false, heavy: 'rpg', gren: 3, ...JSON.parse(store.get('pvo-kit', '{}')) }; } catch { return { armor: 1, svd: false, heavy: 'rpg', gren: 3 }; } })();
const KIT_ARM = [{ name: 'Без брони', text: 'Полная скорость, урон без снижения.', k: 1, sp: 1 }, { name: 'Бронежилет 4 класса', text: 'Держит автоматную пулю: урон −35%.', k: .65, sp: .97 }, { name: 'Тяжёлый: жилет 6 класса + шлем', text: 'Урон −60%, скорость −15%.', k: .4, sp: .85 }];
const KIT_HEAVY = [{ id: 'none', name: 'Без тяжёлого', text: 'Только автомат и гранаты.' }, { id: 'rpg', name: 'РПГ-18 «Муха» ×3', text: 'Одноразовые гранатомёты: пробивают стену.' }, { id: 'ags', name: 'АГС-17 «Пламя»', text: '2 короба по 29 гранат, навесной огонь с треноги.' }, { id: 'mor', name: 'Миномёт 2Б9 «Василёк»', text: '3 кассеты по 4 мины, огонь по метке на земле.' }];
function hurtP(x) { const d = Math.round(x * KIT_ARM[KIT.armor].k); hp -= d; hurt = 1; hud(); return d; }
function applyKit() {   // выдать снаряжение заново (бесплатно, перед каждой операцией)
  Object.assign(INV, { svd: KIT.svd, rpg: KIT.heavy === 'rpg' ? 3 : 0, ags: KIT.heavy === 'ags', gren: KIT.gren, mor: KIT.heavy === 'mor' ? 2 : 0 });
  Object.assign(W, { svdAmmo: 10, agsAmmo: KIT.heavy === 'ags' ? 29 : 0, agsBox: 29, morBox: KIT.heavy === 'mor' ? 4 : 0, morT: 0, morQ: 0 });
  if (!['ak', 'svd', 'rpg', 'ags', 'mor'].includes(W.pgun) || (W.pgun === 'svd' && !INV.svd) || (W.pgun === 'rpg' && !INV.rpg) || (W.pgun === 'ags' && !INV.ags) || (W.pgun === 'mor' && !W.morBox)) W.pgun = 'ak';
  if (W.pgun === 'ak') W.ammo = 30; subButtons();
}
const SHOP = [
  { id: 'svd', name: 'СВД', text: 'Снайперская винтовка с прицелом ×4/×8, один выстрел — один террорист в окне.', price: 2500, ok: () => !INV.svd, buy: () => { INV.svd = true; W.svdAmmo = 10; } },
  { id: 'rpg', name: 'РПГ-18 «Муха» ×2', text: 'Два одноразовых гранатомёта: пробивает стену, рушит комнату.', price: 1200, ok: () => true, buy: () => INV.rpg += 2 },
  { id: 'ags', name: 'АГС-17 «Пламя»', text: 'Станковый гранатомёт на треноге, 2 короба по 29 гранат, навесной огонь.', price: 4000, ok: () => !INV.ags, buy: () => { INV.ags = true; W.agsAmmo = 29; W.agsBox = 29; } },
  { id: 'agsb', name: 'Короб к АГС', text: '+29 выстрелов ВОГ-17.', price: 800, ok: () => INV.ags, buy: () => W.agsAmmo += 29 },
  { id: 'mor', name: 'Миномёт 2Б9 «Василёк»', text: '82-мм автоматический миномёт: кассета из 4 мин, навесной огонь по точке на земле. Каждая покупка — ещё кассета.', price: 2000, ok: () => true, buy: () => INV.mor++ },
  { id: 'gren', name: 'Гранаты Ф-1 ×3', text: 'Ручные осколочные, бросок кнопкой «Граната».', price: 600, ok: () => true, buy: () => INV.gren += 3 },
  { id: 'fpv', name: 'Ударный FPV', text: '+1 FPV к следующей операции.', price: 1500, ok: () => true, buy: () => INV.fpv++ },
  { id: 'med', name: 'Аптечка', text: 'Полное восстановление здоровья.', price: 500, ok: () => hp < 100, buy: () => hp = 100 }
];
let shopNext = false;
function openShop(next = false) {   // меню экипировки: всё бесплатно
  shopNext = next; state = 'shop'; W.firing = false;
  const grp = (title, items, cur, pick) => { const h = Object.assign(document.createElement('h3'), { textContent: title, className: 'kitH' }); const row = document.createElement('div'); row.className = 'grid kitRow';
    row.append(...items.map((it, i) => { const b = document.createElement('button'); b.className = 'card' + (cur(it, i) ? ' sel' : ''); b.append(Object.assign(document.createElement('b'), { textContent: it.name }), Object.assign(document.createElement('span'), { textContent: it.text }));
      b.addEventListener('click', () => { pick(it, i); store.set('pvo-kit', JSON.stringify(KIT)); sfx.click(); openShop(shopNext); }); return b; })); return [h, row]; };
  $('#shopCards').replaceChildren(
    ...grp('Броня', KIT_ARM, (it, i) => KIT.armor === i, (it, i) => KIT.armor = i),
    ...grp('Оружие', [{ name: 'АК-74', text: 'Основное оружие, всегда с собой.', fixed: true }, { name: 'АК-74 + СВД', text: 'Снайперская винтовка с прицелом ×4/×8.' }], (it, i) => (i === 1) === KIT.svd, (it, i) => KIT.svd = i === 1),
    ...grp('Тяжёлое вооружение', KIT_HEAVY, it => KIT.heavy === it.id, it => KIT.heavy = it.id),
    ...grp('Гранаты Ф-1', [0, 2, 4].map(n => ({ name: n ? `×${n}` : 'Без гранат', text: n ? 'Бросок кнопкой «Граната».' : '', n })), it => KIT.gren === it.n, it => KIT.gren = it.n));
  $('#shopGo').textContent = next ? `Следующая операция: ${MNAME[MTYPES[SWT.mission % 4]]}` : 'В бой'; show('shop');
}
$('#shopGo').addEventListener('click', () => { if (shopNext) { state = 'play'; show(null); startSwat(SWT.mission + 1); last = performance.now(); } else { applyKit(); state = 'play'; show(null); last = performance.now(); } });
$('#pShop').addEventListener('click', () => { if (mode === 'swat') openShop(false); });
$('#bGun').addEventListener('click', cycleGun);
$('#bGren').addEventListener('click', throwGrenade);

// ---------- союзники: два МОГа с ДШК и бойцы с автоматами на крыше ----------
const allies = [];
const ALLY_MG = { speed: 840, spread: .0065, dmg: 2.4, tracerEvery: 1, ai: true }, ALLY_AK = { speed: 880, spread: .009, dmg: 1, tracerEvery: 1, ai: true };
function clearAllies() { for (const a of allies) (a.root.parent || scene).remove(a.root); allies.length = 0; }
function addAllyMog(pos, yaw) {
  const t = { g: new THREE.Group(), wheels: [], muzzle: new THREE.Object3D() }; buildPickup(t);
  t.g.position.copy(pos); t.g.rotation.y = yaw; scene.add(t.g);
  const sol = new THREE.Group(); buildSoldier(sol); sol.position.set(0, .77 - 1.85, .62); t.gunYawG.add(sol);
  allies.push({ kind: 'mg', root: t.g, t, w: ALLY_MG, range: 1500, cool: 0, burst: 0, pause: Math.random() * 2, yaw, target: null });
}
function addAllySoldier(pos, yaw) {
  const g = new THREE.Group(); buildSoldier(g); g.position.copy(pos); g.rotation.y = yaw; scene.add(g);
  allies.push({ kind: 'ak', root: g, w: ALLY_AK, range: 650, cool: 0, burst: 0, pause: Math.random() * 2, yaw, target: null, mag: 30 });
}
function spawnAllies() {
  clearAllies();
  const me = mode === 'op' ? player.pos : truck.pos;
  for (let i = 0; i < 2; i++) { const a = (mode === 'op' ? OP.yaw : truck.yaw) + (i ? 1.9 : -1.9) + (Math.random() - .5) * .6, d = 450 + Math.random() * 350;
    const p = findFree(me.x - Math.sin(a) * d, me.z - Math.cos(a) * d); addAllyMog(p, Math.atan2(p.x, p.z)); }
  if (mode === 'op') { const b = OP.b; addAllySoldier(roofW(-b.w / 2 + 6, 0, b.d / 2 - 2.5), OP.yaw + .6); addAllySoldier(roofW(0, 0, -b.d / 2 + 2), OP.yaw - .5); }
}
function allyTick(dt) {
  for (const a of allies) {
    a.cool -= dt; a.pause -= dt;
    const base = a.kind === 'mg' ? a.t.gunYawG.getWorldPosition(new V3()) : a.root.position.clone().add(new V3(0, 1.45, 0));
    // цель: ближайший видимый БПЛА в зоне, FPV — в первую очередь
    if (!a.target || a.target.dead || a.target.state !== 'fly' || a.target.pos.distanceTo(base) > a.range || Math.random() < dt * .5) {
      let best = null, bs = 1e9; for (const d of drones) { if (d.dead || d.state !== 'fly') continue; const dist = d.pos.distanceTo(base); if (dist > a.range) continue; const sc = dist * (d.type === 'fpv' ? .4 : 1); if (sc < bs && los(base, d.pos, 6)) { bs = sc; best = d; } }
      a.target = best;
    }
    const d = a.target; if (!d) continue;
    const dist = d.pos.distanceTo(base), tt = dist / a.w.speed, aim = d.pos.clone().addScaledVector(d.vel, tt * (.85 + Math.random() * .3)); aim.y += .5 * 9.81 * tt * tt;
    const to = aim.clone().sub(base), yaw = Math.atan2(-to.x, -to.z), pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
    if (a.kind === 'mg') { a.t.gunYawG.rotation.y = yaw - a.yaw; a.t.gunPitchG.rotation.x = pitch; }
    else { a.root.rotation.y = yaw; a.root.userData.arms.rotation.x = pitch; }
    if (a.pause > 0) continue;
    if (a.cool <= 0) {
      a.cool = 1 / 10; const o = a.kind === 'mg' ? a.t.muzzle.getWorldPosition(new V3()) : a.root.userData.muzzle.getWorldPosition(new V3());
      shoot(o, aim.sub(o).normalize(), null, a.w); a.burst++; if (a.burst % 2) sfx.distGun(o, a.kind === 'mg');
      if (a.kind === 'ak' && --a.mag <= 0) { a.mag = 30; a.pause = 2.6; a.burst = 0; }
      else if (a.burst > (a.kind === 'mg' ? 8 + Math.random() * 8 : 3 + Math.random() * 4)) { a.burst = 0; a.pause = .5 + Math.random() * 1.4; }
    }
  }
}

// ---------- игрок пешком ----------
const player = { pos: new V3(), yaw: 0, pitch: 0, bob: 0, vy: 0 };
let look = { yaw: 0, pitch: .15 };

// ---------- режимы и волны ----------
let mode = 'mog', sub = 'truck', state = 'load', view = 'fp';
let night = store.get('pvo-night', '0') === '1';
const DAY = { sunDir: sunDir.clone(), skySun: sky.material.uniforms.sunPosition.value.clone(), sunC: sun.color.clone(), sunI: sun.intensity, hemiS: hemi.color.clone(), hemiG: hemi.groundColor.clone(), hemiI: hemi.intensity,
  fog: scene.fog.color.clone(), fogD: scene.fog.density, exp: renderer.toneMappingExposure, env: scene.environmentIntensity, glowC: sunGlow.material.color.clone(), glowS: sunGlow.scale.x };
const nightFx = new THREE.Group(); nightFx.visible = false; scene.add(nightFx);
const dotTex = canvasTex(32, 32, (x, w) => { const g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, '#fff'); g.addColorStop(.3, '#ffffffaa'); g.addColorStop(1, '#ffffff00'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
const stars = (() => { const n = 2200, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const v = new V3().randomDirection(); v.y = Math.abs(v.y) * .95 + .05; v.normalize().multiplyScalar(40000); a.set([v.x, v.y, v.z], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, color: 0xcfd8ff, map: dotTex, transparent: true, depthWrite: false, fog: false })); p.frustumCulled = false; p.renderOrder = -2; return p; })();
let streetLamps = null, carLights = null;
function buildNightLights() {
  const pts = [];
  for (const r of ROADS) {
    if (r.kind === 'ring') { for (const side of [-1, 1]) { const rr = r.r + side * (r.w / 2 + 3), n = Math.round(rr * Math.PI * 2 / 45); for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; pts.push(Math.cos(a) * rr, 10, Math.sin(a) * rr); } } }
    else { const ca = Math.cos(r.a), sa = Math.sin(r.a); for (let d = 0; d < r.len; d += 45) for (const side of [-22, 22]) { const dd = r.r0 + d; pts.push(ca * dd - sa * side, 10, sa * dd + ca * side); } }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  streetLamps = new THREE.Points(g, new THREE.PointsMaterial({ size: 5.5, color: new THREE.Color(1, .55, .22).multiplyScalar(1.3), map: dotTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  streetLamps.frustumCulled = false; nightFx.add(streetLamps);
  const n = cars.length, cg = new THREE.BufferGeometry(), col = new Float32Array(n * 6);
  cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
  for (let i = 0; i < n; i++) col.set([3, 2.8, 2.4, 2.2, .1, .05], i * 6); cg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  carLights = new THREE.Points(cg, new THREE.PointsMaterial({ size: 3.2, vertexColors: true, map: dotTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  carLights.frustumCulled = false; nightFx.add(carLights); nightFx.add(stars);
}
function applyTime() {
  const u = sky.material.uniforms;
  if (night) {
    sunDir.setFromSphericalCoords(1, (90 - 34) * _D2R, 140 * _D2R);   // луна
    u.sunPosition.value.set(0, -.18, -1).normalize(); sun.color.set(0x9fb2e0); sun.intensity = .32;
    hemi.color.set(0x2a3a5a); hemi.groundColor.set(0x0c0b0a); hemi.intensity = .32;
    scene.fog.color.set(0x070b13); scene.fog.density = .00005; renderer.toneMappingExposure = .85; scene.environmentIntensity = .06;
    sunGlow.material.color.set(0x8a96b8); sunGlow.scale.setScalar(1300); nightU.value = 1; nightFx.visible = true;
  } else {
    sunDir.copy(DAY.sunDir); u.sunPosition.value.copy(DAY.skySun); sun.color.copy(DAY.sunC); sun.intensity = DAY.sunI;
    hemi.color.copy(DAY.hemiS); hemi.groundColor.copy(DAY.hemiG); hemi.intensity = DAY.hemiI;
    scene.fog.color.copy(DAY.fog); scene.fog.density = DAY.fogD; renderer.toneMappingExposure = DAY.exp; scene.environmentIntensity = DAY.env;
    sunGlow.material.color.copy(DAY.glowC); sunGlow.scale.setScalar(DAY.glowS); nightU.value = 0; nightFx.visible = false;
  }
  for (const b of document.querySelectorAll('.tbtn')) b.textContent = night ? 'Бой: ночью' : 'Бой: днём';
}
function toggleNight() { night = !night; store.set('pvo-night', night ? '1' : '0'); applyTime(); sfx.click(); }

// ---------- тепловизор на турели ДШК ----------
const SIGHT_H = .3;   // высота линии прицеливания над осью ствола (как в models.js)
const thermal = { fx: new THREE.Scene(), rt: new THREE.WebGLRenderTarget(320, 240, { type: THREE.HalfFloatType }), cam: new THREE.PerspectiveCamera(8, 4 / 3, 1, 9000), mon: new THREE.Group(), hot: new THREE.Scene(), warm: new THREE.Scene(), frame: 0 };
thermal.hot.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
thermal.warm.overrideMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(.42, .42, .42) });
const coldMat = new THREE.MeshLambertMaterial({ color: 0x8a8a8a, emissive: new THREE.Color(.04, .04, .04) });   // фон: здания и земля тёмно-серые, рельеф от луны
const thermalScreen = new THREE.ShaderMaterial({ uniforms: { tMap: { value: thermal.rt.texture }, uTime: { value: 0 }, uBoost: { value: 1 }, uCross: { value: 1 } }, toneMapped: false,
  vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n#include <logdepthbuf_vertex>\n}',
  fragmentShader: `#include <logdepthbuf_pars_fragment>
    uniform sampler2D tMap; uniform float uTime, uBoost, uCross; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      #include <logdepthbuf_fragment>
      vec2 uv = vUv; float l = dot(texture2D(tMap, uv).rgb, vec3(.333)); l = clamp(l * 3.2, 0., 1.); l = pow(l, .75);
      l += (h(floor(uv * vec2(320., 240.)) + fract(uTime)) - .5) * .07; l *= .93 + .07 * sin(uv.y * 720.);
      vec2 d = abs(uv - .5); float ch = ((d.x < .0035 && d.y > .03 && d.y < .16) || (d.y < .0045 && d.x > .022 && d.x < .12)) ? 1. : 0.;
      vec3 c = mix(vec3(l), vec3(1., .55, .1), ch * uCross); c *= 1. - dot(uv - .5, uv - .5) * .9;
      gl_FragColor = vec4(c * uBoost, 1.); }` });
function buildThermal() {
  const m = thermal.mon, body = new THREE.MeshStandardMaterial({ color: 0x1c1e1f, roughness: .7, metalness: .3 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(.25, .19, .05), body); m.add(box);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(.22, .165), thermalScreen); scr.position.z = .026; m.add(scr);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(.26, .012, .07), body); hood.position.set(0, .1, .04); m.add(hood);
  const lab = new THREE.Mesh(new THREE.PlaneGeometry(.22, .016), new THREE.MeshBasicMaterial({ map: canvasTex(256, 20, (x, w, h) => { x.fillStyle = '#1c1e1f'; x.fillRect(0, 0, w, h); x.fillStyle = '#9fa6ad'; x.font = '600 13px monospace'; x.fillText('ТПВ  ×8   БЕЛ-ГОР   ◉ REC', 6, 14); }), toneMapped: false }));
  lab.position.set(0, -.088, .027); m.add(lab);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(.2, .02, .03), body); arm.position.set(.15, -.05, -.02); m.add(arm);
  const cam = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, .16, 14).rotateX(Math.PI / 2), body); cam.name = 'tcam';
  m.visible = false; truck.gunPitchG.add(m);
  cam.position.set(-.1, .12, -.35); truck.gunModel.add(cam);   // сам тепловизионный модуль на стволе
  thermal.mod = [cam];
  const lens = new THREE.Mesh(new THREE.CircleGeometry(.03, 14).rotateY(Math.PI), new THREE.MeshStandardMaterial({ color: 0x302018, metalness: .8, roughness: .1 })); lens.position.set(-.1, .12, -.431); truck.gunModel.add(lens); thermal.mod.push(lens);
}
function placeMonitor() {
  const m = thermal.mon, want = W.zoom ? camera : truck.gunPitchG;
  if (m.parent !== want) want.add(m);
  if (W.zoom) { const hh = .5 * Math.tan(camera.fov * _D2R / 2), hw = hh * camera.aspect, k = .55; m.scale.setScalar(k); m.position.set(-hw + .25 * k / 2 + .012, -hh + .19 * k / 2 + .02, -.5); m.rotation.set(0, 0, 0); }
  else { m.scale.setScalar(.85); m.position.set(-.33, SIGHT_H - .06, .02); m.rotation.set(-.08, Math.atan2(.33, .76), 0); }
}
function renderThermal() {
  const on = night && mode === 'mog' && sub === 'truck' && view === 'fp' && W.weapon !== 'msl' && (state === 'play' || state === 'pause');
  for (const o of thermal.mod || []) o.visible = night;
  thermal.mon.visible = on; if (!on) return;
  placeMonitor(); thermalScreen.uniforms.uTime.value = performance.now() / 1000; thermalScreen.uniforms.uBoost.value = composer && QUALS[qi].post ? 2.4 : 1;
  if (thermal.frame++ % 2) return;
  const c = thermal.cam; truck.gunPitchG.updateWorldMatrix(true, false); c.position.copy(truck.gunPitchG.localToWorld(new V3(0, SIGHT_H, -.5))); truck.gunPitchG.getWorldQuaternion(c.quaternion); c.updateMatrixWorld();
  thermalPass(c, thermal.rt);
}
function thermalPass(c, rt) {
  const au = renderer.shadowMap.autoUpdate, fog = scene.fog, hid = [sky, sunGlow, nightFx, muzzleFlash, tracerMesh, thermal.mon, specks, cable.line, getRunwayLights(), ...FX.map(f => f.s)].filter(Boolean).filter(o => o.visible);
  renderer.shadowMap.autoUpdate = false; scene.fog = null; for (const o of hid) o.visible = false;
  const dm = drones.filter(d => !d.dead).map(d => d.mesh), mm = missiles.map(m => m.mesh), own = [IC.mesh, RD.mesh].filter(o => o && o.visible), warmO = [...carMeshes, ...allies.map(a => a.root), ...(SWT.g.visible ? [...SWT.terr.map(T => T.mesh), ...SWT.police.filter(o => o.visible), ...SWT.cars.filter(c => !c.wreck).map(c => c.mesh)] : [])];
  for (const o of [...dm, ...mm, ...own, ...warmO]) o.visible = false;
  scene.overrideMaterial = coldMat; const bg = scene.background; scene.background = new THREE.Color(0x050505);
  renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, c);
  scene.overrideMaterial = null; scene.background = bg; scene.fog = fog;
  for (const o of [...dm, ...mm, ...own, ...warmO]) o.visible = true;
  // горячие: моторы БПЛА, ракеты, трассеры, свой дрон; тёплые: машины и люди; огонь — как есть
  const ac = renderer.autoClear; renderer.autoClear = false;
  const back = []; for (const o of [...dm, ...mm, ...own]) { back.push([o, o.parent]); thermal.hot.add(o); }
  tracerMesh.visible = true; thermal.hot.add(tracerMesh); renderer.render(thermal.hot, c);
  for (const [o, par] of back) par.add(o); scene.add(tracerMesh);
  const wb = []; for (const o of warmO) { wb.push([o, o.parent]); thermal.warm.add(o); } renderer.render(thermal.warm, c); for (const [o, par] of wb) par.add(o);
  const fire = FX.filter(f => f.kind === 'fire' || f.kind === 'flash' || f.kind === 'spark' || f.kind === 'debris').map(f => f.s);
  if (fire.length) { for (const o of fire) { o.visible = true; thermal.fx.add(o); } renderer.render(thermal.fx, c); for (const o of fire) scene.add(o); }
  renderer.autoClear = ac; renderer.setRenderTarget(null); renderer.shadowMap.autoUpdate = au;
  for (const o of hid) o.visible = true;
}
const flightThermal = () => night && state === 'play' && ((sub === 'fpv' || sub === 'raid') && !(sub === 'fpv' ? IC.dead > 0 : RD.dead > 0) || W.zoom && view === 'fp' && (sub === 'foot' || sub === 'truck') && W.weapon !== 'msl');
const tFull = { rt: new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), scene: new THREE.Scene(), cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
function renderFlightThermal() {
  const w = Math.max(320, SW * .6 | 0), h = Math.max(180, SH * .6 | 0); if (tFull.rt.width !== w || tFull.rt.height !== h) tFull.rt.setSize(w, h);
  if (!tFull.quad) { const m = thermalScreen.clone(); m.uniforms.tMap.value = tFull.rt.texture; m.uniforms.uCross.value = 0; m.depthTest = false; m.depthWrite = false; tFull.mat = m; tFull.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); tFull.quad.position.z = -.5; tFull.quad.frustumCulled = false; tFull.scene.add(tFull.quad); }
  tFull.mat.uniforms.uTime.value = performance.now() / 1000; tFull.mat.uniforms.uBoost.value = 1;
  thermalPass(camera, tFull.rt); renderer.render(tFull.scene, tFull.cam);
}
const QUALS = [
  { name: 'Низкая', pr: 1, shadow: 0, post: false },
  { name: 'Средняя', pr: 1.5, shadow: 2048, ext: 380, post: false },
  { name: 'Высокая', pr: 2, shadow: 4096, ext: 300, post: true },
  { name: 'Ультра', pr: 3, shadow: 4096, ext: 170, post: true }
];
let qi = clamp(+store.get('pvo-q', matchMedia('(pointer:coarse)').matches ? '1' : '2') || 0, 0, 3), composer = null, bloom = null;
const GradeShader = { uniforms: { tDiffuse: { value: null }, uSat: { value: .78 }, uCon: { value: 1.12 }, uVig: { value: .5 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uSat, uCon, uVig; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, uSat);
      c = (c - .5) * uCon + .5; c = mix(c * vec3(.94, 1., 1.06), c * vec3(1.05, 1., .93), smoothstep(.15, .85, l)); vec2 d = vUv - .5; c *= 1. - uVig * dot(d, d) * 1.8; gl_FragColor = vec4(clamp(c, 0., 1.), 1.); }` };
function makeComposer() {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt); composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .5, .45, 11);   // небо до компрессии ~4–9: светится только огонь, трассеры и солнце composer.addPass(bloom);
  composer.addPass(new OutputPass()); composer.addPass(new ShaderPass(GradeShader));
}
function applyQuality(auto = false) {
  const q = QUALS[qi]; pixelRatio = Math.min(devicePixelRatio || 1, q.pr);
  const sh = q.shadow > 0;
  if (renderer.shadowMap.enabled !== sh) { renderer.shadowMap.enabled = sh; scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); }); }
  if (sh) { if (sun.shadow.mapSize.x !== q.shadow) { sun.shadow.mapSize.set(q.shadow, q.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    const c = sun.shadow.camera; c.left = c.bottom = -q.ext; c.right = c.top = q.ext; c.updateProjectionMatrix(); }
  if (q.post && !composer) makeComposer();
  // огонь, трассеры и вспышки ярче — их подхватывает свечение
  const k = q.post ? 5 : 1; fireMat.color.setScalar(k); tracerMesh.material.color.setRGB(1, .14, .08).multiplyScalar(q.post ? 16 : 5); muzzleFlash.material.color.set(0xffb070).multiplyScalar(q.post ? 8 : 2.2);
  renderer.domElement.style.filter = q.post ? '' : 'saturate(.8) contrast(1.07) brightness(.97)';
  resize(); for (const b of document.querySelectorAll('.qbtn')) b.textContent = 'Графика: ' + q.name;
  if (!auto) store.set('pvo-q', String(qi));
}
function renderFrame() { if (composer && QUALS[qi].post) composer.render(); else renderer.render(scene, camera); }
function cycleQuality() { qi = (qi + 1) % QUALS.length; applyQuality(); sfx.click(); }
let wave = 0, queue = [], waveClock = 0, breakT = 0, score = 0, kills = 0, leaks = 0, hp = 100, hurt = 0;
const LEAK_MAX = 10; let allyKills = 0;
let UP = { msl: 0, mag: 30, dmg: 1, heat: 1, armor: 1, rate: 1, jam: 0, taken: {} }, upT = 0, upPool = [];
const freshUp = () => ({ dmg: 1, heat: 1, armor: 1, mag: 30, msl: 3, rate: 1, jam: 0, ant: 1, bat: 1, thrust: 1, taken: {} });
const UPGRADES = [
  { id: 'dmg', name: 'Бронебойно-зажигательные', text: 'Урон пуль +25%.', only: 'mog op raid', ok: () => (UP.taken.dmg || 0) < 4, apply: () => UP.dmg *= 1.25 },
  { id: 'msl', name: 'Ящик ракет', text: m => m === 'plane' ? '+2 управляемые ракеты.' : '+2 ракеты ПЗРК «Игла».', ok: () => true, apply: () => UP.msl += 2 },
  { id: 'heal', name: 'Аптечка и ремкомплект', text: '+40 к здоровью.', only: 'mog op', ok: () => hp < 100, apply: () => hp = Math.min(100, hp + 40) },
  { id: 'armor', name: 'Бронеплиты и сетка', text: 'Урон от FPV −30%.', only: 'mog op', ok: () => (UP.taken.armor || 0) < 2, apply: () => UP.armor *= .7 },
  { id: 'mag', name: 'Магазин на 45', text: 'АК-74 с увеличенным магазином.', only: 'mog op', ok: () => UP.mag < 45, apply: () => { UP.mag = 45; W.ammo = 45; } },
  { id: 'jam', name: 'Окопный РЭБ', text: 'FPV ближе 160 м теряют связь и падают.', only: 'mog op', ok: () => UP.jam < 2, apply: () => UP.jam++ },
  { id: 'rate', name: 'Форсированные пулемёты', text: 'Темп стрельбы +20%.', only: 'plane', ok: () => (UP.taken.rate || 0) < 3, apply: () => UP.rate *= 1.2 },
  { id: 'rd', name: 'Ещё два «Налётчика»', text: '+2 ударных БПЛА-перехватчика.', only: 'raid', ok: () => true, apply: () => RD.stock += 2 },
  { id: 'ic', name: 'Партия перехватчиков', text: '+3 FPV-перехватчика.', only: 'op', ok: () => true, apply: () => OP.stock += 3 },
  { id: 'ant', name: 'Направленная антенна', text: 'Дальность радиосвязи +40%, меньше помех.', only: 'op', ok: () => (UP.taken.ant || 0) < 2, apply: () => UP.ant *= 1.4 },
  { id: 'bat', name: 'Аккумуляторы 6S', text: 'Время полёта +40%, тяга +10%.', only: 'op', ok: () => (UP.taken.bat || 0) < 2, apply: () => { UP.bat *= 1.4; UP.thrust *= 1.1; } },
  { id: 'reserve', name: 'Второй эшелон ПВО', text: 'Соседний расчёт закрыл брешь: −2 прорыва.', ok: () => leaks > 0, apply: () => leaks = Math.max(0, leaks - 2) }
];
function openUpgrade() {
  const pool = UPGRADES.filter(u => (!u.only || u.only.split(' ').includes(mode)) && u.ok()).sort(() => Math.random() - .5).slice(0, 3);
  if (!pool.length) { breakT = 4; return; }
  state = 'upgrade'; W.firing = false; fireBtn.classList.remove('on');
  $('#upTitle').textContent = `Волна ${wave} отбита`;
  $('#upCards').replaceChildren(...pool.map((u, i) => { const b = document.createElement('button'); b.className = 'card';
    b.append(Object.assign(document.createElement('b'), { textContent: `${i + 1}. ${u.name}` }), Object.assign(document.createElement('span'), { textContent: typeof u.text === 'function' ? u.text(mode) : u.text }));
    b.addEventListener('click', () => pickUpgrade(u)); return b; }));
  upPool = pool; show('up');
}
function pickUpgrade(u) {
  if (state !== 'upgrade') return; u.apply(); UP.taken[u.id] = (UP.taken[u.id] || 0) + 1; sfx.click();
  state = 'play'; show(null); breakT = 4; last = performance.now(); hud(); subButtons();
}
const best = JSON.parse(store.get('pvo-best', '{}') || '{}');
function startGame(m) {
  mode = m; Object.assign(INV, { svd: false, rpg: 0, ags: false, gren: 2, fpv: 0, mor: 0 }); Object.assign(W, { pgun: 'ak', svdAmmo: 10, agsAmmo: 0, agsBox: 29, morBox: 0, morT: 0, morQ: 0 }); W.weapon = 'gun'; W.iglaT = 0; igla.visible = false; UP = freshUp(); upT = 0; MSL.target = null; MSL.lockT = 0; for (const x of missiles) scene.remove(x.mesh); missiles.length = 0; sub = 'truck'; wave = 0; queue = []; breakT = 4; score = 0; kills = 0; leaks = 0; hp = 100; W.heat = 0; W.over = false; W.ammo = 30; W.reloadT = 0; scopeOff();
  for (const d of drones) scene.remove(d.mesh); drones.length = 0; bullets.length = 0; columns.length = 0;
  IC.on = false; IC.mesh && (IC.mesh.visible = false); clearCable(); OP.props.visible = false;
  clearAllies(); RD.on = false; RD.dead = 0; RS.g.visible = false; if (RD.mesh) RD.mesh.visible = false;
  SWT.g.visible = m === 'swat'; if (m !== 'swat') { clearSwat(); for (const l of copLights) l.intensity = 0; for (const l of roomLights) l.intensity = 0; } setCityVisible(m !== 'swat');
  if (m === 'op') startOp();
  else if (m === 'raid') startRaid();
  else if (m === 'swat') { startSwat(1); setTimeout(() => state === 'play' && mode === 'swat' && openShop(false), 50); }
  else if (m === 'mog') {
    truck.pos.copy(findFree(-5600, 4350)); truck.yaw = Math.atan2(truck.pos.x, truck.pos.z); truck.v = 0; truck.g.visible = true;
    look.yaw = truck.yaw; look.pitch = .18; plane.visible = false;
  } else {
    truck.g.visible = false; plane.visible = true;
    Object.assign(st, { thr: 0, w: new V3(), crashed: null, brake: false });
    st.pos.copy(rw(-RWY_LEN / 2 + 90, 0, AC.gearH)); st.vel.set(0, 0, 0); st.q.setFromEuler(new THREE.Euler(0, RWY_YAW, 0));
    st.gear = true; st.gearPos = 1; st.flaps = 1; st.flapPos = .5; st.onGround = true; breakT = 25;
    setThrottleUI(0);
  }
  for (const f of FX) scene.remove(f.s); FX.length = 0; bannerT = 0; warnT = 0; hurt = 0; $('#banner').hidden = true; $('#warn').hidden = true; W.firing = false;
  ak.visible = false; view = 'fp'; if (m !== 'plane' && m !== 'raid' && m !== 'swat') spawnAllies(); setupControls(); hud(); state = 'play'; show(null);
  audio.start(); last = performance.now(); qualityT = 0; qualityN = 0;
  tryLandscape();
}
function findFree(x0, z0) {   // свободное место без домов вокруг, по спирали
  for (let i = 0; i < 400; i++) { const a = i * 2.4, r = i * 9, x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r;
    let ok = riverDist(x, z) > RIVER_W / 2 + 40; for (let k = 0; k < 8 && ok; k++) { const b = k / 8 * Math.PI * 2; if (hitBuilding(new V3(x + Math.cos(b) * 28, 1, z + Math.sin(b) * 28))) ok = false; }
    if (ok && !hitBuilding(new V3(x, 1, z))) return new V3(x, 0, z); }
  return new V3(x0, 0, z0);
}
function nextWave() {
  wave++; waveClock = 0;
  const list = [];
  const nU = mode === 'plane' ? 4 + wave * 2 : 3 + wave * 2;
  for (let i = 0; i < nU; i++) list.push(wave >= 3 && i % 4 === 3 ? 'jet' : 'uav');
  const nF = mode === 'mog' ? 1 + wave : mode === 'op' ? Math.floor(wave / 2) : 0; if (mode === 'raid' && wave > 1) RD.stock += 2; for (let i = 0; i < nF; i++) list.push('fpv');
  if (mode === 'op' && wave > 1) { OP.stock += 3; }
  list.sort(() => Math.random() - .5);
  queue = list.map((k, i) => ({ k, at: 3 + i * Math.max(1.6, 4.5 - wave * .3) }));
  banner(`Волна ${wave}`, `${nU} БПЛА самолётного типа${nF ? ` · ${nF} FPV` : ''}${mode === 'op' ? ` · перехватчиков ${OP.stock}` : ''}`);
  hud();
}
function waveTick(dt) {
  if (mode === 'swat') { swatTick(dt); return; }
  if (upT > 0) { upT -= dt; if (upT <= 0) openUpgrade(); return; }
  if (breakT > 0) { breakT -= dt; if (breakT <= 0) nextWave(); return; }
  waveClock += dt;
  while (queue.length && queue[0].at <= waveClock) { const q = queue.shift(); q.k === 'fpv' ? spawnFpv() : spawnUav(q.k === 'jet'); }
  if (!queue.length && !drones.length && !missiles.length && wave > 0) { upT = 2.4; UP.msl++; banner('Волна отбита', `+${wave * 250} очков · +1 ракета`); score += wave * 250; hud(); subButtons(); }
}
function gameOver(why) {
  if (state !== 'play') return; state = 'over';
  const rec = score > (best[mode] || 0); if (rec) { best[mode] = score; store.set('pvo-best', JSON.stringify(best)); }
  setTimeout(() => {
    $('#oTitle').textContent = 'Бой окончен'; $('#oScore').textContent = score.toLocaleString('ru-RU');
    $('#oText').textContent = `${why}. Волна ${wave}, сбито ${kills}, прорвалось ${leaks}. ${rec ? 'Новый рекорд!' : 'Рекорд: ' + (best[mode] || 0).toLocaleString('ru-RU')}`;
    show('over');
  }, 1800);
}
setCrashHandler(why => { explosion(st.pos.clone(), 1.6); gameOver(why); });

// ---------- управление ----------
const joyL = { x: 0, y: 0 }, joyR = { x: 0, y: 0 };
function bindJoy(el, out) {
  const stick = el.querySelector('.stick'); let pid = null;
  out.render = () => { const r = el.getBoundingClientRect(), R = r.width / 2 - 18; stick.style.transform = `translate(${out.x * R}px,${out.y * R}px)`; };
  const from = e => { const r = el.getBoundingClientRect(), R = r.width / 2 - 18; let dx = (e.clientX - r.left - r.width / 2) / R, dy = (e.clientY - r.top - r.height / 2) / R; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; } stick.style.transform = `translate(${dx * R}px,${dy * R}px)`; out.x = dx; out.y = dy; };
  el.addEventListener('pointerdown', e => { pid = e.pointerId; el.setPointerCapture(e.pointerId); from(e); });
  el.addEventListener('pointermove', e => { if (e.pointerId === pid) from(e); });
  const end = () => { pid = null; out.x = 0; if (!out.hold) out.y = 0; out.render(); };   // газ (hold) остаётся там, где отпустили
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
bindJoy($('#joyL'), joyL); bindJoy($('#joyR'), joyR);
const stickThr = () => clamp((1 - joyL.y) / 2, 0, 1);   // левый стик: вверх — газ, вниз — 0
function holdThrottle(on) { joyL.hold = on; joyL.x = 0; joyL.y = on ? 1 : 0; joyL.render(); }
{ const el = $('#look'); let pid = null, lx = 0, ly = 0;
  el.addEventListener('pointerdown', e => { if (pid !== null) return; pid = e.pointerId; el.setPointerCapture(e.pointerId); lx = e.clientX; ly = e.clientY; });
  el.addEventListener('pointermove', e => { if (e.pointerId !== pid) return; const s = .0042 * (camera.fov / 62) * (720 / Math.max(SH, 300)); look.yaw -= (e.clientX - lx) * s; look.pitch = clamp(look.pitch - (e.clientY - ly) * s, -.35, 1.35); lx = e.clientX; ly = e.clientY; });
  const end = e => { if (e.pointerId === pid) pid = null; }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); }
for (const b of document.querySelectorAll('.ib, .fire')) { const t = b.querySelector('.t'); if (t) Object.defineProperty(b, 'textContent', { get: () => t.textContent, set: v => { t.textContent = v; } }); }
const fireBtn = $('#bFire');
fireBtn.addEventListener('pointerdown', e => { e.preventDefault(); W.firing = true; fireBtn.classList.add('on'); fireBtn.setPointerCapture(e.pointerId); });
for (const ev of ['pointerup', 'pointercancel']) fireBtn.addEventListener(ev, () => { W.firing = false; fireBtn.classList.remove('on'); });
function cycleScope() {   // ДШК: ×4 → ×8; автомат: ×4 (ПСО); ПЗРК: ×2 без сетки
  const steps = W.weapon === 'msl' ? [0, 2] : sub === 'truck' || W.pgun === 'svd' ? [0, 4, 8] : W.pgun === 'ags' ? [0, 2.7] : [0, 4];
  W.mag = steps[(steps.indexOf(W.mag) + 1) % steps.length] || 0; W.zoom = W.mag > 0;
  $('#bAim').classList.toggle('on', W.zoom); $('#bAim').textContent = W.mag ? 'Прицел ×' + W.mag : 'Прицел'; sfx.click();
}
function scopeOff() { W.mag = 0; W.zoom = false; $('#bAim').classList.remove('on'); $('#bAim').textContent = 'Прицел'; }
$('#bAim').addEventListener('click', cycleScope);
$('#bExit').addEventListener('click', toggleExit);
$('#bReload').addEventListener('click', () => reload());
$('#bMsl').addEventListener('click', toggleIgla);
$('#bWing').addEventListener('click', () => { if (mode === 'swat' && sub === 'foot' && state === 'play') launchRaid(); });
$('#bView').addEventListener('click', () => { view = view === 'fp' ? 'tp' : 'fp'; sfx.click(); });
$('#bPause').addEventListener('click', pause);
// звук: значок отражает сохранённое состояние; аудио «будится» любым касанием и при возврате в приложение
function wakeAudio() { if (!audio.ctx) audio.start(); else if (audio.ctx.state !== 'running') audio.ctx.resume?.()?.catch?.(() => {}); }
function initAudioUI() {
  $('#bSound').classList.toggle('muted', audio.muted); $('#bSound').setAttribute('aria-label', audio.muted ? 'Звук выключен' : 'Звук');
  for (const ev of ['pointerdown', 'touchend', 'keydown']) addEventListener(ev, wakeAudio, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wakeAudio(); });
}
$('#bSound').addEventListener('click', () => { audio.muted = !audio.muted; $('#bSound').classList.toggle('muted', audio.muted); $('#bSound').setAttribute('aria-label', audio.muted ? 'Звук выключен' : 'Звук'); audio.applyMute(); });
// РУД и кнопки самолёта
const thrEl = $('#thr'), thrKnob = $('#thrKnob'), thrFill = $('#thrFill');
function setThrottleUI(v) { st.thr = clamp(v, 0, 1); const h = thrEl.clientHeight - 26; thrKnob.style.bottom = (st.thr * h) + 'px'; thrFill.style.height = (st.thr * 100) + '%'; thrKnob.textContent = Math.round(st.thr * 100) + '%'; }
{ let pid = null; const from = e => { const r = thrEl.getBoundingClientRect(); setThrottleUI(1 - (e.clientY - r.top - 13) / (r.height - 26)); };
  thrEl.addEventListener('pointerdown', e => { pid = e.pointerId; thrEl.setPointerCapture(e.pointerId); from(e); });
  thrEl.addEventListener('pointermove', e => { if (e.pointerId === pid) from(e); });
  thrEl.addEventListener('pointerup', () => pid = null); thrEl.addEventListener('pointercancel', () => pid = null); }
function toggleGear() { if (st.onGround && st.gear) { flashWarn('Шасси нельзя убрать на земле', true); return; } st.gear = !st.gear; planeButtons(); sfx.click(); }
function cycleFlaps() { st.flaps = (st.flaps + 1) % 3; planeButtons(); sfx.click(); }
function planeButtons() { $('#bGear').textContent = st.gear ? 'Шасси ▼' : 'Шасси ▲'; $('#bGear').classList.toggle('on', st.gear); $('#bFlaps').textContent = 'Закр ' + ['0°', '15°', '30°'][st.flaps]; $('#bFlaps').classList.toggle('amber', st.flaps > 0); $('#bBrake').classList.toggle('amber', st.brake); }
$('#bGear').addEventListener('click', toggleGear); $('#bFlaps').addEventListener('click', cycleFlaps);
{ const b = $('#bBrake'); b.addEventListener('pointerdown', e => { e.preventDefault(); st.brake = true; planeButtons(); }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => { st.brake = false; planeButtons(); }); }
function setupControls() { setupControls0(); layout(); }
function layout() {   // позиции задаёт CSS по раскладке: «наземная» или «полёт»
  for (const el of [$('#rbtns'), $('#weap'), fireBtn, $('#joyL')]) el.removeAttribute('style');
  fireBtn.classList.remove('plane'); document.body.dataset.lay = sub === 'fpv' || sub === 'raid' ? 'flight' : 'ground';
  $('#weap').hidden = document.body.dataset.lay === 'flight';
}
function setupControls0() {
  const pl = mode === 'plane', fp = (mode === 'op' || mode === 'swat') && sub === 'fpv';
  if (mode === 'raid' || sub === 'raid') { raidControls(); return; }
  if (mode === 'op' || mode === 'swat') {
    $('#look').hidden = fp; $('#thr').hidden = true; $('#pbtns').hidden = true; $('#joyR').hidden = !fp; $('#joyL').hidden = false;
    $('#joyL').style.left = ''; $('#joyLab').textContent = fp ? 'Газ ↕ · рыскание ↔' : 'Ходьба'; if (joyL.hold !== fp) holdThrottle(fp);
    $('#joyR .lab').textContent = 'Тангаж ↕ · крен ↔';
    $('#bAim').hidden = fp; $('#bExit').hidden = false; $('#bMsl').hidden = false; fireBtn.classList.toggle('plane', fp);
    Object.assign($('#rbtns').style, fp ? { top: 'calc(env(safe-area-inset-top) + 52px)', left: 'calc(env(safe-area-inset-left) + 100px)', bottom: 'auto', right: 'auto', flexDirection: 'row' } : { top: '', left: '', bottom: '', right: '', flexDirection: '' });
    $('#weap').hidden = fp; $('#weap').style.bottom = ''; $('#weap').style.right = '';
    Object.assign(fireBtn.style, fp ? { right: 'calc(env(safe-area-inset-right) + min(42vh,160px) + 34px)', bottom: 'calc(env(safe-area-inset-bottom) + 24px)' } : { right: '', bottom: '' });
    subButtons(); return;
  }
  if (joyL.hold) holdThrottle(false); $('#joyL').style.left = ''; $('#joyR .lab').textContent = 'Штурвал: тангаж ↕ крен ↔'; $('#bMsl').hidden = false; $('#weap').hidden = false;
  Object.assign($('#rbtns').style, { top: '', left: '', flexDirection: '' }); Object.assign(fireBtn.style, { right: '', bottom: '' });
  $('#joyL').hidden = pl; $('#look').hidden = pl; $('#thr').hidden = !pl; $('#pbtns').hidden = !pl; $('#joyR').hidden = !pl;
  $('#bExit').hidden = pl; $('#bAim').hidden = pl; fireBtn.classList.toggle('plane', pl);
  $('#rbtns').style.bottom = pl ? 'calc(env(safe-area-inset-bottom) + min(42vh,160px) + 30px)' : '';
  $('#weap').style.bottom = pl ? 'calc(env(safe-area-inset-bottom) + min(42vh,160px) + 30px)' : ''; $('#weap').style.right = pl ? 'calc(env(safe-area-inset-right) + 104px)' : '';
  $('#rbtns').style.right = pl ? 'calc(env(safe-area-inset-right) + 272px)' : '';
  planeButtons(); subButtons();
}
function subButtons() {
  if (mode !== 'swat') $('#bAssault').hidden = true;
  if (mode !== 'swat' || sub !== 'foot') { $('#bWing').hidden = true; $('#bGun').hidden = true; $('#bGren').hidden = true; }
  else { $('#bGun').hidden = false; $('#bGun').textContent = { ak: 'АК-74', svd: 'СВД', rpg: '«Муха»', ags: 'АГС-17', mor: '«Василёк»' }[W.pgun]; $('#bGren').hidden = false; $('#bGren').textContent = `Граната · ${INV.gren}`; }
  if (mode === 'raid' || sub === 'raid') {
    const fl = sub === 'raid';
    $('#bExit').hidden = fl; $('#bExit').textContent = fl ? 'Вернуться' : `Пуск · ${RD.stock}`; $('#bExit').classList.toggle('on', !fl && RD.stock > 0);
    $('#bMsl').hidden = true; $('#bReload').hidden = fl; fireBtn.textContent = fl ? 'ПОДРЫВ' : 'ОГОНЬ';
    $('#wName').textContent = fl ? '«Налётчик»' : WEAP.ak.name; return;
  }
  if (mode === 'op' || mode === 'swat') {
    const fp = sub === 'fpv';
    $('#bExit').hidden = fp; $('#bExit').textContent = fp ? 'Вернуться' : `Взлёт · ${OP.stock}`; $('#bExit').classList.toggle('on', !fp && OP.stock > 0);
    $('#bMsl').textContent = fp ? (IC.acro ? 'АКРО' : 'СТАБ') : (OP.link === 'fiber' ? 'Оптоволокно' : 'Радио');
    $('#bMsl').classList.toggle('on', false); $('#bMsl').hidden = fp || mode === 'swat'; $('#bReload').hidden = fp; fireBtn.textContent = fp ? 'ПОДРЫВ' : 'ОГОНЬ';
    $('#wName').textContent = fp ? `${mode === 'swat' ? 'Ударный FPV' : 'Перехватчик'} · ${IC.link === 'fiber' ? 'оптоволокно' : 'радио 5,8 ГГц'}` : { ak: WEAP.ak.name, svd: WEAP.svd.name, rpg: 'РПГ-18 «Муха»', ags: 'АГС-17 «Пламя»', mor: '2Б9 «Василёк»' }[W.pgun] || WEAP.ak.name;
    if (mode === 'swat') { $('#bMsl').hidden = true; const bw = $('#bWing'); bw.hidden = fp; bw.textContent = `Крыло · ${RD.stock}`; bw.classList.toggle('on', RD.stock > 0); }
    $('#bAssault').hidden = true;
    return;
  }
  const msl = mode === 'mog' && W.weapon === 'msl';
  $('#bMsl').textContent = mode === 'plane' ? 'Ракета ' + UP.msl : msl ? (sub === 'truck' ? 'К ДШК' : 'К автомату') : 'ПЗРК ' + UP.msl;
  $('#bMsl').classList.toggle('on', msl); $('#bMsl').classList.toggle('amber', mode === 'plane' && MSL.lockT >= LOCK_TIME);
  fireBtn.textContent = msl ? 'ПУСК' : 'ОГОНЬ';
  if (msl) { $('#wName').textContent = '9К38 «Игла» · ракет ' + UP.msl; $('#bReload').hidden = true; $('#joyLab').textContent = sub === 'truck' ? 'Газ ↑ · тормоз ↓ · руль ↔' : 'Ходьба'; $('#bExit').textContent = sub === 'truck' ? 'Спрыгнуть' : player.pos.distanceTo(truck.pos) < 7 ? 'В пикап' : 'Пикап далеко'; return; }
  if (mode === 'plane') { $('#wName').textContent = WEAP.air.name; $('#bReload').hidden = true; $('#joyLab').textContent = ''; return; }
  const near = sub === 'foot' && player.pos.distanceTo(truck.pos) < 7;
  $('#bExit').textContent = sub === 'truck' ? 'Спрыгнуть' : near ? 'В пикап' : 'Пикап далеко';
  $('#bExit').classList.toggle('on', near);
  $('#bReload').hidden = sub !== 'foot';
  $('#wName').textContent = sub === 'truck' ? WEAP.mg.name : WEAP.ak.name;
  $('#joyLab').textContent = sub === 'truck' ? 'Газ ↑ · тормоз ↓ · руль ↔' : 'Ходьба';
}
function toggleIgla() {
  if (mode === 'plane') { launchMissile(); return; }
  if (mode === 'raid' || sub === 'raid') { if (sub === 'raid') { RD.stab = !RD.stab; sfx.click(); subButtons(); } return; }
  if (mode === 'op' || mode === 'swat') { if (sub === 'fpv') { IC.acro = !IC.acro; sfx.click(); } else { OP.link = OP.link === 'fiber' ? 'radio' : 'fiber'; sfx.click(); } subButtons(); return; }
  if (state !== 'play') return;
  if (W.weapon !== 'msl' && UP.msl <= 0) { flashWarn('Ракет нет', true); return; }
  W.weapon = W.weapon === 'msl' ? 'gun' : 'msl'; W.firing = false; fireBtn.classList.remove('on'); sfx.jump(); subButtons();
  if (W.weapon === 'msl') flashWarn('ПЗРК: держите цель в рамке до захвата', true);
}
function toggleExit() {
  if ((mode === 'raid' || sub === 'raid') && state === 'play') { sub === 'raid' ? rdEnd('Полёт прерван', true) : launchRaid(); return; }
  if ((mode === 'op' || mode === 'swat') && state === 'play') { sub === 'fpv' ? endFlight('Полёт прерван', true) : launchIC(); return; }
  if (mode !== 'mog' || state !== 'play') return;
  if (sub === 'truck') {
    if (Math.abs(truck.v) > 4) { flashWarn('Сбросьте скорость, чтобы спрыгнуть', true); return; }
    sub = 'foot'; const side = new V3(Math.cos(truck.yaw), 0, -Math.sin(truck.yaw)); player.pos.copy(truck.pos).addScaledVector(side, -2.2); truck.v = 0; ak.visible = true; sfx.jump();
  } else {
    if (player.pos.distanceTo(truck.pos) > 7) { flashWarn('Подойдите к пикапу', true); return; }
    sub = 'truck'; ak.visible = false; sfx.jump();
  }
  scopeOff(); subButtons();
}
const magOf = () => W.pgun === 'svd' ? 10 : UP.mag;
function reload() { if (sub === 'foot' && W.pgun === 'mor') { if (W.morBox < 4 && !W.morQ && INV.mor > 0) morLoad(); return; } if (sub !== 'foot' || W.reloadT > 0 || W.ammo === magOf() || W.pgun === 'rpg' || W.pgun === 'ags') return; W.reloadT = (W.pgun === 'svd' ? WEAP.svd : WEAP.ak).reload; sfx.reload(); }
const keys = new Set();
const KM = { 'й': 'q', 'ц': 'w', 'ф': 'a', 'ы': 's', 'в': 'd', 'у': 'e', 'к': 'r', 'я': 'z', 'с': 'c', 'з': 'p', 'п': 'g', 'а': 'f', 'и': 'b' };
const keyOf = e => e.key.length === 1 ? (KM[e.key.toLowerCase()] || e.key.toLowerCase()) : e.key;
addEventListener('keydown', e => {
  if (state === 'upgrade' && /^[1-3]$/.test(e.key) && upPool[+e.key - 1]) { pickUpgrade(upPool[+e.key - 1]); return; }
  if (state !== 'play') return; const k = keyOf(e); keys.add(k);
  if (k === ' ') { W.firing = true; e.preventDefault(); }
  if (k === 'e') toggleExit(); if (k === 'r') reload(); if (k === 'q') toggleIgla(); if (k === 'g' && mode === 'swat') throwGrenade(); if (k === 't' && mode === 'swat') cycleGun(); if (k === 'z') $('#bAim').click(); if (k === 'c') $('#bView').click(); if (k === 'p' || k === 'Escape') pause();
  if (mode === 'plane') { if (k === 'g') toggleGear(); if (k === 'f') cycleFlaps(); if (k === 'b') { st.brake = true; planeButtons(); } }
  if (mode === 'op' && sub === 'fpv' && k === 'f') toggleIgla();
  if (k.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', e => { const k = keyOf(e); keys.delete(k); if (k === ' ') W.firing = false; if (k === 'b') { st.brake = false; planeButtons(); } });
addEventListener('blur', () => { keys.clear(); W.firing = false; });
function keyAxes(dt) {
  const kx = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0), ky = (keys.has('s') ? 1 : 0) - (keys.has('w') ? 1 : 0);
  const ax = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0), ay = (keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowUp') ? 1 : 0);
  if (mode !== 'plane' && sub !== 'fpv' && sub !== 'raid') { const k = camera.fov / 62; look.yaw -= ax * dt * 1.6 * k; look.pitch = clamp(look.pitch - ay * dt * 1.2 * k, -.35, 1.35); }
  return { kx, ky, ax, ay };
}

// ---------- стрельба по режиму ----------
const _camF = new V3();
function weaponTick(dt) {
  if (W.iglaT > 0) { W.iglaT -= dt; if (W.iglaT <= 0 && W.weapon === 'msl') flashWarn('Новая труба готова', true); }
  if (W.weapon === 'msl' && UP.msl <= 0 && W.iglaT <= 0 && !missiles.length) { W.weapon = 'gun'; subButtons(); }
  W.cool = Math.max(W.cool - dt, -1 / 30); W.recoil = Math.max(0, W.recoil - dt * 8); W.kick *= Math.max(0, 1 - dt * 9); W.kickY *= Math.max(0, 1 - dt * 9);
  if (W.reloadT > 0) { W.reloadT -= dt; if (W.reloadT <= 0) W.ammo = magOf(); }
  W.rpgT -= dt; W.grenT -= dt; if (W.agsT > 0) W.agsT -= dt;
  if (W.morT > 0) { W.morT -= dt; if (W.morT <= 0) { W.morBox = 4; subButtons(); } }
  if (W.morQ > 0 && mode === 'swat') { W.morCool -= dt; if (W.morCool <= 0) { W.morCool = .38; W.morQ--; W.morBox--; morShot(); if (W.morBox <= 0 && INV.mor > 0) setTimeout(morLoad, 700); } }
  muzzleFlash.visible = false;
  if (!W.firing || state !== 'play') return;
  if (mode === 'plane') {
    if (st.crashed) return; const w = WEAP.air;
    while (W.cool <= 0) { W.cool += 1 / (w.rate * UP.rate);
      const f = new V3(0, 0, -1).applyQuaternion(st.q);
      for (const s of [-1.5, 1.5]) shoot(new V3(s, -.35, -1.6).applyQuaternion(st.q).add(st.pos), f, st.vel, w);
      sfx.gun('air'); }
    muzzleFlash.position.copy(new V3(0, -.3, -5).applyQuaternion(st.q).add(st.pos)); muzzleFlash.scale.setScalar(1.6); muzzleFlash.visible = Math.random() < .7;
    return;
  }
  camera.getWorldDirection(_camF);
  if (sub === 'fpv') { W.firing = false; fireBtn.classList.remove('on'); icDetonate(); return; }
  if (sub === 'raid') { W.firing = false; fireBtn.classList.remove('on'); rdDetonate(); return; }
  if (W.weapon === 'msl') { W.firing = false; fireBtn.classList.remove('on'); if (W.iglaT <= 0) launchMissile(); return; }
  if (sub === 'foot' && W.pgun === 'rpg') { W.firing = false; fireBtn.classList.remove('on'); if (W.rpgT > 0 || INV.rpg <= 0) return; INV.rpg--; W.rpgT = 1.4;
    const o = camera.localToWorld(new V3(.14, -.1, -.7)); fireProj('rpg', o, _camF.clone().multiplyScalar(115)); sfx.launch(); fx('smoke', camera.localToWorld(new V3(.14, -.1, .9)), 2.5, 2, new V3(0, .5, 0), 0xcfcfcf); if (INV.rpg <= 0) setTimeout(() => { W.pgun = 'ak'; subButtons(); }, 900); subButtons(); return; }
  if (sub === 'foot' && W.pgun === 'mor') { W.firing = false; fireBtn.classList.remove('on'); if (W.morT > 0 || W.morQ > 0) return;
    if (W.morBox <= 0) { if (INV.mor > 0) morLoad(); else flashWarn('Мин нет — купите кассету в магазине', true); return; }
    W.morQ = W.morBox; W.morCool = 0; return; }
  if (sub === 'foot' && W.pgun === 'ags') { if (W.agsT > 0) return; if (W.agsBox <= 0) { if (W.agsAmmo > 0) { W.agsT = 4; const n = Math.min(29, W.agsAmmo); W.agsAmmo -= n; W.agsBox = n; sfx.reload(); } return; }
    while (W.cool <= 0 && W.agsBox > 0) { W.cool += 1 / 6.5; W.agsBox--; const o = agsG.userData.pitch.localToWorld(new V3(0, .02, -.66)); fireProj('ags', o, _camF.clone().multiplyScalar(185)); sfx.ags(o); W.recoil = 1; } return; }
  if (sub === 'truck') {
    const w = WEAP.mg;
    while (W.cool <= 0) { W.cool += 1 / w.rate; const o = truck.muzzle.getWorldPosition(new V3());
      const aimPt = camera.position.clone().addScaledVector(_camF, 600), dir = aimPt.sub(o).normalize();
      shoot(o, dir, null, w); W.recoil = 1; sfx.gun('mg'); }
    muzzleFlash.position.copy(truck.muzzle.getWorldPosition(new V3())); muzzleFlash.scale.setScalar(.55); muzzleFlash.visible = Math.random() < .75;
  } else {
    if (W.reloadT > 0) return; const w = W.pgun === 'svd' ? WEAP.svd : WEAP.ak;
    if (W.ammo <= 0) { reload(); return; }
    while (W.cool <= 0 && W.ammo > 0) { W.cool += 1 / w.rate; W.ammo--; const o = camera.position.clone().addScaledVector(_camF, .7).add(new V3(0, -.08, 0));
      shoot(o, _camF, null, w); W.recoil = 1; W.kick = Math.min(.05, W.kick + (W.pgun === 'svd' ? .02 : .0035)); W.kickY += (Math.random() - .5) * .003; sfx.gun(W.pgun === 'svd' ? 'svd' : 'ak'); }
    const mz = W.zoom ? new V3(0, -.08, -1.1) : new V3(.2, -.2, -1.0); camera.localToWorld(mz); muzzleFlash.position.copy(mz); muzzleFlash.scale.setScalar(.13); muzzleFlash.visible = Math.random() < .8;
    if (W.ammo === 0) reload();
  }
  W.cool = Math.max(W.cool, -0.2);
}

// ---------- камера по режиму ----------
const chase = new V3();
function updCamera(dt) {
  const baseFov = camera.aspect > 1.3 ? 62 : 75, zoomFov = W.mag ? 2 * Math.atan(Math.tan(baseFov * _D2R / 2) / W.mag) / _D2R : baseFov;
  if (mode === 'plane') {
    plane.position.copy(st.pos); plane.quaternion.copy(st.q);
    if (view === 'fp') {
      camera.fov = camera.aspect > 1.3 ? 52 : 70; camera.position.copy(new V3(-.3, .93, -1.18)).applyQuaternion(st.q).add(st.pos); camera.quaternion.copy(st.q); camera.rotateX(-.1);
      parts.cab.visible = true; parts.body.forEach(o => o.visible = false);
    } else {
      camera.fov = camera.aspect > 1.3 ? 50 : 62; parts.body.forEach(o => o.visible = true); parts.cab.visible = false;
      const back = new V3(0, 3.2, 15).applyQuaternion(st.q); back.y = Math.max(back.y, 2.2); const want = st.pos.clone().add(back);
      if (chase.lengthSq() === 0) chase.copy(want); chase.lerp(want, Math.min(1, dt * 5 + .001)); chase.y = Math.max(1.5, chase.y);
      camera.position.copy(chase); camera.lookAt(st.pos.clone().add(new V3(0, 0, -8).applyQuaternion(st.q)));
    }
  } else if (sub === 'raid') { raidCamera(dt);
  } else if (sub === 'fpv') {
    camera.fov = camera.aspect > 1.3 ? 84 : 100;   // широкоугольная курсовая камера с наклоном вверх
    camera.position.copy(new V3(0, .05, -.15).applyQuaternion(IC.q).add(IC.pos)); camera.quaternion.copy(IC.q).multiply(CAM_TILT);
    if (IC.dead > 0) camera.position.add(new V3((Math.random() - .5) * .02, (Math.random() - .5) * .02, 0));
  } else if (sub === 'truck') {
    camera.fov += (zoomFov - camera.fov) * Math.min(1, dt * 10);
    const msl = W.weapon === 'msl', gunRelYaw = look.yaw - truck.yaw;
    if (msl) { truck.gunYawG.rotation.y *= 1 - Math.min(1, dt * 4); truck.gunPitchG.rotation.x += (.12 - truck.gunPitchG.rotation.x) * Math.min(1, dt * 4); }
    else { truck.gunYawG.rotation.y = gunRelYaw; truck.gunPitchG.rotation.x = look.pitch - W.recoil * .01; }
    const pivot = truck.gunYawG.getWorldPosition(new V3());
    const dir = new V3(-Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), -Math.cos(look.yaw) * Math.cos(look.pitch));
    if (view === 'fp' && msl) camera.position.copy(truck.g.localToWorld(new V3(-.5, 2.3, 1.75)));
    else if (view === 'fp') { truck.gunPitchG.updateWorldMatrix(true, true); camera.position.copy(truck.gunPitchG.localToWorld(new V3(0, SIGHT_H, W.zoom ? .5 : .78))); }
    else camera.position.copy(pivot).add(new V3(0, 2.4, 0)).addScaledVector(dir, -9);
    camera.position.x += (Math.random() - .5) * W.recoil * .02; camera.position.y += (Math.random() - .5) * W.recoil * .02;
    if (truck.gunModel) truck.gunModel.visible = !(W.zoom && view === 'fp' && !msl);   // в прицел пулемёт не загораживает обзор
    camera.lookAt(camera.position.clone().add(dir));
  } else {
    camera.fov += (zoomFov - camera.fov) * Math.min(1, dt * 10);
    const lp = look.pitch + W.kick, ly = look.yaw + W.kickY, dir = new V3(-Math.sin(ly) * Math.cos(lp), Math.sin(lp), -Math.cos(ly) * Math.cos(lp));
    camera.position.copy(player.pos).setY(player.pos.y + 1.65 + Math.sin(player.bob) * .035);
    if (view === 'tp') camera.position.addScaledVector(dir, -3.5).add(new V3(0, .6, 0));
    camera.lookAt(camera.position.clone().add(dir));
    ak.position.set(W.zoom ? 0 : .2, W.zoom ? -.1 : -.22 + Math.sin(player.bob * 2) * .006, -.42 + W.recoil * .025); ak.rotation.y = W.zoom ? 0 : -.04;
    ak.rotation.x = W.recoil * .04; ak.visible = view === 'fp' && W.weapon !== 'msl' && !W.zoom && W.pgun === 'ak';
    svdM.visible = view === 'fp' && !W.zoom && W.pgun === 'svd'; svdM.position.set(.2, -.22 + Math.sin(player.bob * 2) * .006, -.42 + W.recoil * .05); svdM.rotation.x = W.recoil * .08;
    rpgM.visible = view === 'fp' && W.pgun === 'rpg' && INV.rpg > 0 && W.rpgT < .6;
    morG.visible = morMark.visible = mode === 'swat' && W.pgun === 'mor';
    if (morG.visible) { const f = fwdOf(look.yaw), side = new V3(-f.z, 0, f.x); morG.position.copy(player.pos).addScaledVector(f, 1.5).addScaledVector(side, 1.75).setY(player.pos.y); camera.position.y -= .55; morG.rotation.y = look.yaw; morG.userData.pitch.rotation.x = MOR_EL;
      W.morAim.copy(player.pos).addScaledVector(f, morRange()).setY(.12); if (!morMark.userData.s) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: 0xff5a30, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false })); sp.scale.setScalar(.085); sp.position.y = .4; sp.renderOrder = 6; morMark.add(sp); morMark.userData.s = sp; }
      morMark.position.copy(W.morAim); morMark.scale.setScalar(1 + morRange() / 160); morMark.material.opacity = .45 + Math.sin(performance.now() / 160) * .25; }
    agsG.visible = mode === 'swat' && W.pgun === 'ags'; if (agsG.visible) { agsG.position.copy(player.pos).addScaledVector(fwdOf(look.yaw), .9); agsG.rotation.y = look.yaw; agsG.userData.pitch.rotation.x = look.pitch; camera.position.y -= .75; }
  }
  // труба ПЗРК на плече: опускается при смене трубы, качается при ходьбе
  igla.visible = mode === 'mog' && W.weapon === 'msl' && view === 'fp' && UP.msl + (W.iglaT > 0 ? 1 : 0) > 0;
  if (igla.visible) { const k = W.iglaT > 0 ? Math.sin(Math.min(1, (3.2 - W.iglaT) / 3.2) * Math.PI) : 0, bob = sub === 'foot' ? Math.sin(player.bob * 2) * .005 : 0;
    igla.position.set(k * .12, -k * .45 + bob, k * .2); igla.rotation.set(-k * .5, 0, k * .3); iglaLamp(igla, MSL.target ? (MSL.lockT >= LOCK_TIME ? 2 : 1) : 0); }
  if (IC.mesh) { IC.mesh.visible = (mode === 'op' || mode === 'swat') && (IC.on ? sub !== 'fpv' : OP.stock > 0); if (!IC.on && OP.pad) { IC.mesh.position.copy(OP.pad); IC.mesh.quaternion.setFromAxisAngle(Y, OP.yaw); } }
  if (shake > 0) { camera.position.add(new V3(R2(), R2(), R2()).multiplyScalar(shake * .18)); camera.rotateZ(R2() * shake * .025); shake = Math.max(0, shake - dt * 2.4); }
  camera.updateProjectionMatrix();
  sky.position.copy(camera.position);
  const fx0 = Math.round(camera.position.x / 8) * 8, fz0 = Math.round(camera.position.z / 8) * 8;
  sun.target.position.set(fx0, 0, fz0); sun.position.set(fx0, 0, fz0).addScaledVector(sunDir, 3500);
}
function footTick(dt, kx, ky) {
  const mx = clamp(joyL.x + kx, -1, 1), my = clamp(joyL.y + ky, -1, 1);
  const f = fwdOf(look.yaw), r = new V3(-f.z, 0, f.x), sp = 4.6 * (W.zoom ? .5 : 1) * (mode === 'swat' ? KIT_ARM[KIT.armor].sp : 1);
  const mv = f.clone().multiplyScalar(-my).addScaledVector(r, mx); if (mv.lengthSq() > 1) mv.normalize();
  const np = player.pos.clone().addScaledVector(mv, sp * dt);
  if (mode === 'op') { if (onRoof(np, .9)) player.pos.copy(np); }
  else if (mode === 'swat') { if (W.pgun === 'ags' || W.pgun === 'mor') return; const a = houseHit(np.clone().setY(player.pos.y + 1)), b = houseHit(np.clone().setY(player.pos.y + 1.6)), door = h => !h || (h.t && h.t.door) || h.kind === 'glass'; if (door(a) && door(b) && !underStair(np, player.pos.y) && !SWT.cars.some(c => !c.wreck && c.mesh.position.distanceTo(np) < 2)) player.pos.copy(np); }
  else if (!hitBuilding(new V3(np.x, 1, np.z)) && riverDist(np.x, np.z) > RIVER_W / 2 + 1 && np.distanceTo(truck.pos) > 2.2) player.pos.copy(np);
  if (mode === 'swat') {   // подъём по лестнице, падение в проём или с разрушенного перекрытия
    const sup = swFloor(player.pos, player.pos.y);
    if (player.pos.y - sup > .35 || player.vy < 0) { player.vy -= 9.81 * dt; player.pos.y += player.vy * dt; if (player.pos.y <= sup) { if (player.vy < -6.5) { const d = Math.round((-player.vy - 6) * 9); hp -= d; hurt = 1; flashWarn('Падение: −' + d); hud(); if (hp <= 0) gameOver('Вы разбились при падении'); } sfx.thud(); player.pos.y = sup; player.vy = 0; } }
    else { player.pos.y = sup; player.vy = 0; }
  }
  if (mv.lengthSq() > .01) { player.bob += dt * 9; const sN = Math.floor(player.bob / Math.PI); if (sN !== player.lastStep) { player.lastStep = sN; sfx.step(); } }
}

// ---------- звук: синтез с пространством, эхом и затуханием в воздухе ----------
const audio = { ctx: null, master: null, out: null, verbIn: null, echoIn: null, muted: store.get('pvo-mute', '0') === '1', white: null, brown: null, voices: [], eng: null, waves: {},
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    const c = this.ctx;
    this.out = c.createGain(); const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 5; comp.attack.value = .002; comp.release.value = .22;
    this.out.connect(comp); comp.connect(c.destination);
    this.master = c.createGain(); this.master.connect(this.out); this.applyMute();
    // реверберация открытого пространства
    const verb = c.createConvolver(); verb.buffer = this.makeIR(2.6); this.verbIn = c.createGain(); const vOut = c.createGain(); vOut.gain.value = .5;
    this.verbIn.connect(verb); verb.connect(vOut); vOut.connect(this.master);
    // эхо от стен домов
    this.echoIn = c.createGain(); const dl = c.createDelay(1.5); dl.delayTime.value = .29; const fb = c.createGain(); fb.gain.value = .3; const elp = c.createBiquadFilter(); elp.type = 'lowpass'; elp.frequency.value = 1500; const eo = c.createGain(); eo.gain.value = .35;
    const dl2 = c.createDelay(1.5); dl2.delayTime.value = .47; const eo2 = c.createGain(); eo2.gain.value = .2;
    this.echoIn.connect(dl); dl.connect(elp); elp.connect(fb); fb.connect(dl); elp.connect(eo); eo.connect(this.master); this.echoIn.connect(dl2); dl2.connect(elp); dl2.connect(eo2); eo2.connect(verb);
    // шумы
    const mk = (sec, fn) => { const b = c.createBuffer(1, c.sampleRate * sec, c.sampleRate), d = b.getChannelData(0); fn(d); return b; };
    this.white = mk(2, d => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    this.brown = mk(4, d => { let l = 0; for (let i = 0; i < d.length; i++) { l = (l + .02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.5; } });
    // формы волн моторов
    const wave = (n, amp) => { const re = new Float32Array(n), im = new Float32Array(n); for (let k = 1; k < n; k++) im[k] = amp(k); return c.createPeriodicWave(re, im); };
    this.waves.twoStroke = wave(40, k => (k % 2 ? 1 : .7) / Math.pow(k, .75));
    this.waves.diesel = wave(32, k => (k <= 3 ? 1 : .55) / Math.pow(k, .9) * (k % 4 === 0 ? 1.6 : 1));
    this.waves.radial = wave(28, k => 1 / Math.pow(k, 1.05) * (k % 3 === 0 ? 1.8 : 1));
    this.waves.siren = wave(12, k => [0, 1, .45, .25, .12, .08, .05, .03, .02, .015, .01, .008][k] || 0);
    // голоса БПЛА (двухтактный мотор) и FPV (четыре электромотора)
    for (let i = 0; i < 3; i++) this.voices.push(this.voice('eng_high', 'uav', 25));
    for (let i = 0; i < 2; i++) this.voices.push(this.voice('fpv_motor', 'fpv', 8));
    this.icV = this.voice('fpv_motor', 'own', 6); this.icW = this.voice('fpv_wash', 'own', 6); this.rdV = this.voice('eng_high', 'own', 10);
    this.eng = { lo: this.voice('eng_slow', 'eng', 6), hi: this.voice('eng_high', 'eng', 6), gear: 1 };
    this.amb = { a: this.voice('amb_city', 'amb', 0), w: this.voice('amb_wind', 'amb', 0) };
    this.lockInit(); this.loadSamples();
    { const s = this.src(this.white, true), bp = c.createBiquadFilter(), g = c.createGain(); bp.type = 'bandpass'; bp.frequency.value = 3500; bp.Q.value = .4; g.gain.value = 0; s.connect(bp); bp.connect(g); g.connect(this.master); s.start(); this.hiss = g; }
  },
  lockInit() {   // тон головки самонаведения в наушниках: трель при захвате, ровный высокий тон — цель взята
    const c = this.ctx, o = c.createOscillator(), am = c.createGain(), lfo = c.createOscillator(), lg = c.createGain(), lp = c.createBiquadFilter(), g = c.createGain();
    o.type = 'triangle'; o.frequency.value = 700; lfo.frequency.value = 9; lg.gain.value = 0; am.gain.value = .6; lfo.connect(lg); lg.connect(am.gain);
    lp.type = 'lowpass'; lp.frequency.value = 3000; g.gain.value = 0; o.connect(am); am.connect(lp); lp.connect(g); g.connect(this.master); o.start(); lfo.start();
    this.lockV = { o, lg, g, lfo, st: -1 };
  },
  lockTone(stt, k = 0) {
    const v = this.lockV; if (!v) return; const t = this.ctx.currentTime;
    if (stt === 0) { if (v.st !== 0) v.g.gain.setTargetAtTime(0, t, .03); v.st = 0; return; }
    if (stt === .5) { v.o.frequency.setTargetAtTime(420, t, .05); v.lg.gain.setTargetAtTime(.2, t, .05); v.lfo.frequency.setTargetAtTime(3, t, .1); v.g.gain.setTargetAtTime(.012, t, .05); v.st = .5; return; }
    if (stt === 1) { v.o.frequency.setTargetAtTime(640 + k * 380, t, .04); v.lg.gain.setTargetAtTime(.55, t, .03); v.lfo.frequency.setTargetAtTime(8 + k * 6, t, .05); v.g.gain.setTargetAtTime(.05, t, .03); }
    else { v.o.frequency.setTargetAtTime(1320, t, .02); v.lg.gain.setTargetAtTime(0, t, .02); v.g.gain.setTargetAtTime(.065, t, .02); }
    v.st = stt;
  },
  missileVoice() {   // запись полёта ракеты, летит вместе с ней
    const v = this.voice('rocket_fly', 'msl', 14); v.g.gain.value = 0; v.ensure();
    const c = this.ctx; v.g.gain.setTargetAtTime(1.3, c.currentTime + .25, .03);
    return { ...v, bp: { frequency: { setTargetAtTime() {} } }, stop: () => { const t = c.currentTime; v.g.gain.setTargetAtTime(0, t, .05); setTimeout(() => v.kill(), 500); } };
  },
  missileTick(m) {
    const v = m.voice, t = this.ctx.currentTime, me = camera.position, d = m.pos.distanceTo(me);
    const rv = m.vel.dot(me.clone().sub(m.pos).normalize()), dop = clamp(343 / (343 - clamp(rv, -300, 300)), .6, 1.8);
    this.setPos(v.p, m.pos); v.air.frequency.setTargetAtTime(this.airCut(d), t, .05); v.ensure(); if (v.src) v.src.playbackRate.setTargetAtTime(dop, t, .05);
    if (m.age > 2.6) v.g.gain.setTargetAtTime(.15, t, .15);
  },
  chirp() {   // птицы в лесу и во дворах — запись
    const a = Math.random() * Math.PI * 2, me = camera.position, p = this.panner(6);
    this.setPos(p, new V3(me.x + Math.cos(a) * (25 + Math.random() * 50), me.y + 5 + Math.random() * 10, me.z + Math.sin(a) * (25 + Math.random() * 50)));
    this.play(Math.random() < .5 ? 'birds1' : 'birds2', { g: .5, rate: .95 + Math.random() * .1, dest: p });
  },
  buf: {},
  loadSamples() {   // записи настоящих выстрелов и взрывов (CC0), см. sfx/CREDITS.txt
    for (const n of ['ak_near1', 'ak_near2', 'ak_far', 'mg_near', 'mg_near2', 'boom1', 'boom2', 'boom_big', 'rumble', 'amb_forest', 'amb_night', 'amb_wind', 'amb_city', 'birds1', 'birds2', 'shell1', 'shell2', 'step1', 'step2', 'step3', 'glass1', 'glass2', 'eng_slow', 'eng_high', 'gear1', 'gear2', 'metal1', 'metal2', 'metaldrop', 'wooddrop', 'lever1', 'lever2', 'switch', 'servo', 'fpv_motor', 'fpv_wash', 'garage', 'whoosh', 'rpg_fire', 'rocket_fly', 'ags_fire', 'gren_bounce', 'flyby1', 'flyby2', 'flyby3', 'flyby4', 'flyby5', 'flyby6'])
      fetch('sfx/' + n + '.mp3').then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => this.ctx.decodeAudioData(b, ok, no))).then(bf => { this.buf[n] = bf; }).catch(() => {});
  },
  play(name, { g = 1, rate = 1, at = 0, dest = null, lp = 0, hp = 0, verb = 0, echo = 0 } = {}) {
    const c = this.ctx, b = this.buf[name]; if (!c || !b) return false;
    const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; let node = s;
    if (hp) { const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; node.connect(f); node = f; }
    if (lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; node.connect(f); node = f; }
    const gn = c.createGain(); gn.gain.value = g; node.connect(gn); gn.connect(dest || this.master);
    if (verb) { const v = c.createGain(); v.gain.value = verb; gn.connect(v); v.connect(this.verbIn); }
    if (echo) { const v = c.createGain(); v.gain.value = echo; gn.connect(v); v.connect(this.echoIn); }
    s.start(c.currentTime + at); return true;
  },
  makeIR(sec) {
    const c = this.ctx, n = c.sampleRate * sec, b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) { const t = i / c.sampleRate, k = Math.min(1, t / 1.2); lp += (Math.random() * 2 - 1 - lp) * (.5 - k * .42); d[i] = lp * Math.exp(-t * 3.2 / sec) * .6; }
      for (const [t, a] of [[.019, .5], [.037, .35], [.061, .3], [.089, .22], [.13, .16], [.19, .12]]) d[Math.floor((t + ch * .004) * c.sampleRate)] += a;
    }
    return b;
  },
  panner(refD = 12) { const p = this.ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = refD; p.maxDistance = 30000; p.rolloffFactor = 1; p.connect(this.master); return p; },
  setPos(p, v) { if (p.positionX) { p.positionX.value = v.x; p.positionY.value = v.y; p.positionZ.value = v.z; } else p.setPosition(v.x, v.y, v.z); },
  src(buf, loop = false) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = loop; return s; },
  voice(name, type, refD) {   // зацикленная запись: источник → воздух (глушение верхов) → громкость → панорама
    const c = this.ctx, air = c.createBiquadFilter(), g = c.createGain(); air.type = 'lowpass'; air.frequency.value = 12000; g.gain.value = 0; air.connect(g);
    const p = refD ? this.panner(refD) : null; g.connect(p || this.master);
    const v = { type, name, air, g, p, src: null,
      ensure: () => { if (v.src || !this.buf[v.name]) return; const sN = c.createBufferSource(); sN.buffer = this.buf[v.name]; sN.loop = true; sN.connect(air); sN.start(0, Math.random() * this.buf[v.name].duration); v.src = sN; },
      swap: (n) => { if (v.name === n) return; v.name = n; if (v.src) { try { v.src.stop(); } catch {} v.src = null; } v.ensure(); },
      kill: () => { if (v.src) { try { v.src.stop(); } catch {} v.src = null; } } };
    return v;
  },
  applyMute() { if (this.master) this.master.gain.value = this.muted ? 0 : .9; store.set('pvo-mute', this.muted ? '1' : '0'); },
  listener() {
    const L = this.ctx.listener, p = camera.position, f = camera.getWorldDirection(new V3()), u = new V3(0, 1, 0).applyQuaternion(camera.quaternion);
    if (L.positionX) { L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z; L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; L.upX.value = u.x; L.upY.value = u.y; L.upZ.value = u.z; }
    else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  },
  airCut: d => clamp(14000 * 120 / (d + 120), 250, 14000),
  tickVoices() {
    if (!this.ctx) return;
    if (state === 'play' && !drones.some(d => d.type === 'fpv' || d.pos.distanceTo(camera.position) < 600) && Math.random() < .004) this.chirp(); const t = this.ctx.currentTime, me = camera.position; this.listener();
    for (const type of ['uav', 'fpv']) {   // «Герани» — запись мотора на высоких оборотах, FPV — электромоторы
      const vs = this.voices.filter(v => v.type === type), ds = drones.filter(d => d.type === type && !d.dead && (type === 'fpv' || d.state === 'fly')).sort((a, b) => a.pos.distanceToSquared(me) - b.pos.distanceToSquared(me));
      vs.forEach((v, i) => {
        const d = ds[i]; if (!d || state !== 'play') { v.g.gain.setTargetAtTime(0, t, .25); return; } v.ensure();
        const dist = d.pos.distanceTo(me), rv = d.vel.dot(me.clone().sub(d.pos).normalize()), dop = clamp(343 / (343 - rv), .75, 1.35);
        this.setPos(v.p, d.pos); v.air.frequency.setTargetAtTime(this.airCut(dist), t, .2);
        if (v.src) v.src.playbackRate.setTargetAtTime((type === 'uav' ? (d.fast ? 2.1 : 1.7) : .9 + d.vel.length() / 45) * dop, t, .12);
        v.g.gain.setTargetAtTime(type === 'uav' ? 1.2 : .9, t, .3);
      });
    }
    { const v = this.icV, on = state === 'play' && (mode === 'op' || mode === 'swat') && IC.on && IC.dead <= 0;   // свой FPV
      const w = this.icW, mo = clamp(IC.motor || 0, 0, 1);   // свой FPV: вой моторов + шум винтов, тон и громкость — от газа
      if (on) { const cut = this.airCut(IC.pos.distanceTo(me)); for (const x of [v, w]) { x.ensure(); this.setPos(x.p, IC.pos); x.air.frequency.setTargetAtTime(cut, t, .1); }
        if (v.src) v.src.playbackRate.setTargetAtTime(.55 + mo * 1.05, t, .03); if (w.src) w.src.playbackRate.setTargetAtTime(.7 + mo * .7, t, .05);
        v.g.gain.setTargetAtTime(.35 + mo * .65, t, .04); w.g.gain.setTargetAtTime(.25 + mo * .9, t, .05); } else { v.g.gain.setTargetAtTime(0, t, .1); w.g.gain.setTargetAtTime(0, t, .1); }
      const r = this.rdV, onR = state === 'play' && RD.on && RD.dead <= 0;   // «Налётчик» и крыло
      if (onR) { r.ensure(); this.setPos(r.p, RD.pos); if (r.src) r.src.playbackRate.setTargetAtTime(.8 + RD.motor * 1.1, t, .05); r.g.gain.setTargetAtTime(1.1, t, .08); r.air.frequency.setTargetAtTime(this.airCut(RD.pos.distanceTo(me)), t, .1); } else r.g.gain.setTargetAtTime(0, t, .1);
      const hs = on && sub === 'fpv' && IC.link === 'radio' ? .02 + Math.pow(clamp(1 - IC.sig, 0, 1), 1.5) * .35 : 0; this.hiss.gain.setTargetAtTime(Number.isFinite(hs) ? hs : 0, t, .05); }
    // мотор пикапа: две записи (холостые и высокие обороты) смешиваются по оборотам
    const e = this.eng; let gLo = 0, gHi = 0, rate = 1;
    if (state === 'play' && mode === 'mog') {
      const spd = Math.abs(truck.v), thr = Math.abs(joyL.y), gear = clamp(Math.floor(spd / 7.5) + 1, 1, 5), rpm = 820 + clamp((spd - (gear - 1) * 7.5) / 7.5, 0, 1) * 2300 * (gear > 1 ? .8 : 1) + (gear > 1 ? 700 : 0) + thr * 350;
      if (gear !== e.gear) { e.gear = gear; if (sub === 'truck') this.play('switch', { g: .35, rate: .6 }); }
      const k = clamp((rpm - 900) / 2400, 0, 1); rate = .75 + k * .6; gLo = (1 - k) * .9 + .2; gHi = k * .9 + thr * .2;
      this.setPos(e.lo.p, truck.pos.clone().setY(1)); this.setPos(e.hi.p, truck.pos.clone().setY(1));
    }
    for (const [v, g] of [[e.lo, gLo], [e.hi, gHi]]) { if (g > 0) v.ensure(); if (v.src) v.src.playbackRate.setTargetAtTime(rate, t, .08); v.g.gain.setTargetAtTime(g, t, .15); }
    // фон: город или лес (ночью — ночной лес), ветер
    const want = mode === 'swat' ? (night ? 'amb_night' : 'amb_forest') : 'amb_city'; this.amb.a.swap(want); this.amb.a.ensure(); this.amb.w.ensure();
    this.amb.a.g.gain.setTargetAtTime(state === 'play' ? .35 : .15, t, .5); this.amb.w.g.gain.setTargetAtTime(state === 'play' ? .22 : .1, t, .5);
  }
};
const sfx = {   // все звуки — записи (см. sfx/CREDITS.txt); пространство, эхо и глушение воздухом — обработка записей
  at(pos, refD = 20) { const a = audio, d = pos.distanceTo(camera.position), p = a.panner(refD); a.setPos(p, pos); const air = a.ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = a.airCut(d); air.connect(p); return { dest: air, at: Math.min(4, d / 343), d }; },
  pick: (...n) => n[(Math.random() * n.length) | 0],
  gun(kind) {
    const a = audio; if (!a.ctx) return; const r = .95 + Math.random() * .1;
    if (kind === 'mg') a.play(sfx.pick('mg_near', 'mg_near2'), { g: 1.3, rate: .78 * r, verb: .35, echo: .4 });
    else if (kind === 'svd') a.play(sfx.pick('mg_near', 'mg_near2'), { g: 1.35, rate: 1.0 * r, verb: .4, echo: .5 });
    else if (kind === 'ak') a.play(sfx.pick('ak_near1', 'ak_near2'), { g: 1.1, rate: r, verb: .3, echo: .35 });
    else a.play(sfx.pick('ak_near1', 'ak_near2'), { g: .7, rate: 1.25 * r, lp: view === 'fp' ? 2200 : 8000 });
    if (kind !== 'air' && Math.random() < .5) a.play(sfx.pick('shell1', 'shell2'), { g: .35, rate: .9 + Math.random() * .3, at: .35 + Math.random() * .3 });   // гильза
  },
  distGun(pos, heavy) { const a = audio; if (!a.ctx) return; const q = sfx.at(pos); a.play(q.d < 60 ? sfx.pick('ak_near1', 'ak_near2') : heavy ? 'mg_near' : 'ak_far', { g: heavy ? 1.1 : .9, rate: (heavy ? .8 : 1) * (.95 + Math.random() * .1), at: q.at, dest: q.dest, echo: .35 }); },
  boom(pos, big = 1) {
    const a = audio; if (!a.ctx) return; const q = sfx.at(pos, 40), k = clamp(big, .3, 2.5);
    const send = a.ctx.createGain(); send.gain.value = clamp(.5 + q.d / 1500, .5, 1.4); q.dest.connect(send); send.connect(a.verbIn);
    const ech = a.ctx.createGain(); ech.gain.value = .8; q.dest.connect(ech); ech.connect(a.echoIn);
    a.play(k > 1.3 ? 'boom_big' : sfx.pick('boom1', 'boom2'), { g: 1.5 * Math.min(k, 1.6), rate: .82 + Math.random() * .1 - (k > 1.6 ? .08 : 0), at: q.at, dest: q.dest });
    a.play('rumble', { g: .9 * k, rate: .7 + Math.random() * .1, at: q.at + .12, dest: q.dest });
    if (q.d < 400) for (let i = 0; i < 3 + k * 2; i++) a.play(sfx.pick('wooddrop', 'metaldrop', 'metal1', 'gren_bounce'), { g: .25 * k, rate: .7 + Math.random() * .5, at: q.at + .4 + Math.random() * 2, dest: q.dest });   // осыпь обломков
  },
  bounce(pos) { const q = sfx.at(pos, 8); audio.play('gren_bounce', { g: .8, rate: .9 + Math.random() * .2, at: q.at, dest: q.dest }); },
  tick() { audio.play(sfx.pick('metal1', 'metal2'), { g: .25, rate: 1.4 + Math.random() * .3 }); },
  click() { audio.play('switch', { g: .45, rate: 1 + Math.random() * .2 }); },
  launch() { const a = audio; a.play('rpg_fire', { g: 1.4, rate: .9 + Math.random() * .1, verb: .6, echo: .5 }); },
  reloadTube() { const a = audio; a.play('gear1', { g: .6 }); a.play('lever1', { g: .7, at: 1.2 }); a.play('switch', { g: .5, at: 1.9 }); },
  reload() { const a = audio; a.play('lever1', { g: .7, rate: 1.1 }); a.play('metaldrop', { g: .35, rate: 1.4, at: .5 }); a.play('lever2', { g: .7, rate: 1.2, at: 1.15 }); a.play('lever1', { g: .8, rate: 1.35, at: 1.95 }); },
  step() { audio.play(sfx.pick('step1', 'step2', 'step3'), { g: .5, rate: .95 + Math.random() * .1 }); },
  jump() { audio.play(sfx.pick('gear1', 'gear2'), { g: .7 }); },
  thud() { const a = audio; a.play('metaldrop', { g: 1, rate: .6 }); a.play('wooddrop', { g: .7, rate: .8 }); },
  glass(pos) { const a = audio; if (!a.ctx) return; const q = sfx.at(pos, 10); a.play(sfx.pick('glass1', 'glass2'), { g: .9, rate: .9 + Math.random() * .2, at: q.at, dest: q.dest }); },
  collapse(pos) { const a = audio; if (!a.ctx) return; const q = sfx.at(pos, 40); a.play('rumble', { g: 1.4, rate: .55, at: q.at, dest: q.dest, verb: .8 }); for (let i = 0; i < 7; i++) a.play(sfx.pick('wooddrop', 'metaldrop'), { g: .6, rate: .5 + Math.random() * .4, at: q.at + Math.random() * 2.5, dest: q.dest }); },
  flashbang(pos) { const a = audio; if (!a.ctx) return; const q = sfx.at(pos, 25); a.play('boom2', { g: 1.3, rate: 1.35, hp: 400, at: q.at, dest: q.dest, verb: .7, echo: .6 }); },
  mortar() { const a = audio; a.play('boom1', { g: 1.2, rate: 1.35, lp: 900, verb: .5, echo: .6 }); a.play('rpg_fire', { g: .7, rate: .6, lp: 2500 }); a.play('metal2', { g: .3, rate: .7, at: .05 }); },
  whistle(pos) { const a = audio; if (!a.ctx) return; const q = sfx.at(pos, 40); a.play(sfx.pick('flyby1', 'flyby3', 'flyby5'), { g: 1.1, rate: .42, at: q.at, dest: q.dest }); },
  ags(pos) { audio.play('ags_fire', { g: 1.1, rate: .95 + Math.random() * .1, echo: .3 }); },
  shrapnel(pos, k = 1) {   // осколки: записи пролёта, вокруг слушателя, и щелчки попаданий
    const a = audio; if (!a.ctx) return; const d = pos.distanceTo(camera.position); if (d > 260) return; const at = d / 343, near = clamp(1 - d / 60, .2, 1);
    for (let i = 0; i < 7 * k; i++) { const p = a.panner(4), ang = Math.random() * Math.PI * 2, me = camera.position; a.setPos(p, new V3(me.x + Math.cos(ang) * (2 + Math.random() * 6), me.y + R2() * 3, me.z + Math.sin(ang) * (2 + Math.random() * 6)));
      a.play('flyby' + (1 + ((Math.random() * 6) | 0)), { g: .7 * near, rate: 1.3 + Math.random() * .6, at: at + .02 + Math.random() * .4, dest: p }); }
    for (let i = 0; i < 5 * k; i++) a.play(sfx.pick('metal1', 'metal2', 'gren_bounce'), { g: .2 * near, rate: 1.5 + Math.random() * .6, at: at + .15 + Math.random() * .7 });
  }
};

// ---------- оптический прицел: окуляр, сетка, кольца упреждения, дальномерная шкала ----------
function drawScope(cx, cy, w) {
  const R = Math.min(SW, SH) * .47, px = a => Math.tan(a) / Math.tan(camera.fov * _D2R / 2) * SH / 2;
  o2.save();
  o2.fillStyle = '#000'; o2.beginPath(); o2.rect(0, 0, SW, SH); o2.arc(cx, cy, R, 0, Math.PI * 2, true); o2.fill('evenodd');
  const g = o2.createRadialGradient(cx, cy, R * .78, cx, cy, R); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.9)');
  o2.fillStyle = g; o2.beginPath(); o2.arc(cx, cy, R, 0, 7); o2.fill();
  o2.beginPath(); o2.arc(cx, cy, R, 0, 7); o2.clip();
  const ink = night ? '#d8ff6a' : '#0a0a0a'; o2.strokeStyle = ink; o2.fillStyle = ink;
  // толстые штрихи от края и тонкое перекрестие с разрывом
  o2.lineWidth = 4; o2.beginPath(); for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1]]) { o2.moveTo(cx + dx * R, cy + dy * R); o2.lineTo(cx + dx * R * .35, cy + dy * R * .35); } o2.stroke();
  o2.lineWidth = 1.2; o2.beginPath(); o2.moveTo(cx - R * .35, cy); o2.lineTo(cx - 6, cy); o2.moveTo(cx + 6, cy); o2.lineTo(cx + R * .35, cy); o2.moveTo(cx, cy + 6); o2.lineTo(cx, cy + R * .35); o2.moveTo(cx, cy - 6); o2.lineTo(cx, cy - R * .25); o2.stroke();
  // тысячные по горизонтали (через 2 тыс.)
  for (let k = -10; k <= 10; k += 2) { if (!k) continue; const x = cx + px(k * .001); o2.beginPath(); o2.moveTo(x, cy - (k % 10 ? 3 : 6)); o2.lineTo(x, cy + (k % 10 ? 3 : 6)); o2.stroke(); }
  // кольца упреждения для целей 100 и 200 км/ч
  o2.font = '600 10px "JetBrains Mono", monospace'; o2.textAlign = 'left';
  for (const [v, lab] of [[27.8, '100'], [55.6, '200 км/ч']]) { const r = px(v / w.speed); if (r > R * .95) continue; o2.setLineDash([5, 4]); o2.beginPath(); o2.arc(cx, cy, r, 0, 7); o2.stroke(); o2.setLineDash([]); o2.fillText(lab, cx + r * .71 + 3, cy - r * .71 - 3); }
  // дальномерная шкала: понижение пули на 500/1000/1500 м
  for (const d of [500, 1000, 1500]) { const y = cy + px(9.81 * d / (2 * w.speed * w.speed)); o2.beginPath(); o2.moveTo(cx - 8, y); o2.lineTo(cx + 8, y); o2.stroke(); o2.fillText(String(d / 100), cx + 11, y + 3); }
  o2.fillStyle = '#ff5a4a'; o2.beginPath(); o2.arc(cx, cy, 1.8, 0, 7); o2.fill();
  o2.restore();
  o2.fillStyle = '#a7b0bf'; o2.font = '700 12px "JetBrains Mono", monospace'; o2.textAlign = 'center'; o2.fillText('×' + W.mag, cx, cy + R - 12);
}

// ---------- HUD и разметка целей ----------
const screens = ['menu', 'pause', 'over', 'up', 'shop'];
function show(name) { for (const s of screens) $('#' + s).hidden = s !== name; const play = name === null; $('#hud').hidden = !play; $('#ctl').hidden = !play; }
let bannerT = 0, warnT = 0;
function banner(t, s) { const b = $('#banner'); b.replaceChildren(t, Object.assign(document.createElement('small'), { textContent: s || '' })); b.hidden = false; bannerT = 3.2; }
function flashWarn(t, amber = false) { const w = $('#warn'); w.textContent = t; w.classList.toggle('amber', amber); w.hidden = false; warnT = 2; }
function hud() {
  if (mode === 'swat') { const mt = SWT.mtype; $('#l1').textContent = 'Операция'; $('#l2').textContent = mt === 'docs' ? 'документы' : mt === 'hostage' ? 'заложники' : mt === 'cache' ? 'склад' : 'целей'; $('#l3').textContent = 'дронов'; $('#hWave').textContent = SWT.mission; $('#hLeft').textContent = mt === 'docs' ? `${SWT.got}/${SWT.docs.length}` : mt === 'hostage' ? SWT.hostages.filter(H => H.alive).length + ' · целей ' + swAlive() : mt === 'cache' ? (SWT.cache?.dead ? 'уничтожен' : 'цел') : swAlive(); $('#hLeak').textContent = OP.stock + (IC.on ? '+1' : '');
    $('#hScore').textContent = score.toLocaleString('ru-RU'); $('#hHp').style.width = Math.max(0, hp) + '%'; return; }
  $('#l1').textContent = 'Волна'; $('#l2').textContent = 'БПЛА'; $('#l3').textContent = 'прорвалось';
  $('#hWave').textContent = wave; $('#hLeft').textContent = drones.filter(d => d.type === 'uav' && d.state === 'fly').length + queue.filter(q => q.k !== 'fpv').length;
  $('#hLeak').textContent = `${leaks}/${LEAK_MAX}`; $('#hScore').textContent = score.toLocaleString('ru-RU');
  $('#hHp').style.width = Math.max(0, hp) + '%'; $('#hHp').style.background = hp > 50 ? 'var(--ok)' : hp > 25 ? 'var(--amber)' : 'var(--red)';
  if (leaks >= LEAK_MAX) gameOver('Слишком много БПЛА прорвалось к городу');
}
const _pv = new V3();
function proj(p) { _pv.copy(p).project(camera); return { x: (_pv.x + 1) / 2 * SW, y: (1 - _pv.y) / 2 * SH, front: _pv.z < 1 && _pv.z > -1 }; }
function drawOverlay() {
  o2.clearRect(0, 0, SW, SH); if (state !== 'play' && state !== 'over') return;
  const mslAim = mode === 'mog' && W.weapon === 'msl';
  // прицел
  o2.strokeStyle = '#ffffffdd'; o2.lineWidth = 2;
  let cx = SW / 2, cy = SH / 2;
  if (mode === 'plane') { const p = proj(st.pos.clone().add(new V3(0, 0, -600).applyQuaternion(st.q))); cx = p.x; cy = p.y; o2.beginPath(); o2.arc(cx, cy, 16, 0, 7); o2.stroke(); o2.beginPath(); o2.arc(cx, cy, 2, 0, 7); o2.fillStyle = '#fff'; o2.fill(); }
  else if (mslAim) { /* визир — сама рамка на трубе */ }
  else if (sub === 'truck' && view === 'fp' && !W.zoom) { /* кольцевой прицел ДШК — на самом пулемёте */ }
  else if (sub === 'fpv') drawOSD();
  else if (sub === 'raid') drawRaidOSD();
  else if (W.zoom && view === 'fp') drawScope(cx, cy, sub === 'truck' ? WEAP.mg : W.pgun === 'svd' ? WEAP.svd : W.pgun === 'ags' ? { speed: 185 } : WEAP.ak);
  else { for (const [a, b] of [[[-16, 0], [-6, 0]], [[6, 0], [16, 0]], [[0, 6], [0, 16]]]) { o2.beginPath(); o2.moveTo(cx + a[0], cy + a[1]); o2.lineTo(cx + b[0], cy + b[1]); o2.stroke(); } o2.fillStyle = '#ff5a4a'; o2.fillRect(cx - 1.5, cy - 1.5, 3, 3); }
  // радар
  const R = Math.min(54, SH * .14), rx = SW - 12 - R, ry = 10 + R;
  o2.fillStyle = '#0d1219cc'; o2.strokeStyle = '#ffffff33'; o2.lineWidth = 1; o2.beginPath(); o2.arc(rx, ry, R, 0, 7); o2.fill(); o2.stroke();
  o2.beginPath(); o2.arc(rx, ry, R / 2, 0, 7); o2.stroke(); o2.beginPath(); o2.moveTo(rx, ry - R); o2.lineTo(rx, ry - R + 8); o2.stroke();
  const camF = camera.getWorldDirection(new V3()), hd = Math.atan2(camF.x, -camF.z), base = sub === 'fpv' ? IC.pos : sub === 'raid' ? RD.pos : truckOrPlayer(), rr = mode === 'plane' ? 8000 : 4000;
  const dot = (p, col, sz) => { const dx = p.x - base.x, dz = p.z - base.z, a = Math.atan2(dx, -dz) - hd, d = Math.min(1, Math.hypot(dx, dz) / rr) * R; o2.fillStyle = col; o2.fillRect(rx + Math.sin(a) * d - sz / 2, ry - Math.cos(a) * d - sz / 2, sz, sz); };
  dot(new V3(0, 0, 0), '#5df08a', 5);
  for (const d of drones) if (!d.dead) dot(d.pos, d.type === 'fpv' ? '#ff5a4a' : '#ffb547', d.type === 'fpv' ? 4 : 5);
  if (mode === 'mog' && sub === 'foot') dot(truck.pos, '#7cc8ff', 5);
  if (mode === 'swat') { for (const d of SWT.docs) if (!d.got) dot(d.g.position, '#ffd27a', 5); if (SWT.cache && !SWT.cache.dead) dot(SWT.cache.g.position, '#ff7a3a', 6); for (const H of SWT.hostages) if (H.alive) dot(H.g.position, '#7cffb0', 4); }
  if (mode === 'op') {
    o2.save(); o2.beginPath(); o2.arc(rx, ry, R, 0, 7); o2.clip(); o2.strokeStyle = '#b07cff88'; o2.fillStyle = '#b07cff22';
    for (const j of OP.jam) { const dx = j.x - base.x, dz = j.z - base.z, a = Math.atan2(dx, -dz) - hd, d = Math.hypot(dx, dz) / rr * R; o2.beginPath(); o2.arc(rx + Math.sin(a) * d, ry - Math.cos(a) * d, j.r / rr * R, 0, 7); o2.fill(); o2.stroke(); }
    o2.restore(); if (sub === 'fpv') dot(player.pos, '#7cc8ff', 5);
  }
  o2.fillStyle = '#fff'; o2.beginPath(); o2.moveTo(rx, ry - 5); o2.lineTo(rx - 4, ry + 4); o2.lineTo(rx + 4, ry + 4); o2.fill();
  o2.fillStyle = '#a7b0bf'; o2.font = '600 10px Manrope'; o2.fillText((rr / 1000) + ' км', rx, ry + R + 12);
}
let hudT = 0;
function hudTick(dt) {
  bannerT -= dt; if (bannerT <= 0) $('#banner').hidden = true;
  warnT -= dt; if (warnT <= 0) $('#warn').hidden = true;
  hurt = Math.max(0, hurt - dt * 1.5); $('#vig').style.boxShadow = `inset 0 0 120px 40px rgba(255,0,0,${hurt * .55})`;
  hudT += dt; if (hudT < .15) return; hudT = 0; hud();
  if (mode === 'plane') { $('#wInfo').textContent = `${Math.round(st.vel.length() * 3.6)} км/ч · ${Math.round(st.pos.y)} м`; $('#wBar').style.width = '0%'; }
  else if (W.weapon === 'msl') { $('#wInfo').textContent = W.iglaT > 0 ? 'смена трубы…' : MSL.target ? (MSL.lockT >= LOCK_TIME ? 'ЗАХВАТ — пуск!' : 'захват ' + Math.round(MSL.lockT / LOCK_TIME * 100) + '%') : 'поиск цели'; $('#wBar').style.width = (W.iglaT > 0 ? (1 - W.iglaT / 3.2) : clamp(MSL.lockT / LOCK_TIME, 0, 1)) * 100 + '%'; $('#wBar').style.background = MSL.lockT >= LOCK_TIME ? 'var(--red)' : 'var(--amber)'; }
  else if (sub === 'fpv') { $('#wInfo').textContent = `запас ${OP.stock} · заряд ${Math.round(IC.bat * 100)}% · ${IC.link === 'fiber' ? 'кабель ' + (IC.cableLen / 1000).toFixed(1) + ' км' : 'сигнал ' + Math.round(IC.sig * 100) + '%'}`; $('#wBar').style.width = IC.bat * 100 + '%'; $('#wBar').style.background = IC.bat > .25 ? 'var(--amber)' : 'var(--red)'; }
  else if (sub === 'truck') { $('#wInfo').textContent = `лента · ${Math.round(Math.abs(truck.v) * 3.6)} км/ч${W.mag ? ' · ×' + W.mag : ''}`; $('#wBar').style.width = '0%'; }
  else if (W.pgun === 'rpg') { $('#wName').textContent = 'РПГ-18 «Муха»'; $('#wInfo').textContent = `выстрелов: ${INV.rpg}`; $('#wBar').style.width = '0%'; }
  else if (W.pgun === 'mor') { $('#wName').textContent = '2Б9 «Василёк» 82 мм'; $('#wInfo').textContent = W.morT > 0 ? 'заряжание кассеты…' : `${W.morBox} / 4 · кассет ${INV.mor} · дальность ${Math.round(morRange())} м`; $('#wBar').style.width = (W.morBox / 4 * 100) + '%'; }
  else if (W.pgun === 'ags') { $('#wName').textContent = 'АГС-17 «Пламя»'; $('#wInfo').textContent = W.agsT > 0 ? 'смена короба…' : `${W.agsBox} / 29 · запас ${W.agsAmmo}`; $('#wBar').style.width = (W.agsBox / 29 * 100) + '%'; }
  else { if (W.pgun === 'svd') $('#wName').textContent = WEAP.svd.name; $('#wInfo').textContent = W.reloadT > 0 ? 'перезарядка…' : `${W.ammo} / ${magOf()}`; $('#wBar').style.width = (W.ammo / magOf() * 100) + '%'; $('#wBar').style.background = 'var(--amber)'; }
  subButtons();
  const fpvNear = drones.some(d => d.type === 'fpv' && !d.dead && d.hunt === 'attack' && d.pos.distanceTo(truckOrPlayer()) < 250);
  if (fpvNear && warnT <= 0) { $('#warn').textContent = 'FPV рядом!'; $('#warn').classList.remove('amber'); $('#warn').hidden = false; }
  else if (!fpvNear && warnT <= 0) $('#warn').hidden = true;
  if (mode === 'plane' && st.stall && !st.onGround && warnT <= 0) { $('#warn').textContent = 'СВАЛИВАНИЕ'; $('#warn').hidden = false; }
}

// ---------- экраны ----------
const MODES = [
  { id: 'mog', name: 'МОГ на пикапе', text: 'Мобильная огневая группа на окраине Москвы. Крупнокалиберный пулемёт в кузове, АК-74 — если спрыгнуть. Перехватывайте БПЛА на подлёте и отбивайтесь от FPV-дронов.' },
  { id: 'op', name: 'Оператор FPV-перехватчика', text: 'Пост на крыше 16-этажки: АК-74 и FPV-перехватчики с настоящей физикой полёта. Радио — быстрее, но помехи и РЭБ; оптоволокно — без помех, но кабель 8 км. Таранте «Герани» на подлёте к городу.' },
  { id: 'swat', name: 'Спецоперация: ударные БПЛА полиции', text: 'Вооружённые террористы засели в домах посёлка и стреляют из окон. Оператор полиции наводит ударные FPV: проломы стен, выбитые окна, обрушение домов, горящие машины. Обезвредьте всех.' },
  { id: 'raid', name: '«Налётчик» против «Гераней»', text: 'Ударный БПЛА-перехватчик самолётного типа: старт с катапульты за городом, физика крыла со сваливанием, таран и подрыв боевой части рядом с «Геранью». Запас 6 «Налётчиков», +2 за волну.' },
  { id: 'para', href: 'para.html', name: 'Десант: побег из тюрьмы', text: 'Новый режим с реалистичными людьми и анимациями. Прыжок с транспортного самолёта, парашют, тихий подкоп лопатами под камеру друга или шумный штурм с С4 и РПГ-7, стройка, рюкзак, вертолёт для отхода. Управление как в мобильных шутерах.' },
  { hidden: true, id: 'plane', name: 'Перехватчик', text: 'Лёгкий самолёт с курсовыми пулемётами. Взлёт с аэродрома, БПЛА заходят на Москву со всех сторон — догоняйте и сбивайте.' }
];
function renderMenu() {
  $('#modes').replaceChildren(...MODES.filter(m => !m.hidden).map(m => { const b = document.createElement('button'); b.className = 'card';
    b.append(Object.assign(document.createElement('b'), { textContent: m.name }), Object.assign(document.createElement('span'), { textContent: m.text }), Object.assign(document.createElement('span'), { className: 'best', textContent: best[m.id] ? 'Рекорд: ' + best[m.id].toLocaleString('ru-RU') : 'Рекорда пока нет' }));
    b.addEventListener('click', () => m.href ? (location.href = m.href) : startGame(m.id)); return b; }));
}
function pause() { if (state !== 'play') return; state = 'pause'; W.firing = false; show('pause'); $('#pShop').hidden = mode !== 'swat'; $('#pQual').textContent = `Тени ${renderer.shadowMap.enabled ? sun.shadow.mapSize.x + ' px' : 'выключены'}, разрешение ×${pixelRatio}${QUALS[qi].post ? ', свечение и цветокоррекция' : ''}.`; }
function resume() { state = 'play'; show(null); last = performance.now(); wakeAudio(); }
$('#pResume').addEventListener('click', resume);
for (const b of document.querySelectorAll('.tbtn')) b.addEventListener('click', toggleNight);
for (const b of document.querySelectorAll('.qbtn')) b.addEventListener('click', () => { cycleQuality(); if (state === 'pause') pause.refresh?.(); $('#pQual').textContent = `Тени ${renderer.shadowMap.enabled ? sun.shadow.mapSize.x + ' px' : 'выключены'}, разрешение ×${pixelRatio}${QUALS[qi].post ? ', свечение и цветокоррекция' : ''}.`; });
$('#pRestart').addEventListener('click', () => startGame(mode));
$('#pMenu').addEventListener('click', toMenu); $('#oMenu').addEventListener('click', toMenu); $('#oAgain').addEventListener('click', () => startGame(mode));
function toMenu() { state = 'menu'; renderMenu(); show('menu'); }
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
function tryLandscape() { try { const el = document.documentElement; if (!document.fullscreenElement && el.requestFullscreen && matchMedia('(pointer:coarse)').matches) el.requestFullscreen().then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {}); else screen.orientation?.lock?.('landscape').catch(() => {}); } catch {} }
function checkRotate() { $('#rotate').hidden = !(innerHeight > innerWidth && matchMedia('(pointer:coarse)').matches && state !== 'load'); }

// ---------- цикл ----------
let last = performance.now(), acc = 0, frame = 0, qualityT = 0, qualityN = 0;
function resize() {
  SW = innerWidth; SH = innerHeight; renderer.setPixelRatio(pixelRatio); renderer.setSize(SW, SH, false);
  if (composer) { composer.setPixelRatio(pixelRatio); composer.setSize(SW, SH); }
  camera.aspect = SW / SH; camera.updateProjectionMatrix();
  const dpr = Math.min(2, devicePixelRatio || 1); ov.width = SW * dpr; ov.height = SH * dpr; o2.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (mode === 'plane') setThrottleUI(st.thr); checkRotate();
}
addEventListener('resize', resize);
function loop(t) {
  const dt = Math.min(.05, (t - last) / 1000); last = t;
  if (state === 'play' || state === 'over') {
    const { kx, ky, ay, ax } = keyAxes(dt);
    if (state === 'play') {
      if (mode === 'plane') {
        input.pitch = clamp(joyR.y + ay, -1, 1); input.roll = clamp(joyR.x + ax, -1, 1);
        if (keys.has('Shift')) setThrottleUI(st.thr + dt * .5); if (keys.has('Control')) setThrottleUI(st.thr - dt * .5);
        acc += dt; let n = 0; while (acc >= 1 / 120 && n < 10) { physics(1 / 120); acc -= 1 / 120; n++; }
        parts.prop.rotation.z += (st.thr * 55 + 6) * dt; parts.gear.forEach((leg, i) => { leg.rotation.x = (1 - st.gearPos) * (i ? -1.45 : 1.45); leg.visible = st.gearPos > .02; });
        parts.yoke.position.z = -1.95 + input.pitch * .07; parts.wheel.rotation.z = -input.roll * .9; parts.thrLever.rotation.x = -.6 + st.thr * 1.1;
        if (view === 'fp' && frame++ % 2 === 0) drawInstruments();
      } else if (sub === 'fpv') icTick(dt, kx, ky, ax, ay);
      else if (sub === 'raid') rdTick(dt, ax, ay);
      else if (sub === 'truck') truckPhysics(dt, clamp(-(joyL.y + ky), -1, 1), clamp(joyL.x + kx, -1, 1));
      else footTick(dt, kx, ky);
      weaponTick(dt); lockTick(dt); allyTick(dt); waveTick(dt);
    }
    updDrones(dt); updBullets(dt); updMissiles(dt); updCable(dt); hudTick(dt);
    qualityT += dt; qualityN++;
    if (qualityT > 5) { qualityT = 0; qualityN = 0; }   // уровень графики меняется только вручную
  }
  updCars(dt); updFx(dt); updColumns(dt);
  flashT -= dt; flashLight.intensity = flashT > 0 ? flashLight.intensity * .85 : 0;
  updCamera(dt); if (night) stars.position.copy(camera.position); updateTreeShadows(camera.position); sunGlow.position.copy(camera.position).addScaledVector(sunDir, 20000);
  const rl = getRunwayLights(); if (rl) rl.visible = Math.hypot(camera.position.x - AIR.x, camera.position.z - AIR.z) < 15000;
  audio.tickVoices();
  if (muzzleFlash.visible) { muzzleLight.position.copy(muzzleFlash.position); muzzleLight.intensity = 60 + Math.random() * 60; } else muzzleLight.intensity = 0;
  updSpecks(); renderThermal(); if (flightThermal()) renderFlightThermal(); else renderFrame(); drawOverlay();
  requestAnimationFrame(loop);
}

// ---------- запуск ----------
(async () => {
  applyQuality(true); setLoad(.05); await tick();
  buildPlane(); buildTruck(); buildAK(); buildDroneModels();
  const k0 = scene.children.length; await buildWorld(); cityObjs = scene.children.slice(k0).filter(o => !(o.geometry && o.geometry.parameters && o.geometry.parameters.width === 100000)); buildCars(); buildNightLights(); buildThermal(); applyTime(); setLoad(.95); await tick();
  // фон меню: пикап у МКАД, вид на город
  mode = 'mog'; sub = 'truck'; truck.pos.set(-8200, 0, 6900); truck.yaw = Math.atan2(8200, 6900); look.yaw = truck.yaw; look.pitch = .12; plane.visible = false; view = 'tp';
  truckPhysics(0, 0, 0); updCamera(.016); view = 'fp';
  initAudioUI(); $('#load').hidden = true; state = 'menu'; renderMenu(); show('menu'); checkRotate();
  requestAnimationFrame(loop);
  if (location.search.includes('debug')) window.__g = { morMark, morG, st, truck, player, look, drones, W, joyL, joyR, input, step: (sec, h = 1 / 60) => { for (let t = 0; t < sec; t += h) { if (sub === 'fpv') icTick(h, 0, 0, 0, 0); else if (sub === 'raid') rdTick(h, 0, 0); else if (sub === 'foot') footTick(h, 0, 0); allyTick(h); if (mode === 'swat') swatTick(h); updFx(h); weaponTick(h); updDrones(h); updBullets(h); updCable(h); } }, get shots() { return W.shots; }, FX, shootTest: (o, d) => shoot(o, d, null, WEAP.ak), bulletsN: () => bullets.length, stepWalk: (sec) => { for (let t = 0; t < sec; t += 1 / 60) footTick(1 / 60, 0, -1); }, audio, boom: (x, y, z, k) => explosion(new V3(x, y, z), k), INV, fireProj, throwGrenade, cycleGun, openShop, projs, get hp() { return hp; }, SWT, swatBlast, houseHit, startGame, spawnUav, spawnFpv, IC, OP, RD, RS, launchRaid, rdDetonate, allies, get allyKills() { return allyKills; }, cars, launchIC, icDetonate, cycleScope, get mag() { return W.mag; }, missiles, MSL, get UP() { return UP; }, launchMissile, toggleIgla, toggleNight, get night() { return night; }, thermal, igla, openUpgrade, get qi() { return qi; }, setQ: v => { qi = v; applyQuality(true); }, get composer() { return composer; }, scene, camera, renderer, sun, pickUpgrade, get upPool() { return upPool; }, get state() { return state; }, get sub() { return sub; }, toggleExit, get hp() { return hp; }, get score() { return score; }, setView: v => { view = v; } };
  if ('serviceWorker' in navigator && window.isSecureContext && !window.Capacitor && location.protocol === 'https:') {   // новая версия: проверяем обновление при каждом открытии и перезагружаемся, когда она взяла управление
    const had = !!navigator.serviceWorker.controller; let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  }
})();
