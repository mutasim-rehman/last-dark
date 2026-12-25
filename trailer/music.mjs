// The trailer's music, made from arithmetic. No samples and no outside tools.
//   node trailer/music.mjs <out.wav> [seconds the burn happens at]
// 120 beats a minute in D minor, so a beat is half a second and every cut in film.mjs lands on one.
import { writeFileSync } from 'node:fs';

const SR = 48000, LEN = 38, N = SR * LEN, TAU = Math.PI * 2;
const dry = [new Float32Array(N), new Float32Array(N)], wet = [new Float32Array(N), new Float32Array(N)];
let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
const hz = (semi) => 440 * 2 ** ((semi - 69) / 12); // MIDI note number to frequency
/** Add one voice: fn(seconds since start, sample index) returns a sample. */
function add(t0, dur, fn, { gain = 1, pan = 0, send = 0 } = {}) {
  const a = Math.max(0, Math.round(t0 * SR)), b = Math.min(N, Math.round((t0 + dur) * SR)), l = gain * Math.cos((pan + 1) * Math.PI / 4), r = gain * Math.sin((pan + 1) * Math.PI / 4);
  for (let i = a; i < b; i++) { const v = fn((i - a) / SR, i); dry[0][i] += v * l; dry[1][i] += v * r; if (send) { wet[0][i] += v * l * send; wet[1][i] += v * r * send; } }
}
const env = (t, a, d) => Math.min(1, t / a) * Math.exp(-Math.max(0, t - a) / d);
/** One-pole filters, made fresh for each voice. */
const lowpass = (cut) => { let y = 0; const k = 1 - Math.exp(-TAU * cut / SR); return (x) => (y += (x - y) * k); };
const highpass = (cut) => { const lp = lowpass(cut); return (x) => x - lp(x); };

const kick = (t, g = 1) => add(t, 0.5, (x) => Math.sin(TAU * (44 * x + (95 / 22) * (1 - Math.exp(-x * 22)))) * Math.exp(-x / 0.17) + (x < 0.004 ? 0.4 * (1 - x / 0.004) : 0), { gain: 0.95 * g });
const thump = (t, g = 1) => { kick(t, 0.55 * g); kick(t + 0.19, 0.4 * g); }; // a heartbeat
const snare = (t, g = 1) => { const hp = highpass(1400); add(t, 0.3, (x) => hp(rnd()) * Math.exp(-x / 0.07) * 0.8 + Math.sin(TAU * 185 * x) * Math.exp(-x / 0.05) * 0.5, { gain: 0.42 * g, send: 0.5 }); };
const hat = (t, g = 1, pan = 0.25) => { const hp = highpass(7000); add(t, 0.08, (x) => hp(rnd()) * Math.exp(-x / 0.018), { gain: 0.2 * g, pan }); };
const tick = (t, g = 1, pan = 0) => add(t, 0.05, (x) => Math.sin(TAU * 2400 * x) * Math.exp(-x / 0.006), { gain: 0.22 * g, pan, send: 0.6 });
function bass(t, dur, note, g = 1) {
  const f = hz(note), lp = lowpass(520);
  add(t, dur, (x) => { let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin(TAU * f * h * x) / h; return lp(v) * env(x, 0.006, dur * 0.55); }, { gain: 0.34 * g });
}
function pluck(t, note, g = 1, pan = 0) {
  const f = hz(note);
  for (const [dt, k, p] of [[0, 1, pan], [0.375, 0.34, -pan], [0.75, 0.14, pan]]) // the note and two echoes
    add(t + dt, 0.5, (x) => (Math.asin(Math.sin(TAU * f * x)) * 0.6 + Math.sin(TAU * f * 2 * x) * 0.16) * env(x, 0.003, 0.11), { gain: 0.17 * g * k, pan: p, send: 0.5 });
}
function pad(t, dur, notes, g = 1, attack = 1.2, release = 1.2) {
  notes.forEach((n, j) => { const f = hz(n), lp = lowpass(1500);
    add(t, dur + release, (x) => { const e = Math.min(1, x / attack) * (x > dur ? Math.max(0, 1 - (x - dur) / release) : 1); let v = 0; for (const d of [-0.004, 0, 0.005]) { const p = TAU * f * (1 + d) * x; v += Math.sin(p) + 0.35 * Math.sin(2 * p) + 0.18 * Math.sin(3 * p); } return lp(v) * e * e * (0.85 + 0.15 * Math.sin(TAU * 0.3 * x + j)); }, { gain: 0.045 * g, pan: (j % 2 ? 0.5 : -0.5), send: 0.7 }); });
}
const drone = (t, dur, g = 1) => add(t, dur, (x) => { const e = Math.min(1, x / 2.5) * Math.min(1, (dur - x) / 1.5); return Math.tanh(1.6 * (Math.sin(TAU * hz(26) * x) + 0.5 * Math.sin(TAU * hz(38) * x + Math.sin(TAU * 0.11 * x)) + 0.16 * Math.sin(TAU * hz(45) * x))) * e * (0.8 + 0.2 * Math.sin(TAU * 0.07 * x)); }, { gain: 0.2 * g });
function riser(t, dur, g = 1) {
  let ph = 0; const lp = lowpass(6000);
  add(t, dur, (x) => { const k = x / dur, f = 180 * 2 ** (k * 3.2); ph += TAU * f / SR; return (Math.sin(ph) * 0.35 + lp(rnd()) * 0.5 * k) * k * k; }, { gain: 0.3 * g, send: 0.5 });
}
const swell = (t, dur, g = 1) => { const hp = highpass(2500); add(t - dur, dur, (x) => hp(rnd()) * (x / dur) ** 3, { gain: 0.28 * g, send: 0.6 }); }; // a breath in before a cut
function boom(t, g = 1) {
  const lp = lowpass(900);
  add(t, 3, (x) => Math.sin(TAU * (30 * x + (55 / 5) * (1 - Math.exp(-x * 5)))) * Math.exp(-x / 0.9) + lp(rnd()) * Math.exp(-x / 0.35) * 0.6, { gain: 0.7 * g, send: 0.35 });
}
const crash = (t, g = 1) => { const hp = highpass(3500); add(t, 3, (x) => hp(rnd()) * Math.exp(-x / 0.8), { gain: 0.22 * g, send: 0.7 }); };

// ---------- the score ----------
const BURN = +(process.argv[3] ?? 14.6);
const D = 38, Bb = 34, C = 36; // bass notes
const BARS = { Dm: [D, [62, 65, 69, 74]], Bb: [Bb, [58, 62, 65, 70]], C: [C, [60, 64, 67, 72]] };

drone(0, 38, 1);
boom(0.05, 0.5);
for (const t of [2, 4, 5, 6, 7, 7.5]) thump(t, 0.9);
pad(3.5, 4.5, [50, 57, 62, 65], 0.9, 2.5, 0.6);
riser(6, 2, 0.8); swell(8, 0.9);

// 8 to 26: the chase. Kick on every beat, snare on two and four, the bass in eighths, the arpeggio in sixteenths.
const chords = ['Dm', 'Dm', 'Bb', 'C', 'Dm', 'Dm', 'Bb', 'C', 'Dm'];
boom(8, 0.75); crash(8, 0.8);
chords.forEach((name, bar) => {
  const t = 8 + bar * 2, [root, tones] = BARS[name];
  for (let q = 0; q < 4; q++) { kick(t + q * 0.5); if (q % 2) snare(t + q * 0.5); hat(t + q * 0.5 + 0.25, 1, q % 2 ? 0.3 : -0.3); if (bar >= 2) hat(t + q * 0.5 + 0.125, 0.45, 0.1); }
  for (let e = 0; e < 8; e++) bass(t + e * 0.25, 0.22, root + (e === 6 ? 12 : 0), e % 2 ? 0.8 : 1);
  if (t >= 10) for (let s = 0; s < 16; s++) { const up = [0, 1, 2, 3, 2, 1, 2, 3][s % 8]; pluck(t + s * 0.125, tones[up] + (t >= 16 && s % 4 === 3 ? 12 : 0), t >= 16 ? 1 : 0.8, s % 2 ? 0.45 : -0.45); }
  pad(t, 2, tones.map((n) => n - 12), 0.55, 0.3, 0.4);
});
boom(BURN, 0.9); crash(BURN, 0.5);        // the sun takes a car
swell(16, 0.5, 0.7); crash(16, 0.5);
for (const t of [20, 21.5, 23, 24.5]) { swell(t, 0.3, 0.6); boom(t, 0.42); }   // three worlds, six cars

// 26 to 32: the eclipse. The drums stop, a clock speeds up and everything rises.
pad(26, 6, [50, 57, 62, 65, 69], 1.1, 1.5, 0.3);
for (const t of [26, 28, 30, 31, 31.5]) thump(t, 1);
for (let t = 26; t < 29; t += 0.5) tick(t, 0.8, -0.3);
for (let t = 29; t < 31; t += 0.25) tick(t, 0.9, 0.3);
for (let t = 31; t < 32; t += 0.125) tick(t, 1, 0);
riser(28, 4, 1.2); swell(32, 1.2, 1.1);

// 32: the title.
boom(32, 1.1); crash(32, 1);
pad(32, 4.2, [38, 45, 50, 57, 62, 65, 69], 1.5, 0.02, 1.8);
[62, 69, 74, 77].forEach((n, i) => pluck(32 + i * 0.5, n, 1.1, i % 2 ? 0.4 : -0.4));
[74, 69, 65, 62].forEach((n, i) => pluck(34 + i * 0.5, n, 0.8, i % 2 ? -0.4 : 0.4));

// ---------- a small room, then the master ----------
for (let c = 0; c < 2; c++) { // four echo loops and two smears give the wet bus a sense of space
  const x = wet[c], out = new Float32Array(N);
  for (const [ms, fb] of [[29.7, 0.8], [37.1, 0.78], [41.1, 0.76], [43.7, 0.74]]) { const d = Math.round((ms + c * 1.3) * SR / 1000), buf = new Float32Array(N); const damp = lowpass(4200); for (let i = 0; i < N; i++) { buf[i] = x[i] + (i >= d ? damp(buf[i - d]) * fb : 0); out[i] += buf[i] * 0.25; } }
  for (const ms of [5, 1.7]) { const d = Math.round(ms * SR / 1000), buf = new Float32Array(N); for (let i = 0; i < N; i++) { const z = i >= d ? buf[i - d] : 0; buf[i] = out[i] + z * 0.5; out[i] = z - out[i] * 0.5; } }
  for (let i = 0; i < N; i++) dry[c][i] += out[i] * 0.55;
}
let peak = 0;
for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) {
  const t = i / SR, fade = Math.min(1, t / 0.4) * Math.min(1, Math.max(0, (LEN - t) / 1.6));
  dry[c][i] = Math.tanh(dry[c][i] * 0.8) * fade; peak = Math.max(peak, Math.abs(dry[c][i]));
}
const pcm = Buffer.alloc(44 + N * 4);
pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + N * 4, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(2, 22);
pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 4, 28); pcm.writeUInt16LE(4, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) for (let c = 0; c < 2; c++) pcm.writeInt16LE(Math.round((dry[c][i] / peak) * 0.89 * 32767), 44 + i * 4 + c * 2);
writeFileSync(process.argv[2], pcm);
console.log(`${process.argv[2]}: ${LEN}s, burn hit at ${BURN}s`);
