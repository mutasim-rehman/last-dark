import * as THREE from 'three';
import { BASE, COMMON, U } from './glsl.js';

/** Ballistic particles. The CPU writes a birth record; the GPU does the rest. */
export class Sparks {
  constructor(scene, n = 3600) {
    this.n = n; this.i = 0;
    const g = (this.g = new THREE.BufferGeometry());
    this.p = new THREE.BufferAttribute(new Float32Array(n * 4), 4); // pos, birth
    this.v = new THREE.BufferAttribute(new Float32Array(n * 4), 4); // vel, life
    this.c = new THREE.BufferAttribute(new Float32Array(n * 4), 4); // colour, size
    this.k = new THREE.BufferAttribute(new Float32Array(n), 1);     // lift
    for (const a of [this.p, this.v, this.c, this.k]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aP', this.p); g.setAttribute('aV', this.v); g.setAttribute('aC', this.c); g.setAttribute('aK', this.k);
    this.u = { uTime: U.uTime, uPx: { value: 800 } };
    this.m = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`uniform float uTime,uPx; attribute vec4 aP,aV,aC; attribute float aK; varying vec3 vC; varying float vA;
        void main(){ float t=uTime-aP.w, k=t/aV.w; if(k<0.||k>1.||aV.w<=0.){ gl_Position=vec4(9.); gl_PointSize=0.; vA=0.; vC=vec3(0.); return; }
          vec3 up=normalize(aP.xyz); float drag=(1.-exp(-t*2.2))/2.2; vec3 p=aP.xyz+aV.xyz*drag+up*aK*t*t*.5;
          vC=aC.rgb; vA=(1.-k)*(1.-k)*min(1.,k*12.); vec4 mv=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv; gl_PointSize=min(90.,aC.w*uPx*(1.+k*.8)/-mv.z); }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=exp(-r*r*3.5)-.03; if(a<=0.) discard; gl_FragColor=vec4(vC*vA*a,1.); }`,
    }));
    this.m.frustumCulled = false; this.m.renderOrder = 8; scene.add(this.m);
  }
  add(p, v, life, r, g, b, size, lift) {
    const i = this.i; this.i = (i + 1) % this.n;
    this.p.setXYZW(i, p.x, p.y, p.z, U.uTime.value); this.v.setXYZW(i, v.x, v.y, v.z, life);
    this.c.setXYZW(i, r, g, b, size); this.k.setX(i, lift); this.dirty = true;
  }
  flush() { if (this.dirty) { this.p.needsUpdate = this.v.needsUpdate = this.c.needsUpdate = this.k.needsUpdate = true; this.dirty = false; } }
}

/** A light ribbon behind each car. It shows you who went where. */
export class Trail {
  constructor(scene, color) {
    const n = (this.n = 90);
    this.scene = scene; this.pts = []; this.acc = 0;
    const g = (this.g = new THREE.BufferGeometry()), id = [];
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.a = new THREE.BufferAttribute(new Float32Array(n * 2), 1).setUsage(THREE.DynamicDrawUsage);
    const sd = new Float32Array(n * 2); for (let i = 0; i < n; i++) { sd[i * 2] = -1; sd[i * 2 + 1] = 1; }
    g.setAttribute('aS', new THREE.BufferAttribute(sd, 1));
    for (let i = 0; i < n - 1; i++) id.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setAttribute('position', this.pos); g.setAttribute('aA', this.a); g.setIndex(id);
    this.u = { ...U, uCol: { value: new THREE.Color(color) }, uFire: { value: 0 } };
    this.m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float aA,aS; varying float vA,vS; varying vec3 vW; void main(){ vA=aA; vS=aS; vW=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
      fragmentShader: /* glsl */`${COMMON} uniform vec3 uCol; uniform float uFire; varying float vA,vS; varying vec3 vW;
        void main(){ float e=expo(normalize(vW)); float f=vA*vA; vec3 c=mix(uCol*uCol*1.5,vec3(3.4,.62,.07)*(.5+vn(vW*.7+vec3(0.,uTime*2.,0.))),uFire); float w=1.-vS*vS; w=mix(w*w*.6+smoothstep(.35,.0,abs(abs(vS)-.62))*.5,w,uFire); gl_FragColor=vec4(c*f*w*mix(.62,.16,e*(1.-uFire))*(1.+uFire*.5),1.); }`,
    }));
    this.m.frustumCulled = false; this.m.renderOrder = 5; scene.add(this.m);
    this.r = new THREE.Vector3();
  }
  update(c, dt, fire, jump) {
    this.u.uFire.value = fire;
    if (jump) this.pts.length = 0;
    this.acc += dt;
    const p = c.shown ?? c.pos;
    if (this.acc > 0.035 || !this.pts.length) {
      this.acc = 0;
      this.r.crossVectors(c.fwd, c.up);
      this.pts.unshift({ x: p.x + c.up.x * 0.35 - c.fwd.x * 1.9, y: p.y + c.up.y * 0.35 - c.fwd.y * 1.9, z: p.z + c.up.z * 0.35 - c.fwd.z * 1.9, rx: this.r.x, ry: this.r.y, rz: this.r.z, s: Math.min(1, c.vel.length() / 40) * (c.boosting ? 1.25 : 0.8) });
      if (this.pts.length > this.n) this.pts.pop();
    }
    const P = this.pos.array, A = this.a.array, k = this.pts.length;
    for (let i = 0; i < this.n; i++) {
      const q = this.pts[Math.min(i, k - 1)], w = (fire > 0.5 ? 0.95 : 0.5) * (1 - i / this.n * 0.5), o = i * 6;
      P[o] = q.x - q.rx * w; P[o + 1] = q.y - q.ry * w; P[o + 2] = q.z - q.rz * w;
      P[o + 3] = q.x + q.rx * w; P[o + 4] = q.y + q.ry * w; P[o + 5] = q.z + q.rz * w;
      A[i * 2] = A[i * 2 + 1] = i < k ? (1 - i / this.n) * q.s : 0;
    }
    this.pos.needsUpdate = this.a.needsUpdate = true;
  }
  dispose() { this.scene.remove(this.m); this.g.dispose(); this.m.material.dispose(); }
}

/** Drifting motes: fireflies by night, embers at the burn front, dust by day. */
export function buildMotes(scene, n = 2600) {
  const g = new THREE.BufferGeometry(), a = new Float32Array(n * 3), s = new Float32Array(n);
  for (let i = 0; i < n * 3; i++) a[i] = Math.random() * 130;
  for (let i = 0; i < n; i++) s[i] = Math.random();
  g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 1));
  const u = { ...U, uPx: { value: 800 }, uC: { value: new THREE.Vector3() } };
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`${BASE} uniform float uPx; uniform vec3 uC; attribute float aS; varying vec3 vC;
      void main(){ vec3 up=normalize(uC); vec3 q=position+up*uTime*(1.5+aS*5.)+vec3(sin(uTime*.7+aS*40.),cos(uTime*.5+aS*70.),sin(uTime*.6+aS*20.))*1.6;
        vec3 p=uC+mod(q-uC,130.)-65.; vec3 u=normalize(p); float gp=darkGap(u), e=expo(u);
        float band=smoothstep(-26.,4.,gp)*smoothstep(70.,14.,gp), dark=1.-smoothstep(-30.,0.,gp);
        vec3 c=P_burn*1.35*band*step(.35,aS)+(P_tintA*2.1+vec3(.03))*dark*step(.86,aS)*(.5+.5*sin(uTime*2.+aS*300.))+vec3(1.,.72,.45)*.32*e*(1.-band);
        float d=distance(p,cameraPosition); vC=c*smoothstep(65.,40.,distance(p,uC))*smoothstep(1.5,6.,d);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); gl_PointSize=min(26.,(.12+aS*.16)*uPx/d); }`,
    fragmentShader: `varying vec3 vC; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(vC*smoothstep(1.,.1,r),1.); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 6; scene.add(m);
  return u;
}

/** Flare shells. */
export class Shells {
  constructor(scene) {
    this.items = Array.from({ length: 4 }, () => {
      const u = { uA: { value: 0 } };
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 20), new THREE.ShaderMaterial({
        uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        vertexShader: `varying vec3 vN,vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(position); gl_Position=projectionMatrix*viewMatrix*w; }`,
        fragmentShader: `uniform float uA; varying vec3 vN,vW; void main(){ float f=pow(1.-abs(dot(normalize(vN),normalize(cameraPosition-vW))),3.); gl_FragColor=vec4(vec3(2.6,1.3,.4)*f*uA,1.); }`,
      }));
      m.visible = false; m.renderOrder = 9; scene.add(m); return { m, u };
    });
  }
  update(pulses, now) {
    this.items.forEach(({ m, u }, i) => {
      const p = pulses[pulses.length - 1 - i], a = p ? now - p.at : 9;
      m.visible = a >= 0 && a < 0.7;
      U.uPulse.value[i].set(p?.pos.x ?? 0, p?.pos.y ?? 0, p?.pos.z ?? 0, a >= 0 && a < 1.4 ? a : -1);
      if (m.visible) { m.position.copy(p.pos); m.scale.setScalar(2 + 27 * (1 - Math.exp(-a * 6))); u.uA.value = Math.exp(-a * 5); }
    });
  }
}
