import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../proxy/worker.mjs';

const ENV = { DATA_GO_KR_KEY: 'TESTKEY' };
const GH = 'https://yooseungbeom.github.io';

const hubJson = (items) =>
  new Response(
    JSON.stringify({
      response: { header: { resultCode: '00' }, body: { items: { item: items }, totalCount: items.length } },
    }),
    { status: 200 },
  );

const req = (path, origin = GH) =>
  new Request(`https://proxy.example${path}`, { headers: origin ? { Origin: origin } : {} });

test('worker: 허용 Origin이면 ACAO 헤더와 함께 응답', async () => {
  const fetchImpl = async () => hubJson([]);
  const res = await handleRequest(req('/bldg?sigunguCd=44131&bjdongCd=10100&bun=0012&ji=0003'), ENV, fetchImpl);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), GH);
});

test('worker: localhost Origin 허용', async () => {
  const fetchImpl = async () => hubJson([]);
  const res = await handleRequest(
    req('/bldg?sigunguCd=44131&bjdongCd=10100&bun=0012&ji=0003', 'http://localhost:3000'),
    ENV,
    fetchImpl,
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'http://localhost:3000');
});

test('worker: 비허용 Origin은 403', async () => {
  const res = await handleRequest(req('/bldg?sigunguCd=44131&bjdongCd=10100&bun=0012&ji=0003', 'https://evil.example'), ENV, async () => hubJson([]));
  assert.equal(res.status, 403);
});

test('worker: /bldg는 필요한 필드만 추려 반환', async () => {
  const raw = {
    rnum: 1, platPlc: '충남 천안시 ...', bldNm: '뷰호텔', mainPurpsCdNm: '숙박시설',
    totArea: 1234.56, grndFlrCnt: 7, ugrndFlrCnt: 1, useAprDay: '20050101',
    regstrGbCdNm: '일반', regstrKindCdNm: '일반건축물', hhldCnt: 0, hoCnt: 0,
    etcPurps: '모텔', secret: 'x',
  };
  const fetchImpl = async (url) => {
    assert.match(String(url), /getBrTitleInfo/);
    assert.match(String(url), /serviceKey=TESTKEY/);
    assert.match(String(url), /sigunguCd=44131/);
    return hubJson([raw]);
  };
  const res = await handleRequest(req('/bldg?sigunguCd=44131&bjdongCd=10100&bun=0012&ji=0003'), ENV, fetchImpl);
  const body = await res.json();
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].bldNm, '뷰호텔');
  assert.equal(body.items[0].mainPurpsCdNm, '숙박시설');
  assert.equal(body.items[0].secret, undefined);
  assert.equal(body.items[0].rnum, undefined);
});

test('worker: 업스트림 한도초과(returnReasonCode 22)는 502 quota', async () => {
  const xml = '<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>22</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>';
  const fetchImpl = async () => new Response(xml, { status: 200 });
  const res = await handleRequest(req('/bldg?sigunguCd=44131&bjdongCd=10100&bun=0012&ji=0003'), ENV, fetchImpl);
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error, 'quota');
});

test('worker: /septic은 오수정화시설(getBrWclfInfo) 처리방식·용량만', async () => {
  let called = '';
  const fetchImpl = async (url) => {
    called = String(url);
    return hubJson([{ modeCdNm: '접촉폭기방법', capaPsper: 120, capaLube: 0, etcMode: ' ', bldNm: 'x', secret: 1 }]);
  };
  const res = await handleRequest(req('/septic?sigunguCd=11140&bjdongCd=10300&bun=0031&ji=0000'), ENV, fetchImpl);
  const body = await res.json();
  assert.match(called, /getBrWclfInfo/);
  assert.deepEqual(body.items, [{ modeCdNm: '접촉폭기방법', capaPsper: 120, capaLube: 0 }]);
});

test('worker: /bldg 업스트림이 일시적으로 빈 결과·오류를 주면 재시도', async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    if (n === 1) return new Response('<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>99</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>');
    if (n === 2) return hubJson([]);
    return hubJson([{ mainPurpsCdNm: '숙박시설', totArea: 628.97 }]);
  };
  const res = await handleRequest(req('/bldg?sigunguCd=47170&bjdongCd=32021&bun=0334&ji=0005'), ENV, fetchImpl, { retryDelayMs: 0 });
  const body = await res.json();
  assert.equal(n, 3);
  assert.equal(body.items[0].totArea, 628.97);
});

test('worker: 재시도 후에도 0건이면 0건 그대로(무한 재시도 없음)', async () => {
  let n = 0;
  const res = await handleRequest(req('/bldg?sigunguCd=1&bjdongCd=1&bun=1&ji=1'), ENV, async () => { n++; return hubJson([]); }, { retryDelayMs: 0 });
  assert.equal(n, 3);
  assert.deepEqual((await res.json()).items, []);
});

test('worker: 한도초과(22)는 재시도하지 않고 바로 quota', async () => {
  let n = 0;
  const xml = '<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>22</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>';
  const res = await handleRequest(req('/bldg?sigunguCd=1&bjdongCd=1&bun=1&ji=1'), ENV, async () => { n++; return new Response(xml); }, { retryDelayMs: 0 });
  assert.equal(n, 1);
  assert.equal((await res.json()).error, 'quota');
});

test('worker: Origin 헤더 없는 요청(스크립트·curl)은 403', async () => {
  const res = await handleRequest(req('/bldg?sigunguCd=44131&bjdongCd=10100&bun=0012&ji=0003', null), ENV, async () => hubJson([]));
  assert.equal(res.status, 403);
});

test('worker: 필수 파라미터 누락은 400', async () => {
  const res = await handleRequest(req('/bldg?bjdongCd=10100'), ENV, async () => hubJson([]));
  assert.equal(res.status, 400);
});

test('worker: /expos는 전유공용면적 API에서 전유 레코드만, 동·호 파라미터 전달', async () => {
  const items = [
    { dongNm: '102동', hoNm: '301', area: 59.96, mainPurpsCdNm: '아파트', exposPubuseGbCdNm: '전유' },
    { dongNm: '102동', hoNm: '301', area: 0.6, mainPurpsCdNm: '부대시설', exposPubuseGbCdNm: '공용' },
  ];
  let called = '';
  const fetchImpl = async (url) => { called = String(url); return hubJson(items); };
  const res = await handleRequest(req(`/expos?sigunguCd=11710&bjdongCd=10100&bun=0019&ji=0000&dongNm=${encodeURIComponent('102동')}&hoNm=301`), ENV, fetchImpl);
  const body = await res.json();
  assert.match(called, /getBrExposPubuseAreaInfo/);
  assert.match(called, /hoNm=301/);
  assert.match(called, /dongNm=102%EB%8F%99/);
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].area, 59.96);
});

test('worker: /expos 동·호 없이 대단지면 needUnit', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    response: { header: { resultCode: '00' }, body: { items: { item: [] }, totalCount: 39746 } },
  }));
  const res = await handleRequest(req('/expos?sigunguCd=11710&bjdongCd=10100&bun=0019&ji=0000'), ENV, fetchImpl);
  const body = await res.json();
  assert.equal(body.needUnit, true);
  assert.equal(body.total, 39746);
});

test('worker: OPTIONS 프리플라이트는 204 + 허용 헤더', async () => {
  const res = await handleRequest(
    new Request('https://proxy.example/bldg', { method: 'OPTIONS', headers: { Origin: GH } }),
    ENV,
    async () => hubJson([]),
  );
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), GH);
});

// ── /permits: 같은 법정동의 최근 N년 건축 인허가 중 숙박시설만 ──
test('worker: /permits는 건축인허가(getApBasisOulnInfo)를 기간 필터로 페이지 순회해 숙박시설만', async () => {
  const urls = [];
  const page = (items, total) => new Response(JSON.stringify({ response: { header: { resultCode: '00' }, body: { items: { item: items }, totalCount: total } } }));
  const fetchImpl = async (url) => {
    urls.push(String(url));
    const p = Number(String(url).match(/pageNo=(\d+)/)[1]);
    if (p === 1) return page([
      { platPlc: 'A동 1번지', mainPurpsCdNm: '숙박시설', archGbCdNm: '신축', archPmsDay: '20250301', realStcnsDay: '20250601', useAprDay: ' ', totArea: 1200, secret: 1 },
      { platPlc: 'A동 2번지', mainPurpsCdNm: '단독주택', archGbCdNm: '신축', archPmsDay: '20250101' },
    ], 150);
    return page([{ platPlc: 'A동 3번지', mainPurpsCdNm: '숙박시설', archGbCdNm: '용도변경', archPmsDay: '20240505', useAprDay: '20240901', totArea: 500 }], 150);
  };
  const res = await handleRequest(req('/permits?sigunguCd=26350&bjdongCd=10500'), ENV, fetchImpl, { now: new Date('2026-12-01T00:00:00Z') });
  const body = await res.json();
  assert.equal(urls.length, 2);
  assert.match(urls[0], /ArchPmsHubService\/getApBasisOulnInfo/);
  assert.match(urls[0], /startDate=20231201/);
  assert.match(urls[0], /endDate=20261201/);
  assert.equal(body.scanned, 150);
  assert.deepEqual(body.items.map((i) => i.platPlc), ['A동 1번지', 'A동 3번지']);
  assert.equal(body.items[0].secret, undefined);
  assert.equal(body.items[0].useAprDay, undefined); // 공백 값은 제거
  assert.equal(body.from, '20231201');
});

test('worker: /permits 최대 페이지 상한(20) — 초대형 동에서 무한 호출 방지', async () => {
  let n = 0;
  const fetchImpl = async () => { n++; return new Response(JSON.stringify({ response: { header: { resultCode: '00' }, body: { items: { item: [{ mainPurpsCdNm: '업무시설' }] }, totalCount: 99999 } } })); };
  const body = await (await handleRequest(req('/permits?sigunguCd=1&bjdongCd=1'), ENV, fetchImpl, { now: new Date('2026-12-01') })).json();
  assert.equal(n, 20);
  assert.equal(body.truncated, true);
});

// ── /stores: 반경 상가 수(전체·숙박·음식) + 숙박업소 목록 ──
test('worker: /stores는 상가정보 반경 조회로 전체·숙박(I1)·음식(I2) 건수와 숙박 목록', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    const u = String(url); urls.push(u);
    const cd = (u.match(/indsLclsCd=(\w+)/) || [])[1];
    const total = cd === 'I1' ? 2 : cd === 'I2' ? 284 : 1041;
    const items = cd === 'I1' ? [
      { bizesNm: '칼라모텔', indsSclsNm: '여관/모텔', lon: 127.15, lat: 36.80, flrNo: '', secret: 1 },
      { bizesNm: '목화장여관', indsSclsNm: '여관/모텔', lon: 127.151, lat: 36.801 },
    ] : [];
    return new Response(JSON.stringify({ header: { resultCode: '00', stdrYm: '202609' }, body: { totalCount: total, items } }));
  };
  const body = await (await handleRequest(req('/stores?cx=127.1513&cy=36.8018'), ENV, fetchImpl)).json();
  assert.ok(urls.every((u) => u.includes('storeListInRadius') && u.includes('radius=500')));
  assert.deepEqual([body.total, body.lodging, body.food, body.stdrYm, body.radius], [1041, 2, 284, '202609', 500]);
  assert.deepEqual(body.lodgingList[0], { name: '칼라모텔', kind: '여관/모텔', lng: 127.15, lat: 36.8 });
});

test('worker: /stores 결과 없음(resultCode 03)은 0건', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ header: { resultCode: '03', resultMsg: 'NODATA_ERROR' } }));
  const body = await (await handleRequest(req('/stores?cx=127&cy=36&radius=300'), ENV, fetchImpl)).json();
  assert.deepEqual([body.total, body.lodging, body.food, body.radius], [0, 0, 0, 300]);
});

test('worker: /stores 반경은 최대 1000m, 좌표 누락은 400', async () => {
  let u = '';
  await handleRequest(req('/stores?cx=127&cy=36&radius=5000'), ENV, async (url) => { u = String(url); return new Response('{"header":{"resultCode":"03"}}'); });
  assert.match(u, /radius=1000/);
  assert.equal((await handleRequest(req('/stores?cx=127'), ENV, async () => null)).status, 400);
});

test('worker: /permits 첫 페이지가 일시적으로 0건이면 재시도(건축HUB 간헐 0건)', async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    const total = n === 1 ? 0 : 1;
    const items = n === 1 ? [] : [{ platPlc: 'X 1번지', mainPurpsCdNm: '숙박시설', archGbCdNm: '신축', archPmsDay: '20250101' }];
    return new Response(JSON.stringify({ response: { header: { resultCode: '00' }, body: { items: { item: items }, totalCount: total } } }));
  };
  const body = await (await handleRequest(req('/permits?sigunguCd=26350&bjdongCd=10600'), ENV, fetchImpl, { now: new Date('2026-12-01'), retryDelayMs: 0 })).json();
  assert.equal(n, 2);
  assert.equal(body.items.length, 1);
});
