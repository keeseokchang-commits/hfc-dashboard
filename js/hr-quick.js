// HFC hr-quick.js v5.3.0 — 인력 의뢰 원스톱 등록: 선택 목록에서 화면을 떠나지 않고 거래처·코드값을 새로 만든다
// 근거: 인력의뢰 프로세스 간소화 설계서 v0.2 §4 원칙 6 · AT-SP-10·11.
// 하는 일: ① 작은 입력창(모달) ② 거래처 새로 등록 ③ 코드값(인력 코드: 역할·업종·프로젝트 유형) 새로 등록(코드는 DB 가 자동 발급, 이름만 입력)
// 지키는 것: 같은 이름이 있으면 만들지 않고 기존 값을 고르게 한다 / 읽기에 실패하면 쓰지 않는다 / 저장된 뒤에만 호출한 화면에 돌려준다.
// 의존: schema.js(ST·S10_CODE_PREFIX), cmn-sheet.js(hrAppend·hrReadMany·hrCodeMap), db.js(dbErrInfo), sb.js(sb), hr-ui.js
const HQ_NEW='__new__';                         // 선택 목록의 「+ 새로 등록」 항목 값
const hqNorm=s=>String(s??'').toLowerCase().replace(/\s+/g,'').replace(/\(주\)|（주）|㈜|주식회사/g,'');
const HQ_CODE_LABEL={role:'역할',industry:'업종',project_type:'프로젝트 유형'};

// 이미 있는 이름 찾기(순수). rows=[{name,...}] — 정규화한 이름이 같으면 같은 것
function hqFindSame(rows,name,nameOf){ const w=hqNorm(name); if(!w) return null; return (rows||[]).find(r=>hqNorm(nameOf?nameOf(r):r.name)===w)||null; }
// ── 모달 ────────────────────────────────────────────────────────────────────
// spec: {title, help?, fields:[{id,label,kind:'text'|'chips',options?,value?,required?}], save:async(vals)=>({ok,error?,result?})}
// 반환: Promise<result|null>  (취소·닫기 = null)
function hqModal(spec){
  return new Promise(resolve=>{
    const ov=document.createElement('div'); ov.className='hr-modal-ov'; ov.setAttribute('role','dialog'); ov.setAttribute('aria-modal','true');
    const sel={}; spec.fields.forEach(f=>{ if(f.kind==='chips') sel[f.id]=new Set(f.value||[]); });
    const fieldHtml=spec.fields.map(f=>f.kind==='chips'
      ? `<div class="hr-field"><div class="hr-lbl${f.required?' hr-req':''}">${hrEsc(f.label)}</div><div class="hr-chips" data-hq-chips="${hrEsc(f.id)}" style="margin-top:4px">${f.options.map(o=>`<span class="hr-chip${sel[f.id].has(o)?' on':''}" data-hq-chip="${hrEsc(o)}">${hrEsc(o)}</span>`).join('')}</div><div class="hr-err" data-hq-err="${hrEsc(f.id)}"></div></div>`
      : `<div class="hr-field"><label class="${f.required?'hr-req':''}" for="hq_${hrEsc(f.id)}">${hrEsc(f.label)}</label><input class="hr-input" id="hq_${hrEsc(f.id)}" maxlength="100" value="${hrEsc(f.value||'')}" autocomplete="off"><div class="hr-err" data-hq-err="${hrEsc(f.id)}"></div></div>`).join('');
    ov.innerHTML=`<div class="hr-modal"><div class="hr-modal-title">${hrEsc(spec.title)}</div>${spec.help?`<div class="hr-help" style="margin-bottom:8px">${hrEsc(spec.help)}</div>`:''}${fieldHtml}
      <div class="hr-err" data-hq-msg style="margin-top:6px"></div>
      <div class="hr-row" style="margin-top:12px"><button type="button" class="btn btn-primary" data-hq="save">등록</button><button type="button" class="btn btn-secondary" data-hq="cancel">취소</button></div></div>`;
    document.body.appendChild(ov);
    const done=v=>{ document.removeEventListener('keydown',onKey,true); ov.remove(); resolve(v); };
    const errs=()=>ov.querySelectorAll('[data-hq-err],[data-hq-msg]').forEach(e=>{ e.textContent=''; });
    const doSave=async()=>{
      errs(); const vals={}; let bad=false;
      spec.fields.forEach(f=>{
        const v=f.kind==='chips'?[...sel[f.id]]:ov.querySelector('#hq_'+f.id).value.trim(); vals[f.id]=v;
        if(f.required&&(f.kind==='chips'?!v.length:!v)){ ov.querySelector(`[data-hq-err="${f.id}"]`).textContent=`${f.label}을(를) ${f.kind==='chips'?'선택':'입력'}해 주세요.`; bad=true; }
      });
      if(bad) return;
      const btn=ov.querySelector('[data-hq="save"]'); btn.disabled=true;
      let r; try{ r=await spec.save(vals); }catch(e){ r={ok:false,error:'저장하지 못했습니다. 다시 시도해 주세요.'}; }
      btn.disabled=false;
      if(!r.ok){ ov.querySelector('[data-hq-msg]').textContent=r.error||'저장하지 못했습니다. 다시 시도해 주세요.'; return; }
      done(r.result);
    };
    const onKey=ev=>{ if(ev.key==='Escape'){ ev.stopPropagation(); done(null); } };
    document.addEventListener('keydown',onKey,true);
    ov.addEventListener('click',ev=>{
      if(ev.target===ov){ return; }                                   // 바깥 클릭으로는 닫지 않는다(입력 중 실수 방지)
      const c=ev.target.closest('[data-hq-chip]'); if(c){ const set=sel[c.parentElement.dataset.hqChips]; const v=c.dataset.hqChip;
        if((spec.fields.find(f=>f.id===c.parentElement.dataset.hqChips)||{}).single){ set.clear(); set.add(v); [...c.parentElement.children].forEach(x=>x.classList.toggle('on',x===c)); return; }   // v5.2.0 하나만 고르는 칸(업종의 분야)
        set.has(v)?set.delete(v):set.add(v); c.classList.toggle('on'); return; }
      const b=ev.target.closest('[data-hq]'); if(!b) return; b.dataset.hq==='save'?doSave():done(null);
    });
    ov.addEventListener('keydown',ev=>{ if(ev.key==='Enter'&&ev.target.tagName==='INPUT'){ ev.preventDefault(); doSave(); } });
    const first=ov.querySelector('input'); if(first) first.focus();
  });
}

// ── 거래처(S27) ─────────────────────────────────────────────────────────────
// opts.roles = 미리 눌러 둘 구분(예: 요청자 → ['통로 회사'], 발송 업체 → ['매입처']), opts.name = 미리 넣을 이름(v5.3.0). 반환: 새 거래처 행 또는 null
async function hqNewParty(opts={}){
  return hqModal({title:'거래처 새로 등록',help:'등록하면 바로 선택됩니다. 담당자·연락처 등은 나중에 거래처 관리에서 보완하세요.',
    fields:[{id:'name',label:'거래처명',kind:'text',required:true,value:opts.name||''},{id:'roles',label:'구분',kind:'chips',options:ST.PARTY_KINDS,value:opts.roles||[],required:true}],
    save:async v=>{
      const r=await hrReadMany(['S27']); if(r.failed.length) return {ok:false,error:'거래처 목록을 읽지 못해 등록하지 않았습니다. 다시 시도해 주세요.'};
      const same=hqFindSame(r.tabs.S27.rows,v.name);
      if(same) return {ok:false,error:`같은 이름의 거래처(${same.name}, ${same.party_id})가 이미 있습니다. 목록에서 선택해 주세요.`};
      const rec={name:v.name,roles:ST.PARTY_ROLES.filter(x=>v.roles.includes(x)).join(','),aliases:'',main_phone:'',memo:'',is_active:'Y'};
      const a=await hrAppend('S27',rec); if(!a.ok) return {ok:false,error:hrSaveFailText(a)};
      return {ok:true,result:{...rec,party_id:a.id,created_at:hrToday(),updated_at:''}};
    }});
}

// ── 코드값(인력 코드) ───────────────────────────────────────────────────────
// cat = role | industry | project_type. 이름만 입력받고 코드(RL-001 …)는 자동으로 붙인다. 반환: {name,code_id} 또는 null
async function hqNewCode(cat,opts={}){
  const label=HQ_CODE_LABEL[cat]||cat;
  return hqModal({title:`${label} 새로 등록`,help:'등록하면 바로 선택됩니다. 코드 번호는 자동으로 붙습니다. 이름 변경·사용 중지는 설정 화면의 코드 관리에서 합니다.',
    fields:[{id:'name',label:`${label} 이름`,kind:'text',required:true,value:opts.name||''}].concat(cat==='industry'?[{id:'sector',label:'분야',kind:'chips',single:true,options:ST.SECTORS,value:[],required:true}]:[]),
    save:async v=>{
      if(!S10_CODE_PREFIX[cat]) return {ok:false,error:'알 수 없는 코드군입니다.'};
      // v4.6.0: 인력 코드는 DB(hr_code)에 등록한다(DB 함수 hr_code_add — 번호 발급과 같은 이름 확인을 DB 가 한다. 두 사람이 동시에 등록해도 번호가 겹치지 않는다).
      let d;
      try{ await authSbReady(); const r=cat==='industry'?await sb().rpc('industry_add',{p_name:v.name,p_sector:v.sector[0]}):await sb().rpc('hr_code_add',{p_cat:cat,p_name:v.name}); if(r.error){ const i=dbErrInfo(r.error); return {ok:false,error:i.kind==='perm'?'권한 없음 — '+i.msg:i.kind==='net'?'통신 오류 — 인터넷 연결을 확인한 뒤 다시 시도해 주세요.':'저장하지 못했습니다. 사유: '+i.msg}; } d=r.data||{}; }
      catch(e){ return {ok:false,error:'통신 오류 — 인터넷 연결을 확인한 뒤 다시 시도해 주세요.'}; }
      if(d.existed) return {ok:false,error:String(d.is_active??'Y').trim().toUpperCase()==='N'?`사용 중지된 같은 이름(${d.name})이 있습니다. 설정 화면의 코드 관리에서 「다시 사용」으로 바꿔 주세요.`:`같은 이름(${d.name})이 이미 있습니다. 목록에서 선택해 주세요.`};
      try{ await hrCodeMap(true); }catch(e){}                       // 코드 지도를 다시 읽어 새 코드가 바로 이름↔코드 변환에 쓰이게 한다
      return {ok:true,result:{name:d.name,code_id:d.code_id}};
    }});
}

// 선택 목록(select) 끝에 「+ 새로 등록」 항목을 붙인다. 이미 있으면 다시 붙이지 않는다.
function hqAddNewOption(sel,text){ if(!sel||sel.querySelector(`option[value="${HQ_NEW}"]`)) return; const o=document.createElement('option'); o.value=HQ_NEW; o.textContent=text||'+ 새로 등록…'; sel.appendChild(o); }
