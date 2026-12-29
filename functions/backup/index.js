// @ts-nocheck
// HFC 서버 기능 backup v4.2.0 — DB 표를 구글 시트로 백업하고, 백업 시트에서 DB 로 복원한다
// 근거: Phase 1 설계서 auth-permission-phase1-design v0.1 §9 (승인 2026-12-28, 1-C)
// 원칙: ① 수동 호출은 사용 중인 관리자의 로그인 정보를, 자동 호출(action=auto)은 비밀 값(x-backup-secret)을 확인한다. 공개용 키만으로는 실행되지 않는다.
//       ② 비밀 값(시스템 전용 열쇠, 예약 호출 비밀 값)은 서버 기능의 환경 값으로만 쓰고 응답·기록에 남기지 않는다(길이·일부 글자도 돌려주지 않는다).
//       ③ 백업 대상 표와 순서는 DB 의 app_backup_table 한 곳에서 정한다(db/004). 표 내용의 변환(글자 ↔ 열 형식)은 DB 함수가 한다.
//       ④ 백업은 쓴 내용을 시트에서 다시 읽어 대조한 뒤에만 「완료」로 표시한다. 복원은 실행 직전 현재 상태를 「복원전_」 탭에 보관한다.
// 환경 값(Edge Functions → Secrets): GOOGLE_SA_JSON(시스템 전용 열쇠 JSON 전체), BACKUP_SHEET_DAILY·BACKUP_SHEET_WEEKLY(백업 시트 주소 또는 ID), BACKUP_CRON_SECRET(예약 호출 비밀 값, 20자 이상)
// 배포: Supabase 관리 화면 Edge Functions → Via Editor, 함수 이름 backup, 이 파일 내용을 index.ts 에 붙여 넣는다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-backup-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (status, msg) => json(status, { error: msg });

export const NULL_MARK = '\\N';            // 빈 값(null)을 시트에 적는 표시. 빈 문자('')와 구분하기 위함
export const INFO_TAB = '_백업정보';       // 백업 일시·상태·표별 행 수를 적는 탭
export const PRE_PREFIX = '복원전_';       // 복원 직전 상태를 보관하는 탭 이름 앞부분
export const CONFIRM_WORD = '복원';        // 복원 실행 확인 문구
const FILE_LABEL = { daily: '일간 백업', weekly: '주간 백업' };
const CHUNK = 2000;                        // 한 번에 시트로 보내는 행 수
const G = 'https://sheets.googleapis.com/v4/spreadsheets/';

// 시트 주소 또는 ID 에서 ID 만 꺼낸다
export function sheetId(v) { const s = String(v || '').trim(); const m = s.match(/\/d\/([A-Za-z0-9_-]+)/); return m ? m[1] : s; }
// 한국시간 기준 요일(0=일요일)과 표시용 일시
export const kstDay = (d) => new Date(d.getTime() + 9 * 3600 * 1000).getUTCDay();
export const kstText = (d) => new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
// DB 값(글자 또는 null) ↔ 시트 칸
export const toCell = (v) => (v === null || v === undefined ? NULL_MARK : String(v));
export const fromCell = (v) => { const s = v === null || v === undefined ? '' : String(v); return s === NULL_MARK ? null : s; };
const safeEq = (a, b) => { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; };
const a1 = (tab, range) => "'" + String(tab).replace(/'/g, "''") + "'" + (range ? '!' + range : '');

// ── 구글 접속 열쇠(서비스 계정) ─────────────────────────────
const b64url = (buf) => { const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf); let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export async function googleToken(saJson, fetchFn, now = Date.now()) {
  let sa; try { sa = JSON.parse(saJson); } catch (_e) { throw new Error('시스템 전용 열쇠(GOOGLE_SA_JSON)를 읽지 못했습니다. JSON 파일 내용 전체를 그대로 등록했는지 확인해 주세요.'); }
  if (!sa.client_email || !sa.private_key) throw new Error('시스템 전용 열쇠(GOOGLE_SA_JSON)에 client_email 또는 private_key 가 없습니다.');
  const enc = new TextEncoder();
  const head = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const iat = Math.floor(now / 1000);
  const claim = b64url(enc.encode(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3000 })));
  const pem = String(sa.private_key).replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head + '.' + claim)));
  const res = await fetchFn('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + claim + '.' + sig });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new Error('구글 접속 열쇠를 받지 못했습니다: ' + (j.error_description || j.error || ('응답 ' + res.status)));
  return j.access_token;
}

// ── 구글 시트 호출: 실패하면 구글이 반환한 사유를 그대로 올린다 ──
function sheetsApi(token, fetchFn) {
  const call = async (method, url, body) => {
    const res = await fetchFn(url, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      const why = (j.error && (j.error.message || j.error.status)) || ('응답 ' + res.status);
      const hint = res.status === 403 ? ' — 백업 시트를 시스템 전용 열쇠의 메일 주소에 「편집자」로 공유했는지, 구글 클라우드에서 Google Sheets API 를 켰는지 확인해 주세요.' : res.status === 404 ? ' — 백업 시트 주소(ID)가 맞는지 확인해 주세요.' : '';
      throw new Error('구글 시트: ' + why + hint);
    }
    return j;
  };
  return {
    tabs: async (id) => ((await call('GET', G + id + '?fields=' + encodeURIComponent('sheets.properties(sheetId,title)'))).sheets || []).map((s) => s.properties),
    batch: (id, requests) => call('POST', G + id + ':batchUpdate', { requests }),
    clear: (id, ranges) => call('POST', G + id + '/values:batchClear', { ranges }),
    write: (id, range, values) => call('PUT', G + id + '/values/' + encodeURIComponent(range) + '?valueInputOption=RAW', { range, majorDimension: 'ROWS', values }),
    read: async (id, ranges) => {
      const q = ranges.map((r) => 'ranges=' + encodeURIComponent(r)).join('&');
      const j = await call('GET', G + id + '/values:batchGet?' + q + '&valueRenderOption=UNFORMATTED_VALUE&majorDimension=ROWS');
      return (j.valueRanges || []).map((v) => v.values || []);
    },
  };
}
// 탭 묶음 쓰기: 탭이 없으면 만들고, 칸 수를 내용에 맞춘 뒤(이전 내용이 남지 않게) 쓰고, 다시 읽어 대조한다.
// sets: [{tab, cols:[...], rows:[[글자|null,...],...]}]
async function writeTabs(api, id, sets) {
  const have = await api.tabs(id);
  const need = sets.filter((s) => !have.some((h) => h.title === s.tab));
  if (need.length) await api.batch(id, need.map((s) => ({ addSheet: { properties: { title: s.tab } } })));
  const tabs = need.length ? await api.tabs(id) : have;
  await api.clear(id, sets.map((s) => a1(s.tab)));
  await api.batch(id, sets.map((s) => ({ updateSheetProperties: { properties: { sheetId: tabs.find((h) => h.title === s.tab).sheetId, gridProperties: { rowCount: Math.max(s.rows.length + 1, 2), columnCount: Math.max(s.cols.length, 1) } }, fields: 'gridProperties.rowCount,gridProperties.columnCount' } })));
  for (const s of sets) {
    const all = [s.cols.map(String)].concat(s.rows.map((r) => r.map(toCell)));
    for (let i = 0; i < all.length; i += CHUNK) await api.write(id, a1(s.tab, 'A' + (i + 1)), all.slice(i, i + CHUNK));
  }
  const back = await api.read(id, sets.map((s) => a1(s.tab)));
  sets.forEach((s, k) => {
    const got = parseTab(back[k]);
    const bad = diffSet(s, got);
    if (bad) throw new Error(s.tab + ' 탭: 시트에 쓴 내용이 보낸 내용과 다릅니다(' + bad + '). 백업을 완료로 표시하지 않았습니다.');
  });
}
// 시트 탭 내용 → {cols, rows}. 구글은 줄 끝의 빈 칸을 생략하므로 열 수에 맞춰 채운다.
export function parseTab(values) {
  const v = values || []; if (!v.length) return { cols: [], rows: [] };
  const cols = v[0].map((x) => String(x));
  const rows = v.slice(1).map((r) => cols.map((_c, i) => fromCell(r[i])));
  return { cols, rows };
}
function diffSet(sent, got) {
  if (sent.cols.join('\u0001') !== got.cols.join('\u0001')) return '열 이름 줄';
  if (sent.rows.length !== got.rows.length) return '행 수 ' + sent.rows.length + ' → ' + got.rows.length;
  for (let i = 0; i < sent.rows.length; i++) for (let j = 0; j < sent.cols.length; j++) {
    const a = sent.rows[i][j] === undefined ? null : sent.rows[i][j], b = got.rows[i][j];
    if ((a === null ? null : String(a)) !== b) return (i + 2) + '행 ' + sent.cols[j] + ' 열';
  }
  return '';
}
const infoRows = (o) => [['항목', '값'], ['상태', o.state], ['백업 일시', o.at], ['백업 일시(한국시간)', o.at ? kstText(new Date(o.at)) : ''], ['구분', o.kind], ['표별 행 수', JSON.stringify(o.tables || {})], ['안내', '이 파일은 시스템이 덮어씁니다. 직접 수정하지 마십시오.']];
async function writeInfo(api, id, tab, o) {
  const have = await api.tabs(id);
  if (!have.some((h) => h.title === tab)) await api.batch(id, [{ addSheet: { properties: { title: tab } } }]);
  await api.clear(id, [a1(tab)]);
  await api.write(id, a1(tab, 'A1'), infoRows(o));
}
async function readInfo(api, id) {
  const have = await api.tabs(id);
  if (!have.some((h) => h.title === INFO_TAB)) return { state: '', at: '', kind: '', tables: {}, tabs: have.map((h) => h.title) };
  const v = (await api.read(id, [a1(INFO_TAB)]))[0]; const m = {}; v.forEach((r) => { m[String(r[0])] = r[1] === undefined ? '' : String(r[1]); });
  let tables = {}; try { tables = JSON.parse(m['표별 행 수'] || '{}'); } catch (_e) { tables = {}; }
  return { state: m['상태'] || '', at: m['백업 일시'] || '', kind: m['구분'] || '', tables, tabs: have.map((h) => h.title) };
}

export async function handle(req, deps) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail(405, '허용되지 않은 호출 방식입니다.');
  const admin = deps.admin, env = deps.env || {}, fetchFn = deps.fetch || fetch, nowFn = deps.now || (() => new Date());
  let b; try { b = await req.json(); } catch (_e) { return fail(400, '요청 내용을 읽지 못했습니다.'); }
  const action = String((b && b.action) || '');

  // ── 호출자 확인 ──
  let actor = { id: '', name: '시스템' };
  if (action === 'auto') {
    const want = String(env.BACKUP_CRON_SECRET || '').trim(), got = String(req.headers.get('x-backup-secret') || '').trim();
    if (want.length < 20) return fail(503, '예약 호출 비밀 값(BACKUP_CRON_SECRET)이 등록되지 않았거나 20자보다 짧습니다.');
    if (!got || !safeEq(want, got)) return fail(401, '허용되지 않은 호출입니다.');
  } else {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token) return fail(401, '로그인이 필요합니다.');
    const { data: au, error: auErr } = await admin.auth.getUser(token);
    if (auErr || !au || !au.user) return fail(401, '로그인 정보를 확인하지 못했습니다. 다시 로그인해 주세요.');
    const { data: caller, error: cErr } = await admin.from('app_user').select('user_id,user_name,role_code,is_active,must_change_pw').eq('user_id', au.user.id).maybeSingle();
    if (cErr) return fail(500, '호출자 정보를 읽지 못했습니다: ' + cErr.message);
    if (!caller || !caller.is_active || caller.must_change_pw || caller.role_code !== 'ADMIN') return fail(403, '관리자만 실행할 수 있습니다.');
    actor = { id: caller.user_id, name: caller.user_name };
  }

  const files = { daily: sheetId(env.BACKUP_SHEET_DAILY), weekly: sheetId(env.BACKUP_SHEET_WEEKLY) };
  const missing = [];
  if (!String(env.GOOGLE_SA_JSON || '').trim()) missing.push('GOOGLE_SA_JSON');
  if (!files.daily) missing.push('BACKUP_SHEET_DAILY');
  if (!files.weekly) missing.push('BACKUP_SHEET_WEEKLY');
  const setting = async (k) => { const { data } = await admin.from('app_setting').select('setting_value').eq('setting_key', k).maybeSingle(); return data ? String(data.setting_value || '') : ''; };
  const setSetting = async (k, v) => admin.from('app_setting').update({ setting_value: String(v), updated_at: nowFn().toISOString() }).eq('setting_key', k);
  const log = (act, target, after) => admin.from('app_audit_log').insert({ actor_id: actor.id, actor_name: actor.name, action: act, target, before_value: '', after_value: String(after ?? '') });
  const rpc = async (name, args) => { const { data, error } = await admin.rpc(name, args || {}); if (error) throw new Error(error.message || String(error)); return data; };

  // 설정·마지막 결과 조회(구글에 접속하지 않는다)
  if (action === 'status') {
    let last = null; try { last = JSON.parse((await setting('backup_last_result')) || 'null'); } catch (_e) { last = null; }
    return json(200, { ok: true, ready: missing.length === 0, missing, cron_secret_ready: String(env.BACKUP_CRON_SECRET || '').trim().length >= 20, last_ok_at: await setting('backup_last_at'), last });
  }
  if (!['backup', 'auto', 'preview', 'restore'].includes(action)) return fail(400, '알 수 없는 작업입니다: ' + action);
  if (missing.length) return fail(503, '서버 기능의 환경 값이 등록되지 않았습니다: ' + missing.join(', '));

  let api;
  const connect = async () => { if (!api) api = sheetsApi(deps.googleToken ? await deps.googleToken() : await googleToken(env.GOOGLE_SA_JSON, fetchFn, nowFn().getTime()), fetchFn); return api; };

  // ── 백업 ──
  if (action === 'backup' || action === 'auto') {
    const kind = action === 'auto' ? '자동' : '수동', at = nowFn().toISOString();
    const done = []; let counts = {};
    try {
      await connect();
      const list = await rpc('app_backup_list');
      if (!list || !list.length) throw new Error('백업 대상 표 목록(app_backup_table)이 비어 있습니다.');
      const sets = [];
      for (const t of list) { const d = await rpc('app_backup_read', { p_table: t.table_name }); sets.push({ tab: t.table_name, cols: d.cols, rows: d.rows }); counts[t.table_name] = d.rows.length; }
      // 주간 파일: 자동 실행이 일요일(한국시간)일 때, 그리고 주간 파일에 완료된 백업이 아직 없을 때 함께 쓴다
      const targets = ['daily'];
      let weeklyEmpty = false; try { weeklyEmpty = (await readInfo(api, files.weekly)).state !== '완료'; } catch (_e) { weeklyEmpty = false; }
      if ((action === 'auto' && kstDay(nowFn()) === 0) || weeklyEmpty) targets.push('weekly');
      for (const f of targets) {
        await writeInfo(api, files[f], INFO_TAB, { state: '진행 중', at, kind, tables: {} });
        await writeTabs(api, files[f], sets);
        await writeInfo(api, files[f], INFO_TAB, { state: '완료', at, kind, tables: counts });
        done.push(f);
      }
      const total = Object.values(counts).reduce((a, n) => a + n, 0);
      const result = { ok: true, at, kind, files: done, tables: counts };
      await setSetting('backup_last_at', at); await setSetting('backup_last_result', JSON.stringify(result));
      await log('백업', done.map((f) => FILE_LABEL[f]).join(' · '), kind + ' · 표 ' + list.length + '개 · ' + total + '행');
      return json(200, result);
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      const result = { ok: false, at, kind, files: done, tables: counts, error: msg };
      try { await setSetting('backup_last_result', JSON.stringify(result)); await log('백업', done.length ? done.map((f) => FILE_LABEL[f]).join(' · ') + ' 이후 실패' : '실패', kind + ' · 실패: ' + msg.slice(0, 300)); } catch (_e2) { /* 기록 실패는 원래 오류를 가리지 않는다 */ }
      return fail(500, '백업하지 못했습니다: ' + msg);
    }
  }

  const file = String(b.file || '');
  if (!files[file]) return fail(400, '백업 파일을 선택해 주세요(일간 또는 주간).');

  // ── 미리보기: 백업 일시, 표별 현재 행 수와 백업 행 수 ──
  if (action === 'preview') {
    try {
      await connect();
      const info = await readInfo(api, files[file]);
      const list = await rpc('app_backup_list');
      if (info.state !== '완료') return json(200, { ok: true, file, label: FILE_LABEL[file], usable: false, why: info.state === '진행 중' ? '이 파일의 마지막 백업이 끝나지 않았습니다(중간에 실패). 「지금 백업」을 다시 실행하거나 다른 파일을 선택해 주세요.' : '이 파일에는 아직 백업이 없습니다.', tables: [] });
      const tables = list.map((t) => ({ table_name: t.table_name, current: t.rows, backup: info.tabs.includes(t.table_name) ? (info.tables[t.table_name] ?? null) : null }));
      return json(200, { ok: true, file, label: FILE_LABEL[file], usable: true, at: info.at, kind: info.kind, tables });
    } catch (e) { return fail(500, '백업 내용을 확인하지 못했습니다: ' + (e && e.message ? e.message : String(e))); }
  }

  // ── 복원 ──
  if (String(b.confirm || '').trim() !== CONFIRM_WORD) return fail(400, '확인 문구 「' + CONFIRM_WORD + '」을 입력해 주세요.');
  const want = Array.isArray(b.tables) ? [...new Set(b.tables.map(String))] : [];
  if (!want.length) return fail(400, '복원할 표를 선택해 주세요.');
  let applied = false;
  try {
    await connect();
    const list = await rpc('app_backup_list');
    const unknown = want.filter((t) => !list.some((x) => x.table_name === t));
    if (unknown.length) return fail(400, '백업 대상 목록에 없는 표입니다: ' + unknown.join(', '));
    const info = await readInfo(api, files[file]);
    if (info.state !== '완료') return fail(409, '이 파일에는 완료된 백업이 없습니다.');
    const noTab = want.filter((t) => !info.tabs.includes(t));
    if (noTab.length) return fail(409, '백업 파일에 없는 표입니다: ' + noTab.join(', '));
    const order = list.filter((t) => want.includes(t.table_name)).map((t) => t.table_name);
    // ① 백업 내용 읽기(표별 행 수를 백업 정보와 대조)
    const back = await api.read(files[file], order.map((t) => a1(t)));
    const data = {};
    order.forEach((t, k) => { const p = parseTab(back[k]); if (info.tables[t] !== undefined && info.tables[t] !== p.rows.length) throw new Error(t + ' 탭의 행 수(' + p.rows.length + ')가 백업 정보(' + info.tables[t] + ')와 다릅니다. 백업 파일이 수정된 것으로 보입니다.'); data[t] = p; });
    // ② 현재 상태를 「복원전_」 탭에 보관(실패하면 복원하지 않는다)
    const at = nowFn().toISOString(), pre = [], preCounts = {};
    for (const t of order) { const d = await rpc('app_backup_read', { p_table: t }); pre.push({ tab: PRE_PREFIX + t, cols: d.cols, rows: d.rows }); preCounts[t] = d.rows.length; }
    await writeTabs(api, files[file], pre);
    await writeInfo(api, files[file], PRE_PREFIX + '정보', { state: '완료', at, kind: '복원 직전 보관', tables: preCounts });
    // ③ 교체(한 번에 성공하거나 전부 취소). 마지막 백업 결과 값은 복원으로 과거 값이 되지 않게 다시 적는다.
    const keepAt = await setting('backup_last_at'), keepRes = await setting('backup_last_result');
    const res = await rpc('app_restore_tables', { p_data: data });
    applied = true;
    if (order.includes('app_setting')) { await setSetting('backup_last_at', keepAt); await setSetting('backup_last_result', keepRes); }
    // ④ 백업에 없어 지워진 직원의 로그인 계정 정리(같은 직원 ID 를 다시 발급할 수 있게). 실패해도 복원 결과는 유지한다.
    const removed = [];
    for (const u of (res.removed || [])) { let ok = false; try { const { error } = await admin.auth.admin.deleteUser(u.user_id); ok = !error; } catch (_e) { ok = false; } removed.push({ login_id: u.login_id, account_deleted: ok }); }
    // ⑤ 복원 후 행 수 대조
    const after = await rpc('app_backup_list');
    const reissue = res.reissue || [];
    const tables = order.map((t) => { const now = (after.find((x) => x.table_name === t) || {}).rows; const exp = data[t].rows.length - (t === 'app_user' ? reissue.length : 0); return { table_name: t, before: preCounts[t], backup: data[t].rows.length, after: now, match: now === exp }; });
    await log('복원', FILE_LABEL[file] + ' (' + kstText(new Date(info.at)) + ')', order.join(', ') + (reissue.length ? ' · 계정 재발급 필요 ' + reissue.length + '명' : '') + (removed.length ? ' · 백업에 없는 계정 삭제 ' + removed.length + '명' : ''));
    return json(200, { ok: true, file, label: FILE_LABEL[file], backup_at: info.at, tables, reissue, removed, self_removed: !!actor.id && (res.removed || []).some((u) => u.user_id === actor.id) });
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    if (applied) {   // 표는 이미 백업 내용으로 교체됐고, 그 뒤의 정리·대조 단계에서 실패한 경우
      try { await log('복원', FILE_LABEL[file], '표 교체 완료, 이후 단계 실패: ' + msg.slice(0, 300)); } catch (_e2) { /* 기록 실패는 원래 오류를 가리지 않는다 */ }
      return fail(500, '표는 백업 내용으로 교체했으나 이후 확인 단계에서 실패했습니다. 사용자 관리와 권한관리 화면에서 결과를 확인해 주세요: ' + msg);
    }
    try { await log('복원', FILE_LABEL[file] + ' 실패', '실패(변경 없음): ' + msg.slice(0, 300)); } catch (_e2) { /* 기록 실패는 원래 오류를 가리지 않는다 */ }
    return fail(500, '복원하지 못했습니다(DB 는 변경되지 않았습니다): ' + msg);
  }
}

if (typeof Deno !== 'undefined' && Deno.serve) {
  Deno.serve((req) => {
    const admin = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
    const env = { GOOGLE_SA_JSON: Deno.env.get('GOOGLE_SA_JSON'), BACKUP_SHEET_DAILY: Deno.env.get('BACKUP_SHEET_DAILY'), BACKUP_SHEET_WEEKLY: Deno.env.get('BACKUP_SHEET_WEEKLY'), BACKUP_CRON_SECRET: Deno.env.get('BACKUP_CRON_SECRET') };
    return handle(req, { admin, env }).catch((e) => fail(500, '서버 기능 오류: ' + (e && e.message ? e.message : String(e))));
  });
}
