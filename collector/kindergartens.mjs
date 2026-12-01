// 전국 유치원 좌표 수집(유치원알리미 기본현황 basicInfo2) → data/schools/kinder.json(커밋)
// 그리고 배포용 web/data/schools.json(초중고)에 kind:'kinder'로 합쳐 넣는다.
// 교육환경보호구역(교육환경법 제8조·제9조)의 '학교'에는 유치원이 포함 — 매물 판정의 거리 근사에 사용.
// 사용: node collector/kindergartens.mjs   (키: KINDER_API_KEY 환경변수 또는 .env)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseKinder } from './kinder-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SAVED = join(ROOT, 'data', 'schools', 'kinder.json');
const MIRROR = join(ROOT, 'web', 'data', 'schools.json');
const BASE = 'https://e-childschoolinfo.moe.go.kr/api/notice/basicInfo2.do';
const FRESH_DAYS = 7;

function loadKey() {
  if (process.env.KINDER_API_KEY) return process.env.KINDER_API_KEY.trim();
  const envPath = join(ROOT, '.env');
  if (!existsSync(envPath)) return '';
  const m = readFileSync(envPath, 'utf8').match(/^KINDER_API_KEY=(.*)$/m);
  return m ? m[1].trim() : '';
}

const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };

/** 저장본의 유치원을 배포용 schools.json에 합침(기존 kinder 항목은 교체) */
function mergeIntoMirror(saved) {
  const mirror = readJson(MIRROR);
  if (!mirror?.items) { console.warn('web/data/schools.json이 없어 유치원을 합치지 못했습니다.'); return; }
  const kinder = Object.values(saved.bySgg || {}).flat();
  mirror.items = mirror.items.filter((s) => s.kind !== 'kinder').concat(kinder);
  mirror.kinderUpdated = saved.updated;
  writeFileSync(MIRROR, JSON.stringify(mirror));
  console.log(`유치원 ${kinder.length}곳을 web/data/schools.json에 합침 (유치원 기준일 ${saved.updated})`);
}

const prev = readJson(SAVED);
const KEY = loadKey();
if (!KEY) {
  console.warn('KINDER_API_KEY가 없습니다 — 유치원 수집 생략(저장본이 있으면 그것만 합침).');
  if (prev) mergeIntoMirror(prev);
  process.exit(0);
}
if (prev?.updated && (Date.now() - Date.parse(prev.updated)) / 86400000 < FRESH_DAYS) {
  console.log(`유치원 좌표: 최신(${FRESH_DAYS}일 이내) — 저장본만 합침`);
  mergeIntoMirror(prev);
  process.exit(0);
}

const codes = JSON.parse(readFileSync(join(ROOT, 'collector', 'lawd-codes.json'), 'utf8'));
const bySgg = { ...(prev?.bySgg || {}) };
let ok = 0;
const failed = [];
for (const { code, sido, name } of codes) {
  const url = `${BASE}?key=${encodeURIComponent(KEY)}&sidoCode=${code.slice(0, 2)}&sggCode=${code}&pageCnt=2000&currentPage=1`;
  let items = null;
  for (let attempt = 1; attempt <= 3 && items === null; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      items = parseKinder(JSON.parse(await res.text()));
    } catch { items = null; }
    if (items === null) await new Promise((r) => setTimeout(r, 1500 * attempt));
  }
  if (items === null) { failed.push(`${sido} ${name}`); continue; } // 실패한 시군구는 이전 저장본 유지
  bySgg[code] = items;
  ok++;
  await new Promise((r) => setTimeout(r, 150));
}

const total = Object.values(bySgg).flat().length;
if (!ok || total === 0) {
  console.error(`유치원 수집 실패(성공 0곳) — 저장본 유지. 실패: ${failed.slice(0, 5).join(', ')}`);
  if (prev) mergeIntoMirror(prev);
  process.exit(prev ? 0 : 1);
}
const saved = { updated: new Date().toISOString(), source: '유치원알리미 기본현황(basicInfo2)', bySgg };
mkdirSync(dirname(SAVED), { recursive: true });
writeFileSync(SAVED, JSON.stringify(saved));
console.log(`유치원 좌표: ${ok}/${codes.length}개 시군구 성공, ${total}곳${failed.length ? ` · 실패(이전값 유지): ${failed.join(', ')}` : ''}`);
mergeIntoMirror(saved);
