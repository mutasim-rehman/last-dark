import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { R, heightAt, spires, heights } from '../src/world/planet.js';
import { Sky, shadeAt, T_END, T_COLLAPSE } from '../src/world/sun.js';
import { Match, BOT_NAMES } from '../src/sim/match.js';
import { makeCar, placeCar, stepCar } from '../src/sim/car.js';

test('planet is finite and drivable', () => {
  let lo = 1e9, hi = -1e9, steep = 0, n = 0;
  for (const f of heights) for (const h of f) { assert.ok(Number.isFinite(h)); lo = Math.min(lo, h); hi = Math.max(hi, h); }
  assert.ok(lo > -40 && hi < 60, `${lo} ${hi}`);
  assert.ok(spires.length > 120);
  for (let i = 0; i < 3000; i++) {
    const d = new Vector3().randomDirection(), e = new Vector3().randomDirection().multiplyScalar(2 / R).add(d).normalize();
    const s = Math.abs(heightAt(...d) - heightAt(...e)) / (d.distanceTo(e) * R); n++; if (s > 1.1) steep++;
  }
  console.log(`height ${lo.toFixed(1)}..${hi.toFixed(1)}, steep ${(steep / n * 100).toFixed(1)}%, spires ${spires.length}`);
  assert.ok(steep / n < 0.04);
});

test('sky is deterministic and the dark shrinks to nothing', () => {
  const a = new Sky(5), b = new Sky(5); a.update(130); b.update(20); b.update(130);
  assert.ok(a.umbra.distanceTo(b.umbra) < 1e-12);
  const s = new Sky(9);
  assert.equal(s.update(30).exposure(s.night), 0);
  assert.equal(s.update(110).exposure(s.umbra), 0);
  assert.ok(s.update(T_COLLAPSE + 1).exposure(s.night) > 0.9);
  assert.ok(s.update(T_END + 1).exposure(s.umbra) > 0.9);
});

test('a stone casts cover', () => {
  const s = new Sky(3).update(40); let hit = 0, n = 0; const u = new Vector3(), d = new Vector3();
  for (const sp of spires) {
    u.fromArray(sp.d); if (s.exposure(u) < 0.5) continue;
    s.sunDir(u, d); if (d.dot(u) > 0.7) continue;
    const p = u.clone().multiplyScalar(sp.base).addScaledVector(d.clone().addScaledVector(u, -d.dot(u)).normalize(), -(sp.r + 4));
    const q = p.clone().normalize(); p.copy(q).multiplyScalar(R + heightAt(...q) + 0.8); n++; hit += shadeAt(s, p);
  }
  assert.ok(n > 5 && hit / n > 0.85, `${hit}/${n}`);
});

test('car reaches top speed and stays on the ground', () => {
  const c = makeCar({ id: 'a' }); const d = new Vector3(1, 0.2, 0.1).normalize();
  placeCar(c, d, new Vector3(0, 0, 1)); c.input.gas = 1; let top = 0;
  for (let i = 0; i < 600; i++) { stepCar(c, 1 / 60); top = Math.max(top, c.vel.length()); const u = c.pos.clone().normalize(); assert.ok(c.pos.length() - R - heightAt(...u) > -0.01); }
  assert.ok(top > 45 && top < 80, `top ${top}`);
});

test('bot rounds end with one winner in a sensible time', () => {
  const out = [];
  for (let seed = 1; seed <= 6; seed++) {
    let t = 0, fin = null; const kills = { sun: 0, swap: 0, assist: 0 };
    const m = new Match({ now: () => t, on: (k, e) => { if (k === 'finish') fin = e; if (k === 'event' && e.k === 'die') kills[e.sw ? 'swap' : e.by ? 'assist' : 'sun']++; } });
    for (let i = 0; i < 7; i++) m.add({ id: 'bot' + i, name: BOT_NAMES[i], bot: true });
    m.setRound({ n: seed, seed, startAt: 0, first: m.pickFirst() });
    while (!fin && t < 200) { t += 1 / 60; m.step(1 / 60); }
    assert.ok(fin && fin.winner, `seed ${seed} never ended`);
    for (const c of m.cars.values()) assert.ok(Number.isFinite(c.pos.x));
    out.push(`seed ${seed}: ${fin.T.toFixed(0)}s ${JSON.stringify(kills)}`);
  }
  console.log(out.join('\n'));
});
