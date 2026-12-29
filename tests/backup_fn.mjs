// tests/backup_fn.mjs — 서버 기능 backup 통합 시험(Phase 1 설계서 §9, AT-BK-01~04).
// 실제 PostgreSQL 엔진(@electric-sql/pglite)에 db/001~004 를 실행하고, 서버 기능의 실제 소스(functions/backup/index.js)를 구글 시트 모의(tests/_gs_fake.js)와 함께 돌린다.
// 사용: @electric-sql/pglite 가 설치된 폴더에서 HFC_ROOT=<저장소> node backup_fn.mjs. 실제 Supabase·구글 확인은 별도(대표 수행).
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'; import os from 'os'; import path from 'path'; import { createRequire } from 'module';
const ROOT=process.env.HFC_ROOT||new URL('..',import.meta.url).pathname; const require=createRequire(import.meta.url);
const {newGoogle}=require(path.join(ROOT,'tests/_gs_fake.js'));
const src=fs.readFileSync(path.join(ROOT,'functions/backup/index.js'),'utf8').replace(/^import .*$/m,'');
const tmp=path.join(os.tmpdir(),'hfc-backup-'+process.pid+'.mjs'); fs.writeFileSync(tmp,src);
const F=await import('file://'+tmp);
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const db=new PGlite();
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const sqls=fs.readdirSync(path.join(ROOT,'db')).filter(f=>/^00[1-4]_.*\.sql$/.test(f)).sort();
const A='00000000-0000-0000-0000-00000000000a',S='00000000-0000-0000-0000-00000000000b',H='00000000-0000-0000-0000-00000000000c',X='00000000-0000-0000-0000-00000000000d';
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal'),('${S}','hong01@hfc.internal'),('${H}','kim02@hfc.internal'),('${X}','lee03@hfc.internal');`);
for(let k=0;k<2;k++) for(const f of sqls) await db.exec(fs.readFileSync(path.join(ROOT,'db',f),'utf8'));   // 두 번 실행해도 같은 결과
const TRICKY="줄바꿈\n둘째 줄, 쉼표, \"큰따옴표\" '작은따옴표'\t탭 =SUM(A1) +82 007 1e5 true  끝 공백 ";
await db.query(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active,memo,deactivated_at) values ($1,'hong01','홍길동','SALES',false,true,$4,null),($2,'kim02','김영희','HR',false,true,'',null),($3,'lee03','이철수','MGMT',false,false,'=1+2','2026-12-20 01:02:03.456789+00')`,[S,H,X,TRICKY]);
await db.exec(`insert into app_setting(setting_key,setting_value) values ('test_empty',''),('test_num','00123') on conflict do nothing;`);
const q=async(s,p)=>(await db.query(s,p)).rows;
// ── 서버용 클라이언트(service_role) 대역: 서버 기능이 쓰는 호출만 PostgreSQL 로 옮긴다 ──
const asSvc=async fn=>{ await db.exec("reset role; select set_config('request.jwt.claim.sub','',false); set role service_role;"); try{ return await fn(); } finally{ await db.exec('reset role'); } };
const admin={
  from(table){ const st={f:[],op:'select',cols:'*',val:null};
    const run=async single=>{ try{ return await asSvc(async()=>{
        const w=st.f.length?' where '+st.f.map(([k],i)=>`${k}::text = $${i+1}`).join(' and '):''; const pv=st.f.map(([,v])=>String(v));
        if(st.op==='insert'){ const ks=Object.keys(st.val); await db.query(`insert into public.${table}(${ks.join(',')}) values (${ks.map((_,i)=>'$'+(i+1)).join(',')})`,ks.map(k=>st.val[k])); return {data:null,error:null}; }
        if(st.op==='update'){ const ks=Object.keys(st.val); await db.query(`update public.${table} set ${ks.map((k,i)=>`${k} = $${pv.length+i+1}`).join(', ')}${w}`,pv.concat(ks.map(k=>st.val[k]))); return {data:null,error:null}; }
        const r=(await db.query(`select ${st.cols} from public.${table}${w}`,pv)).rows; return single?{data:r[0]||null,error:null}:{data:r,error:null}; }); }catch(e){ return {data:null,error:{message:e.message}}; } };
    const b={select(c){ st.cols=c||'*'; return b; },eq(k,v){ st.f.push([k,v]); return b; },maybeSingle(){ return run(true); },insert(v){ st.op='insert'; st.val=v; return b; },update(v){ st.op='update'; st.val=v; return b; },then(a,c){ return run(false).then(a,c); }};
    return b; },
  async rpc(name,args){ try{ return await asSvc(async()=>{ const ks=Object.keys(args||{}); const r=(await db.query(`select public.${name}(${ks.map((k,i)=>`${k} => $${i+1}`).join(', ')}) as r`,ks.map(k=>typeof args[k]==='object'?JSON.stringify(args[k]):args[k]))).rows; return {data:r[0].r,error:null}; }); }catch(e){ return {data:null,error:{message:e.message}}; } },
  auth:{ async getUser(tok){ const r=await q('select id,email from auth.users where $1 = \'tok-\'||id::text',[tok]); return r[0]?{data:{user:r[0]},error:null}:{data:{user:null},error:{message:'invalid token'}}; },
    admin:{ async deleteUser(id){ try{ await db.query('delete from auth.users where id=$1',[id]); return {error:null}; }catch(e){ return {error:{message:e.message}}; } } } }
};
const g=newGoogle(); const SECRET='cron-secret-0123456789abcdef';
const ENV={GOOGLE_SA_JSON:g.saJson,BACKUP_SHEET_DAILY:'https://docs.google.com/spreadsheets/d/DAILY/edit#gid=0',BACKUP_SHEET_WEEKLY:'WEEKLY',BACKUP_CRON_SECRET:' '+SECRET+' '};
let NOW=new Date('2026-12-29T03:00:00Z');   // 화요일(한국시간)
const call=async(body,o={})=>{ const h={'Content-Type':'application/json'}; if(o.tok!==null) h.Authorization='Bearer '+(o.tok||'tok-'+A); if(o.secret) h['x-backup-secret']=o.secret;
  const res=await F.handle(new Request('https://x/functions/v1/backup',{method:'POST',headers:h,body:JSON.stringify(body)}),{admin,env:o.env||ENV,fetch:g.fetch,now:()=>NOW}); const text=await res.text(); return {status:res.status,j:JSON.parse(text),text}; };
const dump=async()=>{ const o={}; for(const t of (await q('select table_name from app_backup_table order by sort'))) o[t.table_name]=(await q('select public.app_backup_read($1) r',[t.table_name]))[0].r; return o; };
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const TABLES=(await q('select table_name from app_backup_table order by sort')).map(r=>r.table_name);

// ── 목록·권한 ──
let r=await q("select tablename from pg_tables where schemaname='public' and tablename<>'app_backup_table' and tablename not in (select table_name from app_backup_table)");
chk(r.length===0,'public 의 모든 표가 백업 대상 목록에 있음(표를 추가하고 목록에 넣지 않으면 실패)'+(r.length?' — 누락: '+r.map(x=>x.tablename).join(','):''));
chk(TABLES.length===7&&TABLES[TABLES.length-1]==='app_audit_log','백업 대상 7개, 참조되는 표가 먼저');
const asRole=async(role,uid,s)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid}',false); set role ${role};`); try{ await db.query(s); return ''; }catch(e){ return e.message; } finally{ await db.exec('reset role'); } };
chk(!!(await asRole('authenticated',A,'select * from app_backup_table')),'관리자 로그인으로도 화면에서는 목록 표 조회 불가(서버 기능만)');
chk(!!(await asRole('authenticated',A,"select app_backup_read('app_user')")),'화면에서 내보내기 함수 실행 불가');
chk(!!(await asRole('authenticated',A,"select app_restore_tables('{}'::jsonb)")),'화면에서 복원 함수 실행 불가');
chk(!!(await asRole('anon','',"select app_backup_list()")),'로그인 없는 호출: 목록 함수 실행 불가');

// ── AT-BK-04 호출 검증 ──
r=await call({action:'backup'},{tok:null}); chk(r.status===401,'AT-BK-04 로그인 정보 없는 호출(공개용 키만) 거절');
r=await call({action:'backup'},{tok:'tok-'+S}); chk(r.status===403,'AT-BK-04 직원의 백업 호출 거절');
r=await call({action:'restore',file:'daily',tables:['app_user'],confirm:'복원'},{tok:'tok-'+S}); chk(r.status===403,'AT-BK-04 직원의 복원 호출 거절');
r=await call({action:'preview',file:'daily'},{tok:'tok-'+X}); chk(r.status===403,'사용 중지 계정의 호출 거절');
r=await call({action:'auto'},{tok:null}); chk(r.status===401,'AT-BK-04 비밀 값 없는 자동 호출 거절');
r=await call({action:'auto'},{tok:null,secret:SECRET+'x'}); chk(r.status===401,'틀린 비밀 값 거절');
r=await call({action:'auto'},{tok:'tok-'+A}); chk(r.status===401,'관리자 로그인만으로는 자동 호출 불가(비밀 값 필요)');
r=await call({action:'auto'},{tok:null,secret:'short',env:{...ENV,BACKUP_CRON_SECRET:'short'}}); chk(r.status===503,'비밀 값이 20자보다 짧게 등록되면 자동 호출 거절');
chk(g.calls.length===0,'거절된 호출은 구글에 접속하지 않음');
r=await call({action:'status'},{env:{BACKUP_SHEET_DAILY:'DAILY'}}); chk(r.status===200&&r.j.ready===false&&same(r.j.missing,['GOOGLE_SA_JSON','BACKUP_SHEET_WEEKLY'])&&r.j.cron_secret_ready===false,'상태 조회: 등록되지 않은 환경 값의 이름을 알려 줌');
r=await call({action:'backup'},{env:{BACKUP_SHEET_DAILY:'DAILY'}}); chk(r.status===503&&/GOOGLE_SA_JSON/.test(r.j.error),'환경 값이 없으면 백업을 시작하지 않고 사유 표시');
r=await call({action:'status'}); chk(r.j.ready===true&&r.j.cron_secret_ready===true&&!r.text.includes(SECRET)&&!r.text.includes('PRIVATE KEY')&&!r.text.includes('gserviceaccount'),'상태 조회 응답에 비밀 값·열쇠 내용 없음');

// ── AT-BK-01 수동 백업 ──
const D0=await dump();
r=await call({action:'backup'});
chk(r.status===200&&r.j.ok&&same(r.j.files,['daily','weekly']),'AT-BK-01 수동 백업 성공(주간 파일에 백업이 없으면 함께 기록)');
chk(TABLES.every(t=>r.j.tables[t]===D0[t].rows.length),'표별 행 수가 DB 와 일치');
chk(TABLES.every(t=>g.tab('DAILY',t)&&g.tab('DAILY',t).cells.length===D0[t].rows.length+1),'일간 파일: 표마다 탭 하나, 행 수 일치(열 이름 줄 포함)');
chk(g.tab('DAILY','_백업정보').cells[1][1]==='완료'&&g.tab('WEEKLY','_백업정보').cells[1][1]==='완료','백업 정보 탭 상태 = 완료');
chk(g.tab('DAILY','app_user').rows===D0.app_user.rows.length+1&&g.tab('DAILY','app_user').cols===D0.app_user.cols.length,'탭의 칸 수를 내용에 맞춤(이전 내용이 남지 않음)');
r=await q("select setting_key k, setting_value v from app_setting where setting_key like 'backup_last%' order by 1");
chk(r[0].v===NOW.toISOString()&&JSON.parse(r[1].v).ok===true,'마지막 백업 일시·결과 저장');
r=await q("select actor_name,target,after_value from app_audit_log where action='백업'"); chk(r.length===1&&r[0].actor_name==='대표'&&r[0].target==='일간 백업 · 주간 백업','백업 관리 기록(실행자·대상)');
NOW=new Date('2026-12-29T18:30:00Z');   // 한국시간 수요일 03:30
r=await call({action:'auto'},{tok:null,secret:SECRET}); chk(r.status===200&&same(r.j.files,['daily'])&&r.j.kind==='자동','AT-BK-01 자동 백업(평일): 일간 파일만');
r=await q("select actor_name from app_audit_log where action='백업' order by log_id desc limit 1"); chk(r[0].actor_name==='시스템','자동 백업의 실행자는 「시스템」');
NOW=new Date('2027-01-02T18:30:00Z');   // 한국시간 일요일 03:30
r=await call({action:'auto'},{tok:null,secret:SECRET}); chk(r.status===200&&same(r.j.files,['daily','weekly']),'자동 백업(일요일): 일간과 주간 파일');
NOW=new Date('2027-01-04T02:00:00Z');
r=await call({action:'backup'}); chk(same(r.j.files,['daily']),'수동 백업: 주간 파일에 백업이 있으면 일간 파일만');

// ── 미리보기 ──
const B0=await dump();   // 이 시점 DB = 일간 백업 내용보다 「백업」 기록 1건·마지막 결과 값이 새롭다
r=await call({action:'preview',file:'daily'});
chk(r.status===200&&r.j.usable&&r.j.at===NOW.toISOString()&&r.j.tables.length===7,'미리보기: 백업 일시와 표 7개');
const pv=Object.fromEntries(r.j.tables.map(t=>[t.table_name,t]));
chk(pv.app_user.current===4&&pv.app_user.backup===4&&pv.app_audit_log.current===pv.app_audit_log.backup+1,'미리보기: 표별 현재 행 수와 백업 행 수');
r=await call({action:'preview',file:'monthly'}); chk(r.status===400,'없는 백업 파일 선택 거절');

// ── AT-BK-02·03 변경 후 복원 ──
const SHEET=Object.fromEntries(TABLES.map(t=>[t,F.parseTab(g.tab('DAILY',t).cells)]));   // 시트에 들어 있는 백업 내용
chk(same(SHEET.app_user,(await dump()).app_user),'AT-BK-02 시트 내용이 DB 내보내기와 같음(줄바꿈·쉼표·따옴표·=·앞자리 0·끝 공백·빈 값·일시·참/거짓)');
chk(g.tab('DAILY','app_user').cells.some(row=>row.includes('\\N'))&&g.tab('DAILY','app_user').cells.some(row=>row.includes('')),'빈 값(null)과 빈 문자를 시트에서 구분');
await db.exec(`delete from app_user where login_id='kim02'; update app_user set memo='바뀜', user_name='홍길순' where login_id='hong01';
  update app_role_perm set perm_level='E', updated_by='누군가' where role_code='SALES' and group_code='G-FIN';
  update app_role set role_name='세일즈' where role_code='SALES'; delete from app_setting where setting_key='test_empty'; update app_setting set setting_value='99' where setting_key='lock_minutes';
  delete from app_audit_log where action='백업';`);
r=await call({action:'restore',file:'daily',tables:TABLES}); chk(r.status===400,'확인 문구 없이는 복원하지 않음');
r=await call({action:'restore',file:'daily',tables:[],confirm:'복원'}); chk(r.status===400,'표를 선택하지 않으면 복원하지 않음');
r=await call({action:'restore',file:'daily',tables:['app_user','pg_class'],confirm:'복원'}); chk(r.status===400,'목록에 없는 표는 복원 거절');
const M0=await dump();
r=await call({action:'restore',file:'daily',tables:TABLES,confirm:'복원'});
chk(r.status===200&&r.j.ok&&r.j.tables.every(t=>t.match)&&r.j.reissue.length===0&&r.j.removed.length===0,'AT-BK-03 전체 복원 성공, 복원 후 행 수 대조 일치');
let D1=await dump();
chk(['app_role','app_screen_group','app_screen','app_role_perm','app_user'].every(t=>same(D1[t],SHEET[t])),'AT-BK-03 역할·화면·권한·사용자 표가 백업 내용과 완전히 같음');
chk(same(D1.app_user,B0.app_user)&&same(D1.app_role_perm,B0.app_role_perm),'삭제한 직원·변경한 권한·변경자·변경 일시가 원래 값으로 복귀(AT-BK-02 형식 왕복)');
const setRows=o=>o.rows.filter(x=>!String(x[0]).startsWith('backup_last'));
chk(same(setRows(D1.app_setting),setRows(SHEET.app_setting)),'설정 표 복원(빈 문자 값·앞자리 0 포함)');
r=await q("select setting_value v from app_setting where setting_key='backup_last_at'"); chk(r[0].v===NOW.toISOString(),'마지막 백업 일시는 복원으로 과거 값이 되지 않음');
chk(D1.app_audit_log.rows.length===SHEET.app_audit_log.rows.length+1&&same(D1.app_audit_log.rows.slice(0,-1),SHEET.app_audit_log.rows),'관리 기록 복원 + 「복원」 기록 1건 추가');
r=await q("select action,actor_name,target from app_audit_log order by log_id desc limit 1"); chk(r[0].action==='복원'&&r[0].actor_name==='대표'&&/일간 백업/.test(r[0].target),'복원 관리 기록(실행자·백업 파일·백업 일시)');
r=await q("select count(*)::int c from app_audit_log where action in ('권한 변경','역할 이름 변경')"); chk(r[0].c===0,'복원은 「권한 변경」·「역할 이름 변경」으로 기록되지 않음');
chk(TABLES.every(t=>same(F.parseTab(g.tab('DAILY','복원전_'+t).cells),M0[t])),'AT-BK-03 복원 직전 상태를 「복원전_」 탭에 보관');
chk(g.tab('DAILY','복원전_정보').cells[4][1]==='복원 직전 보관','「복원전_정보」 탭에 보관 일시 기록');
r=await asRole('authenticated',A,"update app_role_perm set perm_level='V' where role_code='HR' and group_code='G-SALES'");
r=await q("select count(*)::int c from app_audit_log where action='권한 변경'"); chk(r[0].c===1,'복원 후 화면에서의 권한 변경은 정상 기록(자동 번호 충돌 없음)');
await db.exec("update app_role_perm set perm_level='N' where role_code='HR' and group_code='G-SALES'");

// ── 일부 표만 복원 ──
await db.exec("update app_role_perm set perm_level='E' where role_code='HR' and group_code='G-FIN'; update app_user set user_name='그대로' where login_id='hong01'");
r=await call({action:'restore',file:'daily',tables:['app_role_perm'],confirm:'복원'});
D1=await dump(); chk(r.status===200&&same(D1.app_role_perm,SHEET.app_role_perm)&&D1.app_user.rows.some(x=>x.includes('그대로')),'선택한 표만 복원(다른 표는 그대로)');
await db.exec("update app_user set user_name='홍길동' where login_id='hong01'");

// ── 한 번에 성공하거나 전부 취소 ──
await db.exec("insert into app_role(role_code,role_name,sort) values('TEMP','임시',9); update app_user set role_code='TEMP' where login_id='hong01'; update app_role set role_name='세일즈2' where role_code='SALES'");
r=await call({action:'restore',file:'daily',tables:['app_role'],confirm:'복원'});
chk(r.status===500&&/함께 선택/.test(r.j.error)&&/변경되지 않았습니다/.test(r.j.error),'백업에 없는 역할을 직원이 쓰고 있으면 복원 거절(함께 선택 안내)');
r=await q("select role_name n from app_role where role_code='SALES'"); chk(r[0].n==='세일즈2','실패한 복원은 전부 취소(앞서 넣은 값도 되돌림)');
r=await call({action:'restore',file:'daily',tables:['app_role','app_user'],confirm:'복원'});
D1=await dump(); chk(r.status===200&&same(D1.app_role,SHEET.app_role)&&same(D1.app_user,SHEET.app_user),'참조하는 표를 함께 선택하면 복원 성공');

// ── 계정 재발급 필요 / 백업에 없는 계정 ──
const NEWU='00000000-0000-0000-0000-0000000000ff';
await db.exec(`delete from app_user where login_id='kim02'; delete from auth.users where id='${H}';
  insert into auth.users values ('${NEWU}','park05@hfc.internal'); insert into app_user(user_id,login_id,user_name,role_code,must_change_pw) values ('${NEWU}','park05','박신규','SALES',false);`);
r=await call({action:'restore',file:'daily',tables:['app_user'],confirm:'복원'});
chk(r.status===200&&same(r.j.reissue,['kim02'])&&r.j.tables[0].after===3&&r.j.tables[0].match,'로그인 계정이 없는 직원은 넣지 않고 「계정 재발급 필요」로 표시');
chk(r.j.removed.length===1&&r.j.removed[0].login_id==='park05'&&r.j.removed[0].account_deleted===true&&(await q(`select 1 from auth.users where id='${NEWU}'`)).length===0,'백업 이후 등록한 직원은 사용자 정보와 로그인 계정을 함께 정리(같은 ID 재발급 가능)');
r=await q("select after_value v from app_audit_log order by log_id desc limit 1"); chk(/재발급 필요 1명/.test(r[0].v)&&/계정 삭제 1명/.test(r[0].v),'복원 기록에 재발급·삭제 인원 표시');

// ── 관리자가 한 명도 남지 않는 복원은 취소 ──
const ADM2='00000000-0000-0000-0000-0000000000fe';
await db.exec(`insert into auth.users values ('${ADM2}','adm02@hfc.internal'); insert into app_user(user_id,login_id,user_name,role_code,must_change_pw) values ('${ADM2}','adm02','새관리자','ADMIN',false);
  delete from app_user where user_id='${A}'; delete from auth.users where id='${A}';`);
r=await call({action:'restore',file:'daily',tables:['app_user'],confirm:'복원'},{tok:'tok-'+ADM2});
chk(r.status===500&&/관리자가 한 명도/.test(r.j.error)&&(await q(`select 1 from app_user where user_id='${ADM2}'`)).length===1,'복원 결과 관리자가 없게 되면 전부 취소');
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal');`);
r=await call({action:'restore',file:'daily',tables:['app_user'],confirm:'복원'},{tok:'tok-'+ADM2});
chk(r.status===200&&r.j.self_removed===true,'복원 대상에 본인 계정이 없으면 결과에 표시(화면이 로그아웃 처리)');

// ── 손상된 백업·구글 실패 ──
g.tab('DAILY','app_role').cells.pop();
r=await call({action:'restore',file:'daily',tables:['app_role'],confirm:'복원'}); chk(r.status===500&&/수정된 것으로/.test(r.j.error),'백업 파일의 행 수가 백업 정보와 다르면 복원 거절');
const lastOk=(await q("select setting_value v from app_setting where setting_key='backup_last_at'"))[0].v;
NOW=new Date('2027-01-05T02:00:00Z'); g.failOnce(/PUT .*app_user/);
r=await call({action:'backup'});
chk(r.status===500&&/Internal error/.test(r.j.error),'구글 실패 시 구글이 반환한 사유를 그대로 표시');
chk((await q("select setting_value v from app_setting where setting_key='backup_last_at'"))[0].v===lastOk&&JSON.parse((await q("select setting_value v from app_setting where setting_key='backup_last_result'"))[0].v).ok===false,'실패한 백업: 마지막 성공 일시는 그대로, 결과는 실패로 저장');
chk(g.tab('DAILY','_백업정보').cells[1][1]==='진행 중','중간에 실패한 파일은 「진행 중」으로 남음');
r=await call({action:'preview',file:'daily'}); chk(r.j.usable===false&&/끝나지 않았습니다/.test(r.j.why),'끝나지 않은 백업은 미리보기에서 사용 불가로 안내');
r=await call({action:'restore',file:'daily',tables:['app_role'],confirm:'복원'}); chk(r.status===409,'끝나지 않은 백업으로는 복원 불가');
r=await call({action:'preview',file:'weekly'}); chk(r.j.usable===true,'주간 파일은 그대로 사용 가능');
g.files.DAILY.shared=false; r=await call({action:'backup'}); chk(r.status===500&&/편집자/.test(r.j.error),'공유되지 않은 시트: 구글 사유와 조치 안내'); g.files.DAILY.shared=true;
r=await call({action:'backup'},{env:{...ENV,GOOGLE_SA_JSON:'{"client_email":"x"}'}}); chk(r.status===500&&/private_key/.test(r.j.error),'열쇠 JSON 이 잘못되면 사유 표시');
r=await call({action:'backup'},{env:{...ENV,BACKUP_SHEET_DAILY:'NOFILE'}}); chk(r.status===500&&/주소\(ID\)/.test(r.j.error),'없는 시트 주소: 사유와 조치 안내');

// ── 행이 많은 표(시트 기본 1,000행 초과, 나눠 쓰기) ──
await db.exec("insert into app_audit_log(actor_name,action,target) select '시스템','시험','행 '||n from generate_series(1,4500) n");
r=await call({action:'backup'}); const big=(await q('select count(*)::int c from app_audit_log'))[0].c-1;
chk(r.status===200&&r.j.tables.app_audit_log===big&&g.tab('DAILY','app_audit_log').cells.length===big+1,'4,500행 넘는 표 백업(칸 수 확장, 2,000행씩 나눠 쓰기, 다시 읽어 대조)');
await db.exec("delete from app_audit_log where action='시험'");
r=await call({action:'restore',file:'daily',tables:['app_audit_log'],confirm:'복원'}); chk(r.status===200&&r.j.tables[0].after===big,'많은 행 복원');
chk(!JSON.stringify(g.calls).includes('gtok')&&!(await q("select 1 from app_audit_log where after_value like '%PRIVATE KEY%' or after_value like '%"+SECRET+"%'")).length,'관리 기록에 비밀 값 없음');
console.log(fail?'SOME FAILED':'ALL OK'); fs.unlinkSync(tmp); process.exit(fail?1:0);
