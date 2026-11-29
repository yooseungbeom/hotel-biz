// 상권 신호등 — 공급(인허가)·수요(방문자) 지표를 모아 종합 판정
// 임계값은 전국 분포 기반 휴리스틱. 여기서 한 곳만 고치면 됨.
export const TH = {
  closure: { good: 0.12, bad: 0.25 }, // 최근 5년 폐업률
  survival: { good: 0.75, bad: 0.55, minN: 20 }, // 개업 후 5년 생존율 (표본 minN 미만이면 판정 보류)
  supply: { boom: 0.15, shrink: -0.05 }, // 최근 3년 순증(신규-폐업) / 영업 수
  demandYoY: { good: 0.03, bad: -0.05 }, // 방문자 전년 대비 증감률
  outRatio: { good: 0.5, bad: 0.25 }, // 외지인+외국인 비중 (숙박 수요의 원천)
  frgn: { good: 0.02, bad: 0.004 }, // 외국인 방문 비중 (전국 시군구 중앙값 0.66%, 상위 10%가 2.5%+)
  saturation: { good: 0.7, bad: 0.3 }, // 객실당 숙박 수요의 전국 백분위 (높을수록 수요 여유)
};

const SCORE = { good: 2, warn: 1, bad: 0 };
const pct = (v, d = 1) => `${(v * 100).toFixed(d)}%`;
const spct = (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;

/**
 * @param m {closureRate, survival, survN, netRatio, yoy, outRatio} — 없는 값은 null
 * @returns {signals: [{id,label,level,value,desc}], overall: 'good'|'warn'|'bad'|null, label, score}
 */
export function judge(m) {
  const s = [];
  const push = (id, label, level, value, desc) => s.push({ id, label, level, value, desc });

  if (m.closureRate == null) push('closure', '최근 5년 폐업률', null, null, '자료 없음');
  else {
    const lv = m.closureRate < TH.closure.good ? 'good' : m.closureRate > TH.closure.bad ? 'bad' : 'warn';
    push('closure', '최근 5년 폐업률', lv, pct(m.closureRate),
      lv === 'good' ? '전국 평균보다 낮음' : lv === 'bad' ? '폐업이 매우 잦은 지역' : '전국 평균 수준');
  }

  if (m.survival == null || (m.survN ?? 0) < TH.survival.minN) {
    push('survival', '5년 생존율', null, m.survival == null ? null : pct(m.survival), '표본 부족으로 판정 보류');
  } else {
    const lv = m.survival > TH.survival.good ? 'good' : m.survival < TH.survival.bad ? 'bad' : 'warn';
    push('survival', '5년 생존율', lv, pct(m.survival),
      lv === 'good' ? '개업 후 오래 버티는 지역' : lv === 'bad' ? '절반 가까이 5년 내 폐업' : '보통 수준');
  }

  if (m.netRatio == null) push('supply', '공급 추세(3년)', null, null, '자료 없음');
  else {
    const lv = m.netRatio > TH.supply.boom ? 'warn' : m.netRatio < TH.supply.shrink ? 'warn' : 'good';
    push('supply', '공급 추세(3년)', lv, spct(m.netRatio),
      m.netRatio > TH.supply.boom ? '신규 공급 급증 — 경쟁 심화 주의'
        : m.netRatio < TH.supply.shrink ? '업소 수 감소 — 시장 축소 가능성' : '공급 안정');
  }

  if (m.yoy == null) push('demand', '방문자 증감(전년)', null, null, '방문자 자료 없음');
  else {
    const lv = m.yoy > TH.demandYoY.good ? 'good' : m.yoy < TH.demandYoY.bad ? 'bad' : 'warn';
    push('demand', '방문자 증감(전년)', lv, spct(m.yoy),
      lv === 'good' ? '방문 수요 증가세' : lv === 'bad' ? '방문 수요 감소세' : '수요 정체');
  }

  if (m.outRatio == null) push('out', '외지인·외국인 비중', null, null, '방문자 자료 없음');
  else {
    const lv = m.outRatio > TH.outRatio.good ? 'good' : m.outRatio < TH.outRatio.bad ? 'bad' : 'warn';
    push('out', '외지인·외국인 비중', lv, pct(m.outRatio),
      lv === 'good' ? '숙박으로 이어질 외부 수요가 큼' : lv === 'bad' ? '현지인 중심 생활권 — 숙박 수요 제한적' : '보통 수준');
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
  if (m.sat?.pct == null) push('sat', '포화도(객실당 수요)', null, null, '시군구 단위 자료 — 시군구를 선택하면 표시');
  else {
    const p = m.sat.pct;
    const lv = p >= TH.saturation.good ? 'good' : p <= TH.saturation.bad ? 'bad' : 'warn';
    const rank = p >= 0.5 ? `상위 ${Math.round((1 - p) * 100)}%` : `하위 ${Math.round(p * 100)}%`;
    push('sat', '포화도(객실당 수요)', lv, `월 ${Math.round(m.sat.vpr).toLocaleString('ko-KR')}명/실`,
      lv === 'good' ? `객실 대비 수요 전국 ${rank} — 여유` : lv === 'bad' ? `전국 ${rank} — 공급 과잉 주의` : `전국 ${rank} — 보통`);
  }

  const scored = s.filter((x) => x.level);
  const score = scored.length ? scored.reduce((a, x) => a + SCORE[x.level], 0) / scored.length : null;
  const overall = score == null ? null : score >= 1.5 ? 'good' : score >= 0.75 ? 'warn' : 'bad';
  const label =
    overall === 'good' ? '긍정적' : overall === 'warn' ? '보통 — 조건을 따져볼 것' : overall === 'bad' ? '신중 — 위험 신호 다수' : '자료 부족';
  return { signals: s, overall, label, score };
}
