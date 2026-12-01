// 외래관광객조사 시도별 이용 숙박시설 (KOSIS OpenAPI) → data/ivs-lodging.json
// 키: KOSIS_KEY (환경변수 또는 .env). 없거나 실패하면 기존 파일을 그대로 둔다(연 1회 갱신되는 통계).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { IVS_TABLES, parseIvsTable, buildIvsFile } from './kosis-ivs-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'ivs-lodging.json');
const API = 'https://kosis.kr/openapi/Param/statisticsParameterData.do';

function loadKey() {
  if (process.env.KOSIS_KEY) return process.env.KOSIS_KEY.trim();
  const envPath = join(ROOT, '.env');
  if (!existsSync(envPath)) return null;
  const m = readFileSync(envPath, 'utf8').match(/^\s*KOSIS_KEY\s*=\s*(.+?)\s*$/m);
  return m ? m[1] : null;
}

async function fetchTable(key, tblId) {
  const qs = new URLSearchParams({
    method: 'getList', apiKey: key, orgId: '113', tblId, itmId: 'ALL', objL1: 'ALL',
    format: 'json', jsonVD: 'Y', prdSe: 'Y', newEstPrdCnt: '5',
  });
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${API}?${qs}`, { signal: AbortSignal.timeout(60000) });
      const j = await r.json();
      if (Array.isArray(j)) return j;
      last = new Error(`KOSIS 오류 ${j.err}: ${j.errMsg}`);
      if (j.err === '21' || j.err === '10' || j.err === '11') break; // 요청·키 오류는 재시도 무의미
    } catch (e) { last = e; }
    await new Promise((res) => setTimeout(res, 2000 * (i + 1)));
  }
  throw last;
}

const key = loadKey();
if (!key) { console.log('KOSIS_KEY 없음 — 기존 data/ivs-lodging.json 유지'); process.exit(0); }
const parsed = {};
const failed = [];
for (const [sido, tbl] of Object.entries(IVS_TABLES)) {
  try { parsed[sido] = parseIvsTable(await fetchTable(key, tbl), sido); }
  catch (e) { failed.push(`${sido}: ${e.message}`); }
}
if (failed.length) {
  console.error('실패 — 기존 파일 유지:\n ' + failed.join('\n '));
  process.exit(0);
}
const file = buildIvsFile(parsed, new Date().toISOString().slice(0, 10));
writeFileSync(OUT, JSON.stringify(file) + '\n');
console.log(`외래관광객조사 이용 숙박시설: ${Object.keys(file.bySido).length}개 시도, ${file.years.join('·')}년 (최신 ${file.year})`);
