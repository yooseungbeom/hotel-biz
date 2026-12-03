// 자동 감시 알림 — 사람이 손봐야 하는 일만 골라 저장소 이슈로 알린다 (순수 로직)
//  law-changed : 조례·법령 인용 조문이 개정돼 앱의 값과 달라짐 → 원문 대조 후 표·문구를 고쳐야 함
//  law-upcoming: 시행 예정 개정본에서 인용 조문이 바뀜 → 시행일 전에 미리 대조
//  law-unknown : 자동 대조가 통째로 실패(접속 차단 등)
//  sources-late: 자료 갱신이 멈췄거나 새 자료가 나올 때가 지남(수동 갱신 자료 포함)
// 같은 내용은 한 번만 알린다(내용 해시를 data/notify-state.json에 기록) — 해소되면 기록을 지워 다시 생길 때 또 알린다.
import { createHash } from 'node:crypto';
import { sourceStatus } from '../web/js/sources.mjs';

const hashOf = (lines) => createHash('sha256').update([...lines].sort().join('\n'), 'utf8').digest('hex').slice(0, 12);
const list = (xs) => xs.map((x) => `- ${x}`).join('\n');
const SITE = 'https://yooseungbeom.github.io/hotel-biz/';

/** @returns [{kind, title, body, hash}] */
export function buildAlerts(lawwatch, sources, now = new Date()) {
  const out = [];
  const s = lawwatch?.summary;
  if (s?.changed?.length) {
    out.push({
      kind: 'law-changed', hash: hashOf(s.changed),
      title: `[자동 감시] 법령·조례 개정 감지 ${s.changed.length}건`,
      body: `국가법령정보센터의 현행 시행본이 앱에 적어 둔 값과 달라졌습니다.\n\n${list(s.changed)}\n\n` +
        '**할 일**\n1. 개정 원문에서 숙박 관련 조문·별표(이격거리 등)가 바뀌었는지 대조합니다.\n' +
        '2. 조례는 `web/js/permit.mjs`의 `ORDINANCES` 표(ver·date·거리), 법령은 인용 문구를 고칩니다.\n' +
        '3. 법령은 `node collector/lawwatch.mjs --baseline`으로 기준 해시를 다시 기록합니다.\n\n' +
        `고치기 전까지 앱은 해당 지역 판정을 '조건부'로 낮추고 개정 사실을 화면에 표시합니다. (${SITE})`,
    });
  }
  if (s?.upcomingChanged?.length) {
    out.push({
      kind: 'law-upcoming', hash: hashOf(s.upcomingChanged),
      title: `[자동 감시] 시행 예정 개정 ${s.upcomingChanged.length}건 — 인용 조문이 바뀝니다`,
      body: `아직 시행 전이지만, 시행되면 앱이 인용하는 조문이 달라지는 개정본입니다(조문 단위로 견준 결과라 숙박과 무관한 항·호의 변경일 수도 있습니다).\n\n${list(s.upcomingChanged)}\n\n` +
        '시행일 전에 원문을 대조해 두면, 시행일에 판정이 낮아지는 일 없이 넘어갈 수 있습니다(조례는 `ORDINANCES` 항목의 `next`에 미리 대조한 개정본을 적어 둡니다).',
    });
  }
  if (s && s.unknown >= s.total && s.total > 0) {
    out.push({
      kind: 'law-unknown', hash: hashOf([`unknown:${s.total}`]),
      title: '[자동 감시] 법령·조례 자동 대조 실패',
      body: `국가법령정보센터 대조 ${s.total}건이 모두 실패했습니다(수집 서버에서 접속이 막혔을 수 있습니다).\n\n` +
        `마지막 성공: ${lawwatch.lastOk ?? '없음'}\n\n화면에는 '대조하지 못함'으로 표시됩니다. 내 컴퓨터에서 \`node collector/lawwatch.mjs\`를 돌려 확인할 수 있습니다.`,
    });
  }
  const late = (sources || []).map((x) => ({ x, st: sourceStatus(x, now) })).filter(({ x, st }) => x.id !== 'law' && (st.level === 'late' || st.level === 'unknown'));
  if (late.length) {
    const lines = late.map(({ x, st }) => `${x.name} — ${st.text} (기준 ${x.asOf ?? '?'}, 마지막 ${x.updated ?? '없음'}${x.note ? `, ${x.note}` : ''})`);
    out.push({
      kind: 'sources-late', hash: hashOf(late.map(({ x, st }) => `${x.id}:${st.level}:${x.updated ?? ''}:${x.asOf ?? ''}`)),
      title: `[자동 감시] 자료 갱신 지연 ${late.length}종`,
      body: `자동 수집이 멈췄거나, 새 자료가 나올 때가 지났는데 예전 자료를 쓰고 있습니다.\n\n${list(lines)}\n\n` +
        '자동 수집 자료는 Actions 실행 기록의 실패 단계를, 수동 갱신 자료(역 좌표·외래관광객조사 원자료·분기 잠정치·브이월드 인증키)는 원 출처의 새 자료를 확인하세요.',
    });
  }
  return out;
}

/** 이미 알린 내용(state: {kind: hash})을 빼고 보낼 것만. 해소된 종류는 state에서 지운다 */
export function pendingAlerts(alerts, state = {}) {
  const next = {};
  const toSend = [];
  for (const a of alerts) {
    next[a.kind] = a.hash;
    if (state[a.kind] !== a.hash) toSend.push(a);
  }
  return { toSend, state: next };
}
