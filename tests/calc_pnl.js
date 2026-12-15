// tests/calc_pnl.js — 프로젝트 손익(js/payout.js poProjectPnL) 회귀. 프로젝트 손익 개정 설계서 v0.1 BR-PL-01~04.
const { loadPureContext, makeSuite } = require('./_helpers');
const vm = require('vm'), fs = require('fs'), path = require('path');

function run() {
  const ctx = loadPureContext();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/payout.js'), 'utf8').replace(/\bconst /g, 'var '), ctx);
  const s = makeSuite('calc_pnl');
  const P = (prj, c) => JSON.parse(vm.runInContext(`JSON.stringify(poProjectPnL(${JSON.stringify(prj)},${JSON.stringify(c)}))`, ctx));
  const prj = { project_id: 'PRJ-1', pipeline_id: 'PL-1', start_date: '2026-10-01', end_date: '2026-12-31' };
  const rev = (ym, a, rec) => ({ revenue_id: 'R' + ym, project_id: 'PRJ-1', year_month: ym, tax_invoice_amt: String(a), is_received: rec ? 'Y' : '' });
  const po = (id, ym, type, g, o) => Object.assign({ payout_id: id, project_id: 'PRJ-1', year_month: ym, pay_type: type, gross_amt: String(g), employer_amt: '0', est_status: '추정' }, o || {});

  // 원가 4구성 + 납부 행 제외 + 급여 회사부담 합산
  let r = P(prj, {
    revs: [rev('2026-10', 10000000, true), rev('2026-11', 10000000, false)],
    costs: [{ cost_id: 'C1', project_id: 'PRJ-1', year_month: '2026-10', amount: '2000000', pay_actual_date: '2026-11-10' }],
    payouts: [po('A', '2026-10', '사업소득', 3000000, { pay_actual_date: '2026-11-10', est_status: '확정' }),
      po('B', '2026-10', '원천세', 99000), po('C', '2026-10', '급여', 4000000, { employer_amt: '350000' }),
      po('D', '2026-11', '4대보험', 500000), po('E', '2026-11', '기타경비', 100000, { matched_txn_id: 'TXN-1', est_status: '확정' })],
    est: []
  });
  s.check(r.parts['세금계산서 매입'].plan === 2000000 && r.parts['사업소득'].plan === 3000000, '원가: 세금계산서 매입 2,000,000 · 사업소득 세전 3,000,000');
  s.check(r.parts['급여'].plan === 4350000, '급여 = 세전 4,000,000 + 회사부담 350,000');
  s.check(r.parts['기타경비'].plan === 100000, '기타경비 100,000');
  s.check(r.plan.cost === 9450000, '원천세·4대보험 납부 행은 원가에서 제외 → 계획 원가 9,450,000');
  s.check(r.plan.rev === 20000000 && r.plan.profit === 10550000 && r.plan.margin === 52.8, '계획 이익 10,550,000 · 이익률 52.8%');
  s.check(r.act.rev === 10000000 && r.act.cost === 2000000 + 3000000 + 100000, '실적: 입금완료 매출 10,000,000, 지급완료 원가 5,100,000(매입+사업소득+대사된 기타경비)');
  s.check(r.act.profit === 4900000, '실적 이익 4,900,000');
  s.check(r.estimatedCost === 4350000 && r.estimatedPct === 46, '추정 원가 = 확정 아닌 급여 4,350,000(46%)');
  s.check(r.months.length === 2 && r.months[0].ym === '2026-10', '월별 행 2개');
  const m10 = r.months.find(m => m.ym === '2026-10'), m11 = r.months.find(m => m.ym === '2026-11');
  s.check(m10.planCost === 2000000 + 3000000 + 4350000 && m11.planCost === 100000, '월별 원가: 10월 9,350,000 · 11월 100,000');
  s.check(r.months.reduce((a, m) => a + m.planCost, 0) === r.plan.cost && r.months.reduce((a, m) => a + m.actRev, 0) === r.act.rev, '월별 합계가 요약과 일치');

  // 다른 프로젝트·NOINV 접두 매입 제외
  r = P(prj, { revs: [{ revenue_id: 'X', project_id: 'PRJ-9', year_month: '2026-10', tax_invoice_amt: '999' }],
    costs: [{ cost_id: 'NOINV-1', project_id: 'PRJ-1', year_month: '2026-10', amount: '777' }], payouts: [po('Z', '2026-10', '사업소득', 500, { project_id: 'PRJ-9' })], est: [] });
  s.check(r.plan.rev === 0 && r.plan.cost === 0, '다른 프로젝트 행과 NOINV 접두 행은 제외');

  // 지급 스케줄 미생성 → 견적 기준 대체(PRJ-2026-009 사례: 매출 32,400,000 · 견적 매입 27,918,000)
  const est = [{ pipeline_id: 'PL-1', comp_type: '인건비', unit_price: '10800000', buy_price: '9306000', qty: '1', mm: '3', memo: '사업소득형:세전' }];
  r = P(prj, { revs: [rev('2026-10', 8400000, true), rev('2026-11', 12000000), rev('2026-12', 12000000)], costs: [], payouts: [], est });
  s.check(r.fallback === true && r.plan.cost > 0, '지급 스케줄 미생성: 견적 기준 원가로 대체(원가 0원·이익률 100% 방지)');
  s.check(r.parts['견적 기준(지급 스케줄 미생성)'].plan === r.plan.cost && r.act.cost === 0, '견적 기준 원가는 별도 구성으로 표시, 실적 원가 0');
  s.check(Math.abs(r.costDiff) <= 3 && r.estBuy > 0, '견적 매입과 계획 원가 차이 표시값(costDiff)이 견적 대비 일치');
  // 지급 스케줄이 있으면 견적 대체를 쓰지 않음
  r = P(prj, { revs: [], costs: [], payouts: [po('A', '2026-10', '사업소득', 100)], est });
  s.check(r.fallback === false && r.plan.cost === 100, '지급 스케줄 행이 있으면 대체하지 않음');
  s.check(P(prj, { revs: [], costs: [], payouts: [], est: [] }).plan.margin === 0, '매출 0이면 이익률 0');
  return s;
}
module.exports = run;
if (require.main === module) { const x = run().summary(); console.log(x.pass + '/' + x.total, x.failures); }
