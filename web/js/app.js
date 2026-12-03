import { initAnalysis, regionDefaults } from './analysis.mjs';
import { initCalc, applyRegionContext, refreshCalcExtras, applySharedCalc } from './calc.mjs';
import { hideTip } from './charts.mjs';
import { initSources } from './sources.mjs';

// ── 테마 ───────────────────────────────────────────────────
const THEME_KEY = 'hotelbiz.theme';
function applyTheme(mode) {
  if (mode === 'light' || mode === 'dark') document.documentElement.dataset.theme = mode;
  else delete document.documentElement.dataset.theme;
  document.getElementById('theme-toggle').textContent = mode === 'light' ? '라이트' : mode === 'dark' ? '다크' : '자동';
}
let theme = null;
try { theme = localStorage.getItem(THEME_KEY); } catch {}
applyTheme(theme);
document.getElementById('theme-toggle').addEventListener('click', () => {
  theme = theme === null || theme === 'auto' ? 'light' : theme === 'light' ? 'dark' : 'auto';
  try { localStorage.setItem(THEME_KEY, theme); } catch {}
  applyTheme(theme === 'auto' ? null : theme);
});

// ── 탭 ─────────────────────────────────────────────────────
const tabs = document.querySelectorAll('nav.tabs [role=tab]');
const views = { analysis: 'view-analysis', map: 'view-map', calc: 'view-calc', listing: 'view-listing' };
let mapInited = false;
let listingInited = false;

async function show(view) {
  for (const t of tabs) t.setAttribute('aria-selected', t.dataset.view === view);
  for (const [k, id] of Object.entries(views)) document.getElementById(id).hidden = k !== view;
  hideTip();
  if (view === 'map') {
    const { initMapView, resizeMap } = await import('./map.mjs');
    if (!mapInited) { mapInited = true; await initMapView(); }
    else resizeMap();
  }
  if (view === 'calc') refreshCalcExtras(); // 다른 탭에서 추가한 요금 기록 반영
  if (view === 'listing' && !listingInited) {
    listingInited = true;
    const { initListing } = await import('./listing.mjs');
    await initListing();
  }
}
for (const t of tabs) t.addEventListener('click', () => show(t.dataset.view));

document.getElementById('btn-to-calc').addEventListener('click', () => {
  applyRegionContext(regionDefaults());
  show('calc');
  window.scrollTo({ top: 0 });
});

// ── 초기화 ─────────────────────────────────────────────────
initCalc();
initAnalysis();
initSources();

// 도움말 (첫 방문 시 자동 1회 + 헤더 버튼)
document.getElementById('btn-help').addEventListener('click', () => {
  import('./placelist.mjs').then((m) => m.openGuide());
});
try {
  if (!localStorage.getItem('hotelbiz.guide.v1') && !/^#(share|calc)=/.test(location.hash)) {
    localStorage.setItem('hotelbiz.guide.v1', '1');
    import('./placelist.mjs').then((m) => m.openGuide());
  }
} catch { /* 프라이빗 모드 등 */ }

// 공유 링크로 들어온 경우: 수익 계산 조건 재현 (+ 동봉 요금 기록)
if (location.hash.startsWith('#calc=')) {
  const payload = location.hash.slice('#calc='.length);
  history.replaceState(null, '', location.pathname + location.search);
  import('./rates.mjs').then(async ({ decodePayload }) => {
    const data = await decodePayload(payload);
    if (!data || data.t !== 'calc' || !data.v) { alert('공유 링크를 읽을 수 없습니다.'); return; }
    show('calc');
    applySharedCalc(data);
    window.scrollTo({ top: 0 });
  });
}

// 공유 링크로 들어온 경우: 요금 기록 가져오기
if (location.hash.startsWith('#share=')) {
  const payload = location.hash.slice('#share='.length);
  history.replaceState(null, '', location.pathname + location.search);
  import('./rates.mjs').then(async ({ decodeShare, readRates, mergeRates }) => {
    const incoming = await decodeShare(payload);
    if (!incoming?.length) { alert('공유 링크를 읽을 수 없습니다.'); return; }
    if (!confirm(`공유받은 요금 기록 ${incoming.length}건을 이 기기에 가져올까요?`)) return;
    const before = readRates().length;
    const after = mergeRates(incoming).length;
    refreshCalcExtras();
    alert(`${incoming.length}건 중 ${after - before}건을 새로 가져왔습니다. (중복 ${incoming.length - (after - before)}건 제외)`);
    show('calc');
  });
}

// ── PWA ────────────────────────────────────────────────────
// 로컬 개발에서는 SW를 끄고(캐시가 수정사항을 가림), 배포 환경에서만 등록
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    navigator.serviceWorker.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister()));
  } else {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
