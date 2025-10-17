import React, { useEffect, useMemo, useState } from 'react';

type Side = 'BUY' | 'SELL';
type OrderType = 'MARKET' | 'LIMIT';

interface ExecutionPanelProps {
  symbol: string; // e.g., BTCUSDT
  onClose?: () => void;
}

// Small helper to read the latest price from the chart's global API
function useCurrentPrice() {
  const [price, setPrice] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () => {
      try {
        const api = (window as any).chartAPI;
        if (api && typeof api.getCurrentData === 'function') {
          const d = api.getCurrentData();
          if (alive && d && typeof d.currentPrice === 'number') setPrice(d.currentPrice);
        }
      } catch {}
    };
    tick();
    const id = window.setInterval(tick, 800);
    return () => { alive = false; window.clearInterval(id); };
  }, []);
  return price;
}

const quickQty = ['0.01', '0.1', '1', '10'];

const ExecutionPanel: React.FC<ExecutionPanelProps> = ({ symbol, onClose }) => {
  const [side, setSide] = useState<Side>('BUY');
  const [type, setType] = useState<OrderType>('MARKET');
  const [amount, setAmount] = useState<string>(''); // quantity for SELL / LIMIT; quote for MARKET BUY
  const [limitPrice, setLimitPrice] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [lastResult, setLastResult] = useState<any>(null);
  const [error, setError] = useState<string>('');
  const [openAdv, setOpenAdv] = useState<boolean>(false);

  const currentPrice = useCurrentPrice();
  const isMarket = type === 'MARKET';
  const isBuy = side === 'BUY';

  const title = useMemo(() => `${side === 'BUY' ? 'Buy' : 'Sell'} ${symbol}`, [side, symbol]);

  const canSubmit = useMemo(() => {
    if (!symbol || !side || !type) return false;
    if (isMarket) {
      if (isBuy) return Boolean(amount && Number(amount) > 0);
      return Boolean(amount && Number(amount) > 0); // SELL quantity
    }
    // LIMIT
    return Boolean(amount && Number(amount) > 0 && limitPrice && Number(limitPrice) > 0);
  }, [symbol, side, type, amount, limitPrice, isMarket, isBuy]);

  const banner = useMemo(() => {
    const testnet = String(process.env.NEXT_PUBLIC_BINANCE_TESTNET || process.env.BINANCE_TESTNET || 'true').toLowerCase() === 'true';
    const hasKeys = Boolean(process.env.BINANCE_API_KEY) && Boolean(process.env.BINANCE_API_SECRET);
    if (!hasKeys) return { text: 'Paper mode (no API keys set)', tone: 'neutral' as const };
    return testnet
      ? { text: 'Testnet mode (Binance)', tone: 'info' as const }
      : { text: 'Live mode (Binance)', tone: 'warn' as const };
  }, []);

  const submit = async () => {
    if (!canSubmit || submitting) return;
    setSubmitting(true);
    setError('');
    setLastResult(null);
    try {
      const payload: any = {
        symbol: symbol.toUpperCase(),
        side,
        type,
      };
      if (isMarket) {
        if (isBuy) {
          // Prefer quote amount for MARKET BUY
          payload.quoteOrderQty = String(amount);
        } else {
          payload.quantity = String(amount);
        }
      } else {
        payload.quantity = String(amount);
        payload.price = String(limitPrice);
        payload.timeInForce = 'GTC';
      }
      const r = await fetch('/api/crypto/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || 'order_failed');
      setLastResult(j);
    } catch (e: any) {
      setError(e?.message || 'order_failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-black/95 border border-neutral-800 rounded-2xl shadow-2xl w-[360px] max-w-[92vw] text-white">
      {/* Header */}
      <div className="px-4 py-3 border-b border-neutral-800 flex items-center justify-between">
        <div className="text-sm font-semibold">{title}</div>
        <button onClick={onClose} className="text-neutral-400 hover:text-white">
          ×
        </button>
      </div>

      {/* Banner */}
      <div className={`px-4 py-2 text-xs border-b ${banner.tone === 'warn' ? 'bg-yellow-600/10 border-yellow-700 text-yellow-300' : banner.tone === 'info' ? 'bg-blue-600/10 border-blue-700 text-blue-300' : 'bg-neutral-900 border-neutral-800 text-neutral-300'}`}>
        {banner.text}
      </div>

      {/* Side tabs */}
      <div className="px-4 pt-3">
        <div className="grid grid-cols-2 gap-2">
          {(['BUY','SELL'] as Side[]).map(s => (
            <button
              key={s}
              onClick={() => setSide(s)}
              className={`py-2 rounded-lg text-sm border ${side === s ? (s === 'BUY' ? 'bg-emerald-600/30 border-emerald-500 text-emerald-200' : 'bg-rose-600/30 border-rose-500 text-rose-200') : 'bg-neutral-900 border-neutral-800 text-neutral-300 hover:bg-neutral-800'}`}
            >
              {s === 'BUY' ? 'Buy' : 'Sell'}
            </button>
          ))}
        </div>
      </div>

      {/* Type tabs */}
      <div className="px-4 pt-3">
        <div className="inline-flex rounded-lg overflow-hidden border border-neutral-800">
          {(['MARKET','LIMIT'] as OrderType[]).map(t => (
            <button
              key={t}
              onClick={() => setType(t)}
              className={`px-3 py-1.5 text-xs ${type === t ? 'bg-neutral-800 text-white' : 'bg-black text-neutral-400 hover:text-white'}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Form */}
      <div className="px-4 py-3 space-y-3">
        <div className="text-xs text-neutral-400">
          {currentPrice ? (
            <>Last: <span className="text-neutral-200">{currentPrice.toLocaleString()}</span></>
          ) : 'Last: —'}
        </div>

        {isMarket ? (
          <>
            <label className="block text-xs text-neutral-400 mb-1">
              {isBuy ? 'Amount (quote, e.g., USDT)' : 'Quantity (base)'}
            </label>
            <div className="flex gap-2">
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                placeholder={isBuy ? '100' : '0.01'}
                className="flex-1 bg-black border border-neutral-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-neutral-600"
              />
              <div className="flex gap-1">
                {quickQty.map(q => (
                  <button key={q} onClick={() => setAmount(q)} className="px-2 py-1 text-[11px] bg-neutral-900 border border-neutral-800 rounded-md text-neutral-300 hover:bg-neutral-800">{q}</button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            <div>
              <label className="block text-xs text-neutral-400 mb-1">Quantity</label>
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                placeholder={'0.01'}
                className="w-full bg-black border border-neutral-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-neutral-600"
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-400 mb-1">Limit price</label>
              <input
                value={limitPrice}
                onChange={(e) => setLimitPrice(e.target.value.replace(/[^0-9.]/g, ''))}
                placeholder={currentPrice ? String(currentPrice) : 'Price'}
                className="w-full bg-black border border-neutral-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-neutral-600"
              />
            </div>
          </>
        )}

        <div className="flex items-center gap-2">
          <label className="text-xs text-neutral-400">
            <input type="checkbox" className="mr-2 accent-neutral-500" checked={openAdv} onChange={(e) => setOpenAdv(e.target.checked)} />
            Advanced Trading Strategy
          </label>
        </div>

        {openAdv && (
          <div className="border border-neutral-800 rounded-lg p-3 bg-neutral-950">
            <div className="text-xs text-neutral-400">Placeholder for OCO/TP/SL. Coming next.</div>
          </div>
        )}

        <button
          onClick={submit}
          disabled={!canSubmit || submitting}
          className={`${isBuy ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'} disabled:bg-neutral-800 disabled:text-neutral-500 w-full py-2 rounded-xl text-sm font-semibold transition-colors`}
        >
          {submitting ? 'Placing…' : `${isBuy ? 'Buy' : 'Sell'} ${symbol}`}
        </button>

        {error && (
          <div className="text-xs text-red-400 mt-1">{error}</div>
        )}

        {lastResult && (
          <div className="mt-2 text-[11px] text-neutral-300 border border-neutral-800 bg-neutral-950 rounded-lg p-2 max-h-40 overflow-auto">
            <pre className="whitespace-pre-wrap break-words">{JSON.stringify(lastResult, null, 2)}</pre>
          </div>
        )}
      </div>
    </div>
  );
};

export default ExecutionPanel;


