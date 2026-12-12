// App state with persistence. Each timeframe page has its OWN settings object, so switching
// pages never resets what the user configured on another page.
import { load, save } from './core/storage.js';
import { TIMEFRAMES } from './core/timeframes.js';
import { DEFAULT_OVERLAYS } from './chart/chart.js';

const pageDefaults = () => ({
  view: { barW: 8, offset: 0 },
  overlays: { ...DEFAULT_OVERLAYS },
  horizon: 8,
  tab: 'analysis',
});

export function loadState() {
  const config = load('config', { provider: 'binance', tdApiKey: '', tdPollSeconds: 75 });
  const pages = {};
  for (const tf of TIMEFRAMES) {
    const saved = load(`page:${tf.id}`, pageDefaults());
    pages[tf.id] = {
      ...pageDefaults(), ...saved,
      view: { ...pageDefaults().view, ...saved.view },
      overlays: { ...DEFAULT_OVERLAYS, ...saved.overlays },
    };
  }
  const ui = load('ui', { active: '1m', gridCols: 0 });
  return { config, pages, ui };
}

let t = null;
const pending = new Set();
let stateRef = null;
function flushNow() {
  clearTimeout(t); t = null;
  if (!stateRef) return;
  const all = pending.has('all');
  if (all || pending.has('config')) save('config', stateRef.config);
  if (all || pending.has('ui')) save('ui', stateRef.ui);
  if (all || pending.has('pages')) for (const id of Object.keys(stateRef.pages)) save(`page:${id}`, stateRef.pages[id]);
  pending.clear();
}
export function persist(state, which = 'all') {
  stateRef = state; pending.add(which);
  clearTimeout(t); t = setTimeout(flushNow, 150);
}
export const flushState = flushNow;
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });
}
