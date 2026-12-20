import { RestClient as HyperliquidClient } from '@siebly/hyperliquid-api';
import { MainClient as BinanceClient } from 'binance';
import { RestClientV5 as BybitClient } from 'bybit-api';
import { RestClient as OkxClient } from 'okx-api';
import { RestClientV2 as BitgetClient } from 'bitget-api';
import { SpotClient as KucoinSpotClient } from 'kucoin-api';
import { RestClient as GateClient } from 'gateio-api';
import { CBAdvancedTradeClient as CoinbaseClient } from 'coinbase-api';
import { SpotClient as KrakenSpotClient } from '@siebly/kraken-api';
import { FuturesClient as HtxFuturesClient } from '@siebly/htx-api';

import type { CandleInterval, ExchangeId, KLineBar } from './types.js';

const INTERVAL_MS: Record<CandleInterval, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
};

interface ClientCache {
  hyperliquid?: HyperliquidClient;
  binance?: BinanceClient;
  bybit?: BybitClient;
  okx?: OkxClient;
  bitget?: BitgetClient;
  kucoin?: KucoinSpotClient;
  gateio?: GateClient;
  coinbase?: CoinbaseClient;
  kraken?: KrakenSpotClient;
  htx?: HtxFuturesClient;
}

const clients: ClientCache = {};

function getHyperliquidClient(): HyperliquidClient {
  return (clients.hyperliquid ??= new HyperliquidClient());
}
function getBinanceClient(): BinanceClient {
  return (clients.binance ??= new BinanceClient());
}
function getBybitClient(): BybitClient {
  return (clients.bybit ??= new BybitClient());
}
function getOkxClient(): OkxClient {
  return (clients.okx ??= new OkxClient());
}
function getBitgetClient(): BitgetClient {
  return (clients.bitget ??= new BitgetClient());
}
function getKucoinClient(): KucoinSpotClient {
  return (clients.kucoin ??= new KucoinSpotClient());
}
function getGateClient(): GateClient {
  return (clients.gateio ??= new GateClient());
}
function getCoinbaseClient(): CoinbaseClient {
  return (clients.coinbase ??= new CoinbaseClient());
}
function getKrakenClient(): KrakenSpotClient {
  return (clients.kraken ??= new KrakenSpotClient());
}
function getHtxClient(): HtxFuturesClient {
  return (clients.htx ??= new HtxFuturesClient());
}

export function clearClientCache(): void {
  for (const key of Object.keys(clients) as (keyof ClientCache)[]) {
    delete clients[key];
  }
}

function makeBar(
  timestampMs: number,
  open: number | string,
  high: number | string,
  low: number | string,
  close: number | string,
  volume: number | string,
): KLineBar {
  return {
    timestamp: timestampMs,
    open: Number(open),
    high: Number(high),
    low: Number(low),
    close: Number(close),
    volume: Number(volume),
  };
}

function normaliseBars(bars: KLineBar[], limit: number): KLineBar[] {
  const byTs = new Map<number, KLineBar>();
  for (const bar of bars) {
    if (Number.isFinite(bar.timestamp) && Number.isFinite(bar.close)) {
      byTs.set(bar.timestamp, bar);
    }
  }
  return [...byTs.values()].sort((a, b) => a.timestamp - b.timestamp).slice(-limit);
}

async function fetchHyperliquid(base: string, interval: CandleInterval, limit: number): Promise<KLineBar[]> {
  const client = getHyperliquidClient();
  const endTime = Date.now();
  const startTime = endTime - INTERVAL_MS[interval] * (limit + 2);
  const rows = await client.getCandles({
    coin: base,
    interval,
    startTime,
    endTime,
  });
  return normaliseBars(
    rows.map((c) => makeBar(c.t, c.o, c.h, c.l, c.c, c.v)),
    limit,
  );
}

async function fetchBinance(base: string, quote: string, interval: CandleInterval, limit: number): Promise<KLineBar[]> {
  const client = getBinanceClient();
  const rows = await client.getKlines({ symbol: `${base}${quote}`, interval, limit });
  return normaliseBars(
    rows.map((k) => makeBar(k[0], k[1], k[2], k[3], k[4], k[5])),
    limit,
  );
}

async function fetchBybit(base: string, quote: string, interval: CandleInterval, limit: number): Promise<KLineBar[]> {
  const client = getBybitClient();
  const intervalMap: Record<CandleInterval, '1' | '5' | '15' | '60' | '240' | 'D'> = {
    '1m': '1',
    '5m': '5',
    '15m': '15',
    '1h': '60',
    '4h': '240',
    '1d': 'D',
  };
  const res = await client.getKline({
    category: 'spot',
    symbol: `${base}${quote}`,
    interval: intervalMap[interval],
    limit,
  });
  return normaliseBars(
    res.result.list.map((k) => makeBar(Number(k[0]), k[1], k[2], k[3], k[4], k[5])),
    limit,
  );
}

async function fetchOkx(base: string, quote: string, interval: CandleInterval, limit: number): Promise<KLineBar[]> {
  const client = getOkxClient();
  const barMap: Record<CandleInterval, string> = {
    '1m': '1m',
    '5m': '5m',
    '15m': '15m',
    '1h': '1H',
    '4h': '4H',
    '1d': '1D',
  };
  const rows = await client.getCandles({
    instId: `${base}-${quote}`,
    bar: barMap[interval],
    limit: String(limit),
  });
  return normaliseBars(
    rows.map((k) => makeBar(Number(k[0]), k[1], k[2], k[3], k[4], k[5])),
    limit,
  );
}

async function fetchBitget(base: string, quote: string, interval: CandleInterval, limit: number): Promise<KLineBar[]> {
  const client = getBitgetClient();
  const granMap: Record<CandleInterval, '1min' | '5min' | '15min' | '1h' | '4h' | '1day'> = {
    '1m': '1min',
    '5m': '5min',
    '15m': '15min',
    '1h': '1h',
    '4h': '4h',
    '1d': '1day',
  };
  const res = await client.getSpotCandles({
    symbol: `${base}${quote}`,
    granularity: granMap[interval],
    limit: String(limit),
  });
  return normaliseBars(
    res.data.map((k) => makeBar(Number(k[0]), k[1], k[2], k[3], k[4], k[5])),
    limit,
  );
}

async function fetchKucoin(base: string, quote: string, interval: CandleInterval, limit: number): Promise<KLineBar[]> {
  const client = getKucoinClient();
  const typeMap: Record<CandleInterval, '1min' | '5min' | '15min' | '1hour' | '4hour' | '1day'> = {
    '1m': '1min',
    '5m': '5min',
    '15m': '15min',
    '1h': '1hour',
    '4h': '4hour',
    '1d': '1day',
  };
  const endAt = Math.floor(Date.now() / 1000);
  const startAt = endAt - Math.floor((INTERVAL_MS[interval] / 1000) * (limit + 2));
  const res = await client.getKlines({
    symbol: `${base}-${quote}`,
    type: typeMap[interval],
    startAt,
    endAt,
  });
  return normaliseBars(
    res.data.map((k) => makeBar(Number(k[0]) * 1000, k[1], k[3], k[4], k[2], k[5])),
    limit,
  );
}

async function fetchGateio(base: string, quote: string, interval: CandleInterval, limit: number): Promise<KLineBar[]> {
  const client = getGateClient();
  const rows = await client.getSpotCandles({
    currency_pair: `${base}_${quote}`,
    interval,
    limit,
  });
  return normaliseBars(
    rows.map((k) => makeBar(Number(k[0]) * 1000, k[5], k[3], k[4], k[2], k[6])),
    limit,
  );
}

async function fetchCoinbase(base: string, quote: string, interval: CandleInterval, limit: number): Promise<KLineBar[]> {
  const client = getCoinbaseClient();
  const effectiveQuote = quote === 'USDT' ? 'USD' : quote;
  const granMap: Record<CandleInterval, 'ONE_MINUTE' | 'FIVE_MINUTE' | 'FIFTEEN_MINUTE' | 'ONE_HOUR' | 'SIX_HOUR' | 'ONE_DAY'> = {
    '1m': 'ONE_MINUTE',
    '5m': 'FIVE_MINUTE',
    '15m': 'FIFTEEN_MINUTE',
    '1h': 'ONE_HOUR',
    '4h': 'SIX_HOUR',
    '1d': 'ONE_DAY',
  };
  const stepSec = interval === '4h' ? 21_600 : INTERVAL_MS[interval] / 1000;
  const endSec = Math.floor(Date.now() / 1000);
  const startSec = endSec - Math.floor(stepSec * (limit + 2));
  const res = await client.getPublicProductCandles({
    product_id: `${base}-${effectiveQuote}`,
    start: String(startSec),
    end: String(endSec),
    granularity: granMap[interval],
    limit,
  });
  return normaliseBars(
    res.candles.map((c) => makeBar(Number(c.start) * 1000, c.open, c.high, c.low, c.close, c.volume)),
    limit,
  );
}

async function fetchKraken(base: string, quote: string, interval: CandleInterval, limit: number): Promise<KLineBar[]> {
  const client = getKrakenClient();
  const effectiveQuote = quote === 'USDT' ? 'USD' : quote;
  const intervalMap: Record<CandleInterval, 1 | 5 | 15 | 60 | 240 | 1440> = {
    '1m': 1,
    '5m': 5,
    '15m': 15,
    '1h': 60,
    '4h': 240,
    '1d': 1440,
  };
  const since = Math.floor(Date.now() / 1000) - Math.floor((INTERVAL_MS[interval] / 1000) * (limit + 2));
  const res = await client.getCandles({
    pair: `${base}${effectiveQuote}`,
    interval: intervalMap[interval],
    since,
  });
  const pairKey = Object.keys(res.result).find((k) => k !== 'last');
  if (!pairKey) return [];
  const raw = res.result[pairKey];
  if (!Array.isArray(raw)) return [];
  return normaliseBars(
    raw.map((k) => makeBar(Number(k[0]) * 1000, k[1], k[2], k[3], k[4], k[6])),
    limit,
  );
}

async function fetchHtx(base: string, quote: string, interval: CandleInterval, limit: number): Promise<KLineBar[]> {
  const client = getHtxClient();
  const periodMap: Record<CandleInterval, '1min' | '5min' | '15min' | '60min' | '4hour' | '1day'> = {
    '1m': '1min',
    '5m': '5min',
    '15m': '15min',
    '1h': '60min',
    '4h': '4hour',
    '1d': '1day',
  };
  const res = await client.getLinearSwapKlines({
    contract_code: `${base}-${quote}`,
    period: periodMap[interval],
    size: limit,
  });
  return normaliseBars(
    res.data.map((k) => makeBar(k.id * 1000, k.open, k.high, k.low, k.close, k.amount)),
    limit,
  );
}

export async function fetchExchangeCandles(
  exchange: ExchangeId,
  symbol: string,
  interval: CandleInterval,
  limit: number,
  quote = 'USDT',
): Promise<KLineBar[]> {
  const base = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!base) {
    throw new Error('Symbol must contain at least one alphanumeric character');
  }
  const cleanQuote = quote.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'USDT';
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit), 300)) : 150;

  switch (exchange) {
    case 'hyperliquid':
      return fetchHyperliquid(base, interval, safeLimit);
    case 'binance':
      return fetchBinance(base, cleanQuote, interval, safeLimit);
    case 'bybit':
      return fetchBybit(base, cleanQuote, interval, safeLimit);
    case 'okx':
      return fetchOkx(base, cleanQuote, interval, safeLimit);
    case 'bitget':
      return fetchBitget(base, cleanQuote, interval, safeLimit);
    case 'kucoin':
      return fetchKucoin(base, cleanQuote, interval, safeLimit);
    case 'gateio':
      return fetchGateio(base, cleanQuote, interval, safeLimit);
    case 'coinbase':
      return fetchCoinbase(base, cleanQuote, interval, safeLimit);
    case 'kraken':
      return fetchKraken(base, cleanQuote, interval, safeLimit);
    case 'htx':
      return fetchHtx(base, cleanQuote, interval, safeLimit);
  }
}
