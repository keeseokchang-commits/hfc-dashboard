// tests/pw_fin_flow.js — 자금 화면 조작 시험(v4.8.0, Phase 4 설계서 §10: AT-FM-04 · AT-FD-01·03·04·07·08·09, 위험 R2).
// 사용자가 조작하는 순서를 그대로 따라간다: 대시보드 → 고정비(등록 · 수정 · 지급 해제 · 삭제) → 부가세(실납부) → 월마감 리포트(기준 잔액 · 처리 표시)
//   → 지급 스케줄(지급완료 · 저장) → 세금계산서(발행 · 발행 취소 · 수정) → 자금수지(추정 재계산 · 통장 파일 올리기 · 대사 · 겹쳐 올리기) → 프로젝트 손익.
// 같은 시험을 두 환경에서 실행한다(tests/_hr_env.js 의 시트 모의 · DB 모의):
//   FIN_MODE=sheet FIN_ROOT=<v4.7.1 소스>  node tests/pw_fin_flow.js   … 전환 전(시트) 기준 — 화면 내용과 저장된 자료를 FIN_SNAP 파일에 저장
//   node tests/pw_fin_flow.js                                           … 전환 후(DB). FIN_SNAP 파일이 있으면 전환 전 결과와 화면 내용 · 저장된 자료를 비교한다(AT-FM-04)
// 전환 후에만 하는 시험(구글 시트 호출 0건 · 변경된 행만 기록 · 역할별 화면 · 보기 전용 · 동시 수정 · 전환 전 상태)은 뒤쪽에 있다.
const path=require('path'), fs=require('fs'); const E=require('./_hr_env');
const MODE=process.env.FIN_MODE||'db', ROOT=process.env.FIN_ROOT||path.join(__dirname,'..'), SNAP=process.env.FIN_SNAP||'/tmp/hfc_fin_flow_snapshot.json';
let pass=0, fail=0; const chk=(c,m,extra)=>{ console.log((c?'ok   ':'FAIL ')+m+(c||extra===undefined?'':' — '+String(extra).slice(0,700))); c?pass++:fail++; };
const snap={};
const wait=(pg,ms)=>pg.page.waitForTimeout(ms||800);
const mainText=async pg=>((await pg.page.locator('main').first().innerText().catch(()=>''))||'').replace(/\s+/g,' ').trim();
const text=async(pg,sel)=>((await pg.page.locator(sel).first().innerText().catch(()=>''))||'').replace(/\s+/g,' ').trim();
const TODAY=new Date(Date.now()+9*3600*1000).toISOString().slice(0,10);

function fixture(env){
  const S=env.SCH, FF=require(path.join(env.root,'tests/_fin_fixture.js')), d=FF.make(), sh=FF.byTab(d), hr=env.F.byTab(env.F.make());
  // 번호가 빈 줄은 이전 대상이 아니다(4-A 미리보기의 「번호가 비어 건너뛴 행」) — 전환 전후 비교에서는 뺀다. 예: 번호 없이 일시만 있는 통장 거래 줄은 시트에서만 「마지막 거래일」에 잡힌다
  S.FIN_DB_ORDER.forEach(k=>{ const t=S.R[k][0]; sh[t]=sh[t].filter((r,i)=>i===0||String((r||[])[0]??'').trim()!==''); });
  Object.keys(hr).forEach(k=>{ if(!(k in sh)) sh[k]=hr[k]; });   // 인력 탭(대시보드의 이력서 현황 줄이 읽는다)
  const row=(k,o)=>S.HEADERS[k].map(h=>o[h]===undefined?'':String(o[h]));
  sh[S.R.S01[0]]=[S.HEADERS.S01.slice(),
    row('S01',{pipeline_id:'PL-2026-001',opportunity:'에이생명 차세대',client:'에이생명',end_client:'에이생명',probability:'100',contract_amount:'66000000',expected_start:'2026-11-01',expected_end:'2027-04-30',payment_cycle:'익월말',status:'수주',created_at:'2026-10-01',biz_type:'인력공급'}),
    row('S01',{pipeline_id:'PL-2026-002',opportunity:'비손보 구축',client:'비손보',end_client:'비손보',probability:'100',contract_amount:'30000000',expected_start:'2026-12-01',expected_end:'2027-04-30',payment_cycle:'기타',status:'계약',created_at:'2026-10-05',biz_type:'용역턴키'}),
    row('S01',{pipeline_id:'PL-2026-003',opportunity:'씨카드 운영',client:'씨카드',probability:'50',contract_amount:'24000000',expected_start:'2027-02-01',expected_end:'2027-05-31',payment_cycle:'익월말',status:'기회',created_at:'2026-11-05',biz_type:'인력공급'})];
  sh[S.R.S03[0]]=[S.HEADERS.S03.slice(),
    row('S03',{project_id:'PRJ-2026-001',project_name:'에이생명 차세대',client:'에이생명',end_client:'에이생명',contract_amount:'66000000',start_date:'2026-11-01',end_date:'2027-04-30',status:'수주',payment_cycle:'익월말',pipeline_id:'PL-2026-001'}),
    row('S03',{project_id:'PRJ-2026-002',project_name:'비손보 구축',client:'비손보',end_client:'비손보',contract_amount:'30000000',start_date:'2026-12-01',end_date:'2027-04-30',status:'계약',payment_cycle:'기타',pipeline_id:'PL-2026-002'})];
  sh[S.R.S12[0]]=[S.HEADERS.S12.slice(),
    row('S12',{estimate_id:'EST-2026-001',pipeline_id:'PL-2026-001',comp_type:'인건비',item_name:'홍길동',grade:'특급',grade_set_id:'SET-1',qty:'1',unit_price:'11000000',buy_price:'7000000',amount:'66000000',mm:'6',start_date:'2026-11-01',end_date:'2027-04-30',created_at:'2026-10-02'})];
  sh[S.R.S14[0]]=[S.HEADERS.S14.slice()];
  sh[S.R.S11[0]]=[S.HEADERS.S11.slice(),row('S11',{set_id:'SET-1',set_name:'기본',grade:'특급',sell_price:'11000000',buy_price:'7000000',is_default:'Y'})];
  // 통장 대사가 연결할 건: 발행했고 아직 입금되지 않은 매출(5,500,000원) — 통장 파일의 입금 1건과 맞는다
  sh[S.R.S04[0]].splice(4,0,row('S04',{revenue_id:'REV-2026-005',project_id:'PRJ-2026-001',year_month:'2026-12',tax_invoice_amt:'5000000',cash_recv_amt:'5500000',cash_recv_date:'2026-12-31',is_received:'N',memo:'추가 청구',vat_amt:'500000',invoice_plan_date:'2026-12-20',invoice_date:'2026-12-20'}));
  // 설정: 통장 거래 분류 키워드(실제 항목 키)
  sh[S.R.S10[0]].splice(10,0,['kw_revenue_inflow','에이생명,비손보','매출 입금 키워드','keyword','2026-10-01'],['kw_cost_outflow','외주','매입 지급 키워드','keyword','2026-10-01'],['kw_fixed_outflow','월세,관리비','고정비 키워드','keyword','2026-10-01']);
  return sh;
}
// 저장되어 있는 자금 자료(전환 전 = 시트 모의, 전환 후 = DB 모의)를 같은 모양으로: {키: [{열: 글자}]}. 숫자 열은 쉼표를 뺀 숫자 글자, 시각은 날짜까지만 남긴다.
function dump(env){
  const S=env.SCH, out={}, cell=v=>v===null||v===undefined?'':String(v);
  const norm=(k,h,v)=>{ let s=cell(v); const ty=k==='SET'?'text':(S.FIN_DB[k].types[h]||'text');
    if(ty==='int'||ty==='num'){ s=s.replace(/,/g,'').trim(); if(s===''&&S.ZERO_DEFAULT_COLS.has(h)) s='0'; if(s!=='') s=String(Number(s)); }   // 빈 금액과 0 은 같은 것으로 본다(시트 저장은 빈 금액을 0 으로 적는다)
    return s.replace(/(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g,'$1'); };
  S.FIN_DB_ORDER.forEach(k=>{ const H=S.HEADERS[k], pk=S.FIN_DB[k].pk; let rows;
    if(env.mode==='db') rows=(env.sb.t[S.FIN_DB[k].table]||[]).map(r=>Object.fromEntries(H.map(h=>[h,norm(k,h,r[h])])));
    else{ const v=env.sheets[S.R[k][0]]||[], head=(v[0]||[]).map(cell); rows=v.slice(1).map(r=>Object.fromEntries(H.map(h=>[h,norm(k,h,(r||[])[head.indexOf(h)])]))).filter(o=>o[pk]!==''); }
    out[k]=rows.sort((a,b)=>a[pk]<b[pk]?-1:a[pk]>b[pk]?1:0); });
  // 설정: 분류/항목 키 → 값 · 설명 · 코드 · 사용 여부(이미 DB 로 옮긴 인력 코드 · 계산 설정 · 인력 설정값은 뺀다)
  const FMM=require(path.join(env.root,'js/migrate-fin.js')); let set;
  if(env.mode==='db') set=(env.sb.t.fin_setting||[]).slice().sort((a,b)=>a.sort-b.sort).map(r=>({sid:r.sid,v:norm('SET','',r.setting_value),d:cell(r.description),c:cell(r.code_id),a:cell(r.is_active)}));
  else{ const v=env.sheets[S.R.S10[0]]||[], head=(v[0]||[]).map(cell), g=(r,h)=>cell((r||[])[head.indexOf(h)]); set=v.slice(1).filter(r=>g(r,'setting_key').trim()!==''&&!FMM.fmSetMoved(g(r,'category').trim(),g(r,'setting_key').trim())).map(r=>({sid:g(r,'category').trim()+'/'+g(r,'setting_key').trim(),v:norm('SET','',g(r,'setting_value')),d:g(r,'description'),c:g(r,'code_id'),a:g(r,'is_active')})); }
  out.SET=set; return out;
}
// 은행 파일은 EUC-KR 이다(화면이 EUC-KR 로 먼저 읽는다) — 같은 인코딩으로 만든다
const csv=lines=>require('child_process').execFileSync('python3',['-c',"import sys;sys.stdout.buffer.write(sys.argv[1].encode('euc-kr'))",['거래내역조회,,,,,,','거래일시,적요,의뢰인/수취인,입금,출금,거래후잔액,거래점'].concat(lines).join('\n')]);

(async()=>{
  const env=E.make({root:ROOT,mode:MODE}); const sh=fixture(env); env.sheets=sh;
  { const S10=sh.S10_SETTINGS, h=S10[0], calc={}; S10.slice(1).forEach(r=>{ if(['mm_round_digit','mm_mode','cut_unit','cut_mode'].includes(r[h.indexOf('setting_key')])&&String(r[h.indexOf('setting_value')]??'')!=='') calc[r[h.indexOf('setting_key')]]=r[h.indexOf('setting_value')]; });
    env.SBM.cutoverFromSheets(env.sb,sh,calc); env.SBM.hrCutoverFromSheets(env.sb,sh); if(MODE==='db') env.SBM.finCutoverFromSheets(env.sb,sh); }
  const rowsOf=k=>dump(env)[k], byId=(k,id)=>rowsOf(k).find(r=>r[env.SCH.FIN_DB[k].pk]===id);
  console.log(`── 자금 화면 조작 시험 · 환경: ${MODE==='db'?'전환 후(DB)':'전환 전(시트)'} · 소스: ${path.basename(ROOT)} ──`);
  let pg; const open=(f,o)=>E.open(env,f,Object.assign({wait:3200},o||{}));
  const calls0=()=>env.sheetCalls.length;

  // ── 1. 대시보드 ──
  pg=await open('index.html'); snap.dash=await mainText(pg);
  chk(snap.dash.length>200&&pg.errs.length===0,'대시보드: 표시, 화면 오류 없음',pg.errs.join(' / ')||snap.dash.slice(0,120)); await pg.close();

  // ── 2. 고정비: 등록 → 수정 → 지급 해제 → 삭제 ──
  pg=await open('fixed.html'); await pg.page.selectOption('#fxYear','2026').catch(()=>{}); await wait(pg,500);
  snap.fixed0=await mainText(pg);
  chk(snap.fixed0.includes('임대료')&&snap.fixed0.includes('기본급여'),'고정비: 계획 목록 표시',snap.fixed0.slice(0,200));
  await pg.page.click('button[onclick="openFxModal()"]'); await wait(pg,300);
  { const cat=pg.page.locator('#fx_cat'); const tag=await cat.evaluate(e=>e.tagName); if(tag==='SELECT'){ const opts=await cat.locator('option').allTextContents(); snap.fxCats=opts; await cat.selectOption({label:opts.find(x=>x.includes('임대료'))||opts[1]}); } else await cat.fill('임대료'); }
  await pg.page.fill('#fx_amt','1700000'); await pg.page.fill('#fx_day','25'); await pg.page.fill('#fx_sm','2027-01'); await pg.page.fill('#fx_em','2027-02'); await pg.page.fill('#fx_memo','조작 시험 등록');
  await pg.page.click('#fxSaveBtn'); await wait(pg,1500);
  let fx=rowsOf('S06'); const added=fx.filter(r=>r.memo==='조작 시험 등록');
  chk(added.length===2&&added.every(r=>r.amount==='1700000')&&added.map(r=>r.year_month).join()==='2027-01,2027-02','AT-FD-03 고정비 등록: 2개월분 2행 저장(금액 · 월)',JSON.stringify(added));
  snap.fxNewIds=added.map(r=>r.fixed_id);
  chk(added.every(r=>/^FIX-2027-\d{3}$/.test(r.fixed_id))&&added[0].item_code==='FX-001','고정비 등록: 번호(FIX-연도-일련) · 항목 코드 기록',JSON.stringify(added.map(r=>[r.fixed_id,r.item_code])));
  // 수정: 12월 기본급여 금액
  await pg.page.selectOption('#fxYear','2026').catch(()=>{}); await wait(pg,400);
  await pg.page.click(`button[onclick="editFx('FIX-2026-002')"]`); await wait(pg,300); await pg.page.fill('#fx_amt','3100000'); await pg.page.click('#fxSaveBtn'); await wait(pg,1500);
  chk(byId('S06','FIX-2026-002').amount==='3100000','고정비 수정: 금액 변경 저장',JSON.stringify(byId('S06','FIX-2026-002')));
  // 지급 해제: 대사된 임대료
  await pg.page.click(`button[onclick="unmatchFxPay('FIX-2026-001')"]`).catch(()=>{}); await wait(pg,1500);
  chk(byId('S06','FIX-2026-001').pay_actual_date===''&&byId('S06','FIX-2026-001').matched_txn_id==='','AT-FD-04 고정비 지급 해제: 실제 지급일 · 대사 연결을 지움(계획은 유지)',JSON.stringify(byId('S06','FIX-2026-001')));
  // 삭제: 미지급 행
  await pg.page.click(`button[onclick="delFx('FIX-2026-003')"]`).catch(()=>{}); await wait(pg,1500);
  chk(!byId('S06','FIX-2026-003')&&rowsOf('S06').length===5,'고정비 삭제: 미지급 행 1건 삭제',rowsOf('S06').map(r=>r.fixed_id).join());
  snap.fixed1=await mainText(pg); chk(pg.errs.length===0,'고정비: 화면 오류 없음',pg.errs.join(' / ')); await pg.close();

  // ── 3. 부가세: 실납부 기록 ──
  pg=await open('vat.html'); await pg.page.selectOption('#vatYearSel','2026').catch(()=>{}); await wait(pg,600); snap.vat0=await mainText(pg);
  chk(snap.vat0.includes('2026')&&pg.errs.length===0,'부가세: 분기 목록 표시',pg.errs.join(' / '));
  await pg.page.locator('[onclick^="selectQ("]').last().click().catch(()=>{}); await wait(pg,400);
  snap.vatSel=await mainText(pg);
  await pg.page.fill('#actualPay','1480000'); await pg.page.fill('#paidDate','2027-01-25'); await pg.page.click('#btnSavePay'); await wait(pg,1500);
  { const v=rowsOf('S13'); snap.vatSaved=v.map(r=>[r.vat_id,r.actual_payment,r.paid_date,r.status]);
    chk(v.some(r=>r.actual_payment==='1480000'&&r.paid_date==='2027-01-25'&&r.status==='납부완료'),'AT-FD-03 부가세 실납부: 실납부액 · 납부일 · 상태 저장',JSON.stringify(snap.vatSaved)); }
  snap.vat1=await mainText(pg); await pg.close();

  // ── 4. 월마감 리포트: 기준 잔액 저장 · 처리 표시 ──
  pg=await open('report.html'); snap.report0=await text(pg,'#paper');
  chk(pg.errs.length===0,'월마감 리포트: 화면 오류 없음',pg.errs.join(' / '));
  await pg.page.fill('#baseDate','2027-02-05'); await pg.page.locator('#baseDate').dispatchEvent('change'); await pg.page.fill('#baseBal','28,631,000'); await pg.page.locator('#baseBal').dispatchEvent('change'); await pg.page.fill('#endDate','2027-03-31'); await pg.page.locator('#endDate').dispatchEvent('change'); await wait(pg,400);
  snap.reportBase=await text(pg,'#paper'); chk(snap.reportBase.length>200,'월마감 리포트: 기준 잔액 · 기준일 · 종료일을 넣으면 예상 잔액과 미결 목록 표시',snap.reportBase.slice(0,120));
  { const cb=pg.page.locator('#paper input[type="checkbox"][onchange^="toggleSkip"]').first(); if(await cb.count()){ await cb.check(); await wait(pg,1500); }
    const s=dump(env).SET.filter(x=>x.sid.startsWith('report_skip')); snap.reportSkip=s.map(x=>x.sid).sort(); chk(s.length>=1,'AT-FD-03 월마감 「이미 처리됨」 표시: 설정에 저장(분류 report_skip)',JSON.stringify(snap.reportSkip)); }
  snap.reportSkipText=await text(pg,'#paper');
  await pg.page.click('#btnSaveBase'); await wait(pg,1500);
  { const s=dump(env).SET.filter(x=>x.sid.startsWith('report')); snap.reportSet=s.map(x=>x.sid+'='+x.v);
    chk(s.some(x=>/28631000/.test(x.v.replace(/,/g,''))&&x.v.includes('2027-02-05')),'AT-FD-03 월마감 기준 잔액: 설정에 저장(분류 report…)',JSON.stringify(snap.reportSet)); }
  snap.report1=await text(pg,'#paper'); await pg.close();

  // ── 5. 지급 스케줄: 지급완료 기록 → 저장 ──
  pg=await open('payout.html'); await pg.page.selectOption('#prjSel','PRJ-2026-001'); await wait(pg,900); snap.payout0=await mainText(pg);
  chk(snap.payout0.includes('홍길동')&&pg.errs.length===0,'지급 스케줄: 프로젝트의 지급 행 표시',pg.errs.join(' / '));
  { const b=pg.page.locator('#schBody button:text-is("지급완료")'); snap.payBtns=await b.count(); if(snap.payBtns){ await b.first().click(); await wait(pg,400); } }
  await pg.page.click('#btnSave'); await wait(pg,1800);
  { const po=rowsOf('S15'); snap.payoutSaved=po.map(r=>[r.payout_id,r.est_status,r.pay_actual_date,r.net_amt,r.gross_amt,r.withheld_amt]);
    chk(po.filter(r=>r.pay_actual_date!=='').length>=2,'AT-FD-03 지급 스케줄 저장: 지급완료 기록(실제 지급일) 반영',JSON.stringify(snap.payoutSaved)); }
  snap.payout1=await mainText(pg); await pg.close();

  // ── 6. 세금계산서: 발행 → 발행 취소 → 수정 ──
  pg=await open('input.html'); snap.input0=await mainText(pg);
  chk(snap.input0.length>100&&pg.errs.length===0,'세금계산서: 목록 표시',pg.errs.join(' / '));
  { const b=pg.page.locator(`[onclick^="markInvoiced('REV-2026-003'"]`).first(); if(await b.count()){ await b.click(); await wait(pg,400);
      const ok=pg.page.locator('[onclick^="dateAskOk"]').first(); if(await ok.count()&&await ok.isVisible()){ await ok.click(); } await wait(pg,1500); } }
  snap.inv3=byId('S04','REV-2026-003').invoice_date; chk(snap.inv3!=='','AT-FD-03 매출 세금계산서 발행 처리: 발행일 저장',JSON.stringify(byId('S04','REV-2026-003')));
  { const b=pg.page.locator(`[onclick^="cancelInvoice('REV-2026-003'"]`).first(); if(await b.count()){ await b.click(); await wait(pg,1500); } }
  chk(byId('S04','REV-2026-003').invoice_date==='','AT-FD-04 발행 취소: 발행일을 지움(발행예정으로 복귀)',JSON.stringify(byId('S04','REV-2026-003')));
  { const b=pg.page.locator(`[onclick^="openRevEdit('REV-2026-003'"]`).first(); if(await b.count()){ await b.click(); await wait(pg,300); await pg.page.fill('#re_supply','12,000,000'); await pg.page.fill('#re_memo','금액 조정'); await pg.page.locator('[onclick^="saveRevEdit"]').first().click(); await wait(pg,1800); } }
  { const r=byId('S04','REV-2026-003'); chk(r.tax_invoice_amt==='12000000'&&r.vat_amt==='1200000'&&r.cash_recv_amt==='13200000'&&r.memo==='금액 조정','매출 청구 건 수정: 공급가액 · 부가세 · 합계 · 메모 저장',JSON.stringify(r)); }
  { const s=dump(env).SET.find(x=>x.sid==='system/last_schedule_change_at'); chk(!!s&&s.v.startsWith(new Date().toISOString().slice(0,10)),'청구 일정 변경 시각: 설정(분류 system)에 기록',JSON.stringify(s)); }
  snap.input1=await mainText(pg); chk(pg.errs.length===0,'세금계산서: 화면 오류 없음',pg.errs.join(' / ')); await pg.close();

  // ── 7. 자금수지: 추정 재계산 → 통장 파일 올리기(새 거래 2건) → 대사 → 같은 파일 다시 올리기 ──
  pg=await open('cashflow.html',{wait:4000}); snap.cash0=await mainText(pg);
  chk(snap.cash0.length>300&&pg.errs.length===0,'자금수지: 표시',pg.errs.join(' / '));
  { const b=pg.page.locator('[onclick^="recalcEstimate"]').first(); await b.click(); await wait(pg,2500); }
  { const e=rowsOf('S02'); snap.est=e.map(r=>[r.year_month,r.est_inflow,r.est_outflow,r.est_vat,r.est_balance]);
    chk(e.length>=6&&e.every(r=>/^\d{4}-\d{2}$/.test(r.year_month)),'AT-FD-03 추정 재계산: 월별 추정 자금수지 저장',JSON.stringify(snap.est).slice(0,300)); }
  const file=csv(['2026-12-28 10:15:00,에이생명 12월분,에이생명,5500000,0,34131000,강남','2026-12-29 11:00:00,사무용품,알파문구,0,131000,34000000,강남']);
  const upload=async()=>{ await pg.page.setInputFiles('#csvFile',{name:'bank.csv',mimeType:'text/csv',buffer:file}); await wait(pg,1200);
    for(const sel of ['[onclick^="saveUnclassified"]','[onclick^="promptSaveToSheets"]']){ const b=pg.page.locator(sel).first(); if(await b.count()&&await b.isVisible().catch(()=>false)){ await b.click(); await wait(pg,600); } }
    await wait(pg,4500); };
  await upload();
  { const tx=rowsOf('S08_DETAIL'); snap.tx=tx.map(r=>[r.txn_id,r.txn_date,r.inflow_amt,r.outflow_amt,r.balance,r.category,r.type_code]);
    chk(tx.length===6&&tx.some(r=>r.txn_date==='2026-12-28 10:15:00'&&r.inflow_amt==='5500000'),'AT-FD-03 통장 파일 올리기: 새 거래 2건 추가(기존 4건 유지)',JSON.stringify(snap.tx)); }
  { const r=byId('S04','REV-2026-005'); snap.recon=[r.is_received,r.recv_actual_date,r.matched_txn_id];
    chk(r.is_received==='Y'&&r.matched_txn_id!==''&&r.recv_actual_date!=='','AT-FD-03 통장 대사: 발행한 매출 1건이 입금 거래에 자동 연결(입금완료 · 실제 입금일 · 대사 연결)',JSON.stringify(r)); }
  { const d=rowsOf('S09'); snap.dashRows=d.map(r=>[r.year_month,r.est_balance,r.act_balance,r.diff_amount,r.accuracy_pct,r.alert_flag]); chk(d.some(r=>r.year_month==='2026-12'&&r.act_balance==='34000000'),'통장 파일 올리기: 정합도(추정 대비 실적)에 12월 실잔액 반영',JSON.stringify(snap.dashRows)); }
  const txBefore=JSON.stringify(rowsOf('S08_DETAIL')), revBefore=JSON.stringify(rowsOf('S04'));
  await pg.close(); pg=await open('cashflow.html',{wait:4000});
  await upload();
  chk(JSON.stringify(rowsOf('S08_DETAIL'))===txBefore&&JSON.stringify(rowsOf('S04'))===revBefore,'AT-FD-07 같은 파일을 다시 올려도 거래 수 · 유형 · 대사 연결이 그대로');
  snap.cash1=await mainText(pg); chk(pg.errs.length===0,'자금수지: 화면 오류 없음',pg.errs.join(' / ')); await pg.close();

  // ── 8. 프로젝트 손익 · 대시보드(조작 뒤) ──
  pg=await open('project.html?pid=PRJ-2026-001'); snap.pnl=await mainText(pg);
  chk(snap.pnl.includes('이익')&&pg.errs.length===0,'프로젝트 손익: 표시',pg.errs.join(' / ')||snap.pnl.slice(0,200)); await pg.close();
  pg=await open('index.html'); snap.dash1=await mainText(pg); chk(pg.errs.length===0,'대시보드(조작 뒤): 화면 오류 없음',pg.errs.join(' / ')); await pg.close();
  pg=await open('vat.html'); await pg.page.selectOption('#vatYearSel','2026').catch(()=>{}); await wait(pg,600); snap.vat2=await mainText(pg); await pg.close();
  pg=await open('report.html'); snap.report2=await text(pg,'#paper'); await pg.close();
  snap.data=dump(env);

  if(MODE==='sheet'){ fs.writeFileSync(SNAP,JSON.stringify(snap)); console.log('전환 전 결과 저장: '+SNAP); }
  else{
    // ── 9. 전환 전(시트) 결과와 비교(AT-FM-04) ──
    if(fs.existsSync(SNAP)){ const old=JSON.parse(fs.readFileSync(SNAP,'utf8'));
      const diffAt=(a,b)=>{ let i=0; while(i<a.length&&i<b.length&&a[i]===b[i]) i++; return '전 「'+a.slice(Math.max(0,i-40),i+60)+'」 / 후 「'+b.slice(Math.max(0,i-40),i+60)+'」'; };
      const screens=[['dash','대시보드'],['fixed0','고정비'],['fixed1','고정비(조작 뒤)'],['vat0','부가세'],['vatSel','부가세(분기 선택)'],['vat1','부가세(실납부 뒤)'],['report0','월마감 리포트'],['reportBase','월마감 리포트(기준 잔액 입력 뒤)'],['reportSkipText','월마감 리포트(처리 표시 뒤)'],['report1','월마감 리포트(조작 뒤)'],['payout0','지급 스케줄'],['payout1','지급 스케줄(저장 뒤)'],
        ['input0','세금계산서'],['input1','세금계산서(조작 뒤)'],['cash0','자금수지'],['cash1','자금수지(올린 뒤)'],['pnl','프로젝트 손익'],['dash1','대시보드(조작 뒤)'],['vat2','부가세(조작 뒤 다시 열기)'],['report2','월마감 리포트(조작 뒤 다시 열기)']];
      for(const [k,name] of screens) chk(old[k]===snap[k],'AT-FM-04 전환 전후 화면 내용이 같음: '+name,old[k]===snap[k]?'':diffAt(String(old[k]),String(snap[k])));
      for(const k of ['fxNewIds','vatSaved','reportSet','reportSkip','payoutSaved','inv3','est','tx','recon','dashRows','payBtns']) chk(JSON.stringify(old[k])===JSON.stringify(snap[k]),'전환 전후 저장 결과가 같음: '+k,JSON.stringify(old[k]).slice(0,300)+' / '+JSON.stringify(snap[k]).slice(0,300));
      for(const k of Object.keys(snap.data)){ const a=JSON.stringify(old.data[k]), b=JSON.stringify(snap.data[k]); let why='';
        if(a!==b){ const A=old.data[k], B=snap.data[k]; const pk=k==='SET'?'sid':env.SCH.FIN_DB[k].pk; const ids=new Set(A.map(r=>r[pk]).concat(B.map(r=>r[pk]))); const ds=[]; ids.forEach(id=>{ const x=A.find(r=>r[pk]===id), y=B.find(r=>r[pk]===id); if(!x||!y){ ds.push(id+(x?' 전에만':' 후에만')); return; } Object.keys(x).forEach(c=>{ if(x[c]!==y[c]) ds.push(id+'.'+c+': 「'+x[c]+'」→「'+y[c]+'」'); }); }); why=ds.slice(0,6).join(' | '); }
        chk(a===b,'AT-FM-04 조작을 모두 마친 뒤 저장된 자료가 전환 전후로 같음: '+(k==='SET'?'자금 코드 · 설정값':env.SCH.FIN_DB[k].name)+' '+snap.data[k].length+'행',why); }
    }else chk(false,'전환 전(시트) 결과 파일이 없어 비교하지 못함 — FIN_MODE=sheet FIN_ROOT=<v4.7.1 소스> 로 먼저 실행',SNAP);

    // ── 10. 구글 시트를 부르지 않는다 · 변경된 행만 기록한다 ──
    chk(env.sheetCalls.length===0,'AT-FD-09 자금 화면 · 대시보드 · 프로젝트 화면의 조작 전체에서 구글 시트 호출 0건',env.sheetCalls.slice(0,3).join(' | '));
    { const log=env.sb.finLog||[]; const big=log.filter(ops=>ops.length>30);
      chk(log.length>10&&big.length===0,'변경된 행만 기록: 저장 '+log.length+'회, 한 번에 보낸 작업은 모두 30건 이하(시트 전체를 다시 쓰지 않음)',big.map(o=>o.length).join());
      const one=log.filter(ops=>ops.length===1&&ops[0].t==='u'); chk(one.some(ops=>Object.keys(ops[0].ch).length<=3&&!!ops[0].base),'한 행의 수정은 바뀐 열만, 읽은 시점과 함께 보냄',JSON.stringify(one[0]||null)); }
  }
  if(MODE==='db'){
    const SB=env.sb, T=SB.t, mg=T.app_user.find(u=>u.login_id==='lee03'); mg.is_active=true; SB.auth.find(x=>x.email==='lee03@hfc.internal').banned=false;   // 경영지원 계정(자금 「보기 · 수정」, 대시보드 「보기」)
    const perm=(role,g)=>T.app_role_perm.find(x=>x.role_code===role&&x.group_code===g);
    const banner=async pg=>text(pg,'#dbFinMsg');
    // ── 11. 역할별 화면(AT-FD-01) ──
    pg=await open('fixed.html',{who:'off'}); await pg.page.selectOption('#fxYear','2026').catch(()=>{}); await wait(pg,500);
    { const menu=await pg.page.locator('.side-nav').innerText().catch(()=>''); chk(menu.includes('자금수지')&&menu.includes('고정비')&&menu.includes('대시보드')&&!menu.includes('설정'),'AT-FD-01 경영지원: 메뉴에 자금 화면과 대시보드 표시, 설정은 비표시',menu.replace(/\s+/g,' ').slice(0,200)); }
    chk((await mainText(pg)).includes('기본급여')&&await pg.page.locator('#hfcAuth').count()===0,'AT-FD-01 경영지원: 고정비 화면이 구글 로그인 없이 열리고 내부 직원 급여 항목을 포함해 표시(결정 D1)');
    await pg.page.click(`button[onclick="editFx('FIX-2026-002')"]`); await wait(pg,300); await pg.page.fill('#fx_amt','3200000'); await pg.page.click('#fxSaveBtn'); await wait(pg,1500);
    chk(byId('S06','FIX-2026-002').amount==='3200000'&&T.fin_fixed_cost.find(r=>r.fixed_id==='FIX-2026-002').touched_by==='이철수','AT-FD-01 경영지원: 고정비 수정 저장, 변경자 기록');
    chk(pg.errs.length===0&&await pg.page.locator('#dbFinRoBar').count()===0,'경영지원(보기 · 수정): 보기 전용 안내 없음, 화면 오류 없음',pg.errs.join(' / ')); await pg.close();
    pg=await open('index.html',{who:'off'}); { const t=await mainText(pg); chk(t.length>200&&pg.errs.length===0&&await pg.page.locator('#hfcAuth').count()===0,'AT-FD-01 경영지원: 대시보드 조회(구글 로그인 없음)',pg.errs.join(' / ')||t.slice(0,100)); } await pg.close();
    pg=await open('project.html?pid=PRJ-2026-001',{who:'off'}); { const t=await mainText(pg); chk(t.includes('이익')&&await pg.page.locator('#btnFin').count()===0,'AT-FD-08 경영지원: 프로젝트 손익 표시(결정 D2 — 자금 묶음 「보기」 이상)',t.slice(0,200)); } await pg.close();
    for(const who of ['sales','hr']){ pg=await open('cashflow.html',{who,wait:2500}); const url=pg.page.url(); chk(!/cashflow\.html/.test(url),'AT-FD-01 '+(who==='sales'?'영업':'인사')+': 자금수지 주소를 직접 입력하면 이용할 수 있는 화면으로 이동',url); await pg.close(); }
    pg=await open('project.html?pid=PRJ-2026-001',{who:'sales'}); { const t=await mainText(pg); chk(!t.includes('수금률')&&(await text(pg,'#finBar')).includes('대표와 자금 담당에게 표시'),'AT-FD-08 영업: 프로젝트 화면은 계약 정보와 견적 기준 금액만(손익 비표시)',t.slice(0,160)); } await pg.close();

    // ── 12. 보기 전용(AT-FD-01 · AT-FD-02): 자금 묶음을 「보기」로 바꾼 역할 ──
    perm('MGMT','G-FIN').perm_level='V';
    pg=await open('fixed.html',{who:'off'}); await pg.page.selectOption('#fxYear','2026').catch(()=>{}); await wait(pg,700);
    { const bar=await text(pg,'#dbFinRoBar'), add=pg.page.locator('button[onclick="openFxModal()"]'), ed=pg.page.locator(`button[onclick="editFx('FIX-2026-002')"]`);
      chk(bar.includes('보기 권한으로 열었습니다')&&await add.isDisabled()&&await ed.isDisabled(),'AT-FD-01 「보기」 역할: 등록 · 수정 버튼 꺼짐, 화면 위쪽에 안내',bar);
      const why=await pg.page.locator('span.perm-why').first().innerText().catch(()=>''); chk(why.includes('보기 권한 — 수정은 관리자에게 요청')&&await ed.getAttribute('title')==='보기 권한 — 수정은 관리자에게 요청','「보기」 역할: 꺼진 버튼 옆에 사유(표 안의 버튼은 버튼 설명으로)',why);
      chk(!(await pg.page.locator('#fxYear').isDisabled())&&!(await pg.page.locator('#fxMonth').isDisabled()),'「보기」 역할: 조회 조건(연도 · 월)은 그대로 사용');
      // 화면 표시를 우회해 저장을 시도해도 DB 가 거절한다
      const r=await pg.page.evaluate(async()=>{ const next=fixedAll.map(x=>x.fixed_id==='FIX-2026-002'?{...x,amount:1}:x); return await writeFx(next); }); await wait(pg,600);
      chk(r===false&&byId('S06','FIX-2026-002').amount==='3200000'&&(await banner(pg)).includes('권한 없음'),'AT-FD-02 「보기」 역할의 저장은 DB 가 거절하고 사유를 표시',await banner(pg)); }
    await pg.page.screenshot({path:'/tmp/fin_ro_fixed.png',fullPage:true}); await pg.close();
    pg=await open('payout.html',{who:'off'}); await pg.page.selectOption('#prjSel','PRJ-2026-001'); await wait(pg,900);
    chk(await pg.page.locator('#btnSave').isDisabled()&&(await text(pg,'#dbFinRoBar')).includes('보기 권한'),'「보기」 역할: 지급 스케줄 저장 버튼 꺼짐'); await pg.close();
    pg=await open('report.html',{who:'off'}); chk(await pg.page.locator('#btnSaveBase').isDisabled()&&!(await pg.page.locator('button[onclick="window.print()"]').isDisabled()),'「보기」 역할: 월마감 리포트는 조회 · 출력 가능, 기준 잔액 저장은 꺼짐'); await pg.close();
    perm('MGMT','G-FIN').perm_level='E';

    // ── 13. 동시 수정(AT-FD-05): 두 사용자가 같은 고정비 행을 수정 ──
    { const p1=await open('fixed.html'), p2=await open('fixed.html',{who:'off'}); for(const x of [p1,p2]){ await x.page.selectOption('#fxYear','2026').catch(()=>{}); await wait(x,400); }
      const edit=async(x,amt)=>{ await x.page.click(`button[onclick="editFx('FIX-2026-002')"]`); await wait(x,300); await x.page.fill('#fx_amt',amt); await x.page.click('#fxSaveBtn'); await wait(x,1500); };
      await edit(p1,'3300000'); await edit(p2,'3400000');
      const b=await banner(p2);
      chk(byId('S06','FIX-2026-002').amount==='3300000'&&b.includes('다른 사용자가 먼저 수정했습니다')&&await p2.page.locator('#dbFinReload').isVisible(),'AT-FD-05 같은 행을 나중에 저장한 사용자: 저장 거절, 안내와 「최신 내용 보기」 표시',b);
      await p2.page.screenshot({path:'/tmp/fin_conflict.png',fullPage:true});
      // 「최신 내용 보기」 전에는 다른 저장도 막는다
      const r=await p2.page.evaluate(async()=>await writeFx(fixedAll.map(x=>x.fixed_id==='FIX-2026-004'?{...x,memo:'잠금 중 저장'}:x))); chk(r===false&&byId('S06','FIX-2026-004').memo!=='잠금 중 저장','동시 수정 안내 뒤에는 「최신 내용 보기」 전까지 저장하지 않음');
      await p2.page.click('#dbFinReload'); await wait(p2,3000); await p2.page.selectOption('#fxYear','2026').catch(()=>{}); await wait(p2,400);
      chk((await mainText(p2)).includes('3,300,000')&&await p2.page.locator('#dbFinMsg').count()===0,'「최신 내용 보기」: 먼저 저장된 값으로 다시 표시');
      await edit(p2,'3400000'); chk(byId('S06','FIX-2026-002').amount==='3400000','최신 내용을 본 뒤에는 저장');
      // 서로 다른 행의 수정은 둘 다 저장(관리자 화면은 그 사이 다시 읽지 않았다)
      await p1.page.click(`button[onclick="editFx('FIX-2026-004')"]`); await wait(p1,300); await p1.page.fill('#fx_amt','110000'); await p1.page.click('#fxSaveBtn'); await wait(p1,1500);
      chk(byId('S06','FIX-2026-004').amount==='110000'&&byId('S06','FIX-2026-002').amount==='3400000','AT-FD-05 서로 다른 행의 수정은 둘 다 저장(다른 사용자의 수정을 덮어쓰지 않음)',await banner(p1));
      await p1.close(); await p2.close(); }

    // ── 14. 완료 행의 삭제 거절(설계서 §4.5) ──
    T.fin_fixed_cost.find(r=>r.fixed_id==='FIX-2026-004').pay_actual_date='2026-12-20';
    pg=await open('fixed.html'); await pg.page.selectOption('#fxYear','2026').catch(()=>{}); await wait(pg,500);
    { const r=await pg.page.evaluate(async()=>await writeFx(fixedAll.filter(x=>x.fixed_id!=='FIX-2026-004'))); await wait(pg,500);
      chk(r===false&&!!byId('S06','FIX-2026-004')&&(await banner(pg)).includes('삭제할 수 없습니다'),'AT-FD-02 지급완료된 고정비 행의 삭제는 DB 가 거절하고 사유를 표시',await banner(pg)); } await pg.close();

    // ── 15. 청구 스케줄 생성(묶음 저장): 매출 · 매입을 한 번에(AT-FD-06) ──
    pg=await open('input.html'); await wait(pg,500);
    { const before={r:rowsOf('S04').length,c:rowsOf('S05').length}; const logN=(SB.finLog||[]).length;
      const done=await pg.page.evaluate(async()=>{ if(typeof openGenModal!=='function') return 'no-fn'; openGenModal(); await new Promise(r=>setTimeout(r,300)); const sel=document.getElementById('genPrj'); if(!sel) return 'no-sel'; sel.value='PRJ-2026-001'; sel.dispatchEvent(new Event('change')); await new Promise(r=>setTimeout(r,600)); return document.getElementById('genSaveBtn').disabled?'disabled':'ready'; });
      if(done==='ready'){ await pg.page.click('#genSaveBtn'); await wait(pg,2500);
        const ops=(SB.finLog||[]).slice(logN);
        chk(ops.some(o=>o.some(x=>x.k==='S04'&&x.t==='a')),'청구 스케줄 생성: 새 매출 청구 행을 기록',JSON.stringify(ops.map(o=>o.map(x=>x.k+':'+x.t).join(','))).slice(0,300));
        const rv=rowsOf('S04').filter(r=>r.project_id==='PRJ-2026-001');
        chk(rv.some(r=>r.revenue_id==='REV-2026-001'&&r.is_received==='Y')&&rv.some(r=>r.revenue_id==='REV-2026-005'&&r.invoice_date!==''),'청구 스케줄 재생성: 발행 · 입금이 끝난 매출 행은 그대로 남음(미발행 행만 교체 — 설계서 §9)',JSON.stringify(rv.map(r=>[r.revenue_id,r.invoice_date,r.is_received])));
        // 묶음 저장(dbFinBatch): 매출 · 매입을 한 번에 — 둘 다 성공하거나 둘 다 취소
        const b2={r:JSON.stringify(rowsOf('S04')),c:JSON.stringify(rowsOf('S05'))}, n0=(SB.finLog||[]).length;
        const two=()=>pg.page.evaluate(async()=>dbFinBatch(async()=>(await clearAndWrite(...W.S04,[H4,...rowsFor(H4,revenues.map(x=>x.revenue_id==='REV-2026-001'?{...x,memo:'묶음 시험'}:x))]))&&(await clearAndWrite(...W.S05,[H5,...rowsFor(H5,costs.map(x=>x.cost_id==='COST-2026-002'?{...x,memo:'묶음 시험'}:x))]))));
        SB.rpcHook=(name,a)=>name==='fin_tx'&&a.p_ops.some(x=>x.k==='S05')?'통신이 끊겼습니다(시험)':null;
        const r1=await two(); await wait(pg,400); SB.rpcHook=null;
        chk(r1===false&&JSON.stringify(rowsOf('S04'))===b2.r&&JSON.stringify(rowsOf('S05'))===b2.c&&(await banner(pg)).includes('통신이 끊겼습니다'),'AT-FD-06 묶음 저장이 실패하면 매출 · 매입 모두 기록되지 않고 사유를 표시',await banner(pg));
        await pg.page.click('#dbFinMsgClose').catch(()=>{});
        const r2=await two(); await wait(pg,400); const last=(SB.finLog||[]).slice(n0).pop()||[];
        chk(r2===true&&last.some(x=>x.k==='S04')&&last.some(x=>x.k==='S05')&&byId('S04','REV-2026-001').memo==='묶음 시험'&&byId('S05','COST-2026-002').memo==='묶음 시험','AT-FD-06 묶음 저장: 매출 · 매입의 변경을 DB 함수 한 번으로 기록',JSON.stringify(last));
      }else chk(false,'청구 스케줄 생성 창을 열지 못함(시험 조작 확인 필요)',done); }
    await pg.close();

    // ── 16. 대기 건 처리(결정 D3): 경영지원이 대시보드에서 처리 ──
    T.sales_followup.push({followup_id:901,pipeline_id:'PL-2026-001',kind:'청구 일정 정리',to_status:'실주',status:'대기',requested_by:'홍길동',requested_at:new Date().toISOString(),done_by:'',done_at:null,memo:''});
    pg=await open('index.html',{who:'off'}); { const c=await text(pg,'#followCard'); chk(c.includes('자금 후속 처리 대기 1건')&&c.includes('PL-2026-001'),'AT-FD-08 경영지원: 대시보드에 「자금 후속 처리 대기」 카드 표시(결정 D3)',c.slice(0,200));
      await pg.page.locator('#followCard button',{hasText:'완료 처리'}).first().click().catch(e=>console.log('  (클릭 실패) '+e.message.slice(0,200))); await wait(pg,2500); if(T.sales_followup.find(x=>x.followup_id===901).status!=='완료') console.log('  (화면 알림) '+await text(pg,'#toast')+' / '+pg.errs.join('|'));
      const f=T.sales_followup.find(x=>x.followup_id===901); chk(f.status==='완료'&&f.done_by==='이철수','AT-FD-08 경영지원: 대기 건 완료 처리(처리자 기록)',JSON.stringify(f)); } await pg.close();
    pg=await open('index.html',{who:'sales',wait:2500}); chk(!/index\.html/.test(pg.page.url())||await pg.page.locator('#followCard').count()===0,'영업: 대기 카드 비표시(대시보드 권한 없음)'); await pg.close();

    // ── 17. 전환이 확정되지 않은 상태 ──
    T.app_setting.find(x=>x.setting_key==='fin_source').setting_value='sheet';
    pg=await open('fixed.html',{wait:2500}); { const t=await text(pg,'#dbFinNotCut'); chk(t.includes('자금 데이터 전환이 확정되지 않았습니다')&&env.sheetCalls.length===0,'전환 전 상태: 자금 화면은 자료를 읽지 않고 사유를 표시(구글 시트로 돌아가지 않음)',t); } await pg.close();
    T.app_setting.find(x=>x.setting_key==='fin_source').setting_value='db';
    chk(env.sheetCalls.length===0,'AT-FD-09 전환 후 시험 전체에서 구글 시트 호출 0건',env.sheetCalls.slice(0,3).join(' | '));
    chk(env.pageErrors.length===0,'전체 화면 오류 0건',env.pageErrors.slice(0,3).join(' | '));
  }
  console.log(fail?`\n${fail} FAILED (${pass} ok)`:`\nALL OK (${pass})`); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
