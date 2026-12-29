-- HFC 경영관리 DB 004 — 시트 백업·복원 (Phase 1 설계서 auth-permission-phase1-design v0.1 §9, 1-C / v4.2.0)
-- 변경 문서: db-physical-change-008(같은 문서의 1-C 추가분) / 실행 위치: Supabase SQL Editor(운영 프로젝트). 여러 번 실행해도 같은 결과가 된다.
-- 내용: ① 백업 대상 표 목록(한 곳에서 관리) ② 표 내용을 글자 그대로 내보내는 함수 ③ 백업 내용으로 표를 교체하는 함수(여러 표를 한 번에 성공하거나 전부 취소)
--       ④ 복원 중에는 변경 기록 트리거가 동작하지 않게 한다(복원이 「권한 변경」으로 기록되거나 변경자·변경 일시를 덮어쓰지 않게).
-- 원칙: 아래 함수와 목록 표는 서버 기능(backup, service_role)만 사용한다. 화면(로그인 사용자)에는 어떤 권한도 주지 않는다.

-- 1. 백업 대상 표 목록 --------------------------------------------------
-- sort: 다른 표가 참조하는 표가 먼저 오도록 적는다(복원은 이 순서로 넣고, 역순으로 지운다). 표를 새로 만들면 이 목록에 한 줄을 추가한다.
create table if not exists public.app_backup_table(
  table_name text primary key,
  sort int not null
);
alter table public.app_backup_table enable row level security;
revoke all on public.app_backup_table from anon, authenticated;
grant all on public.app_backup_table to service_role;

insert into public.app_backup_table(table_name, sort) values
  ('app_role',10), ('app_screen_group',20), ('app_screen',30), ('app_role_perm',40),
  ('app_user',50), ('app_setting',60), ('app_audit_log',90)
on conflict (table_name) do nothing;

-- 2. 목록과 현재 행 수 --------------------------------------------------
create or replace function public.app_backup_list() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_n bigint; v_out jsonb := '[]'::jsonb;
begin
  for r in select table_name, sort from public.app_backup_table order by sort, table_name loop
    execute format('select count(*) from public.%I', r.table_name) into v_n;
    v_out := v_out || jsonb_build_object('table_name', r.table_name, 'sort', r.sort, 'rows', v_n);
  end loop;
  return v_out;
end $$;

-- 3. 표 내용 내보내기 ---------------------------------------------------
-- 모든 값을 DB 의 글자 표현 그대로 돌려준다(참/거짓 = true/false, 일시 = 시간대 포함 글자, 빈 값 = null).
-- 같은 글자를 복원 함수가 다시 열 형식으로 바꾸므로 백업 → 복원 후 값이 달라지지 않는다.
create or replace function public.app_backup_read(p_table text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_cols text[]; v_sel text; v_ord text; v_rows jsonb;
begin
  if not exists (select 1 from public.app_backup_table where table_name = p_table) then
    raise exception '백업 대상 목록에 없는 표입니다: %', p_table;
  end if;
  select array_agg(column_name::text order by ordinal_position) into v_cols
    from information_schema.columns where table_schema = 'public' and table_name = p_table;
  if v_cols is null then raise exception '표를 찾지 못했습니다: %', p_table; end if;
  select string_agg(format('%I::text', c), ', ') into v_sel from unnest(v_cols) c;
  select string_agg(format('%I', a.attname), ', ' order by k.ord) into v_ord
    from pg_index i
    join unnest(i.indkey) with ordinality as k(attnum, ord) on true
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
    where i.indrelid = format('public.%I', p_table)::regclass and i.indisprimary;
  execute format('select coalesce(jsonb_agg(jsonb_build_array(%s) order by %s), ''[]''::jsonb) from public.%I', v_sel, coalesce(v_ord, '1'), p_table) into v_rows;
  return jsonb_build_object('cols', to_jsonb(v_cols), 'rows', v_rows);
end $$;

-- 4. 복원 ---------------------------------------------------------------
-- p_data: { "표 이름": { "cols": ["열", ...], "rows": [["값", ...], ...] }, ... } (app_backup_read 와 같은 모양)
-- 동작: 목록 순서대로 백업 행을 넣고(같은 기본키는 백업 값으로 교체), 역순으로 백업에 없는 행을 지운다. 중간에 실패하면 전부 취소된다.
-- app_user: 로그인 계정(auth.users)이 없는 직원은 넣지 않고 「계정 재발급 필요」 목록으로 돌려준다(비밀번호는 백업 대상이 아니다).
-- 보호: 복원 결과 사용 중인 관리자가 한 명도 없으면 전부 취소한다(아무도 로그인할 수 없게 되는 것을 막는다).
create or replace function public.app_restore_tables(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r record; c record;
  v_cols text[]; v_pk text[]; v_all text[]; v_idx int;
  v_sel text; v_set text; v_pkmatch text; v_where text; v_sql text; v_seq text;
  v_ins bigint; v_del bigint; v_backup bigint;
  v_tables jsonb := '{}'::jsonb; v_skipped jsonb := '[]'::jsonb; v_removed jsonb := '[]'::jsonb;
  v_unknown text;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception '복원할 내용이 없습니다.'; end if;
  select string_agg(k, ', ') into v_unknown from jsonb_object_keys(p_data) k
    where k not in (select table_name from public.app_backup_table);
  if v_unknown is not null then raise exception '백업 대상 목록에 없는 표입니다: %', v_unknown; end if;
  perform set_config('app.restoring', '1', true);   -- 이 처리(트랜잭션) 안에서만: 변경 기록 트리거를 건너뛴다

  -- 4-1. 목록 순서대로 넣기
  for r in select table_name from public.app_backup_table where p_data ? table_name order by sort, table_name loop
    select array_agg(x order by o) into v_cols from jsonb_array_elements_text(p_data->r.table_name->'cols') with ordinality as t(x, o);
    select array_agg(column_name::text order by ordinal_position) into v_all
      from information_schema.columns where table_schema = 'public' and table_name = r.table_name;
    if v_cols is null then raise exception '% : 백업에 열 이름 줄이 없습니다.', r.table_name; end if;
    select string_agg(x, ', ') into v_unknown from unnest(v_cols) x where x <> all(v_all);
    if v_unknown is not null then raise exception '% : 현재 표에 없는 열이 백업에 있습니다(%).', r.table_name, v_unknown; end if;
    select array_agg(a.attname::text order by k.ord) into v_pk
      from pg_index i
      join unnest(i.indkey) with ordinality as k(attnum, ord) on true
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
      where i.indrelid = format('public.%I', r.table_name)::regclass and i.indisprimary;
    if v_pk is null then raise exception '% : 기본키가 없는 표는 복원할 수 없습니다.', r.table_name; end if;
    select string_agg(x, ', ') into v_unknown from unnest(v_pk) x where x <> all(v_cols);
    if v_unknown is not null then raise exception '% : 백업에 기본키 열이 없습니다(%).', r.table_name, v_unknown; end if;

    -- 열마다 「백업 글자 → 열 형식」 변환식
    v_sel := ''; v_set := '';
    for c in select column_name::text as cn, format_type(a.atttypid, a.atttypmod) as ty
               from information_schema.columns ic
               join pg_attribute a on a.attrelid = format('public.%I', r.table_name)::regclass and a.attname = ic.column_name
              where ic.table_schema = 'public' and ic.table_name = r.table_name and ic.column_name = any(v_cols)
              order by array_position(v_cols, ic.column_name::text) loop
      v_idx := array_position(v_cols, c.cn) - 1;
      v_sel := v_sel || case when v_sel = '' then '' else ', ' end || format('(e.v->>%s)::%s', v_idx, c.ty);
      if c.cn <> all(v_pk) then
        v_set := v_set || case when v_set = '' then '' else ', ' end || format('%I = excluded.%I', c.cn, c.cn);
      end if;
    end loop;
    v_backup := jsonb_array_length(coalesce(p_data->r.table_name->'rows', '[]'::jsonb));
    v_where := '';
    if r.table_name = 'app_user' then
      v_idx := array_position(v_cols, 'user_id') - 1;
      v_where := format(' where exists (select 1 from auth.users u where u.id = (e.v->>%s)::uuid)', v_idx);
      execute format('select coalesce(jsonb_agg(e.v->>%s), ''[]''::jsonb) from jsonb_array_elements($1) as e(v) where not exists (select 1 from auth.users u where u.id = (e.v->>%s)::uuid)',
                     coalesce(array_position(v_cols, 'login_id') - 1, v_idx), v_idx)
        into v_skipped using coalesce(p_data->r.table_name->'rows', '[]'::jsonb);
    end if;
    v_sql := format('insert into public.%I (%s) overriding system value select %s from jsonb_array_elements($1) as e(v)%s on conflict (%s) do %s',
                    r.table_name,
                    (select string_agg(format('%I', x), ', ') from unnest(v_cols) x),
                    v_sel, v_where,
                    (select string_agg(format('%I', x), ', ') from unnest(v_pk) x),
                    case when v_set = '' then 'nothing' else 'update set ' || v_set end);
    execute v_sql using coalesce(p_data->r.table_name->'rows', '[]'::jsonb);
    get diagnostics v_ins = row_count;
    v_tables := v_tables || jsonb_build_object(r.table_name, jsonb_build_object('backup', v_backup, 'restored', v_ins, 'deleted', 0));
  end loop;

  -- 4-2. 역순으로 백업에 없는 행 지우기
  for r in select table_name from public.app_backup_table where p_data ? table_name order by sort desc, table_name desc loop
    select array_agg(x order by o) into v_cols from jsonb_array_elements_text(p_data->r.table_name->'cols') with ordinality as t(x, o);
    select array_agg(a.attname::text order by k.ord) into v_pk
      from pg_index i
      join unnest(i.indkey) with ordinality as k(attnum, ord) on true
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
      where i.indrelid = format('public.%I', r.table_name)::regclass and i.indisprimary;
    select string_agg(format('t.%I::text = (e.v->>%s)', x, array_position(v_cols, x) - 1), ' and ') into v_pkmatch from unnest(v_pk) x;
    if r.table_name = 'app_user' then
      execute format('select coalesce(jsonb_agg(jsonb_build_object(''user_id'', t.user_id, ''login_id'', t.login_id)), ''[]''::jsonb) from public.app_user t where not exists (select 1 from jsonb_array_elements($1) as e(v) where %s)', v_pkmatch)
        into v_removed using coalesce(p_data->r.table_name->'rows', '[]'::jsonb);
    end if;
    begin
      execute format('delete from public.%I t where not exists (select 1 from jsonb_array_elements($1) as e(v) where %s)', r.table_name, v_pkmatch)
        using coalesce(p_data->r.table_name->'rows', '[]'::jsonb);
      get diagnostics v_del = row_count;
    exception when foreign_key_violation then
      raise exception '% : 백업에 없는 행을 다른 표가 사용하고 있어 지울 수 없습니다. 이 표를 사용하는 표도 함께 선택해 복원해 주세요.', r.table_name;
    end;
    v_tables := jsonb_set(v_tables, array[r.table_name, 'deleted'], to_jsonb(v_del));
    -- 자동 번호 열이 있으면 다음 번호를 가장 큰 값 뒤로 맞춘다
    for c in select column_name::text as cn from information_schema.columns
              where table_schema = 'public' and table_name = r.table_name and is_identity = 'YES' loop
      v_seq := pg_get_serial_sequence(format('public.%I', r.table_name), c.cn);
      if v_seq is not null then
        execute format('select setval(%L, greatest((select coalesce(max(%I), 0) from public.%I), 1), (select count(*) > 0 from public.%I))', v_seq, c.cn, r.table_name, r.table_name);
      end if;
    end loop;
  end loop;

  if not exists (select 1 from public.app_user where role_code = 'ADMIN' and is_active) then
    raise exception '복원하면 사용 중인 관리자가 한 명도 남지 않습니다. 복원을 취소했습니다.';
  end if;
  return jsonb_build_object('tables', v_tables, 'reissue', v_skipped, 'removed', v_removed);
end $$;

revoke all on function public.app_backup_list(), public.app_backup_read(text), public.app_restore_tables(jsonb) from public, anon, authenticated;
grant execute on function public.app_backup_list(), public.app_backup_read(text), public.app_restore_tables(jsonb) to service_role;

-- 5. 복원 중에는 변경 기록 트리거를 건너뛴다 -----------------------------
-- db/001·003 의 트리거 함수와 같은 내용에 첫 줄(복원 중 판정)만 더했다.
create or replace function public.app_role_perm_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' and coalesce(auth.uid()::text, '') = '' then return new; end if;
  if new.perm_level is distinct from old.perm_level then
    select user_name into v_name from public.app_user where user_id = auth.uid();
    new.updated_at := now();
    new.updated_by := coalesce(v_name, '시스템');
    insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
    values (coalesce(auth.uid()::text, ''), coalesce(v_name, '시스템'), '권한 변경', new.role_code || ' · ' || new.group_code, old.perm_level, new.perm_level);
  end if;
  return new;
end $$;

create or replace function public.app_role_name_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' and coalesce(auth.uid()::text, '') = '' then return new; end if;
  if new.role_name is distinct from old.role_name then
    select user_name into v_name from public.app_user where user_id = auth.uid();
    insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
    values (coalesce(auth.uid()::text, ''), coalesce(v_name, '시스템'), '역할 이름 변경', new.role_code, old.role_name, new.role_name);
  end if;
  return new;
end $$;
revoke all on function public.app_role_perm_audit(), public.app_role_name_audit() from public, anon, authenticated;
