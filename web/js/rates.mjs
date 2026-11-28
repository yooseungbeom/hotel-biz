// 요금 조사 기록 + 예약사이트 딥링크 + 지역 참고 시세 (전부 이 기기 localStorage)
// 가격을 서버로 수집하지 않음 — 사용자가 직접 보고 적는 구조라 약관 문제 없음.

// ── 딥링크 ─────────────────────────────────────────────────
export function deepLinks(name, region = '') {
  const q = encodeURIComponent(`${name} ${region}`.trim());
  const n = encodeURIComponent(name.trim());
  return [
    { label: '네이버', url: `https://search.naver.com/search.naver?query=${q}` },
    { label: '야놀자', url: `https://www.yanolja.com/search/${n}` },
    { label: '부킹닷컴', url: `https://www.booking.com/searchresults.ko.html?ss=${q}` },
  ];
}

// ── 요금 기록 저장소 ────────────────────────────────────────
const RATES_KEY = 'hotelbiz.rates.v1';
const safeGet = (k) => {
  try { return JSON.parse(localStorage.getItem(k)); } catch { return null; }
};
const safeSet = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 프라이빗 모드 등 */ }
};

export const readRates = () => safeGet(RATES_KEY) || [];
export const writeRates = (list) => safeSet(RATES_KEY, list);

export function addRate(r) {
  const list = readRates();
  list.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: new Date().toISOString(), ...r });
  writeRates(list);
  return list;
}
export function deleteRate(id) {
  const list = readRates().filter((r) => r.id !== id);
  writeRates(list);
  return list;
}
export function mergeRates(incoming) {
  const list = readRates();
  const ids = new Set(list.map((r) => r.id));
  for (const r of incoming || []) if (r && r.id && !ids.has(r.id)) list.push(r);
  writeRates(list);
  return list;
}

/** 특정 숙소의 기록 (최신순) */
export const ratesForPlace = (list, name, sgg) =>
  list.filter((r) => r.name === name && (!sgg || r.sgg === sgg)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));

/** 지역(시군구[+동]) 요금 요약: 마감 제외 평균·건수 */
export function summarizeRates(list, { sgg, dong } = {}) {
  const hit = list.filter(
    (r) => (!sgg || r.sgg === sgg) && (!dong || r.dong === dong) && !r.soldout && Number(r.price) > 0,
  );
  if (!hit.length) return null;
  const avg = hit.reduce((a, r) => a + Number(r.price), 0) / hit.length;
  return { n: hit.length, avg: Math.round(avg / 1000) * 1000 };
}

// ── 지역 참고 시세 (야놀자리서치 등에서 수동 입력) ──────────
const REF_KEY = 'hotelbiz.refrates.v1';
export const readRefs = () => safeGet(REF_KEY) || {};
export function saveRef(label, ref) {
  const all = readRefs();
  if (ref) all[label] = { ...ref, ts: new Date().toISOString() };
  else delete all[label];
  safeSet(REF_KEY, all);
  return all;
}
export const refFor = (label) => readRefs()[label] || null;
