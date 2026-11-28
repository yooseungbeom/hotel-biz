import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deepLinks, summarizeRates, ratesForPlace } from '../web/js/rates.mjs';

test('deepLinks: 3개 사이트, 이름+지역 인코딩', () => {
  const links = deepLinks('호텔 한강', '마포구');
  assert.equal(links.length, 3);
  assert.ok(links[0].url.includes(encodeURIComponent('호텔 한강 마포구')));
  assert.ok(links[1].url.includes('yanolja.com/search/'));
  assert.ok(links[2].url.includes('booking.com'));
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

test('ratesForPlace: 숙소별 최신순', () => {
  const r = ratesForPlace(sample, 'A호텔', '마포구');
  assert.equal(r.length, 2);
  assert.equal(r[0].date, '2026-11-20');
});
