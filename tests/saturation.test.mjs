import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as satLib from '../collector/saturation-lib.mjs';
import { buildSaturation, roomBounds, boundsOf, SAT_MIN } from '../collector/saturation-lib.mjs';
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
  assert.equal(bySgg['충남|천안시 서북구'].pctLo ?? null, null);
  assert.equal(bySgg['충남|천안시 서북구'].pct, undefined); // 값 하나짜리 백분위 필드는 더 쓰지 않는다
});

test('buildSaturation: 숙박 비중 지수는 곱하지 않는다 — 값과 전국 순위(stayPct)만 함께 싣는다', () => {
  // 2026-12-03 확인: 관광공사 '숙박 비중'(2102)은 퍼센트가 아니라 월마다 다시 표준화하는 상대 지수(전국 50~154)
  const regions = ['천안시 서북구', '공주시', '보령시', '아산시', '서산시', '논산시', '당진시', '홍성군', '예산군', '태안군', '부여군'];
  const records = regions.flatMap((r) => makeRecords(r, 10, 10));
  const sgg = Object.fromEntries(regions.map((r, i) => [`충남|${r}`, node(1000 * (i + 1))]));
  const stay = { bySgg: Object.fromEntries(regions.map((r, i) => [`충남|${r}`, 50 + i * 5])), bySido: {} };
  const { bySgg } = buildSaturation(records, { months, sgg }, stay);
  assert.equal(bySgg['충남|공주시'].dem, 2000); // 지수 55가 있어도 수요는 방문자 그대로
  assert.equal(bySgg['충남|공주시'].vpr, 20);
  assert.equal(bySgg['충남|공주시'].stay, 55);
  assert.equal(bySgg['충남|천안시 서북구'].stayPct, 0); // 지수가 가장 낮음
  assert.equal(bySgg['충남|부여군'].stayPct, 0.91); // 11곳 중 10곳이 더 낮음
  // 시군구 지수가 없으면 시도 지수로 채우지 않는다(다른 단위의 지수를 섞지 않음)
  const none = buildSaturation(records, { months, sgg }, { bySgg: {}, bySido: { 충남: 80 } });
  assert.equal(none.bySgg['충남|공주시'].stay ?? null, null);
  assert.equal(none.bySgg['충남|공주시'].dem, 2000);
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

test('buildSaturation: 객실 수 신고율(cov) 기록 — 미기재 업소가 있는데 객실 30실 미만이면 보류', () => {
  const regions = ['천안시 서북구', '공주시', '보령시', '아산시', '서산시', '논산시', '당진시', '홍성군', '예산군', '태안군', '부여군'];
  const records = regions.flatMap((s) => makeRecords(s, 10, 10)); // 모두 신고율 100%
  // 서천군: 10곳 중 2곳만 객실 수 신고 → 객실 20실로 잡혀 수요가 부풀려짐
  records.push(...makeRecords('서천군', 10, 2), ...makeRecords('서천군', null, 8));
  const sgg = Object.fromEntries([...regions, '서천군'].map((s, i) => [`충남|${s}`, node(1000 * (i + 1))]));
  const { bySgg, poolSize } = buildSaturation(records, { months, sgg }, null);
  assert.equal(bySgg['충남|서천군'].cov, 0.2);
  assert.equal(bySgg['충남|서천군'].rooms, 20); // 객실 합은 신고값만
  assert.equal(bySgg['충남|서천군'].nUnk, 8);
  assert.equal(bySgg['충남|서천군'].pctLo ?? null, null);
  assert.equal(bySgg['충남|서천군'].hold, 'small'); // 신고 20실 + 미기재 8곳 최소 8실 = 28실 < 30실 → 범위도 내지 않음
  assert.equal(bySgg['충남|공주시'].cov, 1);
  assert.equal(bySgg['충남|공주시'].nUnk, undefined);
  assert.equal(poolSize, regions.length);
});

test('judge: 포화도 신고율 낮음 → 판정 보류 + 사유', () => {
  const r = judge({ sat: { vpr: 900, pct: null, cov: 0.2 } });
  const s = r.signals.find((x) => x.id === 'sat');
  assert.equal(s.level, null);
  assert.ok(s.desc.includes('20%'));
  assert.ok(s.desc.includes('보류'));
});

test('포화도에는 추정값을 쓰지 않는다 — 면적으로 객실을 환산하던 기능은 없다', () => {
  assert.equal(satLib.roomsByArea, undefined);
  assert.equal(satLib.EST_MAX_SHARE, undefined);
});

test('buildSaturation: 객실 미기재 업소는 추정하지 않는다 — 면적이 있어도 객실 합은 신고값 그대로', () => {
  const regions = ['천안시 서북구', '공주시', '보령시', '아산시', '서산시', '논산시', '당진시', '홍성군', '예산군', '태안군', '부여군'];
  const records = regions.flatMap((s) => makeRecords(s, 10, 10));
  // 서천군: 숙박 2곳 신고(20실) + 도시민박 8곳 객실 미기재·면적 30㎡
  records.push(...makeRecords('서천군', 10, 2));
  records.push(...Array.from({ length: 8 }, () => ({ status: 'open', svc: 'foreign', cat: 'urban', sido: '충남', sgg: '서천군', rooms: null, area: 30 })));
  const sgg = Object.fromEntries([...regions, '서천군'].map((s, i) => [`충남|${s}`, node(1000 * (i + 1))]));
  const out = buildSaturation(records, { months, sgg }, null);
  const e = out.bySgg['충남|서천군'];
  assert.equal(e.rooms, 20);
  assert.equal(e.roomsEst, undefined);
  assert.equal(e.covObs, undefined);
  assert.equal(e.cov, 0.2); // 객실 수를 신고한 업소 비율
  assert.equal(e.nUnk, 8);
  assert.equal(e.hold, 'unbounded'); // 도시민박 신고 표본이 없어 상한을 정할 근거가 없음 → 순위를 내지 않는다
  assert.equal(e.pctLo ?? null, null);
  assert.equal(out.areaRooms, undefined);
});

test('buildSaturation: 비교 분포에는 신고율과 관계없이 전 시군구를 넣고, 객실 수 불확실성은 내 지역·비교 지역 모두 범위로 반영한다', () => {
  const records = baseRecs(); // 11곳 × 100실, 방문자 1,000~11,000 → 객실당 10~110
  records.push(...Array.from({ length: 20 }, () => ({ status: 'open', svc: 'foreign', cat: 'urban', sido: '경기', sgg: '가평군', rooms: 2 }))); // 도시민박 상한 표본(p95 2실) — 방문자 자료 없는 지역
  // 서천군: 숙박 4곳 신고(40실) + 도시민박 6곳 미기재 → 신고율 0.4, 객실 46~52실, 방문자 2,400 → 객실당 46.2~52.2
  records.push(...makeRecords('서천군', 10, 4).map((r) => ({ ...r, svc: 'lodging', cat: 'motel' })));
  records.push(...Array.from({ length: 6 }, () => ({ status: 'open', svc: 'foreign', cat: 'urban', sido: '충남', sgg: '서천군', rooms: null })));
  const { bySgg, poolSize } = buildSaturation(records, { months, sgg: baseSgg({ '충남|서천군': node(2400) }) }, null);
  assert.equal(poolSize, 12); // 신고율 0.4인 서천군도 비교 분포에 들어간다
  const e = bySgg['충남|서천군'];
  assert.equal(e.cov, 0.4);
  assert.deepEqual([e.rng.roomsLo, e.rng.roomsHi, e.rng.vprLo, e.rng.vprHi], [46, 52, 46, 52]);
  assert.equal(e.vpr, Math.round((2400 / 46) * 10) / 10); // 대표 값은 최소 객실 기준
  // 서천군: 확실히 아래 4곳(10·20·30·40) ~ 아래일 수 있는 5곳(+ 서산시 50) → 12곳 중 33~42%
  assert.deepEqual([e.pctLo, e.pctHi], [0.33, 0.42]);
  // 서산시(객실당 50, 미기재 없음)도 서천군이 위인지 아래인지 확정할 수 없어 33~42%
  const s = bySgg['충남|서산시'];
  assert.equal(s.rng, undefined);
  assert.deepEqual([s.pctLo, s.pctHi], [0.33, 0.42]);
  // 아산시(객실당 40)는 서천군 범위와 겹치지 않아 한 값
  assert.deepEqual([bySgg['충남|아산시'].pctLo, bySgg['충남|아산시'].pctHi], [0.25, 0.25]);
  assert.equal(e.pct, undefined);
});

test('buildSaturation: 미기재 업소가 있는데 업소 5곳 미만·객실 30실 미만이면 범위도 내지 않고 보류(small)', () => {
  const records = baseRecs();
  records.push(...Array.from({ length: 20 }, () => ({ status: 'open', svc: 'foreign', cat: 'urban', sido: '충남', sgg: '공주시', rooms: 2 })));
  records.push(...makeRecords('청양군', 10, 2).map((r) => ({ ...r, svc: 'lodging', cat: 'motel' }))); // 신고 20실
  records.push({ status: 'open', svc: 'foreign', cat: 'urban', sido: '충남', sgg: '청양군', rooms: null });
  const { bySgg } = buildSaturation(records, { months, sgg: baseSgg({ '충남|청양군': node(5000) }) }, null);
  const e = bySgg['충남|청양군'];
  assert.equal(e.rng, undefined);
  assert.equal(e.pctLo ?? null, null);
  assert.equal(e.hold, 'small');
});

test('buildSaturation: 신고 객실이 하나도 없어도 미기재 업소의 범위로 항목을 낸다(관광펜션만 있는 지역 등)', () => {
  const records = baseRecs();
  records.push(...Array.from({ length: 40 }, () => ({ status: 'open', svc: 'pension', cat: 'stay', sido: '강원', sgg: '평창군', rooms: null }))); // 법정 상한 30실
  const { bySgg } = buildSaturation(records, { months, sgg: baseSgg({ '강원|평창군': node(60000) }) }, null);
  const e = bySgg['강원|평창군'];
  assert.equal(e.rooms, 0);
  assert.equal(e.cov, 0);
  assert.deepEqual([e.rng.roomsLo, e.rng.roomsHi, e.rng.nUnk], [40, 1200, 40]);
});

// ── 객실 수 미기재 업소의 하한·상한 (추정값 대신 범위로 판정) ──
const R11 = ['천안시 서북구', '공주시', '보령시', '아산시', '서산시', '논산시', '당진시', '홍성군', '예산군', '태안군', '부여군'];
const baseRecs = () => R11.flatMap((r) => makeRecords(r, 10, 10).map((x) => ({ ...x, svc: 'lodging', cat: 'motel' })));
const baseSgg = (extra = {}) => ({ ...Object.fromEntries(R11.map((r, i) => [`충남|${r}`, node(1000 * (i + 1))])), ...extra });

test('roomBounds: 업종·분류별 신고 객실 상위 5%(표본 20곳 이상), 객실당 면적 하위 5%', () => {
  const recs = [
    ...Array.from({ length: 20 }, (_, i) => ({ status: 'open', svc: 'foreign', cat: 'urban', rooms: i < 19 ? 1 : 9, area: 40 })),
    ...Array.from({ length: 5 }, () => ({ status: 'open', svc: 'hanok', cat: 'stay', rooms: 3 })),
    ...Array.from({ length: 20 }, () => ({ status: 'open', svc: 'tourist', cat: 'hostel', rooms: 10, area: 200 })),
  ];
  const B = roomBounds(recs);
  assert.deepEqual(B.caps['foreign/urban'], { n: 20, p95: 1 });
  assert.deepEqual(B.caps.foreign, { n: 20, p95: 1 }); // 업종 전체 상한도 함께
  assert.equal(B.caps['hanok/stay'], undefined); // 표본 부족
  assert.deepEqual(B.areaPerRoom.tourist, { n: 20, p5: 20 });
});

test('boundsOf: 법정 기준이 있으면 그 값 — 관광펜션 30실 이하, 관광호텔 30실 이상, 소형호텔 20~29실', () => {
  const B = { caps: { 'tourist/hotel': { n: 100, p95: 340 }, 'tourist/hostel': { n: 100, p95: 38 }, 'foreign/urban': { n: 100, p95: 4 } }, areaPerRoom: { tourist: { n: 100, p5: 20 } } };
  assert.deepEqual(boundsOf({ svc: 'pension', cat: 'stay' }, B), [1, 30]); // 관광진흥법 시행규칙 별표2 제8호나목
  assert.deepEqual(boundsOf({ svc: 'tourist', cat: 'hotel', uptae: '관광호텔업' }, B), [30, 340]); // 시행령 별표1 제2호가목
  assert.deepEqual(boundsOf({ svc: 'tourist', cat: 'hotel', uptae: '소형호텔업' }, B), [20, 29]);
  assert.deepEqual(boundsOf({ svc: 'tourist', cat: 'hostel', uptae: '호스텔업', area: 100 }, B), [1, 5]); // 면적 100㎡ ÷ 객실당 최소 20㎡
  assert.deepEqual(boundsOf({ svc: 'tourist', cat: 'hostel', uptae: '호스텔업' }, B), [1, 38]);
  assert.deepEqual(boundsOf({ svc: 'foreign', cat: 'urban' }, B), [1, 4]);
  // 분류 표본이 모자라면 업종 전체 상한으로
  assert.deepEqual(boundsOf({ svc: 'tourist', cat: 'other' }, { caps: { tourist: { n: 2500, p95: 262 } }, areaPerRoom: {} }), [1, 262]);
  assert.equal(boundsOf({ svc: 'hanok', cat: 'stay' }, B), null); // 상한을 알 수 없는 업종
  // 면적 상한이 법정 하한보다 작게 나오면 하한을 따른다
  assert.deepEqual(boundsOf({ svc: 'tourist', cat: 'hotel', uptae: '관광호텔업', area: 100 }, B), [30, 30]);
});

test('buildSaturation: 객실 미기재 업소가 있으면 범위(rng) — 하한 합·상한 합과 그때의 백분위', () => {
  const records = baseRecs();
  records.push(...Array.from({ length: 20 }, () => ({ status: 'open', svc: 'foreign', cat: 'urban', sido: '충남', sgg: '공주시', rooms: 2 }))); // 도시민박 상한 표본: p95 = 2
  // 서천군: 숙박 4곳 신고(40실) + 도시민박 6곳 객실·면적 모두 없음 → 확보율 0.4 보류, 범위 46~52실
  records.push(...makeRecords('서천군', 10, 4).map((r) => ({ ...r, svc: 'lodging', cat: 'motel' })));
  records.push(...Array.from({ length: 6 }, () => ({ status: 'open', svc: 'foreign', cat: 'urban', sido: '충남', sgg: '서천군', rooms: null })));
  const { bySgg, bounds } = buildSaturation(records, { months, sgg: baseSgg({ '충남|서천군': node(100000) }) }, null);
  const e = bySgg['충남|서천군'];
  assert.deepEqual([e.rng.roomsLo, e.rng.roomsHi, e.rng.nUnk], [46, 52, 6]);
  assert.deepEqual([e.pctLo, e.pctHi], [0.92, 0.92]); // 12곳 중 11곳이 확실히 아래
  assert.equal(bounds.caps['foreign/urban'].p95, 2);
  assert.equal(bySgg['충남|공주시'].rng, undefined); // 미기재 업소가 없으면 범위 없음
});

test('buildSaturation: 비교 대상 시군구도 미기재 업소가 있으면 값 하나 대신 범위를 낸다', () => {
  const records = baseRecs();
  records.push(...Array.from({ length: 20 }, () => ({ status: 'open', svc: 'foreign', cat: 'urban', sido: '충남', sgg: '공주시', rooms: 2 })));
  records.push({ status: 'open', svc: 'foreign', cat: 'urban', sido: '충남', sgg: '보령시', rooms: null }); // 11곳 중 1곳 미기재 → 확보율 0.91
  const { bySgg } = buildSaturation(records, { months, sgg: baseSgg() }, null);
  const e = bySgg['충남|보령시'];
  assert.ok(e.pctLo != null && e.pctHi != null && e.pctLo <= e.pctHi);
  assert.deepEqual([e.rng.roomsLo, e.rng.roomsHi, e.rng.nUnk], [101, 102, 1]);
});

test('buildSaturation: 상한을 알 수 없는 업종이 미기재면 범위를 내지 않는다', () => {
  const records = baseRecs();
  records.push(...makeRecords('서천군', 10, 4).map((r) => ({ ...r, svc: 'lodging', cat: 'motel' })));
  records.push(...Array.from({ length: 6 }, () => ({ status: 'open', svc: 'hanok', cat: 'stay', sido: '충남', sgg: '서천군', rooms: null })));
  const { bySgg } = buildSaturation(records, { months, sgg: baseSgg({ '충남|서천군': node(5000) }) }, null);
  assert.equal(bySgg['충남|서천군'].rng, undefined);
  assert.equal(bySgg['충남|서천군'].hold, 'unbounded');
});

// ── 신설 행정구역: 방문자 자료가 12개월 미만 ──
const partialNode = (out, validN) => ({ local: months.map((_, i) => (i >= 12 - validN ? 1000 : 0)), out: months.map((_, i) => (i >= 12 - validN ? out : 0)), frgn: months.map(() => 0) });

test('buildSaturation: 자료가 있는 달만으로 월평균을 내고(0으로 채워 나누지 않음) 12개월 미만이면 전국 비교에서 뺀다', () => {
  const records = baseRecs();
  records.push(...makeRecords('영종구', 10, 10).map((r) => ({ ...r, svc: 'lodging', cat: 'motel', sido: '인천' })));
  const sgg = baseSgg({ '인천|영종구': partialNode(6000, 4) }); // 2026년 7월 신설 구처럼 최근 4개월만 자료
  const { bySgg, poolSize } = buildSaturation(records, { months, sgg }, null);
  const e = bySgg['인천|영종구'];
  assert.equal(e.dem, 6000); // 4개월 평균(종전에는 12로 나눠 2000)
  assert.equal(e.vpr, 60);
  assert.equal(e.demMonths, 4);
  assert.equal(e.pctLo ?? null, null);
  assert.equal(poolSize, R11.length);
  assert.equal(bySgg['충남|공주시'].demMonths, undefined);
});

test('buildSaturation: 구가 신설돼 구별 자료가 모자라면 시 전체(구 합계 ÷ 시 전체 방문자) 항목을 함께 낸다', () => {
  const records = baseRecs();
  for (const gu of ['화성시 만세구', '화성시 동탄구']) records.push(...makeRecords(gu, 10, 10).map((r) => ({ ...r, svc: 'lodging', cat: 'motel', sido: '경기' })));
  const sgg = baseSgg({ '경기|화성시 만세구': partialNode(3000, 9), '경기|화성시 동탄구': partialNode(5000, 9), '경기|화성시': node(7000) });
  const { bySgg, poolSize } = buildSaturation(records, { months, sgg }, null);
  const p = bySgg['경기|화성시'];
  assert.equal(p.agg, true);
  assert.equal(p.rooms, 200);
  assert.equal(p.n, 20);
  assert.equal(p.dem, 7000);
  assert.equal(p.vpr, 35);
  assert.ok(p.pctLo != null); // 모집단 분포에 비춰 순위는 내되
  assert.equal(poolSize, R11.length); // 모집단에는 넣지 않는다(구와 이중 계상 방지)
  assert.equal(bySgg['경기|화성시 만세구'].demMonths, 9);
  // 구가 모두 12개월 자료를 갖춘 시는 시 전체 항목을 만들지 않는다
  const full = buildSaturation(
    [...baseRecs(), ...['수원시 장안구', '수원시 팔달구'].flatMap((gu) => makeRecords(gu, 10, 10).map((r) => ({ ...r, svc: 'lodging', cat: 'motel', sido: '경기' })))],
    { months, sgg: baseSgg({ '경기|수원시 장안구': node(3000), '경기|수원시 팔달구': node(4000), '경기|수원시': node(7000) }) }, null);
  assert.equal(full.bySgg['경기|수원시'], undefined);
});

// ── 판정 규칙 ──
test('judge: 확보율이 낮아도 범위 양 끝 판정이 같으면 범위로 판정', () => {
  const s = judge({ sat: { vpr: 1000, pct: null, cov: 0.65, rooms: 3785, rng: { roomsLo: 3965, roomsHi: 5828, nUnk: 534, pctLo: 0.74, pctHi: 0.87, vprLo: 662, vprHi: 973 } } })
    .signals.find((x) => x.id === 'sat');
  assert.equal(s.level, 'good');
  assert.ok(s.value.includes('662') && s.value.includes('973'));
  assert.ok(s.more.includes('534곳'));
  assert.ok(s.desc.includes('74~87%'));
  assert.deepEqual(s.band.range, [0.74, 0.87]);
});

test('judge: 범위가 이웃한 두 구간에 걸치면 경계로 보고 보통(주의), 세 구간에 다 걸치면 보류', () => {
  const adj = judge({ sat: { vpr: 1000, pct: null, cov: 0.5, rooms: 100, rng: { roomsLo: 100, roomsHi: 300, nUnk: 50, pctLo: 0.2, pctHi: 0.6, vprLo: 10, vprHi: 30 } } })
    .signals.find((x) => x.id === 'sat');
  assert.equal(adj.level, 'warn');
  assert.ok(adj.desc.includes('20~60%') && adj.desc.includes('경계'));
  const wide = judge({ sat: { vpr: 1000, pct: null, cov: 0.5, rooms: 100, rng: { roomsLo: 100, roomsHi: 900, nUnk: 50, pctLo: 0.2, pctHi: 0.8, vprLo: 10, vprHi: 90 } } })
    .signals.find((x) => x.id === 'sat');
  assert.equal(wide.level, null);
  assert.ok(wide.desc.includes('20~80%') && wide.desc.includes('보류'));
});

test('judge: 비교 대상 시군구도 객실 미기재 업소가 있으면 범위로 판정 — 양 끝이 같은 구간일 때만 확정', () => {
  const firm = judge({ sat: { vpr: 1423.8, pct: 0.83, cov: 0.86, rooms: 13961, rng: { roomsLo: 15000, roomsHi: 17000, nUnk: 420, pctLo: 0.75, pctHi: 0.84, vprLo: 1169, vprHi: 1325 } } })
    .signals.find((x) => x.id === 'sat');
  assert.equal(firm.level, 'good');
  assert.ok(firm.value.includes('1,169') && firm.value.includes('1,325'));
  assert.deepEqual(firm.band.range, [0.75, 0.84]);
  const edge = judge({ sat: { vpr: 500, pct: 0.7, cov: 0.95, rooms: 2102, rng: { roomsLo: 2108, roomsHi: 2520, nUnk: 6, pctLo: 0.61, pctHi: 0.7, vprLo: 400, vprHi: 480 } } })
    .signals.find((x) => x.id === 'sat');
  assert.equal(edge.level, 'warn');
  assert.ok(edge.desc.includes('경계'));
});

test('judge: 신설 행정구역(방문자 자료 12개월 미만)은 전국 비교를 보류하고 몇 개월 자료인지 밝힌다', () => {
  const s = judge({ sat: { vpr: 622.6, dem: 9975799, rooms: 16023, cov: 0.81, demMonths: 4 } }).signals.find((x) => x.id === 'sat');
  assert.equal(s.level, null);
  assert.ok(s.desc.includes('4개월') && s.desc.includes('보류'));
  assert.ok(s.desc.includes('623')); // 참고 값은 보여 준다
});

test('judge: 숙박 비중 지수는 별도 신호 — 곱하지 않고 전국 순위로만 판정, 퍼센트가 아님을 밝힌다', () => {
  const lo = judge({ sat: { vpr: 1423.8, pct: 0.83, cov: 1, stay: 54.02, stayPct: 0.01, n: 237, stayYm: '202610' } });
  const st = lo.signals.find((x) => x.id === 'stay');
  assert.equal(st.level, 'bad');
  assert.ok(st.value.includes('54'));
  assert.ok(st.desc.includes('상대 지수') && st.desc.includes('퍼센트가 아'));
  assert.equal(st.band.pos, 0.01);
  assert.equal(lo.signals.find((x) => x.id === 'sat').level, 'good'); // 객실당 방문자 신호는 그대로
  assert.equal(judge({ sat: { vpr: 100, pct: 0.1, cov: 1, stay: 101.3, stayPct: 0.98 } }).signals.find((x) => x.id === 'stay').level, 'good');
  assert.equal(judge({ sat: { vpr: 100, pct: 0.5, cov: 1, stay: 64, stayPct: 0.5 } }).signals.find((x) => x.id === 'stay').level, 'warn');
  assert.equal(judge({ sat: { vpr: 100, pct: 0.5, cov: 1 } }).signals.find((x) => x.id === 'stay').level, null);
  assert.equal(judge({ sat: null }).signals.find((x) => x.id === 'stay').level, null);
});

test('judge: 방문자 전년 비교를 못 내는 이유(신설 구 등)를 문구로 전달', () => {
  const s = judge({ yoy: null, yoyNote: '신설 행정구역 — 자료 4개월뿐이라 전년 비교 불가' }).signals.find((x) => x.id === 'demand');
  assert.equal(s.level, null);
  assert.ok(s.desc.includes('4개월'));
});

test('judge: 미기재 업소의 상한을 정할 수 없거나(unbounded) 지역이 너무 작으면(small) 보류 사유를 밝힌다', () => {
  const u = judge({ sat: { vpr: 900, rooms: 20, cov: 0.2, nUnk: 8, hold: 'unbounded' } }).signals.find((x) => x.id === 'sat');
  assert.equal(u.level, null);
  assert.ok(u.desc.includes('8곳') && u.desc.includes('상한') && u.desc.includes('보류'));
  const sm = judge({ sat: { vpr: 900, rooms: 20, cov: 0.67, nUnk: 1, hold: 'small' } }).signals.find((x) => x.id === 'sat');
  assert.equal(sm.level, null);
  assert.ok(sm.desc.includes('5곳') && sm.desc.includes('30실') && sm.desc.includes('보류'));
});

test('judge: 시군구를 골랐는데 포화도 항목이 없으면(none) 자료가 없다고 말한다 — "시군구를 선택하면 표시"가 아님', () => {
  const s = judge({ sat: { none: true } }).signals.find((x) => x.id === 'sat');
  assert.equal(s.level, null);
  assert.ok(s.desc.includes('자료가 없어'));
  assert.ok(!s.desc.includes('선택하면'));
  assert.equal(judge({ sat: { none: true } }).signals.find((x) => x.id === 'stay').level, null);
});

test('judge: 신설 행정구역에 미기재 업소가 있으면 참고 값도 범위로 보여 준다', () => {
  const s = judge({ sat: { vpr: 700, rooms: 900, cov: 0.8, demMonths: 4, rng: { roomsLo: 950, roomsHi: 1200, nUnk: 50, vprLo: 520, vprHi: 660, pctLo: 0.4, pctHi: 0.5 } } }).signals.find((x) => x.id === 'sat');
  assert.equal(s.level, null);
  assert.ok(s.desc.includes('520~660'));
});

test('judge: 범위 판정 설명에 상한이 가정임을 밝힌다', () => {
  const s = judge({ sat: { vpr: 1000, cov: 0.65, rooms: 3785, rng: { roomsLo: 3965, roomsHi: 5828, nUnk: 534, pctLo: 0.74, pctHi: 0.87, vprLo: 662, vprHi: 973 } } }).signals.find((x) => x.id === 'sat');
  assert.ok(s.more.includes('가정'));
});

test('judge: 백분위 구간(pctLo~pctHi)으로 판정 — 모든 업소가 객실을 신고했어도 비교 지역의 불확실성 때문에 구간일 수 있다', () => {
  const w = judge({ sat: { vpr: 790.5, rooms: 5401, cov: 1, pctLo: 0.58, pctHi: 0.6, n: 248 } }).signals.find((x) => x.id === 'sat');
  assert.equal(w.level, 'warn');
  assert.equal(w.value, '월 791명/실');
  assert.ok(w.desc.includes('58~60%'));
  assert.deepEqual(w.band.range, [0.58, 0.6]);
  const g = judge({ sat: { vpr: 3484, rooms: 4614, cov: 0.5, nUnk: 78, pctLo: 0.94, pctHi: 0.96, rng: { roomsLo: 4721, roomsHi: 5218, nUnk: 78, vprLo: 3152, vprHi: 3484 } } }).signals.find((x) => x.id === 'sat');
  assert.equal(g.level, 'good');
  assert.ok(g.value.includes('3,152') && g.value.includes('3,484'));
  assert.ok(g.more.includes('78곳') && g.desc.includes('94~96%'));
  const edge = judge({ sat: { vpr: 1369.5, rooms: 13531, cov: 0.4, nUnk: 413, pctLo: 0.58, pctHi: 0.82, rng: { roomsLo: 14514, roomsHi: 25006, nUnk: 413, vprLo: 795, vprHi: 1370 } } }).signals.find((x) => x.id === 'sat');
  assert.equal(edge.level, 'warn');
  assert.ok(edge.desc.includes('경계'));
  const one = judge({ sat: { vpr: 100, rooms: 300, cov: 1, pctLo: 0.9, pctHi: 0.9 } }).signals.find((x) => x.id === 'sat');
  assert.equal(one.level, 'good');
  assert.ok(one.desc.includes('상위 10%'));
  assert.equal(one.band.range, undefined);
});

test('boundsOf: 의료관광호텔업의 법정 하한은 20실(관광호텔업 30실과 헷갈리지 않는다)', () => {
  const B = { caps: { 'tourist/hotel': { n: 100, p95: 340 } }, areaPerRoom: {} };
  assert.deepEqual(boundsOf({ svc: 'tourist', cat: 'hotel', uptae: '의료관광호텔업' }, B), [20, 340]);
  assert.deepEqual(boundsOf({ svc: 'tourist', cat: 'hotel', uptae: '관광호텔업' }, B), [30, 340]);
  assert.deepEqual(boundsOf({ svc: 'tourist', cat: 'hotel', uptae: '수상관광호텔업' }, B), [30, 340]);
});
