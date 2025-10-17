import type { NextApiRequest, NextApiResponse } from 'next'

type SearchItem = {
  code: string
  name?: string
  exchange?: string
  country?: string
  type?: string
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const { q } = req.query
    const query = typeof q === 'string' ? q.trim() : ''
    if (!query) {
      res.status(200).json({ items: [] })
      return
    }
    const token = process.env.EODHD_API_TOKEN || process.env.EODHD_API_KEY || process.env.EODHD_KEY || '68dd8042907e02.78147486'
    const url = `https://eodhd.com/api/search/${encodeURIComponent(query)}?api_token=${encodeURIComponent(token)}&fmt=json`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    const r = await fetch(url, { signal: controller.signal })
    clearTimeout(timer)
    if (!r.ok) {
      const text = await r.text().catch(() => '')
      res.status(r.status).json({ error: 'upstream_error', detail: text })
      return
    }
    const data = await r.json()
    const items: SearchItem[] = (Array.isArray(data) ? data : []).map((d: any) => ({
      code: d?.Code || d?.code || d?.Ticker || d?.ticker || d?.Symbol || d?.symbol,
      name: d?.Name || d?.name || d?.Title || d?.title,
      exchange: d?.Exchange || d?.exchange,
      country: d?.Country || d?.country,
      type: d?.Type || d?.type,
    })).filter((x: SearchItem) => !!x.code)
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=120')
    res.status(200).json({ provider: 'eodhd', items })
  } catch (e: any) {
    res.status(500).json({ error: 'failed', message: e?.message || String(e) })
  }
}


