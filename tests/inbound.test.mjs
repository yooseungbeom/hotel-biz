import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthlyTotal, buildInbound } from '../collector/inbound-lib.mjs';

test('monthlyTotal: 전체/합계 행이 있으면 그 값을 사용', () => {
  const items = [
    { natKorNm: '일본', num: '100' },
    { natKorNm: '중국', num: '200' },
    { natKorNm: '전 체', num: '350' }, // 공백 포함 표기
  ];
  assert.equal(monthlyTotal(items), 350);
});

test('monthlyTotal: 합계 행이 없으면 대륙 소계 제외하고 합산 (호주는 국가라 포함)', () => {
  const items = [
    { natKorNm: '일본', num: 100 },
    { natKorNm: '호주', num: 50 }, // 국가 — 포함
    { natKorNm: '아시아주', num: 100 }, // 대륙 소계 — 제외
    { natKorNm: '미주', num: 30 }, // 대륙 소계 — 제외
    { natKorNm: '교포소계', num: 10 }, // 제외
  ];
  assert.equal(monthlyTotal(items), 150);
});

test('buildInbound: 월 정렬·누락 월 null·YoY 계산', () => {
  const byMonth = {
    '2025-01': [{ natKorNm: '전체', num: 1000 }],
    '2026-01': [{ natKorNm: '전체', num: 1200 }],
  };
  const months = ['2025-01', '2025-02', '2026-01'];
  const r = buildInbound(byMonth, months);
  assert.deepEqual(r.months, months);
  assert.deepEqual(r.total, [1000, null, 1200]);
  assert.ok(Math.abs(r.yoy - 0.2) < 1e-9); // 최근월 vs 12개월 전
});

test('buildInbound: 전년 동월 자료 없으면 yoy null', () => {
  const r = buildInbound({ '2026-01': [{ natKorNm: '전체', num: 1200 }] }, ['2025-12', '2026-01']);
  assert.equal(r.yoy, null);
});
