// HFC assign.js v5.8.0 — 투입 인력: 견적의 인건비 행과 투입 기록(hr_assignment)을 맞추는 계산과 확인 창
// 근거: 경영관리시스템 활용·개선 설계안 v0.1 §4 Phase 3 (승인 2027-01-02), DB 변경 022(db/019)
// 정한 것: ① 기록은 사람이 확인하고 저장한다. 화면은 견적에서 기간 · 직무 · 상태를 채워 제안만 한다.
//   ② 견적의 이름에서 괄호와 직무를 뺀 것을 같은 사람의 기준으로 본다. 이어지는 기간(다음 행이 7일 안에 시작)은 한 기록으로 합친다.
//   ③ 사람 이름이 아닌 행(역할만 적은 행, 대표 직접 수행 등)은 제안하지 않는다. 필요하면 직접 선택해 기록한다.
//   ④ 인력 목록에 같은 이름이 없으면 이름만 등록하고, 한 명이면 그 사람, 둘 이상이면 사람이 고른다.
//   ⑤ 사업이 포기 · 실주 · 기회로 바뀌면 시작 전 기록은 취소, 이미 시작한 기록은 종료를 제안한다. 모든 기록은 사업의 상태와 관계없이 같은 창에서 고치거나 지울 수 있다.
// 쓰는 방법: asOpen([프로젝트 번호…] 또는 null(진행 중인 사업 모두), {note, after(저장했는가)}) · asBoard(ids) · asPlan(프로젝트, 인력, 오늘)
// 의존: db.js(dbRpc · dbErrText · dbHrCodes), common.js(toast · kstToday), perm.js. 삭제와 되살리기는 db/017 · 019 의 함수를 직접 부른다(사업관리 화면에는 인력 화면의 공통 창이 없다)

// ── 계산(화면과 조회 없음) ─────────────────────────────────────────────────────
const AS_DEAD=['기회','포기','실주'], AS_GAP=7;
const asDay=(d,n)=>{ const [y,m,x]=String(d).split('-').map(Number); return new Date(Date.UTC(y,m-1,x+n)).toISOString().slice(0,10); };
const asNorm=s=>String(s??'').replace(/\s/g,'').toLowerCase();
const AS_WORD=/(대표|직접|미정|미상|추후|예정|인력|개발|설계|기획|디자인|디자이너|퍼블|엔지니어|담당|외주|지원|용역|수행|테스트|테스터|운영|컨설|분석|관리|품질|데이터|아키텍|모델러|보안|사업|투입|공통|급여|단장|팀장|초급|중급|고급|특급)/;
// 견적의 이름 → {name 괄호 · 직무를 뺀 이름, person 사람 이름으로 보이는가}
function asBase(raw){
  const t=String(raw??'').replace(/[(（\[][^)）\]]*[)）\]]?/g,' ').trim(), first=t.split(/[\s,/·]+/)[0]||'';
  const person=/^[가-힣]{2,4}$/.test(first)&&!AS_WORD.test(first);
  return {name:person?first:(t||String(raw??'').trim()),person};
}
// 인건비 행 → 사람별 투입 구간 [{key,name,raw:[견적에 적힌 이름],person,start,end,role}]
function asSegs(est){
  const g=new Map();
  (est||[]).forEach(e=>{ const b=asBase(e.name), k=asNorm(b.name); if(!k) return; if(!g.has(k)) g.set(k,[]); g.get(k).push({key:k,name:b.name,person:b.person,raw:[String(e.name||'').trim()],start:String(e.start||'').slice(0,10),end:String(e.end||'').slice(0,10),role:e.role_code||''}); });
  const out=[];
  g.forEach(L=>{ L.sort((a,b)=>a.start.localeCompare(b.start)||a.end.localeCompare(b.end)); let cur=null;
    L.forEach(x=>{ if(cur&&x.start&&cur.end&&x.start<=asDay(cur.end,AS_GAP)){ if(x.end>cur.end) cur.end=x.end; cur.role=x.role||cur.role; x.raw.forEach(r=>{ if(!cur.raw.includes(r)) cur.raw.push(r); }); } else { cur={...x}; out.push(cur); } }); });
  return out;
}
// 이미 적은 기간(월만 있으면 월의 처음과 끝)
const asFull=(v,last)=>{ const s=String(v||''); if(s.length!==7) return s.slice(0,10); if(!last) return s+'-01'; const [y,m]=s.split('-').map(Number); return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10); };
// 견적과 사업 상태에서 나오는 값
function asWant(seg,status,today){
  let end=seg.end; if(status==='종료'&&end>today) end=seg.start>today?seg.start:today;
  return {start:seg.start,end,status:status==='종료'||(end&&end<today)?'종료':'진행',role:seg.role};
}
// 한 프로젝트의 제안. persons: assign_persons 결과. 반환 [{kind:'new'|'same'|'diff'|'gone', on 기본 선택, seg, rec, v:{start,end,role,confidence,status,pick}, why:[바뀌는 내용], matches}]
// pick: '' = 사람이 골라야 함, 'new' = 이름만 등록, 그 밖 = 인력 번호
// promote: 방금 수주 · 계약으로 전환했는가 — 예정 기록을 확정으로 바꾸기를 제안한다. 전환한 뒤에는 시작한 기록만 제안한다(아직 정해지지 않은 사람을 예정으로 둘 수 있게)
function asPlan(p,persons,today,promote){
  const dead=AS_DEAD.includes(p.status), out=[], used=new Set(), segs=dead?[]:asSegs(p.est), recs=(p.recs||[]).slice();
  const keyOf=r=>asNorm(r.est_name)||asNorm(asBase(r.person_name).name), cf=['수주','계약','종료'].includes(p.status)?'확정':'예정';
  const over=(r,s)=>asFull(r.start)<=(s.end||'9999')&&(asFull(r.end,true)||'9999')>=s.start;
  segs.forEach(seg=>{
    const w=asWant(seg,p.status,today), mine=recs.filter(r=>!used.has(r.assign_id)&&keyOf(r)===seg.key), same=segs.filter(s=>s.key===seg.key).length;
    const rec=mine.find(r=>r.status!=='취소'&&over(r,seg))||(same===1?mine.find(r=>r.status!=='취소'):null)||mine.find(r=>r.status==='취소');
    const matches=(persons||[]).filter(x=>(x.hits||[]).includes(seg.key));
    if(!rec){
      const pk=(p.picked||[]).find(x=>asNorm(x.name)===seg.key);
      out.push({kind:'new',on:seg.person,seg,rec:null,matches,via:pk?pk.via_party_id:'',why:[],v:{start:w.start,end:w.end,role:w.role,confidence:cf,status:w.status,pick:pk?pk.person_id:matches.length===1?matches[0].person_id:matches.length?'':'new'}});
      return;
    }
    used.add(rec.assign_id);
    const v={start:w.start,end:w.end,role:w.role||rec.role_code||'',confidence:cf==='확정'&&(promote||p.status==='종료'||w.start<=today)?'확정':rec.confidence||cf,status:w.status,pick:rec.person_id}, why=[], rs=asFull(rec.start), re=asFull(rec.end,true);
    if(rs!==v.start||re!==v.end) why.push(`기간 ${rs||'미정'} ~ ${re||'미정'} → ${v.start} ~ ${v.end}`);
    if((rec.role_code||'')!==v.role) why.push('직무');
    if(rec.confidence!==v.confidence) why.push(`${rec.confidence||'미정'} → ${v.confidence}`);
    if(rec.status!==v.status) why.push(`${rec.status} → ${v.status}`);
    // 사람이 먼저 종료한 기록은 견적이 아직 길어도 되돌리자고 하지 않는다(선택은 꺼 둔다)
    const early=rec.status==='종료'&&v.status==='진행'&&re<v.end&&re<=today;
    out.push({kind:why.length?'diff':'same',on:why.length>0&&!early,seg,rec,matches,why:early?[`견적은 ${v.end}까지입니다`]:why,v:why.length?v:{...v,start:rs,end:re},early});
  });
  recs.filter(r=>!used.has(r.assign_id)).forEach(r=>{
    const rs=asFull(r.start), re=asFull(r.end,true), base={start:rs,end:re,role:r.role_code||'',confidence:r.confidence||'확정',status:r.status,pick:r.person_id};
    const manual=!asNorm(r.est_name)&&!dead&&p.status!=='종료';   // 후보 상세에서 직접 적은 기록은 견적에 없어도 그대로 둔다
    if(r.status!=='진행'||manual){ out.push({kind:'same',on:false,seg:null,rec:r,matches:[],why:[],v:base}); return; }
    const before=rs>today||(rs===''&&dead), v=before?{...base,status:'취소'}:{...base,status:'종료',end:re&&re<today?re:today};
    out.push({kind:'gone',on:true,seg:null,rec:r,matches:[],why:[dead?`사업 상태가 「${p.status}」입니다`:p.status==='종료'&&!(p.est||[]).length?'종료된 사업입니다':'견적에 없는 인력입니다',before?'시작 전이므로 취소':`마지막 근무일을 확인해 종료`],v});
  });
  return out;
}
const asTodo=rows=>rows.filter(r=>r.on);
// 프로젝트 화면의 목록: 지금 투입 중이거나 예정인 기록 [{project, rec, free 다음 가용일, late 마지막 근무일이 지남}] (마지막 근무일 순)
function asNow(board,today){
  const L=[]; (board||[]).forEach(p=>(p.recs||[]).forEach(r=>{ if(r.status!=='진행') return; const e=asFull(r.end,true); L.push({project:p,rec:r,end:e,free:e?asDay(e,1):'',late:!!e&&e<today}); }));
  return L.sort((a,b)=>(a.end||'9999').localeCompare(b.end||'9999')||String(a.rec.person_name).localeCompare(String(b.rec.person_name),'ko'));
}
// 저장할 작업. rows: 선택한 줄(asPlan 결과에 화면 값이 들어간 것). 반환 {ops, err:[{i,msg}]}
function asOps(list){
  const ops=[], err=[];
  list.forEach(({p,r,i})=>{ const v=r.v, nm=r.seg?r.seg.name:r.rec.person_name;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(v.start||'')||!/^\d{4}-\d{2}-\d{2}$/.test(v.end||'')) return err.push({i,msg:'투입 시작일과 마지막 근무일을 입력해 주세요.'});
    if(v.end<v.start) return err.push({i,msg:'마지막 근무일이 시작일보다 빠릅니다.'});
    if(!v.pick) return err.push({i,msg:'같은 이름의 인력이 여러 명입니다. 누구인지 선택해 주세요.'});
    const who=v.pick==='new'?{new_name:String(v.newName||nm).trim(),...(r.matches.length?{dup_ok:true}:{})}:{person_id:v.pick}; if(v.pick==='new'&&!who.new_name) return err.push({i,msg:'이름을 입력해 주세요.'});
    const c={role_code:v.role||'',start:v.start,end:v.end,confidence:v.confidence,status:v.status};
    if(!r.rec) ops.push({op:'new',project_id:p.project_id,est_name:r.seg.name,via_party_id:r.via||'',...who,...c});
    else ops.push({op:'upd',assign_id:r.rec.assign_id,base:r.rec.updated_at||'',...(v.pick===r.rec.person_id?{}:who),...(r.seg?{est_name:r.seg.name}:{}),...c});
  });
  return {ops,err};
}

// ── 화면 ─────────────────────────────────────────────────────────────────────
const asEsc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const asErr=e=>/Could not find the function|PGRST202/.test(String(e&&e.msg||e))?'투입 기록의 DB 준비가 끝나지 않았습니다. 안내서의 DB 준비(019_assignment.sql)를 먼저 실행해 주세요.':e&&['etc','conflict','gone'].includes(e.kind)?e.msg:dbErrText(e);
const asCanEdit=()=>permGroupLevel('pipeline')==='E'||permFin()==='E'||permGroupLevel('candidate')==='E';
const asCanTrash=()=>permGroupLevel('candidate')==='E';   // 삭제와 되살리기는 인력 수정 권한(db/017 hr_trash_can)
async function asBoard(ids){
  const b=await dbRpc('assign_board',{p_ids:ids||null})||[];
  const names=[...new Set(b.flatMap(p=>AS_DEAD.includes(p.status)?[]:asSegs(p.est).map(s=>s.name)))];
  const persons=names.length?await dbRpc('assign_persons',{p_names:names,p_q:null})||[]:[];
  return {board:b,persons};
}
function asCss(){
  if(document.getElementById('asCss')) return; const s=document.createElement('style'); s.id='asCss';
  s.textContent=`.as-ov{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:1500;display:flex;align-items:center;justify-content:center;padding:12px}
.as-box{background:var(--surface,#fff);border-radius:12px;width:100%;max-width:860px;max-height:92vh;display:flex;flex-direction:column;box-shadow:0 10px 40px rgba(0,0,0,.25)}
.as-head{padding:16px 18px 10px;border-bottom:1px solid var(--border)}.as-head b{font-size:15px}.as-body{padding:4px 18px 12px;overflow:auto;flex:1}.as-foot{padding:12px 18px;border-top:1px solid var(--border);display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.as-help{font-size:12px;color:var(--text2);line-height:1.6;margin-top:4px}.as-prj{font-size:13px;font-weight:600;margin:14px 0 6px}.as-prj span{font-weight:400;color:var(--text3);font-size:12px}
.as-row{border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:8px}.as-row.on{border-color:var(--blue)}.as-row.bad{border-color:var(--red)}
.as-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.as-top label{display:flex;gap:8px;align-items:center;font-size:13px;font-weight:600;cursor:pointer;word-break:break-all}.as-top .r{margin-left:auto;display:flex;gap:6px}
.as-tag{font-size:11px;padding:2px 8px;border-radius:10px;background:var(--surface2,#F1F5F9);color:var(--text2);white-space:nowrap}.as-tag.new{background:#EFF6FF;color:#1D4ED8}.as-tag.diff{background:#FFF7ED;color:#C2410C}.as-tag.ok{background:#ECFDF5;color:#047857}
.as-why{font-size:12px;color:var(--text2);margin-top:4px;word-break:break-all}.as-f{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr) 130px 130px 84px 84px;gap:8px;margin-top:8px;align-items:end}
.as-f>div>span{display:block;font-size:11px;color:var(--text3);margin-bottom:3px}.as-f input,.as-f select,.as-find input{width:100%;box-sizing:border-box;padding:7px 8px;border:1px solid var(--border);border-radius:8px;font-size:12px;background:var(--surface,#fff);color:var(--text);font-family:inherit;min-width:0}
.as-f input:disabled,.as-f select:disabled{background:var(--surface2,#F8FAFC);color:var(--text3)}.as-find{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;align-items:center}.as-find input{width:180px}
.as-b{padding:8px 14px;border-radius:8px;font-size:13px;border:1px solid var(--border);background:var(--surface,#fff);color:var(--text2);cursor:pointer;font-family:inherit}.as-b.p{background:var(--blue);color:#fff;border-color:var(--blue)}.as-b.s{padding:5px 10px;font-size:12px}.as-b:disabled{opacity:.5;cursor:default}
.as-msg{font-size:12px;color:var(--red);line-height:1.5}.as-msg:empty{display:none}.as-note{font-size:12px;padding:8px 10px;border-radius:8px;background:#FFFBEB;color:#92400E;margin-top:8px;line-height:1.5}
@media(max-width:767px){.as-f{grid-template-columns:1fr 1fr}.as-f>div:first-child,.as-f>div:nth-child(2){grid-column:1/-1}.as-box{max-height:96vh}}`;
  document.head.appendChild(s);
}
const asRoleOpts=(roles,cur)=>`<option value="">미지정</option>`+roles.filter(r=>r.active||r.id===cur).map(r=>`<option value="${asEsc(r.id)}"${r.id===cur?' selected':''}>${asEsc(r.name)}</option>`).join('')+(cur&&!roles.some(r=>r.id===cur)?`<option value="${asEsc(cur)}" selected>${asEsc(cur)}</option>`:'');
const asPersonText=x=>[x.name,x.person_id,x.roles,x.name_only==='Y'?'이름만 등록':'',x.works?`투입 중: ${x.works}`:''].filter(Boolean).join(' · ');
function asPickOpts(r){
  const cur=r.v.pick, L=[...r.matches]; (r.found||[]).forEach(x=>{ if(!L.some(y=>y.person_id===x.person_id)) L.push(x); });
  if(r.rec&&!L.some(y=>y.person_id===r.rec.person_id)) L.unshift({person_id:r.rec.person_id,name:r.rec.person_name,name_only:r.rec.name_only==='Y'&&!r.rec.has_file?'Y':'N'});
  if(cur&&cur!=='new'&&!L.some(y=>y.person_id===cur)) L.unshift({person_id:cur,name:r.seg?r.seg.name:cur});
  const nm=r.seg?r.seg.name:r.rec.person_name;
  return (cur?'':'<option value="" selected>누구인지 선택</option>')+L.map(x=>`<option value="${asEsc(x.person_id)}"${x.person_id===cur?' selected':''}>${asEsc(asPersonText(x))}</option>`).join('')+`<option value="new"${cur==='new'?' selected':''}>${L.length?'다른 사람: ':''}「${asEsc(r.v.newName||nm)}」 이름만 등록</option><option value="find">인력 목록에서 찾기…</option>`;
}

// 확인 창. ids 가 비어 있으면 진행 중인 사업 모두
async function asOpen(ids,o={}){
  asCss(); document.querySelectorAll('.as-ov').forEach(x=>x.remove());
  const ov=document.createElement('div'); ov.className='as-ov'; ov.setAttribute('role','dialog'); ov.setAttribute('aria-modal','true'); ov.setAttribute('aria-label','투입 인력'); document.body.appendChild(ov);
  let rows=[], board=[], roles=[], bin=[], saved=false, stale=false, note=o.note||''; const edit=asCanEdit(), today=kstToday(), canDel=asCanTrash();
  const q=s=>ov.querySelector(s), msg=t=>{ const e=q('[data-as-msg]'); if(e) e.textContent=t||''; };
  let done; const closed=new Promise(r=>{ done=r; });
  const close=()=>{ document.removeEventListener('keydown',key,true); ov.remove(); done(saved); if(o.after) o.after(saved); };
  const key=ev=>{ if(ev.key==='Escape'){ ev.stopPropagation(); close(); } }; document.addEventListener('keydown',key,true);
  const frame=(body,foot)=>{ ov.innerHTML=`<div class="as-box"><div class="as-head"><b>투입 인력</b><div class="as-help">견적의 인력을 투입 기록으로 남깁니다. 기록하면 다음 가용일이 계산됩니다. 금액과 청구는 바뀌지 않습니다.</div>${note?`<div class="as-note" data-as-note>${asEsc(note)}</div>`:''}</div><div class="as-body">${body}</div><div class="as-foot">${foot}</div></div>`; };
  const closeB='<button type="button" class="as-b" data-as="close">닫기</button>';
  const TAG={new:['new','기록 없음'],diff:['diff','견적과 다름'],gone:['diff','정리 필요'],same:['ok','기록됨']};
  const line=(x,i)=>{ const r=x.r, v=r.v, dis=edit?'':' disabled', nm=r.seg?r.seg.raw.join(', '):r.rec.person_name, t=TAG[r.kind], F=(l,h)=>`<div><span>${l}</span>${h}</div>`, S=(k,L)=>`<select data-k="${k}" data-i="${i}" aria-label="${asEsc(nm)} ${k}"${dis}>${L.map(z=>`<option${z===v[k]?' selected':''}>${z}</option>`).join('')}</select>`;
    const tag=r.kind==='same'&&r.rec.status!=='진행'?['',r.rec.status]:r.kind==='same'&&r.rec.confidence==='예정'?['new','예정']:r.edited&&r.rec?['diff','고치는 중']:t;
    return `<div class="as-row${r.on?' on':''}${r.bad?' bad':''}" data-row="${i}"><div class="as-top"><label><input type="checkbox" data-on="${i}"${r.on?' checked':''}${dis}> ${asEsc(nm)}</label><span class="as-tag ${tag[0]}" data-tag>${tag[1]}</span>
      ${r.rec&&r.rec.name_only==='Y'&&!r.rec.has_file?'<span class="as-tag">이름만 등록</span>':''}${!r.rec&&!r.seg.person?'<span class="as-tag">사람 이름이 아닌 행</span>':''}
      ${r.rec&&canDel?`<span class="r"><button type="button" class="as-b s" data-as="del" data-i="${i}">기록 삭제</button></span>`:''}</div>
      ${r.why.length?`<div class="as-why">${r.why.map(asEsc).join(' · ')}</div>`:''}
      <div class="as-f">${F('인력',`<select data-k="pick" data-i="${i}" aria-label="${asEsc(nm)} 인력"${dis}>${asPickOpts(r)}</select>`)}${F('직무',`<select data-k="role" data-i="${i}" aria-label="${asEsc(nm)} 직무"${dis}>${asRoleOpts(roles,v.role)}</select>`)}
        ${F('시작일',`<input type="date" data-k="start" data-i="${i}" value="${asEsc(v.start)}" aria-label="${asEsc(nm)} 시작일"${dis}>`)}${F('마지막 근무일',`<input type="date" data-k="end" data-i="${i}" value="${asEsc(v.end)}" aria-label="${asEsc(nm)} 마지막 근무일"${dis}>`)}
        ${F('구분',S('confidence',v.confidence==='불확실'?['확정','예정','불확실']:['확정','예정']))}${F('상태',S('status',['진행','종료','취소']))}</div>
      ${r.find?`<div class="as-find"><input type="text" data-find="${i}" placeholder="이름 두 글자 이상" value="${asEsc(r.q||'')}" aria-label="인력 이름 찾기"><button type="button" class="as-b s" data-as="find" data-i="${i}">찾기</button><button type="button" class="as-b s" data-as="nofind" data-i="${i}">취소</button><span class="as-why" style="margin:0">${asEsc(r.findMsg||'')}</span></div>`:''}
      ${r.del?`<div class="as-note" data-as-del="${i}"><b>${asEsc(r.del.title)}</b> 기록을 삭제합니다.<br>함께 삭제: ${r.del.del.map(d=>asEsc(d.label+(d.names?' '+d.names:''))).join(', ')}<br>남는 것: ${r.del.keep.map(asEsc).join(', ')}<br>30일 동안 이 창의 아래쪽 「삭제한 기록」에서 되살릴 수 있습니다.<div style="display:flex;gap:6px;margin-top:6px"><button type="button" class="as-b s p" data-as="dodel" data-i="${i}">삭제</button><button type="button" class="as-b s" data-as="nodel" data-i="${i}">취소</button></div></div>`:''}
      <div class="as-msg" data-bad="${i}" role="alert">${asEsc(r.bad||'')}</div></div>`; };
  const binHtml=()=>bin.length?`<div class="as-prj" data-as-bin>삭제한 기록 <span>30일 동안 보관</span></div>`+bin.map(t=>`<div class="as-row" data-trash="${t.trash_id}"><div class="as-top"><span style="font-size:13px;word-break:break-all">${asEsc(t.title)}</span><span class="as-tag">${asEsc(t.until)}까지</span><span class="r"><button type="button" class="as-b s" data-as="back" data-id="${t.trash_id}">되살리기</button></span></div></div>`).join(''):'';
  const saveText=n=>n?`선택한 ${n}건 저장`:'저장할 내용 없음';
  // 값을 바꾼 줄만 고쳐 그린다 — 전부 다시 그리면 날짜를 입력하는 도중에 칸을 잃는다
  const mark=i=>{ const r=rows[i].r, el=ov.querySelector(`[data-row="${i}"]`); el.querySelector('[data-on]').checked=r.on; el.classList.toggle('on',r.on); el.classList.remove('bad'); el.querySelector('[data-bad]').textContent=''; const t=el.querySelector('[data-tag]'); if(r.rec&&r.edited){ t.className='as-tag diff'; t.textContent='고치는 중'; }
    const st=el.querySelector('[data-k="status"]'); if(st.value!==r.v.status) st.value=r.v.status; const b=q('[data-as="save"]'), n=rows.filter(x=>x.r.on).length; if(b){ b.disabled=!n||stale; b.textContent=saveText(n); } };
  const draw=()=>{ const top=q('.as-body')?q('.as-body').scrollTop:0, n=rows.filter(x=>x.r.on).length;
    const body=board.map(p=>{ const L=rows.filter(x=>x.p===p); return `<div class="as-prj" data-prj="${asEsc(p.project_id)}">${asEsc(p.name)} <span>${asEsc([p.client,p.status,`${p.start||''} ~ ${p.end||''}`].filter(Boolean).join(' · '))}</span></div>`+(L.length?L.map(x=>line(x,rows.indexOf(x))).join(''):'<div class="as-help" data-as-none>견적에 인건비 행이 없습니다. 견적을 먼저 저장하면 여기에 표시됩니다.</div>'); }).join('')||'<div class="as-help" style="padding:20px 0" data-as-none>진행 중인 사업이 없습니다.</div>';
    frame(body+binHtml(),`${edit?`<button type="button" class="as-b p" data-as="save"${n&&!stale?'':' disabled'}>${saveText(n)}</button>`:'<span class="as-help" style="margin:0">보기 권한 — 기록은 영업, 자금, 인력 담당에게 요청</span>'}${stale?'<button type="button" class="as-b" data-as="fresh">최신 내용 보기</button>':''}${closeB}<div class="as-msg" data-as-msg role="alert" style="flex-basis:100%"></div>`);
    if(q('.as-body')) q('.as-body').scrollTop=top; };
  const load=async()=>{
    frame('<div style="text-align:center;padding:30px 0"><span class="spinner"></span></div>',closeB);
    try{ const d=await asBoard(ids); try{ roles=(await dbHrCodes()||[]).filter(c=>c.category==='role').map(c=>({id:String(c.code_id),name:String(c.setting_key??''),active:String(c.is_active??'Y').toUpperCase()!=='N'})); }catch(e){ roles=[]; }
      board=d.board; rows=board.flatMap(p=>asPlan(p,d.persons,today,o.promote).map(r=>({p,r}))); if(!edit) rows.forEach(x=>{ x.r.on=false; });
      bin=[]; if(canDel) try{ bin=(await dbRpc('hr_trash_list',{p_request_id:null})||[]).filter(t=>t.kind==='투입 기록'&&!t.restored_at&&(!ids||!ids.length||board.some(p=>String(t.title).endsWith(' · '+p.name)))); }catch(e){}
      stale=false; draw();
    }catch(e){ frame(`<div class="as-msg" style="padding:16px 0" data-as-fail>${asEsc(asErr(e))}</div>`,closeB); }
  };
  const save=async b=>{
    const L=rows.map((x,i)=>({...x,i})).filter(x=>x.r.on), d=asOps(L); rows.forEach(x=>{ x.r.bad=''; }); d.err.forEach(e=>{ rows[e.i].r.bad=e.msg; });
    if(d.err.length){ draw(); msg(`${d.err.length}건에 확인할 내용이 있습니다.`); const f=q('.as-row.bad'); if(f&&f.scrollIntoView) f.scrollIntoView({block:'center'}); return; }
    b.disabled=true; b.textContent='저장 중…'; let r;
    try{ r=await dbRpc('assign_save',{p_rows:d.ops}); }catch(e){ if(e.kind==='conflict') stale=true; draw(); msg(asErr(e)+(stale?' 입력한 값은 그대로 두었습니다.':'')); return; }
    saved=true; note=''; toast(`✓ 투입 기록 ${[r.new?`새로 ${r.new}건`:'',r.upd?`고침 ${r.upd}건`:''].filter(Boolean).join(', ')} 저장${r.persons?` (이름만 등록 ${r.persons}명)`:''}`); await load();
  };
  ov.addEventListener('click',async ev=>{ const b=ev.target.closest('[data-as]'); if(!b||b.disabled) return; const a=b.dataset.as, x=rows[Number(b.dataset.i)];
    if(a==='close') close(); else if(a==='save') await save(b); else if(a==='fresh') await load();
    else if(a==='back'){ b.disabled=true; try{ await dbRpc('hr_trash_restore',{p_trash_id:Number(b.dataset.id)}); saved=true; toast('✓ 투입 기록을 되살렸습니다'); await load(); }catch(e){ b.disabled=false; msg(asErr(e)); } }
    else if(a==='del'){ b.disabled=true; try{ x.r.del=await dbRpc('hr_trash_preview',{p_kind:'투입 기록',p_id:x.r.rec.assign_id}); x.r.bad=x.r.del.block||''; if(x.r.bad) x.r.del=null; }catch(e){ x.r.bad=asErr(e); } draw(); }
    else if(a==='nodel'){ x.r.del=null; draw(); }
    else if(a==='dodel'){ b.disabled=true; try{ await dbRpc('hr_trash_delete',{p_kind:'투입 기록',p_id:x.r.rec.assign_id,p_seen:x.r.del.seen}); saved=true; toast('✓ 투입 기록을 삭제했습니다'); await load(); }catch(e){ x.r.del=null; x.r.bad=asErr(e); draw(); } }
    else if(a==='nofind'){ x.r.find=false; draw(); }
    else if(a==='find'){ const t=ov.querySelector(`[data-find="${b.dataset.i}"]`).value.trim(); x.r.q=t; if(t.replace(/\s/g,'').length<2){ x.r.findMsg='두 글자 이상 입력해 주세요.'; draw(); return; }
      try{ const L=await dbRpc('assign_persons',{p_names:null,p_q:t})||[]; x.r.found=L; x.r.findMsg=L.length?'':'찾은 인력이 없습니다.'; if(L.length){ x.r.find=false; x.r.v.pick=L.length===1?L[0].person_id:''; x.r.on=true; if(L.length>1) x.r.bad='찾은 인력 중에서 선택해 주세요.'; else x.r.bad=''; } }catch(e){ x.r.findMsg=asErr(e); } draw(); } });
  ov.addEventListener('change',ev=>{ const e=ev.target; if(e.dataset.on!==undefined){ rows[Number(e.dataset.on)].r.on=e.checked; mark(Number(e.dataset.on)); return; } const k=e.dataset.k; if(!k) return; const r=rows[Number(e.dataset.i)].r;
    if(k==='pick'&&e.value==='find'){ r.find=true; draw(); const f=ov.querySelector(`[data-find="${e.dataset.i}"]`); if(f&&f.focus) f.focus(); return; }
    r.v[k]=e.value; r.on=true; r.edited=true; r.bad=''; if(k==='end'&&r.rec&&r.v.status==='종료'&&e.value>today) r.v.status='진행'; mark(Number(e.dataset.i)); });
  await load(); return closed;
}
// 저장한 뒤 다른 화면에서 부르는 확인: 제안할 것이 있을 때만 창을 연다. 반환: 연 창이 닫힐 때까지 기다린 뒤 저장했는가(열지 않았으면 null)
async function asCheck(ids,o={}){
  if(!ids||!ids.length||!asCanEdit()) return null;
  let d; try{ d=await asBoard(ids); }catch(e){ return null; }   // DB 준비 전이거나 읽지 못하면 원래 저장을 방해하지 않는다
  const n=d.board.reduce((s,p)=>s+asTodo(asPlan(p,d.persons,kstToday(),o.promote)).length,0); if(!n) return null;
  return asOpen(ids,o);
}
// 사업기회 번호 → 프로젝트 번호들
async function asProjects(plId){ return toObj(await fetchSheet(...R.S03)).filter(p=>p.project_id&&p.pipeline_id===plId).map(p=>p.project_id); }
async function asCheckPl(plId,o){ let ids; try{ ids=await asProjects(plId); }catch(e){ return null; } return asCheck(ids,o); }
async function asOpenPl(plId,o){ let ids; try{ ids=await asProjects(plId); }catch(e){ toast(dbErrText(e),true); return; } if(!ids.length){ toast('아직 프로젝트가 없습니다. 「확정」 이후 단계로 전환하면 투입 인력을 기록할 수 있습니다',true); return; } return asOpen(ids,o); }
// 견적 저장 뒤의 안내 한 줄: 투입 기록과 다른 인력이 있으면 버튼과 함께 적는다(창을 바로 열지 않는다)
async function asHint(plId,el){
  el.style.display='none'; if(!asCanEdit()) return;
  try{ const ids=await asProjects(plId); if(!ids.length) return; const d=await asBoard(ids), n=d.board.reduce((s,p)=>s+asTodo(asPlan(p,d.persons,kstToday())).length,0); if(!n) return;
    el.innerHTML=`투입 기록과 견적이 다른 인력이 ${n}명 있습니다. <button type="button" class="btn btn-secondary" style="padding:5px 10px;font-size:12px" data-as-hint>투입 인력 맞추기</button>`; el.style.display='block';
    el.querySelector('[data-as-hint]').onclick=()=>asOpen(ids,{after:()=>asHint(plId,el)});
  }catch(e){}
}
// 프로젝트 화면의 「투입 인력」 카드
async function asCard(el,o={}){
  let d; try{ d=await asBoard(null); }catch(e){ el.innerHTML=`<div class="as-msg" data-as-fail>${asEsc(asErr(e))}</div>`; asCss(); return; }
  asCss(); const today=kstToday(), todo=d.board.map(p=>({p,n:asTodo(asPlan(p,d.persons,today)).length})).filter(x=>x.n), now=asNow(d.board,today), sum=todo.reduce((s,x)=>s+x.n,0);
  const row=x=>{ const r=x.rec, plan=r.confidence==='예정', ahead=asFull(r.start)>today; return `<tr data-asg="${asEsc(r.assign_id)}"><td class="l">${asEsc(r.person_name)}${r.name_only==='Y'&&!r.has_file?' <span class="as-tag">이름만 등록</span>':''}</td><td class="l" style="white-space:normal">${asEsc(x.project.name)}</td><td class="c" style="color:inherit">${plan?'예정':ahead?'시작 전':'투입 중'}</td><td class="c" style="color:inherit">${asEsc(asFull(r.start)||'미정')} ~ ${asEsc(x.end||'미정')}</td><td class="c" style="${x.late?'color:var(--red);font-weight:600':'color:inherit'}">${plan?'확정 전':x.late?'종료 확인 필요':asEsc(x.free||'미정')}</td></tr>`; };
  el.innerHTML=`<div class="as-top" style="margin-bottom:8px"><span class="as-why" style="margin:0" data-as-sum>${sum?`확인할 투입 기록이 ${todo.length}개 사업에 ${sum}건 있습니다: ${todo.map(x=>asEsc(x.p.name)).join(', ')}`:now.length?'견적과 투입 기록이 맞습니다.':'진행 중인 사업에 기록할 투입 인력이 없습니다.'}</span><span class="r"><button type="button" class="as-b s${sum?' p':''}" data-as-all>${sum?'투입 기록 맞추기':'투입 기록 보기'}</button></span></div>
    ${now.length?`<div style="overflow-x:auto"><table class="dtable pl-t" style="min-width:520px"><thead><tr><th>인력</th><th>사업</th><th>구분</th><th>투입 기간</th><th>다음 가용일</th></tr></thead><tbody>${now.map(row).join('')}</tbody></table></div>`:''}`;
  el.querySelector('[data-as-all]').onclick=()=>asOpen(null,{after:s=>{ if(s) asCard(el,o); }});
}
if(typeof module!=='undefined'&&module.exports) module.exports={asBase,asSegs,asPlan,asOps,asNow,asFull,asDay,asTodo,asNorm};
