// 외래관광객조사 '이용 숙박시설_시도' (KOSIS orgId 113) 응답 → 앱 데이터 형태
// KOSIS 표마다 숙박유형 열 순서가 달라 항목명(ITM_NM)으로 맞추고, 응답 없는 유형은 행이 빠지므로 null로 둔다.

export const IVS_COLS = ['호텔', '친척 또는 친구 집', '게스트하우스/호스텔', '민박/펜션', '모텔/여관', '학교/회사 기숙사, 연수원 등', '콘도미니엄/리조트', '기타'];
export const IVS_TABLES = {
  서울: 'DT_113_STBL_1031886', 경기: 'DT_113_STBL_1031887', 인천: 'DT_113_STBL_1031888', 강원: 'DT_113_STBL_1031890',
  대전: 'DT_113_STBL_1031896', 충북: 'DT_113_STBL_1031899', 충남: 'DT_113_STBL_1031900', 세종: 'DT_113_STBL_1031902',
  경북: 'DT_113_STBL_1031903', 경남: 'DT_113_STBL_1031904', 대구: 'DT_113_STBL_1031905', 울산: 'DT_113_STBL_1031906',
  부산: 'DT_113_STBL_1031907', 광주: 'DT_113_STBL_1031908', 전북: 'DT_113_STBL_1031909', 전남: 'DT_113_STBL_1031910',
  제주: 'DT_113_STBL_1031912',
};
export const IVS_NATS = ['중국', '일본', '대만', '미국', '홍콩'];
const TRIPS = ['개별여행', '단체여행'];
const key = (s) => String(s || '').replace(/[\s,]/g, '');
const COL_IDX = Object.fromEntries(IVS_COLS.map((c, i) => [key(c), i]));

/**
 * KOSIS getList 행 배열(한 시도 표) → { years: {YYYY: {all, nat, trip, missing}} }
 * 분류(C1)는 응답 순서대로 나열된다: 전체 → 월 → 분기 → 국가 → 성별 … 국가는 '4분기' 다음부터 '남성' 전까지.
 */
export function parseIvsTable(rows, sido) {
  if (!Array.isArray(rows) || !rows.length) throw new Error(`${sido}: 빈 응답`);
  const tbl = rows[0].TBL_NM || '';
  if (!tbl.endsWith(`_${sido}`)) throw new Error(`${sido}: 표 이름 불일치(${tbl})`);
  const order = [];
  const seen = new Set();
  for (const r of rows) if (!seen.has(r.C1)) { seen.add(r.C1); order.push([r.C1, r.C1_NM]); }
  const names = order.map(([, n]) => n);
  const a = names.indexOf('4분기') + 1;
  const b = names.indexOf('남성');
  const natCodes = new Map(order.slice(a, b > a ? b : a).filter(([, n]) => IVS_NATS.includes(n)).map(([c, n]) => [c, n]));
  const allCode = order.find(([, n]) => n === '전체')?.[0];
  const tripCodes = new Map(order.filter(([, n]) => TRIPS.includes(n)).map(([c, n]) => [c, n]));
  const years = {};
  const unknown = new Set();
  for (const r of rows) {
    const ci = COL_IDX[key(r.ITM_NM)];
    if (ci === undefined) { unknown.add(r.ITM_NM); continue; }
    const v = /^-?\d+(\.\d+)?$/.test(String(r.DT).trim()) ? Number(r.DT) : null;
    const y = (years[r.PRD_DE] ??= { all: null, nat: {}, trip: {}, present: new Set() });
    let target = null;
    if (r.C1 === allCode) { target = (y.all ??= IVS_COLS.map(() => null)); y.present.add(ci); }
    else if (natCodes.has(r.C1)) target = (y.nat[natCodes.get(r.C1)] ??= IVS_COLS.map(() => null));
    else if (tripCodes.has(r.C1)) target = (y.trip[tripCodes.get(r.C1)] ??= IVS_COLS.map(() => null));
    if (target) target[ci] = v;
  }
  if (unknown.size) throw new Error(`${sido}: 모르는 숙박유형 ${[...unknown].join(', ')}`);
  for (const [yr, y] of Object.entries(years)) {
    if (!y.all) throw new Error(`${sido} ${yr}: '전체' 행 없음`);
    const sum = y.all.reduce((s, v) => s + (v || 0), 0);
    if (Math.abs(sum - 100) > 1) throw new Error(`${sido} ${yr}: 합계 ${sum.toFixed(1)}%`);
    // 표에 행이 없는 유형 = 그해 응답 없음 → 국적·여행형태 행에서도 null 유지, 행이 있는 유형의 빈 값은 0이 아님(null)
    y.missing = IVS_COLS.filter((_, i) => !y.present.has(i));
    delete y.present;
  }
  return { table: tbl, years };
}

/** 시도별 파싱 결과 → 앱 파일(data/ivs-lodging.json) — 최신 연도 + 연도별 '전체' 추이 */
export function buildIvsFile(parsed, fetched) {
  const allYears = [...new Set(Object.values(parsed).flatMap((p) => Object.keys(p.years)))].sort();
  const latest = allYears[allYears.length - 1];
  const bySido = {};
  for (const [s, p] of Object.entries(parsed)) {
    const y = p.years[latest];
    if (!y) continue;
    bySido[s] = {
      all: y.all, missing: y.missing, nat: y.nat, trip: y.trip,
      trend: Object.fromEntries(Object.entries(p.years).sort().map(([yr, v]) => [yr, v.all])),
    };
  }
  return {
    source: '문화체육관광부·한국문화관광연구원 「외래관광객조사」 — KOSIS 이용 숙박시설_시도별(orgId 113)',
    unit: '%', fetched, year: Number(latest), years: allYears.map(Number), cols: IVS_COLS, bySido,
  };
}
