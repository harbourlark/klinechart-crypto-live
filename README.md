# klinechart-crypto-live

[![CI](https://github.com/harbourlark/klinechart-crypto-live/actions/workflows/ci.yml/badge.svg)](https://github.com/harbourlark/klinechart-crypto-live/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/klinechart-crypto-live.svg)](https://www.npmjs.com/package/klinechart-crypto-live)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Real-time multi-exchange crypto candlestick and technical indicator chart built with [KLineChart v9](https://github.com/klinecharts/KLineChart) and strict TypeScript.

It loads historical OHLCV bars and streams live updates across Hyperliquid and 9 major spot and derivatives exchanges using the typed [Siebly](https://siebly.io) SDKs ([siebly.com](https://siebly.com), [docs.siebly.com](https://docs.siebly.com/)), with zero frontend build step and no API keys required.

## Architecture

```text
+-----------------------------------+        HTTP / SSE         +--------------------------------------+
|  Browser (public/index.html)      | <-----------------------> |  Node 20+ Server (src/server.ts)     |
|  - KLineChart v9 dark canvas      |  GET /api/candles         |  - Query validation (HTTP 400)       |
|  - MA / EMA / BOLL / VOL / MACD / |  GET /api/stream (SSE)    |  - Lazy Siebly SDK client cache      |
|    RSI / KDJ one-click indicators |  GET /api/exchanges       |  - Hyperliquid WS -> SSE fan-out     |
|  - 10-exchange toolbar switcher   |  GET /api/health          |  - Serialised 5s poll for spot/swap  |
+-----------------------------------+                           +------------------+-------------------+
                                                                                   |
                                                                                   v
                                                     +--------------------------------------------------+
                                                     | 10 Typed Siebly Exchange SDKs (src/exchanges.ts) |
                                                     | @siebly/hyperliquid-api (REST + WebsocketClient) |
                                                     | binance, bybit-api, okx-api, bitget-api,         |
                                                     | kucoin-api, gateio-api, coinbase-api,            |
                                                     | @siebly/kraken-api, @siebly/htx-api              |
                                                     +--------------------------------------------------+
```

## Features

- **KLineChart v9 dark UI**: candlestick chart with one-click overlay indicators (`MA`, `EMA`, `BOLL`) and sub-pane indicators (`VOL`, `MACD`, `RSI`, `KDJ`).
- **Live Hyperliquid WebSocket feed**: subscribes to `candle` and `activeAssetCtx` via [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api) (`WebsocketClient`, [Hyperliquid docs](https://docs.siebly.com/hyperliquid/)) and pushes real-time bar updates, mark price, oracle price, funding rate, and open interest over Server-Sent Events.
- **All 10 major exchanges in one switcher**: switch between Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken, and HTX directly from the toolbar without hardcoded exchange URLs or raw `fetch` calls.
- **Reusable TypeScript library + CLI**: import `createKLineChartServer`, `startServer`, or `fetchExchangeCandles` in your own Node app, or run the server directly with CLI flags.
- **Zero frontend bundler**: static `public/index.html` served directly by the Node HTTP server.

## Quick start

Install from npm:

```bash
npm install klinechart-crypto-live
```

```bash
git clone https://github.com/harbourlark/klinechart-crypto-live.git
cd klinechart-crypto-live
npm install
npm run build
npm start
```

Open `http://127.0.0.1:3090` in your browser.

### Unit tests (zero network)

```bash
npm test
```

Runs the deterministic `node:test` suite in `tests/analytics.test.mjs` covering KLineChart bar normalisation, candle summaries, technical levels (SMA, EMA, RSI, ATR, Bollinger bands), overlay descriptors, cross-exchange dispersion, and query parameter validation.

### Live mainnet smoke test (zero API keys)

```bash
npm run smoke
```

This boots the server on an ephemeral local port and verifies `/api/health`, the HTML UI, `/api/exchanges`, live mainnet candles on Hyperliquid, Binance, and HTX, a live Hyperliquid WebSocket-to-SSE stream, and HTTP 400 validation checks.

## CLI options and environment variables

| CLI flag | Environment variable | Default | Description |
| --- | --- | --- | --- |
| `-H, --host <host>` | `HOST` | `127.0.0.1` | Bind address for the HTTP server |
| `-p, --port <port>` | `PORT` | `3090` | Listen port (use `0` for an ephemeral port in tests) |
| `-v, --version` | - | - | Print package version and exit |
| `-h, --help` | - | - | Show CLI help and exit |

Example:

```bash
node dist/server.js --host 0.0.0.0 --port 4000
```

## HTTP and SSE API reference

| Endpoint | Method | Success | Description |
| --- | --- | --- | --- |
| `/` | `GET` | `200 text/html` | KLineChart v9 dark web UI |
| `/api/health` | `GET` | `200 application/json` | Server health, version, and exchange count |
| `/api/exchanges` | `GET` | `200 application/json` | Supported exchanges, feed modes, and SDK packages |
| `/api/candles` | `GET` | `200 application/json` | Historical KLineChart-formatted OHLCV bars |
| `/api/analytics/summary` | `GET` | `200 application/json` | OHLCV summary, SMA/EMA/RSI/ATR/Bollinger levels, and KLineChart overlay descriptors |
| `/api/analytics/compare` | `GET` | `200 application/json` | Cross-exchange close comparison and dispersion in bps across selected venues |
| `/api/stream` | `GET` | `200 text/event-stream` | Live SSE stream (`ready`, `bar`, `ctx`, `error` events) |

Query parameters for `/api/candles` and `/api/stream`:

- `exchange`: one of `hyperliquid`, `binance`, `bybit`, `okx`, `bitget`, `kucoin`, `gateio`, `coinbase`, `kraken`, `htx` (default: `hyperliquid`).
- `symbol`: base asset symbol such as `BTC`, `ETH`, `SOL` (default: `BTC`).
- `interval`: one of `1m`, `5m`, `15m`, `1h`, `4h`, `1d` (default: `1m`).
- `limit` (`/api/candles` only): integer between `10` and `300` (default: `150`).

Error status codes:

- `400 Bad Request`: invalid `exchange`, `interval`, `symbol`, or `limit`.
- `404 Not Found`: unknown route.
- `502 Bad Gateway`: upstream exchange API error when fetching candles.

## Programmatic usage

```ts
import { fetchExchangeCandles, startServer } from 'klinechart-crypto-live';

const bars = await fetchExchangeCandles('hyperliquid', 'BTC', '15m', 50);
console.log('Latest Hyperliquid BTC bar:', bars.at(-1));

const { host, port } = await startServer({ host: '127.0.0.1', port: 3090 });
console.log(`Chart server ready at http://${host}:${port}`);
```

### Pure analytics subpath (`klinechart-crypto-live/analytics`)

Import the zero-network analytics helpers directly if you already fetch OHLCV bars and want KLineChart v9 `KLineData` arrays, technical levels, or `horizontalStraightLine` overlay descriptors:

```ts
import {
  toKLineData,
  summariseCandles,
  computeTechnicalLevels,
  buildKLineOverlays,
  compareCrossExchangeCandles,
} from 'klinechart-crypto-live/analytics';

const klineData = toKLineData(bars); // ready for chart.applyNewData(klineData)
const summary = summariseCandles(bars);
const levels = computeTechnicalLevels(bars, { smaPeriod: 20, rsiPeriod: 14 });
const overlays = buildKLineOverlays(bars); // ready for chart.createOverlay(...)
```

## Supported exchanges and Siebly SDKs

All 10 active Siebly TypeScript SDKs are wired in `src/exchanges.ts` with lazy per-exchange client reuse:

| Exchange | Market | Feed mode | Siebly SDK | GitHub | Docs |
| --- | --- | --- | --- | --- | --- |
| Hyperliquid | Perps | WebSocket -> SSE | `@siebly/hyperliquid-api` | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) | [docs.siebly.com/hyperliquid](https://docs.siebly.com/hyperliquid/) |
| Binance | Spot | 5s SDK poll -> SSE | `binance` | [sieblyio/binance](https://github.com/sieblyio/binance) | [docs.siebly.com/binance](https://docs.siebly.com/binance/) |
| Bybit | Spot | 5s SDK poll -> SSE | `bybit-api` | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) | [docs.siebly.com/bybit](https://docs.siebly.com/bybit/) |
| OKX | Spot | 5s SDK poll -> SSE | `okx-api` | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) | [docs.siebly.com/okx](https://docs.siebly.com/okx/) |
| Bitget | Spot | 5s SDK poll -> SSE | `bitget-api` | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) | [docs.siebly.com/bitget](https://docs.siebly.com/bitget/) |
| KuCoin | Spot | 5s SDK poll -> SSE | `kucoin-api` | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) | [docs.siebly.com/kucoin](https://docs.siebly.com/kucoin/) |
| Gate.io | Spot | 5s SDK poll -> SSE | `gateio-api` | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) | [docs.siebly.com/gateio](https://docs.siebly.com/gateio/) |
| Coinbase | Spot | 5s SDK poll -> SSE | `coinbase-api` | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) | [docs.siebly.com/coinbase](https://docs.siebly.com/coinbase/) |
| Kraken | Spot | 5s SDK poll -> SSE | `@siebly/kraken-api` | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) | [docs.siebly.com/kraken](https://docs.siebly.com/kraken/) |
| HTX | Linear Swap | 5s SDK poll -> SSE | `@siebly/htx-api` | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) | [docs.siebly.com/htx](https://docs.siebly.com/htx/) |

Browse the full SDK catalogue at [siebly.io](https://siebly.io) and [siebly.com](https://siebly.com), or read guides at [docs.siebly.com](https://docs.siebly.com/).

## Security

This project only reads public market data and requires **no API keys or wallet private keys**.

If you extend this server with authenticated account or order endpoints:

- Use **strict IP whitelists** on every exchange API key.
- Grant **only the minimum permissions** needed for your workload (never enable withdrawal permissions on trading or charting services).
- On Hyperliquid, use a dedicated **API/agent wallet** with trading-only authorisation rather than your main wallet key.
- Keep secrets in environment variables or a secret manager, never committed to git.

See [SECURITY.md](./SECURITY.md) for reporting vulnerabilities.

## Troubleshooting

- **`502 Bad Gateway` on a specific exchange**: Some exchanges restrict public REST endpoints by region or rate-limit rapid polling. Try switching to Hyperliquid, Kraken, or Coinbase, or increase `pollIntervalMs` when calling `createKLineChartServer()`.
- **Symbol not found on an exchange**: Hyperliquid uses base coin tickers (`BTC`, `ETH`, `SOL`). Spot exchanges pair the symbol with `USDT` (or `USD` on Coinbase and Kraken).
- **Port already in use**: Start on another port with `PORT=4000 npm start` or `node dist/server.js --port 4000`.

## Related projects

- [hyperliquid-live-chart](https://github.com/harbourlark/hyperliquid-live-chart): TradingView Lightweight Charts live Hyperliquid WebSocket dashboard
- [chartjs-crypto-live](https://github.com/harbourlark/chartjs-crypto-live): Chart.js v4 live crypto order book depth and 10-exchange spread dashboard
- [hyperliquid-api-mcp](https://github.com/harbourlark/hyperliquid-api-mcp): MCP server for Hyperliquid market data and account tools
- [crypto-exchange-mcp-server](https://github.com/harbourlark/crypto-exchange-mcp-server): Multi-exchange MCP server across all 10 Siebly SDKs

## Licence

MIT. See [LICENSE](./LICENSE).
