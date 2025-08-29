import React, { useEffect, useRef, useState, useCallback } from 'react';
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
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pollRef = useRef<number | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [currentPrice, setCurrentPrice] = useState<number | null>(null);
  const [isAtRightEdge, setIsAtRightEdge] = useState<boolean>(true);
  const [hoverBottom, setHoverBottom] = useState<boolean>(false);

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

  // Make chart functions globally available for AI access
  useEffect(() => {
    (window as any).chartAPI = {
      captureScreenshot: captureChartScreenshot,
      getCurrentData: getCurrentMarketData,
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

  useEffect(() => {
    if (!chartContainerRef.current) return;

    // Create chart
    const chart = createChart(chartContainerRef.current, {
      width: chartContainerRef.current.clientWidth,
      height: chartContainerRef.current.clientHeight,
      layout: {
        background: { color: '#1a1a1a' },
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

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(raf);
      try { ts.unsubscribeVisibleTimeRangeChange(updateRight); } catch {}
      chart.remove();
    };
  }, []);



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
        if (source === 'binance') {
          const response = await fetch(`/api/klines?symbol=${symbol}&interval=${interval}&limit=500`);
          const data = await response.json();
          const candlestickData: CandlestickData[] = data.map((kline: any) => ({
            time: (kline[0] / 1000) as Time,
            open: parseFloat(kline[1]),
            high: parseFloat(kline[2]),
            low: parseFloat(kline[3]),
            close: parseFloat(kline[4]),
          }));
          if (seriesRef.current) {
            seriesRef.current.setData(candlestickData);
            try { chartRef.current?.timeScale().fitContent(); } catch {}
          }
        } else if (source === 'yahoo') {
          const response = await fetch(`/api/yahoo/chart?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}`);
          const data = await response.json();
          const candles: CandlestickData[] = (data?.candles || []).map((c: any) => ({
            time: (c.t / 1000) as Time,
            open: c.o,
            high: c.h,
            low: c.l,
            close: c.c,
          }));
          if (seriesRef.current) {
            seriesRef.current.setData(candles);
            try { chartRef.current?.timeScale().fitContent(); } catch {}
          }
        } else if (source === 'dex') {
          // symbol formatted as chain:address
          const [chain, address] = symbol.split(':');
          const response = await fetch(`/api/dex/ohlcv?chain=${encodeURIComponent(chain)}&address=${encodeURIComponent(address)}&interval=${encodeURIComponent(interval)}`);
          const data = await response.json();
          const candles: CandlestickData[] = (data?.candles || []).map((c: any) => ({
            time: (c.t / 1000) as Time,
            open: c.o,
            high: c.h,
            low: c.l,
            close: c.c,
          }));
          if (seriesRef.current) {
            seriesRef.current.setData(candles);
            try { chartRef.current?.timeScale().fitContent(); } catch {}
          }
        }
        setIsLoading(false);
      } catch (error) {
        console.error('Error fetching historical data:', error);
        setIsLoading(false);
      }
    };
    fetchHistoricalData();
  }, [symbol, interval, source]);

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

    if (source === 'binance') {
      const ws = new WebSocket(`wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@kline_${interval}`);
      ws.onmessage = (event) => {
        const data: BinanceKlineData = JSON.parse(event.data);
        if (seriesRef.current) {
          const candlestick: CandlestickData = {
            time: (data.k.t / 1000) as Time,
            open: parseFloat(data.k.o),
            high: parseFloat(data.k.h),
            low: parseFloat(data.k.l),
            close: parseFloat(data.k.c),
          };
          setCurrentPrice(parseFloat(data.k.c));
          seriesRef.current.update(candlestick);
        }
      };
      ws.onerror = (error) => console.error('WebSocket error:', error);
      ws.onclose = () => console.log('WebSocket disconnected');
      wsRef.current = ws;
      return () => { try { ws.close(); } catch {} };
    } else if (source === 'yahoo') {
      // Yahoo: poll every 10s for latest candle and quote
      const poll = async () => {
        try {
          const r = await fetch(`/api/yahoo/chart?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&last=1`);
          const data = await r.json();
          const last = data?.candles?.slice(-1)[0];
          if (last && seriesRef.current) {
            const candle: CandlestickData = { time: (last.t / 1000) as Time, open: last.o, high: last.h, low: last.l, close: last.c };
            setCurrentPrice(last.c);
            seriesRef.current.update(candle);
          }
        } catch (e) {
          console.error('Yahoo poll error:', e);
        }
      };
      poll();
      pollRef.current = window.setInterval(poll, 10000);
      return () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };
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
            const candle: CandlestickData = { time: (last.t / 1000) as Time, open: last.o, high: last.h, low: last.l, close: last.c };
            setCurrentPrice(last.c);
            seriesRef.current.update(candle);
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
    </div>
  );
};

export default Chart;
