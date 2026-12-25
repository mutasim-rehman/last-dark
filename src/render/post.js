// Volumetric fog. For every pixel we walk from the eye to whatever the pixel shows and add up
// the mist on the way: how thick it is, and how much light reaches it there.
// Mist that sits in a stone's shadow stays dark, which is what draws shafts of light at dawn.
// It runs at a third of the size and is laid back over the picture with care at the edges of near things.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { COMMON, U, MAX_CARS, MAX_PULSES } from './glsl.js';

const quadV = `varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }`;

const march = /* glsl */`
${COMMON}
uniform sampler2D tDepth; uniform mat4 uInvP,uCamW; uniform vec3 uCam; uniform float uAmt; varying vec2 v;
float shadow1(vec3 p){
  if(uShadowOn<.5) return 1.;
  vec4 q=uShadowM*vec4(p,1.); vec3 c=q.xyz*.5+.5; vec2 e=abs(c.xy-.5)*2.;
  if(max(e.x,e.y)>=1.||c.z>1.) return 1.;
  return step(c.z-.0008,textureLod(uShadow,c.xy,0.).r);
}
void main(){
  float z=textureLod(tDepth,v,0.).r;
  vec4 q=uInvP*vec4(v*2.-1.,z*2.-1.,1.); vec3 wp=(uCamW*vec4(q.xyz/q.w,1.)).xyz;
  vec3 rd=wp-uCam; float far=length(rd); rd/=far; float tmax=min(far,250.);
  float j=ign(gl_FragCoord.xy);
  vec3 S=vec3(0.); float T=1.;
  // Which cars does this line of sight pass close to? The rest are skipped at every step.
  float hit[${MAX_CARS}];
  for(int k=0;k<${MAX_CARS};k++){
    vec3 oc=uCarP[k].xyz-uCam; vec3 cp=oc-rd*clamp(dot(oc,rd),0.,tmax);
    hit[k]=uCarP[k].w>.5&&dot(cp,cp)<(uCarP[k].w<1.5?4900.:2000.)?1.:0.;
  }
  for(int i=0;i<STEPS;i++){
    if(T<.03) break;
    // Short steps near the eye, long ones far away.
    float a=float(i)/float(STEPS), b=float(i+1)/float(STEPS), t0=tmax*a*a, t1=tmax*b*b, t=mix(t0,t1,j), dt=t1-t0;
    vec3 p=uCam+rd*t, u=normalize(p); float alt=length(p)-PR;
    // Mist is heavy: it pools in the low ground and thins out with height. Slow noise tears it into banks.
    float w=vn(p*.045+vec3(uTime*.03,0.,uTime*.02));
    float d=.0034*exp(-max(alt-3.,0.)/15.)*(.25+1.8*w*w);
    if(d<2e-5) continue;
    float e=expo(u); d*=mix(1.,.75,e);   // daylight burns the mist thinner
    vec3 L=mix(P_fogNight*.8+P_airNight*.012,P_fogDay*.22*uPower,e);
    if(e>.003){
      vec3 s=sunDirAt(u); float cs=dot(rd,s);
      L+=mix(P_sunLow,P_sunHigh,.3)*uPower*smoothstep(0.,.55,e)*shadow1(p)*(.05+.95*pow(.5+.5*cs,12.));
    }
    // Lamps cut cones through the mist. Burning cars glow in it.
    vec3 lamps=vec3(0.);
    for(int k=0;k<${MAX_CARS};k++){
      if(hit[k]<.5) continue;
      float on=uCarP[k].w; vec3 dd=p-uCarP[k].xyz; float r2=dot(dd,dd); if(r2>4900.) continue;
      float r=sqrt(r2); vec3 dn=dd/max(r,.01);
      if(on<1.5) lamps+=vec3(1.,.86,.62)*smoothstep(.9,.992,dot(dn,uCarF[k]))*smoothstep(70.,6.,r)*(26./(10.+r2*.03))*.3
                    +uCarC[k]*smoothstep(9.,0.,r)*.3;
      else lamps+=vec3(1.,.3,.05)*(34./(12.+r2*.5))*2.;
    }
    L+=min(lamps,vec3(.9))*(1.-.75*e);
    for(int k=0;k<${MAX_PULSES};k++){
      float age=uPulse[k].w; if(age<0.) continue;
      float r=distance(p,uPulse[k].xyz);
      L+=vec3(1.,.72,.32)*exp(-pow((r-age*62.)*.28,2.))*exp(-age*2.6)*14.;
    }
    float tr=exp(-d*dt); S+=T*L*(1.-tr); T*=tr;
  }
  gl_FragColor=vec4(S*uAmt,mix(1.,T,uAmt));
}`;

const blend = /* glsl */`
uniform sampler2D tDiffuse,tFog,tDepth; uniform vec2 uTexel; varying vec2 v;
float lin(float z){ return 900./(3000.-z*2999.7); }
void main(){
  vec3 c=texture2D(tDiffuse,v).rgb; float z0=lin(texture2D(tDepth,v).r);
  // Take the four fog samples around this pixel, and trust the ones at the same distance most.
  vec2 g=v/uTexel-.5, base=(floor(g)+.5)*uTexel, f=fract(g); vec4 acc=vec4(0.); float ws=0.;
  for(int y=0;y<2;y++) for(int x=0;x<2;x++){
    vec2 q=base+vec2(x,y)*uTexel; float zq=lin(texture2D(tDepth,q).r);
    float w=(x==0?1.-f.x:f.x)*(y==0?1.-f.y:f.y)/(.03+abs(z0-zq)/z0*30.)+1e-5;
    acc+=texture2D(tFog,q)*w; ws+=w; }
  acc/=ws;
  gl_FragColor=vec4(c*acc.a+acc.rgb,1.);
}`;

export class FogPass extends Pass {
  constructor(cam, steps = 18) {
    super();
    this.cam = cam;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.march = new THREE.ShaderMaterial({
      defines: { STEPS: steps }, depthTest: false, depthWrite: false, vertexShader: quadV, fragmentShader: march,
      uniforms: { ...U, tDepth: { value: null }, uInvP: { value: new THREE.Matrix4() }, uCamW: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uAmt: { value: 1 } },
    });
    this.blend = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, vertexShader: quadV, fragmentShader: blend,
      uniforms: { tDiffuse: { value: null }, tFog: { value: this.rt.texture }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) } },
    });
    this.quad = new FullScreenQuad(this.march);
    this.amount = 1;
  }
  setSize(w, h) {
    const hw = Math.max(2, Math.ceil(w / 3)), hh = Math.max(2, Math.ceil(h / 3)); // mist is soft, a third of the size is enough
    this.rt.setSize(hw, hh); this.blend.uniforms.uTexel.value.set(1 / hw, 1 / hh);
  }
  render(renderer, writeBuffer, readBuffer) {
    const m = this.march.uniforms, cam = this.cam;
    m.tDepth.value = readBuffer.depthTexture; m.uInvP.value.copy(cam.projectionMatrixInverse); m.uCamW.value.copy(cam.matrixWorld);
    m.uCam.value.setFromMatrixPosition(cam.matrixWorld); m.uAmt.value = this.amount;
    this.quad.material = this.march; renderer.setRenderTarget(this.rt); this.quad.render(renderer);
    const b = this.blend.uniforms; b.tDiffuse.value = readBuffer.texture; b.tDepth.value = readBuffer.depthTexture;
    this.quad.material = this.blend; renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
  }
  dispose() { this.rt.dispose(); this.march.dispose(); this.blend.dispose(); this.quad.dispose(); }
}
