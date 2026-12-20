# Changelog

## 0.1.1 (2026-12-20)

- Lazily cache and reuse per-exchange Siebly REST clients in `src/exchanges.ts`, and reject blank symbols.
- Export `createKLineChartServer`, `startServer`, `getValidatedParams`, `HttpError`, and a clean library barrel in `src/index.ts`, guarded by `realpathSync` `isMainModule()` so library imports never bind a port.
- Return `400 Bad Request` for invalid explicit `exchange`, `interval`, `symbol`, or `limit` query parameters, and add `GET /api/health`.
- Serialise SSE polling ticks and support `--host`, `--port`, `--version`, and `--help` CLI flags.
- Add live mainnet zero-key smoke suite (`examples/smoke.mjs`, `npm run smoke`), expanded README with architecture diagram and 10-exchange Siebly SDK matrix, `SECURITY.md`, and `CONTRIBUTING.md`.

## 0.1.0 (2026-12-20)

- Initial release: KLineChart v9 real-time candlestick and technical indicator chart across Hyperliquid (WebSocket -> SSE) and 9 major exchanges via Siebly SDKs.
