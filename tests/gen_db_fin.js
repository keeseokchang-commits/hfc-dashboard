#!/usr/bin/env node
// tests/gen_db_fin.js — db/010_fin.sql 을 js/schema.js 의 자금 정의(FIN_DB · FIN_SET_DB · FIN_ID_SPEC)에서 만든다(Phase 4 설계서 §4, v4.7.0).
// 사용: node tests/gen_db_fin.js          → db/010_fin.sql 을 다시 쓴다
//       node tests/gen_db_fin.js --check  → 저장소의 db/010_fin.sql 이 정의와 같은지 확인만 한다(다르면 종료 코드 1). tests/db_fin.mjs 가 같은 확인을 한다.
// 열을 추가 · 변경할 때는 schema.js 를 고친 뒤 이 스크립트를 실행한다. db/010_fin.sql 을 직접 고치지 않는다.
const fs=require('fs'), path=require('path');
const S=require('../js/schema.js');
const {HEADERS,R,FIN_DB,FIN_DB_ORDER,FIN_SET_DB,FIN_ID_SPEC}=S;

const q=s=>"'"+String(s).replace(/'/g,"''")+"'";
const SQLTYPE={text:'text',int:'bigint',num:'numeric',date:'date',ym:'text',dtp:'text'};
const RE_YM="'^[0-9]{4}-(0[1-9]|1[0-2])$'", RE_DTP="'^[0-9]{4}-[0-9]{2}-[0-9]{2}'";
const ALL=FIN_DB_ORDER.map(k=>FIN_DB[k].table).concat([FIN_SET_DB.table]);

function gen(){
  const L=[];
  L.push(`-- HFC 경영관리 DB 010 — 자금 데이터(매출·매입·고정비·통장 거래·부가세·지급 스케줄 등 표 10개 + 자금 코드·설정값) (Phase 4 설계서 phase4-fin-db-migration-design v0.1 §4, 승인 2026-12-30, 4-A / v4.7.0, v4.7.1 수정)
-- 변경 문서: db-physical-change-013 / 실행 위치: Supabase SQL Editor(운영 프로젝트). 여러 번 실행해도 같은 결과가 된다.
-- 이 파일은 js/schema.js 의 자금 정의에서 만든다(tests/gen_db_fin.js). 직접 고치지 않는다.
-- 내용: ① 표 11개(열 이름은 시트의 열 이름 그대로 + 최종 변경 일시 · 변경자) ② 접근 규칙 ③ 번호 발급 함수 ④ 시트 → DB 이전 함수 ⑤ 백업 대상 등록
-- 원칙: ① 로그인하지 않은 호출(anon)에는 어떤 권한도 주지 않는다. ② 빈 값은 null 로 보관한다(0 으로 바꾸지 않는다 — 화면이 「빈 값」과 「0」을 구분하는 열이 있다).
--       ③ 이전 함수는 관리자만, 전환 확정 전에만 실행된다. ④ 프로젝트 번호와 대사 연결(통장 거래 번호)의 참조는 강제하지 않는다(설계서 §4.2 · §2.2 F5).
-- 4-A 에서는 화면이 아직 구글 시트를 이용한다. 이 표를 읽고 쓰는 것은 설정 화면 「자금 데이터 이전」 카드뿐이다.
`);
  L.push('-- 1. 표 ---------------------------------------------------------------');
  for(const k of FIN_DB_ORDER){
    const D=FIN_DB[k], lines=[];
    HEADERS[k].forEach(c=>{
      const ty=D.types[c]||'text'; let d=`  ${c} ${SQLTYPE[ty]}`;
      if(c===D.pk) d+=' primary key';
      else if(D.req.includes(c)) d+=' not null';
      if(ty==='ym') d+=` check (${c} ~ ${RE_YM})`;
      if(ty==='dtp') d+=` check (${c} ~ ${RE_DTP})`;
      lines.push(d);
    });
    lines.push('  touched_at timestamptz','  touched_by text');
    L.push(`create table if not exists public.${D.table}(          -- ${R[k][0]} ${D.name}\n${lines.join(',\n')}\n);`);
    if(D.proj&&D.proj!==D.pk) L.push(`create index if not exists ${D.table}_${D.proj} on public.${D.table}(${D.proj});`);
  }
  // v4.7.1: 날짜(date)로 만들었던 일시 열을 글자로 고친다 — v4.7.0 의 SQL 을 이미 실행한 DB 를 위한 구문이며, 새로 만드는 DB 에서는 아무것도 바꾸지 않는다.
  L.push('-- 일시(dtp) 열: 글자로 보관하고 날짜로 시작하는지만 검사한다. v4.7.0 에서 날짜 형식으로 만든 열(실제 입금일 · 실제 지급일)을 글자로 고친다. 여러 번 실행해도 같은 결과.');
  for(const k of FIN_DB_ORDER){ const D=FIN_DB[k];
    HEADERS[k].filter(c=>D.types[c]==='dtp').forEach(c=>L.push(`alter table public.${D.table} alter column ${c} type text using ${c}::text;\nalter table public.${D.table} drop constraint if exists ${D.table}_${c}_check;\nalter table public.${D.table} add constraint ${D.table}_${c}_check check (${c} ~ ${RE_DTP});`)); }
  L.push(`create table if not exists public.${FIN_SET_DB.table}(          -- S10_SETTINGS 의 남은 항목(자금 코드 7종 · 설정값 · 월마감 기준 값). sid = 분류/항목 키
  sid text primary key,
  setting_key text not null,
  setting_value text,
  description text,
  category text,
  updated_at text,
  code_id text,
  is_active text,
  sort int not null default 0,
  touched_at timestamptz,
  touched_by text
);
create index if not exists fin_setting_category on public.fin_setting(category);
`);
  L.push(`-- 최종 변경 일시 · 변경자: 행을 추가하거나 고칠 때 DB 가 적는다(4-B 의 동시 수정 판정이 쓴다). 복원처럼 값을 주고 추가하는 경우에는 받은 값을 둔다.
create or replace function public.fin_touch() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  -- 복원(db/004 app_restore_tables)은 백업의 변경 일시 · 변경자를 그대로 되살린다.
  if coalesce(current_setting('app.restoring', true), '') = '1' and coalesce(auth.uid()::text, '') = '' then return new; end if;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  if tg_op = 'INSERT' then
    new.touched_at := coalesce(new.touched_at, now());
    new.touched_by := coalesce(new.touched_by, v_name, '');
  else
    new.touched_at := now();
    new.touched_by := coalesce(v_name, '');
  end if;
  return new;
end $$;
revoke all on function public.fin_touch() from public, anon, authenticated;
${ALL.map(t=>`drop trigger if exists trg_${t}_touch on public.${t};\ncreate trigger trg_${t}_touch before insert or update on public.${t} for each row execute function public.fin_touch();`).join('\n')}
`);
  L.push(`-- 전환 상태, 마지막 이전 결과, 마지막 대조 결과(설정 화면 「자금 데이터 이전」 카드가 읽는다). fin_source: sheet = 화면이 시트 이용, db = 전환 확정(4-B).
insert into public.app_setting(setting_key, setting_value) values ('fin_source','sheet'), ('fin_migrate_last',''), ('fin_compare_last','')
on conflict (setting_key) do nothing;
`);
  L.push('-- 2. 접근 규칙 ---------------------------------------------------------');
  L.push(`-- 조회: 자금 묶음 또는 대시보드 묶음 「보기」 이상. 등록 · 수정 · 삭제: 자금 묶음 「보기 · 수정」(설계서 §4.5).
create or replace function public.fin_can_view() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_can('G-FIN','V') or public.app_can('G-DASH','V')
$$;`);
  for(const k of FIN_DB_ORDER){
    const t=FIN_DB[k].table;
    L.push(`alter table public.${t} enable row level security;`);
    L.push(`drop policy if exists ${t}_sel on public.${t};\ncreate policy ${t}_sel on public.${t} for select to authenticated using (public.fin_can_view());`);
    L.push(`drop policy if exists ${t}_ins on public.${t};\ncreate policy ${t}_ins on public.${t} for insert to authenticated with check (public.app_can('G-FIN','E'));`);
    L.push(`drop policy if exists ${t}_upd on public.${t};\ncreate policy ${t}_upd on public.${t} for update to authenticated using (public.app_can('G-FIN','E')) with check (public.app_can('G-FIN','E'));`);
    L.push(`drop policy if exists ${t}_del on public.${t};\ncreate policy ${t}_del on public.${t} for delete to authenticated using (public.app_can('G-FIN','E'));`);
  }
  L.push(`-- 자금 코드 · 설정값: 조회는 자금 · 대시보드 · 영업 묶음 「보기」 이상(지급일 규칙과 변경 사유를 견적 · 프로젝트 화면이 읽는다).
-- 변경은 관리자. 월마감 리포트가 적는 값(분류가 report 로 시작)과 스케줄 변경 시각(분류 system)은 자금 묶음 「보기 · 수정」도 적는다(설계서 §4.4).
alter table public.fin_setting enable row level security;
drop policy if exists fin_setting_sel on public.fin_setting;
create policy fin_setting_sel on public.fin_setting for select to authenticated using (public.fin_can_view() or public.app_can('G-SALES','V'));
drop policy if exists fin_setting_ins on public.fin_setting;
create policy fin_setting_ins on public.fin_setting for insert to authenticated
  with check (public.app_is_admin() or (public.app_can('G-FIN','E') and (category like 'report%' or category = 'system')));
drop policy if exists fin_setting_upd on public.fin_setting;
create policy fin_setting_upd on public.fin_setting for update to authenticated
  using (public.app_is_admin() or (public.app_can('G-FIN','E') and (category like 'report%' or category = 'system')))
  with check (public.app_is_admin() or (public.app_can('G-FIN','E') and (category like 'report%' or category = 'system')));
drop policy if exists fin_setting_del on public.fin_setting;
create policy fin_setting_del on public.fin_setting for delete to authenticated
  using (public.app_is_admin() or (public.app_can('G-FIN','E') and category like 'report%'));
`);
  const all=ALL.map(t=>'public.'+t);
  L.push(`revoke all on ${all.join(', ')} from anon, authenticated;`);
  L.push(`grant select, insert, update, delete on ${all.join(', ')} to authenticated;`);
  L.push(`grant all on ${all.join(', ')} to service_role;\n`);

  const spec=Object.keys(FIN_ID_SPEC).map(k=>`    (${q(k)}, ${q(FIN_DB[k].table)}, ${q(FIN_DB[k].pk)}, ${q(FIN_ID_SPEC[k])})`);
  const tblOf=FIN_DB_ORDER.map(k=>`    (${q(k)}, ${q(FIN_DB[k].table)})`).concat([`    ('SET', ${q(FIN_SET_DB.table)})`]);
  L.push(`-- 3. 번호 발급 ----------------------------------------------------------
-- 번호 형식은 현행과 같다(접두-연도-일련 3자리). 같은 접두 · 같은 연도의 가장 큰 번호 다음부터 이어서 발급한다.
-- 두 사람이 동시에 등록해도 같은 번호가 나오지 않는다(표 단위 잠금 — 처리 단위가 끝날 때까지). 화면의 저장은 4-B 에서 이 함수를 쓴다.
-- 지급 스케줄 번호(프로젝트 · 귀속월 · 지급 구분 · 견적 항목에서 계산)와 통장 거래 번호(업로드할 때 화면이 정함)는 발급 대상이 아니다.
create or replace function public.fin_id_spec(p_key text, out tbl text, out idcol text, out prefix text)
language sql immutable security invoker set search_path = public as $$
  select v.tbl, v.idcol, v.prefix from (values
${spec.join(',\n')}
  ) as v(k, tbl, idcol, prefix) where v.k = p_key
$$;
create or replace function public.fin_table_of(p_key text) returns text
language sql immutable security invoker set search_path = public as $$
  select v.tbl from (values
${tblOf.join(',\n')}
  ) as v(k, tbl) where v.k = p_key
$$;
-- p_year: 번호의 연도. 비우면 한국 시간의 올해.
create or replace function public.fin_next_ids(p_key text, p_count int, p_year text default null) returns text[]
language plpgsql security invoker set search_path = public as $$
declare s record; v_head text; v_max bigint; v_out text[] := '{}'; i int;
begin
  select * into s from public.fin_id_spec(p_key);
  if s.tbl is null then raise exception '번호를 발급하지 않는 표입니다: %', p_key; end if;
  if p_count is null or p_count < 1 then return v_out; end if;
  perform pg_advisory_xact_lock(hashtext('fin_no:' || p_key));
  v_head := s.prefix || coalesce(nullif(p_year, ''), to_char(now() at time zone 'Asia/Seoul', 'YYYY')) || '-';
  execute format('select coalesce(max(substring(%1$I from %2$L)::bigint), 0) from public.%3$I where left(%1$I, %4$s) = %5$L and substring(%1$I from %4$s + 1) ~ %6$L',
    s.idcol, '([0-9]+)$', s.tbl, length(v_head), v_head, '^[0-9]+$') into v_max;
  for i in 1..p_count loop v_out := v_out || (v_head || lpad((v_max + i)::text, greatest(3, length((v_max + i)::text)), '0')); end loop;
  return v_out;
end $$;
`);
  L.push(`-- 4. 시트 → DB 이전(설정 화면 「자금 데이터 이전」 카드) --------------------
-- 세 단계로 나눈다: 시작(표 11개 비우기) → 표별로 나누어 기록 → 끝(행 수 확인 · 결과 기록).
-- 시작하면 마지막 이전 · 대조 결과를 지운다. 끝까지 마치지 못하면 「이전 완료」가 아니므로 대조와 전환 확정을 쓸 수 없다(전환 전에는 화면이 이 표를 읽지 않는다).
-- 관리자만, 전환 확정 전에만 실행된다. 여러 번 실행해도 같은 결과가 된다.
create or replace function public.fin_migrate_guard() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.'; end if;
  if coalesce((select setting_value from public.app_setting where setting_key = 'fin_source'), 'sheet') = 'db' then
    raise exception '전환이 확정되어 이전을 다시 실행할 수 없습니다.';
  end if;
end $$;
create or replace function public.fin_migrate_begin() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.fin_migrate_guard();
  update public.app_setting set setting_value = '', updated_at = now() where setting_key in ('fin_migrate_last', 'fin_compare_last');
  -- 조건(where)을 반드시 적는다: Supabase 는 화면에서 온 호출의 조건 없는 삭제를 거절한다.
${all.map(t=>`  delete from ${t} where true;`).join('\n')}
  return jsonb_build_object('ok', true);
end $$;
-- p_key: 시트 키(S04 …) 또는 SET. p_rows: [{열: 값}] — 빈 값은 null.
create or replace function public.fin_migrate_put(p_key text, p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_tbl text; v_n int;
begin
  perform public.fin_migrate_guard();
  v_tbl := public.fin_table_of(p_key);
  if v_tbl is null then raise exception '알 수 없는 표입니다: %', p_key; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception '% : 이전할 내용이 없습니다.', p_key; end if;
  if jsonb_array_length(p_rows) = 0 then return 0; end if;
  execute format('insert into public.%1$I select * from jsonb_populate_recordset(null::public.%1$I, $1)', v_tbl) using p_rows;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
-- p_counts: {키: 보낸 행 수}. DB 의 행 수와 다르면 실패로 끝낸다.
create or replace function public.fin_migrate_end(p_counts jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text; v_counts jsonb := '{}'::jsonb; v_res jsonb; r record; v_n bigint;
begin
  perform public.fin_migrate_guard();
  if p_counts is null or jsonb_typeof(p_counts) <> 'object' then raise exception '보낸 행 수가 없습니다.'; end if;
  for r in select k, public.fin_table_of(k) as tbl from unnest(array[${FIN_DB_ORDER.map(q).join(',')},'SET']) as k loop
    execute format('select count(*) from public.%I', r.tbl) into v_n;
    v_counts := v_counts || jsonb_build_object(r.k, v_n);
    if coalesce((p_counts->>r.k)::bigint, -1) <> v_n then
      raise exception '% : 보낸 행 수(%)와 기록된 행 수(%)가 다릅니다. 이전을 다시 실행해 주세요.', r.k, coalesce(p_counts->>r.k, '없음'), v_n;
    end if;
  end loop;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  v_res := jsonb_build_object('at', now(), 'by', coalesce(v_name, ''), 'counts', v_counts);
  update public.app_setting set setting_value = v_res::text, updated_at = now() where setting_key = 'fin_migrate_last';
  insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
  values (coalesce(auth.uid()::text, ''), coalesce(v_name, ''), '자금 데이터 이전', '시트 → DB', '', v_counts::text);
  return v_res;
end $$;

-- 5. 함수 실행 권한 ----------------------------------------------------
revoke all on function public.fin_can_view(), public.fin_id_spec(text), public.fin_table_of(text), public.fin_next_ids(text, int, text),
  public.fin_migrate_guard(), public.fin_migrate_begin(), public.fin_migrate_put(text, jsonb), public.fin_migrate_end(jsonb) from public, anon;
grant execute on function public.fin_can_view(), public.fin_id_spec(text), public.fin_table_of(text), public.fin_next_ids(text, int, text),
  public.fin_migrate_guard(), public.fin_migrate_begin(), public.fin_migrate_put(text, jsonb), public.fin_migrate_end(jsonb) to authenticated, service_role;

-- 6. 백업 대상 등록(db/004 의 목록 한 곳) ------------------------------
insert into public.app_backup_table(table_name, sort) values
  (${q(FIN_SET_DB.table)},305), ${FIN_DB_ORDER.map((k,i)=>`(${q(FIN_DB[k].table)},${310+i*5})`).join(', ')}
on conflict (table_name) do nothing;
`);
  return L.join('\n');
}
const out=gen(), file=path.join(__dirname,'../db/010_fin.sql');
if(require.main===module){
  if(process.argv.includes('--check')){ const cur=fs.existsSync(file)?fs.readFileSync(file,'utf8'):''; if(cur!==out){ console.error('db/010_fin.sql 이 js/schema.js 의 정의와 다릅니다. node tests/gen_db_fin.js 를 실행해 주세요.'); process.exit(1); } console.log('db/010_fin.sql 일치'); }
  else { fs.writeFileSync(file,out); console.log('db/010_fin.sql 작성: '+out.split('\n').length+'줄'); }
}
module.exports={gen};
