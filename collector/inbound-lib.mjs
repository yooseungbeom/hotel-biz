// 출입국관광통계(방한 외래관광객) — 집계 로직 (수집 스크립트·테스트 공유)
// 응답 item은 국적별 행이며, '전체' 합계 행 또는 대륙 소계 행이 섞여 올 수 있어 방어적으로 집계한다.

const norm = (s) => String(s ?? '').replace(/\s+/g, '');
const TOTAL_RE = /^(전체|총계|합계)$/;
// 한국관광공사 통계의 대륙·그룹 소계 표기 (정확 일치로만 제외 — '호주' 같은 국가명과 충돌 방지)
const SUBTOTALS = new Set(['아시아주', '미주', '구주', '대양주', '아프리카주', '교포', '교포소계', '기타']);

/** 한 달치 국적별 행 → 방한객 총수. 합계 행 우선, 없으면 소계 제외 합산 */
export function monthlyTotal(items) {
  if (!Array.isArray(items) || !items.length) return null;
  const total = items.find((it) => TOTAL_RE.test(norm(it.natKorNm)));
  if (total) return Number(total.num) || 0;
  let sum = 0;
  for (const it of items) {
    if (SUBTOTALS.has(norm(it.natKorNm))) continue;
    sum += Number(it.num) || 0;
  }
  return sum;
}

/**
 * {'YYYY-MM': items[]} + 월 목록 → {months, total[], yoy}
 * yoy = 자료가 있는 가장 최근 월 vs 그 12개월 전 (어느 한쪽 없으면 null)
 */
export function buildInbound(byMonth, months) {
  const total = months.map((m) => (byMonth[m] ? monthlyTotal(byMonth[m]) : null));
  let yoy = null;
  for (let i = months.length - 1; i >= 0; i--) {
    if (total[i] == null) continue;
    const [y, m] = months[i].split('-');
    const prevIdx = months.indexOf(`${Number(y) - 1}-${m}`); // 전년 동월 (월 문자열 기준)
    const prev = prevIdx >= 0 ? total[prevIdx] : null;
    if (prev > 0) yoy = total[i] / prev - 1;
    break;
  }
  return { months, total, yoy };
}
