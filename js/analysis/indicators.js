// Technical indicators. All return arrays aligned with input (NaN where undefined).

export function sma(values, p) {
  const out = new Array(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= p) sum -= values[i - p];
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
}

export function ema(values, p) {
  const out = new Array(values.length).fill(NaN);
  if (values.length < p) return out;
  const k = 2 / (p + 1);
  let prev = 0;
  for (let i = 0; i < p; i++) prev += values[i];
  prev /= p;
  out[p - 1] = prev;
  for (let i = p; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function rsi(closes, p = 14) {
  const out = new Array(closes.length).fill(NaN);
  if (closes.length <= p) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= p; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= p; loss /= p;
  out[p] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = p + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (p - 1) + Math.max(d, 0)) / p;
    loss = (loss * (p - 1) + Math.max(-d, 0)) / p;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function macd(closes, fast = 12, slow = 26, sig = 9) {
  const ef = ema(closes, fast), es = ema(closes, slow);
  const line = closes.map((_, i) => ef[i] - es[i]);
  const firstValid = line.findIndex(v => !Number.isNaN(v));
  const signal = new Array(closes.length).fill(NaN);
  if (firstValid >= 0) {
    const sub = ema(line.slice(firstValid), sig);
    for (let i = 0; i < sub.length; i++) signal[firstValid + i] = sub[i];
  }
  const hist = line.map((v, i) => v - signal[i]);
  return { line, signal, hist };
}

export function trueRange(bars) {
  return bars.map((b, i) => i === 0 ? b.h - b.l
    : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)));
}

export function atr(bars, p = 14) {
  const tr = trueRange(bars);
  const out = new Array(bars.length).fill(NaN);
  if (bars.length < p) return out;
  let prev = 0;
  for (let i = 0; i < p; i++) prev += tr[i];
  prev /= p;
  out[p - 1] = prev;
  for (let i = p; i < bars.length; i++) {
    prev = (prev * (p - 1) + tr[i]) / p;
    out[i] = prev;
  }
  return out;
}

export function bollinger(closes, p = 20, mult = 2) {
  const mid = sma(closes, p);
  const upper = new Array(closes.length).fill(NaN);
  const lower = new Array(closes.length).fill(NaN);
  for (let i = p - 1; i < closes.length; i++) {
    let s = 0;
    for (let j = i - p + 1; j <= i; j++) s += (closes[j] - mid[i]) ** 2;
    const sd = Math.sqrt(s / p);
    upper[i] = mid[i] + mult * sd;
    lower[i] = mid[i] - mult * sd;
  }
  return { mid, upper, lower };
}

export function adx(bars, p = 14) {
  const n = bars.length;
  const out = { adx: new Array(n).fill(NaN), pdi: new Array(n).fill(NaN), mdi: new Array(n).fill(NaN) };
  if (n < p * 2 + 1) return out;
  const tr = trueRange(bars);
  let trS = 0, pS = 0, mS = 0;
  const dx = new Array(n).fill(NaN);
  for (let i = 1; i < n; i++) {
    const up = bars[i].h - bars[i - 1].h;
    const dn = bars[i - 1].l - bars[i].l;
    const pdm = up > dn && up > 0 ? up : 0;
    const mdm = dn > up && dn > 0 ? dn : 0;
    if (i <= p) {
      trS += tr[i]; pS += pdm; mS += mdm;
      if (i < p) continue;
    } else {
      trS = trS - trS / p + tr[i];
      pS = pS - pS / p + pdm;
      mS = mS - mS / p + mdm;
    }
    const pdi = trS ? 100 * pS / trS : 0;
    const mdi = trS ? 100 * mS / trS : 0;
    out.pdi[i] = pdi; out.mdi[i] = mdi;
    dx[i] = pdi + mdi ? 100 * Math.abs(pdi - mdi) / (pdi + mdi) : 0;
  }
  let a = 0;
  for (let i = p; i < 2 * p; i++) a += dx[i];
  a /= p;
  out.adx[2 * p - 1] = a;
  for (let i = 2 * p; i < n; i++) {
    a = (a * (p - 1) + dx[i]) / p;
    out.adx[i] = a;
  }
  return out;
}

export function stdevReturns(closes, lookback = 100) {
  const start = Math.max(1, closes.length - lookback);
  const r = [];
  for (let i = start; i < closes.length; i++) r.push(Math.log(closes[i] / closes[i - 1]));
  if (r.length < 2) return 0;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1));
}

export function computeIndicators(bars) {
  const closes = bars.map(b => b.c);
  return {
    ema20: ema(closes, 20),
    ema50: ema(closes, 50),
    ema200: ema(closes, 200),
    rsi: rsi(closes, 14),
    macd: macd(closes),
    atr: atr(bars, 14),
    bb: bollinger(closes, 20, 2),
    adx: adx(bars, 14),
    sigma: stdevReturns(closes, 120),
  };
}
