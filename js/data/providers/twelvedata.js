// Twelve Data: real spot XAU/USD (needs a free API key from twelvedata.com).
// Free plan = 8 requests/min, 800/day, so we poll ONLY the 1-minute series and the hub
// aggregates it into 5m..4h (one base feed keeps every timeframe synchronized).
// Higher timeframes are re-synced from the API periodically to correct any drift.
import { TIMEFRAMES } from '../../core/timeframes.js';

const BASE = 'https://api.twelvedata.com';

function parseTime(s) {
  // "2026-12-10 23:00:00" (timezone=UTC) or "2026-12-10"
  const iso = s.length <= 10 ? `${s}T00:00:00Z` : `${s.replace(' ', 'T')}Z`;
  return Date.parse(iso);
}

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

  async _series(tf, size) {
    const url = `${BASE}/time_series?symbol=XAU/USD&interval=${tf.td}&outputsize=${size}&timezone=UTC&order=ASC&apikey=${encodeURIComponent(this.apiKey)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    if (j.status === 'error' || !Array.isArray(j.values)) throw new Error(j.message || 'Twelve Data error');
    const bars = j.values.map(v => ({ t: parseTime(v.datetime), o: +v.open, h: +v.high, l: +v.low, c: +v.close, v: +(v.volume || 0) }));
    bars.sort((a, b) => a.t - b.t);
    return bars;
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
