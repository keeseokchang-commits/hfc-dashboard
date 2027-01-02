// HFC cmn-paste.js v5.3.1 — 인력 의뢰 「붙여넣어 채우기」: 통화 내용이나 클로드가 정리한 조건 글을 의뢰 · 요청 인력 칸으로 나눈다(순수 계산 · 저장하지 않음)
// 근거: 인력의뢰 빠른 처리 설계안 v0.1 §6.3(Phase A, 승인 2027-01-02). 사양: SPEC-23.
// 원칙: ① 확실히 읽은 것만 채우고, 읽지 못한 말은 그대로 돌려준다(추측해 채우지 않는다). ② 저장은 사용자가 화면에서 확인한 뒤 한 번 한다.
//       ③ 「단가」만 적힌 금액은 판매인지 매입인지 알 수 없으므로 채우지 않는다 — 판매 단가가 매입처 문구에 들어가는 것을 막는다.
// 두 가지 모양을 읽는다: 한 줄(「요청처, 은행 TA 고급 1명, 여의도, 2월부터 6개월, 매입 목표 1,100」)과 「항목: 값」을 줄마다 적은 글. 섞여 있어도 된다.
// 의존: 없음. ctx = {parties:[{party_id,name,aliases,roles}], roles:[], industries:[], types:[], today:'YYYY-MM-DD'}

const CP_GRADES=['특급','고급','중급','초급'];
const CP_LABELS=[   // [항목, 이름들] — 긴 이름이 먼저 걸리도록 아래에서 길이 순으로 맞춘다
  ['requester',['요청처','요청자','요청 회사','통로 회사']],['client',['최종 고객','고객사','고객']],['alias',['별칭','건명','프로젝트명','사업명']],
  ['industry',['업종']],['type',['프로젝트 유형','유형']],['role',['요청 인력','필요 인력','역할','직무','포지션','인력']],['grade',['등급']],['hc',['필요 인원','인원']],
  ['place',['근무지','근무 장소','근무 위치','장소']],['start',['투입 시기','투입 시작','투입일','시작일','시작','시기','투입']],['period',['투입 기간','계약 기간','기간']],
  ['buy',['매입 목표 단가','매입 목표','매입 단가','목표 단가','매입']],['sell',['판매 단가','고객 단가','판매']],['rate',['단가','금액']],
  ['must',['필수 기술','필수 조건','필수','기술']],['nice',['우대 기술','우대 사항','우대 조건','우대']],['age',['연령','나이']],
  ['due',['고객 회신 기한','회신 기한','고객 회신','회신']],['received',['접수 시각','접수 일시','접수']],['memo',['메모','비고','참고']]];
const CP_NAMES=CP_LABELS.flatMap(([k,ns])=>ns.map(n=>[n,k])).sort((a,b)=>b[0].length-a[0].length);
const cpRe=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'), cpLabRe=CP_NAMES.map(([n])=>cpRe(n).replace(/ /g,'\\s*')).join('|');
const CP_LABEL_COLON=new RegExp('^('+cpLabRe+')\\s*[:：=]\\s*(.*)$'), CP_LABEL_SPACE=new RegExp('^('+cpLabRe+')(?:은|는|이|가)?\\s+(.+)$');
const cpKey=n=>{ const w=String(n).replace(/\s/g,''); return (CP_NAMES.find(([x])=>x.replace(/\s/g,'')===w)||[])[1]; };
const cpNorm=s=>String(s??'').toLowerCase().replace(/\s+/g,'').replace(/\(주\)|（주）|㈜|주식회사/g,'');
const cpYm=(y,m)=>`${y}-${String(m).padStart(2,'0')}`;
function cpClean(s){ let t=String(s).replace(/\(\s*\)/g,' ').replace(/^[\s,./·|:：)\-]+|[\s,./·|:：(\-]+$/g,'').replace(/\s+/g,' '); if(t.startsWith('(')&&!t.includes(')')) t=t.slice(1); if(t.endsWith(')')&&!t.includes('(')) t=t.slice(0,-1); return t.trim(); }   // 짝이 맞는 괄호(회사 이름의 일부)는 남긴다

// 코드 이름 하나를 찾는 정규식: 영문은 낱말 단위(PM 은 PMO 안에서 찾지 않는다), 가운뎃점은 · / 빈칸을 같은 것으로 본다
function cpCodeRe(name){ const b=cpRe(name).replace(/·/g,'\\s*[·ㆍ\\/]?\\s*').replace(/ /g,'\\s*'); return new RegExp((/^[A-Za-z]/.test(name)?'(?<![A-Za-z])':'')+b+(/[A-Za-z]$/.test(name)?'(?![A-Za-z])':'(?:자(?![가-힣]))?'),'i'); }
function cpTake(text,names){ const got=[]; let t=text; names.filter(Boolean).slice().sort((a,b)=>b.length-a.length).forEach(n=>{ const re=cpCodeRe(n); if(re.test(t)){ got.push(n); t=t.replace(re,' '); } }); return {got:names.filter(n=>got.includes(n)),rest:t}; }
// 금액 → 원(월 단가). 「1,100」 · 「1100만」 · 「월 1,100만 원」 = 만원 단위, 100,000 이상이거나 「원」만 붙은 큰 수는 원 단위. 범위(1,100~1,200)는 읽지 않는다(null)
const CP_MONEY='(?:월\\s*)?(\\d[\\d,]*(?:\\.\\d+)?)\\s*(만\\s*원?|원)?(\\s*[~∼\\-]\\s*\\d)?';
function cpWon(m){ if(m[3]) return null; const n=parseFloat(m[1].replace(/,/g,'')); if(!(n>0)) return null; const man=/만/.test(m[2]||''); return Math.round(!man&&n>=100000?n:n*10000); }
// 시작 시기 → {ym,note,rest}. 연도가 없으면 오늘 이후로 가장 가까운 그 달(지난달까지는 내년)
function cpStart(text,today){
  const ty=+today.slice(0,4), tm=+today.slice(5,7); let m, t=text; const out=(y,mo,note,re)=>({ym:cpYm(y,mo),note:note||'',rest:t.replace(re,' ')});
  const tail='(?:\\s*(초순|중순|하순|초|중|말)(?=부터|시작|투입|착수|[^가-힣]|$)|\\s*(\\d{1,2})\\s*일)?\\s*(?:부터|시작|투입|착수|~)?', note=m2=>m2[3]?m2[3].replace('하순','말').replace('순',''):m2[4]?m2[4]+'일':'';
  let re=new RegExp('(20\\d{2})\\s*(?:년|[-./])\\s*(1[0-2]|0?[1-9])(?:\\s*월|(?![\\d]))'+tail.replace('\\s*(\\d{1,2})\\s*일','(?:\\s*|[-./])(\\d{1,2})(?:\\s*일|(?!\\d))')); if((m=re.exec(t))) return out(+m[1],+m[2],note(m),re);
  re=new RegExp('(내년|올해)?\\s*(?<!\\d)(1[0-2]|0?[1-9])\\s*월'+tail); if((m=re.exec(t))){ const mo=+m[2]; return out(m[1]==='내년'?ty+1:m[1]==='올해'||mo>=tm?ty:ty+1,mo,note(m),re); }
  re=/(다음\s*달|내달|이번\s*달|당월)(?:\s*(초|중|말)(?![가-힣]))?\s*(?:부터|시작|투입)?/; if((m=re.exec(t))){ const add=/다음|내달/.test(m[1])?1:0, n=ty*12+tm-1+add; return out(Math.floor(n/12),n%12+1,m[2],re); }
  re=/(즉시(?!\s*(?:연락|회신|답|확인|전달|통화))|ASAP|바로(?=\s*(?:투입|시작|착수|부터|가능|$))|최대한\s*빨리(?!\s*(?:연락|회신|답|확인|전달)))\s*(?:부터|시작|투입)?(?:\s*가능)?/i; if((m=re.exec(t))) return {ym:cpYm(ty,tm),note:/asap/i.test(m[1])?'ASAP':'즉시',rest:t.replace(re,' ')};
  return null;
}
function cpMonths(text,ym){
  let m, re=/(\d{1,3})\s*(?:개월|달)(?:\s*간)?/; if((m=re.exec(text))) return {n:+m[1],rest:text.replace(re,' ')};
  re=/(?<!\d)([1-9])\s*년(?:\s*간)?(?!\s*(?:차|이상))/; if((m=re.exec(text))) return {n:+m[1]*12,rest:text.replace(re,' ')};
  re=/(?:~|부터|에서)?\s*(?:(20\d{2})\s*년\s*)?(1[0-2]|0?[1-9])\s*월\s*(?:말|\d{1,2}일)?\s*까지/; if(ym&&(m=re.exec(text))){ const s=+ym.slice(0,4)*12+(+ym.slice(5,7))-1; let e=(m[1]?+m[1]:+ym.slice(0,4))*12+(+m[2])-1; if(!m[1]&&e<s) e+=12; if(e>=s) return {n:e-s+1,rest:text.replace(re,' ')}; }
  return null;
}
function cpDate(text,today){ let m=/(20\d{2})\s*(?:년|[-./])\s*(\d{1,2})\s*(?:월|[-./])\s*(\d{1,2})/.exec(text), y, mo, d; if(m){ y=+m[1]; mo=+m[2]; d=+m[3]; } else if((m=/(\d{1,2})\s*(?:월|[/.])\s*(\d{1,2})/.exec(text))){ y=+today.slice(0,4); mo=+m[1]; d=+m[2]; } else { const k=[['오늘',0],['내일',1],['모레',2]].find(([w])=>text.includes(w)); return k?new Date(Date.parse(today)+k[1]*86400000).toISOString().slice(0,10):''; }
  const f=yy=>{ const t=new Date(Date.UTC(yy,mo-1,d)); return t.getUTCMonth()===mo-1&&t.getUTCDate()===d?t.toISOString().slice(0,10):''; }; let r=f(y); if(r&&m.length===3&&Date.parse(r)<Date.parse(today)-180*86400000) r=f(y+1); return r; }
// 근무지: 아는 지명이 들어 있거나 건물 · 역 이름의 모양이 분명한 말만 근무지로 본다(v5.3.1 — 「요청으로」 같은 말을 도로 이름으로 읽던 결함 수정). 그 밖의 말은 읽지 못한 말로 돌려준다. 「근무지: …」로 적으면 적은 그대로 넣는다
const CP_PLACES=['여의도','강남','강동','강북','강서','관악','광진','금천','노원','도봉','동대문','동작','성동','성북','송파','양천','은평','중랑','중구','판교','을지로','상암','분당','종로','마곡','가산','구로','명동','광화문','잠실','성수','용산','송도','과천','세종','대전','부산','대구','광주','춘천','원주','강릉','서울','인천','수원','안양','평촌','동탄','기흥','용인','성남','하남','고양','부천','광명','안산','화성','평택','파주','김포','일산','마포','공덕','서초','역삼','삼성동','선릉','양재','문정','시청','충무로','서대문','목동','당산','영등포','천안','청주','전주','울산','포항','창원','제주','나주','테헤란로','세종대로','남대문','합정','홍대','신촌','사당','교대','방배','논현','신논현','압구정','청담','삼성역','디지털단지'];
const CP_ANY_RE=/^(?:재택|원격|상주)(?:근무|병행|가능)?$/;
const CP_PLACE_RE=new RegExp('^(?:'+CP_PLACES.slice().sort((a,b)=>b.length-a.length).join('|')+')(?:특별시|광역시|특별자치시|특별자치도|시|구|동|역|도)?(?:본사|본점|사옥|센터|전산센터|청사|타워|빌딩|지점|지사|캠퍼스|디지털단지|밸리|테크노밸리|근처|인근|부근|쪽|내|근무|상주)*(?:에서|에)?$');
const CP_BLDG_RE=/^(?:[가-힣A-Za-z0-9]{2,}(?:빌딩|타워|사옥|캠퍼스|전산센터|데이터센터|IT센터|IDC)|[가-힣]{2,5}역)$/i, CP_NOT_STATION=/(?:지역|영역|구역|용역|통역|번역|광역|내역|무역|방역|전역|병역|현역|주역|권역)$/;
const CP_PLACE_MORE=/^(?:본사|본점|사옥|센터|전산센터|IT센터|청사|근처|인근|부근|근무|상주|재택|병행|일대|테크노밸리|[가-힣]{2,}센터|\d{1,2}번출구|\d{1,3}층|\d{1,4}(?:-\d+)?|[가-힣]{1,3}[구동])$/;
const cpPlaceWord=w=>CP_PLACE_RE.test(w)||CP_ANY_RE.test(w)||(CP_BLDG_RE.test(w)&&!CP_NOT_STATION.test(w));
// 글에서 근무지로 확실한 부분과 나머지를 나눈다. 없으면 null
function cpPlaceIn(t){
  const w=cpClean(t).split(' ').filter(Boolean), i=w.findIndex(cpPlaceWord); if(i<0) return null; let j=i+1; while(j<w.length&&(cpPlaceWord(w[j])||CP_PLACE_MORE.test(w[j]))) j++;
  const place=w.slice(i,j).join(' ').replace(/([가-힣]{2})(?:에서|에)$/,'$1'); return place.length>40?null:{place,rest:cpClean([...w.slice(0,i),...w.slice(j)].join(' '))};
}
function cpPlace(t){ const r=cpPlaceIn(t); return !!r&&!r.rest; }
// 이름이 아니라 말(조사 · 어미로 끝나거나 이어지는 글)인가 — 회사 이름이나 기술 칸에 잘못 넣지 않기 위한 확인
const CP_TALK_END=/(?:으로|에서|에게|한테|하여|해서|하고|니다|어요|해요|라고|다고|때문에|관련|위한|대한)$/, CP_TALK_LAST=/(?:미정|협의|검토|확인|예정|필요|후|시|중|것|급함|음|함)$/;
const cpTalk=t=>{ const w=cpClean(t).split(' '); return w.length>4||w.some(x=>CP_TALK_END.test(x)||/^(?:[가-힣]+의)$/.test(x))||CP_TALK_LAST.test(w[w.length-1])&&(w.length>1||/^(?:미정|협의|검토|확인|예정|필요)/.test(w[0])); };

// text → {req, lines, requesterName, clientName, unread:[못 읽은 말], notes:[확인할 내용], missing:[빠진 항목]}
// req 의 값은 화면 칸의 값 모양(requester_party_id, end_client_party_id, end_client_name, alias, work_place, start_ym, start_note, duration_months, requester_due, received_time, memo)
// lines 의 값: {role_codes:[], grade, headcount, industry, project_type, must_skills:[], nice_skills:[], age_min, age_max, rate_sell(원), rate_buy_target(원)}
function cmnParseRequest(text,ctx){
  const c={parties:[],roles:[],industries:[],types:[],today:'2000-01-01',...(ctx||{})}, req={}, lines=[], unread=[], notes=[], com={}; let requesterName='', clientName='', lastKey='', rateN={sell:0,buy:0};
  const parties=c.parties.filter(p=>!String(p.roles||'').split(',').map(x=>x.trim()).includes('경로')&&String(p.is_active??'Y').trim()!=='N'), has=(p,r)=>String(p.roles||'').split(',').map(x=>x.trim()).includes(r);
  const names=p=>[p.name,String(p.name||'').replace(/\([^)]*\)/g,' '),(/\(([^)]{2,})\)/.exec(String(p.name||''))||[])[1],...String(p.aliases||'').split(',')].map(cpNorm).filter(x=>x.length>=2);
  const findParty=t=>{ const w=cpNorm(String(t).replace(/(?:에서|에게|으로부터|에게서|측|쪽|님|요청|의뢰)+$/,'')); return w?parties.find(p=>names(p).includes(w))||null:null; };
  const cur=()=>lines[lines.length-1];
  const setReq=(p,name)=>{ if(p){ req.requester_party_id=p.party_id; requesterName=p.name; } else if(name) requesterName=name; };
  const setCli=(p,name)=>{ if(p){ req.end_client_party_id=p.party_id; req.end_client_name=p.name; clientName=p.name; } else if(name){ req.end_client_name=name; clientName=name; } };
  const put=(k,v)=>{ if(cur()&&cur()[k]===undefined) cur()[k]=v; else if(!cur()&&com[k]===undefined) com[k]=v; else if(cur()&&com[k]===undefined) com[k]=v; };
  const money=(key,t)=>{ const m=new RegExp('^\\D{0,6}?'+CP_MONEY).exec(t), w=m?cpWon(m):null; if(w===null){ unread.push((key==='sell'?'판매 ':'매입 목표 ')+cpClean(t)); return ''; }
    const k=key==='sell'?'rate_sell':'rate_buy_target'; rateN[key]++; if(cur()) cur()[k]=w; else com[k]=w; return t.slice(m.index+m[0].length); };
  // 역할 · 등급 · 인원(업종 · 유형이 함께 적힌 경우 포함). 찾은 것이 없으면 null
  const person=(t0,force)=>{ let t=t0; const r=cpTake(t,c.roles); const g=CP_GRADES.find(x=>t.includes(x)), h=/(\d{1,2})\s*(?:명|인(?![가-힣]))/.exec(t);
    if(!force&&!(g||h||(r.got.length&&cpClean(r.rest)===''))) return null; if(!r.got.length&&!g&&!h) return null;
    t=r.rest; const o={}; if(r.got.length) o.role_codes=r.got; if(g){ o.grade=g; t=t.replace(g,' '); } if(h){ o.headcount=h[1]; t=t.replace(h[0],' '); }
    const i=cpTake(t,c.industries); if(i.got.length){ o.industry=i.got[0]; t=i.rest; } const y=cpTake(t,c.types); if(y.got.length){ o.project_type=y.got[0]; t=y.rest; } return {o,rest:t}; };
  const merge=(o)=>{ const l=cur(); const clash=!l||(o.role_codes&&l.role_codes)||(o.grade&&l.grade&&(o.role_codes||o.headcount))||(o.headcount&&l.headcount&&(o.role_codes||o.grade)); if(clash) lines.push({...o}); else Object.assign(l,o); };
  const skills=(k,t)=>{ const v=t.split(/[,、;]|\s+\/\s+|\s*·\s*/).map(cpClean).filter(Boolean); if(!v.length) return; const o=cur()&&!cur()['_'+k+'c']?cur():com; o[k]=[...(o[k]||[]),...v]; };

  function labelled(k,v){
    lastKey=k; const t=cpClean(v); if(!t) return;
    if(k==='requester') return setReq(findParty(t),t); if(k==='client') return setCli(findParty(t),t); if(k==='alias'){ req.alias=t; return; } if(k==='memo'){ req.memo=[req.memo,t].filter(Boolean).join('\n'); return; }
    if(k==='industry'){ const i=cpTake(t,c.industries); if(!i.got.length){ unread.push('업종 '+t); return; } put('industry',i.got[0]); return; } if(k==='type'){ const i=cpTake(t,c.types); if(!i.got.length){ unread.push('프로젝트 유형 '+t); return; } put('project_type',i.got[0]); return; }
    if(k==='role'){ t.split(/\s*[,，;]\s*|\s+\/\s+|\s+및\s+/).forEach(x=>{ const p=person(x,true); if(!p||(!p.o.role_codes&&!p.o.grade)){ unread.push('역할 '+x); return; } merge(p.o); const rest=free(p.rest); if(rest) unread.push(rest); }); return; }
    if(k==='grade'){ const g=CP_GRADES.find(x=>t.includes(x)); if(!g){ unread.push('등급 '+t); return; } if(cur()) cur().grade=cur().grade||g; else lines.push({grade:g}); return; }
    if(k==='hc'){ const m=/\d+/.exec(t); if(!m){ unread.push('인원 '+t); return; } if(cur()) cur().headcount=cur().headcount||m[0]; else lines.push({headcount:m[0]}); return; }
    if(k==='place'){ req.work_place=t.slice(0,100); return; }
    if(k==='start'||k==='period'){ const r=free(t); if(r) unread.push((k==='start'?'투입 시기 ':'기간 ')+r); return; }
    if(k==='buy'||k==='sell'){ const r=cpClean(money(k,t).replace(/^(?:이하|이내|까지|정도|선|\/월|\/\s*월)+/,'')); if(r) unread.push(r); return; }
    if(k==='rate'){ notes.push(`「${cpClean(v)}」이 판매 단가인지 매입 목표 단가인지 알 수 없어 채우지 않았습니다. 「매입 목표」 또는 「판매 단가」로 적거나 아래 칸에 직접 입력해 주세요.`); return; }
    if(k==='must'||k==='nice') return skills(k==='must'?'must_skills':'nice_skills',v);
    if(k==='age'){ const m=/(\d{2})\s*(?:세)?\s*[~∼-]\s*(\d{2})/.exec(t), u=/(\d{2})\s*(?:세)?\s*(이하|미만|이상)/.exec(t); if(m){ put('age_min',m[1]); put('age_max',m[2]); } else if(u) put(u[2]==='이상'?'age_min':'age_max',u[2]==='미만'?String(+u[1]-1):u[1]); else unread.push('연령 '+t); return; }
    if(k==='due'){ const d=cpDate(t,c.today); if(d) req.requester_due=d; else unread.push('회신 기한 '+t); return; }
    if(k==='received'){ const m=/(오전|오후)?\s*(\d{1,2})\s*[:시]\s*(\d{1,2})?/.exec(t); if(!m||+m[2]>23||+(m[3]||0)>59){ unread.push('접수 '+t); return; } let hh=+m[2]; if(m[1]==='오후'&&hh<12) hh+=12; if(m[1]==='오전'&&hh===12) hh=0; req.received_time=String(hh).padStart(2,'0')+':'+String(m[3]||0).padStart(2,'0'); const d=cpDate(t.replace(m[0],' '),c.today); if(d) req.received_at=d; return; }
  }
  // 이름표가 없는 말에서 시기 · 기간을 빼고 남은 글을 돌려준다
  function free(t0){ let t=t0; if(req.start_ym===undefined||/부터|시작|투입/.test(t)){ const only=/까지/.test(t)&&!/부터/.test(t); const s=only?null:cpStart(t,c.today); if(s){ req.start_ym=s.ym; if(s.note) req.start_note=s.note; t=s.rest; } } const m=cpMonths(t,req.start_ym); if(m&&req.duration_months===undefined){ req.duration_months=String(m.n); t=m.rest; } return cpClean(t.replace(/(?:기간|투입|시작|부터|까지|정도|예정|필요|구함|구합니다|요청|찾습니다)(?![가-힣])/g,' ')); }
  const LAB_IN=[['sell',new RegExp('(?:판매\\s*(?:단가)?|고객\\s*단가)\\s*[:：]?\\s*'+CP_MONEY+'\\s*(?:이하|이내)?')],['buy',new RegExp('(?:매입\\s*(?:목표)?\\s*(?:단가)?|목표\\s*단가)\\s*[:：]?\\s*'+CP_MONEY+'\\s*(?:이하|이내)?')]];
  // 콜론 없이 적은 이름표(「고객사 가나은행」)는 뒤의 말이 그 칸의 값으로 분명할 때만 쓴다. 「고객 요청으로」 「기술 검토 후」 같은 말은 칸에 넣지 않는다
  function spaceOk(k,label,v){
    if(k==='requester'||k==='client') return !!findParty(v)||(!cpTalk(v)&&v.split(' ').length<=2&&/요청처|요청자|회사|고객사|최종/.test(label));
    if(k==='place') return cpPlace(v)||(/근무/.test(label)&&!cpTalk(v)); if(k==='must'&&/^기술$/.test(label)) return /[A-Za-z]/.test(v)&&!cpTalk(v); if(k==='alias'||k==='must'||k==='nice') return !cpTalk(v); return true;
  }
  function token(t0){
    let t=cpClean(t0.replace(/^\s*(?:[-•*·▶■]|\d+[.)])\s+/,'')); if(!t) return;
    let m=CP_LABEL_COLON.exec(t); if(m) return labelled(cpKey(m[1]),m[2]);
    const after=[]; LAB_IN.forEach(([k,re])=>{ const x=re.exec(t); if(!x) return; const w=cpWon([x[0],x[1],x[2],x[3]]); t=t.replace(re,' '); if(w===null) unread.push(cpClean(x[0])); else after.push([k,w]); });
    t=cpClean(t);
    if(t&&(m=CP_LABEL_SPACE.exec(t))&&!['role','hc','grade'].includes(cpKey(m[1]))&&spaceOk(cpKey(m[1]),m[1],cpClean(m[2]))){ const k=cpKey(m[1]); labelled(k,m[2]); t=''; }
    { const a=/\d{2}\s*(?:세)?\s*[~∼-]\s*\d{2}\s*세|\d{2}\s*세\s*(?:이하|미만|이상)/.exec(t); if(a){ labelled('age',a[0]); lastKey=''; t=cpClean(t.replace(a[0],' ')); } }
    if(t&&!req.requester_party_id&&/\s/.test(t)){ const w=t.split(' ')[0], q=findParty(w); if(q&&!(has(q,'최종 고객')&&!has(q,'통로 회사')&&!has(q,'계약 창구'))){ setReq(q); t=cpClean(t.slice(w.length)); } }   // 「○○에서 PM 1명 …」
    if(t){ const pt=findParty(t); if(pt){ const cli=tokenNo>0&&has(pt,'최종 고객')&&!has(pt,'통로 회사')&&!has(pt,'계약 창구'); if(cli||req.requester_party_id) setCli(pt); else setReq(pt); lastKey=''; t=''; } }   // 맨 앞의 회사는 요청처로 본다
    if(t){ const p=person(t,false); if(p){ merge(p.o); lastKey=''; t=cpClean(p.rest); if(t) t=free(t); const q=t&&findParty(t); if(q){ if(req.requester_party_id) setCli(q); else setReq(q); t=''; } } }
    after.forEach(([k,w])=>{ rateN[k]++; const f=k==='sell'?'rate_sell':'rate_buy_target'; if(cur()) cur()[f]=w; else com[f]=w; });
    if(t) t=free(t);
    if(t){ const i=cpTake(t,c.industries), y=cpTake(i.rest,c.types); if((i.got.length||y.got.length)&&cpClean(y.rest)===''){ if(i.got.length) put('industry',i.got[0]); if(y.got.length) put('project_type',y.got[0]); t=''; } }
    if(t&&!req.work_place){ const pl=cpPlaceIn(t); if(pl){ req.work_place=pl.place; t=pl.rest; } }
    if(t&&(lastKey==='must'||lastKey==='nice')){ skills(lastKey==='must'?'must_skills':'nice_skills',t); t=''; }
    if(t){ if(!requesterName&&!lines.length&&t.length<=30&&!/[\d?!]|(?:다|요|까|음)$/.test(t)&&!cpTalk(t.replace(/(?:에서|측|쪽)?\s*(?:요청|의뢰)?$/,''))&&tokenNo===0) requesterName=cpClean(t.replace(/(?:에서|측|쪽)?\s*(?:요청|의뢰)?$/,'')); else unread.push(t); }
  }
  // 나누기: 줄 → (기술 · 메모는 줄 끝까지 한 값) → 쉼표(천 단위 쉼표는 제외) · 「 / 」 · 세미콜론
  let tokenNo=0;
  String(text??'').replace(/\r/g,'').split('\n').forEach(raw=>{
    const line=raw.trim(); if(!line) return; const body=line.replace(/^\s*(?:[-•*·▶■]|\d+[.)])\s+/,''), m=CP_LABEL_COLON.exec(body);
    if(m&&['must','nice','memo','role'].includes(cpKey(m[1]))){ const parts=m[2].split(new RegExp('\\s*[,/;]\\s*(?=(?:'+cpLabRe+')\\s*[:：=])')); labelled(cpKey(m[1]),parts[0]); parts.slice(1).forEach(x=>{ token(x); }); tokenNo++; return; }
    lastKey=''; body.split(/,(?!\d{3}(?!\d))|，|;|\s+\/\s+|\s+\|\s+/).forEach(x=>{ if(!cpClean(x)) return; token(x); tokenNo++; });
  });
  if(!lines.length&&(com.industry||com.must_skills||com.rate_buy_target||com.rate_sell)) lines.push({});
  // 한 번만 적힌 공통 조건은 모든 요청 인력에 넣는다(인력마다 따로 적힌 값은 그대로)
  ['industry','project_type','must_skills','nice_skills','age_min','age_max','rate_sell','rate_buy_target'].forEach(k=>{ const own=lines.filter(l=>l[k]!==undefined); let v=com[k]; if(v===undefined&&lines.length>1&&own.length===1&&own[0]===lines[lines.length-1]) v=own[0][k];
    if(v===undefined) return; const miss=lines.filter(l=>l[k]===undefined); miss.forEach(l=>{ l[k]=v; }); if(miss.length&&lines.length>1&&/^rate/.test(k)) notes.push(`한 번 적힌 ${k==='rate_sell'?'판매 단가':'매입 목표 단가'}를 요청 인력 ${lines.length}건에 모두 넣었습니다. 다르면 고쳐 주세요.`); });
  if(!req.alias&&lines.length){ const l=lines[0], a=[l.industry,l.project_type,(l.role_codes||[]).join('·'),l.grade].filter(Boolean).join(' '); if(l.role_codes) req.alias=a+(lines.length>1?` 외 ${lines.length-1}`:''); }   // 별칭에는 회사 이름을 넣지 않는다
  if(requesterName&&!req.requester_party_id) notes.push(`요청자 「${requesterName}」을(를) 거래처에서 찾지 못했습니다.`);
  if(clientName&&req.end_client_party_id===undefined) notes.push(`고객사 「${clientName}」은(는) 등록된 거래처가 아니어서 이름만 넣었습니다.`);
  const missing=[]; if(!req.requester_party_id) missing.push('요청자'); if(!lines.length||lines.some(l=>!l.role_codes)) missing.push('역할'); if(!lines.length||lines.some(l=>!l.grade)) missing.push('등급'); if(!lines.length||lines.some(l=>!l.headcount)) missing.push('인원');
  if(!req.work_place) missing.push('근무지'); if(!req.start_ym) missing.push('투입 시기'); if(!req.duration_months) missing.push('기간'); if(!lines.length||lines.some(l=>!l.rate_buy_target)) missing.push('매입 목표 단가');
  return {req,lines,requesterName,clientName,unread:[...new Set(unread.map(cpClean).filter(Boolean))],notes:[...new Set(notes)],missing};
}
if(typeof module!=='undefined'&&module.exports) module.exports={cmnParseRequest,cpStart,cpMonths,cpDate,cpPlace,cpPlaceIn,cpTake};
