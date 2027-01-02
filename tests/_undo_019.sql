-- db/019 되돌리기(변경 문서 022). 투입 인력 함수와 날짜 검사를 지우고, 삭제와 되살리기 함수는 db/017 을 다시 실행해 이전 내용으로 돌린다.
-- 새 칸 4개와 그 자료는 남긴다(이전 화면은 이 칸을 읽지 않는다). 보관함에 투입 기록이 있으면 먼저 지운다 — 이전 화면은 그 종류를 알지 못한다.
begin;
delete from public.hr_trash where kind = '투입 기록';
alter table public.hr_trash drop constraint if exists hr_trash_kind_check;
alter table public.hr_trash add constraint hr_trash_kind_check check (kind in ('후보','발송 내역','의뢰','인력 등록'));
drop function if exists public.assign_save(jsonb);
drop function if exists public.assign_persons(text[], text);
drop function if exists public.assign_board(text[]);
drop trigger if exists hr_assign_dates on public.hr_assignment;
drop function if exists public.hr_assign_dates();
commit;
-- 이어서 db/017_trash.sql 전체를 실행하고, 마지막으로 아래 한 줄을 실행한다(db/017 을 실행하기 전에는 삭제 함수가 이 함수들을 쓰고 있다). 배포 꾸러미의 「되돌리기_v5.8.0.sql」 은 세 부분을 차례로 이어 붙인 파일이다.
-- drop function if exists public.assign_person_free(text, text), public.assign_can_save(), public.assign_norm(text);
