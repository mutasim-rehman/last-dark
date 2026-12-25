// Keyboard, gamepad and touch, folded into one input record.
export class Input {
  constructor() {
    this.k = new Set(); this.touch = { steer: 0, on: false, boost: false, hop: false, flare: false, brake: false };
    this.enabled = false;
    const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? '');
    addEventListener('keydown', (e) => {
      if (typing(e) || !this.enabled) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      this.k.add(e.code);
    });
    addEventListener('keyup', (e) => this.k.delete(e.code));
    addEventListener('blur', () => this.k.clear());
    addEventListener('mousedown', (e) => { if (this.enabled && e.target.tagName === 'CANVAS') this.k.add('Mouse' + e.button); });
    addEventListener('mouseup', (e) => this.k.delete('Mouse' + e.button));
    this.coarse = matchMedia('(pointer: coarse)').matches;
    if (this.coarse) this.wireTouch();
  }
  wireTouch() {
    document.body.classList.add('touch');
    const pad = document.getElementById('pad'), nub = document.getElementById('nub'); let id = null, x0 = 0;
    pad.addEventListener('pointerdown', (e) => { id = e.pointerId; x0 = e.clientX; pad.setPointerCapture(id); nub.style.left = `${e.clientX}px`; nub.style.top = `${e.clientY}px`; nub.hidden = false; });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) this.touch.steer = Math.max(-1, Math.min(1, (e.clientX - x0) / 55)); });
    const up = (e) => { if (e.pointerId === id) { id = null; this.touch.steer = 0; nub.hidden = true; } };
    pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
    for (const b of document.querySelectorAll('[data-t]')) {
      const k = b.dataset.t;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.touch[k] = true; b.classList.add('on'); });
      for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, () => { this.touch[k] = false; b.classList.remove('on'); });
    }
  }
  read(o) {
    const K = (...c) => c.some((x) => this.k.has(x));
    let steer = (K('KeyD', 'ArrowRight') ? 1 : 0) - (K('KeyA', 'ArrowLeft') ? 1 : 0);
    let gas = K('KeyW', 'ArrowUp') ? 1 : 0, brake = K('KeyS', 'ArrowDown') ? 1 : 0;
    let boost = K('ShiftLeft', 'ShiftRight', 'Mouse0'), hop = K('Space'), flare = K('KeyE', 'KeyF', 'Enter', 'Mouse2');
    for (const p of navigator.getGamepads?.() ?? []) {
      if (!p || !p.connected) continue;
      const x = p.axes[0] ?? 0; if (Math.abs(x) > 0.14) steer += Math.sign(x) * ((Math.abs(x) - 0.14) / 0.86) ** 1.4;
      const b = (i) => p.buttons[i]?.pressed;
      gas = Math.max(gas, p.buttons[7]?.value ?? 0); if ((p.buttons[6]?.value ?? 0) > 0.3) brake = 1;
      boost ||= b(0) || b(5); hop ||= b(1) || b(4); flare ||= b(2) || b(3);
    }
    if (this.coarse) { const t = this.touch; steer += t.steer; gas = t.brake ? 0 : 1; if (t.brake) brake = 1; boost ||= t.boost; hop ||= t.hop; flare ||= t.flare; }
    if (!this.enabled) { steer = gas = brake = 0; boost = hop = flare = false; }
    o.steer = Math.max(-1, Math.min(1, steer)); o.gas = gas; o.brake = brake; o.boost = boost; o.hop = hop; o.flare = flare;
  }
}
