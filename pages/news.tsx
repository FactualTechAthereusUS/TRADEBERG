import React, { useEffect, useMemo, useRef, useState } from 'react'
import Head from 'next/head'
import { AnimatePresence, motion } from 'framer-motion'
import ChatSidebar from '../components/ChatSidebar'

type NewsItem = {
  id: string
  symbol?: string
  title: string
  url: string
  source?: string
  publishedAt: string
  summary?: string
}

export default function NewsPage() {
  const [isChatOpen, setIsChatOpen] = useState(true)
  const [isMobile, setIsMobile] = useState(true)
  const [sidebarWidth, setSidebarWidth] = useState<number>(384)
  const [query, setQuery] = useState<string>('')
  const [symbol, setSymbol] = useState<string>('')
  const [from, setFrom] = useState<string>('')
  const [to, setTo] = useState<string>('')
  const [limit, setLimit] = useState<number>(50)
  const [loading, setLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [items, setItems] = useState<NewsItem[]>([])
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [isPaletteOpen, setIsPaletteOpen] = useState<boolean>(false)
  const [paletteQuery, setPaletteQuery] = useState<string>('')
  const [paletteResults, setPaletteResults] = useState<Array<{ code: string; name?: string; exchange?: string; country?: string; type?: string }>>([])
  const paletteInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const check = () => setIsMobile(typeof window !== 'undefined' ? window.innerWidth < 1024 : true)
    check()
    const onResize = () => requestAnimationFrame(check)
    window.addEventListener('resize', onResize)
    try {
      const saved = localStorage.getItem('kg_sidebar_width')
      if (saved) setSidebarWidth(Math.max(300, Math.min(640, parseInt(saved))))
    } catch {}
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const fetchNews = async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (symbol.trim()) params.set('symbol', symbol.trim())
      if (from.trim()) params.set('from', from.trim())
      if (to.trim()) params.set('to', to.trim())
      if (limit) params.set('limit', String(limit))
      const r = await fetch(`/api/news?${params.toString()}`)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j = await r.json()
      const arr = (j?.items || []) as NewsItem[]
      const filtered = query.trim()
        ? arr.filter((x) =>
            (x.title || '').toLowerCase().includes(query.toLowerCase()) ||
            (x.summary || '').toLowerCase().includes(query.toLowerCase())
          )
        : arr
      setItems(filtered)
    } catch (e: any) {
      setError(e?.message || 'Failed to load news')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // initial load
    fetchNews()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Command palette search (debounced)
  useEffect(() => {
    let t: number | undefined
    if (isPaletteOpen && paletteQuery.trim().length >= 2) {
      t = window.setTimeout(async () => {
        try {
          const r = await fetch(`/api/news/search?q=${encodeURIComponent(paletteQuery.trim())}`)
          const j = await r.json()
          setPaletteResults(j?.items || [])
        } catch {
          setPaletteResults([])
        }
      }, 200)
    } else {
      setPaletteResults([])
    }
    return () => { if (t) window.clearTimeout(t) }
  }, [isPaletteOpen, paletteQuery])

  // Global hotkeys: Cmd/Ctrl+K or '/' to open palette
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const isTyping = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || (target as any).isContentEditable)
      // Cmd/Ctrl+K
      if ((e.key.toLowerCase() === 'k') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setIsPaletteOpen(true)
        setTimeout(() => { try { paletteInputRef.current?.focus() } catch {} }, 0)
        return
      }
      // Quick '/' when not typing
      if (e.key === '/' && !isTyping) {
        e.preventDefault()
        setIsPaletteOpen(true)
        setTimeout(() => { try { paletteInputRef.current?.focus() } catch {} }, 0)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const grouped = useMemo(() => {
    const map: Record<string, NewsItem[]> = {}
    for (const it of items) {
      const d = new Date(it.publishedAt)
      const key = isNaN(d.getTime()) ? 'Unknown' : d.toISOString().slice(0, 10)
      if (!map[key]) map[key] = []
      map[key].push(it)
    }
    const keys = Object.keys(map).sort((a, b) => (a > b ? -1 : 1))
    return keys.map((k) => ({ date: k, items: map[k].sort((a, b) => (a.publishedAt > b.publishedAt ? -1 : 1)) }))
  }, [items])

  // Subscribe to live updates via SSE
  useEffect(() => {
    const params = new URLSearchParams()
    if (symbol.trim()) params.set('symbols', symbol.trim())
    const es = new EventSource(`/api/news/stream?${params.toString()}`)
    es.addEventListener('news', (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as { items: NewsItem[] }
        if (Array.isArray(data.items) && data.items.length) {
          // Merge, dedupe by id|url|title
          setItems((prev) => {
            const byKey = new Map<string, NewsItem>()
            const all = [...data.items, ...prev]
            for (const it of all) {
              const key = (it.id || it.url || it.title) + '|' + (it.symbol || '')
              if (!byKey.has(key)) byKey.set(key, it)
            }
            return Array.from(byKey.values()).sort((a, b) => (a.publishedAt > b.publishedAt ? -1 : 1))
          })
        }
      } catch {}
    })
    es.addEventListener('error', () => {
      // silently ignore; EventSource will retry
    })
    return () => { try { es.close() } catch {} }
  }, [symbol])

  const toggleChat = () => setIsChatOpen((v) => !v)

  return (
    <>
      <Head>
        <title>News - Tradeberg</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
      </Head>
      <div
        ref={containerRef}
        className="min-h-screen bg-notion-bg text-notion-text font-inter overflow-hidden"
      >
        <div
          className="relative h-screen min-w-0 select-none grid"
          style={!isMobile ? { gridTemplateColumns: isChatOpen ? `minmax(0,1fr) ${sidebarWidth}px` : 'minmax(0,1fr) 0px' } : { gridTemplateColumns: 'minmax(0,1fr)' }}
        >
          {/* Left: News panel */}
          <div className="flex flex-col min-w-0">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 bg-black/70 backdrop-blur-sm sticky top-0 z-10">
              <div className="flex items-center gap-2">
                <button
                  onClick={toggleChat}
                  className="bg-black bg-opacity-80 border border-neutral-600 hover:border-neutral-500 p-2 rounded-lg"
                  aria-label="Toggle AI Assistant"
                >
                  <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                  </svg>
                </button>
                <div className="text-white font-semibold">News</div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { setIsPaletteOpen(true); setPaletteQuery(query) } }}
                  placeholder="Search headlines or summary..."
                  className="w-64 bg-black border border-neutral-800 text-white placeholder-neutral-500 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-neutral-600 focus:border-neutral-600"
                />
                <button
                  onClick={() => { setIsPaletteOpen(true); setPaletteQuery(query) }}
                  className="bg-neutral-800 hover:bg-neutral-700 text-white rounded-md px-3 py-2 text-sm border border-neutral-700"
                >
                  Search
                </button>
              </div>
            </div>

            {/* Filters */}
            <div className="px-4 py-3 border-b border-neutral-800 bg-black/60 backdrop-blur-sm flex items-center gap-2">
              <input
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                onFocus={() => { setIsPaletteOpen(true); setPaletteQuery(symbol); setTimeout(() => { try { paletteInputRef.current?.focus() } catch {} }, 0) }}
                onClick={() => { setIsPaletteOpen(true); setPaletteQuery(symbol); setTimeout(() => { try { paletteInputRef.current?.focus() } catch {} }, 0) }}
                onKeyDown={(e) => { if (!isPaletteOpen) { setIsPaletteOpen(true); setPaletteQuery(symbol + (e.key.length === 1 ? e.key : '')); setTimeout(() => { try { paletteInputRef.current?.focus() } catch {} }, 0); e.preventDefault() } }}
                placeholder="Symbol (e.g., AAPL.US, TSLA.US)"
                className="w-56 bg-black border border-neutral-800 text-white placeholder-neutral-500 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-neutral-600 focus:border-neutral-600"
              />
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="bg-black border border-neutral-800 text-white rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-neutral-600 focus:border-neutral-600"
              />
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="bg-black border border-neutral-800 text-white rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-neutral-600 focus:border-neutral-600"
              />
              <select
                value={limit}
                onChange={(e) => setLimit(parseInt(e.target.value))}
                className="bg-black border border-neutral-800 text-white rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-neutral-600 focus:border-neutral-600"
              >
                {[25, 50, 100, 200].map((n) => (
                  <option key={n} value={n}>{n} items</option>
                ))}
              </select>
              <button
                onClick={fetchNews}
                className="ml-auto bg-neutral-800 hover:bg-neutral-700 text-white rounded-md px-3 py-2 text-sm border border-neutral-700"
              >
                Refresh
              </button>
              <button
                onClick={() => { setIsPaletteOpen(true); setPaletteQuery('') }}
                className="bg-neutral-800 hover:bg-neutral-700 text-white rounded-md px-3 py-2 text-sm border border-neutral-700"
              >
                Search
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-6 bg-black">
              {loading && (
                <div className="text-neutral-400">Loading news…</div>
              )}
              {error && (
                <div className="text-red-400">{error}</div>
              )}
              {!loading && !error && grouped.map((g) => (
                <div key={g.date} className="space-y-3">
                  <div className="text-xs uppercase tracking-wider text-neutral-500">{g.date}</div>
                  <div className="space-y-3">
                    {g.items.map((n) => (
                      <a
                        key={n.id}
                        href={n.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block rounded-xl border border-neutral-800 bg-black hover:bg-neutral-900 p-4"
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div className="text-white font-medium truncate">{n.title}</div>
                          <div className="text-[11px] text-neutral-500 whitespace-nowrap">{new Date(n.publishedAt).toLocaleString()}</div>
                        </div>
                        {n.summary && (
                          <div className="text-sm text-neutral-300 mt-2 line-clamp-3" style={{ display: '-webkit-box', WebkitLineClamp: 3 as any, WebkitBoxOrient: 'vertical' as any, overflow: 'hidden' }}>
                            {n.summary}
                          </div>
                        )}
                        <div className="mt-2 text-xs text-neutral-500 flex items-center gap-3">
                          {n.symbol && <span className="px-1.5 py-0.5 rounded bg-neutral-900 border border-neutral-800 text-neutral-300">{n.symbol}</span>}
                          {n.source && <span className="text-neutral-500">{n.source}</span>}
                        </div>
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Chat sidebar */}
          <AnimatePresence mode="wait">
            {isChatOpen && (
              <div className="relative z-30 flex-shrink-0">
                <ChatSidebar isOpen={true} onClose={() => setIsChatOpen(false)} />
              </div>
            )}
          </AnimatePresence>

          {/* Desktop drag handle */}
          {!isMobile && isChatOpen && (
            <div
              onPointerDown={(e) => {
                const container = containerRef.current
                if (!container) return
                e.preventDefault()
                try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch {}
                const rect = container.getBoundingClientRect()
                const total = rect.width
                const minSidebar = 300
                const minMain = 400
                const onMove = (ev: PointerEvent) => {
                  let proposed = rect.right - ev.clientX
                  proposed = Math.max(minSidebar, Math.min(total - minMain, proposed))
                  setSidebarWidth(proposed)
                  try { window.dispatchEvent(new Event('resize')) } catch {}
                }
                const onUp = () => {
                  try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId) } catch {}
                  window.removeEventListener('pointermove', onMove as any)
                  window.removeEventListener('pointerup', onUp as any)
                  try { localStorage.setItem('kg_sidebar_width', String(sidebarWidth)) } catch {}
                }
                window.addEventListener('pointermove', onMove as any)
                window.addEventListener('pointerup', onUp as any)
              }}
              className="absolute top-0 bottom-0 w-2 cursor-col-resize bg-neutral-900/40 hover:bg-neutral-700/60 rounded-sm"
              style={{ right: `${sidebarWidth}px`, zIndex: 40 }}
            />
          )}
        </div>

        {/* Command Palette */}
        <AnimatePresence>
          {isPaletteOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center p-4"
              onClick={() => setIsPaletteOpen(false)}
            >
              <motion.div
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 10, opacity: 0 }}
                className="w-full max-w-2xl bg-black border border-neutral-800 rounded-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="p-3 border-b border-neutral-800">
                  <input
                    autoFocus
                    value={paletteQuery}
                    onChange={(e) => setPaletteQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Escape') setIsPaletteOpen(false) }}
                    placeholder="Search symbol… (e.g., AAPL, TSLA, NVDA)"
                    ref={paletteInputRef}
                    className="w-full bg-black border border-neutral-800 text-white placeholder-neutral-500 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-neutral-600 focus:border-neutral-600"
                  />
                </div>
                <div className="max-h-[60vh] overflow-y-auto">
                  <div className="px-2 py-2 text-[10px] uppercase tracking-wider text-neutral-500">Symbols</div>
                  {paletteResults.map((r) => (
                    <button
                      key={`${r.code}`}
                      onClick={() => {
                        setSymbol(r.code)
                        setIsPaletteOpen(false)
                        fetchNews()
                      }}
                      className="w-full flex items-center justify-between px-4 py-2 hover:bg-neutral-900 text-left"
                    >
                      <div>
                        <div className="text-white text-sm font-medium">{r.code}</div>
                        {r.name && <div className="text-xs text-neutral-500">{r.name}</div>}
                      </div>
                      {(r.exchange || r.type) && (
                        <span className="text-[11px] text-neutral-500">
                          {r.exchange}{r.exchange && r.type ? ' · ' : ''}{r.type}
                        </span>
                      )}
                    </button>
                  ))}
                  {!paletteResults.length && (
                    <div className="px-4 py-6 text-sm text-neutral-500">Type to search EODHD symbols…</div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  )
}


