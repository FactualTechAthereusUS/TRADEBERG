import type { NextApiRequest, NextApiResponse } from 'next';

// Extract coarse Item sections from SEC filing HTML by heuristics; returns anchors and snippets
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') { res.status(405).json({ error: 'Method not allowed' }); return; }
  try {
    const url = req.query.url as string;
    if (!url) { res.status(400).json({ error: 'Missing url' }); return; }

    const upstream = await fetch(url.startsWith('http') ? url : `${process.env.BASE_URL || ''}${url}`);
    if (!upstream.ok) { res.status(upstream.status).end(); return; }
    const html = await upstream.text();

    const items: { id: string; title: string; start: number; snippet: string }[] = [];
    const regex = /(>\s*Item\s+([0-9]{1,2}[A-Z]?)\.?\s*([^<]{0,80})<)/gi;
    let match: RegExpExecArray | null;
    const seen = new Set<string>();
    while ((match = regex.exec(html)) !== null) {
      const label = (match[2] || '').toUpperCase();
      const titleText = `Item ${label}` + (match[3] ? ` ${match[3].trim()}` : '');
      if (seen.has(label)) continue; // first occurrence per item
      seen.add(label);
      const start = Math.max(0, match.index - 100);
      const snippet = html.slice(start, start + 200).replace(/\s+/g, ' ').trim();
      const id = `ITEM_${label.replace(/[^A-Z0-9]/g, '_')}`;
      items.push({ id, title: titleText, start, snippet });
    }

    res.status(200).json({ items });
  } catch (e: any) {
    res.status(500).json({ error: 'Section extraction failed', message: e?.message || 'unknown' });
  }
}




