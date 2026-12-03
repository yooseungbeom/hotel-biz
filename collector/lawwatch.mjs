// 법령·조례 자동 감시 — 국가법령정보센터(law.go.kr)의 현행 시행본을 앱이 쓰는 값과 맞춰 본다 → web/data/lawwatch.json
// 사용: node collector/lawwatch.mjs            (매일: 변동 감시)
//       node collector/lawwatch.mjs --baseline  (원문 대조를 마친 날: 인용 조문·별표의 기준 해시를 collector/law-watch.json에 다시 기록)
// 인증키가 필요 없고, 실패해도 다른 수집·배포를 막지 않는다(워크플로에서 continue-on-error).
// 접속이 막히거나 느려도 결과 파일은 반드시 쓴다 — 전체 시간 제한과 연속 실패 차단을 두고,
// 오늘 대조하지 못한 행은 마지막으로 확인된 상태(개정됨 포함)를 이어받는다(lawwatch-lib mergeRow).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ORDINANCES } from '../web/js/permit.mjs';
import {
  parseOrdinPage, parseOrdinHistory, ordinStatus, parseLawPage, parseLawHistory,
  articleText, bylList, flatText, textHash, lawStatus, summarize, mergeRow,
} from './lawwatch-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WATCH = join(ROOT, 'collector', 'law-watch.json');
const OUT = join(ROOT, 'web', 'data', 'lawwatch.json');
const SAVED = join(ROOT, 'data', 'lawwatch.json'); // 행마다 마지막으로 확인된 상태(CI가 커밋)
const BASELINE = process.argv.includes('--baseline');
const HOST = process.env.LAWWATCH_HOST || 'https://www.law.go.kr'; // 환경변수는 접속 실패 훈련용
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) hotel-biz-lawwatch' };
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, ''); // 한국 날짜

// 전체 시간 제한(기준 기록 때는 넉넉히)과 연속 실패 차단 — 사이트가 응답하지 않아도 몇 분 안에 끝나 결과를 남긴다
const DEADLINE = Date.now() + (BASELINE ? 30 : 9) * 60e3;
const MAX_STREAK = 3;
let failStreak = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, opt = {}, tries = 2) {
  if (failStreak >= MAX_STREAK) throw new Error('건너뜀: 연속 접속 실패로 중단');
  if (Date.now() > DEADLINE) throw new Error('건너뜀: 전체 시간 제한');
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000), ...opt });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      failStreak = 0;
      return buf;
    } catch (e) {
      if (i >= tries || Date.now() > DEADLINE) { failStreak += 1; throw e; }
      await sleep(1500 * i);
    }
  }
}
const text = async (url, opt) => (await get(url, opt)).toString('utf8');
const errMsg = (e) => String(e?.message || e).slice(0, 120);

const watch = JSON.parse(readFileSync(WATCH, 'utf8'));
let saved = null;
if (existsSync(SAVED)) { try { saved = JSON.parse(readFileSync(SAVED, 'utf8')); } catch { saved = null; } }
const prevOf = (list, name) => (list || []).find((x) => x.name === name) || null;

// ── 조례: 표의 공포번호·시행일 = 오늘 현행본인지 ──
const ordinances = [];
const seenOrd = new Set();
for (const o of ORDINANCES) {
  if (seenOrd.has(o.name)) continue; // 창원시처럼 구별로 나눠 적은 항목은 한 번만
  seenOrd.add(o.name);
  let row = { id: o.id, name: o.name, table: { ver: o.ver, date: o.date } };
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
  row = mergeRow(row, prevOf(saved?.ordinances, o.name), today);
  ordinances.push(row);
  console.log(`조례 ${row.status.padEnd(7)}${row.failed ? '(오늘 실패·이어받음)' : ''} ${o.name} ${row.cur ? `${row.cur.ver} ${row.cur.date}` : row.error || ''}${row.upcoming?.length ? ` | 예정 ${row.upcoming.map((u) => `${u.date} ${u.ver}`).join(', ')}` : ''}`);
  await sleep(250);
}

// ── 법령: 일련번호·시행일이 바뀌면 인용 조문·별표의 글을 해시로 견준다 ──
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
  let row = { name: law.name, short: law.short || law.name, items: (law.arts?.length || 0) + (law.byl?.length || 0) + (law.whole ? 1 : 0), baseHead: law.base?.head ?? null };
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
      row.baseHead = page.head;
    }
    Object.assign(row, law.base ? lawStatus(law.base, cur) : { status: 'unknown', changedItems: [], error: '기준 없음' });
    // 시행 예정 개정본 — 인용 조문이 바뀌는지 미리 본다(실패해도 현행 대조 결과는 살린다)
    row.upcoming = [];
    if (lsId && law.base) {
      try {
        const hist = parseLawHistory(await text(`${HOST}/LSW/lsHstListR.do?lsId=${lsId}&chrClsCd=010202`));
        for (const v of hist.filter((x) => x.ef > today).sort((a, b) => a.ef.localeCompare(b.ef)).slice(0, 3)) {
          let changedItems = null;
          try {
            const next = await itemHashes(law, v.lsiSeq, v.ef);
            changedItems = Object.keys(law.base.items).filter((k) => next[k] == null || next[k] !== law.base.items[k]);
          } catch { /* 대조 실패는 null로 남긴다 */ }
          row.upcoming.push({ ef: v.ef, no: v.no, changedItems });
        }
      } catch {
        // 연혁을 못 읽으면 직전에 알던 시행 예정 목록을 유지한다
        row.upcoming = prevOf(saved?.laws, law.name)?.upcoming || [];
      }
    }
  } catch (e) {
    Object.assign(row, { status: 'unknown', changedItems: [], upcoming: [], error: errMsg(e) });
  }
  row = mergeRow(row, prevOf(saved?.laws, law.name), today);
  laws.push(row);
  console.log(`법령 ${row.status.padEnd(7)}${row.failed ? '(오늘 실패·이어받음)' : ''} ${law.name} ${row.head || row.error || ''}${row.changedItems?.length ? ` | 바뀜 ${row.changedItems.join('·')}` : ''}${row.upcoming?.length ? ` | 예정 ${row.upcoming.map((u) => `${u.ef} ${u.no}${u.changedItems?.length ? `(${u.changedItems.join('·')})` : ''}`).join(', ')}` : ''}`);
  await sleep(250);
}

// ── 행정규칙(고시): 일련번호가 그대로인지 ──
const rules = [];
for (const r of watch.rules || []) {
  let row = { name: r.name, baseHead: r.base?.admRulSeq ?? null };
  try {
    const html = await text(`${HOST}/${encodeURIComponent('행정규칙')}/${encodeURIComponent(r.link)}`);
    const seq = (html.match(/id="admRulSeq"[^>]*value="(\d+)"/) || [])[1];
    if (!seq) throw new Error('고시 화면에서 일련번호를 찾지 못함');
    if (BASELINE) { r.base = { admRulSeq: seq }; row.baseHead = seq; }
    row.status = r.base?.admRulSeq === seq ? 'same' : 'changed';
    row.changedItems = row.status === 'changed' ? ['고시 개정'] : [];
    row.cur = seq;
  } catch (e) {
    Object.assign(row, { status: 'unknown', changedItems: [], error: errMsg(e) });
  }
  row = mergeRow(row, prevOf(saved?.rules, r.name), today);
  rules.push(row);
  console.log(`고시 ${row.status.padEnd(7)}${row.failed ? '(오늘 실패·이어받음)' : ''} ${r.name} ${row.cur || row.error || ''}`);
}

if (BASELINE) {
  const failed = [...ordinances, ...laws, ...rules].filter((x) => x.failed || x.status === 'unknown');
  if (failed.length) {
    console.error(`기준 기록 중단: ${failed.length}건을 대조하지 못했습니다(${failed.slice(0, 3).map((x) => x.name).join(', ')}…) — collector/law-watch.json을 바꾸지 않습니다`);
  } else {
    watch.verifiedAt = `${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}`;
    writeFileSync(WATCH, `${JSON.stringify(watch, null, 1)}\n`);
    console.log(`기준 기록: collector/law-watch.json (${watch.verifiedAt})`);
  }
}

const summary = summarize({ ordinances, laws: [...laws, ...rules] });
const generated = new Date().toISOString();
// lastOk: 마지막으로 한 건도 빠짐없이 대조한 때 — 화면과 알림이 '언제까지는 확실했는지' 보여 주는 데 쓴다
const lastOk = summary.unknown === 0 ? generated : (saved?.lastOk ?? null);
const out = { generated, today, verifiedAt: watch.verifiedAt ?? null, lastOk, ordinances, laws, rules, summary };
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out));
// 행마다 마지막으로 확인된 상태가 들어 있으므로 항상 저장한다(실패한 행은 직전 상태를 이어받은 채)
mkdirSync(dirname(SAVED), { recursive: true });
writeFileSync(SAVED, JSON.stringify(out));
console.log(`완료: ${summary.total}건 — 변동 ${summary.changed.length}, 시행 예정 ${summary.upcoming.length}, 오늘 대조 실패 ${summary.unknown} → web/data/lawwatch.json`);
if (summary.changed.length) console.log(`⚠ 바뀐 것: ${summary.changed.join(' / ')}`);
