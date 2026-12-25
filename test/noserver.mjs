// Servers down: pressing Drive must still start a game.
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const p = await b.newPage(); await p.route(/:9099|:9000/, (r) => r.abort()); await p.goto('http://127.0.0.1:5199/?emu'); await p.waitForFunction(() => window.__ld?.match);
await p.click('#play'); await p.waitForFunction(() => __ld.S.playing && !__ld.S.online, null, { timeout: 30000 }); await p.waitForTimeout(800);
const r = await p.evaluate(() => ({ cars: __ld.match.cars.size, feed: document.querySelector('#feed').innerText, hud: !document.querySelector('#hud').hidden })); console.log(r.cars === 7 && r.hud ? 'ok   practice fallback' : 'FAIL', r); await b.close();
