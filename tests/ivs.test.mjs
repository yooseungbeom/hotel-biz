import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IVS_METRICS, ivsMapFeatures, SIDO_CENTER, SMALL_N } from '../web/js/ivs.mjs';

const lodging = { year: 2025, years: [2023, 2025], cols: ['호텔', '친척 또는 친구 집', '게스트하우스/호스텔', '민박/펜션', '모텔/여관', '학교/회사 기숙사, 연수원 등', '콘도미니엄/리조트', '기타'], bySido: {
  서울: { all: [79.3, 5.2, 3.4, 3.6, 2.7, 1.1, 1.1, 3.6], missing: [], trend: { 2023: [79.5, 6.9, 4.6, 1.9, 1.6, 1.4, 0.8, 3.2], 2025: [79.3, 5.2, 3.4, 3.6, 2.7, 1.1, 1.1, 3.6] } },
  대전: { all: [48.6, 23.5, 2.3, null, 1, 17.7, 0.6, 6.2], missing: ['민박/펜션'], trend: {} },
  세종: { all: [58.9, 16, 6.2, null, null, 17.9, null, 1], missing: ['민박/펜션', '모텔/여관', '콘도미니엄/리조트'], trend: {} },
} };
const party = { year: 2025, bySido: { 서울: { n: 12205, party: [29.5, 40.2, 13.1, 8, 9.2] }, 대전: { n: 169, party: [57.8, 19.5, 9.4, 3.5, 9.7] }, 세종: { n: 36, party: [39.2, 22.6, 8.6, 5, 24.6] } } };

test('IVS_METRICS: 숙박유형·일행 지표 정의', () => {
  const ids = IVS_METRICS.map((m) => m.id);
  for (const id of ['hotel', 'guesthouse', 'minbak', 'motel', 'solo', 'pair']) assert.ok(ids.includes(id), id);
});

test('ivsMapFeatures: 숙박유형 비율 — 값·라벨·표본 적음 표시', () => {
  const fs = ivsMapFeatures(lodging, party, 'minbak');
  const seoul = fs.find((f) => f.properties.sido === '서울');
  assert.equal(seoul.properties.v, 3.6);
  assert.equal(seoul.properties.label, '서울\n3.6%');
  assert.deepEqual(seoul.geometry.coordinates, SIDO_CENTER.서울);
  assert.equal(seoul.properties.small, false);
  const dj = fs.find((f) => f.properties.sido === '대전');
  assert.equal(dj.properties.v, 0); // 표에 행 없음 = 응답 없음 → 0으로 칠하되 라벨로 구분
  assert.equal(dj.properties.label, '대전\n응답 없음');
  const sj = fs.find((f) => f.properties.sido === '세종');
  assert.equal(sj.properties.small, true); // n < SMALL_N
  assert.ok(SMALL_N >= 100);
});

test('ivsMapFeatures: 일행 지표는 원자료 집계(party)에서', () => {
  const fs = ivsMapFeatures(lodging, party, 'solo');
  assert.equal(fs.find((f) => f.properties.sido === '대전').properties.v, 57.8);
  const pair = ivsMapFeatures(lodging, party, 'pair');
  assert.equal(pair.find((f) => f.properties.sido === '서울').properties.v, 40.2);
});

test('ivsMapFeatures: 데이터 없으면 빈 배열, 모르는 지표는 빈 배열', () => {
  assert.deepEqual(ivsMapFeatures(null, null, 'hotel'), []);
  assert.deepEqual(ivsMapFeatures(lodging, party, 'nope'), []);
});

test('SIDO_CENTER: 17개 시도 좌표가 한국 범위 안', () => {
  assert.equal(Object.keys(SIDO_CENTER).length, 17);
  for (const [s, [lng, lat]] of Object.entries(SIDO_CENTER)) assert.ok(lng > 125 && lng < 130 && lat > 33 && lat < 39, s);
});

import { quarterCompare } from '../web/js/ivs.mjs';

test('quarterCompare: 같은 분기끼리 2025 vs 2026, 차이(%p) 소수 1자리', () => {
  const t = { 호텔: { y2025: { total: 79.2, q: [78.2, 78.2, 79.8, 80.1] }, y2026: { q: [80.5, 81.9, 81.8] } } };
  const rows = quarterCompare(t);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, '호텔');
  assert.deepEqual(rows[0].cells.map((c) => [c.q, c.a, c.b, c.d]), [[1, 78.2, 80.5, 2.3], [2, 78.2, 81.9, 3.7], [3, 79.8, 81.8, 2]]);
  assert.deepEqual(quarterCompare(null), []);
});
