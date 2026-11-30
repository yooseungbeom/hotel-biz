// 매물 분석 탭 — DOM 오케스트레이션 (로직은 listing-lib / permit)
import { vworldKey, zoneAt, jsonp } from './vworld.mjs';
import {
  geocode, fetchBldg, toPermitBldg, fetchExpos, fetchLanduse,
  zonesFrom, nearestSchoolM, tradesNear, onbidNear, isEupMyeon, eupMyeonFromText, normalizeUnit,
} from './listing-lib.mjs';
import { judgePermits } from './permit.mjs';
import { fmtWon } from './format.mjs';

const $ = (id) => document.getElementById(id);
const SIDO_SHORT = {
  서울특별시: '서울', 부산광역시: '부산', 대구광역시: '대구', 인천광역시: '인천',
  광주광역시: '광주', 대전광역시: '대전', 울산광역시: '울산', 세종특별자치시: '세종',
  경기도: '경기', 강원특별자치도: '강원', 강원도: '강원', 충청북도: '충북', 충청남도: '충남',
  전북특별자치도: '전북', 전라북도: '전북', 전라남도: '전남', 경상북도: '경북',
  경상남도: '경남', 제주특별자치도: '제주', 제주도: '제주', 전남광주통합특별시: '전남광주',
};
const PILL = { ok: 'good', cond: 'warn', no: 'bad', unknown: 'none' };
const VERDICT_LABEL = { ok: '가능성 높음', cond: '조건부', no: '어려움', unknown: '판단불가' };

let schools = null;
let onbid = null;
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
  $('permit-rows').innerHTML = verdicts.map((v) => `
    <details class="permit-row">
      <summary style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:6px 0">
        <span class="pill ${PILL[v.verdict]}">${VERDICT_LABEL[v.verdict]}</span>
        <b>${esc(v.label)}</b>
      </summary>
      <ul class="note" style="margin:4px 0 8px 16px">${v.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    </details>`).join('');
  $('listing-result').hidden = false;
}

function judgeAndRender(bldg, unitArea, unitUse = null) {
  const verdicts = judgePermits({
    zones: ctx.zones, landuses: ctx.landuses, schoolDistM: ctx.schoolDistM,
    bldg, unitArea, unitUse, isEupMyeon: ctx.eupMyeon,
  });
  renderVerdicts(verdicts);
}

function renderBldg(rec) {
  const rows = [
    ['주용도', rec.mainPurpsCdNm], ['기타용도', rec.etcPurps], ['연면적', rec.totArea && `${rec.totArea}㎡`],
    ['층수', rec.grndFlrCnt && `지상 ${rec.grndFlrCnt}층${rec.ugrndFlrCnt ? ` / 지하 ${rec.ugrndFlrCnt}층` : ''}`],
    ['사용승인일', rec.useAprDay], ['대장종류', rec.regstrKindCdNm],
    ['위반건축물', String(rec.resViolBldYn || '').toUpperCase() === 'Y' ? '⚠️ 예' : '아니오'],
  ].filter(([, v]) => v);
  $('bldg-info').innerHTML = rows.map(([k, v]) => `<b>${k}</b> ${esc(v)}`).join(' · ');
  $('listing-bldg').hidden = false;
}

let reqSeq = 0; // 연속 조회 시 이전 비동기 결과가 덮어쓰지 않게

function useRecord(rec) {
  renderBldg(rec);
  const bldg = toPermitBldg(rec);
  const box = $('expos-pick');
  box.hidden = true;
  if (!bldg.isCollective) { judgeAndRender(bldg, null); return; }

  // 집합건물: 호 단위 전유면적·용도 필요 (도시민박 230㎡ 판정)
  judgeAndRender(bldg, null);
  box.innerHTML = `
    <span class="hint">아파트·다세대는 판정할 호를 입력하세요: </span>
    <input id="unit-dong" placeholder="동 (예: 102)" style="width:90px" />
    <input id="unit-ho" placeholder="호 (예: 301)" style="width:90px" />
    <button class="btn" id="unit-go" type="button">호 조회</button>
    <span class="note" id="unit-msg"></span>`;
  box.hidden = false;
  const load = async () => {
    const seq = ++reqSeq;
    const unit = normalizeUnit($('unit-dong').value, $('unit-ho').value);
    $('unit-msg').textContent = '조회 중…';
    const r = await fetchExpos(ctx.geo, unit.hoNm ? unit : null);
    if (seq !== reqSeq) return;
    if (r.error) { $('unit-msg').textContent = '전유부 조회 실패 — 잠시 후 다시 시도하세요.'; return; }
    if (r.needUnit) { $('unit-msg').textContent = '세대가 많은 단지입니다 — 동·호를 입력해 주세요.'; return; }
    if (!r.items.length) { $('unit-msg').textContent = '해당 호를 찾지 못했습니다 — 동·호 표기를 확인하세요.'; return; }
    const u = r.items[0];
    $('unit-msg').textContent = `${u.dongNm || ''} ${u.hoNm || ''} · 전유 ${u.area}㎡ · ${u.mainPurpsCdNm || ''}`;
    judgeAndRender(bldg, Number(u.area) || null, u.mainPurpsCdNm || null);
  };
  $('unit-go').addEventListener('click', load);
  load(); // 소규모 다세대는 동·호 없이도 바로 나옴
}

async function analyze() {
  const addr = $('listing-addr').value.trim();
  if (!addr) return;
  status('조회 중…');
  for (const id of ['listing-result', 'listing-bldg', 'listing-manual', 'listing-trades', 'listing-onbid-near']) $(id).hidden = true;
  $('listing-pick').hidden = true;
  $('expos-pick').hidden = true;

  const key = vworldKey();
  ctx = { zones: [], landuses: null, schoolDistM: null, eupMyeon: eupMyeonFromText(addr), geo: null };

  const geo = key ? await geocode(addr, key, jsonp) : null;
  if (!geo) {
    status(key ? '주소를 찾지 못했습니다 — 지번 주소로 다시 시도하거나 아래에 직접 입력하세요.'
               : '브이월드 키가 없는 환경입니다 — 아래에 건물 정보를 직접 입력하세요.');
    $('listing-manual').hidden = false;
    judgeAndRender(null, null);
    return;
  }
  ctx.geo = geo;
  ctx.eupMyeon = isEupMyeon(geo.text);
  $('listing-addr-echo').textContent = `· ${geo.text}`;

  // 병렬: 토지이용계획 / 건축물대장 / 학교
  const [landuses, bldgRes] = await Promise.all([
    fetchLanduse(geo.pnu, key, jsonp),
    fetchBldg(geo).catch(() => null),
    schools ? null : loadJson('data/schools.json').then((j) => { schools = j?.items || []; }),
  ]);
  ctx.landuses = landuses;
  ctx.zones = zonesFrom(landuses);
  if (!ctx.zones.length) {
    const z = await zoneAt(geo.lng, geo.lat, key).catch(() => null); // 폴백: 도형 조회
    if (z?.length) ctx.zones = z;
  }
  ctx.schoolDistM = nearestSchoolM(geo.lat, geo.lng, schools);
  status('');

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

  const rec0 = bldgRes?.records?.[0];
  $('septic-note').textContent = rec0 ? '' : '';

  // 실거래 (시도 파일 지연 로딩)
  const sidoFull = geo.text.split(/\s+/)[0];
  const short = SIDO_SHORT[sidoFull];
  const sgg = (geo.text.split(/\s+/).slice(1, 3).join(' ').match(/^(\S+시 \S+구|\S+[시군구])/) || [])[0] || '';
  if (short) {
    if (!tradesCache.has(short)) tradesCache.set(short, await loadJson(`data/trades/${short}.json`));
    const t = tradesCache.get(short);
    if (t?.items?.length) {
      const near = tradesNear(t.items, sgg, 10);
      if (near.list.length) {
        $('trades-hint').textContent = `· ${sgg} 최근 ${near.list.length}건${near.medianUnitPrice ? ` · ㎡당 중앙값 ${fmtWon(near.medianUnitPrice * 10000)}` : ''}`;
        $('trades-table').innerHTML =
          '<tr><th>계약월</th><th>소재지</th><th>용도</th><th>건물면적</th><th>거래금액</th><th>㎡당</th></tr>' +
          near.list.map((x) => `<tr><td>${x.ym}</td><td>${esc(`${x.dong} ${x.jibun || ''}`)}</td><td>${esc(x.use)}</td><td>${x.buildingArea ?? '-'}㎡</td><td>${fmtWon(x.amountManwon * 10000)}</td><td>${x.unitPrice ? fmtWon(x.unitPrice * 10000) : '-'}</td></tr>`).join('');
        $('listing-trades').hidden = false;
      }
    }
  }

  // 인근 공매
  if (onbid?.items) {
    const near = onbidNear(onbid.items, sgg).concat(
      onbid.items.filter((o) => o.sgg !== sgg && sgg.startsWith(o.sgg) && o.sgg));
    if (near.length) {
      $('onbid-near').innerHTML = onbidListHtml(near.slice(0, 5));
      $('listing-onbid-near').hidden = false;
    }
  }
}

// ── 공매 전체 목록 ──────────────────────────────────────────
function onbidListHtml(items) {
  return items.map((o) => `
    <div class="permit-row" style="padding:8px 0;border-top:1px solid var(--grid)">
      <div><b>${esc(o.name)}</b> <span class="pill none">${esc(o.status || o.prpt)}</span></div>
      <div class="note">감정가 ${o.apprAmt ? fmtWon(o.apprAmt) : '-'} · 최저입찰 ${o.minBid ? fmtWon(o.minBid) : '-'}
        ${o.failedCnt ? ` · 유찰 ${o.failedCnt}회` : ''} · 입찰 ${esc(o.bidBegin || '?')} ~ ${esc(o.bidEnd || '?')}
        · <a href="#" data-copy="${esc(o.no)}" title="물건관리번호 복사">${esc(o.no)}</a></div>
    </div>`).join('');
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
