// Real shipped ngspice WASM execution, no browser or package installation.
import fs from 'node:fs';
import vm from 'node:vm';
import {performance} from 'node:perf_hooks';
import {ENGINE_SHA,VERSION,hashes,verifyPlan,decodeResult} from './model-pilot.mjs';
const assets=new URL('../../public/ohmspire/assets/engine/',import.meta.url);
const bytes=fs.readFileSync(new URL('ngspice.wasm',assets));
if(hashes.hash(bytes)!==ENGINE_SHA)throw Error('WASM digest mismatch');
const wasm=await WebAssembly.compile(bytes);
const context=vm.createContext({console,crypto,TextEncoder,TextDecoder,URL,performance});
context.self=context;
vm.runInContext(fs.readFileSync(new URL('ngspice.js',assets),'utf8'),context);
const build=vm.runInContext('createNgspice',context);
export async function solveApproved(plan,approvedDigest){
 const p=verifyPlan(plan,approvedDigest);
 const mod=await build({instantiateWasm(imports,done){return done(new WebAssembly.Instance(wasm,imports));},noInitialRun:true});
 const log=[];let failed=false;
 mod.ngOut=line=>{if(log.length<200)log.push(line.slice(0,512))};mod.ngExit=()=>{failed=true};
 const init=mod.cwrap('ngw_init','number',[]),cmd=mod.cwrap('ngw_cmd','number',['string']);
 if(init()!==0)throw Error('ngspice init failed');cmd('version');
 if(!log.some(l=>l.includes(VERSION)))throw Error('Unexpected ngspice version');
 mod.FS.writeFile('/model.cir',p.deck);
 const t=performance.now(),rc=cmd('source /model.cir'),ms=performance.now()-t;
 if(rc!==0||failed||log.some(l=>/(error:|singular matrix|dynamic gmin stepping|true gmin stepping|source stepping|simulation interrupted|no convergence)/i.test(l)))throw Error('OP execution failed: '+JSON.stringify(log));
 const file='/model.dat';if(mod.FS.stat(file).size>4096)throw Error('Unexpected output size');
 const raw=mod.FS.readFile(file,{encoding:'utf8'});
 return {receipt:decodeResult(p,approvedDigest,raw),raw,log,ms,heapBytes:mod.HEAPF64.buffer.byteLength};
}
