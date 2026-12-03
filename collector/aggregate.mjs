// 지역 집계 (전국/시도/시군구/동) — collect와 reaggregate가 공유
export const YEAR_MIN = new Date().getFullYear() - 14; // 최근 15년

// 객실 수 구간 — 소형(10실 이하)~대형(51실 이상). 지역 규모 적합성 판단용
export const ROOM_BUCKETS = [
  { id: 'r10', label: '10실 이하', max: 10 },
  { id: 'r20', label: '11~20실', max: 20 },
  { id: 'r30', label: '21~30실', max: 30 },
  { id: 'r50', label: '31~50실', max: 50 },
  { id: 'r51', label: '51실 이상', max: Infinity },
];
export function roomBucket(rooms) {
  if (!rooms || rooms <= 0) return null;
  return ROOM_BUCKETS.find((b) => rooms <= b.max).id;
}

function newAgg(asOf) {
  // recent: 수집일 기준 직전 5년 폐업·3년 개폐업 — 달력 연도 합(opensByYear)은 연초에 창이 줄어드는 문제가 있어 따로 센다
  return { open: {}, closed: {}, susp: {}, roomsSum: {}, roomsN: {}, roomsHist: {}, opensByYear: {}, closesByYear: {}, dong: {}, surv: {},
    recent: { asOf, closed5: {}, opens3: {}, closes3: {} } };
}
function bump(obj, key, n = 1) { obj[key] = (obj[key] || 0) + n; }

export function yearsBetween(a, b) {
  return (new Date(b) - new Date(a)) / (365.25 * 24 * 3600 * 1000);
}

export function aggregate(records, now = new Date()) {
  const sido = {};
  const sgg = {};
  const dongBySgg = {}; // '시도|시군구' → { 동: Agg } (시군구별 파일로 분할 저장)
  const asOf = now.toISOString().slice(0, 10);
  const nat = newAgg(asOf); // 전국
  const cutoff5 = new Date(now);
  cutoff5.setFullYear(cutoff5.getFullYear() - 5);
  const cutoff5s = cutoff5.toISOString().slice(0, 10);
  const cutoff3 = new Date(now);
  cutoff3.setFullYear(cutoff3.getFullYear() - 3);
  const cutoff3s = cutoff3.toISOString().slice(0, 10);

  for (const r of records) {
    if (r.dup) continue;
    const targets = [nat];
    if (r.sido) targets.push(sido[r.sido] ??= newAgg(asOf));
    if (r.sido && r.sgg) targets.push(sgg[`${r.sido}|${r.sgg}`] ??= newAgg(asOf));
    if (r.sido && r.sgg && r.dong) targets.push((dongBySgg[`${r.sido}|${r.sgg}`] ??= {})[r.dong] ??= newAgg(asOf));
    const openYear = r.open ? Number(r.open.slice(0, 4)) : null;
    const closeYear = r.close ? Number(r.close.slice(0, 4)) : null;
    for (const a of targets) {
      if (r.status === 'open') bump(a.open, r.cat);
      else if (r.status === 'closed') bump(a.closed, r.cat);
      else if (r.status === 'suspended') bump(a.susp, r.cat);
      if (r.status === 'open' && r.rooms) {
        bump(a.roomsSum, r.cat, r.rooms);
        bump(a.roomsN, r.cat);
        bump(a.roomsHist[r.cat] ??= {}, roomBucket(r.rooms));
      }
      if (openYear && openYear >= YEAR_MIN) bump(a.opensByYear[openYear] ??= {}, r.cat);
      if (closeYear && closeYear >= YEAR_MIN && r.status === 'closed') bump(a.closesByYear[closeYear] ??= {}, r.cat);
      // 수집일 기준 직전 5년·3년 (끝점 포함, 미래 날짜 제외)
      if (r.status === 'closed' && r.close && r.close <= asOf) {
        if (r.close > cutoff5s) bump(a.recent.closed5, r.cat);
        if (r.close > cutoff3s) bump(a.recent.closes3, r.cat);
      }
      if (r.open && r.open > cutoff3s && r.open <= asOf) bump(a.recent.opens3, r.cat);
      if (r.status === 'open' && r.dong) bump(a.dong[r.dong] ??= {}, r.cat);
      // 5년 생존율: 개업한 지 5년 이상 지난 코호트
      // 폐업 상태인데 폐업일이 없으면 언제 문을 닫았는지 몰라 생존 판단 불가 → 코호트에서 제외
      if (r.open && r.open <= cutoff5s && !(r.status === 'closed' && !r.close)) {
        const s = (a.surv[r.cat] ??= { n: 0, alive: 0 });
        s.n++;
        if (!r.close || yearsBetween(r.open, r.close) >= 5) s.alive++;
      }
    }
  }
  // dong 목록은 시군구 단위에서만 의미 — sido/전국/동집계 자신에서는 제거해 용량 절약
  for (const a of [nat, ...Object.values(sido)]) delete a.dong;
  for (const dongs of Object.values(dongBySgg)) for (const a of Object.values(dongs)) delete a.dong;
  // 시군구 dong은 영업 합 상위 12개만
  for (const a of Object.values(sgg)) {
    const entries = Object.entries(a.dong).map(([d, byCat]) => [d, byCat, Object.values(byCat).reduce((x, y) => x + y, 0)]);
    entries.sort((x, y) => y[2] - x[2]);
    a.dong = Object.fromEntries(entries.slice(0, 12).map(([d, byCat]) => [d, byCat]));
  }
  return { nat, sido, sgg, dongBySgg, ruralDongs: ruralDongIndex(records) };
}

/**
 * 동 지역(읍·면이 아닌 곳)에서 영업 중인 농어촌민박을 시군구·법정동별로 센 색인 {'시도|시군구': {동: 수}}.
 * 매물 분석의 농어촌 판정 근거: 농어촌민박은 농어촌(읍·면, 동 지역 중 농촌 고시지역·어촌)·준농어촌에서만 신고할 수 있으므로,
 * 같은 동에 영업 중인 곳이 있으면 그 동이 농어촌으로 인정된 실제 사례가 있다는 뜻이다.
 */
export function ruralDongIndex(records) {
  const out = {};
  for (const r of records) {
    if (r.dup || r.svc !== 'rural' || r.status !== 'open' || !r.sido || !r.sgg || !r.dong) continue;
    if (/[읍면]$/.test(r.dong)) continue;
    bump(out[`${r.sido}|${r.sgg}`] ??= {}, r.dong);
  }
  return out;
}

/** 집계 결과를 web/data에 기록 */
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export function writeAggregates(OUT, generated, { nat, sido, sgg, dongBySgg, ruralDongs }) {
  writeFileSync(join(OUT, 'regions.json'), JSON.stringify({ generated, yearMin: YEAR_MIN, nat, sido, sgg }));
  if (ruralDongs) {
    writeFileSync(join(OUT, 'rural-dongs.json'), JSON.stringify({
      generated, source: '행정안전부 지방행정 인허가 데이터 — 농어촌민박업 영업 중(동 지역 주소만, 법정동별)', bySgg: ruralDongs,
    }));
  }
  const dongDir = join(OUT, 'dong');
  rmSync(dongDir, { recursive: true, force: true }); // 폐지된 지역 파일 잔존 방지
  mkdirSync(dongDir, { recursive: true });
  for (const [key, dongs] of Object.entries(dongBySgg)) {
    writeFileSync(join(dongDir, `${key.replace('|', '__')}.json`), JSON.stringify({ generated, dongs }));
  }
}
