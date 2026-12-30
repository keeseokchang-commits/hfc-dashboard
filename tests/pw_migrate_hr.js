// tests/pw_migrate_hr.js — 설정 화면 「인력 데이터 이전」 카드 (Phase 3 설계서 §6, 3-A / v4.5.0, AT-HM-01~03, AT-UI-01)
// 사용자가 조작하는 순서(미리보기 → 묶음 펼치기 → 시트 수정 → 미리보기 다시 실행 → 이전 실행 → 대조 → 새로 고침)를 그대로 따라간다.
// DB 함수 hr_migrate_* 는 간이 모의다(tests/_sb_mock.js). 실제 SQL 과 형식 변환은 tests/db_hr.mjs 가 PostgreSQL 엔진에서 확인한다.
// 구글 시트 모의는 실제 응답을 흉내 낸다(tests/_pw_helpers.js): 여러 범위 읽기, 시트 크기, 시트 크기 밖 조회 거절.
const {open}=require('./_pw_helpers'); const {newState}=require('./_sb_mock'); const F=require('./_hr_fixture'); const S=require('../js/schema.js');
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const txt=(p,sel)=>p.locator(sel).textContent();
const idx=(k,h)=>S.HEADERS[k].indexOf(h);
const setCell=(d,k,rowNo,h,v)=>{ const r=d[k][rowNo-1]; while(r.length<=idx(k,h)) r.push(''); r[idx(k,h)]=v; };
const steps=p=>p.locator('#hmBody .mg-step').evaluateAll(e=>e.map(x=>x.className.replace('mg-step ','')+':'+x.querySelector('.mg-step-st').textContent));
const grp=(p,i)=>p.evaluate(i=>{ const tr=document.querySelector('#hmBody tr.hm-grp[data-grp="'+i+'"]'); return tr?[...tr.children].map(td=>td.textContent.trim()):[]; },i);
const sub=(p,k)=>p.evaluate(k=>{ const tr=document.querySelector('#hmBody tr.hm-sub[data-key="'+k+'"]'); return tr?[...tr.children].map(td=>td.textContent.trim()):null; },k);
const wait=(p,fn,arg)=>p.waitForFunction(fn,arg,{timeout:20000});
const set2=(st,k)=>st.t.app_setting.find(x=>x.setting_key===k).setting_value;
const hrCalls=st=>st.calls.filter(c=>c.p.includes('/rpc/hr_migrate_')).map(c=>c.p.split('/').pop());
const near=(p,a,b)=>p.evaluate(([a,b])=>{ const x=document.getElementById(a).getBoundingClientRect(), y=document.getElementById(b).getBoundingClientRect(); return Math.abs((x.top+x.bottom)/2-(y.top+y.bottom)/2)<24&&y.left>=x.right-2; },[a,b]);
(async()=>{
  // ── 1. 처음 상태 ──
  let d=F.make(); setCell(d,'S31',3,'line_id','LN-0999'); setCell(d,'S20',2,'birth_date','80년생');   // 참조 단절 1건 + 형식 불일치 1건
  let sh=F.byTab(d), st=newState(); let t=await open('settings.html',sh,{sbState:st,wait:3000}); let p=t.page;
  let confirms=[]; p.on('dialog',x=>{ confirms.push(x.message()); x.accept(); });
  chk((await txt(p,'#hmBadge'))==='전환 전 · 연습 단계','상태 표시: 전환 전 · 연습 단계');
  let s=await steps(p); chk(s[0]==='next:1단계 · 다음 할 일'&&s[1]==='wait:2단계 · 대기'&&s[2]==='wait:3단계 · 대기'&&s[3]==='wait:4단계 · 대기','단계 줄: 다음 할 일 = 미리보기, 4단계는 대기');
  chk(!(await p.locator('#hmPrev').isDisabled())&&await p.locator('#hmRun').isDisabled()&&await p.locator('#hmCmp').isDisabled()&&await p.locator('#hmFix').isDisabled(),'미리보기만 켜짐');
  chk((await txt(p,'#hmRunWhy')).includes('미리보기를 먼저')&&(await txt(p,'#hmCmpWhy')).includes('이전을 실행한 뒤')&&(await txt(p,'#hmFixWhy')).includes('「이전 실행」을 먼저'),'꺼진 버튼의 사유를 버튼 옆에 표시');
  chk(await near(p,'hmRun','hmRunWhy')&&await near(p,'hmCmp','hmCmpWhy')&&await near(p,'hmFix','hmFixWhy'),'사유가 각 버튼과 같은 줄, 버튼 오른쪽에 있음');
  chk((await grp(p,0)).join('|')==='▸ 거래처 · 담당자 (2)|-|-|-|-'&&await p.locator('#hmBody tr.hm-grp').count()===6,'묶음 6줄, 미리보기 전에는 값 없음');
  chk((await txt(p,'#mgBadge')).length>0&&await p.locator('#mgCard').count()===1,'기존 「영업 데이터 이전」 카드는 그대로 있음');

  // ── 2. 미리보기: 수정이 필요한 값과 처리 방법 결정이 필요한 행 ──
  await p.click('#hmPrev'); await wait(p,()=>!!document.getElementById('hmIssues'));
  chk((await grp(p,0)).join('|')==='▸ 거래처 · 담당자 (2)|5|5|-|정상','AT-HM-01 묶음 줄: 시트 행 수 · 이전 대상, DB 행 수 없음, 정상');
  chk((await grp(p,1)).join('|')==='▸ 의뢰 · 라인 · 발송 (3)|6|6|-|코드 이름 1건 변환','코드 열에 남은 이름을 코드로 변환한 건수 표시');
  chk((await grp(p,2)).join('|')==='▸ 후보 · 단계 기록 (2)|5|5|-|연결 끊김 1건','참조 단절 건수 표시');
  chk((await grp(p,3)).join('|')==='▸ 인력 · 연락처 · 경력 등 (10)|13|12|-|형식 불일치 1건코드 이름 1건 변환','형식 불일치 행은 이전 대상에서 빠짐(13 → 12)');
  chk((await grp(p,5)).join('|')==='▸ 인력 코드 (1)|6|6|-|정상','인력 코드 묶음');
  chk(await sub(p,'S20')===null,'묶음을 펼치기 전에는 시트별 줄이 없음');
  await p.click('#hmBody tr.hm-grp[data-grp="3"] .hm-tgl');
  chk((await sub(p,'S20')).join('|')==='인력|3|2|-|형식 불일치 1건번호가 비어 건너뛴 행 1건'&&(await sub(p,'S23')).join('|')==='경력|1|1|-|코드 이름 1건 변환'&&await p.locator('#hmBody tr.hm-sub').count()===10,'묶음을 선택하면 시트별 줄 10개가 펼쳐짐(시트 행 수 · 이전 대상 · 점검)');
  chk(await p.locator('#hmBody tr.hm-grp[data-grp="3"] .hm-tgl').getAttribute('aria-expanded')==='true','펼친 묶음 표시');
  let iss=await txt(p,'#hmIssues');
  chk(iss.includes('시트에서 수정이 필요한 값 1건')&&iss.includes('인력 2행')&&iss.includes('birth_date')&&iss.includes('「80년생」')&&iss.includes('날짜 형식'),'수정 목록: 시트 · 행 · 열 · 값과 입력 방법');
  let rf=await txt(p,'#hmRefs');
  chk(rf.includes('처리 방법 결정 필요 1건')&&rf.includes('후보 3행')&&rf.includes('「CND-00002 → LN-0999」')&&rf.includes('의뢰 라인 시트에 없는 번호')&&rf.includes('개발 담당에게 전달'),'처리 방법 결정 목록: 시트 · 행 · 번호와 다음 행동');
  let un=await txt(p,'#hmUnconv'); chk(un.includes('코드로 바꾸지 못한 이름 1건')&&un.includes('「인터뷰 탈락」')&&un.includes('그대로 이전'),'코드로 바꾸지 못한 이름: 목록과 처리 안내');
  s=await steps(p); chk(s[0]==='done:1단계 · 완료'&&s[1]==='warn:2단계 · 시트 수정 필요','단계 줄: 미리보기 완료, 이전 실행은 시트 수정 필요');
  chk(await p.locator('#hmRun').isDisabled()&&(await txt(p,'#hmRunWhy')).includes('수정이 필요한 값 1건')&&(await txt(p,'#hmRunWhy')).includes('1건 별도'),'「이전 실행」 꺼짐, 사유를 버튼 옆에 표시');
  chk(await txt(p,'#hmPrev')==='미리보기 다시 실행','미리보기 버튼이 「미리보기 다시 실행」으로 표시');
  chk(hrCalls(st).length===0&&st.t.hr_person.length===0&&Object.keys(t.writes).length===0,'미리보기는 DB 와 시트를 변경하지 않음');
  const gcalls=t.sheetCalls.map(u=>decodeURIComponent(u));
  const starts=gcalls.filter(u=>u.includes('values:batchGet'))[1].split('ranges=').slice(1).map(x=>parseInt(x.match(/!A(\d+):A(\d+)/)[1],10));
  chk(gcalls.filter(u=>u.includes('values:batchGet')).length===2&&gcalls.filter(u=>/\?fields=/.test(u)).length===1&&gcalls.filter(u=>/\/values\/S(2\d|3\d)_/.test(u)).length===0,'구글 호출 3회: 값(여러 범위) + 시트 크기 + 한도 아래 구간(여러 범위)');
  chk(starts.length>0&&starts.every(a=>a<=1000),'한도 아래 구간은 시트 크기(1,000행) 안에서만 조회 — 한도가 시트 크기 이상인 시트는 조회하지 않음');

  // ── 3. 형식만 수정 → 처리 방법 결정만 남음 ──
  setCell(d,'S20',2,'birth_date','1980-01-01'); await p.click('#hmPrev'); await wait(p,()=>!document.getElementById('hmIssues')&&!!document.getElementById('hmRefs'));
  s=await steps(p); chk(s[1]==='warn:2단계 · 처리 방법 결정 필요','단계 줄: 처리 방법 결정 필요');
  chk(await p.locator('#hmRun').isDisabled()&&(await txt(p,'#hmRunWhy'))==='처리 방법이 정해지지 않은 행이 1건 있어 실행할 수 없습니다. 아래 목록을 확인해 주세요.','참조가 끊긴 행이 남아 있으면 「이전 실행」 꺼짐과 사유');
  chk(await p.locator('#hmBody tr.hm-sub').count()===10,'미리보기를 다시 실행해도 펼친 묶음은 그대로');

  // ── 4. 모두 정리 → 이전 실행 ──
  setCell(d,'S31',3,'line_id','LN-0001'); await p.click('#hmPrev'); await wait(p,()=>!document.getElementById('hmRefs')&&!document.getElementById('hmBody').querySelector('.mg-bad'));
  s=await steps(p); chk(s[1]==='next:2단계 · 실행 가능'&&!(await p.locator('#hmRun').isDisabled())&&(await txt(p,'#hmRunWhy')).includes('인력 표 19개를 다시 기록'),'AT-HM-01 문제를 정리하면 「이전 실행」 켜짐');
  await p.evaluate(()=>{ window.__seen=[]; new MutationObserver(()=>{ window.__seen.push(document.getElementById('hmRun').textContent.trim()); }).observe(document.getElementById('hmRun'),{childList:true,subtree:true,characterData:true}); });
  await p.click('#hmRun'); await wait(p,()=>!!document.getElementById('hmCmpBox'));
  chk(confirms.length===1&&confirms[0].includes('인력 표 19개를 비우고'),'실행 전에 확인 창');
  const seen=await p.evaluate(()=>window.__seen);
  chk(seen.some(x=>x.includes('처리 중… 1 / 19'))&&seen.some(x=>x.includes('처리 중… 19 / 19'))&&seen.some(x=>x.includes('DB 읽는 중'))&&await txt(p,'#hmRun')==='이전 실행','버튼 안에 진행 표시(처리 중… n / 19), 끝나면 원래 글자');
  const calls=hrCalls(st); chk(calls[0]==='hr_migrate_begin'&&calls[calls.length-1]==='hr_migrate_end'&&calls.filter(x=>x==='hr_migrate_put').length===19,'DB 함수 호출 순서: 시작 → 표 19개 기록 → 끝');
  const order=st.calls.filter(c=>c.p.endsWith('hr_migrate_put')).map(c=>c.body.p_key); chk(order.join()===[...S.HR_DB_ORDER,'CODE'].join(),'기록 순서: 참조되는 표가 먼저');
  chk(Object.entries(F.EXPECT).every(([k,n])=>st.t[k==='CODE'?'hr_code':S.HR_DB[k].table].length===n),'DB 표별 행 수 = 이전 대상');
  chk(st.t.hr_request_line.find(x=>x.line_id==='LN-0002').role_codes==='RL-001'&&st.t.hr_request.find(x=>x.request_id==='REQ-2026-003').closed_state===null&&st.t.hr_request_line[0].rate_sell===12000000,'보낸 값: 이름 → 코드, 빈 값 → null, 쉼표 든 금액 → 숫자');
  chk((await grp(p,3)).join('|')==='▾ 인력 · 연락처 · 경력 등 (10)|13|13|13|코드 이름 1건 변환'&&(await sub(p,'S20')).join('|')==='인력|3|3|3|번호가 비어 건너뛴 행 1건','이전 뒤 DB 행 수 표시(묶음 · 시트)');
  let cb=await txt(p,'#hmCmpBox'); chk(cb.includes('행 수일치')&&cb.includes('모든 행의 모든 열일치')&&cb.includes('연락처)일치')&&cb.includes('대표'),'AT-HM-02 이전 뒤 대조 자동 실행: 3단계 전부 일치');
  s=await steps(p); chk(s[1].startsWith('done:2단계 · 완료')&&s[2]==='done:3단계 · 전부 일치'&&s[3]==='next:4단계 · 다음 할 일','단계 줄: 이전 · 대조 완료, 다음 할 일 = 전환 확정');
  chk(!!JSON.parse(set2(st,'hr_migrate_last')).counts&&JSON.parse(set2(st,'hr_compare_last')).ok===true&&set2(st,'hr_source')==='sheet','결과 저장(마지막 이전 · 대조), 전환 상태는 그대로 sheet');
  chk(st.t.app_audit_log.some(x=>x.action==='인력 데이터 이전'),'관리 기록에 남음');
  chk(!(await p.locator('#hmCmp').isDisabled())&&!(await p.locator('#hmFix').isDisabled()),'「대조」 · 「전환 확정」 켜짐(이전 · 대조 전부 일치 뒤)');
  chk(Object.keys(t.writes).length===0,'이전은 시트에 기록하지 않음');
  // ── v4.6.0 전환 확정 · 해제(사용자가 누르는 순서 그대로) ──
  await p.click('#hmFix'); await wait(p,()=>!!document.getElementById('hmFixGo'));
  let fb=await txt(p,'#hmFixBox'); chk(fb.includes('전환을 확정합니다')&&fb.includes('「이전 실행」은 잠깁니다')&&fb.includes('다음 배포(3-C)까지 관리자만')&&fb.includes('구글 시트는 변경하지 않습니다'),'전환 확정 상자: 바뀌는 내용과 이력서 파일 제한을 안내');
  chk(await p.locator('#hmFixGo').isDisabled()&&(await txt(p,'#hmFixGoWhy')).includes('확인 문구를 입력'),'확인 문구를 입력하기 전에는 실행 버튼 꺼짐(사유 표시)');
  await p.fill('#hmFixGoWord','확정'); chk(await p.locator('#hmFixGo').isDisabled(),'다른 문구로는 실행할 수 없음');
  await p.fill('#hmFixGoWord','전환'); await p.click('#hmFixGo'); await wait(p,()=>document.getElementById('hmUndoRow').style.display!=='none');
  chk(set2(st,'hr_source')==='db'&&!!JSON.parse(set2(st,'hr_cutover_last')).at,'AT-HM-03 전환 확정: 전환 상태 = db, 확정 일시 기록');
  { const scr=c=>st.t.app_screen.find(x=>x.screen_code===c).data_source;
    chk(S.HR_DB_SCREENS.length===6&&S.HR_DB_SCREENS.every(c=>scr(c)==='db')&&scr('stf_intake')==='sheet','인력 화면 6개가 권한표대로 열림(이력서 등록 화면은 3-C 까지 관리자만)',JSON.stringify(S.HR_DB_SCREENS.map(scr))); }
  chk(set2(st,'hr.short_tenure_months')==='3','인력 설정값을 설정 시트에서 DB 로 옮김');
  chk(st.t.app_audit_log.some(x=>x.action==='인력 데이터 전환 확정'),'전환 확정이 관리 기록에 남음');
  s=await steps(p); chk(s[3].startsWith('done:4단계 · 완료'),'단계 줄: 4단계 완료',s[3]);
  chk(await p.locator('#hmRun').isDisabled()&&(await txt(p,'#hmRunWhy')).includes('전환이 확정되어 잠겼습니다')&&await p.locator('#hmPrev').isDisabled()&&await p.locator('#hmCmp').isDisabled()&&await p.locator('#hmFix').isDisabled()&&(await txt(p,'#hmFixWhy')).includes('전환이 확정되어 있습니다'),'확정 뒤 「이전 실행」 잠김 — 꺼진 버튼마다 사유 표시');
  { const r=await p.evaluate(async()=>{ const x=await sb().rpc('hr_migrate_begin',{}); return x.error?String(x.error.message||x.error):'ok'; }); chk(r!=='ok','확정 뒤에는 이전 함수도 거절(화면을 거치지 않은 호출)',r); }
  chk(Object.keys(t.writes).length===0,'전환 확정은 시트에 기록하지 않음');
  await p.click('#hmUndo'); await wait(p,()=>!!document.getElementById('hmUndoGo'));
  chk((await txt(p,'#hmUndoBox')).includes('이전 버전의 소스로 되돌려야')&&await p.locator('#hmUndoGo').isDisabled(),'전환 해제 상자: 되돌리는 방법 안내, 확인 문구 전에는 꺼짐');
  await p.fill('#hmUndoGoWord','해제'); await p.click('#hmUndoGo'); await wait(p,()=>document.getElementById('hmUndoRow').style.display==='none');
  chk(set2(st,'hr_source')==='sheet'&&S.HR_DB_SCREENS.every(c=>st.t.app_screen.find(x=>x.screen_code===c).data_source==='sheet')&&st.t.hr_person.length>0&&st.t.app_audit_log.some(x=>x.action==='인력 데이터 전환 해제'),'전환 해제: 전환 상태 · 화면 이용 범위를 되돌림(DB 의 인력 표는 지우지 않음, 관리 기록)');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):''));
  await t.close();

  // ── 5. 새로 고침: 저장된 결과 표시, 대조가 차이를 알려 줌 ──
  t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page; p.on('dialog',x=>x.accept());
  s=await steps(p); chk(s[0]==='wait:1단계 · 다시 실행 가능'&&s[1].startsWith('done:2단계')&&s[2]==='done:3단계 · 전부 일치','새로 고침 뒤에도 단계 상태 유지');
  chk((await grp(p,0)).join('|')==='▸ 거래처 · 담당자 (2)|-|-|5|-'&&(await txt(p,'#hmCmpBox')).includes('행 수일치')&&(await txt(p,'#hmBody')).includes('마지막 이전'),'새로 고침 뒤: 마지막 이전의 DB 행 수와 대조 결과 표시');
  st.t.hr_person.find(x=>x.person_id==='PSN-0001').name='DB 에서 바뀐 이름'; st.t.hr_rating=[];
  await p.click('#hmCmp'); await wait(p,()=>!!document.getElementById('hmDiffs'));
  const df=await txt(p,'#hmDiffs'); cb=await txt(p,'#hmCmpBox');
  chk(df.includes('인력 · PSN-0001 · name')&&df.includes('「DB 에서 바뀐 이름」')&&df.includes('평가 · RTG-00001 · (행)')&&cb.includes('행 수차이 있음'),'AT-HM-02 값이 달라지면 표 · 번호 · 열과 양쪽 값을 표시');
  s=await steps(p); chk(s[2]==='warn:3단계 · 차이 있음'&&JSON.parse(set2(st,'hr_compare_last')).ok===false,'단계 줄: 차이 있음, 결과 저장');
  await t.close();

  // ── 6. 이전 중 실패 ──
  st=newState(); st.hmFail={fn:'hr_migrate_put',message:'canceling statement due to statement timeout'}; d=F.make(); sh=F.byTab(d);
  t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page; p.on('dialog',x=>x.accept());
  await p.click('#hmPrev'); await wait(p,()=>!document.getElementById('hmRun').disabled); await p.click('#hmRun'); await wait(p,()=>!!document.getElementById('hmErr'));
  chk((await txt(p,'#hmErr')).includes('실행하지 못했습니다')&&(await txt(p,'#hmErr')).includes('statement timeout'),'이전 중 실패: DB 가 돌려준 사유를 그대로 표시');
  s=await steps(p); chk(!s[1].startsWith('done')&&await p.locator('#hmCmp').isDisabled()&&set2(st,'hr_migrate_last')==='','중간에 실패하면 「이전 완료」가 아님 — 대조 꺼짐');
  st.hmFail=null; await p.click('#hmRun'); await wait(p,()=>!!document.getElementById('hmCmpBox')&&!document.getElementById('hmErr'));
  chk((await txt(p,'#hmCmpBox')).includes('모든 행의 모든 열일치'),'AT-HM-03 다시 실행하면 완료(여러 번 실행해도 같은 결과)');
  await t.close();

  // ── 7. 구글 응답: 읽기 실패, 읽기 한도 초과, 없는 탭 ──
  st=newState(); t=await open('settings.html',sh,{sbState:st,wait:3000,batchFail:{status:403,message:'The caller does not have permission'}}); p=t.page;
  await p.click('#hmPrev'); await wait(p,()=>document.getElementById('hmBody').textContent.includes('시트를 읽지 못했습니다'));
  chk((await txt(p,'#hmBody')).includes('403')&&(await txt(p,'#hmBody')).includes('The caller does not have permission')&&(await txt(p,'#hmRunWhy')).includes('미리보기를 다시 실행'),'시트 읽기 실패: 구글이 돌려준 사유를 그대로 표시');
  await t.close();
  d=F.make(); { const L=parseInt(S.R.S27[1].match(/(\d+)$/)[1],10); while(d.S27.length<L) d.S27.push([]); d.S27.push(['PTY-999','한도 아래 행']); } sh=F.byTab(d);
  st=newState(); t=await open('settings.html',sh,{sbState:st,wait:3000,grid:{S27_PARTY:1000}}); p=t.page;
  await p.click('#hmPrev'); await wait(p,()=>!!document.getElementById('hmIssues'));
  chk((await txt(p,'#hmIssues')).includes('읽기 한도(200행)를 넘는 행이 있음')&&(await grp(p,0))[4]==='읽기 한도 초과'&&await p.locator('#hmRun').isDisabled(),'읽기 한도를 넘는 행이 있으면 수정 목록에 표시, 「이전 실행」 꺼짐');
  chk(t.sheetCalls.map(u=>decodeURIComponent(u)).filter(u=>/S27_PARTY!A201:A1000/.test(u)).length===1,'거래처 시트의 한도 아래 구간(201~1,000행)을 조회');
  await t.close();
  d=F.make(); sh=F.byTab(d); delete sh.S29_RATING; st=newState(); t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page;
  await p.click('#hmPrev'); await wait(p,()=>document.getElementById('hmBody').textContent.includes('시트를 읽지 못했습니다'));
  chk((await txt(p,'#hmBody')).includes('S29_RATING'),'탭이 없으면 구글이 알려 준 탭 이름을 표시');
  await t.close();

  // ── 8. 행이 많은 표: 나누어 기록, DB 는 한 번에 일부만 돌려줌 ──
  d=F.make(); for(let i=10;i<960;i++) d.S38.push(['STG-'+String(i).padStart(6,'0'),'CND-00001','회신','2026-11-0'+(i%9+1),'','2026-11-01']); sh=F.byTab(d);
  st=newState(); st.maxRows=300; t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page; p.on('dialog',x=>x.accept());
  await p.click('#hmPrev'); await wait(p,()=>!document.getElementById('hmRun').disabled); await p.click('#hmRun'); await wait(p,()=>!!document.getElementById('hmCmpBox')||!!document.getElementById('hmErr'));
  chk(st.calls.filter(c=>c.p.endsWith('hr_migrate_put')&&c.body.p_key==='S38').length===3&&st.t.hr_cand_stage_log.length===953,'행이 많은 표는 400행씩 나누어 기록(953행 → 3회)');
  chk((await txt(p,'#hmCmpBox')).includes('모든 행의 모든 열일치')&&(await grp(p,2)).join('|').startsWith('▸ 후보 · 단계 기록 (2)|955|955|955'),'DB 가 한 번에 300행만 돌려줘도 끝까지 읽어 대조 일치');
  await t.close();

  // ── 9. DB 준비 전 ──
  st=newState(); st.t.app_setting=st.t.app_setting.filter(x=>!x.setting_key.startsWith('hr_')); t=await open('settings.html',F.byTab(F.make()),{sbState:st,wait:3000}); p=t.page;
  chk((await txt(p,'#hmBody')).includes('db/008_hr.sql')&&await p.locator('#hmPrev').isDisabled()&&(await txt(p,'#hmRunWhy')).includes('db/008_hr.sql'),'DB 준비 전(SQL 미실행): 안내 표시, 버튼 꺼짐과 사유');
  chk((await txt(p,'#mgBadge')).includes('전환'),'DB 준비 전에도 기존 「영업 데이터 이전」 카드는 정상');
  await t.close();

  // ── 10. 휴대폰 화면 ──
  d=F.make(); setCell(d,'S31',3,'line_id','LN-0999'); st=newState(); t=await open('settings.html',F.byTab(d),{sbState:st,wait:3000,viewport:{width:390,height:844}}); p=t.page;
  await p.click('#hmPrev'); await wait(p,()=>!!document.getElementById('hmRefs')); await p.click('#hmBody tr.hm-grp[data-grp="3"] .hm-tgl');
  chk(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'AT-UI-01 휴대폰(390px): 가로 스크롤 없음');
  chk(await p.evaluate(()=>{ const c=document.getElementById('hmCard').getBoundingClientRect(); return [...document.querySelectorAll('#hmCard *')].every(e=>{ const r=e.getBoundingClientRect(); return r.width===0||r.right<=c.right+1; }); }),'휴대폰: 카드 안의 요소가 카드 폭을 넘지 않음');
  chk(await p.evaluate(()=>{ const b=document.getElementById('hmRun').getBoundingClientRect(), w=document.getElementById('hmRunWhy').getBoundingClientRect(); return w.top>=b.bottom-2&&w.top-b.bottom<24; }),'휴대폰: 꺼진 사유는 버튼 바로 아래');
  await t.close();

  console.log(fail?`\n${fail} FAILED`:'\nALL OK'); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
