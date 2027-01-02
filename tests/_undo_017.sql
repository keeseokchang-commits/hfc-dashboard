-- db/017 되돌리기(변경 문서 db-physical-change-020 의 구문과 같다). 삭제 보관함에 남아 있는 내용은 완전히 지워지고 되살릴 수 없다. 이미 지운 후보 · 발송 내역 · 의뢰는 돌아오지 않는다.
-- 필요한 내용은 먼저 화면의 「삭제 보관함」에서 되살린 뒤 실행한다.
do $do$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.unschedule(jobid) from cron.job where jobname = 'hfc-trash-clean'$q$;
  end if;
end $do$;
-- 번호 발급을 db/008 의 내용으로 되돌린다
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
  for i in 1..p_count loop v_out := v_out || (v_head || lpad((v_max + i)::text, greatest(s.digits, length((v_max + i)::text)), '0')); end loop;
  return v_out;
end $$;
drop function if exists public.hr_trash_purge(bigint);
drop function if exists public.hr_trash_restore(bigint);
drop function if exists public.hr_trash_list(text);
drop function if exists public.hr_trash_delete(text, text, text);
drop function if exists public.hr_trash_preview(text, text);
drop function if exists public.hr_trash_plan(text, text);
drop function if exists public.hr_trash_max(text, text, text);
drop function if exists public.hr_trash_rows(text, text, text[]);
drop function if exists public.hr_trash_clean();
drop function if exists public.hr_trash_can();
drop table if exists public.hr_trash;
notify pgrst, 'reload schema';
