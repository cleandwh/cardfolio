'use strict';
/* 금리 비교 — 서비스 워커
   - 앱 파일(SHELL): 저장본(CACHE)을 바로 보여준다. 화면을 열 때마다 앱 파일 전체를 임시 저장소(NEXT)에 새로 받아 두고,
     전부 성공했으면 '다음 실행 때' 한꺼번에 교체한다 → 지금 열린 화면에 옛 index.html + 새 core.js가 섞이지 않음
   - 금리 데이터(data.json·history.json): 네트워크 우선. 저장본이 있을 때만 4초 제한을 두고, 실패·오류면 저장본(X-From-Cache: 1)
     저장본도 없으면 503 + X-Offline
   - 주소창으로 직접 연 파일(data.json 등)이나 앱 파일이 아닌 요청에는 관여하지 않음 */
const CACHE = 'rates-v3', NEXT = 'rates-next', READY = '__complete__';
const SHELL = ['./', 'index.html', 'widget.html', 'core.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
const DATA = ['data.json', 'history.json'];
const base = new URL('./', self.location).pathname;
const nameOf = url => { const p = new URL(url).pathname; return p.startsWith(base) ? p.slice(base.length) : null; };

let refreshing = null;
async function stageShell() { // 새 앱 파일을 NEXT에 받아 두기 (전부 성공해야 완료 표시)
  try {
    const res = await Promise.all(SHELL.map(n => fetch(new Request(n, { cache: 'no-cache' }))));
    if (res.some(r => !r.ok)) return;
    await caches.delete(NEXT);
    const c = await caches.open(NEXT);
    await Promise.all(SHELL.map((n, i) => c.put(n, res[i])));
    await c.put(READY, new Response('1'));
  } catch (e) { /* 오프라인 등: 그대로 둠 */ }
}
async function promoteStaged() { // 받아 둔 새 앱 파일이 완전하면 CACHE로 옮김 (화면을 새로 열기 직전에만)
  const n = await caches.open(NEXT);
  if (!(await n.match(READY))) return;
  const c = await caches.open(CACHE);
  await Promise.all(SHELL.map(async f => { const r = await n.match(f); if (r) await c.put(f, r); }));
  await caches.delete(NEXT);
}
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
    await Promise.all(DATA.map(n => fetch(n, { cache: 'no-cache' }).then(r => r.ok && c.put(n, r)).catch(() => {}))); // 첫 오프라인 대비
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('rates-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const name = nameOf(req.url); if (name == null) return;
  const file = name.split('?')[0];
  if (DATA.includes(file) && req.mode !== 'navigate') { e.respondWith(dataFirst(file, req)); return; }
  let key = null;
  if (req.mode === 'navigate') key = file === '' || file === 'index.html' ? 'index.html' : file === 'widget.html' ? 'widget.html' : null;
  else if (SHELL.includes(file)) key = file;
  if (!key) return;
  e.respondWith((async () => {
    if (req.mode === 'navigate') await promoteStaged();
    const hit = await caches.match(key, { cacheName: CACHE });
    if (req.mode === 'navigate') e.waitUntil(refreshing || (refreshing = stageShell().finally(() => { refreshing = null; })));
    if (hit) return hit;
    try { return await fetch(req); } catch (err) { return new Response('오프라인이에요. 인터넷에 연결한 뒤 한 번 열어 주세요.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }
  })());
});
async function fromCache(c, file) {
  const r = await c.match(file); if (!r) return null;
  const h = new Headers(r.headers); h.set('X-From-Cache', '1');
  return new Response(await r.blob(), { status: 200, headers: h });
}
async function dataFirst(file, req) {
  const c = await caches.open(CACHE), cached = await c.match(file);
  try {
    const net = fetch(req, { cache: 'no-cache' });
    const res = cached ? await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 4000))]) : await net;
    if (res.ok) { c.put(file, res.clone()); return res; }
    return (await fromCache(c, file)) || res;
  } catch (err) {
    return (await fromCache(c, file)) || new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json', 'X-Offline': '1' } });
  }
}
