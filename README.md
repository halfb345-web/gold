# GOLD AI — Multi-Chart Navigation (XAUUSD)

Pure ES-module web app (no build step). Run: `python3 -m http.server 8080` then open `http://localhost:8080`.

## Pages
- **1M · 5M · 15M · 30M · 1H · 4H** — each page has its own chart, its own analysis engine, its own settings (overlays, zoom, forecast horizon, tab) and its own analysis/forecast log. Settings are kept when switching pages and across reloads.
- **ALL** — the six charts in a responsive grid (Auto / 1 / 2 / 3 columns).
- **AI** — Master analysis: weighted verdict, per-TF comparison, agreement matrix, disagreements, cross-timeframe confluence zones, price ladder, master log.
- Keyboard: `1`–`8` jump to pages, `←/→` move between them.

## Data (one synchronized source)
`MarketDataHub` owns one candle series per timeframe; every page reads from it.
- **Binance PAXG/USDT** (default, no key): live WebSocket, all 6 timeframes. PAXG is a gold-backed token that tracks spot XAUUSD closely but is not identical (small basis, 24/7 trading).
- **Twelve Data XAU/USD** (needs free API key, set in ⚙): real spot gold. Only the 1M series is polled (free plan = 8 req/min); 5M–4H are aggregated from it and re-synced periodically.

## Analysis (per timeframe, independent)
Market structure (BOS/CHOCH), Order Blocks, Breaker Blocks, Mitigation Blocks, Fair Value Gaps, Liquidity sweeps + equal highs/lows, premium/discount, rule-checked Elliott Wave (impulse / ABC), candlestick price action, EMA/RSI/MACD/ADX/ATR/Bollinger, blue forecast candles with 1σ/2σ uncertainty cone.
Forecasts are logged and scored against what price actually did once the horizon candle closes (direction hit-rate, 1σ/2σ coverage, mean error in ATR).

> Analysis is a decision aid, not financial advice. Forecast accuracy is shown in each page's Log tab — judge it by that record.

## Tests
`node test/unit.test.mjs` (engines on synthetic data) · `node test/e2e.mjs` (Playwright with a mocked feed; needs `playwright`).

## Scalp (لمس الخط)
`scalp/` — live M5/M15 signal dashboard (`index.html`) and chart (`chart.html`); bounce/break on EMA 21/50/200 with replayed win rate. Offline test: `node scalp/backtest.mjs` (currently negative after spread).
