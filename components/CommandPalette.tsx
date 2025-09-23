import React, { useEffect, useMemo, useRef, useState } from 'react';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectSymbol: (symbol: string) => void;
  onSelectTimeframe: (interval: string) => void;
  currentSymbol: string;
}

type SearchResult = { kind: 'symbol'; source: 'yahoo' | 'dex' | 'binance'; symbol: string; label: string } | { kind: 'timeframe'; interval: string; label: string } | { kind: 'action'; id: string; label: string };

const TIMEFRAMES: { interval: string; label: string }[] = [
  { interval: '1m', label: '1m' },
  { interval: '3m', label: '3m' },
  { interval: '5m', label: '5m' },
  { interval: '15m', label: '15m' },
  { interval: '30m', label: '30m' },
  { interval: '1h', label: '1h' },
  { interval: '2h', label: '2h' },
  { interval: '4h', label: '4h' },
  { interval: '1d', label: '1d' },
  { interval: '1w', label: '1w' },
];

const ACTIONS: { id: string; label: string }[] = [
  { id: 'fit', label: 'Fit content' },
  { id: 'reset', label: 'Reset to latest' },
  { id: 'screenshot', label: 'Save screenshot' },
  { id: 'chat', label: 'Toggle chat' },
];

const BINANCE_CURATED: string[] = ['BTCUSDT','ETHUSDT','BNBUSDT','SOLUSDT','XRPUSDT','ADAUSDT','DOGEUSDT','AVAXUSDT','LINKUSDT'];

export default function CommandPalette({ isOpen, onClose, onSelectSymbol, onSelectTimeframe, currentSymbol }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [remote, setRemote] = useState<SearchResult[]>([]);
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<'all' | 'crypto' | 'stocks' | 'dex'>('all');
  const [recents, setRecents] = useState<string[]>([]);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setRemote([]);
      setHighlight(0);
      setTimeout(() => inputRef.current?.focus(), 0);
      try {
        const r = JSON.parse(localStorage.getItem('kg_recent_symbols') || '[]');
        if (Array.isArray(r)) setRecents(r.slice(0, 10));
      } catch {}
    }
  }, [isOpen]);

  useEffect(() => {
    let timer: number | null = null;
    const q = query.trim();
    if (q.length >= 2) {
      timer = window.setTimeout(async () => {
        try {
          const y = await fetch(`/api/yahoo/search?q=${encodeURIComponent(q)}`);
          const yj = await y.json();
          const yres: SearchResult[] = (yj?.results || []).slice(0, 10).map((x: any) => ({ kind: 'symbol', source: 'yahoo', symbol: x.symbol, label: `${x.symbol}` }));
          let dres: SearchResult[] = [];
          try {
            const d = await fetch(`/api/dex/search?q=${encodeURIComponent(q)}`);
            const dj = await d.json();
            dres = (dj?.pairs || []).slice(0, 10).map((p: any) => ({ kind: 'symbol', source: 'dex', symbol: `${p.chain}:${p.address}`, label: `${p.baseToken}/${p.quoteToken} (${p.chain})` }));
          } catch {}
          const bres: SearchResult[] = BINANCE_CURATED.filter(s => s.toLowerCase().includes(q.toLowerCase())).map(s => ({ kind: 'symbol', source: 'binance', symbol: s, label: s }));
          setRemote([...yres, ...bres, ...dres]);
        } catch {
          setRemote([]);
        }
      }, 200);
    } else {
      setRemote([]);
    }
    return () => { if (timer) window.clearTimeout(timer); };
  }, [query]);

  const local: SearchResult[] = useMemo(() => {
    const out: SearchResult[] = [];
    const q = query.trim().toLowerCase();
    const isTfQuery = /^([0-9]{1,3})(m|h|d|w)$/.test(q) || TIMEFRAMES.some(t => t.interval === q);
    const isActionQuery = /(fit|reset|screenshot|chat)/i.test(q);
    // Timeframe parsing
    const tfMatch = /^([0-9]{1,3})(m|h|d|w)$/.exec(q);
    if (isTfQuery && tfMatch) {
      const interval = `${tfMatch[1]}${tfMatch[2]}`;
      out.push({ kind: 'timeframe', interval, label: `Timeframe: ${interval}` });
    }
    if (isTfQuery) for (const t of TIMEFRAMES) out.push({ kind: 'timeframe', interval: t.interval, label: `Timeframe: ${t.label}` });
    if (isActionQuery) for (const a of ACTIONS) out.push({ kind: 'action', id: a.id, label: a.label });
    // Quick symbol sanitization
    if (/^[a-z0-9^:\-]{1,20}$/i.test(q)) {
      out.unshift({ kind: 'symbol', source: 'binance', symbol: q.toUpperCase(), label: q.toUpperCase() });
    }
    return out;
  }, [query]);

  const results: SearchResult[] = useMemo(() => {
    // Merge with simple de-dup
    const key = (r: SearchResult) => r.kind === 'symbol' ? `${r.kind}:${r.symbol}` : r.kind === 'timeframe' ? `${r.kind}:${r.interval}` : `${r.kind}:${r.id}`;
    const m = new Map<string, SearchResult>();
    const q = query.trim();
    if (q.length === 0) {
      // Default: show recents then curated symbols (no timeframes/actions)
      const infer = (s: string): 'binance' | 'dex' | 'yahoo' => s.includes(':') ? 'dex' : (s.endsWith('USDT') ? 'binance' : 'yahoo');
      const popularStocks = ['AAPL','MSFT','NVDA','AMZN','META','TSLA','SPY','QQQ','^GSPC','^NDX'];
      const curated = [...recents, ...BINANCE_CURATED, ...popularStocks];
      curated.forEach(sym => {
        const r: SearchResult = { kind: 'symbol', source: infer(sym), symbol: sym, label: sym } as any;
        if (!m.has(key(r))) m.set(key(r), r);
      });
    }
    [...remote, ...local].forEach(r => { if (!m.has(key(r))) m.set(key(r), r); });
    let arr = Array.from(m.values());
    // Tab filter
    if (tab !== 'all') {
      arr = arr.filter(r => {
        if (r.kind !== 'symbol') return true;
        if (tab === 'crypto') return r.source === 'binance';
        if (tab === 'dex') return r.source === 'dex';
        if (tab === 'stocks') return r.source === 'yahoo';
        return true;
      });
    }
    return arr.slice(0, 50);
  }, [remote, local, tab]);

  const execute = (r: SearchResult) => {
    if (r.kind === 'symbol') {
      try {
        const next = [r.symbol, ...recents.filter(s => s !== r.symbol)].slice(0, 10);
        setRecents(next);
        localStorage.setItem('kg_recent_symbols', JSON.stringify(next));
      } catch {}
      onSelectSymbol(r.symbol);
      onClose();
    } else if (r.kind === 'timeframe') {
      onSelectTimeframe(r.interval);
      onClose();
    } else if (r.kind === 'action') {
      switch (r.id) {
        case 'fit': (window as any).chartAPI?.fitContent?.(); break;
        case 'reset': (window as any).chartAPI?.resetView?.(); break;
        case 'screenshot':
          (async () => {
            try {
              const dataUrl = await (window as any).chartAPI?.captureScreenshot?.();
              if (dataUrl) {
                const a = document.createElement('a');
                a.href = dataUrl; a.download = `${currentSymbol}_chart.png`; a.click();
              }
            } catch {}
          })();
          break;
        case 'chat':
          try {
            const cc = (window as any).chartControls;
            if (cc?.openChat) cc.openChat(); else (window as any).OPEN_CHAT?.();
          } catch {}
          break;
      }
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center pt-16 bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-3xl bg-black border border-neutral-700 rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-neutral-800 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <span className="text-sm font-semibold text-white">Symbol Search</span>
            <div className="flex items-center gap-1">
              {(['all','crypto','stocks','dex'] as const).map(t => (
                <button key={t} onClick={() => setTab(t)} className={`px-2.5 py-1 rounded-full text-[11px] border ${tab===t?'bg-neutral-800 text-white border-neutral-600':'text-neutral-400 border-neutral-700 hover:bg-neutral-900'}`}>{t[0].toUpperCase()+t.slice(1)}</button>
              ))}
            </div>
          </div>
          <button onClick={onClose} className="text-neutral-400 hover:text-white">
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="p-3 border-b border-neutral-800 flex items-center space-x-2">
          <svg className="w-4 h-4 text-neutral-400" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-4.35-4.35M10 18a8 8 0 110-16 8 8 0 010 16z" /></svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight(h => Math.min(h + 1, results.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight(h => Math.max(h - 1, 0)); }
              else if (e.key === 'Enter') { e.preventDefault(); const r = results[highlight]; if (r) execute(r); }
              else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
            }}
            className="flex-1 bg-black text-white placeholder-neutral-500 focus:outline-none text-sm"
            placeholder="Search symbol, type 15m/1h/1d, or action (fit, reset, screenshot)"
          />
          <kbd className="px-2 py-1 text-[10px] rounded border border-neutral-700 text-neutral-400">Esc</kbd>
        </div>
        <div className="max-h-[60vh] overflow-y-auto">
          {/* Symbols */}
          {results.some(r => r.kind==='symbol') && (
            <div className="py-2">
              <div className="px-4 py-1 text-[11px] uppercase tracking-wider text-neutral-500">Symbols</div>
              {results.filter(r=>r.kind==='symbol').map((r, idx) => (
                <button
                  key={(r as any).label + idx}
                  onClick={() => execute(r)}
                  className={`w-full text-left px-4 py-2 text-sm ${idx === highlight ? 'bg-neutral-900 text-white' : 'text-neutral-300 hover:bg-neutral-900'}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{(r as any).label}</span>
                      <span className="text-xs text-neutral-500 hidden sm:inline">{(r as any).symbol}</span>
                    </div>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full border ${ (r as any).source==='binance' ? 'border-yellow-700 text-yellow-400' : (r as any).source==='dex' ? 'border-green-700 text-green-400' : 'border-neutral-700 text-neutral-400'}`}>{(r as any).source}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
          {/* Timeframes */}
          {results.some(r => r.kind==='timeframe') && (
            <div className="py-2 border-t border-neutral-900">
              <div className="px-4 py-1 text-[11px] uppercase tracking-wider text-neutral-500">Timeframes</div>
              {results.filter(r=>r.kind==='timeframe').map((r, idx) => (
                <button
                  key={(r as any).label + idx}
                  onClick={() => execute(r)}
                  className={`w-full text-left px-4 py-2 text-sm ${idx === highlight ? 'bg-neutral-900 text-white' : 'text-neutral-300 hover:bg-neutral-900'}`}
                >
                  <div className="flex items-center justify-between">
                    <span>Timeframe</span>
                    <span className="text-xs text-neutral-400">{(r as any).interval}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
          {/* Actions */}
          {results.some(r => r.kind==='action') && (
            <div className="py-2 border-t border-neutral-900">
              <div className="px-4 py-1 text-[11px] uppercase tracking-wider text-neutral-500">Actions</div>
              {results.filter(r=>r.kind==='action').map((r, idx) => (
                <button
                  key={(r as any).label + idx}
                  onClick={() => execute(r)}
                  className={`w-full text-left px-4 py-2 text-sm ${idx === highlight ? 'bg-neutral-900 text-white' : 'text-neutral-300 hover:bg-neutral-900'}`}
                >
                  <span>{(r as any).label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}


