// tests/_pw_helpers.js — playwright 기반 화면 시험 공용 유틸(정적 서버 + 로그인 세션 주입 + 구글 시트 API 모의).
// 사용: NODE_PATH=$(npm root -g) node tests/pw_vat_schedule.js  (playwright 설치 필요. run_all.js 의 jsdom 시험은 로그인 게이트 도입 이후 화면을 띄우지 못해 이 방식을 쓴다)
// 간이 시험 환경: 정적 서버 + 로그인 세션 주입 + 구글 시트 API 모의(playwright)
const {chromium}=require('playwright');const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..');
const SBM=require('./_sb_mock');   // v4.0.0: 자체 로그인(Supabase) 모의 — 기본은 관리자로 로그인된 상태
function serve(){return new Promise(r=>{const s=http.createServer((q,res)=>{const p=path.join(ROOT,decodeURIComponent(q.url.split('?')[0]));fs.readFile(p,(e,d)=>{if(e){res.writeHead(404);res.end();return;}
 if(p.endsWith(path.join('js','sb.js'))) d=Buffer.from(String(d).replace(/const SB_URL='[^']*'/,"const SB_URL='"+SBM.SB_TEST_URL+"'"));   // 시험은 운영 주소 대신 모의 주소를 쓴다(운영 프로젝트로 요청이 나가지 않게)
 const t=p.endsWith('.html')?'text/html':p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'text/plain';res.writeHead(200,{'Content-Type':t+'; charset=utf-8'});res.end(d);});}).listen(0,()=>r(s));});}
async function open(file,sheets,opts={}){
  const srv=await serve(),port=srv.address().port;const br=await chromium.launch();
  const ctx=await br.newContext({viewport:opts.viewport||{width:1300,height:900}});
  if(!opts.noTok) await ctx.addInitScript(()=>{try{sessionStorage.setItem('hfc_tok',JSON.stringify({t:'x',exp:Date.now()+3e11,email:'t@t.com',sc:'https://www.googleapis.com/auth/drive'}));localStorage.removeItem('hfc_lock');}catch(e){}});
  await ctx.addInitScript(()=>{window.Chart=function(){return{destroy(){},update(){}}};window.Chart.register=()=>{};window.Chart.defaults={font:{},plugins:{legend:{labels:{}}}};});
  const sbState=opts.sbState||SBM.newState();
  await ctx.addInitScript(SBM.initScript(sbState,opts.who===undefined?'admin':opts.who));
  const writes={};const page=await ctx.newPage();
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  const sheetCalls=[];page.on('request',q=>{ if(q.url().includes('sheets.googleapis.com')) sheetCalls.push(q.url()); });
  await ctx.route('**/*',async route=>{const u=route.request().url();
    if(u.startsWith('http://localhost')||u.startsWith('http://127.0.0.1')) return route.continue();
    if(u.includes('@supabase/supabase-js')) return route.fulfill({status:200,contentType:'text/javascript',body:fs.readFileSync(SBM.umdPath())});
    if(await SBM.handleRoute(route,sbState)) return;
    if(u.includes('sheets.googleapis.com')){const d=decodeURIComponent(u);const m=route.request().method();
      const key=Object.keys(sheets).find(k=>d.includes('/'+k+'!')||d.includes('/'+k+'?')||d.includes(k+'!'));
      if(m!=='GET'){let body=null;try{body=JSON.parse(route.request().postData());}catch(e){}
        const wk=Object.keys(sheets).find(k=>d.includes(k));if(wk&&body&&body.values)writes[wk]=body.values;return route.fulfill({status:200,contentType:'application/json',body:'{}'});}
      const lm=d.match(/!A(\d+):A\1(\?|$)/);
      if(lm){   // 읽기 한도 초과 행 확인(writeGuard · mgOverLimit). v4.3.1: 실제 구글의 응답을 흉내 낸다 —
        // opts.grid[탭] = 시트의 전체 행 수: 요청한 행이 그보다 크면 400(시트 크기 밖). opts.over[탭] = 한도 아래 칸에 값이 있음. opts.limitFail[탭] = 그 밖의 실패(상태·사유).
        const g=opts.grid&&key&&opts.grid[key], f=opts.limitFail&&key&&opts.limitFail[key];
        if(f) return route.fulfill({status:f.status,contentType:'application/json',body:JSON.stringify({error:{code:f.status,message:f.message}})});
        if(g&&parseInt(lm[1],10)>g) return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:{code:400,message:'Range ('+key+'!A'+lm[1]+') exceeds grid limits. Max rows: '+g+', max columns: 26',status:'INVALID_ARGUMENT'}})});
        return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({values:opts.over&&key&&opts.over[key]?[['넘는 행']]:[]})}); }
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({values:key?sheets[key]:[]})});}
    if(u.includes('googleapis.com/drive')) return route.fulfill({status:200,contentType:'application/json',body:'{}'});
    return route.fulfill({status:200,contentType:'text/javascript',body:''});});
  if(opts.today) await page.clock.setFixedTime(new Date(opts.today));
  await page.goto('http://localhost:'+port+'/'+file);
  await page.waitForTimeout(opts.wait||2500);
  return {page,errs,writes,sbState,sheetCalls,port,close:async()=>{await br.close();srv.close();}};
}
module.exports={open};
