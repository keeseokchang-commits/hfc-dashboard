-- HFC 경영관리 DB 018 — 견적 인건비 행의 직무 (경영관리시스템 활용·개선 설계안 v0.1 §4 Phase 2, 승인 2027-01-02, v5.7.0)
-- 변경 문서: db-physical-change-021 / 실행 위치: Supabase SQL Editor(운영 프로젝트 hfc-prod). 여러 번 실행해도 같은 결과가 된다.
-- 실행 순서: db/017 뒤, v5.7.0 화면 배포 전. 이전 화면(v5.6.0)의 조회와 저장은 그대로 동작한다.
-- 내용: ① 견적에 직무 칸 1개 추가 ② 견적을 저장하는 함수 3개가 직무를 함께 저장 ③ 직무 번호 확인 ④ 쓰고 있는 직무 코드의 삭제 방지 ⑤ 업종 · 직무 이름을 자금 권한자도 읽게 함
-- 원칙: ① 직무는 비워 둘 수 있고 금액 계산에 쓰지 않는다. ② 직무 칸이 없는 저장 요청(이전 화면)은 이미 입력한 직무를 지우지 않는다.
-- db/006 · db/008 · db/011 · db/014 를 다시 실행했다면 이 파일도 다시 실행한다(함수와 접근 규칙이 이전 내용으로 돌아간다).
-- 되돌리기 SQL 은 변경 문서 021 에 있다.

-- 1. 칸 추가 -----------------------------------------------------------
alter table public.sales_estimate add column if not exists role_code text;          -- 직무(인력 코드 번호 RL-nnn). 인건비 행에만 쓴다

-- 2. 저장 함수 ---------------------------------------------------------
create or replace function public.sales_put_estimate(e jsonb) returns void
language sql security invoker set search_path = public as $$
  insert into public.sales_estimate(estimate_id, pipeline_id, comp_type, item_name, grade, grade_set_id, qty, unit_price, buy_price, amount, mm, start_date, end_date, memo, created_at,
                                    mm_round, cut_unit, cut_mode, buy_mm_round, buy_cut_unit, buy_cut_mode, mm_mode, buy_mm_mode, role_code)
  values (e->>'estimate_id', e->>'pipeline_id', coalesce(e->>'comp_type',''), coalesce(e->>'item_name',''), coalesce(e->>'grade',''), coalesce(e->>'grade_set_id',''),
          nullif(e->>'qty','')::numeric, coalesce(nullif(e->>'unit_price','')::bigint, 0), coalesce(nullif(e->>'buy_price','')::bigint, 0), coalesce(nullif(e->>'amount','')::bigint, 0),
          nullif(e->>'mm','')::numeric, nullif(e->>'start_date','')::date, nullif(e->>'end_date','')::date, coalesce(e->>'memo',''), nullif(e->>'created_at','')::date,
          coalesce(e->>'mm_round',''), coalesce(e->>'cut_unit',''), coalesce(e->>'cut_mode',''), coalesce(e->>'buy_mm_round',''), coalesce(e->>'buy_cut_unit',''),
          coalesce(e->>'buy_cut_mode',''), coalesce(e->>'mm_mode',''), coalesce(e->>'buy_mm_mode',''),
          case when e->>'comp_type' = '인건비' then nullif(e->>'role_code','') end)
$$;
-- 저장 직전의 직무: 견적은 저장할 때마다 행을 모두 바꾸므로, 직무 칸이 없는 요청이 오면 여기서 찾아 채운다.
create or replace function public.sales_est_roles(p_pipeline_id text) returns jsonb
language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', estimate_id, 'name', item_name, 's', start_date, 'e', end_date, 'role', role_code) order by estimate_id), '[]'::jsonb)
    from public.sales_estimate where pipeline_id = p_pipeline_id and comp_type = '인건비' and role_code is not null
$$;
-- e 에 직무 칸이 있으면 그대로(빈 값이면 지운 것), 없으면 같은 견적 번호 → 이름과 기간이 같은 행 → 이름이 같은 행의 직무를 채운다.
create or replace function public.sales_est_role_fill(p_old jsonb, e jsonb) returns jsonb
language sql stable set search_path = public as $$
  select case when e ? 'role_code' or coalesce(e->>'comp_type', '') <> '인건비' then e
    else e || jsonb_build_object('role_code', coalesce((
      select o->>'role' from jsonb_array_elements(p_old) o
       where (o->>'id' = e->>'estimate_id') or (coalesce(e->>'item_name', '') <> '' and o->>'name' = e->>'item_name')
       order by (o->>'id' is not distinct from e->>'estimate_id') desc, (o->>'s' is not distinct from nullif(e->>'start_date', '') and o->>'e' is not distinct from nullif(e->>'end_date', '')) desc
       limit 1), '')) end
$$;
-- 견적 저장(견적 화면)
create or replace function public.sales_estimate_replace(p_pipeline_id text, p_rows jsonb, p_expected text, p_hist jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v_old jsonb; v_cur timestamptz; v_by text; v_no int; e jsonb; v_n int := 0;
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
  v_old := public.sales_est_roles(p_pipeline_id);
  delete from public.sales_estimate where pipeline_id = p_pipeline_id;
  for e in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_no := v_no + 1; v_n := v_n + 1;
    perform public.sales_put_estimate(public.sales_est_role_fill(v_old, e) || jsonb_build_object('estimate_id', public.sales_fmt_id('EST', v_no), 'pipeline_id', p_pipeline_id,
      'created_at', coalesce(nullif(e->>'created_at',''), v_today)));
  end loop;
  perform public.sales_add_history(p_hist);
  select max(updated_at) into v_cur from public.sales_estimate where pipeline_id = p_pipeline_id;
  return jsonb_build_object('pipeline_id', p_pipeline_id, 'rows', v_n, 'updated_at', v_cur);
end $$;
-- 프로젝트 변경 적용(프로젝트 변경 화면)
create or replace function public.sales_change_apply(p_pipeline_id text, p_estimates jsonb, p_pipeline jsonb, p_project jsonb, p_hist jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; e jsonb; v_n int := 0; v_h int := 0;
begin
  if not (public.app_is_admin() or public.app_can('G-FIN','E')) then raise exception '프로젝트 변경을 적용할 권한이 없습니다.' using errcode = 'PT403'; end if;
  perform 1 from public.sales_pipeline where pipeline_id = p_pipeline_id for update;
  if not found then raise exception '사업기회를 찾지 못했습니다: %', p_pipeline_id; end if;
  if p_estimates is not null then
    if jsonb_typeof(p_estimates) <> 'array' then raise exception '견적 행의 형식이 맞지 않습니다.'; end if;
    for e in select * from jsonb_array_elements(p_estimates) loop
      if coalesce(e->>'estimate_id','') = '' then raise exception '번호가 없는 견적 행이 있습니다.'; end if;
      if coalesce(e->>'pipeline_id','') <> p_pipeline_id then raise exception '다른 사업기회의 견적 행이 들어 있습니다: %', e->>'estimate_id'; end if;
    end loop;
    v_old := public.sales_est_roles(p_pipeline_id);
    delete from public.sales_estimate where pipeline_id = p_pipeline_id;
    for e in select * from jsonb_array_elements(p_estimates) loop v_n := v_n + 1; perform public.sales_put_estimate(public.sales_est_role_fill(v_old, e)); end loop;
  end if;
  if p_pipeline is not null then
    if coalesce(p_pipeline->>'pipeline_id','') <> p_pipeline_id then raise exception '사업기회 번호가 맞지 않습니다.'; end if;
    perform public.sales_put_pipeline(p_pipeline);
  end if;
  if p_project is not null then
    if coalesce(p_project->>'pipeline_id','') <> p_pipeline_id then raise exception '프로젝트의 사업기회 번호가 맞지 않습니다.'; end if;
    perform 1 from public.sales_project where project_id = p_project->>'project_id';
    if not found then raise exception '프로젝트를 찾지 못했습니다: %', p_project->>'project_id'; end if;
    perform public.sales_put_project(p_project);
  end if;
  if p_hist is not null then v_h := public.sales_add_history(p_hist); end if;
  return jsonb_build_object('estimates', v_n, 'history', v_h);
end $$;

-- 3. 직무 번호가 인력 코드에 실제로 있는지 확인한다(어느 저장 경로든 같은 규칙). 복원 중에는 표의 순서 때문에 확인하지 않는다.
create or replace function public.sales_role_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return new; end if;
  if new.role_code is not null and not exists (select 1 from public.hr_code where code_id = new.role_code and category = 'role') then
    raise exception '직무 코드를 찾지 못했습니다: %', new.role_code;
  end if;
  return new;
end $$;
drop trigger if exists sales_role_guard on public.sales_estimate;
create trigger sales_role_guard before insert or update of role_code on public.sales_estimate for each row execute function public.sales_role_guard();

-- 4. 사업기회가 쓰는 거래처 · 업종에 더해, 견적이 쓰는 직무도 삭제하지 못하게 한다(복원 중 제외).
create or replace function public.sales_class_keep() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return old; end if;
  if tg_table_name = 'hr_party' then
    select count(*) into v_n from public.sales_pipeline where route_party_id = old.party_id;
    if v_n > 0 then raise exception '사업기회 %건의 통로 회사로 사용 중이라 삭제할 수 없습니다. 숨김을 사용해 주세요.', v_n; end if;
  elsif old.category = 'role' then
    select count(*) into v_n from public.sales_estimate where role_code = old.code_id;
    if v_n > 0 then raise exception '견적 %건의 직무로 사용 중이라 삭제할 수 없습니다(%). 사용 중지를 이용해 주세요.', v_n, old.setting_key; end if;
  else
    select count(*) into v_n from public.sales_pipeline where industry = old.code_id;
    if v_n > 0 then raise exception '사업기회 %건의 업종으로 사용 중이라 삭제할 수 없습니다(%). 사용 중지를 이용해 주세요.', v_n, old.setting_key; end if;
  end if;
  return old;
end $$;

-- 5. 업종 · 직무 이름: 프로젝트 화면의 분야별 손익은 자금 권한자도 보므로 사업기회와 같은 범위에서 읽게 한다(추가 · 변경 · 삭제 권한은 그대로).
drop policy if exists hr_code_sel on public.hr_code;
create policy hr_code_sel on public.hr_code for select to authenticated using (public.app_can('G-HR','V') or public.sales_can_view());

-- 6. 실행 권한 ---------------------------------------------------------
revoke all on function public.sales_est_roles(text), public.sales_est_role_fill(jsonb, jsonb), public.sales_role_guard() from public, anon;
grant execute on function public.sales_est_roles(text), public.sales_est_role_fill(jsonb, jsonb) to authenticated, service_role;
revoke all on function public.sales_put_estimate(jsonb), public.sales_estimate_replace(text, jsonb, text, jsonb), public.sales_change_apply(text, jsonb, jsonb, jsonb, jsonb), public.sales_class_keep() from public, anon;
grant execute on function public.sales_put_estimate(jsonb), public.sales_estimate_replace(text, jsonb, text, jsonb), public.sales_change_apply(text, jsonb, jsonb, jsonb, jsonb) to authenticated, service_role;

-- 화면의 호출 목록을 바로 갱신한다.
notify pgrst, 'reload schema';

-- 확인: 세 줄 모두 1 이어야 한다.
select '직무 칸' as 확인, count(*) as 건수 from information_schema.columns where table_schema = 'public' and table_name = 'sales_estimate' and column_name = 'role_code'
union all select '직무 번호 확인', count(*) from pg_trigger where tgname = 'sales_role_guard' and not tgisinternal
union all select '견적 저장 함수의 직무 저장', count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'sales_put_estimate' and p.prosrc like '%role_code%';
