// Market structure: swing pivots, HH/HL/LH/LL labels, BOS and CHOCH.

export function findSwings(bars, len = 3) {
  const pivots = [];
  const n = bars.length;
  for (let i = len; i < n - len; i++) {
    let isH = true, isL = true;
    for (let k = 1; k <= len; k++) {
      if (!(bars[i].h > bars[i - k].h && bars[i].h >= bars[i + k].h)) isH = false;
      if (!(bars[i].l < bars[i - k].l && bars[i].l <= bars[i + k].l)) isL = false;
      if (!isH && !isL) break;
    }
    if (isH) pivots.push({ i, t: bars[i].t, price: bars[i].h, type: 'H', confirmedAt: i + len });
    if (isL) pivots.push({ i, t: bars[i].t, price: bars[i].l, type: 'L', confirmedAt: i + len });
  }
  // label
  let prevH = null, prevL = null;
  for (const p of pivots) {
    if (p.type === 'H') { p.label = prevH ? (p.price > prevH.price ? 'HH' : 'LH') : 'H'; prevH = p; }
    else { p.label = prevL ? (p.price < prevL.price ? 'LL' : 'HL') : 'L'; prevL = p; }
  }
  return pivots;
}

export function marketStructure(bars, pivots) {
  const events = [];
  let trend = null;
  let lastH = null, lastL = null;
  // pivots ordered by confirmation index
  const byConf = [...pivots].sort((a, b) => a.confirmedAt - b.confirmedAt);
  let pi = 0;
  for (let j = 0; j < bars.length; j++) {
    while (pi < byConf.length && byConf[pi].confirmedAt <= j) {
      const p = byConf[pi++];
      if (p.type === 'H') lastH = { ...p, broken: false };
      else lastL = { ...p, broken: false };
    }
    const c = bars[j].c;
    if (lastH && !lastH.broken && c > lastH.price && j > lastH.i) {
      events.push({ type: trend === 'bear' ? 'CHOCH' : 'BOS', dir: 'bull', level: lastH.price, fromIdx: lastH.i, idx: j, t: bars[j].t });
      trend = 'bull';
      lastH.broken = true;
    }
    if (lastL && !lastL.broken && c < lastL.price && j > lastL.i) {
      events.push({ type: trend === 'bull' ? 'CHOCH' : 'BOS', dir: 'bear', level: lastL.price, fromIdx: lastL.i, idx: j, t: bars[j].t });
      trend = 'bear';
      lastL.broken = true;
    }
  }
  const lastEvent = events.at(-1) || null;
  // dealing range from last confirmed swing high / low
  const hs = pivots.filter(p => p.type === 'H');
  const ls = pivots.filter(p => p.type === 'L');
  const rangeHigh = hs.length ? Math.max(...hs.slice(-3).map(p => p.price)) : null;
  const rangeLow = ls.length ? Math.min(...ls.slice(-3).map(p => p.price)) : null;
  return {
    trend: trend || 'neutral',
    events,
    lastEvent,
    lastHigh: lastH,
    lastLow: lastL,
    range: rangeHigh != null && rangeLow != null && rangeHigh > rangeLow
      ? { high: rangeHigh, low: rangeLow, eq: (rangeHigh + rangeLow) / 2 } : null,
  };
}
