// ядро режима «Десант»: рендер, свет, небо, ввод, звук, ассеты
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Sky } from 'three/addons/objects/Sky.js';

export const V3 = THREE.Vector3;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const R2 = () => Math.random() * 2 - 1;
export const $ = s => document.querySelector(s);
export const store = { get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

// ---------- рендер ----------
export const canvas = $('#cv');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .62;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(62, 16 / 9, .05, 9000);
scene.add(camera);
scene.fog = new THREE.FogExp2(0xb3b6ad, .00055);
export const Q = { level: +store.get('para-q', '1') };   // 0 низкая, 1 высокая
export function applyQ() {
  const pr = Math.min(window.devicePixelRatio || 1, Q.level ? 2 : 1.25); renderer.setPixelRatio(pr);
  renderer.shadowMap.enabled = true; sun.shadow.mapSize.set(Q.level ? 2048 : 1024, Q.level ? 2048 : 1024); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  resize();
}
export function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); const ov = $('#ov'), d = Math.min(2, devicePixelRatio || 1); ov.width = w * d; ov.height = h * d; ov2.setTransform(d, 0, 0, d, 0, 0); }
export const ov2 = $('#ov').getContext('2d');
addEventListener('resize', resize);

// небо и солнце: вечер, низкое тёплое солнце
export const sky = new Sky(); sky.scale.setScalar(20000); scene.add(sky);
const su = sky.material.uniforms; su.turbidity.value = 6; su.rayleigh.value = 1.6; su.mieCoefficient.value = .006; su.mieDirectionalG.value = .86;
export const sunDir = new V3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 17), THREE.MathUtils.degToRad(-128)); su.sunPosition.value.copy(sunDir);
export const sun = new THREE.DirectionalLight(0xffe0b8, 3.1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 600 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .04; scene.add(sun, sun.target);
export const hemi = new THREE.HemisphereLight(0xbfd2e8, 0x5a5040, 1.15); scene.add(hemi);
export function sunFollow(p) { sun.position.copy(p).addScaledVector(sunDir, 300); sun.target.position.copy(p); }
{ const pm = new THREE.PMREMGenerator(renderer), sc = new THREE.Scene(), s2 = new Sky(); s2.scale.setScalar(1000); Object.assign(s2.material.uniforms, {}); for (const k in su) if (s2.material.uniforms[k]) s2.material.uniforms[k].value = su[k].value; sc.add(s2); scene.environment = pm.fromScene(sc).texture; scene.environmentIntensity = .55; }

// ---------- текстуры и материалы ----------
const tl = new THREE.TextureLoader(), texCache = {};
export function tex(name, rep = 1, srgb = true) {
  const k = name + rep + srgb; if (texCache[k]) return texCache[k];
  const t = tl.load('para/tex/' + name + '.jpg'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return texCache[k] = t;
}
export function pbr(name, rep = 1, o = {}) {   // материал Poly Haven: цвет + нормаль
  const m = new THREE.MeshStandardMaterial({ map: tex(name + '_diff', rep), normalMap: tex(name + '_nor', rep, false), roughness: o.rough ?? .92, metalness: o.metal ?? 0, color: o.color ?? 0xffffff });
  m.normalScale.set(o.ns ?? 1, o.ns ?? 1); return m;
}
// триплан: для стен-боксов разного размера — повтор текстуры в метрах, без растяжки
export function triMat(name, scale = .25, o = {}) {
  const m = pbr(name, 1, o); m.userData.tri = scale;
  m.onBeforeCompile = sh => {
    sh.uniforms.uTri = { value: scale };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTri; varying vec3 vWP; varying vec3 vWN;\nvec2 triUV(){ vec3 n = abs(vWN); return (n.y > .7 ? vWP.xz : n.x > n.z ? vWP.zy : vWP.xy) * uTri; }')
      .replace('#include <map_fragment>', 'vec4 sampledDiffuseColor = texture2D( map, triUV() ); diffuseColor *= sampledDiffuseColor;')
      .replace('#include <normal_fragment_maps>', 'vec3 mapN = texture2D( normalMap, triUV() ).xyz * 2.0 - 1.0; mapN.xy *= normalScale; normal = normalize( tbn * mapN );');
  };
  m.customProgramCacheKey = () => 'tri' + name;
  return m;
}

// ---------- ассеты ----------
const gl = new GLTFLoader();
export const A = {};
export async function loadAssets(progress) {
  const list = [['soldier', 'para/soldier.glb'], ['anims', 'para/anims.glb'], ['shovel', 'para/shovel.glb']];
  let n = 0; await Promise.all(list.map(([k, u]) => gl.loadAsync(u).then(g => { A[k] = g; progress(++n / (list.length + 1)); })));
  await audio.load(); progress(1);
}
export function loadLate(key, url) { return gl.loadAsync(url).then(g => { A[key] = g; return g; }); }

// ---------- звук: только записи ----------
export const audio = {
  ctx: null, buf: {}, master: null, verb: null, muted: store.get('para-mute', '0') === '1',
  start() { if (this.ctx) { this.ctx.resume?.(); return; } try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    const c = this.ctx, comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.connect(c.destination);
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 1; this.master.connect(comp);
    const cv = c.createConvolver(), L = c.sampleRate * 2.2, ir = c.createBuffer(2, L, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < L; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / L, 3.2); }
    cv.buffer = ir; this.verb = c.createGain(); const vo = c.createGain(); vo.gain.value = .35; this.verb.connect(cv); cv.connect(vo); vo.connect(this.master);
    this.decodeAll(); },
  raw: {}, files: {
    ak1: 'sfx/ak_near1.mp3', ak2: 'sfx/ak_near2.mp3', far: 'sfx/ak_far.mp3', mg: 'sfx/mg_near.mp3', boom1: 'sfx/boom1.mp3', boom2: 'sfx/boom2.mp3', boomB: 'sfx/boom_big.mp3', rumble: 'sfx/rumble.mp3',
    rpg: 'sfx/rpg_fire.mp3', rocket: 'sfx/rocket_fly.mp3', metal1: 'sfx/metal1.mp3', metal2: 'sfx/metal2.mp3', metaldrop: 'sfx/metaldrop.mp3', wooddrop: 'sfx/wooddrop.mp3', lever1: 'sfx/lever1.mp3', lever2: 'sfx/lever2.mp3', sw: 'sfx/switch.mp3',
    glass1: 'sfx/glass1.mp3', bounce: 'sfx/gren_bounce.mp3', whoosh: 'sfx/whoosh.mp3', wind: 'sfx/amb_wind.mp3', night: 'sfx/amb_night.mp3', fly1: 'sfx/flyby1.mp3', fly2: 'sfx/flyby2.mp3', fly3: 'sfx/flyby3.mp3', shell1: 'sfx/shell1.mp3', gear1s: 'sfx/gear1.mp3',
    chute: 'para/sfx/chute.mp3', walk1: 'para/sfx/walk1.mp3', walk2: 'para/sfx/walk2.mp3', walk3: 'para/sfx/walk3.mp3', run1: 'para/sfx/run1.mp3', run2: 'para/sfx/run2.mp3', land1: 'para/sfx/land1.mp3', land2: 'para/sfx/land2.mp3', gear1: 'para/sfx/gear1.mp3', gear2: 'para/sfx/gear2.mp3',
    hatch: 'para/sfx/hatch.mp3', unlock: 'para/sfx/unlock.mp3', gate: 'para/sfx/gate.mp3', hurt1: 'para/sfx/hurt1.mp3', hurt2: 'para/sfx/hurt2.mp3', death1: 'para/sfx/death1.mp3', death2: 'para/sfx/death2.mp3', field: 'para/sfx/amb_field.mp3',
    caseG: 'para/sfx/case_grass.mp3', caseC: 'para/sfx/case_conc.mp3', heli: 'para/sfx/heli.mp3', heliFar: 'para/sfx/heli_far.mp3', cabin: 'para/sfx/cabin.mp3', pb1: 'para/sfx/pb1.mp3', pb2: 'para/sfx/pb2.mp3', mavic: 'sfx/fpv_motor.mp3', m230: 'para/sfx/m230.mp3', apache: 'para/sfx/apache_rotor.mp3', 'v_go': 'para/vox/go.mp3', 'v_hold': 'para/vox/hold.mp3', 'v_hurry_up': 'para/vox/hurry_up.mp3', 'v_mission_completed': 'para/vox/mission_completed.mp3', 'v_objective_achieved': 'para/vox/objective_achieved.mp3', 'v_ready': 'para/vox/ready.mp3', 'v_war_call_for_backup': 'para/vox/war_call_for_backup.mp3', 'v_war_cover_me': 'para/vox/war_cover_me.mp3', 'v_war_fire_in_the_hole': 'para/vox/war_fire_in_the_hole.mp3', 'v_war_get_down': 'para/vox/war_get_down.mp3', 'v_war_go_go_go': 'para/vox/war_go_go_go.mp3', 'v_war_look_out': 'para/vox/war_look_out.mp3', 'v_war_medic': 'para/vox/war_medic.mp3', 'v_war_reloading': 'para/vox/war_reloading.mp3', 'v_war_rpg': 'para/vox/war_rpg.mp3', 'v_war_sniper': 'para/vox/war_sniper.mp3', 'v_war_suppressing_fire': 'para/vox/war_suppressing_fire.mp3', 'v_war_target_destroyed': 'para/vox/war_target_destroyed.mp3', 'v_war_target_engaged': 'para/vox/war_target_engaged.mp3', 'v_war_watch_my_back': 'para/vox/war_watch_my_back.mp3' },
  async load() { await Promise.all(Object.entries(this.files).map(([k, u]) => fetch(u).then(r => r.ok ? r.arrayBuffer() : null).then(b => { if (b) this.raw[k] = b; }).catch(() => {}))); },
  decodeAll() { for (const [k, b] of Object.entries(this.raw)) { if (this.buf[k]) continue; this.ctx.decodeAudioData(b.slice(0)).then(d => this.buf[k] = d).catch(() => {}); } },
  setMute(m) { this.muted = m; store.set('para-mute', m ? '1' : '0'); if (this.master) this.master.gain.value = m ? 0 : 1; },
  pan(pos, ref = 10) { const c = this.ctx, p = c.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1.1; p.maxDistance = 4000;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z); p.connect(this.master); return p; },
  // воспроизвести запись: g — громкость, rate — скорость, at — задержка, pos — точка в мире (с задержкой звука по расстоянию), lp — фильтр
  play(name, { g = 1, rate = 1, at = 0, pos = null, ref = 10, lp = 0, verb = 0, loop = false } = {}) {
    const c = this.ctx, b = this.buf[name]; if (!c || !b) return null;
    const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; s.loop = loop; const gn = c.createGain(); gn.gain.value = g; let node = s;
    if (lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; s.connect(f); node = f; }
    let delay = 0; if (pos) { const d = pos.distanceTo(camera.position); delay = Math.min(3, d / 343); node.connect(gn); gn.connect(this.pan(pos, ref)); if (d > 120) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = clamp(14000 * 120 / d, 400, 14000); gn.disconnect(); gn.connect(f); f.connect(this.pan(pos, ref)); } }
    else { node.connect(gn); gn.connect(this.master); }
    if (verb) { const v = c.createGain(); v.gain.value = verb; gn.connect(v); v.connect(this.verb); }
    s.start(c.currentTime + at + delay); return { s, gn };
  },
  loopVoice(name, ref = 12) {   // зацикленный голос (вертолёт, ветер, мотор)
    const c = this.ctx; if (!c) return null; const g = c.createGain(); g.gain.value = 0; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 16000; f.connect(g);
    const p = ref ? this.pan(new V3(), ref) : null; g.connect(p || this.master); const v = { g, f, p, src: null, name,
      tick: (pos, gain, rate = 1, cut = 16000) => { if (!v.src && this.buf[v.name]) { const s = c.createBufferSource(); s.buffer = this.buf[v.name]; s.loop = true; s.connect(f); s.start(0, Math.random() * s.buffer.duration); v.src = s; }
        const t = c.currentTime; g.gain.setTargetAtTime(gain, t, .1); f.frequency.setTargetAtTime(cut, t, .1); if (v.src) v.src.playbackRate.setTargetAtTime(rate, t, .1);
        if (p && pos) { if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z); } } };
    return v;
  },
  listener() { const c = this.ctx; if (!c) return; const L = c.listener, p = camera.position, f = camera.getWorldDirection(new V3()), u = new V3(0, 1, 0).applyQuaternion(camera.quaternion);
    if (L.positionX) { L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z; L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; L.upX.value = u.x; L.upY.value = u.y; L.upZ.value = u.z; } else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); } }
};
export const pick = (...a) => a[(Math.random() * a.length) | 0];

// ---------- ввод: клавиатура, мышь, сенсор ----------
export const input = { mx: 0, my: 0, lookX: 0, lookY: 0, keys: new Set(), fire: false, ads: false, sprint: false, held: {}, pressed: new Set() };
addEventListener('keydown', e => { const k = e.code; if (!input.keys.has(k)) input.pressed.add(k); input.keys.add(k); if (k === 'Tab' || k === 'Space' || k.startsWith('Arrow')) e.preventDefault(); });
addEventListener('keyup', e => input.keys.delete(e.code));
addEventListener('blur', () => { input.keys.clear(); input.fire = false; });
canvas.addEventListener('mousedown', e => { if (!matchMedia('(pointer:fine)').matches) return; if (document.pointerLockElement !== canvas) { canvas.requestPointerLock?.(); return; } if (e.button === 0) input.fire = true; if (e.button === 2) input.ads = !input.ads; });
addEventListener('mouseup', e => { if (e.button === 0) input.fire = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => { if (document.pointerLockElement === canvas) { input.lookX += e.movementX; input.lookY += e.movementY; } });
export function bindJoy(el, out) {   // джойстик ходьбы: вывести вверх за кольцо — бег
  const stick = el.querySelector('.stick'); let pid = null;
  const from = e => { const r = el.getBoundingClientRect(), R = r.width / 2 - 14; let dx = (e.clientX - r.left - r.width / 2) / R, dy = (e.clientY - r.top - r.height / 2) / R; const l = Math.hypot(dx, dy);
    out.sprint = dy < -1.25 && Math.abs(dx) < .6; el.classList.toggle('run', out.sprint); if (l > 1) { dx /= l; dy /= l; } stick.style.transform = `translate(${dx * R}px,${dy * R}px)`; out.mx = dx; out.my = dy; };
  el.addEventListener('pointerdown', e => { pid = e.pointerId; el.setPointerCapture(pid); from(e); });
  el.addEventListener('pointermove', e => { if (e.pointerId === pid) from(e); });
  const end = () => { pid = null; out.mx = 0; out.my = 0; stick.style.transform = ''; if (!out.sprintLock) { out.sprint = false; el.classList.remove('run'); } };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
export function bindLook(el, out) { const ps = new Map();
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); ps.set(e.pointerId, [e.clientX, e.clientY]); });
  el.addEventListener('pointermove', e => { const p = ps.get(e.pointerId); if (!p) return; out.lookX += (e.clientX - p[0]) * 1.6; out.lookY += (e.clientY - p[1]) * 1.6; p[0] = e.clientX; p[1] = e.clientY; });
  const end = e => ps.delete(e.pointerId); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); }
// кнопка: удержание (hold) или нажатие (tap); палец можно вести с кнопки на обзор — как в мобильных шутерах
export function bindBtn(el, { down, up, tap, look } = {}) { let pid = null, lx = 0, ly = 0;
  el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); pid = e.pointerId; try { el.setPointerCapture(pid); } catch {} lx = e.clientX; ly = e.clientY; el.classList.add('on'); down && down(); tap && tap(); audio.start(); });
  el.addEventListener('pointermove', e => { if (e.pointerId !== pid || !look) return; input.lookX += (e.clientX - lx) * 1.6; input.lookY += (e.clientY - ly) * 1.6; lx = e.clientX; ly = e.clientY; });
  const end = e => { if (e.pointerId !== pid) return; pid = null; el.classList.remove('on'); up && up(); }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); }

// ---------- эффекты: дым, огонь, искры (спрайты) ----------
const mkTex = (fn, s = 64) => { const c = document.createElement('canvas'); c.width = c.height = s; fn(c.getContext('2d'), s); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const puff = mkTex((x, s) => { for (let i = 0; i < 18; i++) { const px = s / 2 + R2() * s * .18, py = s / 2 + R2() * s * .18, r = s * (.18 + Math.random() * .16), g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, s, s); } });
const glow = mkTex((x, s) => { const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(.25, 'rgba(255,200,120,.8)'); g.addColorStop(1, 'rgba(255,120,40,0)'); x.fillStyle = g; x.fillRect(0, 0, s, s); });
export const FX = [];
export function fx(kind, pos, size, life, vel = null, color = null) {
  const add = kind === 'fire' || kind === 'flash' || kind === 'spark';
  const m = new THREE.SpriteMaterial({ map: add ? glow : puff, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, color: color ?? (kind === 'smoke' ? 0x2a2725 : kind === 'dust' ? 0x9c8c74 : kind === 'debris' ? 0x2c2622 : 0xffffff), fog: true });
  const s = new THREE.Sprite(m); s.position.copy(pos); s.scale.setScalar(size); s.material.rotation = Math.random() * 6; scene.add(s);
  FX.push({ s, kind, life, t: 0, size, vel: vel || new V3(), grow: kind === 'smoke' || kind === 'dust' ? 2.4 : kind === 'fire' ? .6 : kind === 'flash' ? 1.4 : 0 });
  if (FX.length > 900) { const o = FX.shift(); scene.remove(o.s); o.s.material.dispose(); }
}
export function updFx(dt) {
  for (let i = FX.length - 1; i >= 0; i--) { const f = FX[i]; f.t += dt; const k = f.t / f.life;
    if (k >= 1) { scene.remove(f.s); f.s.material.dispose(); FX.splice(i, 1); continue; }
    if (f.kind === 'debris' || f.kind === 'spark') f.vel.y -= 9.8 * dt; else f.vel.multiplyScalar(1 - dt * 1.4);
    if (f.kind === 'smoke' || f.kind === 'dust') f.vel.y += dt * (f.kind === 'smoke' ? 1.6 : .2);
    f.s.position.addScaledVector(f.vel, dt); if (f.s.position.y < 0 && f.kind === 'debris') { f.s.position.y = 0; f.vel.set(0, 0, 0); }
    f.s.scale.setScalar(f.size * (1 + f.grow * k)); f.s.material.opacity = f.kind === 'flash' ? 1 - k : f.kind === 'fire' ? (1 - k) * .9 : Math.min(1, k * 6) * (1 - k) * (f.kind === 'smoke' ? .85 : .6);
  }
}
export function boom(pos, k = 1) {   // взрыв: вспышка, огонь, чёрный дым, пыль, звук записью
  fx('flash', pos.clone().setY(pos.y + .5), 9 * k, .25);
  for (let i = 0; i < 10 + 8 * k; i++) fx('fire', pos.clone().add(new V3(R2() * 1.5 * k, Math.random() * 1.6 * k, R2() * 1.5 * k)), (2.2 + Math.random() * 2) * k, .4 + Math.random() * .5, new V3(R2() * 7, 2 + Math.random() * 7, R2() * 7).multiplyScalar(k));
  for (let i = 0; i < 12 + 8 * k; i++) fx('smoke', pos.clone().add(new V3(R2() * k, Math.random() * k, R2() * k)), (2.5 + Math.random() * 2) * k, 5 + Math.random() * 5, new V3(R2() * 5, 1 + Math.random() * 4, R2() * 5).multiplyScalar(k));
  for (let i = 0; i < 10; i++) fx('dust', pos.clone().setY(.4), 3 * k, 2.6, new V3(Math.cos(i * .63) * 10 * k, .5, Math.sin(i * .63) * 10 * k));
  for (let i = 0; i < 14; i++) fx('debris', pos.clone().add(new V3(0, .5, 0)), .25 + Math.random() * .3, 1.8 + Math.random(), new V3(R2() * 14, 5 + Math.random() * 14, R2() * 14).multiplyScalar(k));
  for (let i = 0; i < 16; i++) fx('spark', pos.clone(), .35, .7 + Math.random() * .6, new V3(R2() * 40, Math.random() * 30, R2() * 40));
  audio.play(k > 1.3 ? 'boomB' : pick('boom1', 'boom2'), { g: 1.5 * Math.min(k, 1.5), rate: .85 + Math.random() * .1, pos, ref: 40, verb: .5 });
  audio.play('rumble', { g: .8 * k, rate: .7, at: .1, pos, ref: 50 });
  for (let i = 0; i < 4; i++) audio.play(pick('wooddrop', 'metaldrop', 'metal1'), { g: .25, rate: .7 + Math.random() * .4, at: .6 + Math.random() * 1.6, pos, ref: 12 });
}
