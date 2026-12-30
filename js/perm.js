// HFC perm.js v4.8.0 — 권한 조회 · 메뉴 표시 판정 · 화면 관문 판정 · 보기 전용 표시 (설계서 auth-permission-phase1-design v0.1 §7·§8, 사용자 승인 2026-12-28)
// 원칙: ① 권한은 역할 × 화면 묶음 단위(BR-PM-01). 화면의 권한 = 그 화면이 속한 묶음의 권한.
//       ② 관리자는 전 화면 「보기·수정」(BR-PM-02). 등록되지 않은 화면(app_screen 에 없음)은 관리자만 이용한다.
//       ③ 데이터가 아직 구글 시트에 있는 화면(data_source='sheet')은 권한 값과 무관하게 관리자만 이용한다(BR-PM-05).
//       ④ 여기서 하는 표시 제어는 편의 기능이다. 실제 차단은 DB 접근 규칙(app_can)이 한다.
// 의존: sb.js(sb), auth.js(authMe — 호출 시점에만), nav.js(NAV_ITEMS — 호출 시점에만).
const PERM_LABEL={N:'비표시',V:'보기',E:'보기·수정'};

// 로그인 사용자의 화면별 권한을 읽는다. 관리자는 조회 없이 전체 허용(perms:null).
// 반환: {ok:true, perms:{화면코드:{lv:'N'|'V'|'E', src:'sheet'|'db', grp:'V'|'E'|'N'}}} 또는 {ok:false,msg}
async function permLoad(roleCode){
  if(roleCode==='ADMIN') return {ok:true,perms:null};
  try{
    const [s,p]=await Promise.all([
      sb().from('app_screen').select('screen_code,group_code,data_source'),
      sb().from('app_role_perm').select('group_code,perm_level').eq('role_code',roleCode)]);
    if(s.error) return {ok:false,msg:s.error.message||String(s.error)};
    if(p.error) return {ok:false,msg:p.error.message||String(p.error)};
    const g={}; (p.data||[]).forEach(r=>{ g[r.group_code]=r.perm_level; });
    const perms={};
    (s.data||[]).forEach(r=>{ const grp=g[r.group_code]||'N'; perms[r.screen_code]={lv:r.data_source==='db'?grp:'N',src:r.data_source,grp}; });
    return {ok:true,perms};
  }catch(e){ return {ok:false,msg:e.message||String(e)}; }
}
function _permMe(){ return typeof authMe==='function'?authMe():null; }
// 권한 정보를 아직 읽지 못한 상태(이전 버전에서 넘어온 세션 등)인지 — 이때는 관문이 판정을 미룬다.
function permPending(){ const me=_permMe(); return !!me&&me.role_code!=='ADMIN'&&!me.perms; }
function permLevel(code){
  const me=_permMe(); if(!me) return 'N';
  if(me.role_code==='ADMIN') return 'E';
  const x=me.perms&&me.perms[code];
  return x?x.lv:'N';
}
// v4.8.0: 그 화면이 속한 묶음의 권한 값(N/V/E) — 화면의 자료 위치(시트/DB)와 무관하다. 다른 화면에서 「자금 묶음 권한이 있는가」를 볼 때 쓴다(예: permGroupLevel('cashflow')).
function permGroupLevel(code){
  const me=_permMe(); if(!me) return 'N';
  if(me.role_code==='ADMIN') return 'E';
  const x=me.perms&&me.perms[code];
  return x?x.grp:'N';
}
// 자금 묶음의 권한(프로젝트 손익 표시 · 포기 · 실주 일정 정리 · 대기 건 처리의 판정 — Phase 4 결정 D2 · D3)
function permFin(){ return permGroupLevel('cashflow'); }
function permCanView(code){ return permLevel(code)!=='N'; }
function permCanEdit(code){ return permLevel(code)==='E'; }
// 이용할 수 없는 사유(화면에 그대로 표시). 알 수 없는 것은 단정하지 않는다.
function permWhy(code){
  const me=_permMe(); const x=me&&me.perms&&me.perms[code];
  if(x&&x.src==='sheet'&&x.grp!=='N') return '데이터 이전이 끝난 뒤에 열리는 화면입니다.';
  if(!x) return '등록되지 않은 화면이어서 관리자만 이용할 수 있습니다.';
  return '이용 권한이 없는 화면입니다.';
}
// 이용할 수 있는 첫 화면(메뉴 순서 기준: 대시보드 → … → 업무 안내). 없으면 업무 안내.
function permHome(){
  if(typeof NAV_ITEMS!=='undefined'){ const f=NAV_ITEMS.find(x=>x[0]!=='sep'&&permCanView(x[0])); if(f) return f[3]; }
  return 'guide.html';
}
// 보기 전용 표시(공통 함수만 준비 — 화면별 적용은 그 화면을 DB로 이전하는 Phase 에서 한다).
// 권한이 「보기」이면 root 안의 [data-perm="edit"] 버튼·입력을 끄고, 버튼 바로 옆에 사유를 적는다. 끈 개수를 돌려준다.
function permApplyReadOnly(code,root){
  if(permLevel(code)!=='V') return 0;
  let n=0;
  (root||document).querySelectorAll('[data-perm="edit"]').forEach(el=>{
    if(el.dataset.permOff) return;
    el.disabled=true; el.dataset.permOff='1'; n++;
    if(el.tagName==='BUTTON'){
      const w=document.createElement('span'); w.className='perm-why';
      w.style.cssText='font-size:11px;color:var(--text3,#94A3B8);margin-left:6px;white-space:nowrap';
      w.textContent='보기 권한 — 수정은 관리자에게 요청';
      el.insertAdjacentElement('afterend',w);
    }
  });
  return n;
}
