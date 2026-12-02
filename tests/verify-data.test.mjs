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

test('checkSaturation: 추정 객실이 전체보다 많거나 기준 미달인데 pct가 있으면 실패', async () => {
  const { checkSaturation } = await import('../collector/verify-lib.mjs');
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, roomsEst: 20, cov: 0.9, covObs: 0.5, pct: 0.4 } } }).ok, true);
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, roomsEst: 120, cov: 0.9 } } }).ok, false);
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, roomsEst: 60, cov: 0.9, pct: 0.4 } } }).ok, false);
  assert.equal(checkSaturation({ bySgg: { a: { rooms: 100, cov: 0.5, pct: 0.4 } } }).ok, false);
});
