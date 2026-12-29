// HFC sb.js v4.2.0 — Supabase 연결 · 로그인 사용자 정보 (설계서 auth-permission-phase1-design v0.1 §5, 사용자 승인 2026-12-28)
// 원칙: ① 이 파일에 넣는 값은 Supabase 주소와 공개용 키뿐이다(서버용 키·비밀 값 금지). ② 세션은 이 탭(sessionStorage)에만 둔다.
//       ③ 실제 차단은 DB 접근 규칙이 한다. 화면의 표시 제어는 편의 기능이다.
// 의존: 외부 라이브러리 @supabase/supabase-js(버전 고정, 각 html 에서 이 파일보다 먼저 읽는다).
const SB_URL='https://bwpekylypijfdptyabsc.supabase.co';                 // 운영 프로젝트 주소(배포 전 확정)
const SB_KEY='sb_publishable_Vyc4WilTp-mXn--qwTLdfw_occ6I-Me';     // 공개용 키(배포 전 확정)
const SB_LOGIN_DOMAIN='hfc.internal';      // 직원 ID 뒤에 붙이는 내부 도메인(서버 기능 user-admin 과 같은 값)
const SB_ID_RE=/^[a-z][a-z0-9]{3,19}$/;    // 직원 ID: 영문 소문자로 시작, 영문 소문자·숫자 4~20자
let _sb=null;
function sb(){
  if(_sb) return _sb;
  if(!(window.supabase&&window.supabase.createClient)) throw new Error('연결 모듈을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로 고침해 주세요.');
  const store={getItem:k=>{ try{ return sessionStorage.getItem(k); }catch(e){ return null; } },setItem:(k,v)=>{ try{ sessionStorage.setItem(k,v); }catch(e){} },removeItem:k=>{ try{ sessionStorage.removeItem(k); }catch(e){} }};
  _sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{storage:store,storageKey:'hfc_sb',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
  return _sb;
}
const sbEmail=id=>String(id||'').trim().toLowerCase()+'@'+SB_LOGIN_DOMAIN;
// 비밀번호 기준(D2 승인 2026-12-28): 10자 이상, 영문과 숫자 포함. 같은 기준을 Supabase 설정에서도 강제한다.
function sbPwCheck(pw){
  pw=String(pw||'');
  if(pw.length<10) return '비밀번호는 10자 이상이어야 합니다.';
  if(!/[A-Za-z]/.test(pw)||!/[0-9]/.test(pw)) return '영문과 숫자를 모두 포함해야 합니다.';
  if(pw.length>72) return '비밀번호는 72자 이하여야 합니다.';
  return '';
}
// 로그인 사용자 정보: {ok:true, me} 또는 {ok:false, why:'nosession'|'noprofile'|'inactive'|'error', msg}
async function sbMeLoad(){
  let uid='';
  try{
    const {data,error}=await sb().auth.getSession();
    if(error) return {ok:false,why:'error',msg:error.message||String(error)};
    if(!data||!data.session) return {ok:false,why:'nosession'};
    uid=data.session.user.id;
    const u=await sb().from('app_user').select('user_id,login_id,user_name,role_code,is_active,must_change_pw').eq('user_id',uid).maybeSingle();
    if(u.error) return {ok:false,why:'error',msg:u.error.message||String(u.error)};
    if(!u.data) return {ok:false,why:'noprofile'};
    if(!u.data.is_active) return {ok:false,why:'inactive'};
    const me={...u.data,role_name:u.data.role_code,lock_minutes:10};
    if(!me.must_change_pw){   // 비밀번호 변경 전에는 다른 표를 읽을 수 없다(DB 규칙)
      const r=await sb().from('app_role').select('role_name').eq('role_code',me.role_code).maybeSingle();
      if(r.data&&r.data.role_name) me.role_name=r.data.role_name;
      const s=await sb().from('app_setting').select('setting_value').eq('setting_key','lock_minutes').maybeSingle();
      const m=parseInt(s.data&&s.data.setting_value,10); if(m>=1&&m<=120) me.lock_minutes=m;
      // v4.1.0: 화면별 권한(js/perm.js). 읽지 못하면 로그인 사용자 정보를 확정하지 않는다(권한 없이 화면을 열지 않는다).
      const pm=await permLoad(me.role_code);
      if(!pm.ok) return {ok:false,why:'error',msg:'권한 정보를 읽지 못했습니다: '+pm.msg};
      me.perms=pm.perms;
    }
    return {ok:true,me};
  }catch(e){ return {ok:false,why:'error',msg:e.message||String(e)}; }
}
// 서버 기능 호출: 실패하면 서버가 반환한 사유를 그대로 돌려준다(뭉뚱그린 문구로 덮지 않는다).
async function sbFn(name,body){
  try{
    const {data,error}=await sb().functions.invoke(name,{body});
    if(error){
      let msg=error.message||String(error);
      try{ const ctx=error.context; if(ctx&&typeof ctx.json==='function'){ const j=await ctx.json(); if(j&&j.error) msg=j.error; } }catch(e){}
      return {ok:false,msg};
    }
    if(data&&data.error) return {ok:false,msg:data.error};
    return {ok:true,data:data||{}};
  }catch(e){ return {ok:false,msg:e.message||String(e)}; }
}
// DB 의 일시(UTC)를 한국시간 'YYYY-MM-DD HH:mm' 으로 바꾼다. 읽을 수 없는 값은 그대로 돌려준다. (v4.1.0 — 관리 기록·등록일이 9시간 이르게 보이던 문제)
function sbKst(ts){ const d=new Date(ts); if(!ts||isNaN(d)) return String(ts||''); return new Date(d.getTime()+9*3600*1000).toISOString().slice(0,16).replace('T',' '); }

// v4.2.0 DB 백업 상태 판정(설계서 §9.1 — 마지막 백업이 2일 이상 지나면 관리자 알림). 대시보드 알림과 설정 화면 「DB 백업·복원」이 같은 판정을 쓴다.
// lastOkAt: app_setting.backup_last_at(마지막 성공 일시), lastJson: app_setting.backup_last_result, nowMs: 현재 시각
// 반환: {level:'ok'|'never'|'failed'|'late', days, text, key} — key 는 알림 지우기용(날짜가 바뀌면 다시 나타난다)
const BK_LATE_DAYS=2;
function bkState(lastOkAt,lastJson,nowMs){
  let last=null; try{ last=lastJson?JSON.parse(lastJson):null; }catch(e){ last=null; }
  const day=new Date(nowMs+9*3600*1000).toISOString().slice(0,10);
  const ok=lastOkAt?new Date(lastOkAt).getTime():NaN;
  if(last&&last.ok===false&&(isNaN(ok)||new Date(last.at).getTime()>ok))
    return {level:'failed',days:isNaN(ok)?null:Math.floor((nowMs-ok)/86400000),text:'마지막 백업('+sbKst(last.at)+')이 실패했습니다. 사유: '+(last.error||'확인하지 못했습니다'),key:'bk|failed|'+day};
  if(isNaN(ok)) return {level:'never',days:null,text:'DB 백업이 아직 한 번도 실행되지 않았습니다.',key:'bk|never|'+day};
  const days=Math.floor((nowMs-ok)/86400000);
  if(days>=BK_LATE_DAYS) return {level:'late',days,text:'마지막 DB 백업('+sbKst(lastOkAt)+') 이후 '+days+'일이 지났습니다. 자동 백업이 멈춘 것으로 보입니다.',key:'bk|late|'+day};
  return {level:'ok',days,text:'',key:''};
}
