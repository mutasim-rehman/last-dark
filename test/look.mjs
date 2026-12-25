// Phone layout, end-of-round screen, burned screen and audio levels.
import { chromium } from 'playwright-core';
const out = process.argv[2], job = process.argv[3];
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const phone = job.startsWith('phone');
const c = await b.newContext(phone ? { viewport: job === 'phone' ? { width: 844, height: 390 } : { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 720 } });
const p = await c.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://127.0.0.1:5199/' + (job === 'phonemenu' ? '' : '?go=solo&auto')); await p.waitForFunction(() => window.__ld?.match); await p.waitForTimeout(3000);
if (job === 'end') { await p.evaluate(() => { const m = __ld.match; m.round.startAt = m.now() - 20; }); await p.waitForTimeout(500); await p.evaluate(() => { __ld.match.on('finish', { winner: 'bot2' }); }); await p.waitForTimeout(3600); }
if (job === 'burn') { await p.evaluate(() => { const m = __ld.match; m.round.startAt = m.now() - 20; }); await p.waitForTimeout(800); await p.evaluate(() => { __ld.match.kill(__ld.S.me, 'bot1', true, __ld.match.T); }); await p.waitForTimeout(450); }
if (job === 'audio') {
  const r = await p.evaluate(async () => { const s = __ld.sound, a = s.x.createAnalyser(); a.fftSize = 2048; s.out.connect(a); const d = new Float32Array(2048), res = {}; const m = __ld.match, me = __ld.S.me;
    const meas = async (n, sec) => { let pk = 0, sq = 0, k = 0; const t = performance.now(); while (performance.now() - t < sec * 1000) { a.getFloatTimeDomainData(d); for (const v of d) { pk = Math.max(pk, Math.abs(v)); sq += v * v; k++; } await new Promise((r) => setTimeout(r, 40)); } res[n] = `peak ${pk.toFixed(2)} rms ${Math.sqrt(sq / k).toFixed(3)}`; };
    m.round.startAt = m.now() - 20; await meas('night drive', 4); m.kill(me, null, false, m.T); await meas('burn', 2); await meas('ember', 3); m.round.startAt = m.now() - 125; await meas('eclipse', 4); return { state: s.x.state, ...res }; });
  console.log(r);
} else await p.screenshot({ path: `${out}/${job}.jpg`, type: 'jpeg', quality: 80 });
await b.close();
