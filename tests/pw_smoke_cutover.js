// tests/pw_smoke_cutover.js — 전환 확정 뒤 모든 화면(html)을 관리자로 열어 ① 화면 오류 없음 ② 「전환이 확정되지 않았습니다」 안내 없음 ③ 이전된 영업 시트 5개를 구글 시트에서 읽지 않음을 확인한다(Phase 2 설계서 §5.1, v4.4.0).
const {open}=require('./_pw_helpers');
const vm=require('vm'),fs=require('fs');
const sc={}; vm.createContext(sc); vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../js/schema.js'),'utf8')+';this.HEADERS=HEADERS;this.R=R;this.HR_DB=HR_DB;',sc); const H=sc.HEADERS,R=sc.R;
const sheets={}; Object.keys(R).forEach(k=>{ if(H[k]) sheets[R[k][0]]=[H[k]]; });
sheets.S01_PIPELINE.push(['PL-2026-001','A사 차세대','A사','A사','100','56000000','2026-11-16','2027-03-15','익월말','수주','','2026-10-01','인력공급']);
sheets.S03_PROJECT.push(['PRJ-2026-001','A사 차세대','A사','A사','56000000','2026-11-16','2027-03-15','수주','익월말','PL-2026-001','']);
sheets.S12_ESTIMATE.push(['EST-2026-001','PL-2026-001','인건비','홍길동','특급','SET-01','1','14000000','11000000','56000000','4','2026-11-16','2027-03-15','','2026-10-02']);
sheets.S11_GRADE_RATE.push(['SET-01','기본','특급','14000000','11000000','','Y','2026-07-22']);
(async()=>{ let bad=0;
  for(const f of fs.readdirSync(require('path').join(__dirname,'..')).filter(x=>x.endsWith('.html'))){
    const t=await open(f+(f==='input.html'?'?gen=PL-2026-001&full=1':f==='change.html'?'?project=PRJ-2026-001':''),JSON.parse(JSON.stringify(sheets)),{today:'2026-12-15T10:00:00+09:00',wait:3000,hrCutover:true});
    const nc=await t.page.locator('#dbNotCut').count()+await t.page.locator('#dbHrNotCut').count()+(/전환이 확정되지 않았습니다/.test(await t.page.locator('body').innerText())?1:0);
    const hrTabs=Object.keys(sc.HR_DB||{}).map(k=>R[k][0]); const calls=t.sheetCalls.filter(u=>/S01_PIPELINE|S03_PROJECT|S12_ESTIMATE|S14_HISTORY|S11_GRADE/.test(decodeURIComponent(u))||(f!=='settings.html'&&hrTabs.some(x=>decodeURIComponent(u).includes(x)))).length;   // v4.6.0: 인력 시트 18개도 읽지 않는다(설정 화면의 데이터 점검 · 이전 도구는 예외)
    const ok=t.errs.length===0&&nc===0&&calls===0; if(!ok) bad++;
    console.log((ok?'ok   ':'FAIL ')+f+' errs='+t.errs.length+' notCut='+nc+' 이전된시트호출='+calls+(t.errs.length?' :: '+t.errs.join(' | ').slice(0,300):''));
    await t.close(); }
  console.log(bad?'FAIL '+bad:'ALL OK'); process.exit(bad?1:0); })();
