'use strict';
/* 금리 비교 — 서비스 워커
   - 앱 파일(SHELL): 저장본을 바로 보여주고, 화면을 열 때마다 앱 파일 전체를 한꺼번에 새로 받아 둔다
     (파일별로 따로 갱신하면 옛 index.html + 새 core.js처럼 섞일 수 있어서 전부 성공했을 때만 교체)
   - 금리 데이터(data.json·history.json): 네트워크 우선(4초 제한) → 실패하면 저장본, 저장본도 없으면 503 + X-Offline
   - 그 밖의 파일을 주소창으로 직접 열면 관여하지 않음 (앱 저장본을 덮어쓰지 않도록) */
const CACHE = 'rates-v2';
const SHELL = ['./', 'index.html', 'widget.html', 'core.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
const DATA = ['data.json', 'history.json'];
const base = new URL('./', self.location).pathname;
const nameOf = url => { const p = new URL(url).pathname; return p.startsWith(base) ? p.slice(base.length) : null; };

async function fetchAll(names) {
  const res = await Promise.all(names.map(n => fetch(new Request(n, { cache: 'no-cache' }))));
  if (res.some(r => !r.ok)) throw new Error('일부 파일 받기 실패');
  return res;
}
async function refreshShell() {
  try { const res = await fetchAll(SHELL), c = await caches.open(CACHE); await Promise.all(SHELL.map((n, i) => c.put(n, res[i]))); } catch (e) { /* 오프라인 등: 기존 저장본 유지 */ }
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
  if (DATA.includes(file)) { e.respondWith(dataFirst(file, req)); return; }
  let key = null;
  if (req.mode === 'navigate') key = file === '' || file === 'index.html' ? 'index.html' : file === 'widget.html' ? 'widget.html' : null;
  else if (SHELL.includes(file)) key = file;
  if (!key) return; // 앱 파일이 아니면 브라우저 기본 동작
  e.respondWith((async () => {
    const hit = await caches.match(key, { cacheName: CACHE });
    if (req.mode === 'navigate') e.waitUntil(refreshShell());
    if (hit) return hit;
    try { return await fetch(req); } catch (err) { return new Response('오프라인이에요. 인터넷에 연결한 뒤 한 번 열어 주세요.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }
  })());
});
async function dataFirst(file, req) {
  const c = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req, { cache: 'no-cache' }), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 4000))]);
    if (res.ok) { c.put(file, res.clone()); return res; }
    return (await c.match(file)) || res; // 404 등: 저장본이 있으면 그걸로
  } catch (err) {
    return (await c.match(file)) || new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json', 'X-Offline': '1' } });
  }
}
