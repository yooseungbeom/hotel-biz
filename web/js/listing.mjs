// 매물 분석 탭 — DOM 오케스트레이션 (로직은 listing-lib / permit)
import { vworldKey, zoneAt, jsonp } from './vworld.mjs';
import {
  geocode, fetchBldg, toPermitBldg, fetchLanduse,
  zonesFrom, nearestSchool, tradesNear, onbidNear, isEupMyeon, eupMyeonFromText, onbidAddress, onbidBidLabel, fairPriceRange, fetchLandInfo,
  fetchPermits, permitPipeline, fetchStores, sidosNear, licensedNear, ivsFor, nearestStations,
  fetchSeptic, PERMIT_EXPIRY_NOTE, ruralNearFor,
} from './listing-lib.mjs';
import { loadMapIndex, loadMapSido, loadIvs } from './data.mjs';
import { quarterCompare, ivsBrief, ivsBriefHtml, ivsAboutHtml, IVS_SCOPE, korBrief, korBriefHtml, korPaid } from './ivs.mjs';
import { judgePermits, BIZ_OPTIONS, filterVerdicts, USE_OPTIONS, summarizeVerdicts, linkLaws, ordinanceFor, residentialDistance, ORD_SEARCH_RADIUS, lawWatchNote } from './permit.mjs';
import { fmtEokManwon } from './format.mjs';
import { openLocation } from './locmap.mjs';

const $ = (id) => document.getElementById(id);
const SIDO_SHORT = {
  서울특별시: '서울', 부산광역시: '부산', 대구광역시: '대구', 인천광역시: '인천',
  광주광역시: '전남광주', 대전광역시: '대전', 울산광역시: '울산', 세종특별자치시: '세종',
  경기도: '경기', 강원특별자치도: '강원', 강원도: '강원', 충청북도: '충북', 충청남도: '충남',
  전북특별자치도: '전북', 전라북도: '전북', 전라남도: '전남광주', 경상북도: '경북',
  경상남도: '경남', 제주특별자치도: '제주', 제주도: '제주', 전남광주통합특별시: '전남광주',
};
const PILL = { ok: 'good', cond: 'warn', no: 'bad', unknown: 'none' };
const VERDICT_LABEL = { ok: '가능성 높음', cond: '조건부', no: '어려움', unknown: '판단불가' };
const BIZ_ICON = { motel: '🛏️', living: '🏢', hostel: '🏨', urbanstay: '🏠', ruralstay: '🌾' };
const HEADLINE = {
  ok: '가능성 있는 업종이 있어요',
  cond: '조건을 따져봐야 해요',
  no: '숙박업 인허가가 어려워 보여요',
  unknown: '판단할 정보가 부족해요',
};

let schools = null;
let onbid = null;
let ruralDongs; // 동 지역 농어촌민박 색인(rural-dongs.json) — 어촌 등 동 지역 농어촌 판단의 실데이터 근거
let lawWatch; // 법령·조례 자동 대조 결과(lawwatch.json) — 조례가 개정됐으면 판정을 낮추고 카드에 알린다
const lawWatchMap = () => (lawWatch?.ordinances ? { ordinances: Object.fromEntries(lawWatch.ordinances.map((o) => [o.name, o])) } : null);
function renderLawWatch() {
  const el = $('law-watch-note');
  if (!el) return;
  const n = lawWatchNote(lawWatch);
  el.textContent = n.text;
  el.className = n.level === 'warn' ? 'nat-warn' : 'chart-note';
  el.hidden = false;
}
const tradesCache = new Map();
let ctx = {}; // 마지막 조회 컨텍스트 (수동입력 재판정용)

async function loadJson(path) {
  try {
    const r = await fetch(path);
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function status(msg) {
  const el = $('listing-status');
  el.hidden = !msg;
  el.textContent = msg || '';
}

function renderVerdicts(verdicts) {
  const { best, counts } = summarizeVerdicts(verdicts);
  const parts = [['ok', '가능'], ['cond', '조건부'], ['no', '어려움'], ['unknown', '판단불가']]
    .filter(([k]) => counts[k]).map(([k, l]) => `${l} ${counts[k]}`);
  $('permit-head').innerHTML = `
    <div class="signal-head ${PILL[best]}">
      <span class="signal-lamp ${PILL[best]}"></span>
      <span class="verdict">${HEADLINE[best]}</span>
      <span class="hint">${parts.join(' · ')}</span>
    </div>`;
  $('permit-rows').innerHTML = verdicts.map((v, i) => {
    const main = v.blockers.filter((b) => b.level === v.verdict);
    const sub = main.length ? `원인: ${[...new Set(main.map((b) => b.cat))].join(' · ')}` : '주요 요건 충족 — 직접 확인할 항목이 있어요';
    return `
    <div class="permit">
      <div class="sig">
        <span class="ico ${PILL[v.verdict]}">${BIZ_ICON[v.biz] || '🏠'}</span>
        <span class="nm">${esc(v.label)}<small>${esc(sub)}</small></span>
        <span class="pill ${PILL[v.verdict]}">${VERDICT_LABEL[v.verdict]}</span>
        <button class="basis-btn ${PILL[v.verdict]}" type="button" aria-expanded="false" aria-controls="basis-${i}">${BASIS_BTN[v.verdict]}</button>
      </div>
      <div class="basis" id="basis-${i}" hidden>${basisHtml(v)}</div>
    </div>`;
  }).join('');
  $('listing-result').hidden = false;
}

const BASIS_BTN = { ok: '판단 근거', cond: '조건 보기', no: '불가 원인', unknown: '부족한 정보' };
const MAIN_TITLE = { cond: '조건부인 이유', no: '불가 원인', unknown: '확인하지 못한 정보' };

function basisHtml(v) {
  const main = v.blockers.filter((b) => b.level === v.verdict);
  const other = v.blockers.filter((b) => b.level !== v.verdict);
  const blockTexts = new Set(v.blockers.map((b) => b.text));
  const passes = v.reasons.filter((r) => !blockTexts.has(r));
  const item = (b, cls) => `<li class="${cls}"><span class="cat">${esc(b.cat)}</span>${linkLaws(esc(b.text))}</li>`;
  let html = '';
  if (main.length) {
    html += `<div class="basis-sec"><h4 class="${PILL[v.verdict]}">${MAIN_TITLE[v.verdict]}</h4><ul>${main.map((b) => item(b, PILL[v.verdict])).join('')}</ul></div>`;
  }
  if (other.length) {
    html += `<div class="basis-sec"><h4>함께 따져볼 조건</h4><ul>${other.map((b) => item(b, PILL[b.level])).join('')}</ul></div>`;
  }
  if (passes.length) {
    html += `<div class="basis-sec"><h4>확인된 사항</h4><ul>${passes.map((r) => `<li class="pass">${linkLaws(esc(r))}</li>`).join('')}</ul></div>`;
  }
  html += `<div class="basis-sec"><h4>직접 확인할 항목</h4><ul class="checks">${v.checks.map((c) => `<li>${linkLaws(esc(c))}</li>`).join('')}</ul></div>`;
  return html;
}

let lastVerdicts = null;

/** 상업지역 매물: 이격거리 조례가 있는 지역이면 브이월드 용도지역 도형으로 가장 가까운 주거지역 경계까지 거리 측정 */
async function fetchResDist(geo, key, c) {
  // 상업지역 세분(중심·일반·근린·유통)별 규정 가운데 거리로 판정하는 것만 — 숙박 금지·거리 미규정 지역은 측정하지 않는다
  const os = c.zones.filter((z) => /상업/.test(z))
    .map((z) => ordinanceFor(c.region, c.eupMyeon === true, z))
    .filter((o) => o && !o.none && !o.ban && !o.undef);
  if (!os.length) return null;
  const R = Math.max(...os.map((o) => ORD_SEARCH_RADIUS(o)));
  const dLat = R / 110540, dLng = R / (111320 * Math.cos((geo.lat * Math.PI) / 180));
  const box = `BOX(${geo.lng - dLng},${geo.lat - dLat},${geo.lng + dLng},${geo.lat + dLat})`;
  const j = await jsonp(`https://api.vworld.kr/req/data?service=data&request=GetFeature&data=LT_C_UQ111&key=${key}&domain=${location.hostname}` +
    `&geomFilter=${encodeURIComponent(box)}&size=1000&format=json&crs=EPSG:4326&columns=uname,ag_geom`, 10000);
  if (j?.response?.status === 'ERROR') return null;
  const feats = j?.response?.result?.featureCollection?.features || [];
  return { ...residentialDistance(geo.lng, geo.lat, feats), radius: R };
}

function judgeAndRender(bldg, unitArea, unitUse = null) {
  ctx.lastJudge = { bldg, unitArea, unitUse };
  lastVerdicts = judgePermits({
    zones: ctx.zones, landuses: ctx.landuses, schoolDistM: ctx.schoolDistM,
    nearSchool: ctx.nearSchool, kinderIncluded: !!schools?.some((s) => s.kind === 'kinder'),
    bldg, unitArea, unitUse, isEupMyeon: ctx.eupMyeon, septic: ctx.septic,
    region: ctx.region, resDist: ctx.resDist, ruralNear: ctx.ruralNear, lawWatch: lawWatchMap(),
  });
  renderLawWatch();
  renderVerdicts(filterVerdicts(lastVerdicts, $('listing-biz').value));
}

const fmtDay = (d) => (/^\d{8}$/.test(String(d)) ? `${String(d).slice(0, 4)}.${String(d).slice(4, 6)}` : d);

function renderBldg(rec) {
  const viol = String(rec.resViolBldYn || '').toUpperCase() === 'Y';
  const kpis = [
    ['주용도', rec.mainPurpsCdNm || rec.etcPurps],
    ['연면적', rec.totArea && `${Number(rec.totArea).toLocaleString('ko-KR')}㎡`],
    ['층수', rec.grndFlrCnt && `지상 ${rec.grndFlrCnt}${rec.ugrndFlrCnt ? ` · 지하 ${rec.ugrndFlrCnt}` : ''}`],
    ['사용승인', fmtDay(rec.useAprDay)],
    ['세부 용도', rec.etcPurps && rec.etcPurps !== rec.mainPurpsCdNm ? rec.etcPurps : null],
    ['위반건축물', viol ? '⚠️ 있음' : '없음', viol ? 'neg' : ''],
  ].filter(([, v]) => v);
  $('bldg-info').innerHTML = kpis.map(([l, v, cls]) =>
    `<div class="kpi"><div class="l">${l}</div><div class="v ${cls || ''}" title="${esc(v)}">${esc(v)}</div></div>`).join('');
  $('listing-bldg').hidden = false;
}

// ── 토지 · 개별공시지가 (사실 데이터: 국토부 공시) ────────────
const signPct = (p) => `${p > 0 ? '+' : ''}${p.toFixed(1)}%`;
function renderLand(s) {
  if (!s) { $('listing-land').hidden = true; return; }
  const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
  const kpis = [
    [`공시지가 (${s.year}.${String(s.month).padStart(2, '0')}.01 기준)`, `${won(s.price)}/㎡`],
    ['토지 면적', s.area && `${s.area.toLocaleString('ko-KR')}㎡ (${(s.area / 3.3058).toFixed(0)}평)`],
    ['공시지가 총액', s.total && fmtEokManwon(s.total)],
    [s.yoy ? `전년(${s.yoy.year}) 대비` : null, s.yoy && signPct(s.yoy.pct), s.yoy && (s.yoy.pct >= 0 ? 'pos' : 'neg')],
    [s.longer ? `${s.longer.year}년 대비` : null, s.longer && signPct(s.longer.pct), s.longer && (s.longer.pct >= 0 ? 'pos' : 'neg')],
    ['지목', s.jimok],
    ['도로 접면', s.road, s.road === '맹지' ? 'neg' : ''],
    ['이용 상황', s.use],
    ['지형', s.terrain],
  ].filter(([l, v]) => l && v);
  $('land-kpis').innerHTML = kpis.map(([l, v, cls]) =>
    `<div class="kpi"><div class="l">${esc(l)}</div><div class="v ${cls || ''}" title="${esc(v)}">${esc(v)}</div></div>`).join('');
  const warn = $('land-warn');
  warn.hidden = s.road !== '맹지';
  warn.textContent = '⚠️ 맹지(도로에 접하지 않은 땅)로 조사돼 있습니다 — 건축법 제44조상 대지는 도로에 2m 이상 접해야 건축할 수 있어 신축·증축·용도변경 허가가 제한될 수 있습니다. 진입로(통행권) 확보 여부를 확인하세요.';
  $('land-source').innerHTML = `ℹ️ 출처: 국토교통부 개별공시지가·토지특성(브이월드 제공), ${s.year}년 ${s.month}월 1일 기준 공시값.`
    + (s.total ? ' 공시지가 총액 = ㎡당 공시지가 × 토지 면적(토지특성 조사 면적).' : '')
    + ' 공시지가는 세금·부담금 산정 기준이라 시세(실거래가)와 다릅니다 — 시세는 아래 실거래 카드를 보세요.'
    + (s.history.length > 1 ? ` 공시 이력 ${s.history[0].year}~${s.year}년.` : '');
  $('land-hint').textContent = s.area ? `· 이 필지 ${s.area.toLocaleString('ko-KR')}㎡` : '';
  $('listing-land').hidden = false;
}

// ── 주변 숙박시설 건축 인허가(공급 예정) — 사실 데이터: 세움터 인허가 ──
const day8 = (d) => (/^\d{8}$/.test(String(d || '').trim()) ? `${String(d).slice(0, 4)}.${String(d).slice(4, 6)}.${String(d).slice(6, 8)}` : '–');
const shortPlc = (p) => String(p || '').split(/\s+/).slice(-2).join(' ').replace(/번지$/, '');
function renderPermits(p, geo) {
  if (!p || p.error) { $('listing-permits').hidden = true; return; }
  const pl = permitPipeline(p.items);
  const dong = String(geo.text || '').split(/\s+/).find((t) => /[동리가]$/.test(t) && !/[시군구]$/.test(t)) || '같은 법정동';
  const started = pl.pending.filter((x) => x.stage === '착공').length;
  const kpis = [
    ['신축 공급 예정 (사용승인 전)', `${pl.pending.length}건`, pl.pending.length ? 'neg' : ''],
    ['그중 착공', `${started}건`],
    ['예정 연면적 합계 (신축)', pl.pendingArea ? `${Math.round(pl.pendingArea).toLocaleString('ko-KR')}㎡` : '–'],
    ['신축 준공', `${pl.done.length}건`],
    ['기존 건물 변경 (용도변경·증축 등)', `${pl.changes.length}곳`],
  ];
  $('permits-kpis').innerHTML = kpis.map(([l, v, cls]) =>
    `<div class="kpi"><div class="l" title="${esc(l)}">${esc(l)}</div><div class="v ${cls || ''}">${esc(v)}</div></div>`).join('');
  const rows = [...pl.pending, ...pl.done.map((d) => ({ ...d, stage: '준공' })), ...pl.changes.map((c) => ({ ...c, stage: '변경' }))].slice(0, 15);
  $('permits-table').innerHTML = rows.length
    ? `<thead><tr><th>단계</th><th>구분</th><th>위치</th><th class="num">연면적</th><th>허가일</th><th>착공·준공일</th></tr></thead><tbody>${rows.map((r) => `
      <tr><td><span class="stage ${r.stage}">${r.stage}</span></td><td>${esc(r.archGbCdNm || '')}${r.count > 1 ? ` ×${r.count}` : ''}</td>
      <td title="${esc(r.platPlc || '')}">${esc(shortPlc(r.platPlc))}${r.bldNm && !/^\s*$/.test(r.bldNm) ? ` <small>${esc(String(r.bldNm).slice(0, 18))}</small>` : ''}</td>
      <td class="num">${r.stage === '변경' ? `<small>건물 전체 ${r.totArea ? Math.round(r.totArea).toLocaleString('ko-KR') : '?'}㎡</small>` : r.totArea ? `${Math.round(r.totArea).toLocaleString('ko-KR')}㎡` : '–'}</td>
      <td>${day8(r.archPmsDay)}</td><td>${r.stage === '준공' ? day8(r.useAprDay) : r.stage === '착공' ? day8(r.realStcnsDay) : '–'}</td></tr>`).join('')}</tbody>`
    : '';
  $('permits-hint').textContent = `· ${dong} · 최근 3년`;
  $('permits-source').innerHTML = `ℹ️ 출처: 국토교통부 건축HUB 건축인허가(세움터) — ${esc(dong)}의 인허가 ${Number(p.scanned || 0).toLocaleString('ko-KR')}건(갱신일 ${day8(p.from)}~${day8(p.to)}) 중 주용도 '숙박시설'(일반·생활·관광숙박 포함) ${p.items.length}건.`
    + ` 신축 공급 예정 = 신축 허가·착공 후 아직 사용승인이 없는 건(${PERMIT_EXPIRY_NOTE}).`
    + ' 용도변경·증축·대수선은 건물 일부(호실)일 수 있어 공급 면적에 넣지 않았고, 표의 면적은 건물 전체 연면적입니다.'
    + (p.truncated ? ' ⚠️ 인허가가 매우 많은 동이라 최근 2,000건까지만 확인했습니다.' : '')
    + (rows.length ? '' : ' 이 동에서는 최근 3년간 숙박시설 인허가가 없습니다.');
  $('listing-permits').hidden = false;
}

// ── 주변 인허가 숙박시설 — 사실 데이터: 행정안전부 지방행정 인허가(지도 데이터 재사용) ──
const LIC_TYPES = [
  ['urban', '도시민박 (외국인관광 · 공유숙박)'],
  ['motel', '모텔 (여관·여인숙)'],
  ['hotel', '호텔'],
  ['hostel', '호스텔'],
  ['living', '생활숙박'],
  ['stay', '한옥체험·농어촌민박·관광펜션'],
  ['other', '기타 숙박업'],
];
async function loadLicensed(geo) {
  const index = await loadMapIndex();
  const names = sidosNear(index, geo.lat, geo.lng, 1000);
  if (!names.length) return null;
  const sets = await Promise.all(names.map((n) => loadMapSido(n)));
  const r = licensedNear(sets, geo.lat, geo.lng, { sgg: geo.sgg || null });
  return r && { ...r, generated: index.generated };
}
// ── 역 접근성 — 국가철도공단 도시·광역철도 역사 좌표, 직선거리 ──
let stationsData;
const WALK_M_PER_MIN = 67; // 시속 4km
function renderStations(st, geo) {
  if (!st?.rows) { $('listing-station').hidden = true; return; }
  const near = nearestStations(geo.lat, geo.lng, st, { k: 3, maxM: 3000 });
  const fmtD = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${m}m`);
  $('station-kpis').innerHTML = near.length
    ? near.map((s, i) => `<div class="kpi"><div class="l" title="${esc(s.lines.join(' · '))}">${i === 0 ? '가장 가까운 역' : `${i + 1}번째`} · ${esc(s.lines.slice(0, 2).join('·'))}${s.lines.length > 2 ? ` 외 ${s.lines.length - 2}` : ''}</div>`
      + `<div class="v">${esc(s.name)} ${fmtD(s.distM)}</div><div class="l">도보 약 ${Math.max(1, Math.round(s.distM / WALK_M_PER_MIN))}분 (직선)</div></div>`).join('')
    : '<div class="kpi"><div class="l">반경 3km</div><div class="v">도시·광역철도역 없음</div></div>';
  $('station-hint').textContent = near.length ? `· 반경 3km 안 가까운 ${near.length}곳` : '· 반경 3km';
  $('station-source').innerHTML = `ℹ️ 출처: 국가철도공단 「전국도시철도역사정보표준데이터」(${esc(st.asOf)} 파일, 레일포털) — 지하철·광역철도 역사 대표 좌표와 매물 좌표의 <b>직선거리</b>입니다. `
    + `도보 시간은 직선거리를 시속 4km로 나눈 <b>참고치</b>라 실제 길(횡단보도·출구 위치)로는 더 걸려요. <b>KTX·일반철도 전용역은 이 데이터에 없어</b> 포함되지 않습니다.`;
  $('listing-station').hidden = false;
}

function renderLicensed(r) {
  if (!r) { $('listing-licensed').hidden = true; return; }
  const n = (x) => (x || 0).toLocaleString('ko-KR');
  const [r1, r2] = r.radii;
  const opened = Object.values(r.opened12).reduce((a, b) => a + b, 0);
  const closed = Object.values(r.closed12).reduce((a, b) => a + b, 0);
  const kpis = [
    [`영업 중 (반경 ${r1}m)`, `${n(r.total[r1])}곳`],
    [`영업 중 (반경 ${r2 / 1000}km)`, `${n(r.total[r2])}곳`],
    [`도시민박 (반경 ${r1}m)`, `${n(r.open[r1].urban)}곳${r.open[r1].urban ? ` · 건물 ${n(r.urbanSites500)}곳` : ''}`],
    [`최근 12개월 신규 (${r2 / 1000}km)`, `${n(opened)}곳`, opened > closed ? 'neg' : ''],
    [`최근 12개월 폐업 (${r2 / 1000}km)`, `${n(closed)}곳`],
  ];
  $('licensed-kpis').innerHTML = kpis.map(([l, v, cls]) =>
    `<div class="kpi"><div class="l" title="${esc(l)}">${esc(l)}</div><div class="v ${cls || ''}">${esc(v)}</div></div>`).join('');
  const rows = LIC_TYPES.filter(([k]) => r.open[r2][k] || r.opened12[k] || r.closed12[k]);
  $('licensed-table').innerHTML = rows.length
    ? `<thead><tr><th>업종</th><th class="num">${r1}m</th><th class="num">${r2 / 1000}km</th><th class="num">신규 12개월</th><th class="num">폐업 12개월</th></tr></thead><tbody>${rows.map(([k, l]) => `
      <tr><td><span class="lic-sw" style="background:var(--cat-${k})"></span>${esc(l)}</td><td class="num">${n(r.open[r1][k])}</td><td class="num">${n(r.open[r2][k])}</td>
      <td class="num">${n(r.opened12[k])}</td><td class="num">${n(r.closed12[k])}</td></tr>`).join('')}</tbody>`
    : '';
  const asOf = r.generated ? r.generated.slice(0, 10) : '최신';
  $('licensed-hint').textContent = `· 매물 반경 ${r1}m · ${r2 / 1000}km`;
  $('licensed-source').innerHTML = `ℹ️ 출처: 행정안전부 지방행정 인허가 데이터(숙박업·관광숙박업·외국인관광 도시민박업·한옥체험업·농어촌민박업·관광펜션업), ${esc(asOf)} 수집본 — 매물 좌표에서 직선거리로 센 업소 수입니다.`
    + ` 도시민박은 에어비앤비 등으로 합법 영업하려면 등록해야 하는 업종이라 공유숙박 공급을 보여주지만, 미등록 숙소는 빠져 있고 가격·예약률 정보는 없습니다.`
    + ` 같은 건물의 여러 호실이 따로 등록되는 경우가 많아 '건물'은 같은 좌표를 한 곳으로 센 값입니다.`
    + ` 신규 = 인허가일이 ${esc(r.since)} 이후(지금 상태 무관), 폐업 = 폐업일이 그 이후인 곳.`
    + (r.noCoordSgg ? ` ⚠️ 같은 시군구에 좌표가 등록되지 않은 영업 중 업소 ${n(r.noCoordSgg)}곳은 거리를 잴 수 없어 빠졌습니다.` : '')
    + (rows.length ? '' : ` 반경 ${r2 / 1000}km 안에 인허가 숙박시설이 없습니다.`);
  $('listing-licensed').hidden = false;
}

// ── 외국인 관광객 숙박 형태 — 국가승인통계 외래관광객조사(설문, 시도 단위) ──
const IVS_SHORT = ['호텔', '친지 집', '게스트하우스·호스텔', '민박·펜션', '모텔·여관', '기숙사·연수원', '콘도·리조트', '기타'];
const PARTY_COLS = ['혼자', '2명', '3명', '4명', '5명 이상'];
const PARTY_LODGE = ['호텔', '게스트하우스/호스텔', '민박/펜션', '모텔/여관'];
function renderIvs(data, geo) {
  const s = ivsFor(data?.lodging, geo.sido, geo.sgg);
  if (!s) { $('listing-ivs').hidden = true; return; }
  const L = data.lodging;
  const pct = (v) => (v == null ? '–' : `${v}%`);
  const trend = L.bySido[s.sido]?.trend || {};
  const years = Object.keys(trend).sort();
  const first = years[0];
  const delta = (i) => (first && first !== String(L.year) && trend[first]?.[i] != null && s.all[i] != null
    ? ` <small>(${first}년 ${trend[first][i]}%)</small>` : '');
  $('ivs-kpis').innerHTML = [0, 2, 3, 4].map((i) =>
    `<div class="kpi"><div class="l">${IVS_SHORT[i]}</div><div class="v">${pct(s.all[i])}${delta(i)}</div></div>`).join('');
  const rows = [
    ...years.filter((y) => y !== String(L.year)).map((y) => [`전체 ${y}년`, trend[y], 'color:var(--text-2)']),
    [`전체 ${L.year}년`, s.all, 'font-weight:600'],
    ...Object.entries(s.trip).map(([n, a]) => [`${n} (${L.year})`, a]),
    ...Object.entries(s.nat || {}).map(([n, a]) => [`${n} (${L.year})`, a]),
  ];
  $('ivs-table').innerHTML = `<thead><tr><th>구분</th>${IVS_SHORT.map((c) => `<th class="num">${c}</th>`).join('')}</tr></thead><tbody>${rows.map(([n, a, st]) =>
    `<tr${st ? ` style="${st}"` : ''}><td>${esc(n)}</td>${a.map((v) => `<td class="num">${pct(v)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  // 일행 규모 (원자료 자체 집계)
  const P = data.party;
  const ps = P?.bySido?.[s.sido];
  const prow = (label, arr, st) => `<tr${st ? ` style="${st}"` : ''}><td>${esc(label)}</td>${arr.map((v) => `<td class="num">${pct(v)}</td>`).join('')}</tr>`;
  if (ps) {
    const lodgeRows = PARTY_LODGE.filter((k) => P.byLodging?.[k]).map((k) => prow(`전국 · ${k} 이용객`, P.byLodging[k].party));
    $('ivs-party-title').hidden = false;
    $('ivs-party-title').innerHTML = `👥 <b>일행 규모</b> (본인 포함, ${P.year}년) — 1인실·2인실 수요를 가늠하는 참고값`;
    $('ivs-party').innerHTML = `<thead><tr><th>구분</th>${PARTY_COLS.map((c) => `<th class="num">${c}</th>`).join('')}</tr></thead><tbody>`
      + prow(`${s.sido}에서 숙박한 외국인 (${ps.n.toLocaleString('ko-KR')}명)`, ps.party, 'font-weight:600')
      + (ps.partyIndep ? prow('　그중 개별여행·에어텔', ps.partyIndep) : '')
      + lodgeRows.join('') + '</tbody>';
  } else { $('ivs-party-title').hidden = true; $('ivs-party').innerHTML = ''; }
  // 전국 최신 동향 (분기 잠정치) — 같은 분기 전년 대비
  const Q = data.q26;
  if (Q) {
    const vq = Q.visitQ3?.[s.sido];
    const sgn = (d, unit) => (d == null ? '' : ` <small style="color:var(--text-2)">(${d > 0 ? '+' : ''}${d}${unit})</small>`);
    const qrow = (label, r, unit, fmt) => `<tr><td>${esc(label)}</td>${r.cells.map((c) => `<td class="num" title="2025년 ${c.q}분기 ${c.a ?? '–'}${unit === 'p' ? '%' : '명'}">${fmt(c.b)}${sgn(c.d, unit)}</td>`).join('')}</tr>`;
    const nq = Q.quarters.length;
    const rows = [
      ...quarterCompare(Q.lodging).map((r) => qrow(`${r.name} 이용`, r, 'p', (v) => `${v}%`)),
      ...quarterCompare(Q.tripType).filter((r) => r.name !== '에어텔').map((r) => qrow(r.name, r, 'p', (v) => `${v}%`)),
      ...quarterCompare({ '평균 동반자 수(본인 제외)': Q.companionCount }).map((r) => qrow(r.name, r, '명', (v) => `${v}명`)),
    ];
    $('ivs-q26-title').hidden = false;
    $('ivs-q26-title').innerHTML = `📈 <b>전국 최신 동향</b> — 2026년 1~${nq}분기 잠정치 (괄호 = 2025년 같은 분기 대비)`
      + (vq ? ` · <b>${esc(s.sido)} 방문율</b> 3분기 ${vq.y2025q3}% → ${vq.y2026q3}%` : '');
    $('ivs-q26').innerHTML = `<thead><tr><th>전국</th>${Q.quarters.map((q) => `<th class="num">2026 ${q}분기</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody>`;
  } else { $('ivs-q26-title').hidden = true; $('ivs-q26').innerHTML = ''; }
  $('ivs-hint').textContent = `· ${s.sido} · ${years.length > 1 ? `${years[0]}~` : ''}${L.year}년`;
  $('ivs-source').innerHTML = `ℹ️ 출처: 문화체육관광부·한국문화관광연구원 「외래관광객조사」(국가승인통계) — 숙박시설 비율은 KOSIS 공표값, 일행 규모는 ${P?.year ?? ''}년 원자료(관광지식정보시스템)를 조사 가중치로 직접 집계한 값입니다(같은 방법으로 KOSIS 숙박시설 비율을 17개 시·도 모두 그대로 재현해 검증).`
    + ` 이 매물·동네가 아니라 <b>${esc(s.sido)}을(를) 방문한 외국인 전체 평균</b>이에요.`
    + ' 에어비앤비 같은 공유숙박은 따로 나뉘지 않아 민박·펜션, 게스트하우스, 기타 등에 섞여 있습니다.'
    + ' 일행 수는 한 방에 묵은 인원이 아닙니다(4명 일행이 2인실 2개를 쓸 수 있음) — 객실 유형별 예약 비율은 공개 통계가 없습니다. 단체여행은 일행이 수십 명이라 개별여행 행을 함께 봐 주세요.'
    + (s.missing.length ? ` '–'는 그해 이 시·도 표에 없는 유형(응답 없음)입니다.` : '')
    + (Q ? ` 2026년 동향은 「2026년 외래관광객조사 3분기 결과(잠정치)」 보고서의 <b>전국</b> 값입니다 — 잠정치에는 시·도별 숙박시설 표가 없어 시·도 숙박 비율은 2025년 확정치가 최신이며, 2026년 확정치는 2027년 5월 말 공표 예정입니다.` : '')
    + (ps && ps.n < 100 ? ` ⚠️ 이 시·도는 응답자가 ${ps.n}명뿐이라 비율이 크게 흔들릴 수 있습니다.` : '')
    + (s.nat ? ' 국적별 행은 표본이 큰 주요 방문 시·도에서만 보여줍니다.' : ' 이 시·도는 국적별 표본이 작아 국적별 비율은 생략했습니다.');
  $('listing-ivs').hidden = false;
  // 내국인(국민여행조사) — 같은 시·도의 유료 숙박 구성과 숙박량 추이
  const K = data.kor;
  const kn = K?.bySido?.[s.sido];
  if (kn) {
    const kp = korPaid(kn, K.types);
    const ys = Object.keys(kn.totals).sort();
    $('ivs-kor-title').hidden = false;
    $('ivs-kor-title').innerHTML = `🧳 <b>내국인 숙박</b> (국민여행조사 ${K.year}) — ${esc(s.sido)} 방문 국내 숙박여행 <b>${Math.round(kn.total / 10).toLocaleString('ko-KR')}만 박</b>`
      + `${kn.yoy != null ? ` (전년 ${kn.yoy > 0 ? '+' : ''}${kn.yoy}%)` : ''} · 가족·친지집 ${kp.relativeShare}% 제외한 유료 숙박 구성`;
    $('ivs-kor').innerHTML = `<thead><tr>${kp.items.slice(0, 6).map((x) => `<th class="num">${esc(x.type.replace('콘도미니엄/리조트', '콘도·리조트').replace('게스트 하우스', '게스트하우스'))}</th>`).join('')}</tr></thead>`
      + `<tbody><tr style="font-weight:600">${kp.items.slice(0, 6).map((x) => `<td class="num">${x.pct}%</td>`).join('')}</tr></tbody>`
      + `<tfoot><tr><td colspan="6" style="font-size:12px;color:var(--text-2)">숙박량 추이(만 박): ${ys.map((y) => `${y} ${Math.round(kn.totals[y] / 10).toLocaleString('ko-KR')}`).join(' → ')}</td></tr></tfoot>`;
  } else { $('ivs-kor-title').hidden = true; $('ivs-kor').innerHTML = ''; }
  // 맨 위 요약 배지 — 아래 카드까지 내리지 않아도 보이게
  const badge = $('listing-ivs-badge');
  const bf = ivsBrief(data, s.sido);
  const kf = korBrief(data.kor, s.sido);
  badge.innerHTML = bf ? `${ivsBriefHtml(bf)}${kf ? `<br>${korBriefHtml(kf)}` : ''} <small>· ${IVS_SCOPE} · 각 연도 1~12월 조사 — 아래 '관광객이 묵은 숙박시설' 카드</small>` : '';
  $('ivs-about').innerHTML = ivsAboutHtml(data);
  $('ivs-fixed').textContent = `⚠️ ${s.sido} 전체 값이에요 — 같은 ${s.sido} 안이면 어느 매물·동네를 넣어도 이 수치는 그대로예요. (2026 동향 표는 전국 값)`;
  $('ivs-fixed').hidden = false;
  badge.hidden = !bf;
}

// ── 반경 상권 — 사실 데이터: 소상공인 상가(상권)정보 ──
function renderStores(s) {
  if (!s || s.error) { $('listing-stores').hidden = true; return; }
  const kpis = [
    ['전체 상가', `${s.total.toLocaleString('ko-KR')}곳`],
    ['숙박업소', `${s.lodging.toLocaleString('ko-KR')}곳`],
    ['음식점·카페', `${s.food.toLocaleString('ko-KR')}곳`],
  ];
  $('stores-kpis').innerHTML = kpis.map(([l, v]) => `<div class="kpi"><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div></div>`).join('');
  const mix = {};
  for (const x of s.lodgingList || []) mix[x.kind || '기타'] = (mix[x.kind || '기타'] || 0) + 1;
  const mixTxt = Object.entries(mix).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)} <b>${n}</b>`).join(' · ');
  $('stores-mix').innerHTML = s.lodging ? `🛏️ 숙박업소 구성: ${mixTxt}` : '🛏️ 반경 안에 등록된 숙박업소가 없습니다.';
  const ym = s.stdrYm && /^\d{6}$/.test(s.stdrYm) ? `${s.stdrYm.slice(0, 4)}년 ${Number(s.stdrYm.slice(4))}월` : '최신';
  $('stores-hint').textContent = `· 매물 반경 ${s.radius}m`;
  $('stores-source').innerHTML = `ℹ️ 출처: 소상공인시장진흥공단 상가(상권)정보 ${ym} 기준 — 매물 좌표 반경 ${s.radius}m 안 사업장 수(직선거리). 사업자 등록·현장조사 기반이라 최근 개·폐업은 늦게 반영될 수 있습니다.`;
  $('listing-stores').hidden = false;
}

let septicSeq = 0;
async function renderSeptic() {
  const el = $('septic-info');
  if (!ctx.geo) { el.hidden = true; return; }
  const seq = ++septicSeq;
  el.hidden = false;
  el.className = 'lst-septic';
  el.textContent = '🚽 오수정화시설(정화조) 조회 중…';
  const r = await fetchSeptic(ctx.geo);
  if (seq !== septicSeq) return;
  el.className = `lst-septic ${r.state}`;
  el.textContent = `🚽 ${r.text}`;
  // 정화조 사실을 판단 근거(확인된 사항·직접 확인할 항목)에도 반영
  ctx.septic = r.state === 'sewer' || r.state === 'has' ? r : null;
  const lj = ctx.lastJudge;
  if (ctx.septic && lj?.bldg) judgeAndRender(lj.bldg, lj.unitArea, lj.unitUse);
}

function useRecord(rec) {
  ctx.totArea = Number(rec.totArea) || null;
  renderBldg(rec);
  renderSeptic(rec);
  // 숙박 매물 중심 — 집합건물(아파트 등)의 호별 조회는 하지 않음(사용자 결정 2026-12-01)
  judgeAndRender(toPermitBldg(rec), null);
}

async function analyze() {
  const addr = $('listing-addr').value.trim();
  if (!addr) return;
  status('조회 중…');
  for (const id of ['listing-result', 'listing-bldg', 'listing-land', 'listing-manual', 'listing-trades', 'listing-permits', 'listing-station', 'listing-licensed', 'listing-ivs', 'listing-stores', 'listing-onbid-near', 'listing-loc', 'listing-ivs-badge']) $(id).hidden = true;
  $('listing-addr-echo').textContent = ''; // 이전 검색 주소 잔상 제거
  $('listing-pick').hidden = true;
  $('expos-pick').hidden = true;

  const key = vworldKey();
  ctx = { zones: [], landuses: null, schoolDistM: null, eupMyeon: eupMyeonFromText(addr), geo: null };

  const geo = key ? await geocode(addr, key, jsonp) : null;
  if (!geo) {
    status(key ? '주소를 찾지 못했습니다 — 지번(동·번지)이 맞는지, 또는 도로명 주소(…로·…길 번호)로 다시 시도하거나 아래에 직접 입력하세요.'
               : '브이월드 키가 없는 환경입니다 — 아래에 건물 정보를 직접 입력하세요.');
    $('listing-manual').hidden = false;
    judgeAndRender(null, null);
    return;
  }
  ctx.geo = geo;
  $('listing-loc').hidden = false;
  ctx.eupMyeon = isEupMyeon(geo.text);
  $('listing-addr-echo').textContent = `· ${geo.road ? `${geo.road} → 지번 ` : ''}${geo.text}`;
  if (geo.renamedFrom) status(`ℹ️ 입력 주소(${geo.renamedFrom})는 행정구역 개편 전 표기라, 같은 지번의 현재 주소(${geo.text})로 조회했습니다.`);

  // 병렬: 토지이용계획 / 건축물대장 / 학교 / 토지특성·공시지가(판정과 무관 — 도착하는 대로 표시)
  const pnu = geo.pnu;
  fetchLandInfo(pnu, key, jsonp).then((s) => { if (ctx.geo?.pnu === pnu) renderLand(s); });
  fetchPermits(geo).then((p) => { if (ctx.geo?.pnu === pnu) renderPermits(p, geo); }).catch(() => {});
  fetchStores(geo).then((s) => { if (ctx.geo?.pnu === pnu) renderStores(s); }).catch(() => {});
  loadLicensed(geo).then((r) => { if (ctx.geo?.pnu === pnu) renderLicensed(r); }).catch(() => {});
  (stationsData !== undefined ? Promise.resolve(stationsData) : loadJson('data/stations.json').then((j) => (stationsData = j)))
    .then((st) => { if (ctx.geo?.pnu === pnu) renderStations(st, geo); });
  loadIvs()
    .then((d) => { if (ctx.geo?.pnu === pnu) renderIvs(d, geo); });
  const [landuses, bldgRes] = await Promise.all([
    fetchLanduse(geo.pnu, key, jsonp),
    fetchBldg(geo).catch(() => null),
    schools ? null : loadJson('data/schools.json').then((j) => { schools = j?.items || []; }),
    ruralDongs !== undefined ? null : loadJson('data/rural-dongs.json').then((j) => { ruralDongs = j; }),
    lawWatch !== undefined ? null : loadJson('data/lawwatch.json').then((j) => { lawWatch = j; }),
  ]);
  ctx.landuses = landuses;
  ctx.zones = zonesFrom(landuses);
  if (!ctx.zones.length) {
    const z = await zoneAt(geo.lng, geo.lat, key).catch(() => null); // 폴백: 도형 조회
    if (z?.length) ctx.zones = z;
  }
  ctx.nearSchool = nearestSchool(geo.lat, geo.lng, schools);
  ctx.schoolDistM = ctx.nearSchool?.distM ?? null;
  ctx.region = { sido: geo.sido || '', sgg: geo.sgg || '' };
  ctx.ruralNear = ruralNearFor(ruralDongs, SIDO_SHORT[geo.sido], geo.sgg, geo.dong);
  ctx.resDist = await fetchResDist(geo, key, ctx).catch(() => null);
  status(geo.renamedFrom ? `ℹ️ 입력 주소(${geo.renamedFrom})는 행정구역 개편 전 표기라, 같은 지번의 현재 주소(${geo.text})로 조회했습니다.` : '');

  if (!bldgRes || !bldgRes.records.length) {
    status('건축물대장을 찾지 못했습니다 — 매물 광고의 건물 정보를 직접 입력하세요.');
    $('listing-manual').hidden = false;
    judgeAndRender(null, null);
  } else if (bldgRes.needPick) {
    const box = $('listing-pick');
    const sel = document.createElement('select');
    sel.innerHTML = bldgRes.records.map((r, i) =>
      `<option value="${i}">${esc(`${r.dongNm || r.bldNm || `${i + 1}번`} · ${r.mainPurpsCdNm || ''} · ${r.totArea || '?'}㎡`)}</option>`).join('');
    box.innerHTML = '<span class="hint">한 지번에 건물이 여러 동입니다 — 판정할 동 선택: </span>';
    box.appendChild(sel);
    box.hidden = false;
    sel.addEventListener('change', () => useRecord(bldgRes.records[sel.value]));
    useRecord(bldgRes.records[0]);
  } else {
    useRecord(bldgRes.records[0]);
  }

  // 실거래 (시도 파일 지연 로딩, 시군구 코드로 매칭)
  const short = SIDO_SHORT[geo.sido];
  const sggLabel = geo.sgg || geo.sido;
  if (short) {
    if (!tradesCache.has(short)) tradesCache.set(short, await loadJson(`data/trades/${short}.json`));
    const t = tradesCache.get(short);
    if (t?.items?.length) {
      const near = tradesNear(t.items, geo.sigunguCd, 10);
      if (near.list.length) {
        $('trades-hint').textContent = `· ${sggLabel}`;
        // ㎡당가는 건물 통거래로 확인된('일반') 거래만 — 집합(객실 단위 분양) 거래는 면적이 작아 ㎡당가가 수배로 튐
        const allHere = tradesNear(t.items, geo.sigunguCd, Infinity).list;
        const wholeNear = tradesNear(t.items.filter((x) => x.buildingType === '일반'), geo.sigunguCd, Infinity);
        const whole = wholeNear.list;
        const unitCnt = allHere.filter((x) => x.buildingType === '집합').length;
        const unknownCnt = allHere.length - whole.length - unitCnt;
        const fair = fairPriceRange(whole, ctx.totArea);
        $('trades-kpis').innerHTML = [
          ['건물 통거래', `${whole.length}건`],
          ['객실 단위(집합) 거래', `${unitCnt}건${unknownCnt ? ` · 유형 미상 ${unknownCnt}건` : ''}`],
          ['통거래 ㎡당 중앙값', wholeNear.medianUnitPrice ? fmtEokManwon(wholeNear.medianUnitPrice * 10000) : '통거래 없음 — 비교 불가'],
        ].map(([l, v]) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div></div>`).join('') +
          (fair ? `<div class="kpi fair"><div class="l">주변 실거래 ㎡당가 × 이 건물 연면적 환산 · 같은 시군구 건물 통거래 ${fair.n}건</div>` +
            `<div class="v">${fmtEokManwon(fair.mid * 10000)}</div>` +
            `<div class="range">범위 ${fmtEokManwon(fair.low * 10000)} ~ ${fmtEokManwon(fair.high * 10000)} (하위 25% ~ 상위 25%)</div>` +
            `<p class="basis-note">ℹ️ <b>근거</b>: 국토교통부 상업업무용 부동산 매매 실거래가 — ${esc(sggLabel)} 숙박시설 건물 통거래 ${fair.n}건(계약 ${(fair.from || '').replace('-', '.')} ~ ${(fair.to || '').replace('-', '.')}, 해제 거래·호 단위 거래 제외)의 ㎡당 가격 분포 × 건축물대장 연면적 ${ctx.totArea.toLocaleString('ko-KR')}㎡.<br>` +
            `<b>가정</b>: 같은 시군구 숙박 건물은 ㎡당 가격이 비슷하다고 보고 환산 — 토지 면적·입지·노후도·영업 상태 차이는 반영되지 않은 <b>환산값</b>입니다.</p></div>` : '');
        $('trades-table').innerHTML =
          '<tr><th>계약</th><th>유형</th><th>소재지</th><th class="num">건물면적</th><th class="num">거래금액</th><th class="num">㎡당</th></tr>' +
          near.list.map((x) => `<tr><td>${x.ym.replace('-', '.')}</td><td>${x.buildingType === '일반' ? '건물 통거래' : x.buildingType === '집합' ? '객실 단위' : '미상'}</td><td>${esc(x.dong)}</td><td class="num">${x.buildingArea != null ? `${x.buildingArea.toLocaleString('ko-KR')}㎡` : '–'}</td><td class="num">${fmtEokManwon(x.amountManwon * 10000)}</td><td class="num">${x.unitPrice ? fmtEokManwon(x.unitPrice * 10000) : '–'}</td></tr>`).join('') +
          (whole.length ? '' : `<tr><td colspan="6" class="note">이 시군구엔 숙박 <b>건물 통거래</b>가 아직 없습니다 — 위 거래는 리조트·분양형 숙박의 객실 단위 거래라 건물 매입가 비교에 쓰지 않습니다.</td></tr>`);
        const yms = [...new Set(t.items.map((x) => x.ym))].sort();
        const latest = yms[yms.length - 1];
        $('trades-source').innerHTML = 'ℹ️ <b>출처</b>: 국토교통부 상업업무용 부동산 매매 실거래가(신고 기준, 해제 거래 제외) · 용도 "숙박"만 · 지번 일부는 원자료에서 가려져 있음<br>' +
          `📅 수집 범위: 계약 ${yms[0].replace('-', '.')} ~ ${latest.replace('-', '.')} · ${String(t.updated || '').slice(0, 10)} 갱신 — ` +
          `거래 신고는 계약 후 30일 안에 하므로(부동산거래신고법) 최근 달(${latest.replace('-', '.')})은 아직 덜 집계됐을 수 있고, 매일 자동 수집으로 채워집니다.`;
        $('listing-trades').hidden = false;
      }
    }
  }

  // 인근 공매
  if (onbid?.items) {
    const near = onbidNear(onbid.items, geo.sido, geo.sgg);
    if (near.length) {
      $('onbid-near').innerHTML = onbidListHtml(near.slice(0, 5));
      $('listing-onbid-near').hidden = false;
    }
  }
}

// ── 공매 전체 목록 ──────────────────────────────────────────
function onbidListHtml(items) {
  return items.map((o) => {
    const ratio = o.apprAmt && o.minBid ? Math.round((o.minBid / o.apprAmt) * 100) : null;
    return `
    <div class="ob-item">
      <div class="ob-top">
        <span class="ob-name">${esc(o.name)}</span>
        <span class="pill none">${esc(o.status || o.prpt)}</span>
        ${onbidAddress(o.name, o.emd) ? `<button class="loc-btn" type="button" data-loc-addr="${esc(onbidAddress(o.name, o.emd))}" data-loc-title="${esc(o.name)}">📍 위치 보기</button>` : ''}
      </div>
      <div class="ob-prices">
        <span>감정가 <b>${o.apprAmt ? fmtEokManwon(o.apprAmt) : '–'}</b></span>
        <span class="min">최저입찰 <b>${o.minBid ? fmtEokManwon(o.minBid) : '–'}</b>${ratio ? ` (${ratio}%)` : ''}</span>
      </div>
      <div class="ob-meta">
        ${o.failedCnt ? `<span>유찰 ${o.failedCnt}회</span>` : ''}
        <span>${esc(onbidBidLabel(o))}</span>
        <a href="#" data-copy="${esc(o.no)}" title="물건관리번호 복사">${esc(o.no)}</a>
      </div>
    </div>`;
  }).join('');
}

function renderOnbidAll() {
  if (!onbid?.items) { $('onbid-all').innerHTML = '<p class="note">공매 데이터가 아직 없습니다.</p>'; return; }
  const sido = $('onbid-sido').value;
  const sgg = $('onbid-sgg').value;
  let items = onbid.items;
  if (sido) items = items.filter((o) => o.sido === sido);
  if (sgg) items = items.filter((o) => o.sgg === sgg);
  $('onbid-all').innerHTML = onbidListHtml(items.slice(0, 50)) +
    (items.length > 50 ? `<p class="note">외 ${items.length - 50}건 — 지역 필터로 좁혀보세요.</p>` : '');
}

function initOnbidFilters() {
  if (!onbid?.items) return;
  $('onbid-updated').textContent = `· ${onbid.items.length}건 · ${String(onbid.updated).slice(0, 10)} 기준`;
  const sidos = [...new Set(onbid.items.map((o) => o.sido).filter(Boolean))].sort();
  $('onbid-sido').innerHTML = '<option value="">전체</option>' + sidos.map((s) => `<option>${esc(s)}</option>`).join('');
  const refreshSgg = () => {
    const sido = $('onbid-sido').value;
    const sggs = [...new Set(onbid.items.filter((o) => !sido || o.sido === sido).map((o) => o.sgg).filter(Boolean))].sort();
    $('onbid-sgg').innerHTML = '<option value="">전체</option>' + sggs.map((s) => `<option>${esc(s)}</option>`).join('');
  };
  refreshSgg();
  $('onbid-sido').addEventListener('change', () => { refreshSgg(); renderOnbidAll(); });
  $('onbid-sgg').addEventListener('change', renderOnbidAll);
}

export async function initListing() {
  $('listing-biz').innerHTML = BIZ_OPTIONS.map((o) => `<option value="${o.id}">${esc(o.label)}</option>`).join('');
  $('listing-biz').addEventListener('change', () => {
    if (lastVerdicts) renderVerdicts(filterVerdicts(lastVerdicts, $('listing-biz').value));
  });
  $('manual-use').innerHTML = USE_OPTIONS.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
  $('permit-rows').addEventListener('click', (e) => {
    const btn = e.target.closest('.basis-btn');
    if (!btn) return;
    const panel = document.getElementById(btn.getAttribute('aria-controls'));
    const open = panel.hidden;
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', open);
  });
  $('listing-go').addEventListener('click', analyze);
  $('listing-addr').addEventListener('keydown', (e) => { if (e.key === 'Enter') analyze(); });
  $('manual-go').addEventListener('click', () => {
    const bldg = {
      mainUse: $('manual-use').value,
      totArea: Number($('manual-area').value) || null,
      floors: Number($('manual-floors').value) || null,
      violation: false,
      isCollective: false,
    };
    judgeAndRender(bldg, Number($('manual-area').value) || null);
  });
  $('listing-loc').addEventListener('click', () => {
    const g = ctx.geo;
    if (!g) return;
    openLocation({ title: '분석한 매물', sub: g.text, lat: g.lat, lng: g.lng });
  });
  $('view-listing').addEventListener('click', (e) => {
    const b = e.target.closest('[data-loc-addr]');
    if (!b) return;
    const addr = b.dataset.locAddr;
    const key = vworldKey();
    openLocation({
      title: b.dataset.locTitle,
      sub: addr,
      resolve: async () => {
        if (!key) return null;
        const g = await geocode(addr, key, jsonp);
        return g ? { lat: g.lat, lng: g.lng } : null;
      },
    });
  });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-copy]');
    if (!a) return;
    e.preventDefault();
    navigator.clipboard?.writeText(a.dataset.copy).then(() => { a.textContent = '복사됨 ✓'; setTimeout(() => { a.textContent = a.dataset.copy; }, 1200); });
  });
  onbid = await loadJson('data/onbid.json');
  initOnbidFilters();
  renderOnbidAll();
}
