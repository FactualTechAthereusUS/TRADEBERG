import type { NextApiRequest, NextApiResponse } from 'next';

type RawKline = [
  number, // open time (ms)
  string, // open
  string, // high
  string, // low
  string, // close
  string, // volume
  number, // close time (ms)
  string, // quote asset volume
  number, // number of trades
  string, // taker buy base asset volume
  string, // taker buy quote asset volume
  string  // ignore
];

type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { symbol, interval = '1m', limit = '500' } = req.query;
  if (typeof symbol !== 'string' || typeof interval !== 'string') {
    return res.status(400).json({ error: 'symbol and interval are required' });
  }
  const outLimit = clamp(toInt(limit, 500), 1, 10000);

  try {
    // If Binance provides this interval natively, fetch native klines with pagination so they match WS exactly
    if (binanceNativeSupported(interval)) {
      const native = await fetchBinancePaged(symbol, interval, outLimit);
      const candles = native.map(mapNativeToCandle).slice(-outLimit);
      res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=30');
      return res.status(200).json({ candles });
    }

    const minutes = intervalToMinutes(interval);
    if (!minutes) {
      return res.status(400).json({ error: `Unsupported interval: ${interval}` });
    }

    // Fallback: custom intervals not natively supported → aggregate from 1m
    const factor = Math.max(1, Math.floor(minutes));
    const need1m = clamp(outLimit * factor + 20, 10, 20000); // small headroom, cap ~20k

    // Pull recent 1m klines from Binance with pagination (Binance max per call = 1000)
    const oneMinute = await fetchBinance1mPaged(symbol, need1m);
    const oneMinuteCandles: Candle[] = oneMinute.map(mapNativeToCandle);

    // If requested interval is 1m, just trim and return
    if (minutes === 1) {
    const trimmed = oneMinuteCandles.slice(-outLimit);
      res.setHeader('Cache-Control', 's-maxage=5, stale-while-revalidate=20');
      return res.status(200).json({ candles: trimmed });
    }

    // Resample to target interval
    const aggregated = aggregate(oneMinuteCandles, minutes);
    const trimmed = aggregated.slice(-outLimit);
    res.setHeader('Cache-Control', 's-maxage=5, stale-while-revalidate=20');
    return res.status(200).json({ candles: trimmed });
  } catch (e) {
    console.error('crypto/ohlc error', e);
    return res.status(502).json({ error: 'Upstream failure' });
  }
}

function toInt(v: unknown, d: number): number {
  const n = typeof v === 'string' ? parseInt(v, 10) : d;
  return Number.isFinite(n) ? n : d;
}

function clamp(n: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, n));
}

function intervalToMinutes(i: string): number | null {
  const m = i.toLowerCase();
  if (m.endsWith('m')) return parseInt(m, 10);
  if (m === '1h' || m === '60m') return 60;
  if (m === '2h' || m === '120m') return 120;
  if (m === '4h' || m === '240m') return 240;
  if (m === '6h' || m === '360m') return 360;
  if (m === '8h' || m === '480m') return 480;
  if (m === '12h' || m === '720m') return 720;
  if (m === '1d') return 1440; // we handle via native, but keep for completeness
  if (m === '1w') return 10080; // same note
  return null;
}

async function fetchBinance(symbol: string, interval: string, limit: number, params?: { startTime?: number; endTime?: number }): Promise<RawKline[]> {
  const q: Record<string, string> = {
    symbol: encodeURIComponent(symbol),
    interval: encodeURIComponent(interval),
    limit: encodeURIComponent(String(limit)),
  };
  if (params?.startTime) q.startTime = encodeURIComponent(String(params.startTime));
  if (params?.endTime) q.endTime = encodeURIComponent(String(params.endTime));
  const qs = Object.entries(q).map(([k,v]) => `${k}=${v}`).join('&');
  const url = `https://api.binance.com/api/v3/klines?${qs}`;
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(`Binance ${interval} failed: ${r.status} ${text}`);
  }
  return (await r.json()) as RawKline[];
}

function mapNativeToCandle(k: RawKline): Candle {
  return {
    t: k[0],
    o: parseFloat(k[1]),
    h: parseFloat(k[2]),
    l: parseFloat(k[3]),
    c: parseFloat(k[4]),
    v: parseFloat(k[5] as unknown as string) || 0,
  };
}

function aggregate(candles: Candle[], minutes: number): Candle[] {
  if (!candles.length) return [];
  const bucketMs = minutes * 60 * 1000;
  const byBucket = new Map<number, Candle>();
  for (const c of candles) {
    const bucket = Math.floor(c.t / bucketMs) * bucketMs;
    const existing = byBucket.get(bucket);
    if (!existing) {
      byBucket.set(bucket, { t: bucket, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v });
    } else {
      // open stays; close overrides with latest; high/low expand
      existing.c = c.c;
      if (c.h > existing.h) existing.h = c.h;
      if (c.l < existing.l) existing.l = c.l;
      existing.v += c.v;
    }
  }
  return Array.from(byBucket.values()).sort((a, b) => a.t - b.t);
}

// Binance returns at most 1000 klines per request. Page backwards using endTime to collect ~need count.
async function fetchBinance1mPaged(symbol: string, need: number): Promise<RawKline[]> {
  const pageSize = 1000;
  const results: RawKline[][] = [];
  let remaining = need;
  let endTime = Date.now();
  let guard = 0;
  while (remaining > 0 && guard < 30) { // hard cap on 30 requests
    const take = remaining > pageSize ? pageSize : remaining;
    const page = await fetchBinance(symbol, '1m', take, { endTime });
    if (!page.length) break;
    results.push(page);
    remaining -= page.length;
    // next page ends before the first candle we just got
    endTime = page[0][0] - 1;
    guard++;
    if (page.length < take) break; // no more data older than this
  }
  // Flatten, keep ascending order
  const flat = ([] as RawKline[]).concat(...results.reverse());
  // If still more needed (older unavailable), return whatever we have
  return flat.slice(-need);
}

async function fetchBinancePaged(symbol: string, interval: string, need: number): Promise<RawKline[]> {
  const pageSize = 1000;
  const results: RawKline[][] = [];
  let remaining = need;
  let endTime = Date.now();
  let guard = 0;
  while (remaining > 0 && guard < 30) {
    const take = remaining > pageSize ? pageSize : remaining;
    const page = await fetchBinance(symbol, interval, take, { endTime });
    if (!page.length) break;
    results.push(page);
    remaining -= page.length;
    endTime = page[0][0] - 1;
    guard++;
    if (page.length < take) break;
  }
  const flat = ([] as RawKline[]).concat(...results.reverse());
  return flat.slice(-need);
}

function binanceNativeSupported(interval: string): boolean {
  const supported = new Set([
    '1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M'
  ]);
  return supported.has(interval);
}


