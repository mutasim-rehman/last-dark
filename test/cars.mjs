// Pictures of every car in the showroom. node test/cars.mjs <outDir> [query]
// Default: one sheet with all six from the front and the rear. Pass e.g. "sheet&b=3&w=960&h=600" for a close look at one.
import { chromium } from 'playwright-core';
const out = process.argv[2], query = process.argv[3] ?? 'sheet', base = process.env.BASE ?? 'http://127.0.0.1:5199/';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 900)); });
await p.goto(`${base}test/garage.html?${query}`); await p.waitForFunction(() => window.__ready, null, { timeout: 20000 }); await p.waitForTimeout(300);
const name = `${out}/cars-${query.replace(/[^a-z0-9]+/gi, '-')}.jpg`;
if (query.startsWith('sheet')) await p.locator('#s').screenshot({ path: name, type: 'jpeg', quality: 72 }); else await p.screenshot({ path: name, type: 'jpeg', quality: 78 });
console.log(name); await b.close();
