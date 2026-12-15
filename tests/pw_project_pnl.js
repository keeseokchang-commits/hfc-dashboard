// tests/pw_project_pnl.js — v3.14.0 프로젝트 상세의 손익 요약·월별 손익 (프로젝트 손익 개정 설계서 v0.1).
const {open}=require('./_pw_helpers.js');
const H15=['payout_id','project_id','year_month','pay_type','person_name','est_item','gross_amt','withheld_amt','ins_emp_amt','employer_amt','net_amt','payment_date','est_status','date_edited','memo','matched_txn_id','pay_actual_date','updated_at'];
const REV=['revenue_id','project_id','year_month','tax_invoice_amt','cash_recv_amt','cash_recv_date','is_received','memo','vat_amt','invoice_plan_date','invoice_date','matched_txn_id','recv_actual_date'];
const base=(s15)=>({
 S01_PIPELINE:[['pipeline_id','opportunity','status','biz_type'],['PL-1','테스트전문기업 전사품질개선 관리자','계약','인력공급']],
 S03_PROJECT:[['project_id','pipeline_id','project_name','client','contract_amount','start_date','end_date'],['PRJ-1','PL-1','테스트전문기업 전사품질개선 관리자','와이즈와이즈','32400000','2026-10-12','2026-12-31']],
 S04_REVENUE:[REV,['R1','PRJ-1','2026-10','8400000','9240000','2026-11-30','Y','','840000','2026-10-31','2026-10-30','','2026-11-30'],['R2','PRJ-1','2026-11','12000000','13200000','2026-11-30','Y','','1200000','2026-11-25','2026-11-25','','2026-11-30'],['R3','PRJ-1','2026-12','12000000','13200000','2027-01-30','','','1200000','2026-12-31','','','']],
 S05_COST:[['cost_id','project_id','year_month','amount']],
 S12_ESTIMATE:[['estimate_id','pipeline_id','comp_type','unit_price','buy_price','qty','mm','memo'],['E1','PL-1','인프라','32400000','27918000','1','','_NOINVOICE_']],
 S10_SETTINGS:[['setting_key','setting_value','category']],
 S15_PAYOUT:s15});
(async()=>{
 let ok=true; const chk=(c,m)=>{console.log((c?'ok   ':'FAIL ')+m); if(!c) ok=false;};
 // A. 지급 스케줄 미생성 → 견적 기준
 let t=await open('project.html?pid=PRJ-1',base([H15]),{today:'2026-12-15T10:00:00+09:00',wait:2500});
 let txt=await t.page.locator('#dProfit').innerText(), note=await t.page.locator('#dEstNote').innerText();
 chk(txt.includes('13.8%')&&!txt.includes('100%'.replace('100%','이익률 100')),'미생성 프로젝트도 계획 이익률 13.8%(100%가 아님), 지급 전 실적 이익률은 ─');
 chk(/이익률 13\.8% ─/.test(txt.replace(/\s+/g,' ')),'실적 원가가 0이면 실적 이익률은 ─로 표시');
 chk(txt.includes('27,918,000'),'견적 기준 원가 27,918,000 합산: '+txt.replace(/\s+/g,' ').slice(0,200));
 chk(note.includes('지급 스케줄가 없어')||note.includes('지급 스케줄이 없어'),'견적 기준 안내 문구');
 chk(t.errs.length===0,'오류 없음 '+t.errs);
 await t.page.screenshot({path:'/tmp/pnl_a.png',fullPage:true}); await t.close();
 // B. 지급 스케줄 있음
 const s15=[H15,
  ['P1','PRJ-1','2026-10','사업소득','김','e','9000000','297000','0','0','8703000','2026-11-10','확정','','','','2026-11-10',''],
  ['P2','PRJ-1','2026-10','원천세','납부','e','297000','0','0','0','297000','2026-11-10','확정','','','','2026-11-10',''],
  ['P3','PRJ-1','2026-11','사업소득','김','e','9000000','297000','0','0','8703000','2026-12-10','추정','','','',''  ,''],
  ['P4','PRJ-1','2026-12','급여','박','e','5000000','0','0','500000','4500000','2027-01-10','추정','','','','','']];
 t=await open('project.html?pid=PRJ-1',base(s15),{today:'2026-12-15T10:00:00+09:00',wait:2500});
 txt=(await t.page.locator('#dProfit').innerText()).replace(/\s+/g,' '); note=await t.page.locator('#dEstNote').innerText();
 chk(txt.includes('23,500,000'),'계획 원가 = 9,000,000+9,000,000+5,500,000 = 23,500,000');
 chk(txt.includes('9,000,000')&&txt.includes('5,500,000'),'사업소득·급여(회사부담 포함) 구성 표시');
 chk(!txt.includes('297,000'),'원천세 납부 행은 원가에 없음');
 chk(txt.includes('입금 65%')||txt.includes('입금 63%')||/입금 \d+%/.test(txt),'입금 비율 표시');
 chk(note.includes('추정 금액 14,500,000원'),'추정 금액 안내: '+note.replace(/\s+/g,' ').slice(0,200));
 const mrows=await t.page.locator('#dMonthly tbody tr').count();
 chk(mrows===4,'월별 표: 3개월 + 합계 ('+mrows+'행)');
 const mt=(await t.page.locator('#dMonthly tbody tr').last().innerText()).replace(/\s+/g,' ');
 chk(mt.includes('32,400,000')&&mt.includes('23,500,000')&&mt.includes('8,900,000'),'월별 합계가 요약과 일치: '+mt);
 chk(t.errs.length===0,'오류 없음 '+t.errs);
 await t.page.screenshot({path:'/tmp/pnl_b.png',fullPage:true}); await t.close();
 console.log(ok?'ALL OK':'SOME FAILED'); process.exit(ok?0:1);})();
