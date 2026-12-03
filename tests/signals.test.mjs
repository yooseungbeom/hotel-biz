import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, rankOf, quantile, pillLabel } from '../web/js/signals.mjs';

const levelOf = (res, id) => res.signals.find((s) => s.id === id)?.level;
const sig = (res, id) => res.signals.find((s) => s.id === id);

// 0.01 ~ 1.00 균등 분포(100곳) — 순위 판정 검증용
const UNI = Array.from({ length: 100 }, (_, i) => (i + 1) / 100);

test('rankOf: 값보다 작은 비율(동률은 절반) — 0~1', () => {
  assert.equal(rankOf([1, 2, 3, 4], 0), 0);
  assert.equal(rankOf([1, 2, 3, 4], 5), 1);
  assert.equal(rankOf([1, 2, 3, 4], 2), 0.375); // 1개 미만 + 동률 1개의 절반
  assert.equal(rankOf([], 1), null);
  assert.equal(rankOf([1, 2], null), null);
});

test('quantile: 선형 보간 분위수', () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([], 0.5), null);
});

test('judge(분포): 폐업률은 전국 시군구 대비 순위로 — 낮은 30%는 좋음, 높은 30%는 위험', () => {
  const dist = { closure: UNI };
  assert.equal(levelOf(judge({ closureRate: 0.1 }, dist), 'closure'), 'good');
  assert.equal(levelOf(judge({ closureRate: 0.5 }, dist), 'closure'), 'warn');
  assert.equal(levelOf(judge({ closureRate: 0.9 }, dist), 'closure'), 'bad');
  const s = sig(judge({ closureRate: 0.1 }, dist), 'closure');
  assert.ok(s.desc.includes('100곳'));
  assert.ok(s.desc.includes('폐업률 낮은 순'));
  assert.ok(s.desc.includes('중앙값'));
});

test('judge(분포): 생존율·외지인 비중은 높을수록 좋음', () => {
  const dist = { survival: UNI, out: UNI };
  const r = judge({ survival: 0.95, survN: 100, outRatio: 0.05 }, dist);
  assert.equal(levelOf(r, 'survival'), 'good');
  assert.equal(levelOf(r, 'out'), 'bad');
  assert.ok(sig(r, 'out').desc.includes('작은 순'));
});

test('judge(분포): 공급 급증은 상위 15%만 주의, 순감소일 때만 축소 — 하위권이어도 증가면 안정', () => {
  const dist = { supply: UNI };
  assert.equal(levelOf(judge({ netRatio: 0.9 }, dist), 'supply'), 'warn');
  assert.ok(sig(judge({ netRatio: 0.9 }, dist), 'supply').desc.includes('경쟁'));
  assert.equal(levelOf(judge({ netRatio: 0.05 }, dist), 'supply'), 'good');
  const shrink = sig(judge({ netRatio: -0.02 }, dist), 'supply');
  assert.equal(shrink.level, 'warn');
  assert.ok(shrink.desc.includes('감소'));
});

test('judge: 방문자 증감은 실제 감소(0% 미만)일 때만 위험 — 증가율이 낮다고 감소세로 표기하지 않음', () => {
  assert.equal(levelOf(judge({ yoy: -0.01 }), 'demand'), 'bad');
  const slow = sig(judge({ yoy: 0.01 }), 'demand');
  assert.equal(slow.level, 'warn');
  assert.ok(!slow.desc.includes('감소'));
  assert.equal(levelOf(judge({ yoy: 0.05 }), 'demand'), 'good');
});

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

test('judge(분포): 신호마다 분포 띠(band) — 좋은 쪽 위치 pos와 구간 segs', () => {
  // 폐업률은 낮을수록 좋음 → 0.1(하위 10%)은 좋은 쪽 위치 약 0.9
  const c = sig(judge({ closureRate: 0.1 }, { closure: UNI }), 'closure');
  assert.ok(Math.abs(c.band.pos - 0.905) < 1e-9);
  assert.deepEqual(c.band.segs, [
    { from: 0, to: 0.3, lv: 'bad' }, { from: 0.3, to: 0.7, lv: 'warn' }, { from: 0.7, to: 1, lv: 'good' },
  ]);
  assert.equal(c.band.n, 100);
  assert.equal(c.band.left, '폐업률 높음');
  assert.equal(c.band.right, '폐업률 낮음');
  // 생존율은 높을수록 좋음
  const s = sig(judge({ survival: 0.8, survN: 50 }, { survival: UNI }), 'survival');
  assert.ok(Math.abs(s.band.pos - 0.795) < 1e-9);
  // 분포 없으면 band 없음
  assert.equal(sig(judge({ closureRate: 0.1 }), 'closure').band, undefined);
});

test('judge(분포): 공급 띠 — 순감소 구간·급증(상위 15%) 구간은 주의', () => {
  const dist = { supply: Array.from({ length: 100 }, (_, i) => (i - 20) / 100) }; // -0.20 ~ 0.79
  const b = sig(judge({ netRatio: 0.1 }, dist), 'supply').band;
  assert.deepEqual(b.segs, [
    { from: 0, to: 0.2, lv: 'warn' }, { from: 0.2, to: 0.85, lv: 'good' }, { from: 0.85, to: 1, lv: 'warn' },
  ]);
  assert.ok(Math.abs(b.pos - 0.305) < 1e-9);
});

test('judge: 포화도 띠는 전국 백분위(pct) 그대로', () => {
  const b = sig(judge({ sat: { vpr: 100, pct: 0.8, cov: 0.9 } }), 'sat').band;
  assert.equal(b.pos, 0.8);
  assert.equal(b.segs[2].lv, 'good');
  // 판정 보류(미기재 업소의 상한을 정할 수 없음)면 띠 없음
  assert.equal(sig(judge({ sat: { vpr: 100, cov: 0.5, nUnk: 5, hold: 'unbounded' } }), 'sat').band, undefined);
});

test('judge: 외지인 비중을 시·도 분포로 볼 때는 단위를 시·도로 쓰고 곳 수가 적으면 등수로 말한다', () => {
  const sidoDist = [0.18, 0.2, 0.21, 0.22, 0.23, 0.24, 0.25, 0.26, 0.27, 0.28, 0.29, 0.3, 0.31, 0.32, 0.33, 0.34]; // 16개 시·도
  const r = judge({ outRatio: 0.33 }, { out: sidoDist, outUnit: '시·도' });
  const s = r.signals.find((x) => x.id === 'out');
  assert.equal(s.level, 'good');
  assert.match(s.desc, /전국 시·도 16곳 중/);
  assert.match(s.desc, /외부 수요 비중 큰 순 2위/); // 0.34 다음
  assert.doesNotMatch(s.desc, /시군구/);
  assert.equal(s.band.unit, '시·도');
});

test('judge: 시군구 분포로 볼 때는 종전처럼 시군구·상위 %로 쓴다', () => {
  const dist = Array.from({ length: 200 }, (_, i) => i / 200);
  const s = judge({ outRatio: 0.9 }, { out: dist }).signals.find((x) => x.id === 'out');
  assert.match(s.desc, /전국 시군구 200곳 중 외부 수요 비중 큰 순 상위 10%/);
  assert.equal(s.band.unit, '시군구');
});

test('judge: 비교 대상이 없는 값(전국)은 수치만 보여 주고 판정하지 않는다', () => {
  const r = judge({ outRatio: 0.24, outNoJudge: '전국 값은 견줄 대상이 없어 판정하지 않음' }, { out: [0.1, 0.5, 0.9] });
  const s = r.signals.find((x) => x.id === 'out');
  assert.equal(s.level, null);
  assert.equal(s.value, '24.0%');
  assert.equal(s.desc, '전국 값은 견줄 대상이 없어 판정하지 않음');
  assert.equal(s.band, undefined);
});

test('judge: 외지인 비중 설명 뒤에 집계 기준 안내(outNote)를 붙인다', () => {
  const s = judge({ outRatio: 0.5, outNote: '외지인 = 이 시·도 밖에 사는 내국인' }, { out: [0.1, 0.5, 0.9] }).signals.find((x) => x.id === 'out');
  assert.match(s.desc, / · 외지인 = 이 시·도 밖에 사는 내국인$/);
});

test('judge: 계산 근거(more)를 신호에 실어 화면에서 검산할 수 있게 한다', () => {
  const r = judge({ closureRate: 0.1, yoy: 0.05, more: { closure: '계산: 직전 5년 폐업 10곳 ÷ (영업 90곳 + 폐업 10곳)', demand: '계산: 120 ÷ 100 − 1' } });
  assert.equal(sig(r, 'closure').more, '계산: 직전 5년 폐업 10곳 ÷ (영업 90곳 + 폐업 10곳)');
  assert.equal(sig(r, 'demand').more, '계산: 120 ÷ 100 − 1');
  assert.equal(sig(r, 'survival').more, undefined);
});

test('judge: 포화도 계산 근거 — 방문자 ÷ 객실의 실제 숫자와 객실 범위를 넣은 방법(상한은 가정)을 밝힌다', () => {
  const s = sig(judge({ sat: { vpr: 1369.5, dem: 19877078, rooms: 13531, cov: 0.4, nUnk: 413, pctLo: 0.58, pctHi: 0.82, n: 248, rng: { roomsLo: 14514, roomsHi: 25006, nUnk: 413, vprLo: 795, vprHi: 1370 } } }), 'sat');
  assert.ok(s.more.includes('19,877,078명') && s.more.includes('14,514~25,006실'));
  assert.ok(s.more.includes('413곳') && s.more.includes('가정'));
  assert.ok(s.more.includes('연인원'));
  assert.ok(s.desc.length < 90, s.desc); // 첫 줄은 짧은 결론만
  const one = sig(judge({ sat: { vpr: 790.5, dem: 4269727, rooms: 5401, cov: 1, pctLo: 0.6, pctHi: 0.6, n: 248 } }), 'sat');
  assert.ok(one.more.includes('4,269,727명') && one.more.includes('5,401실') && one.more.includes('신고'));
});

test('judge: 시·도의 외지인 비중은 순위만 보여 주고 판정하지 않는다(outRankOnly) — 시·도 넓이에 따라 달라지는 값', () => {
  const sidoDist = [0.18, 0.2, 0.21, 0.22, 0.23, 0.24, 0.25, 0.26, 0.27, 0.28, 0.29, 0.3, 0.31, 0.32, 0.33, 0.34];
  const r = judge({ outRatio: 0.18, outRankOnly: '시·도 넓이에 따라 달라지는 값이라 판정에는 넣지 않습니다' }, { out: sidoDist, outUnit: '시·도' });
  const s = sig(r, 'out');
  assert.equal(s.level, null);
  assert.equal(s.value, '18.0%');
  assert.match(s.desc, /전국 시·도 16곳 중 외부 수요 비중 큰 순 16위/);
  assert.match(s.desc, /판정에는 넣지 않습니다/);
  assert.equal(s.band, undefined);
  assert.equal(r.overall, null); // 점수에도 들어가지 않는다
});

test('pillLabel: 판정이 없는 신호는 이유에 맞는 말을 쓴다 — 전부 "자료 없음"이 아님', () => {
  const base = { closureRate: null, survival: null, survN: 0, netRatio: null, yoy: null, outRatio: null };
  const p = (m, id, dist) => pillLabel(sig(judge({ ...base, ...m }, dist), id));
  assert.equal(p({ closureRate: 0.05 }, 'closure'), '좋음');
  assert.equal(p({}, 'closure'), '자료 없음');
  assert.equal(p({ sat: null }, 'sat'), '시군구 선택');
  assert.equal(p({ sat: { vpr: 600, demMonths: 4 } }, 'sat'), '판정 보류');
  assert.equal(p({ sat: { vpr: 600, cov: 0.2, nUnk: 8, hold: 'unbounded' } }, 'sat'), '판정 보류');
  assert.equal(p({ outRatio: 0.24, outNoJudge: '전국 값은 견줄 대상이 없어 판정하지 않습니다' }, 'out'), '판정 안 함');
  assert.equal(p({ outRatio: 0.2, outRankOnly: '판정에는 넣지 않습니다' }, 'out', { out: [0.1, 0.2, 0.3], outUnit: '시·도' }), '순위만');
  assert.equal(p({ yoy: null, yoyNote: '신설 행정구역 — 자료가 4개월뿐이라 전년 비교 불가' }, 'demand'), '비교 불가');
  assert.equal(p({ survival: 0.9, survN: 5 }, 'survival'), '판정 보류');
});

test('judge: 포화도 순위 문구에 "상위 0%"·"하위 0%"가 나오지 않는다(맨 끝은 1%로)', () => {
  const top = sig(judge({ sat: { vpr: 9000, rooms: 100, cov: 1, pctLo: 1, pctHi: 1 } }), 'sat');
  assert.ok(top.desc.includes('상위 1%') && !top.desc.includes('0%'), top.desc);
  const bottom = sig(judge({ sat: { vpr: 5, rooms: 100, cov: 1, pctLo: 0, pctHi: 0 } }), 'sat');
  assert.ok(bottom.desc.includes('하위 1%') && !bottom.desc.includes(' 0%'), bottom.desc);
});
