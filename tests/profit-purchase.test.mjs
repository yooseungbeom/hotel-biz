import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profit, purchaseReturn, seasonalRevenue } from '../web/js/profit-model.mjs';

const base = {
  rooms: 10, adr: 100000, occ: 0.6, fee: 0.2,
  rent: 3000000, labor: 2500000, fixed: 1500000, varCost: 10000,
  deposit: 50000000, capex: 100000000,
};

test('purchaseReturn: 매입가 없으면 null', () => {
  assert.equal(purchaseReturn(base), null);
  assert.equal(purchaseReturn({ ...base, purchasePrice: 0 }), null);
});

test('purchaseReturn: 매입 시 월세 0, 부대비용 포함 총투자 기준 수익률·회수기간', () => {
  const p = { ...base, purchasePrice: 1000000000, acqRate: 0.046 };
  const r = purchaseReturn(p);
  const own = profit({ ...p, rent: 0, deposit: 0 });
  assert.equal(r.monthlyNet, own.netAfterTax);
  assert.equal(r.acqCost, 46000000);
  assert.equal(r.totalInvest, 1000000000 + 46000000 + 100000000);
  assert.equal(r.yieldOnInvest, (own.netAfterTax * 12) / r.totalInvest);
  assert.equal(r.paybackYears, r.totalInvest / (own.netAfterTax * 12));
});

test('purchaseReturn: 대출이 있으면 이자 반영·자기자본 수익률', () => {
  const p = { ...base, purchasePrice: 1000000000, acqRate: 0, loan: 600000000, loanRate: 0.05 };
  const r = purchaseReturn(p);
  assert.equal(r.equity, 1000000000 + 100000000 - 600000000);
  assert.equal(r.equityYield, (r.monthlyNet * 12) / r.equity);
  assert.ok(r.monthlyNet < profit({ ...p, rent: 0, deposit: 0, loan: 0 }).netAfterTax); // 이자만큼 감소
});

test('purchaseReturn: 적자면 회수기간 null', () => {
  const r = purchaseReturn({ ...base, occ: 0.05, purchasePrice: 500000000 });
  assert.equal(r.paybackYears, null);
});

test('purchaseReturn: 부대비용률 기본 4.6%(취득세 등)', () => {
  const r = purchaseReturn({ ...base, purchasePrice: 1000000000 });
  assert.equal(r.acqCost, 46000000);
});

test('seasonalRevenue: 월별 가동률로 12개월 순익, 연간 합계', () => {
  const index = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, index: i === 7 ? 150 : 100 }));
  const s = seasonalRevenue(base, index);
  assert.equal(s.months.length, 12);
  assert.equal(s.months[7].occ, 90); // 60% × 1.5
  assert.equal(s.months[0].occ, 60);
  assert.equal(s.months[7].net, profit({ ...base, occ: 0.9 }).netAfterTax);
  assert.equal(s.annualNet, s.months.reduce((a, m) => a + m.net, 0));
  assert.equal(s.flatAnnualNet, profit(base).netAfterTax * 12);
});

test('seasonalRevenue: 적자 달 수와 가장 나쁜 달', () => {
  const index = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, index: i < 3 ? 20 : 120 }));
  const s = seasonalRevenue(base, index);
  assert.equal(s.lossMonths, s.months.filter((m) => m.net < 0).length);
  assert.ok(s.lossMonths >= 3);
  assert.equal(s.worst.net, Math.min(...s.months.map((m) => m.net)));
});
