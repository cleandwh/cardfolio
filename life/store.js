'use strict';
/* ============================================================
   라이프 기록 — 저장소 + 공통 UI 부품
   · 모든 기록은 이 브라우저의 IndexedDB('life')에만 저장된다. 서버·외부 전송 없음(CSP로도 차단).
   · 화면은 메모리 사본 D를 읽고, 쓰기는 put/del/replaceAll을 거친다.
   · 계산·검색·알림은 core.js(LifeCore)가 맡는다.
   ============================================================ */
const C = LifeCore;
const { won, num, fmtDate, dayDiff } = C;
const APP_VERSION = '2.0.0';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayStr = () => fmtDate(new Date());
const nowISO = () => new Date().toISOString();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const yearOf = d => /^\d{4}-/.test(d || '') ? d.slice(0, 4) : '';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const md = d => DATE_RE.test(d) ? `${+d.slice(5, 7)}.${+d.slice(8, 10)}` : '';
const ymd = d => DATE_RE.test(d) ? d.replace(/-/g, '.') : '';
const ddayText = n => n === 0 ? '오늘' : n > 0 ? `D-${n}` : `${-n}일 지남`;
const actions = {}; // data-act 클릭 처리기 모음

/* ---------- 아이콘 (24px 선 아이콘, currentColor) ---------- */
const IC = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>',
  list: '<rect x="4.5" y="3.5" width="15" height="17" rx="2.5"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>',
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c0-3.2 2.7-5.3 6-5.3s6 2.1 6 5.3"/><path d="M15.5 5.6a3.1 3.1 0 0 1 0 5.8M17.5 14.6c2.1.6 3.5 2.3 3.5 4.9"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M4.2 6.6l2.1 1.2M17.7 16.2l2.1 1.2M4.2 17.4l2.1-1.2M17.7 7.8l2.1-1.2"/><circle cx="12" cy="12" r="7.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  gift: '<rect x="3.5" y="9" width="17" height="11" rx="2"/><path d="M12 9v11M3.5 13.5h17"/><path d="M12 9c-1.5-4-6-4.5-6-1.8C6 9 9 9 12 9Zm0 0c1.5-4 6-4.5 6-1.8C18 9 15 9 12 9Z"/>',
  bag: '<path d="M5.5 8.5h13l-1 11.5h-11z"/><path d="M9 8.5V7a3 3 0 0 1 6 0v1.5"/>',
  card: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 14.5h4"/>',
  note: '<path d="M6 3.5h9l4 4V20a.5.5 0 0 1-.5.5h-12A1.5 1.5 0 0 1 5 19V4.5a1 1 0 0 1 1-1Z"/><path d="M14.5 3.5V8H19M8.5 12h7M8.5 15.5h5"/>',
  cake: '<path d="M4 20.5h16v-7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2z"/><path d="M4 16c1.3 1 2.7 1 4 0s2.7-1 4 0 2.7 1 4 0 2.7-1 4 0M12 11.5V8M12 5.2c.8-.9.8-1.7 0-2.7-.8 1-.8 1.8 0 2.7Z"/>',
  shield: '<path d="M12 3 5 5.5v6c0 4.3 2.9 7.6 7 9.5 4.1-1.9 7-5.2 7-9.5v-6z"/><path d="m9 12 2.2 2.2L15.2 10"/>',
  alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17v.3"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10 10.5v6M14 10.5v6"/>',
  edit: '<path d="M4 20l1-4.5L16.5 4a2 2 0 0 1 3 3L8 18.5z"/><path d="m14.5 6 3.5 3.5"/>',
  pin: '<path d="M9 3.5h6l-1 6 3.5 3.5h-11L10 9.5z"/><path d="M12 13v7.5"/>',
  camera: '<path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13.5" r="3.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2"/>',
  down: '<path d="M12 4v11.5M7 11l5 5 5-5M5 20h14"/>',
  up: '<path d="M12 16V4.5M7 9l5-5 5 5M5 20h14"/>',
  out: '<path d="M7 17 17 7M9 7h8v8"/>',
  in: '<path d="M17 7 7 17M15 17H7V9"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  spark: '<path d="M12 3.5 13.8 9 19.5 11l-5.7 2L12 18.5 10.2 13 4.5 11l5.7-2z"/><path d="M19 3.5v3M17.5 5h3"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.7v.3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M5.3 18.7l1.5-1.5M17.2 6.8l1.5-1.5"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4-2 1.5a12 12 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.500 5.700 2 2 0 0 1 6.5 3.500Z"/>',
  chart: '<path d="M4 20.5h16M7.5 17v-5M12 17V7M16.500 17v-8"/>',
  file: '<path d="M6.5 3.500h8l4 4v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z"/><path d="M14 3.500V8h4.500"/>',
  box: '<path d="m3.500 7.500 8.500-4 8.500 4v9l-8.500 4-8.500-4z"/><path d="m3.500 7.500 8.500 4 8.500-4M12 11.500v9"/>',
  more: '<circle cx="5.500" cy="12" r="1.200"/><circle cx="12" cy="12" r="1.200"/><circle cx="18.500" cy="12" r="1.200"/>'
};
const ic = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${IC[name] || ''}</svg>`;
const KIND_IC = { event: 'gift', item: 'bag', card: 'card', memo: 'note', person: 'people', warranty: 'shield', birthday: 'cake' };
const TYPE_LABEL = { event: '경조사', item: '물품', card: '카드', memo: '메모', person: '사람' };
const STORE_LABEL = { people: '사람', events: '경조사', items: '물품', cards: '카드', memos: '메모' };

/* ---------- 저장소 (IndexedDB + 메모리 사본) ---------- */
const STORES = C.STORES;
const D = { people: [], events: [], items: [], cards: [], memos: [] };
let META = {}; // createdAt, lastBackup, snoozeUntil, theme, lock{salt,hash,after}, recent[]
let idb = null, storageProblem = '', saveFailed = false, persisted = null;
let loadFailed = false; // 처음 읽기에 실패한 상태에서는 '전체 다시 쓰기'를 막는다(읽지 못한 기록을 지우지 않도록)
let stale = false;      // 다른 탭이 바꾼 내용을 아직 못 읽어 온 상태
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('life') : null; // 다른 탭과 변경 사항 맞추기

function openDB() {
  return new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error('IndexedDB 없음'));
    const rq = indexedDB.open('life', 1);
    rq.onupgradeneeded = () => {
      const db = rq.result;
      STORES.forEach(s => { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' }); });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
    };
    rq.onsuccess = () => { const db = rq.result; db.onversionchange = () => db.close(); res(db); };
    rq.onerror = () => rej(rq.error);
    rq.onblocked = () => rej(new Error('다른 탭이 사용 중'));
  });
}
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const txDone = t => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('중단됨')); });
// 예전 형식 보정: 물품 사진 1장(photo) → 여러 장(photos)
const normalizeRec = (s, r) => s === 'items' && !Array.isArray(r.photos) ? (({ photo, ...rest }) => ({ ...rest, photos: photo ? [photo] : [] }))(r) : r;

async function readAll() {
  for (const s of STORES) D[s] = (await reqP(idb.transaction(s).objectStore(s).getAll())).map(r => normalizeRec(s, r));
  const m = await reqP(idb.transaction('meta').objectStore('meta').getAll());
  META = {}; m.forEach(x => META[x.k] = x.v);
}
async function loadAll() {
  try { idb = await openDB(); }
  catch (e) { storageProblem = '이 브라우저에서는 저장소를 쓸 수 없어요. 입력한 내용이 유지되지 않습니다. (사생활 보호 모드나 저장소 차단을 확인해 주세요)'; return; }
  try { await readAll(); }
  catch (e) { loadFailed = true; storageProblem = '저장된 데이터를 읽는 중 문제가 생겼어요. 새로고침해도 같으면 백업 파일로 복원해 주세요.'; }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then(v => { persisted = v; }).catch(() => {}); // 브라우저가 임의로 지우지 않도록 요청
}
const announce = () => { try { bc && bc.postMessage('changed'); } catch (e) { /* 무시 */ } };
async function setMeta(k, v) {
  META[k] = v;
  if (!idb) return;
  try { const t = idb.transaction('meta', 'readwrite'); t.objectStore('meta').put({ k, v }); await txDone(t); announce(); } catch (e) { /* 설정 저장 실패는 치명적이지 않다 */ }
}
function saveError(e) {
  saveFailed = true;
  toast(e && e.name === 'QuotaExceededError' ? '저장 공간이 부족해요. 사진을 줄이거나 백업 후 정리해 주세요.' : '저장에 실패했어요. 설정에서 백업을 내려받아 두세요.');
}
async function put(store, rec) {
  const prev = D[store].find(x => x.id === rec.id), ts = nowISO();
  rec = { ...rec, createdAt: rec.createdAt || (prev && prev.createdAt) || ts, updatedAt: ts };
  if (idb) {
    try { const t = idb.transaction(store, 'readwrite'); t.objectStore(store).put(rec); await txDone(t); saveFailed = false; }
    catch (e) { saveError(e); return null; }
  }
  const a = D[store], i = a.findIndex(x => x.id === rec.id); // 저장을 기다리는 사이 목록이 바뀌었을 수 있어 다시 찾는다
  if (i >= 0) a[i] = rec; else a.push(rec);
  if (!META.createdAt) setMeta('createdAt', todayStr());
  announce();
  return rec;
}
// 되살리기(실행 취소)용: 수정 시각을 바꾸지 않고 그대로 다시 넣는다.
async function restore(store, rec) {
  if (idb) { try { const t = idb.transaction(store, 'readwrite'); t.objectStore(store).put(rec); await txDone(t); } catch (e) { saveError(e); return false; } }
  if (!D[store].some(x => x.id === rec.id)) D[store].push(rec);
  announce(); return true;
}
async function del(store, id) {
  if (idb) { try { const t = idb.transaction(store, 'readwrite'); t.objectStore(store).delete(id); await txDone(t); } catch (e) { toast('삭제에 실패했어요.'); return false; } }
  D[store] = D[store].filter(x => x.id !== id);
  announce(); return true;
}
// 전체 교체(백업 가져오기·전체 삭제). 하나의 트랜잭션이라 중간에 실패하면 원래대로 남는다.
// force: 사용자가 '덮어쓰기·전체 삭제'를 명시적으로 고른 경우
async function replaceAll(data, force) {
  if (loadFailed && !force) throw new Error('기록을 다 읽지 못한 상태');
  const clean = {}; STORES.forEach(s => clean[s] = (data[s] || []).map(r => normalizeRec(s, r)));
  if (idb) {
    const t = idb.transaction(STORES, 'readwrite');
    STORES.forEach(s => { const os = t.objectStore(s); os.clear(); clean[s].forEach(r => os.put(r)); });
    await txDone(t);
  }
  STORES.forEach(s => D[s] = clean[s]);
  loadFailed = false; stale = false;
  announce();
}
// 다른 탭이 바꾼 내용을 못 읽어 온 상태라면 지금 읽어 온다 (전체 다시 쓰기 전에 꼭 부른다)
async function freshen() { if (stale && idb) { try { await readAll(); stale = false; } catch (e) { /* 다음 기회에 */ } } }
const hasData = () => STORES.some(s => D[s].length);
const personOf = id => D.people.find(p => p.id === id);
const personName = id => (personOf(id) || {}).name || '';
const peopleSorted = () => [...D.people].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
// 이름으로 고정된 아바타 색(같은 사람은 항상 같은 색)
const avaHue = name => { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 6; return h ? ' h' + h : ''; };
const ava = (name, cls = '') => `<span class="ava${avaHue(name)} ${cls}" aria-hidden="true">${esc([...String(name || '?').trim()][0] || '?')}</span>`;

/* ---------- 토스트 (아래에서 올라오는 짧은 안내, 실행 취소 버튼 가능) ---------- */
let toastTimer;
function toast(msg, o = {}) {
  const box = $('#toasts'); clearTimeout(toastTimer);
  box.innerHTML = `<div class="toast" role="status"><span>${esc(msg)}</span>${o.action ? `<button type="button">${esc(o.action)}</button>` : ''}</div>`;
  if (o.action) $('button', box).addEventListener('click', () => { box.innerHTML = ''; o.onAction(); });
  toastTimer = setTimeout(() => { box.innerHTML = ''; }, o.ms || (o.action ? 6000 : 2600));
}

/* ---------- 바닥 시트 (겹쳐 열 수 있음: 사람 상세 → 경조사 추가 → 닫으면 사람 상세로) ---------- */
const sheets = []; // { build: () => ({ title, body, footer, mount }), dirty }
let scrimEl = null, lastFocus = null;
// 뒤로가기 기록 관리: 우리가 history.back()을 부르면 브라우저는 조금 뒤에 처리한다.
// 그 사이에 새 시트를 열면 순서가 꼬여 새 시트가 닫혀 버리므로, 처리 중에는 여는 동작을 잠깐 줄 세운다.
let pendingBack = 0, backTimer = 0; const afterBack = [];
function goBack() { pendingBack++; history.back(); clearTimeout(backTimer); backTimer = setTimeout(settleBack, 600, true); }
function settleBack(force) { if (force) pendingBack = 0; if (pendingBack) return; clearTimeout(backTimer); while (afterBack.length && !pendingBack) afterBack.shift()(); }
const whenSettled = fn => { if (pendingBack) afterBack.push(fn); else fn(); };
function pushSheet(build) {
  whenSettled(() => {
    if (!sheets.length) lastFocus = document.activeElement;
    sheets.push({ build, dirty: false });
    history.pushState({ sheet: sheets.length }, '');
    drawSheet(true);
  });
}
function drawSheet(animate) {
  const top = sheets[sheets.length - 1];
  if (!top) {
    if (scrimEl) { scrimEl.remove(); scrimEl = null; }
    document.body.classList.remove('locked');
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    return;
  }
  const s = top.build();
  if (!s) { sheets.pop(); goBack(); return drawSheet(false); } // 대상이 사라진 경우(삭제 등)
  if (!scrimEl) {
    scrimEl = document.createElement('div'); scrimEl.className = 'scrim';
    scrimEl.addEventListener('mousedown', e => { if (e.target === scrimEl) closeSheet(); });
    document.body.appendChild(scrimEl);
    document.body.classList.add('locked');
  }
  scrimEl.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(s.title)}"${animate ? '' : ' style="animation:none"'}>
    <div class="hd"><h2>${esc(s.title)}</h2><button type="button" class="iconbtn" data-act="sheet-close" aria-label="닫기">${ic('x')}</button></div>
    <div class="bd">${s.body}</div>${s.footer ? `<div class="ft">${s.footer}</div>` : ''}</div>`;
  const el = scrimEl.firstElementChild;
  if (s.mount) s.mount(el, top);
  if (animate && !s.keepFocus) $('.hd .iconbtn', el).focus({ preventScroll: true });
}
// 맨 위 시트를 닫는다. 작성 중이면 먼저 물어본다. force=true면 묻지 않는다.
async function closeSheet(force) {
  const top = sheets[sheets.length - 1];
  if (!top) return;
  if (top.dirty && !force && !await ask({ title: '작성 중인 내용을 버릴까요?', html: '저장하지 않은 내용은 사라져요.', ok: '버리기', danger: true, cancel: '계속 작성' })) return;
  sheets.pop(); goBack(); drawSheet(false);
  if (stale && !sheets.some(x => x.dirty)) freshen().then(() => { if (!stale && typeof render === 'function') { render(); if (!(scrimEl && $('#f', scrimEl))) refreshSheet(); } });
}
function closeAllSheets() { while (sheets.length) { sheets.pop(); goBack(); } drawSheet(false); }
const refreshSheet = () => { if (sheets.length) drawSheet(false); };
window.addEventListener('popstate', e => {
  if (pendingBack) { pendingBack--; settleBack(); return; }
  const st = e.state || {}, depth = st.sheet || 0;
  if (dialogs.length > (st.dialog || 0)) { dialogs[dialogs.length - 1].cancel(true); return; } // 뒤로가기 → 맨 위 대화상자만 닫는다
  if ((st.dialog || 0) > dialogs.length) { goBack(); return; }
  if (viewerEl && !st.viewer) { closeViewer(true); if (depth >= sheets.length) return; }
  if (depth > sheets.length || (st.viewer && !viewerEl)) { goBack(); return; } // '앞으로'로 이미 닫힌 화면의 기록에 들어온 경우 → 되돌아간다
  if (depth === sheets.length) return;
  const top = sheets[sheets.length - 1];
  if (top.dirty) { history.pushState({ sheet: sheets.length }, ''); closeSheet(); return; } // 뒤로가기로 작성 중인 폼을 날리지 않게
  while (sheets.length > depth) sheets.pop();
  drawSheet(false);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if ($('.scrim.center')) return; // 대화상자는 자체 처리
  if (viewerEl) closeViewer(); else if (sheets.length) closeSheet();
});
// 시트·대화상자 안에서 Tab 이동이 밖으로 새지 않게
document.addEventListener('keydown', e => {
  if (e.key !== 'Tab') return;
  const box = $('.scrim.center .dialog') || (scrimEl && scrimEl.firstElementChild); if (!box) return;
  const f = $$('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])', box).filter(x => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  else if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
});

/* ---------- 대화상자 ---------- */
const dialogs = []; // 열려 있는 대화상자(뒤로가기로 닫을 수 있게 기록에 올린다)
// ask({title, html, ok, cancel, danger, word, input, buttons}) → true/false, input이 있으면 입력값(취소 시 null), buttons가 있으면 고른 값
function ask(o) {
  return new Promise(res => {
    const prev = document.activeElement;
    const el = document.createElement('div'); el.className = 'scrim center';
    const btns = o.buttons
      ? `<div class="btnrow stack">${o.buttons.map(b => `<button type="button" class="btn ${b.cls || ''}" data-v="${esc(b.value)}">${esc(b.label)}</button>`).join('')}<button type="button" class="btn ghost" data-v="">${esc(o.cancel || '취소')}</button></div>`
      : `<div class="btnrow"><button type="button" class="btn ghost" data-v="">${esc(o.cancel || '취소')}</button><button type="button" class="btn ${o.danger ? 'danger fill' : 'pri'}" data-v="ok">${esc(o.ok || '확인')}</button></div>`;
    el.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true" aria-label="${esc(o.title)}"><h2>${esc(o.title)}</h2>${o.html ? `<div class="txt">${o.html}</div>` : ''}
      ${o.word ? `<label class="field"><span class="lab"><span>확인을 위해 <b>'${esc(o.word)}'</b>라고 입력해 주세요</span></span><input id="ask-in" autocomplete="off"></label>` : ''}
      ${o.input ? `<label class="field"><span class="lab"><span>${esc(o.input.label)}</span></span><input id="ask-in" type="${o.input.type || 'text'}" autocomplete="off" ${o.input.attrs || ''}><div class="msg">${esc(o.input.hint || '')}</div></label>` : ''}${btns}</div>`;
    document.body.appendChild(el);
    const inp = $('#ask-in', el);
    const entry = { cancel: null, pushed: false };
    dialogs.push(entry);
    whenSettled(() => { if (!dialogs.includes(entry)) return; history.pushState({ dialog: dialogs.length, sheet: sheets.length }, ''); entry.pushed = true; });
    const done = (v, fromPop) => { const k = dialogs.indexOf(entry); if (k >= 0) dialogs.splice(k, 1); if (!fromPop && entry.pushed) goBack();
      el.remove(); document.removeEventListener('keydown', onKey, true); if (prev && prev.focus && document.contains(prev)) prev.focus({ preventScroll: true }); res(v); };
    const ok = () => {
      if (o.word) { if (inp.value.trim() !== o.word) { toast('입력이 달라 취소했어요.'); return done(false); } return done(true); }
      if (o.input) return done(inp.value);
      done(true);
    };
    const cancel = fromPop => done(o.input ? null : o.buttons ? '' : false, fromPop);
    entry.cancel = cancel;
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); cancel(false); } if (e.key === 'Enter' && inp && document.activeElement === inp) { e.preventDefault(); ok(); } };
    document.addEventListener('keydown', onKey, true);
    el.addEventListener('click', e => {
      if (e.target === el) return cancel(false);
      const b = e.target.closest('button[data-v]'); if (!b) return;
      if (o.buttons) return done(b.dataset.v);
      b.dataset.v === 'ok' ? ok() : cancel(false);
    });
    (inp || $('.btnrow button:last-child', el)).focus();
  });
}

/* ---------- 사진 크게 보기 ---------- */
let viewerEl = null;
function openViewer(src) {
  viewerEl = document.createElement('div'); viewerEl.className = 'viewer'; viewerEl.setAttribute('role', 'dialog'); viewerEl.setAttribute('aria-label', '사진 보기');
  viewerEl.innerHTML = `<div class="bar"><button type="button" class="iconbtn" data-a="close" aria-label="닫기">${ic('x')}</button><span class="sr">두 번 누르면 확대돼요</span></div><div class="stage"><img alt="사진" src="${src}"></div>`;
  const img = $('img', viewerEl);
  img.addEventListener('dblclick', () => img.classList.toggle('zoom'));
  let last = 0; img.addEventListener('touchend', () => { const t = Date.now(); if (t - last < 300) img.classList.toggle('zoom'); last = t; });
  $('[data-a=close]', viewerEl).addEventListener('click', () => closeViewer());
  document.body.appendChild(viewerEl);
  const el = viewerEl;
  whenSettled(() => { if (viewerEl !== el) return; history.pushState({ viewer: 1, sheet: sheets.length }, ''); el._pushed = true; });
}
function closeViewer(fromPop) { if (!viewerEl) return; const pushed = viewerEl._pushed; viewerEl.remove(); viewerEl = null; if (!fromPop && pushed) goBack(); }

/* ---------- 입력 도우미 ---------- */
// 폼 필드 한 칸: 이름표 + 입력 + 안내/오류 문구 자리
const field = (name, label, control, o = {}) => `<${o.div ? 'div' : 'label'} class="field" data-f="${name}"><span class="lab"><span>${label}</span>${o.opt ? '<span class="opt">선택 입력</span>' : ''}</span>${control}<div class="msg" data-msg>${o.msg || ''}</div></${o.div ? 'div' : 'label'}>`;
const options = (arr, sel, blank) => (blank != null ? `<option value="">${esc(blank)}</option>` : '') + arr.map(v => `<option${v === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');
const moneyInput = (name, v, ph = '0') => `<div class="affix"><input name="${name}" inputmode="numeric" data-money placeholder="${ph}" value="${v === '' || v == null ? '' : won(v)}" autocomplete="off"><span class="unit">원</span></div>`;
// 금액 입력: 숫자만 남기고 세 자리마다 쉼표, 아래에 '125만원'처럼 읽는 법 표시
function formatMoney(inp) {
  const digitsBefore = inp.value.slice(0, inp.selectionStart).replace(/\D/g, '').length;
  const digits = inp.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 12);
  const v = digits ? Number(digits).toLocaleString('ko-KR') : '';
  inp.value = v;
  let pos = 0, seen = 0; while (pos < v.length && seen < digitsBefore) { if (/\d/.test(v[pos])) seen++; pos++; }
  try { inp.setSelectionRange(pos, pos); } catch (e) { /* 일부 입력 형식은 커서 지정 불가 */ }
  const f = inp.closest('.field'), msg = f && $('[data-msg]', f);
  if (msg && !f.classList.contains('err')) msg.textContent = digits && Number(digits) >= 10000 ? C.amountWords(digits) : '';
}
// 고치기 시작하면 그 칸의 오류 표시는 지운다
const clearErr = e => { const f = e.target.closest && e.target.closest('.field.err'); if (f) { f.classList.remove('err'); const m = $('[data-msg]', f); if (m) { m.textContent = ''; m.removeAttribute('role'); } $$('[aria-invalid]', f).forEach(i => i.removeAttribute('aria-invalid')); } };
document.addEventListener('input', e => { clearErr(e); if (e.target.matches && e.target.matches('[data-money]')) formatMoney(e.target); });
document.addEventListener('change', clearErr);
// 폼 오류 표시: { 필드이름: '문구' }
function showErrors(form, errs) {
  $$('.field.err', form).forEach(f => { f.classList.remove('err'); const m = $('[data-msg]', f); if (m) m.textContent = ''; });
  let first = null;
  for (const [k, msg] of Object.entries(errs)) {
    const f = $(`.field[data-f="${k}"]`, form); if (!f) { toast(msg); continue; }
    f.classList.add('err'); const m = $('[data-msg]', f); if (m) { m.textContent = msg; m.setAttribute('role', 'alert'); }
    $$('input:not([type=hidden]),select,textarea', f).forEach(i => i.setAttribute('aria-invalid', 'true'));
    first = first || f;
  }
  if (first) { first.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); const i = $('input,select,textarea', first); if (i) i.focus({ preventScroll: true }); }
}
// 검색어 강조: 원문을 안전하게 escape한 뒤 일치 부분만 <mark>
function hilite(text, toks) {
  text = String(text ?? '');
  const ts = (toks || []).filter(t => t && !/^[ㄱ-ㅎ]+$/.test(t)).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!ts.length) return esc(text);
  return text.split(new RegExp(`(${ts.join('|')})`, 'gi')).map((p, i) => i % 2 ? `<mark>${esc(p)}</mark>` : esc(p)).join('');
}
// 파일 입출력
function download(name, data, type = 'application/json') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const readFileText = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsText(f); });
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`; };
