// tests/pw_auth_login.js — 자체 로그인 관문·비밀번호 변경·잠금·화면 관문 (Phase 1 설계서 §5·§8, AT-AU-02·03·04·07·08, AT-PM-02)
// 사용자가 조작하는 그대로(입력 → 버튼 → 결과 화면) 수행한다. Supabase 는 tests/_sb_mock.js 가 모의한다.
const {open}=require('./_pw_helpers'); const {UID}=require('./_sb_mock');
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const S1=[['S01_PIPELINE',[['pipeline_id']]]]; const sheets={};
const login=async(p,id,pw)=>{ await p.fill('#hfcId',id); await p.fill('#hfcPw',pw); await p.click('#hfcLoginBtn'); await p.waitForTimeout(900); };
const msg=p=>p.locator('#hfcMsg').textContent();
(async()=>{
  // 1. 로그인하지 않은 상태
  let t=await open('index.html',sheets,{who:null,noTok:true});
  chk(await t.page.locator('#hfcAuth #hfcId').count()===1,'로그인 전: 직원 ID·비밀번호 화면 표시');
  chk(t.sheetCalls.length===0,'로그인 전: 시트 요청 없음');
  chk(await t.page.evaluate(()=>getComputedStyle(document.querySelector('main')||document.body.children[0]).visibility)==='hidden','로그인 전: 화면 내용 가림');
  // 2. 틀린 비밀번호 → 횟수 안내 → 5회 차단
  await login(t.page,'hong01','wrongpass99'); chk((await msg(t.page)).includes('(1/5)'),'틀린 비밀번호: 횟수 안내 — '+await msg(t.page));
  for(let i=0;i<4;i++) await login(t.page,'hong01','wrongpass99');
  chk((await msg(t.page)).includes('5분간'),'5회 틀림: 5분 차단 안내');
  await login(t.page,'hong01','salespass2026'); chk((await msg(t.page)).includes('분 뒤'),'차단 중에는 맞는 비밀번호도 받지 않음');
  await t.close();
  // 3. 사용 중지 계정
  t=await open('guide.html',sheets,{who:null,noTok:true});
  await login(t.page,'lee03','offpass20261'); chk((await msg(t.page)).includes('사용이 중지된 계정'),'사용 중지 계정: 사유 안내');
  // 4. 관리자 로그인(업무 안내 = 시트 없는 화면) → 구글 로그인 없이 진입
  await login(t.page,'CEO01','adminpass2026');
  chk(await t.page.locator('#hfcAuth').count()===0,'관리자 로그인: 화면 열림(직원 ID 대소문자 무시)');
  chk((await t.page.locator('nav.side-nav .hfc-who').textContent())==='대표 (관리자)','메뉴 하단에 이름(역할) 표시');
  chk(await t.page.locator('nav.side-nav .side-nav-item').count()===18,'관리자: 전 메뉴 18개(사용자 관리·권한관리 포함)');
  chk(t.sheetCalls.length===0,'업무 안내: 시트 요청 없음(구글 로그인 불필요)');
  // 5. 잠금 → 비밀번호로 해제 → 같은 화면
  await t.page.click('nav.side-nav button:text-is("잠금")'); await t.page.waitForTimeout(300);
  chk((await t.page.locator('#hfcAuth h2').textContent()).includes('잠겼습니다'),'잠금: 잠금 화면 표시');
  chk(await t.page.inputValue('#hfcId')==='ceo01','잠금 화면: 직원 ID 자동 입력');
  chk(await t.page.evaluate(()=>sessionStorage.getItem('hfc_me'))===null,'잠금: 세션 정보 폐기');
  await t.page.fill('#hfcPw','adminpass2026'); await t.page.click('#hfcLoginBtn'); await t.page.waitForTimeout(900);
  chk(await t.page.locator('#hfcAuth').count()===0&&t.page.url().endsWith('guide.html#A'),'잠금 해제: 비밀번호만으로 이전 화면 복귀');
  // 6. 내 계정: 비밀번호 변경
  await t.page.click('nav.side-nav button:has-text("내 계정")'); await t.page.fill('#acOld','nope'); await t.page.fill('#acNew','newadminpw2027'); await t.page.fill('#acNew2','newadminpw2027'); await t.page.click('#acBtn'); await t.page.waitForTimeout(700);
  chk((await t.page.locator('#acMsg').textContent()).includes('현재 비밀번호가 맞지 않습니다'),'내 계정: 현재 비밀번호 불일치 안내');
  await t.page.fill('#acOld','adminpass2026'); await t.page.fill('#acNew','short1'); await t.page.fill('#acNew2','short1'); await t.page.click('#acBtn'); await t.page.waitForTimeout(400);
  chk((await t.page.locator('#acMsg').textContent()).includes('10자 이상'),'내 계정: 10자 미만 거절');
  await t.page.fill('#acNew','newadminpw2027'); await t.page.fill('#acNew2','newadminpw2027'); await t.page.click('#acBtn'); await t.page.waitForTimeout(900);
  chk(await t.page.locator('#navAcct').count()===0&&t.sbState.auth.find(a=>a.id===UID.admin).password==='newadminpw2027','내 계정: 비밀번호 변경 완료');
  chk(t.errs.length===0,'오류 없음 '+t.errs); await t.close();
  // 7. 최초 로그인(임시 비밀번호) → 새 비밀번호 설정
  t=await open('guide.html',sheets,{who:null,noTok:true});
  await login(t.page,'new04','TempPass2345');
  chk((await t.page.locator('#hfcAuth h2').textContent()).includes('새 비밀번호 설정'),'AT-AU-02 임시 비밀번호 로그인: 변경 화면 표시');
  const setpw=async(a,b)=>{ await t.page.fill('#hfcNew',a); await t.page.fill('#hfcNew2',b); await t.page.click('#hfcSetBtn'); await t.page.waitForTimeout(800); };
  await setpw('abcdefg12','abcdefg12'); chk((await msg(t.page)).includes('10자 이상'),'AT-AU-03 9자 비밀번호 거절');
  await setpw('abcdefghijk','abcdefghijk'); chk((await msg(t.page)).includes('영문과 숫자'),'AT-AU-03 숫자 없는 비밀번호 거절');
  await setpw('goodpass2027','goodpass2028'); chk((await msg(t.page)).includes('같지 않습니다'),'확인 입력 불일치 거절');
  await setpw('goodpass2027','goodpass2027');
  chk(await t.page.locator('#hfcAuth').count()===0,'새 비밀번호 설정 후 진입');
  chk(t.sbState.t.app_user.find(r=>r.login_id==='new04').must_change_pw===false,'변경 완료 처리(must_change_pw 해제)');
  chk(await t.page.locator('nav.side-nav .side-nav-item').count()===1&&(await t.page.locator('nav.side-nav .side-nav-item').textContent()).includes('업무 안내'),'직원: 메뉴는 업무 안내만');
  chk(t.errs.length===0,'오류 없음 '+t.errs); await t.close();
  // 8. 직원이 시트 화면 주소를 직접 입력 → 업무 안내로 이동 + 사유
  t=await open('cashflow.html',{},{who:'sales',noTok:true,wait:3000});
  chk(t.page.url().includes('guide.html'),'AT-PM-02 직원이 자금수지 주소 입력: 업무 안내로 이동');
  chk((await t.page.locator('#toast').textContent()).includes('이용 권한이 없는 화면'),'이동 사유 표시');
  chk(t.sheetCalls.length===0,'직원: 시트 요청 없음');
  await t.page.goto('http://localhost:'+t.port+'/users.html'); await t.page.waitForTimeout(1500);
  chk(t.page.url().includes('guide.html'),'직원이 사용자 관리 주소 입력: 업무 안내로 이동');
  await t.close();
  // 9. 관리자가 시트 화면을 열면 자체 로그인 뒤에 구글 연결 요청. v4.8.0: 자금 화면은 DB 를 이용하므로, 시트를 쓰는 화면(옛 인력 프로필)으로 확인한다
  t=await open('profile.html',{},{who:null,noTok:true});
  await login(t.page,'ceo01','adminpass2026');
  chk((await t.page.locator('#hfcAuth h2').textContent()).includes('시트 연결'),'AT-AU-08 관리자·시트 화면: 구글 연결 단계 표시');
  chk(t.sheetCalls.length===0,'구글 연결 전: 시트 요청 없음');
  await t.close();
  // 10. 구글 연결까지 된 관리자(기존 시험과 같은 조건): 시트 화면 정상 조회
  t=await open('profile.html',{S07_PROFILE:[['profile_id']],S16_PROFILE_ITEM:[['item_id']],S10_SETTINGS:[['setting_key','setting_value','category']]},{});
  chk(await t.page.locator('#hfcAuth').count()===0&&t.sheetCalls.length>0,'구글 연결 후: 시트 조회');
  await t.close();
  // 10-2. v4.8.0: 자금 화면은 구글 연결 없이 열린다(자체 로그인만)
  t=await open('fixed.html',{S06_FIXED_COST:[['fixed_id']],S10_SETTINGS:[['setting_key','setting_value','category']]},{noTok:true});
  chk(await t.page.locator('#hfcAuth').count()===0&&t.sheetCalls.length===0&&t.errs.length===0,'v4.8.0 자금 화면(고정비): 구글 연결 없이 열림, 구글 시트 요청 0건');
  await t.close();
  // 11. 다른 탭·기기에서 중지된 계정: 저장된 정보로 열려도 재확인 후 로그인 화면
  { const {newState}=require('./_sb_mock'); const st=newState(); const t2=await open('guide.html',{},{who:'sales',noTok:true,sbState:st,wait:1500});
    st.t.app_user.find(r=>r.login_id==='hong01').is_active=false;
    await t2.page.reload(); await t2.page.waitForTimeout(1500);
    chk(await t2.page.locator('#hfcAuth #hfcId').count()===1&&(await msg(t2.page)).includes('사용이 중지된 계정'),'AT-AU-04 중지된 직원: 다음 화면 이동 시 로그인 화면과 사유');
    await t2.close(); }
  // 12. 자동 잠금: 9분 경고, 10분 잠금 (시계 이동)
  t=await open('guide.html',{},{who:'admin',noTok:true,today:'2026-12-28T09:00:00+09:00'});
  await t.page.clock.install({time:new Date('2026-12-28T09:00:00+09:00')}).catch(()=>{});
  await t.page.reload(); await t.page.waitForTimeout(300);
  await t.page.clock.runFor(9*60*1000+10000);
  chk(await t.page.locator('#hfcWarn').count()===1,'AT-AU-07 잠금 1분 전 경고 표시');
  await t.page.clock.runFor(60*1000);
  chk(await t.page.locator('#hfcAuth h2').count()===1&&(await t.page.locator('#hfcAuth h2').textContent()).includes('잠겼습니다'),'AT-AU-07 10분 무입력: 자동 잠금');
  await t.close();
  console.log(fail?'SOME FAILED':'ALL OK'); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
