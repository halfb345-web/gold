// MarketDataHub — the ONE data source every page reads from.
// Holds one candle series per timeframe, all fed by a single provider/feed, so every
// chart and every engine sees the same synchronized market state.
import { Emitter } from '../core/emitter.js';
import { TIMEFRAMES, tfById } from '../core/timeframes.js';
import { BinanceProvider } from './providers/binance.js';
import { TwelveDataProvider } from './providers/twelvedata.js';

const MAX_BARS = 1000;

export class MarketDataHub extends Emitter {
  constructor() {
    super();
    this.series = new Map(TIMEFRAMES.map(t => [t.id, { bars: [], version: 0, loaded: false, error: null }]));
    this.provider = null;
    this.status = { state: 'idle', detail: '' };
    this.lastPrice = null;
    this.lastUpdate = 0;
  }

  static createProvider(cfg) {
    if (cfg.provider === 'twelvedata' && cfg.tdApiKey) {
      return new TwelveDataProvider({ apiKey: cfg.tdApiKey, pollSeconds: cfg.tdPollSeconds });
    }
    return new BinanceProvider();
  }

  get symbolLabel() { return this.provider?.symbolLabel || 'XAUUSD'; }
  bars(tfId) { return this.series.get(tfId).bars; }
  version(tfId) { return this.series.get(tfId).version; }

  _setStatus(state, detail = '') {
    this.status = { state, detail };
    this.emit('status', this.status);
  }

  async start(cfg) {
    this.stop();
    for (const s of this.series.values()) { s.bars = []; s.version++; s.loaded = false; s.error = null; }
    this.provider = MarketDataHub.createProvider(cfg);
    const p = this.provider;
    this._setStatus('loading', p.symbolLabel);

    // History: Binance in parallel; Twelve Data sequential (rate limit).
    const loadOne = async tf => {
      try {
        const bars = await p.history(tf, 600);
        if (this.provider !== p) return;
        this._replace(tf.id, bars);
      } catch (e) {
        const s = this.series.get(tf.id);
        s.error = e.message;
        this.emit('error', tf.id, e);
      }
    };
    if (p.streamsAllTimeframes) await Promise.all(TIMEFRAMES.map(loadOne));
    else for (const tf of TIMEFRAMES) await loadOne(tf);
    if (this.provider !== p) return;

    const anyLoaded = [...this.series.values()].some(s => s.loaded);
    if (!anyLoaded) this._setStatus('error', [...this.series.values()].map(s => s.error).find(Boolean) || 'no data');

    // A timeframe that failed (rate limit, blip) is retried in the background, so it can't
    // stay empty forever. 65s = just past Twelve Data's one-minute credit window.
    const retryFailed = async attempt => {
      const failed = TIMEFRAMES.filter(t => !this.series.get(t.id).loaded);
      if (!failed.length || attempt > 4) return;
      await new Promise(r => setTimeout(r, 65_000));
      if (this.provider !== p) return;
      for (const tf of failed) { this.series.get(tf.id).error = null; await loadOne(tf); }
      retryFailed(attempt + 1);
    };
    retryFailed(1);

    p.start(
      (tfId, bar, closed) => this._upsert(tfId, bar, closed),
      (state, detail) => this._setStatus(state, detail),
      {
        onBase: bar => this._applyBase(bar),
        onResync: (tfId, bars) => this._merge(tfId, bars),
      },
    );
  }

  stop() {
    this.provider?.stop();
  }

  _replace(tfId, bars) {
    const s = this.series.get(tfId);
    s.bars = bars.slice(-MAX_BARS);
    s.loaded = true;
    s.version++;
    const last = s.bars.at(-1);
    if (last && tfId === '1m') this._price(last.c);
    this.emit('series', tfId, { reset: true });
  }

  _merge(tfId, bars) {
    const s = this.series.get(tfId);
    for (const b of bars) this._upsert(tfId, b, false, true);
    s.version++;
    this.emit('series', tfId, { reset: false });
  }

  _upsert(tfId, bar, closed = false, silent = false) {
    const s = this.series.get(tfId);
    const arr = s.bars;
    const last = arr.at(-1);
    let isNew = false;
    if (!last || bar.t > last.t) {
      arr.push({ ...bar });
      if (arr.length > MAX_BARS) arr.splice(0, arr.length - MAX_BARS);
      isNew = !!last;
    } else if (bar.t === last.t) {
      Object.assign(last, bar);
    } else {
      // older bar (resync) – replace in place if found
      for (let i = arr.length - 1; i >= 0 && arr[i].t >= bar.t; i--) {
        if (arr[i].t === bar.t) { Object.assign(arr[i], bar); break; }
      }
    }
    if (silent) return;
    s.version++;
    if (tfId === '1m' || !this.lastPrice) this._price(bar.c);
    this.lastUpdate = Date.now();
    this.emit('bar', tfId, { isNew, closed });
  }

  // Twelve Data path: aggregate 1-minute bars into every higher timeframe.
  _applyBase(b1) {
    this._upsert('1m', b1, false);
    for (const tf of TIMEFRAMES) {
      if (tf.id === '1m') continue;
      const arr = this.series.get(tf.id).bars;
      const last = arr.at(-1);
      if (!last) continue;
      if (b1.t >= last.t + tf.ms) {
        const open = last.t + Math.floor((b1.t - last.t) / tf.ms) * tf.ms;
        this._upsert(tf.id, { t: open, o: b1.o, h: b1.h, l: b1.l, c: b1.c, v: b1.v || 0 }, false);
      } else if (b1.t >= last.t) {
        this._upsert(tf.id, { ...last, h: Math.max(last.h, b1.h), l: Math.min(last.l, b1.l), c: b1.c }, false);
      }
    }
  }

  _price(p) {
    const prev = this.lastPrice;
    this.lastPrice = p;
    this.emit('price', p, prev);
  }

  tfMs(tfId) { return tfById(tfId).ms; }
}
