import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRegionsVsPoints, checkSurvival, checkPercentRows, checkRadius, checkRoomMix } from '../collector/verify-lib.mjs';

const F = ['name', 'cat', 'status', 'open', 'close', 'lng', 'lat', 'rooms', 'addr', 'sgg', 'dong'];
const idx = Object.fromEntries(F.map((f, i) => [f, i]));
const row = (o) => F.map((f) => o[f] ?? null);
const sets = {
  서울: { idx, rows: [
    row({ cat: 'motel', status: 'open', open: '2010-01-01', lng: 127, lat: 37.5 }),
    row({ cat: 'urban', status: 'closed', open: '2010-01-01', close: '2012-01-01', lng: 127.001, lat: 37.5 }),
    row({ cat: 'urban', status: 'closed', open: '2010-01-01', lng: 127.002, lat: 37.5 }), // 폐업일 없음
  ] },
};
const regions = { nat: { open: { motel: 1 }, closed: { urban: 2 }, surv: { motel: { n: 1, alive: 1 }, urban: { n: 1, alive: 0 } } }, sido: { 서울: { open: { motel: 1 } } } };

test('checkRegionsVsPoints: 일치하면 통과, 어긋나면 실패', () => {
  assert.ok(checkRegionsVsPoints(regions, sets, { records: 5, dupExcluded: 2 }).every((c) => c.ok));
  const bad = { ...regions, nat: { ...regions.nat, open: { motel: 2 } } };
  assert.ok(checkRegionsVsPoints(bad, sets, { records: 5, dupExcluded: 2 }).some((c) => !c.ok));
  assert.ok(checkRegionsVsPoints(regions, sets, { records: 9, dupExcluded: 2 }).some((c) => !c.ok)); // 포인트 수 불일치
});

test('checkSurvival: 폐업일 없는 폐업 업소는 코호트 제외 규칙으로 재계산해 대조', () => {
  const now = new Date('2026-12-01');
  assert.ok(checkSurvival(regions, sets, now).ok);
  const bad = { nat: { surv: { motel: { n: 1, alive: 1 }, urban: { n: 2, alive: 1 } } } }; // 옛 방식(폐업일 없음=생존)
  assert.equal(checkSurvival(bad, sets, now).ok, false);
});

test('checkPercentRows: 합계 100%(±tol) 검사', () => {
  assert.ok(checkPercentRows('t', [[50, 50], [99.6, null]], 1).ok);
  assert.equal(checkPercentRows('t', [[50, 40]], 1).ok, false);
});

test('checkRadius: 카드 집계 = 전수 계산', () => {
  const licensedNear = () => ({ open: { 500: { motel: 1 }, 1000: { motel: 1 } } });
  const sidosNear = () => ['서울'];
  assert.ok(checkRadius({ sidosNear, licensedNear }, { sidos: {} }, sets, [['x', 37.5, 127]]).every((c) => c.ok));
  const wrong = () => ({ open: { 500: {}, 1000: {} } });
  assert.ok(checkRadius({ sidosNear, licensedNear: wrong }, { sidos: {} }, sets, [['x', 37.5, 127]]).some((c) => !c.ok));
});

test('checkRoomMix: 환산 합 = 객실 수', () => {
  assert.ok(checkRoomMix((n) => [n, 0, 0, 0, 0], [[20, 20, 20, 20, 20]], 30).ok);
  assert.equal(checkRoomMix((n) => [n - 1, 0, 0, 0, 0], [[20, 20, 20, 20, 20]], 5).ok, false);
});

test('checkSaturation: 추정 객실(roomsEst)이 남아 있거나 미기재 업소가 있는데 값 하나로 순위(pct)를 냈으면 실패', async () => {
  const { checkSaturation } = await import('../collector/verify-lib.mjs');
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, cov: 1, pctLo: 0.4, pctHi: 0.4 } } }).ok, true);
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, roomsEst: 20, cov: 0.9 } } }).ok, false); // 추정값 금지
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, cov: 1, pct: 0.4 } } }).ok, false); // 값 하나짜리 백분위(옛 형식)
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, cov: 0.9, nUnk: 3, pctLo: 0.4, pctHi: 0.5 } } }).ok, false); // 미기재가 있는데 객실 범위(rng)가 없음
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, cov: 1, pctLo: 0.6, pctHi: 0.5 } } }).ok, false); // 구간이 뒤집힘
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, cov: 0.9, nUnk: 3, hold: 'what' } } }).ok, false); // 모르는 보류 사유
  assert.equal(checkSaturation({ areaRooms: [], bySgg: { a: { rooms: 100, cov: 1, pctLo: 0.4, pctHi: 0.4 } } }).ok, false); // 면적 환산표가 남아 있음
});

test('checkRecent: 직전 5년 폐업·3년 개폐업(전국)이 지도 포인트 재계산과 같아야 한다', async () => {
  const { checkRecent } = await import('../collector/verify-lib.mjs');
  const idx = { cat: 0, status: 1, open: 2, close: 3 };
  const rows = [
    ['motel', 'closed', '2010-01-01', '2023-05-01'],
    ['motel', 'closed', '2010-01-01', '2019-05-01'],
    ['hotel', 'open', '2025-02-01', null],
  ];
  const sets = { 서울: { idx, rows } };
  const good = { nat: { recent: { asOf: '2026-12-03', closed5: { motel: 1 }, opens3: { hotel: 1 }, closes3: {} } } };
  assert.equal(checkRecent(good, sets).ok, true);
  const bad = { nat: { recent: { asOf: '2026-12-03', closed5: { motel: 2 }, opens3: { hotel: 1 }, closes3: {} } } };
  assert.equal(checkRecent(bad, sets).ok, false);
  assert.equal(checkRecent({ nat: {} }, sets).ok, true); // 구버전 집계(recent 없음)는 건너뜀
});

test('checkSaturation: 방문자 12개월 미만(demMonths)인데 백분위가 있거나 범위가 뒤집히면 실패', async () => {
  const { checkSaturation } = await import('../collector/verify-lib.mjs');
  const ok = { bySgg: { a: { rooms: 100, cov: 0.9, nUnk: 3, stayPct: 0.3, pctLo: 0.4, pctHi: 0.5, rng: { roomsLo: 103, roomsHi: 120, nUnk: 3 } }, b: { rooms: 50, cov: 0.9, nUnk: 2, demMonths: 4 } } };
  assert.equal(checkSaturation(ok).ok, true);
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, cov: 1, pctLo: 0.5, pctHi: 0.5, demMonths: 4 } } }).ok, false);
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, cov: 0.9, nUnk: 3, pctLo: 0.4, pctHi: 0.5, rng: { roomsLo: 130, roomsHi: 120, nUnk: 3 } } } }).ok, false);
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, cov: 0.9, nUnk: 3, pctLo: 0.4, pctHi: 0.5, rng: { roomsLo: 99, roomsHi: 120, nUnk: 3 } } } }).ok, false); // 하한이 신고 객실보다 작을 수 없음
});

test('checkSaturation: 비교 지역이 150곳 미만으로 무너지면 실패(방문자 자료의 한 달이 비었을 때 생기는 일)', async () => {
  const { checkSaturation } = await import('../collector/verify-lib.mjs');
  const bySgg = { a: { rooms: 100, cov: 1, pctLo: 0.4, pctHi: 0.4 } };
  assert.equal(checkSaturation({ poolSize: 248, bySgg }).ok, true);
  assert.equal(checkSaturation({ poolSize: 0, bySgg }).ok, false);
  assert.equal(checkSaturation({ bySgg }).ok, true); // poolSize가 없는 옛 형식은 건너뜀
});
