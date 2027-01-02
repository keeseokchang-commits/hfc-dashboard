// HFC scr-request-resume.js v5.5.0 — 의뢰 상세 ④ 발송 행별 가져온 이력서 현황 · 후보 등록 연결 · 회신 상태 제안 · 읽기 실패 알림
// 근거: 설계서 resume-intake-process-design v0.2 §5(Phase 3, 사용자 승인 2026-11-02 「3단계 승인」), DB 물리 설계 변경 014(S28.order_id).
// v5.0.0(Phase 5 설계서 §4.1, 결정 D1 · D3): 구글 드라이브를 쓰는 부분(「받은 이력서 올리기」, 읽기 대기 건수, 드라이브 권한 안내)을 삭제했다. 이미 가져온 이력서 기록(DB)으로 하는 표시와 연결만 남는다. 새 이력서는 v5.4.0부터 js/scr-request-upload.js 가 올린다(읽기 결과의 등록은 B-2).
// 정한 것: ① 상태 저장값을 따로 만들지 않고 이력서 파일 기록 · 후보에서 계산한다. ② 회신 상태 「대기」는 받은 이력서 기록이 있으면 자동으로 바꾸고, 「나중에」를 누른 건은 이 브라우저에서 다시 묻지 않는다.
// 의존: scr-request-detail.js(D·ORDERS·REQ·LINES·loadAll), cmn-sheet.js, hr-ui.js
let RS={s28:[],names:new Map(),merged:new Map(),fail:false};
const RS_BAD=['읽기실패','처리종료'];
const rsSkipKey=id=>'hfc_rs_skip_'+id;
const rsSkipped=id=>{ try{ return localStorage.getItem(rsSkipKey(id))==='1'; }catch(e){ return false; } };
async function rsLoad(){
  RS={...RS,fail:false};
  const r=await hrReadMany(['S28','S20']);
  if(r.failed.length){ RS.fail=true; return; }
  RS.s28=r.tabs.S28.rows;
  RS.names=new Map(r.tabs.S20.rows.map(p=>[p.person_id,p.name])); RS.merged=new Map(r.tabs.S20.rows.map(p=>[p.person_id,String(p.merged_into||'').trim()]));
}
const rsPerson=pid=>{ let p=pid; for(let i=0;i<5&&RS.merged.get(p);i++) p=RS.merged.get(p); return p; };
const rsName=pid=>RS.names.get(rsPerson(pid))||pid;
function rsLine(o){ return o.line_id||((LINES.find(l=>!cmnYes(l.is_cancelled))||{}).line_id)||''; }
// 한 발송 건의 현황(순수 계산)
function rsStatus(o){
  const files=RS.s28.filter(f=>f.order_id===o.order_id);
  const failed=files.filter(f=>String(f.parse_status).trim()==='읽기실패');
  const got=new Map();   // 가져온 사람(합쳐진 사람은 남은 쪽으로) → 상태
  files.filter(f=>f.person_id&&!RS_BAD.includes(String(f.parse_status).trim())).forEach(f=>{ const p=rsPerson(f.person_id), same=String(f.parse_status).trim()==='동일인확인'; const cur=got.get(p); if(!cur) got.set(p,{same,file:f.file_name}); else if(cur.same&&!same) cur.same=false; });
  const registered=pid=>D.S31.some(c=>c.person_id===pid&&(c.order_id===o.order_id||(c.line_id===rsLine(o)&&c.via_party_id===o.party_id)));
  const people=[...got.entries()].map(([pid,x])=>({pid,same:x.same,file:x.file,done:registered(pid)}));
  return {files,failed,people,todo:people.filter(x=>!x.done),regN:people.filter(x=>x.done).length};
}
function rsBlock(o){
  const st=rsStatus(o); const pm=hrMap(D.S27,'party_id');
  const line=rsLine(o);
  const badge=st.todo.some(x=>!x.same)?'<span class="hr-badge blue">후보 등록 차례</span>':(st.people.length?'<span class="hr-badge green">등록 완료</span>':'');
  const steps=st.people.length?`<div class="hr-row" style="margin-top:10px;align-items:center;border-top:1px dashed var(--border);padding-top:10px">${badge} <span class="hr-sub" data-rs-steps>가져온 이력서: <b>${st.people.length}</b>명 → 후보 등록 <b>${st.regN}</b>명</span></div>`:'';
  const list=st.todo.length?`<div style="margin-top:8px"><b>이 회신에서 가져온 후보 ${st.todo.length}명 — 후보로 등록</b>${st.todo.map(x=>`<div class="hr-row" style="margin-top:4px;align-items:center" data-rs-person="${hrEsc(x.pid)}"><span>${hrEsc(rsName(x.pid))} <span class="hr-sub">${hrEsc(x.pid)} · ${hrEsc(x.file||'')}</span></span>${x.same?'<span class="hr-badge blue">같은 사람 확인 필요</span>'
      :(line?`<a class="btn btn-primary btn-sm" href="candidate-add.html?line=${encodeURIComponent(line)}&person=${encodeURIComponent(x.pid)}&via=${encodeURIComponent(o.party_id)}&order=${encodeURIComponent(o.order_id)}">후보로 등록</a>`:'')}</div>`).join('')}</div>`:'';
  const fail=st.failed.length?`<div class="hr-notice warn" style="margin-top:8px" data-rs-fail>읽지 못한 이력서 ${st.failed.length}건 — ${hrEsc(hrPartyName(pm,o.party_id))}에 다시 요청할까요? <span class="hr-sub">(${st.failed.map(f=>hrEsc(f.file_name||f.file_id)).join(', ')})</span></div>`:'';
  const suggest=(o.reply_state==='대기'&&st.files.length&&!rsSkipped(o.order_id))?`<div class="hr-notice" style="margin-top:8px" data-rs-suggest>이력서를 받았습니다. 회신 상태를 「후보 추천」으로 바꾸고 회신일을 오늘로 할까요? <button class="btn btn-primary btn-sm" data-rs="reply" data-order="${hrEsc(o.order_id)}">바꾸기</button> <button class="btn btn-secondary btn-sm" data-rs="skip" data-order="${hrEsc(o.order_id)}">나중에</button></div>`:'';
  return `${upHtml(o)}${steps}${suggest}${list}${fail}`;
}
async function renderResumes(){
  const boxes=[...document.querySelectorAll('[data-resume]')]; upDrawBox(); if(!REQ) return;
  if(!hrRoView()&&!(DER&&DER.closed)) upLoadCfg();   // v5.4.0 이력서 올리기의 저장 연결 확인(한 화면에서 한 번)
  boxes.forEach(b=>{ b.innerHTML='<div class="hr-sub">받은 이력서 현황을 불러오는 중…</div>'; });
  await rsLoad();
  if(RS.fail){ boxes.forEach(b=>{ b.innerHTML='<div class="hr-sub">받은 이력서 현황을 읽지 못했습니다. 새로고침해 주세요.</div>'; }); return; }
  boxes.forEach(b=>{ const o=ORDERS.find(x=>x.order_id===b.dataset.resume); b.innerHTML=o?rsBlock(o):''; });
  upDrawBox();
  if(!hrRoView()&&!(DER&&DER.closed)){ if(RDS.cfg) rdLoadRows().then(upDrawCards); else rdLoadCfg(); }   // v5.5.0 자동 읽기의 연결 상태와 읽은 결과
  rsAutoReply();
}
// v3.10.0 회신 상태 자동 판정(설계서 v0.2 AT-SP-04): 「대기」인데 그 발송으로 받은 이력서가 있으면 「후보 추천」+회신일 오늘로 자동 저장한다.
// 종결된 의뢰·예전에 「그대로 두기」를 누른 발송 건은 건드리지 않는다. 한 화면에서 같은 건은 한 번만 시도한다(실패해도 반복하지 않음).
const RS_AUTO=new Set();
async function rsAutoReply(){
  if((DER&&DER.closed)||UP.busy) return;
  const o=ORDERS.find(x=>x.reply_state==='대기'&&!RS_AUTO.has(x.order_id)&&!rsSkipped(x.order_id)&&rsStatus(x).files.length);
  if(!o) return; RS_AUTO.add(o.order_id);
  const r=await hrUpdate('S34',o.order_id,{reply_state:'후보 추천',replied_at:hrToday(),replied_dt:hrNow()},{readUpdatedAt:o.updated_at});
  if(r.ok){ toast('✓ 이력서를 받아 회신 상태를 자동으로 「후보 추천」으로 바꿨습니다'); await loadAll(); }
}
async function rsReply(orderId){
  const o=ORDERS.find(x=>x.order_id===orderId); if(!o) return;
  const r=await hrUpdate('S34',o.order_id,{reply_state:'후보 추천',replied_at:hrToday(),replied_dt:hrNow()},{readUpdatedAt:o.updated_at});
  if(!r.ok){ toast(hrSaveFailText(r),true); return; }
  toast('✓ 회신 상태를 후보 추천으로 바꿨습니다'); await loadAll();
}
document.addEventListener('click',ev=>{
  const b=ev.target.closest('[data-rs]'); if(!b) return; const act=b.dataset.rs, id=b.dataset.order;
  if(act==='skip'){ try{ localStorage.setItem(rsSkipKey(id),'1'); }catch(e){} renderResumes(); return; }
  if(act==='reply'){ hrBusy(b,()=>rsReply(id)); return; }
});
