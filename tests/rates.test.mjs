import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deepLinks, summarizeRates, ratesForPlace, encodeShare, decodeShare } from '../web/js/rates.mjs';

test('deepLinks: 4개 사이트, 지역 키워드+상호 인코딩', () => {
  const links = deepLinks('호텔 한강', '마포구');
  assert.equal(links.length, 4);
  assert.ok(links[0].url.includes(encodeURIComponent('마포구 호텔 한강')));
  assert.ok(links[1].url.includes('yanolja.com/search/'));
  assert.ok(links[2].url.includes('yeogi.com/domestic-accommodations?keyword='));
  assert.ok(links[3].url.includes('booking.com'));
});

test('regionKeyword: 시는 접미사 제거, 구·군은 그대로', async () => {
  const { regionKeyword } = await import('../web/js/rates.mjs');
  assert.equal(regionKeyword('천안시 서북구'), '천안');
  assert.equal(regionKeyword('수원시 장안구'), '수원');
  assert.equal(regionKeyword('마포구'), '마포구');
  assert.equal(regionKeyword('울주군'), '울주군');
  assert.equal(regionKeyword('구미시'), '구미');
  assert.equal(regionKeyword(''), '');
});

const sample = [
  { id: '1', name: 'A호텔', sgg: '마포구', dong: '서교동', date: '2026-11-01', price: 80000, soldout: false },
  { id: '2', name: 'A호텔', sgg: '마포구', dong: '서교동', date: '2026-11-20', price: 100000, soldout: false },
  { id: '3', name: 'B모텔', sgg: '마포구', dong: '합정동', date: '2026-11-05', price: 60000, soldout: false },
  { id: '4', name: 'C호텔', sgg: '마포구', dong: '서교동', date: '2026-11-06', price: null, soldout: true },
];

test('summarizeRates: 마감 제외, 동 단위 평균(천원 반올림)', () => {
  const s = summarizeRates(sample, { sgg: '마포구', dong: '서교동' });
  assert.deepEqual(s, { n: 2, avg: 90000 });
  const all = summarizeRates(sample, { sgg: '마포구' });
  assert.equal(all.n, 3);
  assert.equal(summarizeRates(sample, { sgg: '강남구' }), null);
});

test('encodeShare/decodeShare: 압축 왕복, URL 안전 문자', async () => {
  const recs = [
    { id: 'a1', name: '한강 호텔', sgg: '마포구', dong: '서교동', date: '2026-11-28', price: 85000, soldout: false, memo: '주말가 ✓' },
    { id: 'b2', name: 'B모텔', sgg: '마포구', dong: null, date: '2026-11-27', price: null, soldout: true },
  ];
  const s = await encodeShare(recs);
  assert.match(s, /^[01][A-Za-z0-9_-]+$/); // 해시·URL에 안전
  const back = await decodeShare(s);
  assert.deepEqual(back, recs);
});

test('decodeShare: 깨진 입력은 null', async () => {
  assert.equal(await decodeShare('1!!!깨진값'), null);
  assert.equal(await decodeShare('0'), null);
});

test('ratesForPlace: 숙소별 최신순', () => {
  const r = ratesForPlace(sample, 'A호텔', '마포구');
  assert.equal(r.length, 2);
  assert.equal(r[0].date, '2026-11-20');
});
