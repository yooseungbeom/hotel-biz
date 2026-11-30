import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLodgingItem, normalizeOnbid } from '../collector/onbid-lib.mjs';

const RAW = {
  onbidCltrno: 2043556,
  cltrMngNo: '2026-0700-041569',
  onbidPbancNo: 898728,
  prptDivNm: '기타일반재산',
  dspsMthodNm: '매각',
  cltrUsgLclsCtgrNm: '부동산',
  cltrUsgMclsCtgrNm: '상가용및업무용건물',
  cltrUsgSclsCtgrNm: '숙박시설',
  onbidCltrNm: '경기도 시흥시 월곶동 1005-19 숙박시설',
  usbdNft: 3,
  cltrBidBgngDt: '202706141000',
  cltrBidEndDt: '202706291600',
  apslEvlAmt: 3516278430,
  lowstBidPrcIndctCont: '1504000000',
  feeRate: null,
  lctnSdnm: '경기도',
  lctnSggnm: '시흥시',
  lctnEmdNm: '월곶동',
  landSqms: 264.3,
  bldSqms: 996.79,
  pbctStatNm: '입찰예정',
};

test('isLodgingItem: 소분류 숙박시설 또는 이름에 숙박 키워드', () => {
  assert.equal(isLodgingItem(RAW), true);
  assert.equal(isLodgingItem({ ...RAW, cltrUsgSclsCtgrNm: '창고시설', onbidCltrNm: '창고' }), false);
  assert.equal(isLodgingItem({ ...RAW, cltrUsgSclsCtgrNm: '기타', onbidCltrNm: '강릉 모텔 건물' }), true);
});

test('normalizeOnbid: 필드 매핑·금액 숫자화·입찰기간 파싱', () => {
  const it = normalizeOnbid(RAW);
  assert.equal(it.no, '2026-0700-041569');
  assert.equal(it.name, '경기도 시흥시 월곶동 1005-19 숙박시설');
  assert.equal(it.sido, '경기도');
  assert.equal(it.sgg, '시흥시');
  assert.equal(it.cat, '숙박시설');
  assert.equal(it.apprAmt, 3516278430);
  assert.equal(it.minBid, 1504000000);
  assert.equal(it.bidBegin, '2027-06-14 10:00');
  assert.equal(it.bidEnd, '2027-06-29 16:00');
  assert.equal(it.failedCnt, 3);
  assert.equal(it.bldArea, 996.79);
  assert.equal(it.status, '입찰예정');
});
