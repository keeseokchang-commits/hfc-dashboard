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
  // v4.4.0: 기본은 「영업 데이터 전환 확정」이 끝난 상태 — 시트 모의의 영업 자료 5개를 DB 모의로 옮긴다. 기본 적용 대상은 관리자로 여는 시험이다(직원으로 열거나 직접 만든 sbState 를 넘기면 기본이 false — Phase 1 의 「시트 화면은 관리자만」 시험이 전환 전 상태를 쓴다). opts.cutover 로 지정할 수 있다.
  if(opts.cutover===undefined?(!opts.sbState&&(opts.who===undefined||opts.who==='admin')):opts.cutover){ const S10=(sheets.S10_SETTINGS||[]), h=S10[0]||[], iK=h.indexOf('setting_key'), iV=h.indexOf('setting_value'), calc={};
    if(iK>=0&&iV>=0) S10.slice(1).forEach(r=>{ if(['mm_round_digit','mm_mode','cut_unit','cut_mode','lab_ins_ei_rate','lab_ins_ia_rate','lab_ins_expense','lab_ins_min'].includes(r[iK])&&String(r[iV]??'')!=='') calc[r[iK]]=r[iV]; });
    SBM.cutoverFromSheets(sbState,sheets,calc); }
  // v4.6.0: opts.hrCutover=true 이면 「인력 데이터 전환 확정」이 끝난 상태(시트 모의의 인력 자료를 DB 모의로 옮긴다). 기본은 전환 전 — 이전 도구 시험(pw_migrate_hr)이 전환 전 상태에서 시작한다.
  // v4.8.0: 「자금 데이터 전환 확정」이 끝난 상태가 기본이다(관리자로 여는 시험, 설정 화면 제외 — 이전 도구 시험은 전환 전 상태에서 시작한다). opts.finCutover 로 지정할 수 있다.
  //   자금 전환은 인력 전환 뒤에만 있으므로 인력 자료도 함께 DB 모의로 옮긴다. 시트 모의의 자금 탭 10개와 설정 탭이 DB 모의로 간다.
  //   화면이 DB 에 저장하면(fin_tx) 그 표의 전체 내용을 시트와 같은 모양으로 writes[탭 이름] 에 넣는다 — 전환 전에 쓰던 「시트에 기록한 값」 확인을 그대로 쓴다.
  const finCut=opts.finCutover===undefined?((opts.who===undefined||opts.who==='admin')&&!/^settings\.html/.test(file)&&opts.hrCutover!==false):opts.finCutover;
  const srcOf=k=>(sbState.t.app_setting.find(x=>x.setting_key===k)||{}).setting_value;   // 시험이 이미 전환해 둔 상태(sbState)는 다시 옮기지 않는다
  if((opts.hrCutover||finCut)&&srcOf('hr_source')!=='db') SBM.hrCutoverFromSheets(sbState,sheets);
  if(finCut&&srcOf('fin_source')!=='db') SBM.finCutoverFromSheets(sbState,sheets);
  const SCH=require('../js/schema.js'), FMM=require('../js/migrate-fin.js');
  const finSheet=k=>{ const cols=FMM.fmCols(k), t=sbState.t[FMM.fmTable(k)]||[];
    if(k==='SET'){ const H=SCH.HEADERS.S10; return [H.slice()].concat(t.slice().sort((x,y)=>(x.sort||0)-(y.sort||0)).map(r=>H.map(h=>r[h]===null||r[h]===undefined?'':r[h]))); }
    return [SCH.HEADERS[k].slice()].concat(t.map(r=>cols.map(c=>r[c.name]===null||r[c.name]===undefined?'':r[c.name]))); };
  await ctx.addInitScript(SBM.initScript(sbState,opts.who===undefined?'admin':opts.who));
  const writes={};const page=await ctx.newPage();
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  const sheetCalls=[];page.on('request',q=>{ if(q.url().includes('sheets.googleapis.com')) sheetCalls.push(q.url()); });
  await ctx.route('**/*',async route=>{const u=route.request().url();
    if(u.startsWith('http://localhost')||u.startsWith('http://127.0.0.1')) return route.continue();
    if(u.includes('@supabase/supabase-js')) return route.fulfill({status:200,contentType:'text/javascript',body:fs.readFileSync(SBM.umdPath())});
    if(u.includes('/rest/v1/rpc/fin_tx')){ const before={}; FMM.FM_KEYS.forEach(k=>{ before[k]=JSON.stringify(sbState.t[FMM.fmTable(k)]); });
      await SBM.handleRoute(route,sbState);
      FMM.FM_KEYS.forEach(k=>{ if(JSON.stringify(sbState.t[FMM.fmTable(k)])!==before[k]) { const tab=k==='SET'?SCH.R.S10[0]:SCH.R[k][0]; writes[tab]=finSheet(k); if(opts.liveSheets) sheets[tab]=writes[tab]; } }); return; }   /* opts.liveSheets: 시험이 「시트에 남은 내용」으로 보는 값도 DB 모의의 내용으로 맞춘다 */
    if(await SBM.handleRoute(route,sbState)) return;
    if(u.includes('sheets.googleapis.com')){const d=decodeURIComponent(u);const m=route.request().method();
      const key=Object.keys(sheets).find(k=>d.includes('/'+k+'!')||d.includes('/'+k+'?')||d.includes(k+'!'));
      if(m!=='GET'){let body=null;try{body=JSON.parse(route.request().postData());}catch(e){}
        const wk=Object.keys(sheets).find(k=>d.includes(k));if(wk&&body&&body.values){writes[wk]=body.values;if(opts.liveSheets&&!d.includes(':append'))sheets[wk]=body.values;}   /* v4.4.0 opts.liveSheets: 전체 기록을 시트 모의에 반영(기록한 뒤 다시 읽는 흐름 — 프로젝트 변경의 「이어서 적용」) */return route.fulfill({status:200,contentType:'application/json',body:'{}'});}
      // v4.5.0 인력 데이터 이전 도구가 쓰는 호출 — 실제 구글의 응답을 흉내 낸다.
      // ① 여러 범위 읽기(values:batchGet): 범위 안의 행만 돌려준다. 없는 탭이 하나라도 있으면 전체가 400. opts.batchFail = {status,message} 이면 그대로 실패.
      if(d.includes('/values:batchGet')){ const rs=new URL(u).searchParams.getAll('ranges');
        if(opts.batchFail) return route.fulfill({status:opts.batchFail.status,contentType:'application/json',body:JSON.stringify({error:{code:opts.batchFail.status,message:opts.batchFail.message}})});
        const miss=rs.find(r=>!(r.split('!')[0] in sheets)); if(miss) return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:{code:400,message:'Unable to parse range: '+miss,status:'INVALID_ARGUMENT'}})});
        const gridOf=tab=>(opts.grid&&opts.grid[tab])||Math.max(1000,(sheets[tab]||[]).length);
        const pr=r=>{ const [tab,rg]=r.split('!'), mm=rg.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/); return {tab,a:mm?parseInt(mm[2],10):1,b:mm?parseInt(mm[4],10):1e9,one:!!mm&&mm[1]===mm[3]}; };
        const out=rs.find(r=>pr(r).a>gridOf(pr(r).tab)); if(out) return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:{code:400,message:'Range ('+out+') exceeds grid limits. Max rows: '+gridOf(pr(out).tab),status:'INVALID_ARGUMENT'}})});   // 시작 행이 시트 크기 밖이면 전체가 400
        return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({valueRanges:rs.map(r=>{ const x=pr(r); let v=(sheets[x.tab]||[]).slice(x.a-1,x.b); if(x.one) v=v.map(q=>[(q||[])[0]??'']); while(v.length&&!(v[v.length-1]||[]).some(c=>String(c??'')!=='')) v.pop(); return v.length?{range:r,majorDimension:'ROWS',values:v}:{range:r,majorDimension:'ROWS'}; })})}); }
      // ② 시트 목록과 크기(spreadsheets.get): 전체 행 수 = opts.grid[탭] 또는 1,000행(값이 더 많으면 그만큼).
      if(/\/spreadsheets\/[^/?]+\?fields=/.test(d)) return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({sheets:Object.keys(sheets).map((t,i)=>({properties:{sheetId:i+1,title:t,gridProperties:{rowCount:(opts.grid&&opts.grid[t])||Math.max(1000,(sheets[t]||[]).length)}}}))})});
      // ③ 한도 아래 구간 읽기(A{한도+1}:A{전체 행 수}): 시작 행이 시트 크기 밖이면 400.
      const om=d.match(/\/values\/([^/!?]+)!A(\d+):A(\d+)(\?|$)/);
      if(om&&om[2]!==om[3]&&om[1] in sheets){ const g=(opts.grid&&opts.grid[om[1]])||Math.max(1000,(sheets[om[1]]||[]).length), a=parseInt(om[2],10);
        if(a>g) return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:{code:400,message:'Range ('+om[1]+'!A'+om[2]+':A'+om[3]+') exceeds grid limits. Max rows: '+g,status:'INVALID_ARGUMENT'}})});
        const v=(sheets[om[1]]||[]).slice(a-1,parseInt(om[3],10)).map(r=>[(r||[])[0]??'']); return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(v.length?{values:v}:{})}); }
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
