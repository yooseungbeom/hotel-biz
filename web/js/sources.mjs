// 자료 현황 — 화면에 쓰는 자료마다 '무엇을, 언제 기준으로, 언제 마지막으로 받았는지'를 보여 준다.
// 상태는 수집할 때가 아니라 화면을 볼 때의 날짜로 계산한다(수집이 멈춰도 '지연'이 드러나게).
// 항목: {id, name, provider, use, auto:'daily'|'weekly'|'monthly'|'yearly'|'manual', asOf(자료 기준 시점 글), updated('YYYY-MM-DD'|null),
//        maxAgeDays?(갱신이 이보다 오래 멈추면 지연), staleAfter?('YYYY-MM-DD' — 새 자료가 나왔어야 할 날), expires?(만료일), alert?(경고 문구), note?}

const DAY = 86400000;
const dayOf = (s) => new Date(`${String(s).slice(0, 10)}T00:00:00+09:00`).getTime();
const AUTO_LABEL = { daily: '매일 자동', weekly: '주 1회 자동', monthly: '월 1회 자동', yearly: '연 1회 통계 · 매일 확인', manual: '수동' };
export const autoLabel = (a) => AUTO_LABEL[a] || a || '';
const EXPIRY_WARN_DAYS = 60;

/** 자료 한 건의 상태 → {level:'ok'|'manual'|'late'|'unknown', text, ageDays} */
export function sourceStatus(item, now = new Date()) {
  const t = now.getTime();
  if (item?.alert) return { level: 'late', text: item.alert, ageDays: null };
  if (item?.expires) {
    const left = Math.ceil((dayOf(item.expires) - t) / DAY);
    if (left <= 0) return { level: 'late', text: `만료됨(${item.expires})`, ageDays: null };
    if (left <= EXPIRY_WARN_DAYS) return { level: 'late', text: `만료 ${left}일 전(${item.expires})`, ageDays: null };
  }
  if (!item?.updated) {
    // 인증키처럼 '받은 날'이 없고 만료일만 있는 항목
    if (item?.expires) return { level: item.auto === 'manual' ? 'manual' : 'ok', text: `만료일 ${item.expires}`, ageDays: null };
    return { level: 'unknown', text: '자료를 받지 못함', ageDays: null };
  }
  const ageDays = Math.max(0, Math.floor((t - dayOf(item.updated)) / DAY));
  if (item.maxAgeDays != null && ageDays > item.maxAgeDays) return { level: 'late', text: `갱신이 ${ageDays}일째 멈춤`, ageDays };
  if (item.staleAfter && t >= dayOf(item.staleAfter)) return { level: 'late', text: '새 자료가 나올 때가 지남 — 갱신 확인 필요', ageDays };
  if (item.auto === 'manual') return { level: 'manual', text: '수동 갱신 자료', ageDays };
  return { level: 'ok', text: '정상', ageDays };
}

/** 목록 전체 요약 */
export function sourcesSummary(items, now = new Date()) {
  const st = (items || []).map((x) => sourceStatus(x, now));
  const late = st.filter((s) => s.level === 'late' || s.level === 'unknown').length;
  const manual = st.filter((s) => s.level === 'manual').length;
  const total = st.length;
  return { total, late, manual, text: late ? `자료 ${total}종 가운데 ${late}종 확인 필요` : `자료 ${total}종 모두 정상` };
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const BADGE = { ok: ['정상', 'good'], manual: ['수동', 'none'], late: ['확인 필요', 'bad'], unknown: ['확인 불가', 'bad'] };

/** 자료 현황 표(HTML) */
export function sourcesTableHtml(items, now = new Date()) {
  const rows = (items || []).map((x) => {
    const s = sourceStatus(x, now);
    const [label, cls] = BADGE[s.level];
    return `<tr><td><b>${esc(x.name)}</b><small>${esc(x.provider)} · ${esc(x.use)}</small></td>` +
      `<td>${esc(x.asOf || '–')}</td><td>${esc(x.updated || '–')}</td><td>${esc(autoLabel(x.auto))}</td>` +
      `<td><span class="pill ${cls}">${label}</span>${s.level === 'ok' ? '' : `<small>${esc(s.text)}</small>`}${x.note ? `<small>${esc(x.note)}</small>` : ''}</td></tr>`;
  }).join('');
  return `<table class="src-table"><thead><tr><th>자료</th><th>자료 기준 시점</th><th>마지막으로 받은 날</th><th>갱신</th><th>상태</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** 지역 분석 화면 아래 '자료 현황' 펼침 채우기 (브라우저 전용) */
export async function initSources() {
  const tableEl = document.getElementById('src-table');
  const statusEl = document.getElementById('src-status');
  if (!tableEl || !statusEl) return;
  let data = null;
  try { const r = await fetch('data/sources.json'); data = r.ok ? await r.json() : null; } catch { data = null; }
  if (!data?.items?.length) { statusEl.textContent = '— 자료 현황을 불러오지 못했습니다'; return; }
  const sum = sourcesSummary(data.items);
  statusEl.textContent = `— ${sum.text}${sum.manual ? ` (수동 갱신 ${sum.manual}종 포함)` : ''}`;
  statusEl.className = sum.late ? 'src-late' : '';
  tableEl.innerHTML = sourcesTableHtml(data.items);
  if (sum.late) document.getElementById('src-details').open = true; // 확인할 것이 있으면 펼쳐서 보여 준다
}
