// Night pools: still water in the bottom of the craters.
// The nearest pool is a true mirror: the world is drawn a second time, upside down, and shown on its surface.
// Pools further off only mirror the sky. The ground under a pool gets nets of moving light (see terrain.js).
import * as THREE from 'three';
import { R, CRATERS, heightAt } from '../world/planet.js';
import { COMMON, U, MAX_POOLS } from './glsl.js';
import { gfx } from './gfx.js';

const RINGS = 14, SEGS = 48, MAX_RAD = 19;

const vtx = /* glsl */`
attribute float aD; uniform mat4 uMirrorM; varying vec3 vW; varying float vD; varying vec4 vUv;
void main(){ vW=position; vD=aD; vUv=uMirrorM*vec4(position,1.); gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`;

const frag = /* glsl */`
${COMMON}
uniform sampler2D tMirror; uniform float uMirror; varying vec3 vW; varying float vD; varying vec4 vUv;
void main(){
  vec3 u=normalize(vW), N=normalize(cross(dFdx(vW),dFdy(vW))); if(dot(N,u)<0.) N=-N;
  vec3 V=normalize(cameraPosition-vW);
  vec3 t=normalize(abs(N.y)<.9?cross(N,vec3(0,1,0)):cross(N,vec3(1,0,0))), b=cross(N,t);
  vec2 p=vec2(dot(vW,t),dot(vW,b)); float T=uTime;
  // Ripples: three sizes of slow swell. gr is the slope of the surface.
  vec4 r1=vnd(vec3(p*.5+vec2(T*.19,T*.11),T*.22)), r2=vnd(vec3(p*1.6-vec2(T*.27,-T*.15),T*.4+4.)), r3=vnd(vec3(p*4.3+vec2(-T*.4,T*.5),T*.7+9.));
  float px=length(fwidth(vW));   // small ripples fade out before they turn to glitter in the distance
  vec2 gr=r1.yz*.04+r2.yz*.034*smoothstep(.5,.12,px)+r3.yz*.012*smoothstep(.2,.05,px);
  // Wakes: rings run out from every car that is in the water.
  for(int i=0;i<${10};i++){ if(uCarP[i].w<.5) continue;
    vec3 d=vW-uCarP[i].xyz; float up=dot(d,N); vec2 q=vec2(dot(d,t),dot(d,b)); float r=length(q);
    if(r<12.&&abs(up+.6)<1.5) gr+=q/max(r,.2)*cos(r*1.25-T*4.)*pow(smoothstep(12.,1.5,r),2.)*smoothstep(.3,2.,r)*.06*smoothstep(.4,.1,px); }
  vec3 n=normalize(N-(t*gr.x+b*gr.y));
  float nv=max(dot(n,V),0.), F=.05+.95*pow(1.-nv,4.), e=expo(u);
  vec3 r=reflect(-V,n); if(dot(r,N)<.02) r=normalize(r+N*(.02-dot(r,N))*2.);
  vec3 refl=skyMirror(r,u,e);
  float mir=uMirror*F_REFL;
  if(mir>0.){ // four taps: thin bright things would otherwise break into dots
    vec2 uv=clamp(vUv.xy/vUv.w+gr*.3,.004,.996), o=vec2(.0016,.0028);
    vec3 m=texture2D(tMirror,uv+o).rgb+texture2D(tMirror,uv-o).rgb+texture2D(tMirror,uv+o*vec2(1,-1)).rgb+texture2D(tMirror,uv-o*vec2(1,-1)).rgb;
    refl=mix(refl,min(m*.25,vec3(9.)),mir); }
  // The water itself: clear at the rim, dark and coloured where it is deep.
  float depth=max(vD,0.), deep=1.-exp(-depth*3.4), shore=smoothstep(0.,.06,vD);
  vec3 body=mix(P_deep*2.4+P_airNight*.10,P_skyHigh*.30*uPower,smoothstep(0.,.6,e));
  vec3 col=refl*F+body*(1.-F)*deep;
  float alpha=F+(1.-F)*deep*.93;
  // Glints: the sun, and the lamps of anything that drives by.
  vec3 s=sunDirAt(u);
  Lit L; L.e=e; L.sh=e>.003?sunShadow(vW,N):1.; L.direct=1.; L.col=vec3(0.);
  L.sun=mix(P_sunLow,P_sunHigh,smoothstep(.03,.42,max(dot(s,u),0.)))*uPower*smoothstep(0.,.55,e)*(1.-.75*mir);
  col+=shine(vW,n,.2,.03,L)*step(.5,F_ROUGH+F_REFL);
  // A thin line of light where water meets land.
  float edge=smoothstep(.2,.02,vD)*(1.-smoothstep(0.,.3,e))*(.55+.45*sin(T*1.1+p.x*.7+p.y*.5));
  col+=mix(P_tintA,P_tintB,.5)*edge*.55; alpha=min(alpha+edge*.25,1.);
  gl_FragColor=vec4(fogIt(col/max(alpha,.001),vW,e)*alpha*shore,alpha*shore);
}`;

const up = new THREE.Vector3(), tx = new THREE.Vector3(), bx = new THREE.Vector3(), p = new THREE.Vector3(), v = new THREE.Vector3();
const basis = (d) => { up.fromArray(d); tx.set(0, 1, 0); if (Math.abs(up.y) > 0.9) tx.set(1, 0, 0); tx.crossVectors(up, tx).normalize(); bx.crossVectors(up, tx); };
/** How far the flat water stands above the ground at a point on the plane. */
const depthAt = (pt) => pt.length() - R - heightAt(pt.x, pt.y, pt.z);

export function buildWater(scene) {
  const uni = { ...U, tMirror: { value: null }, uMirrorM: { value: new THREE.Matrix4() }, uMirror: { value: 0 } };
  const opts = { vertexShader: vtx, fragmentShader: frag, transparent: true, depthWrite: false, premultipliedAlpha: true };
  const plain = new THREE.ShaderMaterial({ ...opts, uniforms: { ...uni, uMirror: { value: 0 } } });
  const glass = new THREE.ShaderMaterial({ ...opts, uniforms: uni });
  const group = new THREE.Group(); scene.add(group);
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  uni.tMirror.value = rt.texture;
  const vcam = new THREE.PerspectiveCamera();
  let pools = [], near = null;

  const rebuild = () => {
    for (const q of pools) { group.remove(q.mesh); q.mesh.geometry.dispose(); }
    pools = []; near = null;
    for (const c of CRATERS) {
      basis(c.d);
      // The lowest ground near the middle sets the level.
      let low = heightAt(...c.d);
      for (let k = 0; k < 12; k++) { const a = k / 12 * 6.2832, r = 1 + (k % 3) * 1.6; p.copy(up).multiplyScalar(R).addScaledVector(tx, Math.cos(a) * r).addScaledVector(bx, Math.sin(a) * r); low = Math.min(low, heightAt(p.x, p.y, p.z)); }
      const centre = up.clone().multiplyScalar(R + low + Math.min(0.85, Math.max(0.5, c.depth * 0.085)));
      // Walk out until the ground rises through the surface.
      let rad = 0, open = false;
      for (let k = 0; k < 32 && !open; k++) {
        const a = k / 32 * 6.2832; let r = 0.5;
        for (; r < MAX_RAD; r += 0.5) { p.copy(centre).addScaledVector(tx, Math.cos(a) * r).addScaledVector(bx, Math.sin(a) * r); if (depthAt(p) < 0) break; }
        if (r >= MAX_RAD) open = true; // the bowl leaks on this side
        rad = Math.max(rad, r);
      }
      if (open || rad < 3.5) continue;
      rad += 0.8;
      const pos = [centre.x, centre.y, centre.z], dep = [depthAt(centre)], idx = [];
      for (let j = 1; j <= RINGS; j++) for (let i = 0; i < SEGS; i++) {
        const a = i / SEGS * 6.2832, r = rad * j / RINGS;
        p.copy(centre).addScaledVector(tx, Math.cos(a) * r).addScaledVector(bx, Math.sin(a) * r);
        pos.push(p.x, p.y, p.z); dep.push(depthAt(p));
        const i2 = (i + 1) % SEGS, o = 1 + (j - 1) * SEGS;
        if (j === 1) idx.push(0, o + i, o + i2); else idx.push(o - SEGS + i, o + i, o + i2, o - SEGS + i, o + i2, o - SEGS + i2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aD', new THREE.Float32BufferAttribute(dep, 1)); g.setIndex(idx);
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, plain); mesh.matrixAutoUpdate = false; mesh.renderOrder = 2; group.add(mesh);
      pools.push({ mesh, centre, n: up.clone(), rad, dist: 0 });
    }
  };
  rebuild();

  const plane = new THREE.Plane(), clip = new THREE.Vector4(), q4 = new THREE.Vector4(), look = new THREE.Vector3(), tgt = new THREE.Vector3();
  return {
    get count() { return pools.length; },
    pools: () => pools,
    rebuild,
    setSize(w, h) { rt.setSize(Math.max(4, Math.ceil(w / 2)), Math.max(4, Math.ceil(h / 2))); },
    /** Pick the pools near the camera. The shaders hear about the nearest few, and one of them becomes the mirror. */
    update(cam, space) {
      group.visible = gfx.water && space < 0.5;
      const slots = U.uPool.value;
      if (!group.visible) { for (const s of slots) s.w = 0; near = null; return; }
      for (const q of pools) q.dist = q.centre.distanceTo(cam.position);
      const by = pools.slice().sort((a, b) => a.dist - b.dist);
      for (let i = 0; i < MAX_POOLS; i++) { const q = by[i]; if (q && q.dist < 400) slots[i].set(q.centre.x, q.centre.y, q.centre.z, q.rad); else slots[i].w = 0; }
      // Keep the same mirror until another pool is clearly closer, so it does not flicker between two.
      const best = by[0];
      if (!near || (best !== near && best.dist < near.dist - 8)) near = best ?? null;
      const k = near && gfx.has('refl') ? Math.min(1, Math.max(0, (95 - (near.dist - near.rad)) / 25)) : 0;
      this.amount = k > 0 && v.subVectors(cam.position, near.centre).dot(near.n) > 0.15 ? k : 0;
      for (const q of pools) q.mesh.material = q === near && this.amount > 0 ? glass : plain;
      uni.uMirror.value = this.amount;
    },
    amount: 0,
    /** Draw the world as the nearest pool sees it. */
    mirror(renderer, sceneIn, cam) {
      if (!(this.amount > 0) || !near) return false;
      const n = near.n, c = near.centre;
      // The camera, flipped through the water.
      v.subVectors(c, cam.position).reflect(n).negate().add(c);
      cam.getWorldDirection(look).add(cam.position);
      tgt.subVectors(c, look).reflect(n).negate().add(c);
      vcam.position.copy(v); vcam.up.set(0, 1, 0).applyQuaternion(cam.quaternion).reflect(n); vcam.lookAt(tgt);
      vcam.near = cam.near; vcam.far = cam.far; vcam.updateMatrixWorld();
      vcam.projectionMatrix.copy(cam.projectionMatrix);
      uni.uMirrorM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse);
      // Cut away everything below the surface, so the ground under the pool does not show in the mirror.
      plane.setFromNormalAndCoplanarPoint(n, c).applyMatrix4(vcam.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const m = vcam.projectionMatrix.elements;
      q4.set((Math.sign(clip.x) + m[8]) / m[0], (Math.sign(clip.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]);
      clip.multiplyScalar(2 / clip.dot(q4));
      m[2] = clip.x; m[6] = clip.y; m[10] = clip.z + 1 - 0.003; m[14] = clip.w;
      vcam.projectionMatrixInverse.copy(vcam.projectionMatrix).invert();
      group.visible = false;
      renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sceneIn, vcam); renderer.setRenderTarget(null);
      group.visible = true;
      return true;
    },
  };
}
