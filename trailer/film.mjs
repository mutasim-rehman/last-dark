// Films the trailer from the real game, one frame at a time.
//   node trailer/film.mjs <outDir> [shot names...]     needs the dev server on 5199 and FFMPEG set to an ffmpeg binary
//   STILL=1 node trailer/film.mjs <outDir> [shots...]  one picture from the middle of each shot, for a quick look
// Each shot opens the game with ?film, stages a moment, runs a short warm-up and then records.
// Shot lengths are whole beats at 120 BPM, so every cut lands on the music (see music.mjs).
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

export const FPS = 30, W = 1920, H = 1080;
const card = (html, t0 = 0.3, t1 = 99, cls = '') => ({ html, t0, t1, cls });
export const SHOTS = [
  { name: '01-open', dur: 4, world: 1, car: 0, paint: 4, warm: 0.6, fadeIn: 0.9,
    place: { T: 30, gap: -60 }, cam: { kind: 'space', from: { ang: 0.1, dist: 1560 }, to: { ang: 0.47, dist: 1380 }, turn: 0.9 },
    cards: [card('The sun is dying.', 1.1, 3.8, 'sun')] },
  { name: '02-dawn', dur: 4, world: 1, car: 0, paint: 4, warm: 1.0, drive: ['KeyW'],
    place: { T: 30, gap: -30, road: true, calm: true, spread: 4 },
    cards: [card('It wants company.', 0.5, 3.7, 'sun')] },
  { name: '03-night', dur: 3, world: 1, car: 3, paint: 2, warm: 2, hud: true,
    place: { T: 24, gap: -150 },
    cards: [card('Stay in the dark.', 0.3, 2.8)] },
  { name: '04-boost', dur: 2.5, world: 1, car: 3, paint: 2, warm: 0.8, drive: ['KeyW', 'ShiftLeft'],
    place: { T: 50, gap: -150 },
    cam: { kind: 'rig', from: { right: -6.5, up: 1.2, fwd: 1, lookUp: 0.9, lead: 2.5, fov: 62 }, to: { right: -5, up: 1.0, fwd: 5.5, lookUp: 0.9, lead: 0, fov: 62 } },
    cards: [card('Sunlight is fuel.<small>Skim the dawn to fill your boost.</small>', 0.2, 2.3)] },
  { name: '05-burn', dur: 2.5, world: 1, car: 3, paint: 2, warm: 1.2, hud: true,
    place: { T: 45, gap: 190, heat: 0.2, calm: true, spread: 5 }, after: { heat: 0.88 },
    cards: [card('Daylight kills.', 0.2, 2.3)] },
  { name: '06a-ember', dur: 2, world: 1, car: 3, paint: 2, warm: 1.2,
    place: { T: 36, gap: 30, state: 'ember', calm: true, spread: 3 },
    cam: { kind: 'rig', from: { right: -5.5, up: 1.5, fwd: 5.5, lookUp: 0.8, lead: 0.5, fov: 52 }, to: { right: -4.2, up: 1.2, fwd: 7.5, lookUp: 0.8, lead: 0, fov: 52 } },
    cards: [card('Burned? Come back on fire.', 0.2, 1.85)] },
  { name: '06b-hunt', dur: 2, world: 1, car: 3, paint: 2, warm: 0.35, hud: true, drive: ['KeyW'],
    place: { T: 36, gap: -45, state: 'ember', spread: 0.5 },
    cards: [card('Catch a runner. Take their place.', 0.15, 1.85)] },
  { name: '07-lumen', dur: 1.5, world: 0, car: 1, paint: 5, warm: 2,
    place: { T: 20, gap: -120 },
    cards: [card('Three worlds', 0, 99, 'tag snap'), card('Lumen<small>Easy</small>', 0, 99, 'world snap')] },
  { name: '08-meridian', dur: 1.5, world: 1, car: 5, paint: 0, warm: 2,
    place: { T: 40, gap: 14 },
    cards: [card('Three worlds', 0, 99, 'tag snap'), card('Meridian<small>Normal</small>', 0, 99, 'world snap')] },
  { name: '09-cinder', dur: 1.5, world: 2, car: 4, paint: 7, warm: 2,
    place: { T: 40, gap: -25 },
    cards: [card('Three worlds', 0, 99, 'tag snap'), card('Cinder<small>Hard</small>', 0, 99, 'world snap')] },
  { name: '10-cars', dur: 1.5, page: 'trailer/cars.html', warm: 0.3 },
  { name: '11-eclipse', dur: 3, world: 2, car: 4, paint: 5, warm: 1.5, hud: true,
    place: { T: 120, gap: -22, umbra: true },
    cam: { kind: 'rig', toSun: true, from: { right: 1.5, up: 2.6, fwd: -11, lookUp: 1.6, sunPull: 13, fov: 72 }, to: { right: -1.5, up: 2.2, fwd: -8.5, lookUp: 1.6, sunPull: 16, fov: 72 } },
    cards: [card('Then comes the eclipse.', 0.3, 2.8)] },
  { name: '12-last', dur: 3, world: 2, car: 4, paint: 5, warm: 1.5,
    place: { T: 138, gap: -10, umbra: true },
    cam: { kind: 'space', axis: 'umbra', from: { ang: 0.55, dist: 980 }, to: { ang: 0.4, dist: 760 }, turn: 0.4 },
    cards: [card('One shadow left.', 0.3, 2.8)] },
  { name: '13-title', dur: 6, world: 1, car: 0, paint: 4, warm: 0.6, fadeOut: 0.9, dim: 1,
    place: { T: 60, gap: -60 }, cam: { kind: 'space', from: { ang: 0.8, dist: 1300 }, to: { ang: 0.98, dist: 1180 }, turn: 0.9 },
    cards: [card('<h2><b>LAST</b><i>DARK</i></h2><p>Outrun the sun. Free in your browser, with up to 8 drivers.</p><u>mutasim-rehman.github.io/last-dark</u>', 0.15, 99, 'end')] },
];

if (process.argv[1]?.endsWith('film.mjs')) {
  const [out, ...want] = process.argv.slice(2), still = !!process.env.STILL, base = process.env.BASE ?? 'http://127.0.0.1:5199/';
  if (!out) { console.error('Use: node trailer/film.mjs <outDir> [shots...]'); process.exit(1); }
  mkdirSync(`${out}/shots`, { recursive: true });
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
  for (const s of SHOTS) {
    if (want.length && !want.some((w) => s.name.includes(w))) continue;
    const t0 = Date.now(), ctx = await b.newContext({ viewport: { width: W / 1.5, height: H / 1.5 }, deviceScaleFactor: 1.5 }), p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('ERR', e.message));
    // The game's clocks follow the film, not the wall clock, so banners last as long as they do in play.
    await p.addInitScript((paint) => { window.__vt = 0; performance.now = () => window.__vt * 1000; try { localStorage.setItem('ld-c', paint); localStorage.setItem('ld-name', ''); } catch { /* fine */ } }, String(s.paint));
    if (s.page) { // a shot with its own page
      await p.goto(base + s.page); await p.waitForFunction(() => window.film, null, { timeout: 30000 });
    } else {
      await p.goto(`${base}?go=solo&film&nostats&world=${s.world}&car=${s.car}`);
      await p.waitForFunction(() => window.__film && window.__ld?.S.playing, null, { timeout: 30000 });
      await p.evaluate(() => document.fonts.ready);
      await p.addScriptTag({ path: new URL('./page.js', import.meta.url).pathname.replace(/^\/(\w:)/, '$1') });
      for (let i = 0; i < 8; i++) await p.evaluate((dt) => { window.__vt += dt; window.__film.step(dt); }, 1 / FPS); // let the shaders compile
    }
    const step = () => p.evaluate((dt) => new Promise((ok) => requestAnimationFrame(() => ok(window.film.frame(dt)))), 1 / FPS);
    await p.evaluate((x) => window.film.setup(x), s);
    for (let i = 0; i < Math.round((s.warm ?? 1) * FPS); i++) await step();
    await p.evaluate((x) => window.film.roll(x), s.after ?? null);
    const n = Math.round(s.dur * FPS); let info, first, change;
    const note = (x) => { first ??= x.state; if (change == null && x.state !== first) change = x.t; return x; }; // when the car burned, for the music
    if (still) {
      for (let i = 0; i < Math.round(n * (+process.env.AT || 0.5)); i++) info = await step();
      await p.screenshot({ path: `${out}/shots/${s.name}.jpg`, type: 'jpeg', quality: 80 });
    } else {
      const ff = spawn(process.env.FFMPEG ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'fast', '-crf', '14', '-pix_fmt', 'yuv420p', '-r', String(FPS), `${out}/shots/${s.name}.mp4`], { stdio: ['pipe', 'inherit', 'inherit'] });
      const done = new Promise((ok) => ff.on('close', ok));
      for (let i = 0; i < n; i++) {
        info = note(await step());
        const jpg = await p.screenshot({ type: 'jpeg', quality: 93 });
        if (!ff.stdin.write(jpg)) await new Promise((ok) => ff.stdin.once('drain', ok));
      }
      ff.stdin.end(); await done;
    }
    console.log(s.name, `${n} frames`, change == null ? '' : `state changed at ${change}s`, JSON.stringify(info), `${((Date.now() - t0) / 1000).toFixed(0)}s`);
    await ctx.close();
  }
  await b.close();
}
