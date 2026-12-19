// Twelve Data: real spot XAU/USD (needs a free API key from twelvedata.com).
// Free plan = 8 requests/min, 800/day, so we poll ONLY the 1-minute series and the hub
// aggregates it into 5m..4h (one base feed keeps every timeframe synchronized).
// Higher timeframes are re-synced from the API periodically to correct any drift.
import { TIMEFRAMES } from '../../core/timeframes.js';
import { twelveSeries } from '../../core/net.js';

export class TwelveDataProvider {
  constructor({ apiKey, pollSeconds = 75 }) {
    this.id = 'twelvedata';
    this.symbolLabel = 'XAU/USD · Spot';
    this.isProxy = false;
    this.hasVolume = false;
    this.streamsAllTimeframes = false; // hub aggregates from 1m
    this.apiKey = apiKey;
    this.pollMs = Math.max(20, pollSeconds) * 1000;
    this._timer = null;
    this._stopped = true;
    this._pollCount = 0;
    this._resyncIdx = 1;
  }

  // Timeout + readable errors (bad key / rate limit) live in net.js.
  _series(tf, size) {
    return twelveSeries('XAU/USD', tf.td, size, this.apiKey);
  }

  history(tf, limit = 600) {
    if (!this.apiKey) return Promise.reject(new Error('Twelve Data API key missing'));
    return this._series(tf, Math.min(limit, 5000));
  }

  // onBase(bar1m) ; onResync(tfId, bars) ; onStatus
  start(onKline, onStatus, { onBase, onResync }) {
    this._stopped = false;
    const tick = async () => {
      if (this._stopped) return;
      try {
        this._pollCount++;
        const tf1 = TIMEFRAMES[0];
        const bars = await this._series(tf1, 3);
        for (const b of bars) onBase(b);
        // every 10th poll, re-sync one higher timeframe (round robin)
        if (this._pollCount % 10 === 0) {
          const tf = TIMEFRAMES[this._resyncIdx];
          this._resyncIdx = this._resyncIdx % (TIMEFRAMES.length - 1) + 1;
          const hb = await this._series(tf, 30);
          onResync(tf.id, hb);
        }
        onStatus('live', `polling ${Math.round(this.pollMs / 1000)}s`);
      } catch (e) {
        onStatus('error', e.message);
      }
      if (!this._stopped) this._timer = setTimeout(tick, this.pollMs);
    };
    onStatus('connecting', 'Twelve Data');
    this._timer = setTimeout(tick, 1500);
  }

  stop() {
    this._stopped = true;
    clearTimeout(this._timer);
  }
}
