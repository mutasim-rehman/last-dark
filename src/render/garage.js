// The showroom in the menu: the car you picked, on a turntable, under studio lights.
// It draws on its own small canvas with its own renderer, so the game behind it is untouched.
import * as THREE from 'three';
import { CarView } from './cars.js';

const DISC = 3.1;
const floorFrag = /* glsl */`
uniform vec3 uPaint; varying vec2 vQ;
void main(){
  float r=length(vQ)/${DISC.toFixed(1)};
  vec3 c=vec3(.016,.02,.03)*(1.-.45*r);
  float ring=smoothstep(.02,.006,abs(r-.9)), halo=exp(-pow((r-.9)*8.,2.));
  c+=uPaint*(ring*1.4+halo*.26);
  vec2 q=vQ/vec2(1.3,2.75); float sh=exp(-pow(dot(q,q),1.4)*1.1);   // the car's shadow
  c*=1.-sh*.8;
  float a=smoothstep(1.,.96,r)*mix(.7,.96,sh)+ring*.25;
  gl_FragColor=vec4(pow(c,vec3(1./2.2)),min(a,1.));
}`;

export class Garage {
  constructor(canvas) {
    this.canvas = canvas;
    const r = (this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.setClearColor(0, 0);
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.5, 80);
    this.paint = new THREE.Color();
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(DISC, 56).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { uPaint: { value: this.paint } }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vQ; void main(){ vQ=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: floorFrag,
    }));
    this.floor.position.y = -0.01; this.scene.add(this.floor);
    this.car = { body: -1, color: -1, name: '', state: 'runner', heat: 0, flame: 1, grounded: true, steer: 0.5, yaw: 0, drift: 0, driftDir: 0, boosting: false, immune: 0, input: { brake: 0 },
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), fwd: new THREE.Vector3(0, 0, 1) };
    this.angle = 0.7; this.auto = true; this.drag = null; this.rest = 0; this.vel = 0.28; this.w = 0; this.h = 0;
    canvas.style.touchAction = 'none'; canvas.style.cursor = 'grab';
    canvas.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX, id: e.pointerId }; this.vel = 0; canvas.setPointerCapture?.(e.pointerId); canvas.style.cursor = 'grabbing'; e.preventDefault(); });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      const d = (e.clientX - this.drag.x) * 0.011; this.drag.x = e.clientX; this.angle += d; this.vel = d * 60;
    });
    const end = (e) => { if (this.drag && e.pointerId === this.drag.id) { this.drag = null; this.rest = 1.4; canvas.style.cursor = 'grab'; } };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    this.resize();
  }
  /** Show this body in this paint. Cheap to call with the same pair again. */
  set(body, color) {
    if (this.view && this.car.body === body && this.car.color === color) return;
    this.view?.dispose();
    this.car.body = body; this.car.color = color;
    this.view = new CarView(this.scene, this.car, true, true);
    this.paint.copy(this.view.paint);
  }
  resize() {
    const c = this.canvas, w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return false;
    if (w === this.w && h === this.h) return true;
    this.w = w; this.h = h;
    this.r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); this.r.setSize(w, h, false);
    const cam = this.cam, a = w / h, t = Math.tan(cam.fov * Math.PI / 360);
    cam.aspect = a; cam.updateProjectionMatrix();
    // Far enough back to hold the whole turntable, whatever shape the canvas is.
    const d = Math.max(8.4, (DISC * 2.0) / (2 * t * a));
    cam.position.set(0, d * 0.25, d); cam.lookAt(0, 0.5, 0);
    return true;
  }
  frame(dt, time) {
    if (!this.view || !this.resize()) return;
    if (this.canvas.checkVisibility && !this.canvas.checkVisibility({ visibilityProperty: true })) return;
    if (!this.drag) {
      this.rest = Math.max(0, this.rest - dt);
      const want = this.auto && this.rest <= 0 ? 0.28 : 0;
      this.vel += (want - this.vel) * (1 - Math.exp(-dt * (this.rest > 0 ? 3 : 1.5)));
      this.angle += this.vel * dt;
    }
    const a = this.angle;
    this.car.fwd.set(Math.sin(a), 0, Math.cos(a));
    this.floor.rotation.y = a;
    this.view.u.uTime.value = time;
    this.view.update(Math.max(dt, 1e-3), 0, false);
    this.r.render(this.scene, this.cam);
  }
}
