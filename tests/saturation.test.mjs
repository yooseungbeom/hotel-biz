import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSaturation, SAT_MIN } from '../collector/saturation-lib.mjs';
import { judge, TH } from '../web/js/signals.mjs';

const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);
const node = (out) => ({ local: months.map(() => 1000), out: months.map(() => out), frgn: months.map(() => 0) });

function makeRecords(sgg, rooms, n) {
  return Array.from({ length: n }, () => ({ status: 'open', sido: '충남', sgg, rooms }));
}

test('buildSaturation: 수요/객실 비율과 백분위', () => {
  const records = [
    ...makeRecords('천안시 서북구', 10, 10), // 객실 100
    ...makeRecords('공주시', 10, 10), // 객실 100
    ...makeRecords('보령시', 10, 10), // 객실 100
    { status: 'closed', sido: '충남', sgg: '천안시 서북구', rooms: 500 }, // 폐업 제외
  ];
  const visitors = {
    months,
    sgg: { '충남|천안시 서북구': node(5000), '충남|공주시': node(20000), '충남|보령시': node(80000) },
  };
  const { bySgg } = buildSaturation(records, visitors, null);
  assert.equal(bySgg['충남|천안시 서북구'].rooms, 100);
  assert.equal(bySgg['충남|천안시 서북구'].dem, 5000);
  assert.equal(bySgg['충남|천안시 서북구'].vpr, 50);
  assert.equal(bySgg['충남|보령시'].vpr, 800);
  // 백분위 모집단 3곳뿐(10 미만)이면 pct 생략
  assert.equal(bySgg['충남|천안시 서북구'].pct ?? null, null);
});

test('buildSaturation: 숙박 비중 보정과 시도 폴백', () => {
  const records = makeRecords('공주시', 10, 10);
  const visitors = { months, sgg: { '충남|공주시': node(10000) } };
  const withStay = buildSaturation(records, visitors, { bySgg: { '충남|공주시': 50 }, bySido: {} });
  assert.equal(withStay.bySgg['충남|공주시'].dem, 5000); // 10000 × 50%
  assert.equal(withStay.bySgg['충남|공주시'].stay, 50);
  const fallback = buildSaturation(records, visitors, { bySgg: {}, bySido: { 충남: 80 } });
  assert.equal(fallback.bySgg['충남|공주시'].dem, 8000); // 시도 비중 폴백
});

test('judge: 포화도 백분위 → 신호', () => {
  const base = { closureRate: null, survival: null, survN: 0, netRatio: null, yoy: null, outRatio: null };
  const good = judge({ ...base, sat: { vpr: 120, pct: 0.9 } });
  const bad = judge({ ...base, sat: { vpr: 8, pct: 0.1 } });
  const none = judge({ ...base, sat: null });
  const gs = good.signals.find((s) => s.id === 'sat');
  const bs = bad.signals.find((s) => s.id === 'sat');
  assert.equal(gs.level, 'good');
  assert.ok(gs.desc.includes('상위 10%'));
  assert.equal(bs.level, 'bad');
  assert.ok(bs.desc.includes('하위 10%'));
  assert.equal(none.signals.find((s) => s.id === 'sat').level, null);
  assert.ok(TH.saturation.good > TH.saturation.bad);
});

test('SAT_MIN 상수 노출', () => {
  assert.ok(SAT_MIN.rooms > 0 && SAT_MIN.places > 0);
});

test('buildSaturation: 객실 수 신고율(cov) 기록 — 신고율 70% 미만은 백분위에서 빼고 pct 없음', () => {
  const regions = ['천안시 서북구', '공주시', '보령시', '아산시', '서산시', '논산시', '당진시', '홍성군', '예산군', '태안군', '부여군'];
  const records = regions.flatMap((s) => makeRecords(s, 10, 10)); // 모두 신고율 100%
  // 서천군: 10곳 중 2곳만 객실 수 신고 → 객실 20실로 잡혀 수요가 부풀려짐
  records.push(...makeRecords('서천군', 10, 2), ...makeRecords('서천군', null, 8));
  const sgg = Object.fromEntries([...regions, '서천군'].map((s, i) => [`충남|${s}`, node(1000 * (i + 1))]));
  const { bySgg, poolSize } = buildSaturation(records, { months, sgg }, null);
  assert.equal(bySgg['충남|서천군'].cov, 0.2);
  assert.equal(bySgg['충남|서천군'].pct ?? null, null);
  assert.equal(bySgg['충남|공주시'].cov, 1);
  assert.equal(poolSize, regions.length);
});

test('judge: 포화도 신고율 낮음 → 판정 보류 + 사유', () => {
  const r = judge({ sat: { vpr: 900, pct: null, cov: 0.2 } });
  const s = r.signals.find((x) => x.id === 'sat');
  assert.equal(s.level, null);
  assert.ok(s.desc.includes('20%'));
  assert.ok(s.desc.includes('보류'));
});
