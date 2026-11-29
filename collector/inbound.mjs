// 출입국관광통계(한국문화관광연구원) — 방한 외래관광객 월별 수집 → web/data/inbound.json
// 사용: node collector/inbound.mjs [--months=36]
// 활용신청 전(SERVICE_KEY_IS_NOT_REGISTERED)이면 조용히 생략한다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadServiceKey } from './config.mjs';
import { recentMonths } from './visitors-lib.mjs';
import { buildInbound } from './inbound-lib.mjs';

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
const N_MONTHS = Number(args.months) || 36;

const BASE = 'https://apis.data.go.kr/B551940/EdrcntTourismStatsService/getEdrcntTourismStatsList';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'web', 'data');
mkdirSync(OUT, { recursive: true });

class NotRegistered extends Error {}

async function fetchMonth(ym, attempt = 1) {
  // ED_CD=E: 방한 외래관광객(입국). 국적별 행 전부(300행이면 충분).
  const url =
    `${BASE}?serviceKey=${encodeURIComponent(KEY)}&YM=${ym}&ED_CD=E&_type=json&numOfRows=300&pageNo=1`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    const text = await res.text();
    if (text.includes('SERVICE_KEY_IS_NOT_REGISTERED')) throw new NotRegistered();
    if (res.status === 200) {
      const json = JSON.parse(text);
      if (json?.response?.header?.resultCode === '0000') {
        const it = json.response.body?.items?.item;
        return Array.isArray(it) ? it : it && typeof it === 'object' ? [it] : [];
      }
      throw new Error(`result: ${text.slice(0, 120).replace(/\s+/g, ' ')}`);
    }
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 120).replace(/\s+/g, ' ')}`);
  } catch (e) {
    if (e instanceof NotRegistered || attempt >= 5) throw e;
    await new Promise((r) => setTimeout(r, 3000 * attempt));
    return fetchMonth(ym, attempt + 1);
  }
}

const months = recentMonths(N_MONTHS);
console.log(`방한 외래관광객 수집: ${months[0]} ~ ${months[months.length - 1]}`);

const byMonth = {};
try {
  for (const month of months) {
    const items = await fetchMonth(month.replace('-', ''));
    if (items.length) byMonth[month] = items;
    console.log(`[${month}] ${items.length} rows`);
  }
} catch (e) {
  if (e instanceof NotRegistered) {
    console.warn('출입국관광통계 API가 아직 활용신청되지 않았습니다 — 방한객 데이터 생략.');
    process.exit(0);
  }
  throw e;
}

if (!Object.keys(byMonth).length) {
  console.warn('수집된 행이 없습니다 — inbound.json을 갱신하지 않습니다. (통계 공표 지연 가능)');
  process.exit(0);
}

const agg = buildInbound(byMonth, months);
writeFileSync(join(OUT, 'inbound.json'), JSON.stringify({ generated: new Date().toISOString(), ...agg }));
const latest = [...agg.total].reverse().find((v) => v != null);
console.log(`완료: ${Object.keys(byMonth).length}개월, 최근월 ${latest?.toLocaleString('ko-KR')}명 → web/data/inbound.json`);
