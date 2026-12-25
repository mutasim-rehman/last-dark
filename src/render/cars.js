import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COMMON, U } from './glsl.js';

// Every car is built in code: smooth skins stretched over a few cross-sections, plus small parts.
// Parts: 0 paint, 1 trim, 2 glass, 3 head lamp, 4 tail lamp, 5 metal, 6 neon, 7 gloss black, 8 bone
const fin = (g, p, ao = 1, flat = true) => {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute('uv');
  if (flat) { g.deleteAttribute('normal'); g.computeVertexNormals(); }
  const n = g.attributes.position.count;
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(p), 1));
  g.setAttribute('aAO', new THREE.BufferAttribute(new Float32Array(n).fill(ao), 1));
  return g;
};
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const both = (f) => [f(1), f(-1)];
const GAP = 0.1; // air between tyre and arch

/** Read station rows ([z, ...numbers]) at any z, with a curve that never overshoots. */
function sampler(rows) {
  const n = rows.length, k = rows[0].length;
  const m = rows.map((r, i) => r.map((_, c) => {
    if (!c) return 0;
    const d0 = i > 0 ? (r[c] - rows[i - 1][c]) / (r[0] - rows[i - 1][0]) : null, d1 = i < n - 1 ? (rows[i + 1][c] - r[c]) / (rows[i + 1][0] - r[0]) : null;
    return d0 === null ? d1 : d1 === null ? d0 : d0 * d1 <= 0 ? 0 : (2 * d0 * d1) / (d0 + d1);
  }));
  return (z) => {
    let i = 0; while (i < n - 2 && z > rows[i + 1][0]) i++;
    const a = rows[i], b = rows[i + 1], h = b[0] - a[0], t = Math.min(1, Math.max(0, (z - a[0]) / h)), t2 = t * t, t3 = t2 * t, out = [z];
    for (let c = 1; c < k; c++) out.push((2 * t3 - 3 * t2 + 1) * a[c] + (t3 - 2 * t2 + t) * h * m[i][c] + (-2 * t3 + 3 * t2) * b[c] + (t3 - t2) * h * m[i + 1][c]);
    return out;
  };
}
/** Round the corners of an open outline, keeping both ends where they are. */
function round(pts, t) {
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) { const [a, b] = [pts[i], pts[i + 1]]; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], [b[0] + (a[0] - b[0]) * t, b[1] + (a[1] - b[1]) * t]); }
  out.push(pts.at(-1));
  return out;
}

// Half outlines, top centre to bottom centre. The other half is a mirror.
// Body row: [z, halfWidth, floor, shoulder, top, topInset, tuck, crown]
const BODY = { defs: [0, 0.95, 0.25, 0.6, 0.95, 0.86, 0.08, 0], mid: (p) => (p[2] + p[4]) / 2, h: (p) => p[4] - p[2],
  ctl: ([, w, y0, ys, y1, top, tuck, crown]) => [[0, y1 + crown], [w * top * 0.6, y1 + crown * (crown < 0 ? 1 : 0.8)], [w * top, y1], [w, ys],
    [w * (1 - tuck * 0.35), y0 + (ys - y0) * 0.36], [w * (1 - tuck), y0 + 0.03], [w * (1 - tuck) - 0.14, y0], [0, y0]] };
// Cabin row: [z, halfWidth, base, roof, topInset, crown]
const CABIN = { defs: [0, 0.7, 0.9, 1.3, 0.78, 0.03], mid: (p) => (p[2] + p[3]) / 2, h: (p) => p[3] - p[2],
  ctl: ([, w, y0, y1, top, crown]) => [[0, y1 + crown], [w * top * 0.6, y1 + crown * 0.8], [w * top, y1], [w, y0], [w * 0.96, y0 - 0.16], [0, y0 - 0.16]] };

/**
 * Stretch a smooth skin over the rows. arches: [{ z, r, x }] cut wheel openings and flare the metal round them.
 * partOf(s, z, nz, h) names the part for each strip of the outline (s counts from the top centre).
 */
function skin(rows, kind, { t = 0.2, step = 0.1, arches = [], flare = 0.07, cap = 1, partOf = () => 0, ao = () => 1 } = {}) {
  rows = rows.map((r) => kind.defs.map((d, i) => r[i] ?? d));
  const at = sampler(rows), z0 = rows[0][0], z1 = rows.at(-1)[0], n = Math.max(2, Math.round((z1 - z0) / step)), must = [];
  for (const a of arches) for (let i = 0; i <= 10; i++) { const z = a.z - (a.r + GAP) * Math.cos(Math.PI * i / 10); if (z > z0 + 0.03 && z < z1 - 0.03) must.push(z); }
  let zs = [];
  for (let i = 0; i <= n; i++) { const z = z0 + (z1 - z0) * i / n; if (!must.some((m) => Math.abs(m - z) < step * 0.45)) zs.push(z); }
  zs = zs.concat(must).sort((a, b) => a - b);
  const rings = zs.map((z) => [z, 1, z]);
  if (cap) { rings.unshift([z0 - 0.1 * cap, 0.5, z0], [z0 - 0.055 * cap, 0.86, z0]); rings.push([z1 + 0.055 * cap, 0.86, z1], [z1 + 0.1 * cap, 0.5, z1]); }
  const pos = [], occ = [], hs = []; let H = 0, M = 0;
  for (const [z, s, zq] of rings) {
    const p = at(zq), half = round(kind.ctl(p), t), cy = kind.mid(p); H = half.length; M = 2 * H - 2; hs.push(kind.h(p));
    for (let j = 0; j < M; j++) {
      const k = j < H ? j : M - j;
      let x = half[k][0] * (j < H ? 1 : -1) * s, y = cy + (half[k][1] - cy) * s, a = ao(k);
      for (const A of arches) {
        const Ra = A.r + GAP, dz = z - A.z, ax = Math.abs(x);
        if (Math.abs(dz) < Ra) {
          const ya = A.r + Math.sqrt(Ra * Ra - dz * dz), w = sstep(A.x - 0.36, A.x - 0.25, ax);
          if (y < ya && w > 0 && !(A.spat && k >= 5 && k <= 11)) { const lift = (ya - y) * w; y += lift; if (lift > 0.02) a = Math.min(a, k >= 9 ? 0.16 : k >= 7 ? 0.7 : 1); }
        }
        if (!A.spat && ax > p[1] * 0.72 && y > A.r * 0.6) {
          const f = 1 - Math.min(1, Math.max(0, (Math.hypot(dz, y - A.r) - Ra) / 0.3));
          x += Math.sign(x) * flare * f * f; if (f > 0.95) A.lip = Math.max(A.lip || 0, Math.abs(x));
        }
      }
      pos.push(x, y, z); occ.push(a);
    }
  }
  const R = rings.length, c0 = R * M, c1 = c0 + 1, tris = [];
  const mean = (i) => { let y = 0; for (let j = 0; j < M; j++) y += pos[(i * M + j) * 3 + 1]; return y / M; };
  pos.push(0, mean(0), rings[0][0] - 0.015 * cap, 0, mean(R - 1), rings[R - 1][0] + 0.015 * cap); occ.push(1, 1);
  const P = (i) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < M; j++) {
    const a = i * M + j, b = i * M + (j + 1) % M, c = a + M, d = b + M, s = j < H - 1 ? j : M - 1 - j;
    const pa = P(a), nrm = e1.subVectors(P(d), pa).cross(e2.subVectors(P(b), P(c))).normalize();
    const part = partOf(s, (rings[i][0] + rings[i + 1][0]) / 2, Math.abs(nrm.z), (hs[i] + hs[i + 1]) / 2);
    tris.push([a, c, b, part], [b, c, d, part]);
  }
  for (let j = 0; j < M; j++) { tris.push([c0, j, (j + 1) % M, partOf(0, z0, 1, 0)], [c1, (R - 1) * M + (j + 1) % M, (R - 1) * M + j, partOf(0, z1, 1, 0)]); }
  // Face everything outward, whatever order the rings came in.
  let vol = 0; for (const [a, b, c] of tris) vol += P(a).dot(e1.crossVectors(P(b), P(c)));
  if (vol < 0) for (const q of tris) { const k = q[1]; q[1] = q[2]; q[2] = k; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(tris.flatMap((q) => q.slice(0, 3))); g.computeVertexNormals();
  const N = g.attributes.normal.array, op = [], on = [], oa = [], oo = [];
  for (const q of tris) for (let v = 0; v < 3; v++) { const i = q[v]; op.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); on.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); oa.push(q[3]); oo.push(occ[i]); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(op, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(on, 3));
  out.setAttribute('aPart', new THREE.Float32BufferAttribute(oa, 1)); out.setAttribute('aAO', new THREE.Float32BufferAttribute(oo, 1));
  return out;
}

// --- small parts ---
const box = (w, h, d, x, y, z, p, rx = 0, rz = 0, ao = 1) => fin(new THREE.BoxGeometry(w, h, d).rotateX(rx).rotateZ(rz).translate(x, y, z), p, ao);
const tube = (r, len, x, y, z, p, axis = 'z', seg = 8) => { const g = new THREE.CylinderGeometry(r, r, len, seg); axis === 'z' ? g.rotateX(Math.PI / 2) : axis === 'x' ? g.rotateZ(Math.PI / 2) : g; return fin(g.translate(x, y, z), p, 1, false); };
const ball = (r, x, y, z, p, sz = 1) => fin(new THREE.SphereGeometry(r, 10, 7).scale(1, 1, sz).translate(x, y, z), p, 1, false);
const up = new THREE.Vector3(0, 1, 0);
function rod(a, b, r, p) { // a round bar between two points
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(r, r, d.length(), 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d.clone().normalize())); const m = A.add(B).multiplyScalar(0.5);
  return fin(g.translate(m.x, m.y, m.z), p, 1, false);
}
/** A curved guard over a bare wheel. */
const guard = (r, w, x, y, z, p, from = 20, to = 150) => fin(new THREE.CylinderGeometry(r, r, w, 12, 1, true, from * Math.PI / 180, (to - from) * Math.PI / 180).rotateZ(Math.PI / 2).translate(x, y, z), p, 1, false);
/** Dark liner round a wheel opening. */
const liners = (arches, p = 1) => arches.filter((A) => !A.spat).flatMap((A) => both((s) => fin(new THREE.TorusGeometry(A.r + GAP, 0.032, 4, 14, Math.PI).rotateY(Math.PI / 2).translate(s * ((A.lip || A.x + 0.2) - 0.012), A.r, A.z), p, 1, false)));

const bodyParts = (skirt) => (s) => (s >= 11 ? 1 : skirt && s >= 9 ? 7 : 0);
const bodyAO = (k) => (k >= 13 ? 0.3 : k >= 11 ? 0.55 : k >= 10 ? 0.8 : 1);
/** Glass with a painted roof, thick roof rails and dark pillars at the given z. */
const cabinParts = (roof, pillars = [], rail = roof, belt = 1) => (s, z, nz, h) => {
  if (s <= 3) return nz > 0.15 ? 2 : roof;
  if (s === 4) return rail;
  if (s === 5) return h < 0.14 ? rail : pillars.some((q) => Math.abs(z - q) < 0.055) ? 1 : 2;
  return s === 6 ? belt : 1;
};
const xs = (W) => (Array.isArray(W.x) ? W.x : [W.x, W.x]);
function shell(W, rows, { skirt = true, flare = 0.07, open = false, spat = false } = {}) {
  const X = xs(W), arches = open ? [] : [{ z: W.z[0], r: W.r[0], x: X[0] }, { z: W.z[1], r: W.r[1], x: X[1], spat }];
  const g = skin(rows, BODY, { arches, flare, partOf: bodyParts(skirt), ao: bodyAO });
  return [g, ...liners(arches)];
}
const cabin = (rows, roof, pillars, rail, belt) => skin(rows, CABIN, { t: 0.18, step: 0.12, cap: 0, partOf: cabinParts(roof, pillars, rail, belt) });

// --- wheels ---
const wheelCache = new Map();
function wheelGeo(spokes) {
  if (wheelCache.has(spokes)) return wheelCache.get(spokes);
  const V = (r, x) => new THREE.Vector2(r, x), q = Math.PI / 2;
  const g = [
    fin(new THREE.LatheGeometry([V(0.6, -0.37), V(0.88, -0.37), V(0.97, -0.29), V(1, -0.14), V(1, 0.14), V(0.97, 0.29), V(0.88, 0.37), V(0.6, 0.37)], 16).rotateZ(-q), 1, 1, false),
    fin(new THREE.CircleGeometry(0.62, 16).rotateY(q).translate(0.14, 0, 0), 1, 0.45),          // the dark dish behind the spokes
    fin(new THREE.CircleGeometry(0.46, 14).rotateY(q).translate(0.19, 0, 0), 5, 0.6),           // brake disc
    fin(new THREE.CircleGeometry(0.62, 12).rotateY(-q).translate(-0.37, 0, 0), 1, 0.3),
    fin(new THREE.TorusGeometry(0.615, 0.05, 4, 16).rotateY(q).translate(0.33, 0, 0), 5, 1, false),
    fin(new THREE.CylinderGeometry(0.11, 0.17, 0.12, 8).rotateZ(-q).translate(0.33, 0, 0), 5, 1, false),
    fin(new THREE.TorusGeometry(0.77, 0.022, 3, 18).rotateY(q).translate(0.365, 0, 0), 6, 1, false),
  ];
  const wide = spokes > 6 ? 0.07 : spokes > 5 ? 0.13 : 0.1;
  for (let i = 0; i < spokes; i++) g.push(fin(new THREE.BoxGeometry(0.06, 0.5, wide).translate(0.3, 0.36, 0).rotateX(i / spokes * Math.PI * 2), 5));
  const m = mergeGeometries(g); wheelCache.set(spokes, m); return m;
}
const spare = (r, x, y, z, flatOnRoof) => { const g = wheelGeo(6).clone(); flatOnRoof ? g.rotateZ(Math.PI / 2) : g.rotateY(-Math.PI / 2); return g.scale(r, flatOnRoof ? r * 0.5 : r, flatOnRoof ? r : r * 0.5).translate(x, y, z); };

// Forward is -z. look: lampH and lampT are [height, half thickness, inner x, outer x] of light bars
// painted on the nose (z < nose[0]) and tail (z > nose[1]); stripe is [offset from centre, half width, on].
const BODIES = [
  { // 0
    name: 'Wedge', note: 'Low, sharp and loud',
    W: { x: 0.85, z: [-1.38, 1.36], r: [0.43, 0.48], w: [0.5, 0.6], spokes: 5 },
    look: { lampH: [0.42, 0.028, 0.28, 0.82], lampT: [0.86, 0.03, 0, 0.9], nose: [-1.95, 2.18] },
    build: (W) => [
      ...shell(W, [[-2.32, 0.78, 0.24, 0.38, 0.46, 0.86, 0.06, 0], [-2.0, 0.93, 0.2, 0.44, 0.6, 0.86, 0.08, -0.04], [-1.38, 0.98, 0.18, 0.56, 0.93, 0.84, 0.08, -0.25],
        [-0.7, 0.96, 0.17, 0.58, 0.86, 0.84, 0.1, -0.1], [0.3, 0.97, 0.17, 0.62, 0.92, 0.84, 0.1, -0.02], [1.36, 1.0, 0.19, 0.68, 1.06, 0.84, 0.08, -0.06], [2.05, 0.97, 0.26, 0.72, 1.04, 0.86, 0.06, -0.02], [2.3, 0.9, 0.36, 0.72, 0.98, 0.86, 0.05, 0]]),
      cabin([[-1.2, 0.66, 0.6, 0.63], [-0.35, 0.76, 0.72, 1.22], [0.35, 0.74, 0.78, 1.26], [1.2, 0.66, 0.86, 1.08], [1.8, 0.56, 0.92, 0.96]], 0, [0.32]),
      box(1.7, 0.04, 0.5, 0, 0.2, -2.16, 7), ...both((s) => box(0.05, 0.2, 0.46, s * 1.0, 0.62, 0.62, 1, 0, 0, 0.5)),
      box(1.9, 0.05, 0.42, 0, 1.36, 2.08, 7, 0.1), ...both((s) => box(0.05, 0.32, 0.52, s * 0.95, 1.25, 2.08, 7)), ...both((s) => box(0.07, 0.32, 0.1, s * 0.5, 1.18, 2.02, 1)),
      box(1.3, 0.17, 0.16, 0, 0.47, 2.36, 7), ...both((s) => tube(0.075, 0.2, s * 0.2, 0.47, 2.4, 5)), ...both((s) => tube(0.05, 0.21, s * 0.2, 0.47, 2.4, 1)),
      ...both((s) => box(0.2, 0.08, 0.13, s * 0.86, 1.02, -0.5, 0)),
    ],
  },
  { // 1
    name: 'Rover', note: 'Bare wheels and a cage',
    W: { x: 1.12, z: [-1.35, 1.35], r: [0.62, 0.62], w: [0.62, 0.62], spokes: 6 },
    look: { lampH: [0.8, 0.05, 0.14, 0.4], lampT: [0.98, 0.04, 0.16, 0.44], nose: [-1.85, 1.85] },
    build: (W) => [
      ...shell(W, [[-1.95, 0.46, 0.58, 0.74, 0.86, 0.8, 0.1, 0.02], [-1.35, 0.6, 0.5, 0.8, 1.0, 0.8, 0.1, 0.03], [-0.5, 0.7, 0.46, 0.86, 1.1, 0.8, 0.12, 0.03],
        [0.5, 0.72, 0.46, 0.9, 1.14, 0.8, 0.12, 0.03], [1.35, 0.66, 0.52, 0.92, 1.18, 0.8, 0.1, 0.03], [1.9, 0.52, 0.64, 0.9, 1.08, 0.8, 0.08, 0.02]], { open: true }),
      cabin([[-0.95, 0.5, 0.98, 1.0], [-0.3, 0.56, 1.0, 1.5], [0.5, 0.54, 1.02, 1.54], [1.05, 0.44, 1.04, 1.16]], 7, [0.1]),
      // cage
      ...both((s) => rod([s * 0.6, 1.0, -1.0], [s * 0.6, 1.66, -0.32], 0.04, 5)), ...both((s) => rod([s * 0.6, 1.66, -0.32], [s * 0.6, 1.7, 0.7], 0.04, 5)), ...both((s) => rod([s * 0.6, 1.7, 0.7], [s * 0.56, 1.1, 1.5], 0.04, 5)),
      rod([-0.6, 1.66, -0.32], [0.6, 1.66, -0.32], 0.04, 5), rod([-0.6, 1.7, 0.7], [0.6, 1.7, 0.7], 0.04, 5), rod([-0.6, 1.7, 0.7], [0.6, 1.66, -0.32], 0.03, 5),
      box(1.0, 0.12, 0.1, 0, 1.78, -0.32, 3), box(1.08, 0.16, 0.08, 0, 1.78, -0.26, 1),
      // arms, guards, bull bar, spare
      ...W.z.flatMap((z) => both((s) => rod([s * 0.5, 0.66, z], [s * 0.98, 0.6, z], 0.05, 1))), ...W.z.flatMap((z) => both((s) => rod([s * 0.5, 0.84, z + 0.18], [s * 0.98, 0.64, z], 0.035, 5))),
      ...W.z.flatMap((z) => both((s) => guard(0.74, 0.5, s * W.x, 0.62, z, 0))), ...W.z.flatMap((z) => both((s) => guard(0.735, 0.5, s * W.x, 0.62, z, 1).scale(0.999, 0.999, 0.999))),
      ...both((s) => rod([s * 0.4, 0.62, -2.02], [s * 0.4, 0.98, -2.1], 0.035, 5)), rod([-0.5, 0.98, -2.1], [0.5, 0.98, -2.1], 0.035, 5), rod([-0.5, 0.64, -2.04], [0.5, 0.64, -2.04], 0.035, 5),
      spare(0.44, 0, 1.1, 2.0, false), ...both((s) => box(0.05, 0.05, 1.6, s * 0.74, 0.84, 0.1, 6)),
    ],
  },
  { // 2
    name: 'Hearse', note: 'Long, dark and patient',
    W: { x: 0.86, z: [-1.62, 1.5], r: [0.46, 0.5], w: [0.5, 0.54], spokes: 8 },
    look: { lampH: [0.64, 0.07, 0.5, 0.86], lampT: [0.5, 0.02, 0, 0.8], nose: [-2.5, 2.55] },
    build: (W) => [
      ...shell(W, [[-2.6, 0.8, 0.3, 0.52, 0.72, 0.9, 0.05, 0], [-2.35, 0.92, 0.26, 0.56, 0.86, 0.9, 0.06, 0.01], [-1.62, 0.97, 0.24, 0.6, 0.98, 0.88, 0.08, -0.03], [-0.6, 0.97, 0.23, 0.62, 0.98, 0.88, 0.1, 0],
        [1.0, 0.98, 0.23, 0.64, 1.0, 0.88, 0.1, 0], [1.5, 0.99, 0.24, 0.66, 1.04, 0.88, 0.08, 0], [2.35, 0.94, 0.3, 0.66, 1.0, 0.9, 0.06, 0], [2.6, 0.84, 0.38, 0.64, 0.94, 0.9, 0.05, 0]]),
      cabin([[-0.8, 0.8, 0.88, 0.92], [-0.1, 0.82, 0.9, 1.44], [1.6, 0.8, 0.92, 1.5], [2.3, 0.74, 0.92, 1.42], [2.52, 0.7, 0.92, 0.98]], 7, [0.6, 1.5]),
      box(0.52, 0.26, 0.86, 0, 1.08, -1.55, 7), ...[-0.28, 0, 0.28].map((z) => tube(0.11, 0.42, 0, 1.26, -1.55 + z, 5, 'x')), box(0.44, 0.1, 0.05, 0, 1.12, -1.99, 1),
      ...[-0.36, -0.24, -0.12, 0, 0.12, 0.24, 0.36].map((x) => box(0.045, 0.24, 0.05, x, 0.6, -2.71, 5)), box(1.5, 0.05, 0.1, 0, 0.36, -2.7, 5), box(1.5, 0.05, 0.1, 0, 0.42, 2.7, 5),
      ...both((s) => tube(0.028, 3.5, s * 1.0, 0.68, -0.05, 5)), ...both((s) => tube(0.026, 2.3, s * 0.52, 1.56, 0.85, 5)), ...both((s) => box(0.09, 0.4, 0.07, s * 0.8, 0.76, 2.67, 4)),
      ...both((s) => box(0.2, 0.08, 0.12, s * 0.9, 1.0, -0.6, 7)),
    ],
  },
  { // 3
    name: 'Comet', note: 'A canopy, a fin and a jet',
    W: { x: [0.87, 0.6], z: [-1.5, 1.4], r: [0.44, 0.44], w: [0.52, 0.5], spokes: 9 },
    look: { lampH: [0.52, 0.1, 0.7, 0.84], lampT: [0, 0, 0, 0], nose: [-2.0, 9], stripe: [0, 0.13, 1] },
    build: (W) => [
      ...shell(W, [[-2.5, 0.8, 0.2, 0.32, 0.42, 0.9, 0.04, -0.02], [-2.1, 0.96, 0.17, 0.42, 0.64, 0.86, 0.05, -0.18], [-1.5, 1.0, 0.16, 0.52, 0.96, 0.8, 0.06, -0.42], [-0.7, 0.98, 0.16, 0.52, 0.76, 0.84, 0.08, -0.12],
        [0.3, 0.96, 0.16, 0.56, 0.84, 0.84, 0.08, -0.04], [1.4, 0.92, 0.17, 0.58, 0.96, 0.86, 0.06, 0], [2.1, 0.74, 0.26, 0.58, 0.82, 0.84, 0.05, 0], [2.55, 0.46, 0.4, 0.6, 0.78, 0.84, 0.04, 0]], { flare: 0.05, spat: true }),
      cabin([[-1.05, 0.42, 0.5, 0.54, 0.7, 0.06], [-0.4, 0.52, 0.56, 1.12, 0.7, 0.06], [0.3, 0.5, 0.6, 1.14, 0.7, 0.06], [1.2, 0.34, 0.68, 0.9, 0.7, 0.05], [2.0, 0.16, 0.7, 0.78, 0.7, 0.03]], 0, [0.35], 0, 0),
      box(0.05, 0.62, 1.7, 0, 1.08, 1.62, 7, -0.22), ...both((s) => box(0.74, 0.04, 0.42, s * 0.66, 0.74, 2.3, 7, 0, s * 0.12)),
      tube(0.25, 0.34, 0, 0.6, 2.6, 5, 'z', 12), tube(0.21, 0.36, 0, 0.6, 2.6, 1, 'z', 12), fin(new THREE.CircleGeometry(0.2, 12).translate(0, 0.6, 2.785), 4),
      box(1.74, 0.04, 0.44, 0, 0.16, -2.42, 7), ...both((s) => box(0.16, 0.06, 0.1, s * 0.6, 1.0, -0.45, 7)), ...both((s) => box(0.05, 0.05, 1.3, s * 0.97, 0.34, -0.1, 6)),
    ],
  },
  { // 4
    name: 'Brute', note: 'All hood and bad manners',
    W: { x: 0.86, z: [-1.5, 1.42], r: [0.46, 0.52], w: [0.52, 0.68], spokes: 5 },
    look: { lampH: [0.68, 0.07, 0.46, 0.86], lampT: [0.86, 0.055, 0.26, 0.88], nose: [-2.4, 2.4], stripe: [0.2, 0.085, 1] },
    build: (W) => [
      ...shell(W, [[-2.45, 0.86, 0.34, 0.56, 0.74, 0.94, 0.04, 0], [-2.25, 0.95, 0.3, 0.6, 0.88, 0.94, 0.05, 0.01], [-1.5, 0.98, 0.27, 0.64, 1.0, 0.92, 0.06, 0.03], [-0.5, 0.98, 0.26, 0.66, 1.0, 0.92, 0.08, 0.03],
        [0.6, 0.98, 0.26, 0.68, 1.02, 0.92, 0.08, 0.02], [1.42, 1.0, 0.27, 0.72, 1.1, 0.92, 0.06, 0.02], [2.2, 0.97, 0.32, 0.74, 1.06, 0.94, 0.05, 0.01], [2.45, 0.88, 0.4, 0.74, 1.0, 0.94, 0.04, 0]], { skirt: false, flare: 0.09 }),
      cabin([[-0.4, 0.78, 0.92, 0.96], [0.3, 0.8, 0.94, 1.42], [1.0, 0.78, 0.96, 1.42], [2.0, 0.7, 0.98, 1.1], [2.3, 0.66, 0.98, 1.02]], 0, [0.95]),
      skin([[-1.75, 0.2, 0.98, 1.0, 1.06, 0.8, 0, 0.01], [-1.5, 0.27, 0.98, 1.06, 1.16, 0.8, 0, 0.01], [-0.75, 0.24, 0.98, 1.04, 1.1, 0.8, 0, 0.01]], BODY, { cap: 0.4, step: 0.2, partOf: () => 0 }),
      box(0.4, 0.07, 0.05, 0, 1.1, -1.79, 1), box(1.2, 0.16, 0.05, 0, 0.62, -2.545, 1), box(1.74, 0.05, 0.34, 0, 0.31, -2.42, 7),
      box(1.84, 0.06, 0.32, 0, 1.13, 2.4, 0, -0.38), ...both((s) => tube(0.075, 1.7, s * 0.99, 0.3, 0.05, 5)), ...both((s) => tube(0.05, 0.05, s * 0.99, 0.3, 0.92, 1)),
      ...both((s) => box(0.2, 0.08, 0.12, s * 0.9, 1.04, -0.2, 5)), box(1.5, 0.07, 0.08, 0, 0.46, 2.53, 5),
    ],
  },
  { // 5
    name: 'Pup', note: 'Small car, large opinions',
    W: { x: 0.85, z: [-1.3, 1.3], r: [0.46, 0.46], w: [0.5, 0.5], spokes: 6 },
    look: { lampH: [0, 0, 0, 0], lampT: [0, 0, 0, 0], nose: [-9, 9] },
    build: (W) => [
      ...shell(W, [[-2.1, 0.74, 0.34, 0.58, 0.74, 0.8, 0.05, 0.04], [-1.85, 0.9, 0.29, 0.62, 0.88, 0.8, 0.06, 0.06], [-1.3, 0.96, 0.26, 0.66, 1.0, 0.8, 0.08, 0.07], [-0.4, 0.97, 0.25, 0.68, 1.02, 0.8, 0.1, 0.05],
        [0.6, 0.97, 0.25, 0.7, 1.04, 0.8, 0.1, 0.05], [1.3, 0.97, 0.26, 0.72, 1.06, 0.8, 0.08, 0.05], [1.9, 0.92, 0.3, 0.72, 1.04, 0.8, 0.06, 0.04], [2.1, 0.8, 0.38, 0.7, 0.96, 0.8, 0.05, 0.03]], { flare: 0.09 }),
      cabin([[-1.0, 0.78, 0.92, 0.96, 0.8, 0.05], [-0.4, 0.82, 0.94, 1.56, 0.8, 0.06], [0.9, 0.82, 0.96, 1.62, 0.8, 0.06], [1.6, 0.78, 0.98, 1.5, 0.8, 0.05], [1.98, 0.72, 0.98, 1.04, 0.8, 0.04]], 8, [0.3, 1.2]),
      ...both((s) => ball(0.17, s * 0.6, 0.72, -2.0, 3, 0.7)), ...both((s) => fin(new THREE.TorusGeometry(0.18, 0.03, 4, 12).translate(s * 0.6, 0.72, -2.06), 5, 1, false)),
      ...both((s) => ball(0.12, s * 0.26, 0.62, -2.22, 3, 0.8)), ...both((s) => tube(0.13, 0.1, s * 0.26, 0.62, -2.17, 5)), box(0.9, 0.05, 0.08, 0, 0.44, -2.22, 5),
      ...both((s) => ball(0.11, s * 0.66, 0.84, 2.07, 4, 0.6)), box(1.3, 0.06, 0.1, 0, 0.44, 2.2, 5),
      ...both((s) => box(0.05, 0.05, 1.5, s * 0.56, 1.72, 0.55, 1)), ...[0, 0.55, 1.1].map((z) => box(1.2, 0.04, 0.05, 0, 1.76, z, 1)), ...[0, 1.1].flatMap((z) => both((s) => box(0.05, 0.1, 0.05, s * 0.56, 1.68, z, 1))),
      spare(0.42, 0, 1.94, 0.55, true), ...both((s) => box(0.2, 0.09, 0.12, s * 0.9, 1.06, -0.55, 8)),
    ],
  },
];
export const BODY_NAMES = BODIES.map((b) => b.name);
export const BODY_NOTES = BODIES.map((b) => b.note);
const cache = BODIES.map((b) => { let g; return () => (g ||= mergeGeometries(b.build(b.W))); });

const vtx = /* glsl */`
attribute float aPart,aAO; varying vec3 vW,vN,vL; flat varying float vP; varying float vAO,vUp;
void main(){ vP=aPart; vAO=aAO; vL=position; vUp=normal.y; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz;
  vN=normalize((vec4(normalMatrix*normal,0.)*viewMatrix).xyz); gl_Position=projectionMatrix*viewMatrix*w; }`;
const frag = /* glsl */`
${COMMON}
uniform vec3 uPaint,uStripe; uniform float uHeat,uFire,uBrake,uBoost,uGhost,uSelf,uShow; uniform vec4 uLampH,uLampT; uniform vec2 uNose;
varying vec3 vW,vN,vL; flat varying float vP; varying float vAO,vUp;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
// A light bar painted on the bodywork: [height, half thickness, inner x, outer x]
float bar(vec4 l){ float ax=abs(vL.x), wy=fwidth(vL.y)*.8+1e-4, wx=fwidth(vL.x)*.8+1e-4;
  return smoothstep(l.y+wy,l.y-wy,abs(vL.y-l.x))*smoothstep(l.z-wx,l.z+wx,ax)*smoothstep(l.w+wx,l.w-wx,ax); }
void main(){
  vec3 n=normalize(vN), V=normalize(cameraPosition-vW), r=reflect(-V,n);
  float p=vP, ao=vAO; bool paint=p<.5, trim=p>.5&&p<1.5, glass=p>1.5&&p<2.5, metal=p>4.5&&p<5.5, neon=p>5.5&&p<6.5, black=p>6.5&&p<7.5, bone=p>7.5;
  bool shiny=paint||black||bone||glass;
  vec3 base=paint?uPaint:glass?vec3(.02,.025,.035):metal?vec3(.42,.42,.46):black?vec3(.03,.032,.038):bone?vec3(.8,.76,.68):vec3(.05,.05,.055);
  if(paint&&uStripe.z>.5&&vUp>.3){ float w=fwidth(vL.x)+1e-4; base=mix(base,vec3(.84,.8,.72),smoothstep(uStripe.y+w,uStripe.y-w,abs(abs(vL.x)-uStripe.x))); }
  float hl=p>2.5&&p<3.5?1.:0., tl=p>3.5&&p<4.5?1.:0.;
  // Light bars sit in a thin black housing, so they read on any paint.
  float house=0.; const vec4 rim=vec4(0.,.022,-.022,.022);
  if(paint||black||bone){ if(vL.z<uNose.x){ hl=bar(uLampH); house=bar(uLampH+rim); } if(vL.z>uNose.y){ tl=bar(uLampT); house=max(house,bar(uLampT+rim)); } }
  base=mix(base,vec3(.015),max(house,max(hl,tl)));
  base=mix(base,vec3(.025,.02,.02),uFire*(paint||bone?.93:.6));
  vec3 glow=mix(vec3(5.,4.3,3.1),vec3(6.,1.2,.1),uFire)*hl+(vec3(3.4,.12,.07)*(.5+1.3*uBrake)+vec3(1.,.55,.2)*uBoost*4.)*tl;
  if(neon) glow=uPaint*1.7*(1.-uFire)+vec3(3.,.5,.05)*uFire;
  float nv=max(dot(n,V),0.), fres=pow(1.-nv,5.);
  float flake=paint?step(.84,h31(floor(vL*70.)))*(1.-max(hl,tl)):0.;
  if(uShow>.5){
    // The showroom: one warm key light, a cool back light, and soft boxes to reflect.
    vec3 Lk=normalize(vec3(.42,.8,.43)), Lb=normalize(vec3(-.65,.3,-.7));
    vec3 hemi=mix(vec3(.035,.04,.055),vec3(.30,.33,.40),n.y*.5+.5);
    vec3 c=base*(vec3(1.7,1.6,1.45)*max(dot(n,Lk),0.)+hemi+vec3(.25,.35,.6)*max(dot(n,Lb),0.))*ao;
    float az=atan(r.z,r.x);
    vec3 env=vec3(.02,.026,.04)+vec3(.10,.12,.16)*smoothstep(-.1,.5,r.y);
    env+=vec3(2.4,2.3,2.15)*smoothstep(.62,.78,r.y)*(.6+.4*smoothstep(.2,.9,sin(az*2.+1.)*.5+.5));
    env+=vec3(1.5,1.45,1.4)*smoothstep(.10,.16,r.y)*smoothstep(.30,.24,r.y)*smoothstep(.15,.6,sin(az*3.)*.5+.5);
    env+=uPaint*.5*smoothstep(-.05,-.6,r.y);
    float k=paint?fres*.7+.10:glass?fres+.2:black||bone?fres*.6+.07:metal?.55:fres*.1;
    c+=env*k*mix(.3,1.,ao);
    float rs=max(dot(r,Lk),0.);
    c+=vec3(4.)*pow(rs,160.)*(shiny?1.:.1);
    if(paint) c+=base*(pow(rs,8.)*.9+flake*pow(rs,3.)*2.);
    c+=vec3(.35,.5,.9)*pow(1.-nv,3.)*max(dot(n,Lb)+.3,0.)*.5;
    c+=glow*.5;
    gl_FragColor=vec4(pow(aces(c),vec3(1./2.2)),1.); return;
  }
  vec3 u=normalize(vW), s=sunDirAt(u);
  Lit L=light(vW,n,base,base*2.2,vec3(0.),ao);
  vec3 c=L.col+glow;
  // Reflections: horizon, sky, sun.
  float k=paint?fres*.55+.06:glass?fres+.12:black||bone?fres*.5+.05:metal?fres*.4+.16:fres*.2;
  float ry=dot(r,u); vec3 env=mix(vec3(.015,.05,.07)+vec3(.05,.35,.38)*exp(-abs(ry-.12)*9.),mix(vec3(1.7,.95,.5),vec3(.5,.32,.4),smoothstep(0.,.6,ry)),L.e);
  c+=env*k*(1.-uFire*.8)*mix(.3,1.,ao);
  float rs=max(dot(r,s),0.);
  c+=vec3(6.,3.6,1.8)*pow(rs,90.)*L.e*(shiny?1.:.2);
  if(paint) c+=base*vec3(2.4,1.7,1.1)*(pow(rs,9.)*.45+flake*pow(rs,4.)*1.5)*L.e*(1.-uFire);
  c+=uPaint*pow(1.-nv,3.)*(1.-L.e)*(uSelf*.16+.22)*(1.-uFire); // keeps rivals readable in the dark
  c+=rimLight(n,V,u,L.e,4.5)*(shiny?.9:.45)*(1.-uFire*.7);
  // Other lamps glint on the bodywork. The sun already has its own highlight above.
  Lit Lg=L; Lg.sun=vec3(0.); c+=shine(vW,n,paint?.24:glass?.1:metal?.32:black||bone?.3:.6,.05,Lg)*(1.-uFire*.8)*mix(.4,1.,ao);
  // Heat: metal goes red from the nose back.
  float h=uHeat*uHeat, nse=fbm(vL*3.);
  if(p<1.5||p>4.5) c+=vec3(3.4,.45,.04)*smoothstep(1.05-h*1.25,1.35-h*.9,nse+.35+(-vL.z)*.09)*h*(.8+.2*sin(uTime*14.));
  if(uFire>0.){ float cr=abs(fbm(vL*2.6+vec3(0.,-uTime*.35,0.))-.46);
    c+=mix(vec3(5.,.7,.06),vec3(7.,3.,.6),smoothstep(.03,.0,cr))*smoothstep(.085,.0,cr)*uFire*1.25; }
  if(uGhost>.5&&fract(uTime*9.)>.5) c+=vec3(.25,.7,1.3)*.6;
  gl_FragColor=vec4(fogIt(c,vW,L.e),1.);
}`;

export const PAINTS = ['#ff4d2e', '#ffb300', '#c8f031', '#19e0a4', '#22b8ff', '#7a6bff', '#ff4fa8', '#f4efe6'];

function tag(name, color) {
  const cv = document.createElement('canvas'); cv.width = 384; cv.height = 72;
  const x = cv.getContext('2d');
  x.font = '700 38px "Familjen Grotesk Variable", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 8; x.strokeStyle = 'rgba(4,8,14,.75)'; x.lineJoin = 'round';
  x.strokeText(name, 192, 36); x.fillStyle = color; x.fillText(name, 192, 36);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: true, depthWrite: false, sizeAttenuation: false }));
  s.scale.set(0.2, 0.0375, 1); s.renderOrder = 20;
  return s;
}

const m4 = new THREE.Matrix4(), rt = new THREE.Vector3(), bk = new THREE.Vector3(), upv = new THREE.Vector3();
export class CarView {
  /** show: true puts the car under showroom lights instead of the world's. */
  constructor(scene, car, self, show = false) {
    this.scene = scene; this.car = car; this.self = self;
    this.key = `${car.body}|${car.color}|${car.name}`;
    const i = BODIES[car.body] ? car.body : 0, B = BODIES[i], W = B.W, L = B.look;
    this.paint = new THREE.Color(PAINTS[car.color % PAINTS.length]);
    this.u = { ...U, uPaint: { value: this.paint }, uHeat: { value: 0 }, uFire: { value: 0 }, uBrake: { value: 0 }, uBoost: { value: 0 }, uGhost: { value: 0 }, uSelf: { value: self ? 1 : 2 }, uShow: { value: show ? 1 : 0 },
      uLampH: { value: new THREE.Vector4(...L.lampH) }, uLampT: { value: new THREE.Vector4(...L.lampT) }, uNose: { value: new THREE.Vector2(...L.nose) }, uStripe: { value: new THREE.Vector3(...(L.stripe || [0, 0, 0])) } };
    if (show) this.u.uShadow = { value: null }; // the shadow map belongs to the game's renderer
    const mat = this.mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: vtx, fragmentShader: frag });
    this.group = new THREE.Group();
    this.bodyMesh = new THREE.Mesh(cache[i](), mat);
    this.bodyMesh.layers.enable(1);
    this.group.add(this.bodyMesh);
    this.wheels = [];
    const geo = wheelGeo(W.spokes), X = xs(W);
    for (const [sx, k] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      const r = W.r[k], w = new THREE.Mesh(geo, mat); w.scale.set(sx * W.w[k], r, r); w.position.set(sx * X[k], r, W.z[k]); w.layers.enable(1);
      w.rotation.order = 'YXZ'; w.userData = { r, front: !k, y: r }; this.group.add(w); this.wheels.push(w);
    }
    this.group.traverse((o) => { o.frustumCulled = false; });
    if (!self) { this.tag = tag(car.name, '#' + this.paint.clone().lerp(new THREE.Color('#ffffff'), 0.35).getHexString()); scene.add(this.tag); }
    scene.add(this.group);
    this.fire = 0; this.lean = 0; this.pitch = 0; this.squash = 0; this.lastV = 0; this.up = new THREE.Vector3().copy(car.up);
  }
  update(dt, T, show = true) {
    const c = this.car, g = this.group, U0 = this.u;
    this.up.lerp(c.up, 1 - Math.exp(-dt * 12)).normalize();
    upv.copy(this.up);
    bk.copy(c.fwd).negate().addScaledVector(upv, c.fwd.dot(upv)).normalize();
    rt.crossVectors(upv, bk);
    m4.makeBasis(rt, upv, bk); g.quaternion.setFromRotationMatrix(m4);
    g.position.copy(c.shown ?? c.pos);
    const vf = c.vel.dot(c.fwd), acc = (vf - this.lastV) / Math.max(dt, 1e-3); this.lastV = vf;
    // The body rolls and dives a little; the wheels stay planted, so keep it inside the arches.
    this.lean += (Math.max(-0.1, Math.min(0.1, (c.yaw ?? 0) * vf * 0.0011 + (c.drift ? c.driftDir * 0.035 : 0))) - this.lean) * (1 - Math.exp(-dt * 8));
    this.pitch += (Math.max(-0.045, Math.min(0.055, acc * 0.0009)) - this.pitch) * (1 - Math.exp(-dt * 7));
    this.bodyMesh.rotation.set(this.pitch, 0, this.lean);
    if (c.grounded && this.air > 0.3) this.squash = -Math.min(0.11, this.air * 0.12);
    this.air = c.grounded ? 0 : (this.air ?? 0) + dt;
    this.squash += (0 - this.squash) * (1 - Math.exp(-dt * 9));
    this.bodyMesh.position.y = this.squash;
    this.spin = (this.spin ?? 0) - vf * dt;
    for (const w of this.wheels) {
      w.rotation.x = this.spin / w.userData.r;
      w.rotation.y = w.userData.front ? -(c.steer ?? 0) * 0.45 : 0;
      w.position.y = w.userData.y + (c.grounded ? 0 : -0.12);
    }
    const onFire = c.state !== 'runner';
    this.fire += ((onFire ? 1 : 0) - this.fire) * (1 - Math.exp(-dt * 6));
    U0.uFire.value = this.fire * (c.state === 'ember' ? 0.35 + 0.65 * c.flame : 1);
    U0.uHeat.value = c.state === 'runner' ? c.heat : 0;
    U0.uBrake.value = c.input.brake ? 1 : 0;
    U0.uBoost.value += ((c.boosting ? 1 : 0) - U0.uBoost.value) * 0.3;
    U0.uGhost.value = c.immune > T ? 1 : 0;
    if (this.tag) {
      this.tag.position.copy(g.position).addScaledVector(upv, 3.6);
      this.tag.material.color.set(onFire ? 0xff7a2a : 0xffffff);
      this.tag.material.opacity = c.state === 'down' ? 0.3 : 0.95;
      this.tag.visible = show;
    }
  }
  dispose() {
    this.scene.remove(this.group); this.mat.dispose();
    if (this.tag) { this.scene.remove(this.tag); this.tag.material.map.dispose(); this.tag.material.dispose(); }
  }
}
