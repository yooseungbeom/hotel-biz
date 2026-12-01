// 국민여행조사 — 내국인 숙박시설유형별 이용 총량(시도·연도) + 관광 숙박여행 일행 분포 → data/kor-lodging.json
// 키: KOSIS_KEY. 없거나 실패·검증 불일치면 기존 파일 유지.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KOR_LODGING_TBL, KOR_PARTY_TBL, parseKorLodging, parseKorParty, buildKorFile } from './kosis-kor-lib.mjs';
import { ROOT, loadKosisKey, fetchKosisTable } from './kosis-api.mjs';

const OUT = join(ROOT, 'data', 'kor-lodging.json');
const key = loadKosisKey();
if (!key) { console.log('KOSIS_KEY 없음 — 기존 data/kor-lodging.json 유지'); process.exit(0); }
try {
  const lodging = parseKorLodging(await fetchKosisTable(key, KOR_LODGING_TBL));
  const party = parseKorParty(await fetchKosisTable(key, KOR_PARTY_TBL));
  // 검증: 17개 시도 합 ≈ 전국 (여행지별 집계라 반올림 차이만 허용)
  for (const y of lodging.years) {
    const nat = lodging.nat[y].total;
    const sum = Object.values(lodging.bySido).reduce((a, s) => a + (s[y]?.total || 0), 0);
    const gap = Math.abs(sum - nat) / nat;
    console.log(`${y}: 전국 ${nat.toLocaleString('ko-KR')}천박 · 시도 합 ${Math.round(sum).toLocaleString('ko-KR')}천박 (차이 ${(gap * 100).toFixed(2)}%)`);
    if (gap > 0.02) throw new Error(`${y} 시도 합과 전국 총량 차이 ${(gap * 100).toFixed(1)}%`);
  }
  if (Object.keys(lodging.bySido).length !== 17) throw new Error(`시도 ${Object.keys(lodging.bySido).length}개`);
  const file = buildKorFile(lodging, party, new Date().toISOString().slice(0, 10));
  writeFileSync(OUT, JSON.stringify(file) + '\n');
  console.log(`국민여행조사 내국인 숙박: 17개 시도, ${file.years.join('·')}년 · 일행 분포 ${file.partyYear}년`);
} catch (e) {
  console.error(`실패 — 기존 파일 유지: ${e.message}`);
}
