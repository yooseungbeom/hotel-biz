// 지역 인사이트 — 객실 수 분포, 성수기 지수 (순수 로직)

export const ROOM_BUCKETS = [
  { id: 'r10', label: '10실 이하' },
  { id: 'r20', label: '11~20실' },
  { id: 'r30', label: '21~30실' },
  { id: 'r50', label: '31~50실' },
  { id: 'r51', label: '51실 이상' },
];
const BUCKET_MAX = { r10: 10, r20: 20, r30: 30, r50: 50, r51: Infinity };
const bucketOf = (rooms) => ROOM_BUCKETS.find((b) => rooms <= BUCKET_MAX[b.id])?.id;

/** 선택 업종의 객실 수 구간 분포. myRooms가 있으면 해당 구간·더 큰 업소 비율 */
export function roomsDistribution(agg, cats, myRooms = null) {
  const counts = Object.fromEntries(ROOM_BUCKETS.map((b) => [b.id, 0]));
  for (const c of cats) for (const [k, n] of Object.entries(agg?.roomsHist?.[c] || {})) counts[k] = (counts[k] || 0) + n;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const rows = ROOM_BUCKETS.map((b) => ({
    ...b, n: counts[b.id], pct: total ? Math.round((counts[b.id] / total) * 1000) / 10 : 0,
  }));
  const mode = total ? rows.reduce((a, b) => (b.n > a.n ? b : a)) : null;
  let mine = null;
  let largerPct = null;
  if (myRooms > 0 && total) {
    const id = bucketOf(myRooms);
    mine = rows.find((r) => r.id === id);
    const idx = ROOM_BUCKETS.findIndex((b) => b.id === id);
    const larger = rows.slice(idx + 1).reduce((a, r) => a + r.n, 0);
    largerPct = Math.round((larger / total) * 100);
  }
  return { rows, total, mode, mine, largerPct };
}

/**
 * 성수기 지수 — 숙박 수요 대리지표인 외지인+외국인 방문자로, 같은 달끼리 평균 → 연평균 100.
 * v: {months:['YYYY-MM'...], out:[], frgn:[]}. 12개월 미만이면 null.
 */
export function seasonIndex(v) {
  if (!v?.months || v.months.length < 12) return null;
  const sum = Array(12).fill(0);
  const cnt = Array(12).fill(0);
  v.months.forEach((ym, i) => {
    const m = Number(ym.slice(5, 7)) - 1;
    const val = (v.out?.[i] || 0) + (v.frgn?.[i] || 0);
    sum[m] += val;
    cnt[m] += 1;
  });
  const avgByMonth = sum.map((s, m) => (cnt[m] ? s / cnt[m] : 0));
  const annual = avgByMonth.reduce((a, b) => a + b, 0) / 12;
  if (!annual) return null;
  return avgByMonth.map((a, m) => {
    const index = Math.round((a / annual) * 100);
    return { month: m + 1, index, tier: index >= 110 ? 'peak' : index <= 90 ? 'low' : 'mid' };
  });
}

/** 월별 가동률 추정 = 기본 가동률 × 지수/100 (5~95% 범위) — 방문자 변동을 가동률에 1:1 반영하는 단순 가정 */
export function seasonalOccupancy(baseOcc, index) {
  return index.map(({ month, index: idx }) => ({
    month, index: idx, occ: Math.min(95, Math.max(5, Math.round((baseOcc * idx) / 100))),
  }));
}
