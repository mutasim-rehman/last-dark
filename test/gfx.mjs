// Takes the same frame with graphics effects on and off, so they can be compared.
//   node test/gfx.mjs <outDir> [scene...]
// Each scene is staged, left to settle, then frozen. Every variant is a picture of that one frozen frame.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const [out, ...want] = process.argv.slice(2);
if (!out) { console.log('usage: node test/gfx.mjs <outDir> [scene...]'); process.exit(1); }
mkdirSync(out, { recursive: true });
const FX = ['noise', 'normal', 'rough', 'ao', 'shadow', 'sss', 'refl', 'caust', 'rim', 'fog', 'bloom'];

// T: seconds into the round. gap: units past the edge of the dark (negative is inside). at: stand next to the nearest of these.
// cam: [back, up, side, look ahead, look up] from the car. vary: effects to switch off one at a time.
const SCENES = {
  night: { T: 20, gap: -105, road: 1, cam: [10, 2.6, 1.5, 12, 1.2], vary: ['fog', 'bloom', 'rim', 'rough', 'normal'] },
  dawn: { T: 40, gap: 16, cam: [10, 3.6, 0, 8, 2.2], vary: ['fog', 'shadow', 'ao'] },
  stone: { T: 45, gap: 120, at: 'stone', cam: [15, 4.5, 5, 4, 0], vary: ['shadow', 'ao', 'normal', 'noise', 'rough', 'rim', 'fog'] },
  shafts: { T: 45, gap: 95, at: 'stone', into: 1, cam: [12, 2.4, 0, 8, 0], vary: ['fog', 'shadow', 'rim'] },
  edge: { T: 50, gap: -50, cam: [9, 3.4, 0, 8, 1.6], vary: ['fog', 'bloom', 'rim'] },
  ground: { T: 45, gap: 80, cam: [7, 1.7, 2.5, 6, 0.4], vary: ['noise', 'normal', 'rough', 'ao', 'shadow'] },
  pool: { T: 30, gap: -70, at: 'pool', cam: [13, 4.2, 3, 6, 0.3], vary: ['refl', 'caust', 'rough', 'fog'] },
  poolday: { T: 45, gap: 100, at: 'pool', cam: [13, 4.2, 3, 6, 0.3], vary: ['refl', 'caust', 'shadow'] },
  well: { T: 30, gap: -80, at: 'well', cam: [4.5, 2.0, 2.6, 9, 1.9], vary: ['sss', 'bloom', 'fog'] },
};

const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: +(process.env.DSF ?? 1) });
// The same dice every run, so the same cars, the same sky and the same sparks come out.
await p.addInitScript(() => { let s = 20261225; Math.random = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; });
p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text().slice(0, 900)); });
await p.goto((process.env.BASE ?? 'http://127.0.0.1:5199/') + `?go=solo&film&nostats&world=${process.env.WORLD ?? 1}`);
await p.waitForFunction(() => window.__ld?.match && window.__film, null, { timeout: 30000 });
await p.addStyleTag({ content: '#hud,#pad,#quit,#share,#stat,#menu,#how{visibility:hidden!important}' });
await p.evaluate(() => { for (let i = 0; i < 30; i++) __film.step(1 / 60); });

const stage = (sc) => p.evaluate(async (x) => {
  const { match: m, stage, S } = __ld, me = S.me, V3 = me.pos.constructor;
  const P = await import('/src/world/planet.js');
  stage.film = null; m.round.endAt = undefined; m.endHold = -99;
  m.round.seed = x.seed ?? 7; m.sky.reset(m.round.seed, m.world.rule);
  for (let k = 0; k < 3; k++) { m.round.startAt = m.now() - x.T; __film.step(1 / 60); } // let the sky catch up with the new time
  m.round.startAt = m.now() - x.T; m.sky.update(x.T);
  const c = m.sky.night, rad = m.sky.nightA, c2 = m.sky.nightAt(x.T + 3, new V3());
  const t = c2.clone().sub(c).normalize(); t.addScaledVector(c, -t.dot(c)).normalize(); if (!x.road) t.applyAxisAngle(c, 0.5);
  const a = rad + x.gap / 360;
  let d = c.clone().multiplyScalar(Math.cos(a)).addScaledVector(t, Math.sin(a)).normalize();
  if (x.road) d = new V3().fromArray(P.roadPoint(P.roadPhi(d.x, d.y, d.z), 0));
  let f = t.clone();
  const gapOf = (v) => (v.angleTo(c) - rad) * 360;
  // The one whose distance from the dark is closest to what the scene asks for. Ties go to the one nearest the start point.
  const nearest = (list, ok = () => true) => { let best = null, bd = 1e9; for (const q of list) { const v = q.isVector3 ? q : new V3().fromArray(q.d ?? q); if (!ok(v, q)) continue; const g = Math.abs(gapOf(v) - x.gap) + v.angleTo(d) * 20; if (g < bd) { bd = g; best = [v, q]; } } return best; };
  let look = null, note = '', ring = null, camAt = null;
  if (x.at === 'stone') {
    const [v, q] = nearest(P.spires, (v, q) => q.h > 26 && q.kind === 0);
    const sd = m.sky.sunDir(v, new V3()); sd.addScaledVector(v, -sd.dot(v)).normalize();
    // Stand side on to the sun, so the stone's shadow runs across the picture.
    const side = new V3().crossVectors(v, sd).normalize(), base = v.clone().multiplyScalar(q.base);
    d = base.clone().addScaledVector(sd, -(q.r + 9)).addScaledVector(side, 7).normalize(); f = side.clone().negate().addScaledVector(sd, -0.4).normalize();
    camAt = base.clone().addScaledVector(side, 26).addScaledVector(sd, -3); camAt.setLength(360 + P.heightAt(camAt.x, camAt.y, camAt.z) + x.cam[1]);
    look = base.clone().addScaledVector(sd, -12).addScaledVector(v, 5); note = `stone h${q.h | 0} gap ${gapOf(v) | 0}`;
    if (x.into) { // stand in the stone's shadow and look up it, into the sun
      d = base.clone().addScaledVector(sd, -(q.r + 20)).addScaledVector(side, 2).normalize(); f = sd.clone();
      camAt = base.clone().addScaledVector(sd, -(q.r + 34)).addScaledVector(side, 9); camAt.setLength(360 + P.heightAt(camAt.x, camAt.y, camAt.z) + x.cam[1]);
      look = base.clone().addScaledVector(v, q.h * 0.42);
    }
  }
  if (x.at === 'pool') {
    const pools = stage.water.pools().map((q) => q.centre.clone().normalize());
    const hit = nearest(pools, (v, q) => stage.water.pools()[pools.indexOf(v)].rad > 9);
    const q = stage.water.pools()[pools.indexOf(hit[0])];
    // Look across the water toward the sun, so the bright sky lies on it.
    const sd = m.sky.sunDir(hit[0], new V3()); sd.addScaledVector(hit[0], -sd.dot(hit[0])).normalize();
    const side = new V3().crossVectors(hit[0], sd).normalize();
    d = q.centre.clone().addScaledVector(sd, -q.rad * 1.02).addScaledVector(side, -q.rad * 0.5).normalize(); f = sd.clone().addScaledVector(side, 0.35).normalize();
    look = q.centre.clone().addScaledVector(sd, q.rad * 0.25); ring = q;
    camAt = q.centre.clone().addScaledVector(sd, -q.rad * 1.22).addScaledVector(side, q.rad * 0.2).addScaledVector(hit[0], x.cam[1]); note = `pool r${q.rad.toFixed(1)} gap ${gapOf(hit[0]) | 0}`;
  }
  if (x.at === 'well') {
    const hit = nearest(P.wells);
    const side = new V3().crossVectors(hit[0], t).normalize();
    f = new V3().crossVectors(side, hit[0]).negate(); d = hit[0].clone().multiplyScalar(360).addScaledVector(f, -9).addScaledVector(side, 1.5).normalize(); note = 'well';
  }
  const put = (car, dir, v = 30) => { const h = P.heightAt(dir.x, dir.y, dir.z); car.pos.copy(dir).multiplyScalar(360 + h + 0.2); car.up.copy(dir); car.fwd.copy(f).addScaledVector(dir, -f.dot(dir)).normalize(); car.vel.copy(car.fwd).multiplyScalar(v); car.shown?.copy(car.pos); };
  const rt = new V3().crossVectors(f, d); let i = 0;
  for (const o of m.cars.values()) {
    if (o === me) continue; i++; o.state = 'runner'; o.flame = 1; o.heat = 0; o.immune = 0;
    // Rivals: two ahead, the rest coming the other way with their lamps toward the camera.
    const ahead = i <= 2, dir = d.clone().addScaledVector(f, (ahead ? 10 + i * 9 : 34 + i * 11) / 360).addScaledVector(rt, ((i % 2 ? 1 : -1) * (3 + i * 1.6)) / 360).normalize();
    put(o, dir, 0); if (!ahead) o.fwd.negate();
    if (ring) { // around the far shore, lamps on the water
      const n = ring.centre.clone().normalize(), to = look.clone().sub(camAt); to.addScaledVector(n, -to.dot(n)).normalize();
      // Two rivals by the water, one of them in it. The rest wait far behind the camera.
      const out = to.clone().applyAxisAngle(n, i === 1 ? 0.55 : -0.2);
      const keep = f.clone(); f = out.clone().applyAxisAngle(n, i === 1 ? -1.9 : 1.75);
      put(o, ring.centre.clone().addScaledVector(i < 3 ? out : to, i < 3 ? ring.rad * (i === 1 ? 0.5 : 1.0) : -(110 + i * 12)).normalize(), 0); f = keep;
    }
    o.pin0 = { pos: o.pos.clone(), fwd: o.fwd.clone(), up: o.up.clone() };
  }
  put(me, d, 0); me.state = 'runner'; me.flame = 1; me.heat = 0; me.charge = 0.8; me.auto = false; me.immune = 0;
  me.pin0 = { pos: me.pos.clone(), fwd: me.fwd.clone(), up: me.up.clone() };
  const [back, up, side, ahead, lift] = x.cam;
  stage.film = {
    focus: me, space: 0,
    move(cam) {
      const r = new V3().crossVectors(me.pin0.fwd, me.pin0.up);
      cam.position.copy(me.pin0.pos).addScaledVector(me.pin0.fwd, -back).addScaledVector(me.pin0.up, up).addScaledVector(r, side);
      if (camAt) cam.position.copy(camAt);
      const g = 360 + P.heightAt(cam.position.x, cam.position.y, cam.position.z) + 0.8; if (cam.position.length() < g) cam.position.setLength(g);
      cam.up.copy(me.pin0.up);
      cam.lookAt((look ?? me.pin0.pos).clone().addScaledVector(me.pin0.fwd, look ? 0 : ahead).addScaledVector(me.pin0.up, look ? 0 : lift));
      if (cam.fov !== 62) { cam.fov = 62; cam.updateProjectionMatrix(); }
    },
  };
  // Hold everyone still while the frame settles.
  for (let k = 0; k < 100; k++) {
    for (const o of m.cars.values()) { o.pos.copy(o.pin0.pos); o.fwd.copy(o.pin0.fwd); o.up.copy(o.pin0.up); o.vel.set(0, 0, 0); o.heat = 0; o.state = 'runner'; o.immune = 0; } // nobody burns while we look
    m.round.startAt = m.now() - x.T;
    __film.step(1 / 60);
  }
  return note;
}, sc);

const snap = async (name, off) => {
  await p.evaluate((off) => { const g = __ld.gfx; __ld.stage.F.uWhite.value = 0; g.all(true); if (off === 'all') g.all(false); else if (off) for (const k of off) g.set(k, false); for (let i = 0; i < 2; i++) __film.step(1e-5); }, off);
  await p.screenshot({ path: `${out}/${name}.jpg`, quality: 88, type: 'jpeg' });
};
for (const k of want.length ? want : Object.keys(SCENES)) {
  const sc = SCENES[k]; if (!sc) { console.log('no scene', k); continue; }
  const note = await stage(sc); console.log(k, note);
  await snap(`${k}-new`, null);
  await snap(`${k}-old`, 'all');
  if (!process.env.QUICK) for (const fx of (process.env.VARY ? process.env.VARY.split(',') : sc.vary)) await snap(`${k}-no-${fx}`, fx.split('+'));
}
// How long a frame takes with the old and the new look, and what each effect adds, on the last scene.
const cost = await p.evaluate(async (FX) => {
  const gl = __ld.stage.r.getContext(), px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // wait for the graphics card to finish
  const time = (set) => { set(); for (let i = 0; i < 6; i++) __film.step(1e-5); sync(); const t0 = performance.now(); for (let i = 0; i < 30; i++) __film.step(1e-5); sync(); return +((performance.now() - t0) / 30).toFixed(2); };
  const g = __ld.gfx, out = { old: time(() => g.all(false)), new: time(() => g.all(true)) };
  for (const k of FX) out['-' + k] = +(out.new - time(() => { g.all(true); g.set(k, false); })).toFixed(2);
  g.all(true);
  return out;
}, FX);
console.log('ms per frame', JSON.stringify(cost));
await b.close();
