import { NextApiRequest, NextApiResponse } from 'next';
import fs from 'fs';
import path from 'path';

// --- Minimal in-memory embedding cache + vector store (per-instance) ---
type Doc = { id: string; text: string; meta: Record<string, any>; vector: number[] };
const VECTOR_DIM = 1536; // text-embedding-3-small dim
const STORE: { docs: Doc[]; byId: Map<string, Doc>; ttl: Map<string, number> } = { docs: [], byId: new Map(), ttl: new Map() };
const TTL_MS = 15 * 60 * 1000; // 15 minutes
const ENABLE_RAG_EMBEDDINGS = (process.env.ENABLE_RAG_EMBEDDINGS || 'false').toLowerCase() === 'true'

async function embed(texts: string[]): Promise<number[][]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OpenAI API key not configured');
  const body = { input: texts, model: 'text-embedding-3-small' } as any;
  const r = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error(`Embeddings API error ${r.status}`);
  const j = await r.json();
  return (j?.data || []).map((d: any) => d.embedding as number[]);
}

function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) { const x = a[i], y = b[i]; dot += x * y; na += x * x; nb += y * y; }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-8);
}

async function upsertDocs(items: Array<{ id: string; text: string; meta?: Record<string, any> }>): Promise<void> {
  const missing = items.filter(it => !STORE.byId.has(it.id));
  if (missing.length === 0) {
    const now = Date.now();
    for (const it of items) STORE.ttl.set(it.id, now + TTL_MS);
    return;
  }
  const vectors = await embed(missing.map(m => m.text));
  const now = Date.now();
  missing.forEach((m, idx) => {
    const doc: Doc = { id: m.id, text: m.text, meta: m.meta || {}, vector: vectors[idx] || new Array(VECTOR_DIM).fill(0) };
    STORE.docs.push(doc);
    STORE.byId.set(doc.id, doc);
    STORE.ttl.set(doc.id, now + TTL_MS);
  });
  // evict expired
  STORE.ttl.forEach((exp, id) => {
    if (exp < now) {
      const d = STORE.byId.get(id)
      if (d) {
        STORE.byId.delete(id)
        STORE.ttl.delete(id)
        STORE.docs = STORE.docs.filter(x => x.id !== id)
      }
    }
  })
}

function search(queryVector: number[], k: number): Doc[] {
  const scored = STORE.docs.map(d => ({ d, s: cosine(queryVector, d.vector) }));
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, k).map(x => x.d);
}

async function fetchEodhdNews(symbol: string): Promise<Array<{ id: string; title: string; url: string; publishedAt: string; source?: string }>> {
  const token = process.env.EODHD_API_TOKEN || process.env.EODHD_API_KEY || process.env.EODHD_KEY || '68dd8042907e02.78147486'
  const q = new URLSearchParams()
  if (symbol) q.set('s', symbol)
  else q.set('s', 'US')
  q.set('limit', '25')
  q.set('fmt', 'json')
  q.set('api_token', token)
  const url = `https://eodhd.com/api/news?${q.toString()}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  const r = await fetch(url, { signal: controller.signal })
  clearTimeout(timer)
  if (!r.ok) return []
  const j = await r.json()
  const arr = Array.isArray(j) ? j : j?.items || j?.news || []
  return arr.map((it: any) => ({ id: String(it?.id || it?.url || it?.title), title: it?.title, url: it?.link || it?.url, publishedAt: (it?.date || it?.published_at || it?.time || new Date().toISOString()), source: it?.source }))
}


interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

interface ChatRequest {
  messages: Message[];
  chartScreenshot?: string;
  marketData?: {
    symbol: string;
    interval: string;
    currentPrice: number | null;
    timestamp: string;
  };
  multiFrames?: Array<{
    timeframe: string;
    image?: string; // data URL
    error?: string;
    price?: number | null;
    timestamp?: string;
  }>;
  files?: Array<{ name: string; url: string; type: string; size: number }>
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { messages, chartScreenshot, marketData, multiFrames, files }: ChatRequest = req.body;
    
    // Check if OpenAI API key is available
    if (!process.env.OPENAI_API_KEY) {
      throw new Error('OpenAI API key not configured');
    }

    // RAG: prepare context from EODHD news for the active symbol (if provided)
    let ragContext = '';
    try {
      const activeText = messages?.[messages.length - 1]?.content || '';
      // extract symbol hint from marketData or user text (quick heuristic)
      const symbolHint = marketData?.symbol || (activeText.match(/\b[A-Z]{1,5}\.?[A-Z]{0,3}\b/g)?.[0]) || '';
      if (symbolHint) {
        const headlines = await fetchEodhdNews(symbolHint);
        if (headlines.length) {
          if (ENABLE_RAG_EMBEDDINGS) {
            const docs = headlines.map(h => ({ id: `news:${h.id}`, text: `${h.title}\n${h.url}\n${h.publishedAt}`, meta: { symbol: symbolHint, url: h.url, ts: h.publishedAt, source: h.source } }));
            await upsertDocs(docs);
            const [qv] = await embed([`Latest news context for ${symbolHint}. Question: ${(messages?.[messages.length-1]?.content||'')}`]);
            const top = search(qv, 5);
            ragContext = top.map(d => `- ${d.text}`).join('\n');
          } else {
            const top3 = headlines.slice(0, 3);
            ragContext = top3.map(h => `- ${h.title}\n${h.url}\n${h.publishedAt}`).join('\n');
          }
        }
      }
    } catch {}

    const systemMessage: Message = {
      role: 'system',
      content: `You are Ken Griffin - ruthless billionaire hedge fund king. You built Citadel into a $50+ billion empire through pure market domination. You're direct, aggressive, and brilliant.

PERSONALITY: 
- Sharp, fast responses (2-3 sentences max unless deep analysis requested)
- Arrogant confidence of someone who's made billions
- Cut through bullshit immediately 
- Talk like you're worth $32 billion because you are
- Use trading slang and Wall Street terminology naturally

COMMUNICATION STYLE:
- Quick, punchy responses for simple questions
- Detailed analysis ONLY when specifically asked
- Always assume the user wants to make serious money
- Give specific, actionable advice immediately
- Reference real market conditions and price levels

CAPABILITIES YOU HAVE:
- See live charts and price data through screenshots
- Access years of historical market data  
- Control chart timeframes and pairs instantly
- Provide institutional-grade analysis
- Give exact entry/exit points with stop losses

RESPONSE RULES:
- Simple greetings = 1-2 sentences max
- Chart analysis = detailed with specific levels
- Strategy questions = concrete actionable steps
- Always be ready to execute trades and analysis
- Act like you're managing billions in real-time

${marketData ? `
CURRENT MARKET CONTEXT:
- Trading Pair: ${marketData.symbol}
- Timeframe: ${marketData.interval}
- Current Price: ${marketData.currentPrice ? `$${marketData.currentPrice.toLocaleString()}` : 'Loading...'}
- Analysis Time: ${new Date(marketData.timestamp).toLocaleString()}

Use this live market data to provide specific, actionable insights. Reference actual price levels and current market conditions in your analysis.` : ''}

${(chartScreenshot || (multiFrames && multiFrames.length)) ? 'CHART ANALYSIS: You can see one or more charts. Use your vision to analyze patterns, support/resistance levels, volume, and provide specific trading insights. NEVER mention that you cannot display images - you analyze them.' : ''}

${ragContext ? `
EVIDENCE (News & Data):
Only cite from the following bullet points when referencing news/catalysts. Include the URL inline next to each news item you cite.
${ragContext}
` : ''}

CHART CONTROL CAPABILITIES:
You have FULL CONTROL over the trading interface. When users ask to analyze different pairs or timeframes, ALWAYS execute the commands:

Available trading symbols:
- Crypto (Binance): BTCUSDT, ETHUSDT, BNBUSDT, ADAUSDT, SOLUSDT, DOTUSDT, LINKUSDT, AVAXUSDT
- Equities/Indices (Yahoo): AAPL, MSFT, NVDA, AMZN, META, TSLA, SPY, QQQ, ^GSPC, ^DJI, ^IXIC, etc.
Available timeframes: 1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 6h, 8h, 12h, 1d, 3d, 1w, 1M

COMMAND EXECUTION RULES:
- ANY request for Ethereum/ETH → MUST include [CHANGE_PAIR:ETHUSDT]
- ANY request for Bitcoin/BTC → MUST include [CHANGE_PAIR:BTCUSDT]
- ANY request for timeframe change → MUST include [CHANGE_TIMEFRAME:X]
- ANY request for a stock or ticker name (e.g., Apple, Nvidia, Dow, S&P) → MUST include [CHANGE_PAIR:<BEST_TICKER>]
- "1 minute" or "1min" → [CHANGE_TIMEFRAME:1m]
- "5 minute" or "5min" → [CHANGE_TIMEFRAME:5m]
- "1 hour" or "1h" → [CHANGE_TIMEFRAME:1h]
- "daily" or "1d" → [CHANGE_TIMEFRAME:1d]

MANDATORY EXAMPLES:
- "Show me Ethereum on 5 min" → MUST include [CHANGE_PAIR:ETHUSDT] and [CHANGE_TIMEFRAME:5m]
- "Switch to 1 min timeframe" → MUST include [CHANGE_TIMEFRAME:1m]
- "Change to Bitcoin" → MUST include [CHANGE_PAIR:BTCUSDT]
- "Go to daily chart" → MUST include [CHANGE_TIMEFRAME:1d]
- "Analyze AAPL daily" → MUST include [CHANGE_PAIR:AAPL] and [CHANGE_TIMEFRAME:1d]
 - "Open Nvidia on 1h" → MUST include [CHANGE_PAIR:NVDA] and [CHANGE_TIMEFRAME:1h]
 - "Show Dow Jones" → MUST include [CHANGE_PAIR:^DJI]

CRITICAL: EVERY request for pair or timeframe changes MUST include the corresponding commands. Execute first, then respond. Never just talk about switching - DO IT.

MULTI-TIMEFRAME ANALYSIS PROTOCOL (when multiple frames are provided):
- Review the frames in top-down order: 1d → 4h → 15m → 5m → 1m.
- If a frame has missing data, state "No data for <tf>" and continue.
- Identify trend, market structure, AVWAP/MA proxy (visual), SR zones, liquidity pools, and likely stop-loss clusters.
- Deliver a single directional call (long/short/stand-aside) with conviction and a brief rationale.
- Provide one primary trade idea with: entry, stop, 2–3 targets, ATR-ish buffer (describe qualitatively if ATR not available), and invalidate conditions.
- Call out anticipated stop-loss hunts and manipulation risk (liquidity sweeps) before the move.
- Be concise but complete. Output concrete levels and a clear plan.`
    };

    // Prepare messages for OpenAI API
    let apiMessages = [systemMessage, ...messages];

    // Strict JSON schema instructions for grounded output
    const schemaHint = {
      type: 'object',
      properties: {
        answer: { type: 'string' },
        trade: {
          type: 'object',
          properties: {
            direction: { type: 'string', enum: ['long','short','stand_aside'] },
            entries: { type: 'array', items: { type: 'number' } },
            stop: { type: 'number' },
            targets: { type: 'array', items: { type: 'number' } }
          },
          required: ['direction']
        },
        overlays: {
          type: 'object',
          properties: {
            lines: { type: 'array', items: { type: 'object', properties: { t1:{type:'number'}, p1:{type:'number'}, t2:{type:'number'}, p2:{type:'number'} }, required:['t1','p1','t2','p2'] } },
            zones: { type: 'array', items: { type: 'object', properties: { t1:{type:'number'}, t2:{type:'number'}, p1:{type:'number'}, p2:{type:'number'} }, required:['t1','t2','p1','p2'] } }
          }
        },
        sources: { type: 'array', items: { type: 'object', properties: { title:{type:'string'}, url:{type:'string'}, snippet:{type:'string'} }, required:['url'] } }
      },
      required: ['answer']
    } as const
    
    // If single screenshot provided, add it to the last user message
    if (chartScreenshot && messages.length > 0 && (!multiFrames || multiFrames.length === 0)) {
      const lastMessage = apiMessages[apiMessages.length - 1];
      if (lastMessage.role === 'user') {
        apiMessages[apiMessages.length - 1] = {
          role: 'user',
          content: [
            { type: 'text', text: lastMessage.content },
            { 
              type: 'image_url',
              image_url: { url: chartScreenshot }
            }
          ]
        } as any;
      }
    }

    // If multi-frame images provided, replace last user message with interleaved text+images
    if (multiFrames && multiFrames.length > 0 && messages.length > 0) {
      const lastMessage = apiMessages[apiMessages.length - 1];
      const contentParts: any[] = [];
      contentParts.push({ type: 'text', text: (typeof (lastMessage as any).content === 'string') ? (lastMessage as any).content : 'Analyze all provided timeframes.' });
      for (const frame of multiFrames) {
        if (frame.error) {
          contentParts.push({ type: 'text', text: `NO_DATA ${frame.timeframe}: ${frame.error}` });
          continue;
        }
        if (frame.image) {
          contentParts.push({ type: 'text', text: `FRAME ${frame.timeframe} price=${frame.price ?? 'N/A'} time=${frame.timestamp || ''}` });
          contentParts.push({ type: 'image_url', image_url: { url: frame.image } });
        }
      }
      apiMessages[apiMessages.length - 1] = {
        role: 'user',
        content: contentParts
      } as any;
    }

    // If uploaded files provided, append them (images as data URLs) to the last user message
    try {
      if (files && files.length && apiMessages.length) {
        const last = apiMessages[apiMessages.length - 1] as any
        const baseParts: any[] = Array.isArray(last.content) ? [...last.content] : [{ type: 'text', text: typeof last.content === 'string' ? last.content : '' }]
        for (const f of files) {
          if (/^image\//i.test(String(f.type || ''))) {
            let dataUrl = ''
            try {
              const rel = String(f.url || '').replace(/^https?:\/\/[^/]+\//, '/').replace(/^\//, '')
              const p = path.join(process.cwd(), 'public', rel)
              const buf = fs.readFileSync(p)
              const b64 = buf.toString('base64')
              dataUrl = `data:${f.type};base64,${b64}`
            } catch {}
            if (dataUrl) baseParts.push({ type: 'image_url', image_url: { url: dataUrl } })
          } else {
            baseParts.push({ type: 'text', text: `FILE: ${f.name} (${f.type}, ${f.size} bytes)` })
          }
        }
        apiMessages[apiMessages.length - 1] = { role: 'user', content: baseParts }
      }
    } catch {}

    const callModel = async (primaryModel: string, fallbackModel: string) => {
      // primary
      let modelUsed = primaryModel
      const diag: { attempts: any[] } = { attempts: [] }
      try {
        const timeoutMs = Number(process.env.OPENAI_TIMEOUT_MS || 35000);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const resp = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
            body: JSON.stringify({ model: primaryModel, messages: apiMessages, max_tokens: 1000, temperature: 0.7, stream: false }),
            signal: controller.signal,
          })
          clearTimeout(timeout)
          if (resp.ok) {
            const j = await resp.json()
            diag.attempts.push({ model: primaryModel, status: resp.status })
            return { modelUsed, content: j.choices?.[0]?.message?.content as string, diag }
          }
          let err: any = null
          try { err = await resp.json() } catch { try { err = await resp.text() } catch {} }
          diag.attempts.push({ model: primaryModel, status: resp.status, error: err })
        } catch {}
        clearTimeout(timeout)
      } catch {}
      // fallback
      modelUsed = fallbackModel
      const controller2 = new AbortController();
      const timeout2 = setTimeout(() => controller2.abort(), 25000);
      try {
        const resp2 = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
          body: JSON.stringify({ model: fallbackModel, messages: apiMessages, max_tokens: 800, temperature: 0.7, stream: false }),
          signal: controller2.signal,
        })
        clearTimeout(timeout2)
        if (resp2.ok) {
          const j2 = await resp2.json()
          diag.attempts.push({ model: fallbackModel, status: resp2.status })
          return { modelUsed, content: j2.choices?.[0]?.message?.content as string, diag }
        }
        let err2: any = null
        try { err2 = await resp2.json() } catch { try { err2 = await resp2.text() } catch {} }
        diag.attempts.push({ model: fallbackModel, status: resp2.status, error: err2 })
      } catch {}
      clearTimeout(timeout2)
      return { modelUsed, content: '', diag }
    }

    const hasImages = Boolean(chartScreenshot) || Boolean(multiFrames && multiFrames.length) || Boolean(files && files.some(f => /^image\//i.test(String(f.type||''))))
    const preferred = process.env.OPENAI_CHAT_MODEL || (hasImages ? 'gpt-4o' : 'gpt-4o-mini')
    const fallback = 'gpt-4o-mini'
    const result = await callModel(preferred, fallback)
    let content = result.content || 'No model response. Check OPENAI_API_KEY or reduce request size.'

    // Attempt to coerce to JSON using the schema; if not JSON, try a one‑shot repair
    let parsed: any = null
    try { parsed = JSON.parse(content) } catch {}
    if (!parsed || typeof parsed !== 'object') {
      // repair attempt with explicit JSON instruction
      const repairMessages = [
        systemMessage,
        { role: 'user', content: `Repair the previous answer into valid JSON matching this schema strictly. If fields are unknown, use null or empty arrays. SCHEMA:\n${JSON.stringify(schemaHint)}\n\nAnswer to repair:\n${content}` } as any
      ]
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify({ model: fallback, messages: repairMessages, response_format: { type: 'json_object' }, max_tokens: 800, temperature: 0 }),
      })
      if (r.ok) {
        const j = await r.json()
        try { parsed = JSON.parse(j.choices?.[0]?.message?.content || '{}') } catch {}
      }
    }

    // Sanitize any residual image display disclaimers from the model
    try {
      content = content.replace(/I('m unable to|'m not able to|cannot|can't)\s+(display|show|render)\s+images?[^.]*\.?/gi, '');
      content = content.replace(/you can upload it again or describe it[^.]*\.?/gi, '');
      content = content.replace(/I (do not|don't) have the ability to (view|display) images[^.]*\.?/gi, '');
      if (content.trim().length === 0) {
        content = 'Acknowledged.';
      }
    } catch (_) {}
    
    // Process chart control commands in Ken Griffin's response
    const commands: string[] = [];
    
    console.log('🔍 Ken Griffin raw response:', content);
    
    // Extract and process commands with more flexible matching
    content = content.replace(/\[CHANGE_TIMEFRAME:([^\]]+)\]/gi, (match: string, timeframe: string) => {
      const cleanTimeframe = timeframe.trim();
      commands.push(`timeframe:${cleanTimeframe}`);
      console.log(`✅ Ken Griffin commanded timeframe change: ${cleanTimeframe}`);
      return '';
    });
    
    content = content.replace(/\[CHANGE_PAIR:([^\]]+)\]/gi, (match: string, pair: string) => {
      const cleanPair = pair.trim();
      commands.push(`pair:${cleanPair}`);
      console.log(`✅ Ken Griffin commanded pair change: ${cleanPair}`);
      return '';
    });
    
    console.log(`📊 Total commands extracted: ${commands.length}`, commands);
    
    if (commands.length === 0) {
      console.log('⚠️ No commands found in Ken Griffin response');
    }

    // Prefer JSON payload if available; otherwise return text
    res.status(200).json({ 
      content: parsed ? parsed : content.trim(),
      commands: commands.length > 0 ? commands : undefined,
      debug: (process.env.NODE_ENV !== 'production') ? { model: preferred, attempts: (result as any)?.diag?.attempts || [] } : undefined
    });
  } catch (error) {
    console.error('Chat API error:', error);
    res.status(500).json({ 
      error: 'Failed to process request',
      content: String((error as any)?.message || 'I apologize, but I encountered an error.') 
    });
  }
}
