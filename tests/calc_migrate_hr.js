// tests/calc_migrate_hr.js — 인력 데이터 이전 도구의 계산(js/migrate-hr.js)만 단독으로 확인한다(Phase 3 설계서 §6, AT-HM-01·02). DOM·통신 없음.
const S=require('../js/schema.js'), M=require('./_migrate/migrate-hr.js'), F=require('./_hr_fixture.js');
const res=[]; const chk=(c,label)=>res.push({ok:!!c,label});
const col=(k,name)=>M.hmCols(k).find(c=>c.name===name);
const codeMapOf=d=>S.hrCodeMapOf(d.S10.slice(1).map(r=>Object.fromEntries(d.S10[0].map((h,i)=>[h,r[i]??'']))));
const checkAll=d=>{ const map=codeMapOf(d), c={}; M.HM_KEYS.forEach(k=>{ c[k]=k==='CODE'?M.hmCodeCheck(d.S10):M.hmCheck(k,d[k],map); }); return c; };
const idx=(k,h)=>S.HEADERS[k].indexOf(h);
const setCell=(d,k,rowNo,h,v)=>{ const r=d[k][rowNo-1]; while(r.length<=idx(k,h)) r.push(''); r[idx(k,h)]=v; };

// ── 정의 ──
chk(M.HM_KEYS.length===19&&M.HM_KEYS[M.HM_KEYS.length-1]==='CODE','이전 대상 19개(인력 시트 18 + 인력 코드)');
chk(S.HR_DB_ORDER.every(k=>Object.values(S.HR_DB[k].ref).every(to=>to===k||S.HR_DB_ORDER.indexOf(to)<S.HR_DB_ORDER.indexOf(k))),'기록 순서: 참조되는 표가 먼저 온다');
chk(S.HR_DB_GROUPS.flatMap(g=>g.keys).slice().sort().join()===M.HM_KEYS.slice().sort().join(),'화면의 묶음 6개가 19개 표를 빠짐없이 한 번씩 담음');
chk(S.HR_DB_ORDER.every(k=>Object.keys(S.HR_DB[k].ref).concat(S.HR_DB[k].req).every(c=>S.HEADERS[k].includes(c))),'참조 · 필수 열이 모두 시트의 열에 있음');
// ── 한 칸 ──
chk(M.hmCell(col('S33','rate_sell'),'12,000,000').v==='12000000'&&M.hmCell(col('S33','rate_sell'),'').v===''&&!M.hmCell(col('S33','rate_sell'),'1200만').ok,'정수: 쉼표 제거, 빈 값 유지(미정과 0 구분), 글자는 형식 불일치');
chk(M.hmCell(col('S37','cnt_new'),'',true).v==='0','건수 열의 빈 값은 0');
chk(M.hmCell(col('S20','career_years_reported'),'12.50').v==='12.5'&&!M.hmCell(col('S20','career_years_reported'),'12년').ok,'소수: 숫자로 통일, 글자는 형식 불일치');
chk(M.hmCell(col('S20','birth_date'),'1980-01-01').ok&&!M.hmCell(col('S20','birth_date'),'1980-02-30').ok&&!M.hmCell(col('S20','birth_date'),'1980.01.01').ok,'날짜: YYYY-MM-DD 만, 없는 날짜는 형식 불일치');
chk(M.hmCell(col('S32','start_ym'),'2027-01').ok&&!M.hmCell(col('S32','start_ym'),'2027-13').ok&&!M.hmCell(col('S32','start_ym'),'2027-1').ok,'연-월: YYYY-MM 만');
chk(M.hmCell(col('S27','updated_at'),'2026-11-02 10:15:30').ok&&M.hmCell(col('S27','updated_at'),'2026-10-10').ok&&M.hmCell(col('S27','updated_at'),'2026-11-02 10:15').ok&&!M.hmCell(col('S27','updated_at'),'2026/11/02').ok,'일시: 날짜만 · 분까지 · 초까지 허용(글자 그대로 보관)');
chk(M.hmCell(col('S31','stage'),' 인터뷰 ').v==='인터뷰'&&M.hmCell(col('S31','stage'),'').ok&&!M.hmCell(col('S31','stage'),'면접').ok&&!M.hmCell(col('S27','is_active'),'예').ok,'정해진 값: 목록의 값 또는 빈 값만');
chk(M.hmCell(col('S27','memo'),' 앞뒤 공백 ').v===' 앞뒤 공백 '&&M.hmCell(col('S27','party_id'),' PTY-001 ').v==='PTY-001'&&M.hmCell(col('S27','memo'),'   ').v==='','글자는 그대로, 번호는 앞뒤 공백 제거, 공백뿐인 글자는 빈 값');
// ── 정상 자료 ──
let d=F.make(), c=checkAll(d);
chk(M.HM_KEYS.every(k=>c[k].issues.length===0)&&M.HM_KEYS.every(k=>c[k].rows.length===F.EXPECT[k]),'정상 자료: 수정 필요 0건, 표별 이전 대상 행 수');
chk(c.S20.skipped===1&&c.S32.n===3,'번호가 빈 줄은 건너뛰고 건수를 셈(완전히 빈 줄은 세지 않음)');
chk(c.S33.converted===1&&c.S33.rows[1].role_codes==='RL-001'&&c.S33.rows[0].role_codes==='RL-001,RL-002'&&c.S23.rows[0].industry==='IN-001','코드 열: 이름은 코드로 변환, 이미 코드뿐인 칸은 그대로');
chk(c.S31.unconv.length===1&&c.S31.unconv[0].val==='인터뷰 탈락'&&c.S31.rows[1].fail_reason_code==='인터뷰 탈락'&&c.S31.issues.length===0,'코드로 바꿀 수 없는 이름: 그대로 이전하고 목록에 남김(이전을 막지 않음)');
chk(c.CODE.rows.length===6&&c.CODE.skipped===1&&c.CODE.rows.map(r=>r.sort).join()==='1,2,3,4,5,6'&&!c.CODE.rows.some(r=>r.category==='txn_type'||r.category==='hr_setting'),'인력 코드: 4개 분류만, 코드 번호 없는 줄 제외, 순서 = 시트의 줄 순서');
chk(M.hmRefs(c).length===0,'정상 자료: 참조 단절 0건');
const pl=M.hmPayload('S32',c.S32.rows); chk(pl[2].closed_state===null&&pl[0].closed_state==='진행'&&Object.keys(pl[0]).join()===S.HEADERS.S32.join(),'DB 로 보내는 값: 빈 값은 null, 열 = 시트의 열');
// ── 문제 자료(AT-HM-01) ──
d=F.make(); d.S27.push(['PTY-003','같은 번호']); setCell(d,'S20',2,'birth_date','80년생'); setCell(d,'S31',2,'stage','면접'); setCell(d,'S36',2,'party_id',''); setCell(d,'S33',2,'headcount','두 명');
c=checkAll(d); const all=M.HM_KEYS.flatMap(k=>c[k].issues);
chk(all.some(x=>x.key==='S27'&&x.type==='dup'&&x.val==='PTY-003'&&x.row===6),'번호 중복: 시트 · 행 · 번호 표시');
chk(all.some(x=>x.key==='S20'&&x.type==='format'&&x.col==='birth_date'&&x.val==='80년생'&&x.row===2)&&all.some(x=>x.key==='S33'&&x.col==='headcount'),'형식 불일치: 시트 · 행 · 열 · 값 표시');
chk(all.some(x=>x.key==='S31'&&x.col==='stage'&&x.msg.includes('추천수령')),'허용값이 아닌 값: 허용하는 값을 안내');
chk(all.some(x=>x.key==='S36'&&x.col==='party_id'&&x.msg==='값을 입력'),'필수 값 누락(담당자의 거래처 번호)');
chk(c.S20.rows.length===2&&c.S20.n===3&&c.S20.ids.has('PSN-0001'),'형식 문제가 있는 행은 이전 대상에서 빠지지만 번호는 「있는 번호」로 남음');
chk(M.hmRefs(c).filter(x=>x.val.includes('PSN-0001')).length===0,'형식 문제로 빠진 상위 행 때문에 하위 행이 참조 단절로 한 번 더 걸리지 않음');
// 참조 단절
d=F.make(); setCell(d,'S31',3,'line_id','LN-0999'); setCell(d,'S20',4,'merged_into','PSN-0777'); setCell(d,'S28',2,'run_id','RUN-00009'); c=checkAll(d); let refs=M.hmRefs(c);
chk(refs.length===3&&refs.every(x=>x.type==='ref')&&refs.some(x=>x.key==='S31'&&x.row===3&&x.val==='CND-00002 → LN-0999'&&x.msg.includes('의뢰 라인'))&&refs.some(x=>x.key==='S20'&&x.val==='PSN-0003 → PSN-0777')&&refs.some(x=>x.key==='S28'&&x.col==='run_id'),'참조 단절: 상위 시트에 없는 번호를 행 · 번호와 함께 표시(후보의 라인, 합친 인력, 파일의 읽기 요청)');
d=F.make(); setCell(d,'S32',2,'pipeline_id','PL-없는번호'); setCell(d,'S25',2,'project_id','PRJ-없는번호'); c=checkAll(d);
chk(M.hmRefs(c).length===0,'영업 자료 번호(사업기회 · 프로젝트)는 참조를 강제하지 않음(삭제 · 포기되어도 번호 유지)');
// 열 이름 줄
d=F.make(); d.S27=[]; c=checkAll(d); chk(c.S27.issues[0].type==='header','빈 시트: 열 이름 줄 확인 필요');
d=F.make(); { const i=idx('S27','memo'); d.S27=d.S27.map((r,n)=>{ const x=r.slice(); if(x.length>i) x.splice(i,1); if(n===0) x.push('사용자가 더한 열'); return x; }); } c=checkAll(d);
chk(c.S27.issues.length===0&&c.S27.notes.some(x=>x.includes('memo'))&&c.S27.notes.some(x=>x.includes('사용자가 더한 열')),'시트에 없는 열은 빈 값으로, 정의에 없는 열은 이전하지 않음(안내만)');
// ── 버튼 판정 ──
chk(M.hmCanRun(null,'sheet').why.includes('미리보기')&&M.hmCanRun({issues:[]},'db').why.includes('확정')&&M.hmCanRun({error:'x',issues:[]},'sheet').why.includes('읽지 못했')&&M.hmCanRun({issues:[]},'sheet').ok,'「이전 실행」 판정: 미리보기 전 · 전환 확정 뒤 · 읽기 실패 · 정상');
chk(M.hmCanRun({issues:[{type:'ref'},{type:'ref'},{type:'ref'}]},'sheet').why==='처리 방법이 정해지지 않은 행이 3건 있어 실행할 수 없습니다. 아래 목록을 확인해 주세요.','참조 단절만 있을 때의 사유 문구');
chk(M.hmCanRun({issues:[{type:'format'},{type:'ref'}]},'sheet').why.includes('수정이 필요한 값 1건')&&M.hmCanRun({issues:[{type:'format'},{type:'ref'}]},'sheet').why.includes('1건 별도'),'수정 필요와 참조 단절이 함께 있을 때의 사유 문구');
// ── 대조(AT-HM-02) ──
d=F.make(); c=checkAll(d); const sheet={}; M.HM_KEYS.forEach(k=>{ sheet[k]=c[k].rows; });
const dbOf=()=>{ const o={}; M.HM_KEYS.forEach(k=>{ const cols=M.hmCols(k); o[k]=M.hmPayload(k,sheet[k]).map(r=>{ const x={}; cols.forEach(q=>{ const v=r[q.name]; x[q.name]=v===null?null:(q.type==='int'||q.type==='num')?Number(v):v; }); return x; }); }); return o; };
let cmp=M.hmCompare(sheet,dbOf()); chk(cmp.ok&&cmp.totals.length===16&&cmp.totals.every(t=>t.ok),'대조: DB 가 돌려주는 모양(숫자 · null)과 전부 일치, 업무 합계 16항목');
chk(cmp.totals.find(t=>t.name.includes('「진행」')).sheet===1&&cmp.totals.find(t=>t.name.includes('상태 없음')).sheet===1&&cmp.totals.find(t=>t.name.includes('「인터뷰」')).sheet===1&&cmp.totals.find(t=>t.name.startsWith('인력 수')).sheet===2&&cmp.totals.find(t=>t.name.startsWith('연락처')).sheet===1&&cmp.totals.find(t=>t.name.startsWith('진행 중 투입')).sheet===1&&cmp.totals.find(t=>t.name.startsWith('거래처')).sheet===4,'업무 합계 값: 의뢰 상태 · 후보 단계 · 인력 수(숨김 제외) · 연락처 보유 · 진행 중 투입 · 거래처');
let dbx=dbOf(); dbx.S20[0].name='다른 이름'; dbx.S29=[]; dbx.S27.push({party_id:'PTY-EXTRA'}); dbx.S31[0].stage='선정'; cmp=M.hmCompare(sheet,dbx);
chk(!cmp.ok&&!cmp.countOk&&!cmp.cellOk&&!cmp.totalOk&&cmp.tabs.S20.diffs[0].id==='PSN-0001'&&cmp.tabs.S20.diffs[0].col==='name'&&cmp.tabs.S29.diffs[0].db==='없음'&&cmp.tabs.S27.diffs.some(x=>x.id==='PTY-EXTRA'&&x.sheet==='없음'),'대조: 값 차이 · DB 에 없는 행 · 시트에 없는 행을 표 · 번호 · 열로 표시');
// ── 묶음 요약 ──
d=F.make(); setCell(d,'S31',3,'line_id','LN-0999'); c=checkAll(d); const pv={checked:c,issues:M.HM_KEYS.flatMap(k=>c[k].issues).concat(M.hmRefs(c)),notes:{}};
const gs=M.hmGroupSummary(pv,{...F.EXPECT}); 
chk(gs.length===6&&gs[2].name==='후보 · 단계 기록'&&gs[2].sheetN===5&&gs[2].moveN===5&&gs[2].issues.ref===1&&gs[3].sheetN===13&&gs[3].converted===1&&gs[1].converted===1&&gs[5].sheetN===6&&gs[0].dbN===5,'묶음 요약: 묶음별 시트 행 수 · 이전 대상 · DB 행 수 · 점검 건수 · 코드 변환 건수');
chk(M.hmGroupSummary(null,null).every(g=>g.sheetN===null&&g.dbN===null),'미리보기 전: 값 없음');

const fail=res.filter(r=>!r.ok);
if(require.main===module){ res.forEach(r=>console.log((r.ok?'ok   ':'FAIL ')+r.label)); console.log(res.length-fail.length+'/'+res.length); process.exit(fail.length?1:0); }
module.exports={summary:()=>({pass:res.length-fail.length,fail:fail.length,total:res.length,failures:fail})};
