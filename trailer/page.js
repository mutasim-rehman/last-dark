// Runs inside the game page while the trailer is filmed (see film.mjs).
// It stages a moment, holds the camera, draws the title cards and steps the game one frame at a time.
window.film = (() => {
  const css = document.createElement('style');
  css.textContent = `
    #filmlayer{position:fixed;left:0;top:0;width:1920px;height:1080px;transform:scale(calc(1 / 1.5));transform-origin:0 0;z-index:60;pointer-events:none;font-family:"Familjen Grotesk Variable",system-ui,sans-serif;color:#f6e8d2}
    #filmlayer .card{position:absolute;left:96px;bottom:118px;max-width:1500px;opacity:0;font:700 62px/1.08 "Anybody Variable",Impact,sans-serif;font-stretch:118%;letter-spacing:-.01em;text-shadow:0 2px 6px rgba(6,11,18,.95),0 0 44px rgba(6,11,18,.9),0 0 90px rgba(6,11,18,.7)}
    #filmlayer .card small{display:block;font:600 30px/1.3 "Familjen Grotesk Variable",sans-serif;letter-spacing:.01em;color:#ffb84d;margin-top:12px}
    #filmlayer .card.sun{color:#ffd9a0;font-weight:600;font-stretch:100%;font-size:66px}
    #filmlayer .card.tag{bottom:auto;top:84px;font:700 28px/1 "Familjen Grotesk Variable",sans-serif;letter-spacing:.22em;text-transform:uppercase;color:#ffb84d}
    #filmlayer .card.world{font-weight:900;font-size:150px;font-stretch:125%;line-height:.9}
    #filmlayer .card.world small{font-size:34px;letter-spacing:.24em;text-transform:uppercase}
    #filmlayer .card.end{left:0;right:0;bottom:auto;top:50%;max-width:none;text-align:center;font-size:30px;font-weight:600;font-family:"Familjen Grotesk Variable",sans-serif;letter-spacing:.01em}
    #filmlayer .card.end h2{margin:0 0 6px;font:900 250px/.84 "Anybody Variable",Impact,sans-serif;font-stretch:125%;letter-spacing:-.03em}
    #filmlayer .card.end h2 b{display:block;font-weight:900;font-size:122px;font-stretch:75%;letter-spacing:0;color:#fff1d8}
    #filmlayer .card.end{text-shadow:none}#filmlayer .card.end p{text-shadow:0 2px 6px rgba(6,11,18,.95)}#filmlayer .card.end h2{filter:drop-shadow(0 6px 30px rgba(6,11,18,.9))}
    #filmlayer .card.end h2 i{display:block;font-style:normal;color:transparent;background:linear-gradient(100deg,#fff1d8 0 34%,#ffb84d 52%,#ff5a1f 82%);-webkit-background-clip:text;background-clip:text}
    #filmlayer .card.end p{margin:26px 0 0;font-size:34px}
    #filmlayer .card.end u{display:inline-block;margin-top:26px;text-decoration:none;font-size:32px;font-weight:700;color:#060b12;background:#ffb84d;padding:10px 22px}
    #filmfade{position:absolute;inset:0;background:#000;opacity:0}
    #filmdim{position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(6,11,18,.5),rgba(6,11,18,.86));opacity:0}
    body.filmclean #hud,body.filmclean #pad{visibility:hidden!important}
    #menu,#garage,#how{display:none!important}
    #quit,#share,#stat{visibility:hidden!important}
  `;
  document.head.append(css);
  const layer = document.createElement('div'); layer.id = 'filmlayer';
  layer.innerHTML = '<div id="filmdim"></div><div id="cards"></div><div id="filmfade"></div>';
  document.body.append(layer);
  const clamp = (x) => Math.max(0, Math.min(1, x)), ease = (x) => 1 - (1 - clamp(x)) ** 3, mix = (a, b, k) => a + (b - a) * k;

  let P = null, V3 = null, shot = null, t = 0, cards = [], camPos = null, pins = [];

  /** Put the player and the bots somewhere worth filming. Same idea as test/shots.mjs. */
  async function place({ T, gap = 0, side = 1, state = 'runner', road, umbra, shade, heat = 0, lineup, calm, speed = 42, spread = 1 }) {
    P ||= await import('/src/world/planet.js');
    const { match: m, stage, S } = __ld, me = S.me; V3 = me.pos.constructor;
    m.round.endAt = undefined; m.endHold = -99; m.round.startAt = m.now() - T; m.sky.update(T);
    const c = umbra ? m.sky.umbra : m.sky.night, rad = umbra ? m.sky.umbraA : m.sky.nightA;
    const c2 = umbra ? m.sky.umbraAt(T + 3, new V3()) : m.sky.nightAt(T + 3, new V3());
    const tan = c2.clone().sub(c).normalize(); tan.addScaledVector(c, -tan.dot(c)).normalize();
    if (!road) tan.applyAxisAngle(c, 0.5);
    const a = rad + gap / 360;
    let d = c.clone().multiplyScalar(Math.cos(a)).addScaledVector(tan, Math.sin(a) * side).normalize();
    if (road) d = new V3().fromArray(P.roadPoint(P.roadPhi(d.x, d.y, d.z), 0));
    let f = tan.clone().multiplyScalar(side);
    if (shade) {
      let best = 9;
      for (const q of P.spires) {
        const v = new V3().fromArray(q.d); if (m.sky.exposure(v) < 0.7 || q.h < 26) continue;
        const g = v.angleTo(d); if (g < best) { best = g; const sd = m.sky.sunDir(v, new V3()); sd.addScaledVector(v, -sd.dot(v)).normalize(); shade = v.clone().multiplyScalar(360).addScaledVector(sd, -(q.r + 9)).normalize(); f = sd; }
      }
      if (shade.isVector3) d = shade;
    }
    const put = (car, dir, v = speed) => { const h = P.heightAt(dir.x, dir.y, dir.z); car.pos.copy(dir).multiplyScalar(360 + h + 0.2); car.up.copy(dir); car.fwd.copy(f).addScaledVector(dir, -f.dot(dir)).normalize(); car.vel.copy(car.fwd).multiplyScalar(v); car.hopT = 0; car.shown.copy(car.pos); (car.prev ||= new V3()).copy(car.pos); };
    const rt = new V3().crossVectors(f, d); let i = 0; pins = [];
    for (const o of m.cars.values()) {
      if (o === me) continue; i++;
      o.flame = 1; o.heat = 0; o.immune = 0;
      if (lineup) { o.state = 'runner'; const k = Math.ceil(i / 2) * (i % 2 ? 1 : -1); put(o, d.clone().addScaledVector(rt, (k * 6.4) / 360).addScaledVector(f, (-Math.abs(k) * 3.2) / 360).normalize(), 0); pins.push({ c: o, pos: o.pos.clone(), fwd: o.fwd.clone(), up: o.up.clone() }); }
      else { o.state = state === 'ember' || calm ? 'runner' : i % 3 === 0 ? 'ember' : 'runner'; put(o, d.clone().addScaledVector(f, ((14 + i * 7) * spread) / 360).addScaledVector(rt, ((i % 2 ? 1 : -1) * (4 + i * 2) * spread) / 360).normalize()); }
    }
    put(me, d, lineup ? 0 : speed); if (lineup) pins.push({ c: me, pos: me.pos.clone(), fwd: me.fwd.clone(), up: me.up.clone() });
    me.state = state; me.flame = 1; me.heat = heat; me.charge = 0.85; me.immune = 0;
    stage.snap(me);
  }

  /** A camera on a rig around the player: offsets are right, up and forward in car lengths, and may drift over the shot. */
  function rig(o) {
    const { match: m, S } = __ld, me = S.me, r = new V3(), up = new V3(), fw = new V3(), want = new V3(), look = new V3(), sun = new V3();
    return { focus: me, space: 0, move(cam, dt) {
      const k = clamp(t / shot.dur), at = (key, d = 0) => mix(o.from[key] ?? d, (o.to ?? o.from)[key] ?? o.from[key] ?? d, k);
      up.copy(me.shown).normalize(); m.sky.sunDir(up, sun);
      fw.copy(o.toSun ? sun : me.fwd); fw.addScaledVector(up, -fw.dot(up)).normalize(); r.crossVectors(fw, up); // toSun: stand behind the car and face the sun
      want.copy(me.shown).addScaledVector(r, at('right')).addScaledVector(up, at('up')).addScaledVector(fw, at('fwd'));
      const floor = 360 + P.heightAt(want.x, want.y, want.z) + 0.9; if (want.length() < floor) want.setLength(floor);
      if (!camPos) camPos = want.clone(); else camPos.lerp(want, 1 - Math.exp(-dt * (o.loose ?? 60))); // nearly rigid, so a fast car cannot outrun its camera
      cam.position.copy(camPos); cam.up.copy(up);
      look.copy(me.shown).addScaledVector(up, at('lookUp', 1.2)).addScaledVector(fw, at('lead', 0)).addScaledVector(r, at('lookRight', 0));
      if (o.toSun) look.addScaledVector(sun, at('sunPull', 14));
      cam.lookAt(look);
      const fov = at('fov', 58); if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    } };
  }

  /** The planet from space. The angle is measured from the middle of the night, so the sun rises over the edge as it grows. */
  function space(o) {
    const { match: m } = __ld, s = new V3(), u = new V3(), p = new V3();
    return { space: 1, focus: null, move(cam) {
      const k = clamp(t / shot.dur), n = o.axis === 'umbra' ? m.sky.umbra : m.sky.night, ang = mix(o.from.ang, (o.to ?? o.from).ang, k), dist = mix(o.from.dist, (o.to ?? o.from).dist, k), tilt = mix(o.from.tilt ?? 0, (o.to ?? o.from).tilt ?? 0, k);
      s.set(0, 1, 0).cross(n).normalize(); u.crossVectors(n, s).normalize();
      s.applyAxisAngle(n, o.turn ?? 0.6); u.applyAxisAngle(n, o.turn ?? 0.6);
      p.copy(n).multiplyScalar(Math.cos(ang)).addScaledVector(s, Math.sin(ang)).multiplyScalar(dist);
      cam.position.copy(p); cam.up.copy(u); cam.lookAt(0, 0, 0); cam.rotateZ(tilt);
      if (o.shiftX) cam.translateX(o.shiftX); if (o.shiftY) cam.translateY(o.shiftY);
      if (cam.fov !== (o.fov ?? 50)) { cam.fov = o.fov ?? 50; cam.updateProjectionMatrix(); }
    } };
  }

  function drawCards() {
    for (const c of cards) {
      if (c.cls.includes('snap')) { c.el.style.opacity = 1; continue; }
      const a = Math.min((t - c.t0) / 0.28, (c.t1 - t) / 0.18);
      c.el.style.opacity = ease(a);
      c.el.style.transform = `translateY(${(1 - ease((t - c.t0) / 0.5)) * 26}px)` + (c.cls === 'end' ? ' translateY(-50%)' : '');
    }
    const f = shot.fadeIn ? 1 - clamp(t / shot.fadeIn) : shot.fadeOut ? clamp((t - (shot.dur - shot.fadeOut)) / shot.fadeOut) : 0;
    document.getElementById('filmfade').style.opacity = f;
    document.getElementById('filmdim').style.opacity = shot.dim ? ease((t - (shot.dimAt ?? 0)) / 0.6) * shot.dim : 0;
  }

  return {
    /** Stage a shot. It is not being recorded yet: run() some warm-up frames first. */
    async setup(s) {
      shot = s; t = -1e-6; camPos = null;
      const { stage, S } = __ld, me = S.me;
      document.body.classList.toggle('filmclean', !s.hud);
      await place(s.place);
      me.auto = !s.drive; // otherwise the keys below drive
      for (const code of ['KeyW', 'ShiftLeft', 'KeyA', 'KeyD']) dispatchEvent(new KeyboardEvent('keyup', { code }));
      for (const code of s.drive ?? []) dispatchEvent(new KeyboardEvent('keydown', { code }));
      stage.film = s.cam?.kind === 'rig' ? rig(s.cam) : s.cam?.kind === 'space' ? space(s.cam) : null;
      if (!stage.film) stage.snap(me);
      const box = document.getElementById('cards'); box.replaceChildren();
      cards = (s.cards ?? []).map((c) => { const el = document.createElement('div'); el.className = 'card ' + (c.cls ?? ''); el.innerHTML = c.html; box.append(el); return { ...c, el }; });
      shot.warm = true; drawCards();
    },
    /** The warm-up is over: the next frame is the first one recorded. */
    roll(after) { t = 0; shot.warm = false; if (after) Object.assign(__ld.S.me, after); },
    /** One frame of film. */
    frame(dt) {
      if (!shot.warm) t += dt;
      window.__vt += dt; __film.step(dt);
      for (const q of pins) { q.c.pos.copy(q.pos); q.c.shown.copy(q.pos); q.c.fwd.copy(q.fwd); q.c.up.copy(q.up); q.c.vel.set(0, 0, 0); q.c.heat = 0; } // a line-up stands still
      if (shot.hold) { const me = __ld.S.me; Object.assign(me, shot.hold); }
      drawCards();
      const me = __ld.S.me, m = __ld.match; return { t: +t.toFixed(2), state: me.state, heat: +me.heat.toFixed(2), speed: Math.round(me.vel.length()), gap: Math.round(m.sky.darkGap(me.pos.clone().normalize()).gap), near: [...m.cars.values()].filter((c) => c !== me).map((c) => Math.round(c.pos.distanceTo(me.pos))).sort((a, b) => a - b).slice(0, 6).join(',') };
    },
  };
})();
