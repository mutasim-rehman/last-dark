import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COMMON, U } from './glsl.js';

// Parts: 0 paint, 1 trim, 2 glass, 3 head lamp, 4 tail lamp, 5 rim, 6 accent
const part = (g, p) => {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g.computeVertexNormals();
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(p), 1));
  return g;
};
/** Skin a body through cross-sections: [z, halfWidthBottom, halfWidthTop, yBottom, yTop, shoulder 0..1] */
function loft(secs, p) {
  const ring = ([z, wb, wt, y0, y1, k]) => {
    const ys = y0 + (y1 - y0) * k;
    return [[-wb * 0.9, y0], [-wb, y0 + (ys - y0) * 0.4], [-wb * 0.99, ys], [-wt, y1], [0, y1 + 0.03],
      [wt, y1], [wb * 0.99, ys], [wb, y0 + (ys - y0) * 0.4], [wb * 0.9, y0]].map(([x, y]) => [x, y, z]);
  };
  const rs = secs.map(ring), pos = [], n = rs[0].length;
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let i = 0; i < rs.length - 1; i++) for (let j = 0; j < n; j++) {
    const a = rs[i][j], b = rs[i][(j + 1) % n], c = rs[i + 1][j], d = rs[i + 1][(j + 1) % n];
    tri(a, c, b); tri(b, c, d);
  }
  for (const [r, f] of [[rs[0], 1], [rs.at(-1), 0]]) for (let j = 1; j < n - 1; j++) f ? tri(r[0], r[j], r[j + 1]) : tri(r[0], r[j + 1], r[j]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return part(g, p);
}
const box = (w, h, d, x, y, z, p, rx = 0, rz = 0) => part(new THREE.BoxGeometry(w, h, d).rotateX(rx).rotateZ(rz).translate(x, y, z), p);
const both = (f) => [f(1), f(-1)];

// Forward is -z here; the group's lookAt basis handles the rest.
const BODIES = [
  { // 0: Wedge
    wheels: [1.02, 0.48, -1.42, 1.38], r: [0.46, 0.52],
    build: () => [
      loft([[-2.35, 0.72, 0.55, 0.32, 0.46, 0.6], [-1.9, 0.86, 0.7, 0.26, 0.62, 0.6], [-0.8, 0.9, 0.72, 0.24, 0.84, 0.62], [0.4, 0.92, 0.74, 0.24, 0.95, 0.62], [1.5, 0.95, 0.8, 0.28, 1.06, 0.7], [2.1, 0.9, 0.8, 0.42, 1.0, 0.7]], 0),
      loft([[-0.95, 0.62, 0.5, 0.8, 0.84, 0.5], [-0.15, 0.68, 0.46, 0.8, 1.24, 0.4], [0.6, 0.66, 0.44, 0.8, 1.28, 0.4], [1.5, 0.56, 0.4, 0.8, 1.08, 0.4]], 2),
      ...both((s) => loft([[-2.0, 0.24, 0.16, 0.3, 0.7, 0.7], [-1.45, 0.3, 0.2, 0.62, 1.0, 0.7], [-0.9, 0.24, 0.16, 0.3, 0.76, 0.7]], 0).translate(s * 0.98, 0, 0)),
      ...both((s) => loft([[0.7, 0.24, 0.16, 0.3, 0.8, 0.7], [1.38, 0.33, 0.22, 0.7, 1.12, 0.7], [2.0, 0.26, 0.18, 0.4, 0.92, 0.7]], 0).translate(s * 0.98, 0, 0)),
      box(2.1, 0.06, 0.5, 0, 1.5, 1.95, 1, 0.12), ...both((s) => box(0.07, 0.5, 0.35, s * 0.72, 1.25, 1.92, 1)),
      box(1.3, 0.07, 0.06, 0, 0.53, -2.2, 3), box(1.7, 0.08, 0.06, 0, 0.86, 2.12, 4),
      box(1.9, 0.08, 3.3, 0, 0.22, 0.05, 1), ...both((s) => box(0.05, 0.05, 2.0, s * 0.95, 0.5, 0.0, 6)),
    ],
  },
  { // 1: Rover, all wheels and cage
    wheels: [1.15, 0.62, -1.35, 1.35], r: [0.64, 0.64],
    build: () => [
      loft([[-1.95, 0.5, 0.4, 0.55, 0.78, 0.6], [-1.2, 0.66, 0.5, 0.45, 1.02, 0.6], [0.2, 0.72, 0.56, 0.42, 1.12, 0.6], [1.3, 0.66, 0.5, 0.48, 1.18, 0.6], [1.9, 0.5, 0.42, 0.62, 1.02, 0.6]], 0),
      loft([[-0.95, 0.5, 0.4, 1.0, 1.04, 0.5], [-0.35, 0.58, 0.46, 1.0, 1.55, 0.5], [0.55, 0.56, 0.44, 1.0, 1.56, 0.5], [0.95, 0.48, 0.38, 1.0, 1.2, 0.5]], 2),
      ...both((s) => box(0.08, 0.08, 1.5, s * 0.6, 1.66, 0.15, 1)), box(1.28, 0.08, 0.08, 0, 1.66, -0.6, 1), box(1.28, 0.08, 0.08, 0, 1.66, 0.9, 1),
      ...both((s) => box(0.08, 0.95, 0.08, s * 0.62, 1.25, 1.15, 1, 0.45)), ...both((s) => box(0.08, 0.95, 0.08, s * 0.62, 1.25, -0.82, 1, -0.45)),
      ...[-1.35, 1.35].flatMap((z) => both((s) => box(0.55, 0.12, 0.14, s * 0.85, 0.66, z, 1))),
      ...both((s) => box(0.34, 0.07, 1.05, s * 1.15, 1.3, -1.35, 0)), ...both((s) => box(0.34, 0.07, 1.05, s * 1.15, 1.3, 1.35, 0)),
      box(1.1, 0.13, 0.1, 0, 1.76, -0.6, 3), box(0.6, 0.12, 0.06, 0, 0.72, -1.96, 3), box(0.8, 0.1, 0.06, 0, 0.9, 1.9, 4),
      ...both((s) => box(0.05, 0.05, 1.6, s * 0.73, 0.8, 0.1, 6)),
    ],
  },
  { // 2: Hearse, long and mean
    wheels: [0.98, 0.5, -1.6, 1.45], r: [0.5, 0.56],
    build: () => [
      loft([[-2.6, 0.7, 0.6, 0.35, 0.8, 0.8], [-2.45, 0.8, 0.7, 0.3, 0.9, 0.8], [-0.6, 0.92, 0.8, 0.28, 0.98, 0.75], [1.2, 0.96, 0.84, 0.28, 1.02, 0.75], [2.4, 0.86, 0.74, 0.36, 0.96, 0.75], [2.55, 0.76, 0.66, 0.45, 0.88, 0.75]], 0),
      loft([[-0.55, 0.74, 0.62, 0.95, 0.99, 0.5], [0.05, 0.76, 0.6, 0.95, 1.42, 0.5], [1.7, 0.74, 0.58, 0.95, 1.46, 0.5], [2.35, 0.66, 0.52, 0.93, 1.05, 0.5]], 2),
      loft([[0.0, 0.62, 0.5, 1.4, 1.47, 0.5], [1.75, 0.6, 0.48, 1.42, 1.52, 0.5]], 0),
      box(0.55, 0.32, 0.9, 0, 1.12, -1.5, 1), ...[-0.3, 0, 0.3].map((z) => box(0.4, 0.14, 0.12, 0, 1.32, -1.5 + z, 5)),
      ...both((s) => box(0.36, 0.12, 0.06, s * 0.46, 0.72, -2.6, 3)), ...both((s) => box(0.14, 0.42, 0.06, s * 0.68, 0.76, 2.52, 4)),
      ...both((s) => part(new THREE.CylinderGeometry(0.08, 0.08, 1.7, 6).rotateX(Math.PI / 2).translate(s * 0.98, 0.3, 0.1), 5)),
      box(1.7, 0.08, 4.4, 0, 0.26, 0, 1), ...both((s) => box(0.05, 0.05, 3.0, s * 0.95, 0.62, 0.1, 6)),
    ],
  },
];
export const BODY_NAMES = ['Wedge', 'Rover', 'Hearse'];
const cache = BODIES.map((b) => { let g; return () => (g ||= mergeGeometries(b.build())); });

const wheelGeo = (() => {
  const tyre = part(new THREE.CylinderGeometry(1, 1, 0.72, 14).rotateZ(Math.PI / 2), 1);
  const hub = part(new THREE.CylinderGeometry(0.62, 0.62, 0.76, 6).rotateZ(Math.PI / 2), 5);
  const glow = part(new THREE.TorusGeometry(0.72, 0.045, 4, 14).rotateY(Math.PI / 2).scale(1, 1, 1), 6);
  return mergeGeometries([tyre, hub, glow.clone().translate(0.38, 0, 0), glow.translate(-0.38, 0, 0)]);
})();

const vtx = /* glsl */`
attribute float aPart; varying vec3 vW,vN,vL; flat varying float vP;
void main(){ vP=aPart; vL=position; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`;
const frag = /* glsl */`
${COMMON}
uniform vec3 uPaint; uniform float uHeat,uFire,uBrake,uBoost,uGhost,uSelf; varying vec3 vW,vN,vL; flat varying float vP;
void main(){
  vec3 n=normalize(vN), u=normalize(vW), V=normalize(cameraPosition-vW), r=reflect(-V,n), s=sunDirAt(u);
  float p=vP; bool paint=p<.5, glass=p>1.5&&p<2.5;
  vec3 base=paint?uPaint:glass?vec3(.03,.035,.05):p>4.5&&p<5.5?vec3(.55):vec3(.06,.06,.07);
  base=mix(base,vec3(.025,.02,.02),uFire*(paint?.93:.6));
  vec3 glow=vec3(0.);
  if(p>2.5&&p<3.5) glow=mix(vec3(5.,4.3,3.1),vec3(6.,1.2,.1),uFire);
  if(p>3.5&&p<4.5) glow=vec3(3.4,.12,.07)*(.5+1.3*uBrake)+vec3(1.,.55,.2)*uBoost*4.;
  if(p>5.5) glow=uPaint*1.7*(1.-uFire)+vec3(3.,.5,.05)*uFire;
  Lit L=light(vW,n,base,base*2.2,vec3(0.),1.);
  vec3 c=L.col+glow;
  // Reflections: horizon, sky, sun.
  float fr=.04+.96*pow(1.-max(dot(n,V),0.),5.); fr=paint?fr*.55+.05:glass?fr+.12:fr*.2;
  float ry=dot(r,u); vec3 env=mix(vec3(.015,.05,.07)+vec3(.05,.35,.38)*exp(-abs(ry-.12)*9.),mix(vec3(1.7,.95,.5),vec3(.5,.32,.4),smoothstep(0.,.6,ry)),L.e);
  c+=env*fr*(1.-uFire*.8);
  c+=vec3(6.,3.6,1.8)*pow(max(dot(r,s),0.),90.)*L.e*(paint||glass?1.:.2);
  c+=uPaint*pow(1.-max(dot(n,V),0.),3.)*(1.-L.e)*(uSelf*.16+.22)*(1.-uFire); // keeps rivals readable in the dark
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
  constructor(scene, car, self) {
    this.scene = scene; this.car = car; this.self = self;
    this.key = `${car.body}|${car.color}|${car.name}`;
    const B = BODIES[car.body] ?? BODIES[0];
    this.paint = new THREE.Color(PAINTS[car.color % PAINTS.length]);
    this.u = { ...U, uPaint: { value: this.paint }, uHeat: { value: 0 }, uFire: { value: 0 }, uBrake: { value: 0 }, uBoost: { value: 0 }, uGhost: { value: 0 }, uSelf: { value: self ? 1 : 2 } };
    const mat = this.mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: vtx, fragmentShader: frag });
    this.group = new THREE.Group();
    this.bodyMesh = new THREE.Mesh((cache[car.body] ?? cache[0])(), mat);
    this.bodyMesh.layers.enable(1);
    this.group.add(this.bodyMesh);
    this.wheels = [];
    const [wx, , fz, rz] = B.wheels;
    for (const [sx, z, r, front] of [[-1, fz, B.r[0], 1], [1, fz, B.r[0], 1], [-1, rz, B.r[1], 0], [1, rz, B.r[1], 0]]) {
      const w = new THREE.Mesh(wheelGeo, mat); w.scale.set(0.5, r, r); w.position.set(sx * wx, r, z); w.layers.enable(1);
      w.rotation.order = 'YXZ'; w.userData = { r, front, y: r }; this.group.add(w); this.wheels.push(w);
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
    this.lean += (Math.max(-0.2, Math.min(0.2, (c.yaw ?? 0) * vf * 0.0016 + (c.drift ? c.driftDir * 0.05 : 0))) - this.lean) * (1 - Math.exp(-dt * 8));
    this.pitch += (Math.max(-0.07, Math.min(0.09, acc * 0.0012)) - this.pitch) * (1 - Math.exp(-dt * 7));
    this.bodyMesh.rotation.set(this.pitch, 0, this.lean);
    if (c.grounded && this.air > 0.3) this.squash = -Math.min(0.22, this.air * 0.2);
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
