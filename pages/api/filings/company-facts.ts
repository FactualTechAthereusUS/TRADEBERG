import type { NextApiRequest, NextApiResponse } from 'next';

// Proxy to SEC companyfacts API; requires SEC_USER_AGENT
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') { res.status(405).json({ error: 'Method not allowed' }); return; }
  try {
    const cik = (req.query.cik as string || '').padStart(10, '0');
    if (!cik) { res.status(400).json({ error: 'Missing cik' }); return; }
    const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`;
    const r = await fetch(url, { headers: { 'User-Agent': process.env.SEC_USER_AGENT || 'filings-viewer' } });
    if (!r.ok) { res.status(r.status).end(); return; }
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=21600');
    res.status(200).send(Buffer.from(await r.arrayBuffer()));
  } catch (e: any) {
    res.status(500).json({ error: 'company-facts proxy failed', message: e?.message || 'unknown' });
  }
}




