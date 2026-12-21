// Audit an on-disk R2 export. A geometry pass is not a datasheet or Studio pass.
import {readFileSync, readdirSync} from 'node:fs';
import {relative, resolve} from 'node:path';
import {readLegacyRectangle} from './legacy-kicad.mjs';
const root=resolve(process.argv[2]??'.');
function* walk(dir) {
 for(const f of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
   const path=resolve(dir,f.name);
   if(f.isDirectory())yield* walk(path);
   else if(f.isFile()&&f.name.endsWith('.lib'))yield path;
 }
}
const entries=[...walk(root)].map(path=>{
 const key=relative(root,path);
 const source=readFileSync(path,'utf8');
 const name=source.match(/^DEF ([^\s]+)/m)?.[1];
 const selfMap=Object.fromEntries([...source.matchAll(/^X ([^\s]+) ([^\s]+)/gm)].map(([,label,id])=>[id,label]));
 try{return {key,geometry:'candidate',pins:Object.keys(readLegacyRectangle(source,name,selfMap).pins).length};}
 catch(err){return {key,geometry:'rejected',reason:err.message};}
});
const totals=entries.reduce((out,e)=>(out[e.reason??'candidate']=(out[e.reason??'candidate']??0)+1,out),{});
process.stdout.write(JSON.stringify({sampleSize:entries.length,totals,entries},null,2)+'\n');
