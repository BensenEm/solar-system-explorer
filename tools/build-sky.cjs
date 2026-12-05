// Builds public/data/sky.js (the real-sky backdrop) from the Yale Bright Star Catalogue, 5th ed. (bsc5.dat.gz,
// http://tdc-www.harvard.edu/catalogs/bsc5.dat.gz). Usage: node tools/build-sky.cjs <path to bsc5.dat.gz> [out=public/data/sky.js]
// Per star 6 bytes: RA u16 (0..360 deg), Dec u16 (-90..90 deg), V magnitude u8 ((V+2)*20), B-V u8 ((B-V+0.5)*100, 255 = unknown).
// The file sets window.SKY_DATA = base64 string; js/main.js decodes it.
const fs=require('fs'), zlib=require('zlib'), path=require('path');
const src=process.argv[2], out=process.argv[3]||path.join(__dirname,'..','public','data','sky.js');
if(!src){console.error('usage: node tools/build-sky.cjs <bsc5.dat.gz> [out]');process.exit(1);}
const lines=zlib.gunzipSync(fs.readFileSync(src)).toString('latin1').split('\n');
const rows=[];
for(const l of lines){
  if(l.length<110||!l.substr(75,2).trim())continue;                    // no J2000 position (novae, non-stellar entries)
  const vm=parseFloat(l.substr(102,5)); if(isNaN(vm))continue;
  const ra=(+l.substr(75,2)+ +l.substr(77,2)/60+ +l.substr(79,4)/3600)*15;
  const dec=(l[83]==='-'?-1:1)*(+l.substr(84,2)+ +l.substr(86,2)/60+ +l.substr(88,2)/3600);
  const bv=parseFloat(l.substr(109,5));
  rows.push({ra,dec,vm,bv});
}
const buf=Buffer.alloc(rows.length*6);
rows.forEach((r,i)=>{
  buf.writeUInt16LE(Math.round(r.ra/360*65535)&65535,i*6);
  buf.writeUInt16LE(Math.round((r.dec+90)/180*65535),i*6+2);
  buf.writeUInt8(Math.max(0,Math.min(254,Math.round((r.vm+2)*20))),i*6+4);
  buf.writeUInt8(isNaN(r.bv)?255:Math.max(0,Math.min(254,Math.round((r.bv+.5)*100))),i*6+5);
});
fs.writeFileSync(out,'/* Yale Bright Star Catalogue (V<=~6.5, '+rows.length+' stars) packed by tools/build-sky.cjs */\nwindow.SKY_DATA="'+buf.toString('base64')+'";\n');
console.log(rows.length+' stars, '+fs.statSync(out).size+' bytes -> '+out);
