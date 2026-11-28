// 전국 인허가 전체 수집 → 정규화 → 집계 → web/data/*.json 생성
// 사용: node collector/collect.mjs [--service=lodging,tourist] [--max-pages=5] [--rows=100]
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { API_BASE, OP_INFO, MAX_ROWS_PER_PAGE, SERVICES, loadServiceKey } from './config.mjs';
import { normalize, dedupeKey } from './normalize.mjs';
import { aggregate, writeAggregates } from './aggregate.mjs';
import { writeMapFiles } from './mapfiles.mjs';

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
const ROWS = Math.min(Number(args.rows) || MAX_ROWS_PER_PAGE, MAX_ROWS_PER_PAGE);
const MAX_PAGES = Number(args['max-pages']) || Infinity;
const ONLY = args.service ? String(args.service).split(',') : null;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'web', 'data');
mkdirSync(OUT, { recursive: true });

async function fetchPage(slug, pageNo, attempt = 1) {
  const url = `${API_BASE}/${slug}/${OP_INFO}?serviceKey=${encodeURIComponent(KEY)}&pageNo=${pageNo}&numOfRows=${ROWS}&returnType=json`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(90000) });
    const text = await res.text();
    if (res.status === 200) {
      const json = JSON.parse(text);
      const body = json?.response?.body;
      if (body) return body;
      throw new Error(`unexpected body: ${text.slice(0, 120)}`);
    }
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 120).replace(/\s+/g, ' ')}`);
  } catch (e) {
    if (attempt >= 6) throw e;
    const delay = 3000 * attempt;
    await new Promise((r) => setTimeout(r, delay));
    return fetchPage(slug, pageNo, attempt + 1);
  }
}

function itemsOf(body) {
  const it = body?.items?.item;
  if (Array.isArray(it)) return it;
  if (it && typeof it === 'object') return [it];
  return [];
}

async function collectService(svc) {
  const first = await fetchPage(svc.slug, 1);
  const total = Number(first.totalCount) || 0;
  const pages = Math.min(Math.ceil(total / ROWS), MAX_PAGES);
  console.log(`[${svc.id}] totalCount=${total}, pages=${pages}`);
  const raws = [...itemsOf(first)];
  let errors = 0;
  const CONCURRENCY = 2;
  let next = 2;
  async function worker() {
    while (next <= pages) {
      const p = next++;
      try {
        const body = await fetchPage(svc.slug, p);
        raws.push(...itemsOf(body));
      } catch (e) {
        errors++;
        console.warn(`[${svc.id}] page ${p} 실패: ${e.message}`);
      }
      if (p % 50 === 0) console.log(`[${svc.id}] ${p}/${pages} pages, ${raws.length} rows`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log(`[${svc.id}] 완료: ${raws.length} rows, 실패 ${errors} pages`);
  return { raws, total, errors };
}

// ── 실행 ───────────────────────────────────────────────────
const t0 = Date.now();
const all = [];
const metaSvc = {};
for (const svc of SERVICES) {
  if (ONLY && !ONLY.includes(svc.id)) continue;
  const { raws, total, errors } = await collectService(svc);
  metaSvc[svc.id] = { name: svc.name, totalCount: total, fetched: raws.length, errorPages: errors };
  for (const raw of raws) {
    const rec = normalize(svc.id, raw);
    if (rec) all.push(rec);
  }
}

// 중복 식별: 숙박업/관광숙박업 양쪽 등록 → 관광숙박업 우선
const byKey = new Map();
for (const r of all) {
  const k = dedupeKey(r);
  if (!k) continue;
  const prev = byKey.get(k);
  if (!prev) { byKey.set(k, r); continue; }
  if (prev.svc !== r.svc) {
    // tourist 쪽을 남긴다
    if (prev.svc === 'tourist') r.dup = true;
    else if (r.svc === 'tourist') prev.dup = true;
    else r.dup = true;
  } else if (prev.id && r.id && prev.id !== r.id) {
    // 같은 서비스 내 동일 주소+상호: 더 최근 인허가만 유지
    if ((r.open || '') > (prev.open || '')) { prev.dup = true; byKey.set(k, r); }
    else r.dup = true;
  }
}
const dupCount = all.filter((r) => r.dup).length;

const aggs = aggregate(all);

// listings: 전체 필드 보존본 (재집계 등 로컬 도구용 — 배포 대상 아님)
const FIELDS = ['name', 'cat', 'svc', 'status', 'open', 'close', 'lng', 'lat', 'rooms', 'sido', 'sgg', 'dong', 'addr'];
const kept = all.filter((r) => !r.dup);
const rows = kept.map((r) => FIELDS.map((f) => r[f] ?? null));

const generated = new Date().toISOString();
const TOOLDATA = join(ROOT, 'data');
mkdirSync(TOOLDATA, { recursive: true });
writeFileSync(join(TOOLDATA, 'listings.json'), JSON.stringify({ generated, fields: FIELDS, rows }));
writeAggregates(OUT, generated, aggs); // regions.json + dong/*.json
const mapOut = writeMapFiles(OUT, generated, kept); // map/index.json + map/points-<시도>.json
writeFileSync(
  join(OUT, 'meta.json'),
  JSON.stringify({ generated, services: metaSvc, records: all.length, dupExcluded: dupCount, mapFiles: mapOut.files, sample: false }, null, 2),
);
console.log(`\n완료 (${Math.round((Date.now() - t0) / 1000)}s): ${all.length} records (중복 제외 ${dupCount}), 시군구 ${Object.keys(aggs.sgg).length}곳`);
console.log(`출력: data/listings.json (${rows.length} rows), web/data/regions.json, map/ ${mapOut.files}개 파일, meta.json`);
