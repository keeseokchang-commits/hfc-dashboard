// HFC cmn-extract.js v5.5.0 — 이력서 파일에서 글자를 추출하고 개인정보를 가린다 (브라우저 안에서만 처리, 어디에도 보내지 않음)
// 근거: 인력의뢰 빠른 처리 설계안 v0.3 §5.5.2 · §5.5.5 · §6.6 (Phase C-1, 승인 2027-01-02)
// 읽는 형식: docx · pptx(표와 글자), doc(워드 97 이후의 구형 워드), pdf(글자가 들어 있는 것). 사진 · 그림 · 머리글은 읽지 않는다.
// 읽지 못하는 것: 스캔한 pdf(글자가 없음), 서식 있는 글(rtf), 암호가 걸린 파일, 워드 95 이전 파일 → 사유와 조치를 돌려준다.
// 가리는 것: 주민등록번호 · 전화번호 · 메일 주소. 생년월일은 가리기 전에 주민등록번호 앞자리에서 계산한다(번호 자체는 돌려주지도 저장하지도 않는다).
// 정한 것: ① 표는 한 줄을 「칸 | 칸」으로 적는다. 위 칸과 합쳐진 칸은 「〃」. ② 외부 라이브러리는 pdf 에만 쓴다(pdf 를 고른 때에만 불러온다).
// 의존: 없음(순수 함수. 압축 해제는 브라우저의 DecompressionStream)

const EX_MSG={
  scan:'글자가 들어 있지 않은 PDF입니다(스캔본이나 그림). 개인정보를 가릴 수 없어 클로드에 보내지 않습니다. 매입처에 워드 파일이나 글자가 있는 PDF를 요청해 주세요.',
  enc:'암호가 걸린 파일입니다. 암호를 푼 파일로 다시 받아 주세요.',
  old:'오래된 워드 형식이라 읽지 못했습니다. 워드에서 열어 docx로 저장한 뒤 다시 올려 주세요.',
  broken:'파일을 열지 못했습니다. 파일이 손상되지 않았는지 확인해 주세요.',
  empty:'파일에서 글자를 찾지 못했습니다. 내용이 그림으로 들어 있는지 확인해 주세요.',
  ext:'자동으로 읽을 수 없는 형식입니다. 워드(docx, doc), 파워포인트(pptx), 글자가 있는 PDF를 읽을 수 있습니다.',
  pdflib:'PDF를 읽는 도구를 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.',
  browser:'이 브라우저에서는 파일을 읽을 수 없습니다. 크롬이나 엣지의 최신 버전에서 다시 시도해 주세요.',
};
class ExError extends Error{ constructor(k){ super(EX_MSG[k]||k); this.code=k; } }
const EX_MIN=80;   // 이보다 글자가 적으면 내용이 없는 것으로 본다
const exEntity=s=>s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi,(m,e)=>{ const k=e.toLowerCase(); if(k[0]==='#'){ const n=k[1]==='x'?parseInt(k.slice(2),16):parseInt(k.slice(1),10); try{ return String.fromCodePoint(n); }catch(_e){ return ''; } } return {lt:'<',gt:'>',amp:'&',quot:'"',apos:"'"}[k]; });
const exTidy=t=>t.replace(/\u00a0|\u3000/g,' ').replace(/[\u200b-\u200d\ufeff\u00ad]/g,'').split('\n').map(l=>l.replace(/[ \t]+/g,' ').trim()).filter(l=>l&&!/^[|\s〃/]+$/.test(l)).join('\n');

// ── 압축 파일(docx · pptx) ───────────────────────────────────────────────────
// 가운데 목록(central directory)을 읽어 필요한 항목만 푼다
function exZipList(u){
  const v=new DataView(u.buffer,u.byteOffset,u.byteLength); let e=-1;
  for(let i=u.length-22;i>=Math.max(0,u.length-65557);i--) if(v.getUint32(i,true)===0x06054b50){ e=i; break; }
  if(e<0) throw new ExError('broken');
  const n=v.getUint16(e+10,true); let p=v.getUint32(e+16,true); const out={}, td=new TextDecoder();
  for(let i=0;i<n;i++){
    if(p+46>u.length||v.getUint32(p,true)!==0x02014b50) throw new ExError('broken');
    const nl=v.getUint16(p+28,true), xl=v.getUint16(p+30,true), cl=v.getUint16(p+32,true);
    out[td.decode(u.subarray(p+46,p+46+nl))]={method:v.getUint16(p+10,true),size:v.getUint32(p+20,true),full:v.getUint32(p+24,true),at:v.getUint32(p+42,true),enc:!!(v.getUint16(p+8,true)&1)};
    p+=46+nl+xl+cl;
  }
  return out;
}
const EX_ENTRY_MAX=60*1024*1024;   // 푼 크기의 상한(압축 폭탄 방지)
async function exZipText(u,z,name){
  const f=z[name]; if(!f) return null; if(f.enc) throw new ExError('enc'); if(f.full>EX_ENTRY_MAX) throw new ExError('broken');
  const v=new DataView(u.buffer,u.byteOffset,u.byteLength), s=f.at+30+v.getUint16(f.at+26,true)+v.getUint16(f.at+28,true), raw=u.subarray(s,s+f.size);
  if(f.method===0) return new TextDecoder().decode(raw);
  if(f.method!==8) throw new ExError('broken');
  if(typeof DecompressionStream==='undefined') throw new ExError('browser');
  try{
    const rd=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts=[]; let len=0;
    for(;;){ const {done,value}=await rd.read(); if(done) break; len+=value.length; if(len>EX_ENTRY_MAX) throw new ExError('broken'); parts.push(value); }
    const all=new Uint8Array(len); let o=0; parts.forEach(x=>{ all.set(x,o); o+=x.length; }); return new TextDecoder().decode(all);
  }catch(e){ throw e instanceof ExError?e:new ExError('broken'); }
}
// 문서 글자. W = 태그 이름의 묶음(docx 는 w, pptx 는 a). 표 안의 표는 한 칸 안에 「 / 」로 이어 적는다.
function exXmlText(xml,W){
  const out=[]; let line='', skip=0, inT=false; const cells=[], rows=[];   // cells: 열린 칸, rows: 열린 줄
  const put=s=>{ if(cells.length) cells[cells.length-1].t+=s; else line+=s; };
  const brk=()=>{ if(cells.length) cells[cells.length-1].t+=' '; else { out.push(line); line=''; } };
  const re=/<(\/?)([A-Za-z_][\w.:-]*)([^>]*?)(\/?)>|([^<]+)/g; let m;
  while((m=re.exec(xml))){
    if(m[5]!==undefined){ if(inT&&!skip) put(exEntity(m[5])); continue; }
    const close=!!m[1], self=!!m[4], t=m[2];
    if(t==='mc:Fallback'){ if(!self) skip+=close?-1:1; continue; }   // 같은 글상자가 두 번 들어 있는 것을 한 번만 읽는다
    if(skip) continue;
    if(t===W+':t'){ inT=!close&&!self; }
    else if(t===W+':tab'&&W==='w'&&!/w:val=/.test(m[3])) put(' ');   // 탭 위치 정의(w:val 이 있는 것)는 글자가 아니다
    else if(t===W+':br'||t==='w:cr') brk();
    else if(t===W+':p'){ if(close) brk(); }
    else if(t===W+':tr'){ if(!close){ if(line.trim()){ out.push(line); line=''; } rows.push([]); } else { const r=(rows.pop()||[]).map(x=>x.replace(/\s+/g,' ').trim()); if(r.some(Boolean)){ const s=r.join(' | '); if(cells.length) cells[cells.length-1].t+=(cells[cells.length-1].t.trim()?' / ':'')+s+' '; else out.push(s); } } }
    else if(t===W+':tc'){ if(self){ if(rows.length) rows[rows.length-1].push(''); } else if(!close) cells.push({t:'',up:/vMerge="1"/.test(m[3])}); else { const c=cells.pop(); if(c&&rows.length) rows[rows.length-1].push(c.up&&!c.t.trim()?'〃':c.t); } }
    else if(t==='w:vMerge'&&!close&&cells.length&&!/restart/.test(m[3])) cells[cells.length-1].up=true;
  }
  out.push(line); return out.join('\n');
}
async function exDocx(u,z){ const x=await exZipText(u,z,'word/document.xml'); if(x===null) throw new ExError('broken'); return exXmlText(x,'w'); }
async function exPptx(u,z){
  const rel=await exZipText(u,z,'ppt/_rels/presentation.xml.rels'), pre=await exZipText(u,z,'ppt/presentation.xml'), map={}, out=[]; let names=[];
  if(rel&&pre){ (rel.match(/<Relationship\b[^>]*>/g)||[]).forEach(r=>{ const i=/\bId="([^"]+)"/.exec(r), t=/\bTarget="([^"]+)"/.exec(r); if(i&&t) map[i[1]]='ppt/'+t[1].replace(/^\/?ppt\//,'').replace(/^\//,''); }); names=(pre.match(/<p:sldId\b[^>]*>/g)||[]).map(s=>map[(/r:id="([^"]+)"/.exec(s)||[])[1]]).filter(n=>z[n]); }
  if(!names.length) names=Object.keys(z).filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>parseInt(a.match(/\d+/)[0],10)-parseInt(b.match(/\d+/)[0],10));
  if(!names.length) throw new ExError('broken');
  for(const n of names) out.push(exXmlText(await exZipText(u,z,n),'a')); return out.join('\n');
}

// ── 구형 워드(doc) ───────────────────────────────────────────────────────────
// 묶음 파일(OLE)에서 이름이 맞는 내용을 꺼낸다
function exOle(u){
  const v=new DataView(u.buffer,u.byteOffset,u.byteLength); if(u.length<1536||v.getUint32(0,false)!==0xd0cf11e0) throw new ExError('broken');
  const ss=1<<v.getUint16(30,true), ms=1<<v.getUint16(32,true), cut=v.getUint32(56,true), at=s=>(s+1)*ss, END=0xfffffffe, MAXS=Math.ceil(u.length/ss)+1;
  if(ss<512||ss>4096||ms>ss) throw new ExError('broken');
  const fat=[], fsec=[]; for(let i=0;i<109;i++){ const s=v.getUint32(76+i*4,true); if(s<0xfffffffa) fsec.push(s); }
  let d=v.getUint32(68,true), g=0; while(d<0xfffffffa&&g++<MAXS){ for(let i=0;i<ss/4-1;i++){ const s=v.getUint32(at(d)+i*4,true); if(s<0xfffffffa) fsec.push(s); } d=v.getUint32(at(d)+ss-4,true); }
  fsec.forEach(s=>{ for(let i=0;i<ss/4;i++) fat.push(at(s)+i*4+4<=u.length?v.getUint32(at(s)+i*4,true):END); });
  const chain=(s,tab)=>{ const o=[]; while(s<0xfffffffa&&o.length<=tab.length){ o.push(s); s=tab[s]===undefined?END:tab[s]; } return o; };
  const join=(list,size,from,step)=>{ const o=new Uint8Array(list.length*step); list.forEach((s,i)=>o.set(from(s),i*step)); return size===null?o:o.subarray(0,size); };
  const big=s=>{ const x=new Uint8Array(ss); x.set(u.subarray(at(s),Math.min(u.length,at(s)+ss))); return x; };
  const dir=join(chain(v.getUint32(48,true),fat),null,big,ss), dv=new DataView(dir.buffer,dir.byteOffset,dir.byteLength), ent={};
  for(let p=0;p+128<=dir.length;p+=128){ const nl=dv.getUint16(p+64,true), ty=dir[p+66]; if(!ty||nl<2) continue; let n=''; for(let i=0;i<nl-2;i+=2) n+=String.fromCharCode(dv.getUint16(p+i,true)); const e={ty,start:dv.getUint32(p+116,true),size:dv.getUint32(p+120,true)}; if(ty===5) ent['/']=e; else if(!ent[n]) ent[n]=e; }
  const mf=join(chain(v.getUint32(60,true),fat),null,big,ss), mv=new DataView(mf.buffer,mf.byteOffset,mf.byteLength), mfat=[]; for(let i=0;i+4<=mf.length;i+=4) mfat.push(mv.getUint32(i,true));
  const mini=ent['/']?join(chain(ent['/'].start,fat),null,big,ss):new Uint8Array(0);
  return n=>{ const e=ent[n]; if(!e||e.ty!==2) return null; return e.size>=cut?join(chain(e.start,fat),e.size,big,ss):join(chain(e.start,mfat),e.size,s=>{ const x=new Uint8Array(ms); x.set(mini.subarray(s*ms,s*ms+ms)); return x; },ms); };
}
// 문단 속성 묶음에서 표시 하나(값이 1인 것)를 찾는다: 0x2416 표 안의 문단, 0x2417 표 줄의 끝
function exSprm(b,p,end,want){
  const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
  while(p+2<=end){ const op=v.getUint16(p,true); p+=2; if(op===want) return b[p]===1; const k=op>>13; p+=op===0xd608?v.getUint16(p,true)+1:k===6?b[p]+1:[1,1,2,4,2,2,0,3][k]; }
  return false;
}
function exDoc(u){
  const get=exOle(u), w=get('WordDocument'); if(!w||w.length<0x1aa) throw new ExError('broken'); const v=new DataView(w.buffer,w.byteOffset,w.byteLength);
  if(v.getUint16(0,true)!==0xa5ec||v.getUint16(2,true)<0xc1) throw new ExError('old'); const fl=v.getUint16(10,true); if(fl&0x100) throw new ExError('enc');
  const t=get(fl&0x200?'1Table':'0Table'); if(!t) throw new ExError('broken'); const tv=new DataView(t.buffer,t.byteOffset,t.byteLength);
  // 글자 조각의 목록
  let p=v.getUint32(0x1a2,true); const pe=p+v.getUint32(0x1a6,true); while(p<pe&&t[p]===1) p+=3+tv.getUint16(p+1,true); if(t[p]!==2) throw new ExError('broken');
  const lcb=tv.getUint32(p+1,true), n=(lcb-4)/12, P=p+5, pcs=[]; if(!(n>=1)||n!==Math.floor(n)||P+lcb>t.length) throw new ExError('broken');
  for(let i=0;i<n;i++){ const fc=tv.getUint32(P+(n+1)*4+i*8+2,true), c=!!(fc&0x40000000); pcs.push({a:tv.getUint32(P+i*4,true),b:tv.getUint32(P+i*4+4,true),c,fc:c?(fc&0x3fffffff)/2:fc}); }
  // 표 줄의 끝 문단과 표 안의 문단: [시작, 끝) 위치
  const ends=[], tabs=[]; { const o=v.getUint32(0x102,true), l=v.getUint32(0x106,true), k=(l-4)/8; if(k>=1&&o+l<=t.length) for(let i=0;i<k;i++){ const pg=(tv.getUint32(o+(k+1)*4+i*4,true)&0x3fffff)*512; if(pg+512>w.length) continue; const cr=w[pg+511];
    for(let j=0;j<cr;j++){ const bx=w[pg+(cr+1)*4+j*13]*2; if(!bx) continue; let s=pg+bx, cb=w[s]; if(cb===0){ cb=w[s+1]*2; s+=2; } else { cb=cb*2-1; s+=1; } const z=Math.min(s+cb,pg+511), r=[v.getUint32(pg+j*4,true),v.getUint32(pg+j*4+4,true)]; if(exSprm(w,s+2,z,0x2417)) ends.push(r); if(exSprm(w,s+2,z,0x2416)) tabs.push(r); } } [ends,tabs].forEach(l=>l.sort((a,b)=>a[0]-b[0])); }
  const isIn=(l,f)=>{ let a=0,b=l.length-1; while(a<=b){ const m=(a+b)>>1; if(f<l[m][0]) b=m-1; else if(f>=l[m][1]) a=m+1; else return true; } return false; };
  const cp=new TextDecoder('windows-1252'), main=v.getUint32(0x4c,true), skipTo=main+[0x50,0x54,0x58,0x5c,0x60].reduce((s,o)=>s+v.getUint32(o,true),0), last=skipTo+v.getUint32(0x64,true);   // 본문 · 글상자만 읽는다(각주 · 머리글 · 메모 제외)
  let out='', row=[], cell='', field=0; const hide=[];
  for(const q of pcs) for(let c=q.a;c<q.b;c++){
    if(c>=main&&c<skipTo||c>=last) continue; const f=q.fc+(c-q.a)*(q.c?1:2); if(f+1>=w.length) break; const k=q.c?w[f]:v.getUint16(f,true);
    if(k===0x13){ hide.push(true); field++; continue; } if(k===0x14){ hide[hide.length-1]=false; continue; } if(k===0x15){ hide.pop(); field--; continue; }   // 필드의 명령 글자는 빼고 결과만
    if(hide.some(Boolean)) continue;
    if(k===7){ if(isIn(ends,f)||(!ends.length&&cell===''&&row.length)){ out+=row.map(x=>x.replace(/\s+/g,' ').trim()).join(' | ')+'\n'; row=[]; cell=''; } else { row.push(cell); cell=''; } }
    else if(k===13||k===11||k===12||k===14) cell+='\n';
    else if(k===9) cell+=' '; else if(k===0x1e) cell+='-'; else if(k<32) continue;
    else cell+=q.c&&k>127?cp.decode(new Uint8Array([k])):String.fromCharCode(k);
    if(k===13&&!row.length&&!isIn(tabs,f)){ out+=cell; cell=''; }
  }
  return out+row.join(' | ')+(row.length?'\n':'')+cell;
}

// ── PDF ─────────────────────────────────────────────────────────────────────
const EX_PDF='https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/';
let EX_PDFLIB=null;
async function exPdfLib(){
  if(EX_PDFLIB) return EX_PDFLIB;
  try{ const L=await import(EX_PDF+'legacy/build/pdf.min.mjs'); const wk=await (await fetch(EX_PDF+'legacy/build/pdf.worker.min.mjs')).blob(); L.GlobalWorkerOptions.workerSrc=URL.createObjectURL(new Blob([wk],{type:'text/javascript'})); EX_PDFLIB=L; return L; }catch(e){ throw new ExError('pdflib'); }
}
// 글자 조각을 높이로 묶어 줄로 만든다. 가로 간격이 크면 칸이 나뉜 것으로 보고 「 | 」를 넣는다.
function exPdfLines(items){
  const a=items.filter(i=>i.str&&i.str.trim()).map(i=>({s:i.str,x:i.transform[4],y:i.transform[5],w:i.width||0,h:Math.abs(i.transform[3])||i.height||10})).sort((p,q)=>q.y-p.y||p.x-q.x), L=[];
  a.forEach(i=>{ const l=L[L.length-1]; if(l&&Math.abs(l.y-i.y)<=Math.max(2,Math.min(l.h,i.h)*0.45)) l.i.push(i); else L.push({y:i.y,h:i.h,i:[i]}); });
  return L.map(l=>{ l.i.sort((p,q)=>p.x-q.x); let s='', e=null; l.i.forEach(i=>{ const gap=e===null?0:i.x-e; s+=(e===null?'':gap>i.h*1.6?' | ':gap>i.h*0.18?' ':'')+i.s; e=i.x+i.w; }); return s; }).join('\n');
}
async function exPdf(u,lib){
  const L=lib||await exPdfLib(); let doc;
  try{ doc=await L.getDocument({data:u.slice(),cMapUrl:EX_PDF+'cmaps/',cMapPacked:true,standardFontDataUrl:EX_PDF+'standard_fonts/',isEvalSupported:false,disableFontFace:true,...(L.exOpt||{})}).promise; }catch(e){ throw new ExError(/password/i.test(String(e&&(e.name+e.message)))?'enc':'broken'); }
  const out=[]; let thin=0; for(let i=1;i<=doc.numPages&&i<=40;i++){ const t=exPdfLines((await (await doc.getPage(i)).getTextContent()).items); if(t.replace(/\s/g,'').length<20) thin++; out.push(t); }
  const s=out.join('\n'); if(s.replace(/\s/g,'').length<EX_MIN||thin>doc.numPages/2) throw new ExError('scan'); return s;
}

// ── 한 번에 ─────────────────────────────────────────────────────────────────
// buf(ArrayBuffer) · 파일 이름 → {text, kind}. 실패하면 사유가 적힌 오류
async function exText(buf,name,opts={}){
  const u=new Uint8Array(buf), ext=(/\.([A-Za-z0-9]+)$/.exec(String(name||''))||[])[1]; const e=String(ext||'').toLowerCase(), at=(...b)=>b.every((x,i)=>u[i]===x); let t;
  if(!['docx','pptx','doc','pdf'].includes(e)) throw new ExError('ext');
  if(e==='pdf') t=await exPdf(u,opts.pdf);
  else if(at(0x50,0x4b)){ const z=exZipList(u); t=z['ppt/presentation.xml']?await exPptx(u,z):await exDocx(u,z); }
  else if(at(0xd0,0xcf,0x11,0xe0)){ if(e!=='doc') throw new ExError('enc'); t=exDoc(u); }   // docx · pptx 에 암호를 걸면 겉모양이 구형 형식이 된다
  else throw new ExError(at(0x7b,0x5c,0x72,0x74,0x66)?'old':'broken');
  t=exTidy(t); if(t.replace(/\s/g,'').length<EX_MIN) throw new ExError('empty'); return {text:t,kind:e};
}

// ── 개인정보 가리기 ──────────────────────────────────────────────────────────
// 여섯 자리가 실제 날짜(YYMMDD)인 것만 주민등록번호로 본다 — 「201503-201612」 같은 기간을 가리지 않는다
// (월 1~12, 일 1~31 만 확인한다. 서버 기능 resume-read 도 같은 규칙으로 한 번 더 확인한다)
const exDayLike=a=>+a.slice(2,4)>=1&&+a.slice(2,4)<=12&&+a.slice(4,6)>=1&&+a.slice(4,6)<=31;
const exYmd=(y,a)=>{ const d=new Date(Date.UTC(y,+a.slice(2,4)-1,+a.slice(4,6))); return d.getUTCMonth()===+a.slice(2,4)-1&&d.getUTCDate()===+a.slice(4,6)?d.toISOString().slice(0,10):''; };
function exRidBirth(a,g){
  const yy=+a.slice(0,2), c={1:1900,2:1900,5:1900,6:1900,3:2000,4:2000,7:2000,8:2000,9:1800,0:1800}[g], y=(c===undefined?(yy>30?1900:2000):c)+yy; return exYmd(y,a);
}
const EX_RID=/(^|[^\d])(\d{6})(\s*[-–—~]\s*)(\d{7}(?!\d)|\d{1,6}[*xX●○#＊]{1,7}|[*xX●○#＊]{4,7}|[1-4](?![\d.]))|(^|[^\d])(\d{6})([1-8]\d{6})(?!\d)/g;
const EX_PHONE=/(\+?82[-.\s)]{0,2}0?1[016789]|\(?01[016789]\)?)([-.\s·)]{0,3})(\d{3,4}|[*xX●○]{3,4})([-.\s·]{0,3})(\d{4}|[*xX●○]{4})(?!\d)/g;
const EX_TEL=/(^|[^\d.\-])(\(?0(?:2|[3-6]\d|70|80|50\d)\)?\s?[-.)]\s?\d{3,4}\s?[-.]\s?\d{4})(?!\d)/g;
const EX_MAIL=/[A-Za-z0-9._%+-]{2,}\s?@\s?[A-Za-z0-9.-]{2,}/g;   // 줄이 바뀌어 주소가 잘린 것도 가린다
// 글 → {text, birth(YYYY-MM-DD 또는 ''), n:{rid,phone,mail}}
function exMask(src){
  const n={rid:0,phone:0,mail:0}; let birth='';
  let t=String(src||'').replace(EX_RID,(m,p1,a,s,b,p2,c,d)=>{ const six=a||c, rest=b||d, g=/^\d/.test(rest)?+rest[0]:undefined, day=exRidBirth(six,g); if(!exDayLike(six)) return m; n.rid++; if(!birth) birth=day; return (a?p1:p2)+'[주민등록번호 가림]'; });
  t=t.replace(EX_MAIL,()=>{ n.mail++; return '[메일 가림]'; }).replace(EX_PHONE,()=>{ n.phone++; return '[전화 가림]'; }).replace(EX_TEL,(m,p)=>{ n.phone++; return p+'[전화 가림]'; });
  return {text:t,birth,n};
}
if(typeof module!=='undefined'&&module.exports) module.exports={exText,exMask,exZipList,exXmlText,exDoc,exPdfLines,EX_MSG,ExError,EX_MIN};
