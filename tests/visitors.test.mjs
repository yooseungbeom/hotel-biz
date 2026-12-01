import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recentMonths, aggregateVisitors } from '../collector/visitors-lib.mjs';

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
