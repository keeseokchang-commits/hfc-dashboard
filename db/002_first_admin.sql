-- HFC 경영관리 DB 002 — 첫 관리자 등록 (한 번만 실행)
-- 순서: ① Supabase 관리 화면 Authentication → Users → Add user 에서 관리자 로그인 계정을 먼저 만든다
--          (Email: 직원ID@hfc.internal, Password: 10자 이상 영문+숫자, Auto Confirm User 선택).
--       ② 아래 두 곳의 값을 본인 것으로 고친 뒤 실행한다: 직원 ID(예: ceo01, 영문 소문자로 시작하는 4~20자), 이름.
insert into public.app_user(user_id, login_id, user_name, role_code, must_change_pw)
select id, 'ceo01', '대표', 'ADMIN', false
from auth.users where email = 'ceo01@hfc.internal'
on conflict (user_id) do nothing;

insert into public.app_audit_log(actor_name, action, target, after_value)
select '시스템', '계정 발급', 'ceo01', '관리자(첫 관리자 등록)'
where exists (select 1 from public.app_user where login_id = 'ceo01');

-- 확인: 한 줄이 나오면 정상
select login_id, user_name, role_code, is_active from public.app_user;
