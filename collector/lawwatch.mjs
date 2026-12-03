// 법령·조례 자동 감시 — 국가법령정보센터(law.go.kr)의 현행 시행본을 앱이 쓰는 값과 맞춰 본다 → web/data/lawwatch.json
// 사용: node collector/lawwatch.mjs            (매일: 변동 감시)
//       node collector/lawwatch.mjs --baseline  (원문 대조를 마친 날: 인용 조문·별표의 기준 해시를 collector/law-watch.json에 다시 기록)
// 인증키가 필요 없고, 실패해도 다른 수집·배포를 막지 않는다(워크플로에서 continue-on-error).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ORDINANCES } from '../web/js/permit.mjs';
import {
  parseOrdinPage, parseOrdinHistory, ordinStatus, parseLawPage, parseLawHistory,
  articleText, bylList, flatText, textHash, lawStatus, summarize,
} from './lawwatch-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WATCH = join(ROOT, 'collector', 'law-watch.json');
const OUT = join(ROOT, 'web', 'data', 'lawwatch.json');
const SAVED = join(ROOT, 'data', 'lawwatch.json'); // 마지막 성공본(CI가 커밋)
const BASELINE = process.argv.includes('--baseline');
const HOST = 'https://www.law.go.kr';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) hotel-biz-lawwatch' };
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, ''); // 한국 날짜

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, opt = {}, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000), ...opt });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(1500 * i);
    }
  }
}
const text = async (url, opt) => (await get(url, opt)).toString('utf8');
const errMsg = (e) => String(e?.message || e).slice(0, 120);

const watch = JSON.parse(readFileSync(WATCH, 'utf8'));

// ── 조례: 표의 공포번호·시행일 = 오늘 현행본인지 ──
const ordinances = [];
const seenOrd = new Set();
for (const o of ORDINANCES) {
  if (seenOrd.has(o.name)) continue; // 창원시처럼 구별로 나눠 적은 항목은 한 번만
  seenOrd.add(o.name);
  const row = { id: o.id, name: o.name, table: { ver: o.ver, date: o.date } };
  try {
    const page = parseOrdinPage(await text(`${HOST}/${encodeURIComponent('자치법규')}/${encodeURIComponent(o.name.replace(/\s+/g, ''))}`));
    if (!page) throw new Error('조례 화면에서 일련번호를 찾지 못함');
    const hst = await text(`${HOST}/LSW/ordinHstListR.do`, {
      method: 'POST', headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `ordinSeq=${page.ordinSeq}&ordinId=${page.ordinId}`,
    });
    Object.assign(row, ordinStatus({ ver: o.ver, date: o.date, next: o.next }, parseOrdinHistory(hst), today));
  } catch (e) {
    Object.assign(row, { status: 'unknown', upcoming: [], error: errMsg(e) });
  }
  ordinances.push(row);
  console.log(`조례 ${row.status.padEnd(7)} ${o.name} ${row.cur ? `${row.cur.ver} ${row.cur.date}` : row.error || ''}${row.upcoming?.length ? ` | 예정 ${row.upcoming.map((u) => `${u.date} ${u.ver}`).join(', ')}` : ''}`);
  await sleep(250);
}

// ── 법령: 일련번호가 바뀌면 인용 조문·별표의 글을 해시로 견준다 ──
async function itemHashes(law, lsiSeq, efYd) {
  const body = await text(`${HOST}/LSW/lsInfoR.do?lsiSeq=${lsiSeq}&chrClsCd=010202&urlMode=lsInfoP&efYd=${efYd}&ancYnChk=0`);
  const items = {};
  for (const art of law.arts || []) items[art] = textHash(articleText(body, art));
  if (law.whole) items['전체'] = textHash(flatText(body));
  if (law.byl?.length) {
    const list = bylList(body);
    for (const no of law.byl) {
      const b = list.find((x) => x.no === String(no));
      // 별표는 한글 파일 바이트 해시 — 2026-12-03 확인: 개정본이 바뀌어도 손대지 않은 별표 파일은 바이트가 같다(국토계획법 시행령 3개 개정본 × 10개 별표)
      items[`별표 ${no}`] = b ? createHash('sha256').update(await get(`${HOST}/LSW/flDownload.do?gubun=&flSeq=${b.hwp}&bylClsCd=110201`)).digest('hex').slice(0, 16) : null;
      await sleep(150);
    }
  }
  return items;
}

const laws = [];
for (const law of watch.laws) {
  const row = { name: law.name, short: law.short || law.name, items: (law.arts?.length || 0) + (law.byl?.length || 0) + (law.whole ? 1 : 0), baseHead: law.base?.head ?? null };
  try {
    const pageHtml = await text(`${HOST}/LSW/lsInfoP.do?lsNm=${encodeURIComponent(law.name)}`);
    const page = parseLawPage(pageHtml, today);
    if (!page) throw new Error('법령 화면에서 일련번호를 찾지 못함');
    const lsId = (pageHtml.match(/id="lsId"[^>]*value="(\d+)"/) || [])[1];
    const cur = { lsiSeq: page.lsiSeq, efYd: page.efYd, head: page.head, items: null };
    if (BASELINE || !law.base || page.lsiSeq !== law.base.lsiSeq || page.efYd !== law.base.efYd) cur.items = await itemHashes(law, page.lsiSeq, page.efYd);
    if (BASELINE) {
      const missing = Object.entries(cur.items).filter(([, h]) => h == null).map(([k]) => k);
      if (missing.length) throw new Error(`기준 해시를 만들지 못한 항목: ${missing.join(', ')}`);
      law.base = { lsiSeq: page.lsiSeq, efYd: page.efYd, head: page.head, items: cur.items };
    }
    Object.assign(row, law.base ? lawStatus(law.base, cur) : { status: 'unknown', changedItems: [], error: '기준 없음' });
    // 시행 예정 개정본 — 인용 조문이 바뀌는지 미리 본다
    row.upcoming = [];
    if (lsId && law.base) {
      const hist = parseLawHistory(await text(`${HOST}/LSW/lsHstListR.do?lsId=${lsId}&chrClsCd=010202`));
      for (const v of hist.filter((x) => x.ef > today).sort((a, b) => a.ef.localeCompare(b.ef)).slice(0, 3)) {
        let changedItems = null;
        try {
          const next = await itemHashes(law, v.lsiSeq, v.ef);
          changedItems = Object.keys(law.base.items).filter((k) => next[k] == null || next[k] !== law.base.items[k]);
        } catch { /* 대조 실패는 null로 남긴다 */ }
        row.upcoming.push({ ef: v.ef, no: v.no, changedItems });
      }
    }
  } catch (e) {
    Object.assign(row, { status: 'unknown', changedItems: [], upcoming: [], error: errMsg(e) });
  }
  laws.push(row);
  console.log(`법령 ${row.status.padEnd(7)} ${law.name} ${row.head || row.error || ''}${row.changedItems?.length ? ` | 바뀜 ${row.changedItems.join('·')}` : ''}${row.upcoming?.length ? ` | 예정 ${row.upcoming.map((u) => `${u.ef} ${u.no}${u.changedItems?.length ? `(${u.changedItems.join('·')})` : ''}`).join(', ')}` : ''}`);
  await sleep(250);
}

// ── 행정규칙(고시): 일련번호가 그대로인지 ──
const rules = [];
for (const r of watch.rules || []) {
  const row = { name: r.name };
  try {
    const html = await text(`${HOST}/${encodeURIComponent('행정규칙')}/${encodeURIComponent(r.link)}`);
    const seq = (html.match(/id="admRulSeq"[^>]*value="(\d+)"/) || [])[1];
    if (!seq) throw new Error('고시 화면에서 일련번호를 찾지 못함');
    if (BASELINE) r.base = { admRulSeq: seq };
    row.status = r.base?.admRulSeq === seq ? 'same' : 'changed';
    row.cur = seq;
  } catch (e) {
    Object.assign(row, { status: 'unknown', error: errMsg(e) });
  }
  rules.push(row);
  console.log(`고시 ${row.status.padEnd(7)} ${r.name} ${row.cur || row.error || ''}`);
}

if (BASELINE) {
  watch.verifiedAt = `${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}`;
  writeFileSync(WATCH, `${JSON.stringify(watch, null, 1)}\n`);
  console.log(`기준 기록: collector/law-watch.json (${watch.verifiedAt})`);
}

const summary = summarize({ ordinances, laws: [...laws, ...rules.map((r) => ({ name: r.name, status: r.status, changedItems: r.status === 'changed' ? ['고시 개정'] : [] }))] });
const out = { generated: new Date().toISOString(), today, verifiedAt: watch.verifiedAt ?? null, ordinances, laws, rules, summary };
// 확인 실패가 있으면 마지막 성공본의 날짜를 함께 싣는다(화면에서 '마지막 확인일'을 보여 주려고)
let saved = null;
if (existsSync(SAVED)) { try { saved = JSON.parse(readFileSync(SAVED, 'utf8')); } catch { /* 무시 */ } }
if (summary.unknown && saved?.generated) out.lastOk = saved.generated;
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out));
// 절반 넘게 확인됐으면 마지막 성공본으로 저장
if (summary.unknown <= summary.total / 2) writeFileSync(SAVED, JSON.stringify(out));
console.log(`완료: ${summary.total}건 — 변동 ${summary.changed.length}, 시행 예정 ${summary.upcoming.length}, 확인 실패 ${summary.unknown} → web/data/lawwatch.json`);
if (summary.changed.length) console.log(`⚠ 바뀐 것: ${summary.changed.join(' / ')}`);
