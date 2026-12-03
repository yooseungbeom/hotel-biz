// 숙박업종 인허가 가능성 판정 (참고용 — 최종 확인은 지자체)
// 근거(2026-12-02 국가법령정보센터 원문 대조): 국토계획법 시행령 별표2~22(용도지역별 건축제한),
// 개발제한구역법 시행령 별표1, 교육환경법 제8조·제9조제27호, 관광진흥법 시행령 제2조·별표1(2026.8.4. 개정),
// 농어촌정비법 제2조·제86조, 공중위생관리법 제3조의2(영업 승계).

// 용도지역 → 숙박시설 종류별 신축(용도변경 포함) 가부.
// general=일반숙박(모텔·여관), living=생활숙박, tourist=관광숙박(호텔·호스텔 — 건축법 시행령 별표1 제15호 나목)
// cond = 조례 위임·이격거리 조건 등으로 지자체 확인 필요. 원문이 '조례로 금지할 수 있는' 항목이면 no가 아니라 cond.
export const ZONE_RULES = [
  { re: /중심상업|일반상업/, general: 'cond', living: 'cond', tourist: 'ok',
    src: '시행령 별표8·9 제1호 — 일반·생활숙박은 주거지역과 차단되거나 조례로 정한 거리 밖일 때만 허용, 관광숙박은 제한 없음', note: '주거지역 이격거리(조례)', noteT: '관광숙박시설은 건축할 수 없는 건축물 목록에 없음' },
  { re: /근린상업/, general: 'cond', living: 'cond', tourist: 'ok',
    src: '시행령 별표10 제1호나목 — 일반·생활숙박은 이격 조건, 관광숙박은 제한 목록에 없음', note: '주거지역 이격거리(조례)', noteT: '관광숙박시설은 건축할 수 없는 건축물 목록에 없음' },
  { re: /유통상업/, general: 'cond', living: 'cond', tourist: 'cond',
    src: '시행령 별표11 제1호라목·제2호아목 — 일반·생활숙박은 이격 조건, 그 밖의 숙박시설도 조례로 금지할 수 있음', note: '이격거리·조례 금지 여부', noteT: '조례로 금지했는지 확인(별표11 제2호아목)' },
  { re: /준주거/, general: 'no', living: 'cond', tourist: 'no',
    src: '시행령 별표7 제1호라목·제2호마목 — 숙박시설 불가, 생활숙박만 주택 밀집지역 이격 시 예외(조례로 다시 금지 가능)', note: '생활숙박만 이격 조건 예외' },
  { re: /준공업/, general: 'cond', living: 'cond', tourist: 'cond',
    src: '시행령 별표14 제2호아목 — 숙박시설은 도시·군계획조례로 금지할 수 있는 항목', note: '조례로 금지했는지 확인' },
  { re: /계획관리/, general: 'cond', living: 'cond', tourist: 'cond',
    src: '시행령 별표20 제1호가목·사목, 제2호카목 — 4층 이하, 국토교통부령 지역·조례 지역 밖에서만 숙박시설 허용', note: '4층 이하·하천 인근 등 제한지역·조례 확인' },
  { re: /자연녹지/, general: 'cond', living: 'cond', tourist: 'cond',
    src: '시행령 별표17 제2호자목 — 숙박시설은 관광지·관광단지 안에서만 조례로 허용(4층 이하)', note: '관광지·관광단지 안에서만(조례, 4층 이하)' },
  { re: /전용주거|일반주거|전용공업|일반공업|생산녹지|보전녹지|농림|자연환경보전|보전관리|생산관리/, general: 'no', living: 'no', tourist: 'no',
    src: '시행령 별표2~6·12·13·15·16·18·19·21·22 — 숙박시설이 건축 가능 목록에 없음', note: '' },
];
const NO_RULE = { general: 'no', living: 'no', tourist: 'no', src: '', note: '' };

// ── 상업지역 일반·생활숙박 이격거리 — 도시·군계획조례 원문(국가법령정보센터) ──
// 2026-12-03 재검증: 21건 모두 그날 현행 시행본을 ① 직접 대조 ② 기대값을 주지 않은 독립 재추출 ③ 연혁본·별표 이미지 대조로 3회 확인.
// hard: 이 거리 안이면 불가, m: 이 거리 밖이면 허용(사이 구간은 심의·세부 조건).
// zones: 상업지역 세분(중심·일반·근린·유통)별로 다른 규정 — ban(숙박시설 자체를 금지)·undef(조례에 숙박 거리 규정이 없음)·거리·noOk 덮어쓰기
// noOk: 거리가 멀어도 '가능'으로 올리지 않음(조문 해석에 확인이 필요한 경우)
// id·ver·date: 자동 개정 감시(collector/lawwatch.mjs)가 매일 현행 공포번호·시행일과 대조하는 기준값
const ORD_LINK = (n) => `https://www.law.go.kr/자치법규/${n}`;
const ORD_SEARCH = (n) => `https://www.law.go.kr/LSW/ordinSc.do?query=${n}`;
const d2 = (hard, m = hard) => ({ hard, m });
export const ORDINANCES = [
  { id: 'seoul', sido: /^서울/, name: '서울특별시 도시계획 조례', art: '제33조·별표8 제2호(별표9·10 준용)', ver: '제10139호', date: '2026.7.13', general: d2(50, 200), living: d2(50, 200),
    note: '50m 초과 200m 이하는 허가권자 판단으로 도시계획위원회 심의를 거쳐 제한 가능 · 주거지역 경계가 너비 6m 이상 도로에 접하면 도로 폭 포함',
    zones: { 유통: { ban: '별표11 제1호다목 — 유통상업지역은 숙박시설을 건축할 수 없는 건축물로 정함' } } },
  { id: 'busan', sido: /^부산/, name: '부산광역시 도시계획 조례', art: '별표7~10 제2호', ver: '제7923호', date: '2026.4.8', general: d2(100), living: d2(40, 100),
    note: '생활숙박은 전용·제1종일반주거 100m, 제2·3종일반주거 50m(도로·광장으로 20m 이상 떨어지면 40m), 준주거 내 주택밀집지역 40m · 너비 20m 이상 도로로 떨어져 있으면 도로 폭 포함' },
  { id: 'daegu', sido: /^대구/, name: '대구광역시 도시계획 조례', art: '제37~40조제1항', ver: '제6487호', date: '2026.5.11', general: d2(50), living: d2(50) },
  { id: 'incheon', sido: /^인천/, name: '인천광역시 도시계획 조례', art: '제37~40조제1항', ver: '제7763호', date: '2026.7.13', general: d2(50, 100), living: d2(50, 100),
    note: '50~100m는 도시계획위원회 심의를 거치면 가능 · 지구단위계획이 있으면 그 계획을 따름' },
  // 통합특별시 조례가 새로 제정·시행될 때까지 종전 광주광역시 조례는 종전 지역(옛 광주 5개 자치구)에 한정해 적용 — 통합특별법 부칙 제10조제1항
  { id: 'gwangju', sido: /^광주|^전남광주/, gu: /^(동구|서구|남구|북구|광산구)$/, name: '광주광역시 도시계획 조례', art: '별표7~10', ver: '제6636호', date: '2025.11.11', general: d2(100), living: d2(100),
    note: '(구)광주광역시 조례 — 통합특별시 조례가 새로 제정될 때까지 옛 광주광역시 지역에 계속 적용(전남광주통합특별시 설치를 위한 특별법 부칙 제10조) · 공원·녹지 등으로 차단돼 건축위원회가 인정한 경우는 제외' },
  { id: 'daejeon', sido: /^대전/, name: '대전광역시 도시계획 조례', art: '별표7~10', ver: '제6595호', date: '2026.2.13', general: d2(100), living: d2(100), note: "조례 문구는 '100m 밖에 있는 대지'(대지 기준)" },
  { id: 'ulsan', sido: /^울산/, name: '울산광역시 도시계획 조례', art: '별표7~10', ver: '제3264호', date: '2026.4.9', general: d2(80), living: d2(80) },
  { id: 'sejong', sido: /^세종/, name: '세종특별자치시 도시계획 조례', art: '별표7~10', ver: '제3053호', date: '2026.11.13', general: d2(50), living: d2(50),
    eupMyeon: { general: d2(10, 50), living: d2(10, 50), note: '읍·면 지역은 전용주거 50m·일반주거 20m·준주거 10m · 지구단위계획이 있으면 그 계획을 따름' },
    note: '공원·녹지 등으로 차단되면 예외 · 지구단위계획이 있으면 그 계획을 따름 · 숙박시설제한지구에서는 숙박시설 전체 금지(제46조)' },
  { id: 'jeju', sido: /^제주/, name: '제주특별자치도 도시계획 조례', art: '제42조·별표12~15', ver: '제4164호', date: '2025.12.24', none: true,
    note: '제주특별법에 따른 허용 목록 방식 — 상업지역 4종 모두 숙박시설을 허용하며 이격거리 규정이 없음(관광 관련 시설은 관광진흥조례에서 따로 정하면 그에 따름 — 제55조제2항)' },
  { id: 'suwon', sgg: /^수원시/, name: '수원시 도시계획 조례', art: '제37~40조', ver: '제4816호', date: '2025.12.31', general: d2(100), living: d2(100) },
  { id: 'seongnam', sgg: /^성남시 분당구/, name: '성남시 도시계획 조례', art: '제38~41조', ver: '제4446호', date: '2026.10.26', general: d2(400), living: d2(400),
    note: '분당구 400m(수정·중원구 150m) · 피난계단·기계실·승강기 설치를 위한 증축은 제외',
    zones: { 일반: { noOk: true, note: "제39조(일반상업지역)는 조문에 '밖' 글자가 빠져 있어, 다른 상업지역 조문(제38·40·41조)과 같은 뜻으로 읽었지만 지자체 확인이 필요" } } },
  { id: 'seongnam', sgg: /^성남시/, name: '성남시 도시계획 조례', art: '제38~41조', ver: '제4446호', date: '2026.10.26', general: d2(150), living: d2(150),
    note: '수정·중원구 150m(분당구 400m) · 피난계단·기계실·승강기 설치를 위한 증축은 제외',
    zones: { 일반: { noOk: true, note: "제39조(일반상업지역)는 조문에 '밖' 글자가 빠져 있어, 다른 상업지역 조문(제38·40·41조)과 같은 뜻으로 읽었지만 지자체 확인이 필요" } } },
  { id: 'goyang', sgg: /^고양시/, name: '고양시 도시계획 조례', art: '별표7~10 비고', ver: '제3023호', date: '2026.9.22', general: d2(100), living: d2(100),
    note: '일반상업지역 중 한국국제전시단지·관광문화단지는 거리 제한 없음 · 주택 밀집지역 = 10가구 이상 주택이 모인 곳(대지경계 50m 이내)' },
  { id: 'yongin', sgg: /^용인시/, name: '용인시 도시계획 조례', art: '별표7~10', ver: '제2820호', date: '2026.12.2', general: d2(35), living: d2(35), note: '성장관리계획이 수립된 지역은 그 계획을 따름' },
  { id: 'changwon', sgg: /^창원시 마산/, name: '창원시 도시계획 조례', art: '별표7~10', ver: '제2296호', date: '2026.2.13', general: d2(30), living: d2(30),
    zones: { 일반: { general: d2(50), living: d2(50), note: '일반상업지역은 마산합포·마산회원구 전 지역 50m(그 밖의 상업지역은 30m)' } } },
  { id: 'changwon', sgg: /^창원시 진해구/, name: '창원시 도시계획 조례', art: '별표7~10', ver: '제2296호', date: '2026.2.13', general: d2(30), living: d2(30),
    zones: { 일반: { general: d2(30, 50), living: d2(30, 50), note: '일반상업지역 중 웅천동·웅동1동은 50m, 그 밖은 30m' } } },
  { id: 'changwon', sgg: /^창원시/, name: '창원시 도시계획 조례', art: '별표7~10', ver: '제2296호', date: '2026.2.13', general: d2(30), living: d2(30),
    zones: { 중심: { note: '성산구 중앙동 25m 도로변에 접한 대지는 거리와 무관하게 예외' } } },
  { id: 'cheongju', sgg: /^청주시/, name: '청주시 도시계획 조례', art: '제27~30조제2항', ver: '제1834호', date: '2026.9.23', general: d2(50), living: d2(50), note: '주택밀집지역 = 10호 이상의 대지가 접한 지역' },
  { id: 'jeonju', sgg: /^전주시/, name: '전주시 도시계획 조례', art: '별표7~10', ver: '제4369호', date: '2026.4.13', general: d2(70, 200), living: d2(70, 200),
    note: '70~200m는 시 건축위원회 심의를 받으면 가능 · 도로·하천 폭 산입' },
  { id: 'cheonan', sgg: /^천안시/, name: '천안시 도시계획 조례', art: '별표8~11', ver: '제2613호', date: '2024.5.17', next: { ver: '제2990호', date: '2027.2.1' }, general: d2(50), living: d2(50),
    note: '지구단위계획이 수립된 지역은 그 계획을 따름 · 2027.2.1 시행 예정 개정본(제2990호)도 같은 50m' },
  { id: 'gangneung', sgg: /^강릉시/, name: '강릉시 도시계획 조례', art: '별표8~11', ver: '제1914호', date: '2025.12.31', general: d2(5), living: d2(5),
    note: '시장이 고시로 허용·제한 건축물을 따로 정할 수 있음(제32조제4항)' },
  { id: 'gyeongju', sgg: /^경주시/, name: '경주시 도시계획 조례', art: '제36·37조제2항', ver: '제1912호', date: '2025.7.15', general: d2(6), living: d2(6), note: '도로·하천 폭 포함',
    zones: { 근린: { undef: '제38조 — 근린상업지역 조문은 위락시설 거리만 정하고 숙박시설 거리 규정이 없음' },
      유통: { undef: '제39조 — 유통상업지역 조문은 위락시설 거리만 정하고 숙박시설 거리 규정이 없음' } } },
  { id: 'yeosu', sgg: /^여수시/, name: '여수시 도시계획 조례', art: '별표7~10', ver: '제2265호', date: '2025.12.8', general: d2(30), living: d2(30) },
  { id: 'sokcho', sgg: /^속초시/, name: '속초시 도시계획 조례', art: '별표7 제3호(별표8~10 준용)', ver: '제3251호', date: '2026.4.10', general: d2(5), living: d2(5), note: '주거지역 경계가 도로에 접하면 도로 폭 포함' },
];
export const ORD_MARGIN_M = 30; // 매물 좌표는 필지 대표점 — 건물 외곽과의 차이를 감안한 여유
export const ORD_SEARCH_RADIUS = (o) => Math.min(Math.max(o?.general?.m ?? 0, o?.living?.m ?? 0) + ORD_MARGIN_M + 50, 500);
const zoneKey = (z) => (/중심상업/.test(z || '') ? '중심' : /일반상업/.test(z || '') ? '일반' : /근린상업/.test(z || '') ? '근린' : /유통상업/.test(z || '') ? '유통' : null);

/**
 * 매물 지역에 적용되는 이격거리 조례(수록된 곳만). 없으면 null.
 * 시·군 조례를 시·도 조례보다 먼저 찾는다(통합특별시에 속한 시가 광역 조례로 잡히지 않게).
 * zone(용도지역명)을 주면 그 상업지역 세분의 규정(zones)을 덮어쓴 결과를 돌려준다.
 * watch(법령·조례 자동 감시 결과 {ordinances: {조례명: {status, cur}}})에서 이 조례가 개정됐다고 나오면 changed: {ver, date}를 붙인다
 *  — 표의 값은 개정 전 기준이므로 판정 쪽에서 '가능'·'불가'로 단정하지 않는다.
 */
export function ordinanceFor(region, isEupMyeon = false, zone = null, watch = null) {
  if (!region) return null;
  const sgg = region.sgg || '';
  const sido = region.sido || '';
  const o = ORDINANCES.find((x) => x.sgg && x.sgg.test(sgg))
    || ORDINANCES.find((x) => x.sido && x.sido.test(sido) && (!x.gu || x.gu.test(sgg)));
  if (!o) return null;
  let r = isEupMyeon && o.eupMyeon ? { ...o, ...o.eupMyeon } : o;
  const z = o.zones?.[zoneKey(zone)];
  if (z) r = { ...r, ...z, note: [r.note, z.note].filter(Boolean).join(' · ') };
  const w = watch?.ordinances?.[o.name];
  if (w?.status === 'changed' && w.cur) r = { ...r, changed: w.cur };
  return r;
}
/** 조례가 개정돼 표의 값이 개정 전 기준일 때 붙이는 안내 */
const changedNote = (o) => `⚠️ 이 조례는 ${o.changed.date}에 개정본(${o.changed.ver})이 시행됐습니다 — 아래는 개정 전 기준(${o.ver})이라 참고만 하고 조례 원문을 확인하세요.`;
const ordVer = (o) => `${o.date} 시행·${o.ver}`;
export const ordinanceLink = (o) => o.link || ORD_LINK(o.name);
export const ordinanceSearchLink = (region) =>
  ORD_SEARCH(`${/^(서울|부산|대구|인천|광주|대전|울산|세종|제주)/.test(region?.sido || '') ? region.sido : (region?.sgg || '').split(' ')[0]} 도시계획 조례`);

// ── 매물 좌표 ↔ 주거지역 경계 최단거리 (브이월드 용도지역 도형 LT_C_UQ111) ──
const RES_RE = /주거지역/;
function ringsOf(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
/** {all: 주거지역(준주거 포함)까지 m, core: 준주거 제외 m} — 안쪽이면 0, 도형 없으면 Infinity */
export function residentialDistance(lng, lat, features) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 110540;
  const P = (c) => [(c[0] - lng) * kx, (c[1] - lat) * ky];
  const out = { all: Infinity, core: Infinity };
  for (const f of features || []) {
    const nm = f.properties?.uname || f.properties?.UNAME || '';
    if (!RES_RE.test(nm)) continue;
    let d = Infinity;
    for (const poly of ringsOf(f.geometry)) {
      const rings = poly.map((r) => r.map(P));
      if (inRing(0, 0, rings[0]) && !rings.slice(1).some((h) => inRing(0, 0, h))) { d = 0; break; }
      for (const r of rings) for (let i = 1; i < r.length; i++) d = Math.min(d, segDist(0, 0, r[i - 1], r[i]));
    }
    d = Math.round(d);
    out.all = Math.min(out.all, d);
    if (!/준주거/.test(nm)) out.core = Math.min(out.core, d);
  }
  return out;
}

/** 상업지역 일반·생활숙박: 조례 거리 × 측정 거리 → {v, text} (조정 못 하면 null) */
function ordinanceVerdict(zone, kind, input) {
  const o = ordinanceFor(input.region, input.isEupMyeon === true, zone, input.lawWatch);
  if (!o) {
    return input.region ? { v: 'cond', text: `${zone}: 이 지역 이격거리 조례는 앱에 수록되지 않았습니다 — 도시계획 조례의 상업지역 숙박시설 거리 기준을 확인하세요.`, link: ordinanceSearchLink(input.region) } : null;
  }
  const head = `${o.name} ${o.art}(${ordVer(o)})`;
  if (o.none) return o.changed ? { v: 'cond', text: `${zone}: ${changedNote(o)} ${head} — ${o.note}` } : { v: 'ok', text: `${zone}: ${head} — ${o.note}` };
  // 조례가 이 상업지역의 숙박 거리를 정하지 않은 경우: 시행령의 '조례로 정하는 거리 밖' 예외를 쓸 수 없어 거리만으로 가능 판정을 내지 않는다
  if (o.undef) {
    return { v: 'cond', text: `${zone}: ${o.changed ? `${changedNote(o)} ` : ''}${o.name} ${o.undef}(${ordVer(o)}). 국토계획법 시행령은 일반·생활숙박시설을 '조례로 정하는 거리 밖'일 때만 허용하는데 그 거리가 정해져 있지 않아, 공원·녹지·지형지물로 주거지역과 차단된 경우가 아니면 허용 근거가 분명하지 않습니다 — 지자체 확인이 필요합니다.` };
  }
  const rule = o[kind];
  const rd = input.resDist;
  const basis = `조례 기준: 주거지역에서 ${rule.hard === rule.m ? `${rule.m}m 이내 불가` : `${rule.hard}m 이내 불가, ${rule.hard}~${rule.m}m 심의·조건, ${rule.m}m 밖 가능`}${o.note ? ` · ${o.note}` : ''}`;
  if (!rd) return { v: 'cond', text: `${zone}: ${o.changed ? `${changedNote(o)} ` : ''}${head} — ${basis}. 주거지역까지 거리를 측정하지 못했습니다.` };
  const d = kind === 'living' ? rd.core : rd.all; // 생활숙박은 대부분 '준주거 내 주택밀집·전용·일반주거' 기준
  const dTxt = Number.isFinite(d) ? `약 ${d}m` : `${rd.radius}m 안에 없음`;
  const meas = `매물 좌표에서 가장 가까운 ${kind === 'living' ? '주거지역(준주거 제외)' : '주거지역'} 경계까지 ${dTxt}(브이월드 용도지역도 직선거리 · 조례는 건물 각 부분 기준이라 ±${ORD_MARGIN_M}m 여유를 두고 판정)`;
  let v;
  if (d + ORD_MARGIN_M <= rule.hard) v = 'no';
  else if (d > rule.m + ORD_MARGIN_M) v = o.noOk ? 'cond' : 'ok';
  else v = 'cond';
  // 생활숙박: 준주거만 가까운 경우 '불가'로 단정하지 않음(준주거 내 주택밀집지역 여부는 현장 확인)
  if (kind === 'living' && v !== 'no' && rd.all + ORD_MARGIN_M <= rule.hard && Number.isFinite(rd.all) && rd.all < d) v = 'cond';
  // 조례가 개정됐으면 거리 기준이 달라졌을 수 있다 — 가능·불가 어느 쪽으로도 단정하지 않는다
  if (o.changed) return { v: 'cond', text: `${zone}: ${changedNote(o)} ${head} — ${basis}. ${meas}.` };
  return { v, text: `${zone}: ${head} — ${basis}. ${meas}.` };
}

/** 용도지역명 → {general, living, tourist} */
export function zoneRule(zone) {
  const r = ZONE_RULES.find((x) => x.re.test(zone)) || NO_RULE;
  return { general: r.general, living: r.living, tourist: r.tourist };
}
const ruleMeta = (zone) => ZONE_RULES.find((x) => x.re.test(zone)) || NO_RULE;

// 도시민박은 '도시지역'(주거·상업·공업·녹지) 중 농어촌·준농어촌을 뺀 곳 — 관리·농림·자연환경보전은 비도시
const NON_URBAN = /관리지역|농림지역|자연환경보전지역/;
// 도시민박 대상: 건축법 시행령 별표1 제1호가·다목(단독·다가구), 제2호가~다목(아파트·연립·다세대). 다중주택·공관·기숙사 제외
const URBAN_HOUSE_RE = /단독주택|다가구|아파트|연립|다세대|공동주택/;
const URBAN_HOUSE_EXCL = /다중주택|공관|기숙사/;
const DETACHED_RE = /단독주택|다가구/; // 건축법상 다가구주택은 단독주택의 일종
const GREEN_RE = /녹지지역/;
const inGB = (landuses) => (landuses || []).some((l) => /개발제한구역/.test(l.name || '') && (l.rel === '포함' || l.rel === '저촉'));

// ── 용도지구·지구단위계획구역 (토지이용계획 항목 이름으로 판별) ──
// 2026-12-03 확인: 국토계획법 제54조(지구단위계획구역에서는 그 계획에 맞게 건축·용도변경),
// 시행령 제72조(경관지구)·제76조(보호지구)·제79조(개발진흥지구)·제80조(특정용도제한지구) — 조례가 정하는 건축물을 금지.
// 수록 조례 21건 중 다수가 자연·특화경관지구, 특정용도제한지구, 보호지구에서 숙박시설을 금지 목록에 둠. 고도지구는 높이만 제한.
const OVERLAY_RULES = [
  { re: /지구단위계획구역/, cat: '지구단위계획',
    text: (n) => `${n} — 이 구역에서는 건축·용도변경을 그 지구단위계획에 맞게 해야 해서(국토계획법 제54조), 계획에서 정한 허용·불허 용도가 용도지역 일반 기준보다 우선합니다. 숙박시설이 허용 용도인지 지구단위계획 결정도서(토지이음·지자체)에서 확인하세요.` },
  { re: /경관지구/, cat: '용도지구', art: '제72조' },
  { re: /^(?!.*철도).*보호지구/, cat: '용도지구', art: '제76조' },
  { re: /특정용도제한지구|숙박시설제한지구/, cat: '용도지구', art: '제80조' },
  { re: /개발진흥지구/, cat: '용도지구', art: '제79조', plan: true },
];
/** 토지이용계획 항목 → 숙박시설 건축에 영향을 주는 지구·구역 [{cat, name, text}] ('포함'·'저촉'만) */
export function overlaysFrom(landuses, ordName = null) {
  const out = [];
  const seen = new Set();
  for (const l of landuses || []) {
    const n = l.name || '';
    if (!(l.rel === '포함' || l.rel === '저촉') || seen.has(n)) continue;
    const r = OVERLAY_RULES.find((x) => x.re.test(n));
    if (!r) continue;
    seen.add(n);
    const text = r.text ? r.text(n)
      : r.plan ? `${n} — 지구단위계획이나 개발계획에 맞는 건축물만 지을 수 있는 용도지구입니다(국토계획법 시행령 ${r.art}). 숙박시설이 계획상 허용 용도인지 지자체에서 확인하세요.`
        : `${n} — 조례로 숙박시설 건축을 금지·제한할 수 있는 용도지구입니다(국토계획법 시행령 ${r.art}). 이 지구의 건축제한을 ${ordName || '해당 시·군 도시계획 조례'}에서 확인하세요.`;
    out.push({ cat: r.cat, name: n, text });
  }
  return out;
}

// ── 농어촌 여부 (농어촌정비법 제2조) ──
// 농어촌 = 농촌(농업기본법 제3조제5호) + 어촌(수산업·어촌 발전 기본법 제3조제6호: 바다·하천·호수에 접하거나 어항 배후인,
//  주로 수산업으로 생활하는 지역 — 읍·면 전 지역, 동 지역은 상업·공업지역 제외). 2026-12-03 실데이터 확인: 영업 중 농어촌민박 36,035곳 중
//  3,516곳(9.8%)이 동 지역이고, 그 표본 184곳 중 27곳(15%)이 주거지역(동해 묵호진동·서귀포 법환동 등 어촌) → 동 지역 주거지역을 '농어촌 아님'으로 단정할 수 없음.
//  수산업 지역 여부는 자료로 판별할 수 없어, 같은 법정동에 농어촌민박이 영업 중인지(인허가 실데이터, ruralNear)를 근거로 확인 대상을 가린다.
// 농촌 = 읍·면 + 농식품부 고시(제2015-171호 「농업·농촌 및 식품산업 기본법 제3조제5호나목에 따른 농촌지역」):
//  1호 일반 시(제주 행정시 포함) 동 지역 중 주거·상업·공업지역 외 용도지역
//  2호 자치구 동 지역 중 생산·보전녹지, 생산·보전관리, 농림, 자연환경보전 — 수도권 자치구 제외
//  3호 2002.8.14 이후 개발제한구역에서 해제돼 제1종일반주거로 지정된 집단취락지구 — 수도권 제외(도형 자료로 판별 불가)
// 준농어촌 = 광역시 관할 지역 중 개발제한구역·농업진흥지역(특별시 서울 제외)
export const RURAL_NOTICE = '농식품부 고시 제2015-171호(농촌지역)';
const METRO_RE = /^(서울|부산|대구|인천|광주|대전|울산|전남광주)/;
const CAPITAL_RE = /^(서울|인천|경기)/;
const RURAL_ZONE_CITY = /녹지지역|관리지역|농림지역|자연환경보전지역/;
const RURAL_ZONE_GU = /생산녹지|보전녹지|생산관리|보전관리|농림지역|자연환경보전지역/;
const AGRI_PROMO = /농업진흥(구역|지역)|농업보호구역/;

export const FISHING_LAW = '수산업·어촌 발전 기본법 제3조제6호';

/**
 * {s: 'rural'|'quasi'|'maybe'|'not'|'unknown', why}
 * ruralNear(선택): { dong: 같은 법정동의 영업 중 농어촌민박 수, dongName, asOf } — 인허가 실데이터(rural-dongs.json)
 */
export function ruralStatus({ region, zones, landuses, isEupMyeon, ruralNear }) {
  if (isEupMyeon === true) return { s: 'rural', why: '읍·면 지역 — 농어촌정비법상 농어촌' };
  if (isEupMyeon == null) return { s: 'unknown', why: '읍·면 여부를 확인하지 못했습니다' };
  const zs = zones || [];
  const gb = inGB(landuses);
  const agri = (landuses || []).some((l) => AGRI_PROMO.test(l.name || '') && (l.rel === '포함' || l.rel === '저촉'));
  // 농촌(고시) 기준으로 '아님'일 때 어촌 가능성을 반영 — 어촌은 동 지역 중 상업·공업지역만 제외
  const fishHit = ruralNear?.dong > 0 && zs.some((z) => !/상업지역|공업지역/.test(z));
  const fishing = (base) => {
    if (!zs.some((z) => !/상업지역|공업지역/.test(z))) return base;
    const asOf = ruralNear?.asOf ? ` ${ruralNear.asOf} 기준` : '';
    if (ruralNear?.dong > 0) {
      return { s: 'maybe', why: `동 지역 ${zs.join('·')}이지만 같은 동(${ruralNear.dongName})에 농어촌민박 ${ruralNear.dong}곳이 영업 중(인허가 데이터${asOf}) — 바다·하천·호수에 접하거나 어항 배후인 수산업 지역이면 '어촌'으로 농어촌에 해당합니다(${FISHING_LAW}: 동 지역은 상업·공업지역만 제외)` };
    }
    if (ruralNear) return { ...base, why: `${base.why} · 같은 동(${ruralNear.dongName})에 영업 중인 농어촌민박이 없음(인허가 데이터${asOf}) — 어촌(${FISHING_LAW}) 해당 여부는 지자체 확인` };
    return { ...base, why: `${base.why} (바닷가·어항 배후의 수산업 지역이면 어촌으로 농어촌에 해당할 수 있음 — ${FISHING_LAW})` };
  };
  if (!region?.sido) {
    // 지역을 모르면 종전처럼 녹지·개발제한구역은 확인 대상
    return zs.some((z) => GREEN_RE.test(z)) || gb
      ? { s: 'maybe', why: '동 지역 녹지지역·개발제한구역 — 고시 농촌지역이거나 광역시 준농어촌일 수 있음' }
      : fishing({ s: 'not', why: '동 지역 도시 용도지역' });
  }
  const sido = region.sido;
  if (/^세종/.test(sido)) {
    return zs.some((z) => RURAL_ZONE_CITY.test(z)) || gb || agri
      ? { s: 'maybe', why: `세종 동 지역 — ${RURAL_NOTICE} 적용 여부 지자체 확인` }
      : fishing({ s: 'not', why: '세종 동 지역 주거·상업·공업지역' });
  }
  const isGu = METRO_RE.test(sido) && /구$/.test((region.sgg || '').split(' ')[0]);
  const capital = CAPITAL_RE.test(sido);
  if (isGu) {
    if (!/^서울/.test(sido) && (gb || agri)) return { s: 'quasi', why: `광역시 자치구의 ${gb ? '개발제한구역' : '농업진흥지역'} — 준농어촌(농어촌정비법 제2조)` };
    if (!capital && zs.some((z) => RURAL_ZONE_GU.test(z))) return { s: zs.every((z) => RURAL_ZONE_GU.test(z)) ? 'rural' : 'maybe', why: `자치구 동 지역의 ${zs.join('·')} — ${RURAL_NOTICE} 제2호 농촌지역` };
    if (fishHit) return fishing({ s: 'not', why: '' }); // 같은 동에 농어촌민박 영업 사례가 있으면 어촌 근거가 더 구체적
    if (!capital && zs.some((z) => /제1종일반주거/.test(z))) return { s: 'maybe', why: `제1종일반주거지역 — 2002.8.14 이후 개발제한구역에서 해제된 집단취락지구면 ${RURAL_NOTICE} 제3호 농촌지역(지자체 확인)` };
    return fishing({ s: 'not', why: capital ? '수도권 자치구 동 지역 — 고시 농촌지역 제외' : '자치구 동 지역 — 고시 농촌지역(생산·보전녹지·관리·농림 등) 아님' });
  }
  if (zs.some((z) => RURAL_ZONE_CITY.test(z))) return { s: zs.every((z) => RURAL_ZONE_CITY.test(z)) ? 'rural' : 'maybe', why: `시 동 지역의 ${zs.filter((z) => RURAL_ZONE_CITY.test(z)).join('·')} — ${RURAL_NOTICE} 제1호 농촌지역(주거·상업·공업지역 외)` };
  if (fishHit) return fishing({ s: 'not', why: '' }); // 같은 동에 농어촌민박 영업 사례가 있으면 어촌 근거가 더 구체적
  if (!capital && zs.some((z) => /제1종일반주거/.test(z))) return { s: 'maybe', why: `제1종일반주거지역 — 2002.8.14 이후 개발제한구역에서 해제된 집단취락지구면 ${RURAL_NOTICE} 제3호 농촌지역(지자체 확인)` };
  return fishing({ s: 'not', why: '시 동 지역 주거·상업·공업지역 — 농촌 고시 지역 아님' });
}

const RANK = { no: 0, unknown: 1, cond: 2, ok: 3 };
const minV = (...vs) => vs.reduce((a, b) => (RANK[a] <= RANK[b] ? a : b));
const VLABEL = { ok: '가능', cond: '조건부', no: '불가' };

// 매물 분석 '검토할 업종' 선택지
export const BIZ_OPTIONS = [
  { id: 'all', label: '전체 숙박 업종' },
  { id: 'motel', label: '모텔·여관 (일반숙박업)' },
  { id: 'hostel', label: '호텔·호스텔 (관광숙박업)' },
  { id: 'living', label: '생활숙박업' },
  { id: 'urbanstay', label: '도시민박 (외국인관광 스테이)' },
  { id: 'ruralstay', label: '농어촌민박 (스테이)' },
];

/** 판정 요약 — 헤드라인용 최고 판정과 판정별 개수 */
export function summarizeVerdicts(verdicts) {
  const counts = { ok: 0, cond: 0, no: 0, unknown: 0 };
  for (const v of verdicts) counts[v.verdict] = (counts[v.verdict] || 0) + 1;
  // 판단불가가 섞여 있으면 '어려움'으로 단정하지 않음 — 정보가 채워지면 가능할 수 있음
  const best = counts.ok ? 'ok' : counts.cond ? 'cond' : counts.unknown ? 'unknown' : counts.no ? 'no' : 'unknown';
  return { best, counts };
}

export const filterVerdicts = (verdicts, biz) =>
  BIZ_OPTIONS.some((o) => o.id === biz && biz !== 'all') ? verdicts.filter((v) => v.biz === biz) : verdicts;

// 건물 직접 입력 주용도 — 숙박시설 세부 분류(건축법 시행령 별표1 제15호) + 스테이용 주택
export const USE_OPTIONS = [
  { value: '일반숙박시설', label: '일반숙박시설 (모텔·여관)' },
  { value: '생활숙박시설', label: '생활숙박시설 (레지던스)' },
  { value: '관광숙박시설', label: '관광숙박시설 (호텔·호스텔)' },
  { value: '단독주택', label: '단독주택 (스테이)' },
  { value: '다가구주택', label: '다가구주택 (스테이)' },
  { value: '기타(숙박 아님)', label: '그 외 용도 — 숙박으로 용도변경 필요' },
];

export function protectionVerdict(landuses, schoolDistM) {
  const names = (landuses || []).map((l) => l.name || '');
  if (names.some((n) => n.includes('절대보호구역'))) return { level: 'abs', official: true };
  if (names.some((n) => n.includes('상대보호구역'))) return { level: 'rel', official: true };
  if (schoolDistM == null) return { level: 'unknown', official: false };
  if (schoolDistM <= 50) return { level: 'abs', official: false };
  if (schoolDistM <= 200) return { level: 'rel', official: false };
  if (schoolDistM <= 300) return { level: 'near', official: false }; // 좌표는 학교 중심점 — 부지 크기만큼 여유
  return { level: 'none', official: false };
}

/** 용도지역 판정 (kind: general|living|tourist) */
function zoneVerdict(zones, kind, input = {}) {
  if (!zones?.length) return { v: 'unknown', reasons: ['용도지역을 확인하지 못했습니다 — 토지이음에서 확인하세요.'] };
  const per = zones.map((z) => {
    const meta = ruleMeta(z);
    const law = meta.src ? ` (국토계획법 ${meta.src.split(' — ')[0]})` : '';
    let v = zoneRule(z)[kind];
    // 관광숙박(호텔·호스텔)에는 일반·생활숙박용 조건 문구를 붙이지 않는다(noteT가 있으면 그 문구)
    const note = kind === 'tourist' && meta.noteT !== undefined ? meta.noteT : meta.note;
    let text = `${z}: 신축·용도변경 ${VLABEL[v]}${note ? ` — ${note}` : ''}${law}`;
    const o = ordinanceFor(input.region, input.isEupMyeon === true, z, input.lawWatch);
    if (o?.ban && o.changed) {
      v = 'cond';
      text = `${z}: ${changedNote(o)} 개정 전에는 신축·용도변경 불가 — ${o.name} ${o.ban}(${ordVer(o)})${law}`;
    } else if (o?.ban) {
      v = 'no';
      text = `${z}: 신축·용도변경 불가 — ${o.name} ${o.ban}(${ordVer(o)})${law}`;
    } else if ((kind === 'general' || kind === 'living') && /상업/.test(z) && v === 'cond') {
      const ov = ordinanceVerdict(z, kind, input);
      if (ov) { v = ov.v; text = `${ov.text}${law}`; }
    }
    return { z, v, text };
  });
  const distinct = new Set(per.map((p) => p.v));
  const reasons = per.map((p) => p.text);
  if (distinct.size > 1) {
    reasons.push('필지가 복수 용도지역에 걸쳐 있습니다 — 가장 작은 부분이 330㎡(도로변 띠 모양 상업지역은 660㎡) 이하이면 가장 넓은 면적이 속한 용도지역의 건축제한이 필지 전체에 적용됩니다(국토계획법 제84조·국토계획법 시행령 제94조). 그 규모를 넘는 경우는 조문에 직접 정한 바가 없어 부분별로 각 용도지역 규정을 적용하는 것이 보통이므로, 부분별 면적과 적용 기준을 지자체나 토지이음에서 확인하세요.');
    return { v: 'cond', reasons };
  }
  return { v: per[0].v, reasons };
}

// 업종별 '직접 확인할 항목' — 공공데이터로 자동 판정할 수 없는 영업신고·등록 요건
const COMMON_LODGING_CHECKS = [
  // 2026-12-03 확인: 숙박업 영업신고 첨부서류는 시설·설비개요서, 사용 권리 증명, 교육수료증 — '안전시설등 완비증명서'는 목욕장업에만 요구(공중위생관리법 시행규칙 제3조),
  // 숙박업은 다중이용업이 아님(다중이용업소법 시행령 제2조). 소방시설 기준은 숙박시설 용도의 건축·용도변경 단계에서 적용된다.
  '소방시설(자동화재탐지설비·스프링클러 등)이 숙박시설 용도 기준에 맞는지 — 관할 소방서 확인(영업신고 첨부서류는 시설·설비개요서, 사용 권리 증명, 교육수료증 — 공중위생관리법 시행규칙 제3조)',
  '정화조(개인하수처리시설) 용량이 숙박 용도 기준을 충족하는지(지자체 환경부서)',
  '주차장 설치 기준 — 지자체 건축·주차장 조례',
];
const BIZ_CHECKS = {
  motel: [...COMMON_LODGING_CHECKS, '객실·욕실 등 공중위생관리법 시설기준'],
  living: [...COMMON_LODGING_CHECKS, '취사시설 허용 범위·분양형 여부(주거 사용 금지 규제)', '최신 생활숙박시설 규제(용도변경·이행강제금) 지자체 확인'],
  hostel: [
    ...COMMON_LODGING_CHECKS,
    '호스텔업 등록기준 — 화장실·샤워장·취사장 등 편의시설(공용 가능)과 외국인·내국인 관광객용 문화·정보 교류시설(관광진흥법 시행령 별표1 제2호마목)',
    '호텔로 등록하려면 객실 수 기준 — 관광호텔 30실 이상, 소형호텔 20실 이상 30실 미만(관광진흥법 시행령 별표1 제2호)',
    '관광숙박업 사업계획 승인 대상인지(관광진흥법 제15조, 지자체 관광과)',
  ],
  urbanstay: [
    '실거주 요건 — 신청자가 해당 주택에 실제 거주(전입)하며 숙식 제공(관광진흥법 시행령 제2조제1항제3호바목)',
    '외국어 안내 서비스 체계',
    '소화기 1개 이상, 객실마다 단독경보형 감지기·일산화탄소 경보기(개별난방인 경우) — 관광진흥법 시행령 별표1 제4호바목(2026.8.4. 개정)',
    '영업장·온라인 판매처에 요금표 게시·게시 요금 준수(2026.8.4. 개정)',
    '내국인 숙박 불가(외국인 관광객 대상 — 도시재생 마을기업만 예외)',
  ],
  ruralstay: [
    '실거주·소유 요건 — 신고자가 직접 소유하고 거주하는 단독주택(다가구 포함). 임차 운영은 같은 시·군·구 3년 이상 거주 등 예외만(농어촌정비법 제86조제2·3항)',
    '해당 시·군·구에 6개월 이상 계속 거주(상속 주택은 예외)',
    '안전시설 — 소화기·단독경보형 감지기·휴대용 비상조명등, 객실마다 일산화탄소 경보기, 유도표지(연면적 150㎡ 초과는 피난구유도등), 가스보일러면 가스누설경보기(농어촌정비법 시행규칙 별표3)',
    '시·군 조례상 추가 요건(신고 수리 기준)',
  ],
};
const SUCCESSION_CHECK = '기존 숙박업 영업신고 이력·폐업 여부와 영업자 지위 승계 서류(공중위생관리법 제3조의2)';

/** 판정 누적기 — 근거(reasons)와 판정을 끌어내린 원인(blockers)을 함께 기록 */
function makeAcc(start = 'ok') {
  const acc = { v: start, reasons: [], blockers: [] };
  acc.note = (text) => acc.reasons.push(text);
  acc.block = (cat, level, text) => {
    acc.reasons.push(text);
    acc.blockers.push({ cat, level, text });
    acc.v = minV(acc.v, level);
  };
  return acc;
}

function lodgingJudge(input, prot, kind, acc) {
  const { zones, bldg } = input;
  const zv = zoneVerdict(zones, kind, input);
  const isLodging = bldg.mainUse.includes('숙박');
  const zoneText = zv.reasons.join(' / ');

  if (zv.v === 'unknown') acc.block('정보 부족', 'unknown', zoneText);
  else if (zv.v === 'no' && isLodging) {
    // 용도지역 제한은 신축·용도변경 규제 — 적법한 기존 숙박시설은 영업 승계·신고 경로가 있음
    acc.note(zoneText);
    acc.block('용도지역', 'cond', `${zones.join('·')}은(는) 숙박시설 신축·용도변경이 불가한 지역 — 적법한 기존 숙박시설의 영업 승계(공중위생관리법 제3조의2)·신고만 가능성이 있습니다. 기존 영업신고 이력과 위반 여부를 확인하세요.`);
  } else if (zv.v === 'no' || zv.v === 'cond') acc.block('용도지역', zv.v, zoneText);
  else acc.note(zoneText);

  if (inGB(input.landuses)) {
    if (isLodging) {
      acc.block('개발제한구역', 'cond', '개발제한구역(브이월드 토지이용계획) — 숙박시설은 신축·용도변경 허용 시설이 아닙니다(개발제한구역법 시행령 별표1). 적법한 기존 숙박시설의 영업 승계만 가능성이 있어 지자체 확인이 필요합니다.');
    } else {
      acc.block('개발제한구역', 'no', '개발제한구역(브이월드 토지이용계획) — 숙박시설은 신축·용도변경 허용 시설이 아닙니다(개발제한구역법 제12조·개발제한구역법 시행령 별표1, 농어촌체험·휴양마을 사업 시설만 예외).');
    }
  }

  // 토지이용계획을 못 받았으면 지구단위계획·용도지구·보호구역 공식 표기를 알 수 없다 — '없음'으로 단정하지 않는다
  if (input.landuses === null) {
    acc.block('정보 부족', 'cond', '토지이용계획(지구단위계획구역·용도지구·교육환경보호구역 공식 표기)을 조회하지 못했습니다 — 토지이음에서 확인하세요.');
  }
  // 용도지구·지구단위계획구역: 신축·용도변경을 제한 — 이미 숙박시설인 건물은 참고 문구로만
  const ordName = ordinanceFor(input.region)?.name || null;
  for (const ov of overlaysFrom(input.landuses, ordName)) {
    if (isLodging || zv.v === 'no') acc.note(`${ov.text}${isLodging ? ' (이미 숙박시설인 건물이라 판정은 바꾸지 않았습니다.)' : ''}`);
    else acc.block(ov.cat, 'cond', ov.text);
  }

  if (isLodging) acc.note(`건물 주용도 '${bldg.mainUse}' — 이미 숙박시설 용도입니다.`);
  else acc.block('건물 용도', 'cond', `건물 주용도 '${bldg.mainUse}' — 숙박시설로 용도변경이 전제됩니다.`);

  // 근사 근거: 학교(전국초중등학교위치표준데이터) + 유치원(유치원알리미 기본현황) 대표 좌표
  const kinderOn = !!input.kinderIncluded;
  const SRC = kinderOn
    ? '(근거: 전국초중등학교위치표준데이터·유치원알리미 기본현황의 대표 좌표와 매물 좌표의 직선거리)'
    : '(근거: 전국초중등학교위치표준데이터의 학교 대표 좌표와 매물 좌표의 직선거리 · 유치원 미반영)';
  const ns = input.nearSchool;
  const dist = input.schoolDistM;
  const who = ns?.name && dist != null ? `가장 가까운 곳: ${ns.name} 약 ${Math.round(dist)}m · ` : '';
  const what = kinderOn ? '학교·유치원' : '학교';
  // 2026-12-03 확인: 교육환경법 제2조제2호의 '학교'에는 대학(고등교육법)도 포함 — 좌표 자료에는 대학이 없어 거리 근사로는 알 수 없다.
  // 시행령 제22조제4항: 한국전통호텔업·가족호텔업, 대학 보호구역(절대보호구역 밖)의 100실 이상 관광호텔업은 금지 대상에서 제외.
  const tourEx = kind === 'tourist' ? ' 한국전통호텔업·가족호텔업은 금지 대상에서 제외되고, 대학 보호구역(절대보호구역 밖)의 100실 이상 관광호텔도 제외됩니다(교육환경법 시행령 제22조).' : '';
  if (prot.level === 'abs') {
    acc.block('교육환경보호구역', 'no', prot.official
      ? `절대보호구역(브이월드 토지이용계획 공식 표기) — 숙박업 불가(교육환경법 제9조). 기존 영업 승계 허용 여부는 교육청 확인.${tourEx}`
      : `${what} 50m 이내로 추정(직선거리 근사) — 절대보호구역이면 숙박업 불가(교육환경법 제9조).${tourEx} ${who}${SRC}`);
  } else if (prot.level === 'rel') {
    acc.block('교육환경보호구역', 'cond', prot.official
      ? `상대보호구역(브이월드 토지이용계획 공식 표기) — 교육청(지역위원회) 심의를 통과해야 가능(교육환경법 제9조).${tourEx}`
      : `${what} 200m 이내로 추정(직선거리 근사) — 상대보호구역이면 교육청 심의 대상. 학교 출입문에서 50m 안이면 절대보호구역(심의 불가)이므로 출입문 위치도 확인하세요(교육환경법 제8조).${tourEx} ${who}${SRC}`);
  } else if (prot.level === 'near') {
    acc.block('교육환경보호구역', 'cond', `${what} 200~300m(직선거리 근사) — 부지 경계 기준으로는 상대보호구역일 수 있습니다. 토지이음에서 확인하세요. ${who}${SRC}`);
  } else if (prot.level === 'unknown') {
    acc.block('정보 부족', 'unknown', '교육환경보호구역 여부를 확인하지 못했습니다 — 토지이음에서 확인하세요.');
  } else {
    const near300 = `${kinderOn ? '초중고·유치원' : '초중고'} 300m 밖(직선거리 근사)`;
    const univ = '대학은 좌표 자료에 없어 거리로는 알 수 없고 공식 표기로만 확인됩니다';
    acc.note(input.landuses === null
      ? `${near300} — 다만 교육환경보호구역 공식 표기는 조회하지 못했고, ${univ}. ${who}${SRC}`
      : `교육환경보호구역 공식 표기 없음(브이월드 토지이용계획), ${near300} — ${univ}. ${who}${SRC}`);
  }
}

export function judgePermits(input) {
  const { zones, landuses, schoolDistM, bldg, unitArea, unitUse, isEupMyeon } = input;
  const prot = protectionVerdict(landuses, schoolDistM);
  const metas = [
    { biz: 'motel', label: '모텔·여관(일반숙박업)', kind: 'general' },
    { biz: 'living', label: '생활숙박업', kind: 'living' },
    { biz: 'hostel', label: '호스텔·호텔(관광숙박업)', kind: 'tourist' },
    { biz: 'urbanstay', label: '도시민박(외국인관광)' },
    { biz: 'ruralstay', label: '농어촌민박' },
  ];

  return metas.map(({ biz, label, kind }) => {
    if (!bldg) {
      const text = '건축물대장을 조회하지 못했습니다 — 건물 정보를 직접 입력해 주세요.';
      return { biz, label, verdict: 'unknown', reasons: [text], blockers: [{ cat: '정보 부족', level: 'unknown', text }], checks: [...BIZ_CHECKS[biz]] };
    }
    const acc = makeAcc();

    if (kind) {
      lodgingJudge(input, prot, kind, acc);
      if (biz === 'living') acc.block('규제', 'cond', '생활숙박업 신규 인허가는 규제 변동이 잦습니다 — 반드시 지자체·최신 규제를 확인하세요.');
    } else if (biz === 'urbanstay') {
      const use = unitUse || bldg.mainUse; // 집합건물은 선택한 호의 용도 우선
      const area = bldg.isCollective ? unitArea : bldg.totArea;
      const isHouse = URBAN_HOUSE_RE.test(use) && !URBAN_HOUSE_EXCL.test(use);
      const rs = ruralStatus(input);
      if (!isHouse) acc.block('건물 용도', 'no', `'${use}'는 도시민박 대상 주택(단독·다가구·아파트·연립·다세대)이 아닙니다 — 다중주택·기숙사·공관은 제외(관광진흥법 시행령 제2조제1항제3호바목).`);
      else if (area == null) acc.block('정보 부족', 'unknown', '판정에 필요한 면적을 확인하지 못했습니다.');
      else if (area >= 230) acc.block('면적', 'no', `연면적 ${area}㎡ — 230㎡ 미만 요건을 초과합니다(관광진흥법 시행령 별표1 제4호바목).`);
      else if (rs.s === 'rural' || rs.s === 'quasi') acc.block('지역 요건', 'no', `${rs.why} — 도시민박은 도시지역 중 농어촌·준농어촌을 제외한 곳에서만 가능합니다(관광진흥법 시행령 제2조제1항제3호바목). 농어촌민박 판정을 참고하세요.`);
      else if (!zones?.length) acc.block('정보 부족', 'cond', `주택(${use}) ${area}㎡ — 면적·주택 요건 충족. 도시지역 여부는 확인하지 못했습니다.`);
      else if (zones.some((z) => NON_URBAN.test(z))) acc.block('지역 요건', 'no', '비도시지역(관리·농림·자연환경보전) — 도시민박은 도시지역 전용입니다.');
      else if (rs.s === 'maybe') acc.block('지역 요건', 'cond', `주택(${use}) ${area}㎡ — 다만 ${rs.why}. 농어촌이면 도시민박이 불가하므로 지자체 확인 필요.`);
      else acc.note(`주택(${use}) ${area}㎡ — 면적·주택 요건 충족. 지역: ${rs.why}.`);
    } else {
      // ruralstay — 농어촌(농어촌정비법 제2조): 농촌 = 읍·면 + 농림축산식품부 고시 지역(농업기본법 제3조제5호),
      // 준농어촌 = 광역시 자치구의 개발제한구역·농업진흥지역. 동 지역 녹지·개발제한구역은 고시·자치구 여부 확인 대상.
      const rs = ruralStatus(input);
      if (rs.s === 'unknown') acc.block('정보 부족', 'unknown', '읍·면 여부를 확인하지 못했습니다.');
      else if (rs.s === 'not') acc.block('지역 요건', 'no', `${rs.why} — 농어촌민박은 농어촌(읍·면, 동 지역 중 ${RURAL_NOTICE} 농촌지역과 어촌)·준농어촌에서만 가능합니다(농어촌정비법 제2조·제86조).`);
      else if (!DETACHED_RE.test(bldg.mainUse)) acc.block('건물 용도', 'no', `'${bldg.mainUse}' — 농어촌민박은 단독주택(다가구 포함)만 가능합니다(농어촌정비법 제86조제2항제3호).`);
      else if (bldg.totArea >= 230) acc.block('면적', 'no', `연면적 ${bldg.totArea}㎡ — 230㎡ 미만 요건 초과(농어촌정비법 시행규칙 별표3, 지정문화재 주택은 예외).`);
      else acc.block('세부 요건', 'cond', `${rs.s === 'maybe' ? `${rs.why} — 해당하면` : rs.why} 단독주택 230㎡ 미만 — 소유·실거주·6개월 거주 요건은 지자체 확인 필요(농어촌정비법 제86조).`);
    }

    if (bldg.violation) acc.block('위반건축물', 'cond', '위반건축물 표기 — 해소 전에는 영업신고가 제한될 수 있습니다.');
    let checks = [...BIZ_CHECKS[biz]];
    if (kind && bldg.mainUse.includes('숙박')) checks.unshift(SUCCESSION_CHECK);
    // 건축물대장 오수정화시설 조회 결과로 정화조 항목을 사실에 맞게 조정
    const sep = input.septic;
    if (sep?.state === 'sewer') {
      checks = checks.filter((c) => !c.includes('정화조'));
      acc.note(`오수 처리: ${sep.label} — 공공하수도에 연결된 건물이라 개별 정화조 용량 기준이 적용되지 않습니다(건축물대장).`);
    } else if (sep?.state === 'has') {
      checks = checks.map((c) => (c.includes('정화조')
        ? `정화조(${sep.label}${sep.capaPsper ? ` · 처리대상 ${sep.capaPsper}인` : ''}, 건축물대장)가 숙박 용도 기준 처리용량을 충족하는지 — 지자체 환경부서`
        : c));
    }
    return { biz, label, verdict: acc.v, reasons: acc.reasons, blockers: acc.blockers, checks };
  });
}

// ── 판정 근거의 법령 인용 → 국가법령정보센터 링크 ──
// 형식(2026-12-03 확인): 조문 /법령/<법령명>/제N조, 별표 /법령별표서식/(<법령명>,별표N), 자치법규 /자치법규/<조례명>, 행정규칙 /행정규칙/<규칙명>
// 시행령·시행규칙은 법령명 뒤에 붙여 쓴다(예: /법령/공중위생관리법시행규칙/제3조)
const LAW_FULL = {
  국토계획법: '국토의계획및이용에관한법률', 개발제한구역법: '개발제한구역의지정및관리에관한특별조치법', 교육환경법: '교육환경보호에관한법률',
  관광진흥법: '관광진흥법', 농어촌정비법: '농어촌정비법', 공중위생관리법: '공중위생관리법',
  건축법: '건축법', 부가가치세법: '부가가치세법', 지방세법: '지방세법', '수산업·어촌 발전 기본법': '수산업ㆍ어촌발전기본법',
};
const LAW_HOST = 'https://www.law.go.kr';
const RURAL_NOTICE_URL = `${LAW_HOST}/행정규칙/농업·농촌및식품산업기본법제3조제5호나목에따른농촌지역`;
const LAW_RE = new RegExp(
  `(${Object.keys(LAW_FULL).join('|')})( 시행령| 시행규칙)? (별표[0-9]+|제[0-9]+조(?:의[0-9]+)?)` +
  '|([가-힣]+(?:특별시|광역시|특별자치시|특별자치도|시) 도시계획 조례)' +
  '|(농식품부 고시 제2015-171호)', 'g');
const a = (href, text) => `<a href="${encodeURI(href)}" target="_blank" rel="noopener">${text}</a>`;

/** 이스케이프된 문자열 안의 법령 인용을 링크로 감싼다 */
export function linkLaws(html) {
  return String(html).replace(LAW_RE, (m, law, dec, art, ord, notice) => {
    if (law) {
      const name = LAW_FULL[law] + (dec ? dec.trim() : '');
      return a(art.startsWith('별표') ? `${LAW_HOST}/법령별표서식/(${name},${art})` : `${LAW_HOST}/법령/${name}/${art}`, m);
    }
    if (ord) {
      const o = ORDINANCES.find((x) => x.name === ord);
      return a(o ? ordinanceLink(o) : `${LAW_HOST}/자치법규/${ord}`, m);
    }
    if (notice) return a(RURAL_NOTICE_URL, m);
    return m;
  });
}

/**
 * 법령·조례 자동 대조 결과(web/data/lawwatch.json) → 매물 판정 카드에 보이는 한 줄.
 * level: ok(변동 없음) | warn(개정됨·대조 실패·대조가 멈춤) | none(자료 없음)
 */
export function lawWatchNote(lw, now = new Date()) {
  if (!lw?.summary) return { level: 'none', text: '법령·조례 자동 대조 자료가 아직 없습니다 — 판정 근거는 원문을 직접 대조한 날 기준입니다.' };
  const s = lw.summary;
  const day = (iso) => new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString().slice(0, 10);
  const when = day(lw.generated);
  const age = Math.floor((now.getTime() - new Date(lw.generated).getTime()) / 86400000);
  const base = lw.verifiedAt ? `원문을 직접 대조한 ${lw.verifiedAt}` : '원문을 직접 대조한 날';
  const soon = s.upcomingChanged?.length ? ` 그중 인용 조문이 바뀌는 개정 ${s.upcomingChanged.length}건(가장 이른 것: ${s.upcomingChanged[0]}) — 시행일 전에 다시 대조합니다.` : '';
  if (s.changed?.length) {
    return { level: 'warn', text: `⚠️ 법령·조례 자동 대조(${when}): 개정된 것이 있습니다 — ${s.changed.join(', ')}. 해당 판정은 개정 전 기준이라 원문 확인이 필요합니다.${soon}` };
  }
  if (s.unknown) {
    return { level: 'warn', text: `⚠️ 법령·조례 자동 대조(${when}): ${s.total}건 중 ${s.unknown}건을 대조하지 못했습니다${lw.lastOk ? `(마지막 성공 ${day(lw.lastOk)})` : ''} — 판정 근거는 ${base} 기준입니다.${soon}` };
  }
  if (age > 4) {
    return { level: 'warn', text: `⚠️ 법령·조례 자동 대조가 ${age}일째 멈춤(마지막 ${when}) — 그 사이 개정됐을 수 있으니 원문을 확인하세요.${soon}` };
  }
  return { level: 'ok', text: `⚖️ 법령·조례 자동 대조(${when}): 조례·법령 조문 ${s.total}건 모두 ${base} 때와 같습니다.${s.upcoming?.length ? ` 시행 예정 개정 ${s.upcoming.length}건 추적 중.` : ''}${soon}` };
}
