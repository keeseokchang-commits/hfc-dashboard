// tests/pw_phase5.js — Phase 5 접속 검사와 화면 확인(설계서 phase5-google-login-removal-design v0.1 §7, AT-P5-04 · 05 · 07 · 08).
// 관리자 · 영업 · 인사 · 경영지원 계정으로 전 화면을 열어 구글 도메인으로 나가는 요청이 한 건도 없는지 본다. 자료는 자금 조작 시험의 공용 자료(tests/_fin_flow_fixture.js)다.
const path=require('path'), fs=require('fs'); const E=require('./_hr_env'); const {fixture}=require('./_fin_flow_fixture.js');
const ROOT=path.join(__dirname,'..');
let pass=0, fail=0; const chk=(c,m,x)=>{ console.log((c?'ok   ':'FAIL ')+m+(c||x===undefined?'':' — '+String(x).slice(0,500))); c?pass++:fail++; };
(async()=>{
  const env=E.make({mode:'db'}); const sh=fixture(env); env.sheets=sh;
  { const S10=sh.S10_SETTINGS, h=S10[0], calc={}; S10.slice(1).forEach(r=>{ if(['mm_round_digit','mm_mode','cut_unit','cut_mode'].includes(r[h.indexOf('setting_key')])&&String(r[h.indexOf('setting_value')]??'')!=='') calc[r[h.indexOf('setting_key')]]=r[h.indexOf('setting_value')]; });
    env.SBM.cutoverFromSheets(env.sb,sh,calc); env.SBM.hrCutoverFromSheets(env.sb,sh); env.SBM.finCutoverFromSheets(env.sb,sh); }
  const T=env.sb.t; const mg=T.app_user.find(u=>u.login_id==='lee03'); mg.is_active=true; mg.must_change_pw=false; env.sb.auth.find(x=>x.email==='lee03@hfc.internal').banned=false;   // 경영지원 계정
  env.SBM.UID.mgmt=mg.user_id;
  chk(T.app_screen.every(s=>s.data_source==='db')&&!T.app_screen.some(s=>['stf_intake','profile'].includes(s.screen_code)),'시험 환경: 화면 등록이 db/013 적용 뒤의 상태(자료 위치 sheet 0개, 삭제한 화면 2개 없음)',T.app_screen.filter(s=>s.data_source!=='db').map(s=>s.screen_code).join(','));

  const htmls=fs.readdirSync(ROOT).filter(f=>f.endsWith('.html')).sort();
  chk(htmls.length===21,'화면 21개(이력서 등록 · 옛 인력 프로필 삭제)',htmls.length);
  const args={'request-detail.html':'?id=REQ-2026-001','candidate-detail.html':'?id=PSN-0001','candidate-add.html':'?line=LN-0001'};
  // AT-P5-04 전 화면 × 역할 4개: 구글 요청 0건, 스크립트 오류 0건, 로그인 화면이 다시 뜨지 않음
  for(const who of ['admin','sales','hr','mgmt']){
    const before=env.googleCalls.length; const bad=[]; let moved=0;
    for(const f of htmls){
      const pg=await E.open(env,f+(args[f]||''),{who,wait:f==='index.html'||f==='cashflow.html'?2600:1500});
      const auth=await pg.page.locator('#hfcAuth').count(); const here=pg.page.url().split('/').pop().split(/[?#]/)[0];
      if(pg.errs.length) bad.push(f+': '+pg.errs.join(' / '));
      if(auth) bad.push(f+': 로그인 화면 표시');
      if(here!==f) moved++;
      if(who==='admin'&&here!==f) bad.push(f+': 관리자가 '+here+' 로 이동');
      await pg.close(); }
    chk(bad.length===0,'AT-P5-04 '+who+': 전 화면 '+htmls.length+'개 — 스크립트 오류 · 로그인 재요청 없음'+(who==='admin'?'':'(권한 없는 화면 '+moved+'개는 이용할 수 있는 화면으로 이동)'),bad.join(' | '));
    chk(env.googleCalls.length===before,'AT-P5-04 '+who+': 구글 도메인 요청 0건',env.googleCalls.slice(before,before+3).join(' | ')); }

  // AT-P5-05 설정 화면(관리자): 이전 카드 없음, 보관용 구글 시트 링크, 데이터 점검 동작
  let pg=await E.open(env,'settings.html',{wait:2500});
  { const txt=await pg.page.locator('main').textContent();
    chk((await pg.page.locator('#mgCard,#hmCard,#fmCard').count())===0&&!/데이터 이전|전환 확정|전환 해제/.test(txt),'AT-P5-05 설정: 이전 카드 3개가 없음');
    const a=pg.page.locator('#sheetsLink'); chk(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[^/]+\/edit$/.test(await a.getAttribute('href'))&&txt.includes('보관용 구글 시트')&&!txt.includes('연결된 Google Sheets'),'AT-P5-05 설정: 「보관용 구글 시트」 링크',await a.getAttribute('href'));
    chk(['등급별 단가 세트','코드 관리','데이터 점검','알림 파라미터','보안','마감 기준','DB 백업·복원','시스템 정보'].every(t=>txt.includes(t)),'설정: 남은 카드 8개 표시');
    await pg.page.click('#integBtn'); await pg.page.waitForFunction(()=>{ const b=document.getElementById('integBox'); return b&&/table|읽지 못|오류|실패/.test(b.innerHTML); },{timeout:60000}).catch(()=>{});
    const it=await pg.page.locator('#integBox').textContent();
    chk((await pg.page.locator('#integBox table').count())>0&&!/읽지 못했|undefined/.test(it)&&pg.errs.length===0,'AT-P5-05 설정: 데이터 점검이 구글 연결 없이 끝까지 실행',it.slice(0,200)+pg.errs.join(' / ')); }
  await pg.close();
  // 설정 화면 모양: PC · 휴대폰 폭에서 가로 넘침 없음, 쓰는 클래스가 모두 정의됨
  for(const vp of [{width:1300,height:900},{width:390,height:800}]){
    pg=await E.open(env,'settings.html',{viewport:vp,wait:2500});
    const r=await pg.page.evaluate(()=>{ const defs=new Set(); [...document.styleSheets].forEach(ss=>{ let rules=[]; try{ rules=[...ss.cssRules]; }catch(e){} const walk=rs=>rs.forEach(x=>{ if(x.cssRules) walk([...x.cssRules]); if(x.selectorText) (x.selectorText.match(/\.[A-Za-z_][\w-]*/g)||[]).forEach(c=>defs.add(c.slice(1))); }); walk(rules); });
      const used=new Set(); document.querySelectorAll('main [class]').forEach(e=>e.classList.forEach(c=>used.add(c)));
      return {over:document.documentElement.scrollWidth-document.documentElement.clientWidth,undef:[...used].filter(c=>!defs.has(c))}; });
    chk(r.over<=0,'설정('+vp.width+'px): 가로 넘침 없음',r.over);
    chk(r.undef.filter(c=>!['on','done','warn','next','wait','l','hfc-who'].includes(c)).length===0,'설정('+vp.width+'px): 쓰는 클래스가 모두 정의됨(상태 표시용 · 스크립트 연결용 이름 제외)',r.undef.join(','));
    await pg.close(); }

  // AT-P5-07 대시보드: 이력서 알림이 없다 / 후보자 관리: 「이력서 등록」 탭이 없다
  pg=await E.open(env,'index.html',{wait:3000});
  chk((await pg.page.locator('#resumeAlert').count())===0&&!(await pg.page.locator('main').textContent()).includes('이력서 처리')&&pg.errs.length===0,'AT-P5-07 대시보드: 이력서 알림 없음, 화면 오류 없음',pg.errs.join(' / '));
  chk((await pg.page.locator('#mainContent .error-box').count())===0&&(await pg.page.locator('#closeStatus').count())===1,'대시보드: 본문과 마감 현황이 표시됨');
  await pg.close();
  pg=await E.open(env,'candidate.html');
  chk((await pg.page.locator('#tabs [data-tab="intake"]').count())===0&&(await pg.page.locator('#tabs .hr-chip').count())===2,'AT-P5-07 후보자 관리: 탭 2개(후보 목록 · 철수·재확인 일정)');
  await pg.close();
  pg=await E.open(env,'guide.html');
  { const t=await pg.page.locator('main').textContent();
    chk((await pg.page.locator('.gd-item').count())===42&&!/intake\.html|profile\.html/.test(await pg.page.content())&&!/이력서 가져오기|인력 프로필·PDF|데이터 이전 연습/.test(t),'AT-P5-07 업무 안내: 42개 항목, 삭제한 화면 · 이전 카드 항목 없음'); }
  await pg.close();

  // AT-P5-08 삭제한 화면의 주소: 파일이 없다(404)
  for(const f of ['profile.html','intake.html','js/migrate.js','js/cmn-drive.js']){
    pg=await E.open(env,'guide.html',{wait:300}); const st=await pg.page.evaluate(async u=>(await fetch(u)).status,'http://localhost:'+pg.port+'/'+f); await pg.close();
    chk(st===404,'AT-P5-08 삭제한 파일 '+f+' 은 없다(404)',st); }
  // 전환 전 상태(자금 전환 값이 db 가 아님)에서는 구글로 넘기지 않고 사유를 알린다
  { const env2=E.make({mode:'db'}); const p2=await E.open(env2,'settings.html',{wait:2500});
    const t=await p2.page.locator('body').textContent();
    chk(env2.googleCalls.length===0&&(await p2.page.locator('#hfcAuth').count())===0&&/전환이 확정되지 않았습니다/.test(t),'전환 전 상태의 설정 화면: 구글 요청 없이 사유 표시',t.replace(/\s+/g,' ').slice(0,160)+env2.googleCalls.join(' '));
    await p2.close(); }
  chk(env.googleCalls.length===0,'전체: 구글 도메인 요청 0건',env.googleCalls.slice(0,3).join(' | '));
  console.log(fail?`\n${fail} FAILED (${pass} ok)`:`\nALL OK (${pass})`); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
