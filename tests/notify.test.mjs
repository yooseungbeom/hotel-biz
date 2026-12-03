import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAlerts, pendingAlerts } from '../collector/notify-lib.mjs';

const NOW = new Date('2026-12-04T03:30:00+09:00');
const lw = (summary) => ({ generated: '2026-12-03T18:58:00.000Z', verifiedAt: '2026-12-03', summary: { total: 45, changed: [], upcoming: [], upcomingChanged: [], unknown: 0, ok: true, ...summary } });
const ok = [{ id: 'permits', name: '숙박업 인허가', auto: 'daily', updated: '2026-12-04', maxAgeDays: 3 }];

test('buildAlerts: 알릴 것이 없으면 빈 목록', () => {
  assert.deepEqual(buildAlerts(lw({}), ok, NOW), []);
  assert.deepEqual(buildAlerts(null, null, NOW), []);
});

test('buildAlerts: 개정 감지·시행 예정 개정(인용 조문 변경)·자료 지연을 종류별로 한 건씩', () => {
  const a = buildAlerts(
    lw({ changed: ['B시 도시계획 조례(제2호, 2027.1.1 시행)'], upcomingChanged: ['농어촌정비법 2027.10.28 제86조', '관광진흥법 2027.2.1 제3조'], ok: false }),
    [...ok, { id: 'visitors', name: '지역별 방문자 수', auto: 'daily', updated: '2026-11-20', maxAgeDays: 4 }],
    NOW,
  );
  assert.deepEqual(a.map((x) => x.kind), ['law-changed', 'law-upcoming', 'sources-late']);
  assert.match(a[0].title, /법령·조례 개정 감지 1건/);
  assert.match(a[0].body, /B시 도시계획 조례/);
  assert.match(a[0].body, /permit\.mjs/); // 무엇을 고쳐야 하는지 안내
  assert.match(a[1].title, /시행 예정 개정 2건/);
  assert.match(a[1].body, /농어촌정비법 2027\.10\.28 제86조/);
  assert.match(a[2].title, /자료 갱신 지연 1종/);
  assert.match(a[2].body, /지역별 방문자 수/);
  assert.ok(a.every((x) => /^[0-9a-f]{12}$/.test(x.hash)));
});

test('buildAlerts: 대조 실패가 전부면(접속 차단 등) 따로 알린다', () => {
  const a = buildAlerts(lw({ unknown: 45, ok: false }), ok, NOW);
  assert.deepEqual(a.map((x) => x.kind), ['law-unknown']);
  assert.match(a[0].body, /45건/);
});

test('pendingAlerts: 같은 내용은 한 번만 알리고, 내용이 바뀌거나 사라졌다 다시 생기면 다시 알린다', () => {
  const a1 = buildAlerts(lw({ upcomingChanged: ['농어촌정비법 2027.10.28 제86조'] }), ok, NOW);
  const r1 = pendingAlerts(a1, {});
  assert.equal(r1.toSend.length, 1);
  const r2 = pendingAlerts(a1, r1.state);
  assert.equal(r2.toSend.length, 0); // 이미 알림
  const a3 = buildAlerts(lw({ upcomingChanged: ['농어촌정비법 2027.10.28 제86조', '관광진흥법 2027.2.1 제3조'] }), ok, NOW);
  assert.equal(pendingAlerts(a3, r2.state).toSend.length, 1); // 내용이 늘면 다시
  const cleared = pendingAlerts([], r2.state);
  assert.deepEqual(cleared.state, {}); // 해소되면 기록을 지워, 다시 생길 때 또 알린다
  assert.equal(pendingAlerts(a1, cleared.state).toSend.length, 1);
});

test('buildAlerts: 자료 지연 알림은 매일 받는 날짜가 바뀌어도 같은 내용으로 본다(매일 새 이슈가 생기지 않게)', () => {
  const item = (updated) => ({ id: 'stay', name: '숙박 비중 지수', auto: 'daily', asOf: '2026년 10월', updated, maxAgeDays: 4, staleAfter: '2027-02-01' });
  const d1 = buildAlerts(lw({}), [item('2027-02-03')], new Date('2027-02-03T03:30:00+09:00'));
  const d2 = buildAlerts(lw({}), [item('2027-02-04')], new Date('2027-02-04T03:30:00+09:00'));
  assert.ok(d1.some((x) => x.kind === 'sources-late'));
  assert.equal(d1.find((x) => x.kind === 'sources-late').hash, d2.find((x) => x.kind === 'sources-late').hash);
  // 기준 시점이 바뀌면(새 자료가 들어왔다가 다시 늦어짐) 다른 내용
  const d3 = buildAlerts(lw({}), [{ ...item('2027-08-04'), asOf: '2027년 3월', staleAfter: '2027-07-01' }], new Date('2027-08-04T03:30:00+09:00'));
  assert.notEqual(d3.find((x) => x.kind === 'sources-late').hash, d1.find((x) => x.kind === 'sources-late').hash);
});

test('buildAlerts: 법령 대조가 며칠째 멈췄거나(결과가 낡음) 여러 건이 이틀 넘게 실패하면 알린다 — 하루 실패는 알리지 않는다', () => {
  const base = { generated: '2026-12-03T18:58:00.000Z', verifiedAt: '2026-12-03', lastOk: '2026-12-03T18:58:00.000Z', summary: { total: 45, changed: [], upcoming: [], upcomingChanged: [], unknown: 0, ok: true } };
  // 결과 파일이 닷새 넘게 묵음(12-04 03:58 생성 → 12-10 03:30) — 단계가 통째로 죽어 옛 파일이 실림
  const stale = buildAlerts(base, [], new Date('2026-12-10T03:30:00+09:00'));
  assert.deepEqual(stale.map((x) => x.kind), ['law-stale']);
  assert.match(stale[0].body, /5일/);
  // 오늘 21건 실패, 마지막 전체 성공이 어제 → 아직 알리지 않음
  const oneDay = { ...base, generated: '2026-12-04T18:58:00.000Z', summary: { ...base.summary, unknown: 21, ok: false } };
  assert.deepEqual(buildAlerts(oneDay, [], new Date('2026-12-05T03:30:00+09:00')), []);
  // 같은 실패가 사흘째 → 알림
  const threeDays = { ...oneDay, generated: '2026-12-06T18:58:00.000Z' };
  const a = buildAlerts(threeDays, [], new Date('2026-12-07T03:30:00+09:00'));
  assert.deepEqual(a.map((x) => x.kind), ['law-unknown']);
  assert.match(a[0].body, /21건/);
  // 한두 건 실패는 사흘이 지나도 알리지 않는다(화면에는 표시됨)
  assert.deepEqual(buildAlerts({ ...threeDays, summary: { ...base.summary, unknown: 2, ok: false } }, [], new Date('2026-12-07T03:30:00+09:00')), []);
});
