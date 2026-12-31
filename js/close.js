// js/close.js — 마감 기준과 마감 잠금의 화면 쪽 공통 함수(v4.9.0, 설계서 close-process-design v0.1).
// 의존: schema.js(CLOSE_KINDS · CLOSE_SPEC), db.js(dbRpc · dbFinNotice · DBF), auth.js(authIsAdmin) — 호출 시점에만 사용한다.
// 구성: ① 순수 계산(마감일 · 잠금 상태 · 저장 작업이 건드리는 달) ② 마감 현황 조회 ③ 저장 전 확인(관리자 확인 창, 직원 안내)
// 실제 차단은 DB(db/012 close_guard)가 한다. 여기서는 같은 규칙으로 미리 판정해 안내하고, 관리자에게 확인을 받는다.

// ── ① 순수 계산 ─────────────────────────────────────────────────────
const CL_YM=/^\d{4}-(0[1-9]|1[0-2])$/;
function clKinds(){ return typeof CLOSE_KINDS!=='undefined'?CLOSE_KINDS:[]; }
function clKindName(kind){ const k=clKinds().find(x=>x.kind===kind); return k?k.name:kind; }
// 그 달의 말일(YYYY-MM-DD)
function clMonthEnd(ym){ const y=+ym.slice(0,4), m=+ym.slice(5,7); return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10); }
function clAddDays(d,n){ const t=new Date(d+'T00:00:00Z'); t.setUTCDate(t.getUTCDate()+n); return t.toISOString().slice(0,10); }
function clDiffDays(a,b){ return Math.round((new Date(b+'T00:00:00Z')-new Date(a+'T00:00:00Z'))/86400000); }
function clNextYm(ym,n){ const y=+ym.slice(0,4), m=+ym.slice(5,7)-1+(n===undefined?1:n); const t=new Date(Date.UTC(y,m,1)); return t.toISOString().slice(0,7); }
// 마감일 = 그 달 말일 + 기준일. 기준일이 없으면 null(잠그지 않음).
function clDeadline(rules,kind,ym){ const o=rules?rules[kind]:null; if(o===null||o===undefined||o===''||!CL_YM.test(String(ym||''))) return null; return clAddDays(clMonthEnd(ym),Number(o)); }
// 잠금 상태: open 열림 / locked 잠김 / reopened 다시 열림. info = close_info 의 결과({today, rules, reopens}).
function clState(info,kind,ym){
  if(!info) return 'open';
  const dead=clDeadline(info.rules,kind,ym); if(!dead||info.today<=dead) return 'open';
  return (info.reopens||[]).some(r=>r.kind===kind&&r.ym===ym&&String(r.until_date)>=info.today)?'reopened':'locked';
}
// 비교용 값: 빈 값 · 빈 글자 · 0 은 같은 값으로 본다(DB close_norm 과 같다).
function clNorm(v){ if(v===null||v===undefined) return ''; const s=String(v).trim(); return s===''||s==='0'?'':String(v); }
const clYmOf=v=>{ const s=v===null||v===undefined?'':String(v); return s.length>=7?s.slice(0,7):''; };
// 변경 한 건이 건드리는 (마감 종류, 달) 목록. key = 표(S04 …), old · neu = 변경 전후의 행(추가는 old 가 null, 삭제는 neu 가 null). DB close_touch 와 같다.
function clTouch(key,old,neu){
  const spec=typeof CLOSE_SPEC!=='undefined'?CLOSE_SPEC[key]:null, out=[]; if(!spec) return out;
  const add=(k,ym)=>{ if(ym&&!out.some(x=>x.kind===k&&x.ym===ym)) out.push({kind:k,ym}); };
  spec.forEach(s=>{
    const o=old?clYmOf(old[s.d]):'', n=neu?clYmOf(neu[s.d]):'';
    if(!old){ add(s.k,n); return; }
    if(!neu){ add(s.k,o); return; }
    const ov=old[s.d]===null||old[s.d]===undefined?'':String(old[s.d]), nv=neu[s.d]===null||neu[s.d]===undefined?'':String(neu[s.d]);
    if(ov!==nv){ add(s.k,o); add(s.k,n); return; }
    if(o&&s.g.some(g=>clNorm(old[g])!==clNorm(neu[g]))) add(s.k,o);
  });
  return out;
}
// 저장 작업 목록(parts: [{key, ops}])이 건드리는 잠긴 · 다시 열린 달. snapOf(key) = 읽어 둔 내용(Map: 번호 → {c:{열: 값}}).
// 반환 [{kind, ym, state, n}] — n = 해당 행 수.
function clHits(info,parts,snapOf){
  const m=new Map();
  (parts||[]).forEach(p=>{ const snap=snapOf?snapOf(p.key):null;
    (p.ops||[]).forEach(op=>{
      const cur=op.t==='a'?null:((snap&&snap.get(String(op.id)))||{}).c||null;
      if(op.t!=='a'&&!cur) return;   // 읽은 적이 없는 행은 판정하지 못한다(DB 가 판정한다)
      const neu=op.t==='a'?op.row:op.t==='d'?null:Object.assign({},cur,op.ch);
      clTouch(p.key,cur,neu).forEach(h=>{ const st=clState(info,h.kind,h.ym); if(st==='open') return;
        const id=h.kind+'|'+h.ym, e=m.get(id)||{kind:h.kind,ym:h.ym,state:st,n:0}; e.n++; m.set(id,e); });
    }); });
  return [...m.values()].sort((a,b)=>a.ym.localeCompare(b.ym)||a.kind.localeCompare(b.kind));
}
function clYmText(ym){ return ym.slice(0,4)+'년 '+(+ym.slice(5,7))+'월'; }
function clDayText(d){ return d?(+String(d).slice(5,7))+'월 '+(+String(d).slice(8,10))+'일':''; }
// 직원에게 보이는 거절 안내(DB close_guard 의 문구와 같다).
function clLockText(info,h){ return clYmText(h.ym)+'은 '+clKindName(h.kind)+'('+clDayText(clDeadline(info.rules,h.kind,h.ym))+')이 지났습니다. 수정이 필요하면 대표에게 다시 열기를 요청하십시오.'; }
// 마감 현황에 보일 대상 월: 적용 시작 월 이후에서 두 마감이 모두 완료 보고되지 않은 가장 이른 달(이번 달까지). 모두 끝났으면 이번 달.
function clTargetYm(info){
  const cur=String(info.today).slice(0,7), start=CL_YM.test(String(info.start_ym||''))?info.start_ym:cur, done=new Set(info.done_yms||[]);
  for(let ym=start,i=0; ym<=cur&&i<240; ym=clNextYm(ym),i++){ if(!done.has(ym)) return ym; }
  return cur;
}
// 한 마감의 표시 상태. item = close_info.items 의 한 줄, left = 남은 할 일 건수.
// 반환 {code, text}: done 완료 / reopened 다시 열림 / over 마감일 지남 / today 오늘 마감 / run 진행 중
function clBadge(info,item,left){
  if(item.done){ const l=Number(item.done.late_days)||0; return {code:'done',text:l>0?'완료 (마감 '+l+'일 후)':'완료 (기한 내)'}; }
  if(!item.deadline) return {code:'run',text:'기준 없음'};
  const d=clDiffDays(info.today,String(item.deadline));
  if(item.state==='reopened'){ const r=(info.reopens||[]).find(x=>x.kind===item.kind&&x.ym===item.ym); return {code:'reopened',text:'다시 열림 · '+clDayText(r?r.until_date:'')+'까지'}; }
  if(d<0) return {code:'over',text:'마감일 지남'+(left>0?' · 남은 할 일 '+left+'건':'')+' · 잠김'};
  if(d===0) return {code:'today',text:'오늘 마감'};
  return {code:'run',text:'진행 중 D-'+d};
}

// ── ② 마감 현황 조회 ───────────────────────────────────────────────
const CL={info:null,at:0};
// close_info 를 읽는다. yms 를 주면 그 달들의 마감별 상태도 함께 받는다. DB 준비(db/012) 전이면 null.
async function clInfo(yms,force){
  if(!force&&!yms&&CL.info&&Date.now()-CL.at<60000) return CL.info;
  let d;
  try{ d=await dbRpc('close_info',{p_yms:yms||[]}); }
  catch(e){ if(/close_info|schema cache|does not exist|PGRST202/i.test(String(e.msg||e.message||''))) return null; throw e; }
  if(d){ if(typeof d.today!=='string') d.today=String(d.today||''); if(!yms){ CL.info=d; CL.at=Date.now(); } }
  return d||null;
}

// ── ③ 저장 전 확인 ─────────────────────────────────────────────────
// 자금 저장 직전에 부른다(db.js dbFinCommit). 잠긴 달을 건드리면 직원은 안내 후 중단(false), 관리자는 확인 창에서 「확인」을 선택해야 진행한다.
// 마감 현황을 읽지 못하면 진행한다 — 차단은 DB 가 한다.
async function clGuard(parts){
  if(typeof CLOSE_SPEC==='undefined'||!(parts||[]).some(p=>CLOSE_SPEC[p.key]&&p.ops&&p.ops.length)) return true;
  let info; try{ info=await clInfo(); }catch(e){ return true; }
  if(!info) return true;
  const hits=clHits(info,parts,key=>DBF.snap[key]); if(!hits.length) return true;
  const admin=typeof authIsAdmin==='function'&&authIsAdmin();
  const locked=hits.filter(h=>h.state==='locked');
  if(!admin){
    if(!locked.length) return true;   // 다시 열린 기간 — 저장하고 DB 가 기록한다
    dbFinNotice(clLockText(info,locked[0]),false); return false;
  }
  const lines=hits.map(h=>'· '+clYmText(h.ym)+' '+clKindName(h.kind)+'('+clDayText(clDeadline(info.rules,h.kind,h.ym))+') — '+h.n+'건'+(h.state==='reopened'?' (다시 열림)':''));
  return window.confirm('마감된 달의 자료입니다.\n'+lines.join('\n')+'\n\n저장하면 「마감 후 변경 기록」에 남습니다. 저장할까요?');
}

// ── ④ 대시보드 「마감 현황」 카드 ───────────────────────────────────
// el: 카드를 넣을 자리. opt.tasks(kind, ym) → {left 남은 할 일 건수, text 설명, link 처리할 화면, note 참고(완료 조건 아님)}. opt.canReport: 완료 보고 권한(관리자 또는 자금 「보기·수정」).
// 스타일은 index.html 의 .cl-* 와 .follow-act(버튼)를 쓴다.
const clEsc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CLD={el:null,opt:null};
async function clDashRender(el,opt){
  if(!el) return; CLD.el=el; CLD.opt=opt||{};
  let base; try{ base=await clInfo(null,true); }catch(e){ el.innerHTML=''; return; }
  if(!base){ el.innerHTML=''; return; }   // DB 준비(db/012) 전이거나 볼 권한이 없으면 카드를 그리지 않는다
  const ym=clTargetYm(base); let info; try{ info=await clInfo([ym],true); }catch(e){ el.innerHTML=''; return; }
  if(!info||!info.items||!info.items.length){ el.innerHTML=''; return; }
  const admin=typeof authIsAdmin==='function'&&authIsAdmin(), can=!!CLD.opt.canReport;
  const rows=info.items.map((it,i)=>{
    const t=(CLD.opt.tasks?CLD.opt.tasks(it.kind,ym):null)||{left:0,text:'',link:''}, b=clBadge(info,it,t.left);
    const done=!!it.done, cls=b.code==='done'?'ok':b.code==='over'?'bad':b.code==='run'?'':'warn';
    const sub=done?clEsc(sbKst(it.done.done_at).slice(5))+' '+clEsc(it.done.done_name||'')+' 완료 보고':(t.text?clEsc(t.text):'남은 할 일 없음')+(t.note?' · '+clEsc(t.note):'');
    let act='';
    if(!done){
      const dis=!can||t.left>0, why=!can?'완료 보고는 자금 담당 또는 대표가 합니다':t.left>0?'남은 할 일 '+t.left+'건을 마치면 켜집니다':'할 일을 모두 마쳤으면 보고해 주세요';
      act=`<div class="follow-act cl-act"><button class="btn btn-primary" id="clDone_${it.kind}" ${dis?'disabled':''} onclick="clDashReport('${it.kind}','${ym}',this)">마감 완료 보고</button>`
        +(admin&&it.state==='locked'?`<a class="btn btn-secondary cl-link" id="clReopen_${it.kind}" href="settings.html#clCard">다시 열기</a>`:'')
        +`<span class="follow-dim follow-why" id="clWhy_${it.kind}">${clEsc(why)}</span></div>`;
    }
    return `<div class="cl-row" id="clRow_${it.kind}"><span class="cl-no">${done?'✓':i+1}</span>
      <div class="cl-main"><div class="cl-name">${clEsc(clKindName(it.kind))} · ${clEsc(clDayText(it.deadline))}</div>
        <div class="cl-sub">${t.link&&!done?`<a href="${clEsc(t.link)}">${sub} ›</a>`:sub}</div></div>
      <span class="cl-badge ${cls}" id="clBadge_${it.kind}">${clEsc(b.text)}</span></div>${act}`; }).join('');
  el.innerHTML=`<div class="card cl-card" id="clDash"><div class="card-title" style="margin-bottom:4px;display:flex;justify-content:space-between;align-items:center;gap:8px">
      <span>📅 ${clEsc(clYmText(ym))} 마감 현황</span>${admin?'<a href="settings.html#clCard" style="font-size:11px;font-weight:500;color:var(--blue);text-decoration:none">마감 기준 →</a>':''}</div>${rows}
    <div class="cl-foot">마감일 다음 날부터 직원은 그 달 자료를 수정할 수 없습니다. 대표는 확인 후 수정할 수 있고 기록이 남습니다.</div></div>`;
}
async function clDashReport(kind,ym,btn){
  const html=btn.innerHTML; btn.disabled=true; btn.innerHTML='<span class="spinner" style="width:14px;height:14px;border-width:2px;vertical-align:-2px"></span> 처리 중…';
  try{ const r=await dbRpc('close_done_report',{p_kind:kind,p_ym:ym});
    if(typeof toast==='function') toast('✓ '+clYmText(ym)+' '+clKindName(kind)+' 완료를 보고했습니다'+(r&&r.late_days>0?' (마감 '+r.late_days+'일 후)':''));
    await clDashRender(CLD.el,CLD.opt);
  }catch(e){ if(btn.isConnected){ btn.innerHTML=html; btn.disabled=false; } const w=document.getElementById('clWhy_'+kind); if(w){ w.textContent=dbErrText(e); w.style.color='#B91C1C'; } }
}

// ── ⑤ 설정 화면 「마감 기준」 카드(관리자) ─────────────────────────────
// 스타일은 settings.html 의 .set-* · .bk-state 를 쓴다.
const CLS={info:null};
const clEl=id=>document.getElementById(id);
function clSetVals(){ const t=clEl('clTax').value.trim(), f=clEl('clFin').value.trim(), st=clEl('clStart').value.trim(); return {t,f,st,tn:/^-?\d{1,2}$/.test(t)?Number(t):NaN,fn:/^-?\d{1,2}$/.test(f)?Number(f):NaN}; }
// 입력한 기준일로 마감일을 미리 보이고, 저장할 수 없으면 사유를 버튼 옆에 적는다.
function clSetPreview(){
  const v=clSetVals(), info=CLS.info, why=clEl('clSaveWhy'), btn=clEl('clSave'); let bad='';
  if(!Number.isFinite(v.tn)||!Number.isFinite(v.fn)||v.tn<-15||v.tn>20||v.fn<-15||v.fn>20) bad='기준일은 -15 ~ 20 사이의 숫자로 입력해 주세요.';
  else if(v.tn>v.fn) bad='세금계산서 마감일이 재무마감일보다 늦을 수 없습니다.';
  else if(!CL_YM.test(v.st)) bad='적용 시작 월을 선택해 주세요.';
  if(!info){ btn.disabled=true; return; }
  const same=!bad&&info.rules.TAX===v.tn&&info.rules.FIN===v.fn&&String(info.start_ym||'')===v.st;
  btn.disabled=!!bad||same; why.textContent=bad||(same?'변경한 내용이 없습니다.':'저장하면 모든 달의 마감일이 바로 바뀝니다.'); why.style.color=bad?'#B91C1C':'';
  const cur=info.today.slice(0,7), yms=[clNextYm(cur,-1),cur], rules={TAX:v.tn,FIN:v.fn};
  clEl('clPreview').innerHTML=bad?'':yms.map(ym=>clEsc(clYmText(ym))+'분: '+clKinds().map(k=>clEsc(k.name)+' <b>'+clEsc(clDayText(clDeadline(rules,k.kind,ym)))+'</b>').join(' · ')).join('<br>');
}
async function clSetLoad(){
  if(typeof authSbReady==='function') await authSbReady();
  const st=clEl('clState'); if(!st) return;
  // 「오늘」은 DB 가 돌려준 날짜를 쓴다(잠금 판정과 같은 기준). 지난달과 이번 달의 마감 상태를 함께 읽는다.
  let info, err=''; try{ const base=await clInfo(null,true); if(base){ const cur=String(base.today).slice(0,7); info=await clInfo([clNextYm(cur,-1),cur],true); } }catch(e){ err=e.msg||e.message||String(e); }
  CLS.info=info||null;
  ['clSave','clReOpen'].forEach(id=>{ clEl(id).disabled=!info; });
  if(!info){ st.className='bk-state bad'; st.textContent=err?'마감 기준을 확인하지 못했습니다. 사유: '+err:'마감 기준을 사용할 수 없습니다. 준비 안내서의 SQL(db/012_close.sql)을 실행해 주세요.';
    clEl('clSaveWhy').textContent='DB 준비가 끝나면 켜집니다.'; clEl('clReWhy').textContent='DB 준비가 끝나면 켜집니다.'; clEl('clReList').textContent=''; clEl('clLog').textContent=''; return; }
  clEl('clTax').value=info.rules.TAX??''; clEl('clFin').value=info.rules.FIN??''; clEl('clStart').value=info.start_ym||'';
  const stName={open:'열림',locked:'잠김',reopened:'다시 열림'};
  st.className='bk-state'; st.innerHTML='오늘 '+clEsc(info.today)+' 기준<br>'+[...new Set(info.items.map(i=>i.ym))].map(ym=>clEsc(clYmText(ym))+'분 — '+info.items.filter(i=>i.ym===ym).map(i=>clEsc(clKindName(i.kind))+' '+clEsc(clDayText(i.deadline))+' ('+stName[i.state]+(i.done?', 완료 보고':'')+')').join(' · ')).join('<br>');
  clSetPreview();
  const sel=clEl('clReKind'); if(!sel.options.length) clKinds().forEach(k=>{ const o=document.createElement('option'); o.value=k.kind; o.textContent=k.name; sel.appendChild(o); });
  if(!clEl('clReYm').value) clEl('clReYm').value=clNextYm(info.today.slice(0,7),-1);
  if(!clEl('clReUntil').value) clEl('clReUntil').value=clAddDays(info.today,3);
  clEl('clReWhy').textContent='마감일이 지난 달만 다시 열 수 있습니다. 기한 다음 날부터 다시 잠깁니다.'; clEl('clReWhy').style.color='';
  clEl('clReList').innerHTML=info.reopens.length?info.reopens.map(r=>`<div class="set-row" style="align-items:center;margin-top:6px" id="clRe_${r.reopen_id}"><span style="flex:1;min-width:200px;font-size:12px;color:var(--text2)"><b>${clEsc(clKindName(r.kind))}</b> · ${clEsc(clYmText(r.ym))}분 · ${clEsc(clDayText(r.until_date))}까지 · ${clEsc(r.reason)} <span style="color:var(--text3)">(${clEsc(r.opened_name||'')})</span></span><button class="btn btn-secondary set-btn bk-sec" onclick="clSetReClose(${r.reopen_id},this)">지금 닫기</button></div>`).join(''):'<div class="set-help" style="margin-top:6px">지금 다시 열려 있는 마감이 없습니다.</div>';
  await clSetLog();
}
const CL_TABLE_NAME={fin_revenue:'매출',fin_cost:'매입',fin_payout:'지급 스케줄',fin_fixed_cost:'고정비',fin_bank_txn:'통장 거래',fin_vat:'부가세'};
async function clSetLog(){
  const box=clEl('clLog'); let r;
  try{ r=await sb().from('close_log').select('*').order('log_id',{ascending:false}).limit(30); }catch(e){ r={error:e}; }
  if(r.error){ box.textContent='기록을 읽지 못했습니다. ('+(r.error.message||r.error)+')'; return; }
  const via={admin:'관리자 수정',reopen:'다시 열린 기간',rule:'마감 관리'};
  box.innerHTML=(r.data||[]).length?(r.data||[]).map(l=>`<div>${clEsc(sbKst(l.logged_at))} · ${clEsc(l.user_name||'')} · ${l.kind?clEsc(clKindName(l.kind))+' '+clEsc(l.ym||'')+' · ':''}${l.table_name?clEsc(CL_TABLE_NAME[l.table_name]||l.table_name)+' '+clEsc(l.row_id||'')+' ':''}${clEsc(l.action||'')}${l.detail?' — '+clEsc(l.detail):''} <span style="color:var(--text3)">(${clEsc(via[l.via]||l.via||'')})</span></div>`).join(''):'기록이 없습니다.';
}
function clSetBusy(btn,label,fn){ const html=btn.innerHTML; btn.disabled=true; btn.innerHTML='<span class="spinner" style="width:14px;height:14px;border-width:2px;vertical-align:-2px"></span> '+label; return fn().finally(()=>{ if(btn.isConnected) btn.innerHTML=html; }); }
async function clSetSave(){
  const v=clSetVals(), btn=clEl('clSave'); if(btn.disabled) return;
  if(!window.confirm('마감 기준을 변경합니다.\n· 세금계산서 마감: 말일 기준 '+v.tn+'일\n· 재무마감: 말일 기준 '+v.fn+'일\n· 적용 시작 월: '+v.st+'\n\n모든 달의 마감일이 바로 바뀝니다. 저장할까요?')) return;
  await clSetBusy(btn,'저장 중…',async()=>{
    try{ await dbRpc('close_rule_save',{p_tax:v.tn,p_fin:v.fn,p_start:v.st}); toast('✓ 마감 기준을 저장했습니다'); }
    catch(e){ clEl('clSaveWhy').textContent=dbErrText(e); clEl('clSaveWhy').style.color='#B91C1C'; btn.disabled=false; return; }
    await clSetLoad(); });
}
async function clSetReOpen(){
  const kind=clEl('clReKind').value, ym=clEl('clReYm').value, until=clEl('clReUntil').value, reason=clEl('clReReason').value.trim(), why=clEl('clReWhy'), btn=clEl('clReOpen');
  const fail=t=>{ why.textContent=t; why.style.color='#B91C1C'; };
  if(!CL_YM.test(ym)) return fail('대상 월을 선택해 주세요.');
  if(!until) return fail('기한을 입력해 주세요.');
  if(!reason) return fail('다시 여는 사유를 입력해 주세요.');
  await clSetBusy(btn,'처리 중…',async()=>{
    try{ await dbRpc('close_reopen_open',{p_kind:kind,p_ym:ym,p_until:until,p_reason:reason}); toast('✓ '+clYmText(ym)+' '+clKindName(kind)+'을 '+clDayText(until)+'까지 다시 열었습니다'); clEl('clReReason').value=''; }
    catch(e){ fail(dbErrText(e)); btn.disabled=false; return; }
    await clSetLoad(); });
}
async function clSetReClose(id,btn){
  await clSetBusy(btn,'처리 중…',async()=>{
    try{ await dbRpc('close_reopen_close',{p_id:id}); toast('✓ 다시 잠갔습니다'); }catch(e){ toast(dbErrText(e),true); btn.disabled=false; return; }
    await clSetLoad(); });
}

// ── ⑥ 월마감 리포트의 재무마감 한 줄 ──────────────────────────────────
async function clReportLine(el){
  if(!el) return; let base; try{ base=await clInfo(null,true); }catch(e){ return; } if(!base) return;
  const ym=clTargetYm(base); let info; try{ info=await clInfo([ym],true); }catch(e){ return; }
  const it=info&&(info.items||[]).find(i=>i.kind==='FIN'); if(!it) return;
  const b=clBadge(info,it,0);
  el.innerHTML='📅 '+clEsc(clYmText(ym))+'분 재무마감 <b>'+clEsc(clDayText(it.deadline))+'</b> · '+clEsc(b.text)+' <a href="index.html" style="color:var(--blue);text-decoration:none">마감 현황 →</a>';
}

if(typeof module!=='undefined'&&module.exports) module.exports={clMonthEnd,clAddDays,clDiffDays,clNextYm,clDeadline,clState,clNorm,clTouch,clHits,clLockText,clTargetYm,clBadge,clKindName,clYmText,clDayText};
