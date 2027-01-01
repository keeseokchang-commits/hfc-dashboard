// HFC sales-class.js v5.2.0 — 사업기회의 분류(통로 회사 · 업종과 분야 · 선투자)와 수주 기준 (활용·개선 설계안 v0.1 §4 Phase 1, 승인 2027-01-02)
// 구성: ① 순수 함수(tests/calc_class.js 가 단독 실행) ② 거래처 · 업종 목록 조회 ③ 사업기회 입력 창의 세 칸과 그 자리 등록 ④ 「분류 한 번에 채우기」 ⑤ 설정 화면 「수주 기준」 카드
// 원칙: ① 분야는 저장하지 않고 업종 코드에서 계산한다. ② 새 칸은 금액 계산에 쓰지 않는다. ③ 영업 화면에는 거래처의 번호 · 이름 · 구분 · 단가대만 온다(DB 함수 sales_party_list).
//       ④ 목록을 읽지 못하면 칸을 끄고 사유를 적으며, 그 상태의 저장은 새 칸을 보내지 않는다(DB 는 보내지 않은 칸을 그대로 둔다).
// 의존: schema.js(ST · partyRolesNew · STD_KEYS), db.js(dbRpc · dbErrText · dbHrCodes · dbState), common.js(toast)

// ── ① 순수 함수 ─────────────────────────────────────────────────────
const SC_PRE={Y:'예',N:'아니오','':'미확인'};
const scEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const scNorm=s=>String(s??'').toLowerCase().replace(/\s+/g,'').replace(/\(주\)|（주）|㈜|주식회사/g,'');   // 이름 비교(DB party_norm 과 같은 규칙)
// DB 의 인력 코드(hr_code) → 업종 목록 [{id,name,sector,active}] (표시 순서)
function scIndustries(codes){ return (codes||[]).filter(c=>c.category==='industry').map(c=>({id:String(c.code_id),name:String(c.setting_key??''),sector:String(c.sector??''),active:String(c.is_active??'Y').toUpperCase()!=='N'})); }
function scSectorOf(inds,id){ const x=(inds||[]).find(i=>i.id===String(id||'')); return x?x.sector:''; }
function scIndText(inds,id){ if(!id) return ''; const x=(inds||[]).find(i=>i.id===String(id)); return x?`${x.name}(${x.sector||'분야 미지정'})`:String(id); }
function scPartyName(parties,id){ if(!id) return ''; const p=(parties||[]).find(x=>x.party_id===String(id)); return p?p.name:String(id); }
const scHas=(p,role)=>String(p.roles||'').split(',').map(x=>x.trim()).includes(role);
// 통로 회사 선택지: 통로 회사 구분이 먼저, 그 밖의 거래처가 다음. 기본 거래처(경로)와 숨긴 거래처는 빼되 지금 선택된 거래처는 남긴다.
function scRouteGroups(parties,cur){
  const use=(parties||[]).filter(p=>p.party_id===cur||(p.is_active!=='N'&&!scHas(p,'경로'))).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'ko'));
  return {route:use.filter(p=>scHas(p,'통로 회사')),other:use.filter(p=>!scHas(p,'통로 회사'))};
}
// 빈 칸 수: 통로 회사 · 업종 · 선투자 가운데 비어 있는 것
function scMissing(o){ return ['route_party_id','industry','is_preinvest'].filter(k=>!String(o[k]??'').trim()); }
// CSV 글자 → 줄 목록(따옴표 · 줄바꿈 · 쉼표 처리, 맨 앞의 BOM 제거)
function scCsv(text){
  const t=String(text??'').replace(/^\uFEFF/,''), rows=[]; let row=[],cell='',q=false;
  for(let i=0;i<t.length;i++){ const ch=t[i];
    if(q){ if(ch==='"'){ if(t[i+1]==='"'){ cell+='"'; i++; } else q=false; } else cell+=ch; continue; }
    if(ch==='"') q=true; else if(ch===','){ row.push(cell); cell=''; } else if(ch==='\n'||ch==='\r'){ if(ch==='\r'&&t[i+1]==='\n') i++; row.push(cell); rows.push(row); row=[]; cell=''; } else cell+=ch; }
  if(cell!==''||row.length){ row.push(cell); rows.push(row); }
  return rows.filter(r=>r.some(c=>String(c).trim()!==''));
}
// 분류 초안 파일(CSV) → {rows:[{id,route,routeName,industry,pre,why,check}], errors:[…]}. 열 이름으로 찾는다: 사업기회 번호 · 통로 회사 · 업종 · 선투자 · 근거 · 확인 필요
// 통로 회사는 이름으로 적는다 — 등록된 이름이면 그 번호, 없으면 routeName 으로 남겨 저장할 때 등록한다. 모르는 업종 · 선투자 값은 오류로 알리고 빈 칸으로 둔다.
function scReadDraft(text,opps,parties,inds){
  const all=scCsv(text), errors=[], out=[]; if(!all.length) return {rows:out,errors:['파일에 내용이 없습니다.']};
  const head=all[0].map(x=>String(x).trim()), ix=h=>head.indexOf(h), need=['사업기회 번호','통로 회사','업종','선투자'].filter(h=>ix(h)<0);
  if(need.length) return {rows:out,errors:['열 이름을 찾지 못했습니다: '+need.join(', ')]};
  const seen=new Set();
  all.slice(1).forEach((r,i)=>{ const get=h=>ix(h)<0?'':String(r[ix(h)]??'').trim(), id=get('사업기회 번호'), no=(i+2)+'번째 줄';
    if(!id) return; if(!(opps||[]).some(o=>o.pipeline_id===id)){ errors.push(`${no}: 등록되지 않은 사업기회 번호입니다(${id})`); return; }
    if(seen.has(id)){ errors.push(`${no}: 같은 번호가 두 번 있습니다(${id})`); return; } seen.add(id);
    const x={id,route:'',routeName:'',industry:'',pre:'',why:get('근거'),check:/^(Y|예|확인)/i.test(get('확인 필요'))};
    const rn=get('통로 회사'); if(rn){ const p=(parties||[]).find(q=>scNorm(q.name)===scNorm(rn)); if(p) x.route=p.party_id; else x.routeName=rn; }
    const ind=get('업종'); if(ind){ const c=(inds||[]).find(q=>scNorm(q.name)===scNorm(ind)); if(c) x.industry=c.id; else errors.push(`${no}: 등록되지 않은 업종입니다(${ind})`); }
    const pv=get('선투자'); if(pv){ if(/^(예|Y)$/i.test(pv)) x.pre='Y'; else if(/^(아니오|N)$/i.test(pv)) x.pre='N'; else errors.push(`${no}: 선투자는 예 또는 아니오로 적습니다(${pv})`); }
    out.push(x); });
  return {rows:out,errors};
}
// 저장할 줄만 고른다. edits: {번호:{route,routeName,industry,pre,check,ok}} → {rows:[DB 로 보낼 줄], waiting:확인 표시를 기다리는 건수}
function scClassifyRows(opps,edits){
  const rows=[]; let waiting=0;
  (opps||[]).forEach(o=>{ const e=(edits||{})[o.pipeline_id]; if(!e) return;
    const ch={}; if(e.routeName) ch.route_name=e.routeName; else if(String(e.route||'')!==String(o.route_party_id||'')) ch.route_party_id=e.route||'';
    if(String(e.industry||'')!==String(o.industry||'')) ch.industry=e.industry||''; if(String(e.pre||'')!==String(o.is_preinvest||'')) ch.is_preinvest=e.pre||'';
    if(!Object.keys(ch).length) return; if(e.check&&!e.ok){ waiting++; return; }
    rows.push(Object.assign({pipeline_id:o.pipeline_id,expected:o.updated_at||''},ch)); });
  return {rows,waiting};
}
// 수주 기준 입력값 → {ok, vals, msg}. 금액은 쉼표를 뺀 원, 이익 기준은 %.
function scStdCheck(v){
  const vals={}; for(const [k,,label] of STD_KEYS){ const t=String(v[k]??'').replace(/,/g,'').trim();
    if(k==='preinvest_limit'&&t===''){ vals[k]=''; continue; }
    if(k.startsWith('margin')){ if(!/^\d{1,2}(\.\d)?$/.test(t)) return {ok:false,key:k,msg:`${label}은 0 ~ 99.9 사이의 숫자로 입력해 주세요.`}; }
    else if(!/^\d{1,12}$/.test(t)) return {ok:false,key:k,msg:`${label}은 0 이상의 숫자(원)로 입력해 주세요.`};
    vals[k]=t; }
  if(Number(vals.band_consulting)<=Number(vals.band_finance)) return {ok:false,key:'band_consulting',msg:'컨설팅펌 단가대의 시작 금액은 금융 단가대보다 커야 합니다.'};
  return {ok:true,vals};
}

// ── ② 목록 조회 ─────────────────────────────────────────────────────
const SC={parties:[],inds:[],ok:false,why:''};
async function scLoad(){
  try{
    const [ps,codes]=await Promise.all([dbRpc('sales_party_list',{}),dbHrCodes(true)]);
    SC.parties=(ps||[]).map(p=>({party_id:String(p.party_id),name:String(p.name??''),roles:partyRolesNew(p.roles),rate_band:String(p.rate_band??''),is_active:String(p.is_active??'Y')}));
    SC.inds=scIndustries(codes); SC.ok=true; SC.why='';
  }catch(e){ SC.ok=false; SC.why='거래처와 업종 목록을 읽지 못했습니다. '+dbErrText(e); }
  return SC.ok;
}

// ── ③ 선택 칸 ───────────────────────────────────────────────────────
const SC_NEW='__new__';
function scRouteOptions(cur,curName){
  const g=scRouteGroups(SC.parties,cur), opt=p=>`<option value="${scEsc(p.party_id)}"${p.party_id===cur?' selected':''}>${scEsc(p.name)}${p.is_active==='N'?' (숨김)':''}</option>`;
  const miss=cur&&!SC.parties.some(p=>p.party_id===cur)?`<option value="${scEsc(cur)}" selected>${scEsc(cur)}</option>`:'';
  return `<option value="">미확인</option>${miss}${curName?`<option value="name:${scEsc(curName)}" selected>${scEsc(curName)} (저장할 때 등록)</option>`:''}${g.route.length?`<optgroup label="통로 회사">${g.route.map(opt).join('')}</optgroup>`:''}${g.other.length?`<optgroup label="그 밖의 거래처">${g.other.map(opt).join('')}</optgroup>`:''}<option value="${SC_NEW}">+ 새로 등록…</option>`;
}
function scIndOptions(cur){
  const use=SC.inds.filter(i=>i.active||i.id===cur), miss=cur&&!SC.inds.some(i=>i.id===cur)?`<option value="${scEsc(cur)}" selected>${scEsc(cur)}</option>`:'';
  const secs=ST.SECTORS.concat(['']), groups=secs.map(s=>{ const l=use.filter(i=>(ST.SECTORS.includes(i.sector)?i.sector:'')===s); return l.length?`<optgroup label="${s||'분야 미지정'}">${l.map(i=>`<option value="${scEsc(i.id)}"${i.id===cur?' selected':''}>${scEsc(i.name)}</option>`).join('')}</optgroup>`:''; }).join('');
  return `<option value="">미확인</option>${miss}${groups}<option value="${SC_NEW}">+ 새로 등록…</option>`;
}
const scPreOptions=cur=>['','N','Y'].map(v=>`<option value="${v}"${v===(cur||'')?' selected':''}>${SC_PRE[v]}</option>`).join('');
// 작은 등록 창(통로 회사 · 업종). 반환: 등록했거나 이미 있던 항목, 취소면 null
function scQuick(kind){
  const isR=kind==='route', opts=isR?['',...ST.RATE_BANDS]:ST.SECTORS;
  return new Promise(resolve=>{
    const ov=document.createElement('div'); ov.className='modal-overlay open sc-quick'; ov.style.zIndex='400'; ov.setAttribute('role','dialog'); ov.setAttribute('aria-modal','true');
    ov.innerHTML=`<div class="modal"><div class="modal-title"><span>${isR?'통로 회사 새로 등록':'업종 새로 등록'}</span><button type="button" data-sq="cancel" aria-label="닫기" style="background:none;border:none;font-size:20px;cursor:pointer;color:var(--text3)">✕</button></div>
      <div class="sc-help" style="margin-bottom:12px">등록하면 바로 선택됩니다. ${isR?'같은 이름의 거래처가 있으면 그 거래처를 선택합니다. 담당자와 연락처는 거래처 관리에서 보완합니다.':'같은 이름의 업종이 있으면 그 업종을 선택합니다. 이름과 분야는 설정 화면의 코드 관리에서 변경합니다.'}</div>
      <div class="form-row"><div class="form-group"><label class="form-label" for="sqName">${isR?'거래처 이름':'업종 이름'} <span class="req">*</span></label><input class="form-input" id="sqName" maxlength="100" autocomplete="off"></div>
      <div class="form-group"><label class="form-label" for="sqSel">${isR?'단가대':'분야'}${isR?'':' <span class="req">*</span>'}</label><select class="form-input" id="sqSel">${isR?'':'<option value="">선택</option>'}${opts.map(o=>`<option value="${scEsc(o)}">${scEsc(o||'미지정')}</option>`).join('')}</select></div></div>
      <div class="pl-err" id="sqErr" style="display:none" role="alert"></div>
      <div class="btn-row"><button type="button" class="btn btn-secondary" data-sq="cancel">취소</button><button type="button" class="btn btn-primary" data-sq="save">등록</button></div></div>`;
    document.body.appendChild(ov);
    const q=s=>ov.querySelector(s), err=t=>{ q('#sqErr').textContent=t; q('#sqErr').style.display=t?'block':'none'; }, done=v=>{ document.removeEventListener('keydown',onKey,true); ov.remove(); resolve(v); };
    const save=async()=>{
      const name=q('#sqName').value.trim(), val=q('#sqSel').value; err('');
      if(!name) return err((isR?'거래처 이름':'업종 이름')+'을 입력해 주세요.'); if(!isR&&!val) return err('분야를 선택해 주세요.');
      const b=q('[data-sq="save"]'); b.disabled=true; b.textContent='등록 중…';
      try{
        const d=isR?await dbRpc('sales_route_add',{p_name:name,p_band:val||null}):await dbRpc('industry_add',{p_name:name,p_sector:val});
        if(d.existed&&String(d.is_active||'Y')==='N'){ b.disabled=false; b.textContent='등록'; return err(isR?`숨긴 거래처에 같은 이름(${d.name})이 있습니다. 거래처 관리에서 숨김을 해제해 주세요.`:`사용 중지된 업종에 같은 이름(${d.name})이 있습니다. 설정 화면에서 다시 사용으로 변경해 주세요.`); }
        if(isR){ if(!SC.parties.some(p=>p.party_id===d.party_id)) SC.parties.push({party_id:d.party_id,name:d.name,roles:partyRolesNew(d.roles),rate_band:d.rate_band||'',is_active:'Y'}); }
        else if(!SC.inds.some(i=>i.id===d.code_id)) SC.inds.push({id:d.code_id,name:d.name,sector:d.sector||'',active:true});
        toast(d.existed?`이미 등록된 ‘${d.name}’을(를) 선택했습니다`:`✓ ‘${d.name}’을(를) 등록했습니다`); done(isR?d.party_id:d.code_id);
      }catch(e){ b.disabled=false; b.textContent='등록'; err(dbErrText(e)); }
    };
    const onKey=ev=>{ if(ev.key==='Escape'){ ev.stopPropagation(); done(null); } }; document.addEventListener('keydown',onKey,true);
    ov.addEventListener('click',ev=>{ const b=ev.target.closest('[data-sq]'); if(b) b.dataset.sq==='save'?save():done(null); });
    ov.addEventListener('keydown',ev=>{ if(ev.key==='Enter'&&ev.target.id==='sqName'){ ev.preventDefault(); save(); } });
    q('#sqName').focus();
  });
}

// ── ④ 분류 한 번에 채우기(사업기회 화면) ───────────────────────────────
// 모든 사업기회의 세 칸을 한 표에서 확인하고 한 번에 저장한다. 초안 파일(CSV)은 비어 있는 칸만 채우며, 「확인 필요」 줄은 확인 표시를 해야 저장된다.
const BF={edits:{},why:{},onlyMissing:false,msgs:[]};
function bfStart(){ BF.edits={}; BF.why={}; BF.msgs=[]; BF.stale=false; opps.forEach(o=>{ BF.edits[o.pipeline_id]={route:o.route_party_id||'',routeName:'',industry:o.industry||'',pre:o.is_preinvest||'',check:false,ok:false}; }); }
async function bfOpen(){
  if(plReadOnly()) return;
  await scLoad(); if(!SC.ok){ toast(SC.why,true); return; }
  bfStart(); BF.onlyMissing=false; document.getElementById('bfErr').style.display='none'; document.getElementById('bfOnly').checked=false; bfRender(); document.getElementById('bulkModal').classList.add('open');
}
function bfClose(){
  if(scClassifyRows(opps,BF.edits).rows.length&&!confirm('저장하지 않은 내용이 있습니다. 창을 닫을까요?')) return;
  document.getElementById('bulkModal').classList.remove('open');
}
function bfRender(){
  const list=opps.filter(o=>!BF.onlyMissing||scMissing(o).length);
  document.getElementById('bfBody').innerHTML=list.map(o=>{ const e=BF.edits[o.pipeline_id], id=scEsc(o.pipeline_id);
    return `<tr data-bf="${id}"><td class="c">${id}<div class="sc-help">${scEsc(o.status)}</div></td><td><b>${scEsc(o.opportunity)}</b><div class="sc-help">계약 창구 ${scEsc(o.client||'미정')}${o.end_client?' · 최종 고객 '+scEsc(o.end_client):''}</div>${BF.why[o.pipeline_id]?`<div class="sc-why">${scEsc(BF.why[o.pipeline_id])}</div>`:''}</td>
      <td><select class="form-input sc-sel" data-k="route" aria-label="통로 회사">${scRouteOptions(e.route,e.routeName)}</select></td>
      <td><select class="form-input sc-sel" data-k="industry" aria-label="업종">${scIndOptions(e.industry)}</select></td>
      <td><select class="form-input sc-sel" data-k="pre" aria-label="선투자">${scPreOptions(e.pre)}</select></td>
      <td class="c">${e.check?`<label class="sc-chk"><input type="checkbox" data-k="ok"${e.ok?' checked':''}> 확인함</label>`:''}</td></tr>`; }).join('')||'<tr><td colspan="6" class="c" style="padding:20px;color:var(--text3)">빈 칸이 있는 사업기회가 없습니다</td></tr>';
  document.getElementById('bfMsgs').innerHTML=BF.msgs.map(m=>`<div>${scEsc(m)}</div>`).join(''); bfState();
}
function bfState(){
  const r=scClassifyRows(opps,BF.edits), btn=document.getElementById('bfSave'), why=document.getElementById('bfWhy');
  document.querySelectorAll('#bfBody tr[data-bf]').forEach(tr=>{ const o=opps.find(x=>x.pipeline_id===tr.dataset.bf), e=BF.edits[tr.dataset.bf], one=scClassifyRows([o],{[o.pipeline_id]:e}); tr.classList.toggle('chg',!!one.rows.length); tr.classList.toggle('wait',!!one.waiting); });
  btn.disabled=!r.rows.length||!!BF.stale; btn.textContent=r.rows.length?`${r.rows.length}건 저장`:'저장';
  why.textContent=BF.stale?'다시 불러온 뒤 저장할 수 있습니다.':!r.rows.length&&!r.waiting?'변경된 내용이 없습니다.':r.waiting?`확인 표시가 없는 ${r.waiting}건은 저장하지 않습니다. 내용을 확인한 뒤 「확인함」을 선택해 주세요.`:'';
}
document.addEventListener('change',async ev=>{
  const t=ev.target, tr=t.closest&&t.closest('#bfBody tr[data-bf]'); if(!tr||!t.dataset.k) return;
  const e=BF.edits[tr.dataset.bf], k=t.dataset.k;
  if(k==='ok'){ e.ok=t.checked; bfState(); return; }
  if(t.value===SC_NEW){ const id=await scQuick(k==='route'?'route':'industry'); if(id){ e[k]=id; if(k==='route') e.routeName=''; if(e.check) e.ok=true; } bfRender(); return; }
  if(k==='route'){ if(t.value.startsWith('name:')){ e.route=''; e.routeName=t.value.slice(5); } else{ e.route=t.value; e.routeName=''; } } else e[k]=t.value;
  if(e.check){ e.ok=true; const c=tr.querySelector('[data-k="ok"]'); if(c) c.checked=true; }   // 직접 고른 줄은 확인한 것으로 본다
  bfState();
});
async function bfFile(input){
  const f=input.files&&input.files[0]; input.value=''; if(!f) return;
  let text; try{ text=await f.text(); }catch(e){ toast('파일을 읽지 못했습니다',true); return; }
  const d=scReadDraft(text,opps,SC.parties,SC.inds); let n=0, keep=0;
  d.rows.forEach(x=>{ const o=opps.find(p=>p.pipeline_id===x.id), e=BF.edits[x.id]; let hit=false;   // 이미 저장된 값은 바꾸지 않는다
    if(x.route||x.routeName){ if(!o.route_party_id){ e.route=x.route; e.routeName=x.routeName; hit=true; } else keep++; }
    if(x.industry){ if(!o.industry){ e.industry=x.industry; hit=true; } else keep++; }
    if(x.pre){ if(!o.is_preinvest){ e.pre=x.pre; hit=true; } else keep++; }
    if(hit){ n++; e.check=x.check; e.ok=false; } BF.why[x.id]=x.why; });
  const names=[...new Set(d.rows.filter(x=>x.routeName).map(x=>x.routeName))];
  BF.msgs=[`초안 ${d.rows.length}건을 불러와 ${n}건의 빈 칸을 채웠습니다. 아직 저장되지 않았습니다.`].concat(keep?[`이미 저장된 값 ${keep}칸은 바꾸지 않았습니다.`]:[],names.length?[`거래처에 없는 통로 회사 ${names.length}곳은 저장할 때 함께 등록합니다: ${names.join(', ')}`]:[],d.errors);
  bfRender();
}
async function bfSave(){
  const r=scClassifyRows(opps,BF.edits), btn=document.getElementById('bfSave'), err=document.getElementById('bfErr'); if(!r.rows.length||btn.disabled) return;
  err.style.display='none'; btn.disabled=true; btn.textContent='저장 중…';
  try{
    const d=await dbRpc('sales_classify_save',{p_rows:r.rows});
    toast(`✓ ${d.saved}건을 저장했습니다${d.new_parties?` · 거래처 ${d.new_parties}곳 등록`:''}`); const left=Object.fromEntries(Object.entries(BF.edits).filter(([id,e])=>e.check&&!e.ok)), why={...BF.why};
    await loadOpps(); await scLoad(); bfStart(); BF.why=why; Object.assign(BF.edits,left);
    if(Object.keys(left).length){ BF.msgs=[`저장했습니다. 확인을 기다리는 ${Object.keys(left).length}건이 남아 있습니다.`]; bfRender(); } else document.getElementById('bulkModal').classList.remove('open');
  }catch(e){
    const c=e.kind==='conflict'; BF.stale=c; err.innerHTML=scEsc(dbErrText(e))+(c?'<br><button type="button" class="btn btn-secondary" id="bfReload" onclick="bfReload()">다시 불러오기</button>':''); err.style.display='block'; bfState();
  }
}
// 다른 사용자가 먼저 저장한 뒤: 최신 내용을 읽고, 그 사이 바뀌지 않은 사업기회에 입력하던 값은 그대로 둔다
async function bfReload(){
  const old=Object.fromEntries(opps.map(o=>[o.pipeline_id,o.updated_at])), ed=BF.edits, why=BF.why; await loadOpps(); await scLoad(); BF.stale=false; bfStart(); BF.why=why; let lost=0;
  opps.forEach(o=>{ if(!ed[o.pipeline_id]) return; if(old[o.pipeline_id]===o.updated_at) BF.edits[o.pipeline_id]=ed[o.pipeline_id]; else lost++; });
  BF.msgs=[`최신 내용을 불러왔습니다.${lost?` 다른 사용자가 저장한 ${lost}건은 저장된 내용으로 표시합니다.`:''}`]; document.getElementById('bfErr').style.display='none'; bfRender();
}

// ── ⑤ 설정 화면 「수주 기준」 카드 ────────────────────────────────────
const SD={cur:null};
const sdEl=k=>document.getElementById('std_'+k);
function sdVals(){ return Object.fromEntries(STD_KEYS.map(([k])=>[k,sdEl(k).value])); }
function sdState(msg,bad){
  const btn=document.getElementById('stdSave'), why=document.getElementById('stdWhy'); if(!SD.cur){ btn.disabled=true; why.textContent=msg||''; return; }
  const c=scStdCheck(sdVals()), same=c.ok&&STD_KEYS.every(([k])=>String(SD.cur[k]??'')===c.vals[k]);
  btn.disabled=!c.ok||same; why.textContent=msg||(!c.ok?c.msg:same?'변경된 내용이 없습니다.':''); why.style.color=(bad||!c.ok)?'#B91C1C':'';
  const p=document.getElementById('stdPreview'); if(p) p.textContent=c.ok?`월 단가 ${Number(c.vals.band_consulting).toLocaleString('ko-KR')}원 이상은 컨설팅펌, ${Number(c.vals.band_finance).toLocaleString('ko-KR')}원 이상은 금융, 그보다 낮으면 공공 단가대입니다.`:'';
}
async function sdLoad(){
  if(!document.getElementById('stdCard')) return;
  try{
    await authSbReady(); const r=await sb().from('app_setting').select('setting_key,setting_value').in('setting_key',STD_KEYS.map(([k])=>'std.'+k)); if(r.error) throw r.error;
    const m=Object.fromEntries((r.data||[]).map(x=>[x.setting_key.slice(4),String(x.setting_value??'')]));
    if(STD_KEYS.some(([k])=>m[k]===undefined)){ SD.cur=null; return sdState('배포 안내서의 SQL(db/014)을 실행한 뒤 이용할 수 있습니다.',true); }
    SD.cur=m; STD_KEYS.forEach(([k])=>{ sdEl(k).value=/^(band|preinvest)/.test(k)&&m[k]!==''?Number(m[k]).toLocaleString('ko-KR'):m[k]; sdEl(k).disabled=false; }); sdState();
  }catch(e){ SD.cur=null; sdState('수주 기준을 읽지 못했습니다. '+dbErrText(e),true); }
}
function sdInput(el){ if(/^std_(band|preinvest)/.test(el.id)){ const n=el.value.replace(/[^\d]/g,''); el.value=n?Number(n).toLocaleString('ko-KR'):''; } sdState(); }
async function sdSave(){
  const c=scStdCheck(sdVals()), btn=document.getElementById('stdSave'); if(!c.ok||btn.disabled) return; btn.disabled=true; btn.textContent='저장 중…';
  try{ SD.cur=await dbRpc('std_save',{p:c.vals}); toast('✓ 수주 기준을 저장했습니다'); btn.textContent='수주 기준 저장'; sdState(); }
  catch(e){ btn.textContent='수주 기준 저장'; sdState(dbErrText(e),true); btn.disabled=false; }
}
if(typeof module!=='undefined'&&module.exports) module.exports={scNorm,scIndustries,scSectorOf,scIndText,scPartyName,scRouteGroups,scMissing,scCsv,scReadDraft,scClassifyRows,scStdCheck,SC_PRE};
