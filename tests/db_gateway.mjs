// tests/db_gateway.mjs — 화면이 DB 에서 받는 값이 시트에서 받던 값과 같은지 실제 형식으로 확인한다(Phase 2 설계서 §5.1, AT-MG-05 의 자료 단계, R2).
// 시트 값 → 점검(mgCheck) → 이전(sales_migrate_load, 실제 PostgreSQL 엔진) → API 가 돌려주는 모양(JSON) → 조회 관문(dbToSheet) → toObj.
// 또한 화면이 「읽은 시점」으로 보내는 값(updated_at 글자)으로 저장 함수가 통과하는지 본다(견적은 여러 행 중 가장 늦은 값).
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'; import vm from 'vm';
const db=new PGlite(); let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const ROOT=new URL('../',import.meta.url).pathname; const A='00000000-0000-0000-0000-00000000000a';
await db.exec(fs.readFileSync(ROOT+'db/001_auth_permission.sql','utf8')); await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal');`);
for(const f of ['002_first_admin.sql','003_perms_screen.sql','004_backup.sql','006_sales.sql','007_sales_cutover.sql']) await db.exec(fs.readFileSync(ROOT+'db/'+f,'utf8'));
const ctx={console}; vm.createContext(ctx);
const common=fs.readFileSync(ROOT+'js/common.js','utf8').match(/function toObj\(rows\)[\s\S]*?\n}\n/)[0]+"function num(v){ return parseInt(String(v??'').replace(/,/g,'').trim())||0; }\nfunction numF(v){ return parseFloat(String(v??'').replace(/,/g,'').trim())||0; }";
vm.runInContext(fs.readFileSync(ROOT+'js/schema.js','utf8')+'\n'+common+'\n'+fs.readFileSync(ROOT+'tests/_migrate/migrate.js','utf8')+'\n'+fs.readFileSync(ROOT+'js/db.js','utf8').replace(/^const DBS=.*$/m,'var DBS={p:null};'),ctx);
const ev=c=>vm.runInContext(c,ctx); const call=(fn,...a)=>{ ctx.__a=a; return ev(`JSON.parse(JSON.stringify(${fn}(...__a)))`); };
const H=k=>ev(`HEADERS.${k}`);
const as=async(q,params)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${A}',false); set role authenticated;`); try{ return {rows:(await db.query(q,params)).rows}; }catch(e){ return {err:e.message}; } finally{ await db.exec('reset role;'); } };
// 시트에서 읽은 모양 그대로(쉼표 금액 · 4.00 · 빈 칸 · 짧은 행)
const SHEET={
 S01:[H('S01'),['PL-2026-001','A사 차세대','A사','A사','100','56,000,000','2026-11-16','2027-03-15','익월말','수주',"메모, '따옴표'",'2026-10-01','인력공급'],['PL-2026-002','B사 운영','B사','','30','','','','','기회'],['PL-2026-010','열째','C사','','75','30000000','2027-01-01','2027-03-31','익월말','확정','','2026-10-07','용역턴키']],
 S03:[H('S03'),['PRJ-2026-001','A사 차세대','A사','A사','56000000','2026-11-16','2027-03-15','수주','익월말','PL-2026-001','']],
 S12:[H('S12'),['EST-2026-001','PL-2026-001','인건비','홍길동','특급','SET-01','1','14,000,000','11,000,000','56,000,000','4.00','2026-11-16','2027-03-15','급여형|{"2026-11":7000000}','2026-10-02','2','1000','절사'],['EST-2026-002','PL-2026-001','기타','출장비','','','','','','500000'],['EST-2026-003','PL-2026-001','인건비','김일할','고급','SET-01','1','12000000','9500000','41400000','3.45','2026-12-01','2027-03-15','','2026-10-02']],
 S14:[H('S14'),['H-0001','2026-10-01 10:00','PL-2026-001','계약금액','50000000','56000000','증액','pipeline']],
 S11:[H('S11'),['SET-01','기본','특급','14000000','11000000','','Y','2026-07-22'],['SET-01','기본','고급','12000000','9500000','','Y','2026-07-22'],['SET-01','기본','중급','10000000','8000000','','Y','2026-07-22'],['SET-01','기본','초급','8000000','6500000','','Y','2026-07-22']]};
const data={}; for(const k of Object.keys(SHEET)){ const c=call('mgCheck',k,SHEET[k]); if(c.issues.length) throw new Error(k+' 점검 실패 '+JSON.stringify(c.issues)); data[k]=c.rows; }
let r=await as('select sales_migrate_load($1::jsonb) x',[JSON.stringify(data)]); chk(!r.err,'이전 실행'+(r.err?' — '+r.err:''));
// API 가 돌려주는 모양: 표의 행을 JSON 으로(숫자는 숫자, 날짜는 YYYY-MM-DD, 일시는 ISO 글자, 빈 값은 null)
const api=async t=>(await as(`select coalesce(json_agg(row_to_json(x)),'[]'::json) j from ${t} x`)).rows[0].j;
const TAB={S01:'sales_pipeline',S03:'sales_project',S12:'sales_estimate',S14:'sales_history',S11:'sales_grade_rate'};
const got={}; for(const k of Object.keys(TAB)){ got[k]=call('dbToSheet',k,await api(TAB[k])); }
const types=k=>ev(`SALES_TABS.${k}.types`);
for(const k of Object.keys(TAB)){
  const a=ev('toObj')(SHEET[k]), b=ev('toObj')(got[k]); const pk=ev(`SALES_TABS.${k}.pk`), id=o=>pk.map(h=>o[h]).join('|'); const diffs=[];
  a.forEach(x=>{ const y=b.find(o=>id(o)===id(x)); if(!y){ diffs.push(id(x)+' 없음'); return; }
    H(k).forEach(h=>{ const ty=types(k)[h], sv=x[h]??'', dv=y[h]??'';
      const same=ty==='int'?ev('num')(sv)===ev('num')(dv):ty==='num'?(String(sv).trim()===''?dv==='':ev('numF')(sv)===ev('numF')(dv)):String(sv)===String(dv);
      if(!same) diffs.push(id(x)+' '+h+' 시트「'+sv+'」 DB「'+dv+'」'); }); });
  chk(a.length===b.length&&diffs.length===0,`${k}: 화면이 받는 값이 시트에서 받던 값과 같음(금액 · 수량은 계산 값 기준, 글자 · 날짜는 그대로)`+(diffs.length?' — '+diffs.slice(0,5).join(' / '):''));
}
chk(got.S11.slice(1).map(x=>x[2]).join()==='특급,고급,중급,초급','등급 단가표: 시트의 행 순서대로 표시');
chk(got.S01.slice(1).map(x=>x[0]).join()==='PL-2026-001,PL-2026-002,PL-2026-010','사업기회: 번호 순서로 표시');
const e1=ev('toObj')(got.S12).find(o=>o.estimate_id==='EST-2026-001');
chk(e1.mm==='4'&&e1.unit_price==='14000000'&&e1.memo==='급여형|{"2026-11":7000000}'&&e1.cut_unit==='1000'&&e1.qty==='1','견적: M/M 「4.00」은 「4」로, 금액은 쉼표 없는 숫자 글자로, 메모(JSON) · 절사 설정은 그대로');
chk(ev('toObj')(got.S12).find(o=>o.estimate_id==='EST-2026-003').mm==='3.45'&&ev('toObj')(got.S12).find(o=>o.estimate_id==='EST-2026-002').mm==='','견적: 소수 M/M 유지, 빈 M/M 은 빈 글자');
// 읽은 시점: 화면이 받은 updated_at 글자를 그대로 보내면 저장이 통과한다
const pl=ev('toObj')(got.S01).find(o=>o.pipeline_id==='PL-2026-002');
chk(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?\+00:00$/.test(pl.updated_at),'읽은 시점의 형식: ISO 일시 글자 — '+pl.updated_at);
r=await as('select sales_pipeline_save($1::jsonb,$2,$3::jsonb) x',[JSON.stringify({...call('dbRowFor','S01',pl),memo:'수정'}),pl.updated_at,'[]']);
chk(!r.err&&r.rows[0].x.pipeline_id==='PL-2026-002','사업기회 저장: 화면이 받은 읽은 시점 글자로 통과'+(r.err?' — '+r.err:''));
r=await as('select sales_pipeline_save($1::jsonb,$2,$3::jsonb) x',[JSON.stringify({...call('dbRowFor','S01',pl),memo:'다시'}),pl.updated_at,'[]']);
chk(!!r.err&&r.err.includes('다른 사용자가 먼저 저장했습니다'),'사업기회 저장: 이전 읽은 시점으로 다시 저장하면 거절');
// 견적: 여러 행 중 가장 늦은 updated_at 을 글자 비교로 고른다(화면의 계산과 같은 식). 소수 자릿수가 다른 값이 섞여도 DB 의 최댓값과 같아야 한다
await db.exec(`update sales_estimate set memo=memo where estimate_id='EST-2026-002'`);   // 한 행만 뒤 시각으로
await db.exec(`alter table sales_estimate disable trigger trg_sales_estimate_touch; update sales_estimate set updated_at='2030-01-01 00:00:00.5+00' where estimate_id='EST-2026-001'; update sales_estimate set updated_at='2030-01-01 00:00:00.123456+00' where estimate_id='EST-2026-002'; update sales_estimate set updated_at='2030-01-01 00:00:00+00' where estimate_id='EST-2026-003'; alter table sales_estimate enable trigger trg_sales_estimate_touch;`);
const es=ev('toObj')(call('dbToSheet','S12',await api('sales_estimate'))).filter(o=>o.pipeline_id==='PL-2026-001');
const expected=es.reduce((m,e)=>(e.updated_at&&e.updated_at>m?e.updated_at:m),'');
chk(expected.startsWith('2030-01-01T00:00:00.5'),'견적의 읽은 시점: 소수 자릿수가 다른 일시 글자 중 가장 늦은 값을 고름 — '+es.map(e=>e.updated_at).join(' , '));
r=await as('select sales_estimate_replace($1,$2::jsonb,$3,$4::jsonb) x',['PL-2026-001',JSON.stringify(es.map(e=>call('dbRowFor','S12',{...e,estimate_id:''}))),expected,'[]']);
chk(!r.err&&r.rows[0].x.rows===3,'견적 저장: 화면이 고른 읽은 시점으로 통과'+(r.err?' — '+r.err:''));
r=await as('select sales_estimate_replace($1,$2::jsonb,$3,$4::jsonb) x',['PL-2026-001','[]',expected,'[]']);
chk(!!r.err&&r.err.includes('다른 사용자가 먼저 저장했습니다'),'견적 저장: 이전 읽은 시점으로 다시 저장하면 거절');
// 금액 열에 소수가 오면 DB 가 거절한다 → 화면은 dbRowFor 로 원 단위 반올림해 보낸다
r=await as('select sales_estimate_append($1,$2::jsonb) x',['PL-2026-002',JSON.stringify([{comp_type:'기타',item_name:'소수',amount:'499.5'}])]);
chk(!!r.err,'금액 열에 소수를 그대로 보내면 DB 가 거절(원인 확인) — '+String(r.err).slice(0,60));
r=await as('select sales_estimate_append($1,$2::jsonb) x',['PL-2026-002',JSON.stringify([call('dbRowFor','S12',{comp_type:'기타',item_name:'소수',qty:1.5,unit_price:333,amount:499.5})])]);
chk(!r.err&&(await as("select amount::int a, qty::text q from sales_estimate where item_name='소수'")).rows[0].a===500,'화면이 보내는 값(dbRowFor): 금액을 원 단위로 반올림해 저장');
console.log(fail?`\n실패 ${fail}건`:'\nALL OK'); process.exit(fail?1:0);
