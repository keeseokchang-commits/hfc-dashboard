// tests/db_fin.mjs — 자금 표·접근 규칙·번호 발급·이전 함수 시험(Phase 4 설계서 §4·§6, AT-FM-02·03, AT-FD-02·05·10). 실제 PostgreSQL 엔진(@electric-sql/pglite)에서 db/*.sql 을 그대로 실행한다.
// 이전 도구의 계산(js/migrate-fin.js)과 이어서 본다: 시트 값 → 점검(fmCheck) → DB 함수 → DB 가 돌려주는 값 → 대조(fmCompare).
// Supabase 의 auth 스키마·역할은 최소한으로 흉내 낸다(실제 Supabase 확인은 별도 — 대표 수행).
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'; import { createRequire } from 'module';
const require=createRequire(import.meta.url);
const S=require('../js/schema.js'), M=require('./_migrate/migrate-fin.js'), F=require('./_fin_fixture.js'), G=require('./gen_db_fin.js');
const db=new PGlite(); let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const R=new URL('../db/',import.meta.url).pathname; const run=f=>db.exec(fs.readFileSync(R+f,'utf8'));
const A='00000000-0000-0000-0000-00000000000a',SA='00000000-0000-0000-0000-00000000000b',H='00000000-0000-0000-0000-00000000000c',MG='00000000-0000-0000-0000-00000000000d',X='00000000-0000-0000-0000-00000000000e';

// ── 0. SQL 파일이 정의(js/schema.js)와 같은가 ──
chk(fs.readFileSync(R+'010_fin.sql','utf8')===G.gen(),'db/010_fin.sql 이 js/schema.js 의 자금 정의에서 만든 내용과 같음(직접 고치지 않았음)');
{ const sql=fs.readFileSync(R+'010_fin.sql','utf8').replace(/--[^\n]*/g,''); const bad=[];
  for(const m of sql.matchAll(/\b(delete\s+from|update)\s+public\.[a-z_]+[^;]*;/gi)){ if(!/\bwhere\b/i.test(m[0])) bad.push(m[0].replace(/\s+/g,' ').slice(0,60)); }
  chk(bad.length===0,'db/010 의 모든 delete · update 구문에 조건(where)이 있음(실제 Supabase 는 조건 없는 구문을 거절)'+(bad.length?' — '+bad.join(' | '):'')); }

await run('001_auth_permission.sql');
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal'),('${SA}','hong01@hfc.internal'),('${H}','kim02@hfc.internal'),('${MG}','lee03@hfc.internal'),('${X}','off04@hfc.internal');`);
for(const f of ['002_first_admin.sql','003_perms_screen.sql','004_backup.sql','006_sales.sql','007_sales_cutover.sql','008_hr.sql','009_hr_cutover.sql']) await run(f);
// v4.7.1: v4.7.0 의 SQL 로 만든 DB(실제 입금 · 지급일이 날짜 형식)에서 새 SQL 을 실행해도 열이 글자로 고쳐지는지 — 운영 DB 가 이 상태다
await db.exec(`create table public.fin_revenue(revenue_id text primary key, project_id text, year_month text check (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'), tax_invoice_amt bigint, cash_recv_amt bigint, cash_recv_date date, is_received text, memo text, vat_amt bigint, invoice_plan_date date, invoice_date date, matched_txn_id text, recv_actual_date date, touched_at timestamptz, touched_by text);`);
await run('010_fin.sql'); await run('010_fin.sql');   // 두 번 실행해도 같은 결과
await db.exec(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active) values ('${SA}','hong01','홍길동','SALES',false,true),('${H}','kim02','김영희','HR',false,true),('${MG}','lee03','이철수','MGMT',false,true),('${X}','off04','중지자','MGMT',false,false);`);
const n=async q=>(await db.query(q)).rows;
const as=async(role,uid,q,params)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid||''}',false); set role ${role};`); try{ const r=await db.query(q,params); return {rows:r.rows,n:r.affectedRows}; }catch(e){ return {err:e.message}; } finally{ await db.exec('reset role;'); } };
const rpc=(uid,fn,...a)=>as('authenticated',uid,`select ${fn}(${a.map((_,i)=>'$'+(i+1)+(typeof a[i]==='string'?'::text':typeof a[i]==='number'?'::int':'::jsonb')).join(',')}) x`,a.map(v=>typeof v==='object'&&v!==null?JSON.stringify(v):v));
const T=M.FM_KEYS.map(M.fmTable);
const YEAR=new Date(Date.now()+9*3600*1000).toISOString().slice(0,4);

// ── 1. 표·백업 대상·설정 ──
chk(T.length===11&&(await n("select count(*)::int c from information_schema.tables where table_schema='public' and table_name like 'fin\\_%'"))[0].c===11,'자금 표 11개');
chk((await n("select count(*)::int c from app_backup_table"))[0].c===43,'백업 대상 43개 표(두 번 실행해도 중복 없음)');
{ const by=Object.fromEntries((await n('select table_name t, sort s from app_backup_table')).map(x=>[x.t,x.s]));
  chk(T.every(t=>by[t]!==undefined)&&T.every(t=>by[t]>295),'자금 표 11개가 모두 백업 대상 목록에 있음(빠진 표 없음), 순서는 인력 표 뒤'); }
chk((await n("select setting_value v from app_setting where setting_key='fin_source'"))[0].v==='sheet'&&(await n("select count(*)::int c from app_setting where setting_key in ('fin_migrate_last','fin_compare_last')"))[0].c===2,'전환 상태 초기 값 = sheet, 이전 · 대조 결과 칸 준비');
// 표의 열 = 시트의 열(이름과 순서) + 최종 변경 일시 · 변경자
{ let same=true; for(const k of S.FIN_DB_ORDER){ const cols=(await n(`select column_name c from information_schema.columns where table_schema='public' and table_name='${S.FIN_DB[k].table}' order by ordinal_position`)).map(x=>x.c); if(cols.join()!==S.HEADERS[k].concat(['touched_at','touched_by']).join()) same=false; }
  chk(same,'모든 자금 표의 열 이름과 순서가 시트의 열과 같음(끝에 최종 변경 일시 · 변경자)'); }
chk((await n("select column_name c from information_schema.columns where table_schema='public' and table_name='fin_setting' order by ordinal_position")).map(x=>x.c).join()===S.FIN_SET_DB.cols.concat(['touched_at','touched_by']).join(),'자금 코드 · 설정값 표의 열 = 정의의 열');
chk((await n("select data_type t from information_schema.columns where table_schema='public' and column_name in ('recv_actual_date','pay_actual_date') and table_name like 'fin\\_%'")).every(x=>x.t==='text')&&(await n("select count(*)::int c from information_schema.columns where table_schema='public' and column_name in ('recv_actual_date','pay_actual_date') and table_name like 'fin\\_%'"))[0].c===4,'v4.7.1 실제 입금 · 지급일 열 4개는 글자 형식 — v4.7.0 에서 날짜 형식으로 만든 표(fin_revenue)도 고쳐짐');
chk((await n("select count(*)::int c from information_schema.tables where table_schema='public' and table_name like 'fin\\_%' and table_name like '%cash\\_act%'"))[0].c===0,'월 실적(S08)의 표는 만들지 않음(설계서 F6)');
{ let ok=true; for(const t of T){ const r=await as('anon','',`select * from ${t}`); if(!r.err) ok=false; } chk(ok,'AT-FD-02 로그인 없는 호출: 11개 표 모두 조회 거절'); }

// ── 2. 이전: 시트 값 → 점검 → DB → 대조 ──
const d=F.make();
const checked={}; M.FM_KEYS.forEach(k=>{ checked[k]=k==='SET'?M.fmSetCheck(d.S10):M.fmCheck(k,d[k]); });
const sheet={}; M.FM_KEYS.forEach(k=>{ sheet[k]=checked[k].rows; });
chk(M.FM_KEYS.every(k=>checked[k].issues.length===0)&&M.FM_KEYS.every(k=>sheet[k].length===F.EXPECT[k]),'시험 자료: 수정 필요 0건, 표별 이전 대상 행 수');
const migrate=async(uid,sh)=>{ let r=await rpc(uid,'fin_migrate_begin'); if(r.err) return r; const counts={};
  for(const k of M.FM_KEYS){ const rows=M.fmPayload(k,sh[k]); counts[k]=rows.length; for(let i=0;i<rows.length;i+=2){ r=await rpc(uid,'fin_migrate_put',k,rows.slice(i,i+2)); if(r.err) return r; } }   // 2행씩 나누어 보낸다(나누어 기록)
  return rpc(uid,'fin_migrate_end',counts); };
let r=await rpc(MG,'fin_migrate_begin'); chk(!!r.err&&r.err.includes('관리자만'),'이전 함수: 경영지원 직원 호출 거절(시작)');
r=await rpc(MG,'fin_migrate_put','S04',[{revenue_id:'REV-X'}]); chk(!!r.err&&r.err.includes('관리자만'),'이전 함수: 경영지원 직원 호출 거절(기록)');
r=await as('anon','',"select fin_migrate_begin()"); chk(!!r.err,'이전 함수: 로그인 없는 호출 거절');
r=await migrate(A,sheet); chk(!r.err&&M.FM_KEYS.every(k=>r.rows[0].x.counts[k]===F.EXPECT[k])&&!!r.rows[0].x.at&&r.rows[0].x.by==='대표','이전 실행(관리자): 완료, 표별 행 수 · 실행자 반환'+(r.err?' — '+r.err:''));
const readDb=async()=>{ const o={}; for(const k of M.FM_KEYS) o[k]=(await as('authenticated',A,`select * from ${M.fmTable(k)}`)).rows; return o; };
// pglite 는 date 를 Date 로 돌려준다 — PostgREST 가 돌려주는 글자(YYYY-MM-DD)로 맞춘다. 최종 변경 일시는 대조 대상이 아니다.
const canon=o=>{ Object.values(o).forEach(rows=>rows.forEach(x=>Object.keys(x).forEach(c=>{ if(c==='touched_at'){ delete x[c]; return; } if(x[c] instanceof Date) x[c]=x[c].toISOString().slice(0,10); else if(typeof x[c]==='bigint') x[c]=Number(x[c]); }))); return o; };
let cmp=M.fmCompare(sheet,canon(await readDb()));
chk(cmp.ok&&cmp.countOk&&cmp.cellOk&&cmp.totalOk,'AT-FM-02 이전 후 대조: 행 수 · 모든 행의 모든 열 · 업무 합계 전부 일치'+(cmp.ok?'':' — '+JSON.stringify(M.FM_KEYS.flatMap(k=>cmp.tabs[k].diffs.slice(0,3).map(x=>k+':'+JSON.stringify(x))))+JSON.stringify(cmp.totals.filter(t=>!t.ok))));
chk((await n("select tax_invoice_amt::text v from fin_revenue where revenue_id='REV-2026-001'"))[0].v==='11000000'&&(await n("select mm::text v from fin_cost where cost_id='COST-2026-002'"))[0].v==='0.55','쉼표가 든 금액은 숫자로, 소수는 소수로 저장');
chk((await n("select count(*)::int c from fin_dash where act_balance is null"))[0].c===1&&(await n("select count(*)::int c from fin_vat where actual_payment is null"))[0].c===1&&(await n("select count(*)::int c from fin_cost where unit_price is null"))[0].c===2&&(await n("select vat_amt::text v from fin_fixed_cost where fixed_id='FIX-2026-002'"))[0].v==='0','빈 금액은 null, 0 은 0 으로 구분해 저장(실잔액 · 실납부액 · 단가)');
chk((await n("select memo v from fin_revenue where revenue_id='REV-2026-004'"))[0].v==="삭제된 프로젝트, '따옴표' \"큰따옴표\"\n줄바꿈",'따옴표 · 줄바꿈이 든 글자 그대로 저장');
chk((await n("select txn_date v from fin_bank_txn where txn_id='TXN-20261130-001'"))[0].v==='2026-11-30 15:30:00'&&(await n("select txn_date v from fin_bank_txn where txn_id='TXN-20261210-001'"))[0].v==='2026-12-10','통장 거래 일시: 시분초를 글자 그대로, 날짜만 있는 값도 저장');
chk((await n("select recv_actual_date v from fin_revenue where revenue_id='REV-2026-001'"))[0].v==='2026-11-30 15:30:00'&&(await n("select pay_actual_date v from fin_fixed_cost where fixed_id='FIX-2026-001'"))[0].v==='2026-11-25 10:02:11'&&(await n("select pay_actual_date v from fin_payout where payout_id like '%2026-11-BIZ%'"))[0].v==='2026-12-10','v4.7.1 실제 입금 · 지급일: 통장 거래의 일시를 글자 그대로 저장, 날짜만 있는 값도 저장');
chk((await n("select count(*)::int c from fin_revenue where project_id='PRJ-2026-999'"))[0].c===1&&(await n("select matched_txn_id v from fin_revenue where revenue_id='REV-2026-004'"))[0].v==='TXN-20261031-009','프로젝트가 없는 행 · 통장 거래가 없는 대사 연결도 그대로 저장(참조를 강제하지 않음)');
chk((await n("select count(*)::int c from fin_revenue where matched_txn_id='TXN-20261130-001'"))[0].c===2,'합산 매칭(거래 1건에 매출 2건) 그대로 저장');
chk((await n("select sort::text||setting_key v from fin_setting order by sort limit 2")).map(x=>x.v).join()==='1매출입금,2매입지급'&&(await n("select count(*)::int c from fin_setting where category is null"))[0].c===1,'자금 코드 · 설정값의 순서(sort) = 시트의 줄 순서, 분류 없는 줄은 null');
chk((await n("select count(*)::int c from fin_setting where setting_key in ('mm_round_digit','short_tenure_months','PM','보험')"))[0].c===0,'이미 DB 에 있는 인력 코드 · 계산 설정 · 인력 설정값은 옮기지 않음');
chk((await n("select count(*)::int c from fin_revenue where touched_at is null or touched_by<>'대표'"))[0].c===0,'최종 변경 일시 · 변경자: 이전한 행에 DB 가 기록(실행자)');
chk((await n("select count(*)::int c from app_audit_log where action='자금 데이터 이전'"))[0].c===1,'이전 실행은 관리 기록에 남음');
const before=JSON.stringify(canon(await readDb()));
r=await migrate(A,sheet); chk(!r.err&&JSON.stringify(canon(await readDb()))===before,'AT-FM-03 이전을 두 번 실행해도 같은 결과');
// 값 하나가 다르면 대조가 표 · 번호 · 열을 알려 준다
await db.exec("update fin_revenue set tax_invoice_amt=11000001 where revenue_id='REV-2026-001'; delete from fin_milestone where project_id='PRJ-2026-002'; update fin_dash set act_balance=0 where year_month='2026-12';");
cmp=M.fmCompare(sheet,canon(await readDb()));
chk(!cmp.ok&&!cmp.countOk&&cmp.tabs.S04.diffs.some(x=>x.id==='REV-2026-001'&&x.col==='tax_invoice_amt'&&x.db==='11000001')&&cmp.tabs.S17.diffs.some(x=>x.col==='(행)'&&x.db==='없음')&&cmp.tabs.S09.diffs.some(x=>x.col==='act_balance'&&x.sheet===''&&x.db==='0')&&cmp.totals.some(t=>t.name==='매출 공급가액 합계'&&!t.ok),'값이 달라지면 대조가 표 · 번호 · 열과 업무 합계의 차이를 표시(빈 값 → 0 포함)');
// 실패 상황
r=await rpc(A,'fin_migrate_begin'); r=await rpc(A,'fin_migrate_put','S04',M.fmPayload('S04',sheet.S04)); r=await rpc(A,'fin_migrate_end',Object.fromEntries(M.FM_KEYS.map(k=>[k,k==='S04'?5:0])));
chk(!!r.err&&r.err.includes('보낸 행 수(5)와 기록된 행 수(4)'),'보낸 행 수와 기록된 행 수가 다르면 실패로 끝남');
chk((await n("select setting_value v from app_setting where setting_key='fin_migrate_last'"))[0].v==='','중간에 실패하면 「이전 완료」 기록이 비어 있음(대조 · 전환 확정을 쓸 수 없는 상태)');
r=await rpc(A,'fin_migrate_put','S08',[]); chk(!!r.err&&r.err.includes('알 수 없는 표'),'정의에 없는 표 이름(월 실적 S08 포함)은 거절');
r=await rpc(A,'fin_migrate_put','S04',[{revenue_id:'REV-Z',year_month:'2026-13'}]); chk(!!r.err&&/check constraint/.test(r.err),'연-월 형식이 아닌 값은 DB 가 거절(2026-13)');
r=await rpc(A,'fin_migrate_put','S08_DETAIL',[{txn_id:'TXN-Z',txn_date:'11/30 15:30'}]); chk(!!r.err&&/check constraint/.test(r.err),'날짜로 시작하지 않는 거래 일시는 DB 가 거절');
r=await rpc(A,'fin_migrate_put','S08_DETAIL',[{txn_id:'TXN-Z'}]); chk(!!r.err&&/null value|not-null/.test(r.err),'거래 일시가 빈 통장 거래는 DB 가 거절');
r=await rpc(A,'fin_migrate_put','S04',[{revenue_id:'REV-Z2',recv_actual_date:'10/07 14:05'}]); chk(!!r.err&&/check constraint/.test(r.err),'v4.7.1 날짜로 시작하지 않는 실제 입금일은 DB 가 거절');
r=await rpc(A,'fin_migrate_put','S04',[{revenue_id:'REV-2026-001'}]); chk(!!r.err&&/duplicate key/.test(r.err),'같은 번호는 DB 가 거절');
await db.exec("update app_setting set setting_value='db' where setting_key='fin_source'");
r=await rpc(A,'fin_migrate_begin'); chk(!!r.err&&r.err.includes('전환이 확정되어'),'AT-FM-03 전환 확정 뒤에는 이전을 다시 실행할 수 없음');
await db.exec("update app_setting set setting_value='sheet' where setting_key='fin_source'");
r=await migrate(A,sheet); chk(!r.err,'다시 이전(이후 시험의 기준 자료)');

// ── 3. 접근 규칙 ──
const cnt=async(uid,t)=>{ const x=await as('authenticated',uid,`select count(*)::int c from ${t}`); return x.err?-1:x.rows[0].c; };
{ let mg=true, none=true; for(const t of T){ const e=(await n(`select count(*)::int c from ${t}`))[0].c; if(await cnt(MG,t)!==e) mg=false; if(t!=='fin_setting'&&(await cnt(SA,t)!==0||await cnt(H,t)!==0)) none=false; }
  chk(mg,'AT-FD-01 경영지원(자금 보기·수정): 11개 표 모두 조회'); chk(none,'AT-FD-02 영업 · 인사(자금 · 대시보드 권한 없음): 자금 표 10개 조회 0건'); }
chk(await cnt(SA,'fin_setting')===17&&await cnt(H,'fin_setting')===0,'자금 코드 · 설정값: 영업 역할은 조회(견적 · 프로젝트 화면의 지급일 규칙 · 변경 사유), 인사 역할은 0건');
chk(await cnt(X,'fin_revenue')===0,'AT-FD-02 사용 중지 계정: 조회 0건');
r=await as('authenticated',MG,"insert into fin_fixed_cost(fixed_id,year_month,category,amount) values('FIX-2026-900','2026-12','경영지원이 등록',1000)"); chk(!r.err&&r.n===1,'경영지원: 고정비 등록');
chk((await n("select touched_by v from fin_fixed_cost where fixed_id='FIX-2026-900'"))[0].v==='이철수','등록한 행의 변경자 = 등록한 사용자');
const t0=(await n("select touched_at v from fin_fixed_cost where fixed_id='FIX-2026-001'"))[0].v;
r=await as('authenticated',MG,"update fin_fixed_cost set amount=1600000 where fixed_id='FIX-2026-001'"); chk(!r.err&&r.n===1,'경영지원: 고정비 수정');
{ const x=(await n("select touched_at v, touched_by b from fin_fixed_cost where fixed_id='FIX-2026-001'"))[0]; chk(x.b==='이철수'&&new Date(x.v)>=new Date(t0),'수정한 행의 변경 일시 · 변경자를 DB 가 다시 기록'); }
r=await as('authenticated',MG,"delete from fin_fixed_cost where fixed_id='FIX-2026-900'"); chk(!r.err&&r.n===1,'경영지원: 고정비 삭제');
r=await as('authenticated',SA,"insert into fin_revenue(revenue_id) values('REV-2026-900')"); chk(!!r.err,'AT-FD-02 영업 역할의 매출 등록 거절');
r=await as('authenticated',SA,"update fin_revenue set memo='x' where revenue_id='REV-2026-001'"); chk(!r.err&&r.n===0,'AT-FD-02 영업 역할의 매출 수정은 반영되지 않음');
await db.exec("update app_role_perm set perm_level='V' where role_code='MGMT' and group_code='G-FIN'");
chk(await cnt(MG,'fin_revenue')===4,'자금 묶음을 「보기」로 바꾸면 조회는 유지');
r=await as('authenticated',MG,"update fin_revenue set memo='x' where revenue_id='REV-2026-001'"); const r3=await as('authenticated',MG,"insert into fin_revenue(revenue_id) values('REV-2026-901')"); const r4=await as('authenticated',MG,"delete from fin_revenue where revenue_id='REV-2026-003'");
chk(!r.err&&r.n===0&&!!r3.err&&!r4.err&&r4.n===0&&(await n("select count(*)::int c from fin_revenue"))[0].c===4,'AT-FD-02 「보기」 역할의 저장 거절(수정 · 등록 · 삭제 모두 반영되지 않음)');
await db.exec("update app_role_perm set perm_level='N' where role_code='MGMT' and group_code='G-FIN'");
chk(await cnt(MG,'fin_revenue')===4,'자금 묶음이 「없음」이어도 대시보드 묶음 「보기」가 있으면 조회(대시보드가 자금 자료를 읽는다)');
await db.exec("update app_role_perm set perm_level='N' where role_code='MGMT' and group_code='G-DASH'");
chk(await cnt(MG,'fin_revenue')===0&&await cnt(MG,'fin_bank_txn')===0,'AT-FD-02 자금 · 대시보드 묶음이 모두 「없음」이면 조회 0건(통장 거래 포함)');
await db.exec("update app_role_perm set perm_level='E' where role_code='MGMT' and group_code='G-FIN'; update app_role_perm set perm_level='V' where role_code='MGMT' and group_code='G-DASH';");
// 자금 코드 · 설정값의 변경 권한
r=await as('authenticated',MG,"update fin_setting set setting_key='이름 변경' where sid='txn_type/매출입금'"); chk(!r.err&&r.n===0,'경영지원의 자금 코드 이름 변경은 반영되지 않음(관리자만)');
r=await as('authenticated',MG,"insert into fin_setting(sid,setting_key,category) values('txn_type/새 유형','새 유형','txn_type')"); chk(!!r.err,'경영지원의 자금 코드 추가 거절(관리자만)');
r=await as('authenticated',MG,"update fin_setting set setting_value='100,000,000|2026-12-31' where sid='report_balance/report_balance'"); chk(!r.err&&r.n===1,'경영지원: 월마감 기준 잔액 수정(분류 report_balance)');
r=await as('authenticated',MG,"insert into fin_setting(sid,setting_key,setting_value,category) values('report_skip/rskip:COST-2026-001','rskip:COST-2026-001','2026-12-30','report_skip')"); chk(!r.err&&r.n===1,'경영지원: 월마감 처리 표시 추가(분류 report_skip)');
r=await as('authenticated',MG,"delete from fin_setting where sid='report_skip/rskip:COST-2026-001'"); chk(!r.err&&r.n===1,'경영지원: 월마감 처리 표시 삭제');
r=await as('authenticated',MG,"update fin_setting set setting_value='2026-12-30T00:00:00Z' where sid='system/last_schedule_change_at'"); chk(!r.err&&r.n===1,'경영지원: 스케줄 변경 시각 기록(분류 system)');
r=await as('authenticated',MG,"delete from fin_setting where sid='system/last_schedule_change_at'"); chk(!r.err&&r.n===0,'경영지원의 스케줄 변경 시각 삭제는 반영되지 않음');
r=await as('authenticated',A,"update fin_setting set is_active='N' where sid='fixed_item/임대료'"); chk(!r.err&&r.n===1,'관리자: 자금 코드 사용 중지');

// ── 4. 번호 발급 ──
r=await rpc(MG,'fin_next_ids','S04',2,'2026'); chk(!r.err&&r.rows[0].x.join()==='REV-2026-005,REV-2026-006','번호 발급: 같은 연도의 가장 큰 번호 다음부터(REV-2026-005, REV-2026-006)');
r=await rpc(MG,'fin_next_ids','S05',1,'2027'); chk(!r.err&&r.rows[0].x[0]==='COST-2027-001','번호 발급: 새 연도는 001 부터');
r=await rpc(MG,'fin_next_ids','S06',1,'2026'); chk(!r.err&&r.rows[0].x[0]==='FIX-2026-005','번호 발급: 고정비(FIX-2026-005)');
r=await rpc(MG,'fin_next_ids','S18',1); chk(!r.err&&r.rows[0].x[0]===(YEAR==='2026'?'CHG-2026-002':'CHG-'+YEAR+'-001'),'번호 발급: 연도를 비우면 한국 시간의 올해');
r=await rpc(MG,'fin_next_ids','S15',1); chk(!!r.err&&r.err.includes('번호를 발급하지 않는'),'지급 스케줄 · 통장 거래는 번호를 발급하지 않음(현행 방식 유지)');
await db.exec("insert into fin_revenue(revenue_id) values('REV-2026-메모'),('REV-2026-1200')");
r=await rpc(MG,'fin_next_ids','S04',1,'2026'); chk(!r.err&&r.rows[0].x[0]==='REV-2026-1201','번호 발급: 형식이 다른 번호는 계산에서 제외, 999 를 넘으면 자릿수를 늘림');
await db.exec("delete from fin_revenue where revenue_id in ('REV-2026-메모','REV-2026-1200')");
r=await rpc(SA,'fin_next_ids','S04',1,'2026'); chk(!r.err&&r.rows[0].x[0]==='REV-2026-001','자금 권한이 없는 역할은 기존 번호를 보지 못함(발급한 번호로 등록해도 접근 규칙이 거절)');
chk(/pg_advisory_xact_lock/.test(fs.readFileSync(R+'010_fin.sql','utf8')),'AT-FD-05 번호 발급 함수는 표 단위 잠금을 건다(동시 등록 2건의 번호가 서로 다름)');

// ── 5. 백업 · 복원(db/004) ──
await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`);
const bk={}; for(const t of T) bk[t]=(await n(`select app_backup_read('${t}') x`))[0].x;
chk(Object.keys(bk).length===11&&bk.fin_revenue.rows.length===4&&bk.fin_revenue.cols.join()===S.HEADERS.S04.concat(['touched_at','touched_by']).join()&&bk.fin_dash.rows.some(x=>x.includes(null)),'AT-FD-10 자금 표 11개 백업 읽기(열 = 시트의 열 + 변경 일시 · 변경자)');
const snap=async()=>{ const o={}; for(const t of T) o[t]=(await n(`select app_backup_read('${t}') x`))[0].x.rows; return JSON.stringify(o); };
const s0=await snap();
await db.exec("update fin_revenue set tax_invoice_amt=1, matched_txn_id=null where revenue_id='REV-2026-001'; delete from fin_bank_txn where txn_id='TXN-20261130-001'; delete from fin_vat where true; insert into fin_fixed_cost(fixed_id,category) values('FIX-EXTRA','백업 이후 등록'); update fin_dash set act_balance=0 where year_month='2026-12'; update fin_setting set setting_value='훼손' where sid='parameter/base_balance';");
r=await n(`select app_restore_tables('${JSON.stringify(bk).replace(/'/g,"''")}'::jsonb) x`);
chk((await snap())===s0,'AT-FD-10 자금 표 11개 복원 후 백업 시점과 같음(수정 · 삭제 · 추가 · 빈 값 · 변경 일시 모두 원복)');

console.log(fail?`\n${fail} FAILED`:'\nALL OK'); process.exit(fail?1:0);
