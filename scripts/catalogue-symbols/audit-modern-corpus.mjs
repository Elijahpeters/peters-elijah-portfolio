// Compare inventory names against a local installation of KiCad. This does
// not certify source-equivalence with R2 or that any part can be wired.
import { modernDefinitions,modernArt } from '../../worker/ohmspire-symbol-art.js';
import { symbolFolders } from '../../worker/ohmspire-symbol-index.js';
import { existsSync,readFileSync } from 'node:fs';
import { join } from 'node:path';

const home=process.argv[2]??'/usr/share/kicad/symbols';
const out={inventory:0,found:0,drawn:0,withPins:0,libraryErrors:{},symbolErrors:{},examples:{}};
for(const [folder,files] of Object.entries(symbolFolders)){
 if(!folder.startsWith('symbols/kicad/'))continue;
 out.inventory+=files.length;
 const lib=folder.split('/').at(-1),path=join(home,lib+'.kicad_sym');
 if(!existsSync(path))continue;
 let definitions;
 try{definitions=modernDefinitions(readFileSync(path,'utf8'),30_000_000);}
 catch(e){out.libraryErrors[lib]=e.message;continue;}
 const map=new Map(definitions.map(d=>[d[1],d]));
 for(const file of files){
  const name=file.replace(/\.kicad_sym$/,'');
  if(!map.has(name))continue;
  out.found++;
  try{
   // The real service reads individual R2 files and loads parents on demand.
   const r=await modernArt([map.get(name)],name,n=>map.get(n));
   if(r.drawings.some(x=>x.pins.length))out.withPins++;
   out.drawn++;
  }catch(e){
   out.symbolErrors[e.message]=(out.symbolErrors[e.message]??0)+1;
   out.examples[e.message]=folder+'/'+file;
  }
 }
}
console.log(JSON.stringify(out,null,2));
