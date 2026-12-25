// Empty test worlds. node test/sweep.mjs CODE [CODE...] (dev server running)
// Joins each world alone and leaves properly, which removes its round and lobby entry.
import { chromium } from 'playwright-core';
const base = process.env.BASE ?? 'http://127.0.0.1:5199/';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
for (const code of process.argv.slice(2)) {
  const p = await (await b.newContext({ viewport: { width: 480, height: 300 } })).newPage();
  await p.goto(`${base}?go=join&room=${code}&auto&keep&nortc`);
  await p.waitForFunction(() => window.__ld?.S.playing && __ld.S.room && __ld.net.hostId, null, { timeout: 25000 });
  const n = await p.evaluate(async () => { const n = __ld.net.players.size; await __ld.net.leave(); return n; });
  console.log(code, n === 1 ? 'emptied' : `not touched, ${n} players inside`);
  await p.context().close();
}
await b.close();
