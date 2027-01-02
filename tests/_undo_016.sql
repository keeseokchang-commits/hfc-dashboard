-- db/016 되돌리기(변경 문서 db-physical-change-019 의 구문과 같다). 읽은 결과와 이용량 기록, 동의 확인일, 임시 이름 표시가 지워진다.
drop trigger if exists hr_resume_read_clear on public.hr_person_file;
drop function if exists public.hr_resume_read_clear();
drop function if exists public.ai_use_end(bigint, text, int, int, int, numeric, int, text);
drop function if exists public.ai_use_begin(uuid, text, text, text, text, int, numeric);
drop function if exists public.ai_use_now();
delete from public.app_backup_table where table_name = 'hr_ai_usage';
drop table if exists public.hr_resume_read;
drop table if exists public.hr_ai_usage;
alter table public.hr_person drop constraint if exists hr_person_name_temp_check;
alter table public.hr_person drop column if exists name_temp;
alter table public.hr_person_file drop column if exists consent_at;
notify pgrst, 'reload schema';
