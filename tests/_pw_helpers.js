// tests/_pw_helpers.js — playwright 기반 화면 시험 공용 유틸(정적 서버 + 로그인 세션 주입 + DB 모의).
// v5.0.0(Phase 5): 화면이 구글에 접속하지 않으므로 구글 열쇠 주입과 구글 시트 응답 모의를 삭제했다. 인자 sheets 는 「시험 자료」다 — 시작할 때 DB 모의로 옮긴다.
//   구글 도메인으로 나가는 요청은 googleCalls(전체) · sheetCalls(시트)로 기록하고 400 으로 답한다(남은 호출은 시험에서 드러난다).
// 사용: NODE_PATH=$(npm root -g) node tests/pw_vat_schedule.js  (playwright 설치 필요. run_all.js 의 jsdom 시험은 로그인 게이트 도입 이후 화면을 띄우지 못해 이 방식을 쓴다)
const {chromium}=require('playwright');const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..');
const SBM=require('./_sb_mock');   // v4.0.0: 자체 로그인(Supabase) 모의 — 기본은 관리자로 로그인된 상태
function serve(){return new Promise(r=>{const s=http.createServer((q,res)=>{const p=path.join(ROOT,decodeURIComponent(q.url.split('?')[0]));fs.readFile(p,(e,d)=>{if(e){res.writeHead(404);res.end();return;}
 if(p.endsWith(path.join('js','sb.js'))) d=Buffer.from(String(d).replace(/const SB_URL='[^']*'/,"const SB_URL='"+SBM.SB_TEST_URL+"'"));   // 시험은 운영 주소 대신 모의 주소를 쓴다(운영 프로젝트로 요청이 나가지 않게)
 const t=p.endsWith('.html')?'text/html':p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'text/plain';res.writeHead(200,{'Content-Type':t+'; charset=utf-8'});res.end(d);});}).listen(0,()=>r(s));});}
async function open(file,sheets,opts={}){
  const srv=await serve(),port=srv.address().port;const br=await chromium.launch();
  const ctx=await br.newContext({viewport:opts.viewport||{width:1300,height:900}});
  await ctx.addInitScript(()=>{try{localStorage.removeItem('hfc_lock');}catch(e){}});   // opts.noTok 은 v5.0.0 부터 뜻이 없다(구글 열쇠가 없다)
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
  const finCut=opts.finCutover===undefined?((opts.who===undefined||opts.who==='admin')&&opts.hrCutover!==false):opts.finCutover;
  const srcOf=k=>(sbState.t.app_setting.find(x=>x.setting_key===k)||{}).setting_value;   // 시험이 이미 전환해 둔 상태(sbState)는 다시 옮기지 않는다
  if((opts.hrCutover||finCut)&&srcOf('hr_source')!=='db') SBM.hrCutoverFromSheets(sbState,sheets);
  if(finCut&&srcOf('fin_source')!=='db') SBM.finCutoverFromSheets(sbState,sheets);
  const SCH=require('../js/schema.js'), FMM=require('./_migrate/migrate-fin.js');
  const finSheet=k=>{ const cols=FMM.fmCols(k), t=sbState.t[FMM.fmTable(k)]||[];
    if(k==='SET'){ const H=SCH.HEADERS.S10; return [H.slice()].concat(t.slice().sort((x,y)=>(x.sort||0)-(y.sort||0)).map(r=>H.map(h=>r[h]===null||r[h]===undefined?'':r[h]))); }
    return [SCH.HEADERS[k].slice()].concat(t.map(r=>cols.map(c=>r[c.name]===null||r[c.name]===undefined?'':r[c.name]))); };
  await ctx.addInitScript(SBM.initScript(sbState,opts.who===undefined?'admin':opts.who));
  const writes={};const page=await ctx.newPage();
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  const sheetCalls=[], googleCalls=[];page.on('request',q=>{ const u=q.url(); if(u.includes('sheets.googleapis.com')) sheetCalls.push(u); if(/^https?:\/\/[^/]*(google\.com|googleapis\.com|gstatic\.com|googleusercontent\.com)\//.test(u)) googleCalls.push(u); });
  await ctx.route('**/*',async route=>{const u=route.request().url();
    if(u.startsWith('http://localhost')||u.startsWith('http://127.0.0.1')) return route.continue();
    if(u.includes('@supabase/supabase-js')) return route.fulfill({status:200,contentType:'text/javascript',body:fs.readFileSync(SBM.umdPath())});
    if(u.includes('/rest/v1/rpc/fin_tx')){ const before={}; FMM.FM_KEYS.forEach(k=>{ before[k]=JSON.stringify(sbState.t[FMM.fmTable(k)]); });
      await SBM.handleRoute(route,sbState);
      FMM.FM_KEYS.forEach(k=>{ if(JSON.stringify(sbState.t[FMM.fmTable(k)])!==before[k]) { const tab=k==='SET'?SCH.R.S10[0]:SCH.R[k][0]; writes[tab]=finSheet(k); if(opts.liveSheets) sheets[tab]=writes[tab]; } }); return; }   /* opts.liveSheets: 시험이 「시트에 남은 내용」으로 보는 값도 DB 모의의 내용으로 맞춘다 */
    if(await SBM.handleRoute(route,sbState)) return;
    if(/^https?:\/\/[^/]*(google\.com|googleapis\.com|gstatic\.com|googleusercontent\.com)\//.test(u)) return route.fulfill({status:400,contentType:'application/json',body:'{"error":{"code":400,"message":"화면은 구글에 접속하지 않는다(v5.0.0)"}}'});
    return route.fulfill({status:200,contentType:'text/javascript',body:''});});
  if(opts.today) await page.clock.setFixedTime(new Date(opts.today));
  await page.goto('http://localhost:'+port+'/'+file);
  await page.waitForTimeout(opts.wait||2500);
  return {page,errs,writes,sbState,sheetCalls,googleCalls,port,close:async()=>{await br.close();srv.close();}};
}
module.exports={open};
