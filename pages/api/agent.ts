import type { NextApiRequest, NextApiResponse } from 'next'

// Minimal Perplexity-style agent: search → read → synthesize (JSON w/ citations)

const MAX_QUERIES = 3
const MAX_READS = 6

async function webSearch(base: string, q: string): Promise<Array<{ title: string; url: string; snippet?: string }>> {
  const r = await fetch(`${base}/api/web/search?q=${encodeURIComponent(q)}&count=10`)
  if (!r.ok) return []
  const j = await r.json()
  return j?.items || []
}

async function webRead(base: string, url: string): Promise<string> {
  const r = await fetch(`${base}/api/web/read?url=${encodeURIComponent(url)}`)
  if (!r.ok) return ''
  const j = await r.json()
  return String(j?.text || '')
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' })
  try {
    const { query, symbol } = (req.body || {}) as { query: string; symbol?: string }
    if (!query || typeof query !== 'string') return res.status(400).json({ error: 'missing_query' })

    const proto = (req.headers['x-forwarded-proto'] as string) || 'http'
    const host = req.headers.host || 'localhost:3000'
    const base = (process.env.NEXT_PUBLIC_BASE_URL && /^https?:\/\//.test(process.env.NEXT_PUBLIC_BASE_URL))
      ? process.env.NEXT_PUBLIC_BASE_URL.replace(/\/$/, '')
      : `${proto}://${host}`

    const queries: string[] = []
    if (symbol) queries.push(`${symbol} stock analysis today`)
    queries.push(query)
    if (symbol) queries.push(`${symbol} news today`)

    const steps: any[] = []
    const seen = new Set<string>()
    const candidates: Array<{ title: string; url: string; snippet?: string; text?: string }> = []

    for (const q of queries.slice(0, MAX_QUERIES)) {
      const t0 = Date.now()
      const results = await webSearch(base, q)
      const dt = Date.now() - t0
      steps.push({ action: 'search', query: q, resultCount: results.length, durationMs: dt })
      for (const it of results) {
        if (!it?.url || seen.has(it.url)) continue
        seen.add(it.url)
        candidates.push({ title: it.title, url: it.url, snippet: it.snippet })
        if (candidates.length >= 20) break
      }
      if (candidates.length >= 20) break
    }

    const reads: Array<{ url: string; text: string }> = []
    for (const c of candidates.slice(0, MAX_READS)) {
      const t0 = Date.now()
      const text = await webRead(base, c.url)
      const dt = Date.now() - t0
      steps.push({ action: 'read', url: c.url, chars: text.length, durationMs: dt })
      reads.push({ url: c.url, text })
    }

    // Synthesize with OpenAI using strict JSON
    const sys = {
      role: 'system',
      content: `Answer with strict JSON. Schema: {"answer":string,"bullets":string[],"sources":[{"title":string,"url":string,"snippet":string}],"steps":[{"action":string,"query?":string,"url?":string,"resultCount?":number,"durationMs":number}]}. Cite only from provided sources.`
    }
    const usr = {
      role: 'user',
      content: `Query: ${query}${symbol ? `\nSymbol: ${symbol}` : ''}\n\nSources:\n${candidates.map((c, i)=>`[${i+1}] ${c.title}\n${c.url}\n${c.snippet||''}`).join('\n\n')}`
    }
    const call = async (model: string) => {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 30000)
      try {
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
          body: JSON.stringify({ model, messages: [sys as any, usr as any], response_format: { type: 'json_object' }, temperature: 0 }),
          signal: controller.signal,
        })
        clearTimeout(timer)
        return resp
      } catch (e) {
        clearTimeout(timer)
        throw e
      }
    }

    const primary = process.env.OPENAI_CHAT_MODEL || 'gpt-4o'
    let resp = await call(primary)
    if (!resp.ok) {
      // fallback to gpt-4o
      resp = await call('gpt-4o')
    }
    if (!resp.ok) {
      // graceful fallback summary from search results
      const summary = candidates.slice(0, 5).map((c, i) => `- ${c.title} — ${c.url}`).join('\n')
      return res.status(200).json({
        answer: summary ? 'Sources gathered. Model unavailable; listing top sources.' : 'No sources found.',
        bullets: [],
        sources: candidates.slice(0, 6),
        steps,
        debug: { primary, status: resp.status }
      })
    }
    const j = await resp.json()
    let payload: any = {}
    try { payload = JSON.parse(j.choices?.[0]?.message?.content || '{}') } catch { payload = {} }
    payload.steps = steps
    payload.sources = (payload.sources || candidates.slice(0, 6))
    res.status(200).json(payload)
  } catch (e: any) {
    res.status(500).json({ error: 'failed', message: e?.message || String(e) })
  }
}


