// v5.0.0(Phase 5): 화면에서 삭제한 이전 도구 소스를 시험 도우미로 보관한다 — 시험 자료를 DB 모양으로 변환하는 계산과 이전 · 전환용 DB 함수 시험이 쓴다. 화면은 불러오지 않는다.
// HFC migrate-fin.js v4.8.0 — 자금 데이터 이전 도구: 자금 시트 10개 + 설정 시트(S10)의 남은 항목 → DB
// (설계서 phase4-fin-db-migration-design v0.1 §6, 사용자 승인 2026-12-30, 4-A. v4.8.0: 4-B — 전환 확정 · 전환 해제 §6.4)
// 구성: ① 점검·대조 계산(순수 함수 — DOM·통신 없음, tests/calc_migrate_fin.js 와 tests/db_fin.mjs 가 단독 실행) ② 설정 화면 「자금 데이터 이전」 카드의 동작.
// 원칙: ① 도구는 값을 임의로 바꾸지 않는다. 숫자의 쉼표 제거만 적용하고, 빈 값은 빈 값 그대로 옮긴다(0 으로 채우지 않는다). 형식에 맞지 않는 값은 목록으로 보여 준다.
//       ② 미리보기와 대조는 DB 를 바꾸지 않는다. DB 를 바꾸는 것은 「이전 실행」(DB 함수 fin_migrate_begin → fin_migrate_put → fin_migrate_end)뿐이다.
//       ③ 프로젝트가 없는 행, 통장 거래가 없는 대사 연결, 코드가 없는 이름은 값을 그대로 옮기고 목록만 보여 준다(빼면 자금수지 합계가 달라진다 — 설계서 §4.2 · §6.2).
//       ④ 4-A 에서는 화면이 계속 구글 시트를 이용한다. 이 표를 읽고 쓰는 것은 이 카드뿐이다.
// 의존: schema.js(R·HEADERS·FIN_DB·FIN_DB_ORDER·FIN_SET_DB·FIN_DB_GROUPS·HR_CODE_DB·CALC_SETTING_KEYS·HR_SETTING_KEYS·S10_HR_SETTING_CAT),
//       migrate.js(mgEsc·mgNum·mgEl·mgJson), integrity.js(integGroupB — 대사 중복 연결 판정), common.js(toast·SHEETS_ID), sb.js(sb·sbKst), auth.js(authSbReady·authFetch·authMe).

const _FS=typeof FIN_DB!=='undefined'?{FIN_DB,FIN_DB_ORDER,FIN_SET_DB,FIN_DB_GROUPS,HEADERS,HR_CODE_DB,CALC_SETTING_KEYS,HR_SETTING_KEYS,S10_HR_SETTING_CAT}:require('../../js/schema.js');
const FM_KEYS=[..._FS.FIN_DB_ORDER,'SET'];   // 기록 순서. SET = 자금 코드 · 설정값(설정 시트의 남은 항목)
const FM_SHEET_OF=k=>k==='SET'?'S10':k;      // 읽는 시트(R 의 키)
// 표의 열 정의 [{name, id(번호 열인가), type(DB 형식)}]
function fmCols(k){
  if(k==='SET') return _FS.FIN_SET_DB.cols.map(c=>({name:c,id:c==='sid',type:c==='sort'?'int':'text'}));
  const D=_FS.FIN_DB[k]; return _FS.HEADERS[k].map(c=>({name:c,id:c===D.pk,type:D.types[c]||'text'}));
}
const fmPk=k=>k==='SET'?'sid':_FS.FIN_DB[k].pk;
const fmName=k=>k==='SET'?_FS.FIN_SET_DB.name:_FS.FIN_DB[k].name;
const fmTable=k=>k==='SET'?_FS.FIN_SET_DB.table:_FS.FIN_DB[k].table;
const FM_HOWTO={int:'숫자(소수점 없이) 또는 빈 칸으로 입력',num:'숫자 또는 빈 칸으로 입력',date:'날짜 형식(예: 2026-03-01) 또는 빈 칸으로 입력',ym:'연-월 형식(예: 2026-03) 또는 빈 칸으로 입력',
  dtp:'날짜로 시작하는 일시(예: 2026-03-01 09:30:00)로 입력',req:'값을 입력'};
const fmSplit=s=>String(s||'').split(',').map(x=>x.trim()).filter(Boolean);   // 대사 연결(통장 거래 번호의 쉼표 목록)

// ── ① 계산(순수 함수) ──────────────────────────────────────────────
// 시트 값 1칸을 형식에 맞는 글자로 바꾼다. {ok:true, v} 또는 {ok:false}. 빈 값은 ''(DB 에는 null 로 보낸다).
function fmCell(c,raw){
  const s=String(raw??''), t=s.trim();
  switch(c.type){
    case 'int': { const x=t.replace(/,/g,''); if(x==='') return {ok:true,v:''}; return /^-?\d+$/.test(x)?{ok:true,v:String(parseInt(x,10))}:{ok:false}; }
    case 'num': { const x=t.replace(/,/g,''); if(x==='') return {ok:true,v:''}; return /^-?\d+(\.\d+)?$/.test(x)?{ok:true,v:String(Number(x))}:{ok:false}; }
    case 'date': { if(t==='') return {ok:true,v:''}; const m=t.match(/^(\d{4})-(\d{2})-(\d{2})$/); if(!m) return {ok:false};
      const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3])); return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]?{ok:true,v:t}:{ok:false}; }
    case 'ym': return t===''||/^\d{4}-(0[1-9]|1[0-2])$/.test(t)?{ok:true,v:t}:{ok:false};
    case 'dtp': return t===''||/^\d{4}-\d{2}-\d{2}/.test(t)?{ok:true,v:t}:{ok:false};
    default: return {ok:true,v:c.id?t:(t===''?'':s)};   // 번호는 앞뒤 공백 제거, 공백뿐인 글자는 빈 값
  }
}
// 시트 1개 점검. values: 시트에서 읽은 그대로(첫 줄 = 열 이름).
// 반환: {key, rows(이전할 값), rowNos(각 행의 시트 행 번호), ids(번호가 있는 모든 행의 번호), n, skipped, issues, notes}
// issues 항목: {key, type:'header'|'dup'|'format'|'limit', row, col, val, msg}
function fmCheck(key,values){
  const cols=fmCols(key), pk=fmPk(key), D=_FS.FIN_DB[key], name=fmName(key);
  const out={key,rows:[],rowNos:[],ids:new Set(),n:0,skipped:0,issues:[],notes:[]};
  const head=((values&&values[0])||[]).map(x=>String(x??'').trim());
  if(!head.length){ out.issues.push({key,type:'header',row:1,col:'',val:'',msg:name+' 시트를 읽지 못했거나 열 이름 줄이 없습니다.'}); return out; }
  const idx={}; cols.forEach(c=>{ idx[c.name]=head.indexOf(c.name); });
  if(idx[pk]<0){ out.issues.push({key,type:'header',row:1,col:pk,val:'',msg:name+' 시트의 열 이름 줄에 번호 열('+pk+')이 없습니다.'}); return out; }
  const missing=cols.filter(c=>idx[c.name]<0).map(c=>c.name), extra=head.filter(h=>h&&!cols.some(c=>c.name===h));
  if(missing.length) out.notes.push('시트에 없는 열 '+missing.length+'개는 빈 값으로 이전: '+missing.join(', '));
  if(extra.length) out.notes.push('이전하지 않는 열 '+extra.length+'개: '+extra.join(', '));
  const seen=new Map();
  for(let i=1;i<values.length;i++){
    const r=values[i]||[], rowNo=i+1, get=h=>idx[h]<0?'':String(r[idx[h]]??'');
    const id=get(pk).trim();
    if(id===''){ if(r.some(c=>String(c??'').trim()!=='')) out.skipped++; continue; }
    out.n++; out.ids.add(id);
    const o={}; let bad=false;
    cols.forEach(c=>{
      const raw=get(c.name), x=fmCell(c,raw);
      if(!x.ok){ bad=true; out.issues.push({key,type:'format',row:rowNo,col:c.name,val:raw,msg:FM_HOWTO[c.type]}); return; }
      if(D.req.includes(c.name)&&x.v===''){ bad=true; out.issues.push({key,type:'format',row:rowNo,col:c.name,val:raw,msg:FM_HOWTO.req}); return; }
      o[c.name]=x.v;
    });
    if(seen.has(id)){ out.issues.push({key,type:'dup',row:rowNo,col:pk,val:id,msg:seen.get(id)+'행과 같은 번호 — 한 행만 남기기'}); continue; }
    seen.set(id,rowNo);
    if(!bad){ out.rows.push(o); out.rowNos.push(rowNo); }
  }
  return out;
}
// 설정 시트(S10)의 줄이 이미 DB 로 옮긴 항목인가: 인력 코드 4종(hr_code), 계산 설정 · 인력 설정값(app_setting).
function fmSetMoved(cat,key){
  if(_FS.HR_CODE_DB.cats.includes(cat)) return true;
  return cat===_FS.S10_HR_SETTING_CAT&&(_FS.CALC_SETTING_KEYS.includes(key)||_FS.HR_SETTING_KEYS.includes(key));
}
// 자금 코드 · 설정값: 설정 시트(S10)에서 이미 옮긴 줄을 뺀 나머지. 항목 키가 빈 줄은 건너뛴다. sid = 분류/항목 키, sort = 시트의 줄 순서.
function fmSetCheck(values){
  const out={key:'SET',rows:[],rowNos:[],ids:new Set(),n:0,skipped:0,issues:[],notes:[],moved:0};
  const head=((values&&values[0])||[]).map(x=>String(x??'').trim()), need=['setting_key','category'];
  if(!head.length){ out.issues.push({key:'SET',type:'header',row:1,col:'',val:'',msg:'설정 시트(S10)를 읽지 못했거나 열 이름 줄이 없습니다.'}); return out; }
  const lost=need.filter(h=>head.indexOf(h)<0);
  if(lost.length){ out.issues.push({key:'SET',type:'header',row:1,col:lost.join(', '),val:'',msg:'설정 시트(S10)의 열 이름 줄에 '+lost.join(', ')+' 열이 없습니다.'}); return out; }
  const ix=h=>head.indexOf(h), seen=new Map(); let sort=0;
  for(let i=1;i<values.length;i++){
    const r=values[i]||[], get=h=>ix(h)<0?'':String(r[ix(h)]??''), cat=get('category').trim(), key=get('setting_key').trim();
    if(key===''){ if(r.some(c=>String(c??'').trim()!=='')) out.skipped++; continue; }
    if(fmSetMoved(cat,key)){ out.moved++; continue; }
    const sid=cat+'/'+key; out.n++; out.ids.add(sid);
    if(seen.has(sid)){ out.issues.push({key:'SET',type:'dup',row:i+1,col:'setting_key',val:key,msg:seen.get(sid)+'행과 같은 분류 · 같은 항목 — 한 행만 남기기'}); continue; }
    seen.set(sid,i+1); sort++;
    const o={sid,setting_key:key,category:cat,sort:String(sort)}; ['setting_value','description','updated_at','code_id','is_active'].forEach(h=>{ const v=get(h); o[h]=v.trim()===''?'':v; });
    out.rows.push(o); out.rowNos.push(i+1);
  }
  if(out.moved) out.notes.push('이미 DB 에 있는 인력 코드 · 계산 설정 · 인력 설정값 '+out.moved+'줄 제외');
  if(out.skipped) out.notes.push('항목 키가 비어 건너뛴 줄 '+out.skipped+'건');
  return out;
}
// 값을 그대로 옮기되 목록으로 보여 줄 항목(설계서 §6.2 의 4 · 5 · 6). checked: {키: fmCheck 결과}, projIds: 프로젝트 번호 집합(없으면 프로젝트 점검을 건너뛴다).
// 반환: {orphan, ghost, nocode, badcode} — 각 항목 [{key,row,text}]. projSkipped: 프로젝트 번호를 읽지 못함.
function fmKeep(checked,projIds){
  const out={orphan:[],ghost:[],nocode:[],badcode:[],projSkipped:!projIds};
  const det=checked.S08_DETAIL, tx=det?det.ids:null;
  _FS.FIN_DB_ORDER.forEach(k=>{ const c=checked[k]; if(!c) return; const D=_FS.FIN_DB[k];
    c.rows.forEach((r,i)=>{ const row=c.rowNos[i], id=r[D.pk];
      if(D.proj&&projIds){ const p=String(r[D.proj]||'').trim(); if(p&&!projIds.has(p)) out.orphan.push({key:k,row,text:id+' · 프로젝트 '+p+' 없음'}); }
      if(D.match&&tx) fmSplit(r.matched_txn_id).forEach(t=>{ if(!tx.has(t)) out.ghost.push({key:k,row,text:id+' · 통장 거래 '+t+' 없음'}); });
    }); });
  const set=checked.SET, codes=cat=>new Set((set?set.rows:[]).filter(r=>r.category===cat&&r.code_id).map(r=>r.code_id));
  [['S08_DETAIL','category','type_code','txn_type'],['S06','category','item_code','fixed_item']].forEach(([k,nm,cd,cat])=>{ const c=checked[k]; if(!c) return; const ok=codes(cat);
    c.rows.forEach((r,i)=>{ const row=c.rowNos[i], n=String(r[nm]||'').trim(), code=String(r[cd]||'').trim();
      if(code){ if(set&&!ok.has(code)) out.badcode.push({key:k,row,text:r[_FS.FIN_DB[k].pk]+' · '+cd+' '+code+' 가 설정에 없음'}); }
      else if(n) out.nocode.push({key:k,row,text:r[_FS.FIN_DB[k].pk]+' · 「'+n+'」에 코드 없음'}); }); });
  return out;
}
// DB 로 보낼 모양: 빈 값은 null.
function fmPayload(key,rows){ const cols=fmCols(key); return rows.map(r=>{ const o={}; cols.forEach(c=>{ const v=r[c.name]; o[c.name]=v===undefined||v===''?null:v; }); return o; }); }
// DB 에서 읽은 값 1칸을 대조용 글자로 바꾼다(fmCell 의 결과와 같은 모양).
function fmDbCell(type,v){
  if(v===null||v===undefined) return '';
  if(type==='int') return String(v);
  if(type==='num') return String(Number(v));
  if(type==='date') return String(v).slice(0,10);
  return String(v);
}
// 업무 합계(설계서 §6.3). t: {키: [대조용 글자 행]}. 금액 합계는 원 단위, 건수는 상태가 기록된 행 수.
function fmTotals(t){
  const g=k=>t[k]||[], n=v=>{ const x=Number(String(v??'').replace(/,/g,'')); return Number.isFinite(x)?x:0; };
  const sum=(k,c)=>g(k).reduce((a,r)=>a+n(r[c]),0), cnt=(k,f)=>g(k).filter(f).length, has=c=>r=>String(r[c]??'').trim()!=='';
  const out=[];
  out.push(['매출 공급가액 합계',sum('S04','tax_invoice_amt')],['매출 부가세 합계',sum('S04','vat_amt')],['매출 수금 예정액 합계',sum('S04','cash_recv_amt')],
    ['매출 발행 건수',cnt('S04',has('invoice_date'))],['매출 입금완료 건수',cnt('S04',r=>r.is_received==='Y')],['매출 대사 연결 건수',cnt('S04',has('matched_txn_id'))]);
  out.push(['매입 금액 합계',sum('S05','amount')],['매입 부가세 합계',sum('S05','vat_amt')],
    ['매입 수취 건수',cnt('S05',has('invoice_date'))],['매입 지급완료 건수',cnt('S05',has('pay_actual_date'))],['매입 대사 연결 건수',cnt('S05',has('matched_txn_id'))]);
  out.push(['고정비 금액 합계',sum('S06','amount')],['고정비 지급완료 건수',cnt('S06',has('pay_actual_date'))],['고정비 대사 연결 건수',cnt('S06',has('matched_txn_id'))]);
  const tx=g('S08_DETAIL').slice().sort((a,b)=>String(a.txn_date).localeCompare(String(b.txn_date))||String(a.txn_id).localeCompare(String(b.txn_id)));
  out.push(['통장 입금 합계',sum('S08_DETAIL','inflow_amt')],['통장 출금 합계',sum('S08_DETAIL','outflow_amt')],['통장 마지막 거래의 잔액',tx.length?n(tx[tx.length-1].balance):0]);
  out.push(['지급 스케줄 세전 합계',sum('S15','gross_amt')],['지급 스케줄 공제 합계',sum('S15','withheld_amt')+sum('S15','ins_emp_amt')],['지급 스케줄 실지급 합계',sum('S15','net_amt')],
    ['지급 스케줄 회사 부담 합계',sum('S15','employer_amt')],['지급 스케줄 확정 건수',cnt('S15',r=>r.est_status==='확정')],['지급 스케줄 지급완료 건수',cnt('S15',has('pay_actual_date'))]);
  out.push(['부가세 납부 예정 합계',sum('S13','estimated_payment')],['부가세 실납부 합계',sum('S13','actual_payment')]);
  return out;
}
// 대조 3단계: 행 수 / 모든 행의 모든 열 / 업무 합계. sheet: {키:[이전할 값]}, db: {키:[DB 행]}
function fmCompare(sheet,db){
  const res={ok:true,tabs:{},totals:[],countOk:true,cellOk:true,totalOk:true}, dbCanon={};
  FM_KEYS.forEach(k=>{
    const cols=fmCols(k), pk=fmPk(k), s=sheet[k]||[], d=db[k]||[];
    const dc=d.map(r=>{ const o={}; cols.forEach(c=>{ o[c.name]=fmDbCell(c.type,r[c.name]); }); return o; }); dbCanon[k]=dc;
    const dm=new Map(dc.map(r=>[r[pk],r])), sm=new Set(s.map(r=>r[pk])), diffs=[];
    s.forEach(r=>{ const x=dm.get(r[pk]); if(!x){ diffs.push({id:r[pk],col:'(행)',sheet:'있음',db:'없음'}); return; }
      cols.forEach(c=>{ if(String(r[c.name]??'')!==x[c.name]) diffs.push({id:r[pk],col:c.name,sheet:String(r[c.name]??''),db:x[c.name]}); }); });
    dc.forEach(r=>{ if(!sm.has(r[pk])) diffs.push({id:r[pk],col:'(행)',sheet:'없음',db:'있음'}); });
    res.tabs[k]={sheetN:s.length,dbN:d.length,diffN:diffs.length,diffs};
    if(s.length!==d.length) res.countOk=false;
    if(diffs.length) res.cellOk=false;
  });
  const a=fmTotals(sheet), b=fmTotals(dbCanon);
  a.forEach(([name,v],i)=>{ const ok=v===b[i][1]; res.totals.push({name,sheet:v,db:b[i][1],ok}); if(!ok) res.totalOk=false; });
  res.ok=res.countOk&&res.cellOk&&res.totalOk;
  return res;
}
// 「이전 실행」을 켤 수 있는지와 꺼진 사유(버튼 옆에 그대로 적는다).
function fmCanRun(pv,source){
  if(source==='db') return {ok:false,why:'전환이 확정되어 다시 이전할 수 없습니다.'};
  if(!pv) return {ok:false,why:'미리보기를 먼저 실행해 주세요.'};
  if(pv.error) return {ok:false,why:'시트를 읽지 못했습니다. 미리보기를 다시 실행해 주세요.'};
  if(pv.issues.length) return {ok:false,why:'수정이 필요한 값 '+pv.issues.length+'건 — 시트에서 수정 후 미리보기를 다시 실행'};
  return {ok:true,why:''};
}
// 묶음(화면의 한 줄) 요약. 반환: [{name, keys, sheetN, moveN, dbN, issues:{format,dup,header,limit}, skipped}]
function fmGroupSummary(pv,dbN){
  return _FS.FIN_DB_GROUPS.map(g=>{
    const o={name:g.name,keys:g.keys,sheetN:null,moveN:null,dbN:null,issues:{format:0,dup:0,header:0,limit:0},skipped:0};
    if(pv&&!pv.error){ o.sheetN=0; o.moveN=0; g.keys.forEach(k=>{ const c=pv.checked[k]; if(!c) return; o.sheetN+=c.n; o.moveN+=c.rows.length; o.skipped+=c.skipped; });
      pv.issues.forEach(x=>{ if(g.keys.includes(x.key)) o.issues[x.type]++; }); }
    if(dbN&&g.keys.every(k=>dbN[k]!==undefined)) o.dbN=g.keys.reduce((a,k)=>a+Number(dbN[k]||0),0);
    return o;
  });
}
if(typeof module!=='undefined'&&module.exports) module.exports={FM_KEYS,FM_SHEET_OF,fmCols,fmPk,fmName,fmTable,fmCell,fmCheck,fmSetCheck,fmSetMoved,fmKeep,fmPayload,fmDbCell,fmTotals,fmCompare,fmCanRun,fmGroupSummary,fmSplit};

// ── ② 설정 화면 「자금 데이터 이전」 카드 ───────────────────────────
const FM={source:'sheet',last:null,cmp:null,pv:null,dbN:null,busy:false,loadErr:'',runErr:'',open:{},cmpDetail:null};
const FM_CHUNK=400;   // 한 번에 보내는 행 수
// 「전환 확정」을 쓸 수 있는가(v4.8.0). last: 마지막 이전 결과, cmp: 마지막 대조 결과.
function fmCanFix(source,last,cmp){
  if(source==='db') return {ok:false,why:'전환이 확정되어 있습니다.'};
  if(!last) return {ok:false,why:'「이전 실행」을 먼저 실행해 주세요.'};
  if(!cmp) return {ok:false,why:'「대조」를 먼저 실행해 주세요.'};
  if(new Date(cmp.at)<new Date(last.at)) return {ok:false,why:'대조한 뒤에 이전을 다시 실행했습니다. 「대조」를 다시 실행해 주세요.'};
  if(!cmp.ok) return {ok:false,why:'대조 결과에 차이가 있습니다. 차이를 해소한 뒤 다시 대조해 주세요.'};
  return {ok:true,why:''};
}
const fmSheetsApi=()=>`https://sheets.googleapis.com/v4/spreadsheets/${SHEETS_ID}`;
async function fmBusy(btn,label,fn){
  if(FM.busy) return; FM.busy=true;
  const html=btn.innerHTML, set=t=>{ btn.innerHTML='<span class="spinner" style="width:14px;height:14px;border-width:2px;vertical-align:-2px"></span> '+mgEsc(t); };
  btn.disabled=true; set(label);
  try{ return await fn(set); } finally{ FM.busy=false; if(btn.isConnected) btn.innerHTML=html; fmRender(); }
}
async function fmGoogle(url,what){
  const res=await authFetch(url);
  if(!res.ok){ let why=''; try{ why=(((await res.json())||{}).error||{}).message||''; }catch(e){} throw new Error(what+'을(를) 읽지 못했습니다('+res.status+(why?' · '+why:'')+').'); }
  return res.json();
}
// 프로젝트 번호 전체(DB). 읽지 못하면 null — 프로젝트 점검만 건너뛴다(이전은 막지 않는다).
async function fmProjectIds(){
  try{ let out=[], total=null;
    for(;;){ const r=await sb().from('sales_project').select('project_id',{count:'exact'}).order('project_id').range(out.length,out.length+999);
      if(r.error) return null; if(total===null) total=r.count; const got=r.data||[]; out=out.concat(got); if(!got.length||total===null||out.length>=total) break; }
    return new Set(out.map(x=>String(x.project_id)));
  }catch(e){ return null; }
}
// 시트 11개(자금 10 + 설정)를 읽어 점검한다(DB 는 바꾸지 않는다). 구글 호출은 3회: 값(여러 범위) + 시트 크기 + 한도 아래 구간(시트 크기가 한도보다 큰 시트만, 여러 범위).
async function fmReadSheets(set){
  const keys=FM_KEYS, ranges=keys.map(k=>R[FM_SHEET_OF(k)][0]+'!'+R[FM_SHEET_OF(k)][1]);
  if(set) set('시트 '+keys.length+'개 읽는 중…');
  const j=await fmGoogle(fmSheetsApi()+'/values:batchGet?'+ranges.map(r=>'ranges='+encodeURIComponent(r)).join('&'),'자금 시트');
  const vr=j.valueRanges||[]; if(vr.length!==keys.length) throw new Error('자금 시트를 읽지 못했습니다(받은 범위 '+vr.length+' / '+keys.length+').');
  if(set) set('행 수 한도 확인 중…');
  // 읽기 한도를 넘는 행이 있는지: 시트의 전체 행 수가 한도 이하면 넘는 행이 없다. 더 크면 한도 바로 아래 칸에 값이 있는지 본다(시트 크기 밖을 조회하면 구글이 400 으로 거절하므로 크기를 먼저 확인한다).
  const meta=await fmGoogle(fmSheetsApi()+'?fields='+encodeURIComponent('sheets.properties(title,gridProperties.rowCount)'),'시트 목록');
  const grid={}; (meta.sheets||[]).forEach(s=>{ grid[s.properties.title]=(s.properties.gridProperties||{}).rowCount||0; });
  const checked={}, issues=[], notes={}, over=[], raw={};
  for(let i=0;i<keys.length;i++){
    const k=keys[i], sk=FM_SHEET_OF(k), values=(vr[i]||{}).values||[]; raw[sk]=values;
    const c=k==='SET'?fmSetCheck(values):fmCheck(k,values); checked[k]=c; issues.push(...c.issues); notes[k]=c.notes.slice();
    if(c.skipped&&k!=='SET') notes[k].push('번호가 비어 건너뛴 행 '+c.skipped+'건');
    const L=parseInt(String(R[sk][1]).match(/:[A-Z]+(\d+)$/)[1],10), tab=R[sk][0];
    if(grid[tab]===undefined){ if(!c.issues.some(x=>x.type==='header')) issues.push({key:k,type:'header',row:1,col:'',val:'',msg:tab+' 탭을 찾지 못했습니다.'}); continue; }
    if(grid[tab]>L) over.push({k,L,range:tab+'!A'+(L+1)+':A'+grid[tab]});
  }
  if(over.length){   // 한도 아래 구간(시트 크기 안)을 한 번에 읽는다
    const o=await fmGoogle(fmSheetsApi()+'/values:batchGet?'+over.map(x=>'ranges='+encodeURIComponent(x.range)).join('&'),'행 수 한도');
    over.forEach((x,i)=>{ if((((o.valueRanges||[])[i]||{}).values||[]).some(r=>String((r||[])[0]??'').trim()!=='')) issues.push({key:x.k,type:'limit',row:x.L+1,col:'',val:'',msg:'읽기 한도('+x.L+'행)를 넘는 행이 있음 — 넘는 행은 화면도 읽지 못합니다. 행을 정리하거나 한도 조정을 요청해 주세요'}); });
  }
  if(set) set('프로젝트 번호 확인 중…');
  const keep=fmKeep(checked,await fmProjectIds());
  // 거래 한 건이 맞지 않게 중복 연결된 곳: 설정 화면의 「데이터 점검」과 같은 판정(js/integrity.js)을 쓴다.
  keep.dup=[];
  try{ if(typeof integGroupB==='function'){ const it=(integGroupB({S04:raw.S04,S05:raw.S05,S06:raw.S06,S08_DETAIL:raw.S08_DETAIL}).items||[]).find(x=>String(x.label).includes('중복 연결'));
    if(it) keep.dup=(it.details||[]).map(d=>({key:'',row:d.row,text:(d.sheet||'')+(d.row?' '+d.row+'행':'')+' · '+d.text})), keep.dupN=it.count; } }catch(e){ keep.dupErr=e.message||String(e); }
  const sheet={}; keys.forEach(k=>{ sheet[k]=checked[k].rows; });
  return {at:new Date().toISOString(),checked,issues,notes,sheet,keep};
}
// DB 표 전체 읽기: 전체 행 수를 받아 그 수만큼 이어서 읽는다(서버가 한 번에 돌려주는 행 수의 상한이 달라도 빠뜨리지 않는다).
async function fmDbAll(key){
  const pk=fmPk(key), tbl=fmTable(key); let out=[], total=null;
  for(;;){
    const r=await sb().from(tbl).select('*',{count:'exact'}).order(pk).range(out.length,out.length+999);
    if(r.error) throw new Error(fmName(key)+' 표를 읽지 못했습니다: '+(r.error.message||r.error));
    if(total===null) total=r.count; const got=r.data||[]; out=out.concat(got);
    if(!got.length||total===null||out.length>=total) break;
  }
  if(total!==null&&out.length!==total) throw new Error(fmName(key)+' 표를 끝까지 읽지 못했습니다('+out.length+' / '+total+').');
  return out;
}
async function fmDbRead(set){ const db={}; for(let i=0;i<FM_KEYS.length;i++){ if(set) set('DB 읽는 중… '+(i+1)+' / '+FM_KEYS.length); db[FM_KEYS[i]]=await fmDbAll(FM_KEYS[i]); } return db; }
async function fmSetting(k,v){ const r=await sb().from('app_setting').update({setting_value:String(v),updated_at:new Date().toISOString()}).eq('setting_key',k).select('setting_key'); if(r.error) throw new Error(r.error.message||String(r.error)); if(!r.data||!r.data.length) throw new Error('설정 값('+k+')을 저장하지 못했습니다. 준비 안내서의 SQL(db/010_fin.sql) 실행을 확인해 주세요.'); }
async function fmRpc(fn,args){ const r=await sb().rpc(fn,args||{}); if(r.error) throw new Error(r.error.message||String(r.error)); return r.data; }

async function fmLoad(){
  if(!mgEl('fmCard')) return;
  await authSbReady();
  try{
    const s=await sb().from('app_setting').select('setting_key,setting_value').in('setting_key',['fin_source','fin_migrate_last','fin_compare_last','fin_cutover_last']);
    if(s.error) throw new Error(s.error.message||String(s.error));
    const m={}; (s.data||[]).forEach(x=>{ m[x.setting_key]=x.setting_value; });
    if(m.fin_source===undefined) throw new Error('DB 준비가 끝나지 않았습니다. 준비 안내서의 SQL(db/010_fin.sql)을 실행한 뒤 새로 고침해 주세요.');
    if(m.fin_cutover_last===undefined) throw new Error('DB 준비가 끝나지 않았습니다. 준비 안내서의 SQL(db/011_fin_cutover.sql)을 실행한 뒤 새로 고침해 주세요.');
    FM.source=m.fin_source||'sheet'; FM.last=mgJson(m.fin_migrate_last); FM.cmp=mgJson(m.fin_compare_last); FM.cut=mgJson(m.fin_cutover_last); FM.loadErr='';
    FM.dbN=FM.last&&FM.last.counts?FM.last.counts:null;
  }catch(e){ FM.loadErr=e.message||String(e); }
  fmRender();
}
async function fmPreview(){
  const btn=mgEl('fmPrev'); if(btn.disabled) return;
  await fmBusy(btn,'시트 읽는 중…',async set=>{
    try{ FM.pv=await fmReadSheets(set); const n=FM.pv.issues.length; toast(n?'미리보기: 수정이 필요한 값 '+n+'건':'미리보기: 이상 없음',!!n); }
    catch(e){ FM.pv={error:e.message||String(e),issues:[],notes:{},checked:{},sheet:{},keep:null}; toast('시트를 읽지 못했습니다.',true); }
  });
}
async function fmRun(){
  const btn=mgEl('fmRun'); if(btn.disabled) return;
  if(!confirm('DB 의 자금 표 '+FM_KEYS.length+'개를 비우고 시트 내용으로 다시 기록합니다.\n전환을 확정하기 전까지 반복 실행할 수 있으며, 시트는 변경하지 않습니다.\n\n이전을 실행할까요?')) return;
  await fmBusy(btn,'시트 읽는 중…',async set=>{
    try{
      const pv=await fmReadSheets(set); FM.pv=pv;   // 미리보기 뒤에 시트가 바뀌었을 수 있으므로 다시 읽어 점검한다
      if(pv.issues.length){ toast('수정이 필요한 값이 있어 이전하지 않았습니다.',true); return; }
      FM.last=null; FM.cmp=null; FM.cmpDetail=null; FM.dbN=null;
      set('DB 표 비우는 중…'); await fmRpc('fin_migrate_begin');
      const counts={};
      for(let i=0;i<FM_KEYS.length;i++){
        const k=FM_KEYS[i], rows=fmPayload(k,pv.sheet[k]); counts[k]=rows.length;
        for(let at=0;at<rows.length;at+=FM_CHUNK){
          set('처리 중… '+(i+1)+' / '+FM_KEYS.length+' · '+fmName(k)+(rows.length>FM_CHUNK?' '+mgNum(Math.min(at+FM_CHUNK,rows.length))+' / '+mgNum(rows.length)+'행':''));
          await fmRpc('fin_migrate_put',{p_key:k,p_rows:rows.slice(at,at+FM_CHUNK)});
        }
        if(!rows.length) set('처리 중… '+(i+1)+' / '+FM_KEYS.length+' · '+fmName(k));
      }
      set('행 수 확인 중…'); FM.last=await fmRpc('fin_migrate_end',{p_counts:counts}); FM.dbN=FM.last.counts;
      await fmDoCompare(set,pv);
      toast(FM.cmp&&FM.cmp.ok?'이전했습니다. 대조 결과 전부 일치':'이전했습니다. 대조 결과에 차이가 있습니다.',!(FM.cmp&&FM.cmp.ok));
    }catch(e){ FM.runErr=e.message||String(e); toast('이전하지 못했습니다.',true); return; }
    FM.runErr='';
  });
}
// 대조: 시트와 DB 를 다시 읽어 비교하고 결과를 저장한다(DB 의 자금 표는 바꾸지 않는다).
async function fmDoCompare(set,pv){
  if(!pv){ pv=await fmReadSheets(set); FM.pv=pv; }
  const db=await fmDbRead(set); set('대조하는 중…');
  const c=fmCompare(pv.sheet,db); const me=typeof authMe==='function'?authMe():null;
  FM.cmp={at:new Date().toISOString(),by:me?me.user_name:'',ok:c.ok,countOk:c.countOk,cellOk:c.cellOk,totalOk:c.totalOk,
    tabs:Object.fromEntries(FM_KEYS.map(k=>[k,{sheetN:c.tabs[k].sheetN,dbN:c.tabs[k].dbN,diffN:c.tabs[k].diffN}])),totals:c.totals,sheetIssues:pv.issues.length};
  FM.cmpDetail=c; FM.dbN=Object.fromEntries(FM_KEYS.map(k=>[k,c.tabs[k].dbN]));
  await fmSetting('fin_compare_last',JSON.stringify(FM.cmp));
}
async function fmCompareNow(){
  const btn=mgEl('fmCmp'); if(btn.disabled) return;
  await fmBusy(btn,'시트 읽는 중…',async set=>{
    try{ await fmDoCompare(set,null); FM.runErr=''; toast(FM.cmp.ok?'대조 결과 전부 일치':'대조 결과에 차이가 있습니다.',!FM.cmp.ok); }
    catch(e){ FM.runErr=e.message||String(e); toast('대조하지 못했습니다.',true); }
  });
}
function fmToggle(i){ FM.open[i]=!FM.open[i]; fmRender(); }

// 단계 4칸의 상태. cls: done 완료 / warn 조치 필요 / next 다음 할 일 / wait 대기
function fmSteps(){
  const pv=FM.pv, last=FM.last, cmp=FM.cmp, can=fmCanRun(pv,FM.source);
  const cmpFresh=!!(cmp&&last&&new Date(cmp.at)>=new Date(last.at));
  const s1=pv&&!pv.error?{state:'완료',cls:'done'}:pv&&pv.error?{state:'다시 실행 필요',cls:'warn'}:last?{state:'다시 실행 가능',cls:'wait'}:{state:'다음 할 일',cls:'next'};
  let s2;
  if(pv&&!pv.error&&pv.issues.length) s2={state:'시트 수정 필요',cls:'warn'};
  else if(last) s2={state:'완료 · '+sbKst(last.at).slice(5),cls:'done'};
  else if(can.ok) s2={state:'실행 가능',cls:'next'};
  else s2={state:'대기',cls:'wait'};
  let s3;
  if(!last) s3={state:'대기',cls:'wait'};
  else if(!cmpFresh) s3={state:'다음 할 일',cls:'next'};
  else if(cmp.ok) s3={state:'전부 일치',cls:'done'};
  else s3={state:'차이 있음',cls:'warn'};
  const s4=FM.source==='db'?{state:'완료'+(FM.cut&&FM.cut.at?' · '+sbKst(FM.cut.at).slice(5):''),cls:'done'}:fmCanFix(FM.source,last,cmp).ok?{state:'다음 할 일',cls:'next'}:{state:'대기',cls:'wait'};
  return [{no:1,name:'미리보기',...s1},{no:2,name:'이전 실행',...s2},{no:3,name:'대조',...s3},{no:4,name:'전환 확정',...s4}];
}
function fmIssueText(o){
  const p=[]; if(o.issues.header) p.push('열 이름 줄 확인 필요'); if(o.issues.format) p.push('형식 불일치 '+o.issues.format+'건'); if(o.issues.dup) p.push('번호 중복 '+o.issues.dup+'건');
  if(o.issues.limit) p.push('읽기 한도 초과'); return p.join(' · ');
}
// 「그대로 이전하는 항목」 상자: 값을 바꾸지 않고 옮기며 목록만 보여 준다.
function fmKeepHtml(keep){
  if(!keep) return '';
  const parts=[['orphan','프로젝트가 없는 행'],['ghost','통장 거래가 없는 대사 연결'],['dup','맞지 않게 중복 연결된 통장 거래'],['nocode','코드가 없는 이름(거래 유형 · 고정비 항목)'],['badcode','설정에 없는 코드']];
  const total=parts.reduce((a,[k])=>a+(k==='dup'?(keep.dupN||0):(keep[k]||[]).length),0);
  let h='<div class="mg-excl" id="fmKeep"><div class="mg-excl-t">그대로 이전하는 항목 '+mgNum(total)+'건</div>';
  parts.forEach(([k,label])=>{ const list=keep[k]||[], n=k==='dup'?(keep.dupN||0):list.length;
    h+='<div class="fm-keep-row" data-keep="'+k+'"><b>'+mgEsc(label)+' '+mgNum(n)+'건</b>'+(k==='orphan'&&keep.projSkipped?' <span class="mg-dim">프로젝트 번호를 읽지 못해 확인하지 못했습니다</span>':'')+(k==='dup'&&keep.dupErr?' <span class="mg-dim">확인하지 못했습니다</span>':'')+'</div>';
    list.slice(0,8).forEach(x=>{ h+='<div class="fm-keep-item">'+(x.key?mgEsc(fmName(x.key))+' '+x.row+'행 · ':'')+mgEsc(x.text)+'</div>'; });
    if(n>8) h+='<div class="fm-keep-item">외 '+mgNum(n-8)+'건</div>'; });
  h+='<div>값을 바꾸지 않고 그대로 이전합니다. 화면에도 지금과 같이 표시됩니다. 정리가 필요한 항목은 전환 전에 시트에서 고친 뒤 미리보기를 다시 실행합니다.</div></div>';
  return h;
}
function fmRender(){
  const card=mgEl('fmCard'); if(!card) return;
  const badge=mgEl('fmBadge'), body=mgEl('fmBody');
  if(FM.loadErr){ badge.className='mg-badge warn'; badge.textContent='확인 필요'; body.innerHTML='<div class="bk-state bad">'+mgEsc(FM.loadErr)+'</div>';
    ['fmPrev','fmRun','fmCmp','fmFix'].forEach(id=>{ mgEl(id).disabled=true; }); mgEl('fmRunWhy').textContent=FM.loadErr; mgEl('fmCmpWhy').textContent=''; mgEl('fmFixWhy').textContent=''; mgEl('fmUndoRow').style.display='none'; return; }
  const db=FM.source==='db';
  const pv=FM.pv, last=FM.last, cmp=FM.cmp, can=fmCanRun(pv,FM.source), hasPv=!!(pv&&!pv.error), canFix=fmCanFix(FM.source,last,cmp);
  badge.className='mg-badge '+(db?'done':'warn'); badge.textContent=db?'전환 완료'+(FM.cut&&FM.cut.at?' · '+sbKst(FM.cut.at)+(FM.cut.by?' '+FM.cut.by:''):''):canFix.ok?'전환 전 · 확정 대기':'전환 전 · 연습 단계';
  let h='<div class="mg-steps">'+fmSteps().map(s=>`<div class="mg-step ${s.cls}"><div class="mg-step-st">${s.no}단계 · ${mgEsc(s.state)}</div><div class="mg-step-nm">${mgEsc(s.name)}</div></div>`).join('')+'</div>';
  if(pv&&pv.error) h+='<div class="bk-state bad">시트를 읽지 못했습니다. 사유: '+mgEsc(pv.error)+'</div>';
  if(FM.runErr) h+='<div class="bk-state bad" id="fmErr" style="margin-bottom:10px">실행하지 못했습니다. 사유: '+mgEsc(FM.runErr)+'</div>';
  h+='<div class="set-help" style="margin:2px 0 4px">'+(hasPv?'미리보기 결과 · '+mgEsc(sbKst(pv.at)):last?'마지막 이전 · '+mgEsc(sbKst(last.at))+(last.by?' · '+mgEsc(last.by):''):'아직 이전하지 않았습니다. 「미리보기」부터 실행해 주세요.')+'</div>';
  const dim='<span class="mg-dim">-</span>', num=v=>v===null||v===undefined?dim:mgNum(v);
  h+='<table class="bk-tbl mg-tbl hm-tbl"><colgroup><col style="width:32%"><col style="width:13%"><col style="width:13%"><col style="width:13%"><col style="width:29%"></colgroup><thead><tr><th>구분</th><th>시트 행 수</th><th>이전 대상</th><th>DB 행 수</th><th>점검 결과</th></tr></thead><tbody>';
  fmGroupSummary(pv,FM.dbN).forEach((g,i)=>{
    const bad=fmIssueText(g), open=!!FM.open[i];
    const res=!hasPv?dim:bad?'<span class="mg-bad">'+mgEsc(bad)+'</span>':'<span class="mg-good">정상</span>';
    h+=`<tr class="hm-grp" data-grp="${i}"><td class="l"><button type="button" class="hm-tgl" onclick="fmToggle(${i})" aria-expanded="${open}"><span class="hm-caret">${open?'▾':'▸'}</span> ${mgEsc(g.name)} <span class="mg-dim">(${g.keys.length})</span></button></td><td>${num(g.sheetN)}</td><td>${num(g.moveN)}</td><td>${num(g.dbN)}</td><td class="l">${res}</td></tr>`;
    if(open) g.keys.forEach(k=>{
      const c=hasPv?pv.checked[k]:null, iss=hasPv?pv.issues.filter(x=>x.key===k):[], notes=hasPv?(pv.notes[k]||[]).slice():[];
      const o={issues:{format:0,dup:0,header:0,limit:0}}; iss.forEach(x=>{ o.issues[x.type]++; });
      const t=fmIssueText(o), r2=!hasPv?dim:t?'<span class="mg-bad">'+mgEsc(t)+'</span>'+(notes.length?'<div class="mg-dim">'+mgEsc(notes.join(' / '))+'</div>':''):notes.length?'<span class="mg-dim">'+mgEsc(notes.join(' / '))+'</span>':'<span class="mg-good">정상</span>';
      h+=`<tr class="hm-sub" data-key="${k}"><td class="l">${mgEsc(fmName(k))}</td><td>${c?mgNum(c.n):dim}</td><td>${c?mgNum(c.rows.length):dim}</td><td>${FM.dbN&&FM.dbN[k]!==undefined?mgNum(FM.dbN[k]):dim}</td><td class="l">${r2}</td></tr>`;
    });
  });
  h+='</tbody></table><div class="mg-dim" style="margin-top:4px">구분을 선택하면 시트별 행 수와 점검 결과가 펼쳐집니다.</div>';
  const line=x=>`<div>${mgEsc(fmName(x.key))}${x.row?' '+x.row+'행':''}${x.col?' · '+mgEsc(x.col):''}${x.val!==''?' · 「'+mgEsc(x.val)+'」':''} — ${mgEsc(x.msg)}</div>`;
  if(hasPv){
    if(pv.issues.length){ const show=pv.issues.slice(0,20);
      h+='<div class="mg-issues" id="fmIssues"><div class="mg-issues-t">시트에서 수정이 필요한 값 '+pv.issues.length+'건</div>'+show.map(line).join('')+(pv.issues.length>show.length?'<div>외 '+(pv.issues.length-show.length)+'건 — 위 항목을 수정한 뒤 미리보기를 다시 실행하면 이어서 표시됩니다.</div>':'')+'</div>'; }
    h+=fmKeepHtml(pv.keep);
  }
  if(cmp){
    const stale=last&&new Date(cmp.at)<new Date(last.at), lv=(ok,t)=>`<span class="${ok?'mg-good':'mg-bad'}">${t}</span>`;
    const cells=FM_KEYS.reduce((a,k)=>a+(cmp.tabs[k]?cmp.tabs[k].diffN:0),0), badTot=(cmp.totals||[]).filter(t=>!t.ok);
    h+='<div class="mg-cmp" id="fmCmpBox"><div class="set-sub" style="margin-bottom:6px">대조 결과 <span class="set-state">'+mgEsc(sbKst(cmp.at))+(cmp.by?' · '+mgEsc(cmp.by):'')+(stale?' · 이전을 다시 실행했으므로 대조도 다시 실행해 주세요':'')+'</span></div>'
      +'<div class="mg-cmp-row"><span>행 수</span>'+lv(cmp.countOk,cmp.countOk?'일치':'차이 있음')+'</div>'
      +'<div class="mg-cmp-row"><span>모든 행의 모든 열</span>'+lv(cmp.cellOk,cmp.cellOk?'일치':'차이 '+mgNum(cells)+'건')+'</div>'
      +'<div class="mg-cmp-row"><span>업무 합계(매출 · 매입 · 고정비 · 통장 거래 · 지급 스케줄 · 부가세)</span>'+lv(cmp.totalOk,cmp.totalOk?'일치':'차이 '+badTot.length+'건')+'</div>';
    if(badTot.length) h+='<div class="mg-issues" style="margin-top:8px">'+badTot.map(t=>`<div>${mgEsc(t.name)} — 시트 ${mgNum(t.sheet)} / DB ${mgNum(t.db)}</div>`).join('')+'</div>';
    const det=FM.cmpDetail;
    if(det&&!det.cellOk){ const rows=[]; FM_KEYS.forEach(k=>det.tabs[k].diffs.forEach(d=>rows.push({k,...d}))); const show=rows.slice(0,20);
      h+='<div class="mg-issues" id="fmDiffs" style="margin-top:8px"><div class="mg-issues-t">값이 다른 칸 '+mgNum(rows.length)+'건</div>'+show.map(d=>`<div>${mgEsc(fmName(d.k))} · ${mgEsc(d.id)} · ${mgEsc(d.col)} — 시트 「${mgEsc(d.sheet)}」 / DB 「${mgEsc(d.db)}」</div>`).join('')+(rows.length>show.length?'<div>외 '+(rows.length-show.length)+'건</div>':'')+'</div>'; }
    h+='</div>';
  }
  body.innerHTML=h;
  mgEl('fmPrev').disabled=db; mgEl('fmPrev').textContent=pv?'미리보기 다시 실행':'미리보기';
  mgEl('fmPrevWhy').textContent=db?'전환이 확정되어 시트를 다시 점검하지 않습니다.':'자금 시트 10개와 설정 시트를 읽어 행 수와 점검 결과를 표시합니다. DB 는 변경하지 않습니다.';
  mgEl('fmRun').disabled=!can.ok; mgEl('fmRunWhy').textContent=can.ok?'시트 내용으로 DB 의 자금 표 '+FM_KEYS.length+'개를 다시 기록합니다. 끝나면 대조를 자동으로 실행합니다.':can.why;
  mgEl('fmRunWhy').classList.toggle('hm-why-bad',!!(pv&&!pv.error&&pv.issues.length));
  const cmpOk=!!last&&!db; mgEl('fmCmp').disabled=!cmpOk; mgEl('fmCmpWhy').textContent=cmpOk?'시트와 DB 를 다시 읽어 비교합니다. DB 는 변경하지 않습니다.':db?'전환이 확정되어 시트와 대조하지 않습니다.':'이전을 실행한 뒤에 사용할 수 있습니다.';
  // 전환 확정 · 전환 해제(v4.8.0)
  if(db) mgEl('fmRunWhy').textContent='전환이 확정되어 잠겼습니다.';
  mgEl('fmFix').disabled=!canFix.ok; mgEl('fmFixWhy').textContent=canFix.ok?'확정하면 자금 화면과 대시보드가 DB 를 이용하고 「이전 실행」은 잠깁니다.':db?'전환이 확정되어 있습니다. 자금 화면 7개와 대시보드가 DB 를 이용합니다.':canFix.why;
  if(!canFix.ok) mgEl('fmFixBox').style.display='none';
  mgEl('fmUndoRow').style.display=db?'':'none'; if(!db) mgEl('fmUndoBox').style.display='none';
}
// ── 전환 확정 · 해제(v4.8.0, 설계서 §6.4·§7.3) ── 확인 상자는 영업 데이터 이전 카드와 같은 것을 쓴다(js/migrate.js mgConfirmBox).
function fmOpenFix(){
  if(mgEl('fmFix').disabled) return;
  const t=(FM.cmp&&FM.cmp.tabs)||{}, n=keys=>mgNum(keys.reduce((a,k)=>a+((t[k]||{}).dbN||0),0)), g=i=>FIN_DB_GROUPS[i].keys;
  mgConfirmBox('fmFixBox','전환을 확정합니다',
    '매출 · 매입 · 마일스톤 '+n(g(0))+' · 지급 스케줄 · 프로젝트 변경 건 '+n(g(1))+' · 고정비 · 부가세 '+n(g(2))+' · 통장 거래 '+n(g(3))+' · 추정 자금수지 · 정합도 '+n(g(4))+' · 자금 코드 · 설정값 '+n(g(5))+'건이 DB 에 있습니다(마지막 대조: 전부 일치).<br>'
    +'확정하면 자금수지 · 세금계산서 · 고정비 · 지급 스케줄 · 부가세 · 월마감 리포트 · 프로젝트 변경 화면과 대시보드가 DB 를 이용하고, 「이전 실행」은 잠깁니다. 설정의 코드 · 설정값도 DB 가 원본이 됩니다. 구글 시트는 변경하지 않습니다.<br>'
    +'확정한 뒤에는 자금 화면과 대시보드에서 구글 로그인을 요청하지 않습니다.',
    MG_FIX_WORD,'fmFixGo','전환 확정 실행',fmFixGo,false);
}
async function fmFixGo(){
  const go=mgEl('fmFixGo'), why=mgEl('fmFixGoWhy'); if(go.disabled) return;
  go.disabled=true; go.textContent='확정하는 중…'; why.textContent='';
  try{ await fmRpc('fin_cutover',{p_on:true}); }
  catch(e){ go.disabled=false; go.textContent='전환 확정 실행'; why.textContent='확정하지 못했습니다. 사유: '+(e.message||e); toast('전환을 확정하지 못했습니다.',true); return; }
  mgEl('fmFixBox').style.display='none'; FM.pv=null; FM.runErr='';
  if(typeof DBS!=='undefined') DBS.p=null; if(typeof DBF!=='undefined'){ DBF.snap={}; DBF.stale=false; }
  const nc=document.getElementById('dbFinNotCut'); if(nc) nc.remove();
  toast('전환을 확정했습니다. 자금 화면과 대시보드가 DB 를 이용합니다.');
  await fmLoad();
  if(typeof loadCodes==='function') try{ await loadCodes(); }catch(e){}
  if(typeof loadSettings==='function') try{ await loadSettings(); }catch(e){}
}
function fmOpenUndo(){
  mgConfirmBox('fmUndoBox','전환을 해제합니다(되돌리기)',
    '자금 화면과 대시보드의 전환 상태를 되돌립니다. 전환 뒤 DB 에 입력한 자금 자료(발행 · 대사 · 지급 기록 등)는 시트에 없으므로 다시 입력해야 합니다. DB 의 자금 표는 지우지 않습니다.<br>'
    +'이 버전(v4.8.0)의 자금 화면은 DB 만 이용하므로, 해제한 뒤에는 이전 버전의 소스로 되돌려야 자금 화면을 쓸 수 있습니다(준비 안내서 「되돌리기」).',
    MG_UNDO_WORD,'fmUndoGo','전환 해제',fmUndoGo,true);
}
async function fmUndoGo(){
  const go=mgEl('fmUndoGo'), why=mgEl('fmUndoGoWhy'); if(go.disabled) return;
  go.disabled=true; go.textContent='해제하는 중…'; why.textContent='';
  try{ await fmRpc('fin_cutover',{p_on:false}); }
  catch(e){ go.disabled=false; go.textContent='전환 해제'; why.textContent='해제하지 못했습니다. 사유: '+(e.message||e); toast('전환을 해제하지 못했습니다.',true); return; }
  mgEl('fmUndoBox').style.display='none'; if(typeof DBS!=='undefined') DBS.p=null; if(typeof DBF!=='undefined'){ DBF.snap={}; DBF.stale=false; }
  toast('전환을 해제했습니다.'); await fmLoad();
}
