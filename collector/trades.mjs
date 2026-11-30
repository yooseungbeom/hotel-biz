// 상업업무용 실거래가(숙박만) 증분 수집 → web/data/trades/<시도>.json
// 사용: node collector/trades.mjs [--backfill-only] [--budget=800]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadServiceKey } from './config.mjs';
import { parseTrades, normalizeTrade, lawdCodes, planMonths } from './trades-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// 누적 저장소는 repo에 커밋되는 data/trades (web/data는 gitignore·CI 재생성이라 누적 불가)
const OUT_DIR = join(ROOT, 'data', 'trades');
const MIRROR_DIR = join(ROOT, 'web', 'data', 'trades');
const STATE_PATH = join(ROOT, 'data', 'trades-state.json');
const BASE = 'https://apis.data.go.kr/1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade';

const KEY = loadServiceKey();
if (!KEY) { console.error('인증키가 없습니다 (.env DATA_GO_KR_SERVICE_KEY)'); process.exit(1); }

const BUDGET = Number((process.argv.find((a) => a.startsWith('--budget=')) || '').split('=')[1] || 800);

const rows = JSON.parse(readFileSync(join(ROOT, 'collector', 'lawd-codes.json'), 'utf8'));
const onlyCodes = (process.argv.find((a) => a.startsWith('--codes=')) || '').split('=')[1];
let codes = lawdCodes(rows);
if (onlyCodes) codes = codes.filter((c) => onlyCodes.split(',').includes(c));
const nameByCode = Object.fromEntries(rows.map((r) => [r.code, r]));

const state = existsSync(STATE_PATH) ? JSON.parse(readFileSync(STATE_PATH, 'utf8')) : {};
const plan = planMonths(state, new Date());
const months = [...plan.recent];
if (plan.backfill && (months.length + 1) * codes.length <= BUDGET) months.push(plan.backfill);
console.log('수집 대상 월:', months.join(','), '| 시군구', codes.length, '| 예산', BUDGET);

async function fetchMonth(lawd, ym, attempt = 1) {
  const url = `${BASE}?serviceKey=${encodeURIComponent(KEY)}&LAWD_CD=${lawd}&DEAL_YMD=${ym}&numOfRows=2000`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    const text = await res.text();
    if (!text.includes('<resultCode>000<')) {
      if (text.includes('22</')) throw new Error('QUOTA');
      throw new Error('bad response: ' + text.slice(0, 120));
    }
    return parseTrades(text).map(normalizeTrade).filter(Boolean);
  } catch (e) {
    if (e.message === 'QUOTA') throw e;
    if (attempt >= 4) { console.warn(`  실패 ${lawd} ${ym}: ${e.message}`); return null; }
    await new Promise((r) => setTimeout(r, 1500 * attempt));
    return fetchMonth(lawd, ym, attempt + 1);
  }
}

const collected = []; // {sido, item}
const doneMonths = new Set();
let calls = 0;
let quota = false;

outer: for (const ym of months) {
  let okAll = true;
  for (const lawd of codes) {
    if (calls >= BUDGET) { okAll = false; break outer; }
    calls++;
    let items;
    try { items = await fetchMonth(lawd, ym); } catch { quota = true; okAll = false; break outer; }
    if (items === null) { okAll = false; continue; }
    const meta = nameByCode[lawd];
    for (const it of items) collected.push({ sido: meta.sido, item: { ...it, sgg: meta.name } });
  }
  if (okAll) doneMonths.add(ym);
}
console.log(`호출 ${calls}건, 수집 ${collected.length}건, 완료 월: ${[...doneMonths].join(',') || '없음'}${quota ? ' (한도 도달)' : ''}`);

// 시도별 병합: 이번에 "완료된 월"의 기존 항목은 교체, 나머지는 유지
mkdirSync(OUT_DIR, { recursive: true });
const bySido = new Map();
for (const { sido, item } of collected) {
  if (!doneMonths.has(item.ym.replace('-', ''))) continue; // 불완전 월은 반영하지 않음
  if (!bySido.has(sido)) bySido.set(sido, []);
  bySido.get(sido).push(item);
}
const allSidos = new Set([...bySido.keys()]);
for (const r of rows) allSidos.add(r.sido);
for (const sido of allSidos) {
  const path = join(OUT_DIR, `${sido}.json`);
  const prev = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).items || [] : [];
  const kept = prev.filter((it) => !doneMonths.has(it.ym.replace('-', '')));
  const items = [...kept, ...(bySido.get(sido) || [])].sort((a, b) => b.ym.localeCompare(a.ym));
  if (!items.length && !existsSync(path)) continue;
  writeFileSync(path, JSON.stringify({ updated: new Date().toISOString(), items }));
}

// web/data로 미러(배포용)
mkdirSync(MIRROR_DIR, { recursive: true });
for (const sido of allSidos) {
  const src = join(OUT_DIR, `${sido}.json`);
  if (existsSync(src)) writeFileSync(join(MIRROR_DIR, `${sido}.json`), readFileSync(src));
}

// 백필 상태 갱신: 전 시군구 대상 실행에서 백필 월이 완료됐을 때만 전진 (--codes 디버그 실행은 제외)
if (!onlyCodes) {
  if (plan.backfill && doneMonths.has(plan.backfill)) state.backfillDoneUntil = plan.backfill;
  state.lastRun = new Date().toISOString();
  mkdirSync(dirname(STATE_PATH), { recursive: true });
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 1));
  console.log('상태:', JSON.stringify(state));
}
