-- HFC 경영관리 DB 003 — 권한관리 화면 등록 · 역할 이름 변경 기록 (Phase 1 설계서 auth-permission-phase1-design v0.1 §7, 1-B / v4.1.0)
-- 변경 문서: db-physical-change-008(같은 문서의 1-B 추가분) / 실행 위치: Supabase SQL Editor(운영 프로젝트). 여러 번 실행해도 같은 결과가 된다.
-- 표 구조 변경 없음: 화면 1행 추가, 기록용 트리거 1개 추가.

-- 1. 권한관리 화면을 「관리」 묶음에 등록한다(설계서 §4.4). 등록 전에도 관리자는 화면을 이용할 수 있다(§10 화면 추가).
insert into public.app_screen(screen_code, screen_name, group_code, data_source) values
  ('perms','권한관리','G-ADMIN','db')
on conflict (screen_code) do nothing;

-- 2. 역할 이름을 바꾸면 관리 기록에 남긴다(권한 변경 기록과 같은 방식). 이름이 실제로 바뀐 경우에만 기록한다.
create or replace function public.app_role_name_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if new.role_name is distinct from old.role_name then
    select user_name into v_name from public.app_user where user_id = auth.uid();
    insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
    values (coalesce(auth.uid()::text, ''), coalesce(v_name, '시스템'), '역할 이름 변경', new.role_code, old.role_name, new.role_name);
  end if;
  return new;
end $$;
drop trigger if exists trg_app_role_name_audit on public.app_role;
create trigger trg_app_role_name_audit before update on public.app_role
for each row execute function public.app_role_name_audit();
-- 트리거 함수는 직접 호출할 일이 없다.
revoke all on function public.app_role_name_audit() from public, anon, authenticated;
