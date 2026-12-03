import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recentMonths, aggregateVisitors, aggregateMetro, lawdCodes, acceptCodes } from '../collector/visitors-lib.mjs';

test('recentMonths: 지연 감안해 직전 완결 월까지 24개', () => {
  const m = recentMonths(24, new Date('2026-11-28T00:00:00Z'), 4);
  assert.equal(m.length, 24);
  assert.equal(m[23], '2026-10'); // 11월은 미완결
  assert.equal(m[0], '2024-11');
});

test('recentMonths: 월초에는 두 달 전이 마지막 완결 월', () => {
  const m = recentMonths(3, new Date('2026-12-03T00:00:00Z'), 4);
  assert.deepEqual(m, ['2026-08', '2026-09', '2026-10']);
});

test('aggregateVisitors: 월 합산과 유형 분리', () => {
  const months = ['2026-09', '2026-10'];
  const items = [
    { signguCode: '11110', signguNm: '종로구', touDivCd: '1', touNum: '100.4', baseYmd: '20261001' },
    { signguCode: '11110', signguNm: '종로구', touDivCd: '1', touNum: '100.4', baseYmd: '20261002' },
    { signguCode: '11110', signguNm: '종로구', touDivCd: '2', touNum: '50', baseYmd: '20261001' },
    { signguCode: '11110', signguNm: '종로구', touDivCd: '3', touNum: '7', baseYmd: '20260901' },
  ];
  const { nat, sido, sgg } = aggregateVisitors(items, months);
  assert.deepEqual(sgg['서울|종로구'].local, [0, 201]); // 100.4×2 → 반올림
  assert.deepEqual(sgg['서울|종로구'].out, [0, 50]);
  assert.deepEqual(sgg['서울|종로구'].frgn, [7, 0]);
  assert.deepEqual(sido['서울'].local, [0, 201]);
  assert.deepEqual(nat.out, [0, 50]);
});

test('aggregateVisitors: 시 전체·구 세부 이중집계 방지', () => {
  const months = ['2026-10'];
  const items = [
    { signguCode: '41110', signguNm: '수원시', touDivCd: '1', touNum: '1000', baseYmd: '20261001' },
    { signguCode: '41111', signguNm: '수원시 장안구', touDivCd: '1', touNum: '400', baseYmd: '20261001' },
  ];
  const { nat, sido, sgg } = aggregateVisitors(items, months);
  assert.deepEqual(sgg['경기|수원시'].local, [1000]);
  assert.deepEqual(sgg['경기|수원시 장안구'].local, [400]); // 구 단위도 직접 조회 가능
  assert.deepEqual(sido['경기'].local, [1000]); // 시 전체만 합산
  assert.deepEqual(nat.local, [1000]);
});

test('aggregateVisitors: 세종 명칭 통일·범위 밖 날짜 무시', () => {
  const months = ['2026-10'];
  const items = [
    { signguCode: '36110', signguNm: '세종특별자치시', touDivCd: '2', touNum: '10', baseYmd: '20261001' },
    { signguCode: '36110', signguNm: '세종특별자치시', touDivCd: '2', touNum: '99', baseYmd: '20260801' },
  ];
  const { sgg } = aggregateVisitors(items, months);
  assert.deepEqual(sgg['세종|세종시'].out, [10]);
});

import { mkdtempSync, writeFileSync as wfs, readFileSync as rfs, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pjoin } from 'node:path';
import { restoreSaved } from '../collector/visitors-lib.mjs';

test('restoreSaved: 수집 실패 시 마지막 성공본을 배포 폴더로 복원', () => {
  const dir = mkdtempSync(pjoin(tmpdir(), 'vis-'));
  const saved = pjoin(dir, 'saved.json');
  const out = pjoin(dir, 'out', 'visitors.json');
  wfs(saved, '{"generated":"2026-11-30","months":["2026-10"]}');
  assert.equal(restoreSaved(saved, out), true);
  assert.equal(JSON.parse(rfs(out, 'utf8')).generated, '2026-11-30');
});

test('restoreSaved: 성공본이 없으면 false, 아무것도 만들지 않음', () => {
  const dir = mkdtempSync(pjoin(tmpdir(), 'vis-'));
  const out = pjoin(dir, 'visitors.json');
  assert.equal(restoreSaved(pjoin(dir, 'none.json'), out), false);
  assert.equal(existsSync(out), false);
});

// ── 2026-12-03: 시·도 값은 광역 공식 집계(metcoRegnVisitrDDList)로 — 기초지자체 합산은 공식 설명상 불가(서울 외지인이 3.7배로 부풀었음) ──
test('aggregateMetro: 광역 집계를 시·도 월 합계로, 전국은 시·도 합 — 통합 전후 코드(29·46 → 12)는 한 시·도로 묶고 전환 월을 기록', () => {
  const months = ['2026-06', '2026-07'];
  const row = (areaCode, ymd, div, n) => ({ areaCode, baseYmd: ymd, touDivCd: String(div), touNum: String(n) });
  const items = [
    row('11', '20260601', 1, 100), row('11', '20260602', 2, 40.5), row('11', '20260701', 3, 7),
    row('29', '20260615', 2, 10), row('46', '20260615', 2, 20), // 통합 전: 광주·전남 따로
    row('12', '20260715', 2, 25), // 통합 후
    row('99', '20260715', 2, 999), // 모르는 코드는 버림
  ];
  const r = aggregateMetro(items, months);
  assert.deepEqual(r.sido['서울'], { local: [100, 0], out: [41, 0], frgn: [0, 7] });
  assert.deepEqual(r.sido['전남광주'].out, [30, 25]);
  assert.deepEqual(r.nat.out, [71, 25]);
  assert.deepEqual(r.breaks, { 전남광주: '2026-07' }); // 이 달부터 통합 기준 — 앞뒤 비교 불가
});

test('aggregateMetro: 창 전체가 한 코드면 전환 기록 없음', () => {
  const items = [{ areaCode: '12', baseYmd: '20260801', touDivCd: '2', touNum: '5' }, { areaCode: '12', baseYmd: '20260901', touDivCd: '2', touNum: '6' }];
  assert.deepEqual(aggregateMetro(items, ['2026-08', '2026-09']).breaks, {});
});

test('aggregateMetro: 새 코드와 옛 코드가 같은 날 겹쳐 나오면 새 코드 행만 쓴다 (2026-08 원본: 12는 31일, 29·46은 18일 겹침)', () => {
  const months = ['2026-07', '2026-08'];
  const row = (areaCode, ymd, div, n) => ({ areaCode, baseYmd: ymd, touDivCd: String(div), touNum: String(n) });
  const items = [
    // 7월: 통합 코드에 전부 있고, 옛 코드에는 외국인만 남아 있음
    row('12', '20260710', 1, 500), row('12', '20260710', 2, 100), row('12', '20260710', 3, 8),
    row('29', '20260710', 3, 3), row('46', '20260710', 3, 6),
    // 8월 1일: 옛 코드에도 현지인·외지인이 그대로 남아 겹침
    row('12', '20260801', 1, 510), row('12', '20260801', 2, 110),
    row('29', '20260801', 1, 200), row('46', '20260801', 1, 300), row('29', '20260801', 2, 50), row('46', '20260801', 2, 90),
    // 8월 2일: 통합 코드 행이 없는 날은 옛 코드 값을 그대로 쓴다(빠뜨리지 않음)
    row('29', '20260802', 2, 40), row('46', '20260802', 2, 60),
  ];
  const r = aggregateMetro(items, months);
  assert.deepEqual(r.sido['전남광주'], { local: [500, 510], out: [100, 210], frgn: [8, 0] });
  assert.equal(r.overlapDropped, 6); // 버린 옛 코드 행 수
  assert.deepEqual(r.nat.out, [100, 210]);
});

test('lawdCodes: 방문자 원본에서 시군구 코드표를 뽑는다 — 현지인·외지인 자료가 있는 코드만(폐지 구역에 남은 외국인 행 제외), 코드 순', () => {
  const row = (code, name, div, n) => ({ signguCode: code, signguNm: name, touDivCd: String(div), touNum: String(n), baseYmd: '20261031' });
  const items = [
    row('28275', ' 서해구 ', 1, 100), row('28275', '서해구', 2, 50),
    row('28260', '서구', 3, 7), // 2026-07 폐지된 구: 외국인 행만 며칠 남는다
    row('11110', '종로구', 2, 5),
    row('99999', '모르는 시도', 1, 1), row('1111', '자릿수 틀림', 1, 1), row('41590', '화성시', 1, 0),
  ];
  assert.deepEqual(lawdCodes(items), [{ code: '11110', name: '종로구', sido: '서울' }, { code: '28275', name: '서해구', sido: '인천' }]);
});

test('acceptCodes: 새 코드표가 터무니없이 줄었으면(수집 일부 실패) 덮어쓰지 않는다', () => {
  const prev = Array.from({ length: 269 }, (_, i) => ({ code: String(10000 + i) }));
  assert.equal(acceptCodes(prev, prev.slice(0, 268)), true); // 구 통합 등 소폭 변동
  assert.equal(acceptCodes(prev, [...prev, { code: '99998' }]), true);
  assert.equal(acceptCodes(prev, prev.slice(0, 150)), false);
  assert.equal(acceptCodes(prev, []), false);
  assert.equal(acceptCodes(null, prev), true); // 처음 만들 때
});
