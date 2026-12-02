// 포화도(객실당 숙박 수요) — 집계 로직 (수집 스크립트·테스트 공유)
// 수요 = 최근 12개월 월평균 외지인+외국인 방문자 × 숙박 비중(관광 수요 강도 API, 있으면)
// 공급 = 영업 중 업소의 신고 객실 수 합계
// 지표 = 수요/객실, 전국 시군구 분포에서의 백분위(pct, 높을수록 수요 여유)
export const SAT_MIN = { rooms: 30, places: 5, cov: 0.7 }; // 표본이 작거나 객실 수 신고율이 낮으면 백분위 산정에서 제외
// cov(객실 수 신고율) — 신고 객실만 분모로 쓰므로 신고율이 낮으면 객실이 적게 잡혀 수요가 부풀려진다
// (2026-12-02 실측: 서울 관악구 19%·양천구 15% — 도시민박 대부분 객실 수 미기재). 보정 추정 대신 판정 보류.

/**
 * records(영업 중 포함 전체) + visitors(sgg 노드) → bySgg {rooms,n,dem,vpr,pct}
 * stay(선택): { bySgg: {'시도|시군구': 비율%}, bySido: {'시도': 비율%} } — 숙박 비중 보정
 */
export function buildSaturation(records, visitors, stay = null) {
  const months = visitors.months || [];
  const n = months.length;
  const win = Math.min(12, n);
  if (!win) return { bySgg: {} };

  // 공급: 시군구별 영업 중 객실 합 (rooms 미신고 업소는 n에만 포함)
  const supply = {};
  for (const r of records) {
    if (r.status !== 'open' || !r.sido || !r.sgg) continue; // normalize.mjs의 상태 코드
    const key = `${r.sido}|${r.sgg}`;
    const s = (supply[key] ??= { rooms: 0, n: 0, nRooms: 0 });
    s.n += 1;
    if (Number.isFinite(r.rooms) && r.rooms > 0) { s.rooms += r.rooms; s.nRooms += 1; }
  }

  // 수요: 최근 12개월 월평균 외지인+외국인 (숙박 비중이 있으면 숙박 인원으로 보정)
  const bySgg = {};
  for (const [key, s] of Object.entries(supply)) {
    const node = visitors.sgg?.[key];
    if (!node || s.rooms <= 0) continue;
    let dem = 0;
    for (let i = n - win; i < n; i++) dem += (node.out[i] || 0) + (node.frgn[i] || 0);
    dem /= win;
    if (dem <= 0) continue;
    const ratio = stay ? (stay.bySgg?.[key] ?? stay.bySido?.[key.split('|')[0]] ?? null) : null;
    const entry = { rooms: s.rooms, n: s.n, cov: Math.round((s.nRooms / s.n) * 100) / 100, dem: Math.round(dem), vpr: dem / s.rooms };
    if (ratio != null && ratio > 0) {
      entry.stay = ratio;
      entry.dem = Math.round((dem * ratio) / 100);
      entry.vpr = entry.dem / s.rooms;
    }
    bySgg[key] = entry;
  }

  // 백분위: 표본 충분한 시군구 분포 기준 (작은 곳도 조회는 되게 pct만 그 분포로 계산)
  const pool = Object.values(bySgg)
    .filter((v) => v.rooms >= SAT_MIN.rooms && v.n >= SAT_MIN.places && v.cov >= SAT_MIN.cov)
    .map((v) => v.vpr)
    .sort((a, b) => a - b);
  for (const v of Object.values(bySgg)) {
    if (pool.length >= 10 && v.cov >= SAT_MIN.cov) {
      let below = 0;
      for (const x of pool) { if (x < v.vpr) below += 1; else break; }
      v.pct = Math.round((below / pool.length) * 100) / 100;
    }
    v.vpr = Math.round(v.vpr * 10) / 10;
  }
  return { bySgg, poolSize: pool.length };
}
