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
export const catColor = (id) => `var(--cat-${id})`;
export const catLabel = (id) => CATS.find((c) => c.id === id)?.label ?? id;
