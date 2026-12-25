// Offline verifier / optional fresh replay. No eval of bundle-supplied strings,
// arbitrary deck execution, network, package or native ngspice dependency.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root=new URL('../../public/ohmspire/assets/engine/',import.meta.url);
const local=new URL('./',import.meta.url);
const asset=n=>fs.readFileSync(new URL(n,root));
const source=n=>fs.readFileSync(new URL(n,local),'utf8');
function readJson(path,max){
 const stat=fs.statSync(path);
 if(!stat.isFile()||stat.size<2||stat.size>max)throw Error('Input JSON outside byte budget');
 return JSON.parse(fs.readFileSync(path,'utf8'));
}
const [filename,pinfile,mode]=process.argv.slice(2);
if(!filename||!pinfile||mode&&mode!=='--replay')throw Error('Usage: node verify-bundle.mjs evidence.json separately-retained-pin.json [--replay]');
const bundle=readJson(filename,12*4194304/4),binding=readJson(pinfile,1000);
const inbox=[];
const scope=vm.createContext({
 console,crypto,TextEncoder,TextDecoder,URL,performance,structuredClone,setTimeout,clearTimeout,
 WorkerGlobalScope:class{},location:{href:'http://localhost/repro-worker.js'},
 postMessage:x=>inbox.push(x),
 fetch:async n=>({ok:true,arrayBuffer:async()=>Uint8Array.from(asset(n.slice(2))).buffer}),
 importScripts(...names){for(const n of names){vm.runInContext(n==='./repro-profile.js'?source(n.slice(2)):asset(n.slice(2)).toString(),scope,{filename:n});}}
});
scope.self=scope;
vm.runInContext(source('repro-profile.js'),scope,{filename:'repro-profile.js'});
const repro=scope.ohmspireRepro;
for(const [name,expected] of Object.entries(repro.sourceHashes))assert.equal(createHash('sha256').update(asset(name)).digest('hex'),expected,'pinned asset '+name);
for(const n of ['fixture-policy.js','graph-admission.js','series-rl.js','simulation-profile.js'])vm.runInContext(asset(n).toString(),scope,{filename:n});
const verified=await repro.verifyBundle(bundle,binding,scope.reviewPolicy.symbols);
console.log(JSON.stringify({verified:true,digest:verified.digest,revision:verified.receipt.revision,runId:verified.receipt.runId,outputs:verified.receipt.outputs,performanceVerdict:verified.receipt.performanceVerdict}));
if(mode==='--replay'){
 // Never run the supplied deck. Worker rebuilds from admitted project and
 // exact independently matched plan. Offline structural check, not DOM gate.
 vm.runInContext(source('repro-worker.js'),scope,{filename:'repro-worker.js'});
 for(let i=0;i<200&&!inbox.length;i++)await new Promise(r=>setTimeout(r,10));
 assert.equal(inbox.shift()?.ready,true,'Pinned engine worker loaded');
 const request=structuredClone(bundle.request);request.startedAt=new Date().toISOString();
 await scope.onmessage({data:request});
 const reply=inbox.shift();assert.ok(reply?.bundle,JSON.stringify(reply));
 for(const side of ['main','probe']){
  if(bundle.outputs[side]===null){assert.equal(reply.bundle.outputs[side],null);continue;}
  assert.equal(reply.bundle.outputs[side].raw,bundle.outputs[side].raw,'Fresh raw solver bytes differ: '+side);
 }
 console.log(JSON.stringify({replayed:true,rawByteParity:true,diagnostic:reply.diagnostic,
  note:'Independent execution instance; structural-only admission, not browser SVG gate or performance qualification.'}));
}
