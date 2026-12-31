// tests/_hr_env.js — 인력 화면 조작 시험의 환경(v4.6.0, Phase 3 설계서 §10 · 위험 R3).
// 같은 조작 시험(tests/pw_hr_flow.js)을 두 환경에서 실행한다:
//   · sheet: 전환 전(v4.5.0 소스) — 구글 시트를 흉내 내는 모의(행 추가 · 칸 수정 · 행 삭제가 실제로 반영된다)
//   · db   : 전환 후(v4.6.0 소스) — DB 모의(tests/_sb_mock.js 의 인력 저장 함수). 구글 시트 호출은 한 건도 없어야 한다.
// 두 환경에서 같은 결과가 나오면 화면 동작이 전환 전후로 같다는 뜻이다(AT-HM-04).
// 사용: const E=require('./_hr_env'); const env=E.make({root, mode}); const pg=await E.open(env,'request.html',{who:'admin'});
const {chromium}=require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');

const colNo=s=>{ let n=0; for(const ch of s) n=n*26+(ch.charCodeAt(0)-64); return n; };
function parseA1(rg){
  const m=String(rg).match(/^([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?$/); if(!m) return null;
  const c1=m[1]?colNo(m[1]):1, r1=m[2]?parseInt(m[2],10):1;
  if(m[3]===undefined) return {c1,r1,c2:c1,r2:r1};
  return {c1,r1,c2:m[3]?colNo(m[3]):Infinity,r2:m[4]?parseInt(m[4],10):Infinity};
}
const cellStr=v=>v===null||v===undefined?'':String(v);
// 시트 모의: 실제 구글 시트 API 가 돌려주는 모양(값은 글자, 뒤쪽 빈 칸 · 빈 줄 생략)
function sheetRead(sheets,tab,rg){
  const a=parseA1(rg), all=sheets[tab]||[]; if(!a) return [];
  const out=[]; for(let r=a.r1;r<=Math.min(a.r2,all.length);r++){ const row=all[r-1]||[]; const cells=[]; for(let c=a.c1;c<=Math.min(a.c2,row.length);c++) cells.push(cellStr(row[c-1])); while(cells.length&&cells[cells.length-1]==='') cells.pop(); out.push(cells); }
  while(out.length&&!out[out.length-1].length) out.pop();
  return out;
}
function make(o){
  const root=o.root||path.join(__dirname,'..');
  const SBM=require(path.join(root,'tests/_sb_mock.js')), SCH=require(path.join(root,'js/schema.js')), F=require(path.join(root,'tests/_hr_fixture.js'));
  const env={root,mode:o.mode||'db',SBM,SCH,F,sheets:o.sheets||{},sb:SBM.newState(),sheetCalls:[],sheetWrites:[],googleCalls:[],pageErrors:[]};   // googleCalls(v5.0.0): 구글 도메인으로 나간 모든 요청
  return env;
}
// 시험 자료를 넣는다(시트 탭 이름 기준). sheet: 시트 모의에 그대로 / db: 전환 확정이 끝난 상태로 DB 모의에 옮긴다. 영업 자료는 두 환경 모두 DB 모의(v4.4.0 에 전환 완료).
function seed(env,sheets){
  env.sheets=sheets;
  const S10=sheets.S10_SETTINGS||[], h=S10[0]||[], iK=h.indexOf('setting_key'), iV=h.indexOf('setting_value'), calc={};
  if(iK>=0&&iV>=0) S10.slice(1).forEach(r=>{ if(['mm_round_digit','mm_mode','cut_unit','cut_mode'].includes(r[iK])&&String(r[iV]??'')!=='') calc[r[iK]]=r[iV]; });
  env.SBM.cutoverFromSheets(env.sb,sheets,calc);
  if(env.mode==='db') env.SBM.hrCutoverFromSheets(env.sb,sheets);
}
// 지금 저장되어 있는 행(열 이름 → 글자). key: S20 … / 영업 표는 표 이름(sales_pipeline 등)
function rows(env,key){
  if(/^sales_/.test(key)) return (env.sb.t[key]||[]).map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,cellStr(v)])));
  const H=env.SCH.HEADERS[key];
  if(env.mode==='db') return (env.sb.t[env.SCH.HR_DB[key].table]||[]).map(r=>Object.fromEntries(H.map(h=>[h,cellStr(r[h])])));
  const v=env.sheets[env.SCH.R[key][0]]||[], head=(v[0]||[]).map(cellStr);
  return v.slice(1).map(r=>Object.fromEntries(H.map(h=>[h,cellStr((r||[])[head.indexOf(h)])]))).filter(o=>H.some(h=>o[h]!==''));
}
function serve(root,SBM){ return new Promise(r=>{ const s=http.createServer((q,res)=>{ const p=path.join(root,decodeURIComponent(q.url.split('?')[0])); fs.readFile(p,(e,d)=>{ if(e){ res.writeHead(404); res.end(); return; }
  if(p.endsWith(path.join('js','sb.js'))) d=Buffer.from(String(d).replace(/const SB_URL='[^']*'/,"const SB_URL='"+SBM.SB_TEST_URL+"'"));
  const t=p.endsWith('.html')?'text/html':p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'text/plain'; res.writeHead(200,{'Content-Type':t+'; charset=utf-8'}); res.end(d); }); }).listen(0,()=>r(s)); }); }
const J=(route,status,body)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
async function sheetRoute(route,env){
  const req=route.request(), u=req.url(), d=decodeURIComponent(u), m=req.method(), sheets=env.sheets; let body=null; try{ body=JSON.parse(req.postData()||'null'); }catch(e){}
  env.sheetCalls.push(m+' '+d.replace(/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/[^/:?]+/,''));
  if(env.mode==='db') return J(route,500,{error:{code:500,message:'전환 뒤에는 구글 시트를 부르면 안 된다(시험 환경)'}});
  const tabs=Object.keys(sheets), tabOf=s=>tabs.find(t=>s.startsWith(t+'!'));
  const url=new URL(u), tail=d.replace(/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/[^/:?]+/,'').split('?')[0];
  if(m==='GET'&&tail==='/values:batchGet'){ const rs=url.searchParams.getAll('ranges'); const miss=rs.find(r=>!tabOf(r)); if(miss) return J(route,400,{error:{code:400,message:'Unable to parse range: '+miss}});
    return J(route,200,{valueRanges:rs.map(r=>{ const t=tabOf(r), v=sheetRead(sheets,t,r.slice(t.length+1)); return v.length?{range:r,majorDimension:'ROWS',values:v}:{range:r,majorDimension:'ROWS'}; })}); }
  if(m==='GET'&&tail===''){ return J(route,200,{sheets:tabs.map((t,i)=>({properties:{sheetId:i+1,title:t,index:i,gridProperties:{rowCount:Math.max(1000,(sheets[t]||[]).length)}}}))}); }
  if(m==='GET'&&tail.startsWith('/values/')){ const rg=tail.slice(8), t=tabOf(rg); if(!t) return J(route,400,{error:{code:400,message:'Unable to parse range: '+rg}});
    const v=sheetRead(sheets,t,rg.slice(t.length+1)); return J(route,200,v.length?{range:rg,majorDimension:'ROWS',values:v}:{range:rg,majorDimension:'ROWS'}); }
  if(m==='POST'&&/^\/values\/.+:append$/.test(tail)){ const rg=tail.slice(8).replace(/:append$/,''), t=tabOf(rg); if(!t) return J(route,400,{error:{code:400,message:'Unable to parse range: '+rg}});
    const all=sheets[t]; let last=all.length; while(last>0&&!(all[last-1]||[]).some(c=>cellStr(c)!=='')) last--; all.length=last; (body.values||[]).forEach(r=>all.push(r.slice()));
    env.sheetWrites.push({op:'append',tab:t,n:(body.values||[]).length}); return J(route,200,{updates:{updatedRange:t+'!A'+(last+1)+':Z'+all.length,updatedRows:(body.values||[]).length}}); }
  if(m==='POST'&&tail==='/values:batchUpdate'){ for(const x of body.data||[]){ const t=tabOf(x.range); if(!t) return J(route,400,{error:{code:400,message:'Unable to parse range: '+x.range}}); const a=parseA1(x.range.slice(t.length+1)), all=sheets[t];
      (x.values||[]).forEach((row,i)=>{ const r=a.r1+i; while(all.length<r) all.push([]); row.forEach((v,j)=>{ const c=a.c1+j; while(all[r-1].length<c) all[r-1].push(''); all[r-1][c-1]=v; }); }); env.sheetWrites.push({op:'update',tab:t}); }
    return J(route,200,{totalUpdatedCells:(body.data||[]).length}); }
  if(m==='POST'&&tail===':batchUpdate'){ for(const rq of body.requests||[]){ const dd=rq.deleteDimension; if(dd){ const t=tabs[dd.range.sheetId-1]; sheets[t].splice(dd.range.startIndex,dd.range.endIndex-dd.range.startIndex); env.sheetWrites.push({op:'delete',tab:t}); } } return J(route,200,{replies:[]}); }
  if(m==='POST'&&/:clear$/.test(tail)){ const rg=tail.slice(8).replace(/:clear$/,''), t=tabOf(rg); if(t) sheets[t]=[]; return J(route,200,{}); }
  if(m==='PUT'&&tail.startsWith('/values/')){ const rg=tail.slice(8), t=tabOf(rg); if(t) sheets[t]=(body.values||[]).map(r=>r.slice()); env.sheetWrites.push({op:'write',tab:t}); return J(route,200,{}); }
  return J(route,400,{error:{code:400,message:'시트 모의에 없는 호출: '+m+' '+tail}});
}
// 화면을 연다. opts.who: admin | sales(인력 「보기」) | hr(인력 「보기 · 수정」). 반환 {page, errs, close}
async function open(env,file,opts={}){
  const srv=await serve(env.root,env.SBM), port=srv.address().port; const br=await chromium.launch();
  const ctx=await br.newContext({viewport:opts.viewport||{width:1300,height:1000}});
  try{ await ctx.grantPermissions(['clipboard-read','clipboard-write']); }catch(e){}
  if(env.mode==='sheet') await ctx.addInitScript(()=>{ try{ sessionStorage.setItem('hfc_tok',JSON.stringify({t:'x',exp:Date.now()+3e11,email:'t@t.com',sc:'https://www.googleapis.com/auth/drive'})); localStorage.removeItem('hfc_lock'); }catch(e){} });
  await ctx.addInitScript(()=>{ window.Chart=function(){ return {destroy(){},update(){}}; }; window.Chart.register=()=>{}; window.Chart.defaults={font:{},plugins:{legend:{labels:{}}}}; });   // v4.8.0: 대시보드 · 자금수지의 그래프 도구(외부 파일)를 대신한다
  await ctx.addInitScript(env.SBM.initScript(env.sb,opts.who===undefined?'admin':opts.who));
  const page=await ctx.newPage(); const errs=[]; page.on('pageerror',e=>{ errs.push(e.message); env.pageErrors.push(file+': '+e.message); });
  page.on('dialog',d=>{ if(opts.onDialog) return Promise.resolve(opts.onDialog(d)).catch(()=>{}); return d.accept().catch(()=>{}); });   // v4.9.0: opts.onDialog 로 확인 창을 시험이 직접 처리할 수 있다
  await ctx.route('**/*',async route=>{ const u=route.request().url();
    if(u.startsWith('http://localhost')||u.startsWith('http://127.0.0.1')) return route.continue();
    if(u.includes('@supabase/supabase-js')) return route.fulfill({status:200,contentType:'text/javascript',body:fs.readFileSync(env.SBM.umdPath())});
    if(await env.SBM.handleRoute(route,env.sb)) return;
    if(/^https?:\/\/[^/]*(google\.com|googleapis\.com|gstatic\.com|googleusercontent\.com)\//.test(u)){ env.googleCalls.push(route.request().method()+' '+u);
      if(env.mode!=='sheet'){ if(u.includes('sheets.googleapis.com')) env.sheetCalls.push(route.request().method()+' '+u); return route.fulfill({status:400,contentType:'application/json',body:'{"error":{"code":400,"message":"화면은 구글에 접속하지 않는다(v5.0.0)"}}'}); } }   // v5.0.0: 전환 뒤(db) 환경에서는 구글 요청을 모의하지 않는다 — 남은 호출은 400 으로 드러난다
    if(u.includes('sheets.googleapis.com')) return sheetRoute(route,env);
    if(u.includes('googleapis.com/drive')) return route.fulfill({status:200,contentType:'application/json',body:'{"files":[]}'});
    return route.fulfill({status:200,contentType:'text/javascript',body:''}); });
  await page.goto('http://localhost:'+port+'/'+file);
  await page.waitForTimeout(opts.wait||1500);
  return {page,errs,port,close:async()=>{ await br.close(); srv.close(); }};
}
module.exports={make,seed,rows,open,parseA1,sheetRead};
