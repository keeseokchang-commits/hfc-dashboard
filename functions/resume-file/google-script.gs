// HFC 이력서 저장 스크립트 v5.4.0 — 구글 드라이브 HFC_human_resource 의 New 폴더에 이력서 파일을 저장한다
// 근거: 인력의뢰 빠른 처리 설계안 v0.2 §6.4.1 · §6.6 (B-1, 승인 2027-01-02)
// 설치: script.google.com 의 새 프로젝트에 이 내용을 붙여 넣고 setup 을 한 번 실행한 뒤, 웹 앱으로 배포한다(실행 계정 「나」, 액세스 권한 「모든 사용자」). 순서는 배포 안내서를 따른다.
// 원칙: ① 비밀 값이 맞는 요청만 처리한다. 비밀 값은 이 프로젝트의 스크립트 속성에만 있고 소스에는 적지 않는다.
//       ② 저장만 한다. 파일의 목록 · 내용을 돌려주거나 파일을 옮기고 지우는 기능은 없다.
//       ③ 같은 파일을 다시 보내면 새로 만들지 않고 이미 저장한 파일의 번호를 돌려준다(응답이 끊긴 뒤 다시 올려도 두 번 저장되지 않는다).
var PARENT_NAME = 'HFC_human_resource', FOLDER_NAME = 'New', MAX_BYTES = 10 * 1024 * 1024, HASH_TAG = 'hfc-hash:';

// 처음 한 번 실행: 저장할 폴더를 찾고 비밀 값을 만든다. 다시 실행해도 비밀 값은 바뀌지 않는다.
function setup() {
  var props = PropertiesService.getScriptProperties(), found = [], parents = DriveApp.getFoldersByName(PARENT_NAME);
  while (parents.hasNext()) {
    var p = parents.next(); if (p.isTrashed()) continue;
    var subs = p.getFoldersByName(FOLDER_NAME);
    while (subs.hasNext()) { var s = subs.next(); if (!s.isTrashed()) found.push(s); }
  }
  if (found.length !== 1) throw new Error(found.length ? PARENT_NAME + ' 안의 ' + FOLDER_NAME + ' 폴더가 ' + found.length + '개입니다. 쓰지 않는 폴더의 이름을 바꾼 뒤 다시 실행해 주세요.' : '드라이브에서 ' + PARENT_NAME + ' 안의 ' + FOLDER_NAME + ' 폴더를 찾지 못했습니다.');
  props.setProperty('FOLDER_ID', found[0].getId());
  if (!props.getProperty('SECRET')) props.setProperty('SECRET', newSecret_());
  Logger.log('저장할 폴더를 찾았습니다: ' + PARENT_NAME + ' > ' + FOLDER_NAME);
  Logger.log('비밀 값(Supabase 의 RESUME_SCRIPT_SECRET 에 넣습니다): ' + props.getProperty('SECRET'));
}
// 비밀 값이 알려졌을 때 실행: 새 비밀 값을 만든다. Supabase 의 값도 함께 바꿔야 다시 저장된다.
function resetSecret() {
  var v = newSecret_(); PropertiesService.getScriptProperties().setProperty('SECRET', v);
  Logger.log('새 비밀 값(Supabase 의 RESUME_SCRIPT_SECRET 을 이 값으로 바꿉니다): ' + v);
}
function newSecret_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }

function doPost(e) {
  try { return out_(handle_(JSON.parse(e.postData.contents))); }
  catch (err) { return out_({ ok: false, code: 'error', msg: String(err && err.message || err) }); }
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function handle_(b) {
  var props = PropertiesService.getScriptProperties(), secret = props.getProperty('SECRET');
  if (!secret) return { ok: false, code: 'setup', msg: 'setup 을 실행하지 않았습니다.' };
  if (!b || typeof b.secret !== 'string' || b.secret !== secret) return { ok: false, code: 'secret', msg: '비밀 값이 다릅니다.' };
  var folder;
  try { folder = DriveApp.getFolderById(props.getProperty('FOLDER_ID')); if (folder.isTrashed()) throw new Error('휴지통'); }
  catch (err) { return { ok: false, code: 'folder', msg: 'New 폴더를 찾지 못했습니다.' }; }
  if (b.action === 'check') return { ok: true, folder: folder.getName() };
  if (b.action !== 'save') return { ok: false, code: 'action', msg: '알 수 없는 요청입니다.' };
  var name = String(b.name || ''), hash = String(b.hash || ''), bytes = Utilities.base64Decode(String(b.data || ''));
  if (!name || !/^[0-9a-f]{64}$/.test(hash) || !bytes.length) return { ok: false, code: 'input', msg: '파일 내용이 비어 있습니다.' };
  if (bytes.length > MAX_BYTES) return { ok: false, code: 'size', msg: '파일이 10MB보다 큽니다.' };
  if (sha256_(bytes) !== hash) return { ok: false, code: 'broken', msg: '전송 중에 파일 내용이 바뀌었습니다.' };
  // 같은 파일을 동시에 두 번 보내도 하나만 만든다
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, code: 'busy', msg: '다른 파일을 저장하는 중입니다.' };
  try {
    var same = folder.getFilesByName(name);
    while (same.hasNext()) { var f = same.next(); if (!f.isTrashed() && sameFile_(f, hash, bytes.length)) return { ok: true, id: f.getId(), name: f.getName(), existed: true }; }
    var made = folder.createFile(Utilities.newBlob(bytes, String(b.mime || 'application/octet-stream'), name));
    try { made.setDescription(HASH_TAG + hash); } catch (err) { /* 표시를 남기지 못해도 저장은 끝났다. 다음에는 내용을 비교한다 */ }
    return { ok: true, id: made.getId(), name: made.getName(), existed: false };
  } finally { lock.releaseLock(); }
}
function sameFile_(f, hash, size) {
  var d = String(f.getDescription() || ''); if (d.indexOf(HASH_TAG) === 0) return d === HASH_TAG + hash;
  return f.getSize() === size && sha256_(f.getBlob().getBytes()) === hash;
}
function sha256_(bytes) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes).map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join(''); }
