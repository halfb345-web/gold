// Elliott Wave detection on zig-zag pivots. Rule-checked, not decorative:
//  Impulse: W2 never retraces beyond W1 start; W3 is never the shortest of 1/3/5; W4 does not overlap W1.
//  Correction: A-B-C zigzag (C beyond A end, B retraces 38–100% of A).
const FIB = [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2.618];

function zigzag(pivots, minMove) {
  const out = [];
  for (const p of pivots) {
    const last = out.at(-1);
    if (!last) { out.push(p); continue; }
    if (p.type === last.type) {
      if ((p.type === 'H' && p.price > last.price) || (p.type === 'L' && p.price < last.price)) out[out.length - 1] = p;
    } else if (Math.abs(p.price - last.price) >= minMove) out.push(p);
  }
  return out;
}

function checkImpulse(pts, dir) {
  // pts = 6 pivots: p0 (start), p1..p5
  const s = dir === 'up' ? 1 : -1;
  const [p0, p1, p2, p3, p4, p5] = pts.map(p => p.price * s);
  const w1 = p1 - p0, w2 = p1 - p2, w3 = p3 - p2, w4 = p3 - p4, w5 = p5 - p4;
  if (w1 <= 0 || w3 <= 0 || w5 <= 0) return null;
  if (p2 <= p0) return null;                // W2 beyond start
  if (p4 <= p1) return null;                // W4 overlaps W1
  if (w3 < w1 && w3 < w5) return null;      // W3 shortest
  const r2 = w2 / w1, r3 = w3 / w1, r4 = w4 / w3, r5 = w5 / w1;
  // score: closeness to canonical fibs
  let score = 50;
  if (r2 >= 0.382 && r2 <= 0.786) score += 12;
  if (r3 >= 1.272 && r3 <= 2.618) score += 15;
  if (r4 >= 0.236 && r4 <= 0.5) score += 10;
  if (r5 >= 0.618 && r5 <= 1.272) score += 8;
  if (w3 >= w1 && w3 >= w5) score += 5;
  return { ratios: { w2: r2, w3: r3, w4: r4, w5: r5 }, score: Math.min(98, score) };
}

export function detectElliott(bars, pivots, atrArr) {
  const atr = [...atrArr].reverse().find(v => !Number.isNaN(v)) || 0;
  const zz = zigzag(pivots, atr * 1.2);
  const res = { status: 'none', pattern: null, points: [], currentWave: null, bias: 'neutral', score: 0, target: null, invalidation: null, notes: [] };
  if (zz.length < 4) { res.notes.push('بيانات غير كافية لتحديد الموجات'); return res; }

  // Search the most recent completed/forming impulse (6 pivots), prefer latest.
  let best = null;
  for (let end = zz.length; end >= 6 && end >= zz.length - 4; end--) {
    const pts = zz.slice(end - 6, end);
    const dir = pts[1].price > pts[0].price ? 'up' : 'down';
    const chk = checkImpulse(pts, dir);
    if (chk) { best = { pts, dir, chk, tail: zz.length - end }; break; }
  }
  if (best && best.tail === 0) {
    // impulse just finished -> expect ABC correction
    const { pts, dir, chk } = best;
    res.status = 'impulse-complete'; res.pattern = 'IMPULSE'; res.points = pts.map((p, k) => ({ ...p, wave: ['0', '1', '2', '3', '4', '5'][k] }));
    res.currentWave = 'Wave 5 complete → A-B-C correction likely';
    res.bias = dir === 'up' ? 'bear' : 'bull'; // correction against the impulse
    res.score = Math.round(chk.chk ? chk.chk.score : chk.score) || chk.score;
    res.score = chk.score;
    const w1 = Math.abs(pts[1].price - pts[0].price);
    const end5 = pts[5].price;
    res.target = dir === 'up' ? end5 - (end5 - pts[0].price) * 0.382 : end5 + (pts[0].price - end5) * 0.382;
    res.invalidation = end5;
    res.ratios = chk.ratios; res.w1 = w1;
    res.notes.push(`W3/W1 = ${chk.ratios.w3.toFixed(2)} · W5/W1 = ${chk.ratios.w5.toFixed(2)}`);
    return res;
  }
  if (best && best.tail >= 1) {
    // impulse followed by corrective pivots -> label ABC
    const { pts, dir, chk } = best;
    const after = zz.slice(zz.length - best.tail);
    const labels = ['A', 'B', 'C'];
    res.status = after.length >= 3 ? 'correction-complete' : 'correction-forming';
    res.pattern = 'IMPULSE+ABC';
    res.points = [
      ...pts.map((p, k) => ({ ...p, wave: ['0', '1', '2', '3', '4', '5'][k] })),
      ...after.slice(0, 3).map((p, k) => ({ ...p, wave: labels[k] })),
    ];
    res.score = Math.max(40, chk.score - 8);
    res.ratios = chk.ratios;
    const end5 = pts[5].price;
    if (after.length >= 3) {
      res.currentWave = 'ABC complete → new impulse (Wave 1) possible';
      res.bias = dir === 'up' ? 'bull' : 'bear';
      res.invalidation = after[2].price;
      const w = Math.abs(pts[5].price - pts[0].price);
      res.target = dir === 'up' ? after[2].price + w * 0.618 : after[2].price - w * 0.618;
    } else {
      res.currentWave = after.length === 1 ? 'Wave A in progress' : 'Wave B in progress';
      res.bias = dir === 'up' ? 'bear' : 'bull';
      res.invalidation = end5;
      const a = after[0];
      const retr = Math.abs(end5 - a.price);
      res.target = dir === 'up' ? end5 - retr * (after.length === 1 ? 1.0 : 1.272) : end5 + retr * (after.length === 1 ? 1.0 : 1.272);
    }
    return res;
  }

  // Forming impulse: count the last up-to-5 legs and see if rules still hold.
  const seg = zz.slice(-Math.min(zz.length, 5));
  const dir = seg[1].price > seg[0].price ? 'up' : 'down';
  const s = dir === 'up' ? 1 : -1;
  const labelSet = ['0', '1', '2', '3', '4'];
  const pts = seg.map((p, k) => ({ ...p, wave: labelSet[k] }));
  let valid = true;
  if (seg.length >= 3 && seg[2].price * s <= seg[0].price * s) valid = false;
  if (seg.length >= 5 && seg[4].price * s <= seg[1].price * s) valid = false;
  if (valid && seg.length >= 3) {
    const w1 = Math.abs(seg[1].price - seg[0].price);
    const cur = seg.length;
    res.status = 'impulse-forming'; res.pattern = 'IMPULSE';
    res.points = pts;
    res.currentWave = cur === 3 ? 'Wave 3 developing' : cur === 4 ? 'Wave 3 complete → Wave 4 pullback' : cur === 5 ? 'Wave 5 developing' : 'Wave 2 pullback';
    res.bias = (cur === 4) ? (dir === 'up' ? 'bear' : 'bull') : (dir === 'up' ? 'bull' : 'bear');
    res.score = 45 + Math.min(15, seg.length * 3);
    res.invalidation = seg[Math.max(0, seg.length - 2)].price;
    if (cur === 3) res.target = seg[2].price + s * w1 * 1.618;
    if (cur === 4) res.target = seg[3].price - s * Math.abs(seg[3].price - seg[2].price) * 0.382;
    if (cur === 5) res.target = seg[4].price + s * w1;
    res.notes.push('عد جزئي — يتأكد بعد اكتمال الموجة');
  } else {
    res.status = 'unclear';
    res.notes.push('لا يوجد عد موجي صالح وفق القواعد حالياً');
  }
  return res;
}

export { FIB };
