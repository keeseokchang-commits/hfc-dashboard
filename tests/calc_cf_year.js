// tests/calc_cf_year.js — 추정 자금수지의 연도 전환 계산(js/calc.js cfEstStart · cfEstMerge · cfEstGuard · cfYears · 번호 발급) 단독 시험.
// v5.1.0(설계서 cash-forecast-year-rollover-design v0.1 §3-2 · §3-3 · §7). 사용: node tests/calc_cf_year.js
const { loadPureContext } = require('./_helpers');
const vm = require('vm'); const ctx = loadPureContext();
const call = (fn, ...a) => JSON.parse(vm.runInContext(`JSON.stringify(${fn}(...${JSON.stringify(a)}))`, ctx));
let pass = 0, fail = 0; const chk = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : ' — ' + JSON.stringify(x).slice(0, 400))); c ? pass++ : fail++; };
const B = { baseYm: '2026-03', baseBalance: 20000000 };

// ── 출발 잔액(§3-2) ──
let r = call('cfEstStart', { ...B, year: '2026', lastTxnDate: '2026-12-31', prevActBalance: 5, prevEstBalance: 7 });
chk(r.kind === 'base' && r.amount === 20000000 && r.note === '', '규칙 1: 기산 연도는 기초 잔액, 기준 문구에 출발 표기 없음(v5.0.0 과 같은 문구)', r);
r = call('cfEstStart', { ...B, year: '2027', lastTxnDate: '2026-12-31', prevActBalance: 79412214, prevActDate: '2026-12-31', prevEstBalance: 90000000 });
chk(r.kind === 'actual' && r.amount === 79412214 && r.note === '출발 전년 말 실잔액 (2026-12-31 기준)', '규칙 2: 통장 마지막 거래일이 전년 12월 31일 이후면 전년 말 실잔액(AT-YR-02)', r);
r = call('cfEstStart', { ...B, year: '2027', lastTxnDate: '2027-01-15', prevActBalance: 79412214, prevActDate: '2026-12-30', prevEstBalance: 90000000 });
chk(r.kind === 'actual' && r.note.includes('2026-12-30 기준'), '규칙 2: 새해 거래가 올라와 있으면 12월 31일 거래가 없어도 실잔액, 기준일은 전년 마지막 거래일', r);
r = call('cfEstStart', { ...B, year: '2027', lastTxnDate: '2026-12-13', prevActBalance: 50000000, prevEstBalance: 90000000 });
chk(r.kind === 'est' && r.amount === 90000000 && r.note === '출발 전년 12월 추정 잔액 (실잔액 확정 전)', '규칙 3: 전년 말 실잔액 확정 전에는 전년 12월 추정 잔액(AT-YR-03)', r);
r = call('cfEstStart', { ...B, year: '2027', lastTxnDate: '2026-12-31', prevActBalance: null, prevEstBalance: 90000000 });
chk(r.kind === 'est', '규칙 3: 마지막 거래일은 지났어도 전년 실잔액이 없으면 추정 잔액', r);
r = call('cfEstStart', { ...B, year: '2027', lastTxnDate: '2026-12-13', prevActBalance: 50000000, prevEstBalance: null });
chk(r.kind === 'none' && r.need === '2026', '규칙 4: 둘 다 없으면 중단, 먼저 계산할 연도 = 전년(AT-YR-04)', r);
r = call('cfEstStart', { ...B, year: '2027', lastTxnDate: '', prevActBalance: null, prevEstBalance: -1200000 });
chk(r.kind === 'est' && r.amount === -1200000, '전년 12월 추정 잔액이 음수여도 그대로 이어받음', r);
r = call('cfEstStart', { ...B, year: '2027', lastTxnDate: '2026-12-31', prevActBalance: 0, prevActDate: '2026-12-31', prevEstBalance: 5 });
chk(r.kind === 'actual' && r.amount === 0, '실잔액 0원은 「없음」이 아니라 0원', r);
r = call('cfEstStart', { ...B, year: '2025', lastTxnDate: '2026-12-31', prevActBalance: 1, prevEstBalance: 1 });
chk(r.kind === 'base', '기산 연도보다 앞선 연도는 기산 전(출발 잔액을 쓰지 않음)', r);
chk(call('cfEstStartKind', '확도가중 ON · 계획 누적 · 출발 전년 말 실잔액 (2026-12-31 기준)') === 'actual' && call('cfEstStartKind', '확정분만 · 계획 누적 · 출발 전년 12월 추정 잔액 (실잔액 확정 전)') === 'est' && call('cfEstStartKind', '확도가중 ON · 계획 누적') === '', '기준 문구에서 출발 기준 읽기');

// ── 연도를 바꿔 가며 이어 가기(AT-YR-05): 2027 → 2028 → 2029 ──
const yearRows = (y, start, note) => { let bal = start; return Array.from({ length: 12 }, (_, i) => { bal += 1000000; return [`${y}-${String(i + 1).padStart(2, '0')}`, 3000000, 2000000, 0, bal, '확정분만 · 계획 누적' + (note ? ' · ' + note : ''), 'T']; }); };
let stored = yearRows('2026', 20000000, '');
for (const y of ['2027', '2028', '2029']) {
  const prev = stored.find(x => x[0] === `${Number(y) - 1}-12`);
  const st = call('cfEstStart', { ...B, year: y, lastTxnDate: '2026-12-13', prevActBalance: null, prevEstBalance: prev[4] });
  const before = JSON.stringify(stored);
  const merged = call('cfEstMerge', stored, yearRows(y, st.amount, st.note), [y]);
  const why = call('cfEstGuard', { loadOk: true, existing: stored, merged, years: [y] });
  chk(why === '' && merged.length === stored.length + 12 && JSON.stringify(merged.slice(0, stored.length)) === before && merged[stored.length][4] === prev[4] + 1000000,
    `${y}년 재계산: 이전 연도 줄 보존, 새 연도 12줄 추가, 1월은 전년 12월 잔액에서 이어짐`, { why, n: merged.length });
  stored = merged;
}
chk(stored.length === 48 && stored.map(x => x[0]).join() === [...stored.map(x => x[0])].sort().join(), '4개 연도 48줄, 달 순서');

// ── 병합 · 저장 전 점검(§3-3) ──
const ex = yearRows('2026', 20000000, '').concat(yearRows('2027', 32000000, '출발 전년 12월 추정 잔액 (실잔액 확정 전)'));
let mg = call('cfEstMerge', ex, yearRows('2027', 79412214, '출발 전년 말 실잔액 (2026-12-31 기준)'), ['2027']);
chk(mg.length === 24 && mg[12][4] === 80412214 && JSON.stringify(mg.slice(0, 12)) === JSON.stringify(ex.slice(0, 12)), '같은 연도 다시 계산: 그 연도 12줄만 교체, 다른 연도 그대로');
chk(call('cfEstGuard', { loadOk: true, existing: ex, merged: mg, years: ['2027'] }) === '', '점검 통과');
chk(call('cfEstGuard', { loadOk: false, existing: ex, merged: mg, years: ['2027'] }).includes('읽지 못해'), '자료를 읽지 못했으면 저장 중단(AT-YR-07)');
chk(call('cfEstGuard', { loadOk: true, existing: ex, merged: mg.slice(12), years: ['2027'] }).includes('2026년 추정이 바뀌거나 지워지게'), '다른 연도 줄이 빠지면 저장 중단 — 2027-01-01 사고의 형태(AT-YR-01)');
{ const bad = JSON.parse(JSON.stringify(mg)); bad[3][4] = 1; chk(call('cfEstGuard', { loadOk: true, existing: ex, merged: bad, years: ['2027'] }).includes('2026-04'), '다른 연도 줄의 값이 달라지면 저장 중단(달 표시)'); }
chk(call('cfEstGuard', { loadOk: true, existing: ex, merged: mg.slice(0, 23), years: ['2027'] }).includes('12줄이 아니어서'), '대상 연도가 12줄이 아니면 저장 중단');
chk(call('cfEstGuard', { loadOk: true, existing: mg, merged: mg.concat([mg[20]]), years: [] }).includes('두 번'), '같은 달이 두 번이면 저장 중단');
{ const part = [['2026-11', 1, 1, 0, 5, 'b', 'T'], ['2026-12', 1, 1, 0, 6, 'b', 'T']];   // 일부 달만 저장된 옛 자료
  const m2 = call('cfEstMerge', part, yearRows('2027', 6, 'x'), ['2027']);
  chk(m2.length === 14 && call('cfEstGuard', { loadOk: true, existing: part, merged: m2, years: ['2027'] }) === '', '다른 연도가 12줄이 아니어도(옛 자료) 그대로 보존하고 통과'); }

// ── 연도 목록 ──
chk(call('cfYears', ['2026-03', '2026-12', '2027-01', '', null, 'x'], '2027').join() === '2026,2027', '연도 목록: 자료의 연도 + 올해');
chk(call('cfYears', ['2026-03'], '2029').join() === '2026,2029' && call('cfYears', [], '2031').join() === '2031', '연도 목록: 자료가 없어도 올해는 나옴(2029 · 2031)');

// ── 번호 발급(AT-YR-12 · 13) ──
chk(call('cfSeqOf', 'REV-2026-102') === 102 && call('cfSeqOf', 'COST-2027-1000') === 1000 && call('cfSeqOf', '') === 0 && call('cfSeqOf', 'REV-2026-abc') === 0, '일련번호: 마지막 「-」 뒤 숫자 전체');
chk(call('cfFmtId', 'REV', '2027', call('cfMaxSeq', [{ revenue_id: 'REV-2026-101' }, { revenue_id: 'REV-2026-102' }, {}], 'revenue_id') + 1) === 'REV-2027-103', '2027년 등록: REV-2027-103(연도는 등록 연도, 번호는 이어짐)');
{ const list = [{ revenue_id: 'REV-2026-999' }]; const a = call('cfFmtId', 'REV', '2027', call('cfMaxSeq', list, 'revenue_id') + 1); list.push({ revenue_id: a });
  const b = call('cfFmtId', 'REV', '2027', call('cfMaxSeq', list, 'revenue_id') + 1);
  chk(a === 'REV-2027-1000' && b === 'REV-2027-1001', '999 다음은 1000, 그 다음은 1001(같은 번호가 다시 나오지 않음)', [a, b]); }

// ── 소스 글자 검사: 연도를 박아 둔 곳이 남아 있지 않은가 ──
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const src = f => fs.readFileSync(path.join(root, f), 'utf8');
chk(!/(REV|COST)-2026-\$|['`](REV|COST)-2026-/.test(src('input.html') + src('js/change.js')), '세금계산서 화면 · 프로젝트 변경: 번호에 연도를 박아 둔 곳 없음');
chk(!/<option value="2026">/.test(src('cashflow.html')) && !/new Date\(\)\.getFullYear\(\)\);\s*\n\s*const months=Array\.from/.test(src('cashflow.html')), '자금수지: 연도 선택 고정 옵션 · 「실행한 날의 연도」 재계산 없음');
chk(!/vatSchedule\(vctx,'2026-01'/.test(src('report.html')), '월마감 리포트: 부가세 일정 시작 월 고정 없음');

chk(!/읽기 범위\(2,000행\)|balWarn/.test(src('cashflow.html').replace(/\/\/[^\n]*/g, '')) && !/읽기 한도|코드 이관/.test((src('js/integrity.js') + src('settings.html')).replace(/\/\/[^\n]*/g, '').replace(/<!--[\s\S]*?-->/g, '')), '구글 시트 시절의 읽기 한도 경고 · 점검과 없는 도구(코드 이관) 안내가 화면에 남아 있지 않음');

console.log(`\n${fail ? fail + ' FAILED' : 'ALL PASS'} (${pass} ok)`); process.exit(fail ? 1 : 0);
