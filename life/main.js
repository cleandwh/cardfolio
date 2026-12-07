'use strict';
/* ============================================================
   라이프 기록 — 백업·가져오기 / 잠금 / 샘플 / 렌더 / 시작
   ============================================================ */

/* ---------- 테마 ---------- */
function applyTheme(v) {
  if (v === 'light' || v === 'dark') document.documentElement.dataset.theme = v; else delete document.documentElement.dataset.theme;
  try { if (v === 'light' || v === 'dark') localStorage.setItem('life.theme', v); else localStorage.removeItem('life.theme'); } catch (e) { /* 무시 */ }
}

/* ---------- 암호화 도우미 (Web Crypto, 기기 안에서만 동작) ---------- */
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const KDF_ITER = 310000;
async function deriveKey(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encryptText(text, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deriveKey(password, salt, KDF_ITER), new TextEncoder().encode(text));
  return { app: 'life', schema: 1, encrypted: true, kdf: { name: 'PBKDF2-SHA256', iter: KDF_ITER, salt: b64(salt) }, cipher: 'AES-256-GCM', iv: b64(iv), data: b64(new Uint8Array(data)) };
}
async function decryptText(obj, password) {
  const key = await deriveKey(password, unb64(obj.kdf.salt), Math.min(Math.max(+obj.kdf.iter || KDF_ITER, 1000), 5000000));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(obj.iv) }, key, unb64(obj.data)));
}
async function pinHash(pin, saltB64, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations: iter }, base, 256)));
}

/* ---------- 백업 내보내기 ---------- */
let skipLockUntil = 0; // 파일·사진 고르기로 잠깐 나갔다 올 때(최대 2분)는 다시 잠그지 않는다
const armPicker = () => { skipLockUntil = Date.now() + 120000; };
const pickFile = input => { armPicker(); input.click(); };
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('input[type=file],[data-add]')) armPicker(); }, true);
document.addEventListener('change', e => { if (e.target.type === 'file') skipLockUntil = 0; }, true);

async function exportBackup(withPassword) {
  const obj = { app: 'life', schema: 1, version: APP_VERSION, exportedAt: nowISO() };
  STORES.forEach(s => obj[s] = D[s]);
  let text = JSON.stringify(obj), name = `life-backup-${stamp()}.json`;
  if (withPassword) {
    const pw = await ask({ title: '백업 암호 정하기', html: '이 암호를 잊으면 백업 파일을 다시 열 수 없어요.', input: { label: '암호 (4자 이상)', type: 'password', attrs: 'autocomplete="new-password"' }, ok: '다음' });
    if (pw == null) return;
    if (pw.length < 4) { toast('암호는 4자 이상으로 정해 주세요.'); return; }
    const pw2 = await ask({ title: '암호 한 번 더', input: { label: '같은 암호를 다시 입력', type: 'password', attrs: 'autocomplete="new-password"' }, ok: '암호 걸어 저장' });
    if (pw2 == null) return;
    if (pw2 !== pw) { toast('두 암호가 달라요. 다시 시도해 주세요.'); return; }
    try { text = JSON.stringify(await encryptText(text, pw)); } catch (e) { toast('암호화에 실패했어요.'); return; }
    name = `life-backup-${stamp()}-locked.json`;
  }
  download(name, text);
  await setMeta('lastBackup', todayStr()); await setMeta('snoozeUntil', '');
  toast(withPassword ? '암호가 걸린 백업 파일을 내려받았어요.' : '백업 파일을 내려받았어요.'); render();
}
async function exportCSV() {
  const which = await ask({ title: '엑셀용 파일로 내보내기', html: '엑셀·구글 시트에서 바로 열리는 CSV 파일이에요.', buttons: [{ value: 'events', label: `경조사 ${D.events.length}건`, cls: 'tonal' }, { value: 'items', label: `구매 물품 ${D.items.length}건`, cls: 'tonal' }] });
  if (!which) return;
  download(`life-${which === 'events' ? '경조사' : '물품'}-${stamp()}.csv`, '﻿' + (which === 'events' ? C.eventsCSV(D) : C.itemsCSV(D)), 'text/csv;charset=utf-8');
  toast('파일을 내려받았어요.');
}

/* ---------- 백업 가져오기 (합치기 / 덮어쓰기) ---------- */
// 가져온 파일은 믿을 수 없는 입력으로 다룬다: 형태 확인, 사진은 data:image만 허용.
function sanitizeImport(obj) {
  const str = (v, max = 20000) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').slice(0, max);
  const date = v => (typeof v === 'string' && DATE_RE.test(v) && C.isDate(v) ? v : '');
  const iso = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v) ? v : '');
  const base = r => ({ id: r.id.slice(0, 80), createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt), ...(r.sample === true ? { sample: true } : {}) });
  const PHOTO = new RegExp('^data:image/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$');
  const shape = {
    people: r => ({ ...base(r), name: str(r.name, 80).trim(), relation: str(r.relation, 20), birthday: date(r.birthday), memo: str(r.memo) }),
    events: r => ({ ...base(r), date: date(r.date), personId: str(r.personId, 80), relation: str(r.relation, 20), kind: str(r.kind, 40) || '기타', direction: r.direction === 'received' ? 'received' : 'sent', amount: Math.max(0, num(r.amount)), method: str(r.method, 20), memo: str(r.memo) }),
    items: r => ({ ...base(r), name: str(r.name, 200), date: date(r.date), price: Math.max(0, num(r.price)), category: str(r.category, 40), store: str(r.store, 80), cardId: str(r.cardId, 80), cardName: str(r.cardName, 80), warrantyEnd: date(r.warrantyEnd), asContact: str(r.asContact, 80), memo: str(r.memo),
      photos: C.itemPhotos(r).filter(p => typeof p === 'string' && p.length < 3000000 && PHOTO.test(p)).slice(0, MAX_PHOTOS) }),
    cards: r => ({ ...base(r), name: str(r.name, 80), fee: Math.max(0, num(r.fee)), renewMonth: Number.isInteger(+r.renewMonth) && +r.renewMonth >= 1 && +r.renewMonth <= 12 ? +r.renewMonth : '', memo: str(r.memo) }),
    memos: r => ({ ...base(r), date: date(r.date), title: str(r.title, 200), body: str(r.body, 100000), tags: (Array.isArray(r.tags) ? r.tags : []).map(t => str(t, 30).trim()).filter(Boolean).slice(0, 12), personId: str(r.personId, 80), pinned: r.pinned === true })
  };
  const data = {};
  for (const s of STORES) {
    const seen = new Set();
    data[s] = (Array.isArray(obj[s]) ? obj[s] : []).filter(r => r && typeof r === 'object' && typeof r.id === 'string' && r.id && !seen.has(r.id) && seen.add(r.id)).map(shape[s]);
  }
  data.people = data.people.filter(p => p.name);
  data.events = data.events.filter(e => e.date);   // 날짜 없는 경조사는 합계를 왜곡하므로 받지 않는다
  data.items = data.items.filter(i => i.name);
  data.cards = data.cards.filter(c => c.name);
  const pid = new Set(data.people.map(p => p.id));
  data.memos.forEach(m => { if (m.personId && !pid.has(m.personId) && !personOf(m.personId)) m.personId = ''; });
  return data;
}
async function importBackup(file) {
  let obj;
  try { obj = JSON.parse(await readFileText(file)); } catch (e) { toast('JSON 파일을 읽지 못했어요.'); return; }
  if (obj && obj.app === 'life' && obj.encrypted) {
    if (!canCrypto()) { toast('이 브라우저에서는 암호 걸린 백업을 열 수 없어요.'); return; }
    const pw = await ask({ title: '백업 암호', html: '이 백업 파일은 암호로 잠겨 있어요.', input: { label: '암호', type: 'password', attrs: 'autocomplete="current-password"' }, ok: '열기' });
    if (pw == null) return;
    try { obj = JSON.parse(await decryptText(obj, pw)); } catch (e) { toast('암호가 맞지 않거나 파일이 손상됐어요.'); return; }
  }
  if (!obj || obj.app !== 'life' || obj.schema !== 1 || !Array.isArray(obj.events) || !Array.isArray(obj.people)) { toast('이 앱의 백업 파일이 아니에요.'); return; }
  const data = sanitizeImport(obj);
  const counts = STORES.map(s => `${STORE_LABEL[s]} ${data[s].length}`).join(' · ');
  await freshen();
  let mode = 'replace';
  if (hasData()) {
    mode = await ask({ title: '백업 가져오기', html: `백업 파일: ${counts}<br><br><b>합치기</b>는 지금 기록을 그대로 두고 백업의 기록을 더해요(같은 기록은 최근에 고친 쪽을 남겨요).<br><b>덮어쓰기</b>는 지금 기록을 모두 지우고 백업 내용으로 바꿔요.`,
      buttons: [{ value: 'merge', label: '합치기 (추천)', cls: 'pri' }, { value: 'replace', label: '덮어쓰기', cls: 'danger' }] });
    if (!mode) return;
    if (mode === 'replace' && !await ask({ title: '정말 덮어쓸까요?', html: '지금 이 폰에 있는 기록이 모두 지워지고 백업 내용으로 바뀌어요.', ok: '덮어쓰기', danger: true })) return;
  } else if (!await ask({ title: '백업 가져오기', html: `백업 파일: ${counts}<br>이 내용을 가져올까요?`, ok: '가져오기' })) return;
  try {
    if (mode === 'merge') {
      const m = C.mergeData(D, data); await replaceAll(m.data);
      toast(`합쳤어요. 새로 추가 ${m.added}건 · 갱신 ${m.updated}건`);
    } else { await replaceAll(data, true); await setMeta('lastBackup', todayStr()); toast('백업을 가져왔어요.'); }
  } catch (e) { toast('가져오기에 실패했어요. 기존 기록은 그대로예요.'); return; }
  render();
}

/* ---------- 재무 대시보드 백업 → 카드 후보 ---------- */
// finance/index.html 백업 형식: { schema:1, transactions:[{method,type,...}], subscriptions:[{method,...}], ... } (결제수단 = method)
const NOT_CARD_RE = /계좌|통장|예금|적금|현금|입출금|증권|보험|대출|청약/;
const nameKey = n => String(n).replace(/\s+/g, '').toLowerCase();
async function importFinance(file) {
  let obj;
  try { obj = JSON.parse(await readFileText(file)); } catch (e) { toast('JSON 파일을 읽지 못했어요.'); return; }
  if (!obj || typeof obj !== 'object' || obj.schema !== 1 || !Array.isArray(obj.transactions) || !Array.isArray(obj.subscriptions)) { toast('재무 대시보드의 백업 파일이 아니에요.'); return; }
  const m = new Map();
  const add = (name, kind, exp) => { name = String(name || '').trim().slice(0, 60); if (!name) return; const k = nameKey(name), x = m.get(k) || { name, tx: 0, sub: 0, exp: 0 }; x[kind]++; if (exp) x.exp++; m.set(k, x); };
  obj.transactions.forEach(t => add(t && t.method, 'tx', t && t.type === 'expense'));
  obj.subscriptions.forEach(t => add(t && t.method, 'sub', true));
  const have = new Set(D.cards.map(c => nameKey(c.name)));
  const cands = [...m.entries()].map(([k, x]) => ({ ...x, exists: have.has(k) })).sort((a, b) => (b.tx + b.sub) - (a.tx + a.sub)).slice(0, 60);
  if (!cands.length) { toast('가져올 결제수단 이름이 없어요.'); return; }
  pushSheet(() => ({
    title: '카드로 가져올 항목',
    body: `<p class="muted" style="font-size:14px">백업 파일의 결제수단 ${cands.length}개예요. 지출에 쓰인 것은 미리 체크해 두었어요. <b>카드가 아닌 것(계좌·현금 등)은 체크를 빼 주세요.</b></p>
      <div class="list" style="margin-top:12px">${cands.map((c, i) => `<label class="row tap" style="cursor:pointer"><input type="checkbox" data-fin="${i}" style="width:22px;height:22px;accent-color:var(--brand);flex:0 0 auto"${c.exists ? ' disabled' : c.exp && !NOT_CARD_RE.test(c.name) ? ' checked' : ''}>
        <span class="main"><span class="t"><span>${esc(c.name)}</span></span><span class="s">거래 ${c.tx}건 · 구독 ${c.sub}개</span></span>${c.exists ? '<span class="badge">이미 있음</span>' : ''}</label>`).join('')}</div>
      <p class="note">연회비·갱신월은 가져온 뒤 카드 화면에서 입력하세요. 기존 카드는 바뀌지 않아요.</p>`,
    footer: '<button type="button" class="btn pri" data-a="fin-add">선택한 항목을 카드로 추가</button>',
    mount(el) {
      $('[data-a=fin-add]', el).addEventListener('click', async () => {
        const picked = $$('[data-fin]:checked', el).map(b => cands[+b.dataset.fin]);
        if (!picked.length) { toast('추가할 항목을 선택해 주세요.'); return; }
        for (const c of picked) await put('cards', { id: uid(), name: c.name, fee: 0, renewMonth: '', memo: '재무 대시보드에서 가져옴' });
        await closeSheet(true); ui.tab = 'records'; ui.seg = 'card'; render(); toast(`카드 ${picked.length}장을 추가했어요.`);
      });
    }
  }));
}

/* ---------- 화면 잠금 (PIN) ---------- */
let lockEl = null, hiddenAt = 0, afterUnlock = null;
const PIN_ITER = 150000;
async function lockOn() {
  const pin = await ask({ title: '화면 잠금 PIN', html: '앱을 열 때 물어볼 숫자 4자리를 정해 주세요.', input: { label: '숫자 4자리', type: 'password', attrs: 'inputmode="numeric" maxlength="4" autocomplete="off"' }, ok: '다음' });
  if (pin == null) return;
  if (!/^\d{4}$/.test(pin)) { toast('숫자 4자리로 정해 주세요.'); return; }
  const pin2 = await ask({ title: 'PIN 한 번 더', input: { label: '같은 숫자를 다시 입력', type: 'password', attrs: 'inputmode="numeric" maxlength="4" autocomplete="off"' }, ok: '잠금 켜기' });
  if (pin2 == null) return;
  if (pin2 !== pin) { toast('두 번 입력한 숫자가 달라요.'); return; }
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  await setMeta('lock', { salt, iter: PIN_ITER, hash: await pinHash(pin, salt, PIN_ITER), after: 1 });
  render(); toast('화면 잠금을 켰어요.');
}
async function lockOff() {
  const pin = await ask({ title: '화면 잠금 끄기', input: { label: '지금 PIN', type: 'password', attrs: 'inputmode="numeric" maxlength="4" autocomplete="off"' }, ok: '끄기' });
  if (pin == null) return;
  if (await pinHash(pin, META.lock.salt, META.lock.iter) !== META.lock.hash) { toast('PIN이 맞지 않아요.'); return; }
  await setMeta('lock', null); await setMeta('lockFail', null); render(); toast('화면 잠금을 껐어요.');
}
function showLock() {
  if (lockEl || !META.lock || !canCrypto()) return;
  const lf = META.lockFail || {};
  let pin = '', fails = lf.n || 0, waitUntil = lf.until || 0, busy = false; // 새로고침해도 실패 횟수·대기 시간이 유지된다
  lockEl = document.createElement('div'); lockEl.className = 'lock'; lockEl.setAttribute('role', 'dialog'); lockEl.setAttribute('aria-modal', 'true'); lockEl.setAttribute('aria-label', '화면 잠금');
  lockEl.innerHTML = `<div class="logo">${ic('lock', 'lg')}</div><h2>PIN을 입력해 주세요</h2><div class="dots" aria-hidden="true">${'<i></i>'.repeat(4)}</div><div class="msg" role="status"></div>
    <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-n="${n}">${n}</button>`).join('')}<button type="button" class="x" data-n="clear">전체 지우기</button><button type="button" data-n="0">0</button><button type="button" class="x" data-n="back" aria-label="한 글자 지우기">${ic('back')}</button></div>
    <button type="button" class="forgot" data-forgot>PIN을 잊었어요</button>`;
  document.body.appendChild(lockEl);
  $$('.app,.tabbar,.fab,.scrim').forEach(n => n.setAttribute('inert', ''));
  const dots = $$('.dots i', lockEl), msg = $('.msg', lockEl);
  const draw = () => dots.forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const unlock = () => { lockEl.remove(); lockEl = null; document.removeEventListener('keydown', onKey, true); $$('[inert]').forEach(n => n.removeAttribute('inert')); if (afterUnlock) { const fn = afterUnlock; afterUnlock = null; fn(); } };
  const press = async n => {
    if (busy) return;
    const left = Math.ceil((waitUntil - Date.now()) / 1000);
    if (left > 0) { msg.textContent = `${left}초 뒤에 다시 시도해 주세요.`; return; }
    if (n === 'clear') pin = ''; else if (n === 'back') pin = pin.slice(0, -1); else if (pin.length < 4) pin += n;
    draw();
    if (pin.length < 4) return;
    busy = true;
    const ok = await pinHash(pin, META.lock.salt, META.lock.iter) === META.lock.hash;
    busy = false;
    if (ok) { if (META.lockFail) setMeta('lockFail', null); return unlock(); }
    pin = ''; fails++; draw();
    const dd = $('.dots', lockEl); dd.classList.remove('shake'); void dd.offsetWidth; dd.classList.add('shake');
    if (fails >= 5) { waitUntil = Date.now() + 30000 * Math.min(4, fails - 4); msg.textContent = `여러 번 틀렸어요. ${Math.ceil((waitUntil - Date.now()) / 1000)}초 뒤에 다시 시도해 주세요.`; }
    else msg.textContent = `PIN이 맞지 않아요. (${fails}/5)`;
    setMeta('lockFail', { n: fails, until: waitUntil });
  };
  const onKey = e => { if (!lockEl || $('.scrim.center')) return; if (/^\d$/.test(e.key)) { e.preventDefault(); press(e.key); } else if (e.key === 'Backspace') { e.preventDefault(); press('back'); } };
  document.addEventListener('keydown', onKey, true);
  lockEl.addEventListener('click', async e => {
    const b = e.target.closest('[data-n]'); if (b) return press(b.dataset.n);
    if (e.target.closest('[data-forgot]')) {
      if (!await ask({ title: 'PIN을 잊었나요?', html: 'PIN은 되찾을 수 없어요. 계속하면 <b>이 폰의 모든 기록과 잠금 설정이 지워져요.</b><br>백업 파일이 있다면 지운 뒤에 다시 가져올 수 있어요.', ok: '모두 지우고 초기화', danger: true, word: '초기화' })) return;
      try { await replaceAll({}, true); } catch (err) { toast('초기화에 실패했어요.'); return; }
      for (const k of ['lock', 'lockFail', 'recent', 'createdAt', 'snoozeUntil', 'lastBackup']) await setMeta(k, null); closeAllSheets(); unlock(); render(); toast('초기화했어요.');
    }
  });
  $('[data-n="1"]', lockEl).focus();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (META.lock && hiddenAt && Date.now() > skipLockUntil && (Date.now() - hiddenAt) / 60000 >= (META.lock.after || 0)) showLock();
  skipLockUntil = 0;
  if (!sheets.length && !lockEl && lastRenderDay !== todayStr()) render(); // 날짜가 바뀌면 알림을 다시 계산
});

/* ---------- 샘플 기록 (둘러보기용, sample:true 표시) ---------- */
async function addSample() {
  await freshen();
  const t = todayStr(), d = n => C.addDays(t, n), ts = nowISO(), y = +t.slice(0, 4);
  const S = (o, i) => ({ ...o, sample: true, createdAt: ts, updatedAt: new Date(Date.now() - i * 60000).toISOString() });
  const P = [['김하늘', '친구', `1990-${d(9).slice(5)}`], ['이도윤', '직장', ''], ['박서연', '친구', ''], ['최민준', '가족', `1962-${d(40).slice(5)}`], ['정지우', '직장', ''], ['한유진', '지인', '']]
    .map(([name, relation, birthday], i) => S({ id: 's-p' + i, name, relation, birthday, memo: i === 0 ? '대학 동기. 아이 이름은 하준' : '' }, 50 + i));
  const ev = (i, n, p, kind, dir, amount, method = '현금', memo = '') => S({ id: 's-e' + i, date: d(n), personId: 's-p' + p, relation: P[p].relation, kind, direction: dir, amount, method, memo }, 20 + i);
  const E = [ev(0, 12, 1, '결혼', 'sent', 100000, '계좌', '토요일 12시 강남'), ev(1, -9, 0, '돌', 'sent', 100000), ev(2, -38, 2, '결혼', 'sent', 100000, '계좌'), ev(3, -75, 4, '부고', 'sent', 50000, '계좌'),
    ev(4, -120, 3, '생일', 'sent', 300000, '현금', '칠순'), ev(5, -160, 0, '결혼', 'received', 200000, '현금', '내 결혼식'), ev(6, -160, 1, '결혼', 'received', 100000), ev(7, -160, 2, '결혼', 'received', 100000),
    ev(8, -160, 4, '결혼', 'received', 50000), ev(9, -160, 5, '결혼', 'received', 50000), ev(10, -210, 5, '개업', 'sent', 50000, '선물', '화분'), ev(11, -400, 0, '결혼', 'sent', 150000, '계좌'), ev(12, -430, 1, '부고', 'sent', 50000)];
  const K = [S({ id: 's-c0', name: '샘플 플래티넘 카드', fee: 30000, renewMonth: (+t.slice(5, 7) % 12) + 1, memo: '주유·통신 할인' }, 10), S({ id: 's-c1', name: '샘플 체크카드', fee: 0, renewMonth: '', memo: '' }, 11), S({ id: 's-c2', name: '샘플 마일리지 카드', fee: 120000, renewMonth: ((+t.slice(5, 7) + 5) % 12) + 1, memo: '' }, 12)];
  const it = (i, name, n, price, category, store, w, as, card, memo = '') => S({ id: 's-i' + i, name, date: d(n), price, category, store, cardId: card != null ? 's-c' + card : '', cardName: card != null ? K[card].name : '', warrantyEnd: w == null ? '' : d(w), asContact: as, photos: [], memo }, 30 + i);
  const I = [it(0, '무선 청소기', -345, 589000, '가전', '온라인몰', 20, '1588-0000', 0, '모델 VC-2000'), it(1, '4도어 냉장고', -200, 1890000, '가전', '가전 매장', 530, '1588-0000', 2), it(2, '사무용 의자', -90, 320000, '가구', '온라인몰', 275, '', 0),
    it(3, '무선 이어폰', -30, 219000, '디지털', '공식 스토어', 335, '080-000-0000', 1), it(4, '겨울 코트', -12, 259000, '의류', '백화점', null, '', 0), it(5, '전기 주전자', -700, 45000, '가전', '마트', -335, '', null)];
  const M = [S({ id: 's-m0', date: d(-2), title: '부모님 선물 아이디어', body: '안마기는 이미 있음.\n건강검진권이나 여행 상품권이 좋을 듯.\n예산 30만원 안쪽', tags: ['선물', '가족'], personId: 's-p3', pinned: true }, 1),
    S({ id: 's-m1', date: d(-15), title: '이사 준비 체크', body: '인터넷 이전 신청\n도시가스 전출\n관리비 정산\n우편물 주소 변경', tags: ['할일'], personId: '', pinned: false }, 2),
    S({ id: 's-m2', date: d(-33), title: '', body: '하늘이네 집들이 때 디퓨저 반응 좋았음. 다음에도 향 계열로.', tags: ['선물'], personId: 's-p0', pinned: false }, 3)];
  // 같은 id의 내 기록(내 기록이 쓰고 있어 남겨 둔 샘플 사람 등)이 있으면 샘플로 덮어쓰지 않는다
  const mix = (st, arr) => { const mine = D[st].filter(r => !r.sample), ids = new Set(mine.map(r => r.id)); return [...mine, ...arr.filter(r => !ids.has(r.id))]; };
  const merged = { people: mix('people', P), events: mix('events', E), items: mix('items', I), cards: mix('cards', K), memos: mix('memos', M) };
  try { await replaceAll(merged); } catch (e) { toast('샘플을 넣지 못했어요.'); return; }
  render(); toast('샘플 기록을 넣었어요. 설정에서 한 번에 지울 수 있어요.');
}
async function delSample() {
  await freshen();
  const kept = {}; STORES.forEach(s => kept[s] = D[s].filter(r => !r.sample));
  // 내가 만든 기록이 샘플 사람·카드를 가리키면 그 샘플은 남긴다(기록이 깨지지 않게)
  const usedP = new Set([...kept.events, ...kept.memos].map(r => r.personId).filter(Boolean));
  kept.people.push(...D.people.filter(p => p.sample && usedP.has(p.id)).map(({ sample, ...p }) => p));
  try { await replaceAll(kept); } catch (e) { toast('지우지 못했어요.'); return; }
  render(); toast('샘플 기록을 지웠어요.');
}

/* ============================================================
   렌더
   ============================================================ */
let lastTab = '', lastRenderDay = '', updateReady = false;
const TITLES = { home: '라이프 기록', records: '기록', people: '사람', search: '검색', settings: '설정' };
function render() {
  const al = getAlerts(), due = backupDue(), n = al.length + (due ? 1 : 0);
  lastRenderDay = todayStr();
  $('#tabs').innerHTML = TABS.map(([k, label, icn]) => `<button type="button" data-act="tab" data-k="${k}"${k === ui.tab ? ' aria-current="page"' : ''}><span class="pill">${ic(icn)}</span>${label}${k === 'home' && n ? `<span class="dot"><span aria-hidden="true">${n > 99 ? '99+' : n}</span><span class="sr">챙길 일 ${n}건</span></span>` : ''}</button>`).join('');
  $('#title').textContent = TITLES[ui.tab];
  $('#acts').innerHTML = (ui.tab === 'home' ? `<button type="button" class="iconbtn" data-act="tab" data-k="search" aria-label="검색">${ic('search')}</button>` : '') + (META.lock && canCrypto() ? `<button type="button" class="iconbtn" data-act="lock-now" aria-label="지금 잠그기">${ic('lock')}</button>` : '');
  const hasSample = ui.tab === 'home' && STORES.some(s => D[s].some(r => r.sample));
  $('#banner').innerHTML =
    (storageProblem ? `<div class="banner danger" role="alert">${ic('alert')}<div>${esc(storageProblem)}</div></div>` : '')
    + (saveFailed ? `<div class="banner danger" role="alert">${ic('alert')}<div>마지막 저장에 실패했어요. 설정에서 백업을 내려받아 두세요.</div></div>` : '')
    + (updateReady ? `<div class="banner">${ic('spark')}<div><b>새 버전이 준비됐어요.</b><div class="btnrow"><button class="btn sm pri" data-act="reload">지금 적용</button></div></div></div>` : '')
    + (due ? `<div class="banner">${ic('down')}<div><b>${due.never ? '아직 백업한 적이 없어요.' : `마지막 백업이 ${due.days}일 전이에요.`}</b> 폰을 잃어버려도 기록이 남도록 백업해 두세요.<div class="btnrow"><button class="btn sm pri" data-act="backup-out">지금 백업</button><button class="btn sm ghost" data-act="snooze">일주일 뒤에</button></div></div></div>` : '')
    + (hasSample ? `<div class="banner" style="background:var(--surface-2)">${ic('info')}<div>지금 보이는 건 <b>샘플 기록</b>이에요.<div class="btnrow"><button class="btn sm" data-act="sample-del">샘플 지우기</button></div></div></div>` : '');
  const view = $('#view');
  view.innerHTML = { home: viewHome, records: viewRecords, people: viewPeople, search: viewSearch, settings: viewSettings }[ui.tab]();
  if (lastTab !== ui.tab) { view.classList.remove('view'); void view.offsetWidth; view.classList.add('view'); lastTab = ui.tab; }
  const fab = $('#fab'), fabType = ui.tab === 'people' ? 'person' : ui.tab === 'records' ? ui.seg : '';
  fab.hidden = !fabType || !D[REG[fabType || 'event'].store].length; // 비어 있을 때는 빈 화면의 큰 버튼이 대신한다
  if (fabType) fab.innerHTML = `${ic('plus')}${REG[fabType].label} 추가`;
  document.body.classList.toggle('has-fab', !fab.hidden);
  if (ui.tab === 'search') renderSearchResults();
  if (navigator.setAppBadge) { (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); } // 홈 화면 아이콘 배지
}

/* ============================================================
   동작 (data-act)
   ============================================================ */
function rememberSearch() {
  const q = ui.sq.trim(); if (q.length < 2) return;
  setMeta('recent', [q, ...(META.recent || []).filter(x => x !== q)].slice(0, 8));
}
Object.assign(actions, {
  tab: el => { ui.tab = el.dataset.k; render(); window.scrollTo(0, 0); if (ui.tab === 'settings' && navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(e => { storageEst = e; if (ui.tab === 'settings' && !sheets.length) render(); }).catch(() => {}); },
  seg: el => { ui.seg = el.dataset.k; render(); },
  'go-rec': el => { ui.tab = 'records'; ui.seg = el.dataset.k; render(); window.scrollTo(0, 0); },
  'ev-year': el => { ui.evYear = el.dataset.y; render(); },
  'ev-dir': el => { ui.evDir = el.dataset.v; render(); },
  'ev-stats': () => { ui.evStats = !ui.evStats; render(); },
  'it-year': el => { ui.itYear = el.dataset.y; render(); },
  'memo-tag': el => { ui.memoTag = el.dataset.tag; render(); },
  'p-rel': el => { ui.pRel = el.dataset.v; render(); },
  'p-sort': el => { ui.pSort = el.dataset.v; render(); },
  fab: () => openForm(ui.tab === 'people' ? 'person' : ui.seg),
  add: el => openForm(el.dataset.t, null, el.dataset.person ? { personId: el.dataset.person } : undefined),
  edit: el => openForm(el.dataset.t, el.dataset.id),
  item: el => itemSheet(el.dataset.id),
  person: el => personSheet(el.dataset.id),
  photo: el => { const i = D.items.find(x => x.id === el.dataset.id), p = i && C.itemPhotos(i)[+el.dataset.k]; if (p) openViewer(p); },
  hit: el => { if (ui.tab === 'search') rememberSearch(); const t = el.dataset.t; if (t === 'person') personSheet(el.dataset.id); else if (t === 'item') itemSheet(el.dataset.id); else openForm(t, el.dataset.id); },
  'sheet-close': () => closeSheet(),
  's-type': el => { const t = el.dataset.k, a = ui.sTypes; ui.sTypes = !t ? [] : a.includes(t) ? a.filter(x => x !== t) : [...a, t]; render(); },
  's-per': el => { const y = new Date().getFullYear(), p = el.dataset.p; ui.sCustom = p === 'custom'; if (p !== 'custom') { ui.sFrom = p === 'this' ? `${y}-01-01` : p === 'last' ? `${y - 1}-01-01` : ''; ui.sTo = p === 'this' ? `${y}-12-31` : p === 'last' ? `${y - 1}-12-31` : ''; } render(); },
  's-clear': () => { ui.sq = ''; render(); $('#sq').focus(); },
  's-fill': el => { ui.sq = el.dataset.q; render(); rememberSearch(); },
  's-recent-clear': () => { setMeta('recent', []); render(); },
  'backup-out': () => exportBackup(false),
  'backup-enc': () => exportBackup(true),
  'backup-in': () => pickFile($('#backup-file')),
  'csv-out': exportCSV,
  'fin-in': () => pickFile($('#fin-file')),
  snooze: () => { setMeta('snoozeUntil', C.addDays(todayStr(), 7)); render(); toast('일주일 뒤에 다시 알려드릴게요.'); },
  theme: el => { applyTheme(el.dataset.v); setMeta('theme', el.dataset.v); render(); },
  'lock-on': lockOn, 'lock-off': lockOff,
  'lock-after': el => { setMeta('lock', { ...META.lock, after: +el.dataset.v }); render(); },
  'lock-now': () => showLock(),
  install: async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch (e) { /* 무시 */ } installEvt = null; render(); },
  'sample-add': addSample,
  'sample-del': async () => { if (await ask({ title: '샘플 기록 지우기', html: '둘러보기용 예시 기록만 지워요. 직접 입력한 기록은 그대로 남아요.', ok: '샘플 지우기' })) delSample(); },
  wipe: async () => {
    if (!await ask({ title: '모든 기록 삭제', html: '경조사·물품·카드·메모·사람 기록이 <b>전부 지워지고 되돌릴 수 없어요.</b><br>먼저 백업 파일을 내려받으셨나요?', ok: '모두 삭제', danger: true, word: '삭제' })) return;
    try { await replaceAll({}, true); } catch (e) { toast('삭제에 실패했어요.'); return; }
    for (const k of ['recent', 'createdAt', 'snoozeUntil', 'lastBackup']) await setMeta(k, null);
    render(); toast('모두 삭제했어요.');
  },
  reload: () => location.reload()
});
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && actions[el.dataset.act]) actions[el.dataset.act](el, e);
});
let searchTimer;
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'sq') { ui.sq = t.value; clearTimeout(searchTimer); searchTimer = setTimeout(renderSearchResults, 90); }
  if (t.id === 'pq') { ui.pq = t.value; const box = $('#plist'); if (box) box.innerHTML = peopleRows(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'sq') { rememberSearch(); e.target.blur(); } });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'sfrom' || t.id === 'sto') { ui[t.id === 'sfrom' ? 'sFrom' : 'sTo'] = t.value; renderSearchResults(); }
  if (t.id === 'fin-file' && t.files[0]) { importFinance(t.files[0]); t.value = ''; }
  if (t.id === 'backup-file' && t.files[0]) { importBackup(t.files[0]); t.value = ''; }
});
addEventListener('scroll', () => $('.appbar').classList.toggle('scrolled', scrollY > 4), { passive: true });
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (ui.tab === 'settings' && !sheets.length) render(); });
window.addEventListener('appinstalled', () => { installEvt = null; if (ui.tab === 'settings' && !sheets.length) render(); });

/* ============================================================
   시작
   ============================================================ */
(async function init() {
  { const st = history.state || {}; for (let n = (st.sheet || 0) + (st.viewer ? 1 : 0) + (st.dialog || 0); n > 0; n--) goBack(); }
  await loadAll();
  if (META.theme) applyTheme(META.theme);
  // 바로가기·공유로 열린 경우: ?add=event|item|memo|card, ?tab=search&q=…, 다른 앱에서 공유한 글(?title&text&url) → 메모
  let pending = null;
  try {
    const qs = new URLSearchParams(location.search), add = qs.get('add'), shared = [qs.get('text'), qs.get('url')].filter(Boolean).join('\n');
    if (Object.hasOwn(TITLES, qs.get('tab') || '')) ui.tab = qs.get('tab');
    if (qs.get('q')) { ui.tab = 'search'; ui.sq = qs.get('q').slice(0, 200); }
    if (add && SEGS.includes(add)) pending = () => openForm(add);
    else if (shared || qs.get('title')) pending = () => openForm('memo', null, { title: (qs.get('title') || '').slice(0, 200), body: shared.slice(0, 20000) });
    if (location.search) history.replaceState(null, '', location.pathname);
  } catch (e) { /* 주소 해석 실패는 무시 */ }
  // 잠금을 먼저 건 다음에 화면을 그린다 (그리다 오류가 나도 잠금이 빠지지 않게)
  const locked = META.lock && canCrypto();
  if (locked) { afterUnlock = pending; showLock(); }
  try { render(); }
  catch (e) { ui.tab = 'settings'; storageProblem = '화면을 그리는 중 문제가 생겼어요. 설정에서 백업을 내려받은 뒤 기록을 확인해 주세요.'; try { render(); } catch (e2) { /* 설정 화면도 못 그리면 틀만 남긴다 */ } }
  if (locked) $$('.app,.tabbar,.fab').forEach(n => n.setAttribute('inert', ''));
  else if (pending) pending();

  // 다른 탭에서 바뀐 내용 반영 (작성 중인 폼이 있으면 건드리지 않는다)
  if (bc) bc.onmessage = async () => { if (!idb) return; if (sheets.some(s => s.dirty)) { stale = true; return; } // 작성 중이면 표시만 해 두고, 폼을 닫을 때 읽어 온다
    try { await readAll(); } catch (e) { return; } if (META.theme) applyTheme(META.theme); render(); if (!(scrimEl && $('#f', scrimEl))) refreshSheet(); }; // 열려 있는 입력 폼은 다시 그리지 않는다

  // 오프라인 사용 준비 (서비스 워커)
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => { swFail = '사용 불가'; });
    navigator.serviceWorker.ready.then(() => { swReady = true; if (ui.tab === 'settings' && !sheets.length) render(); }).catch(() => {});
    navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'life-updated') { updateReady = true; if (!sheets.length) render(); } });
    // 화면이 준비됐으니 새 버전이 있는지 물어본다 (오래 켜 둔 경우를 위해 다시 보일 때도, 최대 1시간에 한 번)
    let askedAt = 0;
    const askUpdate = () => { if (Date.now() - askedAt < 3600000 || !navigator.onLine) return; askedAt = Date.now(); navigator.serviceWorker.ready.then(reg => reg.active && reg.active.postMessage({ type: 'life-check' })).catch(() => {}); };
    askUpdate(); document.addEventListener('visibilitychange', () => { if (!document.hidden) askUpdate(); });
  } else swFail = '사용 불가';
})();
