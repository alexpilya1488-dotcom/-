// персонажи режима «Десант»: модели, одежда, оружие, анимации, отряд, охрана, бой
import * as THREE from 'three';
import * as SU from 'three/addons/utils/SkeletonUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { scene, camera, V3, clamp, R2, A, audio, pick, fx, boom } from './core.js';
import { collide, groundAt, rayCols, colsNear, hAt, tunFloor, PR, BLK, CELL, cells, guardPosts, inPrison, breach } from './world.js';

// ---------- клипы: целиком, только ноги (_L), только торс и руки (_U) ----------
export const CL = {};
const LOWER = /^(root|pelvis|thigh|calf|foot|ball)/;
export function prepClips() {
  for (const c of A.anims.animations) {
    CL[c.name] = c;
    CL[c.name + '_L'] = new THREE.AnimationClip(c.name + '_L', c.duration, c.tracks.filter(t => LOWER.test(t.name.split('.')[0])));
    CL[c.name + '_U'] = new THREE.AnimationClip(c.name + '_U', c.duration, c.tracks.filter(t => !LOWER.test(t.name.split('.')[0])));
  }
  // оружие: нормализовать материалы и масштаб
  const fixGun = (g, len) => { const b = new THREE.Box3().setFromObject(g.scene), sz = b.getSize(new V3()), s = len / Math.max(sz.x, sz.z); g.scene.scale.setScalar(s); g.scene.traverse(o => { if (!o.isMesh) return; const n = (o.material.name || '').toLowerCase();
    o.material = new THREE.MeshStandardMaterial({ color: n.includes('wood') ? (n.includes('dark') ? 0x3a2416 : 0x6a3c20) : n.includes('light') ? 0x55585c : n.includes('green') ? 0x3a4430 : n.includes('glass') ? 0x101820 : 0x1c1e20, roughness: n.includes('wood') ? .7 : .42, metalness: n.includes('wood') ? 0 : .75 }); o.castShadow = true; }); };
  A.ak = { scene: buildAK74() }; A.pistol = { scene: buildPB() };
  A.shovel.scene.scale.setScalar(1.35); A.shovel.scene.traverse(o => { if (o.isMesh) o.castShadow = true; });
}

// ---------- оружие из скруглённых деталей ----------
const gm = { steel: new THREE.MeshStandardMaterial({ color: 0x2a2c2e, metalness: .85, roughness: .38 }), black: new THREE.MeshStandardMaterial({ color: 0x141516, metalness: .1, roughness: .62 }), park: new THREE.MeshStandardMaterial({ color: 0x1d1f20, metalness: .6, roughness: .5 }) };
export function buildAK74() {
  const g = new THREE.Group(), R = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 3, r), add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; g.add(o); return o; };
  add(R(.34, .062, .042, .012), gm.park, .13, .045, 0);   // ствольная коробка
  add(R(.3, .028, .04, .013), gm.park, .14, .085, 0);    // крышка
  add(R(.05, .012, .03, .004), gm.steel, .02, .099, 0); add(R(.025, .02, .012, .004), gm.steel, .24, .09, 0);   // прицельная планка
  add(R(.22, .052, .05, .016), gm.black, .41, .04, 0); add(R(.2, .03, .036, .012), gm.black, .41, .083, 0);   // цевьё и накладка газовой трубки
  add(new THREE.CylinderGeometry(.0105, .0105, .27, 14).rotateZ(Math.PI / 2), gm.steel, .58, .042, 0);   // ствол
  add(new THREE.CylinderGeometry(.008, .008, .18, 10).rotateZ(Math.PI / 2), gm.steel, .47, .072, 0);   // газовая трубка
  add(R(.012, .045, .018, .004), gm.steel, .6, .075, 0); add(new THREE.CylinderGeometry(.002, .002, .03, 6), gm.steel, .6, .1, 0);   // мушка
  add(new THREE.CylinderGeometry(.016, .016, .085, 16).rotateZ(Math.PI / 2), gm.steel, .745, .042, 0);   // дульный тормоз
  for (const x of [.73, .755]) add(new THREE.CylinderGeometry(.0165, .0165, .008, 16).rotateZ(Math.PI / 2), gm.black, x, .042, 0);
  // изогнутый магазин
  for (let i = 0; i < 6; i++) { const a = .18 + i * .075, y = -.01 - i * .043, x = .1 + i * .016 + i * i * .003; add(R(.06, .05, .03, .008), gm.black, x, y, 0, 0, 0, a); }
  add(R(.028, .1, .034, .012), gm.black, -.005, -.04, 0, 0, 0, .32);   // пистолетная рукоять
  add(R(.05, .012, .03, .005), gm.steel, .05, -.005, 0); add(new THREE.TorusGeometry(.022, .004, 6, 16, Math.PI), gm.steel, .045, .0, 0, Math.PI, 0, 0);   // спусковая скоба
  // складной приклад
  add(R(.05, .065, .038, .012), gm.black, -.06, .045, 0); add(R(.3, .034, .03, .012), gm.black, -.22, .042, 0, 0, 0, -.06); add(R(.025, .12, .034, .01), gm.black, -.37, .025, 0, 0, 0, -.05);
  add(R(.18, .02, .028, .008), gm.black, -.2, -.0, 0, 0, 0, .18);
  return g;
}
export function buildPB() {
  const g = new THREE.Group(), R = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 3, r), add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; g.add(o); return o; };
  add(R(.15, .032, .028, .01), gm.park, .045, .045, 0); add(R(.12, .02, .026, .008), gm.steel, .05, .022, 0);
  add(new THREE.CylinderGeometry(.017, .017, .19, 18).rotateZ(Math.PI / 2), gm.black, .21, .04, 0);   // глушитель
  for (const x of [.13, .3]) add(new THREE.CylinderGeometry(.0175, .0175, .008, 18).rotateZ(Math.PI / 2), gm.steel, x, .04, 0);
  add(R(.032, .1, .03, .012), gm.black, -.01, -.025, 0, 0, 0, .25); add(new THREE.TorusGeometry(.017, .003, 6, 14, Math.PI), gm.steel, .03, .005, 0, Math.PI, 0, 0);
  add(R(.01, .012, .02, .003), gm.steel, -.02, .065, 0);
  return g;
}

// ---------- одежда шейдером по зонам тела (в исходной позе T: руки вдоль X) ----------
const LOOKS = {
  para: { cloth: [0x4a5236, 0x6a6448, 0x2e3324, 0x7a7052], gloves: 0x1a1a18, boots: 0x1d1a16, skin: true },
  guard: { cloth: [0x1e2633, 0x232c3a, 0x1a2029, 0x28303c], gloves: 0x111111, boots: 0x0e0e0e, skin: true },
  friend: { cloth: [0xd0641e, 0xc85c18, 0xd86c26, 0xbf5a1a], gloves: null, boots: 0x2a2a2a, skin: true }
};
function dress(mat, look) {
  const m = mat.clone(); const L = LOOKS[look];
  m.onBeforeCompile = sh => {
    sh.uniforms.uC = { value: L.cloth.map(c => new THREE.Color(c)) }; sh.uniforms.uGl = { value: new THREE.Color(L.gloves ?? 0) }; sh.uniforms.uBo = { value: new THREE.Color(L.boots) }; sh.uniforms.uGlOn = { value: L.gloves != null ? 1 : 0 };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vRest; uniform vec3 uC[4]; uniform vec3 uGl; uniform vec3 uBo; uniform float uGlOn;
float hsh(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(mix(hsh(i),hsh(i+vec3(1,0,0)),f.x),mix(hsh(i+vec3(0,1,0)),hsh(i+vec3(1,1,0)),f.x),f.y),mix(mix(hsh(i+vec3(0,0,1)),hsh(i+vec3(1,0,1)),f.x),mix(hsh(i+vec3(0,1,1)),hsh(i+vec3(1,1,1)),f.x),f.y),f.z); }
float zone(){ float ax = abs(vRest.x); if (vRest.y > 1.565 && ax < .16) return 0.0; if (ax > .735) return 2.0; if (vRest.y < .17) return 3.0; return 1.0; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float zn = zone(); float clothK = 0.0;
if (zn == 1.0) { float n1 = vn(vRest * 9.0), n2 = vn(vRest * 21.0 + 3.1), n3 = vn(vRest * 4.0 + 7.0); vec3 c = uC[0]; c = mix(c, uC[1], step(.52, n1)); c = mix(c, uC[2], step(.62, n2) * .9); c = mix(c, uC[3], step(.7, n3) * .8);
  float weave = .92 + .08 * sin(vRest.y * 900.0) * sin(vRest.x * 900.0 + vRest.z * 900.0); diffuseColor.rgb = c * weave * (.85 + .3 * vn(vRest * 60.0)); clothK = 1.0; }
else if (zn == 2.0 && uGlOn > .5) { diffuseColor.rgb = uGl * (.8 + .4 * vn(vRest * 40.0)); clothK = .7; }
else if (zn == 3.0) { diffuseColor.rgb = uBo * (.85 + .3 * vn(vRest * 30.0)); clothK = .5; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .95, clothK);');
  };
  m.customProgramCacheKey = () => 'dress' + look; return m;
}
// снаряжение на костях
const gearM = { olive2: new THREE.MeshStandardMaterial({ color: 0x585c42, roughness: .9 }), olive: new THREE.MeshStandardMaterial({ color: 0x4a4e38, roughness: .85 }), dark: new THREE.MeshStandardMaterial({ color: 0x1e201c, roughness: .8 }), navy: new THREE.MeshStandardMaterial({ color: 0x151b25, roughness: .7 }), strap: new THREE.MeshStandardMaterial({ color: 0x2a2a22, roughness: .9 }), glass: new THREE.MeshStandardMaterial({ color: 0x0a0d10, roughness: .1, metalness: .6 }) };
function gear(root, look) {
  const bones = {}; root.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const att = (bone, mesh, p, r = [0, 0, 0], s = 1) => { mesh.position.set(...p); mesh.rotation.set(...r); mesh.scale.setScalar(s); mesh.castShadow = true; bones[bone].add(mesh); return mesh; };
  // кости в сантиметровом масштабе? проверим длину позвоночника и приведём к метрам
  const k = 1 / (bones.Head.getWorldScale(new V3()).x || 1);
  const RB = (w, h, d, r = .02) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
  const piece = (par, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; par.add(m); return m; };
  if (look === 'para') {
    // шлем: сфера с вырезом под уши, обод, крепление ПНВ
    const h = new THREE.Group(); const shell = piece(h, new THREE.SphereGeometry(.138, 28, 18, 0, Math.PI * 2, 0, Math.PI * .56), gearM.olive, 0, 0, 0); shell.scale.set(1, .93, 1.1);
    for (const sx of [-1, 1]) { const ear = piece(h, new THREE.SphereGeometry(.05, 14, 10), gearM.olive, sx * .125, -.035, 0); ear.scale.set(.5, 1, 1.3); }
    piece(h, new THREE.TorusGeometry(.136, .009, 8, 36).rotateX(Math.PI / 2), gearM.dark, 0, .006, 0).scale.set(1, 1, 1.1);
    piece(h, RB(.06, .04, .025, .008), gearM.dark, 0, .075, .148);
    for (const sx of [-1, 1]) piece(h, RB(.012, .07, .02, .004), gearM.dark, sx * .13, .04, .02);
    att('Head', h, [0, .1 * k, .015 * k], [0, 0, 0], k);
    // плитник с подсумками и рацией
    const vest = new THREE.Group(); piece(vest, RB(.33, .34, .065, .025), gearM.olive, 0, 0, .115); piece(vest, RB(.33, .34, .06, .025), gearM.olive, 0, 0, -.11);
    for (const sx of [-1, 1]) piece(vest, RB(.06, .3, .22, .02), gearM.olive, sx * .155, -.02, 0);
    for (let i = 0; i < 3; i++) { piece(vest, RB(.085, .13, .05, .014), gearM.olive2, -.1 + i * .1, -.07, .165); piece(vest, RB(.088, .018, .055, .006), gearM.olive, -.1 + i * .1, -.002, .168); }
    piece(vest, RB(.05, .13, .045, .012), gearM.dark, .14, .1, .16); piece(vest, new THREE.CylinderGeometry(.004, .004, .14, 6), gearM.dark, .155, .22, .16);
    for (const sx of [-1, 1]) piece(vest, RB(.05, .02, .24, .008), gearM.strap, sx * .09, .175, 0);
    att('spine_03', vest, [0, .04 * k, .005 * k], [0, 0, 0], k);
    // рюкзак с клапаном, лямками и скаткой; сбоку лопата
    const pack = new THREE.Group(); piece(pack, RB(.31, .42, .19, .05), gearM.olive, 0, 0, 0); piece(pack, RB(.3, .13, .2, .04), gearM.olive2, 0, .17, .005); piece(pack, RB(.22, .16, .07, .03), gearM.olive2, 0, -.08, -.12);
    for (const sx of [-1, 1]) { piece(pack, RB(.07, .22, .07, .025), gearM.olive2, sx * .18, -.02, 0); piece(pack, RB(.035, .38, .015, .006), gearM.strap, sx * .08, 0, .1); }
    piece(pack, new THREE.CylinderGeometry(.065, .065, .34, 16).rotateZ(Math.PI / 2), gearM.strap, 0, .25, 0);
    const shov = A.shovel.scene.clone(); shov.scale.setScalar(.7); shov.rotation.set(0, 0, .2); shov.position.set(.17, -.05, -.05); pack.add(shov);
    att('spine_03', pack, [0, 0, -.22 * k], [0, 0, 0], k);
    const belt = new THREE.Group(); piece(belt, new THREE.TorusGeometry(.17, .028, 8, 32).rotateX(Math.PI / 2), gearM.strap, 0, 0, 0).scale.set(1, 1, .78);
    for (const a of [.6, 1.1, 2.1, 2.6]) piece(belt, RB(.07, .09, .05, .015), gearM.olive2, Math.sin(a) * .18, -.02, Math.cos(a) * .14, 0, a, 0);
    att('pelvis', belt, [0, .06 * k, 0], [0, 0, 0], k);
    for (const [bn, sx] of [['calf_l', 1], ['calf_r', -1]]) if (bones[bn]) att(bn, (() => { const kp = new THREE.Mesh(RB(.1, .09, .06, .025), gearM.dark); return kp; })(), [0, .03 * k, .07 * k], [0, 0, 0], k);
  } else if (look === 'guard') {
    const cap = new THREE.Group(); piece(cap, new THREE.SphereGeometry(.128, 24, 14, 0, Math.PI * 2, 0, Math.PI * .5), gearM.navy, 0, 0, 0).scale.set(1, .72, 1.1);
    piece(cap, new THREE.CylinderGeometry(.11, .118, .012, 24, 1, false, -1.2, 2.4), gearM.navy, 0, 0, .07);
    piece(cap, RB(.05, .03, .006, .004), new THREE.MeshStandardMaterial({ color: 0xc9a440, metalness: .8, roughness: .3 }), 0, .045, .125);
    att('Head', cap, [0, .1 * k, .01 * k], [0, 0, 0], k);
    const vest = new THREE.Group(); piece(vest, RB(.32, .3, .06, .025), gearM.navy, 0, 0, .11); piece(vest, RB(.32, .3, .055, .025), gearM.navy, 0, 0, -.105); for (const sx of [-1, 1]) piece(vest, RB(.06, .26, .21, .02), gearM.navy, sx * .15, -.02, 0);
    piece(vest, RB(.12, .05, .01, .005), new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: .8 }), 0, .04, .145);
    att('spine_03', vest, [0, .03 * k, .01 * k], [0, 0, 0], k);
  }
  return bones;
}

// ---------- персонаж ----------
const _q = new THREE.Quaternion();
export class Char {
  constructor(look, name = '') {
    this.look = look; this.name = name; this.root = SU.clone(A.soldier.scene); this.g = new THREE.Group(); this.g.add(this.root); scene.add(this.g);
    this.root.traverse(o => { if (o.isSkinnedMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; if (o.name.includes('SuperHero')) o.material = dress(o.material, look); } });
    this.root.rotation.y = Math.PI;   // модель смотрит в +z, а у нас «вперёд» — это −z
    this.g.updateMatrixWorld(true); this.bones = gear(this.root, look);
    this.mixer = new THREE.AnimationMixer(this.root); this.acts = {}; this.cur = { L: null, U: null, F: null };
    this.pos = this.g.position; this.yaw = 0; this.vel = new V3(); this.hp = 100; this.alive = true; this.stance = 'stand'; this.h = 1.8; this.weapon = null; this.gunMesh = null;
  }
  act(n) { if (!this.acts[n]) { this.acts[n] = this.mixer.clipAction(CL[n]); } return this.acts[n]; }
  // часть тела: F — всё тело, L — ноги, U — торс; once — проиграть один раз
  play(part, n, fade = .2, once = false, speed = 1) {
    const key = part === 'F' ? n : n + '_' + part; if (this.cur[part] === key && !once) { this.acts[key].timeScale = speed; return; }
    const a = this.act(key); a.reset(); a.timeScale = speed; a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat); a.clampWhenFinished = once; a.fadeIn(fade).play();
    const prev = this.cur[part]; if (prev && prev !== key) this.acts[prev].fadeOut(fade);
    if (part === 'F') { for (const p of ['L', 'U']) if (this.cur[p]) { this.acts[this.cur[p]].fadeOut(fade); this.cur[p] = null; } }
    else if (this.cur.F) { this.acts[this.cur.F].fadeOut(fade); this.cur.F = null; }
    this.cur[part] = key;
  }
  hold(kind) {   // оружие в правой руке
    if (this.gunMesh) { this.gunMesh.parent?.remove(this.gunMesh); this.gunMesh = null; } this.weapon = kind; if (!kind) return;
    const src = kind === 'ak' ? A.ak : kind === 'pm' ? A.pistol : kind === 'shovel' ? A.shovel : null; if (!src && kind !== 'rpg') return;
    const k = 1 / (this.bones.hand_r.getWorldScale(new V3()).x || 1), g = new THREE.Group();
    if (kind === 'rpg') { g.add(rpgModel()); } else g.add(src.scene.clone());
    if (kind === 'ak') { g.rotation.set(0, Math.PI / 2, -Math.PI / 2); g.position.set(-.035 * k, .055 * k, .02 * k); }
    else if (kind === 'pm') { g.rotation.set(0, Math.PI / 2, -Math.PI / 2); g.position.set(-.03 * k, .05 * k, .015 * k); }
    else if (kind === 'rpg') { g.rotation.set(0, Math.PI / 2, -Math.PI / 2); g.position.set(0, .12 * k, .05 * k); }
    else { g.rotation.set(Math.PI / 2, 0, 0); g.position.set(0, .08 * k, 0); }
    g.scale.multiplyScalar(k); this.bones.hand_r.add(g); this.gunMesh = g;
  }
  muzzle() { if (!this.gunMesh) return this.pos.clone().setY(this.pos.y + 1.4); const m = this.weapon === 'ak' ? new V3(.8, .042, 0) : new V3(.31, .04, 0); this.gunMesh.updateWorldMatrix(true, true); return this.gunMesh.children[0].localToWorld(m); }
  update(dt) { this.mixer.update(dt); this.g.rotation.y = this.yaw; }
  chest() { return this.pos.clone().setY(this.pos.y + this.h * .72); }
  head() { return this.pos.clone().setY(this.pos.y + this.h * .92); }
  remove() { scene.remove(this.g); }
}
export function rpgModel() {
  const g = new THREE.Group(), olive = new THREE.MeshStandardMaterial({ color: 0x3e4630, roughness: .6, metalness: .3 }), steel = new THREE.MeshStandardMaterial({ color: 0x222426, roughness: .4, metalness: .8 }), wood = new THREE.MeshStandardMaterial({ color: 0x6a3c20, roughness: .7 });
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, .95, 12).rotateZ(Math.PI / 2), steel); g.add(tube);
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(.04, .025, .14, 12).rotateZ(Math.PI / 2), steel); bell.position.x = -.52; g.add(bell);
  const war = new THREE.Mesh(new THREE.ConeGeometry(.045, .2, 12).rotateZ(-Math.PI / 2), olive); war.position.x = .62; g.add(war); const war2 = new THREE.Mesh(new THREE.CylinderGeometry(.045, .03, .12, 12).rotateZ(Math.PI / 2), olive); war2.position.x = .46; g.add(war2);
  for (const x of [-.05, .12]) { const w = new THREE.Mesh(new THREE.BoxGeometry(.12, .045, .05), wood); w.position.set(x, -.02, 0); g.add(w); }
  const grip = new THREE.Mesh(new THREE.BoxGeometry(.03, .1, .03), steel); grip.position.set(.02, -.07, 0); g.add(grip);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return g;
}

// ---------- бой: трассеры, попадания ----------
export const tracers = [];
const trM = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false });
const trG = new THREE.CylinderGeometry(.012, .012, 1, 4).rotateX(Math.PI / 2).translate(0, 0, .5);
export function tracer(a, b, color = null) { const m = new THREE.Mesh(trG, color ? trM.clone() : trM); if (color) m.material.color.setHex(color); m.position.copy(a); m.lookAt(b); m.scale.set(1, 1, Math.min(a.distanceTo(b), 12)); scene.add(m); tracers.push({ m, a: a.clone(), b: b.clone(), t: 0, L: a.distanceTo(b) }); }
export function updTracers(dt) { for (let i = tracers.length - 1; i >= 0; i--) { const t = tracers[i]; t.t += dt; const s = t.t * 520; if (s > t.L) { scene.remove(t.m); tracers.splice(i, 1); continue; } t.m.position.lerpVectors(t.a, t.b, s / t.L); t.m.scale.z = Math.min(12, t.L - s); } }
// луч против персонажа: вертикальная капсула; возвращает t и попадание в голову
export function rayChar(o, d, c, maxT) {
  if (!c.alive) return null; const r = c.stance === 'prone' ? .35 : .3, y0 = c.pos.y + (c.stance === 'prone' ? .05 : .2), y1 = c.pos.y + c.h - .05;
  const ox = o.x - c.pos.x, oz = o.z - c.pos.z, a = d.x * d.x + d.z * d.z, b = 2 * (ox * d.x + oz * d.z), cc = ox * ox + oz * oz - r * r, disc = b * b - 4 * a * cc; if (disc < 0 || a < 1e-9) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a); if (t < 0 || t > maxT) return null; const y = o.y + d.y * t; if (y < y0 || y > y1) return null;
  return { t, head: y > c.pos.y + c.h * .86 && c.stance !== 'prone' };
}
export function hitFx(p, n, flesh) { if (flesh) { for (let i = 0; i < 5; i++) fx('smoke', p.clone(), .25, .5, new V3(R2(), R2(), R2()), 0x6a1010); } else { fx('dust', p.clone(), .5, .7, n ? n.clone().multiplyScalar(2) : null, 0xa49c8e); for (let i = 0; i < 4; i++) fx('spark', p.clone(), .12, .25, new V3(R2() * 6, Math.random() * 5, R2() * 6)); } }
export const noise = [];   // события шума для охраны: {p, r, t, loud}
export function makeNoise(p, r, kind = 'shot') { noise.push({ p: p.clone(), r, kind, t: 0 }); }
export function updNoise(dt) { for (let i = noise.length - 1; i >= 0; i--) if ((noise[i].t += dt) > .3) noise.splice(i, 1); }

// ---------- охрана ----------
export const guards = [];
export const G = { alarm: false, alarmT: 0, lastKnown: null, kills: 0, spawned: false };
function addGuard(p, route, o = {}) { const c = new Char('guard', 'Охранник'); c.pos.copy(p); c.hold('ak'); c.play('L', 'Idle_Loop'); c.play('U', 'Pistol_Idle_Loop');
  const g = { c, route, wp: 0, state: 'patrol', meter: 0, wait: Math.random() * 3, fireT: 0, burst: 0, target: null, seeT: 0, scan: Math.random() * .2, tower: !!o.tower, post: o.post || null, idleYaw: o.yaw ?? Math.random() * 6, lostT: 0, reactT: 0 }; c.yaw = g.idleYaw; guards.push(g); return g; }
export function spawnGuards() {
  for (const p of guardPosts) addGuard(p.clone().add(new V3(0, .05, 0)), null, { tower: true, yaw: Math.atan2(p.x, p.z) });
  addGuard(new V3(-3, 0, PR.z1 + 6), null, { post: true, yaw: Math.PI }); addGuard(new V3(5, 0, PR.z1 + 7), null, { post: true, yaw: Math.PI });
  const yardR = [[[-75, -55], [75, -55], [75, -48], [-75, -48]], [[-80, 0], [-80, 55], [-30, 55], [-30, 5]], [[30, 10], [80, 10], [80, -10], [30, -10]], [[-40, -15], [40, -15], [40, 16], [-40, 16]], [[-85, -60], [-85, 60]], [[85, 60], [85, -15]]];
  for (const r of yardR) addGuard(new V3(r[0][0], 0, r[0][1]), r.map(([x, z]) => new V3(x, 0, z)));
  for (const B of BLK) { const z = (B.z0 + B.z1) / 2; addGuard(new V3(B.x0 + 4, 0, z), [new V3(B.x0 + 3, 0, z), new V3(B.x1 - 3, 0, z)]); }
  addGuard(new V3(-20, 0, 45), null, { post: true, yaw: Math.PI }); addGuard(new V3(20, 0, 45), null, { post: true, yaw: Math.PI });
}
export function spawnReserve() { if (G.spawned) return; G.spawned = true; for (let i = 0; i < 6; i++) { const g = addGuard(new V3(50 - i * .8, 0, 39 + R2()), null); g.state = 'alert'; } }
export function raiseAlarm(p) { if (!G.alarm) { G.alarm = true; G.alarmT = 0; audio.play('gate', { g: 1, rate: .6, pos: new V3(0, 6, 0), ref: 60 }); } G.lastKnown = p ? p.clone() : G.lastKnown; for (const g of guards) if (g.c.alive && g.state !== 'alert') { g.state = 'alert'; g.reactT = .5 + Math.random() * 1.5; } spawnReserve(); }
const _d = new V3();
export function canSee(eye, tp, maxD) { _d.subVectors(tp, eye); const L = _d.length(); if (L > maxD) return false; _d.divideScalar(L); const h = rayCols(eye, _d, L - .4, true); if (h) return false;
  // рельеф между (холмы за тюрьмой)
  for (let s = .2; s < .95; s += .15) { const x = eye.x + _d.x * L * s, z = eye.z + _d.z * L * s, y = eye.y + _d.y * L * s; if (y < hAt(x, z) + .2) return false; } return true; }
export function guardsTick(dt, targets, ctx) {
  const day = 1;
  for (const g of guards) {
    const c = g.c; if (!c.alive) { c.update(dt); continue; }
    g.scan -= dt; const eye = c.pos.clone().setY(c.pos.y + 1.65);
    if (g.scan <= 0) { g.scan = .2;
      let best = null, bestS = 0;
      for (const t of targets) { if (!t.alive || t.hidden) continue; const tp = t.chest(), d = eye.distanceTo(tp), fwd = new V3(-Math.sin(c.yaw), 0, -Math.cos(c.yaw)), dir = tp.clone().sub(eye).setY(0).normalize();
        const fov = g.state === 'alert' ? -.2 : g.tower ? .25 : .5; if (fwd.dot(dir) < fov && d > 3) continue;
        const range = (g.tower ? 72 : 50) * day * (t.stance === 'prone' ? .32 : t.stance === 'crouch' ? .58 : 1) * (t.moving ? (t.sprint ? 1.25 : 1) : .8) * (t.inTunnel ? 0 : 1) * (t.inGrass ? .7 : 1);
        if (d > range) continue; if (!canSee(eye, tp, range)) continue; const s = (1 - d / range) * (fwd.dot(dir) + 1.2); if (s > bestS) { bestS = s; best = t; } }
      if (best) { g.target = best; g.lostT = 0; g.meter = Math.min(1.5, g.meter + (g.state === 'alert' ? 1 : .1 + bestS * .3)); G.lastKnown = best.pos.clone(); g.lastSeen = best.pos.clone(); }
      else { g.target = null; g.lostT += .2; if (g.state !== 'alert') g.meter = Math.max(0, g.meter - .04); }
      // шум
      for (const n of noise) { const d = n.p.distanceTo(c.pos); if (d < n.r) { g.lastSeen = n.p.clone(); if (n.kind === 'boom' || (n.kind === 'shot' && d < n.r * .7)) { if (g.state !== 'alert') { g.state = 'alert'; g.reactT = .4 + Math.random(); } } else if (g.state === 'patrol') { g.state = 'suspect'; g.meter = Math.max(g.meter, .5); } } }
      if (g.meter >= 1 && g.state !== 'alert') { g.state = 'alert'; g.reactT = .35 + Math.random() * .5; ctx.onSpotted && ctx.onSpotted(g); }
      else if (g.meter > .35 && g.state === 'patrol') g.state = 'suspect';
    }
    if (g.state === 'alert' && !G.alarm) { G.alarmT += dt; if (G.alarmT > 2.5) raiseAlarm(G.lastKnown); }
    // движение и стрельба
    let move = null, speed = 1.4, aimT = null;
    if (g.state === 'patrol') { if (g.route) { const w = g.route[g.wp]; if (c.pos.distanceTo(w) < .6) { g.wp = (g.wp + 1) % g.route.length; g.wait = 1.5 + Math.random() * 3; } if ((g.wait -= dt) <= 0) move = w; } else { g.idleT = (g.idleT || 0) + dt; c.yaw = g.idleYaw + Math.sin(g.idleT * .35) * (g.tower ? 1.4 : .6); } }
    else if (g.state === 'suspect') { if (g.lastSeen) { const d = c.pos.distanceTo(g.lastSeen); if (g.target) { aimT = g.target.chest(); } else if (d > 2 && !g.tower) move = g.lastSeen; else if (!g.target) { g.lookT = (g.lookT || 0) + dt; c.yaw += Math.sin(g.lookT) * dt; } } if (g.meter <= 0) { g.state = 'patrol'; } }
    else if (g.state === 'alert') {
      g.reactT -= dt; if (g.target && g.target.alive) aimT = g.target.chest();
      else if (G.lastKnown && !g.tower && !g.post) { const d = c.pos.distanceTo(G.lastKnown); if (d > 6) { move = G.lastKnown; speed = 3.8; } }
      if (aimT && g.reactT <= 0) { g.fireT -= dt; if (g.fireT <= 0) { if (g.burst > 3 + Math.random() * 4) { g.burst = 0; g.fireT = .6 + Math.random() * .9; } else { g.burst++; g.fireT = .1; ctx.guardShoot(g, aimT); } } }
    }
    if (aimT) { const to = aimT.clone().sub(c.pos); const want = Math.atan2(-to.x, -to.z); let dy = want - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += clamp(dy, -6 * dt, 6 * dt); }
    if (move && !g.tower) { const to = move.clone().sub(c.pos).setY(0), d = to.length(); if (d > .3) { to.normalize(); if (!aimT) { const want = Math.atan2(-to.x, -to.z); let dy = want - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += clamp(dy, -4 * dt, 4 * dt); }
        const prev = c.pos.clone(); c.pos.addScaledVector(to, Math.min(d, speed * dt)); collide(c.pos, .32, 1.7); c.pos.y = groundAt(c.pos.x, c.pos.z, c.pos.y + .3); if (c.pos.distanceTo(prev) < speed * dt * .2) { g.stuck = (g.stuck || 0) + dt; if (g.stuck > 2) { g.wp = (g.wp + 1) % (g.route?.length || 1); g.stuck = 0; if (g.state === 'suspect') g.state = 'patrol'; } } } }
    // анимация
    const moving = move && !g.tower;
    c.play('L', moving ? (speed > 2 ? 'Jog_Fwd_Loop' : 'Walk_Loop') : 'Idle_Loop', .25); c.play('U', aimT || g.state === 'alert' ? 'Pistol_Aim_Neutral' : 'Pistol_Idle_Loop', .2);
    c.update(dt);
  }
}

// ---------- отряд и друг: следуют по «следу» игрока ----------
export const trail = [];
export function pushTrail(p) { if (!trail.length || trail[trail.length - 1].distanceTo(p) > .35) { trail.push(p.clone()); if (trail.length > 600) trail.shift(); } }
// ---------- переговоры отряда ----------
export const LINES = {
  idle: ['Тихо пока. Держимся вместе.', 'Командир, вышки видят далеко — лучше пригнуться.', 'Слышу генератор… или это мне кажется.', 'Ребята, без лишнего шума.', 'Как выберемся — с меня ужин.', 'Ветер с севера. Хорошо, нас не учуют.'],
  dig: ['Копаем, не останавливаемся.', 'Земля мягкая, пойдёт быстро.', 'Подпирай свод, а то засыплет.', 'Ещё немного — и мы под стеной.'],
  contact: ['Вижу охранника. Не стреляем без команды.', 'Охрана впереди, замри.', 'Часовой на вышке, смотрит в нашу сторону.'],
  fire: ['Под огнём! В укрытие!', 'По нам работают!', 'Контакт! Прижали!', 'Огонь с вышки!'],
  hurt: ['Я ранен!', 'Зацепило… держусь.', 'Попали, отхожу!'],
  healed: ['Перевязался, в строю.', 'Нормально, работаю.'],
  kill: ['Минус один.', 'Готов.', 'Чисто.'],
  reload: ['Перезаряжаюсь!', 'Меняю магазин!'],
  alarm: ['Тревога! Нас засекли!', 'Сирена! Работаем быстро!'],
  freed: ['Вот он! Живой!', 'Держись за мной, брат.'],
  heli: ['Борт рядом, грузимся!', 'Вертушка на месте!'],
  c4: ['Заряд стоит — отходим!', 'Всем отойти от заряда!'],
  drone: ['Птичка в воздухе.', 'Дрон пошёл, смотрим сверху.']
};

// бой: найти укрытие — между мной и угрозой преграда, а встав, можно стрелять
function findCover(f, leader, threat) {
  const c = f.c, eye = threat.c.pos.clone().setY(threat.c.pos.y + 1.6), tch = threat.c.chest(); let best = null, bs = 1e9;
  const bases = [c.pos, leader.pos];
  for (const b of bases) for (const r of [2.5, 5, 8]) for (let k = 0; k < 10; k++) {
    const a = k / 10 * Math.PI * 2 + r, q = new V3(b.x + Math.cos(a) * r, 0, b.z + Math.sin(a) * r); q.y = groundAt(q.x, q.z, b.y + 1);
    if (q.distanceTo(leader.pos) > 20) continue; let inside = false; for (const cc of colsNear(q.x, q.z, .5)) if (q.x > cc.min.x - .35 && q.x < cc.max.x + .35 && q.z > cc.min.z - .35 && q.z < cc.max.z + .35 && cc.max.y > q.y + .5) { inside = true; break; } if (inside) continue;
    const hidden = !canSee(eye, q.clone().setY(q.y + 1), 200), peek = canSee(q.clone().setY(q.y + 1.6), tch, 200);
    const sc = (hidden ? 0 : 60) + (peek ? 0 : 12) + q.distanceTo(c.pos) * .7 + q.distanceTo(leader.pos) * .25 - (q.distanceTo(eye) < 15 ? -20 : 0);
    if (sc < bs) { bs = sc; best = { p: q, hidden, peek }; } }
  return best;
}
const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export function followTick(f, dt, slot, leader, ctx) {
  const c = f.c; if (!c.alive) { c.update(dt); return; }
  f.suppT = Math.max(0, (f.suppT || 0) - dt); f.chatT = (f.chatT ?? 20 + Math.random() * 40) - dt;
  // угроза: ближайший охранник, который поднял тревогу или стреляет по нам
  f.scan = (f.scan || 0) - dt;
  if (f.scan <= 0) { f.scan = .4; f.threat = null; let bd = 140; const head = c.head();
    for (const g of guards) { if (!g.c.alive) continue; const d = near(g.c.pos, c.pos); if (d > bd) continue; const hostile = g.state === 'alert' || g.target === c; if (!hostile && !(d < 60 && !f.called)) continue;
      if (!canSee(head, g.c.chest(), bd)) continue; if (hostile) { bd = d; f.threat = g; } else if (!G.alarm && !f.called && f.chatT < 15) { f.called = 8; ctx.say(f, 'contact'); } }
    if (f.called) f.called = Math.max(0, f.called - .4); }
  const engaged = !f.friend && f.threat && f.threat.c.alive && (G.alarm || f.suppT > 0 || f.threat.target === c) && !leader.inTunnel && near(c.pos, leader.pos) < 40;
  let spd = 0, aim = null, wantStance = null;
  if (engaged) {
    // раненый — отходит за командира и перевязывается
    if (c.hp < 40 && !f.healed) { if (!f.hurtSaid) { f.hurtSaid = true; ctx.say(f, 'hurt', true); } f.healT = (f.healT || 0) + dt; if (f.healT > 3.5) { f.healed = true; c.hp = Math.min(100, c.hp + 45); ctx.say(f, 'healed'); } }
    f.coverT = (f.coverT || 0) - dt; if (!f.cover || f.coverT <= 0) { f.cover = findCover(f, leader, f.threat); f.coverT = 3 + Math.random(); }
    const goal = f.cover ? f.cover.p : c.pos, to = goal.clone().sub(c.pos), d = Math.hypot(to.x, to.z);
    if (d > .5) { spd = 4.6; const st = Math.min(d, spd * dt); c.pos.x += to.x / d * st; c.pos.z += to.z / d * st; collide(c.pos, .32, 1.7); c.pos.y = groundAt(c.pos.x, c.pos.z, c.pos.y + .5); c.yaw = Math.atan2(-to.x, -to.z); wantStance = 'stand'; f.peekT = 0; }
    else { // в укрытии: прятаться и выглядывать; стрелять, только встав
      f.peekT = (f.peekT || 0) - dt; if (f.peekT <= 0) { f.peeking = !f.peeking && c.hp >= 40 || (f.healed && !f.peeking); f.peekT = f.peeking ? 1 + Math.random() * .8 : 1.2 + Math.random() * 1.4; }
      wantStance = f.peeking || !f.cover?.hidden ? 'stand' : 'crouch';
      const tc = f.threat.c.chest(), to2 = tc.clone().sub(c.pos); c.yaw = Math.atan2(-to2.x, -to2.z);
      if (wantStance === 'stand' && canSee(c.head(), tc, 160)) { aim = tc; f.fireT = (f.fireT || 0) - dt; if (f.fireT <= 0) { f.fireT = .11; f.burst = (f.burst || 0) + 1; if (f.burst > 3 + Math.random() * 3) { f.burst = 0; f.fireT = .6 + Math.random() * .7; f.mag = (f.mag ?? 30) - 5; if (f.mag <= 0) { f.mag = 30; f.fireT = 2.4; ctx.say(f, 'reload'); } } else ctx.allyShoot(f, f.threat); } }
    }
    c.stance = wantStance; c.h = c.stance === 'stand' ? 1.8 : 1.25;
  } else {
    f.cover = null; f.peeking = false;
    // точка на следе на расстоянии slot метров позади лидера
    let tgt = leader.pos.clone(), acc = 0;
    for (let i = trail.length - 1; i > 0; i--) { acc += trail[i].distanceTo(trail[i - 1]); if (acc >= slot) { tgt = trail[i - 1].clone(); break; } }
    if (acc < slot && trail.length) tgt = trail[0].clone();
    const to = tgt.clone().sub(c.pos), dxz = Math.hypot(to.x, to.z);
    if (dxz > .4) { spd = clamp(dxz * 1.6, 1.2, leader.sprint ? 6.2 : leader.stance === 'crouch' ? 2.2 : 4.6); const st = Math.min(dxz, spd * dt); c.pos.x += to.x / dxz * st; c.pos.z += to.z / dxz * st; c.yaw = Math.atan2(-to.x, -to.z); f.idle = 0; }
    else { f.idle = (f.idle || 0) + dt; if (f.idle > .6) { const want = leader.yaw + (f.sector ?? 0) + Math.sin(f.idle * .3 + slot) * .35; let dy = want - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += clamp(dy, -1.5 * dt, 1.5 * dt); } }
    c.pos.y += (tgt.y - c.pos.y) * Math.min(1, dt * 8);
    if (dxz > 25) c.pos.copy(tgt);   // отстал — догнал
    c.stance = leader.inTunnel || leader.stance === 'crouch' ? 'crouch' : leader.stance === 'prone' ? 'prone' : 'stand'; c.h = c.stance === 'stand' ? 1.8 : c.stance === 'crouch' ? 1.25 : .5;
    // редкие разговоры, когда спокойно
    if (!f.friend && f.chatT <= 0) { f.chatT = 45 + Math.random() * 60; if (!G.alarm) ctx.say(f, leader.inTunnel ? 'dig' : 'idle'); }
  }
  c.moving = spd > .2;
  const prone = c.stance === 'prone', crouch = c.stance === 'crouch';
  if (f.friend) c.play('F', spd > 3.5 ? 'Jog_Fwd_Loop' : spd > .2 ? (crouch ? 'Crouch_Fwd_Loop' : 'Walk_Loop') : crouch ? 'Crouch_Idle_Loop' : 'Idle_Loop', .25, false, spd > .2 ? clamp(spd / (crouch ? 1.6 : spd > 3.5 ? 4.2 : 1.6), .6, 1.6) : 1);
  else if (prone) c.play('F', 'Swim_Idle_Loop', .3);
  else { c.play('L', spd > 3.5 ? (spd > 5.5 ? 'Sprint_Loop' : 'Jog_Fwd_Loop') : spd > .2 ? (crouch ? 'Crouch_Fwd_Loop' : 'Walk_Loop') : crouch ? 'Crouch_Idle_Loop' : 'Idle_Loop', .25); c.play('U', aim || engaged ? 'Pistol_Aim_Neutral' : 'Pistol_Idle_Loop', .2); }
  c.root.rotation.x = prone ? -Math.PI / 2 : 0; c.root.position.y = prone ? .25 : 0;
  c.update(dt);
}
