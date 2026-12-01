// режим «Десант: побег» — сценарий, игрок, управление, интерфейс
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { loadLate, renderer, scene, camera, V3, clamp, lerp, R2, $, store, A, loadAssets, audio, pick, input, bindJoy, bindLook, bindBtn, FX, fx, updFx, boom, resize, applyQ, Q, sunFollow, ov2, hemi, sun } from './core.js';
import { buildWorld, hAt, groundAt, collide, rayCols, colsNear, cols, PR, BLK, CELL, cells, friendCell, inCell, inPrison, LZ, DZ, TUN, tunFloor, tunConstrain, tunStart, tunDig, BUILD, buildGhost, hideGhost, snapBuild, place, breach, segs, holes, damageArea, decal, updDebris, towers, barrels, punchHole, DOORS, doorsTick, doorNear, setDoor, lamps } from './world.js';
import { LINES, prepClips, Char, guards, G, spawnGuards, guardsTick, raiseAlarm, followTick, trail, pushTrail, rayChar, tracer, updTracers, hitFx, makeNoise, updNoise, noise, canSee, rpgModel } from './actors.js';
import { PLANE, buildPlane, planeTick, toPlane, buildChute, HELI, buildHeli, heliTick, useApache } from './vehicles.js';

const S = { phase: 'menu', t: 0, time: 0, msgT: 0, tipT: 0, end: false, alarmShown: false, stats: { shots: 0, kills: 0 } };
let P = null, squad = [], friend = null, chute = null;
const look = { yaw: -Math.PI / 2, pitch: -.1 };
const HV = { ammo: 600, fireT: 0, hp: 400, shells: [], gunT: 0, exitOk: false };
const INV = { ak: { mag: 30, res: 150 }, pm: { mag: 8, res: 32 }, rpg: { mag: 1, res: 2 }, c4: 4, gren: 3, med: 2, planks: 80, bags: 12, ladder: 2, drone: 1 };
const SLOTS = [{ id: 'ak', name: 'АК-74М' }, { id: 'pm', name: 'ПБ с глушителем' }, { id: 'rpg', name: 'РПГ-7' }, { id: 'shovel', name: 'Лопата' }];
const WP = { ak: { rate: .092, dmg: 34, hip: .024, ads: .0035, mag: 30, reload: 2.3, loud: 170 }, pm: { rate: .28, dmg: 55, hip: .02, ads: .004, mag: 8, reload: 1.8, loud: 9 }, rpg: { rate: 1, mag: 1, reload: 3.4 } };
const ctl = { mx: 0, my: 0, lookX: 0, lookY: 0, sprint: false };
const st = { mode: null, drone: null, fpp: store.get('para-fpp', '1') === '1', slot: 0, fireT: 0, reloadT: 0, ads: false, build: null, buildYaw: 0, c4: [], projs: [], grens: [], hitT: 0, spread: 0, dmgT: 0, stepT: 0, digT: 0, act: null, climbT: 0 };
let lamp = null, vm = null, roomL = [];
const voices = {};

// ---------- загрузка ----------
(async () => {
  resize(); applyQ();
  await loadAssets(k => $('#lbar').style.width = (k * 100) + '%');
  prepClips(); $('#loadT').textContent = 'Строю местность…'; await new Promise(r => setTimeout(r, 30));
  buildWorld(); buildPlane(); buildHeli(); loadLate('apache', 'para/apache.glb').then(g => useApache(g)).catch(() => {});
  $('#load').hidden = true; $('#menu').hidden = false; menuCam();
  $('#mQual').textContent = 'Графика: ' + (Q.level ? 'высокая' : 'низкая');
  requestAnimationFrame(loop);
  if (location.search.includes('debug')) window.__p = { S, get P() { return P; }, get squad() { return squad; }, get friend() { return friend; }, guards, G, INV, st, look, ctl, TUN, start, step, cells, friendCell, HELI, PLANE, setPhase: p => S.phase = p, tunStart, tunDig, act: () => doAct(), dig: (s) => { for (let t = 0; t < s; t += 1 / 30) digTick(1 / 30, true); }, segs, BUILD };
})();
function menuCam() { camera.position.set(-140, 60, 150); camera.lookAt(0, 0, -20); sunFollow(new V3(0, 0, 0)); }
$('#mStart').addEventListener('click', () => { audio.start(); start(); });
$('#mBack').addEventListener('click', () => location.href = 'index.html');
$('#mQual').addEventListener('click', () => { Q.level = Q.level ? 0 : 1; store.set('para-q', Q.level); applyQ(); $('#mQual').textContent = 'Графика: ' + (Q.level ? 'высокая' : 'низкая'); });

// ---------- старт операции ----------
function start() {
  if (S.phase !== 'menu') { location.reload(); return; }
  $('#menu').hidden = true; $('#hud').hidden = false; S.phase = 'plane'; S.t = 0; S.time = 0; look.yaw = Math.PI / 2; look.pitch = -.08;
  P = new Char('para', 'Вы'); P.hold('ak'); P.maxHp = 100;
  squad = ['Гром', 'Сокол', 'Кедр'].map((n, i) => { const c = new Char('para', n); c.hold('ak'); return { c, name: n, pitch: [.94, 1.04, .98][i], slot: 2.4 * (i + 1) + 1.2, sector: (i - 1) * .9 + (i === 1 ? Math.PI : 0) }; });
  const fc = friendCell(); friend = { c: new Char('friend', 'Друг'), friend: true, freed: false, slot: 1.4 }; friend.c.pos.set(fc.x1 - 1, 0, fc.side === 'n' ? fc.z0 + 1.3 : fc.z1 - 1.3); friend.c.yaw = fc.side === 'n' ? Math.PI : 0; friend.c.play('F', 'Sitting_Idle_Loop'); friend.c.pos.y = .02;
  spawnGuards();
  roomL = [0, 1, 2, 3].map(() => { const l = new THREE.PointLight(0xfff0d8, 0, 12, 1.5); scene.add(l); return l; });
  lamp = new THREE.SpotLight(0xfff2dd, 0, 22, .7, .5, 1.4); camera.add(lamp); camera.add(lamp.target); lamp.position.set(.2, -.1, 0); lamp.target.position.set(0, 0, -5);
  vm = new THREE.Group(); camera.add(vm); vm.visible = false;
  for (const [k, n, ref] of [['cabin', 'cabin', 0], ['wind', 'wind', 0], ['chute', 'chute', 0], ['heli', 'apache', 25], ['field', 'field', 0], ['mavic', 'mavic', 6]]) voices[k] = audio.loopVoice(n, ref);
  buildSlots(); bindUI(); objectives(); msg('Борт в воздухе', 'Через 30 секунд — выброска. Цель — тюрьма, камера друга отмечена на карте.');
}

// ---------- главный цикл ----------
let last = performance.now();
function loop(t) {
  const dt = Math.min(.05, (t - last) / 1000); last = t;
  if (S.phase !== 'menu' && S.phase !== 'pause' && S.phase !== 'end') step(dt);
  else if (S.phase === 'end' || S.phase === 'pause') { /* стоп-кадр */ }
  render();
  requestAnimationFrame(loop);
}
function step(dt) {
  S.t += dt; S.time += dt; readInput(dt);
  planeTick(dt); heliTick(dt);
  if (S.phase === 'plane') phasePlane(dt);
  else if (S.phase === 'free' || S.phase === 'chute') phaseAir(dt);
  else if (S.phase === 'ground') phaseGround(dt);
  else if (S.phase === 'heli') phaseHeli(dt);
  updDebris(dt);
  if (location.search.includes('debug')) window.__vox = Object.keys(audio.buf).filter(k => k.startsWith('v_')).length;
  if (S.phase === 'ground' || S.phase === 'heli') { guardsTick(dt, targets(), gctx); if (G.alarm && !S.alarmSaid) { S.alarmSaid = true; sayAny('alarm', true); } if (S.phase === 'ground' && friend?.freed && !S.heliSaid && P.pos.distanceTo(HELI.pos) < 60) { S.heliSaid = true; sayAny('heli', true); } }
  updProjs(dt); updTracers(dt); updFx(dt); updNoise(dt); sounds(dt); hud(dt);
  input.pressed.clear();
}
function render() { audio.listener(); renderer.render(scene, camera); overlay(); }
const HT = { alive: true, isHeli: true, stance: 'stand', moving: true, get pos() { return HELI.pos; }, get hidden() { return !G.alarm && HELI.pos.y - hAt(HELI.pos.x, HELI.pos.z) > 60; }, chest: () => HELI.pos.clone().add(new V3(0, 1.5, 0)), head: () => HELI.pos.clone().add(new V3(0, 2, 0)) };
const targets = () => S.phase === 'heli' ? [HT] : [P, ...squad.map(s => s.c), friend && friend.freed ? friend.c : null].filter(Boolean);

// ---------- ввод ----------
function readInput(dt) {
  const k = input.keys; let mx = ctl.mx, my = ctl.my;
  if (k.has('KeyW')) my = -1; if (k.has('KeyS')) my = 1; if (k.has('KeyA')) mx = -1; if (k.has('KeyD')) mx = 1;
  ctl.vx = mx; ctl.vy = my; ctl.run = ctl.sprint || k.has('ShiftLeft');
  const fovK = camera.fov / 62, sens = .0026 * fovK; look.yaw -= (input.lookX + ctl.lookX) * sens; look.pitch = clamp(look.pitch - (input.lookY + ctl.lookY) * sens, -1.35, 1.2); input.lookX = input.lookY = ctl.lookX = ctl.lookY = 0;
  if (k.has('ArrowLeft')) look.yaw += 1.8 * dt; if (k.has('ArrowRight')) look.yaw -= 1.8 * dt; if (k.has('ArrowUp')) look.pitch = Math.min(1.2, look.pitch + 1.2 * dt); if (k.has('ArrowDown')) look.pitch = Math.max(-1.35, look.pitch - 1.2 * dt);
  const pr = input.pressed;
  if (pr.has('Space')) jumpBtn(); if (pr.has('KeyC')) crouchBtn(); if (pr.has('KeyZ')) proneBtn(); if (pr.has('KeyR')) reload(); if (pr.has('KeyF')) doAct(); if (pr.has('KeyG')) throwGren(); if (pr.has('KeyB')) toggleBuild();
  if (pr.has('Tab')) openBag(); if (pr.has('KeyM')) openMap(); if (pr.has('Escape') || pr.has('KeyP')) pause();
  for (let i = 0; i < 4; i++) if (pr.has('Digit' + (i + 1))) selSlot(i);
  if (pr.has('KeyQ') && st.build) st.buildYaw += Math.PI / 4;
  st.ads = input.ads || st.adsBtn; ctl.fire = input.fire || st.fireBtn;
}

// ---------- самолёт ----------
function phasePlane(dt) {
  const t = PLANE.t; planeSeat(P, 0); squad.forEach((s, i) => planeSeat(s.c, i + 1));
  const eye = toPlane(PLANE.seats[0].clone().add(new V3(0, 1.25, 0))); camera.position.copy(eye);
  const base = Math.PI; camera.rotation.set(0, 0, 0); camera.rotation.order = 'YXZ'; camera.rotation.y = look.yaw; camera.rotation.x = look.pitch; camera.fov = 64; camera.updateProjectionMatrix();
  P.g.visible = false;
  if (t > 18 && t < 18.5) tip('Рампа открывается', 2);
  if (t >= 30) { tip('Зелёный! Прыжок — кнопка «Прыжок»', .3); $('#bJump').classList.add('hot'); $('#bJump .t').textContent = 'ПРЫЖОК'; }
  if (t >= 30 && (st.jumpReq || t > 75)) { st.jumpReq = false; exitPlane(); }
  st.jumpReq = false; sunFollow(PLANE.pos);
}
function planeSeat(c, i) { const s = PLANE.seats[i]; c.pos.copy(toPlane(s.clone().add(new V3(0, .02, 0)))); c.yaw = PLANE.g.rotation.y + (s.x < 0 ? -Math.PI / 2 : Math.PI / 2); c.play('F', 'Sitting_Idle_Loop'); c.update(1 / 60); }
function exitPlane() {
  S.phase = 'free'; P.g.visible = true; $('#bJump').classList.remove('hot'); $('#bJump .t').textContent = 'Парашют';
  P.pos.copy(toPlane(new V3(0, -1.4, 22))); P.vel.copy(PLANE.vel).multiplyScalar(.9); P.yaw = look.yaw = -Math.PI / 2; look.pitch = -.5;
  squad.forEach((s, i) => { s.c.pos.copy(P.pos).add(new V3(-8 - i * 6, 2 + i, R2() * 4)); s.c.vel.copy(P.vel); s.off = new V3(-6 - i * 4, 0, (i - 1) * 7); });
  audio.play('whoosh', { g: 1, rate: .6 }); audio.play(pick('gear1', 'gear2'), { g: .8 });
  msg('Прыжок!', 'Ведите стик вперёд — пикирование, назад — торможение. Парашют — кнопка «Парашют» (сам раскроется на 250 м)');
}

// ---------- свободное падение и парашют ----------
function phaseAir(dt) {
  const c = P, g = hAt(c.pos.x, c.pos.z), agl = c.pos.y - g, fwd = new V3(-Math.sin(look.yaw), 0, -Math.cos(look.yaw)), side = new V3(-fwd.z, 0, fwd.x);
  if (S.phase === 'free') {
    const dive = clamp(-ctl.vy, -1, 1), wantH = fwd.clone().multiplyScalar(9 + dive * 16).addScaledVector(side, ctl.vx * 8), wantV = -(52 + dive * 18);
    c.vel.x += (wantH.x - c.vel.x) * dt * .7; c.vel.z += (wantH.z - c.vel.z) * dt * .7; c.vel.y += (wantV - c.vel.y) * dt * .9;
    c.yaw = look.yaw; c.play('F', 'Swim_Idle_Loop', .3); c.root.rotation.x = -1.2 - dive * .3; c.root.position.y = .9;
    if (agl < 250 || st.chuteReq) openChute();
  } else {
    const turn = ctl.vx, pull = ctl.vy;   // вперёд — разгон, назад — торможение (подрыв)
    P.chYaw = (P.chYaw ?? look.yaw) - turn * .75 * dt; const hdg = new V3(-Math.sin(P.chYaw), 0, -Math.cos(P.chYaw));
    const spd = 9 - pull * 4.5, sink = 4.6 + (-pull) * 1.6 - (pull > .5 && agl < 12 ? 2.2 : 0);
    c.vel.x += (hdg.x * spd - c.vel.x) * dt * 1.2; c.vel.z += (hdg.z * spd - c.vel.z) * dt * 1.2; c.vel.y += (-sink - c.vel.y) * dt * 1.5;
    c.yaw = P.chYaw; chute.position.copy(c.pos); chute.rotation.set(0, P.chYaw, -turn * .25); chute.scale.setScalar(Math.min(1, (S.t - P.chT) * 1.8));
    c.root.rotation.x = 0; c.root.position.y = 0; c.play('F', 'Idle_Rail_Loop', .4);
  }
  c.pos.addScaledVector(c.vel, dt); P.stance = 'stand';
  // отряд держится рядом
  for (const s of squad) { const want = c.pos.clone().add(s.off.clone().applyAxisAngle(new V3(0, 1, 0), look.yaw + Math.PI / 2)); want.y = c.pos.y + (S.phase === 'chute' ? 3 : 1); s.c.pos.lerp(want, dt * .8); s.c.yaw = c.yaw; s.c.play('F', S.phase === 'free' ? 'Swim_Idle_Loop' : 'Idle_Rail_Loop', .3); s.c.root.rotation.x = S.phase === 'free' ? -1.2 : 0; s.c.root.position.y = S.phase === 'free' ? .9 : 0; s.c.update(dt); if (S.phase === 'chute') { if (!s.chute) { s.chute = buildChute(); scene.add(s.chute); } s.chute.position.copy(s.c.pos); s.chute.rotation.y = s.c.yaw; } }
  c.update(dt);
  // камера сзади
  const back = S.phase === 'free' ? 7 : 11, cp = c.pos.clone().add(new V3(Math.sin(look.yaw) * Math.cos(look.pitch) * back, 2 - Math.sin(look.pitch) * back, Math.cos(look.yaw) * Math.cos(look.pitch) * back));
  camera.position.lerp(cp, Math.min(1, dt * 6)); camera.lookAt(c.pos.clone().add(new V3(0, 1.4, 0))); camera.fov = 70; camera.updateProjectionMatrix();
  $('#alt').hidden = false; $('#alt').innerHTML = `${Math.max(0, Math.round(agl))} м<small>${Math.round(-c.vel.y)} м/с ↓ · ${Math.round(Math.hypot(c.vel.x, c.vel.z) * 3.6)} км/ч</small>`;
  st.chuteReq = false; sunFollow(c.pos);
  if (agl <= .05) land();
}
function openChute() { if (S.phase !== 'free') return; S.phase = 'chute'; P.chT = S.t; P.chYaw = look.yaw; chute = buildChute(); scene.add(chute); audio.play('chute', { g: 1.2, rate: .8 }); audio.play('whoosh', { g: .9, rate: .45 }); $('#bJump .t').textContent = 'Прыжок'; tip('Купол раскрыт. Стик влево/вправо — поворот, назад у земли — подрыв', 4); }
function land() {
  const v = -P.vel.y; S.phase = 'ground'; $('#alt').hidden = true; P.pos.y = hAt(P.pos.x, P.pos.z); P.vel.set(0, 0, 0); P.root.rotation.x = 0; P.root.position.y = 0;
  if (chute) { const c = chute; S.fall = { c, t: 0 }; }
  if (v > 7) { hurtP(Math.round((v - 7) * 9)); msg('Жёсткая посадка', ''); }
  audio.play(pick('land1', 'land2'), { g: 1.2 }); audio.play(pick('gear1', 'gear2'), { g: .8, at: .1 });
  squad.forEach((s, i) => { s.c.pos.set(P.pos.x + (i - 1) * 4 + R2(), 0, P.pos.z + 4 + R2() * 2); s.c.pos.y = hAt(s.c.pos.x, s.c.pos.z); s.c.root.rotation.x = 0; s.c.root.position.y = 0; if (s.chute) { scene.remove(s.chute); s.chute = null; } });
  trail.length = 0; pushTrail(P.pos);
  msg('На земле', 'Тюрьма к востоку. Тихо — лопатой подкоп из леса к северу. Громко — С4 и РПГ-7.'); objectives();
}

// ---------- на земле ----------
const prev = new V3();
function phaseGround(dt) {
  const c = P; if (!c.alive) { c.update(dt); camGround(dt); return; }
  const dIn = { vx: ctl.vx, vy: ctl.vy, fire: ctl.fire }; if (st.drone) { ctl.vx = ctl.vy = 0; ctl.run = false; ctl.fire = false; if (c.stance === 'stand') c.stance = 'crouch'; }
  if (S.fall) { S.fall.t += dt; S.fall.c.position.y -= dt * 1.2; S.fall.c.rotation.z += dt * .6; S.fall.c.scale.y = Math.max(.05, 1 - S.fall.t * .5); if (S.fall.t > 2.5) { scene.remove(S.fall.c); S.fall = null; } }
  const fwd = new V3(-Math.sin(look.yaw), 0, -Math.cos(look.yaw)), side = new V3(-fwd.z, 0, fwd.x);
  let mv = fwd.clone().multiplyScalar(-ctl.vy).addScaledVector(side, ctl.vx); const mag = Math.min(1, mv.length()); if (mag > .01) mv.normalize();
  c.inTunnel = !!st.inTun; if (c.inTunnel && c.stance === 'stand') c.stance = 'crouch';
  const sprint = ctl.run && -ctl.vy > .5 && !st.ads && c.stance !== 'prone' && !c.inTunnel && st.reloadT <= 0;
  if (sprint && c.stance === 'crouch') c.stance = 'stand';
  const base = c.stance === 'prone' ? .9 : c.stance === 'crouch' ? 1.9 : mag > .65 ? 4.6 : 2.3, sp = (sprint ? 6.3 : base) * (st.ads ? .6 : 1) * (st.digging ? .5 : 1) * (st.climb ? 0 : 1);
  prev.copy(c.pos); c.pos.addScaledVector(mv, sp * mag * dt);
  if (ctl.fire && c.weapon === 'shovel' && st.inTun && mag < .05 && TUN.nodes.length) { const fc = TUN.nodes[TUN.nodes.length - 1], to = new V3(fc.x - c.pos.x, 0, fc.z - c.pos.z), dd = to.length(); if (dd > 1.1) c.pos.addScaledVector(to.normalize(), Math.min(dd - 1.1, 1.8 * dt)); }
  c.moving = mag > .05 && sp > 0; c.sprint = sprint; c.h = c.stance === 'stand' ? 1.8 : c.stance === 'crouch' ? 1.25 : .5;
  // подкоп
  const f = TUN.active ? (st.inTun ? tunConstrain(c.pos, prev) : tunFloor(c.pos)) : null;
  if (f && (st.inTun || f.y < c.pos.y + .05 && (f.seg === -1))) { st.inTun = f.y < hAt(c.pos.x, c.pos.z) - .35; c.pos.y = f.y; c.vy = 0; }
  else { st.inTun = false; collide(c.pos, .34, c.h); const g = groundAt(c.pos.x, c.pos.z, c.pos.y + .5); c.vy = (c.vy || 0) - 9.81 * dt; c.pos.y += c.vy * dt; if (c.pos.y <= g) { if (c.vy < -9) hurtP(Math.round((-c.vy - 9) * 7)); c.pos.y = g; c.vy = 0; c.air = false; } }
  if (st.climb) climbTick(dt);
  pushTrail(c.pos);
  // анимация
  const yawT = st.drone ? c.yaw : look.yaw; let dy = yawT - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += clamp(dy, -10 * dt, 10 * dt);
  const lateral = mv.dot(side), back = mv.dot(fwd) < -.3;
  const armed = c.weapon === 'ak' || c.weapon === 'pm' || c.weapon === 'rpg';
  if (c.stance === 'prone') { c.play('F', 'Swim_Idle_Loop', .3, false, c.moving ? 1.6 : .4); c.root.rotation.x = -Math.PI / 2; c.root.position.y = .22; }
  else { c.root.rotation.x = 0; c.root.position.y = 0;
    const leg = c.air ? 'Jump_Loop' : !c.moving ? (c.stance === 'crouch' ? 'Crouch_Idle_Loop' : 'Idle_Loop') : c.stance === 'crouch' ? 'Crouch_Fwd_Loop' : sprint ? 'Sprint_Loop' : sp * mag > 3.4 ? 'Jog_Fwd_Loop' : 'Walk_Loop';
    const rate = c.moving ? (back ? -1 : 1) * clamp(sp * mag / (leg === 'Walk_Loop' ? 1.5 : leg === 'Jog_Fwd_Loop' ? 4.2 : leg === 'Crouch_Fwd_Loop' ? 1.5 : 6), .5, 1.5) : 1;
    if (st.digging && !c.inTunnel) c.play('F', 'Farm_Harvest', .3);
    else if (st.plant) c.play('F', 'Fixing_Kneeling', .3);
    else if (armed && !sprint) { c.play('L', leg, .2); c.acts[leg + '_L'].timeScale = rate; c.play('U', st.reloadT > 0 ? 'Pistol_Reload' : (st.ads || ctl.fire || st.fireT > -.4) ? 'Pistol_Aim_Neutral' : 'Pistol_Idle_Loop', .15); }
    else { c.play('F', leg, .2, false, rate); } }
  c.update(dt);
  if (st.plantT > 0 && (st.plantT -= dt) <= 0) st.plantDo();
  if (st.pick) { const k = st.pick; if (Math.hypot(P.pos.x - k.c.center.x, P.pos.z - k.c.center.z) > 1.8) { st.pick = null; tip('Взлом прерван', 1.2); } else { k.t += dt; P.play('F', 'Fixing_Kneeling', .3); if (Math.random() < dt * 2) audio.play('metal1', { g: .25, rate: 1.6 + Math.random() * .4, pos: k.c.center, ref: 4 }); if (Math.random() < dt) makeNoise(P.pos, 7, 'quiet');
    if (k.t >= 4) { k.c.alive = false; S.slide = S.slide || []; S.slide.push({ m: k.c.mesh, t: 0, dx: 1.35 }); audio.play('unlock', { g: .9 }); audio.play('metaldrop', { g: .5, rate: 1.3, at: .2 }); tip('Решётка открыта', 1.5); st.pick = null; } } }
  if (S.slide) for (const sl of S.slide) if (sl.t < 1) { const d = Math.min(1 - sl.t, dt * 1.2); sl.t += d; sl.m.position.x += sl.dx * d; }
  if (S.gate && S.gate.t < 1) { const d = Math.min(1 - S.gate.t, dt * .25); S.gate.t += d; S.gate.c.mesh.position.x += 8.2 * d; }
  if (st.drone) droneTick(dt, dIn); else { weaponTick(dt); digTick(dt, false); buildTick(dt); c4Tick(dt); } actTick(); marksTick(dt);
  // отряд и друг
  squad.forEach(s => followTick(s, dt, s.slot + (friend.freed ? 1.6 : 0), c, gctx));
  if (friend.freed) followTick(friend, dt, friend.slot, c, gctx); else friend.c.update(dt);
  for (const s of squad) s.c.inTunnel = c.inTunnel && s.c.pos.y < -.3, s.c.hidden = s.c.inTunnel;
  if (friend.freed) { friend.c.inTunnel = friend.c.pos.y < -.3; friend.c.hidden = friend.c.inTunnel; friend.c.moving = true; }
  c.hidden = c.inTunnel;
  if (!st.drone) camGround(dt); sunFollow(st.drone ? st.drone.pos : c.pos);
  lamp.intensity = c.inTunnel || c.pos.y < -.2 ? 26 : 0;
  { const me = c.pos, near = lamps.filter(l => Math.abs(l.x - me.x) < 30 && Math.abs(l.z - me.z) < 30).sort((a, b) => a.distanceToSquared(me) - b.distanceToSquared(me)).slice(0, 4); roomL.forEach((l, i) => { const q = near[i]; if (!q) { l.intensity = 0; return; } l.position.copy(q); l.intensity = 9; }); }
  doorsTick(dt, [...guards.filter(g => g.c.alive).map(g => g.c.pos), ...squad.filter(s => s.c.alive).map(s => s.c.pos), ...(friend.freed ? [friend.c.pos] : [])]);
  // друг рядом с вертолётом — посадка
  checkWin();
}
function camGround(dt) {
  const c = P, fp = st.fpp || st.ads && c.weapon !== 'shovel' || st.inTun;
  const eyeH = c.stance === 'stand' ? 1.62 : c.stance === 'crouch' ? 1.1 : .35, pivot = c.pos.clone().add(new V3(0, eyeH, 0));
  const dir = new V3(-Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), -Math.cos(look.yaw) * Math.cos(look.pitch)), right = new V3(Math.cos(look.yaw), 0, -Math.sin(look.yaw));
  if (fp) { const bobY = c.moving && !st.ads ? Math.abs(Math.sin(S.time * (c.sprint ? 11 : 8))) * .035 : 0; camera.position.copy(pivot).addScaledVector(dir, .12); camera.position.y += bobY; camera.fov = st.ads ? (c.weapon === 'ak' ? 40 : 50) : 74; c.g.visible = false; }
  else { c.g.visible = true; const want = pivot.clone().addScaledVector(right, .55).addScaledVector(dir, -2.7).add(new V3(0, .25, 0)), d = want.clone().sub(pivot), L = d.length(); d.divideScalar(L);
    const h = rayCols(pivot, d, L, false); const lim = h ? Math.max(.4, h.t - .25) : L; const gp = pivot.clone().addScaledVector(d, lim); gp.y = Math.max(gp.y, hAt(gp.x, gp.z) + .3); camera.position.copy(gp); camera.fov = 66; }
  camera.lookAt(camera.position.clone().add(dir)); camera.updateProjectionMatrix();
  // оружие в руках при прицеливании (вид от первого лица)
  viewModel(fp);
}
let vmKind = null;
function viewModel(fp) {
  const k = fp && !st.build ? P.weapon : null; if (k !== vmKind) { vm.clear(); vmKind = k; if (k === 'ak' || k === 'pm') { const m = (k === 'ak' ? A.ak : A.pistol).scene.clone(); m.rotation.set(0, Math.PI / 2, 0); const w = new THREE.Group(); w.add(m); m.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(m); m.position.set(-(bb.min.x + bb.max.x) / 2, -bb.max.y, -bb.max.z); vm.add(w); vm.userData.len = bb.max.z - bb.min.z; } else if (k === 'rpg') { const r = rpgModel(); r.rotation.y = Math.PI / 2; vm.add(r); } else if (k === 'shovel') { const s = A.shovel.scene.clone(); s.scale.setScalar(1.1); s.rotation.set(-1.1, 0, .3); vm.add(s); } }
  vm.visible = !!k; if (!k) return;
  const bob = Math.sin(S.time * (P.moving ? 9 : 2)) * (P.moving ? .01 : .002), dig = st.digging ? Math.sin(S.time * 8) * .12 : 0;
  if (k === 'shovel') vm.position.set(.25, -.35 + dig, -.55 - dig); else if (st.ads) { vm.position.set(0, k === 'ak' ? -.055 : -.06, k === 'ak' ? -.12 : -.28); }
  else { vm.position.set(.13, -.15 + bob, -.08); vm.rotation.y = .05; }
  if (st.ads || k === 'shovel') vm.rotation.y = 0; vm.position.z += st.kick * .04; vm.rotation.x = st.kick * .05; st.kick = Math.max(0, (st.kick || 0) - .15);
}

// ---------- оружие игрока ----------
function selSlot(i) { if (st.build) toggleBuild(); st.slot = i; const id = SLOTS[i].id; P.hold(id); st.reloadT = 0; audio.play('sw', { g: .5 }); audio.play(pick('gear1', 'gear2'), { g: .4 }); buildSlots(); }
function weaponTick(dt) {
  if (st.autoReload > 0 && (st.autoReload -= dt) <= 0) reload();
  const w = SLOTS[st.slot].id, W = WP[w]; st.fireT -= dt; st.spread = Math.max(0, st.spread - dt * .08);
  if (st.reloadT > 0) { st.reloadT -= dt; if (st.reloadT <= 0) { const inv = INV[w], need = W.mag - inv.mag, n = Math.min(need, inv.res); inv.mag += n; inv.res -= n; buildSlots(); } return; }
  if (!ctl.fire || st.build || st.climb || !P.alive) return;
  if (w === 'shovel') { if (!st.digging && !st.inTun) melee(); return; }
  if (st.fireT > 0) return; const inv = INV[w];
  if (inv.mag <= 0) { if (st.fireT <= -.2) { audio.play('sw', { g: .5, rate: 1.4 }); st.fireT = .3; } reload(); return; }
  if (w === 'rpg') { inv.mag--; st.fireT = 1; fireRpg(); st.autoReload = .5; buildSlots(); return; }
  inv.mag--; st.fireT = W.rate; S.stats.shots++; if (w === 'pm') ctl.fire = st.fireBtn = input.fire = false;
  const spr = (st.ads ? W.ads : W.hip) * (P.moving ? 1.8 : 1) * (P.stance === 'crouch' ? .7 : P.stance === 'prone' ? .5 : 1) + st.spread; st.spread = Math.min(.05, st.spread + (w === 'ak' ? .006 : .01));
  const o = camera.position.clone(), d = camera.getWorldDirection(new V3()); d.x += R2() * spr; d.y += R2() * spr; d.z += R2() * spr; d.normalize();
  const hit = traceShot(o, d, 400), mz = P.muzzle();
  tracer(mz, hit.p); look.pitch += (w === 'ak' ? .006 : .012) * (st.ads ? .6 : 1); look.yaw += R2() * .002; st.kick = 1;
  if (hit.ch) { damageChar(hit.ch, hit.head ? 100 : W.dmg, d); st.hitT = .25; hitFx(hit.p, null, true); } else { hitFx(hit.p, hit.n, false); if (hit.n) decal(hit.p, hit.n, w === 'ak' ? .07 : .05); if (hit.c && hit.c.barrel && hit.c.alive) { hit.c.hp -= 12; if (hit.c.hp <= 0) { hit.c.alive = false; hit.c.mesh.visible = false; explode(hit.c.center, 1, 0); } } else if (hit.c && hit.c.seg) { hit.c.hp -= w === 'ak' ? 1.5 : 1; } }
  fx('flash', mz, w === 'ak' ? .5 : .2, .06);
  if (w === 'ak') { audio.play(pick('ak1', 'ak2'), { g: 1, rate: .97 + Math.random() * .06, verb: .2 }); if (Math.random() < .5) audio.play(P.pos.y > .1 || inPrison(P.pos) ? 'caseC' : 'caseG', { g: .3, at: .3, pos: P.pos.clone(), ref: 3 }); makeNoise(P.pos, W.loud, 'shot'); }
  else { audio.play(pick('pb1', 'pb2'), { g: .9, rate: .96 + Math.random() * .08 }); audio.play('metal2', { g: .12, rate: 2.2, at: .04 }); makeNoise(P.pos, W.loud, 'quiet'); }
  buildSlots();
}
function reload() { const w = SLOTS[st.slot].id, W = WP[w]; if (!W || st.reloadT > 0) return; const inv = INV[w]; if (inv.mag >= W.mag || inv.res <= 0) return; st.reloadT = W.reload; audio.play('lever1', { g: .7 }); audio.play('metaldrop', { g: .3, rate: 1.5, at: .6 }); audio.play('lever2', { g: .7, at: W.reload - .5 }); }
function traceShot(o, d, maxT) {   // пуля: ближайшее из стен, земли и людей
  let best = maxT, ch = null, head = false;
  const hc = rayCols(o, d, maxT, true); let n = null, col = null; if (hc) { best = hc.t; n = hc.n; col = hc.c; }
  for (let t = 1; t < best; t += 1.5) { const x = o.x + d.x * t, z = o.z + d.z * t; if (o.y + d.y * t < hAt(x, z) && !(st.inTun)) { best = t; n = new V3(0, 1, 0); col = null; break; } }
  for (const g of guards) { const r = rayChar(o, d, g.c, best); if (r && r.t < best) { best = r.t; ch = g.c; head = r.head; } }
  return { p: o.clone().addScaledVector(d, best), ch, head, t: best, n: ch ? null : n, c: ch ? null : col };
}
function damageChar(c, dmg, dir) {
  if (!c.alive) return; c.hp -= dmg; const g = guards.find(q => q.c === c);
  if (g && g.state !== 'alert') { g.state = 'alert'; g.reactT = .6; g.meter = 1.5; G.lastKnown = P.pos.clone(); }
  if (c.hp <= 0) { c.alive = false; c.play('F', 'Death01', .15, true); S.stats.kills++; if (Math.random() < .3) sayAny('kill'); audio.play(pick('death1', 'death2'), { g: .7, pos: c.pos.clone(), ref: 6 }); if (c.gunMesh) c.gunMesh.visible = false; }
  else audio.play(pick('hurt1', 'hurt2'), { g: .6, pos: c.pos.clone(), ref: 6 });
}
function melee() {   // удар лопатой: тихо, сзади — наповал
  if (st.fireT > 0) return; st.fireT = .8; P.play('F', 'Sword_Attack', .1, true); audio.play('whoosh', { g: .6, rate: 1.3 });
  const f = new V3(-Math.sin(look.yaw), 0, -Math.cos(look.yaw));
  for (const g of guards) { if (!g.c.alive) continue; const to = g.c.pos.clone().sub(P.pos); if (to.length() > 1.8 || to.normalize().dot(f) < .5) continue;
    const behind = new V3(-Math.sin(g.c.yaw), 0, -Math.cos(g.c.yaw)).dot(to) > .3 || g.state !== 'alert';
    damageChar(g.c, behind ? 200 : 60, f); audio.play('metal1', { g: .8, rate: .7, pos: g.c.pos.clone() }); makeNoise(P.pos, 6, 'quiet'); break; }
}
function fireRpg() { sayAny('rpg', true);
  const d = camera.getWorldDirection(new V3()), o = camera.position.clone().addScaledVector(d, .4), pb = rayCols(camera.position, d, 1.2, false);
  if (pb) { const hp = camera.position.clone().addScaledVector(d, pb.t); audio.play('rpg', { g: 1.4 }); explode(hp, 1.25, 2.8, { c: pb.c, n: pb.n }); return; }
  const m = rpgModel().children.find(x => x.geometry?.type === 'ConeGeometry').clone(); m.scale.setScalar(1.4); scene.add(m);
  st.projs.push({ p: o, v: d.multiplyScalar(115), m, t: 0 }); audio.play('rpg', { g: 1.4, verb: .5 }); makeNoise(P.pos, 200, 'shot');
  for (let i = 0; i < 6; i++) fx('smoke', P.pos.clone().add(new V3(0, 1.5, 0)).addScaledVector(d, -2), 2, 2.5, new V3(R2(), .5, R2()), 0xcfcac0);
}
function throwGren() { if (S.phase !== 'ground' || INV.gren <= 0 || !P.alive || st.inTun) return; INV.gren--; const d = camera.getWorldDirection(new V3()); const m = new THREE.Mesh(new THREE.SphereGeometry(.05, 10, 8), new THREE.MeshStandardMaterial({ color: 0x3e4630, roughness: .6 })); m.castShadow = true; scene.add(m);
  st.grens.push({ p: P.pos.clone().add(new V3(0, 1.6, 0)).addScaledVector(d, .5), v: d.multiplyScalar(16).add(new V3(0, 4, 0)), m, t: 0 }); P.play('U', 'OverhandThrow', .1, true); audio.play('whoosh', { g: .6, rate: 1.2 }); audio.play('lever2', { g: .4, rate: 1.6 }); $('#tGren').textContent = INV.gren; }
function updProjs(dt) {
  for (let i = st.projs.length - 1; i >= 0; i--) { const q = st.projs[i]; q.t += dt; const p0 = q.p.clone(); q.v.y -= 9.81 * .3 * dt; q.p.addScaledVector(q.v, dt); q.m.position.copy(q.p); q.m.lookAt(q.p.clone().add(q.v)); q.m.rotateX(-Math.PI / 2);
    fx('smoke', q.p.clone(), .8, 1.4, new V3(R2() * .4, .3, R2() * .4), 0xbdb8ae); fx('fire', q.p.clone(), .5, .08);
    const d = q.v.clone().normalize(), L = q.p.distanceTo(p0), h = rayCols(p0, d, L + .3, false); let hitP = h ? p0.clone().addScaledVector(d, h.t) : null, hc = h ? { c: h.c, n: h.n } : null;
    if (!hitP) for (let k = 1; k <= 6; k++) { const s2 = p0.clone().lerp(q.p, k / 6); if (s2.y < groundAt(s2.x, s2.z, s2.y + 1)) { hitP = s2; break; } }
    if (!hitP) for (const g of guards) { if (!g.c.alive) continue; const ch = g.c.chest(), t2 = clamp(ch.clone().sub(p0).dot(d), 0, L), cp = p0.clone().addScaledVector(d, t2); if (cp.distanceTo(ch) < .75) { hitP = cp; break; } }
    if (!hitP) for (const t of towers) if (!t.dead && Math.abs(q.p.x - t.x) < 2.4 && Math.abs(q.p.z - t.z) < 2.4 && q.p.y < 10.4) { hitP = q.p.clone(); break; }
    if (hitP || q.t > 6) { scene.remove(q.m); st.projs.splice(i, 1); explode(hitP || q.p, 1.25, 2.8, hc); } }
  for (let i = st.grens.length - 1; i >= 0; i--) { const q = st.grens[i]; q.t += dt; q.v.y -= 9.81 * dt; const p0 = q.p.clone(); q.p.addScaledVector(q.v, dt);
    const g = groundAt(q.p.x, q.p.z, q.p.y + .2); if (q.p.y < g + .05) { q.p.y = g + .05; if (q.v.y < -2) audio.play('bounce', { g: .7, pos: q.p.clone(), ref: 6 }); q.v.y = Math.abs(q.v.y) * .3; q.v.x *= .5; q.v.z *= .5; }
    const h = rayCols(p0, q.v.clone().normalize(), p0.distanceTo(q.p) + .1, false); if (h) { q.p.copy(p0); q.v.multiplyScalar(-.35); }
    q.m.position.copy(q.p); if (q.t > 3.6) { scene.remove(q.m); st.grens.splice(i, 1); explode(q.p, .8, 0); } }
}
function explode(p, k, R, hit = null) {
  boom(p, k); makeNoise(p, 450, 'boom'); if (inPrison(p) || p.distanceTo(new V3()) < 200) raiseAlarm(p);
  let holed = false; if (hit && hit.c && R < 3) holed = punchHole(hit.c, hit.n ? p.clone().addScaledVector(hit.n, -.1) : p, .8, .7);   // РПГ: дыра под автомат, не проход
  const res = damageArea(p, Math.max(R, 2 + k * 1.6), R > 3 ? 420 : R > 2 ? (holed ? 70 : 150) : 70 * k);
  for (const t of res.towers) { const g = guards.find(q => q.tower && q.c.alive && Math.hypot(q.c.pos.x - t.x, q.c.pos.z - t.z) < 3); if (g) damageChar(g.c, 300, null); }
  res.barrels.forEach((b, i) => setTimeout(() => explode(b.center, 1.1, 0), 120 + i * 180));
  const kill = 4 * k + 1, hurt = 9 * k;
  for (const c of [...guards.map(g => g.c), ...squad.map(s => s.c), friend.c, P]) { if (!c.alive) continue; const d = c.chest().distanceTo(p); if (d > hurt) continue; if (rayCols(p, c.chest().sub(p).normalize(), d - .3, false)) continue;
    const dmg = d < kill ? 200 : 60 * (1 - (d - kill) / (hurt - kill)); if (c === P) hurtP(dmg); else if (guards.some(g => g.c === c)) damageChar(c, dmg, null); else { c.hp -= dmg; if (c.hp <= 0) { c.alive = false; c.play('F', 'Death01', .15, true); } } }
  if (P.alive) { const d = P.pos.distanceTo(p); if (d < 60) st.shake = Math.max(st.shake || 0, (1 - d / 60) * 1.2); }
}

// ---------- урон охраной ----------
const gctx = {
  guardShoot(g, aim) { const c = g.c, o = c.muzzle(), tgt = g.target; if (!tgt) return; if (tgt.isHeli) { tracer(o, HELI.pos.clone().add(new V3(R2() * 3, R2() * 2, R2() * 3)), 0xffb070); audio.play('far', { g: .7, pos: o, ref: 12 }); if (Math.random() < .3) { HV.hp -= 2 + Math.random() * 3; audio.play('metal1', { g: .5, rate: .8 + Math.random() * .4, pos: HELI.pos, ref: 8 }); } return; } const d = o.distanceTo(aim);
    const k = (tgt.stance === 'prone' ? .35 : tgt.stance === 'crouch' ? .65 : 1) * (tgt.moving ? .6 : 1) * (g.tower ? .8 : 1), pHit = clamp(.3 - d / 200, .03, .26) * k;
    const hit = Math.random() < pHit, miss = hit ? .2 : 1 + d * .03, end = aim.clone().add(new V3(R2() * miss, R2() * miss, R2() * miss)); tracer(o, end, 0xffb070);
    audio.play(d < 60 ? pick('ak1', 'ak2') : 'far', { g: d < 60 ? .7 : 1, pos: o, ref: 12 }); fx('flash', o, .45, .05);
    { const sq = squad.find(q => q.c === tgt); if (sq) sq.suppT = 3; else if (tgt === P) for (const q of squad) if (q.c.pos.distanceTo(P.pos) < 25) q.suppT = Math.max(q.suppT || 0, 2); if (Math.random() < .25) sayAny('fire', false, sq); }
    if (hit) { if (tgt === P) hurtP(7 + Math.random() * 8); else { tgt.hp -= 8 + Math.random() * 7; if (tgt.hp <= 0 && tgt.alive) { tgt.alive = false; tgt.play('F', 'Death01', .15, true); msg(tgt === friend.c ? 'Друг погиб' : `${tgt.name} погиб`, ''); if (tgt === friend.c) fail('Друг погиб в перестрелке'); } } }
    else if (tgt === P && end.distanceTo(P.chest()) < 3) audio.play(pick('fly1', 'fly2', 'fly3'), { g: .6, rate: 1.6, pos: P.chest(), ref: 3 }); },
  say: (f, key, prio) => say(f, key, prio),
  allyShoot(f, g) { const o = f.c.muzzle(), aim = g.c.chest(), d = o.distanceTo(aim); tracer(o, aim.clone().add(new V3(R2() * .4, R2() * .4, R2() * .4))); audio.play(pick('ak1', 'ak2'), { g: .8, pos: o, ref: 10 }); fx('flash', o, .45, .05); makeNoise(f.c.pos, 150, 'shot'); if (Math.random() < clamp(.45 - d / 260, .08, .4)) damageChar(g.c, Math.random() < .15 ? 100 : 34, null); },
  onSpotted(g) { if (!S.spottedMsg) { S.spottedMsg = true; tip('Вас заметили!', 2); } }
};
function hurtP(d) { if (!P.alive) return; P.hp -= d; st.dmgT = 1; audio.play(pick('hurt1', 'hurt2'), { g: .7 }); if (P.hp <= 0) { P.alive = false; P.play('F', 'Death01', .15, true); fail('Вы погибли'); } }

// ---------- подкоп, С4, освобождение, посадка: кнопка действия ----------
function digTick(dt, force) {
  st.digging = false; const w = force ? 'shovel' : SLOTS[st.slot].id; if (w !== 'shovel' || !(ctl.fire || force) || !TUN.active) return;
  const face = TUN.nodes[TUN.nodes.length - 1]; if (!force && (!st.inTun || Math.hypot(face.x - P.pos.x, face.z - P.pos.z) > 3.2)) return;
  st.digging = true; const helpers = squad.filter(s => s.c.alive).length, speed = .7 + helpers * .17;
  const r = tunDig(dt, look.yaw, look.pitch, speed); P.play('F', 'Farm_Harvest', .3);
  if (r === 'broke') { const cl = inCell(face); if (cl) msg(cl === friendCell() ? 'Вы в камере друга!' : 'Пролом в чужой камере', cl === friendCell() ? 'Освободите его — кнопка действия' : 'Камера друга дальше: ' + Math.round(face.distanceTo(friendCell().center)) + ' м'); else msg('Выход на поверхность', inPrison(face) ? 'Вы внутри тюрьмы' : ''); }
}
function actTick() {
  // что можно сделать рядом
  let a = null; const f = new V3(-Math.sin(look.yaw), 0, -Math.cos(look.yaw));
  if (!friend.freed && friend.c.alive && P.pos.distanceTo(friend.c.pos) < 2 && Math.abs(P.pos.y - friend.c.pos.y) < 1) a = { id: 'free', t: 'Освободить' };
  else if (P.pos.distanceTo(HELI.pos) < 9) a = { id: 'heli', t: 'В вертолёт' };
  else if (SLOTS[st.slot].id === 'shovel' && !TUN.active && !inPrison(P.pos) && P.pos.y > -.2 && Math.abs(P.pos.x) > 0) a = { id: 'tun', t: 'Подкоп' };
  else if (st.c4.length && !st.plant) a = { id: 'det', t: 'Подрыв С4' };
  if (false) { for (const c of segs) { if (!c.alive) continue; const cp = new V3(clamp(P.pos.x, c.min.x, c.max.x), clamp(P.pos.y + 1, c.min.y, c.max.y), clamp(P.pos.z, c.min.z, c.max.z)); if (cp.distanceTo(P.pos.clone().setY(P.pos.y + 1)) < 1.4) { a = { id: 'c4', t: 'Заложить С4', seg: c, p: cp }; break; } } }
  if (!a) { const lad = BUILD.placed.find(o => o.kind === 'ladder' && o.pos.distanceTo(P.pos) < 1.3); if (lad && !st.climb) a = { id: 'climb', t: 'Залезть', lad }; }
  if (!a && st.pick) a = { id: 'pickgo', t: 'Взлом ' + Math.round(st.pick.t / 4 * 100) + '%' };
  if (!a) { const cd = segs.find(c => c.alive && c.cellDoor && Math.hypot(P.pos.x - c.center.x, P.pos.z - c.center.z) < 1.4); if (cd) a = { id: 'pick', t: 'Взломать', c: cd }; }
  if (!a) { const d = doorNear(P.pos); if (d) a = { id: 'door', t: d.open ? 'Закрыть' : 'Открыть', d }; }
  if (!a) { const gt = segs.find(c => c.alive && c.gate && Math.hypot(P.pos.x - c.center.x, P.pos.z - c.center.z) < 6); if (gt) a = { id: 'gate', t: 'Открыть ворота', c: gt }; }
  st.act = a; $('#bAct').hidden = !a || S.phase !== 'ground'; if (a) $('#tAct').textContent = a.t;
  $('#bBuild').hidden = S.phase !== 'ground' || st.inTun;
}
function doAct() {
  if (S.phase === 'plane') { st.jumpReq = true; return; } const a = st.act; if (!a || (S.phase !== 'ground' && !(S.phase === 'heli' && a.id === 'exitHeli'))) return;
  if (a.id === 'free') { sayAny('freed', true); friend.freed = true; friend.c.play('F', 'Idle_Loop', .5); friend.c.hp = 100; audio.play('unlock', { g: .8 }); msg('Друг освобождён!', 'Уходим к вертолёту — он на поляне к северо-западу'); objectives(); }
  if (a.id === 'tun') { tunStart(P.pos, look.yaw); msg('Подкоп начат', 'Спуститесь в яму и копайте: «Огонь» с лопатой. Вверх смотрите — к выходу'); objectives(); }
  if (a.id === 'c4') { INV.c4--; st.plant = true; P.play('F', 'Fixing_Kneeling', .2, true); audio.play('gear1s', { g: .6 }); st.plantT = 1.8; st.plantDo = () => { st.plant = false; const m = new THREE.Mesh(new THREE.BoxGeometry(.25, .12, .08), new THREE.MeshStandardMaterial({ color: 0xc9c09a, roughness: .9 })); m.position.copy(a.p); m.lookAt(P.pos.clone().setY(a.p.y)); const led = new THREE.Mesh(new THREE.SphereGeometry(.015, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff2020 })); led.position.set(.08, .07, .04); m.add(led); scene.add(m); st.c4.push({ m, p: a.p.clone() }); audio.play('sw', { g: .6, rate: 1.3 }); tip('С4 заложен. Отойдите и нажмите «Подрыв С4»', 3); buildSlots(); }; }
  if (a.id === 'det') { for (const c of st.c4) { scene.remove(c.m); explode(c.p, 1.6, 3.1, c.col ? { c: c.col, n: c.n } : null); } st.c4 = []; audio.play('sw', { g: .7 }); }
  if (a.id === 'heli') board();
  if (a.id === 'exitHeli') leaveHeli();
  if (a.id === 'door') { setDoor(a.d, !a.d.open); a.d.byGuard = false; makeNoise(P.pos, 6, 'quiet'); }
  if (a.id === 'pick') { st.pick = { c: a.c, t: 0 }; audio.play('unlock', { g: .5, rate: .7 }); }
  if (a.id === 'gate') { a.c.alive = false; S.gate = { c: a.c, t: 0 }; audio.play('gate', { g: 1.1, rate: .8, pos: a.c.center, ref: 20 }); makeNoise(a.c.center, 45, 'quiet'); tip('Ворота открываются', 2); }
  if (a.id === 'climb') { st.climb = { lad: a.lad, t: 0 }; }
}
function climbTick(dt) {   // лестница: подъём на 5 м и спуск по другую сторону стены
  const L = st.climb; L.t += dt; const top = L.lad.pos.y + 5.6, f = new V3(-Math.sin(L.lad.yaw), 0, -Math.cos(L.lad.yaw));
  P.play('F', 'ClimbUp_1m', .2, false, 1.2); P.yaw = L.lad.yaw;
  if (L.t < 3) { P.pos.copy(L.lad.pos).addScaledVector(f, .45); P.pos.y = L.lad.pos.y + L.t / 3 * 5.4; if (Math.floor(L.t * 3) !== Math.floor((L.t - dt) * 3)) audio.play('metal1', { g: .4, rate: .9, pos: P.pos.clone(), ref: 4 }); }
  else { P.pos.copy(L.lad.pos).addScaledVector(f, -1.4); P.pos.y = top - .5; P.vy = 0; st.climb = null; tip('Спрыгнули со стены', 2); }
}
function heliUI(on) {
  $('#bJump .t').textContent = on ? 'Вверх' : 'Прыжок'; $('#bCrouch .t').textContent = on ? 'Вниз' : 'Присесть'; $('#tFire').textContent = on ? 'ПУШКА' : 'ОГОНЬ';
  for (const id of ['#bBuild', '#bGren', '#bReload', '#bAds', '#bProne', '#bFireL', '#slots', '#buildBar', '#bC4', '#bDrone', '#bView']) $(id).classList.toggle('bhide', on); st.build = null; hideGhost();
}
function board() {
  if (st.drone) { tip('Сначала верните дрон', 1.5); return; }
  S.phase = 'heli'; HELI.on = true; P.g.visible = false; P.hidden = true; HV.exitOk = false;
  for (const s of squad) if (s.c.alive && s.c.pos.distanceTo(HELI.pos) < 45) { s.aboard = true; s.c.g.visible = false; s.c.hidden = true; }
  if (friend.freed && friend.c.alive && friend.c.pos.distanceTo(HELI.pos) < 35) { friend.aboard = true; friend.c.g.visible = false; friend.c.hidden = true; }
  audio.play('hatch', { g: .9 }); look.pitch = -.15; heliUI(true);
  msg(friend.aboard ? 'Все на борту!' : 'Отряд на борту', friend.aboard ? 'Уходите от тюрьмы на 700 м' : 'Стик — полёт туда, куда смотрит камера; «Вверх»/«Вниз»; «Пушка» — 30 мм ОФЗ. Сядьте рядом с другом, чтобы его забрать');
  objectives();
}
function leaveHeli() {
  S.phase = 'ground'; HELI.on = false; P.hidden = false; P.g.visible = true; const side = new V3(Math.cos(HELI.yaw), 0, -Math.sin(HELI.yaw));
  P.pos.copy(HELI.pos).addScaledVector(side, 3.2); P.pos.y = groundAt(P.pos.x, P.pos.z, P.pos.y + 3); P.vy = 0; trail.length = 0; pushTrail(P.pos);
  squad.forEach((s, i) => { if (!s.aboard) return; s.aboard = false; s.c.hidden = false; s.c.g.visible = true; s.c.pos.copy(P.pos).addScaledVector(side, 1.5 + i * .9).add(new V3(0, 0, i - 1)); s.c.pos.y = groundAt(s.c.pos.x, s.c.pos.z, s.c.pos.y + 3); });
  if (friend.aboard) { friend.aboard = false; friend.c.hidden = false; friend.c.g.visible = true; friend.c.pos.copy(P.pos).addScaledVector(side, -1.2); }
  heliUI(false); $('#alt').hidden = true; audio.play('hatch', { g: .8 }); tip('Высадка', 1.5);
}
function checkWin() { }

// ---------- вертолёт ----------
function phaseHeli(dt) {
  const H = HELI; H.rpm = Math.min(1, H.rpm + dt * .3); vm.visible = false; vmKind = null; vm.clear(); const lift = H.rpm > .8, g = hAt(H.pos.x, H.pos.z), agl = H.pos.y - g;
  const up = (st.upBtn || input.keys.has('Space') ? 1 : 0) - (st.downBtn || input.keys.has('KeyC') || input.keys.has('ControlLeft') ? 1 : 0);
  const cf = new V3(-Math.sin(look.yaw), 0, -Math.cos(look.yaw)), cr = new V3(Math.cos(look.yaw), 0, -Math.sin(look.yaw)), mag = Math.min(1, Math.hypot(ctl.vx, ctl.vy));
  const want = cf.clone().multiplyScalar(-ctl.vy).addScaledVector(cr, ctl.vx); if (want.lengthSq() > 1) want.normalize(); want.multiplyScalar(lift && agl > 1.5 ? 62 : 0);
  H.vel.x += (want.x - H.vel.x) * dt * .9; H.vel.z += (want.z - H.vel.z) * dt * .9; H.vel.y += ((lift ? up * 10 : -2) - H.vel.y) * dt * 2;
  // нос плавно за камерой (удобно целиться), на земле — стоим
  if (agl > 1.5) { let dy = look.yaw - H.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); H.yaw += clamp(dy, -1.6 * dt, 1.6 * dt); }
  if (H.pos.y <= g + .06 && H.vel.y < 0) { H.vel.set(H.vel.x * .8, 0, H.vel.z * .8); }
  for (const c of colsNear(H.pos.x, H.pos.z, 8)) if (H.pos.y < c.max.y + 1 && H.pos.x > c.min.x - 4 && H.pos.x < c.max.x + 4 && H.pos.z > c.min.z - 4 && H.pos.z < c.max.z + 4 && !c.tree) { H.pos.y = Math.max(H.pos.y, c.max.y + 1); H.vel.y = Math.max(H.vel.y, 0); }
  H.pos.addScaledVector(H.vel, dt); H.pos.y = Math.max(H.pos.y, g + .05);
  const lf = new V3(-Math.sin(H.yaw), 0, -Math.cos(H.yaw)), lr = new V3(Math.cos(H.yaw), 0, -Math.sin(H.yaw));
  H.pitch = lerp(H.pitch, -H.vel.dot(lf) / 62 * .28, dt * 2.5); H.roll = lerp(H.roll, -H.vel.dot(lr) / 62 * .3, dt * 2.5);
  // камера: обзор пальцем вокруг вертолёта
  const back = 22, cp = H.pos.clone().add(new V3(Math.sin(look.yaw) * Math.cos(look.pitch) * back, 5 - Math.sin(look.pitch) * back, Math.cos(look.yaw) * Math.cos(look.pitch) * back)); cp.y = Math.max(cp.y, hAt(cp.x, cp.z) + 1.5);
  camera.position.lerp(cp, Math.min(1, dt * 6)); const aimDir = new V3(-Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), -Math.cos(look.yaw) * Math.cos(look.pitch)); camera.lookAt(camera.position.clone().add(aimDir)); camera.fov = 66; camera.updateProjectionMatrix();
  sunFollow(H.pos);
  // пушка 30 мм ОФЗ: по прицелу в центре экрана
  HV.fireT -= dt; if (ctl.fire && HV.ammo > 0 && HV.fireT <= 0 && lift) { HV.fireT = .096; HV.ammo--;
    const o = camera.position.clone(), d = camera.getWorldDirection(new V3()); d.x += R2() * .004; d.y += R2() * .004; d.z += R2() * .004; d.normalize();
    let t = 1500; const hc = rayCols(o, d, t, true); if (hc) t = hc.t; for (let k = 5; k < t; k += 4) { const q = o.clone().addScaledVector(d, k); if (q.y < hAt(q.x, q.z)) { t = k; break; } }
    for (const gg of guards) { const r = rayChar(o, d, gg.c, t); if (r) t = r.t; }
    const hp = o.clone().addScaledVector(d, t), gun = H.g.localToWorld(H.gun.clone()); tracer(gun, hp, 0xffc070); fx('flash', gun, 1.1, .05); HV.shells.push({ p: hp, t: gun.distanceTo(hp) / 805 });
    audio.play('m230', { g: 1, rate: .95 + Math.random() * .1, pos: gun, ref: 20 }); makeNoise(gun, 350, 'shot'); H.pitch += .004; }
  for (let i = HV.shells.length - 1; i >= 0; i--) { const sh = HV.shells[i]; if ((sh.t -= dt) > 0) continue; HV.shells.splice(i, 1);
    boom(sh.p, .4); damageArea(sh.p, 2.2, 45); for (const gg of guards) { if (!gg.c.alive) continue; const dd = gg.c.chest().distanceTo(sh.p); if (dd < 3.2) damageChar(gg.c, 200, null); else if (dd < 6) damageChar(gg.c, 45, null); }
    for (const b of barrels) if (b.alive && b.center.distanceTo(sh.p) < 2) { b.alive = false; b.mesh.visible = false; explode(b.center, 1.1, 0); } }
  // отряд стреляет с борта
  for (const [i, s] of squad.entries()) { if (!s.aboard || !s.c.alive) continue; s.hFire = (s.hFire || 0) - dt; if (s.hFire > 0) continue;
    const seat = H.g.localToWorld(new V3(i % 2 ? 1.4 : -1.4, 1.4, 0)); let tg = null, bd = 380; for (const gg of guards) { if (!gg.c.alive || gg.state === 'patrol' && !G.alarm) continue; const dd = gg.c.pos.distanceTo(seat); if (dd < bd && canSee(seat, gg.c.chest(), bd)) { bd = dd; tg = gg; } }
    if (!tg) { s.hFire = .5; continue; } s.hBurst = (s.hBurst || 0) + 1; s.hFire = s.hBurst % 5 ? .1 : .7; tracer(seat, tg.c.chest().add(new V3(R2() * .6, R2() * .6, R2() * .6))); audio.play(pick('ak1', 'ak2'), { g: .5, pos: seat, ref: 10 }); if (Math.random() < clamp(.3 - bd / 1500, .06, .3)) damageChar(tg.c, Math.random() < .2 ? 100 : 34, null); if (Math.random() < .015) sayAny('kill'); }
  // забрать друга: сесть рядом
  if (agl < 1.4 && friend.freed && friend.c.alive && !friend.aboard && friend.c.pos.distanceTo(H.pos) < 26) { friend.aboard = true; friend.c.g.visible = false; friend.c.hidden = true; msg('Друг на борту!', 'Уходите от тюрьмы на 700 м'); sayAny('freed', true); objectives(); }
  // кнопка действия: высадка на земле
  const canExit = agl < 1.4 && Math.hypot(H.vel.x, H.vel.z) < 3; $('#bAct').hidden = !canExit; if (canExit) { $('#tAct').textContent = 'Выйти'; st.act = { id: 'exitHeli' }; } else st.act = null;
  $('#alt').hidden = false; $('#alt').innerHTML = `${Math.round(agl)} м<small>${Math.round(Math.hypot(H.vel.x, H.vel.z) * 3.6)} км/ч · 30 мм: ${HV.ammo} · корпус ${Math.max(0, Math.round(HV.hp / 4))}%</small>`;
  if (friend.aboard && Math.hypot(H.pos.x, H.pos.z) > 700 && agl > 40) win();
  if (HV.hp <= 0 && !S.end) { boom(H.pos, 2); H.g.visible = false; fail('Вертолёт сбит'); }
}
function win() { if (S.end) return; sayAny('win', true); S.end = true; const t = Math.round(S.time), sq = squad.filter(s => s.c.alive).length;
  setTimeout(() => { S.phase = 'end'; $('#endT').textContent = 'Побег удался!'; $('#endS').textContent = `Друг на свободе. Время операции ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}. ${G.alarm ? 'Тревога была поднята' : 'Тихо — охрана так ничего и не поняла'}. Отряд: ${sq + 1} из 4. Обезврежено охранников: ${S.stats.kills}. Длина подкопа: ${Math.round(TUN.len)} м.`; $('#endScr').hidden = false; }, 1200); }
function fail(why) { if (S.end) return; S.end = true; setTimeout(() => { S.phase = 'end'; $('#endT').textContent = 'Операция провалена'; $('#endS').textContent = why + '.'; $('#endScr').hidden = false; }, 2200); }

// ---------- стройка ----------
function toggleBuild() { if (S.phase !== 'ground' || st.inTun) return; st.build = st.build ? null : 'wall'; if (!st.build) hideGhost(); buildBar(); }
function aimPoint() {   // точка, куда смотрит прицел (не дальше 4,5 м по земле)
  const o = camera.position.clone(), d = camera.getWorldDirection(new V3()); let t = 6; const h = rayCols(o, d, 6, false); if (h) t = h.t - .04;
  for (let k = .4; k < t; k += .2) { const q = o.clone().addScaledVector(d, k); if (q.y < groundAt(q.x, q.z, q.y)) { t = k; break; } }
  const p = o.addScaledVector(d, t), f = new V3(d.x, 0, d.z).normalize(), fl = (p.x - P.pos.x) * f.x + (p.z - P.pos.z) * f.z;
  if (fl < 1.4) p.addScaledVector(f, 1.4 - fl); if (fl > 4.5) p.addScaledVector(f, 4.5 - fl); return p;
}
function buildTick() { if (!st.build) { hideGhost(); return; }
  const d = camera.getWorldDirection(new V3()), fwd = new V3(d.x, 0, d.z).normalize(), sn = snapBuild(st.build, aimPoint(), fwd, P.pos.y, st.buildYaw);
  const K = BUILD.kinds.find(k => k.id === st.build), ok = sn.ok && INV[K.res] >= K.cost; buildGhost(st.build, sn.pos, sn.yaw, ok); st.buildOk = ok;
  if (ctl.fire && ok && st.fireT <= 0) { place(st.build, sn); INV[K.res] -= K.cost; st.fireT = K.grid ? .3 : .6; if (!K.grid) ctl.fire = st.fireBtn = input.fire = false; buildBar(); }
  else if (ctl.fire && !ok && st.fireT <= 0 && INV[K.res] < K.cost) { tip('Не хватает материалов', 1.2); st.fireT = .8; } }
function buildBar() { const bb = $('#buildBar'), on = !!st.build; bb.hidden = !on; for (const id of ['#bGren', '#bReload', '#bAds', '#bFireL', '#slots', '#ammo', '#bAct', '#bProne']) $(id).classList.toggle('bhide', on); $('#bRot').hidden = $('#bBX').hidden = !on; $('#bBuild').classList.toggle('hot', on);
  if (!on) { $('#tFire').textContent = 'ОГОНЬ'; return; } $('#tFire').textContent = 'ПОСТАВИТЬ';
  bb.replaceChildren(...BUILD.kinds.map(k => { const b = document.createElement('button'); b.className = st.build === k.id ? 'sel' : ''; b.textContent = `${k.name} ${Math.floor(INV[k.res] / k.cost)}`; b.addEventListener('pointerdown', e => { e.stopPropagation(); st.build = k.id; buildBar(); }); return b; }),
  ); }

// ---------- звуки ----------
function sounds(dt) {
  const v = voices; if (!v.cabin) return; const inPl = S.phase === 'plane';
  v.cabin.tick(null, inPl ? .9 : 0, 1, 2600); v.wind.tick(null, S.phase === 'free' ? 1.4 : S.phase === 'chute' ? .35 : inPl && PLANE.t > 18 ? .6 : S.phase === 'ground' ? .12 : 0, S.phase === 'free' ? 1.5 : 1);
  v.chute.tick(null, S.phase === 'chute' ? .35 : 0, 1.1); v.field.tick(null, S.phase === 'ground' ? (P.inTunnel ? .05 : .4) : 0);
  if (v.mavic) v.mavic.tick(st.drone ? st.drone.pos : null, st.drone ? .55 : 0, st.drone ? 1.5 + st.drone.vel.length() * .03 : 1, 12000);
  v.heli.tick(HELI.pos.clone().add(new V3(0, 3, 0)), (S.phase === 'ground' || S.phase === 'heli' ? 1 : 0) * (.4 + HELI.rpm * .9), .75 + HELI.rpm * .3, 9000);
  if (S.phase === 'ground' && P.moving && !st.digging) { st.stepT -= dt * (P.sprint ? 2.2 : P.stance === 'crouch' ? .7 : P.stance === 'prone' ? .5 : 1.25); if (st.stepT <= 0) { st.stepT = .45; const surf = inPrison(P.pos) ? 'walk' : P.sprint ? 'run' : 'walk'; audio.play(P.sprint ? pick('run1', 'run2') : pick('walk1', 'walk2', 'walk3'), { g: P.stance === 'stand' ? .55 : .3, rate: .95 + Math.random() * .1 }); if (Math.random() < .35) audio.play(pick('gear1', 'gear2'), { g: .25 }); if (P.sprint && inPrison(P.pos)) makeNoise(P.pos, 9, 'quiet'); } }
}

// ---------- интерфейс ----------
function msg(t, s) { const m = $('#msg'); m.replaceChildren(t, Object.assign(document.createElement('small'), { textContent: s || '' })); m.hidden = false; S.msgT = 4.5; }
function tip(t, d = 2) { const m = $('#tip'); m.textContent = t; m.hidden = false; S.tipT = d; }
function buildSlots() {
  const el = $('#slots');
  if (el.childElementCount !== SLOTS.length) el.replaceChildren(...SLOTS.map((s, i) => { const b = document.createElement('button'); b.className = 'slot'; b.innerHTML = `<span></span><small></small>`; b.addEventListener('pointerdown', e => { e.stopPropagation(); selSlot(i); }); return b; }));
  SLOTS.forEach((s, i) => { const b = el.children[i], inv = INV[s.id]; b.classList.toggle('sel', i === st.slot); b.children[0].textContent = s.name; b.children[1].textContent = inv ? inv.mag + ' / ' + inv.res : s.id === 'shovel' ? (TUN.active ? 'подкоп ' + Math.round(TUN.len) + ' м' : 'копать') : ''; });
  $('#tGren').textContent = INV.gren;
}
function objectives() {
  const fc = friendCell(), o = [];
  o.push([S.phase !== 'plane', 'Прыжок над зоной высадки']); o.push([friend?.freed, 'Добраться до камеры друга (' + BLK[fc.blk].name + ', камера ' + (fc.i + 1) + ')']); o.push([friend?.freed, 'Освободить друга']); o.push([S.phase === 'heli', 'Довести всех до вертолёта']); o.push([false, 'Улететь от тюрьмы на 700 м']);
  const i = o.findIndex(x => !x[0]); $('#obj').innerHTML = i < 0 ? '' : `<div class="cur">▸ ${o[i][1]}</div>` + (o[i + 1] ? `<div>· ${o[i + 1][1]}</div>` : '');
}
let hudT = 0;
function hud(dt) {
  S.msgT -= dt; if (S.msgT <= 0) $('#msg').hidden = true; S.tipT -= dt; if (S.tipT <= 0) $('#tip').hidden = true;
  st.dmgT = Math.max(0, st.dmgT - dt * 1.4); $('#vig').style.boxShadow = `inset 0 0 140px 50px rgba(160,0,0,${st.dmgT * .55})`;
  hudT -= dt; if (hudT > 0) return; hudT = .15;
  $('#hp').style.width = Math.max(0, P ? P.hp : 100) + '%'; { const tm = $('#team'); $('#obj').style.top = (tm.offsetTop + tm.offsetHeight + 6) + 'px'; } $('#alarm').hidden = !G.alarm;
  const w = SLOTS[st.slot].id, inv = INV[w]; $('#ammo').textContent = S.phase === 'ground' ? (st.reloadT > 0 ? 'перезарядка…' : inv ? `${inv.mag} | ${inv.res}` : w === 'shovel' ? (st.inTun ? `подкоп ${TUN.len.toFixed(1)} м · до камеры ${Math.round(TUN.nodes.length ? TUN.nodes[TUN.nodes.length - 1].distanceTo(friendCell().center.clone().setY(-1.5)) : 0)} м` : '') : '') : '';
  $('#team').innerHTML = [['Вы', P ? P.hp : 100, P?.alive ?? true], ...squad.map(s => [s.name, s.c.hp, s.c.alive]), ...(friend?.freed ? [['Друг', friend.c.hp, friend.c.alive]] : [])].map(([n, h, a], i) => `<div class="${a ? '' : 'dead'}"><b>${i + 1}</b>${n}<i><u style="width:${Math.max(0, h)}%"></u></i></div>`).join('');
  // компас
  const hd = ((-look.yaw * 180 / Math.PI) % 360 + 360) % 360, strip = $('#cStrip'), W = strip.parentElement.clientWidth, pxPerDeg = W / 120;
  if (!strip.childElementCount) { const L = { 0: 'С', 45: 'СВ', 90: 'В', 135: 'ЮВ', 180: 'Ю', 225: 'ЮЗ', 270: 'З', 315: 'СЗ' }; let h = ''; for (let a = -180; a <= 540; a += 15) { const n = ((a % 360) + 360) % 360; h += `<span class="${L[n] ? '' : 'm'}" data-a="${a}">${L[n] || n}</span>`; } h += '<span class="mk" id="mkF" style="color:#ff5a4a">◆</span><span class="mk" id="mkH" style="color:#6fe39a">✚</span>'; strip.innerHTML = h; }
  for (const s of strip.children) if (s.dataset.a) s.style.left = (W / 2 + (+s.dataset.a - hd) * pxPerDeg) + 'px';
  const brg = p => { const a = Math.atan2(p.x - (P?.pos.x || 0), -(p.z - (P?.pos.z || 0))) * 180 / Math.PI; let d = ((a - hd) % 360 + 540) % 360 - 180; return W / 2 + d * pxPerDeg; };
  $('#mkF').style.left = brg(friend?.freed ? HELI.pos : friendCell().center) + 'px'; $('#mkH').style.left = brg(HELI.pos) + 'px';
  if (S.phase === 'ground') buildSlots();
}
// мини-карта и прицел — на холсте поверх
function overlay() {
  const W = innerWidth, H = innerHeight, c = ov2; c.clearRect(0, 0, W, H); if (S.phase === 'menu' || !P) return;
  if (S.phase === 'ground') for (const g of guards) if (g.marked > 0 && g.c.alive) { const q = g.c.head().add(new V3(0, .45, 0)).project(camera); if (q.z > 1 || q.z < -1) continue; const x = (q.x + 1) / 2 * W, y = (1 - q.y) / 2 * H, a = Math.min(1, g.marked / 5);
    c.globalAlpha = a; c.fillStyle = g.state === 'alert' ? '#ff3a2a' : '#ff8a3a'; c.beginPath(); c.moveTo(x, y - 7); c.lineTo(x + 6, y); c.lineTo(x, y + 7); c.lineTo(x - 6, y); c.fill(); c.font = '700 10px JetBrains Mono'; c.textAlign = 'center'; c.fillText(Math.round(g.c.pos.distanceTo(st.drone ? st.drone.pos : P.pos)) + ' м', x, y - 10); c.globalAlpha = 1; }
  if (st.drone) { const D = st.drone, g0 = hAt(D.pos.x, D.pos.z); c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1.5; c.strokeRect(W / 2 - 22, H / 2 - 22, 44, 44); c.beginPath(); c.moveTo(W / 2 - 6, H / 2); c.lineTo(W / 2 + 6, H / 2); c.moveTo(W / 2, H / 2 - 6); c.lineTo(W / 2, H / 2 + 6); c.stroke();
    c.font = '700 12px JetBrains Mono'; c.fillStyle = '#fff'; c.textAlign = 'left'; c.shadowColor = '#000'; c.shadowBlur = 4;
    c.fillText(`H ${Math.round(D.pos.y - g0)} м   D ${Math.round(Math.hypot(D.pos.x - P.pos.x, D.pos.z - P.pos.z))} м   ${(Math.hypot(D.vel.x, D.vel.z)).toFixed(1)} м/с   АКБ ${Math.round(D.bat * 100)}%   ZOOM ${DZOOM[D.zi]}×`, 18, H - 120);
    c.textAlign = 'center'; c.fillText('MAVIC 3 · ' + (D.ret ? 'ВОЗВРАТ' : 'ЗАПИСЬ ●'), W / 2, 50); c.textAlign = 'left'; c.shadowBlur = 0; }
  // прицел
  if (S.phase === 'ground' && P.alive && !st.drone) { const hp = HELI.pos.clone().add(new V3(0, 5, 0)), d = hp.distanceTo(P.pos); if (d > 12) { const q = hp.clone().project(camera); let x = (q.x + 1) / 2 * W, y = (1 - q.y) / 2 * H; const behind = q.z > 1; if (behind) { x = W - x; y = H - 40; } x = clamp(x, 40, W - 40); y = clamp(y, 60, H - 110);
    c.fillStyle = 'rgba(111,227,154,.95)'; c.font = '800 15px Manrope'; c.textAlign = 'center'; c.shadowColor = '#000'; c.shadowBlur = 4; c.fillText('✚ Вертолёт', x, y); c.font = '700 11px JetBrains Mono'; c.fillText(Math.round(d) + ' м', x, y + 14); c.shadowBlur = 0; } }
  if (S.phase === 'heli') { const cx = W / 2, cy = H / 2; c.strokeStyle = 'rgba(120,255,150,.9)'; c.lineWidth = 1.6; c.beginPath(); c.arc(cx, cy, 16, 0, 7); c.moveTo(cx - 30, cy); c.lineTo(cx - 20, cy); c.moveTo(cx + 20, cy); c.lineTo(cx + 30, cy); c.moveTo(cx, cy + 20); c.lineTo(cx, cy + 30); c.stroke(); c.fillStyle = 'rgba(120,255,150,.95)'; c.fillRect(cx - 1.5, cy - 1.5, 3, 3); c.font = '700 11px JetBrains Mono'; c.textAlign = 'center'; c.fillText('30 мм ОФЗ · ' + HV.ammo, cx, cy + 46); }
  if (S.phase === 'ground' && P.alive && !(st.ads && P.weapon === 'ak') && P.weapon !== 'shovel' && !st.build) { const g = 6 + st.spread * 400 + (P.moving ? 6 : 0) + (st.ads ? -4 : 0); c.strokeStyle = 'rgba(255,255,255,.92)'; c.lineWidth = 2; c.beginPath(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(W / 2 + dx * g, H / 2 + dy * g); c.lineTo(W / 2 + dx * (g + 7), H / 2 + dy * (g + 7)); } c.stroke(); c.fillStyle = '#fff'; c.fillRect(W / 2 - 1, H / 2 - 1, 2, 2); }
  if (st.ads && P.weapon === 'ak' && S.phase === 'ground') { c.fillStyle = '#ff3a2a'; c.beginPath(); c.arc(W / 2, H / 2, 2.4, 0, 7); c.fill(); c.strokeStyle = 'rgba(255,60,40,.5)'; c.lineWidth = 1; c.beginPath(); c.arc(W / 2, H / 2, 9, 0, 7); c.stroke(); }
  if (st.hitT > 0) { st.hitT -= 1 / 60; c.strokeStyle = '#ff5050'; c.lineWidth = 2.5; c.beginPath(); for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { c.moveTo(W / 2 + dx * 5, H / 2 + dy * 5); c.lineTo(W / 2 + dx * 12, H / 2 + dy * 12); } c.stroke(); }
  // мини-карта (север вверху)
  const R = Math.min(78, H * .2), mx = W - R - 12, my = R + 14, sc = R / 210, me = S.phase === 'heli' ? HELI.pos : P.pos;
  c.save(); c.beginPath(); c.rect(mx - R, my - R, R * 2, R * 2); c.clip(); c.fillStyle = 'rgba(28,36,22,.82)'; c.fillRect(mx - R, my - R, R * 2, R * 2);
  const tp = (x, z) => [mx + (x - me.x) * sc, my + (z - me.z) * sc];
  drawMap(c, tp, sc, false);
  c.restore(); c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1; c.strokeRect(mx - R, my - R, R * 2, R * 2);
  c.save(); c.translate(mx, my); c.rotate(-look.yaw + Math.PI); c.fillStyle = '#ffd24a'; c.beginPath(); c.moveTo(0, 7); c.lineTo(-5, -5); c.lineTo(5, -5); c.fill(); c.restore();
  c.fillStyle = '#cfd6c4'; c.font = '700 10px Manrope'; c.textAlign = 'center'; c.fillText('С', mx, my - R + 11);
}
function drawMap(c, tp, sc, big) {
  c.lineWidth = Math.max(1, sc * 1.2);
  // тюрьма
  c.fillStyle = 'rgba(120,118,110,.55)'; let [a, b] = tp(PR.x0, PR.z0), [e, f] = tp(PR.x1, PR.z1); c.fillRect(a, b, e - a, f - b); c.strokeStyle = '#d8d4c8'; c.strokeRect(a, b, e - a, f - b);
  c.fillStyle = 'rgba(70,72,74,.9)'; for (const B of BLK) { [a, b] = tp(B.x0, B.z0); [e, f] = tp(B.x1, B.z1); c.fillRect(a, b, e - a, f - b); }
  for (const [x0, x1, z0, z1] of [[-25, 25, 22, 40], [52, 82, 26, 52]]) { [a, b] = tp(x0, z0); [e, f] = tp(x1, z1); c.fillRect(a, b, e - a, f - b); }
  const fc = friendCell(); [a, b] = tp(fc.x0, fc.z0); [e, f] = tp(fc.x1, fc.z1); c.fillStyle = '#ff4a3a'; c.fillRect(a, b, e - a, f - b);
  if (big) { c.fillStyle = '#fff'; c.font = '700 12px Manrope'; c.fillText('Камера друга', (a + e) / 2, b - 6); }
  // подкоп
  if (TUN.nodes.length) { c.strokeStyle = '#c89a5a'; c.lineWidth = Math.max(2, sc * 1.3); c.beginPath(); TUN.nodes.forEach((n, i) => { const [x, y] = tp(n.x, n.z); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); }
  // вертолёт и зона высадки
  [a, b] = tp(HELI.pos.x, HELI.pos.z); c.fillStyle = '#6fe39a'; c.font = `800 ${big ? 18 : 13}px Manrope`; c.textAlign = 'center'; c.fillText('H', a, b + 5);
  if (big) { [a, b] = tp(DZ.x, DZ.z); c.strokeStyle = '#ffc24a'; c.setLineDash([5, 4]); c.beginPath(); c.arc(a, b, 60 * sc, 0, 7); c.stroke(); c.setLineDash([]); c.fillStyle = '#ffc24a'; c.fillText('Зона высадки', a, b - 60 * sc - 6); }
  // отряд, друг, известные охранники
  for (const s of squad) if (s.c.alive) { [a, b] = tp(s.c.pos.x, s.c.pos.z); c.fillStyle = '#7ad0ff'; c.beginPath(); c.arc(a, b, big ? 4 : 3, 0, 7); c.fill(); }
  if (friend?.freed) { [a, b] = tp(friend.c.pos.x, friend.c.pos.z); c.fillStyle = '#ff9a3a'; c.beginPath(); c.arc(a, b, big ? 5 : 3.5, 0, 7); c.fill(); }
  if (G.alarm) for (const g of guards) if (g.c.alive && g.state === 'alert' && g.target) { [a, b] = tp(g.c.pos.x, g.c.pos.z); c.fillStyle = '#ff4040'; c.fillRect(a - 2, b - 2, 4, 4); }
}
function openMap() { if (!P) return; const scr = $('#mapScr'), cv = $('#mapCv'); scr.hidden = false; S.prevPhase = S.phase === 'pause' ? S.prevPhase : S.phase; S.phase = 'pause';
  const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); cv.width = r.width * d; cv.height = r.height * d; const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.fillStyle = '#243020'; c.fillRect(0, 0, r.width, r.height);
  const sc = Math.min(r.width / 900, r.height / 560), cx = r.width / 2 + 60 * sc, cy = r.height / 2 - 40 * sc, tp = (x, z) => [cx + x * sc, cy + z * sc];
  c.fillStyle = 'rgba(40,60,30,.8)'; for (let i = 0; i < 200; i++) { const x = (i * 97) % 900 - 450, z = (i * 61) % 560 - 280; } drawMap(c, tp, sc, true);
  const me = S.prevPhase === 'heli' ? HELI.pos : P.pos, [a, b] = tp(me.x, me.z); c.save(); c.translate(a, b); c.rotate(-look.yaw + Math.PI); c.fillStyle = '#ffd24a'; c.beginPath(); c.moveTo(0, 9); c.lineTo(-6, -6); c.lineTo(6, -6); c.fill(); c.restore();
  c.fillStyle = '#cfd6c4'; c.font = '700 12px Manrope'; c.textAlign = 'left'; c.fillText('Север ↑ · 100 м = ' + Math.round(100 * sc) + ' px', 12, r.height - 12); }
function openBag() { if (!P) return; S.prevPhase = S.phase === 'pause' ? S.prevPhase : S.phase; S.phase = 'pause'; $('#bagScr').hidden = false;
  const items = [['АК-74М', `${INV.ak.mag} + ${INV.ak.res} патр.`, 'взять'], ['ПБ с глушителем', `${INV.pm.mag} + ${INV.pm.res} патр.`, 'взять'], ['РПГ-7', `${INV.rpg.mag} + ${INV.rpg.res} выстр.`, 'взять'], ['Лопата', TUN.active ? `подкоп ${Math.round(TUN.len)} м` : 'для подкопа', 'взять'],
    ['Заряды С4', INV.c4 + ' шт.', 'заложить'], ['Гранаты РГД-5', INV.gren + ' шт.', 'бросить'], ['Аптечки', INV.med + ' шт.', P.hp < 100 ? 'лечиться' : 'здоров'], ['Доски', INV.planks + ' шт.', 'строить'], ['Мешки с песком', INV.bags + ' шт.', 'строить'], ['Лестница 6 м', INV.ladder + ' шт.', 'поставить'], ['Дрон Mavic 3', INV.drone ? 'готов, заряд 100%' : 'нет', 'запустить']];
  $('#bagItems').innerHTML = items.map(([n, v, a], i) => `<div class="item" data-i="${i}">${n}<small>${v} · <b style="color:var(--amber)">${a}</b></small></div>`).join('');
  for (const el of $('#bagItems').children) el.addEventListener('click', () => { const i = +el.dataset.i; audio.play('sw', { g: .4 });
    if (i < 4) { selSlot(i); closeScr(); tip('В руках: ' + SLOTS[i].name, 1.5); }
    else if (i === 4) { closeScr(); setMode('c4'); }
    else if (i === 5) { closeScr(); if (INV.gren > 0) throwGren(); else tip('Гранат нет', 1.5); }
    else if (i === 6) { if (INV.med > 0 && P.hp < 100) { INV.med--; P.hp = Math.min(100, P.hp + 60); audio.play('gear1', { g: .6 }); tip('Перевязались: +60', 1.5); closeScr(); } else tip(INV.med ? 'Вы здоровы' : 'Аптечек нет', 1.5); }
    else if (i >= 7 && i <= 9) { closeScr(); if (S.phase !== 'ground' || st.inTun) return; st.build = i === 7 ? 'wall' : i === 8 ? 'bags' : 'ladder'; buildBar(); }
    else if (i === 10) { closeScr(); launchDrone(); } });
  const fc = friendCell(); $('#bagTeam').innerHTML = [...squad.map(s => [s.name, s.c.alive ? Math.round(s.c.hp) + '%' : 'погиб']), ['Друг', friend.freed ? (friend.c.alive ? 'с отрядом' : 'погиб') : `${BLK[fc.blk].name}, камера ${fc.i + 1}`], ['Тревога', G.alarm ? 'поднята' : 'нет'], ['Охрана', guards.filter(g => g.c.alive).length + ' на ногах · отмечено ' + guards.filter(g => g.c.alive && g.marked > 0).length]].map(([n, v]) => `<div class="item">${n}<small>${v}</small></div>`).join(''); }
// ---------- режимы: закладка С4 (прилипает к любой поверхности) ----------
let c4Ghost = null;
const c4Mesh = (ghost = false) => { const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0xc9c09a, roughness: .9, transparent: ghost, opacity: ghost ? .6 : 1 }); const b = new THREE.Mesh(new RoundedBoxGeometry(.26, .14, .07, 2, .015), m); g.add(b);
  const tape = new THREE.Mesh(new THREE.BoxGeometry(.27, .03, .075), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: .8 })); g.add(tape); const box = new THREE.Mesh(new RoundedBoxGeometry(.07, .05, .04, 2, .01), new THREE.MeshStandardMaterial({ color: 0x1a1a1a })); box.position.set(.06, .03, .05); g.add(box);
  const led = new THREE.Mesh(new THREE.SphereGeometry(.009, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff2020 })); led.position.set(.08, .04, .072); g.add(led); g.userData.led = led; return g; };
function setMode(m) { if (m === 'c4' && INV.c4 <= 0) { tip('Зарядов С4 нет', 1.5); return; } if (S.phase !== 'ground' || st.inTun && m === 'c4') return; if (st.build) toggleBuild(); st.mode = m; modeUI(); if (m === 'c4') tip('Наведите на стену, дверь, решётку или землю — «Заложить»', 2.5); }
function modeUI() { const on = !!st.mode || !!st.drone; for (const id of ['#bGren', '#bReload', '#bFireL', '#slots', '#ammo', '#bProne', '#bBuild', '#bC4', '#bDrone']) $(id).classList.toggle('bhide', on); $('#bBX').hidden = !on; $('#bAds').classList.toggle('bhide', st.mode === 'c4');
  $('#tFire').textContent = st.drone ? 'ОТМЕТИТЬ' : st.mode === 'c4' ? 'ЗАЛОЖИТЬ' : 'ОГОНЬ'; $('#bBX .t').textContent = st.drone ? 'Вернуть' : 'Выход'; $('#bJump .t').textContent = st.drone ? 'Вверх' : 'Прыжок'; $('#bCrouch .t').textContent = st.drone ? 'Вниз' : 'Присесть'; $('#bAds .t').textContent = st.drone ? 'Зум ×' + DZOOM[st.drone.zi] : 'Прицел';
  if (!st.mode && c4Ghost) c4Ghost.visible = false; }
function c4Tick(dt) {
  if (st.mode !== 'c4') return; const o = camera.position.clone(), d = camera.getWorldDirection(new V3());
  let p = null, n = null, col = null; const h = rayCols(o, d, 3.2, false); if (h) { p = o.clone().addScaledVector(d, h.t - .035); n = h.n; col = h.c; }
  else for (let t = .3; t < 3.2; t += .1) { const q = o.clone().addScaledVector(d, t); const g = groundAt(q.x, q.z, q.y + .3); if (q.y < g) { p = new V3(q.x, g + .03, q.z); n = new V3(0, 1, 0); break; } }
  if (!c4Ghost) { c4Ghost = c4Mesh(true); scene.add(c4Ghost); } c4Ghost.visible = !!p;
  if (p) { c4Ghost.position.copy(p); c4Ghost.lookAt(p.clone().add(n)); if (Math.abs(n.y) > .9) c4Ghost.rotateZ(look.yaw); }
  if (ctl.fire && p && !st.plant && INV.c4 > 0) { ctl.fire = st.fireBtn = input.fire = false; INV.c4--; st.plant = true; P.play('F', p.y < P.pos.y + .8 ? 'Fixing_Kneeling' : 'Interact', .2, true); audio.play('gear1s', { g: .6 });
    const pp = p.clone(), nn = n.clone(), cc = col; st.plantT = 1.2; st.plantDo = () => { st.plant = false; const m = c4Mesh(); m.position.copy(pp); m.lookAt(pp.clone().add(nn)); scene.add(m); st.c4.push({ m, p: pp, n: nn, col: cc }); audio.play('sw', { g: .6, rate: 1.3 }); if (Math.random() < .6) sayAny('c4', true); tip(`С4 заложен (${st.c4.length}). Ещё — «Заложить», подрыв — кнопка «Подрыв С4»`, 2.5); if (INV.c4 <= 0) { st.mode = null; modeUI(); } }; }
  for (const c of st.c4) c.m.userData.led.visible = Math.sin(S.time * 8) > 0;
}
// ---------- дрон-разведчик Mavic 3 ----------
const DZOOM = [1, 3, 7, 28];
function droneMesh() {
  const g = new THREE.Group(), grey = new THREE.MeshStandardMaterial({ color: 0x5f6366, roughness: .45, metalness: .3 }), dark = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: .5 }), glass = new THREE.MeshStandardMaterial({ color: 0x0b0f14, roughness: .05, metalness: .8 });
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  add(new RoundedBoxGeometry(.11, .07, .26, 3, .03), grey, 0, 0, 0); add(new RoundedBoxGeometry(.09, .04, .1, 3, .018), grey, 0, .045, .02);
  add(new THREE.SphereGeometry(.03, 14, 10), dark, 0, -.035, -.14); add(new THREE.CylinderGeometry(.016, .016, .01, 14).rotateX(Math.PI / 2), glass, 0, -.035, -.17);
  g.userData.props = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const arm = add(new RoundedBoxGeometry(.022, .018, .17, 2, .007), grey, sx * .1, .005, sz * .07); arm.rotation.y = sx * sz * -.55;
    add(new THREE.CylinderGeometry(.018, .018, .025, 12), dark, sx * .17, .02, sz * .14); const pr = new THREE.Group(); pr.position.set(sx * .17, .04, sz * .14); g.add(pr);
    for (let b = 0; b < 2; b++) { const bl = new THREE.Mesh(new RoundedBoxGeometry(.2, .004, .018, 1, .002), dark); bl.rotation.y = b * Math.PI; pr.add(bl); } g.userData.props.push(pr); }
  g.scale.setScalar(1.15); return g;
}
function launchDrone() {
  if (st.drone || S.phase !== 'ground' || st.inTun) { if (st.inTun) tip('Из подкопа дрон не запустить', 1.5); return; } if (!INV.drone) { tip('Дрона нет', 1.5); return; } if (st.build) toggleBuild(); st.mode = null;
  const m = droneMesh(); scene.add(m); st.drone = { pos: P.pos.clone().add(new V3(0, 1.2, 0)), vel: new V3(), bat: st.droneBat ?? 1, zi: 0, m, spot: 0, ret: false };
  st.droneLook = { yaw: look.yaw, pitch: look.pitch }; look.pitch = -.35; audio.play('sw', { g: .6 }); sayAny('drone', true); modeUI();
  tip('Дрон в воздухе: стик — полёт, «Вверх»/«Вниз», «Зум», «Отметить» — пометить охрану', 3.5);
}
function recallDrone() { if (st.drone) { st.drone.ret = true; tip('Дрон возвращается', 1.5); } }
function droneTick(dt, inp) {
  const D = st.drone, yaw = look.yaw, f = new V3(-Math.sin(yaw), 0, -Math.cos(yaw)), r = new V3(Math.cos(yaw), 0, -Math.sin(yaw)), g0 = hAt(D.pos.x, D.pos.z);
  D.bat = Math.max(0, D.bat - dt / 300); if (D.bat <= .12 && !D.ret) { D.ret = true; tip('Низкий заряд — дрон возвращается', 2); }
  let want;
  if (D.ret) { const home = P.pos.clone().add(new V3(0, 1.2, 0)), to = home.clone().sub(D.pos), d = to.length(); want = to.normalize().multiplyScalar(Math.min(15, d * 1.5)); if (d < 1.2) { scene.remove(D.m); st.droneBat = D.bat; st.drone = null; look.yaw = st.droneLook.yaw; look.pitch = st.droneLook.pitch; modeUI(); audio.play('sw', { g: .6 }); tip('Дрон в рюкзаке', 1.5); return; } }
  else { const vy = (st.upBtn || input.keys.has('Space') ? 5 : 0) - (st.downBtn || input.keys.has('KeyC') ? 4 : 0); want = f.clone().multiplyScalar(-inp.vy * 15).addScaledVector(r, inp.vx * 15); want.y = vy; }
  D.vel.lerp(want, Math.min(1, dt * 2.2)); D.pos.addScaledVector(D.vel, dt); D.pos.y = clamp(D.pos.y, g0 + .6, g0 + 500); if (D.pos.distanceTo(P.pos) > 1500) D.pos.addScaledVector(D.pos.clone().sub(P.pos).normalize(), -2);
  D.m.position.copy(D.pos); D.m.rotation.set(0, yaw, 0); D.m.rotateX(-D.vel.dot(f) * .015); D.m.rotateZ(-D.vel.dot(r) * .015); for (const pr of D.m.userData.props) pr.rotation.y += dt * 90;
  // камера на подвесе
  camera.position.copy(D.pos).add(new V3(0, -.08, 0)); camera.rotation.order = 'YXZ'; camera.rotation.set(clamp(look.pitch, -1.5, .25), yaw, 0); look.pitch = clamp(look.pitch, -1.5, .25);
  camera.fov = 72 / DZOOM[D.zi]; camera.updateProjectionMatrix(); D.m.visible = false; P.g.visible = true; vm.visible = false;
  // разведка: охрана в кадре помечается
  D.spot -= dt; const mark = inp.fire;
  if (D.spot <= 0 || mark) { D.spot = .25; const cf = camera.getWorldDirection(new V3());
    for (const g of guards) { if (!g.c.alive) continue; const hp = g.c.chest(), to = hp.clone().sub(camera.position), d = to.length(); to.divideScalar(d); const ang = Math.acos(clamp(to.dot(cf), -1, 1)), lim = (mark ? .09 : .32) / DZOOM[D.zi];
      if (ang > lim || d > 110 * Math.sqrt(DZOOM[D.zi]) || !canSee(camera.position, hp, 600)) continue; g.seen = (g.seen || 0) + (mark ? 2 : .25); if (g.seen >= .75 && !(g.marked > 0)) { g.marked = 45; audio.play('sw', { g: .5, rate: 1.8 }); st.hitT = .2; tip('Охранник отмечен', 1); } else if (g.marked > 0) g.marked = 45; } }
  if (mark) { ctl.fire = st.fireBtn = input.fire = false; }
  // охрана слышит низкий дрон и может сбить
  const agl = D.pos.y - g0;
  for (const g of guards) { if (!g.c.alive) continue; const d = g.c.pos.distanceTo(D.pos); if (d < 40 && agl < 25 && g.state === 'patrol') { g.state = 'suspect'; g.lastSeen = D.pos.clone(); g.meter = Math.max(g.meter, .5); }
    if (g.state === 'alert' && d < 70 && agl < 60 && Math.random() < dt * .6 && canSee(g.c.head(), D.pos, 80)) { tracer(g.c.muzzle(), D.pos.clone().add(new V3(R2(), R2(), R2()))); audio.play('far', { g: .7, pos: g.c.pos.clone(), ref: 12 }); if (Math.random() < .25) { boom(D.pos, .25); scene.remove(D.m); INV.drone = 0; st.drone = null; look.yaw = st.droneLook.yaw; look.pitch = st.droneLook.pitch; modeUI(); msg('Дрон сбит', 'Охрана заметила его'); return; } } }
}
function marksTick(dt) { for (const g of guards) if (g.marked > 0) { g.marked -= dt; if (!g.c.alive) g.marked = 0; } }
// ---------- переговоры ----------
let chatCd = 0;
// голоса отряда — записи Kenney Voiceover Pack (CC0), через фильтр рации; подпись — перевод
const VOX = {
  idle: [['hold', 'Ждём.'], ['ready', 'Готов.'], ['war_watch_my_back', 'Прикрой спину.']],
  dig: [['hurry_up', 'Быстрее!'], ['hold', 'Стоп, тихо.']],
  contact: [['war_look_out', 'Внимание!'], ['war_sniper', 'Снайпер на вышке!'], ['hold', 'Замри.']],
  fire: [['war_get_down', 'Ложись!'], ['war_cover_me', 'Прикрой меня!'], ['war_suppressing_fire', 'Огонь на подавление!'], ['war_look_out', 'Берегись!']],
  hurt: [['war_medic', 'Медика!'], ['war_call_for_backup', 'Нужна помощь!']],
  healed: [['ready', 'В строю.']],
  kill: [['war_target_destroyed', 'Цель уничтожена.'], ['war_target_engaged', 'Цель поражена.']],
  reload: [['war_reloading', 'Перезаряжаюсь!']],
  alarm: [['war_go_go_go', 'Вперёд, вперёд!'], ['war_look_out', 'Тревога!']],
  freed: [['objective_achieved', 'Задача выполнена!']],
  heli: [['war_go_go_go', 'На борт, быстро!'], ['hurry_up', 'Быстрее к вертушке!']],
  c4: [['war_fire_in_the_hole', 'Подрыв! Всем укрыться!']],
  drone: [['ready', 'Дрон готов.'], ['go', 'Пошёл.']],
  rpg: [['war_rpg', 'РПГ!']],
  win: [['mission_completed', 'Миссия выполнена!']]
};
function say(f, key, prio = false) { if (!f || !f.c?.alive || f.friend) return; if (!prio && (S.time < chatCd || Math.random() < .3)) return; chatCd = S.time + (prio ? 4 : 9);
  const arr = VOX[key]; if (!arr) return; const [file, text] = arr[(Math.random() * arr.length) | 0], el = document.createElement('div'); el.innerHTML = `<b>${f.name}:</b> ${text}`; $('#chat').append(el); while ($('#chat').childElementCount > 4) $('#chat').firstChild.remove(); setTimeout(() => el.classList.add('fade'), 5500); setTimeout(() => el.remove(), 6500);
  const near = f.c.pos.distanceTo(S.phase === 'heli' ? HELI.pos : P.pos) < 14 || S.phase === 'heli';
  audio.play('sw', { g: .25, rate: 1.9 }); audio.play('v_' + file, { g: 1.1, rate: f.pitch || 1, at: .08, pos: near ? null : f.c.pos.clone(), ref: 12 }); }
function sayAny(key, prio = false, who = null) { const alive = squad.filter(q => q.c.alive); if (!alive.length) return; say(who && who.c?.alive ? who : alive[(Math.random() * alive.length) | 0], key, prio); }
function closeScr() { for (const id of ['#bagScr', '#mapScr', '#pauseScr']) $(id).hidden = true; if (S.phase === 'pause') S.phase = S.prevPhase || 'ground'; last = performance.now(); }
function pause() { if (S.phase === 'menu' || S.phase === 'end') return; if (S.phase === 'pause') { closeScr(); return; } S.prevPhase = S.phase; S.phase = 'pause'; $('#pauseScr').hidden = false; }
$('#bagClose').addEventListener('click', closeScr); $('#mapClose').addEventListener('click', closeScr); $('#pResume').addEventListener('click', closeScr);
$('#pRestart').addEventListener('click', () => location.reload()); $('#pMenu').addEventListener('click', () => location.href = 'index.html'); $('#eAgain').addEventListener('click', () => location.reload()); $('#eMenu').addEventListener('click', () => location.href = 'index.html');
document.addEventListener('visibilitychange', () => { if (document.hidden && S.phase !== 'menu') { if (S.phase !== 'pause' && S.phase !== 'end') pause(); } });

// кнопки
function jumpBtn() { if (st.drone) return; if (S.phase === 'plane') { st.jumpReq = true; return; } if (S.phase === 'free') { st.chuteReq = true; return; } if (S.phase !== 'ground' || !P.alive) return; if (P.stance !== 'stand') { P.stance = 'stand'; return; } if (!P.air && !st.inTun) { P.vy = 4.6; P.air = true; P.play('F', 'Jump_Start', .1, true); audio.play(pick('gear1', 'gear2'), { g: .5 }); } }
function crouchBtn() { if (st.drone) return; if (S.phase !== 'ground' || st.inTun) return; P.stance = P.stance === 'crouch' ? 'stand' : 'crouch'; audio.play(pick('gear1', 'gear2'), { g: .35 }); }
function proneBtn() { if (S.phase !== 'ground' || st.inTun) return; P.stance = P.stance === 'prone' ? 'stand' : 'prone'; audio.play(pick('gear1', 'gear2'), { g: .45 }); }
function mapHit() { const R = Math.min(78, innerHeight * .2), el = document.createElement('div'); Object.assign(el.style, { position: 'absolute', right: '14px', top: '14px', width: R * 2 + 'px', height: R * 2 + 'px', pointerEvents: 'auto' }); el.addEventListener('pointerdown', e => { e.stopPropagation(); openMap(); }); $('#hud').append(el); }
function bindUI() {
  bindJoy($('#joy'), ctl); bindLook($('#look'), ctl);
  bindBtn($('#bFire'), { down: () => { st.fireBtn = true; if (S.phase === 'plane') st.jumpReq = true; }, up: () => st.fireBtn = false, look: true });
  bindBtn($('#bFireL'), { down: () => st.fireBtn = true, up: () => st.fireBtn = false });
  bindBtn($('#bAds'), { tap: () => { if (st.drone) { st.drone.zi = (st.drone.zi + 1) % DZOOM.length; modeUI(); audio.play('sw', { g: .4 }); return; } st.adsBtn = !st.adsBtn; $('#bAds').classList.toggle('hot', st.adsBtn); } });
  bindBtn($('#bJump'), { tap: () => jumpBtn(), down: () => st.upBtn = true, up: () => st.upBtn = false });
  bindBtn($('#bCrouch'), { tap: () => crouchBtn(), down: () => st.downBtn = true, up: () => st.downBtn = false });
  bindBtn($('#bC4'), { tap: () => st.mode === 'c4' ? (st.mode = null, modeUI()) : setMode('c4') }); bindBtn($('#bDrone'), { tap: () => st.drone ? recallDrone() : launchDrone() });
  bindBtn($('#bProne'), { tap: proneBtn }); bindBtn($('#bReload'), { tap: reload }); bindBtn($('#bGren'), { tap: throwGren }); bindBtn($('#bAct'), { tap: doAct });
  bindBtn($('#bView'), { tap: () => { st.fpp = !st.fpp; store.set('para-fpp', st.fpp ? '1' : '0'); $('#bView .t').textContent = st.fpp ? '1-е лицо' : '3-е лицо'; } }); $('#bView .t').textContent = st.fpp ? '1-е лицо' : '3-е лицо';
  bindBtn($('#bBuild'), { tap: toggleBuild }); bindBtn($('#bRot'), { tap: () => { st.buildYaw += Math.PI / 4; audio.play('sw', { g: .4 }); } }); bindBtn($('#bBX'), { tap: () => { if (st.drone) recallDrone(); else if (st.mode) { st.mode = null; modeUI(); } else if (st.build) toggleBuild(); } }); bindBtn($('#bBag'), { tap: openBag }); bindBtn($('#bPause'), { tap: pause });
  mapHit(); applyLayout(); addEventListener('resize', applyLayout);
}
// ---------- настройка кнопок: перетащить, размер, прозрачность ----------
const EDIT_IDS = ['bFire', 'bFireL', 'bAds', 'bJump', 'bCrouch', 'bProne', 'bReload', 'bGren', 'bC4', 'bDrone', 'bAct', 'bBuild', 'bView', 'bBag', 'bPause', 'joy', 'slots'];
const ED = { on: false, sel: null, drag: null, L: {} };
function loadLayout() { try { return JSON.parse(store.get('para-layout', '{}')) || {}; } catch { return {}; } }
function applyLayout() { const L = ED.on ? ED.L : loadLayout(); for (const id of EDIT_IDS) { const el = document.getElementById(id), o = L[id]; if (!el) continue;
  if (!o) { for (const k of ['left', 'top', 'right', 'bottom', 'transform', 'opacity']) el.style[k] = ''; continue; }
  Object.assign(el.style, { left: o.l * innerWidth + 'px', top: o.t * innerHeight + 'px', right: 'auto', bottom: 'auto', transform: `scale(${o.s ?? 1})`, transformOrigin: 'center', opacity: o.o ?? '' }); } }
function openLayout() { $('#pauseScr').hidden = true; ED.on = true; ED.L = loadLayout(); ED.hid = EDIT_IDS.map(id => [id, document.getElementById(id).hidden]); for (const id of EDIT_IDS) { const el = document.getElementById(id); el.hidden = false; el.classList.remove('bhide'); } $('#edit').hidden = false; ED.sel = null; edLabel(); }
function closeLayout(save) { if (save) store.set('para-layout', JSON.stringify(ED.L)); ED.on = false; for (const [id, h] of ED.hid) document.getElementById(id).hidden = h; for (const id of EDIT_IDS) document.getElementById(id).classList.remove('esel'); $('#edit').hidden = true; applyLayout(); buildBar(); $('#pauseScr').hidden = false; }
function edLabel() { const n = { bFire: 'Огонь', bFireL: 'Огонь слева', bAds: 'Прицел', bJump: 'Прыжок', bCrouch: 'Присесть', bProne: 'Лечь', bReload: 'Перезарядка', bGren: 'Граната', bAct: 'Действие', bC4: 'С4', bDrone: 'Дрон', bBuild: 'Стройка', bView: 'Вид', bBag: 'Рюкзак', bPause: 'Пауза', joy: 'Джойстик', slots: 'Слоты оружия' };
  const o = ED.sel && ED.L[ED.sel]; $('#edName').textContent = ED.sel ? `${n[ED.sel]} · размер ${Math.round((o?.s ?? 1) * 100)}% · видимость ${Math.round((o?.o ?? 1) * 100)}%` : 'Нажмите на кнопку и перетащите её'; for (const id of EDIT_IDS) document.getElementById(id).classList.toggle('esel', id === ED.sel); }
function edEntry(id) { if (!ED.L[id]) { const el = document.getElementById(id), r = el.getBoundingClientRect(); ED.L[id] = { l: r.left / innerWidth, t: r.top / innerHeight, s: 1, o: 1 }; } return ED.L[id]; }
{ const ov = document.getElementById('edit');
  ov.addEventListener('pointerdown', e => { if (e.target.closest('.edbar')) return; let hit = null; for (const id of [...EDIT_IDS].reverse()) { const r = document.getElementById(id).getBoundingClientRect(); if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) { hit = id; break; } }
    ED.sel = hit; if (hit) { const o = edEntry(hit); ED.drag = { x: e.clientX, y: e.clientY, l: o.l, t: o.t }; try { ov.setPointerCapture(e.pointerId); } catch {} } edLabel(); });
  ov.addEventListener('pointermove', e => { if (!ED.drag || !ED.sel) return; const o = ED.L[ED.sel]; o.l = clamp(ED.drag.l + (e.clientX - ED.drag.x) / innerWidth, 0, .97); o.t = clamp(ED.drag.y !== undefined ? ED.drag.t + (e.clientY - ED.drag.y) / innerHeight : o.t, 0, .95); applyLayout(); });
  const up = () => ED.drag = null; ov.addEventListener('pointerup', up); ov.addEventListener('pointercancel', up);
  const adj = (k, d, lo, hi) => { if (!ED.sel) return; const o = edEntry(ED.sel); o[k] = clamp(Math.round(((o[k] ?? 1) + d) * 100) / 100, lo, hi); applyLayout(); edLabel(); };
  $('#edSm').addEventListener('click', () => adj('s', -.1, .5, 2)); $('#edSp').addEventListener('click', () => adj('s', .1, .5, 2)); $('#edOm').addEventListener('click', () => adj('o', -.15, .2, 1)); $('#edOp').addEventListener('click', () => adj('o', .15, .2, 1));
  $('#edReset').addEventListener('click', () => { ED.L = {}; applyLayout(); edLabel(); }); $('#edDone').addEventListener('click', () => closeLayout(true)); $('#edCancel').addEventListener('click', () => closeLayout(false));
  $('#pLayout').addEventListener('click', openLayout); }
