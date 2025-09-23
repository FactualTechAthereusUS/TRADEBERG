## Filings integration (local dev)

Environment variables (.env.local):

```
SEC_API_KEY=your-sec-api-io-key
SEC_USER_AGENT=your-name your-email@example.com
OPENAI_API_KEY=your-openai-key
FILINGS_DIR=./storage/filings
BASE_URL=http://localhost:3000
DATABASE_URL=postgres://user:pass@localhost:5432/app
```

Endpoints:

- `GET /api/filings/search?q=apple&ticker=AAPL&form=10-K,10-Q&size=10`
- `GET /api/filings/proxy?url=ENCODED_URL` (embed-safe proxy)

UI:

- Use `window.OPEN_FILING({ url })` or `window.OPEN_CITATION({ url, accession, spanId })` to open the Filings tab in `pages/wrapper.tsx`.

# AI Trading Dashboard

A production-ready Next.js web application that combines real-time cryptocurrency charting with AI-powered trading assistance.

## Features

- **Real-time Charting**: Live candlestick charts powered by Binance WebSocket API
- **AI Trading Assistant**: ChatGPT-like sidebar with OpenAI GPT-4 integration
- **Modern UI/UX**: Dark theme design inspired by Notion, ChatGPT, and TradingView
- **Responsive Design**: Optimized for desktop, tablet, and mobile devices
- **Multiple Trading Pairs**: Support for BTC/USDT, ETH/USDT, and other major pairs
- **Multiple Timeframes**: 1m, 5m, 15m, 1h, 4h, 1d intervals

## Tech Stack

- **Framework**: Next.js 14 with React 18
- **Styling**: TailwindCSS with custom dark theme
- **Animations**: Framer Motion for smooth transitions
- **Charting**: Lightweight Charts by TradingView
- **APIs**: Binance WebSocket (charts) + OpenAI GPT-4 (AI chat)

## Quick Start

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Start development server**:
   ```bash
   npm run dev
   ```

3. **Open your browser**:
   Navigate to `http://localhost:3000`

## Environment Setup

Create a `.env.local` file with your OpenAI API key:

```env
OPENAI_API_KEY=your_openai_api_key_here
```

*Note: For demo purposes, the API key is currently hardcoded in the chat API route.*

## Project Structure

```
├── components/
│   ├── Chart.tsx           # Real-time candlestick chart
│   └── ChatSidebar.tsx     # AI chat interface
├── pages/
│   ├── index.tsx           # Main application page
│   ├── _app.tsx            # App configuration
│   └── api/
│       └── chat.ts         # OpenAI API integration
├── styles/
│   └── globals.css         # Global styles and theme
└── config files...
```

## Key Components

### Chart Component
- Connects to Binance WebSocket for live data
- Supports multiple trading pairs and timeframes
- Built with lightweight-charts for professional trading interface

### Chat Sidebar
- ChatGPT-like interface with conversation history
- Integrates with OpenAI GPT-4 for trading analysis
- Responsive design with mobile drawer behavior

### Main Layout
- Split-screen design (75% chart, 25% chat on desktop)
- Mobile-first responsive approach
- Smooth animations and transitions

## Deployment

This app is ready for deployment on Vercel:

```bash
npm run build
```

## API Integrations

- **Binance API**: Real-time WebSocket streams for candlestick data
- **OpenAI API**: GPT-4 Chat Completions for trading assistance

## Browser Support

- Chrome/Chromium (recommended)
- Firefox
- Safari
- Edge

## Performance

- Real-time chart updates via WebSocket
- Optimized component rendering
- Lazy loading for optimal performance
- Mobile-responsive design

## License

MIT License - feel free to use for your own projects.
