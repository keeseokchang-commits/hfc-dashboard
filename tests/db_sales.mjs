// tests/db_sales.mjs — 영업 표·접근 규칙·저장 함수·이전 함수 시험(Phase 2 설계서 §4·§5.2·§6, AT-MG-03·04, AT-SD-02~06·10). 실제 PostgreSQL 엔진(@electric-sql/pglite)에서 db/001~006 을 실행해 확인한다.
// Supabase 의 auth 스키마·역할은 최소한으로 흉내 낸다(실제 Supabase 확인은 별도).
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs';
const db=new PGlite(); let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const R=new URL('../db/',import.meta.url).pathname; const run=f=>db.exec(fs.readFileSync(R+f,'utf8'));
const A='00000000-0000-0000-0000-00000000000a',S='00000000-0000-0000-0000-00000000000b',H='00000000-0000-0000-0000-00000000000c',M='00000000-0000-0000-0000-00000000000d',X='00000000-0000-0000-0000-00000000000e';
await run('001_auth_permission.sql');
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal'),('${S}','hong01@hfc.internal'),('${H}','kim02@hfc.internal'),('${M}','lee03@hfc.internal'),('${X}','off04@hfc.internal');`);
await run('002_first_admin.sql'); await run('003_perms_screen.sql'); await run('004_backup.sql');
await run('006_sales.sql'); await run('006_sales.sql');   // 두 번 실행해도 같은 결과
await db.exec(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active) values ('${S}','hong01','홍길동','SALES',false,true),('${H}','kim02','김영희','HR',false,true),('${M}','lee03','이철수','MGMT',false,true),('${X}','off04','중지자','SALES',false,false);`);
const n=async q=>(await db.query(q)).rows;
const as=async(role,uid,q,params)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid||''}',false); set role ${role};`); try{ const r=await db.query(q,params); return {rows:r.rows,n:r.affectedRows}; }catch(e){ return {err:e.message}; } finally{ await db.exec('reset role;'); } };
const T=['sales_pipeline','sales_project','sales_estimate','sales_history','sales_grade_rate','sales_followup'];
const YEAR=new Date(Date.now()+9*3600*1000).toISOString().slice(0,4);

// ── 0. 조건 없는 삭제 구문 금지(v4.3.3) ──
// 실제 Supabase 는 화면(로그인 사용자)에서 온 호출 안의 「조건 없는 delete」를 거절한다(DELETE requires a WHERE clause). 시험용 PostgreSQL 엔진에는 이 보호가 없어
// 통과해 버리므로, db/ 의 모든 SQL 을 글자로 검사한다. (결함: v4.3.0 의 sales_migrate_load 가 실제 환경에서 이 사유로 실패 — 대표 화면 캡처 2026-12-29)
{ const bad=[]; for(const f of fs.readdirSync(R).filter(x=>x.endsWith('.sql')).sort()){ const sql=fs.readFileSync(R+f,'utf8').replace(/--[^\n]*/g,'');
    for(const m of sql.matchAll(/\bdelete\s+from\s+[^;]*;/gi)){ if(!/\bwhere\b/i.test(m[0])) bad.push(f+': '+m[0].replace(/\s+/g,' ').slice(0,60)); } }
  chk(bad.length===0,'db/ 의 모든 delete 구문에 조건(where)이 있음'+(bad.length?' — '+bad.join(' | '):'')); }
// ── 1. 표·백업 대상·설정 ──
chk((await n("select count(*)::int c from app_backup_table"))[0].c===13,'백업 대상 13개 표(두 번 실행해도 중복 없음)');
chk((await n("select setting_value v from app_setting where setting_key='sales_source'"))[0].v==='sheet','전환 상태 초기 값 = sheet');
for(const t of T){ const r=await as('anon','',`select * from ${t}`); chk(!!r.err,`AT-SD-02 로그인 없는 호출: ${t} 조회 거절`); }

// ── 2. 이전 함수 ──
const DATA={S01:[{pipeline_id:'PL-2026-001',opportunity:'A사 차세대',client:'A사',end_client:'A사',probability:'100',contract_amount:'56000000',expected_start:'2026-11-16',expected_end:'2027-03-15',payment_cycle:'월',status:'수주',memo:"메모, '따옴표'\n줄바꿈",created_at:'2026-10-01',biz_type:'SI'},
  {pipeline_id:'PL-2026-002',opportunity:'B사 운영',client:'B사',end_client:'',probability:'30',contract_amount:'',expected_start:'',expected_end:'',payment_cycle:'',status:'기회',memo:'',created_at:'',biz_type:''}],
 S03:[{project_id:'PRJ-2026-001',project_name:'A사 차세대',client:'A사',end_client:'A사',contract_amount:'56000000',start_date:'2026-11-16',end_date:'2027-03-15',status:'수주',payment_terms:'월',pipeline_id:'PL-2026-001',memo:''}],
 S11:[{set_id:'SET-01',set_name:'기본',grade:'특급',sell_price:'14000000',buy_price:'11000000',description:'',is_default:'Y',updated_at:'2026-07-22'},{set_id:'SET-01',set_name:'기본',grade:'고급',sell_price:'12000000',buy_price:'9500000',description:'',is_default:'Y',updated_at:'2026-07-22'}],
 S12:[{estimate_id:'EST-2026-001',pipeline_id:'PL-2026-001',comp_type:'인건비',item_name:'홍길동',grade:'특급',grade_set_id:'SET-01',qty:'1',unit_price:'14000000',buy_price:'11000000',amount:'56000000',mm:'4.00',start_date:'2026-11-16',end_date:'2027-03-15',memo:'',created_at:'2026-10-02',mm_round:'2',cut_unit:'100',cut_mode:'절사',buy_mm_round:'',buy_cut_unit:'',buy_cut_mode:'',mm_mode:'',buy_mm_mode:''},
  {estimate_id:'EST-2026-002',pipeline_id:'PL-2026-001',comp_type:'경비',item_name:'출장비',grade:'',grade_set_id:'',qty:'',unit_price:'',buy_price:'',amount:'500000',mm:'',start_date:'',end_date:'',memo:'',created_at:'2026-10-02'}],
 S14:[{hist_id:'H-0001',changed_at:'2026-10-01 10:00',pipeline_id:'PL-2026-001',target:'상태',old_value:'확정',new_value:'수주',reason:'',source:'pipeline'},{hist_id:'H-0002',changed_at:'2026-09-01 09:00',pipeline_id:'PL-2025-999',target:'상태',old_value:'기회',new_value:'포기',reason:'',source:'pipeline'}]};
let r=await as('authenticated',S,'select sales_migrate_load($1::jsonb) x',[JSON.stringify(DATA)]); chk(!!r.err&&r.err.includes('관리자만'),'이전 함수: 직원 호출 거절');
r=await as('authenticated',A,'select sales_migrate_load($1::jsonb) x',[JSON.stringify(DATA)]);
chk(!r.err&&r.rows[0].x.counts.S01===2&&r.rows[0].x.counts.S12===2&&r.rows[0].x.counts.S14===2&&r.rows[0].x.by==='대표','이전 함수: 관리자 실행, 표별 행 수 반환'+(r.err?' — '+r.err:''));
chk((await n("select updated_by b from sales_pipeline where pipeline_id='PL-2026-001'"))[0].b==='데이터 이전','이전한 행의 변경자 = 데이터 이전');
let p1=(await n("select *, expected_start::text es, contract_amount::text ca from sales_pipeline order by pipeline_id"));
chk(p1[0].es==='2026-11-16'&&p1[0].ca==='56000000'&&p1[0].memo==="메모, '따옴표'\n줄바꿈"&&p1[1].expected_start===null&&p1[1].ca==='0','값 보존: 날짜·금액·특수 문자, 빈 날짜는 빈 값, 빈 금액은 0');
const e2=(await n("select qty,mm,unit_price::text up from sales_estimate where estimate_id='EST-2026-002'"))[0];
chk(e2.qty===null&&e2.mm===null&&e2.up==='0','견적: 빈 수량·M/M 은 빈 값 유지, 빈 단가는 0');
chk((await n("select count(*)::int c from sales_history where pipeline_id='PL-2025-999'"))[0].c===1,'변경 이력: 사업기회에 없는 번호도 그대로 이전');
r=await as('authenticated',A,'select sales_migrate_load($1::jsonb) x',[JSON.stringify(DATA)]);
chk(!r.err&&(await n('select count(*)::int c from sales_pipeline'))[0].c===2&&(await n('select count(*)::int c from sales_estimate'))[0].c===2,'AT-MG-03 이전을 두 번 실행해도 같은 결과');
chk((await n("select count(*)::int c from app_audit_log where action='영업 데이터 이전'"))[0].c===2&&JSON.parse((await n("select setting_value v from app_setting where setting_key='sales_migrate_last'"))[0].v).counts.S03===1,'이전 실행을 관리 기록과 마지막 이전 결과에 기록');
const BAD=JSON.parse(JSON.stringify(DATA)); BAD.S12.push({...BAD.S12[0],estimate_id:'EST-2026-003',pipeline_id:'PL-NONE'});
r=await as('authenticated',A,'select sales_migrate_load($1::jsonb) x',[JSON.stringify(BAD)]);
chk(!!r.err&&(await n('select count(*)::int c from sales_estimate'))[0].c===2&&(await n('select count(*)::int c from sales_pipeline'))[0].c===2,'이전 중 오류(참조할 사업기회 없음): 전부 취소, 이전 내용 유지');
const DUP=JSON.parse(JSON.stringify(DATA)); DUP.S14.push({...DUP.S14[0]});
r=await as('authenticated',A,'select sales_migrate_load($1::jsonb) x',[JSON.stringify(DUP)]); chk(!!r.err&&(await n('select count(*)::int c from sales_history'))[0].c===2,'번호 중복: 전부 취소');

// ── 3. 역할별 접근 ──
r=await as('authenticated',S,'select * from sales_pipeline'); chk(r.rows&&r.rows.length===2,'영업 역할: 사업기회 조회');
r=await as('authenticated',M,'select * from sales_estimate'); chk(r.rows&&r.rows.length===2,'경영지원 역할(영업 보기): 견적 조회');
r=await as('authenticated',H,'select * from sales_pipeline'); chk(r.rows&&r.rows.length===0,'AT-SD-02 인사 역할: 0건');
r=await as('authenticated',X,'select * from sales_pipeline'); chk(r.rows&&r.rows.length===0,'사용 중지 계정: 0건');
r=await as('authenticated',M,"update sales_pipeline set memo='x' where pipeline_id='PL-2026-002'"); chk(r.n===0||!!r.err,'AT-SD-02 경영지원 역할의 사업기회 수정 거절');
r=await as('authenticated',M,"insert into sales_pipeline(pipeline_id,status) values('PL-X','기회')"); chk(!!r.err,'경영지원 역할의 사업기회 등록 거절');
r=await as('authenticated',S,"update sales_history set reason='x'"); chk(!!r.err,'변경 이력 수정 불가');
r=await as('authenticated',A,"delete from sales_history"); chk(!!r.err,'변경 이력 삭제 불가(관리자 포함)');
r=await as('authenticated',S,"update sales_grade_rate set sell_price=1 where grade='특급'"); chk(r.n===0||!!r.err,'영업 역할의 등급 단가표 변경 거절');
r=await as('authenticated',A,"update sales_grade_rate set sell_price=14500000 where grade='특급'"); chk(r.n===1,'관리자의 등급 단가표 변경');
r=await as('authenticated',S,"insert into sales_pipeline(pipeline_id,status) values('PL-Y','없는상태')"); chk(!!r.err,'허용하지 않는 상태 값 거절');
// 자금 묶음만 보기인 역할도 조회(자금 화면이 사업기회를 읽는다)
await db.exec("update app_role_perm set perm_level='N' where role_code='MGMT' and group_code in ('G-SALES','G-DASH')");
r=await as('authenticated',M,'select * from sales_project'); chk(r.rows&&r.rows.length===1,'자금 묶음 권한만 있어도 조회');
await db.exec("update app_role_perm set perm_level='V' where role_code='MGMT' and group_code in ('G-SALES','G-DASH')");

// ── 4. 사업기회 저장 ──
const save=(uid,row,exp,hist)=>as('authenticated',uid,'select sales_pipeline_save($1::jsonb,$2,$3::jsonb) x',[JSON.stringify(row),exp,JSON.stringify(hist||[])]);
r=await save(S,{opportunity:'C사 신규',client:'C사',probability:'50',contract_amount:'30000000',expected_start:'2027-02-01',expected_end:'2027-04-30',status:'기회'},null,[{target:'등록',old:'',newv:'기회',source:'pipeline'}]);
const NEW=r.rows&&r.rows[0].x; chk(!r.err&&NEW.pipeline_id===`PL-${YEAR}-003`&&NEW.is_new===true&&NEW.project_id===null,'AT-SD-05 새 사업기회: 번호 이어서 발급, 등록 연도 적용'+(r.err?' — '+r.err:''));
chk((await n("select hist_id h, pipeline_id p from sales_history order by hist_id desc limit 1"))[0].h==='H-0003'&&(await n("select pipeline_id p from sales_history where hist_id='H-0003'"))[0].p===NEW.pipeline_id,'변경 이력 번호 이어서 발급, 새 사업기회 번호 기록');
r=await save(S,{opportunity:'D사',status:'기회'},null,[]); chk(r.rows[0].x.pipeline_id===`PL-${YEAR}-004`,'연속 등록 2건의 번호가 서로 다름');
const up=async id=>(await n(`select updated_at::text u from sales_pipeline where pipeline_id='${id}'`))[0].u;
let u3=await up(NEW.pipeline_id);
r=await save(S,{pipeline_id:NEW.pipeline_id,opportunity:'C사 신규',client:'C사',probability:'75',contract_amount:'30000000',expected_start:'2027-02-01',expected_end:'2027-04-30',payment_cycle:'월',status:'확정'},u3,[{pl:NEW.pipeline_id,target:'상태',old:'기회',newv:'확정',source:'pipeline'}]);
chk(!r.err&&r.rows[0].x.project_id===`PRJ-${YEAR}-002`,'AT-SD-03 확정 전환: 프로젝트 자동 생성(번호 이어서)'+(r.err?' — '+r.err:''));
const pj=(await n(`select project_name,status,contract_amount::text ca,start_date::text sd,memo from sales_project where pipeline_id='${NEW.pipeline_id}'`))[0];
chk(pj.project_name==='C사 신규'&&pj.status==='확정'&&pj.ca==='30000000'&&pj.sd==='2027-02-01'&&pj.memo==='단계 전환 자동생성','생성된 프로젝트에 사업기회 값 반영');
r=await save(S,{pipeline_id:NEW.pipeline_id,opportunity:'C사 신규',status:'수주'},u3,[]); chk(!!r.err&&r.err.includes('다른 사용자가 먼저 저장')&&r.err.includes('홍길동'),'AT-SD-04 동시 수정: 이전 시점 값으로 저장하면 거절, 변경자 표시');
chk((await n(`select status s from sales_pipeline where pipeline_id='${NEW.pipeline_id}'`))[0].s==='확정','거절된 저장은 반영되지 않음');
u3=await up(NEW.pipeline_id);
r=await save(S,{pipeline_id:NEW.pipeline_id,opportunity:'C사 신규(변경)',client:'C사',contract_amount:'33000000',expected_start:'2027-02-01',expected_end:'2027-05-31',status:'수주'},u3,[]);
chk(!r.err&&r.rows[0].x.project_id===`PRJ-${YEAR}-002`&&(await n(`select count(*)::int c from sales_project where pipeline_id='${NEW.pipeline_id}'`))[0].c===1&&(await n(`select contract_amount::text ca from sales_project where pipeline_id='${NEW.pipeline_id}'`))[0].ca==='33000000','수주 전환: 기존 프로젝트를 동기화(새로 만들지 않음)');
r=await save(M,{pipeline_id:NEW.pipeline_id,opportunity:'x',status:'수주'},await up(NEW.pipeline_id),[]); chk(!!r.err&&r.err.includes('수정 권한'),'경영지원 역할의 저장 함수 호출 거절(사유 표시)');
r=await save(S,{pipeline_id:NEW.pipeline_id,opportunity:'C사',status:'수주',expected_start:'날짜아님'},await up(NEW.pipeline_id),[{pl:NEW.pipeline_id,target:'x',old:'',newv:''}]);
chk(!!r.err&&(await n("select count(*)::int c from sales_history where target='x'"))[0].c===0&&(await n(`select opportunity o from sales_pipeline where pipeline_id='${NEW.pipeline_id}'`))[0].o==='C사 신규(변경)','AT-SD-03 중간 오류: 사업기회·이력 전부 취소');
// 포기·실주(직원): 상태 전환 + 프로젝트 동기화 + 대기 목록
r=await save(S,{pipeline_id:NEW.pipeline_id,opportunity:'C사 신규(변경)',status:'실주'},await up(NEW.pipeline_id),[{pl:NEW.pipeline_id,target:'상태',old:'수주',newv:'실주',source:'pipeline'}]);
chk(!r.err&&r.rows[0].x.followup===true&&(await n(`select status s from sales_project where pipeline_id='${NEW.pipeline_id}'`))[0].s==='실주','AT-SD-07 직원의 실주 전환: 프로젝트 상태 동기화'+(r.err?' — '+r.err:''));
const fu=(await n(`select to_status t,status s,requested_by b from sales_followup where pipeline_id='${NEW.pipeline_id}'`));
chk(fu.length===1&&fu[0].t==='실주'&&fu[0].s==='대기'&&fu[0].b==='홍길동','대기 목록 1건 등록(요청자·전환 상태)');
chk((await n("select count(*)::int c from sales_history where target='연결 프로젝트 상태' and new_value='실주'"))[0].c===1,'프로젝트 상태 동기화를 변경 이력에 기록');
r=await save(S,{pipeline_id:NEW.pipeline_id,opportunity:'C사 신규(변경)',status:'포기'},await up(NEW.pipeline_id),[]); chk(!r.err&&r.rows[0].x.followup===false&&(await n(`select count(*)::int c from sales_followup where pipeline_id='${NEW.pipeline_id}'`))[0].c===1,'대기 중인 건이 있으면 다시 등록하지 않음');
r=await save(S,{pipeline_id:'PL-2026-002',opportunity:'B사 운영',status:'포기'},await up('PL-2026-002'),[]); chk(!r.err&&r.rows[0].x.followup===false,'프로젝트가 없는 사업기회의 포기: 대기 목록 없음');
r=await save(A,{pipeline_id:'PL-2026-001',opportunity:'A사 차세대',client:'A사',contract_amount:'56000000',expected_start:'2026-11-16',expected_end:'2027-03-15',status:'실주'},await up('PL-2026-001'),[]);
chk(!r.err&&r.rows[0].x.followup===false&&(await n("select count(*)::int c from sales_followup where pipeline_id='PL-2026-001'"))[0].c===0,'관리자의 실주 전환: 대기 목록 없음(화면이 직접 정리)');
r=await as('authenticated',S,"update sales_followup set status='완료'"); chk(r.n===0||!!r.err,'직원은 대기 목록 처리 완료 불가');
r=await as('authenticated',A,"update sales_followup set status='완료', done_by='대표', done_at=now()"); chk(r.n===1,'관리자의 대기 목록 처리 완료');

// ── 5. 견적 저장 ──
const est=(uid,pl,rows,exp,hist)=>as('authenticated',uid,'select sales_estimate_replace($1,$2::jsonb,$3,$4::jsonb) x',[pl,JSON.stringify(rows),exp,JSON.stringify(hist||[])]);
const emax=async pl=>{ const x=(await n(`select max(updated_at)::text u from sales_estimate where pipeline_id='${pl}'`))[0].u; return x; };
const ROWS=[{comp_type:'인건비',item_name:'김개발',grade:'고급',grade_set_id:'SET-01',qty:'1',unit_price:'12000000',buy_price:'9500000',amount:'36000000',mm:'3.00',start_date:'2027-01-01',end_date:'2027-03-31'},{comp_type:'경비',item_name:'장비',amount:'1000000'}];
r=await est(S,'PL-2026-001',ROWS,await emax('PL-2026-001'),[{pl:'PL-2026-001',target:'견적',old:'2개',newv:'2개',source:'estimate'}]);
chk(!r.err&&r.rows[0].x.rows===2,'AT-SD-06 견적 교체'+(r.err?' — '+r.err:''));
const es=(await n("select estimate_id id,item_name nm,amount::text a,created_at::text c from sales_estimate where pipeline_id='PL-2026-001' order by estimate_id"));
chk(es.length===2&&es[0].id===`EST-${YEAR}-003`&&es[1].id===`EST-${YEAR}-004`&&es[0].nm==='김개발'&&es[1].a==='1000000'&&String(es[0].c).length>0,'견적 행을 새 번호로 교체(번호 이어서), 값 저장');
r=await est(S,'PL-2026-001',ROWS,null,[]); chk(!!r.err&&r.err.includes('다른 사용자가 먼저 저장'),'견적 동시 수정: 이전 시점 값으로 저장하면 거절');
r=await est(S,'PL-2026-001',[{comp_type:'인건비',item_name:'오류',start_date:'x'}],await emax('PL-2026-001'),[]); chk(!!r.err&&(await n("select count(*)::int c from sales_estimate where pipeline_id='PL-2026-001'"))[0].c===2,'견적 저장 중 오류: 전부 취소(기존 견적 유지)');
r=await est(M,'PL-2026-001',ROWS,await emax('PL-2026-001'),[]); chk(!!r.err&&r.err.includes('수정 권한'),'경영지원 역할의 견적 저장 거절');
r=await est(S,'PL-NONE',ROWS,null,[]); chk(!!r.err&&r.err.includes('찾지 못했습니다'),'없는 사업기회의 견적 저장 거절');
r=await est(S,'PL-2026-002',ROWS,null,[]); chk(!r.err&&r.rows[0].x.rows===2,'견적이 없던 사업기회에 처음 저장');

// ── 6. 전환 확정 뒤 이전 보호 ──
await db.exec("update app_setting set setting_value='db' where setting_key='sales_source'");
r=await as('authenticated',A,'select sales_migrate_load($1::jsonb) x',[JSON.stringify(DATA)]); chk(!!r.err&&r.err.includes('전환이 확정'),'AT-MG-04 전환 확정 후 이전 실행 거절');
chk((await n(`select count(*)::int c from sales_pipeline`))[0].c===4,'전환 후 입력한 내용이 유지됨');
await db.exec("update app_setting set setting_value='sheet' where setting_key='sales_source'");

// ── 7. 백업 → 복원(db/004 함수가 영업 표를 그대로 처리) ──
const back={}; for(const t of T){ const d=(await as('service_role','',`select app_backup_read('${t}') x`)); if(d.err){ chk(false,'백업 읽기 '+t+' — '+d.err); } else back[t]=d.rows[0].x; }
chk(Object.keys(back).length===6&&back.sales_pipeline.rows.length===4&&back.sales_followup.rows.length===1,'AT-SD-10 영업 표 6개 백업 읽기');
const before=JSON.stringify(await n('select * from sales_pipeline order by pipeline_id'))+JSON.stringify(await n('select * from sales_estimate order by estimate_id'))+JSON.stringify(await n('select * from sales_followup order by followup_id'));
await db.exec("delete from sales_followup; delete from sales_estimate where pipeline_id='PL-2026-002'; update sales_pipeline set memo='훼손', contract_amount=1 where pipeline_id='PL-2026-001'; insert into sales_pipeline(pipeline_id,status) values('PL-EXTRA','기회');");
r=await as('service_role','',"select app_restore_tables($1::jsonb) x",[JSON.stringify(back)]);
chk(!r.err,'영업 표 복원 실행'+(r.err?' — '+r.err:''));
const after=JSON.stringify(await n('select * from sales_pipeline order by pipeline_id'))+JSON.stringify(await n('select * from sales_estimate order by estimate_id'))+JSON.stringify(await n('select * from sales_followup order by followup_id'));
chk(before===after,'복원 후 사업기회·견적·대기 목록이 백업 시점과 같음(최종 변경 일시·변경자 포함)');
r=await as('authenticated',S,"insert into sales_followup(pipeline_id,to_status) values('PL-2026-002','포기') returning followup_id"); chk(!r.err&&r.rows.length===1,'복원 후에도 대기 목록 번호가 이어서 발급됨'+(r.err?' — '+r.err:''));
console.log(fail?`\nFAILED ${fail}`:'\nALL OK'); process.exit(fail?1:0);
