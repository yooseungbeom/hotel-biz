// 국민여행조사(KOSIS orgId 113) — 내국인 숙박시설유형별 이용 총량(천 박) + 관광 숙박여행 일행 분포
export const KOR_LODGING_TBL = 'DT_113_STBL_1030530'; // 숙박시설유형별 이용 총량 (월·방문지·여행행태·여행유형별), 단위 천박
export const KOR_PARTY_TBL = 'DT_113_STBL_1029516'; // 관광 숙박여행 동반자 수 분포, %, 본인 포함 기준
export const KOR_TYPES = ['호텔', '모텔/여관', '펜션', '콘도미니엄/리조트', '게스트 하우스', '민박', '유스 호스텔', '전통 한옥 숙박시설',
  '자연휴양림내 숙박시설', '야영(캠핑)', '연수원/수련원', '가족/친지집', '기타', '무박여행'];
export const KOR_PARTY_COLS = ['1명', '2~3명', '4~5명', '6~10명', '11~20명', '21명이상'];
const SIDO = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
const key = (s) => String(s || '').replace(/\s+/g, '');
const TYPE_IDX = Object.fromEntries(KOR_TYPES.map((t, i) => [key(t), i]));
const num = (v) => (/^-?\d+(\.\d+)?$/.test(String(v).trim()) ? Number(v) : null);

/** 1030530 행 → {years, nat:{y:{total, v[]}}, bySido:{s:{y:{total, v[]}}}} — 월·여행행태 분류 행은 버림, 행 없는 유형은 0 */
export function parseKorLodging(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('내국인 숙박: 빈 응답');
  if (!String(rows[0].TBL_NM).startsWith('숙박시설유형별 이용 총량')) throw new Error(`내국인 숙박: 표 불일치(${rows[0].TBL_NM})`);
  if (rows[0].UNIT_NM !== '천박') throw new Error(`내국인 숙박: 단위 불일치(${rows[0].UNIT_NM})`);
  const nat = {}, bySido = {}, unknown = new Set();
  for (const r of rows) {
    const scope = r.C1_NM === '전체' ? nat : SIDO.includes(r.C1_NM) ? (bySido[r.C1_NM] ??= {}) : null;
    if (!scope) continue;
    const i = TYPE_IDX[key(r.ITM_NM)];
    if (i === undefined) { unknown.add(r.ITM_NM); continue; }
    const y = (scope[r.PRD_DE] ??= { total: 0, v: KOR_TYPES.map(() => 0) });
    const v = num(r.DT) ?? 0;
    y.v[i] = v;
    y.total = Math.round((y.total + v) * 10) / 10;
  }
  if (unknown.size) throw new Error(`내국인 숙박: 모르는 유형 ${[...unknown].join(', ')}`);
  const years = Object.keys(nat).sort();
  if (!years.length) throw new Error('내국인 숙박: 전국 행 없음');
  return { years, nat, bySido };
}

/** 1029516 행 → {y: [1명, 2~3명, …]} (전체 행만, 합계 100% 검증) */
export function parseKorParty(rows) {
  const out = {};
  for (const r of rows || []) {
    if (r.C1_NM !== '전체') continue;
    const i = KOR_PARTY_COLS.findIndex((c) => key(c) === key(r.ITM_NM));
    if (i < 0) continue;
    (out[r.PRD_DE] ??= KOR_PARTY_COLS.map(() => 0))[i] = num(r.DT) ?? 0;
  }
  for (const [y, a] of Object.entries(out)) {
    const s = a.reduce((x, v) => x + v, 0);
    if (Math.abs(s - 100) > 1) throw new Error(`내국인 일행 ${y}: 합계 ${s.toFixed(1)}%`);
  }
  return out;
}

const pct = (v, t) => (t > 0 ? Math.round((v / t) * 1000) / 10 : null);
const yoy = (a, b) => (a > 0 ? Math.round(((b - a) / a) * 1000) / 10 : null);
/** 앱 파일(data/kor-lodging.json): 최신 연도 총량·비율·전년 대비, 연도별 총량 */
export function buildKorFile(parsed, party, fetched) {
  const ys = parsed.years;
  const last = ys[ys.length - 1];
  const prev = ys[ys.length - 2];
  const node = (byY) => {
    const cur = byY[last];
    if (!cur) return null;
    return {
      total: cur.total, v: cur.v, share: cur.v.map((x) => pct(x, cur.total)),
      yoy: prev && byY[prev] ? yoy(byY[prev].total, cur.total) : null,
      totals: Object.fromEntries(ys.filter((y) => byY[y]).map((y) => [y, byY[y].total])),
    };
  };
  const partyYears = Object.keys(party || {}).sort();
  return {
    source: '문화체육관광부·한국문화관광연구원 「국민여행조사」 — KOSIS 숙박시설유형별 이용 총량(천 박) · 관광 숙박여행 동반자 수 분포(본인 포함)',
    unit: '천박', fetched, year: Number(last), years: ys.map(Number), types: KOR_TYPES,
    nat: node(parsed.nat),
    bySido: Object.fromEntries(Object.entries(parsed.bySido).map(([s, byY]) => [s, node(byY)]).filter(([, v]) => v)),
    partyCols: KOR_PARTY_COLS, partyYear: partyYears.length ? Number(partyYears.at(-1)) : null,
    party: partyYears.length ? party[partyYears.at(-1)] : null,
  };
}
