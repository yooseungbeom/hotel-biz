// 포화도(객실당 방문자) — 집계 로직 (수집 스크립트·테스트 공유)
// 지표 = 최근 12개월 월평균 외지인+외국인 방문자 ÷ 영업 객실 수, 전국 시군구 분포에서의 백분위(pct, 높을수록 객실 대비 방문자가 많음)
//
// 원칙(2026-12-03~04 재검증, 각 항목 3회 확인): 추정값을 만들지 않는다 — 신고값과 법정 기준, 그날 데이터의 분포만 쓴다.
//  1) 숙박 비중 지수를 곱하지 않는다. 관광공사 '관광 수요 강도'의 '숙박 비중'(tarSjrnDsIxCd=2102)은 퍼센트가 아니라
//     월마다 다시 표준화하는 지역 간 상대 지수(2026-10 전국 50.5~154.0, 같은 계열 '1박 방문자수' 지수는 최솟값이 51.7)라서
//     방문자 수에 곱해 '숙박 인원'을 만들 수 없다. 값(stay)과 전국 순위(stayPct)만 함께 실어 화면에서 교차 확인에 쓴다.
//  2) 방문자 자료가 있는 달만으로 월평균을 낸다. 2026년 신설 구(화성 4개 구 2월, 인천 4개 구 7월)는 그 전 자료가 원본에도 없어
//     0으로 채워진 달까지 12로 나누면 수요가 최대 3배 낮게 잡혔다. 12개월 미만이면 demMonths로 표시하고 전국 비교에서 뺀다.
//     구별 자료가 모자란 시는 '시 전체' 항목(agg)을 함께 내 화면에서 대신 쓴다.
//  3) 객실 수 미기재 업소는 객실을 추정하지 않고 하한~상한 범위(rng)로만 다룬다.
//     하한: 영업 중이면 1실, 법정 등록·지정 기준이 있으면 그 값(관광호텔·수상관광호텔·가족호텔 30실 이상,
//           소형호텔·의료관광호텔 20실 이상 — 관광진흥법 시행령 별표1 제2호).
//     상한: 법정 상한(관광펜션업 30실 이하 — 시행규칙 별표2 제8호나목, 소형호텔 30실 미만)과
//           '미기재 업소도 같은 유형 신고 업소의 상위 5%보다 크지 않다'는 가정(그날 데이터의 p95, 면적을 알면 면적 ÷ 객실당 면적 하위 5%) 중 작은 값.
//     상한은 가정이므로 화면에 그렇게 적는다. 미기재 업소가 있는 시군구는 값 하나로 순위를 내지 않는다(pct 없음).
//  4) 비교 분포(pool)에는 객실 수 신고율과 관계없이 전 시군구를 넣는다. 신고율이 낮은 곳(서울 도심 등 방문자가 많은 지역에 몰려 있음)을
//     빼면 분포가 아래로 치우쳐 다른 지역 순위가 3%p쯤 좋게 나온다(2026-12-03 실측: 237곳 → 219곳으로 줄이자 16곳 판정이 모두 위로 이동).
//     대신 비교 지역의 객실 수 불확실성도 범위로 반영해 백분위를 구간(pctLo~pctHi)으로 낸다:
//       pctLo = 내 값의 하한보다 '확실히' 낮은 곳의 비율(그 지역의 상한 < 내 하한)
//       pctHi = 내 값의 상한보다 낮을 '수 있는' 곳의 비율(그 지역의 하한 < 내 상한)
//     미기재 업소의 객실 수가 범위 안에서 어떻게 되더라도 실제 순위는 이 구간 안에 있다.
//     예전에 쓰던 '도시민박 시설면적 → 객실 환산(추정)'은 2026-12-03에 없앴다(실제 판정에는 한 건도 쓰이지 않았고 분포에만 0.5% 섞여 있었음).
export const SAT_MIN = { rooms: 30, places: 5, months: 12 }; // 업소 5곳·객실 30실 미만이거나 방문자 자료가 12개월 미만이면 비교 분포에서 제외
// cov(객실 수 신고율) = 객실 수를 신고한 업소 ÷ 영업 업소 — 화면 표시용(2026-12-02 실측: 서울 관악구 19%·양천구 15%, 도시민박 대부분 미기재).

// ── 객실 수 미기재 업소의 하한·상한 ─────────────────────────────
export const CAP_P = 0.95;
export const CAP_MIN_N = 20;
export const AREA_PER_ROOM_P = 0.05;
// 순서 주의: '의료관광호텔업'에는 '관광호텔업' 글자가 들어 있어 20실 규칙을 먼저 본다
export const LEGAL_MIN_ROOMS = [[/소형호텔업|의료관광호텔업/, 20], [/관광호텔업|수상관광호텔업|가족호텔업/, 30]]; // 관광진흥법 시행령 별표1 제2호
export const LEGAL_MAX_ROOMS = { svc: { pension: 30 }, uptae: [[/소형호텔업/, 29]] }; // 관광진흥법 시행규칙 별표2 제8호나목 / 시행령 별표1 제2호바목(30실 미만)

const quantile = (xs, p) => xs[Math.floor((xs.length - 1) * p)];
const groupKey = (r) => `${r.svc ?? '?'}/${r.cat ?? '?'}`;

/** {caps: {'업종/분류': {n, p95}}, areaPerRoom: {업종: {n, p5}}} — 그날 데이터에서 계산 */
export function roomBounds(records) {
  const rooms = {};
  const apr = {};
  for (const r of records) {
    if (r.status !== 'open' || !(r.rooms > 0)) continue;
    (rooms[groupKey(r)] ??= []).push(r.rooms);
    (rooms[r.svc ?? '?'] ??= []).push(r.rooms); // 분류 표본이 모자랄 때 쓰는 업종 전체 상한
    if (r.area > 0) (apr[r.svc ?? '?'] ??= []).push(r.area / r.rooms);
  }
  const caps = {};
  for (const [k, xs] of Object.entries(rooms)) {
    if (xs.length < CAP_MIN_N) continue;
    xs.sort((a, b) => a - b);
    caps[k] = { n: xs.length, p95: quantile(xs, CAP_P) };
  }
  const areaPerRoom = {};
  for (const [k, xs] of Object.entries(apr)) {
    if (xs.length < CAP_MIN_N) continue;
    xs.sort((a, b) => a - b);
    areaPerRoom[k] = { n: xs.length, p5: Math.round(quantile(xs, AREA_PER_ROOM_P) * 10) / 10 };
  }
  return { caps, areaPerRoom };
}

/** 객실 수 미기재 업소 한 곳의 최소 객실 수 — 영업 중이면 1실, 법정 등록·지정 기준이 있으면 그 값 */
export function minRoomsOf(r) {
  const up = String(r.uptae || '');
  return LEGAL_MIN_ROOMS.find(([re]) => re.test(up))?.[1] ?? 1;
}

/** 객실 수 미기재 업소 한 곳의 [하한, 상한]. 상한을 정할 근거가 없으면 null */
export function boundsOf(r, B) {
  const up = String(r.uptae || '');
  const lo = minRoomsOf(r);
  let hi = LEGAL_MAX_ROOMS.svc[r.svc] ?? LEGAL_MAX_ROOMS.uptae.find(([re]) => re.test(up))?.[1] ?? null;
  const cap = B?.caps?.[groupKey(r)]?.p95 ?? B?.caps?.[r.svc]?.p95 ?? null; // 분류(예: 관광숙박업 기타) 표본이 20곳 미만이면 업종 전체 상한
  if (cap != null) hi = hi == null ? cap : Math.min(hi, cap);
  if (hi == null) return null;
  const a = B?.areaPerRoom?.[r.svc]?.p5;
  if (r.area > 0 && a > 0) hi = Math.min(hi, Math.ceil(r.area / a));
  return [lo, Math.max(hi, lo)];
}

const r2 = (x) => Math.round(x * 100) / 100;
const hasData = (node, i) => (node.local?.[i] || 0) + (node.out?.[i] || 0) + (node.frgn?.[i] || 0) > 0;

/**
 * records(영업 중 포함 전체) + visitors(sgg 노드) → bySgg
 *  항목: {rooms(신고 객실 합), n(영업 업소), cov(객실 수 신고율), dem(월평균 외지인+외국인), vpr(dem ÷ (신고 객실 + 미기재 업소 최소 객실)),
 *        [nUnk 미기재 업소 수], [rng {roomsLo, roomsHi, nUnk, vprLo, vprHi} 미기재 업소가 있을 때의 객실·객실당 방문자 범위],
 *        [pctLo, pctHi 전국 백분위 구간], [hold 'small'|'unbounded' 순위를 못 내는 이유], [demMonths], [stay, stayPct], [agg]}
 * stay(선택): { bySgg: {'시도|시군구': 숙박 비중 지수} } — 곱하지 않고 값·순위만 싣는다
 */
export function buildSaturation(records, visitors, stay = null) {
  const months = visitors.months || [];
  const n = months.length;
  const win = Math.min(SAT_MIN.months, n);
  if (!win) return { bySgg: {} };

  // 공급: 시군구별 영업 중 신고 객실 합. 미기재 업소는 추정하지 않고 하한·상한만 따로 모은다
  const bounds = roomBounds(records);
  const newSupply = () => ({ rooms: 0, n: 0, nRooms: 0, nUnk: 0, unkLo: 0, unkHi: 0, unbounded: 0 });
  const supply = {};
  for (const r of records) {
    if (r.status !== 'open' || !r.sido || !r.sgg) continue; // normalize.mjs의 상태 코드
    const key = `${r.sido}|${r.sgg}`;
    const s = (supply[key] ??= newSupply());
    s.n += 1;
    if (Number.isFinite(r.rooms) && r.rooms > 0) { s.rooms += r.rooms; s.nRooms += 1; continue; }
    s.nUnk += 1;
    s.unkLo += minRoomsOf(r);
    const b = boundsOf(r, bounds);
    if (b) s.unkHi += b[1]; else s.unbounded += 1;
  }

  // 수요: 최근 12개월 중 자료가 있는 달의 월평균 외지인+외국인
  const demandOf = (node) => {
    let sum = 0;
    let valid = 0;
    for (let i = n - win; i < n; i++) {
      if (!hasData(node, i)) continue;
      valid += 1;
      sum += (node.out[i] || 0) + (node.frgn[i] || 0);
    }
    return valid && sum > 0 ? { dem: sum / valid, valid } : null;
  };
  const entryOf = (s, d, key) => {
    const entry = { rooms: s.rooms, n: s.n, cov: r2(s.nRooms / s.n), dem: Math.round(d.dem), vpr: d.dem / (s.rooms + s.unkLo) };
    if (s.nUnk) entry.nUnk = s.nUnk;
    if (d.valid < win) entry.demMonths = d.valid;
    const ix = stay?.bySgg?.[key];
    if (ix != null && ix > 0) entry.stay = ix;
    return entry;
  };
  const bySgg = {};
  const raw = new Map(); // entry → supply (범위 계산용, 출력하지 않음)
  const demRaw = new Map(); // entry → 반올림 전 월평균 방문자
  for (const [key, s] of Object.entries(supply)) {
    const node = visitors.sgg?.[key];
    if (!node) continue;
    const d = demandOf(node);
    if (!d) continue;
    const entry = entryOf(s, d, key);
    bySgg[key] = entry;
    raw.set(entry, s);
    demRaw.set(entry, d.dem);
  }

  // 구별 방문자 자료가 12개월에 못 미치는 시: 시 전체 항목(구 공급 합계 ÷ 시 전체 방문자)을 함께 낸다
  const cities = {};
  for (const key of Object.keys(supply)) {
    const [sd, sg] = key.split('|');
    if (sg.includes(' ')) (cities[`${sd}|${sg.split(' ')[0]}`] ??= []).push(key);
  }
  for (const [pk, kids] of Object.entries(cities)) {
    if (bySgg[pk] || !kids.some((k) => bySgg[k]?.demMonths)) continue;
    const node = visitors.sgg?.[pk];
    const d = node ? demandOf(node) : null;
    if (!d || d.valid < win) continue;
    const s = newSupply();
    for (const k of kids) for (const f of Object.keys(s)) s[f] += supply[k][f];
    const entry = entryOf(s, d, pk);
    entry.agg = true;
    bySgg[pk] = entry;
    raw.set(entry, s);
    demRaw.set(entry, d.dem);
  }

  // 객실당 방문자의 [하한, 상한] — 미기재 업소가 없으면 한 값. 상한을 정할 수 없으면(unbounded) 범위 없음
  const span = new Map();
  for (const [v, s] of raw) {
    const dem = demRaw.get(v);
    const hi = dem / (s.rooms + s.unkLo); // 최소 객실 기준 → 객실당 방문자의 상한(= vpr)
    if (!s.nUnk) span.set(v, [hi, hi]);
    else if (!s.unbounded) span.set(v, [dem / (s.rooms + s.unkHi), hi]); // 최대 객실 기준 → 하한
  }
  // 비교 분포: 신고율과 관계없이 규모·방문자 자료가 충분하고 범위를 낼 수 있는 전 시군구
  const inPool = (v) => {
    const s = raw.get(v);
    return !v.agg && span.has(v) && s.rooms + s.unkLo >= SAT_MIN.rooms && v.n >= SAT_MIN.places && !v.demMonths;
  };
  const poolEntries = Object.values(bySgg).filter(inPool);
  const inPoolSet = new Set(poolEntries);
  const N = poolEntries.length;
  const los = poolEntries.map((v) => span.get(v)[0]).sort((a, b) => a - b);
  const his = poolEntries.map((v) => span.get(v)[1]).sort((a, b) => a - b);
  const stayPool = poolEntries.map((v) => v.stay).filter((x) => x != null).sort((a, b) => a - b);
  const below = (xs, x) => {
    let c = 0;
    for (const y of xs) { if (y < x) c += 1; else break; }
    return c;
  };
  const ranked = N >= 10;
  for (const v of Object.values(bySgg)) {
    const s = raw.get(v);
    if (v.stay != null && stayPool.length >= 10) v.stayPct = r2(below(stayPool, v.stay) / stayPool.length);
    const sp = span.get(v);
    const small = v.n < SAT_MIN.places || s.rooms + s.unkLo < SAT_MIN.rooms;
    if (s.nUnk && !sp) v.hold = 'unbounded'; // 상한을 정할 근거가 없는 유형이 섞임
    else if (s.nUnk && small) v.hold = 'small'; // 작은 지역은 미기재 한두 곳에 값이 크게 흔들림
    else if (ranked) {
      if (s.nUnk) v.rng = { roomsLo: s.rooms + s.unkLo, roomsHi: s.rooms + s.unkHi, nUnk: s.nUnk, vprLo: Math.round(sp[0]), vprHi: Math.round(sp[1]) };
      if (!v.demMonths) {
        const certain = below(his, sp[0]); // 상한이 내 하한보다 낮은 곳 — 확실히 아래
        let possible = below(los, sp[1]); // 하한이 내 상한보다 낮은 곳 — 아래일 수 있음
        if (inPoolSet.has(v) && sp[0] < sp[1]) possible -= 1; // 자기 자신 제외
        v.pctLo = r2(certain / N);
        v.pctHi = r2(possible / N);
      }
    }
    v.vpr = Math.round(v.vpr * 10) / 10;
  }
  return { bySgg, poolSize: N, bounds };
}
