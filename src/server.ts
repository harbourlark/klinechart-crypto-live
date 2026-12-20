#!/usr/bin/env node
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WebsocketClient,
  type DefaultLogger,
  type WebsocketMessageEvent,
} from '@siebly/hyperliquid-api';

import { fetchExchangeCandles } from './exchanges.js';
import {
  EXCHANGES,
  isCandleInterval,
  isExchangeId,
  type CandleInterval,
  type ExchangeId,
  type KLineBar,
} from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, '..', 'public');

const PORT = Number(process.env.PORT ?? 3090);
const HOST = process.env.HOST ?? '127.0.0.1';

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
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function parseQuery(req: IncomingMessage): URLSearchParams {
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
  return url.searchParams;
}

function getValidatedParams(params: URLSearchParams): {
  exchange: ExchangeId;
  symbol: string;
  interval: CandleInterval;
  limit: number;
} {
  const rawExchange = (params.get('exchange') ?? 'hyperliquid').toLowerCase();
  const exchange: ExchangeId = isExchangeId(rawExchange) ? rawExchange : 'hyperliquid';

  const rawSymbol = (params.get('symbol') ?? 'BTC').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const symbol = rawSymbol || 'BTC';

  const rawInterval = params.get('interval') ?? '1m';
  const interval: CandleInterval = isCandleInterval(rawInterval) ? rawInterval : '1m';

  const rawLimit = Number(params.get('limit') ?? 150);
  const limit = Number.isFinite(rawLimit) ? Math.max(10, Math.min(rawLimit, 300)) : 150;

  return { exchange, symbol, interval, limit };
}

async function handleStream(req: IncomingMessage, res: ServerResponse, params: URLSearchParams): Promise<void> {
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

    const cleanup = (): void => {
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
  const poll = async (): Promise<void> => {
    if (stopped || res.writableEnded) return;
    try {
      const bars = await fetchExchangeCandles(exchange, symbol, interval, 3);
      const latest = bars.at(-1);
      if (latest) writeEvent('bar', latest);
    } catch (err) {
      writeEvent('error', { message: formatError(err) });
    }
  };

  const pollTimer = setInterval(() => {
    void poll();
  }, 5_000);

  const cleanup = (): void => {
    stopped = true;
    clearInterval(keepAlive);
    clearInterval(pollTimer);
  };

  req.on('close', cleanup);
  res.on('close', cleanup);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);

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

  if (req.method === 'GET' && url.pathname === '/api/stream') {
    await handleStream(req, res, parseQuery(req));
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
});

server.listen(PORT, HOST, () => {
  console.log(`klinechart-crypto-live listening on http://${HOST}:${PORT}`);
});

process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
