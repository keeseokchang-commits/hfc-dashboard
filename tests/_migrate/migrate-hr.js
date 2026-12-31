// v5.0.0(Phase 5): 화면에서 삭제한 이전 도구 소스를 시험 도우미로 보관한다 — 시험 자료를 DB 모양으로 변환하는 계산과 이전 · 전환용 DB 함수 시험이 쓴다. 화면은 불러오지 않는다.
// HFC migrate-hr.js v4.6.0 — 인력 데이터 이전 도구: 인력 시트 18개 + 인력 코드(S10 의 4개 분류) → DB
// (설계서 phase3-hr-db-migration-design v0.1 §6, 사용자 승인 2026-12-29, 3-A / v4.6.0: 3-B — 전환 확정 · 전환 해제 §6.4)
// 구성: ① 점검·대조 계산(순수 함수 — DOM·통신 없음, tests/calc_migrate_hr.js 와 tests/db_hr.mjs 가 단독 실행) ② 설정 화면 「인력 데이터 이전」 카드의 동작.
// 원칙: ① 도구는 값을 임의로 바꾸지 않는다. 숫자의 쉼표 제거, 건수 열의 빈 값 = 0, 코드 열에 남은 이름 → 코드 변환(설계서 §4.2)만 적용하고, 형식에 맞지 않는 값은 목록으로 보여 준다.
//       ② 미리보기와 대조는 DB 를 바꾸지 않는다. DB 를 바꾸는 것은 「이전 실행」(DB 함수 hr_migrate_begin → hr_migrate_put → hr_migrate_end)뿐이다.
//       ③ 참조가 끊긴 행(상위 자료가 시트에 없음)은 처리 방법을 정하기 전에는 이전하지 않는다 — 「이전 실행」이 꺼진다.
//       ④ 「전환 확정」(v4.6.0): 마지막 대조가 전부 일치일 때만 실행된다(DB 함수 hr_cutover). 확정하면 인력 화면이 DB 를 이용하고 「이전 실행」은 잠긴다.
//          확정 때 설정 시트(S10)의 인력 설정값 6종을 DB 로 옮긴다 — 읽지 못하면 확정하지 않는다.
// 의존: schema.js(R·HEADERS·HR_TABS·HR_COLS·HR_DB·HR_DB_ORDER·HR_CODE_DB·HR_DB_GROUPS·hrDbType·HR_CODE_COLS·hrCodeMapOf·hrCellToCodes·ZERO_DEFAULT_COLS·ST),
//       migrate.js(mgEsc·mgNum·mgEl·mgJson), common.js(toast·SHEETS_ID), sb.js(sb·sbKst), auth.js(authSbReady·authFetch·authMe).

const _HS=typeof HR_DB!=='undefined'?{HR_DB,HR_DB_ORDER,HR_CODE_DB,HR_DB_GROUPS,HR_COLS,HEADERS,hrDbType,HR_CODE_COLS,HR_CODE_RE,hrCodeMapOf,hrCellToCodes,ZERO_DEFAULT_COLS,ST}:require('../../js/schema.js');
const HM_KEYS=[..._HS.HR_DB_ORDER,'CODE'];   // 기록 순서(참조되는 표가 먼저). CODE = 인력 코드
const HM_SHEET_OF=k=>k==='CODE'?'S10':k;     // 읽는 시트(R 의 키)
// 표의 열 정의 [{name, sheetType, type(DB 형식), enum}]
function hmCols(k){
  if(k==='CODE') return _HS.HR_CODE_DB.cols.map(c=>({name:c,sheetType:c==='code_id'?'ID':'T',type:c==='sort'?'int':'text'}));
  return _HS.HR_COLS[k].map(c=>({name:c.name,sheetType:c.type,type:_HS.hrDbType(c.type),enum:c.enum}));
}
const hmPk=k=>hmCols(k)[0].name;
const hmName=k=>k==='CODE'?_HS.HR_CODE_DB.name:_HS.HR_DB[k].name;
const hmTable=k=>k==='CODE'?_HS.HR_CODE_DB.table:_HS.HR_DB[k].table;
const HM_HOWTO={int:'숫자 또는 빈 칸으로 입력',num:'숫자 또는 빈 칸으로 입력',date:'날짜 형식(예: 2026-03-01) 또는 빈 칸으로 입력',ym:'연-월 형식(예: 2026-03) 또는 빈 칸으로 입력',
  dt:'일시 형식(예: 2026-03-01 09:30:00) 또는 빈 칸으로 입력',req:'값을 입력'};

// ── ① 계산(순수 함수) ──────────────────────────────────────────────
// 시트 값 1칸을 형식에 맞는 글자로 바꾼다. {ok:true, v} 또는 {ok:false}. 빈 값은 ''(DB 에는 null 로 보낸다). zero: 빈 값을 0 으로 넣는 열(건수).
function hmCell(c,raw,zero){
  const s=String(raw??''), t=s.trim();
  switch(c.type){
    case 'int': { const x=t.replace(/,/g,''); if(x==='') return {ok:true,v:zero?'0':''}; return /^-?\d+$/.test(x)?{ok:true,v:String(parseInt(x,10))}:{ok:false}; }
    case 'num': { const x=t.replace(/,/g,''); if(x==='') return {ok:true,v:''}; return /^-?\d+(\.\d+)?$/.test(x)?{ok:true,v:String(Number(x))}:{ok:false}; }
    case 'date': { if(t==='') return {ok:true,v:''}; const m=t.match(/^(\d{4})-(\d{2})-(\d{2})$/); if(!m) return {ok:false};
      const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3])); return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]?{ok:true,v:t}:{ok:false}; }
    case 'ym': return t===''||/^\d{4}-(0[1-9]|1[0-2])$/.test(t)?{ok:true,v:t}:{ok:false};
    case 'dt': return t===''||/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(t)?{ok:true,v:t}:{ok:false};
    case 'enum': return t===''||(c.enum||[]).includes(t)?{ok:true,v:t}:{ok:false};
    default: return {ok:true,v:c.sheetType==='ID'?t:(t===''?'':s)};   // 번호는 앞뒤 공백 제거, 공백뿐인 글자는 빈 값
  }
}
const hmHowto=c=>c.type==='enum'?(c.enum||[]).join(' · ')+' 중 하나 또는 빈 칸으로 입력':HM_HOWTO[c.type];
// 시트 1개 점검. values: 시트에서 읽은 그대로(첫 줄 = 열 이름). codeMap: hrCodeMapOf(S10 행) — 코드 열의 이름을 코드로 바꾼다.
// 반환: {key, rows(이전할 값), rowNos(각 행의 시트 행 번호), ids(번호가 있는 모든 행의 번호), n, skipped, issues, notes, converted(코드로 바꾼 칸 수), unconv([{row,col,val}])}
// issues 항목: {key, type:'header'|'dup'|'format'|'limit'|'ref', row, col, val, msg}
function hmCheck(key,values,codeMap){
  const cols=hmCols(key), pk=cols[0].name, D=_HS.HR_DB[key], name=hmName(key);
  const out={key,rows:[],rowNos:[],ids:new Set(),n:0,skipped:0,issues:[],notes:[],converted:0,unconv:[]};
  const head=((values&&values[0])||[]).map(x=>String(x??'').trim());
  if(!head.length){ out.issues.push({key,type:'header',row:1,col:'',val:'',msg:name+' 시트를 읽지 못했거나 열 이름 줄이 없습니다.'}); return out; }
  const idx={}; cols.forEach(c=>{ idx[c.name]=head.indexOf(c.name); });
  if(idx[pk]<0){ out.issues.push({key,type:'header',row:1,col:pk,val:'',msg:name+' 시트의 열 이름 줄에 번호 열('+pk+')이 없습니다.'}); return out; }
  const missing=cols.filter(c=>idx[c.name]<0).map(c=>c.name), extra=head.filter(h=>h&&!cols.some(c=>c.name===h));
  if(missing.length) out.notes.push('시트에 없는 열 '+missing.length+'개는 빈 값으로 이전: '+missing.join(', '));
  if(extra.length) out.notes.push('이전하지 않는 열 '+extra.length+'개: '+extra.join(', '));
  const codeCols=_HS.HR_CODE_COLS.filter(c=>c.sheet===key), seen=new Map();
  for(let i=1;i<values.length;i++){
    const r=values[i]||[], rowNo=i+1, get=h=>idx[h]<0?'':String(r[idx[h]]??'');
    const id=get(pk).trim();
    if(id===''){ if(r.some(c=>String(c??'').trim()!=='')) out.skipped++; continue; }
    out.n++; out.ids.add(id);
    const o={}; let bad=false;
    cols.forEach(c=>{
      const raw=get(c.name), x=hmCell(c,raw,_HS.ZERO_DEFAULT_COLS.has(c.name));
      if(!x.ok){ bad=true; out.issues.push({key,type:'format',row:rowNo,col:c.name,val:raw,msg:hmHowto(c)}); return; }
      if(D.req.includes(c.name)&&x.v===''){ bad=true; out.issues.push({key,type:'format',row:rowNo,col:c.name,val:raw,msg:HM_HOWTO.req}); return; }
      o[c.name]=x.v;
    });
    // 코드 열: 이름이 남아 있으면 코드로 바꾼다(이미 코드뿐인 칸은 그대로 둔다). 바꿀 수 없는 이름은 그대로 이전하고 목록에 남긴다.
    codeCols.forEach(c=>{ const v=o[c.col]; if(v===undefined||v==='') return;
      const toks=String(v).split(',').map(x=>x.trim()).filter(x=>x!==''); if(toks.every(x=>_HS.HR_CODE_RE.test(x))) return;
      const nv=codeMap?_HS.hrCellToCodes(codeMap,c.cat,v,c.multi):v;
      if(nv!==v){ o[c.col]=nv; out.converted++; }
      const left=String(nv).split(',').map(x=>x.trim()).filter(x=>x!==''&&!_HS.HR_CODE_RE.test(x));
      if(left.length) out.unconv.push({row:rowNo,col:c.col,val:left.join(', ')});
    });
    if(seen.has(id)){ out.issues.push({key,type:'dup',row:rowNo,col:pk,val:id,msg:seen.get(id)+'행과 같은 번호 — 한 행만 남기기'}); continue; }
    seen.set(id,rowNo);
    if(!bad){ out.rows.push(o); out.rowNos.push(rowNo); }
  }
  return out;
}
// 인력 코드: 설정 시트(S10)에서 4개 분류의 줄을 뽑는다. 코드 번호가 없는 줄은 건너뛴다(화면도 코드로 쓰지 않는 줄). sort = 시트의 줄 순서.
function hmCodeCheck(values){
  const out={key:'CODE',rows:[],rowNos:[],ids:new Set(),n:0,skipped:0,issues:[],notes:[],converted:0,unconv:[]};
  const head=((values&&values[0])||[]).map(x=>String(x??'').trim()), need=['setting_key','category','code_id'];
  if(!head.length){ out.issues.push({key:'CODE',type:'header',row:1,col:'',val:'',msg:'설정 시트(S10)를 읽지 못했거나 열 이름 줄이 없습니다.'}); return out; }
  const lost=need.filter(h=>head.indexOf(h)<0);
  if(lost.length){ out.issues.push({key:'CODE',type:'header',row:1,col:lost.join(', '),val:'',msg:'설정 시트(S10)의 열 이름 줄에 '+lost.join(', ')+' 열이 없습니다.'}); return out; }
  const ix=h=>head.indexOf(h), seen=new Map(); let sort=0;
  for(let i=1;i<values.length;i++){
    const r=values[i]||[], get=h=>ix(h)<0?'':String(r[ix(h)]??''), cat=get('category').trim();
    if(!_HS.HR_CODE_DB.cats.includes(cat)) continue;
    const id=get('code_id').trim(), nm=get('setting_key').trim();
    if(id===''||nm===''){ out.skipped++; continue; }
    out.n++; out.ids.add(id);
    if(seen.has(id)){ out.issues.push({key:'CODE',type:'dup',row:i+1,col:'code_id',val:id,msg:seen.get(id)+'행과 같은 코드 번호 — 한 행만 남기기'}); continue; }
    seen.set(id,i+1); sort++;
    const o={code_id:id,category:cat,setting_key:nm,sort:String(sort)}; ['setting_value','description','updated_at','is_active'].forEach(h=>{ const v=get(h); o[h]=v.trim()===''?'':v; });
    out.rows.push(o); out.rowNos.push(i+1);
  }
  if(out.skipped) out.notes.push('코드 번호나 이름이 비어 건너뛴 줄 '+out.skipped+'건');
  return out;
}
// 참조 단절: 참조 열의 번호가 상위 시트에 없다. DB 가 받지 않으므로 처리 방법을 정하기 전에는 이전할 수 없다(설계서 §6.2 의 3).
// 상위 시트의 번호는 「번호가 있는 모든 행」 기준이다(형식 문제로 빠진 상위 행 때문에 하위 행이 한 번 더 걸리지 않게).
function hmRefs(checked){
  const issues=[];
  _HS.HR_DB_ORDER.forEach(k=>{ const c=checked[k]; if(!c) return; const pk=hmPk(k);
    Object.entries(_HS.HR_DB[k].ref).forEach(([col,to])=>{ const ids=checked[to]?checked[to].ids:null; if(!ids) return;
      c.rows.forEach((r,i)=>{ const v=r[col]; if(v&&!ids.has(v)) issues.push({key:k,type:'ref',row:c.rowNos[i],col,val:r[pk]+' → '+v,msg:hmName(to)+' 시트에 없는 번호('+v+')'}); }); }); });
  return issues;
}
// DB 로 보낼 모양: 빈 값은 null.
function hmPayload(key,rows){ const cols=hmCols(key); return rows.map(r=>{ const o={}; cols.forEach(c=>{ const v=r[c.name]; o[c.name]=v===undefined||v===''?null:v; }); return o; }); }
// DB 에서 읽은 값 1칸을 대조용 글자로 바꾼다(hmCell 의 결과와 같은 모양).
function hmDbCell(type,v){
  if(v===null||v===undefined) return '';
  if(type==='int') return String(v);
  if(type==='num') return String(Number(v));
  if(type==='date') return String(v).slice(0,10);
  return String(v);
}
// 업무 합계(설계서 §6.3). rows: {키: [대조용 글자 행]}
function hmTotals(t){
  const g=k=>t[k]||[], cnt=(k,f)=>g(k).filter(f).length, out=[];
  ['진행','실패','취소',''].forEach(s=>out.push(['의뢰 「'+(s||'상태 없음')+'」 건수',cnt('S32',r=>String(r.closed_state??'')===s)]));
  _HS.ST.STAGE8.forEach(s=>out.push(['후보 「'+s+'」 건수',cnt('S31',r=>r.stage===s)]));
  out.push(['인력 수(합쳐서 숨긴 인력 제외)',cnt('S20',r=>!r.merged_into&&r.is_active!=='N')]);
  out.push(['진행 중 투입 건수',cnt('S25',r=>r.status==='진행')]);
  out.push(['거래처 수',g('S27').length]);
  out.push(['연락처 보유 인력 수',cnt('S39',r=>!!(r.mobile||r.email))]);
  return out;
}
// 대조 3단계: 행 수 / 모든 행의 모든 열 / 업무 합계. sheet: {키:[이전할 값]}, db: {키:[DB 행]}
function hmCompare(sheet,db){
  const res={ok:true,tabs:{},totals:[],countOk:true,cellOk:true,totalOk:true}, dbCanon={};
  HM_KEYS.forEach(k=>{
    const cols=hmCols(k), pk=cols[0].name, s=sheet[k]||[], d=db[k]||[];
    const dc=d.map(r=>{ const o={}; cols.forEach(c=>{ o[c.name]=hmDbCell(c.type,r[c.name]); }); return o; }); dbCanon[k]=dc;
    const dm=new Map(dc.map(r=>[r[pk],r])), sm=new Set(s.map(r=>r[pk])), diffs=[];
    s.forEach(r=>{ const x=dm.get(r[pk]); if(!x){ diffs.push({id:r[pk],col:'(행)',sheet:'있음',db:'없음'}); return; }
      cols.forEach(c=>{ if(String(r[c.name]??'')!==x[c.name]) diffs.push({id:r[pk],col:c.name,sheet:String(r[c.name]??''),db:x[c.name]}); }); });
    dc.forEach(r=>{ if(!sm.has(r[pk])) diffs.push({id:r[pk],col:'(행)',sheet:'없음',db:'있음'}); });
    res.tabs[k]={sheetN:s.length,dbN:d.length,diffN:diffs.length,diffs};
    if(s.length!==d.length) res.countOk=false;
    if(diffs.length) res.cellOk=false;
  });
  const a=hmTotals(sheet), b=hmTotals(dbCanon);
  a.forEach(([name,v],i)=>{ const ok=v===b[i][1]; res.totals.push({name,sheet:v,db:b[i][1],ok}); if(!ok) res.totalOk=false; });
  res.ok=res.countOk&&res.cellOk&&res.totalOk;
  return res;
}
// 「이전 실행」을 켤 수 있는지와 꺼진 사유(버튼 옆에 그대로 적는다).
function hmCanRun(pv,source){
  if(source==='db') return {ok:false,why:'전환이 확정되어 다시 이전할 수 없습니다.'};
  if(!pv) return {ok:false,why:'미리보기를 먼저 실행해 주세요.'};
  if(pv.error) return {ok:false,why:'시트를 읽지 못했습니다. 미리보기를 다시 실행해 주세요.'};
  const fix=pv.issues.filter(x=>x.type!=='ref').length, ref=pv.issues.length-fix;
  if(fix) return {ok:false,why:'수정이 필요한 값 '+fix+'건 — 시트에서 수정 후 미리보기를 다시 실행'+(ref?' (처리 방법 결정이 필요한 행 '+ref+'건 별도)':'')};
  if(ref) return {ok:false,why:'처리 방법이 정해지지 않은 행이 '+ref+'건 있어 실행할 수 없습니다. 아래 목록을 확인해 주세요.'};
  return {ok:true,why:''};
}
// 묶음(화면의 한 줄) 요약. 반환: [{name, keys, sheetN, moveN, dbN, issues:{format,dup,header,limit,ref}, converted, skipped}]
function hmGroupSummary(pv,dbN){
  return _HS.HR_DB_GROUPS.map(g=>{
    const o={name:g.name,keys:g.keys,sheetN:null,moveN:null,dbN:null,issues:{format:0,dup:0,header:0,limit:0,ref:0},converted:0,unconv:0,skipped:0};
    if(pv&&!pv.error){ o.sheetN=0; o.moveN=0; g.keys.forEach(k=>{ const c=pv.checked[k]; if(!c) return; o.sheetN+=c.n; o.moveN+=c.rows.length; o.converted+=c.converted; o.unconv+=c.unconv.length; o.skipped+=c.skipped; });
      pv.issues.forEach(x=>{ if(g.keys.includes(x.key)) o.issues[x.type]++; }); }
    if(dbN&&g.keys.every(k=>dbN[k]!==undefined)) o.dbN=g.keys.reduce((a,k)=>a+Number(dbN[k]||0),0);
    return o;
  });
}
// 「전환 확정」을 쓸 수 있는가(v4.6.0). last: 마지막 이전 결과, cmp: 마지막 대조 결과.
function hmCanFix(source,last,cmp){
  if(source==='db') return {ok:false,why:'전환이 확정되어 있습니다.'};
  if(!last) return {ok:false,why:'「이전 실행」을 먼저 실행해 주세요.'};
  if(!cmp) return {ok:false,why:'「대조」를 먼저 실행해 주세요.'};
  if(new Date(cmp.at)<new Date(last.at)) return {ok:false,why:'대조한 뒤에 이전을 다시 실행했습니다. 「대조」를 다시 실행해 주세요.'};
  if(!cmp.ok) return {ok:false,why:'대조 결과에 차이가 있습니다. 차이를 해소한 뒤 다시 대조해 주세요.'};
  return {ok:true,why:''};
}
// 설정 시트(S10)의 줄에서 인력 설정값만 고른다(전환 확정 때 DB 로 옮길 값). rows: [{category, setting_key, setting_value}], keys: 옮길 키. 빈 값은 옮기지 않는다.
function hmSettingsFromS10(rows,keys){
  const out={}; (rows||[]).forEach(r=>{ if(String(r.category||'')!=='hr_setting') return; const k=String(r.setting_key||''), v=String(r.setting_value??''); if(keys.includes(k)&&v.trim()!=='') out[k]=v; });
  return out;
}
if(typeof module!=='undefined'&&module.exports) module.exports={HM_KEYS,HM_SHEET_OF,hmCols,hmPk,hmName,hmTable,hmCell,hmCheck,hmCodeCheck,hmRefs,hmPayload,hmDbCell,hmTotals,hmCompare,hmCanRun,hmCanFix,hmSettingsFromS10,hmGroupSummary};

// ── ② 설정 화면 「인력 데이터 이전」 카드 ───────────────────────────
const HM={source:'sheet',last:null,cmp:null,cut:null,pv:null,dbN:null,busy:false,loadErr:'',runErr:'',open:{},cmpDetail:null};
const HM_CHUNK=400;   // 한 번에 보내는 행 수
const hmSheetsApi=()=>`https://sheets.googleapis.com/v4/spreadsheets/${SHEETS_ID}`;
async function hmBusy(btn,label,fn){
  if(HM.busy) return; HM.busy=true;
  const html=btn.innerHTML, set=t=>{ btn.innerHTML='<span class="spinner" style="width:14px;height:14px;border-width:2px;vertical-align:-2px"></span> '+mgEsc(t); };
  btn.disabled=true; set(label);
  try{ return await fn(set); } finally{ HM.busy=false; if(btn.isConnected) btn.innerHTML=html; hmRender(); }
}
async function hmGoogle(url,what){
  const res=await authFetch(url);
  if(!res.ok){ let why=''; try{ why=(((await res.json())||{}).error||{}).message||''; }catch(e){} throw new Error(what+'을(를) 읽지 못했습니다('+res.status+(why?' · '+why:'')+').'); }
  return res.json();
}
// 시트 19개(인력 18 + 설정)를 읽어 점검한다(DB 는 바꾸지 않는다). 구글 호출은 3회: 값(여러 범위) + 시트 크기 + 한도 아래 구간(시트 크기가 한도보다 큰 시트만, 여러 범위).
async function hmReadSheets(set){
  const keys=HM_KEYS, ranges=keys.map(k=>R[HM_SHEET_OF(k)][0]+'!'+R[HM_SHEET_OF(k)][1]);
  if(set) set('시트 '+keys.length+'개 읽는 중…');
  const j=await hmGoogle(hmSheetsApi()+'/values:batchGet?'+ranges.map(r=>'ranges='+encodeURIComponent(r)).join('&'),'인력 시트');
  const vr=j.valueRanges||[]; if(vr.length!==keys.length) throw new Error('인력 시트를 읽지 못했습니다(받은 범위 '+vr.length+' / '+keys.length+').');
  if(set) set('행 수 한도 확인 중…');
  // 읽기 한도를 넘는 행이 있는지: 시트의 전체 행 수가 한도 이하면 넘는 행이 없다. 더 크면 한도 바로 아래 칸에 값이 있는지 본다(시트 크기 밖을 조회하면 구글이 400 으로 거절하므로 크기를 먼저 확인한다).
  const meta=await hmGoogle(hmSheetsApi()+'?fields='+encodeURIComponent('sheets.properties(title,gridProperties.rowCount)'),'시트 목록');
  const grid={}; (meta.sheets||[]).forEach(s=>{ grid[s.properties.title]=(s.properties.gridProperties||{}).rowCount||0; });
  const checked={}, issues=[], notes={}, over=[];
  const s10=(vr[keys.indexOf('CODE')]||{}).values||[], s10head=(s10[0]||[]).map(x=>String(x??'').trim());
  const codeMap=hrCodeMapOf(s10.slice(1).map(r=>Object.fromEntries(s10head.map((h,i)=>[h,r[i]??'']))));
  for(let i=0;i<keys.length;i++){
    const k=keys[i], sk=HM_SHEET_OF(k), values=(vr[i]||{}).values||[];
    const c=k==='CODE'?hmCodeCheck(values):hmCheck(k,values,codeMap); checked[k]=c; issues.push(...c.issues); notes[k]=c.notes.slice();
    if(c.skipped&&k!=='CODE') notes[k].push('번호가 비어 건너뛴 행 '+c.skipped+'건');
    const L=parseInt(String(R[sk][1]).match(/:[A-Z]+(\d+)$/)[1],10), tab=R[sk][0];
    if(grid[tab]===undefined){ if(!c.issues.some(x=>x.type==='header')) issues.push({key:k,type:'header',row:1,col:'',val:'',msg:tab+' 탭을 찾지 못했습니다.'}); continue; }
    if(grid[tab]>L) over.push({k,L,range:tab+'!A'+(L+1)+':A'+grid[tab]});
  }
  if(over.length){   // 한도 아래 구간(시트 크기 안)을 한 번에 읽는다
    const o=await hmGoogle(hmSheetsApi()+'/values:batchGet?'+over.map(x=>'ranges='+encodeURIComponent(x.range)).join('&'),'행 수 한도');
    over.forEach((x,i)=>{ if((((o.valueRanges||[])[i]||{}).values||[]).some(r=>String((r||[])[0]??'').trim()!=='')) issues.push({key:x.k,type:'limit',row:x.L+1,col:'',val:'',msg:'읽기 한도('+x.L+'행)를 넘는 행이 있음 — 넘는 행은 화면도 읽지 못합니다. 행을 정리하거나 한도 조정을 요청해 주세요'}); });
  }
  issues.push(...hmRefs(checked));
  const sheet={}; keys.forEach(k=>{ sheet[k]=checked[k].rows; });
  return {at:new Date().toISOString(),checked,issues,notes,sheet};
}
// DB 표 전체 읽기: 전체 행 수를 받아 그 수만큼 이어서 읽는다(서버가 한 번에 돌려주는 행 수의 상한이 달라도 빠뜨리지 않는다).
async function hmDbAll(key){
  const pk=hmPk(key), tbl=hmTable(key); let out=[], total=null;
  for(;;){
    const r=await sb().from(tbl).select('*',{count:'exact'}).order(pk).range(out.length,out.length+999);
    if(r.error) throw new Error(hmName(key)+' 표를 읽지 못했습니다: '+(r.error.message||r.error));
    if(total===null) total=r.count; const got=r.data||[]; out=out.concat(got);
    if(!got.length||total===null||out.length>=total) break;
  }
  if(total!==null&&out.length!==total) throw new Error(hmName(key)+' 표를 끝까지 읽지 못했습니다('+out.length+' / '+total+').');
  return out;
}
async function hmDbRead(set){ const db={}; for(let i=0;i<HM_KEYS.length;i++){ if(set) set('DB 읽는 중… '+(i+1)+' / '+HM_KEYS.length); db[HM_KEYS[i]]=await hmDbAll(HM_KEYS[i]); } return db; }
async function hmSetting(k,v){ const r=await sb().from('app_setting').update({setting_value:String(v),updated_at:new Date().toISOString()}).eq('setting_key',k).select('setting_key'); if(r.error) throw new Error(r.error.message||String(r.error)); if(!r.data||!r.data.length) throw new Error('설정 값('+k+')을 저장하지 못했습니다. 준비 안내서의 SQL(db/008_hr.sql) 실행을 확인해 주세요.'); }
async function hmRpc(fn,args){ const r=await sb().rpc(fn,args||{}); if(r.error) throw new Error(r.error.message||String(r.error)); return r.data; }

async function hmLoad(){
  if(!mgEl('hmCard')) return;
  await authSbReady();
  try{
    const s=await sb().from('app_setting').select('setting_key,setting_value').in('setting_key',['hr_source','hr_migrate_last','hr_compare_last','hr_cutover_last']);
    if(s.error) throw new Error(s.error.message||String(s.error));
    const m={}; (s.data||[]).forEach(x=>{ m[x.setting_key]=x.setting_value; });
    if(m.hr_source===undefined) throw new Error('DB 준비가 끝나지 않았습니다. 준비 안내서의 SQL(db/008_hr.sql)을 실행한 뒤 새로 고침해 주세요.');
    if(m.hr_cutover_last===undefined) throw new Error('DB 준비가 끝나지 않았습니다. 준비 안내서의 SQL(db/008_hr.sql 다시 실행 → db/009_hr_cutover.sql)을 실행한 뒤 새로 고침해 주세요.');
    HM.source=m.hr_source||'sheet'; HM.last=mgJson(m.hr_migrate_last); HM.cmp=mgJson(m.hr_compare_last); HM.cut=mgJson(m.hr_cutover_last); HM.loadErr='';
    HM.dbN=HM.last&&HM.last.counts?HM.last.counts:null;
  }catch(e){ HM.loadErr=e.message||String(e); }
  hmRender();
}
async function hmPreview(){
  const btn=mgEl('hmPrev'); if(btn.disabled) return;
  await hmBusy(btn,'시트 읽는 중…',async set=>{
    try{ HM.pv=await hmReadSheets(set); const n=HM.pv.issues.length; toast(n?'미리보기: 확인이 필요한 행 '+n+'건':'미리보기: 이상 없음',!!n); }
    catch(e){ HM.pv={error:e.message||String(e),issues:[],notes:{},checked:{},sheet:{}}; toast('시트를 읽지 못했습니다.',true); }
  });
}
async function hmRun(){
  const btn=mgEl('hmRun'); if(btn.disabled) return;
  if(!confirm('DB 의 인력 표 19개를 비우고 시트 내용으로 다시 기록합니다.\n전환을 확정하기 전까지 반복 실행할 수 있으며, 시트는 변경하지 않습니다.\n\n이전을 실행할까요?')) return;
  await hmBusy(btn,'시트 읽는 중…',async set=>{
    try{
      const pv=await hmReadSheets(set); HM.pv=pv;   // 미리보기 뒤에 시트가 바뀌었을 수 있으므로 다시 읽어 점검한다
      if(pv.issues.length){ toast('확인이 필요한 행이 있어 이전하지 않았습니다.',true); return; }
      HM.last=null; HM.cmp=null; HM.cmpDetail=null; HM.dbN=null;
      set('DB 표 비우는 중…'); await hmRpc('hr_migrate_begin');
      const counts={};
      for(let i=0;i<HM_KEYS.length;i++){
        const k=HM_KEYS[i], rows=hmPayload(k,pv.sheet[k]); counts[k]=rows.length;
        for(let at=0;at<rows.length;at+=HM_CHUNK){
          set('처리 중… '+(i+1)+' / '+HM_KEYS.length+' · '+hmName(k)+(rows.length>HM_CHUNK?' '+mgNum(Math.min(at+HM_CHUNK,rows.length))+' / '+mgNum(rows.length)+'행':''));
          await hmRpc('hr_migrate_put',{p_key:k,p_rows:rows.slice(at,at+HM_CHUNK)});
        }
        if(!rows.length) set('처리 중… '+(i+1)+' / '+HM_KEYS.length+' · '+hmName(k));
      }
      set('행 수 확인 중…'); HM.last=await hmRpc('hr_migrate_end',{p_counts:counts}); HM.dbN=HM.last.counts;
      await hmDoCompare(set,pv);
      toast(HM.cmp&&HM.cmp.ok?'이전했습니다. 대조 결과 전부 일치':'이전했습니다. 대조 결과에 차이가 있습니다.',!(HM.cmp&&HM.cmp.ok));
    }catch(e){ HM.runErr=e.message||String(e); toast('이전하지 못했습니다.',true); return; }
    HM.runErr='';
  });
}
// 대조: 시트와 DB 를 다시 읽어 비교하고 결과를 저장한다(DB 의 인력 표는 바꾸지 않는다).
async function hmDoCompare(set,pv){
  if(!pv){ pv=await hmReadSheets(set); HM.pv=pv; }
  const db=await hmDbRead(set); set('대조하는 중…');
  const c=hmCompare(pv.sheet,db); const me=typeof authMe==='function'?authMe():null;
  HM.cmp={at:new Date().toISOString(),by:me?me.user_name:'',ok:c.ok,countOk:c.countOk,cellOk:c.cellOk,totalOk:c.totalOk,
    tabs:Object.fromEntries(HM_KEYS.map(k=>[k,{sheetN:c.tabs[k].sheetN,dbN:c.tabs[k].dbN,diffN:c.tabs[k].diffN}])),totals:c.totals,sheetIssues:pv.issues.length};
  HM.cmpDetail=c; HM.dbN=Object.fromEntries(HM_KEYS.map(k=>[k,c.tabs[k].dbN]));
  await hmSetting('hr_compare_last',JSON.stringify(HM.cmp));
}
async function hmCompareNow(){
  const btn=mgEl('hmCmp'); if(btn.disabled) return;
  await hmBusy(btn,'시트 읽는 중…',async set=>{
    try{ await hmDoCompare(set,null); HM.runErr=''; toast(HM.cmp.ok?'대조 결과 전부 일치':'대조 결과에 차이가 있습니다.',!HM.cmp.ok); }
    catch(e){ HM.runErr=e.message||String(e); toast('대조하지 못했습니다.',true); }
  });
}
function hmToggle(i){ HM.open[i]=!HM.open[i]; hmRender(); }

// 단계 4칸의 상태. cls: done 완료 / warn 조치 필요 / next 다음 할 일 / wait 대기
function hmSteps(){
  const pv=HM.pv, last=HM.last, cmp=HM.cmp, can=hmCanRun(pv,HM.source);
  const cmpFresh=!!(cmp&&last&&new Date(cmp.at)>=new Date(last.at));
  const s1=pv&&!pv.error?{state:'완료',cls:'done'}:pv&&pv.error?{state:'다시 실행 필요',cls:'warn'}:last?{state:'다시 실행 가능',cls:'wait'}:{state:'다음 할 일',cls:'next'};
  let s2;
  if(pv&&!pv.error&&pv.issues.length) s2={state:pv.issues.some(x=>x.type!=='ref')?'시트 수정 필요':'처리 방법 결정 필요',cls:'warn'};
  else if(last) s2={state:'완료 · '+sbKst(last.at).slice(5),cls:'done'};
  else if(can.ok) s2={state:'실행 가능',cls:'next'};
  else s2={state:'대기',cls:'wait'};
  let s3;
  if(!last) s3={state:'대기',cls:'wait'};
  else if(!cmpFresh) s3={state:'다음 할 일',cls:'next'};
  else if(cmp.ok) s3={state:'전부 일치',cls:'done'};
  else s3={state:'차이 있음',cls:'warn'};
  const s4=HM.source==='db'?{state:'완료'+(HM.cut&&HM.cut.at?' · '+sbKst(HM.cut.at).slice(5):''),cls:'done'}:hmCanFix(HM.source,last,cmp).ok?{state:'다음 할 일',cls:'next'}:{state:'대기',cls:'wait'};
  return [{no:1,name:'미리보기',...s1},{no:2,name:'이전 실행',...s2},{no:3,name:'대조',...s3},{no:4,name:'전환 확정',...s4}];
}
function hmIssueText(o){
  const p=[]; if(o.issues.header) p.push('열 이름 줄 확인 필요'); if(o.issues.format) p.push('형식 불일치 '+o.issues.format+'건'); if(o.issues.dup) p.push('번호 중복 '+o.issues.dup+'건');
  if(o.issues.limit) p.push('읽기 한도 초과'); if(o.issues.ref) p.push('연결 끊김 '+o.issues.ref+'건'); return p.join(' · ');
}
function hmRender(){
  const card=mgEl('hmCard'); if(!card) return;
  const badge=mgEl('hmBadge'), body=mgEl('hmBody');
  if(HM.loadErr){ badge.className='mg-badge warn'; badge.textContent='확인 필요'; body.innerHTML='<div class="bk-state bad">'+mgEsc(HM.loadErr)+'</div>';
    ['hmPrev','hmRun','hmCmp','hmFix'].forEach(id=>{ mgEl(id).disabled=true; }); mgEl('hmRunWhy').textContent=HM.loadErr; mgEl('hmCmpWhy').textContent=''; mgEl('hmFixWhy').textContent=''; mgEl('hmUndoRow').style.display='none'; return; }
  const db=HM.source==='db';
  const canFix=hmCanFix(HM.source,HM.last,HM.cmp);
  badge.className='mg-badge '+(db?'done':'warn'); badge.textContent=db?'전환 완료'+(HM.cut&&HM.cut.at?' · '+sbKst(HM.cut.at)+(HM.cut.by?' '+HM.cut.by:''):''):canFix.ok?'전환 전 · 확정 대기':'전환 전 · 연습 단계';
  const pv=HM.pv, last=HM.last, cmp=HM.cmp, can=hmCanRun(pv,HM.source), hasPv=!!(pv&&!pv.error);
  let h='<div class="mg-steps">'+hmSteps().map(s=>`<div class="mg-step ${s.cls}"><div class="mg-step-st">${s.no}단계 · ${mgEsc(s.state)}</div><div class="mg-step-nm">${mgEsc(s.name)}</div></div>`).join('')+'</div>';
  if(pv&&pv.error) h+='<div class="bk-state bad">시트를 읽지 못했습니다. 사유: '+mgEsc(pv.error)+'</div>';
  if(HM.runErr) h+='<div class="bk-state bad" id="hmErr" style="margin-bottom:10px">실행하지 못했습니다. 사유: '+mgEsc(HM.runErr)+'</div>';
  h+='<div class="set-help" style="margin:2px 0 4px">'+(hasPv?'미리보기 결과 · '+mgEsc(sbKst(pv.at)):last?'마지막 이전 · '+mgEsc(sbKst(last.at))+(last.by?' · '+mgEsc(last.by):''):'아직 이전하지 않았습니다. 「미리보기」부터 실행해 주세요.')+'</div>';
  const dim='<span class="mg-dim">-</span>', num=v=>v===null||v===undefined?dim:mgNum(v);
  h+='<table class="bk-tbl mg-tbl hm-tbl"><colgroup><col style="width:32%"><col style="width:13%"><col style="width:13%"><col style="width:13%"><col style="width:29%"></colgroup><thead><tr><th>구분</th><th>시트 행 수</th><th>이전 대상</th><th>DB 행 수</th><th>점검 결과</th></tr></thead><tbody>';
  hmGroupSummary(pv,HM.dbN).forEach((g,i)=>{
    const bad=hmIssueText(g), conv=g.converted?'코드 이름 '+g.converted+'건 변환':'', open=!!HM.open[i];
    const res=!hasPv?dim:bad?'<span class="mg-bad">'+mgEsc(bad)+'</span>'+(conv?'<div class="hm-warn">'+mgEsc(conv)+'</div>':''):conv?'<span class="hm-warn">'+mgEsc(conv)+'</span>':'<span class="mg-good">정상</span>';
    h+=`<tr class="hm-grp" data-grp="${i}"><td class="l"><button type="button" class="hm-tgl" onclick="hmToggle(${i})" aria-expanded="${open}"><span class="hm-caret">${open?'▾':'▸'}</span> ${mgEsc(g.name)} <span class="mg-dim">(${g.keys.length})</span></button></td><td>${num(g.sheetN)}</td><td>${num(g.moveN)}</td><td>${num(g.dbN)}</td><td class="l">${res}</td></tr>`;
    if(open) g.keys.forEach(k=>{
      const c=hasPv?pv.checked[k]:null, iss=hasPv?pv.issues.filter(x=>x.key===k):[], notes=hasPv?(pv.notes[k]||[]).slice():[];
      const o={issues:{format:0,dup:0,header:0,limit:0,ref:0}}; iss.forEach(x=>{ o.issues[x.type]++; });
      if(c&&c.converted) notes.unshift('코드 이름 '+c.converted+'건 변환'); if(c&&c.unconv.length) notes.push('코드로 바꾸지 못한 이름 '+c.unconv.length+'건(그대로 이전)');
      const t=hmIssueText(o), r2=!hasPv?dim:t?'<span class="mg-bad">'+mgEsc(t)+'</span>'+(notes.length?'<div class="mg-dim">'+mgEsc(notes.join(' / '))+'</div>':''):notes.length?'<span class="mg-dim">'+mgEsc(notes.join(' / '))+'</span>':'<span class="mg-good">정상</span>';
      h+=`<tr class="hm-sub" data-key="${k}"><td class="l">${mgEsc(hmName(k))}</td><td>${c?mgNum(c.n):dim}</td><td>${c?mgNum(c.rows.length):dim}</td><td>${HM.dbN&&HM.dbN[k]!==undefined?mgNum(HM.dbN[k]):dim}</td><td class="l">${r2}</td></tr>`;
    });
  });
  h+='</tbody></table><div class="mg-dim" style="margin-top:4px">구분을 선택하면 시트별 행 수와 점검 결과가 펼쳐집니다.</div>';
  const line=x=>`<div>${mgEsc(hmName(x.key))}${x.row?' '+x.row+'행':''}${x.col?' · '+mgEsc(x.col):''}${x.val!==''?' · 「'+mgEsc(x.val)+'」':''} — ${mgEsc(x.msg)}</div>`;
  if(hasPv){
    const fix=pv.issues.filter(x=>x.type!=='ref'), ref=pv.issues.filter(x=>x.type==='ref');
    if(fix.length){ const show=fix.slice(0,20);
      h+='<div class="mg-issues" id="hmIssues"><div class="mg-issues-t">시트에서 수정이 필요한 값 '+fix.length+'건</div>'+show.map(line).join('')+(fix.length>show.length?'<div>외 '+(fix.length-show.length)+'건 — 위 항목을 수정한 뒤 미리보기를 다시 실행하면 이어서 표시됩니다.</div>':'')+'</div>'; }
    if(ref.length){ const show=ref.slice(0,20);
      h+='<div class="mg-issues" id="hmRefs"><div class="mg-issues-t">처리 방법 결정 필요 '+ref.length+'건</div>'+show.map(line).join('')+(ref.length>show.length?'<div>외 '+(ref.length-show.length)+'건</div>':'')
        +'<div>상위 자료가 시트에 없는 행입니다. DB 는 이 행을 받지 않습니다. 이 목록을 개발 담당에게 전달해 처리 방법(이전 대상에서 제외 · 시트에서 정리)을 정한 뒤 다시 실행합니다.</div></div>'; }
    const un=[]; HM_KEYS.forEach(k=>{ const c=pv.checked[k]; if(c) c.unconv.forEach(u=>un.push({key:k,...u})); });
    if(un.length){ const show=un.slice(0,20);
      h+='<div class="mg-excl" id="hmUnconv"><div class="mg-excl-t">코드로 바꾸지 못한 이름 '+un.length+'건</div>'+show.map(u=>`<div>${mgEsc(hmName(u.key))} ${u.row}행 · ${mgEsc(u.col)} · 「${mgEsc(u.val)}」</div>`).join('')+(un.length>show.length?'<div>외 '+(un.length-show.length)+'건</div>':'')
        +'<div>코드 관리에 등록되지 않은 이름입니다. 값을 그대로 이전하며, 화면에도 지금과 같이 이름 그대로 표시됩니다.</div></div>'; }
  }
  if(cmp){
    const stale=last&&new Date(cmp.at)<new Date(last.at), lv=(ok,t)=>`<span class="${ok?'mg-good':'mg-bad'}">${t}</span>`;
    const cells=HM_KEYS.reduce((a,k)=>a+(cmp.tabs[k]?cmp.tabs[k].diffN:0),0), badTot=(cmp.totals||[]).filter(t=>!t.ok);
    h+='<div class="mg-cmp" id="hmCmpBox"><div class="set-sub" style="margin-bottom:6px">대조 결과 <span class="set-state">'+mgEsc(sbKst(cmp.at))+(cmp.by?' · '+mgEsc(cmp.by):'')+(stale?' · 이전을 다시 실행했으므로 대조도 다시 실행해 주세요':'')+'</span></div>'
      +'<div class="mg-cmp-row"><span>행 수</span>'+lv(cmp.countOk,cmp.countOk?'일치':'차이 있음')+'</div>'
      +'<div class="mg-cmp-row"><span>모든 행의 모든 열</span>'+lv(cmp.cellOk,cmp.cellOk?'일치':'차이 '+mgNum(cells)+'건')+'</div>'
      +'<div class="mg-cmp-row"><span>업무 합계(의뢰 상태 · 후보 단계 · 인력 · 투입 · 거래처 · 연락처)</span>'+lv(cmp.totalOk,cmp.totalOk?'일치':'차이 '+badTot.length+'건')+'</div>';
    if(badTot.length) h+='<div class="mg-issues" style="margin-top:8px">'+badTot.map(t=>`<div>${mgEsc(t.name)} — 시트 ${mgNum(t.sheet)} / DB ${mgNum(t.db)}</div>`).join('')+'</div>';
    const det=HM.cmpDetail;
    if(det&&!det.cellOk){ const rows=[]; HM_KEYS.forEach(k=>det.tabs[k].diffs.forEach(d=>rows.push({k,...d}))); const show=rows.slice(0,20);
      h+='<div class="mg-issues" id="hmDiffs" style="margin-top:8px"><div class="mg-issues-t">값이 다른 칸 '+mgNum(rows.length)+'건</div>'+show.map(d=>`<div>${mgEsc(hmName(d.k))} · ${mgEsc(d.id)} · ${mgEsc(d.col)} — 시트 「${mgEsc(d.sheet)}」 / DB 「${mgEsc(d.db)}」</div>`).join('')+(rows.length>show.length?'<div>외 '+(rows.length-show.length)+'건</div>':'')+'</div>'; }
    h+='</div>';
  }
  body.innerHTML=h;
  mgEl('hmPrev').disabled=db; mgEl('hmPrev').textContent=pv?'미리보기 다시 실행':'미리보기';
  mgEl('hmPrevWhy').textContent=db?'전환이 확정되어 시트를 다시 점검하지 않습니다.':'시트 18개와 인력 코드를 읽어 행 수와 점검 결과를 표시합니다. DB 는 변경하지 않습니다.';
  mgEl('hmRun').disabled=!can.ok; mgEl('hmRunWhy').textContent=can.ok?'시트 내용으로 DB 의 인력 표 19개를 다시 기록합니다. 끝나면 대조를 자동으로 실행합니다.':can.why;
  mgEl('hmRunWhy').classList.toggle('hm-why-bad',!!(pv&&!pv.error&&pv.issues.length));
  const cmpOk=!!last&&!db; mgEl('hmCmp').disabled=!cmpOk; mgEl('hmCmpWhy').textContent=cmpOk?'시트와 DB 를 다시 읽어 비교합니다. DB 는 변경하지 않습니다.':db?'전환이 확정되어 시트와 대조하지 않습니다.':'이전을 실행한 뒤에 사용할 수 있습니다.';
  // 전환 확정 · 전환 해제(v4.6.0)
  mgEl('hmRunWhy').textContent=db?'전환이 확정되어 잠겼습니다.':mgEl('hmRunWhy').textContent;
  mgEl('hmFix').disabled=!canFix.ok; mgEl('hmFixWhy').textContent=canFix.ok?'확정하면 인력 화면이 DB 를 이용하고 「이전 실행」은 잠깁니다.':db?'전환이 확정되어 있습니다. 인력 의뢰 · 후보자 관리 · 거래처 관리 화면이 DB 를 이용합니다.':canFix.why;
  if(!canFix.ok) mgEl('hmFixBox').style.display='none';
  mgEl('hmUndoRow').style.display=db?'':'none'; if(!db) mgEl('hmUndoBox').style.display='none';
}
// ── 전환 확정 · 해제(v4.6.0, 설계서 §6.4·§7.3) ── 확인 상자는 영업 데이터 이전 카드와 같은 것을 쓴다(js/migrate.js mgConfirmBox).
function hmOpenFix(){
  if(mgEl('hmFix').disabled) return;
  const t=(HM.cmp&&HM.cmp.tabs)||{}, n=keys=>mgNum(keys.reduce((a,k)=>a+((t[k]||{}).dbN||0),0)), g=i=>HR_DB_GROUPS[i].keys;
  mgConfirmBox('hmFixBox','전환을 확정합니다',
    '거래처 · 담당자 '+n(g(0))+' · 의뢰 · 라인 · 발송 '+n(g(1))+' · 후보 · 단계 기록 '+n(g(2))+' · 인력 · 연락처 · 경력 등 '+n(g(3))+' · 이력서 읽기 요청 '+n(g(4))+' · 인력 코드 '+n(g(5))+'건이 DB 에 있습니다(마지막 대조: 전부 일치).<br>'
    +'확정하면 인력 의뢰 · 후보자 관리 · 거래처 관리 화면이 DB 를 이용하고, 「이전 실행」은 잠깁니다. 인력 설정값(단기 이력 기준 · 철수 알림 · 재확인 · 등급 기준표 · 문구 틀)도 DB 로 옮깁니다. 구글 시트는 변경하지 않습니다.<br>'
    +'「이력서 등록」 화면과 이력서 파일(올리기 · 열기)은 다음 배포(3-C)까지 관리자만 이용합니다.',
    MG_FIX_WORD,'hmFixGo','전환 확정 실행',hmFixGo,false);
}
async function hmFixGo(){
  const go=mgEl('hmFixGo'), why=mgEl('hmFixGoWhy'); if(go.disabled) return;
  go.disabled=true; go.textContent='확정하는 중…'; why.textContent='';
  try{
    // 설정 시트(S10)의 현재 인력 설정값을 DB 로 옮긴다 — 읽지 못하면 확정하지 않는다(화면 기본값으로 알림 기준이 달라지는 것을 막는다)
    const st=hmSettingsFromS10(toObj(await fetchSheetRaw(...R.S10)),HR_SETTING_KEYS);
    const r=await sb().rpc('hr_cutover',{p_on:true,p_settings:st});
    if(r.error) throw new Error(r.error.message||String(r.error));
  }catch(e){ go.disabled=false; go.textContent='전환 확정 실행'; why.textContent='확정하지 못했습니다. 사유: '+(e.message||e); toast('전환을 확정하지 못했습니다.',true); return; }
  mgEl('hmFixBox').style.display='none'; HM.pv=null; HM.runErr='';
  if(typeof DBS!=='undefined') DBS.p=null; if(typeof DBH!=='undefined') DBH.codes=null;
  const nc=document.getElementById('dbHrNotCut'); if(nc) nc.remove();
  toast('전환을 확정했습니다. 인력 화면이 DB 를 이용합니다.');
  await hmLoad();
  if(typeof loadCodes==='function') try{ await loadCodes(); }catch(e){}
  if(typeof loadSettings==='function') try{ await loadSettings(); }catch(e){}
}
function hmOpenUndo(){
  mgConfirmBox('hmUndoBox','전환을 해제합니다(되돌리기)',
    '인력 화면의 전환 상태를 되돌립니다. 전환 뒤 DB 에 입력한 의뢰 · 후보 · 인력 자료는 시트에 없으므로 다시 입력해야 합니다. DB 의 인력 표는 지우지 않습니다.<br>'
    +'이 버전(v4.6.0)의 인력 화면은 DB 만 이용하므로, 해제한 뒤에는 이전 버전의 소스로 되돌려야 인력 화면을 쓸 수 있습니다(준비 안내서 「되돌리기」).',
    MG_UNDO_WORD,'hmUndoGo','전환 해제',hmUndoGo,true);
}
async function hmUndoGo(){
  const go=mgEl('hmUndoGo'), why=mgEl('hmUndoGoWhy'); if(go.disabled) return;
  go.disabled=true; go.textContent='해제하는 중…'; why.textContent='';
  try{ const r=await sb().rpc('hr_cutover',{p_on:false,p_settings:null}); if(r.error) throw new Error(r.error.message||String(r.error)); }
  catch(e){ go.disabled=false; go.textContent='전환 해제'; why.textContent='해제하지 못했습니다. 사유: '+(e.message||e); toast('전환을 해제하지 못했습니다.',true); return; }
  mgEl('hmUndoBox').style.display='none'; if(typeof DBS!=='undefined') DBS.p=null; if(typeof DBH!=='undefined') DBH.codes=null;
  toast('전환을 해제했습니다.'); await hmLoad();
}
