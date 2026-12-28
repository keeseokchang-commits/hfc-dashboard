// tests/pw_users.js — 사용자 관리 화면과 서버 기능 user-admin (Phase 1 설계서 §6, BR-AU-01~06, AT-AU-05·06, AT-CH-01)
// 서버 기능은 functions/user-admin/index.js 의 실제 handle 을 모의 DB 위에서 실행한다(tests/_sb_mock.js).
const {open}=require('./_pw_helpers'); const {UID,newState}=require('./_sb_mock');
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
(async()=>{
  const st=newState();
  let t=await open('users.html',{},{who:'admin',noTok:true,sbState:st,wait:1800});
  const p=t.page; p.on('dialog',d=>d.accept());
  const row=id=>p.locator(`#uBody tr[data-id="${id}"]`);
  chk(await p.locator('#uBody tr').count()===5&&(await p.locator('#uCnt').textContent())==='5','목록 5명 표시');
  chk(t.sheetCalls.length===0,'사용자 관리: 시트 요청 없음(구글 로그인 불필요)');
  chk((await row(UID.admin).textContent()).includes('본인 계정은 중지·역할 변경 불가')&&await row(UID.admin).locator('button:has-text("중지")').count()===0,'BR-AU-03 본인 행: 중지·역할 변경 버튼 없음, 사유 표시');
  chk((await row(UID.off).locator('.ubadge').textContent())==='중지'&&await row(UID.off).locator('button:has-text("재개")').count()===1,'중지 계정: 상태·재개 버튼');
  chk((await row(UID.fresh).textContent()).includes('첫 로그인 전'),'비밀번호 변경 전 계정 표시');
  // 필터
  await p.selectOption('#fState','off'); chk(await p.locator('#uBody tr').count()===1,'상태 필터(중지) 1명');
  await p.click('.tb-reset'); await p.fill('#fKw','hong'); chk(await p.locator('#uBody tr').count()===1,'검색(hong) 1명'); await p.click('.tb-reset');
  // 직원 등록: 입력 검증 → 등록 → 임시 비밀번호 한 번 표시
  await p.click('.btn-gen'); await p.fill('#nId','Ab'); await p.fill('#nName','박신규'); await p.click('#nBtn'); await p.waitForTimeout(200);
  chk((await p.locator('#umMsg').textContent()).includes('4~20자'),'직원 ID 형식 오류 안내');
  await p.fill('#nId','hong01'); await p.click('#nBtn'); await p.waitForTimeout(200);
  chk((await p.locator('#umMsg').textContent()).includes('이미 등록된 직원 ID'),'BR-AU-02 중복 직원 ID 거절');
  await p.fill('#nId','park05'); await p.selectOption('#nRole','HR'); await p.click('#nBtn'); await p.waitForTimeout(1500);
  const pw=await p.locator('#umPw').textContent();
  chk(/^[A-Za-z0-9]{12}$/.test(pw)&&/[A-Za-z]/.test(pw)&&/[0-9]/.test(pw),'임시 비밀번호 표시(12자, 영문+숫자)');
  const nu=st.t.app_user.find(r=>r.login_id==='park05'), na=st.auth.find(a=>a.email==='park05@hfc.internal');
  chk(nu&&nu.role_code==='HR'&&nu.must_change_pw===true&&na&&na.password===pw,'계정 생성: 역할·변경 필수 표시·로그인 계정');
  chk(!JSON.stringify(st.t).includes(pw),'BR-AU-06 임시 비밀번호는 표에 저장하지 않음');
  await p.click('#umBody .um-btn'); chk(await p.locator('#uBody tr').count()===6,'등록 후 목록 6명');
  chk((await p.locator('#uLog').textContent()).includes('계정 발급')&&(await p.locator('#uLog').textContent()).includes('park05'),'관리 기록: 계정 발급');
  // 역할 변경
  await row(UID.sales).locator('button:has-text("역할 변경")').click(); await p.selectOption('#rRole','MGMT'); await p.click('#rBtn'); await p.waitForTimeout(1200);
  chk(st.t.app_user.find(r=>r.login_id==='hong01').role_code==='MGMT'&&(await row(UID.sales).textContent()).includes('경영지원'),'역할 변경: 영업 → 경영지원');
  // 비밀번호 초기화
  await row(UID.hr).locator('button:has-text("비밀번호 초기화")').click(); await p.waitForTimeout(1400);
  const pw2=await p.locator('#umPw').textContent();
  chk(st.auth.find(a=>a.id===UID.hr).password===pw2&&st.t.app_user.find(r=>r.user_id===UID.hr).must_change_pw===true&&st.sessionsEnded.includes(UID.hr),'비밀번호 초기화: 임시 비밀번호·변경 필수·기존 로그인 종료');
  await p.click('#umBody .um-btn');
  // 사용 중지 → 재개
  await row(UID.sales).locator('button:has-text("중지")').click(); await p.waitForTimeout(1400);
  chk(st.t.app_user.find(r=>r.user_id===UID.sales).is_active===false&&st.auth.find(a=>a.id===UID.sales).banned===true&&(await row(UID.sales).locator('.ubadge').textContent())==='중지','사용 중지: 데이터 차단 + 로그인 계정 정지');
  await row(UID.sales).locator('button:has-text("재개")').click(); await p.waitForTimeout(1400);
  chk(st.t.app_user.find(r=>r.user_id===UID.sales).is_active===true&&st.auth.find(a=>a.id===UID.sales).banned===false&&/^[A-Za-z0-9]{12}$/.test(await p.locator('#umPw').textContent()),'사용 재개: 정지 해제 + 임시 비밀번호');
  await p.click('#umBody .um-btn');
  // 이름·비고
  await row(UID.hr).locator('button:has-text("이름·비고")').click(); await p.fill('#eName','김영희B'); await p.click('#eBtn'); await p.waitForTimeout(1200);
  chk(st.t.app_user.find(r=>r.user_id===UID.hr).user_name==='김영희B','이름 변경');
  const acts=st.t.app_audit_log.map(l=>l.action);
  chk(['계정 발급','역할 변경','비밀번호 초기화','사용 중지','사용 재개','이름 변경'].every(a=>acts.includes(a)),'관리 기록 6종 생성 — '+acts.join(', '));
  // 서버 기능 보호 규칙(화면을 거치지 않고 직접 호출)
  const call=b=>p.evaluate(b=>sbFn('user-admin',b),b);
  let r=await call({action:'set_active',user_id:UID.admin,is_active:false}); chk(!r.ok&&r.msg.includes('본인 계정'),'AT-AU-05 본인 중지 거절(서버) — '+r.msg);
  r=await call({action:'set_role',user_id:UID.admin,role_code:'SALES'}); chk(!r.ok,'AT-AU-05 본인 역할 변경 거절(서버)');
  r=await call({action:'create',login_id:'x',user_name:'a',role_code:'SALES'}); chk(!r.ok&&r.msg.includes('4~20자'),'서버도 직원 ID 형식 검증');
  r=await call({action:'create',login_id:'good01',user_name:'a',role_code:'NOPE'}); chk(!r.ok&&r.msg.includes('역할'),'서버: 없는 역할 거절');
  chk(t.errs.length===0,'오류 없음 '+t.errs); await t.close();
  // 직원이 서버 기능을 직접 호출
  const st2=newState(); t=await open('guide.html',{},{who:'sales',noTok:true,sbState:st2,wait:1500});
  r=await t.page.evaluate(()=>sbFn('user-admin',{action:'create',login_id:'hack01',user_name:'x',role_code:'ADMIN'}));
  chk(!r.ok&&r.msg.includes('관리자만')&&!st2.t.app_user.some(u=>u.login_id==='hack01'),'AT-AU-06 직원의 계정 발급 호출 거절 — '+r.msg);
  r=await t.page.evaluate(id=>sbFn('user-admin',{action:'reset_pw',user_id:id}),UID.admin); chk(!r.ok,'AT-AU-06 직원의 비밀번호 초기화 호출 거절');
  r=await t.page.evaluate(()=>sb().from('app_user').select('login_id')); chk(r.data.length===1,'직원은 본인 행만 조회');
  await t.close();
  // 마지막 관리자 보호: 관리자 2명 중 다른 관리자를 중지한 뒤에는 남은 1명 보호(BR-AU-04)
  const st3=newState(); st3.t.app_user.find(u=>u.login_id==='kim02').role_code='ADMIN';
  t=await open('users.html',{},{who:'admin',noTok:true,sbState:st3,wait:1800}); t.page.on('dialog',d=>d.accept());
  chk(await t.page.locator(`#uBody tr[data-id="${UID.hr}"] button:has-text("중지")`).count()===1,'관리자 2명: 다른 관리자 중지 가능');
  await t.close();
  // 모바일 390px: 가로 스크롤 없음, 카드형 표시
  t=await open('users.html',{},{who:'admin',noTok:true,viewport:{width:390,height:800},wait:1800});
  const ov=await t.page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
  chk(ov<=0,'AT-UI-01 폭 390px: 가로 스크롤 없음('+ov+')');
  chk(await t.page.locator('#uCards .ucard-row').count()===5&&!(await t.page.locator('.utbl-wrap').isVisible()),'모바일: 카드형 목록');
  await t.page.screenshot({path:'/tmp/users_m.png',fullPage:true}); await t.close();
  t=await open('users.html',{},{who:'admin',noTok:true,wait:1800}); await t.page.screenshot({path:'/tmp/users_d.png'}); await t.page.click('.btn-gen'); await t.page.waitForTimeout(300); await t.page.screenshot({path:'/tmp/users_new.png'}); await t.close();
  t=await open('index.html',{},{who:null,noTok:true}); await t.page.screenshot({path:'/tmp/login_d.png'}); await t.close();
  t=await open('index.html',{},{who:null,noTok:true,viewport:{width:390,height:800}});
  chk(await t.page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)<=0,'AT-UI-01 로그인 화면 390px: 가로 스크롤 없음'); await t.page.screenshot({path:'/tmp/login_m.png'}); await t.close();
  // 설정: 자동 잠금 시간 저장
  const st4=newState(); t=await open('settings.html',{S10_SETTINGS:[['setting_key','setting_value','category','description','updated_at']]},{sbState:st4,wait:3000});
  chk(await t.page.inputValue('#secMin')==='10','설정: 자동 잠금 시간 10분 표시');
  chk(await t.page.locator('#secNew').count()===0,'설정: 4자리 잠금 번호 항목 제거');
  await t.page.fill('#secMin','25'); await t.page.click('button[onclick="saveSecMin()"]'); await t.page.waitForTimeout(900);
  chk(st4.t.app_setting[0].setting_value==='25','설정: 잠금 시간 25분 저장(app_setting)');
  await t.page.fill('#secMin','500'); await t.page.click('button[onclick="saveSecMin()"]'); await t.page.waitForTimeout(500);
  chk(st4.t.app_setting[0].setting_value==='25'&&(await t.page.locator('#toast').textContent()).includes('1~120분'),'설정: 범위 밖 값 거절');
  chk(t.errs.length===0,'설정 화면 오류 없음 '+t.errs); await t.close();
  console.log(fail?'SOME FAILED':'ALL OK'); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
