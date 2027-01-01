// tests/_sb_mock.js — Supabase 모의(playwright 경로 가로채기). 실제 연결 라이브러리(@supabase/supabase-js UMD)를 그대로 쓰고
// 서버 응답만 모의한다: 로그인(auth/v1), 표 조회·변경(rest/v1, 접근 규칙을 간이로 흉내), 서버 기능(functions/v1/user-admin·backup 은 실제 소스의 handle 을 실행, backup 의 구글 시트는 tests/_gs_fake.js 모의).
// 사용: NODE_PATH=<@supabase/supabase-js 가 설치된 node_modules> — UMD 파일 위치는 SB_UMD 환경 값 또는 NODE_PATH 에서 찾는다.
const fs=require('fs'),path=require('path'),os=require('os');
const SB_TEST_URL='https://test.supabase.co';
const {newGoogle}=require('./_gs_fake');
const ROOT=path.join(__dirname,'..');
function umdPath(){
  if(process.env.SB_UMD) return process.env.SB_UMD;
  for(const d of (process.env.NODE_PATH||'').split(path.delimiter).concat([path.join(ROOT,'node_modules')])){ const p=path.join(d,'@supabase/supabase-js/dist/umd/supabase.js'); if(d&&fs.existsSync(p)) return p; }
  throw new Error('@supabase/supabase-js UMD 파일을 찾지 못했습니다(SB_UMD 또는 NODE_PATH 지정)');
}
const UID={admin:'00000000-0000-4000-8000-00000000000a',sales:'00000000-0000-4000-8000-00000000000b',hr:'00000000-0000-4000-8000-00000000000c',off:'00000000-0000-4000-8000-00000000000d',fresh:'00000000-0000-4000-8000-00000000000e'};
// 화면 묶음·화면·역할별 권한의 초기 값은 db/*.sql 에서 읽는다(시험용 값을 따로 적지 않는다 — SQL 이 바뀌면 시험도 따라간다).
function seedFromSql(){
  const sql=fs.readdirSync(path.join(ROOT,'db')).filter(f=>f.endsWith('.sql')).sort().map(f=>fs.readFileSync(path.join(ROOT,'db',f),'utf8')).join('\n');
  const groups=[...sql.matchAll(/\('(G-[A-Z]+)','([^']*)',(true|false),(\d+)\)/g)].map(m=>({group_code:m[1],group_name:m[2],is_fixed:m[3]==='true',sort:+m[4]}));
  let screens=[...sql.matchAll(/\('([a-z_]+)','([^']*)','(G-[A-Z]+)','(sheet|db)'\)/g)].map(m=>({screen_code:m[1],screen_name:m[2],group_code:m[3],data_source:m[4]}));
  // v5.0.0(db/013): 화면 등록의 삭제와 자료 위치 변경을 반영한다 — 운영 DB 의 상태와 같게.
  [...sql.matchAll(/delete from public\.app_screen where screen_code in \(([^)]*)\)/g)].forEach(m=>{ const del=[...m[1].matchAll(/'([a-z_]+)'/g)].map(x=>x[1]); screens=screens.filter(x=>!del.includes(x.screen_code)); });
  [...sql.matchAll(/update public\.app_screen set data_source = '(sheet|db)' where screen_code = '([a-z_]+)'/g)].forEach(m=>{ screens.filter(x=>x.screen_code===m[2]).forEach(x=>{ x.data_source=m[1]; }); });
  const perms=[...sql.matchAll(/\('([A-Z]+)','(G-[A-Z]+)','([NVE])','초기 값'\)/g)].map(m=>({role_code:m[1],group_code:m[2],perm_level:m[3],updated_at:'2026-12-01T00:00:00Z',updated_by:'초기 값'}));
  const bk=[...sql.matchAll(/\('((?:app|sales|hr|fin|close)_[a-z_]+)',(\d+)\)/g)].map(m=>({table_name:m[1],sort:+m[2]})).sort((a,b)=>a.sort-b.sort);   // db/004 백업 대상 목록
  return {groups,screens,perms,bk};
}
const HMM=require('./_migrate/migrate-hr.js');   // v4.5.0 인력 데이터 이전(표 이름 · 열 형식)
const SCHM=require('../js/schema.js');     // v4.6.0 인력 표 정의(열 · 허용값 · 참조 · 삭제 허용 표)
const FMM=require('./_migrate/migrate-fin.js');   // v4.7.0 자금 데이터 이전(표 이름 · 열 형식)
global.CLOSE_KINDS=SCHM.CLOSE_KINDS; global.CLOSE_SPEC=SCHM.CLOSE_SPEC; const CLM=require('../js/close.js');   // v4.9.0 마감 잠금의 판정 함수(화면과 같은 것)
function newState(){
  const seed=seedFromSql();
  const u=(id,login,name,role,o={})=>({user_id:id,login_id:login,user_name:name,role_code:role,is_active:true,must_change_pw:false,memo:'',created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z',deactivated_at:null,...o});
  return {
    auth:[{id:UID.admin,email:'ceo01@hfc.internal',password:'adminpass2026',banned:false},{id:UID.sales,email:'hong01@hfc.internal',password:'salespass2026',banned:false},
          {id:UID.hr,email:'kim02@hfc.internal',password:'hrpassword2026',banned:false},{id:UID.off,email:'lee03@hfc.internal',password:'offpass20261',banned:true},
          {id:UID.fresh,email:'new04@hfc.internal',password:'TempPass2345',banned:false}],
    t:{app_user:[u(UID.admin,'ceo01','대표','ADMIN'),u(UID.sales,'hong01','홍길동','SALES'),u(UID.hr,'kim02','김영희','HR'),u(UID.off,'lee03','이철수','MGMT',{is_active:false}),u(UID.fresh,'new04','신입','SALES',{must_change_pw:true})],
       app_role:[{role_code:'ADMIN',role_name:'관리자',is_system:true,is_active:true,sort:1},{role_code:'SALES',role_name:'영업',is_system:false,is_active:true,sort:2},{role_code:'HR',role_name:'인사',is_system:false,is_active:true,sort:3},{role_code:'MGMT',role_name:'경영지원',is_system:false,is_active:true,sort:4}],
       app_setting:[{setting_key:'lock_minutes',setting_value:'10',updated_at:''},{setting_key:'close.tax_offset',setting_value:'2',updated_at:''},{setting_key:'close.fin_offset',setting_value:'7',updated_at:''},{setting_key:'close.start_ym',setting_value:'2026-12',updated_at:''},{setting_key:'backup_last_at',setting_value:'',updated_at:''},{setting_key:'backup_last_result',setting_value:'',updated_at:''},
                    {setting_key:'sales_source',setting_value:'sheet',updated_at:''},{setting_key:'sales_migrate_last',setting_value:'',updated_at:''},{setting_key:'sales_compare_last',setting_value:'',updated_at:''},
                    ...SCHM.STD_KEYS.map(([k,v])=>({setting_key:'std.'+k,setting_value:v,updated_at:''})),   // v5.2.0 수주 기준(db/014)
                    {setting_key:'sales_cutover_last',setting_value:'',updated_at:''},{setting_key:'hr_source',setting_value:'sheet',updated_at:''},{setting_key:'hr_migrate_last',setting_value:'',updated_at:''},{setting_key:'hr_compare_last',setting_value:'',updated_at:''},{setting_key:'hr_cutover_last',setting_value:'',updated_at:''},{setting_key:'fin_source',setting_value:'sheet',updated_at:''},{setting_key:'fin_migrate_last',setting_value:'',updated_at:''},{setting_key:'fin_compare_last',setting_value:'',updated_at:''},{setting_key:'fin_cutover_last',setting_value:'',updated_at:''},...SCHM.HR_SETTING_KEYS.map(k=>({setting_key:'hr.'+k,setting_value:'',updated_at:''})),...['mm_round_digit','mm_mode','cut_unit','cut_mode','lab_ins_ei_rate','lab_ins_ia_rate','lab_ins_expense','lab_ins_min'].map(k=>({setting_key:'calc.'+k,setting_value:'',updated_at:''}))],   // v4.4.0 db/007   // v4.3.0 db/006
       sales_pipeline:[],sales_project:[],sales_estimate:[],sales_history:[],sales_grade_rate:[],sales_followup:[],
       ...Object.fromEntries(HMM.HM_KEYS.map(k=>[HMM.hmTable(k),[]])),   // v4.5.0 db/008 인력 표 19개
       ...Object.fromEntries(FMM.FM_KEYS.map(k=>[FMM.fmTable(k),[]])),   // v4.7.0 db/010 자금 표 11개
       close_done:[],close_reopen:[],close_log:[],   // v4.9.0 db/012 마감 표 3개
       app_backup_table:seed.bk,
       app_screen_group:seed.groups,app_screen:seed.screens,app_role_perm:seed.perms,
       app_audit_log:[]},
    calls:[],sessionsEnded:[],seq:0,closeToday:null,   // closeToday: 마감 판정의 「오늘」(YYYY-MM-DD). 비우면 실제 한국시간 오늘

    google:null,bkEnv:null,bkNow:null};   // v4.2.0 서버 기능 backup: 구글 시트 모의·환경 값·현재 시각(시험이 바꿀 수 있다)
}
// ── 서버용(관리자) 클라이언트 모의: 서버 기능 소스가 쓰는 범위만 구현 ──
// 표의 열 순서(모의): 행이 있으면 첫 행의 키, 없으면 알려진 열
const BK_COLS={app_audit_log:['log_id','logged_at','actor_id','actor_name','action','target','before_value','after_value'],
  // v4.3.0 영업 표(db/006)의 열 — 행이 없을 때 백업 탭의 열 이름 줄에 쓴다
  sales_pipeline:['pipeline_id','opportunity','client','end_client','probability','contract_amount','expected_start','expected_end','payment_cycle','status','memo','created_at','biz_type','updated_at','updated_by','route_party_id','industry','is_preinvest'],   // v5.2.0 끝 3칸(db/014)
 
  sales_project:['project_id','project_name','client','end_client','contract_amount','start_date','end_date','status','payment_terms','pipeline_id','memo','updated_at','updated_by'],
  sales_estimate:['estimate_id','pipeline_id','comp_type','item_name','grade','grade_set_id','qty','unit_price','buy_price','amount','mm','start_date','end_date','memo','created_at','mm_round','cut_unit','cut_mode','buy_mm_round','buy_cut_unit','buy_cut_mode','mm_mode','buy_mm_mode','updated_at','updated_by'],
  sales_history:['hist_id','changed_at','pipeline_id','target','old_value','new_value','reason','source'],
  sales_grade_rate:['set_id','set_name','grade','sell_price','buy_price','description','is_default','updated_at','sort'],
  sales_followup:['followup_id','pipeline_id','kind','to_status','status','requested_by','requested_at','done_by','done_at','memo']};
// v4.3.0 DB 함수 sales_migrate_load(db/006)의 간이 모의 — 화면 시험용. 실제 SQL 의 동작은 tests/db_sales.mjs·db_migrate.mjs(PostgreSQL 엔진)가 확인한다.
// 값은 DB 가 돌려주는 모양으로 바꿔 둔다(정수·숫자 = 숫자, 빈 날짜·빈 숫자 = null).
const MG=require('./_migrate/migrate.js');
function mgLoadMock(S,data,who){
  if(S.mgFail) return {error:{message:S.mgFail}};
  if((S.t.app_setting.find(x=>x.setting_key==='sales_source')||{}).setting_value==='db') return {error:{message:'전환이 확정되어 이전을 다시 실행할 수 없습니다.'}};
  const now=new Date().toISOString(), counts={};
  for(const k of ['S01','S03','S11','S12','S14']){ if(!Array.isArray(data&&data[k])) return {error:{message:k+' 시트의 내용이 없습니다. 미리보기부터 다시 실행해 주세요.'}}; }
  for(const k of ['S01','S03','S11','S12','S14']){ const T=MG.MG_TABS[k];
    S.t[T.table]=data[k].map(r=>{ const o={}; BK_COLS[T.table].forEach(c=>{ if(c==='updated_at'&&k!=='S11'){ o[c]=now; return; } if(c==='updated_by'){ o[c]='데이터 이전'; return; }
      const ty=T.types[c], v=r[c]===undefined?'':r[c]; o[c]=ty==='int'?Number(v||0):ty==='num'?(v===''?null:Number(v)):ty==='date'?(v===''?null:v):String(v); }); return o; });
    if(k==='S11') S.t[T.table].forEach((o,i)=>{ o.sort=i+1; });   // v4.4.0: 시트의 행 순서 = 표시 순서
    counts[k]=S.t[T.table].length; }
  S.t.sales_followup=[];
  const res={at:now,by:who.user_name,counts};
  S.t.app_setting.find(x=>x.setting_key==='sales_migrate_last').setting_value=JSON.stringify(res);
  S.t.app_audit_log.push({log_id:++S.seq,logged_at:now,actor_id:who.user_id,actor_name:who.user_name,action:'영업 데이터 이전',target:'시트 → DB',before_value:'',after_value:JSON.stringify(counts)});
  return {data:res};
}
function bkCols(S,t){ const r=(S.t[t]||[])[0]; if(r) return Object.keys(r); if(BK_COLS[t]) return BK_COLS[t]; const k=HMM.HM_KEYS.find(x=>HMM.hmTable(x)===t); if(k) return HMM.hmCols(k).map(c=>c.name); const f=FMM.FM_KEYS.find(x=>FMM.fmTable(x)===t); return f?FMM.fmCols(f).map(c=>c.name).concat(['touched_at','touched_by']):[]; }   // v4.5.0: 인력 표의 열은 js/schema.js 에서
function fakeAdmin(S){
  const q=(table)=>{ const st={f:[],op:'select',val:null,single:false};
    const run=()=>{ const rows=S.t[table]||(S.t[table]=[]); const hit=r=>st.f.every(([k,v])=>String(r[k])===String(v));
      if(st.op==='insert'){ const v=Array.isArray(st.val)?st.val:[st.val]; v.forEach(x=>{ if(table==='app_audit_log') x={log_id:++S.seq,logged_at:new Date().toISOString(),...x}; if(table==='app_user') x={is_active:true,must_change_pw:true,memo:'',created_at:new Date().toISOString(),updated_at:new Date().toISOString(),deactivated_at:null,...x}; rows.push(x); }); return {data:null,error:null}; }
      if(st.op==='update'){ rows.filter(hit).forEach(r=>Object.assign(r,st.val)); return {data:null,error:null}; }
      const out=rows.filter(hit).map(r=>({...r})); return st.single?{data:out[0]||null,error:null}:{data:out,error:null}; };
    const b={select(){ return b; },eq(k,v){ st.f.push([k,v]); return b; },maybeSingle(){ st.single=true; return Promise.resolve(run()); },insert(v){ st.op='insert'; st.val=v; return b; },update(v){ st.op='update'; st.val=v; return b; },then(a,c){ return Promise.resolve(run()).then(a,c); }};
    return b; };
  return {from:q,
    rpc:async(n,a)=>{ if(n==='app_end_sessions'){ S.sessionsEnded.push(a.p_uid); return {error:null}; }
      // v4.2.0 백업·복원 DB 함수(db/004)의 간이 모의 — 화면 시험용. 실제 SQL 의 동작은 tests/backup_fn.mjs(PostgreSQL 엔진)가 확인한다.
      const reg=S.t.app_backup_table||[]; const txt=v=>v===null||v===undefined?null:String(v);
      if(n==='app_backup_list') return {data:reg.map(t=>({table_name:t.table_name,sort:t.sort,rows:(S.t[t.table_name]||[]).length})),error:null};
      if(n==='app_backup_read'){ if(!reg.some(t=>t.table_name===a.p_table)) return {data:null,error:{message:'백업 대상 목록에 없는 표입니다: '+a.p_table}}; const rows=S.t[a.p_table]||[]; const cols=bkCols(S,a.p_table); return {data:{cols,rows:rows.map(r=>cols.map(c=>txt(r[c])))},error:null}; }
      if(n==='app_restore_tables'){ const d=a.p_data, out={tables:{},reissue:[],removed:[]}; const next={};
        for(const t of reg){ if(!d[t.table_name]) continue; const {cols,rows}=d[t.table_name]; const old=S.t[t.table_name]||[]; const sample=old[0]||{};
          let objs=rows.map(r=>Object.fromEntries(cols.map((c,i)=>[c,typeof sample[c]==='boolean'?r[i]==='true':typeof sample[c]==='number'&&r[i]!==null?Number(r[i]):r[i]])));
          if(t.table_name==='app_user'){ out.reissue=objs.filter(o=>!S.auth.some(x=>x.id===o.user_id)).map(o=>o.login_id); objs=objs.filter(o=>S.auth.some(x=>x.id===o.user_id)); out.removed=old.filter(o=>!rows.some(r=>r[cols.indexOf('user_id')]===o.user_id)).map(o=>({user_id:o.user_id,login_id:o.login_id})); }
          next[t.table_name]=objs; out.tables[t.table_name]={backup:rows.length,restored:objs.length,deleted:0}; }
        const users=next.app_user||S.t.app_user; if(!users.some(u=>u.role_code==='ADMIN'&&u.is_active)) return {data:null,error:{message:'복원하면 사용 중인 관리자가 한 명도 남지 않습니다. 복원을 취소했습니다.'}};
        Object.assign(S.t,next); return {data:out,error:null}; }
      return {error:{message:'no rpc'}}; },
    auth:{getUser:async tok=>{ const u=S.auth.find(x=>'tok-'+x.id===tok); return u?{data:{user:{id:u.id,email:u.email}},error:null}:{data:{user:null},error:{message:'invalid token'}}; },
      admin:{createUser:async({email,password})=>{ if(S.auth.some(x=>x.email===email)) return {data:{user:null},error:{message:'A user with this email address has already been registered'}}; const id='10000000-0000-4000-8000-'+String(++S.seq).padStart(12,'0'); S.auth.push({id,email,password,banned:false}); return {data:{user:{id,email}},error:null}; },
        updateUserById:async(id,a)=>{ const u=S.auth.find(x=>x.id===id); if(!u) return {error:{message:'User not found'}}; if(a.password) u.password=a.password; if(a.ban_duration) u.banned=a.ban_duration!=='none'; return {data:{user:{id}},error:null}; },
        deleteUser:async id=>{ S.auth=S.auth.filter(x=>x.id!==id); return {error:null}; }}}};
}
const _handle={};
async function fnHandle(name='user-admin'){
  if(_handle[name]) return _handle[name];
  const src=fs.readFileSync(path.join(ROOT,'functions/'+name+'/index.js'),'utf8').replace(/^import .*$/m,'');
  const tmp=path.join(os.tmpdir(),'hfc-'+name+'-'+process.pid+'.mjs'); fs.writeFileSync(tmp,src);
  _handle[name]=(await import('file://'+tmp)).handle; return _handle[name];
}
// v4.2.0 서버 기능 backup 의 환경: 구글 시트 모의와 환경 값. 시험이 S.bkEnv 를 바꿔 「등록되지 않은 값」 상황을 만들 수 있다.
function bkDeps(S){
  if(!S.google) S.google=newGoogle();
  if(!S.bkEnv) S.bkEnv={GOOGLE_SA_JSON:S.google.saJson,BACKUP_SHEET_DAILY:'DAILY',BACKUP_SHEET_WEEKLY:'WEEKLY',BACKUP_CRON_SECRET:'cron-secret-0123456789abcdef'};
  return {admin:fakeAdmin(S),env:S.bkEnv,fetch:S.google.fetch,now:()=>S.bkNow?new Date(S.bkNow):new Date()};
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
  if(p==='/rest/v1/rpc/sales_migrate_load'){   // v4.3.0: 관리자만(db/006)
    if(role!=='ADMIN'){ await J(route,400,{code:'P0001',message:'관리자만 실행할 수 있습니다.'}); return true; }
    const r=mgLoadMock(S,body&&body.p_data,row); if(r.error) await J(route,400,{code:'P0001',message:r.error.message}); else await J(route,200,r.data); return true; }
  if(p.startsWith('/rest/v1/rpc/close_')){   // v4.9.0: 마감 함수(db/012)의 간이 모의 — 실제 SQL 은 tests/db_close.mjs 가 PostgreSQL 엔진에서 확인한다
    const r=closeRpc(S,p.slice(13),body||{},row,role);
    if(r.error) await J(route,r.status||400,{code:r.code||'P0001',message:r.error}); else await J(route,200,r.data); return true; }
  if(p.startsWith('/rest/v1/rpc/fin_migrate_')){   // v4.7.0: 자금 이전 함수(db/010)의 간이 모의 — 실제 SQL 은 tests/db_fin.mjs 가 PostgreSQL 엔진에서 확인한다
    const r=finMigrateRpc(S,p.slice(13),body||{},row,role); if(r.error) await J(route,400,{code:'P0001',message:r.error}); else await J(route,200,r.data); return true; }
  if(p.startsWith('/rest/v1/rpc/fin_')){   // v4.8.0: 자금 저장 · 전환 함수(db/011)의 간이 모의 — 실제 SQL 은 tests/db_fin_cutover.mjs 가 PostgreSQL 엔진에서 확인한다
    const r=finRpc(S,p.slice(13),body||{},row,role);
    if(r.error) await J(route,r.status||400,{code:r.code||'P0001',message:r.error}); else await J(route,200,r.data); return true; }
  if(p.startsWith('/rest/v1/rpc/hr_migrate_')){   // v4.5.0: 인력 이전 함수(db/008)의 간이 모의 — 실제 SQL 은 tests/db_hr.mjs 가 PostgreSQL 엔진에서 확인한다
    const r=hrMigrateRpc(S,p.slice(13),body||{},row,role); if(r.error) await J(route,400,{code:'P0001',message:r.error}); else await J(route,200,r.data); return true; }
  if(p.startsWith('/rest/v1/rpc/hr_')){   // v4.6.0: 인력 저장 · 전환 · 승격 함수(db/008 · db/009)의 간이 모의 — 실제 SQL 은 tests/db_hr.mjs · db_hr_cutover.mjs 가 PostgreSQL 엔진에서 확인한다
    const r=hrRpc(S,p.slice(13),body||{},row,role);
    if(r.error) await J(route,r.status||400,{code:r.code||'P0001',message:r.error}); else await J(route,200,r.data); return true; }
  if(CLASS_RPC.has(p.slice(13))&&p.startsWith('/rest/v1/rpc/')){   // v5.2.0: 통로 회사 · 업종 · 수주 기준(db/014)의 간이 모의 — 실제 SQL 은 tests/db_class.mjs
    const r=classRpc(S,p.slice(13),body||{},row,role);
    if(r.error) await J(route,r.status||400,{code:r.code||'P0001',message:r.error}); else await J(route,200,r.data); return true; }
  if(p.startsWith('/rest/v1/rpc/sales_')){   // v4.4.0: 영업 저장 함수(db/006 · db/007)의 간이 모의 — 실제 SQL 은 tests/db_sales.mjs · db_cutover.mjs 가 PostgreSQL 엔진에서 확인한다
    const r=salesRpc(S,p.slice(13),body||{},row,role);
    if(r.error) await J(route,r.status||400,{code:r.code||'P0001',message:r.error}); else await J(route,200,r.data); return true; }
  if(p.startsWith('/rest/v1/')){
    const table=p.slice(9); let rows=(S.t[table]||[]).map(r=>({...r}));
    // 접근 규칙 간이 모의(db/001 과 같은 뜻): app_user = 본인 또는 관리자, app_audit_log = 관리자, 그 밖 = 역할이 있는 사용자
    if(!me) rows=[]; else if(table==='app_user') rows=rows.filter(r=>r.user_id===me.id||role==='ADMIN'); else if(table==='app_audit_log') rows=role==='ADMIN'?rows:[]; else if(!role) rows=[];
    else if(table.startsWith('hr_')&&role!=='ADMIN'){ const lv=g=>(S.t.app_role_perm.find(x=>x.role_code===role&&x.group_code===g)||{}).perm_level||'N'; if(lv('G-HR')==='N'&&!(table==='hr_code'&&lv('G-SALES')!=='N')) rows=[]; }   // v4.5.0 db/008
    else if(table==='close_log') rows=role==='ADMIN'?rows:[];   // v4.9.0 db/012
    else if(table.startsWith('close_')&&role!=='ADMIN'){ const lv=g=>(S.t.app_role_perm.find(x=>x.role_code===role&&x.group_code===g)||{}).perm_level||'N'; if(lv('G-FIN')==='N'&&lv('G-DASH')==='N') rows=[]; }
    else if(table.startsWith('fin_')&&role!=='ADMIN'){ const lv=g=>(S.t.app_role_perm.find(x=>x.role_code===role&&x.group_code===g)||{}).perm_level||'N'; if(lv('G-FIN')==='N'&&lv('G-DASH')==='N'&&!(table==='fin_setting'&&lv('G-SALES')!=='N')) rows=[]; }   // v4.7.0 db/010 fin_can_view
    else if(table.startsWith('sales_')&&role!=='ADMIN'){ const lv=g=>(S.t.app_role_perm.find(x=>x.role_code===role&&x.group_code===g)||{}).perm_level||'N'; if(!['G-SALES','G-FIN','G-DASH'].some(g=>lv(g)!=='N')) rows=[]; }   // v4.3.0 db/006 sales_can_view
    for(const [k,v] of url.searchParams){ if(['select','order','limit','offset'].includes(k)) continue; if(v.startsWith('eq.')) rows=rows.filter(r=>String(r[k])===v.slice(3)); else if(v.startsWith('in.(')){ const set=v.slice(4,-1).split(',').map(x=>x.replace(/^"|"$/g,'')); rows=rows.filter(r=>set.includes(String(r[k]))); } }
    // v4.1.0 권한표·역할 이름 변경(db/001 접근 규칙과 기록 트리거, db/003 역할 이름 기록과 같은 뜻)
    if(m==='PATCH'&&(table==='app_role_perm'||table==='app_role')){
      const log=(action,target,b,a)=>S.t.app_audit_log.push({log_id:++S.seq,logged_at:new Date().toISOString(),actor_id:me.id,actor_name:row.user_name,action,target,before_value:b,after_value:a});
      const allowed=Object.keys(body||{}).every(k=>k===(table==='app_role_perm'?'perm_level':'role_name'));
      if(!allowed){ await J(route,403,{message:'permission denied for table '+table}); return true; }
      const out=[];
      if(role==='ADMIN') rows.forEach(r=>{
        if(table==='app_role_perm'){
          if(r.role_code==='ADMIN'||(S.t.app_screen_group.find(g=>g.group_code===r.group_code)||{}).is_fixed) return;
          if(!['N','V','E'].includes(body.perm_level)) return;
          const o=S.t.app_role_perm.find(x=>x.role_code===r.role_code&&x.group_code===r.group_code);
          if(o.perm_level!==body.perm_level){ log('권한 변경',o.role_code+' · '+o.group_code,o.perm_level,body.perm_level); o.perm_level=body.perm_level; o.updated_by=row.user_name; }
          out.push({...o});
        }else{
          const o=S.t.app_role.find(x=>x.role_code===r.role_code);
          if(o.role_name!==body.role_name){ log('역할 이름 변경',o.role_code,o.role_name,body.role_name); o.role_name=body.role_name; }
          out.push({...o});
        }});
      await J(route,200,out); return true; }
    if(m==='PATCH'){ if(table==='app_setting'&&role==='ADMIN'){ rows.forEach(r=>{ const o=S.t[table].find(x=>x.setting_key===r.setting_key); Object.assign(o,body); Object.assign(r,body); }); } else rows=[]; await J(route,200,rows); return true; }
    if(m!=='GET'){ await J(route,403,{message:'permission denied for table '+table}); return true; }
    const ord=url.searchParams.get('order'); if(ord){ const keys=ord.split(',').map(x=>x.split('.')); rows.sort((a,b)=>{ for(const [c,d] of keys){ const v=(a[c]>b[c]?1:a[c]<b[c]?-1:0)*(d==='desc'?-1:1); if(v) return v; } return 0; }); }
    const total=rows.length;
    const off=parseInt(url.searchParams.get('offset'),10); if(off) rows=rows.slice(off);
    const lim=parseInt(url.searchParams.get('limit'),10); if(lim) rows=rows.slice(0,lim);
    const cap=S.maxRows||1000; if(rows.length>cap) rows=rows.slice(0,cap);   // v4.4.0: 실제 Supabase 는 한 번에 1,000행까지만 돌려준다(나누어 읽지 않는 코드를 잡는다)
    if((req.headers()['accept']||'').includes('vnd.pgrst.object')){ if(rows.length===1) await J(route,200,rows[0]); else await J(route,406,{code:'PGRST116',message:'JSON object requested, multiple (or no) rows returned',details:'The result contains '+rows.length+' rows'}); return true; }
    if((req.headers()['prefer']||'').includes('count=exact')){ const o0=off||0; await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-expose-headers':'content-range','content-range':(rows.length?o0+'-'+(o0+rows.length-1):'*')+'/'+total},body:JSON.stringify(rows)}); return true; }   // v4.4.0: 전체 행 수(count=exact)
    await J(route,200,rows); return true; }
  if(p==='/functions/v1/user-admin'){
    const h=await fnHandle(); const res=await h(new Request(u,{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify(body)}),{admin:fakeAdmin(S)});
    await route.fulfill({status:res.status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:await res.text()}); return true; }
  if(p==='/functions/v1/backup'){
    if(S.bkDown){ await J(route,404,{code:'NOT_FOUND',message:'Requested function was not found'}); return true; }   // 서버 기능을 아직 등록하지 않은 상태
    const h=await fnHandle('backup'); const res=await h(new Request(u,{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify(body)}),bkDeps(S));
    await route.fulfill({status:res.status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:await res.text()}); return true; }
  await J(route,404,{message:'모의에 없는 경로 '+p}); return true;
}
// ── 인력 이전 함수의 간이 모의(v4.5.0) ── 값은 DB 가 돌려주는 모양으로 둔다(정수 · 소수 = 숫자, 빈 값 = null). 참조가 끊긴 행과 같은 번호는 실제 DB 처럼 거절한다.
// 시험이 S.hmFail = {fn, message} 를 주면 그 함수가 실패한다(통신 · DB 오류 상황).
function hrMigrateRpc(S,name,a,who,role){
  if(role!=='ADMIN') return {error:'관리자만 실행할 수 있습니다.'};
  const set=k=>S.t.app_setting.find(x=>x.setting_key===k);
  if(set('hr_source').setting_value==='db') return {error:'전환이 확정되어 이전을 다시 실행할 수 없습니다.'};
  if(S.hmFail&&S.hmFail.fn===name) return {error:S.hmFail.message};
  if(name==='hr_migrate_begin'){ HMM.HM_KEYS.forEach(k=>{ S.t[HMM.hmTable(k)]=[]; }); set('hr_migrate_last').setting_value=''; set('hr_compare_last').setting_value=''; return {data:{ok:true}}; }
  if(name==='hr_migrate_put'){ const k=a.p_key; if(!HMM.HM_KEYS.includes(k)) return {error:'알 수 없는 표입니다: '+k}; if(!Array.isArray(a.p_rows)) return {error:k+' : 이전할 내용이 없습니다.'};
    const cols=HMM.hmCols(k), pk=cols[0].name, t=S.t[HMM.hmTable(k)], ref=k==='CODE'?{}:require('../js/schema.js').HR_DB[k].ref;
    for(const r of a.p_rows){
      if(t.some(x=>x[pk]===r[pk])) return {error:'duplicate key value violates unique constraint "'+HMM.hmTable(k)+'_pkey"'};
      for(const [c,to] of Object.entries(ref)){ if(r[c]!==null&&r[c]!==undefined&&!(to===k?a.p_rows.concat(t):S.t[HMM.hmTable(to)]).some(x=>x[HMM.hmPk(to)]===r[c])) return {error:'insert or update on table "'+HMM.hmTable(k)+'" violates foreign key constraint "'+HMM.hmTable(k)+'_'+c+'_fkey"'}; }
      const o={}; cols.forEach(c=>{ const v=r[c.name]; o[c.name]=v===null||v===undefined?null:(c.type==='int'||c.type==='num')?Number(v):String(v); }); t.push(o); }
    return {data:a.p_rows.length}; }
  if(name==='hr_migrate_end'){ const counts={}; for(const k of HMM.HM_KEYS){ counts[k]=S.t[HMM.hmTable(k)].length; if(Number((a.p_counts||{})[k])!==counts[k]) return {error:k+' : 보낸 행 수('+((a.p_counts||{})[k]??'없음')+')와 기록된 행 수('+counts[k]+')가 다릅니다. 이전을 다시 실행해 주세요.'}; }
    const res={at:new Date().toISOString(),by:who.user_name,counts}; set('hr_migrate_last').setting_value=JSON.stringify(res);
    S.t.app_audit_log.push({log_id:++S.seq,logged_at:res.at,actor_id:who.user_id,actor_name:who.user_name,action:'인력 데이터 이전',target:'시트 → DB',before_value:'',after_value:JSON.stringify(counts)}); return {data:res}; }
  return {error:'no rpc '+name};
}
// ── 자금 이전 함수의 간이 모의(v4.7.0) ── 값은 DB 가 돌려주는 모양으로 둔다(정수 · 숫자 = 숫자, 빈 값 = null). 같은 번호와 빈 거래 일시는 실제 DB 처럼 거절한다.
// 시험이 S.fmFail = {fn, message} 를 주면 그 함수가 실패한다(통신 · DB 오류 상황).
function finMigrateRpc(S,name,a,who,role){
  if(role!=='ADMIN') return {error:'관리자만 실행할 수 있습니다.'};
  const set=k=>S.t.app_setting.find(x=>x.setting_key===k);
  if(set('fin_source').setting_value==='db') return {error:'전환이 확정되어 이전을 다시 실행할 수 없습니다.'};
  if(S.fmFail&&S.fmFail.fn===name) return {error:S.fmFail.message};
  if(name==='fin_migrate_begin'){ FMM.FM_KEYS.forEach(k=>{ S.t[FMM.fmTable(k)]=[]; }); set('fin_migrate_last').setting_value=''; set('fin_compare_last').setting_value=''; return {data:{ok:true}}; }
  if(name==='fin_migrate_put'){ const k=a.p_key; if(!FMM.FM_KEYS.includes(k)) return {error:'알 수 없는 표입니다: '+k}; if(!Array.isArray(a.p_rows)) return {error:k+' : 이전할 내용이 없습니다.'};
    const cols=FMM.fmCols(k), pk=FMM.fmPk(k), t=S.t[FMM.fmTable(k)], req=k==='SET'?['setting_key']:SCHM.FIN_DB[k].req;
    for(const r of a.p_rows){
      if(t.some(x=>x[pk]===r[pk])) return {error:'duplicate key value violates unique constraint "'+FMM.fmTable(k)+'_pkey"'};
      for(const c of req){ if(r[c]===null||r[c]===undefined) return {error:'null value in column "'+c+'" of relation "'+FMM.fmTable(k)+'" violates not-null constraint'}; }
      const o={}; cols.forEach(c=>{ const v=r[c.name]; o[c.name]=v===null||v===undefined?null:(c.type==='int'||c.type==='num')?Number(v):String(v); }); o.touched_at=new Date().toISOString(); o.touched_by=who.user_name; t.push(o); }
    return {data:a.p_rows.length}; }
  if(name==='fin_migrate_end'){ const counts={}; for(const k of FMM.FM_KEYS){ counts[k]=S.t[FMM.fmTable(k)].length; if(Number((a.p_counts||{})[k])!==counts[k]) return {error:k+' : 보낸 행 수('+((a.p_counts||{})[k]??'없음')+')와 기록된 행 수('+counts[k]+')가 다릅니다. 이전을 다시 실행해 주세요.'}; }
    const res={at:new Date().toISOString(),by:who.user_name,counts}; set('fin_migrate_last').setting_value=JSON.stringify(res);
    S.t.app_audit_log.push({log_id:++S.seq,logged_at:res.at,actor_id:who.user_id,actor_name:who.user_name,action:'자금 데이터 이전',target:'시트 → DB',before_value:'',after_value:JSON.stringify(counts)}); return {data:res}; }
  return {error:'no rpc '+name};
}
// ── 인력 저장 · 전환 · 승격 함수의 간이 모의(v4.6.0) ── 값은 DB 가 돌려주는 모양(정수 · 소수 = 숫자, 빈 값 = null). 실제 DB 가 거절하는 것은 같은 뜻으로 거절한다:
// 권한(보기 역할 · 중지 계정), 동시 수정(수정 일시), 없는 번호, 허용되지 않은 표의 삭제, 단계 기록의 수정 · 삭제, 참조가 끊기는 추가 · 삭제, 허용값, 표에 없는 열.
// 묶음 저장은 전부 성공 또는 전부 취소다(사본에서 실행해 끝까지 성공하면 반영). 시험이 S.rpcHook(name, args) 로 정한 호출을 실패시킬 수 있다.
function hrRpc(S,name,a,who,role){
  if(!who||!role) return {error:'permission denied for function '+name,code:'42501',status:403};
  const admin=role==='ADMIN', lv=g=>admin?'E':((S.t.app_role_perm.find(x=>x.role_code===role&&x.group_code===g)||{}).perm_level||'N');
  const canE=lv('G-HR')==='E', canV=lv('G-HR')!=='N', set=k=>S.t.app_setting.find(x=>x.setting_key===k);
  const kst=()=>new Date(Date.now()+9*3600*1000).toISOString(), today=()=>kst().slice(0,10);
  const stamp=old=>{ let n=kst().slice(0,19).replace('T',' '); if(old&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(old)&&old>=n){ const d=new Date(old.replace(' ','T')+'Z'); d.setUTCSeconds(d.getUTCSeconds()+1); n=d.toISOString().slice(0,19).replace('T',' '); } return n; };
  const E=(error,code)=>({error,code:code||'P0001',status:code==='PT403'?403:code==='PT409'?409:400});
  const tblOf=k=>SCHM.HR_DB[k]&&SCHM.HR_DB[k].table, pkOf=k=>SCHM.HEADERS[k][0], colsOf=k=>SCHM.HR_COLS[k];
  const year=today().slice(0,4), tail=id=>{ const m=String(id||'').match(/(\d+)$/); return m?parseInt(m[1],10):0; };
  if(S.rpcFail&&S.rpcFail[name]) return {error:S.rpcFail[name]};
  if(S.rpcHook){ const m=S.rpcHook(name,a); if(m) return typeof m==='string'?{error:m}:m; }
  const nextIds=(T,k,count,yr)=>{ const sp=SCHM.HR_TABS[k].id; if(!sp) throw E('번호를 발급하지 않는 표입니다: '+k);
    const head=sp.prefix+(sp.yearly?String(yr||year)+'-':''); let max=0;
    T[tblOf(k)].forEach(r=>{ const id=String(r[pkOf(k)]||''); if(id.startsWith(head)&&/^\d+$/.test(id.slice(head.length))) max=Math.max(max,parseInt(id.slice(head.length),10)); });
    return Array.from({length:count},(_,i)=>head+String(max+i+1).padStart(sp.digits,'0')); };
  const typed=(k,c,v)=>{ if(v===null||v===undefined||v==='') return null; const col=colsOf(k).find(x=>x.name===c), ty=SCHM.hrDbType(col.type);
    if(ty==='int'){ if(!/^-?\d+$/.test(String(v))) throw E('invalid input syntax for type bigint: "'+v+'"','22P02'); return Number(v); }
    if(ty==='num'){ if(!/^-?\d+(\.\d+)?$/.test(String(v))) throw E('invalid input syntax for type numeric: "'+v+'"','22P02'); return Number(v); }
    if(ty==='date'&&!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw E('invalid input syntax for type date: "'+v+'"','22007');
    if(ty==='enum'&&col.enum&&!col.enum.includes(String(v))) throw E('new row for relation "'+tblOf(k)+'" violates check constraint "'+tblOf(k)+'_'+c+'_check"','23514');
    return String(v); };
  const refCheck=(T,k,row)=>{ Object.entries(SCHM.HR_DB[k].ref).forEach(([c,to])=>{ const v=row[c]; if(v===null||v===undefined) return; if(!T[tblOf(to)].some(x=>x[pkOf(to)]===v)) throw E('insert or update on table "'+tblOf(k)+'" violates foreign key constraint "'+tblOf(k)+'_'+c+'_fkey"','23503'); });
    (SCHM.HR_DB[k].req||[]).forEach(c=>{ if(row[c]===null||row[c]===undefined) throw E('null value in column "'+c+'" of relation "'+tblOf(k)+'" violates not-null constraint','23502'); }); };
  try{
    if(name==='hr_next_ids'){ if(!canE&&!canV) return E('permission denied','42501'); return {data:nextIds(S.t,a.p_key,a.p_count||1,a.p_year)}; }
    if(name==='hr_tx'){
      if(!canE) return E('인력 화면의 수정 권한이 없습니다.','PT403');
      if(set('hr_source').setting_value!=='db') return E('인력 데이터 전환이 확정되지 않았습니다.');
      if(!Array.isArray(a.p_ops)) return E('저장할 내용이 없습니다.');
      const T={}; Object.keys(SCHM.HR_DB).forEach(k=>{ T[tblOf(k)]=S.t[tblOf(k)].map(r=>({...r})); });   // 사본에서 실행(전부 성공해야 반영)
      const map={}, out=[]; const rs=v=>typeof v==='string'&&v.slice(0,2)==='@@'&&map[v.slice(2)]!==undefined?map[v.slice(2)]:v;
      for(const op of a.p_ops){
        const k=op.k; if(!tblOf(k)) throw E('알 수 없는 표입니다: '+(k||'')); const t=T[tblOf(k)], pk=pkOf(k), names=colsOf(k).map(c=>c.name), hasUpd=names.includes('updated_at'), hasCrt=names.includes('created_at');
        if(op.t==='a'){
          const row={}; names.forEach(c=>{ row[c]=null; });
          Object.keys(op.row||{}).forEach(c=>{ if(!names.includes(c)) throw E(tblOf(k)+' 표에 없는 열입니다: '+c); row[c]=typed(k,c,rs(op.row[c])); });
          if(!row[pk]){ if(k==='S39') throw E('연락처는 인력 번호가 있어야 합니다.'); row[pk]=nextIds(T,k,1,op.year||(row.received_at?String(row.received_at).slice(0,4):undefined))[0]; }
          if(t.some(x=>x[pk]===row[pk])) throw E('duplicate key value violates unique constraint "'+tblOf(k)+'_pkey"','23505');
          if(hasCrt&&!row.created_at) row.created_at=today();
          if(hasUpd&&!row.updated_at) row.updated_at=stamp(null);
          refCheck(T,k,row); t.push(row); if(op.ref) map[op.ref]=row[pk];
          out.push({id:row[pk],updated_at:hasUpd?row.updated_at:null});
        }else if(op.t==='u'||op.t==='d'){
          const id=rs(op.id); if(!id) throw E('대상 번호가 없습니다.');
          const cur=t.find(x=>x[pk]===id); if(!cur) throw E('대상 행을 찾을 수 없습니다. 다시 불러와 주세요.','PT404');
          if(hasUpd&&Object.prototype.hasOwnProperty.call(op,'base')&&String(cur.updated_at??'')!==String(op.base??'')) throw E('다른 사용자가 먼저 수정했습니다.','PT409');
          if(op.t==='u'){
            if(k==='S38') throw E('permission denied for table hr_cand_stage_log','42501');
            const ch=op.ch||{}; Object.keys(ch).forEach(c=>{ if(c===pk) return; if(!names.includes(c)) throw E(tblOf(k)+' 표에 없는 열입니다: '+c); cur[c]=typed(k,c,rs(ch[c])); });
            if(hasUpd) cur.updated_at=ch.updated_at?String(ch.updated_at):stamp(cur.updated_at);
            refCheck(T,k,cur); out.push({id,updated_at:hasUpd?cur.updated_at:null});
          }else{
            if(!SCHM.HR_DELETABLE.has(k)) throw E('permission denied for table '+tblOf(k),'42501');
            Object.keys(SCHM.HR_DB).forEach(k2=>Object.entries(SCHM.HR_DB[k2].ref).forEach(([c,to])=>{ if(to===k&&T[tblOf(k2)].some(x=>x[c]===id)) throw E('update or delete on table "'+tblOf(k)+'" violates foreign key constraint "'+tblOf(k2)+'_'+c+'_fkey" on table "'+tblOf(k2)+'"','23503'); }));
            t.splice(t.indexOf(cur),1); out.push({id,updated_at:null});
          }
        }else throw E('알 수 없는 작업입니다: '+(op.t||''));
      }
      Object.assign(S.t,T); return {data:out};
    }
    if(name==='hr_code_add'){
      if(!canE) return E('인력 화면의 수정 권한이 없습니다.','PT403');
      const pre={role:'RL',industry:'IN',project_type:'PT',fail_reason:'FR'}[a.p_cat]; if(!pre) return E('알 수 없는 코드 분류입니다: '+(a.p_cat||''));
      const nm=String(a.p_name||'').trim(); if(!nm) return E('이름을 입력해 주세요.'); const z=x=>String(x||'').replace(/\s+/g,'').toLowerCase();
      const cur=S.t.hr_code.filter(c=>c.category===a.p_cat).sort((x,y)=>x.sort-y.sort).find(c=>z(c.setting_key)===z(nm));
      if(cur) return {data:{code_id:cur.code_id,name:cur.setting_key,existed:true,is_active:cur.is_active||'Y'}};
      const no=S.t.hr_code.filter(c=>new RegExp('^'+pre+'-\\d+$').test(c.code_id)).reduce((m,c)=>Math.max(m,tail(c.code_id)),0)+1, id=pre+'-'+String(no).padStart(3,'0');
      S.t.hr_code.push({code_id:id,category:a.p_cat,setting_key:nm,setting_value:null,description:null,updated_at:today(),is_active:'Y',sort:S.t.hr_code.reduce((m,c)=>Math.max(m,c.sort||0),0)+1});
      return {data:{code_id:id,name:nm,existed:false,is_active:'Y'}};
    }
    if(name==='hr_code_save'){
      if(!admin) return E('관리자만 실행할 수 있습니다.','PT403');
      if(!Array.isArray(a.p_rows)) return E('저장할 코드가 없습니다.'); const ids=new Set();
      const next=a.p_rows.map((e,i)=>{ if(!e.code_id||!String(e.setting_key||'').trim()) throw E('코드 번호와 이름이 있어야 합니다.'); if(!['role','industry','project_type','fail_reason'].includes(e.category)) throw E('인력 코드가 아닌 분류입니다: '+(e.category||''));
        if(ids.has(e.code_id)) throw E('같은 코드 번호가 두 번 있습니다: '+e.code_id); ids.add(e.code_id); const old=S.t.hr_code.find(c=>c.code_id===e.code_id);
        const o={code_id:e.code_id,category:e.category,setting_key:String(e.setting_key).trim(),setting_value:e.setting_value||null,description:e.description||null,is_active:String(e.is_active||'Y').toUpperCase()==='N'?'N':'Y',sort:i+1,sector:Object.prototype.hasOwnProperty.call(e,'sector')?(e.sector||null):((old&&old.sector)||null)};
        o.updated_at=old&&old.setting_key===o.setting_key&&old.is_active===o.is_active?old.updated_at:today(); return o; });
      S.t.hr_code=next; return {data:next.length};
    }
    if(name==='hr_project_list'){ if(!canV) return E('인력 화면의 보기 권한이 없습니다.','PT403'); return {data:S.t.sales_project.slice().sort((x,y)=>x.project_id<y.project_id?-1:1).map(p=>({project_id:p.project_id,project_name:p.project_name,start_date:p.start_date,end_date:p.end_date}))}; }
    if(name==='hr_promote_list'){ if(!canV) return E('인력 화면의 보기 권한이 없습니다.','PT403'); return {data:S.t.sales_pipeline.slice().sort((x,y)=>x.pipeline_id<y.pipeline_id?-1:1).map(p=>({pipeline_id:p.pipeline_id,opportunity:p.opportunity,client:p.client,end_client:p.end_client,status:p.status}))}; }
    if(name==='hr_promote'){
      if(!canE) return E('인력 화면의 수정 권한이 없습니다.','PT403');
      if(set('hr_source').setting_value!=='db') return E('인력 데이터 전환이 확정되지 않았습니다.');
      const rq=S.t.hr_request.find(x=>x.request_id===a.p_request_id); if(!rq) return E('대상 행을 찾을 수 없습니다. 다시 불러와 주세요.','PT404');
      if(String(rq.updated_at??'')!==String(a.p_base??'')) return E('다른 사용자가 먼저 수정했습니다.','PT409');
      if(rq.pipeline_id) return E('이미 사업기회와 연결된 의뢰입니다.');
      let pid=String(a.p_pipeline_id||'').trim(), created=false, filled=!String(a.p_pipeline_id||'').trim()&&!!rq.requester_party_id;
      if(pid){ if(!S.t.sales_pipeline.some(p=>p.pipeline_id===pid)) return E('사업기회를 찾지 못했습니다: '+pid);
        if(S.t.hr_request.some(x=>x.pipeline_id===pid&&x.request_id!==a.p_request_id)) return E('그 사업기회는 방금 다른 의뢰에 연결되었습니다. 다시 선택해 주세요.');
        const o=S.t.sales_pipeline.find(p=>p.pipeline_id===pid); if(!o.route_party_id&&rq.requester_party_id){ o.route_party_id=rq.requester_party_id; filled=true; } }
      else{ const e=a.p_row||{}; const bad=clsBad(S,e); if(bad) return E(bad); if(!String(e.opportunity||'').trim()) return E('사업기회 이름을 입력해 주세요.');
        pid='PL-'+year+'-'+String(S.t.sales_pipeline.reduce((m,p)=>Math.max(m,tail(p.pipeline_id)),0)+1).padStart(3,'0'); const now=new Date(Date.now()+(S.seq++)).toISOString();
        S.t.sales_pipeline.push({pipeline_id:pid,opportunity:String(e.opportunity).trim(),client:e.client||'',end_client:e.end_client||'',probability:0,contract_amount:0,expected_start:e.expected_start||null,expected_end:e.expected_end||null,payment_cycle:'',status:'기회',memo:'의뢰 '+a.p_request_id+' 에서 승격',created_at:today(),biz_type:'인력공급',updated_at:now,updated_by:who.user_name,route_party_id:rq.requester_party_id||null,industry:e.industry||null,is_preinvest:null});
        S.t.sales_history.push({hist_id:'H-'+String(S.t.sales_history.reduce((m,h)=>Math.max(m,tail(h.hist_id)),0)+1).padStart(4,'0'),changed_at:today()+' 10:00',pipeline_id:pid,target:'사업기회',old_value:'',new_value:'등록',reason:'의뢰 '+a.p_request_id+' 에서 승격',source:'request'});
        created=true; }
      rq.pipeline_id=pid; rq.updated_at=stamp(rq.updated_at); return {data:{pipeline_id:pid,created,updated_at:rq.updated_at,route_filled:filled}};
    }
    if(name==='hr_promote_est_info'){ if(!canV) return E('인력 화면의 보기 권한이 없습니다.','PT403');
      const rq=S.t.hr_request.find(x=>x.request_id===a.p_request_id); if(!rq||!rq.pipeline_id) return E('사업기회와 연결되지 않은 의뢰입니다.');
      const def=S.t.sales_grade_rate.slice().sort((x,y)=>(String(y.is_default).toUpperCase()==='Y')-(String(x.is_default).toUpperCase()==='Y')||(x.sort||0)-(y.sort||0))[0];
      return {data:{pipeline_id:rq.pipeline_id,names:S.t.sales_estimate.filter(e=>e.pipeline_id===rq.pipeline_id&&e.comp_type==='인건비').map(e=>e.item_name),set_id:def?def.set_id:''}}; }
    if(name==='hr_promote_estimate'){
      if(!canE) return E('인력 화면의 수정 권한이 없습니다.','PT403');
      const rq=S.t.hr_request.find(x=>x.request_id===a.p_request_id); if(!rq||!rq.pipeline_id) return E('사업기회와 연결되지 않은 의뢰입니다.');
      const pid=rq.pipeline_id; if(!S.t.sales_pipeline.some(p=>p.pipeline_id===pid)) return E('연결된 사업기회('+pid+')를 찾지 못했습니다. 영업 담당에게 확인해 주세요.');
      let no=S.t.sales_estimate.reduce((m,e)=>Math.max(m,tail(e.estimate_id)),0), added=0, skipped=0; const ids=[];
      for(const e of a.p_rows||[]){ if(!String(e.item_name||'').trim()) return E('견적 행의 이름이 없습니다.');
        if(S.t.sales_estimate.some(x=>x.pipeline_id===pid&&x.comp_type==='인건비'&&x.item_name===e.item_name)){ skipped++; continue; }
        no++; const id='EST-'+year+'-'+String(no).padStart(3,'0'), num=v=>v===''||v===undefined||v===null?null:Number(v);
        S.t.sales_estimate.push({...Object.fromEntries(BK_COLS.sales_estimate.map(c=>[c,e[c]===undefined||e[c]===''?null:e[c]])),estimate_id:id,pipeline_id:pid,comp_type:'인건비',qty:num(e.qty),unit_price:Number(e.unit_price||0),buy_price:Number(e.buy_price||0),amount:Number(e.amount||0),mm:num(e.mm),created_at:e.created_at||today(),updated_at:new Date(Date.now()+(S.seq++)).toISOString(),updated_by:who.user_name});
        ids.push(id); added++; }
      return {data:{added,skipped,ids}};
    }
    if(name==='hr_cutover'){
      if(!admin) return E('관리자만 실행할 수 있습니다.','PT403');
      const src=set('hr_source'), parse=k=>{ try{ return JSON.parse(set(k).setting_value||'null'); }catch(e){ return null; } };
      if(a.p_on){
        if(src.setting_value==='db') return E('이미 전환이 확정되어 있습니다.');
        const lastM=parse('hr_migrate_last'), cmp=parse('hr_compare_last');
        if(!lastM) return E('이전을 실행한 기록이 없습니다. 「이전 실행」을 먼저 실행해 주세요.');
        if(!cmp||cmp.ok!==true) return E('마지막 대조 결과가 전부 일치가 아닙니다. 「대조」를 다시 실행해 주세요.');
        if(new Date(cmp.at)<new Date(lastM.at)) return E('대조한 뒤에 이전을 다시 실행했습니다. 「대조」를 다시 실행해 주세요.');
        for(const k of HMM.HM_KEYS){ if(S.t[HMM.hmTable(k)].length!==((cmp.tabs[k]||{}).dbN)) return E('대조한 뒤에 DB 의 내용이 바뀌었습니다. 「대조」를 다시 실행해 주세요.'); }
        Object.keys(a.p_settings||{}).forEach(k=>{ const x=set('hr.'+k); if(x) x.setting_value=String(a.p_settings[k]??''); });
        src.setting_value='db'; S.t.app_screen.filter(x=>SCHM.HR_DB_SCREENS.includes(x.screen_code)).forEach(x=>{ x.data_source='db'; });
      }else{
        if(src.setting_value!=='db') return E('전환이 확정된 상태가 아닙니다.');
        src.setting_value='sheet'; S.t.app_screen.filter(x=>SCHM.HR_DB_SCREENS.includes(x.screen_code)).forEach(x=>{ x.data_source='sheet'; });
      }
      const res={at:new Date().toISOString(),by:who.user_name,on:!!a.p_on}; set('hr_cutover_last').setting_value=JSON.stringify(res);
      S.t.app_audit_log.push({log_id:++S.seq,logged_at:res.at,actor_id:who.user_id,actor_name:who.user_name,action:a.p_on?'인력 데이터 전환 확정':'인력 데이터 전환 해제',target:'화면의 인력 데이터',before_value:a.p_on?'시트':'DB',after_value:a.p_on?'DB':'시트'});
      return {data:res};
    }
  }catch(e){ if(e&&e.error) return e; return {error:e.message||String(e),code:'XX000'}; }
  return {error:'모의에 없는 함수 '+name};
}
// ── 자금 저장 · 전환 함수의 간이 모의(v4.8.0, db/011) ── 값은 DB 가 돌려주는 모양(정수 · 소수 = 숫자, 빈 값 = null, 최종 변경 일시 = 글자).
// 실제 DB 가 거절하는 것은 같은 뜻으로 거절한다: 권한(접근 규칙), 동시 수정(최종 변경 일시), 같은 번호의 추가, 완료 행의 삭제, 형식(정수 · 날짜 · 연-월 · 일시), 표에 없는 열.
// 묶음 저장은 전부 성공 또는 전부 취소다(사본에서 실행해 끝까지 성공하면 반영). S.finLog 에 호출마다 작업 목록을 남긴다(시험이 「변경된 행만 보냈는지」를 본다).
// v4.9.0 마감 현황(db/012 close_info 와 같은 모양). yms 를 주면 달별 상태도 넣는다.
function closeInfoOf(S,yms){
  const set=k=>(S.t.app_setting.find(x=>x.setting_key===k)||{}).setting_value, num=v=>/^-?\d{1,2}$/.test(String(v??''))?Number(v):null;
  const today=S.closeToday||new Date(Date.now()+9*3600*1000).toISOString().slice(0,10), rules={TAX:num(set('close.tax_offset')),FIN:num(set('close.fin_offset'))};
  const reopens=S.t.close_reopen.filter(r=>!r.closed_at&&r.until_date>=today).map(r=>({reopen_id:r.reopen_id,kind:r.kind,ym:r.ym,until_date:r.until_date,reason:r.reason,opened_name:r.opened_name,opened_at:r.opened_at}));
  const info={today,rules,start_ym:set('close.start_ym'),reopens}; const by={};
  S.t.close_done.forEach(d=>{ (by[d.ym]=by[d.ym]||new Set()).add(d.kind); }); info.done_yms=Object.keys(by).filter(y=>by[y].size>=2).sort();
  info.items=[]; (yms||[]).filter(y=>/^\d{4}-(0[1-9]|1[0-2])$/.test(y)).sort().forEach(ym=>['TAX','FIN'].forEach(kind=>{ const d=S.t.close_done.find(x=>x.kind===kind&&x.ym===ym);
    info.items.push({kind,ym,deadline:CLM.clDeadline(rules,kind,ym),state:CLM.clState(info,kind,ym),done:d?{done_at:d.done_at,done_name:d.done_name,late_days:d.late_days}:null}); }));
  return info;
}
function closeRpc(S,name,a,who,role){
  if(!who||!role) return {error:'permission denied for function '+name,code:'42501',status:403};
  const admin=role==='ADMIN', lv=g=>admin?'E':((S.t.app_role_perm.find(x=>x.role_code===role&&x.group_code===g)||{}).perm_level||'N');
  const E=(error,code)=>({error,code:code||'P0001',status:code==='PT403'?403:code==='PT409'?409:400}), setRow=k=>S.t.app_setting.find(x=>x.setting_key===k);
  const now=()=>new Date(Date.now()+(S.seq++)).toISOString(), log=o=>S.t.close_log.push(Object.assign({log_id:S.t.close_log.length+1,logged_at:now(),user_id:who.user_id,user_name:who.user_name,kind:null,ym:null,table_name:null,row_id:null,detail:null},o));
  if(S.rpcFail&&S.rpcFail[name]) return {error:S.rpcFail[name]};
  if(S.closeMissing) return {error:'Could not find the function public.'+name+' in the schema cache',code:'PGRST202',status:404};   // db/012 를 실행하지 않은 상태
  const info=closeInfoOf(S,a.p_yms), nameOf=k=>k==='TAX'?'세금계산서 마감':k==='FIN'?'재무마감':null;
  if(name==='close_info') return {data:(lv('G-FIN')!=='N'||lv('G-DASH')!=='N')?info:null};
  if(name==='close_rule_save'){
    if(!admin) return E('관리자만 실행할 수 있습니다.','PT403');
    const t=a.p_tax, f=a.p_fin;
    if(!Number.isInteger(t)||!Number.isInteger(f)||t<-15||t>20||f<-15||f>20) return E('기준일은 -15 ~ 20 사이의 숫자로 입력해 주세요.');
    if(t>f) return E('세금계산서 마감일이 재무마감일보다 늦을 수 없습니다.');
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(a.p_start||''))) return E('적용 시작 월을 연-월(예: 2026-12)로 입력해 주세요.');
    const old='close.fin_offset='+setRow('close.fin_offset').setting_value+', close.start_ym='+setRow('close.start_ym').setting_value+', close.tax_offset='+setRow('close.tax_offset').setting_value;
    setRow('close.tax_offset').setting_value=String(t); setRow('close.fin_offset').setting_value=String(f); setRow('close.start_ym').setting_value=a.p_start;
    log({action:'기준 변경',via:'rule',detail:old+' → close.fin_offset='+f+', close.start_ym='+a.p_start+', close.tax_offset='+t}); return {data:{TAX:t,FIN:f,start_ym:a.p_start}}; }
  if(name==='close_reopen_open'){
    if(!admin) return E('관리자만 실행할 수 있습니다.','PT403');
    if(!nameOf(a.p_kind)) return E('알 수 없는 마감 종류입니다: '+(a.p_kind||''));
    const st=CLM.clState(info,a.p_kind,a.p_ym);
    if(st==='open') return E('아직 마감일이 지나지 않아 열려 있습니다.');
    if(st==='reopened') return E('이미 다시 열려 있습니다. 기한을 바꾸려면 「지금 닫기」 후 다시 열어 주세요.');
    if(!a.p_until||a.p_until<info.today) return E('기한은 오늘 이후 날짜로 입력해 주세요.');
    if(a.p_until>CLM.clAddDays(info.today,31)) return E('기한은 오늘부터 31일 이내로 입력해 주세요.');
    if(!String(a.p_reason||'').trim()) return E('다시 여는 사유를 입력해 주세요.');
    const id=S.t.close_reopen.length+1; S.t.close_reopen.push({reopen_id:id,kind:a.p_kind,ym:a.p_ym,until_date:a.p_until,reason:String(a.p_reason).trim(),opened_by:who.user_id,opened_name:who.user_name,opened_at:now(),closed_at:null});
    log({kind:a.p_kind,ym:a.p_ym,action:'다시 열기',via:'rule',detail:a.p_until+'까지 · '+String(a.p_reason).trim()}); return {data:{reopen_id:id,kind:a.p_kind,ym:a.p_ym,until_date:a.p_until}}; }
  if(name==='close_reopen_close'){
    if(!admin) return E('관리자만 실행할 수 있습니다.','PT403');
    const r=S.t.close_reopen.find(x=>x.reopen_id===a.p_id&&!x.closed_at); if(!r) return E('열려 있는 다시 열기 건을 찾지 못했습니다.','PT404');
    r.closed_at=now(); log({kind:r.kind,ym:r.ym,action:'닫기',via:'rule'}); return {data:{reopen_id:a.p_id}}; }
  if(name==='close_done_report'){
    if(!(admin||lv('G-FIN')==='E')) return E('마감 완료를 보고할 권한이 없습니다.','PT403');
    if(!nameOf(a.p_kind)) return E('알 수 없는 마감 종류입니다: '+(a.p_kind||''));
    const dead=CLM.clDeadline(info.rules,a.p_kind,a.p_ym); if(!dead) return E('대상 월 또는 마감 기준을 확인해 주세요.');
    if(info.start_ym&&a.p_ym<info.start_ym) return E('적용 시작 월('+info.start_ym+') 이전은 완료 보고 대상이 아닙니다.');
    if(a.p_ym>info.today.slice(0,7)) return E('아직 시작하지 않은 달은 완료 보고할 수 없습니다.');
    if(S.t.close_done.some(d=>d.kind===a.p_kind&&d.ym===a.p_ym)) return E('이미 완료 보고된 마감입니다.','PT409');
    const late=Math.max(0,CLM.clDiffDays(dead,info.today)); S.t.close_done.push({kind:a.p_kind,ym:a.p_ym,done_at:now(),done_by:who.user_id,done_name:who.user_name,late_days:late});
    return {data:{kind:a.p_kind,ym:a.p_ym,late_days:late}}; }
  if(name==='close_done_cancel'){
    if(!admin) return E('관리자만 실행할 수 있습니다.','PT403');
    const i=S.t.close_done.findIndex(d=>d.kind===a.p_kind&&d.ym===a.p_ym); if(i<0) return E('완료 보고 기록을 찾지 못했습니다.','PT404');
    S.t.close_done.splice(i,1); log({kind:a.p_kind,ym:a.p_ym,action:'완료 보고 취소',via:'rule'}); return {data:{kind:a.p_kind,ym:a.p_ym}}; }
  return E('알 수 없는 함수: '+name);
}
function finRpc(S,name,a,who,role){
  if(!who||!role) return {error:'permission denied for function '+name,code:'42501',status:403};
  const admin=role==='ADMIN', lv=g=>admin?'E':((S.t.app_role_perm.find(x=>x.role_code===role&&x.group_code===g)||{}).perm_level||'N');
  const set=k=>S.t.app_setting.find(x=>x.setting_key===k), E=(error,code)=>({error,code:code||'P0001',status:code==='PT403'||code==='42501'?403:code==='PT409'?409:400});
  const stamp=()=>new Date(Date.now()+(S.seq++)).toISOString().replace('Z','+00:00');
  if(S.rpcFail&&S.rpcFail[name]) return {error:S.rpcFail[name]};
  if(S.rpcHook){ const m=S.rpcHook(name,a); if(m) return typeof m==='string'?{error:m}:m; }
  const SCREENS=['cashflow','fixed','payout','vat','report','input','change','dash'];
  try{
    if(name==='fin_tx'){
      if(set('fin_source').setting_value!=='db') return E('자금 데이터 전환이 확정되지 않았습니다.');
      if(!Array.isArray(a.p_ops)) return E('저장할 내용이 없습니다.');
      (S.finLog=S.finLog||[]).push(JSON.parse(JSON.stringify(a.p_ops)));
      const T={}; FMM.FM_KEYS.forEach(k=>{ T[k]=S.t[FMM.fmTable(k)].map(r=>({...r})); });
      const canE=lv('G-FIN')==='E';
      // v4.9.0 잠금 검사(db/012 close_guard 의 간이 모의): 잠긴 달을 건드리면 직원은 거절(PT423), 관리자 · 다시 열린 기간은 기록
      if(!S.closeMissing){ const info=closeInfoOf(S), hits=[];
        for(const op of a.p_ops){ if(!SCHM.CLOSE_SPEC[op.k]) continue; const pk=FMM.fmPk(op.k), cur=op.t==='a'?null:T[op.k].find(r=>String(r[pk])===String(op.id)); if(op.t!=='a'&&!cur) continue;
          const neu=op.t==='a'?op.row:op.t==='d'?null:Object.assign({},cur,op.ch);
          CLM.clTouch(op.k,cur,neu).forEach(h=>{ const st=CLM.clState(info,h.kind,h.ym); if(st!=='open') hits.push(Object.assign({st,table:FMM.fmTable(op.k),id:op.t==='a'?op.row[pk]:op.id,act:op.t==='a'?'추가':op.t==='u'?'수정':'삭제'},h)); }); }
        const bad=hits.find(h=>h.st==='locked'&&!admin); if(bad) return E(CLM.clLockText(info,bad),'PT423');
        S._closePending=hits.map(h=>({log_id:0,logged_at:'',user_id:who.user_id,user_name:who.user_name,kind:h.kind,ym:h.ym,table_name:h.table,row_id:String(h.id),action:h.act,via:admin?'admin':'reopen',detail:null})); }
      // 접근 규칙(db/010): 자금 표 = 자금 「보기 · 수정」. fin_setting = 관리자, 분류 report… 는 자금 「보기 · 수정」도 등록 · 수정 · 삭제, 분류 system 은 등록 · 수정
      const may=(k,row,act)=>{ if(k!=='SET') return canE; if(admin) return true; if(!canE) return false; const c=String(row.category||''); return c.startsWith('report')||(c==='system'&&act!=='d'); };
      const typed=(k,c,v)=>{ if(v===null||v===undefined||(typeof v==='string'&&v.trim()==='')) return null; const col=FMM.fmCols(k).find(x=>x.name===c); if(!col) throw E(FMM.fmTable(k)+' 표에 없는 열입니다: '+c);
        const ty=col.type, s=String(v);
        if(ty==='int'){ if(!/^-?\d+$/.test(s)) throw E('invalid input syntax for type bigint: "'+s+'"','22P02'); return Number(s); }
        if(ty==='num'){ if(!/^-?\d+(\.\d+)?$/.test(s)) throw E('invalid input syntax for type numeric: "'+s+'"','22P02'); return Number(s); }
        if(ty==='date'){ if(!/^\d{4}-\d{2}-\d{2}/.test(s)) throw E('invalid input syntax for type date: "'+s+'"','22007'); return s.slice(0,10); }
        if(ty==='ym'&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw E('new row for relation "'+FMM.fmTable(k)+'" violates check constraint "'+FMM.fmTable(k)+'_'+c+'_check"','23514');
        if(ty==='dtp'&&!/^\d{4}-\d{2}-\d{2}/.test(s)) throw E('new row for relation "'+FMM.fmTable(k)+'" violates check constraint "'+FMM.fmTable(k)+'_'+c+'_check"','23514');
        return s; };
      const has=v=>v!==null&&v!==undefined&&String(v)!=='';
      const done=(k,r)=>k==='S04'?(has(r.invoice_date)||r.is_received==='Y'||has(r.matched_txn_id)):k==='S05'?(has(r.invoice_date)||has(r.pay_actual_date)||has(r.matched_txn_id)):(k==='S06'||k==='S15')?(has(r.pay_actual_date)||has(r.matched_txn_id)):false;
      const out=[];
      for(const op of a.p_ops){
        const k=op.k; if(!FMM.FM_KEYS.includes(k)) throw E('알 수 없는 표입니다: '+(k||'')); const t=T[k], pk=FMM.fmPk(k), names=FMM.fmCols(k).map(c=>c.name), req=k==='SET'?['setting_key']:SCHM.FIN_DB[k].req;
        if(op.t==='a'){
          const row={}; names.forEach(c=>{ row[c]=null; });
          Object.keys(op.row||{}).forEach(c=>{ if(c==='touched_at'||c==='touched_by') return; row[c]=typed(k,c,op.row[c]); });
          if(!has(row[pk])) throw E('번호가 없는 행은 저장할 수 없습니다('+FMM.fmTable(k)+').');
          if(!may(k,row,'a')) throw E('new row violates row-level security policy for table "'+FMM.fmTable(k)+'"','42501');
          if(t.some(x=>x[pk]===row[pk])) throw E('다른 사용자가 먼저 수정했습니다. (같은 번호 '+row[pk]+' 가 이미 등록되어 있습니다)','PT409');
          req.forEach(c=>{ if(!has(row[c])) throw E('null value in column "'+c+'" of relation "'+FMM.fmTable(k)+'" violates not-null constraint','23502'); });
          row.touched_at=stamp(); row.touched_by=who.user_name; t.push(row); out.push({id:row[pk],t:row.touched_at});
        }else if(op.t==='u'||op.t==='d'){
          const id=op.id; if(!has(id)) throw E('대상 번호가 없습니다.');
          const cur=t.find(x=>x[pk]===id), hasBase=Object.prototype.hasOwnProperty.call(op,'base');
          if(cur&&!may(k,cur,op.t)) throw E('자금 자료의 '+(op.t==='u'?'수정':'삭제')+' 권한이 없습니다.','PT403');
          if(!cur){ if(hasBase) throw E('다른 사용자가 먼저 수정했습니다. (대상 행 '+id+' 가 없습니다)','PT409'); throw E('대상 행을 찾을 수 없습니다. 다시 불러와 주세요.','PT404'); }
          if(hasBase&&new Date(cur.touched_at).getTime()!==new Date(op.base||0).getTime()) throw E('다른 사용자가 먼저 수정했습니다.','PT409');
          if(op.t==='u'){
            const ch=op.ch||{}; let n=0; Object.keys(ch).forEach(c=>{ if(c===pk||c==='touched_at'||c==='touched_by') return; cur[c]=typed(k,c,ch[c]); n++; });
            if(n){ if(!may(k,cur,'u')) throw E('new row violates row-level security policy for table "'+FMM.fmTable(k)+'"','42501'); cur.touched_at=stamp(); cur.touched_by=who.user_name; }
            req.forEach(c=>{ if(!has(cur[c])) throw E('null value in column "'+c+'" of relation "'+FMM.fmTable(k)+'" violates not-null constraint','23502'); });
            out.push({id,t:cur.touched_at});
          }else{
            if(done(k,cur)) throw E('발행 · 입금 · 지급 · 대사가 끝난 건은 삭제할 수 없습니다('+id+'). 먼저 해제하거나 취소한 뒤 삭제해 주세요.','PT422');
            t.splice(t.indexOf(cur),1); out.push({id,t:null});
          }
        }else throw E('알 수 없는 작업입니다: '+(op.t||''));
      }
      FMM.FM_KEYS.forEach(k=>{ S.t[FMM.fmTable(k)]=T[k]; });
      (S._closePending||[]).forEach(l=>{ l.log_id=S.t.close_log.length+1; l.logged_at=new Date().toISOString(); S.t.close_log.push(l); }); S._closePending=null;
      return {data:out};
    }
    if(name==='fin_cutover'){
      if(!admin) return E('관리자만 실행할 수 있습니다.','PT403');
      const src=set('fin_source'), parse=k=>{ try{ return JSON.parse(set(k).setting_value||'null'); }catch(e){ return null; } };
      if(a.p_on){
        if(src.setting_value==='db') return E('이미 전환이 확정되어 있습니다.');
        const lastM=parse('fin_migrate_last'), cmp=parse('fin_compare_last');
        if(!lastM) return E('이전을 실행한 기록이 없습니다. 「이전 실행」을 먼저 실행해 주세요.');
        if(!cmp||cmp.ok!==true) return E('마지막 대조 결과가 전부 일치가 아닙니다. 「대조」를 다시 실행해 주세요.');
        if(new Date(cmp.at)<new Date(lastM.at)) return E('대조한 뒤에 이전을 다시 실행했습니다. 「대조」를 다시 실행해 주세요.');
        for(const k of FMM.FM_KEYS){ if(S.t[FMM.fmTable(k)].length!==((cmp.tabs[k]||{}).dbN)) return E('대조한 뒤에 DB 의 내용이 바뀌었습니다. 「대조」를 다시 실행해 주세요.'); }
        src.setting_value='db'; S.t.app_screen.filter(x=>SCREENS.includes(x.screen_code)).forEach(x=>{ x.data_source='db'; });
      }else{
        if(src.setting_value!=='db') return E('전환이 확정된 상태가 아닙니다.');
        src.setting_value='sheet'; S.t.app_screen.filter(x=>SCREENS.includes(x.screen_code)).forEach(x=>{ x.data_source='sheet'; });
      }
      const res={at:new Date().toISOString(),by:who.user_name,on:!!a.p_on}; set('fin_cutover_last').setting_value=JSON.stringify(res);
      S.t.app_audit_log.push({log_id:++S.seq,logged_at:res.at,actor_id:who.user_id,actor_name:who.user_name,action:a.p_on?'자금 데이터 전환 확정':'자금 데이터 전환 해제',target:'화면의 자금 데이터',before_value:a.p_on?'시트':'DB',after_value:a.p_on?'DB':'시트'});
      return {data:res};
    }
    if(name.startsWith('fin_migrate_')){ const r=finMigrateRpc(S,name,a,who,role); return r.error?{error:r.error}:r; }
  }catch(e){ if(e&&e.error) return e; return {error:e.message||String(e),code:'XX000'}; }
  return {error:'모의에 없는 함수 '+name};
}
// 시험 준비: 「자금 데이터 전환 확정」이 끝난 상태로 만든다 — 시트 모의 자료(탭 이름 기준)를 실제 이전 도구의 점검 함수(fmCheck · fmSetCheck · fmPayload)로 바꿔 DB 모의에 넣는다.
// 형식이 맞지 않아 이전 도구가 「수정 필요」로 판정하는 값이 있으면 오류를 던진다(시험 자료가 실제로 이전될 수 있는 자료인지 함께 확인한다).
function finCutoverFromSheets(S,sheets){
  const R=SCHM.R, t0=Date.parse('2026-12-30T07:00:00Z'); let i=0;
  FMM.FM_KEYS.forEach(k=>{ const tab=k==='SET'?R.S10[0]:R[k][0], values=(sheets||{})[tab]||[k==='SET'?SCHM.HEADERS.S10.slice():SCHM.HEADERS[k].slice()];
    const c=k==='SET'?FMM.fmSetCheck(values):FMM.fmCheck(k,values), cols=FMM.fmCols(k);
    if(c.issues.length&&c.issues.every(x=>x.type==='header')&&values.length<=1){ S.t[FMM.fmTable(k)]=[]; return; }   // 열 이름 줄만 있는(또는 일부 열만 적은) 빈 탭은 빈 표로 둔다
    if(c.issues.length) throw new Error('시험 자료('+tab+')에 이전할 수 없는 값이 있습니다: '+JSON.stringify(c.issues.slice(0,3)));
    S.t[FMM.fmTable(k)]=FMM.fmPayload(k,c.rows).map(r=>{ const o={}; cols.forEach(col=>{ const v=r[col.name]; o[col.name]=v===null||v===undefined?null:(col.type==='int'||col.type==='num')?Number(v):String(v); });
      o.touched_at=new Date(t0+(i++)).toISOString().replace('Z','+00:00'); o.touched_by='대표'; return o; }); });
  const set=k=>S.t.app_setting.find(x=>x.setting_key===k);
  set('fin_source').setting_value='db'; set('fin_cutover_last').setting_value=JSON.stringify({at:'2026-12-30T07:00:00Z',by:'대표',on:true});
  S.t.app_screen.filter(x=>['cashflow','fixed','payout','vat','report','input','change','dash'].includes(x.screen_code)).forEach(x=>{ x.data_source='db'; });
}
// 시험 준비: 「인력 데이터 전환 확정」이 끝난 상태로 만든다 — 시트 모의 자료(sheets, 탭 이름 기준)를 실제 이전 도구의 점검 함수(hmCheck · hmPayload)로 바꿔 DB 모의에 넣는다.
function hrCutoverFromSheets(S,sheets){
  const R=SCHM.R, s10=(sheets||{})[R.S10[0]]||[SCHM.HEADERS.S10.slice()], head=(s10[0]||[]).map(x=>String(x??'').trim());
  const s10rows=s10.slice(1).map(r=>Object.fromEntries(head.map((h,i)=>[h,r[i]??'']))), codeMap=SCHM.hrCodeMapOf(s10rows);
  HMM.HM_KEYS.forEach(k=>{ const values=k==='CODE'?s10:((sheets||{})[R[k][0]]||[SCHM.HEADERS[k].slice()]);
    const c=k==='CODE'?HMM.hmCodeCheck(values):HMM.hmCheck(k,values,codeMap), cols=HMM.hmCols(k);
    S.t[HMM.hmTable(k)]=HMM.hmPayload(k,c.rows).map(r=>{ const o={}; cols.forEach(col=>{ const v=r[col.name]; o[col.name]=v===null||v===undefined?null:(col.type==='int'||col.type==='num')?Number(v):String(v); }); return o; }); });
  const set=k=>S.t.app_setting.find(x=>x.setting_key===k);
  set('hr_source').setting_value='db'; set('hr_cutover_last').setting_value=JSON.stringify({at:'2026-12-30T06:00:00Z',by:'대표',on:true});
  S.t.app_screen.filter(x=>SCHM.HR_DB_SCREENS.includes(x.screen_code)).forEach(x=>{ x.data_source='db'; });
  s10rows.forEach(r=>{ if(String(r.category||'')==='hr_setting'&&SCHM.HR_SETTING_KEYS.includes(r.setting_key)) set('hr.'+r.setting_key).setting_value=String(r.setting_value??''); });
}
// ── v5.2.0 통로 회사 · 업종 · 선투자(db/014)의 간이 모의 ── 실제 SQL 의 동작은 tests/db_class.mjs 가, 화면과 DB 의 연결은 tests/dom_class.mjs 가 확인한다.
const CLS_COLS=['route_party_id','industry','is_preinvest'];
// 받은 내용에 없는 칸은 기존 값을 유지하고, 빈 값은 null 로 둔다.
function clsKeep(S,o,e){ const cur=S.t.sales_pipeline.find(r=>r.pipeline_id===o.pipeline_id); CLS_COLS.forEach(c=>{ o[c]=Object.prototype.hasOwnProperty.call(e,c)?(e[c]||null):(cur?cur[c]??null:null); }); return o; }
function clsBad(S,e){ if(e.route_party_id&&!S.t.hr_party.some(p=>p.party_id===e.route_party_id)) return '통로 회사를 거래처에서 찾지 못했습니다: '+e.route_party_id; if(e.industry&&!S.t.hr_code.some(c=>c.code_id===e.industry&&c.category==='industry')) return '업종 코드를 찾지 못했습니다: '+e.industry; return ''; }
const CLASS_RPC=new Set(['sales_party_list','sales_route_add','industry_add','sales_classify_save','party_route_counts','std_save']);
function classRpc(S,name,a,who,role){
  if(!who||!role) return {error:'permission denied for function '+name,code:'42501',status:403};
  const admin=role==='ADMIN', lv=g=>admin?'E':((S.t.app_role_perm.find(x=>x.role_code===role&&x.group_code===g)||{}).perm_level||'N'), E=(error,code)=>({error,code:code||'P0001',status:code==='PT403'?403:code==='PT409'?409:400});
  const now=()=>new Date(Date.now()+(S.seq++)).toISOString(), norm=x=>String(x||'').toLowerCase().replace(/\s+/g,'').replace(/\(주\)|（주）|㈜|주식회사/g,''), tail=id=>{ const m=String(id||'').match(/(\d+)$/); return m?parseInt(m[1],10):0; };
  if(S.rpcFail&&S.rpcFail[name]) return {error:S.rpcFail[name]};
  if(name==='sales_party_list'){ if(!['G-SALES','G-FIN','G-DASH'].some(g=>lv(g)!=='N')) return E('영업 화면의 보기 권한이 없습니다.','PT403'); return {data:S.t.hr_party.map(p=>({party_id:p.party_id,name:p.name,roles:p.roles,rate_band:p.rate_band||null,is_active:p.is_active||'Y'}))}; }
  if(name==='party_route_counts'){ if(lv('G-HR')==='N') return E('인력 화면의 보기 권한이 없습니다.','PT403'); const m={}; S.t.sales_pipeline.forEach(o=>{ if(o.route_party_id) m[o.route_party_id]=(m[o.route_party_id]||0)+1; }); return {data:m}; }
  const addRoute=(nm,band)=>{ const c=S.t.hr_party.find(p=>norm(p.name)===norm(nm)||String(p.aliases||'').split(',').some(x=>x.trim()&&norm(x)===norm(nm))); if(c) return {party_id:c.party_id,name:c.name,roles:c.roles,rate_band:c.rate_band||null,is_active:c.is_active||'Y',existed:true};
    const id='PTY-'+String(S.t.hr_party.reduce((m,p)=>Math.max(m,tail(p.party_id)),0)+1).padStart(3,'0'), o=Object.fromEntries(SCHM.HEADERS.S27.map(h=>[h,null])); Object.assign(o,{party_id:id,name:String(nm).trim(),roles:'통로 회사',rate_band:band||null,is_active:'Y',created_at:now().slice(0,10),updated_at:now().slice(0,19).replace('T',' ')}); S.t.hr_party.push(o); return {party_id:id,name:o.name,roles:o.roles,rate_band:o.rate_band,is_active:'Y',existed:false}; };
  if(name==='sales_route_add'){ if(lv('G-SALES')!=='E') return E('영업 화면의 수정 권한이 없습니다.','PT403'); if(!norm(a.p_name)) return E('거래처 이름을 입력해 주세요.'); return {data:addRoute(a.p_name,a.p_band)}; }
  if(name==='industry_add'){ if(lv('G-SALES')!=='E'&&lv('G-HR')!=='E') return E('업종을 등록할 권한이 없습니다.','PT403'); if(!SCHM.ST.SECTORS.includes(a.p_sector)) return E('분야를 선택해 주세요.');
    const c=S.t.hr_code.find(x=>x.category==='industry'&&norm(x.setting_key)===norm(a.p_name)); if(c) return {data:{code_id:c.code_id,name:c.setting_key,sector:c.sector||null,existed:true,is_active:c.is_active||'Y'}};
    const id='IN-'+String(S.t.hr_code.filter(x=>/^IN-\d+$/.test(x.code_id)).reduce((m,x)=>Math.max(m,tail(x.code_id)),0)+1).padStart(3,'0'); S.t.hr_code.push({code_id:id,category:'industry',setting_key:String(a.p_name).trim(),setting_value:null,description:null,updated_at:now().slice(0,10),is_active:'Y',sort:S.t.hr_code.length+1,sector:a.p_sector}); return {data:{code_id:id,name:String(a.p_name).trim(),sector:a.p_sector,existed:false,is_active:'Y'}}; }
  if(name==='sales_classify_save'){ if(lv('G-SALES')!=='E') return E('영업 화면의 수정 권한이 없습니다.','PT403'); const rows=a.p_rows||[]; if(!rows.length) return E('저장할 내용이 없습니다.');
    for(const e of rows){ const cur=S.t.sales_pipeline.find(r=>r.pipeline_id===e.pipeline_id); if(!cur) return E('사업기회를 찾지 못했습니다: '+e.pipeline_id); if(!e.expected||cur.updated_at!==e.expected) return E(e.pipeline_id+' 을(를) 다른 사용자가 먼저 저장했습니다(변경자: '+cur.updated_by+'). 저장하지 않았습니다. 다시 불러온 뒤 저장해 주세요.','PT409'); const b=clsBad(S,e); if(b) return E(b); }
    let saved=0,np=0; rows.forEach(e=>{ const cur=S.t.sales_pipeline.find(r=>r.pipeline_id===e.pipeline_id), old=JSON.stringify(CLS_COLS.map(c=>cur[c]||null)); if(e.route_name){ const p=addRoute(e.route_name); cur.route_party_id=p.party_id; if(!p.existed) np++; } CLS_COLS.forEach(c=>{ if(Object.prototype.hasOwnProperty.call(e,c)) cur[c]=e[c]||null; }); if(JSON.stringify(CLS_COLS.map(c=>cur[c]||null))!==old){ saved++; cur.updated_at=now(); cur.updated_by=who.user_name; } }); return {data:{saved,new_parties:np}}; }
  if(name==='std_save'){ if(!admin) return E('관리자만 실행할 수 있습니다.','PT403'); const p=a.p||{}; if(Number(p.band_consulting)<=Number(p.band_finance)) return E('컨설팅펌 단가대의 시작 금액은 금융 단가대보다 커야 합니다.'); SCHM.STD_KEYS.forEach(([k])=>{ S.t.app_setting.find(x=>x.setting_key==='std.'+k).setting_value=String(p[k]??''); }); return {data:p}; }
  return {error:'모의에 없는 함수 '+name};
}
// ── 영업 저장 함수의 간이 모의(v4.4.0) ──
function salesRpc(S,name,a,who,role){
  if(!who||!role) return {error:'permission denied for function '+name,code:'42501',status:403};
  const admin=role==='ADMIN', lv=g=>admin?'E':((S.t.app_role_perm.find(x=>x.role_code===role&&x.group_code===g)||{}).perm_level||'N');
  const canEdit=lv('G-SALES')==='E', now=()=>new Date(Date.now()+(S.seq++)).toISOString(), set=k=>S.t.app_setting.find(x=>x.setting_key===k);
  const year=new Date(Date.now()+9*3600*1000).toISOString().slice(0,4), today=new Date(Date.now()+9*3600*1000).toISOString().slice(0,10);
  const tail=id=>{ const m=String(id||'').match(/(\d+)$/); return m?parseInt(m[1],10):0; };
  const last=(t,pk)=>S.t[t].reduce((m,r)=>Math.max(m,tail(r[pk])),0);
  const fmt=(kind,n)=>kind==='H'?'H-'+String(n).padStart(4,'0'):kind+'-'+year+'-'+String(n).padStart(3,'0');
  const conv=(key,e)=>{ const T=MG.MG_TABS[key], o={}; BK_COLS[T.table].forEach(c=>{ if(c==='updated_by'||(c==='updated_at'&&key!=='S11')||c==='sort') return; const ty=T.types[c], v=e[c]===undefined||e[c]===null?'':e[c];
    if((ty==='int'||ty==='num')&&v!==''&&!/^-?\d+(\.\d+)?$/.test(String(v))) throw new Error('invalid input syntax for type '+(ty==='int'?'bigint':'numeric')+': "'+v+'"');
    if(ty==='int'&&/\./.test(String(v))) throw new Error('invalid input syntax for type bigint: "'+v+'"');
    o[c]=ty==='int'?Number(v||0):ty==='num'?(v===''?null:Number(v)):ty==='date'?(v===''?null:String(v)):String(v); }); return o; };
  const touch=o=>{ o.updated_at=now(); o.updated_by=who.user_name; return o; };
  const addHist=h=>{ let n=last('sales_history','hist_id'); (h||[]).forEach(x=>{ n++; S.t.sales_history.push({hist_id:fmt('H',n),changed_at:today+' 10:00',pipeline_id:x.pl||'',target:x.target||'',old_value:String(x.old??''),new_value:String(x.newv??''),reason:x.reason||'',source:x.source||''}); }); return (h||[]).length; };
  const audit=(action,b,af)=>S.t.app_audit_log.push({log_id:++S.seq,logged_at:new Date().toISOString(),actor_id:who.user_id,actor_name:who.user_name,action,target:'화면의 영업 데이터',before_value:b,after_value:af});
  const kst=iso=>new Date(new Date(iso).getTime()+9*3600*1000).toISOString().slice(0,16).replace('T',' ');
  try{
    if(S.rpcFail&&S.rpcFail[name]) return {error:S.rpcFail[name]};
    if(S.rpcHook){ const m=S.rpcHook(name,a); if(m) return {error:m}; }   // 시험이 정한 호출만 실패시킨다
    if(name==='sales_add_history'){ if(!canEdit) return {error:'new row violates row-level security policy for table "sales_history"',code:'42501',status:403}; return {data:addHist(a.p_hist)}; }
    if(name==='sales_pipeline_save'){
      if(!canEdit) return {error:'영업 화면의 수정 권한이 없습니다.',code:'PT403',status:403};
      const e={...a.p_row}; let hist=(a.p_hist||[]).slice(), isNew=false, prjId=null, follow=false;
      if(!e.pipeline_id){ isNew=true; e.pipeline_id=fmt('PL',last('sales_pipeline','pipeline_id')+1); if(!e.created_at) e.created_at=today; hist=hist.map(h=>h.pl?h:{...h,pl:e.pipeline_id}); }
      else{ const cur=S.t.sales_pipeline.find(r=>r.pipeline_id===e.pipeline_id); if(!cur) return {error:'사업기회를 찾지 못했습니다: '+e.pipeline_id};
        if(!a.p_expected||cur.updated_at!==a.p_expected) return {error:`다른 사용자가 먼저 저장했습니다. (변경자: ${cur.updated_by}, 일시: ${kst(cur.updated_at)}) 새로 고침한 뒤 다시 저장해 주세요.`,code:'PT409',status:409}; }
      if(!MG_STATUS.includes(e.status)) return {error:'new row for relation "sales_pipeline" violates check constraint "sales_pipeline_status_check"',code:'23514'};
      const bad=clsBad(S,e); if(bad) return {error:bad};
      const o=clsKeep(S,touch(conv('S01',e)),e); const i=S.t.sales_pipeline.findIndex(r=>r.pipeline_id===o.pipeline_id); if(i>=0) S.t.sales_pipeline[i]=o; else S.t.sales_pipeline.push(o);
      if(['확정','수주','계약','종료'].includes(e.status)){
        let pj=S.t.sales_project.filter(r=>r.pipeline_id===o.pipeline_id).sort((x,y)=>x.project_id<y.project_id?-1:1)[0];
        if(pj){ Object.assign(pj,{project_name:o.opportunity,client:o.client,end_client:o.end_client,contract_amount:o.contract_amount,start_date:o.expected_start,end_date:o.expected_end,status:e.status,payment_terms:o.payment_cycle}); touch(pj); prjId=pj.project_id; }
        else{ prjId=fmt('PRJ',last('sales_project','project_id')+1); S.t.sales_project.push(touch({project_id:prjId,project_name:o.opportunity,client:o.client,end_client:o.end_client,contract_amount:o.contract_amount,start_date:o.expected_start,end_date:o.expected_end,status:e.status,payment_terms:o.payment_cycle,pipeline_id:o.pipeline_id,memo:'단계 전환 자동생성'})); }
      }else if(['포기','실주'].includes(e.status)){
        S.t.sales_project.filter(r=>r.pipeline_id===o.pipeline_id&&r.status!==e.status).forEach(pj=>{ hist.push({pl:o.pipeline_id,target:'연결 프로젝트 상태',old:pj.status,newv:e.status,reason:e.status+' 전환 자동 동기화',source:'pipeline'}); pj.status=e.status; touch(pj); });
        if(!admin&&S.t.sales_project.some(r=>r.pipeline_id===o.pipeline_id)&&!S.t.sales_followup.some(f=>f.pipeline_id===o.pipeline_id&&f.status==='대기')){
          S.t.sales_followup.push({followup_id:++S.seq,pipeline_id:o.pipeline_id,kind:'청구 일정 정리',to_status:e.status,status:'대기',requested_by:who.user_name,requested_at:new Date().toISOString(),done_by:'',done_at:null,memo:''}); follow=true; }
      }
      addHist(hist);
      return {data:{pipeline_id:o.pipeline_id,is_new:isNew,project_id:prjId,followup:follow,updated_at:o.updated_at}};
    }
    if(name==='sales_estimate_replace'||name==='sales_estimate_append'){
      if(!canEdit) return {error:'영업 화면의 수정 권한이 없습니다.',code:'PT403',status:403};
      const pid=a.p_pipeline_id; if(!S.t.sales_pipeline.some(r=>r.pipeline_id===pid)) return {error:'사업기회를 찾지 못했습니다: '+pid};
      if(name==='sales_estimate_replace'){
        const mine=S.t.sales_estimate.filter(r=>r.pipeline_id===pid).sort((x,y)=>x.updated_at<y.updated_at?1:-1), cur=mine[0]?mine[0].updated_at:null;
        if((cur||null)!==(a.p_expected||null)) return {error:`다른 사용자가 먼저 저장했습니다. (변경자: ${mine[0]?mine[0].updated_by:'확인하지 못했습니다'}, 일시: ${cur?kst(cur):'삭제됨'}) 새로 고침한 뒤 다시 저장해 주세요.`,code:'PT409',status:409};
      }
      let n=last('sales_estimate','estimate_id'); const add=(a.p_rows||[]).map(e=>{ n++; return touch(conv('S12',{...e,estimate_id:fmt('EST',n),pipeline_id:pid,created_at:e.created_at||today})); });
      if(name==='sales_estimate_replace') S.t.sales_estimate=S.t.sales_estimate.filter(r=>r.pipeline_id!==pid);
      S.t.sales_estimate.push(...add);
      if(name==='sales_estimate_append') return {data:add.map(r=>r.estimate_id)};
      addHist(a.p_hist); return {data:{pipeline_id:pid,rows:add.length,updated_at:add.length?add[add.length-1].updated_at:null}};
    }
    if(name==='sales_grade_rate_save'){
      if(!admin) return {error:'관리자만 실행할 수 있습니다.',code:'PT403',status:403};
      if(!Array.isArray(a.p_rows)||!a.p_rows.length) return {error:'저장할 단가표가 없습니다.'};
      const rows=a.p_rows.map((e,i)=>({...conv('S11',e),sort:i+1})); if(new Set(rows.map(r=>r.set_id+'|'+r.grade)).size!==rows.length) return {error:'같은 세트에 같은 등급이 두 번 들어 있습니다.'};
      S.t.sales_grade_rate=rows; return {data:rows.length};
    }
    if(name==='sales_change_apply'){
      if(!admin&&lv('G-FIN')!=='E') return {error:'프로젝트 변경을 적용할 권한이 없습니다.',code:'PT403',status:403};   // v4.8.0 db/011: 관리자 또는 자금 「보기 · 수정」
      const pid=a.p_pipeline_id; if(!S.t.sales_pipeline.some(r=>r.pipeline_id===pid)) return {error:'사업기회를 찾지 못했습니다: '+pid};
      let n=0, h=0;
      if(a.p_estimates){ if(a.p_estimates.some(e=>!e.estimate_id)) return {error:'번호가 없는 견적 행이 있습니다.'}; if(a.p_estimates.some(e=>e.pipeline_id!==pid)) return {error:'다른 사업기회의 견적 행이 들어 있습니다'};
        const add=a.p_estimates.map(e=>touch(conv('S12',e))); S.t.sales_estimate=S.t.sales_estimate.filter(r=>r.pipeline_id!==pid).concat(add); n=add.length; }
      if(a.p_pipeline){ const o=touch(conv('S01',a.p_pipeline)); const i=S.t.sales_pipeline.findIndex(r=>r.pipeline_id===o.pipeline_id); S.t.sales_pipeline[i]=o; }
      if(a.p_project){ const o=touch(conv('S03',a.p_project)); const i=S.t.sales_project.findIndex(r=>r.project_id===o.project_id); if(i<0) return {error:'프로젝트를 찾지 못했습니다: '+o.project_id}; S.t.sales_project[i]=o; }
      if(a.p_hist) h=addHist(a.p_hist);
      return {data:{estimates:n,history:h}};
    }
    if(name==='sales_followup_done'){
      if(!admin&&lv('G-FIN')!=='E') return {error:'대기 건을 처리할 권한이 없습니다.',code:'PT403',status:403};   // v4.8.0 db/011(결정 D3)
      const f=S.t.sales_followup.find(x=>String(x.followup_id)===String(a.p_id)); if(!f) return {error:'대기 건을 찾지 못했습니다: '+a.p_id};
      if(f.status==='완료') return {error:'이미 완료 처리된 건입니다. (처리자: '+f.done_by+')'};
      Object.assign(f,{status:'완료',done_by:who.user_name,done_at:new Date().toISOString(),memo:a.p_memo||''}); return {data:{followup_id:f.followup_id,done_by:who.user_name}};
    }
    if(name==='sales_cutover'){
      if(!admin) return {error:'관리자만 실행할 수 있습니다.'};
      const src=set('sales_source'), parse=k=>{ try{ return JSON.parse(set(k).setting_value||'null'); }catch(e){ return null; } };
      if(a.p_on){
        if(src.setting_value==='db') return {error:'이미 전환이 확정되어 있습니다.'};
        const lastM=parse('sales_migrate_last'), cmp=parse('sales_compare_last');
        if(!lastM) return {error:'이전을 실행한 기록이 없습니다. 「이전 실행」을 먼저 실행해 주세요.'};
        if(!cmp||cmp.ok!==true) return {error:'마지막 대조 결과가 전부 일치가 아닙니다. 「대조」를 다시 실행해 주세요.'};
        if(new Date(cmp.at)<new Date(lastM.at)) return {error:'대조한 뒤에 이전을 다시 실행했습니다. 「대조」를 다시 실행해 주세요.'};
        for(const k of ['S01','S03','S11','S12','S14']){ if(S.t[MG.MG_TABS[k].table].length!==((cmp.tabs[k]||{}).dbN)) return {error:'대조한 뒤에 DB 의 내용이 바뀌었습니다. 「대조」를 다시 실행해 주세요.'}; }
        Object.keys(a.p_calc||{}).forEach(k=>{ const x=set('calc.'+k); if(x) x.setting_value=String(a.p_calc[k]??''); });
        src.setting_value='db'; S.t.app_screen.filter(x=>['pipeline','estimate','project'].includes(x.screen_code)).forEach(x=>{ x.data_source='db'; });
      }else{
        if(src.setting_value!=='db') return {error:'전환이 확정된 상태가 아닙니다.'};
        src.setting_value='sheet'; S.t.app_screen.filter(x=>['pipeline','estimate','project'].includes(x.screen_code)).forEach(x=>{ x.data_source='sheet'; });
      }
      const res={at:new Date().toISOString(),by:who.user_name,on:!!a.p_on}; set('sales_cutover_last').setting_value=JSON.stringify(res);
      audit(a.p_on?'영업 데이터 전환 확정':'영업 데이터 전환 해제',a.p_on?'시트':'DB',a.p_on?'DB':'시트'); return {data:res};
    }
  }catch(e){ return {error:e.message||String(e),code:'22P02'}; }
  return {error:'모의에 없는 함수 '+name};
}
const MG_STATUS=['기회','확정','수주','계약','종료','포기','실주'];
// 시험 준비: 「전환 확정」이 끝난 상태로 만든다 — 시트 모의 자료(sheets)를 실제 이전 도구의 점검 함수(mgCheck · mgRefs)로 바꿔 DB 모의에 넣는다.
// 기존 화면 시험이 같은 자료를 DB 경로로 읽게 되므로, 그 시험들이 통과하면 전환 전후의 수치가 같다는 뜻이다(AT-MG-05).
function cutoverFromSheets(S,sheets,calc){
  const SCH=require('vm'); const ctx={console,module:{exports:{}}}; SCH.createContext(ctx);
  SCH.runInContext(fs.readFileSync(path.join(ROOT,'js/schema.js'),'utf8')+'\n'+fs.readFileSync(path.join(ROOT,'tests/_migrate/migrate.js'),'utf8').replace("require('../../js/schema.js').SALES_TABS",'SALES_TABS')+'\nthis.__x={mgCheck,mgRefs,R,MG_ORDER};',ctx);
  const X=ctx.__x, checked={}; X.MG_ORDER.forEach(k=>{ checked[k]=X.mgCheck(k,(sheets||{})[X.R[k][0]]||[JSON.parse(JSON.stringify(ctx.HEADERS?ctx.HEADERS[k]:[]))]); });
  const ref=X.mgRefs(checked), data={}; X.MG_ORDER.forEach(k=>{ data[k]=JSON.parse(JSON.stringify(ref.keep[k]||checked[k].rows)); });
  const who={user_id:UID.admin,user_name:'대표'}; const r=mgLoadMock(S,data,who); if(r.error) throw new Error('시험 준비(전환) 실패: '+r.error);
  S.t.app_setting.find(x=>x.setting_key==='sales_source').setting_value='db';
  S.t.app_screen.filter(x=>['pipeline','estimate','project'].includes(x.screen_code)).forEach(x=>{ x.data_source='db'; });
  Object.keys(calc||{}).forEach(k=>{ const x=S.t.app_setting.find(y=>y.setting_key==='calc.'+k); if(x) x.setting_value=String(calc[k]); });
  return data;
}
// js/perm.js permLoad 와 같은 계산(저장된 로그인 정보에 넣을 화면별 권한)
function permsOf(S,rc){
  if(rc==='ADMIN') return null;
  const g={}; S.t.app_role_perm.filter(x=>x.role_code===rc).forEach(x=>{ g[x.group_code]=x.perm_level; });
  const o={}; S.t.app_screen.forEach(x=>{ const grp=g[x.group_code]||'N'; o[x.screen_code]={lv:x.data_source==='db'?grp:'N',src:x.data_source,grp}; });
  return o;
}
// 로그인된 상태로 시작하기 위한 주입 스크립트(관리자 기본). who: 'admin'|'sales'|...|null(로그아웃 상태)
function initScript(S,who){
  if(!who) return `try{if(!sessionStorage.getItem('hfc_test_init')){sessionStorage.setItem('hfc_test_init','1');sessionStorage.removeItem('hfc_me');sessionStorage.removeItem('hfc_sb');}}catch(e){}`;   // 탭에서 한 번만(로그인 후 화면 이동 때 다시 지우지 않게)
  const a=S.auth.find(x=>x.id===UID[who]), r=S.t.app_user.find(x=>x.user_id===a.id), rn=(S.t.app_role.find(x=>x.role_code===r.role_code)||{}).role_name;
  const me={user_id:r.user_id,login_id:r.login_id,user_name:r.user_name,role_code:r.role_code,is_active:r.is_active,must_change_pw:r.must_change_pw,role_name:rn,lock_minutes:10,perms:permsOf(S,r.role_code)};
  return `try{if(!sessionStorage.getItem('hfc_test_init')){sessionStorage.setItem('hfc_test_init','1');sessionStorage.setItem('hfc_me',${JSON.stringify(JSON.stringify(me))});sessionStorage.setItem('hfc_sb',${JSON.stringify(JSON.stringify(session(a)))});}}catch(e){}`;
}
module.exports={classRpc,closeRpc,closeInfoOf,SB_TEST_URL,UID,newState,handleRoute,initScript,umdPath,fakeAdmin,fnHandle,permsOf,bkDeps,cutoverFromSheets,salesRpc,hrRpc,hrCutoverFromSheets,finRpc,finCutoverFromSheets};
