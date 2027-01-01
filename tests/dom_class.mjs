// tests/dom_class.mjs — 사업기회 분류(통로 회사 · 업종 · 선투자)의 화면 조작 시험(활용·개선 설계안 v0.1 §4 Phase 1, AT-CL-21 ~ 34).
// 실제 화면 파일(html · js)을 작은 DOM(tests/_mini_dom.js)에서 실행하고, 저장은 시험용 PostgreSQL 의 실제 DB 함수와 접근 규칙으로 처리한다(tests/_mini_sb.js).
// 누르는 순서 · 저장 내용 · 사유 표시를 본다. 모양(정렬 · 폭)과 실제 로그인은 확인하지 못한다. 이름과 금액은 모두 시험용이다.
import { PGlite } from '@electric-sql/pglite'; import fs from 'fs'; import { createRequire } from 'module';
const require=createRequire(import.meta.url), {openPage}=require('./_mini_dom.js'), {makeSb}=require('./_mini_sb.js');
const ROOT=new URL('..',import.meta.url).pathname; const db=new PGlite(); let fail=0,cnt=0; const chk=(c,m,x)=>{ cnt++; console.log((c?'ok   ':'FAIL ')+m+(c||x===undefined?'':' — '+(typeof x==='string'?x:JSON.stringify(x)))); if(!c) fail++; };
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text); create table auth.sessions(id serial primary key, user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
const run=f=>db.exec(fs.readFileSync(ROOT+'db/'+f,'utf8'));
const U={A:'00000000-0000-0000-0000-00000000000a',SA:'00000000-0000-0000-0000-00000000000b',H:'00000000-0000-0000-0000-00000000000c',MG:'00000000-0000-0000-0000-00000000000d'};
await run('001_auth_permission.sql');
await db.exec(`insert into auth.users values ('${U.A}','ceo01@hfc.internal'),('${U.SA}','hong01@hfc.internal'),('${U.H}','kim02@hfc.internal'),('${U.MG}','lee03@hfc.internal');`);
for(const f of ['002_first_admin.sql','003_perms_screen.sql','004_backup.sql','006_sales.sql','007_sales_cutover.sql','008_hr.sql','009_hr_cutover.sql','010_fin.sql','011_fin_cutover.sql','012_close.sql','013_phase5.sql']) await run(f);
await db.exec(`insert into app_user(user_id,login_id,user_name,role_code,must_change_pw,is_active) values ('${U.SA}','hong01','영업직원','SALES',false,true),('${U.H}','kim02','인사직원','HR',false,true),('${U.MG}','lee03','경영지원','MGMT',false,true);
update app_setting set setting_value='db' where setting_key in ('sales_source','hr_source','fin_source'); update app_screen set data_source='db' where true;
insert into hr_party(party_id,name,roles,main_phone,is_active,created_at,updated_at) values ('PTY-001','직접','경로',null,'Y','2026-10-01','2026-10-01'),('PTY-002','내부','경로',null,'Y','2026-10-01','2026-10-01'),
 ('PTY-003','가나아이티','고객','02-111-1111','Y','2026-10-02','2026-10-02 10:00:00'),('PTY-004','마바서치','서치업체,인력업체',null,'Y','2026-10-02','2026-10-02 10:00:00'),('PTY-005','사아생명','최종 고객사',null,'Y','2026-10-02','2026-10-02 10:00:00');
insert into hr_code(code_id,category,setting_key,updated_at,is_active,sort) values ('RL-001','role','PM','2026-10-01','Y',1),('IN-001','industry','증권','2026-10-01','Y',2),('IN-002','industry','공공','2026-10-01','Y',3),('IN-003','industry','통신','2026-10-01','Y',4),('PT-001','project_type','차세대','2026-10-01','Y',5),('FR-001','fail_reason','후보 부족','2026-10-01','Y',6);
insert into fin_setting(sid,setting_key,setting_value,description,category,updated_at,code_id,is_active,sort) values ('txn_type/매출 입금','매출 입금','매출','매출입금','txn_type','2026-10-01','TT-S01','Y',1);
insert into sales_pipeline(pipeline_id,opportunity,client,end_client,probability,contract_amount,expected_start,expected_end,status,created_at,biz_type,payment_cycle) values
 ('PL-2026-001','증권사 사업','가나아이티','어느증권',100,100000000,'2026-11-01','2027-03-31','계약','2026-10-01','인력공급','익월말'),('PL-2026-002','공공 사업','처음보는회사','어느 기관',0,0,null,null,'기회','2026-10-02','용역턴키','익월말'),('PL-2026-003','통신 사업','가나아이티','',0,0,null,null,'기회','2026-10-03','인력공급','익월말');
insert into sales_project(project_id,project_name,client,contract_amount,status,pipeline_id) values ('PRJ-2026-001','증권사 사업','가나아이티',100000000,'계약','PL-2026-001');
insert into hr_request(request_id,alias,requester_party_id,end_client_name,closed_state,start_ym,duration_months,received_at,created_at,updated_at) values ('REQ-2026-001','시험 의뢰','PTY-003','사아생명','진행','2027-02',3,'2026-12-01','2026-12-01','2026-12-01 09:00:00'),('REQ-2026-002','둘째 의뢰','PTY-003','사아생명','진행','2027-02',3,'2026-12-01','2026-12-01','2026-12-01 09:00:00');
insert into hr_request_line(line_id,request_id,line_no,role_codes,grade,headcount,industry,is_cancelled,created_at,updated_at) values ('LN-0001','REQ-2026-001',1,'RL-001','고급',1,'IN-001','N','2026-12-01','2026-12-01 09:00:00'),('LN-0002','REQ-2026-002',1,'RL-001','고급',1,'IN-001','N','2026-12-01','2026-12-01 09:00:00');
insert into hr_person(person_id,name) values ('PSN-0001','시험인력'); insert into hr_candidacy(cand_id,line_id,person_id,stage,created_at,updated_at) values ('CND-00001','LN-0002','PSN-0001','인터뷰','2026-12-02','2026-12-02 09:00:00');`);
const n=async q=>(await db.query(q)).rows, val=async q=>{ const r=await n(q); return r.length?Object.values(r[0])[0]:undefined; };
const pl=async id=>(await n(`select pipeline_id,client,status,contract_amount::text amt,route_party_id r,industry i,is_preinvest p from sales_pipeline where pipeline_id='${id}'`))[0];
const ROLE={A:['ADMIN','대표'],SA:['SALES','영업직원'],H:['HR','인사직원'],MG:['MGMT','경영지원']};
// 로그인은 정해 둔 사용자로 대신한다(auth.js 는 화면 잠금과 함께 실행되므로 읽은 뒤 판정 함수만 바꾼다)
async function open(who,file,search='',o={}){
  const s=makeSb(db,U[who]); let perms=null;
  if(who!=='A'){ const g=Object.fromEntries((await n(`select group_code g, perm_level l from app_role_perm where role_code='${ROLE[who][0]}'`)).map(x=>[x.g,x.l])); perms=Object.fromEntries((await n('select screen_code c, group_code g from app_screen')).map(x=>[x.c,{lv:g[x.g]||'N',src:'db',grp:g[x.g]||'N'}])); }
  const me={user_id:U[who],login_id:'x',user_name:ROLE[who][1],role_code:ROLE[who][0],role_name:ROLE[who][1],perms,lock_minutes:10};
  const w=openPage(ROOT,file,{search,busy:s.busy,confirm:o.confirm,prompt:o.prompt,skip:['js/auth.js'],after:(f,x)=>{ if(f==='js/sb.js'){ x.sb=()=>s.client; Object.assign(x,{authMe:()=>me,authIsAdmin:()=>who==='A',authSbReady:async()=>{},authWho:()=>me.user_name,authLockNow(){},authLogout(){},secStatus:async()=>({ok:true,min:10})}); } }});
  w.log=s.log; await w.load(); await w.idle(); return w; }
const noErr=(w,t)=>chk(!w.errors.length,t+': 화면 오류 없음',w.errors.slice(0,2).join(' / ').slice(0,400));
let w, x;

// ── 1. DB 변경 전(배포 순서가 바뀐 경우) ──
w=await open('A','pipeline.html'); chk(w.$$('.opp-card').length===3,'db/014 실행 전: 사업기회 목록은 표시');
await w.click(w.$$('.opp-card')[1].querySelectorAll('.btn-edit-opp').slice(-1)[0]); chk(w.$('#f_route').disabled&&w.text('#f_class_help').includes('읽지 못했습니다')&&!w.$('#btnBulk').style.display.includes('block')&&w.$('#btnBulk').style.display==='none','db/014 실행 전: 세 칸을 끄고 사유 표시, 「분류 한 번에 채우기」는 숨김',w.text('#f_class_help'));
await w.set('#f_memo','실행 전 저장'); await w.click('#f_save_btn'); await w.idle(); chk((await val("select memo from sales_pipeline where pipeline_id='PL-2026-003'"))==='실행 전 저장'||(await val("select memo from sales_pipeline where pipeline_id='PL-2026-002'"))==='실행 전 저장','db/014 실행 전: 기존 칸 저장은 그대로 동작',w.text('#f_err')); noErr(w,'실행 전 사업기회'); w.close();
await run('014_sales_class.sql');

// ── 2. 사업기회 등록 · 수정 ──
w=await open('SA','pipeline.html');
await w.click('#btnNewOpp'); chk(w.$('#formModal').classList.contains('open')&&w.$('#f_route').options.map(o=>o.textContent.trim()).join('|')==='미확인|가나아이티|마바서치|사아생명|+ 새로 등록…','AT-CL-21 새 기회: 통로 선택지(통로 회사 구분이 먼저, 기본 거래처 제외)',w.$('#f_route').options.map(o=>o.textContent.trim()).join('|'));
chk(w.$$('.form-label').some(l=>l.textContent.includes('계약 창구'))&&!w.$$('#formModal .form-label').some(l=>l.textContent.trim().startsWith('거래처')),'「거래처」 칸이 「계약 창구」로 표시');
await w.set('#f_name','새 사업'); await w.click('#f_save_btn'); chk(w.text('#toast').includes('계약 창구를 입력'),'계약 창구는 필수'); await w.set('#f_client','가나아이티');
await w.set('#f_route','__new__'); chk(!!w.$('.sc-quick')&&w.$('#f_route').value==='','통로 그 자리 등록 창 표시(선택은 이전 값 유지)'); await w.click('.sc-quick [data-sq="save"]'); chk(w.text('#sqErr').includes('거래처 이름을 입력'),'이름이 비면 사유 표시');
await w.set('#sqName','새통로'); await w.set('#sqSel','금융'); await w.click('.sc-quick [data-sq="save"]'); await w.idle(); x=(await n("select party_id,roles,rate_band from hr_party where name='새통로'"))[0];
chk(!w.$('.sc-quick')&&!!x&&x.roles==='통로 회사'&&x.rate_band==='금융'&&w.$('#f_route').value===x.party_id,'AT-CL-22 통로 회사를 그 자리에서 등록하고 바로 선택',x);
await w.set('#f_industry','__new__'); await w.set('#sqName','의료'); await w.click('.sc-quick [data-sq="save"]'); chk(w.text('#sqErr').includes('분야를 선택'),'업종 등록: 분야 필수'); await w.set('#sqSel','일반 기업'); await w.click('.sc-quick [data-sq="save"]'); await w.idle();
chk(w.$('#f_industry').value==='IN-004'&&w.text('#f_class_help').includes('분야: 일반 기업'),'업종을 그 자리에서 등록, 분야 표시',w.text('#f_class_help'));
await w.set('#f_pre','Y'); await w.click('#f_save_btn'); await w.idle(); const np=await val("select pipeline_id from sales_pipeline where opportunity='새 사업'"); x=await pl(np);
chk(!!x&&x.r==='PTY-006'&&x.i==='IN-004'&&x.p==='Y'&&!w.$('#formModal').classList.contains('open'),'AT-CL-23 새 사업기회에 세 칸 저장',x||w.text('#f_err'));
const card=t=>w.$$('.opp-card').find(c=>c.textContent.includes(t)), btn=(c,t)=>c.querySelectorAll('button').find(b=>b.textContent.trim().startsWith(t));
chk(card('새 사업').textContent.includes('통로 새통로')&&card('새 사업').textContent.includes('의료(일반 기업)')&&!!card('새 사업').querySelector('.sc-tag.pre')&&card('증권사 사업').textContent.includes('통로 · 업종 · 선투자 미확인'),'목록: 통로 · 업종(분야) · 선투자와 미확인 표시',card('증권사 사업').textContent.replace(/\s+/g,' '));
await w.click(btn(card('새 사업'),'수정')); await w.set('#f_status','계약'); await w.set('#f_start','2027-01-01'); await w.set('#f_end','2027-02-28'); await w.click('#f_save_btn'); await w.idle(); x=await pl(np);
chk(x.status==='계약'&&x.amt==='0','선투자 사업은 계약금액 없이 계약 단계 저장',w.text('#f_err')+w.text('#toast'));
await w.click(btn(card('통신 사업'),'수정')); await w.set('#f_status','확정'); await w.set('#f_start','2027-01-01'); await w.set('#f_end','2027-02-28'); await w.click('#f_save_btn'); chk(w.text('#toast').includes('금액을 입력'),'선투자가 아니면 확정 단계부터 금액 필수(종전과 같음)'); w.ctx.closeForm();
const h0=await val('select count(*)::int from sales_history'), d0=w.dialogs.length; await w.click(btn(card('증권사 사업'),'수정')); await w.set('#f_route','PTY-003'); await w.set('#f_industry','IN-001'); await w.click('#f_save_btn'); await w.idle();
x=await n("select target,old_value o,new_value v from sales_history where pipeline_id='PL-2026-001' order by hist_id"); chk((await pl('PL-2026-001')).r==='PTY-003'&&x.length===2&&x[0].target==='통로 회사'&&x[0].v==='가나아이티'&&x[1].v==='증권'&&w.dialogs.length===d0,'AT-CL-24 세 칸 변경은 이력에 이름으로 기록, 변경 사유는 묻지 않음',x);
await w.click(btn(card('증권사 사업'),'수정')); await w.set('#f_industry','IN-002'); await w.click('#f_save_btn'); await w.idle(); x=await n("select old_value o,new_value v from sales_history where pipeline_id='PL-2026-001' and target='업종' order by hist_id"); chk(x.length===2&&x[1].o==='증권'&&x[1].v==='공공','업종 정정: 이전 값이 이력에 남음',x);
chk((await val("select contract_amount::text from sales_project where project_id='PRJ-2026-001'"))==='100000000','프로젝트 계약금액은 그대로');
// 동시 수정: 입력한 값이 남고 저장이 거절된다
await w.click(btn(card('통신 사업'),'수정')); await w.set('#f_route','PTY-003'); await db.exec("update sales_pipeline set memo='다른 사람' where pipeline_id='PL-2026-003'"); await w.click('#f_save_btn'); await w.idle();
chk(w.text('#f_err').includes('먼저 저장')&&w.$('#f_route').value==='PTY-003'&&w.$('#f_save_btn').disabled,'다른 사용자가 먼저 저장: 입력한 통로 회사가 남고 저장 버튼 꺼짐',w.text('#f_err')); w.ctx.closeForm(); noErr(w,'사업기회'); w.close();

// ── 3. 분류 한 번에 채우기 ──
const csv='\uFEFF사업기회 번호,사업기회,통로 회사,업종,선투자,근거,확인 필요\r\nPL-2026-001,증권사 사업,마바서치,증권,아니오,"메모, 경로 기재",\r\nPL-2026-002,공공 사업,처음보는회사,공공,예,이름만 확인,확인 필요\r\nPL-2026-003,통신 사업,(주)가나아이티,통신,아니오,계약 창구와 같음,\r\nPL-2026-999,없는 사업,가나아이티,증권,아니오,,\r\n';
w=await open('A','pipeline.html'); chk(w.$('#btnBulk').style.display!=='none','대표: 「분류 한 번에 채우기」 표시'); await w.click('#btnBulk'); await w.idle();
chk(w.$$('#bfBody tr[data-bf]').length===4&&w.$('#bfSave').disabled&&w.text('#bfWhy').includes('변경된 내용이 없습니다'),'AT-CL-25 표에 전체 사업기회, 바뀐 내용이 없으면 저장 꺼짐과 사유',w.text('#bfWhy'));
await w.ctx.bfFile({files:[{text:async()=>csv}],value:'x'}); const tr=id=>w.$(`#bfBody tr[data-bf="${id}"]`);
chk(w.text('#bfMsgs').includes('PL-2026-999')&&w.text('#bfMsgs').includes('처음보는회사')&&w.text('#bfMsgs').includes('아직 저장되지 않았습니다')&&(await pl('PL-2026-002')).i===null,'초안 불러오기: 안내 · 없는 번호 · 새로 등록할 거래처 표시, 저장 전에는 DB 그대로',w.text('#bfMsgs'));
chk(tr('PL-2026-001').querySelector('[data-k="route"]').value==='PTY-003'&&tr('PL-2026-001').querySelector('[data-k="industry"]').value==='IN-002'&&tr('PL-2026-001').querySelector('[data-k="pre"]').value==='N','AT-CL-26 이미 저장된 값은 초안이 바꾸지 않고 빈 칸만 채움');
chk(tr('PL-2026-003').querySelector('[data-k="route"]').value==='PTY-003'&&tr('PL-2026-002').classList.contains('wait')&&w.$('#bfSave').textContent==='2건 저장'&&w.text('#bfWhy').includes('1건은 저장하지 않습니다'),'AT-CL-27 「확인 필요」 줄은 확인 표시 전까지 저장 대상이 아님',w.$('#bfSave').textContent+' / '+w.text('#bfWhy'));
await w.click('#bfSave'); await w.idle(); chk((await pl('PL-2026-003')).i==='IN-003'&&(await pl('PL-2026-001')).p==='N'&&(await pl('PL-2026-002')).r===null&&w.$('#bulkModal').classList.contains('open')&&w.$$('#bfBody tr.wait').length===1,'확인한 건만 저장하고 나머지는 창에 남음',w.text('#bfErr'));
await w.click(tr('PL-2026-002').querySelector('[data-k="ok"]')); chk(w.$('#bfSave').textContent==='1건 저장'&&!w.$('#bfSave').disabled,'「확인함」 선택 뒤 저장 가능',w.$('#bfSave').textContent); await w.click('#bfSave'); await w.idle(); x=await pl('PL-2026-002');
chk(x.i==='IN-002'&&x.p==='Y'&&(await val(`select name||'/'||roles from hr_party where party_id='${x.r}'`))==='처음보는회사/통로 회사'&&!w.$('#bulkModal').classList.contains('open'),'AT-CL-28 없는 통로 회사는 저장할 때 등록, 모두 저장하면 창 닫힘',x);
chk((await val("select count(*)::int from sales_pipeline where route_party_id is null or industry is null or is_preinvest is null"))===0,'완료 기준: 모든 사업기회의 통로 · 업종 · 선투자가 채워짐');
await w.click('#btnBulk'); await w.idle(); await w.set(tr('PL-2026-003').querySelector('[data-k="pre"]'),'Y'); await db.exec("update sales_pipeline set memo='또 다른 사람' where pipeline_id='PL-2026-002'"); await w.set(tr('PL-2026-002').querySelector('[data-k="industry"]'),'IN-001'); await w.click('#bfSave'); await w.idle();
chk(w.text('#bfErr').includes('먼저 저장')&&w.$('#bfSave').disabled&&(await pl('PL-2026-003')).p==='N','한 건이라도 먼저 저장되었으면 전부 저장하지 않고 사유 표시',w.text('#bfErr')); await w.click('#bfReload'); await w.idle();
chk(tr('PL-2026-003').querySelector('[data-k="pre"]').value==='Y'&&tr('PL-2026-002').querySelector('[data-k="industry"]').value==='IN-002'&&!w.$('#bfSave').disabled,'다시 불러오기: 바뀌지 않은 건의 입력은 남고, 먼저 저장된 건은 최신 내용'); noErr(w,'분류 한 번에 채우기'); w.close();
w=await open('MG','pipeline.html'); await w.click(w.$$('.opp-card')[0].querySelectorAll('button').find(b=>b.textContent.includes('상세 보기'))); chk(w.$('#f_route').disabled&&w.$('#f_save_btn').disabled&&w.text('#f_save_why').includes('보기 권한')&&w.$('#btnBulk').style.display==='none','보기 권한: 세 칸과 저장이 꺼지고 사유 표시, 한 번에 채우기 숨김'); noErr(w,'보기 권한 사업기회'); w.close();

// ── 4. 거래처 관리 ──
w=await open('H','party.html'); chk(w.$('#fRole').options.map(o=>o.textContent).join('|')==='전체 구분|통로 회사|계약 창구|최종 고객|매입처|경로'&&w.$$('#pfRoles .hr-chip').map(c=>c.textContent).join('|')==='통로 회사|계약 창구|최종 고객|매입처','AT-CL-29 거래처: 구분 네 가지(새 거래처에는 경로 없음)',w.$$('#pfRoles .hr-chip').map(c=>c.textContent).join('|'));
chk(w.text('#pfBandHelp').includes('13,000,000')&&w.text('#partyList').includes('사업기회 2'),'단가대 경계 안내와 사업기회 건수',w.text('#pfBandHelp'));
await w.click('#btnNewParty'); await w.set('#pfName','새매입처'); await w.click(w.$$('#pfRoles .hr-chip')[3]); await w.set('#pfBand','공공'); await w.click('#btnSaveParty'); await w.idle(); x=(await n("select roles,rate_band from hr_party where name='새매입처'"))[0]; chk(!!x&&x.roles==='매입처'&&x.rate_band==='공공','거래처 등록: 구분과 단가대 저장',x||w.text('#pfMsg'));
w.ctx.pickParty('PTY-003'); await w.set('#pfBand','컨설팅펌'); await w.click('#btnSaveParty'); await w.idle(); chk((await val("select rate_band||'/'||roles from hr_party where party_id='PTY-003'"))==='컨설팅펌/통로 회사,계약 창구','거래처 수정: 단가대만 바꿔도 구분은 그대로',w.text('#pfMsg'));
await w.click('#btnDeleteParty'); await w.idle(); chk(w.text('#pfMsg').includes('사업기회 2건')&&(await val("select count(*)::int from hr_party where party_id='PTY-003'"))===1,'AT-CL-30 사업기회가 쓰는 거래처는 삭제하지 않고 사용 건수 표시',w.text('#pfMsg')); noErr(w,'거래처 관리'); w.close();

// ── 5. 인력 의뢰 → 사업기회 ──
w=await open('H','request-detail.html','?id=REQ-2026-001'); chk(!w.$('#btnPromote').disabled&&w.text('#promoteHelp').includes('이미 등록된 사업기회에는 지금 연결'),'AT-CL-31 인터뷰 전에도 승격 창을 열 수 있음',w.text('#promoteHelp'));
chk(w.$$('#spChips [data-sp]').length===2&&w.text('#spChips').includes('마바서치'),'매입처로 구분한 거래처가 발송 대상으로 표시',w.text('#spChips')); chk(w.$('#fClientParty').options.map(o=>o.textContent).join('|').includes('사아생명'),'고객사 연결 선택지: 최종 고객 · 계약 창구');
await w.click('#btnPromote'); await w.idle(); chk(w.$('input[value="new"]').disabled&&w.$('input[value="link"]').checked&&w.$('#prmNew').style.display==='none'&&w.text('#promotePanel').includes('후보가 인터뷰 단계에 들어간 뒤 가능'),'인터뷰 전: 새로 만들기는 꺼지고 사유 표시, 연결만 가능');
await db.exec("update sales_pipeline set route_party_id=null where pipeline_id='PL-2026-003'"); await w.set('#prmSel','PL-2026-003'); await w.click('#prmDo'); await w.idle(); chk((await val("select pipeline_id from hr_request where request_id='REQ-2026-001'"))==='PL-2026-003'&&(await pl('PL-2026-003')).r==='PTY-003','AT-CL-32 인터뷰 전에 기존 사업기회에 연결, 빈 통로 회사는 요청자로 채움',w.text('#prmMsg')); noErr(w,'의뢰 상세(연결)'); w.close();
w=await open('H','request-detail.html','?id=REQ-2026-002'); await w.click('#btnPromote'); await w.idle(); chk(w.$('input[value="new"]').checked&&w.$('#prmRoute').value==='가나아이티'&&w.$('#prmRoute').disabled&&w.$('#prmClient').value===''&&w.$('#prmInd').value==='증권','AT-CL-33 인터뷰 뒤: 통로 회사 = 요청자, 계약 창구는 빈칸, 업종은 요청 라인에서 미리 선택',[w.$('#prmRoute')&&w.$('#prmRoute').value,w.$('#prmInd')&&w.$('#prmInd').value]);
await w.click('#prmDo'); await w.idle(); x=await pl(await val("select pipeline_id from hr_request where request_id='REQ-2026-002'")); chk(!!x&&x.r==='PTY-003'&&x.i==='IN-001'&&x.client==='','완료 기준: 의뢰를 사업기회로 올리면 통로 회사가 자동 입력됨',x||w.text('#prmMsg')); noErr(w,'의뢰 상세(승격)'); w.close();

// ── 6. 설정 ──
w=await open('A','settings.html'); await w.idle(); const sel=w.$$('#ctIndustry .code-row select'); chk(sel.length===4&&sel[0].value==='금융'&&sel[1].value==='공공'&&sel[2].value==='일반 기업','AT-CL-34 코드 관리: 업종마다 분야 선택',sel.map(s=>s.value)); chk(w.$$('#ctRole .code-row select').length===0,'역할 등 다른 코드에는 분야 칸이 없음');
await w.set(sel[2],'공공'); await w.click(w.$$('button').find(b=>b.textContent.includes('코드 전체 저장'))); await w.idle(); chk((await val("select sector from hr_code where code_id='IN-003'"))==='공공'&&(await val("select sector from hr_code where code_id='IN-001'"))==='금융','코드 전체 저장: 바꾼 분야만 변경',w.text('#toast'));
chk(w.$('#std_band_consulting').value==='13,000,000'&&w.$('#std_margin_finance').value==='10'&&w.$('#std_preinvest_limit').value===''&&w.$('#stdSave').disabled,'수주 기준: 처음 값과 빈 한도, 바뀐 내용이 없으면 저장 꺼짐'); await w.set('#std_band_finance','14000000'); chk(w.$('#std_band_finance').value==='14,000,000'&&w.$('#stdSave').disabled&&w.text('#stdWhy').includes('커야 합니다'),'수주 기준: 쉼표 즉시 표시, 순서가 맞지 않으면 사유',w.text('#stdWhy'));
await w.set('#std_band_finance','9000000'); await w.click('#stdSave'); await w.idle(); chk((await val("select setting_value from app_setting where setting_key='std.band_finance'"))==='9000000'&&w.$('#stdSave').disabled,'수주 기준 저장',w.text('#stdWhy')); noErr(w,'설정'); w.close();

// ── 7. 이전 구분 이름이 남은 자료(예전 백업 복원 등)도 같은 화면에서 동작 ──
await db.exec("update hr_party set roles='서치업체,개인' where party_id='PTY-004'"); w=await open('H','request-detail.html','?id=REQ-2026-001'); chk(w.text('#spChips').includes('마바서치'),'이전 이름(서치업체)이 남은 거래처도 발송 대상에 표시'); w.close();
console.log(fail?`SOME FAILED (${cnt-fail}/${cnt})`:`ALL OK (${cnt})`); process.exit(fail?1:0);
