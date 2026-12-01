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

export async function handleRequest(request, env, fetchImpl = fetch, opts = {}) {
  const origin = request.headers.get('Origin');
  const allow = allowedOrigin(origin);
  if (allow === false) return json({ error: 'forbidden' }, 403, null);

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(allow) });

  const url = new URL(request.url);
  const q = url.searchParams;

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
