// One independent timeframe page: own chart, own settings, own analysis engine, own log.
import { ChartView } from '../chart/chart.js';
import { TimeframeEngine } from '../analysis/engine.js';
import { el, f2, f0, pct, biasChip, BIAS_AR, fmtTime, ago, bar, lines } from './util.js';

const OVERLAY_BTNS = [
  ['ob', 'OB'], ['breaker', 'Breaker'], ['mitigation', 'Mitigation'], ['fvg', 'FVG'], ['liquidity', 'Liquidity'],
  ['structure', 'BOS/CHOCH'], ['swings', 'Swings'], ['elliott', 'Elliott'], ['ema', 'EMA'], ['bb', 'BB'],
  ['patterns', 'PA'], ['levels', 'S/R'], ['rsi', 'RSI'], ['macd', 'MACD'], ['forecast', 'Forecast'],
];
const TABS = [['analysis', 'Analysis'], ['zones', 'ICT Zones'], ['indicators', 'Indicators'], ['log', 'Log']];

export class TFPage {
  constructor({ tf, hub, history, settings, onChange }) {
    this.tf = tf; this.hub = hub; this.history = history; this.s = settings; this.onChange = onChange;
    this.engine = new TimeframeEngine(tf, hub, settings);
    this.root = el('section', 'page tfpage');
    this.root.dataset.page = tf.id;
    this.root.innerHTML = `
      <div class="tf-head">
        <div class="tf-title">XAUUSD <b>${tf.label}</b></div>
        <div class="tf-price" data-k="price">–</div>
        <div data-k="chip"></div>
        <div class="spacer"></div>
        <label class="mini">Forecast
          <select data-k="horizon">${[4, 8, 12, 20].map(h => `<option value="${h}">${h} bars</option>`).join('')}</select>
        </label>
        <button class="btn ghost sm" data-k="resetview">Reset view</button>
      </div>
      <div class="toggles" data-k="toggles"></div>
      <div class="chart-host" data-k="chart"></div>
      <div class="tabs" data-k="tabs"></div>
      <div class="panel" data-k="panel"></div>`;
    this.q = k => this.root.querySelector(`[data-k="${k}"]`);
    this._buildToggles();
    this._buildTabs();
    const hs = this.q('horizon'); hs.value = String(this.s.horizon);
    hs.onchange = () => { this.s.horizon = +hs.value; this.onChange(); this.refresh(true); };
    this.q('resetview').onclick = () => { this.s.view.barW = 8; this.s.view.offset = 0; this.chart.requestDraw(); this.onChange(); };
    this.chart = new ChartView(this.q('chart'), {
      tf, settings: this.s,
      getBars: () => this.hub.bars(tf.id), getResult: () => this.engine.result,
      onViewChange: () => this.onChange(),
    });
    this._panelKey = '';
  }

  get result() { return this.engine.result; }

  _buildToggles() {
    const box = this.q('toggles'); box.innerHTML = '';
    for (const [k, label] of OVERLAY_BTNS) {
      const b = el('button', 'tg' + (this.s.overlays[k] ? ' on' : ''), label);
      b.dataset.ov = k;
      b.onclick = () => { this.s.overlays[k] = !this.s.overlays[k]; b.classList.toggle('on', this.s.overlays[k]); this.chart.requestDraw(); this.onChange(); };
      box.appendChild(b);
    }
  }

  _buildTabs() {
    const box = this.q('tabs'); box.innerHTML = '';
    for (const [k, label] of TABS) {
      const b = el('button', 'tab' + (this.s.tab === k ? ' on' : ''), label);
      b.onclick = () => { this.s.tab = k; [...box.children].forEach(c => c.classList.toggle('on', c === b)); this._panelKey = ''; this.refresh(true); this.onChange(); };
      box.appendChild(b);
    }
  }

  // Recompute analysis (cheap, cached by data version) and update visible bits.
  refresh(force = false) {
    const r = this.engine.get();
    const last = this.hub.bars(this.tf.id).at(-1);
    if (last) this.q('price').textContent = last.c.toFixed(2);
    this.q('chip').innerHTML = biasChip(r);
    this.chart.requestDraw();
    const key = `${this.s.tab}|${this.hub.version(this.tf.id)}|${this.history.get(this.tf.id).analyses.length}|${this.history.get(this.tf.id).forecasts.filter(f => f.result).length}`;
    if (force || key !== this._panelKey) { this._panelKey = key; this.q('panel').innerHTML = this._renderPanel(r); }
  }

  _renderPanel(r) {
    if (!r?.ready) return `<div class="empty">Waiting for enough candles (${r?.bars ?? 0}/60)…</div>`;
    switch (this.s.tab) {
      case 'zones': return this._zones(r);
      case 'indicators': return this._indicators(r);
      case 'log': return this._log();
      default: return this._analysis(r);
    }
  }

  _analysis(r) {
    const w = r.elliott, f = r.forecast, ms = r.structure;
    const comp = Object.entries(r.components).map(([k, v]) =>
      `<div class="crow"><span>${k.replace('_', ' ')}</span>${bar(v, 120)}<em>${(v * 100).toFixed(0)}</em></div>`).join('');
    const pats = r.patterns.filter(p => p.dir !== 'neutral' || true).slice(-5).reverse()
      .map(p => `<li class="${p.dir}">${p.name} <small>${ago(p.t)} ago</small></li>`).join('') || '<li class="muted">لا نماذج شموع حديثة</li>';
    const setup = r.setup ? `<div class="setup ${r.bias}"><b>${r.setup.side}</b> @ ${f2(r.setup.entry)} · SL ${f2(r.setup.stop)} · TP1 ${f2(r.setup.tp1)} · TP2 ${f2(r.setup.tp2)} <small>(ATR-based, RR 1:2)</small></div>` : '<div class="setup neutral">لا توجد صفقة — الانحياز محايد</div>';
    return `
      <div class="grid2">
        <div class="card">
          <h4>AI Verdict</h4>
          <div class="summary">${lines(r.summary)}</div>
          ${setup}
          <div class="comps">${comp}</div>
        </div>
        <div class="card">
          <h4>Structure · BOS / CHOCH</h4>
          <div class="kv"><span>Trend</span><b class="${ms.trend}">${ms.trend.toUpperCase()}</b></div>
          <div class="kv"><span>Last event</span><b>${ms.lastEvent ? `${ms.lastEvent.type} ${ms.lastEvent.dir === 'bull' ? '▲' : '▼'} @ ${f2(ms.lastEvent.level)}` : '–'}</b></div>
          <div class="kv"><span>Range</span><b>${ms.range ? `${f2(ms.range.low)} – ${f2(ms.range.high)}` : '–'}</b></div>
          <div class="kv"><span>Premium/Discount</span><b>${r.pd.zone}${r.pd.pct != null ? ` (${(r.pd.pct * 100).toFixed(0)}%)` : ''}</b></div>
          <div class="kv"><span>Supports</span><b>${r.supports.map(s => f2(s.level)).join(' · ') || '–'}</b></div>
          <div class="kv"><span>Resistances</span><b>${r.resistances.map(s => f2(s.level)).join(' · ') || '–'}</b></div>
        </div>
        <div class="card">
          <h4>Elliott Wave <small>${w.score ? `${w.score}% rule-fit` : ''}</small></h4>
          <div class="kv"><span>Pattern</span><b>${w.pattern || '–'} · ${w.status}</b></div>
          <div class="kv"><span>Now</span><b dir="auto">${w.currentWave || '–'}</b></div>
          <div class="kv"><span>Target</span><b>${w.target ? f2(w.target) : '–'}</b></div>
          <div class="kv"><span>Invalidation</span><b>${w.invalidation ? f2(w.invalidation) : '–'}</b></div>
          ${w.notes.map(n => `<div class="note" dir="auto">${n}</div>`).join('')}
        </div>
        <div class="card">
          <h4>Price Action</h4>
          <ul class="pa">${pats}</ul>
          <div class="kv"><span>Last 10 candles</span><b>${r.flow.upCount}↑ / ${r.flow.downCount}↓</b></div>
        </div>
        <div class="card fc">
          <h4>Forecast <small>(blue candles · ${f.horizon} bars)</small></h4>
          <div class="kv"><span>Direction</span><b class="${f.direction === 'up' ? 'bull' : f.direction === 'down' ? 'bear' : 'neutral'}">${f.direction.toUpperCase()}</b></div>
          <div class="kv"><span>Expected close</span><b>${f2(f.candles.at(-1).c)} (${f.expectedMove >= 0 ? '+' : ''}${f2(f.expectedMove)})</b></div>
          <div class="kv"><span>1σ range</span><b>${f2(f.range1[0])} – ${f2(f.range1[1])}</b></div>
          <div class="kv"><span>2σ range</span><b>${f2(f.range2[0])} – ${f2(f.range2[1])}</b></div>
          <div class="kv"><span>Target pull</span><b>${f.target ? f2(f.target) : '–'}</b></div>
        </div>
      </div>`;
  }

  _zones(r) {
    const st = { active: 'نشط', mitigated: 'مُخفَّف', invalid: 'ملغى', tested: 'مُختبَر', broken: 'مكسور', open: 'مفتوح', partial: 'جزئي', filled: 'ممتلئ' };
    const zrow = z => `<tr class="${z.dir}"><td>${z.kind}</td><td>${z.dir === 'bull' ? '▲' : '▼'}</td><td>${f2(z.bottom)} – ${f2(z.top)}</td><td>${st[z.state] || z.state}</td><td>${z.touches ?? ''}</td><td>${fmtTime(z.t)}</td></tr>`;
    const blocks = r.orderBlocks.filter(z => z.state !== 'invalid' || z.kind === 'OB').slice(-14).reverse();
    const byKind = k => blocks.filter(z => z.kind === k);
    const section = (title, list) => `<div class="card"><h4>${title} <small>${list.length}</small></h4>${list.length ? `<table class="tbl"><tr><th>Type</th><th></th><th>Zone</th><th>State</th><th>Touch</th><th>Time</th></tr>${list.map(zrow).join('')}</table>` : '<div class="muted">لا توجد مناطق</div>'}</div>`;
    const gaps = r.fvgs.filter(g => g.state !== 'filled').slice(-8).reverse();
    const gapTbl = gaps.length ? `<table class="tbl"><tr><th>Type</th><th></th><th>Gap</th><th>Fill</th><th>Time</th></tr>${gaps.map(g => `<tr class="${g.dir}"><td>FVG</td><td>${g.dir === 'bull' ? '▲' : '▼'}</td><td>${f2(g.bottom)} – ${f2(g.top)}</td><td>${(g.fill * 100).toFixed(0)}%</td><td>${fmtTime(g.t)}</td></tr>`).join('')}</table>` : '<div class="muted">لا فجوات مفتوحة</div>';
    const sw = r.liquidity.sweeps.slice(-8).reverse();
    const swTbl = sw.length ? `<table class="tbl"><tr><th>Side</th><th>Level</th><th>Reaction</th><th>Time</th></tr>${sw.map(s => `<tr class="${s.dir}"><td>${s.side}</td><td>${f2(s.level)}</td><td>${s.dir === 'bull' ? 'sweep lows → bullish' : 'sweep highs → bearish'}</td><td>${fmtTime(s.t)}</td></tr>`).join('')}</table>` : '<div class="muted">لا Sweeps</div>';
    const pools = r.liquidity.pools.map(p => `<span class="pill">${p.type} ${f2(p.level)}</span>`).join('') || '<span class="muted">–</span>';
    const evs = r.structure.events.slice(-8).reverse();
    const evTbl = evs.length ? `<table class="tbl"><tr><th>Event</th><th></th><th>Level</th><th>Time</th></tr>${evs.map(e => `<tr class="${e.dir}"><td>${e.type}</td><td>${e.dir === 'bull' ? '▲' : '▼'}</td><td>${f2(e.level)}</td><td>${fmtTime(e.t)}</td></tr>`).join('')}</table>` : '<div class="muted">–</div>';
    return `<div class="grid2">
      ${section('Order Blocks', byKind('OB'))}
      ${section('Breaker Blocks', byKind('BREAKER'))}
      ${section('Mitigation Blocks', byKind('MITIGATION'))}
      <div class="card"><h4>Fair Value Gaps <small>${gaps.length}</small></h4>${gapTbl}</div>
      <div class="card"><h4>Liquidity Sweeps</h4>${swTbl}<div class="pools">Resting liquidity: ${pools}</div></div>
      <div class="card"><h4>BOS / CHOCH</h4>${evTbl}</div>
    </div>`;
  }

  _indicators(r) {
    const i = r.indicators;
    const row = (k, v, cls = '') => `<div class="kv"><span>${k}</span><b class="${cls}">${v}</b></div>`;
    const cmp = (a, b) => (a > b ? 'bull' : 'bear');
    return `<div class="grid2">
      <div class="card"><h4>Trend</h4>
        ${row('EMA 20', f2(i.ema20), cmp(r.price, i.ema20))}${row('EMA 50', f2(i.ema50), cmp(r.price, i.ema50))}${row('EMA 200', f2(i.ema200), cmp(r.price, i.ema200))}
        ${row('ADX', `${f0(i.adx)} (${i.trendStrength})`)}${row('+DI / −DI', `${f0(i.pdi)} / ${f0(i.mdi)}`, i.pdi > i.mdi ? 'bull' : 'bear')}
      </div>
      <div class="card"><h4>Momentum</h4>
        ${row('RSI 14', `${f0(i.rsi)} · ${i.rsiState}`, i.rsi > 55 ? 'bull' : i.rsi < 45 ? 'bear' : '')}
        ${row('MACD', f2(i.macd), i.macd > 0 ? 'bull' : 'bear')}${row('Signal', f2(i.macdSignal))}${row('Histogram', (i.macdHist ?? NaN).toFixed(3), i.macdHist > 0 ? 'bull' : 'bear')}
      </div>
      <div class="card"><h4>Volatility</h4>
        ${row('ATR 14', f2(i.atr))}${row('BB upper', f2(i.bbUpper))}${row('BB lower', f2(i.bbLower))}${row('BB position', pct(i.bbPos))}
        ${row('σ per bar', (r.forecast.sigmaPct).toFixed(3) + '%')}
      </div>
    </div>`;
  }

  _log() {
    const d = this.history.get(this.tf.id);
    const st = this.history.stats(this.tf.id);
    const stats = st.n ? `<div class="stats"><span>Direction accuracy <b>${pct(st.dirAcc)}</b></span><span>Inside 1σ <b>${pct(st.in1)}</b></span><span>Inside 2σ <b>${pct(st.in2)}</b></span><span>Mean error <b>${st.mae.toFixed(2)} ATR</b></span><span>Scored <b>${st.n}</b></span><span>Pending <b>${st.pending}</b></span></div>` : `<div class="stats"><span>لم يُقيَّم أي توقع بعد — يُقيَّم التوقع عندما تُغلق الشمعة ${this.s.horizon} بعد وقت إصداره (${st.pending} بانتظار)</span></div>`;
    const an = d.analyses.slice(0, 25).map(a => `<li class="${a.bias}"><div><b>${fmtTime(a.at)}</b> <span class="chip ${a.bias}">${a.bias.toUpperCase()} ${a.score > 0 ? '+' : ''}${a.score}</span> <small>${a.reason} · @${f2(a.price)}</small></div><div class="logtxt">${lines(a.text)}</div></li>`).join('') || '<li class="muted">لا سجل بعد</li>';
    const fc = d.forecasts.slice(0, 25).map(f => {
      const res = f.result;
      const badge = !res ? '<span class="chip neutral">pending</span>' : res.dirOk ? '<span class="chip bull">✓ direction</span>' : '<span class="chip bear">✗ direction</span>';
      return `<tr><td>${fmtTime(f.baseT)}</td><td>${f.horizon}</td><td>${f2(f.basePrice)}</td><td class="${f.direction === 'up' ? 'bull' : f.direction === 'down' ? 'bear' : ''}">${f2(f.predicted)}</td><td>${res ? f2(res.actual) : '–'}</td><td>${res ? `${res.error >= 0 ? '+' : ''}${f2(res.error)}` : '–'}</td><td>${res ? (res.in1 ? '1σ' : res.in2 ? '2σ' : 'out') : ''}</td><td>${badge}</td></tr>`;
    }).join('');
    return `<div class="card"><h4>Forecast accuracy — ${this.tf.label}</h4>${stats}</div>
      <div class="grid2">
        <div class="card"><h4>Analysis log <small>${d.analyses.length}</small></h4><ul class="log">${an}</ul></div>
        <div class="card"><h4>Forecast log <small>${d.forecasts.length}</small></h4><div class="scroll"><table class="tbl"><tr><th>Base bar</th><th>H</th><th>Price</th><th>Predicted</th><th>Actual</th><th>Err</th><th>Band</th><th>Result</th></tr>${fc || '<tr><td colspan=8 class="muted">–</td></tr>'}</table></div></div>
      </div>`;
  }

  destroy() { this.chart.destroy(); this.root.remove(); }
}
