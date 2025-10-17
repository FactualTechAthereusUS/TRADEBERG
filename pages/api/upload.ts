import type { NextApiRequest, NextApiResponse } from 'next'
import * as F from 'formidable'
import fs from 'fs'
import path from 'path'

export const config = { api: { bodyParser: false } }

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' })
  try {
    const uploadDir = path.join(process.cwd(), 'public', 'uploads')
    try { fs.mkdirSync(uploadDir, { recursive: true }) } catch {}
    // Support different module shapes across formidable versions/builds
    const anyF: any = F as any
    const factory = typeof anyF === 'function'
      ? anyF
      : (typeof anyF?.default === 'function' ? anyF.default : ((opts: any) => new anyF.IncomingForm(opts)))
    const form = factory({ multiples: true, uploadDir, keepExtensions: true })
    const files: Array<{ name: string; url: string; type: string; size: number }> = []
    await new Promise<void>((resolve, reject) => {
      form.parse(req as any, (err: any, fields: any, f: any) => {
        if (err) return reject(err)
        const list = Object.values(f || {}) as any[]
        for (const item of list) {
          const arr = Array.isArray(item) ? item : [item]
          for (const it of arr) {
            const p = String(it.filepath || it.path || '')
            const filename = path.basename(p)
            const url = `/uploads/${filename}`
            files.push({ name: it.originalFilename || filename, url, type: it.mimetype || 'application/octet-stream', size: Number(it.size||0) })
          }
        }
        resolve()
      })
    })
    return res.status(200).json({ files })
  } catch (e: any) {
    return res.status(500).json({ error: 'failed', message: e?.message || String(e) })
  }
}


