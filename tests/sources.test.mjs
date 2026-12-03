import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceStatus, sourcesSummary } from '../web/js/sources.mjs';
import { buildSources, addMonths } from '../collector/sources-lib.mjs';

const NOW = new Date('2026-12-04T03:00:00+09:00');

test('sourceStatus: 매일 수집 자료 — 며칠째 갱신이 멈추면 지연', () => {
  assert.equal(sourceStatus({ auto: 'daily', updated: '2026-12-03', maxAgeDays: 3 }, NOW).level, 'ok');
  const late = sourceStatus({ auto: 'daily', updated: '2026-11-28', maxAgeDays: 3 }, NOW);
  assert.equal(late.level, 'late');
  assert.match(late.text, /6일째/);
});

test('sourceStatus: 새 자료가 나왔어야 할 때(staleAfter)가 지나면 지연, 수동 자료는 평소 수동으로 표시', () => {
  assert.equal(sourceStatus({ auto: 'daily', updated: '2026-12-03', maxAgeDays: 3, staleAfter: '2027-02-01' }, NOW).level, 'ok');
  const old = sourceStatus({ auto: 'daily', updated: '2026-12-03', maxAgeDays: 3, staleAfter: '2026-12-01' }, NOW);
  assert.equal(old.level, 'late');
  assert.match(old.text, /새 자료/);
  assert.equal(sourceStatus({ auto: 'manual', updated: '2026-12-01', staleAfter: '2027-09-01' }, NOW).level, 'manual');
  assert.equal(sourceStatus({ auto: 'manual', updated: '2026-12-01', staleAfter: '2026-09-01' }, NOW).level, 'late');
});

test('sourceStatus: 만료일이 60일 안으로 다가오면 알리고, 자료가 없으면 unknown, 경고 문구(alert)가 있으면 지연으로', () => {
  assert.equal(sourceStatus({ auto: 'manual', updated: '2026-05-30', expires: '2027-05-30' }, NOW).level, 'manual');
  const soon = sourceStatus({ auto: 'manual', updated: '2026-05-30', expires: '2027-01-15' }, NOW);
  assert.equal(soon.level, 'late');
  assert.match(soon.text, /만료 42일 전/);
  assert.match(sourceStatus({ auto: 'manual', updated: '2026-05-30', expires: '2026-12-01' }, NOW).text, /만료됨/);
  assert.equal(sourceStatus({ auto: 'daily', updated: null, maxAgeDays: 3 }, NOW).level, 'unknown');
  // 인증키처럼 받은 날이 없고 만료일만 있는 항목은 만료가 멀면 수동 항목으로 본다
  assert.equal(sourceStatus({ auto: 'manual', updated: null, expires: '2027-05-30' }, NOW).level, 'manual');
  const al = sourceStatus({ auto: 'daily', updated: '2026-12-03', maxAgeDays: 3, alert: '조례 1건이 개정됨' }, NOW);
  assert.equal(al.level, 'late');
  assert.equal(al.text, '조례 1건이 개정됨');
});

test('sourcesSummary: 전체·정상·확인 필요 건수와 한 줄 요약', () => {
  const items = [
    { name: '가', auto: 'daily', updated: '2026-12-03', maxAgeDays: 3 },
    { name: '나', auto: 'daily', updated: '2026-11-20', maxAgeDays: 3 },
    { name: '다', auto: 'manual', updated: '2026-06-30', staleAfter: '2027-12-30' },
  ];
  const s = sourcesSummary(items, NOW);
  assert.deepEqual([s.total, s.late, s.manual], [3, 1, 1]);
  assert.match(s.text, /3종 가운데 1종 확인 필요/);
  assert.match(sourcesSummary(items.filter((x) => x.name !== '나'), NOW).text, /2종 모두 정상/);
});

test('addMonths: 기준 월에 달 수를 더한 달의 1일', () => {
  assert.equal(addMonths('2026-10', 4), '2027-02-01');
  assert.equal(addMonths('2026-03', 1), '2026-04-01');
});

test('buildSources: 수집 결과 파일의 날짜로 자료 현황 목록을 만든다', () => {
  const items = buildSources({
    meta: { generated: '2026-12-03T18:30:00.000Z', records: 140227 },
    visitors: { generated: '2026-12-03T18:40:00.000Z', months: ['2026-09', '2026-10'], basis: { sido: '광역지자체 집계' } },
    saturation: { generated: '2026-12-03T18:41:00.000Z', visitorsTo: '2026-10', stayYm: '202610', poolSize: 248 },
    inbound: { generated: '2026-12-03T18:42:00.000Z', months: ['2026-09', '2026-10', '2026-11'], total: [2060871, 2150000, null] }, // 11월은 아직 공표 전
    tradesState: { lastRun: '2026-12-03T18:50:00.000Z' },
    onbid: { updated: '2026-12-03T18:55:00.000Z', items: [1, 2, 3] },
    schools: { updated: '2026-11-30T14:10:04.878Z', kinderUpdated: '2026-12-01T06:37:24.999Z', items: [] },
    ivsLodging: { fetched: '2026-12-02', year: 2025 },
    korLodging: { fetched: '2026-12-02', year: 2025 },
    ivsParty: { year: 2025, extracted: '2026-12-01' },
    ivsQ: { year: 2026, extracted: '2027-01-05', quarters: [1, 2, 3] }, // 해가 바뀐 뒤에 입력해도 조사 연도는 2026
    stations: { asOf: '2026-06-30', rows: [1, 2] },
    lawwatch: { generated: '2026-12-03T18:58:00.000Z', verifiedAt: '2026-12-03', summary: { total: 45, changed: ['B시 도시계획 조례(제2호, 2027.1.1 시행)'], upcoming: [], unknown: 0, ok: false } },
  });
  const by = Object.fromEntries(items.map((x) => [x.id, x]));
  assert.equal(by.permits.updated, '2026-12-04'); // 한국 날짜
  assert.equal(by.permits.auto, 'daily');
  assert.equal(by.visitors.asOf, '2026년 10월');
  assert.equal(by.visitors.staleAfter, '2027-02-01'); // 넉 달 넘게 새 달이 안 들어오면 지연
  assert.equal(by.stay.asOf, '2026년 10월');
  assert.equal(by.ivsLodging.asOf, '2025년');
  assert.equal(by.ivsLodging.staleAfter, '2027-09-01');
  assert.equal(by.ivsParty.auto, 'manual');
  assert.equal(by.ivsParty.updated, '2026-12-01'); // 집계한 날은 파일에 적힌 값만 쓴다(지어내지 않음)
  assert.equal(by.ivsQ.asOf, '2026년 3분기(잠정)');
  assert.equal(by.inbound.asOf, '2026년 10월'); // 값이 있는 마지막 달(달력상 마지막 달이 아님)
  assert.equal(by.inbound.staleAfter, '2027-02-01');
  assert.equal(by.stations.auto, 'manual');
  assert.equal(by.stations.staleAfter, '2027-12-30');
  assert.match(by.law.alert, /개정/);
  assert.equal(by.vworld.expires, '2027-05-30');
  assert.equal(by.vworld.updated, null); // 발급일은 확인한 값이 없어 적지 않는다
  assert.ok(items.every((x) => x.name && x.provider && x.use));
  // 파일이 없으면 updated가 비어 '확인 불가'로 보이게 한다
  const none = Object.fromEntries(buildSources({}).map((x) => [x.id, x]));
  assert.equal(none.visitors.updated, null);
  // 숙박 비중 지수를 못 받은 날(포화도 파일은 있지만 stayYm 없음)은 '받은 날'을 비워 확인 불가로 보이게 한다
  const noStay = Object.fromEntries(buildSources({ saturation: { generated: '2026-12-03T18:41:00.000Z', stayYm: null } }).map((x) => [x.id, x]));
  assert.equal(noStay.stay.updated, null);
});
