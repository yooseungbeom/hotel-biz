// 경량 SVG 차트: 2계열 그룹 막대(연도별), 가로 막대. 호버 툴팁 포함.
const NS = 'http://www.w3.org/2000/svg';
const tooltipEl = () => document.getElementById('viz-tooltip');

function showTip(html, x, y) {
  const t = tooltipEl();
  t.innerHTML = html;
  t.style.display = 'block';
  const r = t.getBoundingClientRect();
  const px = Math.min(x + 12, window.innerWidth - r.width - 8);
  const py = Math.max(8, y - r.height - 10);
  t.style.left = `${px}px`;
  t.style.top = `${py}px`;
}
export function hideTip() {
  const t = tooltipEl();
  if (t) t.style.display = 'none';
}

const el = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

/** 연도별 2계열 그룹 막대. series: [{name, color, values:[{x,y}...]}] (x 공통 정렬 가정) */
export function groupedBars(container, { categories, series, formatY = (v) => v.toLocaleString('ko-KR') }) {
  container.innerHTML = '';
  const W = 720, H = 240, M = { t: 10, r: 8, b: 26, l: 40 };
  const iw = W - M.l - M.r, ih = H - M.t - M.b;
  const maxV = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });

  // 범례
  const legend = document.createElement('div');
  legend.className = 'legend';
  for (const s of series) {
    const k = document.createElement('span');
    k.className = 'key';
    k.innerHTML = `<span class="swatch" style="background:${s.color}"></span>${s.name}`;
    legend.appendChild(k);
  }
  container.appendChild(legend);

  // 그리드 + y축 눈금
  for (let i = 0; i <= 4; i++) {
    const y = M.t + (ih * i) / 4;
    svg.appendChild(el('line', { x1: M.l, x2: W - M.r, y1: y, y2: y, stroke: 'var(--grid)', 'stroke-width': 1 }));
    const label = el('text', { x: M.l - 6, y: y + 4, 'text-anchor': 'end', 'font-size': 10, fill: 'var(--text-2)' });
    label.textContent = formatY(Math.round(maxV * (1 - i / 4)));
    svg.appendChild(label);
  }
  svg.appendChild(el('line', { x1: M.l, x2: W - M.r, y1: M.t + ih, y2: M.t + ih, stroke: 'var(--axis)', 'stroke-width': 1 }));

  const n = categories.length;
  const groupW = iw / Math.max(n, 1);
  const barW = Math.max(3, Math.min(14, (groupW - 6) / series.length - 2));
  categories.forEach((cat, ci) => {
    const cx = M.l + groupW * ci + groupW / 2;
    const totalBars = series.length * barW + (series.length - 1) * 2;
    series.forEach((s, si) => {
      const v = s.values[ci] || 0;
      const h = (v / maxV) * ih;
      const x = cx - totalBars / 2 + si * (barW + 2);
      const y = M.t + ih - h;
      const r = Math.min(4, barW / 2, h);
      // 윗면만 둥근 막대 (baseline 고정)
      const d = h <= 0
        ? null
        : `M${x},${M.t + ih} v${-(h - r)} q0,${-r} ${r},${-r} h${barW - 2 * r} q${r},0 ${r},${r} v${h - r} z`;
      if (d) {
        const path = el('path', { d, fill: s.color });
        svg.appendChild(path);
      }
      // 히트 영역(마크보다 크게)
      const hit = el('rect', { x: x - 2, y: M.t, width: barW + 4, height: ih, fill: 'transparent' });
      hit.addEventListener('pointermove', (e) =>
        showTip(
          `<div class="t">${cat}</div>` +
            series.map((ss) => `<div class="row"><span class="swatch" style="background:${ss.color}"></span>${ss.name} <b style="margin-left:auto">${formatY(ss.values[ci] || 0)}</b></div>`).join(''),
          e.clientX, e.clientY,
        ),
      );
      hit.addEventListener('pointerleave', hideTip);
      svg.appendChild(hit);
    });
    // x축 라벨 (혼잡하면 건너뛰며)
    const every = n > 10 ? 2 : 1;
    if (ci % every === 0) {
      const t = el('text', { x: cx, y: H - 8, 'text-anchor': 'middle', 'font-size': 10, fill: 'var(--text-2)' });
      t.textContent = String(cat).slice(2); // '26 식 축약
      svg.appendChild(t);
    }
  });
  const wrap = document.createElement('div');
  wrap.appendChild(svg);
  container.appendChild(wrap);
}

/** 월별 다계열 선 차트. series: [{name, color, values}] (labels와 길이 동일) */
export function lineChart(container, { labels, series, formatY = (v) => v.toLocaleString('ko-KR') }) {
  container.innerHTML = '';
  const W = 720, H = 240, M = { t: 10, r: 10, b: 26, l: 48 };
  const iw = W - M.l - M.r, ih = H - M.t - M.b;
  const n = labels.length;
  const maxV = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });

  const legend = document.createElement('div');
  legend.className = 'legend';
  for (const s of series) {
    const k = document.createElement('span');
    k.className = 'key';
    k.innerHTML = `<span class="swatch" style="background:${s.color}"></span>${s.name}`;
    legend.appendChild(k);
  }
  container.appendChild(legend);

  for (let i = 0; i <= 4; i++) {
    const y = M.t + (ih * i) / 4;
    svg.appendChild(el('line', { x1: M.l, x2: W - M.r, y1: y, y2: y, stroke: 'var(--grid)', 'stroke-width': 1 }));
    const label = el('text', { x: M.l - 6, y: y + 4, 'text-anchor': 'end', 'font-size': 10, fill: 'var(--text-2)' });
    label.textContent = formatY(Math.round(maxV * (1 - i / 4)));
    svg.appendChild(label);
  }
  svg.appendChild(el('line', { x1: M.l, x2: W - M.r, y1: M.t + ih, y2: M.t + ih, stroke: 'var(--axis)', 'stroke-width': 1 }));

  const xAt = (i) => M.l + (n <= 1 ? iw / 2 : (iw * i) / (n - 1));
  const yAt = (v) => M.t + ih - (Math.max(0, v) / maxV) * ih;

  // x축 라벨 ('25.01 축약, 혼잡 방지 간격)
  const step = Math.max(1, Math.ceil(n / 8));
  labels.forEach((l, i) => {
    if (i % step !== 0 && i !== n - 1) return;
    const t = el('text', { x: xAt(i), y: H - 8, 'text-anchor': 'middle', 'font-size': 10, fill: 'var(--text-2)' });
    t.textContent = `'${String(l).slice(2).replace('-', '.')}`;
    svg.appendChild(t);
  });

  for (const s of series) {
    const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join('');
    svg.appendChild(el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  }

  // 호버: 크로스헤어 + 각 계열 점 + 툴팁
  const cross = el('line', { y1: M.t, y2: M.t + ih, stroke: 'var(--axis)', 'stroke-width': 1, visibility: 'hidden' });
  svg.appendChild(cross);
  const dots = series.map((s) => {
    const c = el('circle', { r: 4, fill: s.color, stroke: 'var(--surface-1)', 'stroke-width': 2, visibility: 'hidden' });
    svg.appendChild(c);
    return c;
  });
  const hit = el('rect', { x: M.l - 8, y: M.t, width: iw + 16, height: ih, fill: 'transparent' });
  hit.addEventListener('pointermove', (e) => {
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.round(((px - M.l) / iw) * (n - 1))));
    const x = xAt(i);
    cross.setAttribute('x1', x);
    cross.setAttribute('x2', x);
    cross.setAttribute('visibility', 'visible');
    series.forEach((s, si) => {
      dots[si].setAttribute('cx', x);
      dots[si].setAttribute('cy', yAt(s.values[i] || 0));
      dots[si].setAttribute('visibility', 'visible');
    });
    showTip(
      `<div class="t">${labels[i]}</div>` +
        series.map((s) => `<div class="row"><span class="swatch" style="background:${s.color}"></span>${s.name} <b style="margin-left:auto">${formatY(s.values[i] || 0)}</b></div>`).join(''),
      e.clientX, e.clientY,
    );
  });
  hit.addEventListener('pointerleave', () => {
    cross.setAttribute('visibility', 'hidden');
    for (const d of dots) d.setAttribute('visibility', 'hidden');
    hideTip();
  });
  svg.appendChild(hit);

  const wrap = document.createElement('div');
  wrap.appendChild(svg);
  container.appendChild(wrap);
}

/** 가로 막대 (단일 척도, 항목별 색 지정 가능) */
export function hBars(container, items, { formatV = (v) => v.toLocaleString('ko-KR'), color = 'var(--seq-3)' } = {}) {
  container.innerHTML = '';
  if (!items.length) {
    container.innerHTML = '<div class="placeholder">데이터 없음</div>';
    return;
  }
  const rowH = 26, labelW = 92, valueW = 56;
  const W = 720, H = items.length * rowH + 4;
  const iw = W - labelW - valueW - 12;
  const maxV = Math.max(1, ...items.map((i) => i.value));
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });
  items.forEach((it, i) => {
    const y = 2 + i * rowH;
    const w = Math.max(2, (it.value / maxV) * iw);
    const label = el('text', { x: labelW, y: y + rowH / 2 + 4, 'text-anchor': 'end', 'font-size': 12, fill: 'var(--text-1)' });
    label.textContent = it.label;
    svg.appendChild(label);
    const h = 12;
    const r = Math.min(4, h / 2, w / 2);
    const x0 = labelW + 8;
    const path = el('path', {
      d: `M${x0},${y + (rowH - h) / 2} h${w - r} q${r},0 ${r},${r} v${h - 2 * r} q0,${r} ${-r},${r} h${-(w - r)} z`,
      fill: it.color || color,
    });
    svg.appendChild(path);
    const val = el('text', { x: x0 + w + 6, y: y + rowH / 2 + 4, 'font-size': 11.5, fill: 'var(--text-2)' });
    val.textContent = formatV(it.value);
    svg.appendChild(val);
    const hit = el('rect', { x: 0, y, width: W, height: rowH, fill: 'transparent' });
    if (it.tip) {
      hit.addEventListener('pointermove', (e) => showTip(it.tip, e.clientX, e.clientY));
      hit.addEventListener('pointerleave', hideTip);
    }
    if (it.onClick) {
      hit.style.cursor = 'pointer';
      hit.addEventListener('click', () => { hideTip(); it.onClick(); });
    }
    svg.appendChild(hit);
  });
  container.appendChild(svg);
}
