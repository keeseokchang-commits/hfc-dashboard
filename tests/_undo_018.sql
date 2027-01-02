-- db/018 되돌리기(변경 문서 db-physical-change-021 의 구문과 같다). 저장 함수와 삭제 방지를 v5.6.0 의 내용으로 되돌린다.
-- 직무 칸(sales_estimate.role_code)과 입력한 직무는 그대로 둔다. 이전 화면에 영향이 없고, 칸을 지우면 그 뒤에 만든 백업을 복원할 수 없기 때문이다. 이전 화면에서 견적을 다시 저장하면 그 견적의 직무는 비워진다.
-- 변경 이력에 남은 「기준 미달 사유」도 그대로 둔다.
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
create or replace function public.sales_change_apply(p_pipeline_id text, p_estimates jsonb, p_pipeline jsonb, p_project jsonb, p_hist jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e jsonb; v_n int := 0; v_h int := 0;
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
    delete from public.sales_estimate where pipeline_id = p_pipeline_id;
    for e in select * from jsonb_array_elements(p_estimates) loop v_n := v_n + 1; perform public.sales_put_estimate(e); end loop;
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
-- 거래처 · 업종 삭제 방지를 db/014 의 내용으로
create or replace function public.sales_class_keep() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return old; end if;
  if tg_table_name = 'hr_party' then
    select count(*) into v_n from public.sales_pipeline where route_party_id = old.party_id;
    if v_n > 0 then raise exception '사업기회 %건의 통로 회사로 사용 중이라 삭제할 수 없습니다. 숨김을 사용해 주세요.', v_n; end if;
  else
    select count(*) into v_n from public.sales_pipeline where industry = old.code_id;
    if v_n > 0 then raise exception '사업기회 %건의 업종으로 사용 중이라 삭제할 수 없습니다(%). 사용 중지를 이용해 주세요.', v_n, old.setting_key; end if;
  end if;
  return old;
end $$;
drop trigger if exists sales_role_guard on public.sales_estimate;
drop function if exists public.sales_role_guard();
drop function if exists public.sales_est_roles(text);
drop function if exists public.sales_est_role_fill(jsonb, jsonb);
-- 인력 코드 조회 규칙을 db/008 의 내용으로
drop policy if exists hr_code_sel on public.hr_code;
create policy hr_code_sel on public.hr_code for select to authenticated using (public.app_can('G-HR','V') or public.app_can('G-SALES','V'));
notify pgrst, 'reload schema';
