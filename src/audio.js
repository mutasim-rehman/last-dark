// Every sound is synthesised here. No samples.
const N = (m) => 440 * 2 ** ((m - 69) / 12);
export class Sound {
  constructor() { this.on = false; this.muted = false; try { this.muted = localStorage.getItem('ld-mute') === '1'; } catch { /* private window */ } }
  start() {
    if (this.on) { this.x.resume(); return; }
    const x = (this.x = new AudioContext()); this.on = true;
    const comp = x.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5;
    this.out = x.createGain(); this.out.gain.value = this.muted ? 0 : 0.85; this.out.connect(comp).connect(x.destination);
    const len = x.sampleRate * 2, buf = (this.noise = x.createBuffer(1, len, x.sampleRate)), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const ir = x.createBuffer(2, x.sampleRate * 2.6, x.sampleRate);
    for (let c = 0; c < 2; c++) { const q = ir.getChannelData(c); for (let i = 0; i < q.length; i++) q[i] = (Math.random() * 2 - 1) * (1 - i / q.length) ** 3; }
    this.rev = x.createConvolver(); this.rev.buffer = ir; const rg = x.createGain(); rg.gain.value = 0.32; this.rev.connect(rg).connect(this.out);
    const loop = (type, f, q) => { const s = x.createBufferSource(); s.buffer = buf; s.loop = true; const b = x.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = x.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(this.out); s.start(0, Math.random()); return { b, g }; };
    // Engine: two saws and a sub through one filter.
    const ef = (this.ef = x.createBiquadFilter()); ef.type = 'lowpass'; ef.frequency.value = 300; ef.Q.value = 3;
    this.eg = x.createGain(); this.eg.gain.value = 0; ef.connect(this.eg).connect(this.out);
    this.osc = [['sawtooth', 1, 0.3], ['sawtooth', 1.007, 0.3], ['square', 0.5, 0.34], ['sine', 2.01, 0.12]].map(([t, r, g]) => { const o = x.createOscillator(), a = x.createGain(); o.type = t; a.gain.value = g; o.connect(a).connect(ef); o.start(); return [o, r]; });
    this.wind = loop('bandpass', 700, 0.6); this.roar = loop('lowpass', 190, 0.8); this.sizz = loop('highpass', 5200, 0.7); this.jet = loop('bandpass', 1400, 1.1); this.skid = loop('bandpass', 2300, 3.5);
    // The sun's voice: a cluster that swells as light touches you.
    this.sg = x.createGain(); this.sg.gain.value = 0; const sf = (this.sf = x.createBiquadFilter()); sf.type = 'bandpass'; sf.frequency.value = 480; sf.Q.value = 1.1;
    for (const m of [38, 50, 57, 62, 63.2, 69.1]) { const o = x.createOscillator(); o.type = 'sawtooth'; o.frequency.value = N(m); const lfo = x.createOscillator(), lg = x.createGain(); lfo.frequency.value = 0.1 + Math.random() * 0.3; lg.gain.value = 1.6; lfo.connect(lg).connect(o.frequency); lfo.start(); const g = x.createGain(); g.gain.value = 0.12; o.connect(g).connect(sf); o.start(); }
    sf.connect(this.sg); this.sg.connect(this.out); this.sg.connect(this.rev);
    // Music bus
    this.mf = x.createBiquadFilter(); this.mf.type = 'lowpass'; this.mf.frequency.value = 900; this.mg = x.createGain(); this.mg.gain.value = 0.5; this.mf.connect(this.mg); this.mg.connect(this.out); this.mg.connect(this.rev);
    this.step = 0; this.next = x.currentTime + 0.1; this.level = 0;
  }
  mute(m) { this.muted = m; try { localStorage.setItem('ld-mute', m ? '1' : '0'); } catch { /* fine */ } if (this.on) this.out.gain.setTargetAtTime(m ? 0 : 0.85, this.x.currentTime, 0.05); }
  tone(f, t, len, type, vol, dest, slide) {
    const x = this.x, o = x.createOscillator(), g = x.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g).connect(dest); o.start(t); o.stop(t + len + 0.02);
  }
  hiss(t, len, type, f, vol, dest, slide) {
    const x = this.x, s = x.createBufferSource(), b = x.createBiquadFilter(), g = x.createGain(); s.buffer = this.noise; b.type = type; b.frequency.setValueAtTime(f, t); if (slide) b.frequency.exponentialRampToValueAtTime(slide, t + len);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len); s.connect(b).connect(g).connect(dest); s.start(t, Math.random()); s.stop(t + len + 0.02);
  }
  // 16-step pattern, D minor. Layers join as the dark runs out.
  tick(phase) {
    const x = this.x, bpm = phase === 2 ? 138 : phase === 1 ? 128 : 116, dt = 60 / bpm / 4;
    if (this.next < x.currentTime - 0.3) this.next = x.currentTime + 0.05;
    while (this.next < x.currentTime + 0.12) {
      const s = this.step % 16, bar = (this.step / 16 | 0) % 8, t = this.next, root = [38, 38, 34, 34, 41, 41, 36, 33][bar], M = this.mf, L = this.level;
      if (s % 2 === 0) this.tone(N(root - (s % 4 ? 0 : 12)), t, dt * 1.7, 'sawtooth', 0.26, M);
      if (L > 0) {
        if (s % 4 === 0) { this.tone(150, t, 0.22, 'sine', 0.75, this.mg, 42); }
        if (s % 4 === 2) this.hiss(t, 0.05, 'highpass', 8000, 0.1, this.mg);
        const arp = [0, 7, 12, 15, 19, 15, 12, 7]; if (s % 2 === 1 || phase > 0) this.tone(N(root + 24 + arp[(this.step * 3) % 8]), t, dt * 2.2, 'triangle', 0.13, M);
      }
      if (phase > 0 && s % 8 === 4) { this.hiss(t, 0.16, 'bandpass', 1800, 0.36, this.mg); this.tone(190, t, 0.1, 'triangle', 0.25, this.mg, 90); }
      if (phase === 2 && s % 2 === 1) this.hiss(t, 0.03, 'highpass', 9500, 0.09, this.mg);
      if (s === 0 && bar % 2 === 0) for (const m of [0, 7, 12, 15]) this.tone(N(root + 12 + m), t, dt * 30, 'sine', 0.05, this.rev);
      this.step++; this.next += dt;
    }
  }
  update(me, match, playing) {
    if (!this.on || this.x.state !== 'running') return;
    const t = this.x.currentTime, S = (p, v, k = 0.06) => p.setTargetAtTime(v, t, k);
    this.level = playing ? 1 : 0; this.tick(playing ? match.sky.phase : 0);
    if (!me || !playing) { for (const g of [this.eg, this.wind.g, this.roar.g, this.sizz.g, this.jet.g, this.skid.g, this.sg]) S(g.gain, 0, 0.2); S(this.mf.frequency, 700, 0.5); return; }
    const v = me.vel.length(), e = me.exposure, g = (v % 24) / 24, gear = Math.min(3, v / 24 | 0);
    const f = 48 + gear * 9 + g * 46 + (me.boosting ? 26 : 0);
    for (const [o, r] of this.osc) S(o.frequency, f * r, 0.04);
    S(this.ef.frequency, 240 + v * 13 + (me.input.gas ? 260 : 0)); S(this.eg.gain, 0.13 + (me.input.gas ? 0.05 : 0));
    S(this.wind.g.gain, Math.min(0.2, v * v * 0.00003) + (me.grounded ? 0 : 0.03)); S(this.wind.b.frequency, 400 + v * 14);
    S(this.roar.g.gain, 0.05 + e * 0.75, 0.15); S(this.sg.gain, e * 0.42, 0.25); S(this.sf.frequency, 320 + e * 700 + me.heat * 500, 0.2);
    S(this.sizz.g.gain, me.state === 'runner' ? me.heat ** 2 * 0.2 : 0.05); S(this.jet.g.gain, me.boosting ? 0.32 : 0); S(this.skid.g.gain, me.drift && me.grounded ? 0.1 : Math.min(0.06, (me.slip ?? 0) * 0.004));
    S(this.mf.frequency, 700 + match.sky.phase * 900 + e * 2600 + me.heat * 1500, 0.2);
  }
  play(k, p = 1) {
    if (!this.on || this.x.state !== 'running') return;
    const t = this.x.currentTime, O = this.out, V = this.rev;
    ({
      hop: () => this.tone(170, t, 0.14, 'sine', 0.25, O, 380),
      land: () => { this.tone(110, t, 0.2, 'sine', Math.min(0.6, p * 0.02), O, 38); this.hiss(t, 0.15, 'lowpass', 600, 0.25, O); },
      crash: () => { this.hiss(t, 0.3, 'bandpass', 900, Math.min(0.9, p * 0.02), O, 200); this.tone(90, t, 0.3, 'square', 0.25, O, 34); },
      ram: () => { this.hiss(t, 0.22, 'bandpass', 1500, 0.6, O, 300); this.tone(140, t, 0.25, 'sawtooth', 0.35, O, 45); },
      kick: () => { this.hiss(t, 0.4, 'bandpass', 700, 0.45, O, 3000); this.tone(220, t, 0.25, 'sawtooth', 0.14, O, 620); },
      flare: () => { this.tone(75, t, 0.9, 'sine', 0.9 * p, O, 28); this.hiss(t, 0.9, 'lowpass', 5000, 0.8 * p, O, 160); this.hiss(t, 1.2, 'highpass', 3000, 0.25 * p, V); },
      sear: () => { this.hiss(t, 0.5, 'highpass', 2600, 0.6, O); this.tone(620, t, 0.3, 'sawtooth', 0.2, O, 130); },
      well: () => [74, 81, 86, 93].forEach((m, i) => this.tone(N(m), t + i * 0.05, 0.5, 'sine', 0.2, V)),
      dry: () => this.tone(95, t, 0.12, 'square', 0.12, O, 70),
      burn: () => { this.tone(300, t, 1.5, 'sawtooth', 0.4, V, 32); this.hiss(t, 1.6, 'lowpass', 4000, 0.9, O, 90); },
      steal: () => [50, 57, 62, 69, 74].forEach((m, i) => this.tone(N(m), t + i * 0.07, 0.9, 'triangle', 0.26, V)),
      count: () => this.tone(N(62), t, 0.2, 'square', 0.16, V), go: () => { this.tone(N(74), t, 0.7, 'square', 0.2, V); this.flareSoft?.(); },
      eclipse: () => { [26, 38, 45, 50, 53].forEach((m) => this.tone(N(m), t, 5, 'sawtooth', 0.13, V)); this.tone(60, t, 3, 'sine', 0.8, O, 30); },
      win: () => [62, 65, 69, 74, 77, 81].forEach((m, i) => this.tone(N(m), t + i * 0.11, 1.6, 'triangle', 0.24, V)),
      lose: () => [62, 58, 53, 50].forEach((m, i) => this.tone(N(m), t + i * 0.18, 1.3, 'triangle', 0.2, V)),
    })[k]?.();
  }
}
