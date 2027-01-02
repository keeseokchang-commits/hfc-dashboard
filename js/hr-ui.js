// HFC hr-ui.js v5.3.0 — 인력 화면 공통 화면 도우미 (v4.6.0: DB 전환 — 읽기 실패 사유 표시, 보기 전용 표시, 이력서 파일 기능 제한 / Phase 3 설계서 §5.1·§5.3)
// 하는 일: HTML 이스케이프, 금액(원↔만원) 변환, 화면 읽기(탭 없음/읽기 실패 구분), 거래처 이름 찾기 등 세 화면이 같이 쓰는 작은 함수.
// 시트 값은 사람이 직접 고칠 수 있으므로 화면에 넣는 모든 값은 hrEsc 를 거친다.
// 의존: schema.js, common.js(toast), cmn-sheet.js(hrReadMany)

let pendingAuth=null;   // common.js 의 로그인 흐름이 쓰는 전역(기존 화면들이 페이지마다 선언하던 것을 이 파일이 대신 선언)
const hrEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hrQ=id=>document.getElementById(id);
// 금액: 시트에는 원(월 단가)으로 저장하고, 화면에서는 만원 단위로 보여 주고 입력받는다(프로그램 설계서 "금액(만원/월)", DB 물리 설계 "월 단가, 원").
function hrWonToMan(won){ const n=parseFloat(String(won??'').replace(/,/g,'')); return isNaN(n)?'':Math.round(n/1000)/10; }
function hrManToWon(man){ const t=String(man??'').replace(/,/g,'').trim(); if(t==='') return ''; const n=parseFloat(t); return isNaN(n)||n<0?NaN:Math.round(n*10000); }
function hrFmtMan(won){ const m=hrWonToMan(won); return m===''?'':m.toLocaleString('ko-KR',{maximumFractionDigits:1}); }
// 여러 라인의 단가를 한 칸에: 모두 같으면 그 값, 다르면 "최소~최대", 하나도 없으면 "-"
function hrRangeMan(wons){
  const v=wons.map(w=>hrWonToMan(w)).filter(x=>x!==''&&x>0); if(!v.length) return '-';
  const lo=Math.min(...v), hi=Math.max(...v); const f=x=>x.toLocaleString('ko-KR',{maximumFractionDigits:1});
  return lo===hi?f(lo):`${f(lo)}~${f(hi)}`;
}
// 화면이 여는 자료를 한 번에 읽는다. 반환 {state:'ok'|'notcut'|'fail', data:{키:행 배열}, tabs, message}
//   notcut = 인력 데이터 전환이 확정되지 않음 / fail = 읽기 실패(사유를 그대로 적는다 — 원인을 알 수 없는 것을 단정하지 않는다)
async function hrLoadScreen(keys){
  const r=await hrReadMany(keys);
  if(r.failed.length){
    const t=r.tabs[r.failed[0]]||{};
    return {state:t.status==='notcut'?'notcut':'fail',data:{},tabs:r.tabs,failed:r.failed,message:t.message||'데이터를 불러오지 못했습니다.'};
  }
  if(typeof hrStaleOff==='function') hrStaleOff();   // 화면을 다시 읽었다 = 최신 내용 — 동시 수정 뒤의 저장 잠금을 푼다
  // 같은 ID가 두 줄이면 뒤의 줄만 남긴다(수동 편집·재시도로 생긴 중복이 집계를 부풀리지 않게 — 기존 dedupe 관례)
  const data={}; keys.forEach(k=>{ data[k]=dedupe(r.tabs[k].rows,HEADERS[k][0]); });
  return {state:'ok',data,tabs:r.tabs,failed:[]};
}
const hrMap=(rows,idCol)=>new Map(rows.map(r=>[r[idCol],r]));
// 거래처 이름 — 대표 이름만 보여 준다(별칭이 아니라)
const hrPartyName=(pm,id)=>{ const p=pm.get(id); return p?p.name:(id||''); };
const hrPartyLabel=(pm,id)=>{ const p=pm.get(id); return p?`${p.name} (${id})`:(id||''); };  // 이름 + 거래처 ID. 이력서 JSON의 source_party_id를 화면에서 확인하기 위함
// 화면 상태 안내(전환 전/읽기 실패)를 한 곳에서 그린다
function hrShowLoadProblem(el,state,message){
  const link=state==='notcut'?'':' <button class="btn btn-secondary btn-sm" onclick="hrRelogin()">다시 불러오기</button>';
  el.innerHTML=`<div class="hr-notice err">${hrEsc(message)}${link}</div>`;
}
async function hrRelogin(){ if(typeof loadAll==='function') loadAll(); else location.reload(); }
// 버튼 중복 클릭 방지
// v2.11.2: 처리 중에는 버튼 안에 돌아가는 표시와 「처리 중…」을 보여 준다(끝나면 원래 글자로 복원)
async function hrBusy(btn,fn){ if(btn.disabled) return; const html=btn.innerHTML; btn.disabled=true; const spin='<span class="spinner btn-spin"></span> 처리 중…'; btn.innerHTML=spin; const spinNow=btn.innerHTML; try{ return await fn(); } finally{ btn.disabled=false; if(btn.isConnected&&btn.innerHTML===spinNow) btn.innerHTML=html; } }   // v3.6.2(#29): 처리 중 글자가 호출한 쪽에서 바뀌었으면(숨김→숨김 해제) 되돌리지 않는다
const hrYes=v=>String(v??'').trim().toUpperCase()==='Y';
// 쉼표 목록 ↔ 배열
const hrSplit=s=>String(s??'').split(',').map(x=>x.trim()).filter(Boolean);
// 저장 실패 문구 — 사유를 구분해 그대로 보여 준다(동시 수정 · 대상 없음 · 권한 없음 · 통신 오류 · 그 밖의 DB 거절). 사유를 모르면 기본 문구.
function hrSaveFailText(r){ return (r&&['CONFLICT','READ_FAIL','NOT_FOUND','PERM','NET','WRITE_FAIL'].includes(r.code)&&r.message)?r.message:'저장하지 못했습니다. 다시 시도해 주세요.'; }

// 금액 입력칸 표준(2026-10-12 사용자 지정): 금액을 넣는 칸(class="hr-amt")은 입력하는 즉시 천 단위 쉼표를 찍어 자릿수 실수를 막는다.
// 만원 단위 칸은 소수 한 자리까지(예: 700.5). 쉼표는 저장 전에 hrManToWon 이 지운다.
function hrFmtAmt(raw,decimals){
  let t=String(raw??'').replace(/[^\d.]/g,''); const i=t.indexOf('.');
  let ip=i<0?t:t.slice(0,i), dp=i<0?null:t.slice(i+1).replace(/\./g,'').slice(0,decimals);
  ip=ip.replace(/^0+(?=\d)/,''); ip=ip.replace(/\B(?=(\d{3})+(?!\d))/g,',');
  return dp===null?ip:(decimals>0?ip+'.'+dp:ip);
}
document.addEventListener('input',ev=>{
  const el=ev.target; if(!el.classList||!el.classList.contains('hr-amt')) return;
  const dec=parseInt(el.dataset.dec||'1',10); const pos=el.selectionStart; const before=el.value.slice(0,pos).replace(/,/g,'').length;
  const f=hrFmtAmt(el.value,dec); if(f===el.value) return; el.value=f;
  let n=0,c=0; for(;c<f.length&&n<before;c++){ if(f[c]!==',') n++; } try{ el.setSelectionRange(c,c); }catch(e){}
});

// ── v4.6.0 보기 전용 표시 · 이력서 파일 기능 제한(Phase 3 설계서 §5.3, 결정 D4) ─────────────
// ① 권한이 「보기」이면 등록 · 저장 · 단계 변경 · 삭제 버튼을 끄고 버튼 옆에 사유를 적는다. 상세 화면의 입력칸도 끈다(목록의 조회 조건은 그대로 쓴다).
// ② 동시 수정으로 거절된 뒤에는 「최신 내용 보기」 전까지 같은 버튼을 끈다(cmn-sheet.js hrStaleOn).
// ③ 이력서 파일(올리기 · 열기 · 「이력서 등록」 화면)은 이력서 파일 처리(3-C) 전까지 관리자만 이용한다.
// v5.8.0 후보 표시(활용·개선 설계안 §4 Phase 3): 금융 경력 · 단가대 · 예정 투입 · 이름만 등록. v 는 cmnPersonViews 의 한 사람
function hrFinText(v){ const t=cmnFinanceText(v.finance); return t?hrEsc(t):'<span class="hr-sub">없음</span>'; }
const hrBandText=v=>v.band?` · ${hrEsc(v.band)} 단가대`:'';
const hrNameOnly=v=>v.nameOnly?'<span class="hr-badge gray">이름만 등록</span> ':'';
const hrAsgPeriod=a=>`${hrEsc(cmnDate(a.start_date)?a.start_date:a.start_ym||'?')} ~ ${hrEsc(cmnAssignEnd(a)||'미정')}`;
function hrPlanText(v){ return v.plans.map(a=>`<div class="hr-sub" data-plan>${cmnAssignPlan(a)?'예정':'시작 전'}: ${hrEsc(a.project_name||a.client_name||'-')} (${hrAsgPeriod(a)})</div>`).join(''); }
// 화면은 내용을 여러 번 다시 그리므로, 화면이 바뀔 때마다 다시 적용한다. 여기서 하는 것은 표시이며 실제 차단은 DB 접근 규칙이 한다.
const HR_RO_WHY='보기 권한 — 수정은 관리자에게 요청';
const HR_STALE_WHY='최신 내용을 확인한 뒤 저장할 수 있습니다';
const HR_FILE_WHY='이력서 파일은 구글 드라이브에서 관리합니다. 대표에게 요청해 주세요.';   // v5.0.0(Phase 5 결정 D2)
const HR_RO={stale:false,timer:0,
  ids:['btnNewReq','btnAddLine','btnCancel','btnCloseDo','btnDeleteReq','btnEstimate','btnFail','btnPromote','btnReopen','btnSaveInfo','btnSaveMemo','btnDeleteContact','btnDeleteParty','btnHideParty',
       'btnNewParty','btnSaveContact','btnSaveParty','btnCopy','btnShare','btnMail','btnSend','btnUndoSend','btnReplied','btnRepliedUndo','btnFill','prmDo','prmEstDo','btnBasic','btnReg'],
  onclick:['newContact','addLine','saveInfo','saveMemo','doClose','deleteReq','reopenReq','openClosePanel','openPromote','openEstimatePanel','doPromote','doEstimate','newParty','saveParty','saveContact','deleteParty','deleteContact','toggleHideParty','pasteFill'],
  act:['cancelLine','deleteLine','restoreLine','saveLine','addRole','delItem','editCar','revertCar','rvApply','rvDismiss','saveBasis','saveCar','saveContact','saveGrade','saveManual','saveRating',
       'delCt','editCt','editCur','endCur','reopenCur','fixCur','delAsg','saveCt','saveCur','saveTouch','register'],
  // 상세 화면: 입력칸도 끈다. keep = 조회 조건으로 쓰는 칸(그대로 둔다)
  inputs:{stf_req_detail:['askKind','askExtra','askText'],stf_cand_detail:[],party:['fSearch','fRole','fHidden'],stf_cand_add:'f'}};
function hrRoPage(){ return (typeof document!=='undefined'&&document.body&&document.body.dataset.page)||''; }
// 지금 이 화면이 보기 전용인가(권한 「보기」). 권한 정보를 아직 읽지 못했으면 판정을 미룬다.
function hrRoView(){ if(typeof permLevel!=='function'||(typeof permPending==='function'&&permPending())) return false; return permLevel(hrRoPage())==='V'; }
// 이력서 파일 「열기」를 쓸 수 있는가 — 관리자만(드라이브 주소로 가는 링크이며, 구글 드라이브는 대표 계정만 열 수 있다. Phase 5 결정 D2)
function hrFileOk(){ return typeof authIsAdmin==='function'&&authIsAdmin(); }
function hrRoIsEdit(el){
  if(el.dataset.perm==='edit') return true; if(el.dataset.perm==='view') return false;
  if(el.id&&HR_RO.ids.includes(el.id)) return true;
  const oc=el.getAttribute('onclick')||''; const fn=(oc.match(/^\s*([A-Za-z_$][\w$]*)/)||[])[1]; if(fn&&HR_RO.onclick.includes(fn)) return true;
  if(el.dataset.act&&HR_RO.act.includes(el.dataset.act)) return true;
  if(el.dataset.oact||el.dataset.cact) return true;
  if(el.dataset.rs&&['pick','reply'].includes(el.dataset.rs)) return true;
  if(el.dataset.up||el.dataset.rd||el.dataset.rc) return true;   // v5.4.0 이력서 올리기 · 매입처 변경 · 올리기 취소, v5.6.0 추천 · 고객 답신
  return false;
}
function hrRoWhy(el,text){   // 꺼진 버튼 묶음의 마지막 버튼 바로 옆에 사유를 한 번 적는다
  let nx=el.nextElementSibling; while(nx&&nx.classList.contains('perm-why')) nx=nx.nextElementSibling;
  if(nx&&nx.dataset&&nx.dataset.roOff) return;   // 다음 버튼도 꺼져 있으면 그 버튼 뒤에 적는다
  const cur=el.nextElementSibling;
  if(cur&&cur.classList.contains('perm-why')){ if(cur.textContent!==text) cur.textContent=text; return; }
  const w=document.createElement('span'); w.className='perm-why'; w.dataset.roWhy='1';
  w.style.cssText='font-size:11px;color:var(--text3,#94A3B8);margin-left:6px;line-height:1.4'; w.textContent=text;
  el.insertAdjacentElement('afterend',w);
}
function hrRoApply(){
  if(typeof document==='undefined') return; const main=document.querySelector('main'); if(!main) return;
  const page=hrRoPage(), view=hrRoView(), lock=view||HR_RO.stale, why=view?HR_RO_WHY:HR_STALE_WHY;
  if(lock){
    main.querySelectorAll('button').forEach(el=>{
      if(el.id==='hrStaleBtn'||!hrRoIsEdit(el)) return;
      if(!el.dataset.roOff){ if(el.disabled) return; el.dataset.roOff=view?'view':'stale'; }
      if(!el.disabled) el.disabled=true;
    });
    main.querySelectorAll('button[data-ro-off]').forEach(el=>hrRoWhy(el,why));
    main.querySelectorAll('a.btn[href^="candidate-add.html"]').forEach(a=>{ if(a.dataset.roOff) return; a.dataset.roOff=view?'view':'stale'; a.dataset.href=a.getAttribute('href'); a.removeAttribute('href'); a.setAttribute('aria-disabled','true'); a.style.opacity='.5'; a.style.pointerEvents='none'; hrRoWhy(a,why); });
  }
  if(view){
    const keep=HR_RO.inputs[page];
    if(keep!==undefined) main.querySelectorAll('input,select,textarea').forEach(el=>{
      if(el.dataset.perm==='view'||el.closest('#hrStale')) return;
      if(keep==='f'?/^f[A-Z]/.test(el.id||''):keep.includes(el.id)) return;
      if(el.dataset.roOff){ if(!el.disabled) el.disabled=true; return; }   // 화면이 다시 켠 칸은 다시 끈다
      if(el.disabled) return;
      el.disabled=true; el.dataset.roOff='view';
    });
    main.querySelectorAll('[data-newrole],[data-newsp]').forEach(el=>{ if(el.style.display!=='none') el.style.display='none'; });   // 「+ 새로 등록」(코드 · 거래처 즉시 등록)
  }
}
// 동시 수정 뒤의 저장 잠금 표시(cmn-sheet.js 가 부른다). 풀 때는 잠금으로 끈 것만 되돌린다(보기 권한으로 끈 것은 그대로).
function hrRoStale(on){
  HR_RO.stale=!!on;
  if(on){ hrRoApply(); return; }
  if(typeof document==='undefined') return;
  document.querySelectorAll('[data-ro-off="stale"]').forEach(el=>{
    delete el.dataset.roOff;
    if(el.tagName==='A'){ if(el.dataset.href) el.setAttribute('href',el.dataset.href); el.removeAttribute('aria-disabled'); el.style.opacity=''; el.style.pointerEvents=''; } else el.disabled=false;
    const w=el.nextElementSibling; if(w&&w.dataset&&w.dataset.roWhy) w.remove();
  });
}
function hrRoSchedule(){ if(HR_RO.timer) return; HR_RO.timer=setTimeout(()=>{ HR_RO.timer=0; hrRoApply(); },30); }
if(typeof window!=='undefined'&&typeof MutationObserver!=='undefined'){
  window.addEventListener('load',()=>{
    const main=document.querySelector('main'); if(!main) return;
    new MutationObserver(hrRoSchedule).observe(main,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
    hrRoApply();
  });
}
