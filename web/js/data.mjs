// 데이터 로딩 (수집기가 생성한 정적 파일)
let regions = null;
let meta = null;

export async function loadCore() {
  if (regions && meta) return { regions, meta };
  try {
    const [r, m] = await Promise.all([
      fetch('data/regions.json').then((x) => (x.ok ? x.json() : null)),
      fetch('data/meta.json').then((x) => (x.ok ? x.json() : null)),
    ]);
    regions = r;
    meta = m;
  } catch {
    regions = null;
    meta = null;
  }
  return { regions, meta };
}

/** 지도 인덱스 (지역 중심점·시도 bbox) — 가볍고 먼저 로드됨 */
let mapIndexPromise = null;
export function loadMapIndex() {
  mapIndexPromise ??= fetch('data/map/index.json')
    .then((x) => (x.ok ? x.json() : null))
    .catch(() => null);
  return mapIndexPromise;
}

/** 시도별 포인트 파일 (지연·배경 로딩) */
const mapSidoCache = new Map();
export function loadMapSido(sido) {
  if (!mapSidoCache.has(sido)) {
    mapSidoCache.set(
      sido,
      fetch(`data/map/${encodeURIComponent(`points-${sido}`)}.json`)
        .then((x) => (x.ok ? x.json() : null))
        .then((j) => {
          if (!j) return null;
          const idx = Object.fromEntries(j.fields.map((f, i) => [f, i]));
          return { idx, rows: j.rows };
        })
        .catch(() => null),
    );
  }
  return mapSidoCache.get(sido);
}

/** 방문자 수요 (관광공사 DataLab, 월 집계) — 없으면 null */
let visitorsPromise = null;
export function loadVisitors() {
  visitorsPromise ??= fetch('data/visitors.json')
    .then((x) => (x.ok ? x.json() : null))
    .catch(() => null);
  return visitorsPromise;
}

/** 포화도(객실당 숙박 수요) 시군구 집계 — 없으면 null */
let saturationPromise = null;
export function loadSaturation() {
  saturationPromise ??= fetch('data/saturation.json')
    .then((x) => (x.ok ? x.json() : null))
    .catch(() => null);
  return saturationPromise;
}

/** 방한 외래관광객 월별(전국, 출입국관광통계) — 없으면 null */
let inboundPromise = null;
export function loadInbound() {
  inboundPromise ??= fetch('data/inbound.json')
    .then((x) => (x.ok ? x.json() : null))
    .catch(() => null);
  return inboundPromise;
}

/** 외래관광객조사: 시도 숙박시설(KOSIS) + 일행 규모(원자료) + 분기 잠정치(전국) — 없으면 각각 null */
let ivsPromise = null;
export function loadIvs() {
  const get = (p) => fetch(p).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  ivsPromise ??= Promise.all([get('data/ivs-lodging.json'), get('data/ivs-party.json'), get('data/ivs-2026q.json'), get('data/kor-lodging.json')])
    .then(([lodging, party, q26, kor]) => ({ lodging, party, q26, kor }));
  return ivsPromise;
}

/** 동 단위 집계: 시군구별 파일을 필요할 때만 로드 */
const dongCache = new Map();
export function loadDong(sido, sgg) {
  const key = `${sido}__${sgg}`;
  if (!dongCache.has(key)) {
    dongCache.set(
      key,
      fetch(`data/dong/${encodeURIComponent(key)}.json`)
        .then((x) => (x.ok ? x.json() : null))
        .catch(() => null),
    );
  }
  return dongCache.get(key);
}

/** 집계 접근 도우미 */
export function getAgg(reg, sido, sgg) {
  if (!reg) return null;
  if (!sido || sido === '전국') return reg.nat;
  if (!sgg || sgg === '전체') return reg.sido?.[sido] ?? null;
  return reg.sgg?.[`${sido}|${sgg}`] ?? null;
}

export function sumBy(obj, cats) {
  if (!obj) return 0;
  let s = 0;
  for (const c of cats) s += obj[c] || 0;
  return s;
}
