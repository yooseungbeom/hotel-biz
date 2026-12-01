// 전국 초·중·고 좌표 수집 → data/schools/schools.json(커밋) + web/data/schools.json 미러
// 교육환경보호구역 반경 근사용. 유치원은 collector/kindergartens.mjs(유치원알리미)가 배포본에 합친다.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadServiceKey } from './config.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'schools', 'schools.json');
const MIRROR = join(ROOT, 'web', 'data', 'schools.json');
const BASE = 'https://api.data.go.kr/openapi/tn_pubr_public_elesch_mskul_lc_api';
const KEY = loadServiceKey();
if (!KEY) { console.error('인증키가 없습니다'); process.exit(1); }

const KIND = { 초등학교: 'elem', 중학교: 'mid', 고등학교: 'high' };

// 월 1회면 충분: 산출물이 30일 이내면 미러만 하고 종료
if (existsSync(OUT)) {
  const prev = JSON.parse(readFileSync(OUT, 'utf8'));
  const ageDays = (Date.now() - Date.parse(prev.updated)) / 86400000;
  if (ageDays < 30 && prev.items?.length) {
    mkdirSync(dirname(MIRROR), { recursive: true });
    writeFileSync(MIRROR, JSON.stringify(prev));
    console.log(`학교 좌표: 최신(${ageDays.toFixed(0)}일) — 미러만 수행 (${prev.items.length}건)`);
    process.exit(0);
  }
}

const items = [];
let page = 1;
for (;;) {
  const url = `${BASE}?serviceKey=${encodeURIComponent(KEY)}&pageNo=${page}&numOfRows=1000&type=json`;
  let j;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      j = JSON.parse(await res.text());
      break;
    } catch (e) {
      if (attempt >= 4) { console.error('페이지 실패', page, e.message); process.exit(1); }
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  let rows = j.body?.items ?? [];
  if (rows.item) rows = rows.item;
  if (!Array.isArray(rows)) rows = [rows];
  if (!rows.length) break;
  for (const r of rows) {
    if (r.operSttus && r.operSttus !== '운영') continue; // 폐교 제외
    const kind = KIND[r.schoolSe];
    const lat = Number(r.latitude), lng = Number(r.longitude);
    if (!kind || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    items.push({ name: r.schoolNm, kind, lat: +lat.toFixed(6), lng: +lng.toFixed(6) });
  }
  const total = Number(j.body?.totalCount || 0);
  if (page * 1000 >= total) break;
  page++;
}

const out = { updated: new Date().toISOString(), items };
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out));
mkdirSync(dirname(MIRROR), { recursive: true });
writeFileSync(MIRROR, JSON.stringify(out));
console.log('학교 좌표:', items.length, '건');
