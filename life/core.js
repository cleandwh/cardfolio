'use strict';
/* ============================================================
   라이프 기록 — 핵심 로직 (화면·브라우저 API 없음, 순수 함수만)
   - 기록 검색 / 합계 계산 / 알림 계산 / 질문 → 관련 기록 + 합계 (설계서 3.3의 1~2번)
   - 나중에 LLM 연결(S2) 때 buildContext()·contextToText()를 그대로 사용한다.
   - 입력 db 모양: { people, events, items, cards, memos } (각각 배열)
   - 날짜는 모두 'YYYY-MM-DD' 문자열. "오늘"은 항상 인자로 받는다(테스트·재현성).
   ============================================================ */
(function (root) {
  const pad = n => String(n).padStart(2, '0');
  const fmtDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const utc = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
  const isDate = s => !isNaN(utc(s));
  const dayDiff = (a, b) => Math.round((utc(b) - utc(a)) / 86400000); // b - a (일)
  const addDays = (s, n) => { const t = new Date(utc(s) + n * 86400000); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
  const won = n => Math.round(Number(n) || 0).toLocaleString('ko-KR');
  const num = v => { const n = parseFloat(String(v ?? '').replace(/[,\s원]/g, '')); return isFinite(n) ? n : 0; };

  const REL = ['가족', '친척', '친구', '직장', '지인', '기타'];
  const KINDS = ['결혼', '부고', '돌', '개업', '생일', '기타'];
  const DIR = { sent: '보냄', received: '받음' };
  const WAYS = ['현금', '계좌', '선물', '기타'];

  const personName = (db, id) => (db.people.find(p => p.id === id) || {}).name || '';

  /* ---------- 합계 ---------- */
  // 경조사 합계. today를 주면 그 날짜보다 미래인 행사(예정)는 제외한다.
  function sumEvents(events, o = {}) {
    const r = { sent: 0, received: 0, countSent: 0, countReceived: 0, count: 0 };
    for (const e of events) {
      if (o.personId && e.personId !== o.personId) continue;
      if (o.personIds && !o.personIds.includes(e.personId)) continue;
      if (o.kind && e.kind !== o.kind) continue;
      if (o.from && e.date < o.from) continue;
      if (o.to && e.date > o.to) continue;
      if (o.today && e.date > o.today) continue;
      const a = num(e.amount);
      if (e.direction === 'received') { r.received += a; r.countReceived++; } else { r.sent += a; r.countSent++; }
      r.count++;
    }
    r.balance = r.received - r.sent; // 양수: 받은 게 더 많음, 음수: 보낸 게 더 많음
    return r;
  }
  const personTotals = (events, personId, today) => sumEvents(events, { personId, today });

  // 물품 카테고리별 지출 (기간 선택). 합계 큰 순.
  function itemSpend(items, o = {}) {
    const m = new Map(); let total = 0, count = 0;
    for (const i of items) {
      if (o.from && i.date < o.from) continue;
      if (o.to && i.date > o.to) continue;
      const c = (i.category || '').trim() || '미분류', p = num(i.price);
      const x = m.get(c) || { category: c, total: 0, count: 0 }; x.total += p; x.count++; m.set(c, x); total += p; count++;
    }
    return { total, count, byCategory: [...m.values()].sort((a, b) => b.total - a.total) };
  }

  /* ---------- 알림 ---------- */
  // 보증 만료 30일 이내 물품 / 연회비 갱신(이번 달·다음 달) / 다가오는 경조사 / 곧 다가오는 생일
  function alerts(db, today, o = {}) {
    const W = o.warrantyDays ?? 30, E = o.eventDays ?? 30, B = o.birthdayDays ?? 14;
    const out = [];
    for (const i of db.items) {
      if (!i.warrantyEnd) continue;
      const d = dayDiff(today, i.warrantyEnd);
      if (d >= 0 && d <= W) out.push({ kind: 'warranty', id: i.id, days: d, title: i.name, date: i.warrantyEnd, sub: i.asContact || '' });
    }
    const cm = +today.slice(5, 7);
    for (const c of db.cards) {
      const m = parseInt(c.renewMonth, 10);
      if (!(m >= 1 && m <= 12)) continue;
      const ahead = (m - cm + 12) % 12;
      if (ahead <= 1) out.push({ kind: 'card', id: c.id, days: ahead * 30, monthsAhead: ahead, title: c.name, month: m, fee: num(c.fee) });
    }
    for (const e of db.events) {
      if (e.date < today) continue;
      if (e.date === today && (!e.createdAt || fmtDate(new Date(e.createdAt)) >= today)) continue;
      const d = dayDiff(today, e.date);
      if (d <= E) out.push({ kind: 'event', id: e.id, days: d, title: `${personName(db, e.personId) || '(이름 없음)'} ${e.kind || ''}`.trim(), date: e.date, direction: e.direction, amount: num(e.amount) });
    }
    for (const p of db.people) {
      const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(p.birthday || '');
      if (!m) continue;
      const y = +today.slice(0, 4);
      let next = `${y}-${m[1]}-${m[2]}`;
      if (next < today) next = `${y + 1}-${m[1]}-${m[2]}`;
      const d = dayDiff(today, next);
      if (d <= B) out.push({ kind: 'birthday', id: p.id, days: d, title: p.name, date: next });
    }
    return out.sort((a, b) => a.days - b.days);
  }

  /* ---------- 검색 ---------- */
  const norm = s => String(s ?? '').normalize('NFC').toLowerCase();
  // 초성 검색: 'ㄱㅊㅅ' → '김철수'
  const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const chosung = s => [...String(s ?? '')].map(ch => { const c = ch.charCodeAt(0) - 0xAC00; return c >= 0 && c <= 11171 ? CHO[Math.floor(c / 588)] : ch; }).join('');
  const isChosung = s => /^[ㄱ-ㅎ]+$/.test(s);
  // 이름·품명 매칭 (부분 일치 + 초성). 공백은 무시.
  function matchText(text, q) {
    const t = norm(text).replace(/\s+/g, ''), k = norm(q).replace(/\s+/g, '');
    if (!k) return true;
    return t.includes(k) || (isChosung(k) && chosung(t).includes(k));
  }
  const itemPhotos = i => Array.isArray(i.photos) ? i.photos.filter(Boolean) : i.photo ? [i.photo] : [];

  // 모든 기록을 한 줄씩 검색 가능한 형태로 펼친다.
  function flatten(db) {
    const out = [];
    for (const e of db.events) {
      const pn = personName(db, e.personId);
      out.push({ type: 'event', id: e.id, date: e.date, personId: e.personId, amount: num(e.amount), ts: e.updatedAt || '', direction: e.direction,
        title: `${pn || '(이름 없음)'} · ${e.kind || '경조사'}`,
        sub: `${DIR[e.direction] || '보냄'} ${won(e.amount)}원${e.method ? ' · ' + e.method : ''}${e.relation ? ' · ' + e.relation : ''}`,
        text: norm([pn, e.relation, e.kind, DIR[e.direction], e.direction === 'received' ? '받은 받음' : '보낸 보냄', e.method, e.amount, e.memo, e.date, '경조사'].join(' ')) });
    }
    for (const i of db.items) {
      out.push({ type: 'item', id: i.id, date: i.date, amount: num(i.price), ts: i.updatedAt || '',
        title: i.name || '(품명 없음)',
        sub: `${won(i.price)}원${i.store ? ' · ' + i.store : ''}${i.warrantyEnd ? ' · 보증 ~' + i.warrantyEnd : ''}`,
        text: norm([i.name, i.category, i.store, i.cardName, i.asContact, i.memo, i.price, i.date, i.warrantyEnd, '구매 물품'].join(' ')) });
    }
    for (const c of db.cards) {
      out.push({ type: 'card', id: c.id, date: '', amount: num(c.fee), ts: c.updatedAt || '',
        title: c.name || '(카드명 없음)',
        sub: `${c.fee ? '연회비 ' + won(c.fee) + '원' : '연회비 없음'}${c.renewMonth ? ' · 갱신 ' + c.renewMonth + '월' : ''}`,
        text: norm([c.name, c.fee, c.renewMonth ? c.renewMonth + '월' : '', c.memo, '카드 연회비'].join(' ')) });
    }
    for (const m of db.memos) {
      const pn = personName(db, m.personId);
      const tags = (m.tags || []).map(t => '#' + t).join(' ');
      out.push({ type: 'memo', id: m.id, date: m.date, personId: m.personId || '', amount: 0, ts: m.updatedAt || '',
        title: m.title || (m.body || '').split('\n')[0].slice(0, 30) || '(제목 없음)',
        sub: (m.body || '').replace(/\s+/g, ' ').slice(0, 60) + (tags ? ' ' + tags : ''),
        text: norm([m.title, m.body, tags, pn, m.date, '메모 생각'].join(' ')) });
    }
    for (const p of db.people) {
      out.push({ type: 'person', id: p.id, date: '', personId: p.id, amount: 0, ts: p.updatedAt || '',
        title: p.name || '(이름 없음)',
        sub: [p.relation, p.birthday ? '생일 ' + p.birthday.slice(5) : ''].filter(Boolean).join(' · '),
        text: norm([p.name, p.relation, p.birthday, p.memo, '사람'].join(' ')) });
    }
    return out;
  }

  // 통합 검색. q의 모든 단어가 들어 있는 기록만(AND). any:true면 하나라도(OR).
  // types: ['event','item','card','memo','person'], from/to: 기간(날짜 없는 기록은 기간 지정 시 제외)
  function searchRecords(db, o = {}) {
    const toks = norm(o.q).split(/\s+/).filter(Boolean);
    const types = o.types && o.types.length ? o.types : null;
    const res = [];
    for (const r of flatten(db)) {
      if (types && !types.includes(r.type)) continue;
      if (o.from || o.to) { if (!r.date) continue; if (o.from && r.date < o.from) continue; if (o.to && r.date > o.to) continue; }
      if (o.personIds && !o.personIds.includes(r.personId)) continue;
      let hit = 0, cho;
      for (const t of toks) if (r.text.includes(t) || (isChosung(t) && t.length >= 2 && (cho = cho || chosung(norm(r.title))).includes(t))) hit++;
      if (toks.length && (o.any ? hit === 0 : hit < toks.length)) continue;
      let score = hit * 10;
      for (const t of toks) if (norm(r.title).includes(t)) score += 5;
      res.push({ ...r, score });
    }
    res.sort((a, b) => b.score - a.score || (b.date || '').localeCompare(a.date || ''));
    return o.limit ? res.slice(0, o.limit) : res;
  }

  /* ---------- 질문 → 관련 기록 + 합계 (규칙 기반, LLM 없음) ---------- */
  function parsePeriod(q, today) {
    const y = +today.slice(0, 4), m = +today.slice(5, 7);
    const yr = (yy, label) => ({ from: `${yy}-01-01`, to: `${yy}-12-31`, label });
    let r;
    if ((r = /(\d{4})\s*년(?:\s*(\d{1,2})\s*월)?/.exec(q))) {
      if (r[2]) { const mm = +r[2], last = new Date(+r[1], mm, 0).getDate(); return { from: `${r[1]}-${pad(mm)}-01`, to: `${r[1]}-${pad(mm)}-${pad(last)}`, label: `${r[1]}년 ${mm}월` }; }
      return yr(+r[1], `${r[1]}년`);
    }
    if (/재작년/.test(q)) return yr(y - 2, `${y - 2}년`);
    if (/작년|지난해|전년/.test(q)) return yr(y - 1, `${y - 1}년`);
    if (/올해|금년|올 한해/.test(q)) return yr(y, `${y}년`);
    if (/이번\s*달|이달/.test(q)) { const last = new Date(y, m, 0).getDate(); return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(last)}`, label: '이번 달' }; }
    if (/지난\s*달|저번\s*달/.test(q)) { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1, last = new Date(py, pm, 0).getDate(); return { from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-${pad(last)}`, label: '지난달' }; }
    return null;
  }
  const PERIOD_RE = /(\d{4}\s*년(\s*\d{1,2}\s*월)?|재작년|작년|지난해|전년|올해|금년|올\s*한해|이번\s*달|이달|지난\s*달|저번\s*달)/g;
  const STOP = new Set(['얼마', '얼마나', '했어', '했지', '했나', '줬어', '줬지', '준', '받았어', '받았지', '보냈어', '보냈지', '언제', '뭐', '무엇', '어디', '알려줘', '알려', '있어', '있지', '몇', '건', '번', '적', '지금까지', '총', '전부', '모두', '합계', '내가', '나', '내', '했었지', '했었어', '샀어', '샀지', '산', '것', '거', '무슨', '어떤', '다', '축의금', '부조금', '조의금', '축의', '부조', '조의', '경조사', '경조사비', '금액', '가격', '얼마였지', '내역', '물품', '물건', '구매', '구입', '구매한', '구입한', '지출', '영수증', '보증', '메모', '카드', '연회비', '기록', '준', '줬어', '샀던', '낸', '냈어', '보낸', '받은', '에게', '한테', '에게서', '한테서', '님', '장례', '장례식', '조문', '결혼식', '청첩장', '받음', '보냄', '금액']);
  const TYPE_WORDS = [
    ['event', /경조사|축의|부조|조의|결혼|부고|돌잔치|개업|상조|보냈|보낸|받았|받은|줬/],
    ['item', /구매|구입|샀|(^|\s)산(\s|$)|보증|a\/s|(^|\s)as(\s|$)|물품|물건|영수증/i],
    ['card', /카드|연회비/],
    ['memo', /메모|생각|기록해/]
  ];
  const stripParticle = t => { const s = t.replace(/(에게서|한테서|에게|한테|께서|께|으로|에서|에는|이랑|하고|부터|까지|은|는|이|가|을|를|의|에|도|만|과|와|랑|로)$/, ''); return s.length >= 2 ? s : t; };

  // 질문에서 기간·사람·종류·키워드 추출
  function parseQuestion(q, db, today) {
    const period = parsePeriod(q, today);
    // 긴 이름부터 찾고, 찾은 이름은 지운 뒤 다음 이름을 찾는다 ('김철수'가 있으면 '김철'은 따로 세지 않는다)
    let rest = q; const people = [];
    for (const p of [...db.people].filter(p => p.name).sort((a, b) => b.name.length - a.name.length)) if (rest.includes(p.name)) { people.push(p); rest = rest.split(p.name).join(' '); }
    // 행사 종류는 이름을 뺀 나머지에서만 찾는다. '돌'은 한 글자라 낱말로 쓰였을 때만 인정
    const kinds = KINDS.filter(k => k !== '기타' && (k === '돌' ? /(^|\s)돌(잔치|\s|$)/.test(rest) : rest.includes(k)));
    if (/장례|조문|부의|조의/.test(rest) && !kinds.includes('부고')) kinds.push('부고');
    if (/축의|결혼식|청첩/.test(rest) && !kinds.includes('결혼')) kinds.push('결혼');
    const types = TYPE_WORDS.filter(([, re]) => re.test(rest)).map(([t]) => t);
    // 방향: '받은·받았' → 받음, '보낸·보냈·줬·냈·했' → 보냄. 둘 다 있거나 없으면 양쪽 모두
    const wantR = /받은|받았|받음/.test(rest), wantS = /보낸|보냈|보냄|줬|냈|했/.test(rest);
    const dir = wantR && !wantS ? 'received' : wantS && !wantR ? 'sent' : '';
    rest = rest.replace(PERIOD_RE, ' ');
    const keywords = rest.split(/[\s,.?!]+/).map(t => t.trim()).filter(Boolean).map(stripParticle).filter(t => t.length >= 2 && !STOP.has(t) && !KINDS.includes(t) && t !== '돌잔치');
    return { period, people, kinds, keywords, types, dir };
  }

  // 질문에 필요한 근거를 모은다: 관련 기록(상위 limit건) + 앱이 계산한 합계.
  // LLM에는 이 결과만 넘기고, 숫자는 여기서 계산된 값을 쓴다.
  function buildContext(db, q, o = {}) {
    const today = o.today, limit = o.limit || 20;
    const f = parseQuestion(q, db, today);
    const from = f.period && f.period.from, to = f.period && f.period.to;
    const personIds = f.people.length ? f.people.map(p => p.id) : null;
    // 종류 단서가 없으면 전체, 사람이 지정되면 경조사·메모·사람만이 자연스럽다.
    let types = f.types.length ? f.types : null;
    if (!types && personIds) types = ['event', 'memo', 'person'];
    const kws = personIds ? [] : [...f.keywords, ...f.kinds];
    let recs = searchRecords(db, { q: kws.join(' '), any: true, types, from, to, personIds, limit: 0 });
    if (!recs.length && kws.length) recs = searchRecords(db, { q: '', types, from, to, personIds, limit: 0 }); // 키워드로 못 찾으면 기간·사람·종류만으로
    if (personIds && f.keywords.length) { // 사람이 있으면 키워드는 순위에만 반영
      const kw = f.keywords.map(norm);
      recs = recs.map(r => ({ ...r, score: r.score + kw.filter(k => r.text.includes(k)).length * 10 })).sort((a, b) => b.score - a.score || (b.date || '').localeCompare(a.date || ''));
    }
    const kindSel = f.kinds.length === 1 ? f.kinds[0] : undefined;
    const evSum = sumEvents(db.events, { personIds, from, to, kind: kindSel, today });
    const planned = sumEvents(db.events.filter(e => e.date > today), { personIds, from, to, kind: kindSel }); // 아직 날짜가 안 된 예정 기록(합계에는 넣지 않는다)
    const perPerson = f.people.map(p => ({ id: p.id, name: p.name, ...sumEvents(db.events, { personId: p.id, from, to, kind: kindSel, today }) }));
    const spend = itemSpend(db.items.filter(i => !f.keywords.length || f.keywords.some(k => norm([i.name, i.category, i.store].join(' ')).includes(norm(k)))), { from, to });
    return {
      question: q, today, filters: { period: f.period, people: f.people.map(p => p.name), kinds: f.kinds, keywords: f.keywords, types: f.types, dir: f.dir },
      records: recs.slice(0, limit), totalMatched: recs.length,
      totals: { events: evSum, planned, perPerson, items: { total: spend.total, count: spend.count, byCategory: spend.byCategory } }
    };
  }

  // 컨텍스트를 LLM 프롬프트용 한국어 텍스트로 (S2에서 사용)
  function contextToText(ctx) {
    const L = [];
    const f = ctx.filters;
    L.push(`[질문] ${ctx.question}`);
    L.push(`[오늘] ${ctx.today}`);
    if (f.period) L.push(`[기간] ${f.period.label} (${f.period.from} ~ ${f.period.to})`);
    if (f.people.length) L.push(`[사람] ${f.people.join(', ')}`);
    const t = ctx.totals;
    if (t.events.count) {
      L.push(`[경조사 합계 · 앱이 계산] 보낸 ${won(t.events.sent)}원(${t.events.countSent}건), 받은 ${won(t.events.received)}원(${t.events.countReceived}건)`);
      for (const p of t.perPerson) if (p.count) L.push(`  - ${p.name}: 보낸 ${won(p.sent)}원, 받은 ${won(p.received)}원`);
    }
    if (t.items.count && (f.types.includes('item') || f.keywords.length)) L.push(`[물품 지출 합계 · 앱이 계산] ${won(t.items.total)}원 (${t.items.count}건)`);
    L.push(`[관련 기록 ${ctx.records.length}건${ctx.totalMatched > ctx.records.length ? ` / 전체 ${ctx.totalMatched}건 중` : ''}]`);
    ctx.records.forEach((r, i) => L.push(`${i + 1}. (${{ event: '경조사', item: '물품', card: '카드', memo: '메모', person: '사람' }[r.type]}) ${r.date || ''} ${r.title} — ${r.sub}`.replace(/\s+/g, ' ')));
    return L.join('\n');
  }

  /* ---------- 표시용 도우미 ---------- */
  // 금액 읽기: 1250000 → '125만원', 120000000 → '1억 2,000만원'
  function amountWords(v) {
    let n = Math.round(num(v)); if (!n) return '';
    const neg = n < 0; n = Math.abs(n);
    const eok = Math.floor(n / 1e8), man = Math.floor(n % 1e8 / 1e4), rest = n % 1e4, p = [];
    if (eok) p.push(won(eok) + '억'); if (man) p.push(won(man) + '만'); if (rest) p.push(won(rest));
    return (neg ? '-' : '') + p.join(' ') + '원';
  }
  // 짧은 금액: 축약 표기(통계·차트용). 150000 → '15만', 1234567 → '123만'
  function amountShort(v) {
    const n = Math.round(num(v)), a = Math.abs(n);
    if (a >= 1e8) return (n / 1e8).toFixed(a % 1e8 ? 1 : 0).replace(/\.0$/, '') + '억';
    if (a >= 1e5) return Math.round(n / 1e4).toLocaleString('ko-KR') + '만';
    if (a >= 1e4) return (Math.round(n / 1e3) / 10).toString() + '만';
    return n.toLocaleString('ko-KR');
  }

  /* ---------- 통계 ---------- */
  // 경조사 통계: 관계별·행사별·월별(연도 지정 시)·사람별 상위
  function eventStats(db, o = {}) {
    const evs = db.events.filter(e => (!o.from || e.date >= o.from) && (!o.to || e.date <= o.to) && (!o.today || e.date <= o.today));
    const group = keyOf => {
      const m = new Map();
      for (const e of evs) {
        const k = keyOf(e) || '미지정', x = m.get(k) || { key: k, sent: 0, received: 0, count: 0 };
        if (e.direction === 'received') x.received += num(e.amount); else x.sent += num(e.amount);
        x.count++; m.set(k, x);
      }
      return [...m.values()].sort((a, b) => (b.sent + b.received) - (a.sent + a.received));
    };
    const byMonth = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, sent: 0, received: 0, count: 0 }));
    if (o.year) for (const e of evs) if (e.date.slice(0, 4) === String(o.year)) { const x = byMonth[+e.date.slice(5, 7) - 1]; if (e.direction === 'received') x.received += num(e.amount); else x.sent += num(e.amount); x.count++; }
    const people = group(e => e.personId).map(x => ({ ...x, personId: x.key, name: personName(db, x.key) || '(삭제된 사람)' }));
    return { total: sumEvents(evs), byRelation: group(e => e.relation), byKind: group(e => e.kind), byMonth, topPeople: people };
  }

  // 한 사람과의 주고받은 내역 요약 — "이번엔 얼마 해야 하지?"의 근거
  function personInsight(db, personId, today) {
    const evs = db.events.filter(e => e.personId === personId && (!today || e.date <= today)).sort((a, b) => b.date.localeCompare(a.date));
    const upcoming = db.events.filter(e => e.personId === personId && today && e.date > today).sort((a, b) => a.date.localeCompare(b.date));
    return { totals: sumEvents(evs), lastSent: evs.find(e => e.direction !== 'received') || null, lastReceived: evs.find(e => e.direction === 'received') || null, last: evs[0] || null, upcoming, count: evs.length };
  }

  // 최근에 추가·수정한 기록
  function recentActivity(db, n = 5) {
    return flatten(db).filter(r => r.ts).sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, n);
  }

  /* ---------- 빠른 답 (LLM 없이, 규칙으로 만든 문장) ---------- */
  // buildContext 결과로 한두 줄 답을 만든다. 서버 폰이 꺼져 있을 때의 대체 답변이기도 하다(설계서 3.3-4).
  // 답할 근거가 없으면 null.
  function quickAnswer(ctx) {
    const f = ctx.filters, t = ctx.totals, per = f.period ? f.period.label + ' ' : '', kind = f.kinds.length === 1 ? f.kinds[0] + ' ' : '';
    const lines = [];
    const dir = f.dir || '';
    const evLine = x => [dir !== 'received' && x.countSent ? `보낸 ${won(x.sent)}원(${x.countSent}건)` : '', dir !== 'sent' && x.countReceived ? `받은 ${won(x.received)}원(${x.countReceived}건)` : ''].filter(Boolean).join(' · ');
    const has = x => (dir === 'sent' ? x.countSent : dir === 'received' ? x.countReceived : x.count) > 0;
    const none = dir === 'sent' ? '보낸 ' : dir === 'received' ? '받은 ' : '';
    const plan = () => { const p = t.planned; if (!p) return; const parts = [dir !== 'received' && p.countSent ? '보낼 ' + won(p.sent) + '원' : '', dir !== 'sent' && p.countReceived ? '받을 ' + won(p.received) + '원' : ''].filter(Boolean); if (parts.length) lines.push(`아직 날짜가 안 된 예정 기록은 따로 있어요 (${parts.join(' · ')}).`); };
    if (f.people.length) {
      for (const p of t.perPerson) lines.push(has(p) ? `${per}${p.name} 님 ${kind}경조사: ${evLine(p)}` : `${per}${p.name} 님과의 ${none}${kind}경조사 기록이 없어요.`);
      plan();
      return { title: '기록으로 계산한 답', lines };
    }
    const wantItem = f.types.includes('item'), wantEvent = f.types.includes('event') || f.kinds.length;
    if (wantItem || (!wantEvent && f.keywords.length && t.items.count && ctx.records.some(r => r.type === 'item'))) {
      const what = f.keywords.length ? `'${f.keywords.join(' ')}' ` : '';
      lines.push(t.items.count ? `${per}${what}물품 지출: ${won(t.items.total)}원 (${t.items.count}건)` : `${per}${what}물품 기록이 없어요.`);
    }
    if (wantEvent || (!lines.length && f.period && !f.types.length)) { lines.push(has(t.events) ? `${per}${kind}경조사: ${evLine(t.events)}` : `${per}${none}${kind}경조사 기록이 없어요.`); plan(); }
    if (!lines.length) return null;
    return { title: '기록으로 계산한 답', lines };
  }

  /* ---------- 백업 병합 · 내보내기 ---------- */
  const STORES = ['people', 'events', 'items', 'cards', 'memos'];
  // 가져온 백업을 현재 데이터에 합친다. 같은 id는 최근 수정본이 이기고, 이름이 같은 사람은 하나로 본다.
  function mergeData(cur, inc) {
    const out = {}, stat = { added: 0, updated: 0, same: 0 };
    const remap = new Map();
    const byName = new Map(cur.people.map(p => [norm(p.name).replace(/\s+/g, ''), p]));
    const curIds = new Set(cur.people.map(p => p.id));
    for (const p of inc.people || []) {
      const twin = byName.get(norm(p.name).replace(/\s+/g, ''));
      if (twin && twin.id !== p.id && !curIds.has(p.id)) remap.set(p.id, twin.id);
    }
    for (const s of STORES) {
      const m = new Map((cur[s] || []).map(r => [r.id, r]));
      for (let r of inc[s] || []) {
        if (!r || !r.id) continue;
        if (s === 'people' && remap.has(r.id)) { stat.same++; continue; }
        if (r.personId && remap.has(r.personId)) r = { ...r, personId: remap.get(r.personId) };
        const old = m.get(r.id);
        if (!old) { m.set(r.id, r); stat.added++; }
        else if ((r.updatedAt || '') > (old.updatedAt || '')) { m.set(r.id, r); stat.updated++; }
        else stat.same++;
      }
      out[s] = [...m.values()];
    }
    return { data: out, ...stat };
  }
  // 엑셀에서 바로 열리는 CSV (맨 앞 BOM은 호출 쪽에서 붙인다)
  const csvCell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const toCSV = rows => rows.map(r => r.map(csvCell).join(',')).join('\r\n');
  function eventsCSV(db) {
    const rows = [['날짜', '사람', '관계', '행사', '방향', '금액', '방식', '메모']];
    [...db.events].sort((a, b) => a.date.localeCompare(b.date)).forEach(e => rows.push([e.date, personName(db, e.personId), e.relation, e.kind, DIR[e.direction] || '보냄', num(e.amount), e.method, e.memo]));
    return toCSV(rows);
  }
  function itemsCSV(db) {
    const rows = [['구매일', '품명', '카테고리', '가격', '구매처', '결제카드', '보증 만료일', 'A/S 연락처', '메모']];
    [...db.items].sort((a, b) => a.date.localeCompare(b.date)).forEach(i => rows.push([i.date, i.name, i.category, num(i.price), i.store, i.cardName, i.warrantyEnd, i.asContact, i.memo]));
    return toCSV(rows);
  }

  const api = { fmtDate, utc, isDate, dayDiff, addDays, won, num, norm, REL, KINDS, DIR, WAYS, STORES, chosung, matchText, itemPhotos, amountWords, amountShort, sumEvents, personTotals, itemSpend, eventStats, personInsight, recentActivity, alerts, flatten, searchRecords, parseQuestion, buildContext, contextToText, quickAnswer, mergeData, toCSV, eventsCSV, itemsCSV };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LifeCore = api;
})(typeof self !== 'undefined' ? self : this);
