import type { NextApiRequest, NextApiResponse } from 'next';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { q } = req.query;
  if (typeof q !== 'string' || !q.trim()) {
    return res.status(400).json({ error: 'Missing query q' });
  }

  try {
    const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0`;
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) return res.status(r.status).json({ error: `Upstream error ${r.status}` });
    const json = await r.json();
    const out = (json?.quotes || []).map((x: any) => ({
      symbol: x.symbol,
      name: x.shortname || x.longname || x.symbol,
      exch: x.exchange || x.exchDisp,
      type: x.quoteType,
    }));
    res.setHeader('Cache-Control', 's-maxage=60');
    return res.status(200).json({ results: out });
  } catch (e) {
    console.error('Yahoo search error:', e);
    return res.status(502).json({ error: 'Failed to search Yahoo' });
  }
}


