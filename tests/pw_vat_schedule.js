// tests/pw_vat_schedule.js — 부가세 납부 일정(v3.13.0) 화면 시험: 월마감 리포트·자금수지·대시보드가 S13 행 없이도 2기 확정 부가세를 반영.
// 시나리오: 2기 예정은 예정고지(실납부 2,257,000), 2기 확정 행은 시트에 없음. 기대 2F 예상액 = 5,951,384(2P 스냅샷)+2,600,000(10~12월)−468,615(그 밖의 공제 직전 분기 예상)−2,257,000.
const {open}=require('./_pw_helpers.js');
let pass=0,fail=0;const ck=(c,l)=>{if(c)pass++;else{fail++;console.log('  ✗',l);}};
const H13=['vat_id','year','quarter_code','period_start','period_end','due_date','sales_vat','purchase_vat','estimated_payment','actual_payment','paid_date','cashflow_reflected','status','memo','filing_type','other_deduct_vat','carry_offset','declared_tax'];
const S13=[H13,
['VAT-2026-1P','2026','1P','2026-01-01','2026-03-30','2026-04-25','1512225','1430000','82225','0','2026-04-01','Y','납부완료','1기 예정'],
['VAT-2026-1F','2026','1F','2026-04-01','2026-06-30','2026-07-25','13350750','8290000','5060750','4522320','2026-08-03','Y','납부완료','1기 확정','','468615'],
['VAT-2026-2P','2026','2P','2026-07-01','2026-09-30','2026-10-25','12817835','6866451','5951384','2257000','2026-10-30','Y','납부완료','2기 예정','고지']];
const base={S02_CASHFLOW_EST:[['year_month','est_inflow']],S13_VAT:S13,
S01_PIPELINE:[['pipeline_id','opportunity','client','end_client','probability','contract_amount','expected_start','expected_end','payment_cycle','status'],['PL-1','x','c','','80','13000000','2026-01-01','2026-12-31','기타','수주']],
S03_PROJECT:[['project_id','pipeline_id','project_name','client','contract_amount','start_date','end_date','status'],['PRJ-1','PL-1','p','c','13000000','2026-01-01','2026-12-31','수주']],
S04_REVENUE:[['revenue_id','project_id','year_month','tax_invoice_amt','cash_recv_amt','cash_recv_date','is_received','memo','vat_amt'],
 ['R1','PRJ-1','2026-10','10000000','11000000','2026-11-05','Y','','1000000'],['R2','PRJ-1','2026-11','10000000','11000000','2026-12-05','N','','1000000'],['R3','PRJ-1','2026-12','10000000','11000000','2027-01-05','N','','1000000']],
S05_COST:[['cost_id','project_id','year_month','cost_type','person_name','unit_price','mm','amount','payment_date','vat_amt'],['C1','PRJ-1','2026-11','','a','','','4000000','2026-12-10','400000']],
S06_FIXED_COST:[['fixed_id']],
S10_SETTINGS:[['setting_key','setting_value','category'],['report_balance','2026-11-30|73786612','']],
S08_DETAIL:[['txn_id','txn_date']]};
// 연결 결과: 2기 예정 고지 + 10~12월 매출세액 300만, 매입세액(11월)40만 → 2F 확정 = (2P 스냅샷 12,817,835−6,866,451=5,951,384) + (3,000,000−400,000) − 2,257,000 = 6,294,384
const EXPECT_2F=5951384+2600000-468615-2257000;
(async()=>{
 // ① 월마감 리포트
 let t=await open('report.html',base,{today:'2026-12-05T10:00:00+09:00',wait:3500});
 ck(!t.errs.length,'report 오류 없음 '+t.errs.join('|'));
 await t.page.fill('#endDate','2027-01-31');await t.page.dispatchEvent('#endDate','change');await t.page.waitForTimeout(500);
 let txt=await t.page.evaluate(()=>document.getElementById('paper').innerText.replace(/\s+/g,' '));
 ck(txt.includes('세금 (부가세)'),'리포트: 세금(부가세) 묶음 표시');
 ck(txt.includes('2026 2F 부가세'),'리포트: S13에 2기 확정 행이 없어도 2026 2F 부가세 표시');
 ck(txt.includes(EXPECT_2F.toLocaleString()),'리포트: 2F 예상액 '+EXPECT_2F.toLocaleString()+' 표시');
 ck(txt.includes('반기 합산, 예정고지 차감'),'리포트: 반기 합산·예정고지 차감 안내');
 ck(txt.includes('이미 낸 부가세')&&txt.includes('2026 2P 부가세 2,257,000원'),'리포트: 이미 낸 2P는 참고 문구로만');
 // 이중 차감 방지: 출금 합계에 2,257,000(2P)이 들어가지 않음 — 세금 묶음은 1건
 ck(/세금 \(부가세\) \(1건\)/.test(txt),'리포트: 부가세 묶음 1건(납부 완료분은 합계 제외)');
 console.log('  출금합계 텍스트:',(txt.match(/출금 예정 합계 -[\d,]+/)||[''])[0]);
 await t.close();
 // ② 자금수지 추정 재계산
 t=await open('cashflow.html',base,{today:'2026-12-05T10:00:00+09:00',wait:3500});
 ck(!t.errs.length,'cashflow 오류 없음 '+t.errs.join('|'));
 const bn=await t.page.evaluate(()=>{const e=document.getElementById('vatBanner');return e?e.innerText:'';});
 ck(bn.includes('2027-01-25')&&bn.includes(EXPECT_2F.toLocaleString()),'자금수지 배너: 2027-01-25 '+EXPECT_2F.toLocaleString()+' 추정 · got '+bn.replace(/\s+/g,' '));
 await t.page.click('#recalcBtn');await t.page.waitForTimeout(2500);
 const w=t.writes['S02_CASHFLOW_EST'];
 ck(!!w,'S02 쓰기 발생');
 if(w){const by={};w.slice(1).forEach(r=>by[r[0]]=r);
  ck(Number(by['2026-08'][3])===4522320,'8월 부가세 = 실납부 4,522,320(납부일 8월) got '+by['2026-08'][3]);
  ck(Number(by['2026-10'][3])===2257000,'10월 부가세 = 2,257,000 got '+by['2026-10'][3]);
  ck(Number(by['2026-04'][3]||0)===0,'4월(1P 실납부 0원) = 0 got '+by['2026-04'][3]);
  ck(Number(by['2026-07'][3]||0)===0,'7월(1F 기한 월)에는 반영 안 됨(8월에 반영) got '+by['2026-07'][3]);
  ck(Number(by['2026-12'][3]||0)===0,'12월 0 got '+by['2026-12'][3]);}
 await t.close();
 // ③ 대시보드 알림 (2027-01-05 → 2F 기한 D-20)
 t=await open('index.html',base,{today:'2027-01-05T10:00:00+09:00',wait:3500});
 ck(!t.errs.length,'index 오류 없음 '+t.errs.join('|'));
 const di=await t.page.evaluate(()=>document.body.innerText.replace(/\s+/g,' '));
 ck(/부가세 2기 확정 납부 D-20/.test(di),'대시보드: 부가세 2기 확정 납부 D-20 알림(S13 행 없이) got '+(di.match(/부가세[^ ]* [^ ]* 납부 D-\d+/)||['없음'])[0]);
 await t.close();
 console.log('pass',pass,'fail',fail);process.exit(0);
})();
