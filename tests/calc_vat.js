// tests/calc_vat.js — 부가세 분기 계산(js/calc.js vatCalcQ 등) 회귀.
// v3.12.0: vat.html 에서 calc.js 로 이관한 계산 규칙. 자금수지·월마감 리포트·대시보드(v3.13.0)가 같은 함수를 쓴다.
const { loadPureContext, makeSuite } = require('./_helpers');

function run() {
  const ctx = loadPureContext();
  const s = makeSuite('calc_vat');
  const calc = (data, code, y) => JSON.parse(require('vm').runInContext(
    `JSON.stringify(vatCalcQ(${JSON.stringify(data)},'${code}',${y}))`, ctx));
  const rev = (ym, vat) => ({ year_month: ym, tax_invoice_amt: String(vat * 10), vat_amt: String(vat) });
  const cost = (ym, vat) => ({ year_month: ym, amount: String(vat * 10), vat_amt: String(vat) });

  // 직접 신고(기본): 2기 확정 = 3개월 매출세액 − 매입세액
  let d = { vats: [], revs: [rev('2026-10', 1000000)], costs: [cost('2026-10', 400000)], fixedTax: [] };
  s.check(calc(d, '2F', 2026).pay === 600000, '2기 확정(예정 신고 방식): 매출세액 100만 − 매입세액 40만 = 납부 60만');

  // 예정고지 반기: 확정 = 반기 6개월 세액 − 기납부 고지액
  d = {
    vats: [{ year: '2026', quarter_code: '2P', status: '납부완료', filing_type: '고지', sales_vat: '4000000', purchase_vat: '1000000', actual_payment: '2257000', paid_date: '2026-10-30' }],
    revs: [rev('2026-10', 1000000)], costs: [cost('2026-10', 400000)], fixedTax: []
  };
  const f = calc(d, '2F', 2026);
  s.check(f.scope === '반기' && f.deduct === 2257000, '예정고지 반기: 확정 분기는 반기 합산, 기납부 고지액 2,257,000 차감');
  s.check(f.pay === (3000000 + 600000) - 2257000, '예정고지 반기 확정 납부 = (7~9월 3,000,000 + 10~12월 600,000) − 2,257,000 = 1,343,000');

  // 같은 자료인데 신고 방식이 비어 있으면 확정은 3개월만 계산(고지 설정 누락 시 과소 추정)
  d.vats[0].filing_type = '';
  s.check(calc(d, '2F', 2026).pay === 600000, '2기 예정 신고 방식이 비면 확정은 10~12월분만 계산');

  // 환급 분기: 납부 0, 환급 표시
  d = { vats: [], revs: [rev('2026-01', 100000)], costs: [cost('2026-01', 300000)], fixedTax: [] };
  const r = calc(d, '1P', 2026);
  s.check(r.pay === 0 && r.refund === 200000, '예정 신고 환급: 납부 0, 환급 200,000');

  // vat_amt 가 0으로 적힌 계산서 없는 매입은 10% 폴백 금지(v2.9.27)
  d = { vats: [], revs: [], costs: [{ year_month: '2026-10', amount: '5000000', vat_amt: '0' }], fixedTax: [] };
  s.check(calc(d, '2F', 2026).pVat === 0, 'vat_amt 0 이면 매입세액 0(10% 폴백 없음)');

  // 납부완료 분기는 저장 스냅샷 사용
  d = { vats: [{ year: '2026', quarter_code: '1F', status: '납부완료', sales_vat: '900000', purchase_vat: '100000' }], revs: [rev('2026-04', 5000000)], costs: [], fixedTax: [] };
  s.check(calc(d, '1F', 2026).sVat === 5000000 && calc(d, '1F', 2026).net === 800000, '납부완료 분기: 세액은 저장 스냅샷(90만−10만)');

  // ── v3.13.0 납부 일정(vatSchedule) ──
  const sched = (data, a, b) => JSON.parse(require('vm').runInContext(`JSON.stringify(vatSchedule(${JSON.stringify(data)},'${a}','${b}'))`, ctx));
  const v13 = (code, extra) => Object.assign({ year: '2026', quarter_code: code, status: '납부완료', paid_date: '2026-10-30' }, extra);
  d = { vats: [v13('1F', { paid_date: '2026-08-03', actual_payment: '4522320', estimated_payment: '5060750' }),
               v13('2P', { filing_type: '고지', actual_payment: '2257000', sales_vat: '4000000', purchase_vat: '1000000' }),
               v13('1P', { paid_date: '2026-04-01', actual_payment: '0', estimated_payment: '82225' })],
        revs: [rev('2026-10', 1000000)], costs: [cost('2026-10', 400000)], fixedTax: [] };
  let sc = sched(d, '2026-01', '2027-12');
  s.check(sc.map(x => x.label).join() === '2026 1F 부가세,2026 2P 부가세,2026 2F 부가세', '일정: 1P(실납부 0원)는 제외, 납부 완료 2건과 납부 예정 2F(행 없음) 포함');
  s.check(sc[0].amount === 4522320 && sc[0].ym === '2026-08' && sc[0].paid, '납부 완료 분기는 실납부액을 납부일이 속한 달(8월)에');
  s.check(sc[2].est && !sc[2].paid && sc[2].amount === 1343000 && sc[2].ym === '2027-01', '납부 예정 분기는 계산한 예상액을 기한 월(2027-01)에, 행이 없어도 포함');
  s.check(sched(d, '2026-01', '2026-12').length === 2, '조회 기간 밖(2027-01) 분기는 제외');
  s.check(JSON.parse(require('vm').runInContext(`JSON.stringify(vatNextDue(${JSON.stringify(d)},'2026-12-05'))`, ctx)).label === '2026 2F 부가세', '가장 가까운 미납 부가세 = 2026 2F');
  // 칸이 비어 있는 납부 완료 분기는 저장된 예상액, 0원은 0원 그대로
  d = { vats: [v13('2P', { estimated_payment: '777000' })], revs: [], costs: [], fixedTax: [] };
  s.check(sched(d, '2026-10', '2026-10')[0].amount === 777000, '납부 완료인데 실납부액 칸이 비면 저장된 예상액');
  return s;
}
module.exports = run;
