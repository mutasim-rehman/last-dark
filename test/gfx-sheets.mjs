// Lays the pictures from test/gfx.mjs out as labelled comparison sheets.
//   node test/gfx-sheets.mjs <dir with the pictures> <outDir>
// overview.jpg: whole frames, before and after. effects.jpg: one close crop per effect, off and on.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [src, out] = process.argv.slice(2);
if (!src || !out) { console.log('usage: node test/gfx-sheets.mjs <dir> <outDir>'); process.exit(1); }
mkdirSync(out, { recursive: true });
const url = (name) => pathToFileURL(resolve(src, name + '.jpg')).href;

const OVERVIEW = [['night', 'Night on the causeway'], ['stone', 'Daylight by a standing stone'], ['pool', 'A crater pool at night'], ['poolday', 'A crater pool by day']];
// [effect, scene, crop x, y, width (of a 1920 x 1080 frame), what to look for]
const EFFECTS = [
  ['noise', 'Procedural noise', 'stone', 1040, 590, 800, 'Grain, pebbles and dried cracks in the ground'],
  ['normal', 'Normal mapping', 'stone', 300, 260, 800, 'Carved layers on the stone, bumps in the sand'],
  ['rough', 'Roughness mapping', 'night', 560, 630, 800, 'Lamps shine off the worn paving'],
  ['ao', 'Ambient occlusion', 'ground', 380, 380, 800, 'Darker under the car and in the hollows'],
  ['shadow', 'Soft directional shadows', 'stone', 820, 470, 800, 'Shadow edges blur with distance from the stone'],
  ['sss', 'Subsurface scattering', 'well', 600, 380, 640, 'Lamp light glows through the ice'],
  ['refl', 'Planar reflection', 'poolday', 440, 400, 1040, 'The pool mirrors the cars and the crater wall'],
  ['caust', 'Water caustics', 'pool', 860, 470, 960, 'A net of moving light on the pool floor'],
  ['rim', 'Fresnel rim light', 'night', 1080, 0, 720, 'Edges of the stone pick up the sky'],
  ['fog', 'Volumetric fog', 'shafts', 240, 520, 1040, 'Mist gathers low and far stones fade into it'],
  ['bloom', 'Emissive bloom', 'night', 0, 250, 800, 'Wider, softer halo around things that glow'],
];

const css = `*{box-sizing:border-box}body{margin:0;background:#0b1118;color:#f3ead9;font:500 22px/1.3 system-ui,Segoe UI,sans-serif;padding:28px}
h1{font:800 40px/1.1 system-ui,Segoe UI,sans-serif;margin:0 0 6px}p.sub{margin:0 0 22px;color:#a9b4c2}
.row{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:22px}.cell{position:relative}.cell img{display:block;width:100%}
.tag{position:absolute;left:10px;top:10px;background:rgba(6,11,18,.82);padding:4px 12px;font-weight:700;font-size:20px}.tag.on{background:#ffb84d;color:#0b1118}
h2{font:700 26px/1.2 system-ui,Segoe UI,sans-serif;margin:0 0 8px}h2 small{font:500 20px/1.2 system-ui,Segoe UI,sans-serif;color:#a9b4c2;margin-left:12px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:26px 28px}.fx .row{margin:0;gap:6px}
.crop{overflow:hidden;position:relative;aspect-ratio:16/9}.crop img{position:absolute;max-width:none}`;

const pair = (a, b, la, lb) => `<div class="row"><div class="cell"><img src="${url(a)}"><span class="tag">${la}</span></div><div class="cell"><img src="${url(b)}"><span class="tag on">${lb}</span></div></div>`;
const crop = (name, x, y, w, label, on) => { // show a w-wide window of the frame, scaled to fill the cell
  const k = 100 * 1920 / w;
  return `<div class="cell crop"><img src="${url(name)}" style="width:${k}%;left:${-x / w * 100}%;top:${-y / (w * 9 / 16) * 100}%"><span class="tag${on ? ' on' : ''}">${label}</span></div>`;
};
const pages = {
  overview: [1960, `<h1>LAST DARK: before and after</h1><p class="sub">The same frozen frame, drawn with the old look and with all eleven effects.</p>` +
    OVERVIEW.map(([k, t]) => `<h2>${t}</h2>` + pair(`${k}-old`, `${k}-new`, 'Before', 'After')).join('')],
  effects: [1960, `<h1>LAST DARK: one effect at a time</h1><p class="sub">Each pair is the finished frame with one effect switched off, then on.</p><div class="grid">` +
    EFFECTS.map(([fx, title, sc, x, y, w, note]) => `<div class="fx"><h2>${title}<small>${note}</small></h2><div class="row">${crop(`${sc}-no-${fx}`, x, y, w, 'Off')}${crop(`${sc}-new`, x, y, w, 'On', 1)}</div></div>`).join('') + `</div>`],
};

const b = await chromium.launch({ channel: 'chrome', headless: true });
for (const [name, [width, body]] of Object.entries(pages)) {
  const p = await b.newPage({ viewport: { width, height: 800 } });
  const page = resolve(out, '_sheet.html'); // a file, because a blank page may not load pictures from disk
  writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>${css}</style>${body}`);
  await p.goto(pathToFileURL(page).href, { waitUntil: 'load' });
  await p.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 20000 });
  await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 84, fullPage: true });
  console.log('wrote', `${out}/${name}.jpg`);
  await p.close(); rmSync(page);
}
await b.close();
