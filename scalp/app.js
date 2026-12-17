import { LINES, ema, signals, backtest, stats } from './strategy.js';

// [الاسم، المصدر، الرمز، الخانات، السبريد التقريبي]
const SYMS = [
  ['الذهب PAXG (بلا مفتاح)', 'bn', 'PAXGUSDT', 2, 0.56],
  ['الذهب XAU/USD', 'td', 'XAU/USD', 2, 0.56],
  ['USD/JPY', 'td', 'USD/JPY', 3, 0.015],
  ['EUR/USD', 'td', 'EUR/USD', 5, 0.00012],
  ['GBP/USD', 'td', 'GBP/USD', 5, 0.00015],
  ['البيتكوين', 'bn', 'BTCUSDT', 2, 15],
];
const MIN = { '5m': 5, '15m': 15, '1h': 60 };
const $ = id => document.getElementById(id);
const get = k => { try { return localStorage.getItem('scalp:' + k) || ''; } catch { return ''; } };
const set = (k, v) => { try { localStorage.setItem('scalp:' + k, v); } catch {} };

SYMS.forEach((s, i) => $('sym').add(new Option(s[0], i)));
let oldKey = '';
try { oldKey = JSON.parse(localStorage.getItem('goldai:config'))?.tdApiKey || ''; } catch {}
$('key').value = get('key') || oldKey;
let data = null, seq = 0;

async function fetchBars([, src, sym], tf) {
  if (src === 'bn') {
    const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${tf}&limit=1000`);
    if (!r.ok) throw new Error('Binance HTTP ' + r.status);
    return (await r.json()).map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
  }
  const key = $('key').value.trim();
  if (!key) throw new Error('دخل مفتاح Twelve Data، ولا اختار الذهب PAXG');
  const int = tf === '1h' ? '1h' : tf.replace('m', 'min');
  const r = await fetch(`https://api.twelvedata.com/time_series?symbol=${sym}&interval=${int}&outputsize=5000&timezone=UTC&order=ASC&apikey=${encodeURIComponent(key)}`);
  const j = await r.json();
  if (!Array.isArray(j.values)) throw new Error(j.message || 'خطأ في البيانات');
  return j.values.map(v => ({ t: Date.parse(v.datetime.replace(' ', 'T') + 'Z'), o: +v.open, h: +v.high, l: +v.low, c: +v.close }));
}

async function load() {
  const my = ++seq, s = SYMS[$('sym').value], tf = $('tf').value;
  set('key', $('key').value.trim());
  try {
    const bars = await fetchBars(s, tf);
    if (my !== seq) return;
    data = { s, tf, bars };
    render();
  } catch (e) {
    if (my !== seq) return;
    data = null; view = null; $('det').hidden = true;
    $('sig').textContent = e.message;
    $('bt').textContent = ''; $('hist').textContent = '';
    $('cv').getContext('2d').clearRect(0, 0, $('cv').width, $('cv').height);
  }
}

function render() {
  if (!data) return;
  const { s, tf, bars } = data, d = s[3], rr = +$('rr').value, ms = MIN[tf] * 60000;
  const closed = bars.filter(b => b.t + ms <= Date.now());   // الشمعة المفتوحة ما تعطيش إشارة
  const sigs = signals(closed, { rr, level: +$('level').value });
  const last = sigs.at(-1);
  const fresh = last && last.i >= closed.length - 2 && Date.now() - closed.at(-1).t < 3 * ms;
  const side = x => `<b class="${x.d > 0 ? 'up' : 'dn'}">${x.d > 0 ? 'شراء' : 'بيع'}</b>`;
  const time = t => new Date(t).toLocaleString('fr-DZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  $('sig').innerHTML = fresh
    ? `${side(last)} · ${last.type} على ${last.line} · ${time(last.t)}<br>دخول ${last.entry.toFixed(d)} · ستوب ${last.sl.toFixed(d)} · هدف ${last.tp.toFixed(d)}`
    : `ما كاش صفقة دروك. السعر ${bars.at(-1).c.toFixed(d)}`;

  const tr = backtest(closed, { rr, spread: +$('spread').value, level: +$('level').value }), st = stats(tr);
  $('bt').innerHTML = st.n
    ? `اختبار على ${closed.length} شمعة: ${st.n} صفقة · ربح ${st.win.toFixed(0)}% · المجموع <b dir="ltr">${st.total.toFixed(1)}R</b>` +
      (st.avg <= 0 ? '<br>⚠️ الاستراتيجية خاسرة هنا. ما تتبعهاش بدراهم حقيقية.' : '<br>موجبة على هاذي العينة، وهذا ما يضمنش المستقبل.')
    : 'ما كاش صفقات كافية للاختبار.';
  $('hist').innerHTML = tr.map((t, n) => [t, n + 1]).slice(-20).reverse().map(([t, n]) =>
    `<tr data-n="${n}"><td>${n}</td><td dir="ltr">${time(t.t + ms)}</td><td>${side(t)}</td><td>${t.entry.toFixed(d)}</td><td>${t.exit.toFixed(d)}<br><small>${t.why}</small></td><td dir="ltr" class="${t.r > 0 ? 'up' : 'dn'}">${t.r.toFixed(2)}R</td></tr>`).join('');

  // الصفقة المفتوحة تترسم مع المغلقة
  const all = backtest(bars, { rr, spread: +$('spread').value, closed: closed.length, keepOpen: true,
    level: +$('level').value });
  view = { bars, trades: all, d, ms, side, time, rr };
  detail();
  draw();
}

let view = null, sel = 0, N = 60, off = 0, hits = [];   // off = شموع للوراء

function detail() {
  const t = view?.trades[sel - 1], el = $('det');
  el.hidden = !t;
  if (!t) return;
  const { d, ms, side, time, bars } = view;
  el.innerHTML = `<b>صفقة #${sel}</b> · ${side(t)} · ${t.type} على ${t.line}<br>` +
    `الدخول: ${t.entry.toFixed(d)} (${time(t.t + ms)})<br>ستوب: ${t.sl.toFixed(d)} · هدف: ${t.tp.toFixed(d)} (${t.rr}R)<br>` +
    (t.open ? `مفتوحة · السعر ${bars.at(-1).c.toFixed(d)}`
      : `الخروج: ${t.exit.toFixed(d)} (${t.why})<br>النتيجة بعد السبريد: <b dir="ltr" class="${t.r > 0 ? 'up' : 'dn'}">${t.r.toFixed(2)}R</b>`);
}

function select(n, center) {
  sel = n;
  const t = view.trades[n - 1];
  if (center && t) off = Math.max(0, view.bars.length - 1 - (t.i + Math.round(N / 2)));
  detail(); draw();
}

function draw() {
  if (!view) return;
  const { bars, trades, d: dec, time } = view;
  const cv = $('cv'), W = cv.clientWidth, H = cv.clientHeight, dpr = devicePixelRatio || 1;
  if (!W) return;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  off = Math.max(0, Math.min(off, bars.length - N));
  const end = bars.length - off, from = Math.max(0, end - N), shown = bars.slice(from, end);
  const inView = trades.map((t, k) => ({ ...t, n: k + 1, a: t.i + 1, b: t.open ? bars.length - 1 : t.xi }))
    .filter(t => t.b >= from && t.a < end);
  let lo = Math.min(...shown.map(b => b.l), ...inView.map(t => Math.min(t.sl, t.tp)));
  let hi = Math.max(...shown.map(b => b.h), ...inView.map(t => Math.max(t.sl, t.tp)));
  const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
  const R = 58, B = 16, w = (W - R) / N;
  const x = i => (i - from + 0.5) * w, y = p => (H - B) - (p - lo) / (hi - lo) * (H - B);
  const seg = (x1, y1, x2, y2, color, dash = [], width = 1) => {
    g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash);
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    g.setLineDash([]); g.lineWidth = 1;
  };
  g.font = '10px sans-serif';
  for (let k = 0; k <= 5; k++) {
    const p = lo + (hi - lo) * k / 5;
    seg(0, y(p), W - R, y(p), '#1d2533');
    g.fillStyle = '#8693a8'; g.fillText(p.toFixed(dec), W - R + 3, y(p) + 3);
  }
  for (let i = from + 5; i < end - 8; i += Math.ceil(N / 4)) { g.fillStyle = '#8693a8'; g.fillText(time(bars[i].t), x(i), H - 4); }

  g.save(); g.beginPath(); g.rect(0, 0, W - R, H - B); g.clip();
  shown.forEach((b, k) => {
    const i = from + k, c = b.c >= b.o ? '#22d39a' : '#ff5d5d';
    seg(x(i), y(b.h), x(i), y(b.l), c);
    g.fillStyle = c;
    g.fillRect(x(i) - w * 0.35, y(Math.max(b.o, b.c)), w * 0.7, Math.max(1, Math.abs(y(b.o) - y(b.c))));
  });
  for (const l of LINES) {
    const v = ema(bars, l.n);
    g.strokeStyle = l.color; g.beginPath();
    for (let i = from; i < end; i++) i === from ? g.moveTo(x(i), y(v[i])) : g.lineTo(x(i), y(v[i]));
    g.stroke();
  }
  const level = +$('level').value;
  if (level > lo && level < hi) seg(0, y(level), W - R, y(level), '#ff3030', [], 1.5);

  hits = [];
  for (const t of inView) {
    const on = t.n === sel, x1 = x(Math.min(t.a, bars.length - 1)), x2 = x(t.b) + w / 2;
    const xp = t.open ? bars.at(-1).c : t.exit, col = t.open ? '#e8edf5' : t.r > 0 ? '#22d39a' : '#ff5d5d';
    g.globalAlpha = !sel || on ? 1 : 0.3;
    seg(x1, y(t.sl), x2, y(t.sl), '#ff5d5d', [3, 3], on ? 2 : 1);
    seg(x1, y(t.tp), x2, y(t.tp), '#22d39a', [3, 3], on ? 2 : 1);
    seg(x1, y(t.entry), x(t.b), y(xp), col, [], on ? 3 : 1.5);
    g.fillStyle = t.d > 0 ? '#22d39a' : '#ff5d5d'; g.strokeStyle = '#fff';
    g.beginPath();
    g.moveTo(x1, y(t.entry) - t.d * 6); g.lineTo(x1 - 6, y(t.entry) + t.d * 6); g.lineTo(x1 + 6, y(t.entry) + t.d * 6);
    g.closePath(); g.fill(); g.stroke();
    if (!t.open) {
      seg(x(t.b) - 4, y(xp) - 4, x(t.b) + 4, y(xp) + 4, '#fff', [], 2);
      seg(x(t.b) - 4, y(xp) + 4, x(t.b) + 4, y(xp) - 4, '#fff', [], 2);
    }
    g.fillStyle = '#e8edf5'; g.fillText('#' + t.n, x1 - 6, y(t.entry) + (t.d > 0 ? 18 : -10));
    hits.push({ n: t.n, x1, x2: x(t.b), y1: y(t.entry), y2: y(xp) });
    g.globalAlpha = 1;
  }
  g.restore();
  g.fillStyle = '#e8edf5';
  if (!off) g.fillText('● ' + bars.at(-1).c.toFixed(dec), W - R + 1, y(bars.at(-1).c) + 3);
}

$('cv').onclick = e => {
  const near = hits.map(h => ({ n: h.n, k: Math.min(Math.hypot(e.offsetX - h.x1, e.offsetY - h.y1), Math.hypot(e.offsetX - h.x2, e.offsetY - h.y2)) }))
    .sort((a, b) => a.k - b.k)[0];
  select(near && near.k < 30 ? near.n : 0);
};
$('hist').onclick = e => {
  const row = e.target.closest('tr[data-n]');
  if (row) { select(+row.dataset.n, true); $('cv').scrollIntoView(); }
};
$('older').onclick = () => { off += Math.round(N / 2); draw(); };
$('newer').onclick = () => { off -= Math.round(N / 2); draw(); };
$('zin').onclick = () => { N = Math.max(30, N - 20); draw(); };
$('zout').onclick = () => { N = Math.min(200, N + 20); draw(); };
$('now').onclick = () => { off = 0; sel = 0; detail(); draw(); };

function pick() { $('spread').value = SYMS[$('sym').value][4]; $('level').value = get('level:' + $('sym').value); }
$('sym').onchange = () => { const q = new URLSearchParams(location.search);
if (SYMS[q.get('s')]) $('sym').value = q.get('s');
if (MIN[q.get('tf')]) $('tf').value = q.get('tf');
pick(); load(); };
$('tf').onchange = () => { sel = off = 0; load(); };
$('go').onclick = load;
$('rr').onchange = $('spread').onchange = () => { sel = 0; render(); };
$('level').onchange = () => { set('level:' + $('sym').value, $('level').value); render(); };
addEventListener('resize', render);
const q = new URLSearchParams(location.search);
if (SYMS[q.get('s')]) $('sym').value = q.get('s');
if (MIN[q.get('tf')]) $('tf').value = q.get('tf');
pick(); load();
setInterval(() => document.hidden || load(), 120000); // دقيقتين: ما نفوتوش 800 طلب في اليوم
