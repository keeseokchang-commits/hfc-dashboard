// tests/pw_cf_year.js — 자금수지 추정의 연도 전환(v5.1.0, 설계서 cash-forecast-year-rollover-design v0.1 §7 AT-YR-01 ~ 15).
// 오늘 날짜를 정해 놓고 사용자가 누르는 순서대로 따라간다: 자금수지 열기 → 대상 연도 → 「추정 재계산 실행」 → 연도 선택 → 월 상세 → 통장 파일 올리기 → 대시보드.
// 2027-01-01 에 일어난 일(재계산 뒤 2026년 추정이 지워짐)을 그대로 재현한 것이 첫 시험이다.
// 사용: NODE_PATH=… node tests/pw_cf_year.js   /  CF_DUMP=파일 을 주면 「2026년 한 해」 재계산 결과만 적고 끝난다(v5.0.0 소스와 비교하는 데 쓴다 — AT-YR-14).
const path=require('path'), fs=require('fs');
const {open}=require('./_pw_helpers.js'); const E=require('./_hr_env'); const {fixture}=require('./_fin_flow_fixture.js');
let pass=0, fail=0; const chk=(c,m,x)=>{ console.log((c?'ok   ':'FAIL ')+m+(c||x===undefined?'':' — '+String(typeof x==='string'?x:JSON.stringify(x)).slice(0,600))); c?pass++:fail++; };
const SCH=require('../js/schema.js');
const sheets0=()=>fixture(E.make({mode:'db'}));
const tabOf=k=>SCH.R[k][0];
const setRows=(sh,k,objs)=>{ sh[tabOf(k)]=[SCH.HEADERS[k].slice()].concat(objs.map(o=>SCH.HEADERS[k].map(h=>o[h]===undefined?'':String(o[h])))); };
const addRows=(sh,k,objs)=>{ objs.forEach(o=>sh[tabOf(k)].push(SCH.HEADERS[k].map(h=>o[h]===undefined?'':String(o[h])))); };
const est=t=>(t.sbState.t.fin_cash_est||[]).slice().sort((a,b)=>a.year_month<b.year_month?-1:1);
const dash=t=>(t.sbState.t.fin_dash||[]).slice().sort((a,b)=>a.year_month<b.year_month?-1:1);
const yearOf=(rows,y)=>rows.filter(r=>r.year_month.slice(0,4)===y);
const pick=r=>[r.year_month,r.est_inflow,r.est_outflow,r.est_vat,r.est_balance,r.pipeline_basis].map(v=>v===null||v===undefined?'':String(v));
const N=v=>Number(v)||0;
const toastOf=t=>t.page.evaluate(()=>document.getElementById('toast').textContent);
const optsOf=(t,id)=>t.page.evaluate(i=>[...document.getElementById(i).options].map(o=>o.value),id);
const recalc=async(t,year,ms)=>{ if(year) await t.page.selectOption('#recalcYear',year); await t.page.click('#recalcBtn'); await t.page.waitForTimeout(ms||3000); };
const dialogs=(t,answer)=>{ const seen=[]; t.page.on('dialog',d=>{ seen.push(d.message()); (answer(d.message())?d.accept():d.dismiss()).catch(()=>{}); }); return seen; };
const txn=(id,dt,inA,outA,bal,desc)=>({txn_id:id,txn_date:dt,description:desc||'거래',inflow_amt:inA,outflow_amt:outA,balance:bal,recv:'',branch:'',category:'기타비용',year_month:dt.slice(0,7)});
const csv=lines=>require('child_process').execFileSync('python3',['-c',"import sys;sys.stdout.buffer.write(sys.argv[1].encode('euc-kr'))",['거래내역조회,,,,,,','거래일시,적요,의뢰인/수취인,입금,출금,거래후잔액,거래점'].concat(lines).join('\n')]);

(async()=>{
  // ── AT-YR-14: 2026년 한 해만 있는 자료(오늘 2026-12-15) — 재계산 결과가 v5.0.0 과 같은가 ──
  { const sh=sheets0(); const t=await open('cashflow.html',sh,{today:'2026-12-15T10:00:00+09:00',wait:3500}); dialogs(t,()=>true);
    await t.page.click('#recalcBtn'); await t.page.waitForTimeout(3000);
    const rows=est(t).map(pick);
    if(process.env.CF_DUMP){ fs.writeFileSync(process.env.CF_DUMP,JSON.stringify(rows)); await t.close(); console.log('dumped '+rows.length); process.exit(0); }
    const y26=rows.filter(r=>r[0].startsWith('2026'));
    chk(y26.length===12&&y26.every(r=>!r[5].includes('출발'))&&t.errs.length===0,'AT-YR-14 2026년(기산 연도) 재계산: 12줄, 기준 문구에 출발 표기 없음',{n:y26.length,errs:t.errs});
    if(process.env.CF_BASE&&fs.existsSync(process.env.CF_BASE)){ const base=JSON.parse(fs.readFileSync(process.env.CF_BASE,'utf8')).filter(r=>r[0].startsWith('2026'));
      chk(JSON.stringify(base)===JSON.stringify(y26),'AT-YR-14 2026년 12줄의 입금 · 출금 · 부가세 · 잔액 · 기준 문구가 v5.0.0 과 같음',{base:base.slice(9),now:y26.slice(9)}); }
    else chk(false,'AT-YR-14 v5.0.0 결과 파일(CF_BASE)이 없어 비교하지 못함');
    { const y27=rows.filter(r=>r[0].startsWith('2027')), d26=y26[11];   // 저장되어 있던 2027년 줄(이전 버전이 계산, 1줄)은 2026년 12월 추정 잔액에서 이어지도록 함께 다시 계산된다
      chk(y27.length===12&&y27[0][5].includes('출발 전년 12월 추정 잔액')&&N(y27[0][4])===N(d26[4])+N(y27[0][1])-N(y27[0][2]),'2026년을 재계산하면 저장되어 있던 2027년도 이어서 계산(2026년 12월 추정 잔액에서 출발)',y27.slice(0,2)); }
    await t.close(); }

  // ── AT-YR-01 · 03 · 08: 2027-01-01, 통장 마지막 거래일 2026-12-10 — 사고 재현 ──
  let S;   // 이어서 쓰는 DB 모의 상태
  { const sh=sheets0(); const t=await open('cashflow.html',sh,{today:'2027-01-01T23:00:00+09:00',wait:3500}); dialogs(t,()=>true); S=t.sbState;
    const before=yearOf(est(t),'2026').map(pick);
    chk((await optsOf(t,'yearSel')).join()==='2026,2027'&&await t.page.inputValue('#yearSel')==='2026','AT-YR-08 연도 선택: 2026 · 2027년, 기본은 실잔액이 있는 가장 최근 달의 연도(2026)',await optsOf(t,'yearSel'));
    chk((await optsOf(t,'recalcYear')).join()==='2026,2027,2028'&&await t.page.inputValue('#recalcYear')==='2027','재계산 대상 연도: 기산 연도 ~ 내년, 기본 올해(2027)',await optsOf(t,'recalcYear'));
    await recalc(t);
    const after=est(t), y26=yearOf(after,'2026').map(pick), y27=yearOf(after,'2027');
    chk(JSON.stringify(y26)===JSON.stringify(before)&&before.length===2,'AT-YR-01 2027년 재계산 뒤 2026년 추정 줄이 그대로 남음(v5.0.0 에서는 지워졌다)',{before,y26});
    const d26=after.find(r=>r.year_month==='2026-12'), jan=y27[0];
    chk(y27.length===12&&N(jan.est_balance)===N(d26.est_balance)+N(jan.est_inflow)-N(jan.est_outflow)&&String(jan.pipeline_basis).includes('출발 전년 12월 추정 잔액'),
      'AT-YR-03 통장 마지막 거래일 2026-12-10: 2027년 1월 = 2026년 12월 추정 잔액 + 입금 − 출금, 기준 문구에 출발 표기',pick(jan));
    chk(y27.every((r,i)=>i===0||N(r.est_balance)===N(y27[i-1].est_balance)+N(r.est_inflow)-N(r.est_outflow)),'2027년 2 ~ 12월: 전월 추정 잔액에서 누적');
    chk((await toastOf(t)).includes('재계산 완료 (2027년)'),'완료 알림에 계산한 연도 표시',await toastOf(t));
    await t.page.selectOption('#yearSel','2027'); await t.page.waitForTimeout(300);
    const note=await t.page.locator('#estStartNote').innerText(), body=await t.page.locator('#cfTableBody').innerText();
    chk(note.includes('2026년 12월 추정 잔액에서 출발')&&note.includes('12월 통장 파일 등록 후 다시 계산'),'AT-YR-03 2027년을 보면 다시 계산하라는 안내 표시',note);
    chk(body.includes(N(jan.est_balance).toLocaleString('ko-KR')),'AT-YR-08 연도를 2027년으로 바꾸면 표에 2027년 추정 잔액',body.slice(0,120));
    await t.page.selectOption('#yearSel','2026'); await t.page.waitForTimeout(300);
    const body26=await t.page.locator('#cfTableBody').innerText(), vis=await t.page.locator('#estStartNote').isVisible();
    chk(body26.includes('35,850,000')&&!vis,'AT-YR-08 2026년으로 돌아오면 2026년 추정 잔액, 안내 없음',body26.slice(0,200));
    chk(dash(t).some(r=>r.year_month==='2026-11'&&String(r.accuracy_pct)==='95.1')&&dash(t).some(r=>r.year_month==='2027-01'),'재계산 뒤 정합도: 2026년 줄 유지, 2027년 줄 추가',dash(t).map(r=>r.year_month));
    chk(t.errs.length===0,'화면 오류 없음',t.errs); await t.close(); }

  // ── AT-YR-02 · 09 · 10: 12월 통장 파일을 올린 뒤(마지막 거래일 2026-12-31) ──
  { const t=await open('cashflow.html',{},{today:'2027-01-02T10:00:00+09:00',wait:3500,sbState:S,finCutover:true,cutover:false}); dialogs(t,()=>true);
    const file=csv(['2026-12-31 18:06:32,카드,,0,16400,79412214,자금결제부','2026-12-30 11:00:00,입금,에이생명,50797614,0,79428614,강남']);
    await t.page.setInputFiles('#csvFile',{name:'bank.csv',mimeType:'text/csv',buffer:file}); await t.page.waitForTimeout(1500);
    for(const sel of ['[onclick^="saveUnclassified"]','[onclick^="promptSaveToSheets"]']){ const b=t.page.locator(sel).first(); if(await b.count()&&await b.isVisible().catch(()=>false)){ await b.click(); await t.page.waitForTimeout(600); } }
    await t.page.waitForTimeout(5000);
    const d=dash(t);
    chk(d.some(r=>r.year_month==='2026-12'&&N(r.act_balance)===79412214)&&d.some(r=>r.year_month==='2026-11'&&String(r.accuracy_pct)==='95.1')&&d.filter(r=>r.year_month.startsWith('2027')).length===12,
      'AT-YR-10 통장 파일 저장 뒤 정합도: 2026년 유지(12월 실잔액 반영), 2027년 12줄 유지',d.map(r=>[r.year_month,r.act_balance]));
    chk(yearOf(est(t),'2026').length===2&&yearOf(est(t),'2027').length===12,'통장 파일 저장은 추정 줄을 바꾸지 않음');
    await t.page.selectOption('#yearSel','2027'); await t.page.waitForTimeout(300);
    const note=await t.page.locator('#estStartNote').innerText();
    chk(note.includes('2026년 말 실잔액이 확정되었습니다'),'12월 통장 파일 등록 뒤: 실잔액 확정 안내로 바뀜',note);
    await recalc(t,'2027');
    const y27=yearOf(est(t),'2027'), jan=y27[0];
    chk(N(jan.est_balance)===79412214+N(jan.est_inflow)-N(jan.est_outflow)&&String(jan.pipeline_basis).includes('출발 전년 말 실잔액 (2026-12-31 기준)'),
      'AT-YR-02 마지막 거래일 2026-12-31 · 12월 실잔액 79,412,214원: 2027년 1월 = 79,412,214 + 입금 − 출금',pick(jan));
    chk(!(await t.page.locator('#estStartNote').isVisible()),'실잔액에서 출발한 뒤에는 안내 없음');
    await t.page.locator('#cfTableBody tr').first().click(); await t.page.waitForTimeout(600);
    const modal=await t.page.locator('#detailBody').innerText();
    chk(modal.includes('전년 말 실잔액 (2026-12-31 기준)')&&modal.includes('79,412,214')&&modal.includes('검산 일치'),'AT-YR-09 2027년 1월 월 상세: 첫 줄 「전년 말 실잔액 (2026-12-31 기준)」 79,412,214원, 검산 일치',modal.slice(modal.indexOf('추정 잔액 구성'),modal.indexOf('추정 잔액 구성')+200));
    chk(t.errs.length===0,'화면 오류 없음',t.errs); await t.close(); }

  // ── AT-YR-05: 2028 · 2029년 1월 1일 ──
  for(const y of ['2028','2029']){
    const t=await open('cashflow.html',{},{today:`${y}-01-01T09:00:00+09:00`,wait:3500,sbState:S,finCutover:true,cutover:false}); dialogs(t,()=>true);
    const before=est(t).map(pick);
    chk(await t.page.inputValue('#recalcYear')===y,`${y}-01-01: 재계산 대상 기본값 ${y}년`);
    await recalc(t);
    const after=est(t), prev=after.find(r=>r.year_month===`${Number(y)-1}-12`), cur=yearOf(after,y);
    chk(JSON.stringify(after.filter(r=>r.year_month<`${y}-01`).map(pick))===JSON.stringify(before)&&cur.length===12,`AT-YR-05 ${y}년 재계산: 이전 연도 ${before.length}줄 그대로, ${y}년 12줄 추가`,{before:before.length,after:after.length});
    chk(N(cur[0].est_balance)===N(prev.est_balance)+N(cur[0].est_inflow)-N(cur[0].est_outflow),`AT-YR-05 ${y}년 1월은 ${Number(y)-1}년 12월 추정 잔액에서 이어짐(통장 거래가 ${Number(y)-1}년 말까지 없으므로)`,pick(cur[0]));
    chk((await optsOf(t,'yearSel')).includes(y)&&(await optsOf(t,'yearSel')).includes('2026')&&t.errs.length===0,`${y}년: 연도 선택에 2026 ~ ${y}년, 화면 오류 없음`,await optsOf(t,'yearSel'));
    await t.close(); }

  // ── AT-YR-06: 지난 연도 재계산(확인 창) + 뒤 연도 연동 ──
  { const sh=sheets0(); const t=await open('cashflow.html',sh,{today:'2027-01-01T23:00:00+09:00',wait:3500}); let yes=false; const seen=dialogs(t,()=>yes);
    await recalc(t); const b26=yearOf(est(t),'2026').map(pick), b27=yearOf(est(t),'2027').map(pick);   // 2027년은 2026년 12월 추정(35,850,000)에서 출발
    await recalc(t,'2026');
    chk(seen.some(m=>m.includes('2026년 추정을 현재 계획 기준으로 다시 계산합니다'))&&JSON.stringify(yearOf(est(t),'2026').map(pick))===JSON.stringify(b26)&&JSON.stringify(yearOf(est(t),'2027').map(pick))===JSON.stringify(b27),
      'AT-YR-06 지난 연도(2026) 재계산: 확인 창 표시, 취소하면 변동 없음',seen);
    yes=true; await recalc(t,'2026');
    const a=est(t), y26=yearOf(a,'2026'), y27=yearOf(a,'2027'), d26=y26[11];
    chk(y26.length===12&&y26[0].pipeline_basis==='기산 전'&&N(y26[2].est_balance)===20000000+N(y26[2].est_inflow)-N(y26[2].est_outflow),'AT-YR-06 확인하면 2026년 12줄로 갱신(1 · 2월 기산 전, 3월 = 기초 잔액 + 입금 − 출금)',y26.slice(0,3).map(pick));
    chk(y27.length===12&&N(y27[0].est_balance)===N(d26.est_balance)+N(y27[0].est_inflow)-N(y27[0].est_outflow)&&(N(d26.est_balance)!==35850000),'AT-YR-06 추정 잔액에서 출발한 2027년도 함께 갱신(새 2026년 12월 잔액에서 이어짐)',[pick(d26),pick(y27[0])]);
    chk((await toastOf(t)).includes('2026 · 2027년'),'완료 알림에 함께 계산한 연도 표시',await toastOf(t));
    chk(t.errs.length===0,'화면 오류 없음',t.errs); await t.close(); }

  // ── 이전 버전이 만든 2027년 줄(출발 표기 없음): 안내와 연동 ──
  { const sh=sheets0(); addRows(sh,'S08_DETAIL',[txn('TXN-20261231-001','2026-12-31 18:00:00','0','1000','40000000')]);
    const t=await open('cashflow.html',sh,{today:'2027-01-01T23:00:00+09:00',wait:3500}); dialogs(t,()=>true);
    await t.page.selectOption('#yearSel','2027'); await t.page.waitForTimeout(300);
    chk((await t.page.locator('#estStartNote').innerText()).includes('이전 버전에서 계산되어 출발 잔액이 맞지 않습니다'),'이전 버전이 계산한 2027년 줄: 다시 계산하라는 안내',await t.page.locator('#estStartNote').innerText());
    await recalc(t,'2026');
    const y27=yearOf(est(t),'2027');
    chk(y27.length===12&&String(y27[0].pipeline_basis).includes('출발 전년 말 실잔액')&&N(y27[0].est_balance)===40000000+N(y27[0].est_inflow)-N(y27[0].est_outflow),'2026년을 재계산하면 이전 버전의 2027년 줄도 함께 다시 계산(전년 말 실잔액 40,000,000원에서 출발)',pick(y27[0]));
    await t.close(); }

  // ── AT-YR-04: 전년 추정도 전년 말 실잔액도 없음 ──
  { const sh=sheets0(); setRows(sh,'S02',[]); setRows(sh,'S09',[]);
    const t=await open('cashflow.html',sh,{today:'2027-01-01T23:00:00+09:00',wait:3500}); dialogs(t,()=>true);
    await t.page.selectOption('#yearSel','2027'); await t.page.waitForTimeout(300);
    chk((await t.page.locator('#estStartNote').innerText()).includes('2027년 추정이 아직 없습니다'),'추정이 없는 연도: 재계산 안내 표시');
    await recalc(t);
    chk(est(t).length===0&&(await toastOf(t)).includes('2026년 추정을 먼저 재계산하세요'),'AT-YR-04 저장 없이 중단, 「2026년 추정을 먼저 재계산하세요」',{n:est(t).length,toast:await toastOf(t)});
    await t.close(); }

  // ── AT-YR-07: 자료를 읽지 못한 상태 ──
  { const sh=sheets0(); const t=await open('cashflow.html',sh,{today:'2027-01-01T23:00:00+09:00',wait:3000}); dialogs(t,()=>true);
    const before=JSON.stringify(est(t).map(pick));
    await t.page.route(/\/rest\/v1\/sales_estimate/,r=>r.abort()); await t.page.reload(); await t.page.waitForTimeout(3500);
    await recalc(t);
    chk(JSON.stringify(est(t).map(pick))===before&&(await toastOf(t)).includes('자료를 모두 읽지 못해 재계산을 중단'),'AT-YR-07 견적 자료를 읽지 못한 상태에서 재계산: 저장 없음, 사유 표시',await toastOf(t));
    await t.close(); }

  // ── AT-YR-11: 대시보드 현금 부족 알림 ──
  { const sh=sheets0(); const b='확정분만 · 계획 누적';
    setRows(sh,'S02',[{year_month:'2026-05',est_balance:'-3000000',pipeline_basis:b},{year_month:'2027-03',est_balance:'5000000',pipeline_basis:b},{year_month:'2027-06',est_balance:'-1000000',pipeline_basis:b},{year_month:'2028-01',est_balance:'-2000000',pipeline_basis:b}]);
    const t=await open('index.html',sh,{today:'2027-03-10T10:00:00+09:00',wait:3500});
    const txt=await t.page.evaluate(()=>document.body.innerText);
    chk(txt.includes('06월 현금 부족 예상')&&txt.includes('2028년 1월 현금 부족 예상')&&!txt.includes('05월 현금 부족 예상'),'AT-YR-11 대시보드: 지난 달(2026-05) 알림 없음, 올해 6월은 「06월」, 내년 1월은 「2028년 1월」',(txt.match(/[^\n]*현금 부족 예상[^\n]*/g)||[]).join(' / '));
    chk(t.errs.length===0,'대시보드: 화면 오류 없음',t.errs); await t.close(); }

  // ── AT-YR-12: 2027년에 청구 스케줄 생성 → 번호의 연도 ──
  { const sh=sheets0(); const t=await open('input.html',sh,{today:'2027-02-03T10:00:00+09:00',wait:3500}); dialogs(t,()=>true);
    const before=(t.sbState.t.fin_revenue||[]).map(r=>r.revenue_id), maxSeq=Math.max(...before.map(id=>Number(String(id).split('-').pop())||0));
    await t.page.click('button[onclick="openGenModal()"]'); await t.page.waitForTimeout(400);
    await t.page.selectOption('#genPrj','PRJ-2026-001'); await t.page.waitForTimeout(700);
    const ready=!(await t.page.locator('#genSaveBtn').isDisabled());
    if(ready){ await t.page.click('#genSaveBtn'); await t.page.waitForTimeout(3000); }
    const added=(t.sbState.t.fin_revenue||[]).map(r=>r.revenue_id).filter(id=>!before.includes(id));
    chk(ready&&added.length>0&&added.every(id=>/^REV-2027-\d{3,}$/.test(id))&&Math.min(...added.map(id=>Number(id.split('-').pop())))===maxSeq+1,'AT-YR-12 2027년에 만든 청구: 번호 「REV-2027-」 + 기존 번호에 이어지는 일련번호',{ready,added,maxSeq});
    chk(t.errs.length===0,'세금계산서: 화면 오류 없음',t.errs); await t.close(); }

  // ── 통장 거래가 2,000건을 넘어도 모두 읽고, 「읽기 범위(2,000행)」 경고가 없다 ──
  { const sh=sheets0(); let bal=30000000; const more=[];
    for(let m=1;m<=12;m++) for(let i=0;i<180;i++){ const mm=String(m).padStart(2,'0'), d=String(1+(i%28)).padStart(2,'0'); bal-=1000; more.push(txn(`TXN-2027${mm}${d}-${String(i).padStart(3,'0')}`,`2027-${mm}-${d} 10:${String(i%60).padStart(2,'0')}:00`,'0','1000',String(bal))); }
    addRows(sh,'S08_DETAIL',more);
    const t=await open('cashflow.html',sh,{today:'2028-01-03T10:00:00+09:00',wait:4500});
    const n=await t.page.evaluate(()=>detailAll.length), txt=await t.page.evaluate(()=>document.body.innerText);
    chk(n===more.length+4&&!/읽기 범위|2,000행/.test(txt)&&t.errs.length===0,'통장 거래 '+(more.length+4).toLocaleString('ko-KR')+'건: 모두 읽음, 읽기 범위 경고 없음',{n,errs:t.errs}); await t.close();
    const s=await open('settings.html',sh,{today:'2028-01-03T10:00:00+09:00',wait:3500}); await s.page.click('#integBtn'); await s.page.waitForTimeout(6000);
    const box=await s.page.locator('#integBox').innerText();
    chk(box.length>100&&!/읽기 한도|한도 \d|코드 이관/.test(box)&&s.errs.length===0,'설정 화면 데이터 점검: 끝까지 실행, 읽기 한도 항목과 「코드 이관」 안내 없음',{box:box.slice(0,200),errs:s.errs}); await s.close(); }

  console.log(`\n${fail?fail+' FAILED':'ALL PASS'} (${pass} ok)`); process.exit(fail?1:0);
})().catch(e=>{ console.error('시험 중단:',e); process.exit(2); });
