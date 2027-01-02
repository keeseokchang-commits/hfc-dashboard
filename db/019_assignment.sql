-- HFC 경영관리 DB 019 — 투입 기록: 견적 인력과의 연결, 날짜 단위 기간, 이름만 등록한 인력, 삭제와 되살리기 (경영관리시스템 활용·개선 설계안 v0.1 §4 Phase 3, 승인 2027-01-02, v5.8.0)
-- 변경 문서: db-physical-change-022 / 실행 위치: Supabase SQL Editor(운영 프로젝트 hfc-prod). 여러 번 실행해도 같은 결과가 된다.
-- 실행 순서: db/018 뒤, v5.8.0 화면 배포 전. 이전 화면(v5.7.0)의 조회와 저장에 영향을 주지 않는다. db/017 을 다시 실행하면 삭제 함수가 이전 내용으로 돌아가므로 이 파일도 다시 실행한다.
-- 내용: ① 칸 추가(투입 3 · 인력 1) ② 날짜와 월을 맞추는 검사 ③ 투입 인력 함수 3개(현황 · 인력 찾기 · 저장) ④ 삭제 보관함에 투입 기록 추가 ⑤ 실행 권한
-- 원칙: ① 금액은 읽지도 돌려주지도 않는다. ② 견적 · 프로젝트 · 청구 · 지급 자료는 바꾸지 않는다. ③ 저장은 전부 성공하거나 전부 취소된다.
--       투입 기록에는 사업 이름만 적는다. 고객사 이름은 영업 자료 조회 권한이 없는 역할에게 전달하지 않는다(Phase 3 설계서 §4.5 와 같은 기준).
--       ④ 영업 화면에는 인력의 번호 · 이름 · 역할 · 등록일과 투입 중인 사업 이름만 전달한다(연락처 · 생년월일 · 단가는 전달하지 않는다).
-- 되돌리기 SQL 은 변경 문서 022 에 있다.

-- 1. 칸 추가 --------------------------------------------------------------
alter table public.hr_assignment add column if not exists est_name text;      -- 견적에 적힌 이름(괄호와 직무를 뺀 것). 견적과 투입 기록을 맞추는 기준
alter table public.hr_assignment add column if not exists start_date date;    -- 투입 시작일(HFC 사업). 월(start_ym)은 이 날짜에서 계산한다
alter table public.hr_assignment add column if not exists end_date date;      -- 마지막 근무일
create index if not exists hr_assignment_project_id on public.hr_assignment(project_id);
alter table public.hr_person add column if not exists name_only text;         -- 견적의 이름만으로 먼저 등록한 인력(Y)
alter table public.hr_person drop constraint if exists hr_person_name_only_check;
alter table public.hr_person add constraint hr_person_name_only_check check (name_only in ('Y','N'));

-- 2. 날짜와 월 맞추기 --------------------------------------------------------
-- 날짜가 바뀌면 월을 날짜에 맞추고, 월만 고쳤으면(후보 상세의 접촉 탭) 어긋난 날짜를 비운다.
create or replace function public.hr_assign_dates() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return new; end if;
  if new.start_date is not null and (tg_op = 'INSERT' or new.start_date is distinct from old.start_date) then new.start_ym := to_char(new.start_date, 'YYYY-MM');
  elsif new.start_date is not null and to_char(new.start_date, 'YYYY-MM') is distinct from new.start_ym then new.start_date := null; end if;
  if new.end_date is not null and (tg_op = 'INSERT' or new.end_date is distinct from old.end_date) then new.end_ym := to_char(new.end_date, 'YYYY-MM');
  elsif new.end_date is not null and to_char(new.end_date, 'YYYY-MM') is distinct from new.end_ym then new.end_date := null; end if;
  return new;
end $$;
drop trigger if exists hr_assign_dates on public.hr_assignment;
create trigger hr_assign_dates before insert or update on public.hr_assignment for each row execute function public.hr_assign_dates();

-- 3. 투입 인력 -------------------------------------------------------------
create or replace function public.assign_can_save() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_can('G-SALES','E') or public.app_can('G-FIN','E') or public.app_can('G-HR','E')
$$;
create or replace function public.assign_norm(p_name text) returns text
language sql immutable set search_path = public as $$ select lower(regexp_replace(coalesce(p_name, ''), '\s+', '', 'g')) $$;
-- 이름만 등록했고 p_assign 말고는 아무 기록도 없는 인력인가
create or replace function public.assign_person_free(p_person text, p_assign text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.hr_person p where p.person_id = p_person and p.name_only = 'Y' and p.merged_into is null)
    and not exists (select 1 from public.hr_assignment x where x.person_id = p_person and x.assign_id <> p_assign)
    and not exists (select 1 from public.hr_person_file x where x.person_id = p_person or x.match_person_id = p_person)
    and not exists (select 1 from public.hr_person_career x where x.person_id = p_person) and not exists (select 1 from public.hr_candidacy x where x.person_id = p_person)
    and not exists (select 1 from public.hr_contact_log x where x.person_id = p_person) and not exists (select 1 from public.hr_rating x where x.person_id = p_person)
    and not exists (select 1 from public.hr_person_role x where x.person_id = p_person) and not exists (select 1 from public.hr_person_skill x where x.person_id = p_person)
    and not exists (select 1 from public.hr_person_cert x where x.person_id = p_person) and not exists (select 1 from public.hr_person x where x.merged_into = p_person)
    and not exists (select 1 from public.hr_person_private x where x.person_id = p_person and (x.mobile is not null or x.email is not null or x.rid_head7 is not null))
$$;

-- 3-1. 현황: 프로젝트마다 견적의 인건비 행(금액 제외), 투입 기록, 의뢰에서 선정한 후보. p_ids 가 비어 있으면 진행 중인 사업(수주 · 계약)과 정리할 기록이 남은 사업.
create or replace function public.assign_board(p_ids text[] default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_sales boolean := public.sales_can_view();   -- 고객사 이름은 영업 자료 조회 권한이 있을 때만(db/009 hr_project_list 와 같은 기준)
begin
  if not (v_sales or public.app_can('G-HR','V')) then raise exception '투입 인력을 볼 권한이 없습니다.' using errcode = 'PT403'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('project_id', j.project_id, 'pipeline_id', l.pipeline_id, 'name', j.project_name, 'client', case when v_sales then coalesce(nullif(j.end_client, ''), j.client) end, 'status', l.status,
      'start', coalesce(l.expected_start, j.start_date), 'end', coalesce(l.expected_end, j.end_date),
      'est', (select coalesce(jsonb_agg(jsonb_build_object('name', e.item_name, 'role_code', e.role_code, 'start', coalesce(e.start_date, l.expected_start, j.start_date), 'end', coalesce(e.end_date, l.expected_end, j.end_date)) order by e.estimate_id), '[]'::jsonb)
                from public.sales_estimate e where e.pipeline_id = l.pipeline_id and e.comp_type = '인건비'),
      'recs', (select coalesce(jsonb_agg(jsonb_build_object('assign_id', a.assign_id, 'person_id', a.person_id, 'person_name', p.name, 'name_only', coalesce(p.name_only, 'N'), 'has_file', exists (select 1 from public.hr_person_file f where f.person_id = a.person_id),
                  'est_name', a.est_name, 'role_code', a.role_code, 'start', coalesce(a.start_date::text, a.start_ym), 'end', coalesce(a.end_date::text, a.end_ym), 'confidence', a.confidence, 'status', a.status, 'via_party_id', a.via_party_id, 'updated_at', a.updated_at) order by a.assign_id), '[]'::jsonb)
                from public.hr_assignment a join public.hr_person p on p.person_id = a.person_id where a.project_id = j.project_id),
      'picked', (select coalesce(jsonb_agg(distinct jsonb_build_object('person_id', c.person_id, 'name', p.name, 'via_party_id', c.via_party_id)), '[]'::jsonb)
                from public.hr_request q join public.hr_request_line n on n.request_id = q.request_id join public.hr_candidacy c on c.line_id = n.line_id join public.hr_person p on p.person_id = c.person_id
                where q.pipeline_id = l.pipeline_id and c.stage in ('선정','계약') and p.merged_into is null)) order by (l.status = '종료'), l.expected_start, j.project_id)
    from public.sales_project j join public.sales_pipeline l on l.pipeline_id = j.pipeline_id
    where case when p_ids is null then l.status in ('수주','계약') or exists (select 1 from public.hr_assignment a where a.project_id = j.project_id and a.status = '진행') else j.project_id = any(p_ids) end), '[]'::jsonb);
end $$;

-- 3-2. 인력 찾기: 같은 이름(p_names) 또는 이름의 일부(p_q, 두 글자 이상 20명까지). 합친 인력은 남은 인력으로 돌려준다.
create or replace function public.assign_persons(p_names text[] default null, p_q text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_q text := public.assign_norm(p_q);
begin
  if not (public.assign_can_save() or public.sales_can_view() or public.app_can('G-HR','V')) then raise exception '투입 인력을 볼 권한이 없습니다.' using errcode = 'PT403'; end if;
  return coalesce((select jsonb_agg(to_jsonb(s) order by s.name, s.person_id) from (
    select p.person_id, p.name, coalesce(p.name_only, 'N') as name_only, p.created_at as added, array_agg(distinct k.hit) filter (where k.hit is not null) as hits,
      (select string_agg(c.setting_key, ', ' order by r.prole_id) from public.hr_person_role r join public.hr_code c on c.code_id = r.role_code where r.person_id = p.person_id) as roles,
      (select string_agg(a.project_name, ', ' order by a.assign_id) from public.hr_assignment a where a.person_id = p.person_id and a.status = '진행') as works
    from public.hr_person p
    cross join lateral (select public.assign_norm(x.name) as hit from public.hr_person x where (x.person_id = p.person_id or x.merged_into = p.person_id)
        and ((p_names is not null and public.assign_norm(x.name) in (select public.assign_norm(n) from unnest(p_names) n)) or (length(v_q) >= 2 and position(v_q in public.assign_norm(x.name)) > 0))) k
    where p.merged_into is null and coalesce(p.is_active, 'Y') <> 'N'
    group by p.person_id, p.name, p.name_only, p.created_at order by p.name, p.person_id limit case when p_names is null then 20 else 500 end) s), '[]'::jsonb);
end $$;

-- 3-3. 저장: p_rows 를 순서대로 기록한다(전부 성공 또는 전부 취소).
--   새 기록 {op:'new', project_id, est_name, person_id 또는 new_name(+dup_ok), role_code, start, end, confidence, status, via_party_id}
--   고치기  {op:'upd', assign_id, base, 바꿀 칸만: person_id 또는 new_name, est_name, role_code, start, end, confidence, status}
create or replace function public.assign_save(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e jsonb; v_prj record; v_cur public.hr_assignment%rowtype; v_pid text; v_nm text; v_id text; v_s date; v_e date; v_now text; v_map jsonb := '{}'; v_cnt jsonb := '{}'; v_k text;
  v_new int := 0; v_upd int := 0; v_per int := 0; v_today date := (now() at time zone 'Asia/Seoul')::date; v_old text;
begin
  if not public.assign_can_save() then raise exception '투입 인력을 기록할 권한이 없습니다.' using errcode = 'PT403'; end if;
  if coalesce((select setting_value from public.app_setting where setting_key = 'hr_source'), 'sheet') <> 'db' then raise exception '인력 데이터 전환이 확정되지 않았습니다.'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception '저장할 내용이 없습니다.'; end if;
  perform pg_advisory_xact_lock(hashtext('hr_assign'));
  for e in select * from jsonb_array_elements(p_rows) loop
    v_cur := null; v_old := null;
    if e->>'op' = 'upd' then
      select * into v_cur from public.hr_assignment where assign_id = e->>'assign_id' for update;
      if not found then raise exception '그사이 삭제된 투입 기록이 있습니다. 최신 내용을 확인해 주세요.' using errcode = 'PT409'; end if;
      if coalesce(v_cur.updated_at, '') <> coalesce(e->>'base', '') then raise exception '다른 사용자가 먼저 투입 기록을 고쳤습니다. 최신 내용을 확인해 주세요.' using errcode = 'PT409'; end if;
      v_old := v_cur.person_id;
    elsif coalesce(e->>'op', '') <> 'new' then raise exception '알 수 없는 작업입니다.'; end if;
    select j.project_id, j.project_name, j.pipeline_id into v_prj from public.sales_project j where j.project_id = coalesce(v_cur.project_id, e->>'project_id');
    if not found then raise exception '프로젝트를 찾지 못했습니다: %', coalesce(v_cur.project_id, e->>'project_id', ''); end if;

    -- 인력: 고른 사람, 또는 이름만 등록
    v_pid := nullif(e->>'person_id', ''); v_nm := btrim(coalesce(e->>'new_name', ''));
    if v_pid is not null then
      perform 1 from public.hr_person where person_id = v_pid and merged_into is null;
      if not found then raise exception '선택한 인력을 찾지 못했습니다. 최신 내용을 확인해 주세요.' using errcode = 'PT409'; end if;
    elsif v_nm <> '' then
      v_k := public.assign_norm(v_nm); v_pid := v_map->>v_k;
      if v_pid is null and v_old is not null then   -- 다른 사람으로 바꾸면서 합쳐 둔 이름만 등록한 인력을 다시 쓴다
        select person_id into v_pid from public.hr_person where merged_into = v_old and name_only = 'Y' and public.assign_norm(name) = v_k order by person_id limit 1;
        if v_pid is not null then update public.hr_person set merged_into = null, updated_at = public.hr_stamp(updated_at) where person_id = v_pid; end if;
      end if;
      if v_pid is null then
        if coalesce((e->>'dup_ok')::boolean, false) = false and exists (select 1 from public.hr_person where merged_into is null and coalesce(is_active, 'Y') <> 'N' and public.assign_norm(name) = v_k) then
          raise exception '그사이 같은 이름의 인력이 등록되었습니다(%). 최신 내용을 확인한 뒤 같은 사람인지 선택해 주세요.', v_nm using errcode = 'PT409';
        end if;
        v_pid := (public.hr_next_ids('S20', 1))[1]; v_now := public.hr_stamp(null);
        insert into public.hr_person(person_id, name, birth_precision, review_state, is_active, created_at, updated_at, name_temp, name_only) values (v_pid, v_nm, '미상', '확정', 'Y', v_today, v_now, 'N', 'Y');
        v_per := v_per + 1;
      end if;
      v_map := v_map || jsonb_build_object(v_k, v_pid);
    else v_pid := v_old; end if;
    if v_pid is null then raise exception '인력을 선택해 주세요.'; end if;

    v_s := case when e ? 'start' then nullif(e->>'start', '')::date else v_cur.start_date end; v_e := case when e ? 'end' then nullif(e->>'end', '')::date else v_cur.end_date end;
    if v_s is not null and v_e is not null and v_e < v_s then raise exception '마지막 근무일이 시작일보다 빠릅니다: %', (select name from public.hr_person where person_id = v_pid); end if;
    if coalesce(e->>'status', v_cur.status, '진행') <> '취소' and exists (select 1 from public.hr_assignment x where x.project_id = v_prj.project_id and x.person_id = v_pid and x.status <> '취소' and x.assign_id is distinct from v_cur.assign_id
        and coalesce(x.start_date, (x.start_ym || '-01')::date, '-infinity'::date) <= coalesce(v_e, 'infinity'::date) and coalesce(x.end_date, ((x.end_ym || '-01')::date + interval '1 month - 1 day')::date, 'infinity'::date) >= coalesce(v_s, '-infinity'::date)) then
      raise exception '같은 사업에 기간이 겹치는 투입 기록이 이미 있습니다: %. 최신 내용을 확인해 주세요.', (select name from public.hr_person where person_id = v_pid) using errcode = 'PT409';
    end if;

    if v_cur.assign_id is null then
      if v_s is null or v_e is null then raise exception '투입 기간을 입력해 주세요: %', (select name from public.hr_person where person_id = v_pid); end if;
      v_id := (public.hr_next_ids('S25', 1))[1];
      insert into public.hr_assignment(assign_id, person_id, assign_kind, project_id, project_name, role_code, start_date, end_date, confidence, status, load_pct, via_party_id, created_at, updated_at, est_name)
      values (v_id, v_pid, 'HFC 투입', v_prj.project_id, v_prj.project_name, nullif(e->>'role_code', ''), v_s, v_e, coalesce(nullif(e->>'confidence', ''), '확정'), coalesce(nullif(e->>'status', ''), '진행'), 100, nullif(e->>'via_party_id', ''), v_today, public.hr_stamp(null), nullif(e->>'est_name', ''));
      v_new := v_new + 1; v_k := 'n';
    else
      update public.hr_assignment set person_id = v_pid, project_name = v_prj.project_name,
        est_name = case when e ? 'est_name' then nullif(e->>'est_name', '') else est_name end, role_code = case when e ? 'role_code' then nullif(e->>'role_code', '') else role_code end,
        start_date = v_s, end_date = v_e, confidence = coalesce(nullif(e->>'confidence', ''), confidence), status = coalesce(nullif(e->>'status', ''), status), updated_at = public.hr_stamp(updated_at)
      where assign_id = v_cur.assign_id;
      v_upd := v_upd + 1; v_k := 'u';
      -- 이름만 등록해 둔 사람을 실제 인력으로 바꿨고 다른 기록이 없으면 합친다(이름 검색은 남는다)
      if v_old <> v_pid and public.assign_person_free(v_old, v_cur.assign_id) then update public.hr_person set merged_into = v_pid, updated_at = public.hr_stamp(updated_at) where person_id = v_old; end if;
    end if;
    v_cnt := jsonb_set(v_cnt, array[v_prj.pipeline_id], coalesce(v_cnt->v_prj.pipeline_id, '{"n":0,"u":0}'::jsonb) || jsonb_build_object(v_k, coalesce((v_cnt->v_prj.pipeline_id->>v_k)::int, 0) + 1));
  end loop;
  perform public.sales_add_history((select jsonb_agg(jsonb_build_object('pl', k.key, 'target', '투입 인력', 'old', '', 'newv', '새 기록 ' || (k.value->>'n') || '건, 고침 ' || (k.value->>'u') || '건', 'reason', '', 'source', 'assign')) from jsonb_each(v_cnt) k));
  return jsonb_build_object('new', v_new, 'upd', v_upd, 'persons', v_per);
end $$;

-- 4. 삭제와 되살리기 ----------------------------------------------------------
-- db/017 의 함수에 투입 기록을 더한다. 이름만 등록한 인력은 그 이력서의 등록을 취소해도 지우지 않는다.
alter table public.hr_trash drop constraint if exists hr_trash_kind_check;
alter table public.hr_trash add constraint hr_trash_kind_check check (kind in ('후보','발송 내역','의뢰','인력 등록','투입 기록'));
create or replace function public.hr_trash_plan(p_kind text, p_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_req record; v_ord record; v_cand record; v_file record; v_per record; v_asg record; v_assigns text[] := '{}';
  v_rid text; v_title text; v_block text := ''; v_new boolean := false; v_n int; v_t text;
  v_reqs text[] := '{}'; v_lines text[] := '{}'; v_orders text[] := '{}'; v_cands text[] := '{}'; v_logs text[] := '{}'; v_files text[] := '{}'; v_persons text[] := '{}';
  v_rows jsonb := '[]'; v_upd jsonb := '[]'; v_del jsonb := '[]'; v_keep jsonb := '[]'; v_warn jsonb := '[]'; v_drive jsonb := '[]'; v_r jsonb; f record;
begin
  if p_kind = '후보' then
    select c.*, p.name as pname, l.request_id as rid into v_cand from public.hr_candidacy c join public.hr_person p on p.person_id = c.person_id join public.hr_request_line l on l.line_id = c.line_id where c.cand_id = p_id;
    if not found then raise exception '이미 삭제된 후보입니다. 다시 불러와 주세요.' using errcode = 'PT404'; end if;
    v_rid := v_cand.rid; v_title := v_cand.pname; v_cands := array[p_id];
  elsif p_kind = '발송 내역' then
    select o.*, coalesce(y.name, '매입처 없음') as pname into v_ord from public.hr_search_order o left join public.hr_party y on y.party_id = o.party_id where o.order_id = p_id;
    if not found then raise exception '이미 삭제된 발송 내역입니다. 다시 불러와 주세요.' using errcode = 'PT404'; end if;
    v_rid := v_ord.request_id; v_title := v_ord.pname || coalesce(' · ' || left(coalesce(v_ord.sent_dt, v_ord.sent_at::text), 16), ''); v_orders := array[p_id];
    select coalesce(array_agg(cand_id), '{}') into v_cands from public.hr_candidacy where order_id = p_id;
  elsif p_kind = '의뢰' then
    select * into v_req from public.hr_request where request_id = p_id;
    if not found then raise exception '이미 삭제된 의뢰입니다. 다시 불러와 주세요.' using errcode = 'PT404'; end if;
    v_rid := p_id; v_title := v_req.alias; v_reqs := array[p_id];
    if coalesce(v_req.pipeline_id, '') <> '' then v_block := '사업기회와 연결된 의뢰입니다. 맨 위의 「연결 해제」를 누른 뒤 삭제해 주세요.'; end if;
    select coalesce(array_agg(line_id), '{}') into v_lines from public.hr_request_line where request_id = p_id;
    select coalesce(array_agg(order_id), '{}') into v_orders from public.hr_search_order where request_id = p_id or line_id = any(v_lines);
    select coalesce(array_agg(cand_id), '{}') into v_cands from public.hr_candidacy where line_id = any(v_lines) or order_id = any(v_orders);
  elsif p_kind = '인력 등록' then
    select * into v_file from public.hr_person_file where file_id = p_id;
    if not found or v_file.person_id is null then raise exception '등록한 인력이 없는 이력서입니다. 다시 불러와 주세요.' using errcode = 'PT404'; end if;
    select * into v_per from public.hr_person where person_id = v_file.person_id;
    select request_id into v_rid from public.hr_search_order where order_id = v_file.order_id;
    v_title := v_per.name;
    -- 이 이력서로 새로 만든 인력인가: 다른 이력서가 없고, 다른 이력서에서 온 경력이 없고, 만든 날이 이 이력서를 등록한 날과 같다. 하나라도 다르면 이미 있던 인력으로 보고 연결만 해제한다.
    -- 견적의 이름만으로 먼저 등록한 인력은 이미 있던 인력이다(투입 기록이 남아 있을 수 있다)
    v_new := coalesce(v_per.name_only, '') <> 'Y' and v_per.created_at is not distinct from v_file.parsed_at
      and not exists (select 1 from public.hr_person_file x where x.person_id = v_per.person_id and x.file_id <> p_id)
      and not exists (select 1 from public.hr_person_career x where x.person_id = v_per.person_id and x.file_id is distinct from p_id);
    if v_new then
      v_persons := array[v_per.person_id]; v_t := '';
      select coalesce(array_agg(c.cand_id), '{}') into v_cands from public.hr_candidacy c join public.hr_request_line l on l.line_id = c.line_id where c.person_id = v_per.person_id and l.request_id = v_rid;
      select count(*) into v_n from public.hr_candidacy c where c.person_id = v_per.person_id and not c.cand_id = any(v_cands); if v_n > 0 then v_t := v_t || ', 다른 의뢰의 후보 ' || v_n || '건'; end if;
      select count(*) into v_n from public.hr_assignment where person_id = v_per.person_id; if v_n > 0 then v_t := v_t || ', 투입 ' || v_n || '건'; end if;
      select count(*) into v_n from public.hr_contact_log where person_id = v_per.person_id; if v_n > 0 then v_t := v_t || ', 접촉 ' || v_n || '건'; end if;
      select count(*) into v_n from public.hr_rating where person_id = v_per.person_id; if v_n > 0 then v_t := v_t || ', 평가 ' || v_n || '건'; end if;
      select (select count(*) from public.hr_person where merged_into = v_per.person_id) + (select count(*) from public.hr_person_file where match_person_id = v_per.person_id) into v_n; if v_n > 0 then v_t := v_t || ', 합친 기록 ' || v_n || '건'; end if;
      if v_t <> '' then v_block := '이 인력에 연결된 기록이 있어 등록을 취소할 수 없습니다(' || substring(v_t from 3) || '). 그 기록을 먼저 정리하거나, 이 의뢰에서는 후보만 삭제해 주세요.'; end if;
    end if;
  elsif p_kind = '투입 기록' then
    select * into v_asg from public.hr_assignment where assign_id = p_id;
    if not found then raise exception '이미 삭제된 투입 기록입니다. 다시 불러와 주세요.' using errcode = 'PT404'; end if;
    select * into v_per from public.hr_person where person_id = v_asg.person_id;
    v_title := v_per.name || coalesce(' · ' || nullif(v_asg.project_name, ''), ''); v_assigns := array[p_id];
    -- 이 기록 때문에 이름만 등록한 인력이고 다른 기록이 없으면 함께 지운다
    if public.assign_person_free(v_per.person_id, p_id) then v_persons := array[v_per.person_id]; end if;
    for f in select contact_id from public.hr_contact_log where assign_id = p_id order by contact_id loop
      v_upd := v_upd || jsonb_build_array(jsonb_build_object('t', 'hr_contact_log', 'pk', 'contact_id', 'id', f.contact_id, 'ch', jsonb_build_object('assign_id', null), 'old', jsonb_build_object('assign_id', p_id)));
    end loop;
  else raise exception '알 수 없는 삭제 대상입니다: %', coalesce(p_kind, ''); end if;

  -- 선정 · 계약 단계의 후보는 단계를 먼저 낮춘 뒤에 지운다
  select string_agg(p.name || '(' || c.stage || ')', ', ' order by c.cand_id) into v_t from public.hr_candidacy c join public.hr_person p on p.person_id = c.person_id where c.cand_id = any(v_cands) and c.stage in ('선정','계약');
  if v_t is not null and v_block = '' then v_block := '선정이나 계약 단계의 후보가 있습니다: ' || v_t || '. ⑤의 「다른 단계로 변경」에서 단계를 먼저 낮춘 뒤 삭제해 주세요.'; end if;
  select coalesce(array_agg(log_id), '{}') into v_logs from public.hr_cand_stage_log where cand_id = any(v_cands);

  -- 이력서 기록: 등록하지 않은 것은 지우고, 인력과 연결된 것은 발송 내역과의 연결만 해제한다
  if cardinality(v_orders) > 0 then
    select coalesce(array_agg(x.file_id), '{}') into v_files from public.hr_person_file x where x.order_id = any(v_orders) and x.person_id is null
      and not exists (select 1 from public.hr_person_career c where c.file_id = x.file_id) and not exists (select 1 from public.hr_candidacy c where c.resume_file_id = x.file_id and not c.cand_id = any(v_cands));
    for f in select * from public.hr_person_file x where x.order_id = any(v_orders) and not x.file_id = any(v_files) order by x.file_id loop
      v_r := case when f.person_id is null then jsonb_build_object('order_id', null, 'parse_status', '처리종료', 'parse_error', '발송 내역 삭제 (' || f.order_id || ')') else jsonb_build_object('order_id', null) end;
      v_upd := v_upd || jsonb_build_array(jsonb_build_object('t', 'hr_person_file', 'pk', 'file_id', 'id', f.file_id, 'ch', v_r, 'old', jsonb_build_object('order_id', f.order_id, 'parse_status', f.parse_status, 'parse_error', f.parse_error)));
    end loop;
    if exists (select 1 from public.hr_resume_read where file_id = any(v_files) and state = '읽는 중' and started_at > now() - interval '3 minutes') and v_block = '' then v_block := '클로드가 지금 읽는 중인 이력서가 있습니다. 읽기가 끝난 뒤 다시 눌러 주세요.'; end if;
  end if;
  if p_kind = '인력 등록' then
    v_upd := jsonb_build_array(jsonb_build_object('t', 'hr_person_file', 'pk', 'file_id', 'id', p_id,
      'ch', jsonb_build_object('person_id', null, 'parse_status', case when v_file.order_id is null then '처리종료' else '대기' end, 'parse_error', case when v_file.order_id is null then '인력 등록 취소' end, 'version_no', null, 'parsed_at', null, 'match_person_id', null),
      'old', jsonb_build_object('person_id', v_file.person_id, 'parse_status', v_file.parse_status, 'parse_error', v_file.parse_error, 'version_no', v_file.version_no, 'parsed_at', v_file.parsed_at, 'match_person_id', v_file.match_person_id)));
  end if;

  -- 지우는 순서대로 모은다
  for f in select * from (values
      (0, 'hr_assignment', 'assign_id', v_assigns), (1, 'hr_cand_stage_log', 'log_id', v_logs), (2, 'hr_candidacy', 'cand_id', v_cands), (3, 'hr_resume_read', 'file_id', v_files), (4, 'hr_person_file', 'file_id', v_files),
      (5, 'hr_person_role', 'prole_id', (select coalesce(array_agg(prole_id), '{}') from public.hr_person_role where person_id = any(v_persons))), (6, 'hr_person_skill', 'pskill_id', (select coalesce(array_agg(pskill_id), '{}') from public.hr_person_skill where person_id = any(v_persons))),
      (7, 'hr_person_cert', 'cert_id', (select coalesce(array_agg(cert_id), '{}') from public.hr_person_cert where person_id = any(v_persons))), (8, 'hr_person_career', 'career_id', (select coalesce(array_agg(career_id), '{}') from public.hr_person_career where person_id = any(v_persons))),
      (9, 'hr_person_private', 'person_id', v_persons), (10, 'hr_person', 'person_id', v_persons), (11, 'hr_search_order', 'order_id', v_orders), (12, 'hr_request_line', 'line_id', v_lines), (13, 'hr_request', 'request_id', v_reqs)
    ) as s(no, t, pk, ids) where cardinality(ids) > 0 order by no loop
    v_r := public.hr_trash_rows(f.t, f.pk, f.ids); if jsonb_array_length(v_r) > 0 then v_rows := v_rows || jsonb_build_array(jsonb_build_object('t', f.t, 'pk', f.pk, 'rows', v_r)); end if;
  end loop;

  -- 화면에 보여 줄 내용
  if cardinality(v_reqs) > 0 then v_del := v_del || jsonb_build_array(jsonb_build_object('label', '의뢰', 'n', 1, 'names', v_title)); end if;
  if cardinality(v_lines) > 0 then v_del := v_del || jsonb_build_array(jsonb_build_object('label', '요청 인력', 'n', cardinality(v_lines))); end if;
  if cardinality(v_orders) > 0 then v_del := v_del || jsonb_build_array(jsonb_build_object('label', '발송 내역', 'n', cardinality(v_orders), 'names', (select string_agg(distinct y.name, ', ') from public.hr_search_order o join public.hr_party y on y.party_id = o.party_id where o.order_id = any(v_orders)))); end if;
  if cardinality(v_assigns) > 0 then
    v_del := v_del || jsonb_build_array(jsonb_build_object('label', '투입 기록', 'n', 1, 'names', v_per.name || ' ' || coalesce(v_asg.start_date::text, v_asg.start_ym, '') || ' ~ ' || coalesce(v_asg.end_date::text, v_asg.end_ym, '')));
    if cardinality(v_persons) > 0 then v_del := v_del || jsonb_build_array(jsonb_build_object('label', '이름만 등록한 인력', 'n', 1, 'names', v_per.name)); else v_keep := v_keep || jsonb_build_array('등록된 인력 ' || v_per.name); end if;
    v_keep := v_keep || jsonb_build_array('견적과 프로젝트');
  elsif cardinality(v_persons) > 0 then v_del := v_del || jsonb_build_array(jsonb_build_object('label', '이 이력서로 새로 등록한 인력', 'n', 1, 'names', v_title),
    jsonb_build_object('label', '경력, 역할, 기술, 자격', 'n', (select count(*) from public.hr_person_career where person_id = any(v_persons)) + (select count(*) from public.hr_person_role where person_id = any(v_persons)) + (select count(*) from public.hr_person_skill where person_id = any(v_persons)) + (select count(*) from public.hr_person_cert where person_id = any(v_persons)))); end if;
  if cardinality(v_cands) > 0 then v_del := v_del || jsonb_build_array(jsonb_build_object('label', '후보와 적합 평가, 소개 문구', 'n', cardinality(v_cands), 'names', (select string_agg(p.name, ', ' order by c.cand_id) from public.hr_candidacy c join public.hr_person p on p.person_id = c.person_id where c.cand_id = any(v_cands))), jsonb_build_object('label', '단계 기록', 'n', cardinality(v_logs))); end if;
  if cardinality(v_files) > 0 then
    v_del := v_del || jsonb_build_array(jsonb_build_object('label', '등록하지 않은 이력서의 기록', 'n', cardinality(v_files), 'names', (select string_agg(coalesce(file_name, file_id), ', ' order by file_id) from public.hr_person_file where file_id = any(v_files))));
    select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(file_name, file_id), 'url', drive_url) order by file_id), '[]'::jsonb) into v_drive from public.hr_person_file where file_id = any(v_files);
    v_keep := v_keep || jsonb_build_array('구글 드라이브의 이력서 파일 ' || cardinality(v_files) || '개');
  end if;
  if p_kind = '인력 등록' then
    if v_new then v_keep := v_keep || jsonb_build_array(case when v_file.order_id is null then '이력서 파일' else '올린 이력서. 「등록하지 않음」으로 돌아가 다시 등록할 수 있습니다.' end);
      if v_file.order_id is not null then v_warn := v_warn || jsonb_build_array('다시 등록하려면 이력서를 다시 읽거나 직접 입력해야 합니다.'); end if;
    else
      v_del := v_del || jsonb_build_array(jsonb_build_object('label', '이 이력서와 인력의 연결', 'n', 1, 'names', v_title));
      select count(*) into v_n from public.hr_person_career where person_id = v_per.person_id and file_id = p_id;
      v_keep := v_keep || jsonb_build_array('이미 등록되어 있던 인력 ' || v_title); v_warn := v_warn || jsonb_build_array('이 이력서로 더해진 내용(경력 ' || v_n || '줄 등)과 후보 등록은 그대로 남습니다. 인력 화면과 ⑤에서 확인해 주세요.');
    end if;
  elsif cardinality(v_cands) > 0 then v_keep := v_keep || jsonb_build_array('등록된 인력과 그 이력서');
  elsif p_kind = '투입 기록' then if jsonb_array_length(v_upd) > 0 then v_keep := v_keep || jsonb_build_array('접촉 기록 ' || jsonb_array_length(v_upd) || '건'); end if;
  elsif jsonb_array_length(v_upd) > 0 then v_keep := v_keep || jsonb_build_array('등록된 인력과 그 이력서'); end if;
  if p_kind = '후보' then v_keep := v_keep || jsonb_build_array('발송 내역'); end if;
  -- 고객에게 이미 알린 후보(마지막 기록이 취소가 아닌 것)
  select string_agg(p.name, ', ' order by c.cand_id) into v_t from public.hr_candidacy c join public.hr_person p on p.person_id = c.person_id where c.cand_id = any(v_cands)
    and (select g.memo from public.hr_cand_stage_log g where g.cand_id = c.cand_id and (g.memo like '고객 답신: 후보 %' or g.memo like '고객 답신 기록 취소%') order by g.log_id desc limit 1) like '고객 답신: 후보 %';
  if v_t is not null then v_warn := v_warn || jsonb_build_array('고객에게 이미 알린 후보입니다: ' || v_t || '. 고객에게 따로 알려야 하는지 확인해 주세요.'); end if;
  if exists (select 1 from public.hr_search_order where order_id = any(v_orders) and (sent_dt is not null or sent_at is not null)) then v_warn := v_warn || jsonb_build_array('매입처에 이미 보낸 글은 취소되지 않습니다. 필요하면 ③에서 「종료 안내」를 먼저 보내 주세요.'); end if;

  return jsonb_build_object('kind', p_kind, 'id', p_id, 'title', v_title, 'request_id', v_rid, 'block', v_block, 'del', v_del, 'keep', v_keep, 'warn', v_warn, 'files', v_drive, 'payload', jsonb_build_object('rows', v_rows, 'upd', v_upd));
end $$;
create or replace function public.hr_trash_restore(p_trash_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t record; g jsonb; u jsonb; v_i int; v_note jsonb := '[]'; v_cur jsonb; v_set text; v_name text; v_t text; v_col text; v_con text;
begin
  perform public.hr_trash_can(); perform pg_advisory_xact_lock(hashtext('hr_trash')); perform public.hr_trash_clean();
  select * into t from public.hr_trash where trash_id = p_trash_id;
  if not found then raise exception '보관 기간이 지났거나 완전히 삭제한 내용입니다.' using errcode = 'PT404'; end if;
  if t.restored_at is not null then raise exception '이미 되살린 내용입니다.' using errcode = 'PT409'; end if;
  if t.kind = '인력 등록' then
    u := t.payload->'upd'->0;
    if not exists (select 1 from public.hr_person_file where file_id = u->>'id' and person_id is null and parse_status is not distinct from u->'ch'->>'parse_status') then raise exception '이 이력서를 그사이 다시 등록했거나 취소해서 되살릴 수 없습니다.' using errcode = 'PT422'; end if;
  end if;
  -- 같은 후보를 그사이 다시 등록했으면 겹치지 않게 막는다
  select string_agg(p.name, ', ') into v_t from jsonb_array_elements(t.payload->'rows') x cross join lateral jsonb_array_elements(x->'rows') r join public.hr_candidacy c on c.line_id = r->>'line_id' and c.person_id = r->>'person_id' and c.via_party_id is not distinct from r->>'via_party_id' join public.hr_person p on p.person_id = c.person_id where x->>'t' = 'hr_candidacy';
  if v_t is not null then raise exception '같은 후보가 이미 다시 등록되어 있습니다: %. 지금 등록된 후보를 먼저 삭제해 주세요.', v_t using errcode = 'PT422'; end if;
  if t.kind = '투입 기록' and exists (select 1 from jsonb_array_elements(t.payload->'rows') x cross join lateral jsonb_array_elements(x->'rows') r join public.hr_assignment a on a.project_id = r->>'project_id' and a.status <> '취소'
      and (a.person_id = r->>'person_id' or a.est_name = r->>'est_name') and coalesce(a.start_ym, '') <= coalesce(r->>'end_ym', '9999') and coalesce(a.end_ym, '9999') >= coalesce(r->>'start_ym', '') where x->>'t' = 'hr_assignment' and r->>'status' <> '취소') then
    raise exception '같은 사람의 투입 기록이 이미 다시 등록되어 있습니다. 지금 기록을 먼저 삭제해 주세요.' using errcode = 'PT422';
  end if;
  begin
    for v_i in reverse jsonb_array_length(t.payload->'rows') - 1 .. 0 loop
      g := t.payload->'rows'->v_i;
      execute format('insert into public.%1$I select * from jsonb_populate_recordset(null::public.%1$I, $1)', g->>'t') using g->'rows';
    end loop;
    for u in select * from jsonb_array_elements(t.payload->'upd') loop
      execute format('select to_jsonb(x) from public.%I x where x.%I = $1', u->>'t', u->>'pk') into v_cur using u->>'id';
      if v_cur is null or exists (select 1 from jsonb_each(u->'ch') k where (v_cur->k.key) is distinct from k.value) then
        v_note := v_note || jsonb_build_array(case when u->>'t' = 'hr_contact_log' then '접촉 기록 「' else '이력서 「' end || coalesce(v_cur->>'file_name', u->>'id') || '」의 연결은 그사이 바뀌어 그대로 두었습니다.'); continue;
      end if;
      select string_agg(quote_ident(k), ', ') into v_set from jsonb_object_keys(u->'ch') k;
      execute format('update public.%1$I t set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where t.%3$I = $2', u->>'t', v_set, u->>'pk') using u->'old', u->>'id';
    end loop;
  exception
    when foreign_key_violation then
      get stacked diagnostics v_col = message_text, v_con = constraint_name;
      raise exception '%', case when v_con like '%order_id%' then '이 내용이 속한 발송 내역이 삭제되어 있습니다. 발송 내역을 먼저 되살려 주세요.' when v_con like '%request_id%' or v_con like '%line_id%' then '이 내용이 속한 의뢰나 요청 인력이 삭제되어 있습니다. 의뢰를 먼저 되살려 주세요.'
        when v_con like '%party_id%' then '이 내용에 적힌 거래처가 삭제되어 되살릴 수 없습니다.'
        when t.kind = '투입 기록' then '이 투입의 인력이 삭제되어 되살릴 수 없습니다. 투입 인력 화면에서 다시 기록해 주세요.' when v_con like '%person_id%' then '이 후보의 인력 등록이 취소되어 있습니다. 인력 등록을 먼저 되살려 주세요.' else '연결된 자료가 삭제되어 되살릴 수 없습니다. 연결된 자료를 먼저 되살려 주세요. (' || v_col || ')' end using errcode = 'PT422';
    when unique_violation then raise exception '같은 번호의 자료가 이미 있어 되살릴 수 없습니다.' using errcode = 'PT422';
  end;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  update public.hr_trash set payload = null, restored_at = now(), restored_name = v_name where trash_id = p_trash_id;
  return jsonb_build_object('kind', t.kind, 'title', t.title, 'request_id', t.request_id, 'notes', v_note);
end $$;

-- 5. 실행 권한 ---------------------------------------------------------------
revoke all on function public.assign_person_free(text, text), public.hr_assign_dates(), public.hr_trash_plan(text, text) from public, anon, authenticated;
revoke all on function public.assign_can_save(), public.assign_norm(text), public.assign_board(text[]), public.assign_persons(text[], text), public.assign_save(jsonb), public.hr_trash_restore(bigint) from public, anon;
grant execute on function public.assign_can_save(), public.assign_norm(text), public.assign_board(text[]), public.assign_persons(text[], text), public.assign_save(jsonb), public.hr_trash_restore(bigint) to authenticated, service_role;

-- 화면의 호출 목록을 바로 갱신한다.
notify pgrst, 'reload schema';

-- 확인: 세 줄이 4 · 3 · 1 이면 정상(새 칸 4개, 투입 인력 함수 3개, 삭제 보관함의 투입 기록).
select '새 칸' as 확인, count(*) as 건수 from information_schema.columns where table_schema = 'public' and (table_name, column_name) in (('hr_assignment','est_name'), ('hr_assignment','start_date'), ('hr_assignment','end_date'), ('hr_person','name_only'))
union all select '투입 인력 함수', count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('assign_board','assign_persons','assign_save')
union all select '삭제 보관함의 투입 기록', count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'hr_trash_plan' and p.prosrc like '%투입 기록%';
