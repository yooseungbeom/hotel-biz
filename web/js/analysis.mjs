import { loadCore, loadDong, loadVisitors, loadSaturation, loadInbound, loadIvs, getAgg, sumBy } from './data.mjs';
import { shortSidoKey, ivsBrief, ivsBriefHtml, quarterCompare, ivsAboutHtml, IVS_SCOPE, korPaid, korBrief, korBriefHtml } from './ivs.mjs';
import { groupedBars, hBars, lineChart } from './charts.mjs';
import { fmtInt, fmtPct, ymKo, CATS, catLabel, scopeNote, selectedLevel } from './format.mjs';
import { judge, quantile, rankOf, TH, BAND, pillLabel } from './signals.mjs';
import { openPlaceList } from './placelist.mjs';
import { roomsDistribution, seasonIndex, demandMetrics as demandOf, hasVisitorData, maskBefore, subtractNodes } from './insights.mjs';

const ALL_CATS = CATS.map((c) => c.id);
const state = { sido: '전국', sgg: '전체', dong: '전체', cats: new Set(ALL_CATS.filter((c) => c !== 'other')) };
let regionsData = null;
let dongData = null; // 현재 시군구의 동별 집계
let visitorsData = null; // 관광공사 방문자 월 집계
let satData = null; // 포화도(객실당 숙박 수요) 시군구 집계
let ivsData = null; // 외래관광객조사 {lodging, party, q26}
export const getAnalysisState = () => ({ ...state, cats: [...state.cats] });

export async function initAnalysis() {
  const { regions, meta } = await loadCore();
  regionsData = regions;
  const banner = document.getElementById('sample-banner');
  if (!regions) {
    banner.hidden = false;
    return;
  }
  banner.hidden = true;
  loadVisitors().then((v) => {
    if (v) { visitorsData = v; render(); }
    else renderVisitors(); // 수집 전 안내 문구
  });
  loadSaturation().then((s) => {
    if (s) { satData = s; renderBoundsRule(s.bounds); render(); }
  });
  loadInbound().then((d) => renderInbound(d));
  loadIvs().then((d) => { ivsData = d; render(); });
  document.getElementById('go-visitors')?.addEventListener('click', () => {
    const c = document.getElementById('card-visitors');
    c.scrollIntoView({ behavior: 'smooth', block: 'start' });
    c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash');
  });
  const updated = document.getElementById('data-updated');
  if (meta?.generated) updated.textContent = `${meta.generated.slice(0, 10)} 기준`;

  // 시도 셀렉트
  const selSido = document.getElementById('sel-sido');
  const selSgg = document.getElementById('sel-sgg');
  const sidos = Object.keys(regions.sido || {}).sort((a, b) => a.localeCompare(b, 'ko'));
  selSido.innerHTML = ['전국', ...sidos].map((s) => `<option>${s}</option>`).join('');
  const selDong = document.getElementById('sel-dong');
  selSido.addEventListener('change', () => {
    state.sido = selSido.value;
    state.sgg = '전체';
    fillSgg();
    fillDong();
    render();
  });
  selSgg.addEventListener('change', () => {
    state.sgg = selSgg.value;
    fillDong();
    render();
  });
  selDong.addEventListener('change', () => {
    state.dong = selDong.value;
    render();
  });
  fillSgg();

  async function fillDong() {
    state.dong = '전체';
    dongData = null;
    selDong.innerHTML = '<option>전체</option>';
    if (state.sido === '전국' || state.sgg === '전체') {
      selDong.disabled = true;
      return;
    }
    const requested = `${state.sido}|${state.sgg}`;
    const d = await loadDong(state.sido, state.sgg);
    // 로드 중 지역이 바뀌었으면 무시
    if (`${state.sido}|${state.sgg}` !== requested || !d) {
      selDong.disabled = !d ? true : selDong.disabled;
      return;
    }
    dongData = d.dongs;
    const names = Object.keys(dongData).sort((a, b) => a.localeCompare(b, 'ko'));
    selDong.innerHTML = ['전체', ...names].map((s) => `<option>${s}</option>`).join('');
    selDong.disabled = false;
  }

  // 업종 칩
  const chipBox = document.getElementById('cat-chips');
  chipBox.innerHTML = '';
  for (const c of CATS) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.style.setProperty('--dot', `var(--cat-${c.id})`);
    b.setAttribute('aria-pressed', state.cats.has(c.id));
    b.innerHTML = `<span class="dot"></span>${c.label}`;
    b.addEventListener('click', () => {
      if (state.cats.has(c.id)) state.cats.delete(c.id);
      else state.cats.add(c.id);
      if (state.cats.size === 0) state.cats.add(c.id); // 최소 1개
      b.setAttribute('aria-pressed', state.cats.has(c.id));
      render();
    });
    chipBox.appendChild(b);
  }

  function fillSgg() {
    if (state.sido === '전국') {
      selSgg.innerHTML = '<option>전체</option>';
      selSgg.disabled = true;
      return;
    }
    selSgg.disabled = false;
    const sggs = Object.keys(regions.sgg || {})
      .filter((k) => k.startsWith(`${state.sido}|`))
      .map((k) => k.split('|')[1])
      .sort((a, b) => a.localeCompare(b, 'ko'));
    selSgg.innerHTML = ['전체', ...sggs].map((s) => `<option>${s}</option>`).join('');
  }

  render();
}

function currentAgg() {
  if (state.dong !== '전체' && dongData?.[state.dong]) return dongData[state.dong];
  return getAgg(regionsData, state.sido, state.sgg);
}

function render() {
  const agg = currentAgg();
  const cats = [...state.cats];
  renderSignals(agg, cats);
  renderTiles(agg, cats);
  renderYearly(agg, cats);
  renderCatMix(agg);
  renderDong(agg, cats);
  renderVisitors();
  renderRooms(agg, cats);
  renderSeason();
  renderIvsRegion();
  renderKorRegion();
}

// ── 내국인 관광객 숙박 형태 (국민여행조사 — 시·도 단위, 천 박) ──
const fmtMan = (thousand) => `${Math.round(thousand / 10).toLocaleString('ko-KR')}만 박`;
function renderKorRegion() {
  const card = document.getElementById('card-kor');
  const K = ivsData?.kor;
  if (!K) { card.hidden = true; return; }
  const nat = state.sido === '전국';
  const key = nat ? null : shortSidoKey(state.sido, state.sgg !== '전체' ? state.sgg : null);
  const node = nat ? K.nat : K.bySido?.[key];
  if (!node) { card.hidden = true; return; }
  card.hidden = false;
  const label = nat ? '전국' : key;
  setFixed('kor-r-fixed', nat ? null : scopeNote(selectedLevel(state), 'sido', key));
  const p = korPaid(node, K.types);
  const pick = (t) => p.items.find((x) => x.type === t)?.pct ?? 0;
  const yoyCls = node.yoy == null ? '' : node.yoy > 3 ? 'signal-good' : node.yoy < 0 ? 'signal-bad' : ''; // 단위 %
  document.getElementById('kor-r-tiles').innerHTML = [
    { label: `🧳 내국인 숙박량 (${K.year})`, value: fmtMan(node.total), sub: `${label} 방문 국내 숙박여행` },
    { label: '📊 전년 대비', value: node.yoy == null ? '–' : `${node.yoy > 0 ? '+' : ''}${node.yoy}%`, sub: '숙박량(박) 증감', cls: yoyCls },
    { label: '🏨 호텔 · 🛏️ 모텔', value: `${pick('호텔')}% · ${pick('모텔/여관')}%`, sub: '유료 숙박 중 비중' },
    { label: '🏡 펜션 · 콘도', value: `${pick('펜션')}% · ${pick('콘도미니엄/리조트')}%`, sub: `가족·친지집 ${p.relativeShare}%는 제외` },
  ].map((t) => `<div class="tile ${t.cls || ''}"><div class="label">${t.label}</div><div class="value">${t.value}</div><div class="sub">${t.sub}</div></div>`).join('');
  hBars(document.getElementById('chart-kor-lodge'), p.items.slice(0, 9).map((x) => ({ label: x.type.replace('콘도미니엄/리조트', '콘도·리조트').replace('자연휴양림내 숙박시설', '자연휴양림').replace('전통 한옥 숙박시설', '한옥').replace('게스트 하우스', '게스트하우스'), value: x.pct, tip: `${x.type}: ${fmtMan(x.v)} (${x.pct}%)` })), { formatV: (v) => `${v}%`, color: 'var(--cat-hotel)' });
  hBars(document.getElementById('chart-kor-party'), K.party ? K.party.map((v, i) => ({ label: K.partyCols[i], value: v })) : [], { formatV: (v) => `${v}%`, color: 'var(--seq-3)' });
  const ys = Object.keys(node.totals).sort();
  document.getElementById('kor-r-trend').innerHTML = `<thead><tr><th>${label} 내국인 숙박량</th>${ys.map((y) => `<th class="num">${y}</th>`).join('')}</tr></thead>`
    + `<tbody><tr><td>만 박</td>${ys.map((y) => `<td class="num">${Math.round(node.totals[y] / 10).toLocaleString('ko-KR')}</td>`).join('')}</tr></tbody>`;
  document.getElementById('kor-r-hint').textContent = `· ${label} · ${K.year}년 · 국민여행조사`;
  document.getElementById('kor-r-note').innerHTML = `출처: 문화체육관광부·한국문화관광연구원 「국민여행조사」(국가승인통계, KOSIS) — 만 15세 이상 국민의 국내 숙박여행을 표본 조사해 <b>여행지(시·도)별로 추정한 숙박시설 유형별 이용 총량</b>(단위 천 박을 만 박으로 표시)입니다. `
    + `${K.years[0]}~${K.year}년 각 1~12월 조사. 일행 규모는 전국 관광 숙박여행 기준(본인 포함)이라 시·도를 바꿔도 같아요. `
    + '표본 추정치라 작은 시·도·드문 유형(예: 서울 펜션)은 해마다 크게 흔들릴 수 있어요. 시·군·구 단위 값은 없습니다.';
}

// ── 외국인 관광객 숙박 형태 (외래관광객조사 — 시·도 단위) ──
const IVS_LBL = ['호텔', '친지 집', '게스트하우스', '민박·펜션', '모텔·여관', '기숙사', '콘도·리조트', '기타'];
const PARTY_LBL = ['혼자', '2명', '3명', '4명', '5명 이상'];
function renderIvsRegion() {
  const card = document.getElementById('card-ivs');
  const L = ivsData?.lodging;
  if (!L) { card.hidden = true; return; }
  const key = shortSidoKey(state.sido, state.sgg !== '전체' ? state.sgg : null);
  const nat = state.sido === '전국';
  if (!nat && (!key || !L.bySido[key])) { card.hidden = true; return; }
  card.hidden = false;
  setFixed('ivs-r-fixed', nat ? null : scopeNote(selectedLevel(state), 'sido', key));
  const Q = ivsData.q26;
  const P = ivsData.party;
  // 전국: 잠정치 보고서의 2025 전국값(숙박 상위 5종) + 원자료 전국 일행 / 시도: KOSIS 시도값 + 원자료 시도 일행
  const lodgeItems = nat
    ? Object.entries(Q?.lodging || {}).map(([k, v]) => ({ label: k.replace('게스트하우스·호스텔', '게스트하우스').replace('친척·친구 집', '친지 집'), value: v.y2025.total }))
    : L.bySido[key].all.map((v, i) => ({ label: IVS_LBL[i], value: v ?? 0, tip: v == null ? `${IVS_LBL[i]}: 그해 응답 없음` : null })).filter((x) => x.value > 0 || x.tip);
  hBars(document.getElementById('chart-ivs-lodge'), lodgeItems, { formatV: (v) => `${v}%`, color: 'var(--cat-hostel)' });
  const pr = nat ? P?.all : P?.bySido?.[key];
  hBars(document.getElementById('chart-ivs-party'), pr ? pr.party.map((v, i) => ({ label: PARTY_LBL[i], value: v })) : [], { formatV: (v) => `${v}%`, color: 'var(--seq-3)' });
  const b = nat ? null : ivsBrief(ivsData, key);
  const qc = Object.fromEntries(quarterCompare(Q?.lodging).map((r) => [r.name, r.cells[r.cells.length - 1]]));
  const vq = !nat ? Q?.visitQ3?.[key] : null;
  const tiles = nat
    ? [
        { label: '🏨 호텔 이용 (전국)', value: qc['호텔'] ? `${qc['호텔'].b}%` : '–', sub: qc['호텔'] ? `2026 ${qc['호텔'].q}분기 잠정 · 전년 ${qc['호텔'].a}%` : '' },
        { label: '🛏️ 게스트하우스 (전국)', value: qc['게스트하우스·호스텔'] ? `${qc['게스트하우스·호스텔'].b}%` : '–', sub: qc['게스트하우스·호스텔'] ? `전년 같은 분기 ${qc['게스트하우스·호스텔'].a}%` : '' },
        { label: '👤 혼자 온 여행객 (전국)', value: P?.all ? `${P.all.party[0]}%` : '–', sub: P ? `${P.year}년 원자료` : '' },
      ]
    : [
        { label: `🏨 호텔 (${L.year})`, value: b.hotel != null ? `${b.hotel}%` : '–', sub: `${key} 방문 외국인` },
        { label: '🏡 민박·펜션', value: b.minbak != null ? `${b.minbak}%` : '응답 없음', sub: b.minbakFrom ? `${b.minbakFrom.year}년 ${b.minbakFrom.v}%` : '' },
        { label: '👤 혼자 · 👥 2명', value: b.solo != null ? `${b.solo}% · ${b.pair}%` : '–', sub: b.n ? `응답자 ${b.n.toLocaleString('ko-KR')}명${b.small ? ' (표본 적음)' : ''}` : '' },
        { label: '🧭 방문율 (3분기)', value: vq ? `${vq.y2026q3}%` : '–', sub: vq ? `2026 잠정 · 전년 ${vq.y2025q3}%` : '', cls: vq ? (vq.y2026q3 > vq.y2025q3 ? 'signal-good' : vq.y2026q3 < vq.y2025q3 ? 'signal-bad' : '') : '' },
      ];
  document.getElementById('ivs-r-tiles').innerHTML = tiles
    .map((t) => `<div class="tile ${t.cls || ''} ${b?.small ? 'muted' : ''}"><div class="label">${t.label}</div><div class="value">${t.value}</div><div class="sub">${t.sub || ''}</div></div>`).join('');
  // 연도별 추이(시도) — 표
  const tr = !nat ? L.bySido[key].trend || {} : {};
  const ys = Object.keys(tr).sort();
  document.getElementById('ivs-r-trend').innerHTML = ys.length > 1
    ? `<thead><tr><th>${key} 연도별</th>${IVS_LBL.map((c) => `<th class="num">${c}</th>`).join('')}</tr></thead><tbody>${ys.map((y) => `<tr><td>${y}년</td>${tr[y].map((v) => `<td class="num">${v == null ? '–' : `${v}%`}</td>`).join('')}</tr>`).join('')}</tbody>`
    : '';
  document.getElementById('ivs-r-hint').textContent = nat ? '· 전국' : `· ${key}${state.sido === '전남광주' ? (key === '광주' ? ' (옛 광주광역시 기준)' : ' (옛 전라남도 기준 — 자치구를 고르면 광주)') : ''} · 시·도 평균`;
  document.getElementById('ivs-r-note').innerHTML = '출처: 문화체육관광부·한국문화관광연구원 「외래관광객조사」(국가승인통계). '
    + (nat ? `숙박시설은 ${Q ? '2026년 3분기 잠정치 보고서의 2025년 전국값(상위 5종)' : '—'}, ` : `숙박시설 비율은 KOSIS ${L.year}년 확정치(시·도별), `)
    + `일행 규모는 ${P?.year ?? ''}년 원자료를 조사 가중치로 직접 집계(같은 방법으로 공표치 재현 검증). 시·군구·동 단위 통계는 없어 <b>시·도 전체 평균</b>입니다. `
    + '공유숙박(에어비앤비)은 별도 항목이 없어 민박·펜션·게스트하우스·기타에 섞여 있고, 일행 수는 한 방 인원이 아닙니다.';
  document.getElementById('ivs-r-about').innerHTML = ivsAboutHtml(ivsData);
}

function renderRooms(agg, cats) {
  const box = document.getElementById('chart-rooms');
  const note = document.getElementById('rooms-note');
  const d = agg ? roomsDistribution(agg, cats) : { total: 0 };
  if (!d.total) {
    box.innerHTML = '<div class="placeholder">객실 수가 기재된 영업 숙소가 없습니다</div>';
    note.textContent = '';
    return;
  }
  hBars(box, d.rows.map((r) => ({
    label: `${r.label} ${Math.round(r.pct)}%`, value: r.n,
    color: r.id === d.mode.id ? 'var(--accent)' : 'var(--axis)',
  })), { formatV: (v) => `${v.toLocaleString('ko-KR')}곳` });
  note.textContent = `가장 흔한 규모: ${d.mode.label} (${d.mode.pct}%) · 객실 수 기재 ${d.total.toLocaleString('ko-KR')}곳 기준. ` +
    '내 매물 객실 수가 이 지역 주류 규모와 맞는지 비교해 보세요. ' +
    '(출처: 행정안전부 지방행정 인허가 데이터 — 영업 중 업소의 신고 객실 수, 실측치 아님)';
}

function renderSeason() {
  const grid = document.getElementById('season-grid');
  const hint = document.getElementById('season-hint');
  const note = document.getElementById('season-note');
  const vf = visitorsData ? visitorsFor() : null;
  const idx = vf?.node ? seasonIndex({ months: visitorsData.months, ...vf.node }) : null;
  setFixed('season-fixed', idx ? vf.fixed : null);
  if (!idx) {
    grid.innerHTML = `<div class="placeholder">${vf?.node && validMonths12(vf.node) < 12
      ? `${vf.why || '신설 행정구역'}이라 방문자 자료가 열두 달에 못 미쳐 계절성을 계산할 수 없습니다 — 자료가 쌓이면 자동으로 표시됩니다${vf.level === 'sido' ? ' (시·군·구를 고르면 끊김 없는 자료로 볼 수 있어요)' : ''}`
      : '방문자 자료가 부족해 계산할 수 없습니다'}</div>`;
    hint.textContent = '';
    note.textContent = '';
    return;
  }
  hint.textContent = `· ${vf.scope} · 연평균 = 100`;
  grid.innerHTML = idx.map((m) => `
    <div class="season-cell ${m.tier}" title="${m.month}월 지수 ${m.index}">
      <span class="m">${m.month}월</span><span class="v">${m.index}</span>
    </div>`).join('');
  const peaks = idx.filter((m) => m.tier === 'peak').map((m) => `${m.month}월`);
  const lows = idx.filter((m) => m.tier === 'low').map((m) => `${m.month}월`);
  note.textContent = `성수기(110↑): ${peaks.join('·') || '없음'} · 비수기(90↓): ${lows.join('·') || '없음'} — ` +
    `출처: 한국관광공사 관광빅데이터(KT·SKT 이동통신 기반) 외지인+외국인 방문자 ${visitorsData.months[0].replace('-', '.')}~${visitorsData.months.at(-1).replace('-', '.')} ${visitorsData.months.length}개월을 같은 달끼리 평균한 값(연평균=100). ` +
    '방문자 수는 한국관광공사가 통신사 가입자 자료로 전체를 추정한 공식 통계이고, 지수는 그 값을 그대로 나눈 것입니다(추가 보정 없음). ' +
    '현지인(그 지역에 살거나 통근·통학하는 사람)은 그 지역에서 숙박할 일이 드물다고 보고 뺐습니다(가정). 가동률·매출은 아니며, 수익 계산기의 "성수기 예상"에서 예상치로 쓸 수 있어요.';
}

/** 수익 계산기용: 현재 선택 지역의 성수기 지수 (없으면 null) */
export function currentSeasonIndex() {
  const vf = visitorsData ? visitorsFor() : null;
  if (!vf?.node) return null;
  const m = visitorsData.months;
  return { scope: vf.scope, index: seasonIndex({ months: m, ...vf.node }), from: m[0], to: m[m.length - 1], n: m.length };
}

/** 공급 측 지표 묶음 (타일·신호등 공유) */
function supplyMetrics(agg, cats) {
  const open = sumBy(agg.open, cats);
  const nowY = new Date().getFullYear();
  let closed5 = 0, opens3 = 0, closes3 = 0;
  if (agg.recent) {
    // 수집일 기준 직전 5년·3년(60·36개월) — 달력 연도 합은 연초에 창이 4년으로 줄어드는 문제가 있어 수집기가 따로 센 값을 쓴다
    closed5 = sumBy(agg.recent.closed5, cats);
    opens3 = sumBy(agg.recent.opens3, cats);
    closes3 = sumBy(agg.recent.closes3, cats);
  } else {
    // 구버전 집계 호환: 달력 연도 합
    for (let y = nowY - 4; y <= nowY; y++) closed5 += sumBy(agg.closesByYear?.[y], cats);
    for (let y = nowY - 2; y <= nowY; y++) {
      opens3 += sumBy(agg.opensByYear?.[y], cats);
      closes3 += sumBy(agg.closesByYear?.[y], cats);
    }
  }
  let sn = 0, sa = 0;
  for (const c of cats) {
    const s = agg.surv?.[c];
    if (s) { sn += s.n; sa += s.alive; }
  }
  return {
    open, closed5, opens3, closes3,
    closureRate: open + closed5 > 0 ? closed5 / (open + closed5) : null,
    survival: sn > 0 ? sa / sn : null,
    survN: sn,
    survAlive: sa,
    asOf: agg.recent?.asOf ?? null,
  };
}

/** 현재 선택 지역의 방문자 노드 (동 선택 시 시군구 자료로 대체) */
function visitorsFor() {
  if (!visitorsData) return null;
  if (state.sido === '전국') {
    // 전국 = 시·도 광역 집계의 합. 창 안에서 집계 단위가 바뀐 시·도(통합 전후가 다른 기준)가 있으면
    // 합계·비중은 그대로 두되, 전년 비교만 그 시·도를 두 해 모두에서 빼고 같은 기준끼리 한다
    const excl = Object.keys(visitorsData.sidoBreaks || {}).filter((sd) => visitorsData.sido?.[sd]);
    const yoyNode = excl.length ? subtractNodes(visitorsData.nat, excl.map((sd) => visitorsData.sido[sd])) : null;
    return { node: visitorsData.nat, scope: '전국', base: '전국', fixed: null, level: 'nat', yoyNode, yoyExcl: excl };
  }
  if (state.sgg === '전체') {
    // 시·도 값은 광역 공식 집계. 창 안에서 집계 단위가 바뀐 시·도(2026-07 전남·광주 통합)는 전환 뒤 자료만 쓴다
    const brk = visitorsData.sidoBreaks?.[state.sido] || null;
    const node = maskBefore(visitorsData.sido?.[state.sido], visitorsData.months, brk);
    const k = node ? validMonths12(node) : 0;
    const cut = !!brk && k < 12;
    const fixed = cut
      ? `⚠️ ${state.sido}는 ${ymKo(brk)}부터 시·도 집계 단위가 바뀌어(행정구역 통합) 그 뒤 ${k}개월 자료만 씁니다 — 그 전 값은 옛 시·도를 따로 센 것이라(두 지역을 오간 사람이 외지인으로 잡힘) 지금 값과 견줄 수 없어요. 전년 비교와 성수기 지수는 열두 달이 쌓이면 나오며, 시·군·구를 고르면 끊김 없는 자료로 볼 수 있습니다.`
      : null;
    return { node, scope: state.sido, base: state.sido, fixed, level: 'sido', why: cut ? '시·도 집계 단위가 바뀐 지역' : null };
  }
  let node = visitorsData.sgg?.[`${state.sido}|${state.sgg}`];
  let scope = `${state.sido} ${state.sgg}`;
  let fixed = null;
  // 신설 행정구역(2026년 화성 4개 구·인천 4개 구 등)은 신설 전 자료가 원본에도 없다 — 최근 12개월 중 자료가 있는 달 수
  const k12 = node ? validMonths12(node) : 0;
  if ((!node || k12 < 12) && state.sgg.includes(' ')) {
    const city = state.sgg.split(' ')[0];
    const pn = visitorsData.sgg?.[`${state.sido}|${city}`];
    if (pn && validMonths12(pn) === 12) {
      const why = node ? `${state.sgg}는 신설 구라 방문자 자료가 ${k12}개월뿐이어서` : `${state.sgg} 자료가 없어`;
      node = pn;
      scope = `${state.sido} ${city} 전체`;
      // 상위 시 전체 값 — 같은 시의 다른 구를 골라도 동일
      fixed = `⚠️ ${why} ${scope} 값이에요 — 같은 시의 다른 구·동·읍·면을 골라도 이 수치는 그대로예요.`;
    }
  }
  if (node && !fixed && validMonths12(node) < 12) {
    const k = validMonths12(node);
    fixed = `⚠️ ${state.sgg}는 신설 행정구역이라 방문자 자료가 ${k}개월뿐이에요 — 합계·비중은 그 ${k}개월 기준이고, 전년 비교와 성수기 지수는 열두 달이 쌓여야 나옵니다.`;
  }
  const base = scope;
  if (node && !fixed) fixed = scopeNote(selectedLevel(state), 'sgg', scope);
  if (node && state.dong !== '전체') scope += ' (시군구 단위 자료)';
  return node ? { node, scope, base, fixed, level: 'sgg' } : null;
}

/** 고정 안내 표시/숨김 (null이면 숨김) */
function setFixed(id, text) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text || '';
  el.hidden = !text;
}

/** 현재 선택 지역의 포화도 (시군구 단위, 동 선택 시 소속 시군구) */
function saturationFor() {
  if (!satData || state.sido === '전국' || state.sgg === '전체') return null;
  let e = satData.bySgg?.[`${state.sido}|${state.sgg}`];
  // 구 항목이 없거나 신설 구라 방문자 자료가 12개월 미만이면 시 전체 항목(구 합계 ÷ 시 전체 방문자)을 쓴다
  if ((!e || e.demMonths) && state.sgg.includes(' ')) {
    const city = satData.bySgg?.[`${state.sido}|${state.sgg.split(' ')[0]}`];
    if (city) e = { ...city, stay: e?.stay ?? city.stay, stayPct: e?.stayPct ?? city.stayPct, viaCity: state.sgg.split(' ')[0], stayOwn: e?.stay != null }; // 숙박 비중 지수는 구 자체 값을 유지
  }
  return e || null;
}

/** 수요 측 지표 — 자료가 있는 달만 사용(신설 행정구역 대응). insights.demandMetrics 참조 */
function demandMetrics(node) {
  return demandOf(node, visitorsData.months.length, visitorsData.months);
}
/** 화면용 수요 지표 — 전국처럼 전년 비교용 노드(yoyNode)가 따로 있으면 증감만 그 노드로 계산한다 */
function demandFor(vf) {
  const dem = vf?.node ? demandMetrics(vf.node) : null;
  if (!dem || !vf.yoyNode) return dem;
  const c = demandMetrics(vf.yoyNode);
  return { ...dem, yoy: c?.yoy ?? null, frgnYoy: c?.frgnYoy ?? null, yoyLast12: c?.last12 ?? null, prev12: c?.prev12 ?? null, yoyFrgn12: c?.frgn12 ?? null, frgnPrev12: c?.frgnPrev12 ?? null, yoyExcl: vf.yoyExcl };
}
/** 최근 12개월 가운데 방문자 자료가 있는 달 수 */
function validMonths12(node) {
  const n = visitorsData.months.length;
  let k = 0;
  for (let i = Math.max(0, n - 12); i < n; i++) if (hasVisitorData(node, i)) k += 1;
  return k;
}

// ── 신호등 순위 판정용 전국 시군구 분포 ──────────────────────
// '수원시'(시 전체)와 '수원시 장안구'(구)가 함께 있으면 시 전체 행은 중복이라 뺀다
const leafKeys = (obj) => {
  const ks = Object.keys(obj || {});
  return ks.filter((k) => !ks.some((o) => o !== k && o.startsWith(`${k} `)));
};
const MIN_OPEN_FOR_DIST = 10; // 영업 10곳 미만 시군구는 비율이 크게 흔들려 분포에서 제외
let supplyDistCache = { key: null, dist: null };
function supplyDist(cats) {
  const key = [...cats].sort().join(',');
  if (supplyDistCache.key === key) return supplyDistCache.dist;
  const closure = [], survival = [], supply = [];
  for (const k of leafKeys(regionsData?.sgg)) {
    const m = supplyMetrics(regionsData.sgg[k], cats);
    if (m.open < MIN_OPEN_FOR_DIST) continue;
    if (m.closureRate != null) closure.push(m.closureRate);
    if (m.survival != null && m.survN >= TH.survival.minN) survival.push(m.survival);
    supply.push((m.opens3 - m.closes3) / m.open);
  }
  supplyDistCache = { key, dist: { closure, survival, supply } };
  return supplyDistCache.dist;
}
// 외지인 비중 분포 — '외지인'의 뜻이 집계 단위마다 달라(시군구 밖 / 시·도 밖) 같은 단위끼리만 견준다. 전국은 견줄 대상이 없다
const outDistCache = {};
function outDist(level = 'sgg') {
  if (!visitorsData || level === 'nat') return null;
  const key = level === 'sido' ? 'sido' : 'sgg';
  if (outDistCache[key]) return outDistCache[key];
  const out = [];
  if (key === 'sido') {
    for (const [sd, node] of Object.entries(visitorsData.sido || {})) {
      const d = demandMetrics(maskBefore(node, visitorsData.months, visitorsData.sidoBreaks?.[sd]));
      if (d?.outRatio != null) out.push(d.outRatio);
    }
  } else {
    for (const k of leafKeys(visitorsData.sgg)) {
      const d = demandMetrics(visitorsData.sgg[k]);
      if (d?.outRatio != null) out.push(d.outRatio);
    }
  }
  outDistCache[key] = out;
  return out;
}
/** 외국인 방문 비중의 전국 시군구 분포 — 고정 기준(2%·0.4%)이 지금 자료에서 어느 위치인지 보여 주는 용도 */
let frgnDistCache = null;
function frgnDist() {
  if (frgnDistCache || !visitorsData) return frgnDistCache;
  frgnDistCache = leafKeys(visitorsData.sgg).map((k) => demandMetrics(visitorsData.sgg[k])?.frgnRatio).filter((x) => x != null);
  return frgnDistCache;
}

/** 판정 기준 펼침에 현재 데이터로 계산한 실제 기준값 표시 */
function renderCutoffs(dist) {
  const el = document.getElementById('sig-cutoffs');
  if (!el) return;
  const p = (v) => (v == null ? '–' : `${(v * 100).toFixed(1)}%`);
  const sp = (v) => (v == null ? '–' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`);
  const q = (a, x) => quantile(a, x);
  const rows = [];
  if (dist.closure?.length) rows.push(`폐업률 좋음 ≤ ${p(q(dist.closure, 1 - BAND.good))} · 위험 ≥ ${p(q(dist.closure, 1 - BAND.bad))} (시군구 ${dist.closure.length}곳)`);
  if (dist.survival?.length) rows.push(`5년 생존율 좋음 ≥ ${p(q(dist.survival, BAND.good))} · 위험 ≤ ${p(q(dist.survival, BAND.bad))} (${dist.survival.length}곳)`);
  if (dist.supply?.length) rows.push(`공급 급증 주의 ≥ ${sp(q(dist.supply, BAND.boom))} (${dist.supply.length}곳)`);
  if (dist.out?.length && dist.outRankOnly) rows.push(`외지인·외국인 비중: ${dist.outUnit} ${dist.out.length}곳 가운데 순위만 표시(판정 없음)`);
  else if (dist.out?.length) rows.push(`외지인·외국인 비중 좋음 ≥ ${p(q(dist.out, BAND.good))} · 위험 ≤ ${p(q(dist.out, BAND.bad))} (${dist.outUnit || '시군구'} ${dist.out.length}곳)`);
  const fd = frgnDist();
  if (fd?.length) {
    const share = (f) => `${((fd.filter(f).length / fd.length) * 100).toFixed(0)}%`;
    rows.push(`외국인 방문 비중 고정 기준: 좋음 > ${p(TH.frgn.good)}(지금 시군구의 상위 ${share((x) => x > TH.frgn.good)}) · 드묾 < ${p(TH.frgn.bad)}(하위 ${share((x) => x < TH.frgn.bad)}) (시군구 ${fd.length}곳)`);
  }
  el.innerHTML = rows.length ? `현재 데이터 기준값(선택한 업종 기준): ${rows.join(' / ')}` : '';
}

/** 판정 기준 펼침: 객실 수 미기재 업소의 유형별 상한(수집일 데이터에서 계산한 값) — 상한은 가정임을 함께 적는다 */
const BOUND_LABEL = [
  ['lodging/motel', '여관·모텔'], ['lodging/hotel', '호텔(숙박업)'], ['lodging/living', '생활숙박'], ['lodging/other', '기타 숙박업'],
  ['tourist/hotel', '관광호텔'], ['tourist/hostel', '호스텔'], ['rural/stay', '농어촌민박'], ['hanok/stay', '한옥체험'], ['foreign/urban', '도시민박'],
];
function renderBoundsRule(b) {
  const el = document.getElementById('sat-bounds-rule');
  if (!el || !b?.caps) return;
  const parts = BOUND_LABEL.filter(([k]) => b.caps[k])
    .map(([k, lb]) => `${lb} ${b.caps[k].p95}실(신고 ${b.caps[k].n.toLocaleString('ko-KR')}곳 기준)`);
  el.textContent = parts.length
    ? `오늘 데이터의 유형별 상한(신고 객실 상위 5%): ${parts.join(' · ')} · 관광펜션 30실(법정 상한). 이 상한은 '미기재 업소도 같은 유형 신고 업소의 상위 5%보다 크지 않다'는 가정입니다.`
    : '';
}


/** 신호 한 줄 아래 전국 분포 띠 — 구간 색(위험·주의·좋음) 위에 '이 지역' 위치 표시 */
function bandHtml(b) {
  if (!b || b.pos == null) return '';
  const pc = (x) => `${(x * 100).toFixed(1)}%`;
  const segs = b.segs.map((g) => `<i class="seg ${g.lv}" style="left:${pc(g.from)};width:${pc(g.to - g.from)}"></i>`).join('');
  const lvAt = (b.segs.find((g) => b.pos >= g.from && b.pos <= g.to) || {}).lv || '';
  const tip = `전국 ${b.unit || '시군구'}${b.n ? ` ${b.n}곳` : ''} 분포에서 이 지역 위치: 왼쪽 끝 ${b.left} · 오른쪽 끝 ${b.right}`;
  return `<span class="dband" role="img" aria-label="${tip} · 이 지역 ${Math.round(b.pos * 100)}번째 백분위" title="${tip}">` +
    `<span class="track">${segs}${b.range ? `<i class="rng" style="left:${pc(b.range[0])};width:${pc(Math.max(b.range[1] - b.range[0], 0.01))}"></i>` : ''}<b class="mark ${lvAt}${b.range ? ' hide' : ''}" style="left:${pc(Math.min(Math.max(b.pos, 0), 1))}"></b></span>` +
    `<span class="ends"><span>← ${b.left}</span><span>${b.right} →</span></span></span>`;
}
const SIG_ICON = { closure: '🏚️', survival: '🕐', supply: '📈', demand: '🧍', out: '🧳', frgn: '✈️', sat: '🚦', stay: '🌙' };

function renderSignals(agg, cats) {
  const box = document.getElementById('signal-box');
  if (!agg) {
    box.innerHTML = '<div class="placeholder">데이터 없음</div>';
    return;
  }
  const sup = supplyMetrics(agg, cats);
  const vf = visitorsFor();
  const dem = demandFor(vf);
  const vLevel = vf?.level || (state.sido === '전국' ? 'nat' : state.sgg === '전체' ? 'sido' : 'sgg');
  const dist = { ...supplyDist(cats), out: outDist(vLevel), outUnit: vLevel === 'sido' ? '시·도' : '시군구', outRankOnly: vLevel === 'sido' };
  renderCutoffs(dist);
  const satEntry = saturationFor();
  const res = judge({
    more: signalEvidence(sup, dem, vf, satEntry),
    closureRate: sup.closureRate,
    survival: sup.survival,
    survN: sup.survN,
    netRatio: sup.open > 0 ? (sup.opens3 - sup.closes3) / sup.open : null,
    yoy: dem?.yoy ?? null,
    // 전년 비교를 못 내는 이유: 최근 열두 달이 덜 찼거나(신설·집계 단위 변경), 최근은 찼지만 그 앞 열두 달이 덜 찬 경우
    yoyNote: !dem || dem.yoy != null ? null
      : dem.partial ? `${vf?.why || '신설 행정구역'} — 방문자 자료가 ${dem.months12}개월뿐이라 전년 비교 불가(열두 달이 쌓이면 자동 표시)`
        : `${vf?.why || '신설 행정구역'} — 그 앞 열두 달 자료가 다 차지 않아 전년 비교 불가(자료가 쌓이면 자동 표시)`,
    outRatio: dem?.outRatio ?? null,
    outNoJudge: vLevel === 'nat' ? '전국 값(시·도 광역 집계의 합)은 견줄 대상이 없어 판정하지 않습니다 — 시·도나 시·군·구를 고르면 같은 단위끼리 순위로 판정합니다' : null,
    outRankOnly: vLevel === 'sido' ? '시·도는 넓을수록 이 비중이 낮아지는 값이라(같은 시·도 안에서 오간 사람은 현지인) 순위만 보여 주고 판정에는 넣지 않습니다' : null,
    outNote: dem?.partial ? `이 지역은 최근 ${dem.months12}개월 자료 기준(다른 지역은 12개월)` : null,
    frgnRatio: dem?.frgnRatio ?? null,
    frgnYoy: dem?.frgnYoy ?? null,
    sat: (() => {
      const e = satEntry;
      if (e) return { ...e, n: satData?.poolSize ?? null, stayYm: satData?.stayYm ?? null };
      // 시군구를 골랐는데 항목이 없으면(영업 숙소·방문자 자료 없음) '시군구를 선택하면 표시'가 아니라 자료 없음으로 안내
      return satData && vLevel === 'sgg' ? { none: true } : null;
    })(),
  }, dist);
  box.innerHTML =
    `<div class="signal-head ${res.overall || ''}"><span class="signal-lamp ${res.overall || ''}"></span><span class="verdict">${res.label}</span>` +
    (dem && vf ? `<span class="hint">수요: ${vf.scope} 기준</span>` : '') +
    `</div><div class="signal-rows">` +
    res.signals
      .map((s) => {
        const lv = s.level || 'none';
        const detail = s.value ? `${s.value} — ${s.desc}` : s.desc;
        return `<div class="sig"><div class="ico ${lv}">${SIG_ICON[s.id] || '📋'}</div>` +
          `<div class="nm">${s.label}<small>${detail}</small>${bandHtml(s.band)}${s.more ? `<details class="sig-more"><summary>계산 근거</summary><div>${s.more}</div></details>` : ''}</div>` +
          `<span class="pill ${lv}">${pillLabel(s)}</span></div>`;
      })
      .join('') +
    `</div>` +
    signalFixedLine(vf) +
    signalIvsLine();
}

/**
 * 신호별 '계산 근거' — 판정에 쓴 실제 건수와 식을 그대로 적어 누구나 검산할 수 있게 한다(없는 값은 생략).
 * 공급 3종은 인허가 원본을 센 값, 수요 3종은 한국관광공사 방문자 통계(추정 통계)의 합.
 */
function signalEvidence(sup, dem, vf, sat) {
  const n = (x) => fmtInt(Math.round(x));
  const day = sup.asOf ? `${sup.asOf} 수집 기준 ` : '';
  const src = '출처: 행정안전부 지방행정 인허가 데이터(선택한 업종)';
  const ev = {};
  if (sup.closureRate != null) ev.closure = `계산: ${day}직전 5년 폐업 ${n(sup.closed5)}곳 ÷ (영업 중 ${n(sup.open)}곳 + 그 폐업 ${n(sup.closed5)}곳) = ${fmtPct(sup.closureRate)} · ${src}`;
  if (sup.survival != null) ev.survival = `계산: 5년 넘게 전에 개업한 ${n(sup.survN)}곳 가운데 5년 이상 영업한 ${n(sup.survAlive)}곳 = ${fmtPct(sup.survival)} (폐업일이 적히지 않은 폐업 건은 제외) · ${src}`;
  if (sup.open > 0) {
    const net = sup.opens3 - sup.closes3;
    ev.supply = `계산: ${day}직전 3년 신규 ${n(sup.opens3)}곳 − 폐업 ${n(sup.closes3)}곳 = ${net >= 0 ? '순증' : '순감'} ${n(Math.abs(net))}곳 ÷ 영업 중 ${n(sup.open)}곳 · ${src}`;
  }
  if (dem) {
    const scope = vf?.scope ? `${vf.scope} · ` : '';
    const stat = '한국관광공사 방문자 통계(통신사 자료로 추정한 공식 통계, 하루 단위 연인원)';
    const excl = dem.yoyExcl?.length ? ` · 집계 단위가 바뀐 ${dem.yoyExcl.join('·')}은(는) 두 해 모두에서 빼고 같은 기준끼리 비교` : '';
    if (dem.prev12 != null) ev.demand = `계산: 최근 12개월 ${n(dem.yoyLast12 ?? dem.last12)}명 ÷ 그 앞 12개월 ${n(dem.prev12)}명 − 1${excl} · ${scope}현지인+외지인+외국인 · ${stat}`;
    if (dem.outRatio != null) ev.out = `계산: 외지인+외국인 ${n(dem.out12)}명 ÷ 전체 ${n(dem.last12)}명 = ${fmtPct(dem.outRatio)} · ${scope}최근 ${dem.months12}개월 · ${stat}`;
    if (dem.frgnRatio != null) {
      ev.frgn = `계산: 외국인 ${n(dem.frgn12)}명 ÷ 전체 ${n(dem.last12)}명 = ${(dem.frgnRatio * 100).toFixed(2)}%` +
        (dem.frgnPrev12 != null ? ` · 전년 대비는 외국인 ${n(dem.yoyFrgn12 ?? dem.frgn12)}명 ÷ 그 앞 12개월 ${n(dem.frgnPrev12)}명 − 1${excl}` : '') + ` · ${scope}${stat}`;
    }
  }
  if (sat?.stay != null) {
    const ym = satData?.stayYm ? `${String(satData.stayYm).slice(0, 4)}.${String(satData.stayYm).slice(4, 6)} ` : '';
    ev.stay = `출처: 한국관광공사 관광 수요 지수 '숙박 비중' ${ym}값 ${sat.stay} 그대로(가공 없음) · 순위는 비교 시군구${satData?.poolSize ? ` ${satData.poolSize}곳` : ''} 가운데 이 값보다 낮은 곳의 비율`;
  }
  return ev;
}

/** 신호등: 수요·외국인·포화도 지표가 선택 지역보다 넓은 단위일 때 안내 (폐업률·생존율·공급은 선택 지역 그대로) */
function signalFixedLine(vf) {
  const sf = saturationFor();
  const t = vf?.fixed || (selectedLevel(state) === 'dong' && sf ? scopeNote('dong', 'sgg', `${state.sido} ${state.sgg}`) : null);
  // 신설 구는 포화도만 시 전체 값을 빌려 쓰고, 숙박 비중 지수는 구 자체 값이 있으면 그것을 쓴다
  const ownStay = !!(sf?.viaCity && sf.stayOwn);
  const viaCity = sf?.viaCity ? (ownStay ? ` 포화도는 ${state.sido} ${sf.viaCity} 전체 기준입니다(숙박 비중 지수는 이 구 자체 값).` : ` 포화도·숙박 비중은 ${state.sido} ${sf.viaCity} 전체 기준입니다.`) : '';
  const what = ownStay ? '방문자 증감·외지인·외국인 비중·포화도는' : '방문자 증감·외지인·외국인 비중·포화도·숙박 비중은';
  return t ? `<p class="nat-warn" style="margin:10px 0 0">${t.replace('이 수치는', what)}${viaCity} <small>(폐업률·생존율·공급 추세는 선택한 지역 값)</small></p>` : '';
}

/** 신호등 아래 외국인 숙박 참고 줄 — 판정 점수에는 넣지 않음 */
function signalIvsLine() {
  if (!ivsData?.lodging || state.sido === '전국') return '';
  const key = shortSidoKey(state.sido, state.sgg !== '전체' ? state.sgg : null);
  const b = ivsBrief(ivsData, key);
  const k = korBrief(ivsData.kor, key);
  if (!b && !k) return '';
  return `<p class="ivs-brief">${b ? ivsBriefHtml(b) : ''}${b && k ? '<br>' : ''}${k ? korBriefHtml(k) : ''}`
    + ` <small>· ${IVS_SCOPE} · 판정 미반영 — 아래 '외국인·내국인 관광객 숙박 형태' 카드 참고</small></p>`;
}

const fmtPeople = (v) =>
  v >= 1e8 ? `${(v / 1e8).toFixed(1)}억` : v >= 1e4 ? `${Math.round(v / 1e4).toLocaleString('ko-KR')}만` : Math.round(v).toLocaleString('ko-KR');

/** 방한 외래관광객(전국, 출입국관광통계) — 지역 선택과 무관한 공통 참고 카드 */
function renderInbound(d) {
  const card = document.getElementById('card-inbound');
  if (!d || !Array.isArray(d.total) || !d.total.some((v) => v != null)) { card.hidden = true; return; }
  card.hidden = false;
  let idx = d.total.length - 1;
  while (idx > 0 && d.total[idx] == null) idx--;
  let sum12 = 0, n12 = 0;
  for (let i = Math.max(0, idx - 11); i <= idx; i++) if (d.total[i] != null) { sum12 += d.total[i]; n12++; }
  document.getElementById('inbound-tiles').innerHTML = [
    { label: `🌏 최근월 (${d.months[idx]})`, value: fmtPeople(d.total[idx]), sub: '방한 외래관광객' },
    {
      label: '📈 전년 동월 대비',
      value: d.yoy == null ? '–' : `${d.yoy >= 0 ? '+' : ''}${(d.yoy * 100).toFixed(1)}%`,
      cls: d.yoy == null ? '' : d.yoy > TH.demandYoY.good ? 'signal-good' : d.yoy < 0 ? 'signal-bad' : '',
      sub: '전국 추세',
    },
    { label: '🧮 최근 12개월 합', value: fmtPeople(sum12), sub: `${n12}개월 자료` },
  ]
    .map((t) => `<div class="tile ${t.cls || ''}"><div class="label">${t.label}</div><div class="value">${t.value}</div><div class="sub">${t.sub || ''}</div></div>`)
    .join('');
  // 아직 공표되지 않은 달(값 없음)은 그리지 않는다 — 0으로 그리면 마지막 달이 급락한 것처럼 보인다
  const pts = d.months.map((m, i) => [m, d.total[i]]).filter(([, v]) => v != null);
  lineChart(document.getElementById('chart-inbound'), {
    labels: pts.map(([m]) => m),
    series: [{ name: '방한 외래관광객', color: 'var(--accent)', values: pts.map(([, v]) => v) }],
    formatY: fmtPeople,
  });
  document.getElementById('inbound-asof').textContent =
    `📅 자료 기준: ${ymKo(d.months[idx])}까지 — 출입국 통계는 공표가 약 1개월 늦어 오늘 기준이 아닙니다`;
}

function renderVisitors() {
  const hint = document.getElementById('visitors-hint');
  const box = document.getElementById('chart-visitors');
  const tiles = document.getElementById('visitor-tiles');
  const asof = document.getElementById('visitors-asof');
  const basisEl = document.getElementById('visitors-basis');
  if (basisEl) basisEl.hidden = true; // 자료가 있을 때만 setBasis가 다시 보여 준다(앞 지역의 문구가 남지 않게)
  if (!visitorsData) {
    hint.textContent = '';
    tiles.innerHTML = '';
    asof.hidden = true;
    box.innerHTML = '<div class="placeholder">관광공사 방문자 데이터 수집 전 — 다음 자동 수집 후 표시됩니다</div>';
    return;
  }
  const vf = visitorsFor();
  setFixed('visitors-fixed', vf?.node ? vf.fixed : null);
  document.getElementById('visitors-ok').hidden = !vf?.node || !!vf.fixed;
  if (!vf?.node) {
    hint.textContent = '';
    tiles.innerHTML = '';
    asof.hidden = true;
    box.innerHTML = '<div class="placeholder">이 지역의 방문자 자료가 없습니다</div>';
    return;
  }
  hint.textContent = `· ${vf.scope} · 월 합계(하루 단위 연인원) · 이동통신 기반 추정 통계`;
  setBasis(vf);
  asof.hidden = false;
  asof.textContent =
    `📅 자료 기준: ${ymKo(visitorsData.months[visitorsData.months.length - 1])}까지 — 이동통신 통계는 공표가 약 1개월 늦어 오늘 기준이 아닙니다`;
  // 신설 행정구역은 신설 전 달에 자료가 없다(0으로 들어옴) — 자료가 시작되는 달부터 그린다
  let from = 0;
  while (from < visitorsData.months.length - 1 && !hasVisitorData(vf.node, from)) from += 1;
  lineChart(box, {
    labels: visitorsData.months.slice(from),
    series: [
      { name: '현지인', color: 'var(--cat-motel)', values: vf.node.local.slice(from) },
      { name: '외지인', color: 'var(--cat-hotel)', values: vf.node.out.slice(from) },
      { name: '외국인', color: 'var(--cat-hostel)', values: vf.node.frgn.slice(from) },
    ],
    formatY: fmtPeople,
  });
  const dem = demandFor(vf);
  if (!dem) { tiles.innerHTML = ''; return; }
  const yoyTxt = dem.yoy == null ? '–' : `${dem.yoy >= 0 ? '+' : ''}${(dem.yoy * 100).toFixed(1)}%`;
  const yoyCls = dem.yoy == null ? '' : dem.yoy > TH.demandYoY.good ? 'signal-good' : dem.yoy < 0 ? 'signal-bad' : '';
  tiles.innerHTML = [
    `<div class="tile"><div class="label">👥 최근 ${dem.months12}개월 방문자</div><div class="value">${fmtPeople(dem.last12)}<span class="unit">명</span></div><div class="sub">현지인+외지인+외국인 · 연인원(하루에 한 번씩 셈)${dem.partial ? ` · 자료 ${dem.months12}개월(${(dem.since || '').replace('-', '.')}~)` : ''}</div></div>`,
    `<div class="tile ${yoyCls}"><div class="label">📊 전년 대비</div><div class="value">${yoyTxt}</div><div class="sub">${dem.yoy == null ? '두 해 모두 열두 달 자료가 있어야 비교' : `직전 12개월과 비교${dem.yoyExcl?.length ? ` · ${dem.yoyExcl.join('·')} 제외(집계 단위가 바뀜)` : ''}`}</div></div>`,
    `<div class="tile"><div class="label">🧳 외지인·외국인 비중</div><div class="value">${dem.outRatio == null ? '–' : fmtPct(dem.outRatio)}</div><div class="sub">${vf.level === 'sgg' ? '이 시군구 밖에서 온 방문' : vf.level === 'sido' ? '이 시·도 밖에서 온 방문' : '사는 시·도 밖으로 간 방문'} — 숙박 수요의 원천</div></div>`,
  ].join('');
}

/** 방문자 카드 아래 '이 화면 값의 집계 기준' 한 줄 — 시군구(기초)·시·도(광역)·전국(광역 합)마다 뜻이 다르다 */
function setBasis(vf) {
  const el = document.getElementById('visitors-basis');
  if (!el) return;
  const metro = visitorsData?.basis?.sido === '광역지자체 집계';
  const brks = Object.entries(visitorsData?.sidoBreaks || {});
  let t;
  if (vf.level === 'sgg') {
    t = '집계 기준: 한국관광공사 <b>기초지자체(시군구) 집계</b> — 외지인은 이 시군구에 살지도 통근·통학하지도 않는 내국인이라, 같은 시의 옆 구에서 온 사람도 외지인입니다.';
  } else if (!metro) {
    t = '⚠️ 집계 기준: 이번 수집에서 광역 집계를 받지 못해 <b>시군구 값을 더한 값</b>입니다 — 한 사람이 여러 시군구를 가면 여러 번 세어 공식 광역 값보다 큽니다(다음 수집에서 자동 복구).';
  } else if (vf.level === 'sido') {
    t = '집계 기준: 한국관광공사 <b>광역지자체(시·도) 집계</b> — 시군구 값을 더한 것이 아닙니다. 같은 시·도 안에서 오간 사람은 현지인, 다른 시·도에서 온 사람만 외지인이어서 시군구 값의 합보다 작습니다.';
  } else {
    t = `집계 기준: <b>${Object.keys(visitorsData.sido || {}).length}개 시·도 광역 집계의 합</b> — 한 사람이 하루에 두 시·도를 가면 두 번 셉니다.` +
      (brks.length ? ` ${brks.map(([sd, ym]) => `${sd}는 ${ymKo(ym)} 통합으로 집계 단위가 바뀌어`).join(', ')} 그 전후의 전국 합계는 엄밀히 같은 기준이 아닙니다(해당 시·도 몫만) — 그래서 전년 대비는 그 시·도를 두 해 모두에서 빼고 계산합니다.` : '');
  }
  el.innerHTML = t;
  el.hidden = false;
}

function renderTiles(agg, cats) {
  const box = document.getElementById('stat-tiles');
  if (!agg) {
    box.innerHTML = '<div class="tile"><div class="label">데이터 없음</div></div>';
    return;
  }
  const { open, closed5, closureRate, survival, survN: sn } = supplyMetrics(agg, cats);
  // 신호등과 같은 기준: 전국 시군구 분포 대비 상위 30% 좋음 / 하위 30% 위험
  const sd = supplyDist(cats);
  const bandCls = (g) => (g == null ? '' : g >= BAND.good ? 'signal-good' : g <= BAND.bad ? 'signal-bad' : '');
  const closureR = rankOf(sd.closure, closureRate);
  const closureG = closureR == null ? null : 1 - closureR;
  const survivalG = survival == null || sn < TH.survival.minN ? null : rankOf(sd.survival, survival);
  const closedAll = sumBy(agg.closed, cats);
  const roomsSum = sumBy(agg.roomsSum, cats);
  const roomsN = sumBy(agg.roomsN, cats);
  const avgRooms = roomsN > 0 ? roomsSum / roomsN : null;

  const tiles = [
    { label: '🏨 영업 중 숙소', value: fmtInt(open), sub: `폐업 누적 ${fmtInt(closedAll)}곳` },
    {
      label: '📉 최근 5년 폐업률', value: fmtPct(closureRate),
      sub: `5년간 ${fmtInt(closed5)}곳 폐업`,
      cls: bandCls(closureG),
    },
    {
      label: '💪 개업 후 5년 생존율', value: fmtPct(survival),
      sub: `코호트 ${fmtInt(sn)}곳 기준`,
      cls: bandCls(survivalG),
    },
    { label: '🛏️ 평균 객실 수', value: avgRooms == null ? '–' : avgRooms.toFixed(1), sub: `객실 수 기재 ${fmtInt(roomsN)}곳` },
  ];
  box.innerHTML = tiles
    .map((t) => `<div class="tile ${t.cls || ''}"><div class="label">${t.label}</div><div class="value">${t.value}</div><div class="sub">${t.sub}</div></div>`)
    .join('');
}

function renderYearly(agg, cats) {
  const elBox = document.getElementById('chart-yearly');
  if (!agg) { elBox.innerHTML = '<div class="placeholder">데이터 없음</div>'; return; }
  const nowY = new Date().getFullYear();
  const years = [];
  for (let y = nowY - 14; y <= nowY; y++) years.push(y);
  const opens = years.map((y) => sumBy(agg.opensByYear?.[y], cats));
  const closes = years.map((y) => sumBy(agg.closesByYear?.[y], cats));
  groupedBars(elBox, {
    categories: years,
    series: [
      { name: '신규 인허가', color: 'var(--cat-motel)', values: opens },
      { name: '폐업', color: 'var(--cat-hotel)', values: closes },
    ],
  });
}

function renderCatMix(agg) {
  const elBox = document.getElementById('chart-cats');
  const hint = document.getElementById('cats-tap-hint');
  const atDong = state.dong !== '전체';
  if (!agg) {
    elBox.innerHTML = '<div class="placeholder">데이터 없음</div>';
    hint.hidden = true;
    return;
  }
  if (atDong) {
    hint.className = 'tap-hint';
    hint.innerHTML = '<span class="ico">👆</span><span><b>막대를 누르면</b> 그 업종의 숙소 목록이 열립니다 — 숙소별 <b>현재 요금 확인</b>(네이버·야놀자·여기어때)과 <b>요금 기록</b>까지 바로.</span>';
    hint.hidden = false;
  } else if (state.sgg !== '전체') {
    hint.className = 'tap-hint dim';
    hint.innerHTML = '<span class="ico">💡</span><span>동·읍·면까지 선택하면 막대를 눌러 <b>숙소 목록·요금 기록</b>을 쓸 수 있어요.</span>';
    hint.hidden = false;
  } else {
    hint.hidden = true;
  }
  const items = CATS
    .map((c) => ({
      label: c.label,
      value: agg.open?.[c.id] || 0,
      color: `var(--cat-${c.id})`,
      onClick: atDong
        ? () => openPlaceList({ sido: state.sido, sgg: state.sgg, dong: state.dong, cat: c.id })
        : undefined,
    }))
    .filter((i) => i.value > 0)
    .sort((a, b) => b.value - a.value);
  hBars(elBox, items, { formatV: (v) => `${v.toLocaleString('ko-KR')}곳` });
}

function renderDong(agg, cats) {
  const card = document.getElementById('card-dong');
  const elBox = document.getElementById('chart-dong');
  if (state.dong !== '전체') {
    // 동 단위에서는 동별 비교 차트가 의미 없음
    card.hidden = true;
    return;
  }
  if (!agg || !agg.dong) {
    card.hidden = state.sido === '전국' || state.sgg === '전체';
    if (!card.hidden) elBox.innerHTML = '<div class="placeholder">시군구를 선택하면 표시됩니다</div>';
    return;
  }
  card.hidden = false;
  const items = Object.entries(agg.dong)
    .map(([d, byCat]) => ({
      label: d,
      value: sumBy(byCat, cats),
      tip: `<div class="t">${d}</div>` + CATS.filter((c) => byCat[c.id]).map((c) => `<div class="row"><span class="swatch" style="background:var(--cat-${c.id})"></span>${c.label} <b style="margin-left:auto">${byCat[c.id]}곳</b></div>`).join(''),
    }))
    .filter((i) => i.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
  hBars(elBox, items, { formatV: (v) => `${v.toLocaleString('ko-KR')}곳` });
}

/** 계산기에 넘길 지역 컨텍스트 */
export function regionDefaults() {
  const agg = currentAgg();
  const cats = [...state.cats];
  if (!agg) return null;
  const roomsSum = sumBy(agg.roomsSum, cats);
  const roomsN = sumBy(agg.roomsN, cats);
  const parts = [state.sido === '전국' ? '전국' : state.sido, state.sgg !== '전체' && state.sgg, state.dong !== '전체' && state.dong].filter(Boolean);
  return {
    label: parts.join(' '),
    avgRooms: roomsN > 0 ? Math.round(roomsSum / roomsN) : null,
    sido: state.sido !== '전국' ? state.sido : null,
    sgg: state.sgg !== '전체' ? state.sgg : null,
    dong: state.dong !== '전체' ? state.dong : null,
  };
}
