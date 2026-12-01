// 외래관광객조사 시도별 이용 숙박시설 (KOSIS OpenAPI) → data/ivs-lodging.json
// 키: KOSIS_KEY (환경변수 또는 .env). 없거나 실패하면 기존 파일을 그대로 둔다(연 1회 갱신되는 통계).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IVS_TABLES, parseIvsTable, buildIvsFile } from './kosis-ivs-lib.mjs';
import { ROOT, loadKosisKey, fetchKosisTable } from './kosis-api.mjs';

const OUT = join(ROOT, 'data', 'ivs-lodging.json');
const key = loadKosisKey();
if (!key) { console.log('KOSIS_KEY 없음 — 기존 data/ivs-lodging.json 유지'); process.exit(0); }
const parsed = {};
const failed = [];
for (const [sido, tbl] of Object.entries(IVS_TABLES)) {
  try { parsed[sido] = parseIvsTable(await fetchKosisTable(key, tbl), sido); }
  catch (e) { failed.push(`${sido}: ${e.message}`); }
}
if (failed.length) {
  console.error('실패 — 기존 파일 유지:\n ' + failed.join('\n '));
  process.exit(0);
}
const file = buildIvsFile(parsed, new Date().toISOString().slice(0, 10));
writeFileSync(OUT, JSON.stringify(file) + '\n');
console.log(`외래관광객조사 이용 숙박시설: ${Object.keys(file.bySido).length}개 시도, ${file.years.join('·')}년 (최신 ${file.year})`);
