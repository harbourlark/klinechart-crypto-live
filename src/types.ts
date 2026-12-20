export type ExchangeId =
  | 'hyperliquid'
  | 'binance'
  | 'bybit'
  | 'okx'
  | 'bitget'
  | 'kucoin'
  | 'gateio'
  | 'coinbase'
  | 'kraken'
  | 'htx';

export type CandleInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export interface KLineBar {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ExchangeMeta {
  id: ExchangeId;
  label: string;
  mode: 'websocket' | 'poll';
  sdkPackage: string;
  defaultQuote: string;
}

export const EXCHANGES: readonly ExchangeMeta[] = [
  { id: 'hyperliquid', label: 'Hyperliquid (Perps, WS)', mode: 'websocket', sdkPackage: '@siebly/hyperliquid-api', defaultQuote: 'USDC' },
  { id: 'binance', label: 'Binance (Spot)', mode: 'poll', sdkPackage: 'binance', defaultQuote: 'USDT' },
  { id: 'bybit', label: 'Bybit (Spot)', mode: 'poll', sdkPackage: 'bybit-api', defaultQuote: 'USDT' },
  { id: 'okx', label: 'OKX (Spot)', mode: 'poll', sdkPackage: 'okx-api', defaultQuote: 'USDT' },
  { id: 'bitget', label: 'Bitget (Spot)', mode: 'poll', sdkPackage: 'bitget-api', defaultQuote: 'USDT' },
  { id: 'kucoin', label: 'KuCoin (Spot)', mode: 'poll', sdkPackage: 'kucoin-api', defaultQuote: 'USDT' },
  { id: 'gateio', label: 'Gate.io (Spot)', mode: 'poll', sdkPackage: 'gateio-api', defaultQuote: 'USDT' },
  { id: 'coinbase', label: 'Coinbase (Spot)', mode: 'poll', sdkPackage: 'coinbase-api', defaultQuote: 'USD' },
  { id: 'kraken', label: 'Kraken (Spot)', mode: 'poll', sdkPackage: '@siebly/kraken-api', defaultQuote: 'USD' },
  { id: 'htx', label: 'HTX (Linear Swap)', mode: 'poll', sdkPackage: '@siebly/htx-api', defaultQuote: 'USDT' },
] as const;

export const VALID_INTERVALS: readonly CandleInterval[] = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;

export function isExchangeId(value: string): value is ExchangeId {
  return EXCHANGES.some((e) => e.id === value);
}

export function isCandleInterval(value: string): value is CandleInterval {
  return (VALID_INTERVALS as readonly string[]).includes(value);
}
