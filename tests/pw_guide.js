// tests/pw_guide.js — v3.16.0 업무 안내 화면 표시·이동 링크·대시보드/리포트 링크.
const {open}=require('./_pw_helpers.js');
(async()=>{ let ok=true; const chk=(c,m)=>{console.log((c?'ok   ':'FAIL ')+m); if(!c) ok=false;};
 let t=await open('guide.html#B',{},{today:'2026-12-15T10:00:00+09:00',wait:1500});
 chk(await t.page.locator('.gd-item').count()===42,'안내 항목 42개 표시(v5.0.0 이전 카드 4개 · 이력서 등록 · 인력 프로필 항목 삭제)');
 chk(await t.page.locator('#gdChips .tab-btn').count()===5,'구분 5개(A~E) 바로가기');
 chk((await t.page.locator('.side-nav-item.active').innerText()).includes('업무 안내'),'사이드바에서 「업무 안내」 활성');
 chk(await t.page.locator('#B1 .gd-go a[href="cashflow.html"]').count()===1,'B1에서 자금수지로 이동 링크');
 chk(t.errs.length===0,'오류 없음 '+t.errs);
 await t.page.setViewportSize({width:900,height:1000}); await t.page.waitForTimeout(300);
 await t.page.screenshot({path:'/tmp/guide.png'}); await t.close();
 const sheets={S01_PIPELINE:[['pipeline_id','status']],S03_PROJECT:[['project_id']],S04_REVENUE:[['revenue_id']],S05_COST:[['cost_id']],S02_CASHFLOW_EST:[['year_month']],S12_ESTIMATE:[['estimate_id']],S10_SETTINGS:[['setting_key']],S13_VAT:[['vat_id']]};
 t=await open('index.html',sheets,{today:'2026-12-15T10:00:00+09:00',wait:2000});
 chk(await t.page.locator('a[href="guide.html#B"]').count()>=1,'대시보드 마감 체크리스트에 「월마감 순서 보기」 링크'); chk(t.errs.length===0,'대시보드 오류 없음 '+t.errs); await t.close();
 t=await open('report.html',sheets,{today:'2026-12-15T10:00:00+09:00',wait:2000});
 chk(await t.page.locator('a[href="guide.html#B"]').count()>=1,'월마감 리포트에 「월마감 순서 보기」 링크'); await t.close();
 console.log(ok?'ALL OK':'SOME FAILED'); process.exit(ok?0:1);})();
