import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtWon, ymKo } from '../web/js/format.mjs';

test('fmtWon: 원 단위 정확 표시 (만원 반올림 없음)', () => {
  assert.equal(fmtWon(85000), '85,000원');
  assert.equal(fmtWon(25000), '25,000원');
  assert.equal(fmtWon(0), '0원');
  assert.equal(fmtWon(null), '–');
});

test('ymKo: YYYY-MM → 한국어 연월 (YYYYMM도 허용, 이상값은 –)', () => {
  assert.equal(ymKo('2026-10'), '2026년 10월');
  assert.equal(ymKo('2026-01'), '2026년 1월');
  assert.equal(ymKo('202609'), '2026년 9월');
  assert.equal(ymKo(null), '–');
  assert.equal(ymKo('abc'), '–');
});
