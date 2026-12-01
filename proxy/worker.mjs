// hotel-biz 매물 분석용 프록시 Worker
// data.go.kr 키를 숨긴 채 건축물대장(건축HUB)만 중계한다.
// (토지이용계획·지오코딩은 브이월드 공개 키로 브라우저에서 JSONP 직접 호출 — 브이월드가 Cloudflare 출발 요청을 거부함)
const HUB_BASE = 'https://apis.data.go.kr/1613000/BldRgstHubService';

const BLDG_FIELDS = [
  'platPlc', 'newPlatPlc', 'bldNm', 'mainPurpsCdNm', 'etcPurps', 'totArea',
  'grndFlrCnt', 'ugrndFlrCnt', 'useAprDay', 'regstrGbCdNm', 'regstrKindCdNm',
  'hhldCnt', 'hoCnt', 'fmlyCnt', 'mgmBldrgstPk', 'dongNm', 'resViolBldYn',
];
const EXPOS_FIELDS = ['dongNm', 'hoNm', 'flrNoNm', 'area', 'mainPurpsCdNm', 'exposPubuseGbCdNm'];
const SEPTIC_FIELDS = ['modeCdNm', 'etcMode', 'capaPsper', 'capaLube']; // 처리방식, 처리대상인원(인), 용량(㎥)

function allowedOrigin(origin) {
  if (!origin) return false; // 브라우저 밖(스크립트·curl) 호출 차단 — 일일 쿼터 보호
  if (origin === 'https://yooseungbeom.github.io') return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return false;
}

function corsHeaders(origin) {
  const h = { 'Content-Type': 'application/json; charset=utf-8' };
  if (origin) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  return h;
}

const json = (obj, status, origin) =>
  new Response(JSON.stringify(obj), { status, headers: corsHeaders(origin) });

function pick(obj, fields) {
  const out = {};
  for (const f of fields) if (obj[f] !== undefined && obj[f] !== '') out[f] = obj[f];
  return out;
}

async function callHub(op, params, env, fetchImpl) {
  const qs = new URLSearchParams({ ...params, _type: 'json', numOfRows: '100', pageNo: '1' });
  const url = `${HUB_BASE}/${op}?serviceKey=${env.DATA_GO_KR_KEY}&${qs}`;
  const res = await fetchImpl(url);
  const text = await res.text();
  if (text.trimStart().startsWith('<')) {
    const code = (text.match(/<returnReasonCode>\s*(\d+)/) || [])[1];
    return { error: code === '22' ? 'quota' : 'upstream', detail: code || 'xml' };
  }
  let data;
  try { data = JSON.parse(text); } catch { return { error: 'upstream', detail: 'parse' }; }
  const header = data?.response?.header;
  if (header && header.resultCode !== '00') {
    return { error: header.resultCode === '22' ? 'quota' : 'upstream', detail: header.resultCode };
  }
  let items = data?.response?.body?.items?.item ?? [];
  if (!Array.isArray(items)) items = [items];
  return { items, total: Number(data?.response?.body?.totalCount || items.length) };
}

/**
 * 건축HUB 게이트웨이는 간헐적으로 오류나 '0건'을 돌려줌(실측: 같은 지번 6회 중 1회 0건).
 * 실제로 있는 대장을 '없음'으로 판정하지 않도록 오류·0건이면 최대 3회까지 재시도. 한도초과(quota)는 즉시 반환.
 */
async function callHubRetry(op, params, env, fetchImpl, { tries = 3, retryDelayMs = 400 } = {}) {
  let r;
  for (let i = 0; i < tries; i++) {
    r = await callHub(op, params, env, fetchImpl).catch(() => ({ error: 'upstream', detail: 'network' }));
    if (r.error === 'quota') return r;
    if (!r.error && r.items.length) return r;
    if (i < tries - 1 && retryDelayMs) await new Promise((res) => setTimeout(res, retryDelayMs * (i + 1)));
  }
  return r;
}

// ── 건축 인허가(건축HUB ArchPmsHubService) — 같은 법정동, 최근 N년, 숙박시설만 ──
const PMS_BASE = 'https://apis.data.go.kr/1613000/ArchPmsHubService';
const PERMIT_FIELDS = ['platPlc', 'bldNm', 'archGbCdNm', 'archPmsDay', 'stcnsSchedDay', 'realStcnsDay', 'useAprDay', 'totArea', 'platArea', 'jiyukCdNm', 'hoCnt'];
const PERMIT_MAX_PAGES = 20; // 100건 × 20 = 2,000건 (해운대 중동 최근 3년 ≈ 586건)
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

async function handlePermits(q, env, fetchImpl, opts, allow) {
  const sigunguCd = q.get('sigunguCd');
  const bjdongCd = q.get('bjdongCd');
  if (!sigunguCd || !bjdongCd) return json({ error: 'bad_request' }, 400, allow);
  const years = Math.min(Math.max(Number(q.get('years')) || 3, 1), 10);
  const now = opts.now || new Date();
  const fromD = new Date(now); fromD.setUTCFullYear(fromD.getUTCFullYear() - years);
  const from = ymd(fromD);
  const to = ymd(now);
  const items = [];
  let scanned = 0;
  let total = 0;
  let truncated = false;
  const retryDelayMs = opts.retryDelayMs ?? 400;
  for (let page = 1; ; page++) {
    const qs = new URLSearchParams({ sigunguCd, bjdongCd, startDate: from, endDate: to, _type: 'json', numOfRows: '100', pageNo: String(page) });
    let data;
    // 건축HUB는 간헐적으로 오류·'0건'을 돌려줌 → 첫 페이지 0건·오류는 최대 3회 시도(한도초과 22는 즉시 반환)
    for (let attempt = 1; ; attempt++) {
      let err = null;
      try {
        const res = await fetchImpl(`${PMS_BASE}/getApBasisOulnInfo?serviceKey=${env.DATA_GO_KR_KEY}&${qs}`);
        const text = await res.text();
        if (text.trimStart().startsWith('<')) {
          const code = (text.match(/<returnReasonCode>\s*(\d+)/) || [])[1];
          if (code === '22') return json({ error: 'quota', detail: code }, 502, allow);
          err = { error: 'upstream', detail: code || 'xml' };
        } else {
          data = JSON.parse(text);
        }
      } catch {
        err = { error: 'upstream', detail: 'network' };
      }
      const empty = !err && page === 1 && !Number(data?.response?.body?.totalCount || 0);
      if (!err && !empty) break;
      if (attempt >= 3) {
        if (err) return json(err, 502, allow);
        break; // 3회 모두 0건이면 실제 0건으로 봄
      }
      if (retryDelayMs) await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
    }
    const body = data?.response?.body;
    total = Number(body?.totalCount || 0);
    const rows = [].concat(body?.items?.item || []);
    scanned += rows.length;
    for (const r of rows) {
      if (!String(r.mainPurpsCdNm || '').includes('숙박')) continue;
      const o = {};
      for (const f of PERMIT_FIELDS) if (r[f] !== undefined && String(r[f]).trim() !== '') o[f] = r[f];
      items.push(o);
    }
    if (!rows.length || page * 100 >= total) break;
    if (page >= PERMIT_MAX_PAGES) { truncated = true; break; }
  }
  return json({ items, scanned: Math.max(scanned, total), total, from, to, truncated }, 200, allow);
}

// ── 상가(상권)정보 반경 조회(소상공인시장진흥공단) — 전체·숙박(I1)·음식(I2) 건수 + 숙박업소 목록 ──
const STORE_URL = 'https://apis.data.go.kr/B553077/api/open/sdsc2/storeListInRadius';

async function storeCall(params, env, fetchImpl) {
  const qs = new URLSearchParams({ ...params, type: 'json' });
  const res = await fetchImpl(`${STORE_URL}?serviceKey=${env.DATA_GO_KR_KEY}&${qs}`);
  const text = await res.text();
  if (text.trimStart().startsWith('<')) {
    const code = (text.match(/<returnReasonCode>\s*(\d+)/) || [])[1];
    throw Object.assign(new Error('upstream'), { code: code === '22' ? 'quota' : 'upstream' });
  }
  const j = JSON.parse(text);
  const rc = j?.header?.resultCode;
  if (rc === '03') return { total: 0, items: [], stdrYm: j?.header?.stdrYm || null }; // 결과 없음
  if (rc && rc !== '00') throw Object.assign(new Error('upstream'), { code: 'upstream' });
  return { total: Number(j?.body?.totalCount || 0), items: [].concat(j?.body?.items || []), stdrYm: j?.header?.stdrYm || null };
}

async function handleStores(q, env, fetchImpl, allow) {
  const cx = q.get('cx');
  const cy = q.get('cy');
  if (!cx || !cy) return json({ error: 'bad_request' }, 400, allow);
  const radius = String(Math.min(Math.max(Number(q.get('radius')) || 500, 100), 1000));
  const base = { radius, cx, cy };
  try {
    const [all, lod, food] = await Promise.all([
      storeCall({ ...base, numOfRows: '1', pageNo: '1' }, env, fetchImpl),
      storeCall({ ...base, indsLclsCd: 'I1', numOfRows: '200', pageNo: '1' }, env, fetchImpl),
      storeCall({ ...base, indsLclsCd: 'I2', numOfRows: '1', pageNo: '1' }, env, fetchImpl),
    ]);
    return json({
      radius: Number(radius),
      stdrYm: all.stdrYm || lod.stdrYm || food.stdrYm,
      total: all.total,
      lodging: lod.total,
      food: food.total,
      lodgingList: lod.items.map((s) => ({ name: s.bizesNm, kind: s.indsSclsNm, lng: Number(s.lon), lat: Number(s.lat) })),
    }, 200, allow);
  } catch (e) {
    return json({ error: e.code || 'upstream' }, 502, allow);
  }
}

export async function handleRequest(request, env, fetchImpl = fetch, opts = {}) {
  const origin = request.headers.get('Origin');
  const allow = allowedOrigin(origin);
  if (allow === false) return json({ error: 'forbidden' }, 403, null);

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(allow) });

  const url = new URL(request.url);
  const q = url.searchParams;

  if (url.pathname === '/permits') return handlePermits(q, env, fetchImpl, opts, allow);
  if (url.pathname === '/stores') return handleStores(q, env, fetchImpl, allow);

  if (url.pathname === '/bldg' || url.pathname === '/expos' || url.pathname === '/septic') {
    const params = {};
    for (const k of ['sigunguCd', 'bjdongCd', 'bun', 'ji']) {
      const v = q.get(k);
      if (!v) return json({ error: 'bad_request', missing: k }, 400, allow);
      params[k] = v;
    }
    if (url.pathname === '/bldg') {
      const r = await callHubRetry('getBrTitleInfo', params, env, fetchImpl, opts);
      if (r.error) return json(r, 502, allow);
      return json({ items: r.items.map((i) => pick(i, BLDG_FIELDS)) }, 200, allow);
    }
    if (url.pathname === '/septic') {
      const r = await callHubRetry('getBrWclfInfo', params, env, fetchImpl, opts);
      if (r.error) return json(r, 502, allow);
      return json({ items: r.items.map((i) => pick(i, SEPTIC_FIELDS)).map((i) => {
        if (String(i.etcMode || '').trim() === '') delete i.etcMode;
        return i;
      }) }, 200, allow);
    }
    // /expos — 전유공용면적(getBrExposPubuseAreaInfo). 전유부(getBrExposInfo)에는 면적이 없음(2026-12-01 실호출 확인).
    // 대단지는 한 지번 수만 행 → 동·호(dongNm '102동', hoNm '301')로 좁혀야 함.
    for (const k of ['dongNm', 'hoNm']) if (q.get(k)) params[k] = q.get(k);
    const r = await callHub('getBrExposPubuseAreaInfo', params, env, fetchImpl);
    if (r.error) return json(r, 502, allow);
    const items = r.items
      .filter((i) => String(i.exposPubuseGbCdNm || '').includes('전유'))
      .map((i) => pick(i, EXPOS_FIELDS));
    const needUnit = !params.hoNm && r.total > 100;
    return json({ items: needUnit ? [] : items, needUnit, total: r.total }, 200, allow);
  }

  return json({ error: 'not_found' }, 404, allow);
}

export default { fetch: (req, env) => handleRequest(req, env) };
