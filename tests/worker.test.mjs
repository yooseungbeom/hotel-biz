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

test('worker: 필수 파라미터 누락은 400', async () => {
  const res = await handleRequest(req('/bldg?bjdongCd=10100'), ENV, async () => hubJson([]));
  assert.equal(res.status, 400);
});

test('worker: /expos는 전유 레코드만 반환', async () => {
  const items = [
    { dongNm: '101동', hoNm: '202호', area: 84.9, mainPurpsCdNm: '아파트', exposPubuseGbCdNm: '전유' },
    { dongNm: '101동', hoNm: '계단', area: 10, mainPurpsCdNm: '계단실', exposPubuseGbCdNm: '공용' },
  ];
  const fetchImpl = async (url) => {
    assert.match(String(url), /getBrExposInfo/);
    return hubJson(items);
  };
  const res = await handleRequest(req('/expos?sigunguCd=44131&bjdongCd=10100&bun=0012&ji=0003'), ENV, fetchImpl);
  const body = await res.json();
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].hoNm, '202호');
});

test('worker: /landuse는 브이월드 응답을 {name,code,rel}로 추림', async () => {
  const vw = {
    landUses: {
      field: [
        { prposAreaDstrcCodeNm: '제2종일반주거지역', prposAreaDstrcCode: 'UQA122', cnflcAtNm: '포함', manageNo: 'x' },
        { prposAreaDstrcCodeNm: '상대보호구역', prposAreaDstrcCode: 'UE', cnflcAtNm: '포함' },
      ],
    },
  };
  const fetchImpl = async (url) => {
    assert.match(String(url), /getLandUseAttr/);
    assert.match(String(url), /pnu=4413110100100120003/);
    return new Response(JSON.stringify(vw), { status: 200 });
  };
  const res = await handleRequest(req('/landuse?pnu=4413110100100120003'), ENV, fetchImpl);
  const body = await res.json();
  assert.equal(body.items.length, 2);
  assert.deepEqual(body.items[0], { name: '제2종일반주거지역', code: 'UQA122', rel: '포함' });
});

test('worker: /landuse pnu 누락은 400', async () => {
  const res = await handleRequest(req('/landuse'), ENV, async () => new Response('{}'));
  assert.equal(res.status, 400);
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
