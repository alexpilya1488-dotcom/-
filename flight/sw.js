// Игра работает без интернета после первого запуска.
const CACHE = 'pvo-v21';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png',
  './lib/three.module.js', './lib/three.core.js',
  './game.js', './world.js', './plane.js', './sfx/ak_near1.mp3', './sfx/ak_near2.mp3', './sfx/ak_far.mp3', './sfx/mg_near.mp3', './sfx/mg_near2.mp3', './sfx/boom1.mp3', './sfx/boom2.mp3', './sfx/boom_big.mp3', './sfx/rumble.mp3', './sfx/ags_fire.mp3', './sfx/amb_city.mp3', './sfx/amb_forest.mp3', './sfx/amb_night.mp3', './sfx/amb_wind.mp3', './sfx/birds1.mp3', './sfx/birds2.mp3', './sfx/eng_high.mp3', './sfx/eng_slow.mp3', './sfx/flyby1.mp3', './sfx/flyby2.mp3', './sfx/flyby3.mp3', './sfx/flyby4.mp3', './sfx/flyby5.mp3', './sfx/flyby6.mp3', './sfx/garage.mp3', './sfx/gear1.mp3', './sfx/gear2.mp3', './sfx/glass1.mp3', './sfx/glass2.mp3', './sfx/gren_bounce.mp3', './sfx/lever1.mp3', './sfx/lever2.mp3', './sfx/metal1.mp3', './sfx/metal2.mp3', './sfx/metaldrop.mp3', './sfx/rocket_fly.mp3', './sfx/rpg_fire.mp3', './sfx/servo.mp3', './sfx/shell1.mp3', './sfx/shell2.mp3', './sfx/step1.mp3', './sfx/step2.mp3', './sfx/step3.mp3', './sfx/switch.mp3', './sfx/whoosh.mp3', './sfx/wooddrop.mp3', './sfx/fpv_motor.mp3', './sfx/fpv_wash.mp3', './para.html', './para/main.js', './para/core.js', './para/world.js', './para/actors.js', './para/vehicles.js', './para/soldier.glb', './para/anims.glb', './para/ak.glb', './para/pistol.glb', './para/shovel.glb', './para/Textures/colormap.png', './lib/addons/loaders/GLTFLoader.js', './lib/addons/utils/SkeletonUtils.js', './para/tex/aerial_grass_rock_diff.jpg', './para/tex/aerial_grass_rock_nor.jpg', './para/tex/asphalt_02_diff.jpg', './para/tex/asphalt_02_nor.jpg', './para/tex/coast_sand_01_diff.jpg', './para/tex/coast_sand_01_nor.jpg', './para/tex/concrete_floor_worn_001_diff.jpg', './para/tex/concrete_floor_worn_001_nor.jpg', './para/tex/concrete_wall_006_diff.jpg', './para/tex/concrete_wall_006_nor.jpg', './para/tex/dirty_tiles_diff.jpg', './para/tex/dirty_tiles_nor.jpg', './para/tex/gravel_floor_03_diff.jpg', './para/tex/gravel_floor_03_nor.jpg', './para/tex/painted_metal_shutter_diff.jpg', './para/tex/painted_metal_shutter_nor.jpg', './para/tex/rusty_corrugated_iron_diff.jpg', './para/tex/rusty_corrugated_iron_nor.jpg', './para/tex/terlenka_diff.jpg', './para/tex/terlenka_nor.jpg', './para/tex/wood_planks_diff.jpg', './para/tex/wood_planks_nor.jpg', './para/sfx/amb_field.mp3', './para/sfx/cabin.mp3', './para/sfx/case_conc.mp3', './para/sfx/case_grass.mp3', './para/sfx/chute.mp3', './para/sfx/death1.mp3', './para/sfx/death2.mp3', './para/sfx/gate.mp3', './para/sfx/gear1.mp3', './para/sfx/gear2.mp3', './para/sfx/hatch.mp3', './para/sfx/heli.mp3', './para/sfx/heli_far.mp3', './para/sfx/hurt1.mp3', './para/sfx/hurt2.mp3', './para/sfx/land1.mp3', './para/sfx/land2.mp3', './para/sfx/run1.mp3', './para/sfx/run2.mp3', './para/sfx/unlock.mp3', './para/sfx/walk1.mp3', './para/sfx/walk2.mp3', './para/sfx/walk3.mp3', './models.js', './lib/addons/postprocessing/EffectComposer.js', './lib/addons/postprocessing/RenderPass.js', './lib/addons/postprocessing/UnrealBloomPass.js', './lib/addons/postprocessing/OutputPass.js', './lib/addons/postprocessing/ShaderPass.js', './lib/addons/postprocessing/Pass.js', './lib/addons/postprocessing/MaskPass.js', './lib/addons/shaders/CopyShader.js', './lib/addons/shaders/LuminosityHighPassShader.js', './lib/addons/shaders/OutputShader.js', './lib/addons/objects/Sky.js', './lib/addons/utils/BufferGeometryUtils.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const font = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== self.location.origin && !font) return;
  // свои файлы: сначала сеть (обновления), без сети — кэш; шрифты: сначала кэш
  e.respondWith(font
    ? caches.match(req).then(hit => hit || fetch(req).then(res => { const c = res.clone(); caches.open(CACHE).then(x => x.put(req, c)); return res; }))
    : fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then(x => x.put(req, c)); } return res; })
        .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
});
