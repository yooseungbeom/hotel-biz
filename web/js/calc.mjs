import { profit, sensitivity } from './profit-model.mjs';
import { fmtPct, fmtEokManwon } from './format.mjs';

const $ = (id) => document.getElementById(id);
const inputs = ['rooms', 'adr', 'occ', 'fee', 'rent', 'labor', 'fixed', 'var', 'deposit', 'capex'];

function readParams() {
  const v = (id) => Number($(`c-${id}`).value) || 0;
  return {
    rooms: Math.max(1, v('rooms')),
    adr: v('adr'),
    occ: Math.min(100, Math.max(0, v('occ'))) / 100,
    fee: Math.min(100, Math.max(0, v('fee'))) / 100,
    rent: v('rent'),
    labor: v('labor'),
    fixed: v('fixed'),
    varCost: v('var'),
    deposit: v('deposit'),
    capex: v('capex'),
  };
}

function render() {
  const p = readParams();
  const r = profit(p);

  const sign = (x) => (x >= 0 ? 'pos' : 'neg');
  $('calc-tiles').innerHTML = [
    {
      label: '월 순이익', value: fmtEokManwon(r.netMonthly),
      cls: r.netMonthly >= 0 ? 'signal-good' : 'signal-bad',
      sub: `매출 ${fmtEokManwon(r.grossRevenue)}`,
    },
    {
      label: '연 수익률 (총투자 대비)', value: fmtPct(r.annualReturn),
      cls: r.annualReturn == null ? '' : r.annualReturn >= 0.1 ? 'signal-good' : r.annualReturn < 0 ? 'signal-bad' : '',
      sub: `총투자 ${fmtEokManwon(r.totalInvest)}`,
    },
    {
      label: '손익분기 가동률', value: r.bepOcc == null ? '–' : fmtPct(r.bepOcc, 0),
      cls: r.bepOcc != null && r.bepOcc < p.occ ? 'signal-good' : 'signal-bad',
      sub: `현재 가정 ${fmtPct(p.occ, 0)}`,
    },
    {
      label: '투자 회수 기간', value: r.paybackMonths == null ? '–' : `${(r.paybackMonths / 12).toFixed(1)}<span class="unit">년</span>`,
      sub: '시설·권리금 기준',
    },
  ]
    .map((t) => `<div class="tile ${t.cls || ''}"><div class="label">${t.label}</div><div class="value">${t.value}</div><div class="sub">${t.sub || ''}</div></div>`)
    .join('');

  $('calc-rows').innerHTML = [
    ['객실 매출', r.grossRevenue, ''],
    ['OTA 수수료', -r.feeCost, ''],
    ['변동비 (청소·소모품 등)', -r.variableCost, ''],
    ['고정비 (월세+인건비+기타)', -r.fixedCost, ''],
    ['월 순이익', r.netMonthly, 'b'],
    ['손익분기 1박 요금', r.bepAdr, 'info'],
  ]
    .map(([label, v, k]) => {
      if (k === 'info') return `<div class="row"><span>${label}</span><b>${v == null ? '–' : fmtEokManwon(v)}</b></div>`;
      return `<div class="row"><span>${label}</span><b class="${k === 'b' ? sign(v) : ''}">${v < 0 ? '-' : ''}${fmtEokManwon(Math.abs(v))}</b></div>`;
    })
    .join('');

  renderSensitivity(p);
}

function renderSensitivity(p) {
  const occSteps = [-0.2, -0.1, 0, 0.1, 0.2].map((d) => Math.min(1, Math.max(0.05, p.occ + d)));
  const adrSteps = [-0.2, -0.1, 0, 0.1, 0.2].map((d) => Math.round(p.adr * (1 + d)));
  const grid = sensitivity(p, occSteps, adrSteps);
  const flat = grid.flat();
  const maxAbs = Math.max(1, ...flat.map((v) => Math.abs(v)));
  // 발산 색: 적자 ← 중립 → 흑자 (파랑↔빨강 쌍, 회색 중점)
  const cellBg = (v) => {
    const t = Math.min(1, Math.abs(v) / maxAbs);
    const pct = Math.round(t * 55);
    return v >= 0
      ? `color-mix(in srgb, var(--div-pos) ${pct}%, var(--div-mid))`
      : `color-mix(in srgb, var(--div-neg) ${pct}%, var(--div-mid))`;
  };
  const cellInk = (v) => (Math.abs(v) / maxAbs > 0.45 ? '#ffffff' : 'var(--text-1)');
  const table = $('sens-table');
  const head =
    '<tr><th>가동률＼요금</th>' +
    adrSteps.map((a, i) => `<th${i === 2 ? ' style="font-weight:800"' : ''}>${Math.round(a / 1000).toLocaleString('ko-KR')}천원</th>`).join('') +
    '</tr>';
  const body = grid
    .map((row, ri) => {
      const cells = row
        .map((v, ci) => `<td style="background:${cellBg(v)};color:${cellInk(v)}${ri === 2 && ci === 2 ? ';outline:2px solid var(--text-1)' : ''}">${Math.round(v / 10000).toLocaleString('ko-KR')}</td>`)
        .join('');
      return `<tr><th${ri === 2 ? ' style="font-weight:800"' : ''}>${Math.round(occSteps[ri] * 100)}%</th>${cells}</tr>`;
    })
    .join('');
  table.innerHTML = head + body;
}

// ── 시나리오 저장/공유 (기기 저장 + 파일 내보내기) ─────────
const LS_KEY = 'hotelbiz.scenarios.v1';
const readScenarios = () => {
  try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; } catch { return []; }
};
const writeScenarios = (list) => {
  try { localStorage.setItem(LS_KEY, JSON.stringify(list)); } catch { /* 프라이빗 모드 등 */ }
};

function currentValues() {
  return Object.fromEntries(inputs.map((id) => [id, Number($(`c-${id}`).value) || 0]));
}
function applyValues(vals) {
  for (const id of inputs) if (vals[id] != null) $(`c-${id}`).value = vals[id];
  render();
}

function renderScenarios() {
  const list = readScenarios();
  const card = $('scenario-card');
  card.hidden = list.length === 0;
  $('scenario-list').innerHTML = list
    .map(
      (s, i) =>
        `<div class="result-rows"><div class="row"><span>${s.name}</span>
         <span><button class="chip" data-load="${i}">불러오기</button>
         <button class="chip" data-del="${i}">삭제</button></span></div></div>`,
    )
    .join('');
  $('scenario-list').querySelectorAll('[data-load]').forEach((b) =>
    b.addEventListener('click', () => applyValues(list[Number(b.dataset.load)].values)),
  );
  $('scenario-list').querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', () => {
      list.splice(Number(b.dataset.del), 1);
      writeScenarios(list);
      renderScenarios();
    }),
  );
}

export function initCalc() {
  for (const id of inputs) $(`c-${id}`).addEventListener('input', render);
  $('btn-save-scenario').addEventListener('click', () => {
    const name = prompt('시나리오 이름', `${new Date().toLocaleDateString('ko-KR')} 후보지`);
    if (!name) return;
    const list = readScenarios();
    list.push({ name, savedAt: new Date().toISOString(), values: currentValues() });
    writeScenarios(list);
    renderScenarios();
  });
  $('btn-export').addEventListener('click', () => {
    const blob = new Blob(
      [JSON.stringify({ app: 'hotel-biz', exportedAt: new Date().toISOString(), scenarios: readScenarios(), current: currentValues() }, null, 2)],
      { type: 'application/json' },
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `숙박업-시나리오-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('file-import').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      const incoming = Array.isArray(j.scenarios) ? j.scenarios : [];
      writeScenarios([...readScenarios(), ...incoming]);
      if (j.current) applyValues(j.current);
      renderScenarios();
    } catch {
      alert('가져올 수 없는 파일입니다.');
    }
    e.target.value = '';
  });
  renderScenarios();
  render();
}

/** 지역 분석 → 계산기 컨텍스트 적용 */
export function applyRegionContext(ctx) {
  const hint = $('calc-region-hint');
  if (!ctx) { hint.textContent = ''; return; }
  hint.textContent = `· ${ctx.label}${ctx.avgRooms ? ` (지역 평균 객실 ${ctx.avgRooms}실 반영)` : ''}`;
  if (ctx.avgRooms) {
    $('c-rooms').value = ctx.avgRooms;
    render();
  }
}
