'use strict';
importScripts('./compiler-symbols.js', './browser-compiler.js');
const bank=globalThis.ohmspireCompilerSymbols;
self.onmessage=({data})=>{
  try{
    const candidate=globalThis.ohmspireCompile(data,bank);
    postMessage(JSON.stringify(candidate));
  }catch(err){
    postMessage(JSON.stringify({error:String(err.message).split('\n')[0].slice(0,160)}));
  }
};
