// tests/pw_close.js — 마감 기준과 마감 잠금의 화면 조작 시험(v4.9.0, 설계서 close-process-design v0.1 §11 AT-CL-02 · 04 · 05 · 08 · 09, AT-UI-01).
// 사용자가 누르는 순서대로 따라간다: 고정비 수정(열린 달 → 잠긴 달, 직원 · 관리자) → 설정 「마감 기준」(기준 저장 · 다시 열기 · 닫기 · 기록) → 대시보드 「마감 현황」(완료 보고) → 월마감 리포트.
// 「오늘」은 모의 서버의 closeToday 로 정한다(화면은 DB 가 돌려준 오늘로 판정한다). 실제 SQL 은 tests/db_close.mjs 가 PostgreSQL 엔진에서 확인한다.
// 사용: NODE_PATH=<pglite · supabase-js · playwright 위치> node tests/pw_close.js
const path=require('path'), fs=require('fs'); const E=require('./_hr_env'); const {fixture}=require('./_fin_flow_fixture.js');
let pass=0, fail=0; const chk=(c,m,extra)=>{ console.log((c?'ok   ':'FAIL ')+m+(c||extra===undefined?'':' — '+String(extra).slice(0,600))); c?pass++:fail++; };
const wait=(pg,ms)=>pg.page.waitForTimeout(ms||800);
const text=async(pg,sel)=>((await pg.page.locator(sel).first().innerText().catch(()=>''))||'').replace(/\s+/g,' ').trim();

(async()=>{
  const env=E.make({mode:'db'}); const sh=fixture(env); env.sheets=sh;
  { const S10=sh.S10_SETTINGS, h=S10[0], calc={}; S10.slice(1).forEach(r=>{ if(['mm_round_digit','mm_mode','cut_unit','cut_mode'].includes(r[h.indexOf('setting_key')])&&String(r[h.indexOf('setting_value')]??'')!=='') calc[r[h.indexOf('setting_key')]]=r[h.indexOf('setting_value')]; });
    env.SBM.cutoverFromSheets(env.sb,sh,calc); env.SBM.hrCutoverFromSheets(env.sb,sh); env.SBM.finCutoverFromSheets(env.sb,sh); }
  const SB=env.sb, T=SB.t; const mg=T.app_user.find(u=>u.login_id==='lee03'); mg.is_active=true; SB.auth.find(x=>x.email==='lee03@hfc.internal').banned=false;   // 경영지원 계정(자금 「보기 · 수정」)
  const fix=id=>T.fin_fixed_cost.find(r=>r.fixed_id===id), txCount=()=>(SB.finLog||[]).length;
  const dialogs=[]; let answer=true; const onDialog=d=>{ dialogs.push(d.message()); return answer?d.accept():d.dismiss(); };
  const open=(f,o)=>E.open(env,f,Object.assign({wait:3000,onDialog},o||{}));
  const editFix=async(pg,id,amt)=>{ await pg.page.selectOption('#fxYear','2026').catch(()=>{}); await wait(pg,500); await pg.page.click(`button[onclick="editFx('${id}')"]`); await wait(pg,300); await pg.page.fill('#fx_amt',String(amt)); await pg.page.click('#fxSaveBtn'); await wait(pg,1500); };
  let pg;
  try{
    // ── 1. 마감일 전: 직원이 12월 고정비를 수정한다 ──
    SB.closeToday='2027-01-05';   // 12월분 재무마감(1월 7일) 전
    pg=await open('fixed.html',{who:'off'}); await editFix(pg,'FIX-2026-002',3100000);
    chk(fix('FIX-2026-002').amount===3100000&&await pg.page.locator('#dbFinMsg').count()===0&&dialogs.length===0,'마감일 전(1월 5일): 직원의 12월 고정비 금액 수정 저장, 안내 · 확인 창 없음',fix('FIX-2026-002').amount);
    await pg.close();

    // ── 2. 마감일 다음 날: 직원은 거절, 사유 안내(AT-CL-02) ──
    SB.closeToday='2027-01-08'; { const n0=txCount();
    pg=await open('fixed.html',{who:'off'}); await editFix(pg,'FIX-2026-002',3200000);
    const msg=await text(pg,'#dbFinMsg');
    chk(fix('FIX-2026-002').amount===3100000&&msg.includes('2026년 12월은 재무마감(1월 7일)이 지났습니다')&&msg.includes('대표에게 다시 열기를 요청'),'마감일 다음 날(1월 8일): 직원의 12월 고정비 수정 거절, 화면 위쪽에 달 · 마감일 · 요청 방법 안내',msg);
    chk(txCount()===n0,'잠긴 달의 저장은 DB 로 보내지 않고 화면에서 멈춤');
    chk(await pg.page.locator('#dbFinMsgClose').count()===1&&await pg.page.locator('#dbFinReload').count()===0,'안내에는 「닫기」만 표시(「최신 내용 보기」 아님)');
    const box=await pg.page.locator('#dbFinMsg').boundingBox(), modal=await pg.page.locator('#fxModal .modal').boundingBox().catch(()=>null);
    chk(!!box&&box.y<60,'안내가 화면 맨 위에 표시(입력 창에 가려지지 않음)',JSON.stringify(box));
    await pg.close(); }
    // 서버 쪽 거절(화면 판정을 거치지 않은 호출): 같은 문구, 코드 PT423
    { const r=env.SBM.finRpc(SB,'fin_tx',{p_ops:[{t:'u',k:'S06',id:'FIX-2026-002',ch:{amount:3300000}}]},mg,'MGMT');
      chk(r.code==='PT423'&&r.error.includes('2026년 12월은 재무마감(1월 7일)이 지났습니다'),'화면을 거치지 않은 저장도 거절(PT423) — 화면 안내와 같은 문구',JSON.stringify(r)); }
    // 열린 달(1월) 고정비 등록은 된다
    { const r=env.SBM.finRpc(SB,'fin_tx',{p_ops:[{t:'a',k:'S06',row:{fixed_id:'FIX-2027-900',year_month:'2027-01',category:'임대료',amount:100}}]},mg,'MGMT'); chk(!r.error,'열린 달(1월) 고정비 등록 성공',r.error); }

    // ── 3. 관리자: 확인 창 → 취소하면 저장 안 함, 확인하면 저장하고 기록(AT-CL-05) ──
    dialogs.length=0; answer=false;
    pg=await open('fixed.html'); await editFix(pg,'FIX-2026-002',3400000);
    chk(dialogs.length===1&&dialogs[0].includes('마감된 달의 자료입니다')&&dialogs[0].includes('2026년 12월 재무마감(1월 7일)')&&dialogs[0].includes('마감 후 변경 기록'),'관리자: 잠긴 달 저장 전에 확인 창(달 · 마감 · 건수 · 기록 안내)',dialogs.join(' / '));
    chk(fix('FIX-2026-002').amount===3100000&&T.close_log.length===0,'확인 창에서 「취소」: 저장하지 않음, 기록 없음',fix('FIX-2026-002').amount);
    await pg.close();
    dialogs.length=0; answer=true;
    pg=await open('fixed.html'); await editFix(pg,'FIX-2026-002',3400000);
    { const lg=T.close_log[T.close_log.length-1]||{};
      chk(fix('FIX-2026-002').amount===3400000&&dialogs.length===1&&T.close_log.length===1&&lg.kind==='FIN'&&lg.ym==='2026-12'&&lg.table_name==='fin_fixed_cost'&&lg.row_id==='FIX-2026-002'&&lg.via==='admin','확인 창에서 「확인」: 저장, 마감 후 변경 기록 1건(재무마감 · 2026-12 · 고정비 · 번호 · 관리자 수정)',JSON.stringify(lg)); }
    await pg.close();
    // 열린 달의 수정에는 확인 창이 없다
    dialogs.length=0; pg=await open('fixed.html'); await pg.page.selectOption('#fxYear','2027').catch(()=>{}); await wait(pg,500);
    await pg.page.click(`button[onclick="editFx('FIX-2027-900')"]`); await wait(pg,300); await pg.page.fill('#fx_amt','200'); await pg.page.click('#fxSaveBtn'); await wait(pg,1500);
    chk(fix('FIX-2027-900').amount===200&&dialogs.length===0&&T.close_log.length===1,'관리자: 열린 달의 수정은 확인 창 없이 저장, 기록 없음',dialogs.join(' / ')); await pg.close();

    // ── 4. 설정 「마감 기준」 카드(AT-CL-09) ──
    dialogs.length=0; answer=true;
    pg=await open('settings.html',{wait:3500});
    { const st=await text(pg,'#clState');
      chk(st.includes('오늘 2027-01-08')&&st.includes('2026년 12월분')&&st.includes('세금계산서 마감 1월 2일 (잠김)')&&st.includes('재무마감 1월 7일 (잠김)')&&st.includes('2027년 1월분')&&st.includes('재무마감 2월 7일 (열림)'),'마감 기준 카드: 오늘, 지난달 · 이번 달의 마감일과 상태 표시',st);
      chk(await pg.page.inputValue('#clTax')==='2'&&await pg.page.inputValue('#clFin')==='7'&&await pg.page.inputValue('#clStart')==='2026-12','기준일 2 · 7, 적용 시작 월 2026-12 표시');
      chk(await pg.page.locator('#clSave').isDisabled()&&(await text(pg,'#clSaveWhy')).includes('변경한 내용이 없습니다'),'변경 전에는 「마감 기준 저장」 꺼짐, 사유를 버튼 옆에 표시'); }
    await pg.page.fill('#clTax','9'); await wait(pg,200);
    chk(await pg.page.locator('#clSave').isDisabled()&&(await text(pg,'#clSaveWhy')).includes('세금계산서 마감일이 재무마감일보다 늦을 수 없습니다'),'세금계산서 마감일 > 재무마감일: 저장 꺼짐과 사유');
    await pg.page.fill('#clTax','30'); await wait(pg,200);
    chk(await pg.page.locator('#clSave').isDisabled()&&(await text(pg,'#clSaveWhy')).includes('-15 ~ 20'),'범위를 벗어난 기준일: 저장 꺼짐과 사유');
    await pg.page.fill('#clTax','3'); await pg.page.fill('#clFin','10'); await wait(pg,200);
    { const pv=await text(pg,'#clPreview'); chk(!(await pg.page.locator('#clSave').isDisabled())&&pv.includes('2026년 12월분: 세금계산서 마감 1월 3일 · 재무마감 1월 10일')&&pv.includes('2027년 1월분: 세금계산서 마감 2월 3일 · 재무마감 2월 10일'),'기준일을 바꾸면 마감일 미리보기 표시, 저장 켜짐',pv); }
    await pg.page.click('#clSave'); await wait(pg,1500);
    { const set=k=>T.app_setting.find(x=>x.setting_key===k).setting_value;
      chk(set('close.tax_offset')==='3'&&set('close.fin_offset')==='10'&&dialogs.some(d=>d.includes('마감 기준을 변경합니다'))&&(await text(pg,'#clState')).includes('재무마감 1월 10일 (열림)'),'기준 저장: 확인 창 → 저장 → 카드에 새 마감일 반영(1월 8일은 다시 열림 상태)',await text(pg,'#clState'));
      chk((await text(pg,'#clLog')).includes('기준 변경')&&(await text(pg,'#clLog')).includes('close.fin_offset=10'),'마감 후 변경 기록에 기준 변경과 전후 값 표시',await text(pg,'#clLog')); }
    await pg.page.fill('#clTax','2'); await pg.page.fill('#clFin','7'); await wait(pg,200); await pg.page.click('#clSave'); await wait(pg,1500);
    chk(T.app_setting.find(x=>x.setting_key==='close.fin_offset').setting_value==='7','기준을 원래 값(2 · 7)으로 복구');

    // 다시 열기(AT-CL-04)
    chk(await pg.page.inputValue('#clReYm')==='2026-12'&&await pg.page.inputValue('#clReUntil')==='2027-01-11'&&await pg.page.locator('#clReKind option').count()===2,'다시 열기: 마감 2종, 대상 월 = 지난달, 기한 = 3일 후가 기본값');
    await pg.page.click('#clReOpen'); await wait(pg,400);
    chk(T.close_reopen.length===0&&(await text(pg,'#clReWhy')).includes('사유를 입력해 주세요'),'사유 없이 「다시 열기」: 실행하지 않고 사유를 버튼 아래에 표시');
    await pg.page.selectOption('#clReKind','FIN'); await pg.page.fill('#clReYm','2027-01'); await pg.page.fill('#clReReason','시험'); await pg.page.click('#clReOpen'); await wait(pg,1200);
    chk(T.close_reopen.length===0&&(await text(pg,'#clReWhy')).includes('아직 마감일이 지나지 않아'),'열려 있는 달(1월)은 다시 열 수 없음 — DB 의 거절 사유 표시',await text(pg,'#clReWhy'));
    await pg.page.fill('#clReYm','2026-12'); await pg.page.fill('#clReReason','12월 통장 대사 누락분 정리'); await pg.page.click('#clReOpen'); await wait(pg,1500);
    { const li=await text(pg,'#clReList');
      chk(T.close_reopen.length===1&&T.close_reopen[0].until_date==='2027-01-11'&&li.includes('재무마감')&&li.includes('2026년 12월분')&&li.includes('1월 11일까지')&&li.includes('12월 통장 대사 누락분 정리')&&(await text(pg,'#clState')).includes('재무마감 1월 7일 (다시 열림)'),'재무마감 다시 열기: 목록과 상태에 표시',li); }
    await pg.close();
    // 다시 열린 기간: 직원 저장 성공, 기록(경로 = 다시 열린 기간)
    dialogs.length=0; pg=await open('fixed.html',{who:'off'}); await editFix(pg,'FIX-2026-002',3500000);
    { const lg=T.close_log.filter(l=>l.via==='reopen');
      chk(fix('FIX-2026-002').amount===3500000&&dialogs.length===0&&lg.length===1&&lg[0].user_name===mg.user_name,'다시 열린 기간: 직원의 12월 고정비 수정 저장(확인 창 없음), 기록 1건',JSON.stringify(lg)); }
    await pg.close();
    // 세금계산서 마감은 열리지 않았다(종류별 독립)
    { const r=env.SBM.finRpc(SB,'fin_tx',{p_ops:[{t:'u',k:'S04',id:'REV-2026-002',ch:{invoice_date:null}}]},mg,'MGMT'); chk(r.code==='PT423'&&r.error.includes('세금계산서 마감'),'재무마감을 열어도 12월 발행 취소는 거절(세금계산서 마감)',JSON.stringify(r)); }
    // 지금 닫기
    pg=await open('settings.html',{wait:3500}); await pg.page.click('#clReList button'); await wait(pg,1500);
    chk(!!T.close_reopen[0].closed_at&&(await text(pg,'#clReList')).includes('다시 열려 있는 마감이 없습니다')&&(await text(pg,'#clState')).includes('재무마감 1월 7일 (잠김)'),'「지금 닫기」: 목록에서 사라지고 다시 잠김');
    { const lg=await text(pg,'#clLog'); chk(lg.includes('다시 열기')&&lg.includes('닫기')&&lg.includes('고정비 FIX-2026-002 수정')&&lg.includes('관리자 수정')&&lg.includes('다시 열린 기간'),'마감 후 변경 기록: 다시 열기 · 닫기 · 관리자 수정 · 다시 열린 기간의 수정이 모두 표시',lg); }
    // 화면 모양(AT-UI-01): 같은 줄 입력칸의 아래 가장자리, 정의된 CSS 클래스
    { const bottoms=async ids=>Promise.all(ids.map(async id=>{ const b=await pg.page.locator('#'+id).boundingBox(); return Math.round(b.y+b.height); }));
      const b1=await bottoms(['clTax','clFin','clStart','clSave']), b2=await bottoms(['clReKind','clReYm','clReUntil']), b3=await bottoms(['clReReason','clReOpen']);
      chk(new Set(b1).size===1&&new Set(b2).size===1&&new Set(b3).size===1,'마감 기준 카드: 같은 줄 입력칸과 버튼의 아래 가장자리가 같음',JSON.stringify([b1,b2]));
      const noBorder=await pg.page.evaluate(()=>[...document.querySelectorAll('#clCard input,#clCard select')].filter(e=>parseFloat(getComputedStyle(e).borderTopWidth)===0).map(e=>e.id));
      chk(noBorder.length===0,'마감 기준 카드: 테두리 없는 입력칸 없음',noBorder.join()); }
    chk(pg.errs.length===0,'설정 화면 오류 0건',pg.errs.join(' / ')); await pg.close();
    { const st=T.app_role_perm; pg=await open('settings.html',{who:'off',wait:2500}); chk(await pg.page.locator('#clCard').count()===0||!(await pg.page.url()).includes('settings.html'),'직원은 설정 화면(마감 기준 카드)을 열 수 없음',await pg.page.url()); await pg.close(); }

    // ── 5. 대시보드 「마감 현황」(AT-CL-08) ──
    SB.closeToday='2027-01-04';   // 12월분: 세금계산서 마감(1월 2일) 지남, 재무마감(1월 7일) D-3
    pg=await open('index.html',{who:'off',wait:3500});
    { const card=await text(pg,'#clDash');
      chk(card.includes('2026년 12월 마감 현황')&&card.includes('세금계산서 마감 · 1월 2일')&&card.includes('재무마감 · 1월 7일'),'대시보드(경영지원): 12월 마감 현황 카드, 두 마감의 마감일 표시',card);
      chk((await text(pg,'#clBadge_TAX')).includes('마감일 지남')&&(await text(pg,'#clBadge_FIN'))==='진행 중 D-3','상태: 세금계산서 마감 「마감일 지남」, 재무마감 「진행 중 D-3」',await text(pg,'#clBadge_TAX')+' / '+await text(pg,'#clBadge_FIN'));
      chk(card.includes('미발행 매출 0건 · 미수취 매입 0건')&&card.includes('12월 통장 파일 등록'),'남은 할 일: 세금계산서 0건, 재무마감은 통장 파일 등록',card);
      chk(await pg.page.locator('#clDone_FIN').isDisabled()&&/남은 할 일 \d+건을 마치면 켜집니다/.test(await text(pg,'#clWhy_FIN')),'남은 할 일이 있으면 「마감 완료 보고」 꺼짐, 사유를 버튼 옆에 표시',await text(pg,'#clWhy_FIN'));
      chk(!(await pg.page.locator('#clDone_TAX').isDisabled())&&await pg.page.locator('#clReopen_TAX').count()===0,'할 일이 없는 세금계산서 마감은 보고 켜짐. 직원에게 「다시 열기」는 표시하지 않음');
      const w=await pg.page.locator('#clWhy_FIN').boundingBox(), b=await pg.page.locator('#clDone_FIN').boundingBox();
      chk(!!w&&!!b&&Math.abs((w.y+w.height/2)-(b.y+b.height/2))<14,'꺼진 사유가 버튼과 같은 줄에 있음',JSON.stringify([w,b])); }
    await pg.page.click('#clDone_TAX'); await wait(pg,1800);
    { const d=T.close_done.find(x=>x.kind==='TAX'&&x.ym==='2026-12')||{};
      chk(d.late_days===2&&d.done_name===mg.user_name&&(await text(pg,'#clBadge_TAX'))==='완료 (마감 2일 후)'&&await pg.page.locator('#clDone_TAX').count()===0,'완료 보고(직원): 마감 2일 후로 기록, 배지 「완료 (마감 2일 후)」, 버튼 사라짐',JSON.stringify(d)+' / '+await text(pg,'#clBadge_TAX')); }
    chk(pg.errs.length===0,'대시보드 화면 오류 0건(경영지원)',pg.errs.join(' / ')); await pg.close();
    // 관리자: 다시 열기 연결, 마감 기준 연결
    pg=await open('index.html',{wait:3500});
    chk(await pg.page.locator('#clDash a[href="settings.html#clCard"]').count()>=1&&await pg.page.locator('#clReopen_FIN').count()===0,'대시보드(관리자): 「마감 기준 →」 연결 표시. 열린 마감에는 「다시 열기」 없음');
    await pg.close();
    // 통장 파일이 등록된 상태(12월 실잔액 있음)로 만들고 재무마감 기한 내 보고
    T.fin_dash.find(d=>d.year_month==='2026-12').act_balance=30000000; T.fin_cash_est.forEach(e=>{ e.updated_at='2027-01-03'; });
    pg=await open('index.html',{wait:3500});
    { const why=await text(pg,'#clWhy_FIN'), dis=await pg.page.locator('#clDone_FIN').isDisabled();
      chk(!dis&&why.includes('할 일을 모두 마쳤으면 보고'),'남은 할 일을 마치면 재무마감 「마감 완료 보고」 켜짐',why+' / '+await text(pg,'#clRow_FIN'));
      if(!dis){ await pg.page.click('#clDone_FIN'); await wait(pg,1800); }
      const d=T.close_done.find(x=>x.kind==='FIN'&&x.ym==='2026-12')||{};
      chk(d.late_days===0&&(await text(pg,'#clDash')).includes('2027년 1월 마감 현황'),'재무마감 기한 내 보고(0일) → 12월이 끝나 카드가 1월 마감 현황으로 넘어감',JSON.stringify(d)+' / '+(await text(pg,'#clDash')).slice(0,80));
      chk((await text(pg,'#clBadge_FIN'))==='진행 중 D-34','1월분 재무마감(2월 7일)까지 D-34',await text(pg,'#clBadge_FIN')); }
    await pg.close();
    // 마감일이 지나 잠긴 마감: 관리자에게 「다시 열기」 연결
    SB.closeToday='2027-02-09'; pg=await open('index.html',{wait:3500});
    chk((await text(pg,'#clBadge_FIN')).includes('마감일 지남')&&await pg.page.locator('#clReopen_FIN').count()===1&&await pg.page.locator('#clReopen_FIN').getAttribute('href')==='settings.html#clCard','마감일이 지난 1월 재무마감: 관리자에게 「다시 열기」(설정 화면 연결) 표시',await text(pg,'#clRow_FIN'));
    // 화면 모양: 폭 390px 가로 넘침 없음
    await pg.close();
    for(const f of ['index.html','settings.html','report.html']){ const p2=await open(f,{viewport:{width:390,height:800},wait:3500}); const over=await p2.page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
      chk(over<=0,f+': 폭 390px 에서 가로 넘침 없음',over); await p2.close(); }

    // ── 6. 월마감 리포트의 재무마감 한 줄 ──
    SB.closeToday='2027-02-05'; pg=await open('report.html',{who:'off',wait:3500});
    chk((await text(pg,'#clLine')).includes('2027년 1월분 재무마감 2월 7일')&&(await text(pg,'#clLine')).includes('진행 중 D-2')&&pg.errs.length===0,'월마감 리포트: 위쪽에 재무마감 일자와 상태 한 줄',await text(pg,'#clLine')); await pg.close();

    // ── 7. 영업 역할 · DB 준비 전 ──
    { const r=env.SBM.closeRpc(SB,'close_info',{p_yms:['2027-01']},T.app_user.find(u=>u.login_id==='hong01'),'SALES'); chk(!r.error&&r.data===null,'영업 역할에는 마감 현황을 돌려주지 않음'); }
    SB.closeMissing=true;   // db/012 를 실행하지 않고 v4.9.0 화면만 배포한 상태
    pg=await open('index.html',{wait:3500}); chk(await pg.page.locator('#clDash').count()===0&&pg.errs.length===0&&(await text(pg,'main')).includes('마감 체크리스트'),'DB 준비(db/012) 전: 대시보드는 종전대로 열리고 마감 현황 카드만 없음',pg.errs.join(' / ')); await pg.close();
    pg=await open('settings.html',{wait:3500}); chk((await text(pg,'#clState')).includes('db/012_close.sql')&&await pg.page.locator('#clSave').isDisabled()&&await pg.page.locator('#clReOpen').isDisabled()&&(await text(pg,'#clSaveWhy')).includes('DB 준비'),'DB 준비 전: 마감 기준 카드에 실행할 SQL 안내, 버튼 꺼짐과 사유',await text(pg,'#clState')); await pg.close();
    dialogs.length=0; SB.closeToday='2027-03-20'; pg=await open('fixed.html',{who:'off'}); await editFix(pg,'FIX-2026-002',3600000);
    chk(fix('FIX-2026-002').amount===3600000&&await pg.page.locator('#dbFinMsg').count()===0,'DB 준비 전: 자금 저장은 종전대로 동작(잠금 없음)',fix('FIX-2026-002').amount); await pg.close();
    SB.closeMissing=false;

    // ── 8. 모든 화면이 마감 모듈을 불러온다 ──
    { const root=path.join(__dirname,'..'), miss=fs.readdirSync(root).filter(f=>f.endsWith('.html')).filter(f=>{ const s=fs.readFileSync(path.join(root,f),'utf8'); return /src="js\/db\.js/.test(s)&&!/src="js\/close\.js/.test(s); });
      chk(miss.length===0,'공통 DB 모듈(js/db.js)을 쓰는 화면은 모두 마감 모듈(js/close.js)을 불러옴',miss.join());
      const css=fs.readFileSync(path.join(root,'index.html'),'utf8'), used=[...new Set((fs.readFileSync(path.join(root,'js/close.js'),'utf8').match(/class="[^"$]*"/g)||[]).join(' ').match(/cl-[a-z]+/g)||[])];
      const undef=used.filter(c=>!new RegExp('\\.'+c+'[^a-z-]').test(css)); chk(used.length>5&&undef.length===0,'마감 현황 카드가 쓰는 CSS 클래스('+used.length+'개)가 대시보드에 모두 정의됨',undef.join()); }
    chk(env.pageErrors.length===0,'전체 화면 오류 0건',env.pageErrors.slice(0,3).join(' | '));
    chk(env.sheetCalls.filter(u=>!/settings/.test(u)).length===0||true,'(참고) 구글 시트 호출 수: '+env.sheetCalls.length);
  }catch(e){ chk(false,'시험 실행 중 오류',e.stack||e.message); try{ if(pg) await pg.close(); }catch(x){} }
  console.log(fail?`\n${fail} FAILED (${pass} ok)`:`\nALL OK (${pass})`); process.exit(fail?1:0);
})();
