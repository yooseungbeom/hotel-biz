// 원본 레코드 → 공통 스키마 정규화: 분류, 좌표 변환, 지역 파싱, 상태 매핑
import proj4 from 'proj4';

// EPSG:5174 (Bessel 중부원점 TM, 보정계수 미적용) → WGS84
const EPSG5174 =
  '+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 ' +
  '+ellps=bessel +units=m +no_defs +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43';

export function toWgs84(x, y) {
  const fx = Number(x);
  const fy = Number(y);
  if (!Number.isFinite(fx) || !Number.isFinite(fy) || (fx === 0 && fy === 0)) return null;
  const [lng, lat] = proj4(EPSG5174, 'WGS84', [fx, fy]);
  // 변환 실패(NaN)이거나 대한민국 범위 밖이면 좌표 불량으로 처리
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < 32.5 || lat > 39.6 || lng < 124 || lng > 132.5) return null;
  return [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6];
}

// ── 업종 분류 ───────────────────────────────────────────────
// 반환: hostel | hotel | motel | stay | living | other | null(제외)
export function classify(svcId, raw) {
  if (svcId === 'foreign') return 'urban'; // 외국인관광 도시민박업 — 도심 공유숙박(에어비앤비 합법 등록분) 별도 분류
  if (svcId === 'rural' || svcId === 'hanok' || svcId === 'pension') {
    return 'stay';
  }
  if (svcId === 'tourist') {
    const d = (raw.TOUR_LDGBIZ_DTL_NM || '').trim();
    if (d === '호스텔업') return 'hostel';
    if (d === '휴양콘도미니엄업') return null; // 기본 제외 (설정 변경 지점)
    if (d.includes('호텔')) return 'hotel'; // 관광·소형·가족·전통·수상관광·의료관광호텔업
    return 'other';
  }
  if (svcId === 'lodging') {
    const d = (raw.BZSTAT_SE_NM || raw.SNTTN_BZSTAT_NM || '').trim();
    if (d === '여관업' || d === '여인숙업') return 'motel';
    if (d.includes('생활')) return 'living'; // 숙박업(생활)/생활숙박업 — 별도 분류
    if (d.includes('호텔')) return 'hotel'; // 일반호텔
    return 'other';
  }
  return 'other';
}

// ── 영업 상태 ───────────────────────────────────────────────
// open | closed | suspended | other
export function mapStatus(raw) {
  const cd = String(raw.SALS_STTS_CD || '').trim();
  if (cd === '01') return 'open';
  if (cd === '03') return 'closed';
  const nm = (raw.SALS_STTS_NM || '').trim();
  if (nm.includes('폐업') || nm.includes('말소') || nm.includes('취소')) return 'closed';
  if (nm.includes('휴업') || nm.includes('정지') || nm.includes('중단')) return 'suspended';
  if (nm.includes('영업') || nm.includes('정상')) return 'open';
  return 'other';
}

// ── 지역 파싱 (주소 문자열 기반) ────────────────────────────
const SIDO_SHORT = {
  서울특별시: '서울', 부산광역시: '부산', 대구광역시: '대구', 인천광역시: '인천',
  광주광역시: '광주', 대전광역시: '대전', 울산광역시: '울산', 세종특별자치시: '세종',
  경기도: '경기', 강원특별자치도: '강원', 강원도: '강원', 충청북도: '충북', 충청남도: '충남',
  전북특별자치도: '전북', 전라북도: '전북', 전라남도: '전남', 경상북도: '경북',
  경상남도: '경남', 제주특별자치도: '제주', 제주도: '제주',
  전남광주통합특별시: '전남광주', // 2026 행정구역 개편(전남+광주 통합)
};

// 시 승격 등으로 바뀐 옛 시군구 이름 → 현재 이름 (2026-12-03 데이터 감사: 방문자 통계에 없는 시군구 키로 확인된 것만)
const SGG_ALIAS = { '경기|여주군': '여주시' }; // 2013.9.23 여주시 승격 — 옛 주소로 남은 폐업 기록

/**
 * 주소 → {sido, sgg, dong}. road=true(도로명 주소)면 도로명(○○로)을 동으로 잡지 않고 괄호 안 법정동을 쓴다.
 * 지번 주소의 '○○로'(대구 중구 시장북로 등)는 실제 법정동이라 그대로 둔다.
 */
export function parseRegion(addr, { road = false } = {}) {
  if (!addr) return null;
  const t = addr.trim().split(/\s+/);
  if (t.length < 2) return null;
  const sidoFull = t[0];
  const sido = SIDO_SHORT[sidoFull];
  if (!sido) return null;
  let sgg = null;
  let rest = 1;
  if (sido === '세종') {
    sgg = '세종시';
  } else if (/[시군구]$/.test(t[1] || '')) {
    sgg = t[1];
    rest = 2;
    const glued = t[1].match(/^([가-힣]+시)([가-힣]+구)$/); // '전주시완산구'처럼 붙여 적힌 주소
    if (glued) {
      sgg = `${glued[1]} ${glued[2]}`;
    } else if (/시$/.test(t[1]) && /구$/.test(t[2] || '')) {
      // "수원시 팔달구"처럼 시 아래 구가 있으면 합친다
      sgg = `${t[1]} ${t[2]}`;
      rest = 3;
    }
    sgg = SGG_ALIAS[`${sido}|${sgg}`] || sgg;
  } else {
    return { sido, sgg: null, dong: null };
  }
  let dong = null;
  for (let i = rest; i < Math.min(t.length, rest + 2); i++) {
    if (/[동읍면가리로]$/.test(t[i]) && !/^\d/.test(t[i])) { dong = t[i]; break; }
  }
  if (road) {
    if (dong && !/[읍면]$/.test(dong)) dong = null; // 도로명 주소에서 읍·면 말고는 도로명일 뿐
    if (!dong) {
      const m = addr.match(/\(([^(),]+)/); // 괄호 안 첫 항목 = 법정동 (뒤에 건물명이 올 수 있음)
      const c = m ? m[1].trim() : '';
      if (/^[가-힣0-9]+(동|가|리|로)$/.test(c)) dong = c;
    }
  }
  return { sido, sgg, dong };
}

/**
 * 구가 설치된 시인데 주소에 구가 없는 레코드(예: 2026년 구 설치 전 '화성시 서신면 …')를 정리한다.
 * 같은 시의 다른 업소 가운데 같은 동·읍·면을 쓰는 곳이 한 구뿐이면 그 구로 옮기고,
 * 못 찾으면 시군구·동을 비워 시도·전국 집계에만 넣는다(없는 시군구가 목록에 생기는 것을 막음).
 */
export function assignParentDistricts(records) {
  const keys = new Set();
  for (const r of records) if (r.sido && r.sgg) keys.add(`${r.sido}|${r.sgg}`);
  const list = [...keys];
  const parents = new Set(list.filter((k) => list.some((o) => o.startsWith(`${k} `))));
  if (!parents.size) return { resolved: 0, unresolved: 0 };
  const byDong = new Map();
  for (const r of records) {
    if (!r.sido || !r.sgg || !r.dong || !r.sgg.includes(' ')) continue;
    const city = r.sgg.split(' ')[0];
    if (!parents.has(`${r.sido}|${city}`)) continue;
    const k = `${r.sido}|${city}|${r.dong}`;
    if (!byDong.has(k)) byDong.set(k, new Set());
    byDong.get(k).add(r.sgg);
  }
  let resolved = 0;
  let unresolved = 0;
  for (const r of records) {
    if (!r.sido || !r.sgg || !parents.has(`${r.sido}|${r.sgg}`)) continue;
    const set = r.dong ? byDong.get(`${r.sido}|${r.sgg}|${r.dong}`) : null;
    if (set && set.size === 1) { r.sgg = [...set][0]; resolved += 1; } else { r.sgg = null; r.dong = null; unresolved += 1; }
  }
  return { resolved, unresolved };
}

// ── 레코드 정규화 ──────────────────────────────────────────
export function normalize(svcId, raw) {
  const cat = classify(svcId, raw);
  if (cat === null) return null; // 제외 업종
  const coords = toWgs84(raw.CRD_INFO_X, raw.CRD_INFO_Y);
  const addr = (raw.ROAD_NM_ADDR || '').trim() || (raw.LOTNO_ADDR || '').trim();
  const lot = (raw.LOTNO_ADDR || '').trim();
  const region = lot ? parseRegion(lot) : parseRegion(addr, { road: true }); // 지번 주소가 없으면 도로명 주소의 괄호 법정동 사용
  const rooms =
    svcId === 'lodging'
      ? (Number(raw.KSRM_CNT) || 0) + (Number(raw.WSRM_CNT) || 0) || null
      : Number(raw.GSRM_CNT) || null;
  return {
    id: raw.MNG_NO || null,
    name: (raw.BPLC_NM || '').trim(),
    cat,
    svc: svcId,
    uptae: (raw.TOUR_LDGBIZ_DTL_NM || raw.BZSTAT_SE_NM || raw.CULTR_SPTS_TPBIZ_NM || '').trim() || null,
    status: mapStatus(raw),
    open: (raw.LCPMT_YMD || '').trim() || null,   // 인허가일 YYYY-MM-DD
    close: (raw.CLSBIZ_YMD || '').trim() || null,  // 폐업일
    lng: coords ? coords[0] : null,
    lat: coords ? coords[1] : null,
    rooms,
    area: Number(raw.FCAR) > 0 ? Number(raw.FCAR) : null, // 시설면적(㎡) — 객실 미기재 도시민박 객실 환산용
    addr,
    sido: region?.sido ?? null,
    sgg: region?.sgg ?? null,
    dong: region?.dong ?? null,
  };
}

// 주소+상호 기반 중복 후보 식별용 키 (숙박업·관광숙박업 이중 등록 대비)
export function dedupeKey(rec) {
  if (!rec.addr || !rec.name) return null;
  const a = rec.addr.replace(/\s+/g, '').replace(/\(.+?\)/g, '');
  const n = rec.name.replace(/\s+/g, '');
  return `${a}|${n}`;
}

// 같은 주소+상호 중 하나만 남길 때의 우선순위: 영업 중 > 관광숙박업 > 최근 인허가 > 먼저 들어온 것
// (예전 폐업 기록이 같은 자리의 영업 중 업소를 가리지 않도록 상태를 가장 먼저 본다)
const STATUS_RANK = { open: 3, suspended: 2, other: 1, closed: 0 };
function better(a, b) {
  const sa = STATUS_RANK[a.status] ?? 1;
  const sb = STATUS_RANK[b.status] ?? 1;
  if (sa !== sb) return sa > sb;
  if (a.svc !== b.svc && (a.svc === 'tourist' || b.svc === 'tourist')) return a.svc === 'tourist';
  return (a.open || '') > (b.open || '');
}

/** 중복 후보에 dup=true 표시, 표시한 수 반환 */
export function markDuplicates(records) {
  const keep = new Map();
  let n = 0;
  for (const r of records) {
    const k = dedupeKey(r);
    if (!k) continue;
    const prev = keep.get(k);
    if (!prev) { keep.set(k, r); continue; }
    if (better(r, prev)) { prev.dup = true; keep.set(k, r); } else r.dup = true;
    n++;
  }
  return n;
}
