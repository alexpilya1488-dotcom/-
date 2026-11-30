// техника режима «Десант»: транспортный самолёт, парашют, вертолёт
import * as THREE from 'three';
import { scene, V3, clamp, tex, pbr, triMat } from './core.js';
import { LZ, hAt } from './world.js';

const std = (color, r = .6, m = .2) => new THREE.MeshStandardMaterial({ color, roughness: r, metalness: m });
const add = (par, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; o.receiveShadow = true; par.add(o); return o; };

// ---------- транспортный самолёт (четыре турбовинтовых двигателя, грузовая рампа) ----------
export const PLANE = { g: new THREE.Group(), props: [], ramp: null, lamp: null, lampR: null, lampG: null, seats: [], pos: new V3(-2500, 900, -150), vel: new V3(78, 0, 0), t: 0 };
export function buildPlane() {
  const g = PLANE.g, skin = std(0x5d6650, .55, .35), belly = std(0x7d8478, .6, .3), dark = std(0x23262a, .5, .5), glass = std(0x101820, .1, .7), inner = new THREE.MeshStandardMaterial({ color: 0x5a6152, roughness: .8, metalness: .2, side: THREE.BackSide });
  // фюзеляж вдоль −z (нос впереди), длина 36 м, радиус 2.4
  const R = 2.4, L = 30;
  add(g, new THREE.CylinderGeometry(R, R, L, 28, 1, true).rotateX(Math.PI / 2), skin);
  add(g, new THREE.CylinderGeometry(R - .08, R - .08, L, 28, 1, true).rotateX(Math.PI / 2), inner);   // грузовой отсек изнутри
  const nose = add(g, new THREE.SphereGeometry(R, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 1, 1.8), skin, 0, 0, -L / 2);
  add(g, new THREE.BoxGeometry(2.2, .8, 1.2), glass, 0, 1.25, -L / 2 - 2.6, -.5, 0, 0);
  const tailC = add(g, new THREE.CylinderGeometry(R, .7, 9, 28, 1, true).rotateX(Math.PI / 2), skin, 0, .9, L / 2 + 4.5); tailC.scale.y = .85;
  add(g, new THREE.BoxGeometry(.4, 7.5, 5.5), skin, 0, 5.2, L / 2 + 6.5, -.35, 0, 0);   // киль
  add(g, new THREE.BoxGeometry(16, .3, 3.6), skin, 0, 2.6, L / 2 + 7.6);   // стабилизатор
  // крыло высокоплан, 40 м, четыре мотогондолы с винтами
  add(g, new THREE.BoxGeometry(42, .55, 4.8), skin, 0, R - .1, -2.5);
  for (const x of [-13, -6.5, 6.5, 13]) { add(g, new THREE.CylinderGeometry(.75, .65, 5.2, 14).rotateX(Math.PI / 2), skin, x, R - .7, -4.6);
    const hub = new THREE.Group(); hub.position.set(x, R - .7, -7.3); g.add(hub); add(hub, new THREE.ConeGeometry(.4, .8, 12).rotateX(-Math.PI / 2), dark, 0, 0, -.3);
    for (let b = 0; b < 4; b++) add(hub, new THREE.BoxGeometry(.28, 2.2, .06), dark, Math.cos(b * Math.PI / 2) * 1.1, Math.sin(b * Math.PI / 2) * 1.1, 0, 0, 0, b * Math.PI / 2 + Math.PI / 2);
    const disc = add(hub, new THREE.CircleGeometry(2.3, 32), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: .18, side: THREE.DoubleSide, depthWrite: false })); disc.castShadow = false; PLANE.props.push(hub); }
  // пол отсека, скамьи, лампы, рампа
  add(g, new THREE.BoxGeometry(3.4, .12, L), triMat('painted_metal_shutter', .5, { metal: .5, color: 0x7a7e70 }), 0, -1.45, 0);
  for (const s of [-1, 1]) { add(g, new THREE.BoxGeometry(.45, .08, L - 6), std(0x4a3a2a, .8, 0), s * 1.75, -.85, -1); add(g, new THREE.BoxGeometry(.06, .9, L - 6), std(0x30342c, .8, .3), s * 2.05, -.4, -1); }
  for (let z = -L / 2 + 2; z < L / 2; z += 1.6) { const rib = add(g, new THREE.TorusGeometry(R - .12, .05, 6, 28, Math.PI * 1.25).rotateZ(-Math.PI * .125 + Math.PI / 2 - Math.PI * .5), std(0x3c4236, .7, .4), 0, 0, z); rib.rotation.z = -Math.PI * .125; }
  for (let i = 0; i < 6; i++) { const l = new THREE.Mesh(new THREE.BoxGeometry(.5, .05, .25), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xff4a30, emissiveIntensity: 2 })); l.position.set(0, R - .2, -L / 2 + 3 + i * 4.6); g.add(l); (PLANE.cabinLamps = PLANE.cabinLamps || []).push(l); }
  PLANE.lamp = new THREE.PointLight(0xff3020, 6, 18, 1.5); PLANE.lamp.position.set(0, 1.4, 2); g.add(PLANE.lamp);
  const jl = new THREE.Group(); jl.position.set(1.9, .8, L / 2 - 1.5); g.add(jl); PLANE.lampR = add(jl, new THREE.SphereGeometry(.1, 10, 8), new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff2010, emissiveIntensity: 3 }), 0, .15, 0); PLANE.lampG = add(jl, new THREE.SphereGeometry(.1, 10, 8), new THREE.MeshStandardMaterial({ color: 0x002000, emissive: 0x20ff40, emissiveIntensity: 0 }), 0, -.15, 0);
  const ramp = new THREE.Group(); ramp.position.set(0, -1.45, L / 2); g.add(ramp); add(ramp, new THREE.BoxGeometry(3.4, .15, 5), triMat('painted_metal_shutter', .5, { metal: .5, color: 0x6a6e62 }), 0, 0, 2.5); PLANE.ramp = ramp; ramp.rotation.x = -.95;
  const door = add(g, new THREE.BoxGeometry(4.2, .1, 4), skin, 0, 1.4, L / 2 + 2, .95, 0, 0); PLANE.door = door;
  // места десантников на скамьях (левый борт)
  for (let i = 0; i < 4; i++) PLANE.seats.push(new V3(i % 2 ? 1.58 : -1.58, -1.4, -2 + Math.floor(i / 2) * 2.4 + (i % 2) * .8));
  g.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
  scene.add(g);
}
export function planeTick(dt) {
  PLANE.t += dt; PLANE.pos.addScaledVector(PLANE.vel, dt); PLANE.g.position.copy(PLANE.pos); PLANE.g.rotation.set(0, -Math.PI / 2, Math.sin(PLANE.t * .35) * .004); PLANE.g.updateMatrixWorld(true);   // курс на восток (+x), плавно
  for (const p of PLANE.props) p.rotation.z += dt * 38;
  const open = clamp((PLANE.t - 18) / 6, 0, 1); PLANE.ramp.rotation.x = -.95 + open * 1.05; PLANE.door.rotation.x = .95 - open * .8; PLANE.door.position.y = 1.4 + open * .6;
  const green = PLANE.t >= 30; PLANE.lampR.material.emissiveIntensity = green ? 0 : (Math.sin(PLANE.t * 6) > 0 || PLANE.t < 24 ? 3 : .3); PLANE.lampG.material.emissiveIntensity = green ? 4 : 0;
  PLANE.lamp.color.setHex(green ? 0x30ff50 : 0xff3020); for (const l of PLANE.cabinLamps) l.material.emissive.setHex(green ? 0x40ff60 : 0xff4a30);
}
export const toPlane = v => v.clone().applyMatrix4(PLANE.g.matrixWorld);

// ---------- парашют-крыло ----------
export function buildChute() {
  const g = new THREE.Group(), cloth = new THREE.MeshStandardMaterial({ map: tex('terlenka_diff', 3), color: 0x6a7250, roughness: .9, side: THREE.DoubleSide }), N = 9, span = 7.2, chord = 2.6;
  const cells = []; for (let i = 0; i < N; i++) { const a = (i / (N - 1) - .5) * 1.25, x = Math.sin(a) * span / 2 / Math.sin(.625), y = Math.cos(a) * span / 2 / Math.sin(.625) - span / 2 / Math.tan(.625);
    const c = add(g, new THREE.BoxGeometry(span / N + .02, .38, chord), cloth, x, 6.2 + y, 0, 0, 0, -a); cells.push(c); }
  const pts = []; for (const c of cells) for (const z of [-chord / 2 + .2, chord / 2 - .3]) { pts.push(c.position.x, c.position.y - .2, z, 0, 1.6, 0); }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x222222, transparent: true, opacity: .7 })));
  g.userData.cells = cells; return g;
}

// ---------- вертолёт (транспортный, пятилопастный несущий винт) ----------
export const HELI = { g: new THREE.Group(), rotor: null, tail: null, pos: new V3(), vel: new V3(), yaw: 0, pitch: 0, roll: 0, rpm: .35, on: false, door: new V3() };
export function buildHeli() {
  const g = HELI.g, skin = std(0x56603e, .6, .3), belly = std(0x8a9080, .6, .3), dark = std(0x1d1f22, .5, .5), glass = new THREE.MeshPhysicalMaterial({ color: 0x1a2630, roughness: .05, metalness: .2, transmission: 0, clearcoat: 1 });
  const body = new THREE.Group(); g.add(body);
  // фюзеляж: тело вращения вдоль z
  const prof = [[0, -9.5], [.9, -9.2], [1.35, -8.4], [1.55, -7], [1.6, -4], [1.6, 1.5], [1.4, 3.5], [.9, 5], [.5, 6.2], [.35, 7]].map(([r, z]) => new THREE.Vector2(r, z));
  const lathe = new THREE.LatheGeometry(prof, 28).rotateX(Math.PI / 2); lathe.scale(1, 1.15, -1); add(body, lathe, skin, 0, 1.9, 0);
  add(body, new THREE.BoxGeometry(2.9, 1, 9), belly, 0, .85, -2);
  add(body, new THREE.SphereGeometry(1.36, 24, 14, 0, Math.PI * 2, 0, Math.PI * .5).rotateX(-Math.PI * .5).scale(1, 1, 1.25), glass, 0, 2.15, -8.6);
  add(body, new THREE.CylinderGeometry(.5, .28, 10.5, 14).rotateX(Math.PI / 2), skin, 0, 2.6, 11.5);   // хвостовая балка
  add(body, new THREE.BoxGeometry(.25, 2.8, 1.6), skin, 0, 3.6, 16.4, -.35, 0, 0);   // киль
  add(body, new THREE.BoxGeometry(3.4, .12, .9), skin, 0, 2.4, 14.2);
  add(body, new THREE.BoxGeometry(2.6, .9, 3.5), skin, 0, 3.9, -4.2);   // двигатели над кабиной
  for (const s of [-1, 1]) { add(body, new THREE.CylinderGeometry(.65, .65, 4, 16).rotateX(Math.PI / 2), skin, s * 1.95, 1.2, -1); add(body, new THREE.CylinderGeometry(.5, .2, .8, 12).rotateX(Math.PI / 2), dark, s * .9, 4, -6.1);   // топливные баки, воздухозаборники
    add(body, new THREE.CylinderGeometry(.38, .38, .3, 14).rotateZ(Math.PI / 2), dark, s * 1.7, .38, -1.8); add(body, new THREE.CylinderGeometry(.05, .05, 1.2, 6), dark, s * 1.5, .8, -1.8); }
  add(body, new THREE.CylinderGeometry(.3, .3, .25, 12).rotateZ(Math.PI / 2), dark, 0, .3, -7.5);
  for (let i = 0; i < 5; i++) add(body, new THREE.CircleGeometry(.32, 16), glass, -1.62, 2.1, -4.5 + i * 1.2, 0, -Math.PI / 2, 0);   // иллюминаторы
  add(body, new THREE.BoxGeometry(.06, 1.7, 1.3), dark, 1.62, 1.6, -3.6);   // сдвижная дверь
  HELI.door.set(2.2, 0, -3.6);
  // несущий винт
  const rotor = new THREE.Group(); rotor.position.set(0, 4.8, -3.8); g.add(rotor); add(rotor, new THREE.CylinderGeometry(.35, .45, .6, 12), dark);
  for (let b = 0; b < 5; b++) { const bl = add(rotor, new THREE.BoxGeometry(.5, .07, 10.2), dark, 0, .25, 0); bl.geometry.translate(0, 0, 5.4); bl.rotation.y = b / 5 * Math.PI * 2; bl.rotation.z = .02; }
  const disc = add(rotor, new THREE.CircleGeometry(15.6, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: .0, depthWrite: false, side: THREE.DoubleSide }), 0, .25, 0); disc.castShadow = false; HELI.disc = disc;
  HELI.rotor = rotor;
  const tail = new THREE.Group(); tail.position.set(.35, 4.2, 16.6); g.add(tail); for (let b = 0; b < 3; b++) { const bl = add(tail, new THREE.BoxGeometry(.06, 1.7, .22), dark, 0, 0, 0); bl.geometry.translate(0, .85, 0); bl.rotation.x = b / 3 * Math.PI * 2; } HELI.tail = tail;
  HELI.pos.set(LZ.x, hAt(LZ.x, LZ.z) + .05, LZ.z); HELI.yaw = .7; g.position.copy(HELI.pos); g.rotation.y = HELI.yaw; scene.add(g);
}
// AH-64E Apache (модель Jeyhun1985, CC BY 4.0): нормировка по диаметру винта 14,6 м, нос к −z, лопасти — на свои оси
const MAIN_P = ['mesh_639_', 'mesh_640_', 'mesh_647_', 'mesh_658_'], TAIL_P = ['mesh_449_', 'mesh_494_', 'mesh_556_', 'mesh_577_'];
export function useApache(gltf) {
  const g = HELI.g; for (const ch of [...g.children]) g.remove(ch); g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.updateMatrixWorld(true);
  const src = gltf.scene, mount = new THREE.Group(); mount.add(src); g.add(mount); src.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(src), size = bb.getSize(new V3()), ctr = bb.getCenter(new V3()), s = 14.6 / size.z;
  src.position.copy(ctr).negate(); mount.scale.setScalar(s); mount.rotation.y = -Math.PI / 2; mount.position.y = size.y * s / 2 - .05; g.updateMatrixWorld(true);
  const main = [], tail = []; src.traverse(o => { if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true; if (MAIN_P.some(p => o.name.startsWith(p))) main.push(o); else if (TAIL_P.some(p => o.name.startsWith(p))) tail.push(o); });
  const hub = list => { const b = new THREE.Box3(); for (const m of list) b.expandByObject(m); return g.worldToLocal(b.getCenter(new V3())); };
  if (main.length === 4) { const r = new THREE.Group(); r.position.copy(hub(main)); g.add(r); for (const m of main) r.attach(m); HELI.rotor = r; } else HELI.rotor = new THREE.Group();
  if (tail.length === 4) { const r = new THREE.Group(); r.position.copy(hub(tail)); g.add(r); for (const m of tail) r.attach(m); HELI.tail = r; } else HELI.tail = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(7.3, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })); disc.position.copy(HELI.rotor.position); g.add(disc); HELI.disc = disc;
  const full = new THREE.Box3().setFromObject(mount); full.applyMatrix4(new THREE.Matrix4().copy(g.matrixWorld).invert());
  HELI.gun = new V3(0, full.min.y + .55, full.min.z + (full.max.z - full.min.z) * .2); HELI.door.set(2.4, 0, full.min.z + (full.max.z - full.min.z) * .3); HELI.apache = true;
  g.position.copy(HELI.pos); g.rotation.y = HELI.yaw;
}
export function heliTick(dt) {
  HELI.rotor.rotation.y += dt * (6 + HELI.rpm * 24); HELI.tail.rotation.x += dt * (20 + HELI.rpm * 60); HELI.disc.material.opacity = clamp((HELI.rpm - .3) * .14, 0, .1);
  HELI.g.position.copy(HELI.pos); HELI.g.rotation.set(HELI.pitch, HELI.yaw, HELI.roll, 'YXZ');
}
