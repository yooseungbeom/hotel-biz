// 브이월드(국토부 공간정보 오픈플랫폼) 용도지역 오버레이
// 인증키는 도메인에 바인딩됨: www.vworld.kr 로그인 → 오픈API → 인증키 발급(사용 URL 등록)
// 키가 비어 있으면 지도에서 용도지역 토글 시 안내만 표시된다.
export const VWORLD_KEYS = {
  'yooseungbeom.github.io': '2DAE8072-65BE-48FB-BB10-9024ED291767', // 개발키, 만료 2027-05-30
  localhost: '',
  '127.0.0.1': '',
};

export function vworldKey(host = typeof location !== 'undefined' ? location.hostname : '') {
  return VWORLD_KEYS[host] || null;
}

// 용도지역(국토계획법): 도시·관리·농림·자연환경보전 — WMS 한 요청 최대 4개 레이어
export const ZONE_LAYERS = 'lt_c_uq111,lt_c_uq112,lt_c_uq113,lt_c_uq114';

export const ZONE_OPTIONS = [
  { id: 'all', label: '전체', layers: ZONE_LAYERS },
  { id: 'urban', label: '도시지역(주거·상업·공업·녹지)', layers: 'lt_c_uq111' },
  { id: 'mgmt', label: '관리지역', layers: 'lt_c_uq112' },
  { id: 'agri', label: '농림지역', layers: 'lt_c_uq113' },
  { id: 'nature', label: '자연환경보전지역', layers: 'lt_c_uq114' },
];

export const zoneLayersFor = (id) => (ZONE_OPTIONS.find((o) => o.id === id) || ZONE_OPTIONS[0]).layers;

/** 범례 문구 — 지금 지도에 실제로 그려지는 용도지역 범위 */
export function zoneLegendScope(id) {
  if (id === 'urban') return '도시지역(주거·상업·공업·녹지)만 표시 중';
  const o = ZONE_OPTIONS.find((x) => x.id === id);
  if (!o || o.id === 'all') return '도시지역 4종 + 관리·농림·자연환경보전 표시 중';
  return `${o.label}만 표시 중`;
}
/** 주거·상업·공업·녹지 색 견본은 도시지역이 그려질 때만 의미 있음 */
export const zoneShowsUrbanSwatches = (id) => id === 'all' || id === 'urban' || !ZONE_OPTIONS.some((o) => o.id === id);

export function zoneTileUrl(key, domain, layers = ZONE_LAYERS) {
  return (
    'https://api.vworld.kr/req/wms?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0' +
    `&LAYERS=${layers}&STYLES=${layers}` +
    '&CRS=EPSG:900913&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256' +
    '&FORMAT=image/png&TRANSPARENT=true&EXCEPTIONS=text/xml' +
    `&KEY=${key}&DOMAIN=${domain}`
  );
}

// ── 클릭 지점 용도지역명 조회 (데이터 API, JSONP) ─────────────
const DATA_LAYERS = ['LT_C_UQ111', 'LT_C_UQ112', 'LT_C_UQ113', 'LT_C_UQ114'];
let cbSeq = 0;

export function jsonp(url, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const cb = `__vw_cb${cbSeq++}`;
    const s = document.createElement('script');
    const timer = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, timeoutMs);
    const cleanup = () => { clearTimeout(timer); delete window[cb]; s.remove(); };
    window[cb] = (data) => { cleanup(); resolve(data); };
    s.src = `${url}&callback=${cb}`;
    s.onerror = () => { cleanup(); reject(new Error('load error')); };
    document.head.appendChild(s);
  });
}

/** 지점의 용도지역명 목록 (예: ['제2종일반주거지역']). 키/도메인 오류면 null */
export async function zoneAt(lng, lat, key, domain = location.hostname) {
  const pt = encodeURIComponent(`POINT(${lng} ${lat})`);
  for (const data of DATA_LAYERS) {
    try {
      const j = await jsonp(
        `https://api.vworld.kr/req/data?service=data&request=GetFeature&data=${data}` +
          `&key=${key}&domain=${domain}&geomFilter=${pt}&size=5&format=json&crs=EPSG:4326`,
      );
      const st = j?.response?.status;
      if (st === 'ERROR') return null;
      const feats = j?.response?.result?.featureCollection?.features;
      if (feats?.length) {
        const names = [
          ...new Set(
            feats
              .map((f) => f.properties?.uname || f.properties?.UNAME || f.properties?.dgm_nm)
              .filter(Boolean),
          ),
        ];
        if (names.length) return names;
      }
    } catch {
      /* 다음 레이어 시도 */
    }
  }
  return [];
}
