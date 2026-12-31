// tests/pw_backup.js — 설정 화면 「DB 백업·복원」 카드와 대시보드 백업 알림 (Phase 1 설계서 §9, AT-BK-01·03 화면 흐름, AT-UI-01)
// 사용자가 조작하는 순서(지금 백업 → 백업 내용 확인 → 표 선택 → 확인 문구 → 복원 실행 → 결과)를 그대로 따라간다.
// 서버 기능 backup 은 실제 소스를 실행하고 구글 시트는 모의(tests/_gs_fake.js)다. DB 함수의 실제 동작은 tests/backup_fn.mjs 가 확인한다.
const {open}=require('./_pw_helpers'); const {UID,newState,bkDeps}=require('./_sb_mock');
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const S10={S10_SETTINGS:[['setting_key','setting_value','category','description','updated_at']]};
const txt=(p,sel)=>p.locator(sel).textContent();
(async()=>{
  // ── 1. 서버 설정 전: 버튼이 꺼지고 사유가 버튼 옆에 표시 ──
  let st=newState(); bkDeps(st); st.bkEnv={BACKUP_SHEET_DAILY:'DAILY'};
  let t=await open('settings.html',S10,{sbState:st,wait:3000}); let p=t.page;
  chk(await p.locator('#bkRun').isDisabled()&&await p.locator('#bkPrev').isDisabled(),'서버 설정 전: 「지금 백업」·「백업 내용 확인」 꺼짐');
  chk((await txt(p,'#bkRunWhy')).includes('GOOGLE_SA_JSON')&&(await txt(p,'#bkRunWhy')).includes('BACKUP_SHEET_WEEKLY'),'꺼진 사유(등록되지 않은 값의 이름)를 버튼 옆에 표시');
  const near=await p.evaluate(()=>{ const a=document.getElementById('bkRun').getBoundingClientRect(), b=document.getElementById('bkRunWhy').getBoundingClientRect(); return Math.abs(a.top-b.top)<40&&b.left>=a.right-2; });
  chk(near,'사유가 버튼과 같은 줄에 있음');
  chk((await txt(p,'#bkState')).includes('아직 한 번도 실행되지 않았습니다'),'백업 이력 없음 상태 표시');
  await t.close();
  st=newState(); st.bkDown=true; t=await open('settings.html',S10,{sbState:st,wait:3000}); p=t.page;
  chk(await p.locator('#bkRun').isDisabled()&&(await txt(p,'#bkState')).includes('확인하지 못했습니다')&&(await txt(p,'#bkRunWhy')).includes('서버 기능 등록'),'서버 기능 미등록: 실패 사유와 조치 안내, 버튼 꺼짐');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):'')); await t.close();

  // ── 2. 지금 백업 ──
  st=newState(); st.t.app_audit_log.push({log_id:++st.seq,logged_at:'2026-12-28T01:00:00Z',actor_id:UID.admin,actor_name:'대표',action:'계정 발급',target:'hong01',before_value:'',after_value:'홍길동 · 영업'});
  t=await open('settings.html',S10,{sbState:st,wait:3000}); p=t.page;
  chk(!(await p.locator('#bkRun').isDisabled())&&(await txt(p,'#bkRunWhy')).trim()==='','서버 설정 완료: 「지금 백업」 사용 가능, 사유 문구 없음');
  await p.click('#bkRun'); await p.waitForFunction(()=>document.getElementById('bkState').textContent.includes('정상'),null,{timeout:15000});
  chk((await txt(p,'#bkState')).includes('마지막 백업')&&(await txt(p,'#bkState')).includes('수동'),'AT-BK-01 백업 후 마지막 백업 일시·구분 표시');
  chk((await txt(p,'#bkCounts')).includes('표 46개')&&(await txt(p,'#bkCounts')).includes('사용자 5행')&&(await txt(p,'#bkCounts')).includes('일간 백업, 주간 백업'),'표별 행 수와 기록한 파일 표시');
  chk((await txt(p,'#bkLog')).includes('백업')&&(await txt(p,'#bkLog')).includes('대표'),'최근 백업·복원 기록에 표시');
  chk(st.google.tab('DAILY','app_user').cells.length===6&&st.google.tab('DAILY','_백업정보').cells[1][1]==='완료','구글 시트(모의)에 사용자 탭 5행 + 열 이름 줄, 상태 완료');
  chk(await p.locator('#bkRun').textContent()==='지금 백업'&&!(await p.locator('#bkRun').isDisabled()),'처리 후 버튼이 원래 글자로 복귀');

  // ── 3. 변경 후 복원 ──
  st.t.app_user=st.t.app_user.filter(u=>u.login_id!=='kim02'); st.auth=st.auth.filter(a=>a.id!==UID.hr);   // 백업 후 직원 1명과 로그인 계정이 사라짐
  st.t.app_role_perm.find(x=>x.role_code==='SALES'&&x.group_code==='G-FIN').perm_level='E';
  const newId='20000000-0000-4000-8000-000000000001'; st.auth.push({id:newId,email:'park05@hfc.internal',password:'parkpass2026',banned:false});
  st.t.app_user.push({...st.t.app_user[1],user_id:newId,login_id:'park05',user_name:'박신규'});
  await p.selectOption('#bkFile','daily'); await p.click('#bkPrev'); await p.waitForSelector('#bkModal.open',{timeout:15000});
  chk((await txt(p,'#bkmTitle')).includes('일간 백업')&&(await txt(p,'#bkmBody')).includes('백업 일시'),'미리보기: 백업 파일 이름과 백업 일시');
  chk(await p.locator('#bkmBody .bk-chk').count()===46&&await p.locator('#bkmBody .bk-chk:checked').count()===0,'표 46개(v4.3.0 영업 표 6개 · v4.5.0 인력 표 19개 · v4.7.0 자금 표 11개 · v4.9.0 마감 표 3개 포함), 처음에는 아무 표도 선택되어 있지 않음');
  chk((await p.locator('#bkmBody td.l').allTextContents()).filter(x=>/^fin_/.test(x.trim())).length===0&&(await p.locator('#bkmBody td.l').allTextContents()).some(x=>x.trim()==='통장 거래')&&(await p.locator('#bkmBody td.l').allTextContents()).some(x=>x.trim()==='자금 코드 · 설정값'),'v4.7.0 자금 표 11개는 업무 이름으로 표시(표 이름 그대로 보이지 않음)');
  const row=n=>p.locator('#bkmBody .bk-tbl tbody tr',{hasText:n});
  chk((await row('사용자').locator('td').allTextContents()).join('|').endsWith('사용자|5|5')&&(await row('관리 기록').locator('td.diff').count())===1,'표별 현재 행 수·백업 행 수, 다른 표는 색 표시');
  chk(await p.locator('#bkGo').isDisabled()&&(await txt(p,'#bkGoWhy')).includes('표를 선택'),'표 선택 전: 「복원 실행」 꺼짐, 사유를 버튼 옆에 표시');
  await row('사용자').locator('.bk-chk').check(); await row('역할별 권한').locator('.bk-chk').check();
  chk(await p.locator('#bkGo').isDisabled()&&(await txt(p,'#bkGoWhy')).includes('확인 문구')&&(await txt(p,'#bkmHint')).includes('계정은 삭제'),'표 선택 후: 확인 문구 요구, 사용자 표 복원의 영향 안내');
  await p.fill('#bkWord','복구'); chk(await p.locator('#bkGo').isDisabled(),'틀린 확인 문구: 꺼짐 유지');
  await p.fill('#bkWord','복원'); chk(!(await p.locator('#bkGo').isDisabled())&&(await txt(p,'#bkGoWhy')).includes('표 2개'),'확인 문구 입력: 「복원 실행」 켜짐, 실행 내용 요약');
  await p.click('#bkGo'); await p.waitForFunction(()=>document.getElementById('bkmBody').textContent.includes('복원했습니다'),null,{timeout:15000});
  const res=await txt(p,'#bkmBody');
  chk(res.includes('계정 재발급 필요 1명')&&res.includes('kim02')&&res.includes('사용자 관리'),'AT-BK-03 결과: 「계정 재발급 필요」 직원과 사용자 관리 이동 안내');
  chk(res.includes('백업에 없어 삭제한 계정 1명')&&res.includes('park05'),'결과: 백업 이후 등록한 계정 삭제 표시');
  chk((await row('사용자').locator('td').allTextContents()).join('|')==='사용자|5|5|4|일치','결과 표: 복원 전·백업·복원 후 행 수와 대조');
  chk(st.t.app_role_perm.find(x=>x.role_code==='SALES'&&x.group_code==='G-FIN').perm_level==='N'&&!st.t.app_user.some(u=>u.login_id==='park05')&&!st.auth.some(a=>a.id===newId),'DB(모의): 권한 값 복귀, 백업에 없는 계정 정리');
  chk(!!st.google.tab('DAILY','복원전_app_user')&&st.google.tab('DAILY','복원전_app_user').cells.some(r=>r.includes('park05')),'복원 직전 상태가 「복원전_」 탭에 보관됨');
  await p.click('#bkmBody button.btn-primary'); chk(!(await p.locator('#bkModal').evaluate(e=>e.classList.contains('open'))),'확인을 누르면 창 닫힘');
  chk((await txt(p,'#bkLog')).includes('복원')&&(await txt(p,'#bkLog')).includes('재발급 필요 1명'),'최근 기록에 복원 표시');

  // ── 4. 사용할 수 없는 백업·서버 거절 ──
  st.google.tab('WEEKLY','_백업정보').cells[1][1]='진행 중';
  await p.selectOption('#bkFile','weekly'); await p.click('#bkPrev'); await p.waitForSelector('#bkModal.open');
  chk((await txt(p,'#bkmBody')).includes('끝나지 않았습니다')&&await p.locator('#bkGo').count()===0,'끝나지 않은 백업: 사유 표시, 복원 실행 버튼 없음');
  await p.click('#bkmBody button'); 
  st.google.files.DAILY.shared=false; await p.click('#bkRun'); await p.waitForFunction(()=>document.getElementById('bkState').textContent.includes('실패'),null,{timeout:15000});
  chk((await txt(p,'#bkState')).includes('The caller does not have permission')&&(await txt(p,'#bkState')).includes('편집자')&&(await txt(p,'#bkState')).includes('마지막 성공'),'백업 실패: 구글이 반환한 사유·조치 안내·마지막 성공 일시 표시');
  st.google.files.DAILY.shared=true;
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):''));

  // ── 5. 화면 모양(PC): 같은 줄 입력칸의 아래 가장자리, 정의되지 않은 클래스 ──
  const shape=()=>p.evaluate(()=>{ const out={}; const b=id=>Math.round(document.getElementById(id).getBoundingClientRect().bottom);
    out.rowBottom=Math.abs(b('bkFile')-b('bkPrev'))<=1; out.overflow=document.documentElement.scrollWidth>window.innerWidth+1;
    const css=[...document.styleSheets].flatMap(s=>{ try{ return [...s.cssRules]; }catch(e){ return []; } }).map(r=>r.cssText).join(' ');
    out.undef=[...new Set([...document.querySelectorAll('#bkCard *, #bkModal *')].flatMap(e=>[...e.classList]))].filter(c=>!css.includes('.'+c));
    out.border=[...document.querySelectorAll('#bkCard select, #bkCard input')].every(e=>parseFloat(getComputedStyle(e).borderTopWidth)>=1); return out; });
  let sh=await shape(); chk(sh.rowBottom&&!sh.overflow&&sh.border,'AT-UI-01 PC: 같은 줄 입력칸·버튼 아래 가장자리 일치, 가로 스크롤 없음, 입력칸 테두리 있음');
  chk(sh.undef.filter(c=>c!=='bk-chk').length===0,'카드·창에서 쓰는 클래스가 모두 정의됨'+(sh.undef.length?' — '+sh.undef.join(','):''));
  await p.screenshot({path:'/tmp/bk_pc.png',fullPage:false,clip:await p.locator('#bkCard').boundingBox()});
  await t.close();

  // ── 6. 화면 모양(모바일 390px) ──
  st=newState(); t=await open('settings.html',S10,{sbState:st,wait:3000,viewport:{width:390,height:844}}); p=t.page;
  await p.click('#bkRun'); await p.waitForFunction(()=>document.getElementById('bkState').textContent.includes('정상'),null,{timeout:15000});
  sh=await shape(); chk(!sh.overflow&&sh.border,'AT-UI-01 모바일 390px: 가로 스크롤 없음');
  await p.locator('#bkCard').scrollIntoViewIfNeeded(); await p.locator('#bkCard').screenshot({path:'/tmp/bk_m.png'});
  await p.click('#bkPrev'); await p.waitForSelector('#bkModal.open'); await p.locator('#bkmBody .bk-chk').first().check(); await p.fill('#bkWord','복원');
  const mo=await p.evaluate(()=>{ const m=document.querySelector('#bkModal .modal'); return m.scrollWidth<=m.clientWidth+1&&document.documentElement.scrollWidth<=window.innerWidth+1; });
  chk(mo,'모바일: 복원 창 가로 넘침 없음'); await p.screenshot({path:'/tmp/bk_m_modal.png'});
  await t.close();

  // ── 7. 직원에게는 설정 화면이 열리지 않음(서버 기능도 거절 — backup_fn.mjs) ──
  st=newState(); t=await open('settings.html',S10,{sbState:st,who:'sales',noTok:true,wait:2500}); p=t.page;
  chk(/guide\.html/.test(p.url()),'직원: 설정 화면 대신 업무 안내로 이동'); await t.close();

  // ── 8. 대시보드 알림(관리자) ──
  const dash={}; const bell=async s=>{ const x=await open('index.html',dash,{sbState:s,cutover:true,wait:3500}); /* v4.4.0: 대시보드는 영업 자료를 DB 에서 읽는다(전환 확정 상태) */ await x.page.click('#btnNotif'); const v=await x.page.locator('#notifList').textContent(); const e=x.errs.slice(); await x.close(); return {v,e}; };
  st=newState(); let b=await bell(st); chk(b.v.includes('DB 백업 확인 필요')&&b.v.includes('한 번도 실행되지 않았습니다'),'대시보드: 백업 이력이 없으면 관리자 알림');
  const set=(s,k,v)=>{ s.t.app_setting.find(x=>x.setting_key===k).setting_value=v; };
  st=newState(); set(st,'backup_last_at',new Date(Date.now()-3600*1000).toISOString()); set(st,'backup_last_result',JSON.stringify({ok:true,at:new Date(Date.now()-3600*1000).toISOString()}));
  b=await bell(st); chk(!b.v.includes('DB 백업'),'대시보드: 1시간 전 백업 성공이면 알림 없음');
  st=newState(); set(st,'backup_last_at',new Date(Date.now()-47*3600*1000).toISOString()); b=await bell(st); chk(!b.v.includes('DB 백업'),'대시보드: 47시간 경과는 알림 없음');
  st=newState(); set(st,'backup_last_at',new Date(Date.now()-49*3600*1000).toISOString()); b=await bell(st); chk(b.v.includes('2일이 지났습니다'),'대시보드: 2일 이상 지나면 알림(설계서 §9.1)');
  st=newState(); set(st,'backup_last_at',new Date(Date.now()-30*3600*1000).toISOString()); set(st,'backup_last_result',JSON.stringify({ok:false,at:new Date(Date.now()-3600*1000).toISOString(),error:'구글 시트: 시험 사유'}));
  b=await bell(st); chk(b.v.includes('실패했습니다')&&b.v.includes('시험 사유'),'대시보드: 마지막 백업이 실패하면 사유와 함께 알림');
  chk(b.e.length===0,'대시보드 화면 오류 없음'+(b.e.length?' — '+b.e.join(' | '):''));
  console.log(fail?'SOME FAILED':'ALL OK'); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
