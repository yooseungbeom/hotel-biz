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
  { id: 'k-volume', group: '내국인', label: '내국인 숙박량 (만 박)', kor: 'volume' },
  { id: 'k-yoy', group: '내국인', label: '내국인 숙박 증감 (전년 대비)', kor: 'yoy' },
  { id: 'k-hotel', group: '내국인', label: '내국인 호텔 비중 (유료 숙박 중)', kor: '호텔' },
  { id: 'k-motel', group: '내국인', label: '내국인 모텔 비중 (유료 숙박 중)', kor: '모텔/여관' },
  { id: 'k-pension', group: '내국인', label: '내국인 펜션 비중 (유료 숙박 중)', kor: '펜션' },
];
for (const m of IVS_METRICS) m.group ??= '외국인';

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

// ── 내국인(국민여행조사) — 숙박시설유형별 이용 총량(천 박) ──
const NOT_PAID = ['가족/친지집', '무박여행'];
/** 유료 숙박 비중: 가족·친지집·무박 제외, 0 제외, 내림차순 */
export function korPaid(node, types) {
  if (!node) return null;
  const idx = types.map((t, i) => [t, i]).filter(([t]) => !NOT_PAID.includes(t));
  const paidTotal = Math.round(idx.reduce((a, [, i]) => a + (node.v[i] || 0), 0) * 10) / 10;
  const rel = node.v[types.indexOf('가족/친지집')] || 0;
  const items = idx.map(([type, i]) => ({ type, v: node.v[i] || 0, pct: paidTotal ? Math.round(((node.v[i] || 0) / paidTotal) * 1000) / 10 : 0 }))
    .filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  return { paidTotal, relativeShare: node.total ? Math.round((rel / node.total) * 1000) / 10 : null, items };
}
/** 시도 요약: 총 숙박량(만 박)·전년 대비·유료 숙박 상위 */
export function korBrief(kor, sidoKey) {
  const n = kor?.bySido?.[sidoKey];
  if (!n) return null;
  const p = korPaid(n, kor.types);
  return { sido: sidoKey, year: kor.year, totalMan: Math.round(n.total / 10), yoy: n.yoy, top: p.items, relativeShare: p.relativeShare, paidTotal: p.paidTotal };
}

/** 짧은 범위 안내 — 배지·신호등·계산기·지도 범례용 */
export const IVS_SCOPE = '시·도 단위까지만 공표되는 통계 — 시·군·구·동 값 아님';

/** 조사 정보(펼침 안내용 HTML) — 보고서 '조사 개요' 기준 */
export function ivsAboutHtml(data) {
  const L = data?.lodging;
  if (!L) return '';
  const ys = L.years?.length ? L.years : [L.year];
  const span = ys.length > 1 ? `${ys[0]}~${ys[ys.length - 1]}년` : `${ys[0]}년`;
  const P = data.party;
  const nq = data.q26?.quarters?.length;
  const li = [
    `<b>지역 단위</b>: 17개 <b>시·도</b>까지만 공표돼요 — 시·군·구·동·매물 주변 값은 없어서, 같은 시·도 안의 모든 매물에 같은 수치가 나옵니다. (전남광주 통합 지역은 옛 광주·전남 표를 나눠 씀)`,
    `<b>조사 대상</b>: 한국을 방문한 후 출국하는 외국 국적 여행객 (만 15세 미만, 91일 이상 체류자 제외) — 국내 거주 외국인·내국인은 포함되지 않아요.`,
    `<b>조사 방법</b>: 매월 구조화된 설문지로 현장 대면 문답식 또는 자기기입식 조사 (문화체육관광부 주관, 한국문화관광연구원 수행).`,
    `<b>시·도별 숙박시설 비율</b>: 연간 확정치 ${span} (KOSIS) — ${L.year}년 값은 ${L.year}년 1~12월 조사분.`,
    P ? `<b>일행 규모</b>: ${P.year}년 1~12월 원자료(응답자 ${P.all?.n ? P.all.n.toLocaleString('ko-KR') : '–'}명)를 조사 가중치로 직접 집계 — 시·도별 응답자 수는 카드에 표시, 100명 미만은 표본 적음.` : '',
    nq ? `<b>최신 동향</b>: 2026년 1~${nq * 3}월(1~${nq}분기) <b>잠정치</b>, 전국 단위만 — 2026년 확정치(시·도별)는 2027년 5월 말 공표 예정.` : '',
    `<b>공표 시차</b>: 확정치는 이듬해 5월 말 보고서·8월 무렵 KOSIS 반영이라, 오늘 기준 자료가 아니에요.`,
  ].filter(Boolean);
  return `<details class="ivs-about"><summary class="toggle">📋 조사 정보 · 지역 단위와 조사 기간</summary><ul>${li.map((x) => `<li>${x}</li>`).join('')}</ul></details>`;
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

/** 내국인 요약 한 줄 */
export function korBriefHtml(k) {
  if (!k) return '';
  const top = k.top.slice(0, 3).map((x) => `${x.type.replace('콘도미니엄/리조트', '콘도').replace('게스트 하우스', '게스트하우스')} <b>${x.pct}%</b>`).join(' · ');
  return `🧳 <b>${k.sido} 내국인 숙박</b> ${k.year}: <b>${k.totalMan.toLocaleString('ko-KR')}만 박</b>${k.yoy != null ? ` (전년 ${k.yoy > 0 ? '+' : ''}${k.yoy}%)` : ''} · 유료 숙박 중 ${top}`;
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
export function ivsMapFeatures(lodging, party, metricId, kor = null) {
  const m = IVS_METRICS.find((x) => x.id === metricId);
  if (!m) return [];
  if (m.kor ? !kor?.bySido : !lodging?.bySido) return [];
  const out = [];
  for (const [sido, center] of Object.entries(SIDO_CENTER)) {
    let v = null, txt, n = null;
    if (m.kor) {
      const b = korBrief(kor, sido);
      if (!b) continue;
      if (m.kor === 'volume') { v = b.totalMan; txt = `${v.toLocaleString('ko-KR')}만 박`; }
      else if (m.kor === 'yoy') { v = b.yoy; txt = v == null ? '–' : `${v > 0 ? '+' : ''}${v}%`; }
      else { v = b.top.find((x) => x.type === m.kor)?.pct ?? 0; txt = `${v}%`; }
    } else {
      n = party?.bySido?.[sido]?.n ?? null;
      if (m.col != null) v = lodging.bySido[sido]?.all?.[m.col] ?? null;
      else v = party?.bySido?.[sido]?.party?.[m.party] ?? null;
      const known = m.col != null ? !!lodging.bySido[sido] : !!party?.bySido?.[sido];
      if (!known) continue;
      txt = v == null ? '응답 없음' : `${v}%`;
    }
    out.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: center },
      properties: { sido, v: v ?? 0, label: `${sido}\n${txt}`, small: n != null && n < SMALL_N, n },
    });
  }
  return out;
}
