import { existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname } from 'node:path';
// 한국관광공사 관광빅데이터(DataLab) 방문자수 — 집계 로직 (수집 스크립트·테스트 공유)
// locgoRegnVisitrDDList 응답: signguCode(5자리), signguNm, touDivCd(1 현지인/2 외지인/3 외국인), touNum, baseYmd
export const SIDO_BY_PREFIX = {
  11: '서울', 26: '부산', 27: '대구', 28: '인천', 30: '대전', 31: '울산', 36: '세종',
  41: '경기', 42: '강원', 51: '강원', 43: '충북', 44: '충남', 45: '전북', 52: '전북',
  47: '경북', 48: '경남', 50: '제주',
  29: '전남광주', 46: '전남광주', // 2026 통합(전남+광주) — 인허가 주소의 시도명과 통일
  12: '전남광주', // 통합 후 신규 시군구 코드 접두사 (2026-12-01 방문자·실거래 API 응답으로 확인)
};
export const TOU_KEYS = { 1: 'local', 2: 'out', 3: 'frgn' };
// 광역 코드가 바뀐 시·도: 옛 코드 → 새 코드. 원본에는 전환 뒤에도 옛 코드 행이 한동안 겹쳐 남는다
// (2026-12-03 원본 확인: 2026-07은 29·46에 외국인만, 2026-08은 1~18일에 현지인·외지인까지 — 12와 같은 날 중복)
export const METRO_SUCCESSOR = { 29: '12', 46: '12', 42: '51', 45: '52' };

/** 완결된 최근 n개월 ['YYYY-MM'...] 오름차순. lagDays: 자료 반영 지연 감안 */
export function recentMonths(n, today = new Date(), lagDays = 4) {
  const t = new Date(today.getTime() - lagDays * 86400000);
  let y = t.getFullYear();
  let m = t.getMonth(); // 이 달은 미완결이므로 직전 달까지만
  const out = [];
  for (let i = 0; i < n; i++) {
    m -= 1;
    if (m < 0) { m += 12; y -= 1; }
    out.unshift(`${y}-${String(m + 1).padStart(2, '0')}`);
  }
  return out;
}

function emptyNode(n) {
  return { local: new Array(n).fill(0), out: new Array(n).fill(0), frgn: new Array(n).fill(0) };
}

/**
 * 일 단위 원본 행 → 월 합계 집계 {nat, sido, sgg}.
 * 주의: 도 지역은 '수원시'(시 전체)와 '수원시 장안구'(구)가 함께 오므로
 * 시도·전국 합계는 공백 없는 이름(시·군·구 최상위 단위)만 더해 이중집계를 피한다.
 */
export function aggregateVisitors(items, months) {
  const mIdx = new Map(months.map((m, i) => [m, i]));
  const n = months.length;
  const nat = emptyNode(n);
  const sido = {};
  const sgg = {};
  for (const it of items) {
    const ymd = String(it.baseYmd || '');
    const mi = mIdx.get(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}`);
    if (mi == null) continue;
    const key = TOU_KEYS[Number(it.touDivCd)];
    if (!key) continue;
    const num = Number(it.touNum);
    if (!Number.isFinite(num)) continue;
    const sd = SIDO_BY_PREFIX[String(it.signguCode || '').slice(0, 2)];
    if (!sd) continue;
    let name = String(it.signguNm || '').trim();
    if (sd === '세종') name = '세종시'; // 인허가 데이터의 시군구 명칭과 통일
    (sgg[`${sd}|${name}`] ??= emptyNode(n))[key][mi] += num;
    if (!name.includes(' ')) {
      (sido[sd] ??= emptyNode(n))[key][mi] += num;
      nat[key][mi] += num;
    }
  }
  const round = (node) => {
    for (const k of ['local', 'out', 'frgn']) node[k] = node[k].map((v) => Math.round(v));
  };
  round(nat);
  for (const v of Object.values(sido)) round(v);
  for (const v of Object.values(sgg)) round(v);
  return { nat, sido, sgg };
}

/**
 * 광역지자체 일 단위 원본 행(metcoRegnVisitrDDList: areaCode 2자리) → 시·도 월 합계 {sido, nat, breaks}.
 * 2026-12-03 확인(공식 설명 + 실측): 기초·광역은 집계 기준이 달라 기초 값을 더해 시·도 값을 만들 수 없다
 * (2026-10-15 서울 외지인: 광역 공식 158만 vs 자치구 합 589만 — 3.7배). 시·도 값은 이 광역 집계를 쓴다.
 * 전국 = 시·도 광역 집계의 합. breaks: 한 시·도가 창 안에서 다른 코드로 바뀐 달(전남광주 통합 29·46 → 12) — 그 달 전후는 기준이 달라 비교 불가.
 */
export function aggregateMetro(items, months) {
  const mIdx = new Map(months.map((m, i) => [m, i]));
  const n = months.length;
  const nat = emptyNode(n);
  const sido = {};
  const firstByCode = {}; // 시·도 → {코드: 처음 나온 월 인덱스}
  // 새 코드 행이 있는 날 — 그 날의 옛 코드 행은 같은 지역을 두 번 세는 것이므로 버린다
  const seen = new Set();
  for (const it of items) seen.add(`${String(it.areaCode || '').slice(0, 2)}|${it.baseYmd}`);
  let overlapDropped = 0;
  for (const it of items) {
    const ymd = String(it.baseYmd || '');
    const mi = mIdx.get(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}`);
    if (mi == null) continue;
    const key = TOU_KEYS[Number(it.touDivCd)];
    const num = Number(it.touNum);
    const code = String(it.areaCode || '').slice(0, 2);
    const sd = SIDO_BY_PREFIX[code];
    if (!key || !sd || !Number.isFinite(num)) continue;
    const next = METRO_SUCCESSOR[code];
    if (next && seen.has(`${next}|${ymd}`)) { overlapDropped += 1; continue; }
    (sido[sd] ??= emptyNode(n))[key][mi] += num;
    nat[key][mi] += num;
    const f = (firstByCode[sd] ??= {});
    if (f[code] == null || mi < f[code]) f[code] = mi;
  }
  const round = (node) => { for (const k of ['local', 'out', 'frgn']) node[k] = node[k].map((v) => Math.round(v)); };
  round(nat);
  for (const v of Object.values(sido)) round(v);
  const breaks = {};
  for (const [sd, f] of Object.entries(firstByCode)) {
    const firsts = Object.values(f);
    if (firsts.length < 2) continue;
    const latest = Math.max(...firsts); // 새 코드가 처음 나온 달
    if (latest > 0) breaks[sd] = months[latest];
  }
  return { nat, sido, breaks, overlapDropped };
}

/**
 * 방문자 원본 행 → 시군구 코드표 [{code(5자리), name, sido}] 코드 순.
 * 실거래·유치원 수집이 이 표로 시군구를 돈다. 행정구역이 개편되면(2026년 화성 4개 구·인천 4개 구·전남광주 12xxx) 코드가 바뀌므로
 * 매일 방문자 수집 때 최신 달 자료로 다시 뽑는다. 폐지된 구는 외국인 행만 며칠 남으므로(인천 서구 28260) 현지인·외지인 값이 있는 코드만 쓴다.
 */
export function lawdCodes(items) {
  const seen = new Map();
  for (const it of items || []) {
    const code = String(it.signguCode || '');
    if (code.length !== 5 || seen.has(code)) continue;
    const div = Number(it.touDivCd);
    if (!(div === 1 || div === 2) || !(Number(it.touNum) > 0)) continue;
    const sido = SIDO_BY_PREFIX[code.slice(0, 2)];
    if (!sido) continue;
    seen.set(code, { code, name: String(it.signguNm || '').trim(), sido });
  }
  return [...seen.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** 새 코드표로 바꿔도 되는지 — 수집이 일부만 됐을 때 표가 쪼그라드는 것을 막는다(200곳 이상, 직전의 90% 이상) */
export function acceptCodes(prev, next) {
  if (!next?.length || next.length < 200) return false;
  return !prev?.length || next.length >= prev.length * 0.9;
}

/**
 * 수집 실패(업스트림 타임아웃 등) 시 마지막 성공본(data/visitors.json, 저장소 커밋)을
 * 배포 폴더로 복원. 복원했으면 true. — 한 번의 실패로 사이트에서 방문자·포화도·성수기가 사라지지 않게.
 */
export function restoreSaved(savedPath, outPath) {
  if (!existsSync(savedPath)) return false;
  mkdirSync(dirname(outPath), { recursive: true });
  copyFileSync(savedPath, outPath);
  return true;
}
