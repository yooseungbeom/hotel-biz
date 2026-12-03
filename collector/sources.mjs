// 자료 현황 집계 — 수집 결과 파일들의 날짜를 모아 web/data/sources.json을 만든다(인증키 불필요)
// 사용: node collector/sources.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildSources } from './sources-lib.mjs';
import { sourceStatus, sourcesSummary } from '../web/js/sources.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (...p) => {
  const f = join(ROOT, ...p);
  if (!existsSync(f)) return undefined;
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return undefined; }
};
// 큰 파일은 날짜 필드만 필요하므로 통째로 읽되 필요한 값만 넘긴다
const pick = (o, keys) => (o ? Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) : undefined);

const items = buildSources({
  meta: pick(load('web', 'data', 'meta.json'), ['generated', 'records']),
  visitors: pick(load('web', 'data', 'visitors.json'), ['generated', 'months', 'basis']),
  saturation: pick(load('web', 'data', 'saturation.json'), ['generated', 'visitorsTo', 'stayYm', 'poolSize']),
  inbound: pick(load('web', 'data', 'inbound.json'), ['generated', 'months', 'total']),
  tradesState: load('data', 'trades-state.json'),
  onbid: pick(load('web', 'data', 'onbid.json'), ['updated']),
  schools: pick(load('web', 'data', 'schools.json'), ['updated', 'kinderUpdated']),
  ivsLodging: pick(load('web', 'data', 'ivs-lodging.json') ?? load('data', 'ivs-lodging.json'), ['fetched', 'year']),
  korLodging: pick(load('web', 'data', 'kor-lodging.json') ?? load('data', 'kor-lodging.json'), ['fetched', 'year']),
  ivsParty: pick(load('web', 'data', 'ivs-party.json') ?? load('data', 'ivs-party.json'), ['year', 'extracted']),
  ivsQ: pick(load('web', 'data', 'ivs-2026q.json') ?? load('data', 'ivs-2026q.json'), ['year', 'extracted', 'quarters']),
  stations: pick(load('web', 'data', 'stations.json') ?? load('data', 'stations.json'), ['asOf']),
  lawwatch: pick(load('web', 'data', 'lawwatch.json'), ['generated', 'verifiedAt', 'summary', 'lastOk']),
});
const generated = new Date().toISOString();
writeFileSync(join(ROOT, 'web', 'data', 'sources.json'), JSON.stringify({ generated, items }));
const now = new Date();
for (const x of items) {
  const s = sourceStatus(x, now);
  console.log(`${s.level === 'ok' ? '✅' : s.level === 'manual' ? '🖐️' : '⚠️'} ${x.name} — 기준 ${x.asOf ?? '?'} · 받은 날 ${x.updated ?? '?'}${s.level === 'ok' ? '' : ` · ${s.text}`}`);
}
console.log(`완료: ${sourcesSummary(items, now).text} → web/data/sources.json`);
