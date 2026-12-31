// HFC auth.js v5.0.0 — 자체 로그인 관문 · 세션 · 자동 잠금 (설계서 auth-permission-phase1-design v0.1 §5, phase5-google-login-removal-design v0.1 §4.2)
// 원칙: ① 직원 ID·비밀번호 로그인이 유일한 관문이다. ② v5.0.0(Phase 5): 구글 로그인(시트 연결)을 삭제했다 — 화면은 구글에 접속하지 않는다.
//       ③ 마지막 입력 후 N분(기본 10, 설정 화면에서 지정)이 지나면 화면을 가리고 세션을 폐기한다. ④ 잠금 해제 = 비밀번호 재입력(4자리 번호 폐지, D3).
// 의존: sb.js(sb·sbMeLoad·sbFn·sbEmail·sbPwCheck), perm.js(permLevel·permHome·permWhy) — 모두 호출 시점에만 사용한다.
// v4.1.0(1-B): 화면 관문을 권한표 기준으로 교체(설계서 §8). 권한 없는 화면은 이용할 수 있는 첫 화면으로 이동하고 사유를 표시한다.
// 이전 판(v2.11.0): 구글 로그인 + 4자리 번호(security-login-design v0.1). §3.4·§3.5는 Phase 1 설계서 D3으로 대체.
let ME=null;   // 로그인 사용자 {user_id,login_id,user_name,role_code,role_name,is_active,must_change_pw,lock_minutes,perms}
const AUTH={sbWaiters:[],idleMin:10,warned:false,locked:false,lastAct:Date.now(),timer:null,stage:'',busy:false};
const _ss=(k,v)=>{ try{ if(v===undefined) return sessionStorage.getItem(k); if(v===null) sessionStorage.removeItem(k); else sessionStorage.setItem(k,v); }catch(e){} return null; };
const _ls=(k,v)=>{ try{ if(v===undefined) return localStorage.getItem(k); if(v===null) localStorage.removeItem(k); else localStorage.setItem(k,v); }catch(e){} return null; };
const _esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// ── 세션 복원 ───────────────────────────────────────────────
function authRestore(){
  _ss('hfc_tok',null); _ls('hfc_email',null);   // v5.0.0: 이전 버전이 남긴 구글 열쇠 · 구글 메일 주소 기록을 지운다
  if(_ls('hfc_lock')){ _ss('hfc_me',null); return; }   // 어느 탭에서든 잠겼으면 이 탭도 잠금
  try{ const m=JSON.parse(_ss('hfc_me')||'null'); if(m&&m.user_id&&m.is_active&&!m.must_change_pw) ME=m; }catch(e){}
}
function sbOk(){ return !!ME&&!!ME.is_active&&!ME.must_change_pw&&!_ls('hfc_lock'); }      // 자체 로그인 통과
function authOk(){ return sbOk(); }
function authIsAdmin(){ return sbOk()&&ME.role_code==='ADMIN'; }
function authMe(){ return ME; }
function authWho(){ return ME?`${ME.user_name} (${ME.role_name||ME.role_code})`:''; }
function authEmail(){ return authWho(); }   // 과거 호환(메뉴 하단·설정 화면의 .hfc-who): 구글 메일 주소 대신 이름(역할)

// ── 외부에서 쓰는 관문 ───────────────────────────────────────
// authSbReady: 자체 로그인이 끝날 때까지 기다린다. v5.0.0(Phase 5): 구글 로그인(시트 연결) 관문 authReady · signIn · authFetch 는 삭제했다.
function authSbReady(){
  if(sbOk()) return Promise.resolve(true);
  return new Promise(res=>{ AUTH.sbWaiters.push(res); authShow(); });
}

// ── 자체 로그인 ─────────────────────────────────────────────
// 틀린 횟수(5회 → 5분 차단). 새로고침·새 탭으로 초기화되지 않도록 localStorage에 둔다.
function _pf(){ try{ return JSON.parse(_ls('hfc_pwfail')||'{}'); }catch(e){ return {}; } }
function pwLockLeft(){ const f=_pf(); return f.until&&f.until>Date.now()?f.until-Date.now():0; }
function pwFail(){ const f=_pf(); const n=(f.until&&f.until<=Date.now()?0:(f.n||0))+1; _ls('hfc_pwfail',JSON.stringify(n>=5?{n:0,until:Date.now()+5*60000}:{n,until:0})); return n; }
function pwReset(){ _ls('hfc_pwfail',null); }
function _whyMsg(r){
  if(r.why==='inactive') return '사용이 중지된 계정입니다. 관리자에게 문의해 주세요.';
  if(r.why==='noprofile') return '시스템에 등록되지 않은 계정입니다. 관리자에게 문의해 주세요.';
  if(r.why==='nosession') return '로그인 정보가 없습니다. 다시 로그인해 주세요.';
  return '사용자 정보를 읽지 못했습니다. ('+(r.msg||'원인 미확인')+')';
}
async function authSbLogin(){
  if(AUTH.busy) return;
  const idEl=document.getElementById('hfcId'), pwEl=document.getElementById('hfcPw'), btn=document.getElementById('hfcLoginBtn');
  const id=(idEl?idEl.value:'').trim().toLowerCase(), pw=pwEl?pwEl.value:'';
  if(!id||!pw) return authMsg('직원 ID와 비밀번호를 입력해 주세요.');
  const lk=pwLockLeft(); if(lk>0) return authMsg(`여러 번 틀려 ${Math.ceil(lk/60000)}분 뒤에 다시 시도할 수 있습니다.`);
  AUTH.busy=true; if(btn){ btn.disabled=true; btn.textContent='확인 중…'; } authMsg('');
  try{
    let r;
    try{ r=await sb().auth.signInWithPassword({email:sbEmail(id),password:pw}); }catch(e){ return authMsg(e.message||String(e)); }
    if(r.error){
      const m=String(r.error.message||''), code=String(r.error.code||'');
      if(/banned/i.test(m)||code==='user_banned') return authMsg('사용이 중지된 계정입니다. 관리자에게 문의해 주세요.');
      if(code==='invalid_credentials'||/invalid login credentials/i.test(m)){ const n=pwFail(); if(pwEl) pwEl.value=''; return authMsg(pwLockLeft()>0?'5번 틀려 5분간 입력이 막혔습니다.':`직원 ID 또는 비밀번호가 맞지 않습니다. (${n}/5)`); }
      return authMsg('로그인하지 못했습니다. ('+(m||'원인 미확인')+')');
    }
    pwReset(); _ls('hfc_login_id',id);
    const me=await sbMeLoad();
    if(!me.ok){ try{ await sb().auth.signOut({scope:'local'}); }catch(e){} return authMsg(_whyMsg(me)); }
    if(me.me.must_change_pw){ ME=me.me; return authRender('setpw'); }
    authSbDone(me.me);
  }finally{ AUTH.busy=false; const b=document.getElementById('hfcLoginBtn'); if(b){ b.disabled=false; b.textContent='로그인'; } }
}
// 최초 로그인·초기화 직후의 비밀번호 변경
async function authSetPw(){
  if(AUTH.busy) return;
  const a=document.getElementById('hfcNew').value, b=document.getElementById('hfcNew2').value;
  const bad=sbPwCheck(a); if(bad) return authMsg(bad);
  if(a!==b) return authMsg('새 비밀번호 두 개가 같지 않습니다.');
  AUTH.busy=true; const btn=document.getElementById('hfcSetBtn'); if(btn){ btn.disabled=true; btn.textContent='저장 중…'; } authMsg('');
  try{
    const r=await sb().auth.updateUser({password:a});
    if(r.error) return authMsg('비밀번호를 변경하지 못했습니다. ('+(r.error.message||'원인 미확인')+')');
    const d=await sbFn('user-admin',{action:'self_pw_done'});
    if(!d.ok) return authMsg('변경 완료 처리를 하지 못했습니다. ('+d.msg+')');
    const me=await sbMeLoad();
    if(!me.ok) return authMsg(_whyMsg(me));
    authSbDone(me.me);
  }finally{ AUTH.busy=false; const x=document.getElementById('hfcSetBtn'); if(x){ x.disabled=false; x.textContent='저장하고 시작'; } }
}
// 내 계정: 현재 비밀번호 확인 후 변경
async function authChangePw(oldPw,newPw){
  if(!sbOk()) return {ok:false,msg:'로그인이 필요합니다.'};
  const bad=sbPwCheck(newPw); if(bad) return {ok:false,msg:bad};
  if(oldPw===newPw) return {ok:false,msg:'현재 비밀번호와 다른 비밀번호를 입력해 주세요.'};
  try{
    const c=await sb().auth.signInWithPassword({email:sbEmail(ME.login_id),password:oldPw});
    if(c.error) return {ok:false,msg:/invalid/i.test(String(c.error.message||''))?'현재 비밀번호가 맞지 않습니다.':'확인하지 못했습니다. ('+c.error.message+')'};
    const r=await sb().auth.updateUser({password:newPw});
    if(r.error) return {ok:false,msg:'변경하지 못했습니다. ('+(r.error.message||'원인 미확인')+')'};
    return {ok:true,msg:'비밀번호를 변경했습니다.'};
  }catch(e){ return {ok:false,msg:e.message||String(e)}; }
}
function authSbDone(me){
  ME=me; _ss('hfc_me',JSON.stringify(me)); _ls('hfc_lock',null);
  AUTH.locked=false; AUTH.lastAct=Date.now(); _ls('hfc_act',String(AUTH.lastAct));
  AUTH.idleMin=me.lock_minutes||10; _ls('hfc_idle',String(AUTH.idleMin));
  if(authPageGate(true)) return;   // 로그인 직후: 이 화면을 볼 수 없으면 이용할 수 있는 첫 화면으로(사유 표시 없음, 설계서 §5.1)
  authPaintWho();
  const w=AUTH.sbWaiters; AUTH.sbWaiters=[]; w.forEach(r=>r(true));
  authHide();
}
function authPaintWho(){
  document.querySelectorAll('.hfc-who').forEach(e=>{ e.textContent=authWho(); });
  try{ if(typeof renderNav==='function'&&document.body&&document.body.dataset.page) renderNav(document.body.dataset.page); }catch(e){}
}
// 화면 관문(v4.1.0): 이 화면의 권한이 「비표시」이면 이용할 수 있는 첫 화면으로 이동한다. 이동을 시작했으면 true.
// quiet=true 는 로그인 직후(첫 화면 결정) — 사유를 표시하지 않는다. 주소를 직접 입력한 경우에는 사유를 표시한다(AT-PM-02).
function authPageGate(quiet){
  if(!ME||ME.role_code==='ADMIN'||!document.body) return false;
  if(permPending()) return false;   // 권한 정보를 아직 읽지 못함 — authVerify 가 읽은 뒤 다시 판정한다
  const p=document.body.dataset.page||'';
  if(!p||permCanView(p)) return false;
  const why=permWhy(p);
  document.documentElement.classList.add('hfc-lock');   // 이동할 때까지 화면을 가린다
  const go=()=>{
    const to=permHome(), here=location.pathname.split('/').pop()||'index.html';
    if(to===here){ document.documentElement.classList.remove('hfc-lock'); return; }   // 갈 곳이 지금 화면뿐이면 머문다(반복 이동 방지)
    if(!quiet) _ss('hfc_notice',why+' 이용할 수 있는 화면으로 이동했습니다.');
    location.replace(to);
  };
  if(typeof NAV_ITEMS==='undefined') document.addEventListener('DOMContentLoaded',go); else go();   // 메뉴 정의(nav.js)를 읽은 뒤에 이동 대상을 정한다
  return true;
}
// 저장된 정보로 화면을 먼저 열고, 실제 세션·계정 상태를 다시 확인한다(중지·역할 변경 반영).
async function authVerify(){
  const r=await sbMeLoad();
  if(r.ok){
    if(r.me.must_change_pw){ ME=r.me; _ss('hfc_me',null); return authRender('setpw'); }
    const changed=!ME||ME.role_code!==r.me.role_code||ME.user_name!==r.me.user_name||ME.role_name!==r.me.role_name||JSON.stringify(ME.perms||null)!==JSON.stringify(r.me.perms||null);   // 권한표가 바뀌면 메뉴를 다시 그린다
    ME=r.me; _ss('hfc_me',JSON.stringify(r.me)); AUTH.idleMin=r.me.lock_minutes||10; _ls('hfc_idle',String(AUTH.idleMin));
    if(authPageGate()) return;
    if(changed) authPaintWho();
    return;
  }
  if(r.why==='error') return;   // 통신 오류로는 내보내지 않는다(데이터 접근은 DB 규칙이 막는다)
  ME=null; _ss('hfc_me',null);
  try{ await sb().auth.signOut({scope:'local'}); }catch(e){}
  authRender('sblogin',r.why==='nosession'?'':_whyMsg(r));
}

// ── 자동 잠금 시간(app_setting.lock_minutes) ────────────────
async function secStatus(){
  await authSbReady();
  try{
    const s=await sb().from('app_setting').select('setting_value').eq('setting_key','lock_minutes').maybeSingle();
    if(s.error) return {ok:false,msg:s.error.message};
    const m=parseInt(s.data&&s.data.setting_value,10);
    return {ok:true,minutes:(m>=1&&m<=120)?m:10};
  }catch(e){ return {ok:false,msg:e.message||String(e)}; }
}
async function secSetIdle(min){
  min=parseInt(min,10); if(!(min>=1&&min<=120)) return {ok:false,msg:'1~120분 사이로 입력해 주세요.'};
  if(!authIsAdmin()) return {ok:false,msg:'관리자만 변경할 수 있습니다.'};
  try{
    const r=await sb().from('app_setting').update({setting_value:String(min),updated_at:new Date().toISOString()}).eq('setting_key','lock_minutes').select();
    if(r.error) return {ok:false,msg:'저장하지 못했습니다. ('+r.error.message+')'};
    if(!r.data||!r.data.length) return {ok:false,msg:'저장하지 못했습니다. (변경 권한이 없거나 설정 행이 없습니다)'};
    AUTH.idleMin=min; _ls('hfc_idle',String(min)); if(ME){ ME.lock_minutes=min; _ss('hfc_me',JSON.stringify(ME)); }
    return {ok:true,msg:'저장했습니다. 다른 사용자는 다음 화면 이동부터 적용됩니다.'};
  }catch(e){ return {ok:false,msg:e.message||String(e)}; }
}

// ── 잠금·로그아웃 ───────────────────────────────────────────
function _dropAll(){
  ME=null; _ss('hfc_me',null);
  try{ sb().auth.signOut({scope:'local'}).catch(()=>{}); }catch(e){}
}
function authLock(fromStorage){
  if(AUTH.locked) return; AUTH.locked=true;
  if(!fromStorage) _ls('hfc_lock',String(Date.now()));
  _dropAll(); authWarn(false); authShow();
}
function authLockNow(){ authLock(false); }
function authLogout(){ _ls('hfc_lock',null); AUTH.locked=false; _dropAll(); authWarn(false); authShow(); }

// ── 유휴 감시 ───────────────────────────────────────────────
function authAct(){ const n=Date.now(); if(n-AUTH.lastAct<3000) return; AUTH.lastAct=n; _ls('hfc_act',String(n)); if(AUTH.warned) authWarn(false); }
function authTick(){
  if(!sbOk()) return;
  const lim=(AUTH.idleMin||10)*60000; const last=Math.max(AUTH.lastAct,parseInt(_ls('hfc_act'),10)||0); const idle=Date.now()-last;
  if(idle>=lim){ authLock(false); return; }
  authWarn(idle>=lim-60000);
}
function authWarn(on){
  AUTH.warned=!!on; let b=document.getElementById('hfcWarn');
  if(!on){ if(b) b.remove(); return; }
  if(b||!document.body) return;
  b=document.createElement('div'); b.id='hfcWarn';
  b.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147482000;background:#92400E;color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;box-shadow:0 6px 20px rgba(0,0,0,.25)';
  b.textContent='🔒 1분 뒤 화면이 잠깁니다 — 키보드나 마우스를 움직이면 연장됩니다';
  document.body.appendChild(b);
}
function authIdleStart(){
  if(AUTH.timer) return;
  const idle=parseInt(_ls('hfc_idle'),10); if(idle>=1&&idle<=120) AUTH.idleMin=idle;
  AUTH.timer=setInterval(authTick,5000);
  ['mousemove','mousedown','keydown','touchstart','wheel','scroll'].forEach(e=>addEventListener(e,authAct,{passive:true,capture:true}));
  addEventListener('storage',e=>{ if(e.key==='hfc_lock'&&e.newValue&&ME) authLock(true); });   // 다른 탭에서 잠기면 이 탭도 잠근다
}

// ── 화면(로그인·잠금·비밀번호 변경) ──────────────────────────
function authCss(){
  if(document.getElementById('hfcAuthCss')) return;
  const s=document.createElement('style'); s.id='hfcAuthCss';
  s.textContent=`html.hfc-lock body>*:not(#hfcAuth){visibility:hidden!important}
#hfcAuth{position:fixed;inset:0;z-index:2147483000;background:var(--bg,#F1F5F9);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit}
#hfcAuth .box{width:100%;max-width:360px;background:var(--surface,#fff);border:1px solid var(--border,#E2E8F0);border-radius:16px;padding:28px 24px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.08);color:var(--text,#1A202C)}
#hfcAuth h2{font-size:17px;margin:0 0 6px}#hfcAuth p{font-size:13px;color:var(--text2,#4A5568);margin:0 0 16px;line-height:1.5}
#hfcAuth .btn{width:100%;height:44px;padding:0 12px;border-radius:10px;border:none;background:var(--blue,#2563EB);color:#fff;font-size:14px;font-weight:600;cursor:pointer}
#hfcAuth .btn:disabled{opacity:.6;cursor:default}
#hfcAuth .lnk{display:inline-block;margin-top:12px;font-size:12px;color:var(--text3,#718096);cursor:pointer;background:none;border:none;text-decoration:underline}
#hfcAuth label{display:block;text-align:left;font-size:12px;font-weight:600;color:var(--text2,#4A5568);margin:0 0 4px}
#hfcAuth input{width:100%;box-sizing:border-box;height:44px;padding:0 12px;border:1px solid var(--border,#E2E8F0);border-radius:10px;font-size:15px;margin-bottom:12px;background:var(--surface,#fff);color:inherit}
#hfcAuth input:focus{outline:2px solid var(--blue,#2563EB);outline-offset:-1px}
#hfcAuth .help{font-size:12px;color:var(--text3,#718096);margin-top:10px;line-height:1.5}
#hfcAuth .msg{min-height:18px;font-size:12px;color:#DC2626;margin-top:8px;line-height:1.5}`;
  document.head.appendChild(s);
}
function authShow(){
  if(!sbOk()){
    if(ME&&ME.must_change_pw) return authRender('setpw');
    return authRender(_ls('hfc_lock')?'locked':'sblogin');
  }
  authHide();
}
function authHide(){ const o=document.getElementById('hfcAuth'); if(o) o.remove(); document.documentElement.classList.remove('hfc-lock'); }
function authMsg(t){ const m=document.getElementById('hfcMsg'); if(m) m.textContent=t||''; }
function authRender(stage,msg){
  if(!document.body){ document.addEventListener('DOMContentLoaded',()=>authRender(stage,msg)); return; }
  authCss(); AUTH.stage=stage; document.documentElement.classList.add('hfc-lock');
  let o=document.getElementById('hfcAuth'); if(!o){ o=document.createElement('div'); o.id='hfcAuth'; document.body.appendChild(o); }
  const savedId=_esc(_ls('hfc_login_id')||'');
  const form=`<form onsubmit="authSbLogin();return false"><label for="hfcId">직원 ID</label><input id="hfcId" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" value="${savedId}"><label for="hfcPw">비밀번호</label><input id="hfcPw" type="password" autocomplete="current-password"><button class="btn" id="hfcLoginBtn" type="submit">로그인</button></form><div class="help">비밀번호를 잊었으면 관리자에게 초기화를 요청해 주세요.</div>`;
  let body='';
  if(stage==='sblogin') body=`<h2>🏢 HFC 경영관리</h2><p>직원 ID와 비밀번호를 입력해 주세요.</p>${form}`;
  else if(stage==='locked') body=`<h2>🔒 화면이 잠겼습니다</h2><p>사용이 없어 잠겼습니다.<br>비밀번호를 입력하면 이전 화면으로 돌아갑니다.</p>${form}`;
  else if(stage==='setpw') body=`<h2>🔑 새 비밀번호 설정</h2><p>처음 로그인했거나 비밀번호가 초기화되었습니다.<br>10자 이상, 영문과 숫자를 포함해 주세요.</p><form onsubmit="authSetPw();return false"><label for="hfcNew">새 비밀번호</label><input id="hfcNew" type="password" autocomplete="new-password"><label for="hfcNew2">새 비밀번호 확인</label><input id="hfcNew2" type="password" autocomplete="new-password"><button class="btn" id="hfcSetBtn" type="submit">저장하고 시작</button></form>`;
  const out=stage==='sblogin'||stage==='locked'?'':'<button class="lnk" onclick="authLogout()">로그아웃</button>';
  o.innerHTML=`<div class="box">${body}<div class="msg" id="hfcMsg" role="alert">${_esc(msg||'')}</div>${out}</div>`;
  const f=document.getElementById(stage==='setpw'?'hfcNew':(savedId?'hfcPw':'hfcId')); if(f) setTimeout(()=>f.focus(),50);
}

// ── 시작 ────────────────────────────────────────────────────
authRestore();
if(!sbOk()){ document.documentElement.classList.add('hfc-lock'); if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',authShow); else authShow(); }
else if(!authPageGate()){ authVerify(); }
authIdleStart();
