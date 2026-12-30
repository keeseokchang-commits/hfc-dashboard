// tests/_fin_fixture.js — 자금 시트 10개 + 설정 시트(S10)의 시험용 자료(v4.7.0). 시트에서 읽은 모양(글자, 쉼표가 든 숫자, 뒤쪽 빈 칸 생략, 빈 줄)으로 만든다.
// 일부러 넣은 것: 쉼표가 든 금액, 빈 금액(0 과 구분), 프로젝트가 없는 매출 · 매입 행, 통장 거래가 없는 대사 연결, 합산 매칭(거래 1건 ↔ 매출 2건), 코드가 없는 거래 유형 이름,
//   설정에 없는 고정비 항목 코드, 2027년 지급분(원천징수율 변경), 통장 거래의 일시가 든 실제 입금 · 지급일(통장 대사가 적는 값), 실잔액이 빈 정합도 줄, 따옴표 · 줄바꿈, 번호가 빈 줄, 이미 DB 로 옮긴 설정 줄(인력 코드 · 계산 설정 · 인력 설정값), 항목 키가 빈 줄.
const S=require('../js/schema.js');
function make(){
  const H=k=>S.HEADERS[k].slice();
  const row=(k,o)=>{ const r=H(k).map(h=>o[h]===undefined?'':String(o[h])); while(r.length&&r[r.length-1]==='') r.pop(); return r; };
  const tab=(k,list)=>[H(k),...list.map(o=>Array.isArray(o)?o:row(k,o))];
  const d={};
  // 설정 시트: [setting_key, setting_value, description, category, updated_at, code_id, is_active]
  d.S10=[H('S10'),
    ['매출입금','','입금','txn_type','2026-11-08','TT-S01','Y'],['매입지급','','출금','txn_type','2026-11-08','TT-S02','Y'],['고정비','','출금','txn_type','2026-11-08','TT-S03','Y'],['세금','','출금','txn_type','','TT-S04','Y'],
    ['임대료','월세,관리비','','fixed_item','2026-11-08','FX-001','Y'],['기본급여','급여','','fixed_item','2026-11-08','FX-002','Y'],['통신비','','','fixed_item','','FX-003','N'],
    ['고객 요청','','','change_reason','','CR-001','Y'],['Java','','','skill_tag','','SK-001','Y'],
    ['kw_revenue','에이생명,비손보','','keyword','2026-10-01'],['payout_pay_biz','1:10','사업소득 지급일 기본','hr_setting'],['lab_ins_from','2027-01-01','','hr_setting'],['base_balance','12,345,678','기초 잔액','parameter'],
    ['report_balance','98,765,432|2026-11-30','기준 잔액','report_balance','2026-12-02'],['rskip:REV-2026-001','2026-12-02','','report_skip','2026-12-02'],
    ['last_schedule_change_at','2026-12-01T03:00:00.000Z','마지막 스케줄 변경 시각','system','2026-12-01'],['legacy_key','분류 없는 옛 줄'],
    // 이미 DB 로 옮긴 줄(이전 대상에서 제외)
    ['PM','','','role','','RL-001','Y'],['보험','','','industry','','IN-001','Y'],['mm_round_digit','3','','hr_setting'],['short_tenure_months','3','','hr_setting'],
    ['','값만 있고 항목 키가 빈 줄','','parameter'],[]];
  d.S04=tab('S04',[
    {revenue_id:'REV-2026-001',project_id:'PRJ-2026-001',year_month:'2026-11',tax_invoice_amt:'11,000,000',cash_recv_amt:'12,100,000',cash_recv_date:'2026-11-30',is_received:'Y',memo:'11월분',vat_amt:'1,100,000',invoice_plan_date:'2026-11-30',invoice_date:'2026-11-28',matched_txn_id:'TXN-20261130-001',recv_actual_date:'2026-11-30 15:30:00'},
    {revenue_id:'REV-2026-002',project_id:'PRJ-2026-001',year_month:'2026-12',tax_invoice_amt:'11000000',cash_recv_amt:'12100000',cash_recv_date:'2026-12-31',is_received:'Y',vat_amt:'1100000',invoice_plan_date:'2026-12-31',invoice_date:'2026-12-01',matched_txn_id:'TXN-20261130-001',recv_actual_date:'2026-11-30'},   // 합산 매칭: 두 달치를 한 번에 입금
    {revenue_id:'REV-2026-003',project_id:'PRJ-2026-001',year_month:'2027-01',tax_invoice_amt:'11000000',cash_recv_amt:'12100000',cash_recv_date:'2027-01-31',is_received:'N',vat_amt:'1100000',invoice_plan_date:'2027-01-31'},
    {revenue_id:'REV-2026-004',project_id:'PRJ-2026-999',year_month:'2026-10',tax_invoice_amt:'5000000',cash_recv_amt:'5500000',cash_recv_date:'2026-10-31',is_received:'Y',memo:"삭제된 프로젝트, '따옴표' \"큰따옴표\"\n줄바꿈",vat_amt:'500000',invoice_date:'2026-10-30',matched_txn_id:'TXN-20261031-009',recv_actual_date:'2026-10-31'},   // 프로젝트 없음 + 통장 거래 없음
    ['','번호가 빈 줄'],[]]);
  d.S05=tab('S05',[
    {cost_id:'COST-2026-001',project_id:'PRJ-2026-001',year_month:'2026-11',cost_type:'외주비',person_name:'',unit_price:'',mm:'',amount:'8,000,000',payment_date:'2026-11-30',vat_amt:'800,000',invoice_plan_date:'2026-11-30',invoice_date:'2026-11-29',matched_txn_id:'TXN-20261130-002',pay_actual_date:'2026-11-30 16:00:00'},
    {cost_id:'COST-2026-002',project_id:'PRJ-2026-001',year_month:'2026-12',cost_type:'인건비(계산서없음)',person_name:'홍길동',unit_price:'7000000',mm:'0.55',amount:'3850000',payment_date:'2027-01-10',memo:'계산서없음',vat_amt:'0'},
    {cost_id:'COST-2026-003',project_id:'PRJ-2026-999',year_month:'2026-10',cost_type:'외주비',amount:'4000000',payment_date:'2026-10-31',vat_amt:'400000'}]);
  d.S17=tab('S17',[{project_id:'PRJ-2026-002',rounds:'3',items_json:'[["선금",30,"2026-12-15"],["중도금",40,"2027-02-15"],["잔금",30,"2027-04-15"]]',updated_at:'2026-12-01'}]);
  d.S15=tab('S15',[
    {payout_id:'PO-PRJ-2026-001-2026-11-BIZ-a1b2',project_id:'PRJ-2026-001',year_month:'2026-11',pay_type:'사업소득',person_name:'홍길동',est_item:'홍길동|2026-11-01|2027-04-30',gross_amt:'7,000,000',withheld_amt:'231,000',ins_emp_amt:'0',employer_amt:'0',net_amt:'6,769,000',payment_date:'2026-12-10',est_status:'확정',date_edited:'',memo:'',matched_txn_id:'',pay_actual_date:'2026-12-10',updated_at:'2026-12-10 09:00'},
    {payout_id:'PO-PRJ-2026-001-2026-11-TAX-a1b2',project_id:'PRJ-2026-001',year_month:'2026-11',pay_type:'원천세',person_name:'원천세 납부 · 홍길동',est_item:'홍길동|2026-11-01|2027-04-30',gross_amt:'231000',net_amt:'231000',payment_date:'2027-01-10',est_status:'확정',updated_at:'2026-12-10 09:00'},
    {payout_id:'PO-PRJ-2026-001-2026-12-BIZ-a1b2',project_id:'PRJ-2026-001',year_month:'2026-12',pay_type:'사업소득',person_name:'홍길동',est_item:'홍길동|2026-11-01|2027-04-30',gross_amt:'7000000',withheld_amt:'154000',ins_emp_amt:'43120',employer_amt:'61600',net_amt:'6802880',payment_date:'2027-01-10',est_status:'추정',date_edited:'Y',memo:'고용산재:적용',updated_at:'2026-12-10 09:00'},   // 2027년 지급분(2.2%)
    {payout_id:'PO-PRJ-2026-001-2026-12-SAL-c3d4',project_id:'PRJ-2026-001',year_month:'2026-12',pay_type:'급여',person_name:'김직원',est_item:'김직원|2026-12-01|2027-03-31',gross_amt:'4000000',withheld_amt:'120000',ins_emp_amt:'180000',employer_amt:'400000',net_amt:'3700000',payment_date:'2027-01-10',est_status:'추정'}]);
  d.S18=tab('S18',[{change_id:'CHG-2026-001',project_id:'PRJ-2026-001',pipeline_id:'PL-2026-001',change_type:'구성변경',target_item:'홍길동',effective_date:'2026-12-16',reason_code:'',reason_memo:'고객 요청으로 기간 단축',status:'적용완료',steps_done:'S12,S15,S04,S05,PRJ',impact_json:'{"S04":[{"revenue_id":"REV-2026-003","tax_invoice_amt":5500000}]}',amend_json:'[]',sell_before:'66000000',sell_after:'60500000',buy_before:'42000000',buy_after:'38500000',created_at:'2026-12-15 14:30'}]);
  d.S06=tab('S06',[
    {fixed_id:'FIX-2026-001',year_month:'2026-11',category:'임대료',amount:'1,500,000',payment_date:'2026-11-25',memo:'',has_tax_invoice:'Y',vat_amt:'150,000',matched_txn_id:'TXN-20261125-001',pay_actual_date:'2026-11-25 10:02:11',item_code:'FX-001'},
    {fixed_id:'FIX-2026-002',year_month:'2026-12',category:'기본급여',amount:'3000000',payment_date:'2026-12-10',has_tax_invoice:'N',vat_amt:'0',item_code:'FX-002'},
    {fixed_id:'FIX-2026-003',year_month:'2026-12',category:'보험료',amount:'200000',payment_date:'2026-12-20',has_tax_invoice:'N'},                         // 코드가 없는 이름
    {fixed_id:'FIX-2026-004',year_month:'2026-12',category:'옛 항목',amount:'100000',payment_date:'2026-12-20',has_tax_invoice:'N',vat_amt:'',item_code:'FX-099'}]);   // 설정에 없는 코드
  d.S13=tab('S13',[
    {vat_id:'VAT-2026-Q3',year:'2026',quarter_code:'Q3',period_start:'2026-07-01',period_end:'2026-09-30',due_date:'2026-10-25',sales_vat:'3,300,000',purchase_vat:'2,400,000',estimated_payment:'900,000',actual_payment:'870,000',paid_date:'2026-10-23',cashflow_reflected:'Y',status:'납부완료',memo:'2기 예정',filing_type:'예정신고',other_deduct_vat:'30000',carry_offset:'0',declared_tax:'870000'},
    {vat_id:'VAT-2026-Q4',year:'2026',quarter_code:'Q4',period_start:'2026-10-01',period_end:'2026-12-31',due_date:'2027-01-25',sales_vat:'2700000',purchase_vat:'1200000',estimated_payment:'1500000',actual_payment:'',cashflow_reflected:'N',status:'집계중',memo:'2기 확정'}]);
  d.S08_DETAIL=tab('S08_DETAIL',[
    {txn_id:'TXN-20261125-001',txn_date:'2026-11-25 10:02:11',description:'월세',inflow_amt:'0',outflow_amt:'1,650,000',balance:'20,000,000',recv:'건물주',branch:'강남',category:'고정비',year_month:'2026-11',type_code:'TT-S03'},
    {txn_id:'TXN-20261130-001',txn_date:'2026-11-30 15:30:00',description:'에이생명',inflow_amt:'24200000',outflow_amt:'0',balance:'44200000',recv:'',branch:'',category:'매출입금',year_month:'2026-11',type_code:'TT-S01'},
    {txn_id:'TXN-20261130-002',txn_date:'2026-11-30 16:00:00',description:'외주 대금',inflow_amt:'0',outflow_amt:'8800000',balance:'35400000',recv:'비아이데이터',category:'매입지급',year_month:'2026-11',type_code:'TT-S02'},
    {txn_id:'TXN-20261210-001',txn_date:'2026-12-10',description:'홍길동 지급',inflow_amt:'0',outflow_amt:'6769000',balance:'28631000',recv:'홍길동',category:'기타비용',year_month:'2026-12'},   // 날짜만 있는 일시 + 코드가 없는 이름
    ['','2026-12-11 09:00:00','번호가 빈 줄']]);
  d.S02=tab('S02',[{year_month:'2026-11',est_inflow:'24,200,000',est_outflow:'10,450,000',est_vat:'0',est_balance:'33,750,000',pipeline_basis:'확도가중 ON · 계획 누적',updated_at:'2026-12-01'},
    {year_month:'2026-12',est_inflow:'12100000',est_outflow:'10000000',est_vat:'0',est_balance:'35850000',pipeline_basis:'확도가중 ON · 계획 누적',updated_at:'2026-12-01'},
    {year_month:'2027-01',est_inflow:'12100000',est_outflow:'15000000',est_vat:'1500000',est_balance:'32950000',pipeline_basis:'확도가중 ON · 계획 누적',updated_at:'2026-12-01'}]);
  d.S09=tab('S09',[{year_month:'2026-11',est_balance:'33750000',act_balance:'35400000',diff_amount:'1650000',accuracy_pct:'95.1',diff_cause:'지출초과',alert_flag:'N',updated_at:'2026-12-02'},
    {year_month:'2026-12',est_balance:'35850000',act_balance:'',diff_amount:'',accuracy_pct:'',diff_cause:'',alert_flag:'N',updated_at:'2026-12-02'}]);   // 실잔액이 아직 없는 달(빈 값)
  return d;
}
// 프로젝트 표(DB)에 있는 번호 — PRJ-2026-999 는 없다(삭제된 프로젝트)
const PROJECTS=['PRJ-2026-001','PRJ-2026-002'];
// 화면 시험용: 탭 이름을 키로 하는 모양
function byTab(d){ const o={}; Object.keys(d).forEach(k=>{ o[S.R[k][0]]=d[k]; }); return o; }
// 이 자료의 기대 값(이전 대상 행 수)
const EXPECT={S04:4,S05:3,S17:1,S15:4,S18:1,S06:4,S13:2,S08_DETAIL:4,S02:3,S09:2,SET:17};
module.exports={make,byTab,EXPECT,PROJECTS};
