// 숙소 목록 팝업 + 요금 기록 화면
// 흐름: 지역 분석(동 선택) 업종 막대 클릭 → 목록 → 숙소 클릭 → 딥링크·요금 기록
import { loadMapSido } from './data.mjs';
import { catLabel } from './format.mjs';
import { deepLinks, readRates, addRate, deleteRate, ratesForPlace, getAuthor, setAuthor } from './rates.mjs';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let backCtx = null; // 목록으로 돌아가기 컨텍스트

function show() { $('modal-backdrop').hidden = false; document.body.style.overflow = 'hidden'; }
export function closeModal() { $('modal-backdrop').hidden = true; document.body.style.overflow = ''; }

function bindModal() {
  $('modal-backdrop').addEventListener('click', (e) => { if (e.target === $('modal-backdrop')) closeModal(); });
  $('modal-close').addEventListener('click', closeModal);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('modal-backdrop').hidden) closeModal(); });
  // 지도 팝업 등 어디서든 data-rate-open 버튼으로 기록 화면 열기
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rate-open]');
    if (!b) return;
    try { openPlaceDetail(JSON.parse(decodeURIComponent(b.dataset.rateOpen))); } catch { /* 무시 */ }
  });
}

if (typeof document !== 'undefined') bindModal();

/** 동·업종별 영업 중 숙소 목록 */
export async function openPlaceList({ sido, sgg, dong, cat }) {
  backCtx = { sido, sgg, dong, cat };
  $('modal-title').textContent = `${sgg} ${dong} · ${catLabel(cat)}`;
  $('modal-body').innerHTML = '<div class="placeholder">목록 불러오는 중…</div>';
  show();
  const d = await loadMapSido(sido);
  if (!d) { $('modal-body').innerHTML = '<div class="placeholder">데이터를 불러오지 못했습니다</div>'; return; }
  const { idx, rows } = d;
  const places = rows
    .filter((r) => r[idx.sgg] === sgg && r[idx.dong] === dong && r[idx.cat] === cat && r[idx.status] === 'open')
    .map((r) => ({ name: r[idx.name], rooms: r[idx.rooms], addr: r[idx.addr], open: r[idx.open], sgg, dong }))
    .sort((a, b) => (b.rooms || 0) - (a.rooms || 0) || a.name.localeCompare(b.name, 'ko'));
  $('modal-title').textContent = `${sgg} ${dong} · ${catLabel(cat)} ${places.length}곳`;
  if (!places.length) { $('modal-body').innerHTML = '<div class="placeholder">영업 중 숙소가 없습니다</div>'; return; }
  const rates = readRates();
  $('modal-body').innerHTML = places
    .map((p, i) => {
      const recs = ratesForPlace(rates, p.name, sgg);
      const last = recs[0];
      return `<button type="button" class="place-row" data-i="${i}">
        <span class="nm">${esc(p.name)}</span>
        <span class="meta">${p.rooms ? `객실 ${p.rooms}` : ''}${last ? ` · 최근 기록 ${Number(last.price).toLocaleString('ko-KR')}원${last.soldout ? '(마감)' : ''}` : ''}</span>
        <span class="sub">${esc(p.addr || '')}</span>
      </button>`;
    })
    .join('');
  $('modal-body').querySelectorAll('.place-row').forEach((b) =>
    b.addEventListener('click', () => openPlaceDetail(places[Number(b.dataset.i)], true)),
  );
}

/** 숙소 상세: 딥링크 + 요금 기록 폼 + 이 숙소의 기록 */
export function openPlaceDetail(p, fromList = false) {
  $('modal-title').textContent = p.name;
  show();
  const links = deepLinks(p.name, p.sgg || '');
  const today = new Date();
  today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
  const todayStr = today.toISOString().slice(0, 10);
  $('modal-body').innerHTML = `
    ${fromList ? '<button type="button" class="chip" id="back-to-list">← 목록으로</button>' : ''}
    <div class="sub" style="margin:6px 0 10px">${esc(p.addr || '')}${p.rooms ? ` · 객실 ${p.rooms}실` : ''}</div>
    <div class="deep-links">현재 요금 보기:
      ${links.map((l) => `<a href="${l.url}" target="_blank" rel="noopener noreferrer">${l.label} ↗</a>`).join('')}
    </div>
    <form id="rate-form" class="rate-form">
      <label>날짜<input type="date" id="rf-date" value="${todayStr}" required /></label>
      <label>룸타입<input type="text" id="rf-room" placeholder="스탠다드" /></label>
      <label>1박 요금(원)<input type="number" id="rf-price" step="1000" min="0" placeholder="80000" /></label>
      <label class="chk"><input type="checkbox" id="rf-soldout" />마감(만실)</label>
      <label>기록자<input type="text" id="rf-by" value="${esc(getAuthor())}" placeholder="이름 (예: 승범)" /></label>
      <label class="wide">메모<input type="text" id="rf-memo" placeholder="주말가, 조식 포함 등" /></label>
      <button type="submit" class="btn">기록 저장</button>
      <span id="rf-saved" class="sub" hidden>저장됨 ✓</span>
    </form>
    <div id="rate-history"></div>`;
  if (fromList) $('back-to-list').addEventListener('click', () => backCtx && openPlaceList(backCtx));
  const renderHistory = () => {
    const recs = ratesForPlace(readRates(), p.name, p.sgg);
    $('rate-history').innerHTML = recs.length
      ? '<h4 class="sub" style="margin:14px 0 4px">이 숙소의 기록</h4>' +
        recs
          .map(
            (r) => `<div class="rate-row"><span>${r.date}${r.room ? ` · ${esc(r.room)}` : ''}${r.by ? ` <span class="sub">${esc(r.by)}</span>` : ''}</span>
             <b>${r.soldout ? '마감' : `${Number(r.price).toLocaleString('ko-KR')}원`}</b>
             ${r.memo ? `<span class="sub">${esc(r.memo)}</span>` : ''}
             <button type="button" class="chip" data-del="${r.id}">삭제</button></div>`,
          )
          .join('')
      : '';
    $('rate-history').querySelectorAll('[data-del]').forEach((b) =>
      b.addEventListener('click', () => { deleteRate(b.dataset.del); renderHistory(); }),
    );
  };
  renderHistory();
  $('rate-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const soldout = $('rf-soldout').checked;
    const price = Number($('rf-price').value) || 0;
    if (!soldout && price <= 0) { $('rf-price').focus(); return; }
    const by = $('rf-by').value.trim() || null;
    if (by) setAuthor(by);
    addRate({
      name: p.name, sgg: p.sgg || null, dong: p.dong || null,
      date: $('rf-date').value, room: $('rf-room').value.trim() || null,
      price: soldout ? price || null : price, soldout, memo: $('rf-memo').value.trim() || null,
      by,
    });
    $('rf-saved').hidden = false;
    setTimeout(() => { $('rf-saved').hidden = true; }, 1600);
    $('rf-price').value = '';
    $('rf-soldout').checked = false;
    renderHistory();
  });
}
