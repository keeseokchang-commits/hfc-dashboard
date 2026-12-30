-- HFC 경영관리 DB 009 — 인력 데이터 전환(Phase 3 설계서 phase3-hr-db-migration-design v0.1 §4.3~4.5·§5·§6.4, 승인 2026-12-29, 3-B / v4.6.0)
-- 변경 문서: db-physical-change-012 / 실행 위치: Supabase SQL Editor(운영 프로젝트). 여러 번 실행해도 같은 결과가 된다. db/008_hr.sql 을 먼저 실행한 상태여야 한다.
-- 내용: ① 사전 확인 ② 인력 설정값 · 전환 기록용 설정 값 ③ 전환 확정 · 해제 ④ 묶음 저장(추가 · 수정 · 삭제를 한 번에 — 전부 성공 또는 전부 취소)
--       ⑤ 인력 코드 즉시 등록 · 코드 관리 저장 ⑥ 투입 등록용 프로젝트 목록 ⑦ 사업기회 승격 · 견적에 반영(인사 역할 허용 — 결정 D3)
-- 원칙: ① 로그인하지 않은 호출(anon)에는 어떤 권한도 주지 않는다. ② 삭제 · 수정 구문에는 반드시 조건(where)을 적는다(Supabase 는 조건 없는 구문을 거절한다).
--       ③ 전환 확정은 관리자만, 마지막 대조가 전부 일치이고 그 뒤 DB 가 바뀌지 않았을 때만 실행된다.
--       ④ 인력 자료의 저장은 호출한 사용자의 권한으로 실행한다(접근 규칙 적용). 영업 자료를 다루는 승격 함수만 정해진 동작에 한해 대신 실행한다.

-- 1. 사전 확인 ---------------------------------------------------------
do $$ begin
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'hr_code') then
    raise exception 'db/008_hr.sql 을 먼저 실행해 주세요. (인력 표가 없습니다)';
  end if;
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'sales_pipeline') then
    raise exception 'db/006_sales.sql 을 먼저 실행해 주세요. (영업 표가 없습니다)';
  end if;
end $$;

-- 2. 설정 값 -----------------------------------------------------------
-- hr_cutover_last: 마지막 전환 확정 · 해제 기록(JSON: at, by, on).
-- hr.*: 인력 설정값 6종(단기 이력 기준 · 철수 알림 일수 · 재확인 일수 · 등급 기준표 · 발송 문구 틀 · 질문 문구 틀). 빈 값이면 화면의 기본값을 쓴다.
--       전환 확정 때 설정 시트(S10)의 현재 값을 옮기고, 그 뒤에는 이 값이 원본이다.
insert into public.app_setting(setting_key, setting_value) values
  ('hr_cutover_last',''),
  ('hr.short_tenure_months',''), ('hr.exit_alert_days',''), ('hr.reconfirm_days',''),
  ('hr.grade_rule',''), ('hr.order_msg_template',''), ('hr.claude_prompt_template','')
on conflict (setting_key) do nothing;

-- 3. 전환 확정 · 해제 ---------------------------------------------------
-- p_on = true  : 전환 확정. 인력 화면이 DB 를 이용하고(hr_source = db) 인력 화면 6개가 권한표대로 열린다(app_screen.data_source = db). 「이전 실행」은 잠긴다.
--                「이력서 등록」 화면(stf_intake)은 이력서 파일 처리(3-C) 전까지 관리자만 이용한다 — data_source 를 바꾸지 않는다(결정 D4).
-- p_on = false : 전환 해제(되돌리기용). DB 의 인력 표는 그대로 둔다.
-- p_settings: 전환 확정 때 옮길 인력 설정값 {"short_tenure_months":"3", ...} — 설정 화면이 설정 시트(S10)에서 읽은 값. 없는 키는 바꾸지 않는다.
create or replace function public.hr_cutover(p_on boolean, p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text; v_src text; v_last jsonb; v_cmp jsonb; v_res jsonb; k text; v_n bigint;
  v_keys constant text[] := array['S27','S36','S32','S33','S34','S20','S39','S37','S28','S31','S38','S21','S22','S24','S23','S25','S26','S29','CODE'];
  v_screens constant text[] := array['stf_req','stf_req_detail','stf_cand_add','candidate','stf_cand_detail','party'];
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.' using errcode = 'PT403'; end if;
  select coalesce(setting_value, 'sheet') into v_src from public.app_setting where setting_key = 'hr_source';
  if v_src is null then raise exception 'DB 준비가 끝나지 않았습니다. 준비 안내서의 SQL(db/008, db/009)을 실행해 주세요.'; end if;
  select user_name into v_name from public.app_user where user_id = auth.uid();

  if p_on then
    if v_src = 'db' then raise exception '이미 전환이 확정되어 있습니다.'; end if;
    begin
      select nullif(setting_value,'')::jsonb into v_last from public.app_setting where setting_key = 'hr_migrate_last';
      select nullif(setting_value,'')::jsonb into v_cmp from public.app_setting where setting_key = 'hr_compare_last';
    exception when others then raise exception '이전 · 대조 기록을 읽지 못했습니다. 「이전 실행」부터 다시 실행해 주세요.';
    end;
    if v_last is null then raise exception '이전을 실행한 기록이 없습니다. 「이전 실행」을 먼저 실행해 주세요.'; end if;
    if v_cmp is null or coalesce((v_cmp->>'ok')::boolean, false) is not true then raise exception '마지막 대조 결과가 전부 일치가 아닙니다. 「대조」를 다시 실행해 주세요.'; end if;
    if (v_cmp->>'at')::timestamptz < (v_last->>'at')::timestamptz then raise exception '대조한 뒤에 이전을 다시 실행했습니다. 「대조」를 다시 실행해 주세요.'; end if;
    -- 대조한 뒤에 DB 가 바뀌지 않았는지 행 수로 한 번 더 확인한다
    foreach k in array v_keys loop
      execute format('select count(*) from public.%I', public.hr_table_of(k)) into v_n;
      if v_n <> coalesce((v_cmp->'tabs'->k->>'dbN')::bigint, -1) then raise exception '대조한 뒤에 DB 의 내용이 바뀌었습니다. 「대조」를 다시 실행해 주세요.'; end if;
    end loop;
    if p_settings is not null and jsonb_typeof(p_settings) = 'object' then
      for k in select * from jsonb_object_keys(p_settings) loop
        update public.app_setting set setting_value = coalesce(p_settings->>k, ''), updated_at = now() where setting_key = 'hr.' || k;
      end loop;
    end if;
    update public.app_setting set setting_value = 'db', updated_at = now() where setting_key = 'hr_source';
    update public.app_screen set data_source = 'db' where screen_code = any(v_screens);
  else
    if v_src <> 'db' then raise exception '전환이 확정된 상태가 아닙니다.'; end if;
    update public.app_setting set setting_value = 'sheet', updated_at = now() where setting_key = 'hr_source';
    update public.app_screen set data_source = 'sheet' where screen_code = any(v_screens);
  end if;

  v_res := jsonb_build_object('at', now(), 'by', coalesce(v_name, ''), 'on', p_on);
  update public.app_setting set setting_value = v_res::text, updated_at = now() where setting_key = 'hr_cutover_last';
  insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
  values (coalesce(auth.uid()::text, ''), coalesce(v_name, ''), case when p_on then '인력 데이터 전환 확정' else '인력 데이터 전환 해제' end, '화면의 인력 데이터',
          case when p_on then '시트' else 'DB' end, case when p_on then 'DB' else '시트' end);
  return v_res;
end $$;

-- 4. 묶음 저장 ---------------------------------------------------------
-- 인력 화면의 모든 저장은 이 함수 하나로 한다. 받은 작업을 순서대로 실행하고, 하나라도 실패하면 전부 취소한다
-- (후보 합치기 · 이력서 결과 가져오기 · 후보 단계 변경처럼 여러 표를 함께 기록하는 저장이 중간에 끊기지 않는다 — 설계서 §5.2).
-- 호출한 사용자의 권한으로 실행한다: 접근 규칙(db/008)이 그대로 적용되어, 삭제는 허용된 표 9개만 되고 단계 기록은 추가만 된다.
-- p_ops: [{t, k, ...}]
--   t = 'a' 추가  : k 표, row {열: 값}, ref(선택 — 이 행의 번호를 뒤의 작업이 '@@ref' 로 가리킨다), year(선택 — 의뢰 번호의 연도)
--   t = 'u' 수정  : k 표, id 번호, ch {열: 값}, base(선택 — 화면이 읽은 수정 일시. 지금 값과 다르면 거절)
--   t = 'd' 삭제  : k 표, id 번호, base(선택)
-- 값: 빈 글자는 빈 값(null)으로 저장한다. '@@ref' 는 앞에서 추가한 행의 번호로 바꾼다.
-- 번호가 비어 있는 추가는 번호를 발급한다(형식은 현행과 같다). 등록일(created_at) · 수정 일시(updated_at)는 DB 가 한국 시간으로 적는다.
-- 반환: [{id, updated_at}] — 받은 작업 순서.
create or replace function public.hr_pk_of(p_key text) returns text
language sql immutable security invoker set search_path = public as $$
  select case when p_key = 'S39' then 'person_id' else (select idcol from public.hr_id_spec(p_key)) end
$$;
create or replace function public.hr_tx_resolve(p_obj jsonb, p_map jsonb) returns jsonb
language sql immutable security invoker set search_path = public as $$
  select coalesce(jsonb_object_agg(e.key,
    case when jsonb_typeof(e.value) = 'string' and (e.value #>> '{}') = '' then 'null'::jsonb
         when jsonb_typeof(e.value) = 'string' and left(e.value #>> '{}', 2) = '@@' then coalesce(p_map -> substring(e.value #>> '{}' from 3), e.value)
         else e.value end), '{}'::jsonb)
  from jsonb_each(coalesce(p_obj, '{}'::jsonb)) e
$$;
-- 수정 일시: 한국 시간 글자(YYYY-MM-DD HH24:MI:SS). 직전 값보다 항상 뒤가 되게 한다(같은 초에 두 번 수정해도 동시 수정 판정이 구분된다).
create or replace function public.hr_stamp(p_old text) returns text
language plpgsql stable security invoker set search_path = public as $$
declare v_now text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS');
begin
  if p_old is not null and p_old ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$' and p_old >= v_now then
    return to_char(p_old::timestamp + interval '1 second', 'YYYY-MM-DD HH24:MI:SS');
  end if;
  return v_now;
end $$;
create or replace function public.hr_tx(p_ops jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare op jsonb; v_t text; v_key text; v_tbl text; v_pk text; v_row jsonb; v_id text; v_old text; v_new text; v_cols text[]; v_set text; v_n int;
  v_map jsonb := '{}'::jsonb; v_out jsonb := '[]'::jsonb; v_has_upd boolean; v_has_crt boolean; v_found boolean; c text;
  v_today text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
begin
  if not public.app_can('G-HR','E') then raise exception '인력 화면의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
  if coalesce((select setting_value from public.app_setting where setting_key = 'hr_source'), 'sheet') <> 'db' then
    raise exception '인력 데이터 전환이 확정되지 않았습니다.';
  end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' then raise exception '저장할 내용이 없습니다.'; end if;
  for op in select * from jsonb_array_elements(p_ops) loop
    v_t := op->>'t'; v_key := op->>'k'; v_tbl := public.hr_table_of(v_key);
    if v_tbl is null or v_key = 'CODE' then raise exception '알 수 없는 표입니다: %', coalesce(v_key, ''); end if;
    v_pk := public.hr_pk_of(v_key);
    select array_agg(attname::text) into v_cols from pg_attribute where attrelid = ('public.' || v_tbl)::regclass and attnum > 0 and not attisdropped;
    v_has_upd := 'updated_at' = any(v_cols); v_has_crt := 'created_at' = any(v_cols);

    if v_t = 'a' then
      v_row := public.hr_tx_resolve(op->'row', v_map);
      for c in select * from jsonb_object_keys(v_row) loop
        if not c = any(v_cols) then raise exception '% 표에 없는 열입니다: %', v_tbl, c; end if;
      end loop;
      v_id := v_row->>v_pk;
      if coalesce(v_id, '') = '' then
        if v_key = 'S39' then raise exception '연락처는 인력 번호가 있어야 합니다.'; end if;
        v_id := (public.hr_next_ids(v_key, 1, coalesce(nullif(op->>'year', ''), left(nullif(v_row->>'received_at', ''), 4))))[1];
        v_row := v_row || jsonb_build_object(v_pk, v_id);
      end if;
      if v_has_crt and coalesce(v_row->>'created_at', '') = '' then v_row := v_row || jsonb_build_object('created_at', v_today); end if;
      v_new := null;
      if v_has_upd then
        v_new := coalesce(nullif(v_row->>'updated_at', ''), public.hr_stamp(null));
        v_row := v_row || jsonb_build_object('updated_at', v_new);
      end if;
      execute format('insert into public.%1$I select * from jsonb_populate_record(null::public.%1$I, $1)', v_tbl) using v_row;
      if coalesce(op->>'ref', '') <> '' then v_map := v_map || jsonb_build_object(op->>'ref', v_id); end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_id, 'updated_at', v_new));

    elsif v_t in ('u', 'd') then
      v_id := op->>'id';
      if left(coalesce(v_id, ''), 2) = '@@' then v_id := coalesce(v_map->>substring(v_id from 3), v_id); end if;
      if coalesce(v_id, '') = '' then raise exception '대상 번호가 없습니다.'; end if;
      if v_has_upd then
        execute format('select updated_at, true from public.%I where %I = $1 for update', v_tbl, v_pk) into v_old, v_found using v_id;
      else
        execute format('select null::text, true from public.%I where %I = $1', v_tbl, v_pk) into v_old, v_found using v_id;
      end if;
      if v_found is not true then raise exception '대상 행을 찾을 수 없습니다. 다시 불러와 주세요.' using errcode = 'PT404'; end if;
      if v_has_upd and op ? 'base' and coalesce(v_old, '') <> coalesce(op->>'base', '') then
        raise exception '다른 사용자가 먼저 수정했습니다.' using errcode = 'PT409';
      end if;
      if v_t = 'u' then
        v_row := public.hr_tx_resolve(op->'ch', v_map) - v_pk;
        v_new := null;
        if v_has_upd then
          v_new := coalesce(nullif(v_row->>'updated_at', ''), public.hr_stamp(v_old));
          v_row := v_row || jsonb_build_object('updated_at', v_new);
        end if;
        v_set := null;
        for c in select * from jsonb_object_keys(v_row) loop
          if not c = any(v_cols) then raise exception '% 표에 없는 열입니다: %', v_tbl, c; end if;
          v_set := coalesce(v_set || ', ', '') || quote_ident(c);
        end loop;
        if v_set is not null then
          execute format('update public.%1$I t set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where t.%3$I = $2', v_tbl, v_set, v_pk) using v_row, v_id;
          get diagnostics v_n = row_count;
          if v_n <> 1 then raise exception '저장하지 못했습니다(대상 % 행).', v_n; end if;
        end if;
      else
        execute format('delete from public.%I where %I = $1', v_tbl, v_pk) using v_id;
        get diagnostics v_n = row_count;
        if v_n <> 1 then raise exception '이 자료는 삭제할 수 없습니다.' using errcode = 'PT403'; end if;
        v_new := null;
      end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_id, 'updated_at', v_new));
    else
      raise exception '알 수 없는 작업입니다: %', coalesce(v_t, '');
    end if;
  end loop;
  return v_out;
end $$;

-- 5. 인력 코드 ---------------------------------------------------------
-- 업무 화면의 「+ 새로 등록」: 이름만 받아 코드를 만든다. 같은 이름(공백 · 대소문자 무시)이 있으면 새로 만들지 않고 그 코드를 돌려준다.
-- 반환: {code_id, name, existed, is_active}
create or replace function public.hr_code_add(p_cat text, p_name text) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v_prefix text; v_name text := btrim(coalesce(p_name, '')); v_cur record; v_no int; v_id text; v_sort int;
begin
  if not public.app_can('G-HR','E') then raise exception '인력 화면의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
  v_prefix := case p_cat when 'role' then 'RL' when 'industry' then 'IN' when 'project_type' then 'PT' when 'fail_reason' then 'FR' end;
  if v_prefix is null then raise exception '알 수 없는 코드 분류입니다: %', coalesce(p_cat, ''); end if;
  if v_name = '' then raise exception '이름을 입력해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtext('hr_code:' || p_cat));
  select code_id, setting_key, is_active into v_cur from public.hr_code
   where category = p_cat and lower(regexp_replace(setting_key, '\s+', '', 'g')) = lower(regexp_replace(v_name, '\s+', '', 'g')) order by sort limit 1;
  if found then
    return jsonb_build_object('code_id', v_cur.code_id, 'name', v_cur.setting_key, 'existed', true, 'is_active', coalesce(v_cur.is_active, 'Y'));
  end if;
  select coalesce(max(substring(code_id from '(\d+)$')::int), 0) into v_no from public.hr_code where code_id ~ ('^' || v_prefix || '-\d+$');
  v_no := v_no + 1; v_id := v_prefix || '-' || lpad(v_no::text, greatest(3, length(v_no::text)), '0');
  select coalesce(max(sort), 0) + 1 into v_sort from public.hr_code;
  insert into public.hr_code(code_id, category, setting_key, setting_value, description, updated_at, is_active, sort)
  values (v_id, p_cat, v_name, null, null, to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD'), 'Y', v_sort);
  return jsonb_build_object('code_id', v_id, 'name', v_name, 'existed', false, 'is_active', 'Y');
end $$;
-- 설정 화면의 코드 관리 저장(관리자): 인력 코드 4종 전체를 받은 내용으로 맞춘다. 받은 순서가 표시 순서(sort)다. 목록에 없는 코드는 지운다.
-- p_rows: [{code_id, category, setting_key, setting_value, description, is_active}]
create or replace function public.hr_code_save(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare e jsonb; v_i int := 0; v_ids text[] := '{}'; v_today text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.' using errcode = 'PT403'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception '저장할 코드가 없습니다.'; end if;
  for e in select * from jsonb_array_elements(p_rows) loop
    if coalesce(e->>'code_id', '') = '' or coalesce(btrim(e->>'setting_key'), '') = '' then raise exception '코드 번호와 이름이 있어야 합니다.'; end if;
    if e->>'category' not in ('role','industry','project_type','fail_reason') then raise exception '인력 코드가 아닌 분류입니다: %', coalesce(e->>'category', ''); end if;
    if e->>'code_id' = any(v_ids) then raise exception '같은 코드 번호가 두 번 있습니다: %', e->>'code_id'; end if;
    v_i := v_i + 1; v_ids := v_ids || (e->>'code_id');
    insert into public.hr_code(code_id, category, setting_key, setting_value, description, updated_at, is_active, sort)
    values (e->>'code_id', e->>'category', btrim(e->>'setting_key'), nullif(e->>'setting_value', ''), nullif(e->>'description', ''), v_today,
            case when upper(coalesce(e->>'is_active', 'Y')) = 'N' then 'N' else 'Y' end, v_i)
    on conflict (code_id) do update set category = excluded.category, setting_key = excluded.setting_key, setting_value = excluded.setting_value,
      description = excluded.description, is_active = excluded.is_active, sort = excluded.sort,
      updated_at = case when public.hr_code.setting_key is distinct from excluded.setting_key or public.hr_code.is_active is distinct from excluded.is_active
                        then excluded.updated_at else public.hr_code.updated_at end;
  end loop;
  delete from public.hr_code where not (code_id = any(v_ids));
  return v_i;
end $$;

-- 6. 투입 등록용 프로젝트 목록 -------------------------------------------
-- 인사 역할은 영업 자료 권한이 없다. 「HFC 프로젝트 연결」 목록에 필요한 번호 · 이름 · 기간만 돌려준다(계약 금액 · 고객은 돌려주지 않는다 — 설계서 §4.5).
create or replace function public.hr_project_list() returns table(project_id text, project_name text, start_date date, end_date date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.app_can('G-HR','V') then raise exception '인력 화면의 보기 권한이 없습니다.' using errcode = 'PT403'; end if;
  return query select p.project_id, p.project_name, p.start_date, p.end_date from public.sales_project p order by p.project_id;
end $$;

-- 7. 사업기회 승격 · 견적에 반영(결정 D3) ---------------------------------
-- 인사 역할(인력 「보기 · 수정」)이 의뢰 화면에서 실행한다. 영업 자료에 대해서는 아래의 정해진 동작만 한다:
--   승격 = 사업기회 1건 등록(상태 「기회」 · 유형 「인력공급」 · 계약금액 · 확도 비움) 또는 기존 사업기회에 연결 + 의뢰에 사업기회 번호 기록
--   견적에 반영 = 그 사업기회에 인건비 견적 행 추가(같은 이름의 행이 있으면 건너뜀). 기존 사업기회 · 견적 행은 바꾸지 않는다.
-- 연결할 사업기회 목록: 번호 · 이름 · 고객 · 상태만(금액은 돌려주지 않는다).
create or replace function public.hr_promote_list() returns table(pipeline_id text, opportunity text, client text, end_client text, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.app_can('G-HR','V') then raise exception '인력 화면의 보기 권한이 없습니다.' using errcode = 'PT403'; end if;
  return query select p.pipeline_id, p.opportunity, p.client, p.end_client, p.status from public.sales_pipeline p order by p.pipeline_id;
end $$;
-- p_pipeline_id 가 있으면 그 사업기회에 연결, 없으면 p_row(이름 · 고객 · 최종 고객 · 시작 · 종료 예정)로 새 사업기회를 만든다.
-- p_base: 화면이 읽은 의뢰의 수정 일시. 반환: {pipeline_id, created, updated_at}
create or replace function public.hr_promote(p_request_id text, p_base text, p_pipeline_id text, p_row jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_req record; v_pid text := nullif(btrim(coalesce(p_pipeline_id, '')), ''); v_created boolean := false; v_new text;
  v_today text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
begin
  if not public.app_can('G-HR','E') then raise exception '인력 화면의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
  if coalesce((select setting_value from public.app_setting where setting_key = 'hr_source'), 'sheet') <> 'db' then raise exception '인력 데이터 전환이 확정되지 않았습니다.'; end if;
  select request_id, pipeline_id, updated_at into v_req from public.hr_request where request_id = p_request_id for update;
  if not found then raise exception '대상 행을 찾을 수 없습니다. 다시 불러와 주세요.' using errcode = 'PT404'; end if;
  if coalesce(v_req.updated_at, '') <> coalesce(p_base, '') then raise exception '다른 사용자가 먼저 수정했습니다.' using errcode = 'PT409'; end if;
  if coalesce(v_req.pipeline_id, '') <> '' then raise exception '이미 사업기회와 연결된 의뢰입니다.'; end if;
  if v_pid is not null then
    perform 1 from public.sales_pipeline where pipeline_id = v_pid for update;
    if not found then raise exception '사업기회를 찾지 못했습니다: %', v_pid; end if;
    if exists (select 1 from public.hr_request where pipeline_id = v_pid and request_id <> p_request_id) then
      raise exception '그 사업기회는 방금 다른 의뢰에 연결되었습니다. 다시 선택해 주세요.';
    end if;
  else
    if coalesce(btrim(p_row->>'opportunity'), '') = '' then raise exception '사업기회 이름을 입력해 주세요.'; end if;
    v_pid := public.sales_fmt_id('PL', public.sales_last_no('PL') + 1);
    perform public.sales_put_pipeline(jsonb_build_object('pipeline_id', v_pid, 'opportunity', btrim(p_row->>'opportunity'), 'client', coalesce(p_row->>'client', ''),
      'end_client', coalesce(p_row->>'end_client', ''), 'probability', '', 'contract_amount', '', 'expected_start', coalesce(p_row->>'expected_start', ''),
      'expected_end', coalesce(p_row->>'expected_end', ''), 'payment_cycle', '', 'status', '기회', 'memo', '의뢰 ' || p_request_id || ' 에서 승격',
      'created_at', v_today, 'biz_type', '인력공급'));
    perform public.sales_add_history(jsonb_build_array(jsonb_build_object('pl', v_pid, 'target', '사업기회', 'old', '', 'newv', '등록',
      'reason', '의뢰 ' || p_request_id || ' 에서 승격', 'source', 'request')));
    v_created := true;
  end if;
  v_new := public.hr_stamp(v_req.updated_at);
  update public.hr_request set pipeline_id = v_pid, updated_at = v_new where request_id = p_request_id;
  return jsonb_build_object('pipeline_id', v_pid, 'created', v_created, 'updated_at', v_new);
end $$;
-- 견적에 반영 전 확인: 의뢰에 연결된 사업기회의 인건비 견적 이름 목록과 기본 단가 세트. 반환: {pipeline_id, names:[…], set_id}
create or replace function public.hr_promote_est_info(p_request_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_pid text;
begin
  if not public.app_can('G-HR','V') then raise exception '인력 화면의 보기 권한이 없습니다.' using errcode = 'PT403'; end if;
  select nullif(pipeline_id, '') into v_pid from public.hr_request where request_id = p_request_id;
  if v_pid is null then raise exception '사업기회와 연결되지 않은 의뢰입니다.'; end if;
  return jsonb_build_object('pipeline_id', v_pid,
    'names', (select coalesce(jsonb_agg(item_name order by estimate_id), '[]'::jsonb) from public.sales_estimate where pipeline_id = v_pid and comp_type = '인건비'),
    'set_id', coalesce((select set_id from public.sales_grade_rate order by (upper(coalesce(is_default, '')) = 'Y') desc, set_id, sort limit 1), ''));
end $$;
-- p_rows: 추가할 인건비 견적 행 [{item_name, grade, grade_set_id, qty, unit_price, buy_price, amount, mm, start_date, end_date, memo, …}]. 반환: {added, skipped, ids}
create or replace function public.hr_promote_estimate(p_request_id text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_pid text; v_no int; e jsonb; v_id text; v_ids jsonb := '[]'::jsonb; v_added int := 0; v_skip int := 0;
  v_today text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
begin
  if not public.app_can('G-HR','E') then raise exception '인력 화면의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
  if coalesce((select setting_value from public.app_setting where setting_key = 'hr_source'), 'sheet') <> 'db' then raise exception '인력 데이터 전환이 확정되지 않았습니다.'; end if;
  select nullif(pipeline_id, '') into v_pid from public.hr_request where request_id = p_request_id;
  if v_pid is null then raise exception '사업기회와 연결되지 않은 의뢰입니다.'; end if;
  perform 1 from public.sales_pipeline where pipeline_id = v_pid for update;
  if not found then raise exception '연결된 사업기회(%)를 찾지 못했습니다. 영업 담당에게 확인해 주세요.', v_pid; end if;
  v_no := public.sales_last_no('EST');
  for e in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    if coalesce(btrim(e->>'item_name'), '') = '' then raise exception '견적 행의 이름이 없습니다.'; end if;
    if exists (select 1 from public.sales_estimate where pipeline_id = v_pid and comp_type = '인건비' and item_name = e->>'item_name') then v_skip := v_skip + 1; continue; end if;
    v_no := v_no + 1; v_id := public.sales_fmt_id('EST', v_no);
    perform public.sales_put_estimate(e || jsonb_build_object('estimate_id', v_id, 'pipeline_id', v_pid, 'comp_type', '인건비', 'created_at', coalesce(nullif(e->>'created_at', ''), v_today)));
    v_ids := v_ids || to_jsonb(v_id); v_added := v_added + 1;
  end loop;
  return jsonb_build_object('added', v_added, 'skipped', v_skip, 'ids', v_ids);
end $$;

-- 8. 함수 실행 권한 ----------------------------------------------------
revoke all on function public.hr_cutover(boolean, jsonb), public.hr_pk_of(text), public.hr_tx_resolve(jsonb, jsonb), public.hr_stamp(text), public.hr_tx(jsonb),
  public.hr_code_add(text, text), public.hr_code_save(jsonb), public.hr_project_list(), public.hr_promote_list(), public.hr_promote(text, text, text, jsonb),
  public.hr_promote_est_info(text), public.hr_promote_estimate(text, jsonb) from public, anon;
grant execute on function public.hr_cutover(boolean, jsonb), public.hr_pk_of(text), public.hr_tx_resolve(jsonb, jsonb), public.hr_stamp(text), public.hr_tx(jsonb),
  public.hr_code_add(text, text), public.hr_code_save(jsonb), public.hr_project_list(), public.hr_promote_list(), public.hr_promote(text, text, text, jsonb),
  public.hr_promote_est_info(text), public.hr_promote_estimate(text, jsonb) to authenticated, service_role;
