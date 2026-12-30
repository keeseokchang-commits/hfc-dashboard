// HFC cmn-sheet.js v4.6.0 — STF-CMN-01 인력 자료 읽기·쓰기 · STF-CMN-02 번호 발급 (DB)
// 근거: Phase 3 상세 설계서 phase3-hr-db-migration-design v0.1 §5.1·§5.2(사용자 승인 2026-12-29, 3-B). 이전 근거: 프로그램 설계서 §18(CMN-01)·§19(CMN-02).
// v4.6.0: 인력 자료(의뢰 · 후보 · 인력 · 거래처 등 18개)를 구글 시트가 아닌 DB 에서 읽고 DB 에 기록한다. 함수 이름과 인자 · 반환 값은 그대로 두었다(화면 코드는 바꾸지 않는다).
//   · 조회: DB 표 → 화면이 쓰던 모양(열 이름 = 시트의 열, 값은 글자, 코드 → 현재 이름). 전환이 확정되지 않았으면 조회를 멈추고 사유를 적는다.
//   · 저장: DB 함수 hr_tx 하나로 한다(추가 · 수정 · 삭제를 한 번에 — 전부 성공 또는 전부 취소). 번호와 수정 일시는 DB 가 정한다.
//   · 동시 수정: 화면이 읽은 수정 일시를 함께 보낸다. 다른 사용자가 먼저 수정했으면 거절하고, 「최신 내용 보기」 전에는 저장을 막는다(입력한 값은 그대로 둔다).
// 원칙: 읽기가 실패하면 쓰지 않는다 / 실제 차단은 DB 접근 규칙이 한다 / 거절 사유는 구분해 그대로 보여 준다(권한 없음 · 동시 수정 · 통신 오류 · 그 밖).
// 의존: schema.js(R·HEADERS·HR_TABS·HR_COLS·HR_DB·HR_DELETABLE·HR_CODE_COLS·hrDbType), common.js(toast), sb.js(sb), auth.js(authSbReady), db.js(dbState·dbHrAll·dbHrRows·dbHrCodes·dbS10Hr·dbErrInfo·dbShowNotCut)

// 화면에 그대로 보여 줄 수 있는 메시지
const HR_MSG={
  read:t=>`${hrTabLabel(t)} 자료를 읽을 수 없어 저장을 중단했습니다.`,
  conflict:'다른 사용자가 먼저 수정했습니다. 입력한 값은 그대로 남아 있습니다.',
  stale:'최신 내용을 확인한 뒤 저장할 수 있습니다. 「최신 내용 보기」를 눌러 주세요.',
  write:'저장하지 못했습니다. 다시 시도해 주세요.',
  notAllowed:t=>`${hrTabLabel(t)} 자료는 삭제가 허용되지 않습니다.`,
  noId:'번호를 정할 수 없어 저장을 중단했습니다.',
  notFound:'대상 행을 찾을 수 없습니다. 다시 불러와 주세요.',
};
// 시트 탭 이름(S27_PARTY) 또는 키(S27) → 화면에 보일 이름(거래처)
function hrTabLabel(t){ const k=Object.keys(HR_DB).find(x=>x===t||HR_TABS[x].tab===t); return k?HR_DB[k].name:String(t||''); }
const hrSleep=ms=>new Promise(r=>setTimeout(r,ms));
// 한국 시간 기준 오늘(YYYY-MM-DD) — 기기 시간대와 무관하게 같은 날짜
function hrToday(){ return new Date(Date.now()+9*3600*1000).toISOString().slice(0,10); }
// 한국 시간 기준 현재 일시(YYYY-MM-DD HH:mm:ss) — 화면 표시와 일시 열 입력에 쓴다(수정 일시 updated_at 은 DB 가 적는다)
function hrNow(){ return new Date(Date.now()+9*3600*1000).toISOString().slice(0,19).replace('T',' '); }

// ── 읽기 ─────────────────────────────────────────────────────────────────────
// 인력 코드 지도(코드군 → 이름·코드). 한 화면 안에서 60초 보관. 읽지 못하면 이전 지도(없으면 null — 이름 그대로 두고 동작)
let HR_CODEMAP=null, HR_CODEMAP_AT=0;
async function hrCodeMap(force){
  if(!force&&HR_CODEMAP&&Date.now()-HR_CODEMAP_AT<60000) return HR_CODEMAP;
  try{ await authSbReady(); HR_CODEMAP=hrCodeMapOf(await dbHrCodes(force)); HR_CODEMAP_AT=Date.now(); }catch(e){}
  return HR_CODEMAP;
}
const HR_CODE_SHEETS=[...new Set(HR_CODE_COLS.map(c=>c.sheet))];
// 한 자료 읽기 → 행 배열. S10 = 인력 코드 · 인력 설정값 · 계산 설정(설정 시트의 줄과 같은 모양), S03 = 투입 등록용 프로젝트 목록(번호 · 이름 · 기간만).
async function hrDbRead(k,st){
  if(k==='S10') return dbS10Hr(await dbHrCodes(true),st.hr,st.calc);
  if(k==='S03'){ const r=await sb().rpc('hr_project_list'); if(r.error) throw new Error(r.error.message||String(r.error));
    return (r.data||[]).map(x=>({project_id:String(x.project_id??''),project_name:String(x.project_name??''),start_date:String(x.start_date??'').slice(0,10),end_date:String(x.end_date??'').slice(0,10)})); }
  if(!HR_DB[k]) throw new Error('알 수 없는 자료입니다: '+k);
  return dbHrRows(k,await dbHrAll(k));
}
// 여러 자료 읽기. 반환 {tabs:{키:{ok,headers,rows,message?}}, failed:[키…], calls}
// 읽은 뒤: 코드 → 현재 이름(코드 관리에 없는 값은 그대로 보인다).
async function hrReadMany(keys){
  const out=await hrReadManyRaw(keys);
  if(!keys.some(k=>HR_CODE_SHEETS.includes(k))) return out;
  let map=null;
  if(out.tabs.S10&&out.tabs.S10.ok){ map=HR_CODEMAP=hrCodeMapOf(out.tabs.S10.rows); HR_CODEMAP_AT=Date.now(); } else map=await hrCodeMap();
  if(map) keys.forEach(k=>{ const t=out.tabs[k]; if(t&&t.ok&&HR_CODE_SHEETS.includes(k)) hrApplyCodeCols(k,t.rows,map,'names'); });
  return out;
}
async function hrReadManyRaw(keys){
  const out={tabs:{},failed:[],calls:0};
  const failAll=(message,status)=>{ keys.forEach(k=>{ out.tabs[k]={ok:false,headers:[],rows:[],message,status}; out.failed.push(k); }); return out; };
  let st;
  try{ await authSbReady(); st=await dbState(); }catch(e){ return failAll('데이터를 불러오지 못했습니다. 사유: '+(e.message||e),0); }
  if(st.hrSource!=='db'){ if(typeof dbShowNotCut==='function') dbShowNotCut(DB_HR_NOT_CUT); return failAll(DB_HR_NOT_CUT,'notcut'); }
  await Promise.all(keys.map(async k=>{
    out.calls++;
    try{ const rows=await hrDbRead(k,st); rows.forEach((o,i)=>{ o._row=i+2; }); out.tabs[k]={ok:true,headers:(HEADERS[k]||Object.keys(rows[0]||{}).filter(h=>h!=='_row')).slice(),rows}; }
    catch(e){ out.tabs[k]={ok:false,headers:[],rows:[],message:'데이터를 불러오지 못했습니다. 사유: '+(e.message||e),status:0}; }
  }));
  keys.forEach(k=>{ if(!out.tabs[k].ok) out.failed.push(k); });
  return out;
}
// 한 행을 번호로 다시 읽는다(저장 직전 확인용). 없으면 null, 읽지 못하면 undefined. 코드 열은 현재 이름으로 바꾼다.
async function hrReadOne(k,id){
  if(!HR_DB[k]) return undefined;
  try{
    await authSbReady();
    const r=await sb().from(HR_DB[k].table).select('*').eq(HR_COLS[k][0].name,id);
    if(r.error) return undefined;
    const rows=dbHrRows(k,r.data||[]); if(!rows.length) return null;
    if(HR_CODE_SHEETS.includes(k)) hrApplyCodeCols(k,rows,await hrCodeMap(),'names');
    return rows[0];
  }catch(e){ return undefined; }
}
// 열 이름 줄 — 과거 호환(시트의 실제 열 이름 줄을 확인하던 함수). DB 의 열은 정의(js/schema.js)와 같다.
async function hrHeader(k){ return HR_TABS[k]?{ok:true,header:HEADERS[k].slice()}:{ok:false,code:'BAD_TAB',message:'알 수 없는 자료입니다: '+k}; }

// ── STF-CMN-02 번호 발급 ─────────────────────────────────────────────────────
// 번호는 저장할 때 DB 가 발급한다(hr_tx). 이 함수는 다음 번호를 미리 알아야 하는 곳을 위한 것이다 — 발급만 하고 저장하지 않은 번호는 다시 발급될 수 있다.
// 반환 {ok:true, ids:[…]} / {ok:false, message}
async function hrNextIds(k,count=1,year){
  const spec=HR_TABS[k]&&HR_TABS[k].id;
  if(!spec) return {ok:false,message:HR_MSG.noId};
  try{
    await authSbReady();
    const r=await sb().rpc('hr_next_ids',{p_key:k,p_count:count,p_year:year?String(year):null});
    if(r.error) return {ok:false,code:'READ_FAIL',message:HR_MSG.noId};
    return {ok:true,ids:r.data||[]};
  }catch(e){ return {ok:false,code:'READ_FAIL',message:HR_MSG.noId}; }
}

// ── STF-CMN-01 쓰기 ──────────────────────────────────────────────────────────
// 화면의 값 1칸 → DB 로 보낼 값. 빈 글자는 그대로 보낸다(DB 가 빈 값으로 저장한다). 숫자 열은 쉼표를 지우고 숫자로(종전 시트 저장과 같은 규칙).
function hrDbVal(k,col,v){
  if(v===undefined||v===null) return '';
  if(typeof v==='string'&&v.slice(0,2)==='@@') return v;   // 같은 묶음에서 앞서 추가한 행의 번호를 가리키는 표시
  const c=(HR_COLS[k]||[]).find(x=>x.name===col), ty=c?hrDbType(c.type):'text';
  if(ty==='int'||ty==='num'){
    const t=String(v).replace(/,/g,'').trim();
    if(t==='') return ZERO_DEFAULT_COLS.has(col)?0:'';
    const n=ty==='int'?parseInt(t,10):parseFloat(t);
    return Number.isFinite(n)?n:(ZERO_DEFAULT_COLS.has(col)?0:'');
  }
  return String(v);
}
// 화면의 행(객체) → DB 로 보낼 행. 정의에 있는 열만, 값이 정해진(undefined 가 아닌) 칸만 보낸다. 코드 열은 이름 → 코드.
function hrDbRow(k,obj,map){
  const rec={...obj}; delete rec._row;
  if(HR_CODE_SHEETS.includes(k)&&map) hrApplyCodeCols(k,[rec],map,'codes');
  const out={}; HEADERS[k].forEach(h=>{ if(rec[h]!==undefined) out[h]=hrDbVal(k,h,rec[h]); });
  return out;
}
// 동시 수정 거절 뒤의 잠금: 「최신 내용 보기」(화면을 다시 읽음) 전에는 저장하지 않는다 — 옛 내용 위에 다시 저장하는 실수를 막는다.
let HR_STALE=false;
function hrStaleOn(){
  HR_STALE=true;
  if(typeof document==='undefined') return;
  if(!document.getElementById('hrStale')){
    const d=document.createElement('div'); d.id='hrStale'; d.setAttribute('role','alert');
    d.style.cssText='position:sticky;top:8px;z-index:30;margin:0 0 12px;padding:10px 14px;border:1px solid #FCA5A5;background:#FEF2F2;color:#B91C1C;border-radius:10px;font-size:13px;line-height:1.5;display:flex;align-items:center;gap:10px;flex-wrap:wrap';
    d.innerHTML='<span id="hrStaleMsg"></span><button type="button" class="btn btn-secondary btn-sm" id="hrStaleBtn" style="margin-left:auto">최신 내용 보기</button>';
    d.querySelector('#hrStaleMsg').textContent=HR_MSG.conflict;
    d.querySelector('#hrStaleBtn').addEventListener('click',hrStaleView);
    const host=document.querySelector('main')||document.body; host.insertBefore(d,host.firstChild);
  }
  if(typeof hrRoStale==='function') hrRoStale(true);
}
function hrStaleOff(){
  if(!HR_STALE) return; HR_STALE=false;
  if(typeof document==='undefined') return;
  const d=document.getElementById('hrStale'); if(d) d.remove();
  if(typeof hrRoStale==='function') hrRoStale(false);
}
async function hrStaleView(){
  hrStaleOff();
  if(typeof reload==='function') await reload(); else if(typeof loadAll==='function') await loadAll(); else location.reload();
}
// 묶음 저장: ops 를 순서대로 실행하고 하나라도 실패하면 전부 취소한다(DB 함수 hr_tx).
//   ops: [{t:'a', k, row, ref?, year?} | {t:'u', k, id, ch, base?} | {t:'d', k, id, base?}] — row · ch 는 화면의 값 그대로(코드 열은 이름이어도 된다).
//   ref: 이 행의 번호를 뒤의 작업이 '@@ref' 로 가리킨다(새 인력을 만들고 그 역할 · 경력을 함께 추가할 때).
// 반환 {ok:true, res:[{id, updated_at}]} / {ok:false, code, message} — code: CONFLICT 동시 수정 / NOT_FOUND 대상 없음 / PERM 권한 없음 / NET 통신 오류 / WRITE_FAIL 그 밖
async function hrTx(ops){
  if(!ops||!ops.length) return {ok:true,res:[]};
  if(HR_STALE) return {ok:false,code:'CONFLICT',message:HR_MSG.stale};
  for(const o of ops){ if(!HR_TABS[o.k]) return {ok:false,code:'BAD_TAB',message:'알 수 없는 자료입니다: '+o.k}; }
  let map=null; if(ops.some(o=>HR_CODE_SHEETS.includes(o.k))) map=await hrCodeMap();
  const send=ops.map(o=>{
    if(o.t==='a'){ const x={t:'a',k:o.k,row:hrDbRow(o.k,o.row||{},map)}; if(o.ref) x.ref=o.ref; if(o.year) x.year=String(o.year); return x; }
    if(o.t==='u'){ const x={t:'u',k:o.k,id:o.id,ch:hrDbRow(o.k,o.ch||{},map)}; if(o.base!==undefined) x.base=String(o.base??''); return x; }
    const x={t:'d',k:o.k,id:o.id}; if(o.base!==undefined) x.base=String(o.base??''); return x;
  });
  let r;
  try{ await authSbReady(); r=await sb().rpc('hr_tx',{p_ops:send}); }
  catch(e){ return {ok:false,code:'NET',message:'통신 오류 — 인터넷 연결을 확인한 뒤 다시 저장해 주세요. ('+(e.message||e)+')'}; }
  if(r.error){
    const i=dbErrInfo(r.error);
    if(i.kind==='conflict'){ hrStaleOn(); return {ok:false,code:'CONFLICT',message:HR_MSG.conflict}; }
    if(i.kind==='gone') return {ok:false,code:'NOT_FOUND',message:HR_MSG.notFound};
    if(i.kind==='perm') return {ok:false,code:'PERM',message:'권한 없음 — '+i.msg};
    if(i.kind==='net') return {ok:false,code:'NET',message:'통신 오류 — 인터넷 연결을 확인한 뒤 다시 저장해 주세요. ('+i.msg+')'};
    return {ok:false,code:'WRITE_FAIL',message:'저장하지 못했습니다. 사유: '+i.msg};
  }
  return {ok:true,res:Array.isArray(r.data)?r.data:[]};
}
// 행 추가: 번호 칸이 비어 있으면 DB 가 발급한다. opts.year — 연도형 번호(의뢰)의 기준 연도(없으면 접수일의 연도).
// 반환 {ok, id, updated_at} / {ok:false, code, message}
async function hrAppend(k,obj,opts={}){
  if(!HR_TABS[k]) return {ok:false,code:'BAD_TAB',message:'알 수 없는 자료입니다: '+k};
  const r=await hrTx([{t:'a',k,row:obj,year:opts.year}]);
  if(!r.ok) return r;
  return {ok:true,id:(r.res[0]||{}).id,updated_at:(r.res[0]||{}).updated_at};
}
// 여러 행을 한 번에 추가한다(전부 성공 또는 전부 취소). 반환 {ok:true, ids:[…], rows:[{…}]} / {ok:false, message}
async function hrAppendMany(k,objs){
  if(!HR_TABS[k]) return {ok:false,code:'BAD_TAB',message:'알 수 없는 자료입니다: '+k};
  if(!objs.length) return {ok:true,ids:[],rows:[]};
  const r=await hrTx(objs.map(o=>({t:'a',k,row:o})));
  if(!r.ok) return r;
  const idName=HEADERS[k][0];
  return {ok:true,ids:r.res.map(x=>x.id),rows:objs.map((o,i)=>({...o,[idName]:r.res[i].id,...(r.res[i].updated_at?{updated_at:r.res[i].updated_at}:{})}))};
}
// 행 수정: 바뀐 칸만 보낸다. opts.readUpdatedAt — 화면이 읽은 수정 일시(수정 일시 열이 있는 자료는 필수). 지금 값과 다르면 CONFLICT.
async function hrUpdate(k,id,changes,opts={}){
  if(!HR_TABS[k]) return {ok:false,code:'BAD_TAB',message:'알 수 없는 자료입니다: '+k};
  const hasUpd=HEADERS[k].includes('updated_at');
  if(hasUpd&&opts.readUpdatedAt===undefined) return {ok:false,code:'NO_BASIS',message:'읽은 시점의 수정일시가 필요합니다.'};
  const bad=Object.keys(changes).filter(c=>!HEADERS[k].includes(c)); if(bad.length) return {ok:false,code:'BAD_COL',message:'정의에 없는 열입니다: '+bad.join(', ')};
  const op={t:'u',k,id,ch:changes}; if(hasUpd) op.base=opts.readUpdatedAt;
  const r=await hrTx([op]);
  if(!r.ok) return r;
  return {ok:true,updated_at:(r.res[0]||{}).updated_at};
}
// 행 삭제: 허용한 자료만(HR_DELETABLE — DB 도 같은 범위만 허용한다). 삭제 뒤 호출한 화면은 자료를 다시 읽어야 한다.
async function hrDelete(k,id,opts={}){
  if(!HR_TABS[k]) return {ok:false,code:'BAD_TAB',message:'알 수 없는 자료입니다: '+k};
  if(!HR_DELETABLE.has(k)) return {ok:false,code:'NOT_ALLOWED',message:HR_MSG.notAllowed(k)};   // 통신 전에 거절
  const op={t:'d',k,id}; if(opts.readUpdatedAt!==undefined&&HEADERS[k].includes('updated_at')) op.base=opts.readUpdatedAt;
  const r=await hrTx([op]);
  if(!r.ok) return r;
  return {ok:true};
}
if(typeof module!=='undefined'&&module.exports) module.exports={hrDbVal};
