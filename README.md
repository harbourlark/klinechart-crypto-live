# klinechart-crypto-live

Real-time multi-exchange crypto candlestick and technical indicator chart built with [KLineChart v9](https://github.com/klinecharts/KLineChart) and TypeScript.

It loads historical OHLCV bars and streams live updates across Hyperliquid and 9 major spot and derivatives exchanges with zero frontend bundler and no API keys required.

## Features

- **KLineChart v9 UI**: dark candlestick chart with one-click overlay indicators (`MA`, `EMA`, `BOLL`) and sub-pane indicators (`VOL`, `MACD`, `RSI`, `KDJ`).
- **Live Hyperliquid WebSocket feed**: subscribes to `candle` and `activeAssetCtx` via [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api) (`WebsocketClient`) and pushes real-time bar updates, mark price, oracle price, funding rate, and open interest over Server-Sent Events.
- **All 10 major exchanges in one switcher**: switch between Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken, and HTX directly from the toolbar.
- **Zero frontend build step**: static `public/index.html` served by a lightweight Node 20+ TypeScript server.

## Quick start

```bash
git clone https://github.com/harbourlark/klinechart-crypto-live.git
cd klinechart-crypto-live
npm install
npm run build
npm start
```

Open `http://127.0.0.1:3090` in your browser.

You can override the bind host or port with environment variables:

```bash
PORT=4000 HOST=0.0.0.0 npm start
```

## HTTP endpoints

| Endpoint | Description |
| --- | --- |
| `GET /` | KLineChart v9 dark web UI |
| `GET /api/exchanges` | List of supported exchanges and feed modes |
| `GET /api/candles?exchange=hyperliquid&symbol=BTC&interval=1m&limit=180` | Historical KLineChart-formatted OHLCV bars |
| `GET /api/stream?exchange=hyperliquid&symbol=BTC&interval=1m` | Server-Sent Events stream of live bar updates (WebSocket on Hyperliquid, 5s SDK polling on other exchanges) |

Supported intervals: `1m`, `5m`, `15m`, `1h`, `4h`, `1d`.

## Supported exchanges and SDKs

All exchange requests go through typed TypeScript SDKs from [Siebly](https://siebly.io) ([siebly.com](https://siebly.com), [docs.siebly.com](https://docs.siebly.com/)) with no hardcoded exchange URLs or raw `fetch` calls:

| Exchange | Market | Live Mode | TypeScript SDK |
| --- | --- | --- | --- |
| Hyperliquid | Perpetuals | WebSocket (`candle`, `activeAssetCtx`) | [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api) ([Hyperliquid docs](https://docs.siebly.com/hyperliquid/)) |
| Binance | Spot | REST polling | [`binance`](https://github.com/sieblyio/binance) |
| Bybit | Spot | REST polling | [`bybit-api`](https://github.com/sieblyio/bybit-api) |
| OKX | Spot | REST polling | [`okx-api`](https://github.com/sieblyio/okx-api) |
| Bitget | Spot | REST polling | [`bitget-api`](https://github.com/sieblyio/bitget-api) |
| KuCoin | Spot | REST polling | [`kucoin-api`](https://github.com/sieblyio/kucoin-api) |
| Gate.io | Spot | REST polling | [`gateio-api`](https://github.com/sieblyio/gateio-api) |
| Coinbase | Spot | REST polling | [`coinbase-api`](https://github.com/sieblyio/coinbase-api) |
| Kraken | Spot | REST polling | [`@siebly/kraken-api`](https://github.com/sieblyio/kraken-api) |
| HTX | Linear Swap | REST polling | [`@siebly/htx-api`](https://github.com/sieblyio/htx-api) |

## Security note

This starter only reads public market data and does not require API keys or wallet private keys. If you extend it to call authenticated account or order endpoints on any exchange, use strict IP whitelists and grant API keys only the minimum permissions required.

## Licence

MIT
