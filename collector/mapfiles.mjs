// 지도용 분할 파일 생성: 시도별 포인트 + 경량 인덱스(지역 중심점·시도 bbox)
// 목적: 지도 탭이 23MB를 한 번에 받지 않고, 인덱스만으로 즉시 뜨고 상세는 지역 우선 로딩
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const MAP_FIELDS = ['name', 'cat', 'status', 'open', 'close', 'lng', 'lat', 'rooms', 'addr', 'sgg', 'dong'];
export const ETC_SIDO = '기타'; // 주소 파싱 실패분

const r4 = (v) => Math.round(v * 1e4) / 1e4;

/**
 * 정규화 레코드(dup 제외 전달) → {index, bySido}
 * index.regions: {fields:['level','label','lng','lat','n'], rows} — 검색·버블용 중심점
 * index.sidos: { 시도: {n, bbox:[minLng,minLat,maxLng,maxLat]} }
 */
export function buildMapData(records) {
  const bySido = {};
  const sidos = {};
  const acc = new Map(); // label → {level, sumLng, sumLat, n}
  const bump = (level, label, lng, lat) => {
    let e = acc.get(label);
    if (!e) acc.set(label, (e = { level, sumLng: 0, sumLat: 0, n: 0 }));
    e.sumLng += lng;
    e.sumLat += lat;
    e.n++;
  };

  for (const r of records) {
    if (r.dup) continue;
    const sido = r.sido || ETC_SIDO;
    (bySido[sido] ??= []).push(MAP_FIELDS.map((f) => r[f] ?? null));
    if (r.lng == null || r.lat == null) continue;
    const s = (sidos[sido] ??= { n: 0, bbox: [999, 999, -999, -999] });
    s.n++;
    const b = s.bbox;
    if (r.lng < b[0]) b[0] = r.lng;
    if (r.lat < b[1]) b[1] = r.lat;
    if (r.lng > b[2]) b[2] = r.lng;
    if (r.lat > b[3]) b[3] = r.lat;
    if (!r.sido) continue;
    bump('sido', r.sido, r.lng, r.lat);
    if (r.sgg) bump('sgg', `${r.sido} ${r.sgg}`, r.lng, r.lat);
    if (r.sgg && r.dong) bump('dong', `${r.sido} ${r.sgg} ${r.dong}`, r.lng, r.lat);
  }
  // 좌표 없는 시도 묶음도 목록에는 노출 (n=행 수)
  for (const [sido, rows] of Object.entries(bySido)) {
    if (!sidos[sido]) sidos[sido] = { n: 0, bbox: null };
    sidos[sido].rows = rows.length;
  }
  const regions = {
    fields: ['level', 'label', 'lng', 'lat', 'n'],
    rows: [...acc.entries()].map(([label, e]) => [e.level, label, r4(e.sumLng / e.n), r4(e.sumLat / e.n), e.n]),
  };
  return { sidos, regions, bySido };
}

/** web/data/map/ 아래에 index.json + points-<시도>.json 기록 */
export function writeMapFiles(OUT, generated, records) {
  const { sidos, regions, bySido } = buildMapData(records);
  const dir = join(OUT, 'map');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [sido, rows] of Object.entries(bySido)) {
    writeFileSync(join(dir, `points-${sido}.json`), JSON.stringify({ generated, fields: MAP_FIELDS, rows }));
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ generated, sidos, regions }));
  return { files: Object.keys(bySido).length, regions: regions.rows.length };
}
