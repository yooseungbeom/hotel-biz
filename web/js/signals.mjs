// 상권 신호등 — 공급(인허가)·수요(방문자) 지표를 모아 종합 판정
// 폐업률·생존율·외지인 비중·공급 급증은 '전국 시군구 분포 대비 순위'로 판정한다(dist 인자).
// 고정 임계값은 분포가 넘어오지 않을 때의 대체값 — 2026-12-02 데이터의 전국 시군구 30·70% 분위로 맞춤.
export const TH = {
  closure: { good: 0.10, bad: 0.155 }, // 최근 5년 폐업률 (분포 없을 때만)
  survival: { good: 0.915, bad: 0.855, minN: 20 }, // 개업 후 5년 생존율 (표본 minN 미만이면 판정 보류)
  supply: { boom: 0.15 }, // 최근 3년 순증(신규-폐업)/영업 수 (분포 없을 때만). 축소는 실제 순감소(<0)
  demandYoY: { good: 0.03 }, // 방문자 전년 대비 — 0% 미만(실제 감소)이면 위험
  outRatio: { good: 0.49, bad: 0.385 }, // 외지인+외국인 비중 (분포 없을 때만)
  frgn: { good: 0.02, bad: 0.004 }, // 외국인 방문 비중 고정 기준 (2026-12-03 자료: 전국 시군구 256곳 중앙값 0.66%, 2% 초과 15%·0.4% 미만 19% — 화면의 '현재 데이터 기준값'에 그날 비율을 표시)
  saturation: { good: 0.7, bad: 0.3 }, // 객실당 방문자의 전국 백분위 (높을수록 객실 대비 방문자가 많음)
};
// 분포 순위 판정 구간: 상위 30% 좋음 / 하위 30% 위험(포화도와 동일), 공급 급증은 상위 15%
export const BAND = { good: 0.7, bad: 0.3, boom: 0.85 };

const SCORE = { good: 2, warn: 1, bad: 0 };
const LEVEL_LABEL = { good: '좋음', warn: '주의', bad: '위험' };
/** 신호 오른쪽 알약 문구 — 판정이 없을 때는 그 이유(시군구를 골라야 함·보류·비교 불가·순위만·판정 안 함·자료 없음)를 구분해 쓴다 */
export function pillLabel(sig) {
  if (sig?.level) return LEVEL_LABEL[sig.level];
  const d = sig?.desc || '';
  if (/선택하면 표시/.test(d)) return '시군구 선택';
  if (/보류/.test(d)) return '판정 보류';
  if (/비교 불가/.test(d)) return '비교 불가';
  if (/판정에는 넣지 않/.test(d)) return '순위만';
  if (/판정하지 않/.test(d)) return '판정 안 함';
  return '자료 없음';
}
const pct = (v, d = 1) => `${(v * 100).toFixed(d)}%`;
const spct = (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;

/** dist 안에서 v의 위치 0~1 (v보다 작은 비율 + 동률의 절반). 계산 불가면 null */
export function rankOf(dist, v) {
  if (v == null || !dist?.length) return null;
  let lt = 0, eq = 0;
  for (const x of dist) { if (x < v) lt++; else if (x === v) eq++; }
  return (lt + eq / 2) / dist.length;
}

/** 선형 보간 분위수 */
export function quantile(dist, p) {
  const s = (dist || []).filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo);
}

export const SMALL_DIST = 30; // 비교 대상이 이보다 적으면(시·도 16곳 등) '상위 N%' 대신 등수로 말한다
/**
 * 좋음 쪽 위치 g(0~1) → '○○ 순 상위 N%' 문구 + 중앙값.
 * opt.unit: 비교 단위 이름(기본 시군구), opt.rank: 좋은 쪽에서 센 등수(곳 수가 적을 때 % 대신 표시)
 */
function rankText(g, better, worse, dist, fmt, opt = {}) {
  const unit = opt.unit || '시군구';
  const top = dist.length <= SMALL_DIST && opt.rank != null
    ? `${better} 순 ${opt.rank}위`
    : g >= 0.5 ? `${better} 순 상위 ${Math.max(1, Math.round((1 - g) * 100))}%` : `${worse} 순 상위 ${Math.max(1, Math.round(g * 100))}%`;
  return `전국 ${unit} ${dist.length}곳 중 ${top} (중앙값 ${fmt(quantile(dist, 0.5))})`;
}
const bandOf = (g) => (g >= BAND.good ? 'good' : g <= BAND.bad ? 'bad' : 'warn');
/** 화면용 분포 띠: pos=좋은 쪽 위치(0 나쁨 ~ 1 좋음), segs=판정 구간, left/right=양 끝의 뜻, unit=비교 단위 */
const STD_SEGS = (bad = BAND.bad, good = BAND.good) => [
  { from: 0, to: bad, lv: 'bad' }, { from: bad, to: good, lv: 'warn' }, { from: good, to: 1, lv: 'good' },
];
const band = (pos, n, left, right, segs = STD_SEGS(), unit = '시군구') => ({ pos, n, left, right, segs, unit });

/**
 * @param m {closureRate, survival, survN, netRatio, yoy, yoyNote, outRatio, frgnRatio, frgnYoy, sat} — 없는 값은 null
 * @param dist {closure, survival, supply, out} — 전국 시군구 값 배열(있으면 순위 판정)
 * @returns {signals: [{id,label,level,value,desc}], overall: 'good'|'warn'|'bad'|null, label, score}
 */
export function judge(m, dist = null) {
  const s = [];
  // more: 화면의 '계산 근거' 펼침에 들어갈 문장 — 판정 로직이 만든 것(extra)과 호출 쪽이 건수로 만든 것(m.more[id])을 잇는다
  const push = (id, label, level, value, desc, b, extra) => {
    const o = { id, label, level, value, desc };
    if (b) o.band = b;
    const more = [extra, m.more?.[id]].filter(Boolean).join(' · ');
    if (more) o.more = more;
    s.push(o);
  };

  if (m.closureRate == null) push('closure', '최근 5년 폐업률', null, null, '자료 없음');
  else if (dist?.closure?.length) {
    const g = 1 - rankOf(dist.closure, m.closureRate);
    push('closure', '최근 5년 폐업률', bandOf(g), pct(m.closureRate), rankText(g, '폐업률 낮은', '폐업률 높은', dist.closure, pct),
      band(g, dist.closure.length, '폐업률 높음', '폐업률 낮음'));
  } else {
    const lv = m.closureRate < TH.closure.good ? 'good' : m.closureRate > TH.closure.bad ? 'bad' : 'warn';
    push('closure', '최근 5년 폐업률', lv, pct(m.closureRate),
      lv === 'good' ? '폐업이 적은 편' : lv === 'bad' ? '폐업이 잦은 편' : '중간 수준');
  }

  if (m.survival == null || (m.survN ?? 0) < TH.survival.minN) {
    push('survival', '5년 생존율', null, m.survival == null ? null : pct(m.survival), '표본 부족으로 판정 보류');
  } else if (dist?.survival?.length) {
    const g = rankOf(dist.survival, m.survival);
    push('survival', '5년 생존율', bandOf(g), pct(m.survival), rankText(g, '생존율 높은', '생존율 낮은', dist.survival, pct),
      band(g, dist.survival.length, '생존율 낮음', '생존율 높음'));
  } else {
    const lv = m.survival > TH.survival.good ? 'good' : m.survival < TH.survival.bad ? 'bad' : 'warn';
    push('survival', '5년 생존율', lv, pct(m.survival),
      lv === 'good' ? '개업 후 오래 버티는 편' : lv === 'bad' ? '5년 안에 문 닫는 비율이 높은 편' : '중간 수준');
  }

  if (m.netRatio == null) push('supply', '공급 추세(3년)', null, null, '자료 없음');
  else {
    const r = dist?.supply?.length ? rankOf(dist.supply, m.netRatio) : null;
    const boom = r != null ? r >= BAND.boom : m.netRatio > TH.supply.boom;
    const where = dist?.supply?.length
      ? ` (전국 시군구 ${dist.supply.length}곳 중 순증 많은 순 상위 ${Math.max(1, Math.round((1 - r) * 100))}%, 중앙값 ${spct(quantile(dist.supply, 0.5))})` : '';
    // 띠: 순감소(<0) 구간과 급증(상위 15%) 구간은 주의, 그 사이는 안정
    let b;
    if (r != null) {
      const r0 = Math.min(dist.supply.filter((x) => x < 0).length / dist.supply.length, BAND.boom); // 실제 순감소 비율
      b = band(r, dist.supply.length, '순감소', '순증 많음', [
        ...(r0 > 0 ? [{ from: 0, to: r0, lv: 'warn' }] : []),
        { from: r0, to: BAND.boom, lv: 'good' }, { from: BAND.boom, to: 1, lv: 'warn' },
      ]);
    }
    if (boom) push('supply', '공급 추세(3년)', 'warn', spct(m.netRatio), `신규 공급 급증 — 경쟁 심화 주의${where}`, b);
    else if (m.netRatio < 0) push('supply', '공급 추세(3년)', 'warn', spct(m.netRatio), `업소 수 순감소 — 시장 축소 가능성${where}`, b);
    else push('supply', '공급 추세(3년)', 'good', spct(m.netRatio), `공급 안정${where}`, b);
  }

  if (m.yoy == null) push('demand', '방문자 증감(전년)', null, null, m.yoyNote || '방문자 자료 없음');
  else {
    const lv = m.yoy < 0 ? 'bad' : m.yoy > TH.demandYoY.good ? 'good' : 'warn';
    push('demand', '방문자 증감(전년)', lv, spct(m.yoy),
      lv === 'good' ? '방문 수요 증가세' : lv === 'bad' ? '방문 수요 감소' : '소폭 증가 — 정체에 가까움');
  }

  // 외지인·외국인 비중 — 방문자 통계의 '외지인'은 집계 단위(시군구·시·도)마다 뜻이 달라 같은 단위끼리만 견준다
  //  m.outNoJudge: 견줄 대상이 없을 때(전국) 수치만 보여 주는 이유 문구 / dist.outUnit: 비교 단위 이름 / m.outNote: 집계 기준 안내
  const outTail = m.outNote ? ` · ${m.outNote}` : '';
  if (m.outRatio == null) push('out', '외지인·외국인 비중', null, null, '방문자 자료 없음');
  else if (m.outNoJudge) push('out', '외지인·외국인 비중', null, pct(m.outRatio), m.outNoJudge);
  else if (m.outRankOnly && dist?.out?.length) {
    // 순위는 사실로 보여 주되 좋음·위험을 매기지 않는다(시·도: 넓을수록 '시·도 밖에서 온 사람' 비중이 구조적으로 낮아짐)
    const g = rankOf(dist.out, m.outRatio);
    const rank = dist.out.filter((x) => x > m.outRatio).length + 1;
    push('out', '외지인·외국인 비중', null, pct(m.outRatio),
      `${rankText(g, '외부 수요 비중 큰', '외부 수요 비중 작은', dist.out, pct, { unit: dist.outUnit || '시군구', rank })} — ${m.outRankOnly}${outTail}`);
  } else if (dist?.out?.length) {
    const g = rankOf(dist.out, m.outRatio);
    const unit = dist.outUnit || '시군구';
    const rank = dist.out.filter((x) => x > m.outRatio).length + 1; // 비중이 큰 쪽에서 센 등수
    push('out', '외지인·외국인 비중', bandOf(g), pct(m.outRatio),
      rankText(g, '외부 수요 비중 큰', '외부 수요 비중 작은', dist.out, pct, { unit, rank }) + outTail,
      band(g, dist.out.length, '현지인 위주', '외부 수요 큼', STD_SEGS(), unit));
  } else {
    const lv = m.outRatio > TH.outRatio.good ? 'good' : m.outRatio < TH.outRatio.bad ? 'bad' : 'warn';
    push('out', '외지인·외국인 비중', lv, pct(m.outRatio),
      (lv === 'good' ? '숙박으로 이어질 외부 수요가 큰 편' : lv === 'bad' ? '현지인 비중이 큰 편 — 숙박 수요 제한적' : '중간 수준') + outTail);
  }

  // 외국인 방문 비중: 글로벌 OTA(트립닷컴 등) 수요의 근거
  if (m.frgnRatio == null) push('frgn', '외국인 방문 비중', null, null, '방문자 자료 없음');
  else {
    const lv = m.frgnRatio > TH.frgn.good ? 'good' : m.frgnRatio < TH.frgn.bad ? 'bad' : 'warn';
    const yoyTxt = m.frgnYoy == null ? '' : ` · 전년 ${spct(m.frgnYoy)}`;
    push('frgn', '외국인 방문 비중', lv, pct(m.frgnRatio),
      (lv === 'good' ? '2% 초과 — 외국인 수요 뚜렷' : lv === 'bad' ? '0.4% 미만 — 외국인 방문이 드문 지역' : '보통 수준(0.4~2%)') + yoyTxt);
  }

  // ── 포화도: 객실 1실당 월 방문자(외지인+외국인)의 전국 시군구 백분위 ──
  // 2026-12-03 재검증: ① 방문자에 숙박 비중 지수를 곱하지 않는다(지수는 퍼센트가 아닌 상대 지수 — 아래 별도 신호로 순위만 본다)
  // ② 객실 수 미기재 업소가 있으면 하한~상한 범위로 판정 — 양 끝이 같은 구간일 때만 확정, 이웃 구간에 걸치면 보통, 전 구간에 걸치면 보류
  // ③ 방문자 자료가 12개월 미만(신설 행정구역)이면 전국 비교 보류
  const S = m.sat;
  const SAT = '포화도(객실당 방문자)';
  const nf = (x) => Math.round(x).toLocaleString('ko-KR');
  const satLv = (p) => (p >= TH.saturation.good ? 'good' : p <= TH.saturation.bad ? 'bad' : 'warn');
  const satWord = { good: '객실 대비 방문자 많음', warn: '보통', bad: '객실 과잉 주의' };
  const satSegs = STD_SEGS(TH.saturation.bad, TH.saturation.good);
  const dayNote = ' · 방문자는 하루 단위로 센 연인원이고 당일 방문도 들어 있어 숙박 비중 신호와 함께 봐야 합니다';
  const same = (x, y, f) => (f(x) === f(y) ? f(x) : `${f(x)}~${f(y)}`); // 양 끝이 같으면 한 번만 쓴다
  const cnt = (x) => Number(x).toLocaleString('ko-KR');
  if (!S) push('sat', SAT, null, null, '시군구 단위 자료 — 시군구를 선택하면 표시');
  else if (S.none) push('sat', SAT, null, null, '이 지역은 영업 중 숙소나 방문자 자료가 없어 계산할 수 없음');
  else if (S.demMonths) {
    const ref = S.rng ? `월 ${same(S.rng.vprLo, S.rng.vprHi, nf)}명/실(객실 수 미기재 ${cnt(S.rng.nUnk)}곳은 하한~상한 범위)` : `월 ${nf(S.vpr)}명/실`;
    push('sat', SAT, null, null,
      `신설 행정구역 — 방문자 자료가 ${S.demMonths}개월뿐이라 전국 비교 보류(12개월이 쌓이면 자동으로 판정). 참고: 그 ${S.demMonths}개월 평균으로는 ${ref}`);
  } else {
    // 전국 백분위는 구간(pLo~pHi)으로 받는다 — 내 지역과 비교 지역의 객실 수 미기재분을 추정하지 않고 하한~상한으로 넣은 결과.
    // (옛 형식 자료: 값 하나 pct, 또는 rng 안의 pctLo·pctHi도 읽는다)
    const rg = S.rng || null;
    const pLo = S.pctLo ?? rg?.pctLo ?? S.pct ?? null;
    const pHi = S.pctHi ?? rg?.pctHi ?? S.pct ?? null;
    if (pLo == null || pHi == null) {
      // 순위를 낼 수 없는 경우 — 이유를 밝힌다
      const covTxt = S.cov != null ? `객실 수를 신고한 업소는 ${Math.round(S.cov * 100)}%` : '';
      if (S.hold === 'unbounded') {
        push('sat', SAT, null, null, `객실 수 미기재 ${cnt(S.nUnk ?? 0)}곳 가운데 상한을 정할 근거가 없는 유형이 있어 판정 보류${covTxt ? ` — ${covTxt}` : ''}`);
      } else if (S.hold === 'small') {
        push('sat', SAT, null, null, `업소 5곳 미만이거나 객실 30실 미만인데 객실 수 미기재 업소가 있어 판정 보류${covTxt ? ` — ${covTxt}` : ''}`);
      } else push('sat', SAT, null, null, covTxt ? `${covTxt}뿐이라 판정 보류` : '비교할 자료가 모자라 판정 보류');
    } else {
      const lo = satLv(pLo);
      const hi = satLv(pHi);
      const one = pLo === pHi;
      const val = rg ? `월 ${same(rg.vprLo, rg.vprHi, nf)}명/실` : `월 ${nf(S.vpr)}명/실`;
      const rank = (p) => (p >= 0.5 ? `상위 ${Math.max(1, Math.round((1 - p) * 100))}%` : `하위 ${Math.max(1, Math.round(p * 100))}%`); // 맨 끝은 0%가 아니라 1%로
      // 첫 줄: 짧은 결론
      const where = one ? `객실 1실당 방문자 전국 ${rank(pLo)}` : `전국 백분위 ${Math.round(pLo * 100)}~${Math.round(pHi * 100)}%`;
      // 계산 근거: 실제 숫자와 방법(추정 없음, 상한은 가정)
      const formula = S.dem != null
        ? rg
          ? `계산: 월평균 외지인+외국인 방문자 ${cnt(S.dem)}명 ÷ 객실 ${cnt(rg.roomsLo)}~${cnt(rg.roomsHi)}실 = 월 ${same(rg.vprLo, rg.vprHi, nf)}명/실`
          : S.rooms != null ? `계산: 월평균 외지인+외국인 방문자 ${cnt(S.dem)}명 ÷ 신고 객실 ${cnt(S.rooms)}실 = 월 ${nf(S.vpr)}명/실` : ''
        : '';
      const mine = rg
        ? `객실 범위는 ${S.rooms != null ? `신고 객실 ${cnt(S.rooms)}실에 ` : ''}객실 수 미기재 ${cnt(rg.nUnk)}곳을 하한(영업 중이면 1실·법정 등록기준)~상한(법정 상한, 없으면 '같은 유형 신고 업소의 상위 5%보다 크지 않다'는 가정)으로 더한 값 — 객실 수를 추정해 채우지 않음`
        : '모든 영업 업소가 객실 수를 신고해 신고값 그대로 계산';
      const why = one ? '' : `백분위가 구간인 까닭: 이 지역과 비교 지역${S.n ? ` ${S.n}곳` : ''}의 객실 수 미기재분을 모두 하한~상한으로 넣었기 때문 — 미기재 객실이 그 범위 안에서 어떻게 되든 실제 순위는 이 구간 안`;
      const more = [formula, mine, why, dayNote.replace(/^ · /, '')].filter(Boolean).join(' · ');
      const bnd = one
        ? band(pLo, S.n ?? null, '객실 과잉', '방문자 많음', satSegs)
        : { ...band((pLo + pHi) / 2, S.n ?? null, '객실 과잉', '방문자 많음', satSegs), range: [pLo, pHi] };
      if (lo === hi) push('sat', SAT, lo, val, `${where} — ${satWord[lo]}`, bnd, more);
      else if (lo === 'warn' || hi === 'warn') push('sat', SAT, 'warn', val, `${where} — '${satWord[lo]}'과 '${satWord[hi]}'의 경계에 걸쳐 보통으로 표시`, bnd, more);
      else push('sat', SAT, null, null, `${where} — 범위가 판정 구간 전체에 걸쳐 판정 보류`, undefined, more);
    }
  }

  // ── 숙박 비중(상대 지수): 한국관광공사 관광수요지수 '숙박 비중' — 지역 간 상대 지수라 순위로만 판정 ──
  if (S?.stay == null || S.stayPct == null) {
    push('stay', '숙박 비중(상대 지수)', null, null, S && !S.none ? '숙박 비중 지수 자료 없음' : S ? '이 지역의 숙박 비중 지수 자료 없음' : '시군구 단위 자료 — 시군구를 선택하면 표시');
  } else {
    const p = S.stayPct;
    const lv = bandOf(p);
    const rank = p >= 0.5 ? `상위 ${Math.max(1, Math.round((1 - p) * 100))}%` : `하위 ${Math.max(1, Math.round(p * 100))}%`;
    const ym = S.stayYm ? `(${String(S.stayYm).slice(0, 4)}.${String(S.stayYm).slice(4, 6)} 기준)` : '';
    push('stay', '숙박 비중(상대 지수)', lv, `지수 ${S.stay}`,
      `전국 시군구 중 ${rank} — ${lv === 'good' ? '방문자 가운데 숙박하는 비중이 큰 편' : lv === 'bad' ? '당일·생활권 방문 위주(숙박 비중이 작은 편)' : '보통'} · 한국관광공사 관광수요지수의 지역 간 상대 지수${ym}로, 퍼센트가 아니어서 방문자 수에 곱하지 않고 순위만 봅니다`,
      band(p, S.n ?? null, '숙박 비중 작음', '숙박 비중 큼'));
  }

  const scored = s.filter((x) => x.level);
  const score = scored.length ? scored.reduce((a, x) => a + SCORE[x.level], 0) / scored.length : null;
  const overall = score == null ? null : score >= 1.5 ? 'good' : score >= 0.75 ? 'warn' : 'bad';
  const label =
    overall === 'good' ? '긍정적' : overall === 'warn' ? '보통 — 조건을 따져볼 것' : overall === 'bad' ? '신중 — 위험 신호 다수' : '자료 부족';
  return { signals: s, overall, label, score };
}
