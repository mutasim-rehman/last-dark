// Arcade car physics on a sphere. Down is always toward the planet's core.
import { Vector3 } from 'three';
import { R, heightAt, normalAt, spires, roadDist, ROAD_HALF } from '../world/planet.js';

export const TOP = 54, BOOST = 88, GRAV = 40;
const n = new Vector3(), right = new Vector3(), t1 = new Vector3(), t2 = new Vector3(), ax = new Vector3();
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function makeCar(o) {
  return {
    id: '', name: '', color: 0, body: 0, bot: false, local: true,
    pos: new Vector3(0, R + 20, 0), vel: new Vector3(), fwd: new Vector3(0, 0, 1), up: new Vector3(0, 1, 0),
    input: { steer: 0, gas: 0, brake: 0, boost: false, hop: false, flare: false },
    state: 'runner', heat: 0, charge: 0.5, flame: 1, exposure: 0, shade: 0, burns: 0, wins: 0,
    steer: 0, grounded: false, hopT: 0, drift: 0, driftDir: 0, driftT: 0, boosting: false, air: 0,
    immune: 0, hitBy: null, hitAt: -99, diedAt: -99, reviveAt: 0, touchAt: {}, spin: 0, frozen: false,
    ...o,
  };
}

export function placeCar(c, dir, facing) {
  const h = heightAt(dir.x, dir.y, dir.z);
  c.pos.copy(dir).normalize().multiplyScalar(R + h + 0.4);
  c.up.copy(dir).normalize();
  c.fwd.copy(facing).addScaledVector(c.up, -facing.dot(c.up)).normalize();
  c.vel.set(0, 0, 0);
  c.steer = c.drift = c.driftT = c.hopT = c.air = 0;
}

/** Advance one car. `fx` receives {type, power} for sounds and particles. */
export function stepCar(c, dt, fx) {
  const I = c.input;
  const up = t1.copy(c.pos).normalize();
  const ux = up.x, uy = up.y, uz = up.z;
  normalAt(ux, uy, uz, n);
  const r0 = c.pos.length();
  const gap = r0 - R - heightAt(ux, uy, uz);
  const was = c.grounded;
  c.grounded = gap < 0.12 && c.hopT <= 0;
  c.hopT = Math.max(0, c.hopT - dt);

  // Face along the ground, or level out in the air.
  c.up.lerp(c.grounded ? n : up, 1 - Math.exp(-dt * (c.grounded ? 14 : 2.5))).normalize();
  c.fwd.addScaledVector(c.up, -c.fwd.dot(c.up)).normalize();

  const ember = c.state === 'ember';
  const speed = c.vel.length();
  c.steer += (clamp(I.steer, -1, 1) - c.steer) * (1 - Math.exp(-dt * 11));
  let vf = c.vel.dot(c.fwd);

  // Drift: hold hop while turning.
  if (c.grounded && I.hop && !c.drift && Math.abs(I.steer) > 0.25 && vf > 22) {
    c.drift = 1; c.driftDir = Math.sign(I.steer); c.driftT = 0;
  }
  let kick = 0;
  if (c.drift) {
    if (c.grounded) c.driftT += dt;
    if (!I.hop || vf < 12) {
      if (c.driftT > 0.55) { kick = Math.min(17, 5 + c.driftT * 7); fx?.('kick', kick); }
      c.drift = 0;
    }
  }

  const steer = c.drift ? c.driftDir * 0.62 + c.steer * 0.62 : c.steer;
  const bite = clamp(Math.abs(vf) / 14, 0, 1) * (1 - 0.42 * clamp((Math.abs(vf) - 30) / 60, 0, 1));
  const yaw = steer * (c.drift ? 2.5 : 2.05) * bite * (vf < -1 ? -1 : 1) * (c.grounded ? 1 : 0.7);
  c.fwd.applyAxisAngle(c.up, -yaw * dt);
  c.yaw = yaw;

  // Boost burns stored sunlight. Embers burn their own flame.
  const fuel = ember ? c.flame : c.charge;
  c.boosting = I.boost && fuel > (c.boosting ? 0 : 0.04) && c.state !== 'down' && !c.frozen;
  if (c.boosting) {
    if (ember) c.flame = Math.max(0, c.flame - 0.1 * dt);
    else c.charge = Math.max(0, c.charge - 0.27 * dt);
  }

  if (c.frozen) { c.vel.multiplyScalar(Math.exp(-dt * 6)); }
  const onRoad = Math.abs(roadDist(ux, uy, uz)) < ROAD_HALF;
  const max = c.boosting ? BOOST : TOP + (ember ? 7 : 0) + (onRoad ? 6 : 0);
  right.crossVectors(c.fwd, c.up);

  if (c.grounded) {
    c.air = 0;
    vf = c.vel.dot(c.fwd);
    let vs = c.vel.dot(right), vn = c.vel.dot(c.up);
    const gas = c.frozen ? 0 : I.gas || (c.boosting ? 1 : 0);
    if (gas > 0) {
      if (vf < max) vf = Math.min(max, vf + gas * dt * (c.boosting ? 85 : 46) * (vf < 0 ? 2 : 1.12 - vf / max));
    } else vf *= Math.exp(-dt * 0.55);
    if (vf > max) vf += (max - vf) * (1 - Math.exp(-dt * 1.7));
    if (I.brake && !c.frozen) vf = vf > 0 ? Math.max(0, vf - 78 * dt) : Math.max(-18, vf - 34 * dt);
    if (kick) vf = Math.max(vf, Math.min(vf + kick, max + 12));
    const grip = c.drift ? 1.9 : 8.5;
    const keep = Math.exp(-grip * dt);
    if (c.drift && vf < max) vf += Math.abs(vs) * (1 - keep) * 0.55;
    vs *= keep;
    c.vel.copy(c.fwd).multiplyScalar(vf).addScaledVector(right, vs).addScaledVector(c.up, vn);
    // Hills pull you down them.
    t2.copy(up).multiplyScalar(-GRAV * dt * 0.55);
    t2.addScaledVector(n, -t2.dot(n));
    c.vel.add(t2);
    if (I.hop && !c.hopHeld && !c.frozen) {
      c.vel.addScaledVector(up, 11.5); c.hopT = 0.16; c.grounded = false; fx?.('hop', 1);
    }
  } else {
    c.air += dt;
    c.vel.addScaledVector(up, -GRAV * dt);
    if (!c.frozen) {
      t2.copy(c.fwd).addScaledVector(up, -c.fwd.dot(up));
      if (speed < max) c.vel.addScaledVector(t2, dt * (c.boosting ? 34 : 12 * I.gas));
      else c.vel.multiplyScalar(Math.exp(-dt * 0.5));
      // A little air control: bend the flight path toward the nose.
      const h = c.vel.dot(up);
      c.vel.addScaledVector(up, -h);
      const sp = c.vel.length();
      c.vel.lerp(t2.normalize().multiplyScalar(sp), 1 - Math.exp(-dt * 1.4)).addScaledVector(up, h);
    }
  }
  c.hopHeld = I.hop;
  c.slip = c.grounded ? Math.abs(c.vel.dot(right)) : 0;

  c.pos.addScaledVector(c.vel, dt);

  // Ground contact.
  up.copy(c.pos).normalize();
  const g = R + heightAt(up.x, up.y, up.z);
  const alt = c.pos.length() - g;
  if (alt < 0 || (was && c.hopT <= 0 && alt < 0.6)) {
    normalAt(up.x, up.y, up.z, n);
    const vn = c.vel.dot(n);
    if (alt < 0 || vn < 6.5) {
      c.pos.copy(up).multiplyScalar(g);
      if (vn < 0 || was) c.vel.addScaledVector(n, -vn);
      if (vn < -9 && c.air > 0.25) fx?.('land', -vn);
      c.grounded = true;
    }
  }

  // Stones.
  for (const s of spires) {
    const d = s.d;
    if (up.x * d[0] + up.y * d[1] + up.z * d[2] < 0.9994) continue; // ~12 units
    ax.fromArray(d);
    const along = c.pos.dot(ax);
    const hgt = along - s.base;
    if (hgt > s.h) continue;
    t2.copy(c.pos).addScaledVector(ax, -along);
    const dist = t2.length(), rad = s.r * (1 - 0.45 * clamp(hgt / s.h, 0, 1)) + 1.7;
    if (dist < rad && dist > 1e-4) {
      t2.multiplyScalar(1 / dist);
      c.pos.addScaledVector(t2, rad - dist);
      const v = c.vel.dot(t2);
      if (v < 0) {
        c.vel.addScaledVector(t2, -v * 1.35);
        if (v < -12) fx?.('crash', -v);
      }
      t2.copy(c.pos).normalize();
      const floor = R + heightAt(t2.x, t2.y, t2.z);
      if (c.pos.length() < floor) c.pos.copy(t2).multiplyScalar(floor);
    }
  }
}

/** Resolve a against b, moving only a. Each owner runs this for its own cars. */
export function bumpCar(a, b, fx) {
  t1.subVectors(a.pos, b.pos);
  const d = t1.length();
  if (d > 4 || d < 1e-3) return false;
  t1.multiplyScalar(1 / d);
  a.pos.addScaledVector(t1, (4 - d) * 0.5);
  const v = t2.subVectors(a.vel, b.vel).dot(t1);
  if (v < 0) {
    const ram = b.boosting && !a.boosting ? 1.5 : a.boosting && !b.boosting ? 0.45 : 0.95;
    a.vel.addScaledVector(t1, -v * ram);
    if (v < -7) { a.vel.addScaledVector(a.up, Math.min(7, -v * 0.16)); fx?.('ram', -v); }
  }
  return true;
}
