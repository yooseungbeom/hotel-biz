import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSaturation, roomsByArea, roomCaps, SAT_MIN } from '../collector/saturation-lib.mjs';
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

test('roomsByArea: 도시민박 면적 구간별 신고 객실 중앙값(표본 5건 이상 구간만)', () => {
  const recs = [
    ...Array.from({ length: 5 }, () => ({ status: 'open', svc: 'foreign', rooms: 1, area: 30 })),
    ...Array.from({ length: 6 }, (_, i) => ({ status: 'open', svc: 'foreign', rooms: i < 4 ? 2 : 3, area: 70 })),
    ...Array.from({ length: 3 }, () => ({ status: 'open', svc: 'foreign', rooms: 3, area: 150 })), // 표본 부족
    { status: 'open', svc: 'lodging', rooms: 40, area: 30 }, // 도시민박 아님 → 제외
  ];
  const t = roomsByArea(recs);
  assert.deepEqual(t.find((b) => b.lo === 0), { lo: 0, hi: 40, n: 5, rooms: 1 });
  assert.deepEqual(t.find((b) => b.lo === 60), { lo: 60, hi: 85, n: 6, rooms: 2 });
  assert.equal(t.find((b) => b.lo === 120).rooms, null);
});

test('buildSaturation: 객실 미기재 도시민박은 면적 환산(추정)으로 따로 집계 — cov는 환산 포함, covObs는 신고만', () => {
  const regions = ['천안시 서북구', '공주시', '보령시', '아산시', '서산시', '논산시', '당진시', '홍성군', '예산군', '태안군', '부여군'];
  const records = regions.flatMap((s) => makeRecords(s, 10, 10));
  // 기준 표본: 30㎡ 도시민박 1실 × 5곳(신고)
  records.push(...Array.from({ length: 5 }, () => ({ status: 'open', svc: 'foreign', sido: '충남', sgg: '공주시', rooms: 1, area: 30 })));
  // 서천군: 숙박 2곳 신고(20실) + 도시민박 8곳 객실 미기재·면적 30㎡ → 환산 8실
  records.push(...makeRecords('서천군', 10, 2));
  records.push(...Array.from({ length: 8 }, () => ({ status: 'open', svc: 'foreign', sido: '충남', sgg: '서천군', rooms: null, area: 30 })));
  const sgg = Object.fromEntries([...regions, '서천군'].map((s, i) => [`충남|${s}`, node(1000 * (i + 1))]));
  const { bySgg, areaRooms } = buildSaturation(records, { months, sgg }, null);
  const e = bySgg['충남|서천군'];
  assert.equal(e.rooms, 28);
  assert.equal(e.roomsEst, 8);
  assert.equal(e.covObs, 0.2);
  assert.equal(e.cov, 1);
  assert.ok(e.pct != null); // 환산 객실 비중 8/28 < 50% → 비교 대상
  assert.ok(Array.isArray(areaRooms));
});

test('buildSaturation: 환산 객실이 절반을 넘으면 전국 비교(pct)에서 제외', () => {
  const regions = ['천안시 서북구', '공주시', '보령시', '아산시', '서산시', '논산시', '당진시', '홍성군', '예산군', '태안군', '부여군'];
  const records = regions.flatMap((s) => makeRecords(s, 10, 10));
  records.push(...Array.from({ length: 5 }, () => ({ status: 'open', svc: 'foreign', sido: '충남', sgg: '공주시', rooms: 1, area: 30 })));
  records.push(...Array.from({ length: 40 }, () => ({ status: 'open', svc: 'foreign', sido: '충남', sgg: '서천군', rooms: null, area: 30 })));
  records.push(...makeRecords('서천군', 10, 1)); // 신고 10실, 환산 40실
  const sgg = Object.fromEntries([...regions, '서천군'].map((s, i) => [`충남|${s}`, node(1000 * (i + 1))]));
  const { bySgg } = buildSaturation(records, { months, sgg }, null);
  assert.equal(bySgg['충남|서천군'].roomsEst, 40);
  assert.equal(bySgg['충남|서천군'].pct ?? null, null);
});

test('judge: 포화도에 환산 객실이 있으면 추정 비중을 문구로 공지', () => {
  const s = judge({ sat: { vpr: 100, pct: 0.5, cov: 0.9, covObs: 0.6, rooms: 200, roomsEst: 30 } }).signals.find((x) => x.id === 'sat');
  assert.ok(s.desc.includes('30실'));
  assert.ok(s.desc.includes('추정'));
});

test('roomCaps: 유형별 신고 객실 상위 5%(p95) — 표본 20건 미만 유형은 없음', () => {
  const recs = [
    ...Array.from({ length: 20 }, (_, i) => ({ status: 'open', svc: 'foreign', rooms: i < 19 ? 1 : 9 })),
    ...Array.from({ length: 5 }, () => ({ status: 'open', svc: 'hanok', rooms: 3 })),
  ];
  const c = roomCaps(recs);
  assert.equal(c.foreign.n, 20);
  assert.equal(c.foreign.p95, 1); // floor((20-1)*0.95)=18번째 → 1
  assert.equal(c.hanok, undefined);
});

test('buildSaturation: 보류 시군구는 미기재 업소를 1실~p95로 넣은 범위(rng)와 그 백분위 범위를 낸다', () => {
  const regions = ['천안시 서북구', '공주시', '보령시', '아산시', '서산시', '논산시', '당진시', '홍성군', '예산군', '태안군', '부여군'];
  const records = regions.flatMap((s) => makeRecords(s, 10, 10).map((r) => ({ ...r, svc: 'lodging' })));
  // 도시민박 상한 표본: 2실 × 20곳 → p95 = 2
  records.push(...Array.from({ length: 20 }, () => ({ status: 'open', svc: 'foreign', sido: '충남', sgg: '공주시', rooms: 2 })));
  // 서천군: 숙박 4곳 신고(40실) + 도시민박 6곳 객실·면적 모두 없음 → cov 0.4 보류, 범위 46~52실
  records.push(...makeRecords('서천군', 10, 4).map((r) => ({ ...r, svc: 'lodging' })));
  records.push(...Array.from({ length: 6 }, () => ({ status: 'open', svc: 'foreign', sido: '충남', sgg: '서천군', rooms: null })));
  const sgg = Object.fromEntries([...regions, '서천군'].map((s, i) => [`충남|${s}`, node(1000 * (i + 1))]));
  sgg['충남|서천군'] = node(100000); // 수요가 압도적 → 범위 양 끝 모두 상위
  const { bySgg, roomCaps: caps } = buildSaturation(records, { months, sgg }, null);
  const e = bySgg['충남|서천군'];
  assert.equal(e.pct ?? null, null);
  assert.equal(e.rng.roomsLo, 46);
  assert.equal(e.rng.roomsHi, 52);
  assert.equal(e.rng.nUnk, 6);
  assert.equal(e.rng.pctLo, 1);
  assert.equal(e.rng.pctHi, 1);
  assert.equal(caps.foreign.p95, 2);
  assert.equal(bySgg['충남|공주시'].rng, undefined); // 비교 대상은 범위 불필요
});

test('buildSaturation: 상한을 모르는 유형이 미기재면 범위를 내지 않는다', () => {
  const regions = ['천안시 서북구', '공주시', '보령시', '아산시', '서산시', '논산시', '당진시', '홍성군', '예산군', '태안군', '부여군'];
  const records = regions.flatMap((s) => makeRecords(s, 10, 10).map((r) => ({ ...r, svc: 'lodging' })));
  records.push(...makeRecords('서천군', 10, 4).map((r) => ({ ...r, svc: 'lodging' })));
  records.push(...Array.from({ length: 6 }, () => ({ status: 'open', svc: 'pension', sido: '충남', sgg: '서천군', rooms: null })));
  const sgg = Object.fromEntries([...regions, '서천군'].map((s, i) => [`충남|${s}`, node(1000 * (i + 1))]));
  const { bySgg } = buildSaturation(records, { months, sgg }, null);
  assert.equal(bySgg['충남|서천군'].rng, undefined);
});

test('judge: 보류 시군구라도 범위 양 끝 판정이 같으면 범위로 판정', () => {
  const s = judge({ sat: { vpr: 1000, pct: null, cov: 0.65, rooms: 3785, rng: { roomsLo: 3965, roomsHi: 5828, nUnk: 534, pctLo: 0.74, pctHi: 0.87, vprLo: 662, vprHi: 973 } } })
    .signals.find((x) => x.id === 'sat');
  assert.equal(s.level, 'good');
  assert.ok(s.value.includes('662') && s.value.includes('973'));
  assert.ok(s.desc.includes('534곳'));
  assert.ok(s.desc.includes('74~87%'));
  assert.deepEqual(s.band.range, [0.74, 0.87]);
});

test('judge: 범위가 판정 구간을 가로지르면 보류 + 범위 공지', () => {
  const s = judge({ sat: { vpr: 1000, pct: null, cov: 0.5, rooms: 100, rng: { roomsLo: 100, roomsHi: 300, nUnk: 50, pctLo: 0.2, pctHi: 0.6, vprLo: 10, vprHi: 30 } } })
    .signals.find((x) => x.id === 'sat');
  assert.equal(s.level, null);
  assert.ok(s.desc.includes('20~60%'));
  assert.ok(s.desc.includes('보류'));
});
