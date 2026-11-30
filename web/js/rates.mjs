// 요금 조사 기록 + 예약사이트 딥링크 + 지역 참고 시세 (전부 이 기기 localStorage)
// 가격을 서버로 수집하지 않음 — 사용자가 직접 보고 적는 구조라 약관 문제 없음.

// ── 딥링크 ─────────────────────────────────────────────────
/** 검색에 쓸 지역 키워드: '천안시 서북구'→'천안', '마포구'→'마포구' (예약사이트 표기 관행) */
export function regionKeyword(sgg = '') {
  const t = sgg.trim().split(' ')[0];
  return t.endsWith('시') && t.length > 2 ? t.slice(0, -1) : t;
}

/**
 * 핵심 브랜드명: 인허가 상호에서 첫 숙박 키워드까지만.
 * 예: '뷰호텔스탠다드'→'뷰호텔' — 예약사이트 등록명과 띄어쓰기·수식어가 달라
 * 전체 상호로는 검색이 안 되는 경우가 많아, 짧게 검색해 목록에서 고르게 한다.
 */
const LODGING_WORDS = ['게스트하우스', '호스텔', '리조트', '펜션', '스테이', '호텔', '모텔', '여관', '민박'];
export function brandCore(name = '') {
  const n = name.trim();
  for (const w of LODGING_WORDS) {
    const i = n.indexOf(w);
    if (i > 0) return n.slice(0, i + w.length);
  }
  return n;
}

export function deepLinks(name, sgg = '') {
  const region = regionKeyword(sgg);
  const full = encodeURIComponent(`${region} ${name}`.trim());
  const core = encodeURIComponent(`${region} ${brandCore(name)}`.trim());
  return [
    { label: '네이버', url: `https://search.naver.com/search.naver?query=${full}` }, // 통합검색은 전체 상호에 강함
    { label: '야놀자', url: `https://www.yanolja.com/search/${core}` }, // NOL 검색으로 자동 연결, 정확일치 성향이라 짧게
    { label: '여기어때', url: `https://www.yeogi.com/domestic-accommodations?keyword=${core}` },
    // 트립닷컴 제휴 추적 파라미터 (2026-11-30 승인, 첫 방문 콜드세션은 0건 → 검색버튼 재클릭)
    { label: '트립닷컴', url: `https://kr.trip.com/hotels/list?searchWord=${core}&Allianceid=11548783&SID=337282177&trip_sub1=hotelbiz` },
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

// 내 이름 (기록자 표시용, 이 기기에 기억)
const AUTHOR_KEY = 'hotelbiz.author.v1';
export const getAuthor = () => {
  try { return localStorage.getItem(AUTHOR_KEY) || ''; } catch { return ''; }
};
export const setAuthor = (name) => {
  try { localStorage.setItem(AUTHOR_KEY, name); } catch { /* 무시 */ }
};

/** 기록 목록의 작성자들 (기록 많은 순) */
export function authorsOf(list) {
  const cnt = new Map();
  for (const r of list) {
    const by = r.by || '미지정';
    cnt.set(by, (cnt.get(by) || 0) + 1);
  }
  return [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(([by, n]) => ({ by, n }));
}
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

// ── 링크 공유 (기록 → URL 해시, 서버 불필요) ────────────────
const b64url = (bytes) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (str) => {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

async function pipe(bytes, TransformCls, type) {
  const stream = new Blob([bytes]).stream().pipeThrough(new TransformCls(type));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 기록 배열 → 해시 문자열 ('1'=deflate 압축, '0'=무압축 폴백) */
export async function encodeShare(data) {
  const raw = new TextEncoder().encode(JSON.stringify(data));
  if (typeof CompressionStream !== 'undefined') {
    return `1${b64url(await pipe(raw, CompressionStream, 'deflate-raw'))}`;
  }
  return `0${b64url(raw)}`;
}

/** 해시 문자열 → 임의 JSON (형식 오류면 null) */
export async function decodePayload(str) {
  try {
    const mode = str[0];
    const bytes = unb64url(str.slice(1));
    const raw = mode === '1' ? await pipe(bytes, DecompressionStream, 'deflate-raw') : bytes;
    return JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return null;
  }
}

/** 해시 문자열 → 기록 배열 (형식 오류면 null) */
export async function decodeShare(str) {
  const list = await decodePayload(str);
  return Array.isArray(list) ? list.filter((r) => r && r.id && r.name) : null;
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
