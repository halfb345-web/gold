import { chromium } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
import { synth } from './synth.mjs';

const TF = { '1m': 60000, '5m': 300000, '15m': 900000, '30m': 1800000, '1h': 3600000, '4h': 14400000 };
const srv = spawn('python3', ['-m', 'http.server', '8099', '--bind', '127.0.0.1'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 800));
const errors = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

// Mock Binance REST
await page.route(/^https:\/\/(data-api\.binance\.vision|api\.binance\.com)\//, async route => {
  const u = new URL(route.request().url());
  const iv = u.searchParams.get('interval'); const ms = TF[iv];
  const bars = synth(ms, 600, { endT: Math.floor(Date.now() / ms) * ms });
  const rows = bars.map(b => [b.t, String(b.o), String(b.h), String(b.l), String(b.c), String(b.v)]);
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows), headers: { 'access-control-allow-origin': '*' } });
});
// Mock WebSocket: one combined stream, jitters the last candle of every TF
const lastClose = Object.fromEntries(Object.entries(TF).map(([k, ms]) => [k, synth(ms, 600, { endT: Math.floor(Date.now() / ms) * ms }).at(-1).c]));
await page.addInitScript(lc => { window.__lc = lc;
  class MockWS {
    constructor(url) {
      this.url = url; this.readyState = 1;
      const intervals = { '1m': 60000, '5m': 300000, '15m': 900000, '30m': 1800000, '1h': 3600000, '4h': 14400000 };
      const px = {}; for (const k of Object.keys(intervals)) px[k] = window.__lc[k];
      setTimeout(() => this.onopen && this.onopen({}), 30);
      this.timer = setInterval(() => {
        for (const [i, ms] of Object.entries(intervals)) {
          px[i] += (Math.random() - 0.5) * 0.8; const q = px[i];
          const t = Math.floor(Date.now() / ms) * ms;
          const k = { t, i, o: q - 0.3, h: q + 0.6, l: q - 0.8, c: q, v: 5, x: false };
          this.onmessage && this.onmessage({ data: JSON.stringify({ stream: `paxgusdt@kline_${i}`, data: { k } }) });
        }
      }, 400);
    }
    close() { clearInterval(this.timer); this.readyState = 3; this.onclose && this.onclose({}); }
  }
  window.WebSocket = MockWS;
}, lastClose);

const check = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
await page.goto('http://127.0.0.1:8099/index.html#1m');
try { await page.waitForFunction(() => window.goldApp && window.goldApp.hub.bars('4h').length > 100 && window.goldApp.tfPages.get('1m').engine.result?.ready, null, { timeout: 12000 }); } catch (e) { console.log('STARTUP FAIL', errors, await page.evaluate(() => ({ app: typeof window.goldApp, st: window.goldApp?.hub.status, b: window.goldApp?.hub.bars('4h').length, r: JSON.stringify(window.goldApp?.tfPages.get('1m').engine.result?.reason) }))); await browser.close(); srv.kill(); process.exit(1); }
await page.waitForTimeout(1500);

check(await page.locator('.navbtn').count() === 8, '8 nav buttons (6 TF + ALL + AI)');
for (const id of ['1m', '5m', '15m', '30m', '1h', '4h']) {
  await page.click(`.navbtn[data-id="${id}"]`);
  await page.waitForTimeout(300);
  const info = await page.evaluate(id => {
    const p = window.goldApp.tfPages.get(id); const r = p.engine.result;
    const cv = p.root.querySelector('canvas');
    // sample canvas for blue forecast pixels
    const g = cv.getContext('2d'); const d = g.getImageData(0, 0, cv.width, cv.height).data; let blue = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 200 && d[i] < 110 && d[i + 1] > 90 && d[i + 1] < 160) blue++;
    return { ready: r.ready, bars: window.goldApp.hub.bars(id).length, active: p.root.classList.contains('active'), blue, w: cv.width, h: cv.height, panel: p.root.querySelector('.panel').innerText.length, fc: r.forecast.candles.length };
  }, id);
  check(info.ready && info.active && info.bars >= 600 && info.blue > 50 && info.panel > 200 && info.fc === 8, `page ${id}: ready, ${info.bars} bars, blue forecast px=${info.blue}, canvas ${info.w}x${info.h}`);
}
await page.click('.navbtn[data-id="1h"]'); await page.waitForTimeout(500); await page.screenshot({ path: 'test/shot-1h.png' });

// settings persistence across page switches
await page.click('.navbtn[data-id="1m"]');
await page.click('.page.active .tg[data-ov="bb"]');
await page.selectOption('.page.active select[data-k="horizon"]', '12');
await page.click('.page.active .tab:nth-child(2)');
const cv = page.locator('.page.active .chart-canvas');
const box = await cv.boundingBox();
await page.mouse.move(box.x + 400, box.y + 200); await page.mouse.wheel(0, -300); await page.mouse.wheel(0, -300);
const beforeBarW = await page.evaluate(() => window.goldApp.state.pages['1m'].view.barW);
await page.click('.navbtn[data-id="5m"]'); await page.waitForTimeout(200);
check(await page.evaluate(() => window.goldApp.state.pages['5m'].overlays.bb === false && window.goldApp.state.pages['5m'].horizon === 8), '5M page unaffected by 1M changes (independent settings)');
await page.click('.navbtn[data-id="1m"]'); await page.waitForTimeout(200);
const after = await page.evaluate(() => ({ bb: window.goldApp.state.pages['1m'].overlays.bb, h: window.goldApp.state.pages['1m'].horizon, bw: window.goldApp.state.pages['1m'].view.barW, tab: window.goldApp.state.pages['1m'].tab, on: document.querySelector('.page.active .tg[data-ov="bb"]').classList.contains('on'), sel: document.querySelector('.page.active select[data-k="horizon"]').value, fc: window.goldApp.tfPages.get('1m').engine.result.forecast.horizon }));
check(after.bb && after.h === 12 && after.sel === '12' && after.fc === 12 && after.tab === 'zones' && after.bw === beforeBarW && after.bw > 8, `1M settings kept after 1M→5M→1M (${JSON.stringify(after)})`);

// reload keeps settings
await page.reload(); await page.waitForFunction(() => window.goldApp?.tfPages.get('1m').engine.result?.ready, null, { timeout: 15000 });
check(await page.evaluate(() => window.goldApp.state.pages['1m'].horizon === 12 && window.goldApp.state.pages['1m'].overlays.bb), 'settings survive reload');

// all-timeframes grid
await page.click('.navbtn[data-id="all"]'); await page.waitForTimeout(800);
const g = await page.evaluate(() => [...document.querySelectorAll('.gridpage .cell')].map(c => { const r = c.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width)]; }));
check(g.length === 6 && g.every(c => c[2] > 200), `grid has 6 cells: ${JSON.stringify(g)}`);
await page.screenshot({ path: 'test/shot-grid.png' });
await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(500);
const g2 = await page.evaluate(() => [...document.querySelectorAll('.gridpage .cell')].map(c => Math.round(c.getBoundingClientRect().x)));
check(new Set(g2).size === 1, `grid collapses to 1 column on phone width: ${JSON.stringify(g2)}`);
await page.screenshot({ path: 'test/shot-grid-mobile.png' });
await page.setViewportSize({ width: 1280, height: 900 });
await page.click('.gridpage [data-k="cols"] button[data-v="3"]'); await page.waitForTimeout(400);
const g3 = await page.evaluate(() => new Set([...document.querySelectorAll('.gridpage .cell')].map(c => Math.round(c.getBoundingClientRect().x))).size);
check(g3 === 3, 'manual 3-column grid');

// master
await page.click('.navbtn[data-id="master"]'); await page.waitForTimeout(800);
const mtxt = await page.innerText('.masterpage');
check(/Master Verdict/.test(mtxt) && /Agreement matrix/.test(mtxt) && /Confluence zones/.test(mtxt) && /Disagreements/.test(mtxt), 'AI MASTER renders verdict, matrix, confluence, disagreements');
await page.screenshot({ path: 'test/shot-master.png', fullPage: false });

// live data actually flows into all pages from the single hub
const v0 = await page.evaluate(() => window.goldApp.hub.version('5m')); await page.waitForTimeout(1500);
const v1 = await page.evaluate(() => window.goldApp.hub.version('5m'));
check(v1 > v0, 'live ticks update the shared hub');
const hist = await page.evaluate(() => Object.fromEntries(['1m','5m','15m','30m','1h','4h'].map(id => [id, [window.goldApp.history.get(id).analyses.length, window.goldApp.history.get(id).forecasts.length]])));
check(Object.values(hist).every(([a, f]) => a >= 1 && f >= 1), 'each timeframe logged analysis + forecast: ' + JSON.stringify(hist));
await page.click('.navbtn[data-id="15m"]'); await page.click('.page.active .tab:nth-child(4)');
check((await page.innerText('.page.active .panel')).includes('Analysis log'), 'Log tab renders');

check(errors.length === 0, 'no console/page errors' + (errors.length ? '\n' + errors.slice(0, 5).join('\n') : ''));
await browser.close(); srv.kill();
