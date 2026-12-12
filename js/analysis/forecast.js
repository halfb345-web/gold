// Predictive (blue) candles with an uncertainty cone.
// Drift = bias-weighted fraction of ATR per bar, pulled toward the nearest realistic target.
// Uncertainty = realised log-return volatility * sqrt(k): 1σ and 2σ envelopes.
export function buildForecast(tf, bars, r, horizon) {
  const last = bars.at(-1);
  const atr = r.atr || (last.h - last.l);
  const sigma = r.series.sigma || 0.0005;
  const dir = r.score / 100; // -1..1
  const driftPerBar = dir * atr * 0.22;

  // optional target pull (Elliott target or nearest opposing zone in bias direction)
  let target = null;
  if (r.elliott.target && ((r.elliott.bias === 'bull' && dir > 0) || (r.elliott.bias === 'bear' && dir < 0))) target = r.elliott.target;
  else if (dir > 0 && r.resistances[0]) target = r.resistances[0].level;
  else if (dir < 0 && r.supports[0]) target = r.supports[0].level;

  const candles = [];
  let prev = last.c;
  for (let k = 1; k <= horizon; k++) {
    let d = driftPerBar;
    if (target != null) {
      const remain = target - prev;
      if (Math.sign(remain) === Math.sign(driftPerBar) || driftPerBar === 0) d = driftPerBar + remain * 0.04 * Math.abs(dir);
      // do not overshoot target
      if (Math.abs(d) > Math.abs(remain) && Math.sign(d) === Math.sign(remain)) d = remain * 0.5;
    }
    const o = prev, c = prev + d;
    const wick = atr * (0.28 - 0.01 * Math.min(k, 10));
    const hi = Math.max(o, c) + Math.max(wick, atr * 0.1);
    const lo = Math.min(o, c) - Math.max(wick, atr * 0.1);
    const sd = last.c * sigma * Math.sqrt(k);
    candles.push({
      k, t: last.t + k * tf.ms, o, h: hi, l: lo, c,
      up1: c + sd, dn1: c - sd, up2: c + 2 * sd, dn2: c - 2 * sd,
    });
    prev = c;
  }
  const end = candles.at(-1);
  return {
    horizon, baseT: last.t, basePrice: last.c, candles, target,
    expectedMove: end.c - last.c, expectedPct: (end.c - last.c) / last.c * 100,
    range1: [end.dn1, end.up1], range2: [end.dn2, end.up2],
    direction: Math.abs(end.c - last.c) < atr * 0.15 ? 'flat' : end.c > last.c ? 'up' : 'down',
    sigmaPct: sigma * 100,
  };
}

// Evaluate a stored forecast against realised candles. Returns null if not yet resolvable.
export function evaluateForecast(rec, bars, tfMs) {
  const targetT = rec.baseT + rec.horizon * tfMs;
  const idx = bars.findIndex(b => b.t === targetT);
  if (idx < 0 || idx === bars.length - 1) return null; // bar missing or still forming
  const actual = bars[idx].c;
  const moved = actual - rec.basePrice;
  const dirOk = rec.direction === 'flat' ? Math.abs(moved) < rec.atr * 0.5
    : (rec.direction === 'up' ? moved > 0 : moved < 0);
  return {
    actual, error: actual - rec.predicted,
    absErrorAtr: Math.abs(actual - rec.predicted) / (rec.atr || 1),
    dirOk, in1: actual >= rec.range1[0] && actual <= rec.range1[1],
    in2: actual >= rec.range2[0] && actual <= rec.range2[1],
  };
}
