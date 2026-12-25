import { roadPoint } from './world/planet.js';
import { T_ECLIPSE, T_END } from './world/sun.js';
import { PAINTS } from './render/cars.js';
import { WORLDS } from './world/worlds.js';
import { FLARE_COST } from './sim/match.js';
import { Vector3 } from 'three';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const SUN = {
  start: ['I have been burning for ten billion years. Humour me.', 'You look cold. Let me fix that.', 'Run if you like. I am very large.', 'Every one of you is made of me. Come home.'],
  lit: ['There you are.', 'Oh, you brave little thing.', 'Stay. It only hurts once.', 'I can see your shadow. I made it.', 'Warm enough?'],
  hot: ['Almost done.', 'You smell wonderful.', 'Shh. Nearly there.'],
  shade: ['That rock will not love you back.', 'I can wait. The rock turns too.', 'Clever. I hate clever.'],
  burn: ['Mine.', 'And now you glow.', 'Welcome to the choir.', 'See? Not so bad.'],
  eclipse: ['No. Not you. Not now.', 'Moon. MOVE.', 'Get out of my way, you dead little stone.'],
  late: ['That is a very small shadow.', 'Count your seconds. I am.', 'There is room for one.'],
  end: ['Fine. Keep your scrap of dark.', 'Again. I have time.', 'You will be cold and alone. Congratulations.'],
};

export class UI {
  constructor() {
    this.hud = $('#hud'); this.sayT = 0; this.said = {}; this.bigT = 0; this.gT = 0; this.bT = 0;
    this.gx = $('#globe').getContext('2d'); this.img = new ImageData(58, 58);
    this.tmp = document.createElement('canvas'); this.tmp.width = this.tmp.height = 58;
    WORLDS.forEach((w) => $('#worlds').insertAdjacentHTML('beforeend', `<label><input type="radio" name="w" value="${w.id}"><span><b>${w.name}</b><i>${w.level}</i></span></label>`));
    PAINTS.forEach((p, i) => $('#paints').insertAdjacentHTML('beforeend', `<label title="Paint ${i + 1}"><input type="radio" name="c" value="${i}" aria-label="Paint ${i + 1}"><span style="--p:${p}"></span></label>`));
  }
  say(kind, every = 0) {
    const t = performance.now() / 1000;
    if (every && t - (this.said[kind] ?? -99) < every) return;
    if (every && t < this.sayT) return;
    this.said[kind] = t; const l = SUN[kind];
    $('#sunsay').textContent = l[(Math.random() * l.length) | 0]; $('#sunsay').classList.add('on'); this.sayT = t + 3.6;
  }
  big(a, b = '', sec = 1.6, cold = false) {
    const e = $('#big'); e.firstElementChild.textContent = a; e.lastElementChild.textContent = b;
    e.classList.add('on'); e.classList.toggle('cold', cold); this.bigT = performance.now() / 1000 + sec;
  }
  feed(html, cls = '') {
    const f = $('#feed'); f.insertAdjacentHTML('beforeend', `<li class="${cls}">${html}</li>`);
    while (f.children.length > 5) f.firstChild.remove();
    const li = f.lastElementChild; setTimeout(() => li.remove(), 6500);
  }
  name(c) { return `<b>${esc(c?.name ?? 'Someone')}</b>`; }

  update(match, me, room) {
    const now = performance.now() / 1000, T = match.T;
    if (now > this.sayT) $('#sunsay').classList.remove('on');
    if (now > this.bigT) $('#big').classList.remove('on');
    if (!me) return;
    const ember = me.state !== 'runner';
    this.hud.classList.toggle('ember', ember); this.hud.classList.toggle('done', !!match.round.endAt);
    const [h, l] = [$('.heat'), $('.light')];
    h.querySelector('b').style.transform = `scaleX(${Math.min(1, me.heat)})`; h.classList.toggle('panic', me.heat > 0.72 && !ember);
    const fuel = ember ? me.flame : me.charge;
    l.querySelector('b').style.transform = `scaleX(${fuel})`; l.classList.toggle('ready', fuel >= FLARE_COST); l.classList.toggle('panic', ember && fuel < 0.25 && me.state === 'ember');
    $('#ll').textContent = ember ? 'Flame' : 'Light';

    const n = match.runners();
    $('#alive').innerHTML = match.round.endAt ? 'The night is over' : T < 0 ? 'Find the dark' : `<em class="${n <= 2 ? 'last' : ''}">${n}</em> left in the dark`;
    const ck = $('#clock'); let s = '', hot = false;
    if (match.round.endAt) s = 'Next night soon'; else if (T < 0) s = '';
    else if (T < T_ECLIPSE) { const k = Math.ceil(T_ECLIPSE - T); s = `Eclipse in ${k}`; hot = k <= 12; }
    else if (T < T_END) { s = `Shadow closes in ${Math.ceil(T_END - T)}`; hot = true; } else s = 'No dark left';
    ck.textContent = s; ck.classList.toggle('hot', hot);

    if ((this.bT -= 1) < 0) {
      this.bT = 20;
      $('#board').innerHTML = [...match.cars.values()].sort((a, b) => b.wins - a.wins || b.burns - a.burns || (a.id < b.id ? -1 : 1))
        .map((c) => `<li class="${c === me ? 'me ' : ''}${c.state !== 'runner' ? 'fire' : ''}"><span>${esc(c.name)}</span><i title="burns">${c.burns}</i><s title="nights won">${c.wins ? '●'.repeat(Math.min(5, c.wins)) : ''}</s></li>`).join('');
      $('#room').innerHTML = room;
    }
    if (now - this.gT > 0.066) { this.gT = now; this.globe(match, me); }
  }

  // The map: the planet seen from above you, nose up.
  globe(match, me) {
    const g = this.gx, W = 176, r = 80, n = 58, u = me.pos.clone().normalize(), f = me.fwd.clone().addScaledVector(u, -me.fwd.dot(u)).normalize(), rt = new Vector3().crossVectors(f, u), p = new Vector3(), D = this.img.data;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i + 0.5) / n * 2 - 1, y = 1 - (j + 0.5) / n * 2, q = x * x + y * y, o = (j * n + i) * 4;
      if (q > 1) { D[o + 3] = 0; continue; }
      p.copy(u).multiplyScalar(Math.sqrt(1 - q)).addScaledVector(rt, x).addScaledVector(f, y);
      const e = match.sky.exposure(p), b = Math.max(0, 1 - Math.abs(e - 0.25) * 4), z = 0.55 + 0.45 * Math.sqrt(1 - q);
      D[o] = (14 + e * 230 + b * 150) * z; D[o + 1] = (30 + e * 145 + b * 20) * z; D[o + 2] = (46 + e * 60) * z; D[o + 3] = 235;
    }
    this.tmp.getContext('2d').putImageData(this.img, 0, 0);
    g.clearRect(0, 0, W, W); g.imageSmoothingEnabled = true; g.save(); g.beginPath(); g.arc(88, 88, r, 0, 7); g.clip(); g.drawImage(this.tmp, 88 - r, 88 - r, r * 2, r * 2);
    const pr = (v) => { const z = v.dot(u); let x = v.dot(rt), y = v.dot(f); if (z < 0) { const l = Math.hypot(x, y) || 1; x /= l; y /= l; } return [88 + x * r, 88 - y * r, z]; };
    g.strokeStyle = 'rgba(255,184,77,.55)'; g.lineWidth = 1.5; g.beginPath(); let pen = false;
    for (let i = 0; i <= 72; i++) { const [x, y, z] = pr(p.fromArray(roadPoint(i / 72 * Math.PI * 2))); if (z < 0) { pen = false; continue; } pen ? g.lineTo(x, y) : g.moveTo(x, y); pen = true; }
    g.stroke();
    // Where the moon will land.
    if (match.T > T_ECLIPSE - 22 && match.T < T_ECLIPSE + 2) { const [x, y] = pr(match.sky.umbra); g.strokeStyle = '#35e6b4'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 14 + 3 * Math.sin(performance.now() / 120), 0, 7); g.stroke(); }
    g.restore();
    for (const c of match.cars.values()) {
      if (c === me) continue;
      const [x, y, z] = pr(p.copy(c.pos).normalize()), fire = c.state !== 'runner';
      g.globalAlpha = z < 0 ? 0.35 : 1; g.fillStyle = fire ? '#ff5a1f' : PAINTS[c.color % 8]; g.strokeStyle = '#060b12'; g.lineWidth = 1.5;
      g.beginPath(); if (fire) { g.moveTo(x, y - 6); g.lineTo(x + 5, y + 4); g.lineTo(x - 5, y + 4); g.closePath(); } else g.arc(x, y, 4, 0, 7); g.fill(); g.stroke();
    }
    g.globalAlpha = 1; g.fillStyle = '#fff'; g.beginPath(); g.moveTo(88, 80); g.lineTo(94, 95); g.lineTo(88, 91); g.lineTo(82, 95); g.fill();
    g.strokeStyle = 'rgba(246,232,210,.4)'; g.lineWidth = 1.5; g.beginPath(); g.arc(88, 88, r, 0, 7); g.stroke();
  }

  /** Arrow to safety while you are cooking. */
  way(match, me) {
    const e = $('#way'), u = me.pos.clone().normalize(), d = match.sky.darkGap(u);
    const lost = me.state === 'runner' && match.T > 0 && !match.round.endAt && d.gap > 0 && d.gap < 5000;
    // Close to the eclipse, point at the landing site instead.
    const soon = me.state === 'runner' && match.T > T_ECLIPSE - 8 && match.T < T_ECLIPSE + 24 && u.angleTo(match.sky.umbra) > Math.max(0.05, match.sky.umbraA);
    e.classList.toggle('on', lost || soon);
    if (!lost && !soon) return;
    const to = soon ? match.sky.umbra : d.to, gap = soon ? (u.angleTo(to) - Math.max(0, match.sky.umbraA)) * 360 : d.gap;
    const t = to.clone().addScaledVector(u, -to.dot(u)).normalize(), rt = new Vector3().crossVectors(me.fwd, u), a = Math.atan2(t.dot(rt), t.dot(me.fwd));
    const R = Math.min(innerWidth, innerHeight) * 0.27;
    e.style.transform = `translate(${Math.sin(a) * R}px,${-Math.cos(a) * R * 0.8}px)`; e.firstElementChild.style.transform = `rotate(${a}rad)`;
    e.lastElementChild.textContent = `${soon ? 'Eclipse' : 'Dark'} ${Math.max(0, gap) | 0} m`;
  }
}
