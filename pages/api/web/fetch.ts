import type { NextApiRequest, NextApiResponse } from 'next'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const url = String(req.query.url || '')
    if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'invalid_url' })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    const r = await fetch(url, { redirect: 'follow', signal: controller.signal, headers: { 'user-agent': 'Mozilla/5.0 Tradeberg Fetch' } })
    clearTimeout(timer)
    const contentType = r.headers.get('content-type') || ''
    const status = r.status
    let body: any = ''
    if (/application\/json|text\//i.test(contentType)) {
      try { body = await r.text() } catch { body = '' }
    } else {
      body = ''
    }
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300')
    return res.status(200).json({ status, headers: Object.fromEntries(r.headers as any), contentType, body })
  } catch (e: any) {
    return res.status(500).json({ error: 'failed', message: e?.message || String(e) })
  }
}


