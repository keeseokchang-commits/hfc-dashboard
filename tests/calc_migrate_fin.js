// tests/calc_migrate_fin.js — 자금 데이터 이전 도구의 계산(js/migrate-fin.js)만 단독으로 확인한다(Phase 4 설계서 §6, AT-FM-01·02). DOM·통신 없음.
const S=require('../js/schema.js'), M=require('./_migrate/migrate-fin.js'), F=require('./_fin_fixture.js');
const res=[]; const chk=(c,label)=>res.push({ok:!!c,label});
const col=(k,name)=>M.fmCols(k).find(c=>c.name===name);
const checkAll=d=>{ const c={}; M.FM_KEYS.forEach(k=>{ c[k]=k==='SET'?M.fmSetCheck(d.S10):M.fmCheck(k,d[k]); }); return c; };
const idx=(k,h)=>S.HEADERS[k].indexOf(h);
const setCell=(d,k,rowNo,h,v)=>{ const r=d[k][rowNo-1]; while(r.length<=idx(k,h)) r.push(''); r[idx(k,h)]=v; };
const sheetOf=c=>Object.fromEntries(M.FM_KEYS.map(k=>[k,c[k].rows]));
const tot=(t,name)=>t.find(x=>x[0]===name)[1];

// ── 정의 ──
chk(M.FM_KEYS.length===11&&M.FM_KEYS[M.FM_KEYS.length-1]==='SET'&&!M.FM_KEYS.includes('S08'),'이전 대상 11개(자금 시트 10 + 자금 코드 · 설정값). 월 실적(S08)은 대상이 아님');
chk(S.FIN_DB_GROUPS.flatMap(g=>g.keys).slice().sort().join()===M.FM_KEYS.slice().sort().join()&&S.FIN_DB_GROUPS.length===6,'화면의 묶음 6개가 11개 표를 빠짐없이 한 번씩 담음');
chk(S.FIN_DB_ORDER.every(k=>S.FIN_DB[k].pk===S.HEADERS[k][0]&&Object.keys(S.FIN_DB[k].types).concat(S.FIN_DB[k].req,S.FIN_DB[k].proj?[S.FIN_DB[k].proj]:[]).every(c=>S.HEADERS[k].includes(c))),'기본키 = 시트의 첫 열, 형식 · 필수 · 프로젝트 열이 모두 시트의 열에 있음');
chk(S.FIN_DB_ORDER.filter(k=>S.FIN_DB[k].match).every(k=>S.HEADERS[k].includes('matched_txn_id'))&&S.FIN_DB_ORDER.filter(k=>S.HEADERS[k].includes('matched_txn_id')).every(k=>S.FIN_DB[k].match),'대사 연결 열이 있는 표 = match 표(매출 · 매입 · 고정비 · 지급 스케줄)');
chk(new Set(M.FM_KEYS.map(M.fmTable)).size===11&&M.FM_KEYS.every(k=>/^fin_[a-z_]+$/.test(M.fmTable(k))),'표 이름 11개가 서로 다르고 fin_ 로 시작');
// ── 한 칸 ──
chk(M.fmCell(col('S04','tax_invoice_amt'),'11,000,000').v==='11000000'&&M.fmCell(col('S04','tax_invoice_amt'),'').v===''&&!M.fmCell(col('S04','tax_invoice_amt'),'1100만').ok&&!M.fmCell(col('S04','tax_invoice_amt'),'1000.5').ok,'금액: 쉼표 제거, 빈 값은 빈 값 그대로(0 으로 채우지 않음), 글자 · 소수는 형식 불일치');
chk(M.fmCell(col('S04','tax_invoice_amt'),'-500,000').v==='-500000'&&M.fmCell(col('S04','tax_invoice_amt'),'0').v==='0','금액: 음수와 0 은 그대로');
chk(M.fmCell(col('S05','mm'),'0.550').v==='0.55'&&M.fmCell(col('S09','accuracy_pct'),'95.0').v==='95'&&!M.fmCell(col('S05','mm'),'0.5MM').ok,'숫자(M/M · 정합도): 숫자로 통일, 글자는 형식 불일치');
chk(M.fmCell(col('S04','invoice_date'),'2026-11-28').ok&&!M.fmCell(col('S04','invoice_date'),'2026-02-30').ok&&!M.fmCell(col('S04','invoice_date'),'2026.11.28').ok&&!M.fmCell(col('S04','invoice_date'),'2026-11-28 10:00').ok,'날짜: YYYY-MM-DD 만, 없는 날짜는 형식 불일치');
chk(M.fmCell(col('S04','year_month'),'2026-11').ok&&!M.fmCell(col('S04','year_month'),'2026-13').ok&&!M.fmCell(col('S04','year_month'),'2026-1').ok,'연-월: YYYY-MM 만');
chk(M.fmCell(col('S08_DETAIL','txn_date'),'2026-11-30 15:30:00').v==='2026-11-30 15:30:00'&&M.fmCell(col('S08_DETAIL','txn_date'),'2026-12-10').ok&&!M.fmCell(col('S08_DETAIL','txn_date'),'11/30 15:30').ok,'통장 거래 일시: 날짜로 시작하면 시분초까지 글자 그대로, 날짜만 있는 값 허용');
chk(M.fmCell(col('S04','recv_actual_date'),'2026-10-07 14:05:11').v==='2026-10-07 14:05:11'&&M.fmCell(col('S05','pay_actual_date'),'2026-08-03 09:30:29').ok&&M.fmCell(col('S06','pay_actual_date'),'2026-11-25 10:02:11').ok&&M.fmCell(col('S15','pay_actual_date'),'2026-12-10').ok&&!M.fmCell(col('S04','recv_actual_date'),'10/07 14:05').ok,'v4.7.1 실제 입금일 · 실제 지급일: 통장 거래의 일시(시분초)를 글자 그대로, 날짜만 있는 값도 허용 — 통장 대사가 적는 값이다');
chk(['S04','S05','S06','S15'].every(k=>M.fmCols(k).filter(c=>/_actual_date$/.test(c.name)).every(c=>c.type==='dtp'))&&M.fmCell(col('S04','invoice_date'),'2026-11-28 10:00').ok===false&&M.fmCell(col('S13','paid_date'),'2026-10-23').ok,'실제 입금 · 지급일 열 4개는 일시, 발행일 · 예정일 · 납부일은 날짜');
chk(M.fmCell(col('S04','memo'),' 앞뒤 공백 ').v===' 앞뒤 공백 '&&M.fmCell(col('S04','revenue_id'),' REV-2026-001 ').v==='REV-2026-001'&&M.fmCell(col('S04','memo'),'   ').v==='','글자는 그대로, 번호는 앞뒤 공백 제거, 공백뿐인 글자는 빈 값');
chk(M.fmCell(col('S15','pay_type'),'고용산재').ok&&M.fmCell(col('S05','cost_type'),'인건비(계산서없음)').ok,'상태 · 구분 열은 글자 그대로(화면이 조합하는 값을 거절하지 않음)');
// ── 정상 자료 ──
let d=F.make(), c=checkAll(d);
chk(M.FM_KEYS.every(k=>c[k].issues.length===0)&&M.FM_KEYS.every(k=>c[k].rows.length===F.EXPECT[k]),'정상 자료: 수정 필요 0건, 표별 이전 대상 행 수'+JSON.stringify(Object.fromEntries(M.FM_KEYS.map(k=>[k,c[k].rows.length]))));
chk(c.S04.skipped===1&&c.S04.n===4&&c.S08_DETAIL.skipped===1,'번호가 빈 줄은 건너뛰고 건수를 셈(완전히 빈 줄은 세지 않음)');
chk(c.S09.rows[1].act_balance===''&&c.S13.rows[1].actual_payment===''&&c.S05.rows[0].unit_price===''&&c.S06.rows[1].vat_amt==='0','빈 금액은 빈 값으로, 0 은 0 으로 구분해 이전(실잔액 · 실납부액 · 단가)');
chk(c.S04.rows[3].memo==="삭제된 프로젝트, '따옴표' \"큰따옴표\"\n줄바꿈"&&c.S17.rows[0].items_json.startsWith('[["선금"'),'따옴표 · 줄바꿈 · JSON 글자 그대로');
chk(c.SET.rows.length===17&&c.SET.moved===4&&c.SET.skipped===1&&c.SET.rows.map(r=>r.sort).join()===Array.from({length:17},(_,i)=>i+1).join(),'자금 코드 · 설정값: 이미 옮긴 줄 4개(인력 코드 2 · 계산 설정 1 · 인력 설정값 1) 제외, 항목 키가 빈 줄 건너뜀, 순서 = 시트의 줄 순서');
chk(c.SET.rows.some(r=>r.sid==='hr_setting/payout_pay_biz')&&c.SET.rows.some(r=>r.sid==='hr_setting/lab_ins_from')&&!c.SET.rows.some(r=>r.setting_key==='mm_round_digit'||r.setting_key==='short_tenure_months'||r.category==='role'),'설정 분류(hr_setting) 가운데 지급일 규칙 · 일괄 적용 시작일은 이전 대상, 계산 설정 · 인력 설정값은 제외');
chk(c.SET.rows.find(r=>r.setting_key==='legacy_key').sid==='/legacy_key'&&c.SET.rows.find(r=>r.setting_key==='legacy_key').category==='','분류가 없는 옛 줄도 이전(sid = /항목 키)');
chk(S.S10_CODE_CATS.filter(x=>!S.HR_CODE_DB.cats.includes(x)).length===7&&['txn_type','fixed_item','change_reason','skill_tag'].every(cat=>c.SET.rows.some(r=>r.category===cat)),'자금 코드 7종은 이전 대상(거래 유형 · 고정비 항목 · 변경 사유 · 기술 태그 등)');
// ── 그대로 이전하는 항목 ──
let keep=M.fmKeep(c,new Set(F.PROJECTS));
chk(keep.orphan.length===2&&keep.orphan.every(x=>x.text.includes('PRJ-2026-999'))&&keep.orphan.map(x=>x.key).join()==='S04,S05'&&!keep.projSkipped,'프로젝트가 없는 행 2건(매출 1 · 매입 1) — 목록만, 이전은 그대로');
chk(keep.ghost.length===1&&keep.ghost[0].key==='S04'&&keep.ghost[0].text.includes('TXN-20261031-009'),'통장 거래가 없는 대사 연결 1건');
chk(keep.nocode.length===2&&keep.nocode.map(x=>x.key).sort().join()==='S06,S08_DETAIL'&&keep.badcode.length===1&&keep.badcode[0].text.includes('FX-099'),'코드가 없는 이름 2건(고정비 「보험료」 · 통장 거래 「기타비용」), 설정에 없는 코드 1건(FX-099)');
chk(M.fmKeep(c,null).projSkipped&&M.fmKeep(c,null).orphan.length===0,'프로젝트 번호를 읽지 못하면 프로젝트 점검만 건너뜀');
chk(M.fmCanRun({issues:[],checked:c},'sheet').ok,'그대로 이전하는 항목만 있으면 「이전 실행」 가능');
// ── 수정이 필요한 값 ──
d=F.make(); setCell(d,'S04',2,'tax_invoice_amt','1100만'); setCell(d,'S06',3,'payment_date','2026/12/10'); setCell(d,'S02',2,'year_month','2026-11월'); d.S05.push(d.S05[1].slice()); d.S08_DETAIL[2][idx('S08_DETAIL','txn_date')]='';
d.S10.push(['임대료','','','fixed_item','','FX-009','Y']);
c=checkAll(d); let issues=M.FM_KEYS.flatMap(k=>c[k].issues);
chk(issues.some(x=>x.key==='S04'&&x.type==='format'&&x.row===2&&x.col==='tax_invoice_amt'&&x.val==='1100만')&&c.S04.rows.length===3,'AT-FM-01 금액 형식 불일치: 시트 · 행 · 열 · 값 표시, 그 행은 이전 대상에서 빠짐');
chk(issues.some(x=>x.key==='S06'&&x.col==='payment_date'&&x.msg.includes('날짜 형식'))&&issues.some(x=>x.key==='S02'&&x.col==='year_month'),'AT-FM-01 날짜 · 연-월 형식 불일치');
chk(issues.some(x=>x.key==='S05'&&x.type==='dup'&&x.val==='COST-2026-001'&&x.msg.includes('2행과 같은 번호')),'AT-FM-01 번호 중복');
chk(issues.some(x=>x.key==='S08_DETAIL'&&x.col==='txn_date'&&x.msg==='값을 입력'),'AT-FM-01 통장 거래 일시가 빈 행');
chk(issues.some(x=>x.key==='SET'&&x.type==='dup'&&x.val==='임대료'),'AT-FM-01 설정 시트의 같은 분류 · 같은 항목 중복');
chk(!M.fmCanRun({issues,checked:c},'sheet').ok&&M.fmCanRun({issues,checked:c},'sheet').why.includes('수정이 필요한 값 '+issues.length+'건'),'수정이 필요한 값이 있으면 「이전 실행」 꺼짐과 사유');
chk(!M.fmCanRun(null,'sheet').ok&&M.fmCanRun(null,'sheet').why.includes('미리보기')&&!M.fmCanRun({issues:[]},'db').ok&&M.fmCanRun({error:'x',issues:[]},'sheet').why.includes('읽지 못했습니다'),'「이전 실행」 꺼진 사유: 미리보기 전 · 전환 확정 뒤 · 시트 읽기 실패');
{ const e=M.fmCheck('S04',[]), h=M.fmCheck('S04',[['project_id','memo'],['PRJ-1','x']]), s=M.fmSetCheck([['setting_value'],['1']]);
  chk(e.issues[0].type==='header'&&h.issues[0].type==='header'&&h.issues[0].col==='revenue_id'&&s.issues[0].type==='header','열 이름 줄이 없거나 번호 열이 없는 시트는 열 이름 줄 확인 필요로 표시'); }
{ const x=M.fmCheck('S06',[['fixed_id','year_month','amount','새 열'],['FIX-1','2026-12','1,000','?']]);
  chk(x.issues.length===0&&x.rows[0].amount==='1000'&&x.rows[0].item_code===''&&x.notes.some(n=>n.includes('시트에 없는 열'))&&x.notes.some(n=>n.includes('이전하지 않는 열 1개: 새 열')),'시트에 없는 열은 빈 값으로, 정의에 없는 열은 이전하지 않고 알림'); }
// ── DB 로 보낼 모양 · 대조 ──
d=F.make(); c=checkAll(d); const sheet=sheetOf(c);
{ const p=M.fmPayload('S09',sheet.S09); chk(p[1].act_balance===null&&p[1].diff_cause===null&&p[0].act_balance==='35400000'&&Object.keys(p[0]).join()===S.HEADERS.S09.join(),'DB 로 보낼 모양: 빈 값은 null, 열 = 시트의 열'); }
chk(Object.keys(M.fmPayload('SET',sheet.SET)[0]).join()===S.FIN_SET_DB.cols.join(),'자금 코드 · 설정값의 열 = 정의의 열(sid · sort 포함)');
// DB 가 돌려주는 모양(정수 · 숫자 = 숫자, 빈 값 = null)
const toDb=sh=>Object.fromEntries(M.FM_KEYS.map(k=>[k,M.fmPayload(k,sh[k]).map(r=>{ const o={}; M.fmCols(k).forEach(cc=>{ const v=r[cc.name]; o[cc.name]=v===null?null:(cc.type==='int'||cc.type==='num')?Number(v):v; }); return o; })]));
let cmp=M.fmCompare(sheet,toDb(sheet));
chk(cmp.ok&&cmp.countOk&&cmp.cellOk&&cmp.totalOk&&cmp.totals.length===25,'AT-FM-02 대조: 행 수 · 모든 행의 모든 열 · 업무 합계(25항목) 전부 일치');
const t=M.fmTotals(sheet);
chk(tot(t,'매출 공급가액 합계')===38000000&&tot(t,'매출 부가세 합계')===3800000&&tot(t,'매출 수금 예정액 합계')===41800000&&tot(t,'매출 발행 건수')===3&&tot(t,'매출 입금완료 건수')===3&&tot(t,'매출 대사 연결 건수')===3,'업무 합계: 매출(공급가액 · 부가세 · 수금 예정액 · 발행 · 입금완료 · 대사 연결)');
chk(tot(t,'매입 금액 합계')===15850000&&tot(t,'매입 수취 건수')===1&&tot(t,'매입 지급완료 건수')===1&&tot(t,'고정비 금액 합계')===4800000&&tot(t,'고정비 지급완료 건수')===1,'업무 합계: 매입 · 고정비');
chk(tot(t,'통장 입금 합계')===24200000&&tot(t,'통장 출금 합계')===17219000&&tot(t,'통장 마지막 거래의 잔액')===28631000,'업무 합계: 통장 입금 · 출금 · 마지막 거래의 잔액(거래 일시 순)');
chk(tot(t,'지급 스케줄 세전 합계')===18231000&&tot(t,'지급 스케줄 공제 합계')===728120&&tot(t,'지급 스케줄 실지급 합계')===17502880&&tot(t,'지급 스케줄 회사 부담 합계')===461600&&tot(t,'지급 스케줄 확정 건수')===2&&tot(t,'지급 스케줄 지급완료 건수')===1,'업무 합계: 지급 스케줄(세전 · 공제 · 실지급 · 회사 부담 · 확정 · 지급완료) — 2027년 지급분 포함');
chk(tot(t,'부가세 납부 예정 합계')===2400000&&tot(t,'부가세 실납부 합계')===870000,'업무 합계: 부가세 납부 예정 · 실납부');
{ const db=toDb(sheet); db.S04[0].tax_invoice_amt=11000001; db.S06.pop(); db.S09[1].act_balance=0; db.S15.push({...db.S15[0],payout_id:'PO-EXTRA'});
  cmp=M.fmCompare(sheet,db);
  chk(!cmp.ok&&!cmp.countOk&&!cmp.cellOk&&!cmp.totalOk,'값 · 행 수가 다르면 세 단계 모두 차이');
  chk(cmp.tabs.S04.diffs.some(x=>x.id==='REV-2026-001'&&x.col==='tax_invoice_amt'&&x.sheet==='11000000'&&x.db==='11000001')&&cmp.tabs.S06.diffs.some(x=>x.col==='(행)'&&x.db==='없음')&&cmp.tabs.S15.diffs.some(x=>x.id==='PO-EXTRA'&&x.sheet==='없음'),'AT-FM-02 차이: 표 · 번호 · 열 · 양쪽 값 표시(값 차이, DB 에 없는 행, DB 에만 있는 행)');
  chk(cmp.tabs.S09.diffs.some(x=>x.id==='2026-12'&&x.col==='act_balance'&&x.sheet===''&&x.db==='0'),'빈 값이 0 으로 바뀌면 차이로 표시(실잔액)');
  chk(cmp.totals.find(x=>x.name==='매출 공급가액 합계').ok===false&&cmp.totals.find(x=>x.name==='고정비 금액 합계').ok===false&&cmp.totals.find(x=>x.name==='통장 입금 합계').ok===true,'업무 합계: 달라진 항목만 차이'); }
// ── 묶음 요약 ──
{ const g=M.fmGroupSummary({checked:c,issues:[]},Object.fromEntries(M.FM_KEYS.map(k=>[k,F.EXPECT[k]])));
  chk(g.length===6&&g[0].name==='매출 · 매입 · 마일스톤'&&g[0].sheetN===8&&g[0].moveN===8&&g[0].dbN===8&&g[3].moveN===4&&g[5].moveN===17,'묶음 요약: 시트 행 수 · 이전 대상 · DB 행 수');
  const g0=M.fmGroupSummary(null,null); chk(g0.every(x=>x.sheetN===null&&x.moveN===null&&x.dbN===null),'미리보기 전: 값 없음'); }

module.exports={summary(){ const fail=res.filter(r=>!r.ok); return {total:res.length,pass:res.length-fail.length,fail:fail.length,failures:fail}; }};
if(require.main===module){ res.forEach(r=>console.log((r.ok?'ok   ':'FAIL ')+r.label)); const f=res.filter(r=>!r.ok).length; console.log(res.length-f+'/'+res.length); process.exit(f?1:0); }
