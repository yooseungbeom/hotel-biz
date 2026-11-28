import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profit, sensitivity, DAYS_PER_MONTH } from '../web/js/profit-model.mjs';

const base = {
  rooms: 10, adr: 70000, occ: 0.6, fee: 0.15,
  rent: 3000000, labor: 2500000, fixed: 1500000, varCost: 10000,
  deposit: 50000000, capex: 100000000,
};

test('월 매출·순익 계산', () => {
  const r = profit(base);
  const soldNights = 10 * DAYS_PER_MONTH * 0.6; // 182.4
  assert.ok(Math.abs(r.grossRevenue - soldNights * 70000) < 1e-6);
  const expectedNet = soldNights * 70000 * 0.85 - soldNights * 10000 - 7000000;
  assert.ok(Math.abs(r.netMonthly - expectedNet) < 1e-6);
});

test('손익분기 가동률: 그 가동률로 돌리면 순익 0', () => {
  const r = profit(base);
  assert.ok(r.bepOcc > 0 && r.bepOcc < 1, `bepOcc=${r.bepOcc}`);
  const atBep = profit({ ...base, occ: r.bepOcc });
  assert.ok(Math.abs(atBep.netMonthly) < 1, `net=${atBep.netMonthly}`);
});

test('손익분기 요금: 그 요금이면 순익 0', () => {
  const r = profit(base);
  const atBep = profit({ ...base, adr: r.bepAdr });
  assert.ok(Math.abs(atBep.netMonthly) < 1);
});

test('연 수익률 = 월순익×12 ÷ 총투자', () => {
  const r = profit(base);
  assert.ok(Math.abs(r.annualReturn - (r.netMonthly * 12) / 150000000) < 1e-9);
});

test('마진이 음수면 손익분기 가동률 없음(null)', () => {
  const r = profit({ ...base, adr: 10000, varCost: 20000 });
  assert.equal(r.bepOcc, null);
});

test('적자면 회수기간 null', () => {
  const r = profit({ ...base, occ: 0.1 });
  assert.ok(r.netMonthly < 0);
  assert.equal(r.paybackMonths, null);
});

test('민감도 그리드 모양과 단조성', () => {
  const g = sensitivity(base, [0.4, 0.6, 0.8], [50000, 70000, 90000]);
  assert.equal(g.length, 3);
  assert.equal(g[0].length, 3);
  assert.ok(g[2][2] > g[0][0], '가동률·요금이 오르면 순익 증가');
});
