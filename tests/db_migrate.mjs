// tests/db_migrate.mjs — 이전 도구의 계산(js/migrate.js)과 실제 DB 함수(db/006)를 이어서 확인한다(Phase 2 설계서 §6, AT-MG-02·03).
// 시트 값 → 점검(mgCheck) → DB 함수 sales_migrate_load(실제 PostgreSQL 엔진) → DB 가 돌려주는 값 → 대조(mgCompare). 화면 모의(tests/_sb_mock.js)가 아닌 실제 형식 변환으로 「전부 일치」가 나오는지 본다.
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'; import vm from 'vm';
const db=new PGlite(); let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const ROOT=new URL('../',import.meta.url).pathname; const A='00000000-0000-0000-0000-00000000000a';
await db.exec(fs.readFileSync(ROOT+'db/001_auth_permission.sql','utf8')); await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal');`);
for(const f of ['002_first_admin.sql','003_perms_screen.sql','004_backup.sql','006_sales.sql']) await db.exec(fs.readFileSync(ROOT+'db/'+f,'utf8'));
const ctx={console}; vm.createContext(ctx); vm.runInContext(fs.readFileSync(ROOT+'js/schema.js','utf8')+'\n'+fs.readFileSync(ROOT+'tests/_migrate/migrate.js','utf8'),ctx);
const call=(fn,...a)=>{ ctx.__a=a; return vm.runInContext(`JSON.parse(JSON.stringify(${fn}(...__a)))`,ctx); };
const H=k=>vm.runInContext(`HEADERS.${k}`,ctx), ORDER=vm.runInContext('MG_ORDER',ctx), TABS=call('(()=>MG_TABS)');
const asAdmin=async(q,params)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${A}',false); set role authenticated;`); try{ return await db.query(q,params); } finally{ await db.exec('reset role;'); } };
// 시트에서 읽은 모양(글자, 쉼표 포함 금액, 뒤쪽 빈 칸 생략, 빈 줄)
const SHEETS={
  S01:[H('S01'),['PL-2026-001','A사 차세대','A사','A사','100','56,000,000','2026-11-16','2027-03-15','월','수주',"메모, '따옴표' \"큰따옴표\"\n줄바꿈",'2026-10-01','SI'],
       ['PL-2026-002','B사 운영','B사','','30','','','','','기회'],[],['PL-2026-003','C사','C사','','75','1,234,567,890','2027-01-01','2027-12-31','분기','확정','','','SM']],
  S03:[H('S03'),['PRJ-2026-001','A사 차세대','A사','A사','56000000','2026-11-16','2027-03-15','수주','월','PL-2026-001','']],
  S12:[H('S12'),['EST-2026-001','PL-2026-001','인건비','홍길동','특급','SET-01','1','14,000,000','11,000,000','56,000,000','4.00','2026-11-16','2027-03-15','급여형|{"2026-11":7000000}','2026-10-02','2','100','절사','','','','',''],
       ['EST-2026-002','PL-2026-001','경비','출장비','','','','','','500000','','','','','2026-10-02'],['EST-2026-003','PL-2026-003','인건비','김개발','고급','SET-01','0.5','12000000','9500000','18000000','1.5','2027-01-01','2027-02-15'],
       ['EST-2026-004','PL-2026-111','인건비','삭제된 사업기회의 견적','고급','SET-01','1','12000000','9500000','99000000','1','2026-05-01','2026-05-31']],
  S14:[H('S14'),['H-0001','2026-10-01 10:00','PL-2026-001','상태','확정','수주','','pipeline'],['H-0002','2026-09-01 09:00','PL-2025-999','계약금액','13,200,000','56,000,000','증액','pipeline']],
  S11:[H('S11'),['SET-01','기본','특급','14,000,000','11,000,000','','Y','2026-07-22'],['SET-01','기본','고급','12000000','9500000','','Y','2026-07-22']]};
const checked={}; let issues=0; ORDER.forEach(k=>{ checked[k]=call('mgCheck',k,SHEETS[k]); issues+=checked[k].issues.length; });
const ref=call('mgRefs',checked);
chk(issues===0&&ref.issues.length===0&&ref.notes.S14.includes('1건'),'점검: 수정 필요 0건, 변경 이력의 연결 없는 번호 1건은 안내');
chk(ref.excluded.S12.length===1&&ref.excluded.S12[0].id==='EST-2026-004','연결된 사업기회가 없는 견적 1건은 이전 대상에서 제외(v4.3.2)');
const sheet={}; ORDER.forEach(k=>{ sheet[k]=ref.keep[k]||checked[k].rows; });
let r=await asAdmin('select sales_migrate_load($1::jsonb) x',[JSON.stringify(sheet)]);
chk(r.rows[0].x.counts.S01===3&&r.rows[0].x.counts.S12===3&&r.rows[0].x.counts.S14===2&&r.rows[0].x.counts.S11===2&&r.rows[0].x.counts.S03===1,'이전 실행: 표별 행 수');
// DB 가 화면에 돌려주는 모양(JSON)으로 읽는다
const readDb=async()=>{ const o={}; for(const k of ORDER){ const q=await asAdmin(`select coalesce(json_agg(to_jsonb(t)),'[]'::json) x from public.${TABS[k].table} t`); o[k]=q.rows[0].x; } return o; };
let m=call('mgCompare',sheet,await readDb());
chk(m.ok&&m.countOk&&m.cellOk&&m.totalOk,'AT-MG-02 실제 DB 형식 변환 후 대조 3단계 전부 일치'+(m.ok?'':' — '+JSON.stringify(ORDER.flatMap(k=>m.tabs[k].diffs.slice(0,3)))));
chk(m.totals.find(t=>t.name==='사업기회 계약금액 합계').db===56000000+1234567890&&m.totals.find(t=>t.name==='견적 금액 합계').db===74500000,'업무 합계: 계약금액 1,290,567,890 / 견적 금액 74,500,000');
r=await asAdmin('select sales_migrate_load($1::jsonb) x',[JSON.stringify(sheet)]); m=call('mgCompare',sheet,await readDb()); chk(m.ok,'AT-MG-03 이전을 다시 실행해도 전부 일치');
await db.exec("update sales_estimate set buy_price=11000001 where estimate_id='EST-2026-001'; update sales_pipeline set memo='바뀜' where pipeline_id='PL-2026-002'; delete from sales_history where hist_id='H-0002';");
m=call('mgCompare',sheet,await readDb());
chk(!m.ok&&!m.countOk&&!m.cellOk&&!m.totalOk&&m.tabs.S12.diffs[0].col==='buy_price'&&m.tabs.S12.diffs[0].db==='11000001'&&m.tabs.S01.diffs[0].id==='PL-2026-002'&&m.tabs.S14.diffs[0].db==='없음','DB 값을 바꾸면 표·번호·열·양쪽 값으로 표시');
// 백업 대상 누락 방지: public 의 표는 모두 백업 대상 목록에 있어야 한다(목록 표 자신은 제외)
const miss=(await db.query("select tablename t from pg_tables where schemaname='public' and tablename<>'app_backup_table' and tablename not in (select table_name from app_backup_table)")).rows.map(x=>x.t);
chk(miss.length===0,'백업 대상 목록에 빠진 표 없음'+(miss.length?' — '+miss.join(', '):''));
console.log(fail?`\nFAILED ${fail}`:'\nALL OK'); process.exit(fail?1:0);
