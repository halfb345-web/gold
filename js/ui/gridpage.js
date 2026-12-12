// ALL TIMEFRAMES — the six charts together in a responsive, user-switchable grid.
// Cells share each timeframe's engine/overlays with its own page (same analysis), but keep
// their own compact zoom so the grid never disturbs a page's view.
import { ChartView } from '../chart/chart.js';
import { el, biasChip, f2 } from './util.js';

export class GridPage {
  constructor({ tfs, hub, pages, ui, onChange, onOpen }) {
    this.tfs = tfs; this.hub = hub; this.pages = pages; this.ui = ui; this.onChange = onChange; this.onOpen = onOpen;
    this.root = el('section', 'page gridpage');
    this.root.dataset.page = 'all';
    this.root.innerHTML = `
      <div class="tf-head">
        <div class="tf-title">ALL TIMEFRAMES <b>XAUUSD</b></div>
        <div class="spacer"></div>
        <div class="seg" data-k="cols">
          ${[[0, 'Auto'], [1, '1'], [2, '2'], [3, '3']].map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('')}
        </div>
      </div>
      <div class="gridwrap" data-k="grid"></div>`;
    this.grid = this.root.querySelector('[data-k="grid"]');
    this.cells = new Map();
    for (const tf of tfs) {
      const cell = el('div', 'cell');
      cell.innerHTML = `<div class="cell-head"><b>${tf.short}</b><span data-k="px"></span><span data-k="chip"></span><button class="btn ghost sm" title="Open page">Open ↗</button></div><div class="cell-chart"></div>`;
      cell.querySelector('button').onclick = () => onOpen(tf.id);
      this.grid.appendChild(cell);
      const ps = pages.get(tf.id);
      const s = { view: { barW: 5, offset: 0 }, overlays: ps.s.overlays, get horizon() { return ps.s.horizon; } };
      const chart = new ChartView(cell.querySelector('.cell-chart'), {
        tf, settings: s, compact: true,
        getBars: () => hub.bars(tf.id), getResult: () => ps.engine.result,
      });
      this.cells.set(tf.id, { cell, chart, ps });
    }
    const seg = this.root.querySelector('[data-k="cols"]');
    seg.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      this.ui.gridCols = +b.dataset.v; this.onChange(); this.applyCols();
    };
    this.applyCols();
  }

  applyCols() {
    const c = this.ui.gridCols;
    this.grid.style.gridTemplateColumns = c ? `repeat(${c}, minmax(0, 1fr))` : '';
    this.grid.classList.toggle('auto', !c);
    this.root.querySelectorAll('[data-k="cols"] button').forEach(b => b.classList.toggle('on', +b.dataset.v === c));
    requestAnimationFrame(() => this.cells.forEach(x => x.chart.resize()));
  }

  refresh() {
    for (const [tfId, x] of this.cells) {
      const r = x.ps.engine.result;
      const last = this.hub.bars(tfId).at(-1);
      x.cell.querySelector('[data-k="px"]').textContent = last ? f2(last.c) : '–';
      x.cell.querySelector('[data-k="chip"]').innerHTML = biasChip(r);
      x.chart.resize(); x.chart.requestDraw();
    }
  }
}
