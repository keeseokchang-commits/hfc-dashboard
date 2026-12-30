-- HFC 경영관리 DB 010 — 자금 데이터(매출·매입·고정비·통장 거래·부가세·지급 스케줄 등 표 10개 + 자금 코드·설정값) (Phase 4 설계서 phase4-fin-db-migration-design v0.1 §4, 승인 2026-12-30, 4-A / v4.7.0, v4.7.1 수정)
-- 변경 문서: db-physical-change-013 / 실행 위치: Supabase SQL Editor(운영 프로젝트). 여러 번 실행해도 같은 결과가 된다.
-- 이 파일은 js/schema.js 의 자금 정의에서 만든다(tests/gen_db_fin.js). 직접 고치지 않는다.
-- 내용: ① 표 11개(열 이름은 시트의 열 이름 그대로 + 최종 변경 일시 · 변경자) ② 접근 규칙 ③ 번호 발급 함수 ④ 시트 → DB 이전 함수 ⑤ 백업 대상 등록
-- 원칙: ① 로그인하지 않은 호출(anon)에는 어떤 권한도 주지 않는다. ② 빈 값은 null 로 보관한다(0 으로 바꾸지 않는다 — 화면이 「빈 값」과 「0」을 구분하는 열이 있다).
--       ③ 이전 함수는 관리자만, 전환 확정 전에만 실행된다. ④ 프로젝트 번호와 대사 연결(통장 거래 번호)의 참조는 강제하지 않는다(설계서 §4.2 · §2.2 F5).
-- 4-A 에서는 화면이 아직 구글 시트를 이용한다. 이 표를 읽고 쓰는 것은 설정 화면 「자금 데이터 이전」 카드뿐이다.

-- 1. 표 ---------------------------------------------------------------
create table if not exists public.fin_revenue(          -- S04_REVENUE 매출
  revenue_id text primary key,
  project_id text,
  year_month text check (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  tax_invoice_amt bigint,
  cash_recv_amt bigint,
  cash_recv_date date,
  is_received text,
  memo text,
  vat_amt bigint,
  invoice_plan_date date,
  invoice_date date,
  matched_txn_id text,
  recv_actual_date text check (recv_actual_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'),
  touched_at timestamptz,
  touched_by text
);
create index if not exists fin_revenue_project_id on public.fin_revenue(project_id);
create table if not exists public.fin_cost(          -- S05_COST 매입
  cost_id text primary key,
  project_id text,
  year_month text check (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  cost_type text,
  person_name text,
  unit_price bigint,
  mm numeric,
  amount bigint,
  payment_date date,
  memo text,
  vat_amt bigint,
  invoice_plan_date date,
  invoice_date date,
  matched_txn_id text,
  pay_actual_date text check (pay_actual_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'),
  touched_at timestamptz,
  touched_by text
);
create index if not exists fin_cost_project_id on public.fin_cost(project_id);
create table if not exists public.fin_milestone(          -- S17_MILESTONE 마일스톤
  project_id text primary key,
  rounds bigint,
  items_json text,
  updated_at text,
  touched_at timestamptz,
  touched_by text
);
create table if not exists public.fin_payout(          -- S15_PAYOUT 지급 스케줄
  payout_id text primary key,
  project_id text,
  year_month text check (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  pay_type text,
  person_name text,
  est_item text,
  gross_amt bigint,
  withheld_amt bigint,
  ins_emp_amt bigint,
  employer_amt bigint,
  net_amt bigint,
  payment_date date,
  est_status text,
  date_edited text,
  memo text,
  matched_txn_id text,
  pay_actual_date text check (pay_actual_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'),
  updated_at text,
  touched_at timestamptz,
  touched_by text
);
create index if not exists fin_payout_project_id on public.fin_payout(project_id);
create table if not exists public.fin_project_change(          -- S18_PROJECT_CHANGE 프로젝트 변경 건
  change_id text primary key,
  project_id text,
  pipeline_id text,
  change_type text,
  target_item text,
  effective_date date,
  reason_code text,
  reason_memo text,
  status text,
  steps_done text,
  impact_json text,
  amend_json text,
  sell_before bigint,
  sell_after bigint,
  buy_before bigint,
  buy_after bigint,
  created_at text,
  touched_at timestamptz,
  touched_by text
);
create index if not exists fin_project_change_project_id on public.fin_project_change(project_id);
create table if not exists public.fin_fixed_cost(          -- S06_FIXED_COST 고정비
  fixed_id text primary key,
  year_month text check (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  category text,
  amount bigint,
  payment_date date,
  memo text,
  has_tax_invoice text,
  vat_amt bigint,
  matched_txn_id text,
  pay_actual_date text check (pay_actual_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'),
  item_code text,
  touched_at timestamptz,
  touched_by text
);
create table if not exists public.fin_vat(          -- S13_VAT 부가세
  vat_id text primary key,
  year bigint,
  quarter_code text,
  period_start date,
  period_end date,
  due_date date,
  sales_vat bigint,
  purchase_vat bigint,
  estimated_payment bigint,
  actual_payment bigint,
  paid_date date,
  cashflow_reflected text,
  status text,
  memo text,
  filing_type text,
  other_deduct_vat bigint,
  carry_offset bigint,
  declared_tax bigint,
  touched_at timestamptz,
  touched_by text
);
create table if not exists public.fin_bank_txn(          -- S08_DETAIL 통장 거래
  txn_id text primary key,
  txn_date text not null check (txn_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'),
  description text,
  inflow_amt bigint,
  outflow_amt bigint,
  balance bigint,
  recv text,
  branch text,
  category text,
  year_month text check (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  type_code text,
  touched_at timestamptz,
  touched_by text
);
create table if not exists public.fin_cash_est(          -- S02_CASHFLOW_EST 추정 자금수지
  year_month text primary key check (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  est_inflow bigint,
  est_outflow bigint,
  est_vat bigint,
  est_balance bigint,
  pipeline_basis text,
  updated_at text,
  touched_at timestamptz,
  touched_by text
);
create table if not exists public.fin_dash(          -- S09_DASHBOARD 추정 대비 실적
  year_month text primary key check (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  est_balance bigint,
  act_balance bigint,
  diff_amount bigint,
  accuracy_pct numeric,
  diff_cause text,
  alert_flag text,
  updated_at text,
  touched_at timestamptz,
  touched_by text
);
-- 일시(dtp) 열: 글자로 보관하고 날짜로 시작하는지만 검사한다. v4.7.0 에서 날짜 형식으로 만든 열(실제 입금일 · 실제 지급일)을 글자로 고친다. 여러 번 실행해도 같은 결과.
alter table public.fin_revenue alter column recv_actual_date type text using recv_actual_date::text;
alter table public.fin_revenue drop constraint if exists fin_revenue_recv_actual_date_check;
alter table public.fin_revenue add constraint fin_revenue_recv_actual_date_check check (recv_actual_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}');
alter table public.fin_cost alter column pay_actual_date type text using pay_actual_date::text;
alter table public.fin_cost drop constraint if exists fin_cost_pay_actual_date_check;
alter table public.fin_cost add constraint fin_cost_pay_actual_date_check check (pay_actual_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}');
alter table public.fin_payout alter column pay_actual_date type text using pay_actual_date::text;
alter table public.fin_payout drop constraint if exists fin_payout_pay_actual_date_check;
alter table public.fin_payout add constraint fin_payout_pay_actual_date_check check (pay_actual_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}');
alter table public.fin_fixed_cost alter column pay_actual_date type text using pay_actual_date::text;
alter table public.fin_fixed_cost drop constraint if exists fin_fixed_cost_pay_actual_date_check;
alter table public.fin_fixed_cost add constraint fin_fixed_cost_pay_actual_date_check check (pay_actual_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}');
alter table public.fin_bank_txn alter column txn_date type text using txn_date::text;
alter table public.fin_bank_txn drop constraint if exists fin_bank_txn_txn_date_check;
alter table public.fin_bank_txn add constraint fin_bank_txn_txn_date_check check (txn_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}');
create table if not exists public.fin_setting(          -- S10_SETTINGS 의 남은 항목(자금 코드 7종 · 설정값 · 월마감 기준 값). sid = 분류/항목 키
  sid text primary key,
  setting_key text not null,
  setting_value text,
  description text,
  category text,
  updated_at text,
  code_id text,
  is_active text,
  sort int not null default 0,
  touched_at timestamptz,
  touched_by text
);
create index if not exists fin_setting_category on public.fin_setting(category);

-- 최종 변경 일시 · 변경자: 행을 추가하거나 고칠 때 DB 가 적는다(4-B 의 동시 수정 판정이 쓴다). 복원처럼 값을 주고 추가하는 경우에는 받은 값을 둔다.
create or replace function public.fin_touch() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  -- 복원(db/004 app_restore_tables)은 백업의 변경 일시 · 변경자를 그대로 되살린다.
  if coalesce(current_setting('app.restoring', true), '') = '1' and coalesce(auth.uid()::text, '') = '' then return new; end if;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  if tg_op = 'INSERT' then
    new.touched_at := coalesce(new.touched_at, now());
    new.touched_by := coalesce(new.touched_by, v_name, '');
  else
    new.touched_at := now();
    new.touched_by := coalesce(v_name, '');
  end if;
  return new;
end $$;
revoke all on function public.fin_touch() from public, anon, authenticated;
drop trigger if exists trg_fin_revenue_touch on public.fin_revenue;
create trigger trg_fin_revenue_touch before insert or update on public.fin_revenue for each row execute function public.fin_touch();
drop trigger if exists trg_fin_cost_touch on public.fin_cost;
create trigger trg_fin_cost_touch before insert or update on public.fin_cost for each row execute function public.fin_touch();
drop trigger if exists trg_fin_milestone_touch on public.fin_milestone;
create trigger trg_fin_milestone_touch before insert or update on public.fin_milestone for each row execute function public.fin_touch();
drop trigger if exists trg_fin_payout_touch on public.fin_payout;
create trigger trg_fin_payout_touch before insert or update on public.fin_payout for each row execute function public.fin_touch();
drop trigger if exists trg_fin_project_change_touch on public.fin_project_change;
create trigger trg_fin_project_change_touch before insert or update on public.fin_project_change for each row execute function public.fin_touch();
drop trigger if exists trg_fin_fixed_cost_touch on public.fin_fixed_cost;
create trigger trg_fin_fixed_cost_touch before insert or update on public.fin_fixed_cost for each row execute function public.fin_touch();
drop trigger if exists trg_fin_vat_touch on public.fin_vat;
create trigger trg_fin_vat_touch before insert or update on public.fin_vat for each row execute function public.fin_touch();
drop trigger if exists trg_fin_bank_txn_touch on public.fin_bank_txn;
create trigger trg_fin_bank_txn_touch before insert or update on public.fin_bank_txn for each row execute function public.fin_touch();
drop trigger if exists trg_fin_cash_est_touch on public.fin_cash_est;
create trigger trg_fin_cash_est_touch before insert or update on public.fin_cash_est for each row execute function public.fin_touch();
drop trigger if exists trg_fin_dash_touch on public.fin_dash;
create trigger trg_fin_dash_touch before insert or update on public.fin_dash for each row execute function public.fin_touch();
drop trigger if exists trg_fin_setting_touch on public.fin_setting;
create trigger trg_fin_setting_touch before insert or update on public.fin_setting for each row execute function public.fin_touch();

-- 전환 상태, 마지막 이전 결과, 마지막 대조 결과(설정 화면 「자금 데이터 이전」 카드가 읽는다). fin_source: sheet = 화면이 시트 이용, db = 전환 확정(4-B).
insert into public.app_setting(setting_key, setting_value) values ('fin_source','sheet'), ('fin_migrate_last',''), ('fin_compare_last','')
on conflict (setting_key) do nothing;

-- 2. 접근 규칙 ---------------------------------------------------------
-- 조회: 자금 묶음 또는 대시보드 묶음 「보기」 이상. 등록 · 수정 · 삭제: 자금 묶음 「보기 · 수정」(설계서 §4.5).
create or replace function public.fin_can_view() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_can('G-FIN','V') or public.app_can('G-DASH','V')
$$;
alter table public.fin_revenue enable row level security;
drop policy if exists fin_revenue_sel on public.fin_revenue;
create policy fin_revenue_sel on public.fin_revenue for select to authenticated using (public.fin_can_view());
drop policy if exists fin_revenue_ins on public.fin_revenue;
create policy fin_revenue_ins on public.fin_revenue for insert to authenticated with check (public.app_can('G-FIN','E'));
drop policy if exists fin_revenue_upd on public.fin_revenue;
create policy fin_revenue_upd on public.fin_revenue for update to authenticated using (public.app_can('G-FIN','E')) with check (public.app_can('G-FIN','E'));
drop policy if exists fin_revenue_del on public.fin_revenue;
create policy fin_revenue_del on public.fin_revenue for delete to authenticated using (public.app_can('G-FIN','E'));
alter table public.fin_cost enable row level security;
drop policy if exists fin_cost_sel on public.fin_cost;
create policy fin_cost_sel on public.fin_cost for select to authenticated using (public.fin_can_view());
drop policy if exists fin_cost_ins on public.fin_cost;
create policy fin_cost_ins on public.fin_cost for insert to authenticated with check (public.app_can('G-FIN','E'));
drop policy if exists fin_cost_upd on public.fin_cost;
create policy fin_cost_upd on public.fin_cost for update to authenticated using (public.app_can('G-FIN','E')) with check (public.app_can('G-FIN','E'));
drop policy if exists fin_cost_del on public.fin_cost;
create policy fin_cost_del on public.fin_cost for delete to authenticated using (public.app_can('G-FIN','E'));
alter table public.fin_milestone enable row level security;
drop policy if exists fin_milestone_sel on public.fin_milestone;
create policy fin_milestone_sel on public.fin_milestone for select to authenticated using (public.fin_can_view());
drop policy if exists fin_milestone_ins on public.fin_milestone;
create policy fin_milestone_ins on public.fin_milestone for insert to authenticated with check (public.app_can('G-FIN','E'));
drop policy if exists fin_milestone_upd on public.fin_milestone;
create policy fin_milestone_upd on public.fin_milestone for update to authenticated using (public.app_can('G-FIN','E')) with check (public.app_can('G-FIN','E'));
drop policy if exists fin_milestone_del on public.fin_milestone;
create policy fin_milestone_del on public.fin_milestone for delete to authenticated using (public.app_can('G-FIN','E'));
alter table public.fin_payout enable row level security;
drop policy if exists fin_payout_sel on public.fin_payout;
create policy fin_payout_sel on public.fin_payout for select to authenticated using (public.fin_can_view());
drop policy if exists fin_payout_ins on public.fin_payout;
create policy fin_payout_ins on public.fin_payout for insert to authenticated with check (public.app_can('G-FIN','E'));
drop policy if exists fin_payout_upd on public.fin_payout;
create policy fin_payout_upd on public.fin_payout for update to authenticated using (public.app_can('G-FIN','E')) with check (public.app_can('G-FIN','E'));
drop policy if exists fin_payout_del on public.fin_payout;
create policy fin_payout_del on public.fin_payout for delete to authenticated using (public.app_can('G-FIN','E'));
alter table public.fin_project_change enable row level security;
drop policy if exists fin_project_change_sel on public.fin_project_change;
create policy fin_project_change_sel on public.fin_project_change for select to authenticated using (public.fin_can_view());
drop policy if exists fin_project_change_ins on public.fin_project_change;
create policy fin_project_change_ins on public.fin_project_change for insert to authenticated with check (public.app_can('G-FIN','E'));
drop policy if exists fin_project_change_upd on public.fin_project_change;
create policy fin_project_change_upd on public.fin_project_change for update to authenticated using (public.app_can('G-FIN','E')) with check (public.app_can('G-FIN','E'));
drop policy if exists fin_project_change_del on public.fin_project_change;
create policy fin_project_change_del on public.fin_project_change for delete to authenticated using (public.app_can('G-FIN','E'));
alter table public.fin_fixed_cost enable row level security;
drop policy if exists fin_fixed_cost_sel on public.fin_fixed_cost;
create policy fin_fixed_cost_sel on public.fin_fixed_cost for select to authenticated using (public.fin_can_view());
drop policy if exists fin_fixed_cost_ins on public.fin_fixed_cost;
create policy fin_fixed_cost_ins on public.fin_fixed_cost for insert to authenticated with check (public.app_can('G-FIN','E'));
drop policy if exists fin_fixed_cost_upd on public.fin_fixed_cost;
create policy fin_fixed_cost_upd on public.fin_fixed_cost for update to authenticated using (public.app_can('G-FIN','E')) with check (public.app_can('G-FIN','E'));
drop policy if exists fin_fixed_cost_del on public.fin_fixed_cost;
create policy fin_fixed_cost_del on public.fin_fixed_cost for delete to authenticated using (public.app_can('G-FIN','E'));
alter table public.fin_vat enable row level security;
drop policy if exists fin_vat_sel on public.fin_vat;
create policy fin_vat_sel on public.fin_vat for select to authenticated using (public.fin_can_view());
drop policy if exists fin_vat_ins on public.fin_vat;
create policy fin_vat_ins on public.fin_vat for insert to authenticated with check (public.app_can('G-FIN','E'));
drop policy if exists fin_vat_upd on public.fin_vat;
create policy fin_vat_upd on public.fin_vat for update to authenticated using (public.app_can('G-FIN','E')) with check (public.app_can('G-FIN','E'));
drop policy if exists fin_vat_del on public.fin_vat;
create policy fin_vat_del on public.fin_vat for delete to authenticated using (public.app_can('G-FIN','E'));
alter table public.fin_bank_txn enable row level security;
drop policy if exists fin_bank_txn_sel on public.fin_bank_txn;
create policy fin_bank_txn_sel on public.fin_bank_txn for select to authenticated using (public.fin_can_view());
drop policy if exists fin_bank_txn_ins on public.fin_bank_txn;
create policy fin_bank_txn_ins on public.fin_bank_txn for insert to authenticated with check (public.app_can('G-FIN','E'));
drop policy if exists fin_bank_txn_upd on public.fin_bank_txn;
create policy fin_bank_txn_upd on public.fin_bank_txn for update to authenticated using (public.app_can('G-FIN','E')) with check (public.app_can('G-FIN','E'));
drop policy if exists fin_bank_txn_del on public.fin_bank_txn;
create policy fin_bank_txn_del on public.fin_bank_txn for delete to authenticated using (public.app_can('G-FIN','E'));
alter table public.fin_cash_est enable row level security;
drop policy if exists fin_cash_est_sel on public.fin_cash_est;
create policy fin_cash_est_sel on public.fin_cash_est for select to authenticated using (public.fin_can_view());
drop policy if exists fin_cash_est_ins on public.fin_cash_est;
create policy fin_cash_est_ins on public.fin_cash_est for insert to authenticated with check (public.app_can('G-FIN','E'));
drop policy if exists fin_cash_est_upd on public.fin_cash_est;
create policy fin_cash_est_upd on public.fin_cash_est for update to authenticated using (public.app_can('G-FIN','E')) with check (public.app_can('G-FIN','E'));
drop policy if exists fin_cash_est_del on public.fin_cash_est;
create policy fin_cash_est_del on public.fin_cash_est for delete to authenticated using (public.app_can('G-FIN','E'));
alter table public.fin_dash enable row level security;
drop policy if exists fin_dash_sel on public.fin_dash;
create policy fin_dash_sel on public.fin_dash for select to authenticated using (public.fin_can_view());
drop policy if exists fin_dash_ins on public.fin_dash;
create policy fin_dash_ins on public.fin_dash for insert to authenticated with check (public.app_can('G-FIN','E'));
drop policy if exists fin_dash_upd on public.fin_dash;
create policy fin_dash_upd on public.fin_dash for update to authenticated using (public.app_can('G-FIN','E')) with check (public.app_can('G-FIN','E'));
drop policy if exists fin_dash_del on public.fin_dash;
create policy fin_dash_del on public.fin_dash for delete to authenticated using (public.app_can('G-FIN','E'));
-- 자금 코드 · 설정값: 조회는 자금 · 대시보드 · 영업 묶음 「보기」 이상(지급일 규칙과 변경 사유를 견적 · 프로젝트 화면이 읽는다).
-- 변경은 관리자. 월마감 리포트가 적는 값(분류가 report 로 시작)과 스케줄 변경 시각(분류 system)은 자금 묶음 「보기 · 수정」도 적는다(설계서 §4.4).
alter table public.fin_setting enable row level security;
drop policy if exists fin_setting_sel on public.fin_setting;
create policy fin_setting_sel on public.fin_setting for select to authenticated using (public.fin_can_view() or public.app_can('G-SALES','V'));
drop policy if exists fin_setting_ins on public.fin_setting;
create policy fin_setting_ins on public.fin_setting for insert to authenticated
  with check (public.app_is_admin() or (public.app_can('G-FIN','E') and (category like 'report%' or category = 'system')));
drop policy if exists fin_setting_upd on public.fin_setting;
create policy fin_setting_upd on public.fin_setting for update to authenticated
  using (public.app_is_admin() or (public.app_can('G-FIN','E') and (category like 'report%' or category = 'system')))
  with check (public.app_is_admin() or (public.app_can('G-FIN','E') and (category like 'report%' or category = 'system')));
drop policy if exists fin_setting_del on public.fin_setting;
create policy fin_setting_del on public.fin_setting for delete to authenticated
  using (public.app_is_admin() or (public.app_can('G-FIN','E') and category like 'report%'));

revoke all on public.fin_revenue, public.fin_cost, public.fin_milestone, public.fin_payout, public.fin_project_change, public.fin_fixed_cost, public.fin_vat, public.fin_bank_txn, public.fin_cash_est, public.fin_dash, public.fin_setting from anon, authenticated;
grant select, insert, update, delete on public.fin_revenue, public.fin_cost, public.fin_milestone, public.fin_payout, public.fin_project_change, public.fin_fixed_cost, public.fin_vat, public.fin_bank_txn, public.fin_cash_est, public.fin_dash, public.fin_setting to authenticated;
grant all on public.fin_revenue, public.fin_cost, public.fin_milestone, public.fin_payout, public.fin_project_change, public.fin_fixed_cost, public.fin_vat, public.fin_bank_txn, public.fin_cash_est, public.fin_dash, public.fin_setting to service_role;

-- 3. 번호 발급 ----------------------------------------------------------
-- 번호 형식은 현행과 같다(접두-연도-일련 3자리). 같은 접두 · 같은 연도의 가장 큰 번호 다음부터 이어서 발급한다.
-- 두 사람이 동시에 등록해도 같은 번호가 나오지 않는다(표 단위 잠금 — 처리 단위가 끝날 때까지). 화면의 저장은 4-B 에서 이 함수를 쓴다.
-- 지급 스케줄 번호(프로젝트 · 귀속월 · 지급 구분 · 견적 항목에서 계산)와 통장 거래 번호(업로드할 때 화면이 정함)는 발급 대상이 아니다.
create or replace function public.fin_id_spec(p_key text, out tbl text, out idcol text, out prefix text)
language sql immutable security invoker set search_path = public as $$
  select v.tbl, v.idcol, v.prefix from (values
    ('S04', 'fin_revenue', 'revenue_id', 'REV-'),
    ('S05', 'fin_cost', 'cost_id', 'COST-'),
    ('S06', 'fin_fixed_cost', 'fixed_id', 'FIX-'),
    ('S18', 'fin_project_change', 'change_id', 'CHG-')
  ) as v(k, tbl, idcol, prefix) where v.k = p_key
$$;
create or replace function public.fin_table_of(p_key text) returns text
language sql immutable security invoker set search_path = public as $$
  select v.tbl from (values
    ('S04', 'fin_revenue'),
    ('S05', 'fin_cost'),
    ('S17', 'fin_milestone'),
    ('S15', 'fin_payout'),
    ('S18', 'fin_project_change'),
    ('S06', 'fin_fixed_cost'),
    ('S13', 'fin_vat'),
    ('S08_DETAIL', 'fin_bank_txn'),
    ('S02', 'fin_cash_est'),
    ('S09', 'fin_dash'),
    ('SET', 'fin_setting')
  ) as v(k, tbl) where v.k = p_key
$$;
-- p_year: 번호의 연도. 비우면 한국 시간의 올해.
create or replace function public.fin_next_ids(p_key text, p_count int, p_year text default null) returns text[]
language plpgsql security invoker set search_path = public as $$
declare s record; v_head text; v_max bigint; v_out text[] := '{}'; i int;
begin
  select * into s from public.fin_id_spec(p_key);
  if s.tbl is null then raise exception '번호를 발급하지 않는 표입니다: %', p_key; end if;
  if p_count is null or p_count < 1 then return v_out; end if;
  perform pg_advisory_xact_lock(hashtext('fin_no:' || p_key));
  v_head := s.prefix || coalesce(nullif(p_year, ''), to_char(now() at time zone 'Asia/Seoul', 'YYYY')) || '-';
  execute format('select coalesce(max(substring(%1$I from %2$L)::bigint), 0) from public.%3$I where left(%1$I, %4$s) = %5$L and substring(%1$I from %4$s + 1) ~ %6$L',
    s.idcol, '([0-9]+)$', s.tbl, length(v_head), v_head, '^[0-9]+$') into v_max;
  for i in 1..p_count loop v_out := v_out || (v_head || lpad((v_max + i)::text, greatest(3, length((v_max + i)::text)), '0')); end loop;
  return v_out;
end $$;

-- 4. 시트 → DB 이전(설정 화면 「자금 데이터 이전」 카드) --------------------
-- 세 단계로 나눈다: 시작(표 11개 비우기) → 표별로 나누어 기록 → 끝(행 수 확인 · 결과 기록).
-- 시작하면 마지막 이전 · 대조 결과를 지운다. 끝까지 마치지 못하면 「이전 완료」가 아니므로 대조와 전환 확정을 쓸 수 없다(전환 전에는 화면이 이 표를 읽지 않는다).
-- 관리자만, 전환 확정 전에만 실행된다. 여러 번 실행해도 같은 결과가 된다.
create or replace function public.fin_migrate_guard() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.'; end if;
  if coalesce((select setting_value from public.app_setting where setting_key = 'fin_source'), 'sheet') = 'db' then
    raise exception '전환이 확정되어 이전을 다시 실행할 수 없습니다.';
  end if;
end $$;
create or replace function public.fin_migrate_begin() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.fin_migrate_guard();
  update public.app_setting set setting_value = '', updated_at = now() where setting_key in ('fin_migrate_last', 'fin_compare_last');
  -- 조건(where)을 반드시 적는다: Supabase 는 화면에서 온 호출의 조건 없는 삭제를 거절한다.
  delete from public.fin_revenue where true;
  delete from public.fin_cost where true;
  delete from public.fin_milestone where true;
  delete from public.fin_payout where true;
  delete from public.fin_project_change where true;
  delete from public.fin_fixed_cost where true;
  delete from public.fin_vat where true;
  delete from public.fin_bank_txn where true;
  delete from public.fin_cash_est where true;
  delete from public.fin_dash where true;
  delete from public.fin_setting where true;
  return jsonb_build_object('ok', true);
end $$;
-- p_key: 시트 키(S04 …) 또는 SET. p_rows: [{열: 값}] — 빈 값은 null.
create or replace function public.fin_migrate_put(p_key text, p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_tbl text; v_n int;
begin
  perform public.fin_migrate_guard();
  v_tbl := public.fin_table_of(p_key);
  if v_tbl is null then raise exception '알 수 없는 표입니다: %', p_key; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception '% : 이전할 내용이 없습니다.', p_key; end if;
  if jsonb_array_length(p_rows) = 0 then return 0; end if;
  execute format('insert into public.%1$I select * from jsonb_populate_recordset(null::public.%1$I, $1)', v_tbl) using p_rows;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
-- p_counts: {키: 보낸 행 수}. DB 의 행 수와 다르면 실패로 끝낸다.
create or replace function public.fin_migrate_end(p_counts jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text; v_counts jsonb := '{}'::jsonb; v_res jsonb; r record; v_n bigint;
begin
  perform public.fin_migrate_guard();
  if p_counts is null or jsonb_typeof(p_counts) <> 'object' then raise exception '보낸 행 수가 없습니다.'; end if;
  for r in select k, public.fin_table_of(k) as tbl from unnest(array['S04','S05','S17','S15','S18','S06','S13','S08_DETAIL','S02','S09','SET']) as k loop
    execute format('select count(*) from public.%I', r.tbl) into v_n;
    v_counts := v_counts || jsonb_build_object(r.k, v_n);
    if coalesce((p_counts->>r.k)::bigint, -1) <> v_n then
      raise exception '% : 보낸 행 수(%)와 기록된 행 수(%)가 다릅니다. 이전을 다시 실행해 주세요.', r.k, coalesce(p_counts->>r.k, '없음'), v_n;
    end if;
  end loop;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  v_res := jsonb_build_object('at', now(), 'by', coalesce(v_name, ''), 'counts', v_counts);
  update public.app_setting set setting_value = v_res::text, updated_at = now() where setting_key = 'fin_migrate_last';
  insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
  values (coalesce(auth.uid()::text, ''), coalesce(v_name, ''), '자금 데이터 이전', '시트 → DB', '', v_counts::text);
  return v_res;
end $$;

-- 5. 함수 실행 권한 ----------------------------------------------------
revoke all on function public.fin_can_view(), public.fin_id_spec(text), public.fin_table_of(text), public.fin_next_ids(text, int, text),
  public.fin_migrate_guard(), public.fin_migrate_begin(), public.fin_migrate_put(text, jsonb), public.fin_migrate_end(jsonb) from public, anon;
grant execute on function public.fin_can_view(), public.fin_id_spec(text), public.fin_table_of(text), public.fin_next_ids(text, int, text),
  public.fin_migrate_guard(), public.fin_migrate_begin(), public.fin_migrate_put(text, jsonb), public.fin_migrate_end(jsonb) to authenticated, service_role;

-- 6. 백업 대상 등록(db/004 의 목록 한 곳) ------------------------------
insert into public.app_backup_table(table_name, sort) values
  ('fin_setting',305), ('fin_revenue',310), ('fin_cost',315), ('fin_milestone',320), ('fin_payout',325), ('fin_project_change',330), ('fin_fixed_cost',335), ('fin_vat',340), ('fin_bank_txn',345), ('fin_cash_est',350), ('fin_dash',355)
on conflict (table_name) do nothing;
