// HFC cmn-read.js v5.5.0 — 클로드가 읽은 이력서 결과를 저장 형식으로 정리하고, 확인할 곳을 찾고, 등록할 내용을 만든다(화면 없음)
// 근거: 인력의뢰 빠른 처리 설계안 v0.3 §5.5 · §6.2(C-1, 승인 2027-01-02). 저장 규칙은 예전 「이력서 등록」(프로그램 설계서 §8, v4.9.0 js/cmn-resume.js)과 같다.
// 저장 규칙: 경력은 월까지 · 개월 수는 시작과 종료 월 포함 / 같은 키(line_key) 줄의 달라진 값은 덮어쓰지 않고 검토 대기(pending_json)로 / 기존 인력은 빈 칸만 채우고, 이력서에서 오는 기재 등급 · 기재 연차만 새 값으로
// 예전과 다른 것: ① 연락처와 주민등록번호는 저장하지 않는다(설계안 §6.6) ② 같은 사람인지는 사람이 고른다 ③ 이름을 모르면 임시 이름으로 저장하고 name_temp 를 Y 로 적는다 ④ 후보 등록까지 한 번에 저장한다
// 의존: schema.js, cmn-derive.js(cmnCareerSpan·cmnUnionMonths·cmnYm·cmnBlank), cmn-person.js(cmnSplit·cmnGradeEstimate·cmnPersonHidden·CMN_LEVELS), cmn-review.js(CMN_LINE_FIELDS·cmnParseJson)
const RD_GRADES=['특급','고급','중급','초급'], RD_SKT=['DBMS','언어','도구','업무도메인'], RD_CERT=['학력','자격','교육'];
const rdTxt=v=>v===null||v===undefined||typeof v==='object'?'':String(v).trim();
const rdNorm=s=>String(s??'').toLowerCase().replace(/주식회사|\(주\)|㈜/g,'').replace(/[\s()\[\]{}.,\-_·ㆍ'"]/g,'');
const rdYm=v=>{ const m=/^(\d{4})-(\d{1,2})(?!\d)/.exec(rdTxt(v)); return m&&+m[2]>=1&&+m[2]<=12&&+m[1]>=1950?m[1]+'-'+m[2].padStart(2,'0'):''; };
const rdDay=v=>{ const t=rdTxt(v), m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(t); if(!m) return ''; const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3])); return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]?t:''; };
// 이력 줄 판단 키 — 회사재직은 회사, 프로젝트는 프로젝트명(없으면 고객사) + 시작 연-월 (이미 저장된 줄과 같은 규칙이어야 한다)
const rdLineKey=c=>rdNorm(c.kind==='회사재직'?(c.employer||''):(c.project_name||c.client_name||c.employer||''))+'|'+rdYm(c.start_ym);
// 임시 이름: 비어 있거나 일부를 가린 이름
const rdTempName=n=>{ const t=rdTxt(n).replace(/\s/g,''); return !t||/[○●◯□＊*?]/.test(t)||/^[가-힣]{1,2}[oOxX0]{1,3}[가-힣]?$/.test(t)||/^[가-힣]$/.test(t)||/^(이름미상|성명미상|미상)/.test(t)||/^[가-힣]?모씨?$/.test(t); };
const rdMonths=(o,today)=>{ const sp=cmnCareerSpan(o,today); if(sp.ok) return {duration_months:sp.e-sp.s+1,duration_basis:'날짜계산'};
  const m=/(?:(\d+)\s*년)?\s*(?:(\d+)\s*개?\s*(?:월|M))?/i.exec(rdTxt(o.duration_text))||[], n=(+m[1]||0)*12+(+m[2]||0); return n>0&&n<600?{duration_months:n,duration_basis:'기간표기'}:{duration_months:'',duration_basis:''}; };

// 읽은 결과 → 화면이 고치는 모양. ctx {codes:{role,industry,project_type}, today, src 가린 글, birth 화면에서 계산한 생년월일}
function rdForm(raw,ctx){
  const r=raw&&typeof raw==='object'?raw:{}, p=r.person&&typeof r.person==='object'?r.person:{}, L=x=>(Array.isArray(x)?x.filter(y=>y&&typeof y==='object'):[]), C=ctx.codes, drop=new Set();
  const code=(cat,v)=>cmnSplit(rdTxt(v)).filter(x=>{ if(!C[cat].length||C[cat].includes(x)) return true; drop.add(x); return false; });
  const birth=rdDay(ctx.birth)||rdDay(p.birth_date), years=parseFloat(rdTxt(p.career_years_reported).replace(/^(\d+)\s*년\s*(\d+)\s*개?월.*$/,(m,y,mo)=>String(Math.round((+y+ +mo/12)*10)/10)));
  const f={drop:[],person:{name:rdTxt(p.name),name_en:rdTxt(p.name_en),birth_date:birth,birth_year:birth?'':(/^(19|20)\d{2}$/.exec(rdTxt(p.birth_year))||[''])[0],birth_source:birth?(rdDay(ctx.birth)?'주민번호':'이력서'):'',gender:['남','여'].includes(p.gender)?p.gender:'',region:rdTxt(p.region),
      grade_reported:RD_GRADES.includes(p.grade_reported)?p.grade_reported:'',career_years_reported:years>0&&years<70?String(years):'',avail_text:rdTxt(p.avail_text),avail_from:rdDay(p.avail_from),summary:rdTxt(p.summary),desired_rate_text:rdTxt(p.desired_rate_text)}};
  const uniq=(a,k)=>{ const s=new Set(); return a.filter(x=>{ const y=k(x); if(!y||s.has(y)) return false; s.add(y); return true; }); };
  f.roles=uniq(L(r.roles).map(x=>({on:true,role_code:code('role',x.role_code)[0]||'',level:CMN_LEVELS.includes(x.level)?x.level:'가능',evidence:rdTxt(x.evidence).slice(0,1000)})),x=>x.role_code);
  f.skills=uniq(L(r.skills).map(x=>({on:true,skill_type:RD_SKT.includes(x.skill_type)?x.skill_type:'도구',skill_name:rdTxt(x.skill_name),level:['상','중','하'].includes(x.level)?x.level:'중'})),x=>rdNorm(x.skill_name));
  f.certs=uniq(L(r.certs).map(x=>({on:true,kind:RD_CERT.includes(x.kind)?x.kind:'자격',name:rdTxt(x.name),org:rdTxt(x.org),cert_date:rdYm(x.cert_date)})),x=>x.name&&x.kind+'|'+rdNorm(x.name));
  f.careers=L(r.careers).map(c=>{ const cur=rdTxt(c.is_current).toUpperCase()==='Y'||c.is_current===true;
    return {on:true,kind:c.kind==='회사재직'?'회사재직':'프로젝트',employer:rdTxt(c.employer),client_name:rdTxt(c.client_name),project_name:rdTxt(c.project_name),industry:code('industry',c.industry)[0]||'',project_type:code('project_type',c.project_type).join(','),role_text:rdTxt(c.role_text),role_codes:code('role',c.role_codes).join(','),
      start_ym:rdYm(c.start_ym),end_ym:cur?'':rdYm(c.end_ym),is_current:cur?'Y':'N',duration_text:rdTxt(c.duration_text),tasks:rdTxt(c.tasks),env:rdTxt(c.env),tech:rdTxt(c.tech)}; }).filter(c=>c.employer||c.client_name||c.project_name);
  f.drop=[...drop]; return f;
}

// ── 확인할 곳 찾기 ───────────────────────────────────────────────────────────
// 글에 그 연 · 월이 적혀 있는가: 2015.03 · 2015-3 · 2015년 3월 · 15.03 · 201503 · '15/3
function rdHasYm(src,ym){
  const m=/^(\d{4})-(\d{2})$/.exec(ym); if(!m) return true; const mo='0?'+(+m[2]), yy=m[1].slice(2);
  return new RegExp(`(?:^|\\D)(?:${m[1]}|${yy})\\s*[.\\-/년,]\\s*${mo}(?!\\d)|(?:^|\\D)${m[1]}\\s?${m[2]}(?!\\d{3})`).test(src);
}
// 경력 한 줄의 확인 사항(글자 목록). ctx.srcN 은 공백 · 기호를 없앤 글
function rdCareerWarn(c,ctx,all){
  const w=[], name=c.kind==='회사재직'?c.employer:(c.project_name||c.client_name||c.employer), now=String(ctx.today).slice(0,7);
  if(!name) w.push('이름 없음'); else if(!ctx.srcN.includes(rdNorm(name))) w.push('원문에서 이름을 찾지 못함');
  if(!c.start_ym) w.push('시작 월 없음'); else { if(c.start_ym>now) w.push('시작 월이 미래'); if(!rdHasYm(ctx.src,c.start_ym)) w.push('원문에서 시작 월을 찾지 못함'); }
  if(c.is_current!=='Y'){ if(!c.end_ym){ if(c.start_ym) w.push('종료 월 없음'); } else { if(c.start_ym&&c.end_ym<c.start_ym) w.push('종료 월이 시작 월보다 빠름'); if(!rdHasYm(ctx.src,c.end_ym)) w.push('원문에서 종료 월을 찾지 못함'); } }
  if((all||[]).some(x=>x!==c&&x.on&&x.kind===c.kind&&rdLineKey(x)===rdLineKey(c))) w.push('같은 이름과 시작 월의 줄이 또 있음');
  return w;
}
// 프로젝트 사이의 빈 기간(6개월 이상) — 읽을 때 빠진 줄이 있는지 알아보는 단서. 반환 ['2018-04 ~ 2019-02', …]
function rdGaps(careers,today){
  const v=careers.filter(c=>c.on&&c.kind==='프로젝트').map(c=>cmnCareerSpan(c,today)).filter(r=>r.ok).sort((a,b)=>a.s-b.s), out=[], t=n=>Math.floor(n/12)+'-'+String(n%12+1).padStart(2,'0'); let e=null;
  v.forEach(x=>{ if(e!==null&&x.s-e>6) out.push(`${t(e+1)} ~ ${t(x.s-1)}`); e=e===null?x.e:Math.max(e,x.e); }); return out;
}
// 같은 사람일 수 있는 인력. 반환 {list:[{p,why}], pick: 기본으로 고를 번호('' = 사람이 골라야 함, 'new' = 새 인력)}
function rdSame(person,persons){
  const nm=rdNorm(person.name), temp=rdTempName(person.name), b=person.birth_date, L=persons.filter(x=>!cmnPersonHidden(x)).map(p=>{ const sn=!temp&&rdNorm(p.name)===nm, sb=!!b&&p.birth_date===b; return sn||sb?{p,sn,sb,diff:!!b&&!!p.birth_date&&p.birth_date!==b}:null; }).filter(Boolean)
    .sort((x,y)=>(y.sn+y.sb)-(x.sn+x.sb)||String(x.p.person_id).localeCompare(String(y.p.person_id)));
  const both=L.find(x=>x.sn&&x.sb); return {list:L.map(x=>({p:x.p,why:(cmnYes(x.p.name_only)&&cmnBlank(x.p.birth_date)?'투입 기록에 이름만 등록한 인력 · ':'')+(x.sn&&x.sb?'이름과 생년월일이 같음':x.sn?(x.diff?'이름은 같으나 생년월일이 다름':'이름이 같음(생년월일은 비교하지 못함)'):'생년월일이 같음(이름은 다름)')})),pick:both?both.p.person_id:(!L.length||L.every(x=>x.diff)?'new':'')};
}

// ── 저장할 작업 만들기 ─────────────────────────────────────────────────────────
// f 화면의 값, t 지금 자료 {S20,S21,S22,S23,S24,S28,S31}, x {file 이력서 기록, pid 기존 인력 번호('' 이면 새 인력), rule 등급 기준, today, cand 후보 등록 내용 또는 null}
// 반환 {ops, sum:{isNew,add:{roles,skills,certs,careers},pending}} — ops 는 hrTx 한 번으로 저장한다(전부 성공 또는 전부 취소)
function rdOps(f,t,x){
  const ops=[], today=x.today, P=f.person, file=x.file.file_id, ref=x.pid||'@@p', old=x.pid?t.S20.find(y=>y.person_id===x.pid):null, mine=k=>(x.pid?t[k].filter(y=>y.person_id===x.pid):[]);
  const roles=f.roles.filter(r=>r.on&&r.role_code), skills=f.skills.filter(s=>s.on&&s.skill_name), certs=f.certs.filter(c=>c.on&&c.name);
  const careers=f.careers.filter(c=>c.on).map(c=>{ const o={...c}; delete o.on; if(o.is_current==='Y') o.end_ym=''; Object.assign(o,rdMonths(o,today)); o.line_key=rdLineKey(o); return o; });
  const bare=({on,...o})=>o, orig=o=>JSON.stringify(Object.fromEntries(CMN_LINE_FIELDS.map(([k])=>[k,String(o[k]??'')]))), known=a=>[...new Set(a.filter(g=>RD_GRADES.includes(g)))].length>1;
  const newLine=c=>({t:'a',k:'S23',row:{person_id:ref,...c,origin:'resume',file_id:file,review_state:'확정',orig_json:orig(c)}});
  const sum={isNew:!old,add:{roles:0,skills:0,certs:0,careers:0},pending:0}; let ver=1;
  if(!old){
    const temp=rdTempName(P.name)||f.temp===true;
    ops.push({t:'a',k:'S20',ref:'p',row:{...P,name:P.name,name_temp:temp?'Y':'N',birth_precision:P.birth_date?'일':P.birth_year?'연도추정':'미상',review_state:known([cmnGradeEstimate(careers,certs,x.rule,today).grade,P.grade_reported])?'검토필요':'확정',is_active:'Y'}});
    roles.forEach(r=>ops.push({t:'a',k:'S21',row:{person_id:ref,...bare(r)}})); skills.forEach(s=>ops.push({t:'a',k:'S22',row:{person_id:ref,...bare(s)}})); certs.forEach(c=>ops.push({t:'a',k:'S24',row:{person_id:ref,...bare(c)}}));
    const seen=new Set(); careers.forEach(c=>{ const k=c.kind+c.line_key+c.end_ym+rdNorm(c.role_text); if(seen.has(k)) return; seen.add(k); ops.push(newLine(c)); sum.add.careers++; });
    sum.add.roles=roles.length; sum.add.skills=skills.length; sum.add.certs=certs.length;
  } else {
    const ch={}, fill=(c,v)=>{ if(v&&cmnBlank(old[c])) ch[c]=v; };
    ['name_en','gender','region','avail_text','avail_from','summary','desired_rate_text'].forEach(c=>fill(c,P[c]));
    if(P.birth_date&&cmnBlank(old.birth_date)) Object.assign(ch,{birth_date:P.birth_date,birth_precision:'일',birth_source:P.birth_source});
    if(cmnYes(old.name_temp)&&!rdTempName(P.name)) Object.assign(ch,{name:P.name,name_temp:'N'});   // 임시 이름이던 인력의 이름을 알게 됨
    ['grade_reported','career_years_reported'].forEach(c=>{ if(P[c]&&String(old[c]??'')!==P[c]) ch[c]=P[c]; });
    const R=mine('S21'), S=new Set(mine('S22').map(s=>rdNorm(s.skill_name))), E=new Set(mine('S24').map(c=>c.kind+'|'+rdNorm(c.name))), lines=mine('S23'), add=[], upd=[];
    roles.forEach(r=>{ const row=R.find(y=>y.role_code===r.role_code); if(!row){ ops.push({t:'a',k:'S21',row:{person_id:ref,...bare(r)}}); sum.add.roles++; } else if(r.evidence&&['','이력서'].includes(rdTxt(row.evidence))) ops.push({t:'u',k:'S21',id:row.prole_id,ch:{evidence:r.evidence},base:row.updated_at}); });
    skills.filter(s=>!S.has(rdNorm(s.skill_name))).forEach(s=>{ ops.push({t:'a',k:'S22',row:{person_id:ref,...bare(s)}}); sum.add.skills++; });
    const nc=certs.filter(c=>!E.has(c.kind+'|'+rdNorm(c.name))); nc.forEach(c=>{ ops.push({t:'a',k:'S24',row:{person_id:ref,...bare(c)}}); sum.add.certs++; });
    careers.forEach(c=>{ const same=lines.filter(y=>rdTxt(y.line_key)===c.line_key), row=same.find(y=>rdNorm(y.role_text)===rdNorm(c.role_text))||same[0]; if(!row){ if(!add.some(a=>a.line_key===c.line_key&&rdNorm(a.role_text)===rdNorm(c.role_text))) add.push(c); return; }
      if(upd.some(u=>u.row===row)) return; const o=cmnParseJson(row.orig_json)||{}, pd=(cmnParseJson(row.pending_json)||{}).values||{}, vals={...pd};
      CMN_LINE_FIELDS.forEach(([k])=>{ if(!Object.prototype.hasOwnProperty.call(o,k)) return; const nv=String(c[k]??''); if(nv!==''&&nv!==String(o[k]??'')&&nv!==String(row[k]??'')) vals[k]=nv; });
      if(Object.keys(vals).length&&JSON.stringify(vals)!==JSON.stringify(pd)) upd.push({row,vals}); });
    add.forEach(c=>ops.push(newLine(c))); upd.forEach(u=>ops.push({t:'u',k:'S23',id:u.row.career_id,ch:{pending_json:JSON.stringify({file_id:file,values:u.vals}),review_state:'검토필요'},base:u.row.updated_at}));
    sum.add.careers=add.length; sum.pending=upd.length; ver=Math.max(0,...t.S28.filter(y=>y.person_id===x.pid).map(y=>parseInt(y.version_no,10)||0))+1;
    if((upd.length||known([cmnGradeEstimate([...lines,...add],[...mine('S24'),...nc],x.rule,today).grade,ch.grade_reported||old.grade_reported,old.grade]))&&rdTxt(old.review_state)!=='검토필요') ch.review_state='검토필요';
    if(Object.keys(ch).length) ops.unshift({t:'u',k:'S20',id:x.pid,ch,base:old.updated_at});
  }
  ops.push({t:'u',k:'S28',id:file,ch:{person_id:ref,version_no:String(ver),parse_status:sum.pending?'검토필요':'성공',parse_error:'',parsed_at:today}});
  if(x.cand) ops.push({t:'a',k:'S31',ref:'c',row:{...x.cand.row,person_id:ref,resume_file_id:file}},{t:'a',k:'S38',row:{cand_id:'@@c',stage:x.cand.row.stage,stage_date:x.cand.date,memo:''}});
  return {ops,sum};
}
if(typeof module!=='undefined'&&module.exports) module.exports={rdForm,rdCareerWarn,rdGaps,rdSame,rdOps,rdTempName,rdHasYm,rdNorm,rdLineKey,rdMonths};
