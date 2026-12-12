// Per-timeframe log of analyses and forecasts (persisted). Forecasts are scored against
// what actually happened once the horizon candle closes, giving a real accuracy track record.
import { load, save } from '../core/storage.js';
import { evaluateForecast } from './forecast.js';

const MAX = 200;

export class HistoryStore {
  constructor(tfs) {
    this.tfs = tfs;
    this.data = {};
    for (const tf of tfs) this.data[tf.id] = load(`history:${tf.id}`, { analyses: [], forecasts: [] });
    this._saveT = null;
  }

  _persist(tfId) {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => save(`history:${tfId}`, this.data[tfId]), 400);
    this._dirty = tfId;
  }
  flush() { for (const tf of this.tfs) save(`history:${tf.id}`, this.data[tf.id]); }

  get(tfId) { return this.data[tfId]; }

  // Called after each analysis. Logs on: first run, bias flip, new closed bar (every Nth), new sweep/CHOCH.
  record(tf, r) {
    if (!r?.ready) return;
    const d = this.data[tf.id];
    const barT = r.t;
    const lastA = d.analyses[0];
    const sig = `${r.bias}|${r.structure.lastEvent?.idx ?? ''}|${r.elliott.currentWave ?? ''}`;
    const newBar = !lastA || lastA.barT !== barT;
    const changed = !lastA || lastA.sig !== sig;
    if (changed || (newBar && (r.bars % 5 === 0 || Date.now() - lastA.at > tf.ms * 3))) {
      d.analyses.unshift({
        at: Date.now(), barT, sig, price: r.price, bias: r.bias, score: r.score, confidence: r.confidence,
        text: r.summary,
        reason: !lastA ? 'first' : lastA.bias !== r.bias ? 'bias-change' : changed ? 'structure-change' : 'periodic',
      });
      d.analyses.length = Math.min(d.analyses.length, MAX);
      this._persist(tf.id);
    }
    // one forecast per bar open time
    const f = r.forecast;
    if (f && !d.forecasts.some(x => x.baseT === f.baseT && x.horizon === f.horizon)) {
      d.forecasts.unshift({
        at: Date.now(), baseT: f.baseT, horizon: f.horizon, basePrice: f.basePrice, atr: r.atr,
        predicted: f.candles.at(-1).c, direction: f.direction, range1: f.range1, range2: f.range2,
        bias: r.bias, score: r.score, result: null,
      });
      d.forecasts.length = Math.min(d.forecasts.length, MAX);
      this._persist(tf.id);
    }
  }

  evaluate(tf, bars) {
    const d = this.data[tf.id];
    let changed = false;
    for (const f of d.forecasts) {
      if (f.result) continue;
      const res = evaluateForecast(f, bars, tf.ms);
      if (res) { f.result = res; changed = true; }
    }
    if (changed) this._persist(tf.id);
    return changed;
  }

  stats(tfId) {
    const done = this.data[tfId].forecasts.filter(f => f.result);
    if (!done.length) return { n: 0, pending: this.data[tfId].forecasts.length };
    const n = done.length;
    return {
      n, pending: this.data[tfId].forecasts.length - n,
      dirAcc: done.filter(f => f.result.dirOk).length / n,
      in1: done.filter(f => f.result.in1).length / n,
      in2: done.filter(f => f.result.in2).length / n,
      mae: done.reduce((a, f) => a + f.result.absErrorAtr, 0) / n,
    };
  }

  clear(tfId) {
    this.data[tfId] = { analyses: [], forecasts: [] };
    save(`history:${tfId}`, this.data[tfId]);
  }
}
