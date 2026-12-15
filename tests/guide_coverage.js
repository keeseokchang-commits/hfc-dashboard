// tests/guide_coverage.js — 업무 안내 누락 방지(업무 안내 설계서 v0.1 BR-GD-04).
//  ① 루트의 모든 화면(html)이 안내 항목 하나 이상에 연결되어 있어야 한다(새 화면을 만들고 안내를 쓰지 않으면 실패).
//  ② 사이드바 메뉴의 모든 이동 대상이 안내에 연결되어 있어야 한다. ③ 안내의 이동 링크는 실제 화면이어야 한다. ④ 월마감 순서는 B1~B9 9단계.
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');
const {GUIDE}=require(path.join(root,'js/guide-data.js'));
const nav=fs.readFileSync(path.join(root,'js/nav.js'),'utf8');
const pages=fs.readdirSync(root).filter(f=>f.endsWith('.html')&&f!=='guide.html');
const linked=new Set(); const ids=[];
GUIDE.forEach(s=>s.items.forEach(it=>{ ids.push(it.id); it.screens.forEach(x=>linked.add(x.h)); }));
let fail=0; const chk=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail++; };
const missing=pages.filter(p=>!linked.has(p));
chk(missing.length===0,'모든 화면이 안내에 연결됨'+(missing.length?' — 누락: '+missing.join(', '):' ('+pages.length+'개 화면)'));
const navHrefs=[...nav.matchAll(/\['[a-z_]+','[^']*','[^']*','([a-z\-]+\.html)'/g)].map(m=>m[1]).filter(h=>h!=='guide.html');
const navMiss=navHrefs.filter(h=>!linked.has(h));
chk(navHrefs.length>=15&&navMiss.length===0,'사이드바 메뉴 '+navHrefs.length+'개가 모두 안내에 연결됨'+(navMiss.length?' — 누락: '+navMiss.join(', '):''));
const bad=[...linked].filter(h=>!fs.existsSync(path.join(root,h)));
chk(bad.length===0,'안내의 이동 링크가 모두 실제 화면'+(bad.length?' — 없음: '+bad.join(', '):''));
chk(new Set(ids).size===ids.length,'항목 번호 중복 없음');
const b=GUIDE.find(s=>s.id==='B');
chk(b&&['B1','B2','B3','B4','B5','B6','B7','B8','B9'].every(i=>b.items.some(x=>x.id===i)),'월마감 순서 B1~B9 9단계 존재');
chk(GUIDE.every(s=>s.items.every(it=>it.title&&it.what&&it.done&&it.screens.length)),'모든 항목에 제목·업무 내용·완료 기준·이동 화면 있음');
chk(/\['guide','📖','업무 안내','guide\.html'/.test(nav),'사이드바에 「업무 안내」 메뉴 있음');
console.log(fail?'SOME FAILED':'ALL OK'); process.exit(fail?1:0);
