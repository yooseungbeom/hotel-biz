// 수익 계산 순수 모델 — 웹과 테스트가 공유
export const DAYS_PER_MONTH = 30.4;
// 간이과세 기준(2026-12-03 원문 3회 대조): 직전 연도 공급대가 1억400만원 미만(부가가치세법 제61조·시행령 제109조①),
// 납부세액 = 공급대가 × 업종별 부가가치율(숙박업 25%, 시행령 제111조②) × 10%(법 제30조·제63조②), 공급대가 4,800만원 미만은 납부 면제(법 제69조①)
export const SIMPLE_VAT = { limit: 104_000_000, exempt: 48_000_000, valueAdded: 0.25, rate: 0.1 };

/**
 * @param {object} p
 *  rooms 객실 수, adr 평균 1박 요금(원), occ 가동률(0~1), fee OTA 수수료율(0~1),
 *  rent 월세, labor 인건비(월), fixed 기타 고정비(월), varCost 객실당 1박 변동비,
 *  deposit 보증금, capex 시설·권리금 등 비회수 투자
 *  — 상세(선택, 기본 0이면 기존과 동일):
 *  directShare 직예약 비중(0~1, 이 비중엔 OTA 수수료 없음), loan 대출금,
 *  loanRate 대출 연금리(0~1), taxRate 세율(0~1, 양(+)의 순익에만 적용),
 *  dayUsePrice 대실 1건 요금(원), dayUseCount 일평균 대실 건수
 */
export function profit(p) {
  const directShare = p.directShare || 0;
  const loan = p.loan || 0;
  const loanRate = p.loanRate || 0;
  const taxRate = p.taxRate || 0;

  const soldNights = p.rooms * DAYS_PER_MONTH * p.occ;
  const grossRevenue = soldNights * p.adr;
  const dayUses = (p.dayUseCount || 0) * DAYS_PER_MONTH; // 월 대실 건수
  const dayUseRevenue = dayUses * (p.dayUsePrice || 0);
  const effFee = p.fee * (1 - directShare); // 직예약 비중만큼 수수료 제외
  // 일반과세자 숙박 요금은 부가세 10% 포함가 → 매출의 1/11은 납부할 부가세. OTA 수수료는 결제 총액 기준
  // 간이과세자(vatSimple): 연 공급대가 4,800만원 미만은 납부 면제, 1억400만원 미만은 공급대가 × 부가가치율 25% × 10%,
  // 그 이상이면 간이과세 대상이 아니므로 일반과세와 같이 계산한다. 매입세액 공제는 반영하지 않는다(실제 납부액은 더 적을 수 있음).
  const annualSales = (grossRevenue + dayUseRevenue) * 12;
  let vatKind = 'none';
  let vatShare = 0;
  if (p.vatIncluded) { vatKind = 'general'; vatShare = 1 / 11; }
  else if (p.vatSimple) {
    if (annualSales < SIMPLE_VAT.exempt) vatKind = 'simple-exempt';
    else if (annualSales < SIMPLE_VAT.limit) { vatKind = 'simple'; vatShare = SIMPLE_VAT.valueAdded * SIMPLE_VAT.rate; }
    else { vatKind = 'simple-over'; vatShare = 1 / 11; }
  }
  const vat = (grossRevenue + dayUseRevenue) * vatShare;
  const feeCost = (grossRevenue + dayUseRevenue) * effFee;
  const variableCost = (soldNights + dayUses) * p.varCost; // 대실도 청소·소모품 발생
  const fixedCost = p.rent + p.labor + p.fixed;
  const interest = (loan * loanRate) / 12; // 월 이자 (원리금 아님)
  const netMonthly = grossRevenue + dayUseRevenue - vat - feeCost - variableCost - fixedCost - interest;
  const tax = netMonthly > 0 ? netMonthly * taxRate : 0;
  const netAfterTax = netMonthly - tax;

  const totalInvest = p.deposit + p.capex;
  const equity = Math.max(0, totalInvest - loan); // 자기자본
  const annualReturn = equity > 0 ? (netAfterTax * 12) / equity : null;
  // 대실 공헌이익: 숙박이 메워야 할 고정비를 줄여줌
  const keep = 1 - effFee - vatShare; // 판매가 1원당 남는 몫 (수수료·부가세 차감)
  const dayUseMargin = dayUseRevenue * keep - dayUses * p.varCost;
  const toCover = Math.max(0, fixedCost + interest - dayUseMargin);
  // 손익분기 가동률: 고정비+이자−대실이익 = 판매객실수 × (ADR×(1-수수료-부가세) − 변동비)
  const marginPerNight = p.adr * keep - p.varCost;
  const bepOcc = marginPerNight > 0 ? toCover / (p.rooms * DAYS_PER_MONTH * marginPerNight) : null;
  // 손익분기 요금(부가세 포함 판매가): 현 가동률에서 순익 0이 되는 ADR
  const bepAdr =
    p.occ > 0 && keep > 0
      ? Math.max(0, (toCover / (p.rooms * DAYS_PER_MONTH * p.occ) + p.varCost) / keep)
      : null;
  // 회수 기간(개월): 비회수 투자(시설·권리금) ÷ 세후 순익
  const paybackMonths = netAfterTax > 0 ? p.capex / netAfterTax : null;
  return {
    grossRevenue, dayUseRevenue, vat, vatKind, annualSales, feeCost, variableCost, fixedCost, interest, netMonthly, tax, netAfterTax,
    annualReturn, bepOcc, bepAdr, paybackMonths, totalInvest, equity,
  };
}

/**
 * 투자금(시설·권리금) 회수 요약 — 그래프·표시용
 * @returns {state:'ok'|'never'|'no-invest', years?, cum5y?, capex}
 */
export function paybackSummary(r, p) {
  const capex = p.capex || 0;
  if (capex <= 0) return { state: 'no-invest', capex };
  if (r.netAfterTax <= 0) return { state: 'never', capex };
  return { state: 'ok', years: r.paybackMonths / 12, cum5y: r.netAfterTax * 60, capex };
}

/**
 * 매입(자가) 기준 수익 — purchasePrice가 있을 때만.
 * 매입하면 월세·보증금이 없고, 취득세 등 부대비용(acqRate, 기본 4.6%)이 투자에 더해짐.
 * 총투자 = 매입가 + 부대비용 + 시설비(capex). 대출 이자는 profit()의 loan/loanRate로 반영.
 */
export const DEFAULT_ACQ_RATE = 0.046; // 비주택(상업용) 취득세·지방교육세·농특세 합 4.6%
export function purchaseReturn(p) {
  const price = p.purchasePrice || 0;
  if (price <= 0) return null;
  const acqRate = p.acqRate ?? DEFAULT_ACQ_RATE;
  const own = profit({ ...p, rent: 0, deposit: 0 });
  const acqCost = Math.round(price * acqRate);
  const totalInvest = price + acqCost + (p.capex || 0);
  const equity = Math.max(0, totalInvest - (p.loan || 0));
  const annual = own.netAfterTax * 12;
  return {
    monthlyNet: own.netAfterTax,
    acqCost,
    totalInvest,
    equity,
    yieldOnInvest: annual / totalInvest,
    equityYield: equity > 0 ? annual / equity : null,
    paybackYears: annual > 0 ? totalInvest / annual : null,
  };
}

/** 성수기 반영 월별 순익 — 월 가동률 = 기본 가동률 × 지수/100 (5~95%) */
export function seasonalRevenue(p, index) {
  const months = index.map(({ month, index: idx }) => {
    const occ = Math.min(95, Math.max(5, Math.round(p.occ * 100 * idx / 100)));
    return { month, index: idx, occ, net: profit({ ...p, occ: occ / 100 }).netAfterTax };
  });
  return {
    months,
    annualNet: months.reduce((a, m) => a + m.net, 0),
    flatAnnualNet: profit(p).netAfterTax * 12,
    lossMonths: months.filter((m) => m.net < 0).length,
    worst: months.reduce((a, m) => (m.net < a.net ? m : a), months[0]),
  };
}

/** 민감도 그리드: 가동률(행) × ADR(열) → 월 순익 */
export function sensitivity(p, occSteps, adrSteps) {
  return occSteps.map((occ) =>
    adrSteps.map((adr) => profit({ ...p, occ, adr }).netMonthly),
  );
}
