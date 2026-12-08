'use strict';
/* ============================================================
   라이프 기록 — 서비스 워커 (오프라인 실행 + 안전한 자동 업데이트)
   · 저장하는 것은 앱 파일(HTML/CSS/JS/아이콘)뿐이다. 개인 기록(IndexedDB)은 건드리지 않는다.
   · 실행: 항상 폰에 저장된 앱 파일로 바로 연다(인터넷 불필요).
   · 업데이트: 앱 화면이 뜬 뒤 요청하면(life-check) 뒤에서 index.html과 거기 적힌 파일 전부를 새로 받아 본다.
     하나라도 바뀌었으면 "전부 받은 뒤에" 새 묶음(life-숫자)으로 한 번에 바꾼다.
     → 일부 파일만 새것인 뒤섞인 상태가 생기지 않고, 버전 숫자를 손으로 올릴 필요도 없다.
   · 안전장치: 묶음은 다 받은 뒤 '완료 표시'를 남기고, 완료 표시가 있는 묶음만 쓴다.
     지울 때는 지금 쓰는 묶음보다 오래된 것만 지운다(동시에 도는 다른 워커의 새 묶음을 지우지 않게).
   ============================================================ */
const PREFIX = 'life-';
const SCOPE = self.registration.scope;
const INDEX = new URL('index.html', SCOPE).href;
const DONE = new URL('__complete', SCOPE).href; // 묶음을 끝까지 다 받았다는 표시
const EXTRA = ['widget.html', 'widget.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']; // index.html에서 못 찾아도 꼭 저장할 파일
let current = null, checking = null;

const stampOf = k => +k.slice(PREFIX.length) || 0;
const bundles = async () => (await caches.keys()).filter(k => k.startsWith(PREFIX)).sort((a, b) => stampOf(b) - stampOf(a)); // 최신 먼저
const complete = async k => !!(await (await caches.open(k)).match(DONE));
// 지금 쓸 묶음: 완료 표시가 있는 것 중 가장 최신
async function newest() {
  if (current && await caches.has(current)) return current;
  current = null;
  for (const k of await bundles()) if (await complete(k)) { current = k; break; }
  return current;
}
const isText = url => /\.(html|js|css|webmanifest|json)$/.test(new URL(url).pathname);

// index.html과 그 안에서 참조하는 같은 폴더의 파일 목록
async function fetchBundle() {
  const res = await fetch(INDEX, { cache: 'no-cache' });
  if (!res.ok) throw new Error('index ' + res.status);
  const html = await res.clone().text();
  const urls = new Set(EXTRA.map(u => new URL(u, INDEX).href));
  for (const m of html.matchAll(/\b(?:src|href)="([^"#?]+)"/g)) {
    const u = new URL(m[1], INDEX);
    if (u.origin === self.location.origin && u.href.startsWith(SCOPE) && u.href !== INDEX) urls.add(u.href);
  }
  const files = await Promise.all([...urls].map(async u => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(u + ' ' + r.status); return [u, r]; }));
  return [...files, [INDEX, res]];
}
// 저장할 응답: 브라우저가 메모리에 든 이전 파일을 재사용하지 않고 매번 서비스 워커에 다시 묻도록 no-cache를 붙인다.
// (이게 없으면 업데이트 직후 새로고침에서 새 index.html과 이전 스크립트가 섞일 수 있다)
async function stored(r) {
  const h = new Headers({ 'Cache-Control': 'no-cache' }), ct = r.headers.get('Content-Type');
  if (ct) h.set('Content-Type', ct);
  return new Response(await r.clone().blob(), { status: 200, headers: h });
}
async function changed(cacheName, bundle) {
  if (!cacheName) return true;
  const cache = await caches.open(cacheName);
  for (const [u, r] of bundle) {
    const old = await cache.match(u);
    if (!old) return true;
    if (isText(u) && (await old.text()) !== (await r.clone().text())) return true;
  }
  return false;
}
async function updateNow() {
  const bundle = await fetchBundle(), cur = await newest();
  if (!await changed(cur, bundle)) return false;
  const name = PREFIX + Date.now(), cache = await caches.open(name);
  try {
    await Promise.all(bundle.map(async ([u, r]) => cache.put(u, await stored(r))));
    await cache.put(DONE, new Response('1')); // 맨 마지막에 완료 표시
  } catch (e) { await caches.delete(name); throw e; }
  current = name;
  // 정리: 직전 묶음(cur)은 열려 있는 화면을 위해 남기고, 그보다 오래된 것만 지운다. 10분 넘게 미완성인 묶음도 지운다.
  for (const k of await bundles()) {
    if (k === name || k === cur) continue;
    if ((cur && stampOf(k) < stampOf(cur)) || (stampOf(k) < Date.now() - 600000 && !await complete(k))) await caches.delete(k);
  }
  return !!cur;
}
// 여러 워커(새로 설치 중인 것 + 기존 것)가 동시에 업데이트하지 않도록 한 번에 하나만
const update = () => (self.navigator && navigator.locks ? navigator.locks.request('life-update', updateNow) : updateNow());
// 화면이 준비된 뒤 "새 버전 있나요?"(life-check)를 물으면 확인해서, 바뀌었으면 그 화면에 알려 준다.
function check() {
  if (checking) return checking;
  checking = update().catch(() => false).finally(() => { checking = null; });
  return checking;
}
self.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'life-check') return;
  e.waitUntil(check().then(ch => { if (ch && e.source) e.source.postMessage({ type: 'life-updated' }); }));
});

self.addEventListener('install', e => { e.waitUntil(update().then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;
  const nav = req.mode === 'navigate';
  e.respondWith((async () => {
    const name = await newest(), cache = name && await caches.open(name);
    const hit = cache && await cache.match(nav && !/\/widget\.html$/.test(url.pathname) ? INDEX : req, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(req); }
    catch (err) { return new Response('오프라인이에요. 인터넷에 연결한 뒤 한 번 열어 주세요.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }
  })());
});
