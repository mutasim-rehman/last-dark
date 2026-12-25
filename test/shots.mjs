// Stages key moments and saves screenshots. node test/shots.mjs <outDir> [names...]
// FX=off shows the look before the graphics work (see src/render/gfx.js).
import { chromium } from 'playwright-core';
const [out, ...want] = process.argv.slice(2);
const V = { // T, units past the edge of the dark (negative = inside), which side of the night, state, extras
  night: [20, -120, 1], road: [30, -60, 0, 'runner', { road: 1 }], dawn: [40, 14, 1], dawnin: [40, -25, 1], day: [45, 90, 1, 'runner', { heat: .6 }], shade: [45, 70, 1, 'runner', { shade: 1 }],
  ember: [40, 40, -1, 'ember'], boost: [50, -50, 1, 'runner', { boost: 1 }], dash: [93, 60, 1, 'runner', { heat: .5, umbra: 1 }], eclipse: [120, -22, 1, 'runner', { umbra: 1 }], last: [150, -8, 1, 'runner', { umbra: 1 }],
};
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text().slice(0, 600)); });
await p.goto((process.env.BASE ?? 'http://127.0.0.1:5199/') + (want.includes('menu') ? '' : '?go=solo' + (process.env.FX ? '&fx=' + process.env.FX : ''))); await p.waitForFunction(() => window.__ld?.match, null, { timeout: 20000 }); await p.waitForTimeout(2500);
if (want.includes('menu')) { await p.waitForTimeout(3500); await p.screenshot({ path: `${out}/menu.jpg`, quality: 82, type: 'jpeg' }); }
else for (const k of want.length ? want : Object.keys(V)) {
  const [T, gap, side, state = 'runner', x = {}] = V[k];
  await p.evaluate(async ({ T, gap, side, state, x }) => {
    const { match: m, stage, S } = __ld, me = S.me, V3 = me.pos.constructor;
    const P = await import('/src/world/planet.js'), { spires } = P;
    m.round.endAt = undefined; m.endHold = -99; m.round.startAt = m.now() - T; m.sky.update(T);
    const c = x.umbra ? m.sky.umbra : m.sky.night, rad = x.umbra ? m.sky.umbraA : m.sky.nightA;
    const c2 = x.umbra ? m.sky.umbraAt(T + 3, new V3()) : m.sky.nightAt(T + 3, new V3());
    const t = c2.clone().sub(c).normalize(); t.addScaledVector(c, -t.dot(c)).normalize();
    if (!x.road) t.applyAxisAngle(c, 0.5);
    const a = rad + gap / 360, s = side || 1;
    let d = c.clone().multiplyScalar(Math.cos(a)).addScaledVector(t, Math.sin(a) * s).normalize();
    if (x.road) d = new V3().fromArray(P.roadPoint(P.roadPhi(d.x, d.y, d.z), 0));
    let f = t.clone().multiplyScalar(s);
    if (x.shade) { let bd = 9; for (const q of spires) { const v = new V3().fromArray(q.d); const e = m.sky.exposure(v); if (e < .7 || q.h < 26) continue; const g = v.angleTo(d); if (g < bd) { bd = g; const sd = m.sky.sunDir(v, new V3()); sd.addScaledVector(v, -sd.dot(v)).normalize(); x.p = v.clone().multiplyScalar(360).addScaledVector(sd, -(q.r + 9)).normalize(); f = sd; } } d = x.p ?? d; }
    const put = (c, dir) => { const h = P.heightAt(dir.x, dir.y, dir.z); c.pos.copy(dir).multiplyScalar(360 + h + .2); c.up.copy(dir); c.fwd.copy(f).addScaledVector(dir, -f.dot(dir)).normalize(); c.vel.copy(c.fwd).multiplyScalar(x.shade ? 1 : 42); c.hopT = 0; c.shown.copy(c.pos); (c.prev ||= new V3()).copy(c.pos); };
    const rt = new V3().crossVectors(f, d); let i = 0;
    for (const o of m.cars.values()) { if (o === me) continue; i++; o.state = i % 3 === 0 ? 'ember' : 'runner'; o.flame = 1; o.heat = 0; put(o, d.clone().addScaledVector(f, (14 + i * 7) / 360).addScaledVector(rt, ((i % 2 ? 1 : -1) * (4 + i * 2)) / 360).normalize()); }
    put(me, d); me.state = state; me.flame = 1; me.heat = x.heat ?? 0; me.charge = .8; me.input.gas = x.shade ? 0 : 1; me.auto = false;
    __ld.match.cars.forEach(o => { o.immune = 0; });
    if (x.boost) dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' })); dispatchEvent(new KeyboardEvent(x.shade ? 'keyup' : 'keydown', { code: 'KeyW' }));
    stage.snap(me);
  }, { T, gap, side, state, x });
  await p.waitForTimeout(650);
  await p.screenshot({ path: `${out}/${k}.jpg`, quality: 80, type: 'jpeg' });
  await p.evaluate(() => dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft' })));
}
await b.close();
