// tests/_sb_mock.js — Supabase 모의(playwright 경로 가로채기). 실제 연결 라이브러리(@supabase/supabase-js UMD)를 그대로 쓰고
// 서버 응답만 모의한다: 로그인(auth/v1), 표 조회·변경(rest/v1, 접근 규칙을 간이로 흉내), 서버 기능(functions/v1/user-admin 은 실제 소스의 handle 을 실행).
// 사용: NODE_PATH=<@supabase/supabase-js 가 설치된 node_modules> — UMD 파일 위치는 SB_UMD 환경 값 또는 NODE_PATH 에서 찾는다.
const fs=require('fs'),path=require('path'),os=require('os');
const SB_TEST_URL='https://test.supabase.co';
const ROOT=path.join(__dirname,'..');
function umdPath(){
  if(process.env.SB_UMD) return process.env.SB_UMD;
  for(const d of (process.env.NODE_PATH||'').split(path.delimiter).concat([path.join(ROOT,'node_modules')])){ const p=path.join(d,'@supabase/supabase-js/dist/umd/supabase.js'); if(d&&fs.existsSync(p)) return p; }
  throw new Error('@supabase/supabase-js UMD 파일을 찾지 못했습니다(SB_UMD 또는 NODE_PATH 지정)');
}
const UID={admin:'00000000-0000-4000-8000-00000000000a',sales:'00000000-0000-4000-8000-00000000000b',hr:'00000000-0000-4000-8000-00000000000c',off:'00000000-0000-4000-8000-00000000000d',fresh:'00000000-0000-4000-8000-00000000000e'};
function newState(){
  const u=(id,login,name,role,o={})=>({user_id:id,login_id:login,user_name:name,role_code:role,is_active:true,must_change_pw:false,memo:'',created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z',deactivated_at:null,...o});
  return {
    auth:[{id:UID.admin,email:'ceo01@hfc.internal',password:'adminpass2026',banned:false},{id:UID.sales,email:'hong01@hfc.internal',password:'salespass2026',banned:false},
          {id:UID.hr,email:'kim02@hfc.internal',password:'hrpassword2026',banned:false},{id:UID.off,email:'lee03@hfc.internal',password:'offpass20261',banned:true},
          {id:UID.fresh,email:'new04@hfc.internal',password:'TempPass2345',banned:false}],
    t:{app_user:[u(UID.admin,'ceo01','대표','ADMIN'),u(UID.sales,'hong01','홍길동','SALES'),u(UID.hr,'kim02','김영희','HR'),u(UID.off,'lee03','이철수','MGMT',{is_active:false}),u(UID.fresh,'new04','신입','SALES',{must_change_pw:true})],
       app_role:[{role_code:'ADMIN',role_name:'관리자',is_system:true,is_active:true,sort:1},{role_code:'SALES',role_name:'영업',is_system:false,is_active:true,sort:2},{role_code:'HR',role_name:'인사',is_system:false,is_active:true,sort:3},{role_code:'MGMT',role_name:'경영지원',is_system:false,is_active:true,sort:4}],
       app_setting:[{setting_key:'lock_minutes',setting_value:'10',updated_at:''}],
       app_audit_log:[]},
    calls:[],sessionsEnded:[],seq:0};
}
// ── 서버용(관리자) 클라이언트 모의: 서버 기능 소스가 쓰는 범위만 구현 ──
function fakeAdmin(S){
  const q=(table)=>{ const st={f:[],op:'select',val:null,single:false};
    const run=()=>{ const rows=S.t[table]||(S.t[table]=[]); const hit=r=>st.f.every(([k,v])=>String(r[k])===String(v));
      if(st.op==='insert'){ const v=Array.isArray(st.val)?st.val:[st.val]; v.forEach(x=>{ if(table==='app_audit_log') x={log_id:++S.seq,logged_at:new Date().toISOString(),...x}; if(table==='app_user') x={is_active:true,must_change_pw:true,memo:'',created_at:new Date().toISOString(),updated_at:new Date().toISOString(),deactivated_at:null,...x}; rows.push(x); }); return {data:null,error:null}; }
      if(st.op==='update'){ rows.filter(hit).forEach(r=>Object.assign(r,st.val)); return {data:null,error:null}; }
      const out=rows.filter(hit).map(r=>({...r})); return st.single?{data:out[0]||null,error:null}:{data:out,error:null}; };
    const b={select(){ return b; },eq(k,v){ st.f.push([k,v]); return b; },maybeSingle(){ st.single=true; return Promise.resolve(run()); },insert(v){ st.op='insert'; st.val=v; return b; },update(v){ st.op='update'; st.val=v; return b; },then(a,c){ return Promise.resolve(run()).then(a,c); }};
    return b; };
  return {from:q,
    rpc:async(n,a)=>{ if(n==='app_end_sessions'){ S.sessionsEnded.push(a.p_uid); return {error:null}; } return {error:{message:'no rpc'}}; },
    auth:{getUser:async tok=>{ const u=S.auth.find(x=>'tok-'+x.id===tok); return u?{data:{user:{id:u.id,email:u.email}},error:null}:{data:{user:null},error:{message:'invalid token'}}; },
      admin:{createUser:async({email,password})=>{ if(S.auth.some(x=>x.email===email)) return {data:{user:null},error:{message:'A user with this email address has already been registered'}}; const id='10000000-0000-4000-8000-'+String(++S.seq).padStart(12,'0'); S.auth.push({id,email,password,banned:false}); return {data:{user:{id,email}},error:null}; },
        updateUserById:async(id,a)=>{ const u=S.auth.find(x=>x.id===id); if(!u) return {error:{message:'User not found'}}; if(a.password) u.password=a.password; if(a.ban_duration) u.banned=a.ban_duration!=='none'; return {data:{user:{id}},error:null}; },
        deleteUser:async id=>{ S.auth=S.auth.filter(x=>x.id!==id); return {error:null}; }}}};
}
let _handle=null;
async function fnHandle(){
  if(_handle) return _handle;
  const src=fs.readFileSync(path.join(ROOT,'functions/user-admin/index.js'),'utf8').replace(/^import .*$/m,'');
  const tmp=path.join(os.tmpdir(),'hfc-user-admin-'+process.pid+'.mjs'); fs.writeFileSync(tmp,src);
  _handle=(await import('file://'+tmp)).handle; return _handle;
}
const J=(route,status,body)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
const session=u=>({access_token:'tok-'+u.id,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600*24*365,refresh_token:'ref-'+u.id,user:{id:u.id,aud:'authenticated',role:'authenticated',email:u.email,app_metadata:{},user_metadata:{},created_at:'2026-12-01T00:00:00Z'}});
// 브라우저 요청 1건 처리. 처리했으면 true.
async function handleRoute(route,S){
  const req=route.request(), u=req.url(); if(!u.startsWith(SB_TEST_URL)) return false;
  const url=new URL(u), m=req.method(), p=url.pathname;
  if(m==='OPTIONS'){ await route.fulfill({status:200,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'},body:'ok'}); return true; }
  let body=null; try{ body=JSON.parse(req.postData()||'null'); }catch(e){}
  const tok=(req.headers()['authorization']||'').replace(/^Bearer\s+/i,''); const me=S.auth.find(x=>'tok-'+x.id===tok)||null;
  const row=me?S.t.app_user.find(r=>r.user_id===me.id):null; const role=row&&row.is_active&&!row.must_change_pw?row.role_code:null;   // app_my_role()
  S.calls.push({m,p,q:url.search,body,by:me&&me.email});
  if(p==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password'){
    const a=S.auth.find(x=>x.email===body.email);
    if(!a||a.password!==body.password){ await J(route,400,{code:400,error_code:'invalid_credentials',msg:'Invalid login credentials'}); return true; }
    if(a.banned){ await J(route,400,{code:400,error_code:'user_banned',msg:'User is banned'}); return true; }
    await J(route,200,session(a)); return true; }
  if(p==='/auth/v1/token'){ if(me||body){ const a=S.auth.find(x=>'ref-'+x.id===(body&&body.refresh_token)); if(a){ await J(route,200,session(a)); return true; } } await J(route,400,{error_code:'refresh_token_not_found',msg:'Invalid Refresh Token'}); return true; }
  if(p==='/auth/v1/logout'){ await route.fulfill({status:204,headers:{'access-control-allow-origin':'*'},body:''}); return true; }
  if(p==='/auth/v1/user'){
    if(!me){ await J(route,401,{msg:'invalid JWT'}); return true; }
    if(m==='PUT'){ const pw=String(body.password||''); if(pw.length<10||!/[A-Za-z]/.test(pw)||!/[0-9]/.test(pw)){ await J(route,422,{code:422,error_code:'weak_password',msg:'Password should be at least 10 characters.'}); return true; } me.password=pw; }
    await J(route,200,session(me).user); return true; }
  if(p.startsWith('/rest/v1/')){
    const table=p.slice(9); let rows=(S.t[table]||[]).map(r=>({...r}));
    // 접근 규칙 간이 모의(db/001 과 같은 뜻): app_user = 본인 또는 관리자, app_audit_log = 관리자, 그 밖 = 역할이 있는 사용자
    if(!me) rows=[]; else if(table==='app_user') rows=rows.filter(r=>r.user_id===me.id||role==='ADMIN'); else if(table==='app_audit_log') rows=role==='ADMIN'?rows:[]; else if(!role) rows=[];
    for(const [k,v] of url.searchParams){ if(['select','order','limit'].includes(k)) continue; if(v.startsWith('eq.')) rows=rows.filter(r=>String(r[k])===v.slice(3)); }
    if(m==='PATCH'){ if(table==='app_setting'&&role==='ADMIN'){ rows.forEach(r=>{ const o=S.t[table].find(x=>x.setting_key===r.setting_key); Object.assign(o,body); Object.assign(r,body); }); } else rows=[]; await J(route,200,rows); return true; }
    if(m!=='GET'){ await J(route,403,{message:'permission denied for table '+table}); return true; }
    const ord=url.searchParams.get('order'); if(ord){ const [c,d]=ord.split('.'); rows.sort((a,b)=>(a[c]>b[c]?1:a[c]<b[c]?-1:0)*(d==='desc'?-1:1)); }
    const lim=parseInt(url.searchParams.get('limit'),10); if(lim) rows=rows.slice(0,lim);
    if((req.headers()['accept']||'').includes('vnd.pgrst.object')){ if(rows.length===1) await J(route,200,rows[0]); else await J(route,406,{code:'PGRST116',message:'JSON object requested, multiple (or no) rows returned',details:'The result contains '+rows.length+' rows'}); return true; }
    await J(route,200,rows); return true; }
  if(p==='/functions/v1/user-admin'){
    const h=await fnHandle(); const res=await h(new Request(u,{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify(body)}),{admin:fakeAdmin(S)});
    await route.fulfill({status:res.status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:await res.text()}); return true; }
  await J(route,404,{message:'모의에 없는 경로 '+p}); return true;
}
// 로그인된 상태로 시작하기 위한 주입 스크립트(관리자 기본). who: 'admin'|'sales'|...|null(로그아웃 상태)
function initScript(S,who){
  if(!who) return `try{sessionStorage.removeItem('hfc_me');sessionStorage.removeItem('hfc_sb');}catch(e){}`;
  const a=S.auth.find(x=>x.id===UID[who]), r=S.t.app_user.find(x=>x.user_id===a.id), rn=(S.t.app_role.find(x=>x.role_code===r.role_code)||{}).role_name;
  const me={user_id:r.user_id,login_id:r.login_id,user_name:r.user_name,role_code:r.role_code,is_active:r.is_active,must_change_pw:r.must_change_pw,role_name:rn,lock_minutes:10};
  return `try{if(!sessionStorage.getItem('hfc_test_init')){sessionStorage.setItem('hfc_test_init','1');sessionStorage.setItem('hfc_me',${JSON.stringify(JSON.stringify(me))});sessionStorage.setItem('hfc_sb',${JSON.stringify(JSON.stringify(session(a)))});}}catch(e){}`;
}
module.exports={SB_TEST_URL,UID,newState,handleRoute,initScript,umdPath,fakeAdmin,fnHandle};
