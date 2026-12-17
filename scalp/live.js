import { backtest, stats } from './strategy.js';

// نفس ترتيب app.js (الرقم s يفتح الشارت)
const SYMS = [
  { s: 0, name: 'ذهب PAXG', src: 'bn', sym: 'PAXGUSDT', d: 2, spread: 0.56 },
  { s: 5, name: 'BTC', src: 'bn', sym: 'BTCUSDT', d: 2, spread: 15 },
  { s: 1, name: 'ذهب XAU', src: 'td', sym: 'XAU/USD', d: 2, spread: 0.56 },
  { s: 2, name: 'USD/JPY', src: 'td', sym: 'USD/JPY', d: 3, spread: 0.015 },
  { s: 3, name: 'EUR/USD', src: 'td', sym: 'EUR/USD', d: 5, spread: 0.00012 },
  { s: 4, name: 'GBP/USD', src: 'td', sym: 'GBP/USD', d: 5, spread: 0.00015 },
];
const MIN = { '5m': 5, '15m': 15 };
const $ = id => document.getElementById(id);
const get = () => {
  try { return localStorage.getItem('scalp:key') || JSON.parse(localStorage.getItem('goldai:config'))?.tdApiKey || ''; } catch { return ''; }
};
const state = new Map(); // "name|tf" -> { x, tf, trades, at, err }

async function bn(sym, tf) {
  const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${tf}&limit=1000`);
  if (!r.ok) throw new Error('Binance HTTP ' + r.status);
  return (await r.json()).map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
}
async function td(sym) {
  const r = await fetch(`https://api.twelvedata.com/time_series?symbol=${sym}&interval=5min&outputsize=5000&timezone=UTC&order=ASC&apikey=${encodeURIComponent(get())}`);
  const j = await r.json();
  if (!Array.isArray(j.values)) throw new Error(j.message || 'خطأ في البيانات');
  return j.values.map(v => ({ t: Date.parse(v.datetime.replace(' ', 'T') + 'Z'), o: +v.open, h: +v.high, l: +v.low, c: +v.close }));
}
// M15 من M5 باش ما نزيدوش طلبات
function to15(bars) {
  const out = [];
  for (const b of bars) {
    const t = b.t - b.t % 900000, p = out.at(-1);
    if (p?.t === t) { p.h = Math.max(p.h, b.h); p.l = Math.min(p.l, b.l); p.c = b.c; }
    else out.push({ ...b, t });
  }
  return out;
}

function put(x, tf, bars) {
  const closed = bars.filter(b => b.t + MIN[tf] * 60000 <= Date.now()).length;
  const trades = backtest(bars, { closed, spread: x.spread, keepOpen: true });
  state.set(x.name + '|' + tf, { x, tf, trades, at: Date.now(), price: bars.at(-1).c, last: bars.at(-1).t });
}
const fail = (x, tf, e) => state.set(x.name + '|' + tf, { ...state.get(x.name + '|' + tf), x, tf, err: e.message });

async function refresh(src) {
  if (src === 'td' && !get()) return render();
  for (const x of SYMS.filter(s => s.src === src)) {
    if (src === 'bn') {
      for (const tf of ['5m', '15m']) try { put(x, tf, await bn(x.sym, tf)); } catch (e) { fail(x, tf, e); }
    } else {
      try { const b = await td(x.sym); put(x, '5m', b); put(x, '15m', to15(b)); }
      catch (e) { fail(x, '5m', e); fail(x, '15m', e); }
    }
    render();
  }
}

const time = t => new Date(t).toLocaleString('fr-DZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const side = t => `<b class="${t.d > 0 ? 'up' : 'dn'}">${t.d > 0 ? 'شراء' : 'بيع'}</b>`;
const num = v => `<span dir="ltr" class="${v > 0 ? 'up' : 'dn'}">${v > 0 ? '+' : ''}${v.toFixed(1)}R</span>`;
const M = tf => 'M' + MIN[tf];
const link = (x, tf) => `<a href="chart.html?s=${x.s}&tf=${tf}">${x.name}</a>`;

function render() {
  const all = [...state.values()], ok = all.filter(v => v.trades);
  const done = ok.flatMap(v => v.trades.filter(t => !t.open).map(t => ({ ...t, v })));
  const st = stats(done);
  $('total').className = 'box' + (st.total <= 0 ? ' warn' : '');
  $('total').innerHTML = st.n
    ? `نسبة النجاح الكلية: <b>${st.win.toFixed(0)}%</b> من ${st.n} صفقة · المجموع ${num(st.total)}` +
      (st.total <= 0 ? '<br>⚠️ على هاذي الشموع الاستراتيجية خاسرة.' : '')
    : 'ما كاش بيانات بعد.';

  // مفتوحة = بيانات حديثة برك (السوق المغلق ما يعطيش صفقة)
  const open = ok.filter(v => Date.now() - v.last < 40 * 60000 && !v.err)
    .flatMap(v => v.trades.filter(t => t.open).map(t => ({ ...t, v })));
  $('open').innerHTML = open.map(({ v, ...t }) => {
    const d = v.x.d;
    return `<div class="box">${side(t)} ${link(v.x, v.tf)} ${M(v.tf)} · ${t.type} على ${t.line} · ${time(t.t + MIN[v.tf] * 60000)}<br>دخول ${t.entry.toFixed(d)} · ستوب ${t.sl.toFixed(d)} · هدف ${t.tp.toFixed(d)}<br><span class="mu">السعر دروك ${v.price.toFixed(d)}</span></div>`;
  }).join('') || '<div class="box mu">ما كاش صفقة مفتوحة.</div>';

  $('rows').innerHTML = all.map(v => {
    const s = stats((v.trades || []).filter(t => !t.open));
    return `<tr><td>${link(v.x, v.tf)}</td><td>${M(v.tf)}</td>` + (v.trades
      ? `<td>${s.n}</td><td>${s.n ? s.win.toFixed(0) + '%' : '-'}</td><td>${num(s.total)}</td><td class="mu">${v.err ? '⚠️ ' : ''}${time(v.at)}</td></tr>`
      : `<td colspan="4" class="mu">${v.err || ''}</td></tr>`);
  }).join('') + (get() ? '' : '<tr><td colspan="6" class="mu">للفوركس وXAU دخل مفتاح Twelve Data تحت</td></tr>');

  $('hist').innerHTML = done.sort((a, b) => b.t - a.t).slice(0, 15).map(({ v, ...t }) =>
    `<tr><td dir="ltr">${time(t.t)}</td><td>${v.x.name} ${M(v.tf)}</td><td>${side(t)}</td><td>${num(t.r)}</td></tr>`).join('');
}

$('key').value = get();
$('save').onclick = () => { try { localStorage.setItem('scalp:key', $('key').value.trim()); } catch {} refresh('td'); };
refresh('bn').then(() => refresh('td'));
setInterval(() => document.hidden || refresh('bn'), 30000);
setInterval(() => document.hidden || refresh('td'), 600000);
