import test from 'node:test';
import assert from 'node:assert/strict';

import {
  toKLineData,
  summariseCandles,
  computeTechnicalLevels,
  buildKLineOverlays,
  compareCrossExchangeCandles,
} from '../dist/analytics.js';
import { getValidatedParams, parseExchangesParam, HttpError } from '../dist/index.js';

function makeSeries(closes, baseTs = 1_700_000_000_000, stepMs = 60_000) {
  return closes.map((close, idx) => {
    const open = idx === 0 ? close - 1 : closes[idx - 1];
    const high = Math.max(open, close) + 2;
    const low = Math.min(open, close) - 2;
    return {
      timestamp: baseTs + idx * stepMs,
      open,
      high,
      low,
      close,
      volume: 10 + idx,
    };
  });
}

test('toKLineData sorts ascending, deduplicates timestamps, filters invalid bars, and adds turnover', () => {
  const input = [
    { timestamp: 2000, open: 100, high: 105, low: 98, close: 104, volume: 10 },
    { timestamp: 1000, open: 95, high: 101, low: 94, close: 100, volume: 5 },
    { timestamp: 2000, open: 100, high: 106, low: 98, close: 105, volume: 12 },
    { timestamp: 3000, open: 105, high: 90, low: 100, close: 102, volume: 4 }, // invalid high < low
    { timestamp: 4000, open: Number.NaN, high: 108, low: 100, close: 104, volume: 4 },
  ];
  const data = toKLineData(input);
  assert.equal(data.length, 2);
  assert.equal(data[0].timestamp, 1000);
  assert.equal(data[0].turnover, 500);
  assert.equal(data[1].timestamp, 2000);
  assert.equal(data[1].close, 105);
  assert.equal(data[1].turnover, 1260);
});

test('summariseCandles returns empty defaults for empty input', () => {
  const summary = summariseCandles([]);
  assert.equal(summary.barCount, 0);
  assert.equal(summary.open, null);
  assert.equal(summary.vwap, null);
  assert.equal(summary.totalVolume, 0);
});

test('summariseCandles computes OHLC, changePct, VWAP, average range, and bar volatility', () => {
  const bars = makeSeries([100, 102, 101, 105, 110]);
  const summary = summariseCandles(bars);
  assert.equal(summary.barCount, 5);
  assert.equal(summary.open, 99);
  assert.equal(summary.close, 110);
  assert.equal(summary.high, 112);
  assert.equal(summary.low, 97);
  assert.equal(summary.change, 11);
  assert.ok(summary.changePct !== null && summary.changePct > 11);
  assert.ok(summary.vwap !== null && summary.vwap > 100 && summary.vwap < 110);
  assert.ok(summary.averageRangePct !== null && summary.averageRangePct > 0);
  assert.ok(summary.barVolatilityPct !== null && summary.barVolatilityPct > 0);
});

test('computeTechnicalLevels computes SMA, EMA, RSI, ATR, and Bollinger bands', () => {
  const closes = Array.from({ length: 30 }, (_, i) => 100 + i * 1.5 + (i % 3 === 0 ? -0.5 : 0.8));
  const bars = makeSeries(closes);
  const levels = computeTechnicalLevels(bars, {
    smaPeriod: 10,
    emaPeriod: 10,
    rsiPeriod: 14,
    atrPeriod: 14,
    bollingerPeriod: 10,
  });
  assert.equal(levels.barCount, 30);
  assert.equal(levels.latestClose, closes[closes.length - 1]);
  assert.ok(levels.sma !== null && levels.sma > 120);
  assert.ok(levels.ema !== null && levels.ema > levels.sma);
  assert.ok(levels.rsi !== null && levels.rsi > 60 && levels.rsi <= 100);
  assert.ok(levels.atr !== null && levels.atr > 0);
  assert.ok(levels.bollinger !== null);
  assert.ok(levels.bollinger.upper > levels.bollinger.middle);
  assert.ok(levels.bollinger.lower < levels.bollinger.middle);
  assert.ok(levels.bollinger.bandwidthPct > 0);
});

test('computeTechnicalLevels handles short series gracefully', () => {
  const bars = makeSeries([100, 102, 104]);
  const levels = computeTechnicalLevels(bars);
  assert.equal(levels.barCount, 3);
  assert.equal(levels.latestClose, 104);
  assert.equal(levels.sma, null);
  assert.equal(levels.ema, null);
  assert.equal(levels.rsi, null);
  assert.equal(levels.atr, null);
  assert.equal(levels.bollinger, null);
});

test('computeTechnicalLevels returns RSI 100 on monotonic rise and 50 on flat series', () => {
  const rising = makeSeries(Array.from({ length: 20 }, (_, i) => 100 + i));
  assert.equal(computeTechnicalLevels(rising, { rsiPeriod: 14 }).rsi, 100);

  const flat = makeSeries(Array.from({ length: 20 }, () => 100));
  assert.equal(computeTechnicalLevels(flat, { rsiPeriod: 14 }).rsi, 50);
});

test('buildKLineOverlays builds Period High, Period Low, and VWAP descriptors', () => {
  assert.deepEqual(buildKLineOverlays([]), []);
  const bars = makeSeries([100, 105, 102]);
  const overlays = buildKLineOverlays(bars);
  assert.equal(overlays.length, 3);
  assert.deepEqual(
    overlays.map((o) => o.id),
    ['period-high', 'period-low', 'session-vwap'],
  );
  assert.equal(overlays[0].name, 'horizontalStraightLine');
  assert.equal(overlays[0].points[0].value, 107);
  assert.equal(overlays[1].points[0].value, 97);
});

test('compareCrossExchangeCandles ranks venues and computes dispersion in bps', () => {
  const comparison = compareCrossExchangeCandles({
    hyperliquid: makeSeries([100, 100.5, 101]),
    binance: makeSeries([100, 100.2, 100.8]),
    htx: makeSeries([100, 100.1, 100.5]),
  });
  assert.equal(comparison.venues.length, 3);
  assert.equal(comparison.highestVenue?.exchange, 'hyperliquid');
  assert.equal(comparison.lowestVenue?.exchange, 'htx');
  assert.equal(comparison.medianClose, 100.8);
  assert.ok(comparison.dispersionBps !== null && Math.abs(comparison.dispersionBps - 49.6) < 0.2);
});

test('getValidatedParams and parseExchangesParam enforce strict HTTP 400 validation', () => {
  const valid = getValidatedParams(new URLSearchParams('exchange=hyperliquid&symbol=btc&interval=15m&limit=60'));
  assert.deepEqual(valid, { exchange: 'hyperliquid', symbol: 'BTC', interval: '15m', limit: 60 });

  assert.throws(
    () => getValidatedParams(new URLSearchParams('exchange=unknown')),
    (err) => err instanceof HttpError && err.status === 400,
  );
  assert.throws(
    () => getValidatedParams(new URLSearchParams('interval=2m')),
    (err) => err instanceof HttpError && err.status === 400,
  );
  assert.throws(
    () => getValidatedParams(new URLSearchParams('limit=999')),
    (err) => err instanceof HttpError && err.status === 400,
  );

  assert.deepEqual(parseExchangesParam(null), ['hyperliquid', 'binance', 'okx', 'htx']);
  assert.deepEqual(parseExchangesParam('hyperliquid, binance, hyperliquid'), ['hyperliquid', 'binance']);
  assert.throws(
    () => parseExchangesParam('hyperliquid,notanexchange'),
    (err) => err instanceof HttpError && err.status === 400,
  );
});
