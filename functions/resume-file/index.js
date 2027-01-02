// @ts-nocheck
// HFC 서버 기능 resume-file v5.4.0 — 화면에서 올린 이력서를 구글 스크립트를 거쳐 드라이브 New 폴더에 저장한다
// 근거: 인력의뢰 빠른 처리 설계안 v0.2 §5.4 · §6.4.1 · §6.6 (B-1, 승인 2027-01-02)
// 원칙: ① 호출자의 로그인 정보와 인력 「보기·수정」 권한을 확인한 뒤에만 실행한다. 공개용 키만으로는 실행되지 않는다.
//       ② 스크립트 주소와 비밀 값은 서버 기능의 환경 값으로만 쓰고 응답 · 기록에 남기지 않는다.
//       ③ 저장만 한다. 드라이브의 파일을 읽거나 옮기거나 지우는 기능은 없다. 이력서 파일 기록(hr_person_file)은 화면이 사용자의 권한으로 저장한다.
//       ④ 올린 사람과 일시를 관리 기록(app_audit_log)에 남긴다. 파일 이름에는 후보자의 이름이 들어 있을 수 있어 기록에는 드라이브 파일 번호만 적는다.
// 환경 값(Edge Functions → Secrets): RESUME_SCRIPT_URL(웹 앱 주소, /exec 로 끝남), RESUME_SCRIPT_SECRET(스크립트의 setup 이 만든 비밀 값),
//                                   RESUME_EXT_ADD(선택 — 더 받을 형식. 예: hwp,hwpx. 아래 KNOWN 에 있는 형식만 더할 수 있다)
// 배포: Supabase 관리 화면 Edge Functions → Via Editor, 함수 이름 resume-file, 이 파일 내용을 index.ts 에 붙여 넣는다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (status, msg) => json(status, { error: msg });

export const MAX_MB = 10, MAX_BYTES = MAX_MB * 1024 * 1024;
const WAIT_MS = 110000;   // 스크립트의 응답을 기다리는 시간. 서버 기능의 응답 한도(150초)보다 짧게 둔다
// 받을 수 있는 형식: 확장자 → [파일 첫 부분의 모양, 파일 종류]. 모양이 다르면 확장자만 바꾼 파일이거나 문서 보안이 걸린 파일이어서 읽을 수 없다.
const KNOWN = {
  pdf: ['pdf', 'application/pdf'],
  docx: ['zip', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  doc: ['doc', 'application/msword'],
  pptx: ['zip', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  ppt: ['ole', 'application/vnd.ms-powerpoint'],
  hwp: ['ole', 'application/x-hwp'],
  hwpx: ['zip', 'application/hwp+zip'],
};
const DEFAULT_EXT = ['pdf', 'docx', 'doc', 'pptx'];
export const extList = (env) => [...new Set(DEFAULT_EXT.concat(String(env.RESUME_EXT_ADD || '').toLowerCase().split(/[\s,]+/).map((x) => x.replace(/^\./, '')).filter((x) => KNOWN[x])))];
export const extOf = (name) => { const m = /\.([A-Za-z0-9]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
// 드라이브에 저장할 이름: 줄바꿈 · 경로 글자를 빼고 길이를 줄인다(확장자는 남긴다). 맥 · 아이폰에서 온 풀어쓴 한글은 모아 쓴다.
export function cleanName(name) {
  const s = String(name || '').normalize('NFC').replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim(), e = extOf(s);
  const base = e ? s.slice(0, -(e.length + 1)) : s; return (base.trim().slice(0, 120) || '이력서') + (e ? '.' + e : '');
}
export function looksLike(kind, u) {
  const at = (...b) => b.every((x, i) => u[i] === x), zip = at(0x50, 0x4b, 0x03, 0x04), ole = at(0xd0, 0xcf, 0x11, 0xe0);
  if (kind === 'zip') return zip;
  if (kind === 'ole') return ole;
  if (kind === 'doc') return ole || zip || at(0x7b, 0x5c, 0x72, 0x74, 0x66);   // 워드 · 확장자만 doc 인 docx · 서식 있는 글({\rtf)
  if (kind === 'pdf') { for (let i = 0; i < Math.min(1024, u.length - 3); i++) if (u[i] === 0x25 && u[i + 1] === 0x50 && u[i + 2] === 0x44 && u[i + 3] === 0x46) return true; }
  return false;
}
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
function decode(b64) { if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(b64); const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

// 환경 값 확인: 사유가 비어 있으면 준비가 끝난 상태
export function notReady(env) {
  const url = String(env.RESUME_SCRIPT_URL || '').trim(), sec = String(env.RESUME_SCRIPT_SECRET || '').trim();
  if (!url && !sec) return '구글 스크립트가 아직 등록되지 않았습니다.';
  if (!url) return '스크립트 주소(RESUME_SCRIPT_URL)가 등록되지 않았습니다.';
  if (!/^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/.test(url)) return '스크립트 주소(RESUME_SCRIPT_URL)가 웹 앱 주소가 아닙니다. /exec 로 끝나는 주소를 등록해 주세요.';
  if (!sec) return '비밀 값(RESUME_SCRIPT_SECRET)이 등록되지 않았습니다.';
  return '';
}
const SCRIPT_MSG = {
  secret: '구글 스크립트의 비밀 값과 등록한 값이 다릅니다. Supabase 의 RESUME_SCRIPT_SECRET 을 확인해 주세요.',
  setup: '구글 스크립트에서 setup 을 실행하지 않았습니다.',
  folder: '드라이브에서 New 폴더를 찾지 못했습니다. 구글 스크립트의 setup 을 다시 실행해 주세요.',
  busy: '다른 파일을 저장하는 중입니다. 잠시 뒤 다시 올려 주세요.',
  broken: '전송 중에 파일 내용이 바뀌었습니다. 다시 올려 주세요.',
};
// 스크립트 호출. 구글은 결과를 다른 주소로 넘겨서 돌려주므로 따라간다(redirect: follow). 실패하면 원인별 사유를 올린다.
async function callScript(env, body, fetchFn) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), WAIT_MS);
  let res, text;
  try {
    res = await fetchFn(String(env.RESUME_SCRIPT_URL).trim(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, secret: String(env.RESUME_SCRIPT_SECRET).trim() }), redirect: 'follow', signal: ac.signal });
    text = await res.text();
  } catch (_e) { throw new Error(ac.signal.aborted ? '구글 스크립트의 응답이 늦어 저장 여부를 확인하지 못했습니다. 다시 올려 주세요. 이미 저장된 파일은 또 만들지 않습니다.' : '구글 스크립트에 연결하지 못했습니다. 잠시 뒤 다시 올려 주세요.'); }
  finally { clearTimeout(t); }
  let j = null; try { j = JSON.parse(text); } catch (_e) { /* 아래에서 원인을 나눈다 */ }
  if (j && j.ok) return j;
  if (j) throw new Error(SCRIPT_MSG[j.code] || '구글 스크립트가 저장하지 못했습니다: ' + String(j.msg || '원인 미확인').slice(0, 200));
  if (res.status === 404) throw new Error('구글 스크립트를 찾지 못했습니다. 등록한 주소가 지금 배포한 웹 앱의 주소인지 확인해 주세요.');
  if (/Authorization is required|승인이 필요|권한이 필요/.test(text.slice(0, 20000))) throw new Error('구글 스크립트의 드라이브 이용 허용이 풀렸습니다. 스크립트에서 setup 을 다시 실행해 허용해 주세요.');
  if (res.status === 401 || res.status === 403 || /accounts\.google\.com|ServiceLogin/.test(String(res.url || '') + text.slice(0, 20000))) throw new Error('구글 스크립트가 로그인을 요구합니다. 웹 앱 배포의 액세스 권한을 「모든 사용자」로 바꿔 주세요.');
  throw new Error('구글 스크립트가 알 수 없는 응답을 보냈습니다(응답 ' + res.status + '). 스크립트에서 setup 을 다시 실행해 보고, 같으면 스크립트의 실행 기록을 확인해 주세요.');
}

export async function handle(req, deps) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail(405, '허용되지 않은 호출 방식입니다.');
  const admin = deps.admin, env = deps.env || {}, fetchFn = deps.fetch || fetch;
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return fail(401, '로그인이 필요합니다.');
  const { data: au, error: auErr } = await admin.auth.getUser(token);
  if (auErr || !au || !au.user) return fail(401, '로그인 정보를 확인하지 못했습니다. 다시 로그인해 주세요.');
  const { data: caller, error: cErr } = await admin.from('app_user').select('user_id,user_name,role_code,is_active,must_change_pw').eq('user_id', au.user.id).maybeSingle();
  if (cErr) return fail(500, '호출자 정보를 읽지 못했습니다: ' + cErr.message);
  if (!caller || !caller.is_active) return fail(403, '사용 중인 계정이 아닙니다.');
  if (caller.must_change_pw) return fail(403, '비밀번호를 먼저 변경해 주세요.');
  const isAdmin = caller.role_code === 'ADMIN';
  if (!isAdmin) {   // DB 함수 app_can('G-HR','E') 과 같은 판정
    const { data: pm, error: pErr } = await admin.from('app_role_perm').select('perm_level').eq('role_code', caller.role_code).eq('group_code', 'G-HR').maybeSingle();
    if (pErr) return fail(500, '권한을 확인하지 못했습니다: ' + pErr.message);
    if (!pm || pm.perm_level !== 'E') return fail(403, '인력 화면의 수정 권한이 없습니다.');
  }
  // 너무 큰 요청은 읽기 전에 거절한다(base64 는 원래 크기의 4/3)
  if (Number(req.headers.get('Content-Length') || 0) > MAX_BYTES * 1.4) return fail(413, '파일이 ' + MAX_MB + 'MB보다 큽니다.');
  let b; try { b = await req.json(); } catch (_e) { return fail(400, '요청 내용을 읽지 못했습니다.'); }
  const action = String((b && b.action) || ''), why = notReady(env), ext = extList(env);

  if (action === 'status') return json(200, { ok: true, ready: !why, why, ext, max_mb: MAX_MB });
  if (why) return fail(503, why);
  if (action === 'check') {
    if (!isAdmin) return fail(403, '관리자만 실행할 수 있습니다.');
    try { const r = await callScript(env, { action: 'check' }, fetchFn); return json(200, { ok: true, folder: String(r.folder || '') }); } catch (e) { return fail(502, e.message); }
  }
  if (action !== 'upload') return fail(400, '알 수 없는 작업입니다.');

  const order = String(b.order_id || ''), name = cleanName(b.name), e = extOf(name), data = String(b.data || '');
  if (!/^ORD-\d{4,8}$/.test(order)) return fail(400, '발송 번호가 올바르지 않습니다.');
  if (!ext.includes(e)) return fail(400, '받을 수 없는 형식입니다. ' + ext.join(', ') + ' 파일을 올려 주세요.');
  if (data.length * 0.75 > MAX_BYTES + 3) return fail(413, '파일이 ' + MAX_MB + 'MB보다 큽니다.');
  let u; try { u = decode(data); } catch (_e) { return fail(400, '파일 내용을 읽지 못했습니다.'); }
  if (!u.length) return fail(400, '빈 파일입니다.');
  if (u.length > MAX_BYTES) return fail(413, '파일이 ' + MAX_MB + 'MB보다 큽니다.');
  if (!looksLike(KNOWN[e][0], u)) return fail(400, '파일 내용이 ' + e + ' 형식이 아닙니다. 문서 보안이 걸려 있거나 손상된 파일인지 확인해 주세요.');
  const { data: od, error: oErr } = await admin.from('hr_search_order').select('order_id').eq('order_id', order).maybeSingle();
  if (oErr) return fail(500, '발송 기록을 확인하지 못했습니다: ' + oErr.message);
  if (!od) return fail(404, '발송 기록을 찾지 못했습니다. 새로고침한 뒤 다시 올려 주세요.');
  const hash = hex(await crypto.subtle.digest('SHA-256', u)), hash16 = hash.slice(0, 16);
  // 이미 받은 이력서: 내용이 같은 파일 기록이 있으면 올리지 않는다(취소한 기록은 세지 않는다)
  const { data: dup, error: dErr } = await admin.from('hr_person_file').select('file_id,parse_status').eq('file_hash', hash16);
  if (dErr) return fail(500, '이미 받은 이력서인지 확인하지 못했습니다: ' + dErr.message);
  const old = (dup || []).find((x) => x.parse_status !== '처리종료'); if (old) return json(200, { ok: true, dup: old.file_id });

  let r; try { r = await callScript(env, { action: 'save', name: order + '_' + name, mime: KNOWN[e][1], hash, data }, fetchFn); } catch (err) { return fail(502, err.message); }
  const id = String(r.id || ''); if (!/^[\w-]{10,}$/.test(id)) return fail(502, '저장한 파일의 번호를 받지 못했습니다. 다시 올려 주세요. 이미 저장된 파일은 또 만들지 않습니다.');
  // 기록을 남기지 못해도 저장은 끝났으므로 결과를 돌려준다
  let logged = true; try { const { error } = await admin.from('app_audit_log').insert({ actor_id: caller.user_id, actor_name: caller.user_name, action: '이력서 올리기', target: order, before_value: '', after_value: id }); logged = !error; } catch (_e) { logged = false; }
  return json(200, { ok: true, drive_file_id: id, drive_url: 'https://drive.google.com/file/d/' + id + '/view', file_name: order + '_' + name, file_hash: hash16, existed: !!r.existed, logged });
}

if (typeof Deno !== 'undefined' && Deno.serve) {
  Deno.serve((req) => {
    const admin = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
    const env = { RESUME_SCRIPT_URL: Deno.env.get('RESUME_SCRIPT_URL'), RESUME_SCRIPT_SECRET: Deno.env.get('RESUME_SCRIPT_SECRET'), RESUME_EXT_ADD: Deno.env.get('RESUME_EXT_ADD') };
    return handle(req, { admin, env }).catch((e) => fail(500, '서버 기능 오류: ' + (e && e.message ? e.message : String(e))));
  });
}
