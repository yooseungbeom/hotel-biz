// 상권 신호등 — 공급(인허가)·수요(방문자) 지표를 모아 종합 판정
// 폐업률·생존율·외지인 비중·공급 급증은 '전국 시군구 분포 대비 순위'로 판정한다(dist 인자).
// 고정 임계값은 분포가 넘어오지 않을 때의 대체값 — 2026-12-02 데이터의 전국 시군구 30·70% 분위로 맞춤.
export const TH = {
  closure: { good: 0.10, bad: 0.155 }, // 최근 5년 폐업률 (분포 없을 때만)
  survival: { good: 0.915, bad: 0.855, minN: 20 }, // 개업 후 5년 생존율 (표본 minN 미만이면 판정 보류)
  supply: { boom: 0.15 }, // 최근 3년 순증(신규-폐업)/영업 수 (분포 없을 때만). 축소는 실제 순감소(<0)
  demandYoY: { good: 0.03 }, // 방문자 전년 대비 — 0% 미만(실제 감소)이면 위험
  outRatio: { good: 0.49, bad: 0.385 }, // 외지인+외국인 비중 (분포 없을 때만)
  frgn: { good: 0.02, bad: 0.004 }, // 외국인 방문 비중 (전국 시군구 중앙값 0.66%, 상위 10%가 2.5%+ — 2026-12-02 재확인)
  saturation: { good: 0.7, bad: 0.3 }, // 객실당 숙박 수요의 전국 백분위 (높을수록 수요 여유)
};
// 분포 순위 판정 구간: 상위 30% 좋음 / 하위 30% 위험(포화도와 동일), 공급 급증은 상위 15%
export const BAND = { good: 0.7, bad: 0.3, boom: 0.85 };

const SCORE = { good: 2, warn: 1, bad: 0 };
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

/** 좋음 쪽 위치 g(0~1) → '○○ 순 상위 N%' 문구 + 중앙값 */
function rankText(g, better, worse, dist, fmt) {
  const top = g >= 0.5 ? `${better} 순 상위 ${Math.max(1, Math.round((1 - g) * 100))}%` : `${worse} 순 상위 ${Math.max(1, Math.round(g * 100))}%`;
  return `전국 시군구 ${dist.length}곳 중 ${top} (중앙값 ${fmt(quantile(dist, 0.5))})`;
}
const bandOf = (g) => (g >= BAND.good ? 'good' : g <= BAND.bad ? 'bad' : 'warn');
/** 화면용 분포 띠: pos=좋은 쪽 위치(0 나쁨 ~ 1 좋음), segs=판정 구간, left/right=양 끝의 뜻 */
const STD_SEGS = (bad = BAND.bad, good = BAND.good) => [
  { from: 0, to: bad, lv: 'bad' }, { from: bad, to: good, lv: 'warn' }, { from: good, to: 1, lv: 'good' },
];
const band = (pos, n, left, right, segs = STD_SEGS()) => ({ pos, n, left, right, segs });

/**
 * @param m {closureRate, survival, survN, netRatio, yoy, outRatio, frgnRatio, frgnYoy, sat} — 없는 값은 null
 * @param dist {closure, survival, supply, out} — 전국 시군구 값 배열(있으면 순위 판정)
 * @returns {signals: [{id,label,level,value,desc}], overall: 'good'|'warn'|'bad'|null, label, score}
 */
export function judge(m, dist = null) {
  const s = [];
  const push = (id, label, level, value, desc, b) =>
    s.push(b ? { id, label, level, value, desc, band: b } : { id, label, level, value, desc });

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

  if (m.yoy == null) push('demand', '방문자 증감(전년)', null, null, '방문자 자료 없음');
  else {
    const lv = m.yoy < 0 ? 'bad' : m.yoy > TH.demandYoY.good ? 'good' : 'warn';
    push('demand', '방문자 증감(전년)', lv, spct(m.yoy),
      lv === 'good' ? '방문 수요 증가세' : lv === 'bad' ? '방문 수요 감소' : '소폭 증가 — 정체에 가까움');
  }

  if (m.outRatio == null) push('out', '외지인·외국인 비중', null, null, '방문자 자료 없음');
  else if (dist?.out?.length) {
    const g = rankOf(dist.out, m.outRatio);
    push('out', '외지인·외국인 비중', bandOf(g), pct(m.outRatio), rankText(g, '외부 수요 비중 큰', '외부 수요 비중 작은', dist.out, pct),
      band(g, dist.out.length, '현지인 위주', '외부 수요 큼'));
  } else {
    const lv = m.outRatio > TH.outRatio.good ? 'good' : m.outRatio < TH.outRatio.bad ? 'bad' : 'warn';
    push('out', '외지인·외국인 비중', lv, pct(m.outRatio),
      lv === 'good' ? '숙박으로 이어질 외부 수요가 큰 편' : lv === 'bad' ? '현지인 비중이 큰 편 — 숙박 수요 제한적' : '중간 수준');
  }

  // 외국인 방문 비중: 글로벌 OTA(트립닷컴 등) 수요의 근거
  if (m.frgnRatio == null) push('frgn', '외국인 방문 비중', null, null, '방문자 자료 없음');
  else {
    const lv = m.frgnRatio > TH.frgn.good ? 'good' : m.frgnRatio < TH.frgn.bad ? 'bad' : 'warn';
    const yoyTxt = m.frgnYoy == null ? '' : ` · 전년 ${spct(m.frgnYoy)}`;
    push('frgn', '외국인 방문 비중', lv, pct(m.frgnRatio),
      (lv === 'good' ? '전국 상위권 — 외국인 수요 뚜렷' : lv === 'bad' ? '외국인 방문이 드문 지역' : '보통 수준') + yoyTxt);
  }

  // 포화도: 객실 1실당 월 숙박 수요의 전국 시군구 백분위 (sat = {vpr, pct})
  // 객실 미기재 도시민박의 시설면적 환산분(추정) 공지
  const estShare = m.sat?.roomsEst && m.sat.rooms ? m.sat.roomsEst / m.sat.rooms : 0;
  const estTxt = estShare
    ? ` · 객실 ${m.sat.rooms.toLocaleString('ko-KR')}실 중 ${m.sat.roomsEst.toLocaleString('ko-KR')}실(${Math.round(estShare * 100)}%)은 객실 수 미기재 도시민박을 시설면적으로 환산한 추정`
    : '';
  const satLv = (p) => (p >= TH.saturation.good ? 'good' : p <= TH.saturation.bad ? 'bad' : 'warn');
  const satHeld = m.sat && m.sat.pct == null && ((m.sat.cov != null && m.sat.cov < 0.7) || estShare > 0.5);
  const rg = satHeld ? m.sat.rng : null;
  const rgPct = rg ? `${Math.round(rg.pctLo * 100)}~${Math.round(rg.pctHi * 100)}%` : '';
  const rgHow = rg
    ? `객실 수 미기재 ${rg.nUnk.toLocaleString('ko-KR')}곳을 최소 1실~같은 유형 전국 신고 상위 5% 객실로 넣어 계산하면 객실 ${rg.roomsLo.toLocaleString('ko-KR')}~${rg.roomsHi.toLocaleString('ko-KR')}실, 전국 백분위 ${rgPct}`
    : '';
  if (rg && satLv(rg.pctLo) === satLv(rg.pctHi)) {
    const lv = satLv(rg.pctLo);
    push('sat', '포화도(객실당 수요)', lv, `월 ${rg.vprLo.toLocaleString('ko-KR')}~${rg.vprHi.toLocaleString('ko-KR')}명/실`,
      `${rgHow} — 범위 양 끝 모두 ${lv === 'good' ? '수요 여유' : lv === 'bad' ? '공급 과잉 주의' : '보통'}이라 판정(추정값 미사용)`,
      { ...band((rg.pctLo + rg.pctHi) / 2, m.sat.n ?? null, '객실 과잉', '수요 여유', STD_SEGS(TH.saturation.bad, TH.saturation.good)), range: [rg.pctLo, rg.pctHi] });
  } else if (rg) {
    push('sat', '포화도(객실당 수요)', null, null, `${rgHow} — 범위가 판정 구간에 걸쳐 판정 보류`);
  } else if (m.sat && m.sat.cov != null && m.sat.cov < 0.7) {
    push('sat', '포화도(객실당 수요)', null, null,
      `객실 수를 알 수 있는 업소가 ${Math.round(m.sat.cov * 100)}%뿐이라 객실이 적게 잡혀 판정 보류(70% 이상만 비교)${estTxt}`);
  } else if (estShare > 0.5) {
    push('sat', '포화도(객실당 수요)', null, null, `객실의 절반 이상이 면적 환산 추정이라 판정 보류${estTxt}`);
  } else if (m.sat?.pct == null) push('sat', '포화도(객실당 수요)', null, null, '시군구 단위 자료 — 시군구를 선택하면 표시');
  else {
    const p = m.sat.pct;
    const lv = p >= TH.saturation.good ? 'good' : p <= TH.saturation.bad ? 'bad' : 'warn';
    const rank = p >= 0.5 ? `상위 ${Math.round((1 - p) * 100)}%` : `하위 ${Math.round(p * 100)}%`;
    push('sat', '포화도(객실당 수요)', lv, `월 ${Math.round(m.sat.vpr).toLocaleString('ko-KR')}명/실`,
      (lv === 'good' ? `객실 대비 수요 전국 ${rank} — 여유` : lv === 'bad' ? `전국 ${rank} — 공급 과잉 주의` : `전국 ${rank} — 보통`) + estTxt,
      band(p, m.sat.n ?? null, '객실 과잉', '수요 여유', STD_SEGS(TH.saturation.bad, TH.saturation.good)));
  }

  const scored = s.filter((x) => x.level);
  const score = scored.length ? scored.reduce((a, x) => a + SCORE[x.level], 0) / scored.length : null;
  const overall = score == null ? null : score >= 1.5 ? 'good' : score >= 0.75 ? 'warn' : 'bad';
  const label =
    overall === 'good' ? '긍정적' : overall === 'warn' ? '보통 — 조건을 따져볼 것' : overall === 'bad' ? '신중 — 위험 신호 다수' : '자료 부족';
  return { signals: s, overall, label, score };
}
