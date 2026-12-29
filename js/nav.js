// HFC nav.js v2.0 — 사이드바·탭바 단일 렌더(메뉴 변경은 이 파일만 수정)
// v2.9.28: 배포 버전 표시 — 실제 실행 중인 배포가 어느 버전인지 화면에서 바로 구분할 수 있게(사용자 요청).
// 새 버전 배포 시 이 상수 하나만 갱신하면 전 화면(사이드바+모바일 탭바)에 자동 반영된다.
const HFC_VERSION = 'v4.4.0';
const NAV_ITEMS=[
  ['dash','🏠','대시보드','index.html',true],
  ['pipeline','📋','사업기회','pipeline.html',true],
  ['estimate','📊','견적','estimate.html',true],
  ['project','📁','프로젝트','project.html',true],
  ['input','🧾','세금계산서','input.html',true],
  ['fixed','🏢','고정비','fixed.html',false],
  ['cashflow','💰','자금수지','cashflow.html',true],
  ['vat','🧾','부가세','vat.html',false],
  ['payout','💳','지급 스케줄','payout.html',false],
  ['change','🔁','프로젝트 변경','change.html',false],
  ['report','📑','월마감 리포트','report.html',false],
  // v2.9.76 인력 관리 그룹(통합 설계서 v0.9 §6.1·6.2: 부가세 다음에 구분선 + 그룹, 기존 메뉴 순서는 그대로). v2.9.81 후보자 관리 메뉴 추가, 기존 LNB "인력 프로필" 제거(profile.html 파일과 데이터는 그대로 둔다).
  ['sep'],
  ['stf_req','🧑‍💼','인력 의뢰','request.html',false,'인력 관리'],
  ['candidate','👥','후보자 관리','candidate.html',false],
  ['party','🤝','거래처 관리','party.html',false],
  ['sep'],
  ['guide','📖','업무 안내','guide.html',false],   // v3.17.3 업무 안내(설계서 guide-manual-design v0.1)
  ['users','👤','사용자 관리','users.html',false],   // v4.0.0 사용자 관리(Phase 1 설계서 §6, 관리자 전용)
  ['perms','🔐','권한관리','perms.html',false],   // v4.1.0 권한관리(Phase 1 설계서 §7, 관리자 전용)
  ['settings','⚙️','설정','settings.html',false],
];
// 구분선은 사이드바에서만 그리고, 모바일 탭바·더보기에서는 건너뛴다. 의뢰 상세는 인력 의뢰 메뉴를 활성으로 둔다(page 이름 별칭).
const NAV_ALIAS={stf_req_detail:'stf_req',stf_cand_detail:'candidate',stf_intake:'candidate',stf_cand_add:'stf_req'};
// v4.1.0(1-B): 권한표 기준 메뉴(Phase 1 설계서 §8) — 권한이 「보기」 이상인 화면만 표시한다. 판정은 js/perm.js permCanView 한 곳.
// 화면 표시 제어는 편의 기능이며 실제 차단은 DB 접근 규칙과 시트 공유 설정이 담당한다.
function navCan(k){ if(k==='sep') return true; return typeof permCanView==='function'&&permCanView(k); }
function navVisible(){   // 볼 수 있는 메뉴만 남기고, 맨 앞·맨 뒤·연속 구분선은 뺀다
  const out=[]; NAV_ITEMS.filter(x=>navCan(x[0])).forEach(x=>{ if(x[0]==='sep'&&(!out.length||out[out.length-1][0]==='sep')) return; out.push(x); });
  while(out.length&&out[out.length-1][0]==='sep') out.pop();
  return out;
}
const navItemsOnly=()=>navVisible().filter(x=>x[0]!=='sep');
function renderNav(active){
  active=NAV_ALIAS[active]||active;
  const sn=document.querySelector('nav.side-nav');
  if(sn) sn.innerHTML=navVisible().map(([k,ic,label,href,,group])=> k==='sep'
    ?'<div style="height:1px;background:var(--border,#E2E8F0);margin:6px 8px"></div>'
    :(group?`<div style="padding:4px 14px 2px;font-size:11px;color:var(--text3,#94A3B8)">${group}</div>`:'')
      +`<button class="side-nav-item${k===active?' active':''}" ${k===active?'':`onclick="location.href='${href}'"`}><span class="sn-icon">${ic}</span>${label}</button>`).join('\n')
    // v4.0.0: 메뉴가 늘어 화면 높이를 넘으면 메뉴 목록만 스크롤하고, 사용자·잠금·로그아웃 줄은 항상 아래에 보이게 한다(sticky).
    +`<div style="margin-top:auto;position:sticky;bottom:-20px;background:var(--surface,#fff);padding:10px 14px 20px;font-size:11px;color:var(--text3,#94A3B8);border-top:1px solid var(--border,#E2E8F0)"><div class="hfc-who" style="word-break:break-all;margin-bottom:6px">${typeof authWho==='function'?authWho():''}</div><div style="display:flex;gap:6px;margin-bottom:8px"><button onclick="navAccount()" style="flex:1;font-size:11px;padding:5px 0;border:1px solid var(--border,#E2E8F0);border-radius:7px;background:var(--surface,#fff);cursor:pointer;white-space:nowrap">내 계정</button><button onclick="authLockNow()" style="flex:1;font-size:11px;padding:5px 0;border:1px solid var(--border,#E2E8F0);border-radius:7px;background:var(--surface,#fff);cursor:pointer;white-space:nowrap">잠금</button><button onclick="authLogout()" style="flex:1;font-size:11px;padding:5px 0;border:1px solid var(--border,#E2E8F0);border-radius:7px;background:var(--surface,#fff);cursor:pointer;white-space:nowrap">로그아웃</button></div>HFC 경영관리 ${HFC_VERSION}</div>`;
  if(sn) sn.style.overflowY='auto';
  const tb=document.querySelector('nav.tab-bar');
  if(tb){
    const moreKeys=navItemsOnly().filter(x=>!x[4]).map(x=>x[0]);
    const moreActive=moreKeys.includes(active);
    tb.innerHTML=navItemsOnly().filter(x=>x[4]).map(([k,ic,label,href])=>
      `<button class="tab-item${k===active?' active':''}" ${k===active?'':`onclick="location.href='${href}'"`}><span class="tab-icon">${ic}</span>${label==='대시보드'?'홈':label}</button>`).join('\n')
      +`<button class="tab-item${moreActive?' active':''}" onclick="toggleMoreNav()"><span class="tab-icon">⋯</span>더보기</button>`;
  }
}
// v2.9.28: 모바일(사이드바 숨김)에서도 버전이 보이도록 헤더의 .app-logo에도 작게 배지 주입.
// 클래스 선택자로 붙여 10개 화면 HTML을 개별 수정할 필요 없이 이 파일만 갱신하면 전체 반영된다.
function renderVersionBadge(){
  // profile.html은 헤더 클래스가 app-logo가 아니라 app-title이라 함께 선택(화면마다 헤더 클래스명이 갈리는
  // 기존 비일관성 — 근본 통일은 별도 작업으로 남기고, 여기서는 두 클래스 다 대응해 배지 누락만 방지).
  document.querySelectorAll('.app-logo, .app-title').forEach(el=>{
    if(el.querySelector('.hfc-ver-badge')) return; // 중복 주입 방지
    const b=document.createElement('span');
    b.className='hfc-ver-badge';
    b.style.cssText='color:var(--text3,#94A3B8);font-weight:400;font-size:10px;margin-left:8px;opacity:.7';
    b.textContent=HFC_VERSION;
    el.appendChild(b);
  });
}
document.addEventListener('DOMContentLoaded',()=>{ const p=document.body.dataset.page; if(p) renderNav(p); renderVersionBadge(); });
if(document.readyState!=='loading'){ const p=document.body&&document.body.dataset.page; if(p) renderNav(p); renderVersionBadge(); }

// v2.5.3: 모바일 하단 탭 [더보기] — 고정비·부가세·설정 진입 경로
function toggleMoreNav(){
  let m=document.getElementById('moreNav');
  if(m){ m.remove(); return; }
  const active=NAV_ALIAS[document.body.dataset.page]||document.body.dataset.page;
  m=document.createElement('div'); m.id='moreNav';
  m.style.cssText='position:fixed;right:10px;bottom:64px;z-index:250;background:var(--surface,#fff);border:1px solid var(--border,#E2E8F0);border-radius:14px;box-shadow:0 8px 24px rgba(0,0,0,.14);padding:8px;min-width:150px';
  m.innerHTML=navItemsOnly().filter(x=>!x[4]).map(([k,ic,label,href])=>
    `<button style="display:flex;align-items:center;gap:10px;width:100%;padding:11px 12px;border:none;background:${k===active?'var(--blue-lt,#EFF6FF)':'none'};border-radius:9px;font-size:13px;cursor:pointer;color:${k===active?'var(--blue,#2563EB)':'inherit'};font-weight:${k===active?'700':'500'}" onclick="location.href='${href}'">${ic} ${label}</button>`).join('')
    +`<div style="height:1px;background:var(--border,#E2E8F0);margin:6px 4px"></div><button style="display:flex;align-items:center;gap:10px;width:100%;padding:11px 12px;border:none;background:none;border-radius:9px;font-size:13px;cursor:pointer" onclick="navAccount()">👤 내 계정</button><button style="display:flex;align-items:center;gap:10px;width:100%;padding:11px 12px;border:none;background:none;border-radius:9px;font-size:13px;cursor:pointer" onclick="authLockNow()">🔒 지금 잠금</button><button style="display:flex;align-items:center;gap:10px;width:100%;padding:11px 12px;border:none;background:none;border-radius:9px;font-size:13px;cursor:pointer" onclick="authLogout()">↩ 로그아웃</button>`;
  document.body.appendChild(m);
  setTimeout(()=>document.addEventListener('click',function h(e){ if(!m.contains(e.target)&&!e.target.closest('.tab-item')){m.remove();document.removeEventListener('click',h);} }),50);
}

// v4.0.0: 내 계정 — 비밀번호 변경(Phase 1 설계서 §8). 실제 처리는 js/auth.js authChangePw.
function navAccount(){
  const mn=document.getElementById('moreNav'); if(mn) mn.remove();
  let o=document.getElementById('navAcct'); if(o){ o.remove(); }
  o=document.createElement('div'); o.id='navAcct';
  o.style.cssText='position:fixed;inset:0;z-index:400;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;padding:16px';
  const inp='width:100%;box-sizing:border-box;height:40px;padding:0 10px;border:1px solid var(--border,#E2E8F0);border-radius:8px;font-size:14px;background:var(--surface,#fff);color:inherit;margin:4px 0 12px';
  const lab='display:block;font-size:12px;font-weight:600;color:var(--text2,#4A5568)';
  o.innerHTML=`<div style="width:100%;max-width:380px;background:var(--surface,#fff);border-radius:14px;padding:20px;color:var(--text,#1A202C)">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><b style="font-size:15px">👤 내 계정</b><button onclick="document.getElementById('navAcct').remove()" style="border:none;background:none;font-size:18px;cursor:pointer;color:var(--text3,#94A3B8)" aria-label="닫기">✕</button></div>
    <div style="font-size:13px;color:var(--text2,#4A5568);margin-bottom:14px">${typeof authWho==='function'?authWho():''}</div>
    <form onsubmit="navAcctSave();return false">
    <label style="${lab}" for="acOld">현재 비밀번호</label><input id="acOld" type="password" autocomplete="current-password" style="${inp}">
    <label style="${lab}" for="acNew">새 비밀번호 (10자 이상, 영문+숫자)</label><input id="acNew" type="password" autocomplete="new-password" style="${inp}">
    <label style="${lab}" for="acNew2">새 비밀번호 확인</label><input id="acNew2" type="password" autocomplete="new-password" style="${inp}">
    <div id="acMsg" role="alert" style="min-height:18px;font-size:12px;color:#DC2626;margin-bottom:8px"></div>
    <button id="acBtn" type="submit" style="width:100%;height:40px;border:none;border-radius:8px;background:var(--blue,#2563EB);color:#fff;font-size:14px;font-weight:600;cursor:pointer">비밀번호 변경</button>
    </form></div>`;
  document.body.appendChild(o);
  setTimeout(()=>{ const f=document.getElementById('acOld'); if(f) f.focus(); },50);
}
async function navAcctSave(){
  const g=id=>document.getElementById(id), msg=t=>{ g('acMsg').textContent=t||''; };
  const a=g('acNew').value, b=g('acNew2').value;
  if(!g('acOld').value) return msg('현재 비밀번호를 입력해 주세요.');
  if(a!==b) return msg('새 비밀번호 두 개가 같지 않습니다.');
  const btn=g('acBtn'); btn.disabled=true; btn.textContent='변경 중…'; msg('');
  const r=await authChangePw(g('acOld').value,a);
  btn.disabled=false; btn.textContent='비밀번호 변경';
  if(!r.ok) return msg(r.msg);
  g('navAcct').remove(); if(typeof toast==='function') toast(r.msg);
}

// v4.1.0: 권한 없는 화면에서 이동해 온 경우 사유를 한 번 표시한다(js/auth.js authPageGate). 이동 대상이 어느 화면이든 표시되도록 공통 모듈에 둔다.
window.addEventListener('load',()=>{ try{ const n=sessionStorage.getItem('hfc_notice'); if(n&&typeof toast==='function'){ sessionStorage.removeItem('hfc_notice'); setTimeout(()=>toast(n),300); } }catch(e){} });
