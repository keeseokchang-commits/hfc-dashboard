// tests/pw_payout_layout.js — v3.13.1 지급 스케줄: 금액 한 칸 묶음 레이아웃(가로 스크롤 없음)과 입력 동작.
const {open}=require('./_pw_helpers.js');
const H15=['payout_id','project_id','year_month','pay_type','person_name','est_item','gross_amt','withheld_amt','ins_emp_amt','employer_amt','net_amt','payment_date','est_status','date_edited','memo','matched_txn_id','pay_actual_date','updated_at'];
const sheets={
 S01_PIPELINE:[['pipeline_id','opportunity','client','end_client','probability','contract_amount','expected_start','expected_end','payment_cycle','status'],['PL-1','x','c','','80','13000000','2026-01-01','2026-12-31','기타','수주']],
 S03_PROJECT:[['project_id','pipeline_id','project_name','client','contract_amount','start_date','end_date','status'],['PRJ-1','PL-1','부산은행 모바일뱅킹 외국인모드 구축','c','13000000','2026-01-01','2026-12-31','수주']],
 S12_ESTIMATE:[['pipeline_id']],S10_SETTINGS:[['setting_key','setting_value','category']],
 S15_PAYOUT:[H15,
 ['PO-PRJ-1-BIZ-1','PRJ-1','2026-08','사업소득','김기황(선지급)','e1','9369234','309177','0','0','9060057','2026-09-10','추정','','','','',''],
 ['PO-PRJ-1-TAX-1','PRJ-1','2026-08','원천세','원천세 납부 · 김기황(선지급)','e1','309177','0','0','0','309177','2026-09-10','추정','','','','',''],
 ['PO-PRJ-1-ETC-1','PRJ-1','2026-08','기타경비','부산숙소 1회 임대료','e2','500000','0','0','0','500000','2026-08-31','추정','','','','',''],
 ['PO-PRJ-1-SAL-1','PRJ-1','2026-11','급여','김기황(HFC급여)','e3','2200000','21470','150000','180000','2028530','2026-12-10','확정','','','','',''],
 ['PO-PRJ-1-INS-1','PRJ-1','2026-11','4대보험','4대보험 납부 · 김기황(HFC급여)','e3','330000','0','0','0','330000','2026-12-10','확정','','','','','']]};
(async()=>{
 const t=await open('payout.html',sheets,{today:'2026-12-11T10:00:00+09:00',wait:2500});
 await t.page.setViewportSize({width:1004,height:900});
 await t.page.selectOption('#prjSel','PRJ-1');await t.page.waitForTimeout(800);
 const m=await t.page.evaluate(()=>{const w=document.querySelector('.po-wrap');return {sw:w.scrollWidth,cw:w.clientWidth,rows:document.querySelectorAll('#schBody tr').length}});
 console.log(m.sw<=m.cw&&!t.errs.length?'ok   가로 스크롤 없음 (폭 '+m.cw+')':'FAIL 가로 스크롤 또는 오류 '+JSON.stringify(m)+t.errs);
 await t.page.locator('#schCard').screenshot({path:'/tmp/po1.png'});
 // 입력 수정 동작: 급여 4대보험 입력 → 실지급 갱신
 const before=await t.page.locator('#schBody tr').nth(3).innerText();
 await t.page.locator('#schBody tr').nth(3).locator('input.fi').nth(3).fill('200,000');
 await t.page.locator('#schBody tr').nth(3).locator('input.fi').nth(3).dispatchEvent('change');
 await t.page.waitForTimeout(400);
 {const x=(await t.page.locator('#schBody tr').nth(3).innerText()).replace(/\s+/g,' ');console.log(x.includes('1,978,530')?'ok   4대보험 입력 시 실지급 재계산(1,978,530)':'FAIL 급여 행 '+x);}
 await t.close();process.exit(0);})();
