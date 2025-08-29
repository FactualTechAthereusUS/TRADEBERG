import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface Message {
  id: string;
  content: string;
  role: 'user' | 'assistant';
  timestamp: Date;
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

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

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

  const handleSendMessage = async () => {
    if (!inputValue.trim() || isLoading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      content: inputValue,
      role: 'user',
      timestamp: new Date(),
    };

    setMessages(prev => [...prev, userMessage]);
    setInputValue('');
    setIsLoading(true);

    try {
      // Parse local control intent
      let intent = parseLocalControl(inputValue);
      // If pair not found, try resolving via Yahoo or Dex search
      if (!intent.pair) {
        const resolved = await resolveAnySymbol(inputValue);
        if (resolved) intent = { ...intent, pair: resolved.toUpperCase() };
      }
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

      // Get chart screenshot and market data if available
      let chartScreenshot: string | null = null;
      let marketData: any = null;

      if (needsChartAnalysis && (window as any).chartAPI) {
        try {
          console.log('📊 Capturing chart for Ken Griffin...');
          chartScreenshot = await (window as any).chartAPI.captureScreenshot();
          marketData = (window as any).chartAPI.getCurrentData();
          console.log('✅ Chart vision enabled - Ken Griffin can see the chart!');
        } catch (error) {
          console.error('❌ Chart capture failed:', error);
          // Continue without chart data - Ken Griffin can still provide analysis
        }
      }

      // Execute local control immediately for responsiveness
      if ((window as any).chartControls) {
        if (intent.pair) {
          try { (window as any).chartControls.changePair(intent.pair); } catch {}
        }
        if (intent.timeframe) {
          try { (window as any).chartControls.changeTimeframe(intent.timeframe); } catch {}
        }
      }

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: [...messages, userMessage].map(msg => ({
            role: msg.role,
            content: msg.content,
          })),
          ...(chartScreenshot && { chartScreenshot }),
          ...(marketData && { marketData }),
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to get response');
      }

      const data = await response.json();
      
              // Execute any chart control commands from Ken Griffin
        if (data.commands && (window as any).chartControls) {
          console.log('Ken Griffin sent commands:', data.commands);
          for (const command of data.commands) {
            const [action, value] = command.split(':');
            console.log(`Executing command: ${action} = ${value}`);
            try {
              if (action === 'timeframe') {
                const result = (window as any).chartControls.changeTimeframe(value);
                console.log('Timeframe change result:', result);
              } else if (action === 'pair') {
                const result = (window as any).chartControls.changePair(value);
                console.log('Pair change result:', result);
              }
            } catch (error) {
              console.error('Command execution failed:', error);
            }
          }
        } else if (data.commands) {
          console.log('Commands received but chartControls not available:', data.commands);
        }
      
      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        content: data.content,
        role: 'assistant',
        timestamp: new Date(),
      };

      setMessages(prev => [...prev, assistantMessage]);
    } catch (error) {
      console.error('Error sending message:', error);
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        content: "I'm sorry, I encountered an error. Please try again.",
        role: 'assistant',
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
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
            className="fixed lg:relative right-0 top-0 h-full w-full lg:w-full max-w-md lg:max-w-none bg-black border-l border-neutral-800 z-50 lg:z-30 flex flex-col shadow-2xl will-change-transform"
          >
            {/* Header */}
            <div className="flex items-center justify-between p-4 lg:p-6 border-b border-neutral-800 bg-black">
              <div className="flex items-center space-x-3">
                <div className="w-8 h-8 bg-gradient-to-br from-green-600 to-blue-600 rounded-full flex items-center justify-center">
                  <span className="text-white font-bold text-sm">KG</span>
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-white">Ken Griffin</h2>
                  <p className="text-xs text-neutral-400">Hedge Fund Strategist</p>
                </div>
              </div>
              <div className="flex items-center space-x-2">
                <button
                  onClick={startNewSession}
                  className="p-2 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded-lg transition-colors"
                  title="New chat"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                </button>
                <button
                  onClick={() => setShowHistory(v => !v)}
                  className={`p-2 ${showHistory ? 'text-white bg-neutral-800' : 'text-neutral-400'} hover:text-white hover:bg-neutral-800 rounded-lg transition-colors`}
                  title="History"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3M12 22C6.477 22 2 17.523 2 12S6.477 2 12 2s10 4.477 10 10-4.477 10-10 10z" />
                  </svg>
                </button>
                <button
                  onClick={clearChat}
                  className="p-2 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded-lg transition-colors"
                  title="Clear chat"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
                <button
                  onClick={onClose}
                  className="lg:hidden p-2 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded-lg transition-colors"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Messages / History */}
            <div className="flex-1 overflow-y-auto p-4 lg:p-6 space-y-4 bg-black">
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
              <AnimatePresence>
                {messages.map((message, index) => (
                  <motion.div
                    key={message.id}
                    initial={{ opacity: 0, y: 20, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -20, scale: 0.95 }}
                    transition={{ delay: index * 0.05 }}
                    className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div className={`flex items-start space-x-3 max-w-[85%] ${message.role === 'user' ? 'flex-row-reverse space-x-reverse' : ''}`}>
                      {/* Avatar */}
                      <div className={`w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center ${
                        message.role === 'user' 
                          ? 'bg-neutral-700' 
                          : 'bg-gradient-to-br from-green-600 to-blue-600'
                      }`}>
                        {message.role === 'user' ? (
                          <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                          </svg>
                        ) : (
                          <span className="text-white font-bold text-xs">KG</span>
                        )}
                      </div>
                      
                      {/* Message bubble */}
                      <div className={`rounded-2xl px-4 py-3 ${
                        message.role === 'user' 
                          ? 'bg-neutral-800 text-white border border-neutral-600' 
                          : 'bg-black text-white border border-neutral-800'
                      }`}>
                        <p className="text-sm leading-relaxed whitespace-pre-wrap">{message.content}</p>
                        <p className={`text-xs mt-2 opacity-70`}>
                          {formatTime(message.timestamp)}
                        </p>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
              )}
              
              {isLoading && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex justify-start"
                >
                  <div className="flex items-start space-x-3">
                    <div className="w-8 h-8 bg-gradient-to-br from-green-600 to-blue-600 rounded-full flex items-center justify-center">
                      <span className="text-white font-bold text-xs">KG</span>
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
            </div>

            {/* Input */}
            <div className="p-4 lg:p-6 border-t border-neutral-800 bg-black">
              <div className="flex items-end space-x-3">
                <div className="flex-1 relative">
                  <textarea
                    ref={inputRef}
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyPress={handleKeyPress}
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
                  />
                  {inputValue.trim() && (
                    <div className="absolute bottom-2 right-2 text-xs text-neutral-500">
                      ↵ Send
                    </div>
                  )}
                </div>
                <motion.button
                  onClick={handleSendMessage}
                  disabled={!inputValue.trim() || isLoading}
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
  );
};

export default ChatSidebar;
