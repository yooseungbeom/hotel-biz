// 수익 계산 순수 모델 — 웹과 테스트가 공유
export const DAYS_PER_MONTH = 30.4;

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
  const feeCost = (grossRevenue + dayUseRevenue) * effFee;
  const variableCost = (soldNights + dayUses) * p.varCost; // 대실도 청소·소모품 발생
  const fixedCost = p.rent + p.labor + p.fixed;
  const interest = (loan * loanRate) / 12; // 월 이자 (원리금 아님)
  const netMonthly = grossRevenue + dayUseRevenue - feeCost - variableCost - fixedCost - interest;
  const tax = netMonthly > 0 ? netMonthly * taxRate : 0;
  const netAfterTax = netMonthly - tax;

  const totalInvest = p.deposit + p.capex;
  const equity = Math.max(0, totalInvest - loan); // 자기자본
  const annualReturn = equity > 0 ? (netAfterTax * 12) / equity : null;
  // 대실 공헌이익: 숙박이 메워야 할 고정비를 줄여줌
  const dayUseMargin = dayUseRevenue * (1 - effFee) - dayUses * p.varCost;
  const toCover = Math.max(0, fixedCost + interest - dayUseMargin);
  // 손익분기 가동률: 고정비+이자−대실이익 = 판매객실수 × (ADR×(1-실효수수료) − 변동비)
  const marginPerNight = p.adr * (1 - effFee) - p.varCost;
  const bepOcc = marginPerNight > 0 ? toCover / (p.rooms * DAYS_PER_MONTH * marginPerNight) : null;
  // 손익분기 요금: 현 가동률에서 순익 0이 되는 ADR
  const bepAdr =
    p.occ > 0 && (1 - effFee) > 0
      ? Math.max(0, (toCover / (p.rooms * DAYS_PER_MONTH * p.occ) + p.varCost) / (1 - effFee))
      : null;
  // 회수 기간(개월): 비회수 투자(시설·권리금) ÷ 세후 순익
  const paybackMonths = netAfterTax > 0 ? p.capex / netAfterTax : null;
  return {
    grossRevenue, dayUseRevenue, feeCost, variableCost, fixedCost, interest, netMonthly, tax, netAfterTax,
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

/** 민감도 그리드: 가동률(행) × ADR(열) → 월 순익 */
export function sensitivity(p, occSteps, adrSteps) {
  return occSteps.map((occ) =>
    adrSteps.map((adr) => profit({ ...p, occ, adr }).netMonthly),
  );
}
