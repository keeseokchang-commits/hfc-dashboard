// tests/pw_migrate.js — 설정 화면 「영업 데이터 이전」 카드 (Phase 2 설계서 §6, 2-A / v4.3.0, AT-MG-01~03, AT-UI-01)
// 사용자가 조작하는 순서(미리보기 → 시트 수정 → 미리보기 다시 실행 → 이전 실행 → 대조)를 그대로 따라간다.
// DB 함수 sales_migrate_load 는 간이 모의다(tests/_sb_mock.js). 실제 SQL 과 형식 변환은 tests/db_sales.mjs · db_migrate.mjs 가 확인한다.
const {open}=require('./_pw_helpers'); const {newState}=require('./_sb_mock');
const vm=require('vm'),fs=require('fs'),path=require('path');
const sc={}; vm.createContext(sc); vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/schema.js'),'utf8')+';this.HEADERS=HEADERS;',sc); const H=sc.HEADERS;
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const txt=(p,sel)=>p.locator(sel).textContent();
const sheets=()=>({S10_SETTINGS:[['setting_key','setting_value','category','description','updated_at']],
  S01_PIPELINE:[H.S01,['PL-2026-001','A사 차세대','A사','A사','100','56,000,000','2026-11-16','2027-03-15','월','수주','','2026-10-01','SI'],['PL-2026-002','B사 운영','B사','','30','미정','2026.3월','','','기회','','',''],['PL-2026-003','C사','C사','','75','30,000,000','2027-01-01','2027-03-31','월','확정','','','']],
  S03_PROJECT:[H.S03,['PRJ-2026-001','A사 차세대','A사','A사','56000000','2026-11-16','2027-03-15','수주','월','PL-2026-001','']],
  S12_ESTIMATE:[H.S12,['EST-2026-001','PL-2026-001','인건비','홍길동','특급','SET-01','1','14,000,000','11,000,000','56,000,000','4.00','2026-11-16','2027-03-15','','2026-10-02'],['EST-2026-002','PL-2026-001','경비','출장비','','','','','','500000']],
  S14_HISTORY:[H.S14,['H-0001','2026-10-01 10:00','PL-2026-001','상태','확정','수주','','pipeline'],['H-0002','2026-09-01 09:00','PL-2025-999','상태','기회','포기','','pipeline']],
  S11_GRADE_RATE:[H.S11,['SET-01','기본','특급','14000000','11000000','','Y','2026-07-22'],['SET-01','기본','고급','12000000','9500000','','Y','2026-07-22']]});
const steps=p=>p.locator('#mgBody .mg-step').evaluateAll(e=>e.map(x=>x.className.replace('mg-step ','')+':'+x.querySelector('.mg-step-st').textContent));
const row=(p,n)=>p.evaluate(n=>{ const tr=[...document.querySelectorAll('#mgBody .mg-tbl tbody tr')].find(x=>x.children[0].textContent===n); return tr?[...tr.children].map(td=>td.textContent):[]; },n);   // 첫 칸(시트 이름)이 같은 줄
const wait=(p,fn,arg)=>p.waitForFunction(fn,arg,{timeout:15000});
const set2=(st,k)=>st.t.app_setting.find(x=>x.setting_key===k).setting_value;
(async()=>{
  // ── 1. 처음 상태 ──
  let sh=sheets(), st=newState(); let t=await open('settings.html',sh,{sbState:st,wait:3000}); let p=t.page;
  p.on('dialog',d=>d.accept());
  chk((await txt(p,'#mgBadge')).includes('전환 전')&&(await txt(p,'#mgBadge')).includes('확정이 필요합니다'),'상태 표시: 전환 전 · 확정이 필요합니다');
  let s=await steps(p); chk(s[0]==='next:1단계 · 다음 할 일'&&s[1]==='wait:2단계 · 대기'&&s[2]==='wait:3단계 · 대기'&&s[3].startsWith('wait:4단계'),'단계 줄: 다음 할 일 = 미리보기');
  chk(!(await p.locator('#mgPrev').isDisabled())&&await p.locator('#mgRun').isDisabled()&&await p.locator('#mgCmp').isDisabled()&&await p.locator('#mgFix').isDisabled(),'미리보기만 켜짐');
  chk((await txt(p,'#mgRunWhy')).includes('미리보기를 먼저')&&(await txt(p,'#mgCmpWhy')).includes('이전을 실행한 뒤')&&(await txt(p,'#mgFixWhy')).includes('「이전 실행」을 먼저'),'꺼진 버튼의 사유를 버튼 옆에 표시');
  const near=(a,b)=>p.evaluate(([a,b])=>{ const x=document.getElementById(a).getBoundingClientRect(), y=document.getElementById(b).getBoundingClientRect(); return Math.abs((x.top+x.bottom)/2-(y.top+y.bottom)/2)<24&&y.left>=x.right-2; },[a,b]);
  chk(await near('mgRun','mgRunWhy')&&await near('mgCmp','mgCmpWhy')&&await near('mgFix','mgFixWhy'),'사유가 각 버튼과 같은 줄, 버튼 오른쪽에 있음');

  // ── 2. 미리보기: 수정이 필요한 값 ──
  await p.click('#mgPrev'); await wait(p,()=>!!document.getElementById('mgIssues'));
  chk((await row(p,'사업기회')).join('|').startsWith('사업기회|3|-|형식 불일치 2건'),'AT-MG-01 미리보기 표: 시트 행 수, DB 행 수 없음, 형식 불일치 2건');
  chk((await row(p,'변경 이력')).join('|').includes('연결된 사업기회 없음 1건 (그대로 이전)')&&(await row(p,'프로젝트')).join('|').endsWith('이상 없음'),'변경 이력의 연결 없는 번호는 안내만, 문제 없는 시트는 이상 없음');
  const iss=await txt(p,'#mgIssues');
  chk(iss.includes('수정이 필요한 값 2건')&&iss.includes('사업기회 3행')&&iss.includes('계약금액')&&iss.includes('「미정」')&&iss.includes('「2026.3월」')&&iss.includes('날짜 형식'),'수정 목록: 시트·행·열·값과 입력 방법');
  s=await steps(p); chk(s[0]==='done:1단계 · 완료'&&s[1]==='warn:2단계 · 시트 수정 필요','단계 줄: 미리보기 완료, 이전 실행은 시트 수정 필요');
  chk(await p.locator('#mgRun').isDisabled()&&(await txt(p,'#mgRunWhy')).includes('수정이 필요한 값 2건')&&(await txt(p,'#mgRunWhy')).includes('미리보기를 다시 실행'),'「이전 실행」 꺼짐, 사유와 다음 행동 안내');
  chk(await txt(p,'#mgPrev')==='미리보기 다시 실행'&&!(await p.locator('#mgPrev').isDisabled()),'미리보기 버튼이 「미리보기 다시 실행」으로 표시');
  chk(st.t.sales_pipeline.length===0&&!st.calls.some(c=>c.p.includes('sales_migrate_load')),'미리보기는 DB 를 변경하지 않음');
  chk(Object.keys(t.writes).length===0,'미리보기는 시트에 기록하지 않음');

  // ── 3. 시트 수정 후 다시 미리보기 ──
  sh.S01_PIPELINE[2][5]=''; sh.S01_PIPELINE[2][6]='2026-03-01';
  await p.click('#mgPrev'); await wait(p,()=>!document.getElementById('mgIssues')&&!document.getElementById('mgRun').disabled);
  chk((await row(p,'사업기회')).join('|')==='사업기회|3|-|이상 없음','수정 후: 이상 없음');
  s=await steps(p); chk(s[1]==='next:2단계 · 실행 가능','단계 줄: 이전 실행 가능');
  chk((await txt(p,'#mgRunWhy')).includes('대조를 자동으로 실행'),'「이전 실행」 켜짐, 실행 내용 안내');

  // ── 4. 이전 실행 → 자동 대조 ──
  await p.click('#mgRun'); await wait(p,()=>!!document.getElementById('mgCmpBox'));
  chk(st.t.sales_pipeline.length===3&&st.t.sales_estimate.length===2&&st.t.sales_history.length===2&&st.t.sales_grade_rate.length===2&&st.t.sales_project.length===1,'AT-MG-02 DB(모의)에 5개 표 기록');
  chk(st.t.sales_pipeline.find(x=>x.pipeline_id==='PL-2026-001').contract_amount===56000000&&st.t.sales_pipeline.find(x=>x.pipeline_id==='PL-2026-002').expected_start==='2026-03-01','쉼표를 제거한 금액과 수정한 날짜가 기록됨');
  chk((await row(p,'사업기회')).join('|')==='사업기회|3|3|이상 없음'&&(await row(p,'견적')).join('|').startsWith('견적|2|2'),'표에 DB 행 수 표시');
  const cb=await txt(p,'#mgCmpBox'); chk(cb.includes('행 수일치')&&cb.includes('모든 행의 모든 열일치')&&cb.includes('건수 · 견적 합계)일치'),'대조 3단계 전부 일치 표시');
  s=await steps(p); chk(s[1].startsWith('done:2단계 · 완료')&&s[2]==='done:3단계 · 전부 일치'&&s[3]==='next:4단계 · 다음 할 일','단계 줄: 이전·대조 완료, 다음 할 일 = 전환 확정');
  chk(!(await p.locator('#mgFix').isDisabled())&&(await txt(p,'#mgFixWhy')).includes('「이전 실행」을 사용할 수 없습니다')&&!(await p.locator('#mgUndoRow').isVisible()),'대조가 전부 일치이면 「전환 확정」 켜짐, 「전환 해제」는 전환 전에 보이지 않음');
  const cmp=JSON.parse(st.t.app_setting.find(x=>x.setting_key==='sales_compare_last').setting_value);
  chk(cmp.ok===true&&cmp.by==='대표'&&cmp.tabs.S01.dbN===3,'대조 결과를 저장(다음에 화면을 열어도 표시)');
  chk(st.t.app_audit_log.some(x=>x.action==='영업 데이터 이전'&&x.actor_name==='대표'),'관리 기록에 이전 실행 기록');
  chk(await txt(p,'#mgRun')==='이전 실행'&&!(await p.locator('#mgRun').isDisabled()),'처리 후 버튼이 원래 글자로 복귀, 다시 실행 가능');
  chk(Object.keys(t.writes).length===0,'이전·대조는 시트에 기록하지 않음');

  // ── 5. DB 값이 달라졌을 때 대조 ──
  st.t.sales_estimate.find(x=>x.estimate_id==='EST-2026-001').buy_price=11000001; st.t.sales_history.pop();
  await p.click('#mgCmp'); await wait(p,()=>!!document.getElementById('mgDiffs'));
  const df=await txt(p,'#mgDiffs');
  chk(df.includes('견적 · EST-2026-001')&&df.includes('매입 단가')&&df.includes('「11000000」')&&df.includes('「11000001」')&&df.includes('변경 이력 · H-0002'),'대조 차이: 표·번호·열·양쪽 값 표시');
  const cb2=await txt(p,'#mgCmpBox'); chk(cb2.includes('행 수차이 있음')&&cb2.includes('차이 2건')&&cb2.includes('견적 매입 단가 합계'),'행 수·열 값·업무 합계의 차이를 각각 표시');
  s=await steps(p); chk(s[2]==='warn:3단계 · 차이 있음','단계 줄: 대조에 차이 있음');
  chk(await p.locator('#mgFix').isDisabled()&&(await txt(p,'#mgFixWhy')).includes('대조 결과에 차이가 있습니다')&&s[3]==='wait:4단계 · 대기','대조에 차이가 있으면 「전환 확정」 꺼짐, 사유 표시');
  await p.click('#mgRun'); await wait(p,()=>document.getElementById('mgCmpBox')&&!document.getElementById('mgDiffs'));
  chk((await txt(p,'#mgCmpBox')).includes('모든 행의 모든 열일치')&&st.t.sales_history.length===2,'AT-MG-03 이전을 다시 실행하면 같은 결과로 복귀');

  // ── 6. 오류: DB 가 거절한 사유를 그대로 표시 ──
  st.mgFail='insert or update on table "sales_project" violates foreign key constraint';
  await p.click('#mgRun'); await wait(p,()=>!!document.getElementById('mgErr'));
  chk((await txt(p,'#mgErr')).includes('violates foreign key constraint'),'이전 실패: DB 가 반환한 사유를 그대로 표시');
  st.mgFail=null;
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):''));

  // ── 7. 화면 모양(PC) ──
  const shape=()=>p.evaluate(()=>{ const card=document.getElementById('mgCard'); const o={};
    o.overflow=document.documentElement.scrollWidth>window.innerWidth+1;
    const defined=new Set(); [...document.styleSheets].forEach(ss=>{ try{ [...ss.cssRules].forEach(function walk(r){ if(r.cssRules) [...r.cssRules].forEach(walk); if(r.selectorText) (r.selectorText.match(/\.[A-Za-z0-9_-]+/g)||[]).forEach(c=>defined.add(c.slice(1))); }); }catch(e){} });
    o.undef=[...new Set([...card.querySelectorAll('[class]')].flatMap(e=>[...e.classList]))].filter(c=>!defined.has(c));
    o.th=[...card.querySelectorAll('.mg-tbl th')].every(x=>getComputedStyle(x).textAlign==='center');
    o.center=[...card.querySelectorAll('.mg-tbl tbody tr')].every(tr=>[0,1,2].every(i=>getComputedStyle(tr.children[i]).textAlign==='center'));
    o.left=[...card.querySelectorAll('.mg-tbl tbody tr')].every(tr=>['left','start'].includes(getComputedStyle(tr.children[3]).textAlign));
    o.btnH=[...card.querySelectorAll('button')].map(b=>Math.round(b.getBoundingClientRect().height)).filter(h=>h>0);   // 보이는 버튼만(전환 해제는 전환 뒤에만 보인다)
    o.clip=[...card.querySelectorAll('.mg-step')].some(e=>e.scrollWidth>e.clientWidth+1);
    return o; });
  let sp=await shape();
  chk(!sp.overflow&&sp.undef.length===0,'AT-UI-01 PC: 가로 스크롤 없음, 정의되지 않은 클래스 없음'+(sp.undef.length?' — '+sp.undef.join(','):''));
  chk(sp.th&&sp.center&&sp.left,'표 정렬: 제목 행 가운데, 시트·행 수 가운데, 점검 결과 왼쪽');
  chk(new Set(sp.btnH).size===1&&!sp.clip,'버튼 높이 통일, 단계 칸 글자 잘림 없음');
  await p.screenshot({path:'/tmp/mg_pc.png',fullPage:false,clip:await p.locator('#mgCard').boundingBox()});
  await t.close();

  // ── 8. 다시 열었을 때: 저장된 이전·대조 결과 표시 ──
  t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page;
  s=await steps(p); chk(s[0]==='wait:1단계 · 다시 실행 가능'&&s[1].startsWith('done:2단계 · 완료')&&s[2]==='done:3단계 · 전부 일치','다시 열면 마지막 이전·대조 결과로 단계 표시');
  chk((await row(p,'사업기회')).join('|').startsWith('사업기회|-|3')&&(await txt(p,'#mgBody')).includes('마지막 이전')&&!!(await p.locator('#mgCmpBox').count()),'마지막 이전 일시·DB 행 수·대조 결과 표시');
  chk(!(await p.locator('#mgCmp').isDisabled())&&await p.locator('#mgRun').isDisabled(),'대조는 바로 사용 가능, 이전 실행은 미리보기 후');
  await t.close();

  // ── 9. 화면 모양(휴대폰 390px) ──
  t=await open('settings.html',sh,{sbState:st,wait:3000,viewport:{width:390,height:800}}); p=t.page;
  await p.click('#mgPrev'); await wait(p,()=>document.getElementById('mgPrev').textContent==='미리보기 다시 실행');
  sp=await shape(); const cols=await p.evaluate(()=>getComputedStyle(document.querySelector('#mgBody .mg-steps')).gridTemplateColumns.split(' ').length);
  chk(!sp.overflow&&cols===2&&!sp.clip,'AT-UI-01 휴대폰: 가로 스크롤 없음, 단계 줄 두 줄, 글자 잘림 없음');
  const oneCol=await p.evaluate(()=>{ const b=document.getElementById('mgRun').getBoundingClientRect(), w=document.getElementById('mgRunWhy').getBoundingClientRect(); return w.top>=b.bottom-1&&b.width>300; });
  chk(oneCol,'휴대폰: 버튼은 한 줄에 하나, 사유는 버튼 바로 아래');
  await p.locator('#mgCard').scrollIntoViewIfNeeded(); await p.screenshot({path:'/tmp/mg_mobile.png',fullPage:true});
  await t.close();

  // ── 10. DB 준비 전(db/006 미실행) · 전환 확정 후 · 직원 ──
  st=newState(); st.t.app_setting=st.t.app_setting.filter(x=>!x.setting_key.startsWith('sales_')&&!x.setting_key.startsWith('calc.'));
  t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page;
  chk((await txt(p,'#mgBody')).includes('db/006_sales.sql')&&await p.locator('#mgPrev').isDisabled()&&(await txt(p,'#mgRunWhy')).includes('db/006'),'SQL 실행 전: 사유와 조치 안내, 버튼 꺼짐');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):'')); await t.close();
  st=newState(); st.t.app_setting.find(x=>x.setting_key==='sales_source').setting_value='db';
  t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page;
  chk((await txt(p,'#mgBadge')).startsWith('전환 완료')&&await p.locator('#mgRun').isDisabled()&&(await txt(p,'#mgRunWhy')).includes('전환이 확정'),'AT-MG-04 전환 확정 후: 「이전 실행」 꺼짐, 사유 표시'); await t.close();
  st=newState(); t=await open('settings.html',sh,{sbState:st,who:'sales',noTok:true,wait:2500}); chk(/guide\.html/.test(t.page.url()),'직원: 설정 화면 대신 업무 안내로 이동'); await t.close();
  // ── 11. 읽기 한도 확인(v4.3.1) — 실제 구글의 응답 모양으로 확인한다 ──
  // 결함(v4.3.0): 시트의 전체 행 수가 읽기 한도보다 적으면 구글이 400 으로 답하는데, 이를 실패로 처리해 미리보기가 중단되었다(변경 이력 시트, 대표 화면 캡처 2026-12-29).
  sh=sheets(); sh.S01_PIPELINE[2][5]=''; sh.S01_PIPELINE[2][6]='2026-03-01';
  st=newState(); t=await open('settings.html',sh,{sbState:st,wait:3000,grid:{S14_HISTORY:999,S11_GRADE_RATE:50}}); p=t.page;
  await p.click('#mgPrev'); await wait(p,()=>document.getElementById('mgPrev').textContent==='미리보기 다시 실행');
  chk(!(await txt(p,'#mgBody')).includes('읽지 못했습니다')&&(await row(p,'변경 이력')).join('|').startsWith('변경 이력|2|')&&!(await p.locator('#mgRun').isDisabled()),'시트의 행 수가 읽기 한도보다 적어도(구글 400) 미리보기 정상, 이전 실행 가능');
  await t.close();
  st=newState(); t=await open('settings.html',sh,{sbState:st,wait:3000,over:{S12_ESTIMATE:true}}); p=t.page;
  await p.click('#mgPrev'); await wait(p,()=>!!document.getElementById('mgIssues'));
  chk((await row(p,'견적')).join('|').includes('읽기 한도 초과')&&(await txt(p,'#mgIssues')).includes('읽기 한도(500행)를 넘는 행')&&await p.locator('#mgRun').isDisabled(),'AT-MG-01 읽기 한도를 넘는 행이 있으면 수정 목록에 표시, 「이전 실행」 꺼짐');
  await t.close();
  st=newState(); t=await open('settings.html',sh,{sbState:st,wait:3000,limitFail:{S03_PROJECT:{status:403,message:'The caller does not have permission'}}}); p=t.page;
  await p.click('#mgPrev'); await wait(p,()=>document.getElementById('mgPrev').textContent==='미리보기 다시 실행');
  chk((await txt(p,'#mgBody')).includes('S03_PROJECT 의 행 수를 확인하지 못했습니다(403 · The caller does not have permission)')&&await p.locator('#mgRun').isDisabled(),'그 밖의 실패는 구글이 반환한 사유를 그대로 표시, 「이전 실행」 꺼짐');
  await t.close();
  // ── 12. 연결된 사업기회가 없는 견적(v4.3.2, 사용자 결정 2026-12-29: 이전 대상에서 제외) ──
  // 실제 시트의 미리보기에서 삭제된 사업기회(PL-2026-109·110·111)의 견적 8건이 나왔다.
  sh=sheets(); sh.S01_PIPELINE[2][5]=''; sh.S01_PIPELINE[2][6]='2026-03-01';
  sh.S12_ESTIMATE.push(['EST-2026-012','PL-2026-109','인건비','가','','','1','1000000','800000','1000000','1','2026-05-01','2026-05-31'],['EST-2026-015','PL-2026-111','인건비','나','','','1','2000000','1500000','2000000','1','2026-05-01','2026-05-31'],['EST-2026-016','PL-2026-111','경비','다','','','','','','300000']);
  st=newState(); t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page; p.on('dialog',d=>d.accept());
  await p.click('#mgPrev'); await wait(p,()=>!!document.getElementById('mgExcl'));
  chk(!(await p.locator('#mgIssues').count())&&!(await p.locator('#mgRun').isDisabled()),'연결된 사업기회가 없는 견적은 수정 목록이 아니며 「이전 실행」 사용 가능');
  chk((await row(p,'견적')).join('|')==='견적|5|-|연결된 사업기회가 없어 이전하지 않는 견적 3건','견적 줄: 시트 행 수 5, 제외 건수 안내');
  const ex=await txt(p,'#mgExcl'); chk(ex.includes('이전하지 않는 견적 3건')&&ex.includes('PL-2026-109(사업기회 시트에 없음) — EST-2026-012')&&ex.includes('PL-2026-111(사업기회 시트에 없음) — EST-2026-015, EST-2026-016')&&ex.includes('구글 시트에는 그대로 보관'),'제외 목록: 사업기회 번호별 견적 번호와 안내');
  s=await steps(p); chk(s[1]==='next:2단계 · 실행 가능','단계 줄: 이전 실행 가능');
  await p.click('#mgRun'); await wait(p,()=>!!document.getElementById('mgCmpBox'));
  chk(st.t.sales_estimate.length===2&&!st.t.sales_estimate.some(x=>x.pipeline_id==='PL-2026-111'),'제외한 견적은 DB 에 기록하지 않음');
  chk((await row(p,'견적')).join('|').startsWith('견적|5|2|')&&(await txt(p,'#mgCmpBox')).includes('모든 행의 모든 열일치')&&(await steps(p))[2]==='done:3단계 · 전부 일치','대조: 이전 대상 2건 기준으로 전부 일치');
  const c2=JSON.parse(st.t.app_setting.find(x=>x.setting_key==='sales_compare_last').setting_value);
  chk(c2.excluded.S12.length===3&&c2.excluded.S12.some(x=>x.id==='EST-2026-016'&&x.ref==='PL-2026-111')&&c2.tabs.S12.sheetN===2,'제외한 견적 번호를 대조 결과에 저장');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):'')); await t.close();
  t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page;
  chk(!!(await p.locator('#mgExcl').count())&&(await txt(p,'#mgExcl')).includes('EST-2026-012'),'다시 열어도 제외한 견적 목록 표시'); await t.close();
  sh.S03_PROJECT.push(['PRJ-2026-009','연결 없는 프로젝트','','','0','','','수주','','PL-2026-109','']);
  st=newState(); t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page;
  await p.click('#mgPrev'); await wait(p,()=>!!document.getElementById('mgIssues'));
  chk((await txt(p,'#mgIssues')).includes('PRJ-2026-009 → PL-2026-109')&&await p.locator('#mgRun').isDisabled(),'연결된 사업기회가 없는 프로젝트는 종전대로 수정 목록(이전 실행 꺼짐)'); await t.close();
  // ── 12. 전환 확정 · 전환 해제(v4.4.0, 설계서 §6.4·§7.3, AT-MG-04) — 사용자가 하는 순서: 미리보기 → 이전 실행(대조 자동) → 전환 확정 → 확인 문구 → 확정 ──
  sh=sheets(); sh.S01_PIPELINE[2][5]=''; sh.S01_PIPELINE[2][6]='2026-03-01';
  sh.S10_SETTINGS=[['setting_key','setting_value','category','description','updated_at','code_id','is_active'],['mm_round_digit','2','hr_setting','','','',''],['cut_unit','1000','hr_setting','','','',''],['cut_mode','반올림','hr_setting','','','',''],['lab_ins_ei_rate','1.6','hr_setting','','','',''],['kw_revenue_inflow','입금','keyword','','','','']];
  st=newState(); t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page; p.on('dialog',d=>d.accept());
  chk(await p.locator('#dbNotCut').count()===1&&(await txt(p,'#dbNotCut')).includes('전환이 확정되지 않았습니다'),'전환 전: 화면 위쪽에 「영업 데이터 전환이 확정되지 않았습니다」 안내(단가표를 읽지 않음)');
  await p.click('#mgPrev'); await wait(p,()=>document.getElementById('mgPrev').textContent==='미리보기 다시 실행');
  await p.click('#mgRun'); await wait(p,()=>!!document.getElementById('mgCmpBox')&&document.getElementById('mgRun').textContent==='이전 실행');
  chk(st.t.sales_grade_rate.map(r=>r.grade+':'+r.sort).join()==='특급:1,고급:2','이전: 등급 단가표의 시트 행 순서를 표시 순서로 보관');
  chk(!(await p.locator('#mgFix').isDisabled()),'이전 · 대조가 끝나면 「전환 확정」 켜짐');
  await p.click('#mgFix');
  let fx=await txt(p,'#mgFixBox');
  chk(fx.includes('전환을 확정합니다')&&fx.includes('사업기회 3')&&fx.includes('프로젝트 1')&&fx.includes('견적 2')&&fx.includes('변경 이력 2')&&fx.includes('등급 단가표 2')&&fx.includes('구글 시트는 변경하지 않습니다'),'확정 상자: 마지막 대조의 건수와 확정 뒤 달라지는 점 표시');
  chk(await p.locator('#mgFixGo').isDisabled()&&(await txt(p,'#mgFixGoWhy')).includes('확인 문구'),'확인 문구를 입력하기 전에는 「확정」 꺼짐, 사유 표시');
  await p.fill('#mgFixGoWord','확정'); chk(await p.locator('#mgFixGo').isDisabled(),'다른 글자를 입력하면 「확정」 꺼짐 유지');
  await p.click('#mgFixGoCancel'); chk(!(await p.locator('#mgFixBox').isVisible())&&st.t.app_setting.find(x=>x.setting_key==='sales_source').setting_value==='sheet','취소: 상자를 닫고 전환하지 않음');
  await p.click('#mgFix'); await p.fill('#mgFixGoWord','전환'); chk(!(await p.locator('#mgFixGo').isDisabled()),'「전환」을 입력하면 「확정」 켜짐');
  await p.click('#mgFixGo'); await wait(p,()=>document.getElementById('mgBadge').textContent.startsWith('전환 완료'));
  const set=k=>st.t.app_setting.find(x=>x.setting_key===k).setting_value;
  chk(set('sales_source')==='db'&&st.t.app_screen.filter(x=>x.data_source==='db'&&x.group_code==='G-SALES').map(x=>x.screen_code).sort().join()==='estimate,pipeline,project','전환 확정: 전환 상태 db, 영업 화면 3개의 data_source = db');
  chk(set('calc.mm_round_digit')==='2'&&set('calc.cut_unit')==='1000'&&set('calc.cut_mode')==='반올림'&&set('calc.lab_ins_ei_rate')==='1.6'&&set('calc.mm_mode')==='','전환 확정: 설정 시트(S10)의 계산 설정을 DB 로 옮김(시트에 없는 값은 빈 값 유지)');
  chk((await txt(p,'#mgBadge')).includes('대표')&&/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(await txt(p,'#mgBadge')),'상태 표시: 전환 완료 · 일시 · 실행자');
  s=await steps(p); chk(s[3].startsWith('done:4단계 · 완료'),'단계 줄: 4단계 완료');
  chk(await p.locator('#mgRun').isDisabled()&&(await txt(p,'#mgRunWhy')).includes('전환이 확정되어')&&await p.locator('#mgPrev').isDisabled()&&await p.locator('#mgCmp').isDisabled()&&await p.locator('#mgFix').isDisabled()&&(await txt(p,'#mgFixWhy')).includes('전환이 확정되어 있습니다'),'AT-MG-04 전환 확정 후: 미리보기 · 이전 실행 · 대조 · 전환 확정 꺼짐, 사유 표시');
  chk(await p.locator('#mgUndoRow').isVisible()&&(await txt(p,'#mgUndoWhy')).includes('되돌릴 때만'),'전환 확정 후: 「전환 해제」 표시, 용도 안내');
  chk(st.t.app_audit_log.some(x=>x.action==='영업 데이터 전환 확정'&&x.actor_name==='대표'),'관리 기록에 전환 확정 기록');
  chk(await p.locator('#dbNotCut').count()===0,'전환 확정 후: 「전환이 확정되지 않았습니다」 안내 사라짐');
  await wait(p,()=>document.querySelectorAll('#rateBody tr').length===2);
  chk((await p.locator('#rateBody tr input').first().inputValue())==='특급','전환 확정 후: 단가표를 DB 에서 읽어 표시(표시 순서 유지)');
  chk(Object.keys(t.writes).length===0,'전환 확정은 구글 시트에 기록하지 않음');
  sp=await shape(); chk(!sp.overflow&&sp.undef.length===0&&new Set(sp.btnH).size===1,'AT-UI-01 PC(전환 후): 가로 스크롤 없음, 정의되지 않은 클래스 없음, 버튼 높이 통일'+(sp.undef.length?' — '+sp.undef.join(','):''));
  await p.screenshot({path:'/tmp/mg_pc_cut.png',clip:await p.locator('#mgCard').boundingBox()});
  // 전환 해제
  await p.click('#mgUndo'); chk((await txt(p,'#mgUndoBox')).includes('다시 구글 시트를 이용')&&(await txt(p,'#mgUndoBox')).includes('다시 입력')&&await p.locator('#mgUndoGo').isDisabled(),'해제 상자: 되돌린 뒤의 영향 안내, 확인 문구 전에는 꺼짐');
  await p.fill('#mgUndoGoWord','해제'); await p.click('#mgUndoGo'); await wait(p,()=>document.getElementById('mgBadge').textContent.startsWith('전환 전'));
  chk(set('sales_source')==='sheet'&&st.t.app_screen.filter(x=>x.data_source==='db'&&x.group_code==='G-SALES').length===0&&st.t.sales_pipeline.length===3,'전환 해제: 전환 상태 sheet, 영업 화면 3개 sheet, DB 의 영업 표는 그대로');
  chk(st.t.app_audit_log.some(x=>x.action==='영업 데이터 전환 해제'),'관리 기록에 전환 해제 기록');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):'')); await t.close();
  // 확정이 거절될 때: DB 가 반환한 사유를 그대로 표시
  st=newState(); t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page; p.on('dialog',d=>d.accept());
  await p.click('#mgPrev'); await wait(p,()=>document.getElementById('mgPrev').textContent==='미리보기 다시 실행');
  await p.click('#mgRun'); await wait(p,()=>!!document.getElementById('mgCmpBox')&&document.getElementById('mgRun').textContent==='이전 실행');
  st.t.sales_history.pop();   // 대조한 뒤에 DB 가 바뀐 상황
  await p.click('#mgFix'); await p.fill('#mgFixGoWord','전환'); await p.click('#mgFixGo'); await wait(p,()=>document.getElementById('mgFixGoWhy').textContent.includes('확정하지 못했습니다'));
  chk((await txt(p,'#mgFixGoWhy')).includes('대조한 뒤에 DB 의 내용이 바뀌었습니다')&&set2(st,'sales_source')==='sheet'&&(await txt(p,'#mgFixGo'))==='확정','확정 거절: 사유를 그대로 표시, 전환되지 않음, 버튼 복귀');
  await t.close();
  // 휴대폰 390px(전환 후)
  st=newState(); t=await open('settings.html',sh,{sbState:st,cutover:true,wait:3000,viewport:{width:390,height:800}}); p=t.page;
  sp=await shape(); const und=await p.evaluate(()=>{ const b=document.getElementById('mgUndo').getBoundingClientRect(), w=document.getElementById('mgUndoWhy').getBoundingClientRect(); return w.top>=b.bottom-1&&b.width>300; });
  chk(!sp.overflow&&!sp.clip&&und,'AT-UI-01 휴대폰(전환 후): 가로 스크롤 없음, 「전환 해제」 사유는 버튼 바로 아래');
  await p.click('#mgUndo'); const bx=await p.evaluate(()=>{ const r=document.getElementById('mgUndoBox').getBoundingClientRect(); return r.right<=window.innerWidth+1&&document.documentElement.scrollWidth<=window.innerWidth+1; });
  chk(bx,'휴대폰: 해제 확인 상자가 화면 폭 안에 들어옴'); await p.locator('#mgCard').scrollIntoViewIfNeeded(); await p.screenshot({path:'/tmp/mg_mobile_cut.png',fullPage:true});
  await t.close();

  console.log(fail?'SOME FAILED':'ALL OK'); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
