// Three real browsers in one world. node test/mp.mjs [query] [baseUrl]
// Checks: same room, one host, same round and world, cars agree on position, events arrive, host migration.
// env ROOM=CODE joins a private world. env MIX=1 gives each browser a different world pick (private worlds must still agree).
import { chromium } from 'playwright-core';
const extra = process.argv[2] ?? 'live', base = process.argv[3] ?? 'http://127.0.0.1:5199/';
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
let fail = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
let seat = 0;
const open = async (n) => {
  const mix = process.env.MIX ? `&world=${seat++ % 3}` : '';
  const c = await b.newContext({ viewport: { width: 480, height: 300 } }), p = await c.newPage();
  p.on('pageerror', (e) => { ok(false, `${n} page error ${e.message}`); }); p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/X3595|WebGL|GPU stall|AudioContext/.test(m.text())) console.log('   ', n, m.text().slice(0, 300)); });
  await p.addInitScript((n) => localStorage.setItem('ld-name', n), n);
  await p.goto(`${base}?${extra}${mix}&go=${process.env.ROOM ? `join&room=${process.env.ROOM}` : "quick"}&auto&keep`);
  await p.waitForFunction(() => window.__ld?.S.playing && __ld.S.room, null, { timeout: 25000 });
  return p;
};
const snap = (p) => p.evaluate(() => { const { match: m, net, S } = __ld; const cars = {}; for (const c of m.cars.values()) cars[c.id] = { p: c.pos.toArray(), s: c.state, l: c.local, v: c.vel.length(), n: c.name }; return { t: m.now(), ...net.stats(), uid: net.uid, w: m.world.id, n: m.round.n, seed: m.round.seed, T: m.T, cars, end: m.round.endAt }; });
try {
  const A = await open('Ada'); await sleep(1.5); const [B, C] = await Promise.all([open('Bo'), open('Cy')]); await sleep(8);
  let s = await Promise.all([A, B, C].map(snap));
  ok(new Set(s.map((x) => x.room)).size === 1, `one room: ${s.map((x) => x.room)}`);
  ok(s.every((x) => x.players === 3), `three players each: ${s.map((x) => x.players)}`);
  ok(s.filter((x) => x.host).length === 1 && s[0].host, `one host, first in: ${s.map((x) => x.host)}`);
  ok(new Set(s.map((x) => x.seed)).size === 1, `same round: ${s.map((x) => `${x.n}/${x.seed}`)}`);
  ok(new Set(s.map((x) => x.w)).size === 1, `same world: ${s.map((x) => x.w)}`);
  console.log('     direct links', s.map((x) => x.direct), 'cars', s.map((x) => Object.keys(x.cars).length), 'T', s.map((x) => x.T.toFixed(2)));
  ok(s.every((x) => Object.keys(x.cars).length === Object.keys(s[0].cars).length), 'same number of cars');
  // Where does each browser think each car is? Sample several times.
  let worst = 0, sum = 0, k = 0, st = 0;
  for (let i = 0; i < 12; i++) {
    const q = await Promise.all([A, B, C].map(snap));
    for (const id of Object.keys(q[0].cars)) { const own = q.find((x) => x.cars[id]?.l); if (!own) continue; for (const x of q) { const c = x.cars[id]; if (!c || c.l) continue; const d = Math.hypot(...c.p.map((v, j) => v - own.cars[id].p[j])) - own.cars[id].v * Math.abs(x.t - own.t); if (d > 60) continue; sum += Math.max(0, d); worst = Math.max(worst, d); k++; if (c.s !== own.cars[id].s) st++; } }
    await sleep(0.25);
  }
  ok(k > 60 && sum / k < 4, `position error avg ${(sum / k).toFixed(2)}u worst ${worst.toFixed(1)}u over ${k} samples; state mismatches ${st}`);
  // Events: B flares, A and C must see it.
  await Promise.all([A, C].map((p) => p.evaluate(() => { window.fl = 0; const a = __ld.match.apply.bind(__ld.match); __ld.match.apply = (e) => { if (e.k === 'flare' && e.p[0] === 7) window.fl++; a(e); }; })));
  await B.evaluate(() => __ld.net.event({ k: 'flare', id: __ld.net.uid, p: [7, 0, 0], t: 1 })); await sleep(1.2);
  const f = await Promise.all([A, C].map((p) => p.evaluate(() => window.fl))); ok(f.every((x) => x === 1), `event delivered exactly once: ${f}`);
  // End the round by hand: everyone should land in the next one.
  const n0 = (await snap(A)).n; await A.evaluate(() => __ld.match.on('finish', { winner: __ld.net.uid })); await sleep(1.5);
  s = await Promise.all([A, B, C].map(snap)); ok(s.every((x) => x.end), 'everyone saw the round end');
  await sleep(9.5); s = await Promise.all([A, B, C].map(snap)); ok(s.every((x) => x.n === n0 + 1), `next round for all: ${s.map((x) => x.n)}`);
  // Host leaves.
  await A.context().close(); await sleep(5);
  s = await Promise.all([B, C].map(snap)); ok(s.filter((x) => x.host).length === 1 && s.every((x) => x.players === 2), `host moved: ${s.map((x) => `${x.host}/${x.players}`)}`);
  const h = s.find((x) => x.host); ok(Object.entries(h.cars).filter(([id]) => id.startsWith('bot')).every(([, c]) => c.l) && Object.keys(h.cars).length > 4, `new host drives the bots (${Object.keys(h.cars).length} cars)`);
} catch (e) { ok(false, e.message); }
await b.close(); console.log(fail ? `${fail} failed` : 'all passed'); process.exit(fail ? 1 : 0);
