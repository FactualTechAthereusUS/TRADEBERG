import type { NextApiRequest, NextApiResponse } from 'next';
import crypto from 'crypto';

type OrderRequest = {
  symbol: string; // e.g., BTCUSDT
  side: 'BUY' | 'SELL';
  type: 'MARKET' | 'LIMIT';
  // MARKET BUY can use quoteOrderQty; SELL uses quantity
  quantity?: string | number;
  quoteOrderQty?: string | number; // MARKET BUY
  price?: string | number; // LIMIT
  timeInForce?: 'GTC' | 'IOC' | 'FOK';
};

type ApiError = { error: string };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Only POST
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' } as ApiError);
  }

  // Parse body
  const body: OrderRequest = req.body || {};
  const { symbol, side, type, quantity, quoteOrderQty, price } = body || ({} as any);
  if (!symbol || !side || !type) {
    return res.status(400).json({ error: 'symbol, side, type required' } as ApiError);
  }

  const apiKey = process.env.BINANCE_API_KEY || '';
  const apiSecret = process.env.BINANCE_API_SECRET || '';
  const isTestnet = String(process.env.BINANCE_TESTNET || 'true').toLowerCase() === 'true';
  const baseUrl = isTestnet ? 'https://testnet.binance.vision' : 'https://api.binance.com';

  // If no keys, run in paper mode and echo the order; do NOT attempt network call
  if (!apiKey || !apiSecret) {
    return res.status(200).json({
      paper: true,
      echoed: { ...body, symbol: symbol.toUpperCase() },
      note: 'Paper mode: set BINANCE_API_KEY and BINANCE_API_SECRET to execute on Binance (testnet by default)'
    });
  }

  try {
    // Fetch exchange info for precision/filters
    const exInfo = await fetch(`${baseUrl}/api/v3/exchangeInfo?symbol=${encodeURIComponent(symbol.toUpperCase())}`, {
      headers: { 'X-MBX-APIKEY': apiKey },
    }).then(r => r.json());
    const sym = exInfo?.symbols?.[0];
    if (!sym) return res.status(400).json({ error: 'Invalid symbol' } as ApiError);

    const lotFilter = (sym.filters || []).find((f: any) => f.filterType === 'LOT_SIZE');
    const priceFilter = (sym.filters || []).find((f: any) => f.filterType === 'PRICE_FILTER');
    const stepSize = lotFilter ? parseFloat(lotFilter.stepSize) : 0.000001;
    const tickSize = priceFilter ? parseFloat(priceFilter.tickSize) : 0.01;

    const roundStep = (v: number, step: number) => {
      if (!Number.isFinite(v) || !Number.isFinite(step) || step <= 0) return v;
      const precision = Math.max(0, (String(step).split('.')[1] || '').length);
      const rounded = Math.floor(v / step) * step;
      return Number(rounded.toFixed(precision));
    };

    const params: Record<string, string> = {
      symbol: symbol.toUpperCase(),
      side,
      type,
      timestamp: String(Date.now()),
      recvWindow: '10000',
    };

    if (type === 'MARKET') {
      if (side === 'BUY') {
        if (!quoteOrderQty && !quantity) {
          return res.status(400).json({ error: 'quoteOrderQty or quantity required for MARKET BUY' } as ApiError);
        }
        if (quoteOrderQty) params.quoteOrderQty = String(quoteOrderQty);
        if (quantity) params.quantity = String(roundStep(Number(quantity), stepSize));
      } else {
        // SELL
        if (!quantity) return res.status(400).json({ error: 'quantity required for MARKET SELL' } as ApiError);
        params.quantity = String(roundStep(Number(quantity), stepSize));
      }
    } else if (type === 'LIMIT') {
      if (!quantity || !price) return res.status(400).json({ error: 'quantity and price required for LIMIT' } as ApiError);
      const tif = body.timeInForce || 'GTC';
      const priceRounded = roundStep(Number(price), tickSize);
      const qtyRounded = roundStep(Number(quantity), stepSize);
      params.timeInForce = tif;
      params.quantity = String(qtyRounded);
      params.price = String(priceRounded);
    } else {
      return res.status(400).json({ error: 'Unsupported order type' } as ApiError);
    }

    // Sign
    const qs = new URLSearchParams(params).toString();
    const signature = crypto.createHmac('sha256', apiSecret).update(qs).digest('hex');
    const url = `${baseUrl}/api/v3/order`; // place order

    const r = await fetch(`${url}?${qs}&signature=${signature}`, {
      method: 'POST',
      headers: {
        'X-MBX-APIKEY': apiKey,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });

    const text = await r.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    if (!r.ok) {
      return res.status(502).json({ error: json?.msg || `Binance error ${r.status}` });
    }
    return res.status(200).json({ live: true, order: json, testnet: isTestnet });
  } catch (e: any) {
    console.error('order error', e);
    return res.status(500).json({ error: e?.message || 'order_failed' } as ApiError);
  }
}


