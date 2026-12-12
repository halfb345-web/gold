// AI MASTER ANALYSIS — combines every timeframe's independent result, compares them,
// and shows where they agree (confluence) and where they disagree (conflict).
import { el, f2, biasChip, BIAS_AR, bar, fmtTime, ago } from './util.js';
import { load, save } from '../core/storage.js';

const GROUPS = { HTF: ['1h', '4h'], MTF: ['15m', '30m'], LTF: ['1m', '5m'] };
const COMP_KEYS = ['structure', 'smc', 'ema', 'momentum', 'elliott', 'price_action'];

export function computeMaster(tfs, getResult, price) {
  const rs = tfs.map(tf => ({ tf, r: getResult(tf.id) })).filter(x => x.r?.ready);
  if (!rs.length) return null;
  const wsum = rs.reduce((a, x) => a + x.tf.weight, 0);
  const score = Math.round(rs.reduce((a, x) => a + x.r.score * x.tf.weight, 0) / wsum);
  const counts = { bull: 0, bear: 0, neutral: 0 };
  rs.forEach(x => counts[x.r.bias]++);
  const group = {};
  for (const [g, ids] of Object.entries(GROUPS)) {
    const list = rs.filter(x => ids.includes(x.tf.id));
    group[g] = list.length ? Math.round(list.reduce((a, x) => a + x.r.score * x.tf.weight, 0) / list.reduce((a, x) => a + x.tf.weight, 0)) : null;
  }
  const sign = v => (v == null ? 0 : v >= 12 ? 1 : v <= -12 ? -1 : 0);
  const bias = score >= 12 ? 'bull' : score <= -12 ? 'bear' : 'neutral';
  const dom = Math.max(counts.bull, counts.bear);
  const agreement = Math.round(dom / rs.length * 100);

  // Conflicts: opposite-signed timeframe pairs
  const conflicts = [];
  for (let a = 0; a < rs.length; a++) for (let b = a + 1; b < rs.length; b++) {
    if (rs[a].r.bias !== 'neutral' && rs[b].r.bias !== 'neutral' && rs[a].r.bias !== rs[b].r.bias) conflicts.push([rs[a], rs[b]]);
  }
  // Component disagreement
  const compView = COMP_KEYS.map(k => {
    const vals = rs.map(x => ({ id: x.tf.short, v: x.r.components[k] }));
    const pos = vals.filter(v => v.v > 0.1).length, neg = vals.filter(v => v.v < -0.1).length;
    const avg = vals.reduce((a, v) => a + v.v, 0) / vals.length;
    return { key: k, vals, avg, split: pos > 0 && neg > 0, agree: Math.max(pos, neg) / vals.length };
  });

  // Confluence zones across timeframes
  const atrRef = (rs.find(x => x.tf.id === '1h') || rs[rs.length - 1]).r.atr;
  const tol = atrRef * 0.35;
  const raw = [];
  for (const x of rs) {
    for (const z of x.r.orderBlocks) if (z.state !== 'invalid' && z.state !== 'broken' && z.endIdx == null) raw.push({ lo: z.bottom, hi: z.top, dir: z.dir, kind: z.kind, tf: x.tf });
    for (const g of x.r.fvgs) if (g.state !== 'filled') raw.push({ lo: g.bottom, hi: g.top, dir: g.dir, kind: 'FVG', tf: x.tf });
    for (const p of x.r.liquidity.pools) raw.push({ lo: p.level, hi: p.level, dir: p.type === 'EQH' ? 'bear' : 'bull', kind: p.type, tf: x.tf });
  }
  raw.sort((a, b) => (a.lo + a.hi) - (b.lo + b.hi));
  const clusters = [];
  for (const z of raw) {
    const c = clusters.at(-1);
    const maxW = atrRef * 2.5; // never let chained zones grow into one giant band
    if (c && z.lo <= c.hi + tol && Math.max(c.hi, z.hi) - Math.min(c.lo, z.lo) <= maxW) { c.hi = Math.max(c.hi, z.hi); c.lo = Math.min(c.lo, z.lo); c.items.push(z); }
    else clusters.push({ lo: z.lo, hi: z.hi, items: [z] });
  }
  const zones = clusters.map(c => {
    const tfSet = [...new Set(c.items.map(i => i.tf.short))];
    const weight = [...new Set(c.items.map(i => i.tf.id))].reduce((a, id) => a + tfs.find(t => t.id === id).weight, 0);
    const bull = c.items.filter(i => i.dir === 'bull').length, bear = c.items.length - bull;
    const mid = (c.lo + c.hi) / 2;
    return { lo: c.lo, hi: c.hi, mid, tfs: tfSet, nTf: tfSet.length, weight, kinds: [...new Set(c.items.map(i => i.kind))], dir: bull > bear ? 'bull' : bear > bull ? 'bear' : 'mixed', side: mid > price ? 'above' : 'below', dist: Math.abs(mid - price) };
  }).filter(z => z.nTf >= 2).sort((a, b) => b.weight - a.weight || a.dist - b.dist).slice(0, 8);

  // Consensus forecast
  const fc = rs.map(x => ({ tf: x.tf, f: x.r.forecast })).map(x => ({ ...x, up: x.f.direction === 'up' ? 1 : x.f.direction === 'down' ? -1 : 0 }));
  const fcScore = fc.reduce((a, x) => a + x.up * x.tf.weight, 0) / fc.reduce((a, x) => a + x.tf.weight, 0);

  // Narrative / stance
  const gs = { H: sign(group.HTF), M: sign(group.MTF), L: sign(group.LTF) };
  let stance, stanceKind;
  if (gs.H !== 0 && gs.H === gs.M && gs.M === gs.L) { stance = `توافق كامل ${gs.H > 0 ? 'صاعد' : 'هابط'} عبر الفريمات الكبيرة والمتوسطة والصغيرة — أقوى سيناريو للاستمرار؛ ابحث عن دخول عند أقرب منطقة OB/FVG لصالح الاتجاه.`; stanceKind = 'strong'; }
  else if (gs.H !== 0 && gs.H === gs.M && gs.L === -gs.H) { stance = `الفريمات الكبيرة والمتوسطة ${gs.H > 0 ? 'صاعدة' : 'هابطة'} بينما الصغيرة عكسها — غالباً تصحيح؛ انتظر عودة الفريم الصغير لاتجاه الكبير (CHOCH على 5M/1M) قبل الدخول.`; stanceKind = 'pullback'; }
  else if (gs.H !== 0 && gs.H === -gs.L && gs.M === 0) { stance = 'تعارض بين الفريم الكبير والصغير بدون تأكيد متوسط — تجنب المخاطرة العالية.'; stanceKind = 'conflict'; }
  else if (gs.H === 0 && gs.M === 0 && gs.L === 0) { stance = 'السوق محايد على كل الفريمات — لا أفضلية واضحة؛ انتظر كسر هيكل.'; stanceKind = 'flat'; }
  else if (gs.H !== 0 && gs.M === -gs.H) { stance = `الفريم الكبير ${gs.H > 0 ? 'صاعد' : 'هابط'} لكن المتوسط عكسه — مرحلة انتقالية، الأولوية لاتجاه الفريم الكبير مع حجم صفقة أقل.`; stanceKind = 'transition'; }
  else { stance = 'إشارات متفاوتة — الأفضل انتظار توافق أوضح بين فريمين على الأقل قبل الدخول.'; stanceKind = 'mixed'; }

  return { rs, score, bias, counts, agreement, group, conflicts, compView, zones, fc, fcScore, stance, stanceKind, price, confidence: Math.round(Math.min(95, Math.abs(score) * 0.6 + agreement * 0.35)) };
}

export class MasterPage {
  constructor({ tfs, hub, getResult, onOpen }) {
    this.tfs = tfs; this.hub = hub; this.getResult = getResult; this.onOpen = onOpen;
    this.root = el('section', 'page masterpage');
    this.root.dataset.page = 'master';
    this.log = load('master:log', []);
    this._lastSig = this.log[0]?.sig;
    this.root.innerHTML = `<div class="tf-head"><div class="tf-title">AI MASTER ANALYSIS <b>XAUUSD</b></div><div class="spacer"></div><div data-k="chip"></div></div><div data-k="body" class="master-body"></div>`;
    this.body = this.root.querySelector('[data-k="body"]');
    this.chipEl = this.root.querySelector('[data-k="chip"]');
    this._key = '';
  }

  refresh() {
    const price = this.hub.lastPrice ?? this.hub.bars('1m').at(-1)?.c;
    const m = computeMaster(this.tfs, id => this.getResult(id), price);
    this.m = m;
    if (!m) { this.body.innerHTML = '<div class="empty">Waiting for timeframe analyses…</div>'; return; }
    this.chipEl.innerHTML = `<span class="chip ${m.bias}">${m.bias.toUpperCase()} ${m.score > 0 ? '+' : ''}${m.score} · ${m.confidence}%</span>`;
    const sig = `${m.bias}|${m.stanceKind}|${m.rs.map(x => x.r.bias[0]).join('')}`;
    if (sig !== this._lastSig) {
      this._lastSig = sig;
      this.log.unshift({ at: Date.now(), sig, bias: m.bias, score: m.score, price: m.price, stance: m.stance, biases: m.rs.map(x => `${x.tf.short}:${x.r.bias[0].toUpperCase()}`).join(' ') });
      this.log.length = Math.min(this.log.length, 60);
      save('master:log', this.log);
    }
    const key = `${m.score}|${sig}|${m.rs.map(x => x.r.t).join(',')}|${Math.round(m.price)}`;
    if (key === this._key) return;
    this._key = key;
    this.body.innerHTML = this._render(m);
    this.body.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => this.onOpen(b.dataset.open); });
  }

  _render(m) {
    const gauge = this._gauge(m.score);
    const grp = Object.entries(m.group).map(([g, v]) => `<div class="grp"><span>${g}</span><b class="${v == null ? '' : v >= 12 ? 'bull' : v <= -12 ? 'bear' : 'neutral'}">${v == null ? '–' : (v > 0 ? '+' : '') + v}</b><small>${GROUPS[g].map(i => i.toUpperCase()).join(' · ')}</small></div>`).join('');
    const tfRows = m.rs.map(x => {
      const r = x.r;
      return `<tr data-open="${x.tf.id}" class="clickrow"><td><b>${x.tf.short}</b></td><td>${biasChip(r)}</td><td>${r.structure.trend}</td><td>${r.structure.lastEvent ? `${r.structure.lastEvent.type}${r.structure.lastEvent.dir === 'bull' ? '▲' : '▼'}` : '–'}</td><td dir="auto">${r.elliott.currentWave || '–'}</td><td>${r.indicators.rsi.toFixed(0)}</td><td class="${r.forecast.direction === 'up' ? 'bull' : r.forecast.direction === 'down' ? 'bear' : ''}">${r.forecast.direction === 'up' ? '▲' : r.forecast.direction === 'down' ? '▼' : '■'} ${f2(r.forecast.candles.at(-1).c)}</td></tr>`;
    }).join('');
    const matrix = `<table class="tbl matrix"><tr><th></th>${m.rs.map(x => `<th>${x.tf.short}</th>`).join('')}<th>Agree</th></tr>${m.compView.map(c => `<tr><td>${c.key.replace('_', ' ')}</td>${c.vals.map(v => `<td class="hm" style="background:${heat(v.v)}">${(v.v * 100).toFixed(0)}</td>`).join('')}<td>${c.split ? '<span class="chip bear">split</span>' : `<span class="chip ${c.avg >= 0 ? 'bull' : 'bear'}">${(c.agree * 100).toFixed(0)}%</span>`}</td></tr>`).join('')}</table>`;
    const zones = m.zones.length ? `<table class="tbl"><tr><th>Zone</th><th>vs price</th><th>Dir</th><th>Timeframes</th><th>Types</th><th>Weight</th></tr>${m.zones.map(z => `<tr class="${z.dir}"><td>${f2(z.lo)}${z.hi - z.lo > 0.01 ? ' – ' + f2(z.hi) : ''}</td><td>${z.side === 'above' ? '▲' : '▼'} ${f2(z.dist)}</td><td>${z.dir === 'bull' ? 'دعم' : z.dir === 'bear' ? 'مقاومة' : 'مختلط'}</td><td>${z.tfs.join(' · ')}</td><td>${z.kinds.join(' ')}</td><td>${z.weight.toFixed(1)}</td></tr>`).join('')}</table>` : '<div class="muted">لا مناطق تتقاطع بين فريمين أو أكثر حالياً</div>';
    const conf = m.conflicts.length ? `<ul class="conf">${m.conflicts.slice(0, 8).map(([a, b]) => `<li><span class="chip ${a.r.bias}">${a.tf.short} ${BIAS_AR[a.r.bias]}</span> ⟷ <span class="chip ${b.r.bias}">${b.tf.short} ${BIAS_AR[b.r.bias]}</span></li>`).join('')}</ul>` : '<div class="muted">لا تعارض مباشر بين الفريمات ✔</div>';
    const fcRow = m.fc.map(x => `<span class="pill ${x.up > 0 ? 'bull' : x.up < 0 ? 'bear' : ''}">${x.tf.short} ${x.up > 0 ? '▲' : x.up < 0 ? '▼' : '■'}</span>`).join('');
    const ladder = this._ladder(m);
    const log = this.log.slice(0, 12).map(l => `<li class="${l.bias}"><b>${fmtTime(l.at)}</b> <span class="chip ${l.bias}">${l.bias.toUpperCase()} ${l.score > 0 ? '+' : ''}${l.score}</span> <small>@${f2(l.price)} · ${l.biases}</small><p dir="auto">${l.stance}</p></li>`).join('');
    return `
      <div class="grid2">
        <div class="card hero ${m.bias}">
          <h4>Master Verdict</h4>
          ${gauge}
          <div class="hero-line"><span class="chip ${m.bias}">${m.bias.toUpperCase()}</span> <span>Agreement ${m.agreement}% · ${m.counts.bull}▲ ${m.counts.bear}▼ ${m.counts.neutral}■</span></div>
          <p class="stance ${m.stanceKind}" dir="auto">${m.stance}</p>
          <div class="grps">${grp}</div>
        </div>
        <div class="card"><h4>Timeframe comparison <small>(click row to open)</small></h4>
          <div class="scroll"><table class="tbl"><tr><th>TF</th><th>Bias</th><th>Structure</th><th>Last</th><th>Elliott</th><th>RSI</th><th>Forecast</th></tr>${tfRows}</table></div>
          <div class="pools">Forecast consensus: ${fcRow} <b>${m.fcScore > 0.15 ? 'UP' : m.fcScore < -0.15 ? 'DOWN' : 'MIXED'}</b></div>
        </div>
        <div class="card"><h4>Agreement matrix <small>(components × timeframes)</small></h4><div class="scroll">${matrix}</div></div>
        <div class="card"><h4>Disagreements</h4>${conf}</div>
        <div class="card"><h4>Confluence zones <small>(≥2 timeframes)</small></h4><div class="scroll">${zones}</div></div>
        <div class="card"><h4>Price ladder</h4>${ladder}</div>
        <div class="card" style="grid-column:1/-1"><h4>Master log <small>${this.log.length}</small></h4><ul class="log">${log || '<li class="muted">–</li>'}</ul></div>
      </div>`;
  }

  _gauge(score) {
    const a = (score / 100) * 90; // -90..90 degrees
    const rad = (a - 90) * Math.PI / 180;
    const x = 100 + 70 * Math.cos(rad), y = 100 + 70 * Math.sin(rad);
    return `<svg viewBox="0 0 200 120" class="gauge"><path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="#1e293b" stroke-width="14" stroke-linecap="round"/>
      <path d="M20 100 A80 80 0 0 1 60 31" fill="none" stroke="#ef4444" stroke-width="14" stroke-linecap="round" opacity=".8"/>
      <path d="M140 31 A80 80 0 0 1 180 100" fill="none" stroke="#22c55e" stroke-width="14" stroke-linecap="round" opacity=".8"/>
      <line x1="100" y1="100" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="3" stroke-linecap="round"/><circle cx="100" cy="100" r="6" fill="#e2e8f0"/>
      <text x="100" y="118" text-anchor="middle" fill="#e2e8f0" font-size="16" font-weight="700">${score > 0 ? '+' : ''}${score}</text></svg>`;
  }

  _ladder(m) {
    const zs = m.zones; const p = m.price;
    if (!zs.length) return '<div class="muted">–</div>';
    let lo = Math.min(p, ...zs.map(z => z.lo)), hi = Math.max(p, ...zs.map(z => z.hi));
    const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
    const H = 230, y = v => (hi - v) / (hi - lo) * H;
    const rects = zs.map((z, i) => {
      const col = z.dir === 'bull' ? '#22c55e' : z.dir === 'bear' ? '#ef4444' : '#eab308';
      const top = y(z.hi), h = Math.max(3, y(z.lo) - y(z.hi));
      const x = 54 + (i % 4) * 62;
      return `<rect x="${x}" y="${top.toFixed(1)}" width="56" height="${h.toFixed(1)}" fill="${col}" opacity="${0.25 + Math.min(0.5, z.weight / 20)}" stroke="${col}"/><text x="${x + 28}" y="${(top + h / 2 + 3).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="9">${z.tfs.join(' ')}</text>`;
    }).join('');
    return `<svg viewBox="0 0 320 ${H}" class="ladder"><line x1="50" y1="0" x2="50" y2="${H}" stroke="#334155"/>${rects}<line x1="0" y1="${y(p).toFixed(1)}" x2="320" y2="${y(p).toFixed(1)}" stroke="#60a5fa" stroke-dasharray="4 3"/><text x="2" y="${(y(p) - 3).toFixed(1)}" fill="#60a5fa" font-size="10">${p.toFixed(2)}</text>
      <text x="2" y="10" fill="#7e8aa3" font-size="9">${hi.toFixed(0)}</text><text x="2" y="${H - 2}" fill="#7e8aa3" font-size="9">${lo.toFixed(0)}</text></svg>`;
  }
}

function heat(v) {
  const a = Math.min(0.75, Math.abs(v) * 0.9);
  return v >= 0 ? `rgba(34,197,94,${a})` : `rgba(239,68,68,${a})`;
}
