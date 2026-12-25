// The planet. Heights live in a cube-sphere grid that both the
// renderer and the physics read, so wheels touch exactly what you see.
import { rng, noise3, fbm, smooth } from './noise.js';
import { worldOf, DEFAULT_WORLD } from './worlds.js';

export const R = 360;
export const N = 224; // grid cells per cube face edge
const S = N + 1;
const Q = Math.PI / 4;

// Cube faces: [right, up, forward]
const FACES = [
  [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  [[0, 0, 1], [0, 1, 0], [-1, 0, 0]],
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  [[-1, 0, 0], [0, 1, 0], [0, 0, -1]],
];

export function gridDir(face, i, j, out) {
  const u = Math.tan((i / N * 2 - 1) * Q), v = Math.tan((j / N * 2 - 1) * Q);
  const [r, up, f] = FACES[face];
  const x = r[0] * u + up[0] * v + f[0];
  const y = r[1] * u + up[1] * v + f[1];
  const z = r[2] * u + up[2] * v + f[2];
  const l = 1 / Math.sqrt(x * x + y * y + z * z);
  out[0] = x * l; out[1] = y * l; out[2] = z * l;
  return out;
}

// The Meridian: an old causeway that rings the planet. Its axis is slightly tilted.
export const ROAD_AXIS = norm([0.22, 0.95, -0.21]);
export const ROAD_U = norm(cross(ROAD_AXIS, [0, 0, 1]));
export const ROAD_V = cross(ROAD_AXIS, ROAD_U);
export const ROAD_HALF = 9;

export function roadPoint(phi, lateral = 0) {
  const c = Math.cos(phi), s = Math.sin(phi), cl = Math.cos(lateral), sl = Math.sin(lateral);
  return [0, 1, 2].map((k) => (ROAD_U[k] * c + ROAD_V[k] * s) * cl + ROAD_AXIS[k] * sl);
}
export function roadPhi(x, y, z) {
  return Math.atan2(x * ROAD_V[0] + y * ROAD_V[1] + z * ROAD_V[2], x * ROAD_U[0] + y * ROAD_U[1] + z * ROAD_U[2]);
}
export const roadDist = (x, y, z) =>
  Math.asin(Math.max(-1, Math.min(1, x * ROAD_AXIS[0] + y * ROAD_AXIS[1] + z * ROAD_AXIS[2]))) * R;
const roadHeight = (phi) => 3 + 3.5 * Math.sin(phi * 3 + 1) + 2.5 * Math.sin(phi * 7) + 1.6 * Math.sin(phi * 13 + 2);

/** Which world is built right now. version changes on every rebuild, so the renderer can follow. */
export const world = { id: -1, version: 0 };
let L = null, rand = null; // the world's land recipe and its dice
const randDir = () => {
  const z = rand() * 2 - 1, a = rand() * Math.PI * 2, r = Math.sqrt(1 - z * z);
  return [r * Math.cos(a), z, r * Math.sin(a)];
};

/** Bowls punched into the ground: { d, rad, depth }. The renderer fills the deep ones with water. */
export const CRATERS = [];

function rawHeight(x0, y0, z0) {
  const x = x0 + L.shift[0], y = y0 + L.shift[1], z = z0 + L.shift[2]; // each world samples a different patch of noise
  let h = fbm(x * 2.2 + 5, y * 2.2, z * 2.2, 3) * L.swell;                       // swells
  const mask = smooth(-0.08, 0.28, noise3(x * 2.1 + 40, y * 2.1, z * 2.1));   // where the mountains are
  const ridge = 1 - Math.abs(fbm(x * 5 + 9, y * 5, z * 5 + 3, 3)) * 2.6;
  h += Math.max(0, ridge) ** 2 * L.ridge * mask;
  h += fbm(x * 20, y * 20, z * 20, 2) * L.grit * (0.35 + mask);
  // Dunes: long parallel waves, good for catching air.
  const dune = smooth(0.05, 0.3, noise3(x * 1.7 - 20, y * 1.7 + 8, z * 1.7)) * (1 - mask);
  const w = x * 34 + noise3(x * 5, y * 5, z * 5) * 5 + z * 18;
  h += (1 - Math.abs(Math.sin(w))) * L.dune * dune;
  for (const c of CRATERS) {
    const dot = x0 * c.d[0] + y0 * c.d[1] + z0 * c.d[2];
    if (dot < 0.97) continue;
    const t = Math.acos(Math.min(1, dot)) * R / c.rad;
    if (t < 1.6) {
      const bowl = t < 1 ? (t * t - 1) * c.depth : 0;
      const lip = Math.exp(-((t - 1) ** 2) * 14) * c.depth * 0.55;
      h = h * (1 - 0.6 * smooth(1.5, 0.7, t)) + bowl + lip;
    }
  }
  const rd = Math.abs(roadDist(x0, y0, z0));
  if (rd < 60) h += (roadHeight(roadPhi(x0, y0, z0)) - h) * smooth(60, ROAD_HALF + 2, rd);
  return h;
}

export const heights = FACES.map(() => new Float32Array(S * S));
// Spires: tall stones. By day their shadows are the only cover left.
export const spires = [];
// Cold wells: pickups that dump heat.
export const wells = Array.from({ length: 40 }, () => ({ d: [0, 1, 0] }));

/** Build a world in place. Everything that reads the planet sees the new one. Returns false if it was already built. */
export function setWorld(id) {
  const W = worldOf(id);
  if (world.id === W.id) return false;
  L = W.land; rand = rng(L.seed);
  CRATERS.length = 0;
  for (let guard = 0; CRATERS.length < L.craters && guard < 4000; guard++) {
    const d = randDir(), rad = 16 + rand() * rand() * 44;
    if (Math.abs(roadDist(...d)) < rad + 16) continue;
    if (CRATERS.some((c) => angle(c.d, d) * R < c.rad + rad + 6)) continue;
    CRATERS.push({ d, rad, depth: (3 + rad * 0.16) * L.pit });
  }
  const d = [0, 0, 0];
  for (let f = 0; f < 6; f++)
    for (let j = 0; j < S; j++)
      for (let i = 0; i < S; i++) {
        gridDir(f, i, j, d);
        heights[f][j * S + i] = rawHeight(d[0], d[1], d[2]);
      }
  spires.length = 0;
  const add = (d, h, r, kind) => {
    const g = heightAt(...d);
    spires.push({ d, h, r, kind, base: R + g, spin: rand() * 6.28 });
  };
  const free = (d, gap) => Math.abs(roadDist(...d)) > ROAD_HALF + 7 && !spires.some((s) => angle(s.d, d) * R < gap + s.r);
  for (let c = 0; c < L.clusters; c++) {
    const o = randDir(), n = 3 + (rand() * 5 | 0);
    for (let i = 0; i < n; i++) {
      const p = randDir(), spread = 0.05 + rand() * 0.11;
      const d = norm([o[0] + p[0] * spread, o[1] + p[1] * spread, o[2] + p[2] * spread]);
      if (free(d, 13)) add(d, (20 + rand() * rand() * 46) * L.tall, 2.6 + rand() * 2.8, 0);
    }
  }
  for (let i = 0; i < L.loners; i++) {
    const d = randDir();
    if (free(d, 24)) add(d, (12 + rand() * 24) * L.tall, 2 + rand() * 2, 0);
  }
  for (let i = 0; i < 14; i++) { // causeway gates come in pairs
    const phi = i / 14 * Math.PI * 2 + 0.1;
    add(roadPoint(phi, (ROAD_HALF + 3.2) / R), 21, 1.9, 1);
    add(roadPoint(phi, -(ROAD_HALF + 3.2) / R), 21, 1.9, 1);
  }
  for (let i = 0; i < wells.length; i++) wells[i].d = norm(roadPoint(i / wells.length * Math.PI * 2 + (rand() - 0.5) * 0.1, (rand() - 0.5) * 1.5));
  world.id = W.id; world.version++;
  return true;
}

/** Terrain height above R along a direction (need not be normalised). */
export function heightAt(x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  let f;
  if (ax >= ay && ax >= az) f = x > 0 ? 0 : 1;
  else if (ay >= az) f = y > 0 ? 2 : 3;
  else f = z > 0 ? 4 : 5;
  const [r, up, fw] = FACES[f];
  const w = 1 / (x * fw[0] + y * fw[1] + z * fw[2]);
  const u = (x * r[0] + y * r[1] + z * r[2]) * w, v = (x * up[0] + y * up[1] + z * up[2]) * w;
  const gi = Math.min(N - 1e-4, Math.max(0, (Math.atan(u) / Q + 1) * 0.5 * N));
  const gj = Math.min(N - 1e-4, Math.max(0, (Math.atan(v) / Q + 1) * 0.5 * N));
  const i = gi | 0, j = gj | 0, a = gi - i, b = gj - j, H = heights[f], k = j * S + i;
  // Same diagonal split as the mesh triangles.
  return a + b < 1
    ? H[k] + (H[k + 1] - H[k]) * a + (H[k + S] - H[k]) * b
    : H[k + S + 1] + (H[k + S] - H[k + S + 1]) * (1 - a) + (H[k + 1] - H[k + S + 1]) * (1 - b);
}

/** Where a direction lands on the grid: [face, i, j], not rounded. */
export function gridAt(x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  let f;
  if (ax >= ay && ax >= az) f = x > 0 ? 0 : 1;
  else if (ay >= az) f = y > 0 ? 2 : 3;
  else f = z > 0 ? 4 : 5;
  const [r, up, fw] = FACES[f];
  const w = 1 / (x * fw[0] + y * fw[1] + z * fw[2]);
  const u = (x * r[0] + y * r[1] + z * r[2]) * w, v = (x * up[0] + y * up[1] + z * up[2]) * w;
  return [f, (Math.atan(u) / Q + 1) * 0.5 * N, (Math.atan(v) / Q + 1) * 0.5 * N];
}

/** Surface normal at a unit direction. Writes into `out` (needs .set). */
export function normalAt(x, y, z, out, e = 1.6) {
  // tangent basis
  let tx, ty, tz;
  if (Math.abs(y) < 0.9) { tx = z; ty = 0; tz = -x; } else { tx = 0; ty = -z; tz = y; }
  let l = 1 / Math.hypot(tx, ty, tz); tx *= l; ty *= l; tz *= l;
  const bx = y * tz - z * ty, by = z * tx - x * tz, bz = x * ty - y * tx;
  const k = e / R;
  const dt = (heightAt(x + tx * k, y + ty * k, z + tz * k) - heightAt(x - tx * k, y - ty * k, z - tz * k)) / (2 * e);
  const db = (heightAt(x + bx * k, y + by * k, z + bz * k) - heightAt(x - bx * k, y - by * k, z - bz * k)) / (2 * e);
  const nx = x - tx * dt - bx * db, ny = y - ty * dt - by * db, nz = z - tz * dt - bz * db;
  l = 1 / Math.hypot(nx, ny, nz);
  return out.set(nx * l, ny * l, nz * l);
}

export function angle(a, b) {
  return Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
}
export function norm(a) { const l = 1 / Math.hypot(...a); return [a[0] * l, a[1] * l, a[2] * l]; }
export function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

setWorld(DEFAULT_WORLD);
