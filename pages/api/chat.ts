import { NextApiRequest, NextApiResponse } from 'next';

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
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { messages, chartScreenshot, marketData, multiFrames }: ChatRequest = req.body;
    
    // Check if OpenAI API key is available
    if (!process.env.OPENAI_API_KEY) {
      throw new Error('OpenAI API key not configured');
    }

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

    const timeoutMs = Number(process.env.OPENAI_TIMEOUT_MS || 20000);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
      },
              body: JSON.stringify({
          model: (chartScreenshot || (multiFrames && multiFrames.length)) ? 'gpt-4o' : 'gpt-4o-mini',
          messages: apiMessages,
          max_tokens: 1000,
          temperature: 0.7,
          stream: false,
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json();
    let content = data.choices[0]?.message?.content || 'Sorry, I could not process your request.';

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

    res.status(200).json({ 
      content: content.trim(),
      commands: commands.length > 0 ? commands : undefined
    });
  } catch (error) {
    console.error('Chat API error:', error);
    res.status(500).json({ 
      error: 'Failed to process request',
      content: 'I apologize, but I encountered an error. Please try again.' 
    });
  }
}
