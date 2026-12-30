// tests/_hr_fixture.js — 인력 시트 18개 + 설정 시트(S10)의 시험용 자료(v4.5.0). 시트에서 읽은 모양(글자, 쉼표가 든 숫자, 뒤쪽 빈 칸 생략, 빈 줄)으로 만든다.
// 일부러 넣은 것: 코드 열에 남은 이름(바꿀 수 있는 것 · 없는 것), 날짜만 있는 수정 일시, 따옴표 · 줄바꿈, 합쳐서 숨긴 인력, 번호가 빈 줄, 코드 번호가 없는 코드 줄.
const S=require('../js/schema.js');
function make(){
  const H=k=>S.HEADERS[k].slice();
  const row=(k,o)=>{ const r=H(k).map(h=>o[h]===undefined?'':String(o[h])); while(r.length&&r[r.length-1]==='') r.pop(); return r; };
  const tab=(k,list)=>[H(k),...list.map(o=>Array.isArray(o)?o:row(k,o))];
  const U='2026-11-02 10:15:30';
  const d={};
  d.S10=[H('S10'),
    ['PM','','','role','2026-10-12','RL-001','Y'],['개발','동의어: 개발자','','role','2026-10-12','RL-002','Y'],['튜너','','','role','2026-10-12','RL-003','N'],['코드 없는 역할','','','role','',''],
    ['보험','','','industry','','IN-001','Y'],['차세대','','','project_type','','PT-001','Y'],['후보 부족','','','fail_reason','','FR-001','Y'],
    ['short_tenure_months','3','단기 이력 기준 개월','hr_setting'],['매출입금','','','txn_type','','TT-S01','Y']];
  d.S27=tab('S27',[{party_id:'PTY-001',name:'직접',roles:'경로',is_active:'Y',created_at:'2026-10-10',updated_at:'2026-10-10'},{party_id:'PTY-002',name:'내부',roles:'경로',is_active:'Y'},
    {party_id:'PTY-003',name:'비아이데이터',roles:'서치업체,인력업체',main_phone:'02-123-4567',memo:"메모, '따옴표' \"큰따옴표\"\n줄바꿈",is_active:'Y',created_at:'2026-10-11',updated_at:U},
    {party_id:'PTY-004',name:'A생명',roles:'고객',is_active:'Y',updated_at:U}]);
  d.S36=tab('S36',[{pcontact_id:'PCT-0001',party_id:'PTY-003',name:'박담당',title:'과장',phone:'010-1111-2222',email:'park@example.com',is_primary:'Y',is_active:'Y',created_at:'2026-10-11',updated_at:U}]);
  d.S32=tab('S32',[{request_id:'REQ-2026-001',alias:'A생명 차세대',requester_party_id:'PTY-004',disclose_client:'Y',work_place:'여의도',start_ym:'2027-01',duration_months:'6',received_at:'2026-11-01',closed_state:'진행',pipeline_id:'PL-2026-001',created_at:'2026-11-01',updated_at:U},
    {request_id:'REQ-2026-002',alias:'B사 운영',received_at:'2026-11-03',closed_state:'실패',fail_reason_code:'FR-001',created_at:'2026-11-03',updated_at:U},[],
    {request_id:'REQ-2026-003',alias:'상태 없는 의뢰',created_at:'2026-11-05',updated_at:'2026-11-05'}]);
  d.S33=tab('S33',[{line_id:'LN-0001',request_id:'REQ-2026-001',line_no:'1',role_codes:'RL-001,RL-002',grade:'고급',headcount:'2',industry:'IN-001',project_type:'PT-001',rate_sell:'12,000,000',rate_buy_target:'9,500,000',is_cancelled:'N',created_at:'2026-11-01',updated_at:U},
    {line_id:'LN-0002',request_id:'REQ-2026-002',line_no:'1',role_codes:'PM',grade:'특급',headcount:'1',is_cancelled:'N',created_at:'2026-11-03',updated_at:U}]);
  d.S34=tab('S34',[{order_id:'ORD-00001',request_id:'REQ-2026-001',line_id:'LN-0001',party_id:'PTY-003',sent_at:'2026-11-01',reply_due:'2026-11-04',offered_rate_buy:'9500000',conditions:'여의도, 6개월',reply_state:'후보 추천',replied_at:'2026-11-02',created_at:'2026-11-01',updated_at:U}]);
  d.S20=tab('S20',[{person_id:'PSN-0001',name:'홍길동',birth_date:'1980-01-01',birth_year:'1980',birth_precision:'일',birth_source:'이력서',gender:'남',employment_type:'프리랜서',grade:'고급',career_years_reported:'12.5',desired_rate_text:'950',desired_rate:'9,500,000',avail_from:'2027-01-01',review_state:'확정',is_active:'Y',created_at:'2026-11-02',updated_at:U},
    {person_id:'PSN-0002',name:'김개발',grade:'중급',review_state:'검토필요',is_active:'Y',created_at:'2026-11-02',updated_at:U},
    {person_id:'PSN-0003',name:'김개발(중복)',merged_into:'PSN-0002',is_active:'N',created_at:'2026-11-02',updated_at:U},['','번호가 빈 줄']]);
  d.S39=tab('S39',[{person_id:'PSN-0001',rid_head7:'8001011',mobile:'010-1234-5678',email:'hong@example.com',contact_source:'서치업체',contact_requested_at:'2026-11-02',contact_acquired_at:'2026-11-03',updated_at:U},{person_id:'PSN-0002',updated_at:U}]);
  d.S37=tab('S37',[{run_id:'RUN-00001',trigger:'수동 파일',target_ref:'https://drive.example/f1',requested_at:U,started_at:U,finished_at:U,state:'완료',cnt_new:'1',cnt_updated:'',cnt_review:'',cnt_fail:''}]);
  d.S28=tab('S28',[{file_id:'FIL-00001',person_id:'PSN-0001',drive_file_id:'drv1',file_name:'홍길동_이력서.docx',drive_url:'https://drive.example/f1',file_hash:'abcd1234abcd1234',version_no:'1',source_party_id:'PTY-003',received_at:'2026-11-02',parse_status:'성공',run_id:'RUN-00001',parsed_at:'2026-11-02',created_at:'2026-11-02',order_id:'ORD-00001'}]);
  d.S31=tab('S31',[{cand_id:'CND-00001',line_id:'LN-0001',person_id:'PSN-0001',via_party_id:'PTY-003',order_id:'ORD-00001',stage:'인터뷰',interview_type:'비대면',interview_at:'2026-11-10',rate_buy:'9,500,000',rate_sell:'12,000,000',resume_file_id:'FIL-00001',is_adopted:'N',fit_state:'확정',fit_level:'상',client_exp:'있음',created_at:'2026-11-02',updated_at:U},
    {cand_id:'CND-00002',line_id:'LN-0001',person_id:'PSN-0002',via_party_id:'PTY-003',stage:'탈락',fail_reason_code:'인터뷰 탈락',created_at:'2026-11-02',updated_at:U}]);
  d.S38=tab('S38',[{log_id:'STG-000001',cand_id:'CND-00001',stage:'추천수령',stage_date:'2026-11-02',created_at:'2026-11-02'},{log_id:'STG-000002',cand_id:'CND-00001',stage:'인터뷰',stage_date:'2026-11-08',memo:'비대면',created_at:'2026-11-08'},{log_id:'STG-000003',cand_id:'CND-00002',stage:'탈락',stage_date:'2026-11-09',created_at:'2026-11-09'}]);
  d.S21=tab('S21',[{prole_id:'PRL-00001',person_id:'PSN-0001',role_code:'RL-002',level:'주력',created_at:'2026-11-02',updated_at:U}]);
  d.S22=tab('S22',[{pskill_id:'PSK-00001',person_id:'PSN-0001',skill_type:'언어',skill_name:'Java',level:'상',created_at:'2026-11-02',updated_at:U}]);
  d.S24=tab('S24',[{cert_id:'CRT-00001',person_id:'PSN-0001',kind:'자격',name:'정보처리기사',org:'한국산업인력공단',cert_date:'2005-06',created_at:'2026-11-02',updated_at:U}]);
  d.S23=tab('S23',[{career_id:'CAR-000001',person_id:'PSN-0001',kind:'프로젝트',employer:'프리랜서',client_name:'A생명',client_party_id:'PTY-004',project_name:'차세대',industry:'보험',project_type:'PT-001',role_text:'개발',role_codes:'RL-002',start_ym:'2024-01',end_ym:'2024-12',is_current:'N',duration_months:'12',duration_basis:'날짜계산',tasks:'계약 관리 개발\n- 배치 "야간" 처리',origin:'resume',file_id:'FIL-00001',line_key:'k1',review_state:'확정',pending_json:'{"a":1}',created_at:'2026-11-02',updated_at:U}]);
  d.S25=tab('S25',[{assign_id:'ASG-00001',person_id:'PSN-0001',assign_kind:'HFC 투입',project_id:'PRJ-2026-001',client_name:'A생명',project_name:'차세대',role_code:'RL-002',start_ym:'2027-01',end_ym:'2027-06',confidence:'확정',status:'진행',load_pct:'100',via_party_id:'PTY-003',info_source:'본인',created_at:'2026-11-12',updated_at:U}]);
  d.S26=tab('S26',[{contact_id:'CT-000001',person_id:'PSN-0001',contact_date:'2026-11-12',type:'통화',direction:'발신',summary:'투입 가능 확인',assign_id:'ASG-00001',created_at:'2026-11-12',updated_at:U}]);
  d.S29=tab('S29',[{rating_id:'RTG-00001',person_id:'PSN-0001',flag:'화이트',reason:'성실',rated_at:'2026-11-12',created_at:'2026-11-12'}]);
  return d;
}
// 화면 시험용: 탭 이름을 키로 하는 모양
function byTab(d){ const o={}; Object.keys(d).forEach(k=>{ o[S.R[k][0]]=d[k]; }); return o; }
// 이 자료의 기대 값(이전 대상 행 수)
const EXPECT={S27:4,S36:1,S32:3,S33:2,S34:1,S20:3,S39:2,S37:1,S28:1,S31:2,S38:3,S21:1,S22:1,S24:1,S23:1,S25:1,S26:1,S29:1,CODE:6};
module.exports={make,byTab,EXPECT};
