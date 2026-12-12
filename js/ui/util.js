export const $ = (sel, root = document) => root.querySelector(sel);
export const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
export const f2 = v => (v == null || Number.isNaN(v) ? '–' : v.toFixed(2));
export const f0 = v => (v == null || Number.isNaN(v) ? '–' : v.toFixed(0));
export const pct = v => (v == null || Number.isNaN(v) ? '–' : (v * 100).toFixed(0) + '%');
export const BIAS_TXT = { bull: 'BULLISH', bear: 'BEARISH', neutral: 'NEUTRAL' };
export const BIAS_AR = { bull: 'صاعد', bear: 'هابط', neutral: 'محايد' };

export function biasChip(r) {
  if (!r?.ready) return '<span class="chip neutral">…</span>';
  const s = r.score > 0 ? '+' + r.score : r.score;
  return `<span class="chip ${r.bias}">${BIAS_TXT[r.bias]} ${s} · ${r.confidence}%</span>`;
}

export function fmtTime(ms) {
  const d = new Date(ms); const p = n => String(n).padStart(2, '0');
  return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

export function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 90) return `${Math.round(s)}s`;
  if (s < 5400) return `${Math.round(s / 60)}m`;
  if (s < 172800) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

export function bar(v, w = 100) {
  // v in -1..1 → centered bar
  const pctw = Math.min(50, Math.abs(v) * 50);
  const cls = v >= 0 ? 'pos' : 'neg';
  const left = v >= 0 ? 50 : 50 - pctw;
  return `<span class="mbar" style="width:${w}px"><i class="${cls}" style="left:${left}%;width:${pctw}%"></i><u></u></span>`;
}

// Summaries mix Arabic and English terms; one line per fact keeps bidi ordering readable.
export const lines = text => String(text).split(' | ').map(l => `<div class="ln" dir="auto">${l}</div>`).join('');
