// node scalp/backtest.mjs  — اختبار على بيانات data/ (Binance)
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { backtest, stats } from './strategy.js';

const SPREAD = { PAXGUSDT: 0.56, BTCUSDT: 15, EURUSDT: 0.00012 };
for (const tf of ['15m', '1h']) {
  const rows = gunzipSync(readFileSync(new URL(`../data/candles_${tf}_2026-12-12.csv.gz`, import.meta.url)))
    .toString().trim().split('\n').slice(1).map(r => r.split(','));
  for (const sym of Object.keys(SPREAD)) {
    const bars = rows.filter(r => r[0] === sym).map(r => ({ t: +r[2], o: +r[4], h: +r[5], l: +r[6], c: +r[7] }));
    for (const rr of [1, 1.5, 2]) {
      const f = s => `n=${s.n} win=${s.win.toFixed(1)}% avg=${s.avg.toFixed(3)}R`;
      const net = backtest(bars, { rr, spread: SPREAD[sym] }), gross = backtest(bars, { rr });
      const by = k => f(stats(net.filter(t => t.type === k)));
      console.log(sym, tf, 'rr', rr, '| net', f(stats(net)), '| no-spread', stats(gross).avg.toFixed(3),
        '| bounce', by('ارتداد'), '| break', by('كسر واتباع'));
    }
  }
}
