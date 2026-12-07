'use strict';
/* ============================================================
   라이프 기록 — 화면 (홈 / 기록 / 사람 / 검색 / 설정)
   각 view 함수는 HTML 문자열을 돌려주고, 동작은 main.js의 actions(data-act)가 처리한다.
   ============================================================ */
const SEGS = ['event', 'item', 'card', 'memo'];
const TABS = [['home', '홈', 'home'], ['records', '기록', 'list'], ['people', '사람', 'people'], ['search', '검색', 'search'], ['settings', '설정', 'gear']];

const getAlerts = () => C.alerts(D, todayStr());
function backupDue() {
  if (!D.events.concat(D.items, D.cards, D.memos, D.people).some(r => !r.sample)) return null; // 샘플만 있을 때는 조르지 않는다
  if (META.snoozeUntil && META.snoozeUntil > todayStr()) return null;
  const d = dayDiff(META.lastBackup || META.createdAt || todayStr(), todayStr());
  return d >= 30 ? { days: d, never: !META.lastBackup } : null;
}

// 종류와 상관없이 한 줄로 보여주는 기록(검색 결과·최근 기록)
function recRow(r, toks) {
  const t = toks ? hilite(r.title, toks) : esc(r.title), s = toks ? hilite(r.sub, toks) : esc(r.sub);
  if (r.type === 'item') { const i = D.items.find(x => x.id === r.id); if (i) return itemRow(i, toks); }
  const lead = r.type === 'person' ? ava(r.title) : `<span class="kic k-${r.type}${r.type === 'event' && r.direction === 'received' ? ' recv' : ''}">${ic(r.type === 'event' ? (r.direction === 'received' ? 'in' : 'out') : KIND_IC[r.type])}</span>`;
  return `<button type="button" class="row" data-act="hit" data-t="${r.type}" data-id="${esc(r.id)}">${lead}<span class="main"><span class="t"><span>${t}</span></span><span class="s">${s}</span></span>
    <span class="end"><span class="badge">${TYPE_LABEL[r.type]}</span>${r.date ? `<span class="faint num" style="font-size:12px">${ymd(r.date)}</span>` : ''}</span></button>`;
}

/* ---------- 홈 ---------- */
function alertRow(a) {
  const dd = `<span class="badge ${a.days <= 7 ? 'danger' : 'warn'}">${a.kind === 'card' ? (a.monthsAhead === 0 ? '이번 달' : '다음 달') : ddayText(a.days)}</span>`;
  const row = (act, attrs, icon, cls, t, s) => `<button type="button" class="row" data-act="${act}" ${attrs}><span class="kic k-${cls}">${ic(icon)}</span><span class="main"><span class="t"><span>${t}</span></span><span class="s">${s}</span></span><span class="end">${dd}</span></button>`;
  if (a.kind === 'warranty') return row('item', `data-id="${esc(a.id)}"`, 'shield', 'warranty', `${esc(a.title)} 보증 만료`, `${ymd(a.date)}까지${a.sub ? ' · A/S ' + esc(a.sub) : ''}`);
  if (a.kind === 'card') return row('edit', `data-t="card" data-id="${esc(a.id)}"`, 'card', 'card', `${esc(a.title)} 연회비`, `${a.month}월 갱신${a.fee ? ' · ' + won(a.fee) + '원' : ''}`);
  if (a.kind === 'event') return row('edit', `data-t="event" data-id="${esc(a.id)}"`, 'gift', 'event' + (a.direction === 'received' ? ' recv' : ''), esc(a.title), `${ymd(a.date)}${a.amount ? ' · ' + (a.direction === 'received' ? '받을 ' : '보낼 ') + won(a.amount) + '원' : ''}`);
  return row('person', `data-id="${esc(a.id)}"`, 'cake', 'birthday', `${esc(a.title)} 님 생일`, md(a.date).replace('.', '월 ') + '일');
}
function monthChart(byMonth, year) {
  const mx = Math.max(1, ...byMonth.map(m => Math.max(m.sent, m.received))), cm = +todayStr().slice(5, 7), isNow = String(year) === yearOf(todayStr());
  return `<div class="mchart" role="img" aria-label="${year}년 월별 보낸 금액과 받은 금액">${byMonth.map(m => `<div class="col${isNow && m.month === cm ? ' now' : ''}"><div class="bars"><i class="${m.sent ? 'sent' : ''}" style="height:${m.sent ? Math.max(6, m.sent / mx * 100) : 0}%"></i><i class="${m.received ? 'recv' : ''}" style="height:${m.received ? Math.max(6, m.received / mx * 100) : 0}%"></i></div><span class="m">${m.month}</span></div>`).join('')}</div>`;
}
function viewHome() {
  const today = todayStr(), y = yearOf(today), al = getAlerts(), hr = new Date().getHours();
  const hello = hr < 5 ? '늦은 밤이에요' : hr < 11 ? '좋은 아침이에요' : hr < 17 ? '좋은 오후예요' : '좋은 저녁이에요';
  if (!hasData()) {
    return `<div class="hero"><div class="hello">${hello}</div><div class="big">경조사·물품·카드·메모를<br>내 폰 안에만 기록하세요</div><div class="meta"><span>서버 없이 동작하고, 인터넷이 없어도 열려요.</span></div></div>
      <div class="sec"><h2>첫 기록 남기기</h2></div>
      <div class="quick">${SEGS.map(k => `<button data-act="add" data-t="${k}"><span class="kic k-${k}">${ic(KIND_IC[k])}</span>${REG[k].label}</button>`).join('')}</div>
      <div class="card" style="margin-top:16px"><h3 style="font-size:15px">어떤 앱인지 먼저 보고 싶다면</h3><p class="muted" style="font-size:13px;margin-top:4px">가짜 기록 몇 개를 넣어 화면을 둘러볼 수 있어요. 나중에 설정에서 한 번에 지울 수 있어요.</p>
        <button class="btn tonal block" style="margin-top:12px" data-act="sample-add">${ic('spark', 'sm')}샘플로 둘러보기</button></div>
      <div class="list" style="margin-top:16px">
        <div class="kv"><span class="k">${ic('gift', 'sm')} 경조사<small>사람별로 주고받은 금액과 차액이 자동으로 계산돼요.</small></span></div>
        <div class="kv"><span class="k">${ic('shield', 'sm')} 보증·연회비 알림<small>보증 만료 30일 전, 연회비 갱신 전에 홈에서 알려드려요.</small></span></div>
        <div class="kv"><span class="k">${ic('search', 'sm')} 한 번에 검색<small>"작년에 김철수에게 얼마 했어?"처럼 물어도 답을 계산해 드려요.</small></span></div>
      </div>`;
  }
  const st = C.eventStats(D, { from: `${y}-01-01`, to: `${y}-12-31`, today, year: y }), t = st.total;
  const recent = C.recentActivity(D, 5);
  const sp = C.itemSpend(D.items, { from: `${y}-01-01`, to: `${y}-12-31` });
  return `<div class="hero"><div class="hello">${hello} · ${+today.slice(5, 7)}월 ${+today.slice(8)}일</div>
      <div class="big">${al.length ? `챙길 일이 ${al.length}건 있어요` : '오늘은 챙길 일이 없어요'}</div>
      <div class="meta"><div><b>${C.amountShort(t.sent)}</b><span>올해 보냄</span></div><div><b>${C.amountShort(t.received)}</b><span>올해 받음</span></div><div><b>${C.amountShort(sp.total)}</b><span>올해 물품</span></div></div></div>
    ${al.length ? `<div class="sec"><h2>챙길 일</h2></div><div class="list">${al.map(alertRow).join('')}</div>` : ''}
    <div class="sec"><h2>빠른 추가</h2></div>
    <div class="quick">${SEGS.map(k => `<button data-act="add" data-t="${k}"><span class="kic k-${k}">${ic(KIND_IC[k])}</span>${REG[k].label}</button>`).join('')}</div>
    <div class="sec"><h2>${y}년 경조사</h2><button class="more" data-act="go-rec" data-k="event">전체 보기</button></div>
    <div class="card"><div class="kpis">
      <div class="kpi"><div class="k"><i class="swatch sent"></i>보낸 금액</div><div class="v">${won(t.sent)}<small>원</small></div><div class="d">${t.countSent}건</div></div>
      <div class="kpi"><div class="k"><i class="swatch recv"></i>받은 금액</div><div class="v">${won(t.received)}<small>원</small></div><div class="d">${t.countReceived}건</div></div></div>
      ${t.count ? monthChart(st.byMonth, y) : `<p class="note" style="margin-top:12px">올해 기록이 아직 없어요.</p>`}</div>
    ${recent.length ? `<div class="sec"><h2>최근 기록</h2></div><div class="list">${recent.map(r => recRow(r)).join('')}</div>` : ''}`;
}

/* ---------- 기록 ---------- */
function viewRecords() {
  return `<div class="seg" role="tablist" aria-label="기록 종류">${SEGS.map(k => `<button role="tab" aria-selected="${k === ui.seg}" data-act="seg" data-k="${k}" aria-pressed="${k === ui.seg}">${REG[k].label}</button>`).join('')}</div>
    <div style="margin-top:14px">${REG[ui.seg].list()}</div>`;
}

/* ---------- 사람 ---------- */
function peopleRows() {
  const today = todayStr();
  let ps = D.people.filter(p => (!ui.pRel || (p.relation || '미지정') === ui.pRel) && C.matchText(p.name, ui.pq)).map(p => ({ p, s: C.personInsight(D, p.id, today) }));
  if (ui.pSort === 'name') ps.sort((a, b) => a.p.name.localeCompare(b.p.name, 'ko'));
  else if (ui.pSort === 'balance') ps.sort((a, b) => Math.abs(b.s.totals.balance) - Math.abs(a.s.totals.balance) || a.p.name.localeCompare(b.p.name, 'ko'));
  else ps.sort((a, b) => ((b.s.last && b.s.last.date) || '').localeCompare((a.s.last && a.s.last.date) || '') || a.p.name.localeCompare(b.p.name, 'ko'));
  if (!ps.length) return '<div class="empty"><p>조건에 맞는 사람이 없어요.</p></div>';
  return `<div class="list">${ps.map(({ p, s }) => {
    const b = s.totals.balance;
    return `<button type="button" class="row" data-act="person" data-id="${esc(p.id)}">${ava(p.name)}<span class="main"><span class="t"><span>${hilite(p.name, ui.pq.trim() ? [ui.pq.trim()] : [])}</span></span>
      <span class="s">${esc(p.relation || '관계 미지정')}${s.last ? ` · 최근 ${ymd(s.last.date)}` : ''}${p.birthday ? ` · 생일 ${md(p.birthday)}` : ''}</span></span>
      <span class="end">${s.count ? `<span class="amt ${b > 0 ? 'recv' : b < 0 ? 'sent' : ''}" style="font-size:13px">${b === 0 ? '±0' : (b > 0 ? '+' : '−') + C.amountShort(Math.abs(b))}</span><span class="faint" style="font-size:11px">${s.count}건</span>` : '<span class="faint" style="font-size:12px">기록 없음</span>'}</span></button>`;
  }).join('')}</div><p class="note">오른쪽 숫자는 받은 금액 − 보낸 금액이에요. <span class="pos">+</span>면 내가 더 받았고 <span class="neg">−</span>면 내가 더 보냈어요.</p>`;
}
function viewPeople() {
  if (!D.people.length) return emptyState('people', '등록된 사람이 없어요', '경조사를 입력하면서 사람을 함께 추가할 수 있어요.<br>생일을 적어 두면 14일 전에 알려드려요.', 'person', '사람 추가');
  const rels = [...new Set(D.people.map(p => p.relation || '미지정'))];
  if (!rels.includes(ui.pRel)) ui.pRel = '';
  return `<div class="searchbox"><span class="lead">${ic('search')}</span><input id="pq" type="search" placeholder="이름 또는 초성 (예: ㄱㅊㅅ)" value="${esc(ui.pq)}" autocomplete="off" aria-label="사람 검색"></div>
    <div class="chips" style="margin-top:10px"><button class="chip" data-act="p-rel" data-v="" aria-pressed="${!ui.pRel}">전체 <span class="n">${D.people.length}</span></button>${rels.map(r => `<button class="chip" data-act="p-rel" data-v="${esc(r)}" aria-pressed="${ui.pRel === r}">${esc(r)}</button>`).join('')}</div>
    <div class="seg" style="margin:10px 0 12px" role="group" aria-label="정렬">${[['recent', '최근 순'], ['name', '이름 순'], ['balance', '차액 큰 순']].map(([v, l]) => `<button data-act="p-sort" data-v="${v}" aria-pressed="${ui.pSort === v}">${l}</button>`).join('')}</div>
    <div id="plist">${peopleRows()}</div>`;
}
function personSheet(id) {
  pushSheet(() => {
    const p = personOf(id); if (!p) return null;
    const s = C.personInsight(D, id, todayStr()), t = s.totals;
    const evs = D.events.filter(e => e.personId === id).sort((a, b) => b.date.localeCompare(a.date));
    const memos = D.memos.filter(m => m.personId === id).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return {
      title: '사람',
      body: `<div class="phead">${ava(p.name, 'lg')}<div style="min-width:0"><div class="nm">${esc(p.name)}</div><div class="muted" style="font-size:13px">${esc(p.relation || '관계 미지정')}${p.birthday ? ` · 생일 ${md(p.birthday).replace('.', '월 ')}일` : ''}</div></div></div>
        ${p.memo ? `<div class="card tone" style="white-space:pre-wrap;font-size:14px;margin-bottom:8px">${esc(p.memo)}</div>` : ''}
        <div class="card"><div class="kpis">
          <div class="kpi"><div class="k"><i class="swatch sent"></i>보낸 금액</div><div class="v">${won(t.sent)}<small>원</small></div><div class="d">${t.countSent}건</div></div>
          <div class="kpi"><div class="k"><i class="swatch recv"></i>받은 금액</div><div class="v">${won(t.received)}<small>원</small></div><div class="d">${t.countReceived}건</div></div></div>
          <div class="balance"><span>${s.count ? balanceText(t.balance) : '아직 주고받은 기록이 없어요'}</span></div></div>
        <div class="sec"><h2>경조사 기록</h2><span class="faint" style="font-size:12px">${evs.length}건</span></div>
        ${evs.length ? `<div class="list">${evs.map(e => eventRow(e, { noName: true, fullDate: true })).join('')}</div>` : '<p class="note">기록이 없어요. 아래 버튼으로 추가해 보세요.</p>'}
        ${memos.length ? `<div class="sec"><h2>관련 메모</h2></div>${memos.map(m => memoCard(m)).join('')}` : ''}`,
      footer: `<button type="button" class="btn" data-act="edit" data-t="person" data-id="${esc(id)}" aria-label="사람 정보 수정">${ic('edit', 'sm')}</button><button type="button" class="btn" data-act="add" data-t="memo" data-person="${esc(id)}">${ic('note', 'sm')}메모</button><button type="button" class="btn pri" data-act="add" data-t="event" data-person="${esc(id)}">${ic('plus', 'sm')}경조사</button>`
    };
  });
}

/* ---------- 검색 ---------- */
const STYPE = ['event', 'item', 'card', 'memo', 'person'];
const periodPreset = () => {
  const y = new Date().getFullYear();
  if (!ui.sFrom && !ui.sTo) return 'all';
  if (ui.sFrom === `${y}-01-01` && ui.sTo === `${y}-12-31`) return 'this';
  if (ui.sFrom === `${y - 1}-01-01` && ui.sTo === `${y - 1}-12-31`) return 'last';
  return 'custom';
};
function viewSearch() {
  const per = ui.sCustom ? 'custom' : periodPreset();
  return `<div class="searchbox"><span class="lead">${ic('search')}</span><input id="sq" type="search" placeholder="이름, 품명, 메모… 또는 질문" value="${esc(ui.sq)}" autocomplete="off" enterkeyhint="search" aria-label="통합 검색">
      <button type="button" class="iconbtn clear" data-act="s-clear" aria-label="검색어 지우기"${ui.sq ? '' : ' hidden'}>${ic('x', 'sm')}</button></div>
    <div class="chips" style="margin-top:10px" role="group" aria-label="종류"><button class="chip" data-act="s-type" data-k="" aria-pressed="${!ui.sTypes.length}">전체</button>${STYPE.map(k => `<button class="chip" data-act="s-type" data-k="${k}" aria-pressed="${ui.sTypes.includes(k)}">${TYPE_LABEL[k]}</button>`).join('')}</div>
    <div class="chips" style="margin-top:8px" role="group" aria-label="기간">${[['all', '전체 기간'], ['this', '올해'], ['last', '작년'], ['custom', '직접 지정']].map(([v, l]) => `<button class="chip" data-act="s-per" data-p="${v}" aria-pressed="${per === v}">${l}</button>`).join('')}</div>
    ${per === 'custom' ? `<div class="grid2">${field('sfrom', '시작일', `<input type="date" id="sfrom" value="${esc(ui.sFrom)}">`)}${field('sto', '종료일', `<input type="date" id="sto" value="${esc(ui.sTo)}">`)}</div>` : ''}
    <div id="sres"></div>`;
}
function renderSearchResults() {
  const box = $('#sres'); if (!box) return;
  const q = ui.sq.trim(), hasFilter = q || ui.sTypes.length || ui.sFrom || ui.sTo;
  const clr = $('[data-act="s-clear"]'); if (clr) clr.hidden = !ui.sq;
  if (!hasFilter) {
    const rec = (META.recent || []).slice(0, 6), p = D.people[0];
    const ex = [p ? `작년에 ${p.name}에게 얼마 했어?` : '', '올해 결혼 축의금 합계', '올해 산 물품', '보증'].filter(Boolean);
    box.innerHTML = (rec.length ? `<div class="sec"><h2>최근 검색</h2><button class="more" data-act="s-recent-clear">지우기</button></div><div class="chips wrap">${rec.map(r => `<button class="chip sm" data-act="s-fill" data-q="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : '')
      + `<div class="sec"><h2>이렇게 찾아보세요</h2></div><div class="chips wrap">${ex.map(r => `<button class="chip sm" data-act="s-fill" data-q="${esc(r)}">${esc(r)}</button>`).join('')}</div>
      <p class="note" style="margin-top:14px">이름은 초성만 쳐도 찾아요(ㄱㅊㅅ). 질문처럼 쓰면 기간·사람을 알아듣고 합계를 계산해 드려요. 계산은 모두 이 폰 안에서 이뤄져요.</p>`;
    return;
  }
  const toks = C.norm(q).split(/\s+/).filter(Boolean);
  let res = C.searchRecords(D, { q, types: ui.sTypes, from: ui.sFrom, to: ui.sTo });
  // 질문형 검색: 기간·사람·종류를 알아듣고 합계를 계산해 답한다 (LLM 없이 규칙만으로)
  let ans = null, evidence = false;
  if (q.length >= 2) {
    const ctx = C.buildContext(D, q, { today: todayStr(), limit: 20 }), f = ctx.filters;
    if (f.people.length || f.period || f.kinds.length || (f.types.length && /얼마|합계|총|몇/.test(q))) {
      ans = C.quickAnswer(ctx);
      if (ans && !res.length) { res = ctx.records.filter(r => !ui.sTypes.length || ui.sTypes.includes(r.type)); evidence = true; }
    }
  }
  const ansHtml = ans ? `<div class="answer"><div class="ah">${ic('spark', 'sm')}${esc(ans.title)}</div>${ans.lines.map(l => `<p>${esc(l)}</p>`).join('')}<div class="af">아래 기록을 바탕으로 이 폰에서 계산했어요.</div></div>` : '';
  if (!res.length) { box.innerHTML = ansHtml + `<div class="empty"><div class="art">${ic('search')}</div><h3>찾는 기록이 없어요</h3><p>다른 낱말로 찾아보거나 종류·기간 조건을 풀어 보세요.</p></div>`; return; }
  const evs = res.filter(r => r.type === 'event' && r.date <= todayStr());
  const sum = !ans && evs.length > 1 ? (() => { const t = C.sumEvents(D.events.filter(e => evs.some(r => r.id === e.id))); return `<div class="card tone" style="margin-top:12px;font-size:13px">찾은 경조사 ${t.count}건 · 보냄 <b class="num">${won(t.sent)}원</b> · 받음 <b class="num">${won(t.received)}원</b></div>`; })() : '';
  box.innerHTML = `${ansHtml}${sum}<div class="sec"><h2>${evidence ? '근거 기록' : '검색 결과'} ${res.length}건</h2>${res.length > 100 ? '<span class="faint" style="font-size:12px">상위 100건</span>' : ''}</div>
    <div class="list">${res.slice(0, 100).map(r => r.type === 'memo' ? memoRow(r, toks) : recRow(r, evidence ? [] : toks)).join('')}</div>`;
}
const memoRow = (r, toks) => recRow(r, toks);

/* ---------- 설정 ---------- */
let installEvt = null, swReady = false, swFail = '', storageEst = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const fmtBytes = b => b >= 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(b / 1024)) + 'KB';
const canCrypto = () => !!(window.crypto && crypto.subtle);
const LOCK_AFTER = [[0, '바로'], [1, '1분 뒤'], [5, '5분 뒤']];
function viewSettings() {
  const due = backupDue(), theme = META.theme || 'auto', lock = META.lock;
  const last = META.lastBackup ? `${ymd(META.lastBackup)} · ${dayDiff(META.lastBackup, todayStr())}일 전` : '아직 없음';
  const sampleN = STORES.reduce((n, s) => n + D[s].filter(r => r.sample).length, 0);
  const act = (a, icon, t, s, extra = '') => `<button type="button" class="row" data-act="${a}" ${extra}><span class="kic">${ic(icon)}</span><span class="main"><span class="t"><span>${t}</span></span>${s ? `<small>${s}</small>` : ''}</span>${ic('chev', 'sm chev')}</button>`;
  return `<div class="sec" style="margin-top:8px"><h2>백업</h2></div>
    <div class="list">
      <div class="kv"><span class="k">마지막 백업<small>폰을 바꾸거나 브라우저 데이터를 지우면 기록이 사라져요. 한 달에 한 번 백업해 주세요.</small></span><span class="v${due ? ' neg' : ''}">${last}</span></div>
      ${act('backup-out', 'down', '백업 파일 내려받기', '모든 기록과 사진을 파일 하나로 저장해요.')}
      ${canCrypto() ? act('backup-enc', 'lock', '암호를 걸어 내려받기', '암호를 모르면 열 수 없는 파일로 저장해요.') : ''}
      ${act('backup-in', 'up', '백업 파일에서 가져오기', '합치기 또는 덮어쓰기를 고를 수 있어요.')}
      ${act('csv-out', 'file', '엑셀용 파일로 내보내기', '경조사·물품 목록을 CSV로 저장해요.')}
    </div>
    <p class="note">백업 파일에는 개인 정보가 들어 있어요. 공개된 곳에 올리지 마세요.</p>

    <div class="sec"><h2>화면</h2></div>
    <div class="card"><div class="seg" role="group" aria-label="테마">${[['auto', '시스템 설정'], ['light', '밝게'], ['dark', '어둡게']].map(([v, l]) => `<button data-act="theme" data-v="${v}" aria-pressed="${theme === v}">${l}</button>`).join('')}</div></div>

    ${canCrypto() ? `<div class="sec"><h2>잠금</h2></div>
    <div class="list">
      ${act(lock ? 'lock-off' : 'lock-on', 'lock', lock ? '화면 잠금 끄기' : '화면 잠금 켜기', lock ? '지금은 앱을 열 때 PIN을 물어봐요.' : '앱을 열 때 4자리 PIN을 물어봐요.')}
      ${lock ? `<div class="kv"><span class="k">다시 잠그는 시점<small>다른 앱으로 나갔다가 돌아올 때</small></span><span class="v"><span class="seg" role="group" aria-label="다시 잠그는 시점">${LOCK_AFTER.map(([v, l]) => `<button data-act="lock-after" data-v="${v}" aria-pressed="${(lock.after || 0) === v}" style="min-height:32px;padding:0 9px">${l}</button>`).join('')}</span></span></div>` : ''}
    </div><p class="note">화면 잠금은 폰을 잠깐 남에게 보여줄 때 가리는 용도예요. 저장된 데이터 자체를 암호화하지는 않아요.</p>` : ''}

    <div class="sec"><h2>가져오기</h2></div>
    <div class="list">${act('fin-in', 'card', '재무 대시보드에서 카드 가져오기', '재무 대시보드 백업 파일의 결제수단을 카드 후보로 보여줘요.')}</div>

    <div class="sec"><h2>앱</h2></div>
    <div class="list">
      <div class="kv"><span class="k">오프라인 사용<small>인터넷이 없어도 앱이 열려요.</small></span><span class="v">${swReady ? '<span class="badge ok">준비됨</span>' : swFail ? `<span class="badge">${esc(swFail)}</span>` : '<span class="badge warn">준비 중</span>'}</span></div>
      <div class="kv"><span class="k">홈 화면 설치<small>${isStandalone() ? '앱으로 실행 중이에요.' : 'Chrome 메뉴(⋮) → 홈 화면에 추가를 누르면 앱처럼 쓸 수 있어요.'}</small></span><span class="v">${isStandalone() ? '<span class="badge ok">설치됨</span>' : installEvt ? '<button class="btn tonal sm" data-act="install">설치</button>' : '<span class="badge">아직</span>'}</span></div>
      <a class="row" href="widget.html" style="text-decoration:none;color:inherit"><span class="kic">${ic('box')}</span><span class="main"><span class="t"><span>챙길 일 위젯</span></span><small>챙길 일만 크게 보여 주는 화면이에요. 열어서 Chrome 메뉴 → 홈 화면에 추가를 누르면 바로가기가 생겨요.</small></span>${ic('chev', 'sm chev')}</a>
      <div class="kv"><span class="k">저장 공간<small>${persisted === true ? '브라우저가 임의로 지우지 않도록 보호되고 있어요.' : '사진이 많을수록 늘어나요.'}</small></span><span class="v">${storageEst ? fmtBytes(storageEst.usage || 0) : '—'}</span></div>
      <div class="kv"><span class="k">버전</span><span class="v">${APP_VERSION}</span></div>
    </div>

    <div class="sec"><h2>데이터</h2></div>
    <div class="list">
      <div class="kv"><span class="k">기록 현황</span><span class="v" style="font-weight:500;font-size:13px">${STORES.map(k => `${STORE_LABEL[k]} ${D[k].length}`).join(' · ')}</span></div>
      ${sampleN ? act('sample-del', 'trash', '샘플 기록만 지우기', `둘러보기용 가짜 기록 ${sampleN}건을 지워요. 직접 입력한 기록은 그대로예요.`) : act('sample-add', 'spark', '샘플 기록 넣기', '화면을 둘러볼 수 있게 가짜 기록을 넣어요.')}
      <button type="button" class="row" data-act="wipe"><span class="kic" style="background:var(--danger-soft);color:var(--danger)">${ic('trash')}</span><span class="main"><span class="t" style="color:var(--danger)"><span>모든 기록 삭제</span></span><small>이 폰에 저장된 기록을 전부 지워요. 되돌릴 수 없어요.</small></span></button>
    </div>
    <p class="note">모든 기록은 이 폰의 브라우저 안(IndexedDB)에만 저장돼요. 서버로 전송되는 데이터는 없어요.</p>`;
}
