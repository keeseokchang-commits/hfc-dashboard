// tests/src_phase5.js — Phase 5 글자 검사(설계서 phase5-google-login-removal-design v0.1 §7, AT-P5-01 · 02 · 03).
// 화면 소스(html · js/)에 구글 접속 코드와 삭제한 함수 · 파일 이름이 남아 있지 않은지 확인한다. 서버 기능(functions/)과 시험(tests/)은 대상이 아니다.
const fs=require('fs'), path=require('path'); const ROOT=path.join(__dirname,'..');
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const htmls=fs.readdirSync(ROOT).filter(f=>f.endsWith('.html')), jss=fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js')).map(f=>'js/'+f);
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
// 주석을 뺀 코드(줄 주석 · 블록 주석 · html 주석). 주소 안의 // 는 남긴다.
const code=f=>read(f).replace(/<!--[\s\S]*?-->/g,'').replace(/\/\*[\s\S]*?\*\//g,'').split('\n').map(l=>l.replace(/(^|[^:'"`\\])\/\/.*$/,'$1')).join('\n');
const hits=(re,allow)=>{ const out=[]; htmls.concat(jss).forEach(f=>{ code(f).split('\n').forEach((l,i)=>{ if(re.test(l)&&!(allow&&allow(f,l))) out.push(f+':'+(i+1)); }); }); return out; };

// AT-P5-01 구글 주소: 보관용 구글 시트 링크(js/common.js ARCHIVE_SHEET_URL) 한 줄만 허용한다.
let h=hits(/accounts\.google\.com|googleapis\.com|gsi\/client|gstatic\.com|googleusercontent\.com/);
chk(h.length===0,'AT-P5-01 구글 로그인 · 구글 API 주소가 화면 소스에 0건'+(h.length?' — '+h.join(', '):''));
h=hits(/google\.com/,(f,l)=>f==='js/common.js'&&/^const ARCHIVE_SHEET_URL='https:\/\/docs\.google\.com\/spreadsheets\/d\/[^']+\/edit';/.test(l));
chk(h.length===0,'AT-P5-01 구글 주소는 보관용 구글 시트 링크 한 줄뿐'+(h.length?' — '+h.join(', '):''));
chk((read('settings.html').match(/ARCHIVE_SHEET_URL/g)||[]).length===1&&htmls.concat(jss).filter(f=>f!=='js/common.js'&&f!=='settings.html'&&/ARCHIVE_SHEET_URL/.test(code(f))).length===0,'보관용 구글 시트 주소는 설정 화면의 링크에만 쓴다(화면이 읽지 않는다)');

// AT-P5-02 삭제한 함수 · 값 이름
const gone=['authReady','authFetch','authLogin','authSilent','authOnToken','authGrantDrive','authHasDrive','authGDone','authMkClient','gsiReady','signIn','initOAuth','accessToken','tokenClient','gOk',
  'fetchSheetRaw','ensureSheet','writeGuard','dbAfterRead','SHEETS_ID','CLIENT_ID','API_KEY','SHEETS_BASE','DRIVE_SCOPE','driveHas','driveList','driveUpload','driveMove','driveFindResult','drvClassify','DRV_MSG',
  'mgLoad','hmLoad','fmLoad','mgPreview','hmPreview','fmPreview'];
h=hits(new RegExp('(^|[^A-Za-z0-9_$.])('+gone.join('|')+')(?![A-Za-z0-9_$])'));
chk(h.length===0,'AT-P5-02 삭제한 구글 로그인 · 시트 · 드라이브 · 이전 도구 함수 이름이 화면 소스에 0건'+(h.length?' — '+h.join(', '):''));
h=hits(/\bfetch\(\s*[`'"]https?:/);
chk(h.length===0,'화면이 외부 주소를 직접 호출하지 않는다(DB 는 js/sb.js 의 연결 객체로만)'+(h.length?' — '+h.join(', '):''));

// AT-P5-03 삭제한 파일
const delFiles=['profile.html','intake.html','js/migrate.js','js/migrate-hr.js','js/migrate-fin.js','js/cmn-drive.js','js/scr-intake.js','js/cmn-resume.js','js/cmn-merge.js'];
chk(delFiles.every(f=>!fs.existsSync(path.join(ROOT,f))),'AT-P5-03 삭제 대상 파일 9개가 없다'+(' — 남음: '+delFiles.filter(f=>fs.existsSync(path.join(ROOT,f))).join(', ')).replace(/ — 남음: $/,''));
h=hits(/profile\.html|intake\.html|migrate(-hr|-fin)?\.js|cmn-drive\.js|scr-intake\.js|cmn-resume\.js|cmn-merge\.js|mammoth/);
chk(h.length===0,'삭제한 파일을 가리키는 코드가 0건'+(h.length?' — '+h.join(', '):''));
// 화면이 불러오는 스크립트 · 스타일 파일이 모두 있다(삭제 뒤 끊긴 참조가 없다)
const miss=[]; htmls.forEach(f=>{ [...read(f).matchAll(/(?:src|href)="((?:js|css)\/[^"?]+)(?:\?[^"]*)?"/g)].forEach(m=>{ if(!fs.existsSync(path.join(ROOT,m[1]))) miss.push(f+' → '+m[1]); }); });
chk(miss.length===0,'화면이 불러오는 js · css 파일이 모두 있다'+(miss.length?' — '+miss.join(', '):''));
// 화면 사이의 링크(href · location.href)가 가리키는 html 이 모두 있다
const dead=[]; htmls.concat(jss).forEach(f=>{ [...code(f).matchAll(/["'`=(]([a-z][a-z-]*\.html)\b/g)].forEach(m=>{ if(!htmls.includes(m[1])) dead.push(f+' → '+m[1]); }); });
chk(dead.length===0,'화면 사이의 링크가 가리키는 화면이 모두 있다'+(dead.length?' — '+[...new Set(dead)].join(', '):''));

// 로그인 모듈: 관문은 authSbReady 하나, 화면 단계는 로그인 · 잠금 · 비밀번호 설정 셋
const au=code('js/auth.js');
chk(/function authSbReady\(\)/.test(au)&&!/glogin|nosheet|waiters(?!\w)(?<!sbWaiters)/.test(au.replace(/sbWaiters/g,'')),'로그인 모듈에 구글 연결 단계가 없다(관문은 authSbReady 하나)');
chk(/_ss\('hfc_tok',null\); _ls\('hfc_email',null\);/.test(read('js/auth.js')),'이전 버전이 남긴 구글 열쇠 · 메일 주소 기록을 첫 실행 때 지운다');
// 공통 모듈: DB 관문이 처리하지 않는 이름은 오류로 드러낸다
const cm=read('js/common.js');
chk(/async function fetchSheet\(sheet,range\)\{[\s\S]{0,200}throw new Error\(NO_DB_SRC\(sheet\)\)/.test(cm),'조회: DB 관문이 처리하지 않는 이름은 오류(구글로 넘기지 않는다)');
chk(/async function clearAndWrite[\s\S]{0,500}return false;\n\}/.test(cm)&&!/Authorization/.test(cm),'저장: DB 관문이 처리하지 않는 이름은 기록하지 않고 사유를 알린다');
// DB 변경 013
const sql=read('db/013_phase5.sql');
chk(/delete from public\.app_screen where screen_code in \('stf_intake','profile'\);/.test(sql)&&/update public\.app_screen set data_source = 'db' where screen_code = 'settings'/.test(sql),'db/013: 삭제한 화면 2개의 등록 삭제, 설정 화면의 자료 위치 db');
chk(!/\b(delete|update)\b[^;]*;/gi.test(sql.replace(/--[^\n]*/g,'').replace(/\b(delete|update)\b[^;]*\bwhere\b[^;]*;/gi,'')),'db/013: 조건 없는 삭제 · 수정 구문이 없다');
console.log(fail?fail+' FAILED':'ALL OK'); process.exit(fail?1:0);
