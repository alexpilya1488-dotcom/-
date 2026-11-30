// Детальные модели: пикап МОГ, ДШК, АК-74, ПЗРК «Игла», ракета 9М39, «Герань-2», реактивная «Герань-3», FPV-дрон.
// Размеры в метрах, вперёд — по −Z.
import { THREE, canvasTex } from './world.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V2 = THREE.Vector2;
const std = (color, roughness = .6, metalness = .1, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
// точки профиля должны идти по возрастанию y, иначе грани смотрят внутрь
const lathe = (pts, seg = 20) => new THREE.LatheGeometry((pts[0][1] > pts[pts.length - 1][1] ? [...pts].reverse() : pts).map(([r, y]) => new V2(r, y)), seg);
// lathe строится вдоль +Y, переворачиваем так, чтобы +Y профиля смотрел вперёд (−Z)
const latheZ = (pts, seg = 20) => lathe(pts, seg).rotateX(-Math.PI / 2);
function mk(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  if (shadow) { m.castShadow = true; m.receiveShadow = true; } parent.add(m); return m;
}
function shape(pts) { const s = new THREE.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); return s; }

// ---------- текстуры ----------
const grime = canvasTex(256, 256, (x, w, h) => {   // потёртая краска: пятна, царапины, грязь снизу
  x.fillStyle = '#c8c8c8'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { const v = 150 + Math.random() * 90 | 0; x.fillStyle = `rgba(${v},${v},${v},${Math.random() * .35})`; const r = 1 + Math.random() * 7; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, r, 0, 7); x.fill(); }
  for (let i = 0; i < 60; i++) { x.strokeStyle = `rgba(255,255,255,${.15 + Math.random() * .25})`; x.lineWidth = .7; x.beginPath(); const px = Math.random() * w, py = Math.random() * h; x.moveTo(px, py); x.lineTo(px + (Math.random() - .5) * 30, py + (Math.random() - .5) * 8); x.stroke(); }
  const g = x.createLinearGradient(0, h * .6, 0, h); g.addColorStop(0, 'rgba(110,90,60,0)'); g.addColorStop(1, 'rgba(110,90,60,.55)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
});
grime.wrapS = grime.wrapT = THREE.RepeatWrapping;
const camoTex = canvasTex(512, 512, (x, w, h) => {   // заводская олива с пятнами камуфляжа
  x.fillStyle = '#6b6f4c'; x.fillRect(0, 0, w, h);
  const blob = (c, n, s) => { x.fillStyle = c; for (let i = 0; i < n; i++) { const cx = Math.random() * w, cy = Math.random() * h; x.beginPath(); for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, r = s * (.5 + Math.random() * .7); x.lineTo(cx + Math.cos(a) * r * 1.6, cy + Math.sin(a) * r); } x.fill(); } };
  blob('#4f533a', 22, 46); blob('#7e7454', 14, 34); blob('#33352a', 12, 22);
  for (let i = 0; i < 5000; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * .08})`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  for (let i = 0; i < 2500; i++) { x.fillStyle = `rgba(150,130,95,${Math.random() * .12})`; x.fillRect(Math.random() * w, h * .55 + Math.random() * h * .45, 3, 2); }
});
camoTex.wrapS = camoTex.wrapT = THREE.RepeatWrapping;
const treadTex = canvasTex(64, 256, (x, w, h) => {   // протектор шины
  x.fillStyle = '#1b1b1b'; x.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 16) { x.fillStyle = '#0a0a0a'; x.fillRect(0, y, w * .42, 6); x.fillRect(w * .58, y + 8, w * .42, 6); x.fillRect(w * .46, y, 4, 16); }
});
treadTex.wrapS = treadTex.wrapT = THREE.RepeatWrapping;

// ---------- пикап МОГ ----------
export function buildPickup(truck) {
  const g = truck.g;
  const paint = std(0xffffff, .72, .25, { map: camoTex });
  paint.map.repeat.set(.35, .35);
  const plastic = std(0x1e1f20, .85, 0), steel = std(0x2c2e30, .55, .6, { envMapIntensity: .4 }), chrome = std(0xbfc4c8, .25, .9);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0f161d, metalness: .2, roughness: .05, clearcoat: 1, envMapIntensity: 1.2 });
  const glassSide = glass.clone(); glassSide.side = THREE.DoubleSide;
  const rubber = std(0x161616, .92, 0), rim = std(0x3c3f38, .45, .7);
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d0, emissiveIntensity: .6, roughness: .1 });
  const tail = new THREE.MeshStandardMaterial({ color: 0x5a0a08, emissive: 0x700a06, emissiveIntensity: .5, roughness: .2 });
  const W = 1.84;
  // кабина + капот: боковой профиль (z, y) с арками колёс
  const cab = new THREE.Shape();
  cab.moveTo(.62, .5); cab.lineTo(-1.1, .5); cab.absarc(-1.65, .44, .55, 0, Math.PI, false); cab.lineTo(-2.6, .5);
  cab.lineTo(-2.68, .64); cab.lineTo(-2.66, .98); cab.quadraticCurveTo(-2.62, 1.08, -2.45, 1.1); cab.lineTo(-1.32, 1.2);
  cab.lineTo(-.6, 1.8); cab.quadraticCurveTo(-.5, 1.86, -.35, 1.86); cab.lineTo(.48, 1.85); cab.quadraticCurveTo(.6, 1.84, .62, 1.72); cab.lineTo(.62, .5);
  const cabGeo = new THREE.ExtrudeGeometry(cab, { depth: W - .1, bevelEnabled: true, bevelThickness: .05, bevelSize: .05, bevelSegments: 3, curveSegments: 16 }).rotateY(-Math.PI / 2).translate((W - .1) / 2, 0, 0);
  mk(g, cabGeo, paint);
  // кузов: два борта с арками, пол, передняя стенка, задний борт
  const bed = new THREE.Shape();
  bed.moveTo(2.66, .5); bed.lineTo(2.18, .5); bed.absarc(1.62, .44, .55, 0, Math.PI, false); bed.lineTo(.7, .5); bed.lineTo(.7, 1.26); bed.lineTo(2.66, 1.26); bed.lineTo(2.66, .5);
  for (const s of [-1, 1]) {
    const bg = new THREE.ExtrudeGeometry(bed, { depth: .07, bevelEnabled: true, bevelThickness: .02, bevelSize: .02, bevelSegments: 2, curveSegments: 14 }).rotateY(-Math.PI / 2);
    mk(g, bg, paint, s > 0 ? W / 2 : -W / 2 + .07, 0, 0);
    mk(g, new THREE.BoxGeometry(.1, .05, 1.98), steel, s * (W / 2 - .03), 1.29, 1.68);   // верх борта
  }
  mk(g, new THREE.BoxGeometry(W - .1, .06, 1.96), std(0x2a2b26, .9, .2), 0, .74, 1.68);   // пол кузова
  mk(g, new THREE.BoxGeometry(W - .06, .62, .06), paint, 0, .98, 2.63);   // задний борт
  mk(g, new THREE.BoxGeometry(.5, .05, .04), plastic, 0, 1.12, 2.67);
  // рама и подвеска снизу
  mk(g, new THREE.BoxGeometry(1.1, .18, 5.0), std(0x141414, .9, .3), 0, .42, 0);
  for (const z of [-1.65, 1.62]) mk(g, new THREE.CylinderGeometry(.07, .07, 1.7, 10).rotateZ(Math.PI / 2), steel, 0, .44, z);
  // стёкла
  mk(g, new THREE.BoxGeometry(1.6, .015, .92), glass, 0, 1.52, -.96, -.71, 0, 0, false).position.add(new THREE.Vector3(0, .02, -.02));
  mk(g, new THREE.BoxGeometry(1.5, .44, .015), glass, 0, 1.5, .66, 0, 0, 0, false);
  for (const s of [-1, 1]) {
    const sw = new THREE.Shape(); sw.moveTo(-1.2, 1.25); sw.lineTo(-.6, 1.76); sw.lineTo(.45, 1.76); sw.lineTo(.5, 1.27); sw.lineTo(-1.2, 1.25);
    mk(g, new THREE.ShapeGeometry(sw).rotateY(-Math.PI / 2), glassSide, s * (W / 2 + .006), 0, 0, 0, 0, 0, false);
    mk(g, new THREE.BoxGeometry(.03, .52, .05), plastic, s * (W / 2 + .01), 1.5, -.12, -.05);   // стойка между дверей
    mk(g, new THREE.BoxGeometry(.04, .035, .16), chrome, s * (W / 2 + .03), 1.14, -.55); mk(g, new THREE.BoxGeometry(.04, .035, .16), chrome, s * (W / 2 + .03), 1.14, .25);
    // зеркала
    mk(g, new THREE.BoxGeometry(.24, .04, .06), plastic, s * (W / 2 + .12), 1.32, -1.15);
    mk(g, new THREE.BoxGeometry(.08, .17, .24), plastic, s * (W / 2 + .26), 1.36, -1.15, 0, s * .2);
    // расширители арок
    for (const z of [-1.65, 1.62]) { const fl = new THREE.Mesh(new THREE.TorusGeometry(.58, .045, 6, 16, Math.PI), plastic); fl.position.set(s * (W / 2 + .02), .44, z); fl.rotation.y = Math.PI / 2; fl.castShadow = true; g.add(fl); }
    // подножка
    mk(g, new THREE.BoxGeometry(.18, .04, 1.6), steel, s * (W / 2 + .05), .4, -.25);
    // фары и фонари
    mk(g, new THREE.BoxGeometry(.4, .14, .04), lamp, s * .62, .94, -2.67, 0, 0, 0, false);
    mk(g, new THREE.BoxGeometry(.08, .3, .05), tail, s * (W / 2 - .05), 1.0, 2.66, 0, 0, 0, false);
  }
  // решётка, бампер, номер, кенгурятник
  mk(g, new THREE.BoxGeometry(.78, .26, .05), plastic, 0, .9, -2.68);
  for (let i = 0; i < 4; i++) mk(g, new THREE.BoxGeometry(.74, .02, .02), chrome, 0, .8 + i * .065, -2.71, 0, 0, 0, false);
  mk(g, new THREE.BoxGeometry(1.92, .24, .18), steel, 0, .6, -2.74);
  mk(g, new THREE.BoxGeometry(.52, .11, .01), std(0xeeeeee, .4), 0, .6, -2.835, 0, 0, 0, false);
  mk(g, new THREE.BoxGeometry(1.9, .2, .14), steel, 0, .58, 2.72);
  for (const s of [-1, 1]) { mk(g, new THREE.CylinderGeometry(.03, .03, .6, 8), steel, s * .5, .92, -2.86); }
  mk(g, new THREE.CylinderGeometry(.03, .03, 1.04, 8).rotateZ(Math.PI / 2), steel, 0, 1.2, -2.86);
  // дуга безопасности и антенна
  const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-.86, 1.26, .78), new THREE.Vector3(-.82, 2.02, .78), new THREE.Vector3(-.5, 2.12, .78), new THREE.Vector3(.5, 2.12, .78), new THREE.Vector3(.82, 2.02, .78), new THREE.Vector3(.86, 1.26, .78)]), 24, .035, 8, false);
  mk(g, tube, steel);
  mk(g, new THREE.CylinderGeometry(.006, .01, 1.6, 4), plastic, .75, 2.9, .78);
  // груз в кузове: ящики с лентами, канистры
  const box = std(0x48502f, .75, .2), can = std(0x2f4a2a, .5, .4);
  mk(g, new THREE.BoxGeometry(.32, .2, .16), box, -.62, .87, 1.0); mk(g, new THREE.BoxGeometry(.32, .2, .16), box, -.62, .87, 1.2); mk(g, new THREE.BoxGeometry(.32, .2, .16), box, -.62, 1.07, 1.1);
  mk(g, new THREE.BoxGeometry(.18, .46, .34), can, .7, 1.0, 2.35); mk(g, new THREE.BoxGeometry(.18, .46, .34), can, .7, 1.0, 1.98);
  mk(g, new THREE.BoxGeometry(.5, .26, .8), std(0x5a5240, .95, 0), -.45, .9, 2.2);   // мешок/брезент
  // колёса: внешняя группа — поворот, внутренняя — вращение
  const tire = lathe([[.26, -.135], [.36, -.15], [.415, -.12], [.43, -.06], [.43, .06], [.415, .12], [.36, .15], [.26, .135]], 28).rotateZ(Math.PI / 2);
  const tireMat = std(0xffffff, .9, 0, { map: treadTex }); tireMat.map.repeat.set(1, 3);
  for (const [x, z] of [[-.88, -1.65], [.88, -1.65], [-.88, 1.62], [.88, 1.62]]) {
    const steer = new THREE.Group(); steer.position.set(x, .44, z); g.add(steer);
    const spin = new THREE.Group(); steer.add(spin);
    mk(spin, tire, tireMat);
    const side = Math.sign(x);
    mk(spin, new THREE.CylinderGeometry(.27, .27, .2, 22).rotateZ(Math.PI / 2), rim);
    mk(spin, new THREE.CylinderGeometry(.08, .1, .05, 12).rotateZ(Math.PI / 2), chrome, side * .11);
    for (let i = 0; i < 6; i++) { const sp = mk(spin, new THREE.BoxGeometry(.03, .42, .07), rim, side * .1); sp.rotation.x = i * Math.PI / 3; }
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + .5; mk(spin, new THREE.CylinderGeometry(.016, .016, .03, 6).rotateZ(Math.PI / 2), chrome, side * .125, Math.sin(a) * .13, Math.cos(a) * .13, 0, 0, 0, false); }
    truck.wheels.push({ steer, spin });
  }
  // турель ДШК на тумбе
  const ped = std(0x2a2c2a, .6, .6);
  mk(g, new THREE.CylinderGeometry(.09, .12, .78, 12), ped, 0, 1.15, 1.35);
  for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; mk(g, new THREE.BoxGeometry(.05, .05, .55), ped, Math.sin(a) * .2, .88, 1.35 + Math.cos(a) * .2, .5 * Math.cos(a) * 0 + .9, a, 0); }
  mk(g, new THREE.CylinderGeometry(.13, .13, .06, 16), ped, 0, 1.56, 1.35);
  const yawG = new THREE.Group(); yawG.position.set(0, 1.85, 1.35); g.add(yawG); truck.gunYawG = yawG;
  mk(yawG, new THREE.BoxGeometry(.32, .08, .22), ped, 0, -.25, 0);   // вертлюг
  for (const s of [-1, 1]) mk(yawG, new THREE.BoxGeometry(.03, .26, .14), ped, s * .14, -.13, 0);
  const pitchG = new THREE.Group(); yawG.add(pitchG); truck.gunPitchG = pitchG;
  const gun = new THREE.Group(); pitchG.add(gun); truck.gunModel = gun; buildDShK(gun);
  truck.muzzle.position.set(0, .02, -1.86); pitchG.add(truck.muzzle);
  g.traverse(o => { if (o.isMesh && o.castShadow === false && o.material !== glass) o.castShadow = true; });
}

// ---------- ДШК 12,7 мм ----------
export function buildDShK(p) {
  const blued = std(0x1b1c1d, .48, .7, { envMapIntensity: .2 }), worn = std(0x34373a, .5, .7), wood = std(0x4a2d1a, .7, 0), green = std(0x4c5532, .7, .25);
  // ствольная коробка
  mk(p, new THREE.BoxGeometry(.14, .17, .66), blued, 0, 0, .02);
  mk(p, new THREE.BoxGeometry(.15, .03, .6), worn, 0, .095, .02);   // крышка
  mk(p, new THREE.BoxGeometry(.04, .05, .3), worn, -.08, .02, .08);   // рукоять перезарядки
  mk(p, new THREE.CylinderGeometry(.025, .025, .06, 8).rotateZ(Math.PI / 2), worn, -.12, .02, .2);
  // затыльник и рукоятки-«рога» с гашеткой
  mk(p, new THREE.BoxGeometry(.2, .14, .05), blued, 0, -.01, .37);
  for (const s of [-1, 1]) { mk(p, new THREE.CylinderGeometry(.022, .022, .16, 8), wood, s * .13, -.03, .43, -.4, 0, s * .15); mk(p, new THREE.BoxGeometry(.06, .03, .03), blued, s * .1, .02, .39); }
  mk(p, new THREE.BoxGeometry(.1, .035, .02), worn, 0, -.02, .41, .3);   // гашетка
  // ствол с рёбрами радиатора и дульным тормозом
  mk(p, new THREE.CylinderGeometry(.032, .032, 1.34, 14).rotateX(Math.PI / 2), blued, 0, .02, -.98);
  const fin = new THREE.CylinderGeometry(.05, .05, .012, 18).rotateX(Math.PI / 2);
  for (let i = 0; i < 16; i++) mk(p, fin, blued, 0, .02, -.36 - i * .032);
  mk(p, new THREE.CylinderGeometry(.034, .034, .5, 14).rotateX(Math.PI / 2), worn, 0, .02, -.6);
  mk(p, new THREE.CylinderGeometry(.018, .018, .52, 8).rotateX(Math.PI / 2), blued, 0, -.045, -.62);   // газовая трубка
  const brake = latheZ([[.03, -1.68], [.058, -1.68], [.058, -1.73], [.045, -1.735], [.045, -1.76], [.058, -1.765], [.058, -1.82], [.03, -1.82]].map(([r, y]) => [r, -y]), 18);
  mk(p, brake, blued, 0, .02, 0);
  // кольцевой зенитный прицел и мушка
  // зенитный кольцевой прицел на высоких стойках: глаз в 1,2 м за кольцом, радиусы колец = упреждение 100 и 200 км/ч
  const SH = .3, L = 1.2, R1 = L * 27.8 / 840, R2 = L * 55.6 / 840;
  mk(p, new THREE.TorusGeometry(R2, .0028, 6, 40), worn, 0, SH, -.42, 0, 0, 0, false);
  mk(p, new THREE.TorusGeometry(R1, .0024, 6, 32), worn, 0, SH, -.42, 0, 0, 0, false);
  for (const r of [0, Math.PI / 2]) mk(p, new THREE.BoxGeometry(R2 * 2, .0018, .002), worn, 0, SH, -.42, 0, 0, r, false);
  mk(p, new THREE.BoxGeometry(.008, SH - R2 - .05, .008), worn, 0, (SH - R2 + .05) / 2, -.42);   // стойка кольца
  mk(p, new THREE.TorusGeometry(.0055, .0016, 6, 16), worn, 0, SH, .2, 0, 0, 0, false);   // диоптр целика
  mk(p, new THREE.BoxGeometry(.006, SH - .11 - .006, .006), worn, 0, (SH + .11 - .006) / 2, .2);
  mk(p, new THREE.BoxGeometry(.01, .04, .01), worn, 0, .07, -1.6);
  // патронный короб с лентой
  mk(p, new THREE.BoxGeometry(.13, .2, .3), green, -.17, -.06, .02);
  mk(p, new THREE.BoxGeometry(.02, .02, .18), std(0x9a7a2a, .35, .9), -.1, .05, .02);
  const belt = std(0xb08a35, .35, .85);
  for (let i = 0; i < 5; i++) mk(p, new THREE.CylinderGeometry(.009, .009, .11, 6).rotateZ(Math.PI / 2), belt, -.11 + i * .0, .055 - i * .012, -.05 + i * .03, 0, 0, 0, false);
  // крепление к вертлюгу
  mk(p, new THREE.BoxGeometry(.06, .1, .12), blued, 0, -.12, .02);
}

// ---------- АК-74 ----------
export function buildAK(ak) {
  const steel = std(0x1a1a1a, .5, .55, { envMapIntensity: .15 }), plum = std(0x5a2618, .55, .05), blk = std(0x111213, .6, .3), wood = std(0x6a3518, .5, .02);
  const add = (geo, mat, x, y, z, rx = 0) => mk(ak, geo, mat, x, y, z, rx, 0, 0, false);
  add(new THREE.BoxGeometry(.05, .065, .3), steel, 0, 0, .01);
  add(new THREE.BoxGeometry(.046, .025, .28), steel, 0, .044, .02);   // крышка ствольной коробки
  add(new THREE.BoxGeometry(.012, .012, .1), steel, .028, .02, .06);   // рукоять затвора
  add(new THREE.BoxGeometry(.008, .03, .12), steel, .027, -.012, .02);   // переводчик
  add(new THREE.BoxGeometry(.056, .052, .2), plum, 0, -.008, -.25);   // цевьё
  add(new THREE.BoxGeometry(.046, .03, .19), plum, 0, .042, -.24);   // накладка газовой трубки
  add(new THREE.CylinderGeometry(.011, .011, .3, 10).rotateX(Math.PI / 2), steel, 0, .012, -.46);
  add(new THREE.CylinderGeometry(.009, .009, .13, 8).rotateX(Math.PI / 2), steel, 0, .04, -.4);
  add(new THREE.CylinderGeometry(.018, .018, .08, 12).rotateX(Math.PI / 2), steel, 0, .012, -.64);   // ДТК АК-74
  add(new THREE.BoxGeometry(.039, .006, .03), blk, 0, .029, -.64);
  add(new THREE.BoxGeometry(.03, .02, .02), steel, 0, .03, -.57); add(new THREE.BoxGeometry(.006, .03, .006), steel, 0, .052, -.57);   // мушка
  add(new THREE.BoxGeometry(.04, .02, .06), steel, 0, .06, -.13);   // целик
  // изогнутый магазин
  const mag = new THREE.Shape(); mag.moveTo(-.028, 0); mag.lineTo(.03, 0); mag.quadraticCurveTo(.035, -.12, .1, -.2); mag.lineTo(.05, -.23); mag.quadraticCurveTo(-.02, -.14, -.028, 0);
  const mg = new THREE.ExtrudeGeometry(mag, { depth: .03, bevelEnabled: true, bevelThickness: .004, bevelSize: .004, bevelSegments: 1 }).translate(0, 0, -.015).rotateY(Math.PI / 2);
  add(mg, std(0x7a3214, .5, .05), 0, -.03, -.06);
  add(new THREE.BoxGeometry(.04, .1, .045), blk, 0, -.08, .12, -.3);   // пистолетная рукоять
  add(new THREE.BoxGeometry(.012, .005, .07), steel, 0, -.04, .05);   // скоба
  // приклад
  const st = new THREE.Shape(); st.moveTo(0, 0); st.lineTo(.27, -.04); st.lineTo(.27, -.13); st.lineTo(.2, -.12); st.quadraticCurveTo(.08, -.07, 0, -.045);
  const sg = new THREE.ExtrudeGeometry(st, { depth: .042, bevelEnabled: true, bevelThickness: .006, bevelSize: .006, bevelSegments: 2 }).translate(0, 0, -.021).rotateY(-Math.PI / 2);
  add(sg, wood, 0, .02, .16);
  add(new THREE.BoxGeometry(.046, .09, .012), blk, 0, -.055, .43);
  ak.scale.setScalar(.8);
}

// ---------- ПЗРК 9К38 «Игла» (вид от первого лица) ----------
export function buildIgla(ig) {
  const tubeTex = canvasTex(256, 512, (x, w, h) => {   // олива, потёртости, трафаретная маркировка
    x.fillStyle = '#5b6440'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) { x.fillStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '200,200,170'},${Math.random() * .08})`; x.fillRect(Math.random() * w, Math.random() * h, 2, 3); }
    x.save(); x.translate(w * .72, h * .55); x.rotate(-Math.PI / 2); x.fillStyle = 'rgba(235,232,215,.85)'; x.font = 'bold 22px monospace'; x.fillText('9П39  9М39', -90, 0); x.font = 'bold 14px monospace'; x.fillText('ПАРТИЯ 07-24  №1183', -90, 22); x.restore();
    x.fillStyle = 'rgba(20,20,10,.5)'; x.fillRect(0, h * .3, w, 6); x.fillRect(0, h * .78, w, 6);
  });
  const tubeM = std(0x8c8c84, .78, .05, { map: tubeTex, envMapIntensity: .25 }), dark = std(0x1d211a, .7, .3), grip = std(0x2a2d24, .8, .1), metal = std(0x3a3d3a, .45, .7);
  const lens = new THREE.MeshStandardMaterial({ color: 0x0a0f14, roughness: .05, metalness: .3 });
  const lampOff = new THREE.MeshBasicMaterial({ color: 0x401a00 });
  const OX = .11, OY = -.08;   // ось трубы правее и ниже глаза: прицел слева на кронштейнах
  const T = new THREE.Group(); T.position.set(OX, OY, 0); ig.add(T); ig.userData.tube = T;
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => mk(T, geo, mat, x, y, z, rx, ry, rz, false);
  add(latheZ([[.044, -.55], [.05, -.52], [.05, -.42], [.037, -.38], [.037, 1.1], [.043, 1.14], [.043, 1.2], [.035, 1.21]], 22), tubeM, 0, 0, 0);
  for (const z of [-.3, .1, .62]) add(new THREE.CylinderGeometry(.04, .04, .03, 22).rotateX(Math.PI / 2), dark, 0, 0, -z);   // бандажи
  add(new THREE.CircleGeometry(.036, 22).rotateY(Math.PI), std(0xa9a595, .5, .1), 0, 0, -1.215);   // крышка-заглушка
  // пусковой механизм с рукоятью
  add(new THREE.BoxGeometry(.06, .08, .3), grip, 0, -.07, -.1);
  add(new THREE.BoxGeometry(.045, .12, .055), grip, 0, -.15, .0, .3);
  add(new THREE.BoxGeometry(.008, .03, .02), metal, 0, -.12, -.06);   // спуск
  add(new THREE.TorusGeometry(.025, .004, 4, 12, Math.PI), metal, 0, -.11, -.04, 0, Math.PI / 2, Math.PI);
  // наземный источник питания
  add(new THREE.CylinderGeometry(.02, .02, .13, 12).rotateX(Math.PI / 2 - .5), dark, 0, -.1, -.33);
  add(new THREE.CylinderGeometry(.022, .022, .02, 12).rotateX(Math.PI / 2 - .5), metal, 0, -.13, -.39);
  // плечевой упор
  add(new THREE.BoxGeometry(.06, .07, .12), std(0x161616, .95, 0), 0, -.05, .4);
  // прицел: передняя рамка с лампой, задний визир
  const arm = std(0x2c3320, .7, .2);
  add(new THREE.BoxGeometry(.03, .022, .09), arm, -.03, .022, -.62);   // основание прицела на трубе
  for (const z of [-.62, -.25]) { add(new THREE.BoxGeometry(OX - .04, .005, .008), arm, -OX / 2 - .02, -OY, z); add(new THREE.BoxGeometry(.005, -OY - .03, .008), arm, -.042, (-OY + .03) / 2, z); }
  const F = new THREE.Group(); F.position.set(-OX, -OY, -.62); T.add(F);
  for (const [w, h, x, y] of [[.05, .004, 0, .022], [.05, .004, 0, -.022], [.004, .048, .025, 0], [.004, .048, -.025, 0]]) mk(F, new THREE.BoxGeometry(w, h, .004), metal, x, y, 0, 0, 0, 0, false);
  mk(F, new THREE.BoxGeometry(.004, .004, .004), metal, 0, 0, 0, 0, 0, 0, false);
  mk(F, new THREE.BoxGeometry(.004, .05, .006), metal, .02, -.047, 0, 0, 0, 0, false);
  const lamp = mk(F, new THREE.SphereGeometry(.006, 8, 6), lampOff, -.034, .018, .004, 0, 0, 0, false); ig.userData.lamp = lamp;
  const R = new THREE.Group(); R.position.set(-OX, -OY, -.25); T.add(R);
  mk(R, new THREE.TorusGeometry(.009, .0025, 6, 16), metal, 0, 0, 0, 0, 0, 0, false);
  mk(R, new THREE.BoxGeometry(.004, .035, .006), metal, 0, -.026, 0, 0, 0, 0, false);
  add(new THREE.CircleGeometry(.03, 16).rotateY(Math.PI), lens, 0, 0, -1.218); void lens;
}
export function iglaLamp(ig, mode) {   // 0 — выкл, 1 — мигает (захват идёт), 2 — горит (захват)
  const l = ig.userData.lamp; if (!l) return;
  const on = mode === 2 || (mode === 1 && (performance.now() / 160 | 0) % 2 === 0);
  if (!l.userData.on) { l.userData.on = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .55, .1).multiplyScalar(3), toneMapped: false }); l.userData.off = l.material; }
  l.material = on ? l.userData.on : l.userData.off;
}

// ---------- ракета 9М39 ----------
export function buildMissile(g) {
  const body = std(0x55603d, .55, .2), nose = std(0x3a3a36, .4, .3), metal = std(0x8a8d90, .35, .8);
  mk(g, new THREE.CylinderGeometry(.036, .036, 1.4, 12).rotateX(Math.PI / 2), body, 0, 0, .05, 0, 0, 0, false);
  mk(g, latheZ([[.036, .65], [.032, .74], [.022, .8], [.0, .84]], 12), nose, 0, 0, 0, 0, 0, 0, false);
  mk(g, new THREE.CylinderGeometry(.003, .003, .12, 4).rotateX(Math.PI / 2), metal, 0, 0, -.88, 0, 0, 0, false);   // «тренога» — аэродинамическая игла
  for (let i = 0; i < 2; i++) mk(g, new THREE.BoxGeometry(i ? .002 : .09, i ? .09 : .002, .05), body, 0, 0, -.55, 0, 0, 0, false);   // рули
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; mk(g, new THREE.BoxGeometry(.002, .085, .12), body, Math.sin(a) * .07, Math.cos(a) * .07, .66, 0, 0, -a, false); }
  mk(g, new THREE.CylinderGeometry(.03, .026, .05, 12).rotateX(Math.PI / 2), metal, 0, 0, .77, 0, 0, 0, false);
}

// ---------- «Герань-2» ----------
function geranBody(g, mat, dark, opts = {}) {
  // фюзеляж: оживальный нос, цилиндр, сужение к мотору
  mk(g, latheZ([[0, 1.72], [.09, 1.68], [.17, 1.55], [.22, 1.32], [.235, 1.0], [.24, .0], [.235, -.9], [.2, -1.35], [.14, -1.6], [.11, -1.7]], 22), mat);
  // треугольное крыло с утолщённым профилем
  const wing = shape([[0, -.55], [1.24, .95], [1.26, 1.22], [.5, 1.32], [-.5, 1.32], [-1.26, 1.22], [-1.24, .95]]);
  const wg = new THREE.ExtrudeGeometry(wing, { depth: .03, bevelEnabled: true, bevelThickness: .025, bevelSize: .02, bevelSegments: 2 }).rotateX(Math.PI / 2).translate(0, .04, 0);
  mk(g, wg, mat);
  // законцовки: вертикальные кили вверх и вниз
  for (const s of [-1, 1]) {
    const fin = shape([[.95, 0], [1.4, 0], [1.42, .34], [1.18, .34]]);
    const fg = new THREE.ExtrudeGeometry(fin, { depth: .025, bevelEnabled: false }).rotateY(-Math.PI / 2);
    mk(g, fg, mat, s * 1.25 + .0125, .02, 0);
    mk(g, fg, mat, s * 1.25 - .0125, .02, 0, 0, 0, Math.PI).scale.set(1, .55, 1);
    mk(g, new THREE.BoxGeometry(.012, .012, .5), dark, s * 1.0, .06, 1.25);   // элероны
  }
  // носовые антенны спутниковой навигации и обтекатель
  mk(g, new THREE.CylinderGeometry(.06, .06, .02, 12), dark, 0, .23, -.6);
  for (const s of [-1, 1]) mk(g, new THREE.BoxGeometry(.01, .12, .03), dark, s * .08, .26, -.2);
  if (!opts.jet) {
    // двигатель MD550: оребрённые цилиндры, глушитель
    mk(g, new THREE.CylinderGeometry(.12, .14, .2, 14).rotateX(Math.PI / 2), dark, 0, 0, 1.78);
    for (let i = 0; i < 4; i++) mk(g, new THREE.CylinderGeometry(.16, .16, .01, 14).rotateX(Math.PI / 2), dark, 0, 0, 1.72 + i * .035);
    mk(g, new THREE.CylinderGeometry(.03, .03, .26, 8).rotateZ(Math.PI / 2), std(0x5a4030, .6, .6), 0, -.13, 1.75);
    const prop = new THREE.Group(); prop.position.z = 1.93; prop.name = 'prop'; g.add(prop);
    const blade = new THREE.Shape(); blade.moveTo(-.035, 0); blade.lineTo(.04, 0); blade.lineTo(.03, .37); blade.quadraticCurveTo(0, .4, -.025, .37);
    const bg = new THREE.ExtrudeGeometry(blade, { depth: .012, bevelEnabled: false });
    for (let i = 0; i < 2; i++) { const b = mk(prop, bg, std(0x2a2318, .5, .1), 0, 0, 0, 0, .35, i * Math.PI); void b; }
    mk(prop, new THREE.ConeGeometry(.05, .08, 10).rotateX(Math.PI / 2), dark, 0, 0, .04);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(.4, 24), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: .16, depthWrite: false, side: THREE.DoubleSide })); prop.add(disc);
  } else {
    // реактивная «Герань-3»: турбореактивный двигатель над хвостом, без винта
    const prop = new THREE.Group(); prop.name = 'prop'; g.add(prop);
    mk(g, latheZ([[.0, .9], [.1, .86], [.14, .7], [.15, .2], [.14, -.4], [.12, -.52]], 18), std(0x6a6d70, .35, .8), 0, .3, 1.15);
    mk(g, new THREE.BoxGeometry(.04, .2, .6), mat, 0, .18, 1.2);
    const noz = new THREE.Mesh(new THREE.CircleGeometry(.1, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .45, .15).multiplyScalar(2.5), toneMapped: false })); noz.position.set(0, .3, 1.7); g.add(noz);
  }
}
export function buildGeran(g) { const mat = std(0x8e9399, .55, .25, { map: grime }); geranBody(g, mat, std(0x151617, .7, .3)); g.traverse(o => { if (o.isMesh) o.castShadow = true; }); }
export function buildGeranJet(g) { const mat = std(0xa3a8ad, .45, .35, { map: grime }); geranBody(g, mat, std(0x151617, .7, .3), { jet: true }); g.scale.set(1.08, 1.08, 1.18); g.traverse(o => { if (o.isMesh) o.castShadow = true; }); }

// ---------- FPV-дрон с выстрелом ПГ-7 ----------
export function buildFpv(g) {
  const carbon = std(0x161718, .45, .4), motor = std(0x2a2c2e, .35, .8), red = std(0x8a1a14, .5, .3), olive = std(0x4a5532, .6, .2), cam = std(0x0b0b0b, .4, .3);
  // рама X
  for (const a of [Math.PI / 4, -Math.PI / 4]) mk(g, new THREE.BoxGeometry(.03, .012, .5), carbon, 0, 0, 0, 0, a, 0);
  mk(g, new THREE.BoxGeometry(.09, .008, .14), carbon, 0, .008, 0); mk(g, new THREE.BoxGeometry(.09, .008, .14), carbon, 0, .045, 0);
  for (const [x, z] of [[.03, .05], [-.03, .05], [.03, -.05], [-.03, -.05]]) mk(g, new THREE.CylinderGeometry(.004, .004, .036, 4), motor, x, .026, z);
  // АКБ сверху на ремне
  mk(g, new THREE.BoxGeometry(.055, .035, .11), std(0x2b2f3a, .5, .2), 0, .07, .0);
  mk(g, new THREE.BoxGeometry(.06, .038, .012), red, 0, .07, .01);
  // курсовая камера под углом и антенны
  mk(g, new THREE.BoxGeometry(.022, .022, .022), cam, 0, .028, -.07, .45);
  mk(g, new THREE.CircleGeometry(.007, 10).rotateY(Math.PI), std(0x223344, .05, .5), 0, .033, -.082, .45);
  for (const s of [-1, 1]) mk(g, new THREE.CylinderGeometry(.002, .002, .1, 4), carbon, s * .025, .07, .09, -.6, 0, s * .3);
  // моторы с пропеллерами
  for (const [x, z] of [[.178, .178], [-.178, .178], [.178, -.178], [-.178, -.178]]) {
    mk(g, new THREE.CylinderGeometry(.022, .022, .024, 12), motor, x, .016, z);
    mk(g, new THREE.CylinderGeometry(.006, .006, .02, 6), motor, x, .036, z);
    const pr = new THREE.Mesh(new THREE.CircleGeometry(.09, 18).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x555555, transparent: true, opacity: .28, side: THREE.DoubleSide, depthWrite: false })); pr.position.set(x, .045, z); g.add(pr);
  }
  // ПГ-7 под рамой: головная часть, корпус, стабилизатор
  mk(g, latheZ([[.0, .25], [.025, .22], [.04, .14], [.042, .07], [.03, .02], [.018, -.01], [.018, -.17], [.024, -.2]], 14), olive, 0, -.055, -.03);
  mk(g, new THREE.CylinderGeometry(.005, .005, .05, 4).rotateX(Math.PI / 2), motor, 0, -.055, -.3);
  mk(g, new THREE.BoxGeometry(.06, .02, .02), carbon, 0, -.022, -.02);
  for (const s of [-1, 1]) mk(g, new THREE.BoxGeometry(.004, .04, .07), carbon, s * .03, -.03, .03);
  g.scale.setScalar(1.25);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
}

// ---------- FPV-перехватчик: обтекаемый корпус, 5-дюймовые винты, боевая часть, антенны или катушка оптоволокна ----------
export function buildInterceptor(g) {
  const carbon = std(0x141516, .45, .4), shell = std(0x3a4148, .4, .35, { map: grime }), motor = std(0x2a2c2e, .35, .8), warm = std(0x6b2a20, .5, .2), cam = std(0x0b0b0b, .4, .3);
  for (const a of [Math.PI / 4, -Math.PI / 4]) mk(g, new THREE.BoxGeometry(.022, .01, .3), carbon, 0, 0, 0, 0, a, 0);
  mk(g, latheZ([[0, .2], [.03, .18], [.045, .1], [.048, 0], [.042, -.1], [.025, -.16], [.012, -.18]], 16), shell, 0, .03, 0);   // кокон
  mk(g, new THREE.CylinderGeometry(.022, .022, .07, 12).rotateX(Math.PI / 2), warm, 0, -.012, -.15);   // боевая часть
  mk(g, new THREE.BoxGeometry(.018, .018, .018), cam, 0, .05, -.17, .5);
  for (const [x, z] of [[.106, .106], [-.106, .106], [.106, -.106], [-.106, -.106]]) {
    mk(g, new THREE.CylinderGeometry(.016, .016, .02, 12), motor, x, .012, z);
    const pr = new THREE.Mesh(new THREE.CircleGeometry(.064, 18).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x777777, transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false })); pr.position.set(x, .026, z); pr.name = 'prop'; g.add(pr);
  }
  const ant = new THREE.Group(); ant.name = 'ant'; g.add(ant);
  for (const s of [-1, 1]) mk(ant, new THREE.CylinderGeometry(.0025, .0025, .09, 4), carbon, s * .02, .08, .13, -.7, 0, s * .4);
  const spool = new THREE.Group(); spool.name = 'spool'; g.add(spool);
  mk(spool, new THREE.CylinderGeometry(.04, .04, .07, 18).rotateZ(Math.PI / 2), std(0xd8d4c4, .5, .1), 0, -.045, .1);
  mk(spool, new THREE.CylinderGeometry(.046, .046, .006, 18).rotateZ(Math.PI / 2), carbon, .037, -.045, .1); mk(spool, new THREE.CylinderGeometry(.046, .046, .006, 18).rotateZ(Math.PI / 2), carbon, -.037, -.045, .1);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
}

// ---------- пост оператора на крыше: мешки, мачта с антенной, стол, площадка, ящики ----------
export function buildRoofPost(g, w, d) {
  const bag = std(0x7a6a4a, .95, 0), dark = std(0x26282a, .6, .5), wood = std(0x6a5236, .85, 0), olive = std(0x4b5532, .75, .2), pad = std(0x8a3a1a, .7, .1);
  const ex = w / 2;   // пост у торца дома, лицом к центру
  for (let i = 0; i < 9; i++) { const a = -1.1 + i * .275; mk(g, new THREE.BoxGeometry(.75, .32, .42), bag, ex - 4 + Math.cos(a) * 2.6, .16, Math.sin(a) * 2.6, 0, -a, 0); mk(g, new THREE.BoxGeometry(.75, .32, .42), bag, ex - 4 + Math.cos(a + .14) * 2.6, .48, Math.sin(a + .14) * 2.6, 0, -a - .14, 0); }
  // мачта с панельными антеннами
  mk(g, new THREE.CylinderGeometry(.04, .05, 5, 8), dark, ex - 2, 2.5, d / 2 - 1.2);
  for (const r of [0, 2.1, 4.2]) mk(g, new THREE.BoxGeometry(.3, .5, .06), std(0xdedede, .5, .1), ex - 2 + Math.sin(r) * .15, 4.6, d / 2 - 1.2 + Math.cos(r) * .15, 0, r, 0);
  mk(g, new THREE.CylinderGeometry(.01, .01, 1.4, 4), dark, ex - 2, 5.6, d / 2 - 1.2);
  // стол, ноутбук, кейс с очками
  mk(g, new THREE.BoxGeometry(1.2, .05, .6), wood, ex - 5.5, .75, -1.6); for (const [x, z] of [[-.55, -.25], [.55, -.25], [-.55, .25], [.55, .25]]) mk(g, new THREE.BoxGeometry(.04, .75, .04), dark, ex - 5.5 + x, .375, -1.6 + z);
  mk(g, new THREE.BoxGeometry(.34, .02, .24), dark, ex - 5.7, .79, -1.6); mk(g, new THREE.BoxGeometry(.34, .22, .015), dark, ex - 5.7, .9, -1.72, -.25);
  mk(g, new THREE.BoxGeometry(.3, .12, .24), olive, ex - 5.1, .83, -1.55);
  // стартовая площадка и ящики с запасными перехватчиками
  mk(g, new THREE.BoxGeometry(1.1, .04, 1.1), pad, ex - 8, .02, 0);
  for (let i = 0; i < 3; i++) mk(g, new THREE.BoxGeometry(.6, .3, .45), olive, ex - 6.5, .15 + i * .31, 2.2);
  mk(g, new THREE.CylinderGeometry(.18, .18, .26, 16), std(0xd8d4c4, .5, .1), ex - 5.6, .13, 2.3);   // катушки оптоволокна
  return new THREE.Vector3(ex - 8, .05, 0);   // где стоит перехватчик
}


// ---------- городские машины: седан, хэтчбек, «Газель» (одна геометрия с цветами вершин: 1 — краска, тёмное — стёкла и шины) ----------
function tint(g, v) { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); const a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = v[0]; a[i + 1] = v[1]; a[i + 2] = v[2]; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; }
function sideExtrude(pts, width, arches, bevel = .05) {
  const sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) { const [z, y] = pts[i]; sh.lineTo(z, y); }
  // низ с арками колёс: от заднего края к переднему
  const bot = pts[pts.length - 1][1], [za, zb] = arches, r = .4;
  sh.lineTo(pts[pts.length - 1][0], bot);
  sh.lineTo(zb + r + .04, bot); sh.absarc(zb, bot, r, 0, Math.PI, false); sh.lineTo(za + r + .04, bot); sh.absarc(za, bot, r, 0, Math.PI, false); sh.lineTo(pts[0][0], bot);
  return new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 }).rotateY(-Math.PI / 2).translate(width / 2, 0, 0);
}
function glassExtrude(pts, width) { const sh = new THREE.Shape(); pts.forEach(([z, y], i) => i ? sh.lineTo(z, y) : sh.moveTo(z, y)); return new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(width / 2, 0, 0); }
function wheelsGeo(zs, x, r = .31) { const out = []; for (const z of zs) for (const s of [-1, 1]) { out.push(tint(new THREE.CylinderGeometry(r, r, .2, 14).rotateZ(Math.PI / 2).translate(s * x, r, z), [.06, .06, .06])); out.push(tint(new THREE.CylinderGeometry(r * .55, r * .55, .21, 10).rotateZ(Math.PI / 2).translate(s * x, r, z), [.55, .55, .58])); } return out; }
function lights(zf, zr, yf, x, w = .3) { return [tint(new THREE.BoxGeometry(w, .1, .04).translate(-x, yf, zf), [3, 3, 2.8]), tint(new THREE.BoxGeometry(w, .1, .04).translate(x, yf, zf), [3, 3, 2.8]), tint(new THREE.BoxGeometry(w, .1, .04).translate(-x, yf, zr), [2, .1, .08]), tint(new THREE.BoxGeometry(w, .1, .04).translate(x, yf, zr), [2, .1, .08])]; }
export function carGeometries() {
  // вперёд — −Z; z — вдоль, y — вверх
  const sedan = mergeGeometries([
    tint(sideExtrude([[2.3, .62], [2.18, .86], [1.25, .94], [.7, 1.38], [-.4, 1.4], [-1.05, .96], [-2.1, .84], [-2.32, .6]], 1.66, [1.36, -1.36]), [1, 1, 1]),
    tint(glassExtrude([[1.29, .94], [.74, 1.355], [-.44, 1.37], [-1.14, .95]], 1.8), [.08, .09, .1]),
    ...wheelsGeo([1.36, -1.36], .78), ...lights(-2.36, 2.33, .7, .58),
    tint(new THREE.BoxGeometry(1.7, .14, .1).translate(0, .4, -2.32), [.12, .12, .12]), tint(new THREE.BoxGeometry(1.7, .14, .1).translate(0, .4, 2.3), [.12, .12, .12])
  ].map(g => fixCar(g)));
  const hatch = mergeGeometries([
    tint(sideExtrude([[1.95, .62], [1.98, 1.0], [1.7, 1.42], [-.35, 1.45], [-.95, .98], [-1.9, .84], [-2.0, .6]], 1.64, [1.22, -1.25]), [1, 1, 1]),
    tint(glassExtrude([[2.01, 1.0], [1.72, 1.405], [-.39, 1.425], [-1.0, .97]], 1.78), [.08, .09, .1]),
    ...wheelsGeo([1.22, -1.25], .77, .3), ...lights(-2.04, 2.0, .72, .56)
  ].map(g => fixCar(g)));
  const van = mergeGeometries([
    tint(sideExtrude([[2.7, .7], [2.7, 2.25], [-1.3, 2.28], [-1.75, 1.6], [-2.55, 1.05], [-2.62, .7]], 1.92, [1.6, -1.6], .06), [1, 1, 1]),
    tint(glassExtrude([[-1.45, 2.08], [-1.83, 1.5], [-1.84, 1.3], [-.9, 1.3], [-.9, 2.08]], 2.08), [.08, .09, .1]),
    tint(new THREE.BoxGeometry(2.07, .45, 3.0).translate(0, 1.65, .95), [.09, .1, .11]),
    ...wheelsGeo([1.6, -1.6], .82, .36), ...lights(-2.66, 2.74, .85, .66)
  ].map(g => fixCar(g)));
  return { sedan, hatch, van };
}
function fixCar(g) { // арки «за пределами» (z = 9) у стёкол — просто срезаем низ, оставляя только полосу стёкол
  return g.index ? g.toNonIndexed() : g;
}

// ---------- солдат с автоматом (поворачивается всем телом, руки держат АК) ----------
export function buildSoldier(g, kind = 'army', shield = false) {
  // army — камуфляж; terror — тёмная одежда и балаклава; police — тёмно-синяя форма, шлем со стеклом, бронежилет
  const army = kind === 'army', terror = kind === 'terror', police = kind === 'police', civil = kind === 'civil';
  const cloth = std(army ? 0xffffff : terror ? 0x2b2b2e : civil ? 0x48566a : 0x1d2940, .92, 0, army ? { map: camoTex } : {});
  const vestM = std(army ? 0x4a5034 : terror ? 0x1c1d1f : civil ? 0x7a5a3a : 0x111827, .85, .05), skin = std(0xc49478, .65, 0), boot = std(0x161616, .7, .1);
  const helmM = std(army ? 0x4c5538 : police ? 0x141b2a : 0x161616, .45, .25), glove = std(0x1a1a1a, .8, 0), metal = std(0x161718, .45, .6), wood = std(0x6a3518, .55, 0);
  const cap = (r, len, mat, x, y, z, rx = 0, ry = 0, rz = 0, p = body) => mk(p, new THREE.CapsuleGeometry(r, len, 6, 12), mat, x, y, z, rx, ry, rz);
  const body = new THREE.Group(); g.add(body); g.userData.body = body;
  // ноги с суставами: бедро → колено → голень и ботинок (для приседания и бега)
  const legs = []; g.userData.legs = legs;
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * .1, .96, 0); body.add(hip);
    cap(.078, .3, cloth, 0, -.18, 0, 0, 0, s * .03, hip);
    const knee = new THREE.Group(); knee.position.set(0, -.4, 0); hip.add(knee);
    cap(.064, .3, cloth, 0, -.2, .01, 0, 0, 0, knee);
    if (police || army) mk(knee, new THREE.SphereGeometry(.07, 10, 8), vestM, 0, .0, -.06).scale.set(1, .8, .6);   // наколенники
    mk(knee, new THREE.CapsuleGeometry(.055, .14, 4, 10).rotateX(Math.PI / 2), boot, 0, -.49, -.04);
    legs.push({ hip, knee });
  }
  // таз и торс
  cap(.14, .12, cloth, 0, .98, 0, 0, 0, Math.PI / 2).scale.set(1, 1, .75);
  const torso = cap(.165, .3, cloth, 0, 1.28, 0); torso.scale.set(1.05, 1, .72);
  // бронежилет с подсумками
  const vest = new THREE.Shape(); vest.moveTo(-.17, -.2); vest.lineTo(.17, -.2); vest.quadraticCurveTo(.2, .1, .14, .24); vest.lineTo(-.14, .24); vest.quadraticCurveTo(-.2, .1, -.17, -.2);
  const vg = new THREE.ExtrudeGeometry(vest, { depth: .26, bevelEnabled: true, bevelThickness: .03, bevelSize: .03, bevelSegments: 3 }).translate(0, 0, -.13);
  mk(body, vg, vestM, 0, 1.28, 0);
  for (let i = 0; i < 3; i++) mk(body, new THREE.CapsuleGeometry(.035, .06, 4, 8), vestM, -.1 + i * .1, 1.14, -.17);
  if (police) { const lab = new THREE.Mesh(new THREE.PlaneGeometry(.26, .06), new THREE.MeshBasicMaterial({ map: canvasTex(128, 32, (x, w, h) => { x.fillStyle = '#111827'; x.fillRect(0, 0, w, h); x.fillStyle = '#e8e8e8'; x.font = 'bold 22px sans-serif'; x.textAlign = 'center'; x.fillText('ПОЛИЦИЯ', w / 2, 24); }) })); lab.position.set(0, 1.36, .19); body.add(lab); }
  mk(body, new THREE.CapsuleGeometry(.12, .16, 4, 10), std(army ? 0x4a4f36 : 0x1a1d22, .9, 0), 0, 1.3, .19).scale.set(1.1, 1, .6);   // рюкзак
  // шея, голова, шлем
  cap(.05, .05, terror ? cloth : skin, 0, 1.57, 0);
  const head = mk(body, new THREE.SphereGeometry(.1, 16, 12), terror ? std(0x18181a, .95, 0) : skin, 0, 1.68, 0); head.scale.set(.92, 1.05, 1);
  if (terror) { mk(body, new THREE.BoxGeometry(.13, .03, .02), std(0xc49478, .65, 0), 0, 1.7, -.095); }   // прорезь балаклавы
  else if (!civil) {
    mk(body, new THREE.SphereGeometry(.122, 16, 10, 0, Math.PI * 2, 0, Math.PI * .55), helmM, 0, 1.7, 0).scale.set(1, .95, 1.06);
    if (police) mk(body, new THREE.SphereGeometry(.125, 14, 8, -Math.PI * .7, Math.PI * .4, Math.PI * .35, Math.PI * .3), new THREE.MeshStandardMaterial({ color: 0x223344, roughness: .05, metalness: .5, transparent: true, opacity: .55 }), 0, 1.68, -.01);
    else mk(body, new THREE.BoxGeometry(.15, .035, .02), std(0x222222, .3, .5), 0, 1.69, -.1);
  }
  // руки держат автомат
  const arms = new THREE.Group(); arms.position.set(0, 1.42, 0); body.add(arms); g.userData.arms = arms;
  cap(.05, .2, cloth, .19, -.08, -.06, -.5, 0, .25, arms); cap(.045, .2, cloth, .14, -.12, -.24, -1.45, 0, .5, arms);
  cap(.05, .2, cloth, -.18, -.06, -.08, -.7, 0, -.35, arms); cap(.045, .22, cloth, -.08, -.08, -.32, -1.5, 0, -.6, arms);
  mk(arms, new THREE.SphereGeometry(.04, 8, 6), glove, .08, -.12, -.33); mk(arms, new THREE.SphereGeometry(.04, 8, 6), glove, -.01, -.06, -.45);
  const ak = new THREE.Group(); ak.position.set(.05, -.06, -.28); arms.add(ak);
  mk(ak, new THREE.BoxGeometry(.045, .065, .28), metal, 0, 0, 0); mk(ak, new THREE.CylinderGeometry(.011, .011, .32, 8).rotateX(Math.PI / 2), metal, 0, .012, -.3);
  mk(ak, new THREE.CylinderGeometry(.017, .017, .06, 10).rotateX(Math.PI / 2), metal, 0, .012, -.47);
  mk(ak, new THREE.BoxGeometry(.05, .05, .18), terror ? metal : wood, 0, -.004, -.2);
  const mag = new THREE.Shape(); mag.moveTo(-.022, 0); mag.lineTo(.024, 0); mag.quadraticCurveTo(.03, -.1, .085, -.17); mag.lineTo(.045, -.19); mag.quadraticCurveTo(-.015, -.12, -.022, 0);
  mk(ak, new THREE.ExtrudeGeometry(mag, { depth: .026, bevelEnabled: false }).translate(0, 0, -.013).rotateY(Math.PI / 2), std(0x6a2c12, .5, 0), 0, -.03, -.05);
  mk(ak, new THREE.BoxGeometry(.04, .045, .24), terror ? metal : wood, 0, -.02, .24);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, .012, -.5); ak.add(muzzle); g.userData.muzzle = muzzle;
  if (shield) {   // баллистический щит штурмовой группы со смотровым окном
    const sh = new THREE.Shape(); sh.moveTo(-.28, 0); sh.lineTo(.28, 0); sh.lineTo(.28, .95); sh.quadraticCurveTo(.28, 1.05, .18, 1.08); sh.lineTo(-.18, 1.08); sh.quadraticCurveTo(-.28, 1.05, -.28, .95); sh.lineTo(-.28, 0);
    const hole = new THREE.Path(); hole.moveTo(-.12, .78); hole.lineTo(.12, .78); hole.lineTo(.12, .86); hole.lineTo(-.12, .86); hole.lineTo(-.12, .78); sh.holes.push(hole);
    const sm = mk(body, new THREE.ExtrudeGeometry(sh, { depth: .03, bevelEnabled: true, bevelThickness: .01, bevelSize: .01, bevelSegments: 2 }), std(0x1a1d22, .5, .3), -.05, .45, -.42); sm.rotation.y = .15;
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(.4, .08), new THREE.MeshBasicMaterial({ map: canvasTex(128, 26, (x, w, h) => { x.fillStyle = '#1a1d22'; x.fillRect(0, 0, w, h); x.fillStyle = '#f0f0f0'; x.font = 'bold 19px sans-serif'; x.textAlign = 'center'; x.fillText('ПОЛИЦИЯ', w / 2, 20); }) }));
    lab.position.set(0, .55, -.015); lab.rotation.y = Math.PI; sm.add(lab);
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
}

// ---------- «Налётчик»: ударный БПЛА-перехватчик самолётного типа (высокоплан, V-хвост, толкающий винт) ----------
export function buildRaider(g) {
  const skin = std(0x4f565c, .45, .3, { map: grime }), dark = std(0x18191a, .6, .4), warm = std(0x7a2a1c, .5, .2), glass = std(0x0e1418, .1, .6);
  mk(g, latheZ([[0, .95], [.07, .88], [.12, .7], [.13, .3], [.12, -.4], [.08, -.75], [.05, -.85]], 18), skin);   // фюзеляж 1,8 м
  mk(g, new THREE.SphereGeometry(.07, 12, 8), glass, 0, -.06, -.72).scale.set(1, .8, 1.3);   // купол камеры
  mk(g, new THREE.CylinderGeometry(.05, .05, .16, 12).rotateX(Math.PI / 2), warm, 0, -.02, -.95);   // боевая часть
  const wing = new THREE.Shape(); wing.moveTo(-1.25, -.12); wing.lineTo(1.25, -.12); wing.lineTo(1.2, .12); wing.lineTo(-1.2, .12); wing.lineTo(-1.25, -.12);
  mk(g, new THREE.ExtrudeGeometry(wing, { depth: .03, bevelEnabled: true, bevelThickness: .015, bevelSize: .015, bevelSegments: 2 }).rotateX(Math.PI / 2), skin, 0, .14, -.05);
  for (const s of [-1, 1]) { mk(g, new THREE.BoxGeometry(.02, .1, .2), skin, s * 1.24, .12, -.02); mk(g, new THREE.BoxGeometry(.5, .012, .06), dark, s * .8, .13, .08); }   // законцовки и элероны
  for (const s of [-1, 1]) { const t = mk(g, new THREE.BoxGeometry(.45, .015, .17), skin, s * .2, .12, .72); t.rotation.z = s * .65; }   // V-хвост
  mk(g, new THREE.CylinderGeometry(.06, .07, .12, 12).rotateX(Math.PI / 2), dark, 0, 0, .9);
  const prop = new THREE.Group(); prop.position.z = .98; prop.name = 'prop'; g.add(prop);
  for (let i = 0; i < 2; i++) mk(prop, new THREE.BoxGeometry(.04, .44, .012), dark, 0, 0, 0, 0, .3, i * Math.PI / 2 * 2);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(.24, 20), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: .15, depthWrite: false, side: THREE.DoubleSide })); prop.add(disc);
  for (const s of [-1, 1]) mk(g, new THREE.CylinderGeometry(.003, .003, .2, 4), dark, s * .05, .2, .3);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
}
// пневмокатапульта и наземная станция управления
export function buildLaunchSite(g) {
  const steel = std(0x3a3d3f, .55, .6), olive = std(0x4b5532, .75, .2), dark = std(0x1d1f20, .7, .4);
  const rail = mk(g, new THREE.BoxGeometry(.3, .15, 6), steel, 0, 1.1, 0); rail.rotation.x = .17;
  for (const z of [-2.4, 0, 2.4]) { const h = 1.1 - z * .17 * .98; mk(g, new THREE.BoxGeometry(.08, h, .08), steel, -.5, h / 2, z); mk(g, new THREE.BoxGeometry(.08, h, .08), steel, .5, h / 2, z); mk(g, new THREE.BoxGeometry(1.1, .06, .06), steel, 0, h - .05, z); }
  mk(g, new THREE.CylinderGeometry(.18, .18, 1.2, 12).rotateZ(Math.PI / 2), olive, 0, .4, 2.6);   // баллон
  mk(g, new THREE.BoxGeometry(1.4, .05, .7), std(0x6a5236, .85, 0), 3.5, .78, 1.5); for (const [x, z] of [[-.6, -.3], [.6, -.3], [-.6, .3], [.6, .3]]) mk(g, new THREE.BoxGeometry(.04, .78, .04), dark, 3.5 + x, .39, 1.5 + z);
  mk(g, new THREE.BoxGeometry(.36, .24, .02), dark, 3.4, .95, 1.4, -.3); mk(g, new THREE.BoxGeometry(.4, .14, .3), olive, 3.9, .86, 1.5);
  mk(g, new THREE.CylinderGeometry(.03, .04, 4, 8), dark, 4.6, 2, 2.4); mk(g, new THREE.BoxGeometry(.5, .5, .05), std(0xdedede, .5, .1), 4.6, 3.8, 2.4);
  for (let i = 0; i < 4; i++) mk(g, new THREE.BoxGeometry(.9, .45, .55), olive, -2.4, .23 + (i % 2) * .46, 1.2 + (i > 1 ? .6 : 0));   // ящики с «Налётчиками»
  return new THREE.Vector3(0, 1.75, -3.2);   // точка схода с катапульты (локально, вперёд — −Z)
}

// ---------- оружие игрока: СВД, РПГ-18 «Муха», АГС-17, граната Ф-1 ----------
export function buildSVD(g) {
  const steel = std(0x1a1a1a, .5, .55, { envMapIntensity: .15 }), wood = std(0x5a2e14, .55, 0), black = std(0x111111, .6, .3);
  const add = (geo, mat, x, y, z, rx = 0) => mk(g, geo, mat, x, y, z, rx, 0, 0, false);
  add(new THREE.BoxGeometry(.048, .06, .32), steel, 0, 0, 0);
  add(new THREE.CylinderGeometry(.011, .011, .62, 10).rotateX(Math.PI / 2), steel, 0, .012, -.6);
  add(new THREE.CylinderGeometry(.016, .016, .08, 10).rotateX(Math.PI / 2), steel, 0, .012, -.94);
  add(new THREE.BoxGeometry(.055, .05, .3), wood, 0, -.004, -.3);
  add(new THREE.BoxGeometry(.03, .1, .07), std(0x2a2a2a, .5, .2), 0, -.08, -.04);
  const st = new THREE.Shape(); st.moveTo(0, 0); st.lineTo(.36, -.04); st.lineTo(.36, -.15); st.lineTo(.28, -.15); st.lineTo(.22, -.07); st.lineTo(.08, -.07); st.lineTo(.02, -.12); st.lineTo(0, -.12);
  const hole = new THREE.Path(); hole.moveTo(.1, -.03); hole.lineTo(.26, -.05); hole.lineTo(.2, -.065); hole.lineTo(.1, -.055); st.holes.push(hole);
  add(new THREE.ExtrudeGeometry(st, { depth: .04, bevelEnabled: true, bevelThickness: .005, bevelSize: .005, bevelSegments: 2 }).translate(0, 0, -.02).rotateY(-Math.PI / 2), wood, 0, .01, .16);
  add(new THREE.CylinderGeometry(.02, .02, .2, 12).rotateX(Math.PI / 2), black, -.035, .075, -.02);
  add(new THREE.CylinderGeometry(.026, .022, .05, 12).rotateX(Math.PI / 2), black, -.035, .075, -.14);
  add(new THREE.CylinderGeometry(.022, .026, .05, 12).rotateX(Math.PI / 2), black, -.035, .075, .1);
  add(new THREE.BoxGeometry(.02, .03, .05), black, -.035, .045, -.02);
  g.scale.setScalar(.8);
}
export function buildRPG(g) {   // РПГ-18 «Муха»: зелёная труба на плече
  const tube = std(0x4c5a34, .7, .1), dark = std(0x1c1f18, .7, .2), yellow = std(0xc8a020, .6, .1);
  mk(g, new THREE.CylinderGeometry(.04, .04, .72, 16).rotateX(Math.PI / 2), tube, .14, -.1, -.2, 0, 0, 0, false);
  mk(g, new THREE.CylinderGeometry(.046, .046, .04, 16).rotateX(Math.PI / 2), dark, .14, -.1, -.56, 0, 0, 0, false);
  mk(g, new THREE.CylinderGeometry(.046, .046, .04, 16).rotateX(Math.PI / 2), dark, .14, -.1, .16, 0, 0, 0, false);
  mk(g, new THREE.BoxGeometry(.012, .06, .012), dark, .1, -.04, -.38, 0, 0, 0, false); mk(g, new THREE.BoxGeometry(.03, .05, .01), dark, .1, -.045, -.05, 0, 0, 0, false);
  mk(g, new THREE.BoxGeometry(.05, .03, .1), dark, .14, -.155, -.12, 0, 0, 0, false);
  mk(g, new THREE.CylinderGeometry(.041, .041, .03, 16).rotateX(Math.PI / 2), yellow, .14, -.1, -.3, 0, 0, 0, false);
}
export function buildAGS(g) {   // АГС-17 на треноге
  const body = std(0x3c4230, .6, .35), dark = std(0x1b1d19, .6, .4), steel = std(0x2a2c2a, .45, .7);
  for (const a of [0, 2.1, -2.1]) { const leg = mk(g, new THREE.CylinderGeometry(.02, .025, .75, 8), steel, Math.sin(a) * .28, .25, Math.cos(a) * .28 + .1); leg.rotation.set(Math.cos(a) * .6, 0, -Math.sin(a) * .6); }
  mk(g, new THREE.CylinderGeometry(.04, .05, .2, 10), steel, 0, .52, .1);
  const P = new THREE.Group(); P.position.set(0, .62, .1); g.add(P); g.userData.pitch = P;
  mk(P, new THREE.BoxGeometry(.2, .16, .58), body, 0, 0, 0);
  mk(P, new THREE.CylinderGeometry(.03, .03, .32, 12).rotateX(Math.PI / 2), dark, 0, .02, -.44);
  for (let i = 0; i < 5; i++) mk(P, new THREE.CylinderGeometry(.045, .045, .015, 12).rotateX(Math.PI / 2), dark, 0, .02, -.32 - i * .045);
  mk(P, new THREE.CylinderGeometry(.16, .16, .14, 18).rotateZ(Math.PI / 2), std(0x45502e, .7, .2), .2, -.04, -.02);
  for (const s of [-1, 1]) mk(P, new THREE.CylinderGeometry(.018, .018, .14, 8), dark, s * .08, -.04, .34, .4, 0, 0);
  mk(P, new THREE.BoxGeometry(.06, .08, .1), dark, -.06, .12, -.05);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
}
export function buildVasilek(g) {   // 82-мм автоматический миномёт 2Б9 «Василёк» на колёсном лафете
  const olive = std(0x46502f, .65, .3), dark = std(0x1c1e1a, .6, .45), steel = std(0x30332f, .45, .7), tyre = std(0x141414, .95, 0);
  for (const s of [-1, 1]) { const w = mk(g, new THREE.CylinderGeometry(.36, .36, .16, 22).rotateZ(Math.PI / 2), tyre, s * .62, .36, .05); mk(g, new THREE.CylinderGeometry(.2, .2, .17, 16).rotateZ(Math.PI / 2), olive, s * .62, .36, .05); }
  mk(g, new THREE.CylinderGeometry(.05, .05, 1.2, 10).rotateZ(Math.PI / 2), steel, 0, .36, .05);   // ось
  mk(g, new THREE.BoxGeometry(.7, .14, .5), olive, 0, .5, .05);   // станок
  for (const s of [-1, 1]) { const tr = mk(g, new THREE.BoxGeometry(.08, .08, 1.5), olive, s * .25, .3, .8); tr.rotation.set(-.22, s * -.12, 0); mk(g, new THREE.BoxGeometry(.2, .04, .14), steel, s * .34, .06, 1.5); }   // станины и сошники
  mk(g, new THREE.BoxGeometry(.55, .04, .5), steel, 0, .58, .05);   // щиток-платформа
  const P = new THREE.Group(); P.position.set(0, .72, .05); g.add(P); g.userData.pitch = P;
  mk(P, new THREE.CylinderGeometry(.065, .075, 1.75, 16).rotateX(Math.PI / 2), olive, 0, 0, -.55);   // ствол
  mk(P, new THREE.CylinderGeometry(.09, .09, .16, 16).rotateX(Math.PI / 2), dark, 0, 0, -1.45);   // дульный срез
  for (let i = 0; i < 6; i++) mk(P, new THREE.CylinderGeometry(.085, .085, .03, 16).rotateX(Math.PI / 2), dark, 0, 0, -.1 - i * .12);   // рёбра охлаждения
  mk(P, new THREE.BoxGeometry(.24, .26, .5), dark, 0, .02, .45);   // казённик с затвором
  const cas = mk(P, new THREE.BoxGeometry(.2, .14, .5), std(0x5a6040, .7, .25), .2, .08, .45); g.userData.cas = cas;   // кассета на 4 мины
  for (let i = 0; i < 4; i++) mk(P, new THREE.CylinderGeometry(.04, .04, .48, 10).rotateX(Math.PI / 2), std(0x3e4a34, .5, .4), .2 + (i % 2 - .5) * .09, .14, .45 + 0 * i).visible = true;
  for (const s of [-1, 1]) mk(P, new THREE.CylinderGeometry(.07, .07, .1, 14).rotateZ(Math.PI / 2), steel, s * .16, 0, .2);   // цапфы
  mk(P, new THREE.BoxGeometry(.06, .1, .12), dark, -.16, .16, .25);   // прицел
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
}
export function buildGrenade(g) {   // Ф-1 «лимонка»
  const ribbed = std(0x4a5532, .75, .2), metal = std(0x8a8a80, .4, .8);
  mk(g, new THREE.SphereGeometry(.03, 10, 8), ribbed, 0, 0, 0, 0, 0, 0, false).scale.set(1, 1.3, 1);
  mk(g, new THREE.CylinderGeometry(.009, .011, .03, 8), metal, 0, .045, 0, 0, 0, 0, false);
  mk(g, new THREE.BoxGeometry(.008, .05, .012), metal, .012, .03, 0, 0, 0, -.25, false);
}
// ---------- миссии: документы, склад оружия, гараж ----------
export function buildDocs(g) {
  mk(g, new THREE.BoxGeometry(.34, .04, .26), std(0x8a1e18, .6, .05), 0, .02, 0); mk(g, new THREE.BoxGeometry(.31, .02, .23), std(0xe8e2d0, .8, 0), 0, .05, 0);
  mk(g, new THREE.BoxGeometry(.28, .03, .2), std(0x4a3a2a, .8, 0), .05, .07, .03, 0, .3, 0);
}
export function buildCache(g) {
  const box = std(0x3e4a2c, .8, .1), dark = std(0x1d211a, .7, .3), barrel = std(0x2e3a4a, .5, .5);
  for (let i = 0; i < 6; i++) mk(g, new THREE.BoxGeometry(1.1, .4, .5), box, (i % 3 - 1) * .2, .2 + Math.floor(i / 3) * .42, (i % 3 - 1) * .55);
  for (let i = 0; i < 3; i++) mk(g, new THREE.CylinderGeometry(.05, .05, 1.1, 10).rotateZ(Math.PI / 2), dark, .9, .06 + i * .1, -.4 + i * .1);
  mk(g, new THREE.CylinderGeometry(.28, .28, .85, 16), barrel, -1, .43, .5);
}
export function buildGarage(g, col) {   // кирпичный гараж с рулонными воротами и плоской крышей
  const brick = std(col, .9, 0, { map: canvasTex(128, 128, (x, w, h) => { x.fillStyle = '#c8c8c8'; x.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 8) for (let i = (y / 8) % 2 ? -8 : 0; i < w; i += 16) { const v = 150 + Math.random() * 70 | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(i + 1, y + 1, 14, 6); } }) });
  const gate = std(0xffffff, .5, .6, { map: canvasTex(64, 64, (x, w, h) => { x.fillStyle = '#8a8e8c'; x.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 4) { x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, y, w, 1); } }) });
  const W = 3.6, D = 6.2, H = 2.6;
  mk(g, new THREE.BoxGeometry(.25, H, D), brick, -W / 2, H / 2, 0); mk(g, new THREE.BoxGeometry(.25, H, D), brick, W / 2, H / 2, 0); mk(g, new THREE.BoxGeometry(W, H, .25), brick, 0, H / 2, D / 2);
  mk(g, new THREE.BoxGeometry(W, .45, .25), brick, 0, H - .22, -D / 2);
  g.userData.gate = mk(g, new THREE.BoxGeometry(W - .3, H - .45, .06), gate, 0, (H - .45) / 2, -D / 2 + .05);
  g.userData.roof = mk(g, new THREE.BoxGeometry(W + .4, .18, D + .4), std(0x3a3a3c, .8, .2), 0, H + .09, 0);
  g.userData.size = { W, D, H };
}
