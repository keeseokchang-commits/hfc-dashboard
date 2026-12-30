// tests/calc_db.js — 영업 데이터 DB 관문의 값 변환(js/db.js ①, Phase 2 설계서 §5.1·§4.4)과 소스 점검(AT-SD-09). DOM·통신 없이 단독 실행한다.
// 이 파일이 실패하면: 화면이 DB 에서 읽은 값을 시트에서 읽던 것과 다른 모양으로 받거나, 이전된 시트에 기록하는 코드가 남아 있다는 뜻이다.
const { loadPureContext, makeSuite } = require('./_helpers');
const vm = require('vm'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
function run() {
  const ctx = loadPureContext(); const s = makeSuite('calc_db');
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8').replace(/^const DBS=.*$/m, 'var DBS={p:null};'), ctx);
  const ev = c => vm.runInContext(c, ctx); const call = (fn, ...a) => { ctx.__a = a; return ev(`JSON.parse(JSON.stringify(${fn}(...__a)))`); };
  // ① 시트 이름 → 이전 대상
  s.check(call('dbSalesKey', 'S01_PIPELINE') === 'S01' && call('dbSalesKey', 'S14_HISTORY') === 'S14' && call('dbSalesKey', 'S11_GRADE_RATE') === 'S11', '이전 대상 시트 5개를 알아본다');
  s.check(call('dbSalesKey', 'S04_REVENUE') === '' && call('dbSalesKey', 'S10_SETTINGS') === '' && call('dbSalesKey', 'S18_PROJECT_CHANGE') === '', '그 밖의 시트는 이전 대상이 아니다(시트에서 읽는다)');
  // ② 값 1칸
  s.check(call('dbCell', 'int', 56000000) === '56000000' && call('dbCell', 'int', 0) === '0', '정수 → 글자(0 은 "0")');
  s.check(call('dbCell', 'num', 4) === '4' && call('dbCell', 'num', '4.50') === '4.5' && call('dbCell', 'num', null) === '', '숫자 → 글자, 빈 값은 빈 글자');
  s.check(call('dbCell', 'date', '2026-11-16') === '2026-11-16' && call('dbCell', 'date', null) === '', '날짜 → YYYY-MM-DD, 빈 값은 빈 글자');
  // ③ 시트 모양
  const pl = [{ pipeline_id: 'PL-2026-010', opportunity: '열째', client: 'c', end_client: '', probability: 30, contract_amount: 0, expected_start: null, expected_end: null, payment_cycle: '', status: '기회', memo: '', created_at: '2026-10-01', biz_type: '', updated_at: '2026-12-29T06:00:00.123456+00:00', updated_by: '대표' },
    { pipeline_id: 'PL-2026-002', opportunity: '둘째', client: 'c', end_client: '', probability: 100, contract_amount: 56000000, expected_start: '2026-11-16', expected_end: '2027-03-15', payment_cycle: '익월말', status: '수주', memo: '', created_at: null, biz_type: '인력공급', updated_at: '2026-12-29T06:00:01+00:00', updated_by: '데이터 이전' },
    { pipeline_id: 'PL-2027-1001', opportunity: '천한째', client: 'c', end_client: '', probability: 0, contract_amount: 0, expected_start: null, expected_end: null, payment_cycle: '', status: '기회', memo: '', created_at: null, biz_type: '', updated_at: 'x', updated_by: '' }];
  const sh = call('dbToSheet', 'S01', pl), H = ev('HEADERS.S01');
  s.check(JSON.stringify(sh[0]) === JSON.stringify([...H, 'updated_at', 'updated_by']), '사업기회: 열 이름 줄 = 시트의 열 + 최종 변경 일시 · 변경자');
  s.check(sh.slice(1).map(r => r[0]).join() === 'PL-2026-002,PL-2026-010,PL-2027-1001', '행 순서: 번호 끝의 숫자 순(글자 순이면 1001 이 앞에 온다)');
  const o = ev('toObj')(sh)[0];
  s.check(o.contract_amount === '56000000' && o.probability === '100' && o.expected_start === '2026-11-16' && o.created_at === '' && o.updated_at === '2026-12-29T06:00:01+00:00', '값은 모두 글자: 금액 · 확도 · 날짜 · 빈 값, 읽은 시점은 받은 그대로');
  s.check(sh.slice(1).every(r => r.every(v => typeof v === 'string')), '모든 칸이 글자(시트에서 읽던 것과 같은 형식)');
  const gr = call('dbToSheet', 'S11', [{ set_id: 'SET-01', set_name: '기본', grade: '초급', sell_price: 8, buy_price: 6, description: '', is_default: 'Y', updated_at: '2026-07-22', sort: 4 }, { set_id: 'SET-01', set_name: '기본', grade: '특급', sell_price: 14, buy_price: 11, description: '', is_default: 'Y', updated_at: '2026-07-22', sort: 1 }, { set_id: 'SET-01', set_name: '기본', grade: '고급', sell_price: 12, buy_price: 9, description: '', is_default: 'Y', updated_at: '2026-07-22', sort: 2 }]);
  s.check(gr.slice(1).map(r => r[2]).join() === '특급,고급,초급' && gr[0].length === ev('HEADERS.S11').length && gr[1][7] === '2026-07-22', '등급 단가표: 순서 열(sort)대로 정렬, 열은 시트와 같음(순서 열은 내보내지 않음)');
  s.check(call('dbToSheet', 'S14', []).length === 1 && call('dbToSheet', 'S12', null).length === 1, '행이 없으면 열 이름 줄만');
  // ④ 계산 설정 덮기
  const s10 = [['setting_key', 'setting_value', 'category', 'description'], ['mm_round_digit', '3', 'hr_setting', ''], ['cut_unit', '10000', 'hr_setting', ''], ['kw_revenue_inflow', '입금', 'keyword', ''], ['cut_unit', '999', 'other', '']];
  const ov = call('dbOverlayCalc', s10, { mm_round_digit: '2', cut_unit: '1000', cut_mode: '반올림', mm_mode: '', lab_ins_ei_rate: '1.6' });
  const get = (k, c) => (ov.find((r, i) => i > 0 && r[0] === k && r[2] === c) || [])[1];
  s.check(get('mm_round_digit', 'hr_setting') === '2' && get('cut_unit', 'hr_setting') === '1000', '계산 설정: 시트 값 위에 DB 값을 덮는다');
  s.check(get('cut_mode', 'hr_setting') === '반올림' && get('lab_ins_ei_rate', 'hr_setting') === '1.6', '계산 설정: 시트에 없는 줄은 끝에 더한다');
  s.check(get('mm_mode', 'hr_setting') === undefined, '계산 설정: DB 값이 비어 있으면 덮지 않는다(화면 기본값 유지)');
  s.check(get('kw_revenue_inflow', 'keyword') === '입금' && get('cut_unit', 'other') === '999' && s10[1][1] === '3', '다른 설정 줄과 받은 배열은 바꾸지 않는다');
  ev('CALC_OPT={mmRound:3,mmMode:"반올림",cutUnit:10000,cutMode:"절사"}'); ctx.__ov = ov; ev('calcApplySettings(toObj(__ov))');
  s.check(ev('CALC_OPT.mmRound') === 2 && ev('CALC_OPT.cutUnit') === 1000 && ev('CALC_OPT.cutMode') === '반올림' && ev('CALC_OPT.mmMode') === '반올림', '덮은 결과를 계산 모듈(calcApplySettings)이 그대로 적용한다');
  // ⑤ 거절 사유 구분
  const info = e => call('dbErrInfo', e).kind;
  s.check(info({ code: 'PT403', message: '영업 화면의 수정 권한이 없습니다.' }) === 'perm' && info({ code: '42501', message: 'new row violates row-level security policy' }) === 'perm', '거절 사유: 권한 없음');
  s.check(info({ code: 'PT409', message: '다른 사용자가 먼저 저장했습니다. (변경자: 김영업, 일시: 2026-12-30 14:05)' }) === 'conflict', '거절 사유: 동시 수정');
  s.check(info({ message: 'TypeError: Failed to fetch' }) === 'net' && info({ code: '23514', message: 'violates check constraint' }) === 'etc', '거절 사유: 통신 오류 / 그 밖');
  s.check(call('dbErrText', { code: 'PT403', message: '영업 화면의 수정 권한이 없습니다.' }).startsWith('권한 없음 — ') && call('dbErrText', { message: 'Failed to fetch' }).startsWith('통신 오류'), '화면 문구: 사유의 종류를 앞에 적는다');
  // ⑥ 보낼 값
  const row = call('dbRowFor', 'S12', { estimate_id: '', pipeline_id: 'PL-1', comp_type: '기타', item_name: 'x', qty: 1.5, unit_price: 333, buy_price: '1,000', amount: 499.5, mm: '', extra: 'no', updated_at: 'z' });
  s.check(row.amount === '500' && row.buy_price === '1000' && row.qty === '1.5' && row.mm === '' && !('extra' in row) && !('updated_at' in row), '보낼 값: 금액은 원 단위 정수(반올림 · 쉼표 제거), 수량은 그대로, 시트 열만');
  // ⑦ 포기 · 실주의 청구 일정 정리 대상
  const plan = call('dbCleanupPlan', 'PL-1', [{ project_id: 'P1', pipeline_id: 'PL-1' }, { project_id: 'P2', pipeline_id: 'PL-2' }],
    [{ revenue_id: 'R1', project_id: 'P1', invoice_date: '', is_received: '' }, { revenue_id: 'R2', project_id: 'P1', invoice_date: '2026-11-30', is_received: '' }, { revenue_id: 'R3', project_id: 'P1', invoice_date: '', is_received: 'Y' }, { revenue_id: 'R4', project_id: 'P2', invoice_date: '', is_received: '' }],
    [{ cost_id: 'C1', project_id: 'P1', invoice_date: '', pay_actual_date: '' }, { cost_id: 'C2', project_id: 'P1', invoice_date: '', pay_actual_date: '2026-12-10' }]);
  s.check(plan.delR.map(r => r.revenue_id).join() === 'R1' && plan.delC.map(c => c.cost_id).join() === 'C1', '정리 대상: 그 사업기회의 미발행 매출 · 미수취 매입만(발행 · 입금 · 지급 완료 건과 다른 프로젝트는 제외)');
  // ⑧ 시트 기록 차단
  s.check(call('dbWriteBlock', 'S12_ESTIMATE').includes('DB 로 이전된 자료') && call('dbWriteBlock', 'https://x/values/' + encodeURIComponent('S01_PIPELINE!A:M') + ':append') !== '' && call('dbWriteBlock', 'S04_REVENUE') === '', '이전된 시트에 대한 기록은 막고(주소로 와도), 그 밖의 시트는 막지 않는다');

  // ── AT-SD-09 소스 점검: 이전된 시트 5개에 기록하는 코드가 남아 있지 않다 ──
  const files = fs.readdirSync(ROOT).filter(f => f.endsWith('.html')).map(f => f).concat(fs.readdirSync(path.join(ROOT, 'js')).map(f => 'js/' + f));
  const bad = [];
  files.forEach(f => { const src = fs.readFileSync(path.join(ROOT, f), 'utf8'); src.split('\n').forEach((line, i) => {
    if (/\bW\.S(01|03|11|12|14)\b/.test(line)) bad.push(f + ':' + (i + 1) + ' 시트 전체 기록');
    if (/R\.S(01|03|11|12|14)\[0\][^\n]*:append/.test(line)) bad.push(f + ':' + (i + 1) + ' 행 추가');
    if (/hr(Append|AppendMany|Update|Delete|Overwrite)\(\s*'S(01|03|11|12|14)'/.test(line)) bad.push(f + ':' + (i + 1) + ' 인력 공통 기록 함수');
  }); });
  s.check(bad.length === 0, 'AT-SD-09 이전된 시트 5개에 대한 시트 기록 호출이 소스에 0건' + (bad.length ? ' — ' + bad.join(' | ') : ''));
  const common = fs.readFileSync(path.join(ROOT, 'js/common.js'), 'utf8'), cmn = fs.readFileSync(path.join(ROOT, 'js/cmn-sheet.js'), 'utf8');
  s.check(/async function clearAndWrite[\s\S]{0,400}dbWriteBlock\(sheet\)/.test(common), '시트 전체 기록 함수가 이전된 시트를 막는다(빠진 저장 코드는 오류로 드러난다)');
  // ── AT-HD-10 (v4.6.0) 소스 점검: 인력 화면 · 공통 모듈에 인력 시트를 읽거나 쓰는 코드가 남아 있지 않다 ──
  {
    const HRK = '(2[0-9]|3[1-46-9])';   // 인력 시트 18개: S20~S29, S31~S34, S36~S39
    const hrFiles = fs.readdirSync(path.join(ROOT, 'js')).filter(f => /^(cmn-|scr-|hr-)/.test(f)).map(f => 'js/' + f);
    const bad2 = [];
    hrFiles.forEach(f => { const src = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\/[^\n]*/g, '');
      if (/sheets\.googleapis\.com|SHEET_ID|\bfetchSheet(Raw)?\s*\(|\bclearAndWrite\s*\(|values:batch|:append/.test(src)) bad2.push(f + ' 구글 시트 호출');
      if (/\b(hrGet|hrSend|hrFindRow|hrReadRow|hrReadIds|hrOverwrite|HR_API)\b/.test(src)) bad2.push(f + ' 옛 시트 함수'); });
    files.forEach(f => { if (/^js\/(migrate-hr|integrity|schema|db|guide-data)\.js$/.test(f)) return;   // 이전 도구 · 데이터 점검은 시트를 읽는 것이 일이다(쓰지 않는다)
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8'); src.split('\n').forEach((line, i) => {
        if (new RegExp('\\bW\\.S' + HRK + '\\b').test(line)) bad2.push(f + ':' + (i + 1) + ' 시트 전체 기록');
        if (new RegExp('R\\.S' + HRK + '\\[0\\][^\\n]*:append').test(line)) bad2.push(f + ':' + (i + 1) + ' 행 추가'); }); });
    s.check(bad2.length === 0, 'AT-HD-10 인력 시트 18개를 읽거나 쓰는 코드가 인력 화면 · 공통 모듈에 0건' + (bad2.length ? ' — ' + bad2.join(' | ') : ''));
    s.check(!fs.existsSync(path.join(ROOT, 'js/cmn-init.js')) && !files.some(f => f.endsWith('.html') && fs.readFileSync(path.join(ROOT, f), 'utf8').includes('cmn-init.js')), '옛 인력 시트 준비 도구(cmn-init.js)가 남아 있지 않다');
    s.check(call('dbWriteBlock', 'S20_PERSON') !== '' && call('dbWriteBlock', 'S39_PERSON_PRIVATE') !== '' && call('dbWriteBlock', 'S10_SETTINGS') === '', '인력 시트에 대한 시트 기록도 막는다(설정 시트는 막지 않는다)');
  }
  const htmls = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
  // v4.8.0(AT-FD-09): 구글 시트를 직접 부르는 코드는 공통 조회 · 로그인 · 이전 도구에만 있다 — 자금 화면이 관문을 거치지 않고 시트를 읽거나 쓰지 않는다
  { const allow = ['js/common.js', 'js/auth.js', 'js/migrate.js', 'js/migrate-hr.js', 'js/migrate-fin.js'];
    const direct = htmls.concat(fs.readdirSync(path.join(ROOT, 'js')).map(f => 'js/' + f)).filter(f => !allow.includes(f) && fs.readFileSync(path.join(ROOT, f), 'utf8').includes('sheets.googleapis.com'));
    s.check(direct.length === 0, 'AT-FD-09 구글 시트 직접 호출은 공통 조회 · 로그인 · 이전 도구에만 있다' + (direct.length ? ' — ' + direct.join(',') : ''));
    const cm = fs.readFileSync(path.join(ROOT, 'js/common.js'), 'utf8');
    s.check(/async function clearAndWrite[\s\S]{0,400}dbFinSave\(sheet,rows\)/.test(cm) && /async function fetchSheet[\s\S]{0,200}dbGate\(sheet,range\)/.test(cm), '시트 전체 저장(clearAndWrite)과 조회(fetchSheet)는 자금 자료를 DB 로 보낸다(js/db.js dbFinSave · dbGate)');
    const dbs = fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8');
    s.check(Object.keys(require(path.join(ROOT, 'js/schema.js')).FIN_DB).length === 10 && /if\(isS08\) return true;/.test(dbs), '자금 시트 10개가 DB 대상이고, 월 실적(S08)은 기록하지 않는다'); }
  const noDb = htmls.filter(f => { const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); return /js\/common\.js/.test(t) && !/js\/auth\.js[^\n]*\n<script src="js\/db\.js/.test(t); });
  s.check(noDb.length === 0, '시트 조회 함수를 쓰는 모든 화면이 DB 관문(js/db.js)을 로그인 모듈 다음에 읽는다' + (noDb.length ? ' — ' + noDb.join(',') : ''));
  const ver = new Set(); htmls.forEach(f => { (fs.readFileSync(path.join(ROOT, f), 'utf8').match(/\?v=[\d.]+/g) || []).forEach(v => ver.add(v)); });
  s.check(ver.size === 1, '모든 화면의 캐시 버전(?v=)이 같다 — ' + [...ver].join(','));
  return s;
}
if (require.main === module) { const s = run().summary(); s.failures.forEach(f => console.log('FAIL ' + f.label)); console.log(`${s.pass}/${s.total}`); process.exit(s.fail ? 1 : 0); }
module.exports = run;
