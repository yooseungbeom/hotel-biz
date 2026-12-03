import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dnum, dotDate, promNo, parseOrdinPage, parseOrdinHistory, ordinStatus,
  parseLawPage, parseLawHistory, articleText, bylList, textHash, lawStatus, summarize, mergeRow,
} from '../collector/lawwatch-lib.mjs';

test('dnum·dotDate: 시행일 표기를 서로 바꾼다', () => {
  assert.equal(dnum('2026. 7. 13.'), '20260713');
  assert.equal(dnum('2026.12.2'), '20261202');
  assert.equal(dotDate('20260713'), '2026.7.13');
  assert.equal(dotDate('20261202'), '2026.12.2');
});

test('promNo: 공포 문구에서 공포번호만 뽑는다', () => {
  assert.equal(promNo('서울특별시조례 제10139호, 2026. 7. 13., 일부개정'), '제10139호');
  assert.equal(promNo('대통령령 제36878호, 2026. 12. 1., 타법개정'), '제36878호');
  assert.equal(promNo('알 수 없음'), null);
});

const ORD_PAGE = `<script>var ordinValue = {}; ordinValue.ordinSeq = '2012345'; ordinValue.ordinId = '2001234';</script>`;
const ORD_HST = `
<li><a href="#" onclick="ordinViewOrdinHst('2099999','N');return false;">천안시 도시계획 조례</a> <span>[시행 2027. 2. 1.] [충청남도천안시조례 제2990호, 2026. 11. 20., 전부개정]</span></li>
<li><a href="#" onclick="ordinViewOrdinHst('1932763','Y');return false;">천안시 도시계획 조례</a> <span>[시행 2024. 5. 17.] [충청남도천안시조례 제2613호, 2024. 5. 17., 일부개정]</span></li>
<li><a href="#" onclick="ordinViewOrdinHst('1800000','N');return false;">천안시 도시계획 조례</a> <span>[시행 2023. 1. 2.] [충청남도천안시조례 제2500호, 2023. 1. 2., 일부개정]</span></li>`;

test('parseOrdinPage·parseOrdinHistory: 조례 일련번호와 연혁(시행일 내림차순)', () => {
  assert.deepEqual(parseOrdinPage(ORD_PAGE), { ordinSeq: '2012345', ordinId: '2001234' });
  assert.equal(parseOrdinPage('<html></html>'), null);
  const v = parseOrdinHistory(ORD_HST);
  assert.deepEqual(v.map((x) => [x.seq, x.ef, x.no]), [['2099999', '20270201', '제2990호'], ['1932763', '20240517', '제2613호'], ['1800000', '20230102', '제2500호']]);
});

test('ordinStatus: 표의 공포번호·시행일이 오늘 현행본과 같으면 same, 시행 예정본은 upcoming으로 따로', () => {
  const v = parseOrdinHistory(ORD_HST);
  const s = ordinStatus({ ver: '제2613호', date: '2024.5.17' }, v, '20261203');
  assert.equal(s.status, 'same');
  assert.deepEqual(s.cur, { ver: '제2613호', date: '2024.5.17' });
  assert.deepEqual(s.upcoming, [{ ver: '제2990호', date: '2027.2.1' }]);
});

test('ordinStatus: 개정본이 시행되면 changed — 미리 대조해 둔 개정본(next)이면 same(via next)', () => {
  const v = parseOrdinHistory(ORD_HST);
  const changed = ordinStatus({ ver: '제2613호', date: '2024.5.17' }, v, '20270201');
  assert.equal(changed.status, 'changed');
  assert.deepEqual(changed.cur, { ver: '제2990호', date: '2027.2.1' });
  assert.deepEqual(changed.upcoming, []);
  const pre = ordinStatus({ ver: '제2613호', date: '2024.5.17', next: { ver: '제2990호', date: '2027.2.1' } }, v, '20270201');
  assert.equal(pre.status, 'same');
  assert.equal(pre.via, 'next');
  // 시행 예정본이 미리 대조한 것과 같으면 verified 표시
  const up = ordinStatus({ ver: '제2613호', date: '2024.5.17', next: { ver: '제2990호', date: '2027.2.1' } }, v, '20261203');
  assert.deepEqual(up.upcoming, [{ ver: '제2990호', date: '2027.2.1', verified: true }]);
});

test('ordinStatus: 연혁을 못 읽으면 unknown', () => {
  assert.equal(ordinStatus({ ver: '제1호', date: '2020.1.1' }, [], '20261203').status, 'unknown');
});

const LAW_PAGE = `<input type="hidden" id="lsiSeq" value="288701" /> <title>건축법 | 국가법령정보센터</title>
<script>var efYd = '20270212';</script>
<a class="btnBotPop" href="#">건축법 [시행 2026. 11. 12.] [법률 제21880호, 2026. 8. 11., 일부개정]</a>`;

test('parseLawPage: 스크립트의 시행일이 미래(나눠 시행)면 머리말의 현행 시행일을 쓴다', () => {
  assert.deepEqual(parseLawPage(LAW_PAGE, '20261203'), { lsiSeq: '288701', efYd: '20261112', upcomingEfYd: '20270212', head: '[시행 2026. 11. 12.] [법률 제21880호, 2026. 8. 11., 일부개정]' });
  assert.equal(parseLawPage('<html></html>', '20261203'), null);
  // 스크립트 값이 머리말보다 이르면(공포일 등) 머리말의 현행 시행일을 쓴다 — 2026-12-03 실례: 부가가치세법 시행령(스크립트 20260227, 머리말 2026. 4. 1.)
  const early = LAW_PAGE.replace("'20270212'", "'20260227'").replace('[시행 2026. 11. 12.]', '[시행 2026. 4. 1.]');
  assert.deepEqual([parseLawPage(early, '20261203').efYd, parseLawPage(early, '20261203').upcomingEfYd], ['20260401', null]);
});

const BODY = `
<a name="J3:0" id="J3:0"></a><div class="pgroup"><p><label> 제3조(공중위생영업의 신고 및 폐업신고) </label> ① 공중위생영업을 하고자 하는 자는 <a href="#">신고</a>하여야 한다.</p></div>
<a name="J3:2" id="J3:2"></a><div class="pgroup"><p><label> 제3조의2(공중위생영업의 승계) </label> ① 영업을 양도하면   지위를 승계한다.</p></div>
<a name="J4:0" id="J4:0"></a><div class="pgroup"><p><label> 제4조(공중위생영업자의 위생관리의무등) </label> 생략</p></div>
<a href="#">[별표 1] 용도별 건축물의 종류(제3조의5 관련)</a> <a href="flDownload.do?gubun=&amp;flSeq=1001&amp;bylClsCd=110201"> <img alt="HWP 파일 다운로드" /></a> <a href="flDownload.do?gubun=&amp;flSeq=1002&amp;bylClsCd=110201"> <img alt="PDF 파일 다운로드" /></a>
<a href="#">[별표 1의2] 다른 표</a> <a href="flDownload.do?gubun=&amp;flSeq=1003&amp;bylClsCd=110201"> <img alt="HWP 파일 다운로드" /></a> <a href="flDownload.do?gubun=&amp;flSeq=1004&amp;bylClsCd=110201"> <img alt="PDF 파일 다운로드" /></a>`;

test('articleText: 조문 하나의 글만 뽑는다(가지조문 포함) — 태그·공백 차이는 무시', () => {
  assert.equal(articleText(BODY, '제3조'), '제3조(공중위생영업의 신고 및 폐업신고) ① 공중위생영업을 하고자 하는 자는 신고하여야 한다.');
  assert.equal(articleText(BODY, '제3조의2'), '제3조의2(공중위생영업의 승계) ① 영업을 양도하면 지위를 승계한다.');
  assert.equal(articleText(BODY, '제99조'), null);
  // 태그나 공백만 다른 본문은 같은 해시
  const other = BODY.replace('<a href="#">신고</a>', '<b>신고</b>').replace('양도하면   지위', '양도하면 지위');
  assert.equal(textHash(articleText(other, '제3조')), textHash(articleText(BODY, '제3조')));
  assert.notEqual(textHash(articleText(BODY.replace('신고</a>하여야', '신고</a>할 수'), '제3조')), textHash(articleText(BODY, '제3조')));
});

test('bylList: 별표 번호와 한글 파일 일련번호', () => {
  assert.deepEqual(bylList(BODY).map((b) => [b.no, b.hwp]), [['1', '1001'], ['1의2', '1003']]);
});

test('lawStatus: 법령 일련번호가 같으면 same, 바뀌었으면 인용 조문 해시로 가린다', () => {
  const base = { lsiSeq: '100', head: '[시행 2026. 1. 1.] [법률 제1호, 2025. 12. 1., 일부개정]', items: { 제3조: 'aaaa', '별표 1': 'bbbb' } };
  assert.equal(lawStatus(base, { lsiSeq: '100', head: base.head }).status, 'same');
  // 같은 공포분이 조문별로 나눠 시행되면 일련번호는 그대로인데 시행일만 바뀐다 → 같은 본으로 보지 않고 조문을 다시 견준다
  const split = { ...base, efYd: '20261112' };
  assert.equal(lawStatus(split, { lsiSeq: '100', efYd: '20261112', head: base.head }).status, 'same');
  assert.equal(lawStatus(split, { lsiSeq: '100', efYd: '20270212', head: 'h', items: { 제3조: 'zzzz', '별표 1': 'bbbb' } }).status, 'changed');
  assert.equal(lawStatus(split, { lsiSeq: '100', efYd: '20270212', head: 'h', items: { 제3조: 'aaaa', '별표 1': 'bbbb' } }).status, 'amended');
  const moved = lawStatus(base, { lsiSeq: '101', head: '[시행 2027. 1. 1.] [법률 제2호, 2026. 12. 1., 일부개정]', items: { 제3조: 'aaaa', '별표 1': 'bbbb' } });
  assert.equal(moved.status, 'amended'); // 개정됐지만 인용 조문은 그대로
  assert.deepEqual(moved.changedItems, []);
  const hit = lawStatus(base, { lsiSeq: '101', head: 'x', items: { 제3조: 'zzzz', '별표 1': 'bbbb' } });
  assert.equal(hit.status, 'changed');
  assert.deepEqual(hit.changedItems, ['제3조']);
  // 조문을 찾지 못하면(삭제·이동) 바뀐 것으로 본다
  assert.deepEqual(lawStatus(base, { lsiSeq: '101', head: 'x', items: { 제3조: null, '별표 1': 'bbbb' } }).changedItems, ['제3조']);
  // 개정됐는데 조문을 대조하지 못했으면 unknown
  assert.equal(lawStatus(base, { lsiSeq: '101', head: 'x', items: null }).status, 'unknown');
  assert.equal(lawStatus(base, null).status, 'unknown');
});

test('summarize: 화면·알림용 요약 — 바뀐 것, 시행 예정, 확인 실패 건수', () => {
  const s = summarize({
    ordinances: [
      { name: 'A시 도시계획 조례', status: 'same', upcoming: [] },
      { name: 'B시 도시계획 조례', status: 'changed', cur: { ver: '제2호', date: '2027.1.1' }, upcoming: [] },
      { name: 'C시 도시계획 조례', status: 'same', upcoming: [{ ver: '제9호', date: '2027.3.1' }] },
      { name: 'D시 도시계획 조례', status: 'unknown', upcoming: [] },
    ],
    laws: [
      { name: '건축법', status: 'same' },
      { name: '관광진흥법 시행령', status: 'changed', changedItems: ['별표 1'] },
      { name: '국토계획법 시행령', status: 'amended', changedItems: [] },
    ],
  });
  assert.equal(s.total, 7);
  assert.deepEqual(s.changed, ['B시 도시계획 조례(제2호, 2027.1.1 시행)', '관광진흥법 시행령 별표 1']);
  assert.deepEqual(s.upcoming, ['C시 도시계획 조례 2027.3.1 시행 예정(제9호)']);
  assert.equal(s.unknown, 1);
  assert.equal(s.ok, false);
  assert.equal(summarize({ ordinances: [{ name: 'A', status: 'same', upcoming: [] }], laws: [{ name: 'L', status: 'amended', changedItems: [] }] }).ok, true);
});

const LAW_HST = `
<a href="#" onclick="lsViewLsHst2('299001', '20270105', '22117', '20271028', 'N', '0');return false;">농어촌정비법</a>
<a href="#" onclick="lsViewLsHst2('283947', '20260310', '21433', '20260911', 'Y', '0');return false;">농어촌정비법</a>
<a href="#" onclick="lsViewLsHst2('270001', '20250101', '20500', '20250701', 'N', '0');return false;">농어촌정비법</a>`;

test('parseLawHistory: 법령 연혁 → 개정본별 일련번호·공포번호·시행일(내림차순), 시행 예정본 구분', () => {
  const v = parseLawHistory(LAW_HST);
  assert.deepEqual(v.map((x) => [x.lsiSeq, x.no, x.ef]), [['299001', '제22117호', '20271028'], ['283947', '제21433호', '20260911'], ['270001', '제20500호', '20250701']]);
  assert.deepEqual(v.filter((x) => x.ef > '20261203').map((x) => x.lsiSeq), ['299001']);
});

test('summarize: 시행 예정 개정본에서 인용 조문이 바뀌면 미리 알린다', () => {
  const s = summarize({
    ordinances: [],
    laws: [
      { name: '농어촌정비법', status: 'same', changedItems: [], upcoming: [{ ef: '20271028', no: '제22117호', changedItems: ['제86조'] }] },
      { name: '건축법', status: 'same', changedItems: [], upcoming: [{ ef: '20270212', no: '제21880호', changedItems: [] }] },
      { name: '관광진흥법', status: 'same', changedItems: [], upcoming: [{ ef: '20270201', no: '제21087호', changedItems: ['제3조'] }] },
    ],
  });
  assert.deepEqual(s.upcoming, ['농어촌정비법 2027.10.28 시행 예정(제22117호) — 인용 조문 바뀜: 제86조', '건축법 2027.2.12 시행 예정(제21880호) — 인용 조문 변동 없음', '관광진흥법 2027.2.1 시행 예정(제21087호) — 인용 조문 바뀜: 제3조']);
  assert.equal(s.ok, true); // 예정은 아직 현행이 아니므로 판정에는 영향 없음
  assert.deepEqual(s.upcomingChanged, ['관광진흥법 2027.2.1(제21087호) 제3조', '농어촌정비법 2027.10.28(제22117호) 제86조']); // 시행일이 이른 것부터
});

// ── 조회 실패가 개정 감지를 지우지 않게: 실패한 행은 마지막으로 확인된 상태를 이어받는다 ──
test('mergeRow: 오늘 대조한 행에는 대조일을 적는다', () => {
  const r = mergeRow({ name: 'A시 도시계획 조례', table: { ver: '제1호', date: '2026.1.1' }, status: 'same', upcoming: [] }, null, '20261204');
  assert.equal(r.checkedAt, '20261204');
  assert.equal(r.failed, undefined);
});

test('mergeRow: 오늘 조회에 실패하면 직전에 확인된 상태(개정됨 포함)를 이어받고 실패 표시를 남긴다', () => {
  const prev = { name: 'A시 도시계획 조례', table: { ver: '제1호', date: '2026.1.1' }, status: 'changed', cur: { ver: '제2호', date: '2026.12.1' }, upcoming: [], checkedAt: '20261203' };
  const today = { name: 'A시 도시계획 조례', table: { ver: '제1호', date: '2026.1.1' }, status: 'unknown', upcoming: [], error: 'HTTP 503' };
  const r = mergeRow(today, prev, '20261204');
  assert.equal(r.status, 'changed'); // 개정 표시가 풀리지 않는다
  assert.deepEqual(r.cur, { ver: '제2호', date: '2026.12.1' });
  assert.equal(r.failed, true);
  assert.equal(r.checkedAt, '20261203'); // 마지막으로 실제 확인한 날
  assert.equal(r.error, 'HTTP 503');
});

test('mergeRow: 그 사이 표(또는 기준)를 고쳤으면 옛 상태를 이어받지 않는다', () => {
  const prev = { name: 'A시 도시계획 조례', table: { ver: '제1호', date: '2026.1.1' }, status: 'changed', cur: { ver: '제2호', date: '2026.12.1' }, upcoming: [], checkedAt: '20261203' };
  const fixed = { name: 'A시 도시계획 조례', table: { ver: '제2호', date: '2026.12.1' }, status: 'unknown', upcoming: [], error: 'timeout' };
  const r = mergeRow(fixed, prev, '20261204');
  assert.equal(r.status, 'unknown');
  assert.equal(r.failed, true);
  // 법령은 기준 머리말(baseHead)로 가린다
  const lp = { name: '건축법', baseHead: '[시행 2026. 11. 12.] [법률 제21880호]', status: 'changed', changedItems: ['제11조'], checkedAt: '20261203' };
  assert.equal(mergeRow({ name: '건축법', baseHead: '[시행 2026. 11. 12.] [법률 제21880호]', status: 'unknown', changedItems: [], error: 'x' }, lp, '20261204').status, 'changed');
  assert.equal(mergeRow({ name: '건축법', baseHead: '[시행 2027. 2. 12.] [법률 제21880호]', status: 'unknown', changedItems: [], error: 'x' }, lp, '20261204').status, 'unknown');
  // 직전 기록이 없으면 그대로 unknown
  assert.equal(mergeRow({ name: 'B', table: { ver: '제1호', date: '2026.1.1' }, status: 'unknown', upcoming: [] }, null, '20261204').status, 'unknown');
});

test('summarize: 이어받은 개정은 계속 changed로 세고, 오늘 대조하지 못한 건수는 unknown으로 센다', () => {
  const s = summarize({
    ordinances: [
      { name: 'A시 도시계획 조례', status: 'changed', failed: true, cur: { ver: '제2호', date: '2026.12.1' }, upcoming: [] },
      { name: 'B시 도시계획 조례', status: 'same', failed: true, upcoming: [] },
      { name: 'C시 도시계획 조례', status: 'same', upcoming: [] },
    ],
    laws: [{ name: '건축법', status: 'unknown', failed: true, changedItems: [] }],
  });
  assert.deepEqual(s.changed, ['A시 도시계획 조례(제2호, 2026.12.1 시행)']);
  assert.equal(s.unknown, 3);
  assert.equal(s.ok, false);
});
