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

/** 그 달에 방문자 자료가 있는지 — 신설·폐지 행정구역은 없는 달이 0으로 들어온다(실제 0명인 시군구는 없음) */
export const hasVisitorData = (node, i) => (node?.local?.[i] || 0) + (node?.out?.[i] || 0) + (node?.frgn?.[i] || 0) > 0;

/**
 * 집계 기준이 바뀐 달(breakYm 'YYYY-MM') 앞의 자료를 '없는 달'(0)로 가린 새 노드.
 * 2026-07 전남·광주 통합처럼 시·도 집계 단위가 바뀌면 앞뒤 값은 같은 기준이 아니다
 * (통합 전에는 두 시·도 사이 이동이 외지인, 통합 뒤에는 현지인) — 합계·전년 비교·성수기 지수에 섞지 않는다.
 * 가릴 달이 없으면 원래 노드를 그대로 돌려준다.
 */
export function maskBefore(node, months, breakYm) {
  if (!node || !breakYm || !months) return node;
  const at = months.findIndex((m) => m >= breakYm);
  if (at <= 0) return node; // 창보다 앞(-1은 창 전체가 전환 전 — 가릴 근거 없음) 또는 첫 달
  const cut = (xs) => (xs || []).map((v, i) => (i < at ? 0 : v));
  return { ...node, local: cut(node.local), out: cut(node.out), frgn: cut(node.frgn) };
}

/**
 * 노드에서 다른 노드들을 달별로 뺀 새 노드. 전국 값(시·도 광역 집계의 합)의 전년 비교에서
 * 집계 단위가 바뀐 시·도(통합 전후가 다른 기준)를 두 해 모두에서 빼고 같은 기준끼리 견주는 데 쓴다. 뺄 것이 없으면 원래 노드.
 */
export function subtractNodes(node, others) {
  if (!node || !others?.length) return node;
  const sub = (k) => (node[k] || []).map((v, i) => v - others.reduce((a, o) => a + (o?.[k]?.[i] || 0), 0));
  return { ...node, local: sub('local'), out: sub('out'), frgn: sub('frgn') };
}

/**
 * 수요 지표: 최근 12개월 가운데 자료가 있는 달의 합·외지인 비중·외국인 비중, 전년 대비(두 해 모두 열두 달이 찼을 때만).
 * 반환 {last12, months12, partial, since, yoy, outRatio, frgnRatio, frgnYoy} — 최근 달 자료가 없으면(폐지 구역) null.
 */
export function demandMetrics(node, n, months = null) {
  if (!node || n < 12 || !hasVisitorData(node, n - 1)) return null;
  const tot = (i) => (node.local[i] || 0) + (node.out[i] || 0) + (node.frgn[i] || 0);
  const sumOver = (from, to) => {
    const r = { k: 0, all: 0, out: 0, frgn: 0, first: null };
    for (let i = from; i < to; i++) {
      if (!hasVisitorData(node, i)) continue;
      if (r.first == null) r.first = i;
      r.k += 1;
      r.all += tot(i);
      r.out += (node.out[i] || 0) + (node.frgn[i] || 0);
      r.frgn += node.frgn[i] || 0;
    }
    return r;
  };
  const cur = sumOver(n - 12, n);
  const prev = n >= 24 ? sumOver(n - 24, n - 12) : null;
  const bothFull = cur.k === 12 && prev?.k === 12;
  return {
    last12: cur.all,
    months12: cur.k,
    partial: cur.k < 12,
    since: months && cur.first != null ? months[cur.first] : null,
    yoy: bothFull && prev.all > 0 ? cur.all / prev.all - 1 : null,
    outRatio: cur.all > 0 ? cur.out / cur.all : null,
    frgnRatio: cur.all > 0 ? cur.frgn / cur.all : null,
    frgnYoy: bothFull && prev.frgn > 0 ? cur.frgn / prev.frgn - 1 : null,
    // 화면의 '계산 근거'에 그대로 보여 주는 원자료 합계
    out12: cur.out, // 외지인+외국인
    frgn12: cur.frgn,
    prev12: bothFull ? prev.all : null,
    frgnPrev12: bothFull ? prev.frgn : null,
  };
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
    if (!hasVisitorData(v, i)) return; // 신설 행정구역 등 자료가 없는 달(0으로 들어옴)은 평균에서 뺀다
    const m = Number(ym.slice(5, 7)) - 1;
    const val = (v.out?.[i] || 0) + (v.frgn?.[i] || 0);
    sum[m] += val;
    cnt[m] += 1;
  });
  if (cnt.some((c) => !c)) return null; // 열두 달이 한 번씩은 있어야 계절성을 말할 수 있다
  const avgByMonth = sum.map((s, m) => s / cnt[m]);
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
