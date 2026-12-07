'use strict';
/* 금리 비교 — 서비스 워커: 앱 파일은 저장본을 먼저 보여주고 뒤에서 갱신(stale-while-revalidate),
   금리 데이터(data.json·history.json)는 항상 최신을 먼저 받고 실패하면 저장본(오프라인)을 보여준다.
   앱 파일을 크게 바꿔 배포할 때는 CACHE 숫자를 올린다. */
const CACHE = 'rates-v1';
const SHELL = ['./', 'index.html', 'widget.html', 'core.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
const DATA = /\/(data|history)\.json$/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('rates-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = req.mode === 'navigate' ? (url.pathname.endsWith('widget.html') ? 'widget.html' : 'index.html') : url.pathname.split('/').pop() || 'index.html';
    if (DATA.test(url.pathname)) { // 데이터: 네트워크 우선
      try { const res = await fetch(req, { cache: 'no-cache' }); if (res.ok) cache.put(key, res.clone()); return res; }
      catch (err) { return (await cache.match(key)) || new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json' } }); }
    }
    const hit = await cache.match(key, { ignoreSearch: true });
    const net = fetch(req).then(res => { if (res && res.ok && res.type === 'basic') cache.put(key, res.clone()); return res; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || new Response('오프라인이에요. 인터넷에 연결한 뒤 한 번 열어 주세요.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  })());
});
