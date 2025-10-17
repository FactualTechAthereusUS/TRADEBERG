import React, { useState, useEffect, useRef } from 'react';
import Head from 'next/head';
import { motion, AnimatePresence } from 'framer-motion';
import ChatSidebar from '../components/ChatSidebar';

interface FundData {
  fund: string;
  strategy: string;
  sept: string | number;
  ytdReturn: number;
}

const fundsData: FundData[] = [
  { fund: 'Bridgewater Pure Alpha II', strategy: 'Macro', sept: 6, ytdReturn: 26.4 },
  { fund: 'RV Capital Asia Opportunity Enhanced', strategy: 'Macro', sept: -0.9, ytdReturn: 18.7 },
  { fund: 'Arini', strategy: 'Macro', sept: 'NA', ytdReturn: 17 },
  { fund: 'AQR Apex Strategy', strategy: 'Multistrategy', sept: 4, ytdReturn: 15.6 },
  { fund: 'Coatue', strategy: 'Equities', sept: 5.7, ytdReturn: 14.7 },
  { fund: 'DE Shaw Oculus**', strategy: 'Multistrat Macro', sept: 3.5, ytdReturn: 14 },
  { fund: 'Anson Master Fund', strategy: 'Multistrat Equity', sept: 'NA', ytdReturn: 13.7 },
  { fund: 'Marshall Wace MN TOPS', strategy: 'Systematic', sept: 0.5, ytdReturn: 13.7 },
  { fund: 'Dymon Multi-Strategy', strategy: 'Multistrategy', sept: 1.2, ytdReturn: 13.1 },
  { fund: 'ExodusPoint', strategy: 'Multistrategy', sept: 1.9, ytdReturn: 12.3 },
  { fund: 'DE Shaw Composite**', strategy: 'Multistrategy', sept: 1.4, ytdReturn: 11.6 },
  { fund: 'Walleye', strategy: 'Multistrategy', sept: 0.4, ytdReturn: 10.5 },
  { fund: 'BlackRock STA', strategy: 'Multistrategy', sept: 1.3, ytdReturn: 11.4 },
  { fund: 'Man Strategies 1783', strategy: 'Multistrategy', sept: 2.4, ytdReturn: 10.1 },
  { fund: 'Balyasny', strategy: 'Multistrategy', sept: 1.3, ytdReturn: 10 },
  { fund: 'Schonfeld Fundamental Equity', strategy: 'Multistrat Equity', sept: 1.5, ytdReturn: 10 },
  { fund: 'Point72', strategy: 'Multistrategy', sept: 0.3, ytdReturn: 9.7 },
  { fund: 'Marshall Wace Eureka', strategy: 'Multistrategy', sept: 1.3, ytdReturn: 8 },
  { fund: 'LMR', strategy: 'Multistrategy', sept: -0.9, ytdReturn: 7.6 },
  { fund: 'Schonfeld Partners', strategy: 'Multistrategy', sept: 0.5, ytdReturn: 7 },
  { fund: 'Bridgewater AIA Labs Macro', strategy: 'AI/Macro', sept: 'NA', ytdReturn: 6.5 },
  { fund: 'Citadel', strategy: 'Multistrategy', sept: 0.2, ytdReturn: 5 },
  { fund: 'Winton Multi-Strategy', strategy: 'Multistrategy', sept: 2.2, ytdReturn: 2.2 }
];

const strategyColors: Record<string, string> = {
  'Macro': 'bg-blue-900/30 text-blue-300 border-blue-700/50',
  'Multistrategy': 'bg-purple-900/30 text-purple-300 border-purple-700/50',
  'Equities': 'bg-green-900/30 text-green-300 border-green-700/50',
  'Multistrat Macro': 'bg-indigo-900/30 text-indigo-300 border-indigo-700/50',
  'Multistrat Equity': 'bg-emerald-900/30 text-emerald-300 border-emerald-700/50',
  'Systematic': 'bg-orange-900/30 text-orange-300 border-orange-700/50',
  'AI/Macro': 'bg-cyan-900/30 text-cyan-300 border-cyan-700/50'
};

export default function FundsPerformance() {
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState<number>(384);
  const [sortConfig, setSortConfig] = useState<{ key: keyof FundData; direction: 'asc' | 'desc' } | null>({ key: 'ytdReturn', direction: 'desc' });
  const [filterStrategy, setFilterStrategy] = useState<string>('All');
  const layoutRef = useRef<HTMLDivElement | null>(null);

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

  const toggleChat = () => {
    setIsChatOpen(prev => !prev);
  };

  const handleSort = (key: keyof FundData) => {
    let direction: 'asc' | 'desc' = 'desc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'desc') {
      direction = 'asc';
    }
    setSortConfig({ key, direction });
  };

  const formatValue = (value: string | number, isPercent: boolean = false) => {
    if (value === 'NA') return 'NA';
    const num = typeof value === 'number' ? value : parseFloat(value.toString());
    if (isNaN(num)) return 'NA';
    
    const formatted = num.toFixed(1);
    if (isPercent) {
      const color = num >= 0 ? 'text-green-400' : 'text-red-400';
      return <span className={color}>{num >= 0 ? '+' : ''}{formatted}%</span>;
    }
    return formatted;
  };

  const uniqueStrategies = ['All', ...Array.from(new Set(fundsData.map(fund => fund.strategy)))];

  const filteredAndSortedData = React.useMemo(() => {
    let filtered = filterStrategy === 'All' ? fundsData : fundsData.filter(fund => fund.strategy === filterStrategy);
    
    if (sortConfig) {
      filtered = [...filtered].sort((a, b) => {
        const aVal = a[sortConfig.key];
        const bVal = b[sortConfig.key];
        
        if (aVal === 'NA' && bVal === 'NA') return 0;
        if (aVal === 'NA') return 1;
        if (bVal === 'NA') return -1;
        
        const aNum = typeof aVal === 'number' ? aVal : parseFloat(aVal.toString());
        const bNum = typeof bVal === 'number' ? bVal : parseFloat(bVal.toString());
        
        if (sortConfig.direction === 'asc') {
          return aNum - bNum;
        } else {
          return bNum - aNum;
        }
      });
    }
    
    return filtered;
  }, [sortConfig, filterStrategy]);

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
          <p className="text-notion-text-secondary">Loading Funds Performance...</p>
        </motion.div>
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>Hedge Fund Performance | AI Trading Dashboard</title>
        <meta name="description" content="Real-time hedge fund performance tracking with AI analysis" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
        <link rel="icon" href="/favicon.ico" />
      </Head>

      <div className="min-h-screen bg-notion-bg text-notion-text font-inter overflow-hidden">
        <div
          ref={layoutRef}
          className="relative h-screen min-w-0 select-none grid"
          style={!isMobile ? { gridTemplateColumns: isChatOpen ? `minmax(0,1fr) ${sidebarWidth}px` : 'minmax(0,1fr) 0px' } : { gridTemplateColumns: 'minmax(0,1fr)' }}
        >
          {/* Main Content Area */}
          <motion.div 
            className="flex flex-col"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
          >
            {/* Header */}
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

            {/* Main Content */}
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.2 }}
              className="flex-1 relative min-h-0 min-w-0 overflow-hidden p-6 bg-black"
            >
                <div className="h-full relative min-w-0 bg-black flex flex-col">
                {/* Page Header */}
                <div className="mb-4 flex-shrink-0">
                  <h1 className="text-2xl font-bold text-white mb-1">Hedge Fund Performance</h1>
                  <p className="text-neutral-400 text-sm">Real-time performance tracking of top hedge funds</p>
                </div>

                {/* Filters */}
                <div className="mb-4 flex flex-wrap gap-4 items-center flex-shrink-0">
                  <div className="flex items-center space-x-2">
                    <label className="text-sm text-neutral-400">Strategy:</label>
                    <select
                      value={filterStrategy}
                      onChange={(e) => setFilterStrategy(e.target.value)}
                      className="bg-black border border-neutral-700 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-neutral-600"
                    >
                      {uniqueStrategies.map(strategy => (
                        <option key={strategy} value={strategy}>{strategy}</option>
                      ))}
                    </select>
                  </div>
                  <div className="text-sm text-neutral-500">
                    Showing {filteredAndSortedData.length} funds
                  </div>
                </div>

                {/* Performance Table */}
                <div className="bg-black border border-neutral-800 rounded-xl overflow-hidden shadow-2xl flex-1 min-h-0">
                  <div className="overflow-x-auto h-full">
                     <table className="w-full text-sm">
                      <thead className="sticky top-0 z-10">
                        <tr className="border-b border-neutral-800 bg-black">
                          <th className="text-left p-2 text-xs font-semibold text-neutral-300">
                            <button
                              onClick={() => handleSort('fund')}
                              className="flex items-center space-x-1 hover:text-white transition-colors"
                            >
                              <span>Fund</span>
                              {sortConfig?.key === 'fund' && (
                                <svg className={`w-4 h-4 ${sortConfig.direction === 'desc' ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                                </svg>
                              )}
                            </button>
                          </th>
                          <th className="text-left p-2 text-xs font-semibold text-neutral-300">
                            <button
                              onClick={() => handleSort('strategy')}
                              className="flex items-center space-x-1 hover:text-white transition-colors"
                            >
                              <span>Strategy</span>
                              {sortConfig?.key === 'strategy' && (
                                <svg className={`w-4 h-4 ${sortConfig.direction === 'desc' ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                                </svg>
                              )}
                            </button>
                          </th>
                          <th className="text-right p-2 text-xs font-semibold text-neutral-300">
                            <button
                              onClick={() => handleSort('sept')}
                              className="flex items-center space-x-1 hover:text-white transition-colors ml-auto"
                            >
                              <span>Sept</span>
                              {sortConfig?.key === 'sept' && (
                                <svg className={`w-4 h-4 ${sortConfig.direction === 'desc' ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                                </svg>
                              )}
                            </button>
                          </th>
                          <th className="text-right p-2 text-xs font-semibold text-neutral-300">
                            <button
                              onClick={() => handleSort('ytdReturn')}
                              className="flex items-center space-x-1 hover:text-white transition-colors ml-auto"
                            >
                              <span>YTD Return</span>
                              {sortConfig?.key === 'ytdReturn' && (
                                <svg className={`w-4 h-4 ${sortConfig.direction === 'desc' ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                                </svg>
                              )}
                            </button>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredAndSortedData.map((fund, index) => (
                          <motion.tr
                            key={fund.fund}
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: index * 0.02 }}
                            className="border-b border-neutral-800/50 hover:bg-neutral-900/50 transition-colors h-10"
                          >
                             <td className="p-2">
                               <div className="text-white font-medium text-sm">{fund.fund}</div>
                             </td>
                             <td className="p-2">
                               <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${strategyColors[fund.strategy] || 'bg-neutral-800 text-neutral-300 border-neutral-700'}`}>
                                 {fund.strategy}
                               </span>
                             </td>
                             <td className="p-2 text-right">
                               <span className="text-neutral-300 font-mono text-sm">
                                 {formatValue(fund.sept)}
                               </span>
                             </td>
                             <td className="p-2 text-right">
                               <span className="font-mono font-semibold text-sm">
                                 {formatValue(fund.ytdReturn, true)}
                               </span>
                             </td>
                          </motion.tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  
                  {/* Footer Note */}
                   <div className="p-2 border-t border-neutral-800 bg-black">
                    <p className="text-xs text-neutral-500">**Through 9/26</p>
                  </div>
                </div>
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
