import type { NextApiRequest, NextApiResponse } from 'next'

type Item = { title: string; url: string; snippet?: string }

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const q = String(req.query.q || '').trim()
    const site = typeof req.query.site === 'string' ? req.query.site : ''
    const count = Math.min(parseInt(String(req.query.count || '6')) || 6, 20)
    const freshness = typeof req.query.freshness === 'string' ? req.query.freshness : '' // d7,d30 etc
    if (!q) return res.status(400).json({ error: 'missing_query' })

    const BRAVE = process.env.BRAVE_API_KEY
    const SERP = process.env.SERPAPI_KEY

    const params = new URLSearchParams({ q: site ? `site:${site} ${q}` : q, count: String(count) })
    if (freshness) params.set('freshness', freshness)

    let items: Item[] = []
    if (BRAVE) {
      const url = `https://api.search.brave.com/res/v1/web/search?${params.toString()}`
      const r = await fetch(url, { headers: { 'x-subscription-token': BRAVE } })
      if (!r.ok) {
        const t = await r.text().catch(() => '')
        return res.status(r.status).json({ error: 'brave_upstream', detail: t })
      }
      const j = await r.json()
      const web = j?.web?.results || []
      items = web.map((w: any) => ({ title: w?.title, url: w?.url, snippet: w?.description }))
      res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300')
      return res.status(200).json({ provider: 'brave', query: q, items })
    }

    if (SERP) {
      const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(site ? `site:${site} ${q}` : q)}&num=${count}&api_key=${encodeURIComponent(SERP)}`
      const r = await fetch(url)
      if (!r.ok) {
        const t = await r.text().catch(() => '')
        return res.status(r.status).json({ error: 'serpapi_upstream', detail: t })
      }
      const j = await r.json()
      const results = j?.organic_results || []
      items = results.map((r: any) => ({ title: r?.title, url: r?.link, snippet: r?.snippet }))
      res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300')
      return res.status(200).json({ provider: 'serpapi', query: q, items })
    }

    return res.status(501).json({ error: 'no_search_provider', message: 'Set BRAVE_API_KEY or SERPAPI_KEY' })
  } catch (e: any) {
    return res.status(500).json({ error: 'failed', message: e?.message || String(e) })
  }
}


