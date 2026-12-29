-- HFC 경영관리 DB 005 — 매일 새벽 자동 백업 예약 (Phase 1 설계서 auth-permission-phase1-design v0.1 §9.1, 1-C / v4.2.0)
-- 실행 위치: Supabase SQL Editor(운영 프로젝트). 서버 기능 backup 등록과 「지금 백업」 확인을 마친 뒤 실행한다.
-- 실행 전 수정: 아래 <예약 호출 비밀 값> 한 곳을 서버 기능 비밀 값 BACKUP_CRON_SECRET 과 같은 값으로 변경한다.
--   이 값은 예약 목록(cron.job)에 그대로 저장되므로, 수정한 SQL 을 채팅·문서·저장소에 남기지 않는다.
-- 시각: 매일 18:30(UTC) = 한국시간 03:30. 일요일(한국시간)에는 서버 기능이 주간 백업 파일도 함께 기록한다.
-- 다시 실행하면 기존 예약을 지우고 새로 등록한다.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'hfc-backup-daily';

select cron.schedule(
  'hfc-backup-daily',
  '30 18 * * *',
  $job$
  select net.http_post(
    url := 'https://bwpekylypijfdptyabsc.supabase.co/functions/v1/backup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', 'sb_publishable_Vyc4WilTp-mXn--qwTLdfw_occ6I-Me',
      'Authorization', 'Bearer sb_publishable_Vyc4WilTp-mXn--qwTLdfw_occ6I-Me',
      'x-backup-secret', '<예약 호출 비밀 값>'
    ),
    body := '{"action":"auto"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $job$
);

-- 확인: 한 줄이 조회되면 등록 완료
select jobid, jobname, schedule, active from cron.job where jobname = 'hfc-backup-daily';
-- 실행 결과 확인(다음 날): 응답 코드 200 이면 정상
-- select id, status_code, left(content, 200) as content, created from net._http_response order by id desc limit 3;
