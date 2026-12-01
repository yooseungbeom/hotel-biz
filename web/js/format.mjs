export const fmtInt = (n) => (n == null || !Number.isFinite(n) ? '–' : Math.round(n).toLocaleString('ko-KR'));
export const fmtPct = (x, digits = 1) => (x == null || !Number.isFinite(x) ? '–' : `${(x * 100).toFixed(digits)}%`);
export const fmtWon = (won) => (won == null || !Number.isFinite(won) ? '–' : `${Math.round(won).toLocaleString('ko-KR')}원`);
export const ymKo = (ym) => {
  const m = typeof ym === 'string' && ym.match(/^(\d{4})-?(\d{2})$/);
  return m ? `${m[1]}년 ${Number(m[2])}월` : '–';
};
export const fmtManwon = (won) => (won == null || !Number.isFinite(won) ? '–' : `${Math.round(won / 10000).toLocaleString('ko-KR')}만원`);
export const fmtEokManwon = (won) => {
  if (won == null || !Number.isFinite(won)) return '–';
  const man = Math.round(Math.abs(won) / 10000);
  const sign = won < 0 ? '-' : '';
  if (man >= 10000) {
    const eok = Math.floor(man / 10000);
    const rest = man % 10000;
    return `${sign}${eok}억${rest ? ' ' + rest.toLocaleString('ko-KR') + '만' : ''}원`;
  }
  return `${sign}${man.toLocaleString('ko-KR')}만원`;
};

export const CATS = [
  { id: 'motel', label: '모텔', varName: '--cat-motel' },
  { id: 'hotel', label: '호텔', varName: '--cat-hotel' },
  { id: 'hostel', label: '호스텔', varName: '--cat-hostel' },
  { id: 'urban', label: '도시민박', varName: '--cat-urban' },
  { id: 'stay', label: '스테이', varName: '--cat-stay' },
  { id: 'living', label: '생활숙박', varName: '--cat-living' },
  { id: 'other', label: '기타', varName: '--cat-other' },
];
// ── 지역 단위 안내: 자료 단위가 선택한 지역보다 넓으면 "바꿔도 그대로" ──
const LEVEL_RANK = { nat: 0, sido: 1, sgg: 2, dong: 3 };
const FINER = { sido: '시·군·구', sgg: '시·군·구', dong: '동·읍·면' };
export function selectedLevel(s) {
  if (!s?.sido || s.sido === '전국') return 'nat';
  if (!s.sgg || s.sgg === '전체') return 'sido';
  if (!s.dong || s.dong === '전체') return 'sgg';
  return 'dong';
}
/** sel: 선택 단계, used: 자료 단계, label: 자료 지역명 → 안내 문장 또는 null */
export function scopeNote(sel, used, label) {
  if (used === 'nat') return `⚠️ ${label} 단위 값이에요 — 지역을 바꿔도 이 수치는 그대로예요.`;
  if (LEVEL_RANK[sel] <= LEVEL_RANK[used]) return null;
  const parts = [];
  for (const lv of ['sgg', 'dong']) if (LEVEL_RANK[lv] > LEVEL_RANK[used] && LEVEL_RANK[lv] <= LEVEL_RANK[sel]) parts.push(FINER[lv]);
  return `⚠️ ${label} 단위 값이에요 — ${parts.join('·')}${parts.at(-1).endsWith('면') ? '을' : '를'} 바꿔도 이 수치는 그대로예요.`;
}

export const catColor =(id) => `var(--cat-${id})`;
export const catLabel = (id) => CATS.find((c) => c.id === id)?.label ?? id;
