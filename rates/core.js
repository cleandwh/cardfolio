/* 예금·적금 금리 비교 — 공통 로직 (본 앱 index.html · 위젯 widget.html · 테스트 test.mjs가 함께 사용)
   화면과 무관한 계산·정렬·포맷·저장만 둔다. 브라우저에서는 window.RateCore, Node에서는 module.exports */
(function (root) {
  'use strict';

  const TERMS = [6, 12, 24, 36];
  const GROUPS = ['은행', '저축은행'];
  const DENY = { '1': '누구나', '2': '서민전용', '3': '일부 제한' };
  const PROTECT_LIMIT = 100000000; // 예금자보호 한도: 1인당 금융회사별 원금+이자 1억원 (2025-09-01 시행)
  const DEFAULTS = {
    kind: 'deposit', amt: { deposit: 10000000, saving: 500000 }, trm: 12, tax: 0.154,
    rate: 'r1', sort: 'net', bank: true, sav: true, open: false, online: false, favOnly: false, q: '', myRate: ''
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
  function afterTax(kind, type, amount, rate, n, taxRate) {
    const gross = grossInterest(kind, type, amount, rate, n), tax = Math.floor(gross * taxRate);
    const principal = kind === 'deposit' ? amount : amount * n;
    return { gross, tax, net: gross - tax, payout: principal + gross - tax, principal };
  }
  /* 예금자보호 한도를 넘는지 (원금 + 세전이자 기준) */
  const overProtection = res => res.principal + res.gross > PROTECT_LIMIT;

  /* ---------- 상품 선택·정렬 ---------- */
  const productKey = p => `${p.co}|${p.code}`;
  const isOnline = p => /인터넷|스마트폰|모바일|비대면|전화/.test(p.joinWay || '');
  function passFilters(p, o) {
    if (!o.groups.includes(p.grp)) return false;
    if (o.open && p.deny !== '1') return false;
    if (o.online && !isOnline(p)) return false;
    if (o.fav && !o.fav[productKey(p)]) return false;
    const q = (o.q || '').trim().toLowerCase();
    return !q || (p.co + ' ' + p.name).toLowerCase().includes(q);
  }
  /* 상품 하나에서 해당 기간 옵션 중 세후 이자가 가장 큰 것 */
  function bestOption(p, o) {
    let best = null, maxR1 = null, maxR2 = null;
    for (const op of p.opts) {
      if (op.trm !== o.trm) continue;
      if (op.r1 != null && (maxR1 == null || op.r1 > maxR1)) maxR1 = op.r1;
      const top = op.r2 ?? op.r1;
      if (top != null && (maxR2 == null || top > maxR2)) maxR2 = top;
      const rate = o.rateKey === 'r2' ? (op.r2 ?? op.r1) : op.r1;
      if (rate == null) continue;
      const res = afterTax(o.kind, op.type, o.amount, rate, o.trm, o.tax);
      if (!best || res.net > best.res.net) best = { op, rate, res };
    }
    if (best) { best.maxR1 = maxR1; best.maxR2 = maxR2; } // 정렬용: 이 기간 옵션 중 가장 높은 기본·최고 금리
    return best;
  }
  const SORTS = {
    net: (a, b) => b.res.net - a.res.net || b.rate - a.rate,
    r1: (a, b) => (b.maxR1 ?? -1) - (a.maxR1 ?? -1) || b.res.net - a.res.net,
    r2: (a, b) => (b.maxR2 ?? -1) - (a.maxR2 ?? -1) || b.res.net - a.res.net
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
  /* 기간별 1위 (기간 비교 차트용) */
  function bestByTerm(products, o) {
    return TERMS.map(trm => { const r = rankProducts(products, { ...o, trm })[0]; return { trm, top: r || null }; });
  }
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
  const parseAmount = v => { const n = Math.round(parseFloat(String(v ?? '').replace(/[^\d.]/g, ''))); return isFinite(n) ? n : 0; };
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
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n';
  }
  function hash(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h; }

  /* ---------- 공유 문구 ---------- */
  function shareText(rows, o, asOf) {
    const head = `[${o.kind === 'deposit' ? '정기예금' : '적금'} ${o.trm}개월 · ${o.kind === 'deposit' ? '' : '월 '}${korWon(o.amount)}] 세후 이자 TOP ${Math.min(3, rows.length)}`;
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

  /* 화면 설정 → 순위 계산 옵션 */
  function toOptions(s, fav) {
    return {
      kind: s.kind, amount: s.amt[s.kind], trm: s.trm, tax: s.tax, rateKey: s.rate, sort: s.sort,
      groups: GROUPS.filter((g, i) => (i === 0 ? s.bank : s.sav)), open: s.open, online: s.online, q: s.q,
      fav: s.favOnly ? fav : null
    };
  }
  function isStale(updatedAt, now = Date.now()) { return (now - new Date(updatedAt)) / 86400000 > 3; }

  const api = {
    TERMS, GROUPS, DENY, PROTECT_LIMIT, DEFAULTS, grossInterest, afterTax, overProtection, productKey, isOnline,
    rankProducts, bestByTerm, myInterest, trendSeries, won, korWon, parseAmount, pct, ymd, addMonths, buildIcs,
    shareText, loadSettings, saveSettings, loadFav, saveFav, toOptions, isStale
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RateCore = api;
})(typeof self !== 'undefined' ? self : this);
