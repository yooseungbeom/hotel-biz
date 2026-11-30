// 지도 영업상태 필터 — '폐업 포함' 칩 + 상태 선택 박스(전체/영업 중/폐업)
export const STATUS_MODES = [
  { id: 'all', label: '전체' },
  { id: 'open', label: '영업 중' },
  { id: 'closed', label: '폐업' },
];

/** 칩 꺼짐 → 영업 중만, 켜짐 → 선택 박스 값 */
export function modeFrom(includeClosed, selectValue) {
  if (!includeClosed) return 'open';
  return STATUS_MODES.some((m) => m.id === selectValue) ? selectValue : 'all';
}

export function statusPass(status, mode) {
  if (mode === 'all') return true;
  if (mode === 'closed') return status === 'closed';
  return status === 'open';
}

const sum = (obj, cats) => {
  if (!obj) return 0;
  let s = 0;
  for (const c of cats) s += obj[c] || 0;
  return s;
};

export function bubbleCount(agg, cats, mode) {
  if (mode === 'closed') return sum(agg.closed, cats);
  if (mode === 'all') return sum(agg.open, cats) + sum(agg.closed, cats);
  return sum(agg.open, cats);
}
