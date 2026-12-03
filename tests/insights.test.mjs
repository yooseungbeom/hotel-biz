import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomsDistribution, seasonIndex, seasonalOccupancy, demandMetrics, maskBefore, hasVisitorData, subtractNodes } from '../web/js/insights.mjs';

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

// ── 2026-12-03: 신설 행정구역은 방문자 자료가 일부 달에만 있다(없는 달은 0으로 들어옴) ──
const M24 = Array.from({ length: 24 }, (_, i) => `${2024 + Math.floor((10 + i) / 12)}-${String(((10 + i) % 12) + 1).padStart(2, '0')}`); // 2024-11 ~ 2026-10
const nodeFrom = (firstIdx, out = 1000) => ({
  local: M24.map((_, i) => (i >= firstIdx ? 500 : 0)), out: M24.map((_, i) => (i >= firstIdx ? out : 0)), frgn: M24.map((_, i) => (i >= firstIdx ? 100 : 0)),
});

test('seasonIndex: 자료가 없는 달(0)은 평균에 넣지 않고, 열두 달이 다 채워지지 않으면 지수를 내지 않는다', () => {
  assert.equal(seasonIndex({ months: M24, ...nodeFrom(20) }), null); // 최근 4개월뿐
  assert.equal(seasonIndex({ months: M24, ...nodeFrom(15) }), null); // 9개월
  const full = seasonIndex({ months: M24, ...nodeFrom(0) });
  assert.equal(full.length, 12);
  assert.ok(full.every((m) => m.index === 100));
  // 13개월 자료(열두 달 모두 한 번 이상): 있는 달만으로 평균 — 0으로 채워진 앞 달 때문에 반토막 나지 않는다
  const thirteen = seasonIndex({ months: M24, ...nodeFrom(11) });
  assert.ok(thirteen.every((m) => m.index === 100));
});

test('demandMetrics: 자료가 있는 달만 쓰고, 열두 달이 안 되면 전년 비교를 내지 않는다', () => {
  const full = demandMetrics(nodeFrom(0), 24);
  assert.deepEqual([full.months12, full.partial], [12, false]);
  assert.equal(full.last12, 12 * 1600);
  assert.equal(full.yoy, 0);
  assert.equal(Math.round(full.outRatio * 1000), 688); // (1000+100)/1600
  const four = demandMetrics(nodeFrom(20), 24, M24);
  assert.deepEqual([four.months12, four.partial], [4, true]);
  assert.equal(four.last12, 4 * 1600); // 있는 4개월 합
  assert.equal(four.yoy, null);
  assert.equal(four.frgnYoy, null);
  assert.equal(Math.round(four.outRatio * 1000), 688);
  assert.equal(four.since, '2026-07');
  // 지난해 창이 덜 찬 경우(자료 15개월)도 전년 비교 불가
  assert.equal(demandMetrics(nodeFrom(9), 24).yoy, null);
  // 최근 달에 자료가 없는 폐지 구역은 null
  const gone = { local: M24.map((_, i) => (i < 20 ? 500 : 0)), out: M24.map((_, i) => (i < 20 ? 1000 : 0)), frgn: M24.map(() => 0) };
  assert.equal(demandMetrics(gone, 24, M24), null);
});

test('maskBefore: 집계 기준이 바뀐 달 앞의 자료는 없는 달(0)로 가린다 — 원본은 건드리지 않음', () => {
  const months = ['2026-05', '2026-06', '2026-07', '2026-08'];
  const node = { local: [10, 11, 12, 13], out: [5, 6, 3, 4], frgn: [1, 1, 1, 1] };
  const m = maskBefore(node, months, '2026-07');
  assert.deepEqual(m, { local: [0, 0, 12, 13], out: [0, 0, 3, 4], frgn: [0, 0, 1, 1] });
  assert.deepEqual(node.out, [5, 6, 3, 4]);
  assert.equal(hasVisitorData(m, 1), false);
  assert.equal(hasVisitorData(m, 2), true);
});

test('maskBefore: 전환 월이 없거나 창 밖이면 그대로 돌려준다', () => {
  const months = ['2026-05', '2026-06'];
  const node = { local: [1, 2], out: [3, 4], frgn: [5, 6] };
  assert.equal(maskBefore(node, months, null), node);
  assert.equal(maskBefore(node, months, '2024-01'), node); // 창보다 앞 — 가릴 달 없음
  assert.equal(maskBefore(null, months, '2026-06'), null);
});

test('demandMetrics: 검산용 원자료 합계(외지인+외국인·외국인·앞 12개월)를 함께 돌려준다', () => {
  const months = Array.from({ length: 24 }, (_, i) => `${2024 + Math.floor((10 + i) / 12)}-${String(((10 + i) % 12) + 1).padStart(2, '0')}`);
  const node = { local: months.map(() => 500), out: months.map((_, i) => (i < 12 ? 800 : 1000)), frgn: months.map((_, i) => (i < 12 ? 50 : 100)) };
  const d = demandMetrics(node, 24, months);
  assert.equal(d.last12, 12 * 1600);
  assert.equal(d.out12, 12 * 1100); // 외지인+외국인
  assert.equal(d.frgn12, 12 * 100);
  assert.equal(d.prev12, 12 * 1350);
  assert.equal(d.frgnPrev12, 12 * 50);
  // 앞 12개월이 덜 차면 비교용 합계는 내지 않는다
  const part = demandMetrics({ local: months.map((_, i) => (i < 6 ? 0 : 500)), out: months.map((_, i) => (i < 6 ? 0 : 1000)), frgn: months.map(() => 0) }, 24, months);
  assert.equal(part.prev12, null);
  assert.equal(part.frgnPrev12, null);
});

test('subtractNodes: 한 노드에서 다른 노드들을 달별로 뺀다(집계 단위가 바뀐 시·도를 전국에서 빼고 같은 기준끼리 비교하려고) — 원본은 그대로', () => {
  const nat = { local: [100, 110], out: [50, 60], frgn: [5, 6] };
  const a = { local: [10, 11], out: [5, 6], frgn: [1, 1] };
  const b = { local: [1, 1], out: [1, 1], frgn: [0, 0] };
  assert.deepEqual(subtractNodes(nat, [a, b]), { local: [89, 98], out: [44, 53], frgn: [4, 5] });
  assert.deepEqual(nat.local, [100, 110]);
  assert.equal(subtractNodes(nat, []), nat);
  assert.equal(subtractNodes(null, [a]), null);
});
