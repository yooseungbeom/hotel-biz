// 포화도(객실당 숙박 수요) 수집·집계 → web/data/saturation.json
// 입력: data/listings.json(collect.mjs 산출) + web/data/visitors.json(visitors.mjs 산출)
//      + 관광 수요 강도 API 숙박 비중(areaTarSjrnDsList, 미승인·장애 시 생략)
// 사용: node collector/saturation.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadServiceKey } from './config.mjs';
import { SIDO_BY_PREFIX } from './visitors-lib.mjs';
import { buildSaturation } from './saturation-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'web', 'data');
mkdirSync(OUT, { recursive: true });

const LISTINGS = join(ROOT, 'data', 'listings.json');
const VISITORS = join(OUT, 'visitors.json');
if (!existsSync(LISTINGS) || !existsSync(VISITORS)) {
  console.warn('listings.json 또는 visitors.json이 없어 포화도 집계를 건너뜁니다.');
  process.exit(0);
}

const lst = JSON.parse(readFileSync(LISTINGS, 'utf8'));
const idx = Object.fromEntries(lst.fields.map((f, i) => [f, i]));
const records = lst.rows.map((r) => ({
  status: r[idx.status], rooms: r[idx.rooms], sido: r[idx.sido], sgg: r[idx.sgg],
  svc: r[idx.svc], cat: r[idx.cat], area: idx.area != null ? r[idx.area] : null, // area는 2026-12-03부터 수집
  uptae: idx.uptae != null ? r[idx.uptae] : null, // 세부업종(관광호텔업 등) — 객실 수 법정 하한·상한 적용
}));
const visitors = JSON.parse(readFileSync(VISITORS, 'utf8'));

// ── 숙박 비중 지수 (areaTarSjrnDsList, tarSjrnDsIxCd=2102) ──────
// 퍼센트가 아니라 지역 간 상대 지수(월마다 재표준화) — 수요에 곱하지 않고 값과 전국 순위만 화면에 함께 보여 준다.
const BASE = 'https://apis.data.go.kr/B551011/AreaTarDemDsService/areaTarSjrnDsList';
const KEY = loadServiceKey();

async function fetchStayArea(areaCd, baseYm) {
  const url =
    `${BASE}?serviceKey=${encodeURIComponent(KEY)}&MobileOS=ETC&MobileApp=hotelbiz` +
    `&numOfRows=200&_type=json&baseYm=${baseYm}&areaCd=${areaCd}&tarSjrnDsIxCd=2102`;
  const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
  const text = await res.text();
  if (text.includes('SERVICE_KEY_IS_NOT_REGISTERED')) throw Object.assign(new Error('not-registered'), { skip: true });
  const it = JSON.parse(text)?.response?.body?.items?.item;
  return Array.isArray(it) ? it : it && typeof it === 'object' ? [it] : [];
}

async function collectStay() {
  if (!KEY) return null;
  const areaCds = [...new Set(Object.keys(SIDO_BY_PREFIX))];
  // 완결 월 탐색: 2달 전부터 최대 5달 거슬러 올라가며 데이터가 있는 달 사용
  const now = new Date();
  for (let back = 2; back <= 6; back++) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const baseYm = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
    try {
      const first = await fetchStayArea(areaCds[0], baseYm);
      if (!first.length) continue;
      const bySgg = {};
      const bySido = {};
      const put = (items) => {
        for (const it of items) {
          const sd = SIDO_BY_PREFIX[String(it.signguCd || '').slice(0, 2)] ?? SIDO_BY_PREFIX[String(it.areaCd)];
          const val = Number(it.tarSjrnDsIxVal);
          if (!sd || !Number.isFinite(val)) continue;
          if (String(it.signguCd) === '0') bySido[sd] = val; // 시도 전체 행
          else {
            let name = String(it.signguNm || '').trim();
            if (sd === '세종') name = '세종시';
            bySgg[`${sd}|${name}`] = val;
          }
        }
      };
      put(first);
      for (const cd of areaCds.slice(1)) put(await fetchStayArea(cd, baseYm));
      console.log(`숙박 비중: ${baseYm} 기준 시군구 ${Object.keys(bySgg).length}곳`);
      return { baseYm, bySgg, bySido };
    } catch (e) {
      if (e.skip) { console.warn('관광 수요 강도 API 미승인 — 숙박 비중 없이 집계.'); return null; }
      console.warn(`숙박 비중 ${baseYm} 조회 실패(${e.message}) — 다음 달 시도`);
    }
  }
  console.warn('숙박 비중 데이터를 찾지 못해 방문자 기준으로만 집계합니다.');
  return null;
}

const stay = await collectStay();
const sat = buildSaturation(records, visitors, stay);
const generated = new Date().toISOString();
writeFileSync(
  join(OUT, 'saturation.json'),
  JSON.stringify({ generated, visitorsTo: visitors.months?.at(-1) ?? null, stayYm: stay?.baseYm ?? null, poolSize: sat.poolSize, bounds: sat.bounds, bySgg: sat.bySgg }),
);
console.log(`완료: 시군구 ${Object.keys(sat.bySgg).length}곳 (백분위 모집단 ${sat.poolSize}) → web/data/saturation.json`);
