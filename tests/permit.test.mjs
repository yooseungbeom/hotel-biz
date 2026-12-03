import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgePermits, protectionVerdict, ZONE_RULES, zoneRule, BIZ_OPTIONS, filterVerdicts, USE_OPTIONS, summarizeVerdicts } from '../web/js/permit.mjs';

const BIZ = ['motel', 'living', 'hostel', 'urbanstay', 'ruralstay'];
const by = (verdicts, biz) => verdicts.find((v) => v.biz === biz);

const lodgingBldg = { mainUse: '숙박시설', totArea: 1200, floors: 7, violation: false, isCollective: false };
const officeBldg = { mainUse: '업무시설', totArea: 1200, floors: 7, violation: false, isCollective: false };
const aptBldg = { mainUse: '공동주택(아파트)', totArea: 15000, floors: 15, violation: false, isCollective: true };
const houseBldg = { mainUse: '단독주택', totArea: 180, floors: 2, violation: false, isCollective: false };

const base = { zones: ['일반상업지역'], landuses: [], schoolDistM: 500, bldg: lodgingBldg, unitArea: null, isEupMyeon: false };

test('permit: 업종 5종을 고정 순서로 반환', () => {
  const v = judgePermits(base);
  assert.deepEqual(v.map((x) => x.biz), BIZ);
  for (const x of v) assert.ok(Array.isArray(x.reasons) && typeof x.label === 'string');
});

// ── 용도지역 규칙 (국토계획법 시행령 별표) ─────────────────────
test('zoneRule: 일반상업 — 일반·생활숙박은 주거지역 이격 조례(cond), 관광숙박은 ok', () => {
  assert.deepEqual(zoneRule('일반상업지역'), { general: 'cond', living: 'cond', tourist: 'ok' });
});

test('zoneRule: 준주거 — 숙박시설 전부 불가, 생활숙박만 이격 조건 예외(별표7 제1호다목)', () => {
  assert.deepEqual(zoneRule('준주거지역'), { general: 'no', living: 'cond', tourist: 'no' });
});

test('zoneRule: 유통상업 — 일반·생활숙박은 이격 조건부, 그 밖의 숙박(관광숙박)도 조례로 금지 가능(별표11 제2호아목)', () => {
  assert.deepEqual(zoneRule('유통상업지역'), { general: 'cond', living: 'cond', tourist: 'cond' });
});

test('zoneRule: 근린상업 — 관광숙박은 금지·조례 목록 어디에도 없어 ok(별표10)', () => {
  assert.deepEqual(zoneRule('근린상업지역'), { general: 'cond', living: 'cond', tourist: 'ok' });
});

test('zoneRule: 준공업 — 숙박시설은 조례로 금지할 수 있는 항목(별표14 제2호아목) → 전부 cond', () => {
  assert.deepEqual(zoneRule('준공업지역'), { general: 'cond', living: 'cond', tourist: 'cond' });
});

test('zoneRule: 자연녹지 — 숙박시설 전부 관광지·관광단지 안에서만 조례 허용(별표17 제2호자목)', () => {
  assert.deepEqual(zoneRule('자연녹지지역'), { general: 'cond', living: 'cond', tourist: 'cond' });
  const r = ZONE_RULES.find((x) => x.re.test('자연녹지지역'));
  assert.ok(r.note.includes('관광지'));
});

test('zoneRule: 전용공업·일반공업·생산녹지는 숙박 불가', () => {
  for (const z of ['전용공업지역', '일반공업지역', '생산녹지지역']) {
    assert.deepEqual(zoneRule(z), { general: 'no', living: 'no', tourist: 'no' }, z);
  }
});

test('zoneRule: 계획관리 — 숙박 전부 조례 cond', () => {
  assert.deepEqual(zoneRule('계획관리지역'), { general: 'cond', living: 'cond', tourist: 'cond' });
});

test('zoneRule: 주거지역은 전부 no', () => {
  assert.deepEqual(zoneRule('제1종일반주거지역'), { general: 'no', living: 'no', tourist: 'no' });
});

test('ZONE_RULES: 모든 행에 법령 출처(src)가 있다', () => {
  for (const r of ZONE_RULES) assert.ok(r.src && /별표/.test(r.src), String(r.re));
});

test('permit: 일반상업 신축 기준 — motel cond(이격), hostel ok', () => {
  const v = judgePermits({ ...base, bldg: officeBldg });
  assert.equal(by(v, 'motel').verdict, 'cond');
  assert.ok(by(v, 'motel').reasons.some((r) => r.includes('이격')));
  assert.equal(by(v, 'hostel').verdict, 'cond'); // 업무시설 → 용도변경 전제라 cond 상한
});

test('permit: 일반상업 + 이미 숙박시설 + 보호구역 밖 → hostel ok', () => {
  assert.equal(by(judgePermits(base), 'hostel').verdict, 'ok');
});

// ── Critical 1: 기존 숙박시설은 영업 승계 경로 ──────────────────
test('permit: 주거지역의 기존 숙박시설 → motel cond(영업 승계 가능성), not no', () => {
  const v = by(judgePermits({ ...base, zones: ['제2종일반주거지역'] }), 'motel');
  assert.equal(v.verdict, 'cond');
  assert.ok(v.reasons.some((r) => r.includes('승계')));
});

test('permit: 주거지역의 비숙박 건물 → motel no (신규 용도변경 불가)', () => {
  assert.equal(by(judgePermits({ ...base, zones: ['제2종일반주거지역'], bldg: officeBldg }), 'motel').verdict, 'no');
});

// ── 복수 용도지역 ───────────────────────────────────────────
test('permit: 판정이 다른 복수 용도지역 → cond + 과반 면적 안내', () => {
  const v = by(judgePermits({ ...base, zones: ['일반상업지역', '제2종일반주거지역'], bldg: officeBldg }), 'hostel');
  assert.equal(v.verdict, 'cond');
  assert.ok(v.reasons.some((r) => r.includes('복수 용도지역')));
});

// ── 교육환경보호구역 ────────────────────────────────────────
test('permit: 상대보호구역(공식 표기) → motel cond + 심의 사유', () => {
  const v = by(judgePermits({ ...base, landuses: [{ name: '상대보호구역', rel: '포함' }] }), 'hostel');
  assert.equal(v.verdict, 'cond');
  assert.ok(v.reasons.some((r) => r.includes('심의')));
});

test('permit: 학교 120m 근사 → cond + 근사 라벨', () => {
  const v = by(judgePermits({ ...base, schoolDistM: 120 }), 'hostel');
  assert.equal(v.verdict, 'cond');
  assert.ok(v.reasons.some((r) => r.includes('근사')));
});

test('permit: 학교 40m 근사 → hostel no', () => {
  assert.equal(by(judgePermits({ ...base, schoolDistM: 40 }), 'hostel').verdict, 'no');
});

test('protectionVerdict: 200~300m는 학교 부지 크기 감안 near(가능성)', () => {
  assert.deepEqual(protectionVerdict([], 260), { level: 'near', official: false });
  assert.deepEqual(protectionVerdict([], 400), { level: 'none', official: false });
});

test('permit: 학교 260m → cond (상대보호구역 가능성)', () => {
  assert.equal(by(judgePermits({ ...base, schoolDistM: 260 }), 'hostel').verdict, 'cond');
});

test('permit: 보호구역 근사 none이어도 근사·유치원 미반영 문구', () => {
  const v = by(judgePermits(base), 'hostel');
  assert.ok(v.reasons.some((r) => r.includes('유치원')));
});

test('protectionVerdict: 공식 표기 우선, 없으면 거리 근사', () => {
  assert.deepEqual(protectionVerdict([{ name: '절대보호구역' }], 500), { level: 'abs', official: true });
  assert.deepEqual(protectionVerdict([], 40), { level: 'abs', official: false });
  assert.deepEqual(protectionVerdict([], 120), { level: 'rel', official: false });
  assert.deepEqual(protectionVerdict([], null), { level: 'unknown', official: false });
});

// ── 생활숙박업 ─────────────────────────────────────────────
test('permit: 생활숙박업은 입지가 좋아도 cond 상한 + 규제 경고', () => {
  const v = by(judgePermits(base), 'living');
  assert.equal(v.verdict, 'cond');
  assert.ok(v.reasons.some((r) => r.includes('규제')));
});

// ── 도시민박 ──────────────────────────────────────────────
test('permit: 아파트 전유 180㎡ + 도시 주거지역 → urbanstay ok, motel no', () => {
  const v = judgePermits({ ...base, zones: ['제2종일반주거지역'], bldg: aptBldg, unitArea: 180 });
  assert.equal(by(v, 'urbanstay').verdict, 'ok');
  assert.equal(by(v, 'motel').verdict, 'no');
});

test('permit: 전유 250㎡ → urbanstay no (230㎡ 미만 요건)', () => {
  assert.equal(by(judgePermits({ ...base, zones: ['제2종일반주거지역'], bldg: aptBldg, unitArea: 250 }), 'urbanstay').verdict, 'no');
});

test('permit: 선택한 호의 용도가 근생이면 주상복합이라도 urbanstay no', () => {
  const input = { ...base, zones: ['일반상업지역'], bldg: aptBldg, unitArea: 80, unitUse: '제2종근린생활시설' };
  assert.equal(by(judgePermits(input), 'urbanstay').verdict, 'no');
});

test('permit: 표제부가 근생이어도 선택 호가 주택이면 urbanstay 판정 진행', () => {
  const input = { ...base, zones: ['일반상업지역'], bldg: { ...officeBldg, isCollective: true }, unitArea: 80, unitUse: '다세대주택' };
  assert.equal(by(judgePermits(input), 'urbanstay').verdict, 'ok');
});

test('permit: 읍·면 지역 주택은 도시민박 불가 — 도시지역 중 농어촌지역 제외(관광진흥법 시행령 제2조제1항제3호바목)', () => {
  const v = by(judgePermits({ ...base, zones: ['제2종일반주거지역'], bldg: houseBldg, isEupMyeon: true }), 'urbanstay');
  assert.equal(v.verdict, 'no');
  assert.deepEqual(causes(v), ['지역 요건']);
  assert.ok(v.blockers[0].text.includes('농어촌'));
});

test('permit: 동 지역 녹지지역 주택은 도시민박 cond — 농촌 고시 지역이면 제외', () => {
  const v = by(judgePermits({ ...base, zones: ['자연녹지지역'], bldg: houseBldg, isEupMyeon: false }), 'urbanstay');
  assert.equal(v.verdict, 'cond');
});

test('permit: 다중주택·기숙사는 도시민박 대상 주택이 아님(단독·다가구·아파트·연립·다세대만)', () => {
  for (const use of ['다중주택', '기숙사']) {
    const v = by(judgePermits({ ...base, zones: ['제2종일반주거지역'], bldg: { ...houseBldg, mainUse: use } }), 'urbanstay');
    assert.equal(v.verdict, 'no', use);
  }
});

test('permit: 개발제한구역 — 숙박시설 신축·용도변경 불가(개발제한구역법 시행령 별표1에 없음)', () => {
  const gb = [{ name: '개발제한구역', rel: '포함' }];
  const v = by(judgePermits({ ...base, zones: ['자연녹지지역'], landuses: gb, bldg: officeBldg }), 'motel');
  assert.equal(v.verdict, 'no');
  assert.ok(causes(v).includes('개발제한구역'));
  const legacy = by(judgePermits({ ...base, zones: ['자연녹지지역'], landuses: gb, bldg: lodgingBldg }), 'hostel');
  assert.notEqual(legacy.verdict, 'no'); // 적법한 기존 숙박시설은 승계 가능성
});

test('permit: 개발제한구역 \'접함\'은 반영하지 않음', () => {
  const v = by(judgePermits({ ...base, landuses: [{ name: '개발제한구역', rel: '접함' }] }), 'hostel');
  assert.equal(v.verdict, 'ok');
});

test('permit: 용도지역을 모르면 urbanstay는 ok로 단정하지 않음', () => {
  const v = by(judgePermits({ ...base, zones: [], bldg: houseBldg }), 'urbanstay');
  assert.notEqual(v.verdict, 'ok');
});

// ── 농어촌민박 ────────────────────────────────────────────
test('permit: 읍면 + 단독주택 180㎡ → ruralstay cond', () => {
  assert.equal(by(judgePermits({ ...base, zones: ['계획관리지역'], bldg: houseBldg, isEupMyeon: true }), 'ruralstay').verdict, 'cond');
});

test('permit: 다가구주택도 단독주택으로 인정', () => {
  const v = by(judgePermits({ ...base, zones: ['계획관리지역'], bldg: { ...houseBldg, mainUse: '다가구주택' }, isEupMyeon: true }), 'ruralstay');
  assert.equal(v.verdict, 'cond');
});

test('permit: 동 지역이라도 녹지지역이면 ruralstay cond(농어촌 정의)', () => {
  const v = by(judgePermits({ ...base, zones: ['자연녹지지역'], bldg: houseBldg, isEupMyeon: false }), 'ruralstay');
  assert.equal(v.verdict, 'cond');
});

test('permit: 동 지역 주거지역이면 ruralstay no', () => {
  assert.equal(by(judgePermits({ ...base, zones: ['제1종일반주거지역'], bldg: houseBldg, isEupMyeon: false }), 'ruralstay').verdict, 'no');
});

test('permit: 읍면 여부를 모르면(null) ruralstay unknown', () => {
  assert.equal(by(judgePermits({ ...base, zones: [], bldg: houseBldg, isEupMyeon: null }), 'ruralstay').verdict, 'unknown');
});

// ── 숙박 업종 세분화 선택 ───────────────────────────────────
test('BIZ_OPTIONS: 전체 + 숙박 업종 5종', () => {
  assert.deepEqual(BIZ_OPTIONS.map((o) => o.id), ['all', 'motel', 'hostel', 'living', 'urbanstay', 'ruralstay']);
});

test('filterVerdicts: 선택한 업종만, all이면 전부', () => {
  const v = judgePermits(base);
  assert.deepEqual(filterVerdicts(v, 'hostel').map((x) => x.biz), ['hostel']);
  assert.equal(filterVerdicts(v, 'all').length, 5);
  assert.equal(filterVerdicts(v, 'unknown-id').length, 5);
});

test('USE_OPTIONS: 직접 입력 주용도는 숙박시설 세부 분류 + 스테이용 주택만', () => {
  const labels = USE_OPTIONS.map((o) => o.value);
  assert.ok(labels.includes('일반숙박시설'));
  assert.ok(labels.includes('생활숙박시설'));
  assert.ok(labels.includes('관광숙박시설'));
  assert.ok(labels.includes('단독주택'));
  assert.ok(!labels.some((l) => /아파트|업무|근린/.test(l)));
});

test('permit: 직접 입력 "일반숙박시설"도 숙박 용도로 인정', () => {
  const v = by(judgePermits({ ...base, bldg: { ...lodgingBldg, mainUse: '일반숙박시설' } }), 'hostel');
  assert.equal(v.verdict, 'ok');
});

// ── 불가·조건부 원인(blockers) ──────────────────────────────
const causes = (v) => v.blockers.filter((b) => b.level === v.verdict).map((b) => b.cat);

test('blockers: 주거지역 비숙박 건물 모텔 불가 → 원인은 용도지역', () => {
  const v = by(judgePermits({ ...base, zones: ['제2종일반주거지역'], bldg: officeBldg }), 'motel');
  assert.equal(v.verdict, 'no');
  assert.deepEqual(causes(v), ['용도지역']);
  assert.ok(v.blockers[0].text.includes('제2종일반주거지역'));
});

test('blockers: 학교 40m → 원인은 교육환경보호구역', () => {
  const v = by(judgePermits({ ...base, schoolDistM: 40 }), 'hostel');
  assert.equal(v.verdict, 'no');
  assert.deepEqual(causes(v), ['교육환경보호구역']);
});

test('blockers: 용도지역·보호구역 둘 다 불가면 원인 2개', () => {
  const v = by(judgePermits({ ...base, zones: ['제1종일반주거지역'], bldg: officeBldg, schoolDistM: 30 }), 'motel');
  assert.deepEqual(causes(v).sort(), ['교육환경보호구역', '용도지역']);
});

test('blockers: 도시민박 230㎡ 초과 → 원인은 면적', () => {
  const v = by(judgePermits({ ...base, zones: ['제2종일반주거지역'], bldg: { ...houseBldg, totArea: 300 } }), 'urbanstay');
  assert.equal(v.verdict, 'no');
  assert.deepEqual(causes(v), ['면적']);
});

test('blockers: 농어촌민박 동 지역 → 원인은 지역 요건', () => {
  const v = by(judgePermits({ ...base, zones: ['제1종일반주거지역'], bldg: houseBldg, isEupMyeon: false }), 'ruralstay');
  assert.deepEqual(causes(v), ['지역 요건']);
});

test('blockers: 조건부도 무엇 때문인지 기록(일반상업 모텔 → 용도지역 이격)', () => {
  const v = by(judgePermits(base), 'motel');
  assert.equal(v.verdict, 'cond');
  assert.ok(causes(v).includes('용도지역'));
});

test('blockers: 학교 거리를 모르면 "정보 부족"으로 분류(확인된 사항이 아님)', () => {
  const v = by(judgePermits({ ...base, schoolDistM: null }), 'hostel');
  assert.ok(v.blockers.some((b) => b.cat === '정보 부족' && b.text.includes('교육환경보호구역')));
});

test('blockers: 가능이면 원인 없음', () => {
  const v = by(judgePermits(base), 'hostel');
  assert.equal(v.verdict, 'ok');
  assert.deepEqual(causes(v), []);
});

// ── 직접 확인할 항목(checks) ───────────────────────────────
test('checks: 모든 판정에 업종별 직접 확인 항목이 붙는다', () => {
  for (const v of judgePermits(base)) assert.ok(v.checks.length >= 2, v.biz);
});

test('checks: 숙박업은 소방 완비증명·정화조 포함', () => {
  const v = by(judgePermits(base), 'hostel');
  assert.ok(v.checks.some((c) => c.includes('소방')));
  assert.ok(v.checks.some((c) => c.includes('정화조')));
});

test('checks: 호스텔은 등록기준(공용 가능 편의시설·문화정보 교류시설), 민박은 실거주', () => {
  const all = judgePermits({ ...base, bldg: houseBldg, isEupMyeon: true });
  assert.ok(by(all, 'hostel').checks.some((c) => c.includes('문화·정보 교류시설')));
  assert.ok(by(all, 'hostel').checks.some((c) => c.includes('취사장')));
  assert.ok(by(all, 'urbanstay').checks.some((c) => c.includes('실거주')));
  assert.ok(by(all, 'ruralstay').checks.some((c) => c.includes('실거주')));
});

test('checks: 도시민박은 2026.8.4. 개정 등록기준(일산화탄소 경보기·요금표 게시) 반영', () => {
  const v = by(judgePermits({ ...base, zones: ['제2종일반주거지역'], bldg: houseBldg }), 'urbanstay');
  assert.ok(v.checks.some((c) => c.includes('일산화탄소')));
  assert.ok(v.checks.some((c) => c.includes('요금표')));
});

test('checks: 농어촌민박은 소유·6개월 거주 요건(농어촌정비법 제86조제2항)', () => {
  const v = by(judgePermits({ ...base, bldg: houseBldg, isEupMyeon: true }), 'ruralstay');
  assert.ok(v.checks.some((c) => c.includes('6개월')));
  assert.ok(v.checks.some((c) => c.includes('소유')));
});

test('checks: 공공하수도 연결 건물이면 정화조 확인 항목 대신 확인된 사항으로', () => {
  const v = by(judgePermits({ ...base, septic: { state: 'sewer', label: '하수종말처리장연결' } }), 'hostel');
  assert.ok(!v.checks.some((c) => c.includes('정화조')));
  assert.ok(v.reasons.some((r) => r.includes('공공하수도') && r.includes('하수종말처리장연결')));
});

test('checks: 정화조 기록이 있으면 처리 인원을 넣어 구체화', () => {
  const v = by(judgePermits({ ...base, septic: { state: 'has', capaPsper: 50, label: '부패탱크방법' } }), 'motel');
  assert.ok(v.checks.some((c) => c.includes('부패탱크방법') && c.includes('50인')));
});

test('checks: 정화조 정보 없으면 기존 일반 확인 항목 유지', () => {
  const v = by(judgePermits(base), 'motel');
  assert.ok(v.checks.some((c) => c.startsWith('정화조(개인하수처리시설) 용량')));
});

test('checks: 기존 숙박시설이면 영업 승계 서류 확인 항목 추가', () => {
  const v = by(judgePermits(base), 'motel');
  assert.ok(v.checks.some((c) => c.includes('승계')));
});

test('summarizeVerdicts: 가장 좋은 판정과 판정별 개수', () => {
  const s = summarizeVerdicts([{ verdict: 'ok' }, { verdict: 'cond' }, { verdict: 'cond' }, { verdict: 'no' }]);
  assert.equal(s.best, 'ok');
  assert.deepEqual(s.counts, { ok: 1, cond: 2, no: 1, unknown: 0 });
});

test('summarizeVerdicts: 가능·조건부가 없고 판단불가가 섞이면 "어려움"으로 단정하지 않음', () => {
  assert.equal(summarizeVerdicts([{ verdict: 'no' }, { verdict: 'no' }, { verdict: 'unknown' }]).best, 'unknown');
  assert.equal(summarizeVerdicts([{ verdict: 'no' }, { verdict: 'no' }]).best, 'no');
});

test('summarizeVerdicts: 전부 판단불가면 best unknown', () => {
  assert.equal(summarizeVerdicts([{ verdict: 'unknown' }]).best, 'unknown');
  assert.equal(summarizeVerdicts([]).best, 'unknown');
});

// ── 공통 ─────────────────────────────────────────────────
test('permit: bldg null → 전 업종 unknown', () => {
  for (const v of judgePermits({ ...base, bldg: null })) assert.equal(v.verdict, 'unknown');
});

test('permit: 위반건축물 → 전 업종 사유에 경고, ok는 cond로 강등', () => {
  const v = judgePermits({ ...base, bldg: { ...lodgingBldg, violation: true } });
  for (const x of v) assert.ok(x.reasons.some((r) => r.includes('위반')));
  assert.equal(by(v, 'hostel').verdict, 'cond');
});

test('permit: 유치원 반영 데이터면 가장 가까운 시설 이름·종류를 근거에 표시', () => {
  const v = by(judgePermits({ ...base, schoolDistM: 120, nearSchool: { name: '해님유치원', kind: 'kinder' }, kinderIncluded: true }), 'hostel');
  const t = v.blockers.map((b) => b.text).join(' ');
  assert.ok(t.includes('해님유치원'), t);
  assert.ok(t.includes('유치원알리미'), t);
});

test('permit: 유치원 반영 데이터에서 300m 밖이면 "유치원 미반영" 문구 없음', () => {
  const v = by(judgePermits({ ...base, schoolDistM: 800, nearSchool: { name: 'A초', kind: 'elem' }, kinderIncluded: true }), 'hostel');
  assert.ok(v.reasons.some((r) => r.includes('초중고·유치원 300m 밖')));
  assert.ok(!v.reasons.some((r) => r.includes('유치원 미반영')));
});

test('linkLaws: 법령 인용을 국가법령정보센터 링크로 감싼다(이스케이프된 문자열 입력)', async () => {
  const { linkLaws } = await import('../web/js/permit.mjs');
  const h = linkLaws('준공업지역: 조건부 (국토계획법 시행령 별표14 제2호아목) · 교육환경법 제9조 · 공중위생관리법 제3조의2');
  assert.equal((h.match(/<a /g) || []).length, 3);
  assert.ok(h.includes('href="https://www.law.go.kr/'));
  assert.ok(h.includes('target="_blank"') && h.includes('rel="noopener"'));
  assert.ok(decodeURI(h).includes('국토의계획및이용에관한법률시행령'));
  assert.ok(decodeURI(h).includes('교육환경보호에관한법률'));
  assert.ok(h.includes('>국토계획법 시행령 별표14</a>'));
  // 인용이 없으면 그대로
  assert.equal(linkLaws('주택 52㎡ — 요건 충족'), '주택 52㎡ — 요건 충족');
});

test('judgePermits: 용도지역 근거에 법령 이름이 명시된다(링크 대상)', () => {
  const r = judgePermits({ zones: ['준공업지역'], landuses: [], schoolDistM: 1000, bldg: { mainUse: '일반숙박시설', totArea: 500 } });
  const motel = r.find((v) => v.biz === 'motel');
  assert.ok(motel.reasons.some((t) => t.includes('국토계획법 시행령 별표14')));
});

// ── 조례 이격거리·농촌 고시 ──
test('ordinanceFor: 시도·시 조례 매칭 (구별 차등 포함)', async () => {
  const { ordinanceFor } = await import('../web/js/permit.mjs');
  assert.equal(ordinanceFor({ sido: '서울특별시', sgg: '마포구' }).name, '서울특별시 도시계획 조례');
  assert.equal(ordinanceFor({ sido: '서울특별시', sgg: '마포구' }).general.hard, 50);
  assert.equal(ordinanceFor({ sido: '경기도', sgg: '성남시 분당구' }).general.m, 400);
  assert.equal(ordinanceFor({ sido: '경기도', sgg: '성남시 중원구' }).general.m, 150);
  assert.equal(ordinanceFor({ sido: '경기도', sgg: '파주시' }), null);
});

// 2026-12-03 원문 3회 대조(본인·독립 추출·연혁본) 결과 반영
test('ordinanceFor: 전남광주통합특별시 — 시·군은 자기 조례, 광주 조례는 옛 광주 5개 자치구에만', async () => {
  const { ordinanceFor } = await import('../web/js/permit.mjs');
  const J = '전남광주통합특별시';
  assert.equal(ordinanceFor({ sido: J, sgg: '여수시' }).name, '여수시 도시계획 조례');
  assert.equal(ordinanceFor({ sido: J, sgg: '여수시' }).general.m, 30);
  assert.equal(ordinanceFor({ sido: J, sgg: '순천시' }), null); // 수록되지 않은 시 — 광주 조례를 끌어오면 안 됨
  assert.equal(ordinanceFor({ sido: J, sgg: '담양군' }), null);
  for (const gu of ['동구', '서구', '남구', '북구', '광산구']) assert.equal(ordinanceFor({ sido: J, sgg: gu }).name, '광주광역시 도시계획 조례');
  assert.equal(ordinanceFor({ sido: '광주광역시', sgg: '북구' }).general.m, 100);
  assert.equal(ordinanceFor({ sido: '경기도', sgg: '광주시' }), null); // 경기 광주시는 다른 지자체
});

test('ordinanceFor: 용도지역별 규칙 — 경주 근린·유통은 거리 미규정, 창원 50m는 일반상업만, 서울 유통상업 금지', async () => {
  const { ordinanceFor } = await import('../web/js/permit.mjs');
  const gj = { sido: '경상북도', sgg: '경주시' };
  assert.equal(ordinanceFor(gj, false, '중심상업지역').general.m, 6);
  assert.equal(ordinanceFor(gj, false, '일반상업지역').general.m, 6);
  assert.ok(ordinanceFor(gj, false, '근린상업지역').undef);
  assert.ok(ordinanceFor(gj, false, '유통상업지역').undef);
  const ms = { sido: '경상남도', sgg: '창원시 마산합포구' };
  assert.equal(ordinanceFor(ms, false, '일반상업지역').general.m, 50);
  assert.equal(ordinanceFor(ms, false, '중심상업지역').general.m, 30);
  assert.equal(ordinanceFor(ms, false, '근린상업지역').general.m, 30);
  const jh = { sido: '경상남도', sgg: '창원시 진해구' };
  assert.deepEqual(ordinanceFor(jh, false, '일반상업지역').general, { hard: 30, m: 50 });
  assert.deepEqual(ordinanceFor(jh, false, '유통상업지역').general, { hard: 30, m: 30 });
  assert.equal(ordinanceFor({ sido: '경상남도', sgg: '창원시 성산구' }, false, '일반상업지역').general.m, 30);
  assert.ok(ordinanceFor({ sido: '서울특별시', sgg: '송파구' }, false, '유통상업지역').ban);
  assert.ok(!ordinanceFor({ sido: '서울특별시', sgg: '송파구' }, false, '일반상업지역').ban);
  const bd = { sido: '경기도', sgg: '성남시 분당구' };
  assert.equal(ordinanceFor(bd, false, '일반상업지역').noOk, true); // 제39조 문구에 '밖' 누락 — 가능으로 올리지 않음
  assert.ok(!ordinanceFor(bd, false, '중심상업지역').noOk);
});

test('ORDINANCES: 모든 항목에 식별자·공포번호·시행일(자동 개정 감시용), 천안·용인은 현행본 기준', async () => {
  const { ORDINANCES, ordinanceFor } = await import('../web/js/permit.mjs');
  for (const o of ORDINANCES) {
    assert.match(o.id, /^[a-z]+$/, o.name);
    assert.match(o.ver, /^제\d+호$/, o.name);
    assert.match(o.date, /^\d{4}\.\d{1,2}\.\d{1,2}$/, o.name);
  }
  const ca = ordinanceFor({ sido: '충청남도', sgg: '천안시 동남구' });
  assert.equal(ca.date, '2024.5.17');
  assert.equal(ca.ver, '제2613호');
  assert.ok(!ca.noOk);
  const yi = ordinanceFor({ sido: '경기도', sgg: '용인시 기흥구' });
  assert.equal(yi.date, '2026.12.2');
  assert.equal(yi.ver, '제2820호');
  assert.equal(yi.general.m, 35);
});

test('residentialDistance: 점-다각형 거리(m), 안쪽이면 0, 준주거 제외 거리 별도', async () => {
  const { residentialDistance } = await import('../web/js/permit.mjs');
  // 경도 0.001° ≈ 88m(위도 37.5), 위도 0.001° ≈ 111m
  const sq = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });
  const feats = [
    { properties: { uname: '제2종일반주거지역' }, geometry: sq(127.002, 37.5, 127.003, 37.501) },
    { properties: { uname: '준주거지역' }, geometry: { type: 'MultiPolygon', coordinates: [sq(127.0005, 37.5, 127.001, 37.501).coordinates] } },
    { properties: { uname: '일반상업지역' }, geometry: sq(126.999, 37.5, 127.0005, 37.501) },
  ];
  const d = residentialDistance(127.0, 37.5005, feats);
  assert.ok(Math.abs(d.all - 44) < 2, `all ${d.all}`); // 준주거까지 0.0005°
  assert.ok(Math.abs(d.core - 177) < 3, `core ${d.core}`); // 2종일반까지 0.002°
  assert.equal(residentialDistance(127.0025, 37.5005, feats).all, 0);
  assert.equal(residentialDistance(127.0, 37.5005, []).all, Infinity);
});

const comBldg = { mainUse: '일반숙박시설', totArea: 900, violation: false, isCollective: false };
const comInput = (resAll, extra = {}) => ({
  zones: ['일반상업지역'], landuses: [], schoolDistM: 1000, bldg: comBldg,
  region: { sido: '서울특별시', sgg: '마포구' }, resDist: { all: resAll, core: resAll, radius: 330 }, ...extra,
});

test('judgePermits: 서울 일반상업 — 주거지역 250m 밖이면 모텔 가능(조례 200m + 여유 30m)', () => {
  const m = by(judgePermits(comInput(250)), 'motel');
  assert.equal(m.verdict, 'ok');
  assert.ok(m.reasons.some((t) => t.includes('서울특별시 도시계획 조례') && t.includes('250m')));
});
test('judgePermits: 서울 일반상업 — 주거지역 10m(50m−여유 30m 이내)면 모텔 불가', () => {
  assert.equal(by(judgePermits(comInput(10, { bldg: { mainUse: '제2종근린생활시설', totArea: 900 } })), 'motel').verdict, 'no');
  assert.equal(by(judgePermits(comInput(10)), 'motel').verdict, 'cond'); // 기존 숙박시설은 영업 승계 경로
});
test('judgePermits: 서울 일반상업 — 주거지역 120m(심의 구간)이면 조건부 + 거리 표기', () => {
  const m = by(judgePermits(comInput(120)), 'motel');
  assert.equal(m.verdict, 'cond');
  assert.ok(m.blockers.some((b) => b.text.includes('120m')));
});
test('judgePermits: 서울 유통상업은 숙박시설 전부 불허(조례 별표11)', () => {
  const r = judgePermits(comInput(500, { zones: ['유통상업지역'], bldg: { mainUse: '판매시설', totArea: 900 } }));
  assert.equal(by(r, 'hostel').verdict, 'no');
  assert.equal(by(r, 'motel').verdict, 'no');
});
test('judgePermits: 거리 측정 없거나 조례 미수록 지역은 종전대로 조건부', () => {
  assert.equal(by(judgePermits(comInput(250, { resDist: null })), 'motel').verdict, 'cond');
  assert.equal(by(judgePermits(comInput(250, { region: { sido: '경기도', sgg: '파주시' } })), 'motel').verdict, 'cond');
});
test('judgePermits: 옛 광주 자치구는 (구)광주광역시 조례 100m가 계속 적용 — 근거에 특별법 부칙 표기', () => {
  const m = by(judgePermits(comInput(900, { region: { sido: '전남광주통합특별시', sgg: '동구' } })), 'motel');
  assert.equal(m.verdict, 'ok');
  assert.ok(m.reasons.some((t) => t.includes('광주광역시 도시계획 조례') && t.includes('부칙 제10조')));
  assert.equal(by(judgePermits(comInput(60, { region: { sido: '전남광주통합특별시', sgg: '동구' }, bldg: { mainUse: '업무시설', totArea: 900 } })), 'motel').verdict, 'no');
});
test('judgePermits: 여수(통합특별시 소속 시)는 여수시 조례 30m — 108m면 가능', () => {
  const m = by(judgePermits(comInput(108, { region: { sido: '전남광주통합특별시', sgg: '여수시' } })), 'motel');
  assert.equal(m.verdict, 'ok');
  assert.ok(m.reasons.some((t) => t.includes('여수시 도시계획 조례')));
  assert.ok(!m.reasons.some((t) => t.includes('광주광역시')));
});
test('judgePermits: 경주 근린·유통상업은 조례에 숙박 거리 규정이 없어 멀어도 조건부, 일반상업은 6m', () => {
  const gj = { region: { sido: '경상북도', sgg: '경주시' } };
  const near = by(judgePermits(comInput(500, { ...gj, zones: ['근린상업지역'] })), 'motel');
  assert.equal(near.verdict, 'cond');
  assert.ok(near.blockers.some((b) => b.text.includes('거리 규정이 없')));
  assert.equal(by(judgePermits(comInput(500, { ...gj, zones: ['유통상업지역'] })), 'living').verdict, 'cond');
  assert.equal(by(judgePermits(comInput(500, { ...gj, zones: ['일반상업지역'] })), 'motel').verdict, 'ok');
});
test('judgePermits: 창원 마산 — 일반상업 70m는 조건부(50m 기준), 중심상업 70m는 가능(30m 기준)', () => {
  const ms = { region: { sido: '경상남도', sgg: '창원시 마산회원구' } };
  assert.equal(by(judgePermits(comInput(70, { ...ms, zones: ['일반상업지역'] })), 'motel').verdict, 'cond');
  assert.equal(by(judgePermits(comInput(70, { ...ms, zones: ['중심상업지역'] })), 'motel').verdict, 'ok');
});
test('judgePermits: 성남 일반상업은 조문 오기 의심으로 멀어도 조건부, 중심상업은 거리로 판정', () => {
  const bd = { region: { sido: '경기도', sgg: '성남시 분당구' } };
  const g = by(judgePermits(comInput(900, { ...bd, zones: ['일반상업지역'] })), 'motel');
  assert.equal(g.verdict, 'cond');
  assert.ok(g.blockers.some((b) => b.text.includes("'밖'")));
  assert.equal(by(judgePermits(comInput(900, { ...bd, zones: ['중심상업지역'] })), 'motel').verdict, 'ok');
});
test('judgePermits: 천안은 현행본(2024.5.17) 50m로 판정 — 100m면 가능', () => {
  const m = by(judgePermits(comInput(100, { region: { sido: '충청남도', sgg: '천안시 동남구' } })), 'motel');
  assert.equal(m.verdict, 'ok');
  assert.ok(m.reasons.some((t) => t.includes('2024.5.17') && t.includes('제2613호')));
});
test('judgePermits: 관광숙박(호텔·호스텔) 근거에는 일반·생활숙박용 이격거리 문구를 붙이지 않는다', () => {
  const h = by(judgePermits(comInput(500)), 'hostel');
  assert.ok(h.reasons.some((t) => t.includes('일반상업지역') && t.includes('가능')));
  assert.ok(!h.reasons.some((t) => t.includes('이격거리')), h.reasons.join(' / '));
});
test('judgePermits: 복수 용도지역 문구는 법 제84조·시행령 제94조 기준(가장 넓은 면적·330㎡)', () => {
  const r = by(judgePermits({ zones: ['일반상업지역', '제2종일반주거지역'], landuses: [], schoolDistM: 1000, bldg: comBldg }), 'hostel');
  const t = r.reasons.join(' ');
  assert.ok(t.includes('가장 넓은 면적') && t.includes('330㎡'), t);
  assert.ok(!t.includes('과반'));
});

test('ruralStatus: 농촌 고시 제1·2호와 준농어촌', async () => {
  const { ruralStatus } = await import('../web/js/permit.mjs');
  const rs = (sido, sgg, zones, landuses = [], isEupMyeon = false) => ruralStatus({ region: { sido, sgg }, zones, landuses, isEupMyeon }).s;
  assert.equal(rs('충청남도', '천안시 동남구', ['자연녹지지역'], [], true), 'rural'); // 읍·면
  assert.equal(rs('충청남도', '천안시 동남구', ['자연녹지지역']), 'rural'); // 일반 시 동 지역 녹지 — 고시 1호
  assert.equal(rs('경기도', '고양시 덕양구', ['계획관리지역']), 'rural'); // 수도권 시도 1호 해당
  assert.equal(rs('부산광역시', '해운대구', ['자연녹지지역']), 'not'); // 자치구 자연녹지는 2호 제외
  assert.equal(rs('부산광역시', '기장군', ['생산녹지지역'], [], true), 'rural');
  assert.equal(rs('대구광역시', '수성구', ['보전녹지지역']), 'rural'); // 2호
  assert.equal(rs('서울특별시', '강서구', ['보전녹지지역']), 'not'); // 수도권 자치구 제외
  assert.equal(rs('부산광역시', '강서구', ['자연녹지지역'], [{ name: '개발제한구역', rel: '포함' }]), 'quasi');
  assert.equal(rs('서울특별시', '강서구', ['자연녹지지역'], [{ name: '개발제한구역', rel: '포함' }]), 'not'); // 특별시는 준농어촌 아님
  assert.equal(rs('충청남도', '천안시 서북구', ['일반상업지역']), 'not');
  assert.equal(rs('대전광역시', '유성구', ['제1종일반주거지역']), 'maybe'); // 고시 3호(GB 해제 집단취락) 가능성
  assert.equal(rs('세종특별자치시', '세종특별자치시', ['자연녹지지역']), 'maybe');
});

test('judgePermits: 일반 시 동 지역 녹지의 도시민박은 고시 농촌지역이라 불가', () => {
  const r = judgePermits({ zones: ['자연녹지지역'], landuses: [], schoolDistM: 1000, isEupMyeon: false,
    region: { sido: '충청남도', sgg: '천안시 동남구' }, bldg: { mainUse: '단독주택', totArea: 120, isCollective: false } });
  assert.equal(by(r, 'urbanstay').verdict, 'no');
  assert.equal(by(r, 'ruralstay').verdict, 'cond');
});
test('judgePermits: 부산 자치구 자연녹지(개발제한구역 아님)는 농촌 아님 — 도시민박 가능, 농어촌민박 불가', () => {
  const r = judgePermits({ zones: ['자연녹지지역'], landuses: [], schoolDistM: 1000, isEupMyeon: false,
    region: { sido: '부산광역시', sgg: '해운대구' }, bldg: { mainUse: '단독주택', totArea: 120, isCollective: false } });
  assert.equal(by(r, 'urbanstay').verdict, 'ok');
  assert.equal(by(r, 'ruralstay').verdict, 'no');
});

// ── 2026-12-03 재검증에서 확인한 추가 규정 ─────────────────
const seoulCom = (extra = {}) => comInput(500, extra); // 서울 일반상업, 주거지역 500m 밖(조례상 가능 거리)

const nonLodging = { mainUse: '제2종근린생활시설', totArea: 900, violation: false, isCollective: false };
test('overlay: 지구단위계획구역 — 숙박으로 용도변경·신축하려면 계획의 허용 용도가 우선(국토계획법 제54조), 기존 숙박시설은 참고 문구', () => {
  const r = judgePermits(seoulCom({ bldg: nonLodging, landuses: [{ name: '지구단위계획구역', rel: '포함' }] }));
  for (const biz of ['motel', 'living', 'hostel']) {
    const v = by(r, biz);
    assert.equal(v.verdict, 'cond', biz);
    assert.ok(v.blockers.some((b) => b.cat === '지구단위계획' && b.level === 'cond' && b.text.includes('국토계획법 제54조')), biz);
  }
  // 이미 숙박시설인 건물: 판정은 그대로(관광숙박 가능), 근거에 참고 문구
  const ex = by(judgePermits(seoulCom({ landuses: [{ name: '지구단위계획구역', rel: '포함' }] })), 'hostel');
  assert.equal(ex.verdict, 'ok');
  assert.ok(ex.reasons.some((t) => t.includes('지구단위계획')));
});

test('overlay: 경관지구·특정용도제한지구·보호지구는 조례로 숙박을 금지할 수 있는 용도지구 — 조건부', () => {
  for (const [name, art] of [['역사문화특화경관지구', '제72조'], ['자연경관지구', '제72조'], ['특정용도제한지구', '제80조'], ['중요시설물보호지구', '제76조'], ['숙박시설제한지구', '제80조']]) {
    const v = by(judgePermits(seoulCom({ bldg: nonLodging, landuses: [{ name, rel: '저촉' }] })), 'hostel');
    assert.equal(v.verdict, 'cond', name);
    const b = v.blockers.find((x) => x.cat === '용도지구');
    assert.ok(b && b.text.includes(name) && b.text.includes(`국토계획법 시행령 ${art}`), `${name}: ${b?.text}`);
  }
  // 철도보호지구·중점경관관리구역은 용도 제한 지구가 아님
  const v = by(judgePermits(seoulCom({ bldg: nonLodging, landuses: [{ name: '철도보호지구', rel: '저촉' }, { name: '중점경관관리구역', rel: '포함' }] })), 'hostel');
  assert.ok(!v.blockers.some((x) => x.cat === '용도지구'));
});

test('overlay: 고도지구(높이만 제한)·접함 표기는 판정에 영향 없음, 주택 민박 업종에는 적용하지 않음', () => {
  assert.equal(by(judgePermits(seoulCom({ landuses: [{ name: '고도지구', rel: '포함' }] })), 'hostel').verdict, 'ok');
  assert.equal(by(judgePermits(seoulCom({ landuses: [{ name: '지구단위계획구역', rel: '접함' }] })), 'hostel').verdict, 'ok');
  const house = judgePermits({ zones: ['제2종일반주거지역'], landuses: [{ name: '자연경관지구', rel: '포함' }], schoolDistM: 1000, isEupMyeon: false,
    region: { sido: '서울특별시', sgg: '종로구' }, bldg: houseBldg });
  assert.equal(by(house, 'urbanstay').verdict, 'ok');
});

test('overlay: 용도지역상 불가인 곳은 그대로 불가 — 지구단위계획구역은 참고 문구만', () => {
  const v = by(judgePermits({ zones: ['제2종일반주거지역'], landuses: [{ name: '지구단위계획구역', rel: '포함' }], schoolDistM: 1000, bldg: officeBldg }), 'motel');
  assert.equal(v.verdict, 'no');
  assert.ok(v.reasons.some((t) => t.includes('지구단위계획')));
});

test('토지이용계획 조회 실패(null)면 공식 표기 없음으로 단정하지 않고 조건부(정보 부족)', () => {
  const v = by(judgePermits(seoulCom({ landuses: null })), 'hostel');
  assert.equal(v.verdict, 'cond');
  assert.ok(v.blockers.some((b) => b.cat === '정보 부족' && b.text.includes('토지이용계획')));
  assert.ok(!v.reasons.some((t) => t.includes('공식 표기 없음')));
});

test('교육환경: 거리 근사에는 대학이 없다는 점을 밝히고, 관광숙박은 시행령 제22조 제외 대상을 안내', () => {
  const far = by(judgePermits(seoulCom()), 'hostel');
  assert.ok(far.reasons.some((t) => t.includes('대학') && t.includes('공식 표기')));
  const rel = by(judgePermits(seoulCom({ landuses: [{ name: '상대보호구역', rel: '포함' }] })), 'hostel');
  assert.ok(rel.blockers.some((b) => b.text.includes('교육환경법 시행령 제22조') && b.text.includes('가족호텔')));
  const motel = by(judgePermits(seoulCom({ landuses: [{ name: '상대보호구역', rel: '포함' }] })), 'motel');
  assert.ok(!motel.blockers.some((b) => b.text.includes('가족호텔')));
});

test('checks: 숙박업 신고에 소방 완비증명서를 법정 서류처럼 쓰지 않는다(공중위생관리법 시행규칙 제3조)', () => {
  const v = by(judgePermits(base), 'motel');
  assert.ok(!v.checks.some((c) => c.includes('완비증명서 — 숙박업 신고 필수')));
  assert.ok(v.checks.some((c) => c.includes('소방시설') && c.includes('소방서')));
});

test('checks·근거: 도시민박 등록기준은 별표1 제4호바목, 농어촌민박 규모·안전시설은 시행규칙 별표3', () => {
  const u = by(judgePermits({ ...base, zones: ['제2종일반주거지역'], bldg: houseBldg }), 'urbanstay');
  assert.ok(u.checks.some((c) => c.includes('관광진흥법 시행령 별표1 제4호바목')));
  const big = by(judgePermits({ ...base, zones: ['제2종일반주거지역'], bldg: { ...houseBldg, totArea: 240 } }), 'urbanstay');
  assert.ok(big.blockers.some((b) => b.text.includes('별표1 제4호바목')));
  const r = by(judgePermits({ ...base, bldg: houseBldg, isEupMyeon: true }), 'ruralstay');
  assert.ok(r.checks.some((c) => c.includes('휴대용 비상조명등') && c.includes('일산화탄소 경보기') && c.includes('농어촌정비법 시행규칙 별표3')));
  const rbig = by(judgePermits({ ...base, bldg: { ...houseBldg, totArea: 240 }, isEupMyeon: true }), 'ruralstay');
  assert.ok(rbig.blockers.some((b) => b.text.includes('농어촌정비법 시행규칙 별표3')));
});

test('ruralStatus: 어촌(수산업·어촌 발전 기본법 제3조제6호) — 동 지역 주거지역도 같은 동에 농어촌민박이 영업 중이면 확인 대상', async () => {
  const { ruralStatus } = await import('../web/js/permit.mjs');
  const rs = (region, zones, ruralNear, landuses = []) => ruralStatus({ region, zones, landuses, isEupMyeon: false, ruralNear });
  const dh = { sido: '강원특별자치도', sgg: '동해시' };
  const hit = rs(dh, ['제1종일반주거지역'], { dong: 5, dongName: '묵호진동', asOf: '2026-12-03' });
  assert.equal(hit.s, 'maybe');
  assert.ok(hit.why.includes('어촌') && hit.why.includes('5곳') && hit.why.includes('묵호진동'));
  const none = rs({ sido: '강원특별자치도', sgg: '원주시' }, ['제2종일반주거지역'], { dong: 0, dongName: '단계동', asOf: '2026-12-03' });
  assert.equal(none.s, 'not');
  assert.ok(none.why.includes('농어촌민박이 없'));
  // 상업·공업지역은 어촌 정의에서도 제외
  assert.equal(rs(dh, ['일반상업지역'], { dong: 3, dongName: '천곡동' }).s, 'not');
  // 광역시 자치구 자연녹지: 고시 2호는 아니지만 어촌일 수 있음
  assert.equal(rs({ sido: '부산광역시', sgg: '해운대구' }, ['자연녹지지역'], { dong: 4, dongName: '송정동' }).s, 'maybe');
  assert.equal(rs({ sido: '부산광역시', sgg: '해운대구' }, ['자연녹지지역'], { dong: 0, dongName: '반여동' }).s, 'not');
  // 주변 자료가 없으면(구버전 데이터) 종전 판정을 유지하되 어촌 확인 문구를 붙인다
  const old = rs({ sido: '충청남도', sgg: '천안시 서북구' }, ['제2종일반주거지역'], undefined);
  assert.equal(old.s, 'not');
  assert.ok(old.why.includes('어촌'));
});

test('judgePermits: 어촌 가능 동(농어촌민박 영업 사례 있음)의 단독주택 — 농어촌민박·도시민박 모두 조건부', () => {
  const r = judgePermits({ zones: ['제1종일반주거지역'], landuses: [], schoolDistM: 1000, isEupMyeon: false,
    region: { sido: '강원특별자치도', sgg: '동해시' }, ruralNear: { dong: 5, dongName: '묵호진동', asOf: '2026-12-03' }, bldg: houseBldg });
  assert.equal(by(r, 'ruralstay').verdict, 'cond');
  assert.equal(by(r, 'urbanstay').verdict, 'cond');
});

test('linkLaws: 시행규칙·추가 법령(건축법·수산업·어촌 발전 기본법)도 원문 링크', async () => {
  const { linkLaws } = await import('../web/js/permit.mjs');
  const h = decodeURI(linkLaws('농어촌정비법 시행규칙 별표3 · 공중위생관리법 시행규칙 제3조 · 수산업·어촌 발전 기본법 제3조제6호 · 교육환경법 시행령 제22조 · 건축법 제11조 · 국토계획법 시행령 제94조'));
  assert.equal((h.match(/<a /g) || []).length, 6, h);
  assert.ok(h.includes('/법령별표서식/(농어촌정비법시행규칙,별표3)'));
  assert.ok(h.includes('/법령/공중위생관리법시행규칙/제3조'));
  assert.ok(h.includes('/법령/수산업ㆍ어촌발전기본법/제3조'));
  assert.ok(h.includes('/법령/교육환경보호에관한법률시행령/제22조'));
  assert.ok(h.includes('/법령/건축법/제11조'));
  assert.ok(h.includes('/법령/국토의계획및이용에관한법률시행령/제94조'));
});

// ── 법령·조례 자동 감시 결과 반영 ──
test('judgePermits: 조례가 개정돼 표와 달라졌으면(자동 감시 changed) 거리가 충분해도 가능으로 올리지 않고, 가까워도 불가로 단정하지 않는다', async () => {
  const { judgePermits: jp } = await import('../web/js/permit.mjs');
  const watch = { ordinances: { '서울특별시 도시계획 조례': { status: 'changed', cur: { ver: '제10999호', date: '2027.3.1' }, upcoming: [] } } };
  const far = by(jp(comInput(250)), 'motel');
  assert.equal(far.verdict, 'ok'); // 감시 자료가 없으면 종전대로
  const farW = by(jp(comInput(250, { lawWatch: watch })), 'motel');
  assert.equal(farW.verdict, 'cond');
  const txt = farW.blockers.map((b) => b.text).join(' ');
  assert.match(txt, /2027.3.1/);
  assert.match(txt, /제10999호/);
  assert.match(txt, /개정 전 기준/);
  const nearW = by(jp(comInput(10, { lawWatch: watch })), 'motel');
  assert.equal(nearW.verdict, 'cond'); // 개정으로 거리가 줄었을 수 있어 불가로 단정하지 않음
  // 변동 없음(same)이면 그대로
  const same = { ordinances: { '서울특별시 도시계획 조례': { status: 'same', cur: { ver: '제10139호', date: '2026.7.13' }, upcoming: [] } } };
  assert.equal(by(jp(comInput(250, { lawWatch: same })), 'motel').verdict, 'ok');
});

test('judgePermits: 조례로 숙박을 금지한 지역(서울 유통상업)도 조례가 개정됐으면 불가 대신 조건부로 낮춰 원문 확인을 안내', async () => {
  const { judgePermits: jp } = await import('../web/js/permit.mjs');
  // 숙박시설이 아닌 건물(용도변경이 필요한 경우) — 기존 숙박시설이면 영업 승계 가능성 때문에 원래도 조건부
  const input = comInput(250, { zones: ['유통상업지역'], bldg: { mainUse: '업무시설', totArea: 900, violation: false, isCollective: false } });
  assert.equal(by(jp(input), 'motel').verdict, 'no');
  const watch = { ordinances: { '서울특별시 도시계획 조례': { status: 'changed', cur: { ver: '제10999호', date: '2027.3.1' }, upcoming: [] } } };
  const w = by(jp({ ...input, lawWatch: watch }), 'motel');
  assert.equal(w.verdict, 'cond');
  assert.match(w.blockers.map((b) => b.text).join(' '), /개정 전 기준/);
});

test('lawWatchNote: 자동 대조 결과를 한 줄로 — 변동 없음·개정됨·시행 예정·대조 멈춤을 구분', async () => {
  const { lawWatchNote } = await import('../web/js/permit.mjs');
  const now = new Date('2026-12-04T09:00:00+09:00');
  const ok = lawWatchNote({ generated: '2026-12-03T18:58:00.000Z', verifiedAt: '2026-12-03', summary: { total: 45, changed: [], upcoming: ['천안시 도시계획 조례 2027.2.1 시행 예정(제2990호)'], upcomingChanged: ['농어촌정비법 2027.10.28 제86조'], unknown: 0, ok: true } }, now);
  assert.equal(ok.level, 'ok');
  assert.match(ok.text, /45건 모두/);
  assert.match(ok.text, /2026-12-03/);
  assert.match(ok.text, /농어촌정비법 2027.10.28 제86조/);
  const ch = lawWatchNote({ generated: '2026-12-03T18:58:00.000Z', verifiedAt: '2026-12-03', summary: { total: 45, changed: ['B시 도시계획 조례(제2호, 2027.1.1 시행)'], upcoming: [], upcomingChanged: [], unknown: 0, ok: false } }, now);
  assert.equal(ch.level, 'warn');
  assert.match(ch.text, /B시 도시계획 조례/);
  assert.match(ch.text, /개정 전 기준/);
  const stale = lawWatchNote({ generated: '2026-11-20T18:58:00.000Z', verifiedAt: '2026-12-03', summary: { total: 45, changed: [], upcoming: [], upcomingChanged: [], unknown: 0, ok: true } }, now);
  assert.equal(stale.level, 'warn');
  assert.match(stale.text, /멈춤/);
  const unk = lawWatchNote({ generated: '2026-12-03T18:58:00.000Z', verifiedAt: '2026-12-03', lastOk: '2026-12-02T18:58:00.000Z', summary: { total: 45, changed: [], upcoming: [], upcomingChanged: [], unknown: 45, ok: false } }, now);
  assert.equal(unk.level, 'warn');
  assert.match(unk.text, /대조하지 못/);
  assert.equal(lawWatchNote(null, now).level, 'none');
});

test('judgePermits: 조례에 거리 규정이 없는 지역(경주 근린상업)도 조례가 개정됐으면 그 사실을 알린다', async () => {
  const { judgePermits: jp } = await import('../web/js/permit.mjs');
  const input = { zones: ['근린상업지역'], landuses: [], schoolDistM: 1000, bldg: comBldg, region: { sido: '경상북도', sgg: '경주시' }, resDist: null };
  const plain = by(jp(input), 'motel');
  assert.equal(plain.verdict, 'cond');
  assert.ok(!plain.reasons.join(' ').includes('개정 전 기준'));
  const watch = { ordinances: { '경주시 도시계획 조례': { status: 'changed', cur: { ver: '제2000호', date: '2027.1.1' }, upcoming: [] } } };
  const w = by(jp({ ...input, lawWatch: watch }), 'motel');
  assert.equal(w.verdict, 'cond');
  assert.ok(w.reasons.join(' ').includes('개정 전 기준') && w.reasons.join(' ').includes('제2000호'));
});
