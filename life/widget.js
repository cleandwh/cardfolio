'use strict';
/* 라이프 위젯 — 이 기기의 기록을 읽기 전용으로 열어 "챙길 일"을 보여 준다. 쓰기·전송 없음. */
(function () {
  const C = LifeCore, $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const qs = new URLSearchParams(location.search);
  const N = Math.min(12, Math.max(1, parseInt(qs.get('n'), 10) || 6)), MONEY = qs.get('money') !== '0';
  if (qs.get('bg') === '0') document.body.classList.add('clear');
  if (qs.get('theme') === 'light' || qs.get('theme') === 'dark') document.documentElement.dataset.theme = qs.get('theme');
  const IC = {
    warranty: '<path d="M12 3 5 5.5v6c0 4.3 2.9 7.6 7 9.5 4.1-1.9 7-5.2 7-9.5v-6z"/><path d="m9 12 2.2 2.2L15.2 10"/>',
    card: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 14.5h4"/>',
    event: '<rect x="3.5" y="9" width="17" height="11" rx="2"/><path d="M12 9v11M3.5 13.5h17"/><path d="M12 9c-1.5-4-6-4.5-6-1.8C6 9 9 9 12 9Zm0 0c1.5-4 6-4.5 6-1.8C18 9 15 9 12 9Z"/>',
    birthday: '<path d="M4 20.5h16v-7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2z"/><path d="M4 16c1.3 1 2.7 1 4 0s2.7-1 4 0 2.7 1 4 0 2.7-1 4 0M12 11.5V8"/>'
  };
  const today = () => C.fmtDate(new Date());
  const ymd = d => d ? `${+d.slice(5, 7)}.${+d.slice(8, 10)}` : '';
  const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  // 앱이 한 번도 열린 적 없으면 DB를 새로 만들지 않도록, 있는 경우에만 읽는다.
  async function load() {
    if (!window.indexedDB) throw new Error('no-idb');
    if (indexedDB.databases) { const dbs = await indexedDB.databases(); if (!dbs.some(d => d.name === 'life')) return null; }
    const db = await new Promise((res, rej) => { const rq = indexedDB.open('life'); rq.onupgradeneeded = () => { rq.transaction.abort(); }; rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); }).catch(() => null);
    if (!db) return null;
    try {
      const out = {}; for (const s of C.STORES) out[s] = await reqP(db.transaction(s).objectStore(s).getAll());
      const meta = {}; (await reqP(db.transaction('meta').objectStore('meta').getAll())).forEach(x => meta[x.k] = x.v);
      return { D: out, meta };
    } finally { db.close(); }
  }
  function line(a) {
    const dd = a.kind === 'card' ? (a.monthsAhead === 0 ? '이번 달' : '다음 달') : a.days === 0 ? '오늘' : 'D-' + a.days;
    const badge = `<span class="badge ${a.days <= 7 ? 'danger' : 'warn'}">${dd}</span>`;
    const money = v => MONEY && v ? ' · ' + C.won(v) + '원' : '';
    const t = a.kind === 'warranty' ? [`${a.title} 보증 만료`, `${ymd(a.date)}까지`] : a.kind === 'card' ? [`${a.title} 연회비`, `${a.month}월 갱신${money(a.fee)}`]
      : a.kind === 'event' ? [a.title, `${ymd(a.date)}${money(a.amount)}`] : [`${a.title} 님 생일`, ymd(a.date)];
    return `<li><span class="kic k-${a.kind === 'event' && a.direction === 'received' ? 'event recv' : a.kind}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[a.kind]}</svg></span><span class="tx"><b>${esc(t[0])}</b><span>${esc(t[1])}<i class="dd"> · ${dd}</i></span></span>${badge}</li>`;
  }
  async function draw() {
    const body = $('#body'), now = new Date();
    $('#when').textContent = `${now.getMonth() + 1}월 ${now.getDate()}일`;
    let r;
    try { r = await load(); } catch (e) { body.innerHTML = '<div class="msg"><b>기록을 읽을 수 없어요</b>브라우저 저장소 설정을 확인해 주세요.</div>'; return; }
    if (!r || !C.STORES.some(s => r.D[s].length)) { body.innerHTML = '<div class="msg"><b>아직 기록이 없어요</b>눌러서 첫 기록을 남겨 보세요.</div>'; return; }
    const t = today(), y = t.slice(0, 4), al = C.alerts(r.D, t);
    if (r.meta.lock) { // 잠금을 쓰는 사람은 위젯에 내용이 드러나면 안 된다
      body.innerHTML = `<div class="head"><div class="big">${al.length ? `챙길 일 <b>${al.length}건</b>` : '챙길 일이 없어요'}</div></div><div class="rest"><span>화면 잠금 사용 중 · 눌러서 열기</span></div>`; return;
    }
    const st = C.sumEvents(r.D.events, { from: `${y}-01-01`, to: `${y}-12-31`, today: t });
    body.innerHTML = `<div class="head"><div class="big">${al.length ? `챙길 일 <b>${al.length}건</b>` : '챙길 일이 없어요'}</div>
        ${MONEY ? `<div class="sum"><div><b>${C.amountShort(st.sent)}</b>올해 보냄</div><div><b>${C.amountShort(st.received)}</b>올해 받음</div></div>` : ''}</div>
      ${al.length ? `<ol>${al.slice(0, N).map(line).join('')}</ol>` : ''}
      <div class="rest"><span>${al.length > N ? `외 ${al.length - N}건` : al.length ? '보증·연회비·경조사·생일 알림' : '보증 만료·연회비·경조사·생일이 가까워지면 여기에 보여요'}</span></div>`;
    fit();
  }
  // 공간에 들어가는 만큼만 보여 준다(잘린 줄이 보이지 않게)
  function fit() {
    const ol = $('#body ol'); if (!ol) return;
    [...ol.children].forEach(li => { li.hidden = false; });
    for (let i = ol.children.length - 1; i > 0 && ol.scrollHeight > ol.clientHeight + 1; i--) ol.children[i].hidden = true;
  }
  draw();
  addEventListener('resize', fit);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
  if ('BroadcastChannel' in window) new BroadcastChannel('life').onmessage = draw; // 앱에서 기록이 바뀌면 바로 반영
  setInterval(draw, 30 * 60 * 1000); // 날짜가 바뀌어도 맞게
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
