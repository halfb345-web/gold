// Canvas candlestick chart with analysis overlays, blue forecast candles and uncertainty cone.
// One ChartView = one independent chart (own view state, overlays and indicator panes).
const C = {
  bg: '#0b0f17', grid: '#172033', axis: '#7e8aa3', text: '#c9d3e6',
  up: '#22c55e', down: '#ef4444', upWick: '#22c55e', downWick: '#ef4444',
  fc: '#3b82f6', fcFill: 'rgba(59,130,246,0.85)', cone1: 'rgba(59,130,246,0.18)', cone2: 'rgba(59,130,246,0.09)',
  ob_bull: 'rgba(34,197,94,0.20)', ob_bear: 'rgba(239,68,68,0.20)',
  brk_bull: 'rgba(168,85,247,0.22)', brk_bear: 'rgba(236,72,153,0.22)',
  mit_bull: 'rgba(20,184,166,0.20)', mit_bear: 'rgba(249,115,22,0.20)',
  fvg_bull: 'rgba(250,204,21,0.14)', fvg_bear: 'rgba(250,204,21,0.14)',
  ema20: '#facc15', ema50: '#38bdf8', ema200: '#f472b6', bb: 'rgba(148,163,184,0.55)',
  elliott: '#f59e0b', price: '#e2e8f0',
};

export const DEFAULT_OVERLAYS = {
  ob: true, breaker: true, mitigation: true, fvg: true, liquidity: true, structure: true,
  swings: false, elliott: true, ema: true, bb: false, forecast: true, patterns: true, levels: true,
  rsi: true, macd: false,
};

const fmt = (v, d = 2) => (v == null || Number.isNaN(v) ? '–' : v.toFixed(d));

function timeLabel(t, tfMs) {
  const d = new Date(t);
  const p = n => String(n).padStart(2, '0');
  if (tfMs >= 14_400_000) return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}h`;
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

export class ChartView {
  /**
   * @param {HTMLElement} host  container
   * @param {object} o { tf, getBars, getResult, settings (state object, mutated), onViewChange, compact }
   */
  constructor(host, o) {
    this.host = host; this.o = o; this.tf = o.tf; this.compact = !!o.compact;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'chart-canvas';
    this.canvas.style.touchAction = 'none';
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.w = 0; this.h = 0; this.dpr = window.devicePixelRatio || 1;
    this.hover = null;
    this._raf = 0;
    this.layout = null;
    this._bindEvents();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
  }

  get view() { return this.o.settings.view; }
  get ov() { return this.o.settings.overlays; }

  destroy() { this.ro.disconnect(); cancelAnimationFrame(this._raf); this.canvas.remove(); }

  resize() {
    const r = this.host.getBoundingClientRect();
    const w = Math.max(80, Math.floor(r.width)), h = Math.max(80, Math.floor(r.height));
    if (w === this.w && h === this.h && this.dpr === (window.devicePixelRatio || 1)) return;
    this.dpr = window.devicePixelRatio || 1;
    this.w = w; this.h = h;
    this.canvas.width = Math.floor(w * this.dpr); this.canvas.height = Math.floor(h * this.dpr);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.requestDraw();
  }

  requestDraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; try { this.draw(); } catch (e) { console.error('[chart]', e); } });
  }

  // ---------- interaction ----------
  _bindEvents() {
    const cv = this.canvas;
    const pts = new Map();
    let dragStart = null, pinch0 = null;
    const clampView = () => {
      const v = this.view; v.barW = Math.max(2, Math.min(40, v.barW));
      const n = this.o.getBars().length; v.offset = Math.max(-5, Math.min(n - 20, v.offset));
    };
    cv.addEventListener('pointerdown', e => {
      cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) dragStart = { x: e.clientX, off: this.view.offset };
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), bw: this.view.barW }; }
    });
    cv.addEventListener('pointermove', e => {
      const rect = cv.getBoundingClientRect();
      this.hover = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && pinch0) {
        const [a, b] = [...pts.values()];
        this.view.barW = pinch0.bw * Math.hypot(a.x - b.x, a.y - b.y) / pinch0.d; clampView();
      } else if (pts.size === 1 && dragStart && !this.compact) {
        this.view.offset = dragStart.off + (e.clientX - dragStart.x) / this.view.barW; clampView();
      }
      this.requestDraw();
    });
    const up = e => {
      const had = pts.delete(e.pointerId);
      if (pts.size < 2) pinch0 = null;
      if (pts.size === 0) { dragStart = null; if (had) this.o.onViewChange?.(); }
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { this.hover = null; this.requestDraw(); });
    cv.addEventListener('wheel', e => {
      if (this.compact) return;
      e.preventDefault();
      this.view.barW *= e.deltaY < 0 ? 1.12 : 1 / 1.12; clampView(); this.requestDraw(); this.o.onViewChange?.();
    }, { passive: false });
    cv.addEventListener('dblclick', () => { if (this.compact) return; this.view.offset = 0; this.view.barW = 8; this.requestDraw(); this.o.onViewChange?.(); });
  }

  // ---------- drawing ----------
  draw() {
    const ctx = this.ctx, { w, h, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
    const bars = this.o.getBars();
    const r = this.o.getResult();
    if (!bars || bars.length < 2) {
      ctx.fillStyle = C.axis; ctx.font = '13px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('Loading market data…', w / 2, h / 2); return;
    }
    const ov = this.ov, compact = this.compact;
    const axisW = compact ? 50 : 64, timeH = compact ? 14 : 18;
    const showRsi = !compact && ov.rsi && r?.ready, showMacd = !compact && ov.macd && r?.ready;
    const subH = Math.max(46, Math.floor(h * 0.17));
    const panes = (showRsi ? 1 : 0) + (showMacd ? 1 : 0);
    const mainH = h - timeH - panes * subH;
    const plotW = w - axisW;
    const N = bars.length;
    const F = ov.forecast && r?.ready ? r.forecast.horizon : 0;
    const bw = this.view.barW, off = this.view.offset;
    const xOf = i => plotW - (N - i + F - off) * bw + bw / 2;
    const iOf = x => Math.round(N + F - off - (plotW - x + bw / 2) / bw);
    const i0 = Math.max(0, Math.floor(N + F - off - plotW / bw) - 2);
    const i1 = Math.min(N - 1, Math.ceil(N + F - off) + 1);
    this.layout = { xOf, iOf, plotW, mainH, bw, i0, i1, N, F, axisW };

    // price range
    let hi = -Infinity, lo = Infinity;
    for (let i = i0; i <= i1; i++) { if (bars[i].h > hi) hi = bars[i].h; if (bars[i].l < lo) lo = bars[i].l; }
    if (F && r.forecast) for (const c of r.forecast.candles) { hi = Math.max(hi, c.h, c.up1); lo = Math.min(lo, c.l, c.dn1); }
    if (!Number.isFinite(hi)) return;
    const pad = (hi - lo) * 0.06 || 1; hi += pad; lo -= pad;
    const yOf = p => ((hi - p) / (hi - lo)) * (mainH - 4) + 2;
    this.yOf = yOf; this.pOf = y => hi - ((y - 2) / (mainH - 4)) * (hi - lo);

    // grid + price axis
    ctx.font = `${compact ? 9 : 11}px ui-monospace, monospace`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const step = niceStep((hi - lo) / (compact ? 4 : 7));
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.fillStyle = C.axis;
    for (let p = Math.ceil(lo / step) * step; p < hi; p += step) {
      const y = Math.round(yOf(p)) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(plotW, y); ctx.stroke();
      ctx.fillText(p.toFixed(step < 1 ? 2 : 1), plotW + 4, y);
    }
    // time axis
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const every = Math.max(1, Math.round((compact ? 70 : 90) / bw));
    for (let i = i0; i <= i1; i++) {
      if ((N - 1 - i) % every) continue;
      const x = xOf(i);
      ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, mainH); ctx.stroke();
      ctx.fillStyle = C.axis; ctx.fillText(timeLabel(bars[i].t, this.tf.ms), x, h - timeH + 3 - panes * subH + panes * subH);
    }

    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, plotW, mainH); ctx.clip();

    if (r?.ready) {
      this._drawZones(ctx, r, bars, xOf, yOf, plotW, N, F);
      if (ov.bb) this._drawBand(ctx, r.series.bb, xOf, yOf, i0, i1);
      if (ov.ema) {
        this._drawLine(ctx, r.series.ema20, C.ema20, xOf, yOf, i0, i1);
        this._drawLine(ctx, r.series.ema50, C.ema50, xOf, yOf, i0, i1);
        this._drawLine(ctx, r.series.ema200, C.ema200, xOf, yOf, i0, i1);
      }
    }

    // candles
    const body = Math.max(1, bw * 0.7);
    for (let i = i0; i <= i1; i++) {
      const b = bars[i], x = xOf(i), up = b.c >= b.o;
      const col = up ? C.up : C.down;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, yOf(b.h)); ctx.lineTo(Math.round(x) + 0.5, yOf(b.l)); ctx.stroke();
      const yo = yOf(b.o), yc = yOf(b.c);
      ctx.fillRect(x - body / 2, Math.min(yo, yc), body, Math.max(1, Math.abs(yc - yo)));
    }

    if (r?.ready) {
      if (ov.structure) this._drawStructure(ctx, r, bars, xOf, yOf, plotW);
      if (ov.liquidity) this._drawLiquidity(ctx, r, xOf, yOf, plotW);
      if (ov.swings) this._drawSwings(ctx, r, xOf, yOf);
      if (ov.elliott) this._drawElliott(ctx, r, xOf, yOf);
      if (ov.patterns && !compact) this._drawPatterns(ctx, r, bars, xOf, yOf);
      if (ov.levels && !compact) this._drawLevels(ctx, r, yOf, plotW);
      if (F) this._drawForecast(ctx, r, bars, xOf, yOf, bw, N);
    }

    // last price line
    const last = bars.at(-1);
    const yl = Math.round(yOf(last.c)) + 0.5;
    ctx.setLineDash([4, 3]); ctx.strokeStyle = last.c >= last.o ? C.up : C.down; ctx.beginPath(); ctx.moveTo(0, yl); ctx.lineTo(plotW, yl); ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();

    ctx.fillStyle = last.c >= last.o ? C.up : C.down; ctx.fillRect(plotW, yl - 8, axisW, 16);
    ctx.fillStyle = '#04110a'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = `bold ${compact ? 9 : 11}px ui-monospace, monospace`;
    ctx.fillText(last.c.toFixed(2), plotW + 3, yl);

    // sub panes
    let py = mainH;
    if (showRsi) { this._drawRsi(ctx, r, xOf, i0, i1, py, subH, plotW, axisW); py += subH; }
    if (showMacd) { this._drawMacd(ctx, r, xOf, i0, i1, py, subH, plotW, axisW, bw); py += subH; }
    if (!compact) this._drawHover(ctx, bars, r, plotW, mainH, h, timeH, axisW);
  }

  _drawLine(ctx, arr, col, xOf, yOf, i0, i1) {
    ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.beginPath();
    let started = false;
    for (let i = i0; i <= i1; i++) {
      const v = arr[i]; if (Number.isNaN(v)) continue;
      const x = xOf(i), y = yOf(v);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  _drawBand(ctx, bb, xOf, yOf, i0, i1) {
    for (const key of ['upper', 'lower']) this._drawLine(ctx, bb[key], C.bb, xOf, yOf, i0, i1);
  }

  _drawZones(ctx, r, bars, xOf, yOf, plotW, N, F) {
    const ov = this.ov, compact = this.compact;
    const xr = plotW;
    const box = (z, fill, stroke, label) => {
      const x1 = Math.max(-5, xOf(z.startIdx) - this.layout.bw / 2);
      const x2 = z.endIdx != null ? xOf(z.endIdx) : xr;
      if (x2 < 0 || x1 > plotW) return;
      const y1 = yOf(z.top), y2 = yOf(z.bottom);
      ctx.fillStyle = fill; ctx.fillRect(x1, y1, x2 - x1, Math.max(2, y2 - y1));
      ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.strokeRect(x1 + 0.5, y1 + 0.5, x2 - x1, Math.max(2, y2 - y1));
      if (!compact) { ctx.fillStyle = stroke; ctx.font = '10px system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(label, Math.max(x1 + 3, 3), y1 + 2); }
    };
    const recent = list => list.slice(-(compact ? 3 : 4));
    if (ov.fvg) {
      for (const g of recent(r.fvgs.filter(g => g.state !== 'filled'))) box(g, C.fvg_bull, '#eab308', g.dir === 'bull' ? 'FVG+' : 'FVG−');
    }
    const live = z => z.state !== 'invalid' && z.state !== 'broken';
    if (ov.ob) for (const z of recent(r.orderBlocks.filter(z => z.kind === 'OB' && live(z)))) box(z, z.dir === 'bull' ? C.ob_bull : C.ob_bear, z.dir === 'bull' ? '#22c55e' : '#ef4444', `OB${z.dir === 'bull' ? '+' : '−'}${z.state === 'mitigated' ? ' ✓' : ''}`);
    if (ov.breaker) for (const z of recent(r.orderBlocks.filter(z => z.kind === 'BREAKER' && live(z)))) box(z, z.dir === 'bull' ? C.brk_bull : C.brk_bear, z.dir === 'bull' ? '#a855f7' : '#ec4899', `BRK${z.dir === 'bull' ? '+' : '−'}`);
    if (ov.mitigation) for (const z of recent(r.orderBlocks.filter(z => z.kind === 'MITIGATION' && live(z)))) box(z, z.dir === 'bull' ? C.mit_bull : C.mit_bear, z.dir === 'bull' ? '#14b8a6' : '#f97316', `MIT${z.dir === 'bull' ? '+' : '−'}`);
  }

  _drawStructure(ctx, r, bars, xOf, yOf, plotW) {
    const evs = r.structure.events.slice(-(this.compact ? 3 : 8));
    ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    for (const e of evs) {
      const x1 = xOf(e.fromIdx), x2 = xOf(e.idx), y = Math.round(yOf(e.level)) + 0.5;
      if (x2 < 0) continue;
      const col = e.type === 'CHOCH' ? '#f59e0b' : e.dir === 'bull' ? '#4ade80' : '#f87171';
      ctx.strokeStyle = col; ctx.setLineDash(e.type === 'CHOCH' ? [2, 3] : [6, 3]); ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke(); ctx.setLineDash([]);
      if (!this.compact) { ctx.fillStyle = col; ctx.fillText(e.type, (x1 + x2) / 2, e.dir === 'bull' ? y - 2 : y + 12); }
    }
  }

  _drawLiquidity(ctx, r, xOf, yOf, plotW) {
    ctx.font = '10px system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (const s of r.liquidity.sweeps.slice(-(this.compact ? 2 : 5))) {
      const x = xOf(s.idx), y = yOf(s.level);
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1; ctx.setLineDash([2, 2]);
      ctx.beginPath(); ctx.moveTo(xOf(s.pivotIdx), y); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#38bdf8'; ctx.beginPath();
      const ty = s.dir === 'bear' ? y - 6 : y + 6;
      ctx.moveTo(x, y); ctx.lineTo(x - 4, ty); ctx.lineTo(x + 4, ty); ctx.closePath(); ctx.fill();
      if (!this.compact) ctx.fillText(s.side + ' sweep', x + 6, ty);
    }
    if (!this.compact) {
      for (const p of r.liquidity.pools.slice(-4)) {
        const y = Math.round(yOf(p.level)) + 0.5;
        ctx.strokeStyle = 'rgba(56,189,248,.5)'; ctx.setLineDash([1, 3]);
        ctx.beginPath(); ctx.moveTo(xOf(p.fromIdx), y); ctx.lineTo(plotW, y); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'right'; ctx.fillText(p.type, plotW - 3, y - 6);
      }
    }
  }

  _drawSwings(ctx, r, xOf, yOf) {
    ctx.font = '9px system-ui'; ctx.textAlign = 'center';
    for (const p of r.pivots.slice(-30)) {
      ctx.fillStyle = p.type === 'H' ? '#f87171' : '#4ade80';
      ctx.fillText(p.label, xOf(p.i), p.type === 'H' ? yOf(p.price) - 7 : yOf(p.price) + 8);
    }
  }

  _drawElliott(ctx, r, xOf, yOf) {
    const w = r.elliott;
    if (!w.points.length) return;
    ctx.strokeStyle = C.elliott; ctx.lineWidth = 1.6; ctx.beginPath();
    w.points.forEach((p, k) => { const x = xOf(p.i), y = yOf(p.price); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();
    ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of w.points) {
      const x = xOf(p.i), y = yOf(p.price) + (p.type === 'H' ? -12 : 12);
      if (this.compact && !'12345ABC'.includes(p.wave)) continue;
      ctx.fillStyle = 'rgba(245,158,11,.18)'; ctx.beginPath(); ctx.arc(x, y, this.compact ? 6 : 8, 0, 7); ctx.fill();
      ctx.fillStyle = C.elliott; ctx.fillText(p.wave, x, y + 0.5);
    }
  }

  _drawPatterns(ctx, r, bars, xOf, yOf) {
    ctx.font = '9px system-ui'; ctx.textAlign = 'center';
    for (const p of r.patterns.filter(p => p.dir !== 'neutral').slice(-4)) {
      const b = bars[p.idx]; const x = xOf(p.idx);
      ctx.fillStyle = p.dir === 'bull' ? '#4ade80' : '#f87171';
      const y = p.dir === 'bull' ? yOf(b.l) + 10 : yOf(b.h) - 10;
      ctx.fillText(p.dir === 'bull' ? '▲' : '▼', x, y);
    }
  }

  _drawLevels(ctx, r, yOf, plotW) {
    ctx.font = '9px ui-monospace, monospace'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    const draw = (lv, col) => {
      const y = Math.round(yOf(lv.level)) + 0.5;
      ctx.strokeStyle = col; ctx.globalAlpha = 0.35; ctx.setLineDash([8, 6]);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(plotW, y); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      ctx.fillStyle = col; ctx.fillText(`${lv.kind} ${lv.level.toFixed(2)}`, plotW - 3, y - 1);
    };
    if (r.supports[0]) draw(r.supports[0], '#4ade80');
    if (r.resistances[0]) draw(r.resistances[0], '#f87171');
  }

  _drawForecast(ctx, r, bars, xOf, yOf, bw, N) {
    const f = r.forecast;
    const last = bars.at(-1);
    const xs = [xOf(N - 1), ...f.candles.map((c, k) => xOf(N - 1 + c.k))];
    // 2σ then 1σ cone
    const cone = (upKey, dnKey, fill) => {
      ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(xs[0], yOf(last.c));
      f.candles.forEach((c, k) => ctx.lineTo(xs[k + 1], yOf(c[upKey])));
      for (let k = f.candles.length - 1; k >= 0; k--) ctx.lineTo(xs[k + 1], yOf(f.candles[k][dnKey]));
      ctx.closePath(); ctx.fill();
    };
    cone('up2', 'dn2', C.cone2); cone('up1', 'dn1', C.cone1);
    // projected path
    ctx.strokeStyle = 'rgba(147,197,253,.7)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.beginPath();
    ctx.moveTo(xs[0], yOf(last.c)); f.candles.forEach((c, k) => ctx.lineTo(xs[k + 1], yOf(c.c))); ctx.stroke(); ctx.setLineDash([]);
    // candles (blue)
    const body = Math.max(1, bw * 0.7);
    for (const c of f.candles) {
      const x = xOf(N - 1 + c.k);
      ctx.strokeStyle = C.fc; ctx.fillStyle = c.c >= c.o ? C.fcFill : 'rgba(30,64,175,0.9)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, yOf(c.h)); ctx.lineTo(Math.round(x) + 0.5, yOf(c.l)); ctx.stroke();
      const yo = yOf(c.o), yc = yOf(c.c);
      const top = Math.min(yo, yc), hgt = Math.max(1, Math.abs(yc - yo));
      ctx.fillRect(x - body / 2, top, body, hgt); ctx.strokeRect(x - body / 2 + 0.5, top + 0.5, body, hgt);
    }
    if (!this.compact) {
      const end = f.candles.at(-1);
      ctx.fillStyle = '#93c5fd'; ctx.font = '10px system-ui'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      ctx.fillText(`Forecast ${f.horizon} bars → ${end.c.toFixed(2)} (±${(end.up1 - end.c).toFixed(1)})`, this.layout.plotW - 4, 14);
    }
  }

  _pane(ctx, y, h, plotW, axisW, title) {
    ctx.fillStyle = '#0d1320'; ctx.fillRect(0, y, plotW + axisW, h);
    ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(plotW + axisW, y + 0.5); ctx.stroke();
    ctx.fillStyle = C.axis; ctx.font = '10px system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(title, 4, y + 3);
  }

  _drawRsi(ctx, r, xOf, i0, i1, y, h, plotW, axisW) {
    this._pane(ctx, y, h, plotW, axisW, `RSI 14 · ${fmt(r.indicators.rsi, 1)}`);
    const yy = v => y + 14 + (100 - v) / 100 * (h - 18);
    ctx.strokeStyle = 'rgba(148,163,184,.3)'; ctx.setLineDash([3, 3]);
    for (const lv of [30, 50, 70]) { ctx.beginPath(); ctx.moveTo(0, yy(lv)); ctx.lineTo(plotW, yy(lv)); ctx.stroke(); }
    ctx.setLineDash([]);
    ctx.save(); ctx.beginPath(); ctx.rect(0, y, plotW, h); ctx.clip();
    ctx.strokeStyle = '#c084fc'; ctx.lineWidth = 1.2; ctx.beginPath(); let s = false;
    for (let i = i0; i <= i1; i++) { const v = r.series.rsi[i]; if (Number.isNaN(v)) continue; const px = xOf(i); s ? ctx.lineTo(px, yy(v)) : (ctx.moveTo(px, yy(v)), s = true); }
    ctx.stroke(); ctx.restore();
  }

  _drawMacd(ctx, r, xOf, i0, i1, y, h, plotW, axisW, bw) {
    this._pane(ctx, y, h, plotW, axisW, `MACD · ${fmt(r.indicators.macdHist, 3)}`);
    const m = r.series.macd;
    let mx = 0; for (let i = i0; i <= i1; i++) for (const a of [m.line[i], m.signal[i], m.hist[i]]) if (!Number.isNaN(a)) mx = Math.max(mx, Math.abs(a));
    mx = mx || 1; const mid = y + 14 + (h - 18) / 2, sc = (h - 22) / 2 / mx;
    ctx.save(); ctx.beginPath(); ctx.rect(0, y, plotW, h); ctx.clip();
    for (let i = i0; i <= i1; i++) {
      const v = m.hist[i]; if (Number.isNaN(v)) continue;
      ctx.fillStyle = v >= 0 ? 'rgba(34,197,94,.6)' : 'rgba(239,68,68,.6)';
      ctx.fillRect(xOf(i) - bw * 0.35, v >= 0 ? mid - v * sc : mid, bw * 0.7, Math.max(1, Math.abs(v) * sc));
    }
    for (const [arr, col] of [[m.line, '#38bdf8'], [m.signal, '#f59e0b']]) {
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath(); let s = false;
      for (let i = i0; i <= i1; i++) { const v = arr[i]; if (Number.isNaN(v)) continue; const px = xOf(i); s ? ctx.lineTo(px, mid - v * sc) : (ctx.moveTo(px, mid - v * sc), s = true); }
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawHover(ctx, bars, r, plotW, mainH, h, timeH, axisW) {
    const hv = this.hover; if (!hv || hv.x > plotW || hv.y > h) return;
    const { iOf, N, F } = this.layout;
    const i = iOf(hv.x);
    ctx.strokeStyle = 'rgba(148,163,184,.35)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(hv.x + 0.5, 0); ctx.lineTo(hv.x + 0.5, h - timeH); ctx.stroke();
    if (hv.y < mainH) { ctx.beginPath(); ctx.moveTo(0, hv.y + 0.5); ctx.lineTo(plotW, hv.y + 0.5); ctx.stroke(); }
    ctx.setLineDash([]);
    if (hv.y < mainH) {
      const p = this.pOf(hv.y);
      ctx.fillStyle = '#334155'; ctx.fillRect(plotW, hv.y - 8, axisW, 16);
      ctx.fillStyle = '#e2e8f0'; ctx.font = '11px ui-monospace, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(p.toFixed(2), plotW + 3, hv.y);
    }
    let txt = '';
    if (i >= 0 && i < N) {
      const b = bars[i];
      txt = `${new Date(b.t).toISOString().slice(5, 16).replace('T', ' ')}  O ${b.o.toFixed(2)}  H ${b.h.toFixed(2)}  L ${b.l.toFixed(2)}  C ${b.c.toFixed(2)}${b.v ? `  V ${b.v.toFixed(0)}` : ''}`;
    } else if (r?.ready && i >= N && i < N + F) {
      const c = r.forecast.candles[i - N];
      txt = `FORECAST +${c.k}  O ${c.o.toFixed(2)}  C ${c.c.toFixed(2)}  1σ ${c.dn1.toFixed(2)}–${c.up1.toFixed(2)}  2σ ${c.dn2.toFixed(2)}–${c.up2.toFixed(2)}`;
    }
    if (txt) { ctx.font = '11px ui-monospace, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = 'rgba(11,15,23,.8)'; ctx.fillRect(4, 3, ctx.measureText(txt).width + 8, 16); ctx.fillStyle = C.text; ctx.fillText(txt, 8, 6); }
  }
}

function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}
