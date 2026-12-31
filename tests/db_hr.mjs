// tests/db_hr.mjs — 인력 표·접근 규칙·번호 발급·이전 함수 시험(Phase 3 설계서 §4·§6, AT-HM-02·03, AT-HD-02·03·06·11). 실제 PostgreSQL 엔진(@electric-sql/pglite)에서 db/001~008 을 실행해 확인한다.
// 이전 도구의 계산(js/migrate-hr.js)과 이어서 본다: 시트 값 → 점검(hmCheck) → DB 함수 → DB 가 돌려주는 값 → 대조(hmCompare).
// Supabase 의 auth 스키마·역할은 최소한으로 흉내 낸다(실제 Supabase 확인은 별도 — 대표 수행).
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'; import { createRequire } from 'module';
const require=createRequire(import.meta.url);
const S=require('../js/schema.js'), M=require('./_migrate/migrate-hr.js'), F=require('./_hr_fixture.js'), G=require('./gen_db_hr.js');
const db=new PGlite(); let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const R=new URL('../db/',import.meta.url).pathname; const run=f=>db.exec(fs.readFileSync(R+f,'utf8'));
const A='00000000-0000-0000-0000-00000000000a',SA='00000000-0000-0000-0000-00000000000b',H='00000000-0000-0000-0000-00000000000c',MG='00000000-0000-0000-0000-00000000000d',X='00000000-0000-0000-0000-00000000000e';

// ── 0. SQL 파일이 정의(js/schema.js)와 같은가 ──
chk(fs.readFileSync(R+'008_hr.sql','utf8')===G.gen(),'db/008_hr.sql 이 js/schema.js 의 인력 정의에서 만든 내용과 같음(직접 고치지 않았음)');
{ const sql=fs.readFileSync(R+'008_hr.sql','utf8').replace(/--[^\n]*/g,''); const bad=[];
  for(const m of sql.matchAll(/\b(delete\s+from|update)\s+public\.[a-z_]+[^;]*;/gi)){ if(!/\bwhere\b/i.test(m[0])) bad.push(m[0].replace(/\s+/g,' ').slice(0,60)); }
  chk(bad.length===0,'db/008 의 모든 delete · update 구문에 조건(where)이 있음(실제 Supabase 는 조건 없는 구문을 거절)'+(bad.length?' — '+bad.join(' | '):'')); }

await run('001_auth_permission.sql');
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal'),('${SA}','hong01@hfc.internal'),('${H}','kim02@hfc.internal'),('${MG}','lee03@hfc.internal'),('${X}','off04@hfc.internal');`);
for(const f of ['002_first_admin.sql','003_perms_screen.sql','004_backup.sql','006_sales.sql','007_sales_cutover.sql']) await run(f);
await run('008_hr.sql'); await run('008_hr.sql');   // 두 번 실행해도 같은 결과
await db.exec(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active) values ('${SA}','hong01','홍길동','SALES',false,true),('${H}','kim02','김영희','HR',false,true),('${MG}','lee03','이철수','MGMT',false,true),('${X}','off04','중지자','HR',false,false);`);
const n=async q=>(await db.query(q)).rows;
const as=async(role,uid,q,params)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid||''}',false); set role ${role};`); try{ const r=await db.query(q,params); return {rows:r.rows,n:r.affectedRows}; }catch(e){ return {err:e.message}; } finally{ await db.exec('reset role;'); } };
const rpc=(uid,fn,...a)=>as('authenticated',uid,`select ${fn}(${a.map((_,i)=>'$'+(i+1)+(typeof a[i]==='string'?'::text':typeof a[i]==='number'?'::int':'::jsonb')).join(',')}) x`,a.map(v=>typeof v==='object'&&v!==null?JSON.stringify(v):v));
const T=M.HM_KEYS.map(M.hmTable);
const YEAR=new Date(Date.now()+9*3600*1000).toISOString().slice(0,4);

// ── 1. 표·백업 대상·설정 ──
chk(T.length===19&&(await n("select count(*)::int c from information_schema.tables where table_schema='public' and table_name like 'hr\\_%'"))[0].c===19,'인력 표 19개');
chk((await n("select count(*)::int c from app_backup_table"))[0].c===32,'백업 대상 32개 표(두 번 실행해도 중복 없음)');
{ const reg=(await n('select table_name t, sort s from app_backup_table')), by=Object.fromEntries(reg.map(x=>[x.t,x.s]));
  chk(T.every(t=>by[t]!==undefined),'인력 표 19개가 모두 백업 대상 목록에 있음(빠진 표 없음)');
  chk(S.HR_DB_ORDER.every(k=>Object.values(S.HR_DB[k].ref).every(to=>to===k||by[S.HR_DB[to].table]<by[S.HR_DB[k].table])),'백업 대상의 순서: 참조되는 표가 먼저 온다(복원 순서)'); }
chk((await n("select setting_value v from app_setting where setting_key='hr_source'"))[0].v==='sheet','전환 상태 초기 값 = sheet');
// 표의 열 = 시트의 열(이름과 순서)
{ let same=true; for(const k of S.HR_DB_ORDER){ const cols=(await n(`select column_name c from information_schema.columns where table_schema='public' and table_name='${S.HR_DB[k].table}' order by ordinal_position`)).map(x=>x.c); if(cols.join()!==S.HEADERS[k].join()) same=false; }
  chk(same,'모든 인력 표의 열 이름과 순서가 시트의 열과 같음'); }
{ let ok=true; for(const t of T){ const r=await as('anon','',`select * from ${t}`); if(!r.err) ok=false; } chk(ok,'AT-HD-02 로그인 없는 호출: 19개 표 모두 조회 거절'); }

// ── 2. 이전: 시트 값 → 점검 → DB → 대조 ──
const d=F.make(), head=d.S10[0], codeMap=S.hrCodeMapOf(d.S10.slice(1).map(r=>Object.fromEntries(head.map((h,i)=>[h,r[i]??'']))));
const checked={}; M.HM_KEYS.forEach(k=>{ checked[k]=k==='CODE'?M.hmCodeCheck(d.S10):M.hmCheck(k,d[k],codeMap); });
const sheet={}; M.HM_KEYS.forEach(k=>{ sheet[k]=checked[k].rows; });
chk(M.HM_KEYS.every(k=>checked[k].issues.length===0)&&M.hmRefs(checked).length===0,'시험 자료: 수정 필요 0건, 참조 단절 0건');
chk(M.HM_KEYS.every(k=>sheet[k].length===F.EXPECT[k]),'시험 자료: 표별 이전 대상 행 수');
const migrate=async(uid,sh)=>{ let r=await rpc(uid,'hr_migrate_begin'); if(r.err) return r; const counts={};
  for(const k of M.HM_KEYS){ const rows=M.hmPayload(k,sh[k]); counts[k]=rows.length; for(let i=0;i<rows.length;i+=2){ r=await rpc(uid,'hr_migrate_put',k,rows.slice(i,i+2)); if(r.err) return r; } }   // 2행씩 나누어 보낸다(나누어 기록)
  return rpc(uid,'hr_migrate_end',counts); };
let r=await rpc(H,'hr_migrate_begin'); chk(!!r.err&&r.err.includes('관리자만'),'이전 함수: 인사 직원 호출 거절(시작)');
r=await rpc(H,'hr_migrate_put','S27',[{party_id:'PTY-X'}]); chk(!!r.err&&r.err.includes('관리자만'),'이전 함수: 인사 직원 호출 거절(기록)');
r=await as('anon','',"select hr_migrate_begin()"); chk(!!r.err,'이전 함수: 로그인 없는 호출 거절');
r=await migrate(A,sheet); chk(!r.err&&M.HM_KEYS.every(k=>r.rows[0].x.counts[k]===F.EXPECT[k])&&!!r.rows[0].x.at,'이전 실행(관리자): 완료, 표별 행 수 반환'+(r.err?' — '+r.err:''));
const readDb=async()=>{ const o={}; for(const k of M.HM_KEYS) o[k]=(await as('authenticated',A,`select * from ${M.hmTable(k)}`)).rows; return o; };
// pglite 는 date 를 Date 로 돌려준다 — PostgREST 가 돌려주는 글자(YYYY-MM-DD)로 맞춘다
const canon=o=>{ Object.values(o).forEach(rows=>rows.forEach(x=>Object.keys(x).forEach(c=>{ if(x[c] instanceof Date) x[c]=x[c].toISOString().slice(0,10); else if(typeof x[c]==='bigint') x[c]=Number(x[c]); }))); return o; };
let cmp=M.hmCompare(sheet,canon(await readDb()));
chk(cmp.ok&&cmp.countOk&&cmp.cellOk&&cmp.totalOk,'AT-HM-02 이전 후 대조: 행 수 · 모든 행의 모든 열 · 업무 합계 전부 일치'+(cmp.ok?'':' — '+JSON.stringify(M.HM_KEYS.flatMap(k=>cmp.tabs[k].diffs.slice(0,3).map(x=>k+':'+JSON.stringify(x))))+JSON.stringify(cmp.totals.filter(t=>!t.ok))));
chk((await n("select role_codes v from hr_request_line where line_id='LN-0002'"))[0].v==='RL-001'&&(await n("select industry v from hr_person_career where career_id='CAR-000001'"))[0].v==='IN-001','코드 열에 남은 이름은 코드로 변환되어 저장(PM → RL-001, 보험 → IN-001)');
chk((await n("select fail_reason_code v from hr_candidacy where cand_id='CND-00002'"))[0].v==='인터뷰 탈락','코드로 바꿀 수 없는 이름은 그대로 저장');
chk((await n("select memo v from hr_party where party_id='PTY-003'"))[0].v==="메모, '따옴표' \"큰따옴표\"\n줄바꿈",'따옴표 · 줄바꿈이 든 글자 그대로 저장');
chk((await n("select rate_sell::text v from hr_request_line where line_id='LN-0001'"))[0].v==='12000000'&&(await n("select career_years_reported::text v from hr_person where person_id='PSN-0001'"))[0].v==='12.5','쉼표가 든 금액은 숫자로, 소수는 소수로 저장');
chk((await n("select count(*)::int c from hr_request where closed_state is null"))[0].c===1&&(await n("select count(*)::int c from hr_person where merged_into is null"))[0].c===2,'빈 값은 null 로 저장(상태 없는 의뢰, 합치지 않은 인력)');
chk((await n("select sort::text||setting_key v from hr_code order by sort limit 2")).map(x=>x.v).join()==='1PM,2개발','인력 코드의 순서(sort) = 시트의 줄 순서');
chk((await n("select count(*)::int c from app_audit_log where action='인력 데이터 이전'"))[0].c===1,'이전 실행은 관리 기록에 남음');
const before=JSON.stringify(canon(await readDb()));
r=await migrate(A,sheet); chk(!r.err&&JSON.stringify(canon(await readDb()))===before,'AT-HM-03 이전을 두 번 실행해도 같은 결과');
// 값 하나가 다르면 대조가 표 · 번호 · 열을 알려 준다
await db.exec("update hr_person set name='훼손' where person_id='PSN-0001'; delete from hr_rating where rating_id='RTG-00001'; update hr_candidacy set stage='선정' where cand_id='CND-00001';");
cmp=M.hmCompare(sheet,canon(await readDb()));
chk(!cmp.ok&&!cmp.countOk&&cmp.tabs.S20.diffs.some(x=>x.id==='PSN-0001'&&x.col==='name'&&x.db==='훼손')&&cmp.tabs.S29.diffs.some(x=>x.col==='(행)'&&x.db==='없음')&&cmp.totals.some(t=>t.name.includes('「인터뷰」')&&!t.ok),'값이 달라지면 대조가 표 · 번호 · 열과 업무 합계의 차이를 표시');
// 실패 상황
r=await migrate(A,{...sheet,S31:sheet.S31.concat([{...sheet.S31[0],cand_id:'CND-00099',person_id:'PSN-9999'}])});
chk(!!r.err&&/foreign key/.test(r.err),'참조가 끊긴 행(없는 인력 번호)은 DB 가 거절');
chk((await n("select setting_value v from app_setting where setting_key='hr_migrate_last'"))[0].v==='','중간에 실패하면 「이전 완료」 기록이 비어 있음(대조 · 전환 확정을 쓸 수 없는 상태)');
r=await rpc(A,'hr_migrate_begin'); r=await rpc(A,'hr_migrate_put','S27',M.hmPayload('S27',sheet.S27)); r=await rpc(A,'hr_migrate_end',Object.fromEntries(M.HM_KEYS.map(k=>[k,k==='S27'?5:0])));
chk(!!r.err&&r.err.includes('보낸 행 수(5)와 기록된 행 수(4)'),'보낸 행 수와 기록된 행 수가 다르면 실패로 끝남');
r=await rpc(A,'hr_migrate_put','S99',[]); chk(!!r.err&&r.err.includes('알 수 없는 표'),'정의에 없는 표 이름은 거절');
r=await rpc(A,'hr_migrate_put','S27',[{party_id:'PTY-Z',is_active:'예'}]); chk(!!r.err&&/check constraint/.test(r.err),'허용값이 아닌 값은 DB 가 거절(is_active = 예)');
r=await rpc(A,'hr_migrate_put','S32',[{request_id:'REQ-Z',start_ym:'2026-13'}]); chk(!!r.err&&/check constraint/.test(r.err),'연-월 형식이 아닌 값은 DB 가 거절(2026-13)');
await db.exec("update app_setting set setting_value='db' where setting_key='hr_source'");
r=await rpc(A,'hr_migrate_begin'); chk(!!r.err&&r.err.includes('전환이 확정되어'),'AT-HM-03 전환 확정 뒤에는 이전을 다시 실행할 수 없음');
await db.exec("update app_setting set setting_value='sheet' where setting_key='hr_source'");
r=await migrate(A,sheet); chk(!r.err,'다시 이전(이후 시험의 기준 자료)');

// ── 3. 접근 규칙 ──
let seeAll=true; for(const t of T){ const a=await as('authenticated',H,`select count(*)::int c from ${t}`), b=await as('authenticated',SA,`select count(*)::int c from ${t}`), c=await as('authenticated',MG,`select count(*)::int c from ${t}`), e=(await n(`select count(*)::int c from ${t}`))[0].c;
  if(a.err||b.err||c.err||a.rows[0].c!==e||b.rows[0].c!==e||c.rows[0].c!==e) seeAll=false; }
chk(seeAll,'AT-HD-01 인사(보기·수정) · 영업(보기) · 경영지원(보기): 19개 표 모두 조회');
r=await as('authenticated',SA,"select mobile from hr_person_private where person_id='PSN-0001'"); chk(!r.err&&r.rows[0].mobile==='010-1234-5678','AT-HD-03 「보기」 역할(영업)도 연락처 조회(설계서 D2)');
r=await as('authenticated',SA,"update hr_person_private set mobile='010-0000-0000' where person_id='PSN-0001'"); chk(!r.err&&r.n===0&&(await n("select mobile v from hr_person_private where person_id='PSN-0001'"))[0].v==='010-1234-5678','AT-HD-03 「보기」 역할의 연락처 수정은 반영되지 않음');
r=await as('authenticated',X,'select count(*)::int c from hr_person'); chk(!r.err&&r.rows[0].c===0,'AT-HD-02 사용 중지 계정: 조회 0건');
r=await as('authenticated',SA,"insert into hr_party(party_id,name) values('PTY-900','영업이 등록')"); chk(!!r.err,'AT-HD-02 「보기」 역할의 등록 거절');
r=await as('authenticated',SA,"update hr_party set name='변경' where party_id='PTY-003'"); chk(!r.err&&r.n===0,'AT-HD-02 「보기」 역할의 수정은 반영되지 않음');
r=await as('authenticated',H,"insert into hr_party(party_id,name,is_active) values('PTY-900','인사가 등록','Y')"); chk(!r.err&&r.n===1,'인사 역할: 거래처 등록');
r=await as('authenticated',H,"update hr_party set name='인사가 수정' where party_id='PTY-900'"); chk(!r.err&&r.n===1,'인사 역할: 거래처 수정');
r=await as('authenticated',H,"delete from hr_party where party_id='PTY-900'"); chk(!r.err&&r.n===1,'인사 역할: 쓰이지 않는 거래처 삭제(삭제를 허용하는 표)');
r=await as('authenticated',H,"delete from hr_person where person_id='PSN-0003'"); chk(!!r.err&&/permission denied/.test(r.err)&&(await n("select count(*)::int c from hr_person"))[0].c===3,'AT-HD-02 삭제를 허용하지 않는 표(인력)는 삭제 거절');
r=await as('authenticated',H,"delete from hr_candidacy where cand_id='CND-00002'"); chk(!!r.err,'AT-HD-02 삭제를 허용하지 않는 표(후보)는 삭제 거절');
r=await as('authenticated',H,"update hr_cand_stage_log set memo='고침' where log_id='STG-000001'"); chk(!!r.err&&/permission denied/.test(r.err),'후보 단계 기록: 수정 거절(추가만 가능)');
r=await as('authenticated',H,"insert into hr_cand_stage_log(log_id,cand_id,stage,stage_date) values('STG-000900','CND-00001','선정','2026-11-20')"); chk(!r.err&&r.n===1,'후보 단계 기록: 추가');
r=await as('authenticated',H,"insert into hr_code(code_id,category,setting_key,sort) values('RL-900','role','즉시 등록',99)"); chk(!r.err&&r.n===1,'인사 역할: 인력 코드 추가(업무 화면의 즉시 등록)');
r=await as('authenticated',H,"update hr_code set setting_key='이름 변경' where code_id='RL-900'"); chk(!r.err&&r.n===0,'인사 역할의 코드 이름 변경은 반영되지 않음(관리자만)');
r=await as('authenticated',A,"update hr_code set is_active='N' where code_id='RL-900'"); chk(!r.err&&r.n===1,'관리자: 코드 사용 중지');
r=await as('authenticated',SA,"select count(*)::int c from hr_code"); chk(!r.err&&r.rows[0].c===7,'영업 역할: 인력 코드 조회(견적 화면의 역할 이름)');
await db.exec("update app_role_perm set perm_level='N' where role_code='MGMT' and group_code='G-HR'");
r=await as('authenticated',MG,'select count(*)::int c from hr_person'); const r2=await as('authenticated',MG,'select count(*)::int c from hr_person_private');
chk(!r.err&&r.rows[0].c===0&&r2.rows[0].c===0,'AT-HD-02 권한표에서 인력 묶음을 「없음」으로 바꾸면 조회 0건(연락처 포함)');
await db.exec("update app_role_perm set perm_level='V' where role_code='MGMT' and group_code='G-HR'");

// ── 4. 번호 발급 · 행 추가 ──
r=await rpc(H,'hr_next_ids','S20',2); chk(!r.err&&r.rows[0].x.join()==='PSN-0004,PSN-0005','번호 발급: 가장 큰 번호 다음부터(PSN-0004, PSN-0005)');
r=await rpc(H,'hr_next_ids','S32',1); chk(!r.err&&r.rows[0].x[0]===(YEAR==='2026'?'REQ-2026-004':'REQ-'+YEAR+'-001'),'번호 발급: 의뢰 번호는 연도별로 이어서');
r=await rpc(H,'hr_next_ids','S32',1,'2027'); chk(!r.err&&r.rows[0].x[0]==='REQ-2027-001','번호 발급: 기준 연도를 주면 그 연도의 첫 번호');
r=await rpc(H,'hr_next_ids','S38',1); chk(!r.err&&r.rows[0].x[0]==='STG-000901','번호 발급: 자릿수 유지(STG-000901)');
r=await rpc(H,'hr_next_ids','S39',1); chk(!!r.err&&r.err.includes('번호를 발급하지 않는'),'연락처 표는 번호를 발급하지 않음(인력 번호 사용)');
await db.exec("insert into hr_party(party_id,name) values('PTY-메모','형식이 다른 번호')");
r=await rpc(H,'hr_next_ids','S27',1); chk(!r.err&&r.rows[0].x[0]==='PTY-005','번호 발급: 형식이 다른 번호는 계산에서 제외');
r=await rpc(H,'hr_append','S26',[{person_id:'PSN-0001',contact_date:'2026-12-01',type:'통화',direction:'발신',summary:'추가 1'},{contact_id:'CT-000050',person_id:'PSN-0002',summary:'번호 지정'},{person_id:'PSN-0002',summary:'추가 2'}]);
chk(!r.err&&r.rows[0].x.join()==='CT-000002,CT-000050,CT-000003'&&(await n("select count(*)::int c from hr_contact_log"))[0].c===4,'행 추가: 번호가 빈 행에만 발급해 함께 기록(받은 순서로 번호 반환)');
r=await rpc(H,'hr_append','S26',[{person_id:'PSN-0001',summary:'정상'},{person_id:'PSN-9999',summary:'없는 인력'}]);
chk(!!r.err&&(await n("select count(*)::int c from hr_contact_log"))[0].c===4,'행 추가 중 오류: 전부 취소');
r=await rpc(SA,'hr_append','S26',[{person_id:'PSN-0001',summary:'영업이 추가'}]); chk(!!r.err&&(await n("select count(*)::int c from hr_contact_log"))[0].c===4,'AT-HD-02 「보기」 역할의 행 추가 거절');
{ // AT-HD-06 동시 등록: 두 처리가 같은 번호를 받지 않는다(잠금) — 한 처리 안에서 연속 호출이 이어서 발급되는지로 확인
  const a=await rpc(H,'hr_append','S21',[{person_id:'PSN-0002',role_code:'RL-001'}]), b=await rpc(H,'hr_append','S21',[{person_id:'PSN-0002',role_code:'RL-002'}]);
  chk(!a.err&&!b.err&&a.rows[0].x[0]==='PRL-00002'&&b.rows[0].x[0]==='PRL-00003','AT-HD-06 이어서 등록한 2건의 번호가 서로 다름(PRL-00002, PRL-00003)');
  chk(/pg_advisory_xact_lock/.test(fs.readFileSync(R+'008_hr.sql','utf8')),'번호 발급 함수는 표 단위 잠금을 건다'); }

// ── 5. 백업 · 복원(db/004) ──
await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`);
const bk={}; for(const t of T) bk[t]=(await n(`select app_backup_read('${t}') x`))[0].x;
chk(Object.keys(bk).length===19&&bk.hr_person.rows.length===3&&bk.hr_person.cols.join()===S.HEADERS.S20.join()&&bk.hr_request.rows.some(x=>x.includes(null)),'AT-HD-11 인력 표 19개 백업 읽기(열 = 시트의 열)');
const snap=async()=>{ const o={}; for(const t of T) o[t]=(await n(`select app_backup_read('${t}') x`))[0].x.rows; return JSON.stringify(o); };
const s0=await snap();
await db.exec("update hr_person set name='훼손', merged_into=null where person_id='PSN-0003'; delete from hr_rating where true; delete from hr_cand_stage_log where log_id='STG-000002'; insert into hr_party(party_id,name) values('PTY-EXTRA','백업 이후 등록'); update hr_person_private set mobile=null where person_id='PSN-0001';");
r=await n(`select app_restore_tables('${JSON.stringify(bk).replace(/'/g,"''")}'::jsonb) x`);
chk((await snap())===s0,'AT-HD-11 인력 표 19개 복원 후 백업 시점과 같음(수정 · 삭제 · 추가 · 빈 값 모두 원복)');
chk((await n("select merged_into v from hr_person where person_id='PSN-0003'"))[0].v==='PSN-0002'&&(await n("select count(*)::int c from hr_party where party_id='PTY-EXTRA'"))[0].c===0,'복원: 같은 표 안의 참조(합친 인력)와 백업 이후 등록분 정리');

console.log(fail?`\n${fail} FAILED`:'\nALL OK'); process.exit(fail?1:0);
