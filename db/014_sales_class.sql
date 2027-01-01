-- HFC 경영관리 DB 014 — 사업기회의 통로 회사 · 업종 · 선투자, 거래처 구분 4종과 단가대, 업종별 분야 (경영관리시스템 활용·개선 설계안 v0.1 §4 Phase 1, 승인 2027-01-02, v5.2.0)
-- 변경 문서: db-physical-change-017 / 실행 위치: Supabase SQL Editor(운영 프로젝트 hfc-prod). 여러 번 실행해도 같은 결과가 된다.
-- 실행 순서: db/006 · db/009 · db/013 뒤. db/006 또는 db/009 를 다시 실행하면 저장 함수가 이전 내용으로 돌아가므로 이 파일도 다시 실행한다.
-- 내용: ① 칸 추가(사업기회 3 · 거래처 1 · 인력 코드 1) ② 설정값(단가대 경계 · 이익 기준 · 선투자 한도) ③ 거래처 구분 이름 변환 ④ 저장 함수 변경 ⑤ 영업 화면용 함수 ⑥ 실행 권한
-- 원칙: ① 새 칸은 모두 비워 둘 수 있고 금액 계산에 쓰지 않는다. ② 새 칸이 없는 저장 요청(이전 화면)은 기존 값을 지우지 않는다.
--       ③ 영업 화면에는 거래처의 번호 · 이름 · 구분 · 단가대 · 사용 여부만 전달한다(전화 · 메모 · 담당자는 전달하지 않는다).
-- 되돌리기 SQL 은 변경 문서 017 에 있다.

-- 1. 칸 추가 -----------------------------------------------------------
alter table public.sales_pipeline add column if not exists route_party_id text;      -- 통로 회사(거래처 번호)
alter table public.sales_pipeline add column if not exists industry text;            -- 업종(인력 코드 번호 IN-nnn). 분야는 저장하지 않고 업종 코드에서 계산한다
alter table public.sales_pipeline add column if not exists is_preinvest text;        -- 선투자 여부: Y 예 / N 아니오 / 빈 값 미확인
alter table public.sales_pipeline drop constraint if exists sales_pipeline_is_preinvest_check;
alter table public.sales_pipeline add constraint sales_pipeline_is_preinvest_check check (is_preinvest in ('Y','N'));
create index if not exists sales_pipeline_route on public.sales_pipeline(route_party_id);
alter table public.hr_party add column if not exists rate_band text;                 -- 단가대
alter table public.hr_party drop constraint if exists hr_party_rate_band_check;
alter table public.hr_party add constraint hr_party_rate_band_check check (rate_band in ('컨설팅펌','금융','공공'));
alter table public.hr_code add column if not exists sector text;                     -- 분야(업종 코드에만 지정)
alter table public.hr_code drop constraint if exists hr_code_sector_check;
alter table public.hr_code add constraint hr_code_sector_check check (sector in ('금융','공공','일반 기업'));

-- 업종별 분야의 처음 값(비어 있는 업종만 채운다. 이후 변경은 설정 화면)
update public.hr_code set sector = case when setting_key in ('증권','보험','은행','카드','신협','새마을금고','우체국') then '금융' when setting_key = '공공' then '공공' else '일반 기업' end
 where category = 'industry' and sector is null
   and setting_key in ('증권','보험','은행','카드','신협','새마을금고','우체국','공공','제조','통신','유통','기타');

-- 2. 설정값 ------------------------------------------------------------
-- 단가대 경계는 월 단가(원), 이익 기준은 %. 선투자 한도는 금액을 정하지 않아 빈 값이다(설정 화면에서 입력).
insert into public.app_setting(setting_key, setting_value) values
  ('std.band_consulting','13000000'), ('std.band_finance','10000000'),
  ('std.margin_finance','10'), ('std.margin_general','10'), ('std.margin_public','0'),
  ('std.preinvest_limit',''), ('std.party_roles_before','')
on conflict (setting_key) do nothing;

-- 3. 거래처 구분 이름 변환 ----------------------------------------------
-- 고객 → 통로 회사 · 계약 창구 / 최종 고객사 → 최종 고객 / 중개업자 → 통로 회사 / 서치업체 · 인력업체 · 개인 → 매입처. 「경로」(기본 거래처 직접 · 내부)는 그대로 둔다.
create or replace function public.party_roles_new(p_roles text) returns text
language sql immutable set search_path = public as $$
  select string_agg(n.v, ',' order by n.o) from (
    select distinct m.v, m.o from unnest(string_to_array(coalesce(p_roles, ''), ',')) r
    cross join lateral (values
      ('통로 회사', 1, array['고객','중개업자','통로 회사']), ('계약 창구', 2, array['고객','계약 창구']), ('최종 고객', 3, array['최종 고객사','최종 고객']),
      ('매입처', 4, array['서치업체','인력업체','개인','매입처']), ('경로', 5, array['경로'])) as m(v, o, olds)
    where btrim(r) = any(m.olds)) n
$$;
-- 변환 전 값을 설정값에 보관한다(되돌리기에 쓴다). 이미 보관한 거래처의 값은 바꾸지 않는다.
update public.app_setting s set setting_value = (coalesce(nullif(s.setting_value, ''), '{}')::jsonb || x.add)::text, updated_at = now()
  from (select jsonb_object_agg(p.party_id, p.roles) as add from public.hr_party p
         where string_to_array(regexp_replace(coalesce(p.roles, ''), '\s*,\s*', ',', 'g'), ',') && array['고객','최종 고객사','중개업자','서치업체','인력업체','개인']
           and not (coalesce(nullif((select setting_value from public.app_setting where setting_key = 'std.party_roles_before'), ''), '{}')::jsonb ? p.party_id)) x
 where s.setting_key = 'std.party_roles_before' and x.add is not null;
update public.hr_party set roles = public.party_roles_new(roles), updated_at = to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS')
 where string_to_array(regexp_replace(coalesce(roles, ''), '\s*,\s*', ',', 'g'), ',') && array['고객','최종 고객사','중개업자','서치업체','인력업체','개인'];

-- 4. 저장 함수 ---------------------------------------------------------
-- 4-1. 사업기회 1행 기록: 받은 내용에 새 칸이 들어 있을 때만 그 칸을 바꾼다(이전 화면의 저장이 새 칸을 지우지 않게).
create or replace function public.sales_put_pipeline(e jsonb) returns void
language sql security invoker set search_path = public as $$
  insert into public.sales_pipeline as t (pipeline_id, opportunity, client, end_client, probability, contract_amount, expected_start, expected_end, payment_cycle, status, memo, created_at, biz_type,
    route_party_id, industry, is_preinvest)
  values (e->>'pipeline_id', coalesce(e->>'opportunity',''), coalesce(e->>'client',''), coalesce(e->>'end_client',''),
          coalesce(nullif(e->>'probability','')::int, 0), coalesce(nullif(e->>'contract_amount','')::bigint, 0),
          nullif(e->>'expected_start','')::date, nullif(e->>'expected_end','')::date, coalesce(e->>'payment_cycle',''),
          e->>'status', coalesce(e->>'memo',''), nullif(e->>'created_at','')::date, coalesce(e->>'biz_type',''),
          nullif(e->>'route_party_id',''), nullif(e->>'industry',''), nullif(e->>'is_preinvest',''))
  on conflict (pipeline_id) do update set opportunity = excluded.opportunity, client = excluded.client, end_client = excluded.end_client,
    probability = excluded.probability, contract_amount = excluded.contract_amount, expected_start = excluded.expected_start, expected_end = excluded.expected_end,
    payment_cycle = excluded.payment_cycle, status = excluded.status, memo = excluded.memo, created_at = excluded.created_at, biz_type = excluded.biz_type,
    route_party_id = case when e ? 'route_party_id' then excluded.route_party_id else t.route_party_id end,
    industry = case when e ? 'industry' then excluded.industry else t.industry end,
    is_preinvest = case when e ? 'is_preinvest' then excluded.is_preinvest else t.is_preinvest end
$$;

-- 4-2. 통로 회사 · 업종 번호가 실제로 있는지 표에서 확인한다(어느 저장 경로든 같은 규칙). 복원 중에는 표의 순서 때문에 확인하지 않는다.
create or replace function public.sales_class_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return new; end if;
  if new.route_party_id is not null and (tg_op = 'INSERT' or new.route_party_id is distinct from old.route_party_id)
     and not exists (select 1 from public.hr_party where party_id = new.route_party_id) then
    raise exception '통로 회사를 거래처에서 찾지 못했습니다: %', new.route_party_id;
  end if;
  if new.industry is not null and (tg_op = 'INSERT' or new.industry is distinct from old.industry)
     and not exists (select 1 from public.hr_code where code_id = new.industry and category = 'industry') then
    raise exception '업종 코드를 찾지 못했습니다: %', new.industry;
  end if;
  return new;
end $$;
drop trigger if exists sales_class_guard on public.sales_pipeline;
create trigger sales_class_guard before insert or update on public.sales_pipeline for each row execute function public.sales_class_guard();

-- 4-3. 사업기회가 쓰는 거래처 · 업종은 삭제하지 못한다(복원 중 제외).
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
drop trigger if exists sales_class_keep on public.hr_party;
create trigger sales_class_keep before delete on public.hr_party for each row execute function public.sales_class_keep();
drop trigger if exists sales_class_keep on public.hr_code;
create trigger sales_class_keep before delete on public.hr_code for each row execute function public.sales_class_keep();

-- 4-4. 인력 코드 전체 저장(설정 화면): 분야를 함께 저장한다. 받은 내용에 분야 칸이 없으면 기존 값을 유지한다.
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
    insert into public.hr_code as t (code_id, category, setting_key, setting_value, description, updated_at, is_active, sort, sector)
    values (e->>'code_id', e->>'category', btrim(e->>'setting_key'), nullif(e->>'setting_value', ''), nullif(e->>'description', ''), v_today,
            case when upper(coalesce(e->>'is_active', 'Y')) = 'N' then 'N' else 'Y' end, v_i, case when e->>'category' = 'industry' then nullif(e->>'sector', '') end)
    on conflict (code_id) do update set category = excluded.category, setting_key = excluded.setting_key, setting_value = excluded.setting_value,
      description = excluded.description, is_active = excluded.is_active, sort = excluded.sort,
      sector = case when e ? 'sector' then excluded.sector else t.sector end,
      updated_at = case when t.setting_key is distinct from excluded.setting_key or t.is_active is distinct from excluded.is_active
                          or (e ? 'sector' and t.sector is distinct from excluded.sector)
                        then excluded.updated_at else t.updated_at end;
  end loop;
  delete from public.hr_code where not (code_id = any(v_ids));
  return v_i;
end $$;

-- 4-5. 의뢰 → 사업기회: 새로 만들면 요청자를 통로 회사로 기록하고 업종을 받는다. 기존 사업기회에 연결하면 통로 회사가 비어 있을 때만 요청자로 채운다.
create or replace function public.hr_promote(p_request_id text, p_base text, p_pipeline_id text, p_row jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_req record; v_pl record; v_pid text := nullif(btrim(coalesce(p_pipeline_id, '')), ''); v_created boolean := false; v_filled boolean := false; v_new text; v_rname text;
  v_today text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
begin
  if not public.app_can('G-HR','E') then raise exception '인력 화면의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
  if coalesce((select setting_value from public.app_setting where setting_key = 'hr_source'), 'sheet') <> 'db' then raise exception '인력 데이터 전환이 확정되지 않았습니다.'; end if;
  select request_id, pipeline_id, requester_party_id, updated_at into v_req from public.hr_request where request_id = p_request_id for update;
  if not found then raise exception '대상 행을 찾을 수 없습니다. 다시 불러와 주세요.' using errcode = 'PT404'; end if;
  if coalesce(v_req.updated_at, '') <> coalesce(p_base, '') then raise exception '다른 사용자가 먼저 수정했습니다.' using errcode = 'PT409'; end if;
  if coalesce(v_req.pipeline_id, '') <> '' then raise exception '이미 사업기회와 연결된 의뢰입니다.'; end if;
  v_rname := coalesce((select name from public.hr_party where party_id = v_req.requester_party_id), '');
  if v_pid is not null then
    select pipeline_id, route_party_id into v_pl from public.sales_pipeline where pipeline_id = v_pid for update;
    if not found then raise exception '사업기회를 찾지 못했습니다: %', v_pid; end if;
    if exists (select 1 from public.hr_request where pipeline_id = v_pid and request_id <> p_request_id) then
      raise exception '그 사업기회는 방금 다른 의뢰에 연결되었습니다. 다시 선택해 주세요.';
    end if;
    if v_pl.route_party_id is null and v_req.requester_party_id is not null then
      update public.sales_pipeline set route_party_id = v_req.requester_party_id where pipeline_id = v_pid;
      perform public.sales_add_history(jsonb_build_array(jsonb_build_object('pl', v_pid, 'target', '통로 회사', 'old', '', 'newv', v_rname,
        'reason', '의뢰 ' || p_request_id || ' 연결 — 요청자로 입력', 'source', 'request')));
      v_filled := true;
    end if;
  else
    if coalesce(btrim(p_row->>'opportunity'), '') = '' then raise exception '사업기회 이름을 입력해 주세요.'; end if;
    v_pid := public.sales_fmt_id('PL', public.sales_last_no('PL') + 1);
    perform public.sales_put_pipeline(jsonb_build_object('pipeline_id', v_pid, 'opportunity', btrim(p_row->>'opportunity'), 'client', coalesce(p_row->>'client', ''),
      'end_client', coalesce(p_row->>'end_client', ''), 'probability', '', 'contract_amount', '', 'expected_start', coalesce(p_row->>'expected_start', ''),
      'expected_end', coalesce(p_row->>'expected_end', ''), 'payment_cycle', '', 'status', '기회', 'memo', '의뢰 ' || p_request_id || ' 에서 승격',
      'created_at', v_today, 'biz_type', '인력공급', 'route_party_id', coalesce(v_req.requester_party_id, ''), 'industry', coalesce(p_row->>'industry', '')));
    perform public.sales_add_history(jsonb_build_array(jsonb_build_object('pl', v_pid, 'target', '사업기회', 'old', '', 'newv', '등록',
      'reason', '의뢰 ' || p_request_id || ' 에서 승격', 'source', 'request')));
    v_created := true; v_filled := v_req.requester_party_id is not null;
  end if;
  v_new := public.hr_stamp(v_req.updated_at);
  update public.hr_request set pipeline_id = v_pid, updated_at = v_new where request_id = p_request_id;
  return jsonb_build_object('pipeline_id', v_pid, 'created', v_created, 'updated_at', v_new, 'route_filled', v_filled);
end $$;

-- 5. 영업 화면용 함수 ---------------------------------------------------
-- 5-1. 거래처 목록: 번호 · 이름 · 구분 · 단가대 · 사용 여부만 돌려준다.
create or replace function public.sales_party_list() returns table(party_id text, name text, roles text, rate_band text, is_active text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sales_can_view() then raise exception '영업 화면의 보기 권한이 없습니다.' using errcode = 'PT403'; end if;
  return query select p.party_id, p.name, p.roles, p.rate_band, coalesce(p.is_active, 'Y') from public.hr_party p order by p.party_id;
end $$;

-- 이름 비교: 공백과 (주) · ㈜ · 주식회사를 뺀 소문자(화면의 이름 비교와 같은 규칙)
create or replace function public.party_norm(p_name text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '\s+', '', 'g'), '\(주\)|（주）|㈜|주식회사', '', 'g')
$$;

-- 5-2. 통로 회사 등록: 같은 이름(별칭 포함)이 있으면 새로 만들지 않고 그 거래처를 돌려준다.
create or replace function public.sales_route_add(p_name text, p_band text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, '')); v_cur record; v_id text; v_now text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS');
begin
  if not public.app_can('G-SALES','E') then raise exception '영업 화면의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
  if v_name = '' then raise exception '거래처 이름을 입력해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtext('hr_no:S27'));
  select p.party_id, p.name, p.roles, p.rate_band, coalesce(p.is_active, 'Y') as is_active into v_cur from public.hr_party p
   where public.party_norm(p.name) = public.party_norm(v_name)
      or exists (select 1 from unnest(string_to_array(coalesce(p.aliases, ''), ',')) a where btrim(a) <> '' and public.party_norm(a) = public.party_norm(v_name))
   order by (coalesce(p.is_active, 'Y') = 'N'), p.party_id limit 1;
  if found then return jsonb_build_object('party_id', v_cur.party_id, 'name', v_cur.name, 'roles', v_cur.roles, 'rate_band', v_cur.rate_band, 'is_active', v_cur.is_active, 'existed', true); end if;
  v_id := (public.hr_next_ids('S27', 1))[1];
  insert into public.hr_party(party_id, name, roles, rate_band, is_active, created_at, updated_at)
  values (v_id, v_name, '통로 회사', nullif(p_band, ''), 'Y', left(v_now, 10)::date, v_now);
  return jsonb_build_object('party_id', v_id, 'name', v_name, 'roles', '통로 회사', 'rate_band', nullif(p_band, ''), 'is_active', 'Y', 'existed', false);
end $$;

-- 5-3. 업종 등록(분야 포함): 영업 또는 인력 「보기·수정」. 번호 형식과 같은 이름 확인은 hr_code_add 와 같다.
create or replace function public.industry_add(p_name text, p_sector text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, '')); v_cur record; v_no int; v_id text;
begin
  if not (public.app_can('G-SALES','E') or public.app_can('G-HR','E')) then raise exception '업종을 등록할 권한이 없습니다.' using errcode = 'PT403'; end if;
  if v_name = '' then raise exception '이름을 입력해 주세요.'; end if;
  if coalesce(p_sector, '') not in ('금융','공공','일반 기업') then raise exception '분야를 선택해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtext('hr_code:industry'));
  select code_id, setting_key, is_active, sector into v_cur from public.hr_code
   where category = 'industry' and lower(regexp_replace(setting_key, '\s+', '', 'g')) = lower(regexp_replace(v_name, '\s+', '', 'g')) order by sort limit 1;
  if found then return jsonb_build_object('code_id', v_cur.code_id, 'name', v_cur.setting_key, 'sector', v_cur.sector, 'existed', true, 'is_active', coalesce(v_cur.is_active, 'Y')); end if;
  select coalesce(max(substring(code_id from '(\d+)$')::int), 0) + 1 into v_no from public.hr_code where code_id ~ '^IN-\d+$';
  v_id := 'IN-' || lpad(v_no::text, greatest(3, length(v_no::text)), '0');
  insert into public.hr_code(code_id, category, setting_key, updated_at, is_active, sort, sector)
  values (v_id, 'industry', v_name, to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD'), 'Y', (select coalesce(max(sort), 0) + 1 from public.hr_code), p_sector);
  return jsonb_build_object('code_id', v_id, 'name', v_name, 'sector', p_sector, 'existed', false, 'is_active', 'Y');
end $$;

-- 5-4. 통로 회사 · 업종 · 선투자를 여러 사업기회에 한 번에 저장한다(전부 성공 또는 전부 취소). 금액 · 상태 · 프로젝트는 바꾸지 않는다.
-- p_rows: [{pipeline_id, expected, route_party_id | route_name, industry, is_preinvest}] — 받은 칸만 바꾼다. route_name 은 같은 이름의 거래처가 있으면 그 거래처, 없으면 통로 회사로 등록.
create or replace function public.sales_classify_save(p_rows jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare e jsonb; v_cur record; v_p jsonb; v_hist jsonb := '[]'::jsonb; v_n int := 0; v_new int := 0; v_rt text; v_in text; v_pv text; v_seen text[] := '{}'; v_id text;
begin
  if not public.app_can('G-SALES','E') then raise exception '영업 화면의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception '저장할 내용이 없습니다.'; end if;
  for e in select * from jsonb_array_elements(p_rows) loop
    v_id := e->>'pipeline_id';
    if v_id = any(v_seen) then raise exception '같은 사업기회가 두 번 있습니다: %', v_id; end if;
    v_seen := v_seen || v_id;
    select pipeline_id, route_party_id, industry, is_preinvest, updated_at, updated_by into v_cur from public.sales_pipeline where pipeline_id = v_id for update;
    if not found then raise exception '사업기회를 찾지 못했습니다: %', coalesce(v_id, ''); end if;
    if nullif(e->>'expected', '') is null or v_cur.updated_at <> (e->>'expected')::timestamptz then
      raise exception '% 을(를) 다른 사용자가 먼저 저장했습니다(변경자: %). 저장하지 않았습니다. 다시 불러온 뒤 저장해 주세요.', v_id, v_cur.updated_by using errcode = 'PT409';
    end if;
    v_rt := case when e ? 'route_party_id' then nullif(e->>'route_party_id', '') else v_cur.route_party_id end;
    if coalesce(btrim(e->>'route_name'), '') <> '' and nullif(e->>'route_party_id', '') is null then
      v_p := public.sales_route_add(e->>'route_name', null); v_rt := v_p->>'party_id';
      if not (v_p->>'existed')::boolean then v_new := v_new + 1; end if;
    end if;
    v_in := case when e ? 'industry' then nullif(e->>'industry', '') else v_cur.industry end;
    v_pv := case when e ? 'is_preinvest' then nullif(e->>'is_preinvest', '') else v_cur.is_preinvest end;
    if v_rt is not distinct from v_cur.route_party_id and v_in is not distinct from v_cur.industry and v_pv is not distinct from v_cur.is_preinvest then continue; end if;
    update public.sales_pipeline set route_party_id = v_rt, industry = v_in, is_preinvest = v_pv where pipeline_id = v_id;
    v_n := v_n + 1;
    if v_rt is distinct from v_cur.route_party_id then v_hist := v_hist || jsonb_build_array(jsonb_build_object('pl', v_id, 'target', '통로 회사', 'old', public.sales_party_name(v_cur.route_party_id), 'newv', public.sales_party_name(v_rt))); end if;
    if v_in is distinct from v_cur.industry then v_hist := v_hist || jsonb_build_array(jsonb_build_object('pl', v_id, 'target', '업종',
      'old', coalesce((select setting_key from public.hr_code where code_id = v_cur.industry), ''), 'newv', coalesce((select setting_key from public.hr_code where code_id = v_in), ''))); end if;
    if v_pv is distinct from v_cur.is_preinvest then v_hist := v_hist || jsonb_build_array(jsonb_build_object('pl', v_id, 'target', '선투자',
      'old', case v_cur.is_preinvest when 'Y' then '예' when 'N' then '아니오' else '' end, 'newv', case v_pv when 'Y' then '예' when 'N' then '아니오' else '' end)); end if;
  end loop;
  perform public.sales_add_history((select jsonb_agg(h || jsonb_build_object('reason', '분류 한 번에 저장', 'source', 'pipeline')) from jsonb_array_elements(v_hist) h));
  return jsonb_build_object('saved', v_n, 'new_parties', v_new);
end $$;
create or replace function public.sales_party_name(p_id text) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sales_can_view() then raise exception '영업 화면의 보기 권한이 없습니다.' using errcode = 'PT403'; end if;
  return coalesce((select name from public.hr_party where party_id = p_id), coalesce(p_id, ''));
end $$;

-- 5-5. 거래처를 통로 회사로 쓰는 사업기회 건수(거래처 화면의 삭제 전 확인). 번호별 건수만 돌려준다.
create or replace function public.party_route_counts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.app_can('G-HR','V') then raise exception '인력 화면의 보기 권한이 없습니다.' using errcode = 'PT403'; end if;
  return coalesce((select jsonb_object_agg(x.route_party_id, x.n) from (select route_party_id, count(*) n from public.sales_pipeline where route_party_id is not null group by route_party_id) x), '{}'::jsonb);
end $$;

-- 5-6. 수주 기준 저장(관리자). 값은 정수이며 선투자 한도만 비워 둘 수 있다.
create or replace function public.std_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text; v text; v_old text; v_keys text[] := array['band_consulting','band_finance','margin_finance','margin_general','margin_public','preinvest_limit'];
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.' using errcode = 'PT403'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception '저장할 내용이 없습니다.'; end if;
  foreach k in array v_keys loop
    if not (p ? k) then raise exception '기준 값이 빠졌습니다: %', k; end if;
    v := btrim(coalesce(p->>k, ''));
    if k = 'preinvest_limit' and v = '' then continue; end if;
    if k like 'margin%' then
      if v !~ '^\d{1,2}(\.\d)?$' then raise exception '이익 기준은 0 ~ 99.9 사이의 숫자로 입력해 주세요.'; end if;
    elsif v !~ '^\d{1,12}$' then raise exception '금액은 0 이상의 숫자(원)로 입력해 주세요.'; end if;
  end loop;
  if (p->>'band_consulting')::bigint <= (p->>'band_finance')::bigint then raise exception '컨설팅펌 단가대의 시작 금액은 금융 단가대보다 커야 합니다.'; end if;
  foreach k in array v_keys loop
    v := btrim(coalesce(p->>k, ''));
    select setting_value into v_old from public.app_setting where setting_key = 'std.' || k;
    if v_old is distinct from v then
      update public.app_setting set setting_value = v, updated_at = now() where setting_key = 'std.' || k;
      insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
      values (auth.uid(), coalesce((select user_name from public.app_user where user_id = auth.uid()), ''), '수주 기준 변경', 'std.' || k, coalesce(v_old, ''), v);
    end if;
  end loop;
  return (select jsonb_object_agg(substring(setting_key from 5), setting_value) from public.app_setting where setting_key in (select 'std.' || x from unnest(v_keys) x));
end $$;

-- 6. 실행 권한 ---------------------------------------------------------
revoke all on function public.party_roles_new(text), public.party_norm(text), public.sales_class_guard(), public.sales_class_keep(), public.sales_party_list(), public.sales_party_name(text),
  public.sales_route_add(text, text), public.industry_add(text, text), public.sales_classify_save(jsonb), public.party_route_counts(), public.std_save(jsonb),
  public.sales_put_pipeline(jsonb), public.hr_code_save(jsonb), public.hr_promote(text, text, text, jsonb) from public, anon;
grant execute on function public.party_roles_new(text), public.party_norm(text), public.sales_party_list(), public.sales_party_name(text),
  public.sales_route_add(text, text), public.industry_add(text, text), public.sales_classify_save(jsonb), public.party_route_counts(), public.std_save(jsonb),
  public.sales_put_pipeline(jsonb), public.hr_code_save(jsonb), public.hr_promote(text, text, text, jsonb) to authenticated, service_role;

-- 화면의 호출 목록을 바로 갱신한다.
notify pgrst, 'reload schema';

-- 확인: 거래처 구분이 네 이름(또는 기본 거래처의 「경로」)만 남았는지, 업종 12종에 분야가 들어갔는지 본다.
select '옛 구분이 남은 거래처' as 확인, count(*) as 건수 from public.hr_party where string_to_array(coalesce(roles, ''), ',') && array['고객','최종 고객사','중개업자','서치업체','인력업체','개인']
union all select '분야가 빈 업종', count(*) from public.hr_code where category = 'industry' and sector is null
union all select '새 칸이 추가된 표', count(*) from information_schema.columns where table_schema = 'public' and (table_name, column_name) in (('sales_pipeline','route_party_id'),('sales_pipeline','industry'),('sales_pipeline','is_preinvest'),('hr_party','rate_band'),('hr_code','sector'));
