// Node Worker adapter executing the exact review-candidate browser Worker
// scripts and shipped WASM. Fetch is restricted to local immutable assets.
// This is not Chromium; no DOM geometry result is claimed by this adapter.
import {parentPort,workerData} from 'node:worker_threads';
import fs from 'node:fs';
import vm from 'node:vm';
import {performance} from 'node:perf_hooks';
const root=new URL('../../public/ohmspire/assets/engine/',import.meta.url);
const allowed=new Set(['ac','dc','extra','repro']);
if(!allowed.has(workerData.mode))throw Error('Invalid worker mode');
const scope=vm.createContext({console,crypto,TextEncoder,TextDecoder,URL,performance,structuredClone,setTimeout,clearTimeout,
 WorkerGlobalScope:class{},location:{href:'http://localhost/'+workerData.mode+'-worker.js'},
 postMessage:m=>parentPort.postMessage(m),
 fetch:async name=>{if(!/^\.\/(?:ngspice\.(?:wasm|js)|fixture-policy\.js|graph-admission\.js|series-rl\.js|simulation-profile\.js)$/.test(name))throw Error('Unexpected asset fetch');return {ok:true,arrayBuffer:async()=>new Uint8Array(fs.readFileSync(new URL(name,root))).buffer};},
 importScripts(...names){for(const n of names){if(!/^\.\/[a-z-]+\.js$/.test(n))throw Error('Unexpected import');load(n.slice(2));}}
});
scope.self=scope;
function load(n){vm.runInContext(fs.readFileSync(new URL(n,root),'utf8'),scope,{filename:n});}
load(workerData.mode+'-worker.js');
parentPort.on('message',data=>scope.onmessage({data}));
