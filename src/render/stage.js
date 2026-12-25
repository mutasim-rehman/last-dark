import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { R, heightAt, world } from '../world/planet.js';
import { worldOf } from '../world/worlds.js';
import { U, MAX_CARS, applyPalette } from './glsl.js';
import { buildTerrain, buildStones, buildFlora, buildWells } from './terrain.js';
import { buildSky } from './sky.js';
import { CarView } from './cars.js';
import { Sparks, Trail, Shells, buildMotes } from './fx.js';
import { buildWater } from './water.js';
import { FogPass } from './post.js';
import { gfx, forced } from './gfx.js';

const FINAL = {
  uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uHeat: { value: 0 }, uHaze: { value: 0 }, uExpo: { value: 1 }, uSpeed: { value: 0 }, uWhite: { value: 0 }, uAsp: { value: 1.6 } },
  vertexShader: `varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uT,uHeat,uHaze,uExpo,uSpeed,uWhite,uAsp; varying vec2 v;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
    void main(){
      vec2 c=v-.5; float r=length(c*vec2(uAsp,1.));
      vec2 uv=v+vec2(n(v*vec2(18.,30.)-vec2(0.,uT*5.))-.5,n(v*vec2(22.,26.)+vec2(9.,-uT*6.))-.5)*.006*uHaze;
      vec3 col; float ca=(.0012+.005*uSpeed+.004*uHeat)*r*r;
      vec2 st=c*uSpeed*.018*smoothstep(.25,1.,r); vec3 acc=vec3(0.);
      for(int i=0;i<4;i++){ vec2 q=uv-st*float(i); acc+=vec3(texture2D(tDiffuse,q+c*ca).r,texture2D(tDiffuse,q).g,texture2D(tDiffuse,q-c*ca).b); }
      col=acc*.25*uExpo;
      // The edges of your view catch fire as you overheat.
      float ed=smoothstep(.95-uHeat*.45,1.15,r+n(v*vec2(9.,7.)+vec2(0.,-uT*1.6))*.35*uHeat);
      col+=vec3(2.2,.36,.03)*ed*uHeat*uHeat*(.8+.2*sin(uT*11.));
      col*=1.-.42*smoothstep(.45,1.15,r);
      col=mix(col,vec3(3.),uWhite);
      col=aces(col*.9); col=pow(col,vec3(1./2.2));
      col+=(h(v*913.+fract(uT))-.5)*.022;
      gl_FragColor=vec4(col,1.);
    }`,
};

const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), t = new THREE.Vector3(), q = new THREE.Vector3();
export class Stage {
  constructor(canvas) {
    const mobile = matchMedia('(pointer: coarse)').matches;
    this.q = mobile ? 0.5 : 1;
    const r = (this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(68, 1, 0.3, 3000);
    this.sky = buildSky(this.scene);
    this.terrain = buildTerrain(this.scene);
    this.stones = buildStones(this.scene);
    this.worldV = world.version; applyPalette(world.id);
    this.flora = buildFlora(this.scene, mobile ? 4000 : 15000);
    this.wells = buildWells(this.scene);
    this.water = buildWater(this.scene);
    this.sparks = new Sparks(this.scene);
    this.motes = buildMotes(this.scene, mobile ? 900 : 2600);
    this.shells = new Shells(this.scene);
    this.views = new Map(); this.trails = new Map();
    // Shadow pass
    const sm = (this.sm = new THREE.WebGLRenderTarget(2048, 2048, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
    sm.depthTexture = new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType);
    U.uShadow.value = sm.depthTexture;
    this.sCam = new THREE.OrthographicCamera(-95, 95, 95, -95, 1, 700); this.sCam.layers.set(1);
    this.sMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
    // Post
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: mobile ? 0 : 4 });
    rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); // the fog pass reads how far away each pixel is
    const cp = (this.cp = new EffectComposer(r, rt));
    cp.addPass(new RenderPass(this.scene, this.cam));
    this.fog = new FogPass(this.cam, mobile ? 9 : 14); cp.addPass(this.fog);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.55, 0.55, 0.95); cp.addPass(this.bloom);
    this.fin = new ShaderPass(FINAL); cp.addPass(this.fin);
    this.F = this.fin.uniforms;
    this.scale = Math.min(devicePixelRatio, mobile ? 1.25 : 1.5);
    this.mode = 'orbit'; this.space = 1; this.shake = 0; this.orbit = 0;
    this.cPos = new THREE.Vector3(0, 0, 900); this.cUp = new THREE.Vector3(0, 1, 0); this.cLook = new THREE.Vector3();
    this.fdir = new THREE.Vector3(0, 0, 1); this.eye = 1; this.slow = 0;
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.r.setPixelRatio(this.scale); this.r.setSize(w, h, false);
    this.cp.setPixelRatio(this.scale); this.cp.setSize(w, h);
    this.water.setSize(w * this.scale, h * this.scale);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    const px = h * this.scale / (2 * Math.tan(this.cam.fov * Math.PI / 360));
    this.sparks.u.uPx.value = px; this.motes.uPx.value = px;
    this.F.uAsp.value = w / h;
  }
  /** Keep 50+ fps: step the resolution down when frames run long. */
  tune(dt) {
    this.slow += dt > 1 / 45 ? 1 : dt < 1 / 55 ? -0.6 : 0;
    this.slow = Math.max(0, this.slow);
    if (this.slow <= 90) return;
    // Give up the costly effects first, then sharpness.
    const drop = forced ? null : ['fog', 'refl'].find((k) => gfx.has(k));
    if (drop) { this.slow = 0; gfx.set(drop, false); }
    else if (this.scale > 0.6) { this.slow = 0; this.scale = Math.max(0.6, this.scale * 0.82); this.resize(); }
  }
  snap(car) { // put the chase camera straight behind the car
    this.fdir.copy(car.fwd); this.cUp.copy(car.up);
    this.cPos.copy(car.pos).addScaledVector(car.fwd, -11).addScaledVector(car.up, 5);
  }

  frame(match, me, dt, time) {
    U.uTime.value = time;
    if (this.worldV !== world.version) { // a different world was built: redraw the ground, the stones and the colours
      this.worldV = world.version; applyPalette(world.id);
      this.terrain.rebuild(); this.stones.rebuild(); this.flora.userData.refill(worldOf(world.id).land.flora); this.water.rebuild();
    }
    const { sky, cars } = match;
    U.uNight.value.set(sky.night.x, sky.night.y, sky.night.z, sky.nightA);
    U.uUmbra.value.set(sky.umbra.x, sky.umbra.y, sky.umbra.z, sky.umbraA);
    U.uSoft.value.set(sky.softN, sky.softU); U.uPower.value = sky.power;

    // Views follow the car list.
    for (const [id, v] of this.views) {
      const c = cars.get(id);
      if (c !== v.car || v.key !== `${c.body}|${c.color}|${c.name}` || v.self !== (c === me)) { v.dispose(); this.views.delete(id); this.trails.get(id).dispose(); this.trails.delete(id); }
    }
    let i = 0;
    for (const c of cars.values()) {
      let v = this.views.get(c.id);
      if (!v) { v = new CarView(this.scene, c, c === me); this.views.set(c.id, v); this.trails.set(c.id, new Trail(this.scene, v.paint)); }
      const p0 = v.group.position, jump = p0.distanceTo(c.shown) > 25;
      v.update(dt, match.T, this.space < 0.5 && !match.round.endAt);
      this.trails.get(c.id).update(c, dt, v.fire, jump);
      this.emit(c, v, dt);
      if (i < MAX_CARS) {
        const s = v.group.position, on = c.state !== 'runner' ? 2 : 1;
        U.uCarP.value[i].set(s.x + c.up.x - (on < 2 ? -c.fwd.x * 1.5 : 0), s.y + c.up.y - (on < 2 ? -c.fwd.y * 1.5 : 0), s.z + c.up.z - (on < 2 ? -c.fwd.z * 1.5 : 0), on);
        U.uCarF.value[i].copy(c.fwd).addScaledVector(c.up, -0.07).normalize();
        U.uCarC.value[i].copy(v.paint); i++;
      }
    }
    for (; i < MAX_CARS; i++) U.uCarP.value[i].w = 0;
    this.shells.update(match.pulses, match.now());
    this.wells(match, time);
    this.sparks.flush();

    this.moveCamera(match, me, dt, time);
    this.motes.uC.value.copy(this.cam.position);
    this.sky.update(sky, this.cam, dt, this.space, me && this.space < 0.5 ? this.focus.shown : null);
    this.terrain.cull(this.cam);
    this.flora.visible = this.space < 0.5;
    this.water.update(this.cam, this.space);

    // Exposure adapts like an eye: daylight blinds you, then settles.
    // In the moon's shadow the whole horizon is still daylight, so the eye stays half shut.
    const um = this.space < 0.5 && me && sky.umbraA > 0 ? Math.max(0, 1 - Math.max(0, this.focus.shown.angleTo(sky.umbra) - sky.umbraA) * 6) : 0;
    const e = Math.max(this.sky.exposure, um * 0.72), want = this.space > 0.5 ? 1.05 : 1.25 - 0.74 * e;
    this.eye += (want - this.eye) * (1 - Math.exp(-dt * (want < this.eye ? 2.6 : 1.3)));
    const F = this.F;
    F.uExpo.value = this.eye; F.uT.value = time % 100;
    F.uHaze.value = this.space > 0.5 ? 0 : this.sky.exposure * 0.9;
    F.uHeat.value += ((me && me.state === 'runner' && this.mode === 'chase' ? me.heat : 0) - F.uHeat.value) * 0.15;
    F.uSpeed.value += ((me && this.mode === 'chase' ? Math.max(0, (me.vel.length() - 48) / 42) : 0) - F.uSpeed.value) * 0.1;
    F.uWhite.value *= Math.exp(-dt * 5);

    // Emissive bloom: in the new look, anything that gives off light spills a wider, softer halo.
    const glowy = gfx.has('bloom');
    this.bloom.threshold = glowy ? 0.88 + e * 2.5 : 0.95 + e * 2.6;
    this.bloom.strength = glowy ? 0.62 - 0.32 * e : 0.5 - 0.24 * e;
    this.bloom.radius = glowy ? 0.8 : 0.55;
    this.fog.enabled = gfx.has('fog') && this.space < 0.98;
    this.fog.amount = 1 - this.space;
    this.shadow(sky, me);
    this.water.mirror(this.r, this.scene, this.cam);
    this.cp.render(dt);
  }

  shadow(sky, me) {
    const f = me && this.space < 0.5 ? this.focus.shown : this.cam.position;
    a.copy(f).normalize(); sky.sunDir(a, d);
    const on = this.space < 0.5 && sky.darkGap(a).gap > -150 && d.dot(a) > 0.004;
    U.uShadowOn.value = on ? 1 : 0;
    if (!on) return;
    b.copy(this.cam.getWorldDirection(t)).addScaledVector(a, -t.dot(a)).normalize().multiplyScalar(55).add(f);
    const c = this.sCam;
    c.position.copy(b).addScaledVector(d, 330); c.up.copy(a); c.lookAt(b); c.updateMatrixWorld();
    U.uShadowM.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this.scene.overrideMaterial = this.sMat;
    this.r.setRenderTarget(this.sm); this.r.clear(); this.r.render(this.scene, c); this.r.setRenderTarget(null);
    this.scene.overrideMaterial = null;
  }

  moveCamera(match, me, dt, time) {
    const cam = this.cam;
    if (this.film) { this.space = this.film.space ?? 0; this.focus = this.film.focus ?? me; this.film.move(cam, dt, time); return; } // a recording script holds the camera
    if (this.mode === 'orbit' || !me) {
      this.space = 1; this.orbit += dt * 0.05;
      // Hang where day meets night so both show.
      const n = match.sky.night, s = t.set(0, 1, 0).cross(n).normalize(), ang = this.orbit * 0.9 + 0.5;
      a.copy(n).multiplyScalar(Math.cos(0.98)).addScaledVector(s, Math.sin(0.98) * Math.cos(ang * 0.35)).addScaledVector(b.crossVectors(s, n), Math.sin(0.98) * Math.sin(ang * 0.35));
      const portrait = innerWidth < innerHeight;
      a.normalize().multiplyScalar(portrait ? 1450 : 1120);
      this.cPos.lerp(a, 1 - Math.exp(-dt * 1.2));
      if (this.cPos.length() < R + 120) this.cPos.setLength(R + 120);
      cam.position.copy(this.cPos); cam.up.set(0, 1, 0); this.focus = null;
      cam.lookAt(0, 0, 0);
      if (!portrait) cam.translateX(-250); else cam.translateY(-330);
      if (cam.fov !== 50) { cam.fov = 50; cam.updateProjectionMatrix(); }
      return;
    }
    this.space = 0;
    // The round is over: circle whoever kept the dark.
    const won = match.round.endAt && match.now() > match.round.endAt + 1.1 && match.cars.get(match.round.winner);
    if (won) {
      this.spin = (this.spin ?? 0) + dt * 0.55;
      this.cUp.lerp(q.copy(won.shown).normalize(), 1 - Math.exp(-dt * 5)).normalize();
      a.set(0, 1, 0).cross(this.cUp).normalize().applyAxisAngle(this.cUp, this.spin);
      b.copy(won.shown).addScaledVector(a, 9.5).addScaledVector(this.cUp, 3);
      this.cPos.lerp(b, 1 - Math.exp(-dt * 6));
      const f = R + heightAt(this.cPos.x, this.cPos.y, this.cPos.z) + 1.2;
      if (this.cPos.length() < f) this.cPos.setLength(f);
      cam.position.copy(this.cPos); cam.up.copy(this.cUp); cam.lookAt(this.cLook.copy(won.shown).addScaledVector(this.cUp, 1.6));
      if (Math.abs(cam.fov - 58) > 0.1) { cam.fov += (58 - cam.fov) * 0.1; cam.updateProjectionMatrix(); }
      this.focus = won; return;
    }
    this.focus = me;
    const p = me.shown, sp = me.vel.length();
    // Follow the nose, pulled toward where the car is really going.
    a.copy(me.fwd); if (sp > 14 && me.vel.dot(me.fwd) > 0) a.lerp(b.copy(me.vel).multiplyScalar(1 / sp), 0.45);
    this.fdir.lerp(a, 1 - Math.exp(-dt * 6));
    this.cUp.lerp(q.copy(p).normalize().lerp(me.up, 0.35), 1 - Math.exp(-dt * 6)).normalize();
    this.fdir.addScaledVector(this.cUp, -this.fdir.dot(this.cUp)).normalize();
    this.boostZ = (this.boostZ ?? 0) + ((me.boosting ? 1 : 0) - (this.boostZ ?? 0)) * (1 - Math.exp(-dt * 4));
    const back = 7.9 + sp * 0.03 + this.boostZ * 1.6;
    b.copy(p).addScaledVector(this.fdir, -back).addScaledVector(this.cUp, 3.5);
    this.cPos.lerp(b, 1 - Math.exp(-dt * 16));
    const g = R + heightAt(this.cPos.x, this.cPos.y, this.cPos.z) + 1.3;
    if (this.cPos.length() < g) this.cPos.setLength(g);
    cam.position.copy(this.cPos);
    this.shake *= Math.exp(-dt * 5.5);
    const k = this.shake + (me.boosting ? 0.05 : 0) + me.heat * me.heat * 0.09;
    cam.position.x += Math.sin(time * 71) * k; cam.position.y += Math.sin(time * 83 + 2) * k; cam.position.z += Math.sin(time * 97 + 4) * k;
    cam.up.copy(this.cUp).addScaledVector(t.crossVectors(this.fdir, this.cUp), (me.yaw ?? 0) * -0.028);
    this.cLook.copy(p).addScaledVector(this.fdir, 7).addScaledVector(this.cUp, 2.1);
    cam.lookAt(this.cLook);
    const fov = 66 + Math.min(26, sp * 0.16 + this.boostZ * 11);
    if (Math.abs(fov - cam.fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }

  rnd(s) { return (Math.random() - 0.5) * s; }
  emit(c, v, dt) {
    if (this.space > 0.5) return;
    const p = v.group.position, S = this.sparks;
    if (p.distanceToSquared(this.cam.position) > 32000) return;
    const roll = (rate) => Math.random() < rate * dt;
    const rear = (s) => a.copy(p).addScaledVector(c.fwd, -1.9 + this.rnd(0.4)).addScaledVector(b.crossVectors(c.fwd, c.up), s).addScaledVector(c.up, 0.35);
    if (c.boosting) for (let i = 0; i < 3; i++) if (roll(60)) {
      rear(this.rnd(0.9)); d.copy(c.vel).multiplyScalar(0.72).addScaledVector(c.fwd, -9); d.x += this.rnd(5); d.y += this.rnd(5); d.z += this.rnd(5);
      S.add(a, d, 0.3 + Math.random() * 0.25, 3.2, 1.7, 0.5, 0.5, 2);
    }
    if (c.drift && c.grounded) for (const s of [-1, 1]) if (roll(50)) {
      rear(s); const hot = c.driftT > 0.45;
      d.copy(c.vel).multiplyScalar(0.35).addScaledVector(c.up, 4 + this.rnd(4)); d.x += this.rnd(7); d.y += this.rnd(7); d.z += this.rnd(7);
      S.add(a, d, 0.35 + Math.random() * 0.3, hot ? 3.2 : 0.5, hot ? 1.5 : 1.3, hot ? 0.2 : 2.2, 0.22, -22);
    }
    if (c.grounded && c.vel.lengthSq() > 500 && roll(26)) {
      rear(this.rnd(2)); const e = c.raw ?? 0;
      d.copy(c.vel).multiplyScalar(0.25).addScaledVector(c.up, 2.5);
      S.add(a, d, 0.8, 0.04 + e * 0.25, 0.07 + e * 0.15, 0.09 + e * 0.06, 1.9, 2);
    }
    if (c.state === 'ember' || c.state === 'down') for (let i = 0; i < 4; i++) if (roll(48)) {
      a.copy(p).addScaledVector(c.fwd, this.rnd(3.4)).addScaledVector(b.crossVectors(c.fwd, c.up), this.rnd(1.8)).addScaledVector(c.up, 0.6 + Math.random() * 0.7);
      d.copy(c.vel).multiplyScalar(0.55).addScaledVector(c.up, 3 + Math.random() * 4); d.x += this.rnd(2); d.y += this.rnd(2); d.z += this.rnd(2);
      const f = c.state === 'down' ? 1 : 0.35 + 0.65 * c.flame;
      S.add(a, d, 0.35 + Math.random() * 0.4, 1.15 * f, (0.2 + Math.random() * 0.25) * f, 0.02, 1.15 * f + 0.2, 9);
    }
    if (c.state === 'runner' && c.heat > 0.35 && roll(c.heat * 70)) {
      a.copy(p).addScaledVector(c.fwd, this.rnd(3)).addScaledVector(c.up, 0.9); d.copy(c.vel).multiplyScalar(0.6).addScaledVector(c.up, 4);
      S.add(a, d, 0.6, 1.1 * c.heat, 0.3 * c.heat, 0.08, 0.8, 5);
    }
  }
  burst(pos, n, col, speed, size, life = 0.9, lift = -16) {
    for (let i = 0; i < n; i++) {
      d.randomDirection().multiplyScalar(speed * (0.3 + Math.random())); a.copy(pos).addScaledVector(q.copy(pos).normalize(), 1);
      if (d.dot(q) < 0) d.addScaledVector(q, -1.6 * d.dot(q));
      const k = 0.6 + Math.random() * 0.8;
      this.sparks.add(a, d, life * (0.4 + Math.random() * 0.8), col[0] * k, col[1] * k, col[2] * k, size * (0.5 + Math.random()), lift);
    }
  }
}
