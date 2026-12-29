-- HFC 경영관리 DB 007 — 영업 데이터 전환(Phase 2 설계서 phase2-sales-db-migration-design v0.1 §4.4·§5.2·§6.4, 승인 2026-12-29, 2-B / v4.4.0)
-- 변경 문서: db-physical-change-010 / 실행 위치: Supabase SQL Editor(운영 프로젝트). 여러 번 실행해도 같은 결과가 된다. 새로 받은 db/006 을 먼저 다시 실행한 상태여야 한다.
-- 내용: ① 사전 확인(db/006 재실행 여부) ② 계산 설정 · 전환 기록용 설정 값 ③ 전환 확정 · 해제 ④ 등급 단가표 저장 ⑤ 견적 행 추가(사업기회 승격)
--       ⑥ 프로젝트 변경 적용(관리자) ⑦ 자금 후속 처리 대기 건의 완료 처리
-- 원칙: ① 로그인하지 않은 호출(anon)에는 어떤 권한도 주지 않는다. ② 삭제 · 수정 구문에는 반드시 조건(where)을 적는다(Supabase 는 조건 없는 구문을 거절한다).
--       ③ 전환 확정은 관리자만, 마지막 대조가 전부 일치이고 그 뒤 DB 가 바뀌지 않았을 때만 실행된다.

-- 1. 등급 단가표의 표시 순서 열(sort)은 db/006 에 있다(표 정의와 값 넣기 함수를 한 곳에 둔다). db/006 을 다시 실행한 뒤 이 파일을 실행한다.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sales_grade_rate' and column_name = 'sort') then
    raise exception 'db/006_sales.sql 을 먼저 다시 실행해 주세요. (등급 단가표의 순서 열이 없습니다)';
  end if;
end $$;

-- 2. 설정 값 -----------------------------------------------------------
-- sales_cutover_last: 마지막 전환 확정 · 해제 기록(JSON: at, by, on).
-- calc.*: 견적 · 프로젝트 화면이 쓰는 계산 설정(M/M 자릿수 · M/M 처리 방식 · 금액 절사 단위 · 절사 방식)과 고용 · 산재 요율. 빈 값이면 화면의 기본값을 쓴다.
--         전환 확정 때 설정 시트(S10)의 현재 값을 옮기고, 그 뒤에는 설정 화면이 이 값을 저장한다(원본은 이 한 곳).
insert into public.app_setting(setting_key, setting_value) values
  ('sales_cutover_last',''),
  ('calc.mm_round_digit',''), ('calc.mm_mode',''), ('calc.cut_unit',''), ('calc.cut_mode',''),
  ('calc.lab_ins_ei_rate',''), ('calc.lab_ins_ia_rate',''), ('calc.lab_ins_expense',''), ('calc.lab_ins_min','')
on conflict (setting_key) do nothing;

-- 3. 전환 확정 · 해제 ---------------------------------------------------
-- p_on = true  : 전환 확정. 화면이 DB 를 이용하고(sales_source = db) 영업 화면 3개가 권한표대로 열린다(app_screen.data_source = db). 「이전 실행」은 잠긴다.
-- p_on = false : 전환 해제(되돌리기용). 화면이 다시 시트를 이용한다. DB 의 영업 표는 그대로 둔다.
-- p_calc: 전환 확정 때 옮길 계산 설정 {"mm_round_digit":"3", ...} — 설정 화면이 설정 시트(S10)에서 읽은 값. 없는 키는 바꾸지 않는다.
create or replace function public.sales_cutover(p_on boolean, p_calc jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text; v_src text; v_last jsonb; v_cmp jsonb; v_res jsonb; k text; v_n int;
  v_tabs constant text[] := array['S01','S03','S11','S12','S14'];
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.'; end if;
  select coalesce(setting_value, 'sheet') into v_src from public.app_setting where setting_key = 'sales_source';
  if v_src is null then raise exception 'DB 준비가 끝나지 않았습니다. 준비 안내서의 SQL(db/006, db/007)을 실행해 주세요.'; end if;
  select user_name into v_name from public.app_user where user_id = auth.uid();

  if p_on then
    if v_src = 'db' then raise exception '이미 전환이 확정되어 있습니다.'; end if;
    begin
      select nullif(setting_value,'')::jsonb into v_last from public.app_setting where setting_key = 'sales_migrate_last';
      select nullif(setting_value,'')::jsonb into v_cmp from public.app_setting where setting_key = 'sales_compare_last';
    exception when others then raise exception '이전 · 대조 기록을 읽지 못했습니다. 「이전 실행」부터 다시 실행해 주세요.';
    end;
    if v_last is null then raise exception '이전을 실행한 기록이 없습니다. 「이전 실행」을 먼저 실행해 주세요.'; end if;
    if v_cmp is null or coalesce((v_cmp->>'ok')::boolean, false) is not true then raise exception '마지막 대조 결과가 전부 일치가 아닙니다. 「대조」를 다시 실행해 주세요.'; end if;
    if (v_cmp->>'at')::timestamptz < (v_last->>'at')::timestamptz then raise exception '대조한 뒤에 이전을 다시 실행했습니다. 「대조」를 다시 실행해 주세요.'; end if;
    -- 대조한 뒤에 DB 가 바뀌지 않았는지 행 수로 한 번 더 확인한다
    foreach k in array v_tabs loop
      execute format('select count(*) from public.%I', case k when 'S01' then 'sales_pipeline' when 'S03' then 'sales_project' when 'S11' then 'sales_grade_rate' when 'S12' then 'sales_estimate' else 'sales_history' end) into v_n;
      if v_n <> coalesce((v_cmp->'tabs'->k->>'dbN')::int, -1) then raise exception '대조한 뒤에 DB 의 내용이 바뀌었습니다. 「대조」를 다시 실행해 주세요.'; end if;
    end loop;
    if p_calc is not null and jsonb_typeof(p_calc) = 'object' then
      for k in select * from jsonb_object_keys(p_calc) loop
        update public.app_setting set setting_value = coalesce(p_calc->>k, ''), updated_at = now() where setting_key = 'calc.' || k;
      end loop;
    end if;
    update public.app_setting set setting_value = 'db', updated_at = now() where setting_key = 'sales_source';
    update public.app_screen set data_source = 'db' where screen_code in ('pipeline','estimate','project');
  else
    if v_src <> 'db' then raise exception '전환이 확정된 상태가 아닙니다.'; end if;
    update public.app_setting set setting_value = 'sheet', updated_at = now() where setting_key = 'sales_source';
    update public.app_screen set data_source = 'sheet' where screen_code in ('pipeline','estimate','project');
  end if;

  v_res := jsonb_build_object('at', now(), 'by', coalesce(v_name, ''), 'on', p_on);
  update public.app_setting set setting_value = v_res::text, updated_at = now() where setting_key = 'sales_cutover_last';
  insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
  values (coalesce(auth.uid()::text, ''), coalesce(v_name, ''), case when p_on then '영업 데이터 전환 확정' else '영업 데이터 전환 해제' end, '화면의 영업 데이터',
          case when p_on then '시트' else 'DB' end, case when p_on then 'DB' else '시트' end);
  return v_res;
end $$;

-- 4. 등급 단가표 저장(관리자, 설정 화면) ---------------------------------
-- 기본 세트를 바꾸면 다른 세트의 기본 표시도 함께 바뀌므로 단가표 전체를 한 번에 교체한다(전부 성공 또는 전부 취소). 받은 순서가 표시 순서다.
create or replace function public.sales_grade_rate_save(p_rows jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare e jsonb; v_n int := 0;
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.' using errcode = 'PT403'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception '저장할 단가표가 없습니다.'; end if;
  delete from public.sales_grade_rate where true;
  for e in select * from jsonb_array_elements(p_rows) loop
    v_n := v_n + 1;
    perform public.sales_put_grade_rate(e || jsonb_build_object('sort', v_n));
  end loop;
  if (select count(*) from public.sales_grade_rate) <> v_n then raise exception '같은 세트에 같은 등급이 두 번 들어 있습니다.'; end if;
  return v_n;
end $$;

-- 5. 견적 행 추가(인력 의뢰의 사업기회 승격 — 기존 견적 행은 바꾸지 않는다) -------
-- 번호는 DB 가 발급한다. 반환: 추가한 견적 번호 목록.
create or replace function public.sales_estimate_append(p_pipeline_id text, p_rows jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v_no int; e jsonb; v_ids jsonb := '[]'::jsonb; v_id text;
  v_today text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
begin
  if not public.app_can('G-SALES','E') then raise exception '영업 화면의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
  perform 1 from public.sales_pipeline where pipeline_id = p_pipeline_id for update;
  if not found then raise exception '사업기회를 찾지 못했습니다: %', p_pipeline_id; end if;
  v_no := public.sales_last_no('EST');
  for e in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_no := v_no + 1; v_id := public.sales_fmt_id('EST', v_no);
    perform public.sales_put_estimate(e || jsonb_build_object('estimate_id', v_id, 'pipeline_id', p_pipeline_id, 'created_at', coalesce(nullif(e->>'created_at',''), v_today)));
    v_ids := v_ids || to_jsonb(v_id);
  end loop;
  return v_ids;
end $$;

-- 6. 프로젝트 변경 적용(관리자, 프로젝트 변경 화면) -----------------------
-- 화면이 계산한 결과를 단계별로 기록한다. 같은 값으로 다시 실행해도 같은 결과가 된다(「이어서 적용」).
-- p_estimates: 그 사업기회의 견적 행 전체(번호 포함) — null 이면 견적을 바꾸지 않는다. p_pipeline · p_project: 바꿀 사업기회 · 프로젝트 1행 — null 이면 바꾸지 않는다.
-- p_hist: 추가할 변경 이력 [{pl, target, old, newv, reason, source}] — null 이면 추가하지 않는다.
create or replace function public.sales_change_apply(p_pipeline_id text, p_estimates jsonb, p_pipeline jsonb, p_project jsonb, p_hist jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare e jsonb; v_n int := 0; v_h int := 0;
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.' using errcode = 'PT403'; end if;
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

-- 7. 자금 후속 처리 대기 건의 완료 처리(관리자) --------------------------
-- 직원이 프로젝트가 있는 사업기회를 포기 · 실주로 전환하면 대기 건이 등록된다(db/006 sales_pipeline_save). 관리자가 청구 일정을 정리한 뒤 이 함수로 완료 처리한다.
create or replace function public.sales_followup_done(p_id bigint, p_memo text) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v_name text; v_row record;
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.' using errcode = 'PT403'; end if;
  select * into v_row from public.sales_followup where followup_id = p_id for update;
  if not found then raise exception '대기 건을 찾지 못했습니다: %', p_id; end if;
  if v_row.status = '완료' then raise exception '이미 완료 처리된 건입니다. (처리자: %)', v_row.done_by; end if;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  update public.sales_followup set status = '완료', done_by = coalesce(v_name, ''), done_at = now(), memo = coalesce(p_memo, '') where followup_id = p_id;
  return jsonb_build_object('followup_id', p_id, 'done_by', coalesce(v_name, ''));
end $$;

-- 8. 함수 실행 권한 ----------------------------------------------------
revoke all on function public.sales_cutover(boolean, jsonb), public.sales_grade_rate_save(jsonb), public.sales_estimate_append(text, jsonb),
  public.sales_change_apply(text, jsonb, jsonb, jsonb, jsonb), public.sales_followup_done(bigint, text) from public, anon;
grant execute on function public.sales_cutover(boolean, jsonb), public.sales_grade_rate_save(jsonb), public.sales_estimate_append(text, jsonb),
  public.sales_change_apply(text, jsonb, jsonb, jsonb, jsonb), public.sales_followup_done(bigint, text) to authenticated, service_role;
notify pgrst, 'reload schema';   -- 화면이 새 함수를 바로 호출할 수 있도록 API 의 구조 정보를 다시 읽게 한다
