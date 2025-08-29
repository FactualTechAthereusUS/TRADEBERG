import type { NextApiRequest, NextApiResponse } from 'next';

// Simple Dexscreener OHLCV passthrough (polling)
// Supports: /api/dex/ohlcv?chain=solana|ethereum|bsc&address=POOL_OR_PAIR&interval=1m
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { chain = 'solana', address, interval = '1m' } = req.query;
  if (typeof address !== 'string' || typeof chain !== 'string' || typeof interval !== 'string') {
    return res.status(400).json({ error: 'Missing required params: chain, address, interval' });
  }

  try {
    // 1) Try Dexscreener
    const dsUrl = `https://api.dexscreener.com/latest/dex/candles/${encodeURIComponent(interval)}/${encodeURIComponent(chain)}/${encodeURIComponent(address)}`;
    const ds = await fetch(dsUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    let candles: any[] = [];
    if (ds.ok) {
      const json = await ds.json();
      let raw: any[] = [];
      if (Array.isArray((json as any)?.candles)) raw = (json as any).candles;
      else if (Array.isArray((json as any)?.data)) raw = (json as any).data;
      else if (Array.isArray((json as any)?.pairs) && (json as any).pairs[0]?.candles) raw = (json as any).pairs[0].candles;
      else if ((json as any)?.pair?.candles) raw = (json as any).pair.candles;
      candles = (raw || []).map((c: any) => ({
        t: Number(c.t ?? c.timestamp ?? c.time ?? c.startTime),
        o: Number(c.o ?? c.open),
        h: Number(c.h ?? c.high),
        l: Number(c.l ?? c.low),
        c: Number(c.c ?? c.close),
      })).filter((x: any) => Number.isFinite(x.o) && Number.isFinite(x.h) && Number.isFinite(x.l) && Number.isFinite(x.c) && Number.isFinite(x.t));
    }

    // 2) Fallback to GeckoTerminal if Dexscreener empty
    if (!candles.length) {
      const geckoNetwork = mapChainToGecko(chain);
      const geckoResolution = mapIntervalToGecko(interval);
      const gtUrl = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(geckoNetwork)}/pools/${encodeURIComponent(address)}/ohlcv?aggregate=1&currency=usd&limit=500&resolution=${encodeURIComponent(geckoResolution)}`;
      const gt = await fetch(gtUrl, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' } });
      if (gt.ok) {
        const g = await gt.json();
        const list: any[] = g?.data?.attributes?.ohlcv_list || [];
        candles = list.map((row: any[]) => ({
          t: Number(row[0]) * 1000,
          o: Number(row[1]),
          h: Number(row[2]),
          l: Number(row[3]),
          c: Number(row[4]),
        })).filter((x: any) => Number.isFinite(x.o));
      }
    }

    res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=30');
    return res.status(200).json({ candles: candles || [] });
  } catch (e) {
    console.error('DEX OHLCV error:', e);
    return res.status(502).json({ error: 'Failed to fetch DEX candles' });
  }
}

function mapChainToGecko(chain: string): string {
  switch (chain.toLowerCase()) {
    case 'solana': return 'solana';
    case 'ethereum': return 'ethereum';
    case 'bsc': return 'bsc';
    case 'base': return 'base';
    case 'arbitrum': return 'arbitrum';
    case 'polygon': return 'polygon_pos';
    case 'optimism': return 'optimistic-ethereum';
    default: return chain.toLowerCase();
  }
}

function mapIntervalToGecko(i: string): string {
  switch (i) {
    case '1m': return '1';
    case '5m': return '5';
    case '15m': return '15';
    case '30m': return '30';
    case '1h': return '60';
    case '4h': return '240';
    case '1d': return '1440';
    default: return '1';
  }
}


