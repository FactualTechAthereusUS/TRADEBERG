import type { NextApiRequest, NextApiResponse } from 'next'

function strip(html: string): string {
  try {
    // naive readability-lite: remove scripts/styles and tags, keep text
    const withoutScripts = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
    const withoutTags = withoutScripts.replace(/<[^>]+>/g, ' ')
    return withoutTags.replace(/\s+/g, ' ').trim()
  } catch { return '' }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const url = String(req.query.url || '')
    if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'invalid_url' })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    const r = await fetch(url, { redirect: 'follow', signal: controller.signal, headers: { 'user-agent': 'Mozilla/5.0 Tradeberg Read' } })
    clearTimeout(timer)
    const contentType = r.headers.get('content-type') || ''
    const status = r.status
    const html = await r.text()
    const text = /html/i.test(contentType) ? strip(html) : html
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600')
    return res.status(200).json({ status, contentType, text })
  } catch (e: any) {
    return res.status(500).json({ error: 'failed', message: e?.message || String(e) })
  }
}


