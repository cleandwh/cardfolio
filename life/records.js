'use strict';
/* ============================================================
   라이프 기록 — 기록 종류별 목록·폼
   REG[종류] = { label, store, list(), form(old, preset), wire(), collect() → {rec}|{errors}, ... }
   종류를 추가하려면 REG에 한 덩어리를 더하고 views.js의 SEGS에 이름을 넣는다.
   ============================================================ */
const REG = {};
const ui = { tab: 'home', seg: 'event', evYear: '', evDir: '', evStats: false, itYear: '', memoTag: '', pq: '', pRel: '', pSort: 'recent', sq: '', sTypes: [], sFrom: '', sTo: '' };

/* ---------- 폼 공통 부품 ---------- */
// 둘 중 하나 고르기(세그먼트). 값은 숨은 input에 들어간다.
const segInput = (name, opts, val) => `<input type="hidden" name="${name}" value="${esc(val)}"><div class="seg" role="group" data-seg-for="${name}">${opts.map(([v, l]) => `<button type="button" data-seg-v="${esc(v)}" aria-pressed="${v === val}">${l}</button>`).join('')}</div>`;
// 칩으로 값 고르기. data-chip-for의 input 값을 바꾼다. mode: set(덮어쓰기) | toggle(태그처럼 넣고 빼기)
const chipSet = (forName, values, o = {}) => `<div class="chips ${o.grid ? 'grid4' : 'wrap'}" style="margin-top:8px" data-chip-for="${forName}" data-mode="${o.mode || 'set'}">${values.map(v => { const [val, lab] = Array.isArray(v) ? v : [v, v]; return `<button type="button" class="chip sm" data-chip-v="${esc(val)}">${esc(lab)}</button>`; }).join('')}</div>`;
document.addEventListener('click', e => {
  const sb = e.target.closest('[data-seg-v]');
  if (sb) {
    const g = sb.closest('[data-seg-for]'), form = sb.closest('form'), inp = form && form.elements[g.dataset.segFor];
    $$('[data-seg-v]', g).forEach(b => b.setAttribute('aria-pressed', b === sb));
    if (inp) { inp.value = sb.dataset.segV; inp.dispatchEvent(new Event('change', { bubbles: true })); }
    return;
  }
  const cb = e.target.closest('[data-chip-v]');
  if (cb) {
    const g = cb.closest('[data-chip-for]'), form = cb.closest('form'), inp = form && form.elements[g.dataset.chipFor]; if (!inp) return;
    const v = cb.dataset.chipV;
    if (g.dataset.mode === 'toggle') { const cur = parseTags(inp.value); inp.value = (cur.includes(v) ? cur.filter(t => t !== v) : [...cur, v]).map(t => '#' + t).join(' '); }
    else if (g.dataset.mode === 'date') { const base = form.elements[g.dataset.base]; const d = C.isDate(base && base.value) ? base.value : todayStr(), y = +d.slice(0, 4) + +v, m = +d.slice(5, 7), last = new Date(Date.UTC(y, m, 0)).getUTCDate(); inp.value = `${y}-${d.slice(5, 7)}-${String(Math.min(+d.slice(8, 10), last)).padStart(2, '0')}`; } // 2월 29일 +1년 → 2월 28일
    else inp.value = v;
    inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
  }
});

/* ---------- 사람 고르기 (이름·초성 검색, 없으면 그 자리에서 새로 추가) ---------- */
const comboHtml = (personId, newName = '') => `<div class="combo" data-combo><input type="hidden" name="personId" value="${esc(personId || '')}"><input type="hidden" name="newName" value="${esc(newName)}"><div data-slot></div></div>`;
function wireCombo(root, o = {}) {
  const box = $('[data-combo]', root), slot = $('[data-slot]', box), hid = $('[name=personId]', box), hnew = $('[name=newName]', box);
  const lastUse = id => D.events.reduce((m, e) => e.personId === id && e.date > m ? e.date : m, '');
  const changed = () => { box.dispatchEvent(new Event('change', { bubbles: true })); if (o.onChange) o.onChange({ id: hid.value, newName: hnew.value }); };
  function draw(focus) {
    const p = personOf(hid.value);
    if (p || hnew.value) {
      const name = p ? p.name : hnew.value;
      slot.innerHTML = `<div class="picked">${ava(name)}<b>${esc(name)}</b>${p ? (p.relation ? `<span class="badge">${esc(p.relation)}</span>` : '') : '<span class="badge brand">새 사람</span>'}<button type="button" class="iconbtn" data-x aria-label="사람 다시 고르기">${ic('x', 'sm')}</button></div>`;
      $('[data-x]', slot).addEventListener('click', () => { hid.value = ''; hnew.value = ''; draw(true); changed(); });
      return;
    }
    slot.innerHTML = `<input class="input" data-q placeholder="${esc(o.placeholder || '이름 또는 초성(ㄱㅊㅅ)으로 찾기')}" autocomplete="off" enterkeyhint="done" aria-label="사람 찾기"><div class="opts" hidden></div>`;
    const q = $('[data-q]', slot), opts = $('.opts', slot);
    const list = () => {
      const t = q.value.trim();
      let ps = D.people.filter(p => C.matchText(p.name, t));
      ps = t ? ps.sort((a, b) => (b.name.startsWith(t) - a.name.startsWith(t)) || a.name.localeCompare(b.name, 'ko')) : ps.sort((a, b) => lastUse(b.id).localeCompare(lastUse(a.id)) || a.name.localeCompare(b.name, 'ko'));
      const exact = D.people.some(p => p.name === t);
      const html = ps.slice(0, t ? 5 : 3).map(p => `<button type="button" class="opt" data-id="${esc(p.id)}">${ava(p.name)}<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</span>${p.relation ? `<span class="badge">${esc(p.relation)}</span>` : ''}</button>`).join('')
        + (o.allowNew !== false && t && !exact ? `<button type="button" class="opt new" data-new="${esc(t)}">${ic('plus', 'sm')}<span>'${esc(t)}' 새 사람으로 추가</span></button>` : '');
      opts.innerHTML = html; opts.hidden = !html;
    };
    const pick = b => { if (!b) return; if (b.dataset.id) { hid.value = b.dataset.id; hnew.value = ''; } else { hnew.value = b.dataset.new; hid.value = ''; } draw(); changed(); };
    q.addEventListener('input', list); q.addEventListener('focus', list);
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); pick($('.opt', opts)); } });
    // 글자만 치고 다른 칸으로 넘어가도 입력한 이름이 사라지지 않게: 정확히 같은 이름이면 그 사람, 아니면 새 사람
    q.addEventListener('blur', () => setTimeout(() => {
      if (!document.contains(q) || hid.value || hnew.value) return;
      const t = q.value.trim(); if (!t) { opts.hidden = true; return; }
      const same = D.people.find(p => p.name === t);
      if (same) hid.value = same.id; else if (o.allowNew !== false) hnew.value = t; else return;
      draw(); changed();
    }, 180));
    opts.addEventListener('mousedown', e => e.preventDefault()); // 고르는 동안 입력칸 blur 방지
    opts.addEventListener('click', e => pick(e.target.closest('.opt')));
    if (focus) q.focus();
  }
  draw();
  return { focus: () => { const q = $('[data-q]', slot); if (q) q.focus(); } };
}
const balanceText = b => b === 0 ? '주고받은 금액이 같아요' : b > 0 ? `<span class="pos">받은 게 <b>${won(b)}원</b> 더 많아요</span>` : `<span class="neg">보낸 게 <b>${won(-b)}원</b> 더 많아요</span>`;
// "이번엔 얼마 해야 하지?"의 근거: 이 사람과 주고받은 최근 기록
function insightHtml(personId) {
  const s = C.personInsight(D, personId, todayStr());
  if (!s.count) return `<div class="hint"><div class="hh">${ic('spark', 'sm')}이 사람과의 기록</div>아직 주고받은 기록이 없어요.</div>`;
  const line = (e, lab) => e ? `<div>${lab}: ${ymd(e.date)} ${esc(e.kind)} <b>${won(e.amount)}원</b></div>` : '';
  return `<div class="hint"><div class="hh">${ic('spark', 'sm')}이 사람과의 기록</div>${line(s.lastReceived, '최근 받음')}${line(s.lastSent, '최근 보냄')}<div class="muted">합계 · 보냄 ${won(s.totals.sent)}원 / 받음 ${won(s.totals.received)}원</div></div>`;
}

/* ============================================================
   경조사
   ============================================================ */
const AMOUNT_CHIPS = [[30000, '3만'], [50000, '5만'], [70000, '7만'], [100000, '10만'], [200000, '20만'], [300000, '30만'], [500000, '50만'], [1000000, '100만']];
function eventRow(e, o = {}) {
  const fut = e.date > todayStr(), rcv = e.direction === 'received', name = personName(e.personId) || '(삭제된 사람)';
  return `<button type="button" class="row" data-act="edit" data-t="event" data-id="${esc(e.id)}"><span class="kic k-event${rcv ? ' recv' : ''}">${ic(rcv ? 'in' : 'out')}</span>
    <span class="main"><span class="t"><span>${o.noName ? esc(e.kind) : `${esc(name)} · ${esc(e.kind)}`}</span>${fut ? '<span class="badge warn">예정</span>' : ''}</span>
    <span class="s">${o.fullDate ? ymd(e.date) : md(e.date)}${e.relation && !o.noName ? ' · ' + esc(e.relation) : ''}${e.method ? ' · ' + esc(e.method) : ''}${e.memo ? ' · ' + esc(e.memo.split('\n')[0]) : ''}</span></span>
    <span class="end"><span class="amt ${rcv ? 'recv' : 'sent'}"><span class="sr">${rcv ? '받음' : '보냄'} </span>${num(e.amount) ? (rcv ? '+' : '−') : ''}${won(e.amount)}</span></span></button>`;
}
const dualBar = (x, max) => `<div class="hbar"><div class="top"><span>${esc(x.name || x.key)} <span class="faint">${x.count}건</span></span><span class="num muted">${x.sent ? '보냄 ' + C.amountShort(x.sent) : ''}${x.sent && x.received ? ' · ' : ''}${x.received ? '받음 ' + C.amountShort(x.received) : ''}</span></div>
  <div class="track"><i class="sent" style="width:${x.sent / max * 100}%"></i><i class="recv" style="width:${x.received / max * 100}%"></i></div></div>`;
REG.event = {
  label: '경조사', store: 'events', multi: true,
  list() {
    const today = todayStr();
    const years = [...new Set(D.events.map(e => yearOf(e.date)))].sort().reverse();
    const y = years.includes(ui.evYear) ? ui.evYear : '';
    if (!D.events.length) return emptyState('gift', '경조사 기록이 없어요', '주고받은 축의금·부의금을 기록해 두면<br>다음에 얼마를 해야 할지 바로 알 수 있어요.', 'event', '경조사 추가');
    const inYear = D.events.filter(e => !y || yearOf(e.date) === y);
    const list = inYear.filter(e => !ui.evDir || (e.direction === 'received' ? 'received' : 'sent') === ui.evDir).sort((a, b) => b.date.localeCompare(a.date));
    const st = C.eventStats({ ...D, events: inYear }, { today }), t = st.total;
    let html = `<div class="chips"><button class="chip" data-act="ev-year" data-y="" aria-pressed="${!y}">전체</button>${years.map(v => `<button class="chip" data-act="ev-year" data-y="${v}" aria-pressed="${v === y}">${v}년</button>`).join('')}</div>
      <div class="card" style="margin-top:12px"><div class="kpis">
        <div class="kpi"><div class="k"><i class="swatch sent"></i>보낸 금액</div><div class="v">${won(t.sent)}<small>원</small></div><div class="d">${t.countSent}건</div></div>
        <div class="kpi"><div class="k"><i class="swatch recv"></i>받은 금액</div><div class="v">${won(t.received)}<small>원</small></div><div class="d">${t.countReceived}건</div></div></div>
        <div class="balance"><span>${balanceText(t.balance)}</span><button class="more btn ghost sm" data-act="ev-stats" aria-expanded="${ui.evStats}">${ic('chart', 'sm')}통계 ${ui.evStats ? '접기' : '보기'}</button></div>`;
    if (ui.evStats) {
      const mx = a => Math.max(1, ...a.map(x => x.sent + x.received));
      html += `<div class="sec" style="margin-top:16px"><h2>관계별</h2></div>${st.byRelation.map(x => dualBar(x, mx(st.byRelation))).join('')}
        <div class="sec" style="margin-top:20px"><h2>행사별</h2></div>${st.byKind.map(x => dualBar(x, mx(st.byKind))).join('')}
        <div class="sec" style="margin-top:20px"><h2>많이 주고받은 사람</h2></div>${st.topPeople.slice(0, 5).map(x => dualBar(x, mx(st.topPeople))).join('')}`;
    }
    html += `</div><div class="seg" style="margin-top:12px" role="group" aria-label="방향">${[['', '전체'], ['sent', '보냄'], ['received', '받음']].map(([v, l]) => `<button data-act="ev-dir" data-v="${v}" aria-pressed="${ui.evDir === v}">${l}</button>`).join('')}</div>`;
    if (!list.length) return html + '<div class="empty"><p>이 조건에 맞는 기록이 없어요.</p></div>';
    let cur = '';
    html += '<div class="list" style="margin-top:12px">';
    for (const e of list) {
      const k = e.date.slice(0, 7);
      if (k !== cur) { cur = k; const ms = list.filter(x => x.date.slice(0, 7) === k); html += `<div class="grp"><span>${k.slice(0, 4)}년 ${+k.slice(5)}월</span><span>${ms.length}건</span></div>`; }
      html += eventRow(e);
    }
    return html + '</div>';
  },
  form(e, p) {
    const x = e || Object.assign({ date: todayStr(), personId: '', relation: '', kind: '결혼', direction: 'sent', amount: '', method: '현금', memo: '' }, p);
    const custom = !C.KINDS.includes(x.kind);
    return `${segInput('direction', [['sent', '내가 보냄'], ['received', '내가 받음']], x.direction === 'received' ? 'received' : 'sent')}
      ${field('person', '사람', comboHtml(x.personId, x.newName), { div: true })}<div id="insight"></div>
      ${field('amount', '금액', moneyInput('amount', x.amount) + chipSet('amount', AMOUNT_CHIPS, { grid: true }), { div: true })}
      ${field('kind', '행사', `<input type="hidden" name="kind" value="${esc(custom ? '기타' : x.kind)}"><div class="chips wrap" data-kinds>${C.KINDS.map(k => `<button type="button" class="chip sm" data-kind="${k}" aria-pressed="${(custom ? '기타' : x.kind) === k}">${k}</button>`).join('')}</div>
        <input name="kindCustom" class="input" style="margin-top:8px" placeholder="예: 집들이, 병문안, 승진" value="${esc(custom ? x.kind : '')}"${custom || x.kind === '기타' ? '' : ' hidden'} aria-label="행사 직접 입력">`, { div: true })}
      <div class="grid2">${field('date', '날짜', `<input type="date" name="date" value="${esc(x.date)}" required>`)}${field('method', '전달 방법', `<select name="method">${options(C.WAYS, x.method)}</select>`)}</div>
      ${field('relation', '관계', `<select name="relation">${options(C.REL, x.relation, '미지정')}</select>`)}
      ${field('memo', '메모', `<textarea name="memo" style="min-height:72px" placeholder="예: 식장, 함께 간 사람">${esc(x.memo)}</textarea>`, { opt: true })}`;
  },
  wire(root, old) {
    const f = $('#f', root), ins = $('#insight', root);
    const sync = ({ id }) => {
      const p = personOf(id);
      ins.innerHTML = p ? insightHtml(p.id) : '';
      if (p && p.relation) f.elements.relation.value = p.relation;
    };
    const combo = wireCombo(root, { onChange: sync });
    if (f.elements.personId.value) ins.innerHTML = insightHtml(f.elements.personId.value);
    $('[data-kinds]', root).addEventListener('click', e => {
      const b = e.target.closest('[data-kind]'); if (!b) return;
      $$('[data-kind]', root).forEach(x => x.setAttribute('aria-pressed', x === b));
      f.elements.kind.value = b.dataset.kind;
      const c = f.elements.kindCustom; c.hidden = b.dataset.kind !== '기타'; if (!c.hidden) c.focus();
      f.dispatchEvent(new Event('change'));
    });
    return { focus: () => { if (!old && !f.elements.personId.value) combo.focus(); } };
  },
  async collect(f, old) {
    const v = Object.fromEntries(new FormData(f)), errors = {};
    if (!C.isDate(v.date)) errors.date = '날짜를 입력해 주세요.';
    if (!v.personId && !v.newName.trim()) { // 이름만 치고 고르지 않은 채 저장을 누른 경우: 친 이름을 그대로 쓴다
      const typed = ($('[data-q]', f) || {}).value; if (typed && typed.trim()) v.newName = typed.trim();
    }
    if (!v.personId && !v.newName.trim()) errors.person = '사람을 선택해 주세요.';
    if (v.amount.trim() === '') errors.amount = '금액을 입력해 주세요. (선물만 했다면 0)';
    if (Object.keys(errors).length) return { errors };
    let personId = v.personId;
    if (!personId) {
      const name = v.newName.trim(), same = D.people.find(p => p.name === name);
      const p = same || await put('people', { id: uid(), name, relation: v.relation || '', birthday: '', memo: '' });
      if (!p) return { errors: {} };
      personId = p.id;
    }
    const kind = v.kind === '기타' ? (v.kindCustom || '').trim() || '기타' : v.kind;
    return { rec: { ...(old || {}), id: old ? old.id : uid(), date: v.date, personId, relation: v.relation || '', kind, direction: v.direction === 'received' ? 'received' : 'sent', amount: num(v.amount), method: v.method, memo: v.memo.trim() } };
  },
  keep: r => ({ date: r.date, kind: r.kind, direction: r.direction, method: r.method }), // 이어서 입력할 때 유지할 값
  delText: e => `${esc(personName(e.personId))} ${esc(e.kind)} (${ymd(e.date)}) 기록을 삭제할까요?`
};

/* ============================================================
   구매 물품
   ============================================================ */
const ITEM_CATS = ['가전', '디지털', '가구', '생활', '의류', '식품', '건강', '기타'];
const MAX_PHOTOS = 4;
// 사진: 긴 변 1280px JPEG로 줄여 data URL로 보관 (원본은 저장하지 않음)
async function shrinkPhoto(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight, k = Math.min(1, 1280 / Math.max(w, h));
  const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
  if (bmp.close) bmp.close();
  return cv.toDataURL('image/jpeg', 0.8);
}
function warrantyState(i) {
  if (!i.warrantyEnd) return null;
  const today = todayStr(), left = dayDiff(today, i.warrantyEnd), total = Math.max(1, dayDiff(i.date || today, i.warrantyEnd));
  return { left, pct: Math.min(100, Math.max(0, Math.round((total - Math.max(0, left)) / total * 100))), state: left < 0 ? 'end' : left <= 30 ? 'warn' : 'ok' };
}
function warrantyBadge(i) {
  const w = warrantyState(i); if (!w) return '';
  if (w.state === 'end') return '<span class="badge">보증 종료</span>';
  if (w.state === 'warn') return `<span class="badge warn">보증 ${w.left === 0 ? '오늘 만료' : 'D-' + w.left}</span>`;
  return `<span class="badge ok">보증 중</span>`;
}
REG.item = {
  label: '물품', store: 'items',
  list() {
    if (!D.items.length) return emptyState('bag', '구매 물품 기록이 없어요', '영수증 사진과 보증 만료일을 적어 두면<br>만료 30일 전에 홈에서 알려드려요.', 'item', '물품 추가');
    const years = [...new Set(D.items.map(i => yearOf(i.date)).filter(Boolean))].sort().reverse();
    const y = years.includes(ui.itYear) ? ui.itYear : '';
    const list = D.items.filter(i => !y || yearOf(i.date) === y).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const sp = C.itemSpend(list), max = Math.max(1, ...sp.byCategory.map(c => c.total));
    return `<div class="chips"><button class="chip" data-act="it-year" data-y="" aria-pressed="${!y}">전체</button>${years.map(v => `<button class="chip" data-act="it-year" data-y="${v}" aria-pressed="${v === y}">${v}년</button>`).join('')}</div>
      <div class="card" style="margin-top:12px"><div class="kpi" style="background:none;padding:0"><div class="k">${y ? y + '년 ' : '전체 '}지출</div><div class="v">${won(sp.total)}<small>원</small></div><div class="d">${sp.count}건</div></div>
      ${sp.byCategory.slice(0, 6).map(c => `<div class="hbar"><div class="top"><span>${esc(c.category)} <span class="faint">${c.count}건</span></span><span class="num muted">${won(c.total)}원</span></div><div class="track"><i style="width:${c.total / max * 100}%"></i></div></div>`).join('')}</div>
      <div class="list" style="margin-top:12px">${list.map(i => itemRow(i)).join('')}</div>`;
  },
  form(i) {
    const x = i || { name: '', date: todayStr(), price: '', category: '', store: '', cardId: '', cardName: '', warrantyEnd: '', asContact: '', photos: [], memo: '' };
    const cards = [...D.cards].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    const orphan = x.cardName && !cards.some(c => c.id === x.cardId);
    const cats = [...new Set([...ITEM_CATS, ...D.items.map(t => t.category).filter(Boolean)])].slice(0, 12);
    return `${field('name', '품명', `<input name="name" value="${esc(x.name)}" placeholder="예: 냉장고, 무선 청소기" required>`)}
      <div class="grid2">${field('price', '가격', moneyInput('price', x.price), { div: true })}${field('date', '구매일', `<input type="date" name="date" value="${esc(x.date)}" required>`)}</div>
      ${field('category', '카테고리', `<input name="category" value="${esc(x.category)}" placeholder="직접 입력하거나 아래에서 선택">` + chipSet('category', cats, { grid: cats.length <= 8 }), { div: true, opt: true })}
      <div class="grid2">${field('store', '구매처', `<input name="store" value="${esc(x.store)}" placeholder="예: 쿠팡">`, { opt: true })}
      ${field('cardId', '결제카드', `<select name="cardId"><option value="">선택 안 함</option>${cards.map(c => `<option value="${esc(c.id)}"${c.id === x.cardId ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}${orphan ? `<option value="__keep" selected>${esc(x.cardName)} (삭제된 카드)</option>` : ''}</select>`, { opt: true })}</div>
      ${field('warrantyEnd', '보증 만료일', `<input type="date" name="warrantyEnd" value="${esc(x.warrantyEnd)}">` + `<div class="chips wrap" style="margin-top:8px" data-chip-for="warrantyEnd" data-mode="date" data-base="date">${[1, 2, 3, 5, 10].map(n => `<button type="button" class="chip sm" data-chip-v="${n}">구매일 +${n}년</button>`).join('')}</div>`, { div: true, opt: true, msg: '만료 30일 전부터 홈에 표시돼요.' })}
      ${field('asContact', 'A/S 연락처', `<input name="asContact" inputmode="tel" value="${esc(x.asContact)}" placeholder="예: 1588-0000">`, { opt: true })}
      ${field('photos', `사진 <span class="faint" style="font-weight:500">영수증·보증서 (최대 ${MAX_PHOTOS}장)</span>`, `<div class="photos" id="photos"></div><input type="file" id="f-photo" accept="image/*" multiple hidden>`, { div: true, opt: true })}
      ${field('memo', '메모', `<textarea name="memo" style="min-height:72px" placeholder="예: 모델명, 시리얼 번호">${esc(x.memo)}</textarea>`, { opt: true })}`;
  },
  wire(root, old, top) {
    const f = $('#f', root), box = $('#photos', root), file = $('#f-photo', root);
    f._photos = old ? [...C.itemPhotos(old)] : [];
    const draw = () => {
      box.innerHTML = f._photos.map((p, k) => `<div class="ph"><img src="${p}" alt="사진 ${k + 1}" data-view="${k}"><button type="button" class="rm" data-rm="${k}" aria-label="사진 ${k + 1} 지우기">${ic('x')}</button></div>`).join('')
        + (f._photos.length < MAX_PHOTOS ? `<button type="button" class="add" data-add>${ic('camera')}<span>사진 추가</span></button>` : '');
    };
    box.addEventListener('click', e => {
      const rm = e.target.closest('[data-rm]'), vw = e.target.closest('[data-view]');
      if (rm) { f._photos.splice(+rm.dataset.rm, 1); top.dirty = true; draw(); }
      else if (vw) openViewer(f._photos[+vw.dataset.view]);
      else if (e.target.closest('[data-add]')) file.click();
    });
    file.addEventListener('change', async () => {
      const files = [...file.files].slice(0, MAX_PHOTOS - f._photos.length);
      if (file.files.length > files.length) toast(`사진은 최대 ${MAX_PHOTOS}장까지 넣을 수 있어요.`);
      for (const fl of files) { try { f._photos.push(await shrinkPhoto(fl)); top.dirty = true; } catch (err) { toast('사진을 읽지 못했어요.'); } }
      file.value = ''; draw();
    });
    draw();
    return { focus: () => { if (!old) f.elements.name.focus(); } };
  },
  async collect(f, old) {
    const v = Object.fromEntries(new FormData(f)), errors = {};
    if (!v.name.trim()) errors.name = '품명을 입력해 주세요.';
    if (!C.isDate(v.date)) errors.date = '구매일을 입력해 주세요.';
    if (v.warrantyEnd && C.isDate(v.date) && v.warrantyEnd < v.date) errors.warrantyEnd = '보증 만료일이 구매일보다 빨라요.';
    if (Object.keys(errors).length) return { errors };
    const card = D.cards.find(c => c.id === v.cardId), keep = v.cardId === '__keep' && old;
    const { photo, ...base } = old || {};
    return { rec: { ...base, id: old ? old.id : uid(), name: v.name.trim(), date: v.date, price: num(v.price), category: v.category.trim(), store: v.store.trim(),
      cardId: card ? card.id : keep ? old.cardId : '', cardName: card ? card.name : keep ? old.cardName : '',
      warrantyEnd: v.warrantyEnd || '', asContact: v.asContact.trim(), photos: f._photos.slice(0, MAX_PHOTOS), memo: v.memo.trim() } };
  },
  delText: i => `${esc(i.name)} 물품을 삭제할까요?`
};
function itemRow(i, toks) {
  const ph = C.itemPhotos(i)[0];
  return `<button type="button" class="row" data-act="item" data-id="${esc(i.id)}">${ph ? `<span class="kic k-photo"><img src="${ph}" alt="" loading="lazy"></span>` : `<span class="kic k-item">${ic('bag')}</span>`}
    <span class="main"><span class="t"><span>${toks ? hilite(i.name, toks) : esc(i.name)}</span></span><span class="s">${ymd(i.date)}${i.store ? ' · ' + esc(i.store) : ''}${i.category ? ' · ' + esc(i.category) : ''}</span></span>
    <span class="end"><span class="amt">${won(i.price)}원</span>${warrantyBadge(i)}</span></button>`;
}
// 물품 상세(보기 전용): 사진·보증 진행·A/S 전화
function itemSheet(id) {
  pushSheet(() => {
    const i = D.items.find(x => x.id === id); if (!i) return null;
    const w = warrantyState(i), photos = C.itemPhotos(i), tel = (i.asContact || '').replace(/[^\d+]/g, '');
    return {
      title: i.name,
      body: `<div class="card"><div class="kpi" style="background:none;padding:0"><div class="k">${ymd(i.date)} 구매${i.store ? ' · ' + esc(i.store) : ''}</div><div class="v">${won(i.price)}<small>원</small></div></div>
        ${w ? `<div style="margin-top:14px"><div class="hbar" style="margin:0"><div class="top"><span>보증 ${w.state === 'end' ? '종료' : '기간'}</span><span class="num ${w.state === 'warn' ? '' : 'muted'}">${w.state === 'end' ? ymd(i.warrantyEnd) + ' 만료됨' : `${ymd(i.warrantyEnd)}까지 · ${w.left === 0 ? '오늘 만료' : w.left + '일 남음'}`}</span></div></div><div class="prog ${w.state}"><i style="width:${w.pct}%"></i></div></div>` : ''}</div>
        ${photos.length ? `<div class="photos" style="margin-top:12px">${photos.map((p, k) => `<button type="button" class="ph" data-act="photo" data-id="${esc(i.id)}" data-k="${k}" aria-label="사진 ${k + 1} 크게 보기"><img src="${p}" alt=""></button>`).join('')}</div>` : ''}
        <div class="list" style="margin-top:12px">
          ${i.category ? `<div class="kv"><span class="k">카테고리</span><span class="v">${esc(i.category)}</span></div>` : ''}
          ${i.cardName ? `<div class="kv"><span class="k">결제카드</span><span class="v">${esc(i.cardName)}</span></div>` : ''}
          ${i.asContact ? `<div class="kv"><span class="k">A/S 연락처</span><span class="v">${tel.length >= 7 ? `<a class="btn tonal sm" href="tel:${esc(tel)}">${ic('phone', 'sm')}${esc(i.asContact)}</a>` : esc(i.asContact)}</span></div>` : ''}
          ${i.memo ? `<div class="kv" style="align-items:flex-start"><span class="k" style="white-space:pre-wrap">${esc(i.memo)}</span></div>` : ''}
          ${!i.category && !i.cardName && !i.asContact && !i.memo ? '<div class="kv"><span class="k faint">추가 정보가 없어요.</span></div>' : ''}
        </div>`,
      footer: `<button type="button" class="btn pri" data-act="edit" data-t="item" data-id="${esc(i.id)}">${ic('edit', 'sm')}수정</button>`
    };
  });
}

/* ============================================================
   카드
   ============================================================ */
const monthsAhead = m => (m - (new Date().getMonth() + 1) + 12) % 12;
REG.card = {
  label: '카드', store: 'cards',
  list() {
    if (!D.cards.length) return emptyState('card', '등록된 카드가 없어요', '연회비와 갱신월을 적어 두면 갱신 전에 알려드려요.<br>설정에서 재무 대시보드 백업으로 한 번에 가져올 수도 있어요.', 'card', '카드 추가');
    const list = [...D.cards].sort((a, b) => (a.renewMonth ? monthsAhead(a.renewMonth) : 99) - (b.renewMonth ? monthsAhead(b.renewMonth) : 99) || a.name.localeCompare(b.name, 'ko'));
    const total = D.cards.reduce((s, c) => s + num(c.fee), 0);
    const byMonth = Array.from({ length: 12 }, (_, k) => D.cards.filter(c => +c.renewMonth === k + 1)), cm = new Date().getMonth() + 1, mx = Math.max(1, ...byMonth.map(a => a.reduce((s, c) => s + num(c.fee), 0)));
    return `<div class="card"><div class="kpis"><div class="kpi"><div class="k">보유 카드</div><div class="v">${D.cards.length}<small>장</small></div></div><div class="kpi"><div class="k">연회비 합계 (연)</div><div class="v">${won(total)}<small>원</small></div></div></div>
      <div class="mchart" role="img" aria-label="월별 연회비 갱신">${byMonth.map((a, k) => { const fee = a.reduce((s, c) => s + num(c.fee), 0); return `<div class="col${k + 1 === cm ? ' now' : ''}"><div class="bars">${a.length ? `<i class="recv" style="height:${Math.max(8, fee / mx * 100)}%;width:10px"></i>` : '<i style="width:10px"></i>'}</div><span class="m">${k + 1}</span></div>`; }).join('')}</div>
      <div class="note" style="margin:8px 0 0">월별 연회비 갱신 (막대 = 그 달에 나가는 연회비)</div></div>
      <div class="list" style="margin-top:12px">${list.map(c => {
        const ah = c.renewMonth ? monthsAhead(c.renewMonth) : null;
        return `<button type="button" class="row" data-act="edit" data-t="card" data-id="${esc(c.id)}"><span class="kic k-card">${ic('card')}</span>
        <span class="main"><span class="t"><span>${esc(c.name)}</span></span><span class="s">${c.renewMonth ? `${c.renewMonth}월 갱신${ah <= 1 ? '' : ' · ' + ah + '개월 후'}` : '갱신월 미입력'}${c.memo ? ' · ' + esc(c.memo.split('\n')[0]) : ''}</span></span>
        <span class="end"><span class="amt">${c.fee ? won(c.fee) + '원' : '연회비 없음'}</span>${ah != null && ah <= 1 ? '<span class="badge warn">갱신 임박</span>' : ''}</span></button>`;
      }).join('')}</div>`;
  },
  form(c) {
    const x = c || { name: '', fee: '', renewMonth: '', memo: '' };
    const used = c ? D.items.filter(i => i.cardId === c.id) : [];
    return `${field('name', '카드명', `<input name="name" value="${esc(x.name)}" placeholder="예: 신한 더모아" required>`)}
      <div class="grid2">${field('fee', '연회비', moneyInput('fee', x.fee), { div: true })}
      ${field('renewMonth', '갱신월', `<select name="renewMonth"><option value="">모름</option>${Array.from({ length: 12 }, (_, k) => `<option value="${k + 1}"${+x.renewMonth === k + 1 ? ' selected' : ''}>${k + 1}월</option>`).join('')}</select>`)}</div>
      ${field('memo', '메모', `<textarea name="memo" style="min-height:72px" placeholder="예: 주력 혜택, 해지 예정일">${esc(x.memo)}</textarea>`, { opt: true })}
      ${used.length ? `<div class="hint"><div class="hh">${ic('bag', 'sm')}이 카드로 산 물품</div>${used.length}건 · 합계 <b>${won(used.reduce((s, i) => s + num(i.price), 0))}원</b></div>` : ''}`;
  },
  wire(root, old) { return { focus: () => { if (!old) $('#f', root).elements.name.focus(); } }; },
  async collect(f, old) {
    const v = Object.fromEntries(new FormData(f)), name = v.name.trim();
    if (!name) return { errors: { name: '카드명을 입력해 주세요.' } };
    if (D.cards.some(c => c.name === name && (!old || c.id !== old.id))) return { errors: { name: '같은 이름의 카드가 이미 있어요.' } };
    return { rec: { ...(old || {}), id: old ? old.id : uid(), name, fee: num(v.fee), renewMonth: v.renewMonth ? +v.renewMonth : '', memo: v.memo.trim() } };
  },
  delText: c => `${esc(c.name)} 카드를 삭제할까요?<br>이 카드로 결제한 물품 기록에는 카드 이름이 그대로 남아요.`
};

/* ============================================================
   메모·생각
   ============================================================ */
const parseTags = s => [...new Set(String(s || '').split(/[\s,]+/).map(t => t.replace(/^#+/, '').trim().slice(0, 20)).filter(Boolean))].slice(0, 12);
function memoCard(m, toks) {
  const title = m.title || (m.body || '').split('\n')[0].slice(0, 40) || '(제목 없음)';
  return `<button type="button" class="memo${m.pinned ? ' pin' : ''}" data-act="edit" data-t="memo" data-id="${esc(m.id)}"><div class="t">${m.pinned ? `<span class="sr">고정됨</span>${ic('pin', 'sm')}` : ''}<span>${toks ? hilite(title, toks) : esc(title)}</span></div>
    ${m.title && m.body ? `<div class="b">${toks ? hilite(m.body.slice(0, 400), toks) : esc(m.body.slice(0, 400))}</div>` : ''}
    <div class="f"><span>${ymd(m.date)}</span>${m.personId && personName(m.personId) ? `<span class="badge brand">${esc(personName(m.personId))}</span>` : ''}${(m.tags || []).map(t => `<span class="badge">#${esc(t)}</span>`).join('')}</div></button>`;
}
REG.memo = {
  label: '메모', store: 'memos',
  list() {
    if (!D.memos.length) return emptyState('note', '메모가 없어요', '떠오른 생각, 나중에 찾을 정보를 적어 두세요.<br>태그를 붙이면 모아 볼 수 있어요.', 'memo', '메모 추가');
    const cnt = {}; D.memos.forEach(m => (m.tags || []).forEach(t => cnt[t] = (cnt[t] || 0) + 1));
    const tags = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || a.localeCompare(b, 'ko'));
    const tag = tags.includes(ui.memoTag) ? ui.memoTag : '';
    const list = D.memos.filter(m => !tag || (m.tags || []).includes(tag)).sort((a, b) => (!!b.pinned - !!a.pinned) || (b.date || '').localeCompare(a.date || '') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return (tags.length ? `<div class="chips" style="margin-bottom:12px"><button class="chip" data-act="memo-tag" data-tag="" aria-pressed="${!tag}">전체 <span class="n">${D.memos.length}</span></button>${tags.map(t => `<button class="chip" data-act="memo-tag" data-tag="${esc(t)}" aria-pressed="${t === tag}">#${esc(t)} <span class="n">${cnt[t]}</span></button>`).join('')}</div>` : '')
      + list.map(m => memoCard(m)).join('');
  },
  form(m, p) {
    const x = m || Object.assign({ date: todayStr(), title: '', body: '', tags: [], personId: '', pinned: false }, p);
    const all = [...new Set(D.memos.flatMap(t => t.tags || []))].slice(0, 12);
    return `${field('title', '제목', `<input name="title" value="${esc(x.title)}" placeholder="제목">`, { opt: true })}
      ${field('body', '내용', `<textarea name="body" style="min-height:150px" placeholder="내용을 적어 주세요">${esc(x.body)}</textarea>`)}
      ${field('tags', '태그', `<input name="tags" value="${esc((x.tags || []).map(t => '#' + t).join(' '))}" placeholder="띄어쓰기로 구분 (예: 아이디어 여행)" autocapitalize="off">` + (all.length ? chipSet('tags', all.map(t => [t, '#' + t]), { mode: 'toggle' }) : ''), { div: true, opt: true })}
      <div class="grid2">${field('date', '날짜', `<input type="date" name="date" value="${esc(x.date)}">`)}<div></div></div>
      ${field('person', '관련 사람', comboHtml(x.personId), { div: true, opt: true })}
      <label class="check"><input type="checkbox" name="pinned"${x.pinned ? ' checked' : ''}> 맨 위에 고정</label>`;
  },
  wire(root, old) { wireCombo(root, { allowNew: false, placeholder: '이름으로 찾기' }); return { focus: () => { if (!old) $('#f', root).elements[$('#f', root).elements.title.value ? 'body' : 'title'].focus(); } }; },
  async collect(f, old) {
    const v = Object.fromEntries(new FormData(f));
    if (!v.title.trim() && !v.body.trim()) return { errors: { body: '제목이나 내용 중 하나는 적어 주세요.' } };
    return { rec: { ...(old || {}), id: old ? old.id : uid(), date: C.isDate(v.date) ? v.date : todayStr(), title: v.title.trim(), body: v.body.trim(), tags: parseTags(v.tags), personId: v.personId || '', pinned: v.pinned === 'on' } };
  },
  delText: m => `"${esc(m.title || (m.body || '').slice(0, 20))}" 메모를 삭제할까요?`
};

/* ============================================================
   사람
   ============================================================ */
REG.person = {
  label: '사람', store: 'people',
  form(p, pre) {
    const x = p || Object.assign({ name: '', relation: '', birthday: '', memo: '' }, pre);
    return `${field('name', '이름', `<input name="name" value="${esc(x.name)}" placeholder="예: 김철수" required>`, { msg: '같은 이름이 있으면 "김철수(대학)"처럼 구분해 주세요.' })}
      ${field('relation', '관계', `<select name="relation">${options(C.REL, x.relation, '미지정')}</select>`)}
      ${field('birthday', '생일', `<input type="date" name="birthday" value="${esc(x.birthday)}">`, { opt: true, msg: '연도를 모르면 아무 연도나 넣어도 돼요. 14일 전부터 홈에 표시돼요.' })}
      ${field('memo', '메모', `<textarea name="memo" style="min-height:72px" placeholder="예: 자녀 이름, 취향">${esc(x.memo)}</textarea>`, { opt: true })}`;
  },
  wire(root, old) { return { focus: () => { if (!old) $('#f', root).elements.name.focus(); } }; },
  async collect(f, old) {
    const v = Object.fromEntries(new FormData(f)), name = v.name.trim();
    if (!name) return { errors: { name: '이름을 입력해 주세요.' } };
    if (D.people.some(p => p.name === name && (!old || p.id !== old.id))) return { errors: { name: '같은 이름이 이미 있어요. "김철수(대학)"처럼 구분해 주세요.' } };
    return { rec: { ...(old || {}), id: old ? old.id : uid(), name, relation: v.relation, birthday: C.isDate(v.birthday) ? v.birthday : '', memo: v.memo.trim() } };
  },
  canDelete: p => D.events.some(e => e.personId === p.id) ? '이 사람의 경조사 기록이 있어 삭제할 수 없어요. 경조사 기록을 먼저 정리해 주세요.' : '',
  async afterDelete(p) { for (const m of D.memos.filter(m => m.personId === p.id)) await put('memos', { ...m, personId: '' }); },
  delText: p => `${esc(p.name)} 님을 삭제할까요?`
};

/* ============================================================
   폼 시트 (추가·수정 공통)
   ============================================================ */
function emptyState(icon, title, text, type, cta) {
  return `<div class="empty"><div class="art">${ic(icon)}</div><h2>${title}</h2><p>${text}</p>${type ? `<button class="btn pri" data-act="add" data-t="${type}">${ic('plus', 'sm')}${cta}</button>` : ''}</div>`;
}
function openForm(type, id, preset) {
  const R = REG[type]; let more = false, busy = false;
  pushSheet(() => {
    const old = id ? D[R.store].find(x => x.id === id) : null;
    if (id && !old) return null;
    return {
      title: `${R.label} ${old ? '수정' : '추가'}`, keepFocus: true,
      body: `<form id="f" novalidate autocomplete="off">${R.form(old, preset || {})}${!old && R.multi ? `<label class="check"><input type="checkbox" name="_more"${more ? ' checked' : ''}> 저장 후 이어서 입력 <span class="faint" style="font-size:13px">(여러 명을 연달아 적을 때)</span></label>` : ''}</form>`,
      footer: `${old ? `<button type="button" class="btn danger" data-a="del" aria-label="삭제">${ic('trash')}</button>` : ''}<button type="submit" form="f" class="btn pri">저장</button>`,
      mount(el, top) {
        const f = $('#f', el);
        // 이름표가 <label>이 아닌 칸(칩·자동완성이 함께 있는 칸)도 화면 낭독기가 이름을 읽도록 연결
        $$('div.field[data-f]', f).forEach(fd => { const lab = $('.lab > span', fd), inp = $('input:not([type=hidden]):not([type=file]),select,textarea', fd); if (lab && inp && !inp.getAttribute('aria-label')) inp.setAttribute('aria-label', lab.textContent.trim()); });
        const dirty = () => { top.dirty = true; };
        f.addEventListener('input', dirty); f.addEventListener('change', dirty);
        const w = R.wire ? R.wire(el, old, top) : null;
        if (w && w.focus && matchMedia('(hover:hover)').matches) w.focus(); // 터치 기기에서는 키보드가 화면을 가리지 않도록 자동 포커스하지 않는다
        else $('.hd .iconbtn', el).focus({ preventScroll: true });
        f.addEventListener('submit', async e => {
          e.preventDefault(); if (busy) return; busy = true;
          try {
            const r = await R.collect(f, old);
            if (r.errors) { showErrors(f, r.errors); return; }
            const saved = await put(R.store, r.rec); if (!saved) return;
            top.dirty = false;
            if (!old && f.elements._more && f.elements._more.checked) {
              more = true; preset = R.keep(saved); drawSheet(false); render();
              toast(`저장했어요. 이어서 입력하세요.`);
              const again = $('[data-q]', scrimEl); if (again) again.focus();
            } else { await closeSheet(true); render(); toast('저장했어요.'); }
          } finally { busy = false; }
        });
        const delBtn = $('[data-a=del]', el);
        if (delBtn) delBtn.addEventListener('click', async () => {
          const why = R.canDelete ? R.canDelete(old) : '';
          if (why) { await ask({ title: '삭제할 수 없어요', html: esc(why), ok: '확인', cancel: '닫기' }); return; }
          if (!await ask({ title: '삭제', html: R.delText(old), ok: '삭제', danger: true })) return;
          const memosBefore = type === 'person' ? D.memos.filter(m => m.personId === old.id).map(m => ({ ...m })) : [];
          if (!await del(R.store, old.id)) return;
          if (R.afterDelete) await R.afterDelete(old);
          top.dirty = false; await closeSheet(true);
          if (type === 'person') closeAllSheets();
          render();
          toast('삭제했어요.', { action: '실행 취소', onAction: async () => { if (await restore(R.store, old)) { for (const m of memosBefore) await restore('memos', m).then(() => { const k = D.memos.findIndex(x => x.id === m.id); if (k >= 0) D.memos[k] = m; }); render(); refreshSheet(); toast('되돌렸어요.'); } } });
        });
      }
    };
  });
}
