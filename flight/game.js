import { THREE, V3, clamp, D2R, store, tick, setLoad, rnd, renderer, scene, camera, canvasTex, sunDir, sky, sun, riverDist, RIVER_W, ROADS, AIR, RWY_DIR, RWY_LEN, RWY_YAW, rw, hitBuilding, buildWorld, getRunwayLights } from './world.js';
import { plane, parts, buildPlane, drawInstruments, physics, AC, st, input, setCrashHandler } from './plane.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = s => document.querySelector(s);
const ov = $('#ov'), o2 = ov.getContext('2d');
let SW = innerWidth, SH = innerHeight, pixelRatio = Math.min(devicePixelRatio || 1, 1.5);
const Y = new V3(0, 1, 0);
const fwdOf = yaw => new V3(-Math.sin(yaw), 0, -Math.cos(yaw));

// ---------- общие текстуры и эффекты ----------
const puffTex = canvasTex(64, 64, (x, w) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(.4, '#ffffffaa'); g.addColorStop(1, '#ffffff00'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
const fireTex = canvasTex(64, 64, (x, w) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fffbe0'); g.addColorStop(.25, '#ffcf60'); g.addColorStop(.55, '#ff6a20cc'); g.addColorStop(1, '#40100000'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
const FX = [];
function fx(kind, pos, size, life, vel = null, color = null) {
  const add = kind === 'fire' || kind === 'spark' || kind === 'flash';
  const m = new THREE.SpriteMaterial({ map: add ? fireTex : puffTex, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, color: color ?? (kind === 'smoke' ? 0x4a4a4a : kind === 'dust' ? 0x9a8a70 : 0xffffff), opacity: kind === 'smoke' ? .75 : 1 });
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
}

// ---------- пикап МОГ ----------
const truck = { g: new THREE.Group(), pos: new V3(), yaw: 0, v: 0, steer: 0, wheels: [], gunYawG: null, gunPitchG: null, muzzle: new THREE.Object3D() };
function buildTruck() {
  const g = truck.g; scene.add(g);
  const olive = new THREE.MeshStandardMaterial({ color: 0x59604a, roughness: .7, metalness: .3 }), dark = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: .8 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1a2430, metalness: .9, roughness: .1 }), steel = new THREE.MeshStandardMaterial({ color: 0x26282a, metalness: .3, roughness: .7, envMapIntensity: .25 });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  add(new THREE.BoxGeometry(1.86, .62, 5.3), olive, 0, .78, 0);
  add(new THREE.BoxGeometry(1.8, .82, 2.2), olive, 0, 1.5, -.9);
  add(new THREE.BoxGeometry(1.7, .5, .05), glass, 0, 1.62, -2.01, -.35);
  for (const s of [-1, 1]) { add(new THREE.BoxGeometry(.05, .45, 1.6), glass, s * .91, 1.62, -.9); add(new THREE.BoxGeometry(.08, .45, 2.0), olive, s * .9, 1.32, 1.55); }
  add(new THREE.BoxGeometry(1.86, .45, .08), olive, 0, 1.32, 2.6);
  add(new THREE.BoxGeometry(1.9, .25, .15), steel, 0, .55, -2.68); add(new THREE.BoxGeometry(1.9, .2, .12), steel, 0, .55, 2.68);
  add(new THREE.BoxGeometry(1.6, .12, .03), new THREE.MeshBasicMaterial({ color: 0xfff6d8 }), 0, .9, -2.66);
  const roll = add(new THREE.BoxGeometry(1.7, .06, .06), steel, 0, 2.15, .5); for (const s of [-1, 1]) add(new THREE.BoxGeometry(.06, .65, .06), steel, s * .82, 1.83, .5);
  for (const [x, z] of [[-.9, -1.65], [.9, -1.65], [-.9, 1.6], [.9, 1.6]]) { const w = add(new THREE.CylinderGeometry(.42, .42, .32, 18).rotateZ(Math.PI / 2), dark, x, .42, z); truck.wheels.push(w); }
  // пулемёт на турели в кузове
  const ped = add(new THREE.CylinderGeometry(.07, .1, .75, 10), steel, 0, 1.45, 1.35);
  const yawG = new THREE.Group(); yawG.position.set(0, 1.85, 1.35); g.add(yawG); truck.gunYawG = yawG;
  const pitchG = new THREE.Group(); yawG.add(pitchG); truck.gunPitchG = pitchG;
  add(new THREE.BoxGeometry(.16, .2, .75), steel, 0, 0, -.05, 0, 0, 0, pitchG);
  add(new THREE.CylinderGeometry(.045, .045, 1.25, 10).rotateX(Math.PI / 2), steel, 0, .02, -1.05, 0, 0, 0, pitchG);
  add(new THREE.CylinderGeometry(.07, .07, .2, 10).rotateX(Math.PI / 2), steel, 0, .02, -1.65, 0, 0, 0, pitchG);
  add(new THREE.BoxGeometry(.18, .2, .26), new THREE.MeshStandardMaterial({ color: 0x4a5a3a, roughness: .8 }), .2, -.06, 0, 0, 0, 0, pitchG);
  add(new THREE.BoxGeometry(.5, .26, .03), olive, 0, -.13, -.55, 0, 0, 0, pitchG);
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(.02, .02, .3, 6), steel, s * .14, -.05, .35, Math.PI / 2.6, 0, 0, pitchG);
  truck.muzzle.position.set(0, .02, -1.78); pitchG.add(truck.muzzle);
}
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
  t.wheels.forEach((w, i) => { w.rotation.x -= t.v / .42 * dt; if (i < 2) w.rotation.y = t.steer; });
  if (Math.abs(t.v) > 6 && Math.random() < dt * 10) fx('dust', t.pos.clone().addScaledVector(f, -2.8).setY(.6), 2.2, 1.6, new V3(0, 1, 0));
}

// ---------- оружие ----------
const WEAP = {
  mg: { name: 'ДШК 12,7 мм', rate: 10, speed: 840, spread: .0028, dmg: 2.4, tracerEvery: 2, kick: .006 },
  ak: { name: 'АК-74 5,45 мм', rate: 10, speed: 880, spread: .0042, dmg: 1, mag: 30, reload: 2.4, tracerEvery: 3, kick: .012 },
  air: { name: 'Курсовые пулемёты', rate: 18, speed: 950, spread: .003, dmg: 1.8, tracerEvery: 2, kick: 0 }
};
const W = { cool: 0, heat: 0, over: false, ammo: 30, reloadT: 0, shots: 0, firing: false, zoom: false, recoil: 0 };
const bullets = [];
const tracerMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(.09, .09, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .62, .25).multiplyScalar(4), toneMapped: false }), 300);
tracerMesh.frustumCulled = false; tracerMesh.count = 0; scene.add(tracerMesh);
function shoot(origin, dir, baseVel, w) {
  const d = dir.clone(); d.x += (Math.random() - .5) * w.spread * 2; d.y += (Math.random() - .5) * w.spread * 2; d.z += (Math.random() - .5) * w.spread * 2; d.normalize();
  W.shots++;
  bullets.push({ p: origin.clone(), v: d.multiplyScalar(w.speed).add(baseVel || new V3()), life: 3.2, dmg: w.dmg, tracer: W.shots % w.tracerEvery === 0 });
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
    if (b.tracer && tc < 300) {
      const len = clamp(b.v.length() * .022, 2, 20);
      _m4.compose(b.p.clone().addScaledVector(b.v, -.011), _q.setFromUnitVectors(new V3(0, 0, 1), b.v.clone().normalize()), new V3(1, 1, len)); tracerMesh.setMatrixAt(tc++, _m4);
    }
  }
  tracerMesh.count = tc; tracerMesh.instanceMatrix.needsUpdate = true;
}
const muzzleFlash = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireTex, color: 0xffb070, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); muzzleFlash.visible = false; scene.add(muzzleFlash);

// автомат в руках (вид от первого лица)
const ak = new THREE.Group();
function buildAK() {
  const steel = new THREE.MeshLambertMaterial({ color: 0x1e1f21 }), plum = new THREE.MeshLambertMaterial({ color: 0x4a2219 }), blk = new THREE.MeshLambertMaterial({ color: 0x121314 });
  const add = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; ak.add(m); return m; };
  add(new THREE.BoxGeometry(.05, .07, .32), steel, 0, 0, 0);
  add(new THREE.BoxGeometry(.055, .06, .2), plum, 0, -.005, -.25);
  add(new THREE.CylinderGeometry(.012, .012, .3, 8).rotateX(Math.PI / 2), steel, 0, .015, -.45);
  add(new THREE.CylinderGeometry(.018, .018, .06, 8).rotateX(Math.PI / 2), steel, 0, .015, -.62);
  add(new THREE.BoxGeometry(.035, .03, .2), plum, 0, .045, -.24);
  add(new THREE.BoxGeometry(.04, .2, .07), new THREE.MeshLambertMaterial({ color: 0x6a2e14 }), 0, -.12, -.05, .35);
  add(new THREE.BoxGeometry(.035, .1, .045), blk, 0, -.08, .12, -.25);
  add(new THREE.BoxGeometry(.045, .07, .28), plum, 0, -.03, .3, .08);
  add(new THREE.BoxGeometry(.012, .03, .012), steel, 0, .05, -.6);
  ak.scale.setScalar(.8); ak.position.set(.2, -.22, -.42); ak.rotation.y = -.04; ak.visible = false; camera.add(ak);
}

// ---------- беспилотники ----------
const drones = [];
const UAV_PROTO = new THREE.Group(), FPV_PROTO = new THREE.Group();
function buildDroneModels() {
  const grey = new THREE.MeshStandardMaterial({ color: 0x3d4045, roughness: .6, metalness: .2 }), dark = new THREE.MeshStandardMaterial({ color: 0x1a1b1d, roughness: .7 });
  const wing = new THREE.Shape(); [[0, -1.2], [1.3, 1.15], [1.3, 1.45], [.28, 1.1], [-.28, 1.1], [-1.3, 1.45], [-1.3, 1.15]].forEach(([x, y], i) => i ? wing.lineTo(x, y) : wing.moveTo(x, y));
  const wg = new THREE.ExtrudeGeometry(wing, { depth: .09, bevelEnabled: false }).rotateX(Math.PI / 2);
  const w = new THREE.Mesh(wg, grey); UAV_PROTO.add(w);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(.2, 2.4, 4, 12).rotateX(Math.PI / 2), grey); body.position.set(0, .02, -.1); UAV_PROTO.add(body);
  for (const s of [-1, 1]) { const f = new THREE.Mesh(new THREE.BoxGeometry(.04, .55, .5), grey); f.position.set(s * 1.28, .2, 1.3); UAV_PROTO.add(f); }
  const prop = new THREE.Group(); prop.position.z = 1.55; prop.name = 'prop'; UAV_PROTO.add(prop);
  for (let i = 0; i < 2; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(.07, .8, .02), dark); b.rotation.z = i * Math.PI / 2; prop.add(b); }
  UAV_PROTO.traverse(o => { if (o.isMesh) o.castShadow = true; });
  // FPV квадрокоптер
  const arms = [Math.PI / 4, -Math.PI / 4];
  for (const a of arms) { const arm = new THREE.Mesh(new THREE.BoxGeometry(.035, .02, .52), dark); arm.rotation.y = a; FPV_PROTO.add(arm); }
  FPV_PROTO.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(.1, .06, .16), dark), {}));
  const bat = new THREE.Mesh(new THREE.BoxGeometry(.07, .04, .12), new THREE.MeshStandardMaterial({ color: 0x2a4a9a, roughness: .5 })); bat.position.y = .05; FPV_PROTO.add(bat);
  const war = new THREE.Mesh(new THREE.CylinderGeometry(.035, .045, .3, 10).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x4a5a3a, roughness: .6 })); war.position.set(0, -.06, -.06); FPV_PROTO.add(war);
  for (const [x, z] of [[.18, .18], [-.18, .18], [.18, -.18], [-.18, -.18]]) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, .04, 8), dark); m.position.set(x, .03, z); FPV_PROTO.add(m);
    const pr = new THREE.Mesh(new THREE.CircleGeometry(.09, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x777777, transparent: true, opacity: .35, side: THREE.DoubleSide })); pr.position.set(x, .055, z); FPV_PROTO.add(pr);
  }
  FPV_PROTO.scale.setScalar(1.25);
}
function spawnUav(fast = false) {
  const center = mode === 'mog' ? truckOrPlayer() : new V3(0, 0, 0);
  const target = new V3((Math.random() - .5) * 7000, 0, (Math.random() - .5) * 7000);
  let dir;
  if (mode === 'mog') { dir = center.clone().sub(target).setY(0).normalize(); dir.applyAxisAngle(Y, (Math.random() - .5) * .8); }
  else { const a = Math.random() * Math.PI * 2; dir = new V3(Math.cos(a), 0, Math.sin(a)); }
  const dist = mode === 'mog' ? center.distanceTo(target) + 3500 + Math.random() * 3000 : 9000 + Math.random() * 4000;
  const pos = target.clone().addScaledVector(dir, dist); pos.y = mode === 'mog' ? 70 + Math.random() * 180 : 150 + Math.random() * 450;
  const mesh = UAV_PROTO.clone(); scene.add(mesh); if (fast) mesh.scale.setScalar(1.15);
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
  const me = truckOrPlayer(), dist = me.distanceTo(d.pos), dmg = Math.round(clamp(55 * (1 - dist / 9), 0, 55) * (sub === 'truck' ? .7 : 1));
  if (dmg > 0) { hp -= dmg; hurt = 1; flashWarn(`Попадание FPV: −${dmg}`); hud(); if (hp <= 0) gameOver('Вас поразил FPV-дрон'); }
}

// ---------- игрок пешком ----------
const player = { pos: new V3(), yaw: 0, pitch: 0, bob: 0 };
let look = { yaw: 0, pitch: .15 };

// ---------- режимы и волны ----------
let mode = 'mog', sub = 'truck', state = 'load', view = 'fp';
let wave = 0, queue = [], waveClock = 0, breakT = 0, score = 0, kills = 0, leaks = 0, hp = 100, hurt = 0;
const LEAK_MAX = 10;
const best = JSON.parse(store.get('pvo-best', '{}') || '{}');
function startGame(m) {
  mode = m; sub = 'truck'; wave = 0; queue = []; breakT = 4; score = 0; kills = 0; leaks = 0; hp = 100; W.heat = 0; W.over = false; W.ammo = 30; W.reloadT = 0; W.zoom = false;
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
  if (breakT > 0) { breakT -= dt; if (breakT <= 0) nextWave(); return; }
  waveClock += dt;
  while (queue.length && queue[0].at <= waveClock) { const q = queue.shift(); q.k === 'fpv' ? spawnFpv() : spawnUav(q.k === 'jet'); }
  if (!queue.length && !drones.length && wave > 0) { breakT = 7; banner('Волна отбита', `+${wave * 250} очков`); score += wave * 250; hud(); }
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
  $('#rbtns').style.bottom = pl ? 'calc(env(safe-area-inset-bottom) + min(42vh,160px) + 116px)' : '';
  $('#rbtns').style.right = pl ? 'calc(env(safe-area-inset-right) + 18px)' : '';
  planeButtons(); subButtons();
}
function subButtons() {
  if (mode === 'plane') { $('#wName').textContent = WEAP.air.name; $('#bReload').hidden = true; $('#joyLab').textContent = ''; return; }
  const near = sub === 'foot' && player.pos.distanceTo(truck.pos) < 7;
  $('#bExit').textContent = sub === 'truck' ? 'Спрыгнуть' : near ? 'Сесть в пикап' : 'Пикап далеко';
  $('#bExit').classList.toggle('on', near);
  $('#bReload').hidden = sub !== 'foot';
  $('#wName').textContent = sub === 'truck' ? WEAP.mg.name : WEAP.ak.name;
  $('#joyLab').textContent = sub === 'truck' ? 'Газ ↑ · тормоз ↓ · руль ↔' : 'Ходьба';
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
function reload() { if (sub !== 'foot' || W.reloadT > 0 || W.ammo === WEAP.ak.mag) return; W.reloadT = WEAP.ak.reload; sfx.reload(); }
const keys = new Set();
const KM = { 'ц': 'w', 'ф': 'a', 'ы': 's', 'в': 'd', 'у': 'e', 'к': 'r', 'я': 'z', 'с': 'c', 'з': 'p', 'п': 'g', 'а': 'f', 'и': 'b' };
const keyOf = e => e.key.length === 1 ? (KM[e.key.toLowerCase()] || e.key.toLowerCase()) : e.key;
addEventListener('keydown', e => {
  if (state !== 'play') return; const k = keyOf(e); keys.add(k);
  if (k === ' ') { W.firing = true; e.preventDefault(); }
  if (k === 'e') toggleExit(); if (k === 'r') reload(); if (k === 'z') $('#bAim').click(); if (k === 'c') $('#bView').click(); if (k === 'p' || k === 'Escape') pause();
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
  W.cool -= dt; W.recoil = Math.max(0, W.recoil - dt * 8);
  if (W.reloadT > 0) { W.reloadT -= dt; if (W.reloadT <= 0) W.ammo = WEAP.ak.mag; }
  W.heat = Math.max(0, W.heat - dt * .28); if (W.over && W.heat < .35) W.over = false;
  muzzleFlash.visible = false;
  if (!W.firing || state !== 'play') return;
  if (mode === 'plane') {
    if (st.crashed) return; const w = WEAP.air;
    while (W.cool <= 0) { W.cool += 1 / w.rate;
      const f = new V3(0, 0, -1).applyQuaternion(st.q);
      for (const s of [-1.5, 1.5]) shoot(new V3(s, -.35, -1.6).applyQuaternion(st.q).add(st.pos), f, st.vel, w);
      sfx.gun('air'); }
    muzzleFlash.position.copy(new V3(0, -.3, -5).applyQuaternion(st.q).add(st.pos)); muzzleFlash.scale.setScalar(1.6); muzzleFlash.visible = Math.random() < .7;
    return;
  }
  camera.getWorldDirection(_camF);
  if (sub === 'truck') {
    if (W.over) return; const w = WEAP.mg;
    while (W.cool <= 0) { W.cool += 1 / w.rate; const o = truck.muzzle.getWorldPosition(new V3());
      const aimPt = camera.position.clone().addScaledVector(_camF, 600), dir = aimPt.sub(o).normalize();
      shoot(o, dir, null, w); W.heat += .034; W.recoil = 1; sfx.gun('mg'); if (W.heat >= 1) { W.over = true; flashWarn('Ствол перегрет', true); break; } }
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
    const gunRelYaw = look.yaw - truck.yaw; truck.gunYawG.rotation.y = gunRelYaw; truck.gunPitchG.rotation.x = look.pitch - W.recoil * .01;
    const pivot = truck.gunYawG.getWorldPosition(new V3());
    const dir = new V3(-Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), -Math.cos(look.yaw) * Math.cos(look.pitch));
    if (view === 'fp') camera.position.copy(pivot).add(new V3(0, .36, 0)).addScaledVector(dir, -.35);
    else camera.position.copy(pivot).add(new V3(0, 2.4, 0)).addScaledVector(dir, -9);
    camera.position.x += (Math.random() - .5) * W.recoil * .02; camera.position.y += (Math.random() - .5) * W.recoil * .02;
    camera.lookAt(camera.position.clone().add(dir));
  } else {
    camera.fov += (zoomFov - camera.fov) * Math.min(1, dt * 10);
    const dir = new V3(-Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), -Math.cos(look.yaw) * Math.cos(look.pitch));
    camera.position.copy(player.pos).setY(1.65 + Math.sin(player.bob) * .035);
    if (view === 'tp') camera.position.addScaledVector(dir, -3.5).add(new V3(0, .6, 0));
    camera.lookAt(camera.position.clone().add(dir));
    ak.position.set(W.zoom ? 0 : .2, W.zoom ? -.1 : -.22 + Math.sin(player.bob * 2) * .006, -.42 + W.recoil * .025); ak.rotation.y = W.zoom ? 0 : -.04;
    ak.rotation.x = W.recoil * .04; ak.visible = view === 'fp';
  }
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
  if (mv.lengthSq() > .01) player.bob += dt * 9;
}

// ---------- звук ----------
const audio = { ctx: null, master: null, muted: store.get('pvo-mute', '0') === '1', noise: null, voices: [], eng: null,
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    const c = this.ctx; this.master = c.createGain(); const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(c.destination); this.applyMute();
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; this.noise = buf;
    const mkVoice = (type, f0) => { const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter(), am = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
      o.type = 'sawtooth'; o2.type = type === 'fpv' ? 'square' : 'sawtooth'; o.frequency.value = f0; o2.frequency.value = f0 * (type === 'fpv' ? 2.01 : 1.5);
      lp.type = type === 'fpv' ? 'bandpass' : 'lowpass'; lp.frequency.value = type === 'fpv' ? 1400 : 700; lp.Q.value = type === 'fpv' ? .8 : 1;
      lfo.frequency.value = type === 'fpv' ? 7 : 28; lg.gain.value = .5; am.gain.value = .5; lfo.connect(lg); lg.connect(am.gain);
      o.connect(lp); o2.connect(lp); lp.connect(am); am.connect(g); g.gain.value = 0; g.connect(this.master); o.start(); o2.start(); lfo.start();
      return { type, o, o2, g, f0, ratio: type === 'fpv' ? 2.01 : 1.5 }; };
    for (let i = 0; i < 3; i++) this.voices.push(mkVoice('uav', 105 + i * 7)); for (let i = 0; i < 2; i++) this.voices.push(mkVoice('fpv', 330 + i * 30));
    const eo = c.createOscillator(), eo2 = c.createOscillator(), eg = c.createGain(), el = c.createBiquadFilter(); eo.type = 'sawtooth'; eo2.type = 'square'; el.type = 'lowpass'; el.frequency.value = 400;
    eo.connect(el); eo2.connect(el); el.connect(eg); eg.gain.value = 0; eg.connect(this.master); eo.start(); eo2.start(); this.eng = { eo, eo2, eg, el };
  },
  applyMute() { if (this.master) this.master.gain.value = this.muted ? 0 : .8; store.set('pvo-mute', this.muted ? '1' : '0'); },
  tickVoices() {
    if (!this.ctx) return; const t = this.ctx.currentTime, me = camera.position;
    for (const type of ['uav', 'fpv']) {
      const vs = this.voices.filter(v => v.type === type), ds = drones.filter(d => d.type === type && !d.dead && (type === 'fpv' || d.state === 'fly')).sort((a, b) => a.pos.distanceToSquared(me) - b.pos.distanceToSquared(me));
      vs.forEach((v, i) => {
        const d = ds[i]; if (!d || state !== 'play') { v.g.gain.setTargetAtTime(0, t, .2); return; }
        const dist = d.pos.distanceTo(me), rv = d.vel.dot(me.clone().sub(d.pos).normalize()), dop = clamp(340 / (340 - rv), .7, 1.4);
        const f = v.f0 * dop * (type === 'fpv' ? 1 + clamp(d.vel.length() / 60, 0, .5) : 1);
        v.o.frequency.setTargetAtTime(f, t, .1); v.o2.frequency.setTargetAtTime(f * v.ratio, t, .1);
        v.g.gain.setTargetAtTime(clamp((type === 'fpv' ? 60 : 160) / (dist + 40), 0, type === 'fpv' ? .5 : .35), t, .15);
      });
    }
    const e = this.eng; if (!e) return; let ef = 0, eg = 0;
    if (state === 'play' && mode === 'mog' && sub === 'truck') { ef = 38 + Math.abs(truck.v) * 3.2 + Math.abs(joyL.y) * 20; eg = .09; }
    else if (state === 'play' && sub === 'foot' && mode === 'mog') { ef = 30; eg = Math.max(0, .05 - player.pos.distanceTo(truck.pos) * .002); }
    else if (state === 'play' && mode === 'plane' && !st.crashed) { ef = 45 + st.thr * 75 + st.vel.length() * .12; eg = .06 + st.thr * .08; }
    e.eo.frequency.setTargetAtTime(ef, t, .15); e.eo2.frequency.setTargetAtTime(ef * 2, t, .15); e.eg.gain.setTargetAtTime(eg, t, .2); e.el.frequency.setTargetAtTime(250 + ef * 6, t, .2);
  }
};
const sfx = {
  burst(gain, lp, dur, rate = 1, delay = 0, thump = 0) {
    const c = audio.ctx; if (!c) return; const t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = audio.noise; s.playbackRate.value = rate; f.type = 'lowpass'; f.frequency.setValueAtTime(lp, t); f.frequency.exponentialRampToValueAtTime(Math.max(80, lp * .2), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0005, t + dur); s.connect(f); f.connect(g); g.connect(audio.master); s.start(t, Math.random()); s.stop(t + dur + .05);
    if (thump) { const o = c.createOscillator(), og = c.createGain(); o.frequency.setValueAtTime(thump, t); o.frequency.exponentialRampToValueAtTime(thump * .4, t + dur * .8); og.gain.setValueAtTime(gain * .9, t); og.gain.exponentialRampToValueAtTime(.0005, t + dur); o.connect(og); og.connect(audio.master); o.start(t); o.stop(t + dur + .05); }
  },
  gun(kind) { if (kind === 'mg') this.burst(.9, 2200, .22, .85, 0, 75); else if (kind === 'ak') this.burst(.75, 3600, .13, 1.1, 0, 120); else this.burst(.45, 2600, .1, 1, 0, 90); },
  boom(pos, big = 1) { const d = pos.distanceTo(camera.position); const g = clamp(1.4 * big * 300 / (d + 300), .02, 1.4); this.burst(g, clamp(1800 * 300 / (d + 300), 200, 1800), .9 + big * .6, .6, Math.min(3, d / 340), 55); },
  tick() { const c = audio.ctx; if (!c) return; const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 1900; o.type = 'square'; g.gain.setValueAtTime(.05, c.currentTime); g.gain.exponentialRampToValueAtTime(.0005, c.currentTime + .05); o.connect(g); g.connect(audio.master); o.start(); o.stop(c.currentTime + .06); },
  click() { this.burst(.25, 5000, .03, 2); },
  reload() { this.burst(.35, 4000, .05, 2); this.burst(.3, 3000, .06, 1.6, .9); this.burst(.4, 4500, .05, 2.2, 1.9); },
  jump() { this.burst(.35, 900, .2, .8); },
  thud() { this.burst(.7, 600, .35, .6, 0, 50); },
  siren() {
    const c = audio.ctx; if (!c) return; const t = c.currentTime;
    for (const det of [0, 3]) { const o = c.createOscillator(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
      o.type = 'sawtooth'; o.frequency.value = 420 + det; lfo.frequency.value = .22; lg.gain.value = 240; lfo.connect(lg); lg.connect(o.frequency);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.06, t + 1.2); g.gain.setValueAtTime(.06, t + 5); g.gain.linearRampToValueAtTime(0, t + 7.5);
      o.connect(lp); lp.connect(g); g.connect(audio.master); o.start(t); lfo.start(t); o.stop(t + 7.6); lfo.stop(t + 7.6); }
  }
};

// ---------- HUD и разметка целей ----------
const screens = ['menu', 'pause', 'over'];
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
  const me = camera.position, range = mode === 'plane' ? 7000 : 3500;
  // метки целей
  o2.lineWidth = 2; o2.font = '700 11px "JetBrains Mono", monospace'; o2.textAlign = 'center';
  let nearest = null, nd = 1e9;
  for (const d of drones) {
    if (d.dead) continue; const dist = d.pos.distanceTo(me); if (dist > range) continue;
    const s = proj(d.pos), col = d.type === 'fpv' ? '#ff5a4a' : d.state === 'fall' ? '#8a8a8a' : '#ffb547';
    if (s.front && s.x > -20 && s.x < SW + 20 && s.y > -20 && s.y < SH + 20) {
      const r = clamp(900 / dist, 7, 18);
      o2.strokeStyle = col; o2.beginPath(); o2.moveTo(s.x, s.y - r); o2.lineTo(s.x + r, s.y); o2.lineTo(s.x, s.y + r); o2.lineTo(s.x - r, s.y); o2.closePath(); o2.stroke();
      o2.fillStyle = col; o2.fillText(dist > 1000 ? (dist / 1000).toFixed(1) + 'км' : Math.round(dist) + 'м', s.x, s.y + r + 12);
    } else if (d.state === 'fly') {
      const ang = Math.atan2(s.y - SH / 2, s.x - SW / 2) + (s.front ? 0 : Math.PI), ex = SW / 2 + Math.cos(ang) * (SW / 2 - 40), ey = SH / 2 + Math.sin(ang) * (SH / 2 - 40);
      o2.fillStyle = col; o2.save(); o2.translate(clamp(ex, 30, SW - 30), clamp(ey, 60, SH - 30)); o2.rotate(ang); o2.beginPath(); o2.moveTo(12, 0); o2.lineTo(-6, -8); o2.lineTo(-6, 8); o2.fill(); o2.restore();
    }
    if (d.state === 'fly' && s.front && dist < nd) { nd = dist; nearest = d; }
  }
  // упреждение для ближайшей цели
  if (nearest && nd < 1800) {
    const w = mode === 'plane' ? WEAP.air : sub === 'truck' ? WEAP.mg : WEAP.ak, tt = nd / w.speed;
    const lead = nearest.pos.clone().addScaledVector(nearest.vel, tt); lead.y += .5 * 9.81 * tt * tt * (mode === 'plane' ? .5 : 1);
    const s = proj(lead); if (s.front) { o2.strokeStyle = '#5df08a'; o2.lineWidth = 2; o2.beginPath(); o2.arc(s.x, s.y, 7, 0, 7); o2.stroke(); o2.beginPath(); o2.moveTo(s.x, s.y); const s2 = proj(nearest.pos); o2.lineTo(s2.x, s2.y); o2.globalAlpha = .4; o2.stroke(); o2.globalAlpha = 1; }
  }
  // прицел
  o2.strokeStyle = '#ffffffdd'; o2.lineWidth = 2;
  let cx = SW / 2, cy = SH / 2;
  if (mode === 'plane') { const p = proj(st.pos.clone().add(new V3(0, 0, -600).applyQuaternion(st.q))); cx = p.x; cy = p.y; o2.beginPath(); o2.arc(cx, cy, 16, 0, 7); o2.stroke(); o2.beginPath(); o2.arc(cx, cy, 2, 0, 7); o2.fillStyle = '#fff'; o2.fill(); }
  else if (!(sub === 'foot' && W.zoom)) { for (const [a, b] of [[[-16, 0], [-6, 0]], [[6, 0], [16, 0]], [[0, 6], [0, 16]]]) { o2.beginPath(); o2.moveTo(cx + a[0], cy + a[1]); o2.lineTo(cx + b[0], cy + b[1]); o2.stroke(); } o2.fillStyle = '#ff5a4a'; o2.fillRect(cx - 1.5, cy - 1.5, 3, 3); }
  else { o2.beginPath(); o2.arc(cx, cy, 3, 0, 7); o2.fillStyle = '#ff5a4a'; o2.fill(); o2.strokeStyle = '#000a'; o2.lineWidth = 60; o2.beginPath(); o2.arc(cx, cy, Math.min(SW, SH) * .42 + 30, 0, 7); o2.stroke(); }
  // радар
  const R = 54, rx = 18 + R + (parseFloat(getComputedStyle(document.body).paddingLeft) || 0), ry = 64 + R;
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
  else if (sub === 'truck') { $('#wInfo').textContent = W.over ? 'ПЕРЕГРЕВ' : `ствол ${Math.round(W.heat * 100)}% · ${Math.round(Math.abs(truck.v) * 3.6)} км/ч`; $('#wBar').style.width = W.heat * 100 + '%'; $('#wBar').style.background = W.over ? 'var(--red)' : 'var(--amber)'; }
  else { $('#wInfo').textContent = W.reloadT > 0 ? 'перезарядка…' : `${W.ammo} / ${WEAP.ak.mag}`; $('#wBar').style.width = (W.ammo / WEAP.ak.mag * 100) + '%'; $('#wBar').style.background = 'var(--amber)'; }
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
function pause() { if (state !== 'play') return; state = 'pause'; W.firing = false; show('pause'); $('#pQual').textContent = `Графика: ${renderer.shadowMap.enabled ? 'тени включены' : 'тени выключены для скорости'}, разрешение ×${pixelRatio}.`; }
function resume() { state = 'play'; show(null); last = performance.now(); }
$('#pResume').addEventListener('click', resume);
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
      weaponTick(dt); waveTick(dt);
    }
    updDrones(dt); updBullets(dt); hudTick(dt);
    qualityT += dt; qualityN++;
    if (qualityT > 4) { const fps = qualityN / qualityT; qualityT = 0; qualityN = 0; if (fps < 28 && renderer.shadowMap.enabled) { renderer.shadowMap.enabled = false; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); } else if (fps < 28 && pixelRatio > 1) { pixelRatio = 1; resize(); } }
  }
  updCars(dt); updFx(dt); updColumns(dt);
  flashT -= dt; flashLight.intensity = flashT > 0 ? flashLight.intensity * .85 : 0;
  updCamera(dt);
  const rl = getRunwayLights(); if (rl) rl.visible = Math.hypot(camera.position.x - AIR.x, camera.position.z - AIR.z) < 15000;
  audio.tickVoices();
  renderer.render(scene, camera); drawOverlay();
  requestAnimationFrame(loop);
}

// ---------- запуск ----------
(async () => {
  resize(); setLoad(.05); await tick();
  buildPlane(); buildTruck(); buildAK(); buildDroneModels();
  await buildWorld(); buildCars(); setLoad(.95); await tick();
  // фон меню: пикап у МКАД, вид на город
  mode = 'mog'; sub = 'truck'; truck.pos.set(-8200, 0, 6900); truck.yaw = Math.atan2(8200, 6900); look.yaw = truck.yaw; look.pitch = .12; plane.visible = false; view = 'tp';
  truckPhysics(0, 0, 0); updCamera(.016); view = 'fp';
  $('#load').hidden = true; state = 'menu'; renderMenu(); show('menu'); checkRotate();
  requestAnimationFrame(loop);
  if (location.search.includes('debug')) window.__g = { st, truck, player, look, drones, W, joyL, joyR, input, startGame, spawnUav, spawnFpv, get state() { return state; }, get sub() { return sub; }, toggleExit, get hp() { return hp; }, get score() { return score; }, setView: v => { view = v; } };
  if ('serviceWorker' in navigator && window.isSecureContext && !window.Capacitor && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
