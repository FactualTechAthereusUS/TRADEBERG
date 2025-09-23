import type { NextApiRequest, NextApiResponse } from 'next';

// Map UI intervals to Yahoo's supported interval/range with MAX history per granularity
// Known Yahoo limits:
// - 1m: up to 7d
// - 2m/5m/15m/30m/60m/90m: up to ~60d
// - 1d/1wk/1mo: decades (use range=max)
function mapInterval(i: string): { range: string; interval: string } {
  switch (i) {
    case '1m': return { range: '7d', interval: '1m' };
    case '3m': return { range: '60d', interval: '2m' }; // closest higher-res supported
    case '5m': return { range: '60d', interval: '5m' };
    case '15m': return { range: '60d', interval: '15m' };
    case '30m': return { range: '60d', interval: '30m' };
    case '1h': return { range: '60d', interval: '60m' };
    case '2h': return { range: '60d', interval: '60m' }; // Yahoo lacks 2h; approximate with 60m
    case '4h': return { range: '60d', interval: '60m' }; // Yahoo lacks 4h; approximate with 60m
    case '1d': return { range: 'max', interval: '1d' };
    case '1w': return { range: 'max', interval: '1wk' };
    default: return { range: 'max', interval: '1d' };
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { symbol, interval, last } = req.query;
  if (typeof symbol !== 'string' || typeof interval !== 'string') {
    return res.status(400).json({ error: 'Missing required params: symbol, interval' });
  }

  const { range, interval: yInterval } = mapInterval(interval);

  try {
    const buildUrl = (host: string) => `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(yInterval)}&includePrePost=true&events=div%2Csplit`;

    const controller = new AbortController();
    const timeoutMs = 25000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    // First try query1 with IPv4 preference via global config; on failure, retry query2
    const doFetch = async (host: string) => {
      return fetch(buildUrl(host), {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
      });
    };

    let r = await doFetch('query1.finance.yahoo.com');
    if (!r.ok) {
      // retry on alternate edge
      r = await doFetch('query2.finance.yahoo.com');
    }
    clearTimeout(timer);

    if (!r.ok) {
      return res.status(r.status).json({ error: `Upstream error ${r.status}`, provider: 'yahoo' });
    }
    const json = await r.json();
    const result = json?.chart?.result?.[0];
    const timestamps: number[] = result?.timestamp || [];
    const o = result?.indicators?.quote?.[0]?.open || [];
    const h = result?.indicators?.quote?.[0]?.high || [];
    const l = result?.indicators?.quote?.[0]?.low || [];
    const c = result?.indicators?.quote?.[0]?.close || [];

    const candles = timestamps.map((t, idx) => ({
      t: t * 1000,
      o: Number(o[idx]),
      h: Number(h[idx]),
      l: Number(l[idx]),
      c: Number(c[idx]),
    })).filter(x => Number.isFinite(x.o) && Number.isFinite(x.h) && Number.isFinite(x.l) && Number.isFinite(x.c));

    const sliced = typeof last === 'string' ? candles.slice(-parseInt(last)) : candles;
    res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=30');
    return res.status(200).json({ candles: sliced });
  } catch (e: any) {
    const isAbort = e?.name === 'AbortError';
    console.error('Yahoo chart proxy error:', e);
    return res.status(502).json({ error: 'Failed to fetch chart from Yahoo', provider: 'yahoo', reason: isAbort ? 'timeout' : 'network' });
  }
}


