/* ======================================================================================================================
   PARKED EXPERIMENT: 3D star flares ("hairy Sun"). NOT LOADED by index.html and not used by js/main.js.

   What it was: arches of thin glowing strands on the star's surface (A -> B footpoints, a white-hot head walking along, the arch expanding,
   the tail burning out), in two systems:
     - BIG flares: a CPU-animated pool of meshes (NFLARE slots x 20 strands), footpoints light the surface shader.
     - FLARE FUR: thousands of small flares in ONE draw call, fully procedural in the vertex shader (slot hash -> life span, phase, per-cycle random
       parameters), quality dial Off/Low/Medium/High (+ automatic step-down when the frame rate stays low).
   It looked cool but not like the real Sun, so the Sun now keeps just the shader surface + animated corona. Kept here to revive or improve later
   (ideas: fewer/smaller loops that stay near the limb, thin Halpha-like prominences instead of fur, real activity from sunspot groups).

   How to put it back (all of it was inside the IIFE in js/main.js; it needs THREE, starRGB(), rng-free, and the star `tilt` group):
     a) paste the BODY of this file (everything below the hook list) into main.js right before `const SPIKE_TEX=`;
     b) apply the 11 hooks below (the exact lines that used to be in main.js / index.html);
     c) optional: `activity` in look.star scaled how often flares spawned (it was read in updateFlares).
   Tested in headless Chrome with software rendering only; real-GPU frame rates were never measured.
   ====================================================================================================================== */
/* HOOKS ----------------------------------------------------------------------------------------------------------------

// 1. STAR_FRAG: add after the other uniform declarations
uniform vec3 uFA[12], uFB[12], uFV[12];   // 3D flare footpoints A/B and (envelope, head position) per big-flare slot, fed by updateFlares (12 = NFLARE)

// 2. STAR_FRAG main(): add after the starspot lines (before the limb darkening)
  // glow at the anchors of the 3D flares (see FLARE_VERT): A lights up when the flare erupts, B when its head arrives
  vec3 hot=vec3(0.);
  for(int i=0;i<12;i++){
    float e=uFV[i].x, hd=uFV[i].y;
    hot+=mix(uCol,vec3(1.),.45)*e*(exp(-(1.-dot(p,uFA[i]))*450.)*smoothstep(0.,.05,hd)+exp(-(1.-dot(p,uFB[i]))*450.)*smoothstep(.85,1.,hd))*.8*(1.+.3*sin(t*17.+float(i)*2.));
  }

// 3. STAR_FRAG main(): the last line becomes
  gl_FragColor=vec4(uCol*lum*limb+hot*(.4+.6*mu),1.);

// 4. starMaterial(): add to the uniforms
    uFA:{value:Array.from({length:12},()=>new THREE.Vector3(0,1,0))},uFB:{value:Array.from({length:12},()=>new THREE.Vector3(0,1,0))},uFV:{value:Array.from({length:12},()=>new THREE.Vector3())},

// 5. build loop: add inside `if(b.look.star){ ... }` after `g.add(b.halo,b.spikes);`
    b.nextFlare=0; b.flares=[]; const su=b.mesh.material.uniforms;   // 3D flares: tubes in the star's own frame (turn with it), scaled to the star radius
    for(let i=0;i<NFLARE;i++){   // big ones: a pool of meshes animated from the CPU; their footpoints also light up the surface (uFA/uFB)
      const mat=flareMaterial(b.look.star), mesh=new THREE.Mesh(FLARE_GEO,mat); mesh.scale.setScalar(b.phys.r*KM); mesh.frustumCulled=false; mesh.visible=false; tilt.add(mesh);
      b.flares.push({mesh,mat,active:false,t0:0,dur:1,head:0,A:su.uFA.value[i],B:su.uFB.value[i]});
    }
    b.fur=new THREE.Mesh(FUR_GEO,furMaterial(b.look.star)); b.fur.scale.setScalar(b.phys.r*KM); b.fur.frustumCulled=false; b.fur.visible=false; tilt.add(b.fur);   // the small ones: one mesh, all on the GPU

// 6. UI wiring: add next to the other sidebar listeners (and `fur:2` in the UI defaults object)
document.getElementById('furSel').addEventListener('change',e=>{furSlow=0;setFur(+e.target.value);});
setFur(Math.max(0,Math.min(3,+UI.fur||0)));

// 7. before updateStars()
let furActive=false, furSlow=0;
function setFur(l){S.fur=l; UI.fur=l; FUR_GEO.setDrawRange(0,FUR_LEVELS[l]*FUR_IDX); document.getElementById('furSel').value=String(l); persist();}

// 8. updateStars(): first line gets `furActive=false;` appended
  STAR_MATS.forEach(m=>{m.uniforms.uTime.value=now*.001;}); furActive=false;

// 9. updateStars(): inside the per-star loop, after `px` is computed
    updateFlares(b,now,R/px);
    b.fur.visible=S.fur>0&&R/px>60; if(b.fur.visible){b.fur.material.uniforms.uTime.value=now*.001; furActive=true;}   // fur only when the disc is big enough to see it

// 10. frame(): right after `dt` is computed (automatic quality step-down)
  if(furActive&&S.fur>1){furSlow=dt>.045?furSlow+1:Math.max(0,furSlow-2); if(furSlow>50){setFur(S.fur-1);furSlow=0;}}else furSlow=0;   // frame rate stuck below ~22 fps with the fur on: step the quality down

// 11. index.html: add inside <div class="opts"> (e.g. before the "Axis & equator guides" label)
    <label>Surface flares
      <select id="furSel" title="How many small flares cover a star's surface. Lower it if the animation stutters (it steps down by itself if the frame rate stays low).">
        <option value="0">Off</option>
        <option value="1">Low</option>
        <option value="2" selected>Medium</option>
        <option value="3">High</option>
      </select>
    </label>

-------------------------------------------------------------------------------------------------------------------- END HOOKS */

/* BODY ------------------------------------------------------------------------------------------------------------- */
/* ---------- 3D flares (arches on the surface) ----------
   Each flare is a tube between two footpoints A and B on the unit sphere (object space of the star, so it turns with the star). The centre line is the
   great-circle arc A->B lifted by a sin() height profile; the vertex shader builds the tube, so the CPU only feeds uniforms:
     uA,uB footpoints, uOm their angular separation, uH peak height (star radii), uW tube radius, uSeed wobble phase,
     uRise 0..1 how far the arch has expanded, uGrow 0..1 the bright head walking A->B, uTail 0..1 the tail burning out from A, uEnv overall fade.
   BIG flares (this section): spawnFlare() draws all of those from random numbers; updateFlares() runs the schedule (one every ~1.7-4.3 s, up to NFLARE=12 alive, 20 strands).
   The footpoints and envelope also go to the surface shader (uFA/uFB/uFV) so the ground glows where an arch is anchored.
   The many SMALL ones are the procedural "flare fur" further down (same maths, but evaluated entirely in one vertex shader). */
const NFLARE=12;   // must match the array sizes in STAR_FRAG
const FLARE_VERT=`#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aS; attribute float aA; attribute float aK;   // position along the arch, angle around the strand, strand index
uniform vec3 uA, uB; uniform float uOm, uH, uW, uSp, uRise, uTime, uSeed;
varying float vS; varying vec3 vN; varying vec3 vV; varying float vK; varying float vB;
vec3 hash3(float n){return fract(sin(vec3(n*12.9898,n*78.233,n*37.719))*43758.5453);}
vec3 R1;   // per-strand random numbers (set in main): lateral offset, height factor, wobble phase
vec3 arc(float s){
  vec3 d=normalize((sin((1.-s)*uOm)*uA+sin(s*uOm)*uB)/sin(uOm));
  float sn=sin(3.14159*s);
  float h=uH*uRise*(.78+.44*R1.y)*(1.+.07*sin(uTime*1.3+uSeed+R1.z*6.))*pow(sn,.8);      // arch height (differs per strand); slowly breathes
  vec3 perp=normalize(cross(uA,uB));
  float wob=uH*uRise*(.22*sin(uTime*1.9+s*5.+uSeed+R1.z*9.)+.10*sin(uTime*3.7-s*9.+uSeed*2.+R1.x*7.))*sn;   // sideways wobble
  float fan=(R1.x-.5)*2.*uSp*(.55+.45*sn);                                                // strands fan out sideways, also at the feet
  return d*(1.+h)+perp*(wob+fan);
}
void main(){
  R1=hash3(aK*3.77+uSeed*.31+1.7); vec3 R2=hash3(aK*9.31+uSeed+4.1);
  float s=aS, e=.012;
  vec3 c=arc(s), T=normalize(arc(min(s+e,1.))-arc(max(s-e,0.)));
  vec3 n1=normalize(cross(T,normalize(c))), n2=cross(T,n1), dir=n1*cos(aA)+n2*sin(aA);
  float w=uW*(.5+.5*sin(3.14159*s))*(.35+.65*uRise)*(.55+.9*R2.x);                       // thin at the feet, thickens as it grows; each strand its own thickness
  vec4 mv=modelViewMatrix*vec4(c+dir*w,1.);
  vN=normalize(normalMatrix*dir); vV=-mv.xyz; vS=s+(R1.z-.5)*.16; vK=R2.y; vB=R2.z;      // vS: heads/tails of the strands straggle
  gl_Position=projectionMatrix*mv;
  #include <logdepthbuf_vertex>
}`;
const FLARE_FRAG=`#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uStarCol; uniform float uGrow, uTail, uEnv, uTime, uSeed;
varying float vS; varying vec3 vN; varying vec3 vV; varying float vK; varying float vB;
void main(){
  #include <logdepthbuf_fragment>
  float core=pow(abs(dot(normalize(vN),normalize(vV))),1.4);
  float tail=smoothstep(uTail-.03,uTail+.14,vS);
  float vis=smoothstep(uGrow,uGrow-.04,vS)*tail*uEnv;
  float head=exp(-pow((vS-uGrow)/.05,2.))*(1.-smoothstep(.97,1.,uGrow))*tail*uEnv;   // white-hot front of the flare
  // normal alpha blending (not additive) so the arch stays visible in front of the bright disc: deep orange-red body, yellow-white core and head
  // colours are fed from the star itself: higher powers of its colour = deeper shades of the same hue (hot flare plasma looks like the star, only richer)
  vec3 deep=pow(uStarCol,vec3(4.)), mid=pow(uStarCol,vec3(2.4)), bright=pow(uStarCol,vec3(1.1));
  vec3 body=mix(deep,mid,vK);                                                              // each strand its own tone
  vec3 col=mix(body*.7,mix(mid,bright,vK),core*.8);                                        // darker rim, brighter core
  col=mix(col,mix(uStarCol,vec3(1.),.7),clamp(head*1.2+.3*core*core,0.,1.));              // head: nearly white
  col*=.9+.1*sin(uTime*14.+vS*22.+uSeed+vK*9.);   // flicker
  gl_FragColor=vec4(col,clamp(vis*(.55+.45*vB)*(.8+.2*core)+head*(.6+.4*vB),0.,1.));
}`;
function flareGeo(NK,NS,NA){   // NK strands x NS segments along the arch x NA around the strand; positions are computed in the vertex shader (the position attribute is a dummy)
  const per=(NS+1)*(NA+1), n=NK*per, aS=new Float32Array(n), aA=new Float32Array(n), aK=new Float32Array(n), idx=[];
  for(let k=0;k<NK;k++){
    for(let i=0;i<=NS;i++)for(let j=0;j<=NA;j++){const v=k*per+i*(NA+1)+j;aS[v]=i/NS;aA[v]=j/NA*Math.PI*2;aK[v]=k;}
    for(let i=0;i<NS;i++)for(let j=0;j<NA;j++){const a=k*per+i*(NA+1)+j,b=a+NA+1;idx.push(a,b,a+1,b,b+1,a+1);}
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(n*3),3)); g.setAttribute('aS',new THREE.BufferAttribute(aS,1));
  g.setAttribute('aA',new THREE.BufferAttribute(aA,1)); g.setAttribute('aK',new THREE.BufferAttribute(aK,1));
  g.setIndex(idx); return g;
}
const FLARE_GEO=flareGeo(20,56,6);   // the big bundles: 20 strands each (the many small ones are the "flare fur" below)
function flareMaterial(s){   // s = look.star: the flares take the star's colour
  const v=(x,y,z)=>({value:new THREE.Vector3(x,y,z)}), f=x=>({value:x});
  return new THREE.ShaderMaterial({vertexShader:FLARE_VERT,fragmentShader:FLARE_FRAG,transparent:true,depthWrite:false,side:THREE.DoubleSide,
    uniforms:{uStarCol:{value:new THREE.Vector3(...starRGB(s.teff,3))},uA:v(1,0,0),uB:v(0,1,0),uOm:f(1),uH:f(.1),uW:f(.01),uSp:f(.03),uSeed:f(0),uRise:f(0),uGrow:f(0),uTail:f(0),uEnv:f(0),uTime:f(0)}});
}
const _ft=new THREE.Vector3();
function spawnFlare(f,now){   // the big flares: all the randomness lives here: where, how far apart, how tall, how thick, how long, wobble phase
  const R=Math.random, u=f.mat.uniforms;
  const y=(R()-.5)*1.2, az=R()*Math.PI*2, rr=Math.sqrt(1-y*y);            // A: anywhere within about +-37 deg latitude
  f.A.set(rr*Math.cos(az),y,rr*Math.sin(az));
  const sep=.10+R()*R()*.40;                                                // footpoint separation (rad): mostly small, sometimes big
  _ft.set(R()-.5,R()-.5,R()-.5); _ft.addScaledVector(f.A,-_ft.dot(f.A)).normalize();   // random heading on the surface
  f.B.copy(f.A).multiplyScalar(Math.cos(sep)).addScaledVector(_ft,Math.sin(sep));
  u.uA.value.copy(f.A); u.uB.value.copy(f.B); u.uOm.value=sep;
  u.uH.value=Math.min(.55,sep*(.55+.8*R())+.04);                            // taller when wider
  u.uW.value=.003+.004*R()+.006*sep;                                        // radius of one strand (the flare is a bundle of 20)
  u.uSp.value=.015+.05*sep*(.6+.8*R());                                     // how far the bundle fans out sideways
  u.uSeed.value=R()*100; f.dur=(6+8*R())*1000; f.t0=now; f.active=true;
}
function stepFlare(f,now,show,act){   // advance one big flare's animation; returns its envelope 0..1 (for the surface glow)
  if(!f.active)return 0;
  const age=(now-f.t0)/f.dur, ease=k=>k*k*(3-2*k);
  if(age>=1){f.active=false;f.mesh.visible=false;return 0;}
  const u=f.mat.uniforms;
  u.uRise.value=1-Math.pow(1-Math.min(1,age/.4),2);                        // arch expands
  f.head=u.uGrow.value=ease(Math.min(1,age/.28));                           // head walks A -> B
  u.uTail.value=Math.min(1,Math.max(0,(age-.6)/.4))*1.06;                   // tail burns out from A
  u.uEnv.value=1-ease(Math.max(0,(age-.9)/.1)); u.uTime.value=now*.001;
  f.mesh.visible=show;
  return Math.min(1,age/.04)*(1-ease(Math.max(0,(age-.75)/.25)))*Math.min(1,act);
}
function updateFlares(b,now,disc){   // disc = star disc radius in px: tiny stars skip drawing the arches
  const sm=b.mesh.material.uniforms, act=b.look.star.activity===undefined?1:b.look.star.activity;
  if(act>0&&now>=b.nextFlare){const f=b.flares.find(x=>!x.active); if(f)spawnFlare(f,now); b.nextFlare=now+(2500+Math.random()*4000)/act/1.5;}   // big: one every ~1.7-4.3 s
  b.flares.forEach((f,i)=>{const env=stepFlare(f,now,disc>25,act); sm.uFV.value[i].set(env,f.head||0,0);});
}

/* ---------- flare fur: thousands of small flares in ONE draw call ----------
   Every small flare is a fixed block of vertices (FUR_K strands). Nothing is animated on the CPU: the vertex shader derives, from a hash of the flare's slot number f,
   its life span (5-12 s), a phase offset, and per cycle n = floor(t/life+phase) fresh random parameters (footpoint A anywhere on the sphere, heading, separation 10-30 deg,
   low flat arch, strand radius, wobble seed), then the same arch/strand/head-walk maths as the big flares with age = fract(t/life+phase). So each slot respawns somewhere
   new forever, with staggered phases (even coverage), and many arches cross. Quality = how many slots are drawn (setDrawRange): S.fur 0 off, 1 low, 2 medium, 3 high;
   frame() steps it down automatically if the frame rate stays low. */
const FUR_K=5, FUR_NS=10, FUR_NA=3, FUR_IDX=FUR_K*FUR_NS*FUR_NA*6, FUR_LEVELS=[0,3000,7500,13000], FUR_MAX=FUR_LEVELS[3];
const FUR_VERT=`#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aD;   // 16-bit integers: (segment index along the arch, vertex index around the strand, strand index, flare slot)
uniform float uTime;
varying float vS, vK, vB, vGrow, vTail, vEnv, vSeed; varying vec3 vN; varying vec3 vV;
vec3 hash3(float n){vec3 p=fract(vec3(n)*vec3(.1031,.1030,.0973)); p+=dot(p,p.yzx+33.33); return fract((p.xxy+p.yzz)*p.zyx);}
vec3 gA, gB, R1; float gOm, gH, gSp, gRise, gSeed;
vec3 arc(float s){
  vec3 d=normalize((sin((1.-s)*gOm)*gA+sin(s*gOm)*gB)/sin(gOm));
  float sn=sin(3.14159*s);
  float h=gH*gRise*(.78+.44*R1.y)*(1.+.07*sin(uTime*1.3+gSeed+R1.z*6.))*pow(sn,.8);
  vec3 perp=normalize(cross(gA,gB));
  float wob=gH*gRise*(.22*sin(uTime*1.9+s*5.+gSeed+R1.z*9.)+.10*sin(uTime*3.7-s*9.+gSeed*2.+R1.x*7.))*sn;
  float fan=(R1.x-.5)*2.*gSp*(.55+.45*sn);
  return d*(1.+h)+perp*(wob+fan);
}
void main(){
  float s=aD.x/${FUR_NS}., ang=aD.y/${FUR_NA}.*6.2831853, k=aD.z, f=aD.w;
  vec3 h0=hash3(f*1.371+.17);
  float life=5.+7.*h0.x, x=uTime/life+h0.y, n=floor(x), age=fract(x);          // this slot's current cycle
  vec3 r1=hash3(f*7.13+n*3.71+2.3), r2=hash3(f*11.7+n*5.19+4.1), r3=hash3(f*5.3+n*2.37+9.9);
  float y=(r1.y-.5)*1.9, az=r1.x*6.2832, rr=sqrt(1.-y*y);
  gA=vec3(rr*cos(az),y,rr*sin(az));
  float sep=.22+r1.z*.40;                                                         // footpoint distance, 12-36 deg
  vec3 td=r2-.5; td=normalize(td-gA*dot(td,gA));
  gB=gA*cos(sep)+td*sin(sep); gOm=sep;
  gH=sep*(.14+.26*r3.x)+.012; gSp=.008+.035*sep*(.6+.8*r3.z); gSeed=r2.z*100.;   // low, flat arches
  float W=.0042+.003*r3.y;                                                        // strand radius (star radii)
  float g01=min(1.,age/.28), e01=clamp((age-.9)/.1,0.,1.);
  gRise=1.-pow(1.-min(1.,age/.4),2.);
  vGrow=g01*g01*(3.-2.*g01);                                                      // head walks A -> B
  vTail=clamp((age-.6)/.4,0.,1.)*1.06;                                            // tail burns out from A
  vEnv=smoothstep(0.,.05,age)*(1.-e01*e01*(3.-2.*e01)); vSeed=gSeed;
  R1=hash3(k*3.77+gSeed*.31+1.7); vec3 R2=hash3(k*9.31+gSeed+4.1);
  float e=.012;
  vec3 c=arc(s), T=normalize(arc(min(s+e,1.))-arc(max(s-e,0.)));
  vec3 n1=normalize(cross(T,normalize(c))), n2=cross(T,n1), dir=n1*cos(ang)+n2*sin(ang);
  float w=W*(.5+.5*sin(3.14159*s))*(.35+.65*gRise)*(.55+.9*R2.x);
  vec4 mv=modelViewMatrix*vec4(c+dir*w,1.);
  vN=normalize(normalMatrix*dir); vV=-mv.xyz; vS=s+(R1.z-.5)*.16; vK=R2.y; vB=R2.z;
  gl_Position=projectionMatrix*mv;
  #include <logdepthbuf_vertex>
}`;
const FUR_FRAG=FLARE_FRAG.replace('uniform float uGrow, uTail, uEnv, uTime, uSeed;','uniform float uTime; varying float vGrow, vTail, vEnv, vSeed;')
  .replace(/uGrow/g,'vGrow').replace(/uTail/g,'vTail').replace(/uEnv/g,'vEnv').replace(/uSeed/g,'vSeed');   // same colouring as the big flares, per-flare state comes from the vertex shader
function furGeo(){
  const per=FUR_K*(FUR_NS+1)*(FUR_NA+1), n=FUR_MAX*per, aD=new Uint16Array(n*4), idx=new Uint32Array(FUR_MAX*FUR_IDX);   // 8 bytes per vertex
  let v=0, q=0;
  for(let f=0;f<FUR_MAX;f++)for(let k=0;k<FUR_K;k++){
    const kb=v;
    for(let i=0;i<=FUR_NS;i++)for(let j=0;j<=FUR_NA;j++){aD[v*4]=i;aD[v*4+1]=j;aD[v*4+2]=k;aD[v*4+3]=f;v++;}
    for(let i=0;i<FUR_NS;i++)for(let j=0;j<FUR_NA;j++){const a=kb+i*(FUR_NA+1)+j,b=a+FUR_NA+1;idx[q++]=a;idx[q++]=b;idx[q++]=a+1;idx[q++]=b;idx[q++]=b+1;idx[q++]=a+1;}
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(new Uint8Array(n),1));   // dummy: everything is computed in the vertex shader
  g.setAttribute('aD',new THREE.BufferAttribute(aD,4)); g.setIndex(new THREE.BufferAttribute(idx,1)); return g;
}
const FUR_GEO=furGeo();
function furMaterial(s){
  return new THREE.ShaderMaterial({vertexShader:FUR_VERT,fragmentShader:FUR_FRAG,transparent:true,depthWrite:false,side:THREE.DoubleSide,
    uniforms:{uStarCol:{value:new THREE.Vector3(...starRGB(s.teff,3))},uTime:{value:0}}});
}
