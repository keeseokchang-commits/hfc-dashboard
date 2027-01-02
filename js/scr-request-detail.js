// HFC scr-request-detail.js v5.4.0 — STF-SCR-02 의뢰 상세 (개발 단계 ①: 영역 ①②③④⑦ + 실패·취소)
// 근거: 프로그램 설계서 §5(SCR-02). 한 의뢰를 접수 → 요청 라인 → 서치업체 발송 → 회신 관리 순서로 처리한다.
// 사업기회 승격·견적에 반영은 js/scr-request-promote.js (v2.9.111)
// v5.3.0(인력의뢰 빠른 처리 설계안 v0.1 Phase A, SPEC-23): 붙여넣어 채우기(저장 1회), 공통 문구 하나로 매입처 여러 곳에 발송과 기록(복사 1회), 접수 후 경과와 고객 첫 답신 일시.
// v5.3.1: 고친 문구가 발송 · 저장 뒤에 처음 문구로 돌아가던 결함 수정(SEND_EDITS), 실제로 보낸 문구를 발송 기록에 함께 저장(조건 요약의 둘째 줄부터 — 열 추가 없음).
// 의존: schema.js, common.js, db.js(dbState), cmn-sheet.js, cmn-derive.js, cmn-msg.js, cmn-paste.js, hr-quick.js, hr-ui.js
const q$=(root,sel)=>root.querySelector(sel);
let REQ_ID=null, IS_NEW=false;
let D={S32:[],S33:[],S34:[],S31:[],S27:[],S36:[]};
let REQ=null, LINES=[], ORDERS=[], DER=null, CODES={role:[],industry:[],project_type:[],fail_reason:[]}, TEMPLATE='', CODES_OK=true;
let newLine=false;          // 새 요청 라인 입력 카드를 열어 둔 상태
let selParties=new Set();   // ③ 에서 고른 서치업체
let selLines=new Set();     // ③ 에서 고른 라인
let closeKind='';           // 열려 있는 실패·취소 패널 종류
let DRAFTS=null;            // 붙여넣어 채운 요청 인력(새 의뢰를 저장하기 전) — null 이면 한 줄 입력을 쓴다
let sendKind='new';         // ③ 보낼 내용: new 새 요청 · change 변경 안내 · close 종료 안내
let sendPick='';            // ③ 매입처를 미리 고른 기준 안내
let sendInited=false;       // 미리 고르기를 한 번만 하기 위한 표시
let SEND_EDITS={};          // 직접 고친 문구 {보낼 내용: {text, base: 고치기 시작할 때의 자동 문구}} — 「처음 문구로」를 누르기 전에는 어떤 조작(발송 · 저장 · 선택 변경)으로도 지우지 않는다
let AUTO_TEXT='';           // 지금 조건으로 만든 문구
let SEND_FORM={};           // 직접 고른 회신 기한 · 발송 수단 {due,how}
let LASTSEND=null;          // 방금 저장한 발송 기록(기록 취소용) {ids:[{id,updated_at}], text}
let STD={};                 // 단가대 시작 금액(설정 화면 「수주 기준」)

const RATE_MAX_MAN=5000;   // 월 단가 상한(만원) — 원 단위로 잘못 넣는 실수를 막는 확인선(정한 것, 개발 기록 참고)
const rateTooBig=w=>typeof w==='number'&&w>RATE_MAX_MAN*10000;
const RATE_BIG_MSG=`단가는 만원 단위입니다. 월 ${RATE_MAX_MAN.toLocaleString('ko-KR')}만원 이하로 입력해 주세요.`;
const num1=v=>{ const t=String(v??'').replace(/,/g,'').trim(); if(t==='') return ''; const n=parseFloat(t); return isNaN(n)?NaN:n; };
const partyActive=p=>String(p.is_active??'Y').trim()!=='N';
const lineLabel=l=>`${hrSplit(l.role_codes).join('·')||'(역할 없음)'} ${l.grade||''} ${l.headcount||''}명`.replace(/\s+/g,' ').trim();
const marginText=(sell,buy)=>{ const s=hrWonToMan(sell), b=hrWonToMan(buy); if(s===''||b==='') return '-'; const m=Math.round((s-b)*10)/10; return m.toLocaleString('ko-KR',{maximumFractionDigits:1}); };
const optList=(items,sel,blank)=>(blank!==undefined?`<option value="">${hrEsc(blank)}</option>`:'')+items.map(x=>`<option value="${hrEsc(x.v)}"${x.v===sel?' selected':''}>${hrEsc(x.t)}</option>`).join('');

// ── 읽기 ────────────────────────────────────────────────────────────────────
async function readCodes(){
  CODES={role:[],industry:[],project_type:[],fail_reason:[]}; TEMPLATE=''; CODES_OK=true;
  // v4.6.0: 인력 코드와 발송 문구 틀은 DB 에서 읽는다(설정 시트를 읽지 않는다 — 직원 계정은 시트를 읽지 못한다)
  try{ STD=(await dbState()).std||{}; }catch(e){ STD={}; }
  const cr=await hrReadMany(['S10']);
  if(cr.failed.length){ CODES_OK=false; return; }
  cr.tabs.S10.rows.forEach(r=>{
    const cat=String(r.category??'').trim(), key=String(r.setting_key??'').trim(); if(!key) return;
    if(CODES[cat]) CODES[cat].push(key);
    else if(cat===S10_HR_SETTING_CAT&&key==='order_msg_template') TEMPLATE=String(r.setting_value??'');
  });
}
async function loadAll(){
  const box=hrQ('loadBox'); box.innerHTML='<div class="hr-empty"><span class="spinner"></span></div>';
  const sp=new URLSearchParams(location.search); IS_NEW=sp.get('new')==='1'&&!sp.get('id'); REQ_ID=sp.get('id')||REQ_ID;
  const r=await hrLoadScreen(['S32','S33','S34','S31','S27','S36']);
  if(r.state!=='ok'){ hrQ('screen').style.display='none'; hrShowLoadProblem(box,r.state,r.message); return; }
  await readCodes();
  D=r.data; REQ=REQ_ID?D.S32.find(x=>x.request_id===REQ_ID)||null:null;
  if(!IS_NEW&&!REQ){ hrQ('screen').style.display='none'; box.innerHTML='<div class="hr-notice err">해당 의뢰를 찾을 수 없습니다. <a href="request.html" style="color:inherit;font-weight:600">의뢰 대장으로 돌아가기</a></div>'; return; }
  box.innerHTML=CODES_OK?'':'<div class="hr-notice warn">코드 목록(역할·업종 등)을 읽지 못했습니다. 설정 화면의 코드를 확인하거나 다시 불러와 주세요.</div>';
  hrQ('screen').style.display='';
  LINES=REQ?D.S33.filter(l=>l.request_id===REQ.request_id).sort((a,b)=>(parseInt(a.line_no)||0)-(parseInt(b.line_no)||0)):[];
  ORDERS=REQ?D.S34.filter(o=>o.request_id===REQ.request_id):[];
  DER=REQ?cmnDeriveRequests({reqs:[REQ],lines:D.S33,cands:D.S31,orders:D.S34},hrToday())[REQ.request_id]:null;
  if(!selLines.size||[...selLines].some(id=>!LINES.some(l=>l.line_id===id&&!cmnYes(l.is_cancelled)))) selLines=new Set(LINES.filter(l=>!cmnYes(l.is_cancelled)).map(l=>l.line_id));
  sendInited=false; selParties=new Set(); renderTop(); fillInfo(); renderLines(); renderSend(); renderOrders(); if(typeof renderResumes==='function') renderResumes(); hrQ('fMemo').value=REQ?REQ.memo:hrQ('fMemo').value; if(typeof renderCands==='function') renderCands(); if(typeof renderPromote==='function') renderPromote();
  ['btnSaveMemo'].forEach(i=>hrQ(i).disabled=!REQ);
}
const needSaved=()=>'<div class="hr-empty">의뢰 정보를 먼저 저장해 주세요.</div>';

// ── 상단 ────────────────────────────────────────────────────────────────────
const STATUS_COLOR={접수:'gray',탐색:'gray',추천수령:'blue',회신:'blue',서류통과:'blue',인터뷰:'amber',선정:'green',계약:'green',실패:'red',취소:'gray'};
function renderTop(){
  hrQ('topTitle').textContent=REQ?REQ.alias:'새 의뢰'; hrQ('topId').textContent=REQ?REQ.request_id:'';
  hrQ('topStatus').innerHTML=DER?`<span class="hr-badge ${STATUS_COLOR[DER.status]||'gray'}" id="statusBadge">${hrEsc(DER.status)}</span>`:'<span class="hr-badge gray" id="statusBadge">접수 전</span>';
  const closed=DER&&DER.closed;
  hrQ('btnFail').style.display=hrQ('btnCancel').style.display=REQ&&!closed?'':'none';
  hrQ('btnReopen').style.display=closed?'':'none'; hrQ('btnDeleteReq').style.display=REQ?'':'none';
  hrQ('closePanel').style.display='none'; closeKind=''; renderResp();
}
// 접수 후 경과와 고객 첫 답신(v5.3.0). 접수 일시가 없는 기존 의뢰는 시간을 추정하지 않고 날짜만 보여 준다.
const RESP_COLOR={'발송 전':'amber','회신 대기':'blue','답신 전':'amber','답신함':'green'};
function renderResp(){
  const box=hrQ('topResp'); if(!REQ||!DER||DER.closed){ box.style.display='none'; box.innerHTML=''; return; }
  const r=cmnResponse(REQ,DER.status,ORDERS,hrNow()), t=cmnSpanText(r.minutes), done=!cmnBlank(REQ.first_reply_dt); box.style.display='';
  const badge=r.state?`<span class="hr-badge ${r.over?'red':RESP_COLOR[r.state]}" data-resp>${hrEsc(r.state)}</span>`:'';
  const when=done?`고객 첫 답신 ${hrEsc(String(REQ.first_reply_dt).slice(5,16))}${t?` (접수 후 ${t})`:''}`:t?`접수 후 ${t}`:`접수일 ${hrEsc(REQ.received_at||'-')}`;
  const sent=r.sendMin!==null&&r.sendMin>=0?` · 첫 발송까지 ${cmnSpanText(r.sendMin)}`:'';
  box.innerHTML=`${badge}<span class="hr-sub" id="respText">${when}${sent}</span>`+(done?'<button type="button" class="btn btn-secondary btn-sm" id="btnRepliedUndo">답신 기록 취소</button>':'<button type="button" class="btn btn-secondary btn-sm" id="btnReplied" title="고객에게 첫 답신을 보낸 시각을 지금으로 기록합니다">고객에게 답신함</button>');
  const b=hrQ('btnReplied')||hrQ('btnRepliedUndo'); b.onclick=()=>hrBusy(b,()=>setReplied(!done));
}
async function setReplied(on){
  const r=await hrUpdate('S32',REQ.request_id,{first_reply_dt:on?hrNow():''},{readUpdatedAt:REQ.updated_at});
  if(!r.ok){ toast(hrSaveFailText(r),true); return; }
  toast(on?'✓ 고객 첫 답신 시각을 기록했습니다':'✓ 답신 기록을 취소했습니다'); await loadAll();
}
function openClosePanel(kind){
  closeKind=kind; hrQ('closePanel').style.display=''; hrQ('closeMsg').textContent=''; hrQ('closeReasonErr').textContent='';
  hrQ('closeTitle').textContent=kind==='실패'?'이 의뢰를 실패로 처리합니다.':'이 의뢰를 취소로 처리합니다.';
  hrQ('closeReasonWrap').style.display=kind==='실패'?'':'none';
  hrQ('closeReason').innerHTML='<option value="">선택</option>'+CODES.fail_reason.map(c=>`<option>${hrEsc(c)}</option>`).join('');
}
async function doClose(){
  await hrBusy(hrQ('btnCloseDo'),async()=>{
    hrQ('closeMsg').textContent=''; hrQ('closeReasonErr').textContent='';
    const reason=hrQ('closeReason').value;
    if(closeKind==='실패'&&!reason){ hrQ('closeReasonErr').textContent='실패 사유를 선택해 주세요.'; return; }
    const ch={closed_state:closeKind,fail_reason_code:closeKind==='실패'?reason:''};
    const r=await hrUpdate('S32',REQ.request_id,ch,{readUpdatedAt:REQ.updated_at});
    if(!r.ok){ hrQ('closeMsg').textContent=hrSaveFailText(r); return; }
    toast(`✓ 의뢰를 ${closeKind}로 처리했습니다${ORDERS.length?' — ③에서 매입처에 보낼 종료 문구를 복사할 수 있습니다':''}`); await loadAll();
  });
}
// 의뢰 삭제 — 발송 기록·후보가 없고 사업기회에 연결되지 않은 의뢰만(변경 004). 지금 시트를 다시 읽어 확인하고, 확인이 안 되면 삭제하지 않는다. 요청 라인은 함께 삭제한다.
async function deleteReq(){
  await hrBusy(hrQ('btnDeleteReq'),async()=>{
    if(!REQ) return; const msg=t=>{ toast(t,true); };
    const r=await hrReadMany(['S32','S33','S34','S31']); if(r.failed.length){ msg('사용 여부를 확인하지 못해 삭제하지 않았습니다. 다시 시도해 주세요.'); return; }
    const cur=r.tabs.S32.rows.find(x=>x.request_id===REQ.request_id); if(!cur){ msg('이미 삭제된 의뢰입니다.'); return; }
    const lines=r.tabs.S33.rows.filter(l=>l.request_id===REQ.request_id), lids=new Set(lines.map(l=>l.line_id));
    const orders=r.tabs.S34.rows.filter(o=>o.request_id===REQ.request_id).length, cands=r.tabs.S31.rows.filter(c=>lids.has(c.line_id)).length;
    if(orders||cands||!cmnBlank(cur.pipeline_id)){ const why=[orders&&`발송 기록 ${orders}건`,cands&&`후보 ${cands}명`,!cmnBlank(cur.pipeline_id)&&'사업기회 연결'].filter(Boolean).join(' · '); msg(`기록이 있어 삭제할 수 없습니다 (${why}). 실패·취소로 처리해 주세요.`); return; }
    if(!confirm(`의뢰 ‘${REQ.alias}’(${REQ.request_id})${lines.length?`와 요청 라인 ${lines.length}건`:''}을(를) 삭제합니다. 되돌릴 수 없습니다. 삭제할까요?`)) return;
    for(const l of lines){ const d=await hrDelete('S33',l.line_id,{readUpdatedAt:l.updated_at}); if(!d.ok){ msg(hrSaveFailText(d)); await loadAll(); return; } }
    const d=await hrDelete('S32',REQ.request_id,{readUpdatedAt:cur.updated_at}); if(!d.ok){ msg(hrSaveFailText(d)); await loadAll(); return; }
    toast('✓ 의뢰를 삭제했습니다'); setTimeout(()=>{ location.href='request.html'; },700);
  });
}
async function reopenReq(){
  if(!REQ||!confirm('이 의뢰를 다시 진행 상태로 되돌릴까요?')) return;
  const r=await hrUpdate('S32',REQ.request_id,{closed_state:'진행',fail_reason_code:''},{readUpdatedAt:REQ.updated_at});
  if(!r.ok){ toast(hrSaveFailText(r),true); return; }
  toast('✓ 진행 상태로 되돌렸습니다'); await loadAll();
}

// ── ① 의뢰 정보 ─────────────────────────────────────────────────────────────
// 요청자·고객사 연결 선택 목록을 다시 그린다(입력 중인 다른 칸은 건드리지 않는다). 끝에 「+ 새로 등록」 항목을 붙인다.
function fillPartySelects(reqId,clientId){
  const act=D.S27.filter(partyActive).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'ko'));
  const withCur=(list,id)=>id&&!list.some(p=>p.party_id===id)&&D.S27.some(p=>p.party_id===id)?[...list,D.S27.find(p=>p.party_id===id)]:list;
  hrQ('fRequester').innerHTML=optList(withCur(act,reqId).map(p=>({v:p.party_id,t:p.name})),reqId,'선택');
  const cl=act.filter(p=>hrSplit(p.roles).some(r=>r==='최종 고객'||r==='계약 창구'));
  hrQ('fClientParty').innerHTML=optList(withCur(cl,clientId).map(p=>({v:p.party_id,t:p.name})),clientId,'연결 안 함');
  hqAddNewOption(hrQ('fRequester'),'+ 새 거래처 등록…'); hqAddNewOption(hrQ('fClientParty'),'+ 새 거래처 등록…');
  hrQ('fRequester').dataset.prev=reqId; hrQ('fClientParty').dataset.prev=clientId;
}
// 선택 목록에서 「+ 새로 등록」을 고르면: 이전 선택으로 되돌리고 입력창을 연다 → 등록되면 목록에 넣고 바로 선택한다(화면 이동 없음)
async function pickNewParty(sel,roles){
  sel.value=sel.dataset.prev||'';
  const p=await hqNewParty({roles}); if(!p) return;
  D.S27.push(p); const isReq=sel.id==='fRequester';
  fillPartySelects(isReq?p.party_id:hrQ('fRequester').value,isReq?hrQ('fClientParty').value:p.party_id);
  toast(`✓ 거래처 ‘${p.name}’을(를) 등록했습니다 (${p.party_id})`);
}
document.addEventListener('change',ev=>{
  const t=ev.target;
  if(t.id==='fRequester'||t.id==='fClientParty'){ if(t.value===HQ_NEW) pickNewParty(t,t.id==='fRequester'?['통로 회사']:['최종 고객']); else t.dataset.prev=t.value; return; }
  if(t.matches&&t.matches('.lc-ind,.lc-pt')){ if(t.value===HQ_NEW) pickNewCode(t,t.matches('.lc-ind')?'industry':'project_type'); else t.dataset.prev=t.value; }
});
// 업종·프로젝트 유형 선택 목록의 「+ 새로 등록」 — 모든 라인 카드의 같은 목록에 새 항목을 넣고, 누른 카드에서 바로 선택한다
async function pickNewCode(sel,cat){
  sel.value=sel.dataset.prev||'';
  const r=await hqNewCode(cat); if(!r) return;
  CODES[cat].push(r.name); const cls=cat==='industry'?'.lc-ind':'.lc-pt';
  document.querySelectorAll(cls).forEach(s=>{ const o=document.createElement('option'); o.value=r.name; o.textContent=r.name; s.insertBefore(o,s.querySelector(`option[value="${HQ_NEW}"]`)); });
  sel.value=r.name; sel.dataset.prev=r.name; toast(`✓ ${HQ_CODE_LABEL[cat]} ‘${r.name}’을(를) 등록했습니다 (${r.code_id})`);
}
function fillInfo(){
  const cur=REQ||{};
  fillPartySelects(cur.requester_party_id||'',cur.end_client_party_id||'');
  hrQ('fAlias').value=cur.alias||''; hrQ('fClientName').value=cur.end_client_name||''; hrQ('fDisclose').value=hrYes(cur.disclose_client)?'Y':'N';
  hrQ('fPlace').value=cur.work_place||''; hrQ('fStartYm').value=/^\d{4}-\d{2}/.test(cur.start_ym||'')?String(cur.start_ym).slice(0,7):''; hrQ('fStartNote').value=cur.start_note||'';
  hrQ('fDuration').value=cur.duration_months||''; hrQ('fReceived').value=cur.received_at||(REQ?'':hrToday()); hrQ('fReceivedTime').value=REQ?String(cur.received_dt||'').slice(11,16):hrNow().slice(11,16); hrQ('fDue').value=cur.requester_due||'';
  // v5.3.0: 새 의뢰는 붙여넣기 한 칸에서 시작한다. 직접 입력하는 칸은 「직접 입력」이나 「채우기」를 누르면 펼쳐진다.
  hrQ('pasteBox').style.display=REQ?'none':''; DRAFTS=null; renderDrafts(); hrQ('pfResult').innerHTML=''; showInfoFields(!!REQ);
  // v3.10.0 빠른 등록: 새 의뢰는 별칭·요청자·접수일과 필요 인력 한 줄만 보이고, 나머지는 「자세히」에 접는다. 이미 값이 있는 의뢰는 자세히를 펼쳐 둔다.
  hrQ('quickLine').style.display=REQ?'none':''; hrQ('infoTitle').textContent=REQ?'의뢰 정보':'새 의뢰';
  hrQ('infoMore').open=!!REQ&&['end_client_name','end_client_party_id','work_place','start_ym','start_note','duration_months','requester_due'].some(k=>String(cur[k]??'').trim()!=='');
  if(!REQ) renderQuickLine();
  ['fAliasErr','fRequesterErr','fDurationErr','fReceivedErr','infoMsg'].forEach(i=>hrQ(i).textContent='');
  const pc=cur.requester_party_id?D.S36.filter(c=>c.party_id===cur.requester_party_id&&hrYes(c.is_active||'Y')).sort((a,b)=>hrYes(b.is_primary)-hrYes(a.is_primary))[0]:null;
  hrQ('fRequesterHelp').innerHTML=(pc?`요청자 담당자: ${hrEsc(pc.name)}${pc.title?' '+hrEsc(pc.title):''} · `:'')+'목록에 없으면 「+ 새 거래처 등록」을 고르세요.';
}
function showInfoFields(on){ hrQ('infoFields').style.display=on?'':'none'; hrQ('btnManual').style.display=on?'none':''; }
// ── 붙여넣어 채우기(v5.3.0) — 읽은 것만 칸에 넣는다. 저장은 하지 않는다 ──
let PASTED={};   // 앞서 붙여넣기로 채운 값 {칸: 값} — 글을 고쳐 다시 채울 때, 이번 글에 없고 사용자가 손대지 않은 값은 비운다(v5.3.1)
function pasteFill(){
  const text=hrQ('pfText').value, box=hrQ('pfResult');
  if(!text.trim()){ box.innerHTML='<div class="hr-notice warn">붙여넣은 내용이 없습니다.</div>'; return; }
  const r=cmnParseRequest(text,{parties:D.S27.filter(partyActive),roles:CODES.role,industries:CODES.industry,types:CODES.project_type,today:hrToday()}), q=r.req;
  if(!r.lines.length&&!Object.keys(q).length){ box.innerHTML='<div class="hr-notice warn" id="pfNone">읽을 수 있는 내용을 찾지 못했습니다. 위의 예시처럼 쉼표로 나누거나 「역할: TA」처럼 항목 이름을 적어 주세요. 「직접 입력」을 이용할 수도 있습니다.</div>'; return; }
  showInfoFields(true); const set=(id,v)=>{ const el=hrQ(id); if(v!==undefined&&v!==''){ el.value=v; PASTED[id]=el.value; } else if(PASTED[id]!==undefined){ if(el.value===PASTED[id]&&!['fReceived','fReceivedTime'].includes(id)) el.value=''; delete PASTED[id]; } };
  fillPartySelects(q.requester_party_id||hrQ('fRequester').value,q.end_client_party_id||hrQ('fClientParty').value);
  set('fAlias',q.alias); set('fClientName',q.end_client_name); set('fPlace',q.work_place); set('fStartYm',q.start_ym); set('fStartNote',q.start_note); set('fDuration',q.duration_months); set('fDue',q.requester_due); set('fReceived',q.received_at); set('fReceivedTime',q.received_time); set('fMemo',q.memo);
  hrQ('infoMore').open=true; if(r.lines.length){ DRAFTS=r.lines.map(l=>({...l,role_codes:(l.role_codes||[]).join(','),must_skills:(l.must_skills||[]).join(','),nice_skills:(l.nice_skills||[]).join(',')})); renderDrafts(); }
  const need=r.missing.filter(x=>['요청자','역할','등급','인원'].includes(x)), opt=r.missing.filter(x=>!need.includes(x)), out=[];
  out.push(`<div class="hr-notice" id="pfOk">아래 칸을 채웠습니다. 내용을 확인하고 「저장」을 누르세요.${need.length?` 저장하려면 <b>${need.join(' · ')}</b>이(가) 더 필요합니다.`:''}${opt.length?` 비어 있는 항목: ${opt.join(' · ')}(나중에 채워도 됩니다).`:''}</div>`);
  if(r.unread.length) out.push(`<div class="hr-notice warn" id="pfUnread">읽지 못한 말: ${r.unread.map(x=>`「${hrEsc(x)}」`).join(', ')} — 필요하면 직접 입력해 주세요.</div>`);
  r.notes.forEach(n=>out.push(`<div class="hr-notice warn" data-pf-note>${hrEsc(n)}${n.startsWith('요청자 ')?' <button type="button" class="btn btn-secondary btn-sm" id="btnPfParty" data-perm="edit">새 거래처로 등록</button>':''}</div>`));
  box.innerHTML=out.join('');
  const b=hrQ('btnPfParty'); if(b) b.onclick=async()=>{ const p=await hqNewParty({roles:['통로 회사'],name:r.requesterName}); if(!p) return; D.S27.push(p); fillPartySelects(p.party_id,hrQ('fClientParty').value); b.parentElement.remove(); hrQ('fRequesterErr').textContent=''; toast(`✓ 거래처 ‘${p.name}’을(를) 등록했습니다 (${p.party_id})`); };
}
// 저장 전 요청 인력 카드. 여러 명이면 카드가 여러 장이고, 「이 인력 빼기」로 지운다. 모두 빼면 한 줄 입력으로 돌아간다.
function renderDrafts(){
  const on=!!(DRAFTS&&DRAFTS.length); hrQ('draftLines').style.display=on?'':'none'; hrQ('quickLine').style.display=on||REQ?'none':'';
  hrQ('draftLines').innerHTML=on?`<div class="hr-lbl" style="margin:6px 0">요청 인력 ${DRAFTS.length}건 <span class="hr-sub">— 저장하면 의뢰와 함께 한 번에 등록됩니다</span></div>`+DRAFTS.map((l,i)=>lineCard(l,i)).join(''):'';
}
function dropDraft(card){ const i=parseInt(card.dataset.draft,10); DRAFTS=[...hrQ('draftLines').querySelectorAll('[data-draft]')].map(c=>{ const x=readLine(c); return {...x.v,rate_sell:x.sell,rate_buy_target:x.buy}; }); DRAFTS.splice(i,1); if(!DRAFTS.length) DRAFTS=null; renderDrafts(); }
async function saveInfo(){
  await hrBusy(hrQ('btnSaveInfo'),async()=>{
    ['fAliasErr','fRequesterErr','fDurationErr','fReceivedErr','infoMsg'].forEach(i=>hrQ(i).textContent='');
    const v={alias:hrQ('fAlias').value.trim(),requester_party_id:hrQ('fRequester').value,end_client_name:hrQ('fClientName').value.trim(),end_client_party_id:hrQ('fClientParty').value,
      disclose_client:hrQ('fDisclose').value,work_place:hrQ('fPlace').value.trim(),start_ym:hrQ('fStartYm').value,start_note:hrQ('fStartNote').value.trim(),
      duration_months:hrQ('fDuration').value.trim(),received_at:hrQ('fReceived').value,requester_due:hrQ('fDue').value};
    // 접수 일시 = 접수일 + 접수 시각(시각을 비우면 날짜만). 저장된 값과 분까지 같으면 초를 그대로 둔다
    const tm=hrQ('fReceivedTime').value, dt=v.received_at&&/^\d{2}:\d{2}/.test(tm)?`${v.received_at} ${tm.slice(0,5)}`:''; v.received_dt=dt&&REQ&&String(REQ.received_dt||'').slice(0,16)===dt?REQ.received_dt:dt?dt+':00':'';
    let bad=false;
    if(!v.alias){ hrQ('fAliasErr').textContent='별칭을(를) 입력해 주세요.'; bad=true; }
    if(!v.requester_party_id){ hrQ('fRequesterErr').textContent='요청자를(를) 선택해 주세요.'; bad=true; }
    if(!v.received_at){ hrQ('fReceivedErr').textContent='접수일을(를) 입력해 주세요.'; bad=true; }
    if(v.duration_months!==''&&!/^\d+$/.test(v.duration_months)){ hrQ('fDurationErr').textContent='기간은 0 이상의 정수(개월)로 입력해 주세요.'; bad=true; }
    // 빠른 등록의 필요 인력 한 줄 — 하나라도 입력했으면 역할·등급·인원이 모두 있어야 라인으로 저장한다(전부 비우면 의뢰만 저장)
    let ql=[];
    if(!REQ&&DRAFTS&&DRAFTS.length){
      [...hrQ('draftLines').querySelectorAll('[data-draft]')].forEach(c=>{ const x=readLine(c); if(!validateLine(c,x)){ bad=true; return; } ql.push({...x.v,rate_sell:x.sell,rate_buy_target:x.buy}); });
    } else if(!REQ){
      ['qlRolesErr','qlGradeErr','qlHcErr'].forEach(i=>hrQ(i).textContent='');
      const roles=[...hrQ('qlRoles').querySelectorAll('.hr-chip.on')].map(e=>e.dataset.role), grade=hrQ('qlGrade').value, hc=hrQ('qlHc').value.trim();
      if(roles.length||grade||hc){
        if(!roles.length){ hrQ('qlRolesErr').textContent='역할을(를) 선택해 주세요.'; bad=true; }
        if(!grade){ hrQ('qlGradeErr').textContent='등급을(를) 선택해 주세요.'; bad=true; }
        if(!/^\d+$/.test(hc)||parseInt(hc,10)<1){ hrQ('qlHcErr').textContent='인원 1 이상'; bad=true; }
        ql=[{role_codes:roles.join(','),grade,headcount:hc}];
      }
    }
    if(bad) return;
    if(!REQ){
      // 의뢰와 요청 인력을 한 번에 저장한다(전부 저장 또는 전부 취소 — v5.3.0. 종전에는 의뢰만 저장되고 요청 라인이 빠질 수 있었다)
      const memo=hrQ('fMemo').value.trim(), ops=[{t:'a',k:'S32',ref:'req',year:v.received_at.slice(0,4),row:{...v,...(memo?{memo}:{}),closed_state:'진행'}},...ql.map((l,i)=>({t:'a',k:'S33',row:{...l,request_id:'@@req',line_no:i+1,is_cancelled:'N'}}))];
      const r=await hrTx(ops);
      if(!r.ok){ hrQ('infoMsg').textContent=hrSaveFailText(r); return; }
      const id=r.res[0].id; toast(`✓ 의뢰를 등록했습니다 (${id})${ql.length?' — 이어서 매입처에 보내세요':''}`); REQ_ID=id; IS_NEW=false; hrQ('pfText').value=''; history.replaceState(null,'','request-detail.html?id='+encodeURIComponent(id));
      await loadAll(); if(ql.length) hrQ('secSend').scrollIntoView({block:'start',behavior:'smooth'}); return;
    } else {
      const ch={}; Object.keys(v).forEach(k=>{ if(String(REQ[k]??'')!==String(v[k])) ch[k]=v[k]; });
      if(!Object.keys(ch).length){ toast('변경된 내용이 없습니다'); return; }
      const r=await hrUpdate('S32',REQ.request_id,ch,{readUpdatedAt:REQ.updated_at});
      if(!r.ok){ hrQ('infoMsg').textContent=hrSaveFailText(r); return; }
      toast('✓ 저장했습니다');
    }
    await loadAll();
  });
}
async function saveMemo(){
  await hrBusy(hrQ('btnSaveMemo'),async()=>{
    hrQ('memoMsg').textContent=''; const memo=hrQ('fMemo').value;
    if(String(REQ.memo??'')===memo){ toast('변경된 내용이 없습니다'); return; }
    const r=await hrUpdate('S32',REQ.request_id,{memo},{readUpdatedAt:REQ.updated_at});
    if(!r.ok){ hrQ('memoMsg').textContent=hrSaveFailText(r); return; }
    toast('✓ 메모를 저장했습니다'); await loadAll();
  });
}

// ── ② 요청 라인 ─────────────────────────────────────────────────────────────
// 역할 칩 목록(요청 라인 카드·빠른 등록 공용). 끝에 「+ 새 역할」 칩을 붙인다(취소된 라인 제외).
function roleChipsHtml(roles,cancelled){
  const chips=[...CODES.role,...[...roles].filter(r=>!CODES.role.includes(r))].map(r=>`<span class="hr-chip${roles.has(r)?' on':''}${cancelled?' disabled':''}" data-role="${hrEsc(r)}">${hrEsc(r)}</span>`).join('');
  return chips+(cancelled?'':'<span class="hr-chip hr-chip-add" data-newrole="1">+ 새 역할</span>');
}
function renderQuickLine(){
  hrQ('qlRoles').innerHTML=roleChipsHtml(new Set(),false); hrQ('qlGrade').innerHTML=optList(GRADE4.map(g=>({v:g,t:g})),'','선택'); hrQ('qlHc').value='';
}
async function pickNewRole(chip){
  const r=await hqNewCode('role'); if(!r) return;
  CODES.role.push(r.name);
  document.querySelectorAll('.lc-roles').forEach(box=>{
    const add=box.querySelector('[data-newrole]'), c=document.createElement('span');
    c.className='hr-chip'+(box===chip.parentElement?' on':'')+(box.closest('.cancelled')?' disabled':''); c.dataset.role=r.name; c.textContent=r.name; box.insertBefore(c,add);
  });
  toast(`✓ ${HQ_CODE_LABEL.role} ‘${r.name}’을(를) 등록했습니다 (${r.code_id})`);
}
function lineCard(l,draft){   // draft = 저장 전 요청 인력의 순서(v5.3.0)
  const isDraft=draft!==undefined, isNew=!l||isDraft; const L=l||{}; const cancelled=!isNew&&cmnYes(L.is_cancelled);
  const f=DER&&!isNew?DER.lines.find(x=>x.line_id===L.line_id):null;
  const roles=new Set(hrSplit(L.role_codes));
  const candCount=isNew?0:D.S31.filter(c=>c.line_id===L.line_id).length;
  const dis=cancelled?' disabled':'';
  const man=w=>{ const m=hrWonToMan(w); return m===''?'':m; };
  const roleChips=roleChipsHtml(roles,cancelled);
  const inds=CODES.industry.includes(L.industry)||!L.industry?CODES.industry:[...CODES.industry,L.industry];
  const pts=CODES.project_type.includes(L.project_type)||!L.project_type?CODES.project_type:[...CODES.project_type,L.project_type];
  return `<div class="hr-line-card${cancelled?' cancelled':''}" data-line="${isNew?'':hrEsc(L.line_id)}" data-new="${isNew?1:0}"${isDraft?` data-draft="${draft}"`:''}>
    <div class="hr-row" style="justify-content:space-between;margin-bottom:8px"><b>${isDraft?'요청 인력 '+(draft+1):isNew?'새 요청 라인':hrEsc('라인 '+(L.line_no||''))}</b>
      <span>${cancelled?'<span class="hr-badge gray">취소됨</span>':(f?`<span class="hr-badge ${f.filled>=f.need?'green':'blue'}" data-fill>충원 ${f.filled}/${f.need}</span>`:'')}${candCount?` <span class="hr-sub">후보 ${candCount}명</span>`:''}</span></div>
    <div class="hr-lbl hr-req">역할 (겸임이면 복수 선택)</div><div class="hr-chips lc-roles" style="margin:4px 0">${roleChips||'<span class="hr-help">역할 코드가 없습니다. 설정 화면에서 코드를 먼저 등록하세요.</span>'}</div><div class="hr-err lc-err-roles"></div>
    <div class="hr-row">
      <div class="hr-field fixed" style="min-width:110px"><label class="hr-req">등급</label><select class="hr-select lc-grade"${dis}>${optList(GRADE4.map(g=>({v:g,t:g})),L.grade||'','선택')}</select><div class="hr-err lc-err-grade"></div></div>
      <div class="hr-field fixed" style="min-width:90px"><label class="hr-req">인원 (명)</label><input class="hr-input num lc-hc" inputmode="numeric" value="${hrEsc(L.headcount||'')}"${dis}><div class="hr-err lc-err-hc"></div></div>
      <div class="hr-field"><label>필수 기술 (쉼표)</label><input class="hr-input lc-must" value="${hrEsc(L.must_skills||'')}"${dis}></div>
      <div class="hr-field"><label>우대 기술 (쉼표)</label><input class="hr-input lc-nice" value="${hrEsc(L.nice_skills||'')}"${dis}></div>
    </div>
    <div class="hr-row">
      <div class="hr-field"><label>업종</label><select class="hr-select lc-ind" data-prev="${hrEsc(L.industry||'')}"${dis}>${optList(inds.map(x=>({v:x,t:x})),L.industry||'','선택 안 함')}${cancelled?'':`<option value="${HQ_NEW}">+ 새로 등록…</option>`}</select></div>
      <div class="hr-field"><label>프로젝트 유형</label><select class="hr-select lc-pt" data-prev="${hrEsc(L.project_type||'')}"${dis}>${optList(pts.map(x=>({v:x,t:x})),L.project_type||'','선택 안 함')}${cancelled?'':`<option value="${HQ_NEW}">+ 새로 등록…</option>`}</select></div>
      <div class="hr-field fixed" style="min-width:90px"><label>연령 하한</label><input class="hr-input num lc-amin" inputmode="numeric" value="${hrEsc(L.age_min||'')}"${dis}></div>
      <div class="hr-field fixed" style="min-width:90px"><label>연령 상한</label><input class="hr-input num lc-amax" inputmode="numeric" value="${hrEsc(L.age_max||'')}"${dis}><div class="hr-err lc-err-age"></div></div>
    </div>
    <div class="hr-rate-pair" style="margin-top:8px">
      <div class="hr-field"><label>판매 단가 (만원/월) · 요청자 제시</label><input class="hr-input num hr-amt lc-sell" inputmode="decimal" value="${hrEsc(hrFmtMan(L.rate_sell))}"${dis}></div>
      <div class="hr-field"><label>매입 목표 단가 (만원/월) · 매입처 제시</label><input class="hr-input num hr-amt lc-buy" inputmode="decimal" value="${hrEsc(hrFmtMan(L.rate_buy_target))}"${dis}></div>
    </div>
    <div class="hr-err lc-err-rate"></div>
    <div style="margin-top:6px" class="hr-sub">마진 <b class="lc-margin">${hrEsc(marginText(L.rate_sell,L.rate_buy_target))}</b> 만원/월 (판매 − 매입 목표, 저장하지 않음)</div>
    <div class="hr-err lc-msg" style="margin-top:6px"></div>
    <div class="hr-row" style="margin-top:8px">
      ${isDraft?'<button type="button" class="btn btn-secondary btn-sm" data-act="dropDraft">이 인력 빼기</button>':cancelled?'':`<button class="btn btn-primary btn-sm" data-act="saveLine">${isNew?'라인 추가':'저장'}</button>`}
      ${isDraft?'':isNew?'<button class="btn btn-secondary btn-sm" data-act="dropNew">닫기</button>':(cancelled?'<button class="btn btn-secondary btn-sm" data-act="restoreLine">취소 해제</button>':'<button class="btn btn-secondary btn-sm" data-act="cancelLine">라인 취소</button><button class="btn btn-danger btn-sm" data-act="deleteLine">삭제</button>')}
    </div></div>`;
}
function renderLines(){
  const box=hrQ('lineBox'); hrQ('btnAddLine').disabled=!REQ;
  if(!REQ){ box.innerHTML=needSaved(); hrQ('fillText').textContent=''; return; }
  hrQ('fillText').textContent=DER?`충원 ${DER.filled}/${DER.need}`:'';
  const cards=LINES.map(l=>lineCard(l)).join('')+(newLine?lineCard(null):'');
  box.innerHTML=cards||'<div class="hr-empty">요청 라인이 없습니다. “+ 요청 라인 추가”로 필요한 인력을 입력하세요.</div>';
}
function addLine(){ newLine=true; renderLines(); const c=hrQ('lineBox').querySelector('[data-new="1"]'); if(c) c.scrollIntoView({block:'nearest'}); }
function readLine(card){
  const roles=[...card.querySelectorAll('.lc-roles .hr-chip.on')].map(e=>e.dataset.role);
  const e=s=>q$(card,s); const v={role_codes:roles.join(','),grade:e('.lc-grade').value,headcount:e('.lc-hc').value.trim(),must_skills:hrSplit(e('.lc-must').value).join(','),nice_skills:hrSplit(e('.lc-nice').value).join(','),
    industry:e('.lc-ind').value,project_type:e('.lc-pt').value,age_min:e('.lc-amin').value.trim(),age_max:e('.lc-amax').value.trim()};
  const sell=hrManToWon(e('.lc-sell').value), buy=hrManToWon(e('.lc-buy').value);
  return {v,sell,buy};
}
function validateLine(card,x){
  const e=s=>q$(card,s); ['.lc-err-roles','.lc-err-grade','.lc-err-hc','.lc-err-age','.lc-err-rate','.lc-msg'].forEach(s=>e(s).textContent=''); let bad=false;
  if(!x.v.role_codes){ e('.lc-err-roles').textContent='역할을(를) 선택해 주세요.'; bad=true; }
  if(!x.v.grade){ e('.lc-err-grade').textContent='등급을(를) 선택해 주세요.'; bad=true; }
  if(!/^\d+$/.test(x.v.headcount)||parseInt(x.v.headcount,10)<1){ e('.lc-err-hc').textContent='인원을(를) 1 이상으로 입력해 주세요.'; bad=true; }
  const a=x.v.age_min, b=x.v.age_max;
  if((a!==''&&!/^\d+$/.test(a))||(b!==''&&!/^\d+$/.test(b))||(a!==''&&b!==''&&+a>+b)){ e('.lc-err-age').textContent='연령은 숫자로, 하한이 상한보다 크지 않게 입력해 주세요.'; bad=true; }
  if(Number.isNaN(x.sell)||Number.isNaN(x.buy)){ e('.lc-err-rate').textContent='단가는 0 이상의 숫자(만원)로 입력해 주세요.'; bad=true; }
  else if(rateTooBig(x.sell)||rateTooBig(x.buy)){ e('.lc-err-rate').textContent=RATE_BIG_MSG; bad=true; }
  return !bad;
}
async function saveLine(card){
  const isNew=card.dataset.new==='1'; const x=readLine(card); if(!validateLine(card,x)) return;
  const rec={...x.v,rate_sell:x.sell,rate_buy_target:x.buy};
  const msg=card.querySelector('.lc-msg');
  if(isNew){
    const no=Math.max(0,...LINES.map(l=>parseInt(l.line_no)||0))+1;
    const r=await hrAppend('S33',{...rec,request_id:REQ.request_id,line_no:no,is_cancelled:'N'});
    if(!r.ok){ msg.textContent=hrSaveFailText(r); return; }
    newLine=false; toast('✓ 요청 라인을 추가했습니다');
  } else {
    const cur=LINES.find(l=>l.line_id===card.dataset.line); const ch={};
    Object.keys(rec).forEach(k=>{ if(String(cur[k]??'')!==String(rec[k]??'')) ch[k]=rec[k]; });
    if(!Object.keys(ch).length){ toast('변경된 내용이 없습니다'); return; }
    const r=await hrUpdate('S33',cur.line_id,ch,{readUpdatedAt:cur.updated_at});
    if(!r.ok){ msg.textContent=hrSaveFailText(r); return; }
    toast('✓ 저장했습니다');
  }
  await loadAll();
}
async function setLineCancel(card,flag){
  const cur=LINES.find(l=>l.line_id===card.dataset.line); const msg=card.querySelector('.lc-msg');
  if(flag&&!confirm('이 라인을 취소 처리할까요? (후보·발송 이력은 그대로 남습니다)')) return;
  const r=await hrUpdate('S33',cur.line_id,{is_cancelled:flag?'Y':'N'},{readUpdatedAt:cur.updated_at});
  if(!r.ok){ msg.textContent=hrSaveFailText(r); return; }
  toast(flag?'✓ 라인을 취소했습니다':'✓ 라인 취소를 해제했습니다'); await loadAll();
}
async function deleteLine(card){
  const cur=LINES.find(l=>l.line_id===card.dataset.line); const msg=card.querySelector('.lc-msg'); msg.textContent='';
  if(D.S31.some(c=>c.line_id===cur.line_id)){ msg.textContent='후보가 있어 삭제할 수 없습니다. 취소로 처리해 주세요.'; return; }
  const sent=D.S34.filter(o=>o.line_id===cur.line_id).length;
  if(sent){ msg.textContent=`발송 기록 ${sent}건이 있어 삭제할 수 없습니다. 취소로 처리해 주세요.`; return; }   // 의뢰 삭제와 같은 규칙 — 기록이 있는 것은 지우지 않는다(사용자 지적 2026-10-12)
  if(!confirm('이 요청 라인을 삭제할까요? 되돌릴 수 없습니다.')) return;
  const r=await hrDelete('S33',cur.line_id,{readUpdatedAt:cur.updated_at});
  if(!r.ok){ msg.textContent=hrSaveFailText(r); return; }
  toast('✓ 라인을 삭제했습니다'); await loadAll();
}
document.addEventListener('click',ev=>{
  const chip=ev.target.closest('.lc-roles .hr-chip'); if(chip&&chip.dataset.newrole){ pickNewRole(chip); return; }
  if(chip&&!chip.classList.contains('disabled')){ chip.classList.toggle('on'); return; }
  const b=ev.target.closest('[data-act]'); if(!b) return; const card=b.closest('[data-line]'); if(!card) return;
  hrBusy(b,async()=>{
    switch(b.dataset.act){
      case 'saveLine': return saveLine(card); case 'dropNew': newLine=false; return renderLines(); case 'dropDraft': return dropDraft(card);
      case 'cancelLine': return setLineCancel(card,true); case 'restoreLine': return setLineCancel(card,false); case 'deleteLine': return deleteLine(card);
    }
  });
});
document.addEventListener('input',ev=>{
  const card=ev.target.closest('.hr-line-card'); if(!card||!(ev.target.matches('.lc-sell')||ev.target.matches('.lc-buy'))) return;
  const s=hrManToWon(q$(card,'.lc-sell').value), b=hrManToWon(q$(card,'.lc-buy').value);
  q$(card,'.lc-margin').textContent=(s===''||b===''||Number.isNaN(s)||Number.isNaN(b))?'-':marginText(s,b);
});

// ── ③ 매입처 발송 (v5.3.0: 공통 문구 하나 → 여러 매입처에 보내고 발송 기록을 한 번에 저장) ──────────
function searchParties(){ return D.S27.filter(p=>partyActive(p)&&hrSplit(p.roles).includes('매입처')).sort((a,b)=>String(a.name).localeCompare(String(b.name),'ko')); }
const dayPlus=(ymd,n)=>new Date(Date.parse(ymd)+n*86400000).toISOString().slice(0,10);
const LAST_SP_KEY='hfc_last_search_parties', LAST_HOW_KEY='hfc_last_send_method';
function lastSp(){ try{ return JSON.parse(localStorage.getItem(LAST_SP_KEY)||'[]'); }catch(e){ return []; } }
function rememberSp(ids){ try{ localStorage.setItem(LAST_SP_KEY,JSON.stringify([...ids])); }catch(e){} }
function lastHow(){ try{ const v=localStorage.getItem(LAST_HOW_KEY); return SEND_METHODS.includes(v)?v:SEND_METHODS[0]; }catch(e){ return SEND_METHODS[0]; } }
const SEND_METHODS=HR_TABS.S34.enums.send_method, SEND_KINDS=[['new','새 요청'],['change','변경 안내'],['close','종료 안내']];
const SHARE_WHY='이 기기의 브라우저는 공유 창을 지원하지 않습니다. 「복사」를 이용해 주세요.';
const canShare=()=>typeof navigator!=='undefined'&&typeof navigator.share==='function';
const isClosedReq=()=>!!(DER&&DER.closed);
// 보낼 수 있는 요청 인력: 새 요청 · 변경은 취소하지 않은 라인, 종료 안내는 발송한 적이 있는 라인(취소한 라인 포함)
function sendLines(){ const sent=new Set(ORDERS.map(o=>o.line_id)); return sendKind==='close'?LINES.filter(l=>sent.has(l.line_id)):LINES.filter(l=>!cmnYes(l.is_cancelled)); }
function pickedLines(){ return sendLines().filter(l=>selLines.has(l.line_id)); }
function pickedParties(){ return [...selParties].filter(id=>searchParties().some(p=>p.party_id===id)||sendKind!=='new'&&D.S27.some(p=>p.party_id===id)); }
const sentParties=()=>new Set(ORDERS.map(o=>o.party_id).filter(Boolean));
// 보낸 뒤 조건이 바뀐 발송 기록(v5.3.0 부터 기록한 것만 — 이전 기록은 요약에 담긴 항목이 달라 비교하지 않는다)
function changedOrders(){ const lm=hrMap(LINES,'line_id'); return ORDERS.filter(o=>{ const l=lm.get(o.line_id); return !cmnBlank(o.send_method)&&!cmnBlank(o.conditions)&&l&&!cmnYes(l.is_cancelled)&&!['후보 없음','종결'].includes(o.reply_state)&&!hasLater(o)&&condHead(o)!==orderConditions(l); }); }
// 발송 기록의 조건 요약(conditions): 첫 줄 = 등록된 조건 요약, 둘째 줄부터 = 실제로 보낸 문구(v5.3.1 부터. 그 전 기록은 첫 줄만 있다)
const condHead=o=>String(o.conditions??'').split('\n')[0], condSent=o=>String(o.conditions??'').split('\n').slice(1).join('\n');
const ordNo=o=>parseInt(String(o.order_id).replace(/^.*-/,''),10)||0;
const hasLater=o=>ORDERS.some(x=>x.party_id===o.party_id&&x.line_id===o.line_id&&ordNo(x)>ordNo(o));
// 매입처를 미리 고른다: 새 요청 = 매입 목표 단가의 단가대와 같은 매입처(아직 보내지 않은 곳), 단가대로 고를 수 없으면 지난번에 보낸 매입처. 변경 · 종료 안내 = 이미 보낸 매입처
function autoPick(){
  const sps=searchParties(), sent=sentParties(); selParties=new Set();
  if(sendKind!=='new'){ sent.forEach(id=>selParties.add(id)); sendPick=`이 의뢰를 보낸 매입처 ${selParties.size}곳을 선택했습니다.`; return; }
  const bands=[...new Set(pickedLines().map(l=>rateBandOf(l.rate_buy_target,STD)).filter(Boolean))], fit=sps.filter(p=>bands.includes(p.rate_band)), rest=fit.filter(p=>!sent.has(p.party_id));
  if(rest.length){ rest.forEach(p=>selParties.add(p.party_id)); sendPick=`매입 목표 단가가 ${bands.join(' · ')} 단가대여서 같은 단가대의 매입처 ${rest.length}곳을 선택했습니다.`; return; }
  if(fit.length){ sendPick=`${bands.join(' · ')} 단가대의 매입처에는 모두 보냈습니다.`; return; }
  const noBand=sps.filter(p=>!p.rate_band).length, last=lastSp().filter(id=>sps.some(p=>p.party_id===id)&&!sent.has(id)); last.forEach(id=>selParties.add(id));
  const why=!bands.length?'매입 목표 단가가 없어 단가대로 고르지 못했습니다.':`${bands.join(' · ')} 단가대로 지정한 매입처가 없습니다${noBand?`(단가대 미지정 ${noBand}곳 — 거래처 관리에서 지정하면 자동으로 선택됩니다)`:''}.`;
  sendPick=why+(last.length?` 지난번에 보낸 매입처 ${last.length}곳을 선택했습니다.`:' 보낼 매입처를 선택해 주세요.');
}
function renderSend(){
  const box=hrQ('sendBox'); if(!REQ){ box.innerHTML=needSaved(); return; }
  const closed=isClosedReq(); if(closed) sendKind='close'; else if(!sendInited&&sendKind==='close') sendKind='new';
  if(closed&&!ORDERS.length){ box.innerHTML=`<div class="hr-notice warn">${hrEsc(DER.status)}로 처리된 의뢰입니다. 보낸 매입처가 없어 종료 문구도 필요하지 않습니다. 새로 발송하려면 “진행으로 되돌리기”를 누르세요.</div>`; return; }
  if(!LINES.some(l=>!cmnYes(l.is_cancelled))&&!ORDERS.length){ box.innerHTML='<div class="hr-empty">요청 라인을 먼저 추가해 주세요.</div>'; return; }
  const lines=sendLines(); if(![...selLines].some(id=>lines.some(l=>l.line_id===id))||sendKind==='close') selLines=new Set(lines.map(l=>l.line_id));
  if(!sendInited){ autoPick(); sendInited=true; }
  const chg=closed?[]:changedOrders(), kinds=closed?[SEND_KINDS[2]]:SEND_KINDS.filter(([k])=>k==='new'||ORDERS.length), record=sendKind!=='close';
  box.innerHTML=`${closed?`<div class="hr-notice" data-closed>${hrEsc(DER.status)}로 처리된 의뢰입니다. 보낸 매입처에 종료 문구를 전달할 수 있습니다. 새로 발송하려면 먼저 “진행으로 되돌리기”를 누르세요.</div>`:''}
    <div id="lastSend"></div>
    ${chg.length&&sendKind!=='change'?`<div class="hr-notice warn" id="chgNote">보낸 뒤 조건이 바뀐 발송이 ${chg.length}건 있습니다. <button type="button" class="btn btn-secondary btn-sm" data-sk="change">변경 안내 작성</button></div>`:''}
    ${kinds.length>1?`<div class="hr-lbl">보낼 내용</div><div class="hr-chips" id="skChips" style="margin:4px 0 8px">${kinds.map(([k,t])=>`<span class="hr-chip${sendKind===k?' on':''}" data-sk="${k}">${t}</span>`).join('')}</div>`:''}
    <div class="hr-row" style="justify-content:space-between;align-items:center"><div class="hr-lbl hr-req">보낼 매입처 <span class="hr-sub" id="spCount"></span></div><div class="hr-row"><button type="button" class="btn btn-secondary btn-sm" data-spall="1">모두 선택</button><button type="button" class="btn btn-secondary btn-sm" data-spall="0">모두 해제</button></div></div>
    <div class="hr-chips" id="spChips" style="margin:4px 0"></div><div class="hr-help" id="spPick"></div><div class="hr-err" id="spErr"></div>
    <div class="hr-lbl" style="margin-top:8px">보낼 요청 인력</div><div class="hr-chips" id="slChips" style="margin:4px 0">${lines.map(l=>`<span class="hr-chip${selLines.has(l.line_id)?' on':''}" data-sl="${hrEsc(l.line_id)}">${hrEsc(lineLabel(l))}</span>`).join('')}</div><div class="hr-err" id="slErr"></div>
    ${record?`<div class="hr-row"><div class="hr-field fixed" style="min-width:170px"><label class="hr-req" for="sDue">회신 기한</label><input class="hr-input" type="date" id="sDue" value="${hrEsc(SEND_FORM.due||dayPlus(hrToday(),3))}"><div class="hr-err" id="sDueErr"></div></div>
      <div class="hr-field fixed" style="min-width:150px"><label for="sHow">발송 수단</label><select class="hr-select" id="sHow">${SEND_METHODS.map(m=>`<option${m===(SEND_FORM.how||lastHow())?' selected':''}>${m}</option>`).join('')}</select></div>
      <div class="hr-field fixed" style="min-width:170px"><label for="sSent">발송일</label><input class="hr-input" type="date" id="sSent" value="${hrToday()}"></div></div>`:''}
    <label class="hr-lbl" for="sText" style="display:block;margin-top:8px">매입처용 공통 문구 <span class="hr-sub">— 필요하면 고쳐서 보낼 수 있습니다</span></label>
    <textarea class="hr-textarea" id="sText" style="min-height:230px;margin-top:4px"></textarea><div id="sWarn" style="margin-top:6px"></div>
    <div class="hr-row hr-send-btns" style="margin-top:10px;align-items:center">
      <button type="button" class="btn btn-primary" id="btnCopy">${record?'복사 · 발송 기록':'종료 문구 복사'}</button>
      <button type="button" class="btn btn-secondary" id="btnShare">공유${record?' · 발송 기록':''}</button>
      <button type="button" class="btn btn-secondary" id="btnMail">메일 작성${record?' · 발송 기록':''}</button>
      ${record?'<button type="button" class="btn btn-secondary" id="btnSend">기록만 저장</button>':''}</div>
    <div class="hr-help" id="sWhy" style="margin-top:4px"></div>
    <div class="hr-help" style="margin-top:4px">${record?'한 번 복사하면 선택한 매입처 전체의 발송 기록이 저장됩니다. 카카오톡에 붙여넣은 뒤 「전달」로 여러 대화방에 보내세요. 잘못 눌렀으면 바로 아래에 표시되는 「기록 취소」로 되돌립니다. ':''}시스템이 매입처에 직접 보내지는 않습니다. 판매 단가와 마진은 문구에 들어가지 않습니다.</div>
    <div class="hr-err" id="sendMsg" style="margin-top:6px"></div>`;
  renderParties(); makeText(); renderLast();
  hrQ('btnCopy').onclick=()=>hrBusy(hrQ('btnCopy'),sendByCopy); hrQ('btnShare').onclick=()=>hrBusy(hrQ('btnShare'),sendByShare); hrQ('btnMail').onclick=()=>hrBusy(hrQ('btnMail'),sendByMail); if(hrQ('btnSend')) hrQ('btnSend').onclick=()=>hrBusy(hrQ('btnSend'),recordOnly);
}
function renderParties(){
  const sps=searchParties(), sent=sentParties(), list=sendKind==='new'?sps:[...D.S27.filter(p=>sent.has(p.party_id))], cnt={}; ORDERS.forEach(o=>{ (cnt[o.party_id]=cnt[o.party_id]||new Set()).add(o.sent_dt||o.sent_at||o.order_id); });
  hrQ('spChips').innerHTML=(list.length?list.map(p=>`<span class="hr-chip${selParties.has(p.party_id)?' on':''}" data-sp="${hrEsc(p.party_id)}">${hrEsc(p.name)} <span class="hr-sub">${hrEsc(p.rate_band||'단가대 미지정')}${sent.has(p.party_id)?' · 보냄':''}</span></span>`).join(''):'<span class="hr-help">매입처로 구분한 거래처가 없습니다. 「+ 새 매입처」로 등록하세요.</span>')+(sendKind==='new'?'<span class="hr-chip hr-chip-add" data-newsp="1">+ 새 매입처</span>':'');
  hrQ('spPick').textContent=sendPick; sendState();
}
// 단추의 켜짐과 사유(매입처 수 · 확인할 내용 · 공유와 메일을 쓸 수 있는가)
function mailList(){ const out=[], none=[], pm=hrMap(D.S27,'party_id'); pickedParties().forEach(id=>{ const c=D.S36.filter(x=>x.party_id===id&&hrYes(x.is_active||'Y')&&!cmnBlank(x.email)).sort((a,b)=>hrYes(b.is_primary)-hrYes(a.is_primary))[0]; if(c&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(c.email).trim())) out.push({id,email:String(c.email).trim()}); else none.push(hrPartyName(pm,id)); }); return {out,none}; }
function sendState(){
  const n=pickedParties().length, empty=!hrQ('sText').value.trim(), ck=hrQ('sAlertOk'), hold=!!ck&&!ck.checked, m=mailList(), why=[]; hrQ('spCount').textContent=n?`${n}곳 선택`:'선택 없음';
  const off=(id,v)=>{ const b=hrQ(id); if(b&&!b.dataset.roOff) b.disabled=v; }; off('btnCopy',hold||empty||!n); off('btnShare',hold||empty||!n||!canShare()); off('btnMail',hold||empty||!n||!m.out.length); off('btnSend',empty||!n);
  if(empty) why.push('문구가 비어 있습니다. 문구를 적거나 「처음 문구로」를 누르세요.'); else if(hold) why.push('위의 내용을 확인해야 보낼 수 있습니다.'); else if(!n) why.push('보낼 매입처를 선택하면 켜집니다.'); else { if(!canShare()) why.push('공유: '+SHARE_WHY); if(!m.out.length) why.push('메일: 선택한 매입처에 등록된 담당자 메일이 없습니다. 거래처 관리에서 담당자를 등록해 주세요.'); else if(m.none.length) why.push(`메일: ${m.none.join(', ')}은(는) 메일이 없어 제외됩니다.`); }
  hrQ('sWhy').textContent=why.join(' ');
}
function msgNames(){ const pm=hrMap(D.S27,'party_id'), cp=pm.get(REQ.end_client_party_id), rq=pm.get(REQ.requester_party_id); return {cp,names:[REQ.end_client_name,...[cp,rq].filter(Boolean).flatMap(p=>[p.name,...hrSplit(p.aliases)])]}; }
function makeText(){
  const {cp,names}=msgNames(), r=cmnBuildCommonMessage({kind:sendKind,req:REQ,lines:pickedLines(),replyDue:hrQ('sDue')?hrQ('sDue').value:'',clientName:cp?cp.name:REQ.end_client_name,names,template:TEMPLATE});
  AUTO_TEXT=r.ok?r.text:''; const e=SEND_EDITS[sendKind]; hrQ('sText').value=e?e.text:AUTO_TEXT; checkText(r.ok?r.warnings:[r.message]);
}
function checkText(warnings){
  const {names}=msgNames(), al=cmnMsgCheck(hrQ('sText').value,{names:cmnYes(REQ.disclose_client)?[]:names,lines:LINES}), box=hrQ('sWarn'); if(warnings) box.dataset.w=JSON.stringify(warnings); const ws=JSON.parse(box.dataset.w||'[]'), e=SEND_EDITS[sendKind], stale=!!e&&e.base!==AUTO_TEXT;
  box.innerHTML=(ws.length?`<div class="hr-notice warn">${ws.map(hrEsc).join(' ')}</div>`:'')+(e?`<div class="hr-notice${stale?' warn':''}" id="sEdited">${stale?'<span id="sStale">문구를 고친 뒤 조건이나 선택이 바뀌었습니다. 고친 문구에는 반영되지 않았으니 확인해 주세요.</span>':'직접 고친 문구입니다. 이 문구 그대로 보내고 발송 기록에도 남깁니다.'} <button type="button" class="btn btn-secondary btn-sm" id="btnRemake">처음 문구로</button></div>`:'')
    +(al.length?`<div class="hr-notice err" id="sAlert">${al.map(hrEsc).join(' ')} 매입처에 보내도 되는 내용인지 확인해 주세요.<label style="display:flex;gap:6px;align-items:center;margin-top:6px;cursor:pointer"><input type="checkbox" id="sAlertOk"> 확인했습니다</label></div>`:'');
  const b=hrQ('btnRemake'); if(b) b.onclick=()=>{ delete SEND_EDITS[sendKind]; makeText(); }; const c=hrQ('sAlertOk'); if(c) c.onchange=sendState; sendState();
}
function setKind(k){ sendKind=k; sendInited=false; selLines=new Set(); renderSend(); }
document.addEventListener('click',ev=>{
  const sp=ev.target.closest('[data-sp]'); if(sp){ const id=sp.dataset.sp; selParties.has(id)?selParties.delete(id):selParties.add(id); sp.classList.toggle('on'); sendState(); return; }
  const sl=ev.target.closest('[data-sl]'); if(sl){ const id=sl.dataset.sl; selLines.has(id)?selLines.delete(id):selLines.add(id); sl.classList.toggle('on'); makeText(); return; }
  const sk=ev.target.closest('[data-sk]'); if(sk){ setKind(sk.dataset.sk); return; }
  const sa=ev.target.closest('[data-spall]'); if(sa){ selParties=sa.dataset.spall==='1'?new Set(sendKind==='new'?searchParties().map(p=>p.party_id):[...sentParties()]):new Set(); sendPick=''; renderParties(); return; }
  if(ev.target.closest('[data-newsp]')) pickNewSearch();
});
document.addEventListener('input',ev=>{ if(ev.target.id==='sText'){ const v=ev.target.value, e=SEND_EDITS[sendKind]; if(v===AUTO_TEXT) delete SEND_EDITS[sendKind]; else SEND_EDITS[sendKind]={text:v,base:e?e.base:AUTO_TEXT}; const c=ev.target.selectionStart; checkText(); try{ ev.target.setSelectionRange(c,c); }catch(e){} } });
document.addEventListener('change',ev=>{ if(ev.target.id==='sDue'){ SEND_FORM.due=ev.target.value; makeText(); } if(ev.target.id==='sHow') SEND_FORM.how=ev.target.value; });
async function pickNewSearch(){
  const p=await hqNewParty({roles:['매입처']}); if(!p) return;
  D.S27.push(p); selParties.add(p.party_id); renderParties(); toast(`✓ 매입처 ‘${p.name}’을(를) 등록했습니다 (${p.party_id})`);
}
function sendInput(){
  ['spErr','slErr','sDueErr','sendMsg'].forEach(i=>{ if(hrQ(i)) hrQ(i).textContent=''; });
  const due=hrQ('sDue')?hrQ('sDue').value:'', parties=pickedParties(), lines=pickedLines(); let bad=false;
  if(!parties.length){ hrQ('spErr').textContent='보낼 매입처를 선택해 주세요.'; bad=true; }
  if(!lines.length){ hrQ('slErr').textContent='보낼 요청 인력을 선택해 주세요.'; bad=true; }
  if(sendKind!=='close'&&!due){ hrQ('sDueErr').textContent='회신 기한을(를) 입력해 주세요.'; bad=true; }
  return bad?null:{parties,lines,due,text:hrQ('sText').value,sent:hrQ('sSent')?hrQ('sSent').value||hrToday():hrToday(),how:hrQ('sHow')?hrQ('sHow').value:''};
}
async function copySend(t){
  try{ await navigator.clipboard.writeText(t); return true; }catch(e){ try{ hrQ('sText').focus(); hrQ('sText').select(); return document.execCommand('copy'); }catch(e2){ return false; } }
}
// 복사 · 공유 · 메일 작성이 된 뒤에만 기록한다. 시스템은 실제로 보냈는지 알 수 없으므로, 보내지 않았으면 「기록 취소」로 되돌린다
async function sendByCopy(){
  const x=sendInput(); if(!x) return;
  if(!await copySend(x.text)){ hrQ('sendMsg').textContent='복사하지 못했습니다. 문구를 직접 선택해 복사해 주세요. 발송 기록은 저장하지 않았습니다(보냈으면 「기록만 저장」을 누르세요).'; return; }
  if(sendKind==='close'){ toast('✓ 종료 문구를 복사했습니다'); return; }
  await saveOrders(x,`복사했습니다. ${x.how==='카카오톡'?'카카오톡에 붙여넣어 ':''}`);
}
async function sendByShare(){
  const x=sendInput(); if(!x) return;
  try{ await navigator.share({text:x.text}); }
  catch(e){ if(e&&e.name==='AbortError'){ toast('공유를 취소했습니다. 발송 기록은 저장하지 않았습니다.'); return; } hrQ('sendMsg').textContent='공유 창을 열지 못했습니다. 「복사」를 이용해 주세요. 발송 기록은 저장하지 않았습니다.'; return; }
  if(sendKind!=='close') await saveOrders(x,'공유 창으로 전달했습니다. ');
}
const openMail=url=>{ location.href=url; };
async function sendByMail(){
  const x=sendInput(); if(!x) return; const m=mailList(); if(!m.out.length) return;
  const subj=`[HFC컨설팅] ${sendKind==='close'?'인력 요청 종료':sendKind==='change'?'인력 요청 조건 변경':'인력 요청'}: ${x.lines.map(cmnHeadSay).join(', ')}`, u=cmnMailto(m.out.map(o=>o.email),subj,x.text); if(!u) return;
  const copied=u.body?true:await copySend(x.text); openMail(u.url); const note=u.body?'메일 작성 창을 열었습니다. ':copied?'문구가 길어 본문은 복사해 두었습니다. 열린 메일 작성 창에 붙여넣어 주세요. ':'문구가 길어 본문을 넣지 못했습니다. 문구를 직접 복사해 붙여넣어 주세요. ';
  if(sendKind==='close'){ toast(note); return; }
  await saveOrders({...x,parties:m.out.map(o=>o.id),how:'메일'},note+(m.none.length?`메일이 없는 ${m.none.join(', ')}은(는) 기록하지 않았습니다. `:''));
}
async function recordOnly(){ const x=sendInput(); if(x) await saveOrders(x,''); }
// 선택한 매입처 × 요청 인력의 발송 기록을 한 번에 저장한다(전부 저장 또는 전부 취소)
async function saveOrders(x,lead){
  const pm=hrMap(D.S27,'party_id'), dups=[]; if(sendKind==='new') x.parties.forEach(p=>x.lines.forEach(l=>{ if(ORDERS.some(o=>o.party_id===p&&o.line_id===l.line_id)) dups.push(`${hrPartyName(pm,p)} · ${lineLabel(l)}`); }));
  if(dups.length&&!confirm(`이미 발송 기록이 있습니다: ${dups.join(', ')}\n그래도 발송 기록을 또 추가할까요?`)){ toast('발송 기록은 추가하지 않았습니다'); return; }
  const now=x.sent===hrToday()?hrNow():'', ops=[]; x.parties.forEach(p=>x.lines.forEach(l=>ops.push({t:'a',k:'S34',row:{request_id:REQ.request_id,line_id:l.line_id,party_id:p,sent_at:x.sent,sent_dt:now,send_method:x.how,reply_due:x.due,offered_rate_buy:l.rate_buy_target||'',conditions:orderConditions(l)+'\n'+x.text.trim(),reply_state:'대기'}})));
  const r=await hrTx(ops); if(!r.ok){ hrQ('sendMsg').textContent=`${lead}발송 기록은 저장하지 못했습니다. ${hrSaveFailText(r)} 보냈으면 「기록만 저장」으로 다시 저장해 주세요.`; return; }
  rememberSp(x.parties); try{ localStorage.setItem(LAST_HOW_KEY,x.how); }catch(e){}
  LASTSEND={ids:r.res.map(o=>({id:o.id,updated_at:o.updated_at})),text:`${lead}${x.parties.length}곳(${x.parties.map(p=>hrPartyName(pm,p)).join(', ')})의 발송 기록 ${ops.length}건을 저장했습니다.`};
  toast(`✓ 매입처 ${x.parties.length}곳의 발송 기록을 저장했습니다`); sendKind='new'; await reloadOrders(); 
}
function renderLast(){ const el=hrQ('lastSend'); if(!el) return; el.innerHTML=LASTSEND?`<div class="hr-notice" id="lastNote">✓ ${hrEsc(LASTSEND.text)} <button type="button" class="btn btn-secondary btn-sm" id="btnUndoSend">기록 취소</button></div>`:''; const b=hrQ('btnUndoSend'); if(b) b.onclick=()=>hrBusy(b,undoSend); }
async function undoSend(){
  if(!LASTSEND||!confirm(`방금 저장한 발송 기록 ${LASTSEND.ids.length}건을 취소합니다. 취소할까요?`)) return;
  const r=await hrTx(LASTSEND.ids.map(o=>({t:'d',k:'S34',id:o.id,base:o.updated_at})));
  if(!r.ok){ hrQ('sendMsg').textContent=(r.code==='WRITE_FAIL'?'이 발송으로 들어온 후보가 있거나 기록이 바뀌어 취소하지 못했습니다. 아래 발송 내역에서 확인해 주세요. ':'')+hrSaveFailText(r); return; }
  LASTSEND=null; toast('✓ 발송 기록을 취소했습니다'); await reloadOrders();
}
// 발송 내역만 다시 읽어 ③ · ④와 상단을 다시 그린다
async function reloadOrders(){
  const r=await hrReadMany(['S34']); if(r.failed.length){ toast('발송 내역을 다시 읽지 못했습니다. 새로고침해 주세요.',true); return; }
  D.S34=dedupe(r.tabs.S34.rows,HEADERS.S34[0]); ORDERS=D.S34.filter(o=>o.request_id===REQ.request_id);
  DER=cmnDeriveRequests({reqs:[REQ],lines:D.S33,cands:D.S31,orders:D.S34},hrToday())[REQ.request_id];
  sendInited=false; renderTop(); renderSend(); renderOrders(); if(typeof renderResumes==='function') renderResumes(); if(typeof renderPromote==='function') renderPromote();
}
// 보낸 조건 요약(발송 기록에 남긴다). 조건이 바뀌었는지 비교하는 기준이기도 하다
function orderConditions(l){
  const parts=[lineLabel(l)]; const must=hrSplit(l.must_skills).join(', '); if(must) parts.push('필수: '+must);
  const rate=cmnRateText(l.rate_buy_target); parts.push(rate?`단가 ${rate}`:'단가 협의'); if(!cmnBlank(REQ.work_place)) parts.push(REQ.work_place); const p=cmnPeriodSay(REQ); if(p) parts.push(p); return parts.join(' · ').replace(/\s*\n\s*/g,' ');
}

// ── ④ 발송 내역·회신 관리 ───────────────────────────────────────────────────
function renderOrders(){
  const box=hrQ('orderBox'); if(!REQ){ box.innerHTML=needSaved(); return; }
  if(!ORDERS.length){ box.innerHTML='<div class="hr-empty">아직 발송한 매입처가 없습니다.</div>'; return; }
  const pm=hrMap(D.S27,'party_id'), lm=hrMap(D.S33,'line_id'); const closed=DER&&DER.closed; const today=hrToday(), chgIds=new Set(changedOrders().map(o=>o.order_id));
  box.innerHTML=ORDERS.map(o=>{
    const later=hasLater(o)&&(o.reply_state||'대기')==='대기', d=later?{delayed:false}:cmnReplyDelay(o,REQ,today); const l=lm.get(o.line_id), chg=chgIds.has(o.order_id);
    const closedWait=closed&&o.reply_state==='대기';
    return `<div class="hr-line-card" data-order="${hrEsc(o.order_id)}">
      <div class="hr-row" style="justify-content:space-between;margin-bottom:6px"><b>${hrEsc(hrPartyName(pm,o.party_id))}</b><span class="hr-sub">${hrEsc(l?lineLabel(l):'(전체 라인)')} · ${o.sent_dt||o.sent_at?`발송 ${hrEsc(o.sent_dt?String(o.sent_dt).slice(0,16):o.sent_at)}`:'발송 기록 없이 받음'}${o.send_method?' · '+hrEsc(o.send_method):''}${o.replied_dt?' · 회신 '+hrEsc(String(o.replied_dt).slice(0,16)):''}</span>
        <span>${later?'<span class="hr-badge gray" data-later>다시 보냄</span> ':''}${chg&&!closed?'<span class="hr-badge amber" data-chg>조건 변경됨</span> ':''}${d.delayed?`<span class="hr-badge red" data-delay>지연 ${d.days}일</span>`:''}${closedWait?'<span class="hr-badge gray">종결(의뢰 '+hrEsc(DER.status)+')</span>':''}</span></div>
      <div class="hr-row">
        <div class="hr-field fixed" style="min-width:150px"><label>회신 상태</label><select class="hr-select oc-state">${optList(ORDER_STATES.map(s=>({v:s,t:s})),o.reply_state||'대기')}</select></div>
        <div class="hr-field fixed" style="min-width:160px"><label>회신 기한</label><input class="hr-input oc-due" type="date" value="${hrEsc(o.reply_due||'')}"></div>
        <div class="hr-field fixed" style="min-width:160px"><label>회신일</label><input class="hr-input oc-repl" type="date" value="${hrEsc(o.replied_at||'')}"></div>
        <div class="hr-field fixed" style="min-width:120px"><label>제시 매입 단가 (만원/월)</label><input class="hr-input num hr-amt oc-rate" inputmode="decimal" value="${hrEsc(hrFmtMan(o.offered_rate_buy))}"></div>
      </div>
      <div class="hr-row"><div class="hr-field"><label>조건 요약</label><input class="hr-input oc-cond" value="${hrEsc(condHead(o))}"></div><div class="hr-field"><label>메모</label><input class="hr-input oc-memo" value="${hrEsc(o.memo||'')}"></div></div>
      ${condSent(o)?`<details class="oc-sent-box" style="margin-top:8px"><summary class="hr-sub" style="cursor:pointer">보낸 문구 보기</summary><div class="oc-sent hr-notice" style="white-space:pre-wrap;margin-top:6px">${hrEsc(condSent(o))}</div></details>`:''}
      <div class="oc-resume" data-resume="${hrEsc(o.order_id)}"></div>
      <div class="hr-err oc-msg" style="margin-top:6px"></div>
      <div class="hr-row" style="margin-top:8px"><button class="btn btn-primary btn-sm" data-oact="save">저장</button>${['대기','조건 협의 중'].includes(o.reply_state||'대기')&&!closed?'<button class="btn btn-secondary btn-sm" data-oact="none">후보 없음으로 종결</button>':''}<button class="btn btn-danger btn-sm" data-oact="delete">삭제</button></div></div>`;
  }).join('');
  CARD0=cardValues();
}
// v5.4.0 이력서를 올린 뒤 발송 내역을 다시 그려도, 다른 카드에서 고치고 아직 저장하지 않은 값은 남긴다
let CARD0={};
const CARD_FIELDS=['oc-state','oc-due','oc-repl','oc-rate','oc-cond','oc-memo'];
function cardValues(){ const out={}; hrQ('orderBox').querySelectorAll('[data-order]').forEach(c=>{ if(!c.classList.contains('hr-line-card')) return; out[c.dataset.order]=Object.fromEntries(CARD_FIELDS.map(k=>[k,q$(c,'.'+k).value])); }); return out; }
function cardEdits(skipId){ const now=cardValues(), out={}; Object.keys(now).forEach(id=>CARD_FIELDS.forEach(k=>{ if(id===skipId&&['oc-state','oc-repl'].includes(k)) return; if(CARD0[id]&&now[id][k]!==CARD0[id][k]) (out[id]=out[id]||{})[k]=now[id][k]; })); return out; }
function cardEditsBack(e){ hrQ('orderBox').querySelectorAll('[data-order]').forEach(c=>{ const x=e[c.dataset.order]; if(x&&c.classList.contains('hr-line-card')) Object.keys(x).forEach(k=>{ q$(c,'.'+k).value=x[k]; }); }); }
const ORDER_STATES=HR_TABS.S34.enums?HR_TABS.S34.enums.reply_state:['대기','조건 협의 중','후보 추천','후보 없음','종결'];
document.addEventListener('click',ev=>{
  const b=ev.target.closest('[data-oact]'); if(!b) return; const card=b.closest('[data-order]');
  hrBusy(b,()=>b.dataset.oact==='delete'?deleteOrder(card):b.dataset.oact==='none'?closeOrderNone(card):saveOrder(card));
});
// 발송 기록 삭제 — 잘못 기록한 것을 지운다(변경 005). 이 발송으로 들어온 후보(S31.order_id)가 있으면 삭제하지 않는다. 직전에 시트를 다시 읽어 확인하고, 확인하지 못하면 삭제하지 않는다.
async function deleteOrder(card){
  const cur=ORDERS.find(o=>o.order_id===card.dataset.order); const msg=card.querySelector('.oc-msg'); msg.textContent='';
  const r=await hrReadMany(['S34','S31','S28']); if(r.failed.length){ msg.textContent='사용 여부를 확인하지 못해 삭제하지 않았습니다. 다시 시도해 주세요.'; return; }
  const fresh=r.tabs.S34.rows.find(o=>o.order_id===cur.order_id); if(!fresh){ msg.textContent='이미 삭제된 발송 기록입니다.'; return; }
  const n=r.tabs.S31.rows.filter(c=>c.order_id===cur.order_id).length;
  if(n){ msg.textContent=`이 발송으로 들어온 후보 ${n}명이 연결되어 있어 삭제할 수 없습니다.`; return; }
  const nf=r.tabs.S28.rows.filter(f=>f.order_id===cur.order_id).length;
  if(nf){ msg.textContent=`이 발송으로 받은 이력서 ${nf}건이 연결되어 있어 삭제할 수 없습니다.`; return; }
  const pm=hrMap(D.S27,'party_id');
  if(!confirm(`${hrPartyName(pm,cur.party_id)} 발송 기록(${cur.order_id})을 삭제합니다. 되돌릴 수 없습니다. 삭제할까요?`)) return;
  const d=await hrDelete('S34',cur.order_id,{readUpdatedAt:fresh.updated_at}); if(!d.ok){ msg.textContent=hrSaveFailText(d); return; }
  toast('✓ 발송 기록을 삭제했습니다'); await loadAll();
}
// 「후보 없음으로 종결」 — 회신 상태를 후보 없음, 회신일을 오늘로 한 번에 저장한다(수동 상태 선택 5종 중 사람이 직접 판단해야 하는 유일한 경우)
async function closeOrderNone(card){
  const cur=ORDERS.find(o=>o.order_id===card.dataset.order), msg=card.querySelector('.oc-msg'); msg.textContent='';
  const r=await hrUpdate('S34',cur.order_id,{reply_state:'후보 없음',replied_at:cur.replied_at||hrToday(),...(cur.replied_at?{}:{replied_dt:hrNow()})},{readUpdatedAt:cur.updated_at});
  if(!r.ok){ msg.textContent=hrSaveFailText(r); return; }
  toast('✓ 후보 없음으로 종결했습니다'); await loadAll();
}
async function saveOrder(card){
  const cur=ORDERS.find(o=>o.order_id===card.dataset.order); const e=s=>q$(card,s); const msg=e('.oc-msg'); msg.textContent='';
  const state=e('.oc-state').value, due=e('.oc-due').value; let repl=e('.oc-repl').value; const rate=hrManToWon(e('.oc-rate').value);
  if(!due){ msg.textContent='회신 기한을(를) 입력해 주세요.'; return; }
  if(Number.isNaN(rate)){ msg.textContent='단가는 0 이상의 숫자(만원)로 입력해 주세요.'; return; }
  if(rateTooBig(rate)){ msg.textContent=RATE_BIG_MSG; return; }
  if(state!==(cur.reply_state||'대기')&&repl===(cur.replied_at||'')) repl=state==='대기'?'':hrToday();   // 상태를 바꾸면 회신일은 오늘(직접 고친 값이 있으면 그대로)
  const rec={reply_state:state,reply_due:due,replied_at:repl,offered_rate_buy:rate,conditions:[e('.oc-cond').value.trim(),condSent(cur)].filter((v,i)=>i===0||v).join('\n'),memo:e('.oc-memo').value.trim()};
  if(repl!==(cur.replied_at||'')) rec.replied_dt=repl===hrToday()?hrNow():'';   // 회신일이 오늘이면 회신 일시도 남긴다(지난 날짜를 직접 적으면 시각은 비운다)
  const ch={}; Object.keys(rec).forEach(k=>{ if(String(cur[k]??'')!==String(rec[k]??'')) ch[k]=rec[k]; });
  if(!Object.keys(ch).length){ toast('변경된 내용이 없습니다'); return; }
  const r=await hrUpdate('S34',cur.order_id,ch,{readUpdatedAt:cur.updated_at});
  if(!r.ok){ msg.textContent=hrSaveFailText(r); return; }
  toast('✓ 저장했습니다'); await loadAll();
}
window.addEventListener('load',loadAll);
