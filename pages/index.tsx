import React, { useState, useEffect, useRef } from 'react';
import Head from 'next/head';
import { motion, AnimatePresence } from 'framer-motion';
import Chart from '../components/Chart';
import ChatSidebar from '../components/ChatSidebar';
import ExecutionPanel from '../components/ExecutionPanel';

interface TradingPair {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  displayName: string;
  source?: 'binance' | 'yahoo' | 'dex';
  dexChain?: string;
  dexAddress?: string;
}

// Map common Binance USDT crypto symbols to Yahoo Finance tickers for deep history
function mapBinanceToYahoo(symbol: string): string {
  const sym = symbol.toUpperCase();
  if (sym.endsWith('USDT')) {
    const base = sym.slice(0, -4); // strip USDT
    return `${base}-USD`;
  }
  return sym;
}

interface TimeFrame {
  value: string;
  label: string;
}

const tradingPairs: TradingPair[] = [
  { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', displayName: 'BTC/USDT', source: 'binance' },
  { symbol: 'ETHUSDT', baseAsset: 'ETH', quoteAsset: 'USDT', displayName: 'ETH/USDT', source: 'binance' },
  { symbol: 'BNBUSDT', baseAsset: 'BNB', quoteAsset: 'USDT', displayName: 'BNB/USDT', source: 'binance' },
  { symbol: 'ADAUSDT', baseAsset: 'ADA', quoteAsset: 'USDT', displayName: 'ADA/USDT', source: 'binance' },
  { symbol: 'SOLUSDT', baseAsset: 'SOL', quoteAsset: 'USDT', displayName: 'SOL/USDT', source: 'binance' },
  { symbol: 'DOTUSDT', baseAsset: 'DOT', quoteAsset: 'USDT', displayName: 'DOT/USDT', source: 'binance' },
  { symbol: 'LINKUSDT', baseAsset: 'LINK', quoteAsset: 'USDT', displayName: 'LINK/USDT', source: 'binance' },
  { symbol: 'AVAXUSDT', baseAsset: 'AVAX', quoteAsset: 'USDT', displayName: 'AVAX/USDT', source: 'binance' },
  // Default popular US equities from Yahoo for demo
  { symbol: 'AAPL', baseAsset: 'AAPL', quoteAsset: 'USD', displayName: 'AAPL', source: 'yahoo' },
  { symbol: 'MSFT', baseAsset: 'MSFT', quoteAsset: 'USD', displayName: 'MSFT', source: 'yahoo' },
  { symbol: 'NVDA', baseAsset: 'NVDA', quoteAsset: 'USD', displayName: 'NVDA', source: 'yahoo' },
];

const timeFrames: TimeFrame[] = [
  { value: '1m', label: '1m' },
  { value: '3m', label: '3m' },
  { value: '5m', label: '5m' },
  { value: '15m', label: '15m' },
  { value: '30m', label: '30m' },
  { value: '1h', label: '1h' },
  { value: '2h', label: '2h' },
  { value: '4h', label: '4h' },
  { value: '6h', label: '6h' },
  { value: '12h', label: '12h' },
  { value: '1d', label: '1d' },
  { value: '1w', label: '1w' },
];

export default function Home() {
  const [selectedPair, setSelectedPair] = useState<TradingPair>(tradingPairs[0]);
  const [selectedTimeFrame, setSelectedTimeFrame] = useState<TimeFrame>(timeFrames[2]);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isExecOpen, setIsExecOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(true); // Start as mobile to prevent flash
  const [isLoading, setIsLoading] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState<number>(384); // default 96 * 4
  const [execWidth, setExecWidth] = useState<number>(360);
  const layoutRef = useRef<HTMLDivElement | null>(null);
  const [isSymbolOpen, setIsSymbolOpen] = useState<boolean>(false);
  const [symbolQuery, setSymbolQuery] = useState<string>('');
  const [remoteResults, setRemoteResults] = useState<TradingPair[] | null>(null);
  const [dexResults, setDexResults] = useState<TradingPair[] | null>(null);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const checkMobile = () => {
      const now = Date.now();
      if (now - last < 100) return; // debounce ~100ms
      last = now;
      const mobile = window.innerWidth < 1024;
      setIsMobile(mobile);
    };

    // Load saved widths
    try {
      const saved = localStorage.getItem('kg_sidebar_width');
      if (saved) setSidebarWidth(Math.max(300, Math.min(640, parseInt(saved))));
      const execSaved = localStorage.getItem('kg_exec_width');
      if (execSaved) setExecWidth(Math.max(300, Math.min(640, parseInt(execSaved))));
    } catch {}

    // Initial check
    checkMobile();
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(checkMobile);
    };
    window.addEventListener('resize', onResize);
    
    // Handle loading and initial chat state
    const timer = setTimeout(() => {
      setIsLoading(false);
      // Auto-open chat on desktop after loading
      if (window.innerWidth >= 1024) {
        setIsChatOpen(true);
      }
    }, 1000);
    
    return () => {
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, []);

  // Remote Yahoo + DEX search (debounced)
  useEffect(() => {
    let timer: number | null = null;
    if (symbolQuery.trim().length >= 2) {
      timer = window.setTimeout(async () => {
        try {
          const r = await fetch(`/api/yahoo/search?q=${encodeURIComponent(symbolQuery.trim())}`);
          const data = await r.json();
          const mapped: TradingPair[] = (data?.results || []).map((x: any) => ({
            symbol: x.symbol,
            baseAsset: x.symbol,
            quoteAsset: 'USD',
            displayName: x.symbol,
            source: 'yahoo'
          }));
          setRemoteResults(mapped);
        } catch {
          setRemoteResults(null);
        }
        try {
          const r2 = await fetch(`/api/dex/search?q=${encodeURIComponent(symbolQuery.trim())}`);
          const d2 = await r2.json();
          const mappedDex: TradingPair[] = (d2?.pairs || []).slice(0, 25).map((p: any) => ({
            symbol: `${p.chain}:${p.address}`,
            baseAsset: p.baseToken || 'BASE',
            quoteAsset: p.quoteToken || 'QUOTE',
            displayName: `${p.baseToken}/${p.quoteToken} (${p.chain})`,
            source: 'dex' as const,
            dexChain: p.chain,
            dexAddress: p.address,
          }));
          setDexResults(mappedDex);
        } catch {
          setDexResults(null);
        }
      }, 250);
    } else {
      setRemoteResults(null);
      setDexResults(null);
    }
    return () => { if (timer) window.clearTimeout(timer); };
  }, [symbolQuery]);

  // Expose chart controls globally for Ken Griffin's AI control
  useEffect(() => {
    (window as any).chartControls = {
      changePair: (symbol: string) => {
        // If formatted as chain:address (DEX)
        const dexMatch = symbol.includes(':') && symbol.split(':').length === 2 ? symbol.split(':') : null;
        if (dexMatch) {
          const [chain, address] = dexMatch as [string, string];
          const existingDex = (dexResults || []).find(p => p.symbol === `${chain}:${address}`);
          if (existingDex) { setSelectedPair(existingDex); return `Switched to ${existingDex.displayName}`; }
          const inferredDex: TradingPair = {
            symbol: `${chain}:${address}`,
            baseAsset: 'BASE',
            quoteAsset: 'QUOTE',
            displayName: `${chain}:${address}`,
            source: 'dex',
            dexChain: chain,
            dexAddress: address,
          };
          setSelectedPair(inferredDex);
          return `Switched to ${inferredDex.displayName}`;
        }
        // Prefer exact match from built-ins or remote results fallback (Yahoo/Binance)
        const all = [...tradingPairs, ...(remoteResults || [])];
        const pair = all.find(p => p.symbol.toUpperCase() === symbol.toUpperCase());
        if (pair) { setSelectedPair(pair); return `Switched to ${pair.displayName}`; }
        // Fallback inference
        const symUp = symbol.toUpperCase();
        if (symUp.endsWith('USDT')) {
          const inferred = { symbol: symUp, baseAsset: symUp, quoteAsset: 'USDT', displayName: symUp, source: 'binance' as const };
          setSelectedPair(inferred);
          return `Switched to ${inferred.displayName}`;
        }
        const inferred = { symbol: symUp, baseAsset: symUp, quoteAsset: 'USD', displayName: symUp, source: 'yahoo' as const };
        setSelectedPair(inferred);
        return `Switched to ${inferred.displayName}`;
      },
      changeTimeframe: (interval: string) => {
        const tf = timeFrames.find(t => t.value === interval);
        if (tf) {
          setSelectedTimeFrame(tf);
          return `Switched to ${tf.label} timeframe`;
        }
        return `Timeframe ${interval} not found`;
      },
      getCurrentSettings: () => ({
        pair: selectedPair,
        timeframe: selectedTimeFrame,
        availablePairs: tradingPairs.map(p => p.symbol),
        availableTimeframes: timeFrames.map(t => t.value),
      }),
      openChat: () => setIsChatOpen(true),
      closeChat: () => setIsChatOpen(false),
    };
  }, [selectedPair, selectedTimeFrame, remoteResults, dexResults]);

  const toggleChat = () => {
    setIsChatOpen(prev => !prev);
    // Trigger chart resize on next frame so canvas matches new width
    try {
      requestAnimationFrame(() => {
        const api = (window as any).chartAPI;
        if (api && typeof api.getChartState === 'function') {
          // No-op; ResizeObserver in Chart will handle sizing once DOM settles
        }
      });
    } catch {}
  };

  const toggleExec = () => {
    setIsExecOpen(prev => !prev);
    try {
      requestAnimationFrame(() => {
        const api = (window as any).chartAPI;
        if (api && typeof api.resizeToContainer === 'function') api.resizeToContainer();
      });
    } catch {}
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-notion-bg flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="text-center"
        >
          <div className="loading-dots mb-4">
            <div></div>
            <div></div>
            <div></div>
          </div>
          <p className="text-notion-text-secondary">Loading AI Trading Dashboard...</p>
        </motion.div>
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>AI Trading Dashboard</title>
        <meta name="description" content="Real-time cryptocurrency trading with AI assistance" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
        <link rel="icon" href="/favicon.ico" />
      </Head>

      <div className="min-h-screen bg-notion-bg text-notion-text font-inter overflow-hidden">
        <div
          ref={layoutRef}
          className="relative h-screen min-w-0 select-none grid"
          style={!isMobile ? (() => {
            let cols = 'minmax(0,1fr)';
            if (isExecOpen) cols += ` ${execWidth}px`;
            if (isChatOpen) cols += ` ${sidebarWidth}px`;
            return { gridTemplateColumns: cols } as any;
          })() : { gridTemplateColumns: 'minmax(0,1fr)' }}
        >
          {/* Main Chart Area */}
          <motion.div 
            className="flex flex-col"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
          >
            {/* Header actions (chat + execution) */}
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              className="absolute top-4 right-4 z-20 flex items-center gap-2"
            >
              {/* Execution toggle (crypto only) */}
              {((selectedPair.source || 'binance') === 'binance' && /USDT$/i.test(selectedPair.symbol)) && (
                <button
                  onClick={toggleExec}
                  className={`bg-black bg-opacity-80 backdrop-blur-sm border border-neutral-600 hover:border-neutral-500 px-3 py-2 rounded-lg text-sm text-white transition-all ${
                    isExecOpen ? 'bg-neutral-700 border-neutral-500' : 'hover:bg-neutral-800'
                  }`}
                  aria-label="Toggle Execution"
                >
                  Trade
                </button>
              )}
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

            {/* Chart */}
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.2 }}
              className="flex-1 relative min-h-0 min-w-0 overflow-hidden"
            >
              {/* Chart with overlaid controls */}
              <div className="h-full relative min-w-0">
                {(() => {
                  const isCryptoBinance = (selectedPair.source || 'binance') === 'binance' && /USDT$/i.test(selectedPair.symbol);
                  const isWeekly = selectedTimeFrame.value === '1w';
                  const effectiveSource = isCryptoBinance && isWeekly ? 'yahoo' : (selectedPair.source || 'binance');
                  const effectiveSymbol = isCryptoBinance && isWeekly ? mapBinanceToYahoo(selectedPair.symbol) : selectedPair.symbol;
                  return (
                    <Chart symbol={effectiveSymbol} interval={selectedTimeFrame.value} source={effectiveSource as any} />
                  );
                })()}
                
                {/* TradingView-style overlay controls */}
                <div className="absolute top-4 left-4 z-10 flex items-center space-x-3">
                  {/* Ticker button with searchable popover */}
                  <div className="relative">
                    <button
                      onClick={() => { try { (window as any).chartAPI?.openPalette?.(); } catch {}; setIsSymbolOpen(false); setSymbolQuery(''); }}
                      className="bg-black bg-opacity-80 backdrop-blur-sm border border-neutral-600 hover:border-neutral-500 text-white rounded-lg px-3 py-2 text-sm font-medium flex items-center space-x-2 focus:outline-none focus:ring-1 focus:ring-neutral-500"
                    >
                      <span>{selectedPair.displayName}</span>
                      <svg className="w-4 h-4 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                    </button>
                    {isSymbolOpen && (
                      <div
                        className="absolute mt-2 w-72 sm:w-80 max-h-80 overflow-hidden rounded-xl border border-neutral-700 bg-black shadow-2xl"
                      >
                        <div className="p-2 border-b border-neutral-800">
                          <input
                            autoFocus
                            value={symbolQuery}
                            onChange={(e) => setSymbolQuery(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Escape') setIsSymbolOpen(false); }}
                            placeholder="Search ticker or name..."
                            className="w-full bg-black border border-neutral-800 text-white placeholder-neutral-500 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-neutral-600 focus:border-neutral-600"
                          />
                        </div>
                        <div className="max-h-60 overflow-y-auto divide-y divide-neutral-900">
                          <div className="py-1">
                            <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-neutral-500">Crypto & Stocks</div>
                            {[...tradingPairs,
                              ...((remoteResults || []).filter(r => !tradingPairs.some(tp => tp.symbol === r.symbol)))
                            ]
                              .filter(p => {
                                if (!symbolQuery.trim()) return true;
                                const q = symbolQuery.toLowerCase();
                                return p.symbol.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q);
                              })
                              .map(p => (
                                <button
                                  key={`${p.symbol}-${p.source || 'binance'}`}
                                  onClick={() => { setSelectedPair(p); setIsSymbolOpen(false); try { (window as any).chartAPI?.resetView?.(); } catch {} }}
                                  className={`w-full text-left px-3 py-2 text-sm hover:bg-neutral-900 ${selectedPair.symbol === p.symbol && selectedPair.source === p.source ? 'bg-neutral-900 text-white' : 'text-neutral-200'}`}
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="font-medium">{p.displayName}</span>
                                    <span className="text-xs text-neutral-500">{p.symbol}</span>
                                  </div>
                                </button>
                              ))}
                          </div>
                          <div className="py-1">
                            <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-neutral-500">DEX Pools</div>
                            {(dexResults || []).map(p => (
                              <button
                                key={`${p.symbol}-dex`}
                                onClick={() => { setSelectedPair(p); setIsSymbolOpen(false); try { (window as any).chartAPI?.resetView?.(); } catch {} }}
                                className={`w-full text-left px-3 py-2 text-sm hover:bg-neutral-900 ${selectedPair.symbol === p.symbol && selectedPair.source === 'dex' ? 'bg-neutral-900 text-white' : 'text-neutral-200'}`}
                              >
                                <div className="flex items-center justify-between">
                                  <span className="font-medium">{p.displayName}</span>
                                  <span className="text-xs text-neutral-500">{p.symbol}</span>
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Time Frame Buttons */}
                  <div className="flex items-center space-x-1 bg-black bg-opacity-80 backdrop-blur-sm rounded-lg p-1 border border-neutral-600">
                    {timeFrames.map((timeFrame) => (
                      <button
                        key={timeFrame.value}
                        onClick={() => setSelectedTimeFrame(timeFrame)}
                        className={`px-3 py-1 rounded-md text-xs font-medium transition-all duration-200 ${
                          selectedTimeFrame.value === timeFrame.value
                            ? 'bg-neutral-700 text-white shadow-sm border border-neutral-500'
                            : 'text-neutral-300 hover:text-white hover:bg-neutral-800'
                        }`}
                      >
                        {timeFrame.label}
                      </button>
                    ))}
                  </div>
                  {/* Explicit Trade button on the left controls for discoverability */}
                  {((selectedPair.source || 'binance') === 'binance' && /USDT$/i.test(selectedPair.symbol)) && (
                    <button
                      onClick={toggleExec}
                      className="px-3 py-2 text-sm font-medium bg-black bg-opacity-80 backdrop-blur-sm border border-neutral-600 hover:border-neutral-500 rounded-lg text-white hover:bg-neutral-800"
                    >
                      Trade
                    </button>
                  )}
                </div>
                {/* Execution overlay removed; now rendered as middle column */}
              </div>
            </motion.div>
          </motion.div>

          {/* Middle Execution column */}
          {!isMobile && isExecOpen && ((selectedPair.source || 'binance') === 'binance' && /USDT$/i.test(selectedPair.symbol)) && (
            <div className="relative z-30 flex-shrink-0 overflow-hidden">
              <div className="h-full w-full flex items-start justify-center pt-16 px-2">
                <ExecutionPanel symbol={selectedPair.symbol} onClose={() => setIsExecOpen(false)} />
              </div>
            </div>
          )}

          {/* Single Chat Sidebar instance (mobile overlay + desktop panel) */}
          <AnimatePresence mode="wait">
            {isChatOpen && (
              <div className="relative z-30 flex-shrink-0">
                <ChatSidebar isOpen={true} onClose={() => setIsChatOpen(false)} />
              </div>
            )}
          </AnimatePresence>

          {/* Mobile Execution overlay */}
          <AnimatePresence>
            {isMobile && isExecOpen && ((selectedPair.source || 'binance') === 'binance' && /USDT$/i.test(selectedPair.symbol)) && (
              <>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40"
                  onClick={() => setIsExecOpen(false)}
                />
                <motion.div
                  initial={{ x: '100%' }}
                  animate={{ x: 0 }}
                  exit={{ x: '100%' }}
                  transition={{ type: 'tween', duration: 0.2 }}
                  className="fixed right-0 top-0 bottom-0 z-50 p-4"
                >
                  <ExecutionPanel symbol={selectedPair.symbol} onClose={() => setIsExecOpen(false)} />
                </motion.div>
              </>
            )}
          </AnimatePresence>

          {/* Desktop drag handle between chat and left side (chart or exec) */}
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
                  const occupiedLeft = isExecOpen ? execWidth : 0;
                  proposedSidebar = Math.max(minSidebar, Math.min(total - occupiedLeft - minChart, proposedSidebar));
                  setSidebarWidth(proposedSidebar);
                  try { (window as any).chartAPI?.resizeToContainer?.(); } catch {}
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

          {/* Desktop drag handle between chart and execution */}
          {!isMobile && isExecOpen && (
            <div
              onPointerDown={(e) => {
                const container = layoutRef.current;
                if (!container) return;
                e.preventDefault();
                try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
                const rect = container.getBoundingClientRect();
                const total = rect.width;
                const minExec = 300;
                const minChart = 400;
                const onMove = (ev: PointerEvent) => {
                  let proposedExec = rect.right - ev.clientX - (isChatOpen ? sidebarWidth : 0);
                  proposedExec = Math.max(minExec, Math.min(total - (isChatOpen ? sidebarWidth : 0) - minChart, proposedExec));
                  setExecWidth(proposedExec);
                  try { (window as any).chartAPI?.resizeToContainer?.(); } catch {}
                  try { window.dispatchEvent(new Event('resize')); } catch {}
                };
                const onUp = (ev: PointerEvent) => {
                  try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
                  window.removeEventListener('pointermove', onMove as any);
                  window.removeEventListener('pointerup', onUp as any);
                  try { localStorage.setItem('kg_exec_width', String(execWidth)); } catch {}
                };
                window.addEventListener('pointermove', onMove as any);
                window.addEventListener('pointerup', onUp as any);
              }}
              className="absolute top-0 bottom-0 w-2 cursor-col-resize bg-neutral-900/40 hover:bg-neutral-700/60 rounded-sm"
              style={{ right: `${(isChatOpen ? sidebarWidth : 0) + execWidth}px`, zIndex: 40 }}
            />
          )}
        </div>

        {/* Floating Chat Button (Mobile, when closed) */}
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
