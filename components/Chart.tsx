import React, { useEffect, useRef, useState, useCallback } from 'react';
import CommandPalette from './CommandPalette';
import { createChart, IChartApi, ISeriesApi, CandlestickData, Time } from 'lightweight-charts';

interface ChartProps {
  symbol: string; // e.g., BTCUSDT | AAPL | network:poolAddress
  interval: string; // e.g., 1m, 5m, 1h, 1d
  source?: 'binance' | 'yahoo' | 'dex';
}

interface BinanceKlineData {
  k: {
    t: number; // Open time
    T: number; // Close time
    s: string; // Symbol
    i: string; // Interval
    o: string; // Open price
    c: string; // Close price
    h: string; // High price
    l: string; // Low price
    v: string; // Base asset volume
  };
}

const Chart: React.FC<ChartProps> = ({ symbol, interval, source = 'binance' }) => {
  const MEASURE_ENABLED = false;
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  // Optional secondary websocket for hybrid modes (e.g., Yahoo history + Binance realtime)
  const hybridWsRef = useRef<WebSocket | null>(null);
  const pollRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null); // track last candle time in seconds
  const aggMinutesRef = useRef<number | null>(null); // minutes for client-side aggregation (when WS interval unsupported)

  const [isLoading, setIsLoading] = useState(true);
  const [currentPrice, setCurrentPrice] = useState<number | null>(null);
  const [isAtRightEdge, setIsAtRightEdge] = useState<boolean>(true);
  const [hoverBottom, setHoverBottom] = useState<boolean>(false);
  const [dateTip, setDateTip] = useState<{ visible: boolean; x: number; text: string } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);
  const [inlineTfOpen, setInlineTfOpen] = useState<boolean>(false);
  const [inlineTfValue, setInlineTfValue] = useState<string>('');
  const [activeTool, setActiveTool] = useState<
    'cursor' | 'trend' | 'hline' | 'text' | 'brush' | 'measure' | 'erase'
  >('cursor');
  const [shiftDown, setShiftDown] = useState<boolean>(false);
  const [isMeasuring, setIsMeasuring] = useState<boolean>(false);

  type Point = { time: number; price: number };
  type Drawing =
    | { id: string; type: 'trend'; p1: Point; p2: Point }
    | { id: string; type: 'hline'; price: number }
    | { id: string; type: 'text'; at: Point; text: string }
    | { id: string; type: 'brush'; points: Point[] }
    | { id: string; type: 'measure'; p1: Point; p2: Point };
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const draftRef = useRef<any>(null);
  const rulerRef = useRef<{ start: Point; end: Point } | null>(null);
  const measureRafRef = useRef<number>(0);
  const forwardPanRef = useRef<boolean>(false);
  const secPerBarRef = useRef<number>(60); // default 1m
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectionAnchor, setSelectionAnchor] = useState<{ x: number; y: number } | null>(null);
  const [measureVersion, setMeasureVersion] = useState<number>(0);
  const commitInlineTf = useCallback((unit: 'm' | 'h' | 'd' | 'w' | 'auto') => {
    const n = parseInt(inlineTfValue || '0', 10);
    if (!Number.isFinite(n) || n <= 0) { setInlineTfOpen(false); setInlineTfValue(''); return; }
    const chosen = unit === 'auto' ? 'm' : unit;
    try { (window as any).chartControls?.changeTimeframe?.(`${n}${chosen}`); } catch {}
    setInlineTfOpen(false);
    setInlineTfValue('');
  }, [inlineTfValue]);

  // Chart screenshot capability for Ken Griffin's vision
  const captureChartScreenshot = useCallback(async (): Promise<string | null> => {
    if (!chartContainerRef.current) return null;
    
    try {
      // Dynamic import with error handling
      const html2canvasModule = await import('html2canvas');
      const html2canvas = html2canvasModule.default || html2canvasModule;
      
      const canvas = await html2canvas(
        chartContainerRef.current,
        {
          // Cast to any to support backgroundColor across type versions
          backgroundColor: '#1a1a1a',
          scale: 0.8,
          useCORS: true,
          allowTaint: true,
          logging: false,
        } as any
      );
      return canvas.toDataURL('image/png');
    } catch (error) {
      console.error('Chart screenshot failed:', error);
      return null;
    }
  }, []);

  // Get current market data for Ken Griffin
  const getCurrentMarketData = useCallback(() => {
    return {
      symbol,
      interval,
      currentPrice,
      timestamp: new Date().toISOString(),
      chartAvailable: !!chartRef.current,
    };
  }, [symbol, interval, currentPrice]);

  // Hotkeys (global)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const metaK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
      if (metaK || e.key === '/') {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }
      // Timeframe hotkeys
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'd') (window as any).chartControls?.changeTimeframe?.('1d');
        else if (k === 'w') (window as any).chartControls?.changeTimeframe?.('1w');
        else if (k === 'r') (window as any).chartAPI?.resetView?.();
        else if (k === 'f') (window as any).chartAPI?.fitContent?.();
        else if (k === 's') { (async () => { try { const d = await (window as any).chartAPI?.captureScreenshot?.(); if (d) { const a = document.createElement('a'); a.href = d; a.download = `${symbol}_chart.png`; a.click(); } } catch {} })(); }
        else if (k === 'c') { try { (window as any).chartControls?.openChat?.(); } catch {} }
        // Open inline timeframe switcher when user types digits
        if (/^[0-9]$/.test(k)) {
          setInlineTfOpen(true);
          setInlineTfValue(prev => (prev + k).slice(0, 3));
          return;
        }
        if (inlineTfOpen) {
          if (k === 'enter') { e.preventDefault(); commitInlineTf('auto'); return; }
          if (k === 'escape') { e.preventDefault(); setInlineTfOpen(false); setInlineTfValue(''); return; }
          if (k === 'backspace') { e.preventDefault(); setInlineTfValue(v => v.slice(0, -1)); return; }
          if (/^[0-9]$/.test(k)) { e.preventDefault(); setInlineTfValue(prev => (prev + k).slice(0, 3)); return; }
          if (k === 'm' || k === 'h' || k === 'd' || k === 'w') { e.preventDefault(); commitInlineTf(k as any); return; }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [symbol, inlineTfOpen, inlineTfValue, commitInlineTf]);

  // Make chart functions globally available for AI access
  useEffect(() => {
    (window as any).chartAPI = {
      captureScreenshot: captureChartScreenshot,
      getCurrentData: getCurrentMarketData,
      openPalette: () => { try { setPaletteOpen(true); } catch {} },
      captureMultiFrame: async (frames: string[]): Promise<Array<{timeframe: string; image?: string; error?: string; price?: number|null; timestamp?: string;}>> => {
        const results: Array<{timeframe: string; image?: string; error?: string; price?: number|null; timestamp?: string;}> = [];
        const current = getCurrentMarketData();
        for (const tf of frames) {
          try {
            // try change timeframe via external control if present
            await new Promise<void>((resolve) => {
              try { (window as any).chartControls?.changeTimeframe?.(tf); } catch {}
              setTimeout(() => resolve(), 350); // allow chart to update
            });
            const img = await captureChartScreenshot();
            results.push({ timeframe: tf, image: img || undefined, price: currentPrice, timestamp: new Date().toISOString() });
          } catch (e: any) {
            results.push({ timeframe: tf, error: e?.message || 'capture_failed' });
          }
        }
        // restore original tf if changed
        try { (window as any).chartControls?.changeTimeframe?.(current.interval); } catch {}
        return results;
      },
      // Allow external callers to force a resize when layout changes
      resizeToContainer: () => {
        if (!chartRef.current || !chartContainerRef.current) return;
        chartRef.current.applyOptions({
          width: chartContainerRef.current.clientWidth,
          height: chartContainerRef.current.clientHeight,
        });
      },
      fitContent: () => {
        try { chartRef.current?.timeScale().fitContent(); } catch {}
      },
      resetView: () => {
        try {
          chartRef.current?.timeScale().fitContent();
          chartRef.current?.timeScale().scrollToRealTime();
        } catch {}
      },
      getChartState: () => ({
        isLoading,
        hasData: !!seriesRef.current,
        symbol,
        interval,
        currentPrice,
      })
    };
  }, [captureChartScreenshot, getCurrentMarketData, isLoading, symbol, interval, currentPrice]);

  // Track Shift key state to enable ruler while on cursor tool
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Shift') setShiftDown(true); };
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === 'Shift') { setShiftDown(false); setIsMeasuring(false); } };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); };
  }, []);

  // Keep seconds-per-bar in sync with interval changes
  useEffect(() => {
    const minutes = parseIntervalToMinutes(interval) || 1;
    secPerBarRef.current = minutes * 60;
  }, [interval]);

  const jumpToLatest = useCallback(() => {
    try {
      chartRef.current?.timeScale().fitContent();
      chartRef.current?.timeScale().scrollToRealTime();
    } catch {}
  }, []);

  useEffect(() => {
    if (!chartContainerRef.current) return;

    // Create chart
    const chart = createChart(chartContainerRef.current, {
      width: chartContainerRef.current.clientWidth,
      height: chartContainerRef.current.clientHeight,
      layout: {
        background: { color: '#000000' },
        textColor: '#ffffff',
        fontSize: 12,
        fontFamily: 'Inter, sans-serif',
      },
      grid: {
        vertLines: { color: '#2a2a2a', style: 1 },
        horzLines: { color: '#2a2a2a', style: 1 },
      },
      crosshair: {
        mode: 0, // Free crosshair mode (not magnet mode)
        vertLine: {
          color: '#404040',
          width: 1,
          style: 2,
          labelVisible: false, // Hide price labels on crosshair
        },
        horzLine: {
          color: '#404040',
          width: 1,
          style: 2,
          labelVisible: false, // Hide time labels on crosshair
        },
      },
      rightPriceScale: {
        borderColor: '#404040',
        textColor: '#9b9a97',
        scaleMargins: {
          top: 0.1,
          bottom: 0.1,
        },
      },
      timeScale: {
        borderColor: '#404040',
        timeVisible: true,
        secondsVisible: false,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
    });

    const candlestickSeries = chart.addCandlestickSeries({
      upColor: '#26a69a',
      downColor: '#ef5350',
      borderVisible: false,
      wickUpColor: '#26a69a',
      wickDownColor: '#ef5350',
    });

    chartRef.current = chart;
    seriesRef.current = candlestickSeries;

    // Handle resize
    let raf = 0;
    const handleResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (chartContainerRef.current && chart) {
          chart.applyOptions({
            width: chartContainerRef.current.clientWidth,
            height: chartContainerRef.current.clientHeight,
          });
        }
      });
    };

    window.addEventListener('resize', handleResize);

    // Track whether we are at the right edge (real-time) to show reset button when panned
    const ts = chart.timeScale();
    const updateRight = () => {
      try {
        const pos = ts.scrollPosition();
        setIsAtRightEdge(Math.abs(pos) < 0.5);
      } catch {}
    };
    ts.subscribeVisibleTimeRangeChange(updateRight);
    updateRight();

    // Crosshair date tooltip
    const onCross = (param: any) => {
      try {
        if (!param || !param.point || param.point.x == null) { setDateTip(null); return; }
        const t = param.time;
        if (!t) { setDateTip(null); return; }
        const txt = formatTimeLabel(t, interval);
        const x = Math.round(param.point.x);
        setDateTip({ visible: true, x, text: txt });
      } catch { setDateTip(null); }
    };
    chart.subscribeCrosshairMove(onCross);
    // Estimate seconds-per-bar for projection beyond last candle
    try {
      const minutes = parseIntervalToMinutes(interval) || 1;
      secPerBarRef.current = minutes * 60;
    } catch {}

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(raf);
      try { ts.unsubscribeVisibleTimeRangeChange(updateRight); } catch {}
      try { chart.unsubscribeCrosshairMove(onCross); } catch {}
      chart.remove();
    };
  }, []);



  // Recreate series on instrument change to avoid stale price scale
  useEffect(() => {
    if (!chartRef.current) return;
    if (seriesRef.current) {
      try { chartRef.current.removeSeries(seriesRef.current); } catch {}
      seriesRef.current = null;
    }
    const newSeries = chartRef.current.addCandlestickSeries({
      upColor: '#26a69a',
      downColor: '#ef5350',
      borderVisible: false,
      wickUpColor: '#26a69a',
      wickDownColor: '#ef5350',
    });
    seriesRef.current = newSeries;
    // reset last time when series changes
    lastTimeRef.current = null;
    aggMinutesRef.current = null;
    jumpToLatest();
  }, [symbol, interval, source, jumpToLatest]);

  // Cleanup on symbol/interval change
  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [symbol, interval]);

  useEffect(() => {
    const fetchHistoricalData = async () => {
      try {
        setIsLoading(true);
        // clear any old data while loading to prevent old price axis from lingering
        if (seriesRef.current) {
          try { seriesRef.current.setData([] as any); } catch {}
        }
        if (source === 'binance') {
          // Prefer our internal resampling endpoint for crypto symbols
          const r = await fetch(`/api/crypto/ohlc?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=10000`);
          const j = await r.json();
          const candlestickData: CandlestickData[] = (j?.candles || []).map((c: any) => ({
            time: Math.floor(c.t / 1000) as Time,
            open: c.o,
            high: c.h,
            low: c.l,
            close: c.c,
          }));
          const volByTime = new Map<number, number>();
          for (const c of (j?.candles || [])) { volByTime.set(Math.floor(c.t / 1000), c.v || 0); }
          let merged = candlestickData;
          // 2) If daily/weekly and symbol looks like crypto USDT, prepend older Yahoo history
          const isHighTf = interval === '1d' || interval === '1w';
          const yahooSymbol = mapBinanceToYahoo(symbol);
          if (isHighTf && yahooSymbol) {
            try {
              const y = await fetch(`/api/yahoo/chart?symbol=${encodeURIComponent(yahooSymbol)}&interval=${encodeURIComponent(interval)}`);
              const yj = await y.json();
              const yCandles: CandlestickData[] = (yj?.candles || []).map((c: any) => ({
                time: Math.floor(c.t / 1000) as Time,
                open: c.o, high: c.h, low: c.l, close: c.c,
              }));
              if (yCandles.length) {
                const earliestBinance = merged.length ? (merged[0].time as number) : Number.POSITIVE_INFINITY;
                const olderYahoo = yCandles.filter(c => (c.time as number) < earliestBinance - 1);
                merged = [...olderYahoo, ...merged];
              }
            } catch {}
          }
          if (seriesRef.current) {
            seriesRef.current.setData(merged);
            const last = merged[merged.length - 1];
            if (last && typeof last.time === 'number') lastTimeRef.current = last.time as number;
            // Track aggregation window for client-side WS aggregation when needed
            aggMinutesRef.current = parseIntervalToMinutes(interval);
            jumpToLatest();
          }
        } else if (source === 'yahoo') {
          const response = await fetch(`/api/yahoo/chart?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}`);
          const data = await response.json();
          const candles: CandlestickData[] = (data?.candles || []).map((c: any) => ({
            time: Math.floor(c.t / 1000) as Time,
            open: c.o,
            high: c.h,
            low: c.l,
            close: c.c,
          }));
          if (seriesRef.current) {
            seriesRef.current.setData(candles);
            const last = candles[candles.length - 1];
            if (last && typeof last.time === 'number') lastTimeRef.current = last.time as number;
            jumpToLatest();
          }
        } else if (source === 'dex') {
          // symbol formatted as chain:address
          const [chain, address] = symbol.split(':');
          const response = await fetch(`/api/dex/ohlcv?chain=${encodeURIComponent(chain)}&address=${encodeURIComponent(address)}&interval=${encodeURIComponent(interval)}`);
          const data = await response.json();
          const candles: CandlestickData[] = (data?.candles || []).map((c: any) => ({
            time: Math.floor(c.t / 1000) as Time,
            open: c.o,
            high: c.h,
            low: c.l,
            close: c.c,
          }));
          if (seriesRef.current) {
            seriesRef.current.setData(candles);
            const last = candles[candles.length - 1];
            if (last && typeof last.time === 'number') lastTimeRef.current = last.time as number;
            jumpToLatest();
          }
        }
        setIsLoading(false);
      } catch (error) {
        console.error('Error fetching historical data:', error);
        setIsLoading(false);
      }
    };
    fetchHistoricalData();
  }, [symbol, interval, source, jumpToLatest]);

  // ResizeObserver to keep canvas matched to container
  useEffect(() => {
    if (!chartRef.current || !chartContainerRef.current) return;
    const chart = chartRef.current;
    let raf = 0;
    const ro = new (window as any).ResizeObserver((entries: any[]) => {
      const entry = entries[0];
      if (!entry) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!chartContainerRef.current) return;
        chart.applyOptions({
          width: chartContainerRef.current.clientWidth,
          height: chartContainerRef.current.clientHeight,
        });
      });
    });
    ro.observe(chartContainerRef.current);
    return () => {
      cancelAnimationFrame(raf);
      try { ro.disconnect(); } catch {}
    };
  }, []);

  useEffect(() => {
    let aborted = false;
    // Clear any prior polling
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    // Close existing WebSocket connection
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    // Close any hybrid websocket
    if (hybridWsRef.current) {
      try { hybridWsRef.current.close(); } catch {}
      hybridWsRef.current = null;
    }

    if (source === 'binance') {
      const wsInterval = binanceWsSupports(interval) ? interval : '1m';
      const ws = new WebSocket(`wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@kline_${wsInterval}`);
      ws.onmessage = (event) => {
        const data: BinanceKlineData = JSON.parse(event.data);
        if (seriesRef.current) {
          const tMs = data.k.t;
          const tSec = Math.floor(tMs / 1000);
          const closeNum = parseFloat(data.k.c);
          setCurrentPrice(closeNum);
          if (binanceWsSupports(interval)) {
            // Native interval stream; direct update
            if (lastTimeRef.current !== null && tSec < lastTimeRef.current) return;
            const candlestick: CandlestickData = {
              time: tSec as Time,
              open: parseFloat(data.k.o),
              high: parseFloat(data.k.h),
              low: parseFloat(data.k.l),
              close: closeNum,
            };
            try {
              seriesRef.current.update(candlestick);
              lastTimeRef.current = tSec;
            } catch {}
          } else {
            // Aggregate from 1m to requested interval
            const minutes = aggMinutesRef.current || parseIntervalToMinutes(interval) || 1;
            const bucketMs = minutes * 60 * 1000;
            const bucket = Math.floor(tMs / bucketMs) * bucketMs;
            const lastAggSec = lastTimeRef.current;
            const candle: CandlestickData = {
              time: Math.floor(bucket / 1000) as Time,
              open: parseFloat(data.k.o),
              high: parseFloat(data.k.h),
              low: parseFloat(data.k.l),
              close: closeNum,
            };
            try {
              if (lastAggSec == null || (bucket / 1000) > lastAggSec) {
                // new bucket -> append
                seriesRef.current.update(candle);
                lastTimeRef.current = bucket / 1000;
              } else if ((bucket / 1000) === lastAggSec) {
                // same bucket -> must merge with existing last bar values
                // We don't have direct access to last bar; send update with expanded high/low
                seriesRef.current.update(candle);
              }
            } catch {}
          }
        }
      };
      ws.onerror = () => { if (!aborted) console.warn('Binance WS error (live)'); };
      ws.onclose = () => { if (!aborted) console.warn('Binance WS closed (live)'); };
      wsRef.current = ws;
      return () => { aborted = true; try { ws.close(); } catch {} };
    } else if (source === 'yahoo') {
      // Yahoo: poll every 10s for latest candle and quote
      const poll = async () => {
        try {
          const r = await fetch(`/api/yahoo/chart?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&last=1`);
          const data = await r.json();
          const last = data?.candles?.slice(-1)[0];
          if (last && seriesRef.current) {
            const tSec = Math.floor(last.t / 1000);
            if (lastTimeRef.current !== null && tSec < lastTimeRef.current) {
              return;
            }
            const candle: CandlestickData = { time: tSec as Time, open: last.o, high: last.h, low: last.l, close: last.c };
            setCurrentPrice(last.c);
            try {
              seriesRef.current.update(candle);
              lastTimeRef.current = tSec;
            } catch {}
          }
        } catch (e) {
          console.error('Yahoo poll error:', e);
        }
      };
      poll();
      pollRef.current = window.setInterval(poll, 10000);
      // If this looks like a crypto symbol on Yahoo (e.g., BTC-USD) and timeframe is 1d/1w,
      // attach a Binance kline stream to update the current candle in near real-time with retry.
      const isHighTf = interval === '1d' || interval === '1w';
      const binanceSymbol = mapYahooToBinanceUSDT(symbol);
      if (isHighTf && binanceSymbol) {
        let retryMs = 1000;
        const maxRetryMs = 10000;
        const openHybrid = () => {
          if (aborted) return;
          try { if (hybridWsRef.current) { hybridWsRef.current.close(); } } catch {}
          const ws = new WebSocket(`wss://stream.binance.com:9443/ws/${binanceSymbol.toLowerCase()}@kline_${interval}`);
          hybridWsRef.current = ws;
          ws.onmessage = (event) => {
            const data: BinanceKlineData = JSON.parse(event.data);
            if (seriesRef.current) {
              const tSec = Math.floor(data.k.t / 1000);
              if (lastTimeRef.current !== null && tSec < lastTimeRef.current) {
                return;
              }
              const candlestick: CandlestickData = {
                time: tSec as Time,
                open: parseFloat(data.k.o),
                high: parseFloat(data.k.h),
                low: parseFloat(data.k.l),
                close: parseFloat(data.k.c),
              };
              setCurrentPrice(parseFloat(data.k.c));
              try {
                seriesRef.current.update(candlestick);
                lastTimeRef.current = tSec;
              } catch {}
            }
          };
          ws.onerror = () => {
            if (aborted) return;
            // Backoff and retry
            setTimeout(openHybrid, retryMs);
            retryMs = Math.min(retryMs * 2, maxRetryMs);
          };
          ws.onclose = () => {
            if (aborted) return;
            setTimeout(openHybrid, retryMs);
            retryMs = Math.min(retryMs * 2, maxRetryMs);
          };
        };
        openHybrid();
      }
      return () => {
        aborted = true;
        if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
        if (hybridWsRef.current) { try { hybridWsRef.current.close(); } catch {}; hybridWsRef.current = null; }
      };
    } else if (source === 'dex') {
      // Dexscreener polling 2s
      const [chain, address] = symbol.split(':');
      const poll = async () => {
        try {
          const r = await fetch(`/api/dex/ohlcv?chain=${encodeURIComponent(chain)}&address=${encodeURIComponent(address)}&interval=${encodeURIComponent(interval)}`);
          const data = await r.json();
          const candles = data?.candles || [];
          if (candles.length && seriesRef.current) {
            const last = candles[candles.length - 1];
            const tSec = Math.floor(last.t / 1000);
            if (lastTimeRef.current !== null && tSec < lastTimeRef.current) {
              return;
            }
            const candle: CandlestickData = { time: tSec as Time, open: last.o, high: last.h, low: last.l, close: last.c };
            setCurrentPrice(last.c);
            try {
              seriesRef.current.update(candle);
              lastTimeRef.current = tSec;
            } catch {}
          }
        } catch (e) {
          console.error('DEX poll error:', e);
        }
      };
      poll();
      pollRef.current = window.setInterval(poll, 2000);
      return () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };
    }
  }, [symbol, interval, source]);

  return (
    <div
      className="relative w-full h-full"
      onMouseMove={(e) => {
        const el = chartContainerRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const yFromBottom = rect.bottom - e.clientY;
        const threshold = rect.height * 0.08; // bottom 8%
        setHoverBottom(yFromBottom >= 0 && yFromBottom <= threshold);
      }}
      onClick={(e) => {
        if (activeTool !== 'cursor') return;
        if (!chartRef.current || !seriesRef.current || !chartContainerRef.current) return;
        const rect = chartContainerRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const ts = chartRef.current.timeScale();
        const toPx = (p: Point) => {
          const cx = ts.timeToCoordinate(p.time as any);
          const cy = seriesRef.current!.priceToCoordinate(p.price) ?? 0;
          return { cx: cx ?? -1, cy };
        };
        const distToSeg = (ax: number, ay: number, bx: number, by: number, px: number, py: number) => {
          const dx = bx - ax; const dy = by - ay; const len2 = dx*dx + dy*dy || 1;
          const t = Math.max(0, Math.min(1, ((px-ax)*dx + (py-ay)*dy) / len2));
          const qx = ax + t*dx; const qy = ay + t*dy; return Math.hypot(px-qx, py-qy);
        };
        let bestId: string | null = null; let bestDist = 9999; let anchor: {x:number;y:number}|null = null;
        drawings.forEach((d) => {
          if (d.type === 'hline') {
            const yy = seriesRef.current!.priceToCoordinate(d.price) ?? 0;
            const dist = Math.abs(yy - y);
            if (dist < bestDist && dist < 8) { bestDist = dist; bestId = d.id; anchor = { x: Math.max(8, Math.min(rect.width - 8, x)), y: yy }; }
          } else if (d.type === 'trend' || d.type === 'measure') {
            const a = toPx(d.p1); const b = toPx(d.p2);
            const dist = distToSeg(a.cx, a.cy, b.cx, b.cy, x, y);
            if (dist < bestDist && dist < 8) { bestDist = dist; bestId = d.id; anchor = { x: (a.cx + b.cx)/2, y: (a.cy + b.cy)/2 }; }
          } else if (d.type === 'text') {
            const a = toPx(d.at);
            const dist = Math.hypot(a.cx - x, a.cy - y);
            if (dist < bestDist && dist < 10) { bestDist = dist; bestId = d.id; anchor = { x: a.cx, y: a.cy - 16 }; }
          } else if (d.type === 'brush') {
            for (let j=0;j<d.points.length-1;j++) {
              const a = toPx(d.points[j]); const b = toPx(d.points[j+1]);
              const dist = distToSeg(a.cx, a.cy, b.cx, b.cy, x, y);
              if (dist < bestDist && dist < 7) { bestDist = dist; bestId = d.id; anchor = { x, y }; }
            }
          }
        });
        if (bestId) { setSelectedId(bestId); setSelectionAnchor(anchor); }
        else { setSelectedId(null); setSelectionAnchor(null); }
      }}
      onMouseLeave={() => setHoverBottom(false)}
    >
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center bg-black bg-opacity-80 z-10 backdrop-blur-sm">
          <div className="text-center">
            <div className="loading-dots mb-3">
              <div></div>
              <div></div>
              <div></div>
            </div>
            <p className="text-sm text-neutral-400">Loading chart data...</p>
          </div>
        </div>
      )}
      {/* Reset to latest view */}
      {(hoverBottom || !isAtRightEdge) && (
        <button
          onClick={() => { try { (window as any).chartAPI?.resetView?.(); } catch {} }}
          className="absolute left-1/2 -translate-x-1/2 bottom-10 z-10 bg-black/80 border border-neutral-700 hover:border-neutral-500 text-white rounded-full p-2 shadow-2xl"
          title="Reset view"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v6h6M20 20v-6h-6M20 8A8 8 0 106 18" />
          </svg>
        </button>
      )}
      <div ref={chartContainerRef} className="w-full h-full chart-container" />
      {/* Drawing toolbar (left) */}
      <div className="absolute left-2 top-1/2 -translate-y-1/2 z-30 flex flex-col gap-3 p-2 bg-black/60 border border-neutral-700 rounded-2xl">
        {([
          ['cursor','◆'],
          ['hline','─'],
        ] as [typeof activeTool, string][]).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setActiveTool(id)}
            className={`w-9 h-9 rounded-lg border text-neutral-300 flex items-center justify-center ${
              activeTool === id
                ? 'bg-neutral-800 border-neutral-500'
                : 'bg-neutral-900 hover:bg-neutral-800 border-neutral-700'
            }`}
            title={id}
          >
            <span className="text-[10px]">{label}</span>
          </button>
        ))}
        <div className="h-0.5 mx-1 my-1 bg-neutral-800 rounded" />
        <button
          onClick={() => { setDrawings([]); setSelectedId(null); setSelectionAnchor(null); }}
          className="w-9 h-9 rounded-lg border text-neutral-300 flex items-center justify-center bg-neutral-900 hover:bg-neutral-800 border-neutral-700"
          title="Clear drawings"
        >
          <span className="text-[10px]">⌫</span>
        </button>
      </div>

      {/* Vector overlay for drawings */}
      <svg
        className="absolute inset-0 z-10 pointer-events-none"
        width="100%"
        height="100%"
      >
        {drawings.map((d) => {
          if (!chartRef.current || !seriesRef.current) return null;
          const ts = chartRef.current.timeScale();
          if (d.type === 'trend' || d.type === 'measure') {
            const x1 = ts.timeToCoordinate(d.p1.time as any);
            const y1 = seriesRef.current.priceToCoordinate(d.p1.price) ?? 0;
            const x2 = ts.timeToCoordinate(d.p2.time as any);
            const y2 = seriesRef.current.priceToCoordinate(d.p2.price) ?? 0;
            if (x1 == null || x2 == null || y1 == null || y2 == null) return null;
            return (
              <g key={d.id}>
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={d.type === 'measure' ? '#93c5fd' : '#e5e7eb'} strokeWidth="1.5" />
                {selectedId === d.id && (
                  <>
                    <circle cx={x1} cy={y1} r={4} fill="#0b1220" stroke="#60a5fa" strokeWidth="1.5" />
                    <circle cx={x2} cy={y2} r={4} fill="#0b1220" stroke="#60a5fa" strokeWidth="1.5" />
                  </>
                )}
              </g>
            );
          }
          if (d.type === 'hline') {
            const y = seriesRef.current.priceToCoordinate(d.price);
            if (y == null) return null;
            return (
              <g key={d.id}>
                <line x1={0} y1={y} x2={99999} y2={y} stroke="#e5e7eb" strokeDasharray="4 3" strokeWidth="1" />
                {selectedId === d.id && (
                  <circle cx={24} cy={y} r={4} fill="#0b1220" stroke="#60a5fa" strokeWidth="1.5" />
                )}
              </g>
            );
          }
          if (d.type === 'text') {
            const tsx = chartRef.current.timeScale();
            const x = tsx.timeToCoordinate(d.at.time as any);
            const y = seriesRef.current.priceToCoordinate(d.at.price) ?? 0;
            if (x == null || y == null) return null;
            return (
              <g key={d.id}>
                <text x={x + 6} y={y - 6} fill="#e5e7eb" fontSize="11" fontFamily="Inter, sans-serif">{d.text}</text>
                {selectedId === d.id && (
                  <circle cx={x} cy={y} r={4} fill="#0b1220" stroke="#60a5fa" strokeWidth="1.5" />
                )}
              </g>
            );
          }
          if (d.type === 'brush') {
            const pts = d.points
              .map((p) => {
                const x = ts.timeToCoordinate(p.time as any);
                const y = seriesRef.current!.priceToCoordinate(p.price) ?? 0;
                if (x == null || y == null) return null as any;
                return `${x},${y}`;
              })
              .filter(Boolean)
              .join(' ');
            return <polyline key={d.id} points={pts} fill="none" stroke="#e5e7eb" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />;
          }
          return null;
        })}
        {/* Draft preview */}
        {(() => {
          if (!draftRef.current || !chartRef.current || !seriesRef.current) return null;
          const ts = chartRef.current.timeScale();
          const draft = draftRef.current;
          if (draft.type === 'trend' || draft.type === 'measure') {
            const x1 = ts.timeToCoordinate(draft.p1.time as any);
            const y1 = seriesRef.current.priceToCoordinate(draft.p1.price) ?? 0;
            const x2 = ts.timeToCoordinate(draft.p2.time as any);
            const y2 = seriesRef.current.priceToCoordinate(draft.p2.price) ?? 0;
            if (x1 == null || x2 == null || y1 == null || y2 == null) return null;
            return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#93c5fd" strokeDasharray="3 3" strokeWidth="1.5" />;
          }
          if (draft.type === 'brush') {
            const pts = draft.points
              .map((p: Point) => {
                const x = ts.timeToCoordinate(p.time as any);
                const y = seriesRef.current!.priceToCoordinate(p.price) ?? 0;
                if (x == null || y == null) return null as any;
                return `${x},${y}`;
              })
              .filter(Boolean)
              .join(' ');
            return <polyline points={pts} fill="none" stroke="#93c5fd" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />;
          }
          return null;
        })()}
      </svg>

      {/* Interaction layer */}
      <div
        className="absolute inset-0 z-10"
        onPointerDown={(e) => {
          if (!chartRef.current || !seriesRef.current) return;
          try { (e.currentTarget as HTMLDivElement).setPointerCapture((e as any).pointerId); } catch {}
          const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          const ts = chartRef.current.timeScale();
          const price = seriesRef.current.coordinateToPrice(y);
          const tSec = coordinateToTimeSec(ts, x, lastTimeRef.current, secPerBarRef.current);
          if (tSec == null || price == null) return;
          // Default pan/interaction passthrough when not using a tool or measuring and no Shift
          if (activeTool === 'cursor' && !isMeasuring && !(e as any).shiftKey) {
            const container = chartContainerRef.current;
            const canvas = container ? container.querySelector('canvas') : null;
            if (canvas) {
              forwardPanRef.current = true;
              const evt = new PointerEvent('pointerdown', copyPointerInit(e));
              canvas.dispatchEvent(evt);
            }
            return;
          }
          // Toggle measurement: Shift + left click to start; any left click (without Shift) to end
          if ((e as any).shiftKey && !isMeasuring) {
            rulerRef.current = { start: { time: tSec as any, price }, end: { time: tSec as any, price } };
            setIsMeasuring(true);
            setMeasureVersion(v => v + 1);
            return;
          }
          if (isMeasuring && !(e as any).shiftKey) {
            rulerRef.current = null;
            setIsMeasuring(false);
            setMeasureVersion(v => v + 1);
            return;
          }
          if (activeTool === 'trend' || activeTool === 'measure') {
            draftRef.current = { type: activeTool, p1: { time: tSec as any, price }, p2: { time: tSec as any, price } };
          } else if (activeTool === 'hline') {
            setDrawings((prev) => [{ id: `h_${Date.now()}`, type: 'hline', price }, ...prev]);
          } else if (activeTool === 'text') {
            const text = window.prompt('Text');
            if (text && text.trim()) {
              setDrawings((prev) => [{ id: `t_${Date.now()}`, type: 'text', at: { time: tSec as any, price }, text: text.trim() }, ...prev]);
            }
          } else if (activeTool === 'brush') {
            draftRef.current = { type: 'brush', points: [{ time: tSec as any, price }] };
          } else if (activeTool === 'erase') {
            // simple hit-test: remove closest within threshold in px
            const toPx = (p: Point) => {
              const cx = ts.timeToCoordinate(p.time as any);
              const cy = seriesRef.current!.priceToCoordinate(p.price) ?? 0;
              return { cx: cx ?? -1, cy };
            };
            let removed = false;
            setDrawings((prev) => {
              for (let i = 0; i < prev.length; i++) {
                const d = prev[i];
                if (d.type === 'hline') {
                  const yy = seriesRef.current!.priceToCoordinate(d.price) ?? 0;
                  if (Math.abs(yy - y) < 6) { removed = true; return [...prev.slice(0,i), ...prev.slice(i+1)]; }
                } else if (d.type === 'trend' || d.type === 'measure') {
                  const a = toPx(d.p1); const b = toPx(d.p2);
                  const dx = b.cx - a.cx; const dy = b.cy - a.cy;
                  const len2 = dx*dx + dy*dy || 1;
                  const tProj = ((x - a.cx)*dx + (y - a.cy)*dy) / len2;
                  const tClamped = Math.max(0, Math.min(1, tProj));
                  const px = a.cx + tClamped*dx; const py = a.cy + tClamped*dy;
                  const dist = Math.hypot(px - x, py - y);
                  if (dist < 6) { removed = true; return [...prev.slice(0,i), ...prev.slice(i+1)]; }
                } else if (d.type === 'text') {
                  const a = toPx(d.at);
                  if (Math.hypot(a.cx - x, a.cy - y) < 8) { removed = true; return [...prev.slice(0,i), ...prev.slice(i+1)]; }
                } else if (d.type === 'brush') {
                  for (let j=0;j<d.points.length-1;j++) {
                    const a = toPx(d.points[j]);
                    const b = toPx(d.points[j+1]);
                    const dx = b.cx - a.cx; const dy = b.cy - a.cy;
                    const len2 = dx*dx + dy*dy || 1;
                    const tProj = ((x - a.cx)*dx + (y - a.cy)*dy) / len2;
                    const tClamped = Math.max(0, Math.min(1, tProj));
                    const px = a.cx + tClamped*dx; const py = a.cy + tClamped*dy;
                    if (Math.hypot(px - x, py - y) < 5) { removed = true; return [...prev.slice(0,i), ...prev.slice(i+1)]; }
                  }
                }
              }
              return prev;
            });
            if (removed) return;
          }
        }}
        onPointerMove={(e) => {
          if (!chartRef.current || !seriesRef.current) return;
          if (forwardPanRef.current) {
            const container = chartContainerRef.current;
            const canvas = container ? container.querySelector('canvas') : null;
            if (canvas) {
              const evt = new PointerEvent('pointermove', copyPointerInit(e));
              canvas.dispatchEvent(evt);
            }
            return;
          }
          if (rulerRef.current) {
            const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            const ts = chartRef.current.timeScale();
            const price = seriesRef.current.coordinateToPrice(y);
            const tSec = coordinateToTimeSec(ts, x, lastTimeRef.current, secPerBarRef.current);
            if (tSec != null && price != null) {
              rulerRef.current = { start: rulerRef.current.start, end: { time: tSec as any, price } };
              if (measureRafRef.current === 0) {
                measureRafRef.current = requestAnimationFrame(() => {
                  measureRafRef.current = 0;
                  setMeasureVersion(v => v + 1);
                });
              }
            }
            return;
          }
          if (!draftRef.current) return;
          const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          const ts = chartRef.current.timeScale();
          const price = seriesRef.current.coordinateToPrice(y);
          const tSec = coordinateToTimeSec(ts, x, lastTimeRef.current, secPerBarRef.current);
          if (tSec == null || price == null) return;
          if (draftRef.current.type === 'trend' || draftRef.current.type === 'measure') {
            draftRef.current = { ...draftRef.current, p2: { time: tSec as any, price } };
          } else if (draftRef.current.type === 'brush') {
            const last = draftRef.current.points[draftRef.current.points.length - 1];
            const dx = Math.abs((tSec as any) - last.time);
            const dy = Math.abs(price - last.price);
            if (dx > 0 || dy > 0) draftRef.current.points.push({ time: tSec as any, price });
          }
          // force rerender via state flip
          setDrawings((prev) => [...prev]);
        }}
        onPointerUp={(e) => {
          try { (e.currentTarget as HTMLDivElement).releasePointerCapture((e as any).pointerId); } catch {}
          if (forwardPanRef.current) {
            const container = chartContainerRef.current;
            const canvas = container ? container.querySelector('canvas') : null;
            if (canvas) {
              const evt = new PointerEvent('pointerup', copyPointerInit(e));
              canvas.dispatchEvent(evt);
            }
            forwardPanRef.current = false;
            return;
          }
          if (rulerRef.current) { return; }
          if (!draftRef.current) return;
          const d = draftRef.current;
          draftRef.current = null;
          if (d.type === 'trend' || d.type === 'measure') {
            setDrawings((prev) => [{ id: `${d.type}_${Date.now()}`, type: d.type, p1: d.p1, p2: d.p2 } as Drawing, ...prev]);
          } else if (d.type === 'brush') {
            if (d.points.length > 1) setDrawings((prev) => [{ id: `b_${Date.now()}`, type: 'brush', points: d.points } as Drawing, ...prev]);
          }
        }}
        onPointerCancel={() => { forwardPanRef.current = false; rulerRef.current = null; setIsMeasuring(false); setMeasureVersion(v => v + 1); }}
        onLostPointerCapture={() => { forwardPanRef.current = false; }}
        onDoubleClick={() => { if (rulerRef.current) { rulerRef.current = null; setIsMeasuring(false); setMeasureVersion(v => v + 1); } }}
        onContextMenu={(e) => { if (rulerRef.current) { e.preventDefault(); rulerRef.current = null; setIsMeasuring(false); setMeasureVersion(v => v + 1); } }}
        onClick={(e) => { if (rulerRef.current && !(e as any).shiftKey) { rulerRef.current = null; setIsMeasuring(false); setMeasureVersion(v => v + 1); } }}
        onWheel={(e) => {
          // Forward wheel to the underlying chart canvas so zoom/scroll works even when a tool is active
          try {
            e.preventDefault();
            const container = chartContainerRef.current;
            if (!container) return;
            const canvas = container.querySelector('canvas');
            if (!canvas) return;
            const evt = new WheelEvent('wheel', {
              deltaX: (e as any).deltaX,
              deltaY: (e as any).deltaY,
              deltaZ: (e as any).deltaZ,
              deltaMode: (e as any).deltaMode,
              ctrlKey: e.ctrlKey,
              shiftKey: e.shiftKey,
              altKey: e.altKey,
              metaKey: e.metaKey,
              bubbles: true,
              cancelable: true,
            });
            canvas.dispatchEvent(evt);
          } catch {}
        }}
        style={{
          cursor: (activeTool === 'brush' || activeTool === 'trend' || activeTool === 'measure' || isMeasuring || shiftDown) ? 'crosshair' : 'default',
          pointerEvents: (activeTool !== 'cursor' || isMeasuring || shiftDown) ? 'auto' : 'none'
        }}
      />
      {/* Floating selection toolbar */}
      {selectedId && selectionAnchor && (
        <div
          className="absolute z-30 bg-black/90 border border-neutral-700 rounded-xl shadow-2xl px-2 py-1 flex items-center gap-2"
          style={{ left: Math.max(8, selectionAnchor.x - 40), top: Math.max(8, selectionAnchor.y - 40) }}
        >
          <button
            className="w-7 h-7 rounded-md bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-300 flex items-center justify-center"
            title="Delete"
            onClick={() => {
              setDrawings((prev) => prev.filter((d) => d.id !== selectedId));
              setSelectedId(null);
              setSelectionAnchor(null);
            }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 7h12M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2m1 0v12a2 2 0 01-2 2H8a2 2 0 01-2-2V7m3 4v6m4-6v6"/></svg>
          </button>
        </div>
      )}
      {inlineTfOpen && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 bg-black border border-neutral-700 rounded-xl shadow-2xl px-5 py-3 text-center w-52">
          <div className="text-sm font-semibold text-white mb-2">Change interval</div>
          <div className="mx-auto">
            <input
              value={inlineTfValue}
              onChange={(e) => setInlineTfValue(e.target.value.replace(/[^0-9]/g, '').slice(0,3))}
              className="w-24 text-center bg-black text-white border border-neutral-700 rounded-lg py-2 focus:outline-none focus:border-neutral-500"
            />
          </div>
          <div className="mt-2 text-[11px] text-neutral-400">Enter = minutes. Or type m/h/d/w.</div>
        </div>
      )}
      {/* Crosshair date tooltip */}
      {dateTip?.visible && (
        <div
          className="absolute bottom-4 z-20 pointer-events-none select-none bg-black/85 border border-neutral-700 text-[11px] text-neutral-200 px-2 py-1 rounded-md"
          style={{ left: Math.max(8, Math.min((chartContainerRef.current?.clientWidth || 0) - 8, dateTip.x)) - 24 }}
        >
          {dateTip.text}
        </div>
      )}
      {/* Measurement overlay (Shift + drag) */}
      {(() => {
        if (!rulerRef.current || !chartRef.current || !seriesRef.current) return null;
        const ts = chartRef.current.timeScale();
        const s = rulerRef.current.start; const e = rulerRef.current.end;
        const x1 = ts.timeToCoordinate(s.time as any);
        const x2 = ts.timeToCoordinate(e.time as any);
        const y1 = seriesRef.current.priceToCoordinate(s.price) ?? 0;
        const y2 = seriesRef.current.priceToCoordinate(e.price) ?? 0;
        if (x1 == null || x2 == null || y1 == null || y2 == null) return null;
        const left = Math.min(x1, x2); const right = Math.max(x1, x2);
        const top = Math.min(y1, y2); const bottom = Math.max(y1, y2);
        const up = e.price >= s.price;
        const color = up ? '#3b82f6' : '#ef4444';
        const fill = up ? 'rgba(59,130,246,0.18)' : 'rgba(239,68,68,0.18)';
        const border = up ? 'rgba(59,130,246,0.7)' : 'rgba(239,68,68,0.7)';
        const sSec = timeToSec(s.time) ?? 0; const eSec = timeToSec(e.time) ?? 0;
        const dtSec = Math.abs(eSec - sSec);
        const minutes = aggMinutesRef.current || parseIntervalToMinutes(interval) || 1;
        const bars = Math.max(1, Math.round(dtSec / (minutes * 60)));
        const pct = ((e.price - s.price) / s.price) * 100;
        const delta = e.price - s.price;
        const human = humanizeDuration(dtSec);
        // Volume sum if available via data attribute on last fetch
        let vol = 0;
        try {
          const start = Math.min(sSec, eSec); const end = Math.max(sSec, eSec);
          const candles = (seriesRef.current as any)?._data?._series?._data || [];
          // Fallback: we don't have direct volume in series; show only if accessible via DOM-less state (omitted for now)
        } catch {}
        const tip = `${delta.toFixed(2)} (${pct.toFixed(2)}%)  ${bars} bars, ${human}`;
        return (
          <>
            <svg className="absolute inset-0 z-20 pointer-events-none" width="100%" height="100%">
              <rect x={left} y={top} width={Math.max(1, right-left)} height={Math.max(1, bottom-top)} fill={fill} stroke={border} />
              <line x1={(left+right)/2} y1={top} x2={(left+right)/2} y2={bottom} stroke={border} />
              <line x1={left} y1={(top+bottom)/2} x2={right} y2={(top+bottom)/2} stroke={border} />
            </svg>
            <div
              className={`absolute z-30 pointer-events-none text-[11px] px-2 py-1 rounded-md border`
                + (up ? ' bg-blue-600 text-white border-blue-500' : ' bg-red-600 text-white border-red-500')}
              style={{ left: Math.max(8, Math.min((chartContainerRef.current?.clientWidth || 0) - 8, (left+right)/2 - 40)), top: Math.max(8, top - 28) }}
            >
              {tip}
            </div>
          </>
        );
      })()}
      <CommandPalette
        isOpen={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onSelectSymbol={(sym) => { try { (window as any).chartControls?.changePair?.(sym); } catch {} }}
        onSelectTimeframe={(tf) => { try { (window as any).chartControls?.changeTimeframe?.(tf); } catch {} }}
        currentSymbol={symbol}
      />
    </div>
  );
};

export default Chart;

// Helpers
function parseIntervalToMinutes(i: string): number | null {
  const m = i.toLowerCase();
  if (m.endsWith('m')) return parseInt(m, 10);
  if (m === '1h') return 60;
  if (m === '2h') return 120;
  if (m === '3h') return 180;
  if (m === '4h') return 240;
  if (m === '6h') return 360;
  if (m === '8h') return 480;
  if (m === '12h') return 720;
  if (m === '1d') return 1440;
  if (m === '1w') return 10080;
  return null;
}

function binanceWsSupports(interval: string): boolean {
  // Binance WS supports many intervals natively, but if we get custom ones (e.g., 3m),
  // we might still be fine. We choose to aggregate only for clearly unsupported custom frames.
  const supported = new Set([
    '1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M'
  ]);
  return supported.has(interval);
}

function formatTimeLabel(t: any, interval: string): string {
  try {
    let ms = 0;
    if (typeof t === 'number') {
      ms = t * 1000;
    } else if (t && typeof t === 'object' && 'year' in t && 'month' in t && 'day' in t) {
      const d = t as { year: number; month: number; day: number };
      ms = Date.UTC(d.year, (d.month as number) - 1, d.day);
    } else {
      return '';
    }
    const dt = new Date(ms);
    const isHigh = interval === '1d' || interval === '3d' || interval === '1w' || interval === '1M';
    if (isHigh) {
      // Date only
      return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit' }).format(dt);
    }
    // Intraday: date + time
    const date = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit' }).format(dt);
    const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(dt);
    return `${date}  ${time}`;
  } catch { return ''; }
}

function mapYahooToBinanceUSDT(yahooSymbol: string): string | null {
  // Expect format like "BTC-USD", "ETH-USD". Return "BTCUSDT" / "ETHUSDT".
  const m = /^([A-Z]{2,10})-USD$/i.exec(yahooSymbol);
  if (!m) return null;
  const base = m[1].toUpperCase();
  return `${base}USDT`;
}

function mapBinanceToYahoo(binanceSymbol: string): string | null {
  const m = /^([A-Z]{2,10})USDT$/i.exec(binanceSymbol);
  if (!m) return null;
  const base = m[1].toUpperCase();
  return `${base}-USD`;
}

function timeToSec(t: any): number | null {
  if (typeof t === 'number') return t;
  if (t && typeof t === 'object' && 'year' in t && 'month' in t && 'day' in t) {
    const d = t as { year: number; month: number; day: number };
    return Math.floor(Date.UTC(d.year, d.month - 1, d.day) / 1000);
  }
  return null;
}

function humanizeDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h}h ${mm}m`;
}

function copyPointerInit(e: PointerEvent | any): PointerEventInit {
  return {
    pointerId: (e as any).pointerId,
    pointerType: (e as any).pointerType,
    clientX: (e as any).clientX,
    clientY: (e as any).clientY,
    buttons: (e as any).buttons,
    button: (e as any).button,
    altKey: (e as any).altKey,
    ctrlKey: (e as any).ctrlKey,
    metaKey: (e as any).metaKey,
    shiftKey: (e as any).shiftKey,
    bubbles: true,
    cancelable: true,
  } as any;
}

function coordinateToTimeSec(ts: any, x: number, lastTimeSec: number | null, secPerBar: number): number | null {
  try {
    const t = ts.coordinateToTime(x);
    if (t != null) return typeof t === 'number' ? t : timeToSec(t);
  } catch {}
  if (lastTimeSec != null) {
    // Prefer logical coordinates which extrapolate beyond visible range
    try {
      const lx = ts.coordinateToLogical(x);
      const llast = ts.timeToLogical(lastTimeSec as any);
      if (typeof lx === 'number' && typeof llast === 'number') {
        const bars = Math.round(lx - llast);
        return lastTimeSec + bars * secPerBar;
      }
    } catch {}
    // Fallback: compute from pixel spacing of last two bars
    try {
      const pxLast = ts.timeToCoordinate(lastTimeSec as any);
      const pxPrev = ts.timeToCoordinate((lastTimeSec - secPerBar) as any);
      if (pxLast != null && pxPrev != null) {
        const spacing = pxLast - pxPrev || 1;
        const bars = Math.round((x - pxLast) / spacing);
        return lastTimeSec + bars * secPerBar;
      }
    } catch {}
    return lastTimeSec;
  }
  return null;
}
