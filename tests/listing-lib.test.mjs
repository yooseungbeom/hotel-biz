import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  geocode, fetchBldg, pickBldgRecord, toPermitBldg, nearestSchoolM,
  tradesNear, isEupMyeon, zonesFrom, fetchLanduse, eupMyeonFromText, normalizeUnit, fetchExpos, onbidNear, onbidAddress, onbidBidLabel, fairPriceRange, summarizeLand, fetchLandInfo, fetchSeptic, sidoKey,
} from '../web/js/listing-lib.mjs';

const geoResp = (over = {}) => ({
  response: {
    status: 'OK',
    refined: {
      text: '충청남도 천안시 동남구 신부동 12-3',
      structure: { level1: '충청남도', level2: '천안시 동남구', level4L: '신부동', level4LC: '4413110300', level5: '12-3', detail: '', ...over.structure },
    },
    result: { point: { x: '127.152', y: '36.819' } },
  },
});

test('geocode: 지번 좌표·법정동코드 분해·PNU 조립', async () => {
  const g = await geocode('천안시 동남구 신부동 12-3', 'KEY', async () => geoResp());
  assert.equal(g.lat, 36.819);
  assert.equal(g.lng, 127.152);
  assert.equal(g.sigunguCd, '44131');
  assert.equal(g.bjdongCd, '10300');
  assert.equal(g.bun, '0012');
  assert.equal(g.ji, '0003');
  assert.equal(g.pnu, '4413110300100120003');
});

test('geocode: 산 지번은 필지구분 2', async () => {
  const g = await geocode('x', 'KEY', async () => geoResp({ structure: { level5: '산 24-1' } }));
  assert.equal(g.pnu, '4413110300200240001');
  assert.equal(g.bun, '0024');
});

test('geocode: NOT_FOUND면 null(수동입력 폴백 신호)', async () => {
  const g = await geocode('없는주소', 'KEY', async () => ({ response: { status: 'NOT_FOUND' } }));
  assert.equal(g, null);
});

test('geocode: PARCEL 실패 시 ROAD로 재시도', async () => {
  const types = [];
  const g = await geocode('세종대로 110', 'KEY', async (url) => {
    const t = url.match(/type=(\w+)/)[1];
    types.push(t);
    return t === 'ROAD' ? geoResp() : { response: { status: 'NOT_FOUND' } };
  });
  assert.deepEqual(types, ['PARCEL', 'ROAD']);
  assert.equal(g.sigunguCd, '44131');
});

test('geocode: 지번 입력(도로명 없음)을 도로명 검색이 엉뚱한 건물로 맞추면 버린다', async () => {
  // 실측: '강릉시 강문동 286'(없는 지번) → ROAD가 '해안로 286 (강문동)'으로 퍼지 매칭
  const types = [];
  const g = await geocode('강릉시 강문동 286', 'KEY', async (url) => {
    if (url.includes('request=search')) return { response: { status: 'NOT_FOUND' } };
    const t = (url.match(/type=(\w+)/) || [])[1];
    types.push(t);
    if (t === 'PARCEL') return { response: { status: 'NOT_FOUND' } };
    return { response: { status: 'OK',
      refined: { text: '강원특별자치도 강릉시 해안로 286 (강문동)', structure: { level1: '강원특별자치도', level2: '강릉시', level4LC: '', level5: '286' } },
      result: { point: { x: '128.91', y: '37.79' } } } };
  });
  assert.equal(g, null);
  assert.deepEqual(types, ['PARCEL']);
});

test('geocode: 도로명 결과(법정동코드 없음)는 좌표로 역지오코딩해 지번·법정동코드 확보', async () => {
  const calls = [];
  const g = await geocode('충청남도 천안시 동남구 큰시장길 42', 'KEY', async (url) => {
    calls.push(url);
    if (url.includes('request=getAddress')) {
      return { response: { status: 'OK', result: [{ type: 'parcel', text: '충청남도 천안시 동남구 영성동 92-11',
        structure: { level1: '충청남도', level2: '천안시 동남구', level4L: '영성동', level4LC: '4413110500', level5: '92-11' } }] } };
    }
    if (url.includes('type=PARCEL')) return { response: { status: 'NOT_FOUND' } };
    return { response: { status: 'OK',
      refined: { text: '충청남도 천안시 동남구 큰시장길 42 (영성동)', structure: { level1: '충청남도', level2: '천안시 동남구', level4L: '큰시장길', level4LC: '', level5: '42' } },
      result: { point: { x: '127.1513', y: '36.8018' } } } };
  });
  assert.ok(calls.some((u) => u.includes('request=getAddress') && u.includes('point=127.1513,36.8018')));
  assert.equal(g.lat, 36.8018);
  assert.equal(g.sigunguCd, '44131');
  assert.equal(g.bjdongCd, '10500');
  assert.equal(g.bun, '0092');
  assert.equal(g.ji, '0011');
  assert.equal(g.pnu, '4413110500100920011');
  assert.equal(g.road, '충청남도 천안시 동남구 큰시장길 42 (영성동)');
  assert.equal(g.text, '충청남도 천안시 동남구 영성동 92-11');
});

// 2026 행정구역 개편(인천 중구 영종 → 영종구 등) 대응 + 다른 시도 오매칭 차단
const okParcel = (text, lc, l5, l1 = '인천광역시') => ({ response: { status: 'OK',
  refined: { text, structure: { level1: l1, level2: text.split(' ')[1], level4LC: lc, level5: l5 } },
  result: { point: { x: '126.4', y: '37.49' } } } });

test('geocode: 입력 시도와 다른 시도로 매칭되면 버린다(대구 오매칭 방지)', async () => {
  const g = await geocode('인천광역시 중구 중산동 1886-18', 'KEY', async (url) => {
    if (url.includes('request=search')) return { response: { status: 'NOT_FOUND' } };
    return okParcel('대구광역시 남구 대명동 1886-18', '2720010200', '1886-18', '대구광역시');
  });
  assert.equal(g, null);
});

test('geocode: 옛 시군구로 못 찾으면 시군구 빼고 검색해 개편된 새 주소로 조회', async () => {
  const seen = [];
  const g = await geocode('인천광역시 중구 중산동 1886-18', 'KEY', async (url) => {
    seen.push(url);
    const q = decodeURIComponent((url.match(/(?:address|query)=([^&]+)/) || [])[1] || '');
    if (url.includes('request=search')) {
      return q === '인천광역시 중산동 1886-18'
        ? { response: { status: 'OK', result: { items: [{ address: { parcel: '인천광역시 영종구 중산동 1886-18', road: '인천광역시 영종구 자연대로 32' } }] } } }
        : { response: { status: 'NOT_FOUND' } };
    }
    if (q === '인천광역시 영종구 중산동 1886-18' && url.includes('type=PARCEL')) return okParcel('인천광역시 영종구 중산동 1886-18', '2812010500', '1886-18');
    return { response: { status: 'NOT_FOUND' } };
  });
  assert.ok(g, 'should resolve');
  assert.equal(g.text, '인천광역시 영종구 중산동 1886-18');
  assert.equal(g.renamedFrom, '인천광역시 중구 중산동 1886-18');
  assert.equal(g.bun, '1886');
  assert.equal(g.ji, '0018');
});

test('geocode: 검색 결과 중 다른 시도 항목은 고르지 않음', async () => {
  const g = await geocode('인천광역시 중구 중산동 1886-18', 'KEY', async (url) => {
    if (url.includes('request=search')) {
      return { response: { status: 'OK', result: { items: [{ address: { parcel: '대구광역시 남구 대명동 1886-18' } }] } } };
    }
    return { response: { status: 'NOT_FOUND' } };
  });
  assert.equal(g, null);
});

test('sidoKey: 시도 표기 정규화(통합 광주·전남 포함)', () => {
  assert.equal(sidoKey('인천광역시'), '인천');
  assert.equal(sidoKey('인천'), '인천');
  assert.equal(sidoKey('충청남도'), '충남');
  assert.equal(sidoKey('광주광역시'), '전남광주');
  assert.equal(sidoKey('전라남도'), '전남광주');
  assert.equal(sidoKey('전남광주통합특별시'), '전남광주');
  assert.equal(sidoKey('강원특별자치도'), '강원');
});

test('geocode: JSONP 타임아웃이면 null', async () => {
  const g = await geocode('x', 'KEY', async () => { throw new Error('timeout'); });
  assert.equal(g, null);
});

test('fetchBldg: 다동이면 needPick, toPermitBldg 매핑', async () => {
  const items = [
    { bldNm: 'A동', mainPurpsCdNm: '숙박시설', totArea: 1000, grndFlrCnt: 5, ugrndFlrCnt: 1, regstrKindCdNm: '일반건축물', resViolBldYn: '' },
    { bldNm: 'B동', mainPurpsCdNm: '제2종근린생활시설', totArea: 300, grndFlrCnt: 2, regstrKindCdNm: '일반건축물' },
  ];
  const r = await fetchBldg({ sigunguCd: '44131', bjdongCd: '10300', bun: '0012', ji: '0003' }, async () =>
    new Response(JSON.stringify({ items })));
  assert.equal(r.needPick, true);
  const rec = pickBldgRecord(r.records, 0);
  const b = toPermitBldg(rec);
  assert.equal(b.mainUse, '숙박시설');
  assert.equal(b.totArea, 1000);
  assert.equal(b.floors, 5);
  assert.equal(b.violation, false);
  assert.equal(b.isCollective, false);
});

test('toPermitBldg: 집합건축물·위반 표기', () => {
  const b = toPermitBldg({ mainPurpsCdNm: '공동주택(아파트)', totArea: 15000, grndFlrCnt: 15, regstrKindCdNm: '집합건축물', resViolBldYn: 'Y' });
  assert.equal(b.isCollective, true);
  assert.equal(b.violation, true);
});

test('nearestSchoolM: 최근접 학교 거리(m)', () => {
  const schools = [
    { name: 'A초', lat: 36.819, lng: 127.152 },
    { name: 'B중', lat: 36.9, lng: 127.3 },
  ];
  const d = nearestSchoolM(36.82, 127.152, schools);
  assert.ok(d > 100 && d < 130, `got ${d}`); // 위도 0.001도 ≈ 111m
});

test('nearestSchoolM: 학교 데이터 없으면 null', () => {
  assert.equal(nearestSchoolM(36.8, 127.1, []), null);
  assert.equal(nearestSchoolM(36.8, 127.1, null), null);
});

test('geocode: 시도·시군구 이름도 반환(level1/level2)', async () => {
  const g = await geocode('x', 'KEY', async () => geoResp());
  assert.equal(g.sido, '충청남도');
  assert.equal(g.sgg, '천안시 동남구');
});

test('tradesNear: 시군구 코드로 매칭(세종처럼 이름 파싱이 안 되는 곳도)', () => {
  const items = [
    { sggCd: '36110', sgg: '세종특별자치시', ym: '2026-10', unitPrice: 50 },
    { sggCd: '44131', sgg: '천안시 동남구', ym: '2026-10', unitPrice: 999 },
  ];
  const r = tradesNear(items, '36110');
  assert.equal(r.list.length, 1);
  assert.equal(r.list[0].sgg, '세종특별자치시');
});

test('onbidNear: 같은 이름의 구라도 다른 시도는 제외', () => {
  const items = [
    { sido: '서울특별시', sgg: '중구', name: 'A' },
    { sido: '부산광역시', sgg: '중구', name: 'B' },
    { sido: '충청남도', sgg: '천안시', name: 'C' },
  ];
  assert.deepEqual(onbidNear(items, '서울특별시', '중구').map((o) => o.name), ['A']);
  assert.deepEqual(onbidNear(items, '충청남도', '천안시 동남구').map((o) => o.name), ['C']); // 공매는 시 단위로 오기도 함
});

test('tradesNear: 같은 시군구 최근 N건 + ㎡당가 중앙값', () => {
  const items = [
    { sggCd: '44131', ym: '2026-10', unitPrice: 100 },
    { sggCd: '44131', ym: '2026-09', unitPrice: 300 },
    { sggCd: '44131', ym: '2026-08', unitPrice: 200 },
    { sggCd: '44200', ym: '2026-10', unitPrice: 999 },
    { sggCd: '44131', ym: '2026-07', unitPrice: null },
  ];
  const r = tradesNear(items, '44131', 2);
  assert.equal(r.list.length, 2);
  assert.equal(r.list[0].ym, '2026-10');
  assert.equal(r.medianUnitPrice, 200); // null 제외한 [100,300,200] 중앙값
});

test('fetchSeptic: Worker /septic 결과를 요약', async () => {
  let called = '';
  const r = await fetchSeptic({ sigunguCd: '11140', bjdongCd: '10300', bun: '0031', ji: '0000' },
    async (url) => { called = url; return new Response(JSON.stringify({ items: [{ modeCdNm: '접촉폭기방법', capaPsper: 120 }] })); });
  assert.match(called, /\/septic\?/);
  assert.equal(r.state, 'has');
  assert.equal(r.label, '접촉폭기방법');
  assert.equal(r.capaPsper, 120);
  assert.ok(r.text.includes('접촉폭기방법'));
  assert.ok(r.text.includes('120인'));
});

test('fetchSeptic: 하수종말처리장 연결이면 정화조 불필요로 안내, 빈 레코드 무시', async () => {
  const r = await fetchSeptic({ sigunguCd: '44131', bjdongCd: '10500', bun: '0092', ji: '0011' },
    async () => new Response(JSON.stringify({ items: [
      { modeCdNm: '하수종말처리장연결', etcMode: '하수종말처리장연결', capaPsper: 0, capaLube: 0 },
      { modeCdNm: ' ', capaPsper: 0, capaLube: 0 },
    ] })));
  assert.equal(r.state, 'sewer');
  assert.equal(r.label, '하수종말처리장연결');
  assert.ok(r.text.includes('공공하수도'));
  assert.ok(!r.text.includes('처리용량 충족'));
});

test('fetchSeptic: 기록 없으면 단정하지 않는 안내', async () => {
  const r = await fetchSeptic({ sigunguCd: '1', bjdongCd: '1', bun: '1', ji: '1' },
    async () => new Response(JSON.stringify({ items: [] })));
  assert.equal(r.state, 'none');
  assert.ok(r.text.includes('하수처리구역'));
});

test('fetchSeptic: 조회 실패면 error', async () => {
  const r = await fetchSeptic({ sigunguCd: '1', bjdongCd: '1', bun: '1', ji: '1' }, async () => new Response('x', { status: 502 }));
  assert.equal(r.state, 'error');
});

test('fairPriceRange: 연면적 × 주변 실거래 ㎡당가 사분위(25·50·75%)', () => {
  const list = [100, 200, 300, 400, 500].map((u) => ({ unitPrice: u }));
  const r = fairPriceRange(list, 1000);
  assert.equal(r.n, 5);
  assert.equal(r.mid, 300 * 1000);
  assert.equal(r.low, 200 * 1000);
  assert.equal(r.high, 400 * 1000);
});

test('fairPriceRange: 근거로 쓴 거래 기간(가장 이른·늦은 계약월)을 함께 반환', () => {
  const list = [['2025-03', 100], ['2026-10', 200], ['2025-11', 300]].map(([ym, u]) => ({ ym, unitPrice: u }));
  const r = fairPriceRange(list, 10);
  assert.equal(r.from, '2025-03');
  assert.equal(r.to, '2026-10');
});

test('fairPriceRange: 거래 3건 미만·면적 없음이면 null', () => {
  assert.equal(fairPriceRange([{ unitPrice: 100 }, { unitPrice: 200 }], 1000), null);
  assert.equal(fairPriceRange([100, 200, 300].map((u) => ({ unitPrice: u })), null), null);
});

test('fairPriceRange: ㎡당가 없는 거래 제외', () => {
  const r = fairPriceRange([{ unitPrice: null }, ...[100, 200, 300].map((u) => ({ unitPrice: u }))], 10);
  assert.equal(r.n, 3);
});

test('onbidAddress: 공매 물건명에서 지번 주소까지만', () => {
  assert.equal(onbidAddress('경기도 시흥시 월곶동 1005-19 숙박시설'), '경기도 시흥시 월곶동 1005-19');
  assert.equal(onbidAddress('강원특별자치도 평창군 봉평면 면온리 922 더화이트호텔 제5층 제502B호 숙박시설'), '강원특별자치도 평창군 봉평면 면온리 922');
  assert.equal(onbidAddress('경상남도 진주시 상대동 192-6 제4층 제401호 숙박시설'), '경상남도 진주시 상대동 192-6');
  assert.equal(onbidAddress('강원특별자치도 양양군 서면 오색리 산 12-3 펜션'), '강원특별자치도 양양군 서면 오색리 산 12-3');
});

test('onbidAddress: 지번이 없으면 null', () => {
  assert.equal(onbidAddress('숙박시설 일괄매각'), null);
  assert.equal(onbidAddress(''), null);
});

test('normalizeUnit: 동은 "동" 붙이고 호는 "호" 뗌', () => {
  assert.deepEqual(normalizeUnit('102', '301호'), { dongNm: '102동', hoNm: '301' });
  assert.deepEqual(normalizeUnit('102동', ' 301 '), { dongNm: '102동', hoNm: '301' });
  assert.deepEqual(normalizeUnit('', '201'), { dongNm: '', hoNm: '201' });
  assert.deepEqual(normalizeUnit('A', 'B101'), { dongNm: 'A동', hoNm: 'B101' });
});

test('fetchExpos: 동·호를 쿼리로 넘기고 needUnit을 전달', async () => {
  let called = '';
  const r = await fetchExpos({ sigunguCd: '11710', bjdongCd: '10100', bun: '0019', ji: '0000' }, { dongNm: '102동', hoNm: '301' },
    async (url) => { called = url; return new Response(JSON.stringify({ items: [{ hoNm: '301', area: 59.96 }], needUnit: false })); });
  assert.match(called, /dongNm=102%EB%8F%99/);
  assert.match(called, /hoNm=301/);
  assert.equal(r.items[0].area, 59.96);
  assert.equal(r.needUnit, false);
});

test('fetchExpos: 실패하면 빈 결과', async () => {
  const r = await fetchExpos({ sigunguCd: '1', bjdongCd: '1', bun: '1', ji: '1' }, null, async () => new Response('x', { status: 502 }));
  assert.deepEqual(r, { items: [], needUnit: false, error: true });
});

test('eupMyeonFromText: 읍면이면 true, 동이면 false, 모르면 null', () => {
  assert.equal(eupMyeonFromText('양양군 서면 오색리 1'), true);
  assert.equal(eupMyeonFromText('천안시 동남구 신부동 462-1'), false);
  assert.equal(eupMyeonFromText('세종대로 110'), null);
  assert.equal(eupMyeonFromText(''), null);
});

test('isEupMyeon: 읍·면 판별', () => {
  assert.equal(isEupMyeon('충남 천안시 동남구 성남면 용원리 672'), true);
  assert.equal(isEupMyeon('충남 천안시 동남구 신부동 12-3'), false);
  assert.equal(isEupMyeon('강원 양양군 서면 오색리 1'), true);
});

test('fetchLanduse: 브이월드 JSONP 응답을 {name,code,rel}로 변환', async () => {
  let calledUrl = '';
  const jsonpImpl = async (url) => {
    calledUrl = url;
    return { landUses: { field: [
      { prposAreaDstrcCodeNm: '일반상업지역', prposAreaDstrcCode: 'UQA220', cnflcAtNm: '포함' },
    ] } };
  };
  const items = await fetchLanduse('4413110300104620001', 'KEY', jsonpImpl);
  assert.match(calledUrl, /ned\/data\/getLandUseAttr/);
  assert.match(calledUrl, /pnu=4413110300104620001/);
  assert.deepEqual(items, [{ name: '일반상업지역', code: 'UQA220', rel: '포함' }]);
});

test('fetchLanduse: 실패하면 null', async () => {
  const items = await fetchLanduse('x', 'KEY', async () => { throw new Error('timeout'); });
  assert.equal(items, null);
});

test('zonesFrom: 토지이용계획에서 국계법 용도지역만 추출', () => {
  const landuses = [
    { name: '도시지역', rel: '포함' },
    { name: '제2종일반주거지역', rel: '포함' },
    { name: '상대보호구역', rel: '포함' },
    { name: '가축사육제한구역', rel: '저촉' },
    { name: '일반상업지역', rel: '접함' }, // 접함은 제외
  ];
  assert.deepEqual(zonesFrom(landuses), ['제2종일반주거지역']);
});

test('onbidAddress: 물건명 읍면동 오타는 수집 데이터의 읍면동(emd)으로 교정', () => {
  // 실측: 온비드 물건명 '봉편면'(오타), emd 필드 '봉평면'
  assert.equal(onbidAddress('강원특별자치도 평창군 봉편면 면온리 922 더화이트호텔 제5층', '봉평면'), '강원특별자치도 평창군 봉평면 면온리 922');
  // 구가 있는 시(수원시 팔달구)는 손대지 않음
  assert.equal(onbidAddress('경기도 수원시 팔달구 인계동 1-2 숙박시설', '인계동'), '경기도 수원시 팔달구 인계동 1-2');
  assert.equal(onbidAddress('경상남도 진주시 상대동 192-6 제4층', '상대동'), '경상남도 진주시 상대동 192-6');
});

test('onbidBidLabel: 입찰 기간이 지난 물건은 마지막 입찰(종료)로 표기', () => {
  const now = new Date('2026-12-01T12:00:00+09:00');
  assert.equal(onbidBidLabel({ bidBegin: '2025-11-28 10:00', bidEnd: '2025-11-28 17:00' }, now), '마지막 입찰 2025-11-28 10:00 ~ 2025-11-28 17:00 (종료)');
  assert.equal(onbidBidLabel({ bidBegin: '2026-12-03 10:00', bidEnd: '2026-12-05 17:00' }, now), '입찰 2026-12-03 10:00 ~ 2026-12-05 17:00');
  assert.equal(onbidBidLabel({}, now), '입찰 ? ~ ?');
});

// ── 토지 특성·개별공시지가 (브이월드 ned getLandCharacteristics / getIndvdLandPriceAttr) ──
const LC = [
  { stdrYear: '2026', stdrMt: '01', lastUpdtDt: '2026-05-12', lndpclAr: '731', lndcgrCodeNm: '대', roadSideCodeNm: '소로한면',
    ladUseSittnNm: '상업용', tpgrphHgCodeNm: '평지', tpgrphFrmCodeNm: '가로장방', prposArea1Nm: '일반상업지역', pblntfPclnd: '1144000' },
  { stdrYear: '2026', stdrMt: '01', lastUpdtDt: '2026-11-13', lndpclAr: '731', lndcgrCodeNm: '대', roadSideCodeNm: '소로한면',
    ladUseSittnNm: '상업용', tpgrphHgCodeNm: '평지', tpgrphFrmCodeNm: '가로장방', prposArea1Nm: '일반상업지역', pblntfPclnd: '1144000' },
];
const PRICES = [
  { stdrYear: '2021', stdrMt: '01', pblntfPclnd: '1000000', lastUpdtDt: '2021-05-01' },
  { stdrYear: '2025', stdrMt: '01', pblntfPclnd: '1137000', lastUpdtDt: '2025-06-18' },
  { stdrYear: '2025', stdrMt: '01', pblntfPclnd: '1137000', lastUpdtDt: '2026-02-05' },
  { stdrYear: '2026', stdrMt: '01', pblntfPclnd: '1144000', lastUpdtDt: '2026-05-21' },
];

test('summarizeLand: 최신 공시지가·면적·총액·변동률·토지 특성', () => {
  const s = summarizeLand(LC, PRICES);
  assert.equal(s.year, 2026);
  assert.equal(s.price, 1144000);
  assert.equal(s.area, 731);
  assert.equal(s.total, 1144000 * 731);
  assert.equal(s.jimok, '대');
  assert.equal(s.road, '소로한면');
  assert.equal(s.use, '상업용');
  assert.equal(s.terrain, '평지 · 가로장방');
  assert.equal(s.yoy.pct, 0.6); // (1144000/1137000-1)*100 = 0.62 → 소수 1자리
  assert.deepEqual(s.longer, { year: 2021, pct: 14.4 });
  assert.deepEqual(s.history.map((h) => h.year), [2021, 2025, 2026]);
});

test('summarizeLand: 공시지가 이력만 있어도(토지특성 없음) 가격은 표시, 면적·총액은 null', () => {
  const s = summarizeLand([], PRICES);
  assert.equal(s.price, 1144000);
  assert.equal(s.area, null);
  assert.equal(s.total, null);
});

test('summarizeLand: 둘 다 없으면 null', () => {
  assert.equal(summarizeLand([], []), null);
  assert.equal(summarizeLand(null, null), null);
});

test('fetchLandInfo: 토지특성은 올해→작년 순으로, 이력은 한 번에 조회', async () => {
  const urls = [];
  const s = await fetchLandInfo('4413110500100920011', 'KEY', async (url) => {
    urls.push(url);
    if (url.includes('getLandCharacteristics')) {
      return url.includes('stdrYear=2026') ? { landCharacteristicss: { totalCount: '0' } } : { landCharacteristicss: { field: LC } };
    }
    return { indvdLandPrices: { field: PRICES } };
  }, new Date('2026-03-01'));
  assert.ok(urls.some((u) => u.includes('getLandCharacteristics') && u.includes('stdrYear=2025')));
  assert.ok(urls.some((u) => u.includes('getIndvdLandPriceAttr') && u.includes('numOfRows=100')));
  assert.equal(s.area, 731);
  assert.equal(s.price, 1144000);
});

test('fetchLandInfo: JSONP 실패면 null', async () => {
  assert.equal(await fetchLandInfo('x', 'KEY', async () => { throw new Error('timeout'); }), null);
});

import { nearestSchool } from '../web/js/listing-lib.mjs';
test('nearestSchool: 가장 가까운 시설의 거리·이름·종류(유치원 포함)', () => {
  const r = nearestSchool(36.82, 127.152, [
    { name: 'B중', kind: 'mid', lat: 36.9, lng: 127.3 },
    { name: '해님유치원', kind: 'kinder', lat: 36.819, lng: 127.152 },
  ]);
  assert.equal(r.name, '해님유치원');
  assert.equal(r.kind, 'kinder');
  assert.ok(r.distM > 100 && r.distM < 130);
  assert.equal(nearestSchool(1, 1, []), null);
});

import { permitPipeline, fetchPermits, fetchStores } from '../web/js/listing-lib.mjs';
test('permitPipeline: 신축만 공급 예정·신축 준공으로, 용도변경·증축 등은 기존 건물 변경으로 분리(면적 합계 제외)', () => {
  const r = permitPipeline([
    { platPlc: 'A 1번지', archGbCdNm: '신축', archPmsDay: '20250301', realStcnsDay: '20250601', totArea: 1200 },
    { platPlc: 'A 2번지', archGbCdNm: '신축', archPmsDay: '20260101', totArea: 300 },
    { platPlc: 'A 3번지', archGbCdNm: '신축', archPmsDay: '20230505', useAprDay: '20240901', totArea: 500 },
    { platPlc: 'B 9번지', archGbCdNm: '용도변경', archPmsDay: '20240926', totArea: 61047 },
    { platPlc: 'B 9번지', archGbCdNm: '용도변경', archPmsDay: '20260819', totArea: 61047 },
    { platPlc: 'C 5번지', archGbCdNm: '증축', archPmsDay: '20250101', totArea: 800 },
  ]);
  assert.deepEqual(r.pending.map((p) => [p.platPlc, p.stage]), [['A 2번지', '허가'], ['A 1번지', '착공']]);
  assert.deepEqual(r.done.map((p) => p.platPlc), ['A 3번지']);
  assert.equal(r.pendingArea, 1500);
  // 같은 지번 반복 용도변경은 최신 1건, 지번 수로 셈
  assert.deepEqual(r.changes.map((c) => [c.platPlc, c.archGbCdNm, c.count]), [['B 9번지', '용도변경', 2], ['C 5번지', '증축', 1]]);
});

test('fetchPermits/fetchStores: Worker 경로와 파라미터', async () => {
  const urls = [];
  const f = async (u) => { urls.push(String(u)); return { ok: true, text: async () => '{"items":[],"radius":500}' }; };
  await fetchPermits({ sigunguCd: '44131', bjdongCd: '10500' }, f);
  await fetchStores({ lat: 36.8, lng: 127.15 }, f);
  assert.match(urls[0], /\/permits\?sigunguCd=44131&bjdongCd=10500&years=3/);
  assert.match(urls[1], /\/stores\?cx=127\.15&cy=36\.8&radius=500/);
});

// ── 주변 인허가 숙박시설 (지방행정 인허가) ──
import { sidosNear, licensedNear } from '../web/js/listing-lib.mjs';

test('sidosNear: 반경이 걸치는 시도 bbox만 (경계 근처면 이웃 시도 포함)', () => {
  const index = { sidos: {
    서울: { bbox: [126.76, 37.42, 127.18, 37.70] },
    경기: { bbox: [126.39, 36.90, 127.80, 38.24] },
    부산: { bbox: [128.81, 35.01, 129.29, 35.38] },
    기타: { bbox: null },
  } };
  assert.deepEqual(sidosNear(index, 37.5665, 126.978, 1000).sort(), ['경기', '서울']);
  assert.deepEqual(sidosNear(index, 35.16, 129.16, 1000), ['부산']);
  // 서울 bbox 바깥 700m 지점 → 1km 반경이면 서울 포함
  assert.ok(sidosNear(index, 37.4137, 127.0, 1000).includes('서울'));
  assert.deepEqual(sidosNear(null, 37, 127, 1000), []);
});

const F = ['name', 'cat', 'status', 'open', 'close', 'lng', 'lat', 'rooms', 'addr', 'sgg', 'dong'];
const set = (rows) => ({ idx: Object.fromEntries(F.map((f, i) => [f, i])), rows });
// 기준점 (37.5, 127.0): 위도 0.001° ≈ 111m
const DEF = { name: 'x', cat: 'urban', status: 'open', open: '2020-01-01', close: null, lng: 127.0, lat: 37.5, rooms: null, addr: '', sgg: '강남구', dong: '' };
const row = (o) => F.map((f) => (f in o ? o[f] : DEF[f]));

test('licensedNear: 반경별 영업 중 업종 수 · 같은 건물 묶음 · 최근 12개월 개·폐업', () => {
  const now = new Date('2026-12-01');
  const s = set([
    row({ cat: 'urban', lat: 37.5 }),                       // 0m
    row({ cat: 'urban', lat: 37.5 }),                       // 같은 좌표(같은 건물 다른 호실)
    row({ cat: 'urban', lat: 37.5036 }),                    // ~400m
    row({ cat: 'motel', lat: 37.5072 }),                    // ~800m (1km에만)
    row({ cat: 'hotel', lat: 37.52 }),                      // ~2.2km 밖
    row({ cat: 'urban', status: 'closed', open: '2019-01-01', close: '2026-05-01', lat: 37.501 }), // 폐업(12개월 내)
    row({ cat: 'urban', status: 'closed', open: '2019-01-01', close: '2024-05-01', lat: 37.501 }), // 오래된 폐업
    row({ cat: 'urban', open: '2026-03-02', lat: 37.502 }), // 12개월 내 개업, 영업 중
    row({ cat: 'motel', lng: null, lat: null }),            // 좌표 없음 (같은 시군구)
    row({ cat: 'motel', lng: null, lat: null, sgg: '서초구' }),
    row({ cat: 'motel', lng: null, lat: null, status: 'closed' }),
  ]);
  const r = licensedNear([s], 37.5, 127.0, { now, sgg: '강남구' });
  assert.deepEqual(r.radii, [500, 1000]);
  assert.equal(r.open[500].urban, 4);
  assert.equal(r.open[500].motel, undefined);
  assert.equal(r.open[1000].motel, 1);
  assert.equal(r.total[500], 4);
  assert.equal(r.total[1000], 5);
  assert.equal(r.urbanSites500, 3); // 같은 좌표 2건 → 1곳
  assert.equal(r.opened12.urban, 1);
  assert.equal(r.closed12.urban, 1);
  assert.equal(r.noCoordSgg, 1); // 같은 시군구 · 영업 중 · 좌표 없음
  assert.equal(r.since, '2025-12-01');
});

test('licensedNear: 데이터 없으면 null', () => {
  assert.equal(licensedNear([], 37.5, 127), null);
  assert.equal(licensedNear([null], 37.5, 127), null);
});

// ── 외국인 관광객 숙박 형태 (외래관광객조사 시도별) ──
import { ivsSidoKey, ivsFor } from '../web/js/listing-lib.mjs';

test('ivsSidoKey: 시도 전체 명칭 → 조사 시도, 전남광주는 구(광주)/시군(전남)으로 구분', () => {
  assert.equal(ivsSidoKey('서울특별시', '마포구'), '서울');
  assert.equal(ivsSidoKey('강원특별자치도', '강릉시'), '강원');
  assert.equal(ivsSidoKey('전남광주통합특별시', '광산구'), '광주');
  assert.equal(ivsSidoKey('전남광주통합특별시', '순천시'), '전남');
  assert.equal(ivsSidoKey('광주광역시', '서구'), '광주');
  assert.equal(ivsSidoKey('전라남도', '여수시'), '전남');
  assert.equal(ivsSidoKey('전북특별자치도', '전주시 완산구'), '전북');
  assert.equal(ivsSidoKey('', ''), null);
});

const IVS = { year: 2025, cols: ['호텔', '기타'], bySido: {
  서울: { all: [90, 10], missing: [], nat: { 중국: [80, 20] }, trip: { 개별여행: [85, 15] } },
  대전: { all: [100, null], missing: ['기타'], nat: { 일본: [0, 100] }, trip: {} },
} };

test('ivsFor: 주요 방문 시도만 국적별 노출(표본 작은 시도는 숨김)', () => {
  const s = ivsFor(IVS, '서울특별시', '마포구');
  assert.equal(s.sido, '서울');
  assert.deepEqual(s.all, [90, 10]);
  assert.ok(s.nat.중국);
  const d = ivsFor(IVS, '대전광역시', '유성구');
  assert.equal(d.sido, '대전');
  assert.equal(d.nat, null);
  assert.deepEqual(d.missing, ['기타']);
  assert.equal(ivsFor(IVS, '제주특별자치도', '제주시'), null); // 데이터 없는 시도
  assert.equal(ivsFor(null, '서울특별시', '마포구'), null);
});

// ── 역 접근성 ──
import { nearestStations } from '../web/js/listing-lib.mjs';
test('nearestStations: 직선거리 가까운 순 k개, 반경 밖은 제외', () => {
  const st = { fields: ['name', 'lines', 'lat', 'lng'], rows: [['A', ['1호선'], 37.5, 127.0], ['B', ['2호선', '9호선'], 37.509, 127.0], ['C', ['3호선'], 37.6, 127.0]] };
  const r = nearestStations(37.5, 127.0, st, { k: 3, maxM: 3000 });
  assert.deepEqual(r.map((x) => x.name), ['A', 'B']);
  assert.equal(r[0].distM, 0);
  assert.ok(Math.abs(r[1].distM - 1001) < 5);
  assert.deepEqual(r[1].lines, ['2호선', '9호선']);
  assert.deepEqual(nearestStations(37.5, 127, null), []);
});

// 2026-12-03 실측: 브이월드 지번(PARCEL) 지오코딩의 level4LC는 19자리 PNU(법정동 10 + 필지구분 1 + 본번 4 + 부번 4), level5에는 '산' 표기가 없다
test('geocode: 지번 응답의 19자리 PNU를 그대로 쓴다 — 역지오코딩 없이 산 지번도 정확히', async () => {
  let calls = 0;
  const g = await geocode('경기 가평군 설악면 회곡리 산 1', 'KEY', async () => {
    calls += 1;
    return { response: { status: 'OK',
      refined: { text: '경기도 가평군 설악면 회곡리 산 1-1', structure: { level1: '경기도', level2: '가평군', level4L: '회곡리', level4LC: '4182031023200010001', level5: '1-1' } },
      result: { point: { x: '127.4643', y: '37.7059' } } } };
  });
  assert.equal(calls, 1); // 좌표로 지번을 다시 묻지 않는다
  assert.equal(g.pnu, '4182031023200010001');
  assert.equal(g.sigunguCd, '41820');
  assert.equal(g.bjdongCd, '31023');
  assert.equal(g.bun, '0001');
  assert.equal(g.ji, '0001');
  assert.equal(g.road, null); // 지번으로 찾았으니 '도로명 → 지번' 표기를 하지 않는다
  assert.equal(g.dong, '회곡리');
});

test('PERMIT_EXPIRY_NOTE: 건축허가 뒤 착공 기한은 2년(건축법 제11조제7항)', async () => {
  const { PERMIT_EXPIRY_NOTE } = await import('../web/js/listing-lib.mjs');
  assert.ok(PERMIT_EXPIRY_NOTE.includes('2년') && PERMIT_EXPIRY_NOTE.includes('건축법 제11조'));
  assert.ok(!PERMIT_EXPIRY_NOTE.includes('1년 안에'));
});

test('ruralNearFor: 같은 시군구·법정동의 영업 중 농어촌민박 수(동 지역만 수록한 색인)', async () => {
  const { ruralNearFor } = await import('../web/js/listing-lib.mjs');
  const idx = { generated: '2026-12-03T00:00:00Z', bySgg: { '강원|동해시': { 묵호진동: 12, 어달동: 3 } } };
  assert.deepEqual(ruralNearFor(idx, '강원', '동해시', '묵호진동'), { dong: 12, dongName: '묵호진동', asOf: '2026-12-03' });
  assert.deepEqual(ruralNearFor(idx, '강원', '동해시', '천곡동'), { dong: 0, dongName: '천곡동', asOf: '2026-12-03' });
  assert.equal(ruralNearFor(null, '강원', '동해시', '묵호진동'), undefined); // 색인이 없으면 근거 없음
  assert.equal(ruralNearFor(idx, '강원', '동해시', ''), undefined);
});
