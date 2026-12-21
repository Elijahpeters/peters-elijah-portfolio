import { symbolFolders } from './ohmspire-symbol-index.js';
import { modernDefinitions, modernArt, legacyArt, libreArt, horizonArt } from './ohmspire-symbol-art.js';

const sketch = new Map();
const idStart = /^[\p{L}\p{N}_.+/#:@()$%*~&,' -]{2,100}$/u;
const MAX_OBJECT = 1048576;
const json=(payload,status=200)=>Response.json(payload,{status,headers:{
 'cache-control':'private, no-store','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow',
}});
const folders=Object.entries(symbolFolders);
const searchable=folders.flatMap(([folder, files])=>files.map(file=>{
 const key=folder+'/'+file, cat=folder.split('/');
 const name=cat[1]==='librepcb'?cat[2]:file.replace(/\.(?:kicad_sym|lib|json)$/,'');
 return {cat:cat[1],family:cat[1]==='librepcb'?'':cat[2]??'',key,name,fold:name.toLowerCase()};
}));
const byKey=new Set(searchable.map(s=>s.key));
const sourceLinks={
 kicad:'https://gitlab.com/kicad/libraries/kicad-symbols',
 sparkfun:'https://github.com/sparkfun/SparkFun-KiCad-Libraries',
 digikey:'https://github.com/DigiKey/digikey-kicad-library',
 librepcb:'https://librepcb.org/libraries/',
 horizon:'https://github.com/horizon-eda/horizon-pool'
};
export const symbolRoute='/ohmspire/api/symbols';
export async function symbolCatalogue(request,env){
 if(request.method!=='GET')return json({error:'Use GET.'},405);
 if(!env.LIB)return json({error:'The symbol library isn’t connected.'},503);
 const url=new URL(request.url),key=url.searchParams.get('key'),q=(url.searchParams.get('q')??'').trim();
 try{
  if(env.OHMSPIRE_LIMIT&&!(await env.OHMSPIRE_LIMIT.limit({key:'symbol-catalogue'})).success)return json({error:'Too many symbol requests. Try again shortly.'},429);
  if(!key){
   if(!idStart.test(q))return json({error:'Enter at least two letters or numbers from a name or ID.'},400);
   const fold=q.toLowerCase(),items=[];
   // Exact names are ranked ahead of prefix matches; no arbitrary bucket enumeration.
   for(const exact of [true,false]){
    for(const s of searchable){
     if((exact?s.fold===fold:s.fold!==fold&&s.fold.startsWith(fold))&&items.length<18){
      const {cat,family,name,key}=s;items.push({cat,family,name,key,source:sourceLinks[cat]});
     }
    }
   }
   return json({symbols:items});
  }
  if(key.length>450||!byKey.has(key))return json({error:'That symbol isn’t in the catalogue.'},404);
  if(sketch.has(key))return json(sketch.get(key));
  const [ ,cat]=key.split('/');
  const read=async name=>{
   const b=await env.LIB.get(name);
   if(!b)throw Error('Symbol source is missing');
   if(!Number.isInteger(b.size)||b.size<1||b.size>MAX_OBJECT)throw Error('Symbol source exceeds the loading limit');
   return b.text();
  };
  const source=await read(key);let symbol;
  if(cat==='kicad'||cat==='sparkfun'){
   const folder=key.slice(0,key.lastIndexOf('/')+1);
   symbol=await modernArt(modernDefinitions(source),undefined,async parent=>{
    const parentKey=folder+parent+'.kicad_sym';
    if(!byKey.has(parentKey))return null;
    return modernDefinitions(await read(parentKey)).find(d=>d[1]===parent);
   });
  }else if(cat==='digikey')symbol=legacyArt(source);
  else if(cat==='librepcb')symbol=libreArt(source);
  else {
   const h=JSON.parse(source);
   if(typeof h.unit!=='string'||!/^[0-9a-f-]{36}$/i.test(h.unit))throw Error('Invalid Horizon unit');
   symbol=horizonArt(h,JSON.parse(await read('symbols/horizon/units/'+h.unit+'.json')));
  }
  const result={...symbol,cat,source:sourceLinks[cat],placement:'artwork-only'};
  const size=JSON.stringify(result).length;
  if(size>MAX_OBJECT)throw Error('The drawn symbol exceeds the result size limit');
  if(size<45000){sketch.set(key,result);if(sketch.size>40)sketch.delete(sketch.keys().next().value);}
  return json(result);
 }catch{
  return json({error:'This symbol could not be drawn from its source. No substitute was used.'},422);
 }
}
