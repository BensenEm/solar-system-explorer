(function(){
"use strict";
const failEl=document.getElementById('fail');
function fail(){failEl.style.display='grid';}
if(typeof THREE==='undefined'||!THREE.OrbitControls||typeof Astronomy==='undefined'){fail();return;}

/* ---------- constants & data (1 scene unit = 1,000 km) ---------- */
const KM=1/1000, C_KMS=299792.458, AU=149597870.7, EARTH_R=6371;
/* ---------- object registry ----------
   Every object (star, planet, moon, later manmade / unknown) is one entry with the same shape:
     id, name, category, subtype?, parent?, note
     phys    { r: mean radius km, orient: 'earth' | 'iau' (IAU pole) | 'locked' (tidally locked to parent) | 'fixed' (unknown pole: ecliptic north) }   rotation + axis come from the ephemeris (see orientAxes)
     motion  { kind: 'fixed' | 'helio' | 'geo' | 'jmoon' | 'kepler' | 'tle', eph: astronomy-engine body (or Jupiter-moon name), el: Kepler elements for 'kepler' (JPL SBDB, ecliptic J2000), tle: key into TLE_DATA (data/tle.js) for 'tle' (SGP4 via satellite.js),
              a: orbit radius km (info), P: period days (info + orbit-line span), n: orbit-line samples }
     look    { tex, col, view: default camera distance in radii, rings?, model?: 'sat' (simple 3D marker instead of a textured sphere; the sphere stays as an invisible click target),
              photoFile?: script that sets TEXTURE_DATA[id] (data URI), lazy-loaded; photoVar?: window global already holding a data URI }
              (procedural TEX is the fallback until the photo has loaded, and for Pluto; credits are in the sidebar footer)
     features{ guides?: axis / equator / tropics / day-night border overlays; twilight?: twilight belt (atmosphere); seasons?: seasons card + camera presets }
     state   { visible: draw the object at all, trail: draw its trajectory }   <- user-controlled (sidebar, Phase 1)
   Runtime fields (pos, orbitPos, group, mesh, el, ...) are added in "build objects". */
const CATEGORIES=[
  {id:'star',label:'Stars',one:'Star'},{id:'planet',label:'Planets',one:'Planet'},{id:'moon',label:'Moons',one:'Moon'},
  {id:'manmade',label:'Manmade',one:'Manmade object'},{id:'unknown',label:'Unknown',one:'Unclassified object'}];
const mk=(id,name,category,o)=>Object.assign({id,name,category,state:{visible:true,trail:true}},o);
const planet=(id,name,r,a,P,tex,col,view,note,extra)=>mk(id,name,'planet',Object.assign({note,
  phys:{r,orient:'iau'},motion:{kind:'helio',eph:name,a:a*1e6,P,n:360},look:{tex,col,view},features:{guides:true}},extra));
// dwarf planets with Kepler elements (JPL SBDB, osculating at epoch jd; a in AU). Pole unknown -> orient 'fixed', no guides.
const dwarf=(id,name,r,el,tex,col,view,note)=>mk(id,name,'planet',{subtype:'Dwarf planet',note,phys:{r,orient:'fixed'},
  motion:{kind:'kepler',el,a:el.a*149597870.7,P:el.per,n:360},look:{tex,col,view},features:{}});
// Earth-orbiting satellites from a TLE snapshot (data/tle.js); sizes are approximate (half the largest span, km)
const sat=(id,name,r,a,subtype,note)=>mk(id,name,'manmade',{subtype,parent:'earth',note,phys:{r,orient:'fixed'},
  motion:{kind:'tle',tle:id,a,P:2*Math.PI*Math.sqrt(a*a*a/398600.4418)/86400,n:120},look:{tex:'sat',col:'#9ad1ff',view:6,model:'sat'},features:{}});
// Galilean moons: positions from astronomy-engine (relative to Jupiter), tidally locked
const jmoon=(id,name,r,a,P,col,note)=>mk(id,name,'moon',{parent:'jupiter',note,phys:{r,orient:'locked'},
  motion:{kind:'jmoon',eph:id,a,P,n:120},look:{tex:id,col,view:6},features:{guides:true}});
const OBJECTS=[
  mk('sun','Sun','star',{note:"Holds about 99.8% of all the mass in the solar system.",
    phys:{r:695700,orient:'iau'},motion:{kind:'fixed',eph:'Sun',a:0,P:0},look:{tex:'sun',col:'#ffb020',view:3},features:{}}),
  planet('mercury','Mercury',2439.7,57.91,87.97,'mercury','#9a948d',4.5,"The smallest planet, only about 1.4× as wide as our Moon."),
  planet('venus','Venus',6051.8,108.21,224.70,'venus','#e5c88f',4.5,"Earth's near-twin in size — about 95% of Earth's width.",{features:{guides:true,twilight:true}}),
  planet('earth','Earth',6371.0,149.60,365.256,'earth','#3d7fd6',4.5,"Home. About 30 Earths would fit side by side between us and the Moon.",
    {phys:{r:6371.0,orient:'earth'},features:{guides:true,twilight:true,seasons:true},look:{tex:'earth',col:'#3d7fd6',view:4.5,photoVar:'EARTH_TEX_URL'}}),
  sat('iss','ISS',0.0545,6790,'Space station',"The International Space Station: about 109 m wide, circling Earth every 93 minutes at roughly 7.7 km/s."),
  sat('hubble','Hubble',0.0066,6920,'Space telescope',"The Hubble Space Telescope, in orbit since 1990, a few hundred kilometres above Earth."),
  sat('tiangong','Tiangong',0.025,6770,'Space station',"China's space station, built from modules launched since 2021."),
  mk('moon','Moon','moon',{parent:'earth',note:"About 27% of Earth's width, orbiting roughly 30 Earth-widths away.",
    phys:{r:1737.4,orient:'iau'},motion:{kind:'geo',eph:'Moon',a:384400,P:27.32,n:360},look:{tex:'moon',col:'#bdbdbd',view:6},features:{guides:true}}),
  planet('mars','Mars',3389.5,227.94,686.98,'mars','#c1572f',4.5,"About half of Earth's width (53%).",{features:{guides:true,twilight:true}}),
  dwarf('ceres','Ceres',469.7,{a:2.7655526,e:0.0796922951,i:10.5880278,om:80.2486268,w:73.2942145,ma:274.419346,jd:2461200.5,per:1679.85312},'ceres','#9a948d',5,
    "The largest object in the asteroid belt, and the only dwarf planet in the inner solar system."),
  planet('jupiter','Jupiter',69911,778.57,4332.59,'jupiter','#d9b48a',4,"Roughly 11× Earth's width — over 1,300 Earths could fit inside."),
  jmoon('io','Io',1821.6,421700,1.769,'#e8d36a',"The most volcanically active body in the solar system."),
  jmoon('europa','Europa',1560.8,671034,3.551,'#d9cdb8',"An ice-covered moon with a salty ocean beneath the surface."),
  jmoon('ganymede','Ganymede',2634.1,1070412,7.155,'#8d8478',"The largest moon in the solar system — bigger than Mercury."),
  jmoon('callisto','Callisto',2410.3,1882709,16.689,'#6a6157',"A heavily cratered, ancient surface that has barely changed in billions of years."),
  planet('saturn','Saturn',58232,1433.53,10759.22,'saturn','#e0cf9f',7,"Its bright rings reach about 2.4 planet-radii out from the center.",{look:{tex:'saturn',col:'#e0cf9f',view:7,rings:true}}),
  planet('uranus','Uranus',25362,2872.46,30688.5,'uranus','#9be3ea',4.5,"Tilted almost 98°, so it rolls around the Sun on its side."),
  planet('neptune','Neptune',24622,4495.06,60182,'neptune','#4a6fe0',4.5,"The most distant planet; sunlight takes over four hours to reach it."),
  planet('pluto','Pluto',1188.3,5906.38,90560,'pluto','#cfb298',5,"A dwarf planet: about 19% of Earth's width, and smaller than our Moon.",{subtype:'Dwarf planet'}),
  dwarf('haumea','Haumea',780,{a:43.0602902,e:0.194443015,i:28.2084739,om:121.786056,w:240.690547,ma:223.210412,jd:2461200.5,per:103208.117},'haumea','#e6e2dc',6,
    "A fast-spinning, egg-shaped dwarf planet (drawn here as a sphere) with two small moons."),
  dwarf('makemake','Makemake',715,{a:45.5709332,e:0.158888995,i:29.027856,om:79.2948338,w:297.092273,ma:169.937996,jd:2461200.5,per:112364.807},'makemake','#c08a62',6,
    "A bright, reddish dwarf planet in the Kuiper belt."),
  dwarf('eris','Eris',1163,{a:67.9339469,e:0.438238535,i:43.9258279,om:36.0047704,w:150.794924,ma:211.774434,jd:2461200.5,per:204516.663},'eris','#e6e4df',5,
    "Almost exactly Pluto's size but about 27% more massive. One lap around the Sun takes about 560 years.")
];
OBJECTS.find(o=>o.id==='pluto').motion.n=160;
for(let i=OBJECTS.length-1;i>=0;i--){   // set up SGP4; drop satellites if the data or library is missing
  const m=OBJECTS[i].motion; if(m.kind!=='tle')continue;
  const t=window.TLE_DATA&&window.TLE_DATA[m.tle];
  if(t&&typeof satellite!=='undefined'){m.sat=satellite.twoline2satrec(t[0],t[1]);m.epochMs=(m.sat.jdsatepoch+(m.sat.jdsatepochF||0)-2440587.5)*864e5;}
  else OBJECTS.splice(i,1);
}   // Pluto is slow to sample (~1.7 ms/call)
// photo textures available as textures/<id>.js (Solar System Scope, CC BY 4.0; Pluto has none yet)
['sun','mercury','venus','moon','mars','jupiter','saturn','uranus','neptune'].forEach(id=>{OBJECTS.find(o=>o.id===id).look.photoFile='textures/'+id+'.js';});
const byId={}; OBJECTS.forEach(o=>{byId[o.id]=o;});
const typeLabel=o=>o.subtype||(o.parent?'Moon of '+byId[o.parent].name:CATEGORIES.find(c=>c.id===o.category).one);

/* ---------- ephemeris (astronomy-engine) ----------
   Astronomy gives vectors in EQJ (equatorial J2000, z = celestial north). We rotate to the ecliptic (z = ecliptic north)
   and then to three.js axes (y up): three = (x, z_ecl, -y_ecl). Counter-clockwise seen from ecliptic north. */
const OBL=23.4392911*Math.PI/180, COSE=Math.cos(OBL), SINE=Math.sin(OBL), AU_U=AU*KM, DAY_MS=864e5;
const START_MS=Date.now(), MIN_MS=Date.UTC(1700,0,1), MAX_MS=Date.UTC(2200,11,31);
const _up=new THREE.Vector3(0,1,0);
function eqj2three(x,y,z,out){return out.set(x,-y*SINE+z*COSE,-(y*COSE+z*SINE));}
// Position of an object relative to its motion origin (Sun for 'helio', parent for 'geo'), in scene units.
let _jm={ms:NaN,v:null};
function keplerPos(el,date,out){   // heliocentric ecliptic J2000 -> three axes
  const R=Math.PI/180, jd=date.getTime()/DAY_MS+2440587.5, M=((el.ma+360/el.per*(jd-el.jd))%360)*R;
  let E=M+el.e*Math.sin(M); for(let k=0;k<8;k++)E-=(E-el.e*Math.sin(E)-M)/(1-el.e*Math.cos(E));
  const xo=el.a*(Math.cos(E)-el.e), yo=el.a*Math.sqrt(1-el.e*el.e)*Math.sin(E);
  const cw=Math.cos(el.w*R), sw=Math.sin(el.w*R), ci=Math.cos(el.i*R), si=Math.sin(el.i*R), co=Math.cos(el.om*R), so=Math.sin(el.om*R);
  const x1=cw*xo-sw*yo, y1=sw*xo+cw*yo;
  return out.set((co*x1-so*ci*y1)*AU_U, si*y1*AU_U, -(so*x1+co*ci*y1)*AU_U);
}
function relPos(o,date,out){
  const m=o.motion;
  if(m.kind==='kepler')return keplerPos(m.el,date,out);
  if(m.kind==='tle'){   // SGP4 gives TEME km (~equator of date): rotate to J2000, then to scene axes. Keeps the last value if propagation fails.
    const r=satellite.propagate(m.sat,date); if(!r.position)return out;
    const j=Astronomy.RotateVector(Astronomy.Rotation_EQD_EQJ(date),new Astronomy.Vector(r.position.x/AU,r.position.y/AU,r.position.z/AU,Astronomy.MakeTime(date)));
    return eqj2three(j.x*AU_U,j.y*AU_U,j.z*AU_U,out);
  }
  if(m.kind==='jmoon'){if(_jm.ms!==date.getTime()){_jm.ms=date.getTime();_jm.v=Astronomy.JupiterMoons(date);}const v=_jm.v[m.eph];return eqj2three(v.x*AU_U,v.y*AU_U,v.z*AU_U,out);}
  const v=m.kind==='geo'?Astronomy.GeoVector(m.eph,date,false):Astronomy.HelioVector(m.eph,date);
  return eqj2three(v.x*AU_U,v.y*AU_U,v.z*AU_U,out);
}
// Body-fixed axes (X: lon 0 on the equator, Y: lon 90E, Z: north pole) in three.js world axes, written into o.ax.
// Earth: Greenwich apparent sidereal time + EQD->EQJ (undoes precession/nutation), accurate for any date.
// Everything else: IAU pole + prime-meridian angle from Astronomy.RotationAxis (spin W is measured from the equator's
// ascending node on the J2000 equator, which sits at RA = pole RA + 90 deg).
const _bas=new THREE.Matrix4(), _negY=new THREE.Vector3(), _lk=new THREE.Vector3(), _e1=new THREE.Vector3(), _e2=new THREE.Vector3();
/* Visual spin limiter. Rotation follows the simulated date, so at "5 days / s" Earth would turn 5x per second. o.axv = o.ax with the
   spin angle replaced by o.shown, which tracks the true angle but never turns faster than SPIN_CAP deg per real second (in the true
   direction). At slow speeds / paused it equals the true angle, so longitudes stay correct. o.ax (true) is used for the readouts. */
const SPIN_CAP=30;
const wrap180=a=>{a%=360;return a>180?a-360:a<-180?a+360:a;};
function spinW(o){   // spin angle of lon 0 around the pole, deg, measured against a fixed reference direction
  _e1.crossVectors(_up,o.ax.Z); if(_e1.lengthSq()<1e-9)_e1.set(1,0,0); _e1.normalize(); _e2.crossVectors(o.ax.Z,_e1);
  return Math.atan2(o.ax.X.dot(_e2),o.ax.X.dot(_e1))*180/Math.PI;
}
function limitSpin(o,date,dt){   // call after orientAxes(o,date)
  const ax=o.ax, v=o.axv; v.Z.copy(ax.Z);
  const kind=o.phys.orient; if(kind==='fixed'){v.X.copy(ax.X);v.Y.copy(ax.Y);return;}
  const W1=spinW(o); let rateDay=0;
  if(kind==='locked')rateDay=360/o.motion.P;
  else if(S.speed!==0){orientAxes(o,new Date(date.getTime()+172800)); rateDay=wrap180(spinW(o)-W1)/0.002; orientAxes(o,date);}   // numeric, un-aliased (deg/day)
  const rate=rateDay*S.speed;   // deg per real second
  if(o.shown===undefined)o.shown=W1;
  if(Math.abs(rate)<=SPIN_CAP){const catchUp=(S.speed===0?360:2*SPIN_CAP)*dt, err=wrap180(W1-o.shown); o.shown+=Math.max(-catchUp,Math.min(catchUp,err));}
  else o.shown+=Math.sign(rate)*SPIN_CAP*dt;
  o.shown=wrap180(o.shown);
  const d=wrap180(o.shown-W1)*Math.PI/180, c=Math.cos(d), s=Math.sin(d);
  v.X.copy(ax.X).multiplyScalar(c).addScaledVector(ax.Y,s); v.Y.copy(ax.Y).multiplyScalar(c).addScaledVector(ax.X,-s);
}
function orientAxes(o,date){
  const ax=o.ax;
  if(o.phys.orient==='fixed'){ax.X.set(1,0,0);ax.Y.set(0,0,-1);ax.Z.set(0,1,0);return;}
  if(o.phys.orient==='locked'){   // spin axis = parent's, lon 0 faces the parent
    const p=byId[o.parent]; ax.Z.copy(p.ax.Z); _lk.copy(p.orbitPos).sub(o.orbitPos); _lk.addScaledVector(ax.Z,-_lk.dot(ax.Z));
    if(_lk.lengthSq()>1e-12){ax.X.copy(_lk).normalize(); ax.Y.crossVectors(ax.Z,ax.X);} return;
  }
  if(o.phys.orient==='earth'){
    const g=Astronomy.SiderealTime(date)*15*Math.PI/180, c=Math.cos(g), s=Math.sin(g);
    const rot=Astronomy.Rotation_EQD_EQJ(date), t=Astronomy.MakeTime(date);
    const conv=(x,y,z,out)=>{const j=Astronomy.RotateVector(rot,new Astronomy.Vector(c*x-s*y,s*x+c*y,z,t));return eqj2three(j.x,j.y,j.z,out);};
    conv(1,0,0,ax.X);conv(0,1,0,ax.Y);conv(0,0,1,ax.Z);return;
  }
  const r=Astronomy.RotationAxis(o.motion.eph,date), n=r.north, a0=r.ra*15*Math.PI/180+Math.PI/2, w=(r.spin%360)*Math.PI/180;
  const qx=Math.cos(a0), qy=Math.sin(a0), cw=Math.cos(w), sw=Math.sin(w);   // Q = (qx,qy,0); X = cosW Q + sinW (N x Q)
  const nqx=-n.z*qy, nqy=n.z*qx, nqz=n.x*qy-n.y*qx;
  const X=[cw*qx+sw*nqx, cw*qy+sw*nqy, sw*nqz];
  eqj2three(X[0],X[1],X[2],ax.X);
  eqj2three(n.y*X[2]-n.z*X[1], n.z*X[0]-n.x*X[2], n.x*X[1]-n.y*X[0], ax.Y);   // Y = N x X
  eqj2three(n.x,n.y,n.z,ax.Z);
}

/* ---------- renderer / scene ---------- */
let renderer;
try{
  renderer=new THREE.WebGLRenderer({antialias:true,logarithmicDepthBuffer:true,powerPreference:'high-performance'});
}catch(e){fail();return;}
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
renderer.setSize(window.innerWidth,window.innerHeight);
document.getElementById('stage').appendChild(renderer.domElement);

const scene=new THREE.Scene();
scene.background=new THREE.Color(0x02030a);
const camera=new THREE.PerspectiveCamera(45,window.innerWidth/window.innerHeight,1e-5,1e8);
const root=new THREE.Group(); scene.add(root);          // floating origin: root is shifted so the focus sits at (0,0,0)
const controls=new THREE.OrbitControls(camera,renderer.domElement);
controls.enableDamping=true; controls.dampingFactor=.08; controls.enablePan=false; controls.zoomSpeed=1.3; controls.rotateSpeed=.7;
controls.target.set(0,0,0);

scene.add(new THREE.AmbientLight(0xffffff,.16));
const sunLight=new THREE.PointLight(0xffffff,1.25,0,0); root.add(sunLight);

/* ---------- procedural textures (no external images) ---------- */
function rng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function canvasTex(draw,seed){
  const c=document.createElement('canvas'); c.width=1024; c.height=512;
  const g=c.getContext('2d'); draw(g,c.width,c.height,rng(seed));
  const t=new THREE.CanvasTexture(c); t.anisotropy=renderer.capabilities.getMaxAnisotropy(); return t;
}
function blob(g,x,y,rx,ry,fill,alpha){g.globalAlpha=alpha;g.fillStyle=fill;g.beginPath();g.ellipse(x,y,rx,ry,0,0,Math.PI*2);g.fill();g.globalAlpha=1;}
function bands(g,w,h,r,cols,n){
  let y=0;const base=h/n;
  while(y<h){
    const bh=base*(.35+r()*1.3), c1=cols[Math.floor(r()*cols.length)], c2=cols[Math.floor(r()*cols.length)];
    const gr=g.createLinearGradient(0,y,0,y+bh); gr.addColorStop(0,c1); gr.addColorStop(1,c2);
    g.fillStyle=gr; g.fillRect(0,y,w,bh+1); y+=bh;
  }
}
function swirls(g,w,h,r,cols,n,alpha){for(let i=0;i<n;i++){blob(g,r()*w,r()*h,20+r()*90,2+r()*6,cols[Math.floor(r()*cols.length)],alpha);}}
function craters(g,w,h,r,n,dark){
  for(let i=0;i<n;i++){const x=r()*w,y=r()*h,rad=2+Math.pow(r(),3)*26;
    blob(g,x,y,rad,rad,dark,.22);
    g.strokeStyle='rgba(255,255,255,.12)';g.lineWidth=1.2;g.beginPath();g.arc(x-1,y-1,rad,0,Math.PI*2);g.stroke();}
}
function caps(g,w,h,col){
  let gr=g.createLinearGradient(0,0,0,h*.09);gr.addColorStop(0,col);gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,w,h*.09);
  gr=g.createLinearGradient(0,h,0,h*.91);gr.addColorStop(0,col);gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,h*.91,w,h*.09);
}
const TEX={
  sun:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#ffae1a';g.fillRect(0,0,w,h);
    for(let i=0;i<900;i++)blob(g,r()*w,r()*h,3+r()*14,3+r()*12,r()>.5?'#ff8a10':'#ffe27a',.22);},11),
  mercury:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#8d8680';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#6f6a65','#a39c95'],60,.25);craters(g,w,h,r,220,'#4d4945');},12),
  venus:()=>canvasTex((g,w,h,r)=>{bands(g,w,h,r,['#e8cf9a','#d8b878','#f0dcae','#cfa96a'],14);swirls(g,w,h,r,['#f6e7c0','#b98f52'],70,.28);},13),
  earth:()=>canvasTex((g,w,h,r)=>{
    g.fillStyle='#1b4f94';g.fillRect(0,0,w,h);
    for(let i=0;i<46;i++){const cx=r()*w,cy=h*.15+r()*h*.7,col=r()>.35?'#3f8a45':(r()>.5?'#9b8a52':'#2f6f38');
      for(let k=0;k<7;k++)blob(g,cx+(r()-.5)*70,cy+(r()-.5)*40,14+r()*48,10+r()*28,col,.95);}
    for(let i=0;i<46;i++)blob(g,r()*w,r()*h,30+r()*90,5+r()*14,'#fff',.33);
    caps(g,w,h,'rgba(245,250,255,.95)');},14),
  moon:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#a2a2a2';g.fillRect(0,0,w,h);
    for(let i=0;i<14;i++)blob(g,r()*w,h*.2+r()*h*.6,30+r()*90,25+r()*60,'#6c6c6c',.5);craters(g,w,h,r,320,'#555');},15),
  mars:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#b5532f';g.fillRect(0,0,w,h);
    for(let i=0;i<34;i++)blob(g,r()*w,h*.15+r()*h*.7,20+r()*80,15+r()*40,'#6e3320',.33);
    swirls(g,w,h,r,['#d98a52','#8a3f24'],50,.25);craters(g,w,h,r,70,'#4a2214');caps(g,w,h,'rgba(250,250,250,.9)');},16),
  jupiter:()=>canvasTex((g,w,h,r)=>{bands(g,w,h,r,['#d8b48a','#b88a60','#efdcc0','#a46f4b','#e6c9a2'],20);
    swirls(g,w,h,r,['#f4e6d0','#8f5e3e'],120,.3);blob(g,w*.62,h*.64,48,26,'#b5472b',.9);blob(g,w*.62,h*.64,30,14,'#d9784f',.8);},17),
  saturn:()=>canvasTex((g,w,h,r)=>{bands(g,w,h,r,['#e2d1a2','#c9b27c','#f0e3be','#bda472'],16);swirls(g,w,h,r,['#f7edcf','#a98f5c'],50,.22);},18),
  uranus:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#9ee2e8';g.fillRect(0,0,w,h);bands(g,w,h,r,['#9ee2e8','#8cd6dd','#b0ecf0'],8);swirls(g,w,h,r,['#cff6f8'],25,.18);},19),
  neptune:()=>canvasTex((g,w,h,r)=>{bands(g,w,h,r,['#3d63d6','#3556c4','#5a82ee','#2f4cb0'],12);swirls(g,w,h,r,['#8aa8ff','#1f338a'],70,.28);blob(g,w*.3,h*.58,40,22,'#1b2c78',.7);},20),
  ceres:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#7d7a76';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#5f5c59','#97938e'],60,.25);craters(g,w,h,r,260,'#4a4845');},31),
  eris:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#e6e4df';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#cfccc6','#f7f6f2'],50,.25);craters(g,w,h,r,40,'#b8b5ae');},32),
  haumea:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#ece9e4';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#d9d5ce','#fbfaf7'],40,.2);blob(g,w*.55,h*.5,70,40,'#a36a52',.8);},33),
  makemake:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#b9805c';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#8f5a3c','#d4a07a'],70,.3);craters(g,w,h,r,40,'#7a4a30');},34),
  io:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#e8d36a';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#f4ecc0','#c9a43a'],70,.3);for(let i=0;i<40;i++)blob(g,r()*w,r()*h,4+r()*14,4+r()*12,'#7a2f18',.75);},35),
  europa:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#d9cdb8';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#9a6b4a','#efe6d6'],120,.28);},36),
  ganymede:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#8d8478';g.fillRect(0,0,w,h);for(let i=0;i<24;i++)blob(g,r()*w,r()*h,30+r()*90,20+r()*50,'#b5ad9e',.35);craters(g,w,h,r,200,'#5c564d');},37),
  callisto:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#4f473e';g.fillRect(0,0,w,h);craters(g,w,h,r,420,'#2e2923');swirls(g,w,h,r,['#8a8174'],40,.2);},38),
  pluto:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#c4a284';g.fillRect(0,0,w,h);
    for(let i=0;i<30;i++)blob(g,r()*w,r()*h,20+r()*70,15+r()*40,'#7f5f4b',.35);
    blob(g,w*.5,h*.55,90,70,'#efe3d3',.85);blob(g,w*.43,h*.5,45,40,'#efe3d3',.85);blob(g,w*.57,h*.5,45,40,'#efe3d3',.85);craters(g,w,h,r,50,'#5a4535');},21)
};

function satModel(R){   // simple marker: body + two solar panels
  const g=new THREE.Group(), m=c=>new THREE.MeshStandardMaterial({color:c,emissive:c,emissiveIntensity:.45,roughness:.6,metalness:.2});   // emissive: stays visible on the night side
  g.add(new THREE.Mesh(new THREE.BoxGeometry(R*1.1,R*.3,R*.3),m(0xc8ccd4)));
  [-1,1].forEach(k=>{const p=new THREE.Mesh(new THREE.BoxGeometry(R*.45,R*.02,R*1.7),m(0x2a4a8a));p.position.x=k*R*.4;g.add(p);});
  return g;
}
/* ---------- build bodies ---------- */
const meshes=[];   // pickable spheres
const MAXANISO=renderer.capabilities.getMaxAnisotropy();
OBJECTS.forEach(b=>{
  b.pos=new THREE.Vector3(); b.orbitPos=new THREE.Vector3(); b.linePos=new THREE.Vector3(); b.layPos=new THREE.Vector3(); b.world=new THREE.Vector3(); b.sx=0;b.sy=0;b.px=0;b.vis=false;
  b.ax={X:new THREE.Vector3(),Y:new THREE.Vector3(),Z:new THREE.Vector3()}; b.axv={X:new THREE.Vector3(),Y:new THREE.Vector3(),Z:new THREE.Vector3()};
  const g=new THREE.Group(), tilt=new THREE.Group();   // tilt group: oriented every frame from orientAxes (axis + spin)
  g.add(tilt);
  const tex=b.look.model?null:TEX[b.look.tex]();
  const mat=b.category==='star'?new THREE.MeshBasicMaterial({map:tex}):new THREE.MeshStandardMaterial({map:tex,roughness:1,metalness:0});
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(b.phys.r*KM,72,48),mat);
  mesh.userData.id=b.id; tilt.add(mesh); meshes.push(mesh);
  if(b.look.model==='sat'){mesh.material.visible=false;tilt.add(satModel(b.phys.r*KM));}   // sphere = invisible click target
  b.mesh=mesh; b.orient=tilt; b.group=g; root.add(g);

  if(b.look.rings){
    const inner=b.phys.r*KM*1.28, outer=b.phys.r*KM*2.41;
    const geo=new THREE.RingGeometry(inner,outer,160,1);
    const p=geo.attributes.position, uv=geo.attributes.uv, v=new THREE.Vector3();
    for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i);uv.setXY(i,(v.length()-inner)/(outer-inner),.5);}
    const c=document.createElement('canvas');c.width=512;c.height=4;const cg=c.getContext('2d');
    const R=rng(77);
    for(let x=0;x<512;x++){
      let a=.75; const f=x/512;
      if(f<.12)a=.18+f*2; else if(f>.5&&f<.57)a=.04; else if(f>.9)a=.35*(1-(f-.9)*8);
      a*=.65+R()*.5; a=Math.max(0,Math.min(.95,a));
      const tone=f<.5?'226,208,165':'240,226,190';
      cg.fillStyle='rgba('+tone+','+a+')';cg.fillRect(x,0,1,4);
    }
    const rt=new THREE.CanvasTexture(c);
    b.ringMat=new THREE.MeshBasicMaterial({map:rt,side:THREE.DoubleSide,transparent:true,depthWrite:false});
    const ring=new THREE.Mesh(geo,b.ringMat);
    ring.rotation.x=-Math.PI/2; tilt.add(ring);
  }
  if(b.category==='star'){
    const c=document.createElement('canvas');c.width=c.height=256;const cg=c.getContext('2d');
    const gr=cg.createRadialGradient(128,128,0,128,128,128);
    gr.addColorStop(0,'rgba(255,200,110,1)');gr.addColorStop(.3,'rgba(255,160,60,.45)');gr.addColorStop(1,'rgba(255,120,30,0)');
    cg.fillStyle=gr;cg.fillRect(0,0,256,256);
    const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(c),blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,opacity:.9}));
    glow.scale.setScalar(b.phys.r*KM*5.5); g.add(glow);
  }
  if(b.features.guides)buildGuides(b);
  // orbit line: sampled from the ephemeris (planets: heliocentric path over one period; Moon: geocentric path, rebuilt as time moves)
  if(b.motion.kind!=='fixed'){
    b.orbN=b.motion.n;
    const geo=new THREE.BufferGeometry(); geo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(b.orbN*3),3));
    b.orbit=new THREE.LineLoop(geo,new THREE.LineBasicMaterial({color:b.parent?0xaab8dd:0x6f86b8,transparent:true,opacity:.5,depthWrite:false}));
    b.orbit.frustumCulled=false; root.add(b.orbit);
    fillOrbit(b,b.parent?START_MS-b.motion.P*DAY_MS/2:START_MS); b.orbMs=START_MS; b.orbReal=performance.now();
  }
});
function fillOrbit(b,startMs){
  const pa=b.orbit.geometry.attributes.position, v=new THREE.Vector3();
  for(let i=0;i<b.orbN;i++){
    const d=new Date(startMs+i/b.orbN*b.motion.P*DAY_MS);
    relPos(b,d,v);
    pa.setXYZ(i,v.x,v.y,v.z);
  }
  pa.needsUpdate=true;
}
// Guides (any body): spin axis (red = north end), equator, tropics, polar circles, prime meridian — all in Earth's body frame —
// plus a dashed line along the orbit-plane normal (fixed in space) so the tilt is visible.
function buildGuides(b){
  const tilt=b.orient, group=b.group, R=b.phys.r*KM;
  orientAxes(b,new Date(START_MS));
  const obl=Math.acos(b.ax.Z.y), d=Math.min(obl,Math.PI-obl);   // axis tilt vs the orbit plane (drives tropics / polar circles)
  const guides=new THREE.Group(), k=1.004;
  const mat=(c,o)=>new THREE.LineBasicMaterial({color:c,transparent:true,opacity:o,depthWrite:false});
  const circle=(lat,c,o)=>{const pts=[],y=Math.sin(lat)*R*k,rr=Math.cos(lat)*R*k;
    for(let i=0;i<180;i++){const t=i/180*Math.PI*2;pts.push(new THREE.Vector3(Math.cos(t)*rr,y,Math.sin(t)*rr));}
    return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts),mat(c,o));};
  const seg=(a,b,c,o)=>new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,a*R,0),new THREE.Vector3(0,b*R,0)]),mat(c,o));
  const eq=circle(0,0xffd24a,.95);
  guides.add(eq,circle(d,0x5fd4e8,.55),circle(-d,0x5fd4e8,.55),circle(Math.PI/2-d,0xb9c4e8,.4),circle(-(Math.PI/2-d),0xb9c4e8,.4));
  guides.add(seg(0,1.9,0xff5a5a,1),seg(0,-1.9,0x9ab4ff,1));
  const mer=[];for(let i=0;i<=90;i++){const l=-Math.PI/2+i/90*Math.PI;mer.push(new THREE.Vector3(Math.cos(l)*R*k,Math.sin(l)*R*k,0));}
  guides.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(mer),mat(0xffa860,.9)));
  tilt.add(guides);
  const nrm=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,-2.1*R,0),new THREE.Vector3(0,2.1*R,0)]),
    new THREE.LineDashedMaterial({color:0xa0a8c0,dashSize:R*.09,gapSize:R*.07,transparent:true,opacity:.7,depthWrite:false}));
  nrm.computeLineDistances(); group.add(nrm);

  // Day/night border: built around +y, then turned each frame so +y points at the Sun.
  // Dashed great circle = Sun on the horizon (sunrise/sunset line); belt = twilight, Sun 0..18 deg below the horizon
  // (12 stacked bands of 1.5 deg with fading opacity — plain materials keep the log depth buffer happy).
  const term=new THREE.Group(), tp=[], rt=R*1.006;
  for(let i=0;i<180;i++){const t=i/180*Math.PI*2;tp.push(new THREE.Vector3(Math.cos(t)*rt,0,Math.sin(t)*rt));}
  const tl=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(tp),
    new THREE.LineDashedMaterial({color:0xffe6b0,dashSize:R*.06,gapSize:R*.04,transparent:true,opacity:.95,depthWrite:false}));
  tl.computeLineDistances(); term.add(tl);
  const NB=b.features.twilight?12:0, dth=18/12*Math.PI/180;
  for(let i=0;i<NB;i++){
    term.add(new THREE.Mesh(new THREE.SphereGeometry(R*1.005,96,2,0,Math.PI*2,Math.PI/2+i*dth,dth),
      new THREE.MeshBasicMaterial({color:0xff9a4a,transparent:true,opacity:.34*Math.pow(1-(i+.5)/NB,1.7),depthWrite:false})));
  }
  // arrow toward the Sun (starts at the subsolar point)
  term.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,R*1.006,0),new THREE.Vector3(0,2.1*R,0)]),
    new THREE.LineBasicMaterial({color:0xfff27a,depthWrite:false})));
  const head=new THREE.ConeGeometry(R*.1,R*.4,20); head.translate(0,2.3*R,0);
  term.add(new THREE.Mesh(head,new THREE.MeshBasicMaterial({color:0xfff27a})));
  group.add(term); b.guides={axes:[guides,nrm],term};
}

/* ---------- photo textures (lazy) ----------
   Each textures/<id>.js is a script (not an image file: Chrome blocks file:// images as WebGL textures) that stores a data URI in
   TEXTURE_DATA. Focused objects load first; the rest trickle in one by one after start. */
window.TEXTURE_DATA=window.TEXTURE_DATA||{};
function applyPhoto(url,mat){new THREE.TextureLoader().load(url,t=>{t.anisotropy=MAXANISO;mat.map=t;mat.needsUpdate=true;});}
function ensurePhoto(o,done){
  if(o.photoState){return;} o.photoState=1;
  const finish=()=>{const d=window.TEXTURE_DATA, url=o.look.photoVar?window[o.look.photoVar]:d[o.id];
    if(url)applyPhoto(url,o.mesh.material); if(o.ringMat&&d.saturn_ring)applyPhoto(d.saturn_ring,o.ringMat); if(done)done();};
  if(o.look.photoVar||!o.look.photoFile)return finish();
  const sc=document.createElement('script');sc.src=o.look.photoFile;sc.onload=finish;sc.onerror=()=>{o.photoState=2;if(done)done();};document.head.appendChild(sc);
}
function trickle(){const o=OBJECTS.find(x=>!x.photoState&&x.look.photoFile);if(o)ensurePhoto(o,()=>setTimeout(trickle,400));}
OBJECTS.forEach(o=>{if(o.look.photoVar)ensurePhoto(o);});   // Earth: data URI is already loaded by index.html
setTimeout(trickle,1500);

// stars (follow the camera so they stay at infinity)
const starPos=new Float32Array(3500*3), sr=rng(5);
for(let i=0;i<3500;i++){const u=sr()*2-1,t=sr()*Math.PI*2,s=Math.sqrt(1-u*u);starPos[i*3]=s*Math.cos(t)*5e7;starPos[i*3+1]=u*5e7;starPos[i*3+2]=s*Math.sin(t)*5e7;}
const sg=new THREE.BufferGeometry();sg.setAttribute('position',new THREE.BufferAttribute(starPos,3));
const stars=new THREE.Points(sg,new THREE.PointsMaterial({color:0xffffff,size:1.4,sizeAttenuation:false,transparent:true,opacity:.8,depthWrite:false}));
stars.frustumCulled=false; scene.add(stars);

/* ---------- layouts ----------
   'true' = real orbit positions. 'line' / 'grid' = the *visible* objects side by side at true relative sizes (spacing is arbitrary),
   so hiding objects in the sidebar chooses what gets compared. relayout() recomputes each object's target (linePos);
   layPos eases toward it every frame, so toggling visibility or switching layout animates. */
const S={mode:'true',blend:0,ms:START_MS,speed:5,guides:true,term:true,focusId:'whole',focusPos:new THREE.Vector3(),tween:null,frame:'sun',frameQ:new THREE.Quaternion(),frameFrom:new THREE.Quaternion(),frameT:1,box:{cx:0,cy:0,w:1,h:1},orbits:true,labels:true};
function relayout(){
  const list=OBJECTS.filter(o=>o.state.visible); if(!list.length)return;
  const eff=o=>o.look.rings?o.phys.r*KM*2.45:o.phys.r*KM, gap=o=>o.parent?40:120, ROWGAP=120;
  const limit=S.mode==='grid'?Math.max(2*Math.max(...list.map(eff)),Math.sqrt(list.reduce((t,o)=>t+(2*eff(o))**2,0)*2.6)):Infinity;
  const rowsL=[]; let row=null;
  list.forEach(o=>{
    const w=2*eff(o);
    if(!row||(row.items.length&&row.w+gap(o)+w>limit)){row={items:[],w:0,h:0};rowsL.push(row);}
    row.w+=(row.items.length?gap(o):0)+w; row.h=Math.max(row.h,w); row.items.push(o);
  });
  const W=Math.max(...rowsL.map(r=>r.w)); let top=0;
  rowsL.forEach(r=>{
    let x=(W-r.w)/2; const yc=top-r.h/2;
    r.items.forEach((o,k)=>{if(k)x+=gap(o); o.linePos.set(x+eff(o),yc,0); x+=2*eff(o);
      if(!o.layInit){o.layPos.copy(o.linePos);o.layInit=true;}});   // first appearance snaps, later changes ease
    top-=r.h+ROWGAP;
  });
  const H=-top-ROWGAP; S.box.cx=W/2; S.box.cy=-H/2; S.box.w=W; S.box.h=H;
}

/* ---------- formatting helpers ---------- */
const nf=(n,d=0)=>n.toLocaleString('en-US',{maximumFractionDigits:d});
function sig(n){if(n>=100)return nf(n,0);if(n>=10)return nf(n,1);if(n>=1)return nf(n,2);return nf(n,3);}
function fmtKm(km){if(km>=1e9)return nf(km/1e9,2)+' billion km';if(km>=1e6)return nf(km/1e6,1)+' million km';if(km>=100)return nf(km,0)+' km';if(km>=1)return nf(km,1)+' km';return nf(km*1000,0)+' m';}
function fmtTime(s){if(s<1)return nf(s*1000,0)+' ms';if(s<60)return nf(s,1)+' s';if(s<3600)return nf(s/60,1)+' min';if(s<86400)return nf(s/3600,1)+' hours';return nf(s/86400,1)+' days';}
function fmtPeriod(d){return d<731?nf(d,1)+' days':nf(d/365.25,1)+' years';}

/* ---------- UI: sidebar (categories, visibility, trajectories) ---------- */
const listEl=document.getElementById('list'), infoEl=document.getElementById('info');
const SAVE_KEY='sse.v1';
const saved=(()=>{try{return JSON.parse(localStorage.getItem(SAVE_KEY))||{};}catch(e){return {};}})();
const UI=Object.assign({panelHidden:false,folded:{}},saved.ui);
OBJECTS.forEach(o=>{const s=saved.obj&&saved.obj[o.id];if(s){o.state.visible=!!s[0];o.state.trail=!!s[1];}});
function persist(){try{localStorage.setItem(SAVE_KEY,JSON.stringify({ui:UI,obj:Object.fromEntries(OBJECTS.map(o=>[o.id,[o.state.visible,o.state.trail]]))}));}catch(e){}}
const ICON={
  eye:'<svg viewBox="0 0 16 16"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z"/><circle cx="8" cy="8" r="2"/></svg>',
  trail:'<svg viewBox="0 0 16 16"><ellipse cx="8" cy="8" rx="6.5" ry="3.6" stroke-dasharray="2.2 1.6"/><circle cx="14.2" cy="8" r="1.3" class="f"/></svg>',
  fold:'<svg viewBox="0 0 16 16"><path d="M5 3l5 5-5 5"/></svg>'};
const tgBtn=(kind,title)=>{const b=document.createElement('button');b.className='tg '+kind;b.title=title;b.innerHTML=ICON[kind==='vis'?'eye':'trail'];return b;};
const rows=[], groups=[];   // rows: {el, o, vis, trl}; groups: {objs, vis, trl}
function bindGroup(g,objs){   // header toggles set every object in the group; objects can still be changed one by one afterwards
  g.objs=objs;
  g.vis.addEventListener('click',()=>{const v=!objs.every(o=>o.state.visible);objs.forEach(o=>o.state.visible=v);syncList();});
  g.trl.addEventListener('click',()=>{const v=!objs.every(o=>o.state.trail);objs.forEach(o=>o.state.trail=v);syncList();});
  groups.push(g);
}
function addRow(parent,e){
  const row=document.createElement('div');row.className='row';row.dataset.id=e.id;
  const go=document.createElement('button');go.className='go';
  go.innerHTML='<span class="sw'+(e.sp?' sp':'')+'" style="'+(e.col?'background:'+e.col:'')+'"></span><span class="nm">'+e.name+'</span><span class="sb">'+e.sub+'</span>';
  go.addEventListener('click',()=>focusOn(e.id));row.appendChild(go);
  const r={el:row,o:e.o};
  if(e.o){
    r.vis=tgBtn('vis','Show / hide');r.trl=tgBtn('trl','Show / hide trajectory');
    r.vis.addEventListener('click',()=>{e.o.state.visible=!e.o.state.visible;syncList();});
    r.trl.addEventListener('click',()=>{e.o.state.trail=!e.o.state.trail;syncList();});
    row.append(r.vis,r.trl);rows.push(r);
  }
  parent.appendChild(row);
}
function addHeader(parent,label,cls){
  const h=document.createElement('div');h.className='cat-h '+cls;
  const fold=document.createElement('button');fold.className='fold';fold.innerHTML=ICON.fold+'<span class="nm">'+label+'</span><span class="sb"></span>';
  const g={el:h,count:fold.querySelector('.sb'),vis:tgBtn('vis','Show / hide all'),trl:tgBtn('trl','Show / hide all trajectories')};
  h.append(fold,g.vis,g.trl);parent.appendChild(h);return {g,fold};
}
addRow(listEl,{id:'whole',name:'Whole system',sub:'',sp:true});
addRow(listEl,{id:'earthmoon',name:'Earth & Moon',sub:'',sp:true});
{ const {g}=addHeader(listEl,'All objects','all'); bindGroup(g,OBJECTS); }
CATEGORIES.forEach(c=>{
  const objs=OBJECTS.filter(o=>o.category===c.id); if(!objs.length)return;
  const sec=document.createElement('div');sec.className='cat';
  const {g,fold}=addHeader(sec,c.label,'');
  const body=document.createElement('div');body.className='cat-body';sec.appendChild(body);
  objs.forEach(o=>addRow(body,{id:o.id,name:o.name,col:o.look.col,o,sub:o.subtype?o.subtype.toLowerCase():'r '+nf(o.phys.r)+' km'}));
  bindGroup(g,objs);
  const setFold=f=>{sec.classList.toggle('folded',f);UI.folded[c.id]=f;};
  setFold(!!UI.folded[c.id]);
  fold.addEventListener('click',()=>{setFold(!sec.classList.contains('folded'));persist();});
  listEl.appendChild(sec);
});
function triState(btn,n,total){btn.classList.toggle('on',n===total);btn.classList.toggle('mix',n>0&&n<total);}
function syncList(){
  rows.forEach(r=>{r.vis.classList.toggle('on',r.o.state.visible);r.trl.classList.toggle('on',r.o.state.trail);
    r.el.classList.toggle('hid',!r.o.state.visible);});
  groups.forEach(g=>{const n=g.objs.length,v=g.objs.filter(o=>o.state.visible).length,t=g.objs.filter(o=>o.state.trail).length;
    triState(g.vis,v,n);triState(g.trl,t,n);g.count.textContent=v+'/'+n;});
  relayout(); persist();
}
function markActive(){listEl.querySelectorAll('.row').forEach(c=>c.classList.toggle('on',c.dataset.id===S.focusId));
  OBJECTS.forEach(b=>b.el.classList.toggle('focus',b.id===S.focusId));}
// sidebar show / hide
const panelBtn=document.getElementById('panelToggle');
function applyPanel(){document.body.classList.toggle('nopanel',UI.panelHidden);panelBtn.title=UI.panelHidden?'Show sidebar':'Hide sidebar';}
panelBtn.addEventListener('click',()=>{UI.panelHidden=!UI.panelHidden;applyPanel();persist();});
applyPanel();

let viewEl;
function renderInfo(id){
  let html='';
  if(id==='whole'){
    const sunD=2*byId.sun.phys.r, nep=byId.neptune.motion.a/sunD;
    html='<h2>Solar system</h2><p>'+(S.mode==='true'
      ?'Everything here is true to scale: sizes <i>and</i> distances. The Sun is 109 Earth-widths across, yet Neptune orbits about '+nf(nep,0)+' Sun-widths away — which is why the planets are invisible from out here. Zoom in on a dot (or pick one on the left) to find it.'
      :'The visible objects '+(S.mode==='grid'?'in a grid':'in a row')+' with their true relative sizes (spacing between them is arbitrary). Hide objects in the list on the left to compare just a few; scroll to zoom, or pick a body.')+'</p>';
  }else if(id==='earthmoon'){
    html='<h2>Earth &amp; Moon</h2><p>The Moon is 384,400 km away — about 30 Earth-widths — and 27% of Earth\'s width. '+(S.mode==='true'?'Orbit shown is the true distance.':'In the side-by-side layouts the gap is shortened.')+'</p>';
  }else{
    const b=byId[id], ratio=b.phys.r/EARTH_R, par=b.parent&&byId[b.parent];
    const rows=b.category==='manmade'?[['Approx. size',nf(b.phys.r*2000)+' m']]:[['Mean radius',nf(b.phys.r,1)+' km'],['Diameter',nf(b.phys.r*2,0)+' km'],['Width vs Earth',sig(ratio)+'×'],['Volume vs Earth',(ratio**3>=1000?nf(ratio**3,0):sig(ratio**3))+'×']];
    if(b.motion.kind!=='fixed'){
      const from=par?par.name:'Sun';
      rows.push([par?'Distance from '+from:'Mean distance from Sun',par?fmtKm(b.motion.a):fmtKm(b.motion.a)+' ('+nf(b.motion.a/AU,2)+' AU)']);
      rows.push(['Light from '+from,fmtTime(b.motion.a/C_KMS)]);
      rows.push(['Orbital period',fmtPeriod(b.motion.P)+(par?' (around '+par.name+')':'')]);
    }
    html='<h2>'+b.name+'<span>'+typeLabel(b)+'</span></h2><p>'+b.note+'</p><dl>'+rows.map(r=>'<dt>'+r[0]+'</dt><dd>'+r[1]+'</dd>').join('')+'</dl>';
  }
  if(byId[id]&&byId[id].features.seasons)html+='<div class="k2">Seasons</div><div id="live"></div>'
    +'<div class="cams"><button data-cam="sun">View from the Sun</button><button data-cam="side">Side-on to the Sun</button><button data-cam="fixed" class="wide" title="Camera fixed in space: the axis keeps the same angle all year, the Sun swings around it">Fixed view (axis tilt constant)</button></div>'
    +'<p class="leg">The axis points at the same spot in space all year. Seasons come from the changing <em>angle between the axis and the sunlight</em> (light-yellow arrow = direction to the Sun). In the <b>Sun-locked</b> frame (the Sun stays on the right) the axis visibly sways over the year; <b>Fixed view</b> holds the camera still in space instead. Scrub the date to see both.</p>'
    +'<p class="leg"><i style="background:#ff5a5a"></i>north end of spin axis &nbsp;<i style="background:#ffd24a"></i>equator &nbsp;<i style="background:#5fd4e8"></i>tropics &nbsp;<i style="background:#b9c4e8"></i>polar circles &nbsp;<i style="background:#ffa860"></i>prime meridian &nbsp;<i style="background:#a0a8c0"></i>orbit-plane normal (dashed) &nbsp;<i style="background:#ffe6b0"></i>day/night border (dashed) &nbsp;<i style="background:#ff9a4a"></i>twilight belt (Sun 0&ndash;18&deg; below horizon)</p>';
  else if(id!=='whole'&&id!=='earthmoon'&&id!=='sun')html+='<div class="k2">Right now</div><div id="live"></div>';
  html+='<div id="view"><div class="k">Current view</div><div id="v1"></div><div id="v3"></div><div id="v2"></div></div>';
  infoEl.innerHTML=html; viewEl={v1:infoEl.querySelector('#v1'),v2:infoEl.querySelector('#v2'),v3:infoEl.querySelector('#v3'),live:infoEl.querySelector('#live')}; lastLive='';
}
let lastLive='';
const seasonCache={};
function seasonsOf(y){return seasonCache[y]||(seasonCache[y]=Astronomy.Seasons(y));}
function latStr(d){return nf(Math.abs(d),1)+'° '+(d>=0?'N':'S');}
function dayLen(latDeg,decRad){
  const c=-Math.tan(latDeg*Math.PI/180)*Math.tan(decRad);
  if(c>=1)return 'polar night'; if(c<=-1)return '24 h (midnight sun)';
  const m=Math.round(24*60*Math.acos(c)/Math.PI); return Math.floor(m/60)+' h '+('0'+m%60).slice(-2)+' min';
}
function liveHTML(){
  const id=S.focusId; if(id==='whole'||id==='earthmoon'||id==='sun')return '';
  const b=byId[id], row=(k,v)=>'<dt>'+k+'</dt><dd>'+v+'</dd>';
  let rows='';
  if(b.parent){const d=tmpB.copy(b.orbitPos).sub(byId[b.parent].orbitPos).length()/KM;
    if(b.category==='manmade'){rows+=row('Altitude',nf(d-byId[b.parent].phys.r,0)+' km');
      rows+=row('TLE epoch',new Date(b.motion.epochMs).toISOString().slice(0,10));
      if(b.stale)rows+=row('Position','not shown: TLE too old for this date');}
    else rows+=row('Distance from Earth',nf(d,0)+' km');}
  else{const d=b.orbitPos.length()/KM;rows+=row('Distance from Sun',nf(d/AU,4)+' AU');rows+=row('',fmtKm(d));}
  if(b.features.seasons){
    const sd=tmpB.copy(b.orbitPos).negate().normalize(), N=b.ax.Z;
    const dec=Math.asin(Math.max(-1,Math.min(1,sd.dot(N)))), decD=dec*180/Math.PI;
    const lon=Math.atan2(sd.dot(b.ax.Y),sd.dot(b.ax.X))*180/Math.PI;
    const d=new Date(S.ms), s=seasonsOf(d.getUTCFullYear()), t=S.ms;
    const north=t<s.mar_equinox.date.getTime()?'Winter':t<s.jun_solstice.date.getTime()?'Spring':t<s.sep_equinox.date.getTime()?'Summer':t<s.dec_solstice.date.getTime()?'Autumn':'Winter';
    const opp={Winter:'Summer',Summer:'Winter',Spring:'Autumn',Autumn:'Spring'};
    rows+=row('Date (UTC)',d.toISOString().slice(0,16).replace('T',' '));
    rows+=row('Sun overhead at',latStr(decD)+', '+nf(Math.abs(lon),1)+'° '+(lon>=0?'E':'W'));
    rows+=row('Northern hemisphere',north)+row('Southern hemisphere',opp[north]);
    rows+=row('Day length at 45° N',dayLen(45,dec))+row('Day length at 45° S',dayLen(-45,dec));
    rows+=row('Day length at 70° N',dayLen(70,dec))+row('Day length at 70° S',dayLen(-70,dec));
    rows+=row('Axis tilt','23.44° (fixed in space)');
  }
  return '<dl>'+rows+'</dl>';
}

/* ---------- date & time UI ---------- */
const dateTxt=document.getElementById('dateTxt'), dateIn=document.getElementById('dateIn'), yearSl=document.getElementById('yearSl'), speedSel=document.getElementById('speed');
let slideDrag=false, lastDateTxt='';
function pause(){S.speed=0;speedSel.value='0';}
function setDateMs(ms){S.ms=Math.min(MAX_MS,Math.max(MIN_MS,ms));}
document.getElementById('btnNow').addEventListener('click',()=>setDateMs(Date.now()));
dateIn.addEventListener('change',()=>{const t=Date.parse(dateIn.value+'T12:00:00Z');if(!isNaN(t)){setDateMs(t);pause();}});
yearSl.addEventListener('pointerdown',()=>{slideDrag=true;pause();});
window.addEventListener('pointerup',()=>{slideDrag=false;});
yearSl.addEventListener('input',()=>{
  const y=new Date(S.ms).getUTCFullYear(), y0=Date.UTC(y,0,1), y1=Date.UTC(y+1,0,1);
  setDateMs(y0+Math.min(.99999,yearSl.value/1000)*(y1-y0)); pause();
});
document.querySelectorAll('[data-s]').forEach(x=>x.addEventListener('click',()=>{
  const s=seasonsOf(new Date(S.ms).getUTCFullYear()); setDateMs(s[x.dataset.s].date.getTime()); pause();
}));
function syncDateUI(){
  const iso=new Date(S.ms).toISOString(), txt=iso.slice(0,16).replace('T',' ')+' UTC';
  if(txt===lastDateTxt)return; lastDateTxt=txt; dateTxt.textContent=txt;
  if(document.activeElement!==dateIn)dateIn.value=iso.slice(0,10);
  if(!slideDrag){const y=+iso.slice(0,4), y0=Date.UTC(y,0,1), y1=Date.UTC(y+1,0,1);yearSl.value=Math.round((S.ms-y0)/(y1-y0)*1000);}
}

// camera presets for the seasons view (Earth is the focus, so the camera orbits Earth's centre)
infoEl.addEventListener('click',e=>{
  const a=e.target.closest('[data-cam]'); if(!a)return;
  const sun=tmpA.copy(byId.sun.pos).sub(byId.earth.pos).normalize(), d=camera.position.length();
  setFrame(a.dataset.cam==='fixed'?'inertial':'sun');   // presets pick the frame they make sense in
  if(a.dataset.cam==='side')sun.set(-sun.z,0,sun.x).normalize();   // perpendicular to the Sun direction, in the orbit plane
  else if(a.dataset.cam==='fixed'){
    // Classic seasons diagram: look along (orbit normal x spin axis) so the axis tilt lies in the picture plane, leaning right.
    // The camera direction is fixed in space, so the axis keeps the same on-screen angle all year while the Sun swings around.
    const A=byId.earth.ax.Z, up=_up; sun.crossVectors(up,A);
    if(sun.lengthSq()<1e-9)return; sun.normalize();
    if(A.dot(tmpB.crossVectors(tmpC.copy(sun).negate(),up))<0)sun.negate();   // right = forward x up; make the axis lean to the right
  }
  frameTarget(_q2); sun.applyQuaternion(_q2);   // world direction -> camera (view) direction in the target frame
  camera.position.copy(sun).multiplyScalar(d); controls.update();
});

// labels
const labelsEl=document.getElementById('labels');
OBJECTS.forEach(b=>{
  const el=document.createElement('div');el.className='lbl cat-'+b.category;   // dot colour by category (see CSS)
  el.innerHTML='<div class="dot"></div><div class="txt">'+b.name+'</div>';
  el.querySelector('.dot').addEventListener('click',()=>focusOn(b.id));
  el.querySelector('.txt').addEventListener('click',()=>focusOn(b.id));
  labelsEl.appendChild(el); b.el=el; b.txt=el.querySelector('.txt'); b.tw=b.name.length*6.6+18;
});

/* ---------- focus & camera ---------- */
const tmpA=new THREE.Vector3(), tmpB=new THREE.Vector3(), tmpC=new THREE.Vector3(), tgt=new THREE.Vector3(), fwd=new THREE.Vector3(), prj=new THREE.Vector3();
function fovTan(){return Math.tan(camera.fov*Math.PI/360);}
function defaultDist(id){
  if(id==='whole')return S.mode==='true'?1.1e7:Math.max(S.box.w/Math.max(camera.aspect,.6),S.box.h)/(2*fovTan())*1.35;
  if(id==='earthmoon')return S.mode==='true'?1000:150;
  const b=byId[id];return b.phys.r*KM*b.look.view;
}
function target(id,e,out){
  if(id==='whole')return out.set(S.box.cx*e,S.box.cy*e,0);
  if(id==='earthmoon'){out.copy(byId.earth.pos);return out.addScaledVector(tmpB.subVectors(byId.moon.pos,byId.earth.pos),.5*e);}
  return out.copy(byId[id].pos);
}
function applyLimits(){
  const id=S.focusId;
  if(id==='whole'){controls.minDistance=S.mode==='true'?1000:100;}
  else if(id==='earthmoon'){controls.minDistance=20;}
  else controls.minDistance=byId[id].phys.r*KM*1.25;
  controls.maxDistance=3e7;
}
/* ---------- view frame ----------
   All data is in the ecliptic frame. The frame is only how the camera sees it: root (and the stars) are rotated by frameQ.
   sun: ecliptic stays horizontal, the focus object's Sun direction is held at screen +X (the axis visibly sways over a year).
   inertial: ecliptic axes fixed. body: the focus object's spin axis vertical, Sun held at +X. Lineup mode and Sun/whole use none. */
const _q1=new THREE.Quaternion(), _q2=new THREE.Quaternion(), _qI=new THREE.Quaternion(), _fv=new THREE.Vector3(), _X=new THREE.Vector3(1,0,0);
function frameRef(id){const o=id==='earthmoon'?byId.earth:byId[id];return o&&o.category!=='star'?o:null;}
function frameTarget(out){
  const ref=frameRef(S.focusId); out.identity();
  if(!ref||S.frame==='inertial')return out;
  _fv.copy(byId.sun.orbitPos).sub(ref.orbitPos);
  if(S.frame==='body'){out.setFromUnitVectors(ref.ax.Z,_up);_fv.applyQuaternion(out);}
  _fv.y=0; if(_fv.lengthSq()<1e-12)return out;
  return out.premultiply(_q1.setFromUnitVectors(_fv.normalize(),_X));
}
function frameRestart(){S.frameFrom.copy(S.frameQ);S.frameT=0;}
function setFrame(m){S.frame=m;frameSel.value=m;frameRestart();}
function updateFrame(dt,e){
  frameTarget(_q2); if(e>0)_q2.slerp(_qI.identity(),e);
  if(S.frameT<1){S.frameT=Math.min(1,S.frameT+dt/1.2);S.frameQ.copy(S.frameFrom).slerp(_q2,easeIO(S.frameT));}
  else S.frameQ.copy(_q2);
}
function focusOn(id){
  if(byId[id])ensurePhoto(byId[id]);
  if(byId[id]&&!byId[id].state.visible){byId[id].state.visible=true;syncList();}
  S.focusId=id; frameRestart(); markActive(); renderInfo(id);
  S.tween={t0:performance.now(),dur:2400,p0:S.focusPos.clone(),l0:Math.log(camera.position.length()),l1:Math.log(defaultDist(id))};
  controls.minDistance=0.001; controls.maxDistance=1e8;
  hideHint();
}
function setMode(m){
  S.mode=m; relayout();
  document.querySelectorAll('#modes button').forEach(x=>x.classList.toggle('on',x.dataset.m===m));
  focusOn(S.focusId);
}
document.querySelectorAll('#modes button').forEach(x=>x.addEventListener('click',()=>setMode(x.dataset.m)));
const frameSel=document.getElementById('frameSel');
frameSel.addEventListener('change',()=>setFrame(frameSel.value));
document.getElementById('speed').addEventListener('change',e=>S.speed=+e.target.value);
document.getElementById('chkAxis').addEventListener('change',e=>S.guides=e.target.checked);
document.getElementById('chkTerm').addEventListener('change',e=>S.term=e.target.checked);
document.getElementById('chkOrb').addEventListener('change',e=>S.orbits=e.target.checked);
document.getElementById('chkLbl').addEventListener('change',e=>S.labels=e.target.checked);
window.addEventListener('keydown',e=>{if(e.key==='Escape'||e.key==='Home')focusOn('whole');});

// picking by clicking the canvas
const ray=new THREE.Raycaster(), ndc=new THREE.Vector2(); let down=null;
renderer.domElement.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];hideHint();});
renderer.domElement.addEventListener('pointerup',e=>{
  if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5){down=null;return;} down=null;
  ndc.set(e.clientX/window.innerWidth*2-1,-(e.clientY/window.innerHeight)*2+1);
  ray.setFromCamera(ndc,camera);
  const hit=ray.intersectObjects(meshes.filter(m=>byId[m.userData.id].group.visible),false)[0];
  if(hit)focusOn(hit.object.userData.id);
});

const hintEl=document.getElementById('hint');
function hideHint(){hintEl.style.opacity='0';}
setTimeout(hideHint,12000);
renderer.domElement.addEventListener('wheel',hideHint,{passive:true});

/* Zoom toward the hovered object: the camera always zooms toward the focus, so wheel-zooming *in* while the cursor is over another
   object makes that object the focus (camera distance is kept, the focus glides over). Hover also highlights the label. */
function pickNear(cx,cy){   // object whose dot / disc is under the cursor (closest relative to its size)
  let best=null,bd=1e9;
  OBJECTS.forEach(b=>{if(!b.group.visible||!b.vis)return;const d=Math.hypot(b.sx-cx,b.sy-cy),rad=Math.max(14,b.px);if(d<=rad&&d/rad<bd){bd=d/rad;best=b;}});
  return best;
}
function retarget(id){
  ensurePhoto(byId[id]); S.focusId=id; frameRestart(); markActive(); renderInfo(id); hideHint();
  S.tween={t0:performance.now(),dur:900,p0:S.focusPos.clone(),keepDist:true};
  applyLimits();
}
let hoverId=null;
renderer.domElement.addEventListener('pointermove',e=>{
  const o=pickNear(e.clientX,e.clientY), id=o?o.id:null; if(id===hoverId)return;
  if(hoverId)byId[hoverId].el.classList.remove('hover'); hoverId=id; if(id)byId[id].el.classList.add('hover');
  renderer.domElement.style.cursor=id?'pointer':'';
});
renderer.domElement.addEventListener('wheel',e=>{
  if(e.deltaY>=0)return;   // zooming out keeps the current focus
  const o=pickNear(e.clientX,e.clientY); if(o&&o.id!==S.focusId)retarget(o.id);
},{passive:true});

function onResize(){camera.aspect=window.innerWidth/window.innerHeight;camera.updateProjectionMatrix();renderer.setSize(window.innerWidth,window.innerHeight);}
window.addEventListener('resize',onResize);

/* ---------- main loop ---------- */
function easeIO(x){return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;}
let last=performance.now(), lastV1='', lastV2='';

function updateLabels(){
  const W=window.innerWidth,H=window.innerHeight,tanH=fovTan();
  camera.getWorldDirection(fwd);
  OBJECTS.forEach(b=>{
    b.world.copy(b.pos).applyQuaternion(root.quaternion).add(root.position);
    tmpA.copy(b.world).sub(camera.position);
    const depth=tmpA.dot(fwd);
    if(depth<=0){b.vis=false;return;}
    prj.copy(b.world).project(camera);
    b.sx=(prj.x*.5+.5)*W; b.sy=(-prj.y*.5+.5)*H; b.px=b.phys.r*KM/(depth*tanH)*(H/2); b.vis=true;
  });
  const order=OBJECTS.slice().sort((a,b)=>((b.id===S.focusId)-(a.id===S.focusId))||(b.phys.r-a.phys.r));
  const placed=[];
  order.forEach(b=>{
    const el=b.el;
    if(!S.labels||!b.group.visible||!b.vis||b.sx<-60||b.sx>W+60||b.sy<-30||b.sy>H+30||b.px>Math.max(W,H)){el.style.display='none';return;}
    el.style.display='block';
    el.style.transform='translate('+b.sx.toFixed(1)+'px,'+b.sy.toFixed(1)+'px)';
    el.classList.toggle('nodot',b.px>=8);
    const left=Math.max(10,b.px+8); b.txt.style.left=left.toFixed(1)+'px';
    const r={x0:b.sx+left,x1:b.sx+left+b.tw,y0:b.sy-10,y1:b.sy+10};
    let hide=placed.some(p=>r.x0<p.x1&&r.x1>p.x0&&r.y0<p.y1&&r.y1>p.y0);
    if(b.parent){const p=byId[b.parent];if(p.vis&&Math.hypot(b.sx-p.sx,b.sy-p.sy)<46&&S.focusId!==b.id)hide=true;}   // a child's text hides when it overlaps its parent; its dot always stays
    el.classList.toggle('notxt',hide);
    if(!hide)placed.push(r);
  });
}

function frame(now){
  const dt=Math.min(.1,(now-last)/1000);last=now;
  S.ms=Math.min(MAX_MS,Math.max(MIN_MS,S.ms+dt*S.speed*DAY_MS));
  const date=new Date(S.ms);
  const bt=S.mode!=='true'?1:0; S.blend+=(bt-S.blend)*Math.min(1,dt*3); if(Math.abs(bt-S.blend)<5e-4)S.blend=bt;
  const e=S.blend*S.blend*(3-2*S.blend);

  OBJECTS.forEach(b=>{
    if(b.motion.kind!=='fixed'){
      relPos(b,date,b.orbitPos);
      if(b.parent)b.orbitPos.add(byId[b.parent].orbitPos);
    }
    b.layPos.lerp(b.linePos,Math.min(1,dt*5));
    b.pos.lerpVectors(b.orbitPos,b.layPos,e);
    b.group.position.copy(b.pos);
    b.stale=b.motion.kind==='tle'&&Math.abs(S.ms-b.motion.epochMs)>45*DAY_MS;   // TLEs are only good for a few weeks
    b.group.visible=b.state.visible&&!b.stale;
    orientAxes(b,date); limitSpin(b,date,dt);
    _bas.makeBasis(b.axv.X,b.axv.Z,_negY.copy(b.axv.Y).negate());   // sphere UVs: local +x = lon 0, +y = north, +z = lon 90W
    b.orient.quaternion.setFromRotationMatrix(_bas);
  });
  OBJECTS.forEach(b=>{   // a moon's path is relative to its parent: rebuild it as time moves on
    if(b.parent&&b.state.trail&&!b.stale&&S.orbits&&e<1&&S.focusPos.distanceTo(byId[b.parent].pos)<b.motion.a*KM*60&&Math.abs(S.ms-b.orbMs)>.3*b.motion.P*DAY_MS&&now-b.orbReal>150){
      fillOrbit(b,S.ms-b.motion.P*DAY_MS/2);b.orbMs=S.ms;b.orbReal=now;}
  });
  OBJECTS.forEach(b=>{if(!b.guides)return;   // same Sun direction the light uses, so the border always matches the shading
    b.guides.axes.forEach(o=>o.visible=S.guides); b.guides.term.visible=S.term;
    b.guides.term.quaternion.setFromUnitVectors(_up,tmpA.copy(byId.sun.pos).sub(b.pos).normalize());});

  target(S.focusId,e,tgt);
  if(S.tween){
    const k=Math.min(1,(now-S.tween.t0)/S.tween.dur), ee=easeIO(k);
    S.focusPos.lerpVectors(S.tween.p0,tgt,ee);
    if(!S.tween.keepDist)camera.position.setLength(Math.exp(S.tween.l0+(S.tween.l1-S.tween.l0)*ee));   // keepDist: the user is zooming, leave the distance alone
    if(k>=1){S.tween=null;applyLimits();}
  }else S.focusPos.copy(tgt);
  updateFrame(dt,e);
  root.quaternion.copy(S.frameQ); stars.quaternion.copy(S.frameQ);
  root.position.copy(S.focusPos).applyQuaternion(S.frameQ).negate();
  sunLight.position.copy(byId.sun.pos);

  controls.update();
  stars.position.copy(camera.position);

  // orbit lines
  const cdist=camera.position.length(), op=.5*(1-e)*(S.orbits?1:0);
  OBJECTS.forEach(b=>{
    if(!b.orbit)return;
    if(b.parent)b.orbit.position.copy(byId[b.parent].pos);
    b.orbit.material.opacity=op;
    b.orbit.visible=b.group.visible&&b.state.trail&&op>.01&&(b.parent||cdist>b.motion.a*KM*2e-5);
  });

  renderer.render(scene,camera);
  updateLabels();

  // view readout
  const Wkm=2*cdist*fovTan()*camera.aspect*1000;
  const v1='Screen width ≈ <b>'+fmtKm(Wkm)+'</b>';
  let v3='= <b>'+sig(Wkm/(2*EARTH_R))+'</b> Earth-widths';
  if(Wkm>1.5e8)v3+=' = <b>'+sig(Wkm/AU)+'</b> AU';
  const v2='Light needs <b>'+fmtTime(Wkm/C_KMS)+'</b> to cross this view';
  syncDateUI();
  if(viewEl){
    if(viewEl.live){const h=liveHTML();if(h!==lastLive){viewEl.live.innerHTML=h;lastLive=h;}}
    if(v1!==lastV1){viewEl.v1.innerHTML=v1;viewEl.v3.innerHTML=v3;lastV1=v1;}
    if(v2!==lastV2){viewEl.v2.innerHTML=v2;lastV2=v2;}
  }
  requestAnimationFrame(frame);
}

/* ---------- start ---------- */
camera.position.set(.25,.5,1).setLength(1.1e7);
applyLimits(); syncList(); markActive(); renderInfo('whole');
requestAnimationFrame(frame);
})();
