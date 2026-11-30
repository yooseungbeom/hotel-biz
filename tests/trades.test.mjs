import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTrades, normalizeTrade, lawdCodes, planMonths, mergeTrades } from '../collector/trades-lib.mjs';
import { SIDO_BY_PREFIX } from '../collector/visitors-lib.mjs';

const XML = `<?xml version="1.0"?><response><header><resultCode>000</resultCode></header><body><items>
<item><sggCd>44131</sggCd><umdNm>성정동</umdNm><jibun>12-3</jibun><buildingUse>숙박</buildingUse><buildingType>일반</buildingType><buildingAr>1,234.5</buildingAr><plottageAr>500</plottageAr><dealAmount>2,500</dealAmount><dealYear>2026</dealYear><dealMonth>3</dealMonth><dealDay>15</dealDay><floor>7</floor><buildYear>2005</buildYear><cdealDay> </cdealDay></item>
<item><sggCd>44131</sggCd><umdNm>두정동</umdNm><jibun>1</jibun><buildingUse>제2종근린생활시설</buildingUse><buildingAr>300</buildingAr><plottageAr>200</plottageAr><dealAmount>1,000</dealAmount><dealYear>2026</dealYear><dealMonth>3</dealMonth><dealDay>2</dealDay></item>
<item><sggCd>44131</sggCd><umdNm>와촌동</umdNm><jibun>9</jibun><buildingUse>숙박</buildingUse><buildingAr>0</buildingAr><plottageAr>0</plottageAr><dealAmount>800</dealAmount><dealYear>2026</dealYear><dealMonth>2</dealMonth><dealDay>1</dealDay></item>
<item><sggCd>44131</sggCd><umdNm>와촌동</umdNm><jibun>9</jibun><buildingUse>숙박</buildingUse><buildingAr>100</buildingAr><plottageAr>50</plottageAr><dealAmount>900</dealAmount><dealYear>2026</dealYear><dealMonth>2</dealMonth><dealDay>3</dealDay><cdealDay>21</cdealDay><cdealType>O</cdealType></item>
</items><totalCount>4</totalCount></body></response>`;

test('parseTrades: item 태그를 객체 배열로', () => {
  const rows = parseTrades(XML);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].umdNm, '성정동');
  assert.equal(rows[0].dealAmount, '2,500');
});

test('normalizeTrade: 해제된 거래(cdealDay)는 제외', () => {
  const rows = parseTrades(XML).map(normalizeTrade);
  assert.equal(rows[3], null);
});

test('normalizeTrade: 숙박만, 콤마 금액 파싱, ㎡당가', () => {
  const rows = parseTrades(XML).map(normalizeTrade);
  assert.equal(rows[1], null); // 근생 제외
  const t = rows[0];
  assert.equal(t.ym, '2026-03');
  assert.equal(t.amountManwon, 2500);
  assert.equal(t.buildingArea, 1234.5);
  assert.equal(t.unitPrice, Math.round(2500 / 1234.5));
  assert.equal(t.dong, '성정동');
  assert.equal(t.buildingType, '일반');
});

test('normalizeTrade: 건물면적 0이면 unitPrice null', () => {
  const t = parseTrades(XML).map(normalizeTrade)[2];
  assert.equal(t.unitPrice, null);
});

test('lawdCodes: 구가 있는 시의 시 전체 행은 제외, 세종 1건·전남광주 포함', () => {
  const rows = [
    { code: '41110', name: '수원시', sido: '경기' },
    { code: '41111', name: '수원시 장안구', sido: '경기' },
    { code: '36110', name: '세종시', sido: '세종' },
    { code: '29110', name: '동구', sido: '전남광주' },
    { code: '44131', name: '천안시 동남구', sido: '충남' },
  ];
  const codes = lawdCodes(rows);
  assert.ok(!codes.includes('41110'));
  assert.ok(codes.includes('41111'));
  assert.ok(codes.includes('36110'));
  assert.ok(codes.includes('29110'));
});

test('mergeTrades: 갱신된 월은 교체하되 실패한 시군구의 기존 데이터는 유지', () => {
  const prev = [
    { sggCd: 'A', ym: '2026-10', amountManwon: 1 },
    { sggCd: 'B', ym: '2026-10', amountManwon: 2 }, // B는 이번에 실패 → 유지돼야
    { sggCd: 'A', ym: '2026-08', amountManwon: 3 }, // 갱신 대상 아닌 월 → 유지
  ];
  const fresh = [{ sggCd: 'A', ym: '2026-10', amountManwon: 10 }];
  const out = mergeTrades(prev, fresh, new Set(['202610']), new Set(['B']));
  const key = (t) => `${t.sggCd}|${t.ym}|${t.amountManwon}`;
  assert.deepEqual(out.map(key).sort(), ['A|2026-08|3', 'A|2026-10|10', 'B|2026-10|2']);
});

test('SIDO_BY_PREFIX: 2026 통합 전남광주의 새 접두사 12 포함', () => {
  assert.equal(SIDO_BY_PREFIX[12], '전남광주');
});

test('lawd-codes.json: 17개 권역 모두 포함, 전남광주 20곳 이상', () => {
  const rows = JSON.parse(readFileSync(new URL('../collector/lawd-codes.json', import.meta.url), 'utf8'));
  const sidos = new Set(rows.map((r) => r.sido));
  for (const s of ['서울', '부산', '대구', '인천', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남광주', '경북', '경남', '제주']) {
    assert.ok(sidos.has(s), `${s} 누락`);
  }
  assert.ok(rows.filter((r) => r.sido === '전남광주').length >= 20);
});

test('planMonths: 평시엔 최근 2개월, 백필 미완이면 과거 1개월 추가', () => {
  const now = new Date('2026-11-30');
  const fresh = planMonths({}, now);
  assert.deepEqual(fresh.recent, ['202611', '202610']);
  assert.equal(fresh.backfill, '202609'); // 아직 안 된 가장 최근 과거
  const mid = planMonths({ backfillDoneUntil: '202501' }, now);
  assert.equal(mid.backfill, '202412');
  const done = planMonths({ backfillDoneUntil: '202412' }, now, { backfillFloor: '202501' });
  assert.equal(done.backfill, null);
});
