import type { NextApiRequest, NextApiResponse } from 'next';

// Simple proxy to embed filing HTML/PDF safely and avoid CORS. Only allows http(s) to SEC or sec-api.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const url = (req.query.url as string) || '';
    if (!url || !/^https?:\/\//i.test(url)) {
      res.status(400).json({ error: 'Invalid url' });
      return;
    }
    const allow = [/sec\.gov/i, /sec-api\.io/i, /edgar/i];
    if (!allow.some(r => r.test(url))) {
      res.status(400).json({ error: 'URL not allowed' });
      return;
    }

    const upstream = await fetch(url, { headers: { 'User-Agent': process.env.SEC_USER_AGENT || 'filings-viewer' } });
    if (!upstream.ok) {
      res.status(upstream.status).end();
      return;
    }

    // Pass-through content type; set embedding headers
    const ct = upstream.headers.get('content-type') || 'text/html; charset=utf-8';
    res.setHeader('Content-Type', ct);
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=3600');

    const body = Buffer.from(await upstream.arrayBuffer());
    res.status(200).send(body);
  } catch (e: any) {
    res.status(500).json({ error: 'Proxy failure', message: e?.message || 'unknown' });
  }
}




