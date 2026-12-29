// tests/pw_change.js — 프로젝트 변경 화면의 적용(Phase 2 설계서 §5.2·§9, 2-B / v4.4.0, AT-SD-08·09)
// 견적 · 사업기회 · 프로젝트 · 변경 이력은 DB 에, 지급 스케줄 · 매출 · 매입 · 변경 건은 시트에 기록하는지, 중간에 실패한 뒤 「이어서 적용」으로 같은 결과가 되는지 본다.
// 사용자가 조작하는 순서(프로젝트 선택 → 종료일 변경 → 사유 → 영향 미리보기 → 변경 적용)를 그대로 따라간다.
const {open}=require('./_pw_helpers'); const {newState}=require('./_sb_mock');
const vm=require('vm'),fs=require('fs'),path=require('path');
const sc={}; vm.createContext(sc); vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/schema.js'),'utf8')+';this.HEADERS=HEADERS;',sc); const H=sc.HEADERS;
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const wait=(p,fn,arg)=>p.waitForFunction(fn,arg,{timeout:20000});
const sheets=()=>({
  S10_SETTINGS:[['setting_key','setting_value','category','description','updated_at']],
  S01_PIPELINE:[H.S01,['PL-2026-001','A사 차세대','A사','A사','100','42000000','2026-11-01','2027-01-31','익월말','수주','','2026-10-01','인력공급'],['PL-2026-002','B사 운영','B사','','100','10000000','2026-11-01','2026-12-31','익월말','수주','','2026-10-05','인력공급']],
  S03_PROJECT:[H.S03,['PRJ-2026-001','A사 차세대','A사','A사','42000000','2026-11-01','2027-01-31','수주','익월말','PL-2026-001',''],['PRJ-2026-002','B사 운영','B사','','10000000','2026-11-01','2026-12-31','수주','익월말','PL-2026-002','']],
  S12_ESTIMATE:[H.S12,['EST-2026-001','PL-2026-001','인건비','홍길동','특급','SET-01','1','14000000','11000000','42000000','3','2026-11-01','2027-01-31','','2026-10-02'],['EST-2026-002','PL-2026-002','인건비','김다른','고급','SET-01','1','5000000','4000000','10000000','2','2026-11-01','2026-12-31','','2026-10-06']],
  S14_HISTORY:[H.S14,['H-0001','2026-10-01 10:00','PL-2026-001','상태','확정','수주','','pipeline']],
  S11_GRADE_RATE:[H.S11,['SET-01','기본','특급','14000000','11000000','','Y','2026-07-22']],
  S04_REVENUE:[H.S04], S05_COST:[H.S05], S15_PAYOUT:[H.S15], S18_PROJECT_CHANGE:[H.S18]});
const run=async(st,sh)=>{
  const t=await open('change.html?project=PRJ-2026-001',sh,{sbState:st,cutover:true,liveSheets:true,today:'2026-12-10T10:00:00+09:00',wait:3500}); const p=t.page;
  p.on('dialog',d=>d.accept());
  await wait(p,()=>document.querySelectorAll('#rowsBody tr').length>=1);
  // 홍길동의 종료일을 한 달 연장(2027-01-31 → 2027-02-28)
  const end=p.locator('#rowsBody input[aria-label="종료일"]').first(); await end.fill('2027-02-28'); await end.dispatchEvent('change');
  await p.fill('#reason','고객 요청으로 1개월 연장');
  await p.click('#btnPrev'); await wait(p,()=>document.getElementById('pvCard').style.display!=='none');
  return {t,p};
};
(async()=>{
  // ── 1. 정상 적용 ──
  let st=newState(), sh=sheets(); let {t,p}=await run(st,sh);
  const before=JSON.stringify(st.t.sales_estimate.find(x=>x.pipeline_id==='PL-2026-002'));
  await p.click('#btnApply'); await wait(p,()=>[...document.querySelectorAll('#hsBody .tag')].some(x=>x.textContent==='적용완료'));
  const es=st.t.sales_estimate.filter(x=>x.pipeline_id==='PL-2026-001');
  chk(es.length===1&&es[0].end_date==='2027-02-28'&&es[0].estimate_id==='EST-2026-001'&&Number(es[0].mm)===4,'AT-SD-08 기간 연장: 견적 행의 종료일 · M/M 을 DB 에 기록(견적 번호 유지)');
  chk(JSON.stringify(st.t.sales_estimate.find(x=>x.pipeline_id==='PL-2026-002'))===before,'다른 사업기회의 견적은 바뀌지 않음');
  chk(st.t.sales_pipeline.find(x=>x.pipeline_id==='PL-2026-001').expected_end==='2027-02-28'&&st.t.sales_project.find(x=>x.project_id==='PRJ-2026-001').end_date==='2027-02-28','AT-SD-08 프로젝트 · 사업기회의 종료일을 DB 에 기록');
  const hs=st.t.sales_history.filter(x=>x.target==='프로젝트 변경');
  chk(hs.length===1&&hs[0].hist_id==='H-0002'&&/^CHG-2026-\d{3}$/.test(hs[0].source)&&hs[0].reason.includes('1개월 연장'),'AT-SD-08 변경 이력을 DB 에 추가(번호는 DB 발급, 변경 건 번호 연결)');
  const rec=sh.S18_PROJECT_CHANGE[1], iS=H.S18.indexOf('status'), iD=H.S18.indexOf('steps_done');
  chk(!!rec&&rec[iS]==='적용완료'&&rec[iD]==='견적,지급스케줄,매출,매입,프로젝트,이력','변경 건(S18)은 시트에 기록: 적용완료, 6단계 완료');
  chk(!t.writes.S12_ESTIMATE&&!t.writes.S01_PIPELINE&&!t.writes.S03_PROJECT&&!t.writes.S14_HISTORY,'AT-SD-09 이전된 시트(S12 · S01 · S03 · S14)에는 기록하지 않음');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):'')); await t.close();
  const done=JSON.stringify({e:st.t.sales_estimate.map(x=>({...x,updated_at:'',updated_by:''})),p:st.t.sales_pipeline.map(x=>({...x,updated_at:'',updated_by:''})),j:st.t.sales_project.map(x=>({...x,updated_at:'',updated_by:''})),h:st.t.sales_history.map(x=>({...x,source:x.source}))});

  // ── 2. 중간 실패(프로젝트 단계에서 DB 거절) → 「이어서 적용」 ──
  st=newState(); sh=sheets(); ({t,p}=await run(st,sh));
  let n=0;
  // 두 번째 DB 호출(프로젝트 단계)만 실패시킨다: 견적 단계는 통과
  st.rpcHook=(name)=>{ if(name==='sales_change_apply'){ n++; if(n===2) return '통신이 끊겼습니다(시험)'; } return null; };
  await p.click('#btnApply'); await wait(p,()=>[...document.querySelectorAll('#hsBody .tag')].some(x=>x.textContent==='부분실패'));
  chk(st.t.sales_estimate.find(x=>x.pipeline_id==='PL-2026-001').end_date==='2027-02-28'&&st.t.sales_pipeline.find(x=>x.pipeline_id==='PL-2026-001').expected_end==='2027-01-31'&&!st.t.sales_history.some(x=>x.target==='프로젝트 변경'),'중간 실패: 완료된 단계(견적)는 유지, 실패한 단계(프로젝트) 이후는 미적용');
  chk(sh.S18_PROJECT_CHANGE[1][iS]==='부분실패'&&sh.S18_PROJECT_CHANGE[1][iD]==='견적,지급스케줄,매출,매입','변경 건: 부분실패, 완료한 단계까지 기록');
  st.rpcHook=null;
  await p.locator('#hsBody button',{hasText:'이어서 적용'}).first().click(); await wait(p,()=>[...document.querySelectorAll('#hsBody .tag')].some(x=>x.textContent==='적용완료'));
  const again=JSON.stringify({e:st.t.sales_estimate.map(x=>({...x,updated_at:'',updated_by:''})),p:st.t.sales_pipeline.map(x=>({...x,updated_at:'',updated_by:''})),j:st.t.sales_project.map(x=>({...x,updated_at:'',updated_by:''})),h:st.t.sales_history.map(x=>({...x,source:x.source}))});
  chk(again===done,'AT-SD-08 「이어서 적용」 뒤의 DB 내용이 한 번에 적용한 결과와 같음');
  chk(sh.S18_PROJECT_CHANGE[1][iS]==='적용완료','변경 건: 적용완료로 바뀜');
  chk(t.errs.length===0,'화면 오류 없음'+(t.errs.length?' — '+t.errs.join(' | '):'')); await t.close();

  console.log(fail?`\n실패 ${fail}건`:'\nALL OK'); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
