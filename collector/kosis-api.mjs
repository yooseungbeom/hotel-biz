// KOSIS OpenAPI 공통 — 키 로드 + 표 조회(재시도)
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://kosis.kr/openapi/Param/statisticsParameterData.do';

export function loadKosisKey() {
  if (process.env.KOSIS_KEY) return process.env.KOSIS_KEY.trim();
  const envPath = join(ROOT, '.env');
  if (!existsSync(envPath)) return null;
  const m = readFileSync(envPath, 'utf8').match(/^\s*KOSIS_KEY\s*=\s*(.+?)\s*$/m);
  return m ? m[1] : null;
}

/** orgId 113 표를 itmId=ALL, objL1=ALL로 조회 (objL2를 넣으면 1단 분류 표는 err 21) */
export async function fetchKosisTable(key, tblId, { years = 5, orgId = '113' } = {}) {
  const qs = new URLSearchParams({
    method: 'getList', apiKey: key, orgId, tblId, itmId: 'ALL', objL1: 'ALL',
    format: 'json', jsonVD: 'Y', prdSe: 'Y', newEstPrdCnt: String(years),
  });
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${API}?${qs}`, { signal: AbortSignal.timeout(60000) });
      const j = await r.json();
      if (Array.isArray(j)) return j;
      last = new Error(`KOSIS 오류 ${j.err}: ${j.errMsg}`);
      if (['10', '11', '21'].includes(j.err)) break; // 키·요청 오류는 재시도 무의미
    } catch (e) { last = e; }
    await new Promise((res) => setTimeout(res, 2000 * (i + 1)));
  }
  throw last;
}
