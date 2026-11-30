// 상업업무용 실거래가 수집 — 순수 로직 (파싱·필터·증분 계획)

/** 간이 XML 파서: <item>…</item> 블록의 단순 태그를 {tag: text}로 */
export function parseTrades(xmlText) {
  const items = [];
  for (const block of xmlText.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const obj = {};
    for (const m of block[1].matchAll(/<(\w+)>([\s\S]*?)<\/\1>/g)) obj[m[1]] = m[2].trim();
    items.push(obj);
  }
  return items;
}

const num = (s) => {
  const n = Number(String(s ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
};

/** 숙박시설 거래만 정규화, 아니면 null */
export function normalizeTrade(raw) {
  const use = raw.buildingUse || '';
  if (!use.includes('숙박')) return null;
  if (String(raw.cdealDay || '').trim() || String(raw.cdealType || '').trim()) return null; // 해제 거래
  const amountManwon = num(raw.dealAmount);
  const buildingArea = num(raw.buildingAr);
  const landArea = num(raw.plottageAr);
  const ym = `${raw.dealYear}-${String(raw.dealMonth).padStart(2, '0')}`;
  return {
    sggCd: raw.sggCd || null,
    dong: raw.umdNm || '',
    jibun: raw.jibun || '',
    ym,
    amountManwon,
    buildingArea,
    landArea,
    use,
    buildingType: (raw.buildingType || '').trim(), // '일반'=건물 통거래, '집합'=호 단위 거래
    floor: num(raw.floor),
    builtYear: num(raw.buildYear),
    unitPrice: amountManwon && buildingArea ? Math.round(amountManwon / buildingArea) : null,
  };
}

/** 구 단위 LAWD 코드 목록 — 구를 가진 시의 '시 전체' 행은 제외 */
export function lawdCodes(rows) {
  const names = new Set(rows.map((r) => `${r.sido}|${r.name}`));
  return rows
    .filter((r) => {
      if (r.name.includes(' ')) return true; // 구 단위
      // 같은 시도에 '이름 + 공백'으로 시작하는 구 행이 있으면 시 전체 행 → 제외
      for (const n of names) if (n !== `${r.sido}|${r.name}` && n.startsWith(`${r.sido}|${r.name} `)) return false;
      return true;
    })
    .map((r) => r.code);
}

/** 시도 파일 병합: doneMonths(YYYYMM)는 새 데이터로 교체, 단 failedCodes 시군구의 기존 행은 유지 */
export function mergeTrades(prevItems, freshItems, doneMonths, failedCodes = new Set()) {
  const ymKey = (t) => t.ym.replace('-', '');
  const kept = prevItems.filter((t) => !doneMonths.has(ymKey(t)) || failedCodes.has(t.sggCd));
  const added = freshItems.filter((t) => doneMonths.has(ymKey(t)) && !failedCodes.has(t.sggCd));
  return [...kept, ...added].sort((a, b) => b.ym.localeCompare(a.ym));
}

const ymAdd = (ym, delta) => {
  const y = Math.floor(ym / 100);
  const m = (ym % 100) - 1 + delta;
  const d = new Date(Date.UTC(y, m, 1));
  return d.getUTCFullYear() * 100 + d.getUTCMonth() + 1;
};
const ymStr = (n) => String(n);

/** 증분 수집 계획: 최근 recent개월 + 백필 1개월(완료 전까지) */
export function planMonths(state, now = new Date(), { recent = 2, backfillFloor = '202412' } = {}) {
  const cur = now.getUTCFullYear() * 100 + (now.getUTCMonth() + 1);
  const recentList = [];
  for (let i = 0; i < recent; i++) recentList.push(ymStr(ymAdd(cur, -i)));
  const oldestRecent = ymAdd(cur, -(recent - 1));
  let backfill = null;
  const doneUntil = state.backfillDoneUntil ? Number(state.backfillDoneUntil) : oldestRecent;
  const candidate = ymAdd(doneUntil, -1);
  if (candidate >= Number(backfillFloor)) backfill = ymStr(candidate);
  return { recent: recentList, backfill };
}
