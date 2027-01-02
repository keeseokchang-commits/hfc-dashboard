// HFC schema.js v2.0 — 시트·범위·헤더·상태 단일 정의(SSOT). 이 파일 외 하드코딩 금지.
const R={ // 읽기 [시트명, 범위]
  S01:['S01_PIPELINE','A1:M300'],
  S02:['S02_CASHFLOW_EST','A1:G24'],
  S03:['S03_PROJECT','A1:K200'],
  S04:['S04_REVENUE','A1:M1000'],
  S05:['S05_COST','A1:O1000'],
  S06:['S06_FIXED_COST','A1:K300'],
  S08:['S08_CASHFLOW_ACT','A1:O24'],
  S08_DETAIL:['S08_DETAIL','A1:K2000'],
  S09:['S09_DASHBOARD','A1:H24'],
  S10:['S10_SETTINGS','A1:G300'],
  S11:['S11_GRADE_RATE','A1:H100'],
  S12:['S12_ESTIMATE','A1:W500'],
  S13:['S13_VAT','A1:R60'],
  S14:['S14_HISTORY','A1:H999'],
  S17:['S17_MILESTONE','A1:D300'],
  S18:['S18_PROJECT_CHANGE','A1:Q500'],   // v3.9.0 프로젝트 변경 건(철수·종료일 단축)
  S15:['S15_PAYOUT','A1:R3000'],   // v2.9.111 지급 스케줄(계산서 없는 지급: 사업소득·급여·기타경비·원천세·4대보험)
};
const W={ // 쓰기 [시트명, 범위]
  S01:['S01_PIPELINE','A:M'],
  S02:['S02_CASHFLOW_EST','A:G'],
  S03:['S03_PROJECT','A:K'],
  S04:['S04_REVENUE','A:M'],
  S05:['S05_COST','A:O'],
  S06:['S06_FIXED_COST','A:K'],
  S08:['S08_CASHFLOW_ACT','A:O'],
  S08_DETAIL:['S08_DETAIL','A:K'],
  S09:['S09_DASHBOARD','A:H'],
  S10:['S10_SETTINGS','A:G'],
  S11:['S11_GRADE_RATE','A:H'],
  S12:['S12_ESTIMATE','A:W'],
  S13:['S13_VAT','A:R'],
  S14:['S14_HISTORY','A:H'],
  S17:['S17_MILESTONE','A:D'],
  S15:['S15_PAYOUT','A:R'],
  S18:['S18_PROJECT_CHANGE','A:Q'],
};
const HEADERS={
  // v2.9.12: 프로젝트별 마일스톤(회차) 설정 저장 — 1프로젝트=1행, rounds(회차 수)와 각 회차의 [항목명,비율,기준일]을
  // JSON 문자열로 압축 저장(회차 수가 프로젝트마다 달라 고정 컬럼으로는 표현이 어려움). project_id로 조회.
  S17:['project_id','rounds','items_json','updated_at'],
  // v2.9.111 지급 스케줄 S15 — 계산서 없는 지급을 월·사람별 행으로 저장(지급 스케줄 설계서 v0.3 §3). 원천세·4대보험 납부도 별도 행.
  S15:['payout_id','project_id','year_month','pay_type','person_name','est_item','gross_amt','withheld_amt','ins_emp_amt','employer_amt','net_amt','payment_date','est_status','date_edited','memo','matched_txn_id','pay_actual_date','updated_at'],
  // v3.9.0 프로젝트 변경 건 S18 — 인력 철수·종료일 단축 한 건 = 한 행. impact_json 은 영향 행의 "변경 후 값"(다시 적용해도 같은 결과), amend_json 은 수정세금계산서 필요 목록.
  S18:['change_id','project_id','pipeline_id','change_type','target_item','effective_date','reason_code','reason_memo','status','steps_done','impact_json','amend_json','sell_before','sell_after','buy_before','buy_after','created_at'],
  S01:["pipeline_id", "opportunity", "client", "end_client", "probability", "contract_amount", "expected_start", "expected_end", "payment_cycle", "status", "memo", "created_at", "biz_type", "route_party_id", "industry", "is_preinvest"],   // v5.2.0: 끝 3칸 = 통로 회사(거래처 번호) · 업종(코드 번호) · 선투자(Y/N) — DB 전용(db/014)
  S02:["year_month","est_inflow","est_outflow","est_vat","est_balance","pipeline_basis","updated_at"],
  S03:["project_id","project_name","client","end_client","contract_amount","start_date","end_date","status","payment_terms","pipeline_id","memo"],
  S04:["revenue_id", "project_id", "year_month", "tax_invoice_amt", "cash_recv_amt", "cash_recv_date", "is_received", "memo", "vat_amt", "invoice_plan_date", "invoice_date", "matched_txn_id", "recv_actual_date"],
  S05:["cost_id", "project_id", "year_month", "cost_type", "person_name", "unit_price", "mm", "amount", "payment_date", "memo", "vat_amt", "invoice_plan_date", "invoice_date", "matched_txn_id", "pay_actual_date"],
  // v2.9.22: 기타경비(고정비)의 세금계산서 수취 여부·부가세 추가(사용자 확정) — 프로젝트 매입(S05)에 안 걸리는
  // 임대료·통신비 등 비정기 매입세액공제 대상을 부가세 계산에 반영하기 위함.
  // v2.9.41: 고정비도 매출(S04)·매입(S05)과 동일하게 통장 대사(계획↔실제 거래 매칭) 대상이 되어야 한다는
  // 사용자 확정 — matched_txn_id(대사된 통장거래 ID)·pay_actual_date(실제 지급일) 추가.
  S06:["fixed_id", "year_month", "category", "amount", "payment_date", "memo", "has_tax_invoice", "vat_amt", "matched_txn_id", "pay_actual_date", "item_code"],   // v3.1.0: item_code(K) — 고정비 항목 코드(S10 fixed_item.code_id)
  S08:["year_month","act_balance","act_inflow","act_outflow","inflow_revenue","outflow_cost","outflow_fixed","outflow_tax","outflow_card","outflow_ai","outflow_etc","inflow_capital","inflow_etc","unclassified_cnt","csv_uploaded_at"],
  S08_DETAIL:["txn_id", "txn_date", "description", "inflow_amt", "outflow_amt", "balance", "recv", "branch", "category", "year_month", "type_code"],   // v3.1.0: type_code(K) — 거래 유형 코드(S10 txn_type.code_id)
  S09:["year_month","est_balance","act_balance","diff_amount","accuracy_pct","diff_cause","alert_flag","updated_at"],
  // v2.9.9: 저장 로직(settings.html)의 실제 헤더는 setting_key/setting_value — 구 정의(key/value)는 결함이었음(설계서 결정2 반영, 즉시 수정)
  S10:["setting_key", "setting_value", "description", "category", "updated_at", "code_id", "is_active"], // v3.0.0: code_id(F)·is_active(G) 추가 — 코드 기반 키 전환 1단계
  S11:["set_id","set_name","grade","sell_price","buy_price","description","is_default","updated_at"],
  S12:["estimate_id","pipeline_id","comp_type","item_name","grade","grade_set_id","qty","unit_price","buy_price","amount","mm","start_date","end_date","memo","created_at","mm_round","cut_unit","cut_mode","buy_mm_round","buy_cut_unit","buy_cut_mode","mm_mode","buy_mm_mode","role_code"],   // v5.7.0: 끝 칸 = 직무(인력 코드 번호 RL-nnn) — DB 전용(db/018)
  S13:["vat_id","year","quarter_code","period_start","period_end","due_date","sales_vat","purchase_vat","estimated_payment","actual_payment","paid_date","cashflow_reflected","status","memo","filing_type","other_deduct_vat","carry_offset","declared_tax"], // v3.8.0: O~R 신고 방식·카드 등 공제매입세액·예정 미환급 차감·신고서 최종 납부세액
  S14:["hist_id","changed_at","pipeline_id","target","old_value","new_value","reason","source"],
};
const ST={PIPELINE:['기회','확정','수주','계약','종료','포기','실주'],FIN:['수주','계약','종료'],GEN:['확정','수주','계약','종료'],REV:['발행대기','발행완료','입금완료'],COST:['수취대기','수취완료','지급완료']};

// ═══ v2.9.9 데이터 타입 표준화 설계서 Step2 — 타입 메타(SSOT) ═══
// NUMERIC_COLS: 이 이름을 가진 컬럼은 어느 시트에 있든 항상 숫자로 취급(콤마 제거 후 파싱).
// toObj()의 1차 방어와 전역 헬퍼 num()의 2차 방어가 이 목록 하나를 공유한다(설계서 결정3: 전체 적용).
const NUMERIC_COLS=new Set([
  // 금액류
  'contract_amount','tax_invoice_amt','cash_recv_amt','vat_amt','amount','unit_price','buy_price','sell_price',
  'est_inflow','est_outflow','est_vat','est_balance','act_balance','act_inflow','act_outflow',
  'inflow_revenue','outflow_cost','outflow_fixed','outflow_tax','outflow_card','outflow_ai','outflow_etc','inflow_capital','inflow_etc',
  'inflow_amt','outflow_amt','balance','estimated_payment','actual_payment','sales_vat','purchase_vat','diff_amount',
  'other_deduct_vat','carry_offset','declared_tax', // v3.8.0: 공백(미입력)과 0(입력)을 구분하므로 ZERO_DEFAULT에는 넣지 않는다
  'gross_amt','withheld_amt','ins_emp_amt','employer_amt','net_amt',
  'sell_before','sell_after','buy_before','buy_after', // v3.9.0 S18 변경 전후 합계
  // 수량·비율·순번류
  'probability','qty','mm','career_years','unclassified_cnt','accuracy_pct','sort','year',
]);
// ZERO_DEFAULT_COLS: 값이 없을 때 0으로 채우는 컬럼(설계서 결정1) — "발생 안 함=0"이 명확한 금액·집계류.
// 이 목록에 없는 숫자 컬럼(NUMERIC_COLS − ZERO_DEFAULT_COLS, 예: mm·qty·sort)은 공백일 때 공백을 유지한다 —
// 존재하지 않는 사실(예: 인건비 아닌 항목의 공수)을 0으로 만들어내지 않기 위함.
const ZERO_DEFAULT_COLS=new Set([
  'contract_amount','tax_invoice_amt','cash_recv_amt','vat_amt','amount','unit_price','buy_price','sell_price',
  'est_inflow','est_outflow','est_vat','est_balance','act_balance','act_inflow','act_outflow',
  'inflow_revenue','outflow_cost','outflow_fixed','outflow_tax','outflow_card','outflow_ai','outflow_etc','inflow_capital','inflow_etc',
  'inflow_amt','outflow_amt','balance','estimated_payment','actual_payment','sales_vat','purchase_vat','diff_amount',
  'gross_amt','withheld_amt','ins_emp_amt','employer_amt','net_amt',
  'probability','unclassified_cnt','accuracy_pct',
]);
// FREE_TEXT_DATE_COLS: 날짜처럼 보이지만 원본 표기를 보존해야 하는 컬럼(설계서 결정5) — 표준 날짜 변환 대상에서 제외.
const FREE_TEXT_DATE_COLS=new Set(['birth','start','end']);

// ═══════════════════════════════════════════════════════════════════════════
// v2.9.73 인력 의뢰·후보자 관리 모듈 — 신규 탭 18개 정의(SSOT)
// 근거: DB 물리 설계 v0.1(§3 탭 목록·§4 컬럼·§5 schema.js 반영안·§6 서식과 검증), 프로그램 설계서 STF-CMN-01~03
// 열 순서가 정본이며 끝에만 추가한다(중간 삽입 금지). 화면·에이전트는 헤더 이름으로 열을 찾는다.
// v2.9.74 변경 001(사용자 승인 2026-10-12): 모든 updated_at 열을 DT(YYYY-MM-DD HH:mm:ss, 한국 시간)로 — 같은 날 두 번 수정해도 충돌 검사(수정일시 비교)가 가능하도록. created_at 등 나머지 날짜는 D 그대로.
// 형태 표기: ID 아이디 / T 짧은 글 / TL 긴 글 / T7 문자 보존 숫자(주민번호 앞자리) / N0 정수 / N1 소수 한 자리 /
//           D 날짜 / M 연-월 / DT 일시(초 단위) / YN Y·N / E 정해진 값 / C 코드표 하나 / CL 코드표 여러 개 / J JSON 문자열
// ═══════════════════════════════════════════════════════════════════════════
const STAGE8=['추천수령','회신','서류통과','인터뷰','선정','계약','탈락','철회'];
const GRADE4=['특급','고급','중급','초급'];
const HR_TABS={
  S27:{tab:'S27_PARTY',rows:200,mode:'full',id:{prefix:'PTY-',digits:3},
    cols:'party_id:ID,name:T,roles:CL,aliases:TL,main_phone:T,memo:TL,is_active:YN,created_at:D,updated_at:DT,rate_band:E',   // v5.2.0: 단가대(db/014)
    enums:{rate_band:['컨설팅펌','금융','공공']}},
  S36:{tab:'S36_PARTY_CONTACT',rows:600,mode:'full',id:{prefix:'PCT-',digits:4},
    cols:'pcontact_id:ID,party_id:ID,name:T,title:T,phone:T,email:T,contact_memo:TL,last_contacted_at:D,is_primary:YN,is_active:YN,created_at:D,updated_at:DT'},
  S32:{tab:'S32_REQUEST',rows:800,mode:'full',id:{prefix:'REQ-',digits:3,yearly:true},
    cols:'request_id:ID,alias:T,requester_party_id:ID,end_client_name:T,end_client_party_id:ID,disclose_client:YN,work_place:T,start_ym:M,start_note:T,duration_months:N0,received_at:D,requester_due:D,closed_state:E,fail_reason_code:C,pipeline_id:ID,memo:TL,created_at:D,updated_at:DT,received_dt:DT,first_reply_dt:DT',   // v5.3.0(db/015): 접수 일시 · 고객 첫 답신 일시
    enums:{closed_state:['진행','실패','취소']}},
  S33:{tab:'S33_REQUEST_LINE',rows:1400,mode:'full',id:{prefix:'LN-',digits:4},
    cols:'line_id:ID,request_id:ID,line_no:N0,role_codes:CL,grade:E,headcount:N0,must_skills:CL,nice_skills:CL,industry:C,project_type:C,rate_sell:N0,rate_buy_target:N0,age_min:N0,age_max:N0,is_cancelled:YN,created_at:D,updated_at:DT',
    enums:{grade:GRADE4}},
  S34:{tab:'S34_SEARCH_ORDER',rows:2400,mode:'full',id:{prefix:'ORD-',digits:5},
    cols:'order_id:ID,request_id:ID,line_id:ID,party_id:ID,sent_at:D,reply_due:D,offered_rate_buy:N0,conditions:TL,reply_state:E,replied_at:D,memo:TL,created_at:D,updated_at:DT,sent_dt:DT,replied_dt:DT,send_method:E',   // v5.3.0(db/015): 발송 일시 · 회신 일시 · 발송 수단
    enums:{reply_state:['대기','조건 협의 중','후보 추천','후보 없음','종결'],send_method:['카카오톡','메일','문자','전화','그 밖']}},
  S31:{tab:'S31_CANDIDACY',rows:5000,mode:'row',id:{prefix:'CND-',digits:5},
    cols:'cand_id:ID,line_id:ID,person_id:ID,via_party_id:ID,order_id:ID,stage:E,interview_type:E,interview_at:D,fail_reason_code:C,rate_buy:N0,rate_sell:N0,resume_file_id:ID,is_adopted:YN,fit_state:E,fit_level:E,fit_reason:TL,pitch_points:TL,concern_note:TL,client_exp:E,client_exp_note:TL,industry_exp:E,industry_exp_note:TL,type_exp:E,type_exp_note:TL,created_at:D,updated_at:DT',
    enums:{stage:STAGE8,interview_type:['대면','비대면'],fit_state:['초안','확정'],fit_level:['상','중','하'],
      client_exp:['있음','없음','확인 필요'],industry_exp:['있음','없음','확인 필요'],type_exp:['있음','없음','확인 필요']}},
  S38:{tab:'S38_CAND_STAGE_LOG',rows:20000,mode:'row',id:{prefix:'STG-',digits:6},
    cols:'log_id:ID,cand_id:ID,stage:E,stage_date:D,memo:T,created_at:D',
    enums:{stage:STAGE8}},
  S20:{tab:'S20_PERSON',rows:1000,mode:'row',id:{prefix:'PSN-',digits:4},
    cols:'person_id:ID,name:T,name_en:T,birth_date:D,birth_year:N0,birth_precision:E,birth_source:E,gender:E,region:T,employment_type:E,grade:E,grade_reported:E,career_years_reported:N1,career_years_manual:N1,career_manual_note:T,career_manual_at:D,desired_rate_text:T,desired_rate:N0,avail_text:T,avail_from:D,summary:TL,review_state:E,merged_into:ID,is_active:YN,created_at:D,updated_at:DT,name_temp:YN,name_only:YN',   // name_only: v5.8.0(db/019) 견적의 이름만으로 먼저 등록한 인력 /   // v5.5.0(db/016): 이름을 모르는 후보의 임시 이름 여부
    enums:{birth_precision:['일','연도추정','미상'],birth_source:['주민번호','이력서','수동'],gender:['남','여'],
      employment_type:['프리랜서','정규직','법인','기타'],grade:GRADE4,grade_reported:GRADE4,review_state:['확정','검토필요']}},
  S39:{tab:'S39_PERSON_PRIVATE',rows:1000,mode:'row',id:null, // 키 person_id는 S20에서 받는다(1:1) — 발번 대상 아님
    cols:'person_id:ID,rid_head7:T7,mobile:T,email:T,contact_source:E,contact_requested_at:D,contact_acquired_at:D,updated_at:DT',
    enums:{contact_source:['서치업체','후보 본인','이력서 기재']}},
  S21:{tab:'S21_PERSON_ROLE',rows:3000,mode:'row',id:{prefix:'PRL-',digits:5},
    cols:'prole_id:ID,person_id:ID,role_code:C,level:E,evidence:T,created_at:D,updated_at:DT',
    enums:{level:['주력','가능','보조']}},
  S22:{tab:'S22_PERSON_SKILL',rows:10000,mode:'row',id:{prefix:'PSK-',digits:5},
    cols:'pskill_id:ID,person_id:ID,skill_type:E,skill_name:C,level:E,created_at:D,updated_at:DT',
    enums:{skill_type:['DBMS','언어','도구','업무도메인'],level:['상','중','하']}},
  S24:{tab:'S24_PERSON_CERT',rows:4000,mode:'row',id:{prefix:'CRT-',digits:5},
    cols:'cert_id:ID,person_id:ID,kind:E,name:T,org:T,cert_date:M,created_at:D,updated_at:DT',
    enums:{kind:['학력','자격','교육']}},
  S23:{tab:'S23_PERSON_CAREER',rows:16000,mode:'row',id:{prefix:'CAR-',digits:6},
    cols:'career_id:ID,person_id:ID,kind:E,employer:T,client_name:T,client_party_id:ID,project_name:T,industry:C,project_type:CL,role_text:T,role_codes:CL,start_ym:M,end_ym:M,is_current:YN,duration_months:N0,duration_basis:E,duration_text:T,tasks:TL,env:TL,tech:TL,exit_reason:E,origin:E,file_id:ID,line_key:T,review_state:E,pending_json:J,created_at:D,updated_at:DT,orig_json:J,edited_at:D',
    enums:{kind:['회사재직','프로젝트'],duration_basis:['날짜계산','기간표기','추정'],exit_reason:['정상종료','중도이탈','사유불명'],
      origin:['resume','수동'],review_state:['확정','검토필요']}},
  S25:{tab:'S25_ASSIGNMENT',rows:3000,mode:'row',id:{prefix:'ASG-',digits:5},
    cols:'assign_id:ID,person_id:ID,assign_kind:E,project_id:ID,client_name:T,client_party_id:ID,project_name:T,role_code:C,start_ym:M,end_ym:M,confidence:E,status:E,load_pct:N0,via_party_id:ID,info_source:E,source_contact_id:ID,created_at:D,updated_at:DT,est_name:T,start_date:D,end_date:D',   // v5.8.0(db/019): 견적의 이름 · 투입 시작일 · 마지막 근무일(HFC 사업)
    enums:{assign_kind:['HFC 투입','외부 투입'],confidence:['확정','예정','불확실'],status:['진행','종료','취소'],info_source:['본인','서치업체','지인·기타']}},
  S26:{tab:'S26_CONTACT_LOG',rows:6000,mode:'row',id:{prefix:'CT-',digits:6},
    cols:'contact_id:ID,person_id:ID,contact_date:D,type:E,direction:E,summary:TL,feedback:TL,next_action:T,next_date:D,assign_id:ID,created_at:D,updated_at:DT',
    enums:{type:['통화','문자','메일','미팅','기타'],direction:['발신','수신']}},
  S28:{tab:'S28_PERSON_FILE',rows:3000,mode:'row',id:{prefix:'FIL-',digits:5},
    cols:'file_id:ID,person_id:ID,drive_file_id:T,file_name:T,drive_url:T,file_hash:T,version_no:N0,source_party_id:ID,received_at:D,parse_status:E,parse_error:T,match_person_id:ID,run_id:ID,parsed_at:D,created_at:D,order_id:ID,consent_at:D',   // order_id: 변경 014(v2.12.0) — 이 이력서를 받은 발송 건(S34.order_id). 빈 값이 정상. consent_at: v5.5.0(db/016) 후보자 동의를 확인한 날
    enums:{parse_status:['대기','성공','읽기실패','검토필요','동일인확인','합침완료','처리종료']}},
  S29:{tab:'S29_RATING',rows:1200,mode:'row',id:{prefix:'RTG-',digits:5},
    cols:'rating_id:ID,person_id:ID,flag:E,reason:TL,rated_at:D,created_at:D',
    enums:{flag:['화이트','일반','블랙']}},
  S37:{tab:'S37_AGENT_RUN',rows:4000,mode:'row',id:{prefix:'RUN-',digits:5},
    cols:'run_id:ID,trigger:E,target_ref:T,requested_at:DT,started_at:DT,finished_at:DT,state:E,cnt_new:N0,cnt_updated:N0,cnt_review:N0,cnt_fail:N0,error:T',
    enums:{trigger:['정기','수동 폴더','수동 파일'],state:['요청됨','실행 중','완료','실패']}},
};
// 열 번호 → 열 문자(1→A … 27→AA)
function colLetter(n){ let s=''; while(n>0){ const m=(n-1)%26; s=String.fromCharCode(65+m)+s; n=Math.floor((n-1)/26); } return s; }
// HR_TABS를 풀어 R(읽기)·W(쓰기)·HEADERS에 등록하고, 열별 형태·허용값 메타(HR_COLS)를 만든다.
const HR_COLS={};      // {S20:[{name,type,enum?}], …}
// 시트 머리글에 아직 없어도 오류로 보지 않는 열(새 열을 시트에 추가하기 전에도 화면이 멈추지 않게). 없으면 그 열은 읽지도 쓰지도 않는다.
const HR_OPTIONAL_COLS={S28:['order_id']};
const HR_ORDER=Object.keys(HR_TABS); // 신규 탭 18개(정의 순서)
(function(){
  const TEXT_FMT=new Set(['ID','D','M','DT','T7']);   // 일반 텍스트 서식 고정(물리 설계 §6)
  const PHONE_COLS=new Set(['phone','mobile','main_phone']);
  Object.entries(HR_TABS).forEach(([k,t])=>{
    t.cols_=t.cols.split(',').map(s=>{ const [name,type]=s.split(':'); const c={name,type};
      c.text=TEXT_FMT.has(type)||PHONE_COLS.has(name);
      if(type==='YN') c.enum=['Y','N'];
      else if(type==='E'){ c.enum=(t.enums||{})[name]; if(!c.enum) throw new Error('허용값 정의 누락 '+k+'.'+name); }
      return c; });
    HR_COLS[k]=t.cols_;
    t.last=colLetter(t.cols_.length);
    R[k]=[t.tab,'A1:'+t.last+t.rows];
    W[k]=[t.tab,'A:'+t.last];
    HEADERS[k]=t.cols_.map(c=>c.name);
  });
})();
// 행 단위 삭제를 허용하는 탭(물리 설계 §9 — 접촉 이력만)
const HR_DELETABLE=new Set(['S26','S33','S32','S27','S36','S34','S21','S22','S24']);   // S33: 설계서 §5.6 "후보 없는 라인만 삭제". S32·S27·S36: 변경 004, S34: 변경 005(사용자 요청 2026-10-12), S21·S22·S24: 변경 007(사용자 승인 2026-10-15, 후보 상세에서 잘못 들어간 역할·기술·학력/자격 행 삭제) — 쓰이지 않는 의뢰·거래처·담당자만 화면(SCR-02·11)이 사용 여부를 확인한 뒤 삭제
// 숫자 컬럼 추가(물리 설계 §5). 단가·인원·연령·개월 수는 빈칸 유지(미정과 0을 구분), cnt_* 만 0 기본값.
['career_years_reported','career_years_manual','desired_rate','birth_year','headcount','line_no','rate_sell','rate_buy_target',
 'offered_rate_buy','rate_buy','age_min','age_max','duration_months','load_pct','version_no','cnt_new','cnt_updated','cnt_review','cnt_fail'
].forEach(c=>NUMERIC_COLS.add(c));
['cnt_new','cnt_updated','cnt_review','cnt_fail'].forEach(c=>ZERO_DEFAULT_COLS.add(c));
// 소수 한 자리(N1) 컬럼 — 정수로 잘리지 않게 rowsFor가 numF로 처리
const DECIMAL_COLS=new Set(['career_years_reported','career_years_manual','mm']); // v2.9.111: 견적 MM은 소수 2자리를 저장해야 한다(정수로 잘리던 결함)
Object.assign(ST,{STAGE8,GRADE4,
  PARTY_KINDS:['통로 회사','계약 창구','최종 고객','매입처'],   // v5.2.0 거래처 구분 4종(활용·개선 설계안 v0.1 §4.4)
  PARTY_ROLES:['통로 회사','계약 창구','최종 고객','매입처','경로'],   // 「경로」는 기본 거래처(직접 · 내부)에만 쓴다
  RATE_BANDS:['컨설팅펌','금융','공공'], SECTORS:['금융','공공','일반 기업'],
  PERSON_LEVEL:['주력','가능','보조']});
// v5.2.0 이전 구분 이름 → 새 이름. DB 변환(db/014 party_roles_new)과 같은 규칙이며, 이전 이름이 남은 자료(예전 백업의 복원 등)도 같은 화면에서 보이게 한다.
const PARTY_ROLE_MAP={'고객':['통로 회사','계약 창구'],'중개업자':['통로 회사'],'최종 고객사':['최종 고객'],'서치업체':['매입처'],'인력업체':['매입처'],'개인':['매입처']};
function partyRolesNew(roles){ const set=new Set(); String(roles??'').split(',').map(x=>x.trim()).filter(Boolean).forEach(x=>(PARTY_ROLE_MAP[x]||[x]).forEach(y=>set.add(y)));
  return [...set].sort((a,b)=>{ const i=ST.PARTY_ROLES.indexOf(a), j=ST.PARTY_ROLES.indexOf(b); return (i<0?99:i)-(j<0?99:j); }).join(','); }
// 수주 기준 설정값(app_setting 의 std.<키>, db/014) — [키, 기본값, 이름]. 선투자 한도는 대표가 정하기 전까지 빈 값이다.
const STD_KEYS=[['band_consulting','13000000','컨설팅펌 단가대의 시작 금액'],['band_finance','10000000','금융 단가대의 시작 금액'],['margin_finance','10','금융 이익 기준'],['margin_general','10','일반 기업 이익 기준'],['margin_public','0','공공 이익 기준'],['preinvest_limit','','선투자 연간 한도']];
// 월 단가(원) → 단가대. 경계 금액과 같으면 위 단가대에 속한다. 값이 없으면 ''.
function rateBandOf(won,std){ const n=Number(String(won??'').replace(/,/g,'')); if(!(n>0)) return ''; const v=k=>Number((std||{})[k]||STD_KEYS.find(x=>x[0]===k)[1]); return n>=v('band_consulting')?'컨설팅펌':n>=v('band_finance')?'금융':'공공'; }
// 코드 관리(S10) 카테고리 — 설정 저장·코드 저장이 함께 쓰는 단일 목록(SCR-12: 두 곳으로 흩어져 있던 목록을 한 곳으로 합침)
const S10_LEGACY_CODE_CATS=['txn_type','branch_rule','fixed_item','skill_tag','balance_item','recon_exclude'];          // 기존 코드 카테고리(balance_item: 자금수지 유형별 누적 잔액 대상 — key=거래유형명, value=기준 방향 출금/입금; recon_exclude: 통장 대사 목록에서 뺄 유형 — key=거래유형명)
const S10_HR_CODE_CATS=['role','industry','project_type','fail_reason','change_reason'];                  // 인력 모듈 코드 카테고리
const S10_CODE_CATS=[...S10_LEGACY_CODE_CATS,...S10_HR_CODE_CATS];                         // 코드 관리 화면이 관리하는 카테고리
const S10_HR_SETTING_CAT='hr_setting';                                                     // 인력 설정값 카테고리(코드 저장·키워드 저장 모두 보존)
const S10_KP_CATS=['keyword','parameter',''];                                              // 키워드·파라미터(설정 저장이 관리)

// ── 시트 초기화(STF-CMN-03)가 넣는 기본 행·기본 코드·기본 설정값 (DB 물리 설계 v0.1 §7, 사용자 확인 P5 · 2026-10-10)
// 이미 있는 것은 건드리지 않고 없는 것만 추가한다.
const HR_SEED_PARTIES=[ // S27 기본 거래처 — 삭제 불가
  {party_id:'PTY-001',name:'직접',roles:'경로',is_active:'Y'},
  {party_id:'PTY-002',name:'내부',roles:'경로',is_active:'Y'},
];
const HR_SEED_CODES={ // S10 category → 코드 이름(순서가 저장 순서). setting_value(설명·동의어)는 비워 둔다.
  role:['PM','PL','PMO','AA','DA','DBA','TA','QA','개발','분석·설계','테스터','퍼블리셔','튜너','운영','사업관리·품질관리','ETL·이행','컨설팅'],
  industry:['증권','보험','은행','카드','공공','제조','통신','유통','기타','신협','새마을금고','우체국'],
  project_type:['FDS','차세대','DW','마이그레이션','유지보수','신규 개발'],
  fail_reason:['후보 부족','시기 불일치','단가 불일치','서류 탈락','인터뷰 탈락','타사 선정','고객 취소','응답 지연','기타'],
  change_reason:['고객 요청','성과 사유','본인 사정','예산 축소','기타'],   // v3.9.0 프로젝트 변경 사유
};
// 인력 설정값(category=hr_setting). agent_interval·order_msg_template·claude_prompt_template 은 해당 기능을 만드는 단계(②·①·④)에서 값을 정하면서 추가한다.
// grade_rule — 등급 기준표(claude/grade-estimation-rule-v0.1, 사용자 승인 2026-10-10). 기준표에 없는 조합(null)은 "기준없음". 형식은 개발 단계 ②에서 판정 로직과 함께 확정한다.
const HR_SEED_SETTINGS=[
  {key:'short_tenure_months',value:3,desc:'단기 이력 기준 개월'},
  {key:'exit_alert_days',value:30,desc:'철수 알림 일수'},
  {key:'reconfirm_days',value:90,desc:'재확인 일수'},
  {key:'grade_rule',desc:'등급 기준표(JSON) — 학력·자격 취득 후 경력 연수',
   value:JSON.stringify({version:1,unit:'년',grades:{
     '특급':{cert:{'기사':10},edu:{'박사':3,'석사':9,'학사':12}},
     '고급':{cert:{'기사':7},edu:{'학사':6}},
     '중급':{cert:{'기사':3},edu:{'학사':3}},
     '초급':{cert:{'기사':0},edu:{'전문학사':0}}}})},
];

// ── 코드 관리(SCR-12): 코드 삭제 때 "사용 건수"를 세는 위치 [탭, 열, 쉼표로 여러 개 들어가는 열인가] — 설계서 §16.6: S21~S23, S33, S31 조회 + 변경 003(2026-10-12): S25·S32 추가, 모두 읽기만
const S10_CODE_USAGE={
  role:[['S21','role_code',false],['S23','role_codes',true],['S33','role_codes',true],['S25','role_code',false]], // S25 추가: 변경 003(사용자 승인 2026-10-12)
  industry:[['S23','industry',false],['S33','industry',false]],   // 사업기회의 업종은 설정 화면(codeUsage)이 따로 센다 — 이 목록은 이름 ↔ 코드 변환 대상이기도 해서 영업 표를 넣지 않는다
  project_type:[['S23','project_type',true],['S33','project_type',false]],
  fail_reason:[['S31','fail_reason_code',false],['S32','fail_reason_code',false]], // S32 추가: 변경 003
  change_reason:[['S18','reason_code',false]],   // v3.9.0
  txn_type:[['S08_DETAIL','category',false]],   // v3.0.0: 거래 유형은 아직 이름(category)으로 연결 — 3단계에서 코드로 전환
  fixed_item:[['S06','category',false]],        // v3.0.0: 고정비 항목은 S06.category 이름으로 연결
};
const S10_CODE_LABEL={role:'역할',industry:'업종',project_type:'프로젝트 유형',fail_reason:'실패 사유',change_reason:'변경 사유',txn_type:'거래 유형',fixed_item:'고정비 항목',branch_rule:'거래점 규칙',skill_tag:'기술 태그',balance_item:'누적 잔액 항목',recon_exclude:'대사 제외 유형'};
// v3.0.0 코드 기반 키: 코드군별 접두어. 코드는 '접두어-숫자'(자동 채번), 한 번 만들면 바뀌지 않는다.
const S10_CODE_PREFIX={txn_type:'TT',fixed_item:'FX',balance_item:'BL',recon_exclude:'RX',branch_rule:'BR',skill_tag:'SK',role:'RL',industry:'IN',project_type:'PT',fail_reason:'FR',change_reason:'CR'};
// 내장 거래 유형 9종의 시스템 코드(이름은 바꿀 수 있고 코드는 고정 · 삭제·사용 중지 불가)
const S10_SYS_TXN=[['TT-S01','매출입금'],['TT-S02','매입지급'],['TT-S03','고정비'],['TT-S04','세금'],['TT-S05','법인카드'],['TT-S06','AI사용료'],['TT-S07','자본납입'],['TT-S08','기타비용'],['TT-S09','기타입금']];
const isSysCode=c=>/^TT-S\d+$/.test(String(c||''));
// 다음 코드: 같은 접두어의 숫자 코드 최댓값+1 (TT-S01 같은 시스템 코드는 건너뜀)
function nextCodeId(prefix,used){
  let mx=0; const re=new RegExp('^'+prefix+'-(\\d+)$');
  (used||[]).forEach(c=>{ const m=re.exec(String(c||'')); if(m) mx=Math.max(mx,parseInt(m[1],10)); });
  return prefix+'-'+String(mx+1).padStart(3,'0');
}
// 코드가 없는 행에 코드를 채운다(일괄 부여). rows: {cat:[[name,val,bucket,code,active],...]} — 반환: 새로 채운 건수
function assignCodes(rows){
  let n=0;
  Object.keys(S10_CODE_PREFIX).forEach(cat=>{
    const list=rows[cat]||[]; const used=new Set(list.map(r=>r[3]).filter(Boolean));
    if(cat==='txn_type'){
      S10_SYS_TXN.forEach(([code,name])=>{
        if(used.has(code)) return;
        const r=list.find(x=>!x[3]&&String(x[0]||'').trim()===name);
        if(r){ r[3]=code; used.add(code); n++; }
      });
    }
    list.forEach(r=>{
      if(r[3]||!String(r[0]||'').trim()) return;
      r[3]=nextCodeId(S10_CODE_PREFIX[cat],[...used]); used.add(r[3]); n++;
    });
    list.forEach(r=>{ if(!r[4]) r[4]='Y'; });
  });
  return n;
}
const codeIsActive=r=>String((r&&r.is_active)??'Y').trim().toUpperCase()!=='N';   // 시트 행 객체용: 비면 사용 중
// 인력 설정값(S10 category=hr_setting) 중 파라미터 카드에서 편집하는 항목 [키, 기본값, 화면 라벨]
const HR_SETTING_FIELDS=[['short_tenure_months',3,'단기 이력 기준'],['exit_alert_days',30,'철수 알림'],['reconfirm_days',90,'재확인'],['mm_round_digit',3,'일할 비율 자리'],['mm_mode','반올림','일할 비율 처리'],['cut_unit',10000,'입사·퇴사월 금액 단위'],['cut_mode','절사','입사·퇴사월 금액 처리'],
  // v2.9.111 지급 스케줄 기본 지급일 — '월오프셋:일' (0=귀속월, 1=익월 / 일 1~28, 99=말일). 행마다 직접 고칠 수 있다.
  ['payout_pay_salary','1:10','급여 지급일 기본'],['payout_pay_biz','1:10','사업소득 지급일 기본'],['payout_pay_etc','1:10','기타경비 지급일 기본'],['payout_remit_tax','0:10','원천세 납부일 기본(지급월 기준)'],['payout_remit_ins','0:10','4대보험 납부일 기본(지급월 기준)'],
  // v3.17.1 사업소득자 고용·산재보험(노무제공자) — 고시가 바뀌면 이 값만 고친다
  ['payout_remit_insbiz','1:10','고용·산재 납부일 기본(지급월 기준)'],['lab_ins_ei_rate',1.6,'고용보험료율(%)'],['lab_ins_ia_rate',5.6,'산재보험료율(‰)'],['lab_ins_expense',15.7,'경비공제율(%)'],['lab_ins_min',800000,'적용 제외 월 보수액'],['lab_ins_from','2027-01-01','일괄 적용 지급일 시작']];

// ── v3.1.0 코드 이관(순수 함수) ──────────────────────────────────────────
// S10 행 → 이름으로 코드 찾기. 공백 차이는 무시해 맞춘다(how='공백'). 사용 중지 코드도 찾는다(과거 기록 연결용).
function codeOfName(s10rows,cat,name){
  const n=String(name??'').trim(); if(!n) return null;
  const rows=(s10rows||[]).filter(r=>r.category===cat&&r.code_id&&String(r.setting_key||'').trim());
  let r=rows.find(x=>String(x.setting_key).trim()===n); if(r) return {code:r.code_id,how:'이름'};
  const z=n.replace(/\s+/g,''); r=rows.find(x=>String(x.setting_key).replace(/\s+/g,'')===z); if(r) return {code:r.code_id,how:'공백'};
  return null;
}
// 이름 열을 보고 코드 열 값을 채울 계획을 세운다. values: 시트 원본 2차원(1행=헤더). 이미 코드가 있는 행은 그대로 둔다.
// manual: {이름:코드} 수동 지정. 반환 out[i] = 데이터 i번째 행의 최종 코드(없으면 '')
function planCodeMigration(values,nameCol,codeCol,resolve,manual){
  const hdr=(values[0]||[]).map(String), ni=hdr.indexOf(nameCol), ci=hdr.indexOf(codeCol);
  const out=[], names={}, st={rows:Math.max(0,values.length-1),kept:0,filled:0,empty:0,unresolved:0,mismatch:[]};
  if(ni<0) return {ok:false,message:nameCol+' 열을 찾을 수 없습니다.',out,names,st};
  for(let i=1;i<values.length;i++){
    const row=values[i]||[]; const name=String(row[ni]??'').trim(); const ex=ci>=0?String(row[ci]??'').trim():'';
    const g=names[name]||(names[name]={count:0,code:'',how:'',unresolved:false}); g.count++;
    const res=(manual&&manual[name])?{code:manual[name],how:'수동'}:resolve(name);
    if(res){ g.code=res.code; g.how=res.how; }
    if(ex){ out.push(ex); st.kept++; if(res&&res.code!==ex) st.mismatch.push({name,ex,code:res.code}); continue; }
    if(!name){ out.push(''); st.empty++; continue; }
    if(res){ out.push(res.code); st.filled++; } else { out.push(''); st.unresolved++; g.unresolved=true; }
  }
  return {ok:true,out,names,st,hasCol:ci>=0};
}
// 저장 직전, 이름이 코드로 풀리는 행의 코드를 이름에 맞춰 둔다(이름이 진실인 동안 — 3단계 전). 풀리지 않으면 기존 코드를 둔다.
function syncCodes(list,nameField,codeField,s10rows,cat){
  (list||[]).forEach(r=>{
    const m=codeOfName(s10rows,cat,r[nameField]); if(m){ r[codeField]=m.code; return; }
    // 이름이 풀리지 않을 때: 기존 코드의 현재 이름과 같으면(수동 지정 등) 유지, 다르면(사용자가 이름을 고쳐 쓴 것) 코드를 비운다
    const c=String(r[codeField]||'').trim(); if(!c) return;
    const cur=(s10rows||[]).find(x=>x.category===cat&&x.code_id===c);
    if(!cur||String(cur.setting_key||'').trim()!==String(r[nameField]||'').trim()) r[codeField]='';
  });
}

// v3.2/3.3: 데이터를 읽는 경계에서 코드를 설정의 현재 이름으로 해석한다(거래 type_code → 현재 유형 이름, 고정비 item_code → 현재 항목 이름).
// 코드가 없거나 못 찾으면 이름 그대로. 반환: 법인카드(TT-S05)의 현재 이름(법인카드 월 예산 판별용).
function resolveCodeNames(s10rows,details,plans){
  const mp=cat=>new Map((s10rows||[]).filter(r=>r.category===cat&&r.code_id).map(r=>[r.code_id,String(r.setting_key||'').trim()]));
  const tt=mp('txn_type'), fx=mp('fixed_item');
  (details||[]).forEach(t=>{ const n=tt.get(String(t.type_code||'').trim()); if(n) t.category=n; });
  (plans||[]).forEach(f=>{ const n=fx.get(String(f.item_code||'').trim()); if(n) f.category=n; });
  return tt.get('TT-S05')||'';
}

// ── v3.4.0 인력 코드: 역할·업종·프로젝트 유형·실패 사유 — 인력 시트 9개 열에 이름 대신 코드(RL-001 …)를 저장하고 읽을 때 현재 이름으로 해석한다 ──
// 열 목록은 S10_CODE_USAGE(코드 삭제 때 사용 건수를 세는 위치)와 같다: [{cat,sheet,col,multi}]
const HR_CODE_COLS=S10_HR_CODE_CATS.flatMap(cat=>(S10_CODE_USAGE[cat]||[]).map(([sheet,col,multi])=>({cat,sheet,col,multi})));
const HR_CODE_RE=/^(RL|IN|PT|FR)-\d+$/;
// S10 행 → {코드군:{byName,byCode}}. 사용 중지 코드도 포함(과거 기록 해석용). code_id 가 없는 행은 제외
function hrCodeMapOf(s10rows){
  const m={}; S10_HR_CODE_CATS.forEach(c=>m[c]={byName:new Map(),byCode:new Map()});
  (s10rows||[]).forEach(r=>{ const e=m[r.category]; if(!e) return; const n=String(r.setting_key||'').trim(), id=String(r.code_id||'').trim(); if(n&&id){ e.byName.set(n,id); e.byCode.set(id,n); } });
  return m;
}
// 한 칸(쉼표 목록일 수 있음)의 이름 → 코드. 이미 코드이거나 못 찾으면 그대로. manual: {이름:코드}
function hrCellToCodes(map,cat,v,multi,manual){
  const e=map&&map[cat]; if(!e) return v;
  const one=x=>{ const n=String(x??'').trim(); if(!n||HR_CODE_RE.test(n)) return n; if(manual&&manual[n]) return manual[n];
    const c=e.byName.get(n); if(c) return c; const z=n.replace(/\s+/g,''); for(const [k,id] of e.byName) if(k.replace(/\s+/g,'')===z) return id; return n; };
  return multi?String(v??'').split(',').map(one).filter(x=>x!=='').join(','):one(v);
}
// 코드 → 현재 이름. 코드가 아니거나 못 찾으면 그대로
function hrCellToNames(map,cat,v,multi){
  const e=map&&map[cat]; if(!e) return v;
  const one=x=>{ const n=String(x??'').trim(); return (HR_CODE_RE.test(n)&&e.byCode.get(n))||n; };
  return multi?String(v??'').split(',').map(one).filter(x=>x!=='').join(','):one(v);
}
// 읽은 행 객체 목록/쓸 객체를 변환(제자리). dir: 'names'(읽기) | 'codes'(쓰기)
function hrApplyCodeCols(sheet,rows,map,dir){
  if(!map) return rows;
  HR_CODE_COLS.filter(c=>c.sheet===sheet).forEach(c=>{
    (rows||[]).forEach(r=>{ if(r[c.col]===undefined||r[c.col]==='') return; r[c.col]=dir==='codes'?hrCellToCodes(map,c.cat,r[c.col],c.multi):hrCellToNames(map,c.cat,r[c.col],c.multi); });
  });
  return rows;
}

// v4.4.0 영업 데이터(DB 이전 대상 시트 5개)의 표 이름 · 기본키 · 열 형식 — 한 곳(설계서 phase2-sales-db-migration-design v0.1 §4).
// 열 형식: int 정수(금액 · 확도) / num 숫자(수량 · M/M) / date 날짜(YYYY-MM-DD) / status 사업기회 상태 / 그 밖은 글자.
// touch: DB 가 최종 변경 일시(updated_at) · 변경자(updated_by)를 자동으로 적는 표. 조회 관문(js/db.js)과 이전 도구(js/migrate.js)가 함께 쓴다.
const SALES_TABS={
  S01:{table:'sales_pipeline',pk:['pipeline_id'],touch:true,types:{probability:'int',contract_amount:'int',expected_start:'date',expected_end:'date',status:'status',created_at:'date'}},
  S03:{table:'sales_project',pk:['project_id'],touch:true,types:{contract_amount:'int',start_date:'date',end_date:'date'}},
  S12:{table:'sales_estimate',pk:['estimate_id'],touch:true,types:{qty:'num',unit_price:'int',buy_price:'int',amount:'int',mm:'num',start_date:'date',end_date:'date',created_at:'date'}},
  S14:{table:'sales_history',pk:['hist_id'],touch:false,types:{}},
  S11:{table:'sales_grade_rate',pk:['set_id','grade'],touch:false,types:{sell_price:'int',buy_price:'int'}},
};
// 계산 설정(견적 · 프로젝트 화면이 쓰는 값) — 전환 뒤에는 DB(app_setting 의 calc.<키>)가 원본이다. 설정 시트(S10 hr_setting)의 같은 키를 대신한다.
const CALC_SETTING_KEYS=['mm_round_digit','mm_mode','cut_unit','cut_mode','lab_ins_ei_rate','lab_ins_ia_rate','lab_ins_expense','lab_ins_min'];
// v4.5.0 인력 데이터(DB 이전 대상 시트 18개 + 인력 코드)의 표 이름 · 이름 · 참조 · 필수 열 — 한 곳(설계서 phase3-hr-db-migration-design v0.1 §4).
// 열 이름 · 형태 · 허용값은 위 HR_TABS 가 원본이다(hrDbType 이 DB 형식으로 옮긴다). db/008_hr.sql 은 이 정의에서 만든다(tests/gen_db_hr.js — tests/db_hr.mjs 가 일치를 확인).
// ref: {열: 참조하는 시트} — DB 가 강제하는 참조. req: 비어 있으면 안 되는 열(기본키 제외). 순서(HR_DB_ORDER)는 참조되는 표가 먼저 온다.
// 강제하지 않는 참조: S32.pipeline_id · S25.project_id(영업 자료 — 삭제 · 포기되어도 번호를 유지한다), S25.source_contact_id(S26 과 서로 참조).
const HR_DB={
  S27:{table:'hr_party',name:'거래처',ref:{},req:[]},
  S36:{table:'hr_party_contact',name:'거래처 담당자',ref:{party_id:'S27'},req:['party_id']},
  S32:{table:'hr_request',name:'인력 의뢰',ref:{requester_party_id:'S27',end_client_party_id:'S27'},req:[]},
  S33:{table:'hr_request_line',name:'의뢰 라인',ref:{request_id:'S32'},req:['request_id']},
  S34:{table:'hr_search_order',name:'서치업체 발송',ref:{request_id:'S32',line_id:'S33',party_id:'S27'},req:['request_id']},
  S20:{table:'hr_person',name:'인력',ref:{merged_into:'S20'},req:[]},
  S39:{table:'hr_person_private',name:'연락처',ref:{person_id:'S20'},req:[]},
  S37:{table:'hr_agent_run',name:'이력서 읽기 요청',ref:{},req:[]},
  S28:{table:'hr_person_file',name:'이력서 파일 기록',ref:{person_id:'S20',source_party_id:'S27',match_person_id:'S20',run_id:'S37',order_id:'S34'},req:[]},
  S31:{table:'hr_candidacy',name:'후보',ref:{line_id:'S33',person_id:'S20',via_party_id:'S27',order_id:'S34',resume_file_id:'S28'},req:['line_id','person_id']},
  S38:{table:'hr_cand_stage_log',name:'후보 단계 기록',ref:{cand_id:'S31'},req:['cand_id']},
  S21:{table:'hr_person_role',name:'인력 역할',ref:{person_id:'S20'},req:['person_id']},
  S22:{table:'hr_person_skill',name:'인력 기술',ref:{person_id:'S20'},req:['person_id']},
  S24:{table:'hr_person_cert',name:'학력 · 자격',ref:{person_id:'S20'},req:['person_id']},
  S23:{table:'hr_person_career',name:'경력',ref:{person_id:'S20',client_party_id:'S27',file_id:'S28'},req:['person_id']},
  S25:{table:'hr_assignment',name:'투입 · 현행 프로젝트',ref:{person_id:'S20',client_party_id:'S27',via_party_id:'S27'},req:['person_id']},
  S26:{table:'hr_contact_log',name:'접촉 이력',ref:{person_id:'S20',assign_id:'S25'},req:['person_id']},
  S29:{table:'hr_rating',name:'평가',ref:{person_id:'S20'},req:['person_id']},
};
const HR_DB_ORDER=Object.keys(HR_DB);
// 인력 코드(S10 의 4개 분류) → hr_code. 열 이름은 S10 과 같고, sort 는 시트의 행 순서(DB 는 행 순서를 보관하지 않는다).
const HR_CODE_DB={table:'hr_code',name:'인력 코드',cats:['role','industry','project_type','fail_reason'],cols:['code_id','category','setting_key','setting_value','description','updated_at','is_active','sort','sector']};
// 화면에 묶어 보여 주는 단위(설정 화면 「인력 데이터 이전」 카드). CODE = 인력 코드.
const HR_DB_GROUPS=[
  {name:'거래처 · 담당자',keys:['S27','S36']},{name:'의뢰 · 라인 · 발송',keys:['S32','S33','S34']},{name:'후보 · 단계 기록',keys:['S31','S38']},
  {name:'인력 · 연락처 · 경력 등',keys:['S20','S39','S21','S22','S24','S23','S25','S26','S28','S29']},{name:'이력서 읽기 요청',keys:['S37']},{name:'인력 코드',keys:['CODE']},
];
// v4.6.0 인력 설정값 6종(설계서 phase3 §4.4) — 전환 뒤 원본은 DB(app_setting 의 hr.* 키). 화면에는 설정 시트(S10)의 hr_setting 줄과 같은 모양으로 돌려준다(js/db.js).
const HR_SETTING_KEYS=['short_tenure_months','exit_alert_days','reconfirm_days','grade_rule','order_msg_template','claude_prompt_template'];
// 전환 확정 때 권한표대로 열리는 인력 화면 6개(db/009 hr_cutover 와 같은 목록). 「이력서 등록」(stf_intake)은 이력서 파일 처리(3-C) 전까지 관리자만 이용한다.
const HR_DB_SCREENS=['stf_req','stf_req_detail','stf_cand_add','candidate','stf_cand_detail','party'];
// 시트 열 형태(HR_TABS) → DB 형식: text 글자 / int 정수 / num 소수 / date 날짜 / ym 연-월 / dt 일시(글자로 보관 — 수정 일시는 동시 수정 판정에 글자 그대로 쓴다) / enum 정해진 값
function hrDbType(t){ return t==='N0'?'int':t==='N1'?'num':t==='D'?'date':t==='M'?'ym':t==='DT'?'dt':(t==='E'||t==='YN')?'enum':'text'; }
// v4.7.0 자금 데이터(DB 이전 대상 시트 10개 + 설정 시트의 남은 항목)의 표 이름 · 이름 · 기본키 · 열 형식 — 한 곳(설계서 phase4-fin-db-migration-design v0.1 §4, 4-A).
// 열 이름과 순서는 위 HEADERS 가 원본이다. db/010_fin.sql 은 이 정의에서 만든다(tests/gen_db_fin.js — tests/db_fin.mjs 가 일치를 확인).
// 열 형식: int 정수(금액 · 건수 · 연도) / num 숫자(M/M · 정합도) / date 날짜(YYYY-MM-DD) / ym 연-월(YYYY-MM) / dtp 일시(앞 10자가 날짜 — 통장 거래의 시분초를 글자 그대로 보존) / 그 밖은 글자.
// v4.7.1: 실제 입금일 · 실제 지급일(recv_actual_date · pay_actual_date)은 dtp 다 — 통장 대사가 통장 거래의 일시(시분초 포함)를 그대로 적는다(cashflow.html). 날짜만 있는 값도 있다(지급 스케줄의 지급완료 기록).
// 빈 값은 모두 null 로 보관한다(0 으로 바꾸지 않는다) — 화면이 「빈 값」과 「0」을 구분하는 열이 있다(실잔액 · 실납부액 · 단가).
// req: 비어 있으면 안 되는 열(기본키 제외). proj: 프로젝트 번호 열(DB 가 참조를 강제하지 않는다 — 삭제된 프로젝트의 행을 빼면 자금수지 합계가 달라진다). match: 통장 대사 연결 열(matched_txn_id)이 있는 표.
// S08(월 실적)은 읽는 화면이 없어 이전하지 않는다(설계서 §2.2 F6).
const FIN_DB={
  S04:{table:'fin_revenue',name:'매출',pk:'revenue_id',req:[],proj:'project_id',match:true,
    types:{year_month:'ym',tax_invoice_amt:'int',cash_recv_amt:'int',cash_recv_date:'date',vat_amt:'int',invoice_plan_date:'date',invoice_date:'date',recv_actual_date:'dtp'}},
  S05:{table:'fin_cost',name:'매입',pk:'cost_id',req:[],proj:'project_id',match:true,
    types:{year_month:'ym',unit_price:'int',mm:'num',amount:'int',payment_date:'date',vat_amt:'int',invoice_plan_date:'date',invoice_date:'date',pay_actual_date:'dtp'}},
  S17:{table:'fin_milestone',name:'마일스톤',pk:'project_id',req:[],proj:'project_id',match:false,types:{rounds:'int'}},
  S15:{table:'fin_payout',name:'지급 스케줄',pk:'payout_id',req:[],proj:'project_id',match:true,
    types:{year_month:'ym',gross_amt:'int',withheld_amt:'int',ins_emp_amt:'int',employer_amt:'int',net_amt:'int',payment_date:'date',pay_actual_date:'dtp'}},
  S18:{table:'fin_project_change',name:'프로젝트 변경 건',pk:'change_id',req:[],proj:'project_id',match:false,
    types:{effective_date:'date',sell_before:'int',sell_after:'int',buy_before:'int',buy_after:'int'}},
  S06:{table:'fin_fixed_cost',name:'고정비',pk:'fixed_id',req:[],proj:'',match:true,
    types:{year_month:'ym',amount:'int',payment_date:'date',vat_amt:'int',pay_actual_date:'dtp'}},
  S13:{table:'fin_vat',name:'부가세',pk:'vat_id',req:[],proj:'',match:false,
    types:{year:'int',period_start:'date',period_end:'date',due_date:'date',sales_vat:'int',purchase_vat:'int',estimated_payment:'int',actual_payment:'int',paid_date:'date',other_deduct_vat:'int',carry_offset:'int',declared_tax:'int'}},
  S08_DETAIL:{table:'fin_bank_txn',name:'통장 거래',pk:'txn_id',req:['txn_date'],proj:'',match:false,
    types:{txn_date:'dtp',inflow_amt:'int',outflow_amt:'int',balance:'int',year_month:'ym'}},
  S02:{table:'fin_cash_est',name:'추정 자금수지',pk:'year_month',req:[],proj:'',match:false,
    types:{year_month:'ym',est_inflow:'int',est_outflow:'int',est_vat:'int',est_balance:'int'}},
  S09:{table:'fin_dash',name:'추정 대비 실적',pk:'year_month',req:[],proj:'',match:false,
    types:{year_month:'ym',est_balance:'int',act_balance:'int',diff_amount:'int',accuracy_pct:'num'}},
};
const FIN_DB_ORDER=Object.keys(FIN_DB);
// 설정 시트(S10)의 남은 항목 → fin_setting. 인력 코드 4종(hr_code)과 계산 설정 · 인력 설정값(app_setting)은 Phase 2 · 3 에서 옮겼으므로 뺀다.
// sid = 분류 + '/' + 항목 키(이전 도구가 만든다 — 시트에는 없는 열), sort = 시트의 줄 순서(DB 는 행 순서를 보관하지 않는다).
const FIN_SET_DB={table:'fin_setting',name:'자금 코드 · 설정값',cols:['sid','setting_key','setting_value','description','category','updated_at','code_id','is_active','sort']};
// 화면에 묶어 보여 주는 단위(설정 화면 「자금 데이터 이전」 카드). SET = 자금 코드 · 설정값.
const FIN_DB_GROUPS=[
  {name:'매출 · 매입 · 마일스톤',keys:['S04','S05','S17']},{name:'지급 스케줄 · 프로젝트 변경 건',keys:['S15','S18']},{name:'고정비 · 부가세',keys:['S06','S13']},
  {name:'통장 거래',keys:['S08_DETAIL']},{name:'추정 자금수지 · 정합도',keys:['S02','S09']},{name:'자금 코드 · 설정값',keys:['SET']},
];
// 번호 형식(DB 가 발급 — 4-B 의 저장 함수가 쓴다). 모두 「접두-연도-일련 3자리」.
const FIN_ID_SPEC={S04:'REV-',S05:'COST-',S06:'FIX-',S18:'CHG-'};
// v4.9.0 마감 기준과 마감 잠금(설계서 close-process-design v0.1). 마감 종류와 표별 판정 대상의 원본 — db/012_close.sql close_spec 과 같은 내용이다(tests/db_close.mjs 가 다르면 실패).
// CLOSE_KINDS: 마감 종류(순서 = 마감 순서). def = 기준일 기본값(말일 기준 며칠).
// CLOSE_SPEC: 표마다 [{k 마감 종류, d 「일어난 날짜」 열, g 그 날짜가 있는 행에서 바뀌면 잠금 대상이 되는 열}]. 날짜 열의 앞 7자(연-월)가 판정 대상 달이다.
const CLOSE_KINDS=[{kind:'TAX',name:'세금계산서 마감',def:2},{kind:'FIN',name:'재무마감',def:7}];
const CLOSE_SPEC={
  S04:[{k:'TAX',d:'invoice_date',g:['tax_invoice_amt','vat_amt']},{k:'FIN',d:'recv_actual_date',g:['is_received','matched_txn_id','cash_recv_amt']}],
  S05:[{k:'TAX',d:'invoice_date',g:['amount','vat_amt']},{k:'FIN',d:'pay_actual_date',g:['matched_txn_id']}],
  S15:[{k:'FIN',d:'pay_actual_date',g:['matched_txn_id','gross_amt','net_amt']}],
  S06:[{k:'FIN',d:'pay_actual_date',g:['matched_txn_id']},{k:'FIN',d:'year_month',g:['amount']}],
  S08_DETAIL:[{k:'FIN',d:'txn_date',g:['description','inflow_amt','outflow_amt','balance','recv','branch','category','type_code']}],
  S13:[{k:'FIN',d:'paid_date',g:['actual_payment','status']}],
};
if(typeof module!=='undefined'&&module.exports) module.exports={PARTY_ROLE_MAP,partyRolesNew,STD_KEYS,rateBandOf,CLOSE_KINDS,CLOSE_SPEC,FIN_DB,FIN_DB_ORDER,FIN_SET_DB,FIN_DB_GROUPS,FIN_ID_SPEC,S10_CODE_CATS,SALES_TABS,CALC_SETTING_KEYS,HR_SETTING_KEYS,HR_DB_SCREENS,S10_HR_SETTING_CAT,NUMERIC_COLS,HR_TABS,HR_COLS,HEADERS,R,HR_DB,HR_DB_ORDER,HR_CODE_DB,HR_DB_GROUPS,hrDbType,HR_DELETABLE,HR_CODE_COLS,HR_CODE_RE,hrCodeMapOf,hrCellToCodes,ZERO_DEFAULT_COLS,ST};
