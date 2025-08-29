import type { NextApiRequest, NextApiResponse } from 'next';

// Dexscreener search passthrough
// /api/dex/search?q=pepe sol
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const { q } = req.query;
  if (typeof q !== 'string' || !q.trim()) {
    return res.status(400).json({ error: 'Missing q' });
  }
  try {
    // 1) Dexscreener
    const url = `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    let pairs: any[] = [];
    if (r.ok) {
      const json = await r.json();
      pairs = (json?.pairs || []).map((p: any) => ({
        chain: p.chainId || p.chain,
        address: p.pairAddress || p.pairId || p.address,
        baseToken: p.baseToken?.symbol,
        quoteToken: p.quoteToken?.symbol,
        dexId: p.dexId,
        name: `${p.baseToken?.symbol}/${p.quoteToken?.symbol}`,
        priceUsd: p.priceUsd,
        url: p.url,
      }));
    }

    // 2) GeckoTerminal fallback for Solana emphasis
    if (pairs.length === 0) {
      const chains = ['solana', 'ethereum', 'bsc', 'arbitrum', 'base'];
      for (const chain of chains) {
        const gt = await fetch(`https://api.geckoterminal.com/api/v2/search/pools?query=${encodeURIComponent(q)}&network=${chain}`, { headers: { 'Accept': 'application/json' } });
        if (!gt.ok) continue;
        const j = await gt.json();
        const pools = j?.data || [];
        if (pools.length) {
          pairs = pools.map((it: any) => ({
            chain,
            address: it?.attributes?.address,
            baseToken: it?.attributes?.base_token_symbol,
            quoteToken: it?.attributes?.quote_token_symbol,
            dexId: it?.attributes?.dex,
            name: `${it?.attributes?.base_token_symbol}/${it?.attributes?.quote_token_symbol}`,
            priceUsd: it?.attributes?.price_in_usd,
            url: `https://www.geckoterminal.com/${chain}/pools/${it?.attributes?.address}`,
          }));
          break;
        }
      }
    }
    res.setHeader('Cache-Control', 's-maxage=60');
    return res.status(200).json({ pairs });
  } catch (e) {
    console.error('DEX search error:', e);
    return res.status(502).json({ error: 'Failed to search DEX' });
  }
}


