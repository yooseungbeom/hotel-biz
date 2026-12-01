// 한국관광공사 관광빅데이터(DataLab) — 기초지자체 방문자수 수집 → web/data/visitors.json
// 사용: node collector/visitors.mjs [--months=24]
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadServiceKey } from './config.mjs';
import { recentMonths, aggregateVisitors, restoreSaved } from './visitors-lib.mjs';

const KEY = loadServiceKey();
if (!KEY) {
  console.error('인증키가 없습니다. .env의 DATA_GO_KR_SERVICE_KEY를 확인하세요.');
  process.exit(1);
}

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? true] : [a, true];
  }),
);
const N_MONTHS = Number(args.months) || 24;

const BASE = 'https://apis.data.go.kr/B551011/DataLabService/locgoRegnVisitrDDList';
const ROWS = 9000; // 1개월 ≈ 792행×31일 ≈ 2.5만 → 3페이지

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'web', 'data');
const SAVED = join(ROOT, 'data', 'visitors.json'); // 마지막 성공본(CI가 커밋) — 수집 실패 시 복원
mkdirSync(OUT, { recursive: true });

class NotRegistered extends Error {}

async function fetchPage(startYmd, endYmd, pageNo, attempt = 1) {
  const url =
    `${BASE}?serviceKey=${encodeURIComponent(KEY)}&numOfRows=${ROWS}&pageNo=${pageNo}` +
    `&MobileOS=ETC&MobileApp=hotelbiz&startYmd=${startYmd}&endYmd=${endYmd}&_type=json`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(90000) });
    const text = await res.text();
    if (text.includes('SERVICE_KEY_IS_NOT_REGISTERED')) throw new NotRegistered();
    if (res.status === 200) {
      const json = JSON.parse(text);
      if (json?.response?.header?.resultCode === '0000') return json.response.body;
      throw new Error(`result: ${text.slice(0, 120).replace(/\s+/g, ' ')}`);
    }
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 120).replace(/\s+/g, ' ')}`);
  } catch (e) {
    if (e instanceof NotRegistered || attempt >= 5) throw e;
    await new Promise((r) => setTimeout(r, 3000 * attempt));
    return fetchPage(startYmd, endYmd, pageNo, attempt + 1);
  }
}

const itemsOf = (body) => {
  const it = body?.items?.item;
  return Array.isArray(it) ? it : it && typeof it === 'object' ? [it] : [];
};

const months = recentMonths(N_MONTHS);
console.log(`방문자수 수집: ${months[0]} ~ ${months[months.length - 1]}`);

const t0 = Date.now();
const all = [];
try {
  for (const month of months) {
    const [y, m] = month.split('-').map(Number);
    const startYmd = `${month.replace('-', '')}01`;
    const endYmd = `${month.replace('-', '')}${new Date(y, m, 0).getDate()}`;
    let page = 1;
    let got = 0;
    let total = Infinity;
    while (got < total) {
      const body = await fetchPage(startYmd, endYmd, page);
      total = Number(body.totalCount) || 0;
      const items = itemsOf(body);
      if (!items.length) break;
      all.push(...items);
      got += items.length;
      page += 1;
    }
    console.log(`[${month}] ${got} rows`);
  }
} catch (e) {
  if (e instanceof NotRegistered) {
    console.warn('관광공사 DataLab API가 아직 활용신청되지 않았습니다 — 방문자 데이터 생략.');
    process.exit(0);
  }
  console.error(`방문자수 수집 실패: ${e?.name || ''} ${e?.message || e}`);
  if (restoreSaved(SAVED, join(OUT, 'visitors.json'))) {
    console.warn('마지막 성공본(data/visitors.json)으로 복원했습니다 — 다음 수집 때 다시 갱신합니다.');
    process.exit(0);
  }
  throw e;
}

if (!all.length) {
  console.warn('수집된 행이 없습니다 — visitors.json을 갱신하지 않습니다.');
  process.exit(0);
}

const aggs = aggregateVisitors(all, months);
const generated = new Date().toISOString();
const body = JSON.stringify({ generated, months, ...aggs });
writeFileSync(join(OUT, 'visitors.json'), body);
mkdirSync(dirname(SAVED), { recursive: true });
writeFileSync(SAVED, body);
console.log(
  `완료 (${Math.round((Date.now() - t0) / 1000)}s): ${all.length} rows → 시군구 ${Object.keys(aggs.sgg).length}곳, web/data/visitors.json`,
);
