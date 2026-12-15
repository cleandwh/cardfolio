// 금융감독원 금융상품한눈에 오픈API에서 정기예금·적금 금리를 모아 rates/data.json으로 저장.
// 실행: FSS_API_KEY=인증키 node rates/fetch.mjs   (Node.js 18 이상, 추가 설치 없음)
// 실패하면 기존 data.json을 그대로 두고 종료 코드 1로 끝냄.
import { writeFileSync, renameSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const KEY = process.env.FSS_API_KEY;
const BASE = process.env.FSS_BASE || 'https://finlife.fss.or.kr/finlifeapi'; // 테스트 때만 바꿈
const OUT = fileURLToPath(new URL('./data.json', import.meta.url));
const HIST = fileURLToPath(new URL('./history.json', import.meta.url)); // 날짜별 최고금리 (추이 그래프용)
const KINDS = { deposit: 'depositProductsSearch.json', saving: 'savingProductsSearch.json', company: 'companySearch.json' };
const PRODUCT_KINDS = ['deposit', 'saving'];
const MAX_PAGES = 100;
const rawKeys = {}; // 응답 형식 확인용: 종류별 첫 상품·옵션의 항목 이름
const GROUPS = { '020000': '은행', '030300': '저축은행' };

if (!KEY) { console.error('FSS_API_KEY 환경변수가 없습니다. (GitHub: Settings → Secrets → Actions 에 등록)'); process.exit(1); }

async function getPage(kind, grp, page) {
  const url = `${BASE}/${KINDS[kind]}?auth=${encodeURIComponent(KEY)}&topFinGrpNo=${grp}&pageNo=${page}`;
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      const r = body && body.result;
      if (!r) throw new Error('응답에 result가 없음');
      if (r.err_cd !== '000') throw new Error(`API 오류 ${r.err_cd}: ${r.err_msg}`); // 키 오류 등은 재시도해도 같음
      return r;
    } catch (e) {
      lastErr = e;
      if (/API 오류/.test(e.message)) break;
      await new Promise(ok => setTimeout(ok, 2000 * attempt));
    }
  }
  throw new Error(`${kind}/${GROUPS[grp]} ${page}페이지: ${lastErr.message}`);
}

const s = v => (v == null ? '' : String(v).trim());
const s1 = v => s(v).replace(/\s+/g, ' '); // 한 줄로 (상품명·회사명에 줄바꿈이 섞여 오는 경우)
const n = v => (v === null || v === undefined || v === '' || isNaN(+v) ? null : +v);

async function collect(kind, grp) {
  const base = [], opts = [];
  let page = 1, max = 1;
  do {
    const r = await getPage(kind, grp, page);
    base.push(...(r.baseList || [])); opts.push(...(r.optionList || []));
    if (!rawKeys[kind] && r.baseList?.[0]) rawKeys[kind] = { base: Object.keys(r.baseList[0]), option: Object.keys(r.optionList?.[0] || {}) };
    max = +r.max_page_no || 1;
    page++;
    if (page > MAX_PAGES && max >= page) throw new Error(`페이지가 ${MAX_PAGES}개를 넘음 — MAX_PAGES를 늘리세요`);
  } while (page <= max);
  const byKey = new Map();
  for (const b of base) {
    byKey.set(`${b.fin_co_no}|${b.fin_prdt_cd}`, {
      grp: GROUPS[grp], coNo: s(b.fin_co_no), co: s1(b.kor_co_nm), name: s1(b.fin_prdt_nm), code: s(b.fin_prdt_cd),
      joinWay: s(b.join_way), deny: s(b.join_deny), member: s(b.join_member), spcl: s(b.spcl_cnd),
      mtrt: s(b.mtrt_int), etc: s(b.etc_note), maxLimit: n(b.max_limit), month: s(b.dcls_month), opts: []
    });
  }
  for (const o of opts) {
    const p = byKey.get(`${o.fin_co_no}|${o.fin_prdt_cd}`);
    if (!p || n(o.save_trm) == null) continue;
    p.opts.push({ trm: n(o.save_trm), type: s(o.intr_rate_type_nm) || (o.intr_rate_type === 'M' ? '복리' : '단리'), rsrv: s(o.rsrv_type_nm), r1: n(o.intr_rate), r2: n(o.intr_rate2) });
  }
  return [...byKey.values()].filter(p => p.opts.length);
}

/* 금융사 홈페이지·대표전화 (가입하러 가기 버튼용). 실패해도 금리 수집은 그대로 진행 */
async function addCompanyInfo(data) {
  const info = new Map();
  try {
    for (const grp of Object.keys(GROUPS)) {
      let page = 1, max = 1;
      do { const r = await getPage('company', grp, page); for (const b of r.baseList || []) info.set(s(b.fin_co_no), { url: s(b.homp_url), tel: s(b.cal_tel) }); max = +r.max_page_no || 1; page++; } while (page <= max && page <= MAX_PAGES);
    }
  } catch (e) { console.error('금융사 정보 수집 실패(금리는 계속 저장):', e.message); }
  let n = 0;
  for (const kind of PRODUCT_KINDS) for (const p of data[kind]) {
    const c = info.get(p.coNo); if (!c) continue;
    if (/^https?:\/\//i.test(c.url)) p.url = c.url; else if (/^www\./i.test(c.url)) p.url = 'https://' + c.url;
    if (/^[\d-]{7,15}$/.test(c.tel)) p.tel = c.tel;
    n++;
  }
  console.log(`금융사 정보 연결: ${n}개 상품`);
}

/* 실행 결과 요약: 콘솔 + GitHub Actions 요약 화면 (응답 형식·금리 범위가 상식적인지 사람이 바로 확인) */
function report(data) {
  const lines = ['## 금리 수집 결과', '', `수집 시각: ${data.updatedAt}`, ''];
  for (const kind of PRODUCT_KINDS) {
    const list = data[kind], opts = list.flatMap(p => p.opts.map(o => ({ p, o })));
    const r1 = opts.map(x => x.o.r1).filter(v => v != null);
    lines.push(`### ${kind === 'deposit' ? '정기예금' : '적금'}: 상품 ${list.length}개 (은행 ${list.filter(p => p.grp === '은행').length} · 저축은행 ${list.filter(p => p.grp === '저축은행').length}), 금리 옵션 ${opts.length}개`);
    lines.push(`- 기본금리 범위: ${Math.min(...r1)}% ~ ${Math.max(...r1)}% · 기간 종류: ${[...new Set(opts.map(x => x.o.trm))].sort((a, b) => a - b).join(', ')}개월 · 이자 방식: ${[...new Set(opts.map(x => x.o.type))].join(', ')}${kind === 'saving' ? ' · 적립 방식: ' + [...new Set(opts.map(x => x.o.rsrv))].join(', ') : ''}`);
    lines.push(`- 홈페이지 연결: ${list.filter(p => p.url).length}개 · 가입 한도 있음: ${list.filter(p => p.maxLimit).length}개 · 가입 제한 구분값: ${JSON.stringify(list.reduce((a, p) => (a[p.deny] = (a[p.deny] || 0) + 1, a), {}))}`);
    lines.push('', '| 12개월 기본금리 TOP 5 | 금융사 | 기본 | 최고 |', '|---|---|---|---|');
    opts.filter(x => x.o.trm === 12 && x.o.r1 != null).sort((a, b) => b.o.r1 - a.o.r1).slice(0, 5)
      .forEach(x => lines.push(`| ${x.p.name} | ${x.p.co} | ${x.o.r1}% | ${x.o.r2 != null ? x.o.r2 + '%' : '-'} |`));
    if (rawKeys[kind]) lines.push('', `응답 항목(상품): ${rawKeys[kind].base.join(', ')}`, `응답 항목(옵션): ${rawKeys[kind].option.join(', ')}`);
    lines.push('');
  }
  const text = lines.join('\n');
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) { try { writeFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n', { flag: 'a' }); } catch (e) { /* 요약 실패는 무시 */ } }
}

function writeAtomic(file, text) { writeFileSync(file + '.tmp', text); renameSync(file + '.tmp', file); }
/* 오늘(한국 날짜) 금융권·기간별 최고 기본금리(r1)·최고 우대금리(r2)를 history.json에 추가. 같은 날 다시 돌면 덮어씀, 최대 2년 보관 */
function appendHistory(data) {
  let hist = { days: [] };
  try { if (existsSync(HIST)) { const h = JSON.parse(readFileSync(HIST, 'utf8')); if (Array.isArray(h.days)) hist = h; } } catch (e) { console.error('history.json을 읽지 못해 새로 만듭니다.'); }
  const d = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), day = { d };
  for (const kind of ['deposit', 'saving']) {
    day[kind] = {};
    for (const p of data[kind]) for (const o of p.opts) {
      const g = (day[kind][p.grp] ||= {}), t = (g[o.trm] ||= { r1: null, r2: null });
      if (o.r1 != null && (t.r1 == null || o.r1 > t.r1)) t.r1 = o.r1;
      const r2 = o.r2 ?? o.r1;
      if (r2 != null && (t.r2 == null || r2 > t.r2)) t.r2 = r2;
    }
  }
  hist.days = hist.days.filter(x => x.d !== d).concat(day).sort((a, b) => a.d.localeCompare(b.d)).slice(-730);
  return hist;
}

try {
  const data = { updatedAt: new Date().toISOString(), source: '금융감독원 금융상품한눈에', deposit: [], saving: [] };
  for (const kind of PRODUCT_KINDS) for (const grp of Object.keys(GROUPS)) {
    const list = await collect(kind, grp);
    console.log(`${kind} ${GROUPS[grp]}: ${list.length}개 상품`);
    if (!list.length) throw new Error(`${kind} ${GROUPS[grp]} 상품이 0개 — 응답 이상으로 보고 기존 파일을 유지합니다.`);
    data[kind].push(...list);
  }
  await addCompanyInfo(data);
  writeAtomic(OUT, JSON.stringify(data));
  writeAtomic(HIST, JSON.stringify(appendHistory(data)));
  console.log(`저장 완료: 예금 ${data.deposit.length}개 · 적금 ${data.saving.length}개`);
  report(data);
} catch (e) {
  console.error('수집 실패:', e.message);
  if (/fetch failed|ENOTFOUND|ECONNRESET|timeout|HTTP 403/i.test(e.message)) console.error('→ 이 서버에서 금감원 API에 접속하지 못했을 수 있습니다. 국내 PC/노트20에서 같은 명령으로 실행해 보세요.');
  process.exit(1);
}
