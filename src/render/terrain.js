import * as THREE from 'three';
import { R, N, gridDir, gridAt, heights, heightAt, normalAt, spires, roadDist, ROAD_HALF, wells } from '../world/planet.js';
import { wellPos } from '../sim/match.js';
import { noise3, rng } from '../world/noise.js';
import { BASE, COMMON, U } from './glsl.js';

const vtx = /* glsl */`
attribute float aAO; varying vec3 vW; varying vec3 vN; varying float vAO;
void main(){ vW=position; vN=normal; vAO=aAO; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`;

const frag = /* glsl */`
${COMMON}
varying vec3 vW; varying vec3 vN; varying float vAO;
float line(float x,float w){ float d=fwidth(x); float q=min(w,d*1.4); return (1.-smoothstep(q,q+d*1.3,abs(fract(x-.5)-.5)))*smoothstep(.55,.12,d); }
void main(){
  vec3 u=normalize(vW), n0=normalize(vN), n=n0, V=normalize(cameraPosition-vW);
  float h=length(vW)-PR, gap=darkGap(u), slope=1.-dot(n0,u);
  float big=vn(vW*.021), fine=fbm(vW*.33);
  float near=smoothstep(130.,20.,distance(vW,cameraPosition));

  // Detail that lives only in the shader: grain, pebbles and dried cracks. Each has a height,
  // and the height feeds the normal, the roughness and the shading of the hollows.
  bool detail=F_NOISE+F_NORMAL+F_ROUGH+F_AO>.5;
  float hd=.5, crack=0., pebble=0.; vec3 g=vec3(0.);
  if(detail){
    float px=length(fwidth(vW));
    float w1=smoothstep(1.1,.3,px*.9), w2=smoothstep(1.1,.3,px*2.7), w3=smoothstep(1.1,.3,px*7.3);
    vec4 a=vnd(vW*.9), b=vnd(vW*2.7+11.);
    hd=mix(.5,a.x,w1)*.58+mix(.5,b.x,w2)*.30+.06; g=a.yzw*(.52*w1)+b.yzw*(.81*w2);
    if(w3>0.){ vec4 c3=vnd(vW*7.3+5.); hd+=(c3.x-.5)*.12*w3; g+=c3.yzw*(.88*w3); pebble=smoothstep(.66,.84,c3.x)*w3; }
    // Dried mud cracks on flat ground, in patches, and never on the paved road.
    float flat_=smoothstep(.12,.04,slope)*smoothstep(.46,.6,vn(vW*.045+3.))*smoothstep(.2,.05,px)
      *smoothstep(ROAD_HALF+1.,ROAD_HALF+5.,abs(asin(clamp(dot(u,ROAD_AXIS),-1.,1.))*PR));
    if(flat_>0.){ vec2 cl=cells(vW*.62); crack=smoothstep(.06,.012,cl.y)*flat_; }
  }

  // Day ground: bleached clay, rust on the slopes.
  vec3 day=mix(P_dayLo,P_dayHi,smoothstep(-6.,16.,h+fine*8.));
  day=mix(day,P_slope,smoothstep(.06,.32,slope)*(.6+.5*fine));
  day*=.72+.5*fine;
  vec3 night=mix(P_ngtA,P_ngtB,smoothstep(.35,.65,big))*(.6+.7*fine);
  float rock=smoothstep(.10,.34,slope);
  if(F_NOISE>.5){
    float strata=.5+.5*sin(h*1.7+fine*7.+hd*4.);                 // layers show where the hill is cut
    day=mix(day,day*mix(vec3(.6),vec3(1.24),strata),rock*.6);
    day*=.72+.56*hd;
    day=mix(day,mix(P_dayHi,vec3(1.),.25),pebble*.45*(1.-rock));
    day*=1.-crack*.62;
    night*=(.74+.52*hd)*(1.-crack*.35);
    night=mix(night,night*1.5,pebble*.4);
  }
  float rough=clamp(.92-.34*hd-.3*pebble+.1*crack,.3,1.), ao=.75+.25*fine;

  if(F_NORMAL>.5){
    n=normalize(n-(g-n*dot(g,n))*.3);
    n=bumpN(n,vW,-crack,.3);
  } else {
    vec3 bump=vec3(vn(vW*1.3),vn(vW*1.3+19.),vn(vW*1.3+41.))-.5;
    n=normalize(n+bump*.28*near);
  }
  if(F_AO>.5){
    ao*=vAO*(1.-crack*.5)*mix(1.,.5+.5*smoothstep(.3,.62,hd),.75);
    for(int i=0;i<${10};i++){ if(uCarP[i].w<.5) continue;   // the ground under a car sees less sky
      vec3 d=vW-(uCarP[i].xyz-uCarF[i]*(uCarP[i].w<1.5?1.5:0.)-u); float al=dot(d,uCarF[i]);
      ao*=1.-.62*smoothstep(1.,.2,length(vec2(al/3.1,length(d-uCarF[i]*al)/1.8))); }
  }

  // Night ground: contour lines and slow veins of living light.
  float ct=line(h/2.6,.012)*.55+line(h/13.,.010)*1.1;
  vec3 tint=mix(P_tintA,P_tintB,smoothstep(.38,.62,big));
  float breathe=.65+.35*sin(uTime*.7+big*18.);
  vec3 glow=tint*ct*.75*breathe;
  float v1=abs(vn(vW*.16+3.)-.5), v2=abs(vn(vW*.16+vec3(0,uTime*.02,9.))-.5);
  glow+=tint*exp(-(v1+v2)*26.)*1.5*smoothstep(.45,.7,vn(vW*.035+8.));
  // Ground lights up under passing cars.
  for(int i=0;i<${10};i++){ if(uCarP[i].w<.5||uCarP[i].w>1.5) continue;
    float r=distance(vW,uCarP[i].xyz); glow+=mix(tint,uCarC[i],.25)*ct*1.2*smoothstep(38.,4.,r); }

  // The Meridian.
  float rd=dot(u,ROAD_AXIS), dU=asin(clamp(rd,-1.,1.))*PR, road=1.-smoothstep(ROAD_HALF-.3,ROAD_HALF+.6,abs(dU));
  if(road>0.){
    float s=atan(dot(u,ROAD_V),dot(u,ROAD_U))*PR;
    float slab=max(line(s/9.,.012),line(dU/6.+.5,.012));
    float id=vn(vec3(floor(s/9.),floor(dU/6.+.5),1.)*7.);
    day=mix(day,mix(vec3(.50,.36,.30),P_dayLo,.5)*(.8+.35*id)*(1.-slab*.5),road);
    night=mix(night,vec3(.12,.15,.20),road);
    float edge=smoothstep(.34,.1,abs(abs(dU)-ROAD_HALF+.9));
    float dash=smoothstep(.3,.12,abs(dU))*step(.45,fract(s/9.));
    glow=mix(glow,P_roadGlow*(edge*.75+dash*1.1)+vec3(.03,.05,.07)*slab,road);
    n=normalize(mix(n,normalize(vN),road*mix(.8,.55,F_NORMAL)));
    rough=mix(rough,.30+.34*id+.2*hd,road);   // old paving: each slab worn a little differently
    ao=mix(ao,ao*(1.-slab*.45*F_AO),road);
  }

  // Pools: wet ground at the rim, darker ground below the surface.
  vec2 st=vec2(0.); vec3 pl=vec3(-99.,2.,0.); float wet=0., under=0., rim=0.;
  if(F_CAUST+F_REFL>.5){
    pl=poolAt(vW,st); rim=smoothstep(1.35,1.05,pl.y);
    under=smoothstep(0.,.22,pl.x)*rim; wet=smoothstep(-.8,.02,pl.x)*rim;
    day=mix(day,day*vec3(.46,.55,.60),wet); night=mix(night,night*.62,wet);
    rough=mix(rough,.34,wet*(1.-under)); glow*=1.-.7*under;
  }

  Lit L=light(vW,n,day,night,glow,ao);
  vec3 c=L.col;
  c+=shine(vW,n,rough,.04,L)*(.45+.55*ao);
  c+=rimLight(n0,V,u,L.e,5.)*.22*(1.-under);
  if(F_CAUST>.5&&wet>0.){
    // Under the water, and a fainter copy thrown back up on the wet shore.
    float k=under*exp(-max(pl.x,0.)*.45)+smoothstep(-1.1,-.05,pl.x)*(1.-under)*rim*.12;
    vec3 ca=caustics(st,uTime)*k, dk=vec3(1.-smoothstep(0.,.3,L.e));
    c+=day*L.sun*L.sh*ca*1.5+night*(P_nightAmb*10.+mix(P_tintA,P_tintB,.5)*1.7)*ca*dk
      +mix(night,day,.5)*localLight(vW,n)*ca*1.6;
  }

  // The burn front: ground cracks open along the line between night and day.
  float band=smoothstep(-9.,5.,gap)*smoothstep(52.,8.,gap);
  if(band>0.){
    float cr=abs(vn(vW*.42)-.5)*2.; cr=min(cr,abs(vn(vW*.9+30.)-.5)*2.6);
    float fl=.7+.5*sin(uTime*3.+big*40.+fine*20.);
    c+=P_burn*smoothstep(.10,.0,cr)*band*fl*1.15*(1.-road*.6)*(1.-under);
    c+=P_burn*.38*band*fine*.32;
  }
  gl_FragColor=vec4(fogIt(c,vW,L.e),1.);
}`;

// Baked ambient occlusion, one value per grid point: how much of the sky the ground can see.
// Hollows, the foot of a slope and the ground around a stone come out darker.
const AO = heights.map(() => new Float32Array((N + 1) * (N + 1)));
function bakeAO() {
  const S = N + 1, d = [0, 0, 0], RAD = [2.6, 6.5, 14], DIRS = 6;
  const cs = Array.from({ length: DIRS }, (_, k) => [Math.cos(k / DIRS * 6.2832 + 0.3), Math.sin(k / DIRS * 6.2832 + 0.3)]);
  for (let f = 0; f < 6; f++) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    gridDir(f, i, j, d);
    const [x, y, z] = d, h0 = heights[f][j * S + i];
    let tx, ty, tz;
    if (Math.abs(y) < 0.9) { tx = z; ty = 0; tz = -x; } else { tx = 0; ty = -z; tz = y; }
    const l = 1 / Math.hypot(tx, ty, tz); tx *= l; ty *= l; tz *= l;
    const bx = y * tz - z * ty, by = z * tx - x * tz, bz = x * ty - y * tx;
    let occ = 0;
    for (const [c, s] of cs) {
      let top = 0;
      for (const r of RAD) {
        const k = r / R, ex = (tx * c + bx * s) * k, ey = (ty * c + by * s) * k, ez = (tz * c + bz * s) * k;
        const rise = (heightAt(x + ex, y + ey, z + ez) - h0 - 0.1) / r;
        if (rise > top) top = rise;
      }
      occ += top / Math.sqrt(1 + top * top); // the sine of how high the horizon stands on this side
    }
    AO[f][j * S + i] = 1 - Math.min(0.72, occ / DIRS * 1.7);
  }
  for (const sp of spires) { // stones darken the ground at their feet
    const [f, gi, gj] = gridAt(...sp.d), reach = sp.r * 3.4, span = Math.ceil(reach / (R * Math.PI / 2 / N)) + 1;
    for (let j = Math.max(0, Math.round(gj) - span); j <= Math.min(N, Math.round(gj) + span); j++)
      for (let i = Math.max(0, Math.round(gi) - span); i <= Math.min(N, Math.round(gi) + span); i++) {
        gridDir(f, i, j, d);
        const dist = Math.acos(Math.min(1, d[0] * sp.d[0] + d[1] * sp.d[1] + d[2] * sp.d[2])) * R;
        const t = Math.min(1, Math.max(0, (reach - dist) / (reach - sp.r * 0.8)));
        AO[f][j * S + i] *= 1 - 0.6 * t * t * (3 - 2 * t);
      }
  }
}

export function buildTerrain(scene) {
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: vtx, fragmentShader: frag });
  const C = 8, K = N / C, chunks = [];
  const S = N + 1, idx = [];
  for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
    const a = j * (K + 1) + i, b = a + 1, c = a + K + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const index = new THREE.BufferAttribute(new Uint16Array(idx), 1);
  const d = [0, 0, 0], nn = new THREE.Vector3();
  const fill = (f, cx, cy, pos, nor, occ) => {
    let o = 0;
    for (let j = 0; j <= K; j++) for (let i = 0; i <= K; i++, o += 3) {
      const gi = cx * K + i, gj = cy * K + j;
      gridDir(f, gi, gj, d);
      const r = R + heights[f][gj * S + gi];
      pos[o] = d[0] * r; pos[o + 1] = d[1] * r; pos[o + 2] = d[2] * r;
      normalAt(d[0], d[1], d[2], nn, 2.2);
      nor[o] = nn.x; nor[o + 1] = nn.y; nor[o + 2] = nn.z;
      occ[o / 3] = AO[f][gj * S + gi];
    }
  };
  bakeAO();
  for (let f = 0; f < 6; f++) for (let cy = 0; cy < C; cy++) for (let cx = 0; cx < C; cx++) {
    const pos = new Float32Array((K + 1) ** 2 * 3), nor = new Float32Array(pos.length);
    const occ = new Float32Array(pos.length / 3);
    fill(f, cx, cy, pos, nor, occ);
    const g = new THREE.BufferGeometry();
    g.setAttribute('aAO', new THREE.BufferAttribute(occ, 1));
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(index);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.matrixAutoUpdate = false;
    m.userData.dir = g.boundingSphere.center.clone().normalize();
    m.userData.ang = g.boundingSphere.radius / R;
    m.layers.enable(1); m.userData.at = [f, cx, cy];
    scene.add(m); chunks.push(m);
  }
  const cu = new THREE.Vector3();
  return {
    rebuild() { // the world changed: same grid, new heights
      bakeAO();
      for (const m of chunks) {
        const { position: p, normal: n, aAO: o } = m.geometry.attributes;
        fill(...m.userData.at, p.array, n.array, o.array); p.needsUpdate = n.needsUpdate = o.needsUpdate = true; m.geometry.computeBoundingSphere();
      }
    },
    cull(cam) { // hide what is over the horizon
      const r = cam.position.length();
      cu.copy(cam.position).normalize();
      const reach = Math.acos(Math.min(1, (R - 12) / r)) + 0.42;
      for (const m of chunks) m.visible = Math.acos(Math.min(1, Math.max(-1, m.userData.dir.dot(cu)))) < reach + m.userData.ang;
    },
  };
}

function instMatrix(dir, base, spin, sx, sy, sz, out) {
  const up = new THREE.Vector3().fromArray(dir);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spin));
  return out.compose(up.clone().multiplyScalar(base), q, new THREE.Vector3(sx, sy, sz));
}

export function buildStones(scene) {
  // A tapered, chipped hex column. Unit height, unit radius.
  const make = (sides, rows, chip) => {
    const r = rng(sides * 31 + rows), pos = [], id = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i < sides; i++) {
      const t = j / rows, a = (i / sides) * Math.PI * 2 + t * 0.12;
      const rad = (1 - 0.45 * t) * (1 + (r() - 0.5) * chip * (j ? 1 : 0));
      const y = j === rows ? 1 - r() * chip * 0.5 : t;
      pos.push(Math.cos(a) * rad, y - (j ? 0 : 0.12), Math.sin(a) * rad);
      if (j < rows) { const p = j * sides + i, q = j * sides + (i + 1) % sides; id.push(p, p + sides, q, q, p + sides, q + sides); }
    }
    pos.push(0, 0.97, 0);
    const top = pos.length / 3 - 1;
    for (let i = 0; i < sides; i++) id.push(rows * sides + i, top, rows * sides + (i + 1) % sides);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(id);
    const f = g.toNonIndexed(); f.computeVertexNormals(); return f;
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: /* glsl */`
      centroid varying vec3 vW,vN,vL; varying float vId;
      void main(){ vec4 w=instanceMatrix*vec4(position,1.); vW=w.xyz; vL=position;
        mat3 m=mat3(instanceMatrix); vec3 s=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
        vN=normalize(m*(normal/s)); vId=fract(sin(dot(instanceMatrix[3].xyz,vec3(12.9,78.2,37.7)))*4375.5);
        gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      centroid varying vec3 vW,vN,vL; varying float vId;
      void main(){
        vec3 n=normalize(vN), n0=n, u=normalize(vW), V=normalize(cameraPosition-vW); float f=fbm(vW*.5);
        // Layered rock: bands across the column, worn by a finer grain.
        float hd=.5; vec3 g=vec3(0.); float px=length(fwidth(vW));
        if(F_NOISE+F_NORMAL+F_ROUGH+F_AO>.5){
          float w1=smoothstep(1.1,.3,px*.8), w2=smoothstep(1.1,.3,px*4.3);
          vec4 a=vnd(vW*.55+vId*9.), b=vnd(vW*4.3+3.); float ph=length(vW)*2.3+a.x*6.;
          hd=.5+.34*sin(ph)*w1+(b.x-.5)*.32*w2;
          g=.34*cos(ph)*(u*2.3+a.yzw*3.3)*w1+b.yzw*(1.38*w2);
        }
        vec3 day=mix(mix(P_slope,P_dayLo,.22),P_dayHi*.92,f+vL.y*.3);
        vec3 night=mix(P_ngtA,P_ngtB,f)*.75;
        if(F_NOISE>.5){ day*=.66+.68*hd; night*=.7+.6*hd; }
        // Carved bands that only read at night.
        float a=atan(vL.z,vL.x)*3.1831*.5, y=vL.y*(9.+vId*6.);
        float col=floor(a*1.2), cell=h31(vec3(floor(y),col,floor(vId*99.)));
        float gx=abs(fract(a*1.2)-.5), gy=abs(fract(y)-.5);
        float rune=smoothstep(.07,.03,gx)*step(.35,cell)+smoothstep(.07,.03,abs(gx-.22))*step(.72,cell)+smoothstep(.05,.02,gy)*step(gx,.24)*step(.55,cell);
        float ring=smoothstep(.06,.0,abs(fract(y*.25)-.5));
        float cut=min(rune+ring*.6,1.)*smoothstep(.22,.05,px);
        if(F_NORMAL>.5){ n=normalize(n-(g-n*dot(g,n))*.34); n=bumpN(n,vW,-cut,.1); }
        vec3 tint=mix(P_tintA*1.8,P_tintB*1.4,step(.5,vId));
        float sweep=pow(.5+.5*sin(uTime*1.1-vL.y*7.+vId*40.),6.);
        vec3 glow=tint*(rune*(.22+1.9*sweep)+ring*.35*sweep)*smoothstep(1.,.75,vL.y);
        float ao=.5+.5*smoothstep(0.,.25,vL.y);
        if(F_AO>.5) ao*=(.55+.45*smoothstep(0.,.07,vL.y))*(.62+.38*smoothstep(.25,.7,hd))*(1.-cut*.35);
        Lit L=light(vW,n,day*(.6+.6*f),night,glow,ao);
        vec3 c=L.col; vec3 s=sunDirAt(u);
        c+=(P_sunLow+P_sunHigh)*.43*pow(1.-max(dot(n,V),0.),3.)*pow(max(dot(-V,s),0.),3.)*L.e*uPower; // backlit rim
        c+=shine(vW,n,mix(clamp(.9-.5*hd,.3,1.),.42,cut),.045,L)*(.4+.6*ao);
        c+=rimLight(n0,V,u,L.e,3.4);
        float gp=darkGap(u); c+=P_burn*.85*smoothstep(-6.,4.,gp)*smoothstep(40.,6.,gp)*smoothstep(.12,0.,abs(vn(vW*.8)-.5));
        gl_FragColor=vec4(fogIt(c,vW,L.e),1.);
      }`,
  });
  const M = new THREE.Matrix4(), shapes = [make(6, 5, 0.22), make(4, 3, 0.05)], live = [];
  const put = (mesh) => { mesh.frustumCulled = false; mesh.layers.enable(1); scene.add(mesh); live.push(mesh); };
  const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(); g.computeVertexNormals(); g.translate(0, 0.5, 0);
  const rebuild = () => {
  for (const m of live.splice(0)) { scene.remove(m); m.dispose(); }
  for (const kind of [0, 1]) {
    const list = spires.filter((s) => s.kind === kind);
    const mesh = new THREE.InstancedMesh(shapes[kind], mat, list.length);
    list.forEach((s, i) => mesh.setMatrixAt(i, instMatrix(s.d, s.base - 1, s.spin, s.r, s.h, s.r, M)));
    put(mesh);
  }
  // Lintels over the gates.
  const gates = spires.filter((s) => s.kind === 1), n = gates.length / 2;
  const lint = new THREE.InstancedMesh(g, mat, n);
  for (let i = 0; i < n; i++) {
    const a = new THREE.Vector3().fromArray(gates[i * 2].d).multiplyScalar(gates[i * 2].base + 18.4);
    const b = new THREE.Vector3().fromArray(gates[i * 2 + 1].d).multiplyScalar(gates[i * 2 + 1].base + 18.4);
    const x = b.clone().sub(a), len = x.length(); x.normalize();
    const y = a.clone().add(b).normalize(), z = new THREE.Vector3().crossVectors(x, y).normalize(); y.crossVectors(z, x);
    M.makeBasis(x.multiplyScalar(len + 6), y.multiplyScalar(2.6), z.multiplyScalar(3)).setPosition(a.add(b).multiplyScalar(0.5));
    lint.setMatrixAt(i, M);
  }
  put(lint);
  };
  rebuild();
  return { rebuild };
}

/** Lantern reeds: they open in the dark and burn off when dawn reaches them. */
export function buildFlora(scene, count) {
  const stalk = new THREE.CylinderGeometry(0.035, 0.07, 1, 3, 4, true).translate(0, 0.5, 0);
  const bulb = new THREE.IcosahedronGeometry(0.17, 0).scale(1, 1.7, 1).translate(0, 1.08, 0);
  const a = stalk.toNonIndexed(), b = bulb.index ? bulb.toNonIndexed() : bulb;
  const pos = new Float32Array(a.attributes.position.count * 3 + b.attributes.position.count * 3);
  pos.set(a.attributes.position.array); pos.set(b.attributes.position.array, a.attributes.position.array.length);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const aBase = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3), aPrm = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  g.setAttribute('aBase', aBase); g.setAttribute('aPrm', aPrm);
  const refill = (density = 1) => {
  const r = rng(4242), base = [], prm = [];
  let guard = 0;
  while (base.length / 3 < count - 8 && guard++ < count * 40) {
    const z = r() * 2 - 1, t = r() * 6.2832, q = Math.sqrt(1 - z * z), d = [q * Math.cos(t), z, q * Math.sin(t)];
    if (noise3(d[0] * 7 + 3, d[1] * 7, d[2] * 7) < 0.1 || Math.abs(roadDist(...d)) < ROAD_HALF + 2) continue;
    const n = 2 + (r() * 6 | 0);
    for (let i = 0; i < n; i++) {
      const e = [d[0] + (r() - 0.5) * 0.014, d[1] + (r() - 0.5) * 0.014, d[2] + (r() - 0.5) * 0.014];
      const l = 1 / Math.hypot(...e); e[0] *= l; e[1] *= l; e[2] *= l;
      const rr = R + heightAt(...e) - 0.1;
      base.push(e[0] * rr, e[1] * rr, e[2] * rr);
      prm.push(1 + r() * r() * 3.2, r() * 6.28, noise3(d[0] * 3, d[1] * 3 + 9, d[2] * 3) * 0.9 + 0.5, r());
    }
  }
  aBase.array.set(base.slice(0, count * 3)); aPrm.array.set(prm.slice(0, count * 4)); aBase.needsUpdate = aPrm.needsUpdate = true;
  // Clumps are laid down in a fixed order, so drawing fewer thins every region evenly enough.
  g.instanceCount = Math.floor(Math.min(count, base.length / 3) * density);
  };
  refill();
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: U, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      ${BASE}
      attribute vec3 aBase; attribute vec4 aPrm;
      varying vec3 vC; varying vec3 vW; varying float vE;
      void main(){
        vec3 u=normalize(aBase); float gap=darkGap(u);
        float dist=distance(aBase,cameraPosition);
        float open=1.-smoothstep(-16.,4.,gap+aPrm.w*8.);
        float burn=smoothstep(-16.,0.,gap)*smoothstep(26.,6.,gap);
        vec3 t=normalize(abs(u.y)<.9?cross(u,vec3(0,1,0)):cross(u,vec3(1,0,0))), b=cross(u,t);
        float c=cos(aPrm.y), s=sin(aPrm.y); vec3 x=t*c+b*s, z=b*c-t*s;
        float H=aPrm.x*(.16+.84*open), y=position.y;
        vec3 bend=(x*(sin(uTime*1.3+aPrm.y*9.)*.10+.22))*y*y;
        float hot=0.; vec3 lit=vec3(0.), Vv=normalize(cameraPosition-aBase);
        for(int i=0;i<${10};i++){ if(uCarP[i].w<.5) continue; vec3 d=aBase-uCarP[i].xyz; float r=length(d);
          float k=smoothstep(9.,1.,r); bend+=(d-u*dot(d,u))/max(r,.5)*k*1.1*y*y; hot+=smoothstep(26.,3.,r);
          if(F_SSS>.5&&r<70.){ // a reed is thin: a lamp behind it makes it glow
            vec3 l=d/max(r,.5); float back=pow(clamp(dot(Vv,l),0.,1.),3.)*2.2+.4;
            lit+=uCarP[i].w<1.5?(vec3(1.,.86,.62)*smoothstep(.72,.97,dot(l,uCarF[i]))*(26./(10.+r*r*.03))+uCarC[i]*smoothstep(14.,0.,r)*.6)*back
                               :vec3(1.,.3,.05)*(34./(12.+r*r*.5))*back; } }
        float w=mix(.6,1.,open)*(1.+aPrm.x*.18)*(1.+hot*.25*step(1.,y));
        vec3 p=aBase+u*(position.y*H)+(x*position.x+z*position.z)*w+bend*H;
        if(dist>240.) p=aBase;
        vec3 tint=mix(P_tintA*2.3+vec3(0.,0.,-.12),mix(P_tintB*2.2,P_floraC,step(.72,aPrm.z)),smoothstep(.35,.6,aPrm.z));
        float tip=smoothstep(.7,1.,y);
        vC=tint*(tip*(1.1+.5*sin(uTime*1.7+aPrm.y*7.)+hot*2.2)+.07*y)*open + P_burn*1.15*burn*(.4+tip);
        vC+=vec3(.16,.09,.07)*smoothstep(6.,26.,gap);
        vE=expo(u);
        if(F_SSS>.5){
          vec3 s=sunDirAt(u), body=mix(tint,vec3(1.),.12)*(.03+.11*y);
          lit+=mix(P_sunLow,P_sunHigh,.3)*uPower*smoothstep(0.,.5,vE)*(pow(clamp(dot(Vv,-s),0.,1.),3.)*2.+.3);
          vC+=body*lit*(.3+.7*open);
        }
        vW=p;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: /* glsl */`${COMMON}
      varying vec3 vC,vW; varying float vE; void main(){ gl_FragColor=vec4(fogIt(vC,vW,vE),1.); }`,
  }));
  m.frustumCulled = false; scene.add(m);
  m.userData.refill = refill;
  return m;
}

/** Cold wells: spinning ice that dumps your heat. */
export function buildWells(scene) {
  const g = new THREE.OctahedronGeometry(1.1, 0).scale(0.75, 1.5, 0.75);
  const mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `varying vec3 vL,vW; void main(){ vec4 w=instanceMatrix*vec4(position,1.); vW=w.xyz; vL=position; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`${COMMON}
      varying vec3 vL,vW;
      void main(){ vec3 n=normalize(cross(dFdx(vW),dFdy(vW))), V=normalize(cameraPosition-vW); float f=pow(1.-abs(dot(n,V)),1.5);
        vec3 c=vec3(.25,.75,1.5)*(.35+f*2.4)+vec3(.8,1.,1.3)*pow(f,5.)*3.;
        if(F_SSS>.5){
          // Ice: a little surface light, a lot of light that has travelled through. The tips are thin and let most through.
          if(dot(n,V)<0.) n=-n;
          Lit L=light(vW,n,vec3(.5,.74,.9),vec3(.3,.55,.8),vec3(0.),1.);
          float thin=.3+.7*smoothstep(.15,1.5,abs(vL.y)), core=exp(-dot(vL.xz,vL.xz)*5.)*(1.-.5*f);
          c=L.col*.5+vec3(.25,.75,1.5)*(.14+f*1.3+core*.45)+vec3(.8,1.,1.3)*pow(f,5.)*2.4
           +through(vW,n,V,thin,L)*vec3(.3,.7,1.2)*.55+shine(vW,n,.16,.06,L)*.6;
        }
        gl_FragColor=vec4(c,1.); }`,
  }), wells.length);
  mesh.frustumCulled = false; scene.add(mesh);
  const M = new THREE.Matrix4();
  return (match, time) => {
    wells.forEach((w, i) => {
      const k = Math.min(1, Math.max(0, (match.T - match.wellAt[i] - 14) * 2));
      const p = wellPos[i];
      instMatrix(w.d, p.length() + 0.6 + Math.sin(time * 2 + i) * 0.35, time * 1.8 + i, k, k, k, M);
      mesh.setMatrixAt(i, M);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}
