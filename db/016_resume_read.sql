-- HFC 경영관리 DB 016 — 이력서 자동 읽기: 읽은 결과의 임시 보관, 클로드 이용량과 한도, 동의 확인일, 임시 이름 (인력의뢰 빠른 처리 설계안 v0.3 §5.5 Phase C-1, 승인 2027-01-02, v5.5.0)
-- 변경 문서: db-physical-change-019 / 실행 위치: Supabase SQL Editor(운영 프로젝트 hfc-prod). 여러 번 실행해도 같은 결과가 된다.
-- 실행 순서: db/015 뒤, 서버 기능 resume-read 와 v5.5.0 화면 배포 전. 새 칸과 새 표는 이전 화면(v5.4.0)의 조회와 저장에 영향을 주지 않는다.
-- 내용: 칸 추가 2개, 새 표 2개, 함수 4개(이용 시작 · 이용 끝 · 이용 현황 · 결과 정리).
-- 원칙: ① 읽은 결과와 가린 글은 등록하거나 올리기를 취소하면 지운다(표의 변경 직후 검사가 한다). 30일이 지난 것도 지운다.
--       ② 읽은 결과와 이용량은 서버 기능만 기록한다. 화면은 조회만 한다. ③ 이용 한도는 시작할 때 한 번에 하나씩 확인한다(동시에 눌러도 한도를 넘지 않는다).
-- 되돌리기 SQL 은 변경 문서 019 에 있다.

-- 1. 칸 추가 --------------------------------------------------------------
alter table public.hr_person add column if not exists name_temp text;              -- 임시 이름 여부(Y 이면 이름 확인 필요)
alter table public.hr_person drop constraint if exists hr_person_name_temp_check;
alter table public.hr_person add constraint hr_person_name_temp_check check (name_temp in ('Y','N'));
alter table public.hr_person_file add column if not exists consent_at date;        -- 후보자 동의(고객 제공 · 국외 처리)를 확인한 날

-- 2. 읽은 결과 임시 보관 ------------------------------------------------------
-- src_text 는 주민등록번호 · 전화 · 메일을 가린 글이다. 백업 대상에 넣지 않는다(등록 전의 임시 자료이며, 없어지면 다시 읽는다).
create table if not exists public.hr_resume_read(
  file_id text primary key references public.hr_person_file(file_id) on delete cascade,
  state text not null check (state in ('읽는 중','확인 대기','읽기 실패')),
  src_text text not null,
  src_kind text,
  birth_date date,
  result jsonb,
  error text,
  model text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  by_name text
);
alter table public.hr_resume_read enable row level security;
drop policy if exists hr_resume_read_sel on public.hr_resume_read;
create policy hr_resume_read_sel on public.hr_resume_read for select to authenticated using (public.app_can('G-HR','E'));
revoke all on public.hr_resume_read from anon, authenticated;
grant select on public.hr_resume_read to authenticated;
grant all on public.hr_resume_read to service_role;

-- 등록(인력과 연결)하거나 올리기를 취소하면 읽은 결과를 지운다
create or replace function public.hr_resume_read_clear() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.person_id is not null or new.parse_status = '처리종료' then
    delete from public.hr_resume_read where file_id = new.file_id;
  end if;
  return null;
end $$;
revoke all on function public.hr_resume_read_clear() from public, anon, authenticated;
drop trigger if exists hr_resume_read_clear on public.hr_person_file;
create trigger hr_resume_read_clear after update of person_id, parse_status on public.hr_person_file for each row execute function public.hr_resume_read_clear();

-- 3. 클로드 이용량 ----------------------------------------------------------
create table if not exists public.hr_ai_usage(
  usage_id bigint primary key,
  used_at timestamptz not null default now(),
  user_id uuid,
  user_name text,
  kind text not null,
  file_id text,
  model text,
  state text not null check (state in ('진행','성공','실패')),
  parts int,
  in_tokens int,
  out_tokens int,
  cost_usd numeric(12,6) not null default 0,
  secs int,
  error text
);
create index if not exists hr_ai_usage_at on public.hr_ai_usage(used_at);
alter table public.hr_ai_usage enable row level security;
drop policy if exists hr_ai_usage_sel on public.hr_ai_usage;
create policy hr_ai_usage_sel on public.hr_ai_usage for select to authenticated using (public.app_can('G-HR','V'));
revoke all on public.hr_ai_usage from anon, authenticated;
grant select on public.hr_ai_usage to authenticated;
grant all on public.hr_ai_usage to service_role;

-- 이용 현황: 오늘의 횟수와 이번 달 금액(한국 시간). 진행 중인 호출은 금액을 모르므로 0.5달러로 본다(10분이 지난 것은 끊긴 것으로 보고 세지 않는다).
create or replace function public.ai_use_now() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'day', count(*) filter (where (used_at at time zone 'Asia/Seoul')::date = (now() at time zone 'Asia/Seoul')::date),
    'month_usd', coalesce(sum(case when state = '진행' then case when used_at > now() - interval '10 minutes' then 0.5 else 0 end else cost_usd end), 0),
    'month_cnt', count(*) filter (where state = '성공'))
  from public.hr_ai_usage
  where used_at >= (date_trunc('month', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')
$$;
-- 이용 시작: 한도를 확인하고 한 줄을 남긴다. 한도를 넘으면 거절한다. 반환: 이용 번호
create or replace function public.ai_use_begin(p_user uuid, p_name text, p_kind text, p_file text, p_model text, p_day int, p_month numeric) returns bigint
language plpgsql security definer set search_path = public as $$
declare u jsonb; v_id bigint;
begin
  perform pg_advisory_xact_lock(hashtext('hr_ai_usage'));
  delete from public.hr_resume_read where started_at < now() - interval '30 days';
  if coalesce(p_file, '') <> '' and exists (select 1 from public.hr_ai_usage where file_id = p_file and state = '진행' and used_at > now() - interval '3 minutes') then
    raise exception '이 이력서는 지금 읽는 중입니다. 잠시 뒤 새로고침해 주세요.' using errcode = 'PT409';
  end if;
  u := public.ai_use_now();
  if (u->>'day')::int >= p_day then raise exception '오늘의 읽기 한도(%회)에 도달했습니다. 내일 다시 읽거나 관리자에게 한도를 늘려 달라고 요청해 주세요.', p_day using errcode = 'PT429'; end if;
  if (u->>'month_usd')::numeric >= p_month then raise exception '이번 달 이용 한도(%달러)에 도달했습니다. 다음 달에 읽거나 관리자에게 한도를 늘려 달라고 요청해 주세요.', p_month using errcode = 'PT429'; end if;
  select coalesce(max(usage_id), 0) + 1 into v_id from public.hr_ai_usage;   -- 위에서 한 번에 하나씩만 실행하게 잠갔다. 백업에서 복원한 뒤에도 번호가 이어진다
  insert into public.hr_ai_usage(usage_id, user_id, user_name, kind, file_id, model, state) values (v_id, p_user, p_name, p_kind, nullif(p_file, ''), p_model, '진행');
  return v_id;
end $$;
-- 이용 끝: 결과와 이용량을 적는다
create or replace function public.ai_use_end(p_id bigint, p_state text, p_parts int, p_in int, p_out int, p_cost numeric, p_secs int, p_error text) returns void
language sql security definer set search_path = public as $$
  update public.hr_ai_usage set state = p_state, parts = p_parts, in_tokens = p_in, out_tokens = p_out, cost_usd = coalesce(p_cost, 0), secs = p_secs, error = nullif(left(coalesce(p_error, ''), 300), '') where usage_id = p_id
$$;
revoke all on function public.ai_use_now(), public.ai_use_begin(uuid, text, text, text, text, int, numeric), public.ai_use_end(bigint, text, int, int, int, numeric, int, text) from public, anon, authenticated;
grant execute on function public.ai_use_now(), public.ai_use_begin(uuid, text, text, text, text, int, numeric), public.ai_use_end(bigint, text, int, int, int, numeric, int, text) to service_role;

-- 4. 백업 대상: 이용량만 넣는다(읽은 결과는 임시 자료) ----------------------------------
insert into public.app_backup_table(table_name, sort) values ('hr_ai_usage', 380)
  on conflict (table_name) do update set sort = excluded.sort;

-- 화면의 호출 목록을 바로 갱신한다.
notify pgrst, 'reload schema';

-- 5. 확인 ---------------------------------------------------------------
-- 결과가 2 · 2 · 47 이면 정상(새 칸 2개, 새 표 2개, 백업 대상 표 47개).
select (select count(*) from information_schema.columns where table_schema = 'public' and (table_name, column_name) in (('hr_person','name_temp'), ('hr_person_file','consent_at'))) as "새 칸",
       (select count(*) from pg_tables where schemaname = 'public' and tablename in ('hr_resume_read','hr_ai_usage')) as "새 표",
       (select count(*) from public.app_backup_table) as "백업 대상 표";
