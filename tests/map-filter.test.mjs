import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusPass, bubbleCount, STATUS_MODES, modeFrom } from '../web/js/map-filter.mjs';

test('modeFrom: 폐업 포함 꺼짐이면 선택값과 무관하게 영업 중만', () => {
  assert.equal(modeFrom(false, 'all'), 'open');
  assert.equal(modeFrom(false, 'closed'), 'open');
});

test('modeFrom: 폐업 포함 켜짐이면 선택 박스 값을 따름', () => {
  assert.equal(modeFrom(true, 'all'), 'all');
  assert.equal(modeFrom(true, 'open'), 'open');
  assert.equal(modeFrom(true, 'closed'), 'closed');
});

test('modeFrom: 알 수 없는 값은 전체로', () => {
  assert.equal(modeFrom(true, 'x'), 'all');
});

test('statusPass: open 모드는 영업 중만', () => {
  assert.equal(statusPass('open', 'open'), true);
  assert.equal(statusPass('closed', 'open'), false);
  assert.equal(statusPass('suspended', 'open'), false);
});

test('statusPass: all 모드는 전부', () => {
  for (const s of ['open', 'closed', 'suspended']) assert.equal(statusPass(s, 'all'), true);
});

test('statusPass: closed 모드는 폐업만 (영업·휴업 제외)', () => {
  assert.equal(statusPass('closed', 'closed'), true);
  assert.equal(statusPass('open', 'closed'), false);
  assert.equal(statusPass('suspended', 'closed'), false);
});

test('bubbleCount: 모드별 시군구 버블 숫자', () => {
  const agg = { open: { motel: 10, hotel: 2 }, closed: { motel: 7, hotel: 1 } };
  const cats = ['motel', 'hotel'];
  assert.equal(bubbleCount(agg, cats, 'open'), 12);
  assert.equal(bubbleCount(agg, cats, 'all'), 20);
  assert.equal(bubbleCount(agg, cats, 'closed'), 8);
});

test('bubbleCount: closed 집계가 없으면 0', () => {
  assert.equal(bubbleCount({ open: { motel: 3 } }, ['motel'], 'closed'), 0);
});

test('STATUS_MODES: 선택 박스 옵션 순서 (전체가 기본)', () => {
  assert.deepEqual(STATUS_MODES.map((m) => m.id), ['all', 'open', 'closed']);
});
