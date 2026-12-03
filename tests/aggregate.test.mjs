import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, roomBucket, ROOM_BUCKETS, ruralDongIndex } from '../collector/aggregate.mjs';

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

test('5년 생존율 코호트: 폐업 상태인데 폐업일이 없으면 생존으로 세지 않고 코호트에서 제외', () => {
  const recs = [
    { cat: 'urban', status: 'open', open: '2015-01-01', close: null, sido: '서울', sgg: '마포구' },        // 생존
    { cat: 'urban', status: 'closed', open: '2015-01-01', close: '2017-01-01', sido: '서울', sgg: '마포구' }, // 5년 안 폐업
    { cat: 'urban', status: 'closed', open: '2015-01-01', close: null, sido: '서울', sgg: '마포구' },       // 폐업일 모름 → 제외
  ];
  const { nat } = aggregate(recs);
  assert.deepEqual(nat.surv.urban, { n: 2, alive: 1 });
});

// ── 2026-12-03: '최근 5년·3년'은 달력 연도가 아니라 수집일 기준 직전 60·36개월 ──
test('aggregate: recent — 수집일 기준 직전 5년 폐업·3년 개폐업(연초에도 창 길이가 줄지 않음)', () => {
  const now = new Date('2027-01-10T00:00:00Z'); // 달력 연도 합이면 2027년이 열흘뿐이라 5년이 4년으로 줄어드는 시점
  const recs = [
    { cat: 'motel', status: 'closed', sido: '서울', sgg: '중구', open: '2010-01-01', close: '2022-02-01' }, // 4.9년 전 폐업 → 포함
    { cat: 'motel', status: 'closed', sido: '서울', sgg: '중구', open: '2010-01-01', close: '2021-12-31' }, // 5년 넘음 → 제외
    { cat: 'motel', status: 'closed', sido: '서울', sgg: '중구', open: '2015-01-01', close: '2024-06-01' }, // 3년 안 폐업
    { cat: 'motel', status: 'open', sido: '서울', sgg: '중구', open: '2024-03-01', close: null }, // 3년 안 개업
    { cat: 'motel', status: 'open', sido: '서울', sgg: '중구', open: '2023-12-31', close: null }, // 3년 넘은 개업
  ];
  const { sgg, nat } = aggregate(recs, now);
  assert.deepEqual(sgg['서울|중구'].recent, { asOf: '2027-01-10', closed5: { motel: 2 }, opens3: { motel: 1 }, closes3: { motel: 1 } });
  assert.equal(nat.recent.closed5.motel, 2);
});

test('ruralDongIndex: 동 지역(읍·면 아님)의 영업 중 농어촌민박을 시군구·법정동별로 센다', () => {
  const recs = [
    { svc: 'rural', status: 'open', sido: '강원', sgg: '동해시', dong: '묵호진동' },
    { svc: 'rural', status: 'open', sido: '강원', sgg: '동해시', dong: '묵호진동' },
    { svc: 'rural', status: 'closed', sido: '강원', sgg: '동해시', dong: '묵호진동' }, // 폐업 제외
    { svc: 'rural', status: 'open', sido: '강원', sgg: '평창군', dong: '봉평면' }, // 읍·면 제외
    { svc: 'hanok', status: 'open', sido: '강원', sgg: '동해시', dong: '묵호진동' }, // 다른 업종 제외
    { svc: 'rural', status: 'open', sido: '강원', sgg: '동해시', dong: '어달동', dup: true }, // 중복 제외
    { svc: 'rural', status: 'open', sido: '제주', sgg: '서귀포시', dong: '법환동' },
  ];
  assert.deepEqual(ruralDongIndex(recs), { '강원|동해시': { 묵호진동: 2 }, '제주|서귀포시': { 법환동: 1 } });
});
