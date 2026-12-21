// Keeps inspection of source symbols separate from the approved circuit revision.
const root=document.querySelector('#symbol-library');
if(root){
 const find=root.querySelector('[data-find-symbol]'), input=root.querySelector('input'), items=root.querySelector('ul'),
       status=root.querySelector('[role=status]'), preview=root.querySelector('figure'), select=root.querySelector('select'),
       img=root.querySelector('img'), title=root.querySelector('figcaption'), source=root.querySelector('a'),
       summary=root.querySelector('[data-symbol-pins]');
 let request, imageUrl, current;
 const plain=s=>typeof s==='string'?s:'';
 function clear(){preview.hidden=true;img.removeAttribute('src');if(imageUrl)URL.revokeObjectURL(imageUrl);imageUrl=null;current=null;select.replaceChildren();}
 function show(){
  const d=current?.drawings[Number(select.value)];
  if(!d||typeof d.svg!=='string')return;
  if(imageUrl)URL.revokeObjectURL(imageUrl);
  imageUrl=URL.createObjectURL(new Blob([d.svg],{type:'image/svg+xml'}));
  img.src=imageUrl;img.alt=current.name+' symbol, unit '+d.unit;
  const n=d.pins.filter(p=>!p.hidden).length;
  summary.textContent=n?n+' visible symbol terminal'+(n===1?'':'s')+'.':'No visible symbol terminals.';
 }
 function makeUrl(search){return '/ohmspire/api/symbols?'+new URLSearchParams(search);}
 async function fetchResult(search,signal){
  const response=await fetch(makeUrl(search),{signal,headers:{Accept:'application/json'}});
  const data=await response.json();
  if(!response.ok)throw Error(plain(data.error)||'The symbol library is unavailable.');
  return data;
 }
 async function load(entry){
  request?.abort(); const controller=new AbortController();request=controller;
  clear();status.textContent='Drawing symbol…';
  try{
   const d=await fetchResult({key:entry.key},controller.signal);
   if(controller.signal.aborted)return;
   if(!Array.isArray(d.drawings)||!d.drawings.length)throw Error('No artwork was returned.');
   current=d;
   d.drawings.forEach((v,i)=>select.add(new Option('Unit '+v.unit+' · style '+v.style,String(i))));
   select.parentElement.hidden=d.drawings.length<2;
   title.textContent=plain(d.name);
   if(entry.source?.startsWith('https://'))source.href=entry.source;
   preview.hidden=false; show();
   status.textContent='Symbol drawn. It hasn’t been added to a circuit.';
  }catch(e){if(!controller.signal.aborted)status.textContent=e.message||'The symbol could not be drawn.';}
 }
 async function search(){
  if(!input.reportValidity())return;
  request?.abort();const controller=new AbortController();request=controller;
  items.replaceChildren();clear();status.textContent='Searching…';
  try{
   const {symbols}=await fetchResult({q:input.value.trim()},controller.signal);
   if(controller.signal.aborted)return;
   for(const entry of symbols){
    const li=document.createElement('li'),b=document.createElement('button');
    b.type='button';b.className='ghost';
    b.textContent=entry.name+' ('+entry.cat+(entry.family?' / '+entry.family:'')+')';
    b.addEventListener('click',()=>{void load(entry);});
    li.append(b);items.append(li);
   }
   status.textContent=symbols.length?'Choose a symbol to draw.':'No matching symbols. Try another part name or ID.';
  }catch(e){if(!controller.signal.aborted)status.textContent=e.message||'The search failed.';}
 }
 find.addEventListener('click',()=>{void search();});
 input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();void search();}});
 select.addEventListener('change',show);
}
