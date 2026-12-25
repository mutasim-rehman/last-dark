import * as THREE from 'three';
import { R } from '../world/planet.js';
import { COMMON, NOISE, U } from './glsl.js';

export const S = {
  uUp: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: new THREE.Vector3(1, 0, 0) }, uMoon: { value: new THREE.Vector3(0, 0, 1) },
  uE: { value: 0 }, uSunR: { value: 0.1 }, uGlow: { value: 0 }, uRing: { value: 0 }, uSpace: { value: 0 }, uMoonOn: { value: 0 },
};

export function buildSky(scene) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, ...S }, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }`,
    fragmentShader: /* glsl */`
      uniform float uTime,uPower,uE,uSunR,uGlow,uRing,uSpace,uMoonOn; uniform vec3 uUp,uSun,uMoon; varying vec3 vD;
      ${NOISE}
      float stars(vec3 d,float s,float th){ vec3 p=d*s,i=floor(p); float h=h31(i); vec3 o=vec3(h31(i+7.),h31(i+13.),h31(i+29.))*.6+.2;
        return step(th,h)*smoothstep(.16,.0,distance(fract(p),o))*(.6+.4*sin(uTime*(2.+h*5.)+h*90.)); }
      void main(){
        vec3 d=normalize(vD); float el=dot(d,uUp), night=1.-smoothstep(.0,.5,uE);
        night=max(night,uSpace);
        // Deep sky
        vec3 c=mix(vec3(.006,.013,.026),vec3(.002,.004,.012),smoothstep(-.1,.7,el));
        vec3 gal=normalize(vec3(.35,.5,-.79)); float gb=exp(-pow(dot(d,gal)*3.4,2.));
        float dust=fbm(d*5.+2.);
        c+=mix(vec3(.05,.035,.10),vec3(.10,.06,.05),dust)*gb*(dust*1.5-.25)*night;
        c+=(vec3(.9,.95,1.1)*stars(d,90.,.982)*1.5+vec3(1.,.8,.6)*stars(d,170.,.985-gb*.03)*.8)*night;
        // Aurora curtains
        if(uSpace<.5&&night>.01){
          vec3 t=normalize(abs(uUp.y)<.9?cross(uUp,vec3(0,1,0)):cross(uUp,vec3(1,0,0))), b=cross(uUp,t);
          vec2 q=vec2(dot(d,t),dot(d,b))/max(el+.18,.05);
          float w=fbm(vec3(q*.7,uTime*.03)); float cur=pow(1.-abs(sin(q.x*1.2+w*6.+uTime*.05)),4.5);
          float ray=.55+.45*vn(vec3(q.x*14.+w*20.,q.y*1.2,uTime*.35));
          c+=mix(vec3(.02,.42,.30),vec3(.30,.08,.50),smoothstep(.15,.75,el+w*.2))*cur*ray*smoothstep(.02,.22,el)*smoothstep(.95,.35,el)*night*.34;
        }
        // Day sky
        float sd=dot(d,uSun), sa=acos(clamp(sd,-1.,1.));
        vec3 dayC=mix(vec3(1.15,.44,.17),vec3(.20,.11,.20),smoothstep(-.02,.62,el));
        dayC+=vec3(1.3,.55,.18)*exp(-sa*3.2);
        c=mix(c,dayC*uPower,smoothstep(0.,.75,uE)*(1.-uSpace));
        // Dawn behind the hills, before you can see the sun
        vec3 sh=normalize(uSun-uUp*dot(uSun,uUp)+1e-4);
        float tow=pow(clamp(dot(normalize(d-uUp*el),sh)*.5+.5,0.,1.),5.);
        c+=mix(vec3(1.7,.36,.06),vec3(.55,.10,.16),smoothstep(0.,.35,el))*exp(-max(el,0.)*7.)*tow*uGlow*(1.-uSpace);
        c+=vec3(1.25,.38,.10)*exp(-max(el,0.)*9.)*uRing*.75; // eclipse: sunset on every horizon
        // The sun
        float ed=sa/uSunR;
        vec3 q=normalize(d-uSun*sd+1e-5);
        float moonA=acos(clamp(dot(d,uMoon),-1.,1.))/(uSunR*1.05);
        float cover=uMoonOn*(1.-smoothstep(1.9,.0,distance(uMoon,uSun)/uSunR));
        if(ed<1.){
          float mu=sqrt(1.-ed*ed); vec3 sp=vec3(q*ed+uSun*mu);
          float g=fbm(sp*7.+vec3(0,uTime*.05,0)), g2=fbm(sp*19.-vec3(uTime*.09));
          float spot=smoothstep(.30,.22,fbm(sp*3.1+vec3(uTime*.01)+4.));
          vec3 s=mix(vec3(2.6,.42,.04),vec3(7.,3.6,1.15),smoothstep(.34,.66,g*.75+g2*.35)*(.25+.75*mu));
          c=mix(s*(1.-spot*.75),c,smoothstep(.985,1.,ed));
        } else {
          float ray=fbm(q*3.4+vec3(0.,0.,uTime*.04)), ray2=vn(q*13.+uTime*.07);
          float cor=exp(-(ed-1.)*mix(3.2,1.15,cover))*(.45+1.1*ray*ray2+.4*ray);
          float prom=smoothstep(.62,.8,vn(q*8.+uTime*.05))*exp(-(ed-1.)*9.);
          c+=(mix(vec3(2.4,.8,.18),vec3(1.7,1.5,1.35),cover*.8)*cor*mix(1.,.95,cover)+vec3(6.,.7,.2)*prom)*uPower;
        }
        // The moon
        if(uMoonOn>.01){ float m=1.-smoothstep(.985,1.,moonA);
          vec3 mc=vec3(.012,.010,.016)+vec3(.02,.022,.03)*fbm(d*30.)*(1.-moonA*.6);
          c=mix(c,mc,m*uMoonOn);
          c+=vec3(4.,2.8,1.8)*exp(-abs(moonA-1.)*46.)*uMoonOn*cover*.8; }
        gl_FragColor=vec4(min(c,vec3(14.)),1.);
      }`,
  });
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 5), mat);
  m.frustumCulled = false; m.renderOrder = -10; scene.add(m);

  // Thin air, seen from space.
  const air = new THREE.Mesh(new THREE.IcosahedronGeometry(R * 1.13, 24), new THREE.ShaderMaterial({
    uniforms: { ...U, ...S }, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vW; void main(){ vW=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
    fragmentShader: /* glsl */`${COMMON} uniform float uSpace; varying vec3 vW;
      void main(){ vec3 d=normalize(vW-cameraPosition); vec3 c=cameraPosition-d*dot(cameraPosition,d); float r=length(c);
        float a=pow(smoothstep(PR*1.13,PR*.98,r),2.2); vec3 u=normalize(c); float e=expo(u), g=darkGap(u);
        vec3 col=mix(vec3(.05,.22,.34),vec3(1.5,.75,.35),e)+vec3(1.6,.28,.03)*smoothstep(-40.,20.,g)*smoothstep(130.,20.,g);
        gl_FragColor=vec4(col*a*uSpace*.9,1.); }`,
  }));
  air.frustumCulled = false; scene.add(air);

  const u = new THREE.Vector3(), t = new THREE.Vector3(), v = new THREE.Vector3();
  let e = 0;
  return {
    get exposure() { return e; },
    update(sky, cam, dt, space, focus) {
      u.copy(focus ?? cam.position).normalize();
      const target = sky.exposure(u);
      e += (target - e) * (1 - Math.exp(-dt * 5));
      S.uE.value = e; S.uUp.value.copy(u); S.uSpace.value = space;
      sky.sunDir(u, v);
      if (space > 0.5) v.copy(sky.night).negate();
      S.uSun.value.copy(v);
      S.uSunR.value = (0.13 + 0.13 * Math.min(1, sky.T / 150)) * (space > 0.5 ? 0.8 : 1);
      const { gap, rad } = sky.darkGap(u);
      S.uGlow.value = Math.max(0.06, 1 - Math.max(0, -gap) / 150);
      const inU = sky.umbraA > 0 ? Math.max(0, 1 - Math.acos(Math.min(1, u.dot(sky.umbra))) / (sky.umbraA + 0.05)) : 0;
      S.uRing.value = Math.min(1, inU * 3) * (1 - space);
      // Slide the moon across the sun as the shadow lands.
      const on = sky.T > 60 ? 1 : 0;
      S.uMoonOn.value = on * (1 - space);
      if (on) {
        const a = Math.max(0.05, sky.umbraA);
        // Full cover in the middle of the shadow, a bright sliver at its edge.
        const fr = Math.acos(Math.min(1, u.dot(sky.umbra))) / a;
        t.subVectors(u, sky.umbra); t.addScaledVector(v, -t.dot(v));
        if (t.lengthSq() > 1e-9) t.normalize().multiplyScalar(Math.max(0, fr - 0.6) * 1.9);
        const lead = Math.max(0, 92 - sky.T) * 0.16;
        t.addScaledVector(v.clone().cross(u).normalize(), lead);
        t.addScaledVector(v, -t.dot(v));
        const l = t.length(); if (l > 7) t.multiplyScalar(7 / l);
        S.uMoon.value.copy(v).addScaledVector(t, S.uSunR.value).normalize();
      }
    },
  };
}
