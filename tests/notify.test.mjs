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
