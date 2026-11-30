// 위치 보기 팝업 — 매물·공매 물건 위치를 작은 지도로 표시
import { loadMapLibre, baseStyle } from './maplibre-loader.mjs';

let overlay = null;
let map = null;
let marker = null;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function ensureOverlay() {
  if (overlay) return overlay;
  overlay = document.createElement('div');
  overlay.className = 'loc-backdrop';
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="loc-modal" role="dialog" aria-modal="true" aria-labelledby="loc-title">
      <div class="loc-head">
        <div class="loc-titles"><h3 id="loc-title"></h3><p class="loc-sub" id="loc-sub"></p></div>
        <button type="button" class="loc-close" aria-label="닫기">✕</button>
      </div>
      <div class="loc-map" id="loc-map"><div class="placeholder">지도를 불러오는 중…</div></div>
      <div class="loc-foot" id="loc-foot"></div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeLocation(); });
  overlay.querySelector('.loc-close').addEventListener('click', closeLocation);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !overlay.hidden) closeLocation(); });
  return overlay;
}

export function closeLocation() {
  if (!overlay) return;
  overlay.hidden = true;
  document.body.style.overflow = '';
}

/**
 * 위치 팝업 열기.
 * @param {{title:string, sub?:string, lat?:number, lng?:number, resolve?:() => Promise<{lat:number,lng:number}|null>}} opt
 *   좌표를 모르면 resolve(지오코딩)로 지연 조회
 */
export async function openLocation(opt) {
  ensureOverlay();
  overlay.querySelector('#loc-title').textContent = opt.title || '위치';
  overlay.querySelector('#loc-sub').textContent = opt.sub || '';
  overlay.querySelector('#loc-foot').innerHTML = '';
  overlay.hidden = false;
  document.body.style.overflow = 'hidden';

  let pos = Number.isFinite(opt.lat) && Number.isFinite(opt.lng) ? { lat: opt.lat, lng: opt.lng } : null;
  if (!pos && opt.resolve) {
    overlay.querySelector('#loc-foot').textContent = '주소로 위치를 찾는 중…';
    pos = await opt.resolve().catch(() => null);
  }
  const box = overlay.querySelector('#loc-map');
  if (!pos) {
    box.innerHTML = '<div class="placeholder">이 주소의 위치를 찾지 못했어요.<br>주소가 지번까지 적혀 있지 않거나, 이 화면 주소에서 지오코딩을 쓸 수 없는 경우입니다.</div>';
    overlay.querySelector('#loc-foot').textContent = '';
    return;
  }

  try { await loadMapLibre(); } catch {
    box.innerHTML = '<div class="placeholder">지도를 불러오지 못했어요 — 네트워크를 확인하세요.</div>';
    return;
  }
  if (!map) {
    box.innerHTML = '';
    map = new maplibregl.Map({ container: box, style: baseStyle(), center: [pos.lng, pos.lat], zoom: 16, attributionControl: { compact: true } });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  } else {
    map.resize();
    map.jumpTo({ center: [pos.lng, pos.lat], zoom: 16 });
  }
  marker?.remove();
  marker = new maplibregl.Marker({ color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#257de0' })
    .setLngLat([pos.lng, pos.lat]).addTo(map);
  setTimeout(() => map.resize(), 50); // 숨김 상태에서 생성된 경우 크기 재계산

  const q = encodeURIComponent(opt.sub || opt.title || '');
  overlay.querySelector('#loc-foot').innerHTML = `
    <a href="https://map.naver.com/p/search/${q}" target="_blank" rel="noopener">네이버지도</a>
    <a href="https://map.kakao.com/link/map/${esc(opt.title || '위치')},${pos.lat},${pos.lng}" target="_blank" rel="noopener">카카오맵</a>
    <a href="https://www.eum.go.kr/" target="_blank" rel="noopener">토지이음(규제 확인)</a>`;
}
