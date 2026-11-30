import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, roomBucket, ROOM_BUCKETS } from '../collector/aggregate.mjs';

const rec = (over) => ({ sido: '충남', sgg: '천안시 동남구', dong: '신부동', cat: 'motel', status: 'open', rooms: 25, open: '2015-01-01', ...over });

test('roomBucket: 객실 수 구간', () => {
  assert.deepEqual(ROOM_BUCKETS.map((b) => b.id), ['r10', 'r20', 'r30', 'r50', 'r51']);
  assert.equal(roomBucket(1), 'r10');
  assert.equal(roomBucket(10), 'r10');
  assert.equal(roomBucket(11), 'r20');
  assert.equal(roomBucket(30), 'r30');
  assert.equal(roomBucket(50), 'r50');
  assert.equal(roomBucket(51), 'r51');
  assert.equal(roomBucket(0), null);
  assert.equal(roomBucket(null), null);
});

test('aggregate: 영업 중 업소의 업종별 객실 수 구간 분포(roomsHist)', () => {
  const { sgg, nat } = aggregate([
    rec({ rooms: 8 }),
    rec({ rooms: 25 }),
    rec({ rooms: 28 }),
    rec({ rooms: 60, cat: 'hotel' }),
    rec({ rooms: 15, status: 'closed', close: '2024-01-01' }), // 폐업은 제외
    rec({ rooms: null }), // 객실 미상 제외
  ]);
  const a = sgg['충남|천안시 동남구'];
  assert.deepEqual(a.roomsHist.motel, { r10: 1, r30: 2 });
  assert.deepEqual(a.roomsHist.hotel, { r51: 1 });
  assert.deepEqual(nat.roomsHist.motel, { r10: 1, r30: 2 });
});
