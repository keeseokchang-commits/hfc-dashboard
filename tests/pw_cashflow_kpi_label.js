// tests/pw_cashflow_kpi_label.js — v3.13.1 자금수지 요약 칸: 「12월 10일 기준 실잔액」(마지막 거래일 표시).
const {open}=require('./_pw_helpers.js');
(async()=>{
 const H=['txn_id','txn_date','description','inflow_amt','outflow_amt','balance','recv','branch','category','year_month','type_code'];
 const sheets={S08_DETAIL:[H,['TXN-20261203-001','2026-12-03 10:00:00','a','0','1000','50000','','','기타비용','2026-12'],['TXN-20261210-001','2026-12-10 21:42:09','b','0','3000','45618959','','','법인카드','2026-12']],
  S08_CASHFLOW_ACT:[['year_month','act_balance'],['2026-12','45618959']],S02_CASHFLOW_EST:[['year_month','est_balance'],['2026-12','77696475']]};
 const t=await open('cashflow.html',sheets,{today:'2026-12-11T10:00:00+09:00',wait:3000});
  {const x=await t.page.evaluate(()=>[...document.querySelectorAll('#kpiGrid .kpi-label')].map(e=>e.textContent).join(' | '));console.log(x.includes('12월 10일 기준 실잔액')&&x.includes('12월 말 추정 잔액')&&!t.errs.length?'ok   요약 칸: 12월 10일 기준 실잔액':'FAIL '+x+t.errs);}
 await t.close();process.exit(0);})();
