// Shared light model. Terrain, stones, plants and cars all include this,
// so one set of uniforms decides what is burning and what is safe.
import { Vector2, Vector3, Vector4, Matrix4, Color } from 'three';
import { R, ROAD_AXIS, ROAD_U, ROAD_V, ROAD_HALF } from '../world/planet.js';
import { worldOf, PAL_KEYS } from '../world/worlds.js';

export const MAX_CARS = 10, MAX_PULSES = 4, MAX_POOLS = 4;
const arr = (n, f) => Array.from({ length: n }, f);

export const U = {
  uTime: { value: 0 },
  uNight: { value: new Vector4(0, 1, 0, 1) },
  uUmbra: { value: new Vector4(0, 1, 0, -1) },
  uSoft: { value: new Vector2(0.19, 0.06) },
  uPower: { value: 1 },
  uCarP: { value: arr(MAX_CARS, () => new Vector4()) },   // xyz, w: 0 off, 1 lamps, 2 fire
  uCarF: { value: arr(MAX_CARS, () => new Vector3()) },
  uCarC: { value: arr(MAX_CARS, () => new Color()) },
  uPulse: { value: arr(MAX_PULSES, () => new Vector4(0, 0, 0, -1)) }, // xyz, w: age or -1
  uShadow: { value: null },
  uShadowM: { value: new Matrix4() },
  uShadowOn: { value: 0 },
  uFogNear: { value: 1 },
  uPal: { value: arr(PAL_KEYS.length, () => new Vector3()) }, // the world's colours, see worlds.js
  uWorld: { value: new Vector4(1, 1, 0, 0) },                 // x: how big the sun looks
  uFx: { value: new Array(11).fill(1) },                      // one switch per effect, see gfx.js
  uPool: { value: arr(MAX_POOLS, () => new Vector4()) },      // the nearest pools: centre on the water, w: radius
};

/** Load a world's colours into the shared uniforms. */
export function applyPalette(id) {
  const W = worldOf(id);
  PAL_KEYS.forEach((k, i) => U.uPal.value[i].fromArray(W.pal[k]));
  U.uWorld.value.x = W.sun;
}
applyPalette();

const f = (x) => Number(x).toFixed(6);
const v3 = (a) => `vec3(${a.map(f).join(',')})`;

export const NOISE = /* glsl */`
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ return vn(p)*.5+vn(p*2.03+7.1)*.28+vn(p*4.1+3.7)*.15; }
// Value noise with its slope: x is the height, yzw the gradient. Normal maps are built from this.
vec4 vnd(vec3 p){
  vec3 i=floor(p), f=fract(p), w=f*f*(3.-2.*f), dw=6.*f*(1.-f);
  float a=h31(i), b=h31(i+vec3(1,0,0)), c=h31(i+vec3(0,1,0)), d=h31(i+vec3(1,1,0)),
        e=h31(i+vec3(0,0,1)), g=h31(i+vec3(1,0,1)), h=h31(i+vec3(0,1,1)), k=h31(i+vec3(1,1,1));
  float k1=b-a, k2=c-a, k3=e-a, k4=a-b-c+d, k5=a-c-e+h, k6=a-b-e+g, k7=-a+b+c-d+e-g-h+k;
  return vec4(a+k1*w.x+k2*w.y+k3*w.z+k4*w.x*w.y+k5*w.y*w.z+k6*w.z*w.x+k7*w.x*w.y*w.z,
    dw*vec3(k1+k4*w.y+k6*w.z+k7*w.y*w.z, k2+k5*w.z+k4*w.x+k7*w.z*w.x, k3+k6*w.x+k5*w.y+k7*w.x*w.y));
}
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
// Cells: x is the distance to the nearest point, y the distance to the nearest wall between two cells.
vec2 cells(vec3 p){
  vec3 i=floor(p), f=fract(p); float a=8., b=8.;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) for(int z=-1;z<=1;z++){
    vec3 o=vec3(x,y,z), r=o+h33(i+o)-f; float d=dot(r,r);
    if(d<a){ b=a; a=d; } else if(d<b) b=d; }
  a=sqrt(a); b=sqrt(b); return vec2(a,b-a);
}
// Cells on a plane, with points that drift. Used for ripples of light under water.
float cell2(vec2 p, float t){
  vec2 i=floor(p), f=fract(p); float a=8.;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){
    vec2 o=vec2(x,y); vec3 h=h33(vec3(i+o,7.));
    vec2 r=o+.5+.42*sin(t*(.6+h.z)+h.xy*6.2832)-f; a=min(a,dot(r,r)); }
  return sqrt(a);
}
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
`;

// Every shader names the world's colours the same way: P_dayLo, P_tintA and so on.
export const PAL = `uniform vec3 uPal[${PAL_KEYS.length}]; uniform vec4 uWorld;
` + PAL_KEYS.map((k, i) => `#define P_${k} uPal[${i}]`).join('\n') + '\n';

// BASE is safe in a vertex shader. COMMON adds the lighting, which only a fragment shader can run.
export const BASE = /* glsl */`
#define PR ${f(R)}
${PAL}
uniform float uTime, uPower, uShadowOn, uFogNear;
uniform float uFx[11]; uniform vec4 uPool[${MAX_POOLS}];
#define F_NOISE uFx[0]
#define F_NORMAL uFx[1]
#define F_ROUGH uFx[2]
#define F_AO uFx[3]
#define F_SHADOW uFx[4]
#define F_SSS uFx[5]
#define F_REFL uFx[6]
#define F_CAUST uFx[7]
#define F_RIM uFx[8]
#define F_FOG uFx[9]
#define F_BLOOM uFx[10]
uniform vec4 uNight, uUmbra; uniform vec2 uSoft;
uniform vec4 uCarP[${MAX_CARS}]; uniform vec3 uCarF[${MAX_CARS}]; uniform vec3 uCarC[${MAX_CARS}];
uniform vec4 uPulse[${MAX_PULSES}];
uniform sampler2D uShadow; uniform mat4 uShadowM;
const vec3 ROAD_AXIS=${v3(ROAD_AXIS)}, ROAD_U=${v3(ROAD_U)}, ROAD_V=${v3(ROAD_V)};
#define ROAD_HALF ${f(ROAD_HALF)}
${NOISE}
float angTo(vec3 u, vec3 c){ return acos(clamp(dot(u,c),-1.,1.)); }
// Signed distance to the dark, in units. Negative inside.
float darkGap(vec3 u){
  float a=angTo(u,uNight.xyz)-uNight.w, b=angTo(u,uUmbra.xyz)-uUmbra.w;
  if(uNight.w<=0.) a=9.; if(uUmbra.w<=0.) b=9.;
  return min(a,b)*PR;
}
float expo(vec3 u){
  float a=smoothstep(0.,uSoft.x,angTo(u,uNight.xyz)-uNight.w);
  float b=uUmbra.w<-.15?1.:smoothstep(0.,uSoft.y,angTo(u,uUmbra.xyz)-uUmbra.w);
  return min(a,b);
}
vec3 sunDirAt(vec3 u){
  float th=angTo(u,uNight.xyz);
  float el=clamp((th-uNight.w)/(3.14159-uNight.w),-.35,1.)*1.5708;
  vec3 t=u*dot(u,uNight.xyz)-uNight.xyz;
  t=dot(t,t)<1e-7?vec3(u.y,-u.x,.01):t;
  return normalize(t)*cos(el)+u*sin(el);
}
`;
export const COMMON = BASE + /* glsl */`
vec2 vogel(int i, float n, float phi){ float r=sqrt((float(i)+.5)/n), a=float(i)*2.39996323+phi; return r*vec2(cos(a),sin(a)); }
// How fast depth changes across the surface, as seen by the sun. Stops a wide blur from shadowing its own ground.
vec2 shadowSlope(vec3 c){
  vec3 dx=dFdx(c), dy=dFdy(c); float det=dx.x*dy.y-dx.y*dy.x;
  if(abs(det)<1e-14) return vec2(0.);
  return clamp(vec2(dy.y*dx.z-dx.y*dy.z, dx.x*dy.z-dy.x*dx.z)/det,-6.,6.);
}
float sunShadow(vec3 wp, vec3 n){
  if(uShadowOn<.5) return 1.;
  vec4 q=uShadowM*vec4(wp+n*.45,1.);
  vec3 c=q.xyz*.5+.5;
  vec2 e=abs(c.xy-.5)*2.; float edge=smoothstep(1.,.85,max(e.x,e.y));
  if(edge<=0.||c.z>1.) return 1.;
  float s=0.; const float t=1./2048.;
  if(F_SHADOW<.5){
    for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++)
      s+=step(c.z-.0012, textureLod(uShadow,c.xy+vec2(x,y)*t*1.4,0.).r);
    return mix(1.,s/9.,edge);
  }
  // Soft: first find how far away the thing that blocks the sun is, then blur by that much.
  // A shadow is sharp where it touches the stone and wide where it lands far away.
  vec2 dz=shadowSlope(c);
  float phi=ign(gl_FragCoord.xy)*6.2832, zb=0., nb=0.;
  for(int i=0;i<8;i++){ vec2 o=vogel(i,8.,phi)*t*11.; float z=textureLod(uShadow,c.xy+o,0.).r;
    if(z<c.z+dot(dz,o)-.0016){ zb+=z; nb+=1.; } }
  if(nb<.5) return 1.;
  float pen=clamp((c.z-zb/nb)*699.*.28,1.3,10.);
  for(int i=0;i<20;i++){ vec2 o=vogel(i,20.,phi)*t*pen;
    s+=step(c.z+dot(dz,o)-.0012, textureLod(uShadow,c.xy+o,0.).r); }
  return mix(1.,smoothstep(0.,1.,s/20.),edge);
}
// Headlamps, tail glow, burning cars and flare shockwaves.
vec3 localLight(vec3 wp, vec3 n){
  vec3 L=vec3(0.);
  for(int i=0;i<${MAX_CARS};i++){
    float k=uCarP[i].w; if(k<.5) continue;
    vec3 d=wp-uCarP[i].xyz; float r2=dot(d,d); if(r2>6400.) continue;
    float r=sqrt(r2); vec3 dn=d/max(r,.01);
    float nl=clamp(-dot(n,dn)*.8+.35,0.,1.);
    if(k<1.5){
      float c=dot(dn,uCarF[i]);
      float cone=smoothstep(.80,.985,c)*smoothstep(80.,8.,r);
      L+=vec3(1.,.86,.62)*cone*nl*(26./(10.+r2*.03));
      L+=uCarC[i]*smoothstep(13.,0.,r)*.55*nl;
    } else {
      float fl=.8+.2*sin(uTime*23.+float(i)*4.)*sin(uTime*37.);
      L+=vec3(1.,.3,.05)*fl*nl*(34./(12.+r2*.5));
    }
  }
  for(int i=0;i<${MAX_PULSES};i++){
    float a=uPulse[i].w; if(a<0.) continue;
    float r=distance(wp,uPulse[i].xyz), w=a*62.;
    float ring=exp(-pow((r-w)*.28,2.))*exp(-a*2.6);
    L+=vec3(1.,.72,.32)*(ring*4.5+exp(-a*7.)*8./(1.+r*r*.02));
  }
  return L;
}
struct Lit { vec3 col; float e; float direct; vec3 sun; float sh; };
// day/night are albedos, glow is light the dark side gives off by itself.
Lit light(vec3 wp, vec3 n, vec3 day, vec3 night, vec3 glow, float ao){
  vec3 u=normalize(wp); float e=expo(u); vec3 s=sunDirAt(u);
  float el=max(dot(s,u),0.), sh=e>.003?sunShadow(wp,n):1.;
  float nl=clamp(dot(n,s),0.,1.);
  vec3 sunC=mix(P_sunLow,P_sunHigh,smoothstep(.03,.42,el))*uPower;
  vec3 amb=mix(P_ambLow,P_ambHigh,smoothstep(.05,.5,el));
  float up=.5+.5*dot(n,u);
  vec3 c=day*(sunC*nl*sh+amb*up*ao)*smoothstep(0.,.55,e);
  float dark=1.-smoothstep(0.,.3,e);
  c+=(night*(P_nightAmb*up*ao)+glow)*dark;
  c+=mix(night,day,.5)*localLight(wp,n)*mix(.35,1.,dark);
  Lit o; o.col=c; o.e=e; o.direct=sh*nl; o.sun=sunC*smoothstep(0.,.55,e); o.sh=sh; return o;
}
// --- Roughness: a shine that is tight on smooth ground and wide on rough ground.
float ggx(vec3 n, vec3 v, vec3 l, float rough, float f0){
  vec3 hv=normalize(v+l); float nl=max(dot(n,l),0.), nv=max(dot(n,v),.001), nh=max(dot(n,hv),0.), vh=max(dot(v,hv),0.);
  float a=rough*rough, a2=a*a, d=nh*nh*(a2-1.)+1.;
  float k=a*.5, vis=1./((nv*(1.-k)+k)*(nl*(1.-k)+k));
  return a2/(3.14159*d*d)*vis*(f0+(1.-f0)*pow(1.-vh,5.))*.25*nl;
}
vec3 shine(vec3 wp, vec3 n, float rough, float f0, Lit L){
  if(F_ROUGH<.5) return vec3(0.);
  vec3 V=normalize(cameraPosition-wp), c=vec3(0.);
  if(L.e>.003) c+=L.sun*L.sh*min(ggx(n,V,sunDirAt(normalize(wp)),rough,f0),6.);
  for(int i=0;i<${MAX_CARS};i++){
    float k=uCarP[i].w; if(k<.5) continue;
    vec3 d=uCarP[i].xyz-wp; float r2=dot(d,d); if(r2>6400.) continue;
    float r=sqrt(r2); vec3 l=d/max(r,.01); float g=min(ggx(n,V,l,rough,f0),8.);
    if(k<1.5) c+=vec3(1.,.86,.62)*smoothstep(.80,.985,-dot(l,uCarF[i]))*smoothstep(80.,8.,r)*(26./(10.+r2*.03))*g
               +uCarC[i]*smoothstep(16.,0.,r)*.8*g;
    else c+=vec3(1.,.3,.05)*(34./(12.+r2*.5))*g;
  }
  return c;
}
// --- Normal mapping for patterns that have no formula for their slope (carvings, paving joints).
vec3 bumpN(vec3 n, vec3 p, float h, float k){
  vec3 dpx=dFdx(p), dpy=dFdy(p); float dhx=dFdx(h), dhy=dFdy(h);
  vec3 r1=cross(dpy,n), r2=cross(n,dpx); float det=dot(dpx,r1);
  return normalize(abs(det)*n-k*sign(det)*(dhx*r1+dhy*r2));
}
// --- Fresnel rim: edges that face away from you pick up the colour of the sky.
vec3 rimLight(vec3 n, vec3 V, vec3 u, float e, float tight){
  float f=pow(1.-max(dot(n,V),0.),tight), sky=.3+.7*clamp(dot(n,u)*.5+.5,0.,1.);
  return mix(P_airNight*1.25+P_aurB*.28,P_skyLow*.42*uPower,smoothstep(0.,.6,e))*f*sky*F_RIM;
}
// --- Subsurface scattering: light that goes into a cloudy thing and comes out the far side.
// thin: 1 lets a lot through. Returns light, to be multiplied by the colour of the inside.
vec3 through(vec3 wp, vec3 n, vec3 V, float thin, Lit L){
  if(F_SSS<.5) return vec3(0.);
  vec3 s=sunDirAt(normalize(wp));
  vec3 c=L.sun*(pow(clamp(dot(V,-normalize(s+n*.35)),0.,1.),3.)*1.6+.18*clamp(.4-dot(n,s),0.,1.))*mix(.4,1.,L.sh);
  for(int i=0;i<${MAX_CARS};i++){
    float k=uCarP[i].w; if(k<.5) continue;
    vec3 d=uCarP[i].xyz-wp; float r2=dot(d,d); if(r2>3600.) continue;
    float r=sqrt(r2); vec3 l=d/max(r,.01);
    float back=pow(clamp(dot(V,-normalize(l+n*.35)),0.,1.),3.)*1.6+.3*clamp(.5-dot(n,l)*.5,0.,1.);
    if(k<1.5) c+=(vec3(1.,.86,.62)*smoothstep(.72,.97,-dot(l,uCarF[i]))*(26./(10.+r2*.03))+uCarC[i]*smoothstep(14.,0.,r)*.6)*back;
    else c+=vec3(1.,.3,.05)*(34./(12.+r2*.5))*back;
  }
  return c*thin;
}
// --- The sky as a mirror would see it. A short version of sky.js for water and wet ground.
vec3 skyMirror(vec3 d, vec3 u, float e){
  float el=dot(d,u); vec3 s=sunDirAt(u);
  vec3 c=mix(P_deep*1.6+P_airNight*.22*exp(-max(el,0.)*5.),P_deep*.5,smoothstep(-.1,.7,el));
  float cur=pow(1.-abs(sin(dot(d,vec3(1.7,.3,2.1))*2.2+vn(d*3.+uTime*.03)*5.)),4.);
  c+=mix(P_tintA,P_aurB,smoothstep(.15,.75,el))*cur*smoothstep(.02,.22,el)*smoothstep(.95,.35,el)*.3;
  vec3 dayC=mix(P_skyLow,P_skyHigh,smoothstep(-.02,.62,el))+P_skyLow*1.15*exp(-acos(clamp(dot(d,s),-1.,1.))*3.2);
  return mix(c,dayC*uPower,smoothstep(0.,.75,e));
}
// --- Water: which pool, if any, covers this spot. x: depth under the surface (negative above it), y: 0..1 from the middle to the rim.
vec3 poolAt(vec3 wp, out vec2 st){
  vec3 best=vec3(-99.,2.,0.); st=vec2(0.);
  for(int i=0;i<${MAX_POOLS};i++){
    float rad=uPool[i].w; if(rad<=0.) continue;
    vec3 c=uPool[i].xyz, pn=normalize(c), d=wp-c; float up=dot(d,pn); vec3 fl=d-pn*up; float r=length(fl)/rad;
    if(r<1.4&&-up>best.x){ best=vec3(-up,r,float(i));
      vec3 t=normalize(abs(pn.y)<.9?cross(pn,vec3(0,1,0)):cross(pn,vec3(1,0,0))); st=vec2(dot(fl,t),dot(fl,cross(pn,t))); }
  }
  return best;
}
// Caustics: the bright net that moving water throws on the ground below it.
vec3 caustics(vec2 p, float t){
  vec3 c=vec3(0.);
  for(int k=0;k<3;k++){ vec2 q=p+float(k)*.045;   // each colour bends a little differently
    float a=cell2(q*.62+vec2(t*.11,-t*.07),t*1.3), b=cell2(q*.97-vec2(t*.09,t*.05)+9.,t*1.7);
    c[k]=pow(min(a,b)*1.45,3.2)+pow(a*b*1.9,2.)*.5; }
  return c;
}
vec3 fogIt(vec3 c, vec3 wp, float e){
  vec3 d=wp-cameraPosition; float r=length(d);
  float f=1.-exp(-pow(r/mix(330.,360.,e),2.));
  vec3 u=normalize(wp); float s=pow(clamp(dot(d/r,sunDirAt(u))*.5+.5,0.,1.),4.);
  vec3 fc=mix(P_fogNight,mix(P_fogDay,P_fogSun,s)*uPower,e);
  return mix(c,fc,f*uFogNear*mix(.75,.7,e));
}
`;
