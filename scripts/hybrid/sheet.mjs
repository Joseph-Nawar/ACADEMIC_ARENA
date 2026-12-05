import sharp from "sharp"; import fs from "fs";
const m=eval("(()=>{const globalThis={};"+fs.readFileSync("assets/avatar-v2/hybrid-manifest.js","utf8")+";return globalThis.AcademicArenaHybridManifest})()");
const only=process.argv.slice(3);const out=process.argv[2];
const items=[];for(const [c,d] of Object.entries(m.characters)){if(only.length&&!only.includes(c))continue;for(const l of d.looks){if(l.thumb)items.push([c,l.id,l.thumb])}}
const W=160,H=240,cols=10,rows=Math.ceil(items.length/cols);
const comp=[];
for(let i=0;i<items.length;i++){const b=await sharp("assets/"+items[i][2].replace(/^\.?\/?(assets\/)?/,"")).resize(W,H,{fit:"contain",background:"#eee"}).flatten({background:"#e8ecf2"}).png().toBuffer();comp.push({input:b,left:(i%cols)*W,top:Math.floor(i/cols)*H})}
await sharp({create:{width:cols*W,height:rows*H,channels:3,background:"#fff"}}).composite(comp).png().toFile(out);console.log(items.length,items[0][2]);
