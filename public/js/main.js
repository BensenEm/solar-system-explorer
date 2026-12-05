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
     look    { tex, col, view: default camera distance in radii, rings?, star?: { teff: surface temperature K (sets the blackbody colour), spots: 0..1 starspot coverage,
              mass: solar masses, prot?: rotation period in days (omitted: solar-like activity); everything else (colour, granule size, spots, limb darkening) is derived, see "stars" } (stars only: shader surface instead of a texture), model?: 'sat' (simple 3D marker instead of a textured sphere; the sphere stays as an invisible click target),
              photoFile?: script that sets TEXTURE_DATA[id] (data URI), lazy-loaded; photoVar?: window global already holding a data URI }
              (procedural TEX is the fallback until the photo has loaded, and for Pluto; credits are in the sidebar footer)
     features{ guides?: axis / equator / tropics / day-night border overlays; twilight?: twilight belt (atmosphere); seasons?: seasons card + camera presets }
     state   { visible: draw the object at all, trail: draw its trajectory }   <- user-controlled (sidebar, Phase 1)
   Runtime fields (pos, orbitPos, group, mesh, el, ...) are added in "build objects". */
// Sidebar groups. "Others" merges the manmade and unknown categories (each object keeps its own `category`: it drives the dot colour and the info rows).
const CATEGORIES=[
  {id:'star',label:'Stars'},{id:'planet',label:'Planets'},{id:'moon',label:'Moons'},{id:'other',label:'Others',ids:['manmade','unknown']}];
const CAT_ONE={star:'Star',planet:'Planet',moon:'Moon',manmade:'Manmade object',unknown:'Unclassified object'};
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
// Interstellar visitor on a hyperbolic path (JPL SBDB, ecliptic J2000: e > 1, q in AU, tp = JD of perihelion). Only drawn within maxAU of the Sun
// (at the simulation limits 1700 / 2200 it would be ~1000+ AU away); its orbit line is an open curve sampled in the hyperbolic anomaly.
const interstellar=(id,name,r,el,col,view,note)=>mk(id,name,'unknown',{subtype:'Interstellar object',note,phys:{r,orient:'fixed'},
  motion:{kind:'kepler',el,a:el.q/(el.e-1)*AU,P:0,open:true,maxAU:150,n:160},look:{tex:id,col,view,shape:[1,.15,.15]},features:{}});
// Moons without an astronomy-engine ephemeris (Saturn, Mars, Uranus, Neptune, Pluto): osculating elements from JPL Horizons (epoch JD 2461200.5, referred to the planet's equator, ICRF) plus the J2 secular precession of node and periapsis.
const pmoon=(parent,id,name,r,el,col,view,note,extra)=>mk(id,name,'moon',Object.assign({parent,note,phys:{r,orient:'locked'},
  motion:{kind:'pmoon',el,a:el.a,P:el.per,n:120},look:{tex:id,col,view},features:{guides:true}},extra));
const smoon=(id,name,r,el,col,view,note)=>pmoon('saturn',id,name,r,el,col,view,note);
// Stars of the constellation figures: real radius, temperature and mass (literature values as listed on Wikipedia for the primary star), drawn like the Sun but only
// while focused. They sit in their sky direction at a fixed far distance (SKY_FAR, not their real light-year distance); the camera CUTS to them instead of travelling.
const skystar=(id,name,subtype,sp,teff,mass,rSun,ly,note,prot,radec)=>mk(id,name,'star',{subtype,note,phys:{r:rSun*695700,orient:'fixed'},state:{visible:false,trail:false},   // hidden in the line/grid views until switched on
  motion:{kind:'sky',skyName:name,radec,a:0,P:0,ly,teff,mass,rSun,sp},look:{col:'#fff',view:3,star:prot?{teff,mass,prot}:{teff,mass}},features:{}});
const OBJECTS=[
  mk('sun','Sun','star',{note:"Holds about 99.8% of all the mass in the solar system.",
    phys:{r:695700,orient:'iau'},motion:{kind:'fixed',eph:'Sun',a:0,P:0},look:{col:'#fff0e0',view:3,star:{teff:5772,mass:1,prot:25.4}},features:{}}),
  skystar('betelgeuse','Betelgeuse','Red supergiant','M1-2 Ia-ab',3779,14,764,548,"The red shoulder of Orion: so large that, put in the Sun's place, it would swallow the orbits of Mercury, Venus, Earth, Mars and the asteroid belt. It will end as a supernova.",7000),
  skystar('rigel','Rigel','Blue supergiant','B8 Ia',12100,21,74.1,848,"Orion's brightest star, a blue-white supergiant about 120,000 times more luminous than the Sun."),
  skystar('alnilam','Alnilam','Blue supergiant','B0 Ia',25000,28.4,33.6,1250,"The middle star of Orion's Belt, a very hot blue supergiant roughly 270,000 times brighter than the Sun."),
  skystar('antares','Antares','Red supergiant','M1.5 Iab-Ib',3660,13,680,550,"The red heart of Scorpius, a supergiant about 680 times as wide as the Sun. Its name means 'rival of Mars' for its colour.",1700),
  skystar('deneb','Deneb','White supergiant','A2 Ia',8900,8.8,138,2029,"The tail of the Swan, over 2,000 light-years away and about 100,000 times brighter than the Sun: one of the most luminous stars you can see with the naked eye."),
  skystar('arcturus','Arcturus','Orange giant','K1.5 III',4286,1.08,25.4,36.7,"The brightest star of the northern celestial hemisphere: an old orange giant about 25 times as wide as the Sun, only 37 light-years away.",730),
  skystar('polaris','Polaris','Yellow supergiant','F7 Ib',6015,5.13,46.27,446,"The North Star: it hangs almost exactly above Earth's north pole, so it barely moves as the sky turns. It pulses in brightness every four days.",100),
  skystar('vega','Vega','White main-sequence star','A0 Va',9490,2.15,2.62,25.04,"One of the brightest stars of the northern sky, 25 light-years away. It spins once in about 16 hours, so it bulges at the equator (drawn here as a sphere). It was the North Star about 12,000 years ago."),
  skystar('sirius','Sirius','White main-sequence star','A0mA1 Va',9845,2.063,1.7144,8.61,"The brightest star in the night sky, only 8.6 light-years away. A tiny, dense white dwarf, Sirius B, circles it (not shown)."),
  skystar('alphacena','Alpha Centauri A','Sun-like star','G2 V',5748,1.0788,1.223,4.344,"The Sun's nearest Sun-like neighbour, 4.3 light-years away: almost a twin, a little larger and brighter, circling its close companion Alpha Centauri B.",28.3,[219.902,-60.834]),
  skystar('proxima','Proxima Centauri','Red dwarf','M5.5 Ve',2833,0.1221,0.162,4.246,"The closest star to the Sun. A faint red dwarf only about 1.6 times as wide as Jupiter, far too dim to see without a telescope, with violent flares.",84.9,[217.429,-62.680]),  planet('mercury','Mercury',2439.7,57.91,87.97,'mercury','#9a948d',4.5,"The smallest planet, only about 1.4× as wide as our Moon."),
  planet('venus','Venus',6051.8,108.21,224.70,'venus','#e5c88f',4.5,"Earth's near-twin in size — about 95% of Earth's width.",{features:{guides:true,twilight:true}}),
  planet('earth','Earth',6371.0,149.60,365.256,'earth','#3d7fd6',4.5,"Home. About 30 Earths would fit side by side between us and the Moon.",
    {phys:{r:6371.0,orient:'earth'},features:{guides:true,twilight:true,seasons:true},look:{tex:'earth',col:'#3d7fd6',view:4.5,photoVar:'EARTH_TEX_URL'}}),
  sat('iss','ISS',0.0545,6790,'Space station',"The International Space Station: about 109 m wide, circling Earth every 93 minutes at roughly 7.7 km/s."),
  sat('hubble','Hubble',0.0066,6920,'Space telescope',"The Hubble Space Telescope, in orbit since 1990, a few hundred kilometres above Earth."),
  sat('tiangong','Tiangong',0.025,6770,'Space station',"China's space station, built from modules launched since 2021."),
  mk('moon','Moon','moon',{parent:'earth',note:"About 27% of Earth's width, orbiting roughly 30 Earth-widths away.",
    phys:{r:1737.4,orient:'iau'},motion:{kind:'geo',eph:'Moon',a:384400,P:27.32,n:360},look:{tex:'moon',col:'#bdbdbd',view:6},features:{guides:true}}),
  planet('mars','Mars',3389.5,227.94,686.98,'mars','#c1572f',4.5,"About half of Earth's width (53%).",{features:{guides:true,twilight:true}}),
  pmoon('mars','phobos','Phobos',13,{a:9377.784659,e:0.01480837,i:1.9415055,om:335.22184,w:293.25976,ma:148.46903,per:0.31911756},'#8a7f76',6,"Circles Mars three times a day, closer than any other moon in the solar system, and is slowly spiralling inwards.",{look:{tex:'phobos',col:'#8a7f76',view:6,shape:[1,.88,.7],photoUrl:'/textures/moons/phobos.jpg'}}),
  pmoon('mars','deimos','Deimos',7.8,{a:23458.68093,e:0.0003264192,i:1.9304514,om:269.71436,w:153.4299,ma:296.435,per:1.2625707},'#9a8c7c',6,"The smaller, outer moon of Mars: only about 12 km across, with a smooth, dusty surface.",{look:{tex:'deimos',col:'#9a8c7c',view:6,shape:[1,.77,.65]}}),
  dwarf('ceres','Ceres',469.7,{a:2.7655526,e:0.0796922951,i:10.5880278,om:80.2486268,w:73.2942145,ma:274.419346,jd:2461200.5,per:1679.85312},'ceres','#9a948d',5,
    "The largest object in the asteroid belt, and the only dwarf planet in the inner solar system."),
  planet('jupiter','Jupiter',69911,778.57,4332.59,'jupiter','#d9b48a',4,"Roughly 11× Earth's width — over 1,300 Earths could fit inside."),
  jmoon('io','Io',1821.6,421700,1.769,'#e8d36a',"The most volcanically active body in the solar system."),
  jmoon('europa','Europa',1560.8,671034,3.551,'#d9cdb8',"An ice-covered moon with a salty ocean beneath the surface."),
  jmoon('ganymede','Ganymede',2634.1,1070412,7.155,'#8d8478',"The largest moon in the solar system — bigger than Mercury."),
  jmoon('callisto','Callisto',2410.3,1882709,16.689,'#6a6157',"A heavily cratered, ancient surface that has barely changed in billions of years."),
  planet('saturn','Saturn',58232,1433.53,10759.22,'saturn','#e0cf9f',7,"Its bright rings reach about 2.4 planet-radii out from the center.",{look:{tex:'saturn',col:'#e0cf9f',view:7,rings:true}}),
  smoon('mimas','Mimas',198.2,{a:186002.3983,e:0.01689924478,i:1.578365611,om:242.6326915,w:208.1245306,ma:174.7819605,per:0.947208},'#b9b5ae',5,"Its giant Herschel crater makes it look like the Death Star."),
  smoon('enceladus','Enceladus',252.1,{a:238413.3056,e:0.003962073,i:0.007283973,om:246.282994,w:289.0000319,ma:254.5054888,per:1.374563},'#f2f6fa',5,"Geysers of water ice spray from its south pole, feeding Saturn's E ring."),
  smoon('tethys','Tethys',531.1,{a:294972.0469,e:0.001180451,i:1.091607997,om:149.5871089,w:279.8856352,ma:4.671123911,per:1.891799},'#d8d6d2',5,"An icy moon almost split in two by a 2,000 km long canyon."),
  smoon('dione','Dione',561.4,{a:377644.7353,e:0.001631425,i:0.02856405614,om:204.4221272,w:96.23021455,ma:191.8237722,per:2.740324},'#cfcdc8',5,"A bright ice moon with long cliffs, a possible ocean below its crust."),
  smoon('rhea','Rhea',763.8,{a:527267.6483,e:0.001431242,i:0.3057627428,om:87.17745245,w:116.7826857,ma:335.4703312,per:4.520770},'#c3c0ba',5,"Saturn's second-largest moon, a heavily cratered ball of ice."),
  smoon('titan','Titan',2574.7,{a:1221970.753,e:0.02881986633,i:0.4029127364,om:250.8589757,w:326.8761144,ma:341.8327956,per:15.9487},'#d99a4a',5,"The only moon with a thick atmosphere, and lakes of liquid methane on its surface."),
  smoon('hyperion','Hyperion',135,{a:1484889.332,e:0.09595198755,i:0.9983418664,om:220.0035959,w:254.1497787,ma:112.7298211,per:21.36628},'#b59a80',5,"A sponge-like, tumbling moon with a chaotic rotation (drawn here as a sphere and locked to Saturn)."),
  smoon('iapetus','Iapetus',734.5,{a:3558378.345,e:0.02908873483,i:15.80085508,om:253.1178809,w:349.2467937,ma:103.7386574,per:79.2593},'#a8956f',5,"Two-faced: one hemisphere is coal-dark, the other bright as snow. A ridge circles its equator."),
  planet('uranus','Uranus',25362,2872.46,30688.5,'uranus','#9be3ea',4.5,"Tilted almost 98°, so it rolls around the Sun on its side."),
  pmoon('uranus','miranda','Miranda',235.8,{a:129872.7181,e:0.001233629,i:175.57355,om:74.137161,w:311.0054,ma:277.39308,per:1.4140197},'#aaaaaa',6,"A patchwork of grooves and cliffs, as if torn apart and put back together. Verona Rupes may be the tallest cliff in the solar system.",{look:{tex:'miranda',col:'#aaaaaa',view:6,photoUrl:'/textures/moons/miranda.jpg',fill:true}}),
  pmoon('uranus','ariel','Ariel',578.9,{a:190950.1094,e:0.0005236522,i:179.98079,om:249.77728,w:316.9358,ma:305.59339,per:2.5208992},'#b5b2ad',6,"The brightest of Uranus's moons, with deep canyons and smooth, young-looking plains.",{look:{tex:'ariel',col:'#b5b2ad',view:6,photoUrl:'/textures/moons/ariel.jpg',fill:true}}),
  pmoon('uranus','umbriel','Umbriel',584.7,{a:266000.2105,e:0.004321819,i:179.92207,om:258.54222,w:145.84936,ma:146.34833,per:4.1447515},'#6e6c69',6,"The darkest of the large Uranian moons, with one mysterious bright ring on its surface.",{look:{tex:'umbriel',col:'#6e6c69',view:6,photoUrl:'/textures/moons/umbriel.jpg',fill:true}}),
  pmoon('uranus','titania','Titania',788.4,{a:436267.3633,e:0.002543625,i:179.95901,om:359.98964,w:88.427129,ma:41.716876,per:8.7056152},'#a39d96',6,"Uranus's largest moon, scarred by huge canyons and cliffs.",{look:{tex:'titania',col:'#a39d96',view:6,photoUrl:'/textures/moons/titania.jpg',fill:true}}),
  pmoon('uranus','oberon','Oberon',761.4,{a:583465.5999,e:0.001729393,i:179.80605,om:336.40419,w:317.92727,ma:254.08311,per:13.464604},'#8d8680',6,"The outermost large moon of Uranus: old, heavily cratered, with dark material on some crater floors.",{look:{tex:'oberon',col:'#8d8680',view:6,photoUrl:'/textures/moons/oberon.jpg',fill:true}}),
  planet('neptune','Neptune',24622,4495.06,60182,'neptune','#4a6fe0',4.5,"The most distant planet; sunlight takes over four hours to reach it."),
  pmoon('neptune','triton','Triton',1353.4,{a:354765.8586,e:0.0001424732,i:156.82346,om:191.71553,w:96.894689,ma:325.02934,per:5.8770724},'#d8d2c8',6,"Neptune's giant moon orbits backwards, is probably a captured Kuiper-belt object, and has nitrogen geysers.",{look:{tex:'triton',col:'#d8d2c8',view:6,photoUrl:'/textures/moons/triton.jpg',fill:true}}),
  planet('pluto','Pluto',1188.3,5906.38,90560,'pluto','#cfb298',5,"A dwarf planet: about 19% of Earth's width, and smaller than our Moon.",{subtype:'Dwarf planet'}),
  pmoon('pluto','charon','Charon',606,{a:19595.75815,e:0.0001602645,i:0.082032231,om:11.170589,w:144.00775,ma:37.35634,per:6.3872187},'#8f8a86',6,"Half as wide as Pluto. The two keep the same face towards each other, circling a point in space between them."),
  dwarf('haumea','Haumea',780,{a:43.0602902,e:0.194443015,i:28.2084739,om:121.786056,w:240.690547,ma:223.210412,jd:2461200.5,per:103208.117},'haumea','#e6e2dc',6,
    "A fast-spinning, egg-shaped dwarf planet (drawn here as a sphere) with two small moons."),
  dwarf('makemake','Makemake',715,{a:45.5709332,e:0.158888995,i:29.027856,om:79.2948338,w:297.092273,ma:169.937996,jd:2461200.5,per:112364.807},'makemake','#c08a62',6,
    "A bright, reddish dwarf planet in the Kuiper belt."),
  dwarf('eris','Eris',1163,{a:67.9339469,e:0.438238535,i:43.9258279,om:36.0047704,w:150.794924,ma:211.774434,jd:2461200.5,per:204516.663},'eris','#e6e4df',5,
    "Almost exactly Pluto's size but about 27% more massive. One lap around the Sun takes about 560 years."),
  // 1I/ʻOumuamua: elements from JPL SBDB solution 16 (Micheli et al. 2018, non-gravitational terms included). Size: ~230 x 35 x 35 m is an estimate (shape drawn as a 6.5:1 cigar).
  interstellar('oumuamua','ʻOumuamua',0.115,{e:1.201133796102373,q:0.2559115812959116,i:122.7417062847286,om:24.59690955523242,w:241.8105360304898,tp:2458006.007321375},'#b5654a',6,
    "The first known visitor from another star system, found in 2017: a small, strangely elongated rock that swung past the Sun and is now leaving the solar system for good.")
];
OBJECTS.find(o=>o.id==='pluto').motion.n=160;
for(let i=OBJECTS.length-1;i>=0;i--){   // set up SGP4; drop satellites if the data or library is missing
  const m=OBJECTS[i].motion; if(m.kind!=='tle')continue;
  const t=window.TLE_DATA&&window.TLE_DATA[m.tle];
  if(t&&typeof satellite!=='undefined'){m.sat=satellite.twoline2satrec(t[0],t[1]);m.epochMs=(m.sat.jdsatepoch+(m.sat.jdsatepochF||0)-2440587.5)*864e5;}
  else OBJECTS.splice(i,1);
}   // Pluto is slow to sample (~1.7 ms/call)
// photo textures available as textures/<id>.js (Solar System Scope, CC BY 4.0; Pluto has none yet; stars use a shader instead)
['mercury','venus','moon','mars','jupiter','saturn','uranus','neptune'].forEach(id=>{OBJECTS.find(o=>o.id===id).look.photoFile='/textures/'+id+'.js';});
const byId={}; OBJECTS.forEach(o=>{byId[o.id]=o;});
const typeLabel=o=>o.subtype||(o.parent?'Moon of '+byId[o.parent].name:CAT_ONE[o.category]);

/* ---------- ephemeris (astronomy-engine) ----------
   Astronomy gives vectors in EQJ (equatorial J2000, z = celestial north). We rotate to the ecliptic (z = ecliptic north)
   and then to three.js axes (y up): three = (x, z_ecl, -y_ecl). Counter-clockwise seen from ecliptic north. */
const OBL=23.4392911*Math.PI/180, COSE=Math.cos(OBL), SINE=Math.sin(OBL), AU_U=AU*KM, DAY_MS=864e5;
const START_MS=Date.now(), MIN_MS=Date.UTC(1700,0,1), MAX_MS=Date.UTC(2200,11,31);
const _up=new THREE.Vector3(0,1,0);
function eqj2three(x,y,z,out){return out.set(x,-y*SINE+z*COSE,-(y*COSE+z*SINE));}
// Position of an object relative to its motion origin (Sun for 'helio', parent for 'geo'), in scene units.
let _jm={ms:NaN,v:null};
// orbital-plane coordinates (AU; x towards perihelion) -> heliocentric ecliptic J2000 -> three axes
function orbitToScene(el,xo,yo,out){
  const R=Math.PI/180, cw=Math.cos(el.w*R), sw=Math.sin(el.w*R), ci=Math.cos(el.i*R), si=Math.sin(el.i*R), co=Math.cos(el.om*R), so=Math.sin(el.om*R);
  const x1=cw*xo-sw*yo, y1=sw*xo+cw*yo;
  return out.set((co*x1-so*ci*y1)*AU_U, si*y1*AU_U, -(so*x1+co*ci*y1)*AU_U);
}
const GAUSS_K=0.01720209895;   // Gaussian gravitational constant (rad/day, AU^1.5)
function hyperXY(el,H){const a=el.q/(el.e-1); return [a*(el.e-Math.cosh(H)), a*Math.sqrt(el.e*el.e-1)*Math.sinh(H)];}   // H = hyperbolic anomaly; H = 0 is perihelion
function keplerPos(el,date,out){
  const R=Math.PI/180, jd=date.getTime()/DAY_MS+2440587.5;
  if(el.e>=1){   // hyperbolic (unbound): M = e sinh H - H, mean motion from the Gaussian constant
    const a=el.q/(el.e-1), M=GAUSS_K/Math.pow(a,1.5)*(jd-el.tp);
    let H=Math.asinh(M/el.e); for(let k=0;k<40;k++){const d=(el.e*Math.sinh(H)-H-M)/(el.e*Math.cosh(H)-1); H-=d; if(Math.abs(d)<1e-12)break;}
    const p=hyperXY(el,H); return orbitToScene(el,p[0],p[1],out);
  }
  const M=((el.ma+360/el.per*(jd-el.jd))%360)*R;
  let E=M+el.e*Math.sin(M); for(let k=0;k<8;k++)E-=(E-el.e*Math.sin(E)-M)/(1-el.e*Math.cos(E));
  return orbitToScene(el,el.a*(Math.cos(E)-el.e),el.a*Math.sqrt(1-el.e*el.e)*Math.sin(E),out);
}
// Planet moons: Kepler orbit in the planet's equatorial frame (X = ascending node of the equator on the J2000 equator, Z = pole), node and periapsis drifting by J2 (R/p)^2.
const PLANET_FIELD={saturn:{eph:'Saturn',R:60268,J2:16290.7e-6},mars:{eph:'Mars',R:3396.2,J2:1960.45e-6},uranus:{eph:'Uranus',R:25559,J2:3343.43e-6},neptune:{eph:'Neptune',R:24764,J2:3408.43e-6},pluto:{eph:'Pluto',R:1188.3,J2:0}};
function pmoonPos(el,pl,date,out){
  const R=Math.PI/180, dt=date.getTime()/DAY_MS+2440587.5-2461200.5, n=2*Math.PI/el.per, p=el.a*(1-el.e*el.e), k=pl.J2*(pl.R/p)*(pl.R/p), ci=Math.cos(el.i*R);
  const om=(el.om+(-1.5*n*k*ci*dt)/R)*R, w=(el.w+(0.75*n*k*(5*ci*ci-1)*dt)/R)*R, M=(el.ma*R+n*dt)%(2*Math.PI);
  let E=M+el.e*Math.sin(M); for(let j=0;j<8;j++)E-=(E-el.e*Math.sin(E)-M)/(1-el.e*Math.cos(E));
  const xo=el.a*(Math.cos(E)-el.e), yo=el.a*Math.sqrt(1-el.e*el.e)*Math.sin(E), cw=Math.cos(w), sw=Math.sin(w), co=Math.cos(om), so=Math.sin(om), si=Math.sin(el.i*R);
  const x1=cw*xo-sw*yo, y1=sw*xo+cw*yo, X=co*x1-so*ci*y1, Y=so*x1+co*ci*y1, Z=si*y1;   // Saturn-equatorial frame, km
  const r=Astronomy.RotationAxis(pl.eph,date), N=r.north, a0=r.ra*15*R+Math.PI/2, qx=Math.cos(a0), qy=Math.sin(a0);   // Q = node direction in EQJ, Y' = N x Q
  const yx=N.y*0-N.z*qy, yy=N.z*qx-N.x*0, yz=N.x*qy-N.y*qx, s=KM;
  return eqj2three((X*qx+Y*yx+Z*N.x)*s,(X*qy+Y*yy+Z*N.y)*s,(X*0+Y*yz+Z*N.z)*s,out);
}const parentOf=o=>o.parent;
const SKY_FAR=2e9;   // scene units (= 2e12 km): where a focused star is drawn; its real distance (light-years) is only shown as text
function skyStarPos(m,out){
  if(!m.dir&&m.radec){const a=m.radec[0]*Math.PI/180,d=m.radec[1]*Math.PI/180; m.dir=eqj2three(Math.cos(d)*Math.cos(a),Math.cos(d)*Math.sin(a),Math.sin(d),new THREE.Vector3()).normalize();}
  if(!m.dir){for(const c of CONST){const t=c.s.find(x=>x[1]===m.skyName);if(t){m.dir=skyDir(t[0],new THREE.Vector3());break;}} if(!m.dir)m.dir=new THREE.Vector3(1,0,0);}
  return out.copy(m.dir).multiplyScalar(SKY_FAR);
}
function relPos(o,date,out){
  const m=o.motion;
  if(m.kind==='sky')return skyStarPos(m,out);
  if(m.kind==='kepler')return keplerPos(m.el,date,out);
  if(m.kind==='tle'){   // SGP4 gives TEME km (~equator of date): rotate to J2000, then to scene axes. Keeps the last value if propagation fails.
    const r=satellite.propagate(m.sat,date); if(!r.position)return out;
    const j=Astronomy.RotateVector(Astronomy.Rotation_EQD_EQJ(date),new Astronomy.Vector(r.position.x/AU,r.position.y/AU,r.position.z/AU,Astronomy.MakeTime(date)));
    return eqj2three(j.x*AU_U,j.y*AU_U,j.z*AU_U,out);
  }
  if(m.kind==='pmoon')return pmoonPos(m.el,PLANET_FIELD[byId[parentOf(o)].id],date,out);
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
  oumuamua:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#7a4a38';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#573226','#a96a4f'],70,.3);},45),
  ceres:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#7d7a76';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#5f5c59','#97938e'],60,.25);craters(g,w,h,r,260,'#4a4845');},31),
  eris:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#e6e4df';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#cfccc6','#f7f6f2'],50,.25);craters(g,w,h,r,40,'#b8b5ae');},32),
  haumea:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#ece9e4';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#d9d5ce','#fbfaf7'],40,.2);blob(g,w*.55,h*.5,70,40,'#a36a52',.8);},33),
  makemake:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#b9805c';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#8f5a3c','#d4a07a'],70,.3);craters(g,w,h,r,40,'#7a4a30');},34),
  mimas:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#a9a69f';g.fillRect(0,0,w,h);craters(g,w,h,r,300,'#6f6c66');blob(g,w*.3,h*.5,60,60,'#6f6c66',.6);},41),
  enceladus:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#eef3f7';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#cfe0ec','#ffffff'],50,.25);craters(g,w,h,r,60,'#b8c8d4');},42),
  tethys:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#cfcdc9';g.fillRect(0,0,w,h);craters(g,w,h,r,220,'#8e8b86');},43),
  dione:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#c7c5c0';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#eeeeea','#9a9892'],70,.25);craters(g,w,h,r,200,'#8a8882');},44),
  rhea:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#bdbab4';g.fillRect(0,0,w,h);craters(g,w,h,r,380,'#807d77');swirls(g,w,h,r,['#e6e4de'],40,.2);},45),
  titan:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#d99a4a';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#c27f33','#e8b56e'],40,.12);},46),
  hyperion:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#a58d76';g.fillRect(0,0,w,h);craters(g,w,h,r,500,'#5e4c3c');},47),
  iapetus:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#e9e6df';g.fillRect(0,0,w,h);g.fillStyle='#3a342c';g.fillRect(0,0,w*.5,h);g.fillStyle='#e9e6df';g.fillRect(w*.5,0,w*.5,h);craters(g,w,h,r,120,'#6a645a');},48),
  phobos:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#8a7f76';g.fillRect(0,0,w,h);craters(g,w,h,r,300,'#5b534c');},51),
  deimos:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#9a8c7c';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#b3a592'],40,.15);craters(g,w,h,r,120,'#7b6f61');},52),
  charon:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#8f8a86';g.fillRect(0,0,w,h);craters(g,w,h,r,200,'#6b6763');swirls(g,w,h,r,['#a8a39e'],50,.2);const gr=g.createLinearGradient(0,0,0,h*.22);gr.addColorStop(0,'rgba(120,52,38,.85)');gr.addColorStop(1,'rgba(120,52,38,0)');g.fillStyle=gr;g.fillRect(0,0,w,h*.22);},53),
  miranda:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#a2a2a2';g.fillRect(0,0,w,h);craters(g,w,h,r,200,'#6e6e6e');},54),
  ariel:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#b0ada8';g.fillRect(0,0,w,h);craters(g,w,h,r,200,'#7b7873');},55),
  umbriel:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#5f5d5a';g.fillRect(0,0,w,h);craters(g,w,h,r,260,'#3e3c3a');},56),
  titania:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#9d978f';g.fillRect(0,0,w,h);craters(g,w,h,r,260,'#6f6a63');},57),
  oberon:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#857e78';g.fillRect(0,0,w,h);craters(g,w,h,r,320,'#4f4a45');},58),
  triton:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#cfc9bd';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#b6b0a4','#e6dfd0'],60,.2);g.fillStyle='rgba(120,90,70,.4)';g.fillRect(0,h*.55,w,h*.2);},59),
  io:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#e8d36a';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#f4ecc0','#c9a43a'],70,.3);for(let i=0;i<40;i++)blob(g,r()*w,r()*h,4+r()*14,4+r()*12,'#7a2f18',.75);},35),
  europa:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#d9cdb8';g.fillRect(0,0,w,h);swirls(g,w,h,r,['#9a6b4a','#efe6d6'],120,.28);},36),
  ganymede:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#8d8478';g.fillRect(0,0,w,h);for(let i=0;i<24;i++)blob(g,r()*w,r()*h,30+r()*90,20+r()*50,'#b5ad9e',.35);craters(g,w,h,r,200,'#5c564d');},37),
  callisto:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#4f473e';g.fillRect(0,0,w,h);craters(g,w,h,r,420,'#2e2923');swirls(g,w,h,r,['#8a8174'],40,.2);},38),
  pluto:()=>canvasTex((g,w,h,r)=>{g.fillStyle='#c4a284';g.fillRect(0,0,w,h);
    for(let i=0;i<30;i++)blob(g,r()*w,r()*h,20+r()*70,15+r()*40,'#7f5f4b',.35);
    blob(g,w*.5,h*.55,90,70,'#efe3d3',.85);blob(g,w*.43,h*.5,45,40,'#efe3d3',.85);blob(g,w*.57,h*.5,45,40,'#efe3d3',.85);craters(g,w,h,r,50,'#5a4535');},21)
};

/* ---------- stars: everything is derived from catalogue data ----------
   Input per star (look.star): teff [K], mass [Msun], prot [days, optional]; the radius is phys.r. NOTHING else is typed in per star and no colour is hand-picked.
     colour ........ Planck spectrum x CIE 1931 colour-matching functions -> linear sRGB (no saturation boost); the corona and sprites use the same colour
     granule size .. pressure scale height ~ Teff/g, g = G M / R^2 (calibrated: the Sun has 1000 km granules); lifetime = size / convective speed (~ sqrt(Teff))
     granule contrast: cells/lanes are temperature perturbations of the surface; brightness per colour channel follows the Planck law (so lanes are also redder)
     limb darkening: grey atmosphere (Eddington-Barbier): the emerging light comes from optical depth mu, T^4 = 3/4 Teff^4 (tau + 2/3), per channel (so the edge reddens)
     starspots ..... umbra temperature from Berdyugina 2005 (Teff - Tspot), area fraction from the Rossby number Ro = Prot / tau_c(B-V) (Wright 2011, Noyes 1984), no spots above the Kraft break
   The only constants are calibrations to the Sun (marked SUN) and display choices shared by ALL stars (LIVE, EXPOSURE). Features smaller than a pixel are averaged
   (the Sun looks smooth from afar and granulation appears as you zoom in, like the real thing). */
function cieXYZ(l){   // CIE 1931 2-degree observer, multi-lobe Gaussian fit (Wyman, Sloan & Shirley 2013); l in nm
  const g=(m,s1,s2)=>{const t=(l-m)/(l<m?s1:s2);return Math.exp(-.5*t*t);};
  return [1.056*g(599.8,37.9,31.0)+.362*g(442.0,16.0,26.7)-.065*g(501.1,20.4,26.2),
          .821*g(568.8,46.9,40.5)+.286*g(530.9,16.3,31.1),
          1.217*g(437.0,11.8,36.0)+.681*g(459.0,26.0,13.8)];
}
function planckNm(l,T){return 1/(Math.pow(l,5)*(Math.exp(1.4387769e7/(l*T))-1));}   // spectral radiance (relative), wavelength in nm
function starLinear(T){   // linear sRGB of a blackbody at T, scaled so the largest channel is 1
  let X=0,Y=0,Z=0; for(let l=380;l<=780;l+=5){const b=planckNm(l,T),c=cieXYZ(l);X+=b*c[0];Y+=b*c[1];Z+=b*c[2];}
  const c=[3.2406*X-1.5372*Y-.4986*Z,-.9689*X+1.8758*Y+.0415*Z,.0557*X-.2040*Y+1.0570*Z].map(v=>Math.max(0,v)), m=Math.max(c[0],c[1],c[2])||1;
  return c.map(v=>v/m);
}
function starRGB(T){   // the same colour, sRGB-encoded 0..1 (for sprites, the corona, the sky dots)
  return starLinear(T).map(v=>v<=.0031308?12.92*v:1.055*Math.pow(v,1/2.4)-.055);
}
const hex2=v=>Math.round(v*255).toString(16).padStart(2,'0');
function starHex(T){const c=starRGB(T);return '#'+hex2(c[0])+hex2(c[1])+hex2(c[2]);}
const STAR_SUN={teff:5772,g:27420,gran:1000,vconv:2,prot:25.4,spotFrac:.001,penFrac:.2,contrast:.14,umbraGran:3.75,sizeSigma:.28};   // SUN: IAU nominal Teff; log g 4.438; granule 1000 km, flow ~2 km/s; sidereal rotation; spot area fraction (assumed cycle mean ~1/3 of the cycle-23 peak of 0.35%); penumbral T deficit / umbral; rms continuum contrast of granulation; median umbral radius in granule sizes and log-normal sigma of the radius (umbral areas span 1.5-141 millionths of a hemisphere, Bogdan 1988: geometric middle 14.5 MSH = 3750 km radius)
const STAR_LIVE=20, STAR_EXPOSURE=.8;   // display choices, identical for every star: simulated seconds per real second for granule motion; brightness scale before the sRGB encode
const RO_SAT=.13, KRAFT=[6200,7000];     // activity saturates below Ro ~ 0.13; stars hotter than ~6200-7000 K have no convective envelope to make spots
const G_MEAN=0.4962, G_RMS=0.3468;       // mean and rms of the granulation pattern field g in STAR_FRAG, measured from a close-up render (82,500 px); they only calibrate the temperature amplitude
function bvOfTeff(T){let lo=-.4,hi=2.2;for(let i=0;i<40;i++){const m=(lo+hi)/2;(4600*(1/(.92*m+1.7)+1/(.92*m+.62))>T)?lo=m:hi=m;}return (lo+hi)/2;}   // inverse of the Ballesteros 2012 B-V -> T
function turnover(T){const x=1-bvOfTeff(T);return Math.pow(10,x>0?1.362-.166*x+.025*x*x-5.323*x*x*x:1.362-.14*x);}   // convective turnover time [days], Noyes 1984 as used by Wright 2011
function dlnB(l,T){const x=1.4387769e7/(l*T);return x*Math.exp(x)/(Math.exp(x)-1);}   // d ln B / d ln T at wavelength l [nm]
const STAR_EPS=STAR_SUN.contrast/(dlnB(550,STAR_SUN.teff)*G_RMS);   // fractional temperature amplitude of the granulation that gives the Sun its observed ~14% rms contrast; the same for every star
function starModel(s,rKm){   // -> shader constants for one star
  const T=s.teff, g=6.674e-8*(s.mass||1)*1.98847e33/Math.pow(rKm*1e5,2);
  const L=STAR_SUN.gran*(T/STAR_SUN.teff)*(STAR_SUN.g/g);                       // granule size [km]
  const tau=L/(STAR_SUN.vconv*Math.sqrt(T/STAR_SUN.teff));                       // granule turnover [s]
  const roSun=STAR_SUN.prot/turnover(STAR_SUN.teff), ro=s.prot?s.prot/turnover(T):roSun;
  const f=STAR_SUN.spotFrac*Math.min(roSun/ro,roSun/RO_SAT)*(1-sstep(KRAFT[0],KRAFT[1],T)); // spot area fraction
  const lmax=(80-50*sstep(.1,.5,ro))*Math.PI/180;                                 // spot latitude limit: solar belt for slow rotators, everywhere for fast ones
  const ru=Math.min(.12,STAR_SUN.umbraGran*L/rKm), rp=2.3*ru, c=Math.max(.28,2.6*rp*Math.exp(2*STAR_SUN.sizeSigma));   // median umbra radius, penumbra radius (unit radii), spot grid cell (room for the largest spots)
  const P=Math.min(1,f*c*c/(1.5*Math.PI*rp*rp*Math.exp(2*STAR_SUN.sizeSigma*STAR_SUN.sizeSigma)*Math.sin(lmax)));                   // chance that a grid cell holds a spot
  const dTu=Math.min(T-1500,Math.max(0,3.58e-5*T*T+.249*T-808));                  // Berdyugina 2005: Teff - T(umbra)
  return {gran:Math.max(3,rKm/L),rate:Math.PI*STAR_LIVE/tau,spotK:1/c,spotP:f>0?P:0,spotR:ru,spotLat:Math.sin(lmax),dTu,dTp:dTu*STAR_SUN.penFrac,L,ro,f};
}
function sstep(a,b,x){const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);}
function strHash(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0)/4294967296;}
const STAR_VERT=`#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vP; varying vec3 vN; varying vec3 vV;
void main(){
  vP=position; vN=normalize(normalMatrix*normal);
  vec4 mv=modelViewMatrix*vec4(position,1.); vV=-mv.xyz;
  gl_Position=projectionMatrix*mv;
  #include <logdepthbuf_vertex>
}`;
const STAR_FRAG=`#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uCol; uniform float uTime, uTeff, uGran, uRate, uEps, uSeed, uExp, uSK, uSP, uSR, uSLat, uDTu, uDTp, uSSig;
varying vec3 vP; varying vec3 vN; varying vec3 vV;
const float GMEAN=${G_MEAN.toFixed(4)};
const vec3 LAM=vec3(610.,550.,465.);   // effective wavelengths [nm] of the sRGB red, green and blue primaries
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;}
vec4 mod289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 permute(vec4 x){return mod289(((x*34.)+1.)*x);}
vec4 tis(vec4 r){return 1.79284291400159-.85373472095314*r;}
float snoise(vec3 v){   // simplex noise (Ashima / Gustavson, MIT)
  const vec2 C=vec2(1./6.,1./3.); const vec4 D=vec4(0.,.5,1.,2.);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
  vec3 ns=.142857142857*D.wyz-D.xzx;
  vec4 j=p-49.*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.+1.; vec4 s1=floor(b1)*2.+1.; vec4 sh=-step(h,vec4(0.));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 nr=tis(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3))); p0*=nr.x;p1*=nr.y;p2*=nr.z;p3*=nr.w;
  vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.); m=m*m;
  return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
vec3 hash3(float n){return fract(sin(vec3(n*12.9898,n*78.233,n*37.719))*43758.5453);}
vec3 h33(vec3 p){p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx);}
vec3 worley(vec3 p,float t){   // (F1, F2, cell id) of cellular noise whose cell centres drift on small orbits (granules shift and re-form)
  vec3 i=floor(p), f=p-i; float d1=9., d2=9., id=0.;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){
    vec3 g=vec3(float(x),float(y),float(z)), h=h33(i+g), o=.5+.16*sin(t*(.6+.8*h.zxy)+6.2831853*h);
    vec3 r=g+o-f; float d=dot(r,r);
    if(d<d1){d2=d1;d1=d;id=h.x;}else if(d<d2){d2=d;}
  }
  return vec3(sqrt(d1),sqrt(d2),id);
}
vec3 planckB(float T){return 1./(exp(1.4387769e7/(LAM*T))-1.);}   // relative radiance per sRGB primary
vec2 spotsAt(vec3 p,float fpx){   // (umbra, penumbra) coverage: discs on a jittered grid, only in the star's spot belt
  vec3 q=p*uSK, ci=floor(q); float um=0., pe=0.;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){
    vec3 c=ci+vec3(float(x),float(y),float(z)), h=h33(c+uSeed*.37), h2=h33(c.zxy+7.7+uSeed), h3=h33(c.yzx+3.1+uSeed);
    if(h2.x>uSP)continue;
    vec3 a=normalize(c+h); if(abs(a.y)>uSLat)continue;
    float d=acos(clamp(dot(p,a),-1.,1.)), ru=uSR*exp(uSSig*clamp((h2.y+h2.z+h3.x-1.5)*2.,-2.,2.)), rp=2.3*ru, e=max(fpx,.04*ru);
    um=max(um,1.-smoothstep(ru-e,ru+e,d)); pe=max(pe,1.-smoothstep(rp-e,rp+e,d));
  }
  return vec2(um,pe);
}
void main(){
  #include <logdepthbuf_fragment>
  vec3 p=normalize(vP);
  float mu=clamp(dot(normalize(vN),normalize(vV)),0.,1.);
  float fpx=length(fwidth(p));                                   // size of one pixel on the unit sphere
  float res=1.-smoothstep(.15,.45,fpx*uGran);                     // 1: granules are resolved, 0: smaller than a pixel (show their average)
  float T=uTeff;
  if(res>0.){
    vec3 gp=p*uGran;
    gp+=.30*vec3(snoise(gp*.55+vec3(0.,0.,uSeed)),snoise(gp*.55+vec3(19.1,7.3,uSeed)),snoise(gp*.55+vec3(3.7,41.,uSeed)));   // irregular, rounded cell shapes
    vec3 w=worley(gp,uTime*uRate+uSeed);
    float core=1.-smoothstep(.12,.78,w.x);                       // hot middle of a granule
    float gap=smoothstep(0.,.27,w.y-w.x);                        // 0 inside an intergranular lane
    float g=gap*(.60+.40*core)+(w.z-.5)*.12*gap;                 // pattern field (statistics: GMEAN, G_RMS)
    T*=1.+uEps*res*(g-GMEAN);
  }
  if(uSP>0.){vec2 sp=spotsAt(p,fpx); T=mix(T,uTeff-uDTp,sp.y); T=mix(T,uTeff-uDTu,sp.x);}
  vec3 limb=planckB(uTeff*pow(.75*(mu+.6666667),.25))/planckB(uTeff*pow(.75*1.6666667,.25));   // grey-atmosphere limb darkening per channel
  vec3 col=uCol*(planckB(T)/planckB(uTeff))*limb*uExp;
  gl_FragColor=vec4(pow(clamp(col,0.,1.),vec3(1./2.2)),1.);      // linear -> display
}`;
const STAR_MATS=[], STAR_GLOW_PX=96;   // halo size in screen px when the star is unresolved: a display choice, the same for every star

function starMaterial(s,rKm,id){
  const m=starModel(s,rKm), u=(v)=>({value:v});
  const mat=new THREE.ShaderMaterial({vertexShader:STAR_VERT,fragmentShader:STAR_FRAG,extensions:{derivatives:true},uniforms:{
    uCol:u(new THREE.Vector3(...starLinear(s.teff))),uTime:u(0),uTeff:u(s.teff),uGran:u(m.gran),uRate:u(m.rate),uEps:u(STAR_EPS),uSeed:u(strHash(id)*50),uExp:u(STAR_EXPOSURE),
    uSK:u(m.spotK),uSP:u(m.spotP),uSR:u(m.spotR),uSLat:u(m.spotLat),uDTu:u(m.dTu),uDTp:u(m.dTp),uSSig:u(STAR_SUN.sizeSigma)}});
  mat.userData.model=m; STAR_MATS.push(mat); return mat;
}
/* Halo + corona: a camera-facing quad (billboard in the vertex shader; half-width uHalf world units) with an animated shader.
   Coordinates are in star radii (rr = 1 at the limb) so structure scales with the star: slithering streamers drifting through noise.
   'uRes' fades the structure out when the disc is only a few px (then only the smooth glow remains). Real-clock driven, like the surface. */
const CORONA_VERT=`#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uHalf; varying vec2 vUv;
void main(){
  vUv=position.xy; vec4 c=modelViewMatrix*vec4(0.,0.,0.,1.); c.xy+=position.xy*uHalf;
  gl_Position=projectionMatrix*c;
  #include <logdepthbuf_vertex>
}`;
const CORONA_FRAG=`#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uCol; uniform float uTime, uDisc, uRes, uSeed;
varying vec2 vUv;
`+STAR_FRAG.slice(STAR_FRAG.indexOf('vec3 mod289'),STAR_FRAG.indexOf('vec3 hash3'))+`
vec3 hash3(float n){return fract(sin(vec3(n*12.9898,n*78.233,n*37.719))*43758.5453);}
void main(){
  #include <logdepthbuf_fragment>
  float t=uTime, r=length(vUv); if(r>=1.){discard;}
  float rr=r/uDisc, th=atan(vUv.y,vUv.x);
  float glow=min(1.,.95*exp(-r*8.)+.30*exp(-r*3.)+.055*exp(-r*1.3))*(1.-r*r*r);   // smooth halo (screen-sized when the star is a dot)
  float s=smoothstep(.96,1.,rr)*(1.-smoothstep(.55,.95,r))*uRes;   // structure only outside the disc, only when resolved
  vec2 dir=vec2(cos(th),sin(th));
  float rays=snoise(vec3(dir*2.2,t*.16+rr*.3+uSeed))*.6+snoise(vec3(dir*5.5,-t*.24+uSeed+5.))*.4;   // streamers wander and breathe
  float corona=.32*exp(-(rr-1.)*1.9)/(rr*rr)*clamp(.6+.55*rays,0.,1.6);
  vec3 col=uCol*(glow+s*corona);
  gl_FragColor=vec4(col,1.);
}`;
const CORONA_GEO=new THREE.PlaneGeometry(2,2);
function coronaMaterial(s){
  return new THREE.ShaderMaterial({vertexShader:CORONA_VERT,fragmentShader:CORONA_FRAG,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{
    uCol:{value:new THREE.Vector3(...starRGB(s.teff))},uTime:{value:0},uHalf:{value:1},uDisc:{value:.33},uRes:{value:1},uSeed:{value:Math.random()*50}}});
}
const SPIKE_TEX=(()=>{   // four-point diffraction cross + fainter diagonals
  const N=256, c=document.createElement('canvas'); c.width=c.height=N; const g=c.getContext('2d'), h=N/2; g.translate(h,h); g.globalCompositeOperation='lighter';
  [[0,1],[Math.PI/2,1],[Math.PI,1],[-Math.PI/2,1],[Math.PI/4,.28],[3*Math.PI/4,.28],[-Math.PI/4,.28],[-3*Math.PI/4,.28]].forEach(([a,k])=>{
    g.save(); g.rotate(a); const lg=g.createLinearGradient(0,0,h,0); lg.addColorStop(0,'rgba(255,255,255,'+(.9*k)+')'); lg.addColorStop(.25,'rgba(255,255,255,'+(.28*k)+')'); lg.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle=lg; g.beginPath(); g.moveTo(0,-1.6); g.lineTo(h,0); g.lineTo(0,1.6); g.fill(); g.restore();});
  return new THREE.CanvasTexture(c);
})();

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
  const tex=b.look.model||b.look.star?null:TEX[b.look.tex]();
  const mat=b.look.star?starMaterial(b.look.star,b.phys.r,b.id):new THREE.MeshStandardMaterial({map:tex,roughness:1,metalness:0});
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(b.phys.r*KM,72,48),mat);
  if(b.look.shape)mesh.scale.set(...b.look.shape);   // non-spherical bodies ('Oumuamua): stretch the sphere along local x (r = half the longest axis)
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
  if(b.look.star){   b.look.col=starHex(b.look.star.teff);   // sidebar colour from the data too
  // halo/corona + spikes, both tinted with the star's colour and sized every frame in updateStars()
    b.halo=new THREE.Mesh(CORONA_GEO,coronaMaterial(b.look.star)); b.halo.frustumCulled=false;   // billboard in its vertex shader
    b.spikes=new THREE.Sprite(new THREE.SpriteMaterial({map:SPIKE_TEX,color:new THREE.Color(...starRGB(b.look.star.teff)),blending:THREE.AdditiveBlending,depthWrite:false,transparent:true}));
    g.add(b.halo,b.spikes);
  }
  if(b.features.guides)buildGuides(b);
  // orbit line: sampled from the ephemeris (planets: heliocentric path over one period; Moon: geocentric path, rebuilt as time moves)
  if(b.motion.kind!=='fixed'&&b.motion.kind!=='sky'){
    b.orbN=b.motion.n;
    const geo=new THREE.BufferGeometry(); geo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(b.orbN*3),3));
    b.orbit=new (b.motion.open?THREE.Line:THREE.LineLoop)(geo,new THREE.LineBasicMaterial({color:b.parent?0xaab8dd:0x6f86b8,transparent:true,opacity:.5,depthWrite:false}));   // open (hyperbolic) paths must not close
    b.orbit.frustumCulled=false; root.add(b.orbit);
    fillOrbit(b,b.parent?START_MS-b.motion.P*DAY_MS/2:START_MS); b.orbMs=START_MS; b.orbReal=performance.now();
  }
});
function fillOrbit(b,startMs){
  const pa=b.orbit.geometry.attributes.position, v=new THREE.Vector3();
  if(b.motion.open){   // hyperbola from -Hm to +Hm (out to maxAU on both sides), evenly in H so the sharp bend at perihelion gets enough points
    const el=b.motion.el, Hm=Math.acosh((b.motion.maxAU/(el.q/(el.e-1))+1)/el.e);
    for(let i=0;i<b.orbN;i++){const p=hyperXY(el,-Hm+2*Hm*i/(b.orbN-1)); orbitToScene(el,p[0],p[1],v); pa.setXYZ(i,v.x,v.y,v.z);}
    pa.needsUpdate=true; return;
  }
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
// Voyager-era maps only cover the lit hemisphere (black elsewhere): the black gap is filled by diffusing the colour of the surrounding map into it (normalised blur) plus fine noise.
function fillGaps(img){
  const W=img.width,H=img.height,c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d');g.drawImage(img,0,0);
  const id=g.getImageData(0,0,W,H),d=id.data,N=W*H;let miss=new Uint8Array(N);
  for(let i=0;i<N;i++)if(d[i*4]+d[i*4+1]+d[i*4+2]<24)miss[i]=1;
  for(let pass=0;pass<2;pass++){const m2=miss.slice();for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x;if(!miss[i]&&(miss[i-1]||miss[i+1]||miss[i-W]||miss[i+W]))m2[i]=1;}miss=m2;}   // grow the mask over the ragged edge
  const S=16,w=Math.ceil(W/S),h=Math.ceil(H/S),A=[new Float32Array(w*h),new Float32Array(w*h),new Float32Array(w*h)],K=new Float32Array(w*h);
  let mr=0,mg=0,mb=0,mn=0;
  for(let i=0;i<N;i++)if(!miss[i]){const j=Math.floor(i/W/S)*w+Math.floor((i%W)/S);A[0][j]+=d[i*4];A[1][j]+=d[i*4+1];A[2][j]+=d[i*4+2];K[j]++;mr+=d[i*4];mg+=d[i*4+1];mb+=d[i*4+2];mn++;}
  if(!mn)return c; mr/=mn;mg/=mn;mb/=mn;
  const blur=a=>{const o=new Float32Array(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){let s=0,n=0;for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=h)continue;for(let dx=-1;dx<=1;dx++){s+=a[yy*w+(x+dx+w)%w];n++;}}o[y*w+x]=s/n;}return o;};
  let B=A,BK=K; for(let it=0;it<60;it++){B=B.map(blur);BK=blur(BK);}
  const rnd=rng(11),nz=new Float32Array(64*32);for(let i=0;i<nz.length;i++)nz[i]=rnd();
  const vn=(x,y)=>{const xi=Math.floor(x),yi=Math.floor(y),fx=x-xi,fy=y-yi,s=t=>t*t*(3-2*t),v=(a,b)=>nz[((b%32+32)%32)*64+((a%64+64)%64)];return v(xi,yi)*(1-s(fx))*(1-s(fy))+v(xi+1,yi)*s(fx)*(1-s(fy))+v(xi,yi+1)*(1-s(fx))*s(fy)+v(xi+1,yi+1)*s(fx)*s(fy);};
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;if(!miss[i])continue;
    const x0=Math.max(0,Math.min(w-1,Math.floor(x/S))),y0=Math.max(0,Math.min(h-1,Math.floor(y/S))),j=y0*w+x0,k=BK[j]>1e-6;
    const n=.85+.3*(vn(x/18,y/18)*.5+vn(x/6,y/6)*.3+vn(x/2.5,y/2.5)*.2);
    d[i*4]=(k?B[0][j]/BK[j]:mr)*n;d[i*4+1]=(k?B[1][j]/BK[j]:mg)*n;d[i*4+2]=(k?B[2][j]/BK[j]:mb)*n;d[i*4+3]=255;}
  g.putImageData(id,0,0);return c;
}
function applyPhotoFilled(url,mat){const im=new Image();im.onload=()=>{const t=new THREE.CanvasTexture(fillGaps(im));t.anisotropy=MAXANISO;mat.map=t;mat.needsUpdate=true;};im.src=url;}
function ensurePhoto(o,done){
  if(o.photoState){return;} o.photoState=1;
  if(o.look.photoUrl){if(o.look.fill)applyPhotoFilled(o.look.photoUrl,o.mesh.material);else applyPhoto(o.look.photoUrl,o.mesh.material);if(done)done();return;}
  const finish=()=>{const d=window.TEXTURE_DATA, url=o.look.photoVar?window[o.look.photoVar]:d[o.id];
    if(url)applyPhoto(url,o.mesh.material); if(o.ringMat&&d.saturn_ring)applyPhoto(d.saturn_ring,o.ringMat); if(done)done();};
  if(o.look.photoVar||!o.look.photoFile)return finish();
  const sc=document.createElement('script');sc.src=o.look.photoFile;sc.onload=finish;sc.onerror=()=>{o.photoState=2;if(done)done();};document.head.appendChild(sc);
}
function trickle(){const o=OBJECTS.find(x=>!x.photoState&&(x.look.photoFile||x.look.photoUrl));if(o)ensurePhoto(o,()=>setTimeout(trickle,400));}
OBJECTS.forEach(o=>{if(o.look.photoVar)ensurePhoto(o);});   // Earth: data URI is already loaded by index.html
setTimeout(trickle,1500);

/* ---------- real sky backdrop ----------
   Yale Bright Star Catalogue (9,096 stars, V <= ~6.5) from data/sky.js (built by tools/build-sky.cjs): J2000 positions, so the constellations
   are where they really are (the whole scene is ecliptic, so the same eqj2three turn as the planets). Colour from B-V -> temperature
   (Ballesteros) -> blackbody; size and brightness from the magnitude. Follows the camera so it stays at infinity. */
const SKY_R=5e7;
function skyData(){
  const out={mag:[],col:[],pos:[]}, v=new THREE.Vector3();
  const add=(ra,de,mag,bv)=>{
    eqj2three(Math.cos(de)*Math.cos(ra)*SKY_R,Math.cos(de)*Math.sin(ra)*SKY_R,Math.sin(de)*SKY_R,v); out.pos.push(v.x,v.y,v.z); out.mag.push(mag);
    out.col.push(...starRGB(4600*(1/(.92*bv+1.7)+1/(.92*bv+.62))));
  };
  if(window.SKY_DATA){
    const bin=atob(window.SKY_DATA);
    for(let i=0;i+5<bin.length;i+=6){const k=j=>bin.charCodeAt(i+j);
      add((k(0)|k(1)<<8)/65535*Math.PI*2,((k(2)|k(3)<<8)/65535-.5)*Math.PI,k(4)/20-2,k(5)===255?.6:k(5)/100-.5);}
  }else{   // catalogue missing: random sky
    const r=rng(5); for(let i=0;i<3500;i++)add(r()*Math.PI*2,Math.asin(r()*2-1),4.5+r()*2,.2+r()*1.2);
  }
  return out;
}
const sky=skyData(), sg=new THREE.BufferGeometry();
sg.setAttribute('position',new THREE.Float32BufferAttribute(sky.pos,3));
sg.setAttribute('aMag',new THREE.Float32BufferAttribute(sky.mag,1));
sg.setAttribute('aCol',new THREE.Float32BufferAttribute(sky.col,3));
const skyMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{uPx:{value:renderer.getPixelRatio()},uGlow:{value:0}},
  vertexShader:`#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aMag; attribute float aHi; attribute vec3 aCol; uniform float uPx; uniform float uGlow; varying vec3 vC; varying float vB; varying float vH;
void main(){
  vC=aCol; vB=clamp(1.25-(aMag+1.5)*.12,.4,1.);
  float h=aHi*uGlow; vH=h; vB=mix(vB,1.,min(h,1.));   // stars of the selected constellation: full brightness, larger
  gl_PointSize=(2.6+max(6.5-aMag,0.)*1.0)*(1.+.7*h)*uPx;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  #include <logdepthbuf_vertex>
}`,
  fragmentShader:`#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vC; varying float vB; varying float vH;
void main(){
  #include <logdepthbuf_fragment>
  float d=length(gl_PointCoord-.5)*2.;
  float a=(exp(-d*d*7.)*.95+exp(-d*3.2)*.22)*(1.-smoothstep(.8,1.,d))*vB;
  a*=1.+.9*vH;
  gl_FragColor=vec4(mix(vec3(1.),vC,.7)*a,a);
}`});
const stars=new THREE.Points(sg,skyMat);
stars.frustumCulled=false; scene.add(stars);
/* Constellations: stick figures (data/constellations.js, built by tools/build-constellations.cjs) tied to the sky stars above. Selecting one highlights its
   stars (aHi), draws the connecting lines and turns the camera in place (the stars are at infinity: no travel, only a change of viewing direction). */
const CONST=window.CONST_DATA||[], constById=Object.fromEntries(CONST.map(c=>[c.id,c]));
const skyHi=new Float32Array(sky.mag.length); sg.setAttribute('aHi',new THREE.BufferAttribute(skyHi,1));
const constGeo=new THREE.BufferGeometry(), constLines=new THREE.LineSegments(constGeo,new THREE.LineBasicMaterial({color:0x8fb8ff,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));
constGeo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(0),3)); constLines.frustumCulled=false; stars.add(constLines);

/* ---------- layouts ----------
   'true' = real orbit positions. 'line' / 'grid' = the *visible* objects side by side at true relative sizes (spacing is arbitrary),
   so hiding objects in the sidebar chooses what gets compared. relayout() recomputes each object's target (linePos);
   layPos eases toward it every frame, so toggling visibility or switching layout animates. */
/* "Systems": a planet plus its moons as one focus target (sidebar entries next to "Whole system"). The camera frames the planet and the
   moons currently visible in the explorer, so Saturn's moons join automatically once they exist in OBJECTS. */
const SYSTEMS=[{id:'earthmoon',name:'Earth & Moon',parent:'earth'},{id:'jupitersys',name:'Jupiter & Moons',parent:'jupiter'},{id:'saturnsys',name:'Saturn & Moons',parent:'saturn'},{id:'marssys',name:'Mars & Moons',parent:'mars'},{id:'uranussys',name:'Uranus & Moons',parent:'uranus'},{id:'neptunesys',name:'Neptune & Triton',parent:'neptune'},{id:'plutosys',name:'Pluto & Charon',parent:'pluto'}];
const sysById=Object.fromEntries(SYSTEMS.map(s=>[s.id,s]));
const sysMoons=s=>OBJECTS.filter(o=>o.parent===s.parent&&o.category==='moon'&&o.state.visible);
const effR=o=>o.look.rings?o.phys.r*KM*2.45:o.phys.r*KM;   // layout half-size (Saturn includes its rings)
const S={mode:'true',blend:0,ms:START_MS,speed:5,guides:false,term:false,focusId:'whole',focusPos:new THREE.Vector3(),tween:null,frame:'sun',frameQ:new THREE.Quaternion(),frameFrom:new THREE.Quaternion(),frameT:1,box:{cx:0,cy:0,w:1,h:1},orbits:true,labels:true,constId:null,starSel:-1,look:null,lbl:null};
function relayout(){
  const list=OBJECTS.filter(o=>o.state.visible); if(!list.length)return;
  const eff=effR, gap=o=>o.parent?40:120, ROWGAP=120;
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
const UI=Object.assign({panelHidden:false,folded:{},timeOpen:true},saved.ui);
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
  go.innerHTML='<span class="sw'+(e.sp?' sp':'')+'" style="'+(e.col?'background:'+e.col:'')+'"></span><span class="nm">'+e.name+(e.par?' <span class="par">'+e.par+'</span>':'')+'</span><span class="sb">'+e.sub+'</span>';
  go.addEventListener('click',()=>e.click?e.click():focusOn(e.id));row.appendChild(go);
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
function addSection(parent,id,label,cls,defFolded,fixed){   // collapsible group without the visibility toggles (the "Views" group and its subgroups)
  const sec=document.createElement('div');sec.className='cat '+cls;
  const h=document.createElement('div');h.className='cat-h '+cls+(fixed?' all':'');
  const fold=document.createElement('button');fold.className='fold';fold.innerHTML=ICON.fold+'<span class="nm">'+label+'</span><span class="sb"></span>';
  h.appendChild(fold);sec.appendChild(h);
  const body=document.createElement('div');body.className='cat-body '+cls;sec.appendChild(body);
  const setFold=f=>{sec.classList.toggle('folded',f);UI.folded[id]=f;};
  if(!fixed){setFold(UI.folded[id]===undefined?!!defFolded:UI.folded[id]);
    fold.addEventListener('click',()=>{setFold(!sec.classList.contains('folded'));persist();});}
  parent.appendChild(sec);return body;
}
{ const views=addSection(listEl,'views','Views','views',false,true);   // like 'All objects': always open
  addRow(views,{id:'whole',name:'Whole system',sub:'',sp:true});
  const ps=addSection(views,'views-planets','Planets and their moons','sub');
  SYSTEMS.forEach(s=>addRow(ps,{id:s.id,name:s.name,sub:'',sp:true}));
  if(CONST.length){const cs=addSection(views,'views-const','Constellations','sub const',true);
    CONST.forEach(c=>addRow(cs,{id:'const:'+c.id,name:c.n.en,sub:c.s.length+' stars',sp:true,click:()=>selectConst(c.id)}));}
}
{ const {g}=addHeader(listEl,'All objects','all'); bindGroup(g,OBJECTS); }
CATEGORIES.forEach(c=>{
  const objs=OBJECTS.filter(o=>(c.ids||[c.id]).includes(o.category)); if(!objs.length)return;
  const sec=document.createElement('div');sec.className='cat';
  const {g,fold}=addHeader(sec,c.label,'');
  const body=document.createElement('div');body.className='cat-body';sec.appendChild(body);
  objs.forEach(o=>addRow(body,{id:o.id,name:o.name,col:o.look.col,o,par:o.category==='moon'&&o.parent?byId[o.parent].name:'',sub:o.subtype?o.subtype.toLowerCase():'r '+nf(o.phys.r)+' km'}));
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
function markActive(){listEl.querySelectorAll('.row').forEach(c=>c.classList.toggle('on',c.dataset.id===S.focusId||c.dataset.id==='const:'+S.constId));
  OBJECTS.forEach(b=>b.el.classList.toggle('focus',b.id===S.focusId));}
// sidebar show / hide
const panelBtn=document.getElementById('panelToggle');
function applyPanel(){document.body.classList.toggle('nopanel',UI.panelHidden);panelBtn.title=UI.panelHidden?'Show sidebar':'Hide sidebar';}
panelBtn.addEventListener('click',()=>{UI.panelHidden=!UI.panelHidden;applyPanel();persist();});
applyPanel();
// sidebar width: drag the grip on its right edge (double-click resets); remembered across visits
const PW_DEFAULT=230, PW_MIN=200, panelGrip=document.getElementById('panelGrip');
function setPanelW(w){
  w=Math.round(Math.max(PW_MIN,Math.min(Math.min(560,innerWidth*.6),w)));
  document.documentElement.style.setProperty('--pw',w+'px'); UI.panelW=w;
}
if(UI.panelW)setPanelW(UI.panelW);
panelGrip.addEventListener('pointerdown',e=>{
  e.preventDefault(); panelGrip.setPointerCapture(e.pointerId); document.body.classList.add('resizing');
  const left=document.getElementById('panel').getBoundingClientRect().left;
  const move=ev=>setPanelW(ev.clientX-left);
  const done=()=>{document.body.classList.remove('resizing');panelGrip.removeEventListener('pointermove',move);panelGrip.removeEventListener('pointerup',done);panelGrip.removeEventListener('pointercancel',done);persist();};
  panelGrip.addEventListener('pointermove',move);panelGrip.addEventListener('pointerup',done);panelGrip.addEventListener('pointercancel',done);
});
panelGrip.addEventListener('dblclick',()=>{setPanelW(PW_DEFAULT);persist();});
window.addEventListener('resize',()=>{if(UI.panelW)setPanelW(UI.panelW);});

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
  }else if(sysById[id]){
    const s=sysById[id], p=byId[s.parent], ms=OBJECTS.filter(o=>o.parent===s.parent&&o.category==='moon');
    html='<h2>'+s.name.replace('&','&amp;')+'</h2><p>'+(ms.length
      ?p.name+' with '+(ms.length===1?'its moon':'its '+ms.length+' moons in the explorer')+' ('+ms.map(m=>m.name).join(', ')+'), orbiting between '+sig(Math.min(...ms.map(m=>m.motion.a))/p.phys.r)+' and '+sig(Math.max(...ms.map(m=>m.motion.a))/p.phys.r)+' '+p.name+'-radii away. '+(S.mode==='true'?'Orbits are shown at their true distances.':'In the side-by-side layouts the gaps are shortened.')
      :p.name+' on its own: none of its moons are in the explorer yet.')+'</p>';
  }else{
    const b=byId[id], ratio=b.phys.r/EARTH_R, par=b.parent&&byId[b.parent];
    const rows=b.category==='manmade'||b.phys.r<1?[['Approx. size','≈ '+nf(b.phys.r*2000)+' m'+(b.look.shape?' long':'')]]:[['Mean radius',nf(b.phys.r,1)+' km'],['Diameter',nf(b.phys.r*2,0)+' km'],['Width vs Earth',sig(ratio)+'×'],['Volume vs Earth',(ratio**3>=1000?nf(ratio**3,0):sig(ratio**3))+'×']];
    if(b.motion.open){   // hyperbolic orbit: no period or mean distance, it passes the Sun once
      const el=b.motion.el;
      rows.push(['Orbit','hyperbolic: passes the Sun once'],['Closest to the Sun',fmtKm(el.q*AU)+' ('+nf(el.q,3)+' AU)'],
        ['Closest approach',new Date((el.tp-2440587.5)*DAY_MS).toISOString().slice(0,10)],['Eccentricity',nf(el.e,3)]);
    }else if(b.motion.kind==='sky'){
      const m=b.motion, lum=Math.pow(m.rSun,2)*Math.pow(m.teff/5772,4);
      rows.push(['Distance from the Sun','≈ '+nf(m.ly,m.ly<100?1:0)+' light-years'],['Surface temperature',nf(m.teff)+' K'],['Mass',sig(m.mass)+' Suns'],['Radius',sig(m.rSun)+' Suns'],['Luminosity',(lum>=100?nf(lum,0):sig(lum))+' Suns'],['Spectral type',m.sp]);
    }else if(b.motion.kind!=='fixed'){
      const from=par?par.name:'Sun';
      rows.push([par?'Distance from '+from:'Mean distance from Sun',par?fmtKm(b.motion.a):fmtKm(b.motion.a)+' ('+nf(b.motion.a/AU,2)+' AU)']);
      rows.push(['Light from '+from,fmtTime(b.motion.a/C_KMS)]);
      rows.push(['Orbital period',fmtPeriod(b.motion.P)+(par?' (around '+par.name+')':'')]);
    }
    html='<h2>'+b.name+'<span>'+typeLabel(b)+'</span></h2><p>'+b.note+'</p><dl>'+rows.map(r=>'<dt>'+r[0]+'</dt><dd>'+r[1]+'</dd>').join('')+'</dl>';
    // link to the object's encyclopedia page (generated by Astro; window.SSE is injected by the page, see src/components/Explorer.astro)
    if(SSE.pages.indexOf(id)>=0)html+='<a class="more" href="'+SSE.prefix+'/'+id+'/">'+SSE.t.readMore+' →</a>';
  }
  if(byId[id]&&byId[id].features.seasons)html+='<div class="k2">Seasons</div><div id="live"></div>'
    +'<div class="cams"><button data-cam="sun">View from the Sun</button><button data-cam="side">Side-on to the Sun</button><button data-cam="fixed" class="wide" title="Camera fixed in space: the axis keeps the same angle all year, the Sun swings around it">Fixed view (axis tilt constant)</button></div>'
    +'<p class="leg">The axis points at the same spot in space all year. Seasons come from the changing <em>angle between the axis and the sunlight</em> (light-yellow arrow = direction to the Sun). In the <b>Sun-locked</b> frame (the Sun stays on the right) the axis visibly sways over the year; <b>Fixed view</b> holds the camera still in space instead. Scrub the date to see both.</p>'
    +'<p class="leg"><i style="background:#ff5a5a"></i>north end of spin axis &nbsp;<i style="background:#ffd24a"></i>equator &nbsp;<i style="background:#5fd4e8"></i>tropics &nbsp;<i style="background:#b9c4e8"></i>polar circles &nbsp;<i style="background:#ffa860"></i>prime meridian &nbsp;<i style="background:#a0a8c0"></i>orbit-plane normal (dashed) &nbsp;<i style="background:#ffe6b0"></i>day/night border (dashed) &nbsp;<i style="background:#ff9a4a"></i>twilight belt (Sun 0&ndash;18&deg; below horizon)</p>';
  else if(id!=='whole'&&!sysById[id]&&id!=='sun'&&!isSkyStar(id))html+='<div class="k2">Right now</div><div id="live"></div>';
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
  const id=S.focusId; if(id==='whole'||sysById[id]||id==='sun'||isSkyStar(id))return '';
  const b=byId[id], row=(k,v)=>'<dt>'+k+'</dt><dd>'+v+'</dd>';
  let rows='';
  if(b.parent){const d=tmpB.copy(b.orbitPos).sub(byId[b.parent].orbitPos).length()/KM;
    if(b.category==='manmade'){rows+=row('Altitude',nf(d-byId[b.parent].phys.r,0)+' km');
      rows+=row('TLE epoch',new Date(b.motion.epochMs).toISOString().slice(0,10));
      if(b.stale)rows+=row('Position','not shown: TLE too old for this date');}
    else rows+=row('Distance from Earth',nf(d,0)+' km');}
  else{const d=b.orbitPos.length()/KM;rows+=row('Distance from Sun',nf(d/AU,b.motion.open?1:4)+' AU');rows+=row('',fmtKm(d));
    if(b.stale&&b.motion.maxAU)rows+=row('Position','not shown: more than '+b.motion.maxAU+' AU from the Sun on this date');}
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
// play / pause toggle (next to "Now"): pausing remembers the last running speed so play resumes it
const btnPlay=document.getElementById('btnPlay'); let lastSpeed=5, playShown=null;
const ICON_PAUSE='<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" fill="currentColor"/></svg>';
const ICON_PLAY='<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 2.5l9.5 5.5L4 13.5z" fill="currentColor"/></svg>';
function syncPlay(){   // also follows pauses made elsewhere (date picker, slider, season buttons, speed select)
  if(S.speed!==0)lastSpeed=S.speed;
  const run=S.speed!==0; if(run===playShown)return; playShown=run;
  const label=run?SSE.t.pause:SSE.t.play;
  btnPlay.innerHTML=run?ICON_PAUSE:ICON_PLAY; btnPlay.title=label; btnPlay.setAttribute('aria-label',label);
}
btnPlay.addEventListener('click',()=>{
  if(S.speed!==0)pause(); else{S.speed=lastSpeed;speedSel.value=String(lastSpeed);}
  syncPlay();
});
// time box: compact (date, play/pause, speed) or expanded (slider, season jumps, date picker, Now); remembered across visits
const dateboxEl=document.getElementById('datebox'), btnTime=document.getElementById('btnTime');
function applyTimeBox(){
  dateboxEl.classList.toggle('compact',!UI.timeOpen); btnTime.setAttribute('aria-expanded',String(UI.timeOpen));
  btnTime.title=UI.timeOpen?SSE.t.timeCollapse:SSE.t.timeExpand;
}
btnTime.addEventListener('click',()=>{UI.timeOpen=!UI.timeOpen;applyTimeBox();persist();});
applyTimeBox();
function syncDateUI(){
  syncPlay();
  const iso=new Date(S.ms).toISOString(), txt=iso.slice(0,16).replace('T',' ')+' UTC';
  if(txt===lastDateTxt)return; lastDateTxt=txt; dateTxt.innerHTML=iso.slice(0,10)+'<br>'+iso.slice(11,16)+' UTC';   // line break right after the day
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
  const s=sysById[id];
  if(s){   // planet + visible moons: true mode ~2.6x the farthest orbit; layouts ~2.7x the row of planet..last moon
    const p=byId[s.parent], ms=sysMoons(s), own=p.phys.r*KM*p.look.view;
    if(S.mode==='true')return ms.length?Math.max(own,2.6*KM*Math.max(...ms.map(m=>m.motion.a))):own;
    const last=ms[ms.length-1];
    return 2.7*(last?p.linePos.distanceTo(last.linePos)+effR(p)+effR(last):2*effR(p));
  }
  const b=byId[id];return b.phys.r*KM*b.look.view;
}
function target(id,e,out){
  if(id==='whole')return out.set(S.box.cx*e,S.box.cy*e,0);
  const s=sysById[id];
  if(s){const p=byId[s.parent], ms=sysMoons(s), last=ms[ms.length-1]; out.copy(p.pos); return last?out.addScaledVector(tmpB.subVectors(last.pos,p.pos),.5*e):out;}
  return out.copy(byId[id].pos);
}
function applyLimits(){
  const id=S.focusId;
  if(id==='whole'){controls.minDistance=S.mode==='true'?1000:100;}
  else if(sysById[id]){controls.minDistance=byId[sysById[id].parent].phys.r*KM*3;}
  else controls.minDistance=byId[id].phys.r*KM*(byId[id].category==='star'?1.02:1.25);
  controls.maxDistance=3e7;
}
/* ---------- view frame ----------
   All data is in the ecliptic frame. The frame is only how the camera sees it: root (and the stars) are rotated by frameQ.
   sun: ecliptic stays horizontal, the focus object's Sun direction is held at screen +X (the axis visibly sways over a year).
   inertial: ecliptic axes fixed. body: the focus object's spin axis vertical, Sun held at +X. Lineup mode and Sun/whole use none. */
const _q1=new THREE.Quaternion(), _q2=new THREE.Quaternion(), _qI=new THREE.Quaternion(), _fv=new THREE.Vector3(), _X=new THREE.Vector3(1,0,0);
function frameRef(id){const o=sysById[id]?byId[sysById[id].parent]:byId[id];return o&&o.category!=='star'?o:null;}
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
/* ---------- constellations: selection, camera turn, info ---------- */
const _cd=new THREE.Vector3();
function constDir(c,out){const a=c.c[0]*Math.PI/180,d=c.c[1]*Math.PI/180;return eqj2three(Math.cos(d)*Math.cos(a),Math.cos(d)*Math.sin(a),Math.sin(d),out).normalize();}
function skyDir(i,out){return out.set(sky.pos[i*3],sky.pos[i*3+1],sky.pos[i*3+2]).normalize();}
function lookToward(dir){   // turn the camera in place so that sky direction `dir` (scene frame) lies behind the focus; distance and focus are unchanged
  const to=_cd.copy(dir).applyQuaternion(S.frameQ).negate(); if(Math.abs(to.y)>.985){to.y=Math.sign(to.y)*.985;to.normalize();}
  S.look={t0:performance.now(),dur:1800,from:camera.position.clone().normalize(),to:to.clone()}; hideHint();
}
function setConst(id){
  S.constId=id; S.starSel=-1; skyHi.fill(0); S.lbl=null;
  const c=id&&constById[id];
  if(c){c.s.forEach(t=>{skyHi[t[0]]=1;});
    const p=new Float32Array(c.l.length*6); c.l.forEach((l,k)=>{for(let e=0;e<2;e++){const si=c.s[l[e]][0];p[k*6+e*3]=sky.pos[si*3];p[k*6+e*3+1]=sky.pos[si*3+1];p[k*6+e*3+2]=sky.pos[si*3+2];}});
    constGeo.setAttribute('position',new THREE.BufferAttribute(p,3)); constGeo.computeBoundingSphere();
    S.lbl={dir:constDir(c,new THREE.Vector3()),text:c.n.en};}
  else constGeo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(0),3));
  sg.attributes.aHi.needsUpdate=true; skyMat.uniforms.uGlow.value=0; markActive();
}
function selectConst(id){
  if(S.constId===id){setConst(null);renderInfo(S.focusId);return;}
  setConst(id); const c=constById[id]; lookToward(constDir(c,new THREE.Vector3())); renderConstInfo(c);
}
const starObj=name=>OBJECTS.find(o=>o.motion.kind==='sky'&&o.motion.skyName===name);
function selectSkyStar(c,si){   // a star of the selected constellation: highlight it more and turn towards it
  if(S.starSel>=0)skyHi[S.starSel]=1; S.starSel=si; skyHi[si]=2; sg.attributes.aHi.needsUpdate=true;
  const t=c.s.find(x=>x[0]===si); S.lbl={dir:skyDir(si,new THREE.Vector3()),text:t[1]||('mag '+t[2]+' star')}; lookToward(S.lbl.dir);
  const so=starObj(t[1]); if(so)setTimeout(()=>{if(S.constId===c.id&&S.starSel===si)focusOn(so.id,true);},1500);   // after the turn: cut to its close-up
  infoEl.querySelectorAll('.starlist button').forEach(b=>b.classList.toggle('on',+b.dataset.s===si));
}
function renderConstInfo(c){
  const list=c.s.map(t=>({si:t[0],name:t[1]||'Unnamed star',mag:t[2]})).sort((a,b)=>a.mag-b.mag);
  let html='<h2>'+c.n.en+'<span>Constellation</span></h2><p>A pattern of '+c.s.length+' stars as seen from the Sun. The stars lie at very different distances, so the figure only exists from our viewpoint. Select a star to turn towards it; stars marked ◉ then open as a close-up.</p>'
    +'<dl><dt>Brightest</dt><dd>'+list[0].name+'</dd><dt>Stars in figure</dt><dd>'+c.s.length+'</dd><dt>Latin name</dt><dd>'+c.n.la+'</dd></dl>'
    +'<div class="k2">Stars</div><div class="starlist">'+list.map(x=>'<button data-s="'+x.si+'"><span>'+x.name+(starObj(x.name)?' <b title="Close-up available">◉</b>':'')+'</span><i>'+x.mag.toFixed(1)+'</i></button>').join('')+'</div>';
  html+='<div id="view"><div class="k">Current view</div><div id="v1"></div><div id="v3"></div><div id="v2"></div></div>';
  infoEl.innerHTML=html; viewEl={v1:infoEl.querySelector('#v1'),v2:infoEl.querySelector('#v2'),v3:infoEl.querySelector('#v3'),live:null}; lastLive='';
  infoEl.querySelectorAll('.starlist button').forEach(b=>b.addEventListener('click',()=>selectSkyStar(c,+b.dataset.s)));
}
const fadeEl=document.createElement('div'); fadeEl.className='cutfade'; document.body.appendChild(fadeEl);
const isSkyStar=id=>{const o=byId[id];return !!o&&o.motion.kind==='sky';};
function focusOn(id,keepConst){
  // between the solar system and a star (or between two stars) the camera does not travel: the view fades out and back in at the new place
  if(S.mode==='true'&&(isSkyStar(id)!==isSkyStar(S.focusId)||(isSkyStar(id)&&id!==S.focusId))){
    if(S.cutting)return; S.cutting=true; fadeEl.style.opacity=1; hideHint();
    setTimeout(()=>{S.cutting=false;doFocus(id,true,keepConst);fadeEl.style.opacity=0;},380); return;
  }
  doFocus(id,false,keepConst);
}
function doFocus(id,cut,keepConst){
  if(!keepConst&&S.constId)setConst(null);   // picking anything else puts the sky back to normal  {const ph=sysById[id]?byId[sysById[id].parent]:byId[id]; if(ph)ensurePhoto(ph);}
  if(byId[id]&&!byId[id].state.visible&&!(isSkyStar(id)&&S.mode==='true')){byId[id].state.visible=true;syncList();}
  S.focusId=id; frameRestart(); markActive(); renderInfo(id);
  if(cut){   // jump: no tween; a star is seen from the Sun's side (its sky direction ahead of the camera), anything else from the default angle
    S.tween=null; frameTarget(_q2); S.frameQ.copy(_q2); S.frameT=1;
    if(isSkyStar(id))camera.position.copy(byId[id].motion.dir||skyStarPos(byId[id].motion,tmpA)).normalize().negate().setLength(defaultDist(id));
    else camera.position.set(.25,.5,1).setLength(defaultDist(id));
    applyLimits(); hideHint(); return;
  }
  S.tween={t0:performance.now(),dur:2400,p0:S.focusPos.clone(),l0:Math.log(camera.position.length()),l1:Math.log(defaultDist(id))};
  controls.minDistance=0.001; controls.maxDistance=1e8;
  hideHint();
}
function setMode(m){
  const apply=()=>{S.mode=m; relayout(); document.querySelectorAll('#modes button').forEach(x=>x.classList.toggle('on',x.dataset.m===m));};
  if(isSkyStar(S.focusId)&&m!=='true'){   // leaving a star close-up for the side-by-side views: cut (the star's far-away position is not part of the layout)
    if(S.cutting)return; S.cutting=true; fadeEl.style.opacity=1;
    setTimeout(()=>{S.cutting=false;apply();S.focusId='whole';doFocus('whole',true,true);fadeEl.style.opacity=0;},380); return;
  }
  apply(); focusOn(S.focusId,true);
}
document.querySelectorAll('#modes button').forEach(x=>x.addEventListener('click',()=>setMode(x.dataset.m)));
const frameSel=document.getElementById('frameSel');
frameSel.addEventListener('change',()=>setFrame(frameSel.value));
document.getElementById('speed').addEventListener('change',e=>S.speed=+e.target.value);
// a browser can restore stale form values (reload / Back): force every control to the state the app really starts in
speedSel.value=String(S.speed); frameSel.value=S.frame;
[['chkAxis','guides'],['chkTerm','term'],['chkOrb','orbits'],['chkLbl','labels']].forEach(([id,k])=>{document.getElementById(id).checked=!!S[k];});
document.getElementById('chkAxis').addEventListener('change',e=>S.guides=e.target.checked);
document.getElementById('chkTerm').addEventListener('change',e=>S.term=e.target.checked);
document.getElementById('chkOrb').addEventListener('change',e=>S.orbits=e.target.checked);
document.getElementById('chkLbl').addEventListener('change',e=>S.labels=e.target.checked);
window.addEventListener('keydown',e=>{if(e.key==='Escape'||e.key==='Home'){setConst(null);focusOn('whole');}});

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

// star surfaces and corona animate on the real clock (independent of the simulated date / time speed);
// halo = the disc's 6 radii wide, but never smaller than STAR_GLOW_PX on screen; spikes fade out once the disc is resolved
function updateStars(now){
  STAR_MATS.forEach(m=>{m.uniforms.uTime.value=now*.001;});
  const wpp=2*fovTan()/window.innerHeight;   // world units per pixel, per unit of distance
  OBJECTS.forEach(b=>{
    if(!b.halo||!b.group.visible)return;
    const R=b.phys.r*KM, d=tmpA.copy(b.pos).applyQuaternion(root.quaternion).add(root.position).distanceTo(camera.position), px=Math.max(d,R*.05)*wpp;
    const half=Math.max(R*3,px*STAR_GLOW_PX*.5), u=b.halo.material.uniforms;
    u.uHalf.value=half; u.uDisc.value=R/half; u.uRes.value=Math.max(0,Math.min(1,(R/px-6)/20)); u.uTime.value=now*.001;
    b.spikes.scale.setScalar(px*STAR_GLOW_PX*3); b.spikes.material.opacity=Math.max(0,1-R/px/12);
  });
}
function frame(now){
  const dt=Math.min(.1,(now-last)/1000);last=now;
  S.ms=Math.min(MAX_MS,Math.max(MIN_MS,S.ms+dt*S.speed*DAY_MS));
  const date=new Date(S.ms);
  const bt=S.mode!=='true'?1:0; S.blend+=(bt-S.blend)*Math.min(1,dt*3); if(Math.abs(bt-S.blend)<5e-4)S.blend=bt;
  const e=S.blend*S.blend*(3-2*S.blend);

  const fo=byId[S.focusId], starMode=S.mode==='true'&&!!fo&&fo.motion.kind==='sky';   // close-up of a star: everything else is out of the picture
  OBJECTS.forEach(b=>{
    if(b.motion.kind!=='fixed'){
      relPos(b,date,b.orbitPos);
      if(b.parent)b.orbitPos.add(byId[b.parent].orbitPos);
    }
    b.layPos.lerp(b.linePos,Math.min(1,dt*5));
    b.pos.lerpVectors(b.orbitPos,b.layPos,e);
    b.group.position.copy(b.pos);
    b.stale=(b.motion.kind==='tle'&&Math.abs(S.ms-b.motion.epochMs)>45*DAY_MS)   // TLEs are only good for a few weeks
      ||(b.motion.maxAU>0&&b.orbitPos.length()/(AU*KM)>b.motion.maxAU)             // hyperbolic visitors are only drawn near the Sun
      ||(b.motion.kind==='sky'?S.mode==='true'&&S.focusId!==b.id:starMode);        // true scale: sky stars only while focused, and in a star close-up nothing else; in line/grid they are ordinary objects
    b.group.visible=(b.motion.kind==='sky'&&S.mode==='true'?true:b.state.visible)&&!b.stale;   // a focused star is shown whatever its eye toggle says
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
    const k=Math.max(0,Math.min(1,(now-S.tween.t0)/S.tween.dur)), ee=easeIO(k);   // k >= 0: the rAF timestamp can precede the performance.now() taken in focusOn
    S.focusPos.lerpVectors(S.tween.p0,tgt,ee);
    if(!S.tween.keepDist)camera.position.setLength(Math.exp(S.tween.l0+(S.tween.l1-S.tween.l0)*ee));   // keepDist: the user is zooming, leave the distance alone
    if(k>=1){S.tween=null;applyLimits();}
  }else S.focusPos.copy(tgt);
  if(S.look){   // constellation turn: rotate the camera about the focus, keeping its distance
    const k=Math.max(0,Math.min(1,(now-S.look.t0)/S.look.dur)), len=camera.position.length();
    _q1.setFromUnitVectors(S.look.from,S.look.to); _q2.identity().slerp(_q1,easeIO(k));
    camera.position.copy(S.look.from).applyQuaternion(_q2).multiplyScalar(len); if(k>=1)S.look=null;
  }
  updateFrame(dt,e);
  root.quaternion.copy(S.frameQ); stars.quaternion.copy(S.frameQ);
  root.position.copy(S.focusPos).applyQuaternion(S.frameQ).negate();
  sunLight.position.copy(byId.sun.pos);

  controls.update();
  stars.position.copy(camera.position);
  updateStars(now);
  {const gl=skyMat.uniforms.uGlow, tg=S.constId?1:0; gl.value+=(tg-gl.value)*Math.min(1,dt*3); constLines.material.opacity=.5*gl.value; constLines.visible=gl.value>.01;
   if(S.lbl&&gl.value>.05){prj.copy(S.lbl.dir).applyQuaternion(S.frameQ).multiplyScalar(1e6).add(camera.position).project(camera);
     if(prj.z<1&&Math.abs(prj.x)<1.2&&Math.abs(prj.y)<1.2){skyLbl.style.display="block";skyLbl.style.opacity=Math.min(1,gl.value);skyLbl.style.left=((prj.x*.5+.5)*innerWidth)+"px";skyLbl.style.top=((-prj.y*.5+.5)*innerHeight-18)+"px";if(skyLbl.textContent!==S.lbl.text)skyLbl.textContent=S.lbl.text;}else skyLbl.style.display="none";}
   else skyLbl.style.display="none";}

  // orbit lines
  const cdist=camera.position.length(), op=.5*(1-e)*(S.orbits?1:0);
  OBJECTS.forEach(b=>{
    if(!b.orbit)return;
    if(b.parent)b.orbit.position.copy(byId[b.parent].pos);
    b.orbit.material.opacity=op;
    b.orbit.visible=!starMode&&(b.group.visible||(b.motion.open&&b.state.visible))&&b.state.trail&&op>.01&&(b.parent||cdist>b.motion.a*KM*2e-5);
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

const skyLbl=document.createElement('div');skyLbl.className='skylbl';document.body.appendChild(skyLbl);
/* ---------- start ---------- */
camera.position.set(.25,.5,1).setLength(1.1e7);
applyLimits(); syncList(); markActive(); renderInfo('whole');
requestAnimationFrame(frame);
// deep link from the object pages: /#focus=<id>
{const m=/^#focus=([\w-]+)$/.exec(location.hash); if(m&&(byId[m[1]]||sysById[m[1]]))focusOn(m[1]);}
// /#mode=line|grid starts in a side-by-side view
{const m=/^#mode=(line|grid)$/.exec(location.hash); if(m)setMode(m[1]);}
// /#const=<id> selects a constellation (e.g. Ori)
{const m=/^#const=(\w+)$/.exec(location.hash); if(m&&constById[m[1]])selectConst(m[1]);}
})();
