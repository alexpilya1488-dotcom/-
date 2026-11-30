// Игра работает без интернета после первого запуска.
const CACHE = 'pvo-v14';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png',
  './lib/three.module.js', './lib/three.core.js',
  './game.js', './world.js', './plane.js', './sfx/ak_near1.mp3', './sfx/ak_near2.mp3', './sfx/ak_far.mp3', './sfx/mg_near.mp3', './sfx/mg_near2.mp3', './sfx/boom1.mp3', './sfx/boom2.mp3', './sfx/boom_big.mp3', './sfx/rumble.mp3', './models.js', './lib/addons/postprocessing/EffectComposer.js', './lib/addons/postprocessing/RenderPass.js', './lib/addons/postprocessing/UnrealBloomPass.js', './lib/addons/postprocessing/OutputPass.js', './lib/addons/postprocessing/ShaderPass.js', './lib/addons/postprocessing/Pass.js', './lib/addons/postprocessing/MaskPass.js', './lib/addons/shaders/CopyShader.js', './lib/addons/shaders/LuminosityHighPassShader.js', './lib/addons/shaders/OutputShader.js', './lib/addons/objects/Sky.js', './lib/addons/utils/BufferGeometryUtils.js'];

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
