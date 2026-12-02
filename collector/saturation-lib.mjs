// 포화도(객실당 숙박 수요) — 집계 로직 (수집 스크립트·테스트 공유)
// 수요 = 최근 12개월 월평균 외지인+외국인 방문자 × 숙박 비중(관광 수요 강도 API, 있으면)
// 공급 = 영업 중 업소의 신고 객실 수 합계 + 객실 미기재 도시민박의 면적 환산(추정, roomsEst로 구분)
// 지표 = 수요/객실, 전국 시군구 분포에서의 백분위(pct, 높을수록 수요 여유)
export const SAT_MIN = { rooms: 30, places: 5, cov: 0.7 }; // 표본이 작거나 객실 수 신고율이 낮으면 백분위 산정에서 제외
// cov(객실 수 신고율) — 신고 객실만 분모로 쓰므로 신고율이 낮으면 객실이 적게 잡혀 수요가 부풀려진다
// (2026-12-02 실측: 서울 관악구 19%·양천구 15% — 도시민박 대부분 객실 수 미기재).
// 보완: 객실 미기재 도시민박은 인허가 원본의 시설면적(FCAR)으로 환산(추정)해 roomsEst로 따로 집계한다.
//  환산 기준 = 같은 수집일 데이터에서 '객실 수와 면적을 모두 신고한 도시민박'의 면적 구간별 객실 중앙값(표본 5건 이상 구간만).
//  (2026-12-03 실측: 영업 중 1,596곳 중 객실 신고 606, 미신고 990 — 그중 면적 있음 763. 40㎡ 미만 1실, 60~85㎡ 2실, 120~170㎡ 3실)
//  환산 객실이 전체 객실의 절반을 넘는 시군구는 추정 의존이 커서 전국 비교에서 뺀다.
export const AREA_EDGES = [0, 40, 60, 85, 120, 170, 230];
export const AREA_MIN_N = 5;
export const EST_MAX_SHARE = 0.5;

/** 도시민박(svc foreign) 면적 구간별 신고 객실 중앙값 표 [{lo,hi,n,rooms|null}] */
export function roomsByArea(records) {
  const bands = AREA_EDGES.slice(0, -1).map((lo, i) => ({ lo, hi: AREA_EDGES[i + 1], xs: [] }));
  for (const r of records) {
    if (r.status !== 'open' || r.svc !== 'foreign' || !(r.rooms > 0) || !(r.area > 0)) continue;
    const b = bands.find((x) => r.area >= x.lo && r.area < x.hi);
    if (b) b.xs.push(r.rooms);
  }
  return bands.map(({ lo, hi, xs }) => {
    xs.sort((a, b) => a - b);
    return { lo, hi, n: xs.length, rooms: xs.length >= AREA_MIN_N ? xs[(xs.length - 1) >> 1] : null };
  });
}
// 보류 시군구의 범위 판정: 객실 수 미신고 업소를 '최소 1실(영업 중이면 객실이 있음)'~'같은 유형 전국 신고 객실 상위 5%(p95)'로
// 양 끝을 넣어 계산한다. 양 끝의 전국 백분위가 같은 판정 구간이면 추정값 없이도 판정이 확정된다.
// (2026-12-03 실측 p95: 도시민박 4실·숙박업 60실·관광숙박 262실·농어촌민박 6실·한옥 7실)
export const CAP_P = 0.95;
export const CAP_MIN_N = 20;

/** 유형(svc)별 신고 객실 p95 {svc: {n, p95}} — 표본 CAP_MIN_N 미만 유형은 빠짐(상한 모름) */
export function roomCaps(records) {
  const by = {};
  for (const r of records) {
    if (r.status !== 'open' || !(r.rooms > 0)) continue;
    (by[r.svc ?? '?'] ??= []).push(r.rooms);
  }
  const out = {};
  for (const [k, xs] of Object.entries(by)) {
    if (xs.length < CAP_MIN_N) continue;
    xs.sort((a, b) => a - b);
    out[k] = { n: xs.length, p95: xs[Math.floor((xs.length - 1) * CAP_P)] };
  }
  return out;
}

const estRooms = (table, r) => {
  if (r.svc !== 'foreign' || !(r.area > 0)) return null;
  return table.find((b) => r.area >= b.lo && r.area < b.hi)?.rooms ?? null;
};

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
  const areaRooms = roomsByArea(records);
  const supply = {};
  for (const r of records) {
    if (r.status !== 'open' || !r.sido || !r.sgg) continue; // normalize.mjs의 상태 코드
    const key = `${r.sido}|${r.sgg}`;
    const s = (supply[key] ??= { rooms: 0, n: 0, nRooms: 0, roomsEst: 0, nEst: 0, roomsObs: 0, unk: {} });
    s.n += 1;
    if (Number.isFinite(r.rooms) && r.rooms > 0) { s.rooms += r.rooms; s.roomsObs += r.rooms; s.nRooms += 1; continue; }
    s.unk[r.svc ?? '?'] = (s.unk[r.svc ?? '?'] || 0) + 1;
    const e = estRooms(areaRooms, r);
    if (e) { s.rooms += e; s.roomsEst += e; s.nEst += 1; }
  }

  // 수요: 최근 12개월 월평균 외지인+외국인 (숙박 비중이 있으면 숙박 인원으로 보정)
  const bySgg = {};
  const raw = new Map(); // entry → supply (범위 계산용, 출력하지 않음)
  for (const [key, s] of Object.entries(supply)) {
    const node = visitors.sgg?.[key];
    if (!node || s.rooms <= 0) continue;
    let dem = 0;
    for (let i = n - win; i < n; i++) dem += (node.out[i] || 0) + (node.frgn[i] || 0);
    dem /= win;
    if (dem <= 0) continue;
    const ratio = stay ? (stay.bySgg?.[key] ?? stay.bySido?.[key.split('|')[0]] ?? null) : null;
    const r2 = (x) => Math.round(x * 100) / 100;
    const entry = { rooms: s.rooms, n: s.n, cov: r2((s.nRooms + s.nEst) / s.n), dem: Math.round(dem), vpr: dem / s.rooms };
    if (s.roomsEst) { entry.roomsEst = s.roomsEst; entry.covObs = r2(s.nRooms / s.n); }
    if (ratio != null && ratio > 0) {
      entry.stay = ratio;
      entry.dem = Math.round((dem * ratio) / 100);
      entry.vpr = entry.dem / s.rooms;
    }
    bySgg[key] = entry;
    raw.set(entry, s);
  }

  // 백분위: 표본 충분한 시군구 분포 기준 (작은 곳도 조회는 되게 pct만 그 분포로 계산)
  const comparable = (v) => v.cov >= SAT_MIN.cov && (v.roomsEst || 0) / v.rooms <= EST_MAX_SHARE;
  const pool = Object.values(bySgg)
    .filter((v) => v.rooms >= SAT_MIN.rooms && v.n >= SAT_MIN.places && comparable(v))
    .map((v) => v.vpr)
    .sort((a, b) => a - b);
  const pctOf = (x) => {
    let below = 0;
    for (const y of pool) { if (y < x) below += 1; else break; }
    return Math.round((below / pool.length) * 100) / 100;
  };
  const caps = roomCaps(records);
  for (const v of Object.values(bySgg)) {
    if (pool.length >= 10 && comparable(v)) v.pct = pctOf(v.vpr);
    else if (pool.length >= 10 && v.n >= SAT_MIN.places) {
      // 보류 시군구: 미신고 업소 1실~유형별 p95 범위 (상한 모르는 유형이 섞이면 범위 없음)
      const s = raw.get(v);
      const unk = Object.entries(s.unk);
      const nUnk = unk.reduce((a, [, c]) => a + c, 0);
      if (nUnk && unk.every(([k]) => caps[k])) {
        const roomsLo = s.roomsObs + nUnk;
        const roomsHi = s.roomsObs + unk.reduce((a, [k, c]) => a + c * caps[k].p95, 0);
        if (roomsLo >= SAT_MIN.rooms) {
          const vprLo = v.dem / roomsHi, vprHi = v.dem / roomsLo;
          v.rng = { roomsLo, roomsHi, nUnk, vprLo: Math.round(vprLo), vprHi: Math.round(vprHi), pctLo: pctOf(vprLo), pctHi: pctOf(vprHi) };
        }
      }
    }
    v.vpr = Math.round(v.vpr * 10) / 10;
  }
  return { bySgg, poolSize: pool.length, areaRooms, roomCaps: caps };
}
