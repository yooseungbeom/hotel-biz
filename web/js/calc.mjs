import { profit, sensitivity, paybackSummary, purchaseReturn, seasonalRevenue } from './profit-model.mjs';
import { currentSeasonIndex } from './analysis.mjs';
import { fmtPct, fmtEokManwon, fmtWon } from './format.mjs';
import { readRates, deleteRate, mergeRates, summarizeRates, refFor, saveRef, readRefs, encodeShare, authorsOf } from './rates.mjs';
import { loadIvs } from './data.mjs';
import { shortSidoKey, roomMixFromParty, IVS_SCOPE } from './ivs.mjs';

// ── 객실 구성 참고 (외래관광객조사 일행 규모 — 계산에는 넣지 않음) ──
let ivs = null;
let regionKey = null; // 지역 분석에서 고른 시도 → 조사 시도
const PARTY_LBL = ['혼자', '2명', '3명', '4명', '5명 이상'];
const ROOM_LBL = ['1인실', '2인실', '3인실', '4인실', '5인 이상(패밀리·도미토리)'];
const LODGE_BASES = ['게스트하우스/호스텔', '민박/펜션', '모텔/여관', '호텔'];
function renderRoomMix() {
  const card = $('card-roommix');
  const P = ivs?.party;
  if (!P) { card.hidden = true; return; }
  card.hidden = false;
  const sel = $('roommix-base');
  const opts = [
    ...(regionKey && P.bySido?.[regionKey] ? [[`sido:${regionKey}`, `${regionKey}에서 숙박한 외국인 (개별여행·에어텔)`]] : []),
    ...LODGE_BASES.filter((k) => P.byLodging?.[k]).map((k) => [`lodge:${k}`, `전국 · ${k} 이용객`]),
    ['all', '전국 · 전체 외국인 (개별여행·에어텔)'],
  ];
  const prev = sel.value;
  sel.innerHTML = opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  sel.value = opts.some(([v]) => v === prev) ? prev : opts[0][0];
  const [kind, name] = sel.value.split(':');
  const node = kind === 'sido' ? P.bySido[name] : kind === 'lodge' ? P.byLodging[name] : P.all;
  const fx = $('roommix-fixed');
  fx.textContent = kind === 'sido'
    ? `⚠️ ${name} 단위 값이에요 — 시·군·구·동·읍·면을 바꿔도 이 비율은 그대로예요.`
    : '⚠️ 전국 단위 값이에요 — 지역을 바꿔도 이 비율은 그대로예요. (지역 분석에서 시·도를 고르면 그 시·도 기준을 고를 수 있어요)';
  fx.hidden = false;
  // 단체여행은 일행이 수십 명이라 객실 구성 참고엔 개별여행·에어텔 분포를 우선 사용
  const party = node.partyIndep || node.party;
  const rooms = Math.max(1, Number($('c-rooms').value) || 0);
  const mix = roomMixFromParty(rooms, party);
  $('roommix-table').innerHTML = `<thead><tr><th>일행 (본인 포함)</th>${PARTY_LBL.map((l) => `<th class="num">${l}</th>`).join('')}</tr></thead><tbody>`
    + `<tr><td>비율</td>${party.map((v) => `<td class="num">${v}%</td>`).join('')}</tr>`
    + `<tr style="font-weight:600"><td>객실 ${rooms}실 단순 환산</td>${mix.map((v, i) => `<td class="num" title="${ROOM_LBL[i]}">${v}실</td>`).join('')}</tr></tbody>`;
  $('roommix-note').innerHTML = `📍 ${IVS_SCOPE} · ${P.year}년 1~12월 출국 외국인 대상 조사. 출처: 「외래관광객조사」 ${P.year}년 원자료를 조사 가중치로 직접 집계(응답자 ${(node.nIndep || node.n).toLocaleString('ko-KR')}명${node.nIndep ? ', 개별여행·에어텔 기준' : ''}). `
    + '<b>단순 환산</b>은 일행 1팀이 방 1개를 쓴다고 가정해 객실 수를 비율대로 나눈 <b>참고치</b>예요 — 4명 일행이 2인실 2개를 쓰기도 하고, 내국인 손님은 빠져 있어 그대로 정답은 아닙니다. 수익 계산에는 넣지 않아요.'
    + (node.n < 100 ? ` ⚠️ 응답자가 ${node.n}명이라 비율이 크게 흔들릴 수 있어요.` : '');
}

const $ = (id) => document.getElementById(id);
const inputs = ['rooms', 'adr', 'occ', 'fee', 'rent', 'labor', 'fixed', 'var', 'deposit', 'capex', 'direct', 'tax', 'loan', 'rate', 'duprice', 'ducount', 'buy', 'acq'];
const ADV_INPUTS = ['direct', 'tax', 'loan', 'rate', 'duprice', 'ducount', 'buy']; // 상세 설정 (기본 0)

function readParams() {
  const v = (id) => Number($(`c-${id}`).value) || 0;
  return {
    rooms: Math.max(1, v('rooms')),
    adr: v('adr'),
    occ: Math.min(100, Math.max(0, v('occ'))) / 100,
    fee: Math.min(100, Math.max(0, v('fee'))) / 100,
    rent: v('rent'),
    labor: v('labor'),
    fixed: v('fixed'),
    varCost: v('var'),
    deposit: v('deposit'),
    capex: v('capex'),
    directShare: Math.min(100, Math.max(0, v('direct'))) / 100,
    taxRate: Math.min(100, Math.max(0, v('tax'))) / 100,
    loan: v('loan'),
    loanRate: Math.max(0, v('rate')) / 100,
    dayUsePrice: v('duprice'),
    dayUseCount: Math.max(0, v('ducount')),
    purchasePrice: v('buy'),
    acqRate: Math.max(0, Number($('c-acq').value) || 0) / 100,
    vatIncluded: $('c-vat').checked,
    vatSimple: !$('c-vat').checked, // 해제 = 간이과세자 기준(면제·2.5%·기준 초과 시 일반과세)
  };
}

function render() {
  const p = readParams();
  const r = profit(p);
  renderRoomMix();

  const sign = (x) => (x >= 0 ? 'pos' : 'neg');
  const hasTax = r.tax > 0;
  const hasLoan = p.loan > 0;

  // 히어로: 월 순이익 + 수익률·투자 기준
  $('calc-hero').innerHTML =
    `<div class="hero-num ${sign(r.netAfterTax)}">${r.netAfterTax < 0 ? '-' : ''}${fmtEokManwon(Math.abs(r.netAfterTax))}` +
    `<span class="unit"> 월 순이익${hasTax ? ' (세후)' : ''}</span></div>` +
    `<div class="hero-sub">연 수익률 <b class="${r.annualReturn == null ? '' : r.annualReturn >= 0.1 ? 'pos' : r.annualReturn < 0 ? 'neg' : ''}">${r.annualReturn == null ? '–' : fmtPct(r.annualReturn)}</b> · ` +
    (hasLoan ? `자기자본 ${fmtEokManwon(r.equity)}` : `총투자 ${fmtEokManwon(r.totalInvest)}`) + ' 기준</div>';

  // KPI 카드 그리드 (금액: 음수는 '-' 접두 + neg)
  const kpi = (l, v, cls = '') => `<div class="kpi"><div class="l">${l}</div><div class="v ${cls}">${v}</div></div>`;
  const money = (l, v, cls = '') => kpi(l, `${v < 0 ? '-' : ''}${fmtEokManwon(Math.abs(v))}`, cls);
  const gapOcc = r.bepOcc == null ? null : (p.occ - r.bepOcc) * 100;

  $('calc-kpis').innerHTML =
    `<div class="klabel">입력 조건</div><div class="kpis">` +
    kpi('객실', `${p.rooms}실`) +
    kpi('평균 1박 요금', fmtWon(p.adr)) +
    kpi('가동률', fmtPct(p.occ, 0)) +
    (p.dayUseCount > 0 ? kpi('대실 (일평균)', `${fmtWon(p.dayUsePrice)}×${p.dayUseCount}건`) : '') +
    money('고정비 (월세+인건비+기타)', p.rent + p.labor + p.fixed) +
    kpi('OTA 수수료', fmtPct(p.fee, 0)) +
    `</div>` +
    `<div class="klabel">월간 손익</div><div class="kpis">` +
    money('숙박 매출', r.grossRevenue) +
    (r.dayUseRevenue > 0 ? money('대실 매출', r.dayUseRevenue) : '') +
    money(`월 매출 합계${p.vatIncluded ? ' (부가세 포함)' : ''}`, r.grossRevenue + r.dayUseRevenue) +
    (r.vat > 0 ? money(r.vatKind === 'simple' ? '부가세 (간이과세 — 매출의 2.5%)' : '부가세 (매출의 1/11)', -r.vat, 'neg') : '') +
    money('OTA 수수료', -r.feeCost, 'neg') +
    money('변동비 (청소 등)', -r.variableCost, 'neg') +
    money('고정비', -r.fixedCost, 'neg') +
    (r.interest > 0 ? money('대출이자 (월)', -r.interest, 'neg') : '') +
    money(`순이익${hasTax ? ' (세전)' : ''}`, r.netMonthly, sign(r.netMonthly)) +
    (hasTax ? money('세금 (추정)', -r.tax, 'neg') + money('세후 순이익', r.netAfterTax, sign(r.netAfterTax)) : '') +
    `</div>` +
    `<div class="klabel">손익분기점</div><div class="kpis">` +
    kpi('BEP 가동률', r.bepOcc == null ? '–' : fmtPct(r.bepOcc, 0)) +
    kpi('BEP 1박 요금', r.bepAdr == null ? '–' : fmtEokManwon(r.bepAdr)) +
    kpi('가동률 여유 폭', gapOcc == null ? '–' : `${gapOcc >= 0 ? '+' : ''}${gapOcc.toFixed(0)}%p`, gapOcc == null ? '' : sign(gapOcc)) +
    `</div>` +
    `<p class="basis-note">ℹ️ <b>근거</b>: 위 결과는 <b>입력한 값</b>(객실·요금·가동률·비용)으로 계산한 시나리오입니다. 월 판매 객실 = 객실 × 30.4일 × 가동률.` +
    vatNote(r) +
    ' OTA 수수료는 결제 총액 기준(국세청 매출 신고 기준과 동일).' +
    (r.tax > 0 ? ' 세금은 입력 세율을 순이익에 단순 적용한 <b>추정</b>(실제 종합소득세는 누진).' : '') +
    ' 감가상각·수선비·보험료는 고정비에 넣지 않으면 반영되지 않습니다.</p>';

  renderPurchase(p);
  renderSeasonal(p);
  renderPayback(r, p);
  renderSensitivity(p);
}

/** 부가세 계산 근거 문구 — 2026-12-03 원문 대조(부가가치세법 제30·61·63·69조, 시행령 제109·111조) */
function vatNote(r) {
  const yr = fmtEokManwon(r.annualSales);
  if (r.vatKind === 'general') return ' 부가세는 판매가의 1/11(일반과세자 10% — 부가가치세법 제30조). 월세·수수료 등에 낸 매입세액 공제는 반영하지 않아 실제 납부액은 더 적을 수 있습니다.';
  if (r.vatKind === 'simple-exempt') return ` 간이과세자 기준: 이 조건의 연 매출 ${yr}은 4,800만원 미만이라 부가세 납부가 면제됩니다(부가가치세법 제69조).`;
  if (r.vatKind === 'simple') return ` 간이과세자 기준: 연 매출 ${yr}(4,800만원 이상 1억400만원 미만) → 매출 × 숙박업 부가가치율 25% × 10% = 2.5%(부가가치세법 제63조·시행령 제111조).`;
  if (r.vatKind === 'simple-over') return ` ⚠️ 이 조건의 연 매출 ${yr}은 간이과세 기준(1억400만원)을 넘어 일반과세자로 계산했습니다 — 판매가의 1/11(부가가치세법 제61조·시행령 제109조).`;
  return ' 부가세 미반영.';
}

/** 매입(자가) 기준 수익률·회수기간 — 상세 설정에 매입가를 넣었을 때만 */
function renderPurchase(p) {
  const box = $('calc-purchase');
  const pr = purchaseReturn(p);
  if (!pr) { box.innerHTML = ''; return; }
  const kpi = (l, v, cls = '') => `<div class="kpi"><div class="l">${l}</div><div class="v ${cls}">${v}</div></div>`;
  const sgn = (x) => (x == null ? '' : x >= 0 ? 'pos' : 'neg');
  box.innerHTML =
    `<div class="klabel">매입 기준 (월세·보증금 없음)</div><div class="kpis">` +
    kpi('총투자 (매입가+부대비용+시설비)', fmtEokManwon(pr.totalInvest)) +
    kpi('취득 부대비용', fmtEokManwon(pr.acqCost)) +
    kpi('월 순이익 (매입 시)', `${pr.monthlyNet < 0 ? '-' : ''}${fmtEokManwon(Math.abs(pr.monthlyNet))}`, sgn(pr.monthlyNet)) +
    kpi('총투자 대비 연 수익률', fmtPct(pr.yieldOnInvest), sgn(pr.yieldOnInvest)) +
    (p.loan > 0 ? kpi('자기자본 수익률', pr.equityYield == null ? '–' : fmtPct(pr.equityYield), sgn(pr.equityYield)) : '') +
    kpi('투자 회수기간', pr.paybackYears == null ? '회수 불가 (적자)' : `${pr.paybackYears.toFixed(1)}년`, pr.paybackYears == null ? 'neg' : '') +
    `</div>` +
    `<p class="basis-note">ℹ️ <b>근거</b>: 취득 부대비용 기본 4.6% = 지방세법 비주택 유상취득 취득세 4% + 지방교육세 0.4% + 농어촌특별세 0.2% (중개보수·법무비용 미포함, 직접 조정 가능).` +
    ' 월 순이익은 같은 입력값에서 월세·보증금만 뺀 값, 회수기간 = 총투자 ÷ 연 순이익(가격 상승·대출 원금상환 미반영).</p>';
}


/** 성수기 반영 월별 순익 — 지역 분석에서 고른 지역의 성수기 지수 사용 */
function renderSeasonal(p) {
  const box = $('calc-season');
  if (!$('c-season').checked) { box.innerHTML = ''; return; }
  const si = currentSeasonIndex();
  if (!si?.index) {
    box.innerHTML = '<p class="note">지역 분석 탭에서 지역을 고르면 그 지역의 성수기 지수로 계산합니다(방문자 자료가 있는 지역만).</p>';
    return;
  }
  const s = seasonalRevenue(p, si.index);
  const max = Math.max(...s.months.map((m) => Math.abs(m.net)), 1);
  box.innerHTML =
    `<div class="klabel">📈 성수기 예상 월별 순이익 (예상치) · ${si.scope}</div>` +
    `<div class="season-bars">${s.months.map((m) => `
      <div class="sb" title="${m.month}월 · 가동률 ${m.occ}% · 지수 ${m.index}">
        <div class="bar ${m.net >= 0 ? 'pos' : 'neg'}" style="height:${Math.max(4, Math.round((Math.abs(m.net) / max) * 64))}px"></div>
        <span class="m">${m.month}월</span><span class="o">${m.occ}%</span>
      </div>`).join('')}</div>` +
    `<div class="kpis" style="margin-top:8px">` +
    `<div class="kpi"><div class="l">연 순이익 (성수기 반영)</div><div class="v ${s.annualNet >= 0 ? 'pos' : 'neg'}">${s.annualNet < 0 ? '-' : ''}${fmtEokManwon(Math.abs(s.annualNet))}</div></div>` +
    `<div class="kpi"><div class="l">적자 나는 달</div><div class="v ${s.lossMonths ? 'neg' : 'pos'}">${s.lossMonths ? `${s.lossMonths}개월` : '없음'}</div></div>` +
    `<div class="kpi"><div class="l">가장 나쁜 달 (${s.worst.month}월)</div><div class="v ${s.worst.net >= 0 ? 'pos' : 'neg'}">${s.worst.net < 0 ? '-' : ''}${fmtEokManwon(Math.abs(s.worst.net))}</div></div>` +
    `</div><p class="basis-note">ℹ️ <b>근거</b>: 한국관광공사 관광빅데이터(KT·SKT 이동통신 기반) ${esc(si.scope)} 외지인+외국인 방문자 ` +
    `${si.from.replace('-', '.')}~${si.to.replace('-', '.')} ${si.n}개월 → 같은 달끼리 평균해 연평균 100으로 만든 월별 지수.<br>` +
    '<b>가정(예상)</b>: 월 가동률 = 입력 가동률 × 지수/100 (5~95%로 제한). 방문자 증감이 객실 가동률에 그대로 옮겨진다고 본 <b>예상치</b>이며, 경쟁 공급·요금 변동·주중/주말 차이는 반영되지 않습니다.</p>';
}

/** 투자금(시설·권리금) 회수 예상: KPI + 누적 순이익 vs 투자금 그래프 */
function renderPayback(r, p) {
  const box = $('calc-payback');
  if (p.purchasePrice > 0) { box.innerHTML = ''; return; } // 매입 기준 회수기간은 renderPurchase가 표시
  const s = paybackSummary(r, p);
  const head = `<div class="klabel">투자금 회수 예상</div>`;
  if (s.state === 'no-invest') {
    box.innerHTML = head + `<div class="placeholder">시설·권리금(원)을 입력하면 회수 기간을 계산합니다</div>`;
    return;
  }
  if (s.state === 'never') {
    box.innerHTML = head +
      `<div class="kpis" style="grid-template-columns:1fr"><div class="kpi"><div class="l">회수 예상 기간</div><div class="v neg">회수 불가 — 월 순이익이 0 이하</div></div></div>`;
    return;
  }
  // 좌표: x 42~368(년), y 135~20(누적액). 교차점이 화면 안에 오도록 가로축 여유 25%
  const X0 = 42, X1 = 368, Y0 = 135, Y1 = 20;
  const yearsMax = Math.max(15, Math.ceil(s.years * 1.25));
  const cumMax = r.netAfterTax * 12 * yearsMax;
  const yMax = Math.max(s.capex, cumMax) * 1.05;
  const xAt = (yr) => X0 + ((X1 - X0) * yr) / yearsMax;
  const yAt = (v) => Y0 - ((Y0 - Y1) * v) / yMax;
  const yCap = yAt(s.capex);
  const xCross = xAt(s.years), yEnd = yAt(cumMax);
  const xTicks = [0, 1, 2, 3].map((i) => Math.round((yearsMax * i) / 3));
  const crossAnchor = xCross > (X0 + X1) / 2 ? 'end' : 'start';
  box.innerHTML = head +
    `<div class="kpis" style="grid-template-columns:1fr 1fr">` +
    `<div class="kpi"><div class="l">회수 예상 기간</div><div class="v pos">약 ${s.years.toFixed(1)}년</div></div>` +
    `<div class="kpi"><div class="l">5년 후 누적 순이익</div><div class="v">${fmtEokManwon(s.cum5y)}</div></div></div>` +
    `<svg class="payback-chart" viewBox="0 0 380 170" role="img" aria-label="누적 순이익과 투자금 회수 시점">` +
    `<line x1="${X0}" y1="${Y1}" x2="${X0}" y2="${Y0}" stroke="var(--grid)"/>` +
    `<line x1="${X0}" y1="${Y0}" x2="${X1}" y2="${Y0}" stroke="var(--axis)"/>` +
    xTicks.map((yr, i) =>
      `<text x="${xAt(yr)}" y="151" font-size="9.5" fill="var(--text-2)" text-anchor="${i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}">${yr}년</text>`).join('') +
    `<text x="${X0 - 6}" y="${Y0 + 4}" font-size="9.5" fill="var(--text-2)" text-anchor="end">0</text>` +
    `<line x1="${X0}" y1="${yCap}" x2="${X1}" y2="${yCap}" stroke="var(--axis)" stroke-width="1.5" stroke-dasharray="4 4"/>` +
    `<text x="${X0 + 4}" y="${yCap - 5}" font-size="10" fill="var(--text-2)" font-weight="600">투자금 ${fmtEokManwon(s.capex)}</text>` +
    `<path d="M${X0},${Y0} L${X1},${yEnd} L${X1},${Y0} Z" fill="var(--accent)" opacity="0.08"/>` +
    `<path d="M${X0},${Y0} L${X1},${yEnd}" stroke="var(--accent)" stroke-width="2" fill="none"/>` +
    `<circle cx="${xCross}" cy="${yCap}" r="5" fill="var(--accent)" stroke="var(--surface-1)" stroke-width="2"/>` +
    `<text x="${xCross + (crossAnchor === 'end' ? -8 : 8)}" y="${Math.min(yCap + 20, Y0 - 4)}" font-size="11" fill="var(--text-1)" font-weight="700" text-anchor="${crossAnchor}">${s.years.toFixed(1)}년에 회수</text>` +
    `</svg>` +
    `<p class="chart-note">누적 세전·세후 순이익(파란 선)이 시설·권리금 투자(점선)를 넘는 시점입니다.</p>`;
}

function renderSensitivity(p) {
  const occSteps = [-0.2, -0.1, 0, 0.1, 0.2].map((d) => Math.min(1, Math.max(0.05, p.occ + d)));
  const adrSteps = [-0.2, -0.1, 0, 0.1, 0.2].map((d) => Math.round(p.adr * (1 + d)));
  const grid = sensitivity(p, occSteps, adrSteps);
  const flat = grid.flat();
  const maxAbs = Math.max(1, ...flat.map((v) => Math.abs(v)));
  // 발산 색: 적자 ← 중립 → 흑자 (파랑↔빨강 쌍, 회색 중점)
  const cellBg = (v) => {
    const t = Math.min(1, Math.abs(v) / maxAbs);
    const pct = Math.round(t * 55);
    return v >= 0
      ? `color-mix(in srgb, var(--div-pos) ${pct}%, var(--div-mid))`
      : `color-mix(in srgb, var(--div-neg) ${pct}%, var(--div-mid))`;
  };
  const cellInk = (v) => (Math.abs(v) / maxAbs > 0.45 ? '#ffffff' : 'var(--text-1)');
  const table = $('sens-table');
  const head =
    '<tr><th>가동률＼요금</th>' +
    adrSteps.map((a, i) => `<th${i === 2 ? ' style="font-weight:800"' : ''}>${Math.round(a / 1000).toLocaleString('ko-KR')}천원</th>`).join('') +
    '</tr>';
  const body = grid
    .map((row, ri) => {
      const cells = row
        .map((v, ci) => `<td style="background:${cellBg(v)};color:${cellInk(v)}${ri === 2 && ci === 2 ? ';outline:2px solid var(--text-1)' : ''}">${Math.round(v / 10000).toLocaleString('ko-KR')}</td>`)
        .join('');
      return `<tr><th${ri === 2 ? ' style="font-weight:800"' : ''}>${Math.round(occSteps[ri] * 100)}%</th>${cells}</tr>`;
    })
    .join('');
  table.innerHTML = head + body;
}

// ── 시나리오 저장/공유 (기기 저장 + 파일 내보내기) ─────────
const LS_KEY = 'hotelbiz.scenarios.v1';
const readScenarios = () => {
  try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; } catch { return []; }
};
const writeScenarios = (list) => {
  try { localStorage.setItem(LS_KEY, JSON.stringify(list)); } catch { /* 프라이빗 모드 등 */ }
};

function currentValues() {
  return Object.fromEntries(inputs.map((id) => [id, Number($(`c-${id}`).value) || 0]));
}
function applyValues(vals) {
  for (const id of inputs) {
    if (vals[id] != null) $(`c-${id}`).value = vals[id];
    else if (ADV_INPUTS.includes(id)) $(`c-${id}`).value = 0; // 예전 시나리오엔 상세값이 없음
  }
  render();
}

function renderScenarios() {
  const list = readScenarios();
  const card = $('scenario-card');
  card.hidden = list.length === 0;
  $('scenario-list').innerHTML = list
    .map(
      (s, i) =>
        `<div class="result-rows"><div class="row"><span>${s.name}</span>
         <span><button class="chip" data-load="${i}">불러오기</button>
         <button class="chip" data-del="${i}">삭제</button></span></div></div>`,
    )
    .join('');
  $('scenario-list').querySelectorAll('[data-load]').forEach((b) =>
    b.addEventListener('click', () => applyValues(list[Number(b.dataset.load)].values)),
  );
  $('scenario-list').querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', () => {
      list.splice(Number(b.dataset.del), 1);
      writeScenarios(list);
      renderScenarios();
    }),
  );
}

// ── 요금 조사 기록 목록 ─────────────────────────────────────
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 폰에서는 공유 시트(카톡 포함), PC에서는 클립보드 복사 */
async function shareUrl(title, url) {
  if (navigator.share) {
    try { await navigator.share({ title, url }); return; } catch { /* 취소 시 복사로 폴백 */ }
  }
  try {
    await navigator.clipboard.writeText(url);
    alert('공유 링크를 복사했습니다. 카톡 등에 붙여넣어 보내세요.');
  } catch {
    prompt('이 링크를 복사해 보내세요:', url);
  }
}

let ratesAuthor = '전체'; // 작성자 필터 (개별/합쳐 보기)

function renderRates() {
  const all = readRates().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.ts || '').localeCompare(a.ts || ''));
  const card = $('rates-card');
  card.hidden = false;
  if (!all.length) {
    // 빈 상태: 처음 사용자에게 시작 방법 안내
    $('rates-summary').textContent = '';
    $('rates-actions').hidden = true;
    $('rates-list').innerHTML =
      '<div class="placeholder">아직 기록이 없습니다.<br>지역 분석에서 <b>동까지 선택</b> → 업종 막대 클릭 → 숙소를 골라 요금을 기록해 보세요.<br>' +
      '기록이 생기면 여기에 <b>🔗 링크로 공유 (카톡 등)</b> 버튼이 나타나 일행과 주고받을 수 있어요.<br>' +
      '<button type="button" class="btn ghost" id="go-analysis" style="margin-top:10px">지역 분석으로 이동</button></div>';
    $('go-analysis').addEventListener('click', () => {
      document.querySelector('[data-view="analysis"]').click();
      window.scrollTo({ top: 0 });
    });
    return;
  }
  $('rates-actions').hidden = false;
  const authors = authorsOf(all);
  if (ratesAuthor !== '전체' && !authors.some((a) => a.by === ratesAuthor)) ratesAuthor = '전체';
  const list = ratesAuthor === '전체' ? all : all.filter((r) => (r.by || '미지정') === ratesAuthor);
  $('rates-summary').textContent = `· ${all.length}건 · 기록자 ${authors.length}명`;
  const chips =
    authors.length > 1
      ? `<div class="chips" style="margin:0 0 8px">` +
        ['전체', ...authors.map((a) => a.by)]
          .map((by) => {
            const n = by === '전체' ? all.length : authors.find((a) => a.by === by).n;
            return `<button type="button" class="chip" data-author="${esc(by)}" aria-pressed="${ratesAuthor === by}">${esc(by)} ${n}</button>`;
          })
          .join('') +
        `</div>`
      : '';
  $('rates-list').innerHTML =
    chips +
    list
      .slice(0, 50)
      .map(
        (r) => `<div class="rate-row">
        <span>${r.date} · ${esc(r.name)}${r.room ? ` · ${esc(r.room)}` : ''}${r.dong ? ` <span class="sub">${esc(r.sgg || '')} ${esc(r.dong)}</span>` : ''}</span>
        <b>${r.soldout ? '마감' : `${Number(r.price).toLocaleString('ko-KR')}원`}</b>
        <span class="sub">${esc(r.by || '미지정')}</span>
        ${r.memo ? `<span class="sub">${esc(r.memo)}</span>` : ''}
        <button type="button" class="chip" data-del="${r.id}">삭제</button>
      </div>`,
      )
      .join('');
  $('rates-list').querySelectorAll('[data-author]').forEach((b) =>
    b.addEventListener('click', () => { ratesAuthor = b.dataset.author; renderRates(); }),
  );
  $('rates-list').querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', () => { deleteRate(b.dataset.del); renderRates(); }),
  );
}

// ── 지역 참고 시세 ──────────────────────────────────────────
let refLabel = '전국';
function loadRefInputs() {
  $('ref-label').textContent = `· ${refLabel}`;
  const ref = refFor(refLabel);
  $('ref-adr').value = ref?.adr ?? '';
  $('ref-occ').value = ref?.occ ?? '';
  $('ref-note').value = ref?.note ?? '';
}

export function initCalc() {
  for (const id of inputs) $(`c-${id}`).addEventListener('input', render);
  $('roommix-base').addEventListener('change', renderRoomMix);
  loadIvs().then((d) => { ivs = d; renderRoomMix(); });
  $('c-vat').addEventListener('change', render);
  $('c-season').addEventListener('change', render);
  $('btn-ref-save').addEventListener('click', () => {
    const adr = Number($('ref-adr').value) || null;
    const occ = Number($('ref-occ').value) || null;
    const note = $('ref-note').value.trim() || null;
    saveRef(refLabel, adr || occ || note ? { adr, occ, note } : null);
    loadRefInputs();
  });
  $('btn-ref-apply').addEventListener('click', () => {
    const adr = Number($('ref-adr').value) || 0;
    const occ = Number($('ref-occ').value) || 0;
    if (adr > 0) $('c-adr').value = adr;
    if (occ > 0) $('c-occ').value = occ;
    render();
  });
  $('btn-share-rates').addEventListener('click', async () => {
    const list = readRates();
    if (!list.length) return;
    const url = `${location.origin}${location.pathname}#share=${await encodeShare(list)}`;
    if (url.length > 15000) {
      alert('기록이 많아 링크가 너무 깁니다. 파일로 내보내기를 사용해주세요.');
      return;
    }
    await shareUrl(`숙박업 요금 기록 ${list.length}건`, url);
  });
  $('btn-share-calc').addEventListener('click', async () => {
    const rates = readRates();
    const withRates = rates.length > 0 && confirm(`요금 조사 기록 ${rates.length}건도 링크에 함께 담을까요?\n(취소하면 계산 조건만 보냅니다)`);
    const payload = { t: 'calc', label: $('calc-region-hint').textContent || '', v: currentValues() };
    if (withRates) payload.rates = rates;
    const url = `${location.origin}${location.pathname}#calc=${await encodeShare(payload)}`;
    if (url.length > 15000) {
      alert('기록이 많아 링크가 너무 깁니다. 파일로 내보내기를 사용해주세요.');
      return;
    }
    await shareUrl('숙박업 수익 계산 공유', url);
  });
  loadRefInputs();
  renderRates();
  $('btn-save-scenario').addEventListener('click', () => {
    const name = prompt('시나리오 이름', `${new Date().toLocaleDateString('ko-KR')} 후보지`);
    if (!name) return;
    const list = readScenarios();
    list.push({ name, savedAt: new Date().toISOString(), values: currentValues() });
    writeScenarios(list);
    renderScenarios();
  });
  $('btn-export').addEventListener('click', () => {
    const blob = new Blob(
      [JSON.stringify({ app: 'hotel-biz', exportedAt: new Date().toISOString(), scenarios: readScenarios(), current: currentValues(), rates: readRates(), refs: readRefs() }, null, 2)],
      { type: 'application/json' },
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `숙박업-시나리오-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('file-import').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      const incoming = Array.isArray(j.scenarios) ? j.scenarios : [];
      writeScenarios([...readScenarios(), ...incoming]);
      if (Array.isArray(j.rates)) mergeRates(j.rates);
      if (j.refs && typeof j.refs === 'object') for (const [k, v] of Object.entries(j.refs)) if (!refFor(k)) saveRef(k, v);
      if (j.current) applyValues(j.current);
      renderScenarios();
      renderRates();
      loadRefInputs();
    } catch {
      alert('가져올 수 없는 파일입니다.');
    }
    e.target.value = '';
  });
  renderScenarios();
  render();
}

/** 계산기 탭 재진입 시 기록·참고 시세 새로고침 */
export function refreshCalcExtras() {
  renderRates();
  loadRefInputs();
  render(); // 지역 분석에서 바뀐 지역의 성수기 지수 반영
}

/** 공유 링크(#calc=)로 받은 계산 조건 적용 (+ 동봉된 요금 기록 병합) */
export function applySharedCalc(data) {
  applyValues(data.v || {});
  if (data.label) $('calc-region-hint').textContent = data.label;
  if (Array.isArray(data.rates) && data.rates.length) {
    const ok = confirm(`링크에 요금 조사 기록 ${data.rates.length}건이 함께 담겨 있습니다. 이 기기에 가져올까요?`);
    if (ok) {
      const before = readRates().length;
      const after = mergeRates(data.rates.filter((r) => r && r.id && r.name)).length;
      alert(`${after - before}건을 새로 가져왔습니다. (중복 제외)`);
    }
  }
  refreshCalcExtras();
}

/** 지역 분석 → 계산기 컨텍스트 적용 */
export function applyRegionContext(ctx) {
  const hint = $('calc-region-hint');
  regionKey = ctx ? shortSidoKey(ctx.sido, ctx.sgg) : null;
  if (!ctx) { hint.textContent = ''; renderRoomMix(); return; }
  // 내가 기록한 이 지역 요금 평균을 힌트로
  const sum = ctx.sgg ? summarizeRates(readRates(), { sgg: ctx.sgg, dong: ctx.dong || undefined }) : null;
  hint.textContent =
    `· ${ctx.label}` +
    (ctx.avgRooms ? ` (지역 평균 객실 ${ctx.avgRooms}실 반영)` : '') +
    (sum ? ` · 내 기록 평균 ${sum.avg.toLocaleString('ko-KR')}원 (${sum.n}건)` : '');
  refLabel = ctx.label || '전국';
  loadRefInputs();
  renderRates();
  if (ctx.avgRooms) $('c-rooms').value = ctx.avgRooms;
  if (sum?.avg) $('c-adr').value = sum.avg;
  render();
}
