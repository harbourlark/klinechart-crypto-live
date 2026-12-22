import type { ExchangeId, KLineBar } from './types.js';

export interface KLineDataBar extends KLineBar {
  turnover: number;
}

export interface CandleSummary {
  barCount: number;
  firstTimestamp: number | null;
  lastTimestamp: number | null;
  open: number | null;
  close: number | null;
  high: number | null;
  low: number | null;
  change: number | null;
  changePct: number | null;
  vwap: number | null;
  totalVolume: number;
  totalTurnover: number;
  averageRangePct: number | null;
  barVolatilityPct: number | null;
}

export interface BollingerBands {
  period: number;
  middle: number;
  upper: number;
  lower: number;
  bandwidthPct: number;
}

export interface TechnicalLevelsOptions {
  smaPeriod?: number;
  emaPeriod?: number;
  rsiPeriod?: number;
  atrPeriod?: number;
  bollingerPeriod?: number;
  bollingerStdDev?: number;
}

export interface TechnicalLevels {
  barCount: number;
  latestClose: number | null;
  sma: number | null;
  ema: number | null;
  rsi: number | null;
  atr: number | null;
  bollinger: BollingerBands | null;
}

export interface KLineOverlayDescriptor {
  name: 'horizontalStraightLine';
  id: string;
  lock: boolean;
  points: [{ value: number }];
  extendData: string;
}

export interface ExchangeCandleSnapshot {
  exchange: ExchangeId;
  barCount: number;
  lastTimestamp: number;
  open: number;
  close: number;
  high: number;
  low: number;
  changePct: number | null;
  totalVolume: number;
  vwap: number | null;
}

export interface CrossExchangeComparison {
  venues: ExchangeCandleSnapshot[];
  highestVenue: { exchange: ExchangeId; close: number } | null;
  lowestVenue: { exchange: ExchangeId; close: number } | null;
  medianClose: number | null;
  dispersionBps: number | null;
}

function round(value: number, decimals = 6): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function isValidBar(bar: KLineBar): boolean {
  return (
    Number.isFinite(bar.timestamp) &&
    Number.isFinite(bar.open) &&
    Number.isFinite(bar.high) &&
    Number.isFinite(bar.low) &&
    Number.isFinite(bar.close) &&
    Number.isFinite(bar.volume) &&
    bar.high >= bar.low &&
    bar.volume >= 0
  );
}

/**
 * Deduplicate, sort ascending by timestamp, and enrich OHLCV bars with
 * turnover so they can be passed directly to KLineChart v9 chart.applyNewData().
 */
export function toKLineData(bars: readonly KLineBar[]): KLineDataBar[] {
  const byTs = new Map<number, KLineDataBar>();
  for (const bar of bars) {
    if (!isValidBar(bar)) continue;
    byTs.set(bar.timestamp, {
      timestamp: bar.timestamp,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume,
      turnover: round(bar.close * bar.volume, 6),
    });
  }
  return [...byTs.values()].sort((a, b) => a.timestamp - b.timestamp);
}

export function summariseCandles(bars: readonly KLineBar[]): CandleSummary {
  const clean = toKLineData(bars);
  if (clean.length === 0) {
    return {
      barCount: 0,
      firstTimestamp: null,
      lastTimestamp: null,
      open: null,
      close: null,
      high: null,
      low: null,
      change: null,
      changePct: null,
      vwap: null,
      totalVolume: 0,
      totalTurnover: 0,
      averageRangePct: null,
      barVolatilityPct: null,
    };
  }

  const first = clean[0];
  const last = clean[clean.length - 1];
  let high = -Infinity;
  let low = Infinity;
  let totalVolume = 0;
  let totalTurnover = 0;
  let typicalPriceVolume = 0;
  let rangePctSum = 0;
  let rangePctCount = 0;

  for (const bar of clean) {
    if (bar.high > high) high = bar.high;
    if (bar.low < low) low = bar.low;
    totalVolume += bar.volume;
    totalTurnover += bar.turnover;
    const typical = (bar.high + bar.low + bar.close) / 3;
    typicalPriceVolume += typical * bar.volume;
    if (bar.open > 0) {
      rangePctSum += ((bar.high - bar.low) / bar.open) * 100;
      rangePctCount += 1;
    }
  }

  const change = last.close - first.open;
  const changePct = first.open !== 0 ? (change / first.open) * 100 : null;
  const vwap = totalVolume > 0 ? typicalPriceVolume / totalVolume : null;

  const logReturns: number[] = [];
  for (let i = 1; i < clean.length; i += 1) {
    const prev = clean[i - 1].close;
    const curr = clean[i].close;
    if (prev > 0 && curr > 0) {
      logReturns.push(Math.log(curr / prev));
    }
  }

  let barVolatilityPct: number | null = null;
  if (logReturns.length >= 2) {
    const mean = logReturns.reduce((acc, r) => acc + r, 0) / logReturns.length;
    const variance =
      logReturns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (logReturns.length - 1);
    barVolatilityPct = round(Math.sqrt(variance) * 100, 4);
  }

  return {
    barCount: clean.length,
    firstTimestamp: first.timestamp,
    lastTimestamp: last.timestamp,
    open: first.open,
    close: last.close,
    high,
    low,
    change: round(change, 6),
    changePct: changePct === null ? null : round(changePct, 4),
    vwap: vwap === null ? null : round(vwap, 6),
    totalVolume: round(totalVolume, 6),
    totalTurnover: round(totalTurnover, 6),
    averageRangePct: rangePctCount > 0 ? round(rangePctSum / rangePctCount, 4) : null,
    barVolatilityPct,
  };
}

export function computeTechnicalLevels(
  bars: readonly KLineBar[],
  options: TechnicalLevelsOptions = {},
): TechnicalLevels {
  const clean = toKLineData(bars);
  const smaPeriod = Math.max(1, Math.floor(options.smaPeriod ?? 20));
  const emaPeriod = Math.max(1, Math.floor(options.emaPeriod ?? 20));
  const rsiPeriod = Math.max(2, Math.floor(options.rsiPeriod ?? 14));
  const atrPeriod = Math.max(1, Math.floor(options.atrPeriod ?? 14));
  const bollingerPeriod = Math.max(2, Math.floor(options.bollingerPeriod ?? 20));
  const bollingerStdDev = options.bollingerStdDev ?? 2;

  if (clean.length === 0) {
    return {
      barCount: 0,
      latestClose: null,
      sma: null,
      ema: null,
      rsi: null,
      atr: null,
      bollinger: null,
    };
  }

  const closes = clean.map((b) => b.close);
  const latestClose = closes[closes.length - 1];

  let sma: number | null = null;
  if (closes.length >= smaPeriod) {
    const slice = closes.slice(-smaPeriod);
    sma = round(slice.reduce((acc, v) => acc + v, 0) / smaPeriod, 6);
  }

  let ema: number | null = null;
  if (closes.length >= emaPeriod) {
    const k = 2 / (emaPeriod + 1);
    let current = closes.slice(0, emaPeriod).reduce((acc, v) => acc + v, 0) / emaPeriod;
    for (let i = emaPeriod; i < closes.length; i += 1) {
      current = closes[i] * k + current * (1 - k);
    }
    ema = round(current, 6);
  }

  let rsi: number | null = null;
  if (closes.length > rsiPeriod) {
    let gains = 0;
    let losses = 0;
    for (let i = 1; i <= rsiPeriod; i += 1) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) gains += diff;
      else losses += -diff;
    }
    let avgGain = gains / rsiPeriod;
    let avgLoss = losses / rsiPeriod;
    for (let i = rsiPeriod + 1; i < closes.length; i += 1) {
      const diff = closes[i] - closes[i - 1];
      const gain = diff > 0 ? diff : 0;
      const loss = diff < 0 ? -diff : 0;
      avgGain = (avgGain * (rsiPeriod - 1) + gain) / rsiPeriod;
      avgLoss = (avgLoss * (rsiPeriod - 1) + loss) / rsiPeriod;
    }
    if (avgLoss === 0) {
      rsi = avgGain === 0 ? 50 : 100;
    } else {
      const rs = avgGain / avgLoss;
      rsi = round(100 - 100 / (1 + rs), 2);
    }
  }

  let atr: number | null = null;
  if (clean.length > atrPeriod) {
    const trueRanges: number[] = [];
    for (let i = 1; i < clean.length; i += 1) {
      const curr = clean[i];
      const prevClose = clean[i - 1].close;
      const tr = Math.max(
        curr.high - curr.low,
        Math.abs(curr.high - prevClose),
        Math.abs(curr.low - prevClose),
      );
      trueRanges.push(tr);
    }
    let currentAtr =
      trueRanges.slice(0, atrPeriod).reduce((acc, v) => acc + v, 0) / atrPeriod;
    for (let i = atrPeriod; i < trueRanges.length; i += 1) {
      currentAtr = (currentAtr * (atrPeriod - 1) + trueRanges[i]) / atrPeriod;
    }
    atr = round(currentAtr, 6);
  }

  let bollinger: BollingerBands | null = null;
  if (closes.length >= bollingerPeriod) {
    const slice = closes.slice(-bollingerPeriod);
    const middle = slice.reduce((acc, v) => acc + v, 0) / bollingerPeriod;
    const variance =
      slice.reduce((acc, v) => acc + (v - middle) ** 2, 0) / bollingerPeriod;
    const std = Math.sqrt(variance);
    const upper = middle + bollingerStdDev * std;
    const lower = middle - bollingerStdDev * std;
    const bandwidthPct = middle !== 0 ? ((upper - lower) / middle) * 100 : 0;
    bollinger = {
      period: bollingerPeriod,
      middle: round(middle, 6),
      upper: round(upper, 6),
      lower: round(lower, 6),
      bandwidthPct: round(bandwidthPct, 4),
    };
  }

  return {
    barCount: clean.length,
    latestClose,
    sma,
    ema,
    rsi,
    atr,
    bollinger,
  };
}

/**
 * Build KLineChart v9 horizontalStraightLine overlay descriptors for period high,
 * period low, and VWAP so callers can pass them straight into chart.createOverlay().
 */
export function buildKLineOverlays(bars: readonly KLineBar[]): KLineOverlayDescriptor[] {
  const summary = summariseCandles(bars);
  if (summary.barCount === 0 || summary.high === null || summary.low === null) {
    return [];
  }

  const overlays: KLineOverlayDescriptor[] = [
    {
      name: 'horizontalStraightLine',
      id: 'period-high',
      lock: true,
      points: [{ value: summary.high }],
      extendData: 'Period High',
    },
    {
      name: 'horizontalStraightLine',
      id: 'period-low',
      lock: true,
      points: [{ value: summary.low }],
      extendData: 'Period Low',
    },
  ];

  if (summary.vwap !== null) {
    overlays.push({
      name: 'horizontalStraightLine',
      id: 'session-vwap',
      lock: true,
      points: [{ value: summary.vwap }],
      extendData: 'VWAP',
    });
  }

  return overlays;
}

export function compareCrossExchangeCandles(
  seriesByExchange: Partial<Record<ExchangeId, readonly KLineBar[]>>,
): CrossExchangeComparison {
  const venues: ExchangeCandleSnapshot[] = [];

  for (const [exchange, bars] of Object.entries(seriesByExchange) as [
    ExchangeId,
    readonly KLineBar[] | undefined,
  ][]) {
    if (!bars || bars.length === 0) continue;
    const summary = summariseCandles(bars);
    if (
      summary.barCount === 0 ||
      summary.lastTimestamp === null ||
      summary.open === null ||
      summary.close === null ||
      summary.high === null ||
      summary.low === null
    ) {
      continue;
    }
    venues.push({
      exchange,
      barCount: summary.barCount,
      lastTimestamp: summary.lastTimestamp,
      open: summary.open,
      close: summary.close,
      high: summary.high,
      low: summary.low,
      changePct: summary.changePct,
      totalVolume: summary.totalVolume,
      vwap: summary.vwap,
    });
  }

  if (venues.length === 0) {
    return {
      venues: [],
      highestVenue: null,
      lowestVenue: null,
      medianClose: null,
      dispersionBps: null,
    };
  }

  venues.sort((a, b) => b.close - a.close);
  const highest = venues[0];
  const lowest = venues[venues.length - 1];

  const sortedCloses = venues.map((v) => v.close).sort((a, b) => a - b);
  const midIdx = Math.floor(sortedCloses.length / 2);
  const medianClose =
    sortedCloses.length % 2 === 1
      ? sortedCloses[midIdx]
      : (sortedCloses[midIdx - 1] + sortedCloses[midIdx]) / 2;

  const dispersionBps =
    medianClose > 0 ? round(((highest.close - lowest.close) / medianClose) * 10_000, 2) : null;

  return {
    venues,
    highestVenue: { exchange: highest.exchange, close: highest.close },
    lowestVenue: { exchange: lowest.exchange, close: lowest.close },
    medianClose: round(medianClose, 6),
    dispersionBps,
  };
}
