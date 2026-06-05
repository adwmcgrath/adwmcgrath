'use strict';

/**
 * UK Markets dashboard — zero-dependency Node server.
 *
 * Serves a small static frontend and a /api/market endpoint that fetches UK
 * market data server-side (avoids browser CORS) from free, no-key sources:
 *   - Gilt yields & FTSE indices: Stooq (CSV)
 *   - GBP FX rates:               Frankfurter (ECB data, JSON)
 *
 * If a source is unreachable (e.g. offline, or a restricted network), the
 * endpoint falls back to clearly-labelled sample data so the UI still renders.
 *
 * Run:  node server.js   (optionally PORT=4000 node server.js)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const CACHE_MS = 60_000; // serve cached payload for 60s to be kind to sources
const FETCH_TIMEOUT_MS = 9_000;

const UA = 'Mozilla/5.0 (compatible; uk-markets-dashboard/1.0)';

// ---------------------------------------------------------------------------
// Definitions
// ---------------------------------------------------------------------------

// Stooq gilt-yield symbols (.b = bond yield series).
const GILTS = [
  { tenor: '2Y', years: 2, symbol: '2uky.b' },
  { tenor: '5Y', years: 5, symbol: '5uky.b' },
  { tenor: '10Y', years: 10, symbol: '10uky.b' },
  { tenor: '30Y', years: 30, symbol: '30uky.b' },
];

const INDICES = [
  { name: 'FTSE 100', symbol: '^ukx' },
  { name: 'FTSE 250', symbol: '^mcx' },
];

const FX_PAIRS = ['USD', 'EUR', 'JPY'];

// Fallback data — used only when a live fetch fails. Representative levels,
// flagged as sample in the response so the UI can say so.
const FALLBACK = {
  gilts: [
    { tenor: '2Y', years: 2, yield: 4.18 },
    { tenor: '5Y', years: 5, yield: 4.27 },
    { tenor: '10Y', years: 10, yield: 4.61 },
    { tenor: '30Y', years: 30, yield: 5.24 },
  ],
  indices: [
    { name: 'FTSE 100', price: 8920.4, changePct: 0.31 },
    { name: 'FTSE 250', price: 21640.8, changePct: -0.12 },
  ],
  fx: [
    { pair: 'GBP/USD', rate: 1.342 },
    { pair: 'GBP/EUR', rate: 1.184 },
    { pair: 'GBP/JPY', rate: 201.7 },
  ],
  giltHistory: { tenor: '10Y', points: synthHistory(4.61) },
};

// ---------------------------------------------------------------------------
// Small fetch helper (Node 22 global fetch + timeout)
// ---------------------------------------------------------------------------

async function fetchText(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, Accept: 'text/csv,application/json,*/*' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

function parseCsv(text) {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(','));
}

function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

// Stooq live quote: Symbol,Date,Time,Open,High,Low,Close,Volume
async function stooqQuote(symbol) {
  const url = `https://stooq.com/q/l/?s=${encodeURIComponent(symbol)}&f=sd2t2ohlc&h&e=csv`;
  const rows = parseCsv(await fetchText(url));
  if (rows.length < 2) throw new Error('empty quote');
  const header = rows[0].map((h) => h.toLowerCase());
  const data = rows[1];
  const get = (k) => data[header.indexOf(k)];
  const close = num(get('close'));
  const open = num(get('open'));
  if (close === null) throw new Error('no close (N/D)');
  const changePct = open ? ((close - open) / open) * 100 : null;
  return { close, open, changePct, date: get('date') };
}

// Stooq daily history: Date,Open,High,Low,Close,Volume
async function stooqHistory(symbol, days = 90) {
  const d2 = new Date();
  const d1 = new Date(Date.now() - days * 864e5);
  const fmt = (d) =>
    `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
      d.getDate(),
    ).padStart(2, '0')}`;
  const url = `https://stooq.com/q/d/l/?s=${encodeURIComponent(symbol)}&d1=${fmt(
    d1,
  )}&d2=${fmt(d2)}&i=d`;
  const rows = parseCsv(await fetchText(url));
  if (rows.length < 2) throw new Error('empty history');
  const header = rows[0].map((h) => h.toLowerCase());
  const di = header.indexOf('date');
  const ci = header.indexOf('close');
  const points = [];
  for (let i = 1; i < rows.length; i++) {
    const date = rows[i][di];
    const close = num(rows[i][ci]);
    if (date && close !== null) points.push({ date, yield: close });
  }
  if (!points.length) throw new Error('no history points');
  return points;
}

// Frankfurter: GBP -> USD,EUR,JPY
async function fxRates() {
  const url = `https://api.frankfurter.dev/v1/latest?base=GBP&symbols=${FX_PAIRS.join(',')}`;
  const json = JSON.parse(await fetchText(url));
  return FX_PAIRS.map((c) => ({ pair: `GBP/${c}`, rate: json.rates?.[c] ?? null }));
}

// ---------------------------------------------------------------------------
// Assemble the market payload
// ---------------------------------------------------------------------------

async function buildMarketData() {
  const sources = {};
  let anyLive = false;

  // Gilt yields (current curve)
  const giltResults = await Promise.allSettled(GILTS.map((g) => stooqQuote(g.symbol)));
  const gilts = GILTS.map((g, i) => {
    const r = giltResults[i];
    if (r.status === 'fulfilled') {
      anyLive = true;
      return { tenor: g.tenor, years: g.years, yield: r.value.close };
    }
    const fb = FALLBACK.gilts.find((x) => x.tenor === g.tenor);
    return { tenor: g.tenor, years: g.years, yield: fb.yield, sample: true };
  });
  sources.gilts = giltResults.every((r) => r.status === 'fulfilled')
    ? 'Stooq (live)'
    : giltResults.some((r) => r.status === 'fulfilled')
      ? 'Stooq (partial) + sample'
      : 'sample (Stooq unreachable)';

  // 10Y gilt history for the trend chart
  let giltHistory;
  try {
    const points = await stooqHistory('10uky.b', 90);
    giltHistory = { tenor: '10Y', points };
    anyLive = true;
    sources.giltHistory = 'Stooq (live)';
  } catch {
    giltHistory = FALLBACK.giltHistory;
    sources.giltHistory = 'sample (Stooq unreachable)';
  }

  // Indices
  const idxResults = await Promise.allSettled(INDICES.map((x) => stooqQuote(x.symbol)));
  const indices = INDICES.map((x, i) => {
    const r = idxResults[i];
    if (r.status === 'fulfilled') {
      anyLive = true;
      return { name: x.name, price: r.value.close, changePct: r.value.changePct };
    }
    const fb = FALLBACK.indices.find((y) => y.name === x.name);
    return { name: x.name, price: fb.price, changePct: fb.changePct, sample: true };
  });
  sources.indices = idxResults.every((r) => r.status === 'fulfilled')
    ? 'Stooq (live)'
    : idxResults.some((r) => r.status === 'fulfilled')
      ? 'Stooq (partial) + sample'
      : 'sample (Stooq unreachable)';

  // FX
  let fx;
  try {
    fx = await fxRates();
    if (fx.every((f) => f.rate === null)) throw new Error('no rates');
    anyLive = true;
    sources.fx = 'Frankfurter / ECB (live)';
  } catch {
    fx = FALLBACK.fx.map((f) => ({ ...f, sample: true }));
    sources.fx = 'sample (Frankfurter unreachable)';
  }

  // Bank Rate is not on a clean free API — shown as a maintained reference.
  const bankRate = {
    value: 4.25,
    asOf: '2026-05-08',
    note: 'Bank of England Bank Rate — update manually from bankofengland.co.uk',
  };

  return {
    asOf: new Date().toISOString(),
    live: anyLive,
    sources,
    gilts,
    giltHistory,
    indices,
    fx,
    bankRate,
  };
}

function synthHistory(end) {
  // Smooth-ish 90-day series ending near `end`, only for offline fallback.
  const pts = [];
  let v = end - 0.25;
  for (let i = 90; i >= 0; i--) {
    v += (Math.sin(i / 7) * 0.03) + (Math.random() - 0.5) * 0.02;
    const d = new Date(Date.now() - i * 864e5);
    pts.push({ date: d.toISOString().slice(0, 10), yield: Number(v.toFixed(3)) });
  }
  pts[pts.length - 1].yield = end;
  return pts;
}

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------

let cache = { at: 0, data: null };

async function getMarket() {
  if (cache.data && Date.now() - cache.at < CACHE_MS) return cache.data;
  const data = await buildMarketData();
  cache = { at: Date.now(), data };
  return data;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res) {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.url.split('?')[0] === '/api/market') {
    try {
      const data = await getMarket();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: String(err && err.message || err) }));
    }
    return;
  }
  serveStatic(req, res);
});

server.listen(PORT, () => {
  console.log(`UK Markets dashboard running → http://localhost:${PORT}`);
});
