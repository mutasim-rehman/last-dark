// Rules. Every client runs this for the cars it owns; the host also runs bots and ends rounds.
import { Vector3 } from 'three';
import { R, heightAt, wells, roadPoint, setWorld } from '../world/planet.js';
import { worldOf } from '../world/worlds.js';
import { Sky, shadeAt, T_END } from '../world/sun.js';
import { makeCar, placeCar, stepCar, bumpCar } from './car.js';
import { driveBot } from './bot.js';

export const FLARE_COST = 0.45, FLARE_R = 27, AURA = 19;
export const SWAP_IMMUNE = 3;
export const BOT_NAMES = ['Vesper', 'Moth', 'Lampblack', 'Wick', 'Nocturne', 'Sister Soot', 'Gloam', 'Old Cinder'];

const u = new Vector3(), v = new Vector3(), w = new Vector3();
const wellPos = wells.map(() => new Vector3());
const placeWells = () => wells.forEach((k, i) => wellPos[i].fromArray(k.d).multiplyScalar(R + heightAt(...k.d) + 1.6));
placeWells();

export class Match {
  /** now(): shared clock in seconds. emit(ev): tell other clients. */
  constructor({ now, emit = () => {}, on = () => {} }) {
    this.now = now; this.emit = emit; this.on = on;
    this.sky = new Sky(1);
    this.cars = new Map();
    this.round = { n: 0, seed: 1, startAt: Infinity };
    this.world = worldOf();
    this.isHost = true;
    this.wellAt = wells.map(() => -99);
    this.pulses = []; // live flares, for the renderer
    this.endHold = 0;
    this.frame = 0;
  }
  get T() { return this.round.lobby || this.round.startAt == null ? -Infinity : this.now() - this.round.startAt; }

  add(o) {
    const c = makeCar(o);
    c.shown = c.pos.clone();
    this.cars.set(c.id, c);
    return c;
  }
  remove(id) { this.cars.delete(id); }
  /** The sun's opening picks: one car in every five starts on fire. Bots go first. */
  pickFirst() {
    const pool = [...this.cars.values()].sort((a, b) => (b.bot - a.bot) || Math.random() - 0.5);
    return pool.length < 3 ? [] : pool.slice(0, Math.max(1, Math.round(pool.length / 5))).map((c) => c.id);
  }
  runners() { let k = 0; for (const c of this.cars.values()) if (c.state === 'runner') k++; return k; }

  setRound(r) {
    const fresh = !r.lobby && !r.endAt && (r.n !== this.round.n || r.seed !== this.round.seed);
    const nextW = worldOf(r.w);
    const worldChanged = nextW.id !== this.world.id;
    this.round = { ...r };
    if (worldChanged) {
      this.world = nextW;
      if (setWorld(this.world.id)) placeWells();
      this.sky.reset(r.seed || 1, this.world.rule);
      this.sky.update(Math.max(0, this.T));
    }
    if (!fresh) return;
    // The round says which world it is played on. Build it before anyone is placed.
    this.world = nextW;
    if (setWorld(this.world.id)) placeWells();
    this.sky.reset(r.seed, this.world.rule);
    this.sky.update(Math.max(0, this.T));
    this.wellAt.fill(-99);
    this.endHold = 0; this.lastOut = null;
    const late = this.T > 5;
    const ids = [...this.cars.keys()].sort();
    const first = new Set(late ? [] : r.first || []);
    for (const c of this.cars.values()) {
      if (c.local) this.spawn(c, ids.indexOf(c.id), ids.length, late || first.has(c.id));
      else if (!late) { c.state = first.has(c.id) ? 'ember' : 'runner'; c.burns = 0; c.lock = this.now() + 1; }
    }
    this.on('round', r);
  }

  spawn(c, i, count, late) {
    Object.assign(c, { heat: 0, charge: 0.5, flame: 1, burns: 0, hitBy: null, immune: 0, reviveAt: 0, state: 'runner', diedAt: -99, touchAt: {}, cookedAt: -9 });
    if (late) { c.state = 'ember'; this.toLight(c); return; }
    // A ring round the heart of the night, everyone facing the way it will run.
    this.sky.nightAt(0, u); this.sky.nightAt(4, w); w.sub(u).normalize();
    const a = i / Math.max(1, count) * Math.PI * 2;
    v.crossVectors(u, w);
    const rr = (15 + count * 1.6) / R;
    const d = u.clone().addScaledVector(w, Math.cos(a) * rr).addScaledVector(v, Math.sin(a) * rr).normalize();
    placeCar(c, d, w.clone());
  }

  /** Drop an ember just outside the dark, facing in. */
  toLight(c) {
    u.copy(c.pos).normalize();
    const { to, rad } = this.sky.darkGap(u);
    v.copy(u).addScaledVector(to, -u.dot(to));
    if (v.lengthSq() < 1e-6) v.set(to.y, -to.x, 0.1).addScaledVector(to, 0);
    v.addScaledVector(to, -v.dot(to)).normalize();
    const a = Math.max(0.02, rad) + 0.24;
    const d = to.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a)).normalize();
    placeCar(c, d, to.clone().sub(d));
    c.pos.addScaledVector(d, 14);
  }

  step(dt) {
    const T = this.T, live = T >= 0 && !this.round.endAt;
    this.frame++;
    this.sky.update(Math.max(0, T));
    for (const c of this.cars.values()) {
      if (!c.local) continue;
      c.frozen = T < 0;
      if (c.bot || c.auto) driveBot(c, this, dt);
      if (c.state === 'down') { // burning wreck
        c.input.gas = c.input.steer = 0; c.input.boost = c.input.hop = c.input.flare = false;
        c.vel.multiplyScalar(Math.exp(-dt * 1.5));
        if (T >= c.reviveAt) { c.state = 'ember'; c.flame = 1; this.toLight(c); this.on('rekindle', c); }
      }
      const fx = (type, p) => this.on('fx', { c, type, p });
      stepCar(c, dt, fx);
      for (const o of this.cars.values()) {
        if (o === c || o.state === 'down' || c.state === 'down') continue;
        if (Math.abs(o.pos.x - c.pos.x) > 5) continue;
        if (bumpCar(c, o, fx)) this.touch(c, o, T, live);
      }
      this.burn(c, dt, T, live);
      if (c.input.flare && !c.flareHeld && live) this.flare(c, T);
      c.flareHeld = c.input.flare;
    }
    for (let i = this.pulses.length; i--;) if (this.now() - this.pulses[i].at > 1.4) this.pulses.splice(i, 1);
    if (this.isHost) this.referee(dt, T);
  }

  burn(c, dt, T, live) {
    u.copy(c.pos).normalize();
    const e = this.sky.exposure(u);
    c.raw = e;
    if (e > 0.02) { if ((this.frame + c.id.length * 3 + c.id.charCodeAt(c.id.length - 1)) % 5 === 0) c.shade = shadeAt(this.sky, v.copy(c.pos).addScaledVector(u, 0.8)); }
    else c.shade = 0;
    const lit = c.shade ? e * 0.06 : e;
    c.exposure += (lit - c.exposure) * (1 - Math.exp(-dt * 9));
    if (!live) { if (this.round.endAt) c.heat = Math.max(0, c.heat - dt * 0.1); return; }

    if (c.state === 'runner') {
      c.charge = Math.min(1, c.charge + dt * (0.012 + c.exposure * 0.36 + (c.drift && c.grounded ? 0.05 : 0)));
      let d = c.exposure > 0.06 ? c.exposure * this.sky.power / this.world.rule.burn : c.shade ? -0.06 : -0.1;
      for (const o of this.cars.values()) { // embers cook you from close range
        if (o.state !== 'ember') continue;
        const k = 1 - o.pos.distanceTo(c.pos) / AURA;
        if (k > 0) { d += 0.1 + k * 0.4; c.hitBy = c.cookedBy = o.id; c.hitAt = c.cookedAt = T; }
      }
      if (c.immune > T) d = Math.min(0, d);
      c.heat = Math.max(0, c.heat + d * dt);
      wellPos.forEach((p, i) => {
        if (T - this.wellAt[i] > 14 && p.distanceToSquared(c.pos) < 16) {
          const ev = { k: 'well', i, id: c.id, t: T }; this.apply(ev); this.emit(ev);
          c.heat = Math.max(0, c.heat - 0.45); c.charge = Math.min(1, c.charge + 0.12);
        }
      });
      if (c.heat >= 1) {
        // Cooked at close range counts as a steal. Knocked into the light only counts as a burn.
        if (T - (c.cookedAt ?? -9) < 0.4) this.kill(c, c.cookedBy, true, T);
        else this.kill(c, T - c.hitAt < 5 ? c.hitBy : null, false, T);
      };
    } else if (c.state === 'ember') {
      c.flame = Math.min(1, c.flame + dt * (c.exposure > 0.15 ? c.exposure * 0.7 : -0.075));
      if (c.flame <= 0) { this.on('gutter', c); c.state = 'down'; c.reviveAt = T + 1.4; }
    }
  }

  /** c (ours) is touching o. */
  touch(c, o, T, live) {
    if (!live) return;
    c.hitBy = o.id; c.hitAt = T;
    if (c.state === 'runner' && o.state === 'ember' && c.immune < T && T - (c.touchAt[o.id] ?? -9) > 0.7) {
      c.touchAt[o.id] = T;
      c.heat += 0.45;
      this.on('sear', { c, o });
      if (c.heat >= 1) this.kill(c, o.id, true, T);
    }
  }

  kill(c, by, swap, T) {
    c.state = 'down'; c.reviveAt = T + 1.7; c.heat = 0;
    const ev = { k: 'die', id: c.id, by, sw: swap ? 1 : 0, t: T };
    this.apply(ev); this.emit(ev);
  }

  flare(c, T) {
    const ember = c.state === 'ember';
    if (c.state === 'down' || (ember ? c.flame < 0.4 : c.charge < FLARE_COST)) { this.on('dry', c); return; }
    if (ember) c.flame -= 0.35; else c.charge -= FLARE_COST;
    const ev = { k: 'flare', id: c.id, p: c.pos.toArray().map((x) => +x.toFixed(1)), t: T };
    this.apply(ev); this.emit(ev);
  }

  /** Apply an event from us or from the network. */
  apply(ev) {
    const c = this.cars.get(ev.id);
    if (ev.k === 'flare') {
      const p = new Vector3().fromArray(ev.p);
      this.pulses.push({ pos: p, at: this.now(), id: ev.id });
      for (const o of this.cars.values()) {
        if (!o.local || o.id === ev.id || o.state === 'down') continue;
        const d = o.pos.distanceTo(p);
        if (d > FLARE_R) continue;
        const k = 1 - d / FLARE_R * 0.6;
        w.subVectors(o.pos, p).normalize();
        o.vel.addScaledVector(w, 38 * k).addScaledVector(u.copy(o.pos).normalize(), 9 * k);
        o.hopT = 0.2; o.grounded = false;
        if (o.immune < this.T) { o.hitBy = ev.id; o.hitAt = this.T; if (o.state === 'runner') o.heat = Math.min(0.97, o.heat + 0.2 * k); }
        this.on('blasted', o);
      }
    } else if (ev.k === 'well') this.wellAt[ev.i] = ev.t;
    else if (ev.k === 'die' && c) {
      if (!c.local) { c.state = 'down'; c.lock = this.now() + 0.6; }
      c.diedAt = ev.t; this.lastOut = ev.id;
      const by = this.cars.get(ev.by);
      if (by && by.id !== ev.id) {
        by.burns++;
        if (ev.sw) { // steal their night
          by.state = 'runner'; by.lock = this.now() + 0.6;
          if (by.local) Object.assign(by, { heat: 0.25, charge: Math.max(by.charge, 0.6), immune: this.T + SWAP_IMMUNE });
        }
      }
    }
    this.on('event', ev);
  }

  // Host only: decide when the round is over.
  referee(dt, T) {
    if (this.round.endAt || T < 3 || this.cars.size < 2) return;
    const k = this.runners();
    this.endHold = k <= 1 ? this.endHold + dt : 0;
    if (this.endHold > 0.7 || T > T_END + 25) {
      let win = null;
      for (const c of this.cars.values()) if (c.state === 'runner') win = c.id;
      this.on('finish', { winner: win ?? this.lastOut, T });
    }
  }
}

export { wellPos, roadPoint };
