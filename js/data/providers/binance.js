// Binance public market data: PAXG/USDT (1 PAXG = 1 troy oz of gold, tracks XAUUSD closely).
// No API key needed. One combined WebSocket carries all six timeframes => one synchronized feed.
import { TIMEFRAMES } from '../../core/timeframes.js';
import { binanceKlines } from '../../core/net.js';

const WS_HOSTS = ['wss://data-stream.binance.vision', 'wss://stream.binance.com:9443'];
const SYMBOL = 'PAXGUSDT';

export class BinanceProvider {
  constructor() {
    this.id = 'binance';
    this.symbolLabel = 'XAUUSD · PAXG/USDT';
    this.isProxy = true;
    this.hasVolume = true;
    this.streamsAllTimeframes = true;
    this._ws = null;
    this._stopped = true;
    this._retry = 0;
    this._hostIdx = 0;
  }

  // Timeout + host fallback live in net.js, so a blocked host can't hang the page.
  history(tf, limit = 600) {
    return binanceKlines(SYMBOL, tf.binance, limit);
  }

  // onKline(tfId, bar, isClosed) ; onStatus(state, detail)
  start(onKline, onStatus) {
    this._stopped = false;
    const streams = TIMEFRAMES.map(t => `${SYMBOL.toLowerCase()}@kline_${t.binance}`).join('/');
    const connect = () => {
      if (this._stopped) return;
      const host = WS_HOSTS[this._hostIdx % WS_HOSTS.length];
      onStatus('connecting', host);
      let ws;
      try { ws = new WebSocket(`${host}/stream?streams=${streams}`); }
      catch (e) { onStatus('error', e.message); return this._schedule(connect); }
      this._ws = ws;
      ws.onopen = () => { this._retry = 0; onStatus('live', 'WebSocket'); };
      ws.onmessage = ev => {
        try {
          const msg = JSON.parse(ev.data);
          const k = msg?.data?.k;
          if (!k) return;
          const tf = TIMEFRAMES.find(t => t.binance === k.i);
          if (!tf) return;
          onKline(tf.id, { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v }, !!k.x);
        } catch (e) { console.warn('[binance] bad message', e); }
      };
      ws.onerror = () => onStatus('error', 'WebSocket error');
      ws.onclose = () => {
        if (this._stopped) return;
        onStatus('reconnecting', '');
        this._hostIdx++;
        this._schedule(connect);
      };
    };
    connect();
  }

  _schedule(fn) {
    const delay = Math.min(30_000, 1000 * 2 ** this._retry++);
    setTimeout(fn, delay);
  }

  stop() {
    this._stopped = true;
    try { this._ws?.close(); } catch { /* ignore */ }
    this._ws = null;
  }
}
