import type { NextApiRequest, NextApiResponse } from 'next'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const url = String(req.query.url || '')
    if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'invalid_url' })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 20000)
    const r = await fetch(url, { redirect: 'follow', signal: controller.signal, headers: { 'user-agent': 'Mozilla/5.0 Tradeberg PDF' } })
    clearTimeout(timer)
    if (!r.ok) {
      const t = await r.text().catch(() => '')
      return res.status(r.status).json({ error: 'upstream', detail: t })
    }
    const buf = Buffer.from(await r.arrayBuffer())
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/pdf')
    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800')
    res.status(200).send(buf)
  } catch (e: any) {
    return res.status(500).json({ error: 'failed', message: e?.message || String(e) })
  }
}


