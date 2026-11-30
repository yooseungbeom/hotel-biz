import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomsDistribution, seasonIndex, seasonalOccupancy } from '../web/js/insights.mjs';

// ── 객실 수 분포 ─────────────────────────────────────────────
test('roomsDistribution: 선택 업종 합산, 구간별 개수·비율, 최빈 구간', () => {
  const agg = { roomsHist: { motel: { r10: 40, r20: 43, r30: 24 }, hotel: { r30: 5, r51: 4 } } };
  const d = roomsDistribution(agg, ['motel', 'hotel']);
  assert.equal(d.total, 116);
  assert.deepEqual(d.rows.map((r) => r.n), [40, 43, 29, 0, 4]);
  assert.equal(d.rows[1].pct, Math.round((43 / 116) * 1000) / 10);
  assert.equal(d.mode.id, 'r20');
});

test('roomsDistribution: 데이터 없으면 total 0, mode null', () => {
  const d = roomsDistribution({}, ['motel']);
  assert.equal(d.total, 0);
  assert.equal(d.mode, null);
});

test('roomsDistribution: 내 객실 수가 속한 구간과 그보다 큰 업소 비율', () => {
  const agg = { roomsHist: { motel: { r10: 10, r20: 20, r30: 30, r50: 30, r51: 10 } } };
  const d = roomsDistribution(agg, ['motel'], 30);
  assert.equal(d.mine.id, 'r30');
  assert.equal(d.largerPct, 40); // r50+r51 = 40/100
});

// ── 성수기 지수 ─────────────────────────────────────────────
const months = [];
for (let y = 2024; y <= 2026; y++) for (let m = 1; m <= 12; m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
const series = (fn) => months.map((ym) => fn(Number(ym.slice(5))));

test('seasonIndex: 외지인+외국인 기준, 같은 달 평균, 연평균 100', () => {
  // 8월만 2배, 나머지 1 → 연평균 = 13/12, 8월 지수 = 2/(13/12)*100
  const v = { months, out: series((m) => (m === 8 ? 200 : 100)), frgn: series(() => 0), local: series(() => 9999) };
  const s = seasonIndex(v);
  assert.equal(s.length, 12);
  assert.equal(s[7].month, 8);
  assert.equal(s[7].index, Math.round((200 / (1300 / 12)) * 100));
  assert.equal(s[0].index, Math.round((100 / (1300 / 12)) * 100));
  const avg = s.reduce((a, x) => a + x.index, 0) / 12;
  assert.ok(Math.abs(avg - 100) <= 1);
});

test('seasonIndex: 성수기·비수기 플래그(110 이상/90 이하)', () => {
  const v = { months, out: series((m) => (m === 8 ? 200 : m === 1 ? 60 : 100)), frgn: series(() => 0) };
  const s = seasonIndex(v);
  assert.equal(s[7].tier, 'peak');
  assert.equal(s[0].tier, 'low');
  assert.equal(s[4].tier, 'mid');
});

test('seasonIndex: 데이터가 12개월 미만이면 null', () => {
  assert.equal(seasonIndex({ months: months.slice(0, 6), out: [1, 1, 1, 1, 1, 1], frgn: [0, 0, 0, 0, 0, 0] }), null);
});

test('seasonalOccupancy: 기본 가동률 × 지수/100, 상한 95%, 하한 5%', () => {
  const idx = [{ month: 1, index: 50 }, { month: 8, index: 200 }, { month: 5, index: 100 }];
  assert.deepEqual(seasonalOccupancy(60, idx).map((x) => x.occ), [30, 95, 60]);
  assert.deepEqual(seasonalOccupancy(4, [{ month: 1, index: 50 }]).map((x) => x.occ), [5]);
});
