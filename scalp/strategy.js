// استراتيجية "لمس الخط": ارتداد أو كسر، تتأكد بإغلاق الشمعة فقط. bars: {t,o,h,l,c}
export const LINES = [
  { id: 'e21', name: 'EMA 21', n: 21, color: '#ff8a3d' },
  { id: 'e50', name: 'EMA 50', n: 50, color: '#ff4f8b' },
  { id: 'e200', name: 'EMA 200', n: 200, color: '#3ecf8e' },
];

export function ema(bars, n) {
  const k = 2 / (n + 1), out = [];
  let v = bars[0]?.c;
  for (const b of bars) out.push(v = b.c * k + v * (1 - k));
  return out;
}

export function atr(bars, n = 14) {
  const out = [];
  let v = 0;
  bars.forEach((b, i) => {
    const p = i ? bars[i - 1].c : b.c;
    const tr = Math.max(b.h - b.l, Math.abs(b.h - p), Math.abs(b.l - p));
    out.push(v = i < n ? (v * i + tr) / (i + 1) : (v * (n - 1) + tr) / n);
  });
  return out;
}

// إشارة على الشمعة i (مغلقة) مقابل خط واحد. d=+1 شراء، -1 بيع
function check(bars, i, L, A, flat) {
  const b = bars[i], a = A[i], line = L[i];
  const range = b.h - b.l;
  if (!a || !range) return null;
  const body = Math.abs(b.c - b.o) / range;
  const slope = (line - L[i - 5]) / a;
  for (const d of [1, -1]) {
    const beyond = x => d * (x - line) > 0;          // في جهة الصفقة
    const before = [1, 2, 3].map(k => d * (bars[i - k].c - L[i - k]));
    const tip = d > 0 ? b.l : b.h;                   // الذيل اللي يلمس
    const wick = (d > 0 ? Math.min(b.o, b.c) - b.l : b.h - Math.max(b.o, b.c)) / range;
    const touched = d * (tip - line) <= 0.15 * a && d * (tip - line) >= -0.5 * a;
    // ارتداد: كان في نفس الجهة، الخط مايل معاه، لمس ورجع أغلق بعيد بذيل رفض
    if (before.every(x => x > 0) && (flat || d * slope > 0.1) && touched && beyond(b.c) &&
        d * (b.c - b.o) > 0 && wick >= 0.3) return { d, type: 'ارتداد' };
    // كسر: كان في الجهة الأخرى، وأغلق ورا الخط بجسم قوي
    if (before.every(x => x < 0) && beyond(b.c) && d * (b.c - line) >= 0.25 * a &&
        d * (b.c - b.o) > 0 && body >= 0.6) return { d, type: 'كسر واتباع' };
  }
  return null;
}

// الدخول عند فتح الشمعة التالية. الستوب ورا ذيل شمعة الإشارة.
export function signals(bars, { rr = 1.5, level = 0, upTo = bars.length } = {}) {
  if (bars.length < 60) return [];
  const A = atr(bars), lines = LINES.map(l => ({ ...l, v: ema(bars, l.n) }));
  if (level > 0) lines.unshift({ name: 'خطك', n: 0, v: bars.map(() => level) });
  const out = [];
  for (let i = 50; i < upTo; i++) {
    for (const l of lines) {
      if (i < l.n) continue;
      const s = check(bars, i, l.v, A, l.n === 0);
      if (!s) continue;
      const entry = bars[i + 1]?.o ?? bars[i].c;
      const sl = s.d > 0 ? Math.min(bars[i].l, l.v[i]) - 0.2 * A[i] : Math.max(bars[i].h, l.v[i]) + 0.2 * A[i];
      const risk = s.d * (entry - sl);
      if (risk <= 0.3 * A[i] || risk > 3 * A[i]) continue;
      out.push({ ...s, i, t: bars[i].t, line: l.name, entry, sl, tp: entry + s.d * rr * risk, risk, rr });
      break; // إشارة واحدة لكل شمعة
    }
  }
  return out;
}

// صفقة واحدة في كل مرة، السبريد محسوب، ولو انلمس الستوب والهدف في نفس الشمعة = خسارة
// closed = عدد الشموع المغلقة (الإشارة منها برك). keepOpen يرجع الصفقة المفتوحة (open: true)
export function backtest(bars, { rr = 1.5, spread = 0, maxBars = 12, closed = bars.length, keepOpen = false, level = 0 } = {}) {
  const trades = [];
  let free = 0;
  for (const s of signals(bars, { rr, level, upTo: closed })) {
    if (s.i + 1 < free) continue;
    const end = s.i + maxBars;
    let exit = null, why = 'وقت', j = s.i + 1;
    for (; j < bars.length && j <= end; j++) {
      const b = bars[j];
      if (s.d > 0 ? b.l <= s.sl : b.h >= s.sl) { exit = s.sl; why = 'ستوب'; break; }
      if (s.d > 0 ? b.h >= s.tp : b.l <= s.tp) { exit = s.tp; why = 'هدف'; break; }
    }
    if (exit === null) {
      if (end >= closed) { if (keepOpen) { trades.push({ ...s, open: true }); break; } continue; }
      j = end; exit = bars[j].c;
    }
    trades.push({ ...s, exit, why, xi: j, xt: bars[j].t, r: (s.d * (exit - s.entry) - spread) / s.risk });
    free = j + 1;
  }
  return trades;
}

export function stats(trades) {
  const n = trades.length;
  const sum = trades.reduce((a, t) => a + t.r, 0);
  return { n, win: n ? trades.filter(t => t.r > 0).length / n * 100 : 0, avg: n ? sum / n : 0, total: sum };
}
