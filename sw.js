/* 离线缓存：首次载入后整站存到本机，断网也能打开。
   发布新版时，把 VERSION 与 index.html 里的 ?v= 一起加一；tests/engine.test.js 会核对两处一致。 */
'use strict';
const VERSION = 25, PREFIX = 'dream-mailbox-', CACHE = PREFIX + VERSION;
const FILES = ['./'].concat(['css/style.css', 'js/data.js', 'js/art.js', 'js/engine.js', 'js/ai.js', 'js/bonds.js', 'js/daily.js', 'js/weekly.js', 'js/write.js', 'js/poster.js', 'js/sound.js', 'js/ui.js'].map((f) => f + '?v=' + VERSION));

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
// 同一域名下可能还有别的项目，只清理本游戏的旧缓存
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const saved = (key) => caches.open(CACHE).then((c) => c.match(key));
// 页面先问网络，断网、报错或 3 秒没回应就用本机那份。缓存里的页面与脚本总是同一版。
async function page(req) {
  const net = fetch(req), late = new Promise((r) => setTimeout(r, 3000));
  try { const r = await Promise.race([net, late]); if (r && r.ok) return r; } catch (e) { /* 断网 */ }
  return (await saved('./')) || net;
}
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), home = new URL('./', self.location).pathname;
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  if (e.request.mode === 'navigate') { if (u.pathname === home || u.pathname === home + 'index.html') e.respondWith(page(e.request)); return; }
  if (u.pathname.startsWith(home)) e.respondWith(saved(e.request).then((r) => r || fetch(e.request)));
});
