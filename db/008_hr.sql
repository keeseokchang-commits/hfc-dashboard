-- HFC 경영관리 DB 008 — 인력 데이터(의뢰·후보·인력·거래처 등 표 18개 + 인력 코드) (Phase 3 설계서 phase3-hr-db-migration-design v0.1 §4, 승인 2026-12-29, 3-A / v4.5.0)
-- 변경 문서: db-physical-change-011 / 실행 위치: Supabase SQL Editor(운영 프로젝트). 여러 번 실행해도 같은 결과가 된다.
-- 이 파일은 js/schema.js 의 인력 정의에서 만든다(tests/gen_db_hr.js). 직접 고치지 않는다.
-- 내용: ① 표 19개(열 이름은 시트의 열 이름 그대로) ② 접근 규칙 ③ 번호 발급 · 행 추가 함수 ④ 시트 → DB 이전 함수 ⑤ 백업 대상 등록
-- 원칙: ① 로그인하지 않은 호출(anon)에는 어떤 권한도 주지 않는다. ② 빈 값은 null 로 보관한다(참조 열의 빈 값을 DB 가 받도록 — 화면에는 빈 글자로 돌려준다).
--       ③ 이전 함수는 관리자만, 전환 확정 전에만 실행된다. ④ 후보 단계 기록은 추가만 가능하다. ⑤ 삭제는 현행 화면이 허용하는 표만 허용한다.
-- 3-A 에서는 화면이 아직 시트를 이용한다. 이 표를 읽고 쓰는 것은 설정 화면 「인력 데이터 이전」 카드뿐이다.

-- 1. 표 ---------------------------------------------------------------
create table if not exists public.hr_party(          -- S27_PARTY 거래처
  party_id text primary key,
  name text,
  roles text,
  aliases text,
  main_phone text,
  memo text,
  is_active text check (is_active in ('Y','N')),
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  rate_band text check (rate_band in ('컨설팅펌','금융','공공'))
);
create table if not exists public.hr_party_contact(          -- S36_PARTY_CONTACT 거래처 담당자
  pcontact_id text primary key,
  party_id text not null references public.hr_party(party_id),
  name text,
  title text,
  phone text,
  email text,
  contact_memo text,
  last_contacted_at date,
  is_primary text check (is_primary in ('Y','N')),
  is_active text check (is_active in ('Y','N')),
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$')
);
create index if not exists hr_party_contact_party_id on public.hr_party_contact(party_id);
create table if not exists public.hr_request(          -- S32_REQUEST 인력 의뢰
  request_id text primary key,
  alias text,
  requester_party_id text references public.hr_party(party_id),
  end_client_name text,
  end_client_party_id text references public.hr_party(party_id),
  disclose_client text check (disclose_client in ('Y','N')),
  work_place text,
  start_ym text check (start_ym ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  start_note text,
  duration_months bigint,
  received_at date,
  requester_due date,
  closed_state text check (closed_state in ('진행','실패','취소')),
  fail_reason_code text,
  pipeline_id text,
  memo text,
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  received_dt text check (received_dt ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  first_reply_dt text check (first_reply_dt ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$')
);
create index if not exists hr_request_requester_party_id on public.hr_request(requester_party_id);
create index if not exists hr_request_end_client_party_id on public.hr_request(end_client_party_id);
create table if not exists public.hr_request_line(          -- S33_REQUEST_LINE 의뢰 라인
  line_id text primary key,
  request_id text not null references public.hr_request(request_id),
  line_no bigint,
  role_codes text,
  grade text check (grade in ('특급','고급','중급','초급')),
  headcount bigint,
  must_skills text,
  nice_skills text,
  industry text,
  project_type text,
  rate_sell bigint,
  rate_buy_target bigint,
  age_min bigint,
  age_max bigint,
  is_cancelled text check (is_cancelled in ('Y','N')),
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$')
);
create index if not exists hr_request_line_request_id on public.hr_request_line(request_id);
create table if not exists public.hr_search_order(          -- S34_SEARCH_ORDER 서치업체 발송
  order_id text primary key,
  request_id text not null references public.hr_request(request_id),
  line_id text references public.hr_request_line(line_id),
  party_id text references public.hr_party(party_id),
  sent_at date,
  reply_due date,
  offered_rate_buy bigint,
  conditions text,
  reply_state text check (reply_state in ('대기','조건 협의 중','후보 추천','후보 없음','종결')),
  replied_at date,
  memo text,
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  sent_dt text check (sent_dt ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  replied_dt text check (replied_dt ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  send_method text check (send_method in ('카카오톡','메일','문자','전화','그 밖'))
);
create index if not exists hr_search_order_request_id on public.hr_search_order(request_id);
create index if not exists hr_search_order_line_id on public.hr_search_order(line_id);
create index if not exists hr_search_order_party_id on public.hr_search_order(party_id);
create table if not exists public.hr_person(          -- S20_PERSON 인력
  person_id text primary key,
  name text,
  name_en text,
  birth_date date,
  birth_year bigint,
  birth_precision text check (birth_precision in ('일','연도추정','미상')),
  birth_source text check (birth_source in ('주민번호','이력서','수동')),
  gender text check (gender in ('남','여')),
  region text,
  employment_type text check (employment_type in ('프리랜서','정규직','법인','기타')),
  grade text check (grade in ('특급','고급','중급','초급')),
  grade_reported text check (grade_reported in ('특급','고급','중급','초급')),
  career_years_reported numeric,
  career_years_manual numeric,
  career_manual_note text,
  career_manual_at date,
  desired_rate_text text,
  desired_rate bigint,
  avail_text text,
  avail_from date,
  summary text,
  review_state text check (review_state in ('확정','검토필요')),
  merged_into text references public.hr_person(person_id),
  is_active text check (is_active in ('Y','N')),
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  name_temp text check (name_temp in ('Y','N')),
  name_only text check (name_only in ('Y','N'))
);
create index if not exists hr_person_merged_into on public.hr_person(merged_into);
create table if not exists public.hr_person_private(          -- S39_PERSON_PRIVATE 연락처
  person_id text primary key references public.hr_person(person_id),
  rid_head7 text,
  mobile text,
  email text,
  contact_source text check (contact_source in ('서치업체','후보 본인','이력서 기재')),
  contact_requested_at date,
  contact_acquired_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$')
);
create table if not exists public.hr_agent_run(          -- S37_AGENT_RUN 이력서 읽기 요청
  run_id text primary key,
  trigger text check (trigger in ('정기','수동 폴더','수동 파일')),
  target_ref text,
  requested_at text check (requested_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  started_at text check (started_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  finished_at text check (finished_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  state text check (state in ('요청됨','실행 중','완료','실패')),
  cnt_new bigint,
  cnt_updated bigint,
  cnt_review bigint,
  cnt_fail bigint,
  error text
);
create table if not exists public.hr_person_file(          -- S28_PERSON_FILE 이력서 파일 기록
  file_id text primary key,
  person_id text references public.hr_person(person_id),
  drive_file_id text,
  file_name text,
  drive_url text,
  file_hash text,
  version_no bigint,
  source_party_id text references public.hr_party(party_id),
  received_at date,
  parse_status text check (parse_status in ('대기','성공','읽기실패','검토필요','동일인확인','합침완료','처리종료')),
  parse_error text,
  match_person_id text references public.hr_person(person_id),
  run_id text references public.hr_agent_run(run_id),
  parsed_at date,
  created_at date,
  order_id text references public.hr_search_order(order_id),
  consent_at date
);
create index if not exists hr_person_file_person_id on public.hr_person_file(person_id);
create index if not exists hr_person_file_source_party_id on public.hr_person_file(source_party_id);
create index if not exists hr_person_file_match_person_id on public.hr_person_file(match_person_id);
create index if not exists hr_person_file_run_id on public.hr_person_file(run_id);
create index if not exists hr_person_file_order_id on public.hr_person_file(order_id);
create table if not exists public.hr_candidacy(          -- S31_CANDIDACY 후보
  cand_id text primary key,
  line_id text not null references public.hr_request_line(line_id),
  person_id text not null references public.hr_person(person_id),
  via_party_id text references public.hr_party(party_id),
  order_id text references public.hr_search_order(order_id),
  stage text check (stage in ('추천수령','회신','서류통과','인터뷰','선정','계약','탈락','철회')),
  interview_type text check (interview_type in ('대면','비대면')),
  interview_at date,
  fail_reason_code text,
  rate_buy bigint,
  rate_sell bigint,
  resume_file_id text references public.hr_person_file(file_id),
  is_adopted text check (is_adopted in ('Y','N')),
  fit_state text check (fit_state in ('초안','확정')),
  fit_level text check (fit_level in ('상','중','하')),
  fit_reason text,
  pitch_points text,
  concern_note text,
  client_exp text check (client_exp in ('있음','없음','확인 필요')),
  client_exp_note text,
  industry_exp text check (industry_exp in ('있음','없음','확인 필요')),
  industry_exp_note text,
  type_exp text check (type_exp in ('있음','없음','확인 필요')),
  type_exp_note text,
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$')
);
create index if not exists hr_candidacy_line_id on public.hr_candidacy(line_id);
create index if not exists hr_candidacy_person_id on public.hr_candidacy(person_id);
create index if not exists hr_candidacy_via_party_id on public.hr_candidacy(via_party_id);
create index if not exists hr_candidacy_order_id on public.hr_candidacy(order_id);
create index if not exists hr_candidacy_resume_file_id on public.hr_candidacy(resume_file_id);
create table if not exists public.hr_cand_stage_log(          -- S38_CAND_STAGE_LOG 후보 단계 기록
  log_id text primary key,
  cand_id text not null references public.hr_candidacy(cand_id),
  stage text check (stage in ('추천수령','회신','서류통과','인터뷰','선정','계약','탈락','철회')),
  stage_date date,
  memo text,
  created_at date
);
create index if not exists hr_cand_stage_log_cand_id on public.hr_cand_stage_log(cand_id);
create table if not exists public.hr_person_role(          -- S21_PERSON_ROLE 인력 역할
  prole_id text primary key,
  person_id text not null references public.hr_person(person_id),
  role_code text,
  level text check (level in ('주력','가능','보조')),
  evidence text,
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$')
);
create index if not exists hr_person_role_person_id on public.hr_person_role(person_id);
create table if not exists public.hr_person_skill(          -- S22_PERSON_SKILL 인력 기술
  pskill_id text primary key,
  person_id text not null references public.hr_person(person_id),
  skill_type text check (skill_type in ('DBMS','언어','도구','업무도메인')),
  skill_name text,
  level text check (level in ('상','중','하')),
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$')
);
create index if not exists hr_person_skill_person_id on public.hr_person_skill(person_id);
create table if not exists public.hr_person_cert(          -- S24_PERSON_CERT 학력 · 자격
  cert_id text primary key,
  person_id text not null references public.hr_person(person_id),
  kind text check (kind in ('학력','자격','교육')),
  name text,
  org text,
  cert_date text check (cert_date ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$')
);
create index if not exists hr_person_cert_person_id on public.hr_person_cert(person_id);
create table if not exists public.hr_person_career(          -- S23_PERSON_CAREER 경력
  career_id text primary key,
  person_id text not null references public.hr_person(person_id),
  kind text check (kind in ('회사재직','프로젝트')),
  employer text,
  client_name text,
  client_party_id text references public.hr_party(party_id),
  project_name text,
  industry text,
  project_type text,
  role_text text,
  role_codes text,
  start_ym text check (start_ym ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  end_ym text check (end_ym ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  is_current text check (is_current in ('Y','N')),
  duration_months bigint,
  duration_basis text check (duration_basis in ('날짜계산','기간표기','추정')),
  duration_text text,
  tasks text,
  env text,
  tech text,
  exit_reason text check (exit_reason in ('정상종료','중도이탈','사유불명')),
  origin text check (origin in ('resume','수동')),
  file_id text references public.hr_person_file(file_id),
  line_key text,
  review_state text check (review_state in ('확정','검토필요')),
  pending_json text,
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  orig_json text,
  edited_at date
);
create index if not exists hr_person_career_person_id on public.hr_person_career(person_id);
create index if not exists hr_person_career_client_party_id on public.hr_person_career(client_party_id);
create index if not exists hr_person_career_file_id on public.hr_person_career(file_id);
create table if not exists public.hr_assignment(          -- S25_ASSIGNMENT 투입 · 현행 프로젝트
  assign_id text primary key,
  person_id text not null references public.hr_person(person_id),
  assign_kind text check (assign_kind in ('HFC 투입','외부 투입')),
  project_id text,
  client_name text,
  client_party_id text references public.hr_party(party_id),
  project_name text,
  role_code text,
  start_ym text check (start_ym ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  end_ym text check (end_ym ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  confidence text check (confidence in ('확정','예정','불확실')),
  status text check (status in ('진행','종료','취소')),
  load_pct bigint,
  via_party_id text references public.hr_party(party_id),
  info_source text check (info_source in ('본인','서치업체','지인·기타')),
  source_contact_id text,
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'),
  est_name text,
  start_date date,
  end_date date
);
create index if not exists hr_assignment_person_id on public.hr_assignment(person_id);
create index if not exists hr_assignment_client_party_id on public.hr_assignment(client_party_id);
create index if not exists hr_assignment_via_party_id on public.hr_assignment(via_party_id);
create table if not exists public.hr_contact_log(          -- S26_CONTACT_LOG 접촉 이력
  contact_id text primary key,
  person_id text not null references public.hr_person(person_id),
  contact_date date,
  type text check (type in ('통화','문자','메일','미팅','기타')),
  direction text check (direction in ('발신','수신')),
  summary text,
  feedback text,
  next_action text,
  next_date date,
  assign_id text references public.hr_assignment(assign_id),
  created_at date,
  updated_at text check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$')
);
create index if not exists hr_contact_log_person_id on public.hr_contact_log(person_id);
create index if not exists hr_contact_log_assign_id on public.hr_contact_log(assign_id);
create table if not exists public.hr_rating(          -- S29_RATING 평가
  rating_id text primary key,
  person_id text not null references public.hr_person(person_id),
  flag text check (flag in ('화이트','일반','블랙')),
  reason text,
  rated_at date,
  created_at date
);
create index if not exists hr_rating_person_id on public.hr_rating(person_id);
create table if not exists public.hr_code(          -- S10_SETTINGS 의 인력 코드 4종(역할 · 산업 · 프로젝트 유형 · 실패 사유)
  code_id text primary key,
  category text not null check (category in ('role','industry','project_type','fail_reason')),
  setting_key text not null,
  setting_value text,
  description text,
  updated_at text,
  is_active text,
  sort int not null default 0,
  sector text check (sector in ('금융','공공','일반 기업'))   -- v5.2.0 분야(업종 코드에만 지정)
);
create index if not exists hr_code_category on public.hr_code(category);

-- 전환 상태, 마지막 이전 결과, 마지막 대조 결과(설정 화면 「인력 데이터 이전」 카드가 읽는다). hr_source: sheet = 화면이 시트 이용, db = 전환 확정(3-B).
insert into public.app_setting(setting_key, setting_value) values ('hr_source','sheet'), ('hr_migrate_last',''), ('hr_compare_last','')
on conflict (setting_key) do nothing;

-- 2. 접근 규칙 ---------------------------------------------------------
-- 조회: 인력 묶음 「보기」 이상. 등록 · 수정: 인력 묶음 「보기 · 수정」. 삭제: 현행 화면이 허용하는 표만(HR_DELETABLE). 연락처 표도 같은 규칙이다(설계서 D2).
alter table public.hr_party enable row level security;
drop policy if exists hr_party_sel on public.hr_party;
create policy hr_party_sel on public.hr_party for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_party_ins on public.hr_party;
create policy hr_party_ins on public.hr_party for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_party_upd on public.hr_party;
create policy hr_party_upd on public.hr_party for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_party_del on public.hr_party;
create policy hr_party_del on public.hr_party for delete to authenticated using (public.app_can('G-HR','E'));
alter table public.hr_party_contact enable row level security;
drop policy if exists hr_party_contact_sel on public.hr_party_contact;
create policy hr_party_contact_sel on public.hr_party_contact for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_party_contact_ins on public.hr_party_contact;
create policy hr_party_contact_ins on public.hr_party_contact for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_party_contact_upd on public.hr_party_contact;
create policy hr_party_contact_upd on public.hr_party_contact for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_party_contact_del on public.hr_party_contact;
create policy hr_party_contact_del on public.hr_party_contact for delete to authenticated using (public.app_can('G-HR','E'));
alter table public.hr_request enable row level security;
drop policy if exists hr_request_sel on public.hr_request;
create policy hr_request_sel on public.hr_request for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_request_ins on public.hr_request;
create policy hr_request_ins on public.hr_request for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_request_upd on public.hr_request;
create policy hr_request_upd on public.hr_request for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_request_del on public.hr_request;
create policy hr_request_del on public.hr_request for delete to authenticated using (public.app_can('G-HR','E'));
alter table public.hr_request_line enable row level security;
drop policy if exists hr_request_line_sel on public.hr_request_line;
create policy hr_request_line_sel on public.hr_request_line for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_request_line_ins on public.hr_request_line;
create policy hr_request_line_ins on public.hr_request_line for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_request_line_upd on public.hr_request_line;
create policy hr_request_line_upd on public.hr_request_line for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_request_line_del on public.hr_request_line;
create policy hr_request_line_del on public.hr_request_line for delete to authenticated using (public.app_can('G-HR','E'));
alter table public.hr_search_order enable row level security;
drop policy if exists hr_search_order_sel on public.hr_search_order;
create policy hr_search_order_sel on public.hr_search_order for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_search_order_ins on public.hr_search_order;
create policy hr_search_order_ins on public.hr_search_order for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_search_order_upd on public.hr_search_order;
create policy hr_search_order_upd on public.hr_search_order for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_search_order_del on public.hr_search_order;
create policy hr_search_order_del on public.hr_search_order for delete to authenticated using (public.app_can('G-HR','E'));
alter table public.hr_person enable row level security;
drop policy if exists hr_person_sel on public.hr_person;
create policy hr_person_sel on public.hr_person for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_person_ins on public.hr_person;
create policy hr_person_ins on public.hr_person for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_upd on public.hr_person;
create policy hr_person_upd on public.hr_person for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_del on public.hr_person;
alter table public.hr_person_private enable row level security;
drop policy if exists hr_person_private_sel on public.hr_person_private;
create policy hr_person_private_sel on public.hr_person_private for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_person_private_ins on public.hr_person_private;
create policy hr_person_private_ins on public.hr_person_private for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_private_upd on public.hr_person_private;
create policy hr_person_private_upd on public.hr_person_private for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_private_del on public.hr_person_private;
alter table public.hr_agent_run enable row level security;
drop policy if exists hr_agent_run_sel on public.hr_agent_run;
create policy hr_agent_run_sel on public.hr_agent_run for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_agent_run_ins on public.hr_agent_run;
create policy hr_agent_run_ins on public.hr_agent_run for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_agent_run_upd on public.hr_agent_run;
create policy hr_agent_run_upd on public.hr_agent_run for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_agent_run_del on public.hr_agent_run;
alter table public.hr_person_file enable row level security;
drop policy if exists hr_person_file_sel on public.hr_person_file;
create policy hr_person_file_sel on public.hr_person_file for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_person_file_ins on public.hr_person_file;
create policy hr_person_file_ins on public.hr_person_file for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_file_upd on public.hr_person_file;
create policy hr_person_file_upd on public.hr_person_file for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_file_del on public.hr_person_file;
alter table public.hr_candidacy enable row level security;
drop policy if exists hr_candidacy_sel on public.hr_candidacy;
create policy hr_candidacy_sel on public.hr_candidacy for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_candidacy_ins on public.hr_candidacy;
create policy hr_candidacy_ins on public.hr_candidacy for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_candidacy_upd on public.hr_candidacy;
create policy hr_candidacy_upd on public.hr_candidacy for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_candidacy_del on public.hr_candidacy;
alter table public.hr_cand_stage_log enable row level security;
drop policy if exists hr_cand_stage_log_sel on public.hr_cand_stage_log;
create policy hr_cand_stage_log_sel on public.hr_cand_stage_log for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_cand_stage_log_ins on public.hr_cand_stage_log;
create policy hr_cand_stage_log_ins on public.hr_cand_stage_log for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_cand_stage_log_upd on public.hr_cand_stage_log;
drop policy if exists hr_cand_stage_log_del on public.hr_cand_stage_log;
alter table public.hr_person_role enable row level security;
drop policy if exists hr_person_role_sel on public.hr_person_role;
create policy hr_person_role_sel on public.hr_person_role for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_person_role_ins on public.hr_person_role;
create policy hr_person_role_ins on public.hr_person_role for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_role_upd on public.hr_person_role;
create policy hr_person_role_upd on public.hr_person_role for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_role_del on public.hr_person_role;
create policy hr_person_role_del on public.hr_person_role for delete to authenticated using (public.app_can('G-HR','E'));
alter table public.hr_person_skill enable row level security;
drop policy if exists hr_person_skill_sel on public.hr_person_skill;
create policy hr_person_skill_sel on public.hr_person_skill for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_person_skill_ins on public.hr_person_skill;
create policy hr_person_skill_ins on public.hr_person_skill for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_skill_upd on public.hr_person_skill;
create policy hr_person_skill_upd on public.hr_person_skill for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_skill_del on public.hr_person_skill;
create policy hr_person_skill_del on public.hr_person_skill for delete to authenticated using (public.app_can('G-HR','E'));
alter table public.hr_person_cert enable row level security;
drop policy if exists hr_person_cert_sel on public.hr_person_cert;
create policy hr_person_cert_sel on public.hr_person_cert for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_person_cert_ins on public.hr_person_cert;
create policy hr_person_cert_ins on public.hr_person_cert for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_cert_upd on public.hr_person_cert;
create policy hr_person_cert_upd on public.hr_person_cert for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_cert_del on public.hr_person_cert;
create policy hr_person_cert_del on public.hr_person_cert for delete to authenticated using (public.app_can('G-HR','E'));
alter table public.hr_person_career enable row level security;
drop policy if exists hr_person_career_sel on public.hr_person_career;
create policy hr_person_career_sel on public.hr_person_career for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_person_career_ins on public.hr_person_career;
create policy hr_person_career_ins on public.hr_person_career for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_career_upd on public.hr_person_career;
create policy hr_person_career_upd on public.hr_person_career for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_person_career_del on public.hr_person_career;
alter table public.hr_assignment enable row level security;
drop policy if exists hr_assignment_sel on public.hr_assignment;
create policy hr_assignment_sel on public.hr_assignment for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_assignment_ins on public.hr_assignment;
create policy hr_assignment_ins on public.hr_assignment for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_assignment_upd on public.hr_assignment;
create policy hr_assignment_upd on public.hr_assignment for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_assignment_del on public.hr_assignment;
alter table public.hr_contact_log enable row level security;
drop policy if exists hr_contact_log_sel on public.hr_contact_log;
create policy hr_contact_log_sel on public.hr_contact_log for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_contact_log_ins on public.hr_contact_log;
create policy hr_contact_log_ins on public.hr_contact_log for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_contact_log_upd on public.hr_contact_log;
create policy hr_contact_log_upd on public.hr_contact_log for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_contact_log_del on public.hr_contact_log;
create policy hr_contact_log_del on public.hr_contact_log for delete to authenticated using (public.app_can('G-HR','E'));
alter table public.hr_rating enable row level security;
drop policy if exists hr_rating_sel on public.hr_rating;
create policy hr_rating_sel on public.hr_rating for select to authenticated using (public.app_can('G-HR','V'));
drop policy if exists hr_rating_ins on public.hr_rating;
create policy hr_rating_ins on public.hr_rating for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_rating_upd on public.hr_rating;
create policy hr_rating_upd on public.hr_rating for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));
drop policy if exists hr_rating_del on public.hr_rating;
-- 인력 코드: 조회는 인력 · 영업 묶음 「보기」 이상(견적 화면이 역할 이름을 읽는다). 추가는 인력 「보기 · 수정」(업무 화면의 즉시 등록), 이름 변경 · 사용 중지 · 삭제는 관리자.
alter table public.hr_code enable row level security;
drop policy if exists hr_code_sel on public.hr_code;
create policy hr_code_sel on public.hr_code for select to authenticated using (public.app_can('G-HR','V') or public.app_can('G-SALES','V'));
drop policy if exists hr_code_ins on public.hr_code;
create policy hr_code_ins on public.hr_code for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_code_upd on public.hr_code;
create policy hr_code_upd on public.hr_code for update to authenticated using (public.app_is_admin()) with check (public.app_is_admin());
drop policy if exists hr_code_del on public.hr_code;
create policy hr_code_del on public.hr_code for delete to authenticated using (public.app_is_admin());

revoke all on public.hr_party, public.hr_party_contact, public.hr_request, public.hr_request_line, public.hr_search_order, public.hr_person, public.hr_person_private, public.hr_agent_run, public.hr_person_file, public.hr_candidacy, public.hr_cand_stage_log, public.hr_person_role, public.hr_person_skill, public.hr_person_cert, public.hr_person_career, public.hr_assignment, public.hr_contact_log, public.hr_rating, public.hr_code from anon, authenticated;
grant select, insert on public.hr_party, public.hr_party_contact, public.hr_request, public.hr_request_line, public.hr_search_order, public.hr_person, public.hr_person_private, public.hr_agent_run, public.hr_person_file, public.hr_candidacy, public.hr_cand_stage_log, public.hr_person_role, public.hr_person_skill, public.hr_person_cert, public.hr_person_career, public.hr_assignment, public.hr_contact_log, public.hr_rating, public.hr_code to authenticated;
grant update on public.hr_party, public.hr_party_contact, public.hr_request, public.hr_request_line, public.hr_search_order, public.hr_person, public.hr_person_private, public.hr_agent_run, public.hr_person_file, public.hr_candidacy, public.hr_person_role, public.hr_person_skill, public.hr_person_cert, public.hr_person_career, public.hr_assignment, public.hr_contact_log, public.hr_rating, public.hr_code to authenticated;
grant delete on public.hr_party, public.hr_party_contact, public.hr_request, public.hr_request_line, public.hr_search_order, public.hr_person_role, public.hr_person_skill, public.hr_person_cert, public.hr_contact_log, public.hr_code to authenticated;
grant all on public.hr_party, public.hr_party_contact, public.hr_request, public.hr_request_line, public.hr_search_order, public.hr_person, public.hr_person_private, public.hr_agent_run, public.hr_person_file, public.hr_candidacy, public.hr_cand_stage_log, public.hr_person_role, public.hr_person_skill, public.hr_person_cert, public.hr_person_career, public.hr_assignment, public.hr_contact_log, public.hr_rating, public.hr_code to service_role;

-- 3. 번호 발급 · 행 추가 ------------------------------------------------
-- 번호 형식(접두 · 자릿수 · 연도형)은 현행과 같다. 같은 접두(연도형이면 연도 포함)의 가장 큰 번호 다음부터 이어서 발급한다.
-- 두 사람이 동시에 등록해도 같은 번호가 나오지 않는다(표 단위 잠금 — 처리 단위가 끝날 때까지).
create or replace function public.hr_id_spec(p_key text, out tbl text, out idcol text, out prefix text, out digits int, out yearly boolean)
language sql immutable security invoker set search_path = public as $$
  select v.tbl, v.idcol, v.prefix, v.digits, v.yearly from (values
    ('S27', 'hr_party', 'party_id', 'PTY-', 3, false),
    ('S36', 'hr_party_contact', 'pcontact_id', 'PCT-', 4, false),
    ('S32', 'hr_request', 'request_id', 'REQ-', 3, true),
    ('S33', 'hr_request_line', 'line_id', 'LN-', 4, false),
    ('S34', 'hr_search_order', 'order_id', 'ORD-', 5, false),
    ('S20', 'hr_person', 'person_id', 'PSN-', 4, false),
    ('S37', 'hr_agent_run', 'run_id', 'RUN-', 5, false),
    ('S28', 'hr_person_file', 'file_id', 'FIL-', 5, false),
    ('S31', 'hr_candidacy', 'cand_id', 'CND-', 5, false),
    ('S38', 'hr_cand_stage_log', 'log_id', 'STG-', 6, false),
    ('S21', 'hr_person_role', 'prole_id', 'PRL-', 5, false),
    ('S22', 'hr_person_skill', 'pskill_id', 'PSK-', 5, false),
    ('S24', 'hr_person_cert', 'cert_id', 'CRT-', 5, false),
    ('S23', 'hr_person_career', 'career_id', 'CAR-', 6, false),
    ('S25', 'hr_assignment', 'assign_id', 'ASG-', 5, false),
    ('S26', 'hr_contact_log', 'contact_id', 'CT-', 6, false),
    ('S29', 'hr_rating', 'rating_id', 'RTG-', 5, false)
  ) as v(k, tbl, idcol, prefix, digits, yearly) where v.k = p_key
$$;
create or replace function public.hr_table_of(p_key text) returns text
language sql immutable security invoker set search_path = public as $$
  select v.tbl from (values
    ('S27', 'hr_party'),
    ('S36', 'hr_party_contact'),
    ('S32', 'hr_request'),
    ('S33', 'hr_request_line'),
    ('S34', 'hr_search_order'),
    ('S20', 'hr_person'),
    ('S39', 'hr_person_private'),
    ('S37', 'hr_agent_run'),
    ('S28', 'hr_person_file'),
    ('S31', 'hr_candidacy'),
    ('S38', 'hr_cand_stage_log'),
    ('S21', 'hr_person_role'),
    ('S22', 'hr_person_skill'),
    ('S24', 'hr_person_cert'),
    ('S23', 'hr_person_career'),
    ('S25', 'hr_assignment'),
    ('S26', 'hr_contact_log'),
    ('S29', 'hr_rating'),
    ('CODE', 'hr_code')
  ) as v(k, tbl) where v.k = p_key
$$;
-- p_year: 연도형 번호(의뢰)의 기준 연도. 비우면 한국 시간의 올해.
create or replace function public.hr_next_ids(p_key text, p_count int, p_year text default null) returns text[]
language plpgsql security invoker set search_path = public as $$
declare s record; v_head text; v_max bigint; v_out text[] := '{}'; i int;
begin
  select * into s from public.hr_id_spec(p_key);
  if s.tbl is null then raise exception '번호를 발급하지 않는 표입니다: %', p_key; end if;
  if p_count is null or p_count < 1 then return v_out; end if;
  perform pg_advisory_xact_lock(hashtext('hr_no:' || p_key));
  v_head := s.prefix || case when s.yearly then coalesce(nullif(p_year, ''), to_char(now() at time zone 'Asia/Seoul', 'YYYY')) || '-' else '' end;
  execute format('select coalesce(max(substring(%1$I from %2$L)::bigint), 0) from public.%3$I where left(%1$I, %4$s) = %5$L and substring(%1$I from %4$s + 1) ~ %6$L',
    s.idcol, '([0-9]+)$', s.tbl, length(v_head), v_head, '^[0-9]+$') into v_max;
  for i in 1..p_count loop v_out := v_out || (v_head || lpad((v_max + i)::text, greatest(s.digits, length((v_max + i)::text)), '0')); end loop;
  return v_out;
end $$;
-- 행 추가: 번호가 비어 있는 행에 번호를 발급해 함께 기록한다(전부 성공 또는 전부 취소). 호출한 사용자의 권한으로 실행한다(접근 규칙 적용).
-- p_rows: [{열: 값}] — 빈 값은 null. 반환: 기록한 행의 번호 목록(받은 순서).
create or replace function public.hr_append(p_key text, p_rows jsonb, p_year text default null) returns text[]
language plpgsql security invoker set search_path = public as $$
declare s record; v_tbl text; v_need int; v_ids text[]; v_out text[] := '{}'; e jsonb; v_rows jsonb := '[]'::jsonb; v_i int := 0; v_id text; v_n int;
begin
  v_tbl := public.hr_table_of(p_key);
  if v_tbl is null or p_key = 'CODE' then raise exception '알 수 없는 표입니다: %', p_key; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then return v_out; end if;
  select * into s from public.hr_id_spec(p_key);
  if s.tbl is not null then
    select count(*) into v_need from jsonb_array_elements(p_rows) x where coalesce(x->>s.idcol, '') = '';
    v_ids := public.hr_next_ids(p_key, v_need, p_year);
    for e in select * from jsonb_array_elements(p_rows) loop
      v_id := e->>s.idcol;
      if coalesce(v_id, '') = '' then v_i := v_i + 1; v_id := v_ids[v_i]; e := e || jsonb_build_object(s.idcol, v_id); end if;
      v_rows := v_rows || jsonb_build_array(e); v_out := v_out || v_id;
    end loop;
  else
    v_rows := p_rows;
  end if;
  execute format('insert into public.%1$I select * from jsonb_populate_recordset(null::public.%1$I, $1)', v_tbl) using v_rows;
  get diagnostics v_n = row_count;
  if v_n <> jsonb_array_length(p_rows) then raise exception '받은 행 수(%)와 기록한 행 수(%)가 다릅니다.', jsonb_array_length(p_rows), v_n; end if;
  return v_out;
end $$;

-- 4. 시트 → DB 이전(설정 화면 「인력 데이터 이전」 카드) --------------------
-- 행이 많아 한 번에 보내지 않고 세 단계로 나눈다: 시작(표 19개 비우기) → 표별로 나누어 기록 → 끝(행 수 확인 · 결과 기록).
-- 시작하면 마지막 이전 · 대조 결과를 지운다. 끝까지 마치지 못하면 「이전 완료」가 아니므로 대조와 전환 확정을 쓸 수 없다(전환 전에는 화면이 이 표를 읽지 않는다).
-- 관리자만, 전환 확정 전에만 실행된다. 여러 번 실행해도 같은 결과가 된다.
create or replace function public.hr_migrate_guard() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.'; end if;
  if coalesce((select setting_value from public.app_setting where setting_key = 'hr_source'), 'sheet') = 'db' then
    raise exception '전환이 확정되어 이전을 다시 실행할 수 없습니다.';
  end if;
end $$;
create or replace function public.hr_migrate_begin() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.hr_migrate_guard();
  update public.app_setting set setting_value = '', updated_at = now() where setting_key in ('hr_migrate_last', 'hr_compare_last');
  -- 조건(where)을 반드시 적는다: Supabase 는 화면에서 온 호출의 조건 없는 삭제를 거절한다. 참조하는 표부터 지운다.
  delete from public.hr_rating where true;
  delete from public.hr_contact_log where true;
  delete from public.hr_assignment where true;
  delete from public.hr_person_career where true;
  delete from public.hr_person_cert where true;
  delete from public.hr_person_skill where true;
  delete from public.hr_person_role where true;
  delete from public.hr_cand_stage_log where true;
  delete from public.hr_candidacy where true;
  delete from public.hr_person_file where true;
  delete from public.hr_agent_run where true;
  delete from public.hr_person_private where true;
  delete from public.hr_person where true;
  delete from public.hr_search_order where true;
  delete from public.hr_request_line where true;
  delete from public.hr_request where true;
  delete from public.hr_party_contact where true;
  delete from public.hr_party where true;
  delete from public.hr_code where true;
  return jsonb_build_object('ok', true);
end $$;
-- p_key: 시트 키(S20 …) 또는 CODE. p_rows: [{열: 값}] — 빈 값은 null. 참조되는 표를 먼저 보낸다(화면이 순서를 지킨다).
create or replace function public.hr_migrate_put(p_key text, p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_tbl text; v_n int;
begin
  perform public.hr_migrate_guard();
  v_tbl := public.hr_table_of(p_key);
  if v_tbl is null then raise exception '알 수 없는 표입니다: %', p_key; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception '% : 이전할 내용이 없습니다.', p_key; end if;
  if jsonb_array_length(p_rows) = 0 then return 0; end if;
  execute format('insert into public.%1$I select * from jsonb_populate_recordset(null::public.%1$I, $1)', v_tbl) using p_rows;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
-- p_counts: {키: 보낸 행 수}. DB 의 행 수와 다르면 실패로 끝낸다.
create or replace function public.hr_migrate_end(p_counts jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text; v_counts jsonb := '{}'::jsonb; v_res jsonb; r record; v_n bigint;
begin
  perform public.hr_migrate_guard();
  if p_counts is null or jsonb_typeof(p_counts) <> 'object' then raise exception '보낸 행 수가 없습니다.'; end if;
  for r in select k, public.hr_table_of(k) as tbl from unnest(array['S27','S36','S32','S33','S34','S20','S39','S37','S28','S31','S38','S21','S22','S24','S23','S25','S26','S29','CODE']) as k loop
    execute format('select count(*) from public.%I', r.tbl) into v_n;
    v_counts := v_counts || jsonb_build_object(r.k, v_n);
    if coalesce((p_counts->>r.k)::bigint, -1) <> v_n then
      raise exception '% : 보낸 행 수(%)와 기록된 행 수(%)가 다릅니다. 이전을 다시 실행해 주세요.', r.k, coalesce(p_counts->>r.k, '없음'), v_n;
    end if;
  end loop;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  v_res := jsonb_build_object('at', now(), 'by', coalesce(v_name, ''), 'counts', v_counts);
  update public.app_setting set setting_value = v_res::text, updated_at = now() where setting_key = 'hr_migrate_last';
  insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
  values (coalesce(auth.uid()::text, ''), coalesce(v_name, ''), '인력 데이터 이전', '시트 → DB', '', v_counts::text);
  return v_res;
end $$;

-- 5. 함수 실행 권한 ----------------------------------------------------
revoke all on function public.hr_id_spec(text), public.hr_table_of(text), public.hr_next_ids(text, int, text), public.hr_append(text, jsonb, text),
  public.hr_migrate_guard(), public.hr_migrate_begin(), public.hr_migrate_put(text, jsonb), public.hr_migrate_end(jsonb) from public, anon;
grant execute on function public.hr_id_spec(text), public.hr_table_of(text), public.hr_next_ids(text, int, text), public.hr_append(text, jsonb, text),
  public.hr_migrate_guard(), public.hr_migrate_begin(), public.hr_migrate_put(text, jsonb), public.hr_migrate_end(jsonb) to authenticated, service_role;

-- 6. 백업 대상 등록(db/004 의 목록 한 곳) ------------------------------
-- sort: 다른 표가 참조하는 표가 먼저 온다(거래처 · 의뢰 · 인력 → 후보 · 경력 등).
insert into public.app_backup_table(table_name, sort) values
  ('hr_code',205), ('hr_party',210), ('hr_party_contact',215), ('hr_request',220), ('hr_request_line',225), ('hr_search_order',230), ('hr_person',235), ('hr_person_private',240), ('hr_agent_run',245), ('hr_person_file',250), ('hr_candidacy',255), ('hr_cand_stage_log',260), ('hr_person_role',265), ('hr_person_skill',270), ('hr_person_cert',275), ('hr_person_career',280), ('hr_assignment',285), ('hr_contact_log',290), ('hr_rating',295)
on conflict (table_name) do nothing;
