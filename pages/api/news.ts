import type { NextApiRequest, NextApiResponse } from 'next'

type NormalizedNews = {
  id: string
  symbol?: string
  title: string
  url: string
  source?: string
  publishedAt: string
  summary?: string
}

const EODHD_BASE = 'https://eodhd.com/api'

function buildEodhdUrl(params: { symbol?: string; s?: string; from?: string; to?: string; limit?: number; offset?: number }) {
  // EODHD news endpoint variations:
  // 1) /news?s=AAPL.US&api_token=...&limit=50
  // 2) /news?s=US&from=YYYY-MM-DD&to=YYYY-MM-DD
  // We will accept either `symbol` or generic `s` passthrough
  const token = process.env.EODHD_API_TOKEN || process.env.EODHD_API_KEY || process.env.EODHD_KEY || '68dd8042907e02.78147486'
  const q = new URLSearchParams()
  if (params.symbol) q.set('s', params.symbol)
  if (params.s) q.set('s', params.s)
  // Default to US market news if no symbol specified
  if (!q.has('s')) q.set('s', 'US')
  if (params.from) q.set('from', params.from)
  if (params.to) q.set('to', params.to)
  q.set('limit', String(params.limit ?? 50))
  if (params.offset) q.set('offset', String(params.offset))
  q.set('api_token', token)
  q.set('fmt', 'json')
  return `${EODHD_BASE}/news?${q.toString()}`
}

function normalize(items: any[]): NormalizedNews[] {
  return (items || []).map((it) => {
    const published = it?.date || it?.published_at || it?.published || it?.time || it?.timestamp
    return {
      id: String(it?.id || it?.url || it?.title || Math.random()),
      symbol: it?.symbols?.[0]?.code || it?.code || it?.symbol,
      title: it?.title || it?.headline || 'Untitled',
      url: it?.link || it?.url || '#',
      source: it?.source || it?.publisher || undefined,
      publishedAt: published ? new Date(published).toISOString() : new Date().toISOString(),
      summary: it?.summary || it?.description || undefined,
    }
  })
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const { symbol, s, from, to, limit, offset } = req.query
    const url = buildEodhdUrl({
      symbol: typeof symbol === 'string' ? symbol : undefined,
      s: typeof s === 'string' ? s : undefined,
      from: typeof from === 'string' ? from : undefined,
      to: typeof to === 'string' ? to : undefined,
      limit: typeof limit === 'string' ? parseInt(limit) : undefined,
      offset: typeof offset === 'string' ? parseInt(offset) : undefined,
    })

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
    const items = Array.isArray(data) ? data : data?.news || data?.items || []

    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300')
    res.status(200).json({ provider: 'eodhd', items: normalize(items) })
  } catch (e: any) {
    res.status(500).json({ error: 'failed', message: e?.message || String(e) })
  }
}


