import type { NextApiRequest, NextApiResponse } from 'next';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { symbol, interval, limit } = req.query;

  if (typeof symbol !== 'string' || typeof interval !== 'string') {
    return res.status(400).json({ error: 'Missing required params: symbol, interval' });
  }

  const safeLimit = typeof limit === 'string' ? limit : '500';

  try {
    const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=${encodeURIComponent(safeLimit)}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) {
      return res.status(r.status).json({ error: `Upstream error ${r.status}` });
    }
    const data = await r.json();
    // Minimal cache to reduce rate limits (10s)
    res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=30');
    return res.status(200).json(data);
  } catch (e) {
    console.error('Klines proxy error:', e);
    return res.status(502).json({ error: 'Failed to fetch klines from Binance' });
  }
}


