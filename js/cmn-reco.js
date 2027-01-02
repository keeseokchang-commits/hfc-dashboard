// HFC cmn-reco.js v5.6.0 — 후보 추천의 대상 추리기 · 고객 답신 문구 · 보내기 전 확인 (읽기 전용, 저장하지 않음)
// 근거: 인력의뢰 빠른 처리 설계안 v0.3 §5.5.1 · §5.5.5 · §6.3 · §6.5 (Phase C-2, 승인 2027-01-02)
// 지키는 것: ① 추리기는 순서만 정한다. 누구를 비교하고 추천할지는 사람이 정하며, 등급을 모르는 사람은 빼지 않는다. 나이는 보지 않는다.
//            ② 고객 답신에는 후보 이름 대신 후보 A, B 를 쓰고, 연락처 · 단가 · 매입처 · 생년월일 · 우려 사항은 넣지 않는다. 고친 문구도 같은 검사를 한다(cmnReplyCheck).
//            ③ 고객에게 알린 기호는 단계 기록의 메모에 남겨, 다음 답신에서도 같은 후보를 같은 기호로 부른다.
// 의존: cmn-derive.js, cmn-person.js, cmn-msg.js
const CMN_RECO_MAX=6, CMN_RECO_OUT=['탈락','철회'];
const CMN_RECO_GRADES=['특급','고급','중급','초급'];
// 비교할 사람: 이 요청의 후보가 먼저, 나머지는 등록 인력 가운데 역할이 같고 등급이 요청 이상이거나 미정인 사람(블랙 · 숨김 제외)을 역할 수준 → 투입 가능 시기 → 역할 경험 순으로.
// 반환 {list:[{id,src:'후보'|'인력',cand}](최대 6명), more:[{id,src,cand}](그 밖에 직접 고를 수 있는 사람)}
function cmnRecoPick(inp){
  const line=inp.line||{}, req=inp.req||{}, views=inp.views||{}, want=cmnSplit(line.role_codes), g=CMN_RECO_GRADES.indexOf(String(line.grade||'').trim()), mine=(inp.cands||[]).filter(c=>c.line_id===line.line_id), out=new Set(mine.filter(c=>CMN_RECO_OUT.includes(c.stage)).map(c=>c.person_id));
  const first=[], used=new Set(); mine.slice().sort((a,b)=>String(a.cand_id).localeCompare(String(b.cand_id))).forEach(c=>{ if(CMN_RECO_OUT.includes(c.stage)||used.has(c.person_id)||!views[c.person_id]) return; used.add(c.person_id); first.push({id:c.person_id,src:'후보',cand:c}); });
  const start=/^\d{4}-\d{2}/.test(String(req.start_ym||''))?String(req.start_ym).slice(0,7)+'-01':'', lv=r=>{ const i=CMN_LEVELS.indexOf(r.level); return i<0?CMN_LEVELS.length:i; };
  const rest=Object.values(views).filter(v=>!used.has(v.id)&&!out.has(v.id)&&v.rating.flag!=='블랙').map(v=>{ const rs=v.roles.filter(r=>want.includes(r.code)), gi=CMN_RECO_GRADES.indexOf(v.grade||v.gradeReported);
    return {id:v.id,src:'인력',cand:null,name:v.name,fit:(!want.length||rs.length>0)&&(g<0||gi<0||gi<=g),lv:rs.length?Math.min(...rs.map(lv)):9,av:!v.avail.date?1:!start||v.avail.date<=start?0:2,mo:Math.max(0,...rs.map(r=>r.months||0))}; });
  const ok=rest.filter(x=>x.fit).sort((a,b)=>a.lv-b.lv||a.av-b.av||b.mo-a.mo||a.id.localeCompare(b.id)), no=rest.filter(x=>!x.fit).sort((a,b)=>String(a.name).localeCompare(String(b.name),'ko')), all=[...first,...ok], t=x=>({id:x.id,src:x.src,cand:x.cand});
  return {list:all.slice(0,CMN_RECO_MAX).map(t),more:[...all.slice(CMN_RECO_MAX),...no].map(t)};
}
// 이 사람의 동의 확인: 동의일이 있는 이력서 기록이 하나라도 있으면 그 날짜, 없으면 동의를 적을 최신 기록
function cmnConsentOf(files,pid){
  const fs=(files||[]).filter(f=>f.person_id===pid).sort((a,b)=>String(b.received_at||'').localeCompare(String(a.received_at||''))||String(b.file_id).localeCompare(String(a.file_id))), y=fs.find(f=>!cmnBlank(f.consent_at));
  return {ok:!!y,at:y?String(y.consent_at).slice(0,10):'',file:fs[0]||null};
}

// ── 고객에게 알린 후보 기호 ─────────────────────────────────────────────────────
const CMN_REPLY_MEMO='고객 답신: 후보 ', CMN_REPLY_UNDO='고객 답신 기록 취소';
// 단계 기록의 메모에서 읽는다. 취소한 기록은 없던 것으로 본다. 반환 Map(후보 번호 → 기호)
function cmnReplyAliases(logs){
  const m=new Map(); (logs||[]).slice().sort((a,b)=>String(a.log_id).localeCompare(String(b.log_id))).forEach(r=>{ const t=String(r.memo||''); if(t.startsWith(CMN_REPLY_UNDO)) m.delete(r.cand_id); else { const k=/^고객 답신: 후보 ([A-Z]{1,2})/.exec(t); if(k) m.set(r.cand_id,k[1]); } }); return m;
}
const cmnAliasAt=i=>i<26?String.fromCharCode(65+i):String.fromCharCode(64+Math.floor(i/26))+String.fromCharCode(65+i%26);
// 이미 알린 기호는 그대로, 새 후보에는 쓰지 않은 기호를 차례로. 반환 {후보 번호: 기호}
function cmnReplyAssign(ids,known){
  const used=new Set(known.values()), o={}; let i=0; ids.forEach(id=>{ if(known.has(id)){ o[id]=known.get(id); return; } while(used.has(cmnAliasAt(i))) i++; o[id]=cmnAliasAt(i); used.add(o[id]); }); return o;
}

// ── 고객 답신 문구 ──────────────────────────────────────────────────────────────
function cmnAvailSay(v,today){
  const a=v.avail||{}; if(!a.date) return a.kind==='open'?'지금 프로젝트 종료 후 협의':''; if(a.date<=today) return '즉시 가능';
  const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(a.date); return `${m[1]===today.slice(0,4)?'':m[1]+'년 '}${+m[2]}월 ${+m[3]}일부터 가능`;
}
// in: {kind:'reco'|'progress', req, groups:[{line, items:[{alias, view, pitch}]}], today, next(다음 안내일)}   out: {text, warnings}
function cmnBuildReply(inp){
  const warn=[], gs=(inp.groups||[]), day=cmnDaySay(inp.next);
  if(inp.kind==='progress'){
    const head=gs.map(g=>cmnHeadSay(g.line)).filter(Boolean).join(', ');
    return {text:[`안녕하세요, HFC컨설팅입니다. 요청하신 ${head?`「${head}」의 `:''}진행 상황을 안내드립니다.`,'현재 조건에 맞는 분을 찾고 있으며, 경력과 투입 가능 시기를 확인한 뒤 추천드리겠습니다.'+(day?`\n다음 안내는 ${day}에 드리겠습니다.`:''),'조건에 변경이 있으면 말씀해 주시기 바랍니다.'].join('\n\n'),warnings:warn};
  }
  const on=gs.filter(g=>g.items.length), body=on.map(g=>[on.length>1?`[${cmnHeadSay(g.line)}]`:'',...g.items.map(x=>{
    const v=x.view||{}, rs=cmnSplit(g.line.role_codes).filter(r=>(v.roles||[]).some(k=>k.code===r)), gr=v.grade||v.gradeReported||'', yr=v.years&&v.years.applied?Math.floor(Number(v.years.applied.years)||0):0, av=cmnAvailSay(v,inp.today);
    if(cmnBlank(x.pitch)) warn.push(`후보 ${x.alias}의 소개 문구가 비어 있습니다. 위에서 추천을 받아 저장하거나 문구에 직접 적어 주세요.`); if(!av) warn.push(`후보 ${x.alias}의 투입 가능 시기를 몰라 적지 않았습니다.`);
    return [`후보 ${x.alias}: ${[[rs.join('·'),gr].filter(Boolean).join(' '),yr?`경력 ${yr}년`:''].filter(Boolean).join(', ')||'경력 확인 중'}`,String(x.pitch||'').trim(),av?`투입 시기: ${av}`:''].filter(Boolean).join('\n'); })].filter(Boolean).join('\n\n'));
  const head=on.length===1?cmnHeadSay(on[0].line):'';
  return {text:[`안녕하세요, HFC컨설팅입니다. 요청하신 ${head?`「${head}」`:'인력'}의 추천 후보를 안내드립니다.`,...body,'인터뷰를 진행할 후보와 가능한 일정을 알려 주시기 바랍니다.'].join('\n\n'),warnings:warn};
}
// 고객에게 나가면 안 되는 내용이 있는지 검사한다. o: {people:[{name,name_en,birth_date}], parties:[매입처 이름들], buys:[매입 단가(원)]}
function cmnReplyCheck(text,o){
  const t=String(text??''), low=t.toLowerCase().replace(/\s+/g,''), has=n=>{ const x=String(n??'').trim(); return x.length>=2&&low.includes(x.toLowerCase().replace(/\s+/g,'')); }, out=[];
  (o.people||[]).forEach(p=>{ [p.name,p.name_en].filter(has).forEach(n=>out.push(`후보 이름 「${n}」이(가) 들어 있습니다.`)); const b=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(p.birth_date||'')); if(b&&new RegExp(`${b[1]}\\s?[-./년]\\s?0?${+b[2]}\\s?[-./월]\\s?0?${+b[3]}(?!\\d)`).test(t)) out.push('후보의 생년월일이 들어 있습니다.'); });
  [...new Set(o.parties||[])].filter(has).forEach(n=>out.push(`매입처 이름 「${n}」이(가) 들어 있습니다.`));
  if(/(?<!\d)\d{6}\s?[-–]\s?[1-8][\d*]{6}/.test(t)) out.push('주민등록번호로 보이는 숫자가 들어 있습니다.'); else if(/(?:19|20)\d{2}\s?년\s?생|(?<!\d)\d{2}\s?년생|만\s?\d{2}\s?세/.test(t)) out.push('후보의 나이나 출생 연도가 들어 있습니다.');
  cmnMsgCheck(t,{names:[],lines:(o.buys||[]).map(b=>({rate_sell:b}))}).forEach(x=>out.push(x.replace('판매 단가','매입 단가'))); return [...new Set(out)];
}
if(typeof module!=='undefined'&&module.exports) module.exports={cmnRecoPick,cmnConsentOf,cmnReplyAliases,cmnReplyAssign,cmnBuildReply,cmnReplyCheck,CMN_RECO_MAX,CMN_REPLY_MEMO,CMN_REPLY_UNDO};
