// HFC party-history.js v5.8.0 — 매입처별 의뢰 · 성사 기록과 지급 이력 (거래처 관리 화면, 조회 전용)
// 근거: 경영관리시스템 활용·개선 설계안 v0.1 §3.3 · §3.4 · §4 Phase 3 (승인 2027-01-02)
// 정한 것: ① 성사는 의뢰 단위로 센다(한 의뢰를 여러 번 보내거나 여러 명을 추천받아도 1건). 의뢰가 적으면 비율 옆에 「참고용」을 적는다. 평가 점수는 만들지 않는다.
//   ② 실제 지급일은 연결된 통장 거래의 날짜를 쓴다(매입의 「지급완료」 단추는 예정일을 적는다). 매입 기록에는 매입처 칸이 없으므로 통장의 받는 분이 거래처 이름이나 별칭과 같은 건만 그 매입처의 지급으로 본다.
//   ③ 지급 판정: 예정일 이내 / 다음 영업일(휴일 포함) / 고객 입금 뒤(고객 입금이 예정일보다 늦어 입금 뒤 1영업일 안에 지급) / 확인 필요. 휴일은 주말과 날짜가 고정된 공휴일만 안다(명절 · 대체 공휴일은 모름).
// 의존: scr-party.js(D · normName · curParty), db.js, common.js(fetchSheet · toObj), perm.js(permFin), cmn-derive.js, hr-ui.js
const PH_MIN=5, PH_HOLI=new Set(['01-01','03-01','05-01','05-05','06-06','08-15','10-03','10-09','12-25']);
const phPicked=c=>['선정','계약'].includes(String(c.stage||'').trim());
// 한 매입처의 의뢰 기록 {asked 의뢰한 건, replied 회신받은 건, reco 추천받은 건, people 추천받은 사람, picked 선정된 건, rate(%), few 참고용, avgMin 평균 회신 시간(분), last 마지막 의뢰일}
function phStat(pid,d){
  const ords=(d.orders||[]).filter(o=>o.party_id===pid), line=new Map((d.lines||[]).map(l=>[l.line_id,l.request_id])), cs=(d.cands||[]).filter(c=>c.via_party_id===pid&&line.get(c.line_id));
  const set=a=>new Set(a.filter(Boolean)), asked=set(ords.map(o=>o.request_id)), rep=s=>String(s||'').trim();
  const reco=set([...cs.map(c=>line.get(c.line_id)),...ords.filter(o=>rep(o.reply_state)==='후보 추천').map(o=>o.request_id)].filter(r=>asked.has(r)||cs.some(c=>line.get(c.line_id)===r)));
  const replied=set([...ords.filter(o=>rep(o.reply_state)&&rep(o.reply_state)!=='대기').map(o=>o.request_id),...reco]), picked=set(cs.filter(phPicked).map(c=>line.get(c.line_id)));
  const all=set([...asked,...reco]), mins=ords.map(o=>o.sent_dt&&o.replied_dt?cmnMinutes(o.sent_dt,o.replied_dt):null).filter(m=>m!==null&&m>=0);
  return {asked:all.size,replied:replied.size,reco:reco.size,people:set(cs.map(c=>c.person_id)).size,picked:picked.size,rate:all.size?Math.round(picked.size/all.size*100):null,few:all.size>0&&all.size<PH_MIN,
    avgMin:mins.length?Math.round(mins.reduce((a,b)=>a+b,0)/mins.length):null,last:ords.map(o=>o.sent_at).filter(Boolean).sort().pop()||''};
}
const phMin=m=>m<60?`${m}분`:m<1440?`${Math.floor(m/60)}시간${m%60?` ${m%60}분`:''}`:`${Math.round(m/144)/10}일`;
// 영업일 차이(두 날짜 사이, 뒤 날짜 포함). 주말과 고정 공휴일을 뺀다
const phOff=d=>{ const w=new Date(d+'T00:00:00Z').getUTCDay(); return w===0||w===6||PH_HOLI.has(d.slice(5)); };
function phBiz(a,b){ let n=0, d=a, g=0; while(d<b&&g++<800){ d=cmnAddDays(d,1); if(!phOff(d)) n++; } return n; }
function phJudge(due,cust,paid){
  if(!paid) return {k:'none',text:'지급 전'}; const before=cust&&paid<cust?', 고객 입금 전에 지급':'';
  if(!due) return {k:'ask',text:'예정일 없음'};
  if(paid<=due) return {k:'ok',text:'예정일 이내'+before};
  const late=phBiz(due,paid); if(late<=1) return {k:'ok',text:(late?'다음 영업일':'예정일 뒤 휴일')+before};
  if(cust&&cust>due&&paid>=cust&&phBiz(cust,paid)<=1) return {k:'ok',text:paid===cust?'고객 입금 당일':'고객 입금 다음 영업일'};
  return {k:'ask',text:`확인 필요 (예정일보다 ${cmnDiffDays(due,paid)}일 늦음)`};
}
// 통장의 받는 분이 이 거래처인가: 이름 · 별칭과 같거나 그 이름을 포함한다(두 글자 이상)
function phIsParty(p,txn){ const names=[p.name,...hrSplit(p.aliases)].map(normName).filter(x=>x.length>=2), who=[txn.recv,txn.description].map(normName).filter(Boolean); return names.some(n=>who.some(w=>w===n||(n.length>=3&&w.includes(n)))); }
// 한 매입처의 지급 이력 [{ym, project, amount 공급가, due, cust 고객 입금일, paid 실제 지급일, j 판정}] (최근 순)
function phPays(p,f){
  const tx=new Map((f.txns||[]).map(t=>[t.txn_id,t])), prj=new Map((f.prjs||[]).map(x=>[x.project_id,x.project_name]));
  return (f.costs||[]).map(c=>{ const ts=String(c.matched_txn_id||'').split(',').map(x=>tx.get(x.trim())).filter(Boolean); if(!ts.length||!ts.some(t=>phIsParty(p,t))) return null;
    const paid=ts.map(t=>String(t.txn_date||'').slice(0,10)).sort().pop(), cust=(f.revs||[]).filter(r=>r.project_id===c.project_id&&r.year_month===c.year_month).map(r=>String(r.recv_actual_date||'').slice(0,10)).filter(Boolean).sort().pop()||'';
    return {id:c.cost_id,ym:c.year_month,project:prj.get(c.project_id)||c.project_id,amount:Number(c.amount)||0,due:String(c.payment_date||'').slice(0,10),cust,paid,j:phJudge(String(c.payment_date||'').slice(0,10),cust,paid)}; }).filter(Boolean).sort((a,b)=>b.paid.localeCompare(a.paid)||String(b.ym).localeCompare(String(a.ym)));
}
const phLoose=f=>(f.costs||[]).filter(c=>c.pay_actual_date&&!c.matched_txn_id&&!String(c.cost_id).startsWith('NOINV-')).length;   // 지급했다고 적혔지만 통장과 연결되지 않은 매입

// ── 화면 ─────────────────────────────────────────────────────────────────────
let PH={fin:null,err:'',busy:null};
const phData=()=>({orders:D.S34,lines:D.S33,cands:D.S31});
const phBuyer=p=>hrSplit(p.roles).includes('매입처');
async function phLoadFin(){
  if(PH.fin||PH.busy) return PH.busy; PH.err='';
  PH.busy=(async()=>{ try{ const [a,b,c,d]=await Promise.all([fetchSheet(...R.S05),fetchSheet(...R.S04),fetchSheet(...R.S08_DETAIL),fetchSheet(...R.S03).catch(()=>[])]); PH.fin={costs:toObj(a).filter(x=>x.cost_id),revs:toObj(b).filter(x=>x.revenue_id),txns:toObj(c).filter(x=>x.txn_id),prjs:toObj(d)}; }catch(e){ PH.err=String(e.message||e); } PH.busy=null; })();
  return PH.busy;
}
const phPct=s=>s.rate===null?'-':`${s.rate}%${s.few?' <span class="hr-sub">참고용</span>':''}`;
function phCompare(){
  const L=D.S27.filter(phBuyer).map(p=>({p,s:phStat(p.party_id,phData())})).filter(x=>x.s.asked).sort((a,b)=>b.s.asked-a.s.asked||b.s.picked-a.s.picked||String(a.p.name).localeCompare(String(b.p.name),'ko'));
  hrQ('phCompare').innerHTML=L.length?`<div class="hr-scroll"><table class="hr-table auto" style="min-width:440px"><thead><tr><th>매입처</th><th>의뢰</th><th>회신</th><th>추천</th><th>선정</th><th>성사 비율</th></tr></thead><tbody>${L.map(({p,s})=>`<tr data-ph="${hrEsc(p.party_id)}" onclick="pickParty('${hrEsc(p.party_id)}')" style="cursor:pointer"><td>${hrEsc(p.name)}</td><td style="text-align:center">${s.asked}</td><td style="text-align:center">${s.replied}</td><td style="text-align:center">${s.reco}</td><td style="text-align:center">${s.picked}</td><td style="text-align:center">${phPct(s)}</td></tr>`).join('')}</tbody></table></div>
    <div class="hr-help" style="margin-top:6px">의뢰 단위로 셉니다. 의뢰가 ${PH_MIN}건보다 적은 매입처의 비율은 「참고용」으로 표시합니다.</div>`:'<div class="hr-muted">매입처에 보낸 의뢰가 없습니다.</div>';
}
function phRender(){
  phCompare(); const p=curParty(), card=hrQ('historyCard'); if(!p||!phBuyer(p)){ card.style.display='none'; return; } card.style.display='';
  hrQ('phTitle').textContent=`⑤ 의뢰와 지급 이력 — ${p.name}`; const s=phStat(p.party_id,phData()), kv=(l,v)=>`<div><span class="hr-sub">${l}</span> <b>${v}</b></div>`;
  hrQ('phStat').innerHTML=s.asked?`<div class="hr-row" style="gap:18px;flex-wrap:wrap">${kv('의뢰한 건',s.asked)}${kv('회신받은 건',s.replied)}${kv('추천받은 건',`${s.reco}${s.people?` <span class="hr-sub">(${s.people}명)</span>`:''}`)}${kv('선정된 건',s.picked)}${kv('성사 비율',phPct(s))}${s.avgMin!==null?kv('평균 회신',phMin(s.avgMin)):''}${s.last?kv('마지막 의뢰',hrEsc(s.last)):''}</div>`:'<div class="hr-muted">이 매입처에 보낸 의뢰가 없습니다.</div>';
  const box=hrQ('phPay'); if(permFin()==='N'){ box.innerHTML='<div class="hr-help" data-ph-why>지급 이력은 대표와 자금 담당에게 표시됩니다.</div>'; return; }
  if(!PH.fin){ if(PH.err){ box.innerHTML=`<div class="hr-notice err" data-ph-fail>지급 자료를 읽지 못했습니다. 사유: ${hrEsc(PH.err)} <button type="button" class="btn btn-secondary btn-sm" data-perm="view" onclick="PH.err='';phRender()">다시 읽기</button></div>`; return; }
    box.innerHTML='<div class="hr-empty"><span class="spinner"></span></div>'; const w=phLoadFin(); if(w) w.then(phRender); return; }
  const L=phPays(p,PH.fin), ok=L.filter(x=>x.j.k==='ok').length, loose=phLoose(PH.fin), won=n=>Number(n).toLocaleString('ko-KR');
  box.innerHTML=(L.length?`<div style="margin-bottom:8px" data-ph-sum>통장 거래와 연결된 ${L.length}건 중 <b>${ok}건</b>을 예정일이나 고객 입금일에 맞춰 지급했습니다.</div>
    <div class="hr-scroll"><table class="hr-table auto" style="min-width:640px"><thead><tr><th>귀속월</th><th>사업</th><th>공급가 (원)</th><th>지급 예정일</th><th>고객 입금일</th><th>실제 지급일</th><th>판정</th></tr></thead><tbody>${L.map(x=>`<tr data-pay="${hrEsc(x.id)}"><td style="text-align:center">${hrEsc(x.ym)}</td><td>${hrEsc(x.project)}</td><td class="r">${won(x.amount)}</td><td style="text-align:center">${hrEsc(x.due||'-')}</td><td style="text-align:center">${hrEsc(x.cust||'-')}</td><td style="text-align:center">${hrEsc(x.paid)}</td><td>${x.j.k==='ask'?`<span class="hr-badge amber">${hrEsc(x.j.text)}</span>`:hrEsc(x.j.text)}</td></tr>`).join('')}</tbody></table></div>`
    :'<div class="hr-muted" data-ph-none>통장 거래와 연결된 지급이 없습니다. 통장의 받는 분 이름이 거래처 이름과 다르면 위의 「별칭」에 통장에 나오는 이름을 더해 주세요.</div>')
    +`<div class="hr-help" style="margin-top:6px">실제 지급일은 통장 거래일입니다. 통장의 받는 분이 거래처 이름이나 별칭과 같은 건을 모았습니다.${loose?` 통장과 연결되지 않은 지급 완료 매입 ${loose}건은 어느 매입처인지 알 수 없어 넣지 않았습니다.`:''} 명절과 대체 공휴일은 계산에 넣지 못해 「확인 필요」로 나올 수 있습니다.</div>`;
}
if(typeof module!=='undefined'&&module.exports) module.exports={phStat,phJudge,phPays,phBiz,phIsParty,phLoose,phMin};
