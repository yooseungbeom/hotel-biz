// 배포 전 데이터 일관성 검사 — 각 함수는 {name, ok, detail} 또는 그 배열을 돌려준다
const sortedJson = (o) => JSON.stringify(Object.entries(o || {}).sort());
const countBy = (rows, idx, pred) => {
  const o = {};
  for (const r of rows) if (pred(r)) o[r[idx.cat]] = (o[r[idx.cat]] || 0) + 1;
  return o;
};

/** 지도 포인트(시도 파일) ↔ regions.json 집계 ↔ meta.json 레코드 수 */
export function checkRegionsVsPoints(regions, sets, meta) {
  const out = [];
  const natOpen = {}, natClosed = {};
  let total = 0;
  const badSido = [];
  for (const [s, { idx, rows }] of Object.entries(sets)) {
    total += rows.length;
    const o = countBy(rows, idx, (r) => r[idx.status] === 'open');
    const c = countBy(rows, idx, (r) => r[idx.status] === 'closed');
    for (const [k, v] of Object.entries(o)) natOpen[k] = (natOpen[k] || 0) + v;
    for (const [k, v] of Object.entries(c)) natClosed[k] = (natClosed[k] || 0) + v;
    if (s !== '기타' && sortedJson(o) !== sortedJson(regions.sido?.[s]?.open)) badSido.push(s);
  }
  out.push({ name: '전국 영업 수(업종별) = 지도 포인트 합', ok: sortedJson(natOpen) === sortedJson(regions.nat.open) });
  out.push({ name: '전국 폐업 수(업종별) = 지도 포인트 합', ok: sortedJson(natClosed) === sortedJson(regions.nat.closed) });
  out.push({ name: '시도별 영업 수 = 지도 포인트', ok: !badSido.length, detail: badSido.join(',') });
  out.push({ name: '수집 레코드 − 중복 제외 = 지도 포인트 수', ok: meta.records - meta.dupExcluded === total, detail: `${meta.records}−${meta.dupExcluded} vs ${total}` });
  return out;
}

/** 5년 생존율 코호트 재계산(폐업 상태+폐업일 없음은 제외) ↔ regions.nat.surv */
export function checkSurvival(regions, sets, now = new Date()) {
  const cut = new Date(now); cut.setFullYear(cut.getFullYear() - 5);
  const cs = cut.toISOString().slice(0, 10);
  const yrs = (a, b) => (new Date(b) - new Date(a)) / (365.25 * 864e5);
  const s = {};
  for (const { idx, rows } of Object.values(sets)) for (const r of rows) {
    const o = r[idx.open], c = r[idx.close];
    if (!o || o > cs || (r[idx.status] === 'closed' && !c)) continue;
    const a = (s[r[idx.cat]] ??= { n: 0, alive: 0 });
    a.n++;
    if (!c || yrs(o, c) >= 5) a.alive++;
  }
  const bad = Object.keys(s).filter((k) => regions.nat.surv?.[k]?.n !== s[k].n || regions.nat.surv?.[k]?.alive !== s[k].alive);
  return { name: '5년 생존율 코호트 = 포인트 재계산', ok: !bad.length, detail: bad.join(',') };
}

/** 수집일 기준 직전 5년 폐업·3년 개폐업(regions.nat.recent) = 지도 포인트 재계산. recent가 없으면(구버전 집계) 통과 */
export function checkRecent(regions, sets) {
  const rc = regions.nat?.recent;
  if (!rc?.asOf) return { name: '직전 5년 폐업·3년 개폐업 = 포인트 재계산', ok: true, detail: '집계에 recent 없음(구버전)' };
  const back = (y) => { const d = new Date(`${rc.asOf}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - y); return d.toISOString().slice(0, 10); };
  const c5 = back(5), c3 = back(3);
  const got = { closed5: {}, opens3: {}, closes3: {} };
  const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
  for (const { idx, rows } of Object.values(sets)) for (const r of rows) {
    const o = r[idx.open], c = r[idx.close], cat = r[idx.cat];
    if (r[idx.status] === 'closed' && c && c <= rc.asOf) {
      if (c > c5) bump(got.closed5, cat);
      if (c > c3) bump(got.closes3, cat);
    }
    if (o && o > c3 && o <= rc.asOf) bump(got.opens3, cat);
  }
  const bad = ['closed5', 'opens3', 'closes3'].filter((k) => sortedJson(got[k]) !== sortedJson(rc[k]));
  return { name: '직전 5년 폐업·3년 개폐업 = 포인트 재계산', ok: !bad.length, detail: bad.join(',') || `${rc.asOf} 기준` };
}

/** 비율 행들의 합계가 100%(±tol)인지 */
export function checkPercentRows(name, rows, tol = 1) {
  const bad = rows.filter((a) => Math.abs(a.reduce((x, v) => x + (v || 0), 0) - 100) > tol);
  return { name, ok: rows.length > 0 && !bad.length, detail: bad.length ? `${bad.length}행 어긋남` : `${rows.length}행` };
}

/** 반경 집계 카드(licensedNear) = 전국 전수 계산 */
export function checkRadius(lib, index, sets, points, now = new Date()) {
  const rad = (d) => (d * Math.PI) / 180;
  const hav = (a, b, c, d) => 2 * 6371000 * Math.asin(Math.sqrt(Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2));
  return points.map(([nm, lat, lng]) => {
    const r = lib.licensedNear(lib.sidosNear(index, lat, lng, 1000).map((s) => sets[s]).filter(Boolean), lat, lng, { now });
    const ref = { 500: {}, 1000: {} };
    for (const { idx, rows } of Object.values(sets)) for (const x of rows) {
      if (x[idx.lat] == null || x[idx.status] !== 'open') continue;
      const d = hav(lat, lng, x[idx.lat], x[idx.lng]);
      for (const R of [500, 1000]) if (d <= R) ref[R][x[idx.cat]] = (ref[R][x[idx.cat]] || 0) + 1;
    }
    const ok = !!r && [500, 1000].every((R) => sortedJson(ref[R]) === sortedJson(r.open[R]));
    return { name: `반경 집계 ${nm}`, ok };
  });
}

/** 객실 단순 환산: 모든 기준 × 1~maxRooms실에서 합 = 객실 수, 음수 없음 */
export function checkRoomMix(roomMixFromParty, parties, maxRooms = 120) {
  let bad = 0;
  for (const p of parties) for (let n = 1; n <= maxRooms; n++) {
    const m = roomMixFromParty(n, p);
    if (!m || m.reduce((a, c) => a + c, 0) !== n || m.some((x) => x < 0)) bad++;
  }
  return { name: '객실 환산 합 = 객실 수', ok: !bad, detail: `${parties.length * maxRooms}건 중 오류 ${bad}` };
}

/**
 * 포화도: 추정값이 없어야 한다(면적 환산 객실·환산표·값 하나짜리 백분위 금지). 신고율 0~1, 백분위 구간(pctLo ≤ pctHi)은 방문자 자료가
 * 12개월인 곳에만, 미기재 업소가 있는 곳의 백분위에는 객실 범위(rng: 신고 객실 ≤ 하한 ≤ 상한)가 따라야 하고, 못 내면 보류 사유(hold)
 */
export function checkSaturation(sat) {
  const bad = [];
  if (sat?.areaRooms) bad.push('areaRooms(면적 환산표)');
  for (const [k, v] of Object.entries(sat?.bySgg || {})) {
    if (v.roomsEst != null || v.covObs != null) bad.push(`${k}:est`);
    if (!(v.rooms >= 0)) bad.push(`${k}:rooms`);
    if (v.cov != null && !(v.cov >= 0 && v.cov <= 1)) bad.push(`${k}:cov`);
    if (v.pct != null) bad.push(`${k}:pct(옛 형식)`);
    const hasPct = v.pctLo != null || v.pctHi != null;
    if (hasPct && !(v.pctLo >= 0 && v.pctLo <= v.pctHi && v.pctHi <= 1)) bad.push(`${k}:pctLo~pctHi`);
    if (hasPct && (v.demMonths || v.hold)) bad.push(`${k}:pct+보류`);
    if (hasPct && v.nUnk && !v.rng) bad.push(`${k}:rng 없음`);
    if (v.demMonths != null && !(v.demMonths >= 1 && v.demMonths < 12)) bad.push(`${k}:demMonths`);
    if (v.stayPct != null && !(v.stayPct >= 0 && v.stayPct <= 1)) bad.push(`${k}:stayPct`);
    if (v.rng && !(v.rooms <= v.rng.roomsLo && v.rng.roomsLo <= v.rng.roomsHi && v.rng.nUnk > 0)) bad.push(`${k}:rng`);
    if (v.hold != null && !['small', 'unbounded'].includes(v.hold)) bad.push(`${k}:hold`);
  }
  const n = Object.keys(sat?.bySgg || {}).length;
  // 비교 지역이 무너졌는지 — 방문자 자료의 한 달이 비면 전 시군구가 '12개월 미만'으로 빠져 0곳이 된다(평소 240곳 안팎)
  if (sat?.poolSize != null && sat.poolSize < 150) bad.push(`비교 지역 ${sat.poolSize}곳(150곳 미만)`);
  return { name: '포화도: 추정값 없음·신고율·범위 일관성', ok: n > 0 && !bad.length, detail: bad.length ? bad.slice(0, 5).join(',') : `시군구 ${n}곳` };
}
