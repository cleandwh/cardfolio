// 금리 비교 자동 테스트 — 실행: node rates/test.mjs  (추가 설치 없음, 실제 금감원 API·인증키 불필요)
// 1) core.js 계산·정렬·포맷  2) fetch.mjs를 가짜 API(같은 응답 형식)로 실행: 여러 페이지·이력·오류 시 기존 파일 유지
import { createRequire } from 'node:module';
import { mkdtempSync, copyFileSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import http from 'node:http';

const here = dirname(fileURLToPath(import.meta.url));
const C = createRequire(import.meta.url)(join(here, 'core.js'));
let fails = 0, count = 0;
const ok = (name, cond, detail) => { count++; if (!cond) fails++; console.log(`${cond ? '  ✓' : '  ✗'} ${name}${!cond && detail !== undefined ? ' → ' + JSON.stringify(detail) : ''}`); };

console.log('계산');
ok('예금 1천만·연3%·12개월 단리 세전 300,000원', C.grossInterest('deposit', '단리', 1e7, 3, 12) === 300000);
ok('예금 월복리 304,160원', C.grossInterest('deposit', '복리', 1e7, 3, 12) === 304160, C.grossInterest('deposit', '복리', 1e7, 3, 12));
ok('적금 월50만·연4%·12개월 단리 세전 130,000원', C.grossInterest('saving', '단리', 5e5, 4, 12) === 130000);
ok('적금 월복리 131,602원', C.grossInterest('saving', '복리', 5e5, 4, 12) === 131602, C.grossInterest('saving', '복리', 5e5, 4, 12));
const t = C.afterTax('saving', '단리', 5e5, 4, 12, 0.154);
ok('세금 20,020 / 세후 109,980 / 수령 6,109,980', t.tax === 20020 && t.net === 109980 && t.payout === 6109980, t);
ok('세금우대 9.5% = 9% + 0.5%', C.afterTax('deposit', '단리', 1e7, 3, 12, 0.095).tax === 28500);
ok('원천징수: 소득세·지방세 각각 10원 미만 버림 (123,457원 → 19,000원)', C.taxOf(123457, 0.154) === 19000 && C.taxOf(130000, 0.154) === 20020 && C.taxOf(5000, 0) === 0, C.taxOf(123457, 0.154));
ok('잘못된 입력은 0', C.grossInterest('deposit', '단리', 0, 3, 12) === 0 && C.grossInterest('deposit', '단리', 1e7, -1, 12) === 0);
ok('예금자보호 1억 초과 판정', C.overProtection(C.afterTax('deposit', '단리', 99e6, 3, 12, 0.154)) && !C.overProtection(C.afterTax('deposit', '단리', 9e7, 3, 12, 0.154)));

console.log('정렬·필터');
const P = [
  { grp: '은행', co: 'A은행', code: 'a', name: 'A예금', deny: '1', joinWay: '인터넷,스마트폰', opts: [{ trm: 12, type: '단리', r1: 3, r2: 3.5 }, { trm: 12, type: '복리', r1: 3, r2: null }, { trm: 6, type: '단리', r1: 2.8, r2: 2.8 }] },
  { grp: '저축은행', co: 'B저축', code: 'b', name: 'B예금', deny: '2', joinWay: '영업점', opts: [{ trm: 12, type: '단리', r1: 3.4, r2: 3.4 }] },
  { grp: '은행', co: 'C은행', code: 'c', name: 'C예금', deny: '1', joinWay: '영업점', opts: [{ trm: 6, type: '단리', r1: 9, r2: 9 }] }
];
const base = { kind: 'deposit', amount: 1e7, trm: 12, tax: 0.154, rateKey: 'r1', sort: 'net', groups: ['은행', '저축은행'], open: false, online: false, q: '', fav: null };
const names = o => C.rankProducts(P, { ...base, ...o }).map(x => x.p.co).join();
ok('세후 이자순: B > A, 기간 다른 C 제외', names({}) === 'B저축,A은행', names({}));
ok('상품 안에서 더 유리한 복리 옵션 선택', C.rankProducts(P, base)[1].op.type === '복리');
ok('우대금리 기준이면 A(3.5%) 1위', names({ rateKey: 'r2' }).startsWith('A은행'));
ok('최고금리순 정렬', names({ sort: 'r2' }).startsWith('A은행'));
ok('누구나 가입만', names({ open: true }) === 'A은행');
ok('비대면만', names({ online: true }) === 'A은행');
ok('은행만', names({ groups: ['은행'] }) === 'A은행');
ok('검색', names({ q: 'b저' }) === 'B저축');
ok('찜만', names({ fav: { 'A은행|a': {} } }) === 'A은행');
ok('가입 조건 판별', C.restricted({ name: '아이 키움 적금', deny: '1' }) && C.restricted({ name: '정기예금', member: '만 19세~34세', deny: '1' }) && C.restricted({ name: '예금', deny: '2' }) && !C.restricted({ name: 'e-정기예금', member: '실명의 개인', deny: '1' }));
const Q = [
  { grp: '은행', co: 'K', code: 'k', name: '아이 키움 예금', deny: '1', joinWay: '인터넷', opts: [{ trm: 12, type: '단리', r1: 5, r2: 5 }] },
  { grp: '은행', co: 'L', code: 'l', name: '한도 예금', deny: '1', joinWay: '인터넷', maxLimit: 1e6, opts: [{ trm: 12, type: '단리', r1: 4.5, r2: 4.5 }] },
  { grp: '은행', co: 'M', code: 'm', name: '보통 예금', deny: '1', joinWay: '인터넷', opts: [{ trm: 12, type: '단리', r1: 3, r2: 3 }] }];
const pk = C.pickTop(Q, base);
ok('추천 1위는 조건·한도 없는 상품(M), 더 높던 조건부 상품 1개 건너뜀', pk.top.p.co === 'M' && pk.skipped === 1, [pk.top.p.co, pk.skipped]);
ok('한도 넘는 금액은 한도까지만 이자 계산', (x => x.capped && x.res.principal === 1e6)(C.rankProducts(Q, base).find(x => x.p.co === 'L')));
ok('추천은 목록 정렬·검색·찜과 무관', C.pickTop(Q, { ...base, sort: 'r1', q: 'zzz', fav: {} }).top.p.co === 'M');
ok('누구나 가입 필터는 이름 속 조건도 제외', C.rankProducts(Q, { ...base, open: true }).every(x => x.p.co !== 'K'));
ok('찜 비교 기준: 그 기간 최고 기본금리', C.termMaxR1(P[0], 12) === 3 && C.termMaxR1(P[0], 24) === null);
ok('적금 실제 수익률(넣은 돈 전체 대비)', Math.abs(C.realYield(C.afterTax('saving', '단리', 5e5, 4, 12, 0), 12) - 2.17) < 0.01);
const S2 = [
  { grp: '저축은행', co: 'S1', code: 's1', name: '예금1', deny: '1', joinWay: '인터넷', opts: [{ trm: 12, type: '단리', r1: 4, r2: 4 }] },
  { grp: '저축은행', co: 'S1', code: 's1b', name: '예금1-2', deny: '1', joinWay: '인터넷', opts: [{ trm: 12, type: '단리', r1: 3.9, r2: 3.9 }] },
  { grp: '은행', co: 'B2', code: 'b2', name: '예금2', deny: '1', joinWay: '인터넷', maxLimit: 3e7, opts: [{ trm: 12, type: '단리', r1: 3.5, r2: 3.5 }] },
  { grp: '은행', co: 'B3', code: 'b3', name: '청년 예금', deny: '1', joinWay: '인터넷', opts: [{ trm: 12, type: '단리', r1: 6, r2: 6 }] },
  { grp: '은행', co: 'B4', code: 'b4', name: '예금4', deny: '1', joinWay: '인터넷', opts: [{ trm: 12, type: '단리', r1: 3, r2: 3 }] }];
const sp = C.splitPlan(S2, { ...base, amount: 15e7 });
ok('나눠 맡기기: 금융사당 1곳·조건 상품 제외·한도 지킴·전액 배분', sp && sp.plan.map(y => y.p.co).join() === 'S1,B2,B4' && sp.left === 0 && sp.plan[1].amount === 3e7 && sp.plan.reduce((a, y) => a + y.amount, 0) === 15e7, sp && sp.plan.map(y => [y.p.co, y.amount]));
ok('나눠 맡기기: 각 금융사 원금+이자 1억 이하, 10만원 단위', sp && sp.plan.every(y => y.res.principal + y.res.gross <= 1e8 && y.amount % 1e5 === 0));
ok('가입 조건 오탐 없음: 만 19세 이상·개인 및 개인사업자·법인 제외·외국인 포함·아이엠뱅크', ['만 19세 이상 실명의 개인', '실명의 개인 및 개인사업자', '개인 (법인 제외)', '내국인 및 외국인 거주자'].every(m => !C.restricted({ name: '정기예금', member: m, deny: '1' })) && !C.restricted({ name: '아이엠 정기예금', member: '', deny: '1' }) && !C.restricted({ name: '하이아이 예금', member: '', deny: '1' }));
ok('가입 조건 판별: 만 65세 이상·개인사업자·청년·만 19~34세', C.restricted({ name: '예금', member: '만 65세 이상', deny: '1' }) && C.restricted({ name: '예금', member: '개인사업자', deny: '1' }) && C.restricted({ name: '청년도약 예금', deny: '1' }) && C.restricted({ name: '예금', member: '만 19세~34세', deny: '1' }) && C.restricted({ name: '아이 키움 적금', deny: '1' }));
const S3 = [
  { grp: '은행', co: 'X', code: 'x1', name: '특판', deny: '1', joinWay: '인터넷', maxLimit: 5e7, opts: [{ trm: 12, type: '단리', r1: 5, r2: 5 }] },
  { grp: '은행', co: 'X', code: 'x2', name: '일반', deny: '1', joinWay: '인터넷', opts: [{ trm: 12, type: '단리', r1: 4, r2: 4 }] },
  { grp: '은행', co: 'Y', code: 'y', name: '예금', deny: '1', joinWay: '인터넷', opts: [{ trm: 12, type: '단리', r1: 3, r2: 3 }] },
  { grp: '은행', co: 'Z', code: 'z', name: '소액', deny: '1', joinWay: '인터넷', maxLimit: 5e4, opts: [{ trm: 12, type: '단리', r1: 6, r2: 6 }] },
  { grp: '은행', co: 'Z', code: 'z2', name: '일반', deny: '1', joinWay: '인터넷', opts: [{ trm: 12, type: '단리', r1: 3.5, r2: 3.5 }] }];
const sp3 = C.splitPlan(S3, { ...base, amount: 250012345 });
const sumBy = co => sp3.plan.filter(y => y.p.co === co).reduce((a, y) => a + y.amount, 0);
ok('나눠 맡기기: 한 금융사에서 한도 상품 + 다른 상품으로 보호 한도까지 채움', sp3 && sumBy('X') === 5e7 + 45.6e6 && sp3.plan.filter(y => y.p.co === 'X').length === 2, sp3 && sp3.plan.map(y => [y.p.co, y.p.code, y.amount]));
ok('나눠 맡기기: 소액 한도 상품만 막혀도 그 금융사의 다른 상품 사용', sp3 && sumBy('Z') > 0);
ok('나눠 맡기기: 10만원 단위·자투리 따로·금융사별 보호 한도 지킴', sp3 && sp3.plan.every(y => y.amount % 1e5 === 0) && sp3.dust === 12345 && sp3.left === 0 && ['X', 'Y', 'Z'].every(co => sp3.plan.filter(y => y.p.co === co).reduce((a, y) => a + y.res.principal + y.res.gross, 0) <= 1e8), sp3 && [sp3.dust, sp3.left]);
ok('나눠 맡기기: 1억 이하·적금은 해당 없음', C.splitPlan(S2, { ...base, amount: 5e7 }) === null && C.splitPlan(S2, { ...base, kind: 'saving', amount: 15e7 }) === null);
const bt = C.bestByTerm(P, base);
const btOf = m => bt.find(b => b.trm === m);
ok('기간별 1위: 6개월 C(9%), 24개월 없음, 1·3개월 포함', btOf(6).top.p.co === 'C은행' && btOf(24).top === null && bt.map(b => b.trm).join() === '1,3,6,12,24,36', bt.map(b => [b.trm, b.top && b.top.p.co]));
ok('실데이터 유형: 생일·반려동물·첫거래·무주택·중소기업·간지는 조건 있음', ['적금 가입월과 주민등록상 생일 기준월이 일치하는 고객', '반려동물을 키우는 지점방문고객(개인)', '실명의 개인중 첫거래 또는 장기미거래 고객', '19세 이상 무주택 개인', '중소기업에서 근무하는 실명의 개인', '가입연도 12간지띠에 해당되는 고객', '19~39세'].every(m => C.restricted({ name: '적금', member: m, deny: '1' })));
ok('일부제한(3)이라도 일반 성인·직장인이면 조건 없음', !C.restricted({ name: 'NH직장인월복리적금', member: '만18세이상 개인', deny: '3' }) && !C.restricted({ name: '직장인YES 정기적금', member: '개인 (직장인)', deny: '3' }) && !C.restricted({ name: '잔돈적금', member: '제한없음', deny: '3' }) && C.restricted({ name: '희망 정기적금', member: '기초생활수급자', deny: '2' }));
ok('회전·변동금리 판별', C.floating({ name: 'e-회전정기예금' }) && C.floating({ name: 'OK e-안심앱플러스정기예금6 (변동금리)' }) && !C.floating({ name: 'e-정기예금', mtrt: '만기 후 1개월 50%' }));
const T = [
  { grp: '저축은행', co: 'C', code: 'c1', name: '정기예금_본점', deny: '1', joinWay: '영업점', opts: [{ trm: 12, type: '단리', r1: 4.3, r2: 4.3 }] },
  { grp: '저축은행', co: 'O', code: 'o1', name: '회전정기예금', deny: '1', joinWay: '스마트폰', opts: [{ trm: 12, type: '단리', r1: 4.3, r2: 4.3 }] },
  { grp: '저축은행', co: 'C', code: 'c2', name: 'E-정기예금', deny: '1', joinWay: '인터넷,스마트폰', opts: [{ trm: 12, type: '단리', r1: 4.3, r2: 4.3 }] }];
ok('이자가 같으면 비대면·고정금리 상품이 앞', C.rankProducts(T, base).map(x => x.p.code).join() === 'c2,o1,c1' && C.pickTop(T, base).top.p.code === 'c2', C.rankProducts(T, base).map(x => x.p.code));
const g = C.groupByCompany([{ p: { co: 'A' } }, { p: { co: 'B' } }, { p: { co: 'A' } }, { p: { co: 'A' } }]);
ok('금융사별 묶기: 첫 상품만 남고 나머지는 more', g.length === 2 && g[0].more.length === 2 && g[1].more.length === 0);
ok('내 금리 비교', C.myInterest(base, '2.5').net === 211500 && C.myInterest(base, '') === null);

console.log('포맷·기타');
ok('korWon', C.korWon(12345000) === '1,234만 5,000원' && C.korWon(1e8) === '1억원' && C.korWon(150000000) === '1억 5,000만원', [C.korWon(12345000), C.korWon(1e8)]);
ok('parseAmount: 숫자만(원 단위)', C.parseAmount('10,000,000원') === 1e7 && C.parseAmount('') === 0 && C.parseAmount('1.000.000') === 1e6);
ok('pct', C.pct(3) === '3%' && C.pct(3.45) === '3.45%' && C.pct(3.10) === '3.1%' && C.pct(null) === '-');
ok('addMonths 말일 보정', C.ymd(C.addMonths(new Date(2026, 0, 31), 1)) === '2026-02-28');
const ics = C.buildIcs({ title: '[만기] A은행, 예금; 테스트', date: new Date(2027, 11, 7), note: '줄1\n줄2 ' + '아주 긴 설명 문장입니다. '.repeat(8), stamp: new Date(Date.UTC(2026, 11, 7)) });
ok('ics: 한 줄 75바이트 이하로 접기', ics.split('\r\n').every(l => Buffer.byteLength(l) <= 75));
ok('ics: 종일 일정·7일 전 알림·특수문자 이스케이프', ics.includes('DTSTART;VALUE=DATE:20271207') && ics.includes('DTEND;VALUE=DATE:20271208') && ics.includes('TRIGGER:-P7D') && ics.replace(/\r\n /g, '').includes('A은행\\, 예금\\; 테스트') && ics.replace(/\r\n /g, '').includes('줄1\\n줄2') && ics.split('\r\n').length > 10);
const mem = (() => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); } }; })();
ok('설정 기본값', C.loadSettings(mem).trm === 12 && C.loadSettings(mem).amt.deposit === 1e7);
mem.setItem('rates.v1', JSON.stringify({ trm: 99, tax: 'x', kind: 'zzz', amt: { deposit: '5,000' } }));
ok('잘못된 저장값은 기본값으로 교정', (s => s.trm === 12 && s.tax === 0.154 && s.kind === 'deposit' && s.amt.deposit === 5000)(C.loadSettings(mem)));
mem.setItem('rates.v1', '{깨진 JSON');
ok('깨진 저장값에도 동작', C.loadSettings(mem).kind === 'deposit');
ok('갱신 지연 판정(3일 초과)', C.isStale(new Date(Date.now() - 4 * 864e5).toISOString()) && !C.isStale(new Date().toISOString()));
ok('추이 시리즈', C.trendSeries({ days: [{ d: '2026-12-06', deposit: { 은행: { 12: { r1: 3 } } } }, { d: '2026-12-07', deposit: { 은행: { 12: { r1: 3.1 } } } }] }, 'deposit', '은행', 12).map(x => x.v).join() === '3,3.1');
ok('기간 표기: 12→1년, 6→6개월', C.termLabel(12) === '1년' && C.termLabel(36) === '3년' && C.termLabel(6) === '6개월' && C.termLabel(1) === '1개월');
ok('공시 기준월: 가장 많은 제출월', (d => d.ym === '202612' && d.label === '2026년 12월 공시')(C.disclosureMonth({ deposit: [{ month: '202612' }, { month: '202612' }, { month: '202611' }], saving: [] })) && C.disclosureMonth({ deposit: [], saving: [] }) === null && C.monthLabel('202601') === '2026년 1월' && C.monthLabel('') === '');
ok('공유 문구', C.shareText(C.rankProducts(P, base), base, '12월 7일').startsWith('[정기예금 1년 · 1,000만원] 세후 이자 TOP 2'));

/* ---------- 수집 스크립트: 가짜 API ---------- */
console.log('수집 스크립트 (가짜 API)');
const mock = mode => http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), kind = u.pathname.includes('deposit') ? 'D' : 'S', grp = u.searchParams.get('topFinGrpNo'), page = +u.searchParams.get('pageNo');
  let result;
  if (u.searchParams.get('auth') !== 'TESTKEY') result = { err_cd: '010', err_msg: '미등록된 인증키입니다.' };
  else if (u.pathname.includes('company')) result = { err_cd: '000', max_page_no: 1, baseList: [{ fin_co_no: 'F1', homp_url: 'www.test-bank.co.kr', cal_tel: '1588-0000' }, { fin_co_no: 'F2', homp_url: 'javascript:alert(1)', cal_tel: '<b>' }] };
  else if (mode === 'empty' && grp === '030300') result = { err_cd: '000', max_page_no: 1, baseList: [], optionList: [] };
  else {
    const maxp = kind === 'D' && grp === '020000' ? 2 : 1, co = `${grp === '020000' ? '테스트은행' : '테스트저축은행'}${page}`, code = `${kind}${grp}${page}`;
    result = { err_cd: '000', err_msg: '정상', max_page_no: maxp, now_page_no: page,
      baseList: [{ fin_co_no: 'F' + page, fin_prdt_cd: code, kor_co_nm: co, fin_prdt_nm: '상품' + page, join_way: '인터넷', join_deny: '1', join_member: '개인', spcl_cnd: '없음', mtrt_int: '', etc_note: '', max_limit: null, dcls_month: '202612' }],
      optionList: [{ fin_co_no: 'F' + page, fin_prdt_cd: code, intr_rate_type: 'S', intr_rate_type_nm: '단리', save_trm: '12', intr_rate: 3 + page / 10, intr_rate2: 3.5 }, { fin_co_no: 'X', fin_prdt_cd: 'orphan', save_trm: '12', intr_rate: 9 }] };
  }
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ result }));
});
const work = mkdtempSync(join(tmpdir(), 'rates-test-'));
copyFileSync(join(here, 'fetch.mjs'), join(work, 'fetch.mjs'));
/* 가짜 서버가 같은 프로세스에서 돌기 때문에 비동기로 실행해야 함 */
const run = env => new Promise(res => execFile(process.execPath, [join(work, 'fetch.mjs')], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 60000 }, (err, stdout, stderr) => res({ status: err ? (err.code ?? 1) : 0, stdout, stderr })));
const srv = mock(); await new Promise(r => srv.listen(0, r)); const port = srv.address().port, BASE = `http://127.0.0.1:${port}`;
let r = await run({ FSS_API_KEY: 'TESTKEY', FSS_BASE: BASE });
ok('정상 수집 종료 코드 0', r.status === 0, r.stderr);
const data = existsSync(join(work, 'data.json')) ? JSON.parse(readFileSync(join(work, 'data.json'), 'utf8')) : null;
ok('예금 3개(은행 2페이지 + 저축은행) · 적금 2개', data && data.deposit.length === 3 && data.saving.length === 2, data && [data.deposit.length, data.saving.length]);
ok('금융사 홈페이지·전화 연결, 위험한 주소는 버림', data && data.deposit.some(p => p.url === 'https://www.test-bank.co.kr' && p.tel === '1588-0000') && data.deposit.every(p => !p.url || /^https:/.test(p.url)) && data.deposit.every(p => !p.tel || /^[\d-]+$/.test(p.tel)));
ok('짝 없는 금리 옵션은 버림', data && data.deposit.every(p => p.opts.every(o => o.r1 < 9)));
const hist = existsSync(join(work, 'history.json')) ? JSON.parse(readFileSync(join(work, 'history.json'), 'utf8')) : null;
ok('history.json 오늘 1건, 은행 12개월 최고 3.2%', hist && hist.days.length === 1 && hist.days[0].deposit['은행'][12].r1 === 3.2 && hist.days[0].deposit['은행'][12].r2 === 3.5, hist);
await run({ FSS_API_KEY: 'TESTKEY', FSS_BASE: BASE });
ok('같은 날 다시 실행해도 이력 1건', JSON.parse(readFileSync(join(work, 'history.json'), 'utf8')).days.length === 1);
const before = readFileSync(join(work, 'data.json'), 'utf8');
r = await run({ FSS_API_KEY: 'WRONG', FSS_BASE: BASE });
ok('잘못된 키: 종료 코드 1 + 오류 코드 표시 + 기존 파일 유지', r.status === 1 && /010/.test(r.stderr) && readFileSync(join(work, 'data.json'), 'utf8') === before, r.stderr);
r = await run({ FSS_BASE: BASE });
ok('키 없음: 종료 코드 1', r.status === 1);
writeFileSync(join(work, 'history.json'), '{깨짐');
r = await run({ FSS_API_KEY: 'TESTKEY', FSS_BASE: BASE });
ok('history.json이 깨져 있어도 새로 만들어 계속 수집', r.status === 0 && JSON.parse(readFileSync(join(work, 'history.json'), 'utf8')).days.length === 1, r.stderr);
const before2 = readFileSync(join(work, 'data.json'), 'utf8');
srv.close();
const srv2 = mock('empty'); await new Promise(r => srv2.listen(0, r));
r = await run({ FSS_API_KEY: 'TESTKEY', FSS_BASE: `http://127.0.0.1:${srv2.address().port}` });
ok('한 금융권이 0개면 실패 + 기존 파일 유지', r.status === 1 && /0개/.test(r.stderr) && readFileSync(join(work, 'data.json'), 'utf8') === before2, r.stderr);
srv2.close();
r = await run({ FSS_API_KEY: 'TESTKEY', FSS_BASE: 'http://127.0.0.1:1' });
ok('접속 불가: 기존 파일 유지 + 국내 기기 안내', r.status === 1 && readFileSync(join(work, 'data.json'), 'utf8') === before2 && /국내/.test(r.stderr), r.stderr);

console.log(`\n${count - fails}/${count} 통과`);
process.exit(fails ? 1 : 0);
