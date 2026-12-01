// 외래관광객조사(시·도 단위) 지도 지표 — 숙박유형 비율(KOSIS 공표) + 일행 규모(원자료 자체 집계)
export const SMALL_N = 100; // 이보다 응답자가 적은 시·도는 '표본 적음'으로 흐리게

// 시·도 표시 위치(경계 중심이 아니라 겹치지 않게 잡은 대표 위치)
export const SIDO_CENTER = {
  서울: [126.98, 37.56], 인천: [126.55, 37.45], 경기: [127.42, 37.78], 강원: [128.3, 37.75],
  충북: [127.75, 36.8], 충남: [126.78, 36.55], 세종: [127.26, 36.58], 대전: [127.42, 36.33],
  전북: [127.1, 35.72], 광주: [126.85, 35.16], 전남: [126.92, 34.75], 경북: [128.75, 36.35],
  대구: [128.6, 35.87], 울산: [129.31, 35.54], 부산: [129.07, 35.18], 경남: [128.25, 35.3], 제주: [126.55, 33.38],
};

// col = data/ivs-lodging.json cols 위치, party = data/ivs-party.json party 버킷 위치(0=혼자, 1=2명)
export const IVS_METRICS = [
  { id: 'hotel', label: '호텔 이용', col: 0 },
  { id: 'guesthouse', label: '게스트하우스·호스텔 이용', col: 2 },
  { id: 'minbak', label: '민박·펜션 이용', col: 3 },
  { id: 'motel', label: '모텔·여관 이용', col: 4 },
  { id: 'relative', label: '친척·친구 집', col: 1 },
  { id: 'solo', label: '혼자 온 여행객', party: 0 },
  { id: 'pair', label: '2명 일행', party: 1 },
];

/** 분기 잠정치 표 {name: {y2025:{q}, y2026:{q}}} → 같은 분기 비교 [{name, cells:[{q, a(2025), b(2026), d(%p)}]}] */
export function quarterCompare(table) {
  if (!table) return [];
  return Object.entries(table).map(([name, v]) => ({
    name,
    cells: (v.y2026?.q || []).map((b, i) => {
      const a = v.y2025?.q?.[i] ?? null;
      return { q: i + 1, a, b, d: a == null || b == null ? null : Math.round((b - a) * 10) / 10 };
    }),
  }));
}

/** 지표 → 시·도 점 피처 [{geometry, properties:{sido, v, label, small, n}}] */
export function ivsMapFeatures(lodging, party, metricId) {
  const m = IVS_METRICS.find((x) => x.id === metricId);
  if (!m || !lodging?.bySido) return [];
  const out = [];
  for (const [sido, center] of Object.entries(SIDO_CENTER)) {
    const n = party?.bySido?.[sido]?.n ?? null;
    let v = null;
    if (m.col != null) v = lodging.bySido[sido]?.all?.[m.col] ?? null;
    else v = party?.bySido?.[sido]?.party?.[m.party] ?? null;
    const known = m.col != null ? !!lodging.bySido[sido] : !!party?.bySido?.[sido];
    if (!known) continue;
    out.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: center },
      properties: { sido, v: v ?? 0, label: `${sido}\n${v == null ? '응답 없음' : `${v}%`}`, small: n != null && n < SMALL_N, n },
    });
  }
  return out;
}
