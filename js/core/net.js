// Shared network helpers: every request has a timeout (so a blocked host can never hang the
// page forever), Binance has host fallbacks, Twelve Data errors are explained, and Yahoo
// Finance (no key) is available as a fallback through public CORS proxies.

export async function fetchJson(url, { timeout = 10000 } = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeout);
  try {
    const r = await fetch(url, { signal: c.signal });
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch { /* not JSON */ }
    if (j == null) throw new Error(r.ok ? 'رد غير صالح' : 'HTTP ' + r.status);
    return j; // callers check the shape (APIs send JSON errors with 4xx/200)
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('انتهت المهلة (الشبكة بطيئة أو الموقع محجوب)');
    if (e instanceof TypeError) throw new Error('تعذر الاتصال (محجوب أو لا إنترنت)');
    throw e;
  } finally { clearTimeout(t); }
}

// ---------- Binance (no key) ----------
const BN_HOSTS = ['https://data-api.binance.vision', 'https://api.binance.com', 'https://api1.binance.com'];
let bnIdx = 0, bnDownUntil = 0, bnDownMsg = '';

export async function binanceKlines(sym, interval, limit = 1000) {
  if (Date.now() < bnDownUntil) throw new Error(bnDownMsg); // all hosts failed a moment ago: fail fast
  let err;
  for (let k = 0; k < BN_HOSTS.length; k++) {
    const i = (bnIdx + k) % BN_HOSTS.length;
    try {
      const j = await fetchJson(`${BN_HOSTS[i]}/api/v3/klines?symbol=${sym}&interval=${interval}&limit=${limit}`, { timeout: 8000 });
      if (!Array.isArray(j)) throw new Error(j?.msg || 'Binance: رد غير متوقع');
      bnIdx = i;
      return j.map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
    } catch (e) { err = e; }
  }
  bnDownMsg = 'Binance: ' + (err?.message || 'فشل');
  bnDownUntil = Date.now() + 45000;
  throw new Error(bnDownMsg);
}

// ---------- Twelve Data (key) ----------
function tdMessage(j) {
  const m = j?.message || 'خطأ في البيانات';
  if (j?.code === 401 || /api ?key/i.test(m)) return 'مفتاح Twelve Data غلط أو ناقص';
  if (j?.code === 429 || /credits|limit/i.test(m)) return 'تعدّيت حد Twelve Data (8 في الدقيقة / 800 في اليوم)';
  return m;
}
const parseTime = s => Date.parse(s.length <= 10 ? `${s}T00:00:00Z` : `${s.replace(' ', 'T')}Z`);

export async function twelveSeries(symbol, interval, size, key) {
  if (!key) throw new Error('ما كاش مفتاح Twelve Data');
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(symbol)}&interval=${interval}` +
    `&outputsize=${size}&timezone=UTC&order=ASC&apikey=${encodeURIComponent(key)}`;
  const j = await fetchJson(url, { timeout: 15000 });
  if (!Array.isArray(j.values)) throw new Error(tdMessage(j));
  const bars = j.values.map(v => ({ t: parseTime(v.datetime), o: +v.open, h: +v.high, l: +v.low, c: +v.close, v: +(v.volume || 0) }));
  bars.sort((a, b) => a.t - b.t);
  return bars;
}

// ---------- Yahoo Finance (no key; forex/gold fallback) ----------
const YH = 'https://query1.finance.yahoo.com';
const PROXIES = [
  u => 'https://corsproxy.io/?url=' + encodeURIComponent(u),
  u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  u => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u),
];
let pxIdx = 0;

export async function yahooBars(ys, interval = '5m', range = '5d') {
  const path = `/v8/finance/chart/${encodeURIComponent(ys)}?interval=${interval}&range=${range}`;
  let err;
  for (let k = 0; k < PROXIES.length; k++) {
    const i = (pxIdx + k) % PROXIES.length;
    try {
      const j = await fetchJson(PROXIES[i](YH + path), { timeout: 8000 });
      const r = j?.chart?.result?.[0];
      if (!r) throw new Error('رد Yahoo فارغ');
      const q = r.indicators?.quote?.[0] || {}, ts = r.timestamp || [], out = [];
      for (let n = 0; n < ts.length; n++) {
        if (q.open?.[n] == null || q.high?.[n] == null || q.low?.[n] == null || q.close?.[n] == null) continue;
        out.push({ t: ts[n] * 1000, o: q.open[n], h: q.high[n], l: q.low[n], c: q.close[n], v: q.volume?.[n] || 0 });
      }
      if (out.length < 20) throw new Error('بيانات Yahoo قليلة');
      pxIdx = i;
      return out;
    } catch (e) { err = e; }
  }
  throw err || new Error('Yahoo');
}
