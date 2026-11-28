import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorsOf } from '../web/js/rates.mjs';

test('authorsOf: 작성자별 건수, 많은 순, by 없으면 미지정', () => {
  const list = [
    { id: '1', name: 'A', by: '승범' },
    { id: '2', name: 'B', by: '승범' },
    { id: '3', name: 'C', by: '친구' },
    { id: '4', name: 'D' },
  ];
  assert.deepEqual(authorsOf(list), [
    { by: '승범', n: 2 },
    { by: '친구', n: 1 },
    { by: '미지정', n: 1 },
  ]);
});
