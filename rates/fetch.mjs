// 금융감독원 금융상품한눈에 오픈API에서 정기예금·적금 금리를 모아 rates/data.json으로 저장.
// 실행: FSS_API_KEY=인증키 node rates/fetch.mjs   (Node.js 18 이상, 추가 설치 없음)
// 실패하면 기존 data.json을 그대로 두고 종료 코드 1로 끝냄.
import { writeFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const KEY = process.env.FSS_API_KEY;
const BASE = process.env.FSS_BASE || 'https://finlife.fss.or.kr/finlifeapi'; // 테스트 때만 바꿈
const OUT = fileURLToPath(new URL('./data.json', import.meta.url));
const KINDS = { deposit: 'depositProductsSearch.json', saving: 'savingProductsSearch.json' };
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
const n = v => (v === null || v === undefined || v === '' || isNaN(+v) ? null : +v);

async function collect(kind, grp) {
  const base = [], opts = [];
  let page = 1, max = 1;
  do {
    const r = await getPage(kind, grp, page);
    base.push(...(r.baseList || [])); opts.push(...(r.optionList || []));
    max = +r.max_page_no || 1;
    page++;
  } while (page <= max && page <= 50);
  const byKey = new Map();
  for (const b of base) {
    byKey.set(`${b.fin_co_no}|${b.fin_prdt_cd}`, {
      grp: GROUPS[grp], co: s(b.kor_co_nm), name: s(b.fin_prdt_nm), code: s(b.fin_prdt_cd),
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

try {
  const data = { updatedAt: new Date().toISOString(), source: '금융감독원 금융상품한눈에', deposit: [], saving: [] };
  for (const kind of Object.keys(KINDS)) for (const grp of Object.keys(GROUPS)) {
    const list = await collect(kind, grp);
    console.log(`${kind} ${GROUPS[grp]}: ${list.length}개 상품`);
    data[kind].push(...list);
  }
  if (!data.deposit.length || !data.saving.length) throw new Error('수집된 상품이 0개 — 기존 파일을 유지합니다.');
  writeFileSync(OUT + '.tmp', JSON.stringify(data));
  renameSync(OUT + '.tmp', OUT);
  console.log(`저장 완료: 예금 ${data.deposit.length}개 · 적금 ${data.saving.length}개`);
} catch (e) {
  console.error('수집 실패:', e.message);
  if (/fetch failed|ENOTFOUND|ECONNRESET|timeout|HTTP 403/i.test(e.message)) console.error('→ 이 서버에서 금감원 API에 접속하지 못했을 수 있습니다. 국내 PC/노트20에서 같은 명령으로 실행해 보세요.');
  process.exit(1);
}
