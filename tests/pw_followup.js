// tests/pw_followup.js — 대시보드 「자금 후속 처리 대기」(Phase 2 설계서 결정 D2, 2-B / v4.4.0, AT-SD-07 화면 부분, AT-UI-01)
// 직원이 프로젝트가 있는 사업기회를 실주로 전환(대기 건 등록) → 대표가 대시보드에서 확인 → 「일정 정리 실행」 또는 「정리 없이 완료 처리」.
const {open}=require('./_pw_helpers'); const {newState,UID}=require('./_sb_mock');
const vm=require('vm'),fs=require('fs'),path=require('path');
const sc={}; vm.createContext(sc); vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/schema.js'),'utf8')+';this.HEADERS=HEADERS;',sc); const H=sc.HEADERS;
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const txt=(p,sel)=>p.locator(sel).textContent();
const REV=['revenue_id','project_id','year_month','tax_invoice_amt','cash_recv_amt','cash_recv_date','is_received','memo','vat_amt','invoice_plan_date','invoice_date','matched_txn_id','recv_actual_date'];
const sheets=()=>({
  S10_SETTINGS:[['setting_key','setting_value','category']], S02_CASHFLOW_EST:[['year_month','est_balance'],['2026-12','1000']], S13_VAT:[['vat_id']],
  S01_PIPELINE:[H.S01,['PL-2026-001','A사 차세대','A사','A사','100','56000000','2026-11-16','2027-03-15','익월말','수주','','2026-10-01','인력공급'],['PL-2026-002','B사 운영','B사','','100','10000000','2026-11-01','2027-02-28','익월말','수주','','2026-10-05','인력공급']],
  S03_PROJECT:[H.S03,['PRJ-2026-001','A사 차세대','A사','A사','56000000','2026-11-16','2027-03-15','수주','익월말','PL-2026-001',''],['PRJ-2026-002','B사 운영','B사','','10000000','2026-11-01','2027-02-28','수주','익월말','PL-2026-002','']],
  S12_ESTIMATE:[H.S12], S14_HISTORY:[H.S14], S11_GRADE_RATE:[H.S11],
  S04_REVENUE:[REV,['R1','PRJ-2026-001','2026-11','7000000','7700000','2026-12-31','Y','','700000','2026-11-30','2026-11-30','','2026-12-31'],['R2','PRJ-2026-001','2026-12','14000000','15400000','2027-01-31','','','1400000','2026-12-31','','',''],['R3','PRJ-2026-001','2027-01','14000000','15400000','2027-02-28','','','1400000','2027-01-31','','',''],['R9','PRJ-2026-002','2026-12','5000000','5500000','2027-01-31','','','500000','2026-12-31','','','']],
  S05_COST:[['cost_id','project_id','year_month','amount','invoice_date','pay_actual_date'],['C1','PRJ-2026-001','2026-12','11000000','',''],['C9','PRJ-2026-002','2026-12','4000000','','']]});
// 직원(영업)이 실주로 전환한 상태를 만든다 — 실제 저장 함수(모의)를 직원 계정으로 호출
const staffDrop=(st,pid)=>{ const {salesRpc}=require('./_sb_mock'); const cur=st.t.sales_pipeline.find(x=>x.pipeline_id===pid); const who=st.t.app_user.find(u=>u.user_id===UID.sales);
  const row={}; H.S01.forEach(h=>{ row[h]=cur[h]===null||cur[h]===undefined?'':String(cur[h]); }); row.status='실주';
  const r=salesRpc(st,'sales_pipeline_save',{p_row:row,p_expected:cur.updated_at,p_hist:[{pl:pid,target:'상태',old:cur.status,newv:'실주',reason:'고객 예산 취소',source:'pipeline'}]},who,'SALES'); if(r.error) throw new Error(r.error); return r.data; };
(async()=>{
  const {cutoverFromSheets}=require('./_sb_mock');
  // ── 1. 대기 건이 없으면 카드도 알림도 없다 ──
  let st=newState(), sh=sheets(); let t=await open('index.html',sh,{sbState:st,cutover:true,liveSheets:true,today:'2026-12-15T10:00:00+09:00',wait:3500}); let p=t.page;
  chk(await p.locator('#followCard').count()===0&&!(await txt(p,'#notifList')).includes('자금 후속 처리'),'대기 건 없음: 카드 · 알림 없음'); await t.close();

  // ── 2. 직원이 실주로 전환 → 대표 대시보드에 카드와 알림 ──
  st=newState(); sh=sheets(); cutoverFromSheets(st,sh,{});
  const res=staffDrop(st,'PL-2026-001'); chk(res.followup===true&&st.t.sales_followup.length===1,'준비: 직원의 실주 전환으로 대기 건 1건 등록');
  t=await open('index.html',sh,{sbState:st,cutover:false,liveSheets:true,today:'2026-12-15T10:00:00+09:00',wait:3500}); p=t.page;
  let dlg=[]; let accept=false; p.on('dialog',async d=>{ dlg.push(d.message()); if(accept) await d.accept(); else await d.dismiss(); });
  const card=await txt(p,'#followCard');
  chk(card.includes('자금 후속 처리 대기 1건')&&card.includes('PL-2026-001')&&card.includes('A사 차세대')&&card.includes('실주')&&card.includes('홍길동'),'대기 카드: 건수 · 사업기회 · 전환 상태 · 요청자 표시');
  chk(card.includes('미발행 매출 2건 · 미수취 매입 1건이 자금수지 추정에 남아 있습니다'),'대기 카드: 남아 있는 미발행 매출 · 미수취 매입 건수(입금 완료 건 제외)');
  await p.click('#btnNotif'); chk((await txt(p,'#notifList')).includes('자금 후속 처리 대기 1건'),'종 모양 알림에도 표시'); await p.evaluate(()=>closeNotif());
  const btns=await p.locator('#followCard .follow-act button').allTextContents();
  chk(btns.join('|')==='일정 정리 실행|정리 없이 완료 처리'&&(await txt(p,'#followCard .follow-why')).includes('완료 건은 보존'),'버튼 2개와 보존 범위 안내');
  const shape=await p.evaluate(()=>{ const b=[...document.querySelectorAll('#followCard .follow-act button')].map(x=>x.getBoundingClientRect()); return {same:Math.abs(b[0].height-b[1].height)<1&&Math.abs(b[0].top-b[1].top)<1,ov:document.documentElement.scrollWidth<=window.innerWidth+1}; });
  chk(shape.same&&shape.ov,'AT-UI-01 PC: 버튼 높이 · 줄 맞춤, 가로 스크롤 없음');
  await p.locator('#followCard').screenshot({path:'/tmp/follow_pc.png'});
  // 확인 창에서 취소: 아무것도 바뀌지 않는다
  await p.locator('#followCard button',{hasText:'일정 정리 실행'}).click(); await p.waitForTimeout(1200);
  chk(dlg.some(m=>m.includes('미발행 매출 2건')&&m.includes('미수취 매입 1건'))&&st.t.sales_followup[0].status==='대기'&&!t.writes.S04_REVENUE,'확인 창에서 취소: 일정과 대기 건을 그대로 둔다');
  chk(!(await p.locator('#followCard button',{hasText:'일정 정리 실행'}).isDisabled()),'취소 뒤 버튼이 다시 켜진다');
  // 실행
  accept=true; await p.locator('#followCard button',{hasText:'일정 정리 실행'}).click();
  await p.waitForFunction(()=>!document.getElementById('followCard')&&document.getElementById('mainContent').textContent.length>50,null,{timeout:20000}).catch(()=>{});
  await p.waitForTimeout(2500);
  chk(t.writes.S04_REVENUE.map(r=>r[0]).join()==='revenue_id,R1,R9'&&t.writes.S05_COST.map(r=>r[0]).join()==='cost_id,C9','AT-SD-07 일정 정리 실행: 그 사업기회의 미발행 매출(R2 · R3) · 미수취 매입(C1)만 삭제, 입금 완료(R1)와 다른 프로젝트(R9 · C9) 보존');
  const f=st.t.sales_followup[0];
  chk(f.status==='완료'&&f.done_by==='대표'&&f.memo.includes('미발행 매출 2건')&&!!f.done_at,'AT-SD-07 대기 건 완료 처리(처리자 · 일시 · 처리 내용)');
  chk(st.t.sales_history.some(x=>x.target==='청구 스케줄'&&x.new_value==='삭제'&&x.pipeline_id==='PL-2026-001'),'청구 스케줄 정리 이력을 DB 에 추가');
  chk(await p.locator('#followCard').count()===0,'처리 후 다시 읽은 대시보드에 대기 카드 없음');
  chk(!t.writes.S01_PIPELINE&&!t.writes.S03_PROJECT&&!t.writes.S14_HISTORY,'이전된 시트에는 기록하지 않음');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):'')); await t.close();

  // ── 3. 정리 없이 완료 처리 ──
  st=newState(); sh=sheets(); cutoverFromSheets(st,sh,{}); staffDrop(st,'PL-2026-001');
  t=await open('index.html',sh,{sbState:st,cutover:false,liveSheets:true,today:'2026-12-15T10:00:00+09:00',wait:3500}); p=t.page; dlg=[]; p.on('dialog',async d=>{ dlg.push(d.message()); await d.accept(); });
  await p.locator('#followCard button',{hasText:'정리 없이 완료 처리'}).click(); await p.waitForTimeout(3000);
  chk(dlg.some(m=>m.includes('지우지 않고')&&m.includes('자금수지 추정에 계속 남습니다'))&&st.t.sales_followup[0].status==='완료'&&st.t.sales_followup[0].memo==='일정 정리 없이 완료 처리'&&!t.writes.S04_REVENUE,'정리 없이 완료 처리: 영향 안내 후 대기 건만 닫고 청구 일정은 그대로');
  await t.close();

  // ── 4. 정리할 일정이 없는 대기 건 · 휴대폰 · 직원 ──
  st=newState(); sh=sheets(); sh.S04_REVENUE=[REV,sh.S04_REVENUE[1]]; sh.S05_COST=[sh.S05_COST[0]]; cutoverFromSheets(st,sh,{}); staffDrop(st,'PL-2026-001');
  t=await open('index.html',sh,{sbState:st,cutover:false,today:'2026-12-15T10:00:00+09:00',wait:3500,viewport:{width:390,height:800}}); p=t.page; p.on('dialog',d=>d.accept());
  chk((await txt(p,'#followCard')).includes('정리할 미발행 · 미수취 일정이 없습니다')&&(await p.locator('#followCard .follow-act button').allTextContents()).join('|')==='완료 처리','정리할 일정이 없으면 「완료 처리」 버튼만 표시');
  chk(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1&&document.getElementById('followCard').getBoundingClientRect().right<=window.innerWidth+1),'AT-UI-01 휴대폰 390px: 카드가 화면 폭 안에 들어옴');
  await p.locator('#followCard').screenshot({path:'/tmp/follow_m.png'}); await t.close();
  // 대기 건이 2건 이상일 때의 휴대폰 모양(버튼 2개)
  st=newState(); sh=sheets(); cutoverFromSheets(st,sh,{}); staffDrop(st,'PL-2026-001'); staffDrop(st,'PL-2026-002');
  t=await open('index.html',sh,{sbState:st,cutover:false,today:'2026-12-15T10:00:00+09:00',wait:3500,viewport:{width:390,height:800}}); p=t.page;
  chk((await txt(p,'#followCard')).includes('대기 2건')&&await p.locator('#followCard .follow-item').count()===2&&await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'대기 2건: 건별로 표시, 휴대폰에서 가로 스크롤 없음');
  await p.locator('#followCard').screenshot({path:'/tmp/follow_m2.png'}); await t.close();

  console.log(fail?`\n실패 ${fail}건`:'\nALL OK'); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
