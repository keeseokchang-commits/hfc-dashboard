// tests/db_fin_cutover.mjs — 자금 데이터 전환(db/011) 시험(Phase 4 설계서 §4.5·§5.2·§6.4, AT-FM-03, AT-FD-02·05·06·08). 실제 PostgreSQL 엔진(@electric-sql/pglite)에서 db/*.sql 을 그대로 실행한다.
// 화면의 저장 함수(js/db.js dbFinDiff · dbFinSetRows)가 만든 작업 목록을 그대로 fin_tx 에 넣어, 화면과 DB 를 이어서 본다.
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'; import { createRequire } from 'module';
const require=createRequire(import.meta.url);
const S=require('../js/schema.js'); const M=require('./_migrate/migrate-fin.js'), F=require('./_fin_fixture.js');
Object.assign(globalThis,{R:S.R,HEADERS:S.HEADERS,FIN_DB:S.FIN_DB,FIN_SET_DB:S.FIN_SET_DB,HR_CODE_DB:S.HR_CODE_DB,S10_HR_SETTING_CAT:S.S10_HR_SETTING_CAT,CALC_SETTING_KEYS:S.CALC_SETTING_KEYS,HR_SETTING_KEYS:S.HR_SETTING_KEYS,SALES_TABS:S.SALES_TABS});   // 화면에서는 js/schema.js 가 먼저 읽힌다
const D=require('../js/db.js');
const db=new PGlite(); let fail=0, pass=0; const chk=(c,m,x)=>{ console.log((c?'ok   ':'FAIL ')+m+(c||x===undefined?'':' — '+x)); c?pass++:fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const DIR=new URL('../db/',import.meta.url).pathname; const run=f=>db.exec(fs.readFileSync(DIR+f,'utf8'));
const A='00000000-0000-0000-0000-00000000000a',SA='00000000-0000-0000-0000-00000000000b',H='00000000-0000-0000-0000-00000000000c',MG='00000000-0000-0000-0000-00000000000d',MG2='00000000-0000-0000-0000-00000000000e';
const sql11=fs.readFileSync(DIR+'011_fin_cutover.sql','utf8');

// ── 0. SQL 글자 검사 ──
{ const sql=sql11.replace(/--[^\n]*/g,''); const bad=[];
  for(const m of sql.matchAll(/\b(delete\s+from|update)\s+public\.[a-z_]+[^;]*;/gi)){ if(!/\bwhere\b/i.test(m[0])) bad.push(m[0].replace(/\s+/g,' ').slice(0,60)); }
  chk(bad.length===0,'db/011 의 모든 delete · update 구문에 조건(where)이 있음(실제 Supabase 는 조건 없는 구문을 거절)',bad.join(' | '));
  chk(!/\bto\s+(anon|public)\b(?!\.)/i.test(sql),'db/011 은 로그인하지 않은 호출(anon)에 권한을 주지 않음'); }

await run('001_auth_permission.sql');
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal'),('${SA}','hong01@hfc.internal'),('${H}','kim02@hfc.internal'),('${MG}','lee03@hfc.internal'),('${MG2}','park05@hfc.internal');`);
for(const f of ['002_first_admin.sql','003_perms_screen.sql','004_backup.sql','006_sales.sql','007_sales_cutover.sql','008_hr.sql','009_hr_cutover.sql','010_fin.sql']) await run(f);
{ let e=''; const d2=new PGlite(); try{ await d2.exec(sql11); }catch(x){ e=x.message; } chk(/010_fin\.sql/.test(e)||/does not exist/.test(e),'db/010 을 실행하지 않은 DB 에서는 db/011 이 멈춤',e); }
await run('011_fin_cutover.sql'); await run('011_fin_cutover.sql');   // 두 번 실행해도 같은 결과
await db.exec(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active) values ('${SA}','hong01','홍길동','SALES',false,true),('${H}','kim02','김영희','HR',false,true),('${MG}','lee03','이철수','MGMT',false,true),('${MG2}','park05','박지원','MGMT',false,true);`);
const n=async q=>(await db.query(q)).rows;
const as=async(role,uid,q,params)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid||''}',false); set role ${role};`); try{ const r=await db.query(q,params); return {rows:r.rows,n:r.affectedRows}; }catch(e){ return {err:e.message,code:e.code}; } finally{ await db.exec('reset role;'); } };
const call=(uid,fn,...a)=>as(uid?'authenticated':'anon',uid,`select ${fn}(${a.map((x,i)=>'$'+(i+1)+'::'+x[1]).join(',')}) x`,a.map(x=>x[1]==='jsonb'&&x[0]!==null?JSON.stringify(x[0]):x[0]));
const tx=(uid,ops)=>call(uid,'fin_tx',[ops,'jsonb']);
const val=async q=>{ const r=await n(q); return r.length?Object.values(r[0])[0]:undefined; };
chk(await val("select count(*)::int from app_setting where setting_key='fin_cutover_last'")===1,'전환 기록 칸(fin_cutover_last) 준비, 두 번 실행해도 한 줄');

// ── 1. 이전(4-A 와 같은 순서) ──
const d=F.make(); const checked={}; M.FM_KEYS.forEach(k=>{ checked[k]=k==='SET'?M.fmSetCheck(d.S10):M.fmCheck(k,d[k]); });
const sheet={}; M.FM_KEYS.forEach(k=>{ sheet[k]=checked[k].rows; });
const migrate=async()=>{ let r=await call(A,'fin_migrate_begin'); if(r.err) return r; const counts={};
  for(const k of M.FM_KEYS){ const rows=M.fmPayload(k,sheet[k]); counts[k]=rows.length; r=await call(A,'fin_migrate_put',[k,'text'],[rows,'jsonb']); if(r.err) return r; }
  return call(A,'fin_migrate_end',[counts,'jsonb']); };
const readDb=async()=>{ const o={}; for(const k of M.FM_KEYS) o[k]=(await as('authenticated',A,`select * from ${M.fmTable(k)}`)).rows.map(x=>{ Object.keys(x).forEach(c=>{ if(c!=='touched_at'&&x[c] instanceof Date) x[c]=x[c].toISOString().slice(0,10); else if(typeof x[c]==='bigint') x[c]=Number(x[c]); }); return x; }); return o; };
const setCmp=async(o)=>db.query("update app_setting set setting_value=$1 where setting_key='fin_compare_last'",[JSON.stringify(o)]);
const cmpNow=async(ok=true)=>{ const cur=await readDb(), c=M.fmCompare(sheet,cur); const tabs={}; M.FM_KEYS.forEach(k=>{ tabs[k]={sheetN:c.tabs[k].sheetN,dbN:c.tabs[k].dbN,diffN:c.tabs[k].diffN}; }); await setCmp({at:new Date(Date.now()+1000).toISOString(),by:'대표',ok:ok&&c.ok,tabs}); return c; };

// ── 2. 전환 확정의 조건 ──
let r=await tx(MG,[{t:'u',k:'S06',id:'FIX-2026-001',ch:{memo:'x'}}]); chk(!!r.err&&r.err.includes('전환이 확정되지 않았습니다'),'전환 전: 묶음 저장 거절');
r=await call(MG,'fin_cutover',[true,'bool']); chk(!!r.err&&r.err.includes('관리자만'),'전환 확정: 경영지원 직원 호출 거절');
r=await call('', 'fin_cutover',[true,'bool']); chk(!!r.err,'전환 확정: 로그인 없는 호출 거절');
r=await call(A,'fin_cutover',[true,'bool']); chk(!!r.err&&r.err.includes('이전을 실행한 기록이 없습니다'),'전환 확정: 이전 기록이 없으면 거절',r.err);
r=await migrate(); chk(!r.err,'이전 실행',r.err);
r=await call(A,'fin_cutover',[true,'bool']); chk(!!r.err&&r.err.includes('대조'),'전환 확정: 대조 기록이 없으면 거절',r.err);
await cmpNow(false); r=await call(A,'fin_cutover',[true,'bool']); chk(!!r.err&&r.err.includes('전부 일치가 아닙니다'),'전환 확정: 대조가 전부 일치가 아니면 거절');
{ const c=await cmpNow(); chk(c.ok,'대조 3단계 전부 일치(시험 자료)'); }
await db.exec("insert into fin_fixed_cost(fixed_id,year_month,category,amount) values('FIX-2026-777','2026-12','대조 뒤 추가',1)");
r=await call(A,'fin_cutover',[true,'bool']); chk(!!r.err&&r.err.includes('DB 의 내용이 바뀌었습니다'),'전환 확정: 대조한 뒤 DB 의 행 수가 바뀌면 거절');
await db.exec("delete from fin_fixed_cost where fixed_id='FIX-2026-777'");
r=await call(A,'fin_cutover',[true,'bool']); chk(!r.err&&r.rows[0].x.on===true&&r.rows[0].x.by==='대표','전환 확정(관리자): 실행 일시 · 실행자 반환',r.err);
chk(await val("select setting_value from app_setting where setting_key='fin_source'")==='db','전환 상태 = db');
{ const sc=await n("select screen_code c, data_source s from app_screen order by 1"); const fin=['cashflow','fixed','payout','vat','report','input','change','dash'];
  chk(fin.every(c=>sc.find(x=>x.c===c).s==='db'),'화면 8개(자금 7개 + 대시보드)의 자료 위치 = db');
  chk(sc.filter(x=>!fin.includes(x.c)&&x.s==='db').length===sc.filter(x=>x.s==='db').length-8&&sc.find(x=>x.c==='stf_intake').s==='sheet','그 밖의 화면은 바뀌지 않음(이력서 등록은 sheet 유지)'); }
chk(await val("select count(*)::int from app_audit_log where action='자금 데이터 전환 확정'")===1,'전환 확정이 관리 기록에 남음');
r=await call(A,'fin_cutover',[true,'bool']); chk(!!r.err&&r.err.includes('이미 전환이 확정'),'전환 확정을 다시 실행하면 거절');
r=await call(A,'fin_migrate_begin'); chk(!!r.err,'AT-FM-03 전환 확정 뒤 「이전 실행」 거절',r.err);

// ── 3. 묶음 저장: 화면이 만드는 작업 목록 그대로 ──
// 화면과 같은 순서: 표 읽기 → 보관 → 「시트 전체」와 비교 → fin_tx
const readAs=async(uid,k)=>(await as('authenticated',uid,`select * from ${M.fmTable(k)}`)).rows.map(x=>{ Object.keys(x).forEach(c=>{ if(c==='touched_at'){ x[c]=x[c] instanceof Date?x[c].toISOString():x[c]; } else if(x[c] instanceof Date) x[c]=x[c].toISOString().slice(0,10); else if(typeof x[c]==='bigint') x[c]=Number(x[c]); }); return x; });
const tOf=async(k,id)=>{ const pk=k==='SET'?'sid':S.FIN_DB[k].pk; return (await db.query(`select to_jsonb(touched_at) #>> '{}' v from ${M.fmTable(k)} where ${pk}=$1`,[id])).rows[0].v; };
// pglite 는 timestamptz 를 Date 로 돌려주어 마이크로초가 잘린다 — 실제 Supabase(REST)는 글자로 돌려준다. 보관 값의 최종 변경 일시를 DB 의 글자로 맞춘다.
const snapOf=async(uid,k)=>{ const rows=await readAs(uid,k); for(const x of rows) x.touched_at=await tOf(k,x[k==='SET'?'sid':S.FIN_DB[k].pk]); return {rows,snap:D.dbFinRemember(k,rows)}; };
const sheetOf=(k,rows)=>D.dbFinToSheet(k,rows);
const H6=S.HEADERS.S06, i6=h=>H6.indexOf(h);
{ const {rows,snap}=await snapOf(MG,'S06'); const v=sheetOf('S06',rows);
  const same=D.dbFinDiff('S06',v,snap,true); chk(same.ops.length===0,'읽은 내용을 그대로 저장하면 작업 0건(변경된 행만 기록)',JSON.stringify(same.ops).slice(0,200));
  const v2=v.map(x=>x.slice()); const row=v2.find(x=>x[0]==='FIX-2026-002'); row[i6('amount')]='1,234,567'; row[i6('memo')]='금액 수정';
  v2.push(H6.map(h=>h==='fixed_id'?'FIX-2026-050':h==='year_month'?'2026-12':h==='category'?'새 항목':h==='amount'?50000:''));
  const del=v2.findIndex(x=>x[0]==='FIX-2026-004'); const delRow=v2.splice(del,1)[0];
  const df=D.dbFinDiff('S06',v2,snap,true);
  chk(df.ops.length===3&&df.ops.filter(o=>o.t==='a').length===1&&df.ops.filter(o=>o.t==='u').length===1&&df.ops.filter(o=>o.t==='d').length===1,'행 1건 수정 · 1건 추가 · 1건 삭제 → 작업 3건',JSON.stringify(df.ops).slice(0,300));
  const u=df.ops.find(o=>o.t==='u'); chk(u.id==='FIX-2026-002'&&Object.keys(u.ch).sort().join()==='amount,memo'&&u.ch.amount===1234567&&!!u.base,'수정 작업: 바뀐 열만(쉼표 든 금액은 숫자로), 읽은 시점 포함',JSON.stringify(u));
  const before=await val("select touched_at from fin_fixed_cost where fixed_id='FIX-2026-001'");
  r=await tx(MG,df.ops); chk(!r.err&&r.rows[0].x.length===3&&r.rows[0].x.every((x,i)=>df.ops[i].t==='d'?x.t===null:!!x.t),'경영지원: 묶음 저장 성공, 작업 순서대로 최종 변경 일시 반환',r.err);
  chk(await val("select amount::int from fin_fixed_cost where fixed_id='FIX-2026-002'")===1234567&&await val("select count(*)::int from fin_fixed_cost where fixed_id='FIX-2026-050'")===1&&await val("select count(*)::int from fin_fixed_cost where fixed_id='"+delRow[0]+"'")===0,'DB 에 수정 · 추가 · 삭제 반영');
  chk(String(await val("select touched_at from fin_fixed_cost where fixed_id='FIX-2026-001'"))===String(before),'바뀌지 않은 행은 건드리지 않음(최종 변경 일시 그대로)');
  chk(await val("select touched_by from fin_fixed_cost where fixed_id='FIX-2026-002'")==='이철수','수정한 행의 변경자 = 저장한 사용자');
}
// 동시 수정(AT-FD-05)
{ const a=await snapOf(MG,'S06'), b=await snapOf(MG2,'S06'); const va=sheetOf('S06',a.rows), vb=sheetOf('S06',b.rows);
  va.find(x=>x[0]==='FIX-2026-001')[i6('memo')]='가 먼저'; vb.find(x=>x[0]==='FIX-2026-001')[i6('memo')]='나 나중'; const vc=sheetOf('S06',b.rows); vc.find(x=>x[0]==='FIX-2026-003')[i6('memo')]='다른 행';
  r=await tx(MG,D.dbFinDiff('S06',va,a.snap,true).ops); chk(!r.err,'동시 수정: 먼저 저장한 사용자는 성공',r.err);
  r=await tx(MG2,D.dbFinDiff('S06',vb,b.snap,true).ops); chk(!!r.err&&r.code==='PT409','AT-FD-05 같은 행을 나중에 저장한 사용자는 거절(PT409)',r.err);
  chk(await val("select memo from fin_fixed_cost where fixed_id='FIX-2026-001'")==='가 먼저','거절된 저장은 DB 에 반영되지 않음');
  r=await tx(MG2,D.dbFinDiff('S06',vc,b.snap,true).ops); chk(!r.err,'AT-FD-05 서로 다른 행의 수정은 둘 다 저장',r.err);
  const s1=await snapOf(MG,'S06'), s2=await snapOf(MG2,'S06'); const add=id=>{ const v=sheetOf('S06',s1.rows); v.push(H6.map(h=>h==='fixed_id'?id:h==='year_month'?'2026-12':h==='amount'?1:'')); return v; };
  r=await tx(MG,D.dbFinDiff('S06',add('FIX-2026-060'),s1.snap,true).ops); const r2=await tx(MG2,D.dbFinDiff('S06',add('FIX-2026-060'),s2.snap,true).ops);
  chk(!r.err&&!!r2.err&&r2.code==='PT409'&&await val("select count(*)::int from fin_fixed_cost where fixed_id='FIX-2026-060'")===1,'AT-FD-05 두 사용자가 같은 번호로 동시에 등록하면 나중 등록은 거절(같은 번호가 두 건 생기지 않음)',r2.err);
  r=await tx(MG2,[{t:'d',k:'S06',id:'FIX-2026-003',base:'2020-01-01T00:00:00+00:00'}]); chk(!!r.err&&r.code==='PT409','읽은 시점이 다른 삭제는 거절');
  r=await tx(MG2,[{t:'u',k:'S06',id:'FIX-없음',ch:{memo:'x'},base:'2020-01-01T00:00:00+00:00'}]); chk(!!r.err&&r.code==='PT409','다른 사용자가 지운 행의 수정은 거절(동시 수정으로 안내)');
}
// 묶음 저장: 전부 성공 또는 전부 취소(AT-FD-06)
{ const before=await val("select memo from fin_revenue where revenue_id='REV-2026-002'");
  r=await tx(MG,[{t:'u',k:'S04',id:'REV-2026-002',ch:{memo:'묶음 1'}},{t:'u',k:'S05',id:'COST-2026-001',ch:{memo:'묶음 2'}},{t:'a',k:'S06',row:{fixed_id:'FIX-2026-061',year_month:'2026-13'}}]);
  chk(!!r.err&&String(await val("select memo from fin_revenue where revenue_id='REV-2026-002'")??'')===String(before??'')&&await val("select count(*)::int from fin_cost where memo='묶음 2'")===0,'AT-FD-06 세 번째 작업이 실패하면 앞의 두 작업도 취소',r.err);
  r=await tx(MG,[{t:'u',k:'S04',id:'REV-2026-002',ch:{memo:'묶음 1'}},{t:'u',k:'S05',id:'COST-2026-001',ch:{memo:'묶음 2'}}]);
  chk(!r.err&&await val("select memo from fin_revenue where revenue_id='REV-2026-002'")==='묶음 1'&&await val("select memo from fin_cost where cost_id='COST-2026-001'")==='묶음 2','여러 표의 저장이 한 번에 반영',r.err);
  r=await tx(MG,[{t:'u',k:'S04',id:'REV-2026-002',ch:{memo:'',cash_recv_amt:''}}]); chk(!r.err&&await val("select memo is null and cash_recv_amt is null from fin_revenue where revenue_id='REV-2026-002'")===true,'빈 글자는 빈 값(null)으로 저장',r.err);
  r=await tx(MG,[{t:'u',k:'S04',id:'REV-2026-002',ch:{touched_by:'가짜',memo:'a'}}]); chk(!r.err&&await val("select touched_by from fin_revenue where revenue_id='REV-2026-002'")==='이철수','변경자는 화면이 보낸 값이 아니라 DB 가 기록',r.err);
  r=await tx(MG,[{t:'u',k:'S04',id:'REV-2026-002',ch:{없는열:'x'}}]); chk(!!r.err&&r.err.includes('없는 열'),'표에 없는 열은 거절');
  r=await tx(MG,[{t:'x',k:'S04'}]); chk(!!r.err,'알 수 없는 작업은 거절'); r=await tx(MG,[{t:'a',k:'S99',row:{}}]); chk(!!r.err&&r.err.includes('알 수 없는 표'),'알 수 없는 표는 거절');
  r=await tx(MG,[{t:'a',k:'S04',row:{project_id:'P'}}]); chk(!!r.err&&r.err.includes('번호가 없는'),'번호가 없는 행의 추가는 거절');
}
// 완료 행의 삭제 거절(설계서 §4.5, AT-FD-02)
{ const rev=await n("select revenue_id id, invoice_date is not null inv, is_received r, matched_txn_id m from fin_revenue order by 1");
  const done=rev.find(x=>x.inv||x.r==='Y'||x.m), open=rev.find(x=>!x.inv&&x.r!=='Y'&&!x.m);
  r=await tx(MG,[{t:'d',k:'S04',id:done.id}]); chk(!!r.err&&r.code==='PT422'&&r.err.includes('삭제할 수 없습니다'),'AT-FD-02 발행 · 입금 · 대사가 끝난 매출 행의 삭제 거절(PT422)',r.err);
  r=await tx(A,[{t:'d',k:'S04',id:done.id}]); chk(!!r.err&&r.code==='PT422','완료 행의 삭제는 관리자도 거절');
  r=await tx(MG,[{t:'d',k:'S04',id:open.id}]); chk(!r.err,'미발행 매출 행은 삭제',r.err);
  const fx=await val("select fixed_id from fin_fixed_cost where pay_actual_date is not null or matched_txn_id is not null limit 1");
  r=await tx(MG,[{t:'d',k:'S06',id:fx}]); chk(!!r.err&&r.code==='PT422','지급완료 · 대사된 고정비 행의 삭제 거절');
  r=await tx(MG,[{t:'u',k:'S06',id:fx,ch:{pay_actual_date:'',matched_txn_id:''}},{t:'d',k:'S06',id:fx}]); chk(!r.err,'지급 해제(수정) 뒤에는 삭제 — 해제와 삭제를 한 번에 보내도 처리',r.err);
  const po=await val("select payout_id from fin_payout where pay_actual_date is not null limit 1");
  r=await tx(MG,[{t:'d',k:'S15',id:po}]); chk(!!r.err&&r.code==='PT422','지급완료된 지급 스케줄 행의 삭제 거절');
  const cs=await val("select cost_id from fin_cost where invoice_date is not null or pay_actual_date is not null or matched_txn_id is not null limit 1");
  r=await tx(MG,[{t:'d',k:'S05',id:cs}]); chk(!!r.err&&r.code==='PT422','수취 · 지급 · 대사가 끝난 매입 행의 삭제 거절');
}
// 계산 결과 표(추정 자금수지 · 정합도): 읽은 시점 없이 마지막 계산으로 맞춘다
{ const {rows,snap}=await snapOf(MG,'S02'); const v=sheetOf('S02',rows); v[1][S.HEADERS.S02.indexOf('est_balance')]='999'; v.push(S.HEADERS.S02.map(h=>h==='year_month'?'2027-12':h==='est_balance'?1:''));
  const df=D.dbFinDiff('S02',v,snap,false); chk(df.ops.every(o=>!('base' in o)),'계산 결과 표의 작업에는 읽은 시점을 붙이지 않음');
  r=await tx(MG,df.ops); chk(!r.err&&await val("select count(*)::int from fin_cash_est where year_month='2027-12'")===1,'추정 자금수지 저장',r.err); }

// ── 4. 설정(fin_setting): 설정 시트 전체 → 줄 단위 저장 ──
{ const {rows,snap}=await snapOf(A,'SET'); const s10=D.dbFinSetToSheet(rows);
  const same=D.dbFinDiff('SET',D.dbFinSetRows(s10,snap),snap,true); chk(same.ops.length===0,'설정을 읽은 그대로 저장하면 작업 0건',JSON.stringify(same.ops).slice(0,200));
  const H=S.HEADERS.S10, mk=o=>H.map(h=>o[h]??'');
  // 월마감 리포트: 기준 잔액 한 줄을 끝에 더한다 — 다른 줄은 건드리지 않는다(경영지원 권한으로 저장되어야 한다)
  const v1=s10.concat([mk({setting_key:'base_balance',setting_value:'12345',category:'report_balance',description:'기준 잔액',updated_at:'2026-12-30'})]);
  const d1=D.dbFinDiff('SET',D.dbFinSetRows(v1,snap),snap,true); chk(d1.ops.length===1&&d1.ops[0].t==='a'&&d1.ops[0].row.sid==='report_balance/base_balance'&&d1.ops[0].row.sort===rows.length+1,'끝에 한 줄을 더하는 저장 → 추가 1건(다른 줄의 순서는 그대로)',JSON.stringify(d1.ops).slice(0,300));
  r=await tx(MG,d1.ops); chk(!r.err,'경영지원: 월마감 기준 값(분류 report…) 등록',r.err);
  // 인력 코드 · 계산 설정 · 인력 설정값 줄은 fin_setting 으로 가지 않는다
  const v2=s10.concat([mk({setting_key:'개발',category:'role',code_id:'RL-001'}),mk({setting_key:'mm_mode',setting_value:'x',category:'hr_setting'}),mk({setting_key:'exit_alert_days',setting_value:'7',category:'hr_setting'}),mk({setting_key:'',setting_value:'빈 키'})]);
  chk(D.dbFinSetRows(v2,snap).length===D.dbFinSetRows(s10,snap).length,'인력 코드 · 계산 설정 · 인력 설정값 · 항목 키가 빈 줄은 자금 설정에서 제외');
  // 관리자 전용 줄(코드 이름)을 경영지원이 바꾸면 거절
  const s2=await snapOf(MG,'SET'); const cur=D.dbFinSetToSheet(s2.rows); const code=cur.find(x=>x[H.indexOf('category')]==='txn_type'); const v3=cur.map(x=>x.slice()); v3.find(x=>x===undefined);
  v3[cur.indexOf(code)][H.indexOf('setting_key')===0?1:0]; const v3b=cur.map(x=>x.slice()); v3b[cur.indexOf(code)][H.indexOf('setting_value')]='바꿈';
  const d3=D.dbFinDiff('SET',D.dbFinSetRows(v3b,s2.snap),s2.snap,true);
  r=await tx(MG,d3.ops); chk(d3.ops.length===1&&!!r.err&&(r.code==='PT403'||/row-level security/.test(r.err)),'경영지원: 코드 · 설정값(관리자 전용 줄)의 수정은 거절',r.err);
  r=await tx(A,d3.ops); chk(!r.err,'관리자: 코드 · 설정값 수정',r.err);
  // 같은 분류 · 같은 항목이 두 줄이면 저장하지 않는다
  let e=''; try{ D.dbFinSetRows(cur.concat([cur[1].slice()]),s2.snap); }catch(x){ e=x.message; } chk(e.includes('두 줄'),'같은 분류 · 같은 항목이 두 줄이면 저장 중단',e);
  // 가운데에 줄을 넣으면 뒤쪽 줄의 순서만 바뀐다
  const s3=await snapOf(A,'SET'); const c3=D.dbFinSetToSheet(s3.rows); const v4=[c3[0],c3[1],mk({setting_key:'새키워드',setting_value:'v',category:'keyword'}),...c3.slice(2)];
  const d4=D.dbFinDiff('SET',D.dbFinSetRows(v4,s3.snap),s3.snap,true); chk(d4.ops.filter(o=>o.t==='a').length===1&&d4.ops.filter(o=>o.t==='u').every(o=>Object.keys(o.ch).join()==='sort')&&d4.ops.filter(o=>o.t==='d').length===0,'가운데에 줄을 넣으면: 추가 1건 + 뒤쪽 줄의 순서 변경만');
  r=await tx(A,d4.ops); const after=D.dbFinSetToSheet((await snapOf(A,'SET')).rows).map(x=>x[H.indexOf('category')]+'/'+x[0]); chk(!r.err&&after.join('|')===v4.map(x=>x[H.indexOf('category')]+'/'+x[0]).join('|'),'저장 뒤 다시 읽은 줄 순서 = 화면이 넘긴 순서',r.err);
}

// ── 5. 역할별 저장 권한(AT-FD-02) ──
r=await tx(SA,[{t:'u',k:'S06',id:'FIX-2026-050',ch:{memo:'영업'}}]); chk(!!r.err,'영업 역할: 자금 저장 거절',r.err);
r=await tx(H,[{t:'a',k:'S06',row:{fixed_id:'FIX-2026-990'}}]); chk(!!r.err,'인사 역할: 자금 등록 거절',r.err);
r=await as('anon','',"select fin_tx('[]'::jsonb)"); chk(!!r.err,'로그인 없는 호출: 묶음 저장 거절');
await db.exec("update app_role_perm set perm_level='V' where role_code='MGMT' and group_code='G-FIN'");
r=await tx(MG,[{t:'u',k:'S06',id:'FIX-2026-050',ch:{memo:'보기 권한'}}]); const r5=await tx(MG,[{t:'a',k:'S06',row:{fixed_id:'FIX-2026-991'}}]); const r6=await tx(MG,[{t:'d',k:'S06',id:'FIX-2026-050'}]);
chk(!!r.err&&r.code==='PT403'&&!!r5.err&&!!r6.err&&r6.code==='PT403','AT-FD-02 자금 묶음이 「보기」인 역할: 수정 · 등록 · 삭제 모두 거절',[r.err,r5.err,r6.err].join(' / '));
await db.exec("update app_role_perm set perm_level='E' where role_code='MGMT' and group_code='G-FIN'");

// ── 6. 프로젝트 변경 적용 · 대기 건 완료의 실행 권한(결정 D3, 설계서 §5.3) ──
await db.exec(`insert into sales_pipeline(pipeline_id,opportunity,status,created_at) values('PL-2026-900','전환 시험','수주','2026-12-01');
insert into sales_project(project_id,project_name,pipeline_id,status) values('PRJ-2026-900','전환 시험','PL-2026-900','수주');
insert into sales_followup(pipeline_id,kind,to_status,status,requested_by) values('PL-2026-900','청구 일정 정리','포기','대기','홍길동');`).catch(async e=>{ console.log('  (대기 건 준비 구문 조정) '+e.message); });
{ const fid=await val("select followup_id from sales_followup where pipeline_id='PL-2026-900' limit 1");
  if(fid===undefined){ const cols=(await n("select column_name c from information_schema.columns where table_name='sales_followup' order by ordinal_position")).map(x=>x.c); chk(false,'대기 건 준비',cols.join()); }
  else{
    r=await call(SA,'sales_followup_done',[fid,'int'],['영업이 처리','text']); chk(!!r.err&&r.code==='PT403','대기 건 완료: 영업 역할은 거절',r.err);
    r=await call(MG,'sales_followup_done',[fid,'int'],['일정 정리 완료','text']); chk(!r.err&&r.rows[0].x.done_by==='이철수'&&await val("select status from sales_followup where followup_id="+fid)==='완료','AT-FD-08 대기 건 완료: 자금 「보기 · 수정」 역할이 처리(결정 D3)',r.err);
    r=await call(A,'sales_followup_done',[fid,'int'],['다시','text']); chk(!!r.err&&r.err.includes('이미 완료'),'이미 완료된 대기 건은 다시 처리하지 않음'); } }
r=await call(SA,'sales_change_apply',['PL-2026-900','text'],[null,'jsonb'],[null,'jsonb'],[null,'jsonb'],[[{pl:'PL-2026-900',target:'프로젝트 변경',old:'a',newv:'b',reason:'',source:'CHG-1'}],'jsonb']); chk(!!r.err&&r.code==='PT403','프로젝트 변경 적용: 영업 역할은 거절',r.err);
r=await call(MG,'sales_change_apply',['PL-2026-900','text'],[null,'jsonb'],[null,'jsonb'],[null,'jsonb'],[[{pl:'PL-2026-900',target:'프로젝트 변경',old:'a',newv:'b',reason:'',source:'CHG-1'}],'jsonb']);
chk(!r.err&&r.rows[0].x.history===1,'프로젝트 변경 적용: 자금 「보기 · 수정」 역할이 실행(영업 표에는 정해진 동작만)',r.err);
r=await as('authenticated',MG,"update sales_pipeline set opportunity='직접 수정' where pipeline_id='PL-2026-900'"); chk(!r.err&&r.n===0,'경영지원: 영업 표의 직접 수정은 여전히 불가');

// ── 7. 전환 해제 ──
r=await call(MG,'fin_cutover',[false,'bool']); chk(!!r.err,'전환 해제: 직원 호출 거절');
r=await call(A,'fin_cutover',[false,'bool']); chk(!r.err&&r.rows[0].x.on===false&&await val("select setting_value from app_setting where setting_key='fin_source'")==='sheet'&&await val("select count(*)::int from app_screen where screen_code in ('cashflow','dash') and data_source='sheet'")===2,'전환 해제(관리자): 전환 상태 · 화면 자료 위치 복귀',r.err);
chk(await val("select count(*)::int from fin_fixed_cost")>0,'전환 해제 뒤에도 DB 의 자금 표는 그대로');
r=await tx(MG,[{t:'u',k:'S06',id:'FIX-2026-050',ch:{memo:'x'}}]); chk(!!r.err&&r.err.includes('전환이 확정되지 않았습니다'),'전환 해제 뒤: 묶음 저장 거절');
r=await call(A,'fin_cutover',[false,'bool']); chk(!!r.err&&r.err.includes('확정된 상태가 아닙니다'),'전환 해제를 다시 실행하면 거절');

console.log(fail?`\n${fail} FAILED (${pass} ok)`:`\nALL OK (${pass})`); process.exit(fail?1:0);
