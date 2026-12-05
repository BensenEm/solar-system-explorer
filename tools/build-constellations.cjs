// Builds public/data/constellations.js: the 88 constellation stick figures, tied to the stars of the sky backdrop (public/data/sky.js).
// Source: d3-celestial (https://github.com/ofrohn/d3-celestial, BSD-3-Clause, by Olaf Frohn): data/constellations.json (names),
// data/constellations.lines.json (stick figures as RA/Dec vertices), data/stars.6.json (Hipparcos positions) and data/starnames.json (names).
// Usage: node tools/build-constellations.cjs <dir with the four d3-celestial json files> [out=public/data/constellations.js]
// Every line vertex is matched to the nearest sky star (< 0.15 deg), so a constellation is a list of sky-star indices plus index pairs.
// Output: window.CONST_DATA = [{id, n:{en,de,es,fr}, c:[ra,dec] (deg, mean direction of the figure), s:[[skyIndex, name, mag]], l:[[i,j] into s]}].
const fs=require('fs'), path=require('path');
const dir=process.argv[2], out=process.argv[3]||path.join(__dirname,'..','public','data','constellations.js');
if(!dir){console.error('usage: node tools/build-constellations.cjs <dir> [out]');process.exit(1);}
const rd=f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));
const names=rd('constellations.json').features, lines=rd('constellations.lines.json').features, hip=rd('stars.6.json').features, hn=rd('starnames.json');
// sky stars (same decoding as js/main.js)
const skySrc=fs.readFileSync(path.join(__dirname,'..','public','data','sky.js'),'utf8'), bin=Buffer.from(skySrc.match(/SKY_DATA="([^"]+)"/)[1],'base64');
const sky=[]; for(let i=0;i+5<bin.length;i+=6)sky.push({ra:bin.readUInt16LE(i)/65535*360,dec:(bin.readUInt16LE(i+2)/65535-.5)*180,mag:bin[i+4]/20-2});
const vec=(ra,dec)=>{const a=ra*Math.PI/180,d=dec*Math.PI/180;return [Math.cos(d)*Math.cos(a),Math.cos(d)*Math.sin(a),Math.sin(d)];};
sky.forEach(s=>{s.v=vec(s.ra,s.dec);});
const nearest=(ra,dec,list,maxDeg)=>{const v=vec(ra,dec);let b=-1,bd=1e9;list.forEach((s,i)=>{const sv=s.v,d=Math.acos(Math.min(1,v[0]*sv[0]+v[1]*sv[1]+v[2]*sv[2]))*180/Math.PI;if(d<bd){bd=d;b=i;}});return bd<=maxDeg?b:-1;};
// Hipparcos stars -> names (index by position match to the sky stars)
const hipList=hip.map(f=>({v:vec((f.geometry.coordinates[0]+360)%360,f.geometry.coordinates[1]),id:f.id,mag:+f.properties.mag}));
const gen={}; names.forEach(f=>{gen[f.id]=f.properties.gen;});
const GREEK={'α':'α','β':'β'}; // Bayer letters are already Unicode in the source
function starName(skyI,con){
  const s=sky[skyI]; if(s.hipI===undefined){const h=nearest(s.ra,s.dec,hipList,.05);s.hipI=h;}
  const h=s.hipI>=0?hipList[s.hipI]:null, n=h&&hn[h.id];
  if(n){ if(n.name)return n.name; if(n.bayer)return n.bayer+' '+(gen[n.c]||n.c); if(n.flam)return n.flam+' '+(gen[n.c]||n.c); }
  return null;
}
const res=[]; let dropped=0,total=0;
for(const f of lines){
  const id=f.id, nm=names.find(x=>x.id===id); if(!nm)continue;
  const idx=new Map(), stars=[], segs=[];
  const get=(lon,lat)=>{total++;const si=nearest((lon+360)%360,lat,sky,.15); if(si<0){dropped++;return -1;}
    if(!idx.has(si)){idx.set(si,stars.length);stars.push(si);} return idx.get(si);};
  for(const line of f.geometry.coordinates){let prev=-1;for(const [lon,lat] of line){const k=get(lon,lat);if(prev>=0&&k>=0&&k!==prev)segs.push([prev,k]);prev=k;}}
  if(!stars.length)continue;
  const m=[0,0,0]; stars.forEach(i=>{sky[i].v.forEach((x,j)=>m[j]+=x);}); const L=Math.hypot(...m);
  const c=[(Math.atan2(m[1],m[0])*180/Math.PI+360)%360,Math.asin(m[2]/L)*180/Math.PI];
  const p=nm.properties;
  res.push({id,n:{en:p.en,de:p.de,es:p.es,fr:p.fr,la:p.name},c:c.map(x=>+x.toFixed(2)),
    s:stars.map(i=>[i,starName(i,id),+sky[i].mag.toFixed(2)]),l:segs});
}
res.sort((a,b)=>a.n.en.localeCompare(b.n.en));
fs.writeFileSync(out,'/* Constellation stick figures (d3-celestial, BSD-3-Clause) tied to the sky stars; built by tools/build-constellations.cjs */\nwindow.CONST_DATA='+JSON.stringify(res)+';\n');
console.log(res.length+' constellations, '+(total-dropped)+'/'+total+' vertices matched, '+fs.statSync(out).size+' bytes');
