// hotel-biz 매물 분석용 프록시 Worker
// data.go.kr 키를 숨긴 채 건축물대장(건축HUB)·토지이용계획을 중계한다.
const HUB_BASE = 'https://apis.data.go.kr/1613000/BldRgstHubService';

const BLDG_FIELDS = [
  'platPlc', 'newPlatPlc', 'bldNm', 'mainPurpsCdNm', 'etcPurps', 'totArea',
  'grndFlrCnt', 'ugrndFlrCnt', 'useAprDay', 'regstrGbCdNm', 'regstrKindCdNm',
  'hhldCnt', 'hoCnt', 'fmlyCnt', 'mgmBldrgstPk', 'dongNm', 'resViolBldYn',
];
const EXPOS_FIELDS = ['dongNm', 'hoNm', 'flrNoNm', 'area', 'mainPurpsCdNm', 'exposPubuseGbCdNm'];

function allowedOrigin(origin) {
  if (!origin) return null; // Origin 없는 직접 호출(스모크 테스트)은 통과하되 ACAO 미부여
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
  return { items };
}

export async function handleRequest(request, env, fetchImpl = fetch) {
  const origin = request.headers.get('Origin');
  const allow = allowedOrigin(origin);
  if (allow === false) return json({ error: 'forbidden' }, 403, null);

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(allow) });

  const url = new URL(request.url);
  const q = url.searchParams;

  if (url.pathname === '/bldg' || url.pathname === '/expos') {
    const params = {};
    for (const k of ['sigunguCd', 'bjdongCd', 'bun', 'ji']) {
      const v = q.get(k);
      if (!v) return json({ error: 'bad_request', missing: k }, 400, allow);
      params[k] = v;
    }
    const op = url.pathname === '/bldg' ? 'getBrTitleInfo' : 'getBrExposInfo';
    const r = await callHub(op, params, env, fetchImpl);
    if (r.error) return json(r, 502, allow);
    let items = r.items;
    if (url.pathname === '/expos') {
      items = items.filter((i) => String(i.exposPubuseGbCdNm || '').includes('전유'));
      items = items.map((i) => pick(i, EXPOS_FIELDS));
    } else {
      items = items.map((i) => pick(i, BLDG_FIELDS));
    }
    return json({ items }, 200, allow);
  }

  if (url.pathname === '/landuse') {
    return json({ error: 'not_implemented' }, 501, allow); // Task 2 probe 후 구현
  }

  return json({ error: 'not_found' }, 404, allow);
}

export default { fetch: (req, env) => handleRequest(req, env) };
