import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const assets=new URL('../public/ohmspire/assets/engine/',import.meta.url);
const experiments=new URL('../experiments/ohmspire-repro/',import.meta.url);
const asset=n=>fs.readFileSync(new URL(n,assets));
const code=n=>fs.readFileSync(new URL(n,experiments),'utf8');
const copy=structuredClone;
const inbox=[];
let scope,repro,bank;
async function boot(){
 scope=vm.createContext({console,crypto,TextEncoder,TextDecoder,URL,performance,structuredClone,setTimeout,clearTimeout,
 WorkerGlobalScope:class{},location:{href:'http://localhost/repro-worker.js'},postMessage:m=>inbox.push(m),
 fetch:async name=>({ok:true,arrayBuffer:async()=>Uint8Array.from(asset(name.slice(2))).buffer}),
 importScripts(...names){for(const n of names){if(n==='./repro-profile.js')vm.runInContext(code(n.slice(2)),scope,{filename:n});else vm.runInContext(asset(n.slice(2)).toString(),scope,{filename:n});}}});
 scope.self=scope;vm.runInContext(code('repro-worker.js'),scope);
 for(let i=0;i<200&&!inbox.length;i++)await new Promise(r=>setTimeout(r,10));
 assert.equal(inbox.shift()?.ready,true);
 for(const n of ['compiler-symbols.js','browser-compiler.js','auto-layout.js','fixture-data.js'])vm.runInContext(asset(n).toString(),scope,{filename:n});
 vm.runInContext(code('repro-session.js'),scope);
 repro=scope.ohmspireRepro;bank=scope.reviewPolicy.symbols;
}
function compile(graph){
 const built=scope.ohmspireAutoLayout(copy(graph),scope.ohmspireCompilerSymbols,scope.ohmspireCompile,performance.now()+8000,1500,1)[0];
 assert.ok(built,'existing compiler generated candidate');
 return copy({svg:built.svg,project:built.project});
}
const V={ref:'VTest',type:'vdc',value:'10 V',pins:{P:'IN',N:'0'}};
const R=(ref,value,a,b)=>({ref,type:'resistor',value,pins:{one:a,two:b}});
const C=(ref,value,a,b)=>({ref,type:'capacitor',value,pins:{one:a,two:b}});
const L=(ref,value,a,b)=>({ref,type:'inductor',value,pins:{one:a,two:b}});
const G={ref:'GND',type:'ground',value:'0 V',pins:{REF:'0'}};
const divider=()=>({schema:1,mode:'schematic-only',title:'Repro divider',components:[V,R('RTop','2 kΩ','IN','OUT'),R('RLower','3 kΩ','OUT','0'),G]});
function req(p,runId=1){return {candidate:p.candidate,approval:p.approval,runId,startedAt:new Date().toISOString()};}
async function run(r){await scope.onmessage({data:copy(r)});const reply=inbox.shift();assert.ok(reply?.bundle,JSON.stringify(reply));return copy(reply);}
function capture(name,reply){
 if(!process.env.REPRO_EVIDENCE_DIR)return;
 const dir=process.env.REPRO_EVIDENCE_DIR,b=reply.bundle;
 for(const side of ['main','probe'])if(b.outputs[side]){
  fs.writeFileSync(dir+'/'+name+'-'+side+'.cir',b.decks[side]);
  fs.writeFileSync(dir+'/'+name+'-'+side+'.dat',b.outputs[side].raw);
  fs.writeFileSync(dir+'/'+name+'-'+side+'-solver.log',b.outputs[side].solverLog.join('\n'));
 }
 fs.writeFileSync(dir+'/'+name+'.json',JSON.stringify(b,null,2));
 fs.writeFileSync(dir+'/'+name+'-binding.json',JSON.stringify(repro.binding(b),null,2));
}
let goldenBundle,divBundle;
test('actual pinned ngspice reference RL and its separate observation-only probe deck, same raw replay',async()=>{
 await boot();
 const p=await repro.plan(compile(scope.studioSeriesRL.graph),bank);
 const approval=p.approval;
 assert.equal(approval.main.deckSha256,'07fbe8f7c7fe2113999eaf1a99d270c91ef32518adc695df245dc57fbcfaec00');
 assert.ok(approval.probe);
 assert.equal(approval.seed,null);
 const b=await run(req(p)),r=await run(req(p,2));goldenBundle=b.bundle;
 capture('golden-rl',b);capture('golden-rl-replay',r);
 assert.equal(b.bundle.outputs.main.raw,r.bundle.outputs.main.raw);
 assert.equal(b.bundle.outputs.probe.raw,r.bundle.outputs.probe.raw);
 for(const side of ['main','probe'])assert.equal(b.bundle.receipt.outputs[side].rawSha256,r.bundle.receipt.outputs[side].rawSha256);
 const verified=await repro.verifyBundle(b.bundle,repro.binding(b.bundle),bank);
 const rows=repro.decode(verified.outputs.main.raw,approval.main);
 let max=0;for(const [t,i] of rows)max=Math.max(max,Math.abs(i-(6/39)*(1-Math.exp(-39*t/470e-6))));
 assert.ok(max<1e-5,'Analytical RL error '+max);
 assert.equal(rows.length,1011);
 assert.equal(verified.receipt.outputs.main.rawSha256,'34cdf7b717f48c1ddae35c5be5b274dbe759f65b5e57e27cda3e3b590da17e3a');
 assert.equal(verified.receipt.outputs.probe.rawSha256,'3a64c6e74bed1798a3745a0ec6cb8e5c2924b52a9808a47e414a11a9d33e9336');
 const probeRows=repro.decode(verified.outputs.probe.raw,approval.probe);
 for(const [,vload,vsupply,iv,il,ir] of probeRows){assert.ok(Math.abs(vsupply-6)<1e-10);assert.ok(Math.abs(il+iv)<1e-10);assert.ok(Math.abs(il-ir)<1e-10);assert.ok(Math.abs(vload-39*ir)<1e-10);}
 const malformed=req(p,99);malformed.approval=copy(malformed.approval);malformed.approval.probe.deckSha256='0'.repeat(64);
 await scope.onmessage({data:malformed});assert.match(inbox.shift()?.error,/binding changed/);
 console.log(JSON.stringify({case:'RL',samples:rows.length,probeSamples:verified.receipt.outputs.probe.samples,maxAbsA:max,main:verified.receipt.outputs.main.rawSha256,probe:verified.receipt.outputs.probe.rawSha256,deck:approval.main.deckSha256,probeDeck:approval.probe.deckSha256,timing:b.diagnostic}));
});
test('unfamiliar divider compiled inline probe rows retained at native text precision',async()=>{
 const p=await repro.plan(compile(divider()),bank);
 const b=await run(req(p,3));divBundle=b.bundle;capture('divider',b);
 assert.equal(p.approval.probe,null);
 const v=await repro.verifyBundle(b.bundle,repro.binding(b.bundle),bank);
 const table=repro.decode(v.outputs.main.raw,p.approval.main);
 assert.ok(table.length>=100);
 const out=p.approval.signalMapping.list.find(x=>x.kind==='node'&&x.net==='OUT');
 assert.ok(out,JSON.stringify(p.approval.signalMapping.list));
 const col=p.approval.main.columns.indexOf(out.name.toLowerCase());
 assert.ok(col>0);
 const last=table.at(-1)[col];assert.ok(Math.abs(last-6)<1e-10);
 assert.equal(v.receipt.outputs.main.rawSha256,'03cd0d37cead75daa125cd598511299517ad66115864a62fd50a4ecd349de7c8');
 console.log(JSON.stringify({case:'divider',samples:table.length,outV:last,raw:v.receipt.outputs.main.rawSha256,timing:b.diagnostic,columns:p.approval.main.columns}));
});
test('preserve a genuine nonlinear bridge profile with separately sampled probes',async()=>{
 const p=await repro.plan(compile(scope.reviewCircuits.bridge.project.design_inputs),bank);
 const b=await run(req(p,4));capture('bridge',b);
 assert.equal(p.approval.preflight.status,'NOT_TESTED_NONLINEAR_OR_TIME_VARYING_DC');
 assert.ok(p.approval.probe);
 const v=await repro.verifyBundle(b.bundle,repro.binding(b.bundle),bank);
 const tail=repro.decode(v.outputs.main.raw,p.approval.main).filter(([t])=>t>0.08);
 assert.ok(tail.every(([,x])=>x>6&&x<15));
 console.log(JSON.stringify({case:'bridge',mainSamples:v.receipt.outputs.main.samples,probeSamples:v.receipt.outputs.probe.samples,minimum:Math.min(...tail.map(x=>x[1])),maximum:Math.max(...tail.map(x=>x[1])),timing:b.diagnostic}));
});
test('preflight ideal networks rejects missing DC path and ideal voltage/inductor-source loop',async()=>{
 const broken=divider();broken.components=[V,C('CFail','1 µF','IN','OUT'),C('CFloat','1 µF','OUT','0'),G];
 assert.throws(()=>repro.preflight(broken),/DC path/);
 assert.throws(()=>repro.preflight({components:[V,L('LShort','1 mH','IN','0'),G]}),/ideal source or inductor/);
 assert.equal(repro.preflight(divider()).status,'CHECKED_SIMPLE_IDEAL_DC');
});
test('offline inspection refuses omitted, substituted, mutated and stale receipts and both decks',async()=>{
 assert.ok(goldenBundle&&divBundle);
 const b=goldenBundle,bind=repro.binding(b);
 let count=0;
 for(const mutate of [
  v=>delete v.request.approval.probe,v=>v.request.approval.probe.deckSha256='0'.repeat(64),
  v=>v.decks.probe=v.decks.probe.replace('39','47'),v=>v.decks.main=v.decks.main.replace('39','47'),
  v=>v.outputs.probe=null,v=>v.outputs.main.raw=v.outputs.main.raw.replace(/\n[^\n]*\n/,'\n'),
  v=>v.outputs.probe.raw=v.outputs.probe.raw.replace(/\n[^\n]*\n/,'\n'),
  v=>v.outputs.main.raw=v.outputs.main.raw.split('\n').slice(0,-4).join('\n'),
  v=>v.outputs.main.raw=v.outputs.main.raw.split('\n').filter((_,i)=>i<25||i>35).join('\n'),
  v=>v.outputs.main.raw=v.outputs.main.raw.replace(/\n[^\n]*/,'\nNaN 1'),
  v=>v.outputs.main.solverLog.push('Warning: singular matrix'),
  v=>v.outputs.probe.solverLog=[],v=>v.request.approval.solverDefaults='arbitrary',
  v=>v.request.approval.seed=42,v=>v.receipt.performanceVerdict='PASS',
  v=>v.request.candidate.svg=v.request.candidate.svg+'\n',
  v=>v.request.candidate.project.design_inputs.components[1].value='1 mH',
  v=>v.request.runId+=1,v=>v.request.startedAt='not-a-date',
  v=>v.receipt.finishedAt='not-a-date',v=>v.receipt.digest='0'.repeat(64),
  v=>v.digest='0'.repeat(64),v=>v.outputs.main.raw+='\n'
 ]){const m=copy(b);mutate(m);await assert.rejects(repro.verifyBundle(m,bind,bank));count++;}
 await assert.rejects(repro.verifyBundle(b,repro.binding(divBundle),bank));
 const corrupted=copy(b.outputs);const lines=corrupted.main.raw.split('\n');const cells=lines[100].trim().split(/\s+/);cells[1]=(Number(cells[1])+0.1).toExponential(16);lines[100]=cells.join(' ');corrupted.main.raw=lines.join('\n');
 // Digest recomputation alone cannot authenticate solver results. The
 // separately retained binding must reject the coherent replacement.
 const forged=await repro.makeBundle(b.request,corrupted,b.receipt.finishedAt,bank);
 await assert.rejects(repro.verifyBundle(forged,bind,bank),/substituted evidence/);
 const gapped=copy(b.outputs);gapped.main.raw=gapped.main.raw.split('\n').filter((_,i)=>i<25||i>35).join('\n');
 await assert.rejects(repro.makeBundle(b.request,gapped,b.receipt.finishedAt,bank),/internal gap/);
 console.log('Corruption mutations rejected:',count,'+ coherent replacement with rehashed outputs + internal observation gap + cross-circuit stale binding');
});
test('session export is gate-bound, stale approval/run and old exports denied',async()=>{
 const candidate=compile(scope.studioSeriesRL.graph);
 // Structural surrogate and exact same revision digest, not actual DOM gate.
 const gate={verify:async c=>{scope.createSchematicGraphAdmission(bank).admit(c.project);return {revision:await repro.digest(repro.stable({project:c.project,svg:c.svg,model:null,deck:null}))};}};
 let row={...candidate,revision:(await gate.verify(candidate)).revision};
 const s=scope.createOhmspireReproSession({gate,current:()=>row,bank});
 const shown=await s.propose();
 await assert.rejects(s.exportFile('cir-main'),/No current approved/);
 const tamper=copy(shown.approval);tamper.main.deckSha256='0'.repeat(64);
 await assert.rejects(s.approve(tamper),/altered/);
 await s.approve(shown.approval);
 assert.equal((await s.exportFile('cir-main')).text,shown.decks.main);
 assert.equal((await s.exportFile('cir-probe')).digest,shown.approval.probe.deckSha256);
 await assert.rejects(s.exportFile('evidence'),/No completed/);
 const r=await s.begin();const runReply=await run(r);
 await s.accept(runReply.bundle);
 const e=await s.exportFile('evidence');
 assert.equal((await repro.verifyBundle(JSON.parse(e.text),e.binding,bank)).digest,runReply.bundle.digest);
 assert.equal((await s.exportFile('raw-probe')).text,runReply.bundle.outputs.probe.raw);
 const next=compile(divider());row={...next,revision:(await gate.verify(next)).revision};
 await assert.rejects(s.exportFile('cir-main'),/Stale/);
 await assert.rejects(s.exportFile('evidence'),/Stale/);
 s.invalidate();await assert.rejects(s.accept(runReply.bundle),/No current/);
});
test('bounded worker timeout and cancel terminate without accepting late output',async()=>{
 const candidate=compile(divider());
 const gate={verify:async c=>{scope.createSchematicGraphAdmission(bank).admit(c.project);return {revision:await repro.digest(repro.stable({project:c.project,svg:c.svg,model:null,deck:null}))};}};
 const row={...candidate,revision:(await gate.verify(candidate)).revision};
 const s=scope.createOhmspireReproSession({gate,current:()=>row,bank});
 const shown=await s.propose();await s.approve(shown.approval);
 let terminated=0;const factory=()=>({terminate(){terminated++;},postMessage(){}});
 await assert.rejects(s.run(factory,15),/timed out/);
 assert.equal(terminated,1);
 await assert.rejects(s.exportFile('evidence'),/No completed/);
 // Observe the actual worker factory boundary instead of cancelling on a
 // wall-clock guess: a slow integrity/hash preflight can be cancelled before
 // any worker exists (correctly requiring no terminate call).
 let started;const created=new Promise(resolve=>{started=resolve;});
 const p=s.run(()=>{const w=factory();started();return w;},10000);
 const reject=assert.rejects(p,/cancelled|invalidated|Stale/);
 await created;s.invalidate();await reject;assert.equal(terminated,2);
 await s.approve(shown.approval);
 let earlyCreated=false;
 const early=s.run(()=>{earlyCreated=true;return factory();},10000);
 const earlyReject=assert.rejects(early,/cancelled|invalidated|Stale/);
 s.invalidate();await earlyReject;assert.equal(earlyCreated,false);
 assert.equal(terminated,2);
 await assert.rejects(s.exportFile('evidence'),/No current/);
});
