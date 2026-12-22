import assert from 'node:assert/strict';
import { startServer } from '../dist/index.js';

async function readSseEvents(url, targetEvents, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const events = [];
  try {
    const res = await fetch(url, { signal: controller.signal });
    assert.equal(res.status, 200, 'SSE stream should return 200');
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (events.length < targetEvents) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        if (!frame.trim() || frame.startsWith(':')) continue;
        let event = 'message';
        let data = '';
        for (const line of frame.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data += line.slice(5).trim();
        }
        events.push({ event, data: data ? JSON.parse(data) : null });
        if (events.length >= targetEvents) {
          controller.abort();
          break;
        }
      }
    }
  } catch (err) {
    if (err?.name !== 'AbortError') throw err;
  } finally {
    clearTimeout(timer);
  }
  return events;
}

const { server, host, port } = await startServer({ host: '127.0.0.1', port: 0 });
const baseUrl = `http://${host}:${port}`;

try {
  // 1. Health endpoint
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');
  assert.equal(health.exchanges, 10);
  console.log(`[1/10] GET /api/health -> ok (v${health.version}, ${health.exchanges} exchanges)`);

  // 2. HTML UI
  const htmlRes = await fetch(`${baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.ok(html.includes('klinecharts'), 'HTML should load KLineChart v9');
  console.log(`[2/10] GET / -> HTML UI served (${html.length} bytes)`);

  // 3. Exchanges metadata
  const exRes = await fetch(`${baseUrl}/api/exchanges`);
  assert.equal(exRes.status, 200);
  const exData = await exRes.json();
  assert.equal(exData.exchanges.length, 10);
  console.log(`[3/10] GET /api/exchanges -> ${exData.exchanges.map((e) => e.id).join(', ')}`);

  // 4. Live Hyperliquid mainnet candles
  const hlRes = await fetch(`${baseUrl}/api/candles?exchange=hyperliquid&symbol=BTC&interval=1m&limit=20`);
  assert.equal(hlRes.status, 200);
  const hl = await hlRes.json();
  assert.ok(hl.bars.length >= 10, 'Expected >= 10 Hyperliquid bars');
  console.log(`[4/10] GET /api/candles (hyperliquid BTC 1m) -> ${hl.bars.length} bars, last close=${hl.bars.at(-1).close}`);

  // 5. Live Binance mainnet candles
  const bnRes = await fetch(`${baseUrl}/api/candles?exchange=binance&symbol=BTC&interval=1m&limit=20`);
  assert.equal(bnRes.status, 200);
  const bn = await bnRes.json();
  assert.ok(bn.bars.length >= 10, 'Expected >= 10 Binance bars');
  console.log(`[5/10] GET /api/candles (binance BTC 1m) -> ${bn.bars.length} bars, last close=${bn.bars.at(-1).close}`);

  // 6. Live HTX mainnet candles
  const htxRes = await fetch(`${baseUrl}/api/candles?exchange=htx&symbol=BTC&interval=1m&limit=20`);
  assert.equal(htxRes.status, 200);
  const htx = await htxRes.json();
  assert.ok(htx.bars.length >= 10, 'Expected >= 10 HTX bars');
  console.log(`[6/10] GET /api/candles (htx BTC 1m) -> ${htx.bars.length} bars, last close=${htx.bars.at(-1).close}`);

  // 7. Live Hyperliquid analytics summary + overlays
  const sumRes = await fetch(`${baseUrl}/api/analytics/summary?exchange=hyperliquid&symbol=BTC&interval=15m&limit=40`);
  assert.equal(sumRes.status, 200);
  const sum = await sumRes.json();
  assert.ok(sum.summary.barCount >= 20, 'Expected >= 20 bars in analytics summary');
  assert.ok(sum.levels.sma !== null && sum.levels.rsi !== null, 'Expected SMA and RSI levels');
  assert.ok(sum.overlays.length >= 2, 'Expected KLineChart overlay descriptors');
  console.log(
    `[7/10] GET /api/analytics/summary (hyperliquid BTC 15m) -> close=${sum.summary.close}, vwap=${sum.summary.vwap}, rsi=${sum.levels.rsi}, overlays=${sum.overlays.length}`,
  );

  // 8. Live cross-exchange analytics comparison
  const cmpRes = await fetch(`${baseUrl}/api/analytics/compare?symbol=BTC&interval=15m&limit=20&exchanges=hyperliquid,binance,htx`);
  assert.equal(cmpRes.status, 200);
  const cmp = await cmpRes.json();
  assert.ok(cmp.comparison.venues.length >= 2, 'Expected >= 2 venues in comparison');
  assert.ok(cmp.comparison.dispersionBps !== null, 'Expected dispersionBps');
  console.log(
    `[8/10] GET /api/analytics/compare (hyperliquid,binance,htx BTC 15m) -> ${cmp.comparison.venues.length} venues, dispersion=${cmp.comparison.dispersionBps} bps`,
  );

  // 9. Live Hyperliquid WebSocket SSE stream
  const sseEvents = await readSseEvents(`${baseUrl}/api/stream?exchange=hyperliquid&symbol=BTC&interval=1m`, 2, 15_000);
  assert.equal(sseEvents[0]?.event, 'ready');
  assert.ok(sseEvents.length >= 2, 'Expected at least 1 live Hyperliquid bar or ctx event');
  console.log(`[9/10] GET /api/stream (hyperliquid BTC 1m WS->SSE) -> received ${sseEvents.map((e) => e.event).join(', ')}`);

  // 10. Validation rejection checks (400 Bad Request)
  const badEx = await fetch(`${baseUrl}/api/candles?exchange=unknown&symbol=BTC&interval=1m`);
  assert.equal(badEx.status, 400);
  const badInt = await fetch(`${baseUrl}/api/candles?exchange=hyperliquid&symbol=BTC&interval=99m`);
  assert.equal(badInt.status, 400);
  const badSym = await fetch(`${baseUrl}/api/candles?exchange=hyperliquid&symbol=!!!&interval=1m`);
  assert.equal(badSym.status, 400);
  const badLim = await fetch(`${baseUrl}/api/candles?exchange=hyperliquid&symbol=BTC&interval=1m&limit=999`);
  assert.equal(badLim.status, 400);
  const badCmp = await fetch(`${baseUrl}/api/analytics/compare?symbol=BTC&exchanges=hyperliquid,invalidvenue`);
  assert.equal(badCmp.status, 400);
  console.log('[10/10] Validation checks -> 5/5 rejected with HTTP 400');

  console.log('\nAll 10 live mainnet smoke checks passed.');
} finally {
  await new Promise((resolveClose) => server.close(() => resolveClose()));
}
