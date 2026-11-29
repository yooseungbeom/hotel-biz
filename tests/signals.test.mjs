import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge } from '../web/js/signals.mjs';

const levelOf = (res, id) => res.signals.find((s) => s.id === id)?.level;

test('judge: 모두 양호하면 종합 긍정', () => {
  const r = judge({ closureRate: 0.08, survival: 0.82, survN: 100, netRatio: 0.02, yoy: 0.08, outRatio: 0.6 });
  assert.equal(r.overall, 'good');
  assert.equal(levelOf(r, 'closure'), 'good');
  assert.equal(levelOf(r, 'demand'), 'good');
});

test('judge: 위험 신호 다수면 종합 부정', () => {
  const r = judge({ closureRate: 0.3, survival: 0.45, survN: 100, netRatio: 0.2, yoy: -0.1, outRatio: 0.2 });
  assert.equal(r.overall, 'bad');
  assert.equal(levelOf(r, 'supply'), 'warn'); // 공급 급증은 주의
});

test('judge: 생존율 표본 부족이면 판정 보류', () => {
  const r = judge({ closureRate: 0.1, survival: 0.9, survN: 5, netRatio: 0, yoy: null, outRatio: null });
  assert.equal(levelOf(r, 'survival'), null);
  assert.ok(r.overall); // 나머지 지표로는 판정
});

test('judge: 모든 자료 없으면 종합 null', () => {
  const r = judge({ closureRate: null, survival: null, survN: 0, netRatio: null, yoy: null, outRatio: null });
  assert.equal(r.overall, null);
  assert.equal(r.label, '자료 부족');
});

test('judge: 외국인 방문 비중 → 신호 (전년 증감 동봉)', () => {
  const base = { closureRate: null, survival: null, survN: 0, netRatio: null, yoy: null, outRatio: null };
  const good = judge({ ...base, frgnRatio: 0.05, frgnYoy: 0.2 });
  const bad = judge({ ...base, frgnRatio: 0.001 });
  const none = judge({ ...base, frgnRatio: null });
  const g = good.signals.find((s) => s.id === 'frgn');
  assert.equal(g.level, 'good');
  assert.equal(g.value, '5.0%');
  assert.ok(g.desc.includes('+20.0%')); // 전년 대비
  assert.equal(bad.signals.find((s) => s.id === 'frgn').level, 'bad');
  assert.equal(none.signals.find((s) => s.id === 'frgn').level, null);
});

test('judge: 공급 축소는 주의 신호', () => {
  const r = judge({ closureRate: 0.15, survival: 0.65, survN: 50, netRatio: -0.1, yoy: 0, outRatio: 0.4 });
  assert.equal(levelOf(r, 'supply'), 'warn');
  assert.equal(r.overall, 'warn');
});
