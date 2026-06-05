# 🇬🇧 UK Markets Dashboard

A small, self-contained web dashboard for **UK market data**:

- **Gilt yields** — 2Y / 5Y / 10Y / 30Y, shown as a live yield curve plus a 90-day 10Y trend
- **FTSE indices** — FTSE 100 and FTSE 250
- **Sterling FX** — GBP/USD, GBP/EUR, GBP/JPY
- **Bank of England Bank Rate** (reference value)

## Why it's easy to run

- **Zero runtime dependencies.** Pure Node.js using the built-in `fetch` and `http` — no `npm install` required.
- **No API keys.** Data comes from free public sources: [Stooq](https://stooq.com) (gilt yields & indices, CSV) and [Frankfurter](https://frankfurter.dev) (ECB FX rates, JSON).
- **Server-side proxy.** The browser never calls the data sources directly, so there are no CORS problems. Responses are cached for 60s.
- **Graceful fallback.** If a source can't be reached, the dashboard renders clearly-labelled **sample data** and a `SAMPLE DATA` badge, so it never breaks.

## Run it

Requires Node.js 18+ (Node 22 recommended).

```bash
cd uk-markets
node server.js
```

Then open <http://localhost:3000>.

Use a different port with `PORT=4000 node server.js`.

## How it works

```
browser ──GET /──────────────► server.js ──► public/  (HTML/CSS/JS, hand-drawn SVG charts)
browser ──GET /api/market────► server.js ──► Stooq + Frankfurter (fetched server-side, cached 60s)
```

- `server.js` — HTTP server, data providers, fallback logic.
- `public/` — frontend; charts are drawn with inline SVG (no chart library, works offline).

## Notes & limits

- Data is **delayed/end-of-day** depending on the source and is **for information only — not investment advice**.
- The Bank Rate value is a maintained constant (no clean free API); update it in `server.js` (`bankRate`) from the [Bank of England](https://www.bankofengland.co.uk/monetary-policy/the-interest-rate-bank-rate).
- Stooq gilt-yield symbols: `2uky.b`, `5uky.b`, `10uky.b`, `30uky.b`; indices: `^ukx`, `^mcx`.
- Want the Bank of England's official gilt curve instead? The BoE publishes daily yield-curve spreadsheets; a provider could be added in `server.js` alongside the existing ones.
