// 자동 감시 알림 — 법령·조례 개정, 시행 예정 개정, 자료 갱신 지연을 저장소 이슈로 한 번씩 알린다
// 사용(워크플로): GH_TOKEN=... node collector/notify.mjs      로컬에서 내용만 보려면: node collector/notify.mjs --dry
// 이슈를 만들지 못해도(권한·네트워크) 수집·배포는 계속된다.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildAlerts, pendingAlerts } from './notify-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry') || !process.env.GH_TOKEN;
const STATE = join(ROOT, 'data', 'notify-state.json');
const load = (f) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; } catch { return null; } };

const lawwatch = load(join(ROOT, 'web', 'data', 'lawwatch.json'));
const sources = load(join(ROOT, 'web', 'data', 'sources.json'))?.items ?? null;
const alerts = buildAlerts(lawwatch, sources);
const { toSend, state } = pendingAlerts(alerts, load(STATE) || {});
console.log(`알릴 내용 ${alerts.length}종, 새로 보낼 것 ${toSend.length}종${DRY ? ' (보내지 않고 내용만 표시)' : ''}`);

const sent = { ...(load(STATE) || {}) };
for (const k of Object.keys(sent)) if (!(k in state)) delete sent[k]; // 해소된 것은 기록에서 지운다
for (const a of toSend) {
  console.log(`\n■ ${a.title}\n${a.body}`);
  if (DRY) continue;
  try {
    const url = execFileSync('gh', ['issue', 'create', '--title', a.title, '--body', a.body], { encoding: 'utf8' }).trim();
    console.log(`→ 이슈 등록: ${url}`);
    sent[a.kind] = a.hash;
  } catch (e) {
    console.warn(`이슈 등록 실패(${String(e?.message || e).split('\n')[0]}) — 다음 실행에서 다시 시도합니다`);
  }
}
if (!DRY) writeFileSync(STATE, `${JSON.stringify(sent, null, 1)}\n`);
