// 유치원알리미(한국교육학술정보원) 기본현황 basicInfo2 응답 파싱 — 수집 스크립트·테스트 공유
// 응답: { status: 'SUCCESS', kinderInfo: [{ kindername, addr, lttdcdnt(위도), lngtcdnt(경도), ... }] }

const inKorea = (lat, lng) => lat > 32 && lat < 39.5 && lng > 124 && lng < 132;

/** 성공 응답 → [{ name, kind: 'kinder', lat, lng }] (좌표 없는 행 제외). 실패 응답이면 null */
export function parseKinder(json) {
  if (json?.status !== 'SUCCESS') return null;
  const out = [];
  for (const k of json.kinderInfo || []) {
    const lat = Number(k.lttdcdnt);
    const lng = Number(k.lngtcdnt);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inKorea(lat, lng)) continue;
    out.push({ name: String(k.kindername || '').trim(), kind: 'kinder', lat: +lat.toFixed(6), lng: +lng.toFixed(6) });
  }
  return out;
}
