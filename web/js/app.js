import { initAnalysis, regionDefaults } from './analysis.mjs';
import { initCalc, applyRegionContext, refreshCalcExtras } from './calc.mjs';
import { hideTip } from './charts.mjs';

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
const views = { analysis: 'view-analysis', map: 'view-map', calc: 'view-calc' };
let mapInited = false;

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

// ── PWA ────────────────────────────────────────────────────
// 로컬 개발에서는 SW를 끄고(캐시가 수정사항을 가림), 배포 환경에서만 등록
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    navigator.serviceWorker.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister()));
  } else {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
