#!/usr/bin/env node
// tests/gen_db_hr.js — db/008_hr.sql 을 js/schema.js 의 인력 정의(HR_TABS · HR_DB · HR_CODE_DB)에서 만든다(Phase 3 설계서 §4, v4.5.0).
// 사용: node tests/gen_db_hr.js          → db/008_hr.sql 을 다시 쓴다
//       node tests/gen_db_hr.js --check  → 저장소의 db/008_hr.sql 이 정의와 같은지 확인만 한다(다르면 종료 코드 1). tests/db_hr.mjs 가 같은 확인을 한다.
// 열을 추가 · 변경할 때는 schema.js 를 고친 뒤 이 스크립트를 실행한다. db/008_hr.sql 을 직접 고치지 않는다.
const fs=require('fs'), path=require('path');
const S=require('../js/schema.js');
const {HR_TABS,HR_COLS,HEADERS,HR_DB,HR_DB_ORDER,HR_CODE_DB,hrDbType,HR_DELETABLE}=S;

const q=s=>"'"+String(s).replace(/'/g,"''")+"'";
const SQLTYPE={text:'text',int:'bigint',num:'numeric',date:'date',ym:'text',dt:'text',enum:'text'};
const RE_YM="'^[0-9]{4}-(0[1-9]|1[0-2])$'", RE_DT="'^[0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}(:[0-9]{2})?)?$'";
const NO_UPDATE=new Set(['S38']);   // 후보 단계 기록: 추가만 가능

function gen(){
  const L=[];
  L.push(`-- HFC 경영관리 DB 008 — 인력 데이터(의뢰·후보·인력·거래처 등 표 18개 + 인력 코드) (Phase 3 설계서 phase3-hr-db-migration-design v0.1 §4, 승인 2026-12-29, 3-A / v4.5.0)
-- 변경 문서: db-physical-change-011 / 실행 위치: Supabase SQL Editor(운영 프로젝트). 여러 번 실행해도 같은 결과가 된다.
-- 이 파일은 js/schema.js 의 인력 정의에서 만든다(tests/gen_db_hr.js). 직접 고치지 않는다.
-- 내용: ① 표 19개(열 이름은 시트의 열 이름 그대로) ② 접근 규칙 ③ 번호 발급 · 행 추가 함수 ④ 시트 → DB 이전 함수 ⑤ 백업 대상 등록
-- 원칙: ① 로그인하지 않은 호출(anon)에는 어떤 권한도 주지 않는다. ② 빈 값은 null 로 보관한다(참조 열의 빈 값을 DB 가 받도록 — 화면에는 빈 글자로 돌려준다).
--       ③ 이전 함수는 관리자만, 전환 확정 전에만 실행된다. ④ 후보 단계 기록은 추가만 가능하다. ⑤ 삭제는 현행 화면이 허용하는 표만 허용한다.
-- 3-A 에서는 화면이 아직 시트를 이용한다. 이 표를 읽고 쓰는 것은 설정 화면 「인력 데이터 이전」 카드뿐이다.
`);
  L.push('-- 1. 표 ---------------------------------------------------------------');
  for(const k of HR_DB_ORDER){
    const D=HR_DB[k], T=HR_TABS[k], cols=HR_COLS[k], pk=cols[0].name, lines=[];
    cols.forEach(c=>{
      const ty=hrDbType(c.type); let d=`  ${c.name} ${SQLTYPE[ty]}`;
      if(c.name===pk) d+=' primary key';
      else if(D.req.includes(c.name)) d+=' not null';
      if(D.ref[c.name]) d+=` references public.${HR_DB[D.ref[c.name]].table}(${HR_COLS[D.ref[c.name]][0].name})`;
      if(ty==='enum') d+=` check (${c.name} in (${c.enum.map(q).join(',')}))`;
      if(ty==='ym') d+=` check (${c.name} ~ ${RE_YM})`;
      if(ty==='dt') d+=` check (${c.name} ~ ${RE_DT})`;
      lines.push(d);
    });
    L.push(`create table if not exists public.${D.table}(          -- ${T.tab} ${D.name}\n${lines.join(',\n')}\n);`);
    Object.keys(D.ref).filter(c=>c!==pk).forEach(c=>L.push(`create index if not exists ${D.table}_${c} on public.${D.table}(${c});`));
  }
  L.push(`create table if not exists public.${HR_CODE_DB.table}(          -- S10_SETTINGS 의 인력 코드 4종(역할 · 산업 · 프로젝트 유형 · 실패 사유)
  code_id text primary key,
  category text not null check (category in (${HR_CODE_DB.cats.map(q).join(',')})),
  setting_key text not null,
  setting_value text,
  description text,
  updated_at text,
  is_active text,
  sort int not null default 0,
  sector text check (sector in ('금융','공공','일반 기업'))   -- v5.2.0 분야(업종 코드에만 지정)
);
create index if not exists hr_code_category on public.hr_code(category);
`);
  L.push(`-- 전환 상태, 마지막 이전 결과, 마지막 대조 결과(설정 화면 「인력 데이터 이전」 카드가 읽는다). hr_source: sheet = 화면이 시트 이용, db = 전환 확정(3-B).
insert into public.app_setting(setting_key, setting_value) values ('hr_source','sheet'), ('hr_migrate_last',''), ('hr_compare_last','')
on conflict (setting_key) do nothing;
`);
  L.push('-- 2. 접근 규칙 ---------------------------------------------------------');
  L.push('-- 조회: 인력 묶음 「보기」 이상. 등록 · 수정: 인력 묶음 「보기 · 수정」. 삭제: 현행 화면이 허용하는 표만(HR_DELETABLE). 연락처 표도 같은 규칙이다(설계서 D2).');
  const all=HR_DB_ORDER.map(k=>'public.'+HR_DB[k].table).concat(['public.'+HR_CODE_DB.table]);
  for(const k of HR_DB_ORDER){
    const t=HR_DB[k].table;
    L.push(`alter table public.${t} enable row level security;`);
    L.push(`drop policy if exists ${t}_sel on public.${t};\ncreate policy ${t}_sel on public.${t} for select to authenticated using (public.app_can('G-HR','V'));`);
    L.push(`drop policy if exists ${t}_ins on public.${t};\ncreate policy ${t}_ins on public.${t} for insert to authenticated with check (public.app_can('G-HR','E'));`);
    L.push(`drop policy if exists ${t}_upd on public.${t};`+(NO_UPDATE.has(k)?'':`\ncreate policy ${t}_upd on public.${t} for update to authenticated using (public.app_can('G-HR','E')) with check (public.app_can('G-HR','E'));`));
    L.push(`drop policy if exists ${t}_del on public.${t};`+(HR_DELETABLE.has(k)?`\ncreate policy ${t}_del on public.${t} for delete to authenticated using (public.app_can('G-HR','E'));`:''));
  }
  L.push(`-- 인력 코드: 조회는 인력 · 영업 묶음 「보기」 이상(견적 화면이 역할 이름을 읽는다). 추가는 인력 「보기 · 수정」(업무 화면의 즉시 등록), 이름 변경 · 사용 중지 · 삭제는 관리자.
alter table public.hr_code enable row level security;
drop policy if exists hr_code_sel on public.hr_code;
create policy hr_code_sel on public.hr_code for select to authenticated using (public.app_can('G-HR','V') or public.app_can('G-SALES','V'));
drop policy if exists hr_code_ins on public.hr_code;
create policy hr_code_ins on public.hr_code for insert to authenticated with check (public.app_can('G-HR','E'));
drop policy if exists hr_code_upd on public.hr_code;
create policy hr_code_upd on public.hr_code for update to authenticated using (public.app_is_admin()) with check (public.app_is_admin());
drop policy if exists hr_code_del on public.hr_code;
create policy hr_code_del on public.hr_code for delete to authenticated using (public.app_is_admin());
`);
  L.push(`revoke all on ${all.join(', ')} from anon, authenticated;`);
  const upd=HR_DB_ORDER.filter(k=>!NO_UPDATE.has(k)).map(k=>'public.'+HR_DB[k].table).concat(['public.hr_code']);
  const del=HR_DB_ORDER.filter(k=>HR_DELETABLE.has(k)).map(k=>'public.'+HR_DB[k].table).concat(['public.hr_code']);
  L.push(`grant select, insert on ${all.join(', ')} to authenticated;`);
  L.push(`grant update on ${upd.join(', ')} to authenticated;`);
  L.push(`grant delete on ${del.join(', ')} to authenticated;`);
  L.push(`grant all on ${all.join(', ')} to service_role;\n`);

  // 번호 형식표(시트 키 → 표 · 번호 열 · 접두 · 자릿수 · 연도형)
  const spec=HR_DB_ORDER.filter(k=>HR_TABS[k].id).map(k=>`    (${q(k)}, ${q(HR_DB[k].table)}, ${q(HR_COLS[k][0].name)}, ${q(HR_TABS[k].id.prefix)}, ${HR_TABS[k].id.digits}, ${HR_TABS[k].id.yearly?'true':'false'})`);
  const tblOf=HR_DB_ORDER.map(k=>`    (${q(k)}, ${q(HR_DB[k].table)})`).concat([`    ('CODE', 'hr_code')`]);
  L.push(`-- 3. 번호 발급 · 행 추가 ------------------------------------------------
-- 번호 형식(접두 · 자릿수 · 연도형)은 현행과 같다. 같은 접두(연도형이면 연도 포함)의 가장 큰 번호 다음부터 이어서 발급한다.
-- 두 사람이 동시에 등록해도 같은 번호가 나오지 않는다(표 단위 잠금 — 처리 단위가 끝날 때까지).
create or replace function public.hr_id_spec(p_key text, out tbl text, out idcol text, out prefix text, out digits int, out yearly boolean)
language sql immutable security invoker set search_path = public as $$
  select v.tbl, v.idcol, v.prefix, v.digits, v.yearly from (values
${spec.join(',\n')}
  ) as v(k, tbl, idcol, prefix, digits, yearly) where v.k = p_key
$$;
create or replace function public.hr_table_of(p_key text) returns text
language sql immutable security invoker set search_path = public as $$
  select v.tbl from (values
${tblOf.join(',\n')}
  ) as v(k, tbl) where v.k = p_key
$$;
-- p_year: 연도형 번호(의뢰)의 기준 연도. 비우면 한국 시간의 올해.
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
-- 행 추가: 번호가 비어 있는 행에 번호를 발급해 함께 기록한다(전부 성공 또는 전부 취소). 호출한 사용자의 권한으로 실행한다(접근 규칙 적용).
-- p_rows: [{열: 값}] — 빈 값은 null. 반환: 기록한 행의 번호 목록(받은 순서).
create or replace function public.hr_append(p_key text, p_rows jsonb, p_year text default null) returns text[]
language plpgsql security invoker set search_path = public as $$
declare s record; v_tbl text; v_need int; v_ids text[]; v_out text[] := '{}'; e jsonb; v_rows jsonb := '[]'::jsonb; v_i int := 0; v_id text; v_n int;
begin
  v_tbl := public.hr_table_of(p_key);
  if v_tbl is null or p_key = 'CODE' then raise exception '알 수 없는 표입니다: %', p_key; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then return v_out; end if;
  select * into s from public.hr_id_spec(p_key);
  if s.tbl is not null then
    select count(*) into v_need from jsonb_array_elements(p_rows) x where coalesce(x->>s.idcol, '') = '';
    v_ids := public.hr_next_ids(p_key, v_need, p_year);
    for e in select * from jsonb_array_elements(p_rows) loop
      v_id := e->>s.idcol;
      if coalesce(v_id, '') = '' then v_i := v_i + 1; v_id := v_ids[v_i]; e := e || jsonb_build_object(s.idcol, v_id); end if;
      v_rows := v_rows || jsonb_build_array(e); v_out := v_out || v_id;
    end loop;
  else
    v_rows := p_rows;
  end if;
  execute format('insert into public.%1$I select * from jsonb_populate_recordset(null::public.%1$I, $1)', v_tbl) using v_rows;
  get diagnostics v_n = row_count;
  if v_n <> jsonb_array_length(p_rows) then raise exception '받은 행 수(%)와 기록한 행 수(%)가 다릅니다.', jsonb_array_length(p_rows), v_n; end if;
  return v_out;
end $$;
`);
  const order=HR_DB_ORDER.map(k=>'public.'+HR_DB[k].table);
  L.push(`-- 4. 시트 → DB 이전(설정 화면 「인력 데이터 이전」 카드) --------------------
-- 행이 많아 한 번에 보내지 않고 세 단계로 나눈다: 시작(표 19개 비우기) → 표별로 나누어 기록 → 끝(행 수 확인 · 결과 기록).
-- 시작하면 마지막 이전 · 대조 결과를 지운다. 끝까지 마치지 못하면 「이전 완료」가 아니므로 대조와 전환 확정을 쓸 수 없다(전환 전에는 화면이 이 표를 읽지 않는다).
-- 관리자만, 전환 확정 전에만 실행된다. 여러 번 실행해도 같은 결과가 된다.
create or replace function public.hr_migrate_guard() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.app_is_admin() then raise exception '관리자만 실행할 수 있습니다.'; end if;
  if coalesce((select setting_value from public.app_setting where setting_key = 'hr_source'), 'sheet') = 'db' then
    raise exception '전환이 확정되어 이전을 다시 실행할 수 없습니다.';
  end if;
end $$;
create or replace function public.hr_migrate_begin() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.hr_migrate_guard();
  update public.app_setting set setting_value = '', updated_at = now() where setting_key in ('hr_migrate_last', 'hr_compare_last');
  -- 조건(where)을 반드시 적는다: Supabase 는 화면에서 온 호출의 조건 없는 삭제를 거절한다. 참조하는 표부터 지운다.
${order.slice().reverse().map(t=>`  delete from ${t} where true;`).join('\n')}
  delete from public.hr_code where true;
  return jsonb_build_object('ok', true);
end $$;
-- p_key: 시트 키(S20 …) 또는 CODE. p_rows: [{열: 값}] — 빈 값은 null. 참조되는 표를 먼저 보낸다(화면이 순서를 지킨다).
create or replace function public.hr_migrate_put(p_key text, p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_tbl text; v_n int;
begin
  perform public.hr_migrate_guard();
  v_tbl := public.hr_table_of(p_key);
  if v_tbl is null then raise exception '알 수 없는 표입니다: %', p_key; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception '% : 이전할 내용이 없습니다.', p_key; end if;
  if jsonb_array_length(p_rows) = 0 then return 0; end if;
  execute format('insert into public.%1$I select * from jsonb_populate_recordset(null::public.%1$I, $1)', v_tbl) using p_rows;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
-- p_counts: {키: 보낸 행 수}. DB 의 행 수와 다르면 실패로 끝낸다.
create or replace function public.hr_migrate_end(p_counts jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text; v_counts jsonb := '{}'::jsonb; v_res jsonb; r record; v_n bigint;
begin
  perform public.hr_migrate_guard();
  if p_counts is null or jsonb_typeof(p_counts) <> 'object' then raise exception '보낸 행 수가 없습니다.'; end if;
  for r in select k, public.hr_table_of(k) as tbl from unnest(array[${HR_DB_ORDER.map(q).join(',')},'CODE']) as k loop
    execute format('select count(*) from public.%I', r.tbl) into v_n;
    v_counts := v_counts || jsonb_build_object(r.k, v_n);
    if coalesce((p_counts->>r.k)::bigint, -1) <> v_n then
      raise exception '% : 보낸 행 수(%)와 기록된 행 수(%)가 다릅니다. 이전을 다시 실행해 주세요.', r.k, coalesce(p_counts->>r.k, '없음'), v_n;
    end if;
  end loop;
  select user_name into v_name from public.app_user where user_id = auth.uid();
  v_res := jsonb_build_object('at', now(), 'by', coalesce(v_name, ''), 'counts', v_counts);
  update public.app_setting set setting_value = v_res::text, updated_at = now() where setting_key = 'hr_migrate_last';
  insert into public.app_audit_log(actor_id, actor_name, action, target, before_value, after_value)
  values (coalesce(auth.uid()::text, ''), coalesce(v_name, ''), '인력 데이터 이전', '시트 → DB', '', v_counts::text);
  return v_res;
end $$;

-- 5. 함수 실행 권한 ----------------------------------------------------
revoke all on function public.hr_id_spec(text), public.hr_table_of(text), public.hr_next_ids(text, int, text), public.hr_append(text, jsonb, text),
  public.hr_migrate_guard(), public.hr_migrate_begin(), public.hr_migrate_put(text, jsonb), public.hr_migrate_end(jsonb) from public, anon;
grant execute on function public.hr_id_spec(text), public.hr_table_of(text), public.hr_next_ids(text, int, text), public.hr_append(text, jsonb, text),
  public.hr_migrate_guard(), public.hr_migrate_begin(), public.hr_migrate_put(text, jsonb), public.hr_migrate_end(jsonb) to authenticated, service_role;

-- 6. 백업 대상 등록(db/004 의 목록 한 곳) ------------------------------
-- sort: 다른 표가 참조하는 표가 먼저 온다(거래처 · 의뢰 · 인력 → 후보 · 경력 등).
insert into public.app_backup_table(table_name, sort) values
  ('hr_code',205), ${HR_DB_ORDER.map((k,i)=>`(${q(HR_DB[k].table)},${210+i*5})`).join(', ')}
on conflict (table_name) do nothing;
`);
  return L.join('\n');
}
const out=gen(), file=path.join(__dirname,'../db/008_hr.sql');
if(require.main===module){
  if(process.argv.includes('--check')){ const cur=fs.existsSync(file)?fs.readFileSync(file,'utf8'):''; if(cur!==out){ console.error('db/008_hr.sql 이 js/schema.js 의 정의와 다릅니다. node tests/gen_db_hr.js 를 실행해 주세요.'); process.exit(1); } console.log('db/008_hr.sql 일치'); }
  else { fs.writeFileSync(file,out); console.log('db/008_hr.sql 작성: '+out.split('\n').length+'줄'); }
}
module.exports={gen};
