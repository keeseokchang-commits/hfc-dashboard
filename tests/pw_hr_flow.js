// tests/pw_hr_flow.js — 인력 화면 조작 시험(v4.6.0, Phase 3 설계서 §10: AT-HM-04 · AT-HD-01~10, 위험 R3).
// 사용자가 조작하는 순서를 그대로 따라간다: 의뢰 등록 → 요청 라인 → 발송 기록 → 후보 등록 → 단계 진행 → 승격 → 견적에 반영 → 종결, 거래처, 후보자, 원스톱 등록.
// 같은 시험을 두 환경에서 실행한다(tests/_hr_env.js):
//   HR_MODE=sheet HR_ROOT=<v4.5.0 소스>  node tests/pw_hr_flow.js   … 전환 전(시트) 기준 — 결과 요약을 HR_SNAP 파일에 저장
//   node tests/pw_hr_flow.js                                          … 전환 후(DB). HR_SNAP 파일이 있으면 전환 전 결과와 화면 내용을 비교한다(AT-HM-04)
// 전환 후에만 하는 시험(역할별 화면 · 동시 수정 · 이력서 파일 제한 · 전환 전 상태 · 시트 호출 0건)은 뒤쪽에 있다.
const path=require('path'), fs=require('fs'); const E=require('./_hr_env');
const MODE=process.env.HR_MODE||'db', ROOT=process.env.HR_ROOT||path.join(__dirname,'..'), SNAP=process.env.HR_SNAP||'/tmp/hfc_hr_flow_snapshot.json';
const HAS_INTAKE=fs.existsSync(path.join(ROOT,'intake.html'));   // v5.0.0: 「이력서 등록」 화면이 있는 버전인지
let pass=0, fail=0; const chk=(c,m,extra)=>{ console.log((c?'ok   ':'FAIL ')+m+(c||extra===undefined?'':' — '+extra)); c?pass++:fail++; };
const snap={};   // 화면에 보인 내용(전환 전후 비교용)
const txt=async(pg,sel)=>((await pg.page.locator(sel).first().textContent().catch(()=>''))||'').replace(/\s+/g,' ').trim();
const wait=(pg,ms)=>pg.page.waitForTimeout(ms||700);

function fixture(env){
  const S=env.SCH, d=env.F.make(), sh=env.F.byTab(d);
  const row=(k,o)=>S.HEADERS[k].map(h=>o[h]===undefined?'':String(o[h]));
  sh[S.R.S01[0]]=[S.HEADERS.S01.slice(),row('S01',{pipeline_id:'PL-2026-001',opportunity:'A생명 차세대',client:'A생명',end_client:'A생명',probability:'50',contract_amount:'120000000',expected_start:'2027-01-01',expected_end:'2027-06-30',status:'기회',created_at:'2026-11-01',biz_type:'인력공급'})];
  sh[S.R.S03[0]]=[S.HEADERS.S03.slice(),row('S03',{project_id:'PRJ-2026-001',project_name:'A생명 차세대',client:'A생명',end_client:'A생명',contract_amount:'120000000',start_date:'2027-01-01',end_date:'2027-06-30',status:'수주',pipeline_id:'PL-2026-001'})];
  sh[S.R.S12[0]]=[S.HEADERS.S12.slice()]; sh[S.R.S14[0]]=[S.HEADERS.S14.slice()];
  sh[S.R.S11[0]]=[S.HEADERS.S11.slice(),row('S11',{set_id:'SET-1',set_name:'기본',grade:'고급',sell_price:'12000000',buy_price:'9500000',is_default:'Y'})];
  return sh;
}
// 인력 코드 목록(전환 전 = 설정 시트, 전환 후 = hr_code)
function codes(env,cat){
  if(env.mode==='db') return env.sb.t.hr_code.filter(c=>c.category===cat).map(c=>({code_id:c.code_id,name:c.setting_key}));
  const v=env.sheets[env.SCH.R.S10[0]], h=v[0]; return v.slice(1).filter(r=>r[h.indexOf('category')]===cat).map(r=>({code_id:r[h.indexOf('code_id')]||'',name:r[h.indexOf('setting_key')]}));
}
const YEAR=new Date(Date.now()+9*3600*1000).toISOString().slice(0,4), TODAY=new Date(Date.now()+9*3600*1000).toISOString().slice(0,10);

(async()=>{
  const env=E.make({root:ROOT,mode:MODE}); E.seed(env,fixture(env)); const R=k=>E.rows(env,k);
  console.log(`── 인력 화면 조작 시험 · 환경: ${MODE==='db'?'전환 후(DB)':'전환 전(시트)'} · 소스: ${path.basename(ROOT)} ──`);
  let pg;

  // ── 1. 의뢰 대장 ──
  pg=await E.open(env,'request.html');
  await pg.page.waitForSelector('#listBox tr[data-id]',{timeout:8000}).catch(()=>{});
  snap.list=await pg.page.$$eval('#listBox tr[data-id]',trs=>trs.map(tr=>[...tr.children].map(td=>td.textContent.trim()).join(' | ')));
  snap.listCount=await txt(pg,'#listCount'); snap.today=await txt(pg,'#todayBox'); snap.kpis=await txt(pg,'#kpis'); snap.alerts=await txt(pg,'#alertBox');
  chk(snap.list.length===3&&snap.listCount==='3건','의뢰 대장: 의뢰 3건 표시',JSON.stringify(snap.list));
  chk(snap.list.some(x=>x.startsWith('REQ-2026-001')&&x.includes('A생명 차세대')&&x.includes('인터뷰')),'의뢰 대장: 상태(후보 단계 기준) · 프로젝트명 표시');
  chk(snap.list.some(x=>x.startsWith('REQ-2026-002')&&x.includes('실패')),'의뢰 대장: 실패 처리한 의뢰 표시');
  chk(!!snap.today&&!!snap.kpis&&!!snap.alerts,'의뢰 대장: 오늘 할 일 · 요약 · 알림 표시');
  chk(pg.errs.length===0,'의뢰 대장: 화면 오류 없음',pg.errs.join(' / '));
  await pg.close();

  // ── 2. 새 의뢰 빠른 등록(의뢰 + 필요 인력 한 줄) ──
  pg=await E.open(env,'request-detail.html?new=1');
  await pg.page.click('#btnManual').catch(()=>{});   // v5.3.0: 새 의뢰는 붙여넣기 한 칸에서 시작한다
  await pg.page.waitForSelector('#qlRoles .hr-chip[data-role]',{timeout:8000}).catch(()=>{});
  { const all=await pg.page.$$eval('#qlRoles .hr-chip[data-role]',e=>e.map(x=>x.dataset.role)), have=new Set(codes(env,'role').filter(c=>c.code_id).map(c=>c.name));
    snap.newRoles=all.filter(x=>have.has(x)); }   // 코드 번호가 없는 코드 줄은 이전 대상이 아니다(3-A 미리보기의 「번호가 비어 건너뛴 행」) — 비교에서 제외
  await pg.page.fill('#fAlias','시험 의뢰'); await pg.page.selectOption('#fRequester','PTY-004');
  await pg.page.click('#qlRoles .hr-chip[data-role="개발"]'); await pg.page.selectOption('#qlGrade','고급'); await pg.page.fill('#qlHc','1');
  await pg.page.click('#btnSaveInfo'); await pg.page.waitForFunction(()=>location.search.includes('id='),null,{timeout:8000}).catch(()=>{}); await wait(pg,900);
  const NEW=`REQ-${YEAR}-00${YEAR==='2026'?4:1}`;
  let rq=R('S32').find(x=>x.alias==='시험 의뢰'), ln=rq&&R('S33').find(x=>x.request_id===rq.request_id);
  chk(!!rq&&rq.request_id===NEW&&rq.closed_state==='진행'&&rq.requester_party_id==='PTY-004'&&rq.received_at===TODAY,'AT-HD-04 의뢰 등록: 번호 발급('+NEW+') · 진행 상태 · 접수일',JSON.stringify(rq));
  chk(!!ln&&ln.line_id==='LN-0003'&&ln.role_codes==='RL-002'&&ln.grade==='고급'&&ln.headcount==='1'&&ln.line_no==='1','의뢰 등록: 필요 인력 한 줄이 요청 라인으로 저장(역할은 코드 번호로 보관)',JSON.stringify(ln));
  chk(!!rq&&/^\d{4}-\d{2}-\d{2}/.test(rq.created_at)&&!!rq.updated_at,'의뢰 등록: 등록일 · 수정 일시 기록');
  chk((await txt(pg,'#topId'))===NEW&&(await txt(pg,'#statusBadge'))==='접수','의뢰 상세: 등록 직후 번호와 상태(접수) 표시');
  const LID=ln?ln.line_id:'';

  // ── 3. 요청 라인 수정 ──
  const card=pg.page.locator(`#lineBox [data-line="${LID}"]`);
  await card.locator('.lc-hc').fill('2'); await card.locator('.lc-sell').fill('1,200'); await card.locator('.lc-buy').fill('950');
  await card.locator('.lc-ind').selectOption('보험');
  await card.locator('[data-act="saveLine"]').click(); await wait(pg,900);
  ln=R('S33').find(x=>x.line_id===LID);
  chk(!!ln&&ln.headcount==='2'&&ln.rate_sell==='12000000'&&ln.rate_buy_target==='9500000'&&ln.industry==='IN-001','요청 라인 수정: 인원 · 단가(만원 → 원) · 업종(코드) 저장',JSON.stringify(ln));
  chk((await card.locator('.lc-margin').textContent()).trim()==='250','요청 라인: 마진 표시(판매 − 매입 목표 = 250만원)');
  // 라인 추가 후 삭제(쓰이지 않는 라인만 삭제)
  await pg.page.click('#btnAddLine'); const nc=pg.page.locator('#lineBox [data-new="1"]');
  await nc.locator('.hr-chip[data-role="PM"]').click(); await nc.locator('.lc-grade').selectOption('특급'); await nc.locator('.lc-hc').fill('1');
  await nc.locator('[data-act="saveLine"]').click(); await wait(pg,900);
  const L2=R('S33').find(x=>x.request_id===NEW&&x.line_no==='2');
  chk(!!L2&&L2.line_id==='LN-0004'&&L2.role_codes==='RL-001','요청 라인 추가: 번호 이어서 발급(LN-0004)',JSON.stringify(L2));
  await pg.page.locator(`#lineBox [data-line="LN-0004"] [data-act="deleteLine"]`).click(); await wait(pg,900);
  chk(!R('S33').some(x=>x.line_id==='LN-0004'),'요청 라인 삭제: 후보 · 발송 기록이 없는 라인 삭제');

  // ── 4. 서치업체 발송 기록 · 회신 저장 ──
  await pg.page.click('#spChips [data-sp="PTY-003"]').catch(()=>{}); await pg.page.click('#btnSend'); await wait(pg,1000);
  let od=R('S34').find(x=>x.request_id===NEW);
  chk(!!od&&od.order_id==='ORD-00002'&&od.party_id==='PTY-003'&&od.line_id===LID&&od.reply_state==='대기'&&od.sent_at===TODAY&&od.offered_rate_buy==='9500000','AT-HD-04 발송 기록 저장: 번호(ORD-00002) · 업체 · 라인 · 대기 · 제시 단가',JSON.stringify(od));
  chk((await txt(pg,'#statusBadge'))==='탐색','의뢰 상세: 발송 뒤 상태가 「탐색」으로 자동 계산');
  const oc=pg.page.locator('#orderBox [data-order="ORD-00002"]');
  await oc.locator('.oc-state').selectOption('후보 추천'); await oc.locator('.oc-memo').fill('2명 추천 예정'); await oc.locator('[data-oact="save"]').click(); await wait(pg,900);
  od=R('S34').find(x=>x.order_id==='ORD-00002');
  chk(!!od&&od.reply_state==='후보 추천'&&od.replied_at===TODAY&&od.memo==='2명 추천 예정','회신 저장: 상태를 바꾸면 회신일 = 오늘',JSON.stringify(od));
  await pg.close();

  // ── 5. 후보 등록(후보 선택 화면) ──
  pg=await E.open(env,'candidate-add.html?line='+LID);
  await pg.page.waitForSelector('[data-act="pick"]',{timeout:8000}).catch(()=>{});
  snap.pickList=await pg.page.$$eval('[data-act="pick"]',b=>b.map(x=>x.dataset.id).sort());
  chk(snap.pickList.includes('PSN-0001')&&!snap.pickList.includes('PSN-0003'),'후보 선택: 라인 조건에 맞는 후보 표시, 합쳐서 숨긴 인력은 제외',snap.pickList.join());
  await pg.page.click('[data-act="pick"][data-id="PSN-0001"]'); await pg.page.waitForSelector('#fVia',{timeout:5000}).catch(()=>{});
  await pg.page.selectOption('#fVia','PTY-003'); await pg.page.fill('#fBuy','900'); await pg.page.click('#btnReg'); await pg.page.waitForSelector('#doneMsg',{timeout:8000}).catch(()=>{});
  let cd=R('S31').find(x=>x.line_id===LID), lg=cd?R('S38').filter(x=>x.cand_id===cd.cand_id):[];
  chk(!!cd&&cd.cand_id==='CND-00003'&&cd.person_id==='PSN-0001'&&cd.via_party_id==='PTY-003'&&cd.stage==='추천수령'&&cd.rate_buy==='9000000'&&cd.order_id==='ORD-00002'&&cd.resume_file_id==='FIL-00001','AT-HD-04 후보 등록: 번호(CND-00003) · 경로 · 단가 · 발송 건 · 이력서 연결',JSON.stringify(cd));
  chk(lg.length===1&&lg[0].log_id==='STG-000004'&&lg[0].stage==='추천수령'&&lg[0].stage_date===TODAY,'후보 등록: 단계 기록(추천수령) 1건',JSON.stringify(lg));
  chk((await txt(pg,'#doneMsg')).includes('홍길동'),'후보 등록: 완료 안내 표시');
  // 같은 라인 · 같은 후보 · 같은 경로는 다시 등록하지 않는다
  await pg.page.click('[data-act="again"]').catch(()=>{}); await pg.page.click('[data-act="pick"][data-id="PSN-0001"]'); await pg.page.waitForSelector('#fVia',{timeout:5000}).catch(()=>{});
  await pg.page.selectOption('#fVia','PTY-003'); await pg.page.click('#btnReg'); await wait(pg,900);
  chk(R('S31').filter(x=>x.line_id===LID).length===1&&(await txt(pg,'#fViaErr'))!=='','후보 등록: 같은 라인 · 후보 · 경로의 중복 등록 거절');
  chk(pg.errs.length===0,'후보 선택: 화면 오류 없음',pg.errs.join(' / '));
  await pg.close();
  const CID=cd?cd.cand_id:'';

  // ── 6. 후보 단계 진행 ──
  pg=await E.open(env,'request-detail.html?id='+NEW);
  await pg.page.waitForSelector(`#candBox [data-cand="${CID}"]`,{timeout:8000}).catch(()=>{});
  const cc=()=>pg.page.locator(`#candBox [data-cand="${CID}"]`);
  chk((await cc().locator('[data-curstage]').textContent()).includes('추천수령'),'후보 단계: 현재 단계 표시(추천수령)');
  await cc().locator('[data-cact="next"]').first().click(); await wait(pg,1000);
  cd=R('S31').find(x=>x.cand_id===CID);
  chk(cd.stage==='회신'&&R('S38').filter(x=>x.cand_id===CID).length===2,'AT-HD-04 다음 단계 ▶: 후보 단계(회신)와 단계 기록이 함께 저장');
  await cc().locator('[data-cact="next"][data-next="인터뷰"]').click(); await wait(pg,1000);
  cd=R('S31').find(x=>x.cand_id===CID); lg=R('S38').filter(x=>x.cand_id===CID);
  chk(cd.stage==='인터뷰'&&lg.length===3&&lg[2].stage==='인터뷰'&&lg[2].log_id==='STG-000006','단계 건너뛰기(→ 인터뷰): 단계 기록 번호가 이어짐(STG-000006)',JSON.stringify(lg.map(x=>x.log_id+':'+x.stage)));
  chk((await txt(pg,'#statusBadge'))==='인터뷰','의뢰 상세: 후보 단계에 따라 의뢰 상태가 「인터뷰」');
  // 다른 단계로 변경: 탈락(사유 필수) → 다시 인터뷰(사유 비움)
  await cc().locator('[data-cdet] summary').click(); await cc().locator('.cc-stage').selectOption('탈락'); await cc().locator('[data-cact="stage"]').click(); await wait(pg,500);
  chk(R('S31').find(x=>x.cand_id===CID).stage==='인터뷰'&&(await cc().locator('.cc-msg').textContent()).includes('사유'),'단계 저장: 탈락은 사유를 고르지 않으면 저장하지 않음');
  await cc().locator('.cc-fail').selectOption('후보 부족'); await cc().locator('.cc-memo').fill('단가 불일치'); await cc().locator('[data-cact="stage"]').click(); await wait(pg,1000);
  cd=R('S31').find(x=>x.cand_id===CID); lg=R('S38').filter(x=>x.cand_id===CID);
  chk(cd.stage==='탈락'&&cd.fail_reason_code==='FR-001'&&lg.length===4&&lg[3].memo==='단가 불일치','AT-HD-05 탈락: 사유(코드 번호)와 메모가 든 단계 기록 저장',JSON.stringify(cd.fail_reason_code));
  await cc().locator('[data-cdet] summary').click(); await cc().locator('.cc-stage').selectOption('인터뷰'); await cc().locator('.cc-ivtype').selectOption('대면'); await cc().locator('[data-cact="stage"]').click(); await wait(pg,1000);
  cd=R('S31').find(x=>x.cand_id===CID);
  chk(cd.stage==='인터뷰'&&cd.fail_reason_code===''&&cd.interview_type==='대면'&&R('S38').filter(x=>x.cand_id===CID).length===5,'AT-HD-05 탈락에서 인터뷰로 되돌림: 사유를 비우고 인터뷰 유형 저장, 단계 기록은 지우지 않고 추가');

  // ── 7. 사업기회 승격 · 견적에 반영 ──
  chk(!(await pg.page.locator('#btnPromote').isDisabled()),'승격: 후보가 인터뷰 단계이면 「사업기회 승격」 사용 가능');
  await pg.page.click('#btnPromote'); await pg.page.waitForSelector('#prmName',{timeout:8000}).catch(()=>{});
  chk((await pg.page.inputValue('#prmName'))==='시험 의뢰'&&(await pg.page.inputValue('#prmRoute'))==='A생명'&&(await pg.page.inputValue('#prmClient'))==='','승격: 이름과 통로 회사(요청자)가 의뢰 내용으로 채워지고 계약 창구는 빈칸(v5.2.0)');
  snap.promoteLinkOptions=await pg.page.$$eval('#prmSel option',o=>o.length);
  await pg.page.click('#prmDo'); await wait(pg,1200);
  rq=R('S32').find(x=>x.request_id===NEW); const PL=rq.pipeline_id, pl=R('sales_pipeline').find(x=>x.pipeline_id===PL);
  chk(/^PL-\d{4}-002$/.test(PL)&&!!pl&&pl.status==='기회'&&pl.biz_type==='인력공급'&&pl.opportunity==='시험 의뢰'&&pl.client===''&&pl.route_party_id===rq.requester_party_id&&Number(pl.contract_amount)===0,'AT-HD-04 승격: 사업기회 1건 등록(기회 · 인력공급 · 계약금액 비움)과 의뢰에 번호 기록',PL+' '+JSON.stringify(pl));
  chk((await txt(pg,'#promoteHelp')).includes(PL)&&(await pg.page.locator('#btnPromote').isDisabled()),'승격 후: 연결된 사업기회 번호 표시, 다시 승격할 수 없음');
  await cc().locator('[data-cact="next"][data-next="선정"]').click(); await wait(pg,1000);
  chk(R('S31').find(x=>x.cand_id===CID).stage==='선정'&&!(await pg.page.locator('#btnEstimate').isDisabled()),'선정 단계: 「견적에 반영」 사용 가능');
  await pg.page.click('#btnEstimate'); await pg.page.waitForSelector('#prmEstDo',{timeout:8000}).catch(()=>{});
  await pg.page.click('#prmEstDo'); await wait(pg,1200);
  const es=R('sales_estimate').filter(x=>x.pipeline_id===PL);
  chk(es.length===1&&es[0].item_name==='홍길동'&&es[0].comp_type==='인건비'&&Number(es[0].unit_price)===12000000&&Number(es[0].buy_price)===9000000&&es[0].grade==='고급','견적에 반영: 선정 후보가 인건비 행으로 추가(매출 = 라인 단가, 매입 = 후보 단가)',JSON.stringify(es));
  await pg.page.click('#btnEstimate'); await pg.page.waitForSelector('#prmEstDo,.hr-notice',{timeout:8000}).catch(()=>{}); await wait(pg,500);
  chk(await pg.page.locator('.prmChk').first().isDisabled(),'견적에 반영: 이미 견적에 있는 후보는 다시 고를 수 없음');

  // ── 8. 의뢰 종결(실패) · 되돌리기 · 메모 ──
  await pg.page.fill('#fMemo','시험 메모'); await pg.page.click('#btnSaveMemo'); await wait(pg,900);
  chk(R('S32').find(x=>x.request_id===NEW).memo==='시험 메모','메모 저장');
  await pg.page.click('#btnFail'); await pg.page.selectOption('#closeReason','후보 부족'); await pg.page.click('#btnCloseDo'); await wait(pg,1000);
  rq=R('S32').find(x=>x.request_id===NEW);
  chk(rq.closed_state==='실패'&&rq.fail_reason_code==='FR-001'&&(await txt(pg,'#statusBadge'))==='실패','AT-HD-05 의뢰 종결(실패): 상태와 실패 사유(코드 번호) 저장');
  chk(R('sales_pipeline').find(x=>x.pipeline_id===PL).status==='기회','의뢰 종결: 승격된 사업기회는 바꾸지 않음(영업 화면에서 처리)');
  await pg.page.click('#btnReopen'); await wait(pg,1000);
  rq=R('S32').find(x=>x.request_id===NEW);
  chk(rq.closed_state==='진행'&&rq.fail_reason_code==='','진행으로 되돌리기: 실패 사유를 비움');
  chk(pg.errs.length===0,'의뢰 상세: 화면 오류 없음',pg.errs.join(' / '));
  await pg.close();

  // ── 9. 원스톱 등록(거래처 · 코드를 화면을 떠나지 않고 등록) ──
  pg=await E.open(env,'request-detail.html?new=1');
  await pg.page.click('#btnManual').catch(()=>{});
  await pg.page.waitForSelector('#qlRoles [data-newrole]',{timeout:8000}).catch(()=>{});
  await pg.page.selectOption('#fRequester','__new__'); await pg.page.waitForSelector('#hq_name',{timeout:5000}).catch(()=>{});
  await pg.page.fill('#hq_name','새 고객사'); await pg.page.click('[data-hq="save"]'); await wait(pg,1000);
  let pt=R('S27').find(x=>x.name==='새 고객사');
  chk(!!pt&&pt.party_id==='PTY-005'&&pt.roles==='통로 회사'&&pt.is_active==='Y'&&(await pg.page.inputValue('#fRequester'))==='PTY-005','AT-HD-08 거래처 즉시 등록: 번호(PTY-005) 발급 후 바로 선택',JSON.stringify(pt));
  await pg.page.selectOption('#fRequester','__new__'); await pg.page.waitForSelector('#hq_name',{timeout:5000}).catch(()=>{});
  await pg.page.fill('#hq_name','새고객사'); await pg.page.click('[data-hq="save"]'); await wait(pg,800);
  chk((await txt(pg,'[data-hq-msg]')).includes('이미 있습니다')&&R('S27').filter(x=>x.name.replace(/\s/g,'')==='새고객사').length===1,'AT-HD-08 같은 이름(공백 무시)의 거래처는 새로 만들지 않음');
  await pg.page.click('[data-hq="cancel"]');
  await pg.page.click('#qlRoles [data-newrole]'); await pg.page.waitForSelector('#hq_name',{timeout:5000}).catch(()=>{});
  await pg.page.fill('#hq_name','아키텍트'); await pg.page.click('[data-hq="save"]'); await wait(pg,1000);
  let cs=codes(env,'role');
  chk(cs.some(c=>c.name==='아키텍트'&&c.code_id==='RL-004')&&(await pg.page.locator('#qlRoles .hr-chip[data-role="아키텍트"]').count())===1,'AT-HD-08 역할 코드 즉시 등록: 코드 번호(RL-004) 자동 발급 후 바로 선택지에 표시',JSON.stringify(cs));
  await pg.page.click('#qlRoles [data-newrole]'); await pg.page.waitForSelector('#hq_name',{timeout:5000}).catch(()=>{});
  await pg.page.fill('#hq_name','아키텍트'); await pg.page.click('[data-hq="save"]'); await wait(pg,800);
  chk((await txt(pg,'[data-hq-msg]')).includes('이미 있습니다')&&codes(env,'role').filter(c=>c.name==='아키텍트').length===1,'AT-HD-08 같은 이름의 코드는 새로 만들지 않음');
  await pg.page.click('[data-hq="cancel"]');
  // 새로 만든 역할로 의뢰를 등록하면 코드 번호로 저장된다
  await pg.page.fill('#fAlias','원스톱 의뢰'); if(!(await pg.page.locator('#qlRoles .hr-chip.on[data-role="아키텍트"]').count())) await pg.page.click('#qlRoles .hr-chip[data-role="아키텍트"]'); await pg.page.selectOption('#qlGrade','중급'); await pg.page.fill('#qlHc','1');
  await pg.page.click('#btnSaveInfo'); await pg.page.waitForFunction(()=>location.search.includes('id='),null,{timeout:8000}).catch(()=>{}); await wait(pg,900);
  const r2=R('S32').find(x=>x.alias==='원스톱 의뢰'), l2=r2&&R('S33').find(x=>x.request_id===r2.request_id);
  chk(!!r2&&r2.requester_party_id==='PTY-005'&&!!l2&&l2.role_codes==='RL-004','원스톱: 방금 등록한 거래처 · 역할로 의뢰 저장(역할은 새 코드 번호)',JSON.stringify(l2));
  // 발송 기록이 없는 의뢰는 삭제할 수 있다(요청 라인 포함)
  await pg.page.click('#btnDeleteReq'); await wait(pg,1500);
  chk(!R('S32').some(x=>x.alias==='원스톱 의뢰')&&!R('S33').some(x=>l2&&x.line_id===l2.line_id),'의뢰 삭제: 발송 기록 · 후보가 없는 의뢰와 요청 라인 삭제');
  await pg.close();

  // ── 10. 거래처 관리 ──
  pg=await E.open(env,'party.html');
  await pg.page.waitForSelector('#partyList',{timeout:8000}).catch(()=>{}); await wait(pg,500);
  snap.partyList=(await txt(pg,'#partyList')).slice(0,400);
  await pg.page.click('#btnNewParty'); await pg.page.fill('#pfName','새 서치업체'); await pg.page.locator('#pfRoles .hr-chip',{hasText:'매입처'}).first().click();
  await pg.page.fill('#pfPhone','02-000-0000'); await pg.page.click('#btnSaveParty'); await wait(pg,1000);
  pt=R('S27').find(x=>x.name==='새 서치업체');
  chk(!!pt&&pt.party_id==='PTY-006'&&pt.roles==='매입처'&&pt.main_phone==='02-000-0000','거래처 등록: 번호(PTY-006) · 역할 · 전화',JSON.stringify(pt));
  await pg.page.fill('#pfMemo','메모 수정'); await pg.page.click('#btnSaveParty'); await wait(pg,1000);
  chk(R('S27').find(x=>x.party_id==='PTY-006').memo==='메모 수정','거래처 수정: 바뀐 칸만 저장');
  await pg.page.fill('#cfName','김담당'); await pg.page.fill('#cfPhone','010-2222-3333'); await pg.page.click('#btnSaveContact'); await wait(pg,1000);
  const pc=R('S36').find(x=>x.party_id==='PTY-006');
  chk(!!pc&&pc.pcontact_id==='PCT-0002'&&pc.name==='김담당'&&pc.phone==='010-2222-3333','담당자 등록: 번호(PCT-0002)',JSON.stringify(pc));
  await pg.page.click('#btnHideParty'); await wait(pg,1000);
  chk(R('S27').find(x=>x.party_id==='PTY-006').is_active==='N','거래처 숨김');
  chk(pg.errs.length===0,'거래처 관리: 화면 오류 없음',pg.errs.join(' / '));
  await pg.close();

  // ── 11. 후보자 관리 · 후보자 상세 ──
  pg=await E.open(env,'candidate.html');
  await pg.page.waitForSelector('a[data-name]',{timeout:8000}).catch(()=>{}); await wait(pg,600);
  snap.candNames=await pg.page.$$eval('a[data-name]',a=>a.map(x=>x.textContent.trim()).sort());
  chk(snap.candNames.join()==='김개발,홍길동','AT-HM-04 후보자 목록: 숨긴 인력을 뺀 2명 표시',snap.candNames.join());
  chk(pg.errs.length===0,'후보자 관리: 화면 오류 없음',pg.errs.join(' / '));
  await pg.close();
  pg=await E.open(env,'candidate-detail.html?id=PSN-0001&tab=contact');
  await pg.page.waitForSelector('#nSummary',{timeout:8000}).catch(()=>{});
  snap.candTitle=(await txt(pg,'main')).includes('홍길동');
  chk(snap.candTitle,'후보자 상세: 이름 표시');
  const before26=R('S26').length;
  await pg.page.fill('#nSummary','투입 가능 시기 재확인'); await pg.page.click('[data-act="saveTouch"]'); await wait(pg,1200);
  const ct=R('S26').find(x=>x.summary==='투입 가능 시기 재확인');
  chk(R('S26').length===before26+1&&!!ct&&ct.contact_id==='CT-000002'&&ct.person_id==='PSN-0001'&&ct.contact_date===TODAY,'접촉 이력 등록: 번호(CT-000002)',JSON.stringify(ct));
  // 접촉 + 현행 프로젝트를 함께 저장(진행 중인 프로젝트를 종료로 바꾸고 새로 등록 — 여러 행을 함께 기록하는 저장)
  await pg.page.waitForSelector('#nSummary',{timeout:8000}).catch(()=>{});
  await pg.page.fill('#nSummary','새 프로젝트 투입 확인'); await pg.page.check('#nCurOn'); await pg.page.fill('#nClient','B손보'); await pg.page.fill('#nProject','계약 시스템'); await pg.page.fill('#nStart','2027-07'); await pg.page.fill('#nEnd','2027-12');
  await pg.page.selectOption('#nKind','HFC 투입'); await wait(pg,900);
  snap.projOptions=await pg.page.$$eval('#nProjId option',o=>o.map(x=>x.value+'|'+x.textContent.trim()));
  chk(snap.projOptions.some(x=>x.startsWith('PRJ-2026-001|A생명 차세대')),'투입 등록: 「HFC 프로젝트 연결」 목록에 프로젝트 번호 · 이름 표시',snap.projOptions.join(' / '));
  await pg.page.selectOption('#nProjId','PRJ-2026-001');
  await pg.page.click('[data-act="saveTouch"]'); await wait(pg,1500);
  const as=R('S25'), newA=as.find(x=>x.project_name==='계약 시스템'), oldA=as.find(x=>x.assign_id==='ASG-00001'), ct2=R('S26').find(x=>x.summary==='새 프로젝트 투입 확인');
  chk(!!newA&&newA.assign_id==='ASG-00002'&&newA.status==='진행'&&newA.project_id==='PRJ-2026-001'&&newA.end_ym==='2027-12'&&oldA.status==='종료'&&!!ct2&&ct2.assign_id==='ASG-00002'&&newA.source_contact_id===ct2.contact_id,'AT-HD-07 접촉 + 현행 프로젝트: 기존 프로젝트 종료 · 새 투입 등록 · 접촉 이력이 서로 연결되어 함께 저장',JSON.stringify({newA:newA&&[newA.assign_id,newA.status,newA.source_contact_id],old:oldA&&oldA.status,ct:ct2&&[ct2.contact_id,ct2.assign_id]}));
  chk(pg.errs.length===0,'후보자 상세: 화면 오류 없음',pg.errs.join(' / '));
  await pg.close();

  // v5.0.0(Phase 5 결정 D1): 「이력서 등록」 화면을 삭제했다 — 이 구간은 화면이 있는 과거 버전(전환 전 기준 실행)에서만 수행한다.
  if(HAS_INTAKE){
  // ── 12-A. 이력서 결과 가져오기(이력서 한 건에 인력 · 역할 · 기술 · 경력 · 학력 · 파일 기록 · 연락처를 함께 기록) ──
  const PAY={schema:'hfc-resume-import/1',resumes:[
    {file:{file_name:'이신규_이력서.pdf',drive_file_id:'drvA',file_hash:'aaaa1111aaaa1111',received_at:TODAY,source_party_id:'PTY-003'},status:'성공',
     person:{name:'이신규',birth_date:'1985-05-05',gender:'남',grade_reported:'고급',career_years_reported:'9.5',summary:'백엔드 개발'},private:{mobile:'010-7777-8888',email:'lee@example.com',rid_head7:'8505051'},
     roles:[{role_code:'개발',level:'주력',basis:'10년 개발'}],skills:[{skill_type:'언어',skill_name:'Kotlin',level:'상'},{skill_type:'DBMS',skill_name:'Oracle',level:'중'}],
     careers:[{kind:'프로젝트',employer:'프리랜서',client_name:'C카드',project_name:'결제 개편',industry:'보험',role_text:'개발',role_codes:'개발',start_ym:'2023-01',end_ym:'2023-12',tasks:'결제 API'},
              {kind:'회사재직',employer:'D소프트',start_ym:'2015-03',end_ym:'2022-12',tasks:'SI 개발'}],
     certs:[{kind:'자격',name:'SQLD',org:'한국데이터산업진흥원',cert_date:'2016-06'}]},
    {file:{file_name:'홍길동_이력서_v2.pdf',drive_file_id:'drvB',file_hash:'bbbb2222bbbb2222',received_at:TODAY,source_party_id:'PTY-003'},status:'성공',
     person:{name:'홍길동',birth_date:'1980-01-01',grade_reported:'특급',career_years_reported:'13'},private:{},
     roles:[{role_code:'개발',level:'주력',basis:'새 근거'},{role_code:'PM',level:'가능',basis:'PM 2회'}],skills:[{skill_type:'언어',skill_name:'Java',level:'상'},{skill_type:'언어',skill_name:'Go',level:'중'}],
     careers:[{kind:'프로젝트',employer:'프리랜서',client_name:'E은행',project_name:'여신 재구축',start_ym:'2025-01',end_ym:'2025-10',tasks:'여신'}],certs:[]}]};
  pg=await E.open(env,'intake.html');
  await pg.page.waitForSelector('#impText',{state:'attached',timeout:8000}).catch(()=>{}); await wait(pg,1200);
  if(process.env.HR_DBG) console.log('DBG S20',JSON.stringify(R('S20').map(x=>[x.person_id,x.name,x.is_active,x.merged_into])));
  const cnt0=Object.fromEntries(['S20','S21','S22','S23','S24','S28','S39','S37'].map(k=>[k,R(k).length]));
  await pg.page.evaluate(()=>{ const d=document.getElementById('secImport'); if(d) d.open=true; });
  await pg.page.fill('#impText',JSON.stringify(PAY)); await pg.page.click('#btnPreview'); await wait(pg,1500);
  snap.impPreview=(await txt(pg,'#impResult')).replace(/DRY-[A-Z0-9-]+/g,'').replace(/^미리보기 — [^.]*\./,'').slice(0,300);   // 첫 문장은 v4.6.0 에서 「시트」 표현을 뺐다(내용 비교에서 제외)
  chk(Object.keys(cnt0).every(k=>R(k).length===cnt0[k])&&!(await pg.page.locator('#btnImport').isDisabled()),'이력서 가져오기 미리보기: 아무것도 저장하지 않고 결과만 표시');
  await pg.page.click('#btnImport'); await wait(pg,3500);
  { const d=k=>R(k).length-cnt0[k]; const np=R('S20').find(x=>x.name==='이신규'), f1=R('S28').find(x=>x.drive_file_id==='drvA'), f2=R('S28').find(x=>x.drive_file_id==='drvB'), hong=R('S20').find(x=>x.person_id==='PSN-0001');
    chk(!!np&&np.person_id==='PSN-0004'&&np.birth_date==='1985-05-05'&&np.grade_reported==='고급'&&np.career_years_reported==='9.5','AT-HD-07 이력서 가져오기(신규): 인력 등록(PSN-0004)',JSON.stringify(np&&[np.person_id,np.birth_date,np.career_years_reported]));
    chk(d('S20')===1&&d('S21')===2&&d('S22')===3&&d('S23')===3&&d('S24')===1&&d('S39')===1&&d('S28')===2,'이력서 가져오기: 역할 · 기술 · 경력 · 학력 · 연락처 · 파일 기록이 함께 저장(행 수)',JSON.stringify(Object.fromEntries(Object.keys(cnt0).map(k=>[k,d(k)]))));
    chk(!!f1&&f1.file_id==='FIL-00002'&&f1.person_id==='PSN-0004'&&f1.version_no==='1'&&f1.parse_status==='성공'&&R('S23').filter(x=>x.person_id==='PSN-0004').every(c=>c.file_id==='FIL-00002')&&R('S21').some(x=>x.person_id==='PSN-0004'&&x.role_code==='RL-002'),'이력서 가져오기: 새 인력 · 파일 기록 번호를 경력 · 역할이 가리킴(역할은 코드 번호)',JSON.stringify(f1&&[f1.file_id,f1.person_id,f1.version_no]));
    chk(R('S39').some(x=>x.person_id==='PSN-0004'&&x.mobile==='010-7777-8888'&&x.rid_head7==='8505051'),'이력서 가져오기: 연락처가 새 인력 번호로 저장');
    chk(!!f2&&f2.file_id==='FIL-00003'&&f2.person_id==='PSN-0001'&&f2.version_no==='2'&&hong.grade_reported==='특급'&&hong.career_years_reported==='13'&&hong.grade==='고급','이력서 가져오기(기존 인력): 이력서 기재 값만 갱신하고 사용자가 정한 등급은 유지, 파일 기록은 다음 판',JSON.stringify(f2&&[f2.file_id,f2.version_no,hong.grade_reported,hong.grade]));
    chk(R('S21').some(x=>x.person_id==='PSN-0001'&&x.role_code==='RL-001')&&R('S22').filter(x=>x.person_id==='PSN-0001'&&x.skill_name==='Java').length===1&&R('S22').some(x=>x.person_id==='PSN-0001'&&x.skill_name==='Go'),'이력서 가져오기(기존 인력): 없는 역할 · 기술만 추가(이미 있는 것은 다시 만들지 않음)');
    const run=R('S37').slice().sort((a,b)=>a.run_id<b.run_id?1:-1)[0]; chk(d('S37')===1&&run.state==='완료'&&run.cnt_new==='1'&&run.cnt_updated==='1','이력서 가져오기: 읽기 요청 기록(완료 · 신규 1 · 갱신 1)',JSON.stringify(run&&[run.run_id,run.state,run.cnt_new,run.cnt_updated])); }
  const impAfter=Object.fromEntries(Object.keys(cnt0).map(k=>[k,R(k).length])); snap.impCounts=Object.fromEntries(Object.keys(cnt0).map(k=>[k,impAfter[k]-cnt0[k]]));   // 늘어난 행 수로 비교(시험 자료의 번호 없는 줄은 이전 대상이 아니다)
  // 같은 결과를 다시 가져오면 건너뛴다(이미 읽은 파일)
  await pg.page.evaluate(()=>{ const d=document.getElementById('secImport'); if(d) d.open=true; }); await pg.page.fill('#impText',JSON.stringify(PAY)); await pg.page.click('#btnPreview'); await wait(pg,1500);
  chk((await txt(pg,'#impResult')).includes('건너뜀')&&R('S20').length===impAfter.S20,'이력서 가져오기: 이미 읽은 파일은 건너뜀');
  // ── 12-B. 후보 합치기(같은 사람이 두 건으로 등록된 경우) ──
  { const a=await pg.page.evaluate(()=>hrAppend('S20',{name:'이신규',is_active:'Y',region:'서울',review_state:'확정'})); const dup=a.id;
    await pg.page.evaluate(id=>typeof hrTx==='function'?hrTx([{t:'a',k:'S21',row:{person_id:id,role_code:'PM',level:'가능'}},{t:'a',k:'S26',row:{person_id:id,contact_date:'2026-12-01',summary:'중복 인력의 접촉'}},{t:'a',k:'S39',row:{person_id:id,email:'dup@example.com',contact_source:'후보 본인'}}])
        :Promise.all([hrAppend('S21',{person_id:id,role_code:'PM',level:'가능'}),hrAppend('S26',{person_id:id,contact_date:'2026-12-01',summary:'중복 인력의 접촉'}),hrAppend('S39',{person_id:id,email:'dup@example.com',contact_source:'후보 본인'})]),dup);
    const r=await pg.page.evaluate(([k,d])=>cmnMergeRun(k,d),['PSN-0004',dup]);
    const keep=R('S20').find(x=>x.person_id==='PSN-0004'), drop=R('S20').find(x=>x.person_id===dup);
    chk(r.ok&&dup==='PSN-0005'&&drop.merged_into==='PSN-0004'&&drop.is_active==='N'&&keep.region==='서울','AT-HD-07 후보 합치기: 없앨 후보를 숨기고(삭제하지 않음) 유지 후보의 빈 칸을 채움',JSON.stringify(r).slice(0,200));
    chk(R('S21').filter(x=>x.person_id===dup).length===0&&R('S21').some(x=>x.person_id==='PSN-0004'&&x.role_code==='RL-001')&&R('S26').some(x=>x.person_id==='PSN-0004'&&x.summary==='중복 인력의 접촉'),'후보 합치기: 역할 · 접촉 이력을 유지 후보로 이동');
    chk(R('S39').find(x=>x.person_id==='PSN-0004').mobile==='010-7777-8888'&&R('S39').find(x=>x.person_id==='PSN-0004').email==='lee@example.com','후보 합치기: 연락처는 유지 후보의 빈 칸만 채움(있는 값은 유지)'); }
  if(MODE==='db'){
    // 묶음 저장은 전부 성공 또는 전부 취소(전환 후에만 보장되는 동작)
    const before=Object.fromEntries(['S20','S21','S22','S23','S24','S28','S39'].map(k=>[k,R(k).length]));
    const P2={schema:'hfc-resume-import/1',resumes:[{...PAY.resumes[0],file:{...PAY.resumes[0].file,drive_file_id:'drvC',file_hash:'cccc3333cccc3333',file_name:'실패할 이력서.pdf'},person:{name:'박실패',birth_date:'1990-01-01'},private:{mobile:'010-1'}}]};
    env.sb.rpcHook=(name,a)=>name==='hr_tx'&&JSON.stringify(a).includes('박실패')?{error:'insert or update on table "hr_person_career" violates foreign key constraint',code:'23503'}:null;
    const r=await pg.page.evaluate(p=>cmnImportRun(p,{dry:false}),P2); env.sb.rpcHook=null;
    chk(!r.ok&&!!r.stopped&&Object.keys(before).every(k=>R(k).length===before[k]),'AT-HD-07 이력서 가져오기 중 오류: 그 이력서의 기록이 전부 취소(인력만 남는 일 없음)',JSON.stringify({ok:r.ok,stopped:String(r.stopped).slice(0,80),d:Object.keys(before).map(k=>R(k).length-before[k])}));
    chk(/저장하지 못했습니다\. 사유:/.test(String(r.stopped)),'가져오기 실패 사유를 그대로 표시',String(r.stopped).slice(0,120));
    const a2=await pg.page.evaluate(()=>hrAppend('S20',{name:'합침 시험',is_active:'Y'})); const b20=R('S21').length;
    await pg.page.evaluate(id=>hrAppend('S21',{person_id:id,role_code:'PM',level:'가능'}),a2.id);
    env.sb.rpcHook=(name,a)=>name==='hr_tx'&&JSON.stringify(a).includes('merged_into')?{error:'다른 사용자가 먼저 수정했습니다.',code:'PT409',status:409}:null;
    const m=await pg.page.evaluate(([k,d])=>cmnMergeRun(k,d),['PSN-0004',a2.id]); env.sb.rpcHook=null;
    chk(!m.ok&&R('S21').filter(x=>x.person_id===a2.id).length===1&&R('S20').find(x=>x.person_id===a2.id).merged_into==='','AT-HD-07 후보 합치기 중 거절: 일부만 옮겨지지 않음(전부 취소)',JSON.stringify(m).slice(0,160));
    await pg.page.evaluate(()=>{ if(typeof hrStaleOff==='function') hrStaleOff(); });
  }
  chk(pg.errs.length===0,'이력서 등록: 화면 오류 없음',pg.errs.join(' / '));
  await pg.close();

  }
  // ── 12. 다시 연 의뢰 대장 — 위의 변경이 반영된 모습 ──
  pg=await E.open(env,'request.html');
  await pg.page.waitForSelector('#listBox tr[data-id]',{timeout:8000}).catch(()=>{});
  snap.listAfter=await pg.page.$$eval('#listBox tr[data-id]',trs=>trs.map(tr=>[...tr.children].map(td=>td.textContent.trim()).join(' | ')));
  snap.todayAfter=await txt(pg,'#todayBox'); snap.kpisAfter=await txt(pg,'#kpis'); snap.alertsAfter=await txt(pg,'#alertBox');
  chk(snap.listAfter.length===4&&snap.listAfter.some(x=>x.startsWith(NEW)&&x.includes('선정')),'의뢰 대장: 새 의뢰가 「선정」 상태로 표시',JSON.stringify(snap.listAfter));
  await pg.close();
  snap.final={S32:R('S32').length,S33:R('S33').length,S34:R('S34').length,S31:R('S31').length,S38:R('S38').length,S27:R('S27').length,S36:R('S36').length,S26:R('S26').length,S25:R('S25').length};
  chk(env.pageErrors.length===0,'전 화면: 스크립트 오류 없음',env.pageErrors.join(' / '));

  if(MODE==='sheet'){
    fs.writeFileSync(SNAP,JSON.stringify(snap,null,1)); console.log('전환 전 결과를 저장했습니다: '+SNAP);
  }else{
    chk(env.sheetCalls.length===0,'AT-HD-10 전환 후: 인력 화면이 구글 시트를 한 번도 부르지 않음(관리자 포함)',env.sheetCalls.slice(0,3).join(' / '));
    if(fs.existsSync(SNAP)){
      const base=JSON.parse(fs.readFileSync(SNAP,'utf8')); const keys=Object.keys(base);
      keys.forEach(k=>chk(JSON.stringify(base[k])===JSON.stringify(snap[k]),'AT-HM-04 전환 전후 같은 화면 내용: '+k,'전 '+JSON.stringify(base[k]).slice(0,160)+' / 후 '+JSON.stringify(snap[k]).slice(0,160)));
    }else console.log('(전환 전 결과 파일이 없어 전후 비교는 건너뜁니다: '+SNAP+')');
    await afterOnly();
  }
  console.log(`\n${pass} ok, ${fail} fail`); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });

// ── 전환 후에만 하는 시험: 역할별 화면 · 동시 수정 · 이력서 파일 제한 · 전환 전 상태 ──
async function afterOnly(){
  const mk=()=>{ const env=E.make({root:ROOT,mode:'db'}); E.seed(env,fixture(env)); return env; };
  let env=mk(), pg;
  const editOff=pg=>pg.page.$$eval('main button',bs=>bs.filter(b=>b.dataset.roOff).length);

  // AT-HD-01 영업(인력 「보기」): 조회는 되고 저장 · 등록 · 단계 버튼은 꺼짐
  pg=await E.open(env,'request-detail.html?id=REQ-2026-001',{who:'sales'});
  await pg.page.waitForSelector('#candBox [data-cand]',{timeout:8000}).catch(()=>{}); await pg.page.waitForTimeout(600);
  chk((await pg.page.inputValue('#fAlias'))==='A생명 차세대'&&(await pg.page.locator('#candBox [data-cand]').count())===2,'AT-HD-01 보기 권한(영업): 의뢰 · 후보 내용 조회');
  for(const id of ['btnSaveInfo','btnSaveMemo','btnFail','btnCancel','btnAddLine','btnSend','btnDeleteReq']) chk(await pg.page.locator('#'+id).isDisabled(),'AT-HD-01 보기 권한: 「'+(await pg.page.locator('#'+id).textContent()).trim()+'」 꺼짐');
  chk((await pg.page.$$eval('#candBox [data-cact]',b=>b.every(x=>x.disabled)))&&(await pg.page.$$eval('#lineBox [data-act]',b=>b.every(x=>x.disabled)))&&(await pg.page.$$eval('#orderBox [data-oact]',b=>b.every(x=>x.disabled))),'AT-HD-01 보기 권한: 단계 · 라인 · 발송 버튼 전부 꺼짐');
  { const why=await pg.page.$$eval('main .perm-why',e=>e.map(x=>x.textContent)); const near=await pg.page.evaluate(()=>{ const b=document.getElementById('btnSaveInfo'), w=b.nextElementSibling; return !!w&&w.classList.contains('perm-why')&&Math.abs(w.getBoundingClientRect().top-b.getBoundingClientRect().top)<40; });
    chk(why.length>0&&why.every(t=>t==='보기 권한 — 수정은 관리자에게 요청')&&near,'AT-HD-01 꺼진 사유를 버튼 바로 옆에 표시',why.slice(0,2).join(' / ')); }
  chk(await pg.page.$$eval('#secInfo input, #secInfo select, #lineBox input, #lineBox select, #fMemo',e=>e.length>0&&e.every(x=>x.disabled)),'AT-HD-01 보기 권한: 입력칸 꺼짐');
  chk((await pg.page.locator('#btnPick').getAttribute('href'))===null&&(await pg.page.locator('[data-newrole],[data-newsp]').evaluateAll(e=>e.every(x=>x.offsetParent===null))),'AT-HD-01 보기 권한: 「후보 선택」(등록 전용 화면) 이동과 「+ 새로 등록」 숨김');
  chk(!(await pg.page.locator('#btnAsk').isDisabled()),'보기 권한: 저장하지 않는 기능(질문 문구 만들기)은 그대로 사용');
  { const r=await pg.page.evaluate(()=>hrUpdate('S32','REQ-2026-001',{memo:'영업이 직접 호출'},{readUpdatedAt:REQ.updated_at}));
    chk(!r.ok&&r.code==='PERM'&&/권한/.test(r.message)&&E.rows(env,'S32').find(x=>x.request_id==='REQ-2026-001').memo==='','AT-HD-02 보기 권한의 저장을 DB 가 거절(사유: 권한 없음)',JSON.stringify(r)); }
  chk(env.sheetCalls.length===0&&pg.errs.length===0,'보기 권한: 시트 호출 0건, 화면 오류 없음',pg.errs.join(' / '));
  await pg.close();
  // AT-HD-03 연락처(D2): 보기 권한자에게도 표시
  pg=await E.open(env,'candidate-detail.html?id=PSN-0001',{who:'sales'});
  await pg.page.waitForSelector('[data-act="showContact"]',{timeout:8000}).catch(()=>{});
  await pg.page.click('[data-act="showContact"]').catch(()=>{}); await pg.page.waitForTimeout(900);
  { const v=await pg.page.$$eval('main input',e=>e.map(x=>x.value).join(' '));
    chk(v.includes('010-1234-5678')&&v.includes('hong@example.com'),'AT-HD-03 보기 권한(영업)에게 연락처(휴대전화 · 이메일) 표시(결정 D2)',v);
    chk(await pg.page.locator('#cMobile').isDisabled(),'AT-HD-03 보기 권한: 연락처 입력칸은 꺼짐(조회만)'); }
  chk(await pg.page.$$eval('main button[data-act]',b=>b.filter(x=>['saveContact','saveBasic','saveGrade','saveRating','addRole'].includes(x.dataset.act)).every(x=>x.disabled)),'AT-HD-03 보기 권한: 연락처 · 기본 정보 저장 버튼 꺼짐');
  await pg.page.click('#tabs [data-tab="route"]'); await pg.page.waitForTimeout(600);
  chk(await pg.page.$$eval('main button[data-file-off]',b=>b.length>0&&b.every(x=>x.disabled))&&(await pg.page.locator('main').textContent()).includes('이력서 파일은 구글 드라이브에서 관리합니다. 대표에게 요청해 주세요.'),'Phase 5 결정 D2: 이력서 파일 「열기」 — 직원에게는 꺼짐과 사유 표시');
  await pg.close();
  for(const [f,sel] of [['request.html','#listBox tr[data-id]'],['candidate.html','a[data-name]'],['party.html','#partyList']]){
    pg=await E.open(env,f,{who:'sales'}); await pg.page.waitForSelector(sel,{timeout:8000}).catch(()=>{}); await pg.page.waitForTimeout(400);
    chk((await pg.page.locator(sel).count())>0&&pg.errs.length===0,'AT-HD-01 보기 권한(영업): '+f+' 조회',pg.errs.join(' / '));
    if(f==='request.html') chk(await pg.page.locator('#btnNewReq').isDisabled(),'AT-HD-01 보기 권한: 「+ 새 의뢰」 꺼짐');
    if(f==='party.html'){ chk((await pg.page.locator('#btnNewParty').isDisabled())&&(await pg.page.locator('#btnSaveParty').isDisabled())&&!(await pg.page.locator('#fSearch').isDisabled())&&(await pg.page.locator('#pfName').isDisabled()),'AT-HD-01 보기 권한: 거래처 등록 · 저장 꺼짐, 검색 조건은 사용'); }
    await pg.close(); }
  // Phase 5 결정 D1 · D2: 「이력서 등록」 탭이 없다 / 관리자의 이력서 「열기」는 드라이브 주소로 가는 링크
  pg=await E.open(env,'candidate.html'); await pg.page.waitForSelector('a[data-name]',{timeout:8000}).catch(()=>{}); await pg.page.waitForTimeout(400);
  chk((await pg.page.locator('#tabs [data-tab="intake"]').count())===0&&!(await pg.page.locator('main').textContent()).includes('이력서 등록'),'Phase 5 결정 D1: 후보자 관리에 「이력서 등록」 탭이 없음');
  await pg.close();
  pg=await E.open(env,'candidate-detail.html?id=PSN-0001'); await pg.page.waitForSelector('#tabs [data-tab="route"]',{timeout:8000}).catch(()=>{}); await pg.page.click('#tabs [data-tab="route"]'); await pg.page.waitForTimeout(600);
  { const links=await pg.page.$$eval('main tr[data-file] a',a=>a.map(x=>[x.textContent.trim(),x.getAttribute('href'),x.target]));
    chk(links.length>0&&links.every(l=>l[0]==='열기'&&/^https:\/\//.test(l[1])&&l[2]==='_blank')&&(await pg.page.locator('main button[data-file-off]').count())===0,'Phase 5 결정 D2: 관리자의 이력서 「열기」는 드라이브 주소 링크(새 창)',JSON.stringify(links)); }
  await pg.close();

  // AT-HD-01 인사(인력 「보기 · 수정」): 구글 로그인 없이 수정, 이력서 파일만 제한
  env=mk();
  pg=await E.open(env,'request-detail.html?id=REQ-2026-001',{who:'hr'});
  await pg.page.waitForSelector('#candBox [data-cand]',{timeout:8000}).catch(()=>{}); await pg.page.waitForTimeout(800);
  chk(!(await pg.page.locator('#btnSaveInfo').isDisabled())&&(await editOff(pg))===0,'AT-HD-01 수정 권한(인사): 저장 버튼 사용 가능');
  await pg.page.fill('#fMemo','인사 직원 메모'); await pg.page.click('#btnSaveMemo'); await pg.page.waitForTimeout(900);
  chk(E.rows(env,'S32').find(x=>x.request_id==='REQ-2026-001').memo==='인사 직원 메모','AT-HD-01 인사 직원의 저장 성공');
  chk((await pg.page.locator('#orderBox [data-rs="pick"]').count())===0&&(await pg.page.locator('#orderBox input[type=file]').count())===0&&(await pg.page.locator('#rsNoDrive').count())===0&&!(await pg.page.locator('#orderBox').textContent()).includes('받은 이력서 올리기'),'Phase 5 결정 D1 · D3: 의뢰 상세에 「받은 이력서 올리기」와 드라이브 권한 안내가 없음');
  chk(env.sheetCalls.length===0&&pg.errs.length===0,'인사 직원: 시트 호출 0건(구글 로그인 없이 이용), 화면 오류 없음',pg.errs.join(' / ')+env.sheetCalls.slice(0,2).join());

  // AT-HD-06 동시 수정: 대표가 먼저 저장 → 인사 직원의 저장 거절, 입력 값 유지, 「최신 내용 보기」 전에는 저장 버튼 꺼짐
  const pg2=await E.open(env,'request-detail.html?id=REQ-2026-001',{who:'admin'});
  await pg2.page.waitForSelector('#candBox [data-cand]',{timeout:8000}).catch(()=>{}); await pg2.page.waitForTimeout(600);
  await pg2.page.fill('#fMemo','대표가 먼저 저장'); await pg2.page.click('#btnSaveMemo'); await pg2.page.waitForTimeout(900);
  await pg.page.fill('#fMemo','인사가 나중에 저장'); await pg.page.click('#btnSaveMemo'); await pg.page.waitForTimeout(900);
  chk(E.rows(env,'S32').find(x=>x.request_id==='REQ-2026-001').memo==='대표가 먼저 저장','AT-HD-06 나중 저장 거절: DB 에는 먼저 저장한 값');
  chk((await pg.page.locator('#memoMsg').textContent()).includes('다른 사용자가 먼저 수정했습니다')&&(await pg.page.inputValue('#fMemo'))==='인사가 나중에 저장','AT-HD-06 거절 문구 표시, 입력한 값은 그대로 남음');
  chk((await pg.page.locator('#hrStale').count())===1&&(await pg.page.locator('#btnSaveMemo').isDisabled())&&(await pg.page.locator('#btnSaveInfo').isDisabled()),'AT-HD-06 「최신 내용 보기」 전에는 저장 버튼 꺼짐');
  { const near=await pg.page.evaluate(()=>{ const w=document.getElementById('btnSaveMemo').nextElementSibling; return w&&w.classList.contains('perm-why')?w.textContent:''; });
    chk(near==='최신 내용을 확인한 뒤 저장할 수 있습니다','AT-HD-06 꺼진 사유를 버튼 옆에 표시',near); }
  { const r=await pg.page.evaluate(()=>hrUpdate('S32','REQ-2026-001',{memo:'잠금 중 호출'},{readUpdatedAt:'아무 값'})); chk(!r.ok&&r.code==='CONFLICT','AT-HD-06 잠금 중에는 저장 호출 자체를 하지 않음',JSON.stringify(r)); }
  await pg.page.click('#hrStaleBtn'); await pg.page.waitForTimeout(1200);
  chk((await pg.page.locator('#hrStale').count())===0&&(await pg.page.inputValue('#fMemo'))==='대표가 먼저 저장'&&!(await pg.page.locator('#btnSaveMemo').isDisabled()),'AT-HD-06 「최신 내용 보기」: 최신 값 표시, 저장 버튼 다시 사용');
  await pg.page.fill('#fMemo','최신 확인 뒤 저장'); await pg.page.click('#btnSaveMemo'); await pg.page.waitForTimeout(900);
  chk(E.rows(env,'S32').find(x=>x.request_id==='REQ-2026-001').memo==='최신 확인 뒤 저장','AT-HD-06 최신 내용을 본 뒤에는 저장 성공');
  // 단계 변경의 동시 수정
  const c1=E.rows(env,'S31').find(x=>x.cand_id==='CND-00001'), logs0=E.rows(env,'S38').length;
  await pg2.page.reload(); await pg2.page.waitForSelector('#candBox [data-cand="CND-00001"]',{timeout:8000}).catch(()=>{}); await pg2.page.waitForTimeout(600);
  await pg2.page.locator('#candBox [data-cand="CND-00001"] [data-cact="next"]').first().click(); await pg2.page.waitForTimeout(900);
  await pg.page.locator('#candBox [data-cand="CND-00001"] [data-cact="next"]').first().click(); await pg.page.waitForTimeout(900);
  chk(E.rows(env,'S38').length===logs0+1&&E.rows(env,'S31').find(x=>x.cand_id==='CND-00001').stage==='선정'&&(await pg.page.locator('#hrStale').count())===1,'AT-HD-06 같은 후보의 단계를 두 사용자가 변경: 나중 변경 거절, 단계 기록은 1건만 추가',c1.stage);
  await pg2.close(); await pg.close();

  // AT-HD-09 인사 직원의 승격(결정 D3) — 영업 표를 직접 읽지 않고 전용 함수만 호출
  env=mk(); env.sb.t.hr_request.find(x=>x.request_id==='REQ-2026-001').pipeline_id=null;
  pg=await E.open(env,'request-detail.html?id=REQ-2026-001',{who:'hr'});
  await pg.page.waitForSelector('#candBox [data-cand]',{timeout:8000}).catch(()=>{}); await pg.page.waitForTimeout(800);
  await pg.page.click('#btnPromote'); await pg.page.waitForSelector('#prmName',{timeout:8000}).catch(()=>{});
  chk((await pg.page.$$eval('#prmSel option',o=>o.length))===1,'AT-HD-09 인사 직원: 연결할 사업기회 목록 표시(금액 없는 목록)');
  await pg.page.click('#prmDo'); await pg.page.waitForTimeout(1200);
  { const pid=E.rows(env,'S32').find(x=>x.request_id==='REQ-2026-001').pipeline_id, pl=E.rows(env,'sales_pipeline').find(x=>x.pipeline_id===pid);
    chk(/^PL-\d{4}-002$/.test(pid)&&!!pl&&pl.status==='기회','AT-HD-09 인사 직원의 승격 성공(사업기회 1건 등록 + 의뢰 연결)',pid);
    chk((await pg.page.locator('#promoteHelp a[href^="estimate.html"]').count())===0,'인사 직원에게는 견적 화면 링크를 보이지 않음(영업 화면 비표시)');
    const calls=env.sb.calls.filter(c=>c.by==='kim02@hfc.internal'&&/\/rest\/v1\/(sales_|rpc\/sales_)/.test(c.p)); chk(calls.length===0,'AT-HD-09 인사 직원의 화면은 영업 표 · 영업 저장 함수를 부르지 않음',calls.map(c=>c.p).join()); }
  await pg.close();

  // 전환이 확정되지 않은 상태(배포 직후 ~ 전환 확정 전): 조회를 멈추고 사유 표시
  env=E.make({root:ROOT,mode:'db'}); { const sh=fixture(env); env.sheets=sh; env.SBM.cutoverFromSheets(env.sb,sh,{}); }
  pg=await E.open(env,'request.html'); await pg.page.waitForTimeout(1200);
  chk((await pg.page.locator('main').textContent()).includes('인력 데이터 전환이 확정되지 않았습니다')&&(await pg.page.locator('#listBox tr[data-id]').count())===0&&env.sheetCalls.length===0,'전환 확정 전: 「인력 데이터 전환이 확정되지 않았습니다」 표시, 시트를 읽지 않음');
  await pg.close();

  // 휴대폰 폭: 가로 넘침 없음, 꺼진 사유가 화면 안에 있음
  env=mk(); pg=await E.open(env,'request-detail.html?id=REQ-2026-001',{who:'sales',viewport:{width:390,height:900}});
  await pg.page.waitForSelector('#candBox [data-cand]',{timeout:8000}).catch(()=>{}); await pg.page.waitForTimeout(800);
  { const o=await pg.page.evaluate(()=>({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,out:[...document.querySelectorAll('main .perm-why')].filter(w=>{ const r=w.getBoundingClientRect(); return r.width>0&&(r.right>document.documentElement.clientWidth+1||r.left<-1); }).length}));
    chk(o.sw<=o.cw+1&&o.out===0,'AT-UI-01 폭 390px: 가로 넘침 없음, 꺼진 사유가 화면 안에 표시',JSON.stringify(o)); }
  await pg.close();
}
