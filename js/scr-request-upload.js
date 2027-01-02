// HFC scr-request-upload.js v5.5.0 — 의뢰 상세 ④ 「이력서 올리기」: 매입처에서 받은 이력서를 드라이브에 저장하고 어느 발송의 이력서인지 기록한다
// 근거: 인력의뢰 빠른 처리 설계안 v0.2 §6.4.1 · §6.5 · §6.6 (B-1, 승인 2027-01-02). DB 변경 없음(hr_person_file 의 기존 열 이용).
// 흐름: 파일 선택 → 형식 · 크기 · 이미 받은 이력서 확인 → 서버 기능 resume-file(권한 확인 · 드라이브 저장) → 이력서 파일 기록(S28) → 회신 상태 「후보 추천」(S34)
// 정한 것: ① 파일마다 결과를 표시하고, 실패한 파일만 다시 올린다. ② 드라이브에 저장된 뒤 기록만 실패하면 「기록 다시 저장」으로 기록만 다시 한다.
//          ③ 받을 형식과 크기는 서버 기능이 알려 준다(형식을 더할 때 화면을 고치지 않는다). ④ 드라이브의 파일은 시스템이 옮기거나 지우지 않는다.
//          ⑤ 올리는 동안 · 올린 뒤에 다른 발송 내역 카드에서 고치던 값은 그대로 둔다.
// 의존: scr-request-detail.js(D·ORDERS·REQ·LINES·DER·hasLater·lineLabel·optList), scr-request-resume.js(RS·rsLoad), cmn-sheet.js, hr-ui.js, hr-quick.js, sb.js(sbFn)
const UP={consent:new Set(),cfg:null,lists:new Map(),note:null,target:null,busy:'',move:'',newOpen:false,newParty:'',newLine:'',check:''};
const UP_MEMO='발송 기록 없이 이력서를 받음', UP_FOLDER='구글 드라이브 HFC_human_resource 안의 New 폴더';
const upName=n=>String(n||'').replace(/^ORD-\d+_/,'');   // 드라이브의 파일 이름 앞에 붙인 발송 번호를 뺀 이름
const upExt=n=>{ const m=/\.([A-Za-z0-9]+)$/.exec(String(n||'')); return m?m[1].toLowerCase():''; };
const upReady=()=>!!UP.cfg&&UP.cfg.state==='ok';
const upParty=pid=>hrPartyName(hrMap(D.S27,'party_id'),pid);

// ── 저장 연결 확인 ────────────────────────────────────────────────────────────
// 서버 기능이 등록되어 있고 스크립트 주소 · 비밀 값이 있는가. 실제로 저장되는지는 관리자가 「저장 연결 확인」으로 본다.
async function upLoadCfg(force){
  if(UP.cfg&&!force) return; UP.cfg={state:'load',why:'저장 연결을 확인하는 중입니다.'}; upDrawBox();
  const r=await sbFn('resume-file',{action:'status'});
  UP.cfg=!r.ok?{state:'off',why:upFnWhy(r.msg)}:r.data.ready?{state:'ok',ext:r.data.ext||[],mb:Number(r.data.max_mb)||10}:{state:'off',why:r.data.why||'저장 연결이 준비되지 않았습니다.'};
  upDrawBox(); upDrawCards();
}
// 서버 기능에 닿지 못한 것과 서버 기능이 알려 준 사유를 구분한다
const upFnWhy=m=>/Failed to send|non-2xx|not found/i.test(String(m||''))?'서버 기능 resume-file에 연결하지 못했습니다. 설치가 끝났는지, 인터넷 연결이 되는지 확인해 주세요.':String(m||'원인을 확인하지 못했습니다.');

// ── 그리기 ──────────────────────────────────────────────────────────────────
// ④ 맨 위: 이용 안내 · 꺼진 사유 · 발송 기록이 없는 매입처 · 저장 연결 확인
function upDrawBox(){
  const box=hrQ('upBox'); if(!box) return;
  if(!REQ||hrRoView()){ box.innerHTML=''; return; }
  const note=UP.note&&!ORDERS.some(o=>o.order_id===UP.note.id)?upNoteHtml():'';
  if(DER&&DER.closed){ box.innerHTML=note+(RS.s28.length||ORDERS.length?'<div class="hr-help" style="margin-bottom:8px">종결된 의뢰에는 이력서를 올릴 수 없습니다. 올리려면 맨 위의 「진행으로 되돌리기」를 누르세요.</div>':''); return; }
  const c=UP.cfg||{state:'load',why:''};
  if(c.state==='load'){ box.innerHTML=note+`<div class="hr-help" style="margin-bottom:8px">${hrEsc(c.why)}</div>`; return; }
  if(c.state==='off'){ box.innerHTML=note+`<div class="hr-notice warn" id="upOff">이력서 올리기를 이용할 수 없습니다. ${hrEsc(c.why)}<br>그동안은 ${hrFileOk()?`받은 이력서를 ${UP_FOLDER}에 직접 저장해 주세요.`:'받은 이력서를 대표에게 전달해 주세요.'} <button type="button" class="btn btn-secondary btn-sm" data-up="recheck">다시 확인</button></div>${rdBoxHtml()}`; return; }
  const lines=LINES.filter(l=>!cmnYes(l.is_cancelled)), sent=new Set(ORDERS.map(o=>o.party_id)), ps=searchParties().filter(p=>!sent.has(p.party_id)||p.party_id===UP.newParty);
  if(!lines.some(l=>l.line_id===UP.newLine)) UP.newLine=(lines[0]||{}).line_id||'';
  box.innerHTML=`${note}<div class="hr-notice" id="upGuide">매입처에서 이력서를 받으면 아래 발송 내역에서 그 매입처의 「이력서 올리기」를 누르세요. ${hrEsc(c.ext.join(', '))} 파일을 한 개에 ${c.mb}MB까지, 여러 개 한 번에 올릴 수 있습니다.
      ${hrFileOk()?`<div class="hr-row" style="margin-top:6px;align-items:center"><button type="button" class="btn btn-secondary btn-sm" data-up="check">저장 연결 확인</button><span id="upCheck">${hrEsc(UP.check)}</span></div>`:''}</div>${rdBoxHtml()}
    ${lines.length?`<details id="upNew" style="margin-bottom:10px"${UP.newOpen?' open':''}><summary class="hr-sub" style="cursor:pointer">발송 기록이 없는 매입처에서 이력서를 받았을 때</summary>
      <div class="hr-row" style="margin-top:8px"><div class="hr-field fixed" style="min-width:200px"><label for="upNewParty">매입처</label><select class="hr-select" id="upNewParty">${optList(ps.map(p=>({v:p.party_id,t:p.name})),UP.newParty,'선택')}</select></div>
        ${lines.length>1?`<div class="hr-field fixed" style="min-width:200px"><label for="upNewLine">요청 인력</label><select class="hr-select" id="upNewLine">${optList(lines.map(l=>({v:l.line_id,t:lineLabel(l)})),UP.newLine)}</select></div>`:''}</div>
      ${rdConsentHtml('new',UP.consent.has('new'))}<div class="hr-row" style="align-items:center;margin-top:6px"><button type="button" class="btn btn-primary btn-sm" data-up="new">이력서 올리기</button><button type="button" class="btn btn-secondary btn-sm" data-up="newparty">+ 새 매입처</button></div>
      <div class="hr-help" style="margin-top:4px">발송 내역에 이 매입처를 함께 추가합니다.</div><div class="hr-err" id="upNewErr"></div></details>`:''}`;
}
const UP_ST={wait:['gray','대기'],up:['blue','올리는 중'],rec:['blue','기록하는 중'],ok:['green','올림'],skip:['gray','올리지 않음'],fail:['red','실패'],norec:['amber','기록 안 됨']};
function upListHtml(id){
  const L=UP.lists.get(id); if(!L||!L.length) return '';
  const n=s=>L.filter(x=>x.st===s).length, busy=UP.busy===id, done=L.filter(x=>!['wait','up','rec'].includes(x.st)).length;
  const sum=busy?`<span class="spinner btn-spin"></span> 올리는 중 ${Math.min(done+1,L.length)} / ${L.length}`:[`${L.length}개 중 ${n('ok')}개 올림`,n('skip')?`${n('skip')}개 올리지 않음`:'',n('fail')?`${n('fail')}개 실패`:'',n('norec')?`${n('norec')}개 기록 안 됨`:''].filter(Boolean).join(' · ');
  return `<div class="hr-notice${!busy&&(n('fail')||n('norec'))?' warn':''}" style="margin-top:8px" data-upres><b>${sum}</b>${L.map((x,i)=>`<div style="margin-top:4px;word-break:break-all" data-upfile="${i}"><span class="hr-badge ${UP_ST[x.st][0]}">${UP_ST[x.st][1]}</span> ${hrEsc(x.file.name)}${x.msg?` <span class="hr-sub">${hrEsc(x.msg)}</span>`:''}</div>`).join('')}
    ${busy?'<div style="margin-top:4px">끝날 때까지 이 화면을 닫지 마세요.</div>':`<div class="hr-row" style="margin-top:6px;align-items:center">${n('norec')?`<button type="button" class="btn btn-primary btn-sm" data-up="rec" data-upo="${hrEsc(id)}">기록 다시 저장</button>`:''}${n('fail')?`<button type="button" class="btn btn-primary btn-sm" data-up="retry" data-upo="${hrEsc(id)}">실패한 파일만 다시 올리기</button>`:''}${n('norec')?'':`<button type="button" class="btn btn-secondary btn-sm" data-up="clear" data-upo="${hrEsc(id)}">확인</button>`}</div>${n('ok')?'<div style="margin-top:4px">휴대전화나 컴퓨터에 저장한 사본은 삭제해 주세요.</div>':''}`}</div>`;
}
const upNoteHtml=()=>`<div class="hr-notice" style="margin-top:8px" data-upnote>${UP.note.html} <button type="button" class="btn btn-secondary btn-sm" data-up="noteoff">확인</button></div>`;
// 아직 등록하지 않은 이력서(기록만 있고 인력과 연결되지 않은 것)
const upWaiting=id=>RS.s28.filter(f=>f.order_id===id&&!f.person_id&&['','대기'].includes(String(f.parse_status||'').trim()));
function upHtml(o){
  const closed=DER&&DER.closed, view=hrRoView(), W=upWaiting(o.order_id), id=hrEsc(o.order_id), ok=view||upReady(), busy=!!UP.busy;
  const btn=closed||(hasLater(o)&&!W.length)?'':`<div class="hr-row" style="margin-top:10px;align-items:center;border-top:1px dashed var(--border);padding-top:10px"><button type="button" class="btn btn-primary btn-sm" data-up="pick" data-upo="${id}"${ok&&!busy?'':' disabled'}>이력서 올리기</button>${busy&&!view?'<span class="hr-sub">다른 파일을 올리는 중입니다.</span>':ok?'':`<span class="hr-sub">${UP.cfg&&UP.cfg.state==='off'?'이 단추를 이용할 수 없는 사유는 ④ 맨 위에 있습니다.':'저장 연결을 확인하는 중입니다.'}</span>`}</div>${view||!ok||busy?'':rdConsentHtml(o.order_id,UP.consent.has(o.order_id))}`;
  const list=W.length?`<div style="margin-top:8px" data-upwait><b>받은 이력서 ${W.length}개</b> <span class="hr-sub">아직 등록하지 않음</span>${W.map(f=>{ const fid=hrEsc(f.file_id); return `<div class="hr-row" style="margin-top:6px;align-items:center" data-upf="${fid}"><span style="word-break:break-all">${hrEsc(upName(f.file_name)||f.file_id)} <span class="hr-sub">${hrEsc(f.received_at||'')}</span></span>${hrFileOk()&&f.drive_url?`<a class="btn btn-secondary btn-sm" href="${hrEsc(f.drive_url)}" target="_blank" rel="noopener">열기</a>`:''}${closed?'':`<button type="button" class="btn btn-secondary btn-sm" data-up="move" data-file="${fid}"${busy?' disabled':''}>매입처 변경</button><button type="button" class="btn btn-secondary btn-sm" data-up="cancel" data-file="${fid}"${busy?' disabled':''}>올리기 취소</button>`}</div>${rdFileHtml(f,closed)}${UP.move===f.file_id&&!closed?upMoveHtml(f):''}`; }).join('')}</div>`:'';
  return `${btn}<div data-uplist="${id}">${upListHtml(o.order_id)}</div>${UP.note&&UP.note.id===o.order_id?upNoteHtml():''}${list}`;
}
function upMoveHtml(f){
  const has=new Set(ORDERS.map(o=>o.party_id)), lm=hrMap(D.S33,'line_id');
  const a=ORDERS.filter(o=>o.order_id!==f.order_id&&!hasLater(o)).map(o=>({v:'O:'+o.order_id,t:`${upParty(o.party_id)} · ${lm.get(o.line_id)?lineLabel(lm.get(o.line_id)):'전체'}`})), b=searchParties().filter(p=>!has.has(p.party_id)).map(p=>({v:'P:'+p.party_id,t:`${p.name} (발송 기록 없음)`}));
  return `<div class="hr-row" style="margin-top:6px;align-items:center" data-upmove><select class="hr-select" id="upMoveTo" style="width:auto;min-width:220px" aria-label="바꿀 매입처">${optList(a.concat(b),'','매입처 선택')}</select><button type="button" class="btn btn-primary btn-sm" data-up="movedo" data-file="${hrEsc(f.file_id)}">변경</button><button type="button" class="btn btn-secondary btn-sm" data-up="moveoff">닫기</button><span class="hr-err" id="upMoveErr"></span></div>`;
}
function upDrawList(id){ document.querySelectorAll('[data-uplist]').forEach(b=>{ if(b.dataset.uplist===id) b.innerHTML=upListHtml(id); }); }
// 발송 카드의 이력서 칸만 다시 그린다(카드의 다른 입력칸은 건드리지 않는다)
function upDrawCards(){ document.querySelectorAll('[data-resume]').forEach(b=>{ const o=ORDERS.find(x=>x.order_id===b.dataset.resume); if(o&&!RS.fail) b.innerHTML=rsBlock(o); }); }
// 발송 내역을 다시 읽어 상단 · ④를 다시 그린다. ③의 문구와 선택, 다른 카드에서 고치던 값은 그대로 둔다.
async function upRefresh(skipEdit){
  const r=await hrReadMany(['S34']); await rsLoad();
  if(!r.failed.length){
    const keep=cardEdits(skipEdit); D.S34=dedupe(r.tabs.S34.rows,HEADERS.S34[0]); ORDERS=D.S34.filter(o=>o.request_id===REQ.request_id);
    DER=cmnDeriveRequests({reqs:[REQ],lines:D.S33,cands:D.S31,orders:D.S34},hrToday())[REQ.request_id];
    renderTop(); renderOrders(); cardEditsBack(keep); if(hrQ('spChips')) renderParties(); if(typeof renderPromote==='function') renderPromote();
  }
  upDrawBox(); upDrawCards();
}

// ── 올리기 ──────────────────────────────────────────────────────────────────
// 파일 선택 창. 같은 파일을 다시 골라도 반응하게 값을 비운다.
function upPick(target){
  if(UP.busy||!upReady()) return; UP.target=target; let i=hrQ('upFile');
  if(!i){ i=document.createElement('input'); i.type='file'; i.id='upFile'; i.setAttribute('multiple',''); i.style.display='none'; i.addEventListener('change',()=>{ const fs=[...(i.files||[])]; if(fs.length) upStart(UP.target,fs); }); document.body.appendChild(i); }
  i.setAttribute('accept',UP.cfg.ext.map(x=>'.'+x).join(',')); i.value=''; i.click();
}
async function upHash(buf){ const d=await crypto.subtle.digest('SHA-256',buf); return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,16); }
function upB64(buf){ const u=new Uint8Array(buf); let s=''; for(let i=0;i<u.length;i+=32768) s+=String.fromCharCode.apply(null,u.subarray(i,i+32768)); return btoa(s); }
// 올리기 전 확인: 형식 · 크기 · 이미 받은 이력서(내용이 같은 파일). 올리지 않을 사유를 돌려준다
async function upCheckFile(x,L){
  const f=x.file;
  if(!UP.cfg.ext.includes(upExt(f.name))) return `받을 수 없는 형식입니다. ${UP.cfg.ext.join(', ')} 파일로 받아 주세요.`;
  if(!f.size) return '빈 파일입니다.';
  if(f.size>UP.cfg.mb*1024*1024) return `${UP.cfg.mb}MB보다 큽니다. ${hrFileOk()?`${UP_FOLDER}에 직접 저장해 주세요.`:'대표에게 전달해 주세요.'}`;
  try{ x.hash=await upHash(await f.arrayBuffer()); }catch(e){ return '파일을 열지 못했습니다. 파일을 다시 선택해 주세요.'; }
  return upDupWhy(x.hash)||(L.some(y=>y!==x&&y.hash===x.hash&&y.st!=='skip'&&L.indexOf(y)<L.indexOf(x))?'이번에 고른 파일 중에 내용이 같은 파일이 있습니다.':'');
}
function upDupWhy(hash,fileId){
  const r=RS.s28.find(f=>String(f.parse_status||'').trim()!=='처리종료'&&(fileId?f.file_id===fileId:String(f.file_hash||'').toLowerCase().slice(0,16)===hash)); if(!r) return fileId?'이미 받은 이력서입니다.':'';
  const who=r.source_party_id?upParty(r.source_party_id):'', p=r.person_id?rsName(r.person_id):''; return `이미 받은 이력서입니다(${[p,who,r.received_at].filter(Boolean).join(', ')||r.file_id}).${UP.target&&r.order_id!==UP.target.order?' 이 매입처의 회신 상태는 직접 바꿔 주세요.':''}`;
}
async function upStart(target,files){
  if(UP.busy) return; UP.note=null; let id=target.order; const L=files.map(f=>({file:f,st:'wait',msg:''}));
  const agree=UP.consent.has(id||'new'); L.forEach(x=>{ x.consent=agree; }); UP.busy=id||'new'; if(id){ UP.lists.set(id,L); upDrawCards(); }
  try{
    for(const x of L){ const why=await upCheckFile(x,L); if(why){ x.st='skip'; x.msg=why; } }
    if(!id){   // 발송 기록이 없는 매입처: 올릴 파일이 있을 때만 발송 내역에 추가한다
      const err=hrQ('upNewErr'); if(!L.some(x=>x.st==='wait')){ if(err) err.textContent=L.map(x=>`${x.file.name}: ${x.msg}`).join(' / '); return; }
      const r=await hrAppend('S34',{request_id:REQ.request_id,line_id:target.line,party_id:target.party,reply_due:dayPlus(hrToday(),3),reply_state:'대기',memo:UP_MEMO});
      if(!r.ok){ if(err) err.textContent='발송 내역에 추가하지 못해 올리지 않았습니다. '+hrSaveFailText(r); return; }
      id=r.id; UP.busy=id; UP.lists.set(id,L); UP.newOpen=false; UP.newParty=''; await upRefresh();
    }
    await upRun(id,L);
  } finally{ UP.busy=''; }
  await upFinish(id);
}
async function upRun(id,L){ for(const x of L){ if(x.st!=='wait') continue; await upOne(id,x); upDrawList(id); } }
async function upOne(id,x){
  x.st='up'; x.msg=''; upDrawList(id); let data;
  try{ data=upB64(await x.file.arrayBuffer()); }catch(e){ x.st='fail'; x.msg='파일을 열지 못했습니다.'; return; }   // 내용은 올리기 직전에 읽는다(큰 파일 여러 개를 한꺼번에 기억하지 않게)
  const r=await sbFn('resume-file',{action:'upload',order_id:id,name:x.file.name,data}); data=null;
  if(!r.ok){ x.st='fail'; x.msg=upFnWhy(r.msg); return; }
  if(r.data.dup){ x.st='skip'; x.msg=upDupWhy('',r.data.dup); return; }   // 화면을 연 뒤에 다른 사람이 먼저 올린 이력서
  x.res=r.data; await upRecord(id,x);
}
// 이력서 파일 기록. 드라이브에는 이미 저장되어 있으므로 실패하면 기록만 다시 한다.
async function upRecord(id,x){
  x.st='rec'; upDrawList(id); const o=ORDERS.find(y=>y.order_id===id), d=x.res;
  const r=await hrAppend('S28',{drive_file_id:d.drive_file_id,file_name:d.file_name,drive_url:d.drive_url,file_hash:d.file_hash,source_party_id:o?o.party_id:'',received_at:hrToday(),parse_status:'대기',order_id:id,...(x.consent?{consent_at:hrToday()}:{})});
  if(r.ok){ x.st='ok'; x.msg=''; x.fid=r.id; } else { x.st='norec'; x.msg='드라이브에는 저장했으나 시스템에 기록하지 못했습니다. '+hrSaveFailText(r); }
}
// 회신 상태와 상단을 맞춘다. 올린 파일이 하나라도 있으면 「후보 추천」 · 회신 일시 지금
async function upFinish(id){
  if(!id){ upDrawBox(); upDrawCards(); return; }
  const L=UP.lists.get(id)||[], n=L.filter(x=>x.st==='ok').length, warn=L.some(x=>['fail','norec'].includes(x.st)); let st=true;
  if(n) st=await upReplied(id);
  if(LASTSEND&&LASTSEND.ids.some(x=>x.id===id)){ LASTSEND=null; if(hrQ('lastSend')) renderLast(); }   // 이력서를 받은 발송은 「기록 취소」로 지울 수 없다
  const fresh=L.filter(x=>x.st==='ok'&&x.fid&&!x.sent); fresh.forEach(x=>{ x.sent=true; }); if(fresh.length){ UP.consent.delete(id); UP.consent.delete('new'); }
  await upRefresh(n?id:''); if(fresh.length) rdAfterUpload(fresh);
  if(n) toast(st?`✓ 이력서 ${n}개를 올렸습니다${warn?'. 올리지 못한 파일을 확인해 주세요.':''}`:`이력서 ${n}개를 올렸습니다. 회신 상태는 바꾸지 못했으니 직접 바꿔 주세요.`,warn||!st); else if(L.length) toast('올린 이력서가 없습니다. 사유를 확인해 주세요.',true);
}
const UP_TO_REC=['대기','조건 협의 중','후보 없음',''];
const upRecCh=()=>({reply_state:'후보 추천',replied_at:hrToday(),replied_dt:hrNow()});
async function upReplied(id){
  const r=await hrReadMany(['S34']); if(r.failed.length) return false; const o=r.tabs.S34.rows.find(x=>x.order_id===id); if(!o) return false;
  if(!UP_TO_REC.includes(String(o.reply_state||'').trim())) return true;
  RS_AUTO.add(id); return (await hrUpdate('S34',id,upRecCh(),{readUpdatedAt:o.updated_at})).ok;
}
async function upAgain(id,from){
  const L=UP.lists.get(id)||[]; if(UP.busy||!L.some(x=>x.st===from)) return; UP.busy=id;
  try{
    if(from==='fail'){ await rsLoad(); for(const x of L) if(x.st==='fail'){ x.st='wait'; const why=await upCheckFile(x,L); if(why){ x.st='skip'; x.msg=why; } } upDrawCards(); await upRun(id,L); }
    else for(const x of L) if(x.st==='norec') await upRecord(id,x);
  } finally{ UP.busy=''; }
  await upFinish(id);
}

// ── 읽기 전 고치기: 매입처 변경 · 올리기 취소 ─────────────────────────────────
// 이 파일이 빠지면 그 발송에 받은 이력서도 후보도 없을 때의 되돌리기: 이력서 때문에 추가한 발송 내역은 지우고, 그 밖에는 「대기」로
function upRevert(o,fileId,files){
  if(!o||files.some(f=>f.order_id===o.order_id&&f.file_id!==fileId)||D.S31.some(c=>c.order_id===o.order_id)) return {ops:[],say:''};
  if(String(o.memo||'').trim()===UP_MEMO) return {ops:[{t:'d',k:'S34',id:o.order_id,base:o.updated_at}],say:`${upParty(o.party_id)}의 발송 내역은 삭제합니다(이력서를 올리면서 추가한 내역).`};
  if(o.reply_state==='후보 추천') return {ops:[{t:'u',k:'S34',id:o.order_id,base:o.updated_at,ch:{reply_state:'대기',replied_at:'',replied_dt:''}}],say:`${upParty(o.party_id)}의 회신 상태는 「대기」로 돌아갑니다.`};
  return {ops:[],say:''};
}
// 바로 전에 다시 읽어, 아직 읽지 않은 이력서인지 확인한다
async function upFresh(fileId){
  const r=await hrReadMany(['S28','S34']); if(r.failed.length) return {err:'최신 내용을 확인하지 못해 바꾸지 않았습니다. 다시 시도해 주세요.'};
  if(RDS.run.has(fileId)) return {err:'지금 읽는 중인 이력서입니다. 읽기가 끝난 뒤에 바꿔 주세요.'};
  const f=r.tabs.S28.rows.find(x=>x.file_id===fileId); if(!f||f.person_id||!['','대기'].includes(String(f.parse_status||'').trim())) return {err:'이미 등록했거나 취소한 이력서입니다. 새로고침해 주세요.'};
  return {f,files:r.tabs.S28.rows,orders:r.tabs.S34.rows,old:r.tabs.S34.rows.find(x=>x.order_id===f.order_id)};
}
async function upMove(fileId){
  const err=t=>{ const e=hrQ('upMoveErr'); if(e) e.textContent=t; }, to=hrQ('upMoveTo').value; err(''); if(!to){ err('매입처를 선택해 주세요.'); return; }
  const z=await upFresh(fileId); if(z.err){ err(z.err); return; }
  const byNew=to.startsWith('P:'), key=to.slice(2), o2=byNew?null:z.orders.find(x=>x.order_id===key); if(!byNew&&!o2){ err('발송 기록을 찾지 못했습니다. 새로고침해 주세요.'); return; }
  const pid=byNew?key:o2.party_id, back=upRevert(z.old,fileId,z.files), line=(z.old&&z.old.line_id)||UP.newLine;
  if(!confirm(`「${upName(z.f.file_name)}」을(를) 보낸 매입처를 ${upParty(pid)}(으)로 바꿉니다.${back.say?'\n'+back.say:''}\n바꿀까요?`)) return;
  const ops=[]; if(byNew) ops.push({t:'a',k:'S34',ref:'o',row:{request_id:REQ.request_id,line_id:line,party_id:pid,reply_due:dayPlus(hrToday(),3),memo:UP_MEMO,...upRecCh()}});
  else if(UP_TO_REC.includes(String(o2.reply_state||'').trim())) ops.push({t:'u',k:'S34',id:o2.order_id,base:o2.updated_at,ch:upRecCh()});
  ops.push({t:'u',k:'S28',id:fileId,ch:{source_party_id:pid,order_id:byNew?'@@o':o2.order_id}},...back.ops);
  const r=await hrTx(ops); if(!r.ok){ err(hrSaveFailText(r)); return; }
  const nid=byNew?r.res[0].id:o2.order_id; RS_AUTO.add(nid); UP.move=''; UP.lists.delete(z.f.order_id);
  UP.note={id:nid,html:`「${hrEsc(upName(z.f.file_name))}」을(를) 이 매입처의 이력서로 바꿨습니다. 드라이브의 파일 이름은 그대로입니다.`};
  toast('✓ 매입처를 바꿨습니다'); await upRefresh(nid);
}
async function upCancel(fileId){
  const z=await upFresh(fileId); if(z.err){ toast(z.err,true); return; } const back=upRevert(z.old,fileId,z.files), nm=upName(z.f.file_name);
  if(!confirm(`「${nm}」의 올리기를 취소합니다. 시스템의 기록만 취소하고 드라이브의 파일은 남습니다.${back.say?'\n'+back.say:''}\n취소할까요?`)) return;
  const r=await hrTx([{t:'u',k:'S28',id:fileId,ch:{parse_status:'처리종료',parse_error:`올리기 취소 (${z.f.order_id})`,order_id:'',source_party_id:''}},...back.ops]); if(!r.ok){ toast(hrSaveFailText(r),true); return; }
  UP.move=''; UP.lists.delete(z.f.order_id);
  UP.note={id:z.f.order_id,html:`「${hrEsc(nm)}」의 기록을 취소했습니다. 드라이브의 파일은 남아 있습니다. ${hrFileOk()?`필요 없으면 ${UP_FOLDER}에서 「${hrEsc(z.f.file_name)}」을(를) 삭제해 주세요.${z.f.drive_url?` <a href="${hrEsc(z.f.drive_url)}" target="_blank" rel="noopener">파일 보기</a>`:''}`:'대표에게 드라이브의 파일 삭제를 요청해 주세요.'}`};
  toast('✓ 올리기를 취소했습니다'); await upRefresh(z.f.order_id);
}
async function upTest(){
  UP.check=''; const e=()=>hrQ('upCheck'); if(e()) e().textContent='확인하는 중…';
  const r=await sbFn('resume-file',{action:'check'}); UP.check=r.ok?`✓ 구글 드라이브의 ${r.data.folder||'New'} 폴더에 저장할 수 있습니다.`:upFnWhy(r.msg); if(e()) e().textContent=UP.check;
}

document.addEventListener('click',ev=>{
  const b=ev.target.closest('[data-up]'); if(!b) return; const act=b.dataset.up, id=b.dataset.upo, file=b.dataset.file;
  if(act==='pick') upPick({order:id});
  else if(act==='new'){ hrQ('upNewErr').textContent=''; if(!UP.newParty){ hrQ('upNewErr').textContent='매입처를 선택해 주세요.'; return; } UP.newOpen=true; upPick({party:UP.newParty,line:UP.newLine}); }
  else if(act==='newparty') hqNewParty({roles:['매입처']}).then(p=>{ if(!p) return; D.S27.push(p); UP.newParty=p.party_id; UP.newOpen=true; upDrawBox(); if(hrQ('spChips')) renderParties(); });
  else if(act==='retry'||act==='rec') upAgain(id,act==='retry'?'fail':'norec');
  else if(act==='clear'){ UP.lists.delete(id); upDrawList(id); }
  else if(act==='noteoff'){ UP.note=null; upDrawBox(); upDrawCards(); }
  else if(act==='move'){ UP.move=file; upDrawCards(); }
  else if(act==='moveoff'){ UP.move=''; upDrawCards(); }
  else if(act==='movedo') hrBusy(b,()=>upMove(file));
  else if(act==='cancel') hrBusy(b,()=>upCancel(file));
  else if(act==='check') hrBusy(b,upTest);
  else if(act==='recheck') upLoadCfg(true);
});
document.addEventListener('change',ev=>{ const t=ev.target; if(t.id==='upNewParty'){ UP.newParty=t.value; hrQ('upNewErr').textContent=''; } if(t.id==='upNewLine') UP.newLine=t.value; });
// 올리는 중이거나 기록하지 못한 파일이 있으면 화면을 닫기 전에 묻는다
window.addEventListener('beforeunload',ev=>{ if(UP.busy||[...UP.lists.values()].some(L=>L.some(x=>x.st==='norec'))){ ev.preventDefault(); ev.returnValue=''; } });
