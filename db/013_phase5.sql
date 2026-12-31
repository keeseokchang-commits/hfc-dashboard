-- HFC 경영관리 DB 013 — Phase 5: 구글 로그인 제거에 따른 화면 등록 정리 (설계서 phase5-google-login-removal-design v0.1 §4.4, v5.0.0)
-- 변경 문서: db-physical-change-016 / 실행 위치: Supabase SQL Editor(운영 프로젝트 hfc-prod). 여러 번 실행해도 같은 결과가 된다.
-- 표 구조 변경 없음: 화면 등록(app_screen) 2행 삭제, 1행의 자료 위치 값 변경. 백업 대상 표와 접근 규칙은 그대로다.

-- 1. 삭제한 화면의 등록을 지운다: 「이력서 등록」(intake.html), 옛 「인력 프로필」(profile.html).
delete from public.app_screen where screen_code in ('stf_intake','profile');

-- 2. 설정 화면은 구글 시트를 읽지 않는다. 「관리」 묶음이므로 이용자는 종전대로 관리자뿐이다.
update public.app_screen set data_source = 'db' where screen_code = 'settings' and data_source <> 'db';

-- 확인: 아래 조회의 결과가 0행이면 정상이다(자료 위치가 sheet 인 화면이 남아 있지 않다).
select screen_code, screen_name, group_code, data_source from public.app_screen where data_source = 'sheet' order by screen_code;

-- 되돌리기 SQL 은 변경 문서 db-physical-change-016 에 있다(이 파일에는 적지 않는다 — 화면 등록 줄을 읽는 시험이 주석의 줄까지 등록으로 읽는다).
