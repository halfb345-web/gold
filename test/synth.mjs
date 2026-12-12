// Deterministic synthetic gold-like candles for tests ONLY (never used by the app).
export function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
export function synth(tfMs, n, { seed = 7, start = 2650, endT = Date.UTC(2026, 11, 11, 12, 0) } = {}) {
  const r = rng(seed + tfMs % 997);
  const bars = []; let p = start; let drift = 0;
  const t0 = Math.floor(endT / tfMs) * tfMs - (n - 1) * tfMs;
  const vol = 0.00035 * Math.sqrt(tfMs / 60000);
  for (let i = 0; i < n; i++) {
    if (i % 40 === 0) drift = (r() - 0.5) * vol * 0.35;
    const o = p, ch = drift * p + (r() - 0.5) * 2 * vol * p;
    const c = o + ch; const h = Math.max(o, c) + r() * vol * p * 0.6, l = Math.min(o, c) - r() * vol * p * 0.6;
    bars.push({ t: t0 + i * tfMs, o, h, l, c, v: 100 + r() * 400 }); p = c;
  }
  return bars;
}
