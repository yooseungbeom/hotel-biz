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

/** 앱 시도 약칭(지방행정 인허가 기준) → 조사 시도. 전남광주 통합 후엔 자치구(…구)=옛 광주, 시·군=옛 전남 */
export function shortSidoKey(sido, sgg) {
  if (!sido) return null;
  if (sido === '전남광주') return /구$/.test(String(sgg || '').trim()) ? '광주' : '전남';
  return SIDO_CENTER[sido] ? sido : null;
}

/** 시도 요약(배지·신호등·계산기용): 주요 숙박 비율, 첫해 대비 민박, 일행 혼자/2명, 표본 적음 */
export function ivsBrief(data, sidoKey) {
  const L = data?.lodging?.bySido?.[sidoKey];
  if (!L) return null;
  const P = data.party?.bySido?.[sidoKey] ?? null;
  const years = Object.keys(L.trend || {}).sort();
  const first = years[0];
  const fromV = first && first !== String(data.lodging.year) ? L.trend[first]?.[3] : null;
  return {
    sido: sidoKey, year: data.lodging.year,
    hotel: L.all[0], guesthouse: L.all[2], minbak: L.all[3], motel: L.all[4],
    minbakFrom: fromV != null ? { year: first, v: fromV } : null,
    solo: P?.party?.[0] ?? null, pair: P?.party?.[1] ?? null, partyYear: data.party?.year ?? null,
    n: P?.n ?? null, small: P?.n != null && P.n < SMALL_N,
  };
}

const pctTxt = (v) => (v == null ? '응답 없음' : `${v}%`);
/** 요약 한 줄(HTML 조각, 숫자만 들어감) */
export function ivsBriefHtml(b) {
  if (!b) return '';
  const trend = b.minbakFrom && b.minbak != null ? ` <small>(${b.minbakFrom.year} ${b.minbakFrom.v}%${b.minbak > b.minbakFrom.v ? '↑' : b.minbak < b.minbakFrom.v ? '↓' : ''})</small>` : '';
  return `🌏 <b>${b.sido} 방문 외국인</b> ${b.year}: 호텔 <b>${pctTxt(b.hotel)}</b> · 게스트하우스 <b>${pctTxt(b.guesthouse)}</b> · 민박·펜션 <b>${pctTxt(b.minbak)}</b>${trend}`
    + (b.solo != null ? ` · 일행 혼자 <b>${b.solo}%</b> · 2명 <b>${b.pair}%</b>` : '')
    + (b.small ? ` <small>⚠️ 응답자 ${b.n}명(표본 적음)</small>` : '');
}

/** 객실 수를 일행 규모 비율로 단순 환산 — 일행 1팀 = 객실 1개 가정, 최대 나머지 방식으로 합을 맞춤 */
export function roomMixFromParty(rooms, party) {
  if (!Array.isArray(party)) return null;
  const n = Math.max(0, Math.round(rooms || 0));
  const total = party.reduce((a, b) => a + (b || 0), 0) || 1;
  const raw = party.map((p) => ((p || 0) / total) * n);
  const out = raw.map(Math.floor);
  let left = n - out.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k][1]]++;
  return out;
}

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
