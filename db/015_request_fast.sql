-- HFC 경영관리 DB 015 — 인력 의뢰의 접수 · 답신 일시, 매입처 발송의 발송 · 회신 일시와 발송 수단 (인력의뢰 빠른 처리 설계안 v0.1 §6 Phase A, 승인 2027-01-02, v5.3.0)
-- 변경 문서: db-physical-change-018 / 실행 위치: Supabase SQL Editor(운영 프로젝트 hfc-prod). 여러 번 실행해도 같은 결과가 된다.
-- 실행 순서: db/014 뒤, v5.3.0 화면 배포 전. 새 칸은 이전 화면(v5.2.0)의 조회와 저장에 영향을 주지 않는다.
-- 내용: 칸 추가 5개. 새 표 · 새 함수 · 권한 변경 없음(저장은 기존 함수 hr_tx, 접근 규칙은 표 단위로 이미 적용).
-- 원칙: ① 새 칸은 모두 비워 둘 수 있다. 기존 기록은 채우지 않으며 화면은 날짜만 표시한다. ② 일시는 한국시간 글자(YYYY-MM-DD HH:MM:SS) — 수정 일시와 같은 형식이다.
-- 되돌리기 SQL 은 변경 문서 018 에 있다.

-- 1. 인력 의뢰 -----------------------------------------------------------
alter table public.hr_request add column if not exists received_dt text;             -- 접수 일시(요청을 받은 시각)
alter table public.hr_request add column if not exists first_reply_dt text;          -- 고객 첫 답신 일시
alter table public.hr_request drop constraint if exists hr_request_received_dt_check;
alter table public.hr_request add constraint hr_request_received_dt_check check (received_dt ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$');
alter table public.hr_request drop constraint if exists hr_request_first_reply_dt_check;
alter table public.hr_request add constraint hr_request_first_reply_dt_check check (first_reply_dt ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$');

-- 2. 매입처 발송 ----------------------------------------------------------
alter table public.hr_search_order add column if not exists sent_dt text;            -- 발송 일시
alter table public.hr_search_order add column if not exists replied_dt text;         -- 회신 일시
alter table public.hr_search_order add column if not exists send_method text;        -- 발송 수단
alter table public.hr_search_order drop constraint if exists hr_search_order_sent_dt_check;
alter table public.hr_search_order add constraint hr_search_order_sent_dt_check check (sent_dt ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$');
alter table public.hr_search_order drop constraint if exists hr_search_order_replied_dt_check;
alter table public.hr_search_order add constraint hr_search_order_replied_dt_check check (replied_dt ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$');
alter table public.hr_search_order drop constraint if exists hr_search_order_send_method_check;
alter table public.hr_search_order add constraint hr_search_order_send_method_check check (send_method in ('카카오톡','메일','문자','전화','그 밖'));

-- 화면의 호출 목록을 바로 갱신한다.
notify pgrst, 'reload schema';

-- 3. 확인 ---------------------------------------------------------------
-- 결과가 2 · 3 이면 정상(의뢰의 새 칸 2개, 발송의 새 칸 3개).
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'hr_request' and column_name in ('received_dt','first_reply_dt')) as "의뢰 새 칸",
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'hr_search_order' and column_name in ('sent_dt','replied_dt','send_method')) as "발송 새 칸";
