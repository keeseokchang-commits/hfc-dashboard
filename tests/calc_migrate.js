// tests/calc_migrate.js — 영업 데이터 이전 도구의 점검·대조 계산(js/migrate.js ①, Phase 2 설계서 §6.2·§6.3, AT-MG-01·02). DOM·통신 없이 단독 실행한다.
// 이 파일이 실패하면: 형식에 맞지 않는 값이 이전되거나, 시트와 DB 의 차이를 놓칠 수 있다.
const { loadPureContext, makeSuite } = require('./_helpers');
const vm = require('vm'), fs = require('fs'), path = require('path');
function run() {
  const ctx = loadPureContext(); const s = makeSuite('calc_migrate');
  vm.runInContext(fs.readFileSync(path.join(__dirname, './_migrate/migrate.js'), 'utf8'), ctx);
  const ev = c => vm.runInContext(c, ctx); const call = (fn, ...a) => { ctx.__a = a; return ev(`JSON.parse(JSON.stringify(${fn}(...__a)))`); };
  const H = k => ev(`HEADERS.${k}`);
  // ① 값 1칸
  const cell = (t, v, z) => call('mgCell', t, v, !!z);
  s.check(cell('int', '13,200,000').v === '13200000' && cell('int', ' 75 ').v === '75', '정수: 쉼표·공백 제거');
  s.check(cell('int', '', true).v === '0' && cell('int', '', false).v === '', '정수: 빈 값은 금액이면 0, 아니면 빈 값');
  s.check(!cell('int', '미정').ok && !cell('int', '1000.5').ok && !cell('int', '75%').ok && !cell('int', '1억').ok, '정수: 글자·소수·기호는 형식 불일치');
  s.check(cell('num', '4.00').v === '4' && cell('num', '0.5').v === '0.5' && cell('num', '').v === '' && !cell('num', '약 3').ok, '숫자: 소수 허용, 빈 값 유지');
  s.check(cell('date', '2026-03-01').ok && cell('date', '').v === '' && !cell('date', '2026.3월').ok && !cell('date', '2026. 3. 1').ok && !cell('date', '2026-02-30').ok && !cell('date', '2026-3-1').ok, '날짜: YYYY-MM-DD 만 허용, 없는 날짜 거절');
  s.check(cell('status', '수주').ok && !cell('status', '진행').ok && !cell('status', '').ok, '상태: 정해진 7개 값만');
  s.check(cell('text', "a,b\n'c'").v === "a,b\n'c'" && cell('text', ' 앞뒤 공백 ').v === ' 앞뒤 공백 ', '글자: 그대로 보존');
  // ② 시트 점검
  const S01 = [H('S01'),
    ['PL-2026-001', 'A사', 'A사', '', '100', '56,000,000', '2026-11-16', '2027-03-15', '월', '수주', '', '2026-10-01', 'SI'],
    ['PL-2026-002', 'B사', 'B사', '', '', '미정', '2026.3월', '', '', '기회', '', '', ''],
    ['', '', '', '', '', '', '', '', '', '', '메모만 있는 행', '', ''],
    ['PL-2026-001', '중복', '', '', '', '', '', '', '', '기회', '', '', ''],
    [],
    ['PL-2026-003', 'C사']];
  let c = call('mgCheck', 'S01', S01);
  s.check(c.n === 4 && c.rows.length === 1 && c.skipped === 1, '사업기회: 번호 있는 행 4건(중복 포함), 이전 가능 1건, 번호 없는 행 1건 건너뜀');
  s.check(c.rows[0].contract_amount === '56000000' && c.rows[0].probability === '100' && c.rows[0].expected_start === '2026-11-16', '이전할 값: 쉼표 제거한 금액, 날짜 그대로');
  const f = c.issues.filter(x => x.type === 'format');
  s.check(f.some(x => x.row === 3 && x.col === 'contract_amount' && x.val === '미정') && f.some(x => x.row === 3 && x.col === 'expected_start' && x.val === '2026.3월'), '형식 불일치: 시트 행 번호·열·값 표시');
  s.check(f.some(x => x.row === 7 && x.col === 'status'), '상태가 비어 있는 행(값이 잘린 행)도 형식 불일치');
  s.check(c.issues.filter(x => x.type === 'dup').length === 1 && c.issues.find(x => x.type === 'dup').row === 5 && c.issues.find(x => x.type === 'dup').msg.includes('2행'), '번호 중복: 뒤 행을 표시하고 앞 행 번호를 안내');
  c = call('mgCheck', 'S01', [H('S01').filter(h => h !== 'biz_type').concat(['임시열']), ['PL-1', 'A', '', '', '', '', '', '', '', '기회', '', '', 'x']]);
  s.check(c.rows.length === 1 && c.rows[0].biz_type === '' && c.notes.some(n => n.includes('biz_type')) && c.notes.some(n => n.includes('임시열')), '시트에 없는 열은 빈 값, 이전하지 않는 열은 안내');
  c = call('mgCheck', 'S01', [['이름', '상태'], ['A', '기회']]); s.check(c.issues.length === 1 && c.issues[0].type === 'header', '번호 열이 없는 시트: 열 이름 줄 문제로 표시');
  c = call('mgCheck', 'S01', []); s.check(c.issues.length === 1 && c.issues[0].type === 'header', '읽지 못한 시트: 문제로 표시');
  c = call('mgCheck', 'S12', [H('S12'), ['EST-1', 'PL-1', '경비', '출장', '', '', '', '', '', '500,000', '', '', '', '', '2026-10-02'], ['EST-2', '', '인건비', 'x']]);
  s.check(c.rows.length === 1 && c.rows[0].qty === '' && c.rows[0].mm === '' && c.rows[0].unit_price === '0' && c.rows[0].amount === '500000' && c.rows[0].mm_round === '', '견적: 빈 수량·M/M 유지, 빈 단가 0, 뒤쪽 열이 없으면 빈 값');
  s.check(c.issues.some(x => x.row === 3 && x.col === 'pipeline_id'), '견적: 사업기회 번호가 비어 있으면 수정 필요');
  c = call('mgCheck', 'S11', [H('S11'), ['SET-01', '기본', '특급', '14,000,000', '11000000', '', 'Y', ''], ['SET-01', '기본', '고급', '12000000', '9500000', '', 'Y', ''], ['SET-01', '기본', '특급', '1', '1', '', '', ''], ['SET-02', '신규', '', '1', '1', '', '', '']]);
  s.check(c.rows.length === 2 && c.issues.filter(x => x.type === 'dup').length === 1 && c.issues.some(x => x.type === 'format' && x.col === 'grade'), '등급 단가표: 세트+등급이 번호, 중복과 빈 등급 표시');
  // ③ 참조 단절
  const mk = (k, rows) => call('mgCheck', k, [H(k), ...rows]);
  const chkd = { S01: mk('S01', [['PL-1', 'A', '', '', '', '', '', '', '', '수주', '', '', '']]),
    S03: mk('S03', [['PRJ-1', 'A', '', '', '', '', '', '수주', '', 'PL-1', ''], ['PRJ-2', 'B', '', '', '', '', '', '수주', '', 'PL-9', '']]),
    S12: mk('S12', [['EST-1', 'PL-1', '경비', 'x'], ['EST-2', 'PL-8', '경비', 'y']]),
    S14: mk('S14', [['H-0001', '2026-10-01 10:00', 'PL-1', '상태', '', '', '', ''], ['H-0002', '', 'PL-7', '상태', '', '', '', ''], ['H-0003', '', '', '', '', '', '', '']]) };
  const ref = call('mgRefs', chkd);
  s.check(ref.issues.length === 1 && ref.issues[0].key === 'S03' && ref.issues[0].val.includes('PRJ-2'), '참조 단절: 프로젝트는 수정 필요 목록');
  s.check(ref.excluded.S12.length === 1 && ref.excluded.S12[0].id === 'EST-2' && ref.excluded.S12[0].ref === 'PL-8' && ref.keep.S12.length === 1 && ref.keep.S12[0].estimate_id === 'EST-1' && ref.notes.S12.includes('이전하지 않는 견적 1건'), '참조 단절: 견적은 이전 대상에서 제외하고 번호를 남김(v4.3.2)');
  s.check(ref.notes.S14 && ref.notes.S14.includes('1건') && !ref.issues.some(x => x.key === 'S14'), '참조 단절: 변경 이력은 그대로 이전(건수만 안내)');
  // ④ 대조
  const sheet = { S01: chkd.S01.rows, S03: [chkd.S03.rows[0]], S12: [chkd.S12.rows[0]], S14: chkd.S14.rows, S11: [] };
  const dbOf = () => ({ S01: [{ pipeline_id: 'PL-1', opportunity: 'A', client: '', end_client: '', probability: 0, contract_amount: 0, expected_start: null, expected_end: null, payment_cycle: '', status: '수주', memo: '', created_at: null, biz_type: '', updated_at: 'x', updated_by: '데이터 이전' }],
    S03: [{ project_id: 'PRJ-1', project_name: 'A', client: '', end_client: '', contract_amount: 0, start_date: null, end_date: null, status: '수주', payment_terms: '', pipeline_id: 'PL-1', memo: '' }],
    S12: [{ estimate_id: 'EST-1', pipeline_id: 'PL-1', comp_type: '경비', item_name: 'x', grade: '', grade_set_id: '', qty: null, unit_price: 0, buy_price: 0, amount: 0, mm: null, start_date: null, end_date: null, memo: '', created_at: null, mm_round: '', cut_unit: '', cut_mode: '', buy_mm_round: '', buy_cut_unit: '', buy_cut_mode: '', mm_mode: '', buy_mm_mode: '' }],
    S14: chkd.S14.rows.map(r => ({ ...r })), S11: [] });
  let m = call('mgCompare', sheet, dbOf());
  s.check(m.ok && m.countOk && m.cellOk && m.totalOk && m.tabs.S14.sheetN === 3 && m.tabs.S14.dbN === 3, '대조: 같은 내용이면 3단계 전부 일치(DB 에만 있는 최종 변경 일시·변경자 열은 비교하지 않음)');
  let d = dbOf(); d.S01[0].contract_amount = 1000; m = call('mgCompare', sheet, d);
  s.check(!m.ok && m.countOk && !m.cellOk && !m.totalOk && m.tabs.S01.diffs[0].id === 'PL-1' && m.tabs.S01.diffs[0].col === 'contract_amount' && m.tabs.S01.diffs[0].sheet === '0' && m.tabs.S01.diffs[0].db === '1000', '대조: 값 하나가 다르면 표·번호·열·양쪽 값을 표시, 업무 합계도 차이');
  s.check(m.totals.find(t => t.name === '사업기회 계약금액 합계').db === 1000 && !m.totals.find(t => t.name === '사업기회 계약금액 합계').ok, '업무 합계: 계약금액 합계 차이');
  d = dbOf(); d.S14.pop(); m = call('mgCompare', sheet, d); s.check(!m.countOk && m.tabs.S14.diffs.some(x => x.id === 'H-0003' && x.db === '없음'), '대조: DB 에 없는 행');
  d = dbOf(); d.S03.push({ ...d.S03[0], project_id: 'PRJ-X' }); m = call('mgCompare', sheet, d); s.check(!m.countOk && m.tabs.S03.diffs.some(x => x.id === 'PRJ-X' && x.sheet === '없음'), '대조: 시트에 없는 행');
  d = dbOf(); d.S01[0].status = '계약'; m = call('mgCompare', sheet, d); s.check(!m.totalOk && m.totals.some(t => t.name.includes('수주') && !t.ok) && m.totals.some(t => t.name.includes('계약') && t.name.includes('건수') && !t.ok), '업무 합계: 상태별 건수 차이');
  d = dbOf(); d.S12[0].qty = 1.5; d.S12[0].mm = 4; const sh2 = JSON.parse(JSON.stringify(sheet)); sh2.S12[0].qty = '1.5'; sh2.S12[0].mm = '4'; m = call('mgCompare', sh2, d); s.check(m.ok, '대조: 시트 「4.00」과 DB 4 는 같은 값(mgCell 이 4 로 맞춤)');
  // ⑤ 「이전 실행」 사용 가능 여부와 사유
  s.check(call('mgCanRun', null, 'sheet').why.includes('미리보기를 먼저') && call('mgCanRun', { issues: [1, 2] }, 'sheet').why.includes('2건') && call('mgCanRun', { issues: [] }, 'sheet').ok && !call('mgCanRun', { issues: [] }, 'db').ok, '이전 실행: 미리보기 전·수정 필요·전환 확정 후에는 꺼지고 사유 제공');
  // ⑥ 「전환 확정」 사용 가능 여부와 사유(v4.4.0)
  const T1 = '2026-12-29T06:00:00Z', T2 = '2026-12-29T06:05:00Z';
  s.check(call('mgCanFix', 'sheet', null, null).why.includes('이전 실행') && call('mgCanFix', 'sheet', { at: T1 }, null).why.includes('대조'), '전환 확정: 이전 · 대조 기록이 없으면 사용할 수 없고 사유를 알려 준다');
  s.check(call('mgCanFix', 'sheet', { at: T2 }, { at: T1, ok: true }).why.includes('이전을 다시 실행') && call('mgCanFix', 'sheet', { at: T1 }, { at: T2, ok: false }).why.includes('차이'), '전환 확정: 대조가 이전보다 앞서거나 차이가 있으면 사용할 수 없다');
  s.check(call('mgCanFix', 'sheet', { at: T1 }, { at: T2, ok: true }).ok === true && call('mgCanFix', 'db', { at: T1 }, { at: T2, ok: true }).ok === false, '전환 확정: 대조가 전부 일치이고 이전보다 뒤일 때만 가능, 확정 뒤에는 불가');
  // ⑦ 설정 시트에서 옮길 계산 설정
  const keys = ev('CALC_SETTING_KEYS');
  const cs = call('mgCalcFromS10', [{ category: 'hr_setting', setting_key: 'mm_round_digit', setting_value: '2' }, { category: 'hr_setting', setting_key: 'cut_mode', setting_value: ' 반올림 ' }, { category: 'hr_setting', setting_key: 'mm_mode', setting_value: '' },
    { category: 'hr_setting', setting_key: 'order_msg_template', setting_value: 'x' }, { category: 'keyword', setting_key: 'cut_unit', setting_value: '1' }, { category: 'hr_setting', setting_key: 'lab_ins_min', setting_value: '800000' }], keys);
  s.check(JSON.stringify(cs) === JSON.stringify({ mm_round_digit: '2', cut_mode: '반올림', lab_ins_min: '800000' }), '계산 설정 옮기기: 계산 설정 8개 중 값이 있는 것만(다른 설정 · 다른 분류 · 빈 값 제외)');
  s.check(keys.length === 8, '계산 설정 키 8개(일할 계산 4 + 고용·산재 요율 4)');
  return s;
}
module.exports = run;
if (require.main === module) { const s = run(); const r = s.summary(); r.failures.forEach(f => console.log('FAIL ' + f.label)); console.log(`${r.pass}/${r.total}`); process.exit(r.fail ? 1 : 0); }
