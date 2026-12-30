-- HFC 경영관리 DB 011 — 자금 데이터 전환(Phase 4 설계서 phase4-fin-db-migration-design v0.1 §4.5·§5·§6.4, 4-B / v4.8.0)
-- 변경 문서: db-physical-change-014 / 실행 위치: Supabase SQL Editor(운영 프로젝트). 여러 번 실행해도 같은 결과가 된다. db/010_fin.sql 을 먼저 실행한 상태여야 한다.
-- 내용: ① 사전 확인 ② 전환 기록용 설정 값 ③ 전환 확정 · 해제 ④ 묶음 저장(추가 · 수정 · 삭제를 한 번에 — 전부 성공 또는 전부 취소)
--       ⑤ 프로젝트 변경 적용 · 대기 건 완료의 실행 권한 확대(관리자 → 관리자 또는 자금 「보기 · 수정」 — 결정 D3, 설계서 §5.3)
-- 원칙: ① 로그인하지 않은 호출(anon)에는 어떤 권한도 주지 않는다. ② 삭제 · 수정 구문에는 반드시 조건(where)을 적는다.
--       ③ 전환 확정은 관리자만, 마지막 대조가 전부 일치이고 그 뒤 DB 가 바뀌지 않았을 때만 실행된다.
--       ④ 자금 자료의 저장은 호출한 사용자의 권한으로 실행한다(접근 규칙 db/010 적용).
--       ⑤ 발행 · 입금 · 수취 · 지급 · 대사가 끝난 행은 삭제하지 않는다(설계서 §4.5). 대사 해제 · 지급완료 취소(수정)는 허용한다.

-- 1. 사전 확인 ---------------------------------------------------------
do $$
begin
  if to_regclass('public.fin_revenue') is null or to_regclass('public.fin_setting') is null then
    raise exception 'db/010_fin.sql 을 먼저 실행해 주세요(자금 표가 없습니다).';
  end if;
  if not exists (select 1 from public.app_setting where setting_key = 'fin_source') then
    raise exception 'db/010_fin.sql 을 먼저 실행해 주세요(fin_source 설정 값이 없습니다).';
  end if;
end $$;

-- 2. 설정 값 -----------------------------------------------------------
-- fin_cutover_last: 마지막 전환 확정 · 해제 기록(JSON: at, by, on).
insert into public.app_setting(setting_key, setting_value) values ('fin_cutover_last', '')
on conflict (setting_key) do nothing;

-- 3. 전환 확정 · 해제 ---------------------------------------------------
-- p_on = true  : 전환 확정. 자금 화면과 대시보드가 DB 를 이용하고(fin_source = db) 화면 8개가 권한표대로 열린다(app_screen.data_source = db). 「이전 실행」은 잠긴다.
-- p_on = false : 전환 해제(되돌리기용). DB 의 자금 표는 그대로 둔다.
create or replace function public.fin_cutover(p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text; v_src text; v_last jsonb; v_cmp jsonb; v_res jsonb; k text; v_n bigint;
  v_keys constant text[] := array['S04','S05','S17','S15','S18','S06','S13','S08_DETAIL','S02','S09','SET'];
  v_screens constant text[] := array['cashflow','fixed','payout','vat','report','input','change','dash'];
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.' using errcode = 'PT403'; end if;
  select coalesce(setting_value, 'sheet') into v_src from public.app_setting where setting_key = 'fin_source';
  if v_src is null then raise exception 'DB 준비가 끝나지 않았습니다. 준비 안내서의 SQL(db/010, db/011)을 실행해 주세요.'; end if;
  select user_name into v_name from public.app_user where user_id = auth.uid();

  if p_on then
    if v_src = 'db' then raise exception '이미 전환이 확정되어 있습니다.'; end if;
    begin
      select nullif(setting_value,'')::jsonb into v_last from public.app_setting where setting_key = 'fin_migrate_last';
      select nullif(setting_value,'')::jsonb into v_cmp from public.app_setting where setting_key = 'fin_compare_last';
    exception when others then raise exception '이전 · 대조 기록을 읽지 못했습니다. 「이전 실행」부터 다시 실행해 주세요.';
    end;
    if v_last is null then raise exception '이전을 실행한 기록이 없습니다. 「이전 실행」을 먼저 실행해 주세요.'; end if;
    if v_cmp is null or coalesce((v_cmp->>'ok')::boolean, false) is not true then raise exception '마지막 대조 결과가 전부 일치가 아닙니다. 「대조」를 다시 실행해 주세요.'; end if;
    if (v_cmp->>'at')::timestamptz < (v_last->>'at')::timestamptz then raise exception '대조한 뒤에 이전을 다시 실행했습니다. 「대조」를 다시 실행해 주세요.'; end if;
    -- 대조한 뒤에 DB 가 바뀌지 않았는지 행 수로 한 번 더 확인한다
    foreach k in array v_keys loop
      execute format('select count(*) from public.%I', public.fin_table_of(k)) into v_n;
      if v_n <> coalesce((v_cmp->'tabs'->k->>'dbN')::bigint, -1) then raise exception '대조한 뒤에 DB 의 내용이 바뀌었습니다. 「대조」를 다시 실행해 주세요.'; end if;
    end loop;
    update public.app_setting set setting_value = 'db', updated_at = now() where setting_key = 'fin_source';
    update public.app_screen set data_source = 'db' where screen_code = any(v_screens);
  else
    if v_src <> 'db' then raise exception '전환이 확정된 상태가 아닙니다.'; end if;
    update public.app_setting set setting_value = 'sheet', updated_at = now() where setting_key = 'fin_source';
    update public.app_screen set data_source = 'sheet' where screen_code = any(v_screens);
  end if;

  v_res := jsonb_build_object('at', now(), 'by', coalesce(v_name, ''), 'on', p_on);
  update public.app_setting set setting_value = v_res::text, updated_at = now() where setting_key = 'fin_cutover_last';
  insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
  values (coalesce(auth.uid()::text, ''), coalesce(v_name, ''), case when p_on then '자금 데이터 전환 확정' else '자금 데이터 전환 해제' end, '화면의 자금 데이터',
          case when p_on then '시트' else 'DB' end, case when p_on then 'DB' else '시트' end);
  return v_res;
end $$;

-- 4. 묶음 저장 ---------------------------------------------------------
-- 자금 화면의 모든 저장은 이 함수 하나로 한다. 화면은 읽은 내용과 비교해 추가 · 수정 · 삭제된 행만 보낸다(시트 전체를 다시 쓰지 않는다 — 설계서 §5.2).
-- 받은 작업을 순서대로 실행하고, 하나라도 실패하면 전부 취소한다(청구 스케줄 생성 · 통장 대사처럼 여러 표를 함께 기록하는 저장이 중간에 끊기지 않는다).
-- 호출한 사용자의 권한으로 실행한다: 접근 규칙(db/010)이 그대로 적용된다.
-- p_ops: [{t, k, ...}]
--   t = 'a' 추가  : k 표, row {열: 값}. 같은 번호가 이미 있으면 거절(다른 사용자가 먼저 등록 — PT409)
--   t = 'u' 수정  : k 표, id 번호, ch {열: 값}, base(선택 — 화면이 읽은 최종 변경 일시. 지금 값과 다르면 거절 PT409)
--   t = 'd' 삭제  : k 표, id 번호, base(선택). 발행 · 입금 · 수취 · 지급 · 대사가 끝난 행은 거절(PT422)
-- 값: 빈 글자는 빈 값(null)으로 저장한다. 최종 변경 일시 · 변경자는 DB 가 적는다(화면이 보낸 값은 쓰지 않는다).
-- 반환: [{id, t}] — 받은 작업 순서. t = 저장 뒤의 최종 변경 일시(삭제는 null).
create or replace function public.fin_pk_of(p_key text) returns text
language sql immutable security invoker set search_path = public as $$
  select v.pk from (values ('S04','revenue_id'), ('S05','cost_id'), ('S17','project_id'), ('S15','payout_id'), ('S18','change_id'), ('S06','fixed_id'),
    ('S13','vat_id'), ('S08_DETAIL','txn_id'), ('S02','year_month'), ('S09','year_month'), ('SET','sid')) as v(k, pk) where v.k = p_key
$$;
-- 빈 글자 → 빈 값. 최종 변경 일시 · 변경자는 뺀다.
create or replace function public.fin_tx_clean(p_obj jsonb) returns jsonb
language sql immutable security invoker set search_path = public as $$
  select coalesce(jsonb_object_agg(e.key, case when jsonb_typeof(e.value) = 'string' and btrim(e.value #>> '{}') = '' then 'null'::jsonb else e.value end), '{}'::jsonb)
  from jsonb_each(coalesce(p_obj, '{}'::jsonb)) e where e.key not in ('touched_at', 'touched_by')
$$;
-- 이미 일어난 일이 기록된 행인가(삭제 거절 대상). 매출: 발행 · 입금완료 · 대사 / 매입: 수취 · 지급완료 · 대사 / 고정비 · 지급 스케줄: 지급완료 · 대사.
create or replace function public.fin_row_done(p_key text, p_row jsonb) returns boolean
language sql immutable security invoker set search_path = public as $$
  select case p_key
    when 'S04' then coalesce(p_row->>'invoice_date', '') <> '' or coalesce(p_row->>'is_received', '') = 'Y' or coalesce(p_row->>'matched_txn_id', '') <> ''
    when 'S05' then coalesce(p_row->>'invoice_date', '') <> '' or coalesce(p_row->>'pay_actual_date', '') <> '' or coalesce(p_row->>'matched_txn_id', '') <> ''
    when 'S06' then coalesce(p_row->>'pay_actual_date', '') <> '' or coalesce(p_row->>'matched_txn_id', '') <> ''
    when 'S15' then coalesce(p_row->>'pay_actual_date', '') <> '' or coalesce(p_row->>'matched_txn_id', '') <> ''
    else false end
$$;
create or replace function public.fin_tx(p_ops jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare op jsonb; v_t text; v_key text; v_tbl text; v_pk text; v_row jsonb; v_cur jsonb; v_id text; v_cols text[]; v_set text; v_n int;
  v_out jsonb := '[]'::jsonb; v_touch timestamptz; c text;
begin
  if coalesce((select setting_value from public.app_setting where setting_key = 'fin_source'), 'sheet') <> 'db' then
    raise exception '자금 데이터 전환이 확정되지 않았습니다.';
  end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' then raise exception '저장할 내용이 없습니다.'; end if;
  for op in select * from jsonb_array_elements(p_ops) loop
    v_t := op->>'t'; v_key := op->>'k'; v_tbl := public.fin_table_of(v_key);
    if v_tbl is null then raise exception '알 수 없는 표입니다: %', coalesce(v_key, ''); end if;
    v_pk := public.fin_pk_of(v_key);
    select array_agg(attname::text) into v_cols from pg_attribute where attrelid = ('public.' || v_tbl)::regclass and attnum > 0 and not attisdropped;

    if v_t = 'a' then
      v_row := public.fin_tx_clean(op->'row');
      for c in select * from jsonb_object_keys(v_row) loop
        if not c = any(v_cols) then raise exception '% 표에 없는 열입니다: %', v_tbl, c; end if;
      end loop;
      v_id := v_row->>v_pk;
      if coalesce(v_id, '') = '' then raise exception '번호가 없는 행은 저장할 수 없습니다(%).', v_tbl; end if;
      begin
        execute format('insert into public.%1$I select * from jsonb_populate_record(null::public.%1$I, $1) returning touched_at', v_tbl) into v_touch using v_row;
      exception when unique_violation then
        raise exception '다른 사용자가 먼저 수정했습니다. (같은 번호 % 가 이미 등록되어 있습니다)', v_id using errcode = 'PT409';
      end;
      v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_id, 't', v_touch));

    elsif v_t in ('u', 'd') then
      v_id := op->>'id';
      if coalesce(v_id, '') = '' then raise exception '대상 번호가 없습니다.'; end if;
      execute format('select to_jsonb(t) from public.%I t where t.%I = $1 for update', v_tbl, v_pk) into v_cur using v_id;
      if v_cur is null then
        -- 잠금 조회는 수정 권한이 있는 행만 돌려준다. 행은 있는데 권한이 없는 경우를 구분해 알린다.
        execute format('select count(*) from public.%I t where t.%I = $1', v_tbl, v_pk) into v_n using v_id;
        if v_n > 0 then raise exception '자금 자료의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
        if op ? 'base' then raise exception '다른 사용자가 먼저 수정했습니다. (대상 행 % 가 없습니다)', v_id using errcode = 'PT409'; end if;
        raise exception '대상 행을 찾을 수 없습니다. 다시 불러와 주세요.' using errcode = 'PT404';
      end if;
      if op ? 'base' and (v_cur->>'touched_at')::timestamptz is distinct from nullif(op->>'base', '')::timestamptz then
        raise exception '다른 사용자가 먼저 수정했습니다.' using errcode = 'PT409';
      end if;
      if v_t = 'u' then
        v_row := public.fin_tx_clean(op->'ch') - v_pk;
        v_set := null;
        for c in select * from jsonb_object_keys(v_row) loop
          if not c = any(v_cols) then raise exception '% 표에 없는 열입니다: %', v_tbl, c; end if;
          v_set := coalesce(v_set || ', ', '') || quote_ident(c);
        end loop;
        v_touch := (v_cur->>'touched_at')::timestamptz;
        if v_set is not null then
          execute format('update public.%1$I t set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where t.%3$I = $2 returning t.touched_at',
                         v_tbl, case when v_set like '%,%' then v_set else v_set || ', touched_by' end, v_pk) into v_touch using v_row, v_id;
          get diagnostics v_n = row_count;
          if v_n <> 1 then raise exception '자금 자료의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
        end if;
        v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_id, 't', v_touch));
      else
        if public.fin_row_done(v_key, v_cur) then
          raise exception '발행 · 입금 · 지급 · 대사가 끝난 건은 삭제할 수 없습니다(%). 먼저 해제하거나 취소한 뒤 삭제해 주세요.', v_id using errcode = 'PT422';
        end if;
        execute format('delete from public.%I where %I = $1', v_tbl, v_pk) using v_id;
        get diagnostics v_n = row_count;
        if v_n <> 1 then raise exception '자금 자료의 삭제 권한이 없습니다.' using errcode = 'PT403'; end if;
        v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_id, 't', null));
      end if;
    else
      raise exception '알 수 없는 작업입니다: %', coalesce(v_t, '');
    end if;
  end loop;
  return v_out;
end $$;

-- 5. 프로젝트 변경 적용 · 대기 건 완료의 실행 권한 ---------------------------
-- 프로젝트 변경 화면과 「자금 후속 처리 대기」는 자금 묶음의 업무다(설계서 §5.3, 결정 D3). 관리자만 실행하던 두 함수를 관리자 또는 자금 「보기 · 수정」으로 넓힌다.
-- 자금 담당에게는 영업 표의 수정 권한이 없으므로, 정해진 동작(그 사업기회의 견적 교체 · 기간 변경 · 이력 추가 / 대기 건 완료 표시)에 한해 대신 실행한다.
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
create or replace function public.sales_followup_done(p_id bigint, p_memo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text; v_row record;
begin
  if not (public.app_is_admin() or public.app_can('G-FIN','E')) then raise exception '대기 건을 처리할 권한이 없습니다.' using errcode = 'PT403'; end if;
  select * into v_row from public.sales_followup where followup_id = p_id for update;
  if not found then raise exception '대기 건을 찾지 못했습니다: %', p_id; end if;
  if v_row.status = '완료' then raise exception '이미 완료 처리된 건입니다. (처리자: %)', v_row.done_by; end if;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  update public.sales_followup set status = '완료', done_by = coalesce(v_name, ''), done_at = now(), memo = coalesce(p_memo, '') where followup_id = p_id;
  return jsonb_build_object('followup_id', p_id, 'done_by', coalesce(v_name, ''));
end $$;

-- 6. 함수 실행 권한 ----------------------------------------------------
revoke all on function public.fin_cutover(boolean), public.fin_pk_of(text), public.fin_tx_clean(jsonb), public.fin_row_done(text, jsonb), public.fin_tx(jsonb),
  public.sales_change_apply(text, jsonb, jsonb, jsonb, jsonb), public.sales_followup_done(bigint, text) from public, anon;
grant execute on function public.fin_cutover(boolean), public.fin_pk_of(text), public.fin_tx_clean(jsonb), public.fin_row_done(text, jsonb), public.fin_tx(jsonb),
  public.sales_change_apply(text, jsonb, jsonb, jsonb, jsonb), public.sales_followup_done(bigint, text) to authenticated, service_role;
notify pgrst, 'reload schema';   -- 화면이 새 함수를 바로 호출할 수 있도록 API 의 구조 정보를 다시 읽게 한다
