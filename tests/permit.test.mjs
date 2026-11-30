import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgePermits, protectionVerdict, ZONE_RULES } from '../web/js/permit.mjs';

const BIZ = ['motel', 'living', 'hostel', 'urbanstay', 'ruralstay'];
const by = (verdicts, biz) => verdicts.find((v) => v.biz === biz);

const lodgingBldg = { mainUse: '숙박시설', totArea: 1200, floors: 7, violation: false, isCollective: false };
const aptBldg = { mainUse: '공동주택(아파트)', totArea: 15000, floors: 15, violation: false, isCollective: true };
const houseBldg = { mainUse: '단독주택', totArea: 180, floors: 2, violation: false, isCollective: false };

const base = { zones: ['일반상업지역'], landuses: [], schoolDistM: 500, bldg: lodgingBldg, unitArea: null, isEupMyeon: false };

test('permit: 업종 5종을 고정 순서로 반환', () => {
  const v = judgePermits(base);
  assert.deepEqual(v.map((x) => x.biz), BIZ);
  for (const x of v) assert.ok(Array.isArray(x.reasons) && typeof x.label === 'string');
});

test('permit: 일반상업+숙박시설+보호구역 밖 → motel ok', () => {
  assert.equal(by(judgePermits(base), 'motel').verdict, 'ok');
});

test('permit: 상대보호구역(공식 표기) → motel cond + 심의 사유', () => {
  const v = by(judgePermits({ ...base, landuses: [{ name: '상대보호구역' }] }), 'motel');
  assert.equal(v.verdict, 'cond');
  assert.ok(v.reasons.some((r) => r.includes('심의')));
});

test('permit: 학교 120m 근사 → motel cond + 근사 라벨', () => {
  const v = by(judgePermits({ ...base, schoolDistM: 120 }), 'motel');
  assert.equal(v.verdict, 'cond');
  assert.ok(v.reasons.some((r) => r.includes('근사')));
});

test('permit: 학교 40m 근사 → motel no', () => {
  assert.equal(by(judgePermits({ ...base, schoolDistM: 40 }), 'motel').verdict, 'no');
});

test('permit: 생활숙박업은 입지가 완벽해도 cond 상한 + 규제 경고', () => {
  const v = by(judgePermits(base), 'living');
  assert.equal(v.verdict, 'cond');
  assert.ok(v.reasons.some((r) => r.includes('규제') || r.includes('지자체')));
});

test('permit: 아파트 전유 180㎡ + 도시 주거지역 → urbanstay ok, motel no', () => {
  const input = { ...base, zones: ['제2종일반주거지역'], bldg: aptBldg, unitArea: 180 };
  const v = judgePermits(input);
  assert.equal(by(v, 'urbanstay').verdict, 'ok');
  assert.equal(by(v, 'motel').verdict, 'no');
});

test('permit: 전유 250㎡ → urbanstay no (230㎡ 미만 요건)', () => {
  const input = { ...base, zones: ['제2종일반주거지역'], bldg: aptBldg, unitArea: 250 };
  assert.equal(by(judgePermits(input), 'urbanstay').verdict, 'no');
});

test('permit: 읍면 + 단독주택 180㎡ → ruralstay cond', () => {
  const input = { ...base, zones: ['계획관리지역'], bldg: houseBldg, isEupMyeon: true };
  assert.equal(by(judgePermits(input), 'ruralstay').verdict, 'cond');
});

test('permit: 읍면 아니면 ruralstay no', () => {
  assert.equal(by(judgePermits({ ...base, bldg: houseBldg }), 'ruralstay').verdict, 'no');
});

test('permit: bldg null → 전 업종 unknown', () => {
  for (const v of judgePermits({ ...base, bldg: null })) assert.equal(v.verdict, 'unknown');
});

test('permit: 위반건축물 → 전 업종 사유에 경고, ok는 cond로 강등', () => {
  const v = judgePermits({ ...base, bldg: { ...lodgingBldg, violation: true } });
  for (const x of v) assert.ok(x.reasons.some((r) => r.includes('위반')));
  assert.equal(by(v, 'motel').verdict, 'cond');
});

test('protectionVerdict: 공식 표기 우선, 없으면 거리 근사', () => {
  assert.deepEqual(protectionVerdict([{ name: '절대보호구역' }], 500), { level: 'abs', official: true });
  assert.deepEqual(protectionVerdict([], 40), { level: 'abs', official: false });
  assert.deepEqual(protectionVerdict([], 120), { level: 'rel', official: false });
  assert.deepEqual(protectionVerdict([], 500), { level: 'none', official: false });
  assert.deepEqual(protectionVerdict([], null), { level: 'unknown', official: false });
});

test('ZONE_RULES: 준주거·계획관리는 숙박 cond(조례), 주거지역은 no', () => {
  const find = (zone) => ZONE_RULES.find((r) => r.re.test(zone));
  assert.equal(find('준주거지역').lodging, 'cond');
  assert.equal(find('계획관리지역').lodging, 'cond');
  assert.equal(find('제1종일반주거지역').lodging, 'no');
});
