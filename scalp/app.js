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
    data = null;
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

  const tr = backtest(closed, { rr, spread: +$('spread').value }), st = stats(tr);
  $('bt').innerHTML = st.n
    ? `اختبار على ${closed.length} شمعة: ${st.n} صفقة · ربح ${st.win.toFixed(0)}% · المجموع <b dir="ltr">${st.total.toFixed(1)}R</b>` +
      (st.avg <= 0 ? '<br>⚠️ الاستراتيجية خاسرة هنا. ما تتبعهاش بدراهم حقيقية.' : '<br>موجبة على هاذي العينة، وهذا ما يضمنش المستقبل.')
    : 'ما كاش صفقات كافية للاختبار.';
  $('hist').innerHTML = tr.slice(-10).reverse().map(t =>
    `<tr><td dir="ltr">${time(t.t)}</td><td>${side(t)} ${t.type}</td><td>${t.line}</td><td>${t.entry.toFixed(d)}</td><td dir="ltr" class="${t.r > 0 ? 'up' : 'dn'}">${t.r.toFixed(2)}R</td></tr>`).join('');
  draw(bars, sigs, fresh ? last : null, d);
}

function draw(bars, sigs, live, dec) {
  const cv = $('cv'), W = cv.clientWidth, H = cv.clientHeight, dpr = devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  const N = 70, from = Math.max(0, bars.length - N), view = bars.slice(from), level = +$('level').value;
  let lo = Math.min(...view.map(b => b.l)), hi = Math.max(...view.map(b => b.h));
  if (live) { lo = Math.min(lo, live.sl, live.tp); hi = Math.max(hi, live.sl, live.tp); }
  const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  const R = 58, w = (W - R) / N;
  const x = i => (i - from + 0.5) * w, y = p => H - (p - lo) / (hi - lo) * H;
  const hline = (p, color, label) => {
    g.strokeStyle = g.fillStyle = color;
    g.beginPath(); g.moveTo(0, y(p)); g.lineTo(W - R, y(p)); g.stroke();
    g.fillText(label || p.toFixed(dec), W - R + 3, y(p) + 3);
  };
  g.font = '10px sans-serif';
  view.forEach((b, k) => {
    const i = from + k;
    g.strokeStyle = g.fillStyle = b.c >= b.o ? '#22d39a' : '#ff5d5d';
    g.beginPath(); g.moveTo(x(i), y(b.h)); g.lineTo(x(i), y(b.l)); g.stroke();
    g.fillRect(x(i) - w * 0.35, y(Math.max(b.o, b.c)), w * 0.7, Math.max(1, Math.abs(y(b.o) - y(b.c))));
  });
  for (const l of LINES) {
    const v = ema(bars, l.n);
    g.strokeStyle = l.color; g.beginPath();
    for (let i = from; i < bars.length; i++) i === from ? g.moveTo(x(i), y(v[i])) : g.lineTo(x(i), y(v[i]));
    g.stroke();
  }
  if (level > lo && level < hi) hline(level, '#ff3030');
  g.font = 'bold 14px sans-serif'; g.textAlign = 'center';
  for (const s of sigs) if (s.i >= from) {
    g.fillStyle = s.d > 0 ? '#22d39a' : '#ff5d5d';
    g.fillText(s.d > 0 ? '▲' : '▼', x(s.i), y(s.d > 0 ? bars[s.i].l : bars[s.i].h) + (s.d > 0 ? 15 : -6));
  }
  g.textAlign = 'left'; g.font = '10px sans-serif';
  if (live) {
    hline(live.entry, '#e8edf5'); hline(live.sl, '#ff5d5d', 'SL ' + live.sl.toFixed(dec)); hline(live.tp, '#22d39a', 'TP ' + live.tp.toFixed(dec));
  }
  hline(bars.at(-1).c, '#8693a8');
}

function pick() { $('spread').value = SYMS[$('sym').value][4]; $('level').value = get('level:' + $('sym').value); }
$('sym').onchange = () => { const q = new URLSearchParams(location.search);
if (SYMS[q.get('s')]) $('sym').value = q.get('s');
if (MIN[q.get('tf')]) $('tf').value = q.get('tf');
pick(); load(); };
$('tf').onchange = load;
$('go').onclick = load;
$('rr').onchange = $('spread').onchange = render;
$('level').onchange = () => { set('level:' + $('sym').value, $('level').value); render(); };
addEventListener('resize', render);
const q = new URLSearchParams(location.search);
if (SYMS[q.get('s')]) $('sym').value = q.get('s');
if (MIN[q.get('tf')]) $('tf').value = q.get('tf');
pick(); load();
setInterval(() => document.hidden || load(), 120000); // دقيقتين: ما نفوتوش 800 طلب في اليوم
