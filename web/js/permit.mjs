// 숙박업종 인허가 가능성 판정 (참고용 — 최종 확인은 지자체)
// 근거: 국토계획법 시행령 별표(용도지역별 건축제한), 교육환경법 제9조 제27호,
// 관광진흥법 시행령(외국인관광 도시민박업), 농어촌정비법(농어촌민박), 공중위생관리법 제3조의2(영업 승계).

// 용도지역 → 숙박시설 종류별 신축(용도변경 포함) 가부.
// general=일반숙박(모텔·여관), living=생활숙박, tourist=관광숙박(호텔·호스텔 — 건축법 시행령 별표1 제15호 다목)
// cond = 조례 위임·이격거리 조건 등으로 지자체 확인 필요. 확신이 없는 행은 단정(ok/no) 대신 cond.
export const ZONE_RULES = [
  { re: /중심상업|일반상업/, general: 'cond', living: 'cond', tourist: 'ok',
    src: '시행령 별표8·9 — 일반·생활숙박은 주거지역에서 조례로 정한 거리 밖 등 조건부', note: '주거지역 이격거리(조례)' },
  { re: /근린상업/, general: 'cond', living: 'cond', tourist: 'cond', src: '시행령 별표10 — 숙박시설 조례·이격 조건', note: '조례·이격 조건' },
  { re: /유통상업/, general: 'cond', living: 'cond', tourist: 'ok',
    src: '시행령 별표11 — 일반·생활숙박은 주거지역과 차단되거나 조례로 정한 거리 밖일 때만 허용', note: '주거지역 이격거리(조례)' },
  { re: /준주거/, general: 'no', living: 'cond', tourist: 'no',
    src: '시행령 별표7 제1호다목 — 숙박시설 불가, 생활숙박만 주택 밀집지역과 차단·조례 거리 밖 예외', note: '생활숙박만 이격 조건 예외' },
  { re: /계획관리/, general: 'cond', living: 'cond', tourist: 'cond', src: '시행령 별표20 — 숙박시설 조례 허용(면적·층수 제한)', note: '조례(면적·층수 제한)' },
  { re: /자연녹지/, general: 'no', living: 'no', tourist: 'cond', src: '시행령 별표17 — 관광지·관광단지 안 관광숙박만 조례 허용', note: '관광지·관광단지 내 조례' },
  { re: /전용주거|일반주거|준공업|전용공업|일반공업|생산녹지|보전녹지|농림|자연환경보전|보전관리|생산관리/, general: 'no', living: 'no', tourist: 'no',
    src: '시행령 별표2~6·12~16·18·19·21·22 — 숙박시설 건축 불가', note: '' },
];
const NO_RULE = { general: 'no', living: 'no', tourist: 'no', src: '', note: '' };

/** 용도지역명 → {general, living, tourist} */
export function zoneRule(zone) {
  const r = ZONE_RULES.find((x) => x.re.test(zone)) || NO_RULE;
  return { general: r.general, living: r.living, tourist: r.tourist };
}
const ruleMeta = (zone) => ZONE_RULES.find((x) => x.re.test(zone)) || NO_RULE;

// 도시민박은 '도시지역'(주거·상업·공업·녹지) 요건 — 관리·농림·자연환경보전은 비도시
const NON_URBAN = /관리지역|농림지역|자연환경보전지역/;
const HOUSE_RE = /단독주택|공동주택|아파트|연립|다세대|다가구|주택/;
const DETACHED_RE = /단독주택|다가구/; // 건축법상 다가구주택은 단독주택의 일종
const GREEN_RE = /녹지지역/;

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
function zoneVerdict(zones, kind) {
  if (!zones?.length) return { v: 'unknown', reasons: ['용도지역을 확인하지 못했습니다 — 토지이음에서 확인하세요.'] };
  const per = zones.map((z) => ({ z, v: zoneRule(z)[kind], meta: ruleMeta(z) }));
  const distinct = new Set(per.map((p) => p.v));
  const reasons = per.map((p) =>
    `${p.z}: 신축·용도변경 ${VLABEL[p.v]}${p.meta.note ? ` — ${p.meta.note}` : ''}${p.meta.src ? ` (${p.meta.src.split(' — ')[0]})` : ''}`);
  if (distinct.size > 1) {
    reasons.push('필지가 복수 용도지역에 걸쳐 있습니다 — 과반 면적이 속한 지역 기준이 적용될 수 있어 지자체 확인이 필요합니다(국토계획법 제84조).');
    return { v: 'cond', reasons };
  }
  return { v: per[0].v, reasons };
}

// 업종별 '직접 확인할 항목' — 공공데이터로 자동 판정할 수 없는 영업신고·등록 요건
const COMMON_LODGING_CHECKS = [
  '소방시설 완비증명서 — 숙박업 신고 필수(관할 소방서)',
  '정화조(개인하수처리시설) 용량이 숙박 용도 기준을 충족하는지(지자체 환경부서)',
  '주차장 설치 기준 — 지자체 건축·주차장 조례',
];
const BIZ_CHECKS = {
  motel: [...COMMON_LODGING_CHECKS, '객실·욕실 등 공중위생관리법 시설기준'],
  living: [...COMMON_LODGING_CHECKS, '취사시설 허용 범위·분양형 여부(주거 사용 금지 규제)', '최신 생활숙박시설 규제(용도변경·이행강제금) 지자체 확인'],
  hostel: [...COMMON_LODGING_CHECKS, '호스텔업 등록기준 — 객실별 또는 공용 욕실·샤워시설', '외국어 안내 서비스 체계(관광진흥법 시행령 별표1)', '관광숙박업 사업계획 승인 필요 여부(지자체 관광과)'],
  urbanstay: [
    '실거주 요건 — 사업자가 해당 주택에 거주(전입신고)',
    '개인 명의 신청(법인 불가)',
    '외국어 안내 서비스, 소화기 1개 이상·객실별 단독경보형 감지기',
    '내국인 숙박 불가(외국인 관광객 대상)',
  ],
  ruralstay: [
    '실거주 요건 — 농어촌 지역 주민이 거주하는 단독주택',
    '소화기·단독경보형 감지기 설치',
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
  const zv = zoneVerdict(zones, kind);
  const isLodging = bldg.mainUse.includes('숙박');
  const zoneText = zv.reasons.join(' / ');

  if (zv.v === 'unknown') acc.block('정보 부족', 'unknown', zoneText);
  else if (zv.v === 'no' && isLodging) {
    // 용도지역 제한은 신축·용도변경 규제 — 적법한 기존 숙박시설은 영업 승계·신고 경로가 있음
    acc.note(zoneText);
    acc.block('용도지역', 'cond', `${zones.join('·')}은(는) 숙박시설 신축·용도변경이 불가한 지역 — 적법한 기존 숙박시설의 영업 승계(공중위생관리법 제3조의2)·신고만 가능성이 있습니다. 기존 영업신고 이력과 위반 여부를 확인하세요.`);
  } else if (zv.v === 'no' || zv.v === 'cond') acc.block('용도지역', zv.v, zoneText);
  else acc.note(zoneText);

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
  if (prot.level === 'abs') {
    acc.block('교육환경보호구역', 'no', prot.official
      ? '절대보호구역(브이월드 토지이용계획 공식 표기) — 숙박업 불가(교육환경법 제9조). 기존 영업 승계 허용 여부는 교육청 확인.'
      : `${what} 50m 이내로 추정(직선거리 근사) — 절대보호구역이면 숙박업 불가(교육환경법 제9조). ${who}${SRC}`);
  } else if (prot.level === 'rel') {
    acc.block('교육환경보호구역', 'cond', prot.official
      ? '상대보호구역(브이월드 토지이용계획 공식 표기) — 교육청 심의 통과 시에만 가능.'
      : `${what} 200m 이내로 추정(직선거리 근사) — 상대보호구역이면 교육청 심의 대상. ${who}${SRC}`);
  } else if (prot.level === 'near') {
    acc.block('교육환경보호구역', 'cond', `${what} 200~300m(직선거리 근사) — 부지 경계 기준으로는 상대보호구역일 수 있습니다. 토지이음에서 확인하세요. ${who}${SRC}`);
  } else if (prot.level === 'unknown') {
    acc.block('정보 부족', 'unknown', '교육환경보호구역 여부를 확인하지 못했습니다 — 토지이음에서 확인하세요.');
  } else {
    acc.note(`교육환경보호구역 공식 표기 없음(브이월드 토지이용계획), ${kinderOn ? '초중고·유치원' : '초중고'} 300m 밖(직선거리 근사). ${who}${SRC}`);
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
      if (!HOUSE_RE.test(use)) acc.block('건물 용도', 'no', `'${use}'는 도시민박 대상 주택(단독·다가구·아파트·연립·다세대)이 아닙니다.`);
      else if (area == null) acc.block('정보 부족', 'unknown', '판정에 필요한 면적을 확인하지 못했습니다.');
      else if (area >= 230) acc.block('면적', 'no', `연면적 ${area}㎡ — 230㎡ 미만 요건을 초과합니다.`);
      else if (!zones?.length) acc.block('정보 부족', 'cond', `주택(${use}) ${area}㎡ — 면적·주택 요건 충족. 도시지역 여부는 확인하지 못했습니다.`);
      else if (zones.some((z) => NON_URBAN.test(z))) acc.block('지역 요건', 'no', '비도시지역(관리·농림·자연환경보전) — 도시민박은 도시지역 전용입니다.');
      else acc.note(`주택(${use}) ${area}㎡ — 면적·주택 요건 충족.`);
    } else {
      // ruralstay — 농어촌: 읍·면 전역 + 동 지역 중 녹지지역(농업농촌식품산업기본법 제3조)
      const inGreen = zones?.some((z) => GREEN_RE.test(z));
      if (isEupMyeon == null && !inGreen) acc.block('정보 부족', 'unknown', '읍·면 여부를 확인하지 못했습니다.');
      else if (!isEupMyeon && !inGreen) acc.block('지역 요건', 'no', '농어촌(읍·면 또는 동 지역 녹지지역)이 아닙니다 — 농어촌민박은 농어촌에서만 가능합니다.');
      else if (!DETACHED_RE.test(bldg.mainUse)) acc.block('건물 용도', 'no', `'${bldg.mainUse}' — 농어촌민박은 단독주택(다가구 포함)만 가능합니다.`);
      else if (bldg.totArea >= 230) acc.block('면적', 'no', `연면적 ${bldg.totArea}㎡ — 230㎡ 미만 요건 초과.`);
      else acc.block('세부 요건', 'cond', `${isEupMyeon ? '읍·면' : '동 지역 녹지지역'} 단독주택 230㎡ 미만 — 실거주 등 세부요건은 지자체 확인 필요(농어촌정비법).`);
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
