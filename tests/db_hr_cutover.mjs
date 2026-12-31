// tests/db_hr_cutover.mjs — 인력 데이터 전환 SQL(db/009_hr_cutover.sql) 시험(Phase 3 설계서 §4.3~4.5·§5.2·§6.4, AT-HM-03, AT-HD-02·03·04·05·06·07·08·09).
// 실제 PostgreSQL 엔진(@electric-sql/pglite)에서 db/001~009 를 실행해 확인한다. Supabase 의 auth 스키마·역할은 최소한으로 흉내 낸다(실제 Supabase 확인은 별도 — 대표 수행).
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'; import { createRequire } from 'module';
const require=createRequire(import.meta.url);
const S=require('../js/schema.js'), M=require('./_migrate/migrate-hr.js'), F=require('./_hr_fixture.js');
const db=new PGlite(); let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const R=new URL('../db/',import.meta.url).pathname; const run=f=>db.exec(fs.readFileSync(R+f,'utf8'));
const A='00000000-0000-0000-0000-00000000000a',SA='00000000-0000-0000-0000-00000000000b',H='00000000-0000-0000-0000-00000000000c',MG='00000000-0000-0000-0000-00000000000d',X='00000000-0000-0000-0000-00000000000e',H2='00000000-0000-0000-0000-00000000000f';
await run('001_auth_permission.sql');
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal'),('${SA}','hong01@hfc.internal'),('${H}','kim02@hfc.internal'),('${MG}','lee03@hfc.internal'),('${X}','off04@hfc.internal'),('${H2}','park05@hfc.internal');`);
for(const f of ['002_first_admin.sql','003_perms_screen.sql','004_backup.sql','006_sales.sql','007_sales_cutover.sql','008_hr.sql']) await run(f);
await run('009_hr_cutover.sql'); await run('009_hr_cutover.sql');   // 두 번 실행해도 같은 결과
await db.exec(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active) values ('${SA}','hong01','홍길동','SALES',false,true),('${H}','kim02','김영희','HR',false,true),('${MG}','lee03','이철수','MGMT',false,true),('${X}','off04','중지자','HR',false,false),('${H2}','park05','박인사','HR',false,true);`);
const n=async q=>(await db.query(q)).rows;
const as=async(role,uid,q,params)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid||''}',false); set role ${role};`); try{ const r=await db.query(q,params); return {rows:r.rows,n:r.affectedRows}; }catch(e){ return {err:e.message,code:e.code}; } finally{ await db.exec('reset role;'); } };
// call(uid, 'fn', [값, 형식]…) — 형식: text · int · jsonb · bool
const call=(uid,fn,...a)=>as(uid?'authenticated':'anon',uid,`select ${fn}(${a.map((x,i)=>'$'+(i+1)+'::'+x[1]).join(',')}) x`,a.map(x=>x[1]==='jsonb'&&x[0]!==null?JSON.stringify(x[0]):x[0]));
const tx=(uid,ops)=>call(uid,'hr_tx',[ops,'jsonb']);
const val=async q=>{ const r=await n(q); return r.length?Object.values(r[0])[0]:undefined; };
const sql9=fs.readFileSync(R+'009_hr_cutover.sql','utf8');

// ── 0. SQL 글자 검사: 조건 없는 delete · update 금지(실제 Supabase 는 거절한다) ──
{ const sql=sql9.replace(/--[^\n]*/g,''); const bad=[];
  for(const m of sql.matchAll(/\b(delete\s+from|update)\s+public\.[a-z_]+[^;]*;/gi)){ if(!/\bwhere\b/i.test(m[0])) bad.push(m[0].replace(/\s+/g,' ').slice(0,60)); }
  chk(bad.length===0,'db/009 의 모든 delete · update 구문에 조건(where)이 있음'+(bad.length?' — '+bad.join(' | '):''));
  chk(!/\bto\s+(anon|public)\b(?!\.)/i.test(sql),'db/009 는 로그인하지 않은 호출(anon)에 권한을 주지 않음'); }
chk((await val("select count(*)::int from app_setting where setting_key like 'hr.%'"))===6&&(await val("select setting_value from app_setting where setting_key='hr_cutover_last'"))==='','설정 값: 인력 설정값 6종과 전환 기록 자리(두 번 실행해도 중복 없음)');

// ── 1. 이전(시험 자료) ──
const d=F.make(), head=d.S10[0], codeMap=S.hrCodeMapOf(d.S10.slice(1).map(r=>Object.fromEntries(head.map((h,i)=>[h,r[i]??'']))));
const sheet={}; M.HM_KEYS.forEach(k=>{ sheet[k]=(k==='CODE'?M.hmCodeCheck(d.S10):M.hmCheck(k,d[k],codeMap)).rows; });
const migrate=async()=>{ let r=await call(A,'hr_migrate_begin'); if(r.err) return r; const counts={};
  for(const k of M.HM_KEYS){ const rows=M.hmPayload(k,sheet[k]); counts[k]=rows.length; if(rows.length){ r=await call(A,'hr_migrate_put',[k,'text'],[rows,'jsonb']); if(r.err) return r; } }
  return call(A,'hr_migrate_end',[counts,'jsonb']); };
const setCmp=async(ok,patch)=>{ const tabs={}; for(const k of M.HM_KEYS) tabs[k]={dbN:await val(`select count(*)::int from ${M.hmTable(k)}`)}; Object.assign(tabs,patch||{});
  return as('authenticated',A,"update app_setting set setting_value=$1 where setting_key='hr_compare_last'",[JSON.stringify({at:new Date(Date.now()+1000).toISOString(),ok,tabs})]); };
const cut=(uid,on,st)=>call(uid,'hr_cutover',[on,'bool'],[st===undefined?null:st,'jsonb']);
let r;

// ── 2. 전환 확정의 조건(설계서 §6.4, AT-HM-03) ──
r=await tx(H,[{t:'a',k:'S27',row:{name:'전환 전'}}]); chk(!!r.err&&r.err.includes('전환이 확정되지 않았습니다'),'전환 전: 묶음 저장 거절(화면이 아직 시트를 이용)');
r=await cut(H,true); chk(!!r.err&&r.err.includes('관리자만'),'전환 확정: 인사 직원 호출 거절');
r=await cut('',true); chk(!!r.err,'전환 확정: 로그인 없는 호출 거절');
r=await cut(A,true); chk(!!r.err&&r.err.includes('이전을 실행한 기록이 없습니다'),'전환 확정: 이전 기록이 없으면 거절');
r=await migrate(); chk(!r.err,'이전 실행(시험 자료)'+(r.err?' — '+r.err:''));
r=await cut(A,true); chk(!!r.err&&r.err.includes('전부 일치가 아닙니다'),'전환 확정: 대조 기록이 없으면 거절');
await setCmp(false); r=await cut(A,true); chk(!!r.err&&r.err.includes('전부 일치가 아닙니다'),'전환 확정: 대조에 차이가 있으면 거절');
await setCmp(true,{S27:{dbN:99}}); r=await cut(A,true); chk(!!r.err&&r.err.includes('DB 의 내용이 바뀌었습니다'),'전환 확정: 대조 뒤 행 수가 달라졌으면 거절');
await setCmp(true); r=await cut(A,true,{short_tenure_months:'4',grade_rule:'{"x":1}',unknown_key:'무시'});
chk(!r.err&&r.rows[0].x.on===true&&!!r.rows[0].x.at,'전환 확정(관리자): 실행'+(r.err?' — '+r.err:''));
chk((await val("select setting_value from app_setting where setting_key='hr_source'"))==='db','전환 상태 = db');
{ const sc=Object.fromEntries((await n("select screen_code c, data_source s from app_screen where group_code='G-HR'")).map(x=>[x.c,x.s]));
  chk(['stf_req','stf_req_detail','stf_cand_add','candidate','stf_cand_detail','party'].every(c=>sc[c]==='db'),'인력 화면 6개가 권한표대로 열림(data_source = db)');
  chk(sc.stf_intake==='sheet'&&sc.profile==='sheet','「이력서 등록」(3-C 전까지) · 옛 인력 프로필은 관리자만(data_source = sheet 유지)'); }
chk((await val("select setting_value from app_setting where setting_key='hr.short_tenure_months'"))==='4'&&(await val("select setting_value from app_setting where setting_key='hr.grade_rule'"))==='{"x":1}'
  &&(await val("select count(*)::int from app_setting where setting_key='hr.unknown_key'"))===0,'전환 확정 때 인력 설정값을 옮김(정해진 키만)');
chk((await val("select count(*)::int from app_audit_log where action='인력 데이터 전환 확정'"))===1,'전환 확정이 관리 기록에 남음');
r=await cut(A,true); chk(!!r.err&&r.err.includes('이미 전환이 확정'),'전환 확정: 두 번째 실행 거절');
r=await call(A,'hr_migrate_begin'); chk(!!r.err&&r.err.includes('다시 실행할 수 없습니다'),'AT-HM-03 전환 확정 뒤 「이전 실행」 거절');
r=await cut(A,false); chk(!r.err&&(await val("select setting_value from app_setting where setting_key='hr_source'"))==='sheet'&&(await val("select data_source from app_screen where screen_code='stf_req'"))==='sheet','전환 해제: 화면이 시트 기준으로 복귀');
r=await cut(A,false); chk(!!r.err&&r.err.includes('확정된 상태가 아닙니다'),'전환 해제: 확정 상태가 아니면 거절');
await setCmp(true); r=await cut(A,true); chk(!r.err,'다시 전환 확정(이후 시험의 기준 상태)');

// ── 3. 묶음 저장 hr_tx(설계서 §5.1·§5.2, AT-HD-02·06·07) ──
r=await tx('',[{t:'a',k:'S27',row:{name:'익명'}}]); chk(!!r.err,'AT-HD-02 로그인 없는 호출: 저장 거절');
r=await tx(SA,[{t:'a',k:'S27',row:{name:'영업'}}]); chk(!!r.err&&r.code==='PT403','AT-HD-02 「보기」 역할(영업)의 저장 거절(권한 없음으로 구분)');
r=await tx(MG,[{t:'u',k:'S27',id:'PTY-003',ch:{memo:'x'}}]); chk(!!r.err&&r.code==='PT403','AT-HD-02 「보기」 역할(경영지원)의 수정 거절');
r=await tx(X,[{t:'a',k:'S27',row:{name:'중지'}}]); chk(!!r.err,'사용 중지 계정의 저장 거절');
r=await tx(H,[{t:'a',k:'S27',row:{name:'새 거래처',roles:'고객',aliases:'',main_phone:'',is_active:'Y'}}]);
{ const o=!r.err&&r.rows[0].x[0]; const row=(await n("select * from hr_party where party_id='PTY-005'"))[0];
  chk(!!o&&o.id==='PTY-005'&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(o.updated_at)&&row&&row.updated_at===o.updated_at,'추가: 번호 발급(PTY-005)과 수정 일시(한국 시간 글자) 반환'+(r.err?' — '+r.err:''));
  chk(!!row&&row.aliases===null&&row.main_phone===null&&row.created_at instanceof Date,'추가: 빈 글자는 빈 값(null)으로, 등록일은 DB 가 기록'); }
r=await tx(H,[{t:'a',k:'S32',row:{alias:'연도형',received_at:'2025-03-02',closed_state:'진행'}},{t:'a',k:'S32',row:{alias:'올해',closed_state:'진행'},year:'2031'}]);
chk(!r.err&&r.rows[0].x[0].id==='REQ-2025-001'&&r.rows[0].x[1].id==='REQ-2031-001','의뢰 번호의 연도: 접수 연도(현행 유지) · 지정 연도');
// 참조(@@): 앞에서 추가한 행의 번호를 뒤의 작업이 쓴다
r=await tx(H,[{t:'a',k:'S20',ref:'p',row:{name:'묶음 인력',is_active:'Y'}},{t:'a',k:'S21',row:{person_id:'@@p',role_code:'RL-001',level:'주력'}},{t:'a',k:'S39',row:{person_id:'@@p',mobile:'010-0000-0000'}},{t:'u',k:'S20',id:'@@p',ch:{grade:'고급'}}]);
{ const pid=!r.err&&r.rows[0].x[0].id; chk(pid==='PSN-0004'&&(await val(`select count(*)::int from hr_person_role where person_id='${pid}'`))===1&&(await val(`select mobile from hr_person_private where person_id='${pid}'`))==='010-0000-0000'&&(await val(`select grade from hr_person where person_id='${pid}'`))==='고급','묶음 저장: 새 번호를 뒤의 작업이 참조(인력 → 역할 · 연락처 · 수정)'+(r.err?' — '+r.err:'')); }
// 전부 성공 또는 전부 취소
{ const before=await val("select count(*)::int from hr_person");
  r=await tx(H,[{t:'a',k:'S20',row:{name:'취소될 인력'}},{t:'a',k:'S21',row:{person_id:'PSN-9999',role_code:'RL-001'}}]);
  chk(!!r.err&&(await val("select count(*)::int from hr_person"))===before,'AT-HD-07 묶음 저장 중 오류(없는 인력 참조): 앞의 추가까지 전부 취소'); }
// 동시 수정
const U0=await val("select updated_at from hr_candidacy where cand_id='CND-00001'");
r=await tx(H,[{t:'u',k:'S31',id:'CND-00001',ch:{concern_note:'첫 수정'},base:U0}]);
if(r.err) console.log('   '+r.err); const U1=!r.err&&r.rows[0].x[0].updated_at; chk(!!U1&&U1!==U0&&U1>U0,'수정: 읽은 시점의 수정 일시가 같으면 저장, 수정 일시는 이전 값보다 뒤');
r=await tx(H2,[{t:'u',k:'S31',id:'CND-00001',ch:{concern_note:'늦은 수정'},base:U0}]);
chk(!!r.err&&r.code==='PT409'&&(await val("select concern_note from hr_candidacy where cand_id='CND-00001'"))==='첫 수정','AT-HD-06 같은 후보를 두 사용자가 수정: 나중 저장 거절(동시 수정으로 구분), 값 유지');
r=await tx(H,[{t:'u',k:'S31',id:'CND-00001',ch:{concern_note:'둘째'},base:U1}]); const U2=!r.err&&r.rows[0].x[0].updated_at;
r=await tx(H,[{t:'u',k:'S31',id:'CND-00001',ch:{concern_note:'셋째'},base:U2}]); const U3=!r.err&&r.rows[0].x[0].updated_at;
chk(!!U2&&!!U3&&U1<U2&&U2<U3,'같은 초에 이어서 수정해도 수정 일시가 매번 달라짐(동시 수정 판정 구분)');
r=await tx(H,[{t:'u',k:'S31',id:'CND-00001',ch:{concern_note:''},base:U3}]); chk(!r.err&&(await val("select concern_note from hr_candidacy where cand_id='CND-00001'"))===null,'수정: 빈 글자로 값을 비움');
r=await tx(H,[{t:'u',k:'S31',id:'CND-99999',ch:{concern_note:'x'},base:''}]); chk(!!r.err&&r.code==='PT404','수정: 없는 번호는 「대상 행 없음」으로 구분');
r=await tx(H,[{t:'u',k:'S31',id:'CND-00001',ch:{no_such_col:'x'}}]); chk(!!r.err&&r.err.includes('없는 열'),'수정: 표에 없는 열 거절');
r=await tx(H,[{t:'u',k:'S31',id:'CND-00001',ch:{cand_id:'CND-HACK',concern_note:'번호 유지'}}]); chk(!r.err&&(await val("select count(*)::int from hr_candidacy where cand_id='CND-HACK'"))===0,'수정: 번호(기본키)는 바꾸지 않음');
// 형식 · 허용값 · 참조는 DB 가 강제
r=await tx(H,[{t:'u',k:'S31',id:'CND-00001',ch:{stage:'없는단계'}}]); chk(!!r.err,'수정: 허용값이 아닌 단계 거절');
r=await tx(H,[{t:'a',k:'S31',row:{line_id:'LN-9999',person_id:'PSN-0001'}}]); chk(!!r.err,'추가: 없는 의뢰 라인을 가리키는 후보 거절');
// 후보 단계 변경 = 단계 기록 추가 + 후보 수정(한 번에)
{ const b=await val("select updated_at from hr_candidacy where cand_id='CND-00001'"), logs=await val("select count(*)::int from hr_cand_stage_log");
  r=await tx(H,[{t:'a',k:'S38',row:{cand_id:'CND-00001',stage:'선정',stage_date:'2026-12-30'}},{t:'u',k:'S31',id:'CND-00001',ch:{stage:'선정'},base:'틀린 값'}]);
  chk(!!r.err&&r.code==='PT409'&&(await val("select count(*)::int from hr_cand_stage_log"))===logs&&(await val("select stage from hr_candidacy where cand_id='CND-00001'"))==='인터뷰','AT-HD-07 단계 변경이 거절되면 단계 기록도 남지 않음');
  r=await tx(H,[{t:'a',k:'S38',row:{cand_id:'CND-00001',stage:'선정',stage_date:'2026-12-30'}},{t:'u',k:'S31',id:'CND-00001',ch:{stage:'선정'},base:b}]);
  chk(!r.err&&r.rows[0].x[0].id==='STG-000004'&&(await val("select stage from hr_candidacy where cand_id='CND-00001'"))==='선정','AT-HD-04 단계 변경: 단계 기록 추가와 후보 단계 수정을 한 번에(STG-000004)'); }
r=await tx(H,[{t:'u',k:'S38',id:'STG-000004',ch:{memo:'고침'}}]); chk(!!r.err,'단계 기록은 수정 불가');
r=await tx(H,[{t:'d',k:'S38',id:'STG-000004'}]); chk(!!r.err&&(await val("select count(*)::int from hr_cand_stage_log where log_id='STG-000004'"))===1,'단계 기록은 삭제 불가');
// 삭제는 허용된 표만
r=await tx(H,[{t:'d',k:'S26',id:'CT-000001',base:'2026-11-02 10:15:30'}]); chk(!r.err&&(await val("select count(*)::int from hr_contact_log where contact_id='CT-000001'"))===0,'삭제: 접촉 이력(허용된 표)');
r=await tx(H,[{t:'d',k:'S20',id:'PSN-0004'}]); chk(!!r.err&&(await val("select count(*)::int from hr_person where person_id='PSN-0004'"))===1,'AT-HD-02 삭제: 인력(허용되지 않은 표) 거절');
r=await tx(H,[{t:'d',k:'S27',id:'PTY-003'}]); chk(!!r.err,'삭제: 쓰이는 거래처는 DB 가 거절(참조)');
r=await tx(H,[{t:'d',k:'S27',id:'PTY-005',base:'틀린 값'}]); chk(!!r.err&&r.code==='PT409','삭제: 읽은 시점과 다르면 거절');
r=await tx(H,[{t:'x',k:'S27'}]); chk(!!r.err,'알 수 없는 작업 거절');
r=await tx(H,[{t:'a',k:'CODE',row:{code_id:'RL-999'}}]); chk(!!r.err,'묶음 저장으로는 인력 코드를 다루지 않음');
// 연락처(D2): 보기 권한자도 조회, 수정은 「보기 · 수정」만
r=await as('authenticated',SA,"select mobile from hr_person_private where person_id='PSN-0001'"); chk(!r.err&&r.rows.length===1&&r.rows[0].mobile==='010-1234-5678','AT-HD-03 「보기」 역할(영업)도 연락처 조회');
r=await tx(SA,[{t:'u',k:'S39',id:'PSN-0001',ch:{mobile:'010-9999-9999'}}]); chk(!!r.err&&(await val("select mobile from hr_person_private where person_id='PSN-0001'"))==='010-1234-5678','AT-HD-03 「보기」 역할의 연락처 수정 거절');
r=await as('anon','',"select * from hr_person_private"); chk(!!r.err,'AT-HD-03 로그인 없는 호출: 연락처 조회 거절');
r=await tx(H,[{t:'u',k:'S39',id:'PSN-0001',ch:{email:'new@example.com'},base:'2026-11-02 10:15:30'}]); chk(!r.err&&(await val("select email from hr_person_private where person_id='PSN-0001'"))==='new@example.com','연락처 수정(인사): 인력 번호로 지정, 수정 일시 확인');

// ── 4. 인력 코드(설계서 §4.4, AT-HD-08) ──
r=await call(H,'hr_code_add',['role','text'],['아키텍트','text']); chk(!r.err&&r.rows[0].x.code_id==='RL-004'&&r.rows[0].x.existed===false,'코드 즉시 등록(인사): 번호 자동(RL-004)'+(r.err?' — '+r.err:''));
r=await call(H,'hr_code_add',['role','text'],[' 아 키텍트 ','text']); chk(!r.err&&r.rows[0].x.code_id==='RL-004'&&r.rows[0].x.existed===true&&(await val("select count(*)::int from hr_code where category='role'"))===4,'AT-HD-08 같은 이름(공백 무시)은 새로 만들지 않고 기존 코드를 돌려줌');
r=await call(H,'hr_code_add',['role','text'],['튜너','text']); chk(!r.err&&r.rows[0].x.existed===true&&r.rows[0].x.is_active==='N','사용 중지된 같은 이름은 그 상태를 알려 줌');
r=await call(SA,'hr_code_add',['role','text'],['영업이 등록','text']); chk(!!r.err&&r.code==='PT403','「보기」 역할의 코드 등록 거절');
r=await call(H,'hr_code_add',['txn_type','text'],['거래유형','text']); chk(!!r.err,'인력 코드가 아닌 분류 거절');
r=await as('authenticated',SA,"select count(*)::int c from hr_code"); chk(!r.err&&r.rows[0].c>0,'인력 코드 조회: 영업 역할도 가능(견적 화면의 역할 이름)');
r=await as('authenticated',H,"update hr_code set setting_key='직접 변경' where code_id='RL-001'"); chk((await val("select setting_key from hr_code where code_id='RL-001'"))==='PM','코드 이름 변경은 인사 역할이 할 수 없음(관리자만)');
{ const rows=(await n("select code_id, category, setting_key, setting_value, description, is_active from hr_code order by sort")).filter(x=>x.code_id!=='IN-001');
  rows.find(x=>x.code_id==='RL-001').setting_key='프로젝트 관리자'; rows.find(x=>x.code_id==='RL-002').is_active='N'; rows.reverse();
  r=await call(H,'hr_code_save',[rows,'jsonb']); chk(!!r.err&&r.err.includes('관리자만'),'코드 관리 저장: 인사 직원 호출 거절');
  r=await call(A,'hr_code_save',[rows,'jsonb']);
  chk(!r.err&&(await val("select setting_key from hr_code where code_id='RL-001'"))==='프로젝트 관리자'&&(await val("select is_active from hr_code where code_id='RL-002'"))==='N'
    &&(await val("select count(*)::int from hr_code where code_id='IN-001'"))===0&&(await val("select code_id from hr_code order by sort limit 1"))===rows[0].code_id,'코드 관리 저장(관리자): 이름 변경 · 사용 중지 · 목록에서 뺀 코드 삭제 · 받은 순서 = 표시 순서'+(r.err?' — '+r.err:''));
  chk((await val("select role_code from hr_person_role where prole_id='PRL-00001'"))==='RL-002','코드 이름을 바꿔도 자료는 코드 번호를 보관하므로 그대로'); }

// ── 5. 투입 등록용 프로젝트 목록(설계서 §4.5) ──
await db.exec(`select sales_put_pipeline('{"pipeline_id":"PL-2026-001","opportunity":"A생명 차세대","client":"A생명","status":"수주","contract_amount":"120000000","created_at":"2026-11-01"}'::jsonb);
  select sales_put_pipeline('{"pipeline_id":"PL-2026-002","opportunity":"B사 운영","client":"B사","status":"기회","created_at":"2026-11-03"}'::jsonb);
  select sales_put_project('{"project_id":"PRJ-2026-001","project_name":"A생명 차세대","client":"A생명","contract_amount":"120000000","start_date":"2027-01-01","end_date":"2027-06-30","status":"수주","pipeline_id":"PL-2026-001"}'::jsonb);`);
r=await as('authenticated',H,"select * from hr_project_list()");
chk(!r.err&&r.rows.length===1&&Object.keys(r.rows[0]).join()==='project_id,project_name,start_date,end_date','프로젝트 목록(인사): 번호 · 이름 · 기간만(계약 금액 없음)'+(r.err?' — '+r.err:''));
r=await as('authenticated',H,"select * from sales_project"); chk(!r.err&&r.rows.length===0,'인사 역할은 프로젝트 표를 직접 조회하지 못함(0건)');
r=await as('anon','',"select * from hr_project_list()"); chk(!!r.err,'프로젝트 목록: 로그인 없는 호출 거절');
r=await as('authenticated',X,"select * from hr_project_list()"); chk(!!r.err,'프로젝트 목록: 사용 중지 계정 거절');

// ── 6. 사업기회 승격 · 견적에 반영(결정 D3, AT-HD-09) ──
r=await as('authenticated',H,"select * from hr_promote_list()"); chk(!r.err&&r.rows.length===2&&!('contract_amount' in r.rows[0]),'연결할 사업기회 목록(인사): 번호 · 이름 · 고객 · 상태만');
const RB=()=>val("select updated_at from hr_request where request_id='REQ-2026-003'");
r=await call(SA,'hr_promote',['REQ-2026-003','text'],[await RB(),'text'],[null,'text'],[{opportunity:'영업 시도'},'jsonb']); chk(!!r.err&&r.code==='PT403','승격: 인력 「보기」 역할(영업) 거절');
r=await call(H,'hr_promote',['REQ-2026-003','text'],['틀린 값','text'],[null,'text'],[{opportunity:'x'},'jsonb']); chk(!!r.err&&r.code==='PT409','승격: 읽은 시점과 다르면 거절');
r=await call(H,'hr_promote',['REQ-2026-003','text'],[await RB(),'text'],[null,'text'],[{opportunity:' '},'jsonb']); chk(!!r.err&&r.err.includes('이름을 입력'),'승격: 이름 없으면 거절');
r=await call(H,'hr_promote',['REQ-2026-003','text'],[await RB(),'text'],['PL-2026-001','text'],[null,'jsonb']); chk(!!r.err&&r.err.includes('다른 의뢰에 연결'),'승격(연결): 이미 다른 의뢰에 연결된 사업기회 거절');
{ const b=await RB(); r=await call(H,'hr_promote',['REQ-2026-003','text'],[b,'text'],[null,'text'],[{opportunity:'새 승격 건',client:'C사',end_client:'C사',expected_start:'2027-02-01',expected_end:'',contract_amount:'999',status:'수주'},'jsonb']);
  const o=!r.err&&r.rows[0].x, p=o&&(await n(`select * from sales_pipeline where pipeline_id='${o.pipeline_id}'`))[0];
  chk(!!o&&o.created===true&&/^PL-\d{4}-003$/.test(o.pipeline_id)&&o.updated_at>b,'AT-HD-09 승격(인사): 사업기회 1건 등록, 번호 이어서 발급'+(r.err?' — '+r.err:''));
  chk(!!p&&p.status==='기회'&&Number(p.contract_amount)===0&&Number(p.probability)===0&&p.biz_type==='인력공급'&&p.opportunity==='새 승격 건'&&p.memo.includes('REQ-2026-003'),'승격은 정해진 값으로만 등록(상태 「기회」 · 계약금액 · 확도 비움 — 보낸 금액 · 상태는 쓰지 않음)');
  chk((await val("select pipeline_id from hr_request where request_id='REQ-2026-003'"))===o.pipeline_id&&(await val(`select count(*)::int from sales_history where pipeline_id='${o.pipeline_id}'`))===1,'승격: 의뢰에 사업기회 번호 기록, 변경 이력 1건');
  r=await call(H,'hr_promote',['REQ-2026-003','text'],[await RB(),'text'],[null,'text'],[{opportunity:'또'},'jsonb']); chk(!!r.err&&r.err.includes('이미 사업기회와 연결'),'승격: 이미 연결된 의뢰는 다시 만들지 않음');
  r=await as('authenticated',H,`update sales_pipeline set contract_amount=1 where pipeline_id='${o.pipeline_id}'`); chk((r.err||r.n===0)&&Number(await val(`select contract_amount from sales_pipeline where pipeline_id='${o.pipeline_id}'`))===0,'AT-HD-09 인사 역할의 사업기회 직접 수정은 거절');
  r=await call(H,'sales_estimate_append',[o.pipeline_id,'text'],[[{comp_type:'인건비',item_name:'직접'}],'jsonb']); chk(!!r.err,'AT-HD-09 인사 역할의 견적 저장 함수 직접 호출은 거절'); }
await db.exec("update hr_request set pipeline_id=null where request_id='REQ-2026-002'");
r=await call(H,'hr_promote',['REQ-2026-002','text'],[await val("select updated_at from hr_request where request_id='REQ-2026-002'"),'text'],['PL-2026-002','text'],[null,'jsonb']);
chk(!r.err&&r.rows[0].x.created===false&&r.rows[0].x.pipeline_id==='PL-2026-002'&&(await val("select count(*)::int from sales_pipeline"))===3,'승격(연결): 기존 사업기회에 연결만 하고 새로 만들지 않음'+(r.err?' — '+r.err:''));
r=await call(H,'hr_promote_est_info',['REQ-2026-001','text']); chk(!r.err&&r.rows[0].x.pipeline_id==='PL-2026-001'&&Array.isArray(r.rows[0].x.names)&&r.rows[0].x.names.length===0,'견적 반영 전 확인: 연결된 사업기회와 인건비 견적 이름 목록');
{ const rows=[{item_name:'홍길동',grade:'고급',qty:'1',unit_price:'12000000',buy_price:'9500000',mm:'6',amount:'72000000',start_date:'2027-01-01',end_date:'2027-06-30',comp_type:'경비',pipeline_id:'PL-OTHER'},{item_name:'김개발',unit_price:'8000000',buy_price:'6000000',amount:'0'}];
  r=await call(SA,'hr_promote_estimate',['REQ-2026-001','text'],[rows,'jsonb']); chk(!!r.err&&r.code==='PT403','견적에 반영: 인력 「보기」 역할 거절');
  r=await call(H,'hr_promote_estimate',['REQ-2026-001','text'],[rows,'jsonb']);
  chk(!r.err&&r.rows[0].x.added===2&&r.rows[0].x.skipped===0&&(await val("select count(*)::int from sales_estimate where pipeline_id='PL-2026-001' and comp_type='인건비'"))===2,'견적에 반영(인사): 연결된 사업기회에 인건비 행으로만 추가'+(r.err?' — '+r.err:''));
  r=await call(H,'hr_promote_estimate',['REQ-2026-001','text'],[[rows[0],{item_name:'새 사람',unit_price:'1',buy_price:'1'}],'jsonb']);
  chk(!r.err&&r.rows[0].x.added===1&&r.rows[0].x.skipped===1,'견적에 반영: 같은 이름의 행은 건너뜀(기존 행은 바꾸지 않음)');
  r=await call(H,'hr_promote_estimate',['REQ-2025-001','text'],[rows,'jsonb']); chk(!!r.err&&r.err.includes('연결되지 않은'),'견적에 반영: 사업기회와 연결되지 않은 의뢰 거절'); }

// ── 7. 화면이 읽는 방식 그대로(조회 권한) ──
r=await as('authenticated',MG,"select count(*)::int c from hr_person"); chk(!r.err&&r.rows[0].c>0,'AT-HD-01 「보기」 역할(경영지원): 인력 표 조회');
r=await as('authenticated',X,"select count(*)::int c from hr_person"); chk(!r.err&&r.rows[0].c===0,'AT-HD-02 사용 중지 계정: 조회 0건');
chk((await val("select count(*)::int from app_backup_table"))===32,'백업 대상은 32개 표 그대로(새 표 없음)');

console.log(fail?`\n${fail} FAILED`:'\nALL OK'); process.exit(fail?1:0);
