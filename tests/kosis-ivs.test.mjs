import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIvsTable, buildIvsFile, IVS_COLS } from '../collector/kosis-ivs-lib.mjs';

// KOSIS getList 행 흉내: 열(항목) 순서가 표준과 다르고, 2025년엔 '민박/펜션' 행이 아예 없으며, '기타'가 국적·목적에 두 번 나온다
const R = (PRD_DE, C1, C1_NM, ITM_NM, DT) => ({ TBL_NM: '이용 숙박시설_대전', PRD_DE, C1, C1_NM, ITM_NM, DT: String(DT) });
const ORDER = [['A0', '전체'], ['A1', '1월'], ['B4', '4분기'], ['N1', '중국'], ['N2', '일본'], ['N9', '기타'], ['S1', '남성'], ['P5', '기타'], ['T1', '개별여행'], ['T3', '단체여행']];
const YEAR = {
  2024: { 호텔: 50, '친척 또는 친구 집': 20, '학교/회사 기숙사 연수원 등': 20, '게스트하우스/호스텔': 5, '민박/펜션': 5 },
  2025: { 호텔: 48.6, '친척 또는 친구 집': 23.5, '학교/회사 기숙사 연수원 등': 17.7, '게스트하우스/호스텔': 2.3, '모텔/여관': 1, '콘도미니엄/리조트': 0.6, 기타: 6.2 },
};
const rows = [];
for (const [yr, items] of Object.entries(YEAR)) {
  for (const [c1, nm] of ORDER) {
    for (const [itm, v] of Object.entries(items)) rows.push(R(yr, c1, nm, itm, nm === '전체' ? v : nm === '기타' && c1 === 'P5' ? 99 : 7));
  }
}

test('parseIvsTable: 항목명으로 표준 열에 맞추고 빠진 유형은 null + missing', () => {
  const p = parseIvsTable(rows, '대전');
  const y = p.years['2025'];
  assert.deepEqual(y.all, [48.6, 23.5, 2.3, null, 1, 17.7, 0.6, 6.2]);
  assert.deepEqual(y.missing, ['민박/펜션']);
  assert.equal(y.all[IVS_COLS.indexOf('학교/회사 기숙사, 연수원 등')], 17.7); // 쉼표 없는 항목명도 매칭
  assert.deepEqual(p.years['2024'].missing, ['모텔/여관', '콘도미니엄/리조트', '기타']);
});

test('parseIvsTable: 국적은 4분기~남성 사이만 — 방한목적 "기타"(P5)가 국적으로 섞이지 않음', () => {
  const y = parseIvsTable(rows, '대전').years['2025'];
  assert.deepEqual(Object.keys(y.nat).sort(), ['일본', '중국']); // 주요 5개국만, 국적 '기타'도 제외
  assert.equal(y.nat.중국[0], 7);
  assert.ok(!JSON.stringify(y).includes('99'));
  assert.deepEqual(Object.keys(y.trip), ['개별여행', '단체여행']);
});

test('parseIvsTable: 다른 시도 표가 오면 오류(표 ID 매핑 검증)', () => {
  assert.throws(() => parseIvsTable(rows, '서울'), /표 이름 불일치/);
});

test('parseIvsTable: 합계가 100%가 아니면 오류', () => {
  const bad = rows.map((r) => (r.C1 === 'A0' && r.ITM_NM === '호텔' && r.PRD_DE === '2025' ? { ...r, DT: '10' } : r));
  assert.throws(() => parseIvsTable(bad, '대전'), /합계/);
});

test('buildIvsFile: 최신 연도 값 + 연도별 전체 추이', () => {
  const f = buildIvsFile({ 대전: parseIvsTable(rows, '대전') }, '2026-12-01');
  assert.equal(f.year, 2025);
  assert.deepEqual(f.years, [2024, 2025]);
  assert.deepEqual(f.bySido.대전.all, [48.6, 23.5, 2.3, null, 1, 17.7, 0.6, 6.2]);
  assert.deepEqual(Object.keys(f.bySido.대전.trend), ['2024', '2025']);
  assert.equal(f.bySido.대전.trend['2024'][0], 50);
});
