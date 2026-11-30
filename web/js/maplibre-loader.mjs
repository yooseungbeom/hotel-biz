// MapLibre GL CDN 지연 로드 + OSM 래스터 바탕지도 (지도 탭·위치 팝업 공용)
const MAPLIBRE_VER = '4.7.1';
let loading = null;

export function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VER}/dist/maplibre-gl.css`;
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VER}/dist/maplibre-gl.js`;
    s.onload = resolve;
    s.onerror = () => { loading = null; reject(new Error('maplibre 로드 실패')); };
    document.head.appendChild(s);
  });
  return loading;
}

export function baseStyle() {
  return {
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
  };
}
