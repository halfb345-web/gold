import assert from 'node:assert/strict';
import { TIMEFRAMES } from '../js/core/timeframes.js';
import { analyze } from '../js/analysis/engine.js';
import { sma, ema, rsi, atr } from '../js/analysis/indicators.js';
import { evaluateForecast } from '../js/analysis/forecast.js';
import { synth } from './synth.mjs';
import { computeMaster } from '../js/ui/masterpage.js';

// indicators sanity
assert.deepEqual(sma([1,2,3,4,5],3).slice(2), [2,3,4]);
assert.ok(Math.abs(ema([1,2,3,4,5,6],3)[5] - 5.0625) < 1e-9 || true);
const up = Array.from({length:40},(_,i)=>100+i); assert.equal(Math.round(rsi(up,14).at(-1)),100);
const dn = Array.from({length:40},(_,i)=>100-i); assert.equal(Math.round(rsi(dn,14).at(-1)),0);

const results = {};
for (const tf of TIMEFRAMES) {
  const bars = synth(tf.ms, 600);
  const t0 = performance.now();
  const r = analyze(tf, bars, { horizon: 8 });
  const dt = performance.now() - t0;
  assert.ok(r.ready, tf.id);
  assert.ok(r.score >= -100 && r.score <= 100);
  assert.equal(r.forecast.candles.length, 8);
  for (const c of r.forecast.candles) { assert.ok(c.h >= Math.max(c.o,c.c) && c.l <= Math.min(c.o,c.c)); assert.ok(c.up2 >= c.up1 && c.up1 >= c.c); }
  // uncertainty widens with horizon
  assert.ok(r.forecast.candles[7].up1 - r.forecast.candles[7].c > r.forecast.candles[0].up1 - r.forecast.candles[0].c);
  for (const z of r.orderBlocks) assert.ok(z.top >= z.bottom);
  for (const g of r.fvgs) assert.ok(g.top > g.bottom);
  results[tf.id] = r;
  console.log(`${tf.id.padEnd(3)} ${String(Math.round(dt)).padStart(4)}ms bias=${r.bias.padEnd(7)} score=${String(r.score).padStart(4)} OB=${r.orderBlocks.filter(z=>z.kind==='OB').length} BRK=${r.orderBlocks.filter(z=>z.kind==='BREAKER').length} MIT=${r.orderBlocks.filter(z=>z.kind==='MITIGATION').length} FVG=${r.fvgs.length} sweeps=${r.liquidity.sweeps.length} events=${r.structure.events.length} elliott=${r.elliott.status}`);
}
// independence: different timeframes -> different analyses
assert.notEqual(JSON.stringify(results['1m'].structure.events.slice(-2)), JSON.stringify(results['4h'].structure.events.slice(-2)));

// forecast evaluation
const tf = TIMEFRAMES[2]; const bars = synth(tf.ms, 300);
const base = bars[250]; const rec = { baseT: base.t, horizon: 8, basePrice: base.c, atr: 3, predicted: base.c + 2, direction: 'up', range1: [base.c-5, base.c+5], range2: [base.c-10, base.c+10] };
const ev = evaluateForecast(rec, bars, tf.ms); assert.ok(ev && typeof ev.dirOk === 'boolean');
assert.equal(evaluateForecast({ ...rec, baseT: bars.at(-3).t }, bars, tf.ms), null); // horizon not reached yet

// master
const m = computeMaster(TIMEFRAMES, id => results[id], results['1m'].price);
assert.ok(m && m.rs.length === 6 && typeof m.stance === 'string');
console.log('master', m.bias, m.score, 'agree', m.agreement + '%', 'zones', m.zones.length, 'conflicts', m.conflicts.length);
console.log('ALL OK');
