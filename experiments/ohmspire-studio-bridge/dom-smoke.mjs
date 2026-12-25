// Actual Studio generation API + actual DOM-based schematic integrity gate +
// exact browser solver Worker implementation via Node Worker. JSDOM is a
// separately installed QA dependency, not Chromium or rendered-device proof.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
const req=createRequire(import.meta.url);
const {JSDOM}=req(process.env.OHMSPIRE_QA_JSDOM??'jsdom');
const {createCanvas}=req(process.env.OHMSPIRE_QA_CANVAS??'@napi-rs/canvas');
const assets=new URL('../../public/ohmspire/assets/engine/',import.meta.url);
const dom=new JSDOM(fs.readFileSync(new URL('../../public/ohmspire/circuit-studio/index.html',import.meta.url),'utf8'),{url:'https://local.invalid/ohmspire/circuit-studio/',runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window,ctx=dom.getInternalVMContext();
const logs=[],workers=[];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
// JSDOM lacks a canvas implementation. Use an actual Skia font measurement
// backend, not a canned width or altered gate; this is still not Chromium.
w.HTMLCanvasElement.prototype.getContext=function(kind){
 if(kind!=='2d')return null;
 const ctx=createCanvas(this.width||300,this.height||150).getContext('2d');
 // Skia's CSS parser misreads numeric weights (650 46px as 650px).
 // Use nearest standard weights in this QA environment and real font metrics.
 return {set font(css){const m=/^(650|490) 46px system-ui$/.exec(css);assert.ok(m,'Unexpected font');ctx.font=(m[1]==='650'?'bold':'normal')+' 46px sans-serif';},measureText:text=>ctx.measureText(text)};
};
Object.defineProperty(w.crypto,'subtle',{value:webcrypto.subtle});
Object.assign(w,{structuredClone,TextEncoder,TextDecoder,matchMedia:()=>({matches:true,addEventListener(){},removeEventListener(){}}),ResizeObserver:class{observe(){}disconnect(){}}});
class ActualWorker{
 constructor(url){const mode=String(url).match(/\/(ac|dc|extra|repro)-worker\.js$/)?.[1];assert.ok(mode,'Only approved advanced worker URLs');const t=this.worker=new Worker(new URL('../../tests/helpers/ohmspire-analysis-worker.mjs',import.meta.url),{workerData:{mode}});workers.push(mode);t.on('message',data=>this.onmessage?.({data}));t.on('error',e=>this.onerror?.(e));t.on('messageerror',e=>this.onmessageerror?.(e));}
 postMessage(m){this.worker.postMessage(m)}
 terminate(){void this.worker.terminate()}
}
w.Worker=ActualWorker;
for(const name of ['fixture-data.js','series-rl.js','fixture-policy.js','graph-admission.js','integrity-gate.js','compiler-symbols.js','browser-compiler.js','auto-layout.js','schematic-canvas.js','simulation-profile.js','burn-check.js','simulation-ui.js','ac-profile.js','ac-derived.js','dc-profile.js','extra-profile.js','analysis-batch.js','repro-profile.js','analysis-bridge.js','studio-generation.js']){
 Object.defineProperty(w.document,'currentScript',{configurable:true,get:()=>({src:'https://local.invalid/ohmspire/assets/engine/'+name})});
 vm.runInContext(fs.readFileSync(new URL(name,assets),'utf8'),ctx,{filename:name});
}
w.compilePrivateSchematic=async(raw,signal,auto)=>{
 assert.ok(!signal.aborted);const data=JSON.parse(raw);
 if(auto)return w.ohmspireAutoLayout(data,w.ohmspireCompilerSymbols,w.ohmspireCompile,w.performance.now()+10000,1500,5);
 return w.ohmspireCompile(raw,w.ohmspireCompilerSymbols);
};
const base={schema:1,title:'Studio bridge DOM reference',mode:'schematic-only',components:[
 {ref:'V1',type:'vdc',value:'0 V',pins:{P:'IN',N:'0'}},
 {ref:'R1',type:'resistor',value:'1 kΩ',pins:{one:'IN',two:'OUT'}},
 {ref:'C1',type:'capacitor',value:'100 nF',pins:{one:'OUT',two:'0'}},
 {ref:'GND',type:'ground',value:'0 V',pins:{REF:'0'}}]};
const app=w.document.querySelector('.studio-app'),status=w.document.createElement('p'),button=w.document.createElement('button');
const records=[];app.addEventListener('studio:record',e=>records.push(e.detail));app.addEventListener('studio:analysis-state',e=>logs.push(e.detail));
const api=w.createStudioGeneration(app),bridge=app.ohmspireAnalysis;
const settings={mode:'ac',sweep:'lin',startHz:1500,stopHz:1700,points:3,sourceRef:'V1',magnitudeV:1,phaseDeg:0,inputNet:'IN',outputNet:'OUT'};
try{
 await assert.rejects(bridge.propose(settings),/Approve a checked/);
 await api.generate({example:'circuit-project',structured:JSON.stringify(base),autoLayout:true,status,button});
 assert.equal(app.dataset.integrity,'valid',status.textContent);assert.ok(w.document.querySelector('#schematic svg'));
 const revision=app.dataset.revision;
 const p=await bridge.propose(settings);assert.equal(p.revision,revision);assert.equal(workers.length,0);
 await bridge.approve({digest:p.digest,reviewId:p.reviewId});const out=await bridge.simulate();
 for(const r of out.result.data)assert.ok(Math.abs(r.magnitude-1/Math.hypot(1,2*Math.PI*r.frequencyHz*1e-4))<1e-9);
 assert.equal(await bridge.exportResult('cir'),out.artifacts[0].deck);
 // Genuine Studio edit handler, actual compiler and independent DOM geometry
 // gate. JSDOM cannot certify pointer/touch/layout interactions.
 const event=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Edit did not settle')),15000);app.addEventListener('studio:edit',function handler(e){if(['done','failed'].includes(e.detail.phase)){clearTimeout(timer);app.removeEventListener('studio:edit',handler);resolve(e.detail);}});});
 app.dispatchEvent(new w.CustomEvent('studio:edit-request',{detail:{op:'value',ref:'C1',value:'220 nF'}}));
 await assert.rejects(bridge.exportResult(),/No current/);
 const edited=await event;assert.equal(edited.phase,'done',JSON.stringify(edited));assert.notEqual(app.dataset.revision,revision);
 const q=await bridge.propose(settings);await bridge.approve({digest:q.digest,reviewId:q.reviewId});const next=await bridge.simulate();
 for(const r of next.result.data)assert.ok(Math.abs(r.magnitude-1/Math.hypot(1,2*Math.PI*r.frequencyHz*2.2e-4))<1e-9);
 assert.notEqual(out.plan.digest,next.plan.digest);
 // Real batch plan uses the same admitted circuit, exact per-child compiled
 // values, and the actual DOM gate for every variation. No hidden graph rewrite.
 const mc=await bridge.propose({mode:'monte-carlo',analysis:settings,spec:{kind:'monte-carlo',axes:[{ref:'R1',tolerancePpm:50000},{ref:'C1',tolerancePpm:100000}],runs:3,seed:42,sampleIndex:1}});
 await bridge.approve({digest:mc.digest,reviewId:mc.reviewId});const batch=await bridge.simulate();assert.equal(batch.artifacts.length,3);
 for(const c of batch.result.plots){const [r,cap]=c.values.map(v=>v.nanoSI/1e9);near(c.receipt.data[1].magnitude,1/Math.hypot(1,2*Math.PI*c.receipt.data[1].frequencyHz*r*cap));}
 const divider={...base,title:'New independently checked divider',components:[{...base.components[0],value:'8 V'},{...base.components[1],value:'3 kΩ'},{ref:'R2',type:'resistor',value:'2 kΩ',pins:{one:'OUT',two:'0'}},base.components[3]]};
 await api.generate({example:'circuit-project',structured:JSON.stringify(divider),autoLayout:true,status,button});assert.equal(app.dataset.integrity,'valid',status.textContent);
 await assert.rejects(bridge.exportResult(),/No current/);
 const op=await bridge.propose({mode:'op',temperatureC:27});await bridge.approve({digest:op.digest,reviewId:op.reviewId});const bias=await bridge.simulate();near(bias.result.data[0].nodeVoltagesV.OUT,3.2);
 const dc=await bridge.propose({mode:'dc',temperatureC:27,axes:[{kind:'voltage',ref:'V1',unit:'mV',start:1000,stop:3000,step:1000},{kind:'resistance',ref:'R2',unit:'ohm',start:1000,stop:2000,step:1000}]});
 await bridge.approve({digest:dc.digest,reviewId:dc.reviewId});const sweep=await bridge.simulate();assert.equal(sweep.result.data.length,6);
 for(const r of sweep.result.data){const [v,b]=r.coordinates;near(r.nodeVoltagesV.OUT,v.value/1000*b.value/(3000+b.value));}
 const evidence={qualification:'Actual Studio generation and DOM connectivity gate in JSDOM, Skia actual font metrics with nearest standard font weights; exact WASM in Node Worker, no physical browser or UI acceptance',original:out,edited:next,batch,bias,sweep,states:logs,workerModes:workers};
 if(process.env.BRIDGE_EVIDENCE_DIR)fs.writeFileSync(process.env.BRIDGE_EVIDENCE_DIR+'/dom-studio.json',JSON.stringify(evidence,null,2));
 console.log(JSON.stringify({result:'PASS_BOUNDED_DOM',originalRevision:revision,editedRevision:next.revision,dividerRevision:bias.revision,workers,events:logs.length,originalMagnitude:out.result.data[1].magnitude,editedMagnitude:next.result.data[1].magnitude}));
 api.clear();await assert.rejects(bridge.exportResult(),/No current/);
}finally{dom.window.close();}
