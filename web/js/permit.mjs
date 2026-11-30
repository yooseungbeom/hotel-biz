// 숙박업종 인허가 가능성 판정 (참고용 — 최종 확인은 지자체)
// 근거: 국토계획법 시행령 별표(용도지역별 건축제한), 교육환경법 제9조 제27호,
// 관광진흥법 시행령(외국인관광 도시민박업), 농어촌정비법(농어촌민박).

// 용도지역명 → 숙박시설(모텔·호텔·호스텔) 건축 가/부. 출처: 국토계획법 시행령 별표 7~22
// cond = 지자체 도시계획조례 위임(근린상업·준주거는 조례, 계획관리는 별표20 네거티브+조례)
export const ZONE_RULES = [
  { re: /중심상업|일반상업|유통상업/, lodging: 'ok', urban: true },
  { re: /근린상업|준주거|계획관리/, lodging: 'cond', urban: true },
  { re: /전용주거|일반주거|준공업|전용공업|일반공업|생산녹지|보전녹지|자연녹지|농림|자연환경보전|보전관리|생산관리/, lodging: 'no', urban: true },
];
// 도시민박은 '도시지역'(주거·상업·공업·녹지) 요건 — 관리·농림·자연환경보전은 비도시
const NON_URBAN = /관리지역|농림지역|자연환경보전지역/;

const RANK = { no: 0, unknown: 1, cond: 2, ok: 3 };
const minV = (...vs) => vs.reduce((a, b) => (RANK[a] <= RANK[b] ? a : b));

export function protectionVerdict(landuses, schoolDistM) {
  const names = (landuses || []).map((l) => l.name || '');
  if (names.some((n) => n.includes('절대보호구역'))) return { level: 'abs', official: true };
  if (names.some((n) => n.includes('상대보호구역'))) return { level: 'rel', official: true };
  if (schoolDistM == null) return { level: 'unknown', official: false };
  if (schoolDistM <= 50) return { level: 'abs', official: false };
  if (schoolDistM <= 200) return { level: 'rel', official: false };
  return { level: 'none', official: false };
}

function zoneVerdictLodging(zones) {
  if (!zones?.length) return { v: 'unknown', reason: '용도지역을 확인하지 못했습니다.' };
  let best = 'no';
  let name = zones[0];
  for (const z of zones) {
    const rule = ZONE_RULES.find((r) => r.re.test(z));
    const v = rule ? rule.lodging : 'no';
    if (RANK[v] > RANK[best]) { best = v; name = z; }
  }
  const msg = {
    ok: `${name}: 숙박시설 건축 가능 지역입니다.`,
    cond: `${name}: 숙박시설은 지자체 도시계획조례 확인이 필요합니다(국토계획법 시행령 별표).`,
    no: `${name}: 숙박시설 건축이 제한되는 용도지역입니다.`,
  }[best];
  return { v: best, reason: msg };
}

const HOUSE_RE = /단독주택|공동주택|아파트|연립|다세대|다가구|주택/;

function lodgingJudge(input, prot) {
  const { zones, bldg } = input;
  const reasons = [];
  const zv = zoneVerdictLodging(zones);
  reasons.push(zv.reason);
  let v = zv.v;

  if (bldg.mainUse.includes('숙박')) reasons.push(`건물 주용도 '${bldg.mainUse}' — 숙박시설 용도입니다.`);
  else { v = minV(v, 'cond'); reasons.push(`건물 주용도 '${bldg.mainUse}' — 숙박시설로 용도변경이 전제됩니다.`); }

  if (prot.level === 'abs') {
    v = minV(v, 'no');
    reasons.push(prot.official
      ? '절대보호구역(토지이용계획 공식 표기) — 숙박업 불가(교육환경법 제9조).'
      : '학교 출입문 50m 이내로 추정(직선거리 근사) — 절대보호구역이면 숙박업 불가.');
  } else if (prot.level === 'rel') {
    v = minV(v, 'cond');
    reasons.push(prot.official
      ? '상대보호구역(토지이용계획 공식 표기) — 교육청 심의 통과 시에만 가능.'
      : '학교 경계 200m 이내로 추정(직선거리 근사) — 상대보호구역이면 교육청 심의 대상.');
  } else if (prot.level === 'unknown') {
    reasons.push('교육환경보호구역 여부를 확인하지 못했습니다 — 토지이음에서 확인하세요.');
  }
  return { v, reasons };
}

export function judgePermits(input) {
  const { zones, landuses, schoolDistM, bldg, unitArea, isEupMyeon } = input;
  const prot = protectionVerdict(landuses, schoolDistM);
  const metas = [
    { biz: 'motel', label: '모텔·호텔(일반숙박업)' },
    { biz: 'living', label: '생활숙박업' },
    { biz: 'hostel', label: '호스텔업' },
    { biz: 'urbanstay', label: '도시민박(외국인관광)' },
    { biz: 'ruralstay', label: '농어촌민박' },
  ];

  return metas.map(({ biz, label }) => {
    if (!bldg) return { biz, label, verdict: 'unknown', reasons: ['건축물대장을 조회하지 못했습니다 — 건물 정보를 직접 입력해 주세요.'] };

    let v;
    const reasons = [];

    if (biz === 'motel' || biz === 'living' || biz === 'hostel') {
      const r = lodgingJudge(input, prot);
      v = r.v;
      reasons.push(...r.reasons);
      if (biz === 'living') {
        v = minV(v, 'cond');
        reasons.push('생활숙박업 신규 인허가는 규제 변동이 잦습니다 — 반드시 지자체·최신 규제를 확인하세요.');
      }
      if (biz === 'hostel') reasons.push('호스텔업 등록기준(욕실·외국인 안내체계 등)은 체크리스트로 확인하세요(관광진흥법).');
    } else if (biz === 'urbanstay') {
      const area = bldg.isCollective ? unitArea : bldg.totArea;
      if (!HOUSE_RE.test(bldg.mainUse)) { v = 'no'; reasons.push(`'${bldg.mainUse}'는 도시민박 대상 주택(단독·다가구·아파트·연립·다세대)이 아닙니다.`); }
      else if (area == null) { v = 'unknown'; reasons.push('판정에 필요한 전유면적을 확인하지 못했습니다.'); }
      else if (area >= 230) { v = 'no'; reasons.push(`연면적 ${area}㎡ — 230㎡ 미만 요건을 초과합니다(공동주택은 세대 전유면적 기준).`); }
      else if (zones?.some((z) => NON_URBAN.test(z))) { v = 'no'; reasons.push('비도시지역(관리·농림·자연환경보전) — 도시민박은 도시지역 전용입니다.'); }
      else { v = 'ok'; reasons.push(`주택(${bldg.mainUse}) ${area}㎡ — 면적·주택 요건 충족.`); }
      if (v === 'ok') reasons.push('실거주(전입신고)·개인 명의·공동주택 주민동의 요건은 체크리스트로 확인하세요.');
    } else {
      // ruralstay
      if (!isEupMyeon) { v = 'no'; reasons.push('읍·면 지역이 아닙니다 — 농어촌민박은 농어촌(읍·면) 전용입니다.'); }
      else if (!bldg.mainUse.includes('단독주택')) { v = 'no'; reasons.push(`'${bldg.mainUse}' — 농어촌민박은 단독주택만 가능합니다.`); }
      else if (bldg.totArea >= 230) { v = 'no'; reasons.push(`연면적 ${bldg.totArea}㎡ — 230㎡ 미만 요건 초과.`); }
      else { v = 'cond'; reasons.push('읍·면 단독주택 230㎡ 미만 — 실거주 등 세부요건은 지자체 확인 필요(농어촌정비법).'); }
    }

    if (bldg.violation) {
      v = minV(v, 'cond');
      reasons.push('위반건축물 표기 — 해소 전에는 영업신고가 제한될 수 있습니다.');
    }
    return { biz, label, verdict: v, reasons };
  });
}
