// HFC hr-trash.js v5.8.0 — 삭제와 되돌리기: 삭제 확인 창(함께 지울 것 · 남는 것)과 삭제 보관함(되살리기 · 완전 삭제)
// 근거: 인력의뢰 빠른 처리 설계안 v0.4 §5.6 (승인 2027-01-02), DB 변경 020(db/017)
// 정한 것: ① 무엇을 지울지는 DB 함수가 정하고, 이 화면은 그 내용을 보여 준 뒤 삭제를 요청한다. ② 본 뒤에 달라졌으면 지우지 않고 바뀐 내용을 다시 보여 준다.
//          ③ 막힌 경우에는 사유와 푸는 방법을 함께 적는다. ④ 지운 내용은 30일 동안 보관함에서 되살릴 수 있고, 완전 삭제는 관리자만 한다.
// 쓰는 방법: trOpen('후보'|'발송 내역'|'의뢰'|'인력 등록'|'투입 기록', 번호, {after: 지운 뒤 할 일}) · trBox(의뢰 번호 또는 '', {after: 되살린 뒤 할 일})
// 의존: db.js(dbRpc · dbErrText), hr-ui.js(hrEsc · hrBusy · hrFileOk), common.js(toast)
const TR_DAYS=30;
const trErr=e=>/Could not find the function|PGRST202/.test(String(e&&e.msg||e))?'삭제 기능의 DB 준비가 끝나지 않았습니다. 안내서의 DB 준비(017_trash.sql)를 먼저 실행해 주세요.':e&&e.kind==='etc'?e.msg:dbErrText(e);
const TR_ASK={후보:'후보 삭제','발송 내역':'발송 내역 삭제',의뢰:'의뢰 삭제','인력 등록':'인력 등록 취소','투입 기록':'투입 기록 삭제'};
// 열린 창 하나. html 을 바꿔 가며 쓴다. 바깥을 눌러도 닫지 않는다(실수 방지)
function trModal(onClick){
  document.querySelectorAll('.hr-modal-ov[data-tr-ov]').forEach(x=>x.remove());
  const ov=document.createElement('div'); ov.className='hr-modal-ov'; ov.dataset.trOv='1'; ov.setAttribute('role','dialog'); ov.setAttribute('aria-modal','true'); document.body.appendChild(ov);
  const close=()=>{ document.removeEventListener('keydown',onKey,true); ov.remove(); }, onKey=ev=>{ if(ev.key==='Escape'){ ev.stopPropagation(); close(); } }; document.addEventListener('keydown',onKey,true);
  ov.addEventListener('click',ev=>{ const b=ev.target.closest('[data-trb]'); if(!b||b.disabled) return; if(b.dataset.trb==='close') close(); else hrBusy(b,()=>onClick(b)); });
  return {ov,close,draw:(html,wide)=>{ ov.innerHTML=`<div class="hr-modal"${wide?' style="max-width:640px"':''}>${html}</div>`; const f=ov.querySelector('[data-trb="close"]'); if(f&&f.focus) f.focus(); },msg:t=>{ const e=ov.querySelector('[data-tr-msg]'); if(e) e.textContent=t; }};
}
const trList=(t,L,attr)=>L&&L.length?`<div class="hr-lbl" style="margin-top:10px">${t}</div><ul style="margin:4px 0 0;padding-left:18px;line-height:1.6" ${attr}>${L.join('')}</ul>`:'';
const trDelLi=d=>`<li>${hrEsc(d.label)}${d.names?`: <b style="word-break:break-all">${hrEsc(d.names)}</b>`:''}${d.n>1||!d.names?` <span class="hr-sub">${hrEsc(d.n)}건</span>`:''}</li>`;
const trFiles=L=>L&&L.length?`<div class="hr-sub" style="margin-top:6px" data-tr-files>드라이브에 남아 있는 파일: ${L.map(f=>hrFileOk()&&/^https:\/\//.test(String(f.url||''))?`<a href="${hrEsc(f.url)}" target="_blank" rel="noopener">${hrEsc(f.name)}</a>`:hrEsc(f.name)).join(', ')}. 되살릴 일이 없을 때 드라이브에서 직접 삭제해 주세요.</div>`:'';

// ── 삭제 확인 ─────────────────────────────────────────────────────────────────
async function trOpen(kind,id,o={}){
  let p=null; const title=TR_ASK[kind], m=trModal(go), closeB='<button type="button" class="btn btn-secondary" data-trb="close">닫기</button>';
  const load=async note=>{
    m.draw(`<div class="hr-modal-title">${title}</div><div class="hr-empty"><span class="spinner"></span></div><div class="hr-row">${closeB}</div>`);
    try{ p=await dbRpc('hr_trash_preview',{p_kind:kind,p_id:id}); }catch(e){ m.draw(`<div class="hr-modal-title">${title}</div><div class="hr-notice err" data-tr-fail>${hrEsc(trErr(e))}</div><div class="hr-row" style="margin-top:12px">${closeB}</div>`); return; }
    if(p.block){ m.draw(`<div class="hr-modal-title">${title}: ${hrEsc(p.title)}</div><div class="hr-notice warn" data-tr-block>${hrEsc(p.block)}</div><div class="hr-row" style="margin-top:12px">${closeB}</div>`); return; }
    m.draw(`<div class="hr-modal-title" style="word-break:break-all">${title}: ${hrEsc(p.title)}</div>${note?`<div class="hr-notice warn" data-tr-note>${hrEsc(note)}</div>`:''}
      ${p.warn.length?`<div class="hr-notice warn" data-tr-warn>${p.warn.map(w=>`<div>${hrEsc(w)}</div>`).join('')}</div>`:''}
      ${trList(kind==='인력 등록'&&!p.del.some(d=>d.label.includes('새로 등록'))?'해제하는 것':'함께 삭제하는 것',p.del.map(trDelLi),'data-tr-del')}${trList('남는 것',p.keep.map(k=>`<li>${hrEsc(k)}</li>`),'data-tr-keep')}
      <div class="hr-help" style="margin-top:10px">${TR_DAYS}일 동안 「삭제 보관함」에서 되살릴 수 있습니다.</div><div class="hr-err" data-tr-msg style="margin-top:6px"></div>
      <div class="hr-row" style="margin-top:12px"><button type="button" class="btn btn-danger" data-trb="del">${kind==='인력 등록'?'등록 취소':'삭제'}</button>${closeB}</div>`);
  };
  async function go(){
    let r; m.msg('');
    try{ r=await dbRpc('hr_trash_delete',{p_kind:kind,p_id:id,p_seen:p.seen}); }catch(e){ if(e.kind==='conflict'){ await load(e.msg); return; } m.msg(trErr(e)); return; }
    m.close(); toast(`✓ ${kind==='인력 등록'?'등록을 취소했습니다':'삭제했습니다'}. ${TR_DAYS}일 안에 「삭제 보관함」에서 되살릴 수 있습니다`); if(o.after) await o.after(r);
  }
  await load();
}

// ── 삭제 보관함 ───────────────────────────────────────────────────────────────
async function trBox(reqId,o={}){
  let L=[]; const admin=hrFileOk(), closeB='<button type="button" class="btn btn-secondary" data-trb="close">닫기</button>', head=`<div class="hr-modal-title">삭제 보관함</div><div class="hr-help">${reqId?'이 의뢰에서 삭제한 내용입니다. ':''}삭제한 날부터 ${TR_DAYS}일이 지나면 완전히 삭제됩니다.</div>`;
  const m=trModal(async b=>{
    const id=Number(b.dataset.id), t=L.find(x=>x.trash_id===id); if(!t) return; m.msg('');
    if(b.dataset.trb==='back'){
      let r; try{ r=await dbRpc('hr_trash_restore',{p_trash_id:id}); }catch(e){ m.msg(trErr(e)); return; }
      toast(`✓ ${t.kind} 「${t.title}」을(를) 되살렸습니다`); await load(); if(r.notes&&r.notes.length) m.msg(r.notes.join(' ')); if(o.after) await o.after(r);
    } else if(b.dataset.trb==='purge'){
      if(!confirm(`${t.kind} 「${t.title}」을(를) 완전히 삭제합니다. 다시 되살릴 수 없습니다.\n드라이브의 파일은 남아 있으니 필요하면 직접 삭제해 주세요. 완전히 삭제할까요?`)) return;
      try{ await dbRpc('hr_trash_purge',{p_trash_id:id}); }catch(e){ m.msg(trErr(e)); return; } toast('✓ 완전히 삭제했습니다'); await load();
    }
  });
  const load=async()=>{
    m.draw(`${head}<div class="hr-empty"><span class="spinner"></span></div><div class="hr-row">${closeB}</div>`,true);
    try{ L=await dbRpc('hr_trash_list',{p_request_id:reqId||null})||[]; }catch(e){ m.draw(`${head}<div class="hr-notice err" data-tr-fail>${hrEsc(trErr(e))}</div><div class="hr-row" style="margin-top:12px">${closeB}</div>`,true); return; }
    const rows=L.map(t=>`<div class="hr-line-card" data-trash="${t.trash_id}"><div class="hr-row" style="justify-content:space-between;align-items:center"><span style="word-break:break-all"><span class="hr-badge gray">${hrEsc(t.kind)}</span> <b>${hrEsc(t.title)}</b>${!reqId&&t.kind!=='의뢰'&&t.alias?` <span class="hr-sub">${hrEsc(t.alias)}</span>`:''}</span>
        ${t.restored_at?'<span class="hr-badge green">되살림</span>':`<span class="hr-row" style="gap:6px"><button type="button" class="btn btn-primary btn-sm" data-trb="back" data-id="${t.trash_id}">되살리기</button>${admin?`<button type="button" class="btn btn-secondary btn-sm" data-trb="purge" data-id="${t.trash_id}">완전 삭제</button>`:''}</span>`}</div>
      <div class="hr-sub" style="margin-top:4px">${hrEsc([`${t.deleted_at} 삭제`,t.deleted_name,t.restored_at?`${t.restored_at} 되살림${t.restored_name?' ('+t.restored_name+')':''}`:`${t.until}까지 보관`].filter(Boolean).join(' · '))}</div>
      ${t.restored_at?'':`<div class="hr-sub" style="word-break:break-all">${hrEsc((t.info.del||[]).map(d=>`${d.label}${d.n>1?` ${d.n}건`:''}`).join(', '))}</div>${trFiles(t.info.files)}`}</div>`).join('');
    m.draw(`${head}<div style="margin-top:10px">${rows||'<div class="hr-empty" data-tr-none>보관 중인 내용이 없습니다.</div>'}</div><div class="hr-err" data-tr-msg style="margin-top:6px"></div><div class="hr-row" style="margin-top:12px">${closeB}</div>`,true);
  };
  await load();
}
