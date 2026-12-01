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

import { ivsBrief, shortSidoKey, roomMixFromParty } from '../web/js/ivs.mjs';

test('shortSidoKey: 앱 시도 약칭 → 조사 시도 (전남광주는 자치구=광주, 시·군=전남)', () => {
  assert.equal(shortSidoKey('서울', '마포구'), '서울');
  assert.equal(shortSidoKey('전남광주', '광산구'), '광주');
  assert.equal(shortSidoKey('전남광주', '여수시'), '전남');
  assert.equal(shortSidoKey('전남광주', null), '전남');
  assert.equal(shortSidoKey('전국', null), null);
  assert.equal(shortSidoKey('기타', null), null);
});

test('ivsBrief: 시도 요약 — 주요 비율·첫해 대비·일행·표본', () => {
  const b = ivsBrief({ lodging, party }, '서울');
  assert.equal(b.sido, '서울');
  assert.equal(b.year, 2025);
  assert.equal(b.hotel, 79.3);
  assert.equal(b.guesthouse, 3.4);
  assert.equal(b.minbak, 3.6);
  assert.deepEqual(b.minbakFrom, { year: '2023', v: 1.9 });
  assert.equal(b.solo, 29.5);
  assert.equal(b.pair, 40.2);
  assert.equal(b.small, false);
  assert.equal(ivsBrief({ lodging, party }, '세종').small, true);
  assert.equal(ivsBrief({ lodging, party }, '제주'), null);
  assert.equal(ivsBrief(null, '서울'), null);
});

test('roomMixFromParty: 객실 수를 일행 비율로 단순 환산(최대 나머지 방식, 합 = 객실 수)', () => {
  assert.deepEqual(roomMixFromParty(10, [29.5, 40.2, 13.1, 8, 9.2]), [3, 4, 1, 1, 1]);
  const m = roomMixFromParty(7, [8.6, 48.3, 21.5, 11.7, 9.8]);
  assert.equal(m.reduce((a, b) => a + b, 0), 7);
  assert.deepEqual(roomMixFromParty(0, [50, 50, 0, 0, 0]), [0, 0, 0, 0, 0]);
  assert.equal(roomMixFromParty(10, null), null);
});

import { ivsAboutHtml, IVS_SCOPE } from '../web/js/ivs.mjs';

test('ivsAboutHtml: 시·도 단위 한계 + 조사 대상·방법·기간·표본·공표 시기', () => {
  const h = ivsAboutHtml({ lodging: { ...lodging, years: [2023, 2024, 2025] }, party: { year: 2025, all: { n: 16110 } }, q26: { quarters: [1, 2, 3] } });
  for (const s of ['시·도', '시·군·구', '출국하는 외국 국적 여행객', '만 15세 미만', '91일 이상', '매월', '2025년 1~12월', '16,110명', '2023~2025년', '2026년 1~9월', '2027년 5월']) assert.ok(h.includes(s), s);
  assert.ok(IVS_SCOPE.includes('시·도'));
  assert.equal(ivsAboutHtml(null), '');
});

import { korPaid, korBrief } from '../web/js/ivs.mjs';
const KT = ['호텔', '모텔/여관', '펜션', '콘도미니엄/리조트', '게스트 하우스', '민박', '유스 호스텔', '전통 한옥 숙박시설', '자연휴양림내 숙박시설', '야영(캠핑)', '연수원/수련원', '가족/친지집', '기타', '무박여행'];
const kor = { year: 2025, types: KT, partyCols: ['1명', '2~3명', '4~5명', '6~10명', '11~20명', '21명이상'], party: [3, 49.9, 38.4, 7.2, 0.9, 0.5],
  bySido: { 서울: { total: 1000, yoy: -13.8, v: [200, 80, 0, 20, 30, 0, 10, 10, 0, 0, 0, 600, 40, 10] } } };

test('korPaid: 가족·친지집·무박 제외한 유료 숙박 비중(내림차순, 0 제외)', () => {
  const p = korPaid(kor.bySido.서울, KT);
  assert.equal(p.paidTotal, 390); // 1000 - 600 - 10
  assert.equal(p.relativeShare, 60);
  assert.deepEqual(p.items.slice(0, 3).map((x) => [x.type, x.pct]), [['호텔', 51.3], ['모텔/여관', 20.5], ['기타', 10.3]]);
  assert.ok(!p.items.some((x) => x.type === '펜션' || x.type === '가족/친지집' || x.type === '무박여행'));
});

test('korBrief: 시도 요약', () => {
  const b = korBrief(kor, '서울');
  assert.equal(b.totalMan, 100); // 1000천박 = 100만 박
  assert.equal(b.yoy, -13.8);
  assert.equal(b.top[0].type, '호텔');
  assert.equal(korBrief(kor, '제주'), null);
});

test('ivsMapFeatures: 내국인 지표(숙박량·증감·유료 숙박 비중)', () => {
  const vol = ivsMapFeatures(lodging, party, 'k-volume', kor);
  const s = vol.find((f) => f.properties.sido === '서울');
  assert.equal(s.properties.v, 100);
  assert.equal(s.properties.label, '서울\n100만 박');
  const y = ivsMapFeatures(lodging, party, 'k-yoy', kor).find((f) => f.properties.sido === '서울');
  assert.equal(y.properties.label, '서울\n-13.8%');
  const h = ivsMapFeatures(lodging, party, 'k-hotel', kor).find((f) => f.properties.sido === '서울');
  assert.equal(h.properties.v, 51.3);
  assert.ok(IVS_METRICS.some((m) => m.id === 'k-volume' && m.group === '내국인'));
});
