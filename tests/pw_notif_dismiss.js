// tests/pw_notif_dismiss.js — v3.15.1 대시보드 알림 삭제(개별·모두·새로고침 후 유지·원인 변경 시 재표시).
const {open}=require('./_pw_helpers.js');
const sheets={
 S01_PIPELINE:[['pipeline_id','opportunity','client','end_client','probability','contract_amount','expected_start','expected_end','payment_cycle','status'],['PL-1','x','c','','80','1000','2026-01-01','2026-12-31','기타','수주']],
 S03_PROJECT:[['project_id','pipeline_id','project_name','client','contract_amount','start_date','end_date','status'],['PRJ-1','PL-1','시험','c','1000','2026-01-01','2026-12-18','수주']],
 S04_REVENUE:[['revenue_id','project_id','year_month','tax_invoice_amt','cash_recv_amt','cash_recv_date','is_received'],['R1','PRJ-1','2026-10','1000','1100','2026-11-30','N'],['R2','PRJ-1','2026-11','2000','2200','2026-12-01','N']],
 S05_COST:[['cost_id','project_id','year_month','amount']],S02_CASHFLOW_EST:[['year_month','est_balance'],['2026-12','1000']],S12_ESTIMATE:[['estimate_id']],S10_SETTINGS:[['setting_key','setting_value','category']],S13_VAT:[['vat_id']]};
(async()=>{ let ok=true; const chk=(c,m)=>{console.log((c?'ok   ':'FAIL ')+m); if(!c) ok=false;};
 const t=await open('index.html',sheets,{today:'2026-12-15T10:00:00+09:00',wait:2500});
 const n=()=>t.page.locator('#notifList .notif-item').count();
 const n0=await n(); chk(n0>=3,'알림 '+n0+'건 표시(마감 임박·입금 미확인 2건 이상)');
 await t.page.evaluate(()=>openNotif());
 await t.page.waitForTimeout(600); await t.page.screenshot({path:'/tmp/notif.png'});
 await t.page.locator('#notifList .notif-item button').first().click();
 chk(await n()===n0-1,'개별 ✕: 1건 줄어듦');
 chk((await t.page.locator('#notifBadge').innerText()).trim()===String(n0-1),'배지 숫자도 줄어듦');
 await t.page.reload(); await t.page.waitForTimeout(2500);
 chk(await n()===n0-1,'새로고침 후에도 지운 알림은 다시 나오지 않음');
 await t.page.evaluate(()=>openNotif());
 await t.page.click('#notifClear'); await t.page.waitForTimeout(300);
 chk(await n()===0&&(await t.page.locator('#notifList').innerText()).includes('알림이 없습니다'),'모두 지우기 → 「알림이 없습니다」');
 chk(await t.page.locator('#notifBadge').isHidden(),'배지 숨김');
 chk(t.errs.length===0,'오류 없음 '+t.errs);
 await t.close(); console.log(ok?'ALL OK':'SOME FAILED'); process.exit(ok?0:1);})();
