// HFC payout.js v2.9.111 — 지급 스케줄(S15) 도메인 계산(SSOT, DOM 무관 순수 함수)
// 근거: 지급 스케줄 설계서 v0.3(2026-10-26 승인, Phase 1). 계산서 없는 지급(사업소득·급여·기타경비)을 월·사람별 행으로 저장하고,
//       원천세·4대보험 납부도 별도 행으로 만든다. 자금수지·월마감 리포트·지급 스케줄 화면이 이 모듈 하나를 공유한다.
// 의존: calc.js(monthlyAmounts·monthlyProfile·calcOpt·ymList·pad2·mmTotal)
// 행 종류(pay_type): 급여 / 사업소득 / 기타경비 = 본인(또는 거래처) 지급, 원천세 / 4대보험 = 납부.
//   현금 = 지급 행은 net_amt, 납부 행은 gross_amt.  회사 비용 = gross + employer(급여) / gross(사업소득·기타경비).

const PO_PAY=['급여','사업소득','기타경비'], PO_REMIT=['원천세','4대보험'];
const PO_CODE={'급여':'SAL','사업소득':'BIZ','기타경비':'ETC','원천세':'TAX','4대보험':'INS'};
const PO_BIZ_TAG='사업소득형:세전';          // 견적 memo — 세전 입력(새 방식). 'S12 memo=사업소득형'은 공제 후 입력(기존)
const PO_RULE_KEYS={'급여':'payout_pay_salary','사업소득':'payout_pay_biz','기타경비':'payout_pay_etc','원천세':'payout_remit_tax','4대보험':'payout_remit_ins','고용산재':'payout_remit_insbiz'};
const poN=v=>{ const n=parseInt(String(v??'').replace(/,/g,''),10); return isNaN(n)?0:n; };
const poPad=n=>String(n).padStart(2,'0');

// 규칙 문자열 '월오프셋:일' → {off,day}. 값이 없거나 형식이 틀리면 기본(익월 10일)
function poRule(settings,payType){
  const raw=String(((settings||{})[PO_RULE_KEYS[payType]])??'');
  const m=/^([01]):(\d{1,2})$/.exec(raw)||/^([01]):(\d{1,2})$/.exec(PO_REMIT.includes(payType)?'0:10':'1:10');
  return {off:+m[1],day:+m[2]};
}
// 'YYYY-MM' + 규칙 → 'YYYY-MM-DD' (일이 그 달 말일보다 크면 말일, 99=말일)
function poDate(ym,rule){
  const [y,m]=String(ym).split('-').map(Number); const d=new Date(y,m-1+rule.off,1);
  const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
  const day=rule.day===99?last:Math.min(rule.day,last);
  return `${d.getFullYear()}-${poPad(d.getMonth()+1)}-${poPad(day)}`;
}
// 사업소득 원천징수 — 소득세(10원 미만 절사) + 지방소득세(소득세의 10%, 원 단위 절사). 세율은 「지급일」 기준(소득세법 제129조 제1항 제3호, 2027-01-01 이후 지급분 2%).
// 세율 이력(소득세율 %, 지방소득세 포함 시 ×1.1): 시행일 이후 지급분에 적용. 새 개정은 이 표에 한 줄만 추가한다(SSOT).
const PO_BIZ_RATES=[{from:'0000-01-01',inc:3},{from:'2027-01-01',inc:2}];
// 지급일(YYYY-MM-DD)에 적용되는 이력 한 줄. 지급일이 없거나 형식이 틀리면 가장 최근 세율
function poBizRateRow(payDate){
  const d=String(payDate||'').slice(0,10); let r=PO_BIZ_RATES[PO_BIZ_RATES.length-1];
  if(/^\d{4}-\d{2}-\d{2}$/.test(d)){ r=PO_BIZ_RATES[0]; PO_BIZ_RATES.forEach(x=>{ if(d>=x.from) r=x; }); }
  return r;
}
// 화면 표시용: 지방소득세 포함 세율(예 '3.3%', '2.2%')
function poBizRateLabel(payDate){ return (poBizRateRow(payDate).inc*1.1).toFixed(1)+'%'; }
// ── v3.17.1: 사업소득자 고용·산재보험(노무제공자) — 2027년 법 개정 대응 설계서 v0.1 §4-2 ──
// 사업소득 행의 memo가 PO_INS_TAG이면 「고용·산재 적용」. 본인 부담분은 ins_emp_amt(실지급에서 공제), 회사 부담분은 employer_amt(원가에 추가)에 둔다.
// 월 보수액 = 세전 × (1 − 경비공제율). 보험료는 보수액 × 요율, 본인:회사 = 1/2씩(본인 부담분 절사, 나머지는 회사). 보수액이 적용 제외 기준 미만이면 0.
const PO_INS_TAG='고용산재';
const poInsOn=r=>!!r&&r.pay_type==='사업소득'&&r.memo===PO_INS_TAG;
function poInsParams(st){
  const n=(k,d)=>{ const v=parseFloat(String(((st||{})[k])??'')); return isNaN(v)?d:v; };
  return {ei:n('lab_ins_ei_rate',1.6), ia:n('lab_ins_ia_rate',5.6), exp:n('lab_ins_expense',15.7), min:n('lab_ins_min',800000), from:String((st||{}).lab_ins_from||'2027-01-01').slice(0,10)};
}
function poBizIns(gross,st){
  const p=poInsParams(st), g=Math.round(+gross||0);
  const base=Math.floor(g*(1000-Math.round(p.exp*10))/1000);
  if(base<=0||base<p.min) return {base,ei:0,ia:0,emp:0,co:0,excluded:true};
  const ei=Math.floor(base*Math.round(p.ei*100)/10000), ia=Math.floor(base*Math.round(p.ia*10)/10000);
  const eiE=Math.floor(ei/2), iaE=Math.floor(ia/2);
  return {base,ei,ia,emp:eiE+iaE,co:(ei-eiE)+(ia-iaE),excluded:false};
}
// 적용 행의 본인·회사 부담분과 실지급액을 다시 계산한다(적용 행이 아니면 아무것도 하지 않는다). 결과 객체를 돌려준다.
function poInsApply(r,st){
  if(!poInsOn(r)) return null;
  const t=poBizIns(poN(r.gross_amt),st); r.ins_emp_amt=t.emp; r.employer_amt=t.co;
  r.net_amt=poN(r.gross_amt)-poN(r.withheld_amt)-t.emp; return t;
}
function poBizTax(gross,payDate){
  const g=Math.round(+gross||0), rate=poBizRateRow(payDate).inc; const inc=Math.floor(g*rate/1000)*10; const loc=Math.floor(inc*0.1);
  return {inc,loc,w:inc+loc,net:g-inc-loc,rate};
}
// 실지급액(공제 후)에서 세전 금액 역산 제안 — 기존 입력을 세전으로 바꿀 때의 제안값
function poGrossFromNet(net,payDate){
  const n=Math.round(+net||0); if(n<=0) return 0; let g=Math.round(n/(1-poBizRateRow(payDate).inc*0.011)), best=g, bd=Infinity;
  for(let x=g-100;x<=g+100;x++){ const d=Math.abs(poBizTax(x,payDate).net-n); if(d<bd||(d===bd&&x>best)){ bd=d; best=x; } }   // v3.17.0: 같은 실지급액이 되는 세전 금액이 여러 개면 가장 큰 값(둥근 금액)을 제안
  return best;
}
// 견적 항목이 계산서 없는 지급인가 (input.html·cashflow.html의 isInvoiceType의 반대)
function poIsNonInvoice(e){
  if(!e||e.comp_type==='_EMPTY') return false;
  if(e.comp_type==='인건비') return !!(e.memo&&e.memo!=='');
  return String(e.memo||'').startsWith('_NOINVOICE_');
}
function poHash(s){ let h=5381; const t=String(s); for(let i=0;i<t.length;i++) h=((h<<5)+h+t.charCodeAt(i))>>>0; return h.toString(36).slice(0,5); }
// 급여형 memo '급여형[2]|{...}' → {months:{YYYY-MM:회사총액}, detail:{YYYY-MM:{g,w,i,e,s}}|null}
function poParseSalary(memo){
  const part=String(memo||'').split('|').slice(1).join('|'); let obj={};
  if(part){ try{ obj=JSON.parse(part)||{}; }catch(err){ obj={}; } }
  const months={}; Object.keys(obj).forEach(k=>{ if(/^\d{4}-\d{2}$/.test(k)) months[k]=poN(obj[k]); });
  const detail=(obj._d&&typeof obj._d==='object')?obj._d:null;
  return {months,detail};
}
function poMakeRow(base,type,ym,person,estItem,amt,status,memo,settings,payDate){
  const r={payout_id:`PO-${base.project_id}-${ym}-${PO_CODE[type]}-${poHash(estItem)}`,project_id:base.project_id,year_month:ym,pay_type:type,person_name:person,est_item:estItem,
    gross_amt:0,withheld_amt:0,ins_emp_amt:0,employer_amt:0,net_amt:0,payment_date:payDate||'',est_status:status||'추정',date_edited:'',memo:memo||'',matched_txn_id:'',pay_actual_date:'',updated_at:''};
  Object.assign(r,amt); return r;
}
// 지급 행(src)에 딸린 납부 행 한 줄 — 지급일은 지급한 달 기준 규칙(기본 익월 10일)
function poRemitRow(src,type,amount,settings){
  const ym=src.year_month, bizIns=(type==='4대보험'&&src.pay_type==='사업소득');   // 사업소득자 고용·산재 납부는 지급한 달의 다음 달 기본
  const pd=poDate(String(src.payment_date||poDate(ym,poRule(settings,src.pay_type))).slice(0,7),poRule(settings,bizIns?'고용산재':type));
  return poMakeRow({project_id:src.project_id},type,ym,(bizIns?'고용·산재':type)+' 납부 · '+src.person_name,src.est_item,{gross_amt:amount,net_amt:amount},src.est_status,'',settings,pd);
}
// 견적(S12 행들)에서 한 프로젝트의 계산서 없는 지급 행을 만든다. prj: {project_id,start_date,end_date}
function poGenerate(prj,items,settings){
  const rows=[], used={};
  const keyOf=(name,tag)=>{ const k=`${name}|${tag}`; used[k]=(used[k]||0)+1; return used[k]>1?`${k}#${used[k]}`:k; };
  const addRemit=(src,type,ym,amount)=>{ if(amount) rows.push(poRemitRow(src,type,amount,settings)); };
  (items||[]).filter(poIsNonInvoice).forEach(e=>{
    const person=e.item_name||'';
    if(e.comp_type==='인건비'&&String(e.memo).startsWith('급여형')){
      const est=keyOf(person,'급여형'), sal=poParseSalary(e.memo);
      Object.keys(sal.months).sort().forEach(ym=>{
        const d=sal.detail&&sal.detail[ym];
        const g=d?poN(d.g):sal.months[ym], w=d?poN(d.w):0, i=d?poN(d.i):0, em=d?poN(d.e):0;
        if(!g&&!w&&!i&&!em) return;
        const row=poMakeRow(prj,'급여',ym,person,est,{gross_amt:g,withheld_amt:w,ins_emp_amt:i,employer_amt:em,net_amt:g-w-i},(d&&d.s)||'추정',d?'':'기존 입력(회사 총액)',settings,poDate(ym,poRule(settings,'급여')));
        rows.push(row); addRemit(row,'원천세',ym,w); addRemit(row,'4대보험',ym,i+em);
      });
    } else if(e.comp_type==='인건비'){        // 사업소득형 (세전 또는 기존 공제 후)
      const gross=String(e.memo)===PO_BIZ_TAG, est=keyOf(person,'사업소득형');
      const st=e.start_date||prj.start_date, en=e.end_date||prj.end_date;
      monthlyAmounts(poN(e.buy_price),st,en,calcOpt(e,'buy_price')).forEach(x=>{
        const ym=`${x.y}-${poPad(x.m)}`, pd=poDate(ym,poRule(settings,'사업소득')), t=gross?poBizTax(x.amount,pd):{w:0,net:x.amount};   // v3.17.0: 세율은 지급일 기준
        const row=poMakeRow(prj,'사업소득',ym,person,est,{gross_amt:x.amount,withheld_amt:t.w,net_amt:t.net},'추정',gross?'':'기존 입력(공제 후)',settings,pd);
        rows.push(row); addRemit(row,'원천세',ym,t.w);
      });
    } else {                                   // 계산서 없는 기타경비
      const est=keyOf(person,'기타경비'), byM=monthlyProfile([e],'buy_price',prj.start_date,prj.end_date);
      Object.keys(byM).sort().forEach(ym=>{ const a=Math.round(byM[ym]); if(!a) return;
        rows.push(poMakeRow(prj,'기타경비',ym,person,est,{gross_amt:a,net_amt:a},'추정','',settings,poDate(ym,poRule(settings,'기타경비')))); });
    }
  });
  return rows;
}
const poAmtKeys=['gross_amt','withheld_amt','ins_emp_amt','employer_amt','net_amt'];
const poLocked=r=>r.est_status==='확정'||!!r.pay_actual_date||!!r.matched_txn_id;
// 이미 저장된 행(existing, 한 프로젝트)과 새로 만든 행(generated)을 합친다.
// 확정·지급완료·대사된 행은 덮어쓰지 않고(금액이 달라졌으면 changedLocked로 알림), 지급일을 직접 고친 행은 지급일을 유지한다.
// 견적에서 사라진 기존 행은 지우지 않고 orphans로 알린다.
function poMerge(existing,generated,settings){
  const byId=Object.fromEntries((existing||[]).map(r=>[r.payout_id,r])); const seen=new Set();
  const out=[], stat={added:0,updated:0,kept:0,changedLocked:[],orphans:[]};
  // v3.17.1: 고용·산재 적용 사업소득 행에 딸린 납부 행(4대보험)은 견적에서 만들지 않으므로 「견적에 없음」으로 보지 않는다
  const insKeep=new Set((existing||[]).filter(poInsOn).map(r=>r.payout_id.replace('-BIZ-','-INS-')));
  generated.forEach(g=>{
    seen.add(g.payout_id); const ex=byId[g.payout_id];
    if(!ex){ out.push(g); stat.added++; return; }
    const diff=poAmtKeys.some(k=>poN(ex[k])!==poN(g[k]))&&!poInsOn(ex);
    if(poLocked(ex)){ out.push(ex); stat.kept++; if(diff) stat.changedLocked.push(ex.payout_id); return; }
    const n={...ex,...g,payment_date:ex.date_edited==='Y'?ex.payment_date:g.payment_date,date_edited:ex.date_edited,est_status:ex.est_status||g.est_status,
      matched_txn_id:ex.matched_txn_id,pay_actual_date:ex.pay_actual_date,updated_at:ex.updated_at};
    if(poInsOn(ex)){ n.memo=ex.memo; poInsApply(n,settings); }   // 고용·산재 적용 표시와 보험료를 유지
    const changed=poAmtKeys.some(k=>poN(ex[k])!==poN(n[k]))||n.payment_date!==ex.payment_date||n.memo!==ex.memo;
    out.push(changed?n:ex); if(changed) stat.updated++; else stat.kept++;
  });
  (existing||[]).forEach(r=>{ if(!seen.has(r.payout_id)){ out.push(r); if(!insKeep.has(r.payout_id)) stat.orphans.push(r.payout_id); } });
  return {rows:out,...stat};
}
// 한 행의 실제 현금(자금수지·리포트 기준): 지급 행=실지급액, 납부 행=납부액
function poCash(r){ return PO_REMIT.includes(r.pay_type)?poN(r.gross_amt):poN(r.net_amt); }
// 한 행의 회사 비용(손익 기준): 급여=세전+회사부담, 사업소득·기타경비=세전. 납부 행은 비용에서 이미 계산되므로 0
function poCost(r){ if(PO_REMIT.includes(r.pay_type)) return 0; return poN(r.gross_amt)+((r.pay_type==='급여'||r.pay_type==='사업소득')?poN(r.employer_amt):0); }
// 지급 스케줄 행 → 자금수지의 planCost 항목(NOINV- 접두어를 써서 부가세를 곱하지 않는 기존 규칙을 그대로 탄다)
function poToPlanCosts(rows,okPrj){
  return (rows||[]).filter(r=>r.payout_id&&(!okPrj||okPrj.has(r.project_id))&&poCash(r)).map(r=>({
    cost_id:'NOINV-'+r.payout_id,project_id:r.project_id,year_month:r.year_month,
    cost_type:PO_REMIT.includes(r.pay_type)?r.pay_type+' 납부':r.pay_type+' 지급(계산서없음)',person_name:r.person_name||'',
    unit_price:'',mm:'',amount:poCash(r),payment_date:r.payment_date||'',
    memo:'지급 스케줄('+(r.est_status||'추정')+')',vat_amt:0,invoice_plan_date:'',invoice_date:'',
    matched_txn_id:r.matched_txn_id||'',pay_actual_date:r.pay_actual_date||'',_po:r}));
}
// 지급 스케줄이 없는 프로젝트용 안전장치 — 기존(v2.9.46) 방식: 견적에서 프로젝트·월 합계를 계산, 지급일 익월 10일. 반환 {costs, projects:[project_id]}
function poFallbackCosts(prjList,estAll){
  const costs=[], projects=[];
  (prjList||[]).forEach(prj=>{
    const items=(estAll||[]).filter(e=>e.pipeline_id===prj.pipeline_id&&poIsNonInvoice(e));
    if(!items.length) return;
    const byM=monthlyProfile(items,'buy_price',prj.start_date,prj.end_date); let any=false;
    Object.keys(byM).forEach(ym=>{
      if(!byM[ym]) return; any=true;
      const [yy,mm]=ym.split('-').map(Number); const nm=new Date(yy,mm,10);
      costs.push({cost_id:`NOINV-${prj.project_id}-${ym}`,project_id:prj.project_id,year_month:ym,cost_type:'인건비(계산서없음)',person_name:'',unit_price:'',mm:'',amount:Math.round(byM[ym]),
        payment_date:`${nm.getFullYear()}-${poPad(nm.getMonth()+1)}-10`,memo:'견적 기준 자동계산(계산서없음, 전월 근무분 당월 10일 지급) — 지급 스케줄 미생성',vat_amt:0,invoice_plan_date:'',invoice_date:'',matched_txn_id:'',pay_actual_date:''});
    });
    if(any) projects.push(prj.project_id);
  });
  return {costs,projects};
}
// 자금수지·리포트 공용: 계산서 없는 지급 계획 전체. 지급 스케줄 행이 있는 프로젝트는 그 행을, 없는 프로젝트는 견적 계산(안전장치)을 쓴다.
function poBuildPlan(prjList,estAll,payoutRows,okPrj){
  const have=new Set((payoutRows||[]).filter(r=>r.payout_id).map(r=>r.project_id));
  const fb=poFallbackCosts((prjList||[]).filter(p=>(!okPrj||okPrj.has(p.project_id))&&!have.has(p.project_id)),estAll);
  return {costs:[...poToPlanCosts(payoutRows,okPrj),...fb.costs],fallbackProjects:fb.projects};
}

// ───────── 프로젝트 손익 (프로젝트 손익 개정 설계서 v0.1, v3.14.0) ─────────
// 원가 = 세금계산서 매입(S05 공급가) + 계산서 없는 지급(S15: 사업소득·기타경비=세전, 급여=세전+회사부담). 원천세·4대보험 납부 행은 비용에서 이미 계산되므로 제외(poCost).
// 기준월 = 귀속월(year_month). 실적 = 입금완료 매출 / 지급완료(pay_actual_date 또는 통장 대사) 원가.
// 지급 스케줄이 없는 프로젝트는 견적 계산(poFallbackCosts)을 「견적 기준」으로 쓰고 실적은 0.
// 입력 ctx={revs,costs,payouts,est,okPrj?}. 반환 {rev,cost,parts,estShare,months,fallback,estBuy,...}
const PNL_PARTS=['세금계산서 매입','사업소득','급여','기타경비','견적 기준(지급 스케줄 미생성)'];
function poProjectPnL(prj,ctx){
  const pid=prj.project_id, c=ctx||{};
  const mk=()=>({plan:0,act:0,est:0});
  const parts={}; PNL_PARTS.forEach(k=>parts[k]=mk());
  const months={};
  const mo=ym=>(months[ym]=months[ym]||{ym,planRev:0,planCost:0,actRev:0,actCost:0});
  const out={plan:{rev:0,cost:0},act:{rev:0,cost:0}};
  (c.revs||[]).filter(r=>r.project_id===pid).forEach(r=>{
    const a=poN(r.tax_invoice_amt), m=mo(r.year_month||'-');
    out.plan.rev+=a; m.planRev+=a;
    if(r.is_received==='Y'){ out.act.rev+=a; m.actRev+=a; }
  });
  const addCost=(part,ym,amt,paid,estimated)=>{
    const p=parts[part], m=mo(ym||'-');
    p.plan+=amt; m.planCost+=amt; out.plan.cost+=amt;
    if(paid){ p.act+=amt; m.actCost+=amt; out.act.cost+=amt; }
    if(estimated) p.est+=amt;
  };
  (c.costs||[]).filter(r=>r.project_id===pid&&!String(r.cost_id||'').startsWith('NOINV-')).forEach(r=>
    addCost('세금계산서 매입',r.year_month,poN(r.amount),!!(r.pay_actual_date||r.matched_txn_id),false));
  const pays=(c.payouts||[]).filter(r=>r.payout_id&&r.project_id===pid);
  pays.forEach(r=>{
    const amt=poCost(r); if(!amt) return;
    const part=PO_PAY.includes(r.pay_type)?r.pay_type:null; if(!part) return;
    addCost(part,r.year_month,amt,!!(r.pay_actual_date||r.matched_txn_id),r.est_status!=='확정');
  });
  let fallback=false;
  if(!pays.length){
    const fb=poFallbackCosts([prj],c.est||[]);
    if(fb.costs.length){ fallback=true;
      fb.costs.forEach(r=>addCost('견적 기준(지급 스케줄 미생성)',r.year_month,poN(r.amount),false,true)); }
  }
  const items=(c.est||[]).filter(e=>e.pipeline_id===prj.pipeline_id);
  const estBuy=items.reduce((s,e)=>s+(e.comp_type==='인건비'?laborAmt(e,'buy_price'):(poN(e.qty)||1)*poN(e.buy_price)),0);
  const estSell=items.reduce((s,e)=>s+(e.comp_type==='인건비'?laborAmt(e,'unit_price'):(poN(e.qty)||1)*poN(e.unit_price)),0);
  const fin=o=>{ o.profit=o.rev-o.cost; o.margin=o.rev?Math.round(o.profit/o.rev*1000)/10:0; return o; };
  const monthList=Object.keys(months).sort().map(k=>{ const m=months[k]; m.planProfit=m.planRev-m.planCost; m.actProfit=m.actRev-m.actCost; return m; });
  const estimated=Object.values(parts).reduce((s,p)=>s+p.est,0);
  return {plan:fin(out.plan),act:fin(out.act),parts,months:monthList,fallback,hasItems:items.length>0,estBuy,estSell,
    estimatedCost:estimated,estimatedPct:out.plan.cost?Math.round(estimated/out.plan.cost*100):0,
    costDiff:out.plan.cost-estBuy,
    payRatio:out.plan.cost?Math.round(out.act.cost/out.plan.cost*100):0,
    recvRatio:out.plan.rev?Math.round(out.act.rev/out.plan.rev*100):0};
}

// v3.17.0: 사업소득 행의 원천세가 지급일 기준 세율과 다른지 점검. 다르면 맞춘 값을 돌려준다(기존 입력(공제 후)·원천세 0 행은 대상 아님).
function poBizRateFix(r){
  if(!r||r.pay_type!=='사업소득'||!poN(r.gross_amt)||!poN(r.withheld_amt)||!r.payment_date) return null;
  const t=poBizTax(poN(r.gross_amt),r.payment_date);
  return t.w===poN(r.withheld_amt)?null:{w:t.w,net:poN(r.gross_amt)-t.w-poN(r.ins_emp_amt),rate:t.rate};
}
