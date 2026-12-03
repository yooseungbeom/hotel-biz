// 자료 현황 목록 만들기 — 수집 결과 파일들의 날짜를 모아 web/data/sources.json에 싣는다 (순수 로직)
// 상태(정상·지연)는 여기서 정하지 않는다 — 화면을 볼 때의 날짜로 web/js/sources.mjs가 계산한다.

/** ISO 시각 → 한국 날짜 'YYYY-MM-DD' (없으면 null) */
export const kstDate = (iso) => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? new Date(t + 9 * 3600e3).toISOString().slice(0, 10) : null;
};
/** 'YYYY-MM' + n개월 → 그 달의 1일 'YYYY-MM-01' */
export function addMonths(ym, n) {
  const [y, m] = String(ym).split('-').map(Number);
  const k = y * 12 + (m - 1) + n;
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-01`;
}
const ymText = (ym) => (ym ? `${String(ym).slice(0, 4)}년 ${Number(String(ym).replace('-', '').slice(4, 6))}월` : null);
const addDays = (ymd, n) => (ymd ? new Date(new Date(`${ymd}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10) : null);

export const VWORLD_KEY_EXPIRES = '2027-05-30'; // 브이월드 인증키 만료일(발급 화면 확인) — 연장하면 이 날짜를 고친다

/**
 * @param d {meta, visitors, saturation, inbound, tradesState, onbid, schools, ivsLodging, korLodging, ivsParty, ivsQ, stations, lawwatch} — 없는 파일은 undefined
 */
export function buildSources(d = {}) {
  const vTo = d.visitors?.months?.at(-1) ?? null;
  // 방한객: 달력상 마지막 달이 아니라 값이 들어 있는 마지막 달(공표 전인 달은 값이 비어 있다)
  const iIdx = d.inbound?.total ? d.inbound.total.findLastIndex((v) => v != null && v > 0) : (d.inbound?.months?.length ?? 0) - 1;
  const iTo = iIdx >= 0 ? d.inbound?.months?.[iIdx] ?? null : null;
  const stayYm = d.saturation?.stayYm ? `${String(d.saturation.stayYm).slice(0, 4)}-${String(d.saturation.stayYm).slice(4, 6)}` : null;
  const lw = d.lawwatch;
  const lawAlert = lw?.summary?.changed?.length
    ? `법령·조례 ${lw.summary.changed.length}건이 개정됨 — ${lw.summary.changed.join(', ')}`
    : lw?.summary?.unknown ? `법령·조례 ${lw.summary.unknown}건을 대조하지 못함${lw.lastOk ? `(마지막 성공 ${kstDate(lw.lastOk)})` : ''}` : null;
  const yearly = (y) => (y ? `${y + 2}-09-01` : null); // Y년 통계의 다음 해분은 Y+2년 여름까지 공표된다 — 가을에도 그대로면 지연
  return [
    { id: 'permits', name: '숙박업 인허가', provider: '행정안전부 지방행정 인허가 데이터', use: '영업·폐업·객실 수(신호등·지도·통계)',
      auto: 'daily', asOf: '수집일 이틀 전까지 반영', updated: kstDate(d.meta?.generated), maxAgeDays: 3 },
    { id: 'visitors', name: '지역별 방문자 수', provider: '한국관광공사 관광빅데이터(KT·SKT)', use: '방문자 증감·외지인 비중·성수기·포화도',
      auto: 'daily', asOf: ymText(vTo), updated: kstDate(d.visitors?.generated), maxAgeDays: 4, staleAfter: vTo ? addMonths(vTo, 4) : null,
      note: d.visitors && d.visitors.basis?.sido !== '광역지자체 집계' ? '이번 수집에서 광역 집계를 받지 못해 시·도 값은 시군구 합산' : null },
    { id: 'stay', name: '숙박 비중 지수', provider: '한국관광공사 관광 수요 지수', use: '숙박 비중 신호(상대 지수)',
      auto: 'daily', asOf: ymText(stayYm), updated: stayYm ? kstDate(d.saturation?.generated) : null, maxAgeDays: 4, staleAfter: stayYm ? addMonths(stayYm, 4) : null },
    { id: 'inbound', name: '방한 외래관광객', provider: '한국관광공사 출입국관광통계', use: '전국 외래객 추세',
      auto: 'daily', asOf: ymText(iTo), updated: kstDate(d.inbound?.generated), maxAgeDays: 4, staleAfter: iTo ? addMonths(iTo, 4) : null },
    { id: 'trades', name: '숙박시설 실거래가', provider: '국토교통부 실거래가 공개시스템', use: '매물 분석의 주변 거래',
      auto: 'daily', asOf: '신고분 누적', updated: kstDate(d.tradesState?.lastRun), maxAgeDays: 4 },
    { id: 'onbid', name: '공매 숙박 물건', provider: '한국자산관리공사 온비드', use: '공매 목록',
      auto: 'daily', asOf: '수집일 현재 공고', updated: kstDate(d.onbid?.updated), maxAgeDays: 4 },
    { id: 'schools', name: '학교·유치원 좌표', provider: '교육부 표준데이터 · 유치원알리미', use: '교육환경보호구역 거리 근사',
      auto: 'monthly', asOf: '수집일 현재', updated: kstDate(d.schools?.updated), maxAgeDays: 45,
      note: d.schools?.kinderUpdated ? `유치원은 주 1회 — ${kstDate(d.schools.kinderUpdated)}` : null },
    { id: 'ivsLodging', name: '외국인 관광객 이용 숙박시설', provider: '문화체육관광부 외래관광객조사(KOSIS)', use: '시·도별 외국인 숙박 형태',
      auto: 'yearly', asOf: d.ivsLodging?.year ? `${d.ivsLodging.year}년` : null, updated: d.ivsLodging?.fetched ?? null, staleAfter: yearly(d.ivsLodging?.year) },
    { id: 'korLodging', name: '내국인 숙박여행', provider: '문화체육관광부 국민여행조사(KOSIS)', use: '시·도별 내국인 숙박 형태',
      auto: 'yearly', asOf: d.korLodging?.year ? `${d.korLodging.year}년` : null, updated: d.korLodging?.fetched ?? null, staleAfter: yearly(d.korLodging?.year) },
    { id: 'ivsParty', name: '외국인 일행 규모', provider: '외래관광객조사 원자료(직접 집계)', use: '객실 구성 환산',
      auto: 'manual', asOf: d.ivsParty?.year ? `${d.ivsParty.year}년` : null, updated: d.ivsParty?.extracted ?? null, staleAfter: yearly(d.ivsParty?.year),
      note: '원자료가 파일로만 공개돼 해마다 직접 집계' },
    { id: 'ivsQ', name: '외래관광객조사 분기 잠정치', provider: '문화체육관광부(관광지식정보시스템 보고서)', use: '올해 분기 흐름 참고',
      auto: 'manual', asOf: d.ivsQ?.quarters?.length ? `${d.ivsQ.year ?? String(d.ivsQ.extracted || '').slice(0, 4)}년 ${d.ivsQ.quarters.at(-1)}분기(잠정)` : null,
      updated: d.ivsQ?.extracted ?? null, staleAfter: addDays(d.ivsQ?.extracted, 150), note: '보고서(PDF)로만 공개돼 분기마다 직접 입력' },
    { id: 'stations', name: '도시철도 역 좌표', provider: '국가철도공단 전국도시철도역사정보표준데이터', use: '매물 주변 역',
      auto: 'manual', asOf: d.stations?.asOf ?? null, updated: d.stations?.asOf ?? null, staleAfter: addDays(d.stations?.asOf, 548),
      note: '연 1회 파일(XLSX)로만 공개 — 새 노선 개통 시 직접 갱신' },
    { id: 'law', name: '법령·조례 대조', provider: '법제처 국가법령정보센터', use: '입지·인허가 판정 근거(조례 21건, 법령 조문·별표)',
      auto: 'daily', asOf: lw?.verifiedAt ? `원문 대조 ${lw.verifiedAt}` : null, updated: kstDate(lw?.generated), maxAgeDays: 4, alert: lawAlert,
      note: lw?.summary?.upcoming?.length ? `시행 예정 개정 ${lw.summary.upcoming.length}건 추적 중` : null },
    { id: 'vworld', name: '브이월드 지도·용도지역 인증키', provider: '국토교통부 브이월드', use: '매물 분석의 용도지역·지적 조회',
      auto: 'manual', asOf: '실시간 조회', updated: null, expires: VWORLD_KEY_EXPIRES, note: `만료일 ${VWORLD_KEY_EXPIRES} — 그 전에 브이월드에서 연장` },
  ];
}
