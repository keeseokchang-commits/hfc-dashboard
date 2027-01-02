// HFC scr-request-cands.js v5.6.0 — STF-SCR-02 의뢰 상세 ⑤ 후보 단계 · ⑥의 「클로드 채팅에 직접 묻기」(질문 문구 만들기. 추천은 scr-request-reco.js)
// 근거: 프로그램 설계서 §5(SCR-02) ⑤⑥, §25(CMN-08), §22(CMN-05). scr-request-detail.js 의 전역(D·REQ·LINES·CODES·PM 등)을 그대로 쓴다.
// 쓰는 탭: S31(채택 경로 is_adopted 수정) · S38/S31.stage(CMN-05 가 함) / 읽기: S20·S21·S22·S23·S25·S26·S28·S29(후보 이름·이력 — 이 두 영역을 그릴 때만 따로 읽는다)
// 정한 것(2026-10-15):
//   · 사람 자료 탭이 하나라도 읽히지 않으면 ⑤는 후보 번호만으로 단계 변경까지는 되게 두고 ⑥은 "읽지 못함"으로 막는다(다른 영역은 정상).
//   · ⑤ 단계 변경은 CMN-05 를 그대로 부른다. 탈락=사유 필수, 인터뷰=유형·일시 입력. 같은 단계 저장은 "이미 같은 단계입니다."
//   · 중복 추천 = 같은 의뢰 안에서 같은 사람이 둘 이상 경로로 들어온 경우. 경로·제시 단가를 나란히 보이고 "채택 경로"를 하나 고른다(S31.is_adopted, 나머지는 N).
//   · 사업기회 승격·견적 반영은 scr-request-promote.js (v2.9.111).
//   · ⑥ 문구는 어디에도 저장하지 않는다. 라인을 바꾸면 후보 선택은 초기화한다.
let PV=null, PV_FAIL=false, PV_DATA={}, candLine='', askSel=new Set(), askKind=CMN_ASK_KINDS[0], askExtra='', askResult=null, PROMPT_TPL='';
const CAND_KEYS=['S20','S21','S22','S23','S25','S26','S28','S29'];
async function loadPeople(){
  PV=null; PV_FAIL=false; PV_DATA={};
  const r=await hrReadMany([...CAND_KEYS,'S10','S38']);
  if(r.failed.length){ PV_FAIL=true; return; }
  CAND_KEYS.forEach(k=>{ PV_DATA[k]=r.tabs[k].rows; }); PV_DATA.S38=r.tabs.S38.rows;
  PV_DATA.gone=[]; if(!hrRoView()) try{ PV_DATA.gone=(await dbRpc('hr_trash_list',{p_request_id:REQ.request_id})||[]).filter(t=>!t.restored_at).flatMap(t=>t.info.aliases||[]); }catch(e){}   // v5.6.0 삭제한 후보에게 쓴 기호
  PROMPT_TPL=''; r.tabs.S10.rows.forEach(s=>{ if(String(s.category??'').trim()===S10_HR_SETTING_CAT&&String(s.setting_key??'').trim()==='claude_prompt_template') PROMPT_TPL=String(s.setting_value??''); });
  const st={}; r.tabs.S10.rows.forEach(s=>{ const v=parseInt(s.setting_value,10); if(['short_tenure_months','exit_alert_days','reconfirm_days'].includes(s.setting_key)&&!isNaN(v)) st[s.setting_key]=v; });
  PV=cmnPersonViews({persons:PV_DATA.S20,roles:PV_DATA.S21,skills:PV_DATA.S22,careers:PV_DATA.S23,assigns:PV_DATA.S25,files:PV_DATA.S28,ratings:PV_DATA.S29,cands:D.S31,contacts:PV_DATA.S26,sectors:cmnSectorMap(r.tabs.S10.rows)},hrToday(),st,null);
}
const rcAll=()=>{ if(typeof renderReco==='function'){ renderReco(); renderReply(); } };   // v5.6.0 ⑥ 후보 추천과 고객 답신(scr-request-reco.js)
const liveLines=()=>LINES.filter(l=>!cmnYes(l.is_cancelled));
const candsOf=lid=>D.S31.filter(c=>c.line_id===lid).sort((a,b)=>String(a.cand_id).localeCompare(String(b.cand_id)));
const pName=pid=>{ const v=PV&&PV[pid]; if(v) return v.name; const p=(PV_DATA.S20||[]).find(x=>x.person_id===pid); return p?p.name:pid; };
const pMark=pid=>{ const v=PV&&PV[pid]; if(!v) return ''; const t=cmnFinanceText(v.finance); return [t?`금융 경력 ${hrEsc(t)}`:'',v.avail.date?`가용일 ${hrEsc(v.avail.text)}`:''].filter(Boolean).map(x=>`<span class="hr-sub" data-pmark>${x}</span>`).join(' · ')+hrPlanText(v); };   // v5.8.0
const pTemp=pid=>{ const p=(PV_DATA.S20||[]).find(x=>x.person_id===pid); return p&&cmnYes(p.name_temp)?'<span class="hr-badge amber">이름 확인 필요</span> ':''; };   // v5.5.0
async function renderCands(){
  const box=hrQ('candBox'), cbox=hrQ('askBox'); if(!box) return;
  if(!REQ){ box.innerHTML=needSaved(); cbox.innerHTML=needSaved(); rcAll(); return; }
  await loadPeople();
  const live=liveLines();
  if(!live.length){ box.innerHTML='<div class="hr-empty">요청 라인을 먼저 추가해 주세요.</div>'; cbox.innerHTML='<div class="hr-empty">요청 라인을 먼저 추가해 주세요.</div>'; rcAll(); return; }
  if(!live.some(l=>l.line_id===candLine)) candLine=live[0].line_id;
  renderCandBox(); renderAskBox(); rcAll();
}
function dupInfo(c){
  const same=D.S31.filter(x=>x.person_id===c.person_id&&x.cand_id!==c.cand_id&&LINES.some(l=>l.line_id===x.line_id));
  return same;
}
function renderCandBox(){
  const box=hrQ('candBox'); const live=liveLines(); const line=live.find(l=>l.line_id===candLine); const pm=hrMap(D.S27,'party_id');
  const chips=live.map(l=>`<span class="hr-chip${l.line_id===candLine?' on':''}" data-cl="${hrEsc(l.line_id)}">${hrEsc(lineLabel(l))} <b>${candsOf(l.line_id).length}</b></span>`).join('');
  const rows=candsOf(candLine);
  const failOpts=CODES.fail_reason.map(c=>({v:c,t:c}));
  const told=typeof cmnReplyAliases==='function'?cmnReplyAliases(PV_DATA.S38):new Map();   // v5.6.0 고객에게 알린 기호
  const body=rows.length?rows.map(c=>{
    const dups=dupInfo(c); const closed=DER&&DER.closed;
    const stage=c.stage||ST.STAGE8[0]; const lastLog=(PV_DATA.S38||[]).filter(x=>x.cand_id===c.cand_id).map(x=>x.stage_date).filter(Boolean).sort().pop()||'';
    const fit=c.fit_level?`<span class="hr-badge ${c.fit_level==='상'?'green':c.fit_level==='중'?'amber':'red'}">적합 ${hrEsc(c.fit_level)}</span>`:'<span class="hr-badge gray">평가 없음</span>';
    const al=told.get(c.cand_id);
    return `<div class="hr-line-card" data-cand="${hrEsc(c.cand_id)}">
      <div class="hr-row" style="justify-content:space-between;margin-bottom:6px"><span><b>${hrEsc(pName(c.person_id))}</b> ${pTemp(c.person_id)}<span class="hr-sub">${hrEsc(c.person_id)} · ${hrEsc(c.cand_id)}</span> ${fit} ${cmnYes(c.is_adopted)?'<span class="hr-badge green">채택 경로</span>':''}</span>
        <span class="hr-sub">경로 ${hrEsc(c.via_party_id?hrPartyLabel(pm,c.via_party_id):'-')}${c.rate_buy!==''&&c.rate_buy!==undefined?` · 매입 ${hrEsc(hrFmtMan(c.rate_buy))}만원`:''}</span></div>
      ${pMark(c.person_id)?`<div style="margin-bottom:6px">${pMark(c.person_id)}</div>`:''}
      ${c.pitch_points?`<div class="hr-sub" style="white-space:pre-line;margin-bottom:6px">${hrEsc(c.pitch_points)}</div>`:''}
      ${dups.length?`<div class="hr-notice warn" data-dup="1">중복 추천: ${dups.map(x=>`${hrEsc(x.via_party_id?hrPartyName(pm,x.via_party_id):'-')}${x.rate_buy!==''&&x.rate_buy!==undefined?` (${hrEsc(hrFmtMan(x.rate_buy))}만원)`:''}`).join(', ')} 에서도 들어왔습니다. ${cmnYes(c.is_adopted)?'':'<button class="btn btn-secondary btn-sm" data-cact="adopt">이 경로를 채택</button>'}</div>`:''}
      ${(()=>{ const nx=cmnNextStage(stage); return closed?'':`<div class="hr-row" style="margin-bottom:8px;align-items:center"><span class="hr-badge blue" data-curstage>현재 ${hrEsc(stage)}</span>${nx?`<button class="btn btn-primary btn-sm" data-cact="next" data-next="${hrEsc(nx)}">다음 단계: ${hrEsc(nx)} ▶</button>`:''}${(()=>{ const i=CMN_STAGE_FLOW.indexOf(stage); return i>=0?CMN_STAGE_FLOW.slice(i+2).map(x=>`<button class="btn btn-secondary btn-sm" data-cact="next" data-next="${hrEsc(x)}" title="${hrEsc(x)} 단계로 바로 이동">→ ${hrEsc(x)}</button>`).join(''):''; })()}${['탈락','철회'].includes(stage)?'':'<button class="btn btn-secondary btn-sm" data-cact="drop">탈락</button>'}</div>`; })()}
      <details class="hr-more" data-cdet><summary>다른 단계로 변경 · 단계일 · 메모 · 인터뷰 정보</summary>
      <div class="hr-row">
        <div class="hr-field fixed" style="min-width:140px"><label>단계</label><select class="hr-select cc-stage">${optList(ST.STAGE8.map(s=>({v:s,t:s})),stage)}</select></div>
        <div class="hr-field fixed" style="min-width:160px"><label>단계일</label><input class="hr-input cc-date" type="date" value="${hrToday()}"><div class="hr-sub">직전 ${hrEsc(lastLog||'-')}</div></div>
        <div class="hr-field fixed cc-failbox" style="min-width:160px;${stage==='탈락'?'':'display:none'}"><label class="hr-req">탈락 사유</label><select class="hr-select cc-fail">${optList(failOpts,c.fail_reason_code||'','선택')}</select></div>
        <div class="hr-field fixed cc-ivbox" style="min-width:300px;${stage==='인터뷰'?'':'display:none'}"><label>인터뷰</label><div class="hr-row"><select class="hr-select cc-ivtype" style="width:110px">${optList([{v:'대면',t:'대면'},{v:'비대면',t:'비대면'}],c.interview_type||'','유형')}</select><input class="hr-input cc-ivat" type="date" value="${hrEsc(c.interview_at||'')}"></div></div>
        <div class="hr-field"><label>메모</label><input class="hr-input cc-memo"></div>
      </div>
      <div class="hr-row" style="margin-top:6px"><button class="btn btn-primary btn-sm" data-cact="stage">단계 저장</button></div></details>
      <div class="hr-row" style="margin-top:8px;align-items:center"><button type="button" class="btn btn-secondary btn-sm" data-cact="del">후보 삭제</button>${al?`<span class="hr-sub" data-told>고객에게 후보 ${hrEsc(al)}로 안내함</span><button type="button" class="btn btn-secondary btn-sm" data-cact="untell">안내 기록 취소</button>`:''}</div>
      <div class="hr-err cc-msg"></div></div>`;
  }).join(''):'<div class="hr-empty" id="candEmpty">아직 이 라인에 등록된 후보가 없습니다.</div>';
  box.innerHTML=`<div class="hr-chips" id="candLines" style="margin-bottom:8px">${chips}</div>
    <div class="hr-row" style="margin-bottom:8px"><a class="btn btn-primary btn-sm" id="btnPick" href="candidate-add.html?line=${encodeURIComponent(candLine)}">후보 선택</a>${PV_FAIL?'<span class="hr-sub">후보 이름을 읽지 못해 번호로 표시합니다.</span>':''}</div>${body}`;
}
// 고객에게 알린 기록을 취소한다(v5.6.0). 안내하면서 바뀐 「회신」 단계가 그대로이면 그 전 단계로 되돌린다. 단계 기록은 지우지 않고 취소를 추가로 남긴다.
async function candUntell(cur,msg){
  const L=(PV_DATA.S38||[]).filter(x=>x.cand_id===cur.cand_id).sort((a,b)=>String(a.log_id).localeCompare(String(b.log_id))), i=L.map(x=>String(x.memo||'').startsWith(CMN_REPLY_MEMO)).lastIndexOf(true), now=cur.stage||ST.STAGE8[0], prev=i>0?L[i-1].stage:ST.STAGE8[0], mv=i===L.length-1&&i>=0&&L[i].stage===now&&prev!==now, to=mv?prev:now;
  if(!confirm(`${pName(cur.person_id)}: 고객에게 안내한 기록을 취소합니다.${mv?`\n단계는 「${to}」(으)로 돌아갑니다.`:''}\n이미 보낸 글은 취소되지 않습니다. 고객 첫 답신 시각은 맨 위의 「답신 기록 취소」에서 따로 취소합니다.\n취소할까요?`)) return;
  const ops=[{t:'a',k:'S38',row:{cand_id:cur.cand_id,stage:to,stage_date:hrToday(),memo:CMN_REPLY_UNDO+rcBy()}}]; if(mv) ops.push({t:'u',k:'S31',id:cur.cand_id,ch:{stage:to},base:cur.updated_at});
  const r=await hrTx(ops); if(!r.ok){ msg.textContent=hrSaveFailText(r); return; } toast('✓ 안내 기록을 취소했습니다'); await loadAll();
}
async function candAction(b){
  const card=b.closest('[data-cand]'); const cur=D.S31.find(c=>c.cand_id===card.dataset.cand); const msg=card.querySelector('.cc-msg'); msg.textContent='';
  if(b.dataset.cact==='del'){ await trOpen('후보',cur.cand_id,{after:loadAll}); return; }
  if(b.dataset.cact==='untell'){ await candUntell(cur,msg); return; }
  if(b.dataset.cact==='adopt'){
    const peers=D.S31.filter(x=>x.person_id===cur.person_id&&LINES.some(l=>l.line_id===x.line_id));
    for(const x of peers){ const want=x.cand_id===cur.cand_id?'Y':'N'; if(String(x.is_adopted||'N')===want) continue;
      const r=await hrUpdate('S31',x.cand_id,{is_adopted:want},{readUpdatedAt:x.updated_at}); if(!r.ok){ msg.textContent=hrSaveFailText(r); await loadAll(); return; } }
    toast('✓ 채택 경로를 지정했습니다'); await loadAll(); return;
  }
  if(b.dataset.cact==='drop'){ const dt=card.querySelector('[data-cdet]'); dt.open=true; const st=card.querySelector('.cc-stage'); st.value='탈락'; st.dispatchEvent(new Event('change',{bubbles:true})); card.querySelector('.cc-fail').focus(); msg.textContent='탈락 사유를 고르고 「단계 저장」을 눌러 주세요.'; return; }
  if(b.dataset.cact==='next'){
    const r=await cmnChangeStage({cand_id:cur.cand_id,stage:b.dataset.next,stage_date:hrToday(),readUpdatedAt:cur.updated_at});
    if(!r.ok){ msg.textContent=r.message||hrSaveFailText(r); if(r.partial) await loadAll(); return; }
    toast(`✓ ${b.dataset.next} 단계로 올렸습니다`+(b.dataset.next==='인터뷰'?' (인터뷰 유형·일시는 「다른 단계로 변경」에서 입력)':'')); await loadAll(); return;
  }
  const stage=card.querySelector('.cc-stage').value, date=card.querySelector('.cc-date').value, fail=card.querySelector('.cc-fail').value;
  if(stage==='탈락'&&!fail){ msg.textContent=CMN_STAGE_MSG.needReason; return; }
  const p={cand_id:cur.cand_id,stage,stage_date:date,memo:card.querySelector('.cc-memo').value.trim(),fail_reason_code:fail,readUpdatedAt:cur.updated_at};
  if(stage==='인터뷰'){ p.interview_type=card.querySelector('.cc-ivtype').value; p.interview_at=card.querySelector('.cc-ivat').value; }
  const r=await cmnChangeStage(p); if(!r.ok){ msg.textContent=r.message||hrSaveFailText(r); if(r.partial) await loadAll(); return; }
  toast('✓ 단계를 저장했습니다'); await loadAll();
}
document.addEventListener('click',ev=>{
  const cl=ev.target.closest('#candLines [data-cl]'); if(cl){ candLine=cl.dataset.cl; askSel=new Set(); askResult=null; renderCandBox(); renderAskBox(); rcAll(); return; }   // v3.6.2(#21): 라인을 바꾸면 ⑥ 선택·문구도 초기화

  const b=ev.target.closest('[data-cact]'); if(b){ hrBusy(b,()=>candAction(b)); }
});
document.addEventListener('change',ev=>{
  if(ev.target.matches('.cc-stage')){ const card=ev.target.closest('[data-cand]'); card.querySelector('.cc-failbox').style.display=ev.target.value==='탈락'?'':'none'; card.querySelector('.cc-ivbox').style.display=ev.target.value==='인터뷰'?'':'none'; }
});

// ── ⑥ Claude 질문 ───────────────────────────────────────────────────────────
function renderAskBox(){
  const box=hrQ('askBox'); if(PV_FAIL||!PV){ box.innerHTML='<div class="hr-notice warn" id="askFail">후보 자료를 읽지 못해 질문 문구를 만들 수 없습니다. 다시 불러와 주세요.</div>'; return; }
  const rows=candsOf(candLine);
  if(!rows.length){ box.innerHTML='<div class="hr-empty">이 라인에 후보를 등록한 뒤 사용할 수 있습니다.</div>'; return; }
  askSel=new Set([...askSel].filter(id=>rows.some(c=>c.cand_id===id)));
  box.innerHTML=`<div class="hr-lbl">질문할 후보 (선택한 라인: ${hrEsc(lineLabel(liveLines().find(l=>l.line_id===candLine)||{}))})</div>
    <div class="hr-chips" id="askCands" style="margin:4px 0">${rows.map(c=>`<span class="hr-chip${askSel.has(c.cand_id)?' on':''}" data-ac="${hrEsc(c.cand_id)}">${hrEsc(pName(c.person_id))}</span>`).join('')}</div>
    <div class="hr-row"><div class="hr-field fixed" style="min-width:220px"><label for="askKind">질문 종류</label><select class="hr-select" id="askKind">${optList(CMN_ASK_KINDS.map(k=>({v:k,t:k})),askKind)}</select></div>
      <div class="hr-field"><label for="askExtra">덧붙일 말</label><input class="hr-input" id="askExtra" value="${hrEsc(askExtra)}"></div></div>
    <div class="hr-row" style="margin-top:8px"><button class="btn btn-primary" id="btnAsk">질문 문구 만들기</button></div>
    <div id="askOut"></div>`;
  hrQ('btnAsk').onclick=makeAsk; if(askResult) showAsk();
}
function makeAsk(){
  askKind=hrQ('askKind').value; askExtra=hrQ('askExtra').value;
  const cands=[...askSel].map(id=>{ const c=D.S31.find(x=>x.cand_id===id); const v=c&&PV[c.person_id]; if(!v) return null; return {view:v,careers:PV_DATA.S23.filter(x=>x.person_id===v.id),skills:PV_DATA.S22.filter(x=>x.person_id===v.id)}; }).filter(Boolean);
  const l=liveLines().find(x=>x.line_id===candLine);
  askResult=cmnBuildPrompt({line:l,req:REQ,cands,kind:askKind,extra:askExtra,template:PROMPT_TPL}); showAsk();
}
function showAsk(){
  const out=hrQ('askOut'); const r=askResult;
  if(!r.ok){ out.innerHTML=`<div class="hr-err" id="askErr" style="margin-top:6px">${hrEsc(r.message)}</div>`; return; }
  out.innerHTML=`${r.warnings.map(w=>`<div class="hr-notice warn">${hrEsc(w)}</div>`).join('')}
    <div class="hr-sub" style="margin:8px 0 4px" id="askMap">화면에서만 보는 대응: ${r.map.map(m=>`${hrEsc(m.alias)} = ${hrEsc(pName(m.id))}`).join(' · ')}</div>
    <textarea class="hr-input" id="askText" rows="14" style="width:100%">${hrEsc(r.text)}</textarea>
    <div class="hr-sub" style="margin-top:4px">제외한 정보: ${r.excluded.map(hrEsc).join(', ')} · 이 문구는 저장하지 않습니다.</div>
    <div class="hr-row" style="margin-top:6px"><button class="btn btn-secondary btn-sm" id="btnCopyAsk">복사</button></div>`;
  hrQ('btnCopyAsk').onclick=async()=>{ const t=hrQ('askText').value; try{ await navigator.clipboard.writeText(t); toast('복사했습니다.'); }catch(e){ hrQ('askText').select(); toast('선택된 문구를 직접 복사해 주세요.',true); } };
}
document.addEventListener('click',ev=>{ const a=ev.target.closest('#askCands [data-ac]'); if(!a) return; const id=a.dataset.ac; askSel.has(id)?askSel.delete(id):askSel.add(id); a.classList.toggle('on'); askResult=null; const o=hrQ('askOut'); if(o) o.innerHTML=''; });
