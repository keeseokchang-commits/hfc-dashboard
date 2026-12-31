// tests/_fin_flow_fixture.js — 자금 화면 조작 시험의 공용 자료(pw_fin_flow · pw_close 가 함께 쓴다). env = tests/_hr_env.js make() 의 결과.
const path=require('path');
function fixture(env){
  const S=env.SCH, FF=require(path.join(env.root,'tests/_fin_fixture.js')), d=FF.make(), sh=FF.byTab(d), hr=env.F.byTab(env.F.make());
  // 번호가 빈 줄은 이전 대상이 아니다(4-A 미리보기의 「번호가 비어 건너뛴 행」) — 전환 전후 비교에서는 뺀다. 예: 번호 없이 일시만 있는 통장 거래 줄은 시트에서만 「마지막 거래일」에 잡힌다
  S.FIN_DB_ORDER.forEach(k=>{ const t=S.R[k][0]; sh[t]=sh[t].filter((r,i)=>i===0||String((r||[])[0]??'').trim()!==''); });
  Object.keys(hr).forEach(k=>{ if(!(k in sh)) sh[k]=hr[k]; });   // 인력 탭(대시보드의 이력서 현황 줄이 읽는다)
  const row=(k,o)=>S.HEADERS[k].map(h=>o[h]===undefined?'':String(o[h]));
  sh[S.R.S01[0]]=[S.HEADERS.S01.slice(),
    row('S01',{pipeline_id:'PL-2026-001',opportunity:'에이생명 차세대',client:'에이생명',end_client:'에이생명',probability:'100',contract_amount:'66000000',expected_start:'2026-11-01',expected_end:'2027-04-30',payment_cycle:'익월말',status:'수주',created_at:'2026-10-01',biz_type:'인력공급'}),
    row('S01',{pipeline_id:'PL-2026-002',opportunity:'비손보 구축',client:'비손보',end_client:'비손보',probability:'100',contract_amount:'30000000',expected_start:'2026-12-01',expected_end:'2027-04-30',payment_cycle:'기타',status:'계약',created_at:'2026-10-05',biz_type:'용역턴키'}),
    row('S01',{pipeline_id:'PL-2026-003',opportunity:'씨카드 운영',client:'씨카드',probability:'50',contract_amount:'24000000',expected_start:'2027-02-01',expected_end:'2027-05-31',payment_cycle:'익월말',status:'기회',created_at:'2026-11-05',biz_type:'인력공급'})];
  sh[S.R.S03[0]]=[S.HEADERS.S03.slice(),
    row('S03',{project_id:'PRJ-2026-001',project_name:'에이생명 차세대',client:'에이생명',end_client:'에이생명',contract_amount:'66000000',start_date:'2026-11-01',end_date:'2027-04-30',status:'수주',payment_cycle:'익월말',pipeline_id:'PL-2026-001'}),
    row('S03',{project_id:'PRJ-2026-002',project_name:'비손보 구축',client:'비손보',end_client:'비손보',contract_amount:'30000000',start_date:'2026-12-01',end_date:'2027-04-30',status:'계약',payment_cycle:'기타',pipeline_id:'PL-2026-002'})];
  sh[S.R.S12[0]]=[S.HEADERS.S12.slice(),
    row('S12',{estimate_id:'EST-2026-001',pipeline_id:'PL-2026-001',comp_type:'인건비',item_name:'홍길동',grade:'특급',grade_set_id:'SET-1',qty:'1',unit_price:'11000000',buy_price:'7000000',amount:'66000000',mm:'6',start_date:'2026-11-01',end_date:'2027-04-30',created_at:'2026-10-02'})];
  sh[S.R.S14[0]]=[S.HEADERS.S14.slice()];
  sh[S.R.S11[0]]=[S.HEADERS.S11.slice(),row('S11',{set_id:'SET-1',set_name:'기본',grade:'특급',sell_price:'11000000',buy_price:'7000000',is_default:'Y'})];
  // 통장 대사가 연결할 건: 발행했고 아직 입금되지 않은 매출(5,500,000원) — 통장 파일의 입금 1건과 맞는다
  sh[S.R.S04[0]].splice(4,0,row('S04',{revenue_id:'REV-2026-005',project_id:'PRJ-2026-001',year_month:'2026-12',tax_invoice_amt:'5000000',cash_recv_amt:'5500000',cash_recv_date:'2026-12-31',is_received:'N',memo:'추가 청구',vat_amt:'500000',invoice_plan_date:'2026-12-20',invoice_date:'2026-12-20'}));
  // 설정: 통장 거래 분류 키워드(실제 항목 키)
  sh[S.R.S10[0]].splice(10,0,['kw_revenue_inflow','에이생명,비손보','매출 입금 키워드','keyword','2026-10-01'],['kw_cost_outflow','외주','매입 지급 키워드','keyword','2026-10-01'],['kw_fixed_outflow','월세,관리비','고정비 키워드','keyword','2026-10-01']);
  return sh;
}
module.exports={fixture};
