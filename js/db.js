// HFC db.js v4.9.0 — 영업 · 인력 · 자금 데이터의 DB 조회 관문 · 저장 호출 · 계산 설정 · 인력 설정값
// (설계서 phase2-sales-db-migration-design v0.1 §4.4·§5, 2-B / phase3-hr-db-migration-design v0.1 §4.4·§5.1, 사용자 승인 2026-12-29, 3-B)
// 구성: ① 값 변환(순수 함수 — tests/calc_db.js 가 단독 실행) ② 전환 상태와 계산 설정 조회 ③ 조회 관문(시트 조회 함수 fetchSheet 가 부른다)
//       ④ 저장(DB 함수 호출과 거절 사유 구분) ⑤ 포기 · 실주의 청구 일정 정리(관리자, 시트)
// 원칙: ① 이전된 시트 5개(사업기회 · 프로젝트 · 견적 · 변경 이력 · 등급 단가표)는 전환 확정 뒤 DB 에서만 읽고 DB 에만 기록한다.
//       ② 관문은 시트와 같은 모양(열 이름 줄 + 값 줄, 값은 글자)으로 돌려준다 — 조회만 하는 화면은 코드를 바꾸지 않는다.
//       ③ 전환이 확정되지 않았으면 조회를 멈추고 사유를 화면에 적는다(빈 화면으로 두지 않는다).
//       ④ 실제 차단은 DB 접근 규칙이 한다. 화면의 표시 제어는 편의 기능이다.
// 의존: schema.js(R·HEADERS·SALES_TABS·CALC_SETTING_KEYS), sb.js(sb), auth.js(authSbReady·authIsAdmin), common.js(toObj·rowsFor·clearAndWrite·toast·fetchSheet).

const DB_NOT_CUT='영업 데이터 전환이 확정되지 않았습니다. 관리자가 설정 → 「영업 데이터 이전」에서 전환을 확정한 뒤 이용할 수 있습니다.';
const DB_HR_NOT_CUT='인력 데이터 전환이 확정되지 않았습니다. 관리자가 설정 → 「인력 데이터 이전」에서 전환을 확정한 뒤 이용할 수 있습니다.';
const DB_PAGE=1000;   // Supabase 는 한 번에 1,000행까지만 돌려준다 — 나누어 읽는다

// ── ① 값 변환(순수 함수) ───────────────────────────────────────────
// 시트 이름 → 이전 대상 키(S01 …). 이전 대상이 아니면 ''.
function dbSalesKey(sheet){ if(typeof R==='undefined'||typeof SALES_TABS==='undefined') return ''; return Object.keys(SALES_TABS).find(k=>R[k]&&R[k][0]===sheet)||''; }
// DB 값 1칸 → 시트에서 읽던 것과 같은 글자. 빈 값(null)은 빈 글자.
function dbCell(type,v){
  if(v===null||v===undefined) return '';
  if(type==='int') return String(v);
  if(type==='num') return String(Number(v));
  if(type==='date') return String(v).slice(0,10);
  return String(v);
}
// 번호 끝의 숫자(PL-2026-012 → 12). 숫자가 없으면 0.
const dbTailNo=id=>{ const m=String(id||'').match(/(\d+)$/); return m?parseInt(m[1],10):0; };
// 시트의 행 순서를 대신하는 정렬: 등급 단가표는 순서 열(sort), 그 밖은 번호 끝의 숫자(등록 순서) → 번호 글자.
function dbSortRows(key,rows){
  const pk=SALES_TABS[key].pk[0];
  if(key==='S11') return rows.slice().sort((a,b)=>String(a.set_id).localeCompare(String(b.set_id))||(Number(a.sort)||0)-(Number(b.sort)||0)||String(a.grade).localeCompare(String(b.grade)));
  return rows.slice().sort((a,b)=>dbTailNo(a[pk])-dbTailNo(b[pk])||String(a[pk]).localeCompare(String(b[pk])));
}
// DB 행 목록 → 시트와 같은 모양 [[열 이름…],[값…],…]. touch 표는 끝에 updated_at · updated_by 를 붙인다(저장할 때 「읽은 시점」으로 쓴다).
function dbToSheet(key,rows){
  const T=SALES_TABS[key], H=HEADERS[key].concat(T.touch?['updated_at','updated_by']:[]);
  return [H].concat(dbSortRows(key,rows||[]).map(r=>H.map(h=>h==='updated_at'&&T.touch?String(r[h]??''):dbCell(T.types[h]||'text',r[h]))));
}
// 설정 시트(S10)에서 읽은 값 위에 DB 의 계산 설정을 덮는다. calc: {키: 값}(빈 값은 덮지 않는다). 해당 줄이 없으면 끝에 더한다. 받은 배열은 바꾸지 않는다.
function dbOverlayCalc(values,calc){
  if(!values||!values.length||!calc) return values;
  const head=values[0].map(x=>String(x??'').trim()), iC=head.indexOf('category'), iK=head.indexOf('setting_key'), iV=head.indexOf('setting_value');
  if(iK<0||iV<0) return values;
  const out=values.map(r=>r.slice()), cat=typeof S10_HR_SETTING_CAT!=='undefined'?S10_HR_SETTING_CAT:'hr_setting';
  Object.keys(calc).forEach(k=>{
    const v=calc[k]; if(v===undefined||v===null||String(v)==='') return;
    const row=out.find((r,i)=>i>0&&String(r[iK]??'')===k&&(iC<0||String(r[iC]??'')===cat));
    if(row){ while(row.length<=iV) row.push(''); row[iV]=String(v); }
    else{ const n=new Array(head.length).fill(''); if(iC>=0) n[iC]=cat; n[iK]=k; n[iV]=String(v); out.push(n); }
  });
  return out;
}
// ── v4.6.0 인력 자료(순수 함수) ──
// 시트 이름 → 인력 표의 키(S20 …). 인력 표가 아니면 ''.
function dbHrKey(sheet){ if(typeof R==='undefined'||typeof HR_DB==='undefined') return ''; return Object.keys(HR_DB).find(k=>R[k]&&R[k][0]===sheet)||''; }
// DB 값 1칸 → 시트에서 읽던 것과 같은 글자. 빈 값(null)은 빈 글자. type: hrDbType 의 형식.
function dbHrCell(type,v){
  if(v===null||v===undefined) return '';
  if(type==='int') return String(v);
  if(type==='num') return String(Number(v));
  if(type==='date') return String(v).slice(0,10);
  return String(v);
}
// DB 행 목록 → 화면이 쓰는 행(열 이름 = 시트의 열, 값은 글자). 순서는 번호 끝의 숫자(등록 순서) → 번호 글자 — 시트의 행 순서를 대신한다.
function dbHrRows(key,rows){
  const cols=HR_COLS[key], pk=cols[0].name;
  return (rows||[]).map(r=>{ const o={}; cols.forEach(c=>{ o[c.name]=dbHrCell(hrDbType(c.type),r[c.name]); }); return o; })
    .sort((a,b)=>dbTailNo(a[pk])-dbTailNo(b[pk])||String(a[pk]).localeCompare(String(b[pk])));
}
// 인력 코드(hr_code) · 인력 설정값(hr.*) · 계산 설정을 설정 시트(S10)의 줄과 같은 모양으로 만든다 — 인력 화면은 설정 시트를 읽지 않는다(직원 계정은 시트를 읽지 못한다).
function dbS10Hr(codes,hr,calc){
  const cat=typeof S10_HR_SETTING_CAT!=='undefined'?S10_HR_SETTING_CAT:'hr_setting', out=[];
  (codes||[]).slice().sort((a,b)=>(Number(a.sort)||0)-(Number(b.sort)||0)||String(a.code_id).localeCompare(String(b.code_id))).forEach(c=>{
    out.push({setting_key:String(c.setting_key??''),setting_value:String(c.setting_value??''),description:String(c.description??''),category:String(c.category??''),updated_at:String(c.updated_at??''),code_id:String(c.code_id??''),is_active:String(c.is_active??'Y')}); });
  const add=(k,v)=>{ if(v===undefined||v===null||String(v)==='') return; out.push({setting_key:k,setting_value:String(v),description:'',category:cat,updated_at:'',code_id:'',is_active:''}); };
  Object.keys(hr||{}).forEach(k=>add(k,hr[k])); Object.keys(calc||{}).forEach(k=>add(k,calc[k]));
  return out;
}
// 설정 시트(S10)에서 읽은 값 위에 DB 의 인력 코드와 인력 설정값을 덮는다(설정 화면 등 시트를 읽는 관리자 화면용). 받은 배열은 바꾸지 않는다.
// 인력 코드 4종의 줄은 DB 의 내용으로 바꾸고(시트에 남은 줄은 쓰지 않는다), 인력 설정값은 해당 줄의 값을 덮는다.
function dbOverlayHr(values,codes,hr){
  if(!values||!values.length) return values;
  const head=values[0].map(x=>String(x??'').trim()), iC=head.indexOf('category'); if(iC<0) return values;
  const cats=typeof HR_CODE_DB!=='undefined'?HR_CODE_DB.cats:[];
  const out=[values[0].slice()].concat(values.slice(1).filter(r=>!cats.includes(String(r[iC]??'').trim())).map(r=>r.slice()));
  dbS10Hr(codes,null,null).forEach(o=>{ out.push(head.map(h=>o[h]===undefined?'':o[h])); });
  return dbOverlayCalc(out,hr||{});
}
// DB 가 돌려준 오류 → {kind, msg}. kind: perm 권한 없음 / conflict 다른 사용자가 먼저 저장 / net 통신 오류 / etc 그 밖.
function dbErrInfo(err){
  const code=String((err&&err.code)||''), msg=String((err&&err.message)||err||'');
  if(code==='PT403'||code==='42501'||/permission denied|row-level security|수정 권한이 없습니다|보기 권한이 없습니다|관리자만/.test(msg)) return {kind:'perm',msg};
  if(code==='PT404') return {kind:'gone',msg};
  if(code==='PT423') return {kind:'closed',msg};   // v4.9.0 마감된 달(db/012 close_guard) — 사유 문구를 그대로 보인다
  if(code==='PT409'||/다른 사용자가 먼저 (저장|수정)/.test(msg)) return {kind:'conflict',msg};
  if(!code&&/Failed to fetch|NetworkError|Load failed|network|timeout|fetch/i.test(msg)) return {kind:'net',msg};
  return {kind:'etc',msg};
}
const DB_ERR_LABEL={perm:'권한 없음',conflict:'동시 수정',gone:'대상 없음',net:'통신 오류',etc:'저장하지 못했습니다'};
function dbErrText(e){ const i=e&&e.kind?e:dbErrInfo(e); return i.kind==='closed'?i.msg:i.kind==='net'?'통신 오류 — 인터넷 연결을 확인한 뒤 다시 저장해 주세요. ('+i.msg+')':i.kind==='etc'?'저장하지 못했습니다. 사유: '+i.msg:DB_ERR_LABEL[i.kind]+' — '+i.msg; }
// 포기 · 실주 전환 때 지울 청구 일정: 그 사업기회의 프로젝트에 속한 미발행 매출 · 미수취 매입만. 발행 · 수취 · 입금 · 지급 완료 건은 남긴다.
function dbCleanupPlan(plId,prjs,revs,costs){
  const set=new Set((prjs||[]).filter(p=>p.pipeline_id===plId).map(p=>p.project_id));
  const delR=(revs||[]).filter(r=>r.revenue_id&&set.has(r.project_id)&&!r.invoice_date&&r.is_received!=='Y'&&!r.matched_txn_id);   // v4.8.0: 대사 연결된 건도 남긴다(DB 의 삭제 거절 기준과 같다)
  const delC=(costs||[]).filter(c=>c.cost_id&&set.has(c.project_id)&&!c.invoice_date&&!c.pay_actual_date&&!c.matched_txn_id);
  return {projects:[...set],delR,delC};
}

// ── ② 전환 상태와 계산 설정 ─────────────────────────────────────────
const DBS={p:null};
// {source:'sheet'|'db', calc:{키: 값}, hrSource:'sheet'|'db', hr:{키: 값}}. 화면 하나에서 한 번만 읽는다(force 면 다시 읽는다).
// source = 영업 데이터의 전환 상태, hrSource = 인력 데이터의 전환 상태(v4.6.0), hr = 인력 설정값 6종.
function dbState(force){
  if(DBS.p&&!force) return DBS.p;
  DBS.p=(async()=>{
    await authSbReady();
    const HK=typeof HR_SETTING_KEYS!=='undefined'?HR_SETTING_KEYS:[];
    const keys=['sales_source','hr_source','fin_source'].concat(CALC_SETTING_KEYS.map(k=>'calc.'+k),HK.map(k=>'hr.'+k));
    const r=await sb().from('app_setting').select('setting_key,setting_value').in('setting_key',keys);
    if(r.error) throw new Error('전환 상태를 확인하지 못했습니다: '+(r.error.message||r.error));
    const m={}; (r.data||[]).forEach(x=>{ m[x.setting_key]=x.setting_value; });
    if(m.sales_source===undefined) throw new Error('DB 준비가 끝나지 않았습니다. 준비 안내서의 SQL(db/006, db/007)을 실행해 주세요.');
    const calc={}; CALC_SETTING_KEYS.forEach(k=>{ calc[k]=m['calc.'+k]??''; });
    const hr={}; HK.forEach(k=>{ hr[k]=m['hr.'+k]??''; });
    return {source:m.sales_source==='db'?'db':'sheet',calc,hrSource:m.hr_source==='db'?'db':'sheet',hr,finSource:m.fin_source==='db'?'db':'sheet'};   // v4.8.0 finSource = 자금 데이터의 전환 상태
  })();
  DBS.p.catch(()=>{ DBS.p=null; });   // 실패한 조회는 보관하지 않는다(다음 호출에서 다시 시도)
  return DBS.p;
}
// 계산 설정을 설정 시트(S10)와 같은 모양의 줄 목록으로 — calcApplySettings · poInsParams 가 그대로 받는다(직원 계정은 시트를 읽지 못한다).
async function dbCalcRows(){
  const st=await dbState(); const cat=typeof S10_HR_SETTING_CAT!=='undefined'?S10_HR_SETTING_CAT:'hr_setting';
  return CALC_SETTING_KEYS.filter(k=>String(st.calc[k]??'')!=='').map(k=>({category:cat,setting_key:k,setting_value:st.calc[k]}));
}
// 계산 설정 저장(관리자, 설정 화면). upd: {키: 값} — 계산 설정이 아닌 키는 건너뛴다. 저장한 개수를 돌려준다.
async function dbCalcSave(upd){
  let n=0;
  for(const k of Object.keys(upd||{})){
    if(!CALC_SETTING_KEYS.includes(k)) continue;
    const r=await sb().from('app_setting').update({setting_value:String(upd[k]??''),updated_at:new Date().toISOString()}).eq('setting_key','calc.'+k).select('setting_key');
    if(r.error) throw new Error(r.error.message||String(r.error));
    if(!r.data||!r.data.length) throw new Error('계산 설정('+k+')을 저장하지 못했습니다. 준비 안내서의 SQL(db/007) 실행을 확인해 주세요.');
    n++;
  }
  if(n) DBS.p=null;
  return n;
}

// 인력 설정값 저장(관리자, 설정 화면 — v4.6.0). upd: {키: 값} — 인력 설정값이 아닌 키는 건너뛴다. 저장한 개수를 돌려준다.
async function dbHrSettingSave(upd){
  let n=0; const HK=typeof HR_SETTING_KEYS!=='undefined'?HR_SETTING_KEYS:[];
  for(const k of Object.keys(upd||{})){
    if(!HK.includes(k)) continue;
    const r=await sb().from('app_setting').update({setting_value:String(upd[k]??''),updated_at:new Date().toISOString()}).eq('setting_key','hr.'+k).select('setting_key');
    if(r.error) throw new Error(r.error.message||String(r.error));
    if(!r.data||!r.data.length) throw new Error('인력 설정값('+k+')을 저장하지 못했습니다. 준비 안내서의 SQL(db/009) 실행을 확인해 주세요.');
    n++;
  }
  if(n) DBS.p=null;
  return n;
}

// ── ③ 조회 관문 ────────────────────────────────────────────────────
// DB 표 전체 읽기. Supabase 는 한 번에 정해진 행 수(기본 1,000행)까지만 돌려주므로 나누어 읽는다.
// 전체 행 수를 함께 받아(count) 그 수만큼 읽을 때까지 이어 읽는다 — 서버의 상한이 1,000행보다 작게 설정되어 있어도 빠지지 않는다. 순서는 기본키(나누어 읽어도 겹치지 않는다).
async function dbAll(key){
  const T=SALES_TABS[key]; let out=[];
  for(let guard=0;guard<200;guard++){
    let q=sb().from(T.table).select('*',{count:'exact'}); T.pk.forEach(h=>{ q=q.order(h); });
    const r=await q.range(out.length,out.length+DB_PAGE-1);
    if(r.error) throw new Error(R[key][0]+' 읽기 오류 — '+(r.error.message||r.error));
    const got=r.data||[]; out=out.concat(got);
    if(!got.length) break;
    if(typeof r.count==='number'){ if(out.length>=r.count) break; }
    else if(got.length<DB_PAGE) break;   // 전체 행 수를 받지 못한 경우: 한 번에 읽는 크기보다 적게 오면 끝으로 본다
  }
  return out;
}
// v4.6.0 인력 표 전체 읽기(DB 가 돌려준 값 그대로). 영업 표와 같은 방식 — 전체 행 수를 받아 그 수만큼 이어 읽는다.
async function dbHrAll(key){
  const T=HR_DB[key], pk=HR_COLS[key][0].name; let out=[], total=null;
  for(let guard=0;guard<200;guard++){
    const r=await sb().from(T.table).select('*',{count:'exact'}).order(pk).range(out.length,out.length+DB_PAGE-1);
    if(r.error) throw new Error(T.name+' 읽기 오류 — '+(r.error.message||r.error));
    const got=r.data||[]; out=out.concat(got); if(typeof r.count==='number') total=r.count;
    if(!got.length) break;
    if(total!==null){ if(out.length>=total) break; }
    else if(got.length<DB_PAGE) break;
  }
  if(total!==null&&out.length<total) throw new Error(T.name+' 자료를 끝까지 읽지 못했습니다('+out.length+' / '+total+').');
  return out;
}
// 인력 코드 전체(표시 순서). 화면 하나에서 60초 동안 보관한다(force 면 다시 읽는다).
const DBH={codes:null,at:0};
async function dbHrCodes(force){
  if(!force&&DBH.codes&&Date.now()-DBH.at<60000) return DBH.codes;
  const r=await sb().from(HR_CODE_DB.table).select('*').order('sort').order('code_id');
  if(r.error) throw new Error(HR_CODE_DB.name+' 읽기 오류 — '+(r.error.message||r.error));
  DBH.codes=r.data||[]; DBH.at=Date.now(); return DBH.codes;
}
// 전환이 확정되지 않은 상태를 화면 위쪽에 적는다(조회를 삼키는 화면에서도 보이도록 한 번만). msg 를 주면 그 문구(인력 데이터).
function dbShowNotCut(msg){ if(msg) return dbShowNotCutMsg(msg,'dbHrNotCut'); return dbShowNotCutMsg(DB_NOT_CUT,'dbNotCut'); }
function dbShowNotCutMsg(text,id){
  if(typeof document==='undefined'||document.getElementById(id)) return;
  const d=document.createElement('div'); d.id=id; d.setAttribute('role','alert');
  d.style.cssText='margin:0 0 12px;padding:12px 14px;border:1px solid #FCA5A5;background:#FEF2F2;color:#B91C1C;border-radius:10px;font-size:13px;line-height:1.5';
  d.textContent=text;
  const host=document.querySelector('main')||document.body; host.insertBefore(d,host.firstChild);
}
// 시트 조회 함수(common.js fetchSheet)가 먼저 부른다. 이전 대상 시트가 아니면 null(시트에서 읽는다). 이전 대상이면 DB 에서 읽은 값을 돌려준다.
async function dbGate(sheet,range){
  const fk=dbFinKey(sheet);
  if(fk){   // v4.8.0: 자금 시트 10개 — DB 에서 읽어 시트와 같은 모양으로. 읽은 내용은 저장할 때 「변경된 행」을 가리는 기준으로 보관한다(DBF.snap).
    const fs=await dbState();
    if(fs.finSource!=='db'){ dbShowNotCutMsg(DB_FIN_NOT_CUT,'dbFinNotCut'); throw new Error(DB_FIN_NOT_CUT); }
    const rows=await dbFinAll(fk); dbFinRemember(fk,rows);
    return {values:dbRangeCols(dbFinToSheet(fk,rows),range)};   // 일부 열만 읽는 조회(예: 대시보드의 통장 거래 일시 열 'B1:B2000')는 그 열만 돌려준다
  }
  if(sheet===DB_S08_SHEET()){ const fs=await dbState(); if(fs.finSource==='db') return {values:[]}; }   // 월 실적(S08)은 이전하지 않았다 — 조회하는 화면이 없다(설계서 phase4 §2.2 F6)
  if(typeof R!=='undefined'&&R.S10&&sheet===R.S10[0]){   // 설정 시트: 자금 전환 뒤에는 전부 DB 에서 만든다(자금 코드 · 설정값 + 인력 코드 · 인력 설정값 + 계산 설정). 구글 시트를 읽지 않는다.
    const fs=await dbState();
    if(fs.finSource==='db'){
      const set=await dbFinAll('SET'); dbFinRemember('SET',set);
      let out=dbFinSetToSheet(set);
      if(fs.hrSource==='db') out=dbOverlayHr(out,await dbHrCodes(),fs.hr);
      if(fs.source==='db') out=dbOverlayCalc(out,fs.calc);
      return {values:out};
    }
    // 전환 전에 자금 화면 · 대시보드를 열었으면 구글 로그인을 요청하지 않고 사유를 바로 알린다(이 버전의 자금 화면은 DB 만 이용한다)
    if(typeof DB_FIN_RO!=='undefined'&&DB_FIN_RO.fns[dbFinRoPage()]){ dbShowNotCutMsg(DB_FIN_NOT_CUT,'dbFinNotCut'); throw new Error(DB_FIN_NOT_CUT); }
  }
  const hk=dbHrKey(sheet);
  if(hk){   // v4.6.0: 인력 시트 18개 — 전환 뒤에는 DB 에서 읽어 시트와 같은 모양으로(코드 열은 코드 번호 그대로). 설정 화면의 데이터 점검 · 코드 사용 건수가 이 길로 읽는다.
    const hs=await dbState();
    if(hs.hrSource!=='db'){ dbShowNotCut(DB_HR_NOT_CUT); throw new Error(DB_HR_NOT_CUT); }
    const rows=dbHrRows(hk,await dbHrAll(hk));
    return {values:[HEADERS[hk].slice()].concat(rows.map(o=>HEADERS[hk].map(h=>o[h])))};
  }
  const key=dbSalesKey(sheet); if(!key) return null;
  const st=await dbState();
  if(st.source!=='db'){ dbShowNotCut(); throw new Error(DB_NOT_CUT); }
  return {values:dbToSheet(key,await dbAll(key))};
}
// 조회 범위('B1:B2000' · 'A1:K300')의 열 구간만 남긴다. A 열부터 읽는 범위는 그대로 둔다(끝 열은 자르지 않는다 — 시트에 나중에 더한 열을 읽기 범위가 따라오지 못한 경우가 있어도 화면은 열 이름으로 찾는다).
function dbRangeCols(values,range){
  const m=String(range||'').match(/^([A-Z]+)\d*(?::([A-Z]+)\d*)?$/); if(!m) return values;
  const no=s=>{ let n=0; for(const ch of s) n=n*26+(ch.charCodeAt(0)-64); return n; }, a=no(m[1]); if(a<=1) return values;
  const b=m[2]?no(m[2]):a; return (values||[]).map(r=>r.slice(a-1,b));
}
// 설정 시트(S10)를 읽은 뒤에 부른다: 전환 뒤에는 계산 설정을 DB 값으로 덮는다(원본은 DB 한 곳).
async function dbAfterRead(sheet,values){
  if(typeof R==='undefined'||!R.S10||sheet!==R.S10[0]) return values;
  const st=await dbState();
  let out=st.source==='db'?dbOverlayCalc(values,st.calc):values;
  if(st.hrSource==='db') out=dbOverlayHr(out,await dbHrCodes(),st.hr);   // v4.6.0: 인력 코드 · 인력 설정값의 원본은 DB
  return out;
}
// 이전 대상 시트에 대한 시트 기록을 막는다(전환에서 빠진 저장 코드는 시트에 쓰지 않고 오류로 드러난다). 막았으면 사유, 아니면 ''.
function dbWriteBlock(sheetOrUrl){
  if(typeof R==='undefined'||typeof SALES_TABS==='undefined') return '';
  const s=decodeURIComponent(String(sheetOrUrl||''));
  const k=Object.keys(SALES_TABS).find(x=>R[x]&&s.includes(R[x][0]))||(typeof HR_DB!=='undefined'?Object.keys(HR_DB).find(x=>R[x]&&s.includes(R[x][0])):'');   // v4.6.0: 인력 시트 18개 포함
  return k?R[k][0]+' 은 DB 로 이전된 자료여서 시트에 기록하지 않습니다. 화면 오류이므로 관리자에게 알려 주세요.':'';
}

// ── ④ 저장 ─────────────────────────────────────────────────────────
// DB 함수 호출. 거절되면 {kind, msg}가 붙은 오류를 던진다(dbErrText 로 화면에 적는다).
async function dbRpc(name,args){
  let r;
  try{ r=await sb().rpc(name,args); }catch(e){ const x=new Error(e.message||String(e)); x.kind='net'; x.msg=x.message; throw x; }
  if(r.error){ const i=dbErrInfo(r.error); const x=new Error(i.msg); x.kind=i.kind; x.msg=i.msg; throw x; }
  return r.data;
}
// 변경 이력 추가(번호는 DB 가 발급). entries: [{pl, target, old, newv, reason, source}]
async function dbAddHistory(entries){ if(!entries||!entries.length) return 0; return dbRpc('sales_add_history',{p_hist:entries.map(e=>({pl:e.pl,target:e.target,old:String(e.old??''),newv:String(e.newv??''),reason:e.reason||'',source:e.source||''}))}); }
// 화면이 읽은 행에서 DB 로 보낼 값만 고른다(열 이름 줄의 열만 — updated_at · updated_by 는 DB 가 적는다).
// 금액 열(정수)은 원 단위로 반올림한다 — DB 의 금액 열은 정수만 받는다(소수는 수량 × 단가 계산에서만 생긴다).
function dbRowFor(key,o){
  const T=SALES_TABS[key], out={};
  HEADERS[key].forEach(h=>{
    let v=o[h]===undefined||o[h]===null?'':o[h];
    if(T.types[h]==='int'&&v!==''){ const n=Number(String(v).replace(/,/g,'')); if(Number.isFinite(n)) v=Math.round(n); }
    out[h]=String(v);
  });
  return out;
}

// ── ⑤ 포기 · 실주의 청구 일정 정리(관리자 — 청구 일정은 아직 구글 시트에 있다) ──
// 미발행 매출 · 미수취 매입만 지운다. ask: 확인 창을 띄울지. 반환: {ok, delR, delC, skipped} — skipped: 지울 일정이 없거나 사용자가 취소.
async function dbCleanupSchedules(plId,status,ask){
  // 프로젝트(DB)를 먼저 본다 — 연결된 프로젝트가 없으면 청구 일정도 없으므로 구글 시트를 읽지 않는다(구글 연결 창도 뜨지 않는다)
  const prjs=toObj(await fetchSheet(...R.S03)).filter(p=>p.pipeline_id===plId);
  if(!prjs.length) return {ok:true,delR:0,delC:0,skipped:'none'};
  const [rvR,csR]=await Promise.all([fetchSheet(...R.S04),fetchSheet(...R.S05)]);
  const rv=toObj(rvR).filter(r=>r.revenue_id), cs=toObj(csR).filter(c=>c.cost_id);
  const plan=dbCleanupPlan(plId,prjs,rv,cs);
  if(!plan.delR.length&&!plan.delC.length) return {ok:true,delR:0,delC:0,skipped:'none'};
  if(ask!==false&&!confirm(`${status} 전환: 계획 스케줄을 삭제합니다.\n· 미발행 매출 ${plan.delR.length}건 / 미수취 매입 ${plan.delC.length}건\n(발행·수취·입금·지급 완료 건은 보존됩니다)`)) return {ok:true,delR:0,delC:0,skipped:'cancel',planR:plan.delR.length,planC:plan.delC.length};
  const dR=new Set(plan.delR.map(r=>r.revenue_id)), dC=new Set(plan.delC.map(c=>c.cost_id)), HR=HEADERS.S04, HC=HEADERS.S05;
  // v4.8.0: 매출 · 매입을 한 번에 기록한다(둘 다 성공하거나 둘 다 취소 — 설계서 phase4 §5.2)
  const ok=await dbFinBatch(async()=>(await clearAndWrite(...W.S04,[HR,...rowsFor(HR,rv.filter(r=>!dR.has(r.revenue_id)))]))&&(await clearAndWrite(...W.S05,[HC,...rowsFor(HC,cs.filter(c=>!dC.has(c.cost_id)))])));
  if(!ok) return {ok:false,delR:0,delC:0,msg:'청구 일정을 정리하지 못했습니다. 화면 위쪽의 사유를 확인해 주세요.'};
  // 이력은 프로젝트 변경과 같은 함수로 남긴다 — 자금 담당(영업 수정 권한 없음)이 실행해도 기록된다(db/011)
  try{ await dbRpc('sales_change_apply',{p_pipeline_id:plId,p_estimates:null,p_pipeline:null,p_project:null,p_hist:[{pl:plId,target:'청구 스케줄',old:`매출 ${plan.delR.length}·매입 ${plan.delC.length}건`,newv:'삭제',reason:status+' 전환 자동 정리',source:'pipeline'}]}); }catch(e){}
  return {ok:true,delR:plan.delR.length,delC:plan.delC.length};
}

if(typeof module!=='undefined'&&module.exports) module.exports={dbHrKey,dbHrCell,dbHrRows,dbS10Hr,dbOverlayHr,dbSalesKey,dbCell,dbTailNo,dbSortRows,dbToSheet,dbOverlayCalc,dbErrInfo,dbErrText,dbCleanupPlan,dbRowFor,dbWriteBlock};

// ═══ v4.8.0 자금 데이터(Phase 4 설계서 phase4-fin-db-migration-design v0.1 §5, 4-B) ═══════════════════════
// 조회: 자금 시트 10개와 설정 시트를 DB 에서 읽어 시트와 같은 모양으로 돌려준다(dbGate). 화면의 조회 코드는 바꾸지 않는다.
// 저장: 화면은 종전처럼 「시트 전체」를 넘긴다(clearAndWrite). 여기서 읽은 내용과 비교해 추가 · 수정 · 삭제된 행만 DB 함수(fin_tx) 한 번으로 기록한다
//       — 전부 성공 또는 전부 취소. 수정 · 삭제하려는 행을 다른 사용자가 먼저 바꿨으면 DB 가 거절한다(PT409).
const DB_FIN_NOT_CUT='자금 데이터 전환이 확정되지 않았습니다. 관리자가 설정 → 「자금 데이터 이전」에서 전환을 확정해야 합니다.';
const DB_FIN_NOCHECK=['S02','S09'];   // 계산 결과를 통째로 다시 적는 표(추정 자금수지 · 정합도) — 동시 수정 판정 없이 마지막 계산으로 맞춘다(설계서 §2.2 F7)
const DBF={snap:{},batch:null,stale:false};
function DB_S08_SHEET(){ return typeof R!=='undefined'&&R.S08?R.S08[0]:'\u0000'; }
// 시트 이름 → 자금 표의 키(S04 …). 설정 시트는 'SET'. 자금 표가 아니면 ''.
function dbFinKey(sheet){ if(typeof R==='undefined'||typeof FIN_DB==='undefined') return ''; return Object.keys(FIN_DB).find(k=>R[k]&&R[k][0]===sheet)||''; }
function dbFinTable(key){ return key==='SET'?FIN_SET_DB.table:FIN_DB[key].table; }
function dbFinPk(key){ return key==='SET'?'sid':FIN_DB[key].pk; }
function dbFinCols(key){ return key==='SET'?FIN_SET_DB.cols:HEADERS[key]; }
function dbFinType(key,col){ if(key==='SET') return col==='sort'?'int':'text'; return FIN_DB[key].types[col]||'text'; }
function dbFinName(key){ return key==='SET'?FIN_SET_DB.name:FIN_DB[key].name; }
// 비교 · 저장에 쓰는 값: 빈 값은 null, 정수 · 숫자는 숫자(쉼표 제거, 정수는 소수점 아래를 버린다 — 화면의 num() 과 같다), 날짜는 앞 10자, 그 밖은 글자 그대로.
function dbFinCanon(type,v){
  if(v===null||v===undefined) return null; const s=String(v); if(s.trim()==='') return null;
  if(type==='int'||type==='num'){ const n=Number(s.replace(/,/g,'').trim()); if(!Number.isFinite(n)) return s; return type==='int'?Math.trunc(n):n; }
  if(type==='date'){ const t=s.trim(); return /^\d{4}-\d{2}-\d{2}/.test(t)?t.slice(0,10):t; }
  return s;
}
const dbFinEq=(a,b)=>a===b||(a!==null&&b!==null&&typeof a==='number'&&typeof b==='number'&&a===b);
// 시트의 행 순서를 대신하는 정렬: 통장 거래는 일시 → 번호, 그 밖은 번호(숫자는 크기대로).
function dbFinSort(key,rows){
  const pk=dbFinPk(key), nat=(a,b)=>String(a[pk]).localeCompare(String(b[pk]),'en',{numeric:true});
  if(key==='SET') return rows.slice().sort((a,b)=>(Number(a.sort)||0)-(Number(b.sort)||0)||nat(a,b));
  if(key==='S08_DETAIL') return rows.slice().sort((a,b)=>String(a.txn_date??'').localeCompare(String(b.txn_date??''))||String(a.txn_id).localeCompare(String(b.txn_id)));
  return rows.slice().sort(nat);
}
function dbFinCell(type,v){ if(v===null||v===undefined) return ''; if(type==='num') return String(Number(v)); if(type==='date') return String(v).slice(0,10); return String(v); }
// DB 행 목록 → 시트와 같은 모양 [[열 이름…],[값…],…]
function dbFinToSheet(key,rows){ const H=HEADERS[key]; return [H.slice()].concat(dbFinSort(key,rows||[]).map(r=>H.map(h=>dbFinCell(dbFinType(key,h),r[h])))); }
// 자금 코드 · 설정값(fin_setting) → 설정 시트(S10)와 같은 모양. 순서는 sort.
function dbFinSetToSheet(rows){ const H=HEADERS.S10; return [H.slice()].concat(dbFinSort('SET',rows||[]).map(r=>H.map(h=>r[h]===null||r[h]===undefined?'':String(r[h])))); }
// 설정 시트의 한 줄이 fin_setting 에 속하는가 — 인력 코드 4종 · 계산 설정 · 인력 설정값은 다른 표가 원본이다(설계서 §4.4, 이전 도구 fmSetMoved 와 같은 기준).
function dbFinSetMoved(cat,key){
  cat=String(cat??'').trim(); key=String(key??'').trim();
  if(typeof HR_CODE_DB!=='undefined'&&HR_CODE_DB.cats.includes(cat)) return true;
  const hc=typeof S10_HR_SETTING_CAT!=='undefined'?S10_HR_SETTING_CAT:'hr_setting';
  if(cat===hc&&((typeof CALC_SETTING_KEYS!=='undefined'&&CALC_SETTING_KEYS.includes(key))||(typeof HR_SETTING_KEYS!=='undefined'&&HR_SETTING_KEYS.includes(key)))) return true;
  return false;
}
async function dbFinAll(key){
  const tbl=dbFinTable(key), pk=dbFinPk(key), name=dbFinName(key); let out=[], total=null;
  for(let guard=0;guard<200;guard++){
    const r=await sb().from(tbl).select('*',{count:'exact'}).order(pk).range(out.length,out.length+DB_PAGE-1);
    if(r.error) throw new Error(name+' 읽기 오류 — '+(r.error.message||r.error));
    const got=r.data||[]; out=out.concat(got); if(typeof r.count==='number') total=r.count;
    if(!got.length) break;
    if(total!==null){ if(out.length>=total) break; }
    else if(got.length<DB_PAGE) break;
  }
  if(total!==null&&out.length<total) throw new Error(name+' 자료를 끝까지 읽지 못했습니다('+out.length+' / '+total+').');
  return out;
}
// 읽은 내용을 보관한다: {번호 → {c:{열: 비교 값}, t: 최종 변경 일시}}
function dbFinRemember(key,rows){
  const pk=dbFinPk(key), cols=dbFinCols(key), m=new Map();
  (rows||[]).forEach(r=>{ const c={}; cols.forEach(h=>{ c[h]=dbFinCanon(dbFinType(key,h),r[h]); }); m.set(String(r[pk]),{c,t:r.touched_at??null}); });
  DBF.snap[key]=m; return m;
}
// 화면이 넘긴 「시트 전체」(values[0] = 열 이름)와 보관한 내용을 비교해 작업 목록을 만든다(순수 함수). check=false 면 읽은 시점을 붙이지 않는다.
// 반환 {ops, next} — next: 저장이 성공했을 때의 새 보관 내용(최종 변경 일시는 DB 가 돌려준 값으로 채운다).
function dbFinDiff(key,values,snap,check){
  const pk=dbFinPk(key), cols=dbFinCols(key), head=(values[0]||[]).map(x=>String(x??'').trim()), use=head.map(h=>cols.includes(h)?h:null);
  if(!use.includes(pk)) throw new Error(dbFinName(key)+' 저장 내용에 번호 열('+pk+')이 없습니다.');
  const now=new Map();
  for(let i=1;i<values.length;i++){ const r=values[i]||[], o={}; use.forEach((h,j)=>{ if(h) o[h]=dbFinCanon(dbFinType(key,h),r[j]); }); if(o[pk]===null||o[pk]===undefined) continue; o[pk]=String(o[pk]); now.set(o[pk],o); }
  const ops=[];
  now.forEach((o,id)=>{ const old=snap.get(id);
    if(!old){ const row={}; Object.keys(o).forEach(h=>{ if(o[h]!==null) row[h]=o[h]; }); ops.push({t:'a',k:key,row}); return; }
    const ch={}; Object.keys(o).forEach(h=>{ if(h!==pk&&!dbFinEq(old.c[h]??null,o[h])) ch[h]=o[h]; });
    if(Object.keys(ch).length){ const op={t:'u',k:key,id,ch}; if(check) op.base=old.t; ops.push(op); } });
  snap.forEach((old,id)=>{ if(!now.has(id)){ const op={t:'d',k:key,id}; if(check) op.base=old.t; ops.push(op); } });
  return {ops,now};
}
// 설정 시트 전체 → fin_setting 줄 목록(values 모양, 열 = FIN_SET_DB.cols). 인력 코드 · 계산 설정 · 인력 설정값 줄과 항목 키가 빈 줄은 뺀다.
// 순서(sort): 이미 있는 줄은 순서가 앞줄보다 뒤이면 그대로 두고, 새 줄이나 순서가 바뀐 줄만 앞줄 + 1 로 정한다(끝에 한 줄을 더하는 저장이 다른 줄을 건드리지 않게).
function dbFinSetRows(values,snap){
  const head=(values[0]||[]).map(x=>String(x??'').trim()), ix=h=>head.indexOf(h), out=[FIN_SET_DB.cols.slice()], seen=new Set(); let cur=0;
  for(let i=1;i<values.length;i++){
    const r=values[i]||[], get=h=>ix(h)<0?'':String(r[ix(h)]??''), cat=get('category').trim(), key=get('setting_key').trim();
    if(key===''||dbFinSetMoved(cat,key)) continue;
    const sid=cat+'/'+key; if(seen.has(sid)) throw new Error('설정에 같은 분류 · 같은 항목이 두 줄 있습니다: '+sid); seen.add(sid);
    const old=snap.get(sid), os=old?Number(old.c.sort)||0:0, sort=old&&os>cur?os:cur+1; cur=sort;
    out.push([sid,key,get('setting_value'),get('description'),cat,get('updated_at'),get('code_id'),get('is_active'),sort]);
  }
  return out;
}
// 저장 실패 사유를 화면 위쪽에 적는다(호출한 화면은 곧바로 「저장 실패」만 알리므로 사유를 따로 남긴다). 동시 수정이면 「최신 내용 보기」 전까지 저장을 막는다.
function dbFinNotice(text,stale){
  if(typeof document==='undefined') return;
  // 저장은 입력 창(모달) 안에서 누르는 경우가 많다 — 창에 가려지지 않도록 화면 맨 위에 고정해 창보다 앞에 띄운다.
  let d=document.getElementById('dbFinMsg');
  if(!d){ d=document.createElement('div'); d.id='dbFinMsg'; d.setAttribute('role','alert');
    d.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:100000;width:min(720px,calc(100vw - 24px));box-sizing:border-box;padding:12px 14px;border:1px solid #FCA5A5;background:#FEF2F2;color:#B91C1C;border-radius:10px;font-size:13px;line-height:1.5;display:flex;gap:10px;align-items:center;flex-wrap:wrap;box-shadow:0 8px 24px rgba(15,23,42,.18)';
    document.body.appendChild(d); }
  d.textContent=''; const sp=document.createElement('span'); sp.style.cssText='flex:1 1 240px;min-width:0'; sp.textContent=text; d.appendChild(sp);
  const b=document.createElement('button'); b.type='button'; b.id=stale?'dbFinReload':'dbFinMsgClose'; b.textContent=stale?'최신 내용 보기':'닫기';
  b.style.cssText='flex:0 0 auto;padding:6px 12px;border:1px solid #B91C1C;background:#fff;color:#B91C1C;border-radius:8px;font-size:12px;cursor:pointer';
  b.onclick=stale?()=>location.reload():()=>d.remove(); d.appendChild(b);
}
function dbFinFail(e){
  const i=e&&e.kind?e:dbErrInfo(e);
  if(i.kind==='conflict'){ DBF.stale=true; dbFinNotice('다른 사용자가 먼저 수정했습니다. 입력한 값은 저장되지 않았습니다. 「최신 내용 보기」로 화면을 다시 연 뒤 저장해 주세요.',true); }
  else dbFinNotice(dbErrText(i),false);
  console.error('자금 저장 실패',i.kind,i.msg);
}
// 작업 목록을 DB 에 한 번에 기록하고, 성공하면 보관 내용을 새 값으로 바꾼다. parts: [{key, ops, now}]
async function dbFinCommit(parts){
  const ops=[].concat(...parts.map(p=>p.ops)); if(!ops.length) return true;
  // v4.9.0 마감 잠금(js/close.js): 잠긴 달을 건드리는 저장이면 직원에게는 사유를 알리고 멈추고, 관리자에게는 확인을 받는다. 실제 차단은 DB 가 한다.
  if(typeof clGuard==='function'){ let go=true; try{ go=await clGuard(parts); }catch(e){ go=true; } if(!go){ if(typeof toast==='function') toast('저장하지 않았습니다.',true); return false; } }
  let res; try{ res=await dbRpc('fin_tx',{p_ops:ops}); }catch(e){ dbFinFail(e); return false; }
  let i=0;
  parts.forEach(p=>{ const snap=DBF.snap[p.key]||(DBF.snap[p.key]=new Map());
    p.ops.forEach(op=>{ const r=(res||[])[i++]||{}, id=op.t==='a'?String(op.row[dbFinPk(p.key)]):String(op.id);
      if(op.t==='d'){ snap.delete(id); return; }
      const c={}; dbFinCols(p.key).forEach(h=>{ c[h]=null; }); Object.assign(c,op.t==='u'?(snap.get(id)||{c:{}}).c:{},p.now.get(id)||{});
      snap.set(id,{c,t:r.t??null}); }); });
  return true;
}
// 시트 전체 저장(clearAndWrite)이 자금 시트면 여기로 온다. 처리했으면 true/false, 자금 시트가 아니면 null.
async function dbFinSave(sheet,values){
  if(typeof R==='undefined'||typeof FIN_DB==='undefined') return null;
  const isS10=!!R.S10&&sheet===R.S10[0], isS08=!!R.S08&&sheet===R.S08[0], key=isS10?'SET':dbFinKey(sheet);
  if(!key&&!isS08) return null;
  let st; try{ st=await dbState(); }catch(e){ dbFinNotice(e.message||String(e),false); return false; }
  if(st.finSource!=='db'){ if(isS10) return null; dbFinNotice(DB_FIN_NOT_CUT,false); return false; }   // 설정 시트는 전환 전에는 종전대로 시트에 쓴다(설정 화면)
  if(isS08) return true;   // 월 실적은 기록하지 않는다(통장 거래에서 매번 계산한다 — 설계서 §2.2 F6)
  if(DBF.stale){ if(typeof toast==='function') toast('최신 내용을 확인한 뒤 저장할 수 있습니다. 화면 위쪽의 「최신 내용 보기」를 선택해 주세요.',true); return false; }
  try{
    const check=!DB_FIN_NOCHECK.includes(key);
    let snap=DBF.snap[key];
    if(DBF.batch){ const pend=DBF.batch.find(p=>p.key===key); if(pend) throw new Error(dbFinName(key)+' 을 한 번의 저장에서 두 번 기록하려 했습니다.'); }
    if(!snap||!check) snap=dbFinRemember(key,await dbFinAll(key));   // 읽은 적이 없는 표와 계산 결과 표는 지금 내용을 읽어 비교한다
    const part=Object.assign({key},dbFinDiff(key,isS10?dbFinSetRows(values,snap):values,snap,check));
    if(DBF.batch){ DBF.batch.push(part); return true; }
    return await dbFinCommit([part]);
  }catch(e){ dbFinFail(e); return false; }
}
// 여러 시트를 함께 기록하는 저장을 한 번으로 묶는다(설계서 §5.2). fn 안의 clearAndWrite 는 모아 두었다가 fn 이 끝난 뒤 DB 함수 한 번으로 기록한다.
// fn 이 false 를 돌려주거나 오류를 던지면 아무것도 기록하지 않는다. 반환: fn 의 결과(기록에 실패하면 false). 전환 전 · 자금 시트가 아닌 저장에는 영향이 없다.
async function dbFinBatch(fn){
  if(DBF.batch) return fn();
  DBF.batch=[]; let out;
  try{ out=await fn(); }catch(e){ DBF.batch=null; throw e; }
  const parts=DBF.batch; DBF.batch=null;
  if(out===false) return false;
  return (await dbFinCommit(parts))?out:false;
}
// ── 보기 전용 표시(설계서 §5.3) ── 자금 화면 · 대시보드를 「보기」 권한으로 열면 저장 · 등록 · 삭제 버튼과 입력을 끄고 사유를 적는다.
// 여기서 하는 것은 표시이며 실제 차단은 DB 접근 규칙이 한다. 화면이 내용을 다시 그릴 때마다 다시 적용한다.
const DB_FIN_RO_WHY='보기 권한 — 수정은 관리자에게 요청';
const DB_FIN_RO={timer:0,fns:{
  cashflow:['fixDupMatches','fixOrphans','handleFileSelect','kwAutoFix','manualMatch','manualMatchCost','manualMatchFix','quickPick','recalcEstimate','saveReclass','saveUnclassified','sumConfirm'],
  fixed:['bulkDelFx','bulkEditFx','completeFxPay','delFx','editFx','openFxModal','saveFx','unmatchFxPay'],
  payout:['applyInsBulk','delRow','editAmt','editDate','editPaidDate','editStatus','markDuePaid','markPaid','recalcRate','saveSchedule','toggleIns','unpay'],
  vat:['reflectCashflow','saveDecl','savePayment'],
  report:['clearSkips','saveBase','skipAllOverdue','toggleSkip'],
  input:['cancelInvoice','cancelReceipt','markCostInvoiced','markInvoiced','openGenModal','saveGen','saveRevEdit','saveCostEdit','saveFix','unmarkPay','unmarkRecv','dateAskOk','openRevEdit','openCostEdit','editFix'],
  change:['applyChange','resumeChange','addRow'],
  dash:[]}};   // 대시보드의 「자금 후속 처리 대기」는 대시보드 권한이 아니라 자금 묶음의 수정 권한으로 판정한다(결정 D3) — 여기서 끄지 않는다
function dbFinRoPage(){ return (typeof document!=='undefined'&&document.body&&document.body.dataset.page)||''; }
function dbFinRoView(){ const p=dbFinRoPage(); if(!DB_FIN_RO.fns[p]||!DB_FIN_RO.fns[p].length||typeof permLevel!=='function'||(typeof permPending==='function'&&permPending())) return false; return permLevel(p)==='V'; }
function dbFinRoApply(){
  if(typeof document==='undefined'||!dbFinRoView()) return;
  const fns=DB_FIN_RO.fns[dbFinRoPage()], host=document.querySelector('main')||document.body;
  const isEdit=el=>{ if(el.dataset.perm==='view') return false; if(el.dataset.perm==='edit') return true;
    return ['onclick','onchange','oninput'].some(a=>{ const m=(el.getAttribute(a)||'').match(/^\s*(?:return\s+)?([A-Za-z_$][\w$]*)/); return !!m&&fns.includes(m[1]); }); };
  document.querySelectorAll('button,input,select,textarea,a[onclick]').forEach(el=>{
    if(el.dataset.roOff){ if('disabled' in el&&!el.disabled) el.disabled=true; return; }
    if(!isEdit(el)) return;
    el.dataset.roOff='view'; el.title=DB_FIN_RO_WHY;
    if('disabled' in el) el.disabled=true; else{ el.setAttribute('aria-disabled','true'); el.style.pointerEvents='none'; }
    if(el.tagName==='BUTTON'||el.tagName==='A'){ el.style.opacity='.45'; el.style.cursor='not-allowed'; }   // 화면마다 버튼 모양이 달라 꺼진 표시를 직접 준다
    // 표 안의 줄 버튼에는 사유를 되풀이해 적지 않는다(화면 위쪽 안내와 버튼 설명으로 알린다). 그 밖의 버튼은 묶음의 마지막 버튼 옆에 한 번 적는다.
    if(el.tagName==='BUTTON'&&!el.closest('td,th')){ const nx=el.nextElementSibling; if(!(nx&&nx.classList&&nx.classList.contains('perm-why'))){ const w=document.createElement('span'); w.className='perm-why'; w.style.cssText='font-size:11px;color:var(--text3,#94A3B8);margin-left:6px;line-height:1.4'; w.textContent=DB_FIN_RO_WHY; el.insertAdjacentElement('afterend',w); } }
  });
  // 버튼 여러 개가 이어지면 사유는 마지막 버튼 옆의 하나만 남긴다
  document.querySelectorAll('span.perm-why').forEach(w=>{ const nx=w.nextElementSibling; if(nx&&nx.dataset&&nx.dataset.roOff&&nx.tagName==='BUTTON') w.remove(); });
  if(!document.getElementById('dbFinRoBar')){ const d=document.createElement('div'); d.id='dbFinRoBar';
    d.style.cssText='margin:0 0 12px;padding:10px 14px;border:1px solid #CBD5E1;background:#F8FAFC;color:#475569;border-radius:10px;font-size:13px;line-height:1.5';
    d.textContent='보기 권한으로 열었습니다. 조회와 출력만 할 수 있으며 저장 · 등록 · 삭제는 할 수 없습니다. 수정이 필요하면 관리자에게 요청해 주세요.'; host.insertBefore(d,host.firstChild); }
}
function dbFinRoSchedule(){ if(DB_FIN_RO.timer) return; DB_FIN_RO.timer=setTimeout(()=>{ DB_FIN_RO.timer=0; dbFinRoApply(); },30); }
if(typeof window!=='undefined'&&typeof MutationObserver!=='undefined'){
  window.addEventListener('load',()=>{
    if(!DB_FIN_RO.fns[dbFinRoPage()]) return;
    new MutationObserver(dbFinRoSchedule).observe(document.body,{childList:true,subtree:true});
    dbFinRoApply(); setTimeout(dbFinRoApply,1500);   // 권한 정보를 늦게 읽는 경우를 위해 한 번 더
  });
}
if(typeof module!=='undefined'&&module.exports) module.exports=Object.assign(module.exports||{},{dbFinCanon,dbFinDiff,dbFinSetRows,dbFinSetMoved,dbFinSort,dbFinToSheet,dbFinSetToSheet,dbFinRemember,DBF});
