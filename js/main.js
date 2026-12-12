import { TIMEFRAMES } from './core/timeframes.js';
import { MarketDataHub } from './data/hub.js';
import { HistoryStore } from './analysis/history.js';
import { loadState, persist } from './state.js';
import { TFPage } from './ui/tfpage.js';
import { GridPage } from './ui/gridpage.js';
import { MasterPage } from './ui/masterpage.js';
import { $, f2 } from './ui/util.js';

const state = loadState();
const hub = new MarketDataHub();
const history = new HistoryStore(TIMEFRAMES);
const pagesEl = $('#pages');
const nav = $('#bottomnav');

const tfPages = new Map();
for (const tf of TIMEFRAMES) {
  const p = new TFPage({ tf, hub, history, settings: state.pages[tf.id], onChange: () => persist(state, 'pages') });
  tfPages.set(tf.id, p);
  pagesEl.appendChild(p.root);
}
const openPage = id => showPage(id);
const grid = new GridPage({ tfs: TIMEFRAMES, hub, pages: tfPages, ui: state.ui, onChange: () => persist(state, 'ui'), onOpen: openPage });
const master = new MasterPage({ tfs: TIMEFRAMES, hub, getResult: id => tfPages.get(id).engine.result, onOpen: openPage });
pagesEl.append(grid.root, master.root);

// ---------- navigation (all pages stay mounted => settings/zoom/tab are never lost) ----------
const NAV = [...TIMEFRAMES.map(t => ({ id: t.id, label: t.short, sub: t.label })), { id: 'all', label: 'ALL', sub: 'All TFs' }, { id: 'master', label: 'AI', sub: 'Master' }];
const roots = { all: grid.root, master: master.root };
for (const [id, p] of tfPages) roots[id] = p.root;

for (const n of NAV) {
  const b = document.createElement('button');
  b.className = 'navbtn'; b.dataset.id = n.id;
  b.innerHTML = `<i class="ndot" data-dot="${n.id}"></i><span class="nl">${n.label}</span><small>${n.sub}</small>`;
  b.onclick = () => showPage(n.id);
  nav.appendChild(b);
}

function showPage(id) {
  if (!roots[id]) id = '1m';
  state.ui.active = id; persist(state, 'ui');
  for (const [k, r] of Object.entries(roots)) r.classList.toggle('active', k === id);
  nav.querySelectorAll('.navbtn').forEach(b => b.classList.toggle('on', b.dataset.id === id));
  if (location.hash.slice(1) !== id) history_replace(id);
  refreshActive(true);
}
function history_replace(id) { try { window.history.replaceState(null, '', '#' + id); } catch { /* ignore */ } }

function refreshActive(force = false) {
  const id = state.ui.active;
  if (tfPages.has(id)) tfPages.get(id).refresh(force);
  else if (id === 'all') grid.refresh();
  else if (id === 'master') master.refresh();
}

// ---------- analysis loop: every timeframe is analysed independently, whether visible or not ----------
const dirty = new Set(TIMEFRAMES.map(t => t.id));
function markDirty(tfId) { dirty.add(tfId); }
hub.on('bar', markDirty);
hub.on('series', markDirty);

function processDirty() {
  if (!dirty.size) return;
  const ids = [...dirty]; dirty.clear();
  for (const id of ids) {
    const tf = TIMEFRAMES.find(t => t.id === id);
    const p = tfPages.get(id);
    try {
      const r = p.engine.get();
      if (r.ready) { history.evaluate(tf, hub.bars(id)); history.record(tf, r); }
      const dot = nav.querySelector(`[data-dot="${id}"]`);
      if (dot) dot.className = `ndot ${r.ready ? r.bias : ''}`;
    } catch (e) { console.error('[analysis]', id, e); }
  }
  const dotM = nav.querySelector('[data-dot="master"]');
  if (dotM && master.m) dotM.className = `ndot ${master.m.bias}`;
  refreshActive();
  if (state.ui.active !== 'master') master.refresh(); // keeps master log + nav dot current
}
setInterval(processDirty, 700);

// ---------- header ----------
let ref24 = null;
function updateTicker() {
  const p = hub.lastPrice; if (p == null) return;
  $('#px').textContent = p.toFixed(2);
  const h1 = hub.bars('1h');
  if (h1.length > 24) {
    ref24 = h1[h1.length - 25].c;
    const d = p - ref24, pc = d / ref24 * 100;
    const e = $('#pxchg'); e.textContent = `${d >= 0 ? '+' : ''}${d.toFixed(2)} (${pc.toFixed(2)}%)`; e.className = d >= 0 ? 'bull' : 'bear';
  }
}
hub.on('price', (p, prev) => {
  updateTicker();
  const e = $('#px'); if (prev != null) { e.classList.remove('flashUp', 'flashDn'); void e.offsetWidth; e.classList.add(p >= prev ? 'flashUp' : 'flashDn'); }
});
hub.on('status', s => {
  $('#dot').className = `dot ${s.state}`;
  $('#stxt').textContent = s.state + (s.detail ? ` · ${s.detail}` : '');
  $('#sym').textContent = hub.symbolLabel;
  if (s.state === 'error' && /Binance|HTTP|fetch|Failed/i.test(s.detail || '')) $('#stxt').title = 'Check connection, or switch data source in Settings';
});

// ---------- settings ----------
const modal = $('#modal');
const setProvider = $('#setProvider'), setKey = $('#setKey'), setPoll = $('#setPoll');
const syncRows = () => { const td = setProvider.value === 'twelvedata'; $('#rowKey').style.display = td ? '' : 'none'; $('#rowPoll').style.display = td ? '' : 'none'; };
setProvider.onchange = syncRows;
$('#btnSettings').onclick = () => { setProvider.value = state.config.provider; setKey.value = state.config.tdApiKey; setPoll.value = state.config.tdPollSeconds; syncRows(); modal.classList.remove('hidden'); };
$('#btnCancel').onclick = () => modal.classList.add('hidden');
$('#btnSave').onclick = () => {
  state.config.provider = setProvider.value;
  state.config.tdApiKey = setKey.value.trim();
  state.config.tdPollSeconds = Math.max(20, +setPoll.value || 75);
  if (state.config.provider === 'twelvedata' && !state.config.tdApiKey) { alert('Twelve Data needs an API key.'); return; }
  persist(state, 'config'); modal.classList.add('hidden'); startFeed();
};
$('#btnResetHist').onclick = () => { if (confirm('Clear analysis & forecast logs for all timeframes?')) { TIMEFRAMES.forEach(t => history.clear(t.id)); localStorage.removeItem('goldai:master:log'); master.log = []; refreshActive(true); } };
modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });

// ---------- keyboard: 1-6 timeframes, 7 all, 8 master, ←/→ ----------
window.addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea') || e.ctrlKey || e.metaKey) return;
  const ids = NAV.map(n => n.id);
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= 8) showPage(ids[n - 1]);
  else if (e.key === 'ArrowRight') showPage(ids[Math.min(ids.length - 1, ids.indexOf(state.ui.active) + 1)]);
  else if (e.key === 'ArrowLeft') showPage(ids[Math.max(0, ids.indexOf(state.ui.active) - 1)]);
});
window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (id && roots[id] && id !== state.ui.active) showPage(id); });
window.addEventListener('beforeunload', () => history.flush());
window.addEventListener('resize', () => refreshActive());

function startFeed() {
  hub.start(state.config).then(() => { TIMEFRAMES.forEach(t => markDirty(t.id)); updateTicker(); }).catch(e => {
    console.error(e); $('#stxt').textContent = 'error · ' + e.message;
  });
}

showPage(location.hash.slice(1) || state.ui.active);
startFeed();
window.goldApp = { hub, history, tfPages, grid, master, state, showPage };
