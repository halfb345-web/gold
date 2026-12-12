// ICT / Smart-Money concepts: Order Blocks, Breaker Blocks, Mitigation Blocks,
// Fair Value Gaps, Liquidity Sweeps, Equal highs/lows (liquidity pools).

const lastATR = atrArr => {
  for (let i = atrArr.length - 1; i >= 0; i--) if (!Number.isNaN(atrArr[i])) return atrArr[i];
  return 0;
};

// ---------- Order / Breaker / Mitigation blocks ----------
export function orderBlocks(bars, pivots, events, atrArr) {
  const zones = [];
  const lows = pivots.filter(p => p.type === 'L');
  const highs = pivots.filter(p => p.type === 'H');
  const seen = new Set();

  for (const ev of events) {
    const bull = ev.dir === 'bull';
    // extreme of the leg that produced the break
    let ext = ev.fromIdx;
    for (let k = ev.fromIdx; k <= ev.idx; k++) {
      if (bull ? bars[k].l < bars[ext].l : bars[k].h > bars[ext].h) ext = k;
    }
    // last opposite candle at/just before the extreme
    let obIdx = ext;
    for (let k = ext; k >= Math.max(0, ext - 5); k--) {
      const b = bars[k];
      if (bull ? b.c < b.o : b.c > b.o) { obIdx = k; break; }
    }
    if (seen.has(obIdx)) continue;
    seen.add(obIdx);
    const b = bars[obIdx];
    // did the leg take liquidity (sweep a prior swing)?
    const prior = (bull ? lows : highs).filter(p => p.i < ext - 1).at(-1);
    const tookLiquidity = prior ? (bull ? bars[ext].l < prior.price : bars[ext].h > prior.price) : false;
    zones.push({
      kind: 'OB', dir: bull ? 'bull' : 'bear', top: b.h, bottom: b.l, startIdx: obIdx, t: b.t,
      formedIdx: ev.idx, origin: ev.type, tookLiquidity, state: 'active', touches: 0, endIdx: null,
    });
  }

  // lifecycle
  const out = [];
  for (const z of zones) {
    let cur = z;
    out.push(cur);
    for (let j = z.formedIdx + 1; j < bars.length; j++) {
      const b = bars[j];
      if (cur.kind === 'OB') {
        if (cur.dir === 'bull') {
          if (b.c < cur.bottom) { cur.state = 'invalid'; cur.endIdx = j; cur = flip(cur, j, bars); out.push(cur); continue; }
          if (b.l <= cur.top && cur.state === 'active') { cur.state = 'mitigated'; cur.touches++; }
          else if (b.l <= cur.top && j > (cur._lastTouch ?? -9) + 1) cur.touches++;
          if (b.l <= cur.top) cur._lastTouch = j;
        } else {
          if (b.c > cur.top) { cur.state = 'invalid'; cur.endIdx = j; cur = flip(cur, j, bars); out.push(cur); continue; }
          if (b.h >= cur.bottom && cur.state === 'active') { cur.state = 'mitigated'; cur.touches++; }
          else if (b.h >= cur.bottom && j > (cur._lastTouch ?? -9) + 1) cur.touches++;
          if (b.h >= cur.bottom) cur._lastTouch = j;
        }
      } else if (cur.state !== 'broken') {
        // breaker / mitigation block: polarity flipped
        if (cur.dir === 'bear' && b.c > cur.top) { cur.state = 'broken'; cur.endIdx = j; }
        else if (cur.dir === 'bull' && b.c < cur.bottom) { cur.state = 'broken'; cur.endIdx = j; }
        else if (cur.dir === 'bear' ? b.h >= cur.bottom : b.l <= cur.top) { cur.touches++; cur.state = 'tested'; }
      }
    }
  }
  for (const z of out) delete z._lastTouch;
  return out;
}

function flip(ob, j, bars) {
  // A failed bullish OB becomes bearish resistance (and vice-versa).
  // ICT: if the original leg swept liquidity it's a Breaker Block, otherwise a Mitigation Block.
  return {
    kind: ob.tookLiquidity ? 'BREAKER' : 'MITIGATION',
    dir: ob.dir === 'bull' ? 'bear' : 'bull',
    top: ob.top, bottom: ob.bottom, startIdx: ob.startIdx, t: ob.t, formedIdx: j,
    origin: 'OB-fail', state: 'active', touches: 0, endIdx: null, tookLiquidity: ob.tookLiquidity,
  };
}

// ---------- Fair Value Gaps ----------
export function fairValueGaps(bars, atrArr, minAtrFrac = 0.15) {
  const gaps = [];
  for (let i = 2; i < bars.length; i++) {
    const a = bars[i - 2], c = bars[i];
    const atr = atrArr[i] || lastATR(atrArr) || 0;
    if (c.l > a.h && c.l - a.h >= atr * minAtrFrac) {
      gaps.push({ kind: 'FVG', dir: 'bull', top: c.l, bottom: a.h, startIdx: i - 1, t: bars[i - 1].t, state: 'open', fill: 0, endIdx: null });
    } else if (c.h < a.l && a.l - c.h >= atr * minAtrFrac) {
      gaps.push({ kind: 'FVG', dir: 'bear', top: a.l, bottom: c.h, startIdx: i - 1, t: bars[i - 1].t, state: 'open', fill: 0, endIdx: null });
    }
  }
  for (const g of gaps) {
    const size = g.top - g.bottom;
    for (let j = g.startIdx + 2; j < bars.length; j++) {
      const b = bars[j];
      const pen = g.dir === 'bull' ? (g.top - b.l) : (b.h - g.bottom);
      if (pen > 0) {
        g.fill = Math.max(g.fill, Math.min(1, pen / size));
        g.state = g.fill >= 1 ? 'filled' : 'partial';
        if (g.fill >= 1) { g.endIdx = j; break; }
      }
    }
  }
  return gaps;
}

// ---------- Liquidity sweeps + pools ----------
export function liquidity(bars, pivots, atrArr) {
  const sweeps = [];
  const pools = [];
  const atr = lastATR(atrArr);
  for (const p of pivots) {
    for (let j = p.confirmedAt + 1; j < bars.length; j++) {
      const b = bars[j];
      if (p.type === 'H') {
        if (b.c > p.price) break; // taken by close = structure, not a sweep
        if (b.h > p.price) { sweeps.push({ dir: 'bear', side: 'BSL', level: p.price, idx: j, t: b.t, pivotIdx: p.i }); break; }
      } else {
        if (b.c < p.price) break;
        if (b.l < p.price) { sweeps.push({ dir: 'bull', side: 'SSL', level: p.price, idx: j, t: b.t, pivotIdx: p.i }); break; }
      }
    }
  }
  sweeps.sort((a, b) => a.idx - b.idx);

  // equal highs / lows (resting liquidity not yet taken)
  const tol = atr * 0.2;
  for (const type of ['H', 'L']) {
    const ps = pivots.filter(p => p.type === type).slice(-12);
    for (let a = 0; a < ps.length; a++) {
      for (let b = a + 1; b < ps.length; b++) {
        if (Math.abs(ps[a].price - ps[b].price) <= tol) {
          const level = type === 'H' ? Math.max(ps[a].price, ps[b].price) : Math.min(ps[a].price, ps[b].price);
          let taken = false;
          for (let j = ps[b].i + 1; j < bars.length; j++) {
            if (type === 'H' ? bars[j].h > level : bars[j].l < level) { taken = true; break; }
          }
          if (!taken) pools.push({ type: type === 'H' ? 'EQH' : 'EQL', level, fromIdx: ps[a].i, toIdx: ps[b].i });
        }
      }
    }
  }
  return { sweeps, pools };
}

export function premiumDiscount(range, price) {
  if (!range) return { zone: 'unknown', pct: null };
  const raw = (price - range.low) / (range.high - range.low);
  const pct = Math.max(0, Math.min(1, raw));
  return { zone: raw > 0.5 ? 'premium' : 'discount', pct, eq: range.eq, outside: raw < 0 || raw > 1 };
}
