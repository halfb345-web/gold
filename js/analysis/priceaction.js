// Candlestick / price-action pattern detection on the most recent bars.
export function detectPatterns(bars, atrArr, lookback = 6) {
  const out = [];
  const n = bars.length;
  for (let i = Math.max(2, n - lookback); i < n; i++) {
    const b = bars[i], p = bars[i - 1], pp = bars[i - 2];
    const atr = atrArr[i] || atrArr[i - 1] || (b.h - b.l);
    const body = Math.abs(b.c - b.o), rng = b.h - b.l || 1e-9;
    const up = Math.min(b.o, b.c), dn = Math.max(b.o, b.c);
    const upW = b.h - dn, loW = up - b.l;
    const bull = b.c > b.o, bear = b.c < b.o;
    const pBody = Math.abs(p.c - p.o);
    const add = (name, dir, strength) => out.push({ idx: i, t: b.t, name, dir, strength });

    if (body / rng < 0.1 && rng > atr * 0.3) add('Doji', 'neutral', 1);
    if (loW > body * 2 && loW > rng * 0.6 && upW < rng * 0.15) add('Hammer / Bullish Pin Bar', 'bull', 2);
    if (upW > body * 2 && upW > rng * 0.6 && loW < rng * 0.15) add('Shooting Star / Bearish Pin Bar', 'bear', 2);
    if (bull && p.c < p.o && b.c >= p.o && b.o <= p.c && body > pBody) add('Bullish Engulfing', 'bull', 3);
    if (bear && p.c > p.o && b.c <= p.o && b.o >= p.c && body > pBody) add('Bearish Engulfing', 'bear', 3);
    if (b.h < p.h && b.l > p.l) add('Inside Bar', 'neutral', 1);
    if (pp.c < pp.o && Math.abs(p.c - p.o) < atr * 0.3 && bull && b.c > (pp.o + pp.c) / 2) add('Morning Star', 'bull', 3);
    if (pp.c > pp.o && Math.abs(p.c - p.o) < atr * 0.3 && bear && b.c < (pp.o + pp.c) / 2) add('Evening Star', 'bear', 3);
    if (body > atr * 1.3 && bull) add('Strong Bullish Momentum Candle', 'bull', 2);
    if (body > atr * 1.3 && bear) add('Strong Bearish Momentum Candle', 'bear', 2);
  }
  return out;
}

export function candleBias(patterns) {
  let s = 0;
  const lastIdx = patterns.length ? patterns.at(-1).idx : 0;
  for (const p of patterns) {
    const w = p.idx >= lastIdx - 1 ? 1 : 0.5;
    s += (p.dir === 'bull' ? 1 : p.dir === 'bear' ? -1 : 0) * p.strength * w;
  }
  return Math.max(-1, Math.min(1, s / 5));
}

// Simple momentum/volatility read of the recent bars
export function recentFlow(bars, n = 10) {
  const seg = bars.slice(-n);
  const up = seg.filter(b => b.c > b.o).length;
  const net = seg.at(-1).c - seg[0].o;
  return { upCount: up, downCount: seg.length - up, net };
}
