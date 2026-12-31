// tests/pw_perms.js — 권한관리 화면과 권한표 기준 메뉴·화면 관문 (Phase 1 설계서 §7·§8, BR-PM-01~05, AT-PM-01·02·03, AT-CH-01 일부, AT-UI-01)
// 사용자가 조작하는 순서(선택 → 저장 → 확인 창 → 결과)를 그대로 따라간다. DB 접근 규칙 자체는 tests/db_rules.mjs(PostgreSQL 엔진)가 확인한다.
const {open}=require('./_pw_helpers'); const {UID,newState}=require('./_sb_mock');
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const allDb=st=>{ st.t.app_screen.forEach(x=>{ x.data_source='db'; }); return st; };   // 데이터 이전이 모두 끝난 상태를 가정
const menu=p=>p.evaluate(()=>[...document.querySelectorAll('nav.side-nav .side-nav-item')].map(b=>[...b.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim()));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
(async()=>{
  // ── 1. 권한관리 화면 ─────────────────────────────────────────
  const st=newState();
  let t=await open('perms.html',{},{who:'admin',noTok:true,sbState:st,wait:1800}); let p=t.page;
  chk(t.sheetCalls.length===0,'권한관리: 시트 요청 없음(구글 로그인 불필요)');
  chk(await p.locator('#pBody tr').count()===6&&same(await p.locator('#pHead th').allTextContents(),['화면 묶음','관리자','영업','인사','경영지원']),'표: 화면 묶음 6행 × 역할 4열');
  chk(await p.locator('#pBody select.psel').count()===12,'선택 칸 12개(역할 3 × 변경 가능한 묶음 4)');
  const rowTxt=g=>p.locator(`#pBody tr[data-g="${g}"]`).textContent();
  chk(await p.locator('#pBody tr[data-g="G-COMMON"] select').count()===0&&(await rowTxt('G-COMMON')).includes('고정 묶음'),'BR-PM-03 「공통」 묶음: 선택 불가, 고정 사유 표시');
  chk(await p.locator('#pBody tr[data-g="G-ADMIN"] select').count()===0&&(await rowTxt('G-ADMIN')).includes('비표시'),'BR-PM-03 「관리」 묶음: 관리자 외 비표시 고정');
  chk((await p.locator('#pBody tr[data-g="G-FIN"] td').nth(1).textContent()).includes('보기·수정관리자 고정'),'BR-PM-02 관리자 열: 보기·수정 고정');
  chk((await rowTxt('G-FIN')).includes('세금계산서')&&(await rowTxt('G-FIN')).includes('프로젝트 변경')&&(await rowTxt('G-ADMIN')).includes('권한관리'),'묶음 아래 소속 화면 표시(D1 세금계산서·프로젝트 변경 = 자금, 권한관리 = 관리)');
  chk((await rowTxt('G-SALES')).includes('데이터 이전 전')&&!(await rowTxt('G-COMMON')).includes('데이터 이전 전'),'BR-PM-05 시트 화면 묶음: 「데이터 이전 전」 안내');
  const val=(r,g)=>p.locator(`#pBody select[data-r="${r}"][data-g="${g}"]`).inputValue();
  chk(await val('SALES','G-SALES')==='E'&&await val('HR','G-SALES')==='N'&&await val('MGMT','G-SALES')==='V'&&await val('SALES','G-HR')==='V'&&await val('HR','G-HR')==='E'&&await val('MGMT','G-FIN')==='E'&&await val('SALES','G-DASH')==='N'&&await val('MGMT','G-DASH')==='V','초기 값: 권한 설계서 §5.2 와 일치');
  chk(await p.locator('#pSave').isDisabled()&&(await p.locator('#pWhy').textContent()).includes('변경한 칸이 없어'),'변경 전: 「저장」 꺼짐, 사유를 버튼 옆에 표시');
  // 선택 → 색 표시 → 변경 취소
  await p.selectOption('#pBody select[data-r="SALES"][data-g="G-HR"]','N');
  chk(await p.locator('#pBody select[data-r="SALES"][data-g="G-HR"]').evaluate(e=>e.classList.contains('chg'))&&(await p.locator('#pBody tr[data-g="G-HR"] .pchg').textContent())==='보기 → 비표시','변경한 칸: 색 표시와 변경 전후 표시');
  chk(!(await p.locator('#pSave').isDisabled())&&(await p.locator('#pWhy').textContent()).includes('변경한 칸 1개'),'변경 후: 「저장」 켜짐');
  await p.click('#pUndo'); chk(await val('SALES','G-HR')==='V'&&await p.locator('#pSave').isDisabled(),'「변경 취소」: 원래 값으로');
  // 선택 2건 → 저장 → 확인 창 요약 → 저장
  await p.selectOption('#pBody select[data-r="SALES"][data-g="G-HR"]','N'); await p.selectOption('#pBody select[data-r="MGMT"][data-g="G-DASH"]','E');
  await p.click('#pSave'); await p.waitForTimeout(200);
  const sum=await p.locator('#pSum').textContent();
  chk(sum.includes('「영업 · 인력 묶음: 보기 → 비표시」')&&sum.includes('「경영지원 · 대시보드 묶음: 보기 → 보기·수정」'),'확인 창: 변경 전후 요약 — '+sum);
  chk(st.t.app_role_perm.find(x=>x.role_code==='SALES'&&x.group_code==='G-HR').perm_level==='V','확인 창에서 저장하기 전에는 DB 변경 없음');
  await p.click('#pDo'); await p.waitForTimeout(1500);
  const pv=(r,g)=>st.t.app_role_perm.find(x=>x.role_code===r&&x.group_code===g).perm_level;
  chk(pv('SALES','G-HR')==='N'&&pv('MGMT','G-DASH')==='E','저장: DB 반영(영업·인력 N, 경영지원·대시보드 E)');
  const logs=st.t.app_audit_log.filter(l=>l.action==='권한 변경');
  chk(logs.length===2&&logs.some(l=>l.target==='SALES · G-HR'&&l.before_value==='V'&&l.after_value==='N'&&l.actor_name==='대표'),'BR-PM-04 관리 기록: 변경 전후 값과 변경자');
  chk((await p.locator('#pLog').textContent()).includes('영업 · 인력 묶음 (보기 → 비표시)')&&(await p.locator('#toast').textContent()).includes('2건'),'화면: 최근 권한 변경 기록 표시, 저장 건수 안내');
  chk(await val('SALES','G-HR')==='N'&&await p.locator('#pSave').isDisabled()&&await p.locator('#pBody .pchg').count()===0,'저장 후: 새 값이 기준, 색 표시 해제');
  // 고정 칸을 억지로 바꿔 저장하면 거절 사유를 보여 준다(화면은 실패를 덮지 않는다)
  await p.evaluate(()=>{ CUR['SALES|G-ADMIN']='E'; pRender(); }); await p.click('#pSave'); await p.waitForTimeout(200); await p.click('#pDo'); await p.waitForTimeout(1500);
  chk((await p.locator('#umBody').textContent()).includes('0건 저장, 1건은 저장하지 못했습니다')&&pv('SALES','G-ADMIN')==='N','고정 칸 변경 시도: 거절, 사유 표시');
  await p.click('#umBody .um-btn');
  // 역할 이름 변경
  await p.locator('#pRoles .prole[data-r="SALES"] button').click(); await p.fill('#rnName','인사'); await p.click('#rnBtn'); await p.waitForTimeout(200);
  chk((await p.locator('#umMsg').textContent()).includes('이미 쓰는 이름'),'역할 이름: 다른 역할과 같은 이름 거절');
  await p.fill('#rnName','영업팀'); await p.click('#rnBtn'); await p.waitForTimeout(1500);
  chk(st.t.app_role.find(r=>r.role_code==='SALES').role_name==='영업팀'&&(await p.locator('#pHead').textContent()).includes('영업팀')&&st.t.app_audit_log.some(l=>l.action==='역할 이름 변경'&&l.before_value==='영업'&&l.after_value==='영업팀'),'역할 이름 변경: 표 제목 반영, 관리 기록');
  chk(await p.locator('#pRoles .prole').count()===4&&await p.locator('#pRoles button:has-text("삭제")').count()===0,'역할 추가·삭제 기능 없음(이름 변경만)');
  chk(t.errs.length===0,'권한관리 화면 오류 없음 '+t.errs);
  await p.screenshot({path:'/tmp/perms_d.png',fullPage:true});
  await p.selectOption('#pBody select[data-r="HR"][data-g="G-SALES"]','V'); await p.click('#pSave'); await p.waitForTimeout(300); await p.screenshot({path:'/tmp/perms_confirm.png'});
  await t.close();
  // 모바일 390px
  t=await open('perms.html',{},{who:'admin',noTok:true,viewport:{width:390,height:800},wait:1800}); p=t.page;
  const ov=await p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
  chk(ov<=0,'AT-UI-01 폭 390px: 가로 스크롤 없음('+ov+')');
  chk(await p.locator('#pCards .pcard').count()===6&&!(await p.locator('.ptbl-wrap').isVisible())&&await p.locator('#pCards select.psel').count()===12,'모바일: 묶음별 카드, 선택 칸 12개');
  await p.selectOption('#pCards select[data-r="HR"][data-g="G-FIN"]','V');
  chk((await p.locator('#pWhy').textContent()).includes('변경한 칸 1개'),'모바일 카드에서 선택해도 변경으로 집계');
  await p.screenshot({path:'/tmp/perms_m.png',fullPage:true}); await t.close();

  // ── 2. 역할별 메뉴(AT-PM-01) ─────────────────────────────────
  // 현재(업무 데이터가 시트에 있음): 관리자 외에는 업무 안내만
  for(const who of ['sales','hr']){
    t=await open('guide.html',{},{who,noTok:true,wait:1500});
    chk(same(await menu(t.page),['업무 안내']),`현재 상태(${who}): 메뉴는 업무 안내만 — BR-PM-05`); await t.close();
  }
  t=await open('guide.html',{},{who:'admin',noTok:true,wait:1500});
  const adminMenu=await menu(t.page);
  chk(adminMenu.length===18&&adminMenu.includes('권한관리')&&adminMenu.includes('사용자 관리'),'관리자: 전 메뉴 18개(권한관리 포함)'); await t.close();
  // 데이터 이전이 끝난 상태: 역할 3개 × 묶음 6개가 설계서 §4.4 와 일치
  const G={SALES:['사업기회','견적','프로젝트'],HR:['인력 의뢰','후보자 관리','거래처 관리'],FIN:['세금계산서','고정비','자금수지','부가세','지급 스케줄','프로젝트 변경','월마감 리포트'],DASH:['대시보드'],COMMON:['업무 안내'],ADMIN:['사용자 관리','권한관리','설정']};
  const order=adminMenu;   // 메뉴 순서는 관리자 메뉴 순서와 같다
  const expect={sales:[...G.SALES,...G.HR,...G.COMMON],hr:[...G.HR,...G.COMMON],off:[...G.DASH,...G.SALES,...G.FIN,...G.HR,...G.COMMON]};
  for(const [who,want] of [['sales',expect.sales],['hr',expect.hr]]){
    const s2=allDb(newState()); t=await open('guide.html',{},{who,noTok:true,sbState:s2,wait:1500});
    const got=await menu(t.page); const w=order.filter(x=>want.includes(x));
    chk(same(got,w),`AT-PM-01 ${who}: ${got.join(', ')}`); await t.close();
  }
  { const s2=allDb(newState()); const u=s2.t.app_user.find(x=>x.user_id===UID.hr); u.role_code='MGMT';   // 경영지원 역할 직원
    t=await open('guide.html',{},{who:'hr',noTok:true,sbState:s2,wait:1500});
    const got=await menu(t.page); const w=order.filter(x=>expect.off.includes(x));
    chk(same(got,w)&&!got.includes('설정')&&!got.includes('사용자 관리')&&!got.includes('권한관리'),`AT-PM-01 경영지원: ${got.join(', ')}`);
    chk((await t.page.locator('.hfc-who').first().textContent()).includes('경영지원'),'메뉴 하단: 이름 (역할)');
    // 보기 전용 공통 함수: 경영지원은 영업 묶음 「보기」, 자금 묶음 「보기·수정」
    const ro=await t.page.evaluate(()=>{ const d=document.createElement('div'); d.innerHTML='<button data-perm="edit" id="x1">저장</button><input data-perm="edit" id="x2"><button id="x3">조회</button>'; document.body.appendChild(d);
      const a=permApplyReadOnly('cashflow',d), b=permApplyReadOnly('pipeline',d), c=permApplyReadOnly('pipeline',d);
      return {a,b,c,d1:document.getElementById('x1').disabled,d2:document.getElementById('x2').disabled,d3:document.getElementById('x3').disabled,why:(d.querySelector('.perm-why')||{}).textContent,n:d.querySelectorAll('.perm-why').length}; });
    chk(ro.a===0&&ro.b===2&&ro.c===0&&ro.d1&&ro.d2&&!ro.d3&&ro.n===1&&/보기 권한/.test(ro.why),'보기 전용 공통 함수: 「보기」 화면만 저장 버튼을 끄고 버튼 옆에 사유 — '+JSON.stringify(ro));
    await t.close(); }

  // ── 3. 주소 직접 입력(AT-PM-02) ──────────────────────────────
  t=await open('users.html',{},{who:'sales',noTok:true,wait:2200});
  chk(t.page.url().includes('/guide.html')&&(await t.page.locator('#toast').textContent()).includes('이용 권한이 없는 화면입니다'),'AT-PM-02 직원이 사용자 관리 주소 입력 → 업무 안내로 이동, 사유 표시'); await t.close();
  t=await open('perms.html',{},{who:'hr',noTok:true,wait:2200});
  chk(t.page.url().includes('/guide.html'),'AT-PM-02 직원이 권한관리 주소 입력 → 이동'); await t.close();
  t=await open('pipeline.html',{},{who:'sales',noTok:true,wait:2200});
  chk(t.page.url().includes('/guide.html')&&(await t.page.locator('#toast').textContent()).includes('이용 권한이 없는 화면입니다'),'AT-PM-02 자료 위치가 sheet 로 등록된 화면(권한은 있음): 이동과 사유 표시(v5.0.0: 「데이터 이전 후」 안내 삭제)'); await t.close();
  { const s2=allDb(newState()); t=await open('users.html',{},{who:'sales',noTok:true,sbState:s2,wait:2200});
    chk(t.page.url().endsWith('/pipeline.html'),'AT-PM-02 이전 완료 가정: 영업 직원은 이용할 수 있는 첫 화면(사업기회)으로 이동 — '+t.page.url()); await t.close(); }
  { const s2=newState(); s2.t.app_screen=s2.t.app_screen.filter(x=>x.screen_code!=='perms');   // 화면 등록 전(db/003 미실행)
    t=await open('perms.html',{},{who:'admin',noTok:true,sbState:s2,wait:1800});
    chk(t.page.url().endsWith('/perms.html')&&await t.page.locator('#pBody tr').count()===6&&t.errs.length===0,'화면 등록 전에도 관리자는 권한관리 이용(§10 화면 추가)'); await t.close(); }

  // ── 4. 권한 변경 → 다음 화면 이동부터 메뉴 반영(AT-PM-03, §10 로그인 중 권한 축소) ──
  { const s2=allDb(newState()); t=await open('guide.html',{},{who:'sales',noTok:true,sbState:s2,wait:1500});
    chk((await menu(t.page)).includes('인력 의뢰'),'변경 전: 영업 직원에게 인력 메뉴 표시');
    s2.t.app_role_perm.find(x=>x.role_code==='SALES'&&x.group_code==='G-HR').perm_level='N';   // 관리자가 권한표를 바꿈
    chk((await menu(t.page)).includes('인력 의뢰'),'같은 화면에 머무는 동안은 메뉴 그대로');
    await t.page.reload(); await t.page.waitForTimeout(1500);
    chk(!(await menu(t.page)).includes('인력 의뢰')&&(await menu(t.page)).includes('사업기회'),'AT-PM-03 다음 화면 이동부터 인력 메뉴 사라짐');
    s2.t.app_role_perm.find(x=>x.role_code==='SALES'&&x.group_code==='G-SALES').perm_level='N';
    await t.page.goto('http://localhost:'+t.port+'/party.html'); await t.page.waitForTimeout(2200);
    chk(t.page.url().includes('/guide.html'),'권한이 없어진 화면으로 이동하면 이용할 수 있는 화면으로 보냄');
    // 역할 변경(AT-CH-01): 영업 → 인사
    s2.t.app_user.find(x=>x.user_id===UID.sales).role_code='HR'; await t.page.reload(); await t.page.waitForTimeout(1500);
    chk((await menu(t.page)).includes('인력 의뢰')&&(await t.page.locator('.hfc-who').first().textContent()).includes('인사'),'AT-CH-01 역할 변경: 다음 화면 이동부터 새 역할 메뉴와 표시');
    await t.close(); }

  // ── 5. 로그인 직후 첫 화면(§5.1) ─────────────────────────────
  t=await open('index.html',{},{who:null,noTok:true,wait:800}); p=t.page;
  await p.fill('#hfcId','hong01'); await p.fill('#hfcPw','salespass2026'); await p.click('#hfcLoginBtn'); await p.waitForTimeout(2500);
  chk(p.url().includes('/guide.html')&&!(await p.locator('#toast').textContent()).includes('권한'),'직원 로그인: 대시보드 권한이 없으면 이용할 수 있는 첫 화면으로(사유 표시 없음)');
  chk(same(await menu(p),['업무 안내']),'로그인 후 메뉴: 업무 안내'); await t.close();
  { const s2=allDb(newState()); s2.t.app_user.find(x=>x.user_id===UID.hr).role_code='MGMT';
    t=await open('guide.html',{},{who:null,noTok:true,sbState:s2,wait:800}); p=t.page;
    await p.fill('#hfcId','kim02'); await p.fill('#hfcPw','hrpassword2026'); await p.click('#hfcLoginBtn'); await p.waitForTimeout(2000);
    chk(p.url().includes('/guide.html')&&(await menu(p)).includes('대시보드'),'로그인한 화면을 볼 수 있으면 그 화면에 머묾(메뉴는 권한표 기준)'); await t.close(); }
  // 이전 버전(v4.0.0)에서 넘어온 세션: 권한 정보가 없어도 반복 이동 없이 다시 읽어 메뉴를 그린다
  t=await open('guide.html',{},{who:'sales',noTok:true,wait:100});
  await t.page.evaluate(()=>{ const m=JSON.parse(sessionStorage.getItem('hfc_me')); delete m.perms; sessionStorage.setItem('hfc_me',JSON.stringify(m)); });
  await t.page.reload(); await t.page.waitForTimeout(1800);
  chk(t.page.url().includes('/guide.html')&&same(await menu(t.page),['업무 안내'])&&t.errs.length===0,'이전 버전 세션: 권한을 다시 읽어 메뉴 표시, 반복 이동 없음'); await t.close();
  // 직원이 화면을 거치지 않고 권한표 변경을 시도
  t=await open('guide.html',{},{who:'sales',noTok:true,wait:1500});
  const r=await t.page.evaluate(()=>sb().from('app_role_perm').update({perm_level:'E'}).eq('role_code','SALES').eq('group_code','G-FIN').select('role_code'));
  chk(r.data&&r.data.length===0&&t.sbState.t.app_role_perm.find(x=>x.role_code==='SALES'&&x.group_code==='G-FIN').perm_level==='N','직원의 권한표 변경 시도: 0건(모의) — 실제 규칙은 db_rules.mjs AT-PM-04'); await t.close();
  console.log(fail?'SOME FAILED':'ALL OK'); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
