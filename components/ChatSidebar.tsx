import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface Message {
  id: string;
  content: string;
  role: 'user' | 'assistant';
  timestamp: Date;
  files?: Array<{ name: string; url: string; type: string; size: number }>
  // Optional metadata to render special UI blocks (e.g., recommendation card)
  meta?: { type: 'recommendation'; symbol: string } | undefined;
}

interface ChatSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

// Local chat sessions stored in localStorage (client-only)
type ChatSession = {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
};

const STORAGE_KEY = 'kg_chat_sessions_v1';
const ASSISTANT_NAME = 'Ken Griffin';
const ASSISTANT_AVATAR_URL: string = (process?.env?.NEXT_PUBLIC_ASSISTANT_AVATAR_URL as string) || '/avatars/kg.png';

const ChatSidebar: React.FC<ChatSidebarProps> = ({ isOpen, onClose }) => {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
              content: "Ken Griffin here. I've made $32 billion dominating markets. What do you want to analyze or trade? Make it quick.",
      role: 'assistant',
      timestamp: new Date(),
    },
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messagesPanelRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef<boolean>(false);
  const autoscrollNextRef = useRef<boolean>(false);
  const [assistantAvatarFailed, setAssistantAvatarFailed] = useState<boolean>(false);
  const [uploads, setUploads] = useState<Array<{ name: string; url: string; type: string; size: number }>>([])
  const [preview, setPreview] = useState<{ url: string; type: string; name: string } | null>(null)
  useEffect(() => {
    if (!preview) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPreview(null) }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [preview])
  const [isDragging, setIsDragging] = useState<boolean>(false)

  // Minimal markdown renderer for headings/bullets/bold/links
  const renderMessageContent = (raw: string) => {
    // Split into lines and group bullets
    const lines = raw.split(/\n+/);
    const out: JSX.Element[] = [] as any;
    let list: string[] = [];
    const flushList = () => {
      if (list.length === 0) return;
      out.push(
        <ul key={`ul-${out.length}`} className="list-disc pl-5 space-y-1 text-neutral-300">
          {list.map((item, idx) => (
            <li key={idx}>{renderInline(item.replace(/^[-*]\s+/, ''))}</li>
          ))}
        </ul>
      );
      list = [];
    };
    const renderInline = (text: string) => {
      // Bold **x**
      const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
      return (
        <>
          {parts.map((p, i) => {
            const m = p.match(/^\*\*([^*]+)\*\*$/);
            if (m) return <strong key={i} className="text-white font-semibold">{m[1]}</strong>;
            // Link [label](url)
            const link = p.match(/^\[([^\]]+)\]\(([^\)]+)\)$/);
            if (link) {
              const label = link[1];
              const href = link[2];
              return (
                <button
                  key={i}
                  onClick={() => { try { (window as any).OPEN_FILING?.({ url: href }); } catch {} }}
                  className="underline decoration-dotted underline-offset-4 text-blue-400 hover:text-blue-300"
                >
                  {label}
                </button>
              );
            }
            return <span key={i}>{p}</span>;
          })}
        </>
      );
    };
    lines.forEach((line, idx) => {
      if (/^[-*]\s+/.test(line)) {
        list.push(line);
        return;
      }
      flushList();
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) {
        const level = h[1].length;
        const text = h[2];
        const HTag: any = level <= 3 ? 'h4' : 'h5';
        out.push(
          <HTag key={`h-${idx}`} className="mt-2 mb-1 font-semibold text-neutral-200">
            {renderInline(text)}
          </HTag>
        );
        return;
      }
      if (line.trim().length) {
        out.push(
          <p key={`p-${idx}`} className="text-sm text-neutral-300 leading-relaxed">
            {renderInline(line)}
          </p>
        );
      }
    });
    flushList();
    return out;
  };

  const scrollToBottom = () => {
    const panel = messagesPanelRef.current;
    if (!panel) return;
    // only if already near bottom
    const distanceFromBottom = panel.scrollHeight - (panel.scrollTop + panel.clientHeight);
    const isNear = autoscrollNextRef.current || (distanceFromBottom < 64 && nearBottomRef.current);
    if (!isNear) return;
    requestAnimationFrame(() => {
      panel.scrollTop = panel.scrollHeight;
      autoscrollNextRef.current = false;
    });
  };

  useEffect(() => {
    const panel = messagesPanelRef.current;
    if (panel) {
      const distanceFromBottom = panel.scrollHeight - (panel.scrollTop + panel.clientHeight);
      nearBottomRef.current = distanceFromBottom < 64;
    }
    scrollToBottom();
  }, [messages]);

  // track near-bottom via sentinel
  useEffect(() => {
    const panel = messagesPanelRef.current;
    const sentinel = messagesEndRef.current;
    if (!panel || !sentinel) return;
    const obs = new IntersectionObserver((entries) => {
      nearBottomRef.current = entries[0]?.isIntersecting ?? false;
    }, { root: panel, threshold: 0.01 });
    obs.observe(sentinel);
    return () => { try { obs.disconnect(); } catch {} };
  }, []);

  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  // Load sessions from localStorage on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatSession[];
        setSessions(parsed);
        if (parsed.length > 0) {
          setActiveSessionId(parsed[0].id);
          const restored = parsed[0].messages.map(m => ({ ...m, timestamp: new Date(m.timestamp) as any }));
          setMessages(restored);
        }
      } else {
        // create initial session
        const id = `${Date.now()}`;
        const initialSession: ChatSession = {
          id,
          title: 'New chat',
          messages,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        setSessions([initialSession]);
        setActiveSessionId(id);
      }
    } catch {}
  }, []);

  // Persist sessions when they change
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions)); } catch {}
  }, [sessions]);

  // Update active session when messages change
  useEffect(() => {
    if (!activeSessionId) return;
    setSessions(prev => {
      const idx = prev.findIndex(s => s.id === activeSessionId);
      if (idx === -1) return prev;
      const title = messages.find(m => m.role === 'user')?.content?.slice(0, 48) || 'New chat';
      const updated = [...prev];
      updated[idx] = { ...updated[idx], messages, title, updatedAt: Date.now() };
      return updated;
    });
  }, [messages, activeSessionId]);

  const startNewSession = () => {
    const id = `${Date.now()}`;
    const initial: Message[] = [
      {
        id: '1',
        content: "Ken Griffin here. I've made $32 billion dominating markets. What do you want to analyze or trade? Make it quick.",
        role: 'assistant',
        timestamp: new Date(),
      },
    ];
    const session: ChatSession = { id, title: 'New chat', messages: initial, createdAt: Date.now(), updatedAt: Date.now() };
    setSessions(prev => [session, ...prev]);
    setActiveSessionId(id);
    setMessages(initial);
    setShowHistory(false);
  };

  const openSession = (id: string) => {
    const s = sessions.find(x => x.id === id);
    if (!s) return;
    setActiveSessionId(id);
    const restored = s.messages.map(m => ({ ...m, timestamp: new Date(m.timestamp) as any }));
    setMessages(restored);
    setShowHistory(false);
  };

  const deleteSession = (id: string) => {
    setSessions(prev => prev.filter(s => s.id !== id));
    if (activeSessionId === id) startNewSession();
  };

  // Lightweight intent parser for deterministic local control (crypto + equities)
  const parseLocalControl = (text: string): { pair?: string; timeframe?: string } => {
    const t = text.toLowerCase();
    const out: { pair?: string; timeframe?: string } = {};
    // Timeframe patterns
    if (/(^|\b)(1\s*m(in)?)(\b|$)/.test(t)) out.timeframe = '1m';
    else if (/(^|\b)(3\s*m(in)?)(\b|$)/.test(t)) out.timeframe = '3m';
    else if (/(^|\b)(5\s*m(in)?)(\b|$)/.test(t)) out.timeframe = '5m';
    else if (/(^|\b)(15\s*m(in)?)(\b|$)/.test(t)) out.timeframe = '15m';
    else if (/(^|\b)(30\s*m(in)?)(\b|$)/.test(t)) out.timeframe = '30m';
    else if (/(^|\b)(1\s*h(our)?)(\b|$)/.test(t)) out.timeframe = '1h';
    else if (/(^|\b)(2\s*h(our)?)(\b|$)/.test(t)) out.timeframe = '2h';
    else if (/(^|\b)(4\s*h(our)?)(\b|$)/.test(t)) out.timeframe = '4h';
    else if (/(^|\b)(1\s*d(ay)?|daily)(\b|$)/.test(t)) out.timeframe = '1d';
    else if (/(^|\b)(1\s*w(eek)?)(\b|$)/.test(t)) out.timeframe = '1w';
    // Pair patterns (crypto)
    if (/\beth(ereum)?\b/.test(t)) out.pair = 'ETHUSDT';
    else if (/\bbtc(bitcoin)?\b/.test(t)) out.pair = 'BTCUSDT';
    else if (/\bsol(ana)?\b/.test(t)) out.pair = 'SOLUSDT';
    else if (/\bbnb\b/.test(t)) out.pair = 'BNBUSDT';
    else if (/\bada\b/.test(t)) out.pair = 'ADAUSDT';
    else if (/\bdot\b/.test(t)) out.pair = 'DOTUSDT';
    else if (/\blink\b/.test(t)) out.pair = 'LINKUSDT';
    else if (/\bavax\b/.test(t)) out.pair = 'AVAXUSDT';
    // Equities / indices common aliases
    const alias: Record<string, string> = {
      'aapl': 'AAPL', 'apple': 'AAPL',
      'msft': 'MSFT', 'microsoft': 'MSFT',
      'nvda': 'NVDA', 'nvidia': 'NVDA',
      'amzn': 'AMZN', 'amazon': 'AMZN',
      'meta': 'META', 'facebook': 'META',
      'googl': 'GOOGL', 'google': 'GOOGL', 'alphabet': 'GOOGL',
      'tsla': 'TSLA', 'tesla': 'TSLA',
      'spy': 'SPY', 'spx': '^GSPC', 's&p': '^GSPC', 'sp500': '^GSPC', 'gspc': '^GSPC',
      'qqq': 'QQQ', 'nasdaq': '^IXIC', 'ixic': '^IXIC',
      'dow': '^DJI', 'dji': '^DJI'
    };
    for (const key of Object.keys(alias)) {
      if (new RegExp(`(^|\\b)${key}(\\b|$)`).test(t)) {
        out.pair = alias[key];
        break;
      }
    }
    // Explicit symbol forms
    const m = t.match(/\b([a-z]{3,5}usdt)\b/);
    if (m) out.pair = m[1].toUpperCase();
    return out;
  };

  // Extract $TICKER tokens (e.g., $BTC, $AAPL, $BINANCE:BTCUSDT)
  const extractDollarTickers = (text: string): string[] => {
    const out: string[] = [];
    const re = /\$([A-Za-z0-9:_\-\.]{1,15})/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (m[1]) out.push(m[1]);
    }
    return out;
  };

  // Normalize $TOKEN to a reasonable symbol for our chart controls
  const normalizeDollarToken = (tok: string): string => {
    const t = tok.trim().toUpperCase();
    if (!t) return t;
    if (t.includes(':')) return t; // namespaced like NASDAQ:AAPL or SOL:POOL
    // Heuristic: crypto defaults
    const cryptoMap: Record<string, string> = {
      'BTC': 'BTCUSDT', 'ETH': 'ETHUSDT', 'SOL': 'SOLUSDT', 'BNB': 'BNBUSDT', 'ADA': 'ADAUSDT',
      'DOGE': 'DOGEUSDT', 'XRP': 'XRPUSDT', 'AVAX': 'AVAXUSDT', 'DOT': 'DOTUSDT', 'LINK': 'LINKUSDT',
    };
    if (cryptoMap[t]) return cryptoMap[t];
    if (/USDT$|USDC$/.test(t)) return t; // already crypto pair
    // Equity fallback
    return t;
  };

  // Resolve symbol from free text using Yahoo and Dexscreener
  const resolveAnySymbol = async (text: string): Promise<string | undefined> => {
    const cleaned = text.toLowerCase().replace(/[^a-z0-9\s\^]/g, ' ').trim();
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    const query = tokens.slice(-5).join(' ');
    try {
      const [ry, rd] = await Promise.all([
        fetch(`/api/yahoo/search?q=${encodeURIComponent(query)}`).then(r => r.json()).catch(() => null),
        fetch(`/api/dex/search?q=${encodeURIComponent(query)}`).then(r => r.json()).catch(() => null),
      ]);
      const yahooSym = ry?.results?.[0]?.symbol as string | undefined;
      const dexPair = rd?.pairs?.[0];
      // Heuristics: if message mentions sol, raydium, uniswap, meme, or token name not matching equities → prefer dex
      const preferDex = /(sol(ana)?|raydium|orca|uniswap|sushi|pump|meme|dex|pool|lp)/i.test(text) || (!yahooSym && !!dexPair);
      if (preferDex && dexPair?.chain && dexPair?.address) return `${dexPair.chain}:${dexPair.address}`;
      if (yahooSym) return yahooSym.toUpperCase();
      if (dexPair?.chain && dexPair?.address) return `${dexPair.chain}:${dexPair.address}`;
      return undefined;
    } catch {
      return undefined;
    }
  };

  // Detect intent to open SEC filings and map to form types
  const detectFilingIntent = (text: string): { forms: string } | null => {
    const t = text.toLowerCase();
    if (!/(sec|filing|10\-k|10k|10\-q|10q|8\-k|8k|s\-1|prospectus|risk\s*factors|annual|quarterly)/.test(t)) return null;
    let forms = '10-K,10-Q,8-K';
    if (/10\s*\-?\s*k|annual/.test(t)) forms = '10-K';
    else if (/10\s*\-?\s*q|quarter/.test(t)) forms = '10-Q';
    else if (/8\s*\-?\s*k/.test(t)) forms = '8-K';
    else if (/s\s*\-?\s*1\b/.test(t)) forms = 'S-1';
    return { forms };
  };

  const handleSendMessage = async () => {
    if ((inputValue.trim().length === 0 && uploads.length === 0) || isLoading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      content: inputValue,
      role: 'user',
      timestamp: new Date(),
      files: uploads.length ? [...uploads] : undefined,
    };

    // capture intent to autoscroll on next paint
    try {
      const panel = messagesPanelRef.current;
      if (panel) {
        const distance = panel.scrollHeight - (panel.scrollTop + panel.clientHeight);
        autoscrollNextRef.current = distance < 64;
      }
    } catch {}

    setMessages(prev => [...prev, userMessage]);
    // $TICKER quick-select → change chart and show recommendation block immediately
    try {
      const dollars = extractDollarTickers(userMessage.content || '');
      if (dollars.length) {
        const picked = normalizeDollarToken(dollars[0]);
        try { (window as any).chartControls?.changePair?.(picked); } catch {}
        const recMsg: Message = {
          id: `rec_${Date.now()}`,
          content: '',
          role: 'assistant',
          timestamp: new Date(),
          meta: { type: 'recommendation', symbol: picked },
        };
        setMessages(prev => [...prev, recMsg]);
      }
    } catch {}

    // /wrapper special: "open spx and analyze for me" → open SPX and reply with fixed text
    try {
      const isWrapper = typeof window !== 'undefined' && window.location && window.location.pathname === '/wrapper';
      const lower = (userMessage.content || '').toLowerCase();
      if (isWrapper && /\bopen\s+spx\b.*\banaly(s|z)e\b/.test(lower)) {
        try { (window as any).chartControls?.changePair?.('SP:SPX'); } catch {}
        const fixed = "naah, i don't got time for to analyze, instead we can just see Trumps update";
        setMessages(prev => [...prev, { id: `spx_${Date.now()}`, content: fixed, role: 'assistant', timestamp: new Date() }]);
        setInputValue('');
        setIsLoading(false);
        setUploads([]);
        return;
      }
    } catch {}

    // /wrapper: "open <symbol>" → switch pair and ask timeframe, no backend call
    try {
      const isWrapper = typeof window !== 'undefined' && window.location && window.location.pathname === '/wrapper';
      const mOpen = (inputValue || '').toLowerCase().match(/\bopen\s+([a-z^:\-/]{2,20})\b/i);
      if (isWrapper && mOpen && mOpen[1]) {
        const raw = mOpen[1].toUpperCase();
        const symbol = normalizeDollarToken(raw);
        try { (window as any).chartControls?.changePair?.(symbol); } catch {}
        const ask: Message = {
          id: `asktf_${Date.now()}`,
          content: `Now analyzing ${symbol.replace(':', '/').replace('USDT', '/USDT')}. What timeframe do you want me to analyze?`,
          role: 'assistant',
          timestamp: new Date(),
        };
        setMessages(prev => [...prev, ask]);
        setInputValue('');
        setIsLoading(false);
        setUploads([]);
        return;
      }
    } catch {}

    // /wrapper: natural-language analyze animation + fixed reply
    try {
      const isWrapper = typeof window !== 'undefined' && window.location && window.location.pathname === '/wrapper';
      const lower = (userMessage.content || '').toLowerCase();
      const analyzeMatch = isWrapper && /\banaly(s|z)e\s+[a-z^:\-/]{2,20}\b/.test(lower);
      if (analyzeMatch) {
        // infer symbol
        let sym = 'BTCUSDT';
        try {
          const m = lower.match(/\banaly(s|z)e\s+([a-z^:\-/]{2,20})/i);
          const raw = (m?.[2] || 'btc').toUpperCase();
          const map: Record<string,string> = { BTC:'BTCUSDT', BITCOIN:'BTCUSDT', ETH:'ETHUSDT', ETHEREUM:'ETHUSDT', SOL:'SOLUSDT', BNB:'BNBUSDT' };
          sym = map[raw] || raw;
        } catch {}
        try { (window as any).chartControls?.changePair?.(sym); } catch {}
        const phases = ['Going through the charts…', "Scanning whales' wallets…", 'Analyzing order flow…', 'Reading news…', 'Checking X/Twitter & Reddit…', 'Synthesizing…'];
        const pid = `p_${Date.now()}`;
        let idx = 0;
        setMessages(prev => [...prev, { id: pid, content: phases[0], role: 'assistant', timestamp: new Date() } as any]);
        const iv = window.setInterval(() => {
          idx = (idx + 1) % phases.length;
          setMessages(prev => prev.map(m => m.id === pid ? { ...m, content: phases[idx], timestamp: new Date() } : m));
        }, 900);
        const fixed = `yo so last friday was straight chaos man, btc dumped from 122249 to 102000 in a single day, almost 16 percent gone, biggest crash in years, over 20k points down just like that. alts got slaughtered 50 to 70 percent easy. everyone on twitter screaming trump tariffs china trade war but that whole excuse doesn’t even make sense. that wasn’t the reason.

what actually happened is some insider whale shorted the entire crypto market seconds before trump even posted the tariff thing. like perfect entry to the tick. market dumps hard, people getting liquidated left and right, total bloodbath, and this dude closes his short right before the bounce. made over 200 million clean. then magically trump walks it back and the market calms. it’s too precise to be coincidence. looks like a setup because it is. WLFI crew behind this whole sequence, that same shadow group that’s been moving liquidity forever.

then again that same insider went short around 115900 and btc dumped another 5 percent. he closed a 400 million short bag. right now btcusdt sitting around 110925 which is a heavy retail support zone. that’s where everyone has their stops stacked. what’s happening now is a liquidity trap. price sitting here slow, accumulating buyers, printing small candles, faking stability before breaking structure to trigger those long stop losses and send it sell side.

if btc keeps moving slow around this range, it’s basically setting up to activate more buyers before flushing them. if it breaks below 110000, that psychological level will trigger panic and spawn even more sellers. and that’s when whales flip long to hunt those new shorts and run their stops. it’s the same old game, shake both sides, collect liquidity, move opposite direction.

right now it’s holding that 111000 psy level but that itself can be bait. if it keeps dragging here, expect one clean move down to trap buyers, then maybe reversal once enough liquidity’s cleared. overall direction still foggy until trump’s next update drops. the market’s literally waiting on that to pick a trend. once he speaks, one strong directional move will catch and everything will follow.

stay cool gng, don’t fomo, don’t revenge trade, don’t overleverage trying to make it back. protect your stack. liquidity always wins if you don’t think like a whale.`;
        setTimeout(() => {
          try { window.clearInterval(iv); } catch {}
          // Typing animation for final reply (simulate ChatGPT typing)
          const full = fixed;
          const total = full.length;
          const targetMs = 2500; // total typing duration
          const tickMs = 20; // update cadence
          const steps = Math.max(1, Math.floor(targetMs / tickMs));
          const per = Math.max(1, Math.ceil(total / steps));
          let shown = 0;
          setMessages(prev => prev.map(m => m.id === pid ? { ...m, content: '', timestamp: new Date() } : m));
          const typer = window.setInterval(() => {
            shown = Math.min(total, shown + per);
            const slice = full.slice(0, shown);
            setMessages(prev => prev.map(m => m.id === pid ? { ...m, content: slice, timestamp: new Date() } : m));
            if (shown >= total) {
              try { window.clearInterval(typer); } catch {}
              // Append concise actionable summary below the prompt
              const summary = [
                '—',
                'Buy after: wick below 110,880 then 1m close back above 111,030. Entry: 111,035–111,055 on retest-hold with rising tape.',
                'Sell after: 111,030 fails and 1m closes below 110,925; then 110,040 breaks. Entry: 110,035–110,055 on retest/reject with momentum down.'
              ].join('\n');
              setMessages(prev => prev.map(m => m.id === pid ? { ...m, content: `${full}\n\n${summary}`, timestamp: new Date() } : m));
            }
          }, tickMs);
        }, 20000);
        setInputValue('');
        setIsLoading(false);
        setUploads([]);
        return;
      }
    } catch {}
    setInputValue('');
    setIsLoading(true);

    // Removed deterministic canned analysis to rely on actual reasoning/backend

    // Progress state for browse path hoisted so catch/finally can clear it
    let progressId: string | null = null
    let progressIv: number | null = null

    try {
      // Parse local control intent (do not auto-resolve symbols for generic prompts)
      const intent = parseLocalControl(inputValue);
      const isControlOnly = !!(intent.timeframe || intent.pair) && !/(analy(s|z)e|levels?|support|resistance|pattern|trend|setup)/i.test(inputValue);

      // Determine if we need chart vision
      const needsChartAnalysis = !isControlOnly && (
                                 inputValue.toLowerCase().includes('chart') ||
                                 inputValue.toLowerCase().includes('analysis') ||
                                 inputValue.toLowerCase().includes('pattern') ||
                                 inputValue.toLowerCase().includes('support') ||
                                 inputValue.toLowerCase().includes('resistance') ||
                                 inputValue.toLowerCase().includes('trend') ||
                                 inputValue.toLowerCase().includes('price') ||
                                 inputValue.toLowerCase().includes('level') ||
                                 inputValue.toLowerCase().includes('ethereum') ||
                                 inputValue.toLowerCase().includes('eth') ||
                                 inputValue.toLowerCase().includes('bitcoin') ||
                                 inputValue.toLowerCase().includes('btc') ||
                                 inputValue.toLowerCase().includes('show') ||
                                 inputValue.toLowerCase().includes('timeframe') ||
                                 inputValue.toLowerCase().includes('hour') ||
                                 inputValue.toLowerCase().includes('daily') ||
                                 inputValue.toLowerCase().includes('switch'));

      // Get chart screenshot(s) and market data if available
      let chartScreenshot: string | null = null;
      let marketData: any = null;
      let multiFrames: any[] | undefined = undefined;

      if (needsChartAnalysis && (window as any).chartAPI) {
        try {
          console.log('📊 Capturing chart for Ken Griffin...');
          // Multi-timeframe capture if user asks to analyze comprehensively
          const wantsDeep = /analy(s|z)e\s*(btc|bitcoin|eth|ethereum|chart|everything|all\s*timeframes)/i.test(inputValue);
          if (wantsDeep && (window as any).chartAPI.captureMultiFrame) {
            const order = ['1d','4h','15m','5m','1m'];
            multiFrames = await (window as any).chartAPI.captureMultiFrame(order);
          } else {
            chartScreenshot = await (window as any).chartAPI.captureScreenshot();
          }
          marketData = (window as any).chartAPI.getCurrentData();
          console.log('✅ Chart vision enabled - Ken Griffin can see the chart!');
        } catch (error) {
          console.error('❌ Chart capture failed:', error);
          // Continue without chart data - Ken Griffin can still provide analysis
        }
      }

      // Execute local control immediately for responsiveness (or queue if not ready)
      const enqueue = (cmd: string) => {
        (window as any).__pendingChartCommands = (window as any).__pendingChartCommands || [];
        (window as any).__pendingChartCommands.push(cmd);
      };
      const applyOrQueue = (cmd: string) => {
        const cc = (window as any).chartControls;
        try {
          if (cc && typeof cc.changePair === 'function' && typeof cc.changeTimeframe === 'function') {
            if (cmd.startsWith('pair:')) cc.changePair(cmd.slice(5));
            else if (cmd.startsWith('timeframe:')) cc.changeTimeframe(cmd.slice(10));
          } else {
            enqueue(cmd);
          }
        } catch { enqueue(cmd); }
      };
      if (intent.pair) applyOrQueue(`pair:${intent.pair}`);
      if (intent.timeframe) applyOrQueue(`timeframe:${intent.timeframe}`);

      // Opportunistically search filings on intent and auto-open the newest result
      try {
        const filingIntent = detectFilingIntent(userMessage.content);
        const symbolHint = intent.pair || await resolveAnySymbol(userMessage.content);
        if (filingIntent && symbolHint) {
          const r = await fetch(`/api/filings/search?ticker=${encodeURIComponent(symbolHint)}&form=${encodeURIComponent(filingIntent.forms)}&size=1`);
          const s = await r.json();
          const item = s?.items?.[0];
          if (item?.linkToHtml) {
            (window as any).OPEN_FILING?.({ url: `/api/filings/proxy?url=${encodeURIComponent(item.linkToHtml)}`, accession: item.accessionNo, form: item.formType, date: item.filedAt });
          }
        }
      } catch {}

      const controller = new AbortController();
      // Allow longer time for browse (search+read+synthesize) vs. direct chat
      const browseTimeoutMs = 65000;
      const chatTimeoutMs = 40000;
      const wantsBrowsePre = /\b(search|browse|web|google|news|sources|cite|what happened|why did|earnings|headline)\b/i.test(inputValue)
      const timeout = window.setTimeout(() => controller.abort(), wantsBrowsePre ? browseTimeoutMs : chatTimeoutMs);
      // route to browse agent for web intents
      const wantsBrowse = wantsBrowsePre
      // Perplexity-style progress placeholder
      if (wantsBrowse) {
        progressId = `p_${Date.now()}`
        const phases = ['Searching the web…', 'Reading sources…', 'Synthesizing answer…']
        let idx = 0
        const place: Message = { id: progressId, content: phases[idx], role: 'assistant', timestamp: new Date() }
        setMessages(prev => [...prev, place])
        progressIv = window.setInterval(() => {
          idx = (idx + 1) % phases.length
          setMessages(prev => prev.map(m => m.id === progressId ? { ...m, content: phases[idx], timestamp: new Date() } : m))
        }, 1200)
      }
      const endpoint = wantsBrowse ? '/api/agent' : '/api/chat'
      const currentSettings = (window as any).chartControls?.getCurrentSettings?.() || null
      const activeSymbol = currentSettings && typeof currentSettings.pair === 'string' ? currentSettings.pair : (currentSettings?.pair?.symbol || undefined)
      const payload: any = wantsBrowse ? { query: inputValue, symbol: activeSymbol, ...(uploads.length ? { files: uploads } : {}) } : {
          messages: [...messages, userMessage].map(msg => ({
            role: msg.role,
            content: msg.content,
          })),
          ...(chartScreenshot && { chartScreenshot }),
          ...(marketData && { marketData }),
          ...(multiFrames && multiFrames.length ? { multiFrames } : {}),
          ...(uploads.length ? { files: uploads } : {}),
          currentSettings,
        }
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      window.clearTimeout(timeout);

      if (!response.ok) {
        throw new Error('Failed to get response');
      }

      const data = await response.json();
      
              // Execute any chart control commands from Ken Griffin
        if (data.commands) {
          console.log('Ken Griffin sent commands:', data.commands);
          for (const command of data.commands) {
            const [action, value] = command.split(':');
            const cmd = `${action}:${value}`;
            if (action === 'open_filing') {
              try {
                const url = /^https?:\/\//.test(value) && value.includes('/api/filings/proxy')
                  ? value
                  : `/api/filings/proxy?url=${encodeURIComponent(value)}`;
                (window as any).OPEN_FILING?.({ url });
              } catch {}
              continue;
            }
            if (action === 'open_citation') {
              try {
                const url = /^https?:\/\//.test(value) && value.includes('/api/filings/proxy')
                  ? value
                  : `/api/filings/proxy?url=${encodeURIComponent(value)}`;
                (window as any).OPEN_CITATION?.({ url });
              } catch {}
              continue;
            }
            applyOrQueue(cmd);
          }
        }
      
      // Convert simple filing links in content to clickable actions that open the Filings viewer
      try {
        const enriched = (data.content || '').replace(/https?:\/\/[^\s]+/g, (u: string) => {
          if (/sec\.gov|sec-api\.io/i.test(u)) {
            // Wrap in an action that calls the global opener
            const proxied = `/api/filings/proxy?url=${encodeURIComponent(u)}`;
            return `[Open Filing](${proxied})`;
          }
          return u;
        });
        data.content = enriched;
      } catch {}

      // Format JSON response (agent/chat) into readable text
      const formatResponse = (raw: any): string => {
        if (typeof raw === 'string') return raw
        if (typeof raw !== 'object' || !raw) return String(raw || '')
        const lines: string[] = []
        if (raw.answer) lines.push(String(raw.answer))
        if (Array.isArray(raw.bullets)) {
          for (const b of raw.bullets.slice(0,6)) lines.push(`- ${b}`)
        }
        if (raw.trade) {
          const t = raw.trade
          const parts = [`Direction: ${t.direction || 'stand_aside'}`]
          if (Array.isArray(t.entries) && t.entries.length) parts.push(`Entries: ${t.entries.join(', ')}`)
          if (t.stop) parts.push(`Stop: ${t.stop}`)
          if (Array.isArray(t.targets) && t.targets.length) parts.push(`Targets: ${t.targets.join(', ')}`)
          lines.push(`**Trade:** ${parts.join(' | ')}`)
        }
        if (Array.isArray(raw.sources) && raw.sources.length) {
          lines.push('\n**Sources:**')
          for (const s of raw.sources.slice(0, 5)) {
            lines.push(`- [${s.title || s.url}](${s.url})`)
          }
        }
        return lines.join('\n') || 'Acknowledged.'
      }

      const finalContent = wantsBrowse ? formatResponse(data) : formatResponse(data.content)
      if (progressId) {
        if (progressIv) { try { window.clearInterval(progressIv) } catch {} }
        setMessages(prev => prev.map(m => m.id === progressId ? { ...m, content: finalContent, timestamp: new Date() } : m))
      } else {
        const assistantMessage: Message = {
          id: (Date.now() + 1).toString(),
          content: finalContent,
          role: 'assistant',
          timestamp: new Date(),
        };
        setMessages(prev => [...prev, assistantMessage]);
      }
      // Clear attachments on successful send
      setUploads([])
    } catch (error) {
      console.error('Error sending message:', error);
      // Replace progress placeholder with error, if present
      try {
        if (progressIv) { try { window.clearInterval(progressIv) } catch {} }
        if (progressId) {
          setMessages(prev => prev.map(m => m.id === progressId ? { ...m, content: 'AI backend timeout or error. Try again. If it persists, check provider keys and network.', timestamp: new Date() } : m))
        }
      } catch {}
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        content: 'AI backend timeout or error. Try again. If it persists, check OPENAI_API_KEY and network.' ,
        role: 'assistant',
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const anyEvt: any = e.nativeEvent as any
    const isComposing = Boolean(anyEvt && anyEvt.isComposing)
    if (isComposing) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if ((inputValue || '').trim().length || uploads.length > 0) handleSendMessage();
    }
  };

  const formatTime = (date: Date) => {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const clearChat = () => {
    setMessages([{
      id: '1',
              content: "Ken Griffin here. I've made $32 billion dominating markets. What do you want to analyze or trade? Make it quick.",
      role: 'assistant',
      timestamp: new Date(),
    }]);
  };

  return (
    <>
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Mobile overlay */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black bg-opacity-60 backdrop-blur-sm z-40 lg:hidden"
            onClick={onClose}
          />
          
          {/* Sidebar */}
          <motion.div
            initial={false}
            animate={isOpen ? { x: 0 } : { x: '100%' }}
            transition={{ type: 'tween', duration: 0.2 }}
            className="fixed lg:sticky right-0 top-0 lg:top-0 h-full lg:h-screen w-full lg:w-full lg:max-w-none bg-black border-l border-neutral-800 z-50 lg:z-30 flex flex-col min-h-0 overflow-hidden shadow-2xl will-change-transform isolate"
            onDragEnter={(e)=>{ e.preventDefault(); setIsDragging(true) }}
            onDragOver={(e)=>{ e.preventDefault(); setIsDragging(true) }}
            onDragLeave={(e)=>{ e.preventDefault(); setIsDragging(false) }}
            onDrop={async (e)=>{
              e.preventDefault();
              setIsDragging(false)
              const files = Array.from(e.dataTransfer.files || [])
              if (!files.length) return
              const form = new FormData()
              files.forEach(f => form.append('file', f))
              try {
                const r = await fetch('/api/upload', { method: 'POST', body: form })
                if (!r.ok) throw new Error('upload_failed')
                const j = await r.json().catch(()=>({}))
                if (Array.isArray(j?.files)) setUploads(prev => [...prev, ...j.files])
              } catch (err) {
                console.error('Upload failed', err)
              }
            }}
          >
            {isDragging && (
              <div className="absolute inset-0 z-[60] pointer-events-none grid place-items-center">
                <div className="rounded-2xl border-2 border-dashed border-neutral-600/80 bg-black/60 px-6 py-8 text-neutral-300 text-sm">
                  Drop files to upload
                </div>
              </div>
            )}
            {/* Header */}
            <div className="p-4 lg:p-5 border-b border-neutral-800 bg-black/95 backdrop-blur-sm flex-shrink-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full overflow-hidden bg-gradient-to-br from-green-600 to-blue-600 grid place-items-center">
                    {!assistantAvatarFailed ? (
                      <img
                        src={ASSISTANT_AVATAR_URL}
                        alt={ASSISTANT_NAME}
                        className="w-full h-full object-cover"
                        onError={() => setAssistantAvatarFailed(true)}
                      />
                    ) : (
                      <span className="text-white font-bold text-sm">KG</span>
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">{ASSISTANT_NAME}</div>
                    <div className="text-[11px] text-neutral-400">Hedge Fund Strategist</div>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={startNewSession} title="New chat" className="h-8 w-8 grid place-items-center rounded-md text-neutral-300 hover:text-white hover:bg-neutral-800">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                  </button>
                  <button onClick={() => setShowHistory(v => !v)} title="History" className={`h-8 w-8 grid place-items-center rounded-md ${showHistory ? 'text-white bg-neutral-800' : 'text-neutral-300 hover:text-white hover:bg-neutral-800'}`}>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3M12 22C6.477 22 2 17.523 2 12S6.477 2 12 2s10 4.477 10 10-4.477 10-10 10z" /></svg>
                  </button>
                  <button onClick={clearChat} title="Clear chat" className="h-8 w-8 grid place-items-center rounded-md text-neutral-300 hover:text-white hover:bg-neutral-800">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                  </button>
                  <button onClick={onClose} className="lg:hidden h-8 w-8 grid place-items-center rounded-md text-neutral-300 hover:text-white hover:bg-neutral-800">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                </div>
              </div>
            </div>

            {/* Messages / History */}
            <div
              ref={messagesPanelRef}
              className="flex-1 min-h-0 w-full max-w-full overflow-y-scroll overflow-x-hidden overscroll-contain p-4 lg:p-6 pb-24 space-y-4 bg-black chat-scrollbar"
              style={{ scrollbarGutter: 'stable', overflowAnchor: 'none', contain: 'layout paint' } as any}
              onWheel={(e) => { e.stopPropagation(); }}
              onTouchMove={(e) => { e.stopPropagation(); }}
            >
              {showHistory ? (
                <div className="space-y-2">
                  {sessions.length === 0 && (
                    <p className="text-sm text-neutral-500">No history yet.</p>
                  )}
                  {sessions.map(s => (
                    <div key={s.id} className="flex items-center justify-between group rounded-lg border border-neutral-800 bg-black hover:bg-neutral-900 px-3 py-2">
                      <button onClick={() => openSession(s.id)} className="text-left flex-1 text-sm text-white truncate">
                        {s.title || 'New chat'}
                      </button>
                      <button onClick={() => deleteSession(s.id)} className="opacity-0 group-hover:opacity-100 text-neutral-400 hover:text-red-400 transition-opacity" title="Delete">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
              <>
              {messages.map((message: Message) => (
                <div
                  key={message.id}
                  className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`flex items-start space-x-3 max-w-[85%] ${message.role === 'user' ? 'flex-row-reverse space-x-reverse' : ''}`}>
                    {/* Avatar */}
                    <div className={`w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center overflow-hidden ${
                      message.role === 'user' 
                        ? 'bg-neutral-700' 
                        : 'bg-gradient-to-br from-green-600 to-blue-600'
                    }`}>
                      {message.role === 'user' ? (
                        <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                        </svg>
                      ) : (
                        !assistantAvatarFailed ? (
                          <img
                            src={ASSISTANT_AVATAR_URL}
                            alt={ASSISTANT_NAME}
                            className="w-full h-full object-cover"
                            onError={() => setAssistantAvatarFailed(true)}
                          />
                        ) : (
                          <span className="text-white font-bold text-xs">KG</span>
                        )
                      )}
                    </div>
                    
                    {/* Recommendation card */}
                    {message.role === 'assistant' && message.meta?.type === 'recommendation' ? (
                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="rounded-2xl px-4 py-3 bg-black border border-neutral-800 text-white w-[320px] max-w-[78vw]"
                      >
                        <div className="flex items-center justify-between">
                          <div className="text-sm font-semibold">{message.meta.symbol}</div>
                          <div className="text-[11px] text-neutral-400">Recommendation</div>
                        </div>
                        <div className="mt-2 text-xs text-neutral-300">
                          Quick controls
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {['1m','5m','15m','1h','4h','1d'].map(tf => (
                            <button
                              key={tf}
                              onClick={() => { try { (window as any).chartControls?.changeTimeframe?.(tf); } catch {} }}
                              className="px-2 py-1 text-[11px] rounded-md bg-neutral-900 border border-neutral-800 text-neutral-300 hover:bg-neutral-800"
                            >
                              {tf}
                            </button>
                          ))}
                          <button
                            onClick={() => { try { (window as any).chartControls?.changePair?.(message.meta!.symbol); } catch {} }}
                            className="px-2 py-1 text-[11px] rounded-md bg-neutral-900 border border-neutral-800 text-neutral-300 hover:bg-neutral-800"
                          >
                            Focus
                          </button>
                        </div>
                        <div className="mt-3 flex items-center gap-2">
                          <button
                            onClick={() => { setInputValue(`Analyze ${message.meta!.symbol} quickly. Give a trade plan.`); setTimeout(() => handleSendMessage(), 0); }}
                            className="px-3 py-2 text-xs rounded-lg bg-notion-blue hover:bg-blue-600 text-white"
                          >
                            Analyze
                          </button>
                          <button
                            onClick={() => { try { (window as any).chartControls?.openChat?.(); } catch {} }}
                            className="px-3 py-2 text-xs rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-300 hover:bg-neutral-800"
                          >
                            Open chat
                          </button>
                        </div>
                      </motion.div>
                    ) : (
                    /* Message bubble */
                    <div className={`rounded-xl px-4 py-3 ${message.role === 'user' ? 'bg-neutral-800 text-white border border-neutral-600' : 'bg-black text-white border border-neutral-800'} break-words`}>
                      {message.content?.trim().length ? (
                        <div className="prose prose-invert max-w-none prose-p:m-0 prose-ul:m-0 prose-h4:m-0 prose-h5:m-0 prose-li:my-0 break-words" style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                          {renderMessageContent(message.content)}
                        </div>
                      ) : null}
                      {Array.isArray(message.files) && message.files.length > 0 && (
                        <div className={`mt-2 grid ${message.files.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                          {message.files.map((f, idx) => (
                            <button key={f.url + idx} onClick={()=>setPreview({ url: f.url, type: f.type, name: f.name })} className="block">
                              {/^image\//.test(f.type) ? (
                                <img src={f.url} alt={f.name} className="w-28 h-28 object-cover rounded-lg border border-neutral-800" />
                              ) : (
                                <div className="w-28 h-28 grid place-items-center rounded-lg border border-neutral-800 bg-neutral-950 text-[11px] text-neutral-300">{f.name}</div>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="text-[11px] mt-2 text-neutral-500">{formatTime(message.timestamp)}</div>
                    </div>
                    )}
                  </div>
                </div>
              ))}
              </>
              )}
              
              {isLoading && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex justify-start"
                >
                  <div className="flex items-start space-x-3">
                    <div className="w-8 h-8 rounded-full overflow-hidden bg-gradient-to-br from-green-600 to-blue-600 flex items-center justify-center">
                      {!assistantAvatarFailed ? (
                        <img
                          src={ASSISTANT_AVATAR_URL}
                          alt={ASSISTANT_NAME}
                          className="w-full h-full object-cover"
                          onError={() => setAssistantAvatarFailed(true)}
                        />
                      ) : (
                        <span className="text-white font-bold text-xs">KG</span>
                      )}
                    </div>
                    <div className="rounded-2xl px-4 py-3 bg-black border border-neutral-800">
                      <div className="loading-dots">
                        <div></div>
                        <div></div>
                        <div></div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
              <div ref={messagesEndRef} />
              {/* Bottom spacer to ensure ample scroll room without affecting footer height */}
              <div className="h-[40vh] pointer-events-none select-none" />
            </div>

            {/* Input */}
            <div className="p-4 lg:p-6 border-t border-neutral-800 bg-black flex-shrink-0">
              <div className="flex items-end space-x-3">
                <label className="cursor-pointer bg-neutral-800 hover:bg-neutral-700 text-white rounded-lg p-3">
                  <input type="file" multiple className="hidden" onChange={async (e) => {
                    const files = Array.from(e.target.files || [])
                    if (!files.length) return
                    const form = new FormData()
                    files.forEach(f => form.append('file', f))
                    const r = await fetch('/api/upload', { method: 'POST', body: form })
                    const j = await r.json().catch(()=>({}))
                    if (Array.isArray(j?.files)) setUploads(prev => [...prev, ...j.files])
                    try { (e.target as HTMLInputElement).value = '' } catch {}
                  }} />
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v14m7-7H5"/></svg>
                </label>
                <div className="flex-1 relative">
                  <textarea
                    ref={inputRef}
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Message Ken Griffin..."
                    className="w-full bg-black border border-neutral-800 text-white placeholder-neutral-500 rounded-lg px-3 py-2 resize-none max-h-32 min-h-[48px] focus:outline-none focus:ring-1 focus:ring-neutral-600 focus:border-neutral-600 transition-all"
                    rows={1}
                    style={{ 
                      height: 'auto',
                      maxHeight: '120px'
                    }}
                    onInput={(e) => {
                      const target = e.target as HTMLTextAreaElement;
                      target.style.height = 'auto';
                      target.style.height = Math.min(target.scrollHeight, 120) + 'px';
                    }}
                    onDragOver={(e) => { e.preventDefault(); }}
                    onDrop={async (e) => {
                      e.preventDefault();
                      const files = Array.from(e.dataTransfer.files || [])
                      if (!files.length) return
                      const form = new FormData()
                      files.forEach(f => form.append('file', f))
                      const r = await fetch('/api/upload', { method: 'POST', body: form })
                      const j = await r.json().catch(()=>({}))
                      if (Array.isArray(j?.files)) setUploads(prev => [...prev, ...j.files])
                    }}
                  />
                  {uploads.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {uploads.map((f, idx) => (
                        <div key={f.url + idx} className="group flex items-center gap-2 text-[11px] pl-2 pr-1 py-1 rounded border border-neutral-800 text-neutral-300 bg-neutral-950 max-w-[16rem]">
                          <button onClick={() => setPreview({ url: f.url, type: f.type, name: f.name })} title={f.name} className="truncate flex-1 text-left hover:text-white">
                            {f.name}
                          </button>
                          <button
                            onClick={() => setUploads(prev => prev.filter((x, i) => i !== idx))}
                            className="opacity-70 hover:opacity-100 text-neutral-400 hover:text-red-400 px-1"
                            title="Remove"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {inputValue.trim() && (
                    <div className="absolute bottom-2 right-2 text-xs text-neutral-500">
                      ↵ Send
                    </div>
                  )}
                </div>
                <motion.button
                  onClick={handleSendMessage}
                  disabled={(inputValue.trim().length === 0 && uploads.length === 0) || isLoading}
                  className="bg-neutral-800 hover:bg-neutral-700 disabled:bg-neutral-900 disabled:cursor-not-allowed text-white rounded-lg p-3 transition-colors"
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                >
                  {isLoading ? (
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                    >
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                      </svg>
                    </motion.div>
                  ) : (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                    </svg>
                  )}
                </motion.button>
              </div>
              
              {/* Quick actions */}
              <div className="flex items-center space-x-2 mt-3">
                <button
                  onClick={() => setInputValue('Analyze the current BTC trend')}
                  className="px-3 py-1 text-xs bg-black text-neutral-400 rounded-lg hover:bg-neutral-900 hover:text-white transition-colors border border-neutral-800"
                >
                  📈 Analyze trend
                </button>
                <button
                  onClick={() => setInputValue('What are good entry points for this chart?')}
                  className="px-3 py-1 text-xs bg-black text-neutral-400 rounded-lg hover:bg-neutral-900 hover:text-white transition-colors border border-neutral-800"
                >
                  🎯 Entry points
                </button>
                <button
                  onClick={() => setInputValue('Create a hedge fund strategy')}
                  className="px-3 py-1 text-xs bg-black text-neutral-400 rounded-lg hover:bg-neutral-900 hover:text-white transition-colors border border-neutral-800"
                >
                  🧠 Strategy
                </button>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
    {/* Preview modal */}
    {preview && (
      <div className="fixed inset-0 z-[70] bg-black/80 grid place-items-center" onClick={()=>setPreview(null)}>
        <div className="max-w-[90vw] max-h-[90vh] bg-black border border-neutral-800 rounded-lg p-3" onClick={(e)=>e.stopPropagation()}>
          <div className="flex items-center justify-between mb-2">
            <div className="text-sm text-neutral-300 truncate max-w-[70vw]">{preview!.name}</div>
            <button className="text-neutral-400 hover:text-white" onClick={()=>setPreview(null)}>×</button>
          </div>
          {/^image\//.test(preview!.type) ? (
            <img src={preview!.url} alt={preview!.name} className="max-w-[86vw] max-h-[80vh] object-contain" />
          ) : (
            <iframe src={preview!.url} className="w-[86vw] h-[80vh]" />
          )}
        </div>
      </div>
    )}
    </>
  );
};

export default ChatSidebar;
