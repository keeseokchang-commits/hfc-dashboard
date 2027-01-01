// tests/db_class.mjs — 사업기회의 통로 회사 · 업종 · 선투자, 거래처 구분 · 단가대, 업종별 분야 SQL(db/014_sales_class.sql) 시험(활용·개선 설계안 v0.1 §4 Phase 1, AT-CL-01 ~ 12).
// 실제 PostgreSQL 엔진(@electric-sql/pglite)에서 db/001 ~ 014 를 실행해 확인한다. Supabase 의 auth 스키마 · 역할은 최소한으로 흉내 낸다(실제 Supabase 확인은 별도 — 대표 수행).
// 이전 상태(v5.1.0)는 새 칸을 지운 표에 이전 구분 이름의 거래처를 넣어 만든다. 이름과 값은 모두 시험용이다.
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'; import { createRequire } from 'module';
const require=createRequire(import.meta.url); const S=require('../js/schema.js');
const db=new PGlite(); let fail=0,cnt=0; const chk=(c,m)=>{ cnt++; console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const R=new URL('../db/',import.meta.url).pathname; const src=f=>fs.readFileSync(R+f,'utf8'), run=f=>db.exec(src(f));
const A='00000000-0000-0000-0000-00000000000a',SA='00000000-0000-0000-0000-00000000000b',H='00000000-0000-0000-0000-00000000000c',MG='00000000-0000-0000-0000-00000000000d';
await run('001_auth_permission.sql');
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal'),('${SA}','hong01@hfc.internal'),('${H}','kim02@hfc.internal'),('${MG}','lee03@hfc.internal');`);
for(const f of ['002_first_admin.sql','003_perms_screen.sql','004_backup.sql','006_sales.sql','007_sales_cutover.sql','008_hr.sql','009_hr_cutover.sql','010_fin.sql','011_fin_cutover.sql','012_close.sql','013_phase5.sql']) await run(f);
await db.exec(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active) values ('${SA}','hong01','영업직원','SALES',false,true),('${H}','kim02','인사직원','HR',false,true),('${MG}','lee03','경영지원','MGMT',false,true);
update app_role_perm set perm_level='N' where role_code='SALES' and group_code='G-HR';
update app_setting set setting_value='db' where setting_key in ('sales_source','hr_source','fin_source');
alter table hr_party drop column rate_band; alter table hr_code drop column sector;
insert into hr_party(party_id,name,roles,aliases,main_phone,memo,is_active,created_at,updated_at) values
 ('PTY-001','직접','경로',null,null,null,'Y','2026-10-01','2026-10-01'),('PTY-002','내부','경로',null,null,null,'Y','2026-10-01','2026-10-01'),
 ('PTY-003','가나아이티','고객','가나IT','02-111-1111','메모','Y','2026-10-02','2026-10-02 10:00:00'),('PTY-004','다라컨설팅','고객,중개업자',null,null,null,'Y','2026-10-02','2026-10-02 10:00:00'),
 ('PTY-005','마바서치','서치업체, 인력업체,개인',null,null,null,'Y','2026-10-02','2026-10-02 10:00:00'),('PTY-006','사아생명','최종 고객사',null,null,null,'Y','2026-10-02','2026-10-02 10:00:00'),
 ('PTY-007','자차소프트','중개업자,서치업체,인력업체',null,null,null,'N','2026-10-02','2026-10-02 10:00:00');
insert into hr_party_contact(pcontact_id,party_id,name,phone) values ('PCT-0001','PTY-003','담당자','010-1111-1111');
insert into hr_code(code_id,category,setting_key,updated_at,is_active,sort) values ('RL-001','role','PM','2026-10-01','Y',1),('IN-001','industry','증권','2026-10-01','Y',2),('IN-002','industry','공공','2026-10-01','Y',3),('IN-003','industry','통신','2026-10-01','Y',4),('IN-004','industry','연구소','2026-10-01','Y',5);
insert into sales_pipeline(pipeline_id,opportunity,client,end_client,probability,contract_amount,status,created_at,biz_type) values
 ('PL-2026-001','사업 1','가나아이티','사아생명',100,100000000,'계약','2026-10-01','인력공급'),('PL-2026-002','사업 2','새 회사','어느 기관',0,0,'기회','2026-10-02','용역턴키'),('PL-2026-003','사업 3','다라컨설팅','',0,0,'기회','2026-10-03','인력공급');
insert into sales_project(project_id,project_name,client,contract_amount,status,pipeline_id) values ('PRJ-2026-001','사업 1','가나아이티',100000000,'계약','PL-2026-001');
insert into hr_request(request_id,alias,requester_party_id,end_client_name,closed_state,created_at,updated_at) values
 ('REQ-2026-001','의뢰 1','PTY-003','사아생명','진행','2026-12-01','2026-12-01 09:00:00'),('REQ-2026-002','의뢰 2','PTY-004','사아생명','진행','2026-12-01','2026-12-01 09:00:00'),
 ('REQ-2026-003','의뢰 3',null,'','진행','2026-12-01','2026-12-01 09:00:00'),('REQ-2026-004','의뢰 4','PTY-003','','진행','2026-12-01','2026-12-01 09:00:00');`);
const n=async q=>(await db.query(q)).rows, val=async q=>{ const r=await n(q); return r.length?Object.values(r[0])[0]:undefined; };
const as=async(role,uid,q,params)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid||''}',false); set role ${role};`); try{ const r=await db.query(q,params); return {rows:r.rows,n:r.affectedRows}; }catch(e){ return {err:e.message,code:e.code}; } finally{ await db.exec('reset role;'); } };
const call=(uid,fn,...a)=>as(uid?'authenticated':'anon',uid,`select ${fn}(${a.map((x,i)=>'$'+(i+1)+'::'+x[1]).join(',')}) x`,a.map(x=>x[1]==='jsonb'&&x[0]!==null?JSON.stringify(x[0]):x[0]));
const pl=async id=>(await n(`select *, updated_at::text u from sales_pipeline where pipeline_id='${id}'`))[0];
let r;

// ── 0. 글자 검사와 두 번 실행 ──
{ const sql=src('014_sales_class.sql').replace(/--[^\n]*/g,''), bad=[];
  for(const m of sql.matchAll(/\b(delete\s+from|update)\s+public\.[a-z_]+[^;]*;/gi)){ if(!/\bwhere\b/i.test(m[0])) bad.push(m[0].replace(/\s+/g,' ').slice(0,60)); }
  chk(!bad.length,'db/014 의 모든 delete · update 구문에 조건(where)이 있음'+(bad.length?' — '+bad.join(' | '):''));
  chk(!/\bto\s+(anon|public)\b(?!\.)/i.test(sql),'db/014 는 로그인하지 않은 호출(anon)에 권한을 주지 않음'); }
const before=JSON.stringify(await n("select pipeline_id,contract_amount,status,client,end_client from sales_pipeline order by 1"));
await run('014_sales_class.sql'); const p1=JSON.stringify(await n('select * from hr_party order by 1')), b1=await val("select setting_value from app_setting where setting_key='std.party_roles_before'");
await run('014_sales_class.sql');
chk(p1===JSON.stringify(await n('select * from hr_party order by 1'))&&b1===(await val("select setting_value from app_setting where setting_key='std.party_roles_before'")),'AT-CL-01 두 번 실행해도 거래처와 보관한 이전 값이 같음');
chk(before===JSON.stringify(await n("select pipeline_id,contract_amount,status,client,end_client from sales_pipeline order by 1"))&&(await val("select count(*)::int from sales_pipeline where route_party_id is null and industry is null and is_preinvest is null"))===3,'기존 사업기회: 금액 · 상태 · 이름은 그대로, 새 칸은 비어 있음');
const roles=Object.fromEntries((await n('select party_id,roles from hr_party')).map(x=>[x.party_id,x.roles]));
chk(roles['PTY-001']==='경로'&&roles['PTY-003']==='통로 회사,계약 창구'&&roles['PTY-004']==='통로 회사,계약 창구'&&roles['PTY-005']==='매입처'&&roles['PTY-006']==='최종 고객'&&roles['PTY-007']==='통로 회사,매입처','AT-CL-02 거래처 구분 변환(기본 거래처의 「경로」는 유지)',JSON.stringify(roles));
{ const b=JSON.parse(b1); chk(Object.keys(b).length===5&&b['PTY-003']==='고객'&&b['PTY-005']==='서치업체, 인력업체,개인'&&!b['PTY-001'],'변환 전 구분을 설정값에 보관(변환한 거래처만)'); }
{ const same=[]; for(const o of ['고객','최종 고객사','중개업자,서치업체,인력업체','서치업체, 인력업체,개인','경로','고객,중개업자','통로 회사,매입처','최종 고객','']) { const d=(await db.query('select public.party_roles_new($1) x',[o])).rows[0].x||''; if(d!==S.partyRolesNew(o)) same.push(o+': '+d+' / '+S.partyRolesNew(o)); }
  chk(!same.length,'화면(js/schema.js)과 DB 의 구분 변환 규칙이 같음'+(same.length?' — '+same.join(' | '):'')); }
chk(JSON.stringify((await n("select setting_key k, sector s from hr_code where category='industry' order by sort")).map(x=>[x.k,x.s]))===JSON.stringify([['증권','금융'],['공공','공공'],['통신','일반 기업'],['연구소',null]])&&(await val("select count(*)::int from hr_code where category<>'industry' and sector is not null"))===0,'업종별 분야: 정해진 업종만 채우고, 직접 등록한 업종과 다른 코드는 비워 둠');
chk(S.STD_KEYS.every(([k])=>true)&&(await val("select count(*)::int from app_setting where setting_key like 'std.%'"))===S.STD_KEYS.length+1,'설정값: 수주 기준 6종과 변환 전 값');
{ const std=Object.fromEntries((await n("select substring(setting_key from 5) k, setting_value v from app_setting where setting_key like 'std.%'")).map(x=>[x.k,x.v]));
  chk(S.STD_KEYS.every(([k,d])=>std[k]===d),'수주 기준의 처음 값이 화면의 기본값과 같음(선투자 한도는 빈 값)'); }

// ── 1. 권한 ──
r=await call('','sales_party_list'); chk(!!r.err,'로그인 없는 호출: 거래처 목록 거절');
r=await as('authenticated',SA,'select * from sales_party_list()'); chk(!r.err&&r.rows.length===7&&Object.keys(r.rows[0]).join()==='party_id,name,roles,rate_band,is_active','AT-CL-08 영업 직원: 거래처의 번호 · 이름 · 구분 · 단가대 · 사용 여부만 조회'+(r.err?' — '+r.err:''));
r=await as('authenticated',SA,'select count(*)::int c from hr_party'); chk(!r.err&&r.rows[0].c===0,'영업 직원: 거래처 표(전화 · 메모)는 직접 조회되지 않음');
r=await as('authenticated',SA,'select count(*)::int c from hr_party_contact'); chk(!r.err&&r.rows[0].c===0,'영업 직원: 담당자 연락처는 조회되지 않음');
r=await call(MG,'sales_route_add',['새곳','text'],[null,'text']); chk(!!r.err&&r.code==='PT403','경영지원(영업 보기): 통로 회사 등록 거절');
r=await call(H,'sales_classify_save',[[{pipeline_id:'PL-2026-001'}],'jsonb']); chk(!!r.err&&r.code==='PT403','인사 직원: 분류 저장 거절');
r=await call(SA,'std_save',[{},'jsonb']); chk(!!r.err&&r.code==='PT403','수주 기준 저장: 관리자만');

// ── 2. 사업기회 저장 ──
let p=await pl('PL-2026-001'); const base=p=>({pipeline_id:p.pipeline_id,opportunity:p.opportunity,client:p.client,end_client:p.end_client,probability:String(p.probability),contract_amount:String(p.contract_amount),expected_start:'',expected_end:'',payment_cycle:'',status:p.status,memo:p.memo||'',created_at:'2026-10-01',biz_type:p.biz_type});
const save=(uid,row,exp)=>call(uid,'sales_pipeline_save',[row,'jsonb'],[exp,'text'],[[],'jsonb']);
r=await save(SA,{...base(p),route_party_id:'PTY-003',industry:'IN-001',is_preinvest:'N'},p.u); p=await pl('PL-2026-001');
chk(!r.err&&p.route_party_id==='PTY-003'&&p.industry==='IN-001'&&p.is_preinvest==='N','AT-CL-03 사업기회 저장: 통로 회사 · 업종 · 선투자'+(r.err?' — '+r.err:''));
r=await save(SA,{...base(p),memo:'이전 화면의 저장'},p.u); p=await pl('PL-2026-001');
chk(!r.err&&p.memo==='이전 화면의 저장'&&p.route_party_id==='PTY-003'&&p.industry==='IN-001'&&p.is_preinvest==='N','AT-CL-04 새 칸이 없는 저장(이전 화면)은 새 칸을 지우지 않음');
r=await save(SA,{...base(p),route_party_id:'',industry:'',is_preinvest:''},p.u); p=await pl('PL-2026-001'); chk(!r.err&&p.route_party_id===null&&p.industry===null&&p.is_preinvest===null,'빈 값을 보내면 비움');
r=await save(SA,{...base(p),route_party_id:'PTY-999'},p.u); chk(!!r.err&&r.err.includes('통로 회사를 거래처에서 찾지 못했습니다'),'없는 거래처 번호는 거절');
r=await save(SA,{...base(p),industry:'RL-001'},p.u); chk(!!r.err&&r.err.includes('업종 코드를 찾지 못했습니다'),'업종이 아닌 코드는 거절');
r=await save(SA,{...base(p),is_preinvest:'X'},p.u); chk(!!r.err,'선투자 값은 Y · N · 빈 값만');
r=await save(SA,{...base(p),pipeline_id:'',opportunity:'선행 사업',status:'계약',contract_amount:'0',route_party_id:'PTY-004',is_preinvest:'Y'},null);
{ const q=await pl(r.rows&&r.rows[0].x.pipeline_id); chk(!r.err&&q.is_preinvest==='Y'&&Number(q.contract_amount)===0&&!!r.rows[0].x.project_id,'선투자 사업: 계약금액 0원으로 계약 단계 등록, 프로젝트 생성'+(r.err?' — '+r.err:'')); }

// ── 3. 통로 회사 · 업종 등록 ──
r=await call(SA,'sales_route_add',['(주)가나 아이티','text'],[null,'text']); chk(!r.err&&r.rows[0].x.existed===true&&r.rows[0].x.party_id==='PTY-003','통로 등록: 같은 이름((주) · 공백 무시)은 기존 거래처');
r=await call(SA,'sales_route_add',['가나it','text'],[null,'text']); chk(!r.err&&r.rows[0].x.party_id==='PTY-003','통로 등록: 별칭이 같아도 기존 거래처');
r=await call(SA,'sales_route_add',['새 회사','text'],['컨설팅펌','text']); chk(!r.err&&r.rows[0].x.existed===false&&r.rows[0].x.party_id==='PTY-008'&&(await val("select roles||'/'||rate_band||'/'||is_active from hr_party where party_id='PTY-008'"))==='통로 회사/컨설팅펌/Y','통로 등록: 새 거래처(번호는 이어서, 구분 = 통로 회사)'+(r.err?' — '+r.err:''));
r=await call(SA,'sales_route_add',['또다른','text'],['기타','text']); chk(!!r.err,'단가대는 세 값만');
r=await call(SA,'industry_add',['물류','text'],['일반 기업','text']); chk(!r.err&&r.rows[0].x.code_id==='IN-005'&&(await val("select sector from hr_code where code_id='IN-005'"))==='일반 기업','업종 등록: 번호는 이어서, 분야 함께');
r=await call(H,'industry_add',['증 권','text'],['금융','text']); chk(!r.err&&r.rows[0].x.existed===true&&r.rows[0].x.code_id==='IN-001','업종 등록(인사 직원): 같은 이름은 기존 코드');
r=await call(SA,'industry_add',['의료','text'],['','text']); chk(!!r.err&&r.err.includes('분야를 선택'),'업종 등록: 분야 필수');

// ── 4. 분류 한 번에 저장 ──
const a1=await pl('PL-2026-001'), a2=await pl('PL-2026-002'), a3=await pl('PL-2026-003'), h0=await val('select count(*)::int from sales_history'), pt0=await val('select count(*)::int from hr_party');
r=await call(SA,'sales_classify_save',[[{pipeline_id:'PL-2026-001',expected:a1.u,route_party_id:'PTY-003',industry:'IN-001',is_preinvest:'N'},{pipeline_id:'PL-2026-002',expected:a1.u,route_name:'처음 보는 회사',industry:'IN-002',is_preinvest:'Y'}],'jsonb']);
chk(!!r.err&&r.code==='PT409'&&(await pl('PL-2026-001')).route_party_id===null&&(await val('select count(*)::int from hr_party'))===pt0&&(await val('select count(*)::int from sales_history'))===h0,'AT-CL-05 한 건이라도 먼저 변경되었으면 전부 저장하지 않음(거래처 등록도 취소)');
r=await call(SA,'sales_classify_save',[[{pipeline_id:'PL-2026-001',expected:a1.u,route_party_id:'PTY-003',industry:'IN-001',is_preinvest:'N'},{pipeline_id:'PL-2026-002',expected:a2.u,route_name:'처음 보는 회사',industry:'IN-002',is_preinvest:'Y'},{pipeline_id:'PL-2026-003',expected:a3.u,route_name:'처음보는 회사',is_preinvest:''}],'jsonb']);
{ const [b1,b2,b3]=[await pl('PL-2026-001'),await pl('PL-2026-002'),await pl('PL-2026-003')];
  chk(!r.err&&r.rows[0].x.saved===3&&r.rows[0].x.new_parties===1&&b2.route_party_id===b3.route_party_id&&b1.industry==='IN-001'&&b2.is_preinvest==='Y'&&b3.industry===null,'AT-CL-06 여러 건 한 번에 저장, 없는 통로는 한 번만 등록'+(r.err?' — '+r.err:''));
  const hs=await n("select target,old_value,new_value,reason from sales_history where reason='분류 한 번에 저장' order by hist_id"); chk(hs.length===7&&hs[0].target==='통로 회사'&&hs[0].new_value==='가나아이티'&&hs.some(x=>x.target==='선투자'&&x.new_value==='예')&&hs.some(x=>x.target==='업종'&&x.new_value==='공공'),'변경 이력에 이름으로 기록(바뀐 칸만)',hs.length);
  chk(JSON.stringify([b1.contract_amount,b1.status,b1.client])===JSON.stringify([a1.contract_amount,a1.status,a1.client])&&(await val("select contract_amount::text from sales_project where project_id='PRJ-2026-001'"))==='100000000','금액 · 상태 · 프로젝트는 그대로');
  r=await call(SA,'sales_classify_save',[[{pipeline_id:'PL-2026-001',expected:b1.u,route_party_id:'PTY-003',industry:'IN-001',is_preinvest:'N'}],'jsonb']); chk(!r.err&&r.rows[0].x.saved===0&&(await pl('PL-2026-001')).u===b1.u,'같은 내용을 다시 저장하면 아무것도 바꾸지 않음'); }

// ── 5. 의뢰 → 사업기회 ──
const prom=(uid,req,pid,row)=>call(uid,'hr_promote',[req,'text'],['2026-12-01 09:00:00','text'],[pid,'text'],[row,'jsonb']);
r=await prom(H,'REQ-2026-001',null,{opportunity:'의뢰 사업',client:'',end_client:'사아생명',industry:'IN-001'}); { const q=await pl(r.rows&&r.rows[0].x.pipeline_id); chk(!r.err&&q.route_party_id==='PTY-003'&&q.industry==='IN-001'&&q.client===''&&q.is_preinvest===null&&r.rows[0].x.route_filled===true,'AT-CL-07 의뢰를 올리면 요청자가 통로 회사로 자동 입력, 업종 기록'+(r.err?' — '+r.err:'')); }
r=await prom(H,'REQ-2026-002','PL-2026-003',null); chk(!r.err&&(await pl('PL-2026-003')).route_party_id!=='PTY-004'&&r.rows[0].x.route_filled===false,'기존 사업기회에 연결: 이미 있는 통로 회사는 바꾸지 않음');
await db.exec("update sales_pipeline set route_party_id=null where pipeline_id='PL-2026-002'");
r=await prom(H,'REQ-2026-004','PL-2026-002',null); chk(!r.err&&(await pl('PL-2026-002')).route_party_id==='PTY-003'&&(await val("select count(*)::int from sales_history where pipeline_id='PL-2026-002' and target='통로 회사' and source='request'"))===1,'기존 사업기회에 연결: 비어 있으면 요청자로 채우고 이력에 기록');
r=await prom(H,'REQ-2026-003',null,{opportunity:'요청자 없는 의뢰'}); chk(!r.err&&(await pl(r.rows[0].x.pipeline_id)).route_party_id===null&&r.rows[0].x.route_filled===false,'요청자가 없는 의뢰: 통로 회사를 비워 둠');

// ── 6. 삭제 방지 · 코드 저장 ──
r=await call(H,'hr_tx',[[{t:'d',k:'S27',id:'PTY-003'}],'jsonb']); chk(!!r.err&&/통로 회사로 사용 중|foreign key/.test(r.err),'사업기회가 쓰는 거래처는 삭제 거절');
r=await call(H,'hr_tx',[[{t:'d',k:'S27',id:'PTY-007'}],'jsonb']); chk(!r.err,'쓰이지 않는 거래처는 삭제'+(r.err?' — '+r.err:''));
r=await call(H,'party_route_counts'); chk(!r.err&&r.rows[0].x['PTY-003']===3,'거래처별 사업기회(통로) 건수',JSON.stringify(r.rows));
r=await call(H,'hr_tx',[[{t:'u',k:'S27',id:'PTY-005',ch:{rate_band:'공공'}}],'jsonb']); chk(!r.err&&(await val("select rate_band from hr_party where party_id='PTY-005'"))==='공공','거래처 화면: 단가대 저장'+(r.err?' — '+r.err:''));
const codes=async()=>(await n('select code_id,category,setting_key,setting_value,description,is_active from hr_code order by sort')).map(c=>({...c,setting_value:c.setting_value||'',description:''}));
r=await call(A,'hr_code_save',[await codes(),'jsonb']); chk(!r.err&&(await val("select sector from hr_code where code_id='IN-001'"))==='금융','AT-CL-09 분야 칸이 없는 코드 저장(이전 화면)은 분야를 지우지 않음'+(r.err?' — '+r.err:''));
r=await call(A,'hr_code_save',[(await codes()).map(c=>c.category==='industry'?{...c,sector:c.code_id==='IN-004'?'공공':'일반 기업'}:{...c,sector:''}),'jsonb']); chk(!r.err&&(await val("select string_agg(sector,',' order by code_id) from hr_code where category='industry'"))==='일반 기업,일반 기업,일반 기업,공공,일반 기업','코드 저장: 업종의 분야 변경');
r=await call(A,'hr_code_save',[(await codes()).filter(c=>c.code_id!=='IN-001'),'jsonb']); chk(!!r.err&&r.err.includes('업종으로 사용 중')&&(await val("select count(*)::int from hr_code where code_id='IN-001'"))===1,'사업기회가 쓰는 업종은 삭제 거절(저장 전체 취소)');

// ── 7. 수주 기준 ──
const std={band_consulting:'13000000',band_finance:'10000000',margin_finance:'12',margin_general:'10.5',margin_public:'0',preinvest_limit:''};
r=await call(A,'std_save',[std,'jsonb']); chk(!r.err&&r.rows[0].x.margin_finance==='12'&&r.rows[0].x.margin_general==='10.5'&&r.rows[0].x.preinvest_limit===''&&(await val("select count(*)::int from app_audit_log where action='수주 기준 변경'"))===2,'AT-CL-10 수주 기준 저장(바뀐 값만 관리 기록에 남음)'+(r.err?' — '+r.err:''));
r=await call(A,'std_save',[{...std,band_finance:'13000000'},'jsonb']); chk(!!r.err&&r.err.includes('금융 단가대보다 커야'),'단가대 경계의 순서가 맞지 않으면 거절');
r=await call(A,'std_save',[{...std,margin_finance:'-1'},'jsonb']); chk(!!r.err,'이익 기준은 0 ~ 99.9');
await run('014_sales_class.sql'); chk((await val("select setting_value from app_setting where setting_key='std.margin_finance'"))==='12'&&(await val("select roles from hr_party where party_id='PTY-003'"))==='통로 회사,계약 창구','다시 실행해도 바꾼 설정값과 구분은 그대로');

// ── 8. 백업 · 복원 ──
const read=async t=>(await as('service_role','','select app_backup_read($1) x',[t]));
r=await read('sales_pipeline'); const newBk=r.rows&&r.rows[0].x; chk(!r.err&&JSON.stringify(newBk).includes('route_party_id'),'백업에 새 칸이 포함됨'+(r.err?' — '+r.err:''));
{ const cols=(await n("select column_name c from information_schema.columns where table_schema='public' and table_name='sales_pipeline' order by ordinal_position")).map(x=>x.c), old=cols.filter(c=>!['route_party_id','industry','is_preinvest'].includes(c));
  const rows=async cs=>(await db.query(`select ${cs.map(c=>c+'::text').join(',')} from sales_pipeline order by pipeline_id`)).rows.map(x=>cs.map(c=>x[c]));
  const pcols=(await n("select column_name c from information_schema.columns where table_schema='public' and table_name='hr_party' order by ordinal_position")).map(x=>x.c);
  const full=await rows(cols), part=await rows(old), prt=(await db.query(`select ${pcols.map(c=>c+'::text').join(',')} from hr_party order by party_id`)).rows.map(x=>pcols.map(c=>x[c]));
  await db.exec("update sales_pipeline set opportunity='바뀐 이름', route_party_id=null where pipeline_id='PL-2026-001'");
  const rest=d=>as('service_role','','select app_restore_tables($1::jsonb) x',[JSON.stringify(d)]);
  r=await rest({sales_pipeline:{cols,rows:full},hr_party:{cols:pcols,rows:prt}}); chk(!r.err&&(await pl('PL-2026-001')).route_party_id==='PTY-003'&&(await pl('PL-2026-001')).opportunity==='사업 1','AT-CL-11 새 백업의 복원(사업기회 · 거래처 함께)'+(r.err?' — '+r.err:''));
  await db.exec("update sales_pipeline set opportunity='바뀐 이름' where pipeline_id='PL-2026-001'");
  r=await rest({sales_pipeline:{cols:old,rows:part}}); chk(!r.err&&(await pl('PL-2026-001')).opportunity==='사업 1'&&(await pl('PL-2026-001')).route_party_id==='PTY-003','AT-CL-12 새 칸이 없는 예전 백업도 복원(이미 있는 행의 새 칸은 유지)'+(r.err?' — '+r.err:'')); }

// ── 9. 되돌리기(변경 문서 017 의 SQL) ──
{ const b=JSON.parse(await val("select setting_value from app_setting where setting_key='std.party_roles_before'"));
  await db.exec(`update public.hr_party p set roles = b.value, updated_at = to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS')
  from jsonb_each_text((select nullif(setting_value, '')::jsonb from public.app_setting where setting_key = 'std.party_roles_before')) b where p.party_id = b.key;`);
  const now=Object.fromEntries((await n('select party_id,roles from hr_party')).map(x=>[x.party_id,x.roles])); chk(Object.keys(b).filter(k=>now[k]!==undefined).every(k=>now[k]===b[k]),'되돌리기: 거래처 구분을 변환 전 값으로'); 
  await run('006_sales.sql'); await run('009_hr_cutover.sql'); p=await pl('PL-2026-001'); r=await save(SA,{...base(p),memo:'되돌린 뒤'},p.u); p=await pl('PL-2026-001'); chk(!r.err&&p.memo==='되돌린 뒤'&&p.route_party_id==='PTY-003','되돌리기: 이전 저장 함수로 저장해도 새 칸이 남아 있음'+(r.err?' — '+r.err:'')); }
console.log(fail?`SOME FAILED (${cnt-fail}/${cnt})`:`ALL OK (${cnt})`); process.exit(fail?1:0);
