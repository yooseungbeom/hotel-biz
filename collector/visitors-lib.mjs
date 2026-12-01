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
 * 수집 실패(업스트림 타임아웃 등) 시 마지막 성공본(data/visitors.json, 저장소 커밋)을
 * 배포 폴더로 복원. 복원했으면 true. — 한 번의 실패로 사이트에서 방문자·포화도·성수기가 사라지지 않게.
 */
export function restoreSaved(savedPath, outPath) {
  if (!existsSync(savedPath)) return false;
  mkdirSync(dirname(outPath), { recursive: true });
  copyFileSync(savedPath, outPath);
  return true;
}
