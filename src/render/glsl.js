// Shared light model. Terrain, stones, plants and cars all include this,
// so one set of uniforms decides what is burning and what is safe.
import { Vector2, Vector3, Vector4, Matrix4, Color } from 'three';
import { R, ROAD_AXIS, ROAD_U, ROAD_V, ROAD_HALF } from '../world/planet.js';
import { worldOf, PAL_KEYS } from '../world/worlds.js';

export const MAX_CARS = 10, MAX_PULSES = 4;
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
`;

// Every shader names the world's colours the same way: P_dayLo, P_tintA and so on.
export const PAL = `uniform vec3 uPal[${PAL_KEYS.length}]; uniform vec4 uWorld;
` + PAL_KEYS.map((k, i) => `#define P_${k} uPal[${i}]`).join('\n') + '\n';

export const COMMON = /* glsl */`
#define PR ${f(R)}
${PAL}
uniform float uTime, uPower, uShadowOn, uFogNear;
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
float sunShadow(vec3 wp, vec3 n){
  if(uShadowOn<.5) return 1.;
  vec4 q=uShadowM*vec4(wp+n*.45,1.);
  vec3 c=q.xyz*.5+.5;
  vec2 e=abs(c.xy-.5)*2.; float edge=smoothstep(1.,.85,max(e.x,e.y));
  if(edge<=0.||c.z>1.) return 1.;
  float s=0.; const float t=1./2048.;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++)
    s+=step(c.z-.0012, texture2D(uShadow,c.xy+vec2(x,y)*t*1.4).r);
  return mix(1.,s/9.,edge);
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
struct Lit { vec3 col; float e; float direct; };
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
  Lit o; o.col=c; o.e=e; o.direct=sh*nl; return o;
}
vec3 fogIt(vec3 c, vec3 wp, float e){
  vec3 d=wp-cameraPosition; float r=length(d);
  float f=1.-exp(-pow(r/mix(330.,360.,e),2.));
  vec3 u=normalize(wp); float s=pow(clamp(dot(d/r,sunDirAt(u))*.5+.5,0.,1.),4.);
  vec3 fc=mix(P_fogNight,mix(P_fogDay,P_fogSun,s)*uPower,e);
  return mix(c,fc,f*uFogNear*mix(.75,.7,e));
}
`;
