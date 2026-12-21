'use strict';
{
 const key='ohmspire:studio-handoff:v1';
 const valid=text=>typeof text==='string'&&text.length<=2000&&text.trim().length>0;
 function save(text){
  if(!valid(text))return false;
  try{sessionStorage.setItem(key,JSON.stringify({text,time:Date.now()}));return true;}
  catch{return false;}
 }
 function consume(){
  try{
   const raw=sessionStorage.getItem(key);
   if(!raw)return null;
   sessionStorage.removeItem(key);
   const {text,time}=JSON.parse(raw);
   const age=Date.now()-time;
   return age>=0&&age<=120000&&valid(text)?text:null;
  }catch{return null;}
 }
 globalThis.ohmspireStudioHandoff=Object.freeze({save,consume});
}
