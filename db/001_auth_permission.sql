-- HFC 경영관리 DB 001 — 역할·권한·사용자·관리 기록·설정 (Phase 1 설계서 auth-permission-phase1-design v0.1 §4, 승인 2026-12-28)
-- 변경 문서: db-physical-change-008 / 실행 위치: Supabase SQL Editor(운영 프로젝트). 여러 번 실행해도 같은 결과가 되도록 작성했다.
-- 원칙: ① 모든 표에 행 단위 접근 규칙(RLS) 적용, 로그인하지 않은 호출(anon)에는 어떤 권한도 주지 않는다.
--       ② app_user 변경은 서버 기능(user-admin, service_role)만 한다. ③ 관리 기록은 추가만 가능하다.

-- 1. 표 ---------------------------------------------------------------
create table if not exists public.app_role(
  role_code text primary key,
  role_name text not null,
  is_system boolean not null default false,
  is_active boolean not null default true,
  sort int not null default 0
);
create table if not exists public.app_screen_group(
  group_code text primary key,
  group_name text not null,
  is_fixed boolean not null default false,
  sort int not null default 0
);
create table if not exists public.app_screen(
  screen_code text primary key,
  screen_name text not null,
  group_code text not null references public.app_screen_group(group_code),
  data_source text not null default 'sheet' check (data_source in ('sheet','db'))
);
create table if not exists public.app_role_perm(
  role_code text not null references public.app_role(role_code),
  group_code text not null references public.app_screen_group(group_code),
  perm_level text not null check (perm_level in ('N','V','E')),
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  primary key (role_code, group_code)
);
create table if not exists public.app_user(
  user_id uuid primary key references auth.users(id),
  login_id text not null unique check (login_id ~ '^[a-z][a-z0-9]{3,19}$'),
  user_name text not null,
  role_code text not null references public.app_role(role_code),
  is_active boolean not null default true,
  must_change_pw boolean not null default true,
  memo text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deactivated_at timestamptz
);
create table if not exists public.app_audit_log(
  log_id bigint generated always as identity primary key,
  logged_at timestamptz not null default now(),
  actor_id text not null default '',
  actor_name text not null default '',
  action text not null,
  target text not null default '',
  before_value text not null default '',
  after_value text not null default ''
);
create table if not exists public.app_setting(
  setting_key text primary key,
  setting_value text not null default '',
  updated_at timestamptz not null default now()
);

-- 2. 판정 함수 ---------------------------------------------------------
-- 현재 사용자의 역할. 사용 중지 계정과 비밀번호 변경 전 계정은 역할 없음(null)으로 판정한다.
create or replace function public.app_my_role() returns text
language sql stable security definer set search_path = public as $$
  select role_code from public.app_user where user_id = auth.uid() and is_active and not must_change_pw
$$;
create or replace function public.app_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.app_my_role() = 'ADMIN', false)
$$;
-- 화면 묶음에 대한 보기('V')/수정('E') 가능 여부. Phase 2 이후 업무 표의 접근 규칙이 이 함수를 사용한다.
create or replace function public.app_can(p_group text, p_need text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.app_my_role() is null then false
    when public.app_my_role() = 'ADMIN' then true
    else coalesce((select case when p_need = 'E' then perm_level = 'E' else perm_level in ('V','E') end
                   from public.app_role_perm where role_code = public.app_my_role() and group_code = p_group), false)
  end
$$;

-- 로그인 세션 종료(비밀번호 초기화·사용 중지 때 서버 기능이 호출). 서버용 계정만 실행할 수 있다.
create or replace function public.app_end_sessions(p_uid uuid) returns void
language sql security definer set search_path = public as $$
  delete from auth.sessions where user_id = p_uid
$$;

-- 3. 권한 변경 기록(자동) ----------------------------------------------
create or replace function public.app_role_perm_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if new.perm_level is distinct from old.perm_level then
    select user_name into v_name from public.app_user where user_id = auth.uid();
    new.updated_at := now();
    new.updated_by := coalesce(v_name, '시스템');
    insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
    values (coalesce(auth.uid()::text, ''), coalesce(v_name, '시스템'), '권한 변경', new.role_code || ' · ' || new.group_code, old.perm_level, new.perm_level);
  end if;
  return new;
end $$;
drop trigger if exists trg_app_role_perm_audit on public.app_role_perm;
create trigger trg_app_role_perm_audit before update on public.app_role_perm
for each row execute function public.app_role_perm_audit();

-- 4. 접근 규칙 ---------------------------------------------------------
alter table public.app_role enable row level security;
alter table public.app_screen_group enable row level security;
alter table public.app_screen enable row level security;
alter table public.app_role_perm enable row level security;
alter table public.app_user enable row level security;
alter table public.app_audit_log enable row level security;
alter table public.app_setting enable row level security;

drop policy if exists app_role_sel on public.app_role;
create policy app_role_sel on public.app_role for select to authenticated using (public.app_my_role() is not null);
drop policy if exists app_role_upd on public.app_role;
create policy app_role_upd on public.app_role for update to authenticated using (public.app_is_admin()) with check (public.app_is_admin());

drop policy if exists app_screen_group_sel on public.app_screen_group;
create policy app_screen_group_sel on public.app_screen_group for select to authenticated using (public.app_my_role() is not null);
drop policy if exists app_screen_sel on public.app_screen;
create policy app_screen_sel on public.app_screen for select to authenticated using (public.app_my_role() is not null);

drop policy if exists app_role_perm_sel on public.app_role_perm;
create policy app_role_perm_sel on public.app_role_perm for select to authenticated using (public.app_my_role() is not null);
-- 관리자 역할과 고정 묶음(공통·관리)의 권한은 변경할 수 없다(BR-PM-02·03).
drop policy if exists app_role_perm_upd on public.app_role_perm;
create policy app_role_perm_upd on public.app_role_perm for update to authenticated
  using (public.app_is_admin() and role_code <> 'ADMIN'
         and not exists (select 1 from public.app_screen_group g where g.group_code = app_role_perm.group_code and g.is_fixed))
  with check (public.app_is_admin() and role_code <> 'ADMIN');

-- 본인 행은 사용 중지·비밀번호 변경 전이어도 조회할 수 있다(로그인 화면이 사유를 안내하기 위함). 관리자는 전체 조회.
drop policy if exists app_user_sel on public.app_user;
create policy app_user_sel on public.app_user for select to authenticated using (user_id = auth.uid() or public.app_is_admin());

drop policy if exists app_audit_log_sel on public.app_audit_log;
create policy app_audit_log_sel on public.app_audit_log for select to authenticated using (public.app_is_admin());

drop policy if exists app_setting_sel on public.app_setting;
create policy app_setting_sel on public.app_setting for select to authenticated using (public.app_my_role() is not null);
drop policy if exists app_setting_upd on public.app_setting;
create policy app_setting_upd on public.app_setting for update to authenticated using (public.app_is_admin()) with check (public.app_is_admin());

-- 5. 권한 부여(새 표 자동 권한이 꺼진 설정 기준, Phase 0 확인 사항) ------
revoke all on public.app_role, public.app_screen_group, public.app_screen, public.app_role_perm, public.app_user, public.app_audit_log, public.app_setting from anon, authenticated;
grant select on public.app_role, public.app_screen_group, public.app_screen, public.app_role_perm, public.app_user, public.app_audit_log, public.app_setting to authenticated;
grant update (role_name) on public.app_role to authenticated;
grant update (perm_level) on public.app_role_perm to authenticated;
grant update (setting_value, updated_at) on public.app_setting to authenticated;
grant all on public.app_role, public.app_screen_group, public.app_screen, public.app_role_perm, public.app_user, public.app_audit_log, public.app_setting to service_role;
revoke all on function public.app_my_role(), public.app_is_admin(), public.app_can(text, text) from public, anon;
grant execute on function public.app_my_role(), public.app_is_admin(), public.app_can(text, text) to authenticated, service_role;
revoke all on function public.app_end_sessions(uuid) from public, anon, authenticated;
grant execute on function public.app_end_sessions(uuid) to service_role;

-- 6. 초기 데이터 -------------------------------------------------------
insert into public.app_role(role_code, role_name, is_system, sort) values
  ('ADMIN','관리자',true,1), ('SALES','영업',false,2), ('HR','인사',false,3), ('MGMT','경영지원',false,4)
on conflict (role_code) do nothing;

insert into public.app_screen_group(group_code, group_name, is_fixed, sort) values
  ('G-COMMON','공통',true,1), ('G-SALES','영업',false,2), ('G-HR','인력',false,3),
  ('G-FIN','자금',false,4), ('G-DASH','대시보드',false,5), ('G-ADMIN','관리',true,6)
on conflict (group_code) do nothing;

-- 화면 배정: 권한 설계서 §5.2 + Phase 1 설계서 D1(세금계산서·프로젝트 변경 = 자금 묶음, 승인 2026-12-28)
insert into public.app_screen(screen_code, screen_name, group_code, data_source) values
  ('guide','업무 안내','G-COMMON','db'),
  ('pipeline','사업기회','G-SALES','sheet'), ('estimate','견적','G-SALES','sheet'), ('project','프로젝트','G-SALES','sheet'),
  ('stf_req','인력 의뢰','G-HR','sheet'), ('stf_req_detail','인력 의뢰 상세','G-HR','sheet'), ('stf_cand_add','후보 등록','G-HR','sheet'),
  ('candidate','후보자 관리','G-HR','sheet'), ('stf_cand_detail','후보자 상세','G-HR','sheet'), ('stf_intake','이력서 등록','G-HR','sheet'),
  ('party','거래처 관리','G-HR','sheet'), ('profile','인력 프로필','G-HR','sheet'),
  ('cashflow','자금수지','G-FIN','sheet'), ('fixed','고정비','G-FIN','sheet'), ('payout','지급 스케줄','G-FIN','sheet'),
  ('vat','부가세','G-FIN','sheet'), ('report','월마감 리포트','G-FIN','sheet'), ('input','세금계산서','G-FIN','sheet'), ('change','프로젝트 변경','G-FIN','sheet'),
  ('dash','대시보드','G-DASH','sheet'),
  ('settings','설정','G-ADMIN','sheet'), ('users','사용자 관리','G-ADMIN','db')
on conflict (screen_code) do nothing;

-- 역할별 권한 초기 값(권한 설계서 §5.2). 관리자는 전 묶음 E, 공통은 전 역할 V, 관리는 관리자만.
insert into public.app_role_perm(role_code, group_code, perm_level, updated_by) values
  ('ADMIN','G-COMMON','E','초기 값'), ('ADMIN','G-SALES','E','초기 값'), ('ADMIN','G-HR','E','초기 값'),
  ('ADMIN','G-FIN','E','초기 값'), ('ADMIN','G-DASH','E','초기 값'), ('ADMIN','G-ADMIN','E','초기 값'),
  ('SALES','G-COMMON','V','초기 값'), ('SALES','G-SALES','E','초기 값'), ('SALES','G-HR','V','초기 값'),
  ('SALES','G-FIN','N','초기 값'), ('SALES','G-DASH','N','초기 값'), ('SALES','G-ADMIN','N','초기 값'),
  ('HR','G-COMMON','V','초기 값'), ('HR','G-SALES','N','초기 값'), ('HR','G-HR','E','초기 값'),
  ('HR','G-FIN','N','초기 값'), ('HR','G-DASH','N','초기 값'), ('HR','G-ADMIN','N','초기 값'),
  ('MGMT','G-COMMON','V','초기 값'), ('MGMT','G-SALES','V','초기 값'), ('MGMT','G-HR','V','초기 값'),
  ('MGMT','G-FIN','E','초기 값'), ('MGMT','G-DASH','V','초기 값'), ('MGMT','G-ADMIN','N','초기 값')
on conflict (role_code, group_code) do nothing;

insert into public.app_setting(setting_key, setting_value) values
  ('lock_minutes','10'), ('backup_last_at',''), ('backup_last_result','')
on conflict (setting_key) do nothing;
