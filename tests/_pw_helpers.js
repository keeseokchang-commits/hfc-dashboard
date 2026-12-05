// tests/_pw_helpers.js — playwright 기반 화면 시험 공용 유틸(정적 서버 + 로그인 세션 주입 + 구글 시트 API 모의).
// 사용: NODE_PATH=$(npm root -g) node tests/pw_vat_schedule.js  (playwright 설치 필요. run_all.js 의 jsdom 시험은 로그인 게이트 도입 이후 화면을 띄우지 못해 이 방식을 쓴다)
// 간이 시험 환경: 정적 서버 + 로그인 세션 주입 + 구글 시트 API 모의(playwright)
const {chromium}=require('playwright');const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..');
function serve(){return new Promise(r=>{const s=http.createServer((q,res)=>{const p=path.join(ROOT,decodeURIComponent(q.url.split('?')[0]));fs.readFile(p,(e,d)=>{if(e){res.writeHead(404);res.end();return;}
 const t=p.endsWith('.html')?'text/html':p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'text/plain';res.writeHead(200,{'Content-Type':t+'; charset=utf-8'});res.end(d);});}).listen(0,()=>r(s));});}
async function open(file,sheets,opts={}){
  const srv=await serve(),port=srv.address().port;const br=await chromium.launch();
  const ctx=await br.newContext({viewport:{width:1300,height:900}});
  await ctx.addInitScript(()=>{try{sessionStorage.setItem('hfc_tok',JSON.stringify({t:'x',exp:Date.now()+3e11,email:'t@t.com',sc:'https://www.googleapis.com/auth/drive'}));sessionStorage.setItem('hfc_pinok','1');localStorage.removeItem('hfc_lock');}catch(e){}});
  await ctx.addInitScript(()=>{window.Chart=function(){return{destroy(){},update(){}}};window.Chart.register=()=>{};window.Chart.defaults={font:{},plugins:{legend:{labels:{}}}};});
  const writes={};const page=await ctx.newPage();
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  await ctx.route('**/*',async route=>{const u=route.request().url();
    if(u.startsWith('http://localhost')||u.startsWith('http://127.0.0.1')) return route.continue();
    if(u.includes('sheets.googleapis.com')){const d=decodeURIComponent(u);const m=route.request().method();
      const key=Object.keys(sheets).find(k=>d.includes('/'+k+'!')||d.includes('/'+k+'?')||d.includes(k+'!'));
      if(m!=='GET'){let body=null;try{body=JSON.parse(route.request().postData());}catch(e){}
        const wk=Object.keys(sheets).find(k=>d.includes(k));if(wk&&body&&body.values)writes[wk]=body.values;return route.fulfill({status:200,contentType:'application/json',body:'{}'});}
      if(/!A(\d+):A\1(\?|$)/.test(d)) return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({values:[]})});   // 읽기 한도 초과 행 확인(writeGuard)
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({values:key?sheets[key]:[]})});}
    if(u.includes('googleapis.com/drive')) return route.fulfill({status:200,contentType:'application/json',body:'{}'});
    return route.fulfill({status:200,contentType:'text/javascript',body:''});});
  if(opts.today) await page.clock.setFixedTime(new Date(opts.today));
  await page.goto('http://localhost:'+port+'/'+file);
  await page.waitForTimeout(opts.wait||2500);
  return {page,errs,writes,close:async()=>{await br.close();srv.close();}};
}
module.exports={open};
