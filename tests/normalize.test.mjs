import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, mapStatus, parseRegion, toWgs84, normalize, dedupeKey, markDuplicates, assignParentDistricts } from '../collector/normalize.mjs';

test('분류: 관광숙박업 세부업종', () => {
  assert.equal(classify('tourist', { TOUR_LDGBIZ_DTL_NM: '호스텔업' }), 'hostel');
  assert.equal(classify('tourist', { TOUR_LDGBIZ_DTL_NM: '관광호텔업' }), 'hotel');
  assert.equal(classify('tourist', { TOUR_LDGBIZ_DTL_NM: '소형호텔업' }), 'hotel');
  assert.equal(classify('tourist', { TOUR_LDGBIZ_DTL_NM: '휴양콘도미니엄업' }), null); // 제외
  assert.equal(classify('tourist', { TOUR_LDGBIZ_DTL_NM: '' }), 'other');
});

test('분류: 숙박업 세부업종', () => {
  assert.equal(classify('lodging', { BZSTAT_SE_NM: '여관업' }), 'motel');
  assert.equal(classify('lodging', { BZSTAT_SE_NM: '여인숙업' }), 'motel');
  assert.equal(classify('lodging', { BZSTAT_SE_NM: '일반호텔' }), 'hotel');
  assert.equal(classify('lodging', { BZSTAT_SE_NM: '숙박업(생활)' }), 'living');
  assert.equal(classify('lodging', { SNTTN_BZSTAT_NM: '생활숙박업' }), 'living');
});

test('분류: 스테이 계열은 업종 자체로 (도시민박은 별도 urban)', () => {
  for (const svc of ['rural', 'hanok', 'pension']) {
    assert.equal(classify(svc, {}), 'stay');
  }
  assert.equal(classify('foreign', {}), 'urban');
});

const R = (o) => ({ addr: '서울특별시 마포구 양화로 100', name: '스테이A', id: o.id || Math.random().toString(36), ...o });

test('markDuplicates: 다른 업종 이중등록 — 영업 중 레코드를 남긴다(폐업 기록에 가려지지 않음)', () => {
  const closedMotel = R({ svc: 'lodging', status: 'closed', open: '2010-01-01' });
  const openUrban = R({ svc: 'foreign', status: 'open', open: '2025-03-01' });
  const n = markDuplicates([closedMotel, openUrban]);
  assert.equal(n, 1);
  assert.equal(closedMotel.dup, true);
  assert.equal(openUrban.dup, undefined);
});

test('markDuplicates: 같은 상태면 관광숙박업 우선', () => {
  const l = R({ svc: 'lodging', status: 'open' });
  const t = R({ svc: 'tourist', status: 'open' });
  markDuplicates([l, t]);
  assert.equal(l.dup, true);
  assert.equal(t.dup, undefined);
});

test('markDuplicates: 같은 업종 내 — 영업 중 우선, 다음은 최근 인허가', () => {
  const oldOpen = R({ svc: 'foreign', status: 'open', open: '2018-01-01' });
  const newClosed = R({ svc: 'foreign', status: 'closed', open: '2024-01-01' });
  markDuplicates([oldOpen, newClosed]);
  assert.equal(newClosed.dup, true);
  assert.equal(oldOpen.dup, undefined);
  const a = R({ svc: 'foreign', status: 'closed', open: '2018-01-01' });
  const b = R({ svc: 'foreign', status: 'closed', open: '2024-01-01' });
  markDuplicates([a, b]);
  assert.equal(a.dup, true);
});

test('markDuplicates: 세 건 이상 겹쳐도 하나만 남는다', () => {
  const xs = [R({ svc: 'lodging', status: 'closed' }), R({ svc: 'rural', status: 'closed' }), R({ svc: 'foreign', status: 'open' })];
  assert.equal(markDuplicates(xs), 2);
  assert.deepEqual(xs.map((x) => !!x.dup), [true, true, false]);
});

test('markDuplicates: 주소·상호 없으면 비교하지 않음', () => {
  const xs = [{ svc: 'foreign', status: 'open', addr: '', name: 'A' }, { svc: 'foreign', status: 'open', addr: '', name: 'A' }];
  assert.equal(markDuplicates(xs), 0);
});

test('영업 상태 매핑', () => {
  assert.equal(mapStatus({ SALS_STTS_CD: '01', SALS_STTS_NM: '영업/정상' }), 'open');
  assert.equal(mapStatus({ SALS_STTS_CD: '03', SALS_STTS_NM: '폐업' }), 'closed');
  assert.equal(mapStatus({ SALS_STTS_CD: '', SALS_STTS_NM: '휴업' }), 'suspended');
  assert.equal(mapStatus({ SALS_STTS_CD: '', SALS_STTS_NM: '직권말소' }), 'closed');
});

test('지역 파싱: 전남광주통합특별시(2026 개편)', () => {
  assert.deepEqual(parseRegion('전남광주통합특별시 광산구 월계동 60'), { sido: '전남광주', sgg: '광산구', dong: '월계동' });
  assert.deepEqual(parseRegion('전남광주통합특별시 순천시 상사면 상사호길 419'), { sido: '전남광주', sgg: '순천시', dong: '상사면' });
});

test('지역 파싱', () => {
  assert.deepEqual(parseRegion('경기도 수원시 팔달구 매교동 65-2'), { sido: '경기', sgg: '수원시 팔달구', dong: '매교동' });
  assert.deepEqual(parseRegion('경상남도 남해군 미조면 송정리 1173'), { sido: '경남', sgg: '남해군', dong: '미조면' });
  assert.deepEqual(parseRegion('서울특별시 마포구 서교동 371-8'), { sido: '서울', sgg: '마포구', dong: '서교동' });
  assert.deepEqual(parseRegion('세종특별자치시 조치원읍 원리 88'), { sido: '세종', sgg: '세종시', dong: '조치원읍' });
  assert.deepEqual(parseRegion('제주특별자치도 제주시 한경면 조수리 3773'), { sido: '제주', sgg: '제주시', dong: '한경면' });
  assert.equal(parseRegion(''), null);
});

test('좌표 변환: EPSG:5174 → WGS84 (서울 시청 부근)', () => {
  // 중부원점 기준 서울 일대 좌표가 위경도 범위로 떨어지는지
  const c = toWgs84(198000, 452000);
  assert.ok(c, '변환 결과가 있어야 함');
  const [lng, lat] = c;
  assert.ok(lat > 37.3 && lat < 37.8, `lat=${lat}`);
  assert.ok(lng > 126.7 && lng < 127.3, `lng=${lng}`);
});

test('좌표 변환: 제주(음수 y)도 정상 범위', () => {
  const c = toWgs84(127122.755833379, -21951.0868215398);
  assert.ok(c);
  assert.ok(c[1] > 33 && c[1] < 33.6, `lat=${c[1]}`);
});

test('좌표 변환: 불량 좌표는 null', () => {
  assert.equal(toWgs84('', ''), null);
  assert.equal(toWgs84(0, 0), null);
  assert.equal(toWgs84(99999999, 99999999), null);
});

test('normalize: 숙박업 객실수 = 한실+양실', () => {
  const rec = normalize('lodging', {
    MNG_NO: 'X', BPLC_NM: '테스트장', BZSTAT_SE_NM: '여관업',
    SALS_STTS_CD: '01', SALS_STTS_NM: '영업/정상',
    LCPMT_YMD: '2020-01-01', CLSBIZ_YMD: '',
    CRD_INFO_X: 198000, CRD_INFO_Y: 452000,
    KSRM_CNT: '3', WSRM_CNT: '12',
    LOTNO_ADDR: '서울특별시 마포구 서교동 371-8', ROAD_NM_ADDR: '서울특별시 마포구 양화로 100',
  });
  assert.equal(rec.rooms, 15);
  assert.equal(rec.cat, 'motel');
  assert.equal(rec.sgg, '마포구');
  assert.equal(rec.addr, '서울특별시 마포구 양화로 100');
});

test('normalize: 제외 업종은 null', () => {
  assert.equal(normalize('tourist', { TOUR_LDGBIZ_DTL_NM: '휴양콘도미니엄업' }), null);
});

test('dedupeKey: 공백·괄호 무시', () => {
  const a = dedupeKey({ addr: '서울특별시 마포구 양화로 100 (서교동)', name: '호텔 마포' });
  const b = dedupeKey({ addr: '서울특별시 마포구 양화로 100', name: '호텔마포' });
  assert.equal(a, b);
});

test('normalize: 시설면적(FCAR)을 area로 보존 — 도시민박 객실 환산용', () => {
  const rec = normalize('foreign', {
    MNG_NO: 'Y', BPLC_NM: '스테이', CULTR_SPTS_TPBIZ_NM: '외국인관광 도시민박업',
    SALS_STTS_CD: '01', SALS_STTS_NM: '영업/정상', LCPMT_YMD: '2024-01-01', CLSBIZ_YMD: '',
    FCAR: '52.4', GSRM_CNT: null, LOTNO_ADDR: '서울특별시 마포구 서교동 1',
  });
  assert.equal(rec.area, 52.4);
  assert.equal(rec.rooms, null);
});

// ── 2026-12-03 데이터 감사에서 확인한 정규화 오류 ──
test('지역 파싱: 도로명 주소만 있으면 괄호 안 법정동을 동으로 쓴다(도로명을 동으로 잡지 않음)', () => {
  assert.deepEqual(parseRegion('충청남도 계룡시 계룡대로 307 (금암동)', { road: true }), { sido: '충남', sgg: '계룡시', dong: '금암동' });
  assert.deepEqual(parseRegion('서울특별시 구로구 디지털로 300 (구로동, (주)호텔롯데 롯데시티호텔 구로)', { road: true }), { sido: '서울', sgg: '구로구', dong: '구로동' });
  assert.deepEqual(parseRegion('서울특별시 영등포구 선유로 100 (양평동1가)', { road: true }), { sido: '서울', sgg: '영등포구', dong: '양평동1가' });
  assert.deepEqual(parseRegion('강원특별자치도 동해시 논골1길 42-1(묵호진동)', { road: true }), { sido: '강원', sgg: '동해시', dong: '묵호진동' });
  // 읍·면 지역 도로명 주소는 읍·면이 그대로 잡힌다
  assert.deepEqual(parseRegion('충청남도 보령시 웅천읍 열린바다로 100', { road: true }), { sido: '충남', sgg: '보령시', dong: '웅천읍' });
  // 괄호가 없으면 동을 지어내지 않는다
  assert.deepEqual(parseRegion('강원특별자치도 강릉시 창해로 307', { road: true }), { sido: '강원', sgg: '강릉시', dong: null });
  // 지번 주소의 '○○로' 법정동(대구 중구 시장북로 등)은 그대로
  assert.deepEqual(parseRegion('대구광역시 중구 시장북로 13'), { sido: '대구', sgg: '중구', dong: '시장북로' });
});

test('normalize: 지번 주소가 비어 도로명 주소로 지역을 잡을 때 괄호 법정동 사용', () => {
  const r = normalize('lodging', { BZSTAT_SE_NM: '여관업', SALS_STTS_CD: '01', LOTNO_ADDR: '', ROAD_NM_ADDR: '충청남도 논산시 계백로 680-6 (등화동)' });
  assert.equal(r.sgg, '논산시');
  assert.equal(r.dong, '등화동');
});

test('지역 파싱: 시와 구가 붙어 적힌 주소(전주시완산구)는 띄어 쓴 이름과 같은 시군구로', () => {
  assert.equal(parseRegion('전북특별자치도 전주시완산구 중앙동 1').sgg, '전주시 완산구');
  assert.equal(parseRegion('전북특별자치도 전주시완산구 중앙동 1').dong, '중앙동');
  assert.equal(parseRegion('경기도 시흥시 정왕동 1').sgg, '시흥시'); // 붙여 쓴 구가 아니면 그대로
});

test('지역 파싱: 시 승격 전 옛 이름(여주군)은 현재 이름(여주시)으로', () => {
  assert.equal(parseRegion('경기도 여주군 여주읍 상리 1').sgg, '여주시');
});

test('assignParentDistricts: 구가 생긴 시의 구 없는 주소 — 같은 동의 다른 업소로 구를 찾고, 못 찾으면 시군구를 비운다', () => {
  const recs = [
    { sido: '경기', sgg: '화성시 만세구', dong: '서신면' },
    { sido: '경기', sgg: '화성시 만세구', dong: '서신면' },
    { sido: '경기', sgg: '화성시 동탄구', dong: '반송동' },
    { sido: '경기', sgg: '화성시', dong: '서신면', name: '옥란재' }, // → 만세구
    { sido: '경기', sgg: '화성시', dong: '동탄면', name: '옛 주소' }, // 지금은 없는 면 → 시도 집계에만
    { sido: '경기', sgg: '오산시', dong: '오산동' }, // 구가 없는 시는 그대로
  ];
  const n = assignParentDistricts(recs);
  assert.equal(recs[3].sgg, '화성시 만세구');
  assert.equal(recs[4].sgg, null);
  assert.equal(recs[4].dong, null);
  assert.equal(recs[5].sgg, '오산시');
  assert.deepEqual(n, { resolved: 1, unresolved: 1 });
});
