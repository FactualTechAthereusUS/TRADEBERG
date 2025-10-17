import type { NextApiRequest, NextApiResponse } from 'next'

export const config = {
  api: {
    bodyParser: false,
  },
}

type Item = {
  id: string
  url?: string
  title: string
  source?: string
  publishedAt: string
  symbol?: string
  summary?: string
}

function normalize(items: any[]): Item[] {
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

async function fetchPage(params: URLSearchParams, signal: AbortSignal) {
  const token = process.env.EODHD_API_TOKEN || process.env.EODHD_API_KEY || process.env.EODHD_KEY || '68dd8042907e02.78147486'
  const p = new URLSearchParams(params)
  if (!p.has('s')) p.set('s', 'US')
  if (!p.has('limit')) p.set('limit', '50')
  p.set('api_token', token)
  p.set('fmt', 'json')
  const url = `https://eodhd.com/api/news?${p.toString()}`
  const r = await fetch(url, { signal })
  if (!r.ok) throw new Error(`upstream ${r.status}`)
  const j = await r.json()
  const items = Array.isArray(j) ? j : j?.items || j?.news || []
  return normalize(items)
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders?.()

  const { symbols, s, from, to, limit } = req.query
  const baseParams = new URLSearchParams()
  if (typeof s === 'string' && s) baseParams.set('s', s)
  if (typeof from === 'string' && from) baseParams.set('from', from)
  if (typeof to === 'string' && to) baseParams.set('to', to)
  if (typeof limit === 'string' && limit) baseParams.set('limit', limit)

  const symbolList = typeof symbols === 'string' && symbols ? symbols.split(',').map(x => x.trim()).filter(Boolean) : []

  const seen = new Set<string>()
  let alive = true
  req.on('close', () => { alive = false })

  const pollOnce = async () => {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15000)
      if (symbolList.length === 0) {
        const items = await fetchPage(baseParams, controller.signal)
        clearTimeout(timer)
        const fresh = items.filter((x) => {
          const key = x.id || x.url || x.title
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        if (fresh.length) {
          res.write(`event: news\n`)
          res.write(`data: ${JSON.stringify({ items: fresh })}\n\n`)
        }
      } else {
        for (const sym of symbolList) {
          const p = new URLSearchParams(baseParams)
          p.set('s', sym)
          const items = await fetchPage(p, controller.signal)
          const fresh = items.filter((x) => {
            const key = (x.id || x.url || x.title) + '|' + (sym || '')
            if (seen.has(key)) return false
            seen.add(key)
            return true
          })
          if (fresh.length) {
            res.write(`event: news\n`)
            res.write(`data: ${JSON.stringify({ items: fresh, symbol: sym })}\n\n`)
          }
        }
        clearTimeout(timer)
      }
    } catch (e) {
      res.write(`event: error\n`)
      res.write(`data: ${JSON.stringify({ message: (e as any)?.message || 'poll_error' })}\n\n`)
    }
  }

  // Kickoff and interval
  await pollOnce()
  const intervalMs = 15000
  const interval = setInterval(() => { if (alive) pollOnce() }, intervalMs)
  req.on('close', () => { clearInterval(interval) })
}


