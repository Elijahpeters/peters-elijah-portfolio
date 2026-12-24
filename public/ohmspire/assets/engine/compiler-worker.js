'use strict';
importScripts('./compiler-symbols.js', './browser-compiler.js', './auto-layout.js');
const bank=globalThis.ohmspireCompilerSymbols;
self.onmessage=({data})=>{
  try{
    // A graph without a layout is placed automatically; every candidate layout
    // still goes through the same compiler.
    const auto=typeof data==='object'&&data?.autoLayout===true;
    if(auto)globalThis.ohmspireValidateElectricalGraph(data.graph,bank);
    const candidate=auto
      ?{candidates:globalThis.ohmspireAutoLayout(JSON.parse(data.graph),bank,globalThis.ohmspireCompile,performance.now()+4500,1500,4,data.more===true)}
      :typeof data==='object'&&data?.draft===true?globalThis.ohmspireCompile(data.graph,bank,Infinity,true)
      :globalThis.ohmspireCompile(data,bank);
    postMessage(JSON.stringify(candidate));
  }catch(err){
    postMessage(JSON.stringify({error:String(err.message).split('\n')[0].slice(0,160)}));
  }
};
