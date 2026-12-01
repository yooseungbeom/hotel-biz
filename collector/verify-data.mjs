// 배포 전 데이터 검증 — web/data 산출물의 내부 일관성. 하나라도 실패하면 exit 1 → CI가 배포를 멈춘다.
// 사용: node collector/verify-data.mjs
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { checkRegionsVsPoints, checkSurvival, checkPercentRows, checkRadius, checkRoomMix } from './verify-lib.mjs';
import { sidosNear, licensedNear } from '../web/js/listing-lib.mjs';
import { roomMixFromParty } from '../web/js/ivs.mjs';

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
add(checkSurvival(regions, sets));
add({ name: '도시민박(urban) 분류 존재', ok: (regions.nat.open.urban || 0) > 0, detail: `영업 중 ${regions.nat.open.urban || 0}곳` });

// 2) 반경 집계 카드 = 전수 계산 (도심·경계·농촌 지점)
add(checkRadius({ sidosNear, licensedNear }, index, sets, [
  ['홍대', 37.5563, 126.9236], ['해운대', 35.1631, 129.1636], ['사당(서울·경기 경계)', 37.4765, 126.9816], ['애월', 33.4627, 126.3195],
]));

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

let fail = 0;
for (const r of results) {
  if (!r.ok) fail++;
  console.log(`${r.ok ? '✅' : '❌'} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
}
console.log(fail ? `\n❌ 데이터 검증 실패 ${fail}건 — 배포를 중단합니다` : `\n✅ 데이터 검증 ${results.length}항목 통과`);
process.exit(fail ? 1 : 0);
