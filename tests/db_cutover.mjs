// tests/db_cutover.mjs — 영업 데이터 전환(db/007) 시험: 전환 확정 · 해제, 등급 단가표 저장과 표시 순서, 견적 행 추가, 프로젝트 변경 적용, 대기 건 완료 처리
// (Phase 2 설계서 §4.4·§5.2·§6.4, AT-MG-04, AT-SD-02·07·08). 실제 PostgreSQL 엔진(@electric-sql/pglite)에서 db/001~007 을 실행해 확인한다.
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs';
const db=new PGlite(); let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const R=new URL('../db/',import.meta.url).pathname; const run=f=>db.exec(fs.readFileSync(R+f,'utf8'));
const A='00000000-0000-0000-0000-00000000000a',S='00000000-0000-0000-0000-00000000000b',H='00000000-0000-0000-0000-00000000000c',M='00000000-0000-0000-0000-00000000000d';
await run('001_auth_permission.sql');
await db.exec(`insert into auth.users values ('${A}','ceo01@hfc.internal'),('${S}','hong01@hfc.internal'),('${H}','kim02@hfc.internal'),('${M}','lee03@hfc.internal');`);
await run('002_first_admin.sql'); await run('003_perms_screen.sql'); await run('004_backup.sql');
// v4.3.3 의 db/006(순서 열 없음)이 실행된 운영 DB 를 흉내 낸다: 순서 열을 지운 상태에서 db/007 만 실행하면 안내와 함께 멈춰야 한다
await run('006_sales.sql'); await db.exec('alter table sales_grade_rate drop column sort');
let pre=''; try{ await run('007_sales_cutover.sql'); }catch(e){ pre=e.message; }
chk(pre.includes('db/006_sales.sql 을 먼저 다시 실행'),'db/006 을 다시 실행하지 않고 db/007 을 실행하면 안내와 함께 중단');
await run('006_sales.sql'); await run('007_sales_cutover.sql'); await run('006_sales.sql'); await run('007_sales_cutover.sql');   // 여러 번 실행해도 같은 결과
await db.exec(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active) values ('${S}','hong01','홍길동','SALES',false,true),('${H}','kim02','김영희','HR',false,true),('${M}','lee03','이철수','MGMT',false,true);`);
const n=async q=>(await db.query(q)).rows;
const as=async(role,uid,q,params)=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid||''}',false); set role ${role};`); try{ const r=await db.query(q,params); return {rows:r.rows,n:r.affectedRows}; }catch(e){ return {err:e.message}; } finally{ await db.exec('reset role;'); } };
const set=async(k,v)=>db.query('update app_setting set setting_value=$1 where setting_key=$2',[v,k]);
const get=async k=>(await n(`select setting_value v from app_setting where setting_key='${k}'`))[0].v;

// ── 0. 조건 없는 삭제 · 수정 구문 금지 ──
{ const bad=[]; for(const f of fs.readdirSync(R).filter(x=>x.endsWith('.sql')).sort()){ const sql=fs.readFileSync(R+f,'utf8').replace(/--[^\n]*/g,'');
    for(const m of sql.matchAll(/\b(delete\s+from|update)\s+public\.[a-z_]+\s[^;]*;/gi)){ if(!/\bwhere\b/i.test(m[0])&&!/on conflict/i.test(m[0])) bad.push(f+': '+m[0].replace(/\s+/g,' ').slice(0,60)); } }
  chk(bad.length===0,'db/ 의 모든 delete · update 구문에 조건(where)이 있음'+(bad.length?' — '+bad.join(' | '):'')); }
chk((await n("select count(*)::int c from app_setting where setting_key like 'calc.%'"))[0].c===8,'계산 설정 8개 등록(두 번 실행해도 중복 없음)');

// ── 1. 이전 → 등급 단가표의 표시 순서 ──
const DATA={S01:[{pipeline_id:'PL-2026-001',opportunity:'A사 차세대',client:'A사',end_client:'A사',probability:'100',contract_amount:'56000000',expected_start:'2026-11-16',expected_end:'2027-03-15',payment_cycle:'월',status:'수주',memo:'',created_at:'2026-10-01',biz_type:'SI'},
  {pipeline_id:'PL-2026-002',opportunity:'B사 운영',client:'B사',end_client:'',probability:'30',contract_amount:'',expected_start:'',expected_end:'',payment_cycle:'',status:'기회',memo:'',created_at:'',biz_type:''}],
 S03:[{project_id:'PRJ-2026-001',project_name:'A사 차세대',client:'A사',end_client:'A사',contract_amount:'56000000',start_date:'2026-11-16',end_date:'2027-03-15',status:'수주',payment_terms:'월',pipeline_id:'PL-2026-001',memo:''}],
 S11:['특급','고급','중급','초급'].map((g,i)=>({set_id:'SET-01',set_name:'기본',grade:g,sell_price:String(14000000-i*2000000),buy_price:String(11000000-i*1500000),description:'',is_default:'Y',updated_at:'2026-07-22'})),
 S12:[{estimate_id:'EST-2026-001',pipeline_id:'PL-2026-001',comp_type:'인건비',item_name:'홍길동',grade:'특급',grade_set_id:'SET-01',qty:'1',unit_price:'14000000',buy_price:'11000000',amount:'56000000',mm:'4.00',start_date:'2026-11-16',end_date:'2027-03-15',memo:'',created_at:'2026-10-02'}],
 S14:[{hist_id:'H-0001',changed_at:'2026-10-01 10:00',pipeline_id:'PL-2026-001',target:'상태',old_value:'확정',new_value:'수주',reason:'',source:'pipeline'}]};
let r=await as('authenticated',A,'select sales_migrate_load($1::jsonb) x',[JSON.stringify(DATA)]); chk(!r.err,'이전 실행'+(r.err?' — '+r.err:''));
chk((await n('select grade from sales_grade_rate order by sort')).map(x=>x.grade).join()==='특급,고급,중급,초급','이전한 등급 단가표: 시트의 행 순서가 표시 순서로 보관됨(가나다순이 아님)');

// ── 2. 전환 확정의 조건 ──
const cmp=(ok,at,over)=>JSON.stringify({at,ok,tabs:Object.assign({S01:{dbN:2},S03:{dbN:1},S11:{dbN:4},S12:{dbN:1},S14:{dbN:1}},over||{})});
const lastAt=JSON.parse(await get('sales_migrate_last')).at, later=new Date(Date.now()+60000).toISOString(), earlier=new Date(Date.now()-3600000).toISOString();
r=await as('authenticated',S,'select sales_cutover(true,null) x'); chk(!!r.err&&r.err.includes('관리자만'),'전환 확정: 직원 호출 거절');
r=await as('anon','','select sales_cutover(true,null) x'); chk(!!r.err,'전환 확정: 로그인 없는 호출 거절');
r=await as('authenticated',A,'select sales_cutover(true,null) x'); chk(!!r.err&&r.err.includes('전부 일치가 아닙니다'),'전환 확정: 대조 기록이 없으면 거절');
await set('sales_compare_last',cmp(false,later)); r=await as('authenticated',A,'select sales_cutover(true,null) x'); chk(!!r.err&&r.err.includes('전부 일치가 아닙니다'),'전환 확정: 대조에 차이가 있으면 거절');
await set('sales_compare_last',cmp(true,earlier)); r=await as('authenticated',A,'select sales_cutover(true,null) x'); chk(!!r.err&&r.err.includes('이전을 다시 실행했습니다'),'전환 확정: 대조가 이전보다 앞선 시각이면 거절');
await set('sales_compare_last',cmp(true,later,{S12:{dbN:2}})); r=await as('authenticated',A,'select sales_cutover(true,null) x'); chk(!!r.err&&r.err.includes('DB 의 내용이 바뀌었습니다'),'전환 확정: 대조한 뒤 DB 행 수가 달라졌으면 거절');
chk((await get('sales_source'))==='sheet'&&(await n("select count(*)::int c from app_screen where data_source='db' and screen_code in ('pipeline','estimate','project')"))[0].c===0,'거절된 뒤: 전환 상태와 화면 등록 값이 그대로');
r=await as('authenticated',A,'select sales_cutover(false,null) x'); chk(!!r.err&&r.err.includes('확정된 상태가 아닙니다'),'전환 해제: 전환 전에는 거절');

// ── 3. 전환 확정 ──
await set('sales_compare_last',cmp(true,later));
r=await as('authenticated',A,'select sales_cutover(true,$1::jsonb) x',[JSON.stringify({mm_round_digit:'2',cut_unit:'1000',cut_mode:'반올림',lab_ins_ei_rate:'1.6',unknown_key:'x'})]);
chk(!r.err&&r.rows[0].x.on===true&&r.rows[0].x.by==='대표','전환 확정 실행(일시 · 실행자 반환)'+(r.err?' — '+r.err:''));
chk((await get('sales_source'))==='db','전환 상태 = db');
chk((await n("select string_agg(screen_code,',' order by screen_code) s from app_screen where data_source='db' and group_code='G-SALES'"))[0].s==='estimate,pipeline,project','영업 화면 3개의 data_source = db');
chk((await n("select count(*)::int c from app_screen where data_source='db' and screen_code in ('change','input','cashflow','request')"))[0].c===0,'그 밖의 화면은 그대로 sheet');
chk((await get('calc.mm_round_digit'))==='2'&&(await get('calc.cut_unit'))==='1000'&&(await get('calc.cut_mode'))==='반올림'&&(await get('calc.lab_ins_ei_rate'))==='1.6'&&(await get('calc.mm_mode'))==='','계산 설정: 받은 값만 옮기고 받지 않은 값은 그대로');
chk((await n("select count(*)::int c from app_setting where setting_key='calc.unknown_key'"))[0].c===0,'계산 설정: 등록되지 않은 키는 만들지 않음');
chk((await n("select action,before_value,after_value from app_audit_log where action='영업 데이터 전환 확정'")).length===1,'관리 기록: 영업 데이터 전환 확정 1건');
r=await as('authenticated',A,'select sales_migrate_load($1::jsonb) x',[JSON.stringify(DATA)]); chk(!!r.err&&r.err.includes('전환이 확정되어'),'AT-MG-04 전환 확정 후 「이전 실행」 거절');
r=await as('authenticated',A,'select sales_cutover(true,null) x'); chk(!!r.err&&r.err.includes('이미 전환이 확정'),'전환 확정: 두 번째 호출 거절');

// ── 4. 전환 후 역할별 접근(AT-SD-02) ──
r=await as('authenticated',S,'select count(*)::int c from sales_pipeline'); chk(!r.err&&r.rows[0].c===2,'영업: 사업기회 조회');
r=await as('authenticated',M,'select count(*)::int c from sales_pipeline'); chk(!r.err&&r.rows[0].c===2,'경영지원: 사업기회 조회');
r=await as('authenticated',H,'select count(*)::int c from sales_pipeline'); chk(!r.err&&r.rows[0].c===0,'인사: 사업기회 조회 0건');
r=await as('authenticated',M,"select sales_estimate_append('PL-2026-001','[]'::jsonb) x"); chk(!!r.err&&r.err.includes('수정 권한이 없습니다'),'경영지원: 견적 행 추가 거절');
r=await as('authenticated',S,"select setting_value v from app_setting where setting_key='calc.cut_unit'"); chk(!r.err&&r.rows[0].v==='1000','영업: 계산 설정 조회');
r=await as('authenticated',S,"update app_setting set setting_value='1' where setting_key='calc.cut_unit'"); chk(!!r.err||r.n===0,'영업: 계산 설정 변경 불가');

// ── 5. 견적 행 추가(사업기회 승격) ──
r=await as('authenticated',A,"select sales_estimate_append('PL-2026-002',$1::jsonb) x",[JSON.stringify([{comp_type:'인건비',item_name:'김철수',unit_price:'9000000',buy_price:'7000000',amount:'27000000',mm:'3',start_date:'2027-01-01',end_date:'2027-03-31'},{comp_type:'인건비',item_name:'박영수',unit_price:'8000000',buy_price:'6000000',amount:'24000000',mm:'3',start_date:'2027-01-01',end_date:'2027-03-31'}])]);
chk(!r.err&&r.rows[0].x.length===2&&/^EST-\d{4}-002$/.test(r.rows[0].x[0])&&/^EST-\d{4}-003$/.test(r.rows[0].x[1]),'견적 행 추가: 번호를 이어서 발급(002 · 003)'+(r.err?' — '+r.err:''));
chk((await n("select count(*)::int c from sales_estimate where pipeline_id='PL-2026-001'"))[0].c===1,'견적 행 추가: 다른 사업기회의 견적은 그대로');
r=await as('authenticated',A,"select sales_estimate_append('PL-2026-999','[]'::jsonb) x"); chk(!!r.err&&r.err.includes('사업기회를 찾지 못했습니다'),'견적 행 추가: 없는 사업기회는 거절');

// ── 6. 프로젝트 변경 적용(AT-SD-08 중 DB 부분) ──
const est=[{estimate_id:'EST-2026-001',pipeline_id:'PL-2026-001',comp_type:'인건비',item_name:'홍길동',grade:'특급',grade_set_id:'SET-01',qty:'1',unit_price:'14000000',buy_price:'11000000',amount:'70000000',mm:'5',start_date:'2026-11-16',end_date:'2027-04-15',memo:'',created_at:'2026-10-02'},
  {estimate_id:'EST-2026-004',pipeline_id:'PL-2026-001',comp_type:'인건비',item_name:'이추가',grade:'고급',grade_set_id:'SET-01',qty:'1',unit_price:'12000000',buy_price:'9500000',amount:'24000000',mm:'2',start_date:'2027-02-16',end_date:'2027-04-15',memo:'',created_at:'2026-12-29'}];
const pl={...DATA.S01[0],expected_end:'2027-04-15'}, pj={...DATA.S03[0],end_date:'2027-04-15'}, hist=[{pl:'PL-2026-001',target:'프로젝트 변경',old:'구성변경',newv:'매출 56,000,000→94,000,000',reason:'연장',source:'CHG-2026-001'}];
r=await as('authenticated',S,'select sales_change_apply($1,$2::jsonb,null,null,null) x',['PL-2026-001',JSON.stringify(est)]); chk(!!r.err&&r.err.includes('관리자만'),'프로젝트 변경 적용: 직원 호출 거절');
r=await as('authenticated',A,'select sales_change_apply($1,$2::jsonb,null,null,null) x',['PL-2026-001',JSON.stringify(est)]); chk(!r.err&&r.rows[0].x.estimates===2,'프로젝트 변경 적용: 견적 단계'+(r.err?' — '+r.err:''));
r=await as('authenticated',A,'select sales_change_apply($1,$2::jsonb,null,null,null) x',['PL-2026-001',JSON.stringify(est)]);
chk(!r.err&&(await n("select string_agg(estimate_id||':'||amount,',' order by estimate_id) s from sales_estimate where pipeline_id='PL-2026-001'"))[0].s==='EST-2026-001:70000000,EST-2026-004:24000000','프로젝트 변경 적용: 견적 단계를 다시 실행해도 같은 결과(이어서 적용)');
chk((await n("select count(*)::int c from sales_estimate where pipeline_id='PL-2026-002'"))[0].c===2,'프로젝트 변경 적용: 다른 사업기회의 견적은 그대로');
r=await as('authenticated',A,'select sales_change_apply($1,null,$2::jsonb,$3::jsonb,null) x',['PL-2026-001',JSON.stringify(pl),JSON.stringify(pj)]);
chk(!r.err&&(await n("select expected_end::text e from sales_pipeline where pipeline_id='PL-2026-001'"))[0].e==='2027-04-15'&&(await n("select end_date::text e from sales_project where project_id='PRJ-2026-001'"))[0].e==='2027-04-15','프로젝트 변경 적용: 사업기회 · 프로젝트 기간'+(r.err?' — '+r.err:''));
r=await as('authenticated',A,'select sales_change_apply($1,null,null,null,$2::jsonb) x',['PL-2026-001',JSON.stringify(hist)]);
chk(!r.err&&r.rows[0].x.history===1&&(await n("select hist_id,source from sales_history order by hist_id desc limit 1"))[0].source==='CHG-2026-001','프로젝트 변경 적용: 변경 이력 추가(번호는 DB 발급)');
r=await as('authenticated',A,'select sales_change_apply($1,$2::jsonb,null,null,null) x',['PL-2026-002',JSON.stringify(est)]); chk(!!r.err&&r.err.includes('다른 사업기회의 견적'),'프로젝트 변경 적용: 다른 사업기회의 견적 행이 섞이면 전부 취소');
r=await as('authenticated',A,'select sales_change_apply($1,$2::jsonb,null,null,null) x',['PL-2026-001',JSON.stringify([{...est[0],estimate_id:''}])]); chk(!!r.err&&(await n("select count(*)::int c from sales_estimate where pipeline_id='PL-2026-001'"))[0].c===2,'프로젝트 변경 적용: 번호 없는 견적 행은 거절하고 기존 견적 유지');

// ── 7. 등급 단가표 저장 ──
const rates=[['SET-01','기본','특급','N'],['SET-01','기본','고급','N'],['SET-02','A사 전용','수석','Y'],['SET-02','A사 전용','책임','Y'],['SET-02','A사 전용','선임','Y']].map(([s,nm,g,d])=>({set_id:s,set_name:nm,grade:g,sell_price:'1000',buy_price:'800',description:'',is_default:d,updated_at:'2026-12-29'}));
r=await as('authenticated',S,'select sales_grade_rate_save($1::jsonb) x',[JSON.stringify(rates)]); chk(!!r.err&&r.err.includes('관리자만'),'등급 단가표 저장: 직원 호출 거절');
r=await as('authenticated',A,'select sales_grade_rate_save($1::jsonb) x',[JSON.stringify(rates)]); chk(!r.err&&r.rows[0].x===5,'등급 단가표 저장: 관리자'+(r.err?' — '+r.err:''));
chk((await n('select grade from sales_grade_rate order by sort')).map(x=>x.grade).join()==='특급,고급,수석,책임,선임','등급 단가표 저장: 받은 순서가 표시 순서, 빠진 등급(중급 · 초급)은 삭제');
r=await as('authenticated',A,'select sales_grade_rate_save($1::jsonb) x',[JSON.stringify([rates[0],rates[0]])]); chk(!!r.err&&(await n('select count(*)::int c from sales_grade_rate'))[0].c===5,'등급 단가표 저장: 같은 등급이 두 번이면 전부 취소');
r=await as('authenticated',A,"select sales_grade_rate_save('[]'::jsonb) x"); chk(!!r.err&&(await n('select count(*)::int c from sales_grade_rate'))[0].c===5,'등급 단가표 저장: 빈 목록은 거절(단가표가 비지 않음)');

// ── 8. 대기 건 완료 처리(AT-SD-07 중 DB 부분) ──
const cur=(await n("select updated_at::text u from sales_pipeline where pipeline_id='PL-2026-001'"))[0].u;
r=await as('authenticated',S,'select sales_pipeline_save($1::jsonb,$2,$3::jsonb) x',[JSON.stringify({...pl,status:'실주'}),cur,JSON.stringify([{pl:'PL-2026-001',target:'상태',old:'수주',newv:'실주',reason:'',source:'pipeline'}])]);
chk(!r.err&&r.rows[0].x.followup===true,'직원의 실주 전환: 대기 건 등록'+(r.err?' — '+r.err:''));
const fid=(await n("select followup_id f from sales_followup where status='대기'"))[0].f;
r=await as('authenticated',S,'select sales_followup_done($1,$2) x',[fid,'']); chk(!!r.err&&r.err.includes('관리자만'),'대기 건 완료 처리: 직원 호출 거절');
r=await as('authenticated',M,'select count(*)::int c from sales_followup'); chk(!r.err&&r.rows[0].c===1,'대기 목록 조회: 경영지원(영업 보기)은 조회 가능');
r=await as('authenticated',H,'select count(*)::int c from sales_followup'); chk(!r.err&&r.rows[0].c===0,'대기 목록 조회: 인사는 0건');
r=await as('authenticated',M,`update sales_followup set status='완료' where followup_id=${fid}`); chk(!!r.err||r.n===0,'대기 목록: 경영지원의 직접 변경 불가');
r=await as('authenticated',A,'select sales_followup_done($1,$2) x',[fid,'미발행 매출 4건 · 미수취 매입 4건 삭제']); chk(!r.err&&r.rows[0].x.done_by==='대표','대기 건 완료 처리: 관리자'+(r.err?' — '+r.err:''));
chk((await n(`select status,done_by,memo,done_at is not null d from sales_followup where followup_id=${fid}`))[0].status==='완료','대기 건: 상태 완료 · 처리자 · 처리 일시 기록');
r=await as('authenticated',A,'select sales_followup_done($1,$2) x',[fid,'']); chk(!!r.err&&r.err.includes('이미 완료'),'대기 건 완료 처리: 두 번째 호출 거절');
r=await as('authenticated',A,'select sales_followup_done($1,$2) x',[999999,'']); chk(!!r.err&&r.err.includes('찾지 못했습니다'),'대기 건 완료 처리: 없는 건은 거절');

// ── 9. 전환 해제 ──
r=await as('authenticated',S,'select sales_cutover(false,null) x'); chk(!!r.err,'전환 해제: 직원 호출 거절');
r=await as('authenticated',A,'select sales_cutover(false,null) x'); chk(!r.err&&r.rows[0].x.on===false,'전환 해제 실행'+(r.err?' — '+r.err:''));
chk((await get('sales_source'))==='sheet'&&(await n("select count(*)::int c from app_screen where data_source='db' and group_code='G-SALES'"))[0].c===0,'전환 해제: 전환 상태 sheet, 영업 화면 3개 sheet');
chk((await n('select count(*)::int c from sales_pipeline'))[0].c===2,'전환 해제: DB 의 영업 표는 그대로');
chk((await n("select count(*)::int c from app_audit_log where action='영업 데이터 전환 해제'"))[0].c===1,'관리 기록: 영업 데이터 전환 해제 1건');
chk((await n("select count(*)::int c from app_backup_table"))[0].c===13,'백업 대상 13개 표 그대로');

console.log(fail?`\n실패 ${fail}건`:'\nALL OK'); process.exit(fail?1:0);
