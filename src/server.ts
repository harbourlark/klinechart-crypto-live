#!/usr/bin/env node
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WebsocketClient,
  type DefaultLogger,
  type WebsocketMessageEvent,
} from '@siebly/hyperliquid-api';

import {
  buildKLineOverlays,
  compareCrossExchangeCandles,
  computeTechnicalLevels,
  summariseCandles,
} from './analytics.js';
import { fetchExchangeCandles } from './exchanges.js';
import {
  EXCHANGES,
  VALID_INTERVALS,
  isCandleInterval,
  isExchangeId,
  type CandleInterval,
  type ExchangeId,
  type KLineBar,
} from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, '..', 'public');

export const PACKAGE_VERSION = '0.2.0';

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export interface ServerOptions {
  host?: string;
  port?: number;
  pollIntervalMs?: number;
}

const silentLogger: DefaultLogger = {
  trace: () => {},
  info: () => {},
  error: () => {},
};

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function parseQuery(req: IncomingMessage): URLSearchParams {
  const url = new URL(req.url ?? '/', 'http://localhost');
  return url.searchParams;
}

export function getValidatedParams(params: URLSearchParams): {
  exchange: ExchangeId;
  symbol: string;
  interval: CandleInterval;
  limit: number;
} {
  const rawExchangeParam = params.get('exchange');
  let exchange: ExchangeId = 'hyperliquid';
  if (rawExchangeParam !== null) {
    const normalized = rawExchangeParam.trim().toLowerCase();
    if (!isExchangeId(normalized)) {
      throw new HttpError(
        400,
        `Unsupported exchange "${rawExchangeParam}". Supported: ${EXCHANGES.map((e) => e.id).join(', ')}`,
      );
    }
    exchange = normalized;
  }

  const rawSymbolParam = params.get('symbol');
  let symbol = 'BTC';
  if (rawSymbolParam !== null) {
    const cleaned = rawSymbolParam.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleaned) {
      throw new HttpError(400, 'Query parameter "symbol" must contain at least one alphanumeric character');
    }
    symbol = cleaned;
  }

  const rawIntervalParam = params.get('interval');
  let interval: CandleInterval = '1m';
  if (rawIntervalParam !== null) {
    const trimmed = rawIntervalParam.trim();
    if (!isCandleInterval(trimmed)) {
      throw new HttpError(
        400,
        `Unsupported interval "${rawIntervalParam}". Supported: ${VALID_INTERVALS.join(', ')}`,
      );
    }
    interval = trimmed;
  }

  const rawLimitParam = params.get('limit');
  let limit = 150;
  if (rawLimitParam !== null) {
    const parsed = Number(rawLimitParam);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 10 || parsed > 300) {
      throw new HttpError(400, 'Query parameter "limit" must be an integer between 10 and 300');
    }
    limit = parsed;
  }

  return { exchange, symbol, interval, limit };
}


const DEFAULT_COMPARE_EXCHANGES: readonly ExchangeId[] = ['hyperliquid', 'binance', 'okx', 'htx'];

export function parseExchangesParam(raw: string | null): ExchangeId[] {
  if (raw === null || raw.trim() === '') {
    return [...DEFAULT_COMPARE_EXCHANGES];
  }
  const seen = new Set<ExchangeId>();
  const result: ExchangeId[] = [];
  for (const part of raw.split(',')) {
    const normalized = part.trim().toLowerCase();
    if (!normalized) continue;
    if (!isExchangeId(normalized)) {
      throw new HttpError(
        400,
        `Unsupported exchange "${part.trim()}". Supported: ${EXCHANGES.map((e) => e.id).join(', ')}`,
      );
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  if (result.length === 0) {
    throw new HttpError(400, 'Query parameter "exchanges" must include at least one supported exchange');
  }
  return result;
}

async function handleStream(
  req: IncomingMessage,
  res: ServerResponse,
  params: URLSearchParams,
  pollIntervalMs: number,
): Promise<void> {
  const { exchange, symbol, interval } = getValidatedParams(params);

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });

  const writeEvent = (event: string, data: unknown): void => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  writeEvent('ready', { exchange, symbol, interval, mode: exchange === 'hyperliquid' ? 'websocket' : 'poll' });

  const keepAlive = setInterval(() => {
    if (!res.writableEnded) res.write(': ping\n\n');
  }, 20_000);

  if (exchange === 'hyperliquid') {
    const wsClient = new WebsocketClient(
      {
        connectionTimeout: 10_000,
        pongTimeout: 5_000,
      },
      silentLogger,
    );

    wsClient.on('message', (event: WebsocketMessageEvent) => {
      if (event.channel === 'candle') {
        const d = event.data;
        const bar: KLineBar = {
          timestamp: d.t,
          open: Number(d.o),
          high: Number(d.h),
          low: Number(d.l),
          close: Number(d.c),
          volume: Number(d.v),
        };
        writeEvent('bar', bar);
      } else if (event.channel === 'activeAssetCtx') {
        const { ctx } = event.data;
        writeEvent('ctx', {
          coin: event.data.coin,
          markPx: ctx.markPx,
          oraclePx: ctx.oraclePx,
          funding: ctx.funding,
          openInterest: ctx.openInterest,
          dayNtlVlm: ctx.dayNtlVlm,
        });
      }
    });

    wsClient.on('exception', (err: unknown) => {
      writeEvent('error', { message: formatError(err) });
    });

    let cleaned = false;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      clearInterval(keepAlive);
      wsClient.closeAll();
    };

    req.on('close', cleanup);
    res.on('close', cleanup);

    try {
      await wsClient.subscribe([
        { type: 'candle', coin: symbol, interval },
        { type: 'activeAssetCtx', coin: symbol },
      ]);
    } catch (err) {
      writeEvent('error', { message: formatError(err) });
    }
    return;
  }

  let stopped = false;
  let inFlight = false;
  const poll = async (): Promise<void> => {
    if (stopped || inFlight || res.writableEnded) return;
    inFlight = true;
    try {
      const bars = await fetchExchangeCandles(exchange, symbol, interval, 3);
      const latest = bars.at(-1);
      if (latest) writeEvent('bar', latest);
    } catch (err) {
      writeEvent('error', { message: formatError(err) });
    } finally {
      inFlight = false;
    }
  };

  const pollTimer = setInterval(() => {
    void poll();
  }, pollIntervalMs);

  const cleanup = (): void => {
    stopped = true;
    clearInterval(keepAlive);
    clearInterval(pollTimer);
  };

  req.on('close', cleanup);
  res.on('close', cleanup);
}

export function createKLineChartServer(options: ServerOptions = {}): Server {
  const pollIntervalMs = options.pollIntervalMs ?? 5_000;

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');

      if (req.method === 'GET' && url.pathname === '/api/health') {
        sendJson(res, 200, {
          status: 'ok',
          version: PACKAGE_VERSION,
          exchanges: EXCHANGES.length,
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/exchanges') {
        sendJson(res, 200, { exchanges: EXCHANGES });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/candles') {
        const params = parseQuery(req);
        const { exchange, symbol, interval, limit } = getValidatedParams(params);
        try {
          const bars = await fetchExchangeCandles(exchange, symbol, interval, limit);
          sendJson(res, 200, { exchange, symbol, interval, count: bars.length, bars });
        } catch (err) {
          sendJson(res, 502, { exchange, symbol, interval, error: formatError(err) });
        }
        return;
      }


      if (req.method === 'GET' && url.pathname === '/api/analytics/summary') {
        const params = parseQuery(req);
        const { exchange, symbol, interval, limit } = getValidatedParams(params);
        try {
          const bars = await fetchExchangeCandles(exchange, symbol, interval, limit);
          sendJson(res, 200, {
            exchange,
            symbol,
            interval,
            count: bars.length,
            summary: summariseCandles(bars),
            levels: computeTechnicalLevels(bars),
            overlays: buildKLineOverlays(bars),
          });
        } catch (err) {
          sendJson(res, 502, { exchange, symbol, interval, error: formatError(err) });
        }
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/analytics/compare') {
        const params = parseQuery(req);
        const { symbol, interval, limit } = getValidatedParams(params);
        const exchanges = parseExchangesParam(params.get('exchanges'));
        const settled = await Promise.allSettled(
          exchanges.map(async (exchange) => ({
            exchange,
            bars: await fetchExchangeCandles(exchange, symbol, interval, limit),
          })),
        );
        const seriesByExchange: Partial<Record<ExchangeId, KLineBar[]>> = {};
        const errors: Partial<Record<ExchangeId, string>> = {};
        for (let i = 0; i < settled.length; i += 1) {
          const outcome = settled[i];
          const exchange = exchanges[i];
          if (outcome.status === 'fulfilled') {
            seriesByExchange[exchange] = outcome.value.bars;
          } else {
            errors[exchange] = formatError(outcome.reason);
          }
        }
        const comparison = compareCrossExchangeCandles(seriesByExchange);
        if (comparison.venues.length === 0) {
          sendJson(res, 502, { symbol, interval, exchanges, errors });
          return;
        }
        sendJson(res, 200, {
          symbol,
          interval,
          exchanges,
          comparison,
          errors,
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/stream') {
        await handleStream(req, res, parseQuery(req), pollIntervalMs);
        return;
      }

      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        try {
          const html = await readFile(join(PUBLIC_DIR, 'index.html'), 'utf8');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(html);
        } catch (err) {
          sendJson(res, 500, { error: formatError(err) });
        }
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.message });
        return;
      }
      sendJson(res, 500, { error: formatError(err) });
    }
  });
}

export function startServer(options: ServerOptions = {}): Promise<{ server: Server; host: string; port: number }> {
  const host = options.host ?? process.env.HOST ?? '127.0.0.1';
  const port = options.port ?? Number(process.env.PORT ?? 3090);
  const server = createKLineChartServer(options);

  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      resolvePromise({ server, host, port: boundPort });
    });
  });
}

function printHelp(): void {
  console.log(`klinechart-crypto-live v${PACKAGE_VERSION}

Real-time multi-exchange crypto candlestick chart server (KLineChart v9 + 10 Siebly SDKs).

Usage:
  klinechart-crypto-live [--host 127.0.0.1] [--port 3090]

Options:
  -H, --host <host>   Bind address (default: env HOST or 127.0.0.1)
  -p, --port <port>   Listen port (default: env PORT or 3090)
  -v, --version       Print version and exit
  -h, --help          Show this help text and exit
`);
}

function parseCliArgs(argv: string[]): { host?: string; port?: number; help?: boolean; version?: boolean } {
  const result: { host?: string; port?: number; help?: boolean; version?: boolean } = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      result.help = true;
    } else if (arg === '-v' || arg === '--version') {
      result.version = true;
    } else if ((arg === '-H' || arg === '--host') && argv[i + 1]) {
      result.host = argv[++i];
    } else if (arg.startsWith('--host=')) {
      result.host = arg.slice('--host='.length);
    } else if ((arg === '-p' || arg === '--port') && argv[i + 1]) {
      const parsed = Number(argv[++i]);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
        throw new Error(`Invalid port: ${argv[i]}`);
      }
      result.port = parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
        throw new Error(`Invalid port: ${arg}`);
      }
      result.port = parsed;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return result;
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(entry));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  try {
    const cli = parseCliArgs(process.argv.slice(2));
    if (cli.help) {
      printHelp();
      process.exit(0);
    }
    if (cli.version) {
      console.log(PACKAGE_VERSION);
      process.exit(0);
    }
    startServer({ host: cli.host, port: cli.port })
      .then(({ server, host, port }) => {
        console.log(`klinechart-crypto-live listening on http://${host}:${port}`);
        const shutdown = (): void => {
          server.close(() => process.exit(0));
        };
        process.on('SIGINT', shutdown);
        process.on('SIGTERM', shutdown);
      })
      .catch((err) => {
        console.error(`Failed to start server: ${formatError(err)}`);
        process.exit(1);
      });
  } catch (err) {
    console.error(formatError(err));
    process.exit(2);
  }
}
