// The sun, the night and the eclipse. Everything is a pure function of (seed, round time),
// so clients agree on where the dark is without sending a byte.
import { Vector3 } from 'three';
import { R, roadPoint, heightAt, spires } from './planet.js';
import { rng, smooth } from './noise.js';
import { worldOf } from './worlds.js';

export const T_ECLIPSE = 92;   // the moon's shadow lands
export const T_COLLAPSE = 116; // the night is gone
export const T_END = 162;      // the last shadow closes
const DEG = Math.PI / 180;

const mix = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class Sky {
  constructor(seed = 1) {
    this.night = new Vector3(); this.umbra = new Vector3();
    this.reset(seed);
    this.update(0);
  }
  /** rule: the world's difficulty (see worlds.js). Clients must agree on it, so it travels with the round. */
  reset(seed, rule = worldOf().rule) {
    const r = rng(seed * 7919 + 13);
    this.rule = rule;
    this.seed = seed;
    this.phi0 = r() * Math.PI * 2;
    this.dir = r() < 0.5 ? -1 : 1;
    this.wob = [r() * 6.28, r() * 6.28];
  }
  // Angle travelled along the Meridian by time T. Speed ramps from 0.036 to 0.085 rad/s.
  travel(T) {
    const t = clamp(T, 0, 100), a = 0.036, b = 0.085;
    return (a * T + (b - a) * (t * t / 200) + (T > 100 ? (b - a) * (T - 100) : 0)) * this.rule.pace;
  }
  nightAt(T, out) {
    const lat = 0.24 * Math.sin(T * 0.05 + this.wob[0]) * smooth(0, 20, T);
    return out.fromArray(roadPoint(this.phi0 + this.dir * this.travel(T), lat));
  }
  umbraAt(T, out) {
    // Starts 42 degrees ahead of the night, drifts slower than it.
    const phi = this.travel(T_ECLIPSE) + 42 * DEG + 0.076 * (T - T_ECLIPSE);
    const lat0 = 0.24 * Math.sin(T_ECLIPSE * 0.05 + this.wob[0]);
    const lat = lat0 + 0.34 * (Math.sin((T - T_ECLIPSE) * 0.09 + this.wob[1]) - Math.sin(this.wob[1]));
    return out.fromArray(roadPoint(this.phi0 + this.dir * phi, lat));
  }
  update(T) {
    this.T = T;
    const t = Math.max(0, T);
    this.nightAt(t, this.night);
    this.umbraAt(Math.max(t, T_ECLIPSE), this.umbra);
    this.nightA = (t < T_ECLIPSE
      ? mix(this.rule.night[0], this.rule.night[1], Math.pow(t / T_ECLIPSE, 0.7))
      : mix(this.rule.night[1], -14, smooth(T_ECLIPSE, T_COLLAPSE, t))) * DEG;
    this.umbraA = t < T_ECLIPSE - 6 ? -0.2
      : mix(15.5, 3.2, smooth(T_ECLIPSE + 14, T_END - 8, t)) * this.rule.umbra * DEG * smooth(T_ECLIPSE - 6, T_ECLIPSE + 1, t)
        - 0.12 * smooth(T_END - 7, T_END, t);
    this.softN = 11 * DEG;
    this.softU = 3.4 * DEG;
    this.power = mix(0.85, 1.45, smooth(0, T_END, t));
    this.phase = t < T_ECLIPSE - 6 ? 0 : t < T_COLLAPSE ? 1 : 2;
    return this;
  }
  /** 0 in full dark, 1 in open day. `u` is a unit direction. */
  exposure(u) {
    const a = Math.acos(clamp(u.dot(this.night), -1, 1)) - this.nightA;
    const b = Math.acos(clamp(u.dot(this.umbra), -1, 1)) - this.umbraA;
    const e1 = smooth(0, this.softN, a);
    const e2 = this.umbraA < -0.15 ? 1 : smooth(0, this.softU, b);
    return Math.min(e1, e2);
  }
  /** Angular distance in units to the closest dark, negative inside it. */
  darkGap(u) {
    const a = (Math.acos(clamp(u.dot(this.night), -1, 1)) - this.nightA) * R;
    const b = (Math.acos(clamp(u.dot(this.umbra), -1, 1)) - this.umbraA) * R;
    const n = this.nightA < 0.04 ? 1e4 : a, m = this.umbraA < 0.01 ? 1e4 : b;
    return n < m ? { gap: n, to: this.night, rad: this.nightA } : { gap: m, to: this.umbra, rad: this.umbraA };
  }
  /** Direction to the sun as seen from unit direction `u`. The swollen sun wraps round the planet. */
  sunDir(u, out) {
    const th = Math.acos(clamp(u.dot(this.night), -1, 1));
    const el = clamp((th - this.nightA) / (Math.PI - this.nightA), -0.35, 1) * Math.PI / 2;
    out.copy(u).multiplyScalar(u.dot(this.night)).sub(this.night);
    if (out.lengthSq() < 1e-8) out.set(u.y, -u.x, 0.01);
    out.normalize().multiplyScalar(Math.cos(el)).addScaledVector(u, Math.sin(el));
    return out;
  }
}

const sd = new Vector3(), ud = new Vector3(), pt = new Vector3(), q = new Vector3();
/** 1 if a stone or a hill blocks the sun at world position p, else 0. */
export function shadeAt(sky, p) {
  ud.copy(p).normalize();
  sky.sunDir(ud, sd);
  if (sd.dot(ud) <= 0) return 1;
  // Hills: march up to 150 units.
  for (let s = 5; s < 150; s *= 1.35) {
    pt.copy(p).addScaledVector(sd, s).addScaledVector(ud, 1);
    if (pt.length() < R + heightAt(pt.x, pt.y, pt.z)) return 1;
  }
  // Stones: closest approach between the sun ray and each stone's axis.
  for (const s of spires) {
    const ax = s.d;
    const dx = ax[0] * s.base - p.x, dy = ax[1] * s.base - p.y, dz = ax[2] * s.base - p.z;
    if (dx * dx + dy * dy + dz * dz > 48400) continue;
    const along = dx * sd.x + dy * sd.y + dz * sd.z;
    if (along < -s.r) continue;
    // Solve for ray param where horizontal distance to the axis is smallest.
    const sa = sd.x * ax[0] + sd.y * ax[1] + sd.z * ax[2];
    const da = dx * ax[0] + dy * ax[1] + dz * ax[2];
    const den = 1 - sa * sa;
    if (den < 1e-3) continue;
    const t = (along - da * sa) / den;
    if (t < 0) continue;
    const up = t * sa - da; // height on the stone
    if (up < -4 || up > s.h) continue;
    q.set(sd.x * t - dx - ax[0] * up, sd.y * t - dy - ax[1] * up, sd.z * t - dz - ax[2] * up);
    const rad = s.r * (1 - 0.45 * Math.max(0, up) / s.h) + 0.5;
    if (q.lengthSq() < rad * rad) return 1;
  }
  return 0;
}
