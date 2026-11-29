import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtWon } from '../web/js/format.mjs';

test('fmtWon: 원 단위 정확 표시 (만원 반올림 없음)', () => {
  assert.equal(fmtWon(85000), '85,000원');
  assert.equal(fmtWon(25000), '25,000원');
  assert.equal(fmtWon(0), '0원');
  assert.equal(fmtWon(null), '–');
});
