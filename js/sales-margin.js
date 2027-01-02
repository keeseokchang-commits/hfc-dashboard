// HFC sales-margin.js v5.7.0 — 견적의 이익 기준 비교 · 분야별 · 통로별 손익 · 선투자 누계 (활용·개선 설계안 v0.1 §4 Phase 2, 승인 2027-01-02)
// 구성: 모두 순수 함수(화면 · 조회 없음). 견적 화면과 프로젝트 화면이 함께 쓴다. tests/calc_margin.js 가 단독 실행한다.
// 원칙: ① 프로젝트 한 건의 손익은 payout.js poProjectPnL 의 결과만 쓴다(계산식을 다시 만들지 않는다) — 합계는 프로젝트별 손익의 합과 원 단위로 같다.
//       ② 이익률은 화면에 보이는 값(소수 첫째 자리 반올림)으로 기준과 비교한다. ③ 선투자로 표시한 사업은 기준과 비교하지 않고 선투자 누계에 넣는다.
//       ④ 이 파일의 계산은 청구 · 수금 · 매입 · 급여 · 부가세 · 자금수지의 숫자에 영향을 주지 않는다.
// 의존: schema.js(STD_KEYS · ST), sales-class.js(scSectorOf · scPartyName), payout.js(poN · poCost · PO_PAY · poFallbackCosts)

// ── ① 이익 기준 비교 ────────────────────────────────────────────────
const SM_CLOSED=['종료','포기','실주'];            // 종결된 사업: 비교는 보여 주되 사유를 요구하지 않는다
const SM_REASON='기준 미달 사유';                   // 변경 이력(sales_history)의 대상 이름
const SM_STD_KEY={'금융':'margin_finance','일반 기업':'margin_general','공공':'margin_public'};
const smRate=(profit,sell)=>sell>0?Math.round(profit/sell*1000)/10:null;
const smPct=v=>v===null||v===undefined?'─':(Object.is(v,-0)?0:v).toFixed(1)+'%';
// 분야의 이익 기준(%). 설정값이 비었으면 기본값. 분야가 없으면 null
function smStd(sector,std){ const k=SM_STD_KEY[sector]; if(!k) return null; const v=String((std||{})[k]??'').trim(), d=STD_KEYS.find(x=>x[0]===k)[1]; const n=Number(v===''?d:v); return Number.isFinite(n)?n:Number(d); }
// 기준에 미달인가: 이익이 0원 이하이거나, 이익률이 기준보다 낮으면 미달. 공공의 기준 0%는 「이익이 0원 이하일 때」와 같다.
function smBelow(profit,sell,std){ if(profit<=0) return true; const r=smRate(profit,sell); return r===null||r<std; }
// 견적 한 건의 비교. i: {sell, cost, sector, pre, status, std, empty}
// 반환: {state:'empty'|'pre'|'nosector'|'ok'|'low', need:사유가 있어야 저장되는가, rate, std, label(이력에 적는 기준 요약), text}
function smCheck(i){
  const profit=i.sell-i.cost, rate=smRate(profit,i.sell), closed=SM_CLOSED.includes(i.status);
  if(i.empty) return {state:'empty',need:false,rate,std:null,label:'',text:''};
  if(i.pre==='Y') return {state:'pre',need:false,rate,std:null,label:'선투자',text:'선투자로 표시한 사업입니다. 이익 기준과 비교하지 않고 선투자 누계에 합산합니다.'};
  const std=smStd(i.sector,i.std);
  if(std===null) return {state:'nosector',need:false,rate,std:null,label:'',text:'업종이 없거나 업종에 분야가 지정되지 않아 이익 기준과 비교하지 않았습니다.'};
  const low=smBelow(profit,i.sell,std), label=`이익률 ${smPct(rate)} · ${i.sector} 기준 ${std}%`, n=v=>Number(v).toLocaleString('ko-KR');
  if(!low) return {state:'ok',need:false,rate,std,label,text:std===0?`${i.sector}은 이익이 0원보다 크면 기준에 맞습니다.`:`${i.sector} 기준 ${std}%${rate===std?'와 같습니다.':`보다 ${(Math.round((rate-std)*10)/10).toFixed(1)}%p 높습니다.`}`};
  // 매출이 없거나 1원으로 적은 견적은 이익률이 뜻이 없다
  let t; if(!(i.sell>1)) t='매출 없이 비용만 있는 견적입니다. 먼저 투자하는 사업이면 사업기회에서 「선투자」를 「예」로 바꿔 주세요.';
  else if(rate>=std) t=`이익이 ${n(profit)}원입니다. ${i.sector}은 이익이 0원보다 커야 기준에 맞습니다.`;
  else if(std===0) t=`이익이 ${n(profit)}원입니다. ${i.sector}은 이익이 0원보다 커야 기준에 맞습니다.`;
  else t=`${i.sector} 기준 ${std}%보다 ${(Math.round((std-rate)*10)/10).toFixed(1)}%p 낮습니다.`;
  return {state:'low',need:!closed,rate,std,label,text:t+(closed?` 「${i.status}」 상태의 사업이어서 사유 없이도 저장할 수 있습니다.`:' 사유를 적으면 저장할 수 있습니다.')};
}
// 변경 이력에서 지금 유효한 사유: 가장 나중에 적은 한 줄의 새 값(빈 값이면 지운 것). rows 는 그 사업기회의 이력
function smReasonOf(rows,pid){
  const no=id=>{ const m=String(id||'').match(/(\d+)$/); return m?parseInt(m[1],10):0; };
  const l=(rows||[]).filter(h=>h.target===SM_REASON&&(!pid||h.pipeline_id===pid)).sort((a,b)=>no(a.hist_id)-no(b.hist_id)), x=l[l.length-1];
  return x&&x.new_value?{text:String(x.new_value),label:String(x.reason||''),at:String(x.changed_at||'')}:{text:'',label:'',at:''};
}
// 저장할 이력 한 줄(없으면 null). cur: 지금 유효한 사유, draft: 입력한 글, c: smCheck 결과
function smReasonHist(pid,cur,draft,c){
  const d=String(draft||'').trim();
  if(c.state==='low'){ if(d===cur.text&&(!d||c.label===cur.label)) return null; return {pl:pid,target:SM_REASON,old:cur.text,newv:d,reason:d?c.label:'사유 지움',source:'estimate'}; }
  if(!cur.text||c.state==='empty'||c.state==='nosector') return null;   // 비교할 수 없을 때는 적어 둔 사유를 건드리지 않는다
  return {pl:pid,target:SM_REASON,old:cur.text,newv:'',reason:c.state==='pre'?'선투자로 표시되어 사유 해제':'기준에 맞아 사유 해제 · '+c.label,source:'estimate'};
}

// ── ② 분야별 · 통로별 손익 ─────────────────────────────────────────────
const SM_DIRECT='외부 비용 없음', SM_PRE='선투자', SM_NOSEC='분야 미지정', SM_NOROUTE='통로 미확인';
// 프로젝트 한 건의 손익(poProjectPnL 결과)에서 그 해 일한 달의 몫만 뽑는다. year 가 없으면 전체 기간
function smYearPart(pn,year){
  if(!year) return {plan:{rev:pn.plan.rev,cost:pn.plan.cost},act:{rev:pn.act.rev,cost:pn.act.cost}};
  const o={plan:{rev:0,cost:0},act:{rev:0,cost:0}};
  pn.months.forEach(m=>{ if(String(m.ym).slice(0,4)!==String(year)) return; o.plan.rev+=m.planRev; o.plan.cost+=m.planCost; o.act.rev+=m.actRev; o.act.cost+=m.actCost; });
  return o;
}
// items: [{prj, pl, pn}] (수주 · 계약 · 종료), by: 'sector'|'route', basis: 'plan'|'act', year: '' 이면 전체 기간, ref: {inds, parties, std}
// 반환 {groups:[{key,name,kind:'normal'|'direct'|'pre',n,rev,cost,profit,margin,std,low,list:[{prj,rev,cost,profit,margin}]}], total, noMonth}
function smGroup(items,o){
  const g=new Map(), r=o.ref||{}, sum=()=>({n:0,rev:0,cost:0}), total=sum(); let noMonth=0;
  const fin=x=>{ x.profit=x.rev-x.cost; x.margin=smRate(x.profit,x.rev); return x; };
  (items||[]).forEach(it=>{
    const pl=it.pl||{}, sec=scSectorOf(r.inds,pl.industry), v=smYearPart(it.pn,o.year)[o.basis==='act'?'act':'plan'];
    if(o.year&&it.pn.months.some(m=>!/^\d{4}-\d{2}$/.test(m.ym))) noMonth++;
    if(!v.rev&&!v.cost&&o.year) return;                       // 그 해에 일한 달이 없는 프로젝트
    const kind=pl.is_preinvest==='Y'?'pre':!it.pn.plan.cost?'direct':'normal';
    const key=kind==='pre'?'~pre':kind==='direct'?'~direct':o.by==='route'?(pl.route_party_id||'~none'):(ST.SECTORS.includes(sec)?sec:'~none');
    const name=kind==='pre'?SM_PRE:kind==='direct'?SM_DIRECT:key==='~none'?(o.by==='route'?SM_NOROUTE:SM_NOSEC):o.by==='route'?scPartyName(r.parties,key):key;
    if(!g.has(key)) g.set(key,Object.assign(sum(),{key,name,kind,list:[]}));
    const x=g.get(key); x.n++; x.rev+=v.rev; x.cost+=v.cost; total.n++; total.rev+=v.rev; total.cost+=v.cost;
    x.list.push(fin({prj:it.prj,rev:v.rev,cost:v.cost}));
  });
  const ord=x=>x.key==='~pre'?9:x.key==='~direct'?8:x.key==='~none'?7:o.by==='route'?0:ST.SECTORS.indexOf(x.key);
  const groups=[...g.values()].map(fin).sort((a,b)=>ord(a)-ord(b)||b.rev-a.rev||String(a.name).localeCompare(String(b.name),'ko'));
  // 기준은 계획 이익에만 붙인다 — 실적은 입금과 지급의 시기가 달라 진행 중에는 이익률이 크게 흔들린다
  groups.forEach(x=>{ x.std=o.by!=='route'&&o.basis!=='act'&&x.kind==='normal'?smStd(x.key,r.std):null; x.low=x.std!==null&&(x.rev||x.cost)?smBelow(x.profit,x.rev,x.std):false; x.list.sort((a,b)=>b.rev-a.rev); });
  return {groups,total:fin(total),noMonth};
}

// ── ③ 선투자 누계 ───────────────────────────────────────────────────
// 선투자로 표시한 사업에 지급한 비용(공급가 · 세전, 회사 부담 포함)을 지급한 날의 해로 모은다. 포기 · 실주가 되어도 이미 지급한 금액은 남는다.
// 아직 지급하지 않은 비용은 「지급 예정」으로 따로 모으며, 포기 · 실주 사업의 예정은 넣지 않는다.
// ctx: {pls, prjs(전체), revs, costs, payouts, est}. 반환 {items:[{pl, prjs, paid:{연도:금액}, plan:{연도:금액}, recv:{연도:금액}}], waiting:[프로젝트가 없는 선투자 사업기회]}
function smPreinvest(ctx){
  const items=[], waiting=[], add=(o,d,a)=>{ const y=/^\d{4}/.test(String(d||''))?String(d).slice(0,4):'-'; if(a) o[y]=(o[y]||0)+a; };
  (ctx.pls||[]).filter(p=>p.is_preinvest==='Y').forEach(pl=>{
    const prjs=(ctx.prjs||[]).filter(p=>p.pipeline_id===pl.pipeline_id), dropped=['포기','실주'].includes(pl.status);
    if(!prjs.length){ if(!SM_CLOSED.includes(pl.status)) waiting.push(pl); return; }
    const x={pl,prjs,paid:{},plan:{},recv:{}}, put=(done,day,ym,amt)=>{ if(!amt) return; if(done) add(x.paid,day||ym,amt); else if(!dropped) add(x.plan,day||ym,amt); };
    prjs.forEach(prj=>{ const pid=prj.project_id, pays=(ctx.payouts||[]).filter(r=>r.payout_id&&r.project_id===pid);
      (ctx.costs||[]).filter(r=>r.project_id===pid&&!String(r.cost_id||'').startsWith('NOINV-')).forEach(r=>put(!!(r.pay_actual_date||r.matched_txn_id),r.pay_actual_date||r.payment_date,r.year_month,poN(r.amount)));
      pays.filter(r=>PO_PAY.includes(r.pay_type)).forEach(r=>put(!!(r.pay_actual_date||r.matched_txn_id),r.pay_actual_date||r.payment_date,r.year_month,poCost(r)));
      if(!pays.length) poFallbackCosts([prj],ctx.est||[]).costs.forEach(r=>put(false,r.payment_date,r.year_month,poN(r.amount)));
      (ctx.revs||[]).filter(r=>r.project_id===pid&&r.is_received==='Y').forEach(r=>add(x.recv,r.recv_actual_date||r.cash_recv_date||r.year_month,poN(r.tax_invoice_amt))); });
    items.push(x);
  });
  return {items,waiting};
}
const smPick=(o,year)=>year?(o[year]||0):Object.values(o).reduce((s,v)=>s+v,0);
// 한 해(또는 전체)의 누계. limit: 설정의 연간 한도 글자(빈 값이면 정하지 않음)
function smPreTotal(pre,year,limit){
  const list=pre.items.map(x=>({pl:x.pl,prjs:x.prjs,paid:smPick(x.paid,year),plan:smPick(x.plan,year),recv:smPick(x.recv,year)})).filter(x=>x.paid||x.plan||x.recv||!year);
  const t=k=>list.reduce((s,x)=>s+x[k],0), L=String(limit??'').replace(/,/g,'').trim(), lim=year&&L!==''&&Number(L)>0?Number(L):null, paid=t('paid'), plan=t('plan');
  return {list,paid,plan,recv:t('recv'),limit:lim,pct:lim?Math.round(paid/lim*1000)/10:null,left:lim?lim-paid:null,over:!!lim&&paid>lim,willOver:!!lim&&paid<=lim&&paid+plan>lim};
}
// 고를 수 있는 연도: 손익의 달과 선투자 지급의 해, 그리고 올해
function smYears(items,pre,thisYear){
  const s=new Set([String(thisYear)]); (items||[]).forEach(i=>i.pn.months.forEach(m=>{ if(/^\d{4}-/.test(m.ym)) s.add(m.ym.slice(0,4)); }));
  ((pre&&pre.items)||[]).forEach(x=>[x.paid,x.plan].forEach(o=>Object.keys(o).forEach(y=>{ if(/^\d{4}$/.test(y)) s.add(y); }))); return [...s].sort().reverse();
}
if(typeof module!=='undefined'&&module.exports) module.exports={smStd,smBelow,smCheck,smReasonOf,smReasonHist,smYearPart,smGroup,smPreinvest,smPreTotal,smYears,smRate,smPct,SM_REASON};
