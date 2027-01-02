// tests/_resume_env.js — 이력서 올리기(v5.4.0) 시험의 공용 환경
// ① 구글 스크립트(functions/resume-file/google-script.gs)를 실제 소스 그대로 실행하는 모의 드라이브. 구글 서비스(DriveApp 등)의 응답만 흉내 낸다.
//    base64Decode · computeDigest 가 부호 있는 숫자 배열을 돌려주는 것, 이름이 같은 파일을 여러 개 둘 수 있는 것, 휴지통의 파일이 이름 조회에 나오는 것까지 실제 동작에 맞춘다.
// ② 서버 기능(functions/resume-file/index.js)을 실제 소스 그대로 불러오고, 서버용 계정의 DB 호출을 시험용 PostgreSQL 에 실행한다.
// 실제 구글 · Supabase 에는 접속하지 않는다. 구글이 웹 앱 요청의 크기를 거절하는 경우는 drive.mode 로만 흉내 낸다.
const fs=require('fs'), path=require('path'), vm=require('vm'), crypto=require('crypto'); const ROOT=path.join(__dirname,'..');
const URL_OK='https://script.google.com/macros/s/AKfycbTESTONLY/exec';
const signed=b=>[...b].map(x=>x>127?x-256:x), plain=a=>Buffer.from(a.map(x=>x&255)); const iter=l=>{ let i=0; return {hasNext:()=>i<l.length,next:()=>l[i++]}; };
function makeDrive(){
  let seq=0; const props={}, log=[], d={mode:'',calls:[],log,props,folders:[],files:[]};
  class Folder{ constructor(name,parent){ this.name=name; this.parent=parent; this.id='FOLDER'+(++seq); this.trash=false; d.folders.push(this); } getId(){ return this.id; } getName(){ return this.name; } isTrashed(){ return this.trash; }
    getFoldersByName(n){ return iter(d.folders.filter(f=>f.parent===this&&f.name===n)); } getFilesByName(n){ return iter(d.files.filter(f=>f.parent===this&&f.name===n)); } createFile(b){ if(d.mode==='full') throw new Error('저장용량이 가득 찼습니다.'); const f=new File_(b.name,b.bytes,b.mime,this); d.files.push(f); return f; } }
  class File_{ constructor(name,bytes,mime,parent){ Object.assign(this,{name,bytes,mime,parent,desc:null,trash:false,id:'FILE-'+String(++seq).padStart(20,'0')}); } getId(){ return this.id; } getName(){ return this.name; } isTrashed(){ return this.trash; } getDescription(){ return this.desc; } setDescription(v){ if(d.mode==='nodesc') throw new Error('설명 저장 실패'); this.desc=v; return this; } getSize(){ return this.bytes.length; } getBlob(){ return {getBytes:()=>signed(this.bytes)}; } }
  const g={DriveApp:{getFoldersByName:n=>iter(d.folders.filter(f=>f.name===n)),getFolderById:id=>{ const f=d.folders.find(x=>x.id===id); if(!f) throw new Error('No item with the given ID could be found.'); return f; }},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k in props?props[k]:null,setProperty(k,v){ props[k]=String(v); return this; }})},
    LockService:{getScriptLock:()=>({tryLock:()=>d.mode!=='busy',releaseLock(){}})},
    Utilities:{getUuid:()=>crypto.randomUUID(),base64Decode:s=>signed(Buffer.from(s,'base64')),DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(a,b)=>signed(crypto.createHash(a).update(plain(b)).digest()),newBlob:(bytes,mime,name)=>({bytes:plain(bytes),mime,name})},
    ContentService:{MimeType:{JSON:'application/json'},createTextOutput:t=>({t,setMimeType(){ return this; }})},Logger:{log:t=>log.push(t)},JSON,String,Error,RegExp};
  vm.createContext(g); vm.runInContext(fs.readFileSync(path.join(ROOT,'functions/resume-file/google-script.gs'),'utf8'),g); d.gs=g;
  d.make=()=>{ const p=new Folder('HFC_human_resource',null); d.NEW=new Folder('New',p); new Folder('Done',p); return d.NEW; }; d.Folder=Folder;
  const html=(status,t,url)=>({status,ok:status===200,url,text:async()=>t});
  // 서버 기능이 부르는 주소: 정상일 때만 스크립트를 실행한다
  d.fetch=async(url,o)=>{ d.calls.push({url,body:JSON.parse(o.body),redirect:o.redirect}); if(d.mode==='net') throw new Error('network'); if(d.mode==='login') return html(200,'<html><title>Google Drive</title><form action="https://accounts.google.com/v3/signin"></form></html>','https://accounts.google.com/v3/signin'); if(d.mode==='auth') return html(200,'<html><title>오류</title>Authorization is required to perform that action.</html>',url); if(d.mode==='404'||url!==URL_OK) return html(404,'<html>Sorry, unable to open the file</html>',url); if(d.mode==='big') return html(413,'<html>Request Entity Too Large</html>',url);
    const out=g.doPost({postData:{contents:o.body}}).t; if(d.mode==='lost'){ d.mode=''; throw new Error('network'); } return html(200,out,'https://script.googleusercontent.com/macros/echo'); };
  return d;
}
// 서버용 계정(service_role)의 호출 가운데 이 기능이 쓰는 것만
function makeAdmin(db,users){
  const q=s=>'"'+s+'"'; const run=async(s,p)=>{ await db.exec('reset role; set role service_role;'); try{ return {data:(await db.query(s,p)).rows,error:null}; }catch(e){ return {data:null,error:{message:e.message}}; } finally{ await db.exec('reset role;'); } };
  class S{ constructor(t,c){ this.t=t; this.c=c; this.w=[]; this.p=[]; } eq(c,v){ this.p.push(v); this.w.push(`${q(c)}::text = $${this.p.length}::text`); return this; } in(c,l){ this.w.push(`${q(c)}::text in (${l.map(v=>{ this.p.push(v); return '$'+this.p.length+'::text'; }).join(',')||"''"})`); return this; } maybeSingle(){ this.one=true; return this; } async go(){ const r=await run(`select ${this.c} from public.${this.t} where ${this.w.join(' and ')}`,this.p); return r.error?r:{data:this.one?r.data[0]||null:r.data,error:null}; } then(a,b){ return this.go().then(a,b); } }
  const a={failLog:false,auth:{getUser:async t=>{ const id=String(t||'').replace(/^tok-/,''); return String(t).startsWith('tok-')&&users.includes(id)?{data:{user:{id}},error:null}:{data:null,error:{message:'bad token'}}; }},from:t=>({select:c=>new S(t,c),insert:async o=>{ if(a.failLog) return {error:{message:'기록 실패'}}; const k=Object.keys(o); return run(`insert into public.${t}(${k.map(q).join(',')}) values (${k.map((x,i)=>'$'+(i+1)).join(',')})`,Object.values(o)); }})};
  // v5.5.0 이력서 읽기(resume-read)가 쓰는 호출: DB 함수 · 여러 행 조회 · 있으면 고치고 없으면 추가 · 고치기
  const val=(v,i)=>v!==null&&typeof v==='object'&&!(v instanceof Date)?[JSON.stringify(v),`$${i}::jsonb`]:[v,`$${i}`], f0=a.from;
  a.rpc=async(name,args)=>{ const ks=Object.keys(args||{}); await db.exec('reset role; set role service_role;'); try{ const r=await db.query(`select to_jsonb(public.${name}(${ks.map((k,i)=>`${k} => $${i+1}`).join(', ')})) x`,ks.map(k=>args[k])); return {data:r.rows[0].x,error:null}; }catch(e){ return {data:null,error:{message:e.message,code:e.code}}; } finally{ await db.exec('reset role;'); } };
  a.from=t=>{ const o=f0(t), sel=o.select; return {...o,select:c=>{ const s=sel(c), th=s.then; s.then=(x,y)=>s.one||s.w.length?th.call(s,x,y):run(`select ${c} from public.${q(t)}`,[]).then(x,y); return s; },
    upsert:(v,{onConflict:k})=>{ const ks=Object.keys(v), V=ks.map((x,i)=>val(v[x],i+1)); return run(`insert into public.${q(t)}(${ks.map(q).join(',')}) values (${V.map(x=>x[1]).join(',')}) on conflict (${q(k)}) do update set ${ks.filter(x=>x!==k).map(x=>`${q(x)}=excluded.${q(x)}`).join(',')}`,V.map(x=>x[0])); },
    update:v=>({eq:(k,id)=>{ const ks=Object.keys(v), V=ks.map((x,i)=>val(v[x],i+1)); return run(`update public.${q(t)} set ${ks.map((x,i)=>`${q(x)}=${V[i][1]}`).join(',')} where ${q(k)}=$${ks.length+1}`,[...V.map(x=>x[0]),id]); }})}; };
  return a;
}
// v5.5.0 서버 기능 resume-read 를 실제 소스 그대로 불러온다(외부 모듈을 불러오는 줄만 뺀다 — 클로드 호출은 시험이 대신한다)
const loadRead=()=>import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(path.join(ROOT,'functions/resume-read/index.js'),'utf8').replace(/^import .*$/gm,'')).toString('base64'));
async function loadFn(){
  const src=fs.readFileSync(path.join(ROOT,'functions/resume-file/index.js'),'utf8').replace(/^import .*$/m,''); return import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
}
// 시험용 파일 내용(형식별 첫 부분만 실제와 같다)
const HEAD={pdf:Buffer.from('%PDF-1.7\n'),docx:Buffer.from([0x50,0x4b,3,4]),pptx:Buffer.from([0x50,0x4b,3,4]),hwpx:Buffer.from([0x50,0x4b,3,4]),doc:Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]),hwp:Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1])};
const body=(ext,text='내용',size=0)=>{ const b=Buffer.concat([HEAD[ext]||Buffer.alloc(0),Buffer.from(text)]); return size>b.length?Buffer.concat([b,Buffer.alloc(size-b.length,7)]):b; };
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
module.exports={loadRead,makeDrive,makeAdmin,loadFn,body,sha,URL_OK};
