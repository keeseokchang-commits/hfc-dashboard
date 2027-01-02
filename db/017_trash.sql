-- HFC 경영관리 DB 017 — 삭제와 되돌리기: 삭제 보관함 1개와 함수 (인력의뢰 빠른 처리 설계안 v0.4 §5.6, 승인 2027-01-02, v5.6.0)
-- 변경 문서: db-physical-change-020 / 실행 위치: Supabase SQL Editor(운영 프로젝트 hfc-prod). 여러 번 실행해도 같은 결과가 된다.
-- 실행 순서: db/016 뒤, v5.6.0 화면 배포 전. 이전 화면(v5.5.0)의 조회와 저장에 영향을 주지 않는다.
-- 내용: 새 표 1개(hr_trash), 화면용 함수 5개(미리보기 · 삭제 · 목록 · 되살리기 · 완전 삭제), 내부 함수 5개, 번호 발급 함수 1개 교체(보관함에 있는 번호를 다시 쓰지 않게). 기존 표의 칸과 자료는 바꾸지 않는다.
-- 원칙: ① 삭제할 내용은 미리보기와 삭제가 같은 함수로 정한다. 본 뒤에 달라졌으면 지우지 않고 다시 보게 한다.
--       ② 지운 행은 모두 보관함에 그대로 옮기고, 전부 성공하거나 전부 취소된다. ③ 30일이 지나면 완전히 지운다(매일 한 번, 그리고 보관함을 이용할 때마다).
--       ④ 등록된 인력과 그 이력서는 남긴다. 드라이브의 파일과 클로드 이용 기록은 건드리지 않는다. ⑤ 보관함은 표로 직접 읽을 수 없고 함수로만 이용한다.
-- db/008 을 다시 실행했다면 이 파일도 다시 실행한다(번호 발급 함수가 이전 내용으로 돌아간다).
-- 되돌리기 SQL 은 변경 문서 020 에 있다.

-- 1. 삭제 보관함 -----------------------------------------------------------
create table if not exists public.hr_trash(
  trash_id bigint primary key,
  kind text not null check (kind in ('후보','발송 내역','의뢰','인력 등록')),
  ref_id text not null,
  request_id text,
  title text not null,
  info jsonb not null,             -- 화면에 보여 주는 내용: 함께 지운 것, 남은 것, 드라이브 파일
  payload jsonb,                   -- 지운 행과 바꾼 값(되살리면 비운다)
  deleted_at timestamptz not null default now(),
  deleted_by uuid,
  deleted_name text,
  restored_at timestamptz,
  restored_name text
);
create index if not exists hr_trash_at on public.hr_trash(deleted_at);
alter table public.hr_trash enable row level security;
revoke all on public.hr_trash from anon, authenticated;
grant all on public.hr_trash to service_role;

-- 2. 내부 함수 -------------------------------------------------------------
create or replace function public.hr_trash_can() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.app_can('G-HR','E') then raise exception '인력 화면의 수정 권한이 없습니다.' using errcode = 'PT403'; end if;
  if coalesce((select setting_value from public.app_setting where setting_key = 'hr_source'), 'sheet') <> 'db' then raise exception '인력 데이터 전환이 확정되지 않았습니다.'; end if;
end $$;
create or replace function public.hr_trash_clean() returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  delete from public.hr_trash where deleted_at < now() - interval '30 days';
  get diagnostics v_n = row_count; return v_n;
end $$;
-- 지울 행을 통째로 모은다(번호 순서)
create or replace function public.hr_trash_rows(p_tbl text, p_pk text, p_ids text[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  execute format('select coalesce(jsonb_agg(to_jsonb(t) order by t.%2$I), ''[]''::jsonb) from public.%1$I t where t.%2$I = any($1)', p_tbl, p_pk) into v using p_ids;
  return v;
end $$;
-- 보관함에 있는 가장 큰 번호(번호 발급이 함께 본다)
create or replace function public.hr_trash_max(p_tbl text, p_col text, p_head text) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(max(substring(r.v->>p_col from length(p_head) + 1)::bigint), 0)
  from public.hr_trash t
  cross join lateral jsonb_array_elements(coalesce(t.payload->'rows', '[]'::jsonb)) g
  cross join lateral jsonb_array_elements(g->'rows') r(v)
  where g->>'t' = p_tbl and left(r.v->>p_col, length(p_head)) = p_head and substring(r.v->>p_col from length(p_head) + 1) ~ '^[0-9]+$'
$$;

-- 무엇을 지우고 무엇을 남길지 정한다. 바꾸는 것은 없다.
-- 반환: {kind, id, title, request_id, block(지울 수 없는 사유), del:[{label, n, names}], keep:[글], warn:[글], files:[{name, url}], payload:{rows:[{t, pk, rows}], upd:[{t, pk, id, old, ch}]}}
-- rows 는 지우는 순서(딸린 것 먼저). 되살릴 때는 반대 순서로 넣는다. upd 는 지우기 전에 바꾸는 값이다.
create or replace function public.hr_trash_plan(p_kind text, p_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_req record; v_ord record; v_cand record; v_file record; v_per record;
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
    v_new := v_per.created_at is not distinct from v_file.parsed_at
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
      (1, 'hr_cand_stage_log', 'log_id', v_logs), (2, 'hr_candidacy', 'cand_id', v_cands), (3, 'hr_resume_read', 'file_id', v_files), (4, 'hr_person_file', 'file_id', v_files),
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
  if cardinality(v_persons) > 0 then v_del := v_del || jsonb_build_array(jsonb_build_object('label', '이 이력서로 새로 등록한 인력', 'n', 1, 'names', v_title),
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
  elsif jsonb_array_length(v_upd) > 0 then v_keep := v_keep || jsonb_build_array('등록된 인력과 그 이력서'); end if;
  if p_kind = '후보' then v_keep := v_keep || jsonb_build_array('발송 내역'); end if;
  -- 고객에게 이미 알린 후보(마지막 기록이 취소가 아닌 것)
  select string_agg(p.name, ', ' order by c.cand_id) into v_t from public.hr_candidacy c join public.hr_person p on p.person_id = c.person_id where c.cand_id = any(v_cands)
    and (select g.memo from public.hr_cand_stage_log g where g.cand_id = c.cand_id and (g.memo like '고객 답신: 후보 %' or g.memo like '고객 답신 기록 취소%') order by g.log_id desc limit 1) like '고객 답신: 후보 %';
  if v_t is not null then v_warn := v_warn || jsonb_build_array('고객에게 이미 알린 후보입니다: ' || v_t || '. 고객에게 따로 알려야 하는지 확인해 주세요.'); end if;
  if exists (select 1 from public.hr_search_order where order_id = any(v_orders) and (sent_dt is not null or sent_at is not null)) then v_warn := v_warn || jsonb_build_array('매입처에 이미 보낸 글은 취소되지 않습니다. 필요하면 ③에서 「종료 안내」를 먼저 보내 주세요.'); end if;

  return jsonb_build_object('kind', p_kind, 'id', p_id, 'title', v_title, 'request_id', v_rid, 'block', v_block, 'del', v_del, 'keep', v_keep, 'warn', v_warn, 'files', v_drive, 'payload', jsonb_build_object('rows', v_rows, 'upd', v_upd));
end $$;
revoke all on function public.hr_trash_can(), public.hr_trash_clean(), public.hr_trash_rows(text, text, text[]), public.hr_trash_plan(text, text), public.hr_trash_max(text, text, text) from public, anon, authenticated;
grant execute on function public.hr_trash_max(text, text, text) to authenticated, service_role;   -- 번호 발급이 호출한 사용자의 권한으로 부른다(가장 큰 번호만 돌려준다)

-- 3. 화면용 함수 -----------------------------------------------------------
-- 미리보기: 지울 것 · 남는 것 · 알릴 것. seen 은 지금 본 내용의 표시이며 삭제할 때 그대로 돌려받는다.
create or replace function public.hr_trash_preview(p_kind text, p_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.hr_trash_can(); v := public.hr_trash_plan(p_kind, p_id);
  return (v - 'payload') || jsonb_build_object('seen', md5((v->'payload')::text));
end $$;
create or replace function public.hr_trash_delete(p_kind text, p_id text, p_seen text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb; g jsonb; u jsonb; v_id bigint; v_n int; v_ids text[]; v_set text; v_name text; v_al jsonb;
begin
  perform public.hr_trash_can(); perform pg_advisory_xact_lock(hashtext('hr_trash')); perform public.hr_trash_clean();
  v := public.hr_trash_plan(p_kind, p_id);
  if v->>'block' <> '' then raise exception '%', v->>'block' using errcode = 'PT422'; end if;
  if md5((v->'payload')::text) <> coalesce(p_seen, '') then raise exception '확인하는 사이에 내용이 바뀌었습니다. 다시 확인해 주세요.' using errcode = 'PT409'; end if;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  -- 고객에게 알린 기호(후보 A 등). 보관하는 동안 다음 답신에서 다른 후보에게 같은 기호를 쓰지 않게 남긴다
  select coalesce(jsonb_agg(distinct substring(r->>'memo' from '^고객 답신: 후보 ([A-Z]{1,2})')), '[]'::jsonb) into v_al from jsonb_array_elements(v->'payload'->'rows') x, jsonb_array_elements(x->'rows') r where x->>'t' = 'hr_cand_stage_log' and r->>'memo' ~ '^고객 답신: 후보 [A-Z]';
  select coalesce(max(trash_id), 0) + 1 into v_id from public.hr_trash;
  insert into public.hr_trash(trash_id, kind, ref_id, request_id, title, info, payload, deleted_by, deleted_name)
  values (v_id, p_kind, p_id, v->>'request_id', v->>'title', jsonb_build_object('del', v->'del', 'keep', v->'keep', 'files', v->'files', 'aliases', v_al), v->'payload', auth.uid(), v_name);
  begin
    for u in select * from jsonb_array_elements(v->'payload'->'upd') loop
      select string_agg(quote_ident(k), ', ') into v_set from jsonb_object_keys(u->'ch') k;
      execute format('update public.%1$I t set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where t.%3$I = $2', u->>'t', v_set, u->>'pk') using u->'ch', u->>'id';
    end loop;
    for g in select * from jsonb_array_elements(v->'payload'->'rows') loop
      select array_agg(r->>(g->>'pk')) into v_ids from jsonb_array_elements(g->'rows') r;
      execute format('delete from public.%1$I where %2$I = any($1)', g->>'t', g->>'pk') using v_ids;
      get diagnostics v_n = row_count;
      if v_n <> cardinality(v_ids) then raise exception '확인하는 사이에 내용이 바뀌었습니다. 다시 확인해 주세요.' using errcode = 'PT409'; end if;
    end loop;
  exception when foreign_key_violation then raise exception '확인하는 사이에 연결된 내용이 추가되었습니다. 다시 확인해 주세요.' using errcode = 'PT409';
  end;
  return jsonb_build_object('trash_id', v_id, 'kind', p_kind, 'title', v->>'title', 'files', v->'files');
end $$;
create or replace function public.hr_trash_list(p_request_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.hr_trash_can(); perform public.hr_trash_clean();
  return coalesce((select jsonb_agg(jsonb_build_object('trash_id', t.trash_id, 'kind', t.kind, 'title', t.title, 'request_id', t.request_id,
      'alias', coalesce(r.alias, (select x->>'alias' from public.hr_trash t2 cross join lateral jsonb_array_elements(t2.payload->'rows') g cross join lateral jsonb_array_elements(g->'rows') x where g->>'t' = 'hr_request' and x->>'request_id' = t.request_id limit 1)),
      'info', t.info, 'deleted_at', to_char(t.deleted_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI'), 'deleted_name', t.deleted_name, 'until', to_char((t.deleted_at + interval '30 days') at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
      'restored_at', to_char(t.restored_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI'), 'restored_name', t.restored_name) order by t.trash_id desc)
    from public.hr_trash t left join public.hr_request r on r.request_id = t.request_id where coalesce(p_request_id, '') = '' or t.request_id = p_request_id), '[]'::jsonb);
end $$;
-- 되살리기: 지운 행을 반대 순서로 넣고, 바꾼 값을 돌려놓는다. 그사이 바뀐 연결은 덮어쓰지 않고 알린다.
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
  begin
    for v_i in reverse jsonb_array_length(t.payload->'rows') - 1 .. 0 loop
      g := t.payload->'rows'->v_i;
      execute format('insert into public.%1$I select * from jsonb_populate_recordset(null::public.%1$I, $1)', g->>'t') using g->'rows';
    end loop;
    for u in select * from jsonb_array_elements(t.payload->'upd') loop
      execute format('select to_jsonb(x) from public.%I x where x.%I = $1', u->>'t', u->>'pk') into v_cur using u->>'id';
      if v_cur is null or exists (select 1 from jsonb_each(u->'ch') k where (v_cur->k.key) is distinct from k.value) then
        v_note := v_note || jsonb_build_array('이력서 「' || coalesce(v_cur->>'file_name', u->>'id') || '」의 연결은 그사이 바뀌어 그대로 두었습니다.'); continue;
      end if;
      select string_agg(quote_ident(k), ', ') into v_set from jsonb_object_keys(u->'ch') k;
      execute format('update public.%1$I t set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where t.%3$I = $2', u->>'t', v_set, u->>'pk') using u->'old', u->>'id';
    end loop;
  exception
    when foreign_key_violation then
      get stacked diagnostics v_col = message_text, v_con = constraint_name;
      raise exception '%', case when v_con like '%order_id%' then '이 내용이 속한 발송 내역이 삭제되어 있습니다. 발송 내역을 먼저 되살려 주세요.' when v_con like '%request_id%' or v_con like '%line_id%' then '이 내용이 속한 의뢰나 요청 인력이 삭제되어 있습니다. 의뢰를 먼저 되살려 주세요.'
        when v_con like '%party_id%' then '이 내용에 적힌 거래처가 삭제되어 되살릴 수 없습니다.'
        when v_con like '%person_id%' then '이 후보의 인력 등록이 취소되어 있습니다. 인력 등록을 먼저 되살려 주세요.' else '연결된 자료가 삭제되어 되살릴 수 없습니다. 연결된 자료를 먼저 되살려 주세요. (' || v_col || ')' end using errcode = 'PT422';
    when unique_violation then raise exception '같은 번호의 자료가 이미 있어 되살릴 수 없습니다.' using errcode = 'PT422';
  end;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  update public.hr_trash set payload = null, restored_at = now(), restored_name = v_name where trash_id = p_trash_id;
  return jsonb_build_object('kind', t.kind, 'title', t.title, 'request_id', t.request_id, 'notes', v_note);
end $$;
-- 완전 삭제(관리자): 후보자가 정보 삭제를 요청했을 때 30일을 기다리지 않고 지운다
create or replace function public.hr_trash_purge(p_trash_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.' using errcode = 'PT403'; end if;
  delete from public.hr_trash where trash_id = p_trash_id;
  if not found then raise exception '이미 완전히 삭제한 내용입니다.' using errcode = 'PT404'; end if;
end $$;
revoke all on function public.hr_trash_preview(text, text), public.hr_trash_delete(text, text, text), public.hr_trash_list(text), public.hr_trash_restore(bigint), public.hr_trash_purge(bigint) from public, anon;
grant execute on function public.hr_trash_preview(text, text), public.hr_trash_delete(text, text, text), public.hr_trash_list(text), public.hr_trash_restore(bigint), public.hr_trash_purge(bigint) to authenticated, service_role;

-- 4. 번호 발급: 보관함에 있는 번호를 건너뛴다(db/008 의 함수에서 v_max 를 구하는 곳만 바꿈) ------------------
create or replace function public.hr_next_ids(p_key text, p_count int, p_year text default null) returns text[]
language plpgsql security invoker set search_path = public as $$
declare s record; v_head text; v_max bigint; v_out text[] := '{}'; i int;
begin
  select * into s from public.hr_id_spec(p_key);
  if s.tbl is null then raise exception '번호를 발급하지 않는 표입니다: %', p_key; end if;
  if p_count is null or p_count < 1 then return v_out; end if;
  perform pg_advisory_xact_lock(hashtext('hr_no:' || p_key));
  v_head := s.prefix || case when s.yearly then coalesce(nullif(p_year, ''), to_char(now() at time zone 'Asia/Seoul', 'YYYY')) || '-' else '' end;
  execute format('select coalesce(max(substring(%1$I from %2$L)::bigint), 0) from public.%3$I where left(%1$I, %4$s) = %5$L and substring(%1$I from %4$s + 1) ~ %6$L',
    s.idcol, '([0-9]+)$', s.tbl, length(v_head), v_head, '^[0-9]+$') into v_max;
  v_max := greatest(v_max, public.hr_trash_max(s.tbl, s.idcol, v_head));
  for i in 1..p_count loop v_out := v_out || (v_head || lpad((v_max + i)::text, greatest(s.digits, length((v_max + i)::text)), '0')); end loop;
  return v_out;
end $$;

-- 5. 30일이 지난 내용 정리 예약: 매일 18:50(UTC) = 한국시간 03:50. 예약 기능(pg_cron)이 없으면 건너뛴다(보관함을 이용할 때마다 정리한다)
do $do$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.unschedule(jobid) from cron.job where jobname = 'hfc-trash-clean'$q$;
    execute $q$select cron.schedule('hfc-trash-clean', '50 18 * * *', 'select public.hr_trash_clean()')$q$;
  end if;
end $do$;

-- 화면의 호출 목록을 바로 갱신한다.
notify pgrst, 'reload schema';

-- 6. 확인: 1 · 10 · 47 이면 정상(새 표 1개, 새 함수 10개, 백업 대상 표는 그대로 47개 — 보관함은 백업하지 않는다)
select (select count(*) from pg_tables where schemaname = 'public' and tablename = 'hr_trash') as "새 표",
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'hr\_trash%') as "새 함수",
       (select count(*) from public.app_backup_table) as "백업 대상 표";
