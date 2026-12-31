// tests/db_phase5.mjs — DB 변경 013(Phase 5 설계서 §4.4, AT-P5-06). 실제 PostgreSQL 엔진(pglite)에서 db/001 · 003 뒤에 db/013 을 실행해 화면 등록 값을 확인한다.
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs';
const db=new PGlite(); let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const R=new URL('../db/',import.meta.url).pathname;
await db.exec(fs.readFileSync(R+'001_auth_permission.sql','utf8')); await db.exec(fs.readFileSync(R+'003_perms_screen.sql','utf8'));
const q=async s=>(await db.query(s)).rows;
const before=await q(`select screen_code,data_source from public.app_screen order by 1`);
chk(before.some(r=>r.screen_code==='stf_intake')&&before.some(r=>r.screen_code==='profile')&&before.find(r=>r.screen_code==='settings').data_source==='sheet','실행 전: 이력서 등록 · 인력 프로필이 등록되어 있고 설정 화면은 sheet');
// 운영과 같은 상태를 만든다: 영업 · 인력 · 자금 전환이 끝난 화면은 db
await db.exec(`update public.app_screen set data_source='db' where screen_code in ('pipeline','estimate','project','stf_req','stf_req_detail','stf_cand_add','candidate','stf_cand_detail','party','cashflow','fixed','payout','vat','report','input','change','dash')`);
const sql=fs.readFileSync(R+'013_phase5.sql','utf8');
await db.exec(sql); await db.exec(sql);   // 두 번 실행해도 같은 결과
const after=await q(`select screen_code,data_source,group_code from public.app_screen order by 1`);
chk(!after.some(r=>['stf_intake','profile'].includes(r.screen_code)),'AT-P5-06 삭제한 화면 2개의 등록이 없다');
chk(after.find(r=>r.screen_code==='settings').data_source==='db'&&after.find(r=>r.screen_code==='settings').group_code==='G-ADMIN','설정 화면: 자료 위치 db, 묶음은 그대로 「관리」');
chk(after.every(r=>r.data_source==='db'),'자료 위치가 sheet 인 화면이 남지 않는다 — '+after.filter(r=>r.data_source!=='db').map(r=>r.screen_code).join(','));
chk(after.length===before.length-2,'그 밖의 화면 등록은 그대로다('+after.length+'개)');
const perm=await q(`select count(*)::int n from public.app_role_perm`); const grp=await q(`select count(*)::int n from public.app_screen_group`);
chk(perm[0].n===24&&grp[0].n===6,'역할별 권한 · 화면 묶음은 변경되지 않는다');
console.log(fail?'SOME FAILED':'ALL OK'); process.exit(fail?1:0);
