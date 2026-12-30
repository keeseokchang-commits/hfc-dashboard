// tests/pw_migrate_fin.js — 설정 화면 「자금 데이터 이전」 카드 (Phase 4 설계서 §6, 4-A / v4.7.0, AT-FM-01~03, AT-UI-01)
// 사용자가 조작하는 순서(미리보기 → 묶음 펼치기 → 시트 수정 → 미리보기 다시 실행 → 이전 실행 → 대조 → 새로 고침)를 그대로 따라간다.
// DB 함수 fin_migrate_* 는 간이 모의다(tests/_sb_mock.js). 실제 SQL 과 형식 변환은 tests/db_fin.mjs 가 PostgreSQL 엔진에서 확인한다.
// 구글 시트 모의는 실제 응답을 흉내 낸다(tests/_pw_helpers.js): 여러 범위 읽기, 시트 크기, 시트 크기 밖 조회 거절.
const {open}=require('./_pw_helpers'); const {newState}=require('./_sb_mock'); const F=require('./_fin_fixture'); const S=require('../js/schema.js');
let fail=0; const chk=(c,m,x)=>{ console.log((c?'ok   ':'FAIL ')+m+(c||x===undefined?'':' — '+String(x).slice(0,400))); if(!c) fail++; };
const txt=(p,sel)=>p.locator(sel).textContent();
const idx=(k,h)=>S.HEADERS[k].indexOf(h);
const setCell=(d,k,rowNo,h,v)=>{ const r=d[k][rowNo-1]; while(r.length<=idx(k,h)) r.push(''); r[idx(k,h)]=v; };
const steps=p=>p.locator('#fmBody .mg-step').evaluateAll(e=>e.map(x=>x.className.replace('mg-step ','')+':'+x.querySelector('.mg-step-st').textContent));
const grp=(p,i)=>p.evaluate(i=>{ const tr=document.querySelector('#fmBody tr.hm-grp[data-grp="'+i+'"]'); return tr?[...tr.children].map(td=>td.textContent.trim()):[]; },i);
const sub=(p,k)=>p.evaluate(k=>{ const tr=document.querySelector('#fmBody tr.hm-sub[data-key="'+k+'"]'); return tr?[...tr.children].map(td=>td.textContent.trim()):null; },k);
const keep=(p,k)=>p.evaluate(k=>{ const e=document.querySelector('#fmKeep .fm-keep-row[data-keep="'+k+'"]'); return e?e.textContent.trim():null; },k);
const wait=(p,fn,arg)=>p.waitForFunction(fn,arg,{timeout:20000});
const set2=(st,k)=>st.t.app_setting.find(x=>x.setting_key===k).setting_value;
const finCalls=st=>st.calls.filter(c=>c.p.includes('/rpc/fin_migrate_')).map(c=>c.p.split('/').pop());
const near=(p,a,b)=>p.evaluate(([a,b])=>{ const x=document.getElementById(a).getBoundingClientRect(), y=document.getElementById(b).getBoundingClientRect(); return Math.abs((x.top+x.bottom)/2-(y.top+y.bottom)/2)<24&&y.left>=x.right-2; },[a,b]);
const state=()=>{ const st=newState(); st.t.sales_project=F.PROJECTS.map(id=>({project_id:id,project_name:id})); return st; };
const FIN_TABLES=['fin_revenue','fin_cost','fin_milestone','fin_payout','fin_project_change','fin_fixed_cost','fin_vat','fin_bank_txn','fin_cash_est','fin_dash','fin_setting'];
(async()=>{
  // ── 1. 처음 상태 ──
  let d=F.make(); setCell(d,'S04',2,'tax_invoice_amt','1100만');   // 형식 불일치 1건
  let sh=F.byTab(d), st=state(); let t=await open('settings.html',sh,{sbState:st,wait:3000}); let p=t.page;
  let confirms=[]; p.on('dialog',x=>{ confirms.push(x.message()); x.accept(); });
  chk((await txt(p,'#fmBadge'))==='전환 전 · 연습 단계','상태 표시: 전환 전 · 연습 단계');
  let s=await steps(p); chk(s[0]==='next:1단계 · 다음 할 일'&&s[1]==='wait:2단계 · 대기'&&s[2]==='wait:3단계 · 대기'&&s[3]==='wait:4단계 · 대기','단계 줄: 다음 할 일 = 미리보기, 4단계는 대기');
  chk(!(await p.locator('#fmPrev').isDisabled())&&await p.locator('#fmRun').isDisabled()&&await p.locator('#fmCmp').isDisabled()&&await p.locator('#fmFix').isDisabled(),'미리보기만 켜짐');
  chk((await txt(p,'#fmRunWhy')).includes('미리보기를 먼저')&&(await txt(p,'#fmCmpWhy')).includes('이전을 실행한 뒤')&&(await txt(p,'#fmFixWhy')).includes('「이전 실행」을 먼저'),'꺼진 버튼의 사유를 버튼 옆에 표시');
  chk(await near(p,'fmRun','fmRunWhy')&&await near(p,'fmCmp','fmCmpWhy')&&await near(p,'fmFix','fmFixWhy'),'사유가 각 버튼과 같은 줄, 버튼 오른쪽에 있음');
  chk((await grp(p,0)).join('|')==='▸ 매출 · 매입 · 마일스톤 (3)|-|-|-|-'&&await p.locator('#fmBody tr.hm-grp').count()===6,'묶음 6줄, 미리보기 전에는 값 없음');
  chk((await p.locator('#fmBody tr.hm-grp').evaluateAll(e=>e.map(x=>x.children[0].textContent.trim().replace(/^▸ /,'')))).join('|')==='매출 · 매입 · 마일스톤 (3)|지급 스케줄 · 프로젝트 변경 건 (2)|고정비 · 부가세 (2)|통장 거래 (1)|추정 자금수지 · 정합도 (2)|자금 코드 · 설정값 (1)','묶음 이름 6개(승인된 그림과 같음)');
  chk(await p.locator('#mgCard').count()===1&&await p.locator('#hmCard').count()===1&&(await txt(p,'#hmBadge')).length>0,'기존 「영업 데이터 이전」 · 「인력 데이터 이전」 카드는 그대로 있음');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):''));

  // ── 2. 미리보기: 수정이 필요한 값과 그대로 이전하는 항목 ──
  await p.click('#fmPrev'); await wait(p,()=>!!document.getElementById('fmIssues'));
  chk((await grp(p,0)).join('|')==='▸ 매출 · 매입 · 마일스톤 (3)|8|7|-|형식 불일치 1건','AT-FM-01 묶음 줄: 형식 불일치 행은 이전 대상에서 빠짐(8 → 7), DB 행 수 없음');
  chk((await grp(p,1)).join('|')==='▸ 지급 스케줄 · 프로젝트 변경 건 (2)|5|5|-|정상'&&(await grp(p,2)).join('|')==='▸ 고정비 · 부가세 (2)|6|6|-|정상'&&(await grp(p,3)).join('|')==='▸ 통장 거래 (1)|4|4|-|정상','묶음 줄: 지급 스케줄 · 고정비 · 통장 거래');
  chk((await grp(p,4)).join('|')==='▸ 추정 자금수지 · 정합도 (2)|5|5|-|정상'&&(await grp(p,5)).join('|')==='▸ 자금 코드 · 설정값 (1)|17|17|-|정상','묶음 줄: 추정 자금수지 · 자금 코드와 설정값(이미 옮긴 줄 제외 17줄)');
  chk(await sub(p,'S04')===null,'묶음을 펼치기 전에는 시트별 줄이 없음');
  await p.click('#fmBody tr.hm-grp[data-grp="0"] .hm-tgl');
  chk((await sub(p,'S04')).join('|')==='매출|4|3|-|형식 불일치 1건번호가 비어 건너뛴 행 1건'&&(await sub(p,'S05')).join('|')==='매입|3|3|-|정상'&&(await sub(p,'S17')).join('|')==='마일스톤|1|1|-|정상'&&await p.locator('#fmBody tr.hm-sub').count()===3,'묶음을 선택하면 시트별 줄이 펼쳐짐(시트 행 수 · 이전 대상 · 점검)');
  await p.click('#fmBody tr.hm-grp[data-grp="5"] .hm-tgl');
  chk((await sub(p,'SET'))[4].includes('이미 DB 에 있는 인력 코드 · 계산 설정 · 인력 설정값 4줄 제외')&&(await sub(p,'SET'))[4].includes('항목 키가 비어 건너뛴 줄 1건'),'자금 코드 · 설정값: 제외한 줄과 건너뛴 줄을 알림');
  let iss=await txt(p,'#fmIssues');
  chk(iss.includes('시트에서 수정이 필요한 값 1건')&&iss.includes('매출 2행')&&iss.includes('tax_invoice_amt')&&iss.includes('「1100만」')&&iss.includes('숫자(소수점 없이)'),'수정 목록: 시트 · 행 · 열 · 값과 입력 방법');
  chk((await txt(p,'#fmKeep')).includes('그대로 이전하는 항목 6건')&&(await keep(p,'orphan'))==='프로젝트가 없는 행 2건'&&(await keep(p,'ghost'))==='통장 거래가 없는 대사 연결 1건'&&(await keep(p,'dup'))==='맞지 않게 중복 연결된 통장 거래 0건'&&(await keep(p,'nocode')).startsWith('코드가 없는 이름')&&(await keep(p,'nocode')).endsWith('2건')&&(await keep(p,'badcode'))==='설정에 없는 코드 1건','AT-FM-01 그대로 이전하는 항목: 프로젝트 없는 행 2 · 유령 대사 1 · 중복 연결 0(합산 매칭은 정상) · 코드 없는 이름 2 · 설정에 없는 코드 1');
  { const k=await txt(p,'#fmKeep'); chk(k.includes('매출 5행 · REV-2026-004 · 프로젝트 PRJ-2026-999 없음')&&k.includes('통장 거래 TXN-20261031-009 없음')&&k.includes('「보험료」에 코드 없음')&&k.includes('FX-099')&&k.includes('값을 바꾸지 않고 그대로 이전합니다'),'그대로 이전하는 항목: 시트 · 행 · 번호와 처리 안내'); }
  s=await steps(p); chk(s[0]==='done:1단계 · 완료'&&s[1]==='warn:2단계 · 시트 수정 필요','단계 줄: 미리보기 완료, 이전 실행은 시트 수정 필요');
  chk(await p.locator('#fmRun').isDisabled()&&(await txt(p,'#fmRunWhy')).includes('수정이 필요한 값 1건'),'「이전 실행」 꺼짐, 사유를 버튼 옆에 표시');
  chk(await txt(p,'#fmPrev')==='미리보기 다시 실행','미리보기 버튼이 「미리보기 다시 실행」으로 표시');
  chk(finCalls(st).length===0&&FIN_TABLES.every(x=>st.t[x].length===0)&&Object.keys(t.writes).length===0,'미리보기는 DB 와 시트를 변경하지 않음');
  { const gcalls=t.sheetCalls.map(u=>decodeURIComponent(u)), bg=gcalls.filter(u=>u.includes('values:batchGet'));
    chk(bg.length===2&&gcalls.filter(u=>/\?fields=/.test(u)).length===1&&bg[0].split('ranges=').length-1===11&&!bg[0].includes('S08_CASHFLOW_ACT'),'구글 호출 3회: 값(11개 범위 — 월 실적 시트는 읽지 않음) + 시트 크기 + 한도 아래 구간');
    const starts=bg[1].split('ranges=').slice(1).map(x=>parseInt(x.match(/!A(\d+):A(\d+)/)[1],10));
    chk(starts.length>0&&starts.every(a=>a<=1000),'한도 아래 구간은 시트 크기(1,000행) 안에서만 조회 — 한도가 시트 크기 이상인 시트는 조회하지 않음'); }

  // ── 3. 시트 수정 → 미리보기 다시 실행 → 이전 실행 ──
  setCell(d,'S04',2,'tax_invoice_amt','11,000,000'); await p.click('#fmPrev'); await wait(p,()=>!document.getElementById('fmIssues')&&!document.getElementById('fmRun').disabled);
  s=await steps(p); chk(s[1]==='next:2단계 · 실행 가능','시트를 고친 뒤: 이전 실행 가능');
  chk(await p.locator('#fmBody tr.hm-sub').count()===4&&!!(await txt(p,'#fmKeep')),'미리보기를 다시 실행해도 펼친 묶음은 그대로, 그대로 이전하는 항목이 있어도 실행 가능');
  await p.click('#fmRun'); await wait(p,()=>!!document.getElementById('fmCmpBox')&&!document.getElementById('fmRun').querySelector('.spinner'));
  chk(confirms.length===1&&confirms[0].includes('자금 표 11개를 비우고')&&confirms[0].includes('시트는 변경하지 않습니다'),'실행 전 확인 창: 무엇이 바뀌는지 표시');
  chk(JSON.stringify(FIN_TABLES.map(x=>st.t[x].length))===JSON.stringify([4,3,1,4,1,4,2,4,3,2,17]),'AT-FM-02 이전 실행: DB 표 11개에 시트의 행 수만큼 기록');
  { const c=finCalls(st); chk(c[0]==='fin_migrate_begin'&&c[c.length-1]==='fin_migrate_end'&&c.filter(x=>x==='fin_migrate_put').length===11,'DB 함수 호출 순서: 시작 → 표별 기록 11회 → 끝'); }
  chk(st.t.fin_dash.find(x=>x.year_month==='2026-12').act_balance===null&&st.t.fin_revenue.find(x=>x.revenue_id==='REV-2026-001').tax_invoice_amt===11000000,'빈 금액은 null, 쉼표가 든 금액은 숫자로 기록');
  s=await steps(p); chk(s[1].startsWith('done:2단계 · 완료')&&s[2]==='done:3단계 · 전부 일치'&&s[3]==='next:4단계 · 다음 할 일','단계 줄: 이전 완료, 대조 전부 일치, 다음 할 일 = 전환 확정');
  { const b=await txt(p,'#fmCmpBox'); chk((b.match(/일치/g)||[]).length>=3&&!b.includes('차이')&&b.includes('업무 합계(매출 · 매입 · 고정비 · 통장 거래 · 지급 스케줄 · 부가세)')&&b.includes('대표'),'AT-FM-02 대조 결과: 행 수 · 모든 행의 모든 열 · 업무 합계 전부 일치, 실행자 표시'); }
  chk((await grp(p,0)).join('|')==='▾ 매출 · 매입 · 마일스톤 (3)|8|8|8|정상'&&(await grp(p,5))[3]==='17'&&(await sub(p,'S04'))[3]==='4','이전 뒤: DB 행 수를 이전 대상과 나란히 표시');
  chk(!(await p.locator('#fmFix').isDisabled())&&(await txt(p,'#fmFixWhy')).includes('「이전 실행」은 잠깁니다')&&(await txt(p,'#fmBadge'))==='전환 전 · 확정 대기','대조가 전부 일치하면 「전환 확정」 켜짐, 상태는 확정 대기(v4.8.0)');
  chk(set2(st,'fin_source')==='sheet'&&JSON.parse(set2(st,'fin_compare_last')).ok===true&&JSON.parse(set2(st,'fin_migrate_last')).counts.S04===4,'전환 상태는 sheet 그대로, 이전 · 대조 결과를 저장');
  chk(st.t.app_audit_log.some(x=>x.action==='자금 데이터 이전')&&Object.keys(t.writes).length===0,'이전 실행을 관리 기록에 남김, 시트는 변경하지 않음');
  // 다시 실행해도 같은 결과
  await p.click('#fmRun'); await wait(p,()=>!document.getElementById('fmRun').querySelector('.spinner')&&!!document.getElementById('fmCmpBox'));
  chk(JSON.stringify(FIN_TABLES.map(x=>st.t[x].length))===JSON.stringify([4,3,1,4,1,4,2,4,3,2,17])&&JSON.parse(set2(st,'fin_compare_last')).ok,'AT-FM-03 이전을 다시 실행해도 같은 결과');

  // ── 4. 새로 고침 뒤에도 결과 표시, DB 값이 달라지면 대조가 알려 줌 ──
  await p.reload(); await p.waitForTimeout(3000);
  s=await steps(p); chk(s[0]==='wait:1단계 · 다시 실행 가능'&&s[1].startsWith('done:2단계 · 완료')&&s[2]==='done:3단계 · 전부 일치','새로 고침 뒤: 마지막 이전 · 대조 결과를 표시');
  chk((await grp(p,0)).join('|')==='▸ 매출 · 매입 · 마일스톤 (3)|-|-|8|-'&&!(await p.locator('#fmCmp').isDisabled())&&await p.locator('#fmRun').isDisabled(),'새로 고침 뒤: DB 행 수 표시, 대조는 바로 실행 가능, 이전 실행은 미리보기 뒤');
  st.t.fin_revenue.find(x=>x.revenue_id==='REV-2026-003').tax_invoice_amt=11000001; st.t.fin_dash.find(x=>x.year_month==='2026-12').act_balance=0;
  await p.click('#fmCmp'); await wait(p,()=>!!document.getElementById('fmDiffs'));
  { const b=await txt(p,'#fmCmpBox'); chk(b.includes('차이 2건')&&b.includes('매출 · REV-2026-003 · tax_invoice_amt — 시트 「11000000」 / DB 「11000001」')&&b.includes('추정 대비 실적 · 2026-12 · act_balance — 시트 「」 / DB 「0」')&&b.includes('매출 공급가액 합계 — 시트 38,000,000 / DB 38,000,001'),'AT-FM-02 값이 다르면 표 · 번호 · 열 · 양쪽 값과 업무 합계의 차이를 표시(빈 값 → 0 포함)'); }
  s=await steps(p); chk(s[2]==='warn:3단계 · 차이 있음'&&JSON.parse(set2(st,'fin_compare_last')).ok===false,'단계 줄: 차이 있음, 결과 저장');
  await t.close();

  // ── 5. 실행 중 실패 ──
  st=state(); st.fmFail={fn:'fin_migrate_put',message:'canceling statement due to statement timeout'}; d=F.make(); sh=F.byTab(d);
  t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page; p.on('dialog',x=>x.accept());
  await p.click('#fmPrev'); await wait(p,()=>!document.getElementById('fmRun').disabled); await p.click('#fmRun'); await wait(p,()=>!!document.getElementById('fmErr'));
  chk((await txt(p,'#fmErr')).includes('실행하지 못했습니다. 사유: canceling statement due to statement timeout')&&set2(st,'fin_migrate_last')===''&&await p.locator('#fmCmp').isDisabled(),'이전 중 실패: 실제 사유를 그대로 표시, 「이전 완료」가 아니므로 대조를 쓸 수 없음');
  st.fmFail=null; await p.click('#fmRun'); await wait(p,()=>!!document.getElementById('fmCmpBox')&&!document.getElementById('fmErr'));
  chk(JSON.parse(set2(st,'fin_compare_last')).ok===true,'다시 실행하면 정상 완료(오류 표시 사라짐)');
  await t.close();

  // ── 6. 시트를 읽지 못함 / 읽기 한도 초과 / 프로젝트 번호를 읽지 못함 / 중복 연결 ──
  st=state(); t=await open('settings.html',sh,{sbState:st,wait:3000,batchFail:{status:403,message:'The caller does not have permission'}}); p=t.page;
  await p.click('#fmPrev'); await wait(p,()=>document.getElementById('fmBody').textContent.includes('시트를 읽지 못했습니다'));
  chk((await txt(p,'#fmBody')).includes('403')&&(await txt(p,'#fmBody')).includes('The caller does not have permission')&&await p.locator('#fmRun').isDisabled()&&(await txt(p,'#fmRunWhy')).includes('시트를 읽지 못했습니다'),'시트 읽기 실패: 구글이 알려 준 사유를 그대로 표시, 「이전 실행」 꺼짐');
  await t.close();
  d=F.make(); for(let i=0;i<300;i++) d.S06.push(['FIX-2027-'+String(i+1).padStart(3,'0'),'2027-01','추가',1000]);   // 고정비 읽기 한도(300행)를 넘김
  st=state(); t=await open('settings.html',F.byTab(d),{sbState:st,wait:3000}); p=t.page;
  await p.click('#fmPrev'); await wait(p,()=>!!document.getElementById('fmIssues'));
  chk((await txt(p,'#fmIssues')).includes('읽기 한도(300행)를 넘는 행이 있음')&&(await grp(p,2))[4].includes('읽기 한도 초과')&&await p.locator('#fmRun').isDisabled(),'AT-FM-01 읽기 한도를 넘는 행: 목록 표시, 「이전 실행」 꺼짐');
  await t.close();
  d=F.make(); setCell(d,'S06',3,'matched_txn_id','TXN-20261125-001');   // 같은 통장 거래가 고정비 계획 2건에 걸림
  st=newState(); st.t.sales_project=null;   // 프로젝트 표를 읽지 못하는 상태
  t=await open('settings.html',F.byTab(d),{sbState:st,wait:3000}); p=t.page;
  await p.click('#fmPrev'); await wait(p,()=>!!document.getElementById('fmKeep'));
  chk((await keep(p,'dup')).startsWith('맞지 않게 중복 연결된 통장 거래 1건')&&(await txt(p,'#fmKeep')).includes('고정비 계획 2건에 걸림'),'맞지 않게 중복 연결된 통장 거래: 「데이터 점검」과 같은 판정으로 목록 표시');
  chk(!(await p.locator('#fmRun').isDisabled()),'중복 연결이 있어도 이전은 그대로 실행 가능(값을 바꾸지 않음)');
  await t.close();

  // ── 7. DB 준비 전(db/010 미실행) ──
  st=state(); st.t.app_setting=st.t.app_setting.filter(x=>!x.setting_key.startsWith('fin_'));
  t=await open('settings.html',sh,{sbState:st,wait:3000}); p=t.page;
  chk((await txt(p,'#fmBadge'))==='확인 필요'&&(await txt(p,'#fmBody')).includes('db/010_fin.sql')&&await p.locator('#fmPrev').isDisabled()&&(await txt(p,'#fmRunWhy')).includes('db/010_fin.sql'),'DB 준비 전: 실행할 SQL 파일을 알리고 버튼을 끔');
  chk((await txt(p,'#hmBadge'))!=='확인 필요'&&(await txt(p,'#mgBadge'))!=='확인 필요'&&t.errs.length===0,'DB 준비 전에도 다른 카드와 화면은 정상');
  // ── v4.8.0 전환 확정 · 해제(사용자가 누르는 순서 그대로: 미리보기 → 이전 실행(대조 자동) → 전환 확정) ──
  await t.close(); d=F.make(); st=state(); t=await open('settings.html',F.byTab(d),{sbState:st,wait:3000}); p=t.page; p.on('dialog',x=>x.accept());
  await p.click('#fmPrev'); await wait(p,()=>!document.getElementById('fmRun').disabled);
  await p.click('#fmRun'); await wait(p,()=>!!document.getElementById('fmCmpBox')&&!document.getElementById('fmRun').querySelector('.spinner')&&!document.getElementById('fmFix').disabled);
  await p.click('#fmFix'); await wait(p,()=>!!document.getElementById('fmFixGo'));
  { const fb=await txt(p,'#fmFixBox'); chk(fb.includes('전환을 확정합니다')&&fb.includes('「이전 실행」은 잠깁니다')&&fb.includes('구글 시트는 변경하지 않습니다')&&fb.includes('구글 로그인을 요청하지 않습니다')&&fb.includes('통장 거래 4'),'전환 확정 상자: 표별 건수와 바뀌는 내용을 안내',fb.slice(0,200)); }
  chk(await p.locator('#fmFixGo').isDisabled()&&(await txt(p,'#fmFixGoWhy')).includes('확인 문구를 입력'),'확인 문구를 입력하기 전에는 실행 버튼 꺼짐(사유 표시)');
  await p.fill('#fmFixGoWord','확정'); chk(await p.locator('#fmFixGo').isDisabled(),'다른 문구로는 실행할 수 없음');
  await p.screenshot({path:'/tmp/fm_fix_box.png',fullPage:false});
  await p.fill('#fmFixGoWord','전환'); await p.click('#fmFixGo'); await wait(p,()=>document.getElementById('fmUndoRow').style.display!=='none');
  chk(set2(st,'fin_source')==='db'&&!!JSON.parse(set2(st,'fin_cutover_last')).at,'AT-FM-03 전환 확정: 전환 상태 = db, 확정 일시 기록');
  chk(['cashflow','fixed','payout','vat','report','input','change','dash'].every(c=>st.t.app_screen.find(x=>x.screen_code===c).data_source==='db'),'전환 확정: 화면 8개(자금 7개 + 대시보드)의 자료 위치 = db');
  chk(st.t.app_audit_log.some(x=>x.action==='자금 데이터 전환 확정'),'전환 확정이 관리 기록에 남음');
  s=await steps(p); chk(s[3].startsWith('done:4단계 · 완료')&&(await txt(p,'#fmBadge')).startsWith('전환 완료'),'단계 줄 · 상태 표시: 전환 완료',s.join(' / '));
  chk(await p.locator('#fmRun').isDisabled()&&(await txt(p,'#fmRunWhy')).includes('전환이 확정되어 잠겼습니다')&&await p.locator('#fmPrev').isDisabled()&&await p.locator('#fmCmp').isDisabled()&&await p.locator('#fmFix').isDisabled()&&(await txt(p,'#fmFixWhy')).includes('전환이 확정되어 있습니다'),'AT-FM-03 확정 뒤 「이전 실행」 잠김 — 꺼진 버튼마다 사유 표시');
  chk(t.errs.length===0,'전환 확정 뒤 설정 화면 오류 없음',t.errs.join(' | '));
  // 전환 뒤 설정 화면: 코드 · 설정값을 DB 에서 읽고 DB 에 저장한다
  { const calls0=t.sheetCalls.length; await p.reload(); await p.waitForTimeout(3500);
    const vals=await p.evaluate(()=>[...document.querySelectorAll('main input')].map(i=>i.value)); const s10Calls=t.sheetCalls.slice(calls0).filter(u=>decodeURIComponent(u).includes('S10_SETTINGS'));
    chk(vals.includes('매출입금')&&vals.includes('임대료')&&s10Calls.length===0,'전환 뒤 설정 화면: 거래 유형 · 고정비 항목 코드를 DB 에서 읽어 표시(설정 시트를 읽지 않음)',s10Calls.join(' | ')||vals.slice(0,20).join());
    // 코드 이름을 바꿔 「코드 전체 저장」 → DB(fin_setting)에 저장되고 구글 시트에는 쓰지 않는다
    const w0=Object.keys(t.writes).length, inp=p.locator('main input').filter({hasText:''}); const idx=vals.indexOf('임대료');
    await p.locator('main input').nth(idx).fill('임차료'); await p.locator('main input').nth(idx).dispatchEvent('change'); await p.locator('main input').nth(idx).dispatchEvent('input');
    const btn=p.locator('button',{hasText:'코드 전체 저장'}).first(); if(await btn.count()){ await btn.click(); await p.waitForTimeout(2500); }
    const row=st.t.fin_setting.find(x=>x.code_id==='FX-001');
    chk(!!row&&row.setting_key==='임차료'&&row.sid==='fixed_item/임차료','전환 뒤 코드 저장: 바꾼 이름이 DB(fin_setting)에 저장',JSON.stringify(row)+' / '+(await txt(p,'#toast')));
    chk(t.sheetCalls.slice(calls0).every(u=>!/:clear|valueInputOption/.test(u)),'전환 뒤 코드 저장: 구글 시트에 기록하지 않음');
    chk(t.errs.length===0,'전환 뒤 설정 화면 오류 없음',t.errs.join(' | '));
    chk((await txt(p,'#fmBadge')).startsWith('전환 완료'),'전환 뒤 설정 화면을 다시 열어도 전환 완료 표시'); }
  // 전환 해제
  await p.click('#fmUndo'); await wait(p,()=>!!document.getElementById('fmUndoGo'));
  chk((await txt(p,'#fmUndoBox')).includes('다시 입력해야 합니다')&&await p.locator('#fmUndoGo').isDisabled(),'전환 해제 상자: 전환 뒤 입력분이 시트에 없음을 안내, 확인 문구 전에는 꺼짐');
  await p.fill('#fmUndoGoWord','해제'); await p.click('#fmUndoGo'); await wait(p,()=>document.getElementById('fmUndoRow').style.display==='none');
  chk(set2(st,'fin_source')==='sheet'&&st.t.app_screen.find(x=>x.screen_code==='cashflow').data_source==='sheet'&&st.t.app_audit_log.some(x=>x.action==='자금 데이터 전환 해제')&&st.t.fin_revenue.length===4,'전환 해제: 전환 상태 · 화면 자료 위치 복귀, DB 의 자금 표는 그대로, 관리 기록');
  await t.close();

  // ── 8. 휴대폰 폭 ──
  d=F.make(); setCell(d,'S04',2,'tax_invoice_amt','1100만'); st=state(); t=await open('settings.html',F.byTab(d),{sbState:st,wait:3000,viewport:{width:390,height:844}}); p=t.page;
  await p.click('#fmPrev'); await wait(p,()=>!!document.getElementById('fmIssues')); await p.click('#fmBody tr.hm-grp[data-grp="0"] .hm-tgl');
  chk(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'AT-UI-01 휴대폰(390px): 가로 스크롤 없음');
  chk(await p.evaluate(()=>{ const c=document.getElementById('fmCard').getBoundingClientRect(); return [...document.querySelectorAll('#fmCard *')].every(e=>{ const r=e.getBoundingClientRect(); return r.width===0||r.right<=c.right+1; }); }),'휴대폰: 카드 안의 요소가 카드 밖으로 나가지 않음');
  chk(await p.evaluate(()=>{ const b=document.getElementById('fmRun').getBoundingClientRect(), w=document.getElementById('fmRunWhy').getBoundingClientRect(); return w.top>=b.top-2&&w.top-b.bottom<40; }),'휴대폰: 꺼진 사유는 버튼 바로 옆 또는 바로 아래');
  await t.close();

  console.log(fail?`\n${fail} FAILED`:'\nALL OK'); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
