// tests/nav_screen_sync.js — 화면 목록 일치(Phase 1 설계서 §8, AT-PM-05). 새 화면을 만들고 app_screen 에 등록하지 않으면 실패한다.
//  ① 루트의 모든 화면(html 의 data-page)이 db/*.sql 의 app_screen 에 등록되어 있어야 한다. ② app_screen 의 모든 화면에 실제 html 이 있어야 한다.
//  ③ 메뉴(js/nav.js NAV_ITEMS)의 모든 항목이 app_screen 에 있고, 이동 대상 html 의 data-page 와 같아야 한다. ④ 화면은 모두 정의된 화면 묶음에 속한다.
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const sql=fs.readdirSync(path.join(root,'db')).filter(f=>f.endsWith('.sql')).sort().map(f=>fs.readFileSync(path.join(root,'db',f),'utf8')).join('\n');
let screens=[...sql.matchAll(/\('([a-z_]+)','([^']*)','(G-[A-Z]+)','(sheet|db)'\)/g)].map(m=>({code:m[1],name:m[2],group:m[3]}));
// v5.0.0(db/013): 뒤의 SQL 이 등록을 지운 화면은 뺀다(삭제한 화면 — 이력서 등록, 옛 인력 프로필)
[...sql.matchAll(/delete from public\.app_screen where screen_code in \(([^)]*)\)/g)].forEach(m=>{ const del=[...m[1].matchAll(/'([a-z_]+)'/g)].map(x=>x[1]); screens=screens.filter(x=>!del.includes(x.code)); });
const groups=[...sql.matchAll(/\('(G-[A-Z]+)','([^']*)',(true|false),(\d+)\)/g)].map(m=>m[1]);
const pages={}; fs.readdirSync(root).filter(f=>f.endsWith('.html')).forEach(f=>{ const m=fs.readFileSync(path.join(root,f),'utf8').match(/<body[^>]*data-page="([a-z_]+)"/); pages[f]=m?m[1]:null; });
const codes=new Set(screens.map(s=>s.code));
const noPage=Object.keys(pages).filter(f=>!pages[f]);
chk(noPage.length===0,'모든 화면에 page 이름(data-page)이 있음'+(noPage.length?' — 없음: '+noPage.join(', '):' ('+Object.keys(pages).length+'개 화면)'));
const unreg=Object.keys(pages).filter(f=>pages[f]&&!codes.has(pages[f]));
chk(unreg.length===0,'AT-PM-05 모든 화면이 app_screen 에 등록됨'+(unreg.length?' — 미등록: '+unreg.map(f=>f+'('+pages[f]+')').join(', '):' ('+screens.length+'개)'));
const pageCodes=new Set(Object.values(pages));
const ghost=screens.filter(s=>!pageCodes.has(s.code));
chk(ghost.length===0,'app_screen 의 모든 화면에 실제 html 이 있음'+(ghost.length?' — 없음: '+ghost.map(s=>s.code).join(', '):''));
chk(new Set(screens.map(s=>s.code)).size===screens.length,'화면 코드 중복 없음');
chk(screens.every(s=>groups.includes(s.group)),'모든 화면이 정의된 화면 묶음에 속함');
const nav=fs.readFileSync(path.join(root,'js/nav.js'),'utf8');
const items=[...nav.matchAll(/\['([a-z_]+)','[^']*','([^']*)','([a-z\-]+\.html)'/g)].map(m=>({code:m[1],label:m[2],href:m[3]}));
const navBad=items.filter(i=>!codes.has(i.code)||pages[i.href]!==i.code);
chk(items.length>=16&&navBad.length===0,'AT-PM-05 메뉴 '+items.length+'개가 모두 app_screen 에 있고 이동 대상 화면과 일치'+(navBad.length?' — 불일치: '+navBad.map(i=>i.code).join(', '):''));
const nameBad=items.filter(i=>(screens.find(s=>s.code===i.code)||{}).name!==i.label);
chk(nameBad.length===0,'메뉴 이름과 app_screen 화면 이름 일치'+(nameBad.length?' — 다름: '+nameBad.map(i=>i.label).join(', '):''));
console.log(fail?'SOME FAILED':'ALL OK'); process.exit(fail?1:0);
