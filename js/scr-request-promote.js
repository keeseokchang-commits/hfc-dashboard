// HFC scr-request-promote.js v5.7.0 — STF-SCR-02 의뢰 상세: 사업기회 승격 · 견적에 반영 (개발 단계 ④-2, 사용자 승인 2026-10-21)
// 근거: 통합 설계서 v0.9 §3.3 불변식·§기존 시스템 연결(S01), §5.4 마진·재무 연결(S12).
// 쓰는 곳: S32.pipeline_id(수정, CMN-01) · 사업기회(새 행 추가) · 견적(새 행 추가). 기존 사업기회·견적 행은 바꾸지 않는다.
// v4.4.0(Phase 2 설계서 §5.2): 사업기회·견적은 DB 에 기록한다(번호는 DB 발급).
// v4.6.0(Phase 3 설계서 결정 D3): 인사 역할 직원도 승격할 수 있다 — 승격 전용 DB 함수(hr_promote_list · hr_promote · hr_promote_est_info · hr_promote_estimate)만 쓴다.
//   이 함수들은 정해진 동작(사업기회 1건 등록 또는 연결 + 의뢰에 번호 기록, 인건비 견적 행 추가)만 하고, 사업기회 등록과 의뢰 연결을 한 번에 저장한다(한쪽만 저장되지 않는다).
//   영업 표(사업기회 · 견적 · 단가표)를 직접 읽거나 쓰지 않는다 — 인사 역할은 영업 자료 권한이 없다.
// 정한 것(2026-10-21 승인한 기본값):
//   · 승격은 인터뷰 이후(인터뷰·선정·계약) 사용자가 누르는 한 번의 동작. 이미 연결된 의뢰는 다시 만들지 않는다.
//   · 새 사업기회: 계약금액 비움 · 상태 '기회' · 유형 '인력공급' · 확도 비움(0%로 집계되어 예상 매출에 섞이지 않음) · 이름=고객명(알면) 또는 별칭(고칠 수 있음).
//   · 기존 사업기회에 연결도 고를 수 있다(유사한 것을 위에 표시). 이미 다른 의뢰에 연결된 사업기회는 고를 수 없다.
//   · 견적 반영: 선정·계약 단계 후보만, 새 행만 추가(같은 사업기회에 같은 이름의 인건비 행이 있으면 건너뜀). 기존 견적 행은 건드리지 않는다.
//     단가 = 후보 단가, 없으면 요청 라인 단가. 두 단가 중 하나라도 없으면 건너뜀. 기간 = 의뢰 투입 시기 + 개월 수. 지급 형태는 세금계산서형(기본).
// v5.2.0(활용·개선 설계안 v0.1 §4.4 · §4.5): ① 새 사업기회의 통로 회사는 요청자로 자동 입력한다(DB 함수가 기록). 계약 창구는 정해진 뒤 입력하도록 비워 두고, 업종을 함께 기록한다.
//   ② 기존 사업기회에 연결은 인터뷰 전에도 할 수 있다(새로 만들기는 종전대로 인터뷰부터). 연결할 때 사업기회의 통로 회사가 비어 있으면 요청자로 채운다.
// 의존: scr-request-detail.js(REQ·D·LINES·DER), scr-request-cands.js(PV·PV_DATA·pName), calc.js, cmn-sheet.js, hr-ui.js
const PRM={opps:[],mode:'new',busy:false,indCode:{}};
const prmQ=id=>document.getElementById(id);
const PRM_STAGES=['인터뷰','선정','계약'];
const prmEsc=s=>hrEsc(String(s??''));
const prmWon=v=>{ const n=parseFloat(String(v??'').replace(/,/g,'')); return isNaN(n)?0:n; };
const prmNum=n=>Math.round(n).toLocaleString('ko-KR');
// 견적 화면 링크 — 견적 화면 권한이 있을 때만 보인다(인사 역할은 영업 화면이 비표시)
const prmEstLink=(pid,label)=>(typeof permCanView==='function'&&permCanView('estimate'))?`<a href="estimate.html?pid=${encodeURIComponent(pid)}" style="color:inherit;font-weight:600">${label}</a>`:'';

// ── 날짜 ──
function prmStart(){ return /^\d{4}-\d{2}$/.test(String(REQ.start_ym||'').trim())?String(REQ.start_ym).trim()+'-01':''; }
function prmEnd(){ // 투입 시기 월 + 개월 수 → 마지막 달의 말일. 시작 월이 월 중간(초/중/말)이라도 월 단위로만 계산한다.
  const sd=prmStart(), n=parseInt(REQ.duration_months,10); if(!sd||!(n>0)) return '';
  const y=parseInt(sd.slice(0,4),10), m=parseInt(sd.slice(5,7),10);
  return new Date(Date.UTC(y,m-1+n,0)).toISOString().slice(0,10);
}
function prmRequesterName(){ const p=(D.S27||[]).find(x=>x.party_id===REQ.requester_party_id); return p?p.name:''; }
function prmEndClientName(){
  const t=String(REQ.end_client_name||'').trim(); if(t) return t;
  const p=(D.S27||[]).find(x=>x.party_id===REQ.end_client_party_id); return p?p.name:'';
}

// ── 버튼 상태 ──
function prmAdoptable(){
  const live=LINES.filter(l=>!cmnYes(l.is_cancelled)), out=[], seen=new Set();
  live.forEach(l=>{
    const cs=D.S31.filter(c=>c.line_id===l.line_id&&['선정','계약'].includes(c.stage));
    cs.sort((a,b)=>(cmnYes(b.is_adopted)?1:0)-(cmnYes(a.is_adopted)?1:0)||String(a.cand_id).localeCompare(String(b.cand_id)));
    cs.forEach(c=>{
      const key=l.line_id+'|'+c.person_id; if(seen.has(key)) return; seen.add(key);   // 같은 사람이 여러 경로로 들어왔으면 채택 경로(없으면 앞선 것) 하나만
      out.push({cand:c,line:l,sell:prmWon(c.rate_sell)||prmWon(l.rate_sell),buy:prmWon(c.rate_buy)||prmWon(l.rate_buy_target)});
    });
  });
  return out;
}
function renderPromote(){
  const bp=prmQ('btnPromote'), be=prmQ('btnEstimate'), help=prmQ('promoteHelp'); if(!bp||!be) return;
  prmQ('promotePanel').style.display='none';
  if(!REQ){ bp.disabled=be.disabled=true; help.textContent='의뢰 정보를 먼저 저장해 주세요.'; return; }
  const closed=!!(DER&&DER.closed), st=DER?DER.status:'', pid=String(REQ.pipeline_id||'').trim();
  bp.disabled=closed||!!pid;
  const ad=prmAdoptable();
  be.disabled=!(pid&&!closed&&ad.length);
  bp.title=pid?'이미 사업기회와 연결된 의뢰입니다.':(closed?'종료된 의뢰입니다.':'');
  be.title=!pid?'사업기회 승격 후 사용할 수 있습니다.':(closed?'종료된 의뢰입니다.':(!ad.length?'선정·계약 단계의 후보가 있으면 사용할 수 있습니다.':''));
  if(pid) help.innerHTML=`사업기회 <b>${prmEsc(pid)}</b> 와 연결되어 있습니다. ${prmEstLink(pid,'견적 화면에서 보기')}${ad.length?'':' · 선정·계약 단계의 후보가 생기면 「견적에 반영」을 쓸 수 있습니다.'} <button type="button" class="btn btn-secondary btn-sm" id="btnUnlink" data-perm="edit" onclick="prmUnlink(this)">연결 해제</button>`;
  else if(closed) help.textContent='종료(실패·취소)된 의뢰는 사업기회로 승격하지 않습니다.';
  else if(!PRM_STAGES.includes(st)) help.textContent='이미 등록된 사업기회에는 지금 연결할 수 있습니다. 새 사업기회는 후보가 인터뷰 단계에 들어간 뒤에 만듭니다.';
  else help.textContent='후보가 인터뷰 단계에 들어갔습니다. 계약 가능성이 보이면 사업기회로 승격해 주세요(한 번만).';
}
// 연결 해제(v5.6.0): 잘못 연결한 사업기회를 뗀다. 종결된 의뢰에서도 할 수 있고, 사업기회와 견적은 그대로 둔다.
async function prmUnlink(b){
  const pid=String(REQ.pipeline_id||'').trim(); if(!pid||!confirm(`이 의뢰와 사업기회 ${pid}의 연결을 해제합니다.\n사업기회와 이미 반영한 견적은 그대로 남습니다. 새로 만든 사업기회가 필요 없으면 사업기회 화면에서 따로 정리해 주세요.\n해제할까요?`)) return;
  await hrBusy(b,async()=>{ const r=await hrUpdate('S32',REQ.request_id,{pipeline_id:''},{readUpdatedAt:REQ.updated_at}); if(!r.ok){ toast(hrSaveFailText(r),true); return; } toast('✓ 사업기회 연결을 해제했습니다'); await loadAll(); });
}
function prmClose(){ prmQ('promotePanel').style.display='none'; }

// ── 사업기회 승격 ──
async function openPromote(){
  const box=prmQ('promotePanel'); box.style.display=''; box.innerHTML='<div class="hr-empty"><span class="spinner"></span></div>';
  let rows; try{ rows=await dbRpc('hr_promote_list',{}); }catch(e){ box.innerHTML=`<div class="hr-notice err">사업기회 목록을 읽지 못해 승격을 중단했습니다. ${prmEsc(dbErrText(e))} <button class="btn btn-secondary btn-sm" onclick="prmClose()">닫기</button></div>`; return; }
  PRM.opps=(rows||[]).filter(o=>o.pipeline_id).map(o=>({pipeline_id:String(o.pipeline_id),opportunity:String(o.opportunity??''),client:String(o.client??''),end_client:String(o.end_client??''),status:String(o.status??'')})); 
  const linked=new Set(D.S32.filter(r=>r.request_id!==REQ.request_id&&String(r.pipeline_id||'').trim()).map(r=>r.pipeline_id));
  const canNew=PRM_STAGES.includes(DER?DER.status:''); PRM.mode=canNew?'new':'link';
  const inds=await prmIndustries();
  const rq=prmRequesterName(), ec=prmEndClientName(), al=String(REQ.alias||'');
  const free=PRM.opps.filter(o=>!linked.has(o.pipeline_id));
  const sim=o=>(rq&&o.client===rq)||(ec&&(o.end_client===ec||String(o.opportunity||'').includes(ec)))||(al&&String(o.opportunity||'').includes(al));
  const opt=o=>`<option value="${prmEsc(o.pipeline_id)}">${prmEsc(o.pipeline_id)} · ${prmEsc(o.opportunity)} · ${prmEsc(o.client||'-')} · ${prmEsc(o.status||'-')}</option>`;
  const simL=free.filter(sim), other=free.filter(o=>!sim(o));
  box.innerHTML=`<div class="hr-lbl">사업기회 승격 — 의뢰마다 한 번만 합니다</div>
    <div class="hr-row" style="margin:8px 0"><label><input type="radio" name="prmMode" value="new"${canNew?' checked':' disabled'}> 새 사업기회 만들기${canNew?'':' (후보가 인터뷰 단계에 들어간 뒤 가능)'}</label>
      <label style="margin-left:14px"><input type="radio" name="prmMode" value="link"${free.length?'':' disabled'}${canNew?'':' checked'}> 기존 사업기회에 연결${free.length?'':' (연결할 수 있는 것이 없음)'}</label></div>
    <div id="prmNew"${canNew?'':' style="display:none"'}>
      <div class="hr-row">
        <div class="hr-field" style="min-width:220px"><label class="hr-req" for="prmName">사업기회 이름</label><input class="hr-input" id="prmName" value="${prmEsc(ec||al)}"><div class="hr-err" id="prmNameErr"></div></div>
        <div class="hr-field"><label for="prmRoute">통로 회사(요청자)</label><input class="hr-input" id="prmRoute" value="${prmEsc(rq||'요청자 미지정')}" disabled></div>
        <div class="hr-field"><label for="prmClient">계약 창구</label><input class="hr-input" id="prmClient" placeholder="정해지면 입력"></div>
        <div class="hr-field"><label for="prmEndClient">최종 고객</label><input class="hr-input" id="prmEndClient" value="${prmEsc(ec)}"></div>
      </div>
      <div class="hr-row" style="margin-top:6px">
        <div class="hr-field fixed"><label for="prmStart">시작 예정</label><input class="hr-input" type="date" id="prmStart" value="${prmEsc(prmStart())}"></div>
        <div class="hr-field fixed"><label for="prmEnd">종료 예정</label><input class="hr-input" type="date" id="prmEnd" value="${prmEsc(prmEnd())}"></div>
        <div class="hr-field fixed" style="min-width:180px"><label for="prmInd">업종</label><select class="hr-select" id="prmInd" data-prev="${prmEsc(inds.cur)}">${inds.html}</select></div>
      </div>
      <div class="hr-help" style="margin-top:6px">통로 회사는 요청자로 자동 입력됩니다. 통로 회사와 계약하면 계약 창구에도 같은 이름을 적습니다. 계약금액은 비워 두고(계약 후 입력), 상태는 「기회」, 유형은 「인력공급」, 확도는 비워서 만듭니다. 이름은 고칠 수 있습니다.</div>
    </div>
    <div id="prmLink"${canNew?' style="display:none"':''}><div class="hr-field"><label for="prmSel">연결할 사업기회</label><select class="hr-select" id="prmSel">
      ${simL.length?`<optgroup label="비슷한 사업기회">${simL.map(opt).join('')}</optgroup>`:''}${other.length?`<optgroup label="그 밖의 사업기회">${other.map(opt).join('')}</optgroup>`:''}</select></div>
      <div class="hr-help" style="margin-top:6px">이미 다른 의뢰에 연결된 사업기회는 목록에 나오지 않습니다. 사업기회의 통로 회사가 비어 있으면 요청자로 채우고, 그 밖의 내용은 바꾸지 않습니다.</div></div>
    <div class="hr-row" style="margin-top:10px"><button class="btn btn-primary btn-sm" id="prmDo" onclick="doPromote()"${!canNew&&!free.length?' disabled':''}>승격</button><button class="btn btn-secondary btn-sm" onclick="prmClose()">닫기</button></div>
    <div class="hr-err" id="prmMsg" style="margin-top:6px">${!canNew&&!free.length?'연결할 수 있는 사업기회가 없습니다. 후보가 인터뷰 단계에 들어가면 새로 만들 수 있습니다.':''}</div>`;
  box.querySelectorAll('input[name=prmMode]').forEach(r=>r.addEventListener('change',()=>{ PRM.mode=r.value; prmQ('prmNew').style.display=r.value==='new'?'':'none'; prmQ('prmLink').style.display=r.value==='link'?'':'none'; }));
}
// 업종 선택지: 요청 라인의 업종이 하나로 모이면 미리 선택한다(고객 요청의 업종 = 사업기회의 업종)
async function prmIndustries(){
  const map=await hrCodeMap().catch(()=>null), by=(map&&map.industry&&map.industry.byName)||new Map(); PRM.indCode=Object.fromEntries(by);
  const used=[...new Set(LINES.filter(l=>!cmnYes(l.is_cancelled)).map(l=>String(l.industry||'').trim()).filter(x=>x&&PRM.indCode[x]))], cur=used.length===1?used[0]:'';
  const names=[...new Set((CODES.industry||[]).concat(used))].filter(x=>PRM.indCode[x]);
  return {cur,html:`<option value="">미확인</option>${names.map(x=>`<option${x===cur?' selected':''}>${prmEsc(x)}</option>`).join('')}<option value="${HQ_NEW}">+ 새로 등록…</option>`};
}
document.addEventListener('change',async ev=>{
  const t=ev.target; if(t.id!=='prmInd') return; if(t.value!==HQ_NEW){ t.dataset.prev=t.value; return; }
  t.value=t.dataset.prev||''; const r=await hqNewCode('industry'); if(!r) return;
  PRM.indCode[r.name]=r.code_id; CODES.industry.push(r.name); const o=document.createElement('option'); o.textContent=r.name; t.insertBefore(o,t.querySelector(`option[value="${HQ_NEW}"]`)); t.value=r.name; t.dataset.prev=r.name;
  toast(`✓ 업종 ‘${r.name}’을(를) 등록했습니다 (${r.code_id})`);
});
async function doPromote(){
  await hrBusy(prmQ('prmDo'),async()=>{
    const msg=prmQ('prmMsg'); msg.textContent=''; prmQ('prmNameErr')&&(prmQ('prmNameErr').textContent='');
    const cur=D.S32.find(r=>r.request_id===REQ.request_id);
    if(String((cur||REQ).pipeline_id||'').trim()){ msg.textContent='이미 사업기회와 연결된 의뢰입니다. 화면을 다시 불러옵니다.'; await loadAll(); return; }
    // v4.6.0: 사업기회 등록(또는 연결)과 의뢰의 사업기회 번호 기록을 DB 함수 하나로 한 번에 한다. 번호는 DB 가 발급한다.
    let linkId='', row=null;
    if(PRM.mode==='link'){
      linkId=prmQ('prmSel').value; if(!linkId){ msg.textContent='연결할 사업기회를 고르세요.'; return; }
    }else{
      const name=prmQ('prmName').value.trim(); if(!name){ prmQ('prmNameErr').textContent='사업기회 이름을 입력해 주세요.'; return; }
      row={opportunity:name,client:prmQ('prmClient').value.trim(),end_client:prmQ('prmEndClient').value.trim(),expected_start:prmQ('prmStart').value,expected_end:prmQ('prmEnd').value,industry:PRM.indCode[prmQ('prmInd').value]||''};
    }
    if(typeof HR_STALE!=='undefined'&&HR_STALE){ msg.textContent=HR_MSG.stale; return; }
    let res;
    try{ res=await dbRpc('hr_promote',{p_request_id:REQ.request_id,p_base:String(REQ.updated_at??''),p_pipeline_id:linkId||null,p_row:row}); }
    catch(e){ if(e.kind==='conflict'){ hrStaleOn(); msg.textContent=HR_MSG.conflict; } else msg.textContent=dbErrText(e); return; }
    const pid=res&&res.pipeline_id;
    if(!pid){ msg.textContent='사업기회 번호를 받지 못해 중단했습니다. 화면을 다시 불러와 연결 여부를 확인해 주세요.'; return; }
    toast((res.created?`✓ 사업기회 ${pid} 를 만들고 연결했습니다`:`✓ 사업기회 ${pid} 에 연결했습니다`)+(res.route_filled?' · 통로 회사 입력':'')); await loadAll();
  });
}

// ── 견적에 반영 ──
let PRM_EST=null;
async function openEstimatePanel(){
  const box=prmQ('promotePanel'); box.style.display=''; box.innerHTML='<div class="hr-empty"><span class="spinner"></span></div>';
  const fail=m=>{ box.innerHTML=`<div class="hr-notice err">${prmEsc(m)} <button class="btn btn-secondary btn-sm" onclick="prmClose()">닫기</button></div>`; };
  // v4.6.0: 연결된 사업기회의 인건비 견적 이름과 기본 단가 세트만 받는다(금액은 받지 않는다). 일할 계산 설정은 DB 의 계산 설정.
  let info; try{ info=await dbRpc('hr_promote_est_info',{p_request_id:REQ.request_id}); calcApplySettings(await dbCalcRows()); }catch(e){ fail('견적 정보를 읽지 못해 중단했습니다. '+dbErrText(e)); return; }
  const pid=String(REQ.pipeline_id||'').trim();
  const have0=new Set((info&&info.names)||[]);
  PRM_EST={pid,setId:(info&&info.set_id)||'',items:[]};
  const sd=prmStart(), ed=prmEnd();
  const rmap=await hrCodeMap().catch(()=>null), rby=(rmap&&rmap.role&&rmap.role.byName)||new Map();   // v5.7.0: 요청 인력의 역할이 하나면 견적의 직무로 함께 적는다(여럿이면 견적 화면에서 고른다)
  prmAdoptable().forEach((a,i)=>{
    const name=pName(a.cand.person_id); const dup=have0.has(name);
    const reason=dup?'이미 견적에 있음':(!(a.sell>0)||!(a.buy>0)?'단가 없음(후보 단계 ⑤ 또는 요청 라인에서 매출·매입 단가 입력)':'');
    const row={comp_type:'인건비',item_name:name,grade:a.line.grade||'',grade_set_id:PRM_EST.setId,qty:'1',unit_price:String(a.sell),buy_price:String(a.buy),mm:'',start_date:sd,end_date:ed,memo:''};
    const lr=hrSplit(a.line.role_codes); if(lr.length===1&&rby.get(lr[0])) row.role_code=rby.get(lr[0]);
    if(sd&&ed) row.mm=mmTotal(sd,ed); else if(parseInt(REQ.duration_months,10)>0) row.mm=String(parseInt(REQ.duration_months,10));
    row.amount=String(row.mm!==''?laborAmt(row,'unit_price'):0);
    PRM_EST.items.push({i,name,row,reason,sell:a.sell,buy:a.buy,lineLabel:lineLabel(a.line)});
  });
  const rowsHtml=PRM_EST.items.map(it=>`<tr><td><input type="checkbox" class="prmChk" data-i="${it.i}"${it.reason?' disabled':' checked'}></td><td>${prmEsc(it.name)}<div class="hr-sub">${prmEsc(it.lineLabel)}</div></td>
      <td class="r">${it.sell?prmEsc(hrFmtMan(it.sell))+'만원':'-'}</td><td class="r">${it.buy?prmEsc(hrFmtMan(it.buy))+'만원':'-'}</td>
      <td>${it.row.start_date?prmEsc(it.row.start_date)+' ~ '+prmEsc(it.row.end_date||'?'):'<span class="hr-sub">기간 미정</span>'}</td><td class="r">${it.row.mm!==''?prmEsc(it.row.mm):'-'}</td>
      <td class="r">${prmNum(prmWon(it.row.amount))}</td><td>${it.reason?`<span class="hr-badge gray">${prmEsc(it.reason)}</span>`:''}</td></tr>`).join('');
  const noPeriod=PRM_EST.items.some(it=>!it.row.start_date&&!it.reason);
  box.innerHTML=`<div class="hr-lbl">견적에 반영 — 사업기회 ${prmEsc(pid)} 에 인건비 행을 추가합니다</div>
    <div class="hr-help" style="margin:6px 0">선정·계약 단계의 후보만 새 행으로 추가합니다. 이미 있는 견적 행은 바꾸지 않고, 같은 이름이 이미 있으면 건너뜁니다. 일할 계산은 설정의 기본 규칙을 따르며 견적 화면에서 바꿀 수 있습니다.</div>
    <div style="overflow-x:auto"><table class="hr-table"><thead><tr><th></th><th>후보</th><th>매출 단가</th><th>매입 단가</th><th>기간</th><th>M/M</th><th>총 매출(원)</th><th>비고</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
    ${noPeriod?'<div class="hr-notice warn" style="margin-top:6px">의뢰에 투입 시기나 기간(개월)이 없는 행은 기간 없이 추가됩니다. 견적 화면에서 기간을 입력해 주세요.</div>':''}
    <div class="hr-notice warn" style="margin-top:6px">견적 화면을 이미 열어 두었다면 새로고침해 주세요. 열어 둔 화면에서 저장하면 「다른 사용자가 먼저 저장했습니다」로 거절됩니다.</div>
    <div class="hr-row" style="margin-top:10px"><button class="btn btn-primary btn-sm" id="prmEstDo" onclick="doEstimate()">견적에 추가</button><button class="btn btn-secondary btn-sm" onclick="prmClose()">닫기</button></div>
    <div class="hr-err" id="prmMsg" style="margin-top:6px"></div>`;
}
async function doEstimate(){
  await hrBusy(prmQ('prmEstDo'),async()=>{
    const msg=prmQ('prmMsg'); msg.textContent='';
    const picked=[...document.querySelectorAll('.prmChk:checked')].map(c=>PRM_EST.items.find(x=>String(x.i)===c.dataset.i)).filter(Boolean);
    if(!picked.length){ msg.textContent='추가할 후보를 선택해 주세요.'; return; }
    // v4.6.0: 견적 행은 승격 전용 DB 함수가 추가한다(번호는 DB 가 발급). 같은 이름의 인건비 행이 이미 있으면 DB 가 건너뛴다. 기존 견적 행은 바꾸지 않는다.
    const today=hrToday(); const todo=picked;
    const recs=picked.map(it=>({...dbRowFor('S12',{...it.row,created_at:today}),estimate_id:'',pipeline_id:PRM_EST.pid}));
    let res; try{ res=await dbRpc('hr_promote_estimate',{p_request_id:REQ.request_id,p_rows:recs}); }
    catch(e){ msg.textContent=dbErrText(e); return; }
    const added=(res&&res.added)||0, skipped=(res&&res.skipped)||0;
    if(!added){ msg.textContent='선택한 후보가 이미 견적에 있습니다.'; return; }
    toast(`✓ 견적에 ${added}건을 추가했습니다`+(skipped?` (이미 있는 ${skipped}건 제외)`:''));
    prmQ('promotePanel').innerHTML=`<div class="hr-notice ok">견적에 ${added}건을 추가했습니다. ${prmEstLink(PRM_EST.pid,'견적 화면에서 확인')||'견적은 영업 담당이 견적 화면에서 관리합니다.'}</div>`;
  });
}
