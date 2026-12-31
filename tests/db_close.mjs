// tests/db_close.mjs — 마감 기준과 마감 잠금(db/012) 시험(설계서 close-process-design v0.1, AT-CL-01 ~ 05 · 09). 실제 PostgreSQL 엔진(@electric-sql/pglite)에서 db/*.sql 을 그대로 실행한다.
// 화면의 판정 함수(js/close.js)와 DB 의 판정(close_touch · close_deadline)이 같은 결과를 내는지도 함께 본다.
// 잠긴 달 · 열린 달은 실행하는 날을 기준으로 정한다: 석 달 전 = 두 마감이 모두 지난 달, 이번 달 = 열린 달.
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'; import { createRequire } from 'module';
const require=createRequire(import.meta.url);
const S=require('../js/schema.js'); Object.assign(globalThis,{CLOSE_KINDS:S.CLOSE_KINDS,CLOSE_SPEC:S.CLOSE_SPEC});
const C=require('../js/close.js');
const db=new PGlite(); let fail=0, pass=0; const chk=(c,m,x)=>{ console.log((c?'ok   ':'FAIL ')+m+(c||x===undefined?'':' — '+x)); c?pass++:fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const DIR=new URL('../db/',import.meta.url).pathname; const run=f=>db.exec(fs.readFileSync(DIR+f,'utf8'));
const A='00000000-0000-0000-0000-00000000000a',SA='00000000-0000-0000-0000-00000000000b',MG='00000000-0000-0000-0000-00000000000d';
const sql12=fs.readFileSync(DIR+'012_close.sql','utf8');

// ── 0. SQL 글자 검사 ──
{ const sql=sql12.replace(/--[^\n]*/g,''); const bad=[];
  for(const m of sql.matchAll(/\b(delete\s+from|update)\s+public\.[a-z_]+[^;]*;/gi)){ if(!/\bwhere\b/i.test(m[0])) bad.push(m[0].replace(/\s+/g,' ').slice(0,60)); }
  chk(bad.length===0,'db/012 의 모든 delete · update 구문에 조건(where)이 있음(실제 Supabase 는 조건 없는 구문을 거절)',bad.join(' | '));
  chk(!/\bto\s+(anon|public)\b(?!\.)/i.test(sql),'db/012 는 로그인하지 않은 호출(anon)에 권한을 주지 않음'); }

await run('001_auth_permission.sql');
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal'),('${SA}','hong01@hfc.internal'),('${MG}','lee03@hfc.internal');`);
for(const f of ['002_first_admin.sql','003_perms_screen.sql','004_backup.sql','006_sales.sql','007_sales_cutover.sql','008_hr.sql','009_hr_cutover.sql','010_fin.sql']) await run(f);
{ let e=''; try{ await db.exec(sql12); }catch(x){ e=x.message; } chk(/011_fin_cutover\.sql/.test(e),'db/011 을 실행하지 않은 DB 에서는 db/012 가 멈춤',e); }
await run('011_fin_cutover.sql'); await run('012_close.sql'); await run('012_close.sql');   // 두 번 실행해도 같은 결과
await db.exec(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active) values ('${SA}','hong01','홍길동','SALES',false,true),('${MG}','lee03','이철수','MGMT',false,true);`);
const n=async q=>(await db.query(q)).rows;
const val=async q=>{ const r=await n(q); return r.length?Object.values(r[0])[0]:undefined; };
const as=async(role,uid,q,params)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid||''}',false); set role ${role};`); try{ const r=await db.query(q,params); return {rows:r.rows,n:r.affectedRows}; }catch(e){ return {err:e.message,code:e.code}; } finally{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`); } };
const call=(uid,fn,...a)=>as(uid?'authenticated':'anon',uid,`select ${fn}(${a.map((x,i)=>'$'+(i+1)+'::'+x[1]).join(',')}) x`,a.map(x=>x[1]==='jsonb'&&x[0]!==null?JSON.stringify(x[0]):x[0]));
const tx=(uid,ops)=>call(uid,'fin_tx',[ops,'jsonb']);
const sqlAs=(uid,q)=>as('authenticated',uid,q);
let r;

chk(await val("select count(*)::int from app_setting where setting_key like 'close.%'")===3,'마감 기준 설정 값 3개 준비, 두 번 실행해도 한 줄씩');
chk(await val("select count(*)::int from app_backup_table")===46&&await val("select count(*)::int from app_backup_table where table_name like 'close_%'")===3,'백업 대상 46개(마감 표 3개 등록)');
chk(await val("select count(*)::int from pg_trigger where tgname like 'trg_fin_%_close'")===6,'자금 표 6개에 잠금 검사 등록');

// ── 1. 판정 대상 정의: 화면(schema.js)과 DB(close_spec)가 같다 ──
{ const T={S04:'fin_revenue',S05:'fin_cost',S15:'fin_payout',S06:'fin_fixed_cost',S08_DETAIL:'fin_bank_txn',S13:'fin_vat'}; let same=true, why='';
  for(const k of Object.keys(S.CLOSE_SPEC)){ const d=await val(`select public.close_spec('${T[k]}') x`); const f=x=>x.map(s=>s.k+'|'+s.d+'|'+s.g.join(',')).join(' ; '); if(!d||f(d.s)!==f(S.CLOSE_SPEC[k])||d.pk!==S.FIN_DB[k].pk){ same=false; why+=k+' '; } }
  chk(same&&Object.keys(S.CLOSE_SPEC).length===6,'표별 판정 대상 열: js/schema.js CLOSE_SPEC = db close_spec',why);
  chk(await val("select public.close_spec('fin_milestone') x")===null&&await val("select public.close_spec('fin_setting') x")===null,'잠금 대상이 아닌 표는 정의 없음(마일스톤 · 설정)');
  const cols=await n("select table_name||'.'||column_name c from information_schema.columns where table_schema='public' and table_name like 'fin_%'"); const have=new Set(cols.map(x=>x.c)); const miss=[];
  for(const k of Object.keys(S.CLOSE_SPEC)) S.CLOSE_SPEC[k].forEach(s=>[s.d,...s.g].forEach(c=>{ if(!have.has(T[k]+'.'+c)) miss.push(T[k]+'.'+c); }));
  chk(miss.length===0,'판정 대상 열이 모두 실제 표에 있음',miss.join(', ')); }

// ── 2. 마감일 계산(AT-CL-01): 화면 = DB ──
{ chk(String(await val("select public.close_deadline('TAX','2026-12')::text x"))==='2027-01-02'&&String(await val("select public.close_deadline('FIN','2026-12')::text x"))==='2027-01-07','2026년 12월분: 세금계산서 마감 1월 2일, 재무마감 1월 7일');
  let bad=[]; for(const ym of ['2026-02','2027-02','2028-02','2026-04','2026-12','2027-01','2027-11']) for(const [kind,o] of [['TAX',2],['FIN',7]]){
    const d=String(await val(`select public.close_deadline('${kind}','${ym}')::text x`)), j=C.clDeadline({TAX:2,FIN:7},kind,ym); if(d!==j) bad.push(ym+kind+':'+d+'/'+j); }
  chk(bad.length===0,'말일이 28 · 29 · 30 · 31일인 달과 연말의 마감일: 화면 계산 = DB 계산',bad.join(' '));
  await db.exec("update app_setting set setting_value='-3' where setting_key='close.tax_offset'");
  chk(String(await val("select public.close_deadline('TAX','2026-12')::text x"))==='2026-12-28'&&C.clDeadline({TAX:-3},'TAX','2026-12')==='2026-12-28','음수 기준일(말일 3일 전): 12월 28일');
  await db.exec("update app_setting set setting_value='x' where setting_key='close.tax_offset'");
  chk(await val("select public.close_deadline('TAX','2026-12') x")===null&&await val("select public.close_state_at('TAX','2026-12','2030-01-01') x")==='open','기준일이 숫자가 아니면 잠그지 않음');
  await db.exec("update app_setting set setting_value='2' where setting_key='close.tax_offset'");
  chk(await val("select public.close_state_at('FIN','2026-12','2027-01-07') x")==='open'&&await val("select public.close_state_at('FIN','2026-12','2027-01-08') x")==='locked','마감일 당일까지 열림, 다음 날부터 잠김');
  chk(await val("select public.close_deadline('FIN','2026-13') x")===null&&await val("select public.close_deadline('SALES','2026-12') x")===null,'잘못된 달 · 등록되지 않은 마감 종류는 마감일 없음'); }

// ── 3. 화면 판정(clTouch) = DB 판정(close_touch) ──
{ const cases=[
    ['S04','fin_revenue',null,{revenue_id:'R1',invoice_date:'2026-11-30'}],
    ['S04','fin_revenue',{revenue_id:'R1',invoice_date:'2026-11-30',tax_invoice_amt:100},{revenue_id:'R1',invoice_date:'2026-11-30',tax_invoice_amt:100,memo:'x'}],
    ['S04','fin_revenue',{revenue_id:'R1',invoice_date:'2026-11-30',tax_invoice_amt:100},{revenue_id:'R1',invoice_date:'2026-11-30',tax_invoice_amt:200}],
    ['S04','fin_revenue',{revenue_id:'R1',invoice_date:'2026-11-30',tax_invoice_amt:null},{revenue_id:'R1',invoice_date:'2026-11-30',tax_invoice_amt:0}],
    ['S04','fin_revenue',{revenue_id:'R1',invoice_date:'2026-11-30'},{revenue_id:'R1',invoice_date:null}],
    ['S04','fin_revenue',{revenue_id:'R1',invoice_date:'2026-11-30'},{revenue_id:'R1',invoice_date:'2026-12-02'}],
    ['S04','fin_revenue',{revenue_id:'R1',invoice_date:'2026-11-30'},{revenue_id:'R1',invoice_date:'2026-11-30',is_received:'Y',recv_actual_date:'2027-01-05 10:00:00',matched_txn_id:'T1'}],
    ['S04','fin_revenue',{revenue_id:'R1',is_received:'Y',recv_actual_date:'2026-11-30 10:00:00',matched_txn_id:'T1'},{revenue_id:'R1',is_received:'',recv_actual_date:null,matched_txn_id:null}],
    ['S05','fin_cost',{cost_id:'C1',invoice_date:'2026-11-30',pay_actual_date:'2026-12-31'},null],
    ['S06','fin_fixed_cost',{fixed_id:'F1',year_month:'2026-11',amount:100},{fixed_id:'F1',year_month:'2026-11',amount:300}],
    ['S06','fin_fixed_cost',{fixed_id:'F1',year_month:'2026-11',amount:100},{fixed_id:'F1',year_month:'2026-11',amount:100,pay_actual_date:'2027-01-03'}],
    ['S08_DETAIL','fin_bank_txn',{txn_id:'T1',txn_date:'2026-11-30 09:00:00',category:'미분류'},{txn_id:'T1',txn_date:'2026-11-30 09:00:00',category:'세금'}],
    ['S13','fin_vat',{vat_id:'V1',paid_date:null},{vat_id:'V1',paid_date:'2026-10-25',actual_payment:5,status:'납부완료'}],
    ['S15','fin_payout',{payout_id:'P1',pay_actual_date:'2026-11-10',net_amt:10},{payout_id:'P1',pay_actual_date:'2026-11-10',net_amt:10,memo:'m'}],
    ['S17','fin_milestone',{project_id:'X'},{project_id:'X',rounds:'[]'}] ];
  const key=a=>a.map(x=>x.kind+x.ym).sort().join(','); let bad=[];
  for(const [k,t,o,nw] of cases){ const d=await n(`select kind, ym from public.close_touch('${t}', ${o?`'${JSON.stringify(o)}'::jsonb`:'null'}, ${nw?`'${JSON.stringify(nw)}'::jsonb`:'null'})`); const j=C.clTouch(k,o,nw); if(key(d)!==key(j)) bad.push(k+':'+key(d)+' / '+key(j)); }
  chk(bad.length===0,'변경이 건드리는 (마감 종류, 달): 화면 판정 = DB 판정('+cases.length+'건)',bad.join(' | '));
  chk(key(C.clTouch('S04',{revenue_id:'R1',invoice_date:'2026-11-30',tax_invoice_amt:100},{revenue_id:'R1',invoice_date:'2026-11-30',tax_invoice_amt:100,memo:'x'}))==='','메모만 바꾸면 잠금 대상이 아님');
  chk(key(C.clTouch('S04',{revenue_id:'R1',invoice_date:'2026-11-30',tax_invoice_amt:null},{revenue_id:'R1',invoice_date:'2026-11-30',tax_invoice_amt:0}))==='','빈 금액 → 0 은 변경으로 보지 않음');
  chk(key(C.clTouch('S04',{revenue_id:'R1',invoice_date:'2026-11-30'},{revenue_id:'R1',invoice_date:'2026-11-30',is_received:'Y',recv_actual_date:'2027-01-05 10:00:00'}))==='FIN2027-01','11월 발행 미수금의 1월 입금 기록 → 1월 재무마감만 대상(AT-CL-03)'); }

// ── 4. 자동 잠금(AT-CL-02 · 03 · 05) ──
const today=String(await val('select public.close_today()::text x')), CUR=today.slice(0,7), OLD=C.clNextYm(CUR,-3), OLD2=C.clNextYm(CUR,-4);
await db.exec("update app_setting set setting_value='db' where setting_key='fin_source'");
// 준비 자료(서버 내부 작업으로 넣는다 — 잠금 검사 없음)
await db.exec(`insert into fin_revenue(revenue_id,project_id,year_month,tax_invoice_amt,invoice_date) values ('REV-1','P1','${OLD}',1000,'${OLD}-20'), ('REV-2','P1','${OLD}',2000,null);
insert into fin_revenue(revenue_id,project_id,year_month,is_received,recv_actual_date,matched_txn_id,cash_recv_amt) values ('REV-3','P1','${OLD}','Y','${OLD}-25 10:00:00','T-1',1100);
insert into fin_fixed_cost(fixed_id,year_month,category,amount) values ('FIX-1','${OLD}','임대료',500), ('FIX-2','${CUR}','임대료',500);
insert into fin_bank_txn(txn_id,txn_date,category) values ('T-1','${OLD}-25 10:00:00','미분류');`);
chk(await val("select count(*)::int from close_log")===0,'서버 내부 작업(로그인 사용자 없음)은 검사하지 않고 기록도 없음');
chk(await val(`select public.close_state('TAX','${OLD}') x`)==='locked'&&await val(`select public.close_state('FIN','${OLD}') x`)==='locked'&&await val(`select public.close_state('FIN','${CUR}') x`)==='open','석 달 전은 잠김, 이번 달은 열림');

r=await sqlAs(MG,`insert into fin_bank_txn(txn_id,txn_date) values ('T-2','${OLD}-26 09:00:00')`);
chk(r.code==='PT423'&&/재무마감\(\d+월 \d+일\)이 지났습니다/.test(r.err)&&r.err.includes(C.clYmText(OLD)),'직원: 잠긴 달의 통장 거래 추가 거절(PT423, 달과 마감일 안내)',r.err);
{ const j=C.clLockText({rules:{TAX:2,FIN:7}},{kind:'FIN',ym:OLD}); chk(r.err===j,'거절 문구: 화면(clLockText) = DB',j); }
r=await sqlAs(MG,`insert into fin_bank_txn(txn_id,txn_date) values ('T-3','${CUR}-01 09:00:00')`); chk(!r.err,'직원: 열린 달의 통장 거래 추가 성공',r.err);
r=await tx(MG,[{t:'a',k:'S08_DETAIL',row:{txn_id:'T-4',txn_date:OLD+'-27 09:00:00'}}]); chk(r.code==='PT423','직원: 저장 함수(fin_tx)로 넣어도 같은 거절',r.err||'');
r=await tx(MG,[{t:'u',k:'S04',id:'REV-1',ch:{memo:'메모'}}]); chk(!r.err,'직원: 잠긴 달에 발행한 건의 메모 수정 성공(잠금 대상 열이 아님)',r.err);
r=await tx(MG,[{t:'u',k:'S04',id:'REV-1',ch:{tax_invoice_amt:1500}}]); chk(r.code==='PT423'&&r.err.includes('세금계산서 마감'),'직원: 잠긴 달에 발행한 건의 공급가액 정정 거절',r.err||'');
r=await tx(MG,[{t:'u',k:'S04',id:'REV-1',ch:{invoice_date:null}}]); chk(r.code==='PT423','직원: 잠긴 달의 발행 취소 거절',r.err||'');
r=await tx(MG,[{t:'u',k:'S04',id:'REV-1',ch:{invoice_date:CUR+'-01'}}]); chk(r.code==='PT423','직원: 잠긴 달의 발행일을 다른 달로 변경 거절',r.err||'');
r=await tx(MG,[{t:'u',k:'S04',id:'REV-1',ch:{is_received:'Y',recv_actual_date:today+' 10:00:00',matched_txn_id:'T-3'}}]); chk(!r.err,'직원: 잠긴 달에 발행한 미수금의 입금을 열린 달 날짜로 기록 성공(AT-CL-03)',r.err);
r=await tx(MG,[{t:'u',k:'S04',id:'REV-2',ch:{invoice_date:OLD+'-28'}}]); chk(r.code==='PT423','직원: 잠긴 달 날짜로 발행 기록 거절',r.err||'');
r=await tx(MG,[{t:'u',k:'S04',id:'REV-2',ch:{invoice_date:today}}]); chk(!r.err,'직원: 늦은 발행을 오늘 날짜로 기록 성공',r.err);
r=await tx(MG,[{t:'u',k:'S04',id:'REV-3',ch:{is_received:'',recv_actual_date:null,matched_txn_id:null}}]); chk(r.code==='PT423'&&r.err.includes('재무마감'),'직원: 잠긴 달의 대사 해제 거절',r.err||'');
r=await tx(MG,[{t:'u',k:'S06',id:'FIX-1',ch:{amount:900}}]); chk(r.code==='PT423','직원: 잠긴 달 고정비의 금액 변경 거절',r.err||'');
r=await tx(MG,[{t:'u',k:'S06',id:'FIX-1',ch:{pay_actual_date:today}}]); chk(!r.err,'직원: 잠긴 달 고정비의 지급을 열린 달 날짜로 기록 성공',r.err);
r=await sqlAs(MG,"delete from fin_fixed_cost where fixed_id='FIX-1'"); chk(r.code==='PT423','직원: 잠긴 달 고정비 삭제 거절(표를 직접 고쳐도 같음)',r.err||'');
r=await tx(MG,[{t:'u',k:'S06',id:'FIX-2',ch:{amount:700}},{t:'a',k:'S08_DETAIL',row:{txn_id:'T-5',txn_date:OLD+'-27 09:00:00'}}]);
chk(r.code==='PT423'&&await val("select amount::int from fin_fixed_cost where fixed_id='FIX-2'")===500,'묶음 저장에 잠긴 행이 하나라도 있으면 전부 취소',r.err||'');
r=await tx(MG,[{t:'u',k:'S08_DETAIL',id:'T-1',ch:{category:'세금'}}]); chk(r.code==='PT423','직원: 잠긴 달 통장 거래의 유형 재지정 거절',r.err||'');
chk(await val("select count(*)::int from close_log")===0,'직원의 거절된 저장은 기록을 남기지 않음');

// 관리자: 저장되고 기록이 남는다(AT-CL-05)
r=await tx(A,[{t:'u',k:'S08_DETAIL',id:'T-1',ch:{category:'세금'}}]);
{ const lg=await n("select kind, ym, table_name, row_id, action, via, user_name from close_log order by log_id");
  chk(!r.err&&lg.length===1&&lg[0].kind==='FIN'&&lg[0].ym===OLD&&lg[0].table_name==='fin_bank_txn'&&lg[0].row_id==='T-1'&&lg[0].action==='수정'&&lg[0].via==='admin'&&!!lg[0].user_name,'관리자: 잠긴 달 수정 성공, 마감 후 변경 기록 1건(종류 · 달 · 표 · 번호 · 동작 · 사용자)',r.err||JSON.stringify(lg)); }
r=await tx(A,[{t:'u',k:'S06',id:'FIX-2',ch:{amount:700}}]); chk(!r.err&&await val("select count(*)::int from close_log")===1,'관리자: 열린 달 수정은 기록하지 않음',r.err);
r=await sqlAs(MG,'select count(*)::int c from close_log'); chk(!r.err&&r.rows[0].c===0,'직원은 마감 후 변경 기록을 조회하지 못함(0건)');
r=await sqlAs(MG,"insert into close_reopen(kind,ym,until_date,reason) values ('FIN','2026-01','2099-01-01','x')"); chk(!!r.err,'직원은 다시 열기 표에 직접 추가하지 못함',r.err||'');
r=await sqlAs(A,"delete from close_log where log_id > 0"); chk(!!r.err,'관리자도 마감 후 변경 기록을 화면에서 삭제하지 못함',r.err||'');

// ── 5. 다시 열기(AT-CL-04) ──
r=await call(MG,'close_reopen_open',['FIN','text'],[OLD,'text'],[today,'date'],['늦은 대사','text']); chk(r.code==='PT403','직원은 다시 열기 실행 불가',r.err||'');
r=await call(A,'close_reopen_open',['FIN','text'],[CUR,'text'],[today,'date'],['x','text']); chk(!!r.err&&r.err.includes('아직 마감일이 지나지 않아'),'열려 있는 달은 다시 열 수 없음',r.err||'');
r=await call(A,'close_reopen_open',['FIN','text'],[OLD,'text'],[today,'date'],['  ','text']); chk(!!r.err&&r.err.includes('사유'),'사유 없이 다시 열 수 없음',r.err||'');
r=await call(A,'close_reopen_open',['FIN','text'],[OLD,'text'],['2020-01-01','date'],['x','text']); chk(!!r.err&&r.err.includes('오늘 이후'),'지난 날짜를 기한으로 할 수 없음',r.err||'');
r=await call(A,'close_reopen_open',['SALES','text'],[OLD,'text'],[today,'date'],['x','text']); chk(!!r.err&&r.err.includes('알 수 없는 마감 종류'),'등록되지 않은 마감 종류 거절',r.err||'');
r=await call(A,'close_reopen_open',['FIN','text'],[OLD,'text'],[today,'date'],['12월 통장 대사 누락분','text']); const RID=r.rows&&r.rows[0].x.reopen_id;
chk(!r.err&&!!RID&&await val(`select public.close_state('FIN','${OLD}') x`)==='reopened','관리자: 재무마감 다시 열기 성공 → 상태 「다시 열림」',r.err);
r=await call(A,'close_reopen_open',['FIN','text'],[OLD,'text'],[today,'date'],['x','text']); chk(!!r.err&&r.err.includes('이미 다시 열려'),'이미 열린 마감은 다시 열 수 없음',r.err||'');
r=await tx(MG,[{t:'u',k:'S06',id:'FIX-1',ch:{amount:900}}]);
chk(!r.err&&await val("select count(*)::int from close_log where via='reopen' and row_id='FIX-1' and user_name='이철수'")===1,'다시 열린 기간: 직원 저장 성공, 기록(경로 = 다시 열기)',r.err);
r=await tx(MG,[{t:'u',k:'S04',id:'REV-1',ch:{tax_invoice_amt:1500}}]); chk(r.code==='PT423','재무마감을 열어도 세금계산서 마감은 잠긴 채(종류별 독립)',r.err||'');
chk(await val(`select public.close_state_at('FIN','${OLD}',(public.close_today()+1)) x`)==='locked','기한 다음 날에는 다시 잠김');
chk(await val(`select public.close_state('FIN','${OLD2}') x`)==='locked','다른 달은 열리지 않음');
r=await call(MG,'close_info',[[OLD,CUR],'text[]']);
{ const x=r.rows&&r.rows[0].x; chk(!r.err&&x&&x.today===today&&x.rules.TAX===2&&x.rules.FIN===7&&x.reopens.length===1&&x.items.length===4&&x.items.find(i=>i.kind==='FIN'&&i.ym===OLD).state==='reopened'&&x.items.find(i=>i.kind==='TAX'&&i.ym===OLD).state==='locked'&&x.items.find(i=>i.kind==='FIN'&&i.ym===CUR).state==='open','마감 현황 조회(자금 직원): 오늘 · 기준 · 다시 열기 목록 · 달별 상태',r.err||JSON.stringify(x));
  chk(x&&C.clState(x,'FIN',OLD)==='reopened'&&C.clState(x,'TAX',OLD)==='locked'&&C.clState(x,'FIN',CUR)==='open'&&C.clState(x,'FIN',OLD2)==='locked','화면의 상태 판정(clState) = DB 의 상태'); }
r=await call(SA,'close_info',[[OLD],'text[]']); chk(!r.err&&r.rows[0].x===null,'자금 · 대시보드 권한이 없는 역할(영업)에는 마감 현황을 돌려주지 않음');
r=await call(null,'close_info',[[OLD],'text[]']); chk(!!r.err,'로그인하지 않은 호출은 거절',r.err||'');
r=await call(MG,'close_reopen_close',[RID,'bigint']); chk(r.code==='PT403','직원은 「지금 닫기」 실행 불가');
r=await call(A,'close_reopen_close',[RID,'bigint']); chk(!r.err&&await val(`select public.close_state('FIN','${OLD}') x`)==='locked','관리자: 「지금 닫기」 → 다시 잠김',r.err);
r=await tx(MG,[{t:'u',k:'S06',id:'FIX-1',ch:{amount:950}}]); chk(r.code==='PT423','닫은 뒤 직원 저장 거절',r.err||'');
r=await call(A,'close_reopen_close',[RID,'bigint']); chk(r.code==='PT404','이미 닫은 건을 다시 닫으면 거절');
chk(await val("select count(*)::int from close_log where via='rule' and action in ('다시 열기','닫기')")===2,'다시 열기 · 닫기도 기록됨');

// ── 6. 마감 기준 저장(AT-CL-09) ──
r=await call(MG,'close_rule_save',[2,'int'],[7,'int'],['2026-12','text']); chk(r.code==='PT403','직원은 마감 기준 변경 불가');
r=await call(A,'close_rule_save',[8,'int'],[7,'int'],['2026-12','text']); chk(!!r.err&&r.err.includes('늦을 수 없습니다'),'세금계산서 마감일이 재무마감일보다 늦으면 거절',r.err||'');
r=await call(A,'close_rule_save',[2,'int'],[21,'int'],['2026-12','text']); chk(!!r.err&&r.err.includes('-15 ~ 20'),'범위를 벗어난 기준일 거절',r.err||'');
r=await call(A,'close_rule_save',[2,'int'],[7,'int'],['2026-1','text']); chk(!!r.err&&r.err.includes('적용 시작 월'),'형식이 틀린 적용 시작 월 거절',r.err||'');
r=await call(A,'close_rule_save',[3,'int'],[10,'int'],[OLD,'text']);
chk(!r.err&&String(await val(`select public.close_deadline('FIN','2026-12')::text x`))==='2027-01-10'&&await val("select setting_value from app_setting where setting_key='close.start_ym'")===OLD&&await val("select count(*)::int from close_log where action='기준 변경' and detail like '%close.fin_offset=7%→%close.fin_offset=10%'")===1,'관리자: 기준 저장 → 마감일 즉시 반영, 변경 전후 기록',r.err);
r=await sqlAs(MG,"update app_setting set setting_value='99' where setting_key='close.fin_offset'"); chk(!!r.err||r.n===0,'직원은 설정 표를 직접 고쳐 기준을 바꾸지 못함',r.err||'');

// ── 7. 완료 보고(AT-CL-08) ──
r=await call(SA,'close_done_report',['FIN','text'],[CUR,'text']); chk(r.code==='PT403','자금 수정 권한이 없는 역할은 완료 보고 불가');
r=await call(MG,'close_done_report',['FIN','text'],[C.clNextYm(CUR,1),'text']); chk(!!r.err&&r.err.includes('아직 시작하지 않은 달'),'다음 달은 완료 보고 불가',r.err||'');
r=await call(MG,'close_done_report',['FIN','text'],[OLD2,'text']); chk(!!r.err&&r.err.includes('적용 시작 월'),'적용 시작 월 이전은 완료 보고 불가',r.err||'');
r=await call(MG,'close_done_report',['TAX','text'],[CUR,'text']); chk(!r.err&&r.rows[0].x.late_days===0&&await val(`select done_name from close_done where kind='TAX' and ym='${CUR}'`)==='이철수','직원: 열린 달의 완료 보고 → 기한 내(0일), 보고자 기록',r.err);
r=await call(MG,'close_done_report',['TAX','text'],[CUR,'text']); chk(r.code==='PT409','같은 마감을 두 번 보고하면 거절');
r=await call(A,'close_done_report',['TAX','text'],[OLD,'text']);
{ const late=await val(`select (public.close_today() - public.close_deadline('TAX','${OLD}'))::int x`); chk(!r.err&&r.rows[0].x.late_days===late&&late>0,'마감일이 지난 달의 완료 보고 → 지난 일수 기록('+late+'일)',r.err); }
r=await call(A,'close_done_report',['FIN','text'],[OLD,'text']);
r=await call(MG,'close_info',[[OLD],'text[]']); chk(!r.err&&JSON.stringify(r.rows[0].x.done_yms)===JSON.stringify([OLD])&&r.rows[0].x.items[0].done.late_days>0,'두 마감을 모두 보고한 달이 완료 목록에 표시',r.err||JSON.stringify(r.rows&&r.rows[0].x.done_yms));
{ const x=r.rows[0].x; chk(C.clTargetYm(x)===C.clNextYm(OLD,1),'마감 현황의 대상 월 = 완료되지 않은 가장 이른 달',C.clTargetYm(x)); }
r=await tx(MG,[{t:'u',k:'S06',id:'FIX-1',ch:{amount:960}}]); chk(r.code==='PT423','완료 보고와 잠금은 별개 — 보고 뒤에도 잠긴 달은 잠김');
r=await call(MG,'close_done_cancel',['TAX','text'],[OLD,'text']); chk(r.code==='PT403','직원은 완료 보고 취소 불가');
r=await call(A,'close_done_cancel',['TAX','text'],[OLD,'text']); chk(!r.err&&await val(`select count(*)::int from close_done where ym='${OLD}'`)===1,'관리자: 완료 보고 취소',r.err);
r=await call(A,'close_done_cancel',['TAX','text'],[OLD,'text']); chk(r.code==='PT404','없는 보고를 취소하면 거절');

// ── 8. 검사를 건너뛰는 경우 ──
await db.exec("update app_setting set setting_value='sheet' where setting_key='fin_source'");
r=await sqlAs(MG,`insert into fin_bank_txn(txn_id,txn_date) values ('T-9','${OLD}-26 09:00:00')`); chk(!r.err,'전환 전(이전 도구가 표를 채우는 동안)에는 잠금 검사를 하지 않음',r.err);
await db.exec("update app_setting set setting_value='db' where setting_key='fin_source'");
{ const before=await val('select count(*)::int from close_log');
  await db.exec(`select set_config('app.restoring','1',false); delete from fin_bank_txn where txn_id='T-9'; select set_config('app.restoring','',false);`);
  chk(await val("select count(*)::int from fin_bank_txn where txn_id='T-9'")===0&&await val('select count(*)::int from close_log')===before,'복원(서버 내부 작업)은 잠금 검사 없이 통과, 기록 없음'); }
// 백업 → 복원 왕복(마감 표 3개)
{ const d={}; for(const t of ['close_done','close_reopen','close_log']) d[t]=await val(`select public.app_backup_read('${t}') x`);
  const cnt=async()=>JSON.stringify(await n("select (select count(*)::int from close_done) a, (select count(*)::int from close_reopen) b, (select count(*)::int from close_log) c")); const c0=await cnt();
  await db.exec("delete from close_log where log_id > 0; delete from close_done where ym <> ''; delete from close_reopen where reopen_id > 0;");
  let e=''; try{ await db.query('select public.app_restore_tables($1::jsonb)',[JSON.stringify(d)]); }catch(x){ e=x.message; }
  chk(!e&&await cnt()===c0,'마감 표 3개의 백업 → 복원 후 행 수 일치',e||await cnt()+' / '+c0); }

console.log(fail?`\n${fail} FAILED (${pass} ok)`:`\nALL OK (${pass})`); process.exit(fail?1:0);
