// 온비드 숙박시설 공매물건 수집 → web/data/onbid.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadServiceKey } from './config.mjs';
import { isLodgingItem, normalizeOnbid } from './onbid-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'web', 'data', 'onbid.json');
const BASE = 'https://apis.data.go.kr/B010003/OnbidRlstListSrvc2/getRlstCltrList2';
const KEY = loadServiceKey();
if (!KEY) { console.error('인증키가 없습니다 (.env DATA_GO_KR_SERVICE_KEY)'); process.exit(1); }

const PRPT = '0007,0010,0005,0002,0003,0006,0008,0011';

async function fetchPage(params, pageNo, attempt = 1) {
  const qs = new URLSearchParams({
    pageNo: String(pageNo), numOfRows: '400', resultType: 'json',
    prptDivCd: PRPT, dspsMthodCd: '0001', bidDivCd: '0001', ...params,
  });
  const url = `${BASE}?serviceKey=${encodeURIComponent(KEY)}&${qs}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    const j = JSON.parse(await res.text());
    if (j.result?.resultCode === '03') return { items: [], total: 0 }; // NODATA
    if (j.header?.resultCode !== '00') throw new Error(JSON.stringify(j).slice(0, 120));
    let items = j.body?.items?.item ?? [];
    if (!Array.isArray(items)) items = [items];
    return { items, total: Number(j.body?.totalCount || 0) };
  } catch (e) {
    if (attempt >= 4) { console.warn(`  실패 p${pageNo}: ${e.message}`); return null; }
    await new Promise((r) => setTimeout(r, 1500 * attempt));
    return fetchPage(params, pageNo, attempt + 1);
  }
}

const seen = new Map();
// 서버측 숙박시설(소분류 10312) 필터 — 수의계약 N/Y 모두
for (const pvct of ['N', 'Y']) {
  let page = 1;
  for (;;) {
    const r = await fetchPage({ pvctTrgtYn: pvct, cltrUsgSclsCtgrId: '10312' }, page);
    if (!r) break;
    for (const raw of r.items) if (isLodgingItem(raw)) {
      const it = normalizeOnbid(raw);
      seen.set(`${it.no}|${it.bidBegin}`, it);
    }
    if (page * 400 >= r.total) break;
    page++;
  }
}
// 이름 키워드 보강(소분류가 기타 등으로 잡힌 콘도·펜션): 전체 1~5페이지만 스캔
for (const pvct of ['N']) {
  for (let page = 1; page <= 5; page++) {
    const r = await fetchPage({ pvctTrgtYn: pvct }, page);
    if (!r || !r.items.length) break;
    for (const raw of r.items) if (isLodgingItem(raw)) {
      const it = normalizeOnbid(raw);
      const k = `${it.no}|${it.bidBegin}`;
      if (!seen.has(k)) seen.set(k, it);
    }
    if (page * 400 >= r.total) break;
  }
}

const items = [...seen.values()].sort((a, b) => String(a.bidEnd).localeCompare(String(b.bidEnd)));
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), items }));
console.log('온비드 숙박 물건:', items.length, '건 →', OUT);
