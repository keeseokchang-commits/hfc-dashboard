// HFC cmn-msg.js v5.3.0 — STF-CMN-07 매입처 전달 문구 생성 (읽기 전용 · 시스템이 매입처에 보내지 않음, 사용자가 복사 · 공유 · 메일로 전달)
// 근거: 프로그램 설계서 §24(CMN-07), 인력의뢰 빠른 처리 설계안 v0.1 §4.1 · §6.3(Phase A). 단가는 원 단위 저장
// v5.3.0: 매입처마다 만들던 문구를 공통 문구 하나로 바꿨다(새 요청 · 변경 안내 · 종료 안내). 건명(별칭)은 회사 이름이 섞일 수 있어 넣지 않는다.
// 반드시 지키는 규칙(코드로 고정 — 템플릿이 바뀌어도 깨지지 않음):
//   · 매입 목표 단가만 넣는다. 판매 단가·마진·메모·내부 우려 사항은 어떤 경로로도 문구에 들어가지 않는다.
//   · 고객사는 「공개」로 지정한 의뢰에만 넣는다. 그 밖에는 요청자 · 고객사 이름, 판매 단가, 연락처가 문구에 남아 있는지 검사해 경고한다(cmnMsgCheck — 사용자가 고친 문구도 같은 검사).
// 템플릿: S10(category=hr_setting)의 order_msg_template 이 있으면 새 요청에 그 틀을 쓰고, 없으면 기본 문구. 틀 안에서 쓸 수 있는 자리표시자는
//   {수신} {의뢰정보} {요청인력} {회신요청} 네 개뿐이며, 각 자리의 내용은 이 코드가 만든다(규칙을 틀이 바꿀 수 없다). 공통 문구이므로 {수신}은 「담당자」가 된다.
// 의존: cmn-derive.js(cmnYes·cmnBlank)

const CMN_MSG={
  noLine:'전달할 라인을 선택해 주세요.',
  noRate:'매입 목표 단가가 없는 요청 인력은 「협의」로 적었습니다.',
};
const CMN_MSG_INTRO={new:'안녕하세요, HFC컨설팅입니다. 아래 인력을 찾고 있습니다.',change:'안녕하세요, HFC컨설팅입니다. 앞서 요청드린 인력의 조건이 변경되어 다시 안내드립니다. 아래 조건을 기준으로 추천해 주시기 바랍니다.',close:'안녕하세요, HFC컨설팅입니다. 앞서 요청드린 아래 인력은 진행이 종료되어 더 이상 추천을 받지 않습니다.'};
const CMN_MSG_ASK='가능한 분이 있으면 이력서(이름과 연락처 제외), 희망 단가, 투입 가능일을 보내 주시기 바랍니다. 후보자 본인이 이력서 전달에 동의한 경우에만 보내 주시면 됩니다.';
const CMN_MSG_BYE='검토해 주셔서 감사합니다.';
// 원 → "700만원/월" (소수는 한 자리까지). 값이 없으면 null
function cmnRateText(won){
  const n=parseFloat(String(won??'').replace(/,/g,'')); if(!(n>0)) return null;
  const man=Math.round(n/1000)/10;   // 만원 단위, 소수 한 자리
  return `${man.toLocaleString('ko-KR',{maximumFractionDigits:1})}만원/월`;
}
const cmnRateSay=won=>{ const t=cmnRateText(won); return t?`월 ${t.replace('만원/월','')}만 원`:null; };
const cmnList=s=>String(s??'').split(',').map(x=>x.trim()).filter(Boolean);
// '2027-02' + '초' + 6 → '2027년 2월 초부터 6개월'
function cmnPeriodSay(req){
  const m=/^(\d{4})-(\d{2})/.exec(String(req.start_ym??'')), note=String(req.start_note??'').trim(), mon=String(req.duration_months??'').trim(); const now=/^(즉시|ASAP)$/i.test(note);
  const st=now?'즉시':m?`${m[1]}년 ${+m[2]}월${note?' '+note:''}`:note; if(!st&&!mon) return ''; if(!st) return `${mon}개월`; return `${st}부터${mon?` ${mon}개월`:''}`;
}
const CMN_WD=['일','월','화','수','목','금','토'];
const cmnDaySay=ymd=>{ const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd??'')); return m?`${+m[2]}월 ${+m[3]}일(${CMN_WD[new Date(Date.UTC(+m[1],+m[2]-1,+m[3])).getUTCDay()]})`:''; };
const cmnHeadSay=l=>[cmnList(l.role_codes).join('·')||null,l.grade||null,cmnBlank(l.headcount)?null:`${l.headcount}명`].filter(Boolean).join(' ');

// 공통 문구 하나를 만든다.
// in: {kind:'new'|'change'|'close', req(S32 행), lines(S33 행들), replyDue('YYYY-MM-DD'), clientName(공개 허용 시 쓸 고객사 이름), names(문구에 남으면 안 되는 회사 이름들), template?}
// out: {ok:true,text,warnings:[빠진 내용 안내],alerts:[보내기 전에 확인할 내용]} / {ok:false,message}
function cmnBuildCommonMessage(inp){
  const kind=inp.kind||'new', req=inp.req||{}, warn=[], lines=(inp.lines||[]).filter(l=>kind==='close'||!cmnYes(l.is_cancelled));
  if(!lines.length) return {ok:false,message:CMN_MSG.noLine};
  const disclose=cmnYes(req.disclose_client), one=lines.length===1, same=k=>lines.every(l=>String(l[k]??'')===String(lines[0][k]??''))?lines[0][k]:'', info=[], body=[];
  lines.forEach((l,i)=>{ if(cmnBlank(l.role_codes)||!l.grade||cmnBlank(l.headcount)) warn.push(`요청 인력 ${i+1}의 역할·등급·인원 중 비어 있는 값이 있습니다.`); });
  if(!cmnBlank(same('industry'))) info.push(`업종: ${same('industry')}`);
  if(disclose&&!cmnBlank(inp.clientName)) info.push(`고객사: ${inp.clientName}`);
  if(kind!=='close'){
    if(!cmnBlank(req.work_place)) info.push(`근무지: ${req.work_place}`); else warn.push('근무지가 비어 있습니다.');
    const p=cmnPeriodSay(req); if(p) info.push(`기간: ${p}`); if(cmnBlank(req.start_ym)&&cmnBlank(req.start_note)) warn.push('투입 시기가 비어 있습니다.'); if(cmnBlank(req.duration_months)) warn.push('기간이 비어 있습니다.');
  }
  // 요청 인력 — 판매 단가(rate_sell)는 읽지도 않는다
  lines.forEach((l,i)=>{
    const d=[]; if(cmnBlank(same('industry'))&&!cmnBlank(l.industry)) d.push(`업종: ${l.industry}`);
    if(kind!=='close'){
      const r=cmnRateSay(l.rate_buy_target); d.push(`단가: ${r||'협의'}`); if(!r&&!warn.includes(CMN_MSG.noRate)) warn.push(CMN_MSG.noRate);
      const must=cmnList(l.must_skills).join(', '), nice=cmnList(l.nice_skills).join(', '); if(!cmnBlank(l.project_type)) d.push(`프로젝트 유형: ${cmnList(l.project_type).join(', ')}`); if(must) d.push(`필수 기술: ${must}`); if(nice) d.push(`우대 기술: ${nice}`);
    }
    body.push({head:cmnHeadSay(l)||'(내용 없음)',d});
  });
  const people=one?[`역할: ${body[0].head}`]:body.map((b,i)=>[`[${i+1}] ${b.head}`,...b.d.map(x=>'  - '+x)].join('\n'));
  const due=kind!=='close'&&!cmnBlank(inp.replyDue)?`회신 기한: ${cmnDaySay(inp.replyDue)}`:''; if(kind!=='close'&&!due) warn.push('회신 기한이 비어 있습니다.');
  let text;
  if(kind==='new'&&!cmnBlank(inp.template)) text=String(inp.template).split('{수신}').join('담당자').split('{의뢰정보}').join(info.join('\n')).split('{요청인력}').join((one?[...people,...body[0].d]:people).join('\n')).split('{회신요청}').join([due,CMN_MSG_ASK].filter(Boolean).join('\n'));
  else text=[CMN_MSG_INTRO[kind],(one?[...people,...info,...body[0].d]:[...people,'',...info]).concat(due||[]).join('\n'),kind==='close'?CMN_MSG_BYE:CMN_MSG_ASK].join('\n\n');
  return {ok:true,text,warnings:[...new Set(warn)],alerts:cmnMsgCheck(text,{names:disclose?[]:inp.names,lines})};
}
// 매입처에 나가면 안 되는 내용이 문구에 있는지 검사한다(사용자가 고친 문구에도 쓴다). names = 요청자 · 고객사 이름과 다른 이름들, lines = 요청 인력(판매 단가 확인용)
function cmnMsgCheck(text,o){
  const t=String(text??''), out=[], low=t.toLowerCase().replace(/\s+/g,'');
  [...new Set((o&&o.names||[]).map(x=>String(x??'').trim()).filter(x=>x.length>=2))].forEach(n=>{ if(low.includes(n.toLowerCase().replace(/\s+/g,''))) out.push(`회사 이름 「${n}」이(가) 들어 있습니다.`); });
  const won=k=>new Set((o&&o.lines||[]).map(l=>parseFloat(String(l[k]??'').replace(/,/g,''))).filter(n=>n>0)), buy=won('rate_buy_target');
  won('rate_sell').forEach(n=>{ if(buy.has(n)) return; const man=Math.round(n/1000)/10, fs=[man.toLocaleString('ko-KR',{maximumFractionDigits:1}),String(man),n.toLocaleString('ko-KR'),String(n)]; if(fs.some(f=>new RegExp('(?<![\\d,.])'+f.replace(/\./g,'\\.')+'(?![\\d,.]*\\d)').test(t))) out.push(`판매 단가와 같은 금액(${fs[0]}만원)이 들어 있습니다.`); });
  if(/01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}|0\d{1,2}-\d{3,4}-\d{4}/.test(t)) out.push('전화번호가 들어 있습니다.');
  if(/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) out.push('메일 주소가 들어 있습니다.');
  return out;
}
// 메일 작성 창 주소. 받는 사람이 한 곳이면 받는 사람, 여러 곳이면 숨은 참조. 주소가 너무 길면 본문을 빼고 알려 준다(메일 앱이 긴 주소를 열지 못한다)
const CMN_MAILTO_MAX=1900;
function cmnMailto(emails,subject,text){
  const list=[...new Set((emails||[]).map(e=>String(e??'').trim()).filter(e=>/^[^\s@,;?&]+@[^\s@,;?&]+\.[^\s@,;?&]+$/.test(e)))]; if(!list.length) return null;
  const to=list.length===1?list[0]:'', q=[list.length>1?'bcc='+list.join(','):'','subject='+encodeURIComponent(subject)].filter(Boolean), full=`mailto:${to}?${[...q,'body='+encodeURIComponent(String(text).replace(/\n/g,'\r\n'))].join('&')}`;
  return full.length<=CMN_MAILTO_MAX?{url:full,body:true,count:list.length}:{url:`mailto:${to}?${q.join('&')}`,body:false,count:list.length};
}
if(typeof module!=='undefined'&&module.exports) module.exports={cmnBuildCommonMessage,cmnMsgCheck,cmnMailto,cmnRateText,cmnPeriodSay,cmnDaySay,cmnHeadSay,CMN_MSG_INTRO,CMN_MSG_ASK};
