// Not a pass/fail test: plays bot rounds and prints how they went.
import { Match, BOT_NAMES } from '../src/sim/match.js';
const N = +(process.argv[2] || 8), S0 = +(process.argv[3] || 1);
const all = { sun: 0, assist: 0, swap: 0 }; let len = 0, touches = 0, flares = 0, gut = 0;
for (let seed = S0; seed < S0 + N; seed++) {
  let t = 0, fin = null; const log = []; let maxHeat = 0, minCh = 1, exp = 0, near = 0, k = 0;
  const m = new Match({ now: () => t, on: (e, x) => {
    if (e === 'finish') fin = x; if (e === 'sear') touches++; if (e === 'gutter') gut++;
    if (e === 'event' && x.k === 'flare') flares++;
    if (e === 'event' && x.k === 'die') { const w = x.sw ? 'swap' : x.by ? 'assist' : 'sun'; all[w]++; log.push(`${x.t.toFixed(0)}${w[0] + w[1]}`); } } });
  for (let i = 0; i < 7; i++) m.add({ id: 'bot' + i, name: BOT_NAMES[i], bot: true });
  m.setRound({ n: seed, seed, startAt: 0, first: m.pickFirst(), w: process.env.W === undefined ? undefined : +process.env.W });
  while (!fin && t < 200) { t += 1 / 60; m.step(1 / 60);
    if (t < 90) for (const c of m.cars.values()) if (c.state === 'runner') { k++; exp += c.exposure > .1; minCh += c.charge; maxHeat += c.heat; let d = 1e9; for (const o of m.cars.values()) if (o !== c) d = Math.min(d, o.pos.distanceTo(c.pos)); near += d; } }
  len += fin?.T ?? 200;
  console.log(`seed ${seed} end ${fin?.T.toFixed(0)}s deaths [${log.join(' ')}] lit ${(exp / k * 100).toFixed(0)}% heat ${(maxHeat / k).toFixed(2)} charge ${(minCh / k).toFixed(2)} nearest ${(near / k).toFixed(0)}u`);
}
console.log('avg', (len / N).toFixed(0) + 's', all, { touches, flares, gut });
