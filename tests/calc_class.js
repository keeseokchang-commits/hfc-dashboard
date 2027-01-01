// tests/calc_class.js — 사업기회 분류의 계산(js/sales-class.js 순수 함수 · js/schema.js partyRolesNew · rateBandOf) 단독 시험.
// v5.2.0(활용·개선 설계안 v0.1 §4 Phase 1). 사용: node tests/calc_class.js
const fs=require('fs'), path=require('path'), SCH=require('../js/schema.js'); Object.assign(global,{STD_KEYS:SCH.STD_KEYS,ST:SCH.ST,partyRolesNew:SCH.partyRolesNew,document:{addEventListener(){}}});   // 화면 연결부는 tests/dom_class.mjs 가 확인
const C=require('../js/sales-class.js'); let pass=0, fail=0; const chk=(c,m,x)=>{ console.log((c?'ok   ':'FAIL ')+m+(c||x===undefined?'':' — '+JSON.stringify(x).slice(0,400))); c?pass++:fail++; };
// 거래처 구분 변환(db/014 party_roles_new 와 같은 규칙 — SQL 쪽은 db_class.mjs 가 확인)
[['고객','통로 회사,계약 창구'],['중개업자','통로 회사'],['최종 고객사','최종 고객'],['서치업체,인력업체,개인','매입처'],['중개업자,서치업체,인력업체','통로 회사,매입처'],['고객,중개업자','통로 회사,계약 창구'],['경로','경로'],['','']].forEach(([a,b])=>chk(SCH.partyRolesNew(a)===b,`구분 변환: 「${a}」 → 「${b}」`,SCH.partyRolesNew(a)));
chk(SCH.partyRolesNew('통로 회사,매입처')==='통로 회사,매입처','구분 변환: 이미 새 이름이면 그대로(여러 번 실행해도 같은 결과)');
// 단가대 경계
const s={band_consulting:'13000000',band_finance:'10000000'};
chk([13000000,12999999,10000000,9999999].map(v=>SCH.rateBandOf(v,s)).join()==='컨설팅펌,금융,금융,공공','단가대 경계: 시작 금액 이상이면 그 단가대'); chk(SCH.rateBandOf('13,000,000',s)==='컨설팅펌'&&SCH.rateBandOf('',s)===''&&SCH.rateBandOf(0,s)==='','단가대: 쉼표 허용, 빈 값과 0은 단가대 없음'); chk(SCH.rateBandOf(9500000,{...s,band_finance:'9000000'})==='금융','단가대: 설정값을 바꾸면 경계도 변경');
// 선택지와 표시
const P=[{party_id:'PTY-001',name:'직접',roles:'경로',is_active:'Y'},{party_id:'PTY-003',name:'나상사',roles:'통로 회사,계약 창구',is_active:'Y'},{party_id:'PTY-004',name:'가매입',roles:'매입처',is_active:'Y'},{party_id:'PTY-005',name:'숨김',roles:'통로 회사',is_active:'N'}];
const I=C.scIndustries([{code_id:'IN-001',category:'industry',setting_key:'증권',sector:'금융',is_active:'Y'},{code_id:'IN-002',category:'industry',setting_key:'기타',sector:'',is_active:'N'},{code_id:'RL-001',category:'role',setting_key:'PM'}]);
let g=C.scRouteGroups(P,''); chk(g.route.map(p=>p.party_id).join()==='PTY-003'&&g.other.map(p=>p.party_id).join()==='PTY-004','통로 선택지: 기본 거래처와 숨긴 거래처 제외'); g=C.scRouteGroups(P,'PTY-005'); chk(g.route.some(p=>p.party_id==='PTY-005'),'통로 선택지: 지금 선택된 거래처는 숨겼어도 표시');
chk(I.length===2&&C.scSectorOf(I,'IN-001')==='금융'&&C.scIndText(I,'IN-002')==='기타(분야 미지정)'&&C.scIndText(I,'')==='','업종: 분야는 코드에서 읽고, 없으면 「분야 미지정」'); chk(C.scMissing({route_party_id:'PTY-003',industry:'',is_preinvest:null}).join()==='industry,is_preinvest','미확인 칸 찾기');
// 초안 파일
const O=[{pipeline_id:'PL-1',updated_at:'t1',route_party_id:'',industry:'',is_preinvest:''},{pipeline_id:'PL-2',updated_at:'t2',route_party_id:'PTY-003',industry:'IN-001',is_preinvest:'N'}];
let d=C.scReadDraft('\uFEFF사업기회 번호,통로 회사,업종,선투자,근거,확인 필요\r\nPL-1,(주) 나상사,증권,예,"쉼표, ""따옴표""\n줄바꿈",확인 필요\r\nPL-2,새회사,우주,글쎄,,\r\nPL-9,나상사,증권,예,,\r\nPL-1,나상사,증권,예,,\r\n',O,P,I);
chk(d.rows.length===2&&d.rows[0].route==='PTY-003'&&d.rows[0].industry==='IN-001'&&d.rows[0].pre==='Y'&&d.rows[0].check&&d.rows[0].why==='쉼표, "따옴표"\n줄바꿈','초안: 이름을 번호로 변환, 따옴표 · 쉼표 · 줄바꿈 처리',d.rows[0]); chk(d.rows[1].routeName==='새회사'&&!d.rows[1].route&&!d.rows[1].industry&&d.rows[1].pre==='','초안: 등록되지 않은 통로 회사는 이름으로 남기고, 모르는 값은 빈 칸',d.rows[1]);
chk(d.errors.length===4,'초안: 모르는 업종 · 선투자 값 · 없는 번호 · 중복 번호를 모두 알림',d.errors); chk(C.scReadDraft('',O,P,I).errors.length===1&&C.scReadDraft('번호,이름\n1,2',O,P,I).errors[0].includes('사업기회 번호'),'초안: 빈 파일과 열 이름이 다른 파일은 사유 표시');
// 저장 대상
let r=C.scClassifyRows(O,{'PL-1':{route:'',routeName:'새회사',industry:'IN-001',pre:'Y',check:true,ok:false},'PL-2':{route:'PTY-003',industry:'IN-001',pre:'N'}}); chk(!r.rows.length&&r.waiting===1,'저장 대상: 확인 전인 건과 바뀌지 않은 건 제외',r);
r=C.scClassifyRows(O,{'PL-1':{route:'',routeName:'새회사',industry:'IN-001',pre:'Y',check:true,ok:true},'PL-2':{route:'',industry:'IN-001',pre:'N'}}); chk(r.rows.length===2&&r.rows[0].route_name==='새회사'&&r.rows[0].expected==='t1'&&JSON.stringify(r.rows[1])==='{"pipeline_id":"PL-2","expected":"t2","route_party_id":""}','저장 대상: 바뀐 칸만, 읽은 시점과 함께 전달(비운 칸은 빈 값)',r);
// 수주 기준
const V={band_consulting:'13,000,000',band_finance:'10,000,000',margin_finance:'10',margin_public:'0',margin_general:'10',preinvest_limit:''}; const keys=SCH.STD_KEYS.map(k=>k[0]); const base=Object.fromEntries(keys.map(k=>[k,V[k]??SCH.STD_KEYS.find(x=>x[0]===k)[1]]));
r=C.scStdCheck(base); chk(r.ok&&r.vals.band_consulting==='13000000'&&r.vals.preinvest_limit==='','수주 기준: 쉼표 제거, 선투자 한도는 빈 칸 허용',r); chk(!C.scStdCheck({...base,band_finance:'13000000'}).ok&&!C.scStdCheck({...base,band_consulting:'-1'}).ok,'수주 기준: 경계 순서와 숫자 형식 검사'); chk(keys.filter(k=>k.startsWith('margin')).every(k=>!C.scStdCheck({...base,[k]:'100'}).ok&&C.scStdCheck({...base,[k]:'7.5'}).ok),'수주 기준: 이익 기준은 0 ~ 99.9');
// 공개 저장소에 실제 분류 내용을 적지 않는다: 소스와 시험에 사업기회 번호 PL-2026-1nn 형태가 새로 들어가지 않았는지 확인
const ROOT=path.join(__dirname,'..'), src=['js/sales-class.js','db/014_sales_class.sql','pipeline.html','tests/db_class.mjs','tests/dom_class.mjs'].filter(f=>/PL-2026-1[0-3]\d/.test(fs.readFileSync(path.join(ROOT,f),'utf8'))); chk(!src.length,'새 소스와 시험에 운영 사업기회 번호 없음',src);
console.log(fail?`SOME FAILED (${pass}/${pass+fail})`:`ALL OK (${pass})`); if(fail) process.exitCode=1;
