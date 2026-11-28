// 수익 계산 순수 모델 — 웹과 테스트가 공유
export const DAYS_PER_MONTH = 30.4;

/**
 * @param {object} p
 *  rooms 객실 수, adr 평균 1박 요금(원), occ 가동률(0~1), fee OTA 수수료율(0~1),
 *  rent 월세, labor 인건비(월), fixed 기타 고정비(월), varCost 객실당 1박 변동비,
 *  deposit 보증금, capex 시설·권리금 등 비회수 투자
 */
export function profit(p) {
  const soldNights = p.rooms * DAYS_PER_MONTH * p.occ;
  const grossRevenue = soldNights * p.adr;
  const feeCost = grossRevenue * p.fee;
  const variableCost = soldNights * p.varCost;
  const fixedCost = p.rent + p.labor + p.fixed;
  const netMonthly = grossRevenue - feeCost - variableCost - fixedCost;
  const totalInvest = p.deposit + p.capex;
  const annualReturn = totalInvest > 0 ? (netMonthly * 12) / totalInvest : null;
  // 손익분기 가동률: 고정비 = 판매객실수 × (ADR×(1-수수료) − 변동비)
  const marginPerNight = p.adr * (1 - p.fee) - p.varCost;
  const bepOcc = marginPerNight > 0 ? fixedCost / (p.rooms * DAYS_PER_MONTH * marginPerNight) : null;
  // 손익분기 요금: 현 가동률에서 순익 0이 되는 ADR
  const bepAdr =
    p.occ > 0 && (1 - p.fee) > 0
      ? (fixedCost / (p.rooms * DAYS_PER_MONTH * p.occ) + p.varCost) / (1 - p.fee)
      : null;
  // 회수 기간(개월): 비회수 투자(시설·권리금) 기준
  const paybackMonths = netMonthly > 0 ? p.capex / netMonthly : null;
  return { grossRevenue, feeCost, variableCost, fixedCost, netMonthly, annualReturn, bepOcc, bepAdr, paybackMonths, totalInvest };
}

/** 민감도 그리드: 가동률(행) × ADR(열) → 월 순익 */
export function sensitivity(p, occSteps, adrSteps) {
  return occSteps.map((occ) =>
    adrSteps.map((adr) => profit({ ...p, occ, adr }).netMonthly),
  );
}
