/* 예금·적금 금리 비교 — 공통 로직 (본 앱 index.html · 위젯 widget.html · 테스트 test.mjs가 함께 사용)
   화면과 무관한 계산·정렬·포맷·저장만 둔다. 브라우저에서는 window.RateCore, Node에서는 module.exports */
(function (root) {
  'use strict';

  const TERMS = [1, 3, 6, 12, 24, 36];
  const GROUPS = ['은행', '저축은행'];
  const termLabel = t => (t >= 12 && t % 12 === 0 ? `${t / 12}년` : `${t}개월`); // 12 → '1년', 6 → '6개월'
  const DENY = { '1': '누구나', '2': '서민전용', '3': '일부 제한' };
  const PROTECT_LIMIT = 100000000; // 예금자보호 한도: 1인당 금융회사별 원금+이자 1억원 (2025-09-01 시행)
  const DEFAULTS = {
    kind: 'deposit', amt: { deposit: 10000000, saving: 500000 }, trm: 12, tax: 0.154,
    rate: 'r1', sort: 'net', bank: true, sav: true, open: false, online: false, favOnly: false, byCo: true, q: '', myRate: ''
  };

  /* ---------- 이자 계산 (재무 대시보드 계산기와 같은 공식) ---------- */
  /* kind: deposit(일시 예치) | saving(매월 납입), type: '단리' | '복리'(월복리), rate: 연 %, n: 개월 */
  function grossInterest(kind, type, amount, rate, n) {
    const r = rate / 100 / 12;
    if (!(amount > 0) || !(n > 0) || !(rate >= 0)) return 0;
    if (kind === 'deposit') return Math.round(type === '복리' ? amount * (Math.pow(1 + r, n) - 1) : amount * r * n);
    if (type === '복리') { let s = 0; for (let k = 1; k <= n; k++) s += amount * (Math.pow(1 + r, k) - 1); return Math.round(s); }
    return Math.round(amount * r * n * (n + 1) / 2);
  }
  /* 원천징수: 일반 15.4% = 소득세 14% + 지방소득세(소득세의 10%), 세금우대 9.5% = 소득세 9% + 농특세 0.5%. 각각 10원 미만 버림 */
  const cut10 = v => Math.floor(v / 10) * 10;
  function taxOf(gross, taxRate) {
    if (taxRate === 0.154) { const t = cut10(gross * 0.14); return t + cut10(t * 0.1); }
    if (taxRate === 0.095) return cut10(gross * 0.09) + cut10(gross * 0.005);
    return cut10(gross * taxRate);
  }
  function afterTax(kind, type, amount, rate, n, taxRate) {
    const gross = grossInterest(kind, type, amount, rate, n), tax = taxOf(gross, taxRate);
    const principal = kind === 'deposit' ? amount : amount * n;
    return { gross, tax, net: gross - tax, payout: principal + gross - tax, principal };
  }
  /* 예금자보호 한도를 넘는지 (원금 + 세전이자 기준) */
  const overProtection = res => res.principal + res.gross > PROTECT_LIMIT;

  /* ---------- 상품 선택·정렬 ---------- */
  const productKey = p => `${p.co}|${p.code}`;
  /* 아무나 가입할 수 없는 상품: 공시상 제한(서민전용·일부제한) 또는 이름·가입대상에 나이·자격 조건이 있는 경우.
     "(법인 제외)", "만 19세 이상", "개인 및 개인사업자"처럼 오히려 일반인을 포함하는 문구는 조건으로 보지 않는다 */
  const RESTRICT = /아이\s?(키움|사랑|적금|통장|미래|꿈|드림|행복)|어린이|자녀|미성년|청소년|청년|장병|군인|병사|시니어|어르신|연금\s?수령|다자녀|신혼|임산부|출산|장애|국가유공|기초생활|소년소녀|소상공인|농어민|북한이탈|중소기업|중기근로자|무주택|생일|간지|띠에\s?해당|반려|펫|첫\s?거래|첫\s?고객|신규\s?거래\s?고객|장기\s?미거래|만\s?\d+\s?세\s?(이하|미만|~|-|부터)|\d+\s?세\s?(이하|미만)|\d+\s?~\s?\d+\s?세|(사업자|법인|외국인)\s?(전용|만)/;
  function restricted(p) {
    if (p.deny === '2') return true; // 서민전용. '일부제한(3)'은 "만 18세 이상 개인"처럼 일반인도 되는 경우가 많아 문구로만 판단
    const member = String(p.member || '').replace(/\([^)]*제외[^)]*\)/g, '');
    const text = `${p.name} ${member}`;
    if (RESTRICT.test(text)) return true;
    if (/^\s*(개인)?(사업자|법인)/.test(member)) return true; // 가입대상이 사업자·법인으로 시작
    const age = text.match(/(\d+)\s?세\s?이상/);
    return !!(age && +age[1] >= 40); // "만 19세 이상"은 일반 성인, "만 65세 이상"은 조건
  }
  /* 회전식·변동금리: 일정 기간마다 금리가 다시 정해져 공시 금리가 만기까지 보장되지 않음 */
  const floating = p => /회전|변동/.test(`${p.name} ${p.mtrt || ''} ${p.etc || ''}`);
  const isOnline = p => /인터넷|스마트폰|모바일|비대면|전화/.test(p.joinWay || '');
  function passFilters(p, o) {
    if (!o.groups.includes(p.grp)) return false;
    if (o.open && restricted(p)) return false;
    if (o.online && !isOnline(p)) return false;
    if (o.fav && !o.fav[productKey(p)]) return false;
    const q = (o.q || '').trim().toLowerCase();
    return !q || (p.co + ' ' + p.name).toLowerCase().includes(q);
  }
  /* 상품 하나에서 해당 기간 옵션 중 세후 이자가 가장 큰 것 */
  function bestOption(p, o) {
    const capped = !!(p.maxLimit && o.amount > p.maxLimit), amount = capped ? p.maxLimit : o.amount; // 가입 한도까지만 이자 계산
    let best = null, maxR1 = null, maxR2 = null;
    for (const op of p.opts) {
      if (op.trm !== o.trm) continue;
      if (op.r1 != null && (maxR1 == null || op.r1 > maxR1)) maxR1 = op.r1;
      const top = op.r2 ?? op.r1;
      if (top != null && (maxR2 == null || top > maxR2)) maxR2 = top;
      const rate = o.rateKey === 'r2' ? (op.r2 ?? op.r1) : op.r1;
      if (rate == null) continue;
      const res = afterTax(o.kind, op.type, amount, rate, o.trm, o.tax);
      if (!best || res.net > best.res.net) best = { op, rate, res, capped };
    }
    if (best) { best.maxR1 = maxR1; best.maxR2 = maxR2; } // 정렬용: 이 기간 옵션 중 가장 높은 기본·최고 금리
    return best;
  }
  /* 이자가 같으면: 비대면 가입 가능 → 고정금리 → 우대 조건 없는 상품 순으로 앞에 */
  const tieBreak = (a, b) => (isOnline(b.p) - isOnline(a.p)) || (floating(a.p) - floating(b.p)) || ((a.op.r2 ?? a.op.r1) - a.op.r1) - ((b.op.r2 ?? b.op.r1) - b.op.r1);
  const SORTS = {
    net: (a, b) => b.res.net - a.res.net || b.rate - a.rate || tieBreak(a, b),
    r1: (a, b) => (b.maxR1 ?? -1) - (a.maxR1 ?? -1) || b.res.net - a.res.net || tieBreak(a, b),
    r2: (a, b) => (b.maxR2 ?? -1) - (a.maxR2 ?? -1) || b.res.net - a.res.net || tieBreak(a, b)
  };
  function rankProducts(products, o) {
    const out = [];
    for (const p of products || []) {
      if (!passFilters(p, o)) continue;
      const b = bestOption(p, o);
      if (b) out.push({ p, ...b });
    }
    return out.sort(SORTS[o.sort] || SORTS.net);
  }
  /* 금융사별 묶기: 정렬된 목록에서 금융사마다 첫(가장 좋은) 상품만 남기고, 나머지는 more에 담음 */
  function groupByCompany(rows) {
    const out = [], idx = new Map();
    for (const x of rows) {
      if (idx.has(x.p.co)) { out[idx.get(x.p.co)].more.push(x); continue; }
      idx.set(x.p.co, out.length); out.push({ ...x, more: [] });
    }
    return out;
  }
  /* 추천(1위) 계산용 옵션: 목록 정렬·검색·찜과 무관하게 항상 세후 이자순 */
  const pickOptions = o => ({ ...o, sort: 'net', q: '', fav: null });
  /* 추천 1위: 누구나 가입 가능하고 한도 안에 드는 상품 중 세후 이자 최고. 없으면 전체 1위 */
  function pickTop(products, o) {
    const all = rankProducts(products, pickOptions(o));
    const ok = all.filter(x => !restricted(x.p) && !x.capped);
    return { top: ok[0] || all[0] || null, skipped: all.length && ok.length ? all.indexOf(ok[0]) : 0, total: all.length };
  }
  /* 기간별 추천 1위 (기간 비교용) */
  function bestByTerm(products, o) {
    return TERMS.map(trm => ({ trm, top: pickTop(products, { ...o, trm }).top }));
  }
  /* 상품의 그 기간 최고 기본금리 (찜 변동 비교용: 설정이 바뀌어도 같은 기준) */
  function termMaxR1(p, trm) { let m = null; for (const op of p.opts) if (op.trm === trm && op.r1 != null && (m == null || op.r1 > m)) m = op.r1; return m; }
  /* 적금: 넣은 돈 전체 대비 실제 연수익률 (세후) */
  const realYield = (res, n) => res.principal > 0 ? res.net / res.principal / (n / 12) * 100 : 0;
  /* 내가 지금 받는 금리로 같은 조건일 때 세후 이자 (비교 기준) */
  function myInterest(o, myRate) {
    const r = parseFloat(myRate);
    return isFinite(r) && r >= 0 ? afterTax(o.kind, '단리', o.amount, r, o.trm, o.tax) : null;
  }

  /* ---------- 이력 (history.json: 날짜별 금융권·기간별 최고금리) ---------- */
  function trendSeries(history, kind, grp, trm, key = 'r1') {
    if (!history || !Array.isArray(history.days)) return [];
    return history.days.map(d => ({ d: d.d, v: d[kind]?.[grp]?.[trm]?.[key] ?? null })).filter(x => x.v != null);
  }

  /* ---------- 포맷 ---------- */
  const won = n => Math.round(Number(n) || 0).toLocaleString('ko-KR');
  /* 12,345,000 → '1,234만 5,000원', 100,000,000 → '1억원' */
  function korWon(n) {
    n = Math.round(Number(n) || 0); if (n <= 0) return '0원';
    const eok = Math.floor(n / 1e8), man = Math.floor(n % 1e8 / 1e4), rest = n % 1e4, parts = [];
    if (eok) parts.push(eok.toLocaleString('ko-KR') + '억');
    if (man) parts.push(man.toLocaleString('ko-KR') + '만');
    if (rest) parts.push(rest.toLocaleString('ko-KR'));
    return parts.join(' ') + '원';
  }
  const parseAmount = v => { const d = String(v ?? '').replace(/\D/g, ''); return d ? Math.min(+d, 1e12) : 0; }; // 원 단위 정수만
  const pct = v => (v == null ? '-' : (+v).toFixed(2).replace(/\.?0+$/, '') + '%');
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  function addMonths(d, k) {
    const t = d.getMonth() + k, y = d.getFullYear() + Math.floor(t / 12), m = ((t % 12) + 12) % 12;
    return new Date(y, m, Math.min(d.getDate(), new Date(y, m + 1, 0).getDate()));
  }

  /* ---------- 만기 알림 캘린더 파일 (.ics, 기기 안에서 생성) ---------- */
  function buildIcs({ title, date, note, stamp = new Date() }) {
    const d = ymd(date).replace(/-/g, ''), next = ymd(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)).replace(/-/g, '');
    const escTxt = s => String(s || '').replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\r?\n/g, '\\n');
    const st = stamp.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//cardfolio//rates//KO', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
      `UID:rates-${d}-${Math.abs(hash(title))}@cardfolio`, `DTSTAMP:${st}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`,
      `SUMMARY:${escTxt(title)}`, `DESCRIPTION:${escTxt(note)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escTxt(title)}`, 'TRIGGER:-P7D', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'].map(foldLine).join('\r\n') + '\r\n';
  }
  /* RFC 5545: 한 줄 75바이트 넘으면 줄바꿈+공백으로 접기 (한글이 잘리지 않게 글자 단위) */
  function foldLine(line) {
    const enc = c => (c.codePointAt(0) < 0x80 ? 1 : c.codePointAt(0) < 0x800 ? 2 : c.codePointAt(0) < 0x10000 ? 3 : 4);
    let out = '', len = 0;
    for (const ch of line) { const b = enc(ch); if (len + b > 75) { out += '\r\n '; len = 1; } out += ch; len += b; }
    return out;
  }
  function hash(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h; }

  /* ---------- 공유 문구 ---------- */
  function shareText(rows, o, asOf) {
    const head = `[${o.kind === 'deposit' ? '정기예금' : '적금'} ${termLabel(o.trm)} · ${o.kind === 'deposit' ? '' : '월 '}${korWon(o.amount)}] 세후 이자 TOP ${Math.min(3, rows.length)}`;
    const body = rows.slice(0, 3).map((x, i) => `${i + 1}. ${x.p.co} ${x.p.name} — ${pct(x.rate)} · 세후 ${won(x.res.net)}원`);
    return [head, ...body, `(${asOf} 금감원 공시 기준, 우대조건 확인 필요)`].join('\n');
  }

  /* ---------- 설정 저장 (localStorage, 실패해도 동작) ---------- */
  const LS = 'rates.v1', LS_FAV = 'rates.fav.v1';
  function loadSettings(storage) {
    try {
      const raw = JSON.parse(storage.getItem(LS) || '{}');
      const s = Object.assign({}, DEFAULTS, raw);
      s.amt = Object.assign({}, DEFAULTS.amt);
      for (const k of ['deposit', 'saving']) { const v = parseAmount(raw.amt && raw.amt[k]); if (v > 0) s.amt[k] = v; }
      s.trm = TERMS.includes(+s.trm) ? +s.trm : 12;
      s.tax = [0.154, 0.095, 0].includes(+s.tax) ? +s.tax : 0.154;
      if (!['deposit', 'saving'].includes(s.kind)) s.kind = 'deposit';
      if (!SORTS[s.sort]) s.sort = 'net';
      if (!['r1', 'r2'].includes(s.rate)) s.rate = 'r1';
      return s;
    } catch (e) { return JSON.parse(JSON.stringify(DEFAULTS)); }
  }
  function saveSettings(storage, s) { try { storage.setItem(LS, JSON.stringify(s)); return true; } catch (e) { return false; } }
  function loadFav(storage) { try { const f = JSON.parse(storage.getItem(LS_FAV) || '{}'); return f && typeof f === 'object' ? f : {}; } catch (e) { return {}; } }
  function saveFav(storage, f) { try { storage.setItem(LS_FAV, JSON.stringify(f)); return true; } catch (e) { return false; } }

  /* 예금 나눠 맡기기: 예금자보호 한도(금융사별 원금+이자 1억원) 안에서 금리 높은 금융사부터 배분.
     한 금융사 안에서는 금리 높은 상품부터 그 금융사의 남은 보호 한도만큼 채움(가입 한도·조건 지킴).
     10만원 단위로 배분하고 10만원 미만 자투리(dust)는 따로 알림. 최대 10개 금융사 */
  function splitPlan(products, o) {
    if (o.kind !== 'deposit' || !(o.amount > 0)) return null;
    const probe = pickOptions({ ...o, amount: Math.min(o.amount, PROTECT_LIMIT * 0.9), open: true });
    const byCo = new Map();
    for (const x of rankProducts(products, probe)) { if (!byCo.has(x.p.co)) byCo.set(x.p.co, []); byCo.get(x.p.co).push(x); }
    const cos = [...byCo.values()].map(list => list.sort((a, b) => b.rate - a.rate)).sort((a, b) => b[0].rate - a[0].rate);
    const target = Math.floor(o.amount / 1e5) * 1e5, plan = [];
    let left = target, used = 0;
    for (const list of cos) {
      if (left <= 0 || used >= 10) break;
      let room = PROTECT_LIMIT, took = false; // 이 금융사의 남은 보호 한도(원금+세전이자)
      for (const x of list) {
        if (left <= 0) break;
        const gain = x.op.type === '복리' ? Math.pow(1 + x.rate / 1200, o.trm) - 1 : x.rate / 100 * o.trm / 12;
        let cap = Math.floor(room / (1 + gain) / 1e5) * 1e5;
        if (x.p.maxLimit) cap = Math.min(cap, Math.floor(x.p.maxLimit / 1e5) * 1e5);
        const put = Math.min(left, cap);
        if (put < 1e5) continue;
        const res = afterTax('deposit', x.op.type, put, x.rate, o.trm, o.tax);
        plan.push({ p: x.p, op: x.op, rate: x.rate, amount: put, res });
        left -= put; room -= res.principal + res.gross; took = true;
      }
      if (took) used++;
    }
    if (used < 2) return null;
    return { plan, left, dust: o.amount - target, net: plan.reduce((a, y) => a + y.res.net, 0), institutions: used };
  }

  /* 화면 설정 → 순위 계산 옵션 */
  function toOptions(s, fav) {
    return {
      kind: s.kind, amount: s.amt[s.kind], trm: s.trm, tax: s.tax, rateKey: s.rate, sort: s.sort,
      groups: GROUPS.filter((g, i) => (i === 0 ? s.bank : s.sav)), open: s.open, online: s.online, q: s.q,
      fav: s.favOnly ? fav : null, byCo: s.byCo !== false
    };
  }
  /* 공시 기준월: 상품들의 공시 제출월(YYYYMM) 중 가장 많은 값 → '12월 공시' 같은 표기. 없으면 '' */
  function disclosureMonth(data) {
    const cnt = {};
    for (const k of ['deposit', 'saving']) for (const p of (data && data[k]) || []) if (/^\d{6}$/.test(p.month || '')) cnt[p.month] = (cnt[p.month] || 0) + 1;
    const top = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || b.localeCompare(a))[0];
    return top ? { ym: top, label: `${+top.slice(0, 4)}년 ${+top.slice(4)}월 공시` } : null;
  }
  const monthLabel = ym => (/^\d{6}$/.test(ym || '') ? `${+ym.slice(0, 4)}년 ${+ym.slice(4)}월` : '');
  function isStale(updatedAt, now = Date.now()) { return (now - new Date(updatedAt)) / 86400000 > 3; }

  const api = {
    TERMS, GROUPS, termLabel, DENY, PROTECT_LIMIT, DEFAULTS, grossInterest, afterTax, taxOf, overProtection, productKey, isOnline, restricted, floating, groupByCompany,
    rankProducts, pickTop, bestByTerm, termMaxR1, realYield, splitPlan, myInterest, trendSeries, won, korWon, parseAmount, pct, ymd, addMonths, buildIcs,
    shareText, loadSettings, saveSettings, loadFav, saveFav, toOptions, isStale, disclosureMonth, monthLabel
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RateCore = api;
})(typeof self !== 'undefined' ? self : this);
