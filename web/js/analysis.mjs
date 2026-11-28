import { loadCore, loadDong, getAgg, sumBy } from './data.mjs';
import { groupedBars, hBars } from './charts.mjs';
import { fmtInt, fmtPct, CATS, catLabel } from './format.mjs';

const ALL_CATS = CATS.map((c) => c.id);
const state = { sido: '전국', sgg: '전체', dong: '전체', cats: new Set(ALL_CATS.filter((c) => c !== 'other')) };
let regionsData = null;
let dongData = null; // 현재 시군구의 동별 집계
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
  renderTiles(agg, cats);
  renderYearly(agg, cats);
  renderCatMix(agg);
  renderDong(agg, cats);
}

function renderTiles(agg, cats) {
  const box = document.getElementById('stat-tiles');
  if (!agg) {
    box.innerHTML = '<div class="tile"><div class="label">데이터 없음</div></div>';
    return;
  }
  const open = sumBy(agg.open, cats);
  const closedAll = sumBy(agg.closed, cats);
  // 최근 5년 폐업 수
  const nowY = new Date().getFullYear();
  let closed5 = 0;
  for (let y = nowY - 4; y <= nowY; y++) closed5 += sumBy(agg.closesByYear?.[y], cats);
  const closureRate = open + closed5 > 0 ? closed5 / (open + closed5) : null;
  // 5년 생존율
  let sn = 0, sa = 0;
  for (const c of cats) {
    const s = agg.surv?.[c];
    if (s) { sn += s.n; sa += s.alive; }
  }
  const survival = sn > 0 ? sa / sn : null;
  const roomsSum = sumBy(agg.roomsSum, cats);
  const roomsN = sumBy(agg.roomsN, cats);
  const avgRooms = roomsN > 0 ? roomsSum / roomsN : null;

  const tiles = [
    { label: '영업 중 숙소', value: fmtInt(open), sub: `폐업 누적 ${fmtInt(closedAll)}곳` },
    {
      label: '최근 5년 폐업률', value: fmtPct(closureRate),
      sub: `5년간 ${fmtInt(closed5)}곳 폐업`,
      cls: closureRate == null ? '' : closureRate > 0.25 ? 'signal-bad' : closureRate < 0.12 ? 'signal-good' : '',
    },
    {
      label: '개업 후 5년 생존율', value: fmtPct(survival),
      sub: `코호트 ${fmtInt(sn)}곳 기준`,
      cls: survival == null ? '' : survival > 0.75 ? 'signal-good' : survival < 0.55 ? 'signal-bad' : '',
    },
    { label: '평균 객실 수', value: avgRooms == null ? '–' : avgRooms.toFixed(1), sub: `객실 수 기재 ${fmtInt(roomsN)}곳` },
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
  if (!agg) { elBox.innerHTML = '<div class="placeholder">데이터 없음</div>'; return; }
  const items = CATS
    .map((c) => ({ label: c.label, value: agg.open?.[c.id] || 0, color: `var(--cat-${c.id})` }))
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
  };
}
