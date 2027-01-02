// tests/db_margin.mjs — 견적 인건비 행의 직무 SQL(db/018_estimate_role.sql) 시험(활용·개선 설계안 v0.1 §4 Phase 2, AT-MG-21 ~ 32).
// 실제 PostgreSQL 엔진(@electric-sql/pglite)에서 db/001 ~ 018 을 실행해 확인한다. 실제 Supabase 확인은 대표가 배포할 때 한다. 이름과 금액은 모두 시험용이다.
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'; import { createRequire } from 'module';
const require=createRequire(import.meta.url), S=require('../js/schema.js');
const db=new PGlite(); let fail=0,cnt=0; const chk=(c,m,x)=>{ cnt++; console.log((c?'ok   ':'FAIL ')+m+(c||x===undefined?'':' — '+JSON.stringify(x))); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const R=new URL('../db/',import.meta.url).pathname, run=f=>db.exec(fs.readFileSync(R+f,'utf8'));
const A='00000000-0000-0000-0000-00000000000a',SA='00000000-0000-0000-0000-00000000000b',H='00000000-0000-0000-0000-00000000000c',MG='00000000-0000-0000-0000-00000000000d';
await run('001_auth_permission.sql');
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal'),('${SA}','hong01@hfc.internal'),('${H}','kim02@hfc.internal'),('${MG}','lee03@hfc.internal');`);
for(const f of fs.readdirSync(R).filter(f=>/^0(0[2-46-9]|1[0-7])_.*\.sql$/.test(f)).sort()) await run(f);
await db.exec(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active) values ('${SA}','hong01','영업직원','SALES',false,true),('${H}','kim02','인사직원','HR',false,true),('${MG}','lee03','경영지원','MGMT',false,true);
update app_setting set setting_value='db' where setting_key in ('sales_source','hr_source','fin_source');
insert into hr_party(party_id,name,roles,is_active,created_at,updated_at) values ('PTY-003','가나아이티','통로 회사','Y','2026-10-02','2026-10-02');
insert into hr_code(code_id,category,setting_key,updated_at,is_active,sort,sector) values ('RL-001','role','PM','2026-10-01','Y',1,null),('RL-002','role','DA','2026-10-01','Y',2,null),('IN-001','industry','증권','2026-10-01','Y',3,'금융');
insert into sales_pipeline(pipeline_id,opportunity,client,probability,contract_amount,status,created_at) values ('PL-2026-001','사업 1','가나아이티',100,100000000,'계약','2026-10-01'),('PL-2026-002','사업 2','가나아이티',0,0,'종료','2026-10-01');
insert into sales_project(project_id,project_name,client,contract_amount,status,pipeline_id) values ('PRJ-2026-001','사업 1','가나아이티',100000000,'계약','PL-2026-001');`);
const n=async q=>(await db.query(q)).rows, val=async q=>Object.values((await n(q))[0]||{})[0];
const as=async(uid,q,p=[],role='authenticated')=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid}',false); set role ${role};`); try{ return {rows:(await db.query(q,p)).rows}; }catch(e){ return {err:e.message,code:e.code}; } finally{ await db.exec('reset role;'); } };
const shape=async()=>JSON.stringify(await n(`select 'fn' t, p.proname c, md5(p.prosrc||p.prosecdef::text) d from pg_proc p join pg_namespace x on x.oid=p.pronamespace where x.nspname='public' union all select 'tg', tgname, tgrelid::regclass::text from pg_trigger where not tgisinternal union all select 'pol', policyname, qual from pg_policies where tablename='hr_code' order by 1,2,3`));
const before=await shape();
const row=(name,o={})=>({comp_type:'인건비',item_name:name,grade:'고급',qty:'1',unit_price:'10000000',buy_price:'9000000',amount:'30000000',mm:'3',start_date:'2027-01-01',end_date:'2027-03-31',memo:'',...o});
const last=async pid=>await val(`select max(updated_at)::text from sales_estimate where pipeline_id='${pid}'`);
const save=async(uid,pid,rows,hist=[])=>as(uid,'select sales_estimate_replace($1,$2::jsonb,$3,$4::jsonb) x',[pid,JSON.stringify(rows),await last(pid)||null,JSON.stringify(hist)]);
const roles=async pid=>(await n(`select item_name||':'||coalesce(role_code,'-') v from sales_estimate where pipeline_id='${pid}' order by estimate_id`)).map(x=>x.v).join();
await save(SA,'PL-2026-001',[row('가')]); await run('018_estimate_role.sql'); let r;
chk((await roles('PL-2026-001'))==='가:-','AT-MG-21 기존 견적은 그대로, 직무만 빈 칸'); const t018=await shape(); await run('018_estimate_role.sql'); chk((await shape())===t018,'여러 번 실행해도 같다');
chk(S.HEADERS.S12.slice(-1)[0]==='role_code'&&S.HEADERS.S12.length===(await val("select count(*)::int from information_schema.columns where table_schema='public' and table_name='sales_estimate'"))-2,'화면의 열 목록과 표의 칸이 같다');
r=await save(SA,'PL-2026-001',[row('가',{role_code:'RL-001'}),row('나',{role_code:'RL-002'}),row('나',{role_code:'RL-001',start_date:'2027-04-01',end_date:'2027-06-30'}),row('라',{role_code:''}),row('서버',{comp_type:'인프라',role_code:'RL-001'})],[{pl:'PL-2026-001',target:'기준 미달 사유',old:'',newv:'관계 유지',reason:'이익률 6.8% · 금융 기준 10%',source:'estimate'}]);
chk(!r.err&&(await roles('PL-2026-001'))==='가:RL-001,나:RL-002,나:RL-001,라:-,서버:-','AT-MG-22 직무 저장(인건비가 아닌 행에는 저장하지 않음)',r.err||await roles('PL-2026-001'));
chk((await val("select new_value from sales_history where target='기준 미달 사유'"))==='관계 유지','AT-MG-23 사유가 견적과 한 번에 저장됨');
r=await save(SA,'PL-2026-001',[row('나',{start_date:'2027-04-01',end_date:'2027-06-30'}),row('나'),row('가',{end_date:'2027-02-28'}),row('라'),row('마')]);
chk(!r.err&&(await roles('PL-2026-001'))==='나:RL-001,나:RL-002,가:RL-001,라:-,마:-','AT-MG-24 이전 화면(직무 칸이 없는 저장)은 직무를 지우지 않음: 이름과 기간으로 찾고, 기간이 바뀌면 이름으로 찾음',r.err||await roles('PL-2026-001'));
await save(SA,'PL-2026-001',[row('가',{role_code:''}),row('나',{role_code:'RL-002'})]); chk((await roles('PL-2026-001'))==='가:-,나:RL-002','AT-MG-25 직무를 「미지정」으로 바꾸면 지워짐(되돌릴 수 있음)');
r=await save(SA,'PL-2026-001',[row('가',{role_code:'RL-999'})]); chk(r.err&&r.err.includes('직무 코드를 찾지 못했습니다')&&(await roles('PL-2026-001'))==='가:-,나:RL-002','없는 직무 번호는 거절하고 견적은 그대로'); r=await save(SA,'PL-2026-001',[row('가',{role_code:'IN-001'})]); chk(!!r.err,'업종 번호를 직무로 저장할 수 없음');
// 프로젝트 변경: 번호를 유지하는 저장
const est=(await n("select estimate_id,pipeline_id,comp_type,item_name,grade,qty::text,unit_price::text,buy_price::text,amount::text,mm::text,start_date::text,end_date::text,memo,role_code from sales_estimate where pipeline_id='PL-2026-001' order by estimate_id"));
const noRole=est.map(({role_code,...x})=>({...x,item_name:x.item_name+'(교체)'})); r=await as(MG,'select sales_change_apply($1,$2::jsonb,null,null,null) x',['PL-2026-001',JSON.stringify(noRole)]);
chk(!r.err&&(await roles('PL-2026-001'))==='가(교체):-,나(교체):RL-002','AT-MG-26 이전 화면의 프로젝트 변경: 견적 번호로 찾아 직무 유지',r.err||await roles('PL-2026-001'));
r=await as(MG,'select sales_change_apply($1,$2::jsonb,null,null,null) x',['PL-2026-001',JSON.stringify(est.map(x=>({...x,role_code:'RL-001'})))]); chk(!r.err&&(await roles('PL-2026-001'))==='가:RL-001,나:RL-001','새 화면의 프로젝트 변경도 직무를 함께 저장',r.err);
r=await save(SA,'PL-2026-002',[row('종결',{role_code:'RL-002'})]); chk(!r.err&&(await roles('PL-2026-002'))==='종결:RL-002','AT-MG-27 종료된 사업의 견적도 직무를 고칠 수 있음',r.err);
r=await as(SA,'select sales_add_history($1::jsonb) x',[JSON.stringify([{pl:'PL-2026-002',target:'기준 미달 사유',old:'관계 유지',newv:'',reason:'사유 지움',source:'estimate'}])]); chk(!r.err,'사유만 지우는 이력 추가(영업)',r.err);
r=await as(MG,'select sales_add_history($1::jsonb) x',[JSON.stringify([{pl:'PL-2026-002',target:'기준 미달 사유',old:'',newv:'x',reason:'',source:'estimate'}])]); chk(!!r.err,'AT-MG-28 영업 보기 권한(경영지원)은 사유를 적을 수 없음'); r=await save(MG,'PL-2026-002',[row('x')]); chk(r.code==='PT403','영업 보기 권한은 견적을 저장할 수 없음');
// 직무 코드 삭제 방지
const codes=async drop=>JSON.stringify((await n('select code_id,category,setting_key,setting_value,description,is_active,sector from hr_code order by sort')).filter(c=>c.code_id!==drop));
await db.exec("insert into hr_code(code_id,category,setting_key,updated_at,is_active,sort) values ('RL-003','role','안 쓰는 직무','2026-10-01','Y',9)");
r=await as(A,'select hr_code_save($1::jsonb) x',[await codes('RL-002')]); chk(r.err&&r.err.includes('견적 1건의 직무로 사용 중')&&r.err.includes('DA'),'AT-MG-29 쓰고 있는 직무는 삭제할 수 없고 사유 표시',r.err); r=await as(A,'select hr_code_save($1::jsonb) x',[await codes('RL-003')]); chk(!r.err,'쓰지 않는 직무는 삭제됨',r.err);
chk((await as(A,"delete from hr_party where party_id='PTY-003'")).err===undefined,'거래처 삭제 규칙은 그대로(쓰지 않는 거래처는 삭제)');
// 접근 규칙
await db.exec("update app_role_perm set perm_level='N' where role_code='MGMT' and group_code in ('G-HR','G-SALES')"); r=await as(MG,'select count(*)::int c from hr_code'); chk(r.rows[0].c>0,'AT-MG-30 자금 권한만 있는 역할도 업종과 직무 이름을 읽음'); r=await as(MG,"insert into hr_code(code_id,category,setting_key,is_active,sort) values ('RL-777','role','x','Y',99)"); chk(!!r.err,'추가 권한은 그대로(거절)');
r=await as('','select count(*)::int c from hr_code',[],'anon'); chk(!!r.err||r.rows[0].c===0,'로그인하지 않은 호출에는 보이지 않음'); r=await as(SA,'select sales_role_guard() x'); chk(!!r.err,'내부 함수는 직접 호출할 수 없음');
// 백업 · 복원
const cols=(await n("select column_name c from information_schema.columns where table_schema='public' and table_name='sales_estimate' order by ordinal_position")).map(x=>x.c), grab=async cs=>(await db.query(`select ${cs.map(c=>c+'::text').join(',')} from sales_estimate order by estimate_id`)).rows.map(x=>cs.map(c=>x[c]));
chk(JSON.stringify((await as('','select app_backup_read($1) x',['sales_estimate'],'service_role')).rows).includes('role_code'),'백업에 직무가 포함됨'); const full=await grab(cols), old=cols.filter(c=>c!=='role_code'), part=await grab(old), rest=d=>as('','select app_restore_tables($1::jsonb) x',[JSON.stringify(d)],'service_role');
await db.exec('update sales_estimate set role_code=null where true'); r=await rest({sales_estimate:{cols,rows:full}}); chk(!r.err&&(await roles('PL-2026-001'))==='가:RL-001,나:RL-001','AT-MG-31 새 백업의 복원',r.err);
await db.exec("update sales_estimate set memo='바뀜' where true"); r=await rest({sales_estimate:{cols:old,rows:part}}); chk(!r.err&&(await val("select count(*)::int from sales_estimate where memo='바뀜'"))===0&&(await roles('PL-2026-002'))==='종결:RL-002','AT-MG-32 직무 칸이 없는 예전 백업도 복원(있는 행의 직무는 유지)',r.err);
// 되돌리기
const U=fs.readFileSync(new URL('./_undo_018.sql',import.meta.url),'utf8'); await db.exec(U); chk((await shape())===before,'AT-MG-33 되돌리면 함수 · 규칙이 db/018 실행 전과 같다(칸과 입력한 직무는 남김)'); await db.exec(U); chk((await shape())===before,'되돌리기도 여러 번 실행할 수 있음');
chk((await roles('PL-2026-002'))==='종결:RL-002','되돌려도 입력한 직무는 남아 있음'); r=await save(SA,'PL-2026-002',[row('v5.6.0 저장')]); chk(!r.err,'되돌린 뒤 이전 화면의 견적 저장',r.err); await run('018_estimate_role.sql'); chk((await shape())===t018,'다시 실행하면 새 상태');
console.log(`\n${cnt-fail} 통과, ${fail} 실패`); process.exit(fail?1:0);
