// tests/db_rules.mjs — DB 표·접근 규칙 시험(Phase 1 설계서 §4.5, AT-AU-01·04, AT-PM-04). 실제 PostgreSQL 엔진(@electric-sql/pglite)에서 db/001·002 를 실행해 확인한다.
// 사용: NODE_PATH 없이 @electric-sql/pglite 가 설치된 폴더에서 node tests/db_rules.mjs. Supabase 의 auth 스키마·역할은 최소한으로 흉내 낸다(실제 Supabase 확인은 별도).
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs';
const db=new PGlite(); let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const R=new URL('../db/',import.meta.url).pathname;
await db.exec(fs.readFileSync(R+'001_auth_permission.sql','utf8'));
await db.exec(fs.readFileSync(R+'001_auth_permission.sql','utf8'));   // 두 번 실행해도 같은 결과
const A='00000000-0000-0000-0000-00000000000a',S='00000000-0000-0000-0000-00000000000b',H='00000000-0000-0000-0000-00000000000c',X='00000000-0000-0000-0000-00000000000d',N='00000000-0000-0000-0000-00000000000e';
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal'),('${S}','hong01@hfc.internal'),('${H}','kim02@hfc.internal'),('${X}','lee03@hfc.internal'),('${N}','new04@hfc.internal');`);
await db.exec(fs.readFileSync(R+'002_first_admin.sql','utf8'));
await db.exec(fs.readFileSync(R+'003_perms_screen.sql','utf8'));
await db.exec(fs.readFileSync(R+'003_perms_screen.sql','utf8'));   // 두 번 실행해도 같은 결과
await db.exec(fs.readFileSync(R+'004_backup.sql','utf8'));
await db.exec(fs.readFileSync(R+'004_backup.sql','utf8'));   // 두 번 실행해도 같은 결과(v4.2.0 백업·복원 — 변경 기록 트리거를 다시 정의하므로 아래 기록 시험이 004 적용 상태를 확인한다)
await db.exec(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active) values ('${S}','hong01','홍길동','SALES',false,true),('${H}','kim02','김영희','HR',false,true),('${X}','lee03','이철수','MGMT',false,false),('${N}','new04','신입','SALES',true,true);`);
const n=async q=>(await db.query(q)).rows;
chk((await n('select count(*)::int c from app_role'))[0].c===4,'역할 4개(두 번 실행해도 중복 없음)');
chk((await n('select count(*)::int c from app_screen'))[0].c===23,'화면 23개(v4.1.0 권한관리 추가)');
chk((await n("select group_code g, data_source d from app_screen where screen_code='perms'"))[0].g==='G-ADMIN','권한관리 화면 = 관리 묶음');
chk((await n('select count(*)::int c from app_role_perm'))[0].c===24,'역할별 권한 24칸');
const as=async(role,uid,q)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid||''}',false); set role ${role};`); try{ const r=await db.query(q); return {rows:r.rows,n:r.affectedRows}; }catch(e){ return {err:e.message}; } finally{ await db.exec('reset role'); } };
const T=['app_role','app_screen_group','app_screen','app_role_perm','app_user','app_audit_log','app_setting','app_backup_table'];
for(const t of T){ const r=await as('anon','',`select * from ${t}`); chk(!!r.err,`AT-AU-01 로그인 없는 호출: ${t} 조회 거절`); }
let r=await as('authenticated',S,'select login_id from app_user'); chk(r.rows&&r.rows.length===1&&r.rows[0].login_id==='hong01','직원은 본인 행만 조회');
r=await as('authenticated',A,'select login_id from app_user'); chk(r.rows&&r.rows.length===5,'관리자는 전체 조회');
r=await as('authenticated',S,'select * from app_role_perm'); chk(r.rows&&r.rows.length===24,'사용 중인 직원은 권한표 조회');
r=await as('authenticated',X,'select * from app_role_perm'); chk(r.rows&&r.rows.length===0,'AT-AU-04 사용 중지 계정: 권한표 0건');
r=await as('authenticated',X,'select is_active from app_user'); chk(r.rows&&r.rows.length===1&&r.rows[0].is_active===false,'사용 중지 계정: 본인 행은 조회(사유 안내용)');
r=await as('authenticated',N,'select * from app_role'); chk(r.rows&&r.rows.length===0,'비밀번호 변경 전 계정: 다른 표 0건');
r=await as('authenticated',S,"update app_role_perm set perm_level='E' where role_code='SALES' and group_code='G-FIN'"); chk(r.n===0||!!r.err,'AT-PM-04 직원의 권한표 변경 거절');
r=await as('authenticated',S,"update app_user set role_code='ADMIN' where user_id='"+S+"'"); chk(!!r.err,'직원이 본인 역할 변경 거절');
r=await as('authenticated',A,"update app_user set user_name='x' where user_id='"+S+"'"); chk(!!r.err,'관리자도 화면에서 app_user 직접 변경 불가(서버 기능만)');
r=await as('authenticated',S,'select * from app_audit_log'); chk(r.rows&&r.rows.length===0,'직원은 관리 기록 0건');
r=await as('authenticated',A,"insert into app_audit_log(action) values('x')"); chk(!!r.err,'관리 기록 직접 추가 불가');
r=await as('authenticated',A,"delete from app_audit_log"); chk(!!r.err,'관리 기록 삭제 불가');
r=await as('authenticated',A,"update app_role_perm set perm_level='V' where role_code='SALES' and group_code='G-FIN'"); chk(r.n===1,'관리자의 권한 변경 성공');
r=await as('authenticated',A,"select action,target,before_value,after_value,actor_name from app_audit_log where action='권한 변경'"); chk(r.rows.length===1&&r.rows[0].before_value==='N'&&r.rows[0].after_value==='V'&&r.rows[0].actor_name==='대표','권한 변경 기록 자동 생성(전후 값·변경자)');
r=await as('authenticated',A,"update app_role_perm set perm_level='N' where role_code='ADMIN' and group_code='G-FIN'"); chk(r.n===0,'관리자 역할 권한은 변경 불가');
r=await as('authenticated',A,"update app_role_perm set perm_level='E' where role_code='SALES' and group_code='G-ADMIN'"); chk(r.n===0,'관리 묶음은 변경 불가');
r=await as('authenticated',A,"update app_setting set setting_value='15', updated_at=now() where setting_key='lock_minutes'"); chk(r.n===1,'관리자의 잠금 시간 변경 성공');
r=await as('authenticated',S,"update app_setting set setting_value='99' where setting_key='lock_minutes'"); chk(r.n===0,'직원의 잠금 시간 변경 거절');
r=await as('authenticated',S,"select setting_value from app_setting where setting_key='lock_minutes'"); chk(r.rows[0].setting_value==='15','직원도 잠금 시간 조회');
r=await as('authenticated',S,"select app_can('G-SALES','E') a, app_can('G-HR','E') b, app_can('G-HR','V') c, app_can('G-DASH','V') d"); chk(r.rows[0].a===true&&r.rows[0].b===false&&r.rows[0].c===true&&r.rows[0].d===false,'app_can: 영업 역할 판정');
r=await as('authenticated',X,"select app_can('G-FIN','V') a"); chk(r.rows[0].a===false,'app_can: 사용 중지 계정은 거절');
r=await as('authenticated',S,"select app_end_sessions('"+A+"')"); chk(!!r.err,'직원은 세션 종료 함수 실행 불가');
r=await as('service_role','',"update app_user set must_change_pw=false where user_id='"+N+"'"); chk(r.n===1,'서버용 계정은 app_user 변경 가능');
// v4.1.0 권한관리 화면이 쓰는 변경(db/003)
r=await as('authenticated',A,"update app_role_perm set perm_level='N' where role_code='SALES' and group_code='G-HR' returning role_code"); chk(r.rows&&r.rows.length===1,'권한관리: 관리자의 변경은 변경된 행을 돌려줌(화면이 성공을 판정하는 근거)');
r=await as('authenticated',S,"select app_can('G-HR','V') a"); chk(r.rows[0].a===false,'권한 변경은 즉시 데이터 접근에 반영(app_can)');
r=await as('authenticated',A,"update app_role_perm set perm_level='X' where role_code='SALES' and group_code='G-HR'"); chk(!!r.err,'허용하지 않는 권한 값 거절');
r=await as('authenticated',A,"update app_role_perm set updated_by='x' where role_code='SALES' and group_code='G-HR'"); chk(!!r.err,'권한 값 외의 열은 화면에서 변경 불가');
r=await as('authenticated',A,"update app_role_perm set perm_level='N' where role_code='SALES' and group_code='G-HR' returning role_code"); chk(r.rows.length===1&&(await n("select count(*)::int c from app_audit_log where action='권한 변경' and target='SALES · G-HR'"))[0].c===1,'같은 값으로 저장하면 기록을 남기지 않음');
r=await as('authenticated',A,"update app_role set role_name='영업팀' where role_code='SALES' returning role_code"); chk(r.rows&&r.rows.length===1,'관리자의 역할 이름 변경 성공');
r=await as('authenticated',A,"select before_value,after_value,actor_name,target from app_audit_log where action='역할 이름 변경'"); chk(r.rows.length===1&&r.rows[0].before_value==='영업'&&r.rows[0].after_value==='영업팀'&&r.rows[0].actor_name==='대표'&&r.rows[0].target==='SALES','역할 이름 변경 기록 자동 생성');
r=await as('authenticated',S,"update app_role set role_name='해킹' where role_code='SALES' returning role_code"); chk(!!r.err||r.rows.length===0,'직원의 역할 이름 변경 거절');
r=await as('authenticated',A,"update app_role set is_active=false where role_code='SALES'"); chk(!!r.err,'역할 사용 여부는 화면에서 변경 불가(이름만)');
r=await as('authenticated',A,"insert into app_role(role_code,role_name) values('X','x')"); chk(!!r.err,'역할 추가 불가');
r=await as('authenticated',A,"delete from app_role where role_code='HR'"); chk(!!r.err,'역할 삭제 불가');
r=await as('authenticated',A,"update app_screen set data_source='db' where screen_code='pipeline'"); chk(!!r.err,'화면 등록 정보는 화면에서 변경 불가(SQL 로만)');
// v4.2.0 백업·복원(db/004): 화면(로그인 사용자)은 목록 표·함수를 쓸 수 없고, 복원 중 표시(app.restoring)를 흉내 내도 변경 기록을 건너뛸 수 없다
r=await as('authenticated',A,'select * from app_backup_table'); chk(!!r.err,'백업 대상 목록 표: 관리자도 화면에서는 조회 불가');
r=await as('authenticated',A,"select app_restore_tables('{}'::jsonb)"); chk(!!r.err,'복원 함수: 화면에서 실행 불가');
await as('authenticated',A,"select set_config('app.restoring','1',false)");
r=await as('authenticated',A,"update app_role_perm set perm_level='E' where role_code='MGMT' and group_code='G-DASH' returning updated_by"); chk(r.rows&&r.rows[0].updated_by==='대표','복원 중 표시가 켜져 있어도 로그인 사용자의 변경은 변경자를 기록');
r=await as('authenticated',A,"select count(*)::int c from app_audit_log where action='권한 변경' and target='MGMT · G-DASH'"); chk(r.rows[0].c===1,'로그인 사용자는 복원 중 표시를 흉내 내도 권한 변경 기록이 남음');
await db.exec("select set_config('app.restoring','',false)");
console.log(fail?'SOME FAILED':'ALL OK'); process.exit(fail?1:0);
