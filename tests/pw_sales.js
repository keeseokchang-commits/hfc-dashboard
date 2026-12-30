// tests/pw_sales.js — 영업 화면 3개(사업기회 · 견적 · 프로젝트)의 DB 전환과 권한 실효 (Phase 2 설계서 §5, 2-B / v4.4.0, AT-SD-01·03·04·05·06·07, AT-UI-01)
// 사용자가 조작하는 순서(목록 → 양식 입력 → 저장 → 결과 확인)를 그대로 따라간다. 데이터가 있는 상태와 없는 상태를 모두 본다.
// DB 저장 함수는 간이 모의다(tests/_sb_mock.js salesRpc). 실제 SQL 은 tests/db_sales.mjs · db_cutover.mjs 가 PostgreSQL 엔진에서 확인한다.
const {open}=require('./_pw_helpers'); const {newState,UID}=require('./_sb_mock');
const vm=require('vm'),fs=require('fs'),path=require('path');
const sc={}; vm.createContext(sc); vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/schema.js'),'utf8')+';this.HEADERS=HEADERS;',sc); const H=sc.HEADERS;
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const txt=(p,sel)=>p.locator(sel).textContent();
const wait=(p,fn,arg)=>p.waitForFunction(fn,arg,{timeout:15000});
const YEAR=new Date(Date.now()+9*3600*1000).toISOString().slice(0,4);
const REV=['revenue_id','project_id','year_month','tax_invoice_amt','cash_recv_amt','cash_recv_date','is_received','memo','vat_amt','invoice_plan_date','invoice_date','matched_txn_id','recv_actual_date'];
const sheets=()=>({
  S10_SETTINGS:[['setting_key','setting_value','category','description','updated_at'],['cut_unit','1000','hr_setting','','']],
  S01_PIPELINE:[H.S01,['PL-2026-001','A사 차세대','A사','A사','100','56000000','2026-11-16','2027-03-15','익월말','수주','','2026-10-01','인력공급'],
    ['PL-2026-002','B사 운영','B사','','30','','','','','기회','','2026-10-05','인력공급'],
    ['PL-2026-003','C사 고도화','C사','','75','30000000','2027-01-01','2027-03-31','익월말','확정','','2026-10-07','인력공급']],
  S03_PROJECT:[H.S03,['PRJ-2026-001','A사 차세대','A사','A사','56000000','2026-11-16','2027-03-15','수주','익월말','PL-2026-001','']],
  S12_ESTIMATE:[H.S12,['EST-2026-001','PL-2026-001','인건비','홍길동','특급','SET-01','1','14000000','11000000','56000000','4','2026-11-16','2027-03-15','','2026-10-02'],['EST-2026-002','PL-2026-001','기타','출장비','','','1','500000','400000','500000','','','','','2026-10-02']],
  S14_HISTORY:[H.S14,['H-0001','2026-10-01 10:00','PL-2026-001','상태','확정','수주','','pipeline']],
  S11_GRADE_RATE:[H.S11,['SET-01','기본','특급','14000000','11000000','','Y','2026-07-22'],['SET-01','기본','고급','12000000','9500000','','Y','2026-07-22']],
  S04_REVENUE:[REV,['R1','PRJ-2026-001','2026-11','7000000','7700000','2026-12-31','Y','','700000','2026-11-30','2026-11-30','','2026-12-31'],['R2','PRJ-2026-001','2026-12','14000000','15400000','2027-01-31','','','1400000','2026-12-31','','','']],
  S05_COST:[['cost_id','project_id','year_month','amount','invoice_date','pay_actual_date'],['C1','PRJ-2026-001','2026-12','11000000','','']],
  S15_PAYOUT:[['payout_id','project_id','year_month','pay_type','person_name','est_item','gross_amt','withheld_amt','ins_emp_amt','employer_amt','net_amt','payment_date','est_status','date_edited','memo','matched_txn_id','pay_actual_date','updated_at']]});
// 경영지원(영업 보기) 계정을 사용할 수 있게 한다(모의의 lee03 은 기본이 사용 중지)
const withMgmt=st=>{ const u=st.t.app_user.find(x=>x.login_id==='lee03'); u.is_active=true; st.auth.find(x=>x.id===UID.off).banned=false; return st; };
const card=(p,id)=>p.locator('.opp-card',{hasText:id});
(async()=>{
  // ── 1. 관리자: 사업기회 목록을 DB 에서 읽는다(구글 로그인 없이) ──
  let st=newState(); let t=await open('pipeline.html',sheets(),{sbState:st,cutover:true,noTok:true,wait:3000}); let p=t.page;
  let dlg=[]; p.on('dialog',async d=>{ dlg.push(d.message()); if(d.type()==='prompt') await d.accept('시험 사유'); else await d.dismiss(); });
  chk(await p.locator('.opp-card').count()===3&&(await txt(p,'#oppList')).includes('A사 차세대'),'사업기회 3건을 DB 에서 읽어 표시');
  chk(t.sheetCalls.length===0&&await p.locator('#hfcAuth').count()===0,'구글 시트를 읽지 않고, 구글 로그인 창도 뜨지 않음');
  chk(!(await p.locator('#btnNewOpp').isDisabled())&&await p.locator('#btnNewOppWhy').count()===0,'관리자: 「새 기회 등록」 켜짐');
  // 등록: 양식 입력 → 저장
  await p.click('#btnNewOpp'); await p.fill('#f_name','D사 신규'); await p.fill('#f_client','D사'); await p.fill('#f_amount','12000000');
  await p.click('#f_save_btn'); await wait(p,()=>document.querySelectorAll('.opp-card').length===4);
  let d=st.t.sales_pipeline.find(x=>x.opportunity==='D사 신규');
  chk(!!d&&d.pipeline_id===`PL-${YEAR}-004`&&d.contract_amount===12000000&&d.status==='기회'&&d.updated_by==='대표','AT-SD-05 등록: 번호는 DB 가 발급(일련번호 이어서, 등록 연도), 변경자 기록');
  chk(!(await p.locator('#formModal.open').count())&&(await txt(p,'#oppList')).includes(`PL-${YEAR}-004`),'저장 후 양식이 닫히고 목록에 새 사업기회 표시');
  // 수정: 금액 변경 → 사유 입력 → 이력이 함께 저장
  const h0=st.t.sales_history.length;
  await card(p,'PL-2026-002').getByText('수정',{exact:true}).click(); await p.fill('#f_amount','20,000,000'); await p.click('#f_save_btn');
  await wait(p,()=>!document.querySelector('#formModal.open'));
  d=st.t.sales_pipeline.find(x=>x.pipeline_id==='PL-2026-002'); let hh=st.t.sales_history.slice(h0);
  chk(d.contract_amount===20000000&&hh.length===1&&hh[0].target==='계약금액'&&hh[0].new_value==='20000000'&&hh[0].reason==='시험 사유','AT-SD-03 수정: 사업기회와 변경 이력이 함께 저장(사유 포함)');
  chk(dlg.some(m=>m.includes('변경 사유')),'금액이 바뀌면 변경 사유를 묻는다');
  // 전환: 확정 → 수주 (프로젝트 생성)
  const pr0=st.t.sales_project.length; dlg=[];
  await card(p,'PL-2026-003').getByText('수주(으)로 전환 →').click(); await p.click('#f_save_btn'); await wait(p,()=>!document.querySelector('#formModal.open'));
  await p.waitForTimeout(600);
  d=st.t.sales_pipeline.find(x=>x.pipeline_id==='PL-2026-003'); const pj=st.t.sales_project.find(x=>x.pipeline_id==='PL-2026-003');
  chk(d.status==='수주'&&d.probability===100&&st.t.sales_project.length===pr0+1&&pj&&pj.project_id===`PRJ-${YEAR}-002`&&pj.status==='수주'&&pj.contract_amount===30000000,'AT-SD-03 수주 전환: 사업기회 상태 · 확도 100 · 연결 프로젝트 생성이 함께 저장');
  chk(st.t.sales_history.some(x=>x.pipeline_id==='PL-2026-003'&&x.target==='상태'&&x.new_value==='수주'),'수주 전환: 상태 변경 이력 추가');
  chk(dlg.some(m=>m.includes('청구 스케줄')),'관리자: 수주 전환 뒤 청구 스케줄 생성 안내');
  chk(Object.keys(t.writes).length===0,'사업기회 저장은 구글 시트에 기록하지 않음');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):''));

  // ── 2. 동시 수정: 양식을 연 뒤 다른 사용자가 먼저 저장 ──
  await card(p,'PL-2026-001').getByText('수정',{exact:true}).click(); await p.fill('#f_memo','내가 입력한 메모');
  const other=st.t.sales_pipeline.find(x=>x.pipeline_id==='PL-2026-001'); other.memo='김영업이 먼저 저장'; other.updated_at=new Date(Date.now()+5000).toISOString(); other.updated_by='김영업';
  await p.click('#f_save_btn'); await wait(p,()=>document.getElementById('f_err').style.display==='block');
  const er=await txt(p,'#f_err');
  chk(er.includes('다른 사용자가 먼저 저장했습니다')&&er.includes('변경자: 김영업')&&/일시: \d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(er)&&er.includes('입력한 값은 그대로'),'AT-SD-04 나중 저장 거절: 변경자 · 일시 표시');
  chk(await p.locator('#f_memo').inputValue()==='내가 입력한 메모'&&!!(await p.locator('#formModal.open').count()),'AT-SD-04 입력한 값을 양식에 그대로 유지');
  chk(await p.locator('#f_save_btn').isDisabled()&&(await txt(p,'#f_save_why')).includes('최신 내용을 확인한 뒤'),'거절 후 「저장하기」 꺼짐, 사유를 버튼 아래에 표시');
  chk(st.t.sales_pipeline.find(x=>x.pipeline_id==='PL-2026-001').memo==='김영업이 먼저 저장','먼저 저장한 내용이 덮어써지지 않음');
  await p.screenshot({path:'/tmp/pl_conflict.png'});
  await p.click('#f_latest'); await wait(p,()=>document.getElementById('f_memo').value==='김영업이 먼저 저장');
  chk(!(await p.locator('#f_save_btn').isDisabled())&&await p.locator('#f_err').isHidden(),'「최신 내용 보기」: 최신 값으로 양식을 다시 열고 저장 가능');
  await p.fill('#f_memo','확인 후 다시 저장'); await p.click('#f_save_btn'); await wait(p,()=>!document.querySelector('#formModal.open'));
  chk(st.t.sales_pipeline.find(x=>x.pipeline_id==='PL-2026-001').memo==='확인 후 다시 저장','최신 내용 확인 후 저장 성공');
  // 통신 오류 · 그 밖의 거절: DB 가 반환한 사유를 그대로
  st.rpcFail={sales_pipeline_save:'new row for relation "sales_pipeline" violates check constraint'};
  await card(p,'PL-2026-002').getByText('수정',{exact:true}).click(); await p.fill('#f_memo','x'); await p.click('#f_save_btn'); await wait(p,()=>document.getElementById('f_err').style.display==='block');
  chk((await txt(p,'#f_err')).includes('저장하지 못했습니다. 사유: new row for relation')&&!(await p.locator('#f_save_btn').isDisabled()),'그 밖의 거절: DB 가 반환한 사유를 그대로 표시, 다시 저장 가능');
  st.rpcFail=null; await t.close();

  // ── 3. 관리자의 포기 · 실주: 미발행 청구 일정을 바로 정리(시트) ──
  st=newState(); t=await open('pipeline.html',sheets(),{sbState:st,cutover:true,wait:3000}); p=t.page; dlg=[];
  let ans=['2','경쟁 실패']; p.on('dialog',async d=>{ dlg.push(d.message()); if(d.type()==='prompt') await d.accept(ans.shift()||''); else await d.accept(); });
  await card(p,'PL-2026-001').getByText('포기/실주').click(); await wait(p,()=>[...document.querySelectorAll('.opp-card')].some(c=>c.textContent.includes('PL-2026-001')&&c.textContent.includes('실주')));
  await p.waitForTimeout(3000);   // v4.8.0: 청구 일정을 DB 에서 읽어 정리한다
  chk(st.t.sales_pipeline.find(x=>x.pipeline_id==='PL-2026-001').status==='실주'&&st.t.sales_project.find(x=>x.project_id==='PRJ-2026-001').status==='실주','관리자 실주 전환: 사업기회 · 연결 프로젝트 상태 동기화');
  chk(st.t.sales_history.some(x=>x.target==='연결 프로젝트 상태'&&x.new_value==='실주')&&st.t.sales_history.some(x=>x.target==='상태'&&x.old_value==='수주'&&x.new_value==='실주'&&x.reason==='경쟁 실패'),'실주 전환: 상태 · 연결 프로젝트 상태 이력');
  chk(dlg.some(m=>m.includes('미발행 매출 1건')&&m.includes('미수취 매입 1건')),'관리자: 미발행 매출 · 미수취 매입 건수를 확인 창으로 안내');
  chk(t.writes.S04_REVENUE&&t.writes.S04_REVENUE.length===2&&t.writes.S04_REVENUE[1][0]==='R1'&&t.writes.S05_COST&&t.writes.S05_COST.length===1,'관리자: 미발행 · 미수취 일정만 삭제(입금 완료 건 R1 보존)');
  chk(st.t.sales_followup.length===0&&await p.locator('#plNotice').isHidden(),'관리자 전환은 대기 목록에 올리지 않음');
  chk(st.t.sales_history.some(x=>x.target==='청구 스케줄'&&x.new_value==='삭제'),'청구 스케줄 정리 이력');
  chk(!t.writes.S01_PIPELINE&&!t.writes.S03_PROJECT&&!t.writes.S14_HISTORY,'AT-SD-09 이전된 시트(S01 · S03 · S14)에는 기록하지 않음');
  await t.close();

  // ── 4. 영업 역할(보기·수정): 화면 이용, 포기 · 실주는 대기 목록 ──
  st=newState(); t=await open('pipeline.html',sheets(),{sbState:st,who:'sales',cutover:true,noTok:true,wait:3000}); p=t.page; dlg=[]; ans=['2','고객 예산 취소'];
  p.on('dialog',async d=>{ dlg.push(d.message()); if(d.type()==='prompt') await d.accept(ans.shift()||''); else await d.accept(); });
  chk(/pipeline\.html/.test(p.url())&&await p.locator('.opp-card').count()===3,'AT-SD-01 영업: 사업기회 화면 이용(다른 화면으로 이동하지 않음)');
  const menu=await p.locator('.side-nav').innerText();
  chk(menu.includes('사업기회')&&menu.includes('견적')&&menu.includes('프로젝트')&&!menu.includes('자금수지')&&!menu.includes('대시보드'),'AT-SD-01 영업: 메뉴에 영업 화면 3개 표시, 자금 · 대시보드는 비표시');
  chk(!(await p.locator('#btnNewOpp').isDisabled())&&!(await txt(p,'#oppList')).includes('청구 스케줄'),'영업: 등록 가능, 「청구 스케줄」 버튼은 표시하지 않음(세금계산서 화면 권한 없음)');
  await card(p,'PL-2026-001').getByText('포기/실주').click(); await wait(p,()=>document.getElementById('plNotice').style.display==='block');
  const fu=st.t.sales_followup;
  chk(fu.length===1&&fu[0].pipeline_id==='PL-2026-001'&&fu[0].to_status==='실주'&&fu[0].status==='대기'&&fu[0].requested_by==='홍길동','AT-SD-07 직원 실주 전환: 대기 목록 1건 등록(요청자 · 전환 상태)');
  chk((await txt(p,'#plNotice')).includes('실주(으)로 전환했습니다')&&(await txt(p,'#plNotice')).includes('대표 또는 자금 담당이 확인한 뒤 처리'),'AT-SD-07 직원 화면: 청구 일정 정리는 대표 또는 자금 담당이 확인한 뒤 처리된다는 안내(v4.8.0 결정 D3)');
  chk(t.sheetCalls.length===0&&Object.keys(t.writes).length===0&&!dlg.some(m=>m.includes('계획 스케줄을 삭제')),'AT-SD-07 직원은 구글 시트를 읽거나 쓰지 않음(청구 일정 그대로)');
  chk(st.t.sales_project.find(x=>x.project_id==='PRJ-2026-001').status==='실주','직원 전환: 연결 프로젝트 상태 동기화');
  // 수주 전환: 청구 스케줄 안내를 띄우지 않는다
  dlg=[]; await card(p,'PL-2026-003').getByText('수주(으)로 전환 →').click(); await p.click('#f_save_btn'); await wait(p,()=>!document.querySelector('#formModal.open')); await p.waitForTimeout(500);
  chk(st.t.sales_pipeline.find(x=>x.pipeline_id==='PL-2026-003').status==='수주'&&!dlg.some(m=>m.includes('청구 스케줄')),'영업: 수주 전환 가능, 청구 스케줄 생성 안내는 표시하지 않음');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):''));
  await p.screenshot({path:'/tmp/pl_sales.png',fullPage:true}); await t.close();

  // ── 5. 경영지원 역할(보기): 조회만 ──
  st=withMgmt(newState()); t=await open('pipeline.html',sheets(),{sbState:st,who:'off',cutover:true,noTok:true,wait:3000}); p=t.page;
  chk(/pipeline\.html/.test(p.url())&&await p.locator('.opp-card').count()===3,'AT-SD-01 경영지원: 사업기회 화면 조회');
  chk(await p.locator('#btnNewOpp').isDisabled()&&(await txt(p,'#btnNewOppWhy')).includes('보기 권한'),'AT-SD-01 경영지원: 「새 기회 등록」 꺼짐, 버튼 옆에 사유');
  const c1=card(p,'PL-2026-003');
  chk(await c1.getByText('수주(으)로 전환 →').isDisabled()&&await c1.getByText('포기/실주').isDisabled()&&(await c1.locator('.perm-why').textContent()).includes('보기 권한'),'경영지원: 상태 전환 · 포기/실주 꺼짐, 카드에 사유 1줄');
  const near=await p.evaluate(()=>{ const b=document.getElementById('btnNewOpp').getBoundingClientRect(), w=document.getElementById('btnNewOppWhy').getBoundingClientRect(); return Math.abs(w.top-b.top)<40&&w.left>=b.right-2&&w.left-b.right<40; });
  chk(near,'꺼진 버튼의 사유가 버튼 바로 옆에 있음');
  await c1.getByText('상세 보기').click();
  chk(await p.locator('#f_save_btn').isDisabled()&&(await txt(p,'#f_save_why')).includes('보기 권한')&&await p.locator('#f_name').inputValue()==='C사 고도화','경영지원: 상세 보기 가능, 「저장하기」 꺼짐과 사유');
  await p.screenshot({path:'/tmp/pl_view.png',fullPage:true});
  const rej=await p.evaluate(async()=>{ const r=await sb().rpc('sales_pipeline_save',{p_row:{pipeline_id:'',opportunity:'x',client:'x',status:'기회'},p_expected:null,p_hist:[]}); return r.error?dbErrText(r.error):'저장됨'; });
  chk(rej.startsWith('권한 없음')&&st.t.sales_pipeline.length===3,'AT-SD-02 경영지원: 저장 함수를 직접 호출해도 DB 가 거절(권한 없음으로 표시)');
  const sm=await (async()=>{ await p.setViewportSize({width:390,height:800}); await p.waitForTimeout(300); return p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1); })();
  chk(sm,'AT-UI-01 휴대폰 390px: 가로 스크롤 없음(보기 권한 사유 포함)'); await p.screenshot({path:'/tmp/pl_view_m.png',fullPage:true});
  await t.close();

  // ── 6. 인사 역할 · 전환 전 · 데이터 없음 ──
  st=newState(); t=await open('pipeline.html',sheets(),{sbState:st,who:'hr',cutover:true,noTok:true,wait:3000});
  chk(/guide\.html/.test(t.page.url()),'AT-SD-01 인사: 사업기회 주소를 직접 입력하면 업무 안내로 이동');
  chk(!(await t.page.locator('.side-nav').innerText()).includes('사업기회'),'AT-SD-01 인사: 메뉴에 영업 화면 비표시'); await t.close();
  st=newState(); t=await open('pipeline.html',sheets(),{sbState:st,cutover:false,noTok:true,wait:3000}); p=t.page;
  chk(await p.locator('#dbNotCut').count()===1&&(await txt(p,'#oppList')).includes('전환이 확정되지 않았습니다')&&t.sheetCalls.length===0,'전환 전(관리자): 조회를 멈추고 사유 표시(빈 화면 아님), 시트도 읽지 않음');
  await t.close();
  const empty=sheets(); ['S01_PIPELINE','S03_PROJECT','S12_ESTIMATE','S14_HISTORY'].forEach(k=>{ empty[k]=[empty[k][0]]; });
  st=newState(); t=await open('pipeline.html',empty,{sbState:st,cutover:true,noTok:true,wait:3000}); p=t.page;
  chk((await txt(p,'#oppList')).includes('사업기회가 없습니다')&&t.errs.length===0,'데이터 없음: 「해당 상태의 사업기회가 없습니다」, 오류 없음');
  await p.click('#btnNewOpp'); await p.fill('#f_name','첫 기회'); await p.fill('#f_client','가사'); await p.click('#f_save_btn'); await wait(p,()=>document.querySelectorAll('.opp-card').length===1);
  chk(st.t.sales_pipeline[0].pipeline_id===`PL-${YEAR}-001`,'데이터 없음에서 첫 등록: 번호 001'); await t.close();
  // 1,000행 상한: 나누어 읽어 모두 표시
  st=newState(); st.maxRows=2; t=await open('pipeline.html',sheets(),{sbState:st,cutover:true,noTok:true,wait:3000});
  chk(await t.page.locator('.opp-card').count()===3,'서버가 한 번에 돌려주는 행 수가 적게 설정되어 있어도(모의 2행) 전체 행 수만큼 이어 읽어 3건 모두 표시');
  await t.close();

  // ── 7. 견적: 관리자 저장(행 교체 · 새 번호 · 이력) ──
  st=newState(); t=await open('estimate.html?pid=PL-2026-001',sheets(),{sbState:st,cutover:true,noTok:true,wait:3500}); p=t.page; p.on('dialog',d=>d.accept());
  chk(t.sheetCalls.length===0&&await p.locator('#hfcAuth').count()===0,'견적: 구글 시트를 읽지 않음(계산 설정도 DB 에서)');
  chk(await p.locator('#laborList .item-card').count()===1&&await p.locator('#laborList .item-card input.fi').first().inputValue()==='홍길동','견적: 저장된 인건비 1명을 DB 에서 읽어 표시');
  const calcU=await p.evaluate(()=>CALC_OPT.cutUnit); chk(calcU===1000,'견적: 계산 설정(금액 절사 단위 1000)을 DB 값으로 적용');
  await p.locator('#laborList .item-card input.fi').first().fill('홍길동(수정)'); await p.click('#saveBtn');
  await wait(p,()=>document.getElementById('saveBtn').textContent==='견적 저장'&&!document.getElementById('saveBtn').disabled); await p.waitForTimeout(500);
  let es=st.t.sales_estimate.filter(x=>x.pipeline_id==='PL-2026-001').sort((a,b)=>a.estimate_id<b.estimate_id?-1:1);
  chk(es.length===2&&es[0].estimate_id===`EST-${YEAR}-003`&&es[1].estimate_id===`EST-${YEAR}-004`&&es[0].item_name==='홍길동(수정)'&&es[0].unit_price===14000000,'AT-SD-06 견적 저장: 그 사업기회의 견적 행을 새 번호로 교체');
  chk(!st.t.sales_estimate.some(x=>x.estimate_id==='EST-2026-001'),'AT-SD-06 이전 번호의 견적 행은 남지 않음');
  chk(Object.keys(t.writes).length===0,'견적 저장은 구글 시트에 기록하지 않음');
  await p.click('#saveBtn'); await wait(p,()=>document.getElementById('saveBtn').textContent==='견적 저장'&&!document.getElementById('saveBtn').disabled); await p.waitForTimeout(400);
  chk(await p.locator('#saveErr').isHidden()&&st.t.sales_estimate.filter(x=>x.pipeline_id==='PL-2026-001').length===2,'같은 화면에서 이어서 다시 저장 가능(읽은 시점을 저장 뒤 갱신)');
  await t.close();
  t=await open('estimate.html?pid=PL-2026-001',sheets(),{sbState:st,cutover:false,noTok:true,wait:3500}); p=t.page;
  chk(await p.locator('#laborList .item-card input.fi').first().inputValue()==='홍길동(수정)','AT-SD-06 저장 후 다시 열면 같은 값');
  // 동시 수정
  st.t.sales_estimate.filter(x=>x.pipeline_id==='PL-2026-001').forEach(x=>{ x.updated_at=new Date(Date.now()+9000).toISOString(); x.updated_by='김영업'; });
  await p.locator('#laborList .item-card input.fi').first().fill('내 입력'); await p.click('#saveBtn'); await wait(p,()=>document.getElementById('saveErr').style.display==='block');
  chk((await txt(p,'#saveErr')).includes('다른 사용자가 먼저 저장했습니다')&&(await txt(p,'#saveErr')).includes('김영업')&&await p.locator('#laborList .item-card input.fi').first().inputValue()==='내 입력'&&await p.locator('#saveBtn').isDisabled()&&(await txt(p,'#saveWhy')).includes('최신 내용을 확인한 뒤'),'AT-SD-04 견적 동시 수정: 나중 저장 거절, 입력 값 유지, 저장 버튼 꺼짐과 사유');
  await p.screenshot({path:'/tmp/est_conflict.png',fullPage:true});
  await p.click('#estLatest'); await wait(p,()=>document.querySelector('#laborList .item-card input.fi')&&document.querySelector('#laborList .item-card input.fi').value==='홍길동(수정)');
  chk(!(await p.locator('#saveBtn').isDisabled())&&await p.locator('#saveErr').isHidden(),'견적 「최신 내용 보기」: 최신 값으로 다시 표시, 저장 가능');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):'')); await t.close();
  // 경영지원: 조회
  st=withMgmt(newState()); t=await open('estimate.html?pid=PL-2026-001',sheets(),{sbState:st,who:'off',cutover:true,noTok:true,wait:3500}); p=t.page;
  chk(await p.locator('#laborList .item-card').count()===1&&await p.locator('#saveBtn').isDisabled()&&(await txt(p,'#saveWhy')).includes('보기 권한')&&await p.locator('#deployBtn').isHidden(),'AT-SD-01 경영지원: 견적 조회, 「견적 저장」 꺼짐과 사유, 청구 전개 버튼 비표시');
  await t.close();

  // ── 8. 프로젝트: 손익 표시 범위(결정 D1) ──
  st=newState(); t=await open('project.html',sheets(),{sbState:st,who:'sales',cutover:true,noTok:true,wait:3000}); p=t.page;
  chk(await p.locator('.prj-card').count()===1&&(await txt(p,'#prjList')).includes('견적 기준')&&!(await txt(p,'#prjList')).includes('수금률'),'영업: 프로젝트 목록에 계약금액 · 견적 기준 금액(수금률 비표시)');
  chk((await txt(p,'#finBar')).includes('대표와 자금 담당에게 표시')&&await p.locator('#btnFin').count()===0,'영업: 손익은 대표와 자금 담당에게 표시된다는 안내, 「손익 보기」 버튼 없음(v4.8.0 결정 D2)');
  await p.click('.prj-card');
  const bs=await txt(p,'#dBasic');
  chk(bs.includes('56,000,000원')&&bs.includes('견적 매출 합계')&&bs.includes('56,500,000원')&&await p.locator('#dProfit').isHidden()&&await p.locator('#dRevBody').isHidden(),'D1 영업: 계약 정보와 견적 기준 금액만 표시(손익 · 청구 · 수금 영역 비표시)');
  chk(await p.locator('#btnGen').isHidden()&&await p.locator('#btnChg').isHidden()&&await p.locator('#btnEst').isVisible(),'영업: 「스케줄 생성」 · 「프로젝트 변경」 비표시, 「견적 보기」 표시');
  chk(t.sheetCalls.length===0,'영업: 구글 시트(청구 · 지급 자료)를 읽지 않음');
  await p.screenshot({path:'/tmp/prj_sales.png',fullPage:true});
  chk(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'AT-UI-01 프로젝트(직원): 가로 스크롤 없음'); await t.close();
  // v4.8.0(결정 D2): 관리자는 구글 연결 없이 손익을 바로 본다(「손익 보기」 버튼과 구글 연결 절차 없음)
  st=newState(); t=await open('project.html',sheets(),{sbState:st,cutover:true,noTok:true,wait:3000}); p=t.page;
  chk(await p.locator('#btnFin').count()===0&&await p.locator('#finBar').isHidden()&&(await txt(p,'#prjList')).includes('수금률')&&t.sheetCalls.length===0&&await p.locator('#hfcAuth').count()===0,'관리자(구글 연결 없음): 구글 로그인 창 없이 열리고 손익(수금률)을 바로 표시, 구글 시트 호출 0건');
  await p.screenshot({path:'/tmp/prj_admin_pre.png',fullPage:true}); await t.close();
  // 관리자, 구글 연결됨: 손익 바로 표시
  st=newState(); t=await open('project.html?pid=PRJ-2026-001',sheets(),{sbState:st,cutover:true,wait:3500}); p=t.page;
  chk(await p.locator('#dProfit').isVisible()&&(await txt(p,'#dProfit')).includes('이익')&&await p.locator('#finBar').isHidden()&&await p.locator('#dBasic').isHidden(),'관리자(구글 연결됨): 손익 요약 · 청구 내역 표시');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):'')); await t.close();

  console.log(fail?`\n실패 ${fail}건`:'\nALL OK'); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
