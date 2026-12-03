// 매물 분석 조회 파이프라인 — 순수 로직 (fetchImpl 주입으로 테스트)
import { WORKER_URL } from './proxy.mjs';

// ── 지오코딩 (브이월드, CORS 미지원 → JSONP) ────────────────
async function callGeocoder(addr, key, type, jsonpImpl) {
  const url =
    'https://api.vworld.kr/req/address?service=address&request=getcoord&version=2.0' +
    `&crs=epsg:4326&refine=true&simple=false&format=json&type=${type}` +
    `&address=${encodeURIComponent(addr)}&key=${key}`;
  try {
    const j = await jsonpImpl(url);
    return j?.response?.status === 'OK' ? j.response : null;
  } catch {
    return null;
  }
}

/** 좌표 → 지번 주소(법정동코드·지번). 도로명 지오코딩 결과엔 법정동코드가 없어 필요 */
async function reverseParcel(x, y, key, jsonpImpl) {
  const url =
    'https://api.vworld.kr/req/address?service=address&request=getAddress&version=2.0' +
    `&crs=epsg:4326&point=${x},${y}&format=json&type=PARCEL&zipcode=false&simple=false&key=${key}`;
  try {
    const j = await jsonpImpl(url);
    if (j?.response?.status !== 'OK') return null;
    const res = Array.isArray(j.response.result) ? j.response.result[0] : j.response.result;
    return res?.structure ? res : null;
  } catch {
    return null;
  }
}

/** 시도명 → 비교용 키 ('인천광역시'·'인천' → '인천', 2026 통합 광주·전남 → '전남광주') */
export function sidoKey(name) {
  const s = String(name || '').trim();
  if (!s) return null;
  if (/^(충청북|충북)/.test(s)) return '충북';
  if (/^(충청남|충남)/.test(s)) return '충남';
  if (/^(전라북|전북)/.test(s)) return '전북';
  if (/^(전라남|전남|광주)/.test(s)) return '전남광주';
  if (/^(경상북|경북)/.test(s)) return '경북';
  if (/^(경상남|경남)/.test(s)) return '경남';
  return s.slice(0, 2);
}
// 시도 토큰: '인천광역시'·'경기도'·'전남광주통합특별시' 또는 짧은 이름 단독('인천') — '세종대로' 같은 도로명은 제외
const SIDO_TOKEN = /^(?:[가-힣]+(?:특별시|광역시|특별자치시|특별자치도|통합특별시)|[가-힣]{2,4}도|서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)$/;

// 도로명 토큰: '해안로'·'큰시장길'·'세종대로'·'중앙로123번길' — 법정동('을지로2가'·'신부동')은 해당 안 됨
const ROAD_TOKEN = /^[가-힣A-Za-z0-9·.]+(?:로|길)$/;
const hasRoadName = (addr) => String(addr || '').trim().split(/\s+/).some((t) => ROAD_TOKEN.test(t));

/**
 * 지번/도로명 지오코딩 1회 — 입력 시도와 다른 시도로 매칭되면 버림.
 * 도로명 검색은 입력에 도로명이 있을 때만: 브이월드 ROAD는 '강문동 286'(없는 지번)을
 * '해안로 286 (강문동)'처럼 다른 건물로 퍼지 매칭함(2026-12-01 실측).
 */
async function resolveOnce(addr, key, jsonpImpl, wantSido) {
  let r = await callGeocoder(addr, key, 'PARCEL', jsonpImpl);
  if (!r && hasRoadName(addr)) r = await callGeocoder(addr, key, 'ROAD', jsonpImpl);
  if (!r) return null;
  if (wantSido && sidoKey(r.refined?.structure?.level1) !== wantSido) return null;
  return r;
}

/** 브이월드 검색 API — 행정구역 개편 전 주소도 시군구를 빼면 새 주소로 찾아짐 */
async function searchAddress(query, key, jsonpImpl) {
  for (const category of ['parcel', 'road']) {
    const url =
      'https://api.vworld.kr/req/search?service=search&request=search&version=2.0&crs=EPSG:4326&size=10&page=1' +
      `&type=address&category=${category}&format=json&errorformat=json&query=${encodeURIComponent(query)}&key=${key}`;
    try {
      const j = await jsonpImpl(url);
      const items = j?.response?.status === 'OK' ? j.response.result?.items || [] : [];
      if (items.length) return items;
    } catch { /* 다음 분류 시도 */ }
  }
  return [];
}

/** 주소 → 좌표+대장코드. 지번·도로명 모두 지원(도로명은 좌표로 지번 역조회). 실패 시 null(수동입력 폴백 신호) */
export async function geocode(addr, key, jsonpImpl) {
  const tokens = String(addr || '').trim().split(/\s+/);
  const wantSido = SIDO_TOKEN.test(tokens[0] || '') ? sidoKey(tokens[0]) : null;
  let renamedFrom = null;
  let r = await resolveOnce(addr, key, jsonpImpl, wantSido);
  if (!r && wantSido && tokens.length >= 3) {
    // 옛 시군구명(2026 개편 전 '인천 중구 중산동' 등) — 시군구를 빼고 검색해 같은 시도의 새 주소로
    const items = await searchAddress([tokens[0], ...tokens.slice(2)].join(' '), key, jsonpImpl);
    const hit = items.find((i) => sidoKey(String(i.address?.parcel || i.address?.road || '').split(/\s+/)[0]) === wantSido);
    const newAddr = hit?.address?.parcel || hit?.address?.road;
    if (newAddr) {
      r = await resolveOnce(newAddr, key, jsonpImpl, wantSido);
      if (r) renamedFrom = addr;
    }
  }
  if (!r) return null;
  let st = r.refined?.structure || {};
  let text = r.refined?.text || addr;
  let road = null;
  // 지번(PARCEL) 응답의 level4LC는 19자리 PNU(법정동 10 + 필지구분 1 + 본번 4 + 부번 4) — 2026-12-03 실측.
  // 도로명(ROAD) 응답은 비어 있어, 그때만 좌표로 지번을 역조회한다(역조회 응답은 10자리 법정동코드).
  let lcRaw = String(st.level4LC || '');
  if (lcRaw.length !== 10 && lcRaw.length !== 19) {
    const rp = await reverseParcel(r.result?.point?.x, r.result?.point?.y, key, jsonpImpl);
    if (!rp) return null;
    road = text;
    st = rp.structure;
    text = rp.text || text;
    lcRaw = String(st.level4LC || '');
  }
  let lc; let san; let bun; let ji;
  if (/^[0-9]{19}$/.test(lcRaw)) {
    lc = lcRaw.slice(0, 10);
    san = lcRaw[10] === '2';
    bun = lcRaw.slice(11, 15);
    ji = lcRaw.slice(15, 19);
  } else {
    lc = lcRaw;
    if (lc.length !== 10) return null;
    const level5 = String(st.level5 || '').trim();
    san = /^산\s*/.test(level5);
    const m = level5.replace(/^산\s*/, '').match(/^(\d+)(?:-(\d+))?/);
    bun = String(m?.[1] || 0).padStart(4, '0');
    ji = String(m?.[2] || 0).padStart(4, '0');
  }
  return {
    lat: Number(r.result?.point?.y),
    lng: Number(r.result?.point?.x),
    sigunguCd: lc.slice(0, 5),
    bjdongCd: lc.slice(5),
    bun, ji,
    pnu: `${lc}${san ? '2' : '1'}${bun}${ji}`,
    text,
    road,
    renamedFrom,
    sido: st.level1 || '',
    sgg: st.level2 || '',
    dong: st.level4L || '', // 법정동·리 이름 — 같은 동의 농어촌민박 영업 사례 조회용
  };
}

// ── 건축물대장 (Worker 경유) ────────────────────────────────
export async function fetchBldg(geo, fetchImpl = fetch) {
  const qs = new URLSearchParams({ sigunguCd: geo.sigunguCd, bjdongCd: geo.bjdongCd, bun: geo.bun, ji: geo.ji });
  const res = await fetchImpl(`${WORKER_URL}/bldg?${qs}`);
  if (!res.ok) throw new Error(`bldg ${res.status}`);
  const j = JSON.parse(await res.text());
  const records = j.items || [];
  return { records, needPick: records.length > 1 };
}

export const pickBldgRecord = (records, idx) => records[idx] || null;

export function toPermitBldg(rec) {
  if (!rec) return null;
  return {
    mainUse: rec.mainPurpsCdNm || rec.etcPurps || '미상',
    totArea: Number(rec.totArea) || null,
    floors: Number(rec.grndFlrCnt) || null,
    violation: String(rec.resViolBldYn || '').toUpperCase() === 'Y',
    isCollective: String(rec.regstrKindCdNm || '').includes('집합'),
  };
}

/** 오수정화시설(정화조) — 대장 기록 요약. state: has | none | error */
export async function fetchSeptic(geo, fetchImpl = fetch) {
  const qs = new URLSearchParams({ sigunguCd: geo.sigunguCd, bjdongCd: geo.bjdongCd, bun: geo.bun, ji: geo.ji });
  try {
    const res = await fetchImpl(`${WORKER_URL}/septic?${qs}`);
    if (!res.ok) return { state: 'error', text: '오수정화시설 정보를 조회하지 못했습니다.' };
    const t = (s) => String(s ?? '').trim();
    // 처리방식·용량이 모두 비어 있는 레코드는 의미 없음
    const items = (JSON.parse(await res.text()).items || [])
      .filter((i) => t(i.modeCdNm) || t(i.etcMode) || Number(i.capaPsper) > 0 || Number(i.capaLube) > 0);
    if (items.length && items.every((i) => /하수/.test(t(i.modeCdNm) || t(i.etcMode)))) {
      return {
        state: 'sewer',
        items,
        label: t(items[0].modeCdNm) || t(items[0].etcMode),
        text: `오수 처리: ${t(items[0].modeCdNm) || t(items[0].etcMode)} — 공공하수도(하수종말처리장)에 연결돼 있어 개별 정화조 용량 기준이 적용되지 않는 건물입니다(건축물대장 기준).`,
      };
    }
    if (!items.length) {
      return {
        state: 'none',
        text: '건축물대장에 오수정화시설(정화조) 기록이 없습니다 — 공공하수처리구역이면 정화조가 필요 없고, 아니라면 미등재일 수 있어 지자체 확인이 필요합니다.',
      };
    }
    const parts = items.map((i) => [
      t(i.modeCdNm) || t(i.etcMode) || '처리방식 미상',
      i.capaPsper ? `처리대상 ${Number(i.capaPsper).toLocaleString('ko-KR')}인` : null,
      i.capaLube ? `${i.capaLube}㎥` : null,
    ].filter(Boolean).join(' · '));
    return {
      state: 'has',
      items,
      label: t(items[0].modeCdNm) || t(items[0].etcMode) || '처리방식 미상',
      capaPsper: items.reduce((a, i) => a + (Number(i.capaPsper) || 0), 0) || null,
      text: `오수정화시설: ${parts.join(' / ')} — 숙박 용도 기준 처리용량 충족 여부는 지자체 환경부서에 확인하세요.`,
    };
  } catch {
    return { state: 'error', text: '오수정화시설 정보를 조회하지 못했습니다.' };
  }
}

/** 사용자 입력 동·호 → 건축물대장 표기('102동', '301') */
export function normalizeUnit(dong, ho) {
  const d = String(dong || '').trim();
  const h = String(ho || '').trim().replace(/호$/, '');
  return { dongNm: d && !d.endsWith('동') ? `${d}동` : d, hoNm: h };
}

/** 집합건물 전유면적 — unit({dongNm,hoNm})으로 좁힘. 대단지에서 unit 없으면 needUnit */
export async function fetchExpos(geo, unit, fetchImpl = fetch) {
  const qs = new URLSearchParams({ sigunguCd: geo.sigunguCd, bjdongCd: geo.bjdongCd, bun: geo.bun, ji: geo.ji });
  if (unit?.dongNm) qs.set('dongNm', unit.dongNm);
  if (unit?.hoNm) qs.set('hoNm', unit.hoNm);
  try {
    const res = await fetchImpl(`${WORKER_URL}/expos?${qs}`);
    if (!res.ok) return { items: [], needUnit: false, error: true };
    const j = JSON.parse(await res.text());
    return { items: j.items || [], needUnit: !!j.needUnit };
  } catch {
    return { items: [], needUnit: false, error: true };
  }
}

/** 토지이용계획(지역·지구) — 브이월드 국토정보 API를 JSONP로 직접 호출.
 *  Worker 경유 시 브이월드가 Cloudflare 출발 요청을 거부해 502가 남. 키는 공개 전제라 클라이언트 호출 무방. */
export async function fetchLanduse(pnu, key, jsonpImpl) {
  const url =
    `https://api.vworld.kr/ned/data/getLandUseAttr?key=${key}&pnu=${encodeURIComponent(pnu)}` +
    `&format=json&numOfRows=100&domain=${typeof location !== 'undefined' ? location.hostname : ''}`;
  try {
    const data = await jsonpImpl(url);
    let fields = data?.landUses?.field ?? [];
    if (!Array.isArray(fields)) fields = [fields];
    return fields.map((f) => ({ name: f.prposAreaDstrcCodeNm, code: f.prposAreaDstrcCode, rel: f.cnflcAtNm }));
  } catch {
    return null;
  }
}

// ── 주변 숙박시설 건축 인허가(건축HUB, Worker 경유) ─────────────
export async function fetchPermits(geo, fetchImpl = fetch, years = 3) {
  const qs = new URLSearchParams({ sigunguCd: geo.sigunguCd, bjdongCd: geo.bjdongCd, years: String(years) });
  const res = await fetchImpl(`${WORKER_URL}/permits?${qs}`);
  if (!res.ok) throw new Error(`permits ${res.status}`);
  return JSON.parse(await res.text());
}

// 2026-12-03 원문 3회 대조: 건축법 제11조제7항제1호 — 허가를 받은 날부터 2년(공장 3년) 안에 착수하지 않으면 허가 취소, 정당한 사유가 있으면 1년 범위 연장
export const PERMIT_EXPIRY_NOTE = '허가를 받고 2년 안에 착공하지 않으면 허가가 취소되므로(정당한 사유가 있으면 1년 범위에서 연장 — 건축법 제11조제7항) 모두 지어진다는 보장은 없음';

const blankDay = (d) => !String(d || '').trim();
/**
 * 인허가 목록 → 신축 공급 예정(사용승인 전: 허가/착공) · 신축 준공 · 기존 건물 변경(용도변경·증축·대수선 등).
 * 기존 건물 변경은 건물 일부(호실)일 수 있고 totArea가 건물 전체라, 공급량(면적)에 넣지 않는다(2026-12-01 실측:
 * 해운대 우동 연면적 61,047㎡ 건물의 반복 용도변경). 같은 지번·같은 구분은 허가일이 가장 늦은 1건만.
 */
export function permitPipeline(items) {
  const latest = new Map();
  const counts = new Map();
  for (const it of items || []) {
    const k = `${it.platPlc || Math.random()}|${it.archGbCdNm || ''}`;
    counts.set(k, (counts.get(k) || 0) + 1);
    const cur = latest.get(k);
    if (!cur || String(it.archPmsDay || '') > String(cur.archPmsDay || '')) latest.set(k, it);
  }
  const byPms = (a, b) => String(b.archPmsDay || '').localeCompare(String(a.archPmsDay || ''));
  const all = [...latest.entries()].map(([k, i]) => ({ ...i, count: counts.get(k) }));
  const isNew = (i) => String(i.archGbCdNm || '').includes('신축');
  const pending = all.filter((i) => isNew(i) && blankDay(i.useAprDay))
    .map((i) => ({ ...i, stage: blankDay(i.realStcnsDay) ? '허가' : '착공' })).sort(byPms);
  const done = all.filter((i) => isNew(i) && !blankDay(i.useAprDay))
    .sort((a, b) => String(b.useAprDay).localeCompare(String(a.useAprDay)));
  const changes = all.filter((i) => !isNew(i)).sort(byPms);
  return { pending, done, changes, pendingArea: pending.reduce((s, i) => s + (Number(i.totArea) || 0), 0) };
}

// ── 반경 상권(소상공인 상가정보, Worker 경유) ─────────────────────
export async function fetchStores(geo, fetchImpl = fetch, radius = 500) {
  const qs = new URLSearchParams({ cx: String(geo.lng), cy: String(geo.lat), radius: String(radius) });
  const res = await fetchImpl(`${WORKER_URL}/stores?${qs}`);
  if (!res.ok) throw new Error(`stores ${res.status}`);
  return JSON.parse(await res.text());
}

// ── 토지 특성·개별공시지가 (브이월드 NED, JSONP) ──────────────
const asArr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const latestUpd = (rows) => rows.reduce((a, b) => (String(b.lastUpdtDt || '') >= String(a.lastUpdtDt || '') ? b : a));
const pctChange = (now, before) => Math.round((now / before - 1) * 1000) / 10;

/** 토지특성 레코드 + 공시지가 이력 → 화면용 요약. 정정 공시가 있으면 마지막 갱신분 사용 */
export function summarizeLand(chars, prices) {
  const byYear = new Map();
  for (const p of asArr(prices)) {
    const y = Number(p.stdrYear);
    const v = Number(p.pblntfPclnd);
    if (!y || !v) continue;
    const cur = byYear.get(y);
    if (!cur || String(p.lastUpdtDt || '') >= String(cur.lastUpdtDt || '')) byYear.set(y, p);
  }
  const history = [...byYear.entries()].sort((a, b) => a[0] - b[0])
    .map(([year, p]) => ({ year, month: Number(p.stdrMt) || 1, price: Number(p.pblntfPclnd) }));
  const c = asArr(chars).length ? latestUpd(asArr(chars)) : null;
  const last = history.at(-1) || (c && Number(c.pblntfPclnd) ? { year: Number(c.stdrYear), month: Number(c.stdrMt) || 1, price: Number(c.pblntfPclnd) } : null);
  if (!last) return null;
  const area = c && Number(c.lndpclAr) ? Number(c.lndpclAr) : null;
  const find = (y) => history.find((h) => h.year === y);
  const prev = find(last.year - 1);
  const old = find(last.year - 5) || history.find((h) => h.year >= last.year - 5 && h.year < last.year - 1);
  return {
    year: last.year,
    month: last.month,
    price: last.price,
    area,
    total: area ? last.price * area : null,
    jimok: c?.lndcgrCodeNm || null,
    road: c?.roadSideCodeNm || null,
    use: c?.ladUseSittnNm || null,
    terrain: [c?.tpgrphHgCodeNm, c?.tpgrphFrmCodeNm].filter(Boolean).join(' · ') || null,
    yoy: prev ? { year: prev.year, pct: pctChange(last.price, prev.price) } : null,
    longer: old ? { year: old.year, pct: pctChange(last.price, old.price) } : null,
    history,
  };
}

/** 필지(PNU) → 토지 특성(올해 없으면 작년) + 공시지가 이력. 실패 시 null */
export async function fetchLandInfo(pnu, key, jsonpImpl, now = new Date()) {
  const dom = typeof location !== 'undefined' ? location.hostname : '';
  const base = (op) => `https://api.vworld.kr/ned/data/${op}?key=${key}&pnu=${encodeURIComponent(pnu)}&format=json&pageNo=1&domain=${dom}`;
  try {
    const y = now.getFullYear();
    let chars = [];
    for (const yr of [y, y - 1]) {
      const j = await jsonpImpl(`${base('getLandCharacteristics')}&stdrYear=${yr}&numOfRows=10`);
      chars = asArr(j?.landCharacteristicss?.field);
      if (chars.length) break;
    }
    const pj = await jsonpImpl(`${base('getIndvdLandPriceAttr')}&numOfRows=100`);
    return summarizeLand(chars, asArr(pj?.indvdLandPrices?.field));
  } catch {
    return null;
  }
}

// ── 용도지역·학교·실거래 ────────────────────────────────────
const ZONE_RE = /(전용|일반|준)(주거|상업|공업)지역|중심상업지역|유통상업지역|근린상업지역|녹지지역|(계획|보전|생산)관리지역|농림지역|자연환경보전지역/;

/** 토지이용계획 항목에서 국계법 용도지역명만 ('포함'·'저촉'만, '접함' 제외) */
export function zonesFrom(landuses) {
  return (landuses || [])
    .filter((l) => (l.rel === '포함' || l.rel === '저촉') && ZONE_RE.test(l.name || ''))
    .map((l) => l.name);
}

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
function haversineM(lat1, lng1, lat2, lng2) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// ── 주변 인허가 숙박시설 (지방행정 인허가 — 지도 데이터 재사용) ──
/** 매물 반경(m)이 걸치는 시도 파일 목록 (지도 index.sidos의 bbox 기준) */
export function sidosNear(index, lat, lng, radiusM) {
  if (!index?.sidos) return [];
  const dLat = radiusM / 111320;
  const dLng = radiusM / (111320 * Math.cos(rad(lat)));
  return Object.entries(index.sidos)
    .filter(([, s]) => s?.bbox && lng + dLng >= s.bbox[0] && lat + dLat >= s.bbox[1] && lng - dLng <= s.bbox[2] && lat - dLat <= s.bbox[3])
    .map(([k]) => k);
}

const ymd = (d) => d.toISOString().slice(0, 10);
/**
 * 시도 포인트 묶음들({idx, rows}) → 반경별 영업 중 업종 수, 최근 12개월 개·폐업, 좌표 없는 업소 수.
 * 개업 = 인허가일이 최근 12개월(현재 상태 무관), 폐업 = 폐업 상태 + 폐업일이 최근 12개월 (둘 다 가장 큰 반경 기준).
 */
export function licensedNear(sets, lat, lng, { radii = [500, 1000], now = new Date(), sgg = null } = {}) {
  const ok = (sets || []).filter((s) => s?.idx && Array.isArray(s.rows));
  if (!ok.length) return null;
  const maxR = Math.max(...radii);
  const since = ymd(new Date(now.getTime() - 365 * 864e5));
  const open = Object.fromEntries(radii.map((r) => [r, {}]));
  const total = Object.fromEntries(radii.map((r) => [r, 0]));
  const opened12 = {};
  const closed12 = {};
  const urbanPts = new Set();
  let noCoordSgg = 0;
  const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
  for (const { idx, rows } of ok) {
    for (const r of rows) {
      const rl = r[idx.lat];
      const rg = r[idx.lng];
      const st = r[idx.status];
      const cat = r[idx.cat] || 'other';
      if (rl == null || rg == null) {
        if (sgg && st === 'open' && r[idx.sgg] === sgg) noCoordSgg++;
        continue;
      }
      if (Math.abs(rl - lat) > 0.02 || Math.abs(rg - lng) > 0.03) continue; // 빠른 사전 거르기(≈2km)
      const d = haversineM(lat, lng, rl, rg);
      if (d > maxR) continue;
      if (st === 'open') {
        for (const rr of radii) if (d <= rr) { bump(open[rr], cat); total[rr]++; }
        if (cat === 'urban' && d <= radii[0]) urbanPts.add(`${rg.toFixed(5)},${rl.toFixed(5)}`);
      }
      if ((r[idx.open] || '') >= since) bump(opened12, cat);
      if (st === 'closed' && (r[idx.close] || '') >= since) bump(closed12, cat);
    }
  }
  return { radii, open, total, opened12, closed12, urbanSites500: urbanPts.size, noCoordSgg, since };
}

// ── 외국인 관광객 숙박 형태 (외래관광객조사 시도별 — 설문 비율) ──
const IVS_SIDO = {
  서울특별시: '서울', 부산광역시: '부산', 대구광역시: '대구', 인천광역시: '인천', 광주광역시: '광주',
  대전광역시: '대전', 울산광역시: '울산', 세종특별자치시: '세종', 경기도: '경기', 강원특별자치도: '강원', 강원도: '강원',
  충청북도: '충북', 충청남도: '충남', 전북특별자치도: '전북', 전라북도: '전북', 전라남도: '전남',
  경상북도: '경북', 경상남도: '경남', 제주특별자치도: '제주',
};
/** 지오코딩 시도 명칭 → 조사 시도 키. 전남광주 통합 후에는 자치구(…구)=옛 광주, 시·군=옛 전남 */
export function ivsSidoKey(sidoFull, sgg) {
  const s = String(sidoFull || '').trim();
  if (!s) return null;
  if (/전남광주/.test(s)) return /구$/.test(String(sgg || '').trim()) ? '광주' : '전남';
  return IVS_SIDO[s] ?? null;
}
// 국적별 행은 외래관광객이 많이 찾는 시도만 — 그 밖의 시도는 국적별 표본이 작아 0%·100%처럼 흔들림
export const IVS_NAT_SIDOS = ['서울', '부산', '제주', '경기', '인천'];
export function ivsFor(data, sidoFull, sgg) {
  const key = ivsSidoKey(sidoFull, sgg);
  const s = key && data?.bySido?.[key];
  if (!s) return null;
  return { sido: key, all: s.all, missing: s.missing || [], trip: s.trip || {}, nat: IVS_NAT_SIDOS.includes(key) ? s.nat : null };
}

/** 가까운 도시·광역철도역 k개 (직선거리, maxM 이내) — [{name, lines, distM}] */
export function nearestStations(lat, lng, stations, { k = 3, maxM = 3000 } = {}) {
  if (!stations?.rows?.length) return [];
  const f = Object.fromEntries(stations.fields.map((x, i) => [x, i]));
  return stations.rows
    .map((r) => ({ name: r[f.name], lines: r[f.lines], distM: Math.round(haversineM(lat, lng, r[f.lat], r[f.lng])) }))
    .filter((x) => x.distM <= maxM)
    .sort((a, b) => a.distM - b.distM)
    .slice(0, k);
}

/** 가장 가까운 학교·유치원 { distM, name, kind } — 데이터 없으면 null */
export function nearestSchool(lat, lng, schools) {
  if (!schools?.length) return null;
  let best = Infinity;
  let hit = null;
  for (const s of schools) {
    const d = haversineM(lat, lng, s.lat, s.lng);
    if (d < best) { best = d; hit = s; }
  }
  return { distM: Math.round(best), name: hit?.name || '', kind: hit?.kind || '' };
}

export function nearestSchoolM(lat, lng, schools) {
  return nearestSchool(lat, lng, schools)?.distM ?? null;
}

/** 같은 시군구(코드 5자리) 숙박 실거래 */
export function tradesNear(items, sggCd, n = 10) {
  const list = (items || []).filter((t) => t.sggCd === sggCd).sort((a, b) => b.ym.localeCompare(a.ym));
  const prices = list.map((t) => t.unitPrice).filter((p) => p != null).sort((a, b) => a - b);
  const medianUnitPrice = prices.length
    ? prices.length % 2 ? prices[(prices.length - 1) / 2]
      : Math.round((prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2)
    : null;
  return { list: list.slice(0, n), medianUnitPrice };
}

/**
 * 공매 물건명 '시도 시군구 동 1005-19 숙박시설 …' → 지번 주소까지만(지오코딩용). 지번 없으면 null.
 * emd(수집 데이터의 읍면동)가 주어지면 물건명의 같은 자리 오타('봉편면'→'봉평면')를 교정 —
 * 글자 수·끝 글자(읍/면/동)가 같을 때만 바꿈(구가 있는 시의 '팔달구' 자리는 손대지 않음).
 */
export function onbidAddress(name, emd) {
  const t = String(name || '').trim().split(/\s+/);
  const e = String(emd || '').trim();
  if (e && t[2] && t[2] !== e && t[2].length === e.length && /[읍면동]$/.test(e) && t[2].slice(-1) === e.slice(-1)) {
    t[2] = e;
  }
  for (let i = 2; i < t.length; i++) {
    if (/^\d+(-\d+)?$/.test(t[i])) return t.slice(0, i + 1).join(' ');
  }
  return null;
}

/** 공매 입찰 기간 표기 — 기간이 지난 물건(수의계약 가능 등)은 '마지막 입찰 … (종료)' */
export function onbidBidLabel(o, now = new Date()) {
  const range = `${o?.bidBegin || '?'} ~ ${o?.bidEnd || '?'}`;
  const end = o?.bidEnd ? new Date(`${o.bidEnd.replace(' ', 'T')}:00+09:00`) : null;
  return end && !Number.isNaN(end.getTime()) && end < now ? `마지막 입찰 ${range} (종료)` : `입찰 ${range}`;
}

/** 적정 매입가 범위 = 연면적 × 주변 숙박시설 실거래 ㎡당가(만원)의 25·50·75% 분위. 3건 미만이면 null */
export function fairPriceRange(trades, area) {
  const used = (trades || []).filter((t) => t.unitPrice != null && t.unitPrice > 0);
  const u = used.map((t) => t.unitPrice).sort((a, b) => a - b);
  if (u.length < 3 || !(area > 0)) return null;
  const yms = used.map((t) => t.ym).filter(Boolean).sort();
  const q = (p) => {
    const i = (u.length - 1) * p;
    const lo = Math.floor(i);
    return u[lo] + (u[Math.ceil(i)] - u[lo]) * (i - lo);
  };
  return {
    n: u.length, low: Math.round(q(0.25) * area), mid: Math.round(q(0.5) * area), high: Math.round(q(0.75) * area),
    from: yms[0] || null, to: yms[yms.length - 1] || null,
  };
}

/** 같은 시도 + 시군구(공매는 '천안시'처럼 시 단위로 오기도 해 접두 매칭) */
export function onbidNear(items, sidoFull, sgg) {
  return (items || []).filter((o) =>
    o.sido === sidoFull && o.sgg && (o.sgg === sgg || String(sgg).startsWith(`${o.sgg} `)));
}

/**
 * 같은 시군구·법정동에 영업 중인 농어촌민박 수 — 어촌 등 '동 지역 농어촌' 판단의 실데이터 근거.
 * index: rural-dongs.json {generated, bySgg: {'시도|시군구': {동: 수}}} (동 지역만 수록). 색인·동 이름이 없으면 undefined.
 */
export function ruralNearFor(index, sidoShort, sgg, dongName) {
  if (!index?.bySgg || !sidoShort || !sgg || !dongName) return undefined;
  const n = index.bySgg[`${sidoShort}|${sgg}`]?.[dongName] || 0;
  return { dong: n, dongName, asOf: String(index.generated || '').slice(0, 10) };
}

export const isEupMyeon = (addr) => /[가-힣]+(읍|면)\s/.test(String(addr || ''));

/** 사용자가 입력한 주소 문자열만으로 읍면 여부 추정 — 판단 불가면 null */
export function eupMyeonFromText(addr) {
  const s = `${String(addr || '').trim()} `;
  if (/[가-힣]+(읍|면)\s/.test(s)) return true;
  if (/[가-힣0-9]+(동|가)\s/.test(s)) return false;
  return null;
}
