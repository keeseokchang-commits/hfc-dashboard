// tests/_gs_fake.js — 구글 시트 API 모의(메모리). 서버 기능 backup 이 쓰는 호출만 구현한다: 접속 열쇠 발급, 탭 목록, 탭 추가·칸 수 변경, 지우기, 쓰기, 읽기.
// 실제 구글과 같게 흉내 내는 점: ① 칸 수(grid)를 넘는 쓰기는 거절 ② 읽을 때 줄 끝의 빈 칸과 끝의 빈 줄을 생략 ③ 공유되지 않은 파일은 403, 없는 파일은 404.
// 확인하지 못한 점: 실제 구글이 RAW 로 받은 글자를 그대로 보관하는지(실제 환경에서 백업의 「다시 읽어 대조」가 확인한다).
const crypto=require('crypto');
function newGoogle(opts={}){
  const kp=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
  const sa={type:'service_account',client_email:'hfc-backup@test.iam.gserviceaccount.com',private_key:kp.privateKey.export({type:'pkcs8',format:'pem'})};
  const files={}; const calls=[]; let failNext=null;
  const addFile=(id,shared=true)=>{ files[id]={shared,seq:1,tabs:[{sheetId:0,title:'시트1',rows:1000,cols:26,cells:[]}]}; };
  (opts.files||['DAILY','WEEKLY']).forEach(id=>addFile(id));
  const R=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
  const tabOf=(f,range)=>{ const m=String(range).match(/^'((?:[^']|'')*)'(?:!([A-Z]+)(\d+))?$/); if(!m) return null; const t=f.tabs.find(x=>x.title===m[1].replace(/''/g,"'")); return t?{t,row:m[3]?+m[3]:1}:null; };
  async function fetchFn(url,init={}){
    const u=new URL(url), m=(init.method||'GET').toUpperCase(); calls.push(m+' '+u.pathname);
    if(u.host==='oauth2.googleapis.com'){
      const a=new URLSearchParams(init.body).get('assertion')||''; const [h,c,sg]=a.split('.');
      const ok=crypto.verify('RSA-SHA256',Buffer.from(h+'.'+c),kp.publicKey,Buffer.from(sg||'','base64url'));
      const claim=JSON.parse(Buffer.from(c||'e30','base64url').toString()||'{}');
      if(!ok||claim.iss!==sa.client_email||!String(claim.scope).includes('spreadsheets')) return R(400,{error:'invalid_grant',error_description:'Invalid JWT Signature.'});
      return R(200,{access_token:'gtok',expires_in:3000});
    }
    if((init.headers||{}).Authorization!=='Bearer gtok') return R(401,{error:{message:'Request had invalid authentication credentials.',status:'UNAUTHENTICATED'}});
    if(failNext&&failNext.test(m+' '+u.pathname+u.search)){ const f=failNext; failNext=null; return R(500,{error:{message:'Internal error encountered.('+f.source+')',status:'INTERNAL'}}); }
    const mm=decodeURIComponent(u.pathname).match(/^\/v4\/spreadsheets\/([^/:]+)(.*)$/); const f=mm&&files[mm[1]];
    if(!f) return R(404,{error:{message:'Requested entity was not found.',status:'NOT_FOUND'}});
    if(!f.shared) return R(403,{error:{message:'The caller does not have permission',status:'PERMISSION_DENIED'}});
    const rest=mm[2]; const body=init.body?JSON.parse(init.body):null;
    if(rest===''&&m==='GET') return R(200,{sheets:f.tabs.map(t=>({properties:{sheetId:t.sheetId,title:t.title}}))});
    if(rest===':batchUpdate'){
      for(const q of body.requests){
        if(q.addSheet){ const title=q.addSheet.properties.title; if(f.tabs.some(t=>t.title===title)) return R(400,{error:{message:'A sheet with the name "'+title+'" already exists.'}}); f.tabs.push({sheetId:f.seq++,title,rows:1000,cols:26,cells:[]}); }
        else if(q.updateSheetProperties){ const p=q.updateSheetProperties.properties, t=f.tabs.find(x=>x.sheetId===p.sheetId); if(!t) return R(400,{error:{message:'No sheet with id '+p.sheetId}});
          t.rows=p.gridProperties.rowCount; t.cols=p.gridProperties.columnCount; t.cells=t.cells.slice(0,t.rows).map(r=>(r||[]).slice(0,t.cols)); }
      }
      return R(200,{replies:[]});
    }
    if(rest==='/values:batchClear'){ for(const r of body.ranges){ const x=tabOf(f,r); if(!x) return R(400,{error:{message:'Unable to parse range: '+r}}); x.t.cells=[]; } return R(200,{}); }
    if(rest.startsWith('/values/')&&m==='PUT'){
      if(u.searchParams.get('valueInputOption')!=='RAW') return R(400,{error:{message:'시험: RAW 가 아닌 쓰기'}});
      const x=tabOf(f,rest.slice(8)); if(!x) return R(400,{error:{message:'Unable to parse range: '+rest.slice(8)}});
      const v=body.values||[]; const w=Math.max(0,...v.map(r=>r.length));
      if(x.row-1+v.length>x.t.rows||w>x.t.cols) return R(400,{error:{message:'Range ('+rest.slice(8)+') exceeds grid limits. Max rows: '+x.t.rows+', max columns: '+x.t.cols}});
      v.forEach((r,i)=>{ if(r.some(c=>typeof c!=='string')) throw new Error('시험: 글자가 아닌 값을 시트에 보냄'); if(r.some(c=>c.length>50000)) throw new Error('시험: 한 칸 5만 자 초과'); x.t.cells[x.row-1+i]=r.slice(); });
      return R(200,{updatedRows:v.length});
    }
    if(rest==='/values:batchGet'){
      const out=[]; for(const r of u.searchParams.getAll('ranges')){ const x=tabOf(f,r); if(!x) return R(400,{error:{message:'Unable to parse range: '+r}});
        let rows=Array.from(x.t.cells,row=>{ const a=(row||[]).slice(); while(a.length&&(a[a.length-1]===''||a[a.length-1]===undefined)) a.pop(); return a; });   // 줄 끝 빈 칸 생략
        while(rows.length&&!rows[rows.length-1].length) rows.pop();   // 끝의 빈 줄 생략
        out.push(rows.length?{range:r,values:rows}:{range:r}); }
      return R(200,{valueRanges:out});
    }
    return R(404,{error:{message:'모의에 없는 구글 경로 '+m+' '+rest}});
  }
  return {sa,saJson:JSON.stringify(sa),files,calls,fetch:fetchFn,addFile,failOnce:re=>{ failNext=re; },tab:(id,title)=>(files[id].tabs.find(t=>t.title===title)||null)};
}
module.exports={newGoogle};
