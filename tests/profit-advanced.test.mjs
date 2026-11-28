import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profit, DAYS_PER_MONTH } from '../web/js/profit-model.mjs';

const base = {
  rooms: 10, adr: 100000, occ: 0.6, fee: 0.2,
  rent: 3000000, labor: 2500000, fixed: 1500000, varCost: 10000,
  deposit: 50000000, capex: 100000000,
};

test('상세값 없으면 기존 계산과 동일 (세금·이자 0)', () => {
  const r = profit(base);
  assert.equal(r.interest, 0);
  assert.equal(r.tax, 0);
  assert.equal(r.netAfterTax, r.netMonthly);
  assert.equal(r.equity, r.totalInvest);
});

test('직예약 비중만큼 OTA 수수료 감소', () => {
  const full = profit(base);
  const half = profit({ ...base, directShare: 0.5 });
  assert.ok(Math.abs(half.feeCost - full.feeCost / 2) < 1e-6);
  assert.ok(half.netMonthly > full.netMonthly);
  assert.ok(half.bepOcc < full.bepOcc); // 공헌이익 커져 손익분기 가동률 하락
});

test('대출이자 = 대출금×연금리÷12, 비용·손익분기에 반영', () => {
  const r = profit({ ...base, loan: 120000000, loanRate: 0.06 });
  assert.equal(r.interest, 600000);
  assert.equal(r.netMonthly, profit(base).netMonthly - 600000);
  assert.ok(r.bepOcc > profit(base).bepOcc);
});

test('세율은 양의 순익에만, 수익률·회수는 세후 기준', () => {
  const r = profit({ ...base, taxRate: 0.2 });
  assert.ok(Math.abs(r.tax - r.netMonthly * 0.2) < 1e-6);
  assert.ok(Math.abs(r.netAfterTax - r.netMonthly * 0.8) < 1e-6);
  assert.ok(Math.abs(r.paybackMonths - base.capex / r.netAfterTax) < 1e-6);
  // 적자면 세금 0
  const loss = profit({ ...base, occ: 0.1, taxRate: 0.2 });
  assert.ok(loss.netMonthly < 0);
  assert.equal(loss.tax, 0);
});

test('대출 시 수익률은 자기자본 대비', () => {
  const r = profit({ ...base, loan: 50000000 });
  assert.equal(r.equity, 100000000);
  assert.ok(Math.abs(r.annualReturn - (r.netAfterTax * 12) / 100000000) < 1e-9);
});

test('손익분기 가동률 검산: 이자·직예약 포함해도 그 가동률에서 순익 0', () => {
  const p = { ...base, directShare: 0.3, loan: 80000000, loanRate: 0.05 };
  const { bepOcc } = profit(p);
  const atBep = profit({ ...p, occ: bepOcc });
  assert.ok(Math.abs(atBep.netMonthly) < 1); // 원 단위 오차
});
