// 법령·조례 자동 감시 — 순수 로직 (수집 스크립트·테스트 공유)
// 앱의 판정은 2026-12-03에 원문과 3회 대조한 조례 표(web/js/permit.mjs ORDINANCES)와 법령 조문에 기대고 있다.
// 원문이 바뀌면 값이 틀릴 수 있으므로 매일 국가법령정보센터의 현행 시행본과 맞춰 보고, 달라지면 화면에 알리고 판정을 낮춘다.
//  - 조례: 표의 공포번호·시행일 = 오늘 현행본인지. 시행 예정(미시행) 개정본도 함께 기록.
//  - 법령: 법령 일련번호(lsiSeq)가 그대로면 변동 없음. 바뀌었으면 '인용한 조문·별표의 글'을 해시로 견줘
//          인용 부분이 그대로면 amended(알림 없음), 달라졌으면 changed(알림).
// 값(이격거리 등)을 자동으로 고치지는 않는다 — 법령 문구를 기계가 읽어 숫자를 바꾸면 틀려도 모르게 되므로, 바뀐 사실만 자동으로 잡는다.
import { createHash } from 'node:crypto';

/** '2026. 7. 13.' · '2026.12.2' → '20260713' */
export const dnum = (s) => String(s).replace(/\s/g, '').replace(/\.$/, '').split('.').map((x, i) => (i ? x.padStart(2, '0') : x)).join('');
/** '20260713' → '2026.7.13' (조례 표의 표기) */
export const dotDate = (ymd) => `${ymd.slice(0, 4)}.${Number(ymd.slice(4, 6))}.${Number(ymd.slice(6, 8))}`;
/** 공포 문구('서울특별시조례 제10139호, 2026. 7. 13., 일부개정') → '제10139호' */
export const promNo = (prom) => (String(prom).match(/제\s*[0-9]+(?:-[0-9]+)?\s*호/) || [null])[0]?.replace(/\s/g, '') ?? null;

const ent = (s) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
/** HTML → 한 줄 글(태그·공백 차이를 없앤 비교용) */
export const flatText = (h) => ent(String(h).replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ')
  .replace(/<img[^>]*\balt="([^"]{12,})"[^>]*>/gi, ' $1 ')
  .replace(/<\/?(?:a|b|i|u|em|strong|span|label|font|sub|sup)\b[^>]*>/gi, '') // 글자 사이의 꾸밈 태그는 띄어쓰기를 만들지 않는다
  .replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
export const textHash = (text) => (text == null ? null : createHash('sha256').update(String(text).replace(/\s+/g, ''), 'utf8').digest('hex').slice(0, 16));

// ── 조례 ─────────────────────────────────────────────
/** 자치법규 이름 링크 화면 → {ordinSeq, ordinId} (없으면 null) */
export function parseOrdinPage(html) {
  const seq = (String(html).match(/ordinValue\.ordinSeq\s*=\s*'(\d+)'/) || [])[1];
  const id = (String(html).match(/ordinValue\.ordinId\s*=\s*'(\d+)'/) || [])[1];
  return seq && id ? { ordinSeq: seq, ordinId: id } : null;
}

/** 연혁 목록(ordinHstListR.do) → [{seq, ef:'YYYYMMDD', prom, no}] 시행일 내림차순 */
export function parseOrdinHistory(html) {
  const out = [];
  const re = /ordinViewOrdinHst\('(\d+)','[YN]'\)[\s\S]*?\[시행\s*([0-9. ]+)\]\s*\[([^\]]+)\]/g;
  let m;
  while ((m = re.exec(String(html)))) out.push({ seq: m[1], ef: dnum(m[2]), prom: m[3].trim(), no: promNo(m[3]) });
  return out.sort((a, b) => b.ef.localeCompare(a.ef));
}

/**
 * 조례 표 항목(entry: {ver, date, next?}) ↔ 연혁.
 * same: 오늘 현행본이 표와 같음(또는 미리 대조해 둔 개정본 next와 같음 → via:'next')
 * changed: 다른 본이 시행 중 → 표의 값은 개정 전 기준일 수 있음
 * unknown: 연혁을 읽지 못함
 */
export function ordinStatus(entry, versions, today) {
  const cur = (versions || []).find((v) => v.ef <= today);
  if (!cur) return { status: 'unknown', upcoming: [] };
  const lab = (v) => ({ ver: v.no, date: dotDate(v.ef) });
  const eq = (v, e) => !!e && v.no === e.ver && v.ef === dnum(e.date);
  const upcoming = versions.filter((v) => v.ef > today).sort((a, b) => a.ef.localeCompare(b.ef))
    .map((v) => (eq(v, entry.next) ? { ...lab(v), verified: true } : lab(v)));
  if (eq(cur, entry)) return { status: 'same', cur: lab(cur), upcoming };
  if (eq(cur, entry.next)) return { status: 'same', via: 'next', cur: lab(cur), upcoming };
  return { status: 'changed', cur: lab(cur), upcoming };
}

// ── 법령 ─────────────────────────────────────────────
/**
 * 법령 이름 링크 화면(lsInfoP.do?lsNm=) → {lsiSeq, efYd(오늘 현행 시행일), upcomingEfYd, head}.
 * 같은 공포분이 조문별로 나눠 시행되면 스크립트의 efYd는 마지막(미시행) 시행일일 수 있어, 머리말 [시행 …]이 오늘 이전이면 그 값을 쓴다.
 */
export function parseLawPage(html, today) {
  const h = String(html);
  const lsiSeq = (h.match(/id="lsiSeq"[^>]*value="(\d+)"/) || [])[1];
  if (!lsiSeq) return null;
  let efYd = (h.match(/efYd\s*=\s*'(\d+)/) || [])[1] || null;
  const hm = h.match(/class="btnBotPop"[^>]*>[^<\[]*(\[시행\s*([0-9. ]+)\]\s*\[[^\]]*\])/);
  const head = hm ? hm[1].replace(/\s+/g, ' ').trim() : null;
  let upcomingEfYd = null;
  if (hm) {
    // 머리말의 [시행 …]이 오늘 기준 현행 시행일 — 스크립트 값은 미시행 조문의 시행일(미래)이거나 공포일(과거)일 수 있어 머리말을 우선한다
    const headYd = dnum(hm[2]);
    if (headYd <= today) {
      if (efYd && efYd > today) upcomingEfYd = efYd;
      efYd = headYd;
    } else if (!efYd) efYd = headYd;
  }
  return { lsiSeq, efYd, upcomingEfYd, head };
}

/** 법령 연혁 목록(lsHstListR.do) → [{lsiSeq, anc(공포일), no(공포번호), ef(시행일)}] 시행일 내림차순 — 시행 예정본(ef > 오늘) 포함 */
export function parseLawHistory(html) {
  const out = [];
  const seen = new Set();
  const re = /lsViewLsHst2\('(\d+)',\s*'(\d{8})',\s*'(\d+)',\s*'(\d{8})'/g;
  let m;
  while ((m = re.exec(String(html)))) {
    if (seen.has(m[1] + m[4])) continue; // 한글·영문 연혁에 같은 줄이 두 번 나온다
    seen.add(m[1] + m[4]);
    out.push({ lsiSeq: m[1], anc: m[2], no: `제${Number(m[3])}호`, ef: m[4] });
  }
  return out.sort((a, b) => b.ef.localeCompare(a.ef));
}

/** '제3조의2' → 본문 닻 이름 'J3:2' */
const anchorOf = (art) => {
  const m = String(art).match(/^제(\d+)조(?:의(\d+))?$/);
  return m ? `J${m[1]}:${m[2] || 0}` : null;
};

/** 법령 본문 HTML(lsInfoR.do)에서 조문 하나의 글(다음 조문 닻 전까지). 없으면 null */
export function articleText(html, art) {
  const h = String(html);
  const name = anchorOf(art);
  if (!name) return null;
  const at = h.search(new RegExp(`<a [^>]*(?:name|id)="${name}"`));
  if (at < 0) return null;
  const rest = h.slice(at + 1);
  const next = rest.search(/<a [^>]*(?:name|id)="J\d+:\d+"|\[별표 \d|<div[^>]*class="[^"]*(?:buchik|pgroup_bu)/);
  const t = flatText(next < 0 ? rest : rest.slice(0, next)).replace(/^[^제]*(?=제\d+조)/, '');
  return t || null;
}

/** 법령 본문 HTML의 별표 목록 → [{no:'1의2', title, hwp(flSeq), pdf(flSeq)}] */
export function bylList(html) {
  const out = [];
  const re = /\[별표 (\d+)(?:의(\d+))?\]\s*([^<]*)<\/a>\s*<a href="flDownload\.do\?gubun=&amp;flSeq=(\d+)&amp;bylClsCd=\d+">\s*<img alt="HWP[\s\S]{0,400}?<a href="flDownload\.do\?gubun=&amp;flSeq=(\d+)&amp;bylClsCd=\d+">\s*<img alt="PDF/g;
  let m;
  while ((m = re.exec(String(html)))) out.push({ no: m[2] ? `${m[1]}의${m[2]}` : m[1], title: ent(m[3]).trim(), hwp: m[4], pdf: m[5] });
  return out;
}

/**
 * 기준(base: {lsiSeq, head, items:{이름: 해시}}) ↔ 지금(cur: {lsiSeq, head, items|null}).
 * same: 법령 일련번호 그대로 / amended: 개정됐지만 인용 조문·별표는 그대로 / changed: 인용 부분이 달라짐(changedItems) / unknown: 대조 못 함
 */
export function lawStatus(base, cur) {
  if (!cur?.lsiSeq) return { status: 'unknown', changedItems: [] };
  // 일련번호뿐 아니라 시행일도 같아야 같은 본이다 — 같은 공포분이 조문별로 나눠 시행되면 일련번호는 그대로인 채 시행일만 넘어간다(건축법 2026.11.12 → 2027.2.12)
  const sameEf = base.efYd == null || cur.efYd == null || base.efYd === cur.efYd;
  if (cur.lsiSeq === base.lsiSeq && sameEf) return { status: 'same', changedItems: [], head: cur.head };
  if (!cur.items) return { status: 'unknown', changedItems: [], head: cur.head };
  const changedItems = Object.keys(base.items || {}).filter((k) => cur.items[k] == null || cur.items[k] !== base.items[k]);
  return { status: changedItems.length ? 'changed' : 'amended', changedItems, head: cur.head };
}

/**
 * 오늘 결과 행(row)과 직전 기록(prev)을 합친다.
 *  - 오늘 대조에 성공한 행: 대조일(checkedAt)을 적는다.
 *  - 오늘 조회에 실패한 행(status 'unknown'): 직전에 확인된 상태를 그대로 이어받고 failed 표시를 남긴다.
 *    조회 실패 한 번에 '개정됨' 표시가 풀려 옛 표 기준의 가능·불가 판정이 다시 나가는 일을 막는다.
 *    단, 그 사이 표(조례: ver·date)나 기준(법령: baseHead)을 고쳤으면 옛 상태는 더는 맞지 않으므로 이어받지 않는다.
 */
export function mergeRow(row, prev, today) {
  if (row.status !== 'unknown') return { ...row, checkedAt: today };
  const sameBasis = prev && (row.table
    ? prev.table?.ver === row.table.ver && prev.table?.date === row.table.date
    : (prev.baseHead ?? null) === (row.baseHead ?? null));
  if (sameBasis && prev.status && prev.status !== 'unknown') {
    const { failed: _f, error: _e, ...kept } = prev;
    return { ...kept, failed: true, ...(row.error ? { error: row.error } : {}) };
  }
  return { ...row, failed: true };
}

/** 화면·알림용 요약 — changed에는 이어받은 개정도 들어가고, unknown은 '오늘 대조하지 못한 건수'다 */
export function summarize(w) {
  const ords = w?.ordinances || [];
  const laws = w?.laws || [];
  const changed = [
    ...ords.filter((o) => o.status === 'changed').map((o) => `${o.name}(${o.cur?.ver ?? '?'}, ${o.cur?.date ?? '?'} 시행)`),
    ...laws.filter((l) => l.status === 'changed').map((l) => `${l.name} ${l.changedItems.join('·')}`),
  ];
  const upcoming = [
    ...ords.flatMap((o) => (o.upcoming || []).map((u) => `${o.name} ${u.date} 시행 예정(${u.ver})${u.verified ? ' — 미리 대조함' : ''}`)),
    ...laws.flatMap((l) => (l.upcoming || []).map((u) =>
      `${l.name} ${dotDate(u.ef)} 시행 예정(${u.no}) — ${u.changedItems == null ? '인용 조문 대조 못 함' : u.changedItems.length ? `인용 조문 바뀜: ${u.changedItems.join('·')}` : '인용 조문 변동 없음'}`)),
  ];
  // 시행 예정본에서 인용 조문이 바뀌는 것 — 시행일 전에 표·문구를 고쳐야 하는 목록
  const upcomingChanged = laws.flatMap((l) => (l.upcoming || []).filter((u) => u.changedItems?.length).map((u) => ({ ef: u.ef, t: `${l.name} ${dotDate(u.ef)}(${u.no}) ${u.changedItems.join('·')}` })))
    .sort((a, b) => a.ef.localeCompare(b.ef)).map((x) => x.t); // 시행일이 이른 것부터
  const unknown = [...ords, ...laws].filter((x) => x.failed || x.status === 'unknown').length;
  return { total: ords.length + laws.length, changed, upcoming, upcomingChanged, unknown, ok: changed.length === 0 && unknown === 0 };
}
