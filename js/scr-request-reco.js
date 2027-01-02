// HFC scr-request-reco.js v5.6.0 — 의뢰 상세 ⑥ 후보 추천(클로드의 의견과 근거)과 고객 답신(문구 만들기 · 복사 · 공유 · 기록)
// 근거: 인력의뢰 빠른 처리 설계안 v0.3 §5.5 · §6.3 (C-2, 승인 2027-01-02)
// 정한 것: ① 클로드의 답은 참고 의견이다. 근거가 된 경력을 저장된 자료에서 찾아 함께 보여 주고, 사람이 고치고 저장해야 남는다. 자동으로 등록하거나 탈락시키지 않는다. 누가 저장했는지는 단계 기록의 메모에 남긴다.
//          ② 보낼 내용은 서버 기능이 저장된 자료에서 직접 만든다. 이 화면은 번호와 덧붙일 말만 보내고, 실제로 보낸 글을 그대로 보여 준다.
//          ③ 추천 결과는 저장하지 않으면 새로고침할 때 사라진다. ④ 답신은 사람이 보낸다. 복사나 공유가 된 뒤 답신 시각과 「회신」 단계를 한 번에 기록하고, 보내지 않았으면 「기록 취소」로 되돌린다.
// 의존: cmn-reco.js, cmn-fit.js, cmn-stage.js, scr-request-detail.js(D·REQ·LINES·ORDERS·DER), scr-request-cands.js(PV·PV_DATA·candLine), scr-request-read.js(RDS), cmn-sheet.js, hr-ui.js, sb.js
const RC={sel:new Map(),seen:new Map(),add:new Map(),extra:'',run:'',err:'',res:new Map(),form:new Map(),done:new Map(),msg:new Map()};   // 요청 인력 번호 → 고른 사람 · 직접 더한 사람 · 결과
const RP={kind:'reco',on:new Map(),edit:{},auto:'',next:'',last:null,ok:false,msg:''};
const rcLine=()=>liveLines().find(l=>l.line_id===candLine), rcBy=()=>{ const n=typeof authWho==='function'?String(authWho()||'').trim():''; return n?` · ${n}`:''; };
const rcWhy=()=>{ if(hrRoView()) return '추천은 인력 수정 권한이 있어야 이용할 수 있습니다.'; const c=RDS.cfg; if(!c||c.state==='load') return '이용할 수 있는지 확인하는 중입니다.'; if(c.state!=='ok') return c.why; return (c.can||[]).includes('recommend')?'':'서버 기능 resume-read가 이전 버전입니다. v5.6.0의 코드로 교체하면 추천을 이용할 수 있습니다.'; };
function rcPick(){ const l=rcLine(), p=cmnRecoPick({line:l,req:REQ,cands:D.S31,views:PV}), ad=RC.add.get(l.line_id)||[], up=p.more.filter(x=>ad.includes(x.id)); return {list:[...p.list,...up],more:p.more.filter(x=>!ad.includes(x.id))}; }
// 동의를 확인한 사람은 처음 보일 때 선택해 둔다(6명까지). 사용자가 끈 사람은 다시 켜지 않는다
function rcSel(list){ const k=candLine; if(!RC.sel.has(k)){ RC.sel.set(k,new Set()); RC.seen.set(k,new Set()); } const s=RC.sel.get(k), seen=RC.seen.get(k); list.forEach(x=>{ if(seen.has(x.id)||!cmnConsentOf(PV_DATA.S28,x.id).ok) return; seen.add(x.id); if(s.size<CMN_RECO_MAX) s.add(x.id); }); return s; }
const rcTag=(c,t)=>`<span class="hr-badge ${c}">${t}</span>`;

// ── 후보 추천 ────────────────────────────────────────────────────────────────
function renderReco(){
  const box=hrQ('recoBox'); if(!box) return; const closed=DER&&DER.closed, l=REQ&&rcLine();
  if(!REQ){ box.innerHTML=needSaved(); return; } if(!l){ box.innerHTML='<div class="hr-empty">요청 라인을 먼저 추가해 주세요.</div>'; return; }
  if(PV_FAIL||!PV){ box.innerHTML='<div class="hr-notice warn">후보 자료를 읽지 못해 추천을 이용할 수 없습니다. 다시 불러와 주세요.</div>'; return; } if(closed){ box.innerHTML='<div class="hr-empty">종결된 의뢰입니다.</div>'; return; }
  const p=rcPick(), sel=rcSel(p.list), why=rcWhy(), live=liveLines(), n=[...sel].filter(id=>p.list.some(x=>x.id===id)).length, off=!!why||!n||n>CMN_RECO_MAX||!!RC.run;
  const rows=p.list.map(x=>{ const v=PV[x.id], c=cmnConsentOf(PV_DATA.S28,x.id), id=hrEsc(x.id);
    return `<div class="hr-row" style="align-items:center;margin-bottom:6px" data-rcp="${id}"><label class="hr-row" style="gap:6px;align-items:center;cursor:pointer"><input type="checkbox" data-rcs="${id}"${sel.has(x.id)?' checked':''}${c.ok?'':' disabled'}><b>${hrEsc(v.name)}</b></label>${x.src==='후보'?rcTag('blue','이 요청의 후보'):rcTag('gray','등록 인력')}
      <span class="hr-sub">${hrEsc([v.grade||v.gradeReported||'등급 미정',v.roleLabel,v.avail.text==='미상'?'투입 시기 모름':'투입 '+v.avail.text].filter(Boolean).join(' · '))}</span>${c.ok?`<button type="button" class="btn btn-secondary btn-sm" data-rc="unconsent" data-p="${id}" title="동의 확인 ${hrEsc(c.at)}">동의 확인 취소</button>`:c.file?`<button type="button" class="btn btn-secondary btn-sm" data-rc="consent" data-p="${id}">동의 확인</button>`:'<span class="hr-sub">이력서 기록이 없어 동의를 확인할 수 없습니다.</span>'}</div>`; }).join('');
  const chips=live.length>1?`<div class="hr-chips" id="recoLines" style="margin-bottom:8px">${live.map(x=>`<span class="hr-chip${x.line_id===candLine?' on':''}" data-rcl="${hrEsc(x.line_id)}">${hrEsc(lineLabel(x))}</span>`).join('')}</div>`:'';
  box.innerHTML=`<div class="hr-lbl">후보 추천 <span class="hr-sub">${hrEsc(lineLabel(l))}</span></div>${chips}
    <div class="hr-help" style="margin:4px 0 8px">선택한 사람의 경력을 요청 조건과 비교한 클로드의 의견을 근거와 함께 보여 줍니다. 의견은 참고용이며 추천할 후보는 직접 정합니다. 이름, 연락처, 나이, 단가, 매입처와 의뢰한 회사 이름은 보내지 않습니다.</div>
    ${rows||'<div class="hr-empty" id="recoNone">비교할 후보가 없습니다. 이력서를 등록하거나 아래에서 등록 인력을 선택해 주세요.</div>'}
    <div class="hr-row" style="margin-top:6px"><div class="hr-field"><label for="rcMore">등록 인력에서 더하기</label><select class="hr-select" id="rcMore">${optList(p.more.map(x=>({v:x.id,t:`${PV[x.id].name} · ${PV[x.id].grade||PV[x.id].gradeReported||'등급 미정'} · ${PV[x.id].roleLabel||'역할 없음'}`})),'','선택')}</select></div>
      <div class="hr-field"><label for="rcExtra">덧붙일 조건 (선택)</label><input class="hr-input" id="rcExtra" maxlength="500" value="${hrEsc(RC.extra)}" placeholder="예) 공공 사업 경험을 중요하게 봄"></div></div>
    <div class="hr-row" style="margin-top:8px;align-items:center"><button type="button" class="btn btn-primary" id="btnReco" data-rc="go"${off?' disabled':''}>추천 받기</button><span class="hr-sub" id="recoWhy">${RC.run?'<span class="spinner btn-spin"></span> 클로드가 비교하는 중입니다. 1~2분 걸릴 수 있습니다.':why?hrEsc(why)+(RDS.cfg&&RDS.cfg.state==='off'?' <button type="button" class="btn btn-secondary btn-sm" data-rc="recheck">다시 확인</button>':''):!n?(rows?'비교할 사람을 선택하면 켜집니다. 동의를 확인한 사람만 선택할 수 있습니다.':''):n>CMN_RECO_MAX?`한 번에 ${CMN_RECO_MAX}명까지 비교할 수 있습니다.`:`${n}명을 비교합니다.`}</span></div>
    ${RC.err?`<div class="hr-notice warn" id="recoErr" style="margin-top:8px">${hrEsc(RC.err)}</div>`:''}<div id="recoOut">${rcResultHtml()}</div>`;
}
function rcCareer(c){ return `${hrEsc([`${c.start_ym||'?'} ~ ${cmnYes(c.is_current)?'진행 중':c.end_ym||'?'}`,[c.client_name,c.project_name].filter(Boolean).join(' / '),c.role_codes||c.role_text].filter(Boolean).join(' · '))}${c.tasks?`<div class="hr-sub">${hrEsc(String(c.tasks).replace(/\s+/g,' ').slice(0,160))}</div>`:''}`; }
// 의견에 나온 후보 기호 옆에 이름을 적는다(내부 화면과 내부용 칸에만)
const rcSay=(r,t)=>String(t||'').replace(/후보\s?([A-F])(?![A-Za-z(])/g,(m,a)=>{ const x=r.items.find(y=>y.alias===a); return x&&PV&&PV[x.person_id]?`후보 ${a}(${PV[x.person_id].name})`:m; });
const RC_MARK={ok:['green','충족'],warn:['amber','확인'],bad:['red','불일치'],unknown:['gray','자료 없음']};
function rcResultHtml(){
  const r=RC.res.get(candLine), l=rcLine(); if(!r||!l) return ''; const pm=hrMap(D.S27,'party_id');
  const say=t=>rcSay(r,t);
  const cards=r.items.filter(x=>PV[x.person_id]).map(x=>{
    const id=x.person_id, e=hrEsc(id), v=PV[id], f=RC.form.get(candLine+id), cand=D.S31.find(c=>c.line_id===candLine&&c.person_id===id&&!CMN_RECO_OUT.includes(c.stage)), cs=PV_DATA.S23.filter(c=>c.person_id===id), ev=x.evidence.map(n=>cs.find(c=>c.career_id===n)).filter(Boolean), done=RC.done.get(candLine+id), msg=RC.msg.get(candLine+id)||'';
    const fit=cmnFitCompare({line:l,req:REQ,view:v,careers:cs,skills:PV_DATA.S22.filter(s=>s.person_id===id),asOf:hrToday(),parties:pm}).items.filter(i=>i.key!=='age'&&i.status!=='none');
    const ta=(k,label,rows)=>`<div class="hr-field"><label for="rc_${k}_${e}">${label}</label><textarea class="hr-textarea" id="rc_${k}_${e}" rows="${rows}" data-rcf="${k}" data-p="${e}">${hrEsc(f[k])}</textarea></div>`;
    const vias=[...new Set([v.route.latestPartyId,...ORDERS.map(o=>o.party_id),'PTY-001','PTY-002'])].filter(y=>y&&pm.has(y));
    return `<div class="hr-line-card" data-rcr="${e}"><div class="hr-row" style="justify-content:space-between;align-items:center;margin-bottom:6px"><span><b>${hrEsc(v.name)}</b> ${cand?rcTag('blue','이 요청의 후보'):rcTag('gray','등록 인력')} ${x.fit?rcTag(x.fit==='상'?'green':x.fit==='중'?'amber':'red','클로드 의견 '+x.fit):rcTag('gray','의견 없음')}</span><a class="hr-sub" href="candidate-detail.html?id=${encodeURIComponent(id)}" target="_blank" rel="noopener">경력 전체 보기</a></div>
      <div class="hr-lbl">내부 검토용 <span class="hr-sub">고객에게 보내지 않는 내용</span></div>
      <div style="margin:4px 0 8px">${hrEsc(say(x.reason))||'<span class="hr-sub">클로드가 의견을 적지 않았습니다. 아래 자료를 보고 직접 평가해 주세요.</span>'}</div>
      <div class="hr-sub">근거로 든 경력</div>${ev.length?`<ul style="margin:4px 0 8px;padding-left:18px" data-rcev>${ev.map(c=>`<li>${rcCareer(c)}</li>`).join('')}</ul>`:'<div class="hr-sub" style="margin:4px 0 8px;color:var(--amber)" data-rcev>근거로 든 경력이 없습니다. 의견을 그대로 믿지 말고 경력을 확인해 주세요.</div>'}
      <div class="hr-sub">저장된 자료와 조건 비교</div><div style="margin:4px 0 8px" data-rcfit>${fit.map(i=>`<div style="margin-bottom:3px">${rcTag(...RC_MARK[i.status])} ${hrEsc(i.label)} <span class="hr-sub">${hrEsc(i.text)}</span></div>`).join('')||'<span class="hr-sub">비교할 조건이 없습니다.</span>'}</div>
      ${x.check.length?`<div class="hr-sub">확인할 질문</div><ul style="margin:4px 0 8px;padding-left:18px" data-rcq>${x.check.map(q=>`<li>${hrEsc(say(q))}</li>`).join('')}</ul>`:''}
      <div class="hr-row"><div class="hr-field fixed" style="min-width:110px"><label for="rc_fit_${e}">적합도</label><select class="hr-select" id="rc_fit_${e}" data-rcf="fit" data-p="${e}">${optList(['상','중','하'].map(y=>({v:y,t:y})),f.fit,'선택')}</select></div>${ta('reason','판단 이유 (내부용)',3)}${ta('concern','우려 사항 (내부용)',3)}</div>
      <div class="hr-lbl" style="margin-top:8px">고객용 소개 문구 <span class="hr-sub">고객 답신에 들어가는 내용</span></div>${ta('pitch','소개 문구',4)}
      ${cand&&!done&&(!cmnBlank(cand.pitch_points)||!cmnBlank(cand.fit_reason))?'<div class="hr-sub">이 후보에는 저장된 평가가 있습니다. 저장하면 위의 내용으로 바뀝니다.</div>':''}
      <div class="hr-row" style="margin-top:8px;align-items:flex-end">${cand?'':`<div class="hr-field fixed" style="min-width:180px"><label class="hr-req" for="rc_via_${e}">추천한 곳</label><select class="hr-select" id="rc_via_${e}" data-rcf="via" data-p="${e}">${optList(vias.map(y=>({v:y,t:hrPartyName(pm,y)})),f.via,'선택')}</select></div>`}<button type="button" class="btn btn-primary btn-sm" data-rc="save" data-p="${e}">${cand?'평가 저장':'이 요청의 후보로 등록'}</button>${done?`<span class="hr-sub" data-rcdone>✓ ${hrEsc(done)}</span>`:''}</div>
      <div class="hr-err" data-rcmsg>${hrEsc(msg)}</div></div>`; }).join('');
  return `<div style="margin-top:12px"><div class="hr-notice" id="recoNote">클로드가 ${r.items.length}명을 비교한 의견입니다. 순서와 적합도는 참고용이므로 근거를 확인하고 결정해 주세요. 저장하지 않은 내용은 새로고침하면 사라집니다.${r.note?`<div style="margin-top:4px">${hrEsc(say(r.note))}</div>`:''}</div>${cards}
    <details class="hr-more"><summary>클로드에 보낸 내용 보기</summary><div class="hr-sub" style="margin-bottom:4px">${r.items.map(x=>`후보 ${x.alias} = ${hrEsc(PV[x.person_id]?PV[x.person_id].name:x.person_id)}`).sort().join(' · ')}</div><textarea class="hr-textarea" id="recoSent" rows="12" readonly>${hrEsc(r.sent)}</textarea></details></div>`;
}
async function rcGo(){
  const line=candLine, p=rcPick(), ids=p.list.filter(x=>rcSel(p.list).has(x.id)).map(x=>x.id); if(!ids.length||RC.run) return;
  if([...RC.form].some(([k,f])=>k.startsWith(line)&&f.dirty)&&!confirm('저장하지 않은 평가가 있습니다. 다시 추천을 받으면 사라집니다. 계속할까요?')) return;
  RC.err=''; RC.run=line; renderReco(); const r=await sbFn('resume-read',{action:'recommend',line_id:line,people:ids,extra:RC.extra}); RC.run='';
  if(!r.ok){ RC.err=rdFnWhy(r.msg); renderReco(); return; }
  RC.res.set(line,r.data); r.data.items.forEach(x=>{ const k=line+x.person_id, v=PV&&PV[x.person_id]; RC.form.set(k,{fit:x.fit,reason:rcSay(r.data,x.reason),concern:rcSay(r.data,x.concern),pitch:x.pitch,via:v&&ORDERS.some(o=>o.party_id===v.route.latestPartyId)?v.route.latestPartyId:'',dirty:false}); RC.done.delete(k); RC.msg.delete(k); });
  toast('✓ 비교를 마쳤습니다. 근거를 확인하고 저장해 주세요.'); renderReco(); rdLoadCfg(true);
}
async function rcSave(id){
  const line=candLine, k=line+id, f=RC.form.get(k), why=m=>{ RC.msg.set(k,m); renderReco(); }; if(!f) return; RC.msg.delete(k);
  if(!f.fit) return why('적합도를 선택해 주세요.'); const cur=await hrReadMany(['S31']); if(cur.failed.length) return why('자료를 읽을 수 없어 저장하지 않았습니다.');
  const mine=cur.tabs.S31.rows.filter(c=>c.line_id===line&&c.person_id===id), seen=D.S31.find(c=>c.line_id===line&&c.person_id===id&&!CMN_RECO_OUT.includes(c.stage)), val={fit_state:'확정',fit_level:f.fit,fit_reason:f.reason.trim(),pitch_points:f.pitch.trim(),concern_note:f.concern.trim()}; let ops;
  if(seen) ops=[{t:'u',k:'S31',id:seen.cand_id,ch:val,base:seen.updated_at},{t:'a',k:'S38',row:{cand_id:seen.cand_id,stage:seen.stage||ST.STAGE8[0],stage_date:hrToday(),memo:`적합 평가 저장: ${f.fit}${rcBy()}`}}];
  else {
    if(!f.via) return why('추천한 곳을 선택해 주세요.'); if(mine.some(c=>c.via_party_id===f.via)) return why('그사이 같은 경로로 등록된 후보입니다. 새로고침해 주세요.');
    const o=ORDERS.find(x=>x.line_id===line&&x.party_id===f.via)||ORDERS.find(x=>x.party_id===f.via), fl=cmnConsentOf(PV_DATA.S28,id).file;
    ops=[{t:'a',k:'S31',ref:'c',row:{line_id:line,person_id:id,via_party_id:f.via,order_id:o?o.order_id:'',stage:ST.STAGE8[0],resume_file_id:fl?fl.file_id:'',...val}},{t:'a',k:'S38',row:{cand_id:'@@c',stage:ST.STAGE8[0],stage_date:hrToday(),memo:`추천 의견 확인 후 등록: ${f.fit}${rcBy()}`}}];
  }
  const r=await hrTx(ops); if(!r.ok) return why(hrSaveFailText(r));
  f.dirty=false; RC.done.set(k,seen?'평가를 저장했습니다.':'후보로 등록했습니다.'); toast(seen?'✓ 적합 평가를 저장했습니다':'✓ 이 요청의 후보로 등록했습니다'); await loadAll();
}
async function rcConsent(id){
  const c=cmnConsentOf(PV_DATA.S28,id); if(!c.file) return; if(!confirm(`${PV[id].name}: 후보자가 ${RD_CONSENT} 것을 매입처에서 확인했습니까?\n확인을 누르면 오늘 날짜로 동의 확인을 기록합니다.`)) return;
  const r=await hrTx([{t:'u',k:'S28',id:c.file.file_id,ch:{consent_at:hrToday()}}]); if(!r.ok){ toast(hrSaveFailText(r),true); return; }
  c.file.consent_at=hrToday(); toast('✓ 동의 확인을 기록했습니다'); renderReco();
}

// 동의 확인 취소(v5.6.0): 이 사람의 이력서에 적은 동의일을 모두 지우고 선택에서 뺀다
async function rcUnconsent(id){
  const fs=(PV_DATA.S28||[]).filter(f=>f.person_id===id&&!cmnBlank(f.consent_at)); if(!fs.length||RC.run||!confirm(`${PV[id].name}: 동의 확인을 취소합니다.\n다시 확인할 때까지 추천 비교에서 선택할 수 없습니다. 이미 클로드에 보낸 내용은 취소되지 않습니다.\n취소할까요?`)) return;
  const r=await hrTx(fs.map(f=>({t:'u',k:'S28',id:f.file_id,ch:{consent_at:''}}))); if(!r.ok){ toast(hrSaveFailText(r),true); return; }
  fs.forEach(f=>{ f.consent_at=''; }); RC.sel.forEach(s=>s.delete(id)); RC.seen.forEach(s=>s.delete(id)); toast('✓ 동의 확인을 취소했습니다'); renderReco();
}

// ── 고객 답신 ────────────────────────────────────────────────────────────────
// 답신에 넣을 수 있는 후보: 취소하지 않은 모든 요청 인력의 후보(탈락 · 철회 제외). 소개 문구를 저장한 「추천수령」 후보가 기본으로 선택된다
const rpAll=()=>liveLines().flatMap(l=>candsOf(l.line_id).filter(c=>!CMN_RECO_OUT.includes(c.stage)&&PV&&PV[c.person_id]).map(c=>({c,l})));
const rpOn=c=>RP.on.has(c.cand_id)?RP.on.get(c.cand_id):(c.stage||ST.STAGE8[0])===ST.STAGE8[0]&&!cmnBlank(c.pitch_points);
const rpLogs=()=>(PV_DATA.S38||[]).filter(x=>D.S31.some(c=>c.cand_id===x.cand_id&&LINES.some(l=>l.line_id===c.line_id)));
function rpMake(){
  const all=rpAll(), on=RP.kind==='reco'?all.filter(x=>rpOn(x.c)):[], known=cmnReplyAliases(rpLogs()); (PV_DATA.gone||[]).forEach((g,i)=>known.set('삭제 '+i,g));   // 삭제한 후보에게 쓴 기호는 다시 쓰지 않는다
  const al=cmnReplyAssign(on.map(x=>x.c.cand_id),known);
  const r=cmnBuildReply({kind:RP.kind,req:REQ,today:hrToday(),next:RP.next,groups:liveLines().map(l=>({line:l,items:on.filter(x=>x.l===l).map(x=>({alias:al[x.c.cand_id],view:PV[x.c.person_id],pitch:x.c.pitch_points}))}))}); return {all,on,known,al,...r};
}
function rpCheck(t){ const pm=hrMap(D.S27,'party_id'), all=rpAll(), cs=all.map(x=>x.c), vp=new Set([...cs.map(c=>c.via_party_id),...ORDERS.map(o=>o.party_id)].filter(y=>y&&!CMN_BASE_ROUTES.has(y)&&y!==REQ.requester_party_id));
  return cmnReplyCheck(t,{people:cs.map(c=>PV[c.person_id].person).filter(p=>!cmnYes(p.name_temp)),parties:[...vp].map(y=>pm.get(y)).filter(Boolean).flatMap(y=>[y.name,...hrSplit(y.aliases)]),buys:[...cs.map(c=>c.rate_buy),...LINES.map(l=>l.rate_buy_target)]}); }
function renderReply(){
  const box=hrQ('replyBox'); if(!box) return; if(!REQ||PV_FAIL||!PV||!liveLines().length||(DER&&DER.closed)){ box.innerHTML=''; return; }
  const m=rpMake(), e=RP.edit[RP.kind]; RP.auto=m.text; const text=RP.kind==='reco'&&!m.on.length?'':e?e.text:m.text;
  const multi=liveLines().length>1, rows=m.all.map(({c,l})=>`<label class="hr-row" style="gap:6px;align-items:center;margin-bottom:4px;cursor:pointer"><input type="checkbox" data-rps="${hrEsc(c.cand_id)}"${rpOn(c)?' checked':''}><span>${rpOn(c)?`후보 ${m.al[c.cand_id]} = `:''}<b>${hrEsc(pName(c.person_id))}</b></span><span class="hr-sub">${hrEsc([multi?lineLabel(l):'',c.stage||ST.STAGE8[0],c.fit_level?'적합 '+c.fit_level:'평가 없음',cmnBlank(c.pitch_points)?'소개 문구 없음':''].filter(Boolean).join(' · '))}</span></label>`).join('');
  box.innerHTML=`<div class="hr-lbl" style="margin-top:4px">고객 답신</div><div class="hr-help" style="margin:4px 0 8px">고객에게 보낼 글을 만듭니다. 보내는 일은 직접 하며, 복사하거나 공유하면 답신 시각과 후보의 「회신」 단계를 함께 기록합니다.</div>
    <div class="hr-chips" style="margin-bottom:8px">${[['reco','후보 추천'],['progress','진행 상황 안내']].map(([k,t])=>`<span class="hr-chip${RP.kind===k?' on':''}" data-rpk="${k}">${t}</span>`).join('')}</div>
    ${RP.kind==='reco'?rows||'<div class="hr-empty" id="replyNone">보낼 후보가 없습니다. 적합한 후보가 아직 없으면 「진행 상황 안내」로 오늘 안에 진행 상황을 알릴 수 있습니다.</div>':`<div class="hr-row"><div class="hr-field fixed" style="min-width:170px"><label for="rpNext">다음 안내일 (선택)</label><input class="hr-input" type="date" id="rpNext" value="${hrEsc(RP.next)}"></div></div>`}
    <label class="hr-lbl" for="rpText" style="display:block;margin-top:8px">보낼 글</label><textarea class="hr-textarea" id="rpText" rows="10">${hrEsc(text)}</textarea><div id="rpWarn"></div>
    <div class="hr-row" style="margin-top:8px;align-items:center"><button type="button" class="btn btn-primary" id="btnRpCopy" data-rc="rpcopy">복사 · 답신 기록</button><button type="button" class="btn btn-secondary" id="btnRpShare" data-rc="rpshare">공유</button><button type="button" class="btn btn-secondary btn-sm" id="btnRpRec" data-rc="rprec">기록만 저장</button><span class="hr-sub" id="rpWhy"></span></div>
    <div class="hr-err" id="rpMsg">${hrEsc(RP.msg)}</div>${RP.last&&RP.last.und.every(x=>D.S31.some(c=>c.cand_id===x.id))?`<div class="hr-notice" id="rpLast" style="margin-top:8px">✓ ${hrEsc(RP.last.text)} <button type="button" class="btn btn-secondary btn-sm" data-rc="rpundo">기록 취소</button></div>`:''}`;
  rpState(m);
}
function rpState(m){
  m=m||rpMake(); const t=hrQ('rpText').value, e=RP.edit[RP.kind], none=RP.kind==='reco'&&!m.on.length, al=none?[]:rpCheck(t), w=[]; if(!al.length) RP.ok=false;
  if(al.length) w.push(`<div class="hr-notice warn" id="rpAlert">보내기 전에 확인해 주세요. ${al.map(hrEsc).join(' ')}<label class="hr-row" style="gap:6px;margin-top:6px;cursor:pointer"><input type="checkbox" id="rpAlertOk"${RP.ok?' checked':''}> 확인했습니다. 이대로 보냅니다.</label></div>`);
  if(!none&&!e) m.warnings.forEach(x=>w.push(`<div class="hr-sub" style="color:var(--amber);margin-top:4px" data-rpw>${hrEsc(x)}</div>`));
  if(e&&!none) w.push(`<div class="hr-sub" style="margin-top:4px" id="rpEdited">직접 고친 글입니다.${e.base!==m.text?' <b>고친 뒤에 선택한 후보나 내용이 바뀌었으며, 이 글에는 반영되지 않았습니다.</b>':''} <button type="button" class="btn btn-secondary btn-sm" data-rc="rpreset">처음 글로</button></div>`);
  hrQ('rpWarn').innerHTML=w.join(''); const hold=none||!t.trim()||(al.length&&!RP.ok), off=(id,v)=>{ const b=hrQ(id); if(b&&!b.dataset.roOff) b.disabled=!!v; };
  off('btnRpCopy',hold); off('btnRpShare',hold||!canShare()); off('btnRpRec',hold); hrQ('rpWhy').textContent=none?(m.all.length?'답신에 넣을 후보를 선택하면 켜집니다.':''):!t.trim()?'보낼 글이 비어 있습니다.':hold?'위의 내용을 확인해야 보낼 수 있습니다.':!canShare()?'공유: '+SHARE_WHY:'';
}
async function rpSend(how){
  const t=hrQ('rpText').value; RP.msg='';
  if(how==='copy'){ let ok=false; try{ await navigator.clipboard.writeText(t); ok=true; }catch(e){ try{ hrQ('rpText').focus(); hrQ('rpText').select(); ok=document.execCommand('copy'); }catch(e2){} } if(!ok){ hrQ('rpMsg').textContent='복사하지 못했습니다. 글을 직접 선택해 복사해 주세요. 답신은 기록하지 않았습니다(보냈으면 「기록만 저장」을 누르세요).'; return; } }
  if(how==='share'){ try{ await navigator.share({text:t}); }catch(e){ if(e&&e.name==='AbortError'){ toast('공유를 취소했습니다. 답신은 기록하지 않았습니다.'); return; } hrQ('rpMsg').textContent='공유 창을 열지 못했습니다. 「복사」를 이용해 주세요. 답신은 기록하지 않았습니다.'; return; } }
  const lead=how==='copy'?'복사했습니다. ':how==='share'?'공유 창으로 전달했습니다. ':'', m=rpMake(), first=cmnBlank(REQ.first_reply_dt), ops=[], und=[];
  if(first) ops.push({t:'u',k:'S32',id:REQ.request_id,ch:{first_reply_dt:hrNow()},base:REQ.updated_at});
  const S0=CMN_STAGE_FLOW[0], S1=CMN_STAGE_FLOW[1]; let up=0;
  m.on.forEach(({c})=>{ const st=c.stage||S0, mv=st===S0; if(!mv&&m.known.has(c.cand_id)) return; const memo=`${CMN_REPLY_MEMO}${m.al[c.cand_id]}로 안내${rcBy()}`;
    ops.push({t:'a',k:'S38',row:{cand_id:c.cand_id,stage:mv?S1:st,stage_date:hrToday(),memo}}); if(mv){ ops.push({t:'u',k:'S31',id:c.cand_id,ch:{stage:S1},base:c.updated_at}); up++; } und.push({id:c.cand_id,from:st,mv,at:ops.length-1}); });
  if(!ops.length){ toast(how==='rec'?'새로 기록할 내용이 없습니다. 답신 시각은 이미 기록되어 있습니다.':'✓ '+lead+'답신 시각은 이미 기록되어 있습니다'); return; }
  const r=await hrTx(ops); if(!r.ok){ hrQ('rpMsg').textContent=`${lead}답신은 기록하지 못했습니다. ${hrSaveFailText(r)} 보냈으면 「기록만 저장」으로 다시 저장해 주세요.`; return; }
  RP.last={req:REQ.request_id,first,firstAt:first?r.res[0].updated_at:'',und:und.map(x=>({...x,base:x.mv?r.res[x.at].updated_at:''})),text:`${lead}${[first?'고객 첫 답신 시각':'',up?`후보 ${up}명의 「${S1}」 단계`:und.length?'고객에게 알린 후보 기호':''].filter(Boolean).join('과 ')}${up||und.length?'를':'을'} 기록했습니다.`};
  m.on.forEach(({c})=>RP.on.set(c.cand_id,true)); toast('✓ 답신을 기록했습니다'); await loadAll();
}
async function rpUndo(){
  const L=RP.last; if(!L||L.req!==REQ.request_id||!confirm('방금 저장한 답신 기록을 취소합니다. 취소할까요?')) return; const ops=[];
  if(L.first) ops.push({t:'u',k:'S32',id:L.req,ch:{first_reply_dt:''},base:L.firstAt});
  L.und.forEach(x=>{ ops.push({t:'a',k:'S38',row:{cand_id:x.id,stage:x.from,stage_date:hrToday(),memo:CMN_REPLY_UNDO+rcBy()}}); if(x.mv) ops.push({t:'u',k:'S31',id:x.id,ch:{stage:x.from},base:x.base}); });
  const r=await hrTx(ops); if(!r.ok){ hrQ('rpMsg').textContent='답신 기록을 취소하지 못했습니다. '+hrSaveFailText(r); return; }
  RP.last=null; toast('✓ 답신 기록을 취소했습니다'); await loadAll();
}

// ── 누르기 · 입력 ─────────────────────────────────────────────────────────────
document.addEventListener('click',ev=>{
  const ln=ev.target.closest('#recoLines [data-rcl]'); if(ln){ candLine=ln.dataset.rcl; askSel=new Set(); askResult=null; renderCandBox(); renderAskBox(); renderReco(); return; }
  const kd=ev.target.closest('#replyBox [data-rpk]'); if(kd){ RP.kind=kd.dataset.rpk; RP.ok=false; RP.msg=''; renderReply(); return; }
  const b=ev.target.closest('[data-rc]'); if(!b||b.disabled) return; const a=b.dataset.rc, id=b.dataset.p;
  if(a==='go') rcGo(); else if(a==='recheck') hrBusy(b,()=>rdLoadCfg(true)); else if(a==='save') hrBusy(b,()=>rcSave(id)); else if(a==='consent') hrBusy(b,()=>rcConsent(id)); else if(a==='unconsent') hrBusy(b,()=>rcUnconsent(id));
  else if(a==='rpreset'){ delete RP.edit[RP.kind]; RP.ok=false; renderReply(); } else if(a==='rpundo') hrBusy(b,rpUndo); else if(a==='rpcopy') hrBusy(b,()=>rpSend('copy')); else if(a==='rpshare') hrBusy(b,()=>rpSend('share')); else if(a==='rprec') hrBusy(b,()=>rpSend('rec'));
});
document.addEventListener('change',ev=>{
  const t=ev.target, d=t.dataset||{};
  if(d.rcs){ const s=RC.sel.get(candLine); t.checked?s.add(d.rcs):s.delete(d.rcs); renderReco(); }
  else if(t.id==='rcMore'&&t.value){ const l=RC.add.get(candLine)||[]; l.push(t.value); RC.add.set(candLine,l); renderReco(); }
  else if(d.rps){ RP.on.set(d.rps,t.checked); RP.ok=false; renderReply(); } else if(t.id==='rpNext'){ RP.next=t.value; renderReply(); } else if(t.id==='rpAlertOk'){ RP.ok=t.checked; rpState(); }
});
document.addEventListener('input',ev=>{
  const t=ev.target, d=t.dataset||{}; if(t.id==='rcExtra') RC.extra=t.value;
  else if(d.rcf){ const f=RC.form.get(candLine+d.p); if(f){ f[d.rcf]=t.value; f.dirty=true; } }
  else if(t.id==='rpText'){ const e=RP.edit[RP.kind]; if(t.value===RP.auto) delete RP.edit[RP.kind]; else RP.edit[RP.kind]={text:t.value,base:e?e.base:RP.auto}; RP.ok=false; rpState(); }
});
