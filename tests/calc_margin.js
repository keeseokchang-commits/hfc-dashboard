// tests/calc_margin.js — 견적 이익 기준 비교 · 분야별 · 통로별 손익 · 선투자 누계의 계산(js/sales-margin.js) 단독 시험.
// v5.7.0(활용·개선 설계안 v0.1 §4 Phase 2, AT-MG-01 ~ 15). 이름과 금액은 모두 시험용이다. 사용: node tests/calc_margin.js
const fs=require('fs'), path=require('path'), vm=require('vm'); let pass=0, fail=0; const chk=(c,m,x)=>{ console.log((c?'ok   ':'FAIL ')+m+(c||x===undefined?'':' — '+JSON.stringify(x).slice(0,400))); c?pass++:fail++; };
const box={console,document:{addEventListener(){}},setTimeout}; vm.createContext(box);
const src=['schema','common','calc','payout','sales-class','sales-margin'].map(f=>fs.readFileSync(path.join(__dirname,'../js/'+f+'.js'),'utf8').replace(/if\(typeof module[\s\S]*$/,'')).join('\n');
const M=vm.runInContext('(()=>{'+src+'\nreturn {smStd,smCheck,smReasonOf,smReasonHist,smGroup,smPreinvest,smPreTotal,smYears,poProjectPnL,SM_REASON};})()',box);
// ── 기준 비교 ──
const ck=(sell,cost,sector,o={})=>M.smCheck({sell,cost,sector,pre:'N',status:'기회',std:{},...o});
chk([ck(1000,901,'금융'),ck(1000,900,'금융'),ck(10000,9004,'금융'),ck(10000,9006,'금융')].map(x=>x.state).join()==='low,ok,ok,low','AT-MG-01 금융 경계: 9.9% 미달, 10.0% 통과, 9.96%는 화면의 10.0%로 통과, 9.94%는 9.9%로 미달');
chk(ck(1000,901,'일반 기업').state==='low'&&ck(1000,900,'일반 기업').state==='ok','AT-MG-02 일반 기업도 10%');
chk([ck(1000,999,'공공'),ck(1000,1000,'공공'),ck(1000,1001,'공공')].map(x=>x.state).join()==='ok,low,low','AT-MG-03 공공은 이익이 0원 이하일 때만 미달(1원 이익은 통과)');
let c=ck(100000000,93200000,'금융'); chk(c.text==='금융 기준 10%보다 3.2%p 낮습니다. 사유를 적으면 저장할 수 있습니다.'&&c.need&&c.label==='이익률 6.8% · 금융 기준 10%','AT-MG-04 설계안의 알림 문구와 같다',c);
c=ck(1000,1200,'공공'); chk(c.text.startsWith('이익이 -200원입니다.')&&c.need,'공공 손실 문구',c.text);
c=ck(1000,1200,'금융',{pre:'Y'}); chk(c.state==='pre'&&!c.need&&c.text.includes('선투자 누계'),'AT-MG-05 선투자는 비교하지 않음');
chk(ck(1000,990,'').state==='nosector'&&!ck(1000,990,'').need&&ck(0,0,'금융',{empty:true}).state==='empty','분야가 없거나 견적이 비면 비교하지 않음');
chk(['종료','포기','실주'].every(s=>{ const x=ck(1000,990,'금융',{status:s}); return x.state==='low'&&!x.need&&x.text.includes(s); })&&ck(1000,990,'금융',{status:'계약'}).need,'AT-MG-06 종결된 사업은 사유 없이도 저장');
c=ck(1,5000000,'공공'); chk(c.state==='low'&&c.text.includes('선투자')&&c.text.includes('사업기회')&&ck(0,500,'금융').text.includes('매출 없이'),'매출 없이 비용만 있으면 선투자 표시를 안내',c.text);
chk(M.smStd('금융',{margin_finance:'12.5'})===12.5&&M.smStd('금융',{margin_finance:''})===10&&M.smStd('공공',{margin_public:'0'})===0&&ck(1000,870,'금융',{std:{margin_finance:'12.5'}}).state==='ok'&&ck(1000,980,'공공',{std:{margin_public:'3'}}).text.startsWith('공공 기준 3%보다 1.0%p'),'AT-MG-07 설정에서 바꾼 기준을 따른다');
// ── 사유 ──
const H=[{hist_id:'H-2027-009',pipeline_id:'P1',target:M.SM_REASON,new_value:'둘째',reason:'이익률 6.8% · 금융 기준 10%',changed_at:'2027-01-02 10:00'},{hist_id:'H-2027-010',pipeline_id:'P2',target:M.SM_REASON,new_value:'다른 사업'},{hist_id:'H-2026-003',pipeline_id:'P1',target:M.SM_REASON,new_value:'첫째'},{hist_id:'H-2027-999',pipeline_id:'P1',target:'견적매출합계',new_value:'1'}];
chk(M.smReasonOf(H,'P1').text==='둘째'&&M.smReasonOf(H.concat({hist_id:'H-2027-1000',pipeline_id:'P1',target:M.SM_REASON,new_value:''}),'P1').text===''&&M.smReasonOf([],'P1').text==='','AT-MG-08 가장 나중에 적은 사유가 유효, 지우면 없음(1,000번을 넘어도 순서가 맞다)');
const low=ck(100,94,'금융'), okc=ck(100,80,'금융'), cur={text:'둘째',label:low.label};
chk(M.smReasonHist('P1',cur,'둘째',low)===null&&M.smReasonHist('P1',cur,' 고침 ',low).newv==='고침'&&M.smReasonHist('P1',{text:'둘째',label:'이전'},'둘째',low).reason===low.label&&M.smReasonHist('P1',cur,'둘째',okc).newv===''&&M.smReasonHist('P1',{text:'',label:''},'',okc)===null&&M.smReasonHist('P1',cur,'둘째',ck(1,2,'')) ===null,'AT-MG-09 이력: 같으면 추가하지 않고, 고치거나 이익률이 달라지면 추가, 기준에 맞으면 해제, 비교할 수 없으면 그대로');
// ── 분야별 · 통로별 ──
const inds=[{id:'I1',name:'가업종',sector:'금융'},{id:'I2',name:'나업종',sector:'공공'},{id:'I3',name:'다업종',sector:'일반 기업'},{id:'I4',name:'라업종',sector:''}], parties=[{party_id:'R1',name:'가통로'},{party_id:'R2',name:'나통로'}], ref={inds,parties,std:{}};
const pls=[], prjs=[], revs=[], costs=[], payouts=[]; let seed=7; const rnd=n=>{ seed=(seed*1103515245+12345)%2147483648; return seed%n; };
for(let i=1;i<=40;i++){ const st=['수주','계약','종료','포기','실주'][i%5], id='P'+i; pls.push({pipeline_id:id,opportunity:'사업'+i,status:st,industry:['I1','I2','I3','I4',''][rnd(5)],route_party_id:['R1','R2',''][rnd(3)],is_preinvest:i%8===0?'Y':'N'}); prjs.push({project_id:'J'+i,project_name:'프로젝트'+i,pipeline_id:id,start_date:'2026-11-01',end_date:'2027-03-31'});
  for(const ym of ['2026-11','2026-12','2027-01','2027-02']){ if(rnd(4)) revs.push({project_id:'J'+i,year_month:ym,tax_invoice_amt:String(1000001+rnd(9000000)),is_received:rnd(2)?'Y':'N',recv_actual_date:ym+'-28'}); if(i%7&&rnd(4)) costs.push({cost_id:'C'+i+ym,project_id:'J'+i,year_month:ym,amount:String(900001+rnd(8000000)),payment_date:ym+'-25',pay_actual_date:rnd(2)?ym+'-27':''}); if(i%7&&!rnd(3)) payouts.push({payout_id:'O'+i+ym,project_id:'J'+i,year_month:ym,pay_type:['급여','사업소득','원천세'][rnd(3)],gross_amt:String(500003+rnd(900000)),employer_amt:String(rnd(90001)),net_amt:'1',est_status:'확정',payment_date:ym+'-10',pay_actual_date:rnd(2)?ym+'-10':''}); } }
const ctx={revs,costs,payouts,est:[]}, items=prjs.map(p=>({prj:p,pl:pls.find(x=>x.pipeline_id===p.pipeline_id)})).filter(x=>['수주','계약','종료'].includes(x.pl.status)).map(x=>({...x,pn:M.poProjectPnL(x.prj,ctx)}));
const S=(a,f)=>a.reduce((s,x)=>s+f(x),0); let bad=[];
for(const by of ['sector','route']) for(const basis of ['plan','act']) for(const year of ['','2026','2027']){ const d=M.smGroup(items,{by,basis,year,ref}), mine=f=>S(items,i=>year?S(i.pn.months.filter(m=>m.ym.startsWith(year)),m=>m[(basis==='plan'?'plan':'act')+f]):i.pn[basis][f.toLowerCase()]);
  if(d.total.rev!==mine('Rev')||d.total.cost!==mine('Cost')||S(d.groups,g=>g.rev)!==d.total.rev||S(d.groups,g=>g.cost)!==d.total.cost||S(d.groups,g=>g.profit)!==d.total.profit||S(d.groups,g=>g.n)!==d.total.n||d.groups.some(g=>S(g.list,x=>x.profit)!==g.profit)) bad.push([by,basis,year]); }
chk(!bad.length,'AT-MG-10 완료 기준: 분야별 · 통로별 합계 = 프로젝트별 손익의 합(원 단위, 12가지 조합)',bad);
chk(['rev','cost'].every(k=>M.smGroup(items,{by:'sector',basis:'plan',year:'',ref}).total[k]===['2026','2027'].reduce((s,y)=>s+M.smGroup(items,{by:'sector',basis:'plan',year:y,ref}).total[k],0)),'연도별 합계를 더하면 전체 기간과 같다');
let d=M.smGroup(items,{by:'sector',basis:'plan',year:'',ref}); chk(d.groups.map(g=>g.name).join()==='금융,공공,일반 기업,분야 미지정,외부 비용 없음,선투자','AT-MG-11 줄 순서: 분야, 분야 미지정, 외부 비용 없음, 선투자',d.groups.map(g=>g.name));
chk(d.groups.find(g=>g.kind==='pre').list.every(x=>pls.find(p=>p.pipeline_id===x.prj.pipeline_id).is_preinvest==='Y')&&d.groups.filter(g=>g.kind==='normal').every(g=>g.list.every(x=>pls.find(p=>p.pipeline_id===x.prj.pipeline_id).is_preinvest!=='Y'))&&d.groups.find(g=>g.kind==='direct').cost===0,'선투자와 외부 비용이 없는 건은 분야 줄에 섞이지 않음');
const a=items.find(i=>i.pl.industry==='I1'&&i.pl.is_preinvest!=='Y'&&i.pn.plan.cost), b0=d.groups.find(g=>g.key==='금융').profit, was=a.pl.industry; a.pl.industry='I2'; d=M.smGroup(items,{by:'sector',basis:'plan',year:'',ref}); chk(d.groups.find(g=>g.key==='금융').profit===b0-a.pn.plan.profit,'AT-MG-12 업종을 정정하면 합계가 새 분야로 이동'); a.pl.industry=was;
d=M.smGroup(items,{by:'route',basis:'plan',year:'',ref}); chk(d.groups.some(g=>g.name==='가통로')&&d.groups.some(g=>g.name==='통로 미확인')&&d.groups.every(g=>g.std===null),'통로별: 회사 이름과 통로 미확인, 기준은 붙이지 않음');
chk(M.smGroup(items,{by:'sector',basis:'plan',year:'2031',ref}).groups.length===0,'일한 달이 없는 해는 비어 있음');
// ── 선투자 누계 ──
const P2=[{pipeline_id:'A',opportunity:'가',status:'계약',is_preinvest:'Y'},{pipeline_id:'B',opportunity:'나',status:'포기',is_preinvest:'Y'},{pipeline_id:'C',opportunity:'다',status:'기회',is_preinvest:'Y'},{pipeline_id:'D',opportunity:'라',status:'계약',is_preinvest:'N'},{pipeline_id:'E',opportunity:'마',status:'실주',is_preinvest:'Y'}], J2=[{project_id:'JA',pipeline_id:'A'},{project_id:'JB',pipeline_id:'B'},{project_id:'JD',pipeline_id:'D'}];
const C2=[{cost_id:'1',project_id:'JA',year_month:'2026-12',amount:'3000000',payment_date:'2027-01-31',pay_actual_date:'2026-12-31'},{cost_id:'2',project_id:'JA',year_month:'2026-12',amount:'2000000',payment_date:'2027-01-31',pay_actual_date:'2027-01-29'},{cost_id:'3',project_id:'JA',year_month:'2027-01',amount:'1000000',payment_date:'2027-02-28',pay_actual_date:''},{cost_id:'4',project_id:'JB',year_month:'2026-11',amount:'700000',payment_date:'2026-12-31',matched_txn_id:'T1'},{cost_id:'5',project_id:'JB',year_month:'2027-01',amount:'900000',payment_date:'2027-02-28'},{cost_id:'6',project_id:'JD',year_month:'2026-11',amount:'5000000',payment_date:'2026-12-31',pay_actual_date:'2026-12-31'}];
const O2=[{payout_id:'o1',project_id:'JA',pay_type:'급여',year_month:'2026-12',gross_amt:'1000000',employer_amt:'90000',payment_date:'2027-01-10',pay_actual_date:'2027-01-10'},{payout_id:'o2',project_id:'JA',pay_type:'원천세',year_month:'2026-12',gross_amt:'50000',payment_date:'2027-01-10',pay_actual_date:'2027-01-10'}];
const pre=M.smPreinvest({pls:P2,prjs:J2,revs:[{project_id:'JA',is_received:'Y',tax_invoice_amt:'1',recv_actual_date:'2026-12-31'}],costs:C2,payouts:O2,est:[]});
const y26=M.smPreTotal(pre,'2026',''), y27=M.smPreTotal(pre,'2027','3,000,000'), all=M.smPreTotal(pre,'','3000000');
chk(y26.paid===3700000&&y26.plan===0&&y26.recv===1,'AT-MG-13 지급한 해에 모임: 일한 달이나 예정일이 아니라 지급한 날 기준, 포기한 사업의 지급분도 유지',y26);
chk(y27.paid===3090000&&y27.plan===1000000,'2027년: 급여는 회사 부담 포함, 세금 납부 줄은 중복해서 더하지 않음, 포기한 사업의 예정은 제외',y27);
chk(y26.limit===null&&y27.over&&y27.left===-90000&&y27.pct===103&&M.smPreTotal(pre,'2027','4,000,000').willOver&&all.limit===null&&all.paid===6790000,'AT-MG-14 한도: 비어 있으면 비교하지 않고, 넘으면 표시, 전체 기간에는 비교하지 않음',[y27.over,y27.left,y27.pct]);
chk(pre.waiting.map(p=>p.pipeline_id).join()==='C','프로젝트가 없는 선투자 사업기회는 따로 알림(실주는 제외)'); P2[3].is_preinvest='Y'; chk(M.smPreTotal(M.smPreinvest({pls:P2,prjs:J2,revs:[],costs:C2,payouts:O2,est:[]}),'2026','').paid===8700000,'AT-MG-15 선투자 표시를 바꾸면 누계가 다시 계산됨');
chk(M.smYears(items,pre,2028).join()==='2028,2027,2026','고를 수 있는 연도: 자료가 있는 해와 올해');
console.log(`\n${pass} 통과, ${fail} 실패`); process.exit(fail?1:0);
