// 지도: MapLibre GL (CDN, 탭 첫 진입 시 지연 로드) + OSM 래스터 타일
// 로딩 전략: 경량 인덱스로 즉시 표시(낮은 줌=시군구 버블) → 시도별 포인트를 화면 지역 우선 배경 로딩
import { loadCore, loadMapIndex, loadMapSido } from './data.mjs';
import { STATUS_MODES, statusPass, bubbleCount, modeFrom } from './map-filter.mjs';
import { CATS, catLabel } from './format.mjs';
import { vworldKey, zoneTileUrl, zoneAt, ZONE_OPTIONS, zoneLayersFor } from './vworld.mjs';
import { deepLinks } from './rates.mjs';

const MAPLIBRE_VER = '4.7.1';
const DETAIL_ZOOM = 8.5; // 이 줌 이상 = 개별 점·클러스터, 미만 = 시군구 버블
let map = null;
let loaded = false;
const state = { cats: new Set(CATS.map((c) => c.id).filter((c) => c !== 'other')), status: 'open', zone: false, zoneSel: 'all' };

let allFeatures = []; // 로드된 시도들의 포인트 (누적)
let placeIdx = []; // 업소명 검색 색인 (누적)
let regionIndex = []; // 지역 검색 색인 (index.json 기반)
let sggBubbles = []; // 시군구 버블 {label, sido, sgg, center}
let regionsAgg = null; // regions.json (버블 수치)
let sidoInfo = {}; // 시도 → {n, bbox}
let totalSidos = 0;
let loadedSidos = new Set();

function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VER}/dist/maplibre-gl.css`;
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VER}/dist/maplibre-gl.js`;
    s.onload = resolve;
    s.onerror = () => reject(new Error('maplibre 로드 실패'));
    document.head.appendChild(s);
  });
}

const cssColor = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';

// ── 인덱스 → 검색·버블 데이터 ──────────────────────────────
const LEVEL_LABEL = { sido: '시도', sgg: '시군구', dong: '동·읍·면' };
const LEVEL_ZOOM = { sido: 9, sgg: 11.8, dong: 14 };
const norm = (s) => s.replace(/\s+/g, '');

function buildFromIndex(index) {
  const { fields, rows } = index.regions;
  const fi = Object.fromEntries(fields.map((f, i) => [f, i]));
  regionIndex = rows.map((r) => {
    const level = r[fi.level];
    const label = r[fi.label];
    const parts = label.split(' ');
    const keys =
      level === 'sido'
        ? [label]
        : level === 'sgg'
          ? [norm(parts.slice(1).join(' ')), norm(label)]
          : [norm(parts[parts.length - 1]), norm(parts.slice(1).join(' '))];
    return { level, label, keys, center: [r[fi.lng], r[fi.lat]], n: r[fi.n] };
  });
  sggBubbles = regionIndex
    .filter((e) => e.level === 'sgg')
    .map((e) => {
      const parts = e.label.split(' ');
      return { sido: parts[0], sgg: parts.slice(1).join(' '), center: e.center };
    });
}

function searchRegions(q) {
  const nq = norm(q);
  if (nq.length < 1) return [];
  const rank = { sido: 0, sgg: 1, dong: 2 };
  const scored = [];
  for (const e of regionIndex) {
    let best = null;
    for (const k of e.keys) {
      if (k === nq) best = 0;
      else if (k.startsWith(nq)) best = Math.min(best ?? 9, 1);
      else if (k.includes(nq)) best = Math.min(best ?? 9, 2);
    }
    if (best != null) scored.push([best, rank[e.level], -e.n, e]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return scored.slice(0, 5).map((s) => s[3]);
}

function searchPlaces(q) {
  const nq = norm(q);
  if (nq.length < 2) return []; // 업소명은 2자부터
  const scored = [];
  for (const p of placeIdx) {
    let s = null;
    if (p.nn === nq) s = 0;
    else if (p.nn.startsWith(nq)) s = 1;
    else if (p.nn.includes(nq)) s = 2;
    if (s != null) scored.push([s, p.f.properties.status === 'open' ? 0 : 1, p.nn.length, p.f]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return scored.slice(0, 6).map((x) => x[3]);
}

function placePopup(f) {
  const p = f.properties;
  const statusLabel = p.status === 'open' ? '영업 중' : p.status === 'closed' ? `폐업${p.close ? ` (${p.close})` : ''}` : '휴업';
  let actions = '';
  if (p.status === 'open' && p.name) {
    const links = deepLinks(p.name, p.sgg || '');
    const payload = encodeURIComponent(
      JSON.stringify({ name: p.name, addr: p.addr, rooms: p.rooms, sgg: p.sgg, dong: p.dong }),
    );
    actions =
      `<div class="popup-links">` +
      links.map((l) => `<a href="${l.url}" target="_blank" rel="noopener noreferrer">${l.label} ↗</a>`).join('') +
      `<button type="button" class="chip" data-rate-open="${payload}">요금 기록</button></div>`;
  }
  return (
    `<strong>${p.name || '(상호 없음)'}</strong><br>` +
    `${catLabel(p.cat)} · ${statusLabel}<br>` +
    (p.rooms ? `객실 ${p.rooms}실<br>` : '') +
    (p.open ? `인허가 ${p.open}<br>` : '') +
    `<span style="color:#888">${p.addr || ''}</span>` +
    actions
  );
}

// ── 시도별 포인트 배경 로딩 (화면 지역 우선) ────────────────
let queue = [];
let activeLoads = 0;

function appendSido(sido, data) {
  const { idx, rows } = data;
  for (const r of rows) {
    const lng = r[idx.lng], lat = r[idx.lat];
    if (lng == null || lat == null) continue;
    const f = {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lng, lat] },
      properties: {
        name: r[idx.name], cat: r[idx.cat], status: r[idx.status],
        open: r[idx.open], close: r[idx.close], rooms: r[idx.rooms], addr: r[idx.addr],
        sgg: r[idx.sgg], dong: r[idx.dong],
      },
    };
    allFeatures.push(f);
    if (f.properties.name) placeIdx.push({ f, nn: norm(f.properties.name) });
  }
}

function pump() {
  while (activeLoads < 2 && queue.length) {
    const sido = queue.shift();
    if (loadedSidos.has(sido)) continue;
    loadedSidos.add(sido); // 중복 요청 방지 (실패 시 해제)
    activeLoads++;
    loadMapSido(sido)
      .then((d) => {
        if (d) appendSido(sido, d);
        else loadedSidos.delete(sido);
      })
      .finally(() => {
        activeLoads--;
        refresh();
        pump();
      });
  }
}

function prioritize(sidos) {
  const set = new Set(sidos);
  queue = [...sidos.filter((s) => queue.includes(s)), ...queue.filter((s) => !set.has(s))];
  pump();
}

function visibleSidos() {
  if (!map) return [];
  const b = map.getBounds();
  const out = [];
  for (const [sido, info] of Object.entries(sidoInfo)) {
    const bb = info.bbox;
    if (!bb) continue;
    if (bb[0] <= b.getEast() && bb[2] >= b.getWest() && bb[1] <= b.getNorth() && bb[3] >= b.getSouth()) out.push(sido);
  }
  return out;
}

// ── 필터 적용 뷰 ────────────────────────────────────────────
function filtered() {
  return {
    type: 'FeatureCollection',
    features: allFeatures.filter(
      (f) => state.cats.has(f.properties.cat) && statusPass(f.properties.status, state.status),
    ),
  };
}

function bubbleData() {
  const feats = [];
  if (regionsAgg) {
    const cats = [...state.cats];
    for (const bub of sggBubbles) {
      const agg = regionsAgg.sgg?.[`${bub.sido}|${bub.sgg}`];
      if (!agg) continue;
      const c = bubbleCount(agg, cats, state.status);
      if (c > 0) {
        feats.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: bub.center },
          properties: { c, label: `${bub.sido} ${bub.sgg}` },
        });
      }
    }
  }
  return { type: 'FeatureCollection', features: feats };
}

/** '폐업 포함' 칩(on/off) + 선택 박스 값 → 필터 모드 */
function setStatus(includeClosed, selValue = 'all') {
  state.status = modeFrom(includeClosed, selValue);
  const closedBtn = document.getElementById('map-show-closed');
  const sel = document.getElementById('map-status');
  if (closedBtn) closedBtn.setAttribute('aria-pressed', includeClosed);
  if (sel) {
    sel.disabled = !includeClosed;
    sel.value = includeClosed ? state.status : 'all';
  }
  refresh();
}

function refresh() {
  if (!map) return;
  map.getSource('acc')?.setData(filtered());
  map.getSource('sggbub')?.setData(bubbleData());
  updateLoadNote();
}

function updateLoadNote() {
  const el = document.getElementById('map-load-note');
  if (!el) return;
  const done = loadedSidos.size >= totalSidos;
  el.hidden = done;
  if (!done) el.textContent = `숙소 데이터 로딩 중… (${loadedSidos.size}/${totalSidos} 시도)`;
}

// ── 용도지역 오버레이 (브이월드 WMS) ────────────────────────
const ZONE_LEGEND_HTML =
  '<span class="key"><span class="swatch" style="background:#f6e27a"></span>주거</span>' +
  '<span class="key"><span class="swatch" style="background:#f2a0c0"></span>상업</span>' +
  '<span class="key"><span class="swatch" style="background:#b7a6d6"></span>공업</span>' +
  '<span class="key"><span class="swatch" style="background:#bfe3b0"></span>녹지</span>' +
  '<span class="key">관리·농림·자연환경보전 포함</span>' +
  '<span class="key" style="margin-left:auto">점 없는 곳 클릭 = 지점 용도지역 조회 · 출처 브이월드</span>';

function setZone(on) {
  const legend = document.getElementById('zone-legend');
  const btn = document.getElementById('map-zone');
  const key = vworldKey();
  if (on && !key) {
    legend.innerHTML = '브이월드 인증키가 아직 설정되지 않았습니다 (web/js/vworld.mjs의 VWORLD_KEYS). 키 발급 후 사용할 수 있어요.';
    legend.hidden = false;
    btn.setAttribute('aria-pressed', 'false');
    state.zone = false;
    return;
  }
  state.zone = on;
  btn.setAttribute('aria-pressed', on);
  legend.innerHTML = ZONE_LEGEND_HTML;
  legend.hidden = !on;
  const sel = document.getElementById('map-zone-sel');
  if (sel) sel.disabled = !on;
  if (!map || !map.getLayer('clusters')) return; // 스타일 로드 전이면 load 핸들러에서 적용
  const layers = zoneLayersFor(state.zoneSel);
  if (on && map.getSource('vworld-zone') && map.__zoneLayers !== layers) {
    map.removeLayer('vworld-zone');
    map.removeSource('vworld-zone');
  }
  if (on && !map.getSource('vworld-zone')) {
    map.__zoneLayers = layers;
    map.addSource('vworld-zone', { type: 'raster', tiles: [zoneTileUrl(key, location.hostname, layers)], tileSize: 256 });
    map.addLayer(
      { id: 'vworld-zone', type: 'raster', source: 'vworld-zone', paint: { 'raster-opacity': 0.55 } },
      'sgg-bubbles', // 버블·점 아래에 깔기
    );
  } else if (map.getLayer('vworld-zone')) {
    map.setLayoutProperty('vworld-zone', 'visibility', on ? 'visible' : 'none');
  }
}

// ── 검색 UI ────────────────────────────────────────────────
function initSearch() {
  const input = document.getElementById('map-search-input');
  const box = document.getElementById('map-search-results');
  let results = [];
  let active = -1;
  input.disabled = false;

  const close = () => { box.hidden = true; active = -1; };
  const go = (e) => {
    close();
    if (e.kind === 'region') {
      input.value = e.label;
      map?.flyTo({ center: e.center, zoom: LEVEL_ZOOM[e.level], duration: 1200 });
    } else {
      const f = e.feature;
      input.value = f.properties.name;
      if (!statusPass(f.properties.status, state.status)) setStatus(true, 'all');
      map?.flyTo({ center: f.geometry.coordinates, zoom: 15.5, duration: 1200 });
      if (window.maplibregl && map) {
        new maplibregl.Popup({ offset: 10, closeOnClick: false, focusAfterOpen: false })
          .setLngLat(f.geometry.coordinates)
          .setHTML(placePopup(f))
          .addTo(map);
      }
    }
  };
  const renderList = () => {
    const note = loadedSidos.size < totalSidos
      ? `<div class="search-note">업소 데이터 로딩 중 (${loadedSidos.size}/${totalSidos} 시도) — 업소명 결과가 일부일 수 있어요</div>`
      : '';
    if (!results.length && !note) { close(); return; }
    box.innerHTML =
      results
        .map((e, i) => {
          const cls = i === active ? 'active' : '';
          if (e.kind === 'region') {
            return `<button type="button" data-i="${i}" class="${cls}">
             <span class="lvl">${LEVEL_LABEL[e.level]}</span>${e.label}
             <span class="cnt">${e.n.toLocaleString('ko-KR')}곳</span></button>`;
          }
          const p = e.feature.properties;
          return `<button type="button" data-i="${i}" class="${cls}">
           <span class="lvl">업소</span>${p.name}
           <span class="cnt">${catLabel(p.cat)}${p.status === 'open' ? '' : ' · 폐업'} · ${(p.addr || '').split(' ').slice(0, 2).join(' ')}</span></button>`;
        })
        .join('') + note;
    box.hidden = false;
    box.querySelectorAll('button').forEach((b) =>
      b.addEventListener('pointerdown', (ev) => { ev.preventDefault(); go(results[Number(b.dataset.i)]); }),
    );
  };
  input.addEventListener('input', () => {
    const q = input.value.trim();
    results = [
      ...searchRegions(q).map((e) => ({ kind: 'region', ...e })),
      ...searchPlaces(q).map((f) => ({ kind: 'place', feature: f })),
    ];
    active = -1;
    if (q) renderList();
    else close();
  });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') { active = Math.min(active + 1, results.length - 1); renderList(); ev.preventDefault(); }
    else if (ev.key === 'ArrowUp') { active = Math.max(active - 1, 0); renderList(); ev.preventDefault(); }
    else if (ev.key === 'Enter' && results.length) { go(results[Math.max(0, active)]); }
    else if (ev.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('focus', () => { if (results.length) renderList(); });
}

// ── 초기화 ─────────────────────────────────────────────────
export async function initMapView() {
  if (loaded) return;
  loaded = true;
  const container = document.getElementById('map-container');
  container.innerHTML = '<div class="placeholder">지도를 불러오는 중…</div>';

  // 업종 칩
  const chipBox = document.getElementById('map-cat-chips');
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
      b.setAttribute('aria-pressed', state.cats.has(c.id));
      refresh();
    });
    chipBox.appendChild(b);
  }
  const closedBtn = document.getElementById('map-show-closed');
  const statusSel = document.getElementById('map-status');
  statusSel.innerHTML = STATUS_MODES.map((m) => `<option value="${m.id}">${m.label}</option>`).join('');
  closedBtn.addEventListener('click', () => setStatus(closedBtn.getAttribute('aria-pressed') !== 'true', 'all'));
  statusSel.addEventListener('change', () => setStatus(true, statusSel.value));
  setStatus(false);
  document.getElementById('map-zone').addEventListener('click', () => setZone(!state.zone));
  const zoneSel = document.getElementById('map-zone-sel');
  zoneSel.innerHTML = ZONE_OPTIONS.map((o) => `<option value="${o.id}">${o.label}</option>`).join('');
  zoneSel.addEventListener('change', () => { state.zoneSel = zoneSel.value; setZone(true); });

  const [index, core] = await Promise.all([loadMapIndex(), loadCore(), loadMapLibre()]).catch((e) => {
    container.innerHTML = `<div class="placeholder">지도 로드 실패: ${e.message}</div>`;
    return [null, null];
  });
  if (!index) {
    container.innerHTML = '<div class="placeholder">지도 데이터가 아직 없습니다. 수집 후 다시 열어주세요.</div>';
    return;
  }
  regionsAgg = core?.regions ?? null;
  sidoInfo = index.sidos || {};
  totalSidos = Object.keys(sidoInfo).length;
  buildFromIndex(index);
  initSearch();
  // 배경 로딩 큐: 포인트 수 많은 순 (화면 지역은 moveend에서 우선순위 승격)
  queue = Object.entries(sidoInfo)
    .sort((a, b) => (b[1].n || 0) - (a[1].n || 0))
    .map(([s]) => s);
  container.innerHTML = '';

  map = new maplibregl.Map({
    container,
    style: {
      version: 8,
      glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
      sources: {
        osm: {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          attribution: '© OpenStreetMap contributors',
        },
      },
      layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
    },
    center: [127.8, 36.3],
    zoom: 6,
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  map.addControl(new maplibregl.GeolocateControl({ trackUserLocation: false }));

  map.on('load', () => {
    const catColorExpr = [
      'match', ['get', 'cat'],
      'motel', cssColor('--cat-motel'),
      'hotel', cssColor('--cat-hotel'),
      'hostel', cssColor('--cat-hostel'),
      'stay', cssColor('--cat-stay'),
      'living', cssColor('--cat-living'),
      cssColor('--cat-other'),
    ];
    // 낮은 줌: 시군구 버블 (인덱스+집계만으로 즉시 표시)
    map.addSource('sggbub', { type: 'geojson', data: bubbleData() });
    map.addLayer({
      id: 'sgg-bubbles', type: 'circle', source: 'sggbub', maxzoom: DETAIL_ZOOM,
      paint: {
        'circle-color': cssColor('--accent'),
        'circle-opacity': 0.72,
        'circle-radius': ['interpolate', ['linear'], ['sqrt', ['get', 'c']], 1, 4, 10, 8, 40, 16, 75, 24],
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#ffffff',
      },
    });
    map.addLayer({
      id: 'sgg-bubble-count', type: 'symbol', source: 'sggbub', maxzoom: DETAIL_ZOOM,
      layout: { 'text-field': '{c}', 'text-size': 10, 'text-font': ['Open Sans Semibold'], 'text-allow-overlap': false },
      paint: { 'text-color': '#ffffff' },
    });
    // 높은 줌: 실제 포인트·클러스터
    map.addSource('acc', { type: 'geojson', data: filtered(), cluster: true, clusterMaxZoom: 12, clusterRadius: 46 });
    map.addLayer({
      id: 'clusters', type: 'circle', source: 'acc', filter: ['has', 'point_count'], minzoom: DETAIL_ZOOM,
      paint: {
        'circle-color': cssColor('--accent'),
        'circle-opacity': 0.78,
        'circle-radius': ['step', ['get', 'point_count'], 14, 50, 18, 200, 23, 1000, 29],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff',
      },
    });
    map.addLayer({
      id: 'cluster-count', type: 'symbol', source: 'acc', filter: ['has', 'point_count'], minzoom: DETAIL_ZOOM,
      layout: { 'text-field': '{point_count_abbreviated}', 'text-size': 11, 'text-font': ['Open Sans Semibold'] },
      paint: { 'text-color': '#ffffff' },
    });
    map.addLayer({
      id: 'points', type: 'circle', source: 'acc', filter: ['!', ['has', 'point_count']], minzoom: DETAIL_ZOOM,
      paint: {
        'circle-color': catColorExpr,
        'circle-radius': 6,
        'circle-opacity': ['case', ['==', ['get', 'status'], 'open'], 0.92, 0.45],
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#ffffff',
      },
    });
    map.on('click', 'sgg-bubbles', (e) => {
      const f = map.queryRenderedFeatures(e.point, { layers: ['sgg-bubbles'] })[0];
      map.easeTo({ center: f.geometry.coordinates, zoom: DETAIL_ZOOM + 1.5, duration: 700 });
    });
    map.on('click', 'clusters', async (e) => {
      const f = map.queryRenderedFeatures(e.point, { layers: ['clusters'] })[0];
      const zoom = await map.getSource('acc').getClusterExpansionZoom(f.properties.cluster_id);
      map.easeTo({ center: f.geometry.coordinates, zoom });
    });
    map.on('click', 'points', (e) => {
      new maplibregl.Popup({ offset: 10 })
        .setLngLat(e.features[0].geometry.coordinates)
        .setHTML(placePopup(e.features[0]))
        .addTo(map);
    });
    for (const layer of ['sgg-bubbles', 'clusters', 'points']) {
      map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }
    // 용도지역 켠 상태에서 빈 곳 클릭 → 지점 용도지역명 조회
    map.on('click', async (e) => {
      if (!state.zone) return;
      const key = vworldKey();
      if (!key) return;
      if (map.queryRenderedFeatures(e.point, { layers: ['sgg-bubbles', 'clusters', 'points'] }).length) return;
      const names = await zoneAt(e.lngLat.lng, e.lngLat.lat, key);
      if (!names?.length) return;
      new maplibregl.Popup({ offset: 6, focusAfterOpen: false })
        .setLngLat(e.lngLat)
        .setHTML(`<strong>용도지역</strong><br>${names.join('<br>')}`)
        .addTo(map);
    });
    map.on('moveend', () => prioritize(visibleSidos()));
    if (state.zone) setZone(true); // 로드 전에 토글해 둔 경우 적용
    prioritize(visibleSidos()); // 전국 뷰 = 전부 보임 → n 순서 유지
    pump();
    updateLoadNote();
  });
}

export function resizeMap() {
  map?.resize();
}
