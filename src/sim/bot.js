// Bot drivers. They read the same sky the players do and make the same bad decisions.
import { Vector3 } from 'three';
import { R, spires, roadPhi } from '../world/planet.js';
import { shadeAt } from '../world/sun.js';

const goal = new Vector3(), up = new Vector3(), to = new Vector3(), right = new Vector3(), s = new Vector3();
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function driveBot(c, match, dt) {
  const b = (c.brain ||= { t: 0, off: new Vector3(), dip: 0, skill: 0.75 + Math.random() * 0.25, stuck: 0, rev: 0, nerve: Math.random() });
  const { sky, cars } = match, I = c.input, T = sky.T;
  up.copy(c.pos).normalize();
  b.t -= dt;
  const dark = sky.darkGap(up);
  const rad = Math.max(0.01, dark.rad) * R;
  I.flare = false;

  if (b.t <= 0) {
    b.t = 0.7 + Math.random() * 1.6;
    b.off.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize()
      .multiplyScalar(rad * (0.2 + 0.5 * Math.random()));
    // Low on fuel and cool: go sip some dawn.
    b.dip = c.state === 'runner' && c.charge < 0.4 + b.nerve * 0.35 && c.heat < 0.3 && T < 88 && Math.random() < 0.7;
  }

  if (c.state === 'ember') {
    let best = null, bd = 1e4;
    for (const o of cars.values()) {
      if (o.state !== 'runner' || o.id === c.id || o.immune > T) continue;
      const d = o.pos.distanceTo(c.pos) * (o.bot ? 1 : 1.15);
      if (d < bd) { bd = d; best = o; }
    }
    if (best && (c.flame > 0.3 || bd < 30)) goal.copy(best.pos).addScaledVector(best.vel, Math.min(1.4, bd / 70));
    else { // go stand in the light and refuel, on the side the night is heading to
      goal.copy(up).multiplyScalar(R).addScaledVector(s.copy(up).addScaledVector(dark.to, -up.dot(dark.to)).normalize(), 40);
      if (c.exposure > 0.7 || dark.gap > 60) goal.copy(best ? best.pos : dark.to).setLength(R);
    }
    I.boost = !!best && bd < 80 && c.flame > 0.4;
    if (best && bd < 15 && c.flame > 0.6 && Math.random() < dt * 0.8) I.flare = true;
  } else {
    // Head for where the dark will be, not where it is.
    const late = T > 82 && T < 116;
    if (T > 88 && sky.umbraA > -0.15) sky.umbraAt(T + 1.2, goal); else sky.nightAt(T + (late ? 2.5 : 1.8), goal);
    goal.multiplyScalar(R).add(b.off);
    if (b.dip && c.heat < 0.32 && c.charge < 0.9) // skim the edge, about half a band deep
      goal.copy(up).multiplyScalar(R).addScaledVector(s.copy(up).addScaledVector(dark.to, -up.dot(dark.to)).normalize(), 34 - dark.gap);
    else b.dip = 0;
    const danger = dark.gap > -8;
    I.boost = (danger && !b.dip && c.charge > 0.05) || c.charge > 0.94;
    let near = 99, foe = null;
    for (const o of cars.values()) if (o.id !== c.id && o.state !== 'down') {
      const d = o.pos.distanceTo(c.pos);
      near = Math.min(near, d * (o.state === 'ember' ? 0.7 : 1));
      if (o.state === 'ember' && d < 45 && (!foe || d < foe.d)) foe = { o, d };
    }
    if (foe && T < 86) { // something is on fire behind us
      s.subVectors(c.pos, foe.o.pos).normalize();
      if (dark.gap < -45) goal.addScaledVector(s, 55 * b.skill); // never flee into the light
      if (foe.d < 30 && c.charge > 0.1 && foe.o.vel.dot(s) > 20) I.boost = true;
    }
    if (near < 13 && c.charge > 0.55 && Math.random() < dt * 1.3 * b.skill) I.flare = true;
    // Burning in the open: grab stone shadow if one is close.
    if (c.exposure > 0.5 && c.heat > 0.45 && dark.gap > 50) {
      let bd = 60, bs = null;
      for (const o of spires) { s.fromArray(o.d).multiplyScalar(o.base); const d = s.distanceTo(c.pos); if (d < bd) { bd = d; bs = o; } }
      if (bs) {
        sky.sunDir(up, to);
        goal.fromArray(bs.d).multiplyScalar(bs.base).addScaledVector(to, -(bs.r + 7));
      }
    }
  }

  // Steer to the goal, swerve round stones.
  to.subVectors(goal, c.pos); to.addScaledVector(up, -to.dot(up));
  const dist = to.length(); to.normalize();
  right.crossVectors(c.fwd, up);
  let steer = Math.atan2(to.dot(right), to.dot(c.fwd)) * 1.6;
  const v = c.vel.length();
  for (const o of spires) {
    s.fromArray(o.d).multiplyScalar(o.base).sub(c.pos);
    const f = s.dot(c.fwd);
    if (f < 0 || f > 14 + v * 0.75) continue;
    const side = s.dot(right), w = o.r + 3.4;
    if (Math.abs(side) < w) steer += -Math.sign(side || 1) * (1.5 * (1 - Math.abs(side) / w) + 0.35) * (1.4 - f / (14 + v));
  }
  I.steer = clamp(steer, -1, 1) * b.skill;
  const slow = c.state === 'runner' && dist < 16 && dark.gap < -14;
  I.gas = slow ? 0.35 : 1;
  I.brake = slow && v > 34 ? 1 : 0;
  I.hop = Math.abs(steer) > 1.4 && v > 34 && (c.grounded || c.drift === 1);
  if (Math.abs(steer) > 2.6 && v > 40) I.brake = 1;

  if (v < 4 && !c.frozen) b.stuck += dt; else b.stuck = Math.max(0, b.stuck - dt * 2);
  if (b.stuck > 0.9) { b.rev = 0.8; b.stuck = 0; }
  if (b.rev > 0) { b.rev -= dt; I.gas = 0; I.brake = 1; I.boost = false; I.steer = -I.steer; }
}
