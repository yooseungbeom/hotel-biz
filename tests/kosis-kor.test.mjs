import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseKorLodging, parseKorParty, KOR_TYPES, buildKorFile } from '../collector/kosis-kor-lib.mjs';

const R = (PRD_DE, C1_NM, ITM_NM, DT) => ({ TBL_NM: '숙박시설유형별 이용 총량 (월·방문지·여행행태·여행유형별)', UNIT_NM: '천박', PRD_DE, C1_NM, ITM_NM, DT: String(DT) });
const rows = [
  R('2024', '전체', '호텔', 100), R('2024', '전체', '모텔/여관', 50), R('2024', '전체', '가족/친지집', 50),
  R('2025', '전체', '호텔', 120), R('2025', '전체', '모텔/여관', 40), R('2025', '전체', '가족/친지집', 40),
  R('2025', '1월', '호텔', 10),
  R('2025', '서울', '호텔', 30), R('2025', '서울', '가족/친지집', 70), // 모텔 행 없음 = 응답 없음
  R('2024', '서울', '호텔', 20), R('2024', '서울', '모텔/여관', 20), R('2024', '서울', '가족/친지집', 60),
  R('2025', '관광여행', '호텔', 99), // 여행행태 분류는 무시
];

test('parseKorLodging: 시도·전국 연도별 숙박유형 천박, 빠진 유형은 0, 월·여행행태 행 제외', () => {
  const p = parseKorLodging(rows);
  assert.deepEqual(p.years, ['2024', '2025']);
  assert.equal(p.nat['2025'].total, 200);
  assert.equal(p.bySido.서울['2025'].total, 100);
  assert.equal(p.bySido.서울['2025'].v[KOR_TYPES.indexOf('모텔/여관')], 0);
  assert.equal(p.bySido.서울['2025'].v[KOR_TYPES.indexOf('호텔')], 30);
  assert.ok(!('관광여행' in p.bySido) && !('1월' in p.bySido));
});

test('parseKorLodging: 표 이름·단위가 다르면 오류', () => {
  assert.throws(() => parseKorLodging(rows.map((r) => ({ ...r, UNIT_NM: '%' }))), /단위/);
  assert.throws(() => parseKorLodging([{ ...rows[0], TBL_NM: '다른 표' }]), /표/);
});

test('parseKorParty: 전국 일행 분포(본인 포함) 연도별, 합계 검증', () => {
  const P = (y, itm, v) => ({ TBL_NM: '관광 숙박여행 동반자 수 분포', PRD_DE: y, C1_NM: '전체', ITM_NM: itm, DT: String(v) });
  const p = parseKorParty([P('2025', '1명', 3), P('2025', '2~3명', 49.9), P('2025', '4~5명', 38.4), P('2025', '6~10명', 7.2), P('2025', '11~20명', 0.9), P('2025', '21명이상', 0.5),
    { TBL_NM: '관광 숙박여행 동반자 수 분포', PRD_DE: '2025', C1_NM: '1인', ITM_NM: '1명', DT: '13' }]);
  assert.deepEqual(p['2025'], [3, 49.9, 38.4, 7.2, 0.9, 0.5]);
  assert.throws(() => parseKorParty([P('2025', '1명', 3), P('2025', '2~3명', 10)]), /합계/);
});

test('buildKorFile: 최신 연도 비율·전년 대비 증감', () => {
  const f = buildKorFile(parseKorLodging(rows), { 2025: [3, 49.9, 38.4, 7.2, 0.9, 0.5] }, '2026-12-01');
  assert.equal(f.year, 2025);
  assert.equal(f.bySido.서울.total, 100);
  assert.equal(f.bySido.서울.yoy, 0); // 100 → 100
  assert.equal(f.nat.yoy, 0);
  assert.equal(f.bySido.서울.share[KOR_TYPES.indexOf('호텔')], 30);
  assert.deepEqual(Object.keys(f.bySido.서울.totals), ['2024', '2025']);
  assert.deepEqual(f.party, [3, 49.9, 38.4, 7.2, 0.9, 0.5]);
});
