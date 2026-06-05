'use strict';

const $ = (id) => document.getElementById(id);
const SVGNS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, text) {
  const node = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  return node;
}

function fmt(n, dp = 2) {
  return n == null ? '—' : Number(n).toLocaleString('en-GB', {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  });
}

async function load() {
  const btn = $('refresh');
  btn.disabled = true;
  btn.textContent = 'Loading…';
  try {
    const res = await fetch('/api/market', { cache: 'no-store' });
    const data = await res.json();
    render(data);
    $('footMsg').textContent = 'Server-side proxy · cached up to 60s';
  } catch (err) {
    $('footMsg').textContent = 'Failed to load: ' + (err.message || err);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Refresh';
  }
}

function render(data) {
  // Status
  const mode = $('dataMode');
  if (data.live) {
    mode.textContent = 'LIVE';
    mode.className = 'badge live';
  } else {
    mode.textContent = 'SAMPLE DATA';
    mode.className = 'badge sample';
  }
  $('asOf').textContent =
    'as of ' + new Date(data.asOf).toLocaleString('en-GB');

  drawYieldCurve(data.gilts);
  drawGiltLadder(data.gilts);
  drawTrend(data.giltHistory);
  renderIndices(data.indices);
  renderFx(data.fx);
  renderBankRate(data.bankRate);
  renderSources(data.sources);
}

// --- Yield curve (line + dots vs tenor) ----------------------------------
function drawYieldCurve(gilts) {
  const host = $('yieldCurve');
  host.innerHTML = '';
  const W = 560, H = 220, pad = { l: 42, r: 16, t: 16, b: 34 };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}` });

  const xs = gilts.map((g) => g.years);
  const ys = gilts.map((g) => g.yield);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  let yMin = Math.min(...ys), yMax = Math.max(...ys);
  const padY = (yMax - yMin || 1) * 0.25;
  yMin -= padY; yMax += padY;

  const X = (v) => pad.l + ((v - xMin) / (xMax - xMin)) * (W - pad.l - pad.r);
  const Y = (v) => H - pad.b - ((v - yMin) / (yMax - yMin)) * (H - pad.t - pad.b);

  // grid + y labels
  for (let i = 0; i <= 4; i++) {
    const yv = yMin + ((yMax - yMin) * i) / 4;
    const yy = Y(yv);
    svg.appendChild(el('line', { x1: pad.l, y1: yy, x2: W - pad.r, y2: yy, stroke: '#243149', 'stroke-width': 1 }));
    svg.appendChild(el('text', { x: pad.l - 8, y: yy + 4, fill: '#93a2bd', 'font-size': 11, 'text-anchor': 'end' }, fmt(yv, 2) + '%'));
  }

  // area + line
  const linePts = gilts.map((g) => `${X(g.years)},${Y(g.yield)}`).join(' ');
  const area = `${pad.l},${H - pad.b} ` + linePts + ` ${W - pad.r},${H - pad.b}`;
  svg.appendChild(el('polygon', { points: area, fill: 'rgba(79,140,255,0.12)' }));
  svg.appendChild(el('polyline', { points: linePts, fill: 'none', stroke: '#4f8cff', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));

  gilts.forEach((g) => {
    svg.appendChild(el('circle', { cx: X(g.years), cy: Y(g.yield), r: 4, fill: '#4f8cff', stroke: '#0b1220', 'stroke-width': 2 }));
    svg.appendChild(el('text', { x: X(g.years), y: Y(g.yield) - 10, fill: '#e8eef9', 'font-size': 11, 'text-anchor': 'middle', 'font-weight': 700 }, fmt(g.yield, 2)));
    svg.appendChild(el('text', { x: X(g.years), y: H - pad.b + 18, fill: '#93a2bd', 'font-size': 11, 'text-anchor': 'middle' }, g.tenor));
  });

  host.appendChild(svg);
}

function drawGiltLadder(gilts) {
  const host = $('giltTable');
  host.innerHTML = '';
  gilts.forEach((g) => {
    const pill = document.createElement('div');
    pill.className = 'pill';
    pill.innerHTML =
      `<div class="t">${g.tenor}${g.sample ? '<span class="tag-sample">sample</span>' : ''}</div>` +
      `<div class="v">${fmt(g.yield, 2)}%</div>`;
    host.appendChild(pill);
  });
}

// --- 10Y trend line -------------------------------------------------------
function drawTrend(hist) {
  const host = $('giltTrend');
  host.innerHTML = '';
  const pts = hist.points;
  const W = 560, H = 220, pad = { l: 42, r: 16, t: 16, b: 28 };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}` });

  const ys = pts.map((p) => p.yield);
  let yMin = Math.min(...ys), yMax = Math.max(...ys);
  const padY = (yMax - yMin || 0.1) * 0.2;
  yMin -= padY; yMax += padY;
  const X = (i) => pad.l + (i / (pts.length - 1)) * (W - pad.l - pad.r);
  const Y = (v) => H - pad.b - ((v - yMin) / (yMax - yMin)) * (H - pad.t - pad.b);

  for (let i = 0; i <= 4; i++) {
    const yv = yMin + ((yMax - yMin) * i) / 4;
    const yy = Y(yv);
    svg.appendChild(el('line', { x1: pad.l, y1: yy, x2: W - pad.r, y2: yy, stroke: '#243149', 'stroke-width': 1 }));
    svg.appendChild(el('text', { x: pad.l - 8, y: yy + 4, fill: '#93a2bd', 'font-size': 11, 'text-anchor': 'end' }, fmt(yv, 2)));
  }

  const linePts = pts.map((p, i) => `${X(i)},${Y(p.yield)}`).join(' ');
  const up = pts[pts.length - 1].yield >= pts[0].yield;
  const col = up ? '#2fbf71' : '#ff5d6c';
  svg.appendChild(el('polygon', { points: `${pad.l},${H - pad.b} ${linePts} ${W - pad.r},${H - pad.b}`, fill: up ? 'rgba(47,191,113,0.10)' : 'rgba(255,93,108,0.10)' }));
  svg.appendChild(el('polyline', { points: linePts, fill: 'none', stroke: col, 'stroke-width': 2 }));

  // first / last date labels
  svg.appendChild(el('text', { x: pad.l, y: H - 8, fill: '#93a2bd', 'font-size': 10, 'text-anchor': 'start' }, pts[0].date));
  svg.appendChild(el('text', { x: W - pad.r, y: H - 8, fill: '#93a2bd', 'font-size': 10, 'text-anchor': 'end' }, pts[pts.length - 1].date));

  host.appendChild(svg);
}

function renderIndices(indices) {
  const host = $('indices');
  host.innerHTML = '';
  indices.forEach((ix) => {
    const dir = ix.changePct == null ? '' : ix.changePct >= 0 ? 'up' : 'down';
    const arrow = ix.changePct == null ? '' : ix.changePct >= 0 ? '▲' : '▼';
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML =
      `<span class="name">${ix.name}${ix.sample ? '<span class="tag-sample">sample</span>' : ''}</span>` +
      `<span><span class="val">${fmt(ix.price, 1)}</span>` +
      `<span class="chg ${dir}">${arrow} ${ix.changePct == null ? '' : fmt(Math.abs(ix.changePct), 2) + '%'}</span></span>`;
    host.appendChild(row);
  });
}

function renderFx(fx) {
  const host = $('fx');
  host.innerHTML = '';
  fx.forEach((f) => {
    const dp = f.pair.endsWith('JPY') ? 2 : 4;
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML =
      `<span class="name">${f.pair}${f.sample ? '<span class="tag-sample">sample</span>' : ''}</span>` +
      `<span class="val">${fmt(f.rate, dp)}</span>`;
    host.appendChild(row);
  });
}

function renderBankRate(br) {
  const host = $('bankRate');
  host.innerHTML =
    `<div class="num">${fmt(br.value, 2)}%</div>` +
    `<div class="meta">effective ${br.asOf}</div>` +
    `<div class="meta">${br.note}</div>`;
}

function renderSources(sources) {
  const host = $('sources');
  host.innerHTML = '';
  for (const [k, v] of Object.entries(sources)) {
    const li = document.createElement('li');
    li.textContent = `${k}: ${v}`;
    host.appendChild(li);
  }
}

$('refresh').addEventListener('click', load);
load();
setInterval(load, 60_000); // auto-refresh each minute
