// 한국관광공사 관광빅데이터(DataLab) — 기초지자체 방문자수 수집 → web/data/visitors.json
// 사용: node collector/visitors.mjs [--months=24]
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadServiceKey } from './config.mjs';
import { recentMonths, aggregateVisitors, aggregateMetro, restoreSaved, lawdCodes, acceptCodes, dayCoverage, pickWindow } from './visitors-lib.mjs';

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

const SVC = 'https://apis.data.go.kr/B551011/DataLabService/';
const OP_LOCAL = 'locgoRegnVisitrDDList'; // 기초지자체(시군구)
const OP_METRO = 'metcoRegnVisitrDDList'; // 광역지자체(시·도) — 기초와 집계 기준이 달라 따로 받는다(기초 합산 불가)
const ROWS = 9000; // 1개월 ≈ 792행×31일 ≈ 2.5만 → 3페이지

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'web', 'data');
const SAVED = join(ROOT, 'data', 'visitors.json'); // 마지막 성공본(CI가 커밋) — 수집 실패 시 복원
mkdirSync(OUT, { recursive: true });

class NotRegistered extends Error {}

async function fetchPage(startYmd, endYmd, pageNo, attempt = 1, op = OP_LOCAL) {
  const url =
    `${SVC}${op}?serviceKey=${encodeURIComponent(KEY)}&numOfRows=${ROWS}&pageNo=${pageNo}` +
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
    return fetchPage(startYmd, endYmd, pageNo, attempt + 1, op);
  }
}

const itemsOf = (body) => {
  const it = body?.items?.item;
  return Array.isArray(it) ? it : it && typeof it === 'object' ? [it] : [];
};

// 원본은 약 30일 늦게 채워진다 — 지난달까지 후보로 받은 뒤, 날짜가 다 찬 달에서 끝나는 창만 쓴다(아래 pickWindow)
const candidates = recentMonths(N_MONTHS + 2, new Date(), 0);
console.log(`방문자수 수집(후보): ${candidates[0]} ~ ${candidates[candidates.length - 1]}`);

const t0 = Date.now();
const fetched = [];
try {
  for (const month of candidates) {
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
      fetched.push(...items);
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

if (!fetched.length) {
  console.warn('수집된 행이 없습니다 — visitors.json을 갱신하지 않습니다.');
  process.exit(0);
}

// 날짜가 다 찬 달까지만: 덜 찬 최근 달은 버리고, 창 안쪽 달이 비었으면 수집 실패로 보고 마지막 성공본을 유지한다
const cov = dayCoverage(fetched);
const win = pickWindow(candidates, cov, N_MONTHS);
if (!win.ok) {
  console.error(`방문자수 수집 결과를 쓰지 않습니다: ${win.reason}`);
  if (restoreSaved(SAVED, join(OUT, 'visitors.json'))) console.warn('마지막 성공본(data/visitors.json)으로 복원했습니다 — 다음 수집 때 다시 갱신합니다.');
  process.exit(0);
}
const months = win.months;
const monthSet = new Set(months);
const all = fetched.filter((it) => monthSet.has(`${String(it.baseYmd).slice(0, 4)}-${String(it.baseYmd).slice(4, 6)}`));
console.log(`사용할 창: ${months[0]} ~ ${months[months.length - 1]}` + (win.dropped.length ? ` (덜 찬 달 제외: ${win.dropped.map((m) => `${m} ${cov[m]?.days ?? 0}/${cov[m]?.of ?? '?'}일`).join(', ')})` : ''));

const aggs = aggregateVisitors(all, months);

// 시군구 코드표(실거래·유치원 수집용)를 최신 달 자료로 다시 뽑는다 — 행정구역이 개편되면 자동으로 따라간다
try {
  const CODES = join(ROOT, 'collector', 'lawd-codes.json');
  const lastYm = months[months.length - 1].replace('-', '');
  const next = lawdCodes(all.filter((it) => String(it.baseYmd || '').startsWith(lastYm)));
  const prev = existsSync(CODES) ? JSON.parse(readFileSync(CODES, 'utf8')) : null;
  const same = prev && JSON.stringify(prev) === JSON.stringify(next);
  if (same) console.log(`시군구 코드표: 변동 없음(${next.length}곳)`);
  else if (acceptCodes(prev, next)) {
    const had = new Set((prev || []).map((r) => r.code));
    const has = new Set(next.map((r) => r.code));
    writeFileSync(CODES, JSON.stringify(next, null, 1));
    console.log(`시군구 코드표 갱신: ${prev?.length ?? 0} → ${next.length}곳 (새 코드 ${next.filter((r) => !had.has(r.code)).map((r) => `${r.code} ${r.name}`).join(', ') || '없음'} / 없어진 코드 ${(prev || []).filter((r) => !has.has(r.code)).map((r) => `${r.code} ${r.name}`).join(', ') || '없음'})`);
  } else console.warn(`시군구 코드표: 새 표(${next.length}곳)가 기존(${prev?.length}곳)보다 크게 줄어 그대로 둡니다`);
} catch (e) {
  console.warn(`시군구 코드표 갱신 실패(${e?.message || e}) — 기존 표 유지`);
}

// 시·도·전국은 광역 공식 집계로 (실패하면 종전처럼 기초 합산을 쓰되 basis에 표시)
const basis = { sgg: '기초지자체 집계', sido: '기초지자체 합산(광역 집계 수집 실패 — 공식 광역 값보다 큼)', nat: '기초지자체 합산(광역 집계 수집 실패)' };
let sidoBreaks = {};
try {
  const metro = [];
  for (const month of months) {
    const [y, m] = month.split('-').map(Number);
    const startYmd = `${month.replace('-', '')}01`;
    const endYmd = `${month.replace('-', '')}${new Date(y, m, 0).getDate()}`;
    let page = 1;
    let got = 0;
    let total = Infinity;
    while (got < total) {
      const b = await fetchPage(startYmd, endYmd, page, 1, OP_METRO);
      total = Number(b.totalCount) || 0;
      const items = itemsOf(b);
      if (!items.length) break;
      metro.push(...items);
      got += items.length;
      page += 1;
    }
  }
  const mt = aggregateMetro(metro, months);
  // 광역 값은 창의 모든 달·모든 날에 자료가 있을 때만 쓴다(빠진 날이 있으면 그 달 합계가 작게 나온다)
  const short = [];
  months.forEach((month, i) => {
    const [y, m] = month.split('-').map(Number);
    const of = new Date(y, m, 0).getDate();
    for (const [sd, ds] of Object.entries(mt.days)) if (ds[i] !== of) short.push(`${sd} ${month} ${ds[i]}/${of}일`);
  });
  if (short.length) console.warn(`광역 집계에 빠진 날이 있음(${short.slice(0, 5).join(', ')}${short.length > 5 ? ` 외 ${short.length - 5}건` : ''}) — 기초 합산 유지`);
  else if (Object.keys(mt.sido).length >= 16) {
    aggs.sido = mt.sido;
    aggs.nat = mt.nat;
    sidoBreaks = mt.breaks;
    basis.sido = '광역지자체 집계';
    basis.nat = '시·도 광역 집계의 합';
    console.log(`광역 집계: ${metro.length} rows → 시·도 ${Object.keys(mt.sido).length}곳` + (Object.keys(sidoBreaks).length ? `, 기준 전환 ${JSON.stringify(sidoBreaks)}` : '') + (mt.overlapDropped ? `, 옛 코드 중복 행 ${mt.overlapDropped}개 제외` : ''));
  } else console.warn(`광역 집계 시·도 수 부족(${Object.keys(mt.sido).length}) — 기초 합산 유지`);
} catch (e) {
  console.warn(`광역 집계 수집 실패(${e?.message || e}) — 시·도 값은 기초 합산으로 대체`);
}

const generated = new Date().toISOString();
const body = JSON.stringify({ generated, months, basis, sidoBreaks, ...aggs });
writeFileSync(join(OUT, 'visitors.json'), body);
mkdirSync(dirname(SAVED), { recursive: true });
writeFileSync(SAVED, body);
console.log(
  `완료 (${Math.round((Date.now() - t0) / 1000)}s): ${all.length} rows → 시군구 ${Object.keys(aggs.sgg).length}곳, web/data/visitors.json`,
);
