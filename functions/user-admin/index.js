// @ts-nocheck
// HFC 서버 기능 user-admin v4.0.0 — 직원 계정 발급·비밀번호 초기화·사용 중지/재개·역할 변경·이름 수정
// 근거: Phase 1 설계서 auth-permission-phase1-design v0.1 §6.3·§6.4 (승인 2026-12-28)
// 원칙: ① 호출자의 로그인 정보를 확인해 사용 중인 관리자일 때만 실행한다(self_pw_done 만 본인 호출 허용).
//       ② 모든 작업을 관리 기록(app_audit_log)에 남긴다. ③ 서버용 키는 Supabase 가 주는 환경 값으로만 쓰고 응답·기록에 남기지 않는다.
//       ④ 임시 비밀번호는 응답으로 한 번만 돌려주고 어디에도 저장하지 않는다.
// 배포: Supabase 관리 화면 Edge Functions → Via Editor, 함수 이름 user-admin, 이 파일 내용을 index.ts 에 붙여 넣는다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0';

const LOGIN_DOMAIN = 'hfc.internal';   // js/sb.js 의 SB_LOGIN_DOMAIN 과 같은 값
const ID_RE = /^[a-z][a-z0-9]{3,19}$/;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (status, msg) => json(status, { error: msg });

// 임시 비밀번호: 영문 대소문자·숫자 12자(헷갈리는 글자 0 O 1 l I 제외), 영문과 숫자를 반드시 포함
export function tempPassword() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz', D = '23456789', ALL = A + D;
  const pick = (set) => set[crypto.getRandomValues(new Uint32Array(1))[0] % set.length];
  const ch = [pick(A), pick(D)];
  while (ch.length < 12) ch.push(pick(ALL));
  for (let i = ch.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [ch[i], ch[j]] = [ch[j], ch[i]]; }
  return ch.join('');
}

export async function handle(req, deps) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail(405, '허용되지 않은 호출 방식입니다.');
  const admin = deps.admin;
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return fail(401, '로그인이 필요합니다.');
  const { data: au, error: auErr } = await admin.auth.getUser(token);
  if (auErr || !au || !au.user) return fail(401, '로그인 정보를 확인하지 못했습니다. 다시 로그인해 주세요.');
  const callerId = au.user.id;
  const { data: caller, error: cErr } = await admin.from('app_user').select('user_id,login_id,user_name,role_code,is_active,must_change_pw').eq('user_id', callerId).maybeSingle();
  if (cErr) return fail(500, '호출자 정보를 읽지 못했습니다: ' + cErr.message);
  if (!caller || !caller.is_active) return fail(403, '사용 중인 계정이 아닙니다.');

  let b; try { b = await req.json(); } catch (_e) { return fail(400, '요청 내용을 읽지 못했습니다.'); }
  const action = String((b && b.action) || '');
  const log = (act, target, before, after) => admin.from('app_audit_log').insert({ actor_id: callerId, actor_name: caller.user_name, action: act, target, before_value: String(before ?? ''), after_value: String(after ?? '') });
  const now = () => new Date().toISOString();

  // 본인: 비밀번호 변경 완료 처리(최초 로그인·초기화 직후)
  if (action === 'self_pw_done') {
    const { error } = await admin.from('app_user').update({ must_change_pw: false, updated_at: now() }).eq('user_id', callerId);
    if (error) return fail(500, '변경 완료 처리를 하지 못했습니다: ' + error.message);
    return json(200, { ok: true });
  }

  // 이하 관리자 전용
  if (caller.role_code !== 'ADMIN' || caller.must_change_pw) return fail(403, '관리자만 실행할 수 있습니다.');
  const roleOk = async (code) => { const { data } = await admin.from('app_role').select('role_code,role_name,is_active').eq('role_code', code).maybeSingle(); return data && data.is_active ? data : null; };
  const target = async (uid) => { const { data } = await admin.from('app_user').select('user_id,login_id,user_name,role_code,is_active,memo').eq('user_id', String(uid || '')).maybeSingle(); return data || null; };
  const activeAdmins = async () => { const { data } = await admin.from('app_user').select('user_id').eq('role_code', 'ADMIN').eq('is_active', true); return (data || []).length; };
  // 기존 로그인 종료. 실패해도 작업 자체는 막지 않는다(사용 중지·비밀번호 변경 전 계정은 DB 규칙이 데이터 접근을 막는다).
  const endSessions = async (uid) => { try { const { error } = await admin.rpc('app_end_sessions', { p_uid: uid }); return !error; } catch (_e) { return false; } };
  // 보호 규칙(BR-AU-03·04): 본인 계정, 마지막 관리자는 중지·역할 변경 불가
  const guard = async (t) => {
    if (t.user_id === callerId) return '본인 계정은 중지하거나 역할을 변경할 수 없습니다.';
    if (t.role_code === 'ADMIN' && t.is_active && (await activeAdmins()) <= 1) return '사용 중인 관리자가 1명이면 중지하거나 역할을 변경할 수 없습니다.';
    return '';
  };

  if (action === 'create') {
    const id = String(b.login_id || '').trim().toLowerCase(), name = String(b.user_name || '').trim(), memo = String(b.memo || '').trim();
    if (!ID_RE.test(id)) return fail(400, '직원 ID는 영문 소문자로 시작하는 영문 소문자·숫자 4~20자여야 합니다.');
    if (!name) return fail(400, '이름을 입력해 주세요.');
    const role = await roleOk(b.role_code); if (!role) return fail(400, '사용할 수 없는 역할입니다.');
    const { data: dup } = await admin.from('app_user').select('user_id').eq('login_id', id).maybeSingle();
    if (dup) return fail(409, '이미 등록된 직원 ID입니다. 중지된 계정의 ID도 다시 사용할 수 없습니다.');
    const pw = tempPassword();
    const { data: cu, error: cuErr } = await admin.auth.admin.createUser({ email: id + '@' + LOGIN_DOMAIN, password: pw, email_confirm: true });
    if (cuErr || !cu || !cu.user) return fail(500, '로그인 계정을 만들지 못했습니다: ' + ((cuErr && cuErr.message) || '원인 미확인'));
    const { error: insErr } = await admin.from('app_user').insert({ user_id: cu.user.id, login_id: id, user_name: name, role_code: role.role_code, memo, must_change_pw: true });
    if (insErr) {   // 사용자 행을 넣지 못하면 방금 만든 로그인 계정을 지워 반쪽 계정이 남지 않게 한다
      await admin.auth.admin.deleteUser(cu.user.id);
      return fail(500, '사용자 정보를 저장하지 못했습니다: ' + insErr.message);
    }
    await log('계정 발급', id, '', name + ' · ' + role.role_name);
    return json(200, { ok: true, user_id: cu.user.id, temp_password: pw });
  }

  const t = await target(b.user_id);
  if (!t) return fail(404, '대상 직원을 찾지 못했습니다.');

  if (action === 'update_info') {
    const name = String(b.user_name || '').trim(), memo = String(b.memo || '').trim();
    if (!name) return fail(400, '이름을 입력해 주세요.');
    const { error } = await admin.from('app_user').update({ user_name: name, memo, updated_at: now() }).eq('user_id', t.user_id);
    if (error) return fail(500, '저장하지 못했습니다: ' + error.message);
    if (name !== t.user_name) await log('이름 변경', t.login_id, t.user_name, name);
    return json(200, { ok: true });
  }

  if (action === 'set_role') {
    const g = await guard(t); if (g) return fail(409, g);
    const role = await roleOk(b.role_code); if (!role) return fail(400, '사용할 수 없는 역할입니다.');
    if (role.role_code === t.role_code) return json(200, { ok: true });
    const { error } = await admin.from('app_user').update({ role_code: role.role_code, updated_at: now() }).eq('user_id', t.user_id);
    if (error) return fail(500, '변경하지 못했습니다: ' + error.message);
    await log('역할 변경', t.login_id, t.role_code, role.role_code);
    return json(200, { ok: true });
  }

  if (action === 'reset_pw') {
    if (t.user_id === callerId) return fail(409, '본인 비밀번호는 「내 계정」에서 변경해 주세요.');
    if (!t.is_active) return fail(409, '중지된 계정입니다. 먼저 사용을 재개해 주세요.');
    const pw = tempPassword();
    const { error: pErr } = await admin.auth.admin.updateUserById(t.user_id, { password: pw });
    if (pErr) return fail(500, '비밀번호를 초기화하지 못했습니다: ' + pErr.message);
    const { error } = await admin.from('app_user').update({ must_change_pw: true, updated_at: now() }).eq('user_id', t.user_id);
    if (error) return fail(500, '초기화 상태를 저장하지 못했습니다: ' + error.message);
    const ended = await endSessions(t.user_id);
    await log('비밀번호 초기화', t.login_id, '', ended ? '' : '기존 로그인 종료 미확인');
    return json(200, { ok: true, temp_password: pw, sessions_ended: ended });
  }

  if (action === 'set_active') {
    const on = b.is_active === true;
    if (on === !!t.is_active) return json(200, { ok: true });
    if (!on) {
      const g = await guard(t); if (g) return fail(409, g);
      // ① 데이터 접근 즉시 차단 ② 신규 로그인·세션 연장 차단
      const { error } = await admin.from('app_user').update({ is_active: false, deactivated_at: now(), updated_at: now() }).eq('user_id', t.user_id);
      if (error) return fail(500, '중지하지 못했습니다: ' + error.message);
      const { error: bErr } = await admin.auth.admin.updateUserById(t.user_id, { ban_duration: '876000h' });
      await endSessions(t.user_id);
      await log('사용 중지', t.login_id, '사용', bErr ? '중지(로그인 계정 정지 실패: ' + bErr.message + ')' : '중지');
      if (bErr) return fail(500, '데이터 접근은 차단했으나 로그인 계정을 정지하지 못했습니다: ' + bErr.message);
      return json(200, { ok: true });
    }
    // 재개: 정지 해제 + 비밀번호 초기화(재입사자는 새 비밀번호로 시작)
    const pw = tempPassword();
    const { error: uErr } = await admin.auth.admin.updateUserById(t.user_id, { ban_duration: 'none', password: pw });
    if (uErr) return fail(500, '로그인 계정을 다시 열지 못했습니다: ' + uErr.message);
    const { error } = await admin.from('app_user').update({ is_active: true, deactivated_at: null, must_change_pw: true, updated_at: now() }).eq('user_id', t.user_id);
    if (error) return fail(500, '재개하지 못했습니다: ' + error.message);
    await log('사용 재개', t.login_id, '중지', '사용');
    return json(200, { ok: true, temp_password: pw });
  }

  return fail(400, '알 수 없는 작업입니다: ' + action);
}

if (typeof Deno !== 'undefined' && Deno.serve) {
  Deno.serve((req) => {
    const admin = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
    return handle(req, { admin }).catch((e) => fail(500, '서버 기능 오류: ' + (e && e.message ? e.message : String(e))));
  });
}
