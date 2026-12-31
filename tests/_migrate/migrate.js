// v5.0.0(Phase 5): 화면에서 삭제한 이전 도구 소스를 시험 도우미로 보관한다 — 시험 자료를 DB 모양으로 변환하는 계산과 이전 · 전환용 DB 함수 시험이 쓴다. 화면은 불러오지 않는다.
// HFC migrate.js v4.4.0 — 영업 데이터 이전 도구: 시트 5개(사업기회·프로젝트·등급 단가표·견적·변경 이력) → DB
// (설계서 phase2-sales-db-migration-design v0.1 §6, 사용자 승인 2026-12-29, 2-A)
// 구성: ① 점검·대조 계산(순수 함수 — DOM·통신 없음, tests/calc_migrate.js 와 tests/db_migrate.mjs 가 단독 실행) ② 설정 화면 「영업 데이터 이전」 카드의 동작.
// 원칙: ① 도구는 값을 임의로 바꾸지 않는다. 쉼표 제거와 금액의 빈 값 = 0 만 현행 읽기·저장 규칙과 같이 적용하고, 형식에 맞지 않는 값은 목록으로 보여 준다.
//       ② 미리보기와 대조는 DB 를 바꾸지 않는다. DB 를 바꾸는 것은 「이전 실행」(DB 함수 sales_migrate_load — 전부 성공 또는 전부 취소)뿐이다.
//       ③ 전환 확정(v4.4.0, 2-B): 마지막 대조가 전부 일치일 때만 실행된다(DB 함수 sales_cutover). 확정하면 화면이 DB 를 이용하고 「이전 실행」은 잠긴다.
//       ④ 이 도구는 시트를 직접 읽는다(fetchSheetRaw) — 조회 관문(js/db.js)을 거치지 않는다.
// 의존: schema.js(R·HEADERS·ST·ZERO_DEFAULT_COLS), common.js(fetchSheet·toast), sb.js(sb·sbKst), auth.js(authSbReady·authFetch·authMe).

// 열 형식: int 정수(금액·확도) / num 숫자(수량·M/M) / date 날짜(YYYY-MM-DD) / status 사업기회 상태 / 그 밖은 글자. req = 비어 있으면 안 되는 열.
const _MG_ST=typeof SALES_TABS!=='undefined'?SALES_TABS:require('../../js/schema.js').SALES_TABS;   // 표 이름 · 기본키 · 열 형식은 js/schema.js 한 곳(v4.4.0)
const MG_TABS={
  S01:{name:'사업기회',..._MG_ST.S01,req:['status']},
  S03:{name:'프로젝트',..._MG_ST.S03,req:['pipeline_id'],ref:'pipeline_id'},
  S12:{name:'견적',..._MG_ST.S12,req:['pipeline_id'],ref:'pipeline_id'},
  S14:{name:'변경 이력',..._MG_ST.S14,req:[]},
  S11:{name:'등급 단가표',..._MG_ST.S11,req:['grade']},
};
const MG_ORDER=['S01','S03','S12','S14','S11'];   // 화면 표시 순서
const MG_COL_NAME={pipeline_id:'사업기회 번호',project_id:'프로젝트 번호',estimate_id:'견적 번호',hist_id:'이력 번호',set_id:'단가 세트',grade:'등급',probability:'확도',contract_amount:'계약금액',
  expected_start:'시작 예정일',expected_end:'종료 예정일',created_at:'등록일',start_date:'시작일',end_date:'종료일',status:'상태',qty:'수량',unit_price:'매출 단가',buy_price:'매입 단가',amount:'금액',mm:'M/M',sell_price:'판매 단가'};
const mgColName=c=>MG_COL_NAME[c]?MG_COL_NAME[c]+'('+c+')':c;
const MG_HOWTO={int:'숫자 또는 빈 칸으로 입력',num:'숫자 또는 빈 칸으로 입력',date:'날짜 형식(예: 2026-03-01) 또는 빈 칸으로 입력',status:'기회 · 확정 · 수주 · 계약 · 종료 · 포기 · 실주 중 하나로 입력',req:'값을 입력'};

// ── ① 계산(순수 함수) ──────────────────────────────────────────────
// 시트 값 1칸을 형식에 맞는 글자로 바꾼다. {ok:true, v} 또는 {ok:false}. zero: 빈 값을 0 으로 넣는 열(현행 저장 규칙).
function mgCell(type,raw,zero){
  const s=String(raw??'');
  if(type==='int'){ const t=s.replace(/,/g,'').trim(); if(t==='') return {ok:true,v:zero?'0':''}; return /^-?\d+$/.test(t)?{ok:true,v:String(parseInt(t,10))}:{ok:false}; }
  if(type==='num'){ const t=s.replace(/,/g,'').trim(); if(t==='') return {ok:true,v:''}; return /^-?\d+(\.\d+)?$/.test(t)?{ok:true,v:String(Number(t))}:{ok:false}; }
  if(type==='date'){ const t=s.trim(); if(t==='') return {ok:true,v:''}; const m=t.match(/^(\d{4})-(\d{2})-(\d{2})$/); if(!m) return {ok:false};
    const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3])); return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]?{ok:true,v:t}:{ok:false}; }
  if(type==='status'){ const t=s.trim(); return ST.PIPELINE.includes(t)?{ok:true,v:t}:{ok:false}; }
  return {ok:true,v:s};
}
// 시트 1개 점검. values: 시트에서 읽은 그대로(첫 줄 = 열 이름). 반환: {rows(이전할 값), n, skipped(번호가 비어 건너뛴 행), issues(수정이 필요한 것), notes(안내)}
// issues 항목: {key, type:'header'|'dup'|'format', row(시트 행 번호), col, val, msg}
function mgCheck(key,values){
  const T=MG_TABS[key], H=HEADERS[key], out={key,rows:[],n:0,skipped:0,issues:[],notes:[]};
  const head=((values&&values[0])||[]).map(x=>String(x??'').trim());
  if(!head.length){ out.issues.push({key,type:'header',row:1,col:'',val:'',msg:T.name+' 시트를 읽지 못했거나 열 이름 줄이 없습니다.'}); return out; }
  const idx={}; H.forEach(h=>{ idx[h]=head.indexOf(h); });
  const lost=T.pk.filter(h=>idx[h]<0);
  if(lost.length){ out.issues.push({key,type:'header',row:1,col:lost.join(', '),val:'',msg:T.name+' 시트의 열 이름 줄에 번호 열('+lost.join(', ')+')이 없습니다.'}); return out; }
  const missing=H.filter(h=>idx[h]<0), extra=head.filter(h=>h&&!H.includes(h));
  if(missing.length) out.notes.push('시트에 없는 열 '+missing.length+'개는 빈 값으로 이전: '+missing.join(', '));
  if(extra.length) out.notes.push('이전하지 않는 열 '+extra.length+'개: '+extra.join(', '));
  const seen=new Map();
  for(let i=1;i<values.length;i++){
    const r=values[i]||[], rowNo=i+1, get=h=>idx[h]<0?'':String(r[idx[h]]??'');
    if(String(get(T.pk[0])).trim()===''){ if(r.some(c=>String(c??'').trim()!=='')) out.skipped++; continue; }
    const o={}; let bad=false;
    H.forEach(h=>{
      const raw=get(h), ty=T.types[h]||'text', c=mgCell(ty,raw,typeof ZERO_DEFAULT_COLS!=='undefined'&&ZERO_DEFAULT_COLS.has(h));
      if(!c.ok){ bad=true; out.issues.push({key,type:'format',row:rowNo,col:h,val:raw,msg:MG_HOWTO[ty]}); return; }
      if((T.req.includes(h)||T.pk.includes(h))&&String(c.v).trim()===''){ bad=true; out.issues.push({key,type:'format',row:rowNo,col:h,val:raw,msg:MG_HOWTO.req}); return; }
      o[h]=T.pk.includes(h)?String(c.v).trim():c.v;
    });
    const id=T.pk.map(h=>String(get(h)).trim()).join(' · ');
    out.n++;   // 시트 행 수 = 번호가 있는 행(중복·형식 불일치 포함)
    if(seen.has(id)){ out.issues.push({key,type:'dup',row:rowNo,col:T.pk.join(', '),val:id,msg:seen.get(id)+'행과 같은 번호 — 한 행만 남기기'}); continue; }
    seen.set(id,rowNo);
    if(!bad) out.rows.push(o);
  }
  return out;
}
// 참조 단절(연결된 사업기회가 사업기회 시트에 없음). 표마다 처리가 다르다(v4.3.2, 사용자 결정 2026-12-29):
//  · 견적: 이전 대상에서 제외한다(삭제된 사업기회의 견적 — 화면에서 열 수 없는 행). 번호를 excluded 로 돌려주어 화면과 대조 결과에 남긴다.
//  · 프로젝트: 수정 필요(DB 가 받지 않는다. 처리 방법은 해당 행이 나오면 정한다).
//  · 변경 이력: 그대로 이전하고 건수만 안내한다.
// 반환: {issues, notes, excluded:{S12:[{id, ref}]}, keep:{S12:[이전할 견적 행]}}
function mgRefs(checked){
  const ids=new Set((checked.S01?checked.S01.rows:[]).map(r=>r.pipeline_id)), issues=[], notes={}, excluded={S12:[]}, keep={};
  if(checked.S03) checked.S03.rows.forEach(r=>{ if(!ids.has(r.pipeline_id)) issues.push({key:'S03',type:'ref',row:null,col:'pipeline_id',val:r.project_id+' → '+r.pipeline_id,msg:'연결된 사업기회('+r.pipeline_id+')가 사업기회 시트에 없음'}); });
  if(checked.S12){ keep.S12=[]; checked.S12.rows.forEach(r=>{ if(ids.has(r.pipeline_id)) keep.S12.push(r); else excluded.S12.push({id:r.estimate_id,ref:r.pipeline_id}); });
    if(excluded.S12.length) notes.S12='연결된 사업기회가 없어 이전하지 않는 견적 '+excluded.S12.length+'건'; }
  if(checked.S14){ const n=checked.S14.rows.filter(r=>r.pipeline_id&&!ids.has(r.pipeline_id)).length; if(n) notes.S14='연결된 사업기회 없음 '+n+'건 (그대로 이전)'; }
  return {issues,notes,excluded,keep};
}
// DB 에서 읽은 값 1칸을 대조용 글자로 바꾼다(mgCell 의 결과와 같은 모양).
function mgDbCell(type,v){
  if(v===null||v===undefined) return '';
  if(type==='int') return String(v);
  if(type==='num') return String(Number(v));
  if(type==='date') return String(v).slice(0,10);
  return String(v);
}
const mgSum=(rows,col)=>rows.reduce((a,r)=>a+(Number(r[col])||0),0);
// 대조 3단계: 행 수 / 모든 행의 모든 열 / 업무 합계. sheet: {S01:[이전할 값], ...}(mgCheck 의 rows), db: {S01:[DB 행], ...}
// 반환: {ok, tabs:{S01:{sheetN,dbN,diffN,diffs:[{id,col,sheet,db}]}}, totals:[{name,sheet,db,ok}], countOk, cellOk, totalOk}
function mgCompare(sheet,db){
  const res={ok:true,tabs:{},totals:[],countOk:true,cellOk:true,totalOk:true}, dbCanon={};
  MG_ORDER.forEach(k=>{
    const T=MG_TABS[k], H=HEADERS[k], s=sheet[k]||[], d=db[k]||[], idOf=r=>T.pk.map(h=>String(r[h]??'')).join(' · ');
    const dc=d.map(r=>{ const o={}; H.forEach(h=>{ o[h]=mgDbCell(T.types[h]||'text',r[h]); }); return o; }); dbCanon[k]=dc;
    const dm=new Map(dc.map(r=>[idOf(r),r])), sm=new Map(s.map(r=>[idOf(r),r])), diffs=[];
    s.forEach(r=>{ const id=idOf(r), x=dm.get(id); if(!x){ diffs.push({id,col:'(행)',sheet:'있음',db:'없음'}); return; }
      H.forEach(h=>{ if(String(r[h]??'')!==x[h]) diffs.push({id,col:h,sheet:String(r[h]??''),db:x[h]}); }); });
    dc.forEach(r=>{ const id=idOf(r); if(!sm.has(id)) diffs.push({id,col:'(행)',sheet:'없음',db:'있음'}); });
    res.tabs[k]={sheetN:s.length,dbN:d.length,diffN:diffs.length,diffs};
    if(s.length!==d.length) res.countOk=false;
    if(diffs.length) res.cellOk=false;
  });
  const tot=(name,a,b)=>{ const ok=a===b; res.totals.push({name,sheet:a,db:b,ok}); if(!ok) res.totalOk=false; };
  tot('사업기회 계약금액 합계',mgSum(sheet.S01||[],'contract_amount'),mgSum(dbCanon.S01,'contract_amount'));
  ST.PIPELINE.forEach(st=>tot('사업기회 「'+st+'」 건수',(sheet.S01||[]).filter(r=>r.status===st).length,dbCanon.S01.filter(r=>r.status===st).length));
  tot('프로젝트 계약금액 합계',mgSum(sheet.S03||[],'contract_amount'),mgSum(dbCanon.S03,'contract_amount'));
  tot('견적 금액 합계',mgSum(sheet.S12||[],'amount'),mgSum(dbCanon.S12,'amount'));
  tot('견적 매입 단가 합계',mgSum(sheet.S12||[],'buy_price'),mgSum(dbCanon.S12,'buy_price'));
  res.ok=res.countOk&&res.cellOk&&res.totalOk;
  return res;
}
// 「이전 실행」을 켤 수 있는지와 꺼진 사유(버튼 옆에 그대로 적는다).
function mgCanRun(pv,source){
  if(source==='db') return {ok:false,why:'전환이 확정되어 다시 이전할 수 없습니다.'};
  if(!pv) return {ok:false,why:'미리보기를 먼저 실행해 주세요.'};
  if(pv.error) return {ok:false,why:'시트를 읽지 못했습니다. 미리보기를 다시 실행해 주세요.'};
  if(pv.issues.length) return {ok:false,why:'수정이 필요한 값 '+pv.issues.length+'건 — 시트에서 수정 후 미리보기를 다시 실행'};
  return {ok:true,why:''};
}
// 「전환 확정」을 쓸 수 있는가(v4.4.0). last: 마지막 이전 결과, cmp: 마지막 대조 결과.
function mgCanFix(source,last,cmp){
  if(source==='db') return {ok:false,why:'전환이 확정되어 있습니다.'};
  if(!last) return {ok:false,why:'「이전 실행」을 먼저 실행해 주세요.'};
  if(!cmp) return {ok:false,why:'「대조」를 먼저 실행해 주세요.'};
  if(new Date(cmp.at)<new Date(last.at)) return {ok:false,why:'대조한 뒤에 이전을 다시 실행했습니다. 「대조」를 다시 실행해 주세요.'};
  if(!cmp.ok) return {ok:false,why:'대조 결과에 차이가 있습니다. 차이를 해소한 뒤 다시 대조해 주세요.'};
  return {ok:true,why:''};
}
// 설정 시트(S10)에서 옮길 계산 설정 값 {키: 값}. rows: toObj 로 읽은 줄 목록. 값이 없는 키는 넣지 않는다(DB 의 빈 값 = 화면 기본값).
function mgCalcFromS10(rows,keys){
  const out={}; (rows||[]).forEach(r=>{ if(String(r.category||'')!=='hr_setting') return; const k=String(r.setting_key||''), v=String(r.setting_value??'').trim(); if(keys.includes(k)&&v!=='') out[k]=v; });
  return out;
}
if(typeof module!=='undefined'&&module.exports) module.exports={MG_TABS,MG_ORDER,mgCell,mgCheck,mgRefs,mgDbCell,mgCompare,mgCanRun,mgCanFix,mgCalcFromS10};

// ── ② 설정 화면 「영업 데이터 이전」 카드 ───────────────────────────
const mgEsc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mgNum=n=>Number(n||0).toLocaleString('ko-KR');
const MG={source:'sheet',last:null,cmp:null,cut:null,pv:null,dbN:null,busy:false,loadErr:''};   // pv: 이번에 화면에서 실행한 미리보기, cmp: 마지막 대조 결과(저장된 값 또는 이번 실행)
const mgEl=id=>document.getElementById(id);
function mgJson(s){ try{ return s?JSON.parse(s):null; }catch(e){ return null; } }

// 버튼 안에 진행을 표시한다. fn 은 진행 글자를 바꾸는 함수를 받는다(예: 「시트 읽는 중… 2 / 5」).
async function mgBusy(btn,label,fn){
  if(MG.busy) return; MG.busy=true;
  const html=btn.innerHTML, set=t=>{ btn.innerHTML='<span class="spinner" style="width:14px;height:14px;border-width:2px;vertical-align:-2px"></span> '+mgEsc(t); };
  btn.disabled=true; set(label);
  try{ return await fn(set); } finally{ MG.busy=false; if(btn.isConnected) btn.innerHTML=html; mgRender(); }
}
// 읽기 한도를 넘는 행이 있는지(한도 바로 아래 칸에 값이 있으면 넘는 것이다). 넘는 행은 화면도 읽지 못한다.
async function mgOverLimit(key){
  const m=String(R[key][1]).match(/:[A-Z]+(\d+)$/); if(!m) return null; const L=parseInt(m[1],10);
  const res=await authFetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEETS_ID}/values/${encodeURIComponent(R[key][0]+'!A'+(L+1)+':A'+(L+1))}`);
  // v4.3.1: 시트의 전체 행 수가 읽기 한도보다 적으면 구글이 400(요청한 칸이 시트 크기 밖)으로 답한다 = 한도를 넘는 행이 없다. 저장 안전장치(common.js writeGuard)와 같은 판정.
  if(res.status===400) return null;
  if(!res.ok){ let why=''; try{ why=(((await res.json())||{}).error||{}).message||''; }catch(e){} throw new Error(R[key][0]+' 의 행 수를 확인하지 못했습니다('+res.status+(why?' · '+why:'')+').'); }
  const v=(await res.json()).values||[]; return v.length&&String((v[0]||[])[0]??'').trim()!==''?L:null;
}
// 시트 5개를 읽어 점검한다(DB 는 바꾸지 않는다). 반환: {at, checked, issues, notes, sheet}
async function mgReadSheets(set){
  const checked={}, issues=[], notes={};
  for(let i=0;i<MG_ORDER.length;i++){
    const k=MG_ORDER[i]; if(set) set('시트 읽는 중… '+(i+1)+' / '+MG_ORDER.length);
    const values=await fetchSheetRaw(...R[k]); const c=mgCheck(k,values); checked[k]=c; issues.push(...c.issues); notes[k]=c.notes.slice();
    if(c.skipped) notes[k].push('번호가 비어 건너뛴 행 '+c.skipped+'건');
    const over=await mgOverLimit(k);
    if(over) issues.push({key:k,type:'limit',row:over+1,col:'',val:'',msg:'읽기 한도('+over+'행)를 넘는 행이 있음 — 넘는 행은 화면도 읽지 못합니다. 행을 정리하거나 한도 조정을 요청해 주세요'});
  }
  const ref=mgRefs(checked); issues.push(...ref.issues); Object.keys(ref.notes).forEach(k=>notes[k].push(ref.notes[k]));
  const sheet={}; MG_ORDER.forEach(k=>{ sheet[k]=ref.keep[k]||checked[k].rows; });   // v4.3.2: 연결된 사업기회가 없는 견적은 이전 대상에서 제외
  return {at:new Date().toISOString(),checked,issues,notes,sheet,excluded:ref.excluded};
}
// DB 표 전체 읽기(한 번에 1,000행까지 돌려주므로 나누어 읽는다).
async function mgDbAll(key){
  const T=MG_TABS[key]; let out=[];
  for(let from=0;;from+=1000){
    let q=sb().from(T.table).select('*'); T.pk.forEach(h=>{ q=q.order(h); });
    const r=await q.range(from,from+999); if(r.error) throw new Error(T.name+' 표를 읽지 못했습니다: '+(r.error.message||r.error));
    out=out.concat(r.data||[]); if(!r.data||r.data.length<1000) break;
  }
  return out;
}
async function mgDbRead(set){ const db={}; for(let i=0;i<MG_ORDER.length;i++){ if(set) set('DB 읽는 중… '+(i+1)+' / '+MG_ORDER.length); db[MG_ORDER[i]]=await mgDbAll(MG_ORDER[i]); } return db; }
async function mgSetting(k,v){ const r=await sb().from('app_setting').update({setting_value:String(v),updated_at:new Date().toISOString()}).eq('setting_key',k).select('setting_key'); if(r.error) throw new Error(r.error.message||String(r.error)); if(!r.data||!r.data.length) throw new Error('설정 값('+k+')을 저장하지 못했습니다. 준비 안내서의 SQL(db/006) 실행을 확인해 주세요.'); }

async function mgLoad(){
  await authSbReady();
  try{
    const s=await sb().from('app_setting').select('setting_key,setting_value').in('setting_key',['sales_source','sales_migrate_last','sales_compare_last','sales_cutover_last']);
    if(s.error) throw new Error(s.error.message||String(s.error));
    const m={}; (s.data||[]).forEach(x=>{ m[x.setting_key]=x.setting_value; });
    if(m.sales_source===undefined) throw new Error('DB 준비가 끝나지 않았습니다. 준비 안내서의 SQL(db/006_sales.sql)을 실행한 뒤 새로 고침해 주세요.');
    if(m.sales_cutover_last===undefined) throw new Error('DB 준비가 끝나지 않았습니다. 준비 안내서의 SQL(db/006_sales.sql 다시 실행 → db/007_sales_cutover.sql)을 실행한 뒤 새로 고침해 주세요.');
    MG.source=m.sales_source||'sheet'; MG.last=mgJson(m.sales_migrate_last); MG.cmp=mgJson(m.sales_compare_last); MG.cut=mgJson(m.sales_cutover_last); MG.loadErr='';
    MG.dbN=MG.last&&MG.last.counts?MG.last.counts:null;
  }catch(e){ MG.loadErr=e.message||String(e); }
  mgRender();
}
async function mgPreview(){
  const btn=mgEl('mgPrev'); if(btn.disabled) return;
  await mgBusy(btn,'시트 읽는 중…',async set=>{
    try{ MG.pv=await mgReadSheets(set); toast(MG.pv.issues.length?'미리보기: 수정이 필요한 값 '+MG.pv.issues.length+'건':'미리보기: 이상 없음',!!MG.pv.issues.length); }
    catch(e){ MG.pv={error:e.message||String(e),issues:[],notes:{},checked:{},sheet:{},excluded:{S12:[]}}; toast('시트를 읽지 못했습니다.',true); }
  });
}
async function mgRun(){
  const btn=mgEl('mgRun'); if(btn.disabled) return;
  if(!confirm('DB 의 영업 표 5개를 비우고 시트 내용으로 다시 기록합니다.\n전환을 확정하기 전까지 반복 실행할 수 있으며, 시트는 변경하지 않습니다.\n\n이전을 실행할까요?')) return;
  await mgBusy(btn,'시트 읽는 중…',async set=>{
    try{
      const pv=await mgReadSheets(set); MG.pv=pv;   // 미리보기 뒤에 시트가 바뀌었을 수 있으므로 다시 읽어 점검한다
      if(pv.issues.length){ toast('시트에 수정이 필요한 값이 있어 이전하지 않았습니다.',true); return; }
      set('DB 에 기록하는 중…');
      const r=await sb().rpc('sales_migrate_load',{p_data:pv.sheet});
      if(r.error) throw new Error(r.error.message||String(r.error));
      MG.last=r.data; MG.dbN=r.data.counts; MG.cmp=null;
      await mgDoCompare(set,pv);
      toast(MG.cmp&&MG.cmp.ok?'이전했습니다. 대조 결과 전부 일치':'이전했습니다. 대조 결과에 차이가 있습니다.',!(MG.cmp&&MG.cmp.ok));
    }catch(e){ MG.runErr=e.message||String(e); toast('이전하지 못했습니다.',true); return; }
    MG.runErr='';
  });
}
// 대조: 시트와 DB 를 다시 읽어 비교하고 결과를 저장한다(DB 의 영업 표는 바꾸지 않는다).
async function mgDoCompare(set,pv){
  if(!pv){ pv=await mgReadSheets(set); MG.pv=pv; }
  const db=await mgDbRead(set); set('대조하는 중…');
  const c=mgCompare(pv.sheet,db); const me=typeof authMe==='function'?authMe():null;
  MG.cmp={at:new Date().toISOString(),by:me?me.user_name:'',ok:c.ok,countOk:c.countOk,cellOk:c.cellOk,totalOk:c.totalOk,
    tabs:Object.fromEntries(MG_ORDER.map(k=>[k,{sheetN:c.tabs[k].sheetN,dbN:c.tabs[k].dbN,diffN:c.tabs[k].diffN}])),totals:c.totals,sheetIssues:pv.issues.length,excluded:pv.excluded||{S12:[]}};   // excluded: 이전하지 않은 견적 번호(v4.3.2)
  MG.cmpDetail=c; MG.dbN=Object.fromEntries(MG_ORDER.map(k=>[k,c.tabs[k].dbN]));
  await mgSetting('sales_compare_last',JSON.stringify(MG.cmp));
}
async function mgCompareNow(){
  const btn=mgEl('mgCmp'); if(btn.disabled) return;
  await mgBusy(btn,'시트 읽는 중…',async set=>{
    try{ await mgDoCompare(set,null); MG.runErr=''; toast(MG.cmp.ok?'대조 결과 전부 일치':'대조 결과에 차이가 있습니다.',!MG.cmp.ok); }
    catch(e){ MG.runErr=e.message||String(e); toast('대조하지 못했습니다.',true); }
  });
}

// 단계 4칸의 상태. 반환: [{no, name, state, cls}] — cls: done 완료 / warn 조치 필요 / next 다음 할 일 / wait 대기
function mgSteps(){
  const pv=MG.pv, last=MG.last, cmp=MG.cmp, can=mgCanRun(pv,MG.source);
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
  const s4=MG.source==='db'?{state:'완료'+(MG.cut&&MG.cut.at?' · '+sbKst(MG.cut.at).slice(5):''),cls:'done'}:mgCanFix(MG.source,last,cmp).ok?{state:'다음 할 일',cls:'next'}:{state:'대기',cls:'wait'};
  return [{no:1,name:'미리보기',...s1},{no:2,name:'이전 실행',...s2},{no:3,name:'대조',...s3},{no:4,name:'전환 확정',...s4}];
}
function mgRender(){
  const card=mgEl('mgCard'); if(!card) return;
  const badge=mgEl('mgBadge'), body=mgEl('mgBody');
  if(MG.loadErr){ badge.className='mg-badge warn'; badge.textContent='확인 필요'; body.innerHTML='<div class="bk-state bad">'+mgEsc(MG.loadErr)+'</div>';
    ['mgPrev','mgRun','mgCmp','mgFix'].forEach(id=>{ mgEl(id).disabled=true; }); mgEl('mgRunWhy').textContent=MG.loadErr; mgEl('mgCmpWhy').textContent=''; mgEl('mgFixWhy').textContent=''; mgEl('mgUndoRow').style.display='none'; return; }
  const db=MG.source==='db';
  badge.className='mg-badge '+(db?'done':'warn'); badge.textContent=db?'전환 완료'+(MG.cut&&MG.cut.at?' · '+sbKst(MG.cut.at)+(MG.cut.by?' · '+MG.cut.by:''):''):'전환 전 · 확정이 필요합니다';
  const pv=MG.pv, last=MG.last, cmp=MG.cmp, can=mgCanRun(pv,MG.source);
  let h='<div class="mg-steps">'+mgSteps().map(s=>`<div class="mg-step ${s.cls}"><div class="mg-step-st">${s.no}단계 · ${mgEsc(s.state)}</div><div class="mg-step-nm">${mgEsc(s.name)}</div></div>`).join('')+'</div>';
  if(pv&&pv.error) h+='<div class="bk-state bad">시트를 읽지 못했습니다. 사유: '+mgEsc(pv.error)+'</div>';
  if(MG.runErr) h+='<div class="bk-state bad" id="mgErr" style="margin-bottom:10px">실행하지 못했습니다. 사유: '+mgEsc(MG.runErr)+'</div>';
  // 결과 표
  const hasPv=pv&&!pv.error;
  h+='<div class="set-help" style="margin:2px 0 4px">'+(hasPv?'미리보기 결과 · '+mgEsc(sbKst(pv.at)):last?'마지막 이전 · '+mgEsc(sbKst(last.at))+(last.by?' · '+mgEsc(last.by):''):'아직 이전하지 않았습니다. 「미리보기」부터 실행해 주세요.')+'</div>';
  h+='<table class="bk-tbl mg-tbl"><colgroup><col style="width:24%"><col style="width:17%"><col style="width:17%"><col style="width:42%"></colgroup><thead><tr><th>시트</th><th>시트 행 수</th><th>DB 행 수</th><th>점검 결과</th></tr></thead><tbody>';
  MG_ORDER.forEach(k=>{
    const c=hasPv?pv.checked[k]:null, iss=hasPv?pv.issues.filter(x=>x.key===k):[], notes=hasPv?(pv.notes[k]||[]):[];
    const byType=t=>iss.filter(x=>x.type===t).length, parts=[];
    if(byType('header')) parts.push('열 이름 줄 확인 필요'); if(byType('format')) parts.push('형식 불일치 '+byType('format')+'건'); if(byType('dup')) parts.push('번호 중복 '+byType('dup')+'건');
    if(byType('ref')) parts.push('연결된 사업기회 없음 '+byType('ref')+'건'); if(byType('limit')) parts.push('읽기 한도 초과');
    const res=!hasPv?'<span class="mg-dim">-</span>':iss.length?'<span class="mg-bad">'+mgEsc(parts.join(' · '))+'</span>'+(notes.length?'<div class="mg-dim">'+mgEsc(notes.join(' / '))+'</div>':''):notes.length?'<span class="mg-dim">'+mgEsc(notes.join(' / '))+'</span>':'<span class="mg-good">이상 없음</span>';
    h+=`<tr><td>${mgEsc(MG_TABS[k].name)}</td><td>${c?mgNum(c.n):'<span class="mg-dim">-</span>'}</td><td>${MG.dbN&&MG.dbN[k]!==undefined?mgNum(MG.dbN[k]):'<span class="mg-dim">-</span>'}</td><td class="l">${res}</td></tr>`;
  });
  h+='</tbody></table>';
  // 수정이 필요한 값
  if(hasPv&&pv.issues.length){
    const show=pv.issues.slice(0,20);
    h+='<div class="mg-issues" id="mgIssues"><div class="mg-issues-t">시트에서 수정이 필요한 값 '+pv.issues.length+'건</div>'+show.map(x=>`<div>${mgEsc(MG_TABS[x.key].name)}${x.row?' '+x.row+'행':''}${x.col?' · '+mgEsc(mgColName(x.col)):''}${x.val!==''?' · 「'+mgEsc(x.val)+'」':''} — ${mgEsc(x.msg)}</div>`).join('')+(pv.issues.length>show.length?'<div>외 '+(pv.issues.length-show.length)+'건 — 위 항목을 수정한 뒤 미리보기를 다시 실행하면 이어서 표시됩니다.</div>':'')+'</div>';
  }
  // 이전하지 않는 견적(v4.3.2): 미리보기 결과가 있으면 그 값, 없으면 마지막 대조 결과에 남긴 값
  const ex=hasPv?((pv.excluded||{}).S12||[]):cmp?((cmp.excluded||{}).S12||[]):[];
  if(ex.length){ const by={}; ex.forEach(x=>{ (by[x.ref]=by[x.ref]||[]).push(x.id); });
    h+='<div class="mg-excl" id="mgExcl"><div class="mg-excl-t">연결된 사업기회가 없어 이전하지 않는 견적 '+ex.length+'건</div>'+Object.keys(by).sort().map(k=>`<div>${mgEsc(k)}(사업기회 시트에 없음) — ${mgEsc(by[k].join(', '))}</div>`).join('')+'<div>구글 시트에는 그대로 보관됩니다. 화면에서 열 수 없는 견적입니다.</div></div>'; }
  // 대조 결과
  if(cmp){
    const stale=last&&new Date(cmp.at)<new Date(last.at), lv=(ok,t)=>`<span class="${ok?'mg-good':'mg-bad'}">${t}</span>`;
    const cells=MG_ORDER.reduce((a,k)=>a+(cmp.tabs[k]?cmp.tabs[k].diffN:0),0), badTot=(cmp.totals||[]).filter(t=>!t.ok);
    h+='<div class="mg-cmp" id="mgCmpBox"><div class="set-sub" style="margin-bottom:6px">대조 결과 <span class="set-state">'+mgEsc(sbKst(cmp.at))+(cmp.by?' · '+mgEsc(cmp.by):'')+(stale?' · 이전을 다시 실행했으므로 대조도 다시 실행해 주세요':'')+'</span></div>'
      +'<div class="mg-cmp-row"><span>행 수</span>'+lv(cmp.countOk,cmp.countOk?'일치':'차이 있음')+'</div>'
      +'<div class="mg-cmp-row"><span>모든 행의 모든 열</span>'+lv(cmp.cellOk,cmp.cellOk?'일치':'차이 '+mgNum(cells)+'건')+'</div>'
      +'<div class="mg-cmp-row"><span>업무 합계(계약금액 · 상태별 건수 · 견적 합계)</span>'+lv(cmp.totalOk,cmp.totalOk?'일치':'차이 '+badTot.length+'건')+'</div>';
    if(cmp.sheetIssues) h+='<div class="mg-dim" style="margin-top:4px">시트에 수정이 필요한 값 '+cmp.sheetIssues+'건은 대조 대상에서 제외했습니다.</div>';
    if(badTot.length) h+='<div class="mg-issues" style="margin-top:8px">'+badTot.map(t=>`<div>${mgEsc(t.name)} — 시트 ${mgNum(t.sheet)} / DB ${mgNum(t.db)}</div>`).join('')+'</div>';
    const det=MG.cmpDetail;
    if(det&&!det.cellOk){ const rows=[]; MG_ORDER.forEach(k=>det.tabs[k].diffs.forEach(d=>rows.push({k,...d}))); const show=rows.slice(0,20);
      h+='<div class="mg-issues" id="mgDiffs" style="margin-top:8px"><div class="mg-issues-t">값이 다른 칸 '+mgNum(rows.length)+'건</div>'+show.map(d=>`<div>${mgEsc(MG_TABS[d.k].name)} · ${mgEsc(d.id)} · ${mgEsc(mgColName(d.col))} — 시트 「${mgEsc(d.sheet)}」 / DB 「${mgEsc(d.db)}」</div>`).join('')+(rows.length>show.length?'<div>외 '+(rows.length-show.length)+'건</div>':'')+'</div>'; }
    h+='</div>';
  }
  body.innerHTML=h;
  // 버튼과 꺼진 사유(버튼 바로 옆)
  mgEl('mgPrev').disabled=db; mgEl('mgPrev').textContent=pv?'미리보기 다시 실행':'미리보기';
  mgEl('mgPrevWhy').textContent=db?'전환이 확정되어 시트를 다시 점검하지 않습니다.':'시트 5개를 읽어 행 수와 점검 결과를 표시합니다. DB 는 변경하지 않습니다.';
  mgEl('mgRun').disabled=!can.ok; mgEl('mgRunWhy').textContent=can.ok?'시트 내용으로 DB 의 영업 표 5개를 다시 기록합니다. 끝나면 대조를 자동으로 실행합니다.':can.why;
  const cmpOk=!!last&&!db; mgEl('mgCmp').disabled=!cmpOk; mgEl('mgCmpWhy').textContent=cmpOk?'시트와 DB 를 다시 읽어 비교합니다. DB 는 변경하지 않습니다.':db?'전환이 확정되어 시트와 대조하지 않습니다.':'이전을 실행한 뒤에 사용할 수 있습니다.';
  // 전환 확정 · 전환 해제(v4.4.0)
  const fix=mgCanFix(MG.source,last,cmp);
  mgEl('mgFix').disabled=!fix.ok; mgEl('mgFixWhy').textContent=fix.ok?'화면이 DB 를 이용하도록 바꿉니다. 확정한 뒤에는 「이전 실행」을 사용할 수 없습니다.':db?'전환이 확정되어 있습니다. 사업기회 · 견적 · 프로젝트 화면이 DB 를 이용합니다.':fix.why;
  if(!fix.ok) mgEl('mgFixBox').style.display='none';
  mgEl('mgUndoRow').style.display=db?'':'none'; if(!db) mgEl('mgUndoBox').style.display='none';
}
// ── 전환 확정 · 해제(v4.4.0, 설계서 §6.4·§7.3) ──
const MG_FIX_WORD='전환', MG_UNDO_WORD='해제';
function mgConfirmBox(boxId,title,desc,word,goId,goLabel,goFn,danger){
  const box=mgEl(boxId); box.style.display='block';
  box.innerHTML='<div class="mg-fix-t">'+mgEsc(title)+'</div><div>'+desc+'</div>'
    +'<div class="bk-confirm"><div class="set-field"><label class="set-label" for="'+goId+'Word">확인 문구 — 「'+word+'」을 입력</label><input class="set-input" id="'+goId+'Word" style="width:180px" autocomplete="off"></div>'
    +'<button class="btn set-btn" id="'+goId+'"'+(danger?' style="background:var(--red);color:#fff"':'')+' disabled>'+mgEsc(goLabel)+'</button>'
    +'<button class="btn btn-secondary set-btn bk-sec" id="'+goId+'Cancel">취소</button><div class="bk-msg" id="'+goId+'Why">확인 문구를 입력하면 실행할 수 있습니다.</div></div>';
  const inp=mgEl(goId+'Word'), go=mgEl(goId), why=mgEl(goId+'Why');
  inp.addEventListener('input',()=>{ const ok=inp.value.trim()===word; go.disabled=!ok; why.textContent=ok?'':'확인 문구를 입력하면 실행할 수 있습니다.'; });
  go.addEventListener('click',goFn); mgEl(goId+'Cancel').addEventListener('click',()=>{ box.style.display='none'; });
  inp.focus();
}
function mgOpenFix(){
  if(mgEl('mgFix').disabled) return;
  const t=(MG.cmp&&MG.cmp.tabs)||{}, n=k=>mgNum((t[k]||{}).dbN);
  const ex=((MG.cmp&&MG.cmp.excluded)||{}).S12||[];
  mgConfirmBox('mgFixBox','전환을 확정합니다',
    '사업기회 '+n('S01')+' · 프로젝트 '+n('S03')+' · 견적 '+n('S12')+' · 변경 이력 '+n('S14')+' · 등급 단가표 '+n('S11')+'건이 DB 에 있습니다(마지막 대조: 전부 일치'+(ex.length?', 연결된 사업기회가 없는 견적 '+ex.length+'건은 이전하지 않음':'')+').<br>'
    +'확정하면 사업기회 · 견적 · 프로젝트 화면과 이 자료를 읽는 화면이 DB 를 이용하고, 「이전 실행」은 잠깁니다. 계산 설정(일할 계산 · 고용·산재 요율)도 DB 로 옮깁니다. 구글 시트는 변경하지 않습니다.',
    MG_FIX_WORD,'mgFixGo','확정',mgFixGo,false);
}
async function mgFixGo(){
  const go=mgEl('mgFixGo'), why=mgEl('mgFixGoWhy'); if(go.disabled) return;
  go.disabled=true; go.textContent='확정하는 중…'; why.textContent='';
  try{
    // 설정 시트(S10)의 현재 계산 설정을 DB 로 옮긴다 — 읽지 못하면 확정하지 않는다(화면 기본값으로 계산이 달라지는 것을 막는다)
    const calc=mgCalcFromS10(toObj(await fetchSheetRaw(...R.S10)),CALC_SETTING_KEYS);
    const r=await sb().rpc('sales_cutover',{p_on:true,p_calc:calc});
    if(r.error) throw new Error(r.error.message||String(r.error));
  }catch(e){ go.disabled=false; go.textContent='확정'; why.textContent='확정하지 못했습니다. 사유: '+(e.message||e); toast('전환을 확정하지 못했습니다.',true); return; }
  mgEl('mgFixBox').style.display='none'; MG.pv=null; MG.runErr='';
  if(typeof DBS!=='undefined') DBS.p=null;
  const nc=document.getElementById('dbNotCut'); if(nc) nc.remove();
  toast('전환을 확정했습니다. 화면이 DB 를 이용합니다.');
  await mgLoad();
  if(typeof loadRates==='function') try{ await loadRates(); }catch(e){}
}
function mgOpenUndo(){
  mgConfirmBox('mgUndoBox','전환을 해제합니다(되돌리기)',
    '화면이 다시 구글 시트를 이용합니다. 전환 뒤 DB 에 입력한 사업기회 · 견적은 시트에 없으므로 다시 입력해야 합니다. DB 의 영업 표는 지우지 않습니다.<br>'
    +'이 버전(v4.4.0)의 영업 화면은 DB 에만 저장하므로, 해제한 뒤에는 이전 버전의 소스로 되돌려야 영업 화면을 쓸 수 있습니다(준비 안내서 「되돌리기」).',
    MG_UNDO_WORD,'mgUndoGo','전환 해제',mgUndoGo,true);
}
async function mgUndoGo(){
  const go=mgEl('mgUndoGo'), why=mgEl('mgUndoGoWhy'); if(go.disabled) return;
  go.disabled=true; go.textContent='해제하는 중…'; why.textContent='';
  try{ const r=await sb().rpc('sales_cutover',{p_on:false,p_calc:null}); if(r.error) throw new Error(r.error.message||String(r.error)); }
  catch(e){ go.disabled=false; go.textContent='전환 해제'; why.textContent='해제하지 못했습니다. 사유: '+(e.message||e); toast('전환을 해제하지 못했습니다.',true); return; }
  mgEl('mgUndoBox').style.display='none'; if(typeof DBS!=='undefined') DBS.p=null;
  toast('전환을 해제했습니다.'); await mgLoad();
}
