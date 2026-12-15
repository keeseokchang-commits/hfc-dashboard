// tests/pw_payout_paid.js — v3.15.0 지급 스케줄 「지급완료」 기록(개별·취소·일괄·저장).
const {open}=require('./_pw_helpers.js');
const H15=['payout_id','project_id','year_month','pay_type','person_name','est_item','gross_amt','withheld_amt','ins_emp_amt','employer_amt','net_amt','payment_date','est_status','date_edited','memo','matched_txn_id','pay_actual_date','updated_at'];
const sheets={
 S01_PIPELINE:[['pipeline_id','opportunity','client','end_client','probability','contract_amount','expected_start','expected_end','payment_cycle','status'],['PL-1','x','c','','80','13000000','2026-01-01','2026-12-31','기타','수주']],
 S03_PROJECT:[['project_id','pipeline_id','project_name','client','contract_amount','start_date','end_date','status'],['PRJ-1','PL-1','시험 프로젝트','c','13000000','2026-01-01','2026-12-31','수주']],
 S12_ESTIMATE:[['pipeline_id']],S10_SETTINGS:[['setting_key','setting_value','category']],
 S15_PAYOUT:[H15,
 ['PO-PRJ-1-BIZ-1','PRJ-1','2026-10','사업소득','정지윤','e1','6720000','221760','0','0','6498240','2026-11-10','확정','','','','',''],
 ['PO-PRJ-1-TAX-1','PRJ-1','2026-10','원천세','원천세 납부 · 정지윤','e1','221760','0','0','0','221760','2026-11-10','확정','','','','',''],
 ['PO-PRJ-1-BIZ-2','PRJ-1','2026-11','사업소득','정지윤','e1','10340000','341220','0','0','9998780','2026-12-10','확정','','','','',''],
 ['PO-PRJ-1-TAX-2','PRJ-1','2026-11','원천세','원천세 납부 · 정지윤','e1','341220','0','0','0','341220','2026-12-10','확정','','','','',''],
 ['PO-PRJ-1-TAX-3','PRJ-1','2026-12','원천세','원천세 납부 · 정지윤','e1','341220','0','0','0','341220','2027-01-10','추정','','','','',''],
 ['PO-PRJ-1-BIZ-3','PRJ-1','2026-12','사업소득','정지윤','e1','10340000','341220','0','0','9998780','2027-01-10','추정','','','','','']]};
(async()=>{ let ok=true; const chk=(c,m)=>{console.log((c?'ok   ':'FAIL ')+m); if(!c) ok=false;};
 const t=await open('payout.html',sheets,{today:'2026-12-15T10:00:00+09:00',wait:2500});
 let dlg=null; t.page.on('dialog',async d=>{dlg=d.message(); await d.accept();});
 await t.page.selectOption('#prjSel','PRJ-1'); await t.page.waitForTimeout(600);
 
 chk(await t.page.locator('#schBody button:has-text("지급완료")').count()===6,'지급완료 버튼이 6행 모두에 표시');
 // 개별: 2027-01 행(추정) 지급완료 → 확정으로 바뀌고 실제 지급일 = 지급일
 await t.page.locator('#schBody tr',{hasText:'2026-12'}).first().locator('button:has-text("지급완료")').click(); await t.page.waitForTimeout(300);
 let r4=(await t.page.locator('#schBody tr',{hasText:'2026-12'}).first().innerText()).replace(/\s+/g,' ');
 chk(r4.includes('지급완료')&&r4.includes('취소'),'개별 지급완료 표시 + 취소 버튼: '+r4.slice(-40));
 await t.page.locator('#schBody tr',{hasText:'2026-12'}).first().locator('button:has-text("취소")').click(); await t.page.waitForTimeout(300);
 chk((await t.page.locator('#schBody tr',{hasText:'2026-12'}).first().locator('button:has-text("지급완료")').count())===1,'취소하면 다시 지급완료 버튼');
 // 일괄: 지급일이 12/15 이전인 3건(11/10 사업소득·원천세, 12/10 사업소득)
 await t.page.click('button:has-text("지급일 지난 건 지급완료")'); await t.page.waitForTimeout(400);
 chk(dlg&&dlg.includes('4건'),'일괄 확인창에 대상 4건: '+(dlg||'').split('\n')[0]);
 const left=await t.page.locator('#schBody button:text-is("지급완료")').count();
 chk(left===2,'일괄 후 미완료 2건(2027-01 지급 행)만 남음 ('+left+')');
 await t.page.click('#btnSave'); await t.page.waitForTimeout(800);
 const w=t.writes.S15_PAYOUT||[]; const hdr=w[0]||[]; const ci=hdr.indexOf('pay_actual_date');
 const paidRows=w.slice(1).filter(x=>x[ci]);
 chk(paidRows.length===4&&paidRows.some(x=>x[0]==='PO-PRJ-1-BIZ-2'&&x[ci]==='2026-12-10'),'저장: 지급완료 4행에 실제 지급일 기록(BIZ-2=2026-12-10)');
 chk(t.errs.length===0,'오류 없음 '+t.errs);
 await t.page.screenshot({path:'/tmp/po_paid.png',fullPage:true});
 await t.close(); console.log(ok?'ALL OK':'SOME FAILED'); process.exit(ok?0:1);})();
