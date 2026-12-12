// Per-timeframe analysis engine. Each TimeframeEngine only ever sees ITS timeframe's candles,
// so every timeframe keeps an independent analysis while all read from the same MarketDataHub.
import { computeIndicators } from './indicators.js';
import { findSwings, marketStructure } from './structure.js';
import { orderBlocks, fairValueGaps, liquidity, premiumDiscount } from './smc.js';
import { detectElliott } from './elliott.js';
import { detectPatterns, candleBias, recentFlow } from './priceaction.js';
import { buildForecast } from './forecast.js';

const lastValid = arr => { for (let i = arr.length - 1; i >= 0; i--) if (!Number.isNaN(arr[i])) return arr[i]; return NaN; };
const clamp = (v, a = -1, b = 1) => Math.max(a, Math.min(b, v));

export function analyze(tf, bars, opts = {}) {
  const horizon = opts.horizon ?? 8;
  if (!bars || bars.length < 60) return { tfId: tf.id, ready: false, reason: 'insufficient data', bars: bars?.length || 0 };

  const ind = computeIndicators(bars);
  const price = bars.at(-1).c;
  const pivots = findSwings(bars, opts.swingLen ?? 3);
  const ms = marketStructure(bars, pivots);
  const obs = orderBlocks(bars, pivots, ms.events, ind.atr);
  const fvgs = fairValueGaps(bars, ind.atr);
  const liq = liquidity(bars, pivots, ind.atr);
  const wave = detectElliott(bars, pivots, ind.atr);
  const patterns = detectPatterns(bars, ind.atr);
  const flow = recentFlow(bars);
  const pd = premiumDiscount(ms.range, price);
  const atrNow = lastValid(ind.atr);

  // ---------- indicator reads ----------
  const e20 = lastValid(ind.ema20), e50 = lastValid(ind.ema50), e200 = lastValid(ind.ema200);
  const rsiNow = lastValid(ind.rsi);
  const macdH = ind.macd.hist.at(-1), macdHprev = ind.macd.hist.at(-2);
  const adxNow = lastValid(ind.adx.adx);
  const pdi = lastValid(ind.adx.pdi), mdi = lastValid(ind.adx.mdi);
  const bbPos = (price - ind.bb.lower.at(-1)) / (ind.bb.upper.at(-1) - ind.bb.lower.at(-1));

  let emaScore = 0;
  if (!Number.isNaN(e20) && !Number.isNaN(e50)) emaScore += e20 > e50 ? 0.4 : -0.4;
  if (price > e20) emaScore += 0.2; else emaScore -= 0.2;
  if (!Number.isNaN(e200)) emaScore += price > e200 ? 0.4 : -0.4;
  emaScore = clamp(emaScore);

  let momScore = 0;
  if (!Number.isNaN(rsiNow)) momScore += clamp((rsiNow - 50) / 25) * 0.5;
  if (!Number.isNaN(macdH)) momScore += (macdH > 0 ? 0.3 : -0.3) + (macdH > macdHprev ? 0.2 : -0.2);
  momScore = clamp(momScore);
  const rsiState = rsiNow > 70 ? 'overbought' : rsiNow < 30 ? 'oversold' : 'neutral';
  // exhaustion pulls the score back slightly
  if (rsiNow > 75) momScore -= 0.25; else if (rsiNow < 25) momScore += 0.25;

  // ---------- structure / SMC reads ----------
  let structScore = ms.trend === 'bull' ? 0.7 : ms.trend === 'bear' ? -0.7 : 0;
  if (ms.lastEvent) {
    const recent = bars.length - 1 - ms.lastEvent.idx <= 12;
    if (recent) structScore += ms.lastEvent.dir === 'bull' ? 0.3 : -0.3;
    if (ms.lastEvent.type === 'CHOCH' && recent) structScore += ms.lastEvent.dir === 'bull' ? 0.15 : -0.15;
  }
  structScore = clamp(structScore);

  const activeZones = [...obs.filter(z => z.state !== 'invalid' && z.state !== 'broken' && z.endIdx == null)];
  const openGaps = fvgs.filter(g => g.state !== 'filled');
  const nearBand = atrNow * 1.5;
  let smcScore = 0;
  const zoneNotes = [];
  for (const z of activeZones.slice(-8)) {
    const inside = price <= z.top && price >= z.bottom;
    const dist = price > z.top ? price - z.top : price < z.bottom ? z.bottom - price : 0;
    if (inside || dist < nearBand) {
      const w = inside ? 0.5 : 0.3;
      smcScore += (z.dir === 'bull' ? 1 : -1) * w;
      zoneNotes.push(`${z.kind} ${z.dir === 'bull' ? 'صاعد' : 'هابط'} قريب (${z.bottom.toFixed(2)}–${z.top.toFixed(2)})`);
    }
  }
  for (const g of openGaps.slice(-6)) {
    const inside = price <= g.top && price >= g.bottom;
    if (inside) { smcScore += g.dir === 'bull' ? 0.25 : -0.25; zoneNotes.push(`داخل FVG ${g.dir === 'bull' ? 'صاعد' : 'هابط'}`); }
  }
  const lastSweep = liq.sweeps.at(-1);
  if (lastSweep && bars.length - 1 - lastSweep.idx <= 10) {
    smcScore += lastSweep.dir === 'bull' ? 0.5 : -0.5;
    zoneNotes.push(`Liquidity Sweep ${lastSweep.side} عند ${lastSweep.level.toFixed(2)}`);
  }
  if (pd.zone === 'discount' && pd.pct != null) smcScore += (0.5 - pd.pct) * 0.5;
  if (pd.zone === 'premium' && pd.pct != null) smcScore -= (pd.pct - 0.5) * 0.5;
  smcScore = clamp(smcScore);

  const elliottScore = wave.bias === 'bull' ? wave.score / 100 : wave.bias === 'bear' ? -wave.score / 100 : 0;
  const paScore = candleBias(patterns);

  const W = { structure: 0.25, smc: 0.22, ema: 0.15, momentum: 0.15, elliott: 0.12, price_action: 0.11 };
  const comps = { structure: structScore, smc: smcScore, ema: emaScore, momentum: clamp(momScore), elliott: elliottScore, price_action: paScore };
  let raw = 0;
  for (const k of Object.keys(W)) raw += comps[k] * W[k];
  // trend strength amplifier: weak ADX => shrink conviction
  const strength = Number.isNaN(adxNow) ? 1 : clamp(0.6 + adxNow / 60, 0.6, 1.2);
  const score = Math.round(clamp(raw * strength * 1.35) * 100);
  const bias = score >= 12 ? 'bull' : score <= -12 ? 'bear' : 'neutral';
  const agree = Object.values(comps).filter(v => Math.sign(v) === Math.sign(score) && Math.abs(v) > 0.1).length;
  const confidence = Math.round(Math.min(95, Math.abs(score) * 0.7 + agree * 5));

  // ---------- levels ----------
  const supports = [], resistances = [];
  for (const z of activeZones) {
    if (z.top < price) supports.push({ level: z.top, kind: z.kind, dir: z.dir });
    else if (z.bottom > price) resistances.push({ level: z.bottom, kind: z.kind, dir: z.dir });
  }
  for (const p of pivots.slice(-10)) {
    if (p.price < price) supports.push({ level: p.price, kind: 'Swing', dir: 'bull' });
    else resistances.push({ level: p.price, kind: 'Swing', dir: 'bear' });
  }
  supports.sort((a, b) => b.level - a.level);
  resistances.sort((a, b) => a.level - b.level);

  const dirSign = bias === 'bull' ? 1 : bias === 'bear' ? -1 : 0;
  const setup = dirSign === 0 ? null : {
    side: dirSign > 0 ? 'BUY' : 'SELL',
    entry: price,
    stop: price - dirSign * atrNow * 1.5,
    tp1: price + dirSign * atrNow * 1.5,
    tp2: price + dirSign * atrNow * 3,
    rr: 2,
  };

  const result = {
    tfId: tf.id, ready: true, t: bars.at(-1).t, price, atr: atrNow, bars: bars.length,
    bias, score, confidence, components: comps, weights: W,
    structure: ms, pivots, orderBlocks: obs, fvgs, liquidity: liq, elliott: wave, patterns, flow, pd,
    indicators: {
      ema20: e20, ema50: e50, ema200: e200, rsi: rsiNow, rsiState,
      macd: ind.macd.line.at(-1), macdSignal: ind.macd.signal.at(-1), macdHist: macdH,
      adx: adxNow, pdi, mdi, bbPos, bbUpper: ind.bb.upper.at(-1), bbLower: ind.bb.lower.at(-1), atr: atrNow,
      trendStrength: adxNow > 25 ? 'strong' : adxNow > 18 ? 'moderate' : 'weak',
    },
    series: ind, supports: supports.slice(0, 3), resistances: resistances.slice(0, 3), setup, zoneNotes,
  };
  result.forecast = buildForecast(tf, bars, result, horizon);
  result.summary = summarize(tf, result);
  return result;
}

function summarize(tf, r) {
  const dirAr = r.bias === 'bull' ? 'صاعد' : r.bias === 'bear' ? 'هابط' : 'محايد';
  const parts = [`فريم ${tf.short}: انحياز ${dirAr} (${r.score > 0 ? '+' : ''}${r.score}) بثقة ${r.confidence}%`];
  parts.push(`الهيكل ${r.structure.trend === 'bull' ? 'صاعد' : r.structure.trend === 'bear' ? 'هابط' : 'غير محدد'}${r.structure.lastEvent ? ` · آخر حدث ${r.structure.lastEvent.type} ${r.structure.lastEvent.dir === 'bull' ? 'صاعد' : 'هابط'}` : ''}`);
  if (r.elliott.currentWave) parts.push(`Elliott: ${r.elliott.currentWave}`);
  if (r.zoneNotes.length) parts.push(r.zoneNotes.slice(0, 2).join(' · '));
  parts.push(`RSI ${r.indicators.rsi.toFixed(0)} · ADX ${Number.isNaN(r.indicators.adx) ? '–' : r.indicators.adx.toFixed(0)}`);
  return parts.join(' | ');
}

export class TimeframeEngine {
  constructor(tf, hub, settings) {
    this.tf = tf; this.hub = hub; this.settings = settings;
    this._ver = -1; this._h = -1; this.result = null;
  }
  get() {
    const v = this.hub.version(this.tf.id);
    const h = this.settings.horizon;
    if (v !== this._ver || h !== this._h || !this.result) {
      this.result = analyze(this.tf, this.hub.bars(this.tf.id), { horizon: h });
      this._ver = v; this._h = h;
    }
    return this.result;
  }
}
