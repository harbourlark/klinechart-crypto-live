# Security Policy

## Scope

`klinechart-crypto-live` only accesses public exchange market data (REST candles and Hyperliquid public WebSocket channels) and does not require API keys, wallet private keys, or user credentials.

## Best practices when extending

If you fork or extend this project to add private account or trading routes:

- Apply **strict IP whitelists** on every exchange API key.
- Grant **only the minimum permissions** required (disable withdrawals and transfers).
- On Hyperliquid, sign orders with a dedicated **API/agent wallet** rather than your main wallet key.
- Keep `HOST=127.0.0.1` unless placed behind an authenticated reverse proxy.

## Reporting a vulnerability

Please open a private security advisory or file a minimal issue at https://github.com/harbourlark/klinechart-crypto-live/issues without posting live credentials or sensitive payloads.
