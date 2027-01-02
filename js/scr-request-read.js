// HFC scr-request-read.js v5.6.0 — 의뢰 상세 ④ 이력서 자동 읽기: 글자 뽑기 · 가리기 → 클로드가 읽기(서버 기능 resume-read) → 확인 창에서 고치기 → 인력과 후보로 등록
// 근거: 인력의뢰 빠른 처리 설계안 v0.3 §5.5 (C-1, 승인 2027-01-02)
// 정한 것: ① 후보자 동의를 확인한 이력서만 읽는다(동의를 확인한 날을 이력서 기록에 남긴다). ② 파일은 보내지 않고, 이 화면에서 글자만 뽑아 주민등록번호 · 전화 · 메일을 가린 뒤 보낸다.
//          ③ 읽은 결과는 사람이 확인하고 등록해야 저장된다. 확인 창에서 고친 값은 등록하기 전까지 저장되지 않는다. ④ 글자가 없는 스캔 파일은 읽지 않고, 같은 확인 창에서 직접 입력할 수 있다.
//          ⑤ 읽기를 이용할 수 없으면 사유를 적고, 그동안은 채팅에서 읽는 방법을 안내한다.
// 의존: cmn-extract.js, cmn-read.js, cmn-review.js, scr-request-detail.js(D·ORDERS·REQ·LINES·DER), scr-request-resume.js(RS·rsLine), scr-request-upload.js(UP·upHash·upRefresh·upDrawCards), cmn-sheet.js, hr-ui.js, sb.js
const RDS={cfg:null,cfgP:null,rows:new Map(),files:new Map(),run:new Map(),err:new Map(),queue:[],busy:0,v:null,tick:0,test:''};
const RD_STALE=3*60*1000, RD_TWO=2;   // 3분이 지난 「읽는 중」은 끊긴 것으로 본다 · 한 번에 두 개까지 읽는다
// 동의 확인 문구는 동의 문안의 목적과 같아야 한다(v5.6.0: 조건 비교와 소개 문구 작성을 추가)
const RD_CONSENT='이력서의 국외 처리에 동의한(내용 정리, 요청 조건과 비교, 소개 문구 작성)';
const rdReady=()=>!!RDS.cfg&&RDS.cfg.state==='ok';
const rdFnWhy=m=>/Failed to send|non-2xx|not found/i.test(String(m||''))?'서버 기능 resume-read에 연결하지 못했습니다. 설치가 끝났는지, 인터넷 연결이 되는지 확인해 주세요.':String(m||'원인을 확인하지 못했습니다.');

// ── 연결 상태와 읽은 결과 불러오기 ─────────────────────────────────────────────
async function rdLoadCfg(force){
  if(RDS.cfg&&!force) return; if(!RDS.cfg) RDS.cfg={state:'load',why:''};
  const r=await sbFn('resume-read',{action:'status'});
  RDS.cfg=!r.ok?{state:'off',why:rdFnWhy(r.msg)}:r.data.ready?{state:'ok',...r.data}:{state:'off',...r.data,why:r.data.why||'읽기 연결이 준비되지 않았습니다.'};
  if(!force) await rdLoadRows(); upDrawBox(); upDrawCards(); if(typeof renderReco==='function'&&PV) renderReco();
}
async function rdLoadRows(){
  if(!rdReady()||hrRoView()) return; const ids=RS.s28.filter(f=>ORDERS.some(o=>o.order_id===f.order_id)&&!f.person_id).map(f=>f.file_id); if(!ids.length){ RDS.rows=new Map(); return; }
  const r=await sb().from('hr_resume_read').select('file_id,state,src_kind,error,started_at,finished_at').in('file_id',ids); if(!r.error) RDS.rows=new Map((r.data||[]).map(x=>[x.file_id,x]));
  if([...RDS.rows.values()].some(x=>x.state==='읽는 중'&&!RDS.run.has(x.file_id)&&rdFresh(x))&&!RDS.tick) RDS.tick=setTimeout(async()=>{ RDS.tick=0; await rdLoadRows(); upDrawCards(); },8000);   // 다른 창이나 이전 화면에서 시작한 읽기
}
const rdFresh=x=>Date.now()-new Date(x.started_at).getTime()<RD_STALE;

// ── 그리기(④ 맨 위 · 발송 카드의 이력서 줄) ─────────────────────────────────────
function rdBoxHtml(){
  const c=RDS.cfg; if(!c||c.state==='load') return ''; const n=x=>Number(x||0).toLocaleString('ko-KR',{maximumFractionDigits:2});
  const test=hrFileOk()?`<button type="button" class="btn btn-secondary btn-sm" data-rd="test"${c.state==='ok'?'':' disabled'}>읽기 연결 확인</button><span id="rdTest">${hrEsc(RDS.test)}</span>`:'';
  if(c.state==='off') return `<div class="hr-notice warn" id="rdOff">이력서 자동 읽기를 이용할 수 없습니다. ${hrEsc(c.why)} <button type="button" class="btn btn-secondary btn-sm" data-rd="recheck">다시 확인</button></div>`;
  return `<div class="hr-notice" id="rdGuide">후보자 동의를 확인한 이력서는 클로드가 읽고, 내용을 확인한 뒤 인력과 후보로 등록합니다. 스캔한 파일은 읽지 못합니다.
    <div class="hr-row" style="margin-top:6px;align-items:center">${test}<span class="hr-sub" id="rdUse">오늘 이용 ${n(c.day)} / ${n(c.day_limit)}회 · 이번 달 이용 금액 ${n(c.month_usd)} / ${n(c.month_limit)}달러</span></div></div>`;
}
const rdConsentHtml=(id,on)=>rdReady()?`<label class="hr-row" style="margin-top:6px;align-items:flex-start;gap:6px;cursor:pointer"><input type="checkbox" data-rdc="${hrEsc(id)}"${on?' checked':''}><span class="hr-sub">후보자가 ${RD_CONSENT} 것을 확인했습니다. 체크하면 올린 뒤 바로 읽습니다.</span></label>`:'';
// 이력서 한 줄의 읽기 상태와 단추
function rdFileHtml(f,closed){
  const id=f.file_id, fid=hrEsc(id), B=(act,t,pri)=>`<button type="button" class="btn ${pri?'btn-primary':'btn-secondary'} btn-sm" data-rd="${act}" data-file="${fid}">${t}</button>`, badge=(c,t)=>`<span class="hr-badge ${c}">${t}</span>`;
  const run=RDS.run.get(id), row=RDS.rows.get(id), err=RDS.err.get(id), line=x=>`<div class="hr-row" style="margin-top:4px;align-items:center" data-rdst="${fid}">${x}</div>`;
  if(run) return line(`${badge('blue','읽는 중')}<span class="hr-sub"><span class="spinner btn-spin"></span> ${run==='wait'?'순서를 기다리는 중입니다.':run==='text'?'파일에서 글자를 뽑는 중입니다.':'클로드가 읽는 중입니다. 1~2분 걸릴 수 있습니다.'}</span>`);
  const un=f.consent_at?B('unconsent','동의 확인 취소'):'';
  if(closed||hrRoView()) return un&&!hrRoView()?line(`<span class="hr-sub">동의 확인 ${hrEsc(f.consent_at)}</span>${un}`):''; if(!rdReady()) return RDS.cfg&&RDS.cfg.state==='off'?line(`<span class="hr-sub">아직 읽지 않음. 채팅에서 클로드에게 「${fid} 이력서 읽어 줘」라고 요청하세요.</span>`+(rdOpenable()?B('blank','직접 입력'):'')+un):'';
  if(err) return line(`${badge('red',err.scan?'읽지 않음':'읽지 못함')}<span class="hr-sub">${hrEsc(err.msg)}</span>${err.scan?'':B('read',err.pick?'파일 다시 선택':'다시 읽기',1)}${B('blank','직접 입력')}${un}`);
  if(row&&row.state==='읽는 중'&&rdFresh(row)) return line(`${badge('blue','읽는 중')}<span class="hr-sub"><span class="spinner btn-spin"></span> 클로드가 읽는 중입니다.</span>`);
  if(row&&row.state==='확인 대기') return line(`${badge('green','읽기 완료')}${B('open','확인하고 등록',1)}${un}`);
  if(row) return line(`${badge('red','읽지 못함')}<span class="hr-sub">${hrEsc(row.state==='읽는 중'?'읽기가 중간에 끊겼습니다.':row.error)}</span>${B('again','다시 읽기',1)}${B('split','나누어 다시 읽기')}${B('blank','직접 입력')}${un}`);
  return line(f.consent_at?`${badge('gray','읽지 않음')}<span class="hr-sub">동의 확인 ${hrEsc(f.consent_at)}</span>${B('read','읽기',1)}${un}`:`${badge('gray','읽지 않음')}${B('read','동의 확인 후 읽기',1)}${B('blank','직접 입력')}`);
}
const rdOpenable=()=>typeof rdForm==='function';

// ── 읽기 ────────────────────────────────────────────────────────────────────
// 올리기가 끝난 파일(동의를 확인한 것)을 차례에 넣는다. scr-request-upload.js 가 부른다
function rdAfterUpload(list){ list.forEach(x=>{ RDS.files.set(x.fid,x.file); if(x.consent) rdPush(x.fid,{}); }); }
function rdPush(id,o){ if(RDS.run.has(id)) return; RDS.err.delete(id); RDS.run.set(id,'wait'); RDS.queue.push({id,...o}); upDrawCards(); rdNext(); }
async function rdNext(){
  if(RDS.busy>=RD_TWO||!RDS.queue.length) return; const j=RDS.queue.shift(); RDS.busy++; rdNext();
  try{ await rdRead(j); }catch(e){ RDS.err.set(j.id,{msg:'읽는 중 오류가 났습니다. ('+(e&&e.message||e)+')'}); }
  RDS.run.delete(j.id); RDS.busy--; await rdLoadRows(); upDrawCards(); rdNext(); if(!RDS.queue.length&&!RDS.busy) rdLoadCfg(true);
}
async function rdRead(j){
  const step=s=>{ RDS.run.set(j.id,s); upDrawCards(); }, send={action:'read',file_id:j.id,split:!!j.split};
  if(!j.again){
    step('text'); const file=RDS.files.get(j.id); let t;
    try{ t=await exText(await file.arrayBuffer(),file.name); }catch(e){ const code=e&&e.code; RDS.err.set(j.id,{scan:code==='scan',pick:true,msg:code&&EX_MSG[code]?EX_MSG[code]:'파일에서 글자를 뽑지 못했습니다.'}); return; }
    const m=exMask(t.text); Object.assign(send,{text:m.text,kind:t.kind,birth:m.birth||''});
  }
  step('ai'); const r=await sbFn('resume-read',send), f=RS.s28.find(x=>x.file_id===j.id), nm=upName(f&&f.file_name);
  if(r.ok) toast(`✓ 「${nm}」을(를) 읽었습니다. 확인하고 등록해 주세요.`); else { await rdLoadRows(); const row=RDS.rows.get(j.id); if(!row||row.state!=='읽기 실패') RDS.err.set(j.id,{msg:rdFnWhy(r.msg)}); toast(`「${nm}」을(를) 읽지 못했습니다. 사유를 확인해 주세요.`,true); }
}
// 「동의 확인 취소」(v5.6.0): 잘못 기록한 동의일을 지운다. 이미 클로드가 읽었으면 보낸 일 자체는 되돌릴 수 없다고 알린다.
async function rdUnconsent(id){
  const f=RS.s28.find(x=>x.file_id===id); if(!f||!f.consent_at) return; if(RDS.run.has(id)){ toast('지금 읽는 중인 이력서입니다. 읽기가 끝난 뒤에 취소해 주세요.',true); return; }
  const sent=RDS.rows.has(id); if(!confirm(`「${upName(f.file_name)}」의 동의 확인을 취소합니다.${sent?'\n이 이력서는 이미 클로드가 읽었습니다. 기록을 취소해도 읽은 일은 취소되지 않습니다. 동의를 받지 않았다면 「올리기 취소」로 이 이력서를 정리해 주세요.':'\n다시 확인할 때까지 클로드가 읽지 않습니다.'}\n취소할까요?`)) return;
  const r=await hrTx([{t:'u',k:'S28',id,ch:{consent_at:''}}]); if(!r.ok){ toast(hrSaveFailText(r),true); return; } f.consent_at=''; toast('✓ 동의 확인을 취소했습니다'); upDrawCards();
}
// 「읽기」: 동의를 확인하고, 이 화면에서 올린 파일이 아니면 같은 파일을 다시 고르게 한다(내용이 같은지 확인한다)
async function rdAsk(id){
  const f=RS.s28.find(x=>x.file_id===id); if(!f) return;
  if(!f.consent_at){
    if(!confirm(`후보자가 ${RD_CONSENT} 것을 매입처에서 확인했습니까?\n확인을 누르면 오늘 날짜로 동의 확인을 기록하고 읽습니다.`)) return;
    const r=await hrTx([{t:'u',k:'S28',id,ch:{consent_at:hrToday()}}]); if(!r.ok){ toast(hrSaveFailText(r),true); return; } f.consent_at=hrToday(); upDrawCards();
  }
  const er=RDS.err.get(id); if(!(er&&er.pick)){ if(RDS.files.has(id)){ rdPush(id,{}); return; } if(RDS.rows.has(id)){ rdPush(id,{again:true}); return; } }
  let i=hrQ('rdFile'); if(!i){ i=document.createElement('input'); i.type='file'; i.id='rdFile'; i.style.display='none'; i.addEventListener('change',()=>rdPicked(i.dataset.file,(i.files||[])[0])); document.body.appendChild(i); }
  i.dataset.file=id; i.value=''; toast(`「${upName(f.file_name)}」 파일을 선택해 주세요.`); i.click();
}
async function rdPicked(id,file){
  if(!file) return; const f=RS.s28.find(x=>x.file_id===id); let h=''; try{ h=await upHash(await file.arrayBuffer()); }catch(e){}
  if(!f||!h||h!==String(f.file_hash||'').toLowerCase().slice(0,16)){ RDS.err.set(id,{pick:true,msg:`올린 이력서와 다른 파일입니다. 「${upName(f&&f.file_name)}」을(를) 선택해 주세요.`}); upDrawCards(); return; }
  RDS.files.set(id,file); rdPush(id,{});
}
async function rdTest(){
  RDS.test=''; const e=()=>hrQ('rdTest'); if(e()) e().textContent='확인하는 중…'; const r=await sbFn('resume-read',{action:'test'});
  RDS.test=!r.ok?rdFnWhy(r.msg):r.data.right?`✓ 클로드가 시험 이력서를 바르게 읽었습니다(${r.data.secs}초, ${Number(r.data.cost_usd).toFixed(3)}달러).`:'클로드에 연결했지만 시험 이력서를 다르게 읽었습니다. 모델 설정을 확인해 주세요.';
  await rdLoadCfg(true); if(e()) e().textContent=RDS.test;
}

// ── 확인 창 ──────────────────────────────────────────────────────────────────
async function rdOpen(id,blank){
  const f=RS.s28.find(x=>x.file_id===id), o=f&&ORDERS.find(x=>x.order_id===f.order_id); if(!f||!o) return; let row={};
  if(!blank){ const r=await sb().from('hr_resume_read').select('file_id,state,src_text,src_kind,birth_date,result,model,finished_at').eq('file_id',id).maybeSingle(); if(r.error||!r.data||!r.data.result){ toast('읽은 결과를 불러오지 못했습니다. 새로고침해 주세요.',true); return; } row=r.data; }
  const t=await hrReadMany(['S20','S21','S22','S23','S24','S28','S29','S31','S10']); if(t.failed.length){ toast('인력 자료를 불러오지 못했습니다. 다시 시도해 주세요.',true); return; }
  const T=Object.fromEntries(Object.keys(t.tabs).map(k=>[k,t.tabs[k].rows])), codes={role:[],industry:[],project_type:[]}; let rule=null;
  T.S10.forEach(s=>{ const c=rdTxt(s.category), k=rdTxt(s.setting_key); if(codes[c]&&k&&String(s.is_active??'Y').trim().toUpperCase()!=='N') codes[c].push(k); if(k==='grade_rule') rule=cmnParseGradeRule(s.setting_value); });
  const src=String(row.src_text||''), ctx={codes,today:hrToday(),src,srcN:rdNorm(src),birth:row.birth_date||''}, lines=LINES.filter(l=>!cmnYes(l.is_cancelled));
  const ln=rsLine(o); RDS.v={id,f,o,row,T,ctx,rule,blank:!!blank,form:rdForm(row.result||{},ctx),pick:null,edit:new Set(),dirty:false,src:src.split('\n'),cand:{on:lines.length>0,line:lines.some(l=>l.line_id===ln)?ln:(lines[0]||{}).line_id||'',date:f.received_at||hrToday(),buy:''},lines};
  if(!RDS.v.form.person.name) RDS.v.form.person.name=''; rdDraw();
}
const rdIn=(p,label,val,o={})=>`<div class="hr-field${o.w?' fixed':''}"${o.w?` style="min-width:${o.w}px"`:''}><label for="rd_${p.replace(/\./g,'_')}">${label}</label>${o.opts?`<select class="hr-select" id="rd_${p.replace(/\./g,'_')}" data-rdf="${p}">${optList(o.opts.map(x=>({v:x,t:x})),val,o.none===undefined?'':o.none)}</select>`:o.area?`<textarea class="hr-textarea" rows="${o.area}" id="rd_${p.replace(/\./g,'_')}" data-rdf="${p}">${hrEsc(val)}</textarea>`:`<input class="hr-input" id="rd_${p.replace(/\./g,'_')}" data-rdf="${p}" type="${o.type||'text'}" value="${hrEsc(val)}"${o.ph?` placeholder="${hrEsc(o.ph)}"`:''}>`}</div>`;
const rdChk=(p,on,label)=>`<input type="checkbox" data-rdf="${p}"${on?' checked':''} aria-label="${hrEsc(label)}">`;
const rdWarnOf=c=>RDS.v.blank?rdCareerWarn(c,{...RDS.v.ctx,src:'',srcN:''},RDS.v.form.careers).filter(x=>!x.startsWith('원문')):rdCareerWarn(c,RDS.v.ctx,RDS.v.form.careers);
function rdCareerHtml(c,i){
  const v=RDS.v, w=c.on?rdWarnOf(c):[], co=c.kind==='회사재직', ed=v.edit.has(i), period=`${c.start_ym||'?'} ~ ${c.is_current==='Y'?'진행 중':c.end_ym||'?'}`;
  const sum=`<div style="flex:1;min-width:0;cursor:pointer" data-rdgo="${i}"><b>${hrEsc((co?c.employer:c.project_name||c.client_name)||'(이름 없음)')}</b> <span class="hr-sub">${hrEsc([co?'':c.client_name,co?'':c.employer&&'소속 '+c.employer,c.role_text,c.industry].filter(Boolean).join(' · '))}</span><div class="hr-sub">${co?'회사 · ':''}${hrEsc(period)}</div>${w.length?`<div style="color:var(--amber);font-size:12px">확인: ${hrEsc(w.join(', '))}</div>`:''}</div>`;
  const p=k=>`careers.${i}.${k}`, form=ed?`<div style="margin:8px 0 4px 26px"><div class="hr-row">${rdIn(p('kind'),'구분',c.kind,{w:110,opts:['프로젝트','회사재직']})}${rdIn(p('start_ym'),'시작 월',c.start_ym,{w:120,type:'month',ph:'2024-03'})}${rdIn(p('end_ym'),'종료 월',c.end_ym,{w:120,type:'month',ph:'2024-12'})}<div class="hr-field fixed"><label>진행 중</label><input type="checkbox" data-rdf="${p('is_current')}"${c.is_current==='Y'?' checked':''}></div></div>
    <div class="hr-row">${rdIn(p('project_name'),'프로젝트명',c.project_name)}${rdIn(p('client_name'),'고객사',c.client_name)}${rdIn(p('employer'),'소속 회사',c.employer)}</div><div class="hr-row">${rdIn(p('role_text'),'역할(적힌 대로)',c.role_text)}${rdIn(p('role_codes'),'역할 구분',c.role_codes,{ph:'DA,PM'})}${rdIn(p('industry'),'업종',c.industry,{opts:v.ctx.codes.industry,none:'선택 안 함'})}</div>
    <div class="hr-row">${rdIn(p('tasks'),'담당 업무',c.tasks,{area:2})}${rdIn(p('env'),'환경',c.env,{area:2})}${rdIn(p('tech'),'기술',c.tech,{area:2})}</div></div>`:'';
  return `<div style="display:flex;gap:8px;align-items:flex-start">${rdChk(p('on'),c.on,'등록할 경력')}${sum}<button type="button" class="btn btn-secondary btn-sm" data-rd="edit" data-i="${i}">${ed?'접기':'수정'}</button></div>${form}`;
}
function rdSameHtml(){
  const v=RDS.v, s=rdSame(v.form.person,v.T.S20), ids=s.list.map(x=>x.p.person_id); v.same=s; if(v.pick===null||(v.pick!=='new'&&v.pick!==''&&!ids.includes(v.pick))) v.pick=s.pick; if(!s.list.length) v.pick='new';
  if(!s.list.length) return ''; const R=(val,t)=>`<label style="display:flex;gap:6px;margin-top:4px;cursor:pointer"><input type="radio" name="rdPick" data-rdpick="${hrEsc(val)}"${v.pick===val?' checked':''}><span>${t}</span></label>`;
  return `<div class="hr-notice warn"><b>이미 등록된 인력과 같은 사람인지 선택해 주세요.</b>${s.list.map(x=>R(x.p.person_id,`같은 사람: ${hrEsc(x.p.name)} <span class="hr-sub">${hrEsc([x.p.person_id,x.p.birth_date||(x.p.birth_year?x.p.birth_year+'년생':''),x.p.grade||x.p.grade_reported].filter(Boolean).join(' · '))}</span> <span class="hr-sub">${x.why}</span>`)).join('')}${R('new','다른 사람으로 새로 등록')}</div>`;
}
function rdHintHtml(){
  const v=RDS.v, n=v.form.careers.filter(c=>c.on&&rdWarnOf(c).length).length, g=rdGaps(v.form.careers,v.ctx.today), L=[];
  if(v.blank) return '<div class="hr-notice">이력서를 열어 보면서 직접 입력해 주세요. 이름만 입력해도 등록할 수 있습니다.</div>';
  if(n) L.push(`「확인」이 표시된 경력이 ${n}줄 있습니다.`); if(g.length) L.push(`프로젝트 사이에 6개월 넘게 빈 기간이 있습니다: ${g.slice(0,5).join(', ')}${g.length>5?` 외 ${g.length-5}곳`:''}. 빠진 경력이 있는지 봐 주세요.`);
  if(v.form.drop.length) L.push(`설정의 코드 목록에 없어 비운 값: ${v.form.drop.slice(0,6).join(', ')}`); if(v.row.src_kind==='pdf') L.push('PDF는 표의 순서가 섞여 읽힐 수 있습니다. 기간과 프로젝트가 맞게 짝지어졌는지 더 꼼꼼히 봐 주세요.');
  return `<div class="hr-notice${L.length?' warn':''}">${L.length?L.map(x=>`<div>${hrEsc(x)}</div>`).join(''):'자동 확인에서 걸린 곳이 없습니다. 왼쪽 원문과 비교해 보고 등록해 주세요.'}</div>`;
}
function rdNameHint(){ const P=RDS.v.form.person; return rdTempName(P.name)?'<span style="color:var(--amber)">이름을 모르거나 일부가 가려져 있어 임시 이름으로 저장하고 「이름 확인 필요」로 표시합니다.</span>':''; }
function rdFormHtml(){
  const v=RDS.v, F=v.form, P=F.person, more=[...v.ctx.codes.role].filter(r=>!F.roles.some(x=>x.role_code===r)), dup=v.cand.on&&v.pick!=='new'&&v.pick&&v.T.S31.some(c=>c.person_id===v.pick&&c.line_id===v.cand.line&&c.via_party_id===v.o.party_id);
  return `<div id="rdHint">${rdHintHtml()}</div>
  <h4>기본 정보</h4><div class="hr-row">${rdIn('person.name','이름',P.name,{ph:'모르면 비워 두세요'})}${rdIn('person.birth_date','생년월일',P.birth_date,{w:150,type:'date'})}${rdIn('person.birth_year','출생 연도만 알 때',P.birth_year,{w:120,ph:'1980'})}${rdIn('person.gender','성별',P.gender,{w:80,opts:['남','여'],none:'미상'})}</div><div class="hr-sub" id="rdNameHint">${rdNameHint()}</div><div id="rdSame">${rdSameHtml()}</div>
  <div class="hr-row">${rdIn('person.grade_reported','기재 등급',P.grade_reported,{w:100,opts:RD_GRADES,none:'없음'})}${rdIn('person.career_years_reported','기재 경력(년)',P.career_years_reported,{w:110})}${rdIn('person.region','지역',P.region,{w:140})}${rdIn('person.avail_from','투입 가능일',P.avail_from,{w:150,type:'date'})}${rdIn('person.avail_text','투입 가능 메모',P.avail_text)}${rdIn('person.desired_rate_text','희망 단가(적힌 대로)',P.desired_rate_text)}</div>${rdIn('person.summary','요약',P.summary,{area:5})}
  <h4>경력 <span class="hr-sub" id="rdCarN">${rdCarN()}</span></h4><div id="rdCars">${F.careers.map((c,i)=>`<div class="rd-item${c.on?'':' off'}" data-rdcar="${i}">${rdCareerHtml(c,i)}</div>`).join('')}</div><button type="button" class="btn btn-secondary btn-sm" data-rd="addcar">+ 경력 추가</button>
  <h4>역할</h4><div id="rdRoles">${F.roles.map((r,i)=>`<div class="rd-item${r.on?'':' off'}" style="display:flex;gap:8px;align-items:flex-start">${rdChk(`roles.${i}.on`,r.on,'등록할 역할')}<b style="min-width:80px">${hrEsc(r.role_code)}</b><select class="hr-select" style="width:auto" data-rdf="roles.${i}.level" aria-label="수준">${optList(CMN_LEVELS.map(x=>({v:x,t:x})),r.level)}</select><span class="hr-sub" style="flex:1">${hrEsc(r.evidence)}</span></div>`).join('')}</div>
  ${more.length?`<select class="hr-select" style="width:auto;margin-top:6px" data-rdadd="role" aria-label="역할 추가">${optList(more.map(x=>({v:x,t:x})),'','+ 역할 추가')}</select>`:''}
  <h4>기술</h4><div style="display:flex;flex-wrap:wrap;gap:6px 14px">${F.skills.map((s,i)=>`<span style="display:inline-flex;gap:4px;align-items:center">${rdChk(`skills.${i}.on`,s.on,'등록할 기술')}${hrEsc(s.skill_name)} <span class="hr-sub">${hrEsc(s.skill_type)}</span><select class="hr-select" style="width:auto;padding:2px 4px" data-rdf="skills.${i}.level" aria-label="수준">${optList(['상','중','하'].map(x=>({v:x,t:x})),s.level)}</select></span>`).join('')||'<span class="hr-sub">없음</span>'}</div>
  <h4>학력 · 자격 · 교육</h4>${F.certs.map((c,i)=>`<div class="hr-row rd-item${c.on?'':' off'}" style="align-items:center">${rdChk(`certs.${i}.on`,c.on,'등록할 학력 · 자격')}<span class="hr-sub">${hrEsc(c.kind)}</span>${rdIn(`certs.${i}.name`,'이름',c.name)}${rdIn(`certs.${i}.org`,'기관',c.org)}${rdIn(`certs.${i}.cert_date`,'취득 · 졸업 월',c.cert_date,{w:130,type:'month'})}</div>`).join('')||'<span class="hr-sub">없음</span>'}
  <h4>이 의뢰의 후보로 등록</h4>${v.lines.length?`<label style="display:flex;gap:6px;cursor:pointer"><input type="checkbox" data-rdcand="on"${v.cand.on?' checked':''}><span>인력으로 저장하면서 후보로도 등록합니다(추천한 곳: ${hrEsc(upParty(v.o.party_id))}).</span></label>${v.cand.on?`<div class="hr-row" style="margin-top:6px"><div class="hr-field"><label for="rdLine">요청 인력</label><select class="hr-select" id="rdLine" data-rdcand="line">${optList(v.lines.map(l=>({v:l.line_id,t:lineLabel(l)})),v.cand.line)}</select></div>
    <div class="hr-field fixed" style="min-width:150px"><label for="rdDate">추천 받은 날</label><input class="hr-input" type="date" id="rdDate" data-rdcand="date" value="${hrEsc(v.cand.date)}"></div><div class="hr-field fixed" style="min-width:170px"><label for="rdBuy">매입 단가 (만원/월)</label><input class="hr-input num hr-amt" inputmode="decimal" id="rdBuy" data-rdcand="buy" value="${hrEsc(v.cand.buy)}" placeholder="모르면 비워 두세요"></div></div>${dup?'<div class="hr-notice warn">이 사람은 같은 요청 인력에 이미 후보로 등록되어 있어 인력 내용만 저장합니다.</div>':''}`:''}`:'<span class="hr-sub">등록할 수 있는 요청 인력이 없어 인력으로만 저장합니다.</span>'}`;
}
const rdCarN=()=>{ const C=RDS.v.form.careers, y=cmnUnionMonths(C.filter(c=>c.on).map(c=>cmnCareerSpan(c,RDS.v.ctx.today)).filter(x=>x.ok)); return `${C.filter(c=>c.on).length} / ${C.length}줄 등록${y?` · 경력 ${Math.floor(y/12)}년 ${y%12}개월`:''}`; };
function rdDraw(){
  const v=RDS.v; let e=hrQ('rdView'); if(!v){ if(e) e.remove(); document.body.style.overflow=''; return; }
  if(!e){ e=document.createElement('div'); e.id='rdView'; e.className='rd-view'; e.setAttribute('role','dialog'); e.setAttribute('aria-label','이력서 내용 확인'); document.body.appendChild(e); document.body.style.overflow='hidden'; }
  e.innerHTML=`<div class="rd-head"><div style="min-width:0"><b>${v.blank?'이력서 직접 입력':'읽은 내용 확인'}</b> <span class="hr-sub" style="word-break:break-all">${hrEsc(upName(v.f.file_name))} · ${hrEsc(upParty(v.o.party_id))}</span></div><div class="hr-row" style="align-items:center">${hrFileOk()&&v.f.drive_url?`<a class="btn btn-secondary btn-sm" href="${hrEsc(v.f.drive_url)}" target="_blank" rel="noopener">파일 열기</a>`:''}<button type="button" class="btn btn-secondary btn-sm" data-rd="close">닫기</button></div></div>
    <div class="rd-body${v.blank?' one':''}">${v.blank?'':`<div class="rd-src" id="rdSrc">${v.src.map((l,i)=>`<div data-l="${i}">${hrEsc(l)||'&nbsp;'}</div>`).join('')}</div>`}<div class="rd-form" id="rdForm">${rdFormHtml()}</div></div>
    <div class="rd-foot"><div class="hr-err" id="rdErr"></div><div class="hr-row" style="align-items:center"><button type="button" class="btn btn-primary" data-rd="save">확인하고 등록</button>${v.blank?'':'<button type="button" class="btn btn-secondary" data-rd="vagain">다시 읽기</button><button type="button" class="btn btn-secondary" data-rd="vsplit">나누어 다시 읽기</button>'}<span class="hr-sub">연락처와 주민등록번호는 저장하지 않습니다.</span></div></div>`;
}
function rdReform(){ const e=hrQ('rdForm'); if(!e) return; const y=e.scrollTop; e.innerHTML=rdFormHtml(); e.scrollTop=y; }
function rdCarDraw(i){ const v=RDS.v, e=document.querySelector(`[data-rdcar="${i}"]`); if(e){ e.innerHTML=rdCareerHtml(v.form.careers[i],i); e.classList.toggle('off',!v.form.careers[i].on); } const h=hrQ('rdHint'); if(h) h.innerHTML=rdHintHtml(); const n=hrQ('rdCarN'); if(n) n.textContent=rdCarN(); }
// 경력 줄을 누르면 원문에서 그 이름이 있는 줄을 보여 준다
function rdGo(i){
  const v=RDS.v, c=v.form.careers[i], name=rdNorm(c.kind==='회사재직'?c.employer:(c.project_name||c.client_name)); document.querySelectorAll('#rdSrc .on').forEach(x=>x.classList.remove('on')); if(!name||v.blank) return;
  const hit=v.src.map((l,n)=>({n,ok:rdNorm(l).includes(name),d:rdHasYm(l,c.start_ym)})).filter(x=>x.ok), at=(hit.find(x=>x.d)||hit[0]); if(!at) return; const e=document.querySelector(`#rdSrc [data-l="${at.n}"]`); if(e){ e.classList.add('on'); if(e.scrollIntoView) e.scrollIntoView({block:'center'}); }
}
function rdClose(ask){ if(ask&&RDS.v&&RDS.v.dirty&&!confirm('고친 내용은 저장되지 않습니다. 닫을까요?')) return; RDS.v=null; rdDraw(); }

// ── 등록 ────────────────────────────────────────────────────────────────────
async function rdSave(){
  const v=RDS.v, F=v.form, P=F.person, err=t=>{ hrQ('rdErr').textContent=t; }; err('');
  if(!v.pick) return err('이미 등록된 인력과 같은 사람인지 선택해 주세요.');
  const bad=F.careers.findIndex(c=>c.on&&((c.start_ym&&!rdYm(c.start_ym))||(c.is_current!=='Y'&&c.end_ym&&(!rdYm(c.end_ym)||(c.start_ym&&c.end_ym<c.start_ym)))||!(c.employer||c.client_name||c.project_name)));
  if(bad>=0){ v.edit.add(bad); rdCarDraw(bad); const e=document.querySelector(`[data-rdcar="${bad}"]`); if(e&&e.scrollIntoView) e.scrollIntoView({block:'center'}); return err(`경력 ${bad+1}번째 줄의 이름이나 기간을 고치거나, 체크를 꺼서 제외해 주세요.`); }
  if(P.birth_date&&P.birth_date>hrToday()) return err('생년월일을 확인해 주세요.'); if(P.birth_year&&!/^(19|20)\d{2}$/.test(P.birth_year)) return err('출생 연도는 네 자리로 입력해 주세요.'); if(P.career_years_reported&&!(parseFloat(P.career_years_reported)>=0)) return err('기재 경력은 숫자로 입력해 주세요.');
  let buy=''; if(v.cand.on){ buy=hrManToWon(v.cand.buy); if(typeof buy==='number'&&(isNaN(buy)||buy>50000000)) return err('매입 단가는 만원 단위로 5,000만원 이하를 입력해 주세요.'); if(!v.cand.date) return err('추천 받은 날을 입력해 주세요.'); }
  // 그사이 바뀐 내용을 반영하려고 지금 자료를 다시 읽는다
  const r=await hrReadMany(['S20','S21','S22','S23','S24','S28','S29','S31','S34','S33']); if(r.failed.length) return err('최신 내용을 확인하지 못해 저장하지 않았습니다. 다시 눌러 주세요.'); const T=Object.fromEntries(Object.keys(r.tabs).map(k=>[k,r.tabs[k].rows]));
  const f=T.S28.find(x=>x.file_id===v.id); if(!f||f.person_id||rdTxt(f.parse_status)==='처리종료') return err('이미 등록했거나 올리기를 취소한 이력서입니다. 닫고 새로고침해 주세요.'); const o=T.S34.find(x=>x.order_id===f.order_id); if(!o) return err('발송 기록을 찾지 못했습니다. 닫고 새로고침해 주세요.');
  const pid=v.pick==='new'?'':v.pick, old=pid&&T.S20.find(x=>x.person_id===pid); if(pid&&(!old||cmnPersonHidden(old))) return err('선택한 인력을 찾지 못했습니다. 닫고 다시 열어 주세요.');
  if(!pid){ const s=rdSame(P,T.S20); if(s.list.some(x=>!v.same.list.some(y=>y.p.person_id===x.p.person_id))){ v.T=T.S10?T:{...T,S10:v.T.S10}; v.pick=null; rdReform(); return err('그사이 같은 이름의 인력이 등록되었습니다. 같은 사람인지 선택해 주세요.'); } }
  if(pid){ const rt=T.S29.filter(x=>x.person_id===pid).sort((a,b)=>String(b.rated_at).localeCompare(String(a.rated_at))||String(b.rating_id).localeCompare(String(a.rating_id)))[0]; if(rt&&rt.flag==='블랙'&&v.cand.on&&!confirm('블랙 구분 인력입니다. 그래도 후보로 등록하시겠습니까?')) return; }
  const line=T.S33.find(l=>l.line_id===v.cand.line), had=pid&&T.S31.some(c=>c.person_id===pid&&c.line_id===v.cand.line&&c.via_party_id===o.party_id); if(v.cand.on&&(!line||cmnYes(line.is_cancelled))) return err('선택한 요청 인력이 취소되었습니다. 닫고 새로고침해 주세요.');
  const cand=v.cand.on&&!had?{date:v.cand.date,row:{line_id:v.cand.line,via_party_id:o.party_id,order_id:o.order_id,stage:ST.STAGE8[0],rate_buy:buy,fit_state:'초안'}}:null;
  const form={...F,person:{...P,name:rdTxt(P.name)||`이름 미상 (${v.id})`}}, z=rdOps(form,T,{file:f,pid,rule:v.rule,today:hrToday(),cand}), tx=await hrTx(z.ops);
  if(!tx.ok){ if(tx.code==='CONFLICT') hrStaleOff(); return err(tx.code==='CONFLICT'?'다른 사용자가 이 인력을 먼저 수정했습니다. 고친 값은 그대로 있으니 「확인하고 등록」을 다시 눌러 주세요.':hrSaveFailText(tx)); }
  const id=pid||tx.res[z.ops.findIndex(x=>x.ref==='p')].id, A=z.sum.add, cnt=[`경력 ${A.careers}줄`,`역할 ${A.roles}개`,`기술 ${A.skills}개`,`학력 · 자격 ${A.certs}개`].join(', ');
  UP.note={id:o.order_id,html:`<b>${hrEsc(pid?old.name:form.person.name)}</b> ${pid?'인력에 이력서 내용을 추가했습니다':'인력을 등록했습니다'}${cand?'. 이 의뢰의 후보로도 등록했습니다':''}. <span class="hr-sub">${cnt} 추가${z.sum.pending?` · 지금 값과 달라 검토가 필요한 경력 ${z.sum.pending}줄`:''}</span> <a href="candidate-detail.html?id=${encodeURIComponent(id)}" style="font-weight:600;color:inherit">후보 상세</a>`};
  RDS.rows.delete(v.id); RDS.files.delete(v.id); RDS.err.delete(v.id); RDS.v=null; rdDraw(); toast('✓ 등록했습니다');
  const c=await hrReadMany(['S31']); if(!c.failed.length) D.S31=dedupe(c.tabs.S31.rows,HEADERS.S31[0]); await upRefresh(); if(typeof renderCands==='function') await renderCands();
}

// ── 누르기 · 입력 ─────────────────────────────────────────────────────────────
document.addEventListener('click',ev=>{
  const g=ev.target.closest('[data-rdgo]'); if(g&&RDS.v){ rdGo(+g.dataset.rdgo); return; }
  const b=ev.target.closest('[data-rd]'); if(!b) return; const a=b.dataset.rd, id=b.dataset.file, v=RDS.v;
  if(a==='unconsent') hrBusy(b,()=>rdUnconsent(id)); else if(a==='read') hrBusy(b,()=>rdAsk(id)); else if(a==='again'||a==='split') rdPush(id,{again:true,split:a==='split'});
  else if(a==='open'||a==='blank') hrBusy(b,()=>rdOpen(id,a==='blank')); else if(a==='test') hrBusy(b,rdTest); else if(a==='recheck'){ RDS.cfg=null; rdLoadCfg(); }
  else if(!v) return; else if(a==='close') rdClose(true);
  else if(a==='vagain'||a==='vsplit'){ if(!confirm('클로드가 처음부터 다시 읽습니다. 지금 내용은 새 결과로 바뀌고 이용 금액이 다시 듭니다. 읽을까요?')) return; rdClose(); rdPush(v.id,{again:true,split:a==='vsplit'}); }
  else if(a==='edit'){ const i=+b.dataset.i; v.edit.has(i)?v.edit.delete(i):v.edit.add(i); rdCarDraw(i); if(v.edit.has(i)) rdGo(i); }
  else if(a==='addcar'){ v.form.careers.push({on:true,kind:'프로젝트',employer:'',client_name:'',project_name:'',industry:'',project_type:'',role_text:'',role_codes:'',start_ym:'',end_ym:'',is_current:'N',duration_text:'',tasks:'',env:'',tech:''}); v.edit.add(v.form.careers.length-1); v.dirty=true; rdReform(); }
  else if(a==='save') hrBusy(b,rdSave);
});
function rdInput(t){
  const v=RDS.v; if(!v) return; const p=t.dataset.rdf, c=t.dataset.rdcand;
  if(p){ const k=p.split('.'), last=k.pop(); let o=v.form; k.forEach(x=>{ o=o[x]; }); o[last]=t.type==='checkbox'?(last==='is_current'?(t.checked?'Y':'N'):t.checked):(last==='summary'?t.value:t.value.trim()); if(p==='person.birth_date') o.birth_source=t.value?'수동':''; v.dirty=true; }
  else if(c) v.cand[c]=c==='on'?t.checked:t.value;
}
document.addEventListener('input',ev=>{ if(RDS.v) rdInput(ev.target); });
document.addEventListener('change',ev=>{
  const t=ev.target, v=RDS.v; if(t.dataset.rdc!==undefined){ t.checked?UP.consent.add(t.dataset.rdc):UP.consent.delete(t.dataset.rdc); return; } if(!v) return; rdInput(t); const p=t.dataset.rdf||'';
  if(p.startsWith('careers.')) rdCarDraw(+p.split('.')[1]); else if(p==='person.name'||p==='person.birth_date'){ v.pick=null; hrQ('rdSame').innerHTML=rdSameHtml(); hrQ('rdNameHint').innerHTML=rdNameHint(); }
  else if(/^(roles|certs)\.\d+\.on$/.test(p)){ const e=t.closest('.rd-item'); if(e) e.classList.toggle('off',!t.checked); }
  else if(t.dataset.rdpick!==undefined){ v.pick=t.dataset.rdpick; rdReform(); } else if(t.dataset.rdcand==='on'||t.dataset.rdcand==='line') rdReform();
  else if(t.dataset.rdadd==='role'&&t.value){ v.form.roles.push({on:true,role_code:t.value,level:'가능',evidence:''}); v.dirty=true; rdReform(); }
});
window.addEventListener('beforeunload',ev=>{ if((RDS.v&&RDS.v.dirty)||[...RDS.run.values()].some(s=>s!=='ai')){ ev.preventDefault(); ev.returnValue=''; } });
