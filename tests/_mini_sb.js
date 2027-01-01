// tests/_mini_sb.js — 작은 DOM 시험용 연결 모듈(v5.2.0): 화면의 Supabase 호출(표 조회 · 수정, DB 함수)을 시험용 PostgreSQL 에 그대로 실행한다. 로그인은 정해 둔 사용자로 대신한다.
// 실제 접근 규칙(RLS)과 DB 함수가 동작하므로, 화면과 DB 가 맞물리는지 확인할 수 있다. 실제 Supabase 의 연결 · 로그인은 흉내 내지 않는다.
const q=s=>'"'+String(s).replace(/"/g,'""')+'"';
function makeSb(db,uid,log=[]){
  let busy=0, chain=Promise.resolve(); const sigs={};
  const as=(sql,params)=>{ busy++; const p=chain.then(async()=>{ await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid}',false); set role authenticated;`); try{ return await db.query(sql,params); } finally{ await db.exec('reset role;'); } }); chain=p.catch(()=>{}); return p.finally(()=>{ busy--; }); };
  const err=e=>({data:null,error:{message:e.message,code:e.code}});
  class Q{ constructor(t){ this.t=t; this.w=[]; this.p=[]; this.o=[]; this.op='select'; } select(c,o){ if(this.op==='select') this.cols=c; this.cnt=o&&o.count; this.head=o&&o.head; return this; } update(v){ this.op='update'; this.v=v; return this; } insert(v){ this.op='insert'; this.v=v; return this; }
    eq(c,v){ this.p.push(v); this.w.push(`${q(c)}::text = $${this.p.length}::text`); return this; } neq(c,v){ this.p.push(v); this.w.push(`${q(c)}::text <> $${this.p.length}::text`); return this; } is(c){ this.w.push(`${q(c)} is null`); return this; } in(c,l){ this.w.push(`${q(c)}::text in (${l.map(v=>{ this.p.push(v); return '$'+this.p.length+'::text'; }).join(',')||"''"})`); return this; }
    gte(c,v){ this.p.push(v); this.w.push(`${q(c)}::text >= $${this.p.length}::text`); return this; } order(c,o){ this.o.push(q(c)+(o&&o.ascending===false?' desc':'')); return this; } range(a,b){ this.r=[a,b]; return this; } limit(n){ this.r=[0,n-1]; return this; } maybeSingle(){ this.one=true; return this; } single(){ this.one=true; return this; }
    async run(){ const w=this.w.length?' where '+this.w.join(' and '):''; log.push(this.op+' '+this.t);
      try{ if(this.op==='update'){ const ks=Object.keys(this.v); const sets=ks.map(k=>{ this.p.push(this.v[k]); return `${q(k)} = (jsonb_populate_record(null::public.${q(this.t)}, jsonb_build_object('${k}', $${this.p.length}::text))).${q(k)}`; }); const r=await as(`with u as (update public.${q(this.t)} t set ${sets.join(', ')}${w} returning t.*) select coalesce(jsonb_agg(to_jsonb(u)),'[]'::jsonb) x from u`,this.p); return {data:r.rows[0].x,error:null}; }
        const r=await as(`select (select count(*)::int from public.${q(this.t)}${w}) n, coalesce((select jsonb_agg(to_jsonb(s)) from (select * from public.${q(this.t)}${w}${this.o.length?' order by '+this.o.join(', '):''}${this.r?` offset ${this.r[0]} limit ${this.r[1]-this.r[0]+1}`:''}) s),'[]'::jsonb) x`,this.p);
        const d=r.rows[0].x; return {data:this.one?d[0]||null:d,count:this.cnt?r.rows[0].n:null,error:null}; }catch(e){ return err(e); } }
    then(a,b){ return this.run().then(a,b); } }
  return {busy:()=>busy>0,log,client:{from:t=>new Q(t),auth:{getSession:async()=>({data:{session:{user:{id:uid}}},error:null}),onAuthStateChange(){ return {data:{subscription:{unsubscribe(){}}}}; },signOut:async()=>({})},
    async rpc(name,args={}){ log.push('rpc '+name); try{
      if(!sigs[name]){ const r=await db.query("select coalesce(p.proargnames,'{}')::text[] n, string_to_array(oidvectortypes(p.proargtypes),', ') t, p.proretset s from pg_proc p join pg_namespace x on x.oid=p.pronamespace where x.nspname='public' and p.proname=$1",[name]); if(!r.rows.length) return err(Object.assign(new Error('Could not find the function public.'+name),{code:'PGRST202'})); sigs[name]=r.rows[0]; }
      const g=sigs[name], ks=Object.keys(args), pr=ks.map(k=>{ const i=g.n.indexOf(k); if(i<0) throw new Error('함수 '+name+' 에 없는 인자: '+k); return [k,g.t[i],args[k]]; }), call=`public.${name}(${pr.map((x,i)=>`${x[0]} => $${i+1}::${x[1]}`).join(', ')})`;
      const r=await as(g.s?`select coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) x from ${call} s`:`select to_jsonb(${call}) x`,pr.map(x=>x[1]==='jsonb'&&x[2]!==null?JSON.stringify(x[2]):x[2])); return {data:r.rows[0].x,error:null}; }catch(e){ return err(e); } }}};
}
module.exports={makeSb};
