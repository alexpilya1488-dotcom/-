import { THREE, V3, clamp, D2R, store, tick, setLoad, rnd, renderer, scene, camera, canvasTex, sunDir, sky, sun, riverDist, RIVER_W, ROADS, AIR, RWY_DIR, RWY_LEN, RWY_YAW, rw, hitBuilding, buildWorld, getRunwayLights, updateTreeShadows, sunGlow, hemi, nightU, D2R as _D2R } from './world.js';
import { plane, parts, buildPlane, drawInstruments, physics, AC, st, input, setCrashHandler } from './plane.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { buildPickup, buildAK as buildAKModel, buildIgla, iglaLamp, buildMissile, buildGeran, buildGeranJet, buildFpv } from './models.js';

const $ = s => document.querySelector(s);
const ov = $('#ov'), o2 = ov.getContext('2d');
let SW = innerWidth, SH = innerHeight, pixelRatio = Math.min(devicePixelRatio || 1, 1.5);
const Y = new V3(0, 1, 0);
const fwdOf = yaw => new V3(-Math.sin(yaw), 0, -Math.cos(yaw));

// ---------- общие текстуры и эффекты ----------
const puffTex = canvasTex(64, 64, (x, w) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(.4, '#ffffffaa'); g.addColorStop(1, '#ffffff00'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
const fireTex = canvasTex(64, 64, (x, w) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fffbe0'); g.addColorStop(.25, '#ffcf60'); g.addColorStop(.55, '#ff6a20cc'); g.addColorStop(1, '#40100000'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
const FX = [];
const fireMat = { color: new THREE.Color(1, 1, 1) };   // общий множитель яркости огня
function fx(kind, pos, size, life, vel = null, color = null) {
  const add = kind === 'fire' || kind === 'spark' || kind === 'flash';
  const m = new THREE.SpriteMaterial({ map: add ? fireTex : puffTex, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, color: color ?? (kind === 'smoke' ? 0x4a4a4a : kind === 'dust' ? 0x9a8a70 : 0xffffff), opacity: kind === 'smoke' ? .75 : 1 });
  if (add) m.color.multiplyScalar(fireMat.color.r);
  const s = new THREE.Sprite(m); s.position.copy(pos); s.scale.setScalar(size); scene.add(s);
  FX.push({ s, kind, life, max: life, size, vel: vel || new V3(0, kind === 'smoke' ? 3 : 0, 0), grow: kind === 'smoke' ? 2.2 : kind === 'fire' ? 1.8 : 1 });
}
function updFx(dt) {
  for (let i = FX.length - 1; i >= 0; i--) {
    const f = FX[i]; f.life -= dt;
    if (f.life <= 0) { scene.remove(f.s); f.s.material.dispose(); FX.splice(i, 1); continue; }
    const k = 1 - f.life / f.max; f.s.position.addScaledVector(f.vel, dt);
    if (f.kind === 'spark') f.vel.y -= 9.8 * dt;
    f.s.scale.setScalar(f.size * (1 + k * f.grow));
    f.s.material.opacity = f.kind === 'smoke' ? .7 * (1 - k) : f.kind === 'dust' ? .6 * (1 - k) : (1 - k * k);
  }
}
const flashLight = new THREE.PointLight(0xffa050, 0, 120, 1.6); scene.add(flashLight); let flashT = 0;
const muzzleLight = new THREE.PointLight(0xffb060, 0, 14, 2); scene.add(muzzleLight);
function explosion(pos, big = 1) {
  fx('flash', pos, 6 * big, .18);
  for (let i = 0; i < 5 + big * 4; i++) fx('fire', pos.clone().add(new V3((Math.random() - .5) * 3 * big, (Math.random() - .3) * 3 * big, (Math.random() - .5) * 3 * big)), (3 + Math.random() * 3) * big, .5 + Math.random() * .5, new V3((Math.random() - .5) * 8, Math.random() * 6, (Math.random() - .5) * 8));
  for (let i = 0; i < 6 + big * 4; i++) fx('smoke', pos.clone().add(new V3((Math.random() - .5) * 4 * big, Math.random() * 2, (Math.random() - .5) * 4 * big)), (3 + Math.random() * 3) * big, 3 + Math.random() * 3 * big, new V3((Math.random() - .5) * 2, 2 + Math.random() * 3, (Math.random() - .5) * 2));
  for (let i = 0; i < 10; i++) fx('spark', pos.clone(), .6, .8 + Math.random() * .6, new V3((Math.random() - .5) * 40, Math.random() * 30, (Math.random() - .5) * 40));
  flashLight.position.copy(pos); flashLight.intensity = 400 * big; flashT = .25;
  sfx.boom(pos, big);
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
let carMesh = null; const cars = [];
function buildCars() {
  const paint = (g, v) => { const n = g.attributes.position.count, a = new Float32Array(n * 3).fill(v); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const body = paint(new THREE.BoxGeometry(1.8, .7, 4.4).translate(0, .6, 0).toNonIndexed(), 1);
  const cab = paint(new THREE.BoxGeometry(1.62, .55, 2.1).translate(0, 1.22, .15).toNonIndexed(), .12);
  const wheels = paint(new THREE.BoxGeometry(1.9, .5, .7).translate(0, .3, -1.35).toNonIndexed(), .05);
  const wheels2 = paint(new THREE.BoxGeometry(1.9, .5, .7).translate(0, .3, 1.35).toNonIndexed(), .05);
  const lamps = paint(new THREE.BoxGeometry(1.5, .14, .05).translate(0, .78, 2.21).toNonIndexed(), 2.5);
  const geo = mergeGeometries([body, cab, wheels, wheels2, lamps]);
  const COLS = [0xe8e8e8, 0x1a1a1a, 0x8a8f96, 0xb02020, 0x1e3a6a, 0xd8c8a0, 0x2e5a3a, 0xf0f0f0, 0x3a3a40, 0xf2c640];
  for (const road of ROADS) {
    const n = road.kind === 'ring' ? Math.round(road.r * Math.PI * 2 / 140) : 70;
    for (let i = 0; i < n; i++) {
      const dir = i % 2 ? 1 : -1, lane = (road.kind === 'ring' ? road.w : 38) * (rnd() < .5 ? .14 : .32) * dir;
      cars.push({ road, dir, lane, p: road.kind === 'ring' ? rnd() * Math.PI * 2 : rnd() * road.len, v: 14 + rnd() * 12, col: COLS[(rnd() * COLS.length) | 0] });
    }
  }
  carMesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .35, metalness: .5 }), cars.length);
  const c3 = new THREE.Color(); cars.forEach((c, i) => carMesh.setColorAt(i, c3.setHex(c.col)));
  carMesh.castShadow = true; carMesh.frustumCulled = false; scene.add(carMesh);
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s1 = new V3(1, 1, 1), _p = new V3();
function updCars(dt) {
  if (!carMesh) return;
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
    _m4.compose(_p.set(x, .35, z), _q.setFromAxisAngle(Y, yaw), _s1); carMesh.setMatrixAt(i, _m4);
  }
  carMesh.instanceMatrix.needsUpdate = true;
  if (night && carLights) {   // фары и стоп-сигналы
    const a = carLights.geometry.attributes.position.array, e = carMesh.instanceMatrix.array;
    for (let i = 0; i < cars.length; i++) { const o = i * 16, x = e[o + 12], z = e[o + 14], fx = e[o + 8], fz = e[o + 10];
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
  ak: { name: 'АК-74 5,45 мм', rate: 10, speed: 880, spread: .0042, dmg: 1, reload: 2.4, tracerEvery: 1, kick: .012 },
  air: { name: 'Курсовые пулемёты', rate: 18, speed: 950, spread: .003, dmg: 1.8, tracerEvery: 1, kick: 0 }
};
const W = { weapon: 'gun', iglaT: 0, cool: 0, heat: 0, over: false, ammo: 30, reloadT: 0, shots: 0, firing: false, zoom: false, recoil: 0 };
const bullets = [];
const tracerMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(.09, .09, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .62, .25).multiplyScalar(4), toneMapped: false }), 500);
tracerMesh.frustumCulled = false; tracerMesh.count = 0; scene.add(tracerMesh);
function shoot(origin, dir, baseVel, w) {
  const d = dir.clone(); d.x += (Math.random() - .5) * w.spread * 2; d.y += (Math.random() - .5) * w.spread * 2; d.z += (Math.random() - .5) * w.spread * 2; d.normalize();
  W.shots++;
  bullets.push({ p: origin.clone(), v: d.multiplyScalar(w.speed).add(baseVel || new V3()), life: 3.2, dmg: w.dmg * UP.dmg, tracer: W.shots % w.tracerEvery === 0 });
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
      if (dx * dx + dy * dy + dz * dz < d.r * d.r) { hitDrone(d, b.dmg, b.p); hit = true; break; }
    }
    if (!hit && b.p.y < 0) { fx('dust', b.p.clone().setY(.3), 1.2, .6); hit = true; }
    if (!hit && hitBuilding(b.p)) { fx('dust', b.p.clone(), 1, .5, null, 0xbbbbbb); hit = true; }
    if (hit || b.life <= 0) { bullets.splice(i, 1); continue; }
    if (b.tracer && tc < 500) {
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
}
const igla = new THREE.Group();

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
const drones = [];
const UAV_PROTO = new THREE.Group(), FPV_PROTO = new THREE.Group();
const JET_PROTO = new THREE.Group();
function buildDroneModels() { buildGeran(UAV_PROTO); buildGeranJet(JET_PROTO); buildFpv(FPV_PROTO); }
function spawnUav(fast = false) {
  const center = mode === 'mog' ? truckOrPlayer() : new V3(0, 0, 0);
  const target = new V3((Math.random() - .5) * 7000, 0, (Math.random() - .5) * 7000);
  let dir;
  if (mode === 'mog') { dir = center.clone().sub(target).setY(0).normalize(); dir.applyAxisAngle(Y, (Math.random() - .5) * .8); }
  else { const a = Math.random() * Math.PI * 2; dir = new V3(Math.cos(a), 0, Math.sin(a)); }
  const dist = mode === 'mog' ? center.distanceTo(target) + 3500 + Math.random() * 3000 : 9000 + Math.random() * 4000;
  const pos = target.clone().addScaledVector(dir, dist); pos.y = mode === 'mog' ? 70 + Math.random() * 180 : 150 + Math.random() * 450;
  const mesh = (fast ? JET_PROTO : UAV_PROTO).clone(); scene.add(mesh);
  const speed = fast ? 70 : 42 + Math.random() * 10;
  drones.push({ type: 'uav', fast, pos, vel: target.clone().setY(pos.y).sub(pos).normalize().multiplyScalar(speed), speed, alt: pos.y, target, hp: fast ? 8 : 6, r: 2.4, mesh, t: Math.random() * 10, state: 'fly', spin: 0 });
}
function spawnFpv() {
  const c = truckOrPlayer(), a = Math.random() * Math.PI * 2, d = 650 + Math.random() * 500;
  const pos = new V3(c.x + Math.cos(a) * d, 35 + Math.random() * 50, c.z + Math.sin(a) * d);
  const mesh = FPV_PROTO.clone(); scene.add(mesh);
  drones.push({ type: 'fpv', pos, vel: new V3(), speed: 27 + Math.random() * 8, hp: 1, r: 1.1, mesh, t: Math.random() * 10, state: 'fly', jink: new V3() });
}
const truckOrPlayer = () => (mode === 'plane' ? st.pos : sub === 'truck' ? truck.pos.clone().setY(1.6) : player.pos.clone().setY(1.2));
function hitDrone(d, dmg, at) {
  d.hp -= dmg; fx('spark', at.clone(), .8, .35, new V3((Math.random() - .5) * 10, Math.random() * 8, (Math.random() - .5) * 10)); sfx.tick();
  if (d.hp > 0 || d.state !== 'fly') return;
  kills++; score += d.type === 'fpv' ? 150 : d.fast ? 200 : 100; hud();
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
      if (Math.random() < dt * 1.5) d.jink.set((Math.random() - .5) * 14, (Math.random() - .5) * 6, (Math.random() - .5) * 14);
      const desired = to.normalize().multiplyScalar(d.speed * (dist < 120 ? 1.35 : 1)).add(dist > 40 ? d.jink : new V3());
      if (dist > 200) desired.y += (35 - d.pos.y) * .4;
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

// ---------- игрок пешком ----------
const player = { pos: new V3(), yaw: 0, pitch: 0, bob: 0 };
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
const thermal = { rt: new THREE.WebGLRenderTarget(320, 240, { type: THREE.HalfFloatType }), cam: new THREE.PerspectiveCamera(8, 4 / 3, 1, 9000), mon: new THREE.Group(), hot: new THREE.Scene(), warm: new THREE.Scene(), frame: 0 };
thermal.hot.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
thermal.warm.overrideMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(.42, .42, .42) });
const coldMat = new THREE.MeshLambertMaterial({ color: 0x8a8a8a, emissive: new THREE.Color(.04, .04, .04) });   // фон: здания и земля тёмно-серые, рельеф от луны
const thermalScreen = new THREE.ShaderMaterial({ uniforms: { tMap: { value: thermal.rt.texture }, uTime: { value: 0 }, uBoost: { value: 1 } }, toneMapped: false,
  vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n#include <logdepthbuf_vertex>\n}',
  fragmentShader: `#include <logdepthbuf_pars_fragment>
    uniform sampler2D tMap; uniform float uTime, uBoost; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      #include <logdepthbuf_fragment>
      vec2 uv = vUv; float l = dot(texture2D(tMap, uv).rgb, vec3(.333)); l = clamp(l * 3.2, 0., 1.); l = pow(l, .75);
      l += (h(floor(uv * vec2(320., 240.)) + fract(uTime)) - .5) * .07; l *= .93 + .07 * sin(uv.y * 720.);
      vec2 d = abs(uv - .5); float ch = ((d.x < .0035 && d.y > .03 && d.y < .16) || (d.y < .0045 && d.x > .022 && d.x < .12)) ? 1. : 0.;
      vec3 c = mix(vec3(l), vec3(1., .55, .1), ch); c *= 1. - dot(uv - .5, uv - .5) * .9;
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
  const au = renderer.shadowMap.autoUpdate, fog = scene.fog, hid = [sky, sunGlow, nightFx, muzzleFlash, tracerMesh, thermal.mon, getRunwayLights(), ...FX.map(f => f.s)].filter(Boolean).filter(o => o.visible);
  renderer.shadowMap.autoUpdate = false; scene.fog = null; for (const o of hid) o.visible = false;
  const dm = drones.filter(d => !d.dead).map(d => d.mesh), mm = missiles.map(m => m.mesh);
  for (const o of [...dm, ...mm, carMesh]) o.visible = false;
  scene.overrideMaterial = coldMat; const bg = scene.background; scene.background = new THREE.Color(0x050505);
  renderer.setRenderTarget(thermal.rt); renderer.clear(); renderer.render(scene, c);
  scene.overrideMaterial = null; scene.background = bg; scene.fog = fog;
  for (const o of [...dm, ...mm, carMesh]) o.visible = true;
  // горячие цели: моторы БПЛА, ракеты, трассеры; тёплые — машины
  const ac = renderer.autoClear; renderer.autoClear = false;
  const back = []; for (const o of [...dm, ...mm]) { back.push([o, o.parent]); thermal.hot.add(o); }
  tracerMesh.visible = true; thermal.hot.add(tracerMesh); renderer.render(thermal.hot, c);
  for (const [o, par] of back) par.add(o); scene.add(tracerMesh);
  if (carMesh) { thermal.warm.add(carMesh); renderer.render(thermal.warm, c); scene.add(carMesh); }
  renderer.autoClear = ac; renderer.setRenderTarget(null); renderer.shadowMap.autoUpdate = au;
  for (const o of hid) o.visible = true;
}
const QUALS = [
  { name: 'Низкая', pr: 1, shadow: 0, post: false },
  { name: 'Средняя', pr: 1.5, shadow: 2048, ext: 380, post: false },
  { name: 'Высокая', pr: 2, shadow: 4096, ext: 300, post: true }
];
let qi = clamp(+store.get('pvo-q', matchMedia('(pointer:coarse)').matches ? '1' : '2') || 0, 0, 2), composer = null, bloom = null;
const GradeShader = { uniforms: { tDiffuse: { value: null }, uSat: { value: 1.12 }, uCon: { value: 1.07 }, uVig: { value: .32 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uSat, uCon, uVig; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, uSat);
      c = (c - .5) * uCon + .5; vec2 d = vUv - .5; c *= 1. - uVig * dot(d, d) * 1.8; gl_FragColor = vec4(clamp(c, 0., 1.), 1.); }` };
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
  const k = q.post ? 5 : 1; fireMat.color.setScalar(k); tracerMesh.material.color.setRGB(1, .62, .25).multiplyScalar(q.post ? 14 : 4); muzzleFlash.material.color.set(0xffb070).multiplyScalar(q.post ? 8 : 2.2);
  resize(); for (const b of document.querySelectorAll('.qbtn')) b.textContent = 'Графика: ' + q.name;
  if (!auto) store.set('pvo-q', String(qi));
}
function renderFrame() { if (composer && QUALS[qi].post) composer.render(); else renderer.render(scene, camera); }
function cycleQuality() { qi = (qi + 1) % QUALS.length; applyQuality(); sfx.click(); }
let wave = 0, queue = [], waveClock = 0, breakT = 0, score = 0, kills = 0, leaks = 0, hp = 100, hurt = 0;
const LEAK_MAX = 10;
let UP = { msl: 0, mag: 30, dmg: 1, heat: 1, armor: 1, rate: 1, jam: 0, taken: {} }, upT = 0, upPool = [];
const freshUp = () => ({ dmg: 1, heat: 1, armor: 1, mag: 30, msl: 3, rate: 1, jam: 0, taken: {} });
const UPGRADES = [
  { id: 'dmg', name: 'Бронебойно-зажигательные', text: 'Урон пуль +25%.', ok: () => (UP.taken.dmg || 0) < 4, apply: () => UP.dmg *= 1.25 },
  { id: 'msl', name: 'Ящик ракет', text: m => m === 'plane' ? '+2 управляемые ракеты.' : '+2 ракеты ПЗРК «Игла».', ok: () => true, apply: () => UP.msl += 2 },
  { id: 'cool', name: 'Ствол с радиатором', text: 'ДШК греется на 35% медленнее.', only: 'mog', ok: () => (UP.taken.cool || 0) < 3, apply: () => UP.heat *= .65 },
  { id: 'heal', name: 'Аптечка и ремкомплект', text: '+40 к здоровью.', only: 'mog', ok: () => hp < 100, apply: () => hp = Math.min(100, hp + 40) },
  { id: 'armor', name: 'Бронеплиты и сетка', text: 'Урон от FPV −30%.', only: 'mog', ok: () => (UP.taken.armor || 0) < 2, apply: () => UP.armor *= .7 },
  { id: 'mag', name: 'Магазин на 45', text: 'АК-74 с увеличенным магазином.', only: 'mog', ok: () => UP.mag < 45, apply: () => { UP.mag = 45; W.ammo = 45; } },
  { id: 'jam', name: 'Окопный РЭБ', text: 'FPV ближе 160 м теряют связь и падают.', only: 'mog', ok: () => UP.jam < 2, apply: () => UP.jam++ },
  { id: 'rate', name: 'Форсированные пулемёты', text: 'Темп стрельбы +20%.', only: 'plane', ok: () => (UP.taken.rate || 0) < 3, apply: () => UP.rate *= 1.2 },
  { id: 'reserve', name: 'Второй эшелон ПВО', text: 'Соседний расчёт закрыл брешь: −2 прорыва.', ok: () => leaks > 0, apply: () => leaks = Math.max(0, leaks - 2) }
];
function openUpgrade() {
  const pool = UPGRADES.filter(u => (!u.only || u.only === mode) && u.ok()).sort(() => Math.random() - .5).slice(0, 3);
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
  mode = m; W.weapon = 'gun'; W.iglaT = 0; igla.visible = false; UP = freshUp(); upT = 0; MSL.target = null; MSL.lockT = 0; for (const x of missiles) scene.remove(x.mesh); missiles.length = 0; sub = 'truck'; wave = 0; queue = []; breakT = 4; score = 0; kills = 0; leaks = 0; hp = 100; W.heat = 0; W.over = false; W.ammo = 30; W.reloadT = 0; W.zoom = false;
  for (const d of drones) scene.remove(d.mesh); drones.length = 0; bullets.length = 0; columns.length = 0;
  if (m === 'mog') {
    truck.pos.set(-8200, 0, 6900); truck.yaw = Math.atan2(-(0 - -8200), -(0 - 6900)); truck.v = 0; truck.g.visible = true;
    look.yaw = truck.yaw; look.pitch = .18; plane.visible = false;
  } else {
    truck.g.visible = false; plane.visible = true;
    Object.assign(st, { thr: 0, w: new V3(), crashed: null, brake: false });
    st.pos.copy(rw(-RWY_LEN / 2 + 90, 0, AC.gearH)); st.vel.set(0, 0, 0); st.q.setFromEuler(new THREE.Euler(0, RWY_YAW, 0));
    st.gear = true; st.gearPos = 1; st.flaps = 1; st.flapPos = .5; st.onGround = true; breakT = 25;
    setThrottleUI(0);
  }
  for (const f of FX) scene.remove(f.s); FX.length = 0; bannerT = 0; warnT = 0; hurt = 0; $('#banner').hidden = true; $('#warn').hidden = true; W.firing = false;
  ak.visible = false; view = 'fp'; setupControls(); hud(); state = 'play'; show(null);
  audio.start(); last = performance.now(); qualityT = 0; qualityN = 0;
  tryLandscape();
}
function nextWave() {
  wave++; waveClock = 0;
  const list = [];
  const nU = mode === 'plane' ? 4 + wave * 2 : 3 + wave * 2;
  for (let i = 0; i < nU; i++) list.push(wave >= 3 && i % 4 === 3 ? 'jet' : 'uav');
  if (mode === 'mog') for (let i = 0; i < 1 + wave; i++) list.push('fpv');
  list.sort(() => Math.random() - .5);
  queue = list.map((k, i) => ({ k, at: 3 + i * Math.max(1.6, 4.5 - wave * .3) }));
  banner(`Волна ${wave}`, `${nU} БПЛА самолётного типа${mode === 'mog' ? ` · ${1 + wave} FPV` : ''}`);
  sfx.siren(); hud();
}
function waveTick(dt) {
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
  const from = e => { const r = el.getBoundingClientRect(), R = r.width / 2 - 18; let dx = (e.clientX - r.left - r.width / 2) / R, dy = (e.clientY - r.top - r.height / 2) / R; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; } stick.style.transform = `translate(${dx * R}px,${dy * R}px)`; out.x = dx; out.y = dy; };
  el.addEventListener('pointerdown', e => { pid = e.pointerId; el.setPointerCapture(e.pointerId); from(e); });
  el.addEventListener('pointermove', e => { if (e.pointerId === pid) from(e); });
  const end = () => { pid = null; out.x = out.y = 0; stick.style.transform = ''; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
bindJoy($('#joyL'), joyL); bindJoy($('#joyR'), joyR);
{ const el = $('#look'); let pid = null, lx = 0, ly = 0;
  el.addEventListener('pointerdown', e => { if (pid !== null) return; pid = e.pointerId; el.setPointerCapture(e.pointerId); lx = e.clientX; ly = e.clientY; });
  el.addEventListener('pointermove', e => { if (e.pointerId !== pid) return; const s = (W.zoom ? .0016 : .0042) * (720 / Math.max(SH, 300)); look.yaw -= (e.clientX - lx) * s; look.pitch = clamp(look.pitch - (e.clientY - ly) * s, -.35, 1.35); lx = e.clientX; ly = e.clientY; });
  const end = e => { if (e.pointerId === pid) pid = null; }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); }
const fireBtn = $('#bFire');
fireBtn.addEventListener('pointerdown', e => { e.preventDefault(); W.firing = true; fireBtn.classList.add('on'); fireBtn.setPointerCapture(e.pointerId); });
for (const ev of ['pointerup', 'pointercancel']) fireBtn.addEventListener(ev, () => { W.firing = false; fireBtn.classList.remove('on'); });
$('#bAim').addEventListener('click', () => { W.zoom = !W.zoom; $('#bAim').classList.toggle('on', W.zoom); });
$('#bExit').addEventListener('click', toggleExit);
$('#bReload').addEventListener('click', () => reload());
$('#bMsl').addEventListener('click', toggleIgla);
$('#bView').addEventListener('click', () => { view = view === 'fp' ? 'tp' : 'fp'; sfx.click(); });
$('#bPause').addEventListener('click', pause);
$('#bSound').addEventListener('click', () => { audio.muted = !audio.muted; $('#bSound').classList.toggle('amber', audio.muted); $('#bSound').textContent = audio.muted ? 'Без звука' : 'Звук'; audio.applyMute(); });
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
function setupControls() {
  const pl = mode === 'plane';
  $('#joyL').hidden = pl; $('#look').hidden = pl; $('#thr').hidden = !pl; $('#pbtns').hidden = !pl; $('#joyR').hidden = !pl;
  $('#bExit').hidden = pl; $('#bAim').hidden = pl; fireBtn.classList.toggle('plane', pl);
  $('#rbtns').style.bottom = pl ? 'calc(env(safe-area-inset-bottom) + min(42vh,160px) + 30px)' : '';
  $('#weap').style.bottom = pl ? 'calc(env(safe-area-inset-bottom) + min(42vh,160px) + 30px)' : ''; $('#weap').style.right = pl ? 'calc(env(safe-area-inset-right) + 104px)' : '';
  $('#rbtns').style.right = pl ? 'calc(env(safe-area-inset-right) + 272px)' : '';
  planeButtons(); subButtons();
}
function subButtons() {
  const msl = mode === 'mog' && W.weapon === 'msl';
  $('#bMsl').textContent = mode === 'plane' ? 'Ракета ' + UP.msl : msl ? (sub === 'truck' ? 'К ДШК' : 'К автомату') : 'ПЗРК ' + UP.msl;
  $('#bMsl').classList.toggle('on', msl); $('#bMsl').classList.toggle('amber', mode === 'plane' && MSL.lockT >= LOCK_TIME);
  fireBtn.textContent = msl ? 'ПУСК' : 'ОГОНЬ';
  if (msl) { $('#wName').textContent = '9К38 «Игла» · ракет ' + UP.msl; $('#bReload').hidden = true; $('#joyLab').textContent = sub === 'truck' ? 'Газ ↑ · тормоз ↓ · руль ↔' : 'Ходьба'; $('#bExit').textContent = sub === 'truck' ? 'Спрыгнуть' : player.pos.distanceTo(truck.pos) < 7 ? 'Сесть в пикап' : 'Пикап далеко'; return; }
  if (mode === 'plane') { $('#wName').textContent = WEAP.air.name; $('#bReload').hidden = true; $('#joyLab').textContent = ''; return; }
  const near = sub === 'foot' && player.pos.distanceTo(truck.pos) < 7;
  $('#bExit').textContent = sub === 'truck' ? 'Спрыгнуть' : near ? 'Сесть в пикап' : 'Пикап далеко';
  $('#bExit').classList.toggle('on', near);
  $('#bReload').hidden = sub !== 'foot';
  $('#wName').textContent = sub === 'truck' ? WEAP.mg.name : WEAP.ak.name;
  $('#joyLab').textContent = sub === 'truck' ? 'Газ ↑ · тормоз ↓ · руль ↔' : 'Ходьба';
}
function toggleIgla() {
  if (mode === 'plane') { launchMissile(); return; }
  if (state !== 'play') return;
  if (W.weapon !== 'msl' && UP.msl <= 0) { flashWarn('Ракет нет', true); return; }
  W.weapon = W.weapon === 'msl' ? 'gun' : 'msl'; W.firing = false; fireBtn.classList.remove('on'); sfx.jump(); subButtons();
  if (W.weapon === 'msl') flashWarn('ПЗРК: держите цель в рамке до захвата', true);
}
function toggleExit() {
  if (mode !== 'mog' || state !== 'play') return;
  if (sub === 'truck') {
    if (Math.abs(truck.v) > 4) { flashWarn('Сбросьте скорость, чтобы спрыгнуть', true); return; }
    sub = 'foot'; const side = new V3(Math.cos(truck.yaw), 0, -Math.sin(truck.yaw)); player.pos.copy(truck.pos).addScaledVector(side, -2.2); truck.v = 0; ak.visible = true; sfx.jump();
  } else {
    if (player.pos.distanceTo(truck.pos) > 7) { flashWarn('Подойдите к пикапу', true); return; }
    sub = 'truck'; ak.visible = false; sfx.jump();
  }
  W.zoom = false; $('#bAim').classList.remove('on'); subButtons();
}
function reload() { if (sub !== 'foot' || W.reloadT > 0 || W.ammo === UP.mag) return; W.reloadT = WEAP.ak.reload; sfx.reload(); }
const keys = new Set();
const KM = { 'й': 'q', 'ц': 'w', 'ф': 'a', 'ы': 's', 'в': 'd', 'у': 'e', 'к': 'r', 'я': 'z', 'с': 'c', 'з': 'p', 'п': 'g', 'а': 'f', 'и': 'b' };
const keyOf = e => e.key.length === 1 ? (KM[e.key.toLowerCase()] || e.key.toLowerCase()) : e.key;
addEventListener('keydown', e => {
  if (state === 'upgrade' && /^[1-3]$/.test(e.key) && upPool[+e.key - 1]) { pickUpgrade(upPool[+e.key - 1]); return; }
  if (state !== 'play') return; const k = keyOf(e); keys.add(k);
  if (k === ' ') { W.firing = true; e.preventDefault(); }
  if (k === 'e') toggleExit(); if (k === 'r') reload(); if (k === 'q') toggleIgla(); if (k === 'z') $('#bAim').click(); if (k === 'c') $('#bView').click(); if (k === 'p' || k === 'Escape') pause();
  if (mode === 'plane') { if (k === 'g') toggleGear(); if (k === 'f') cycleFlaps(); if (k === 'b') { st.brake = true; planeButtons(); } }
  if (k.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', e => { const k = keyOf(e); keys.delete(k); if (k === ' ') W.firing = false; if (k === 'b') { st.brake = false; planeButtons(); } });
addEventListener('blur', () => { keys.clear(); W.firing = false; });
function keyAxes(dt) {
  const kx = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0), ky = (keys.has('s') ? 1 : 0) - (keys.has('w') ? 1 : 0);
  const ax = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0), ay = (keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowUp') ? 1 : 0);
  if (mode !== 'plane') { look.yaw -= ax * dt * 1.6 * (W.zoom ? .4 : 1); look.pitch = clamp(look.pitch - ay * dt * 1.2 * (W.zoom ? .4 : 1), -.35, 1.35); }
  return { kx, ky, ax, ay };
}

// ---------- стрельба по режиму ----------
const _camF = new V3();
function weaponTick(dt) {
  if (W.iglaT > 0) { W.iglaT -= dt; if (W.iglaT <= 0 && W.weapon === 'msl') flashWarn('Новая труба готова', true); }
  if (W.weapon === 'msl' && UP.msl <= 0 && W.iglaT <= 0 && !missiles.length) { W.weapon = 'gun'; subButtons(); }
  W.cool -= dt; W.recoil = Math.max(0, W.recoil - dt * 8);
  if (W.reloadT > 0) { W.reloadT -= dt; if (W.reloadT <= 0) W.ammo = UP.mag; }
  W.heat = Math.max(0, W.heat - dt * (sub === 'truck' ? .3 : .6)); if (W.over && W.heat < .3) W.over = false;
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
  if (W.weapon === 'msl') { W.firing = false; fireBtn.classList.remove('on'); if (W.iglaT <= 0) launchMissile(); return; }
  if (sub === 'truck') {
    if (W.over) return; const w = WEAP.mg;
    while (W.cool <= 0) { W.cool += 1 / w.rate; const o = truck.muzzle.getWorldPosition(new V3());
      const aimPt = camera.position.clone().addScaledVector(_camF, 600), dir = aimPt.sub(o).normalize();
      shoot(o, dir, null, w); W.heat += .02 * UP.heat; W.recoil = 1; sfx.gun('mg'); if (W.heat >= 1) { W.over = true; flashWarn('Ствол перегрет', true); break; } }
    muzzleFlash.position.copy(truck.muzzle.getWorldPosition(new V3())); muzzleFlash.scale.setScalar(.55); muzzleFlash.visible = Math.random() < .75;
  } else {
    if (W.reloadT > 0) return; const w = WEAP.ak;
    if (W.ammo <= 0) { reload(); return; }
    while (W.cool <= 0 && W.ammo > 0) { W.cool += 1 / w.rate; W.ammo--; const o = camera.position.clone().addScaledVector(_camF, .7).add(new V3(0, -.08, 0));
      shoot(o, _camF, null, w); W.recoil = 1; look.pitch += .006; look.yaw += (Math.random() - .5) * .004; sfx.gun('ak'); }
    const mz = W.zoom ? new V3(0, -.08, -1.1) : new V3(.2, -.2, -1.0); camera.localToWorld(mz); muzzleFlash.position.copy(mz); muzzleFlash.scale.setScalar(.13); muzzleFlash.visible = Math.random() < .8;
    if (W.ammo === 0) reload();
  }
  W.cool = Math.max(W.cool, -0.2);
}

// ---------- камера по режиму ----------
const chase = new V3();
function updCamera(dt) {
  const zoomFov = W.zoom ? 26 : (camera.aspect > 1.3 ? 62 : 75);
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
    const dir = new V3(-Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), -Math.cos(look.yaw) * Math.cos(look.pitch));
    camera.position.copy(player.pos).setY(1.65 + Math.sin(player.bob) * .035);
    if (view === 'tp') camera.position.addScaledVector(dir, -3.5).add(new V3(0, .6, 0));
    camera.lookAt(camera.position.clone().add(dir));
    ak.position.set(W.zoom ? 0 : .2, W.zoom ? -.1 : -.22 + Math.sin(player.bob * 2) * .006, -.42 + W.recoil * .025); ak.rotation.y = W.zoom ? 0 : -.04;
    ak.rotation.x = W.recoil * .04; ak.visible = view === 'fp' && W.weapon !== 'msl';
  }
  // труба ПЗРК на плече: опускается при смене трубы, качается при ходьбе
  igla.visible = mode === 'mog' && W.weapon === 'msl' && view === 'fp' && UP.msl + (W.iglaT > 0 ? 1 : 0) > 0;
  if (igla.visible) { const k = W.iglaT > 0 ? Math.sin(Math.min(1, (3.2 - W.iglaT) / 3.2) * Math.PI) : 0, bob = sub === 'foot' ? Math.sin(player.bob * 2) * .005 : 0;
    igla.position.set(k * .12, -k * .45 + bob, k * .2); igla.rotation.set(-k * .5, 0, k * .3); iglaLamp(igla, MSL.target ? (MSL.lockT >= LOCK_TIME ? 2 : 1) : 0); }
  camera.updateProjectionMatrix();
  sky.position.copy(camera.position);
  const fx0 = Math.round(camera.position.x / 8) * 8, fz0 = Math.round(camera.position.z / 8) * 8;
  sun.target.position.set(fx0, 0, fz0); sun.position.set(fx0, 0, fz0).addScaledVector(sunDir, 3500);
}
function footTick(dt, kx, ky) {
  const mx = clamp(joyL.x + kx, -1, 1), my = clamp(joyL.y + ky, -1, 1);
  const f = fwdOf(look.yaw), r = new V3(-f.z, 0, f.x), sp = 4.6 * (W.zoom ? .5 : 1);
  const mv = f.clone().multiplyScalar(-my).addScaledVector(r, mx); if (mv.lengthSq() > 1) mv.normalize();
  const np = player.pos.clone().addScaledVector(mv, sp * dt);
  if (!hitBuilding(new V3(np.x, 1, np.z)) && riverDist(np.x, np.z) > RIVER_W / 2 + 1 && np.distanceTo(truck.pos) > 2.2) player.pos.copy(np);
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
    for (let i = 0; i < 3; i++) this.voices.push(this.uavVoice(108 + i * 6));
    for (let i = 0; i < 2; i++) this.voices.push(this.fpvVoice(210 + i * 18));
    this.engineInit(); this.ambience(); this.lockInit();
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
  missileVoice() {   // рёв твердотопливного двигателя, летит вместе с ракетой
    const c = this.ctx; if (!c) return null;
    const s = this.src(this.white, true), bp = c.createBiquadFilter(), low = this.src(this.brown, true), lg = c.createGain(), air = c.createBiquadFilter(), g = c.createGain(), p = this.panner(14), send = c.createGain();
    bp.type = 'bandpass'; bp.frequency.value = 1000; bp.Q.value = .45; lg.gain.value = 1.1; air.type = 'lowpass'; air.frequency.value = 9000; send.gain.value = .35;
    s.connect(bp); bp.connect(air); low.connect(lg); lg.connect(air); air.connect(g); g.connect(p); g.connect(send); send.connect(this.verbIn);
    const t = c.currentTime; g.gain.setValueAtTime(0, t); g.gain.setTargetAtTime(1.4, t + .28, .03);
    s.start(0, Math.random()); low.start(0, Math.random() * 3);
    return { g, air, p, bp, stop() { const t = c.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, .04); s.stop(t + .4); low.stop(t + .4); } };
  },
  missileTick(m) {
    const v = m.voice, t = this.ctx.currentTime, me = camera.position, d = m.pos.distanceTo(me);
    const rv = m.vel.dot(me.clone().sub(m.pos).normalize()), dop = clamp(343 / (343 - clamp(rv, -300, 300)), .6, 1.8);
    this.setPos(v.p, m.pos); v.air.frequency.setTargetAtTime(this.airCut(d), t, .05); v.bp.frequency.setTargetAtTime(1000 * dop, t, .05);
    if (m.age > 2.6) v.g.gain.setTargetAtTime(.12, t, .15);
  },
  chirp() {   // птицы в паузах между налётами
    const c = this.ctx, p = this.panner(6), a = Math.random() * Math.PI * 2, me = camera.position, n = 2 + (Math.random() * 5 | 0), f = 2600 + Math.random() * 1800;
    this.setPos(p, new V3(me.x + Math.cos(a) * (30 + Math.random() * 50), me.y + 6 + Math.random() * 10, me.z + Math.sin(a) * (30 + Math.random() * 50)));
    for (let i = 0; i < n; i++) this.tone({ f0: f * (1 + Math.random() * .15), f1: f * (1.25 + Math.random() * .3), g: .05, dur: .05 + Math.random() * .05, at: i * (.09 + Math.random() * .06), dest: p });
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
  uavVoice(f0) {
    const c = this.ctx, o = c.createOscillator(), sub = c.createOscillator(), jit = this.src(this.white, true), jl = c.createBiquadFilter(), jg = c.createGain();
    o.setPeriodicWave(this.waves.twoStroke); o.frequency.value = f0; sub.type = 'triangle'; sub.frequency.value = f0 / 2;
    jl.type = 'lowpass'; jl.frequency.value = 25; jg.gain.value = f0 * .09; jit.connect(jl); jl.connect(jg); jg.connect(o.frequency);
    const sh = c.createWaveShaper(); sh.curve = this.curve(2.2); const f1 = c.createBiquadFilter(), f2 = c.createBiquadFilter(), mix = c.createGain(), sg = c.createGain(); sg.gain.value = .35;
    f1.type = 'bandpass'; f1.frequency.value = 420; f1.Q.value = .9; f2.type = 'bandpass'; f2.frequency.value = 1500; f2.Q.value = 1.6;
    o.connect(sh); sh.connect(f1); sh.connect(f2); f1.connect(mix); f2.connect(mix); sub.connect(sg); sg.connect(mix);
    const prop = this.src(this.brown, true), pf = c.createBiquadFilter(), pg = c.createGain(); pf.type = 'bandpass'; pf.frequency.value = 300; pf.Q.value = .5; pg.gain.value = .5; prop.connect(pf); pf.connect(pg); pg.connect(mix);
    const air = c.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 4000; const g = c.createGain(); g.gain.value = 0; const p = this.panner(25);
    mix.connect(air); air.connect(g); g.connect(p);
    o.start(); sub.start(); jit.start(0, Math.random()); prop.start(0, Math.random() * 3);
    return { type: 'uav', o, sub, g, air, p, f0 };
  },
  fpvVoice(f0) {
    const c = this.ctx, mix = c.createGain(), os = [];
    for (const k of [1, 1.013, .987, 1.027]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f0 * k; const og = c.createGain(); og.gain.value = .25; o.connect(og); og.connect(mix); o.start(); os.push([o, k]); }
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300; const bp = c.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 2200; bp.gain.value = 8;
    const wash = this.src(this.white, true), wf = c.createBiquadFilter(), wg = c.createGain(); wf.type = 'bandpass'; wf.frequency.value = 3200; wf.Q.value = .7; wg.gain.value = .22; wash.connect(wf); wf.connect(wg); wg.connect(hp); wash.start(0, Math.random());
    const air = c.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 8000; const g = c.createGain(); g.gain.value = 0; const p = this.panner(8);
    mix.connect(hp); hp.connect(bp); bp.connect(air); air.connect(g); g.connect(p);
    return { type: 'fpv', os, g, air, p, f0 };
  },
  curve(k) { const n = 1024, a = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; a[i] = Math.tanh(x * k) / Math.tanh(k); } return a; },
  engineInit() {
    const c = this.ctx, o = c.createOscillator(), clat = this.src(this.white, true), cf = c.createBiquadFilter(), cg = c.createGain(), am = c.createGain(), mod = c.createOscillator(), modg = c.createGain();
    o.setPeriodicWave(this.waves.diesel); cf.type = 'bandpass'; cf.frequency.value = 1800; cf.Q.value = 1.2; cg.gain.value = .0;
    mod.type = 'square'; modg.gain.value = .5; mod.connect(modg); modg.connect(am.gain); am.gain.value = .5; clat.connect(cf); cf.connect(am); am.connect(cg);
    const sh = c.createWaveShaper(); sh.curve = this.curve(1.6); const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; lp.Q.value = .7;
    const g = c.createGain(); g.gain.value = 0; const p = this.panner(6); o.connect(sh); sh.connect(lp); lp.connect(g); cg.connect(g); g.connect(p);
    const road = this.src(this.brown, true), rf = c.createBiquadFilter(), rg = c.createGain(); rf.type = 'lowpass'; rf.frequency.value = 500; rg.gain.value = 0; road.connect(rf); rf.connect(rg); rg.connect(this.master);
    const wind = this.src(this.white, true), wf = c.createBiquadFilter(), wg = c.createGain(); wf.type = 'bandpass'; wf.frequency.value = 900; wf.Q.value = .4; wg.gain.value = 0; wind.connect(wf); wf.connect(wg); wg.connect(this.master);
    o.start(); clat.start(); mod.start(); road.start(); wind.start();
    this.eng = { o, lp, g, p, cg, mod, rg, wg, wf, gear: 1 };
  },
  ambience() {
    const c = this.ctx, city = this.src(this.brown, true), cf = c.createBiquadFilter(), cg = c.createGain(); cf.type = 'lowpass'; cf.frequency.value = 220; cg.gain.value = .05; city.connect(cf); cf.connect(cg); cg.connect(this.master); city.start();
    const wind = this.src(this.white, true), wf = c.createBiquadFilter(), wg = c.createGain(), lfo = c.createOscillator(), lg = c.createGain(); wf.type = 'bandpass'; wf.frequency.value = 520; wf.Q.value = .6; wg.gain.value = .012;
    lfo.frequency.value = .09; lg.gain.value = .01; lfo.connect(lg); lg.connect(wg.gain); wind.connect(wf); wf.connect(wg); wg.connect(this.master); wind.start(0, .7); lfo.start();
    this.amb = { cg, wg };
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
    if (state === 'play' && !drones.some(d => d.type === 'fpv' || d.pos.distanceTo(camera.position) < 600) && Math.random() < .006) this.chirp(); const t = this.ctx.currentTime, me = camera.position; this.listener();
    for (const type of ['uav', 'fpv']) {
      const vs = this.voices.filter(v => v.type === type), ds = drones.filter(d => d.type === type && !d.dead && (type === 'fpv' || d.state === 'fly')).sort((a, b) => a.pos.distanceToSquared(me) - b.pos.distanceToSquared(me));
      vs.forEach((v, i) => {
        const d = ds[i]; if (!d || state !== 'play') { v.g.gain.setTargetAtTime(0, t, .25); return; }
        const dist = d.pos.distanceTo(me), rv = d.vel.dot(me.clone().sub(d.pos).normalize()), dop = clamp(343 / (343 - rv), .75, 1.35);
        this.setPos(v.p, d.pos); v.air.frequency.setTargetAtTime(this.airCut(dist), t, .2);
        if (type === 'uav') { const f = v.f0 * dop * (d.fast ? 1.25 : 1); v.o.frequency.setTargetAtTime(f, t, .12); v.sub.frequency.setTargetAtTime(f / 2, t, .12); v.g.gain.setTargetAtTime(.8, t, .3); }
        else { const sp = d.vel.length(), f = v.f0 * dop * (1 + sp / 45); for (const [o, k] of v.os) o.frequency.setTargetAtTime(f * k * (1 + (Math.random() - .5) * .004), t, .08); v.g.gain.setTargetAtTime(.55, t, .2); }
      });
    }
    const e = this.eng; let f = 0, g = 0, clat = 0, road = 0, wind = 0, lp = 500;
    if (state === 'play' && mode === 'mog') {
      const spd = Math.abs(truck.v), thr = Math.abs(joyL.y), gear = clamp(Math.floor(spd / 7.5) + 1, 1, 5), rpm = 820 + clamp((spd - (gear - 1) * 7.5) / 7.5, 0, 1) * 2300 * (gear > 1 ? .8 : 1) + (gear > 1 ? 700 : 0) + thr * 350;
      if (gear !== e.gear) { e.gear = gear; if (sub === 'truck') this.burst({ g: .12, bp: 600, q: 1, dur: .08 }); }
      f = rpm / 60 * 2; g = sub === 'truck' ? .5 + thr * .25 : .45; clat = .12 + thr * .1; lp = 380 + thr * 700 + rpm * .08; road = sub === 'truck' ? clamp(spd / 30, 0, 1) * .12 : 0;
      this.setPos(e.p, truck.pos.clone().setY(1)); e.mod.frequency.setTargetAtTime(f, t, .05);
    } else if (state === 'play' && mode === 'plane' && !st.crashed) {
      const rpm = 1100 + st.thr * 1600; f = rpm / 60 * 3; g = .35 + st.thr * .35; clat = .05; lp = view === 'fp' ? 300 + st.thr * 500 : 700 + st.thr * 1400; wind = clamp(st.vel.length() / 110, 0, 1) * (view === 'fp' ? .05 : .1);
      this.setPos(e.p, st.pos); e.mod.frequency.setTargetAtTime(rpm / 60 * 3, t, .05);
    }
    const wk = mode === 'plane' ? 'radial' : 'diesel'; if (e.wk !== wk) { e.wk = wk; e.o.setPeriodicWave(this.waves[wk]); }
    e.o.frequency.setTargetAtTime(Math.max(20, f), t, .08); e.g.gain.setTargetAtTime(g, t, .15); e.cg.gain.setTargetAtTime(clat, t, .15); e.lp.frequency.setTargetAtTime(lp, t, .1);
    e.rg.gain.setTargetAtTime(road, t, .2); e.wg.gain.setTargetAtTime(wind, t, .2); e.wf.frequency.setTargetAtTime(600 + wind * 6000, t, .3);
    if (this.amb) this.amb.cg.gain.setTargetAtTime(state === 'play' ? .05 : .02, t, .5);
  },
  // универсальный «кусок шума»: g — громкость, hp/lp/bp — фильтры, dur — длительность
  burst({ g = .5, hp = 0, lp = 0, bp = 0, q = 1, dur = .1, at = 0, rate = 1, brown = false, attack = .001, sweep = 0, dest = null, verb = 0, echo = 0 }) {
    const c = this.ctx; if (!c) return; const t = c.currentTime + at, s = this.src(brown ? this.brown : this.white); s.playbackRate.value = rate;
    let node = s;
    if (hp) { const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; node.connect(f); node = f; }
    if (bp) { const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = bp; f.Q.value = q; node.connect(f); node = f; }
    if (lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(lp, t); if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(60, lp * sweep), t + dur); node.connect(f); node = f; }
    const env = c.createGain(); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(g, t + attack); env.gain.exponentialRampToValueAtTime(.0003, t + dur);
    node.connect(env); env.connect(dest || this.master);
    if (verb) { const v = c.createGain(); v.gain.value = verb; env.connect(v); v.connect(this.verbIn); }
    if (echo) { const v = c.createGain(); v.gain.value = echo; env.connect(v); v.connect(this.echoIn); }
    s.start(t, Math.random() * (brown ? 3 : 1.5)); s.stop(t + dur + .05);
  },
  tone({ f0, f1 = f0, g = .3, dur = .1, at = 0, type = 'sine', dest = null, verb = 0 }) {
    const c = this.ctx; if (!c) return; const t = c.currentTime + at, o = c.createOscillator(), env = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(g, t + .002); env.gain.exponentialRampToValueAtTime(.0003, t + dur);
    o.connect(env); env.connect(dest || this.master); if (verb) { const v = c.createGain(); v.gain.value = verb; env.connect(v); v.connect(this.verbIn); }
    o.start(t); o.stop(t + dur + .05);
  }
};
const sfx = {
  launch() {   // хлопок стартового двигателя, через 0,3 с — запуск маршевого с треском и эхом
    const a = audio; if (!a.ctx) return;
    a.burst({ g: 1.3, hp: 2200, dur: .02 }); a.burst({ g: 1.2, lp: 1500, sweep: .2, dur: .3, brown: true, verb: .5, echo: .5 }); a.tone({ f0: 130, f1: 38, g: .9, dur: .22 });
    a.burst({ g: 1.1, bp: 800, q: .4, dur: 1.6, at: .28, attack: .02, verb: .8, echo: .6 }); a.tone({ f0: 75, f1: 42, g: .6, dur: 1.2, at: .28 });
    for (let i = 0; i < 26; i++) a.burst({ g: .25 + Math.random() * .2, hp: 2600, dur: .005 + Math.random() * .008, at: .3 + Math.random() * 1.2 });
  },
  reloadTube() {   // отстегнуть пустую трубу, пристегнуть новую, щелчок батареи
    const a = audio; if (!a.ctx) return;
    a.burst({ g: .3, bp: 900, q: 1.5, dur: .15 }); a.burst({ g: .25, lp: 400, dur: .25, brown: true, at: .25 });
    a.burst({ g: .35, bp: 2400, q: 5, dur: .04, at: 1.3 }); a.tone({ f0: 260, f1: 150, g: .2, dur: .05, at: 1.3 });
    a.burst({ g: .3, bp: 3200, q: 7, dur: .03, at: 1.9 }); a.burst({ g: .05, hp: 5000, dur: .6, at: 2.0, attack: .1 });
  },
  gun(kind) {
    const a = audio; if (!a.ctx) return; const r = .92 + Math.random() * .16;
    if (kind === 'mg') {   // ДШК: хлёсткий щелчок, плотное тело, тяжёлый удар, эхо от домов
      a.burst({ g: .9, hp: 2400, dur: .012, rate: r });
      a.burst({ g: 1.0, bp: 800 * r, q: .8, dur: .19, verb: .55, echo: .55 });
      a.burst({ g: .7, lp: 1400, sweep: .15, dur: .3, brown: true, verb: .4 });
      a.tone({ f0: 105 * r, f1: 34, g: .9, dur: .24 });
      if (Math.random() < .5) { const at = .3 + Math.random() * .35; a.burst({ g: .07, bp: 5200 + Math.random() * 1500, q: 14, dur: .05, at }); a.tone({ f0: 3600 + Math.random() * 1500, g: .03, dur: .08, at: at + .05 }); }
      a.burst({ g: .25, lp: 300, dur: .9, brown: true, at: .12, attack: .05, echo: .3 });
    } else if (kind === 'ak') {   // АК-74: резкий хлопок, лязг затвора, звон гильзы
      a.burst({ g: .85, hp: 3200, dur: .008, rate: r });
      a.burst({ g: .85, bp: 1500 * r, q: 1, dur: .1, verb: .45, echo: .45 });
      a.burst({ g: .45, lp: 2200, sweep: .2, dur: .18, brown: true, verb: .3 });
      a.tone({ f0: 160 * r, f1: 55, g: .55, dur: .12 });
      a.burst({ g: .09, bp: 4300, q: 9, dur: .02, at: .032 });
      if (Math.random() < .45) a.tone({ f0: 4200 + Math.random() * 1800, g: .025, dur: .05, at: .35 + Math.random() * .4 });
    } else {   // авиационные пулемёты — приглушённо из кабины
      a.burst({ g: .45, bp: 1100 * r, q: .9, dur: .07, lp: view === 'fp' ? 1800 : 6000 });
      a.tone({ f0: 120 * r, f1: 50, g: .5, dur: .09 });
    }
  },
  boom(pos, big = 1) {
    const a = audio; if (!a.ctx) return; const d = pos.distanceTo(camera.position), at = Math.min(4, d / 343);
    const p = a.panner(30); a.setPos(p, pos); const air = a.ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = a.airCut(d) * .6; air.connect(p);
    const send = a.ctx.createGain(); send.gain.value = clamp(.4 + d / 2000, .4, 1.2); air.connect(send); send.connect(a.verbIn);
    const k = clamp(big, .3, 2.5);
    if (d < 700) a.burst({ g: 1.2 * k, hp: 1200, dur: .03, at, dest: air });
    a.burst({ g: 1.6 * k, lp: 1400, sweep: .1, dur: 1.2 + k * .5, brown: true, at, dest: air, attack: .004 });
    a.tone({ f0: 62, f1: 24, g: 1.3 * k, dur: .9 + k * .4, at, dest: air });
    a.burst({ g: .6 * k, lp: 240, dur: 2.6 + k, brown: true, at: at + .08, dest: air, attack: .15 });
    if (d < 400) for (let i = 0; i < 10; i++) a.burst({ g: .18 * k, hp: 2500, dur: .006 + Math.random() * .01, at: at + .2 + Math.random() * 1.4, dest: air });
  },
  tick() { const a = audio; a.tone({ f0: 2850, g: .06, dur: .07 }); a.tone({ f0: 4150, g: .04, dur: .05 }); a.burst({ g: .08, hp: 3000, dur: .01 }); },
  click() { audio.burst({ g: .2, bp: 3500, q: 4, dur: .025 }); },
  reload() {
    const a = audio;
    a.burst({ g: .25, bp: 3400, q: 6, dur: .02 });
    a.burst({ g: .18, bp: 1200, q: 2, dur: .14, at: .08 });
    a.burst({ g: .32, bp: 2000, q: 4, dur: .035, at: 1.05 }); a.tone({ f0: 220, f1: 120, g: .2, dur: .05, at: 1.05 });
    a.burst({ g: .22, bp: 2600, q: 5, dur: .09, at: 1.75 });
    a.burst({ g: .38, bp: 1500, q: 3, dur: .05, at: 2.0 }); a.tone({ f0: 300, f1: 140, g: .22, dur: .06, at: 2.0 });
  },
  step() { const a = audio; a.burst({ g: .12 + Math.random() * .05, bp: 600 + Math.random() * 400, q: 1.2, dur: .06 }); a.burst({ g: .07, hp: 2500, dur: .03, at: .01 }); a.tone({ f0: 90, f1: 50, g: .08, dur: .05 }); },
  jump() { const a = audio; a.burst({ g: .3, lp: 500, dur: .2, brown: true }); a.burst({ g: .14, bp: 1500, q: 1, dur: .08, at: .02 }); a.burst({ g: .25, bp: 900, q: 2, dur: .05, at: .3 }); },
  thud() { const a = audio; a.burst({ g: .8, bp: 380, q: 1.5, dur: .4, verb: .3 }); a.tone({ f0: 70, f1: 35, g: .7, dur: .3 }); a.burst({ g: .25, bp: 2600, q: 6, dur: .2, at: .02 }); },
  siren() {   // электромеханическая сирена вдалеке: разгон, вой, спад
    const a = audio, c = a.ctx; if (!c) return; const t = c.currentTime;
    const p = a.panner(200); a.setPos(p, new V3(0, 60, 0).lerp(camera.position, .3).add(new V3(600, 0, -900)));
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800; const g = c.createGain(); g.gain.value = 0; const send = c.createGain(); send.gain.value = .9;
    lp.connect(g); g.connect(p); g.connect(send); send.connect(a.verbIn);
    for (const det of [0, 1.7]) {
      const o = c.createOscillator(); o.setPeriodicWave(a.waves.siren); o.connect(lp);
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(430 + det, t + 3.2); o.frequency.setValueAtTime(430 + det, t + 6.5);
      o.frequency.exponentialRampToValueAtTime(220, t + 9.5); o.frequency.exponentialRampToValueAtTime(430 + det, t + 12); o.frequency.exponentialRampToValueAtTime(90, t + 17);
      o.start(t); o.stop(t + 17.2);
    }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1.4, t + 2.5); g.gain.setValueAtTime(1.4, t + 13); g.gain.linearRampToValueAtTime(0, t + 17);
  }
};

// ---------- HUD и разметка целей ----------
const screens = ['menu', 'pause', 'over', 'up'];
function show(name) { for (const s of screens) $('#' + s).hidden = s !== name; const play = name === null; $('#hud').hidden = !play; $('#ctl').hidden = !play; }
let bannerT = 0, warnT = 0;
function banner(t, s) { const b = $('#banner'); b.replaceChildren(t, Object.assign(document.createElement('small'), { textContent: s || '' })); b.hidden = false; bannerT = 3.2; }
function flashWarn(t, amber = false) { const w = $('#warn'); w.textContent = t; w.classList.toggle('amber', amber); w.hidden = false; warnT = 2; }
function hud() {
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
  else if (sub === 'truck' && W.zoom) {   // взгляд в зенитный прицел: кольца упреждения 100 и 200 км/ч на 840 м/с
    const px = a => Math.tan(a) / Math.tan(camera.fov * _D2R / 2) * SH / 2, r1 = px(27.8 / WEAP.mg.speed), r2 = px(55.6 / WEAP.mg.speed);
    o2.strokeStyle = '#101010dd'; o2.lineWidth = 2.5;
    for (const r of [r1, r2]) { o2.beginPath(); o2.arc(cx, cy, r, 0, 7); o2.stroke(); }
    o2.lineWidth = 1.6; o2.beginPath(); o2.moveTo(cx - r2 - 14, cy); o2.lineTo(cx + r2 + 14, cy); o2.moveTo(cx, cy - r2 - 14); o2.lineTo(cx, cy + r2 + 14); o2.stroke();
    o2.fillStyle = '#ff5a4a'; o2.beginPath(); o2.arc(cx, cy, 2.2, 0, 7); o2.fill();
    o2.fillStyle = '#ffffffb0'; o2.font = '600 10px "JetBrains Mono", monospace'; o2.textAlign = 'left'; o2.fillText('100', cx + r1 * .72 + 3, cy - r1 * .72 - 3); o2.fillText('200 км/ч', cx + r2 * .72 + 3, cy - r2 * .72 - 3); o2.textAlign = 'center';
  }
  else if (!(sub === 'foot' && W.zoom)) { for (const [a, b] of [[[-16, 0], [-6, 0]], [[6, 0], [16, 0]], [[0, 6], [0, 16]]]) { o2.beginPath(); o2.moveTo(cx + a[0], cy + a[1]); o2.lineTo(cx + b[0], cy + b[1]); o2.stroke(); } o2.fillStyle = '#ff5a4a'; o2.fillRect(cx - 1.5, cy - 1.5, 3, 3); }
  else { o2.beginPath(); o2.arc(cx, cy, 3, 0, 7); o2.fillStyle = '#ff5a4a'; o2.fill(); o2.strokeStyle = '#000a'; o2.lineWidth = 60; o2.beginPath(); o2.arc(cx, cy, Math.min(SW, SH) * .42 + 30, 0, 7); o2.stroke(); }
  // радар
  const R = 54, rx = SW - 18 - R, ry = 64 + R;
  o2.fillStyle = '#0d1219cc'; o2.strokeStyle = '#ffffff33'; o2.lineWidth = 1; o2.beginPath(); o2.arc(rx, ry, R, 0, 7); o2.fill(); o2.stroke();
  o2.beginPath(); o2.arc(rx, ry, R / 2, 0, 7); o2.stroke(); o2.beginPath(); o2.moveTo(rx, ry - R); o2.lineTo(rx, ry - R + 8); o2.stroke();
  const camF = camera.getWorldDirection(new V3()), hd = Math.atan2(camF.x, -camF.z), base = truckOrPlayer(), rr = mode === 'plane' ? 8000 : 4000;
  const dot = (p, col, sz) => { const dx = p.x - base.x, dz = p.z - base.z, a = Math.atan2(dx, -dz) - hd, d = Math.min(1, Math.hypot(dx, dz) / rr) * R; o2.fillStyle = col; o2.fillRect(rx + Math.sin(a) * d - sz / 2, ry - Math.cos(a) * d - sz / 2, sz, sz); };
  dot(new V3(0, 0, 0), '#5df08a', 5);
  for (const d of drones) if (!d.dead) dot(d.pos, d.type === 'fpv' ? '#ff5a4a' : '#ffb547', d.type === 'fpv' ? 4 : 5);
  if (mode === 'mog' && sub === 'foot') dot(truck.pos, '#7cc8ff', 5);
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
  else if (sub === 'truck') { $('#wInfo').textContent = W.over ? 'ПЕРЕГРЕВ' : `ствол ${Math.round(W.heat * 100)}% · ${Math.round(Math.abs(truck.v) * 3.6)} км/ч`; $('#wBar').style.width = W.heat * 100 + '%'; $('#wBar').style.background = W.over ? 'var(--red)' : 'var(--amber)'; }
  else { $('#wInfo').textContent = W.reloadT > 0 ? 'перезарядка…' : `${W.ammo} / ${UP.mag}`; $('#wBar').style.width = (W.ammo / UP.mag * 100) + '%'; $('#wBar').style.background = 'var(--amber)'; }
  subButtons();
  const fpvNear = drones.some(d => d.type === 'fpv' && !d.dead && d.pos.distanceTo(truckOrPlayer()) < 250);
  if (fpvNear && warnT <= 0) { $('#warn').textContent = 'FPV рядом!'; $('#warn').classList.remove('amber'); $('#warn').hidden = false; }
  else if (!fpvNear && warnT <= 0) $('#warn').hidden = true;
  if (mode === 'plane' && st.stall && !st.onGround && warnT <= 0) { $('#warn').textContent = 'СВАЛИВАНИЕ'; $('#warn').hidden = false; }
}

// ---------- экраны ----------
const MODES = [
  { id: 'mog', name: 'МОГ на пикапе', text: 'Мобильная огневая группа на окраине Москвы. Крупнокалиберный пулемёт в кузове, АК-74 — если спрыгнуть. Перехватывайте БПЛА на подлёте и отбивайтесь от FPV-дронов.' },
  { id: 'plane', name: 'Перехватчик', text: 'Лёгкий самолёт с курсовыми пулемётами. Взлёт с аэродрома, БПЛА заходят на Москву со всех сторон — догоняйте и сбивайте.' }
];
function renderMenu() {
  $('#modes').replaceChildren(...MODES.map(m => { const b = document.createElement('button'); b.className = 'card';
    b.append(Object.assign(document.createElement('b'), { textContent: m.name }), Object.assign(document.createElement('span'), { textContent: m.text }), Object.assign(document.createElement('span'), { className: 'best', textContent: best[m.id] ? 'Рекорд: ' + best[m.id].toLocaleString('ru-RU') : 'Рекорда пока нет' }));
    b.addEventListener('click', () => startGame(m.id)); return b; }));
}
function pause() { if (state !== 'play') return; state = 'pause'; W.firing = false; show('pause'); $('#pQual').textContent = `Тени ${renderer.shadowMap.enabled ? sun.shadow.mapSize.x + ' px' : 'выключены'}, разрешение ×${pixelRatio}${QUALS[qi].post ? ', свечение и цветокоррекция' : ''}.`; }
function resume() { state = 'play'; show(null); last = performance.now(); }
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
      } else if (sub === 'truck') truckPhysics(dt, clamp(-(joyL.y + ky), -1, 1), clamp(joyL.x + kx, -1, 1));
      else footTick(dt, kx, ky);
      weaponTick(dt); lockTick(dt); waveTick(dt);
    }
    updDrones(dt); updBullets(dt); updMissiles(dt); hudTick(dt);
    qualityT += dt; qualityN++;
    if (qualityT > 5) { const fps = qualityN / qualityT; qualityT = 0; qualityN = 0; if (fps < 26 && qi > 0 && !location.search.includes('keepq')) { qi--; applyQuality(true); flashWarn('Графика снижена для плавности: ' + QUALS[qi].name, true); } }
  }
  updCars(dt); updFx(dt); updColumns(dt);
  flashT -= dt; flashLight.intensity = flashT > 0 ? flashLight.intensity * .85 : 0;
  updCamera(dt); if (night) stars.position.copy(camera.position); updateTreeShadows(camera.position); sunGlow.position.copy(camera.position).addScaledVector(sunDir, 20000);
  const rl = getRunwayLights(); if (rl) rl.visible = Math.hypot(camera.position.x - AIR.x, camera.position.z - AIR.z) < 15000;
  audio.tickVoices();
  if (muzzleFlash.visible) { muzzleLight.position.copy(muzzleFlash.position); muzzleLight.intensity = 60 + Math.random() * 60; } else muzzleLight.intensity = 0;
  renderThermal(); renderFrame(); drawOverlay();
  requestAnimationFrame(loop);
}

// ---------- запуск ----------
(async () => {
  applyQuality(true); setLoad(.05); await tick();
  buildPlane(); buildTruck(); buildAK(); buildDroneModels();
  await buildWorld(); buildCars(); buildNightLights(); buildThermal(); applyTime(); setLoad(.95); await tick();
  // фон меню: пикап у МКАД, вид на город
  mode = 'mog'; sub = 'truck'; truck.pos.set(-8200, 0, 6900); truck.yaw = Math.atan2(8200, 6900); look.yaw = truck.yaw; look.pitch = .12; plane.visible = false; view = 'tp';
  truckPhysics(0, 0, 0); updCamera(.016); view = 'fp';
  $('#load').hidden = true; state = 'menu'; renderMenu(); show('menu'); checkRotate();
  requestAnimationFrame(loop);
  if (location.search.includes('debug')) window.__g = { st, truck, player, look, drones, W, joyL, joyR, input, startGame, spawnUav, spawnFpv, missiles, MSL, get UP() { return UP; }, launchMissile, toggleIgla, toggleNight, get night() { return night; }, thermal, igla, openUpgrade, get qi() { return qi; }, setQ: v => { qi = v; applyQuality(true); }, get composer() { return composer; }, scene, camera, renderer, sun, pickUpgrade, get upPool() { return upPool; }, get state() { return state; }, get sub() { return sub; }, toggleExit, get hp() { return hp; }, get score() { return score; }, setView: v => { view = v; } };
  if ('serviceWorker' in navigator && window.isSecureContext && !window.Capacitor && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
