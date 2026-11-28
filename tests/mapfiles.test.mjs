import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMapData, MAP_FIELDS, ETC_SIDO } from '../collector/mapfiles.mjs';

const rec = (over = {}) => ({
  name: '테스트', cat: 'motel', status: 'open', open: '2020-01-01', close: null,
  lng: 127.0, lat: 37.5, rooms: 10, addr: '서울 마포구 서교동 1', sido: '서울', sgg: '마포구', dong: '서교동',
  ...over,
});

test('buildMapData: 시도별 분할과 필드 순서', () => {
  const { bySido } = buildMapData([rec(), rec({ sido: '부산', sgg: '중구', dong: null })]);
  assert.deepEqual(Object.keys(bySido).sort(), ['부산', '서울']);
  assert.equal(bySido['서울'][0].length, MAP_FIELDS.length);
  assert.equal(bySido['서울'][0][MAP_FIELDS.indexOf('name')], '테스트');
  // 동 단위 목록 필터용으로 sgg·dong 포함, sido는 파일명으로 대체
  assert.equal(bySido['서울'][0][MAP_FIELDS.indexOf('sgg')], '마포구');
  assert.equal(bySido['서울'][0][MAP_FIELDS.indexOf('dong')], '서교동');
  assert.ok(!MAP_FIELDS.includes('sido') && !MAP_FIELDS.includes('svc'));
});

test('buildMapData: 지역 중심점 = 좌표 평균, bbox 계산', () => {
  const { regions, sidos } = buildMapData([
    rec({ lng: 127.0, lat: 37.0 }),
    rec({ lng: 128.0, lat: 38.0 }),
  ]);
  const fi = Object.fromEntries(regions.fields.map((f, i) => [f, i]));
  const dongRow = regions.rows.find((r) => r[fi.level] === 'dong');
  assert.equal(dongRow[fi.label], '서울 마포구 서교동');
  assert.equal(dongRow[fi.lng], 127.5);
  assert.equal(dongRow[fi.lat], 37.5);
  assert.equal(dongRow[fi.n], 2);
  assert.deepEqual(sidos['서울'].bbox, [127.0, 37.0, 128.0, 38.0]);
});

test('buildMapData: dup 제외, 주소 미파싱은 기타로', () => {
  const { bySido, regions } = buildMapData([
    rec({ dup: true }),
    rec({ sido: null, sgg: null, dong: null }),
  ]);
  assert.equal(bySido['서울'], undefined);
  assert.equal(bySido[ETC_SIDO].length, 1);
  // 기타는 지역 색인에 없음
  assert.equal(regions.rows.length, 0);
});

test('buildMapData: 좌표 없는 레코드도 행에는 포함, 중심점 계산에선 제외', () => {
  const { bySido, regions } = buildMapData([rec(), rec({ lng: null, lat: null })]);
  assert.equal(bySido['서울'].length, 2);
  const fi = Object.fromEntries(regions.fields.map((f, i) => [f, i]));
  assert.equal(regions.rows.find((r) => r[fi.level] === 'sido')[fi.n], 1);
});
