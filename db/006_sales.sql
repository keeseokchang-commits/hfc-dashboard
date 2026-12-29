-- HFC 경영관리 DB 006 — 영업 데이터(사업기회·프로젝트·견적·변경 이력·등급 단가표) (Phase 2 설계서 phase2-sales-db-migration-design v0.1 §4, 승인 2026-12-29, 2-A / v4.3.0)
-- 변경 문서: db-physical-change-009 / 실행 위치: Supabase SQL Editor(운영 프로젝트). 여러 번 실행해도 같은 결과가 된다.
-- 내용: ① 표 6개(열 이름은 시트의 열 이름 그대로) ② 접근 규칙 ③ 번호 발급 ④ 저장 함수(사업기회 저장, 견적 교체) ⑤ 시트 → DB 이전 함수 ⑥ 백업 대상 등록
-- 원칙: ① 로그인하지 않은 호출(anon)에는 어떤 권한도 주지 않는다. ② 저장 함수는 호출한 사용자의 권한으로 실행한다(접근 규칙이 그대로 적용된다).
--       ③ 이전 함수는 관리자만, 전환 확정 전에만 실행된다. ④ 변경 이력은 추가만 가능하다.
-- 2-A 에서는 화면이 아직 시트를 이용한다. 이 표를 읽고 쓰는 것은 설정 화면 「영업 데이터 이전」 카드뿐이다.

-- 1. 표 ---------------------------------------------------------------
create table if not exists public.sales_pipeline(          -- S01_PIPELINE
  pipeline_id text primary key,
  opportunity text not null default '',
  client text not null default '',
  end_client text not null default '',
  probability int not null default 0,
  contract_amount bigint not null default 0,
  expected_start date,
  expected_end date,
  payment_cycle text not null default '',
  status text not null check (status in ('기회','확정','수주','계약','종료','포기','실주')),
  memo text not null default '',
  created_at date,
  biz_type text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
create table if not exists public.sales_project(           -- S03_PROJECT
  project_id text primary key,
  project_name text not null default '',
  client text not null default '',
  end_client text not null default '',
  contract_amount bigint not null default 0,
  start_date date,
  end_date date,
  status text not null default '',
  payment_terms text not null default '',
  pipeline_id text not null references public.sales_pipeline(pipeline_id),
  memo text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
create table if not exists public.sales_estimate(          -- S12_ESTIMATE
  estimate_id text primary key,
  pipeline_id text not null references public.sales_pipeline(pipeline_id),
  comp_type text not null default '',
  item_name text not null default '',
  grade text not null default '',
  grade_set_id text not null default '',
  qty numeric,
  unit_price bigint not null default 0,
  buy_price bigint not null default 0,
  amount bigint not null default 0,
  mm numeric,
  start_date date,
  end_date date,
  memo text not null default '',
  created_at date,
  mm_round text not null default '',
  cut_unit text not null default '',
  cut_mode text not null default '',
  buy_mm_round text not null default '',
  buy_cut_unit text not null default '',
  buy_cut_mode text not null default '',
  mm_mode text not null default '',
  buy_mm_mode text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
create table if not exists public.sales_history(           -- S14_HISTORY (추가만 가능, 사업기회 참조를 강제하지 않는다)
  hist_id text primary key,
  changed_at text not null default '',
  pipeline_id text not null default '',
  target text not null default '',
  old_value text not null default '',
  new_value text not null default '',
  reason text not null default '',
  source text not null default ''
);
create table if not exists public.sales_grade_rate(        -- S11_GRADE_RATE (updated_at 은 시트의 열 그대로 글자로 보존)
  set_id text not null,
  set_name text not null default '',
  grade text not null,
  sell_price bigint not null default 0,
  buy_price bigint not null default 0,
  description text not null default '',
  is_default text not null default '',
  updated_at text not null default '',
  sort int not null default 0,                              -- 표시 순서(시트에서는 행의 순서였다). v4.4.0
  primary key (set_id, grade)
);
alter table public.sales_grade_rate add column if not exists sort int not null default 0;   -- v4.3.x 에서 만든 표에 순서 열을 더한다
create table if not exists public.sales_followup(          -- 자금 후속 처리 대기 목록(설계서 D2)
  followup_id bigint generated always as identity primary key,
  pipeline_id text not null references public.sales_pipeline(pipeline_id),
  kind text not null default '청구 일정 정리',
  to_status text not null default '',
  status text not null default '대기' check (status in ('대기','완료')),
  requested_by text not null default '',
  requested_at timestamptz not null default now(),
  done_by text not null default '',
  done_at timestamptz,
  memo text not null default ''
);
create index if not exists sales_project_pl on public.sales_project(pipeline_id);
create index if not exists sales_estimate_pl on public.sales_estimate(pipeline_id);
create index if not exists sales_history_pl on public.sales_history(pipeline_id);

-- 전환 상태, 마지막 이전 결과, 마지막 대조 결과(설정 화면 「영업 데이터 이전」 카드가 읽는다). sales_source: sheet = 화면이 시트 이용, db = 전환 확정(2-B).
insert into public.app_setting(setting_key, setting_value) values ('sales_source','sheet'), ('sales_migrate_last',''), ('sales_compare_last','')
on conflict (setting_key) do nothing;

-- 2. 최종 변경 일시·변경자(자동) ---------------------------------------
-- 복원(db/004) 중에는 백업 값을 그대로 둔다. 이전 중에는 변경자를 「데이터 이전」으로 적는다.
create or replace function public.sales_touch() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if current_setting('app.restoring', true) = '1' and coalesce(auth.uid()::text, '') = '' then return new; end if;
  new.updated_at := clock_timestamp();
  if current_setting('app.migrating', true) = '1' then
    new.updated_by := '데이터 이전';
  else
    select user_name into v_name from public.app_user where user_id = auth.uid();
    new.updated_by := coalesce(v_name, '시스템');
  end if;
  return new;
end $$;
drop trigger if exists trg_sales_pipeline_touch on public.sales_pipeline;
create trigger trg_sales_pipeline_touch before insert or update on public.sales_pipeline for each row execute function public.sales_touch();
drop trigger if exists trg_sales_project_touch on public.sales_project;
create trigger trg_sales_project_touch before insert or update on public.sales_project for each row execute function public.sales_touch();
drop trigger if exists trg_sales_estimate_touch on public.sales_estimate;
create trigger trg_sales_estimate_touch before insert or update on public.sales_estimate for each row execute function public.sales_touch();

-- 3. 접근 규칙 ---------------------------------------------------------
-- 조회: 영업 · 자금 · 대시보드 묶음 중 하나라도 「보기」 이상(자금수지 · 세금계산서 · 대시보드가 사업기회와 프로젝트를 읽어 계산한다).
create or replace function public.sales_can_view() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_can('G-SALES','V') or public.app_can('G-FIN','V') or public.app_can('G-DASH','V')
$$;
alter table public.sales_pipeline enable row level security;
alter table public.sales_project enable row level security;
alter table public.sales_estimate enable row level security;
alter table public.sales_history enable row level security;
alter table public.sales_grade_rate enable row level security;
alter table public.sales_followup enable row level security;

drop policy if exists sales_pipeline_sel on public.sales_pipeline;
create policy sales_pipeline_sel on public.sales_pipeline for select to authenticated using (public.sales_can_view());
drop policy if exists sales_pipeline_ins on public.sales_pipeline;
create policy sales_pipeline_ins on public.sales_pipeline for insert to authenticated with check (public.app_can('G-SALES','E'));
drop policy if exists sales_pipeline_upd on public.sales_pipeline;
create policy sales_pipeline_upd on public.sales_pipeline for update to authenticated using (public.app_can('G-SALES','E')) with check (public.app_can('G-SALES','E'));
drop policy if exists sales_pipeline_del on public.sales_pipeline;
create policy sales_pipeline_del on public.sales_pipeline for delete to authenticated using (public.app_can('G-SALES','E'));

drop policy if exists sales_project_sel on public.sales_project;
create policy sales_project_sel on public.sales_project for select to authenticated using (public.sales_can_view());
drop policy if exists sales_project_ins on public.sales_project;
create policy sales_project_ins on public.sales_project for insert to authenticated with check (public.app_can('G-SALES','E'));
drop policy if exists sales_project_upd on public.sales_project;
create policy sales_project_upd on public.sales_project for update to authenticated using (public.app_can('G-SALES','E')) with check (public.app_can('G-SALES','E'));
drop policy if exists sales_project_del on public.sales_project;
create policy sales_project_del on public.sales_project for delete to authenticated using (public.app_can('G-SALES','E'));

drop policy if exists sales_estimate_sel on public.sales_estimate;
create policy sales_estimate_sel on public.sales_estimate for select to authenticated using (public.sales_can_view());
drop policy if exists sales_estimate_ins on public.sales_estimate;
create policy sales_estimate_ins on public.sales_estimate for insert to authenticated with check (public.app_can('G-SALES','E'));
drop policy if exists sales_estimate_upd on public.sales_estimate;
create policy sales_estimate_upd on public.sales_estimate for update to authenticated using (public.app_can('G-SALES','E')) with check (public.app_can('G-SALES','E'));
drop policy if exists sales_estimate_del on public.sales_estimate;
create policy sales_estimate_del on public.sales_estimate for delete to authenticated using (public.app_can('G-SALES','E'));

-- 변경 이력: 조회와 추가만. 수정 · 삭제 규칙을 두지 않는다.
drop policy if exists sales_history_sel on public.sales_history;
create policy sales_history_sel on public.sales_history for select to authenticated using (public.sales_can_view());
drop policy if exists sales_history_ins on public.sales_history;
create policy sales_history_ins on public.sales_history for insert to authenticated with check (public.app_can('G-SALES','E'));

-- 등급 단가표: 변경은 관리자만(설정 화면).
drop policy if exists sales_grade_rate_sel on public.sales_grade_rate;
create policy sales_grade_rate_sel on public.sales_grade_rate for select to authenticated using (public.sales_can_view());
drop policy if exists sales_grade_rate_ins on public.sales_grade_rate;
create policy sales_grade_rate_ins on public.sales_grade_rate for insert to authenticated with check (public.app_is_admin());
drop policy if exists sales_grade_rate_upd on public.sales_grade_rate;
create policy sales_grade_rate_upd on public.sales_grade_rate for update to authenticated using (public.app_is_admin()) with check (public.app_is_admin());
drop policy if exists sales_grade_rate_del on public.sales_grade_rate;
create policy sales_grade_rate_del on public.sales_grade_rate for delete to authenticated using (public.app_is_admin());

-- 자금 후속 처리 대기: 추가는 영업 「보기·수정」, 처리 완료는 관리자(Phase 4 에서 자금 「보기·수정」으로 확대).
drop policy if exists sales_followup_sel on public.sales_followup;
create policy sales_followup_sel on public.sales_followup for select to authenticated using (public.app_can('G-SALES','V') or public.app_can('G-FIN','V'));
drop policy if exists sales_followup_ins on public.sales_followup;
create policy sales_followup_ins on public.sales_followup for insert to authenticated with check (public.app_can('G-SALES','E'));
drop policy if exists sales_followup_upd on public.sales_followup;
create policy sales_followup_upd on public.sales_followup for update to authenticated using (public.app_is_admin()) with check (public.app_is_admin());

revoke all on public.sales_pipeline, public.sales_project, public.sales_estimate, public.sales_history, public.sales_grade_rate, public.sales_followup from anon, authenticated;
grant select, insert, update, delete on public.sales_pipeline, public.sales_project, public.sales_estimate, public.sales_grade_rate to authenticated;
grant select, insert on public.sales_history to authenticated;
grant select, insert on public.sales_followup to authenticated;
grant update (status, done_by, done_at, memo) on public.sales_followup to authenticated;
grant all on public.sales_pipeline, public.sales_project, public.sales_estimate, public.sales_history, public.sales_grade_rate, public.sales_followup to service_role;

-- 4. 값 넣기(이전과 저장이 함께 쓰는 한 곳) ------------------------------
-- e: 시트의 열 이름을 키로 하는 값 묶음. 빈 글자는 빈 값으로, 금액의 빈 값은 0 으로 넣는다(현행 저장 규칙과 같다).
create or replace function public.sales_put_pipeline(e jsonb) returns void
language sql security invoker set search_path = public as $$
  insert into public.sales_pipeline(pipeline_id, opportunity, client, end_client, probability, contract_amount, expected_start, expected_end, payment_cycle, status, memo, created_at, biz_type)
  values (e->>'pipeline_id', coalesce(e->>'opportunity',''), coalesce(e->>'client',''), coalesce(e->>'end_client',''),
          coalesce(nullif(e->>'probability','')::int, 0), coalesce(nullif(e->>'contract_amount','')::bigint, 0),
          nullif(e->>'expected_start','')::date, nullif(e->>'expected_end','')::date, coalesce(e->>'payment_cycle',''),
          e->>'status', coalesce(e->>'memo',''), nullif(e->>'created_at','')::date, coalesce(e->>'biz_type',''))
  on conflict (pipeline_id) do update set opportunity = excluded.opportunity, client = excluded.client, end_client = excluded.end_client,
    probability = excluded.probability, contract_amount = excluded.contract_amount, expected_start = excluded.expected_start, expected_end = excluded.expected_end,
    payment_cycle = excluded.payment_cycle, status = excluded.status, memo = excluded.memo, created_at = excluded.created_at, biz_type = excluded.biz_type
$$;
create or replace function public.sales_put_project(e jsonb) returns void
language sql security invoker set search_path = public as $$
  insert into public.sales_project(project_id, project_name, client, end_client, contract_amount, start_date, end_date, status, payment_terms, pipeline_id, memo)
  values (e->>'project_id', coalesce(e->>'project_name',''), coalesce(e->>'client',''), coalesce(e->>'end_client',''),
          coalesce(nullif(e->>'contract_amount','')::bigint, 0), nullif(e->>'start_date','')::date, nullif(e->>'end_date','')::date,
          coalesce(e->>'status',''), coalesce(e->>'payment_terms',''), e->>'pipeline_id', coalesce(e->>'memo',''))
  on conflict (project_id) do update set project_name = excluded.project_name, client = excluded.client, end_client = excluded.end_client,
    contract_amount = excluded.contract_amount, start_date = excluded.start_date, end_date = excluded.end_date, status = excluded.status,
    payment_terms = excluded.payment_terms, pipeline_id = excluded.pipeline_id, memo = excluded.memo
$$;
create or replace function public.sales_put_estimate(e jsonb) returns void
language sql security invoker set search_path = public as $$
  insert into public.sales_estimate(estimate_id, pipeline_id, comp_type, item_name, grade, grade_set_id, qty, unit_price, buy_price, amount, mm, start_date, end_date, memo, created_at,
                                    mm_round, cut_unit, cut_mode, buy_mm_round, buy_cut_unit, buy_cut_mode, mm_mode, buy_mm_mode)
  values (e->>'estimate_id', e->>'pipeline_id', coalesce(e->>'comp_type',''), coalesce(e->>'item_name',''), coalesce(e->>'grade',''), coalesce(e->>'grade_set_id',''),
          nullif(e->>'qty','')::numeric, coalesce(nullif(e->>'unit_price','')::bigint, 0), coalesce(nullif(e->>'buy_price','')::bigint, 0), coalesce(nullif(e->>'amount','')::bigint, 0),
          nullif(e->>'mm','')::numeric, nullif(e->>'start_date','')::date, nullif(e->>'end_date','')::date, coalesce(e->>'memo',''), nullif(e->>'created_at','')::date,
          coalesce(e->>'mm_round',''), coalesce(e->>'cut_unit',''), coalesce(e->>'cut_mode',''), coalesce(e->>'buy_mm_round',''), coalesce(e->>'buy_cut_unit',''),
          coalesce(e->>'buy_cut_mode',''), coalesce(e->>'mm_mode',''), coalesce(e->>'buy_mm_mode',''))
$$;
create or replace function public.sales_put_history(e jsonb) returns void
language sql security invoker set search_path = public as $$
  insert into public.sales_history(hist_id, changed_at, pipeline_id, target, old_value, new_value, reason, source)
  values (e->>'hist_id', coalesce(e->>'changed_at',''), coalesce(e->>'pipeline_id',''), coalesce(e->>'target',''), coalesce(e->>'old_value',''),
          coalesce(e->>'new_value',''), coalesce(e->>'reason',''), coalesce(e->>'source',''))
$$;
create or replace function public.sales_put_grade_rate(e jsonb) returns void
language sql security invoker set search_path = public as $$
  insert into public.sales_grade_rate(set_id, set_name, grade, sell_price, buy_price, description, is_default, updated_at, sort)
  values (e->>'set_id', coalesce(e->>'set_name',''), e->>'grade', coalesce(nullif(e->>'sell_price','')::bigint, 0), coalesce(nullif(e->>'buy_price','')::bigint, 0),
          coalesce(e->>'description',''), coalesce(e->>'is_default',''), coalesce(e->>'updated_at',''), coalesce(nullif(e->>'sort','')::int, 0))
  on conflict (set_id, grade) do update set set_name = excluded.set_name, sell_price = excluded.sell_price, buy_price = excluded.buy_price,
    description = excluded.description, is_default = excluded.is_default, updated_at = excluded.updated_at, sort = excluded.sort
$$;

-- 5. 번호 발급 ---------------------------------------------------------
-- 같은 종류의 번호 발급은 한 번에 하나씩만 진행한다(동시에 등록해도 같은 번호가 나오지 않는다).
-- 일련번호는 번호 끝의 숫자를 연도와 무관하게 이어서 부여한다(현행과 같다). 연도는 등록 연도(한국시간)를 적용한다.
create or replace function public.sales_last_no(p_kind text) returns int
language plpgsql security invoker set search_path = public as $$
declare v_max int;
begin
  perform pg_advisory_xact_lock(hashtext('sales_no:' || p_kind));
  if p_kind = 'PL' then select coalesce(max(substring(pipeline_id from '(\d+)$')::int), 0) into v_max from public.sales_pipeline;
  elsif p_kind = 'PRJ' then select coalesce(max(substring(project_id from '(\d+)$')::int), 0) into v_max from public.sales_project;
  elsif p_kind = 'EST' then select coalesce(max(substring(estimate_id from '(\d+)$')::int), 0) into v_max from public.sales_estimate;
  elsif p_kind = 'H' then select coalesce(max(substring(hist_id from '(\d+)$')::int), 0) into v_max from public.sales_history;
  else raise exception '알 수 없는 번호 종류입니다: %', p_kind;
  end if;
  return v_max;
end $$;
create or replace function public.sales_fmt_id(p_kind text, p_no int) returns text
language sql stable security invoker set search_path = public as $$
  select case when p_kind = 'H' then 'H-' || lpad(p_no::text, greatest(4, length(p_no::text)), '0')
              else p_kind || '-' || to_char(now() at time zone 'Asia/Seoul', 'YYYY') || '-' || lpad(p_no::text, greatest(3, length(p_no::text)), '0') end
$$;
-- 변경 이력 추가(저장 함수가 함께 쓴다). p_hist: [{pl, target, old, newv, reason, source}] — 화면의 현행 이력 항목과 같은 모양.
create or replace function public.sales_add_history(p_hist jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare v_no int; h jsonb; v_n int := 0;
  v_now text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI');
begin
  if p_hist is null or jsonb_typeof(p_hist) <> 'array' or jsonb_array_length(p_hist) = 0 then return 0; end if;
  v_no := public.sales_last_no('H');
  for h in select * from jsonb_array_elements(p_hist) loop
    v_no := v_no + 1; v_n := v_n + 1;
    insert into public.sales_history(hist_id, changed_at, pipeline_id, target, old_value, new_value, reason, source)
    values (public.sales_fmt_id('H', v_no), v_now, coalesce(h->>'pl',''), coalesce(h->>'target',''), coalesce(h->>'old',''), coalesce(h->>'newv',''), coalesce(h->>'reason',''), coalesce(h->>'source',''));
  end loop;
  return v_n;
end $$;

-- 6. 저장 함수 ---------------------------------------------------------
-- 사업기회 저장 · 상태 전환: 사업기회 1행 저장 + 연결 프로젝트 생성 · 동기화 + 변경 이력 추가를 한 번에 처리한다(전부 성공 또는 전부 취소).
-- p_row: 사업기회 값(pipeline_id 가 비어 있으면 새 번호 발급). p_expected: 화면이 읽은 시점의 최종 변경 일시(새 등록은 null).
-- 동시 수정 보호: 그 사이 다른 사용자가 저장했으면 저장을 거절한다.
-- 포기 · 실주 전환: 연결 프로젝트의 상태를 동기화한다. 관리자가 아니면 청구 일정 정리를 대기 목록에 등록한다(설계서 D2).
create or replace function public.sales_pipeline_save(p_row jsonb, p_expected text, p_hist jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_id text := nullif(p_row->>'pipeline_id', '');
  v_status text := p_row->>'status';
  v_cur record; v_prj record; v_prj_id text; v_new boolean := false; v_follow boolean := false;
  v_hist jsonb := coalesce(p_hist, '[]'::jsonb); v_at timestamptz;
begin
  if not public.app_can('G-SALES','E') then raise exception '영업 화면의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
  if v_id is null then
    v_new := true;
    if coalesce(p_row->>'created_at','') = '' then p_row := p_row || jsonb_build_object('created_at', to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD')); end if;
    v_id := public.sales_fmt_id('PL', public.sales_last_no('PL') + 1);
    p_row := p_row || jsonb_build_object('pipeline_id', v_id);
    v_hist := (select coalesce(jsonb_agg(case when coalesce(x->>'pl','') = '' then x || jsonb_build_object('pl', v_id) else x end), '[]'::jsonb) from jsonb_array_elements(v_hist) x);
  else
    select updated_at, updated_by into v_cur from public.sales_pipeline where pipeline_id = v_id for update;
    if not found then raise exception '사업기회를 찾지 못했습니다: %', v_id; end if;
    if p_expected is null or v_cur.updated_at <> p_expected::timestamptz then
      raise exception '다른 사용자가 먼저 저장했습니다. (변경자: %, 일시: %) 새로 고침한 뒤 다시 저장해 주세요.',
        v_cur.updated_by, to_char(v_cur.updated_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') using errcode = 'PT409';
    end if;
  end if;
  perform public.sales_put_pipeline(p_row);

  if v_status in ('확정','수주','계약','종료') then
    select * into v_prj from public.sales_project where pipeline_id = v_id order by project_id limit 1;
    if found then
      v_prj_id := v_prj.project_id;
      update public.sales_project set project_name = coalesce(p_row->>'opportunity',''), client = coalesce(p_row->>'client',''), end_client = coalesce(p_row->>'end_client',''),
        contract_amount = coalesce(nullif(p_row->>'contract_amount','')::bigint, 0), start_date = nullif(p_row->>'expected_start','')::date, end_date = nullif(p_row->>'expected_end','')::date,
        status = v_status, payment_terms = coalesce(p_row->>'payment_cycle','')
      where project_id = v_prj_id;
    else
      v_prj_id := public.sales_fmt_id('PRJ', public.sales_last_no('PRJ') + 1);
      perform public.sales_put_project(jsonb_build_object('project_id', v_prj_id, 'project_name', p_row->>'opportunity', 'client', p_row->>'client', 'end_client', p_row->>'end_client',
        'contract_amount', p_row->>'contract_amount', 'start_date', p_row->>'expected_start', 'end_date', p_row->>'expected_end', 'status', v_status,
        'payment_terms', p_row->>'payment_cycle', 'pipeline_id', v_id, 'memo', '단계 전환 자동생성'));
    end if;
  elsif v_status in ('포기','실주') then
    for v_prj in select project_id, status from public.sales_project where pipeline_id = v_id and status is distinct from v_status order by project_id loop
      update public.sales_project set status = v_status where project_id = v_prj.project_id;
      v_hist := v_hist || jsonb_build_array(jsonb_build_object('pl', v_id, 'target', '연결 프로젝트 상태', 'old', v_prj.status, 'newv', v_status, 'reason', v_status || ' 전환 자동 동기화', 'source', 'pipeline'));
    end loop;
    if not public.app_is_admin() and exists (select 1 from public.sales_project where pipeline_id = v_id)
       and not exists (select 1 from public.sales_followup where pipeline_id = v_id and status = '대기') then
      insert into public.sales_followup(pipeline_id, to_status, requested_by)
      values (v_id, v_status, coalesce((select user_name from public.app_user where user_id = auth.uid()), ''));
      v_follow := true;
    end if;
  end if;

  perform public.sales_add_history(v_hist);
  select updated_at into v_at from public.sales_pipeline where pipeline_id = v_id;
  return jsonb_build_object('pipeline_id', v_id, 'is_new', v_new, 'project_id', v_prj_id, 'followup', v_follow, 'updated_at', v_at);
end $$;

-- 견적 저장: 해당 사업기회의 견적 행을 전부 새 번호로 교체하고(현행과 같다) 변경 이력을 추가한다. 전부 성공 또는 전부 취소.
-- p_expected: 화면이 읽은 시점의 그 사업기회 견적 행 중 가장 늦은 최종 변경 일시(견적이 없었으면 null).
create or replace function public.sales_estimate_replace(p_pipeline_id text, p_rows jsonb, p_expected text, p_hist jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v_cur timestamptz; v_by text; v_no int; e jsonb; v_n int := 0;
  v_today text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
begin
  if not public.app_can('G-SALES','E') then raise exception '영업 화면의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
  perform 1 from public.sales_pipeline where pipeline_id = p_pipeline_id for update;
  if not found then raise exception '사업기회를 찾지 못했습니다: %', p_pipeline_id; end if;
  select updated_at, updated_by into v_cur, v_by from public.sales_estimate where pipeline_id = p_pipeline_id order by updated_at desc limit 1;
  if v_cur is distinct from nullif(p_expected, '')::timestamptz then
    raise exception '다른 사용자가 먼저 저장했습니다. (변경자: %, 일시: %) 새로 고침한 뒤 다시 저장해 주세요.',
      coalesce(v_by, '확인하지 못했습니다'), coalesce(to_char(v_cur at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI'), '삭제됨') using errcode = 'PT409';
  end if;
  v_no := public.sales_last_no('EST');
  delete from public.sales_estimate where pipeline_id = p_pipeline_id;
  for e in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_no := v_no + 1; v_n := v_n + 1;
    perform public.sales_put_estimate(e || jsonb_build_object('estimate_id', public.sales_fmt_id('EST', v_no), 'pipeline_id', p_pipeline_id,
      'created_at', coalesce(nullif(e->>'created_at',''), v_today)));
  end loop;
  perform public.sales_add_history(p_hist);
  select max(updated_at) into v_cur from public.sales_estimate where pipeline_id = p_pipeline_id;
  return jsonb_build_object('pipeline_id', p_pipeline_id, 'rows', v_n, 'updated_at', v_cur);
end $$;

-- 7. 시트 → DB 이전 ----------------------------------------------------
-- p_data: { "S01": [ {열: 값, ...}, ... ], "S03": [...], "S11": [...], "S12": [...], "S14": [...] } — 설정 화면이 시트를 읽어 점검을 통과한 값.
-- 동작: 영업 표를 비우고 받은 값으로 채운다. 중간에 실패하면 전부 취소된다. 여러 번 실행해도 같은 결과가 된다.
-- 보호: 관리자만 실행한다. 전환 확정(sales_source = db) 뒤에는 실행되지 않는다(DB 에 입력한 내용을 시트 내용으로 덮어쓰지 않는다).
create or replace function public.sales_migrate_load(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text; v_counts jsonb; v_res jsonb; e jsonb; k text; v_i bigint;
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.'; end if;
  if coalesce((select setting_value from public.app_setting where setting_key = 'sales_source'), 'sheet') = 'db' then
    raise exception '전환이 확정되어 이전을 다시 실행할 수 없습니다.';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception '이전할 내용이 없습니다.'; end if;
  for k in select * from unnest(array['S01','S03','S11','S12','S14']) loop
    if jsonb_typeof(p_data->k) is distinct from 'array' then raise exception '% 시트의 내용이 없습니다. 미리보기부터 다시 실행해 주세요.', k; end if;
  end loop;
  perform set_config('app.migrating', '1', true);   -- 이 처리(트랜잭션) 안에서만: 변경자를 「데이터 이전」으로 적는다
  -- 조건(where)을 반드시 적는다: Supabase 는 화면에서 온 호출의 조건 없는 삭제를 거절한다(DELETE requires a WHERE clause). v4.3.3
  delete from public.sales_followup where true; delete from public.sales_estimate where true; delete from public.sales_project where true;
  delete from public.sales_history where true; delete from public.sales_grade_rate where true; delete from public.sales_pipeline where true;
  for e in select * from jsonb_array_elements(p_data->'S01') loop perform public.sales_put_pipeline(e); end loop;
  for e in select * from jsonb_array_elements(p_data->'S03') loop perform public.sales_put_project(e); end loop;
  for e, v_i in select value, ordinality from jsonb_array_elements(p_data->'S11') with ordinality loop perform public.sales_put_grade_rate(e || jsonb_build_object('sort', v_i)); end loop;   -- 시트의 행 순서 = 표시 순서
  for e in select * from jsonb_array_elements(p_data->'S12') loop perform public.sales_put_estimate(e); end loop;
  for e in select * from jsonb_array_elements(p_data->'S14') loop perform public.sales_put_history(e); end loop;
  v_counts := jsonb_build_object(
    'S01', (select count(*) from public.sales_pipeline), 'S03', (select count(*) from public.sales_project),
    'S11', (select count(*) from public.sales_grade_rate), 'S12', (select count(*) from public.sales_estimate),
    'S14', (select count(*) from public.sales_history));
  for k in select * from unnest(array['S01','S03','S11','S12','S14']) loop
    if (v_counts->>k)::int <> jsonb_array_length(p_data->k) then
      raise exception '% : 받은 행 수(%)와 기록한 행 수(%)가 다릅니다. 번호가 중복된 행이 있는지 확인해 주세요.', k, jsonb_array_length(p_data->k), v_counts->>k;
    end if;
  end loop;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  v_res := jsonb_build_object('at', now(), 'by', coalesce(v_name, ''), 'counts', v_counts);
  update public.app_setting set setting_value = v_res::text, updated_at = now() where setting_key = 'sales_migrate_last';
  insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
  values (coalesce(auth.uid()::text, ''), coalesce(v_name, ''), '영업 데이터 이전', '시트 → DB', '', v_counts::text);
  return v_res;
end $$;

-- 8. 함수 실행 권한 ----------------------------------------------------
revoke all on function public.sales_touch() from public, anon, authenticated;
revoke all on function public.sales_can_view(), public.sales_put_pipeline(jsonb), public.sales_put_project(jsonb), public.sales_put_estimate(jsonb),
  public.sales_put_history(jsonb), public.sales_put_grade_rate(jsonb), public.sales_last_no(text), public.sales_fmt_id(text, int), public.sales_add_history(jsonb),
  public.sales_pipeline_save(jsonb, text, jsonb), public.sales_estimate_replace(text, jsonb, text, jsonb), public.sales_migrate_load(jsonb) from public, anon;
grant execute on function public.sales_can_view(), public.sales_put_pipeline(jsonb), public.sales_put_project(jsonb), public.sales_put_estimate(jsonb),
  public.sales_put_history(jsonb), public.sales_put_grade_rate(jsonb), public.sales_last_no(text), public.sales_fmt_id(text, int), public.sales_add_history(jsonb),
  public.sales_pipeline_save(jsonb, text, jsonb), public.sales_estimate_replace(text, jsonb, text, jsonb), public.sales_migrate_load(jsonb) to authenticated, service_role;

-- 9. 백업 대상 등록(db/004 의 목록 한 곳) ------------------------------
-- sort: 다른 표가 참조하는 표가 먼저 온다(사업기회 → 프로젝트 · 견적 · 대기 목록).
insert into public.app_backup_table(table_name, sort) values
  ('sales_pipeline',110), ('sales_grade_rate',115), ('sales_project',120), ('sales_estimate',130), ('sales_history',140), ('sales_followup',150)
on conflict (table_name) do nothing;
