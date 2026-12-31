// HFC common.js v5.0.0 — 조회 · 저장 관문과 공통 유틸 단일 정의(SSOT)
// v5.0.0(Phase 5, 설계서 phase5-google-login-removal-design v0.1 §4.2): 화면은 구글 시트에 접속하지 않는다.
// 조회 · 저장은 DB 관문(js/db.js dbGate · dbFinSave)이 처리한다. 관문이 처리하지 않는 이름이 들어오면 오류로 드러낸다(조용히 빈 값을 주지 않는다).
// 시트 원본 조회(fetchSheetRaw) · 탭 생성(ensureSheet) · 저장 안전장치(writeGuard) · 구글 로그인 식별 값은 삭제했다.
const ARCHIVE_SHEET_URL='https://docs.google.com/spreadsheets/d/1PZs1mEbqoWUlgbx7FgvCoTHoDjzJTv6JNDoX6-yVg5Q/edit';   // 보관용 구글 시트(설정 화면의 링크 전용 — 화면이 읽지 않는다)
function kstToday(){ return new Date(Date.now()+9*3600*1000).toISOString().slice(0,10); }
function kstNow16(){ return new Date(Date.now()+9*3600*1000).toISOString().slice(0,16).replace('T',' '); }
const NO_DB_SRC=sheet=>sheet+' 은 DB 에 없는 자료입니다. 화면 오류이므로 관리자에게 알려 주세요.';
async function fetchSheet(sheet,range){
  if(typeof dbGate==='function'){ const g=await dbGate(sheet,range); if(g) return g.values; }
  throw new Error(NO_DB_SRC(sheet));
}
// 없을 수도 있는 자료의 조회 — DB 관문이 처리하지 않는 이름이면 null(종전의 「탭 없음」과 같은 뜻). 그 밖의 오류는 그대로 올린다.
async function fetchSheetSafe(sheet,range){
  if(typeof dbGate==='function'){ const g=await dbGate(sheet,range); if(g) return g.values; }
  return null;
}
async function clearAndWrite(sheet,range,rows){
  // 자금 자료와 설정은 읽은 내용과 비교해 변경된 행만 DB 에 기록한다(js/db.js dbFinSave). 영업 · 인력 자료는 각자의 저장 함수를 쓴다.
  if(typeof dbFinSave==='function'){ const f=await dbFinSave(sheet,rows); if(f!==null) return f; }
  const b=(typeof dbWriteBlock==='function'&&dbWriteBlock(sheet))||NO_DB_SRC(sheet);
  console.error(b); try{ alert(b); }catch(_){ if(typeof toast==='function') toast(b,true); }
  return false;
}
// v2.9.9: 객체 배열 → 시트 행 배열 변환의 단일 관문(설계서 결정1·4). 기존 각 화면의
// `list.map(r=>H.map(h=>r[h]??''))` 패턴을 대체 — 숫자 컬럼은 항상 콤마 없는 순수 숫자로,
// ZERO_DEFAULT_COLS는 공백일 때 0으로 채워 저장한다(그 외 숫자 컬럼은 공백을 그대로 보존 — mm·qty처럼
// "값 없음"과 "0"이 다른 의미를 갖는 컬럼을 억지로 0으로 만들지 않기 위함). 화면에 콤마 텍스트로
// 남아있던 기존 값도 다음 저장 시 이 관문을 지나며 자동으로 정규화된다(별도 마이그레이션 스크립트 불필요).
function rowsFor(H,list){
  return list.map(r=>H.map(h=>{
    let v=r[h];
    if(NUMERIC_COLS.has(h)){
      if(v===undefined||v===null||v===''){ return ZERO_DEFAULT_COLS.has(h)?0:''; }
      return (typeof DECIMAL_COLS!=='undefined'&&DECIMAL_COLS.has(h))?numF(v):num(v); // v2.9.73: 소수 한 자리 컬럼(경력 연수)은 정수로 자르지 않는다
    }
    return v??'';
  }));
}
// v2.9.9: 데이터 타입 표준화 설계서 Step2·3 적용.
// 타입 메타(NUMERIC_COLS·ZERO_DEFAULT_COLS)는 js/schema.js에 SSOT로 이전(전 시트 공통 컬럼명 기준).
// 원인 요약: 구글시트를 사용자가 직접 편집하며 콤마 포함 텍스트("13,200,000")로 저장하면,
// 코드 전역의 parseInt(obj.field) 호출이 콤마에서 끊겨 자릿수가 크게 줄어든다(예: 13,200,000→13).
// 화면 입력은 항상 un()/uncomma()로 안전하지만, 시트 원본이 이미 콤마 포함이면 그 방어를 우회한다.
// 방어 2단계: ①toObj()가 읽기 즉시 알려진 숫자 컬럼의 콤마를 제거 ②계산부는 parseInt 대신 num()을 써서
// toObj가 못 잡은 컬럼(스키마 미등재·오탈자 등)도 최종 계산 직전에 한 번 더 방어(설계서 결정3: 전체 적용, 화면별 순차 교체).
function toObj(rows){ if(!rows||!rows.length) return []; const h=rows[0];
  return rows.slice(1).map(r=>Object.fromEntries(h.map((k,i)=>{
    let v=r[i]??'';
    if(NUMERIC_COLS.has(k)&&typeof v==='string'&&v.includes(',')) v=v.replace(/,/g,'');
    return [k,v];
  })));
}
// num(): parseInt(obj.field) 전면 교체용 안전 헬퍼 — 콤마·공백을 제거한 뒤 정수로 파싱, 실패 시 0.
function num(v){ return parseInt(String(v??'').replace(/,/g,'').trim())||0; }
// numF(): 소수(예: mm 공수)가 필요한 곳의 안전 헬퍼 — parseFloat(obj.field) 대체.
function numF(v){ return parseFloat(String(v??'').replace(/,/g,'').trim())||0; }
const toObjects=toObj;
function dedupe(list,key){ const m=new Map(); (list||[]).forEach(r=>{ if(r&&r[key]) m.set(r[key],r); }); return [...m.values()]; }
function toast(msg,err=false){ const t=document.getElementById('toast'); if(!t) return; t.textContent=msg; t.style.background=err?'#DC2626':'#1A202C'; t.classList.add('show'); setTimeout(()=>t.classList.remove('show'),3000); }
function comma(n){ return (parseInt(String(n).replace(/,/g,''))||0).toLocaleString(); }
// v3.6.2(#18): 변경 이력 값 표시 — 숫자만 천 단위 쉼표, 상태·날짜 같은 문자열은 그대로
function histVal(v){ const s=String(v??'').trim(); return /^-?[\d,]+$/.test(s)&&s!==''?comma(s):s; }
function wonFull(n){ return comma(n)+'원'; }
function fc(el){ el.value=comma(el.value); }
function un(v){ return parseInt(String(v).replace(/,/g,''))||0; }
