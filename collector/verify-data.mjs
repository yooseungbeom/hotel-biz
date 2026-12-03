// 배포 전 데이터 검증 — web/data 산출물의 내부 일관성. 하나라도 실패하면 exit 1 → CI가 배포를 멈춘다.
// 사용: node collector/verify-data.mjs
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { checkRegionsVsPoints, checkSurvival, checkPercentRows, checkRadius, checkRoomMix, checkSaturation, checkRecent } from './verify-lib.mjs';
import { sidosNear, licensedNear } from '../web/js/listing-lib.mjs';
import { roomMixFromParty } from '../web/js/ivs.mjs';
import { sourceStatus } from '../web/js/sources.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = join(ROOT, 'web', 'data');
const load = (p) => JSON.parse(readFileSync(join(D, p), 'utf8'));
const results = [];
const add = (r) => results.push(...(Array.isArray(r) ? r : [r]));

// 1) 인허가: 집계 ↔ 지도 포인트 ↔ 메타
const regions = load('regions.json');
const index = load('map/index.json');
const meta = load('meta.json');
const sets = {};
for (const s of Object.keys(index.sidos)) {
  const j = load(`map/points-${s}.json`);
  sets[s] = { idx: Object.fromEntries(j.fields.map((f, i) => [f, i])), rows: j.rows };
}
add(checkRegionsVsPoints(regions, sets, meta));
// 집계는 수집 시각 기준 5년 컷오프 — 오늘 날짜로 다시 자르면 하루만 지나도 어긋남
add(checkSurvival(regions, sets, meta.generated ? new Date(meta.generated) : new Date()));
add(checkRecent(regions, sets));
add({ name: '도시민박(urban) 분류 존재', ok: (regions.nat.open.urban || 0) > 0, detail: `영업 중 ${regions.nat.open.urban || 0}곳` });

// 2) 반경 집계 카드 = 전수 계산 (도심·경계·농촌 지점)
add(checkRadius({ sidosNear, licensedNear }, index, sets, [
  ['홍대', 37.5563, 126.9236], ['해운대', 35.1631, 129.1636], ['사당(서울·경기 경계)', 37.4765, 126.9816], ['애월', 33.4627, 126.3195],
]));

// 2-1) 포화도 (있으면) — 도시민박 면적 환산 추정분이 기준을 지키는지
if (existsSync(join(D, "saturation.json"))) add(checkSaturation(load("saturation.json")));

// 3) 외래관광객조사 파일 (있으면)
if (existsSync(join(D, 'ivs-lodging.json'))) {
  const L = load('ivs-lodging.json');
  add(checkPercentRows('외국인 시도 숙박 비율 합계 100%', Object.values(L.bySido).flatMap((v) => Object.values(v.trend || { x: v.all }))));
  add({ name: '외국인 시도 숙박: 17개 시도', ok: Object.keys(L.bySido).length === 17, detail: `${Object.keys(L.bySido).length}개` });
}
if (existsSync(join(D, 'ivs-party.json'))) {
  const P = load('ivs-party.json');
  add(checkPercentRows('일행 규모 합계 100%', [P.all.party, ...Object.values(P.bySido).map((v) => v.party), ...Object.values(P.byLodging).map((v) => v.party)], 0.5));
  add(checkRoomMix(roomMixFromParty, [P.all, ...Object.values(P.bySido), ...Object.values(P.byLodging)].map((b) => b.partyIndep || b.party)));
}
if (existsSync(join(D, 'ivs-2026q.json'))) {
  const Q = load('ivs-2026q.json');
  const tables = [Q.lodging, Q.companionType, Q.tripType].flatMap((t) => Object.values(t));
  add({ name: '2026 분기 잠정치 표 형태', ok: tables.every((t) => t.y2025.q.length === 4 && t.y2026.q.length === Q.quarters.length) });
}

if (existsSync(join(D, 'kor-lodging.json'))) {
  const K = load('kor-lodging.json');
  const sum = Object.values(K.bySido).reduce((a, s) => a + s.total, 0);
  add({ name: '내국인 숙박: 17개 시도 합 = 전국 총량(±2%)', ok: Object.keys(K.bySido).length === 17 && Math.abs(sum - K.nat.total) / K.nat.total <= 0.02, detail: `${Math.round(sum)} vs ${K.nat.total}천박` });
  add(checkPercentRows('내국인 숙박 유형 비중 합계 100%', [K.nat.share, ...Object.values(K.bySido).map((s) => s.share)], 0.6));
  if (K.party) add(checkPercentRows('내국인 일행 분포 합계 100%', [K.party], 1));
}

if (existsSync(join(D, 'stations.json'))) {
  const S = load('stations.json');
  const f = Object.fromEntries(S.fields.map((x, i) => [x, i]));
  const outKR = S.rows.filter((r) => !(r[f.lat] > 33 && r[f.lat] < 39 && r[f.lng] > 124 && r[f.lng] < 132)).length;
  add({ name: '역 좌표: 900곳 이상·모두 국내 범위', ok: S.rows.length >= 900 && !outKR, detail: `${S.rows.length}곳, 범위 밖 ${outKR}` });
}

// 방문자: 시·도 값이 광역 공식 집계인지(시군구 합산으로 떨어졌으면 경고), 시·도 값 ≤ 시군구 합(광역은 중복을 한 번만 세므로 더 클 수 없다)
const notes = []; // 배포를 막지는 않지만 눈에 띄어야 하는 것
if (existsSync(join(D, 'visitors.json'))) {
  const V = load('visitors.json');
  // 달마다 자료가 있는 시군구 수 — 덜 찬 달이나 빈 달이 섞이면 수요 지표·포화도가 통째로 틀어진다(수집기는 다 찬 달만 쓰게 돼 있음)
  const perMonth = V.months.map((_, i) => Object.values(V.sgg).filter((n) => (n.local[i] || 0) + (n.out[i] || 0) + (n.frgn[i] || 0) > 0).length);
  const thin = V.months.filter((_, i) => perMonth[i] < 200);
  add({ name: '방문자: 모든 달에 시군구 200곳 이상 자료', ok: V.months.length >= 12 && !thin.length, detail: thin.length ? `자료가 빈 달 ${thin.join(',')}` : `${V.months[0]}~${V.months.at(-1)} · 달마다 ${Math.min(...perMonth)}~${Math.max(...perMonth)}곳` });
  if (V.basis) {
    if (V.basis.sido !== '광역지자체 집계') notes.push('방문자: 광역 집계를 받지 못해 시·도 값이 시군구 합산입니다(화면에 표시됨)');
    else {
      const L = V.months.length - 1;
      const over = Object.entries(V.sido).filter(([sd, n]) => {
        const kids = Object.entries(V.sgg).filter(([k]) => k.startsWith(sd + '|') && !k.split('|')[1].includes(' '));
        const sum = kids.reduce((a, [, x]) => a + x.out[L], 0);
        return kids.length > 1 && n.out[L] > sum * 1.001;
      }).map(([sd]) => sd);
      add({ name: '방문자: 시·도 외지인(광역 집계) ≤ 시군구 외지인 합', ok: !over.length, detail: over.join(',') || ('시·도 ' + Object.keys(V.sido).length + '곳 · 기준 전환 ' + JSON.stringify(V.sidoBreaks || {})) });
    }
  }
}

// 자료 현황·법령 대조: 형태만 검사하고, 지연·개정은 경고로 보여 준다(화면과 이슈로 알림)
if (existsSync(join(D, 'sources.json'))) {
  const S = load('sources.json');
  const bad = (S.items || []).filter((x) => !x.id || !x.name || !x.provider || !['daily', 'weekly', 'monthly', 'yearly', 'manual'].includes(x.auto));
  add({ name: '자료 현황: 항목 형태', ok: (S.items || []).length >= 10 && !bad.length, detail: (S.items || []).length + '종' });
  for (const x of S.items || []) {
    const st = sourceStatus(x);
    if (st.level === 'late' || st.level === 'unknown') notes.push('자료 현황: ' + x.name + ' — ' + st.text);
  }
}
if (existsSync(join(D, 'lawwatch.json'))) {
  const W = load('lawwatch.json');
  add({ name: '법령·조례 대조: 결과 형태', ok: Array.isArray(W.ordinances) && Array.isArray(W.laws) && !!W.summary, detail: W.summary ? (W.summary.total + '건 · 변동 ' + W.summary.changed.length + ' · 대조 실패 ' + W.summary.unknown) : '' });
  for (const c of W.summary?.changed || []) notes.push('법령·조례 개정 감지: ' + c);
  if (W.summary?.unknown) notes.push('법령·조례 ' + W.summary.unknown + '건을 대조하지 못함');
}

let fail = 0;
for (const r of results) {
  if (!r.ok) fail++;
  console.log(`${r.ok ? '✅' : '❌'} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
}
for (const n of notes) console.log(`⚠️ ${n}`);
console.log(fail ? `\n❌ 데이터 검증 실패 ${fail}건 — 배포를 중단합니다` : `\n✅ 데이터 검증 ${results.length}항목 통과${notes.length ? ` (경고 ${notes.length}건 — 배포는 진행)` : ''}`);
process.exit(fail ? 1 : 0);
