import React, { useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import { motion, AnimatePresence } from 'framer-motion';
import ChatSidebar from '../components/ChatSidebar';

export default function Wrapper() {
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState<number>(384);
  const layoutRef = useRef<HTMLDivElement | null>(null);
  const widgetContainerRef = useRef<HTMLDivElement | null>(null);
  const [tvSymbol, setTvSymbol] = useState<string>('NASDAQ:AAPL');
  const [tvResolution, setTvResolution] = useState<string>('15');
  const [ohlc, setOhlc] = useState<{ open: number; high: number; low: number; close: number } | null>(null);
  const [ltp, setLtp] = useState<number | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const isIframeFallbackRef = useRef<boolean>(false);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const checkMobile = () => {
      const now = Date.now();
      if (now - last < 100) return;
      last = now;
      setIsMobile(window.innerWidth < 1024);
    };

    try {
      const saved = localStorage.getItem('kg_sidebar_width');
      if (saved) setSidebarWidth(Math.max(300, Math.min(640, parseInt(saved))));
    } catch {}

    checkMobile();
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(checkMobile);
    };
    window.addEventListener('resize', onResize);

    const timer = setTimeout(() => {
      setIsLoading(false);
      if (window.innerWidth >= 1024) setIsChatOpen(true);
    }, 600);

    return () => {
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, []);

  // Mount TradingView widget (client only)
  useEffect(() => {

    const ensureScript = () => new Promise<void>((resolve, reject) => {
      if (typeof (window as any).TradingView !== 'undefined') { resolve(); return; }
      const existing = document.querySelector('script[data-tv]') as HTMLScriptElement | null;
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('tv.js failed to load')));
        return;
      }
      const s = document.createElement('script');
      s.src = 'https://s3.tradingview.com/tv.js';
      s.async = true;
      s.defer = true;
      s.setAttribute('data-tv', 'true');
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('tv.js failed to load'));
      document.head.appendChild(s);
    });

    let disposed = false;
    const waitForSize = async () => {
      for (let i = 0; i < 20; i++) {
        if (!widgetContainerRef.current) return false;
        const rect = widgetContainerRef.current.getBoundingClientRect();
        if (rect.width > 100 && rect.height > 100) return true;
        await new Promise(r => setTimeout(r, 50));
      }
      return false;
    };
    const mount = async () => {
      try {
        await ensureScript();
        console.log('[Wrapper] tv.js loaded');
        const sized = await waitForSize();
        if (!sized) {
          console.warn('[Wrapper] Container size not ready; proceeding anyway');
        }
        if (disposed || !widgetContainerRef.current) return;
        // Clear any previous instance content
        widgetContainerRef.current.innerHTML = '';
        const tv = (window as any).TradingView;
        // Use autosize to fully fill the container and remain responsive
        let widget: any;
        try {
          tv.onready?.(() => {
            try {
              widget = new tv.widget({
                autosize: true,
                symbol: 'NASDAQ:AAPL',
                interval: '15',
                timezone: 'Etc/UTC',
                theme: 'dark',
                style: '1',
                locale: 'en',
                toolbar_bg: '#1a1a1a',
                enable_publishing: false,
                allow_symbol_change: true,
                container_id: 'tv_widget_container',
                hide_side_toolbar: false,
                hide_top_toolbar: false,
                withdateranges: true,
                studies: [],
                drawings_access: { type: 'black', tools: [{ name: 'Regression Trend' }]},
                calendar: false,
                details: false,
              });
              console.log('[Wrapper] TradingView.widget initialized');
            } catch (e) {
              console.error('TradingView.widget failed:', e);
            }
          });
        } catch (e) {
          // If tv.onready not available, attempt direct construction
          try {
            widget = new tv.widget({
              autosize: true,
              symbol: 'NASDAQ:AAPL',
              interval: '15',
              timezone: 'Etc/UTC',
              theme: 'dark',
              style: '1',
              locale: 'en',
              toolbar_bg: '#1a1a1a',
              enable_publishing: false,
              allow_symbol_change: true,
              container_id: 'tv_widget_container',
              hide_side_toolbar: false,
              hide_top_toolbar: false,
              withdateranges: true,
              studies: [],
              drawings_access: { type: 'black', tools: [{ name: 'Regression Trend' }]},
              calendar: false,
              details: false,
            });
            console.log('[Wrapper] TradingView.widget direct initialized');
          } catch (err2) {
            console.error('TradingView.widget direct failed:', err2);
          }
        }

        // Defer fallback handling; see delayed check below

        (window as any).tvWidget = widget;

        // Map our timeframe strings to TV resolutions
        const mapToResolution = (tf: string): string => {
          const t = tf.toLowerCase();
          if (t === '1m') return '1';
          if (t === '3m') return '3';
          if (t === '5m') return '5';
          if (t === '15m') return '15';
          if (t === '30m') return '30';
          if (t === '1h') return '60';
          if (t === '2h') return '120';
          if (t === '4h') return '240';
          if (t === '1d') return 'D';
          if (t === '1w') return 'W';
          return '15';
        };

        // Expose minimal chart controls compatible with ChatSidebar
        const installGlobals = () => {
          const rebuildIframeUrl = (symbol: string, resolution: string) => {
            const params = new URLSearchParams({
              symbol,
              interval: resolution,
              theme: 'dark',
              style: '1',
              hide_top_toolbar: '0',
              hide_side_toolbar: '0',
              withdateranges: '1',
              allow_symbol_change: '1',
              locale: 'en',
              studies: '',
              toolbarbg: '#1a1a1a',
              enable_publishing: '0',
              autosize: '1',
              hideideas: '1',
            });
            return `https://s.tradingview.com/widgetembed/?${params.toString()}`;
          };
          const normalizeCandidatesForSymbol = (raw: string): string[] => {
            const s = (raw || '').trim().toUpperCase();
            if (!s) return [];
            // Already namespaced
            if (s.includes(':')) return [s];
            // Crypto (heuristic)
            const cryptoDefaultMap: Record<string, string> = {
              'BTC': 'BTCUSDT',
              'ETH': 'ETHUSDT',
              'SOL': 'SOLUSDT',
              'BNB': 'BNBUSDT',
              'ADA': 'ADAUSDT',
              'DOGE': 'DOGEUSDT',
              'XRP': 'XRPUSDT',
              'AVAX': 'AVAXUSDT',
              'DOT': 'DOTUSDT',
              'LINK': 'LINKUSDT',
            };
            const normalized = cryptoDefaultMap[s] || s.replace(/USD$/, 'USDT');
            if (/USDT$|USDC$/.test(normalized) || cryptoDefaultMap[s]) {
              return [
                `BINANCE:${normalized}`,
                `BYBIT:${normalized}`,
                `OKX:${normalized}`,
                normalized,
              ];
            }
            // Equities: try raw, NASDAQ, NYSE
            return [s, `NASDAQ:${s}`, `NYSE:${s}`];
          };

          const symbolMatch = (now: string, requested: string, candidate: string) => {
            const upNow = (now || '').toUpperCase();
            const req = (requested || '').toUpperCase();
            const candCore = (candidate || '').toUpperCase().split(':').pop() || '';
            const alt1 = req.replace(/USDT$/, 'USD');
            const alt2 = req.replace(/USD$/, 'USDT');
            return upNow.includes(req) || upNow.includes(candCore) || upNow.includes(alt1) || upNow.includes(alt2);
          };

          const applySymbolWithVerification = async (symbol: string) => {
            try {
              const chart = widget?.chart?.();
              if (!chart) return;
              const before = chart.symbol?.();
              const candidates = normalizeCandidatesForSymbol(symbol);
              for (const cand of candidates) {
                try {
                  chart.setSymbol(cand, () => {});
                  // wait up to ~400ms to see if it sticks
                  for (let i = 0; i < 8; i++) {
                    await new Promise(r => setTimeout(r, 50));
                    const now = chart.symbol?.();
                    if (now && symbolMatch(now, symbol, cand)) {
                      try { chart.executeActionById?.('chartReset'); } catch {}
                      try { (window as any).tvWidget?.resize?.(); } catch {}
                      return;
                    }
                  }
                } catch {}
              }
              // If nothing matched, revert
              if (before) try { chart.setSymbol(before, () => {}); } catch {}
              // HARD FALLBACK: swap to iframe embed with requested symbol
              try {
                if (widgetContainerRef.current) {
                  const container = widgetContainerRef.current;
                  container.innerHTML = '';
                  const iframe = document.createElement('iframe');
                  const curRes = chart?.resolution?.() || tvResolution;
                  iframe.src = rebuildIframeUrl(symbol, mapToResolution(curRes));
                  iframe.style.width = '100%';
                  iframe.style.height = '100%';
                  iframe.style.border = '0';
                  iframe.loading = 'eager';
                  container.appendChild(iframe);
                  iframeRef.current = iframe;
                  isIframeFallbackRef.current = true;
                  try { installGlobals(); } catch {}
                }
              } catch {}
            } catch {}
          };

          const applyResolutionWithVerification = async (interval: string) => {
            try {
              const chart = widget?.chart?.();
              if (!chart) return;
              const before = chart.resolution?.();
              const res = mapToResolution(interval);
              try { chart.setResolution(res, () => {}); } catch {}
              for (let i = 0; i < 8; i++) {
                await new Promise(r => setTimeout(r, 50));
                const now = chart.resolution?.();
                if ((now || '').toString().toUpperCase() === res.toString().toUpperCase()) {
                  try { chart.executeActionById?.('chartReset'); } catch {}
                  try { (window as any).tvWidget?.resize?.(); } catch {}
                  return;
                }
              }
              // Revert if failed
              if (before) try { chart.setResolution(before, () => {}); } catch {}
            } catch {}
          };

          // Also map common phrasing directly for 1m
          const maybeShortcuts = (value: string) => {
            const t = value.toLowerCase();
            if (t === '1' || t === '1min' || t === '1minute' || t === 'one minute' || t === 'one min') return '1m';
            return value;
          };

          const installControlsForMode = () => {
            (window as any).chartControls = {
              changePair: (symbol: string) => {
                setTvSymbol(prev => symbol || prev);
                // Prefer widget path
                if ((window as any).tvWidget && !isIframeFallbackRef.current) {
                  applySymbolWithVerification(symbol);
                } else if (isIframeFallbackRef.current && iframeRef.current) {
                  const res = (window as any).tvWidget ? (window as any).tvWidget.chart?.().resolution?.() || tvResolution : tvResolution;
                  iframeRef.current.src = rebuildIframeUrl(symbol, res);
                } else {
                  // queue until ready
                  const q = (window as any).__pendingChartCommands || [];
                  q.push(`pair:${symbol}`);
                  (window as any).__pendingChartCommands = q;
                }
                return `Switched to ${symbol}`;
              },
              changeTimeframe: (interval: string) => {
                interval = maybeShortcuts(interval);
                setTvResolution(prev => mapToResolution(interval));
                if ((window as any).tvWidget && !isIframeFallbackRef.current) {
                  applyResolutionWithVerification(interval);
                } else if (isIframeFallbackRef.current && iframeRef.current) {
                  iframeRef.current.src = rebuildIframeUrl(tvSymbol, mapToResolution(interval));
                } else {
                  const q = (window as any).__pendingChartCommands || [];
                  q.push(`timeframe:${interval}`);
                  (window as any).__pendingChartCommands = q;
                }
                return `Switched to ${interval}`;
              },
              getCurrentSettings: () => ({ pair: tvSymbol, timeframe: tvResolution }),
              openChat: () => setIsChatOpen(true),
              closeChat: () => setIsChatOpen(false),
            };
          };
          // Always install controls (works for both modes; updated on mode change)
          installControlsForMode();

          (window as any).chartAPI = {
            captureScreenshot: async (): Promise<string | null> => {
              try {
                const html2canvasModule = await import('html2canvas');
                const html2canvas: any = (html2canvasModule as any).default || html2canvasModule;
                if (!widgetContainerRef.current) return null;
                const canvas = await html2canvas(widgetContainerRef.current, {
                  backgroundColor: '#1a1a1a',
                  scale: 0.8,
                  useCORS: true,
                  allowTaint: true,
                  logging: false,
                } as any);
                return canvas.toDataURL('image/png');
              } catch (e) {
                console.error('Wrapper chart screenshot failed:', e);
                return null;
              }
            },
            captureMultiFrame: async (frames: string[]): Promise<Array<{timeframe: string; image?: string; error?: string; timestamp?: string;}>> => {
              const results: Array<{ timeframe: string; image?: string; error?: string; timestamp?: string; }> = [];
              const current = (window as any).chartControls?.getCurrentSettings?.();
              const original = current?.timeframe || tvResolution;
              for (const tf of frames) {
                try {
                  await new Promise<void>((resolve) => {
                    try { (window as any).chartControls?.changeTimeframe?.(tf); } catch {}
                    setTimeout(() => resolve(), 350);
                  });
                  const img = await (window as any).chartAPI.captureScreenshot();
                  results.push({ timeframe: tf, image: img || undefined, timestamp: new Date().toISOString() });
                } catch (err: any) {
                  results.push({ timeframe: tf, error: err?.message || 'capture_failed' });
                }
              }
              // Restore original timeframe
              try { (window as any).chartControls?.changeTimeframe?.(original); } catch {}
              return results;
            },
            getCurrentData: () => {
              try {
                return {
                  symbol: widget?.chart().symbol?.() || 'AAPL',
                  interval: widget?.chart().resolution?.() || '15',
                  timestamp: new Date().toISOString(),
                  chartAvailable: true,
                  lastTradePrice: ltp,
                  lastOhlc: ohlc,
                };
              } catch {
                return { symbol: 'AAPL', interval: '15', timestamp: new Date().toISOString(), chartAvailable: false, lastTradePrice: ltp, lastOhlc: ohlc };
              }
            },
            resizeToContainer: () => {},
            fitContent: () => {},
            resetView: () => {},
          };
        };

        try {
          widget?.onChartReady?.(() => { 
            console.log('[Wrapper] Chart ready'); 
            installGlobals();
            // Drain any pending commands queued before readiness
            try {
              const pending: string[] = (window as any).__pendingChartCommands || [];
              delete (window as any).__pendingChartCommands;
              for (const cmd of pending) {
                const [action, value] = cmd.split(':');
                if (action === 'pair') (window as any).chartControls?.changePair?.(value);
                else if (action === 'timeframe') (window as any).chartControls?.changeTimeframe?.(value);
              }
            } catch {}
          });
        } catch {
          // Fallback if onChartReady not available
          installGlobals();
        }

        // Track symbol and resolution changes for data sync
        try {
          widget?.onChartReady?.(() => {
            try {
              const chart = widget.chart();
              const updateState = () => {
                try {
                  const s = chart.symbol?.() || 'AAPL';
                  const r = chart.resolution?.() || '15';
                  setTvSymbol(s);
                  setTvResolution(r);
                } catch {}
              };
              // Initial state
              updateState();
              // Some widget builds expose these events
              try { chart.onSymbolChanged?.(updateState); } catch {}
              try { chart.onIntervalChanged?.(updateState); } catch {}
              // Poll as a fallback
              let iv = window.setInterval(updateState, 3000);
              (window as any).__tv_state_iv = iv;
            } catch {}
          });
        } catch {}

        // Rapid render check loop (~600ms) and faster fallback if not rendered
        let rendered = false;
        let frames = 0;
        const checkRender = () => {
          if (!widgetContainerRef.current || rendered || frames > 40) return;
          const container = widgetContainerRef.current;
          const rect = container.getBoundingClientRect();
          const visibleChild = Array.from(container.querySelectorAll('*')).some((el: any) => {
            try {
              const r = (el as HTMLElement).getBoundingClientRect();
              return r.width > 50 && r.height > 50;
            } catch { return false; }
          });
          if (visibleChild && rect.width > 50 && rect.height > 50) { rendered = true; return; }
          frames += 1;
          requestAnimationFrame(checkRender);
        };
        requestAnimationFrame(checkRender);

        setTimeout(() => {
          if (rendered || !widgetContainerRef.current) return;
          console.warn('[Wrapper] Widget not rendered in time; installing iframe fallback');
          const container = widgetContainerRef.current;
          container.innerHTML = '';
          const iframe = document.createElement('iframe');
          iframe.src = `https://s.tradingview.com/widgetembed/?symbol=${encodeURIComponent(tvSymbol)}&interval=${encodeURIComponent(tvResolution)}&theme=dark&style=1&hide_top_toolbar=0&hide_side_toolbar=0&withdateranges=1&allow_symbol_change=1&locale=en&studies=&toolbarbg=%231a1a1a&enable_publishing=0&autosize=1&hideideas=1`;
          iframe.style.width = '100%';
          iframe.style.height = '100%';
          iframe.style.border = '0';
          iframe.loading = 'eager';
          container.appendChild(iframe);
          iframeRef.current = iframe;
          isIframeFallbackRef.current = true;
          // Reinstall controls to enable iframe mode handlers
          try { installGlobals(); } catch {}
        }, 900);
      } catch (e) {
        console.error('TradingView widget init failed:', e);
      }
    };
    const waitForRefAndMount = () => {
      if (disposed) return;
      if (widgetContainerRef.current) { mount(); return; }
      requestAnimationFrame(waitForRefAndMount);
    };
    waitForRefAndMount();
    return () => { disposed = true; };
  }, []);

  // Resize handling: ensure widget reacts to container size changes and sidebar drags
  useEffect(() => {
    const emit = () => {
      // Only resize the widget; do NOT dispatch window 'resize' here to avoid recursion
      try { (window as any).tvWidget?.resize?.(); } catch {}
    };
    let ro1: any = null;
    let ro2: any = null;
    if (layoutRef.current) {
      // @ts-ignore
      ro1 = new ResizeObserver(() => emit());
      try { ro1.observe(layoutRef.current); } catch {}
    }
    if (widgetContainerRef.current) {
      // @ts-ignore
      ro2 = new ResizeObserver(() => emit());
      try { ro2.observe(widgetContainerRef.current); } catch {}
    }
    window.addEventListener('orientationchange', emit);
    // Avoid listening to 'resize' and dispatching from within emit to prevent call stack loops
    return () => {
      try { ro1 && ro1.disconnect && ro1.disconnect(); } catch {}
      try { ro2 && ro2.disconnect && ro2.disconnect(); } catch {}
      window.removeEventListener('orientationchange', emit);
    };
  }, []);

  // Map TV resolution to our Yahoo API interval strings
  const mapFromResolution = (res: string): string => {
    const r = (res || '').toString().toUpperCase();
    if (r === '1') return '1m';
    if (r === '3') return '3m';
    if (r === '5') return '5m';
    if (r === '15') return '15m';
    if (r === '30') return '30m';
    if (r === '60' || r === '1H') return '1h';
    if (r === '120' || r === '2H') return '2h';
    if (r === '240' || r === '4H') return '4h';
    if (r === 'D' || r === '1D') return '1d';
    if (r === 'W' || r === '1W') return '1w';
    return '15m';
  };

  // Fetch Yahoo LTP + OHLC for equities when symbol looks like a stock/ETF
  useEffect(() => {
    let aborted = false;
    const looksLikeEquity = (sym: string) => !sym.includes(':') && !sym.endsWith('USDT');
    const fetchLast = async () => {
      try {
        if (!looksLikeEquity(tvSymbol)) { setOhlc(null); setLtp(null); return; }
        const interval = mapFromResolution(tvResolution);
        const resp = await fetch(`/api/yahoo/chart?symbol=${encodeURIComponent(tvSymbol)}&interval=${encodeURIComponent(interval)}&last=1`);
        const data = await resp.json();
        const last = data?.candles?.[data.candles.length - 1];
        if (!aborted && last) {
          setOhlc({ open: last.o, high: last.h, low: last.l, close: last.c });
          setLtp(last.c);
        }
      } catch (e) {
        if (!aborted) { setOhlc(null); }
      }
    };
    fetchLast();
    const iv = window.setInterval(fetchLast, 10000);
    return () => { aborted = true; window.clearInterval(iv); };
  }, [tvSymbol, tvResolution]);

  const toggleChat = () => setIsChatOpen(v => !v);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-notion-bg flex items-center justify-center">
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center">
          <div className="loading-dots mb-4"><div></div><div></div><div></div></div>
          <p className="text-notion-text-secondary">Loading Wrapper...</p>
        </motion.div>
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>Wrapper • TradingView + Chat</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
      </Head>
      <div className="min-h-screen bg-notion-bg text-notion-text font-inter overflow-hidden">
        <div
          ref={layoutRef}
          className="relative h-screen min-w-0 select-none grid"
          style={!isMobile ? { gridTemplateColumns: isChatOpen ? `minmax(0,1fr) ${sidebarWidth}px` : 'minmax(0,1fr) 0px' } : { gridTemplateColumns: 'minmax(0,1fr)' }}
        >
          {/* Main Area with TradingView widget */}
          <motion.div 
            className="flex flex-col"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
          >
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              className="absolute top-4 right-4 z-20"
            >
              <button
                onClick={toggleChat}
                className={`bg-black bg-opacity-80 backdrop-blur-sm border border-neutral-600 hover:border-neutral-500 p-3 rounded-lg transition-all duration-200 ${
                  isChatOpen 
                    ? 'bg-neutral-700 border-neutral-500' 
                    : 'hover:bg-neutral-800'
                }`}
                aria-label="Toggle AI Assistant"
              >
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                </svg>
              </button>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.2 }}
              className="flex-1 relative min-h-0 min-w-0 overflow-hidden"
            >
              <div className="h-full relative min-w-0">
                {/* TradingView widget container */}
                <div ref={widgetContainerRef} id="tv_widget_container" className="absolute inset-0" />
                {/* Data fetched stays in state for AI context; UI overlay intentionally removed */}
              </div>
            </motion.div>
          </motion.div>

          {/* Chat Sidebar */}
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
                const container = layoutRef.current;
                if (!container) return;
                e.preventDefault();
                try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
                const rect = container.getBoundingClientRect();
                const total = rect.width;
                const minSidebar = 300;
                const minChart = 400;
                const onMove = (ev: PointerEvent) => {
                  let proposedSidebar = rect.right - ev.clientX;
                  proposedSidebar = Math.max(minSidebar, Math.min(total - minChart, proposedSidebar));
                  setSidebarWidth(proposedSidebar);
                  try { window.dispatchEvent(new Event('resize')); } catch {}
                };
                const onUp = (ev: PointerEvent) => {
                  try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
                  window.removeEventListener('pointermove', onMove as any);
                  window.removeEventListener('pointerup', onUp as any);
                  try { localStorage.setItem('kg_sidebar_width', String(sidebarWidth)); } catch {}
                };
                window.addEventListener('pointermove', onMove as any);
                window.addEventListener('pointerup', onUp as any);
              }}
              className="absolute top-0 bottom-0 w-2 cursor-col-resize bg-neutral-900/40 hover:bg-neutral-700/60 rounded-sm"
              style={{ right: `${sidebarWidth}px`, zIndex: 40 }}
            />
          )}
        </div>

        {/* Floating Chat Button (Mobile) */}
        <AnimatePresence>
          {isMobile && !isChatOpen && (
            <motion.button
              initial={{ scale: 0, rotate: -180 }}
              animate={{ scale: 1, rotate: 0 }}
              exit={{ scale: 0, rotate: 180 }}
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={() => setIsChatOpen(true)}
              className="fixed bottom-6 right-6 bg-notion-blue hover:bg-blue-600 text-white rounded-full p-4 shadow-notion-xl z-50 smooth-transition"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}


