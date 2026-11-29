import { THREE, V3, clamp, D2R, scene, riverDist, RIVER_W, hitBuilding } from './world.js';
export const plane = new THREE.Group(); scene.add(plane);
export const parts = {};
let crashCb = null; export const setCrashHandler = f => { crashCb = f; };
function crash(why) { if (st.crashed) return; st.crashed = why; st.thr = 0; if (crashCb) crashCb(why); }
// ---------- самолёт ----------
function shapeGeo(pts, depth) { const s = new THREE.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: .03, bevelSize: .03, bevelSegments: 1 }); g.rotateX(Math.PI / 2); g.translate(0, depth / 2, 0); return g; }
export function buildPlane() {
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
export function drawInstruments() {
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
    lamp('ТОРМОЗ', st.brake, '#ffb547', 148); lamp('СВАЛИВАНИЕ', st.stall && !st.onGround, '#ff4a3a', 182); lamp('ОРУЖИЕ', true, '#ff8a3a', 216 + 0 * 1); 
    x.fillStyle = '#9aa3b0'; x.fillText('КРЕН ' + Math.round(st.bank / D2R) + '°', bx, 262); }
  instrTex.needsUpdate = true;
}

// ---------- состояние полёта ----------
export const AC = { m: 2350, S: 17.5, Tmax: 9200, CL0: .3, CLa: 5.1, CD0: .03, K: .052, aStall: .27, gearH: 1.74, bellyH: .82 };
export const st = { pos: new V3(), vel: new V3(), q: new THREE.Quaternion(), w: new V3(), thr: 0, gear: true, gearPos: 1, flaps: 0, flapPos: 0, brake: false, onGround: true, stall: false, bank: 0, pitch: 0, heading: 0, alpha: 0, crashed: null, touchVs: 0, lift: 0 };
export const input = { pitch: 0, roll: 0, kPitch: 0, kRoll: 0, gyro: false, gPitch: 0, gRoll: 0 };
const _f = new V3(), _u = new V3(), _r = new V3(), _vd = new V3(), _F = new V3(), _tmp = new V3(), _qi = new THREE.Quaternion(), _dq = new THREE.Quaternion();

export function physics(dt) {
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
