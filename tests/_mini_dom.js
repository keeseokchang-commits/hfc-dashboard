// tests/_mini_dom.js — 브라우저와 외부 패키지 없이 화면의 html · js 를 실행하는 작은 DOM(v5.2.0). 화면 조작 순서(누르기 · 입력 · 선택)와 저장 내용을 확인하는 시험이 쓴다.
// 확인하지 못하는 것: 모양(정렬 · 색 · 폭 · 가로 넘침), 실제 브라우저의 동작 차이, 로그인 화면. 이것은 pw_*.js(playwright)와 실제 화면으로 확인한다.
// 사용: const w=openPage(root,'pipeline.html',{search:'',before(ctx){…}}); await w.load(); w.$('#id').click(); w.ctx 는 화면의 전역.
const fs=require('fs'), path=require('path'), vm=require('vm');
const VOID=new Set(['area','base','br','col','embed','hr','img','input','link','meta','source','track','wbr']), RAW=new Set(['script','style','textarea','title']);
const ENT={amp:'&',lt:'<',gt:'>',quot:'"',nbsp:'\u00a0'}, unesc=s=>s.replace(/&(#x?[0-9a-f]+|\w+);/gi,(m,e)=>e[0]==='#'?String.fromCodePoint(/^#x/i.test(e)?parseInt(e.slice(2),16):parseInt(e.slice(1),10)):ENT[e]??m);
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'), escA=s=>esc(s).replace(/"/g,'&quot;');
const kebab=s=>s.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());

class Node_{ constructor(doc){ this.ownerDocument=doc; this.parentNode=null; } get parentElement(){ return this.parentNode&&this.parentNode.nodeType===1?this.parentNode:null; } remove(){ const p=this.parentNode; if(p){ p.childNodes.splice(p.childNodes.indexOf(this),1); this.parentNode=null; } }
  get isConnected(){ let n=this; while(n.parentNode) n=n.parentNode; return n===this.ownerDocument; } }
class Text_ extends Node_{ constructor(doc,t){ super(doc); this.nodeType=3; this.data=t; } get textContent(){ return this.data; } set textContent(v){ this.data=String(v); } }
// 선택자 한 덩어리: 태그 · #id · .class · [속성] · :not() · :checked · :disabled
function simple(s){ const t=[]; let m, r=s; const re=/^(?:([a-zA-Z][\w-]*|\*)|#([\w-]+)|\.([\w가-힣-]+)|\[([\w-]+)(?:([*^$]?=)"?([^"\]]*)"?)?\]|:not\(([^)]*)\)|:(checked|disabled|first-child))/;
  while(r&&(m=re.exec(r))){ const [all,tag,id,cls,at,op,av,not,ps]=m; r=r.slice(all.length);
    if(tag) t.push(e=>tag==='*'||e.localName===tag.toLowerCase()); else if(id) t.push(e=>e.getAttribute('id')===id); else if(cls) t.push(e=>e.classList.contains(cls));
    else if(at) t.push(e=>{ const v=e.getAttribute(at); if(v===null) return false; if(!op) return true; return op==='='?v===av:op==='^='?v.startsWith(av):op==='$='?v.endsWith(av):v.includes(av); });
    else if(not!==undefined){ const f=simple(not); t.push(e=>!f(e)); } else if(ps==='checked') t.push(e=>e.localName==='option'?e.selected:e.checked); else if(ps==='disabled') t.push(e=>e.disabled); else t.push(e=>e.parentNode.children[0]===e); }
  if(r) throw new Error('작은 DOM 이 모르는 선택자: '+s); return e=>t.every(f=>f(e)); }
const selCache=new Map();
function compile(sel){ if(selCache.has(sel)) return selCache.get(sel);
  const alts=sel.split(/,(?![^(\[]*[)\]])/).map(p=>{ const parts=p.trim().replace(/\s*>\s*/g,' > ').split(/\s+(?![^\[]*\])/); const seq=[]; parts.forEach((x,i)=>{ if(x==='>') return; seq.push({f:simple(x),child:parts[i-1]==='>'}); });
    const test=(e,i)=>{ if(!seq[i].f(e)) return false; if(i===0) return true; let p=e.parentElement; if(seq[i].child) return !!p&&test(p,i-1); for(;p;p=p.parentElement) if(test(p,i-1)) return true; return false; }; return e=>test(e,seq.length-1); });
  const f=e=>alts.some(a=>a(e)); selCache.set(sel,f); return f; }
class Parent extends Node_{ constructor(doc){ super(doc); this.childNodes=[]; }
  get children(){ return this.childNodes.filter(n=>n.nodeType===1); } get firstChild(){ return this.childNodes[0]||null; } get firstElementChild(){ return this.children[0]||null; } get lastElementChild(){ return this.children.slice(-1)[0]||null; }
  get textContent(){ return this.childNodes.map(n=>n.textContent).join(''); } set textContent(v){ this.childNodes.forEach(n=>{ n.parentNode=null; }); this.childNodes=[]; if(String(v??'')!=='') this.appendChild(new Text_(this.ownerDocument||this,String(v))); }
  insertBefore(n,ref){ n.remove(); const i=ref?this.childNodes.indexOf(ref):this.childNodes.length; if(i<0) throw new Error('insertBefore: 기준 요소가 자식이 아닙니다'); this.childNodes.splice(i,0,n); n.parentNode=this; return n; }
  appendChild(n){ return this.insertBefore(n,null); } append(...a){ a.forEach(x=>this.appendChild(typeof x==='string'?new Text_(this.ownerDocument||this,x):x)); } contains(n){ for(;n;n=n.parentNode) if(n===this) return true; return false; }
  *all(){ for(const c of this.childNodes) if(c.nodeType===1){ yield c; yield* c.all(); } }
  querySelectorAll(s){ const f=compile(s), out=[]; for(const e of this.all()) if(f(e)) out.push(e); return out; } querySelector(s){ const f=compile(s); for(const e of this.all()) if(f(e)) return e; return null; } }
const Events={ addEventListener(t,f){ ((this._ev=this._ev||{})[t]=this._ev[t]||[]).push(f); }, removeEventListener(t,f){ const l=(this._ev||{})[t]; if(l&&l.includes(f)) l.splice(l.indexOf(f),1); } };
class El extends Parent{ constructor(doc,tag){ super(doc); this.nodeType=1; this.localName=tag.toLowerCase(); this.at=new Map();
    const el=this; this.style=new Proxy({},{get:(o,k)=>k==='cssText'?el.at.get('style')||'':el._css()[kebab(String(k))]??'',set:(o,k,v)=>{ if(k==='cssText'){ el.at.set('style',v); return true; } const c=el._css(), n=kebab(String(k)); if(v===''||v===null) delete c[n]; else c[n]=String(v); el.at.set('style',Object.entries(c).map(x=>x.join(':')).join(';')); return true; }});
    this.dataset=new Proxy({},{get:(o,k)=>el.at.get('data-'+kebab(String(k))),set:(o,k,v)=>{ el.at.set('data-'+kebab(String(k)),String(v)); return true; },has:(o,k)=>el.at.has('data-'+kebab(String(k))),deleteProperty:(o,k)=>{ el.at.delete('data-'+kebab(String(k))); return true; }});
    const list=()=>(el.at.get('class')||'').split(/\s+/).filter(Boolean), put=l=>el.at.set('class',l.join(' ')); this.classList={contains:c=>list().includes(c),add:(...c)=>put([...new Set(list().concat(c))]),remove:(...c)=>put(list().filter(x=>!c.includes(x))),toggle(c,on){ const h=list().includes(c), w=on===undefined?!h:!!on; w?this.add(c):this.remove(c); return w; }}; }
  _css(){ return Object.fromEntries((this.at.get('style')||'').split(';').map(x=>{ const i=x.indexOf(':'); return [x.slice(0,i).trim(),x.slice(i+1).trim()]; }).filter(x=>x[0])); }
  get tagName(){ return this.localName.toUpperCase(); } getAttribute(k){ return this.at.has(k)?this.at.get(k):null; } setAttribute(k,v){ this.at.set(k,String(v)); if(k==='value'&&this.localName==='input') this._v=undefined; } removeAttribute(k){ this.at.delete(k); } hasAttribute(k){ return this.at.has(k); }
  get options(){ return this.querySelectorAll('option'); } get nextElementSibling(){ const c=this.parentNode.children; return c[c.indexOf(this)+1]||null; } get previousElementSibling(){ const c=this.parentNode.children; return c[c.indexOf(this)-1]||null; }
  get selected(){ const s=this.closest('select'); return !!s&&s._opt()===this; } set selected(v){ const s=this.closest('select'); if(s&&v) s._sel=this; }
  _opt(){ const o=this.options; if(this._sel&&o.includes(this._sel)) return this._sel; if(this._none) return null; return o.slice().reverse().find(x=>x.at.has('selected'))||o[0]||null; }
  get value(){ if(this.localName==='select'){ const o=this._opt(); return o?o.value:''; } if(this.localName==='option') return this.at.has('value')?this.at.get('value'):this.textContent.trim(); if(this._v!==undefined) return this._v; if(this.localName==='textarea') return this.textContent; return this.at.get('value')??(['checkbox','radio'].includes(this.type)?'on':''); }
  set value(v){ v=String(v??''); if(this.localName==='select'){ const o=this.options.find(x=>x.value===v); this._none=!o; this._sel=o||null; } else if(this.localName==='option') this.at.set('value',v); else this._v=v; }
  get selectedIndex(){ return this.options.indexOf(this._opt()); } get type(){ return this.at.get('type')||(this.localName==='input'?'text':this.localName==='button'?'submit':''); } set type(v){ this.at.set('type',v); }
  get checked(){ return this._c===undefined?this.at.has('checked'):this._c; } set checked(v){ this._c=!!v; if(v&&this.type==='radio') this.ownerDocument.querySelectorAll('input').forEach(x=>{ if(x!==this&&x.type==='radio'&&x.name===this.name) x._c=false; }); }
  get innerHTML(){ return this.childNodes.map(ser).join(''); } set innerHTML(h){ this.childNodes.forEach(n=>{ n.parentNode=null; }); this.childNodes=[]; this._sel=null; this._none=false; parse(this.ownerDocument,String(h??''),this); }
  get outerHTML(){ return ser(this); } closest(s){ const f=compile(s); for(let e=this;e;e=e.parentElement) if(f(e)) return e; return null; } matches(s){ return compile(s)(this); }
  insertAdjacentElement(w,n){ const p=this.parentNode; if(w==='afterend') p.insertBefore(n,p.childNodes[p.childNodes.indexOf(this)+1]||null); else if(w==='beforebegin') p.insertBefore(n,this); else if(w==='beforeend') this.appendChild(n); else this.insertBefore(n,this.firstChild); return n; }
  insertAdjacentHTML(w,h){ const t=new El(this.ownerDocument,'div'); t.innerHTML=h; t.childNodes.slice().forEach(n=>w==='beforeend'?this.appendChild(n):this.insertAdjacentElement(w,n)); }
  dispatchEvent(ev){ ev.target=this; for(let n=this;n;n=n.parentNode||(n===this.ownerDocument?this.ownerDocument.defaultView:null)){ ev.currentTarget=n; const code=n.nodeType===1&&n.at.get('on'+ev.type), prop=n['on'+ev.type];
      if(code&&typeof prop!=='function') vm.runInContext('(function(event){'+code+'\n})',this.ownerDocument.defaultView).call(n,ev); if(typeof prop==='function') prop.call(n,ev); ((n._ev||{})[ev.type]||[]).slice().forEach(f=>f.call(n,ev)); if(ev._stop||ev.bubbles===false) break; } return !ev.defaultPrevented; }
  click(){ if(this.disabled) return false; if(this.localName==='input'&&this.type==='checkbox'){ this.checked=!this.checked; } else if(this.localName==='input'&&this.type==='radio') this.checked=true; this.dispatchEvent(mkEv('click')); if(this.localName==='input'&&['checkbox','radio'].includes(this.type)) this.dispatchEvent(mkEv('change')); return true; }
  focus(){ this.ownerDocument.activeElement=this; } blur(){} select(){} scrollIntoView(){} setSelectionRange(){} getBoundingClientRect(){ return {top:0,left:0,width:0,height:0,bottom:0,right:0}; } }
Object.assign(El.prototype,Events);
['id','name','title','href','placeholder','htmlFor','src','max','min'].forEach(k=>Object.defineProperty(El.prototype,k,{get(){ return this.at.get(k==='htmlFor'?'for':k)||''; },set(v){ this.at.set(k==='htmlFor'?'for':k,String(v)); }}));
['disabled','open','hidden','readOnly'].forEach(k=>Object.defineProperty(El.prototype,k,{get(){ return this.at.has(k.toLowerCase()); },set(v){ v?this.at.set(k.toLowerCase(),''):this.at.delete(k.toLowerCase()); }}));
Object.defineProperty(El.prototype,'className',{get(){ return this.at.get('class')||''; },set(v){ this.at.set('class',String(v)); }});
const mkEv=(type,o={})=>Object.assign({type,bubbles:true,defaultPrevented:false,preventDefault(){ this.defaultPrevented=true; },stopPropagation(){ this._stop=true; }},o);
const ser=n=>n.nodeType===3?(RAW.has(n.parentNode&&n.parentNode.localName)?n.data:esc(n.data)):`<${n.localName}${[...n.at].map(([k,v])=>` ${k}="${escA(v)}"`).join('')}>`+(VOID.has(n.localName)?'':n.childNodes.map(ser).join('')+`</${n.localName}>`);
const AUTO={tr:['tr','td','th'],td:['td','th'],th:['td','th'],option:['option'],li:['li'],p:['p'],optgroup:['option','optgroup']};   // 앞 요소를 닫는 태그
function parse(doc,h,root){ let cur=root, i=0; const re=/<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?|\s*\/(?=>)|\s+)*)>/gi; let m;
  const text=t=>{ if(t) cur.appendChild(new Text_(doc,unesc(t))); };
  while((re.lastIndex=i,m=re.exec(h))){ text(h.slice(i,m.index)); i=re.lastIndex;
    if(m[1]){ const t=m[1].toLowerCase(); let e=cur; while(e&&e!==root&&e.localName!==t) e=e.parentNode; if(e&&e!==root) cur=e.parentNode; }
    else if(m[2]){ const t=m[2].toLowerCase(); if(AUTO[t]&&cur!==root&&AUTO[t].includes(cur.localName)) cur=cur.parentNode; const e=new El(doc,t); for(const a of (m[3]||'').matchAll(/([^\s=\/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) if(!e.at.has(a[1].toLowerCase())) e.at.set(a[1].toLowerCase(),unesc(a[2]??a[3]??a[4]??'')); cur.appendChild(e);
      if(RAW.has(t)){ const end=h.toLowerCase().indexOf('</'+t,i), body=h.slice(i,end<0?h.length:end); if(body) e.appendChild(new Text_(doc,t==='script'||t==='style'?body:unesc(body))); i=end<0?h.length:h.indexOf('>',end)+1; } else if(!VOID.has(t)) cur=e; } }
  text(h.slice(i)); }
function openPage(root,file,opts={}){
  const doc=new Parent(null); doc.nodeType=9; doc.ownerDocument=doc; Object.assign(doc,Events); doc.readyState='loading'; doc.cookie=''; doc.hidden=false; doc.title='';
  doc.createElement=t=>new El(doc,t); doc.createTextNode=t=>new Text_(doc,String(t)); doc.getElementById=id=>{ for(const e of doc.all()) if(e.at.get('id')===id) return e; return null; }; doc.execCommand=()=>true;
  parse(doc,fs.readFileSync(path.join(root,file),'utf8'),doc); doc.documentElement=doc.querySelector('html'); doc.head=doc.querySelector('head'); doc.body=doc.querySelector('body');
  const store=()=>{ const m=new Map(); return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()}; }, errors=[], dialogs=[], timers=new Set();
  const win={document:doc,console:{log(){},warn(){},info(){},error(...a){ errors.push(a.map(String).join(' ')); }},localStorage:store(),sessionStorage:store(),navigator:{clipboard:{writeText:async t=>{ win._clip=t; }},userAgent:'mini'},
    location:{pathname:'/'+file,search:opts.search||'',hash:'',href:file+(opts.search||''),origin:'http://x',reload(){ win._nav='reload'; },replace(u){ win._nav=u; }},history:{replaceState(a,b,u){ const s=String(u||''); win.location.search=s.includes('?')?s.slice(s.indexOf('?')):''; },pushState(){}},
    setTimeout:(f,ms,...a)=>{ const t=setTimeout(()=>{ timers.delete(t); try{ f(...a); }catch(e){ errors.push(e.stack||String(e)); } },Math.min(ms||0,opts.maxDelay??5)); timers.add(t); return t; },clearTimeout:t=>{ clearTimeout(t); timers.delete(t); },setInterval:()=>0,clearInterval(){},requestAnimationFrame:f=>setTimeout(f,0),
    alert:t=>{ dialogs.push(['alert',t]); },confirm:t=>{ dialogs.push(['confirm',t]); return opts.confirm?opts.confirm(t):true; },prompt:t=>{ dialogs.push(['prompt',t]); return opts.prompt?opts.prompt(t):''; },
    MutationObserver:class{ observe(){} disconnect(){} },getComputedStyle:e=>e.style,matchMedia:()=>({matches:false,addEventListener(){}}),scrollTo(){},fetch:async u=>{ throw new Error('시험에서 부르면 안 되는 주소: '+u); },URLSearchParams,URL,Blob,crypto:globalThis.crypto,TextEncoder,btoa,atob,Event:class{ constructor(t,o){ Object.assign(this,mkEv(t,o)); } },CSS:{escape:s=>s},getSelection:()=>({removeAllRanges(){},addRange(){}})};
  Object.assign(win,Events); win.window=win; win.self=win; win.globalThis=win; doc.defaultView=win; vm.createContext(win); win.addEventListener=Events.addEventListener.bind(win); win.removeEventListener=Events.removeEventListener.bind(win);
  const fire=(t,x)=>((x._ev||{})[t]||[]).slice().forEach(f=>{ try{ f.call(x,mkEv(t)); }catch(e){ errors.push(e.stack||String(e)); } });
  const w={ctx:win,doc,errors,dialogs,$:s=>doc.querySelector(s),$$:s=>doc.querySelectorAll(s),text:s=>{ const e=doc.querySelector(s); return e?e.textContent.replace(/\s+/g,' ').trim():''; },
    async load(){ for(const s of doc.querySelectorAll('script')){ const src=s.getAttribute('src'); if(src&&/^https?:/.test(src)) continue; const f=src?src.split('?')[0]:file; if(opts.skip&&opts.skip.includes(f)) continue; vm.runInContext(src?fs.readFileSync(path.join(root,f),'utf8'):s.textContent,win,{filename:f}); if(opts.after) opts.after(f,win); }
      doc.readyState='complete'; fire('DOMContentLoaded',doc); fire('load',win); await w.idle(); },
    async idle(ms=60){ await new Promise(r=>setTimeout(r,ms)); let n=0; while(opts.busy&&opts.busy()&&n++<400) await new Promise(r=>setTimeout(r,10)); await new Promise(r=>setTimeout(r,ms)); },
    async set(s,v){ const e=typeof s==='string'?doc.querySelector(s):s; if(!e) throw new Error('요소 없음: '+s); if(e.disabled) throw new Error('꺼진 칸: '+s); if(e.localName==='select'&&!e.options.some(o=>o.value===String(v))) throw new Error('선택지 없음: '+s+' = '+v); e.value=v; e.dispatchEvent(mkEv('input')); e.dispatchEvent(mkEv('change')); await w.idle(15); },
    async click(s){ const e=typeof s==='string'?doc.querySelector(s):s; if(!e) throw new Error('요소 없음: '+s); if(!e.click()) throw new Error('꺼진 버튼: '+s); await w.idle(25); }, close(){ timers.forEach(clearTimeout); }};
  return w;
}
module.exports={openPage,mkEv};
