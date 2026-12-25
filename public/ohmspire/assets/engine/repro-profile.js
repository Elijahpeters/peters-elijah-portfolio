'use strict';
// Isolated trial: the current Studio's generated transient decks and raw
// ngspice text tables, with a non-executable, hash-bound evidence format.
(() => {
const version='ohmspire-repro-v1',engineVersion='ngspice-47';
const sourceHashes=Object.freeze({
 'fixture-policy.js':'f94fc63d13c2a129db678c59a79e106f6ada8c0aaf23c1d47a022d9d7cc3488b',
 'graph-admission.js':'cd7d3c7ef5ab7fb867569ad8e13739380c33c44c39bfb0061acd508835b4e4bc',
 'series-rl.js':'d7c3396eda80d260aa6927d9a2a3fabc9d581ea79866c93b0aacb1173529b1aa',
 'simulation-profile.js':'2c760b2bdde5f97c21199e985e0869a05f004f18f7658c1bd6698d93bf04c321',
 'ngspice.js':'c9a45398f234221faceee598bacbf411df0ad1e0fdbc38ca224ab151bbb25cf8',
 'ngspice.wasm':'82a58eb5fc62c021bb5195ccde95ef0bdd4adc25923dc99e7aafbc67e909e018'
});
const enc=new TextEncoder(),limit=4194304,bundleLimit=3*limit;
const ok=(b,s)=>{if(!b)throw Error(s);};
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,k)=>plain(x)&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const stable=x=>{
 if(x===null||typeof x==='string'||typeof x==='boolean')return JSON.stringify(x);
 if(typeof x==='number'){ok(Number.isFinite(x),'Non-finite JSON number');return JSON.stringify(x);}
 if(Array.isArray(x)){ok(Array.from({length:x.length},(_,i)=>Object.hasOwn(x,i)).every(Boolean),'Sparse array');return '['+x.map(stable).join(',')+']';}
 ok(plain(x),'Invalid canonical value');return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
};
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof x==='string'?enc.encode(x):x)),b=>b.toString(16).padStart(2,'0')).join('');
const eq=(a,b)=>stable(a)===stable(b);
const ISO=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const num=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const warning=/(error:|singular matrix|gmin stepping|source stepping|simulation interrupted|no convergence|timestep too small|doAnalyses:|simulation aborted)/i;
const numeric=x=>{ok(typeof x==='string'&&num.test(x),'Malformed raw numeric field');const n=Number(x);ok(Number.isFinite(n),'Non-finite raw numeric field');return n;};
function seconds(x){
 const m=/^([0-9]+(?:\.[0-9]*)?(?:e[+-]?\d+)?)([munp]?)$/i.exec(x);
 ok(m,'Unknown transient unit');
 return numeric(m[1])*({'':1,m:.001,u:1e-6,n:1e-9,p:1e-12}[m[2].toLowerCase()]);
}
function control(deck,kind,vectors,end){
 ok(typeof deck==='string'&&enc.encode(deck).length<=262144&&deck.endsWith('\n'),'Invalid generated deck bytes');
 const all=deck.split('\n'),i=all.indexOf('.control'),j=all.indexOf('.endc');
 ok(i>0&&j>i&&all.slice(j+1).join('\n')==='.end\n'&&all.filter(x=>x==='.control').length===1,'Unexpected deck framing');
 const rows=all.slice(i+1,j),trans=rows.filter(x=>x.startsWith('tran '));
 ok(trans.length===1,'Unexpected transient command count');
 const t=trans[0].split(/\s+/);
 ok((t.length===5||t.length===6&&t[5]==='uic')&&seconds(t[3])===0,'Unsupported transient command');
 const outputStep=seconds(t[1]),stop=seconds(t[2]),maxStep=seconds(t[4]);
 ok(outputStep>0&&stop>0&&maxStep>0&&Math.abs(stop-end)<=1e-12*Math.max(1,end),'Inconsistent transient settings');
 const file=kind==='main'?'/waveforms.dat':'/probe.dat';
 ok(Array.isArray(vectors)&&vectors.length>=1&&new Set(vectors.map(x=>x.toLowerCase())).size===vectors.length,'Invalid vector mapping');
 ok(rows.filter(x=>x.startsWith('wrdata ')).length===1&&rows.at(-1)==='wrdata '+file+' '+vectors.join(' '),'Unexpected raw output identity');
 ok(rows.filter(x=>x.startsWith('linearize ')).length<=1&&rows.filter(x=>x.startsWith('linearize ')).every(x=>x==='linearize '+vectors.join(' ')),'Unexpected linearize mapping');
 ok(rows.every(x=>/^(?:set (?:wr_singlescale|wr_vecnames)$|option numdgt=16$|save [^\r\n]+$|let [^\r\n]+$|tran [^\r\n]+$|linearize [^\r\n]+$|wrdata [^\r\n]+$)/.test(x)),'Unexpected solver control command');
 ok(rows.includes('set wr_singlescale')&&rows.includes('set wr_vecnames')&&rows.includes('option numdgt=16'),'Missing precision settings');
 return {file,outputStep,stop,maxStep,uic:t.length===6,
   linearized:rows.some(x=>x.startsWith('linearize ')),
   options:all.slice(0,i).filter(x=>x.startsWith('.options ')),
   controls:rows.filter(x=>!(/^(?:save|let|linearize|wrdata) /.test(x))),
   electricalPreamble:all.slice(0,i).join('\n')};
}
function preflight(graph){
 const simple=graph.components.every(p=>['vdc','resistor','capacitor','inductor','ground'].includes(p.type));
 if(!simple)return {status:'NOT_TESTED_NONLINEAR_OR_TIME_VARYING_DC',note:'Simple ideal DC preflight does not certify this model or topology.'};
 const edges=[],ideal=[],nodes=new Set(['0']);
 for(const p of graph.components){
  if(p.type==='ground')continue;
  const [a,b]=p.type==='vdc'?[p.pins.P,p.pins.N]:[p.pins.one,p.pins.two];
  nodes.add(a);nodes.add(b);
  if(p.type!=='capacitor')edges.push([a,b]);
  if(['vdc','inductor'].includes(p.type))ideal.push([a,b]);
 }
 const reachable=new Set(['0']);
 for(let i=0;i<nodes.size;i++)for(const [a,b] of edges){if(reachable.has(a))reachable.add(b);if(reachable.has(b))reachable.add(a);}
 ok(reachable.size===nodes.size,'Preflight: node lacks DC path to ground');
 const parent=new Map([...nodes].map(x=>[x,x]));
 const root=x=>parent.get(x)===x?x:root(parent.get(x));
 for(const [a,b] of ideal){const x=root(a),y=root(b);ok(x!==y,'Preflight: ideal source or inductor DC loop');parent.set(x,y);}
 return {status:'CHECKED_SIMPLE_IDEAL_DC',note:'DC path and ideal source/inductor-loop checks only; not proof of electrical performance.'};
}
async function plan(candidate,bank){
 ok(exact(candidate,['svg','project'])&&typeof candidate.svg==='string'&&enc.encode(candidate.svg).length<=262144,'Missing schematic candidate');
 const snapshot=structuredClone(candidate);
 const {design}=globalThis.createSchematicGraphAdmission(bank).admit(snapshot.project);
 const pre=preflight(design);
 const profile=globalThis.resolveStudioSimulation(design);
 ok(profile&&profile.version===engineVersion&&profile.engineHash===sourceHashes['ngspice.wasm'],'Analysis not supported by pinned engine');
 const decks={main:profile.makeDeck(),probe:profile.makeProbeDeck?profile.makeProbeDeck():null};
 const main=control(decks.main,'main',profile.vectors,profile.end);
 const probe=decks.probe===null?null:control(decks.probe,'probe',profile.probeVectors,profile.end);
 if(probe)ok(main.electricalPreamble===probe.electricalPreamble&&eq(main.controls,probe.controls),'Probe deck alters electrical circuit or solver controls');
 else if(profile.probeVectors)ok(eq(profile.vectors.slice(1),profile.probeVectors),'Invalid inline probe mapping');
 const {electricalPreamble:_,...ms}=main;
 const ps=probe?Object.fromEntries(Object.entries(probe).filter(([k])=>k!=='electricalPreamble')):null;
 const revision=await digest(stable({project:snapshot.project,svg:snapshot.svg,model:null,deck:null}));
 const body={format:'ohmspire-repro-plan-v1',protocol:version,analysisMode:'tran',revision,
  graphHash:await digest(stable(design)),symbolPolicyHash:await digest(stable(bank)),
  compiler:sourceHashes['simulation-profile.js'],engineVersion,sourceHashes,
  profileId:profile.id,assumptions:profile.note??'',preflight:pre,
  main:{...ms,columns:['time',...profile.vectors.map(x=>x.toLowerCase())],deckSha256:await digest(decks.main)},
  probe:probe?{...ps,columns:['time',...profile.probeVectors.map(x=>x.toLowerCase())],deckSha256:await digest(decks.probe)}:null,
  signalMapping:profile.probes??null,seed:null,randomness:'No random analysis command emitted; not a seeded statistical analysis.',
  solverDefaults:'Unspecified options are pinned ngspice-47 build defaults; fresh instance per deck; not user-configurable.'};
 return {candidate:snapshot,decks,approval:{...body,digest:await digest(stable(body))}};
}
async function verifyRequest(request,bank){
 ok(exact(request,['candidate','approval','runId','startedAt'])&&Number.isSafeInteger(request.runId)&&request.runId>0&&ISO(request.startedAt),'Invalid run identity or timestamp');
 const p=await plan(request.candidate,bank);
 ok(eq(p.approval,request.approval),'Approval or deck binding changed');
 return p;
}
function decode(raw,desc){
 ok(typeof raw==='string'&&enc.encode(raw).length>=1&&enc.encode(raw).length<=limit,'Raw output outside supported byte range');
 const [heading,...rows]=raw.trim().split(/\r?\n/);
 ok(eq(heading.trim().toLowerCase().split(/\s+/),desc.columns)&&rows.length>=2&&rows.length<=6000,'Unexpected waveform columns or count');
 const step=desc.linearized?desc.outputStep:Math.max(desc.maxStep,desc.outputStep);
 // Adaptive traces may start just after zero with UIC. Require coverage
 // within one solver step at start; a linearized trace must start at zero.
 const tol=Math.max(1e-14,step*1e-5,desc.stop*1e-12);
 let prev=-Infinity;
 const table=rows.map((line,i)=>{
  const r=line.trim().split(/\s+/).map(numeric);
  ok(r.length===desc.columns.length&&r[0]>=0&&r[0]>prev,'Malformed or non-monotonic sample');
  if(i===0)ok(r[0]<=(desc.linearized?tol:step+tol),'Missing waveform start');
  else ok(r[0]-prev<=step+tol,'Incomplete waveform window: internal gap');
  prev=r[0];return r;
 });
 ok(Math.abs(prev-desc.stop)<=tol,'Incomplete waveform end');
 return table;
}
async function receipt(request,outputs,finishedAt,bank){
 const p=await verifyRequest(request,bank),{approval}=p;
 ok(exact(outputs,['main','probe'])&&ISO(finishedAt)&&finishedAt>=request.startedAt,'Invalid run result identity or timestamp');
 ok((outputs.probe===null)===(approval.probe===null),'Missing or unexpected required probe output');
 const summaries={};
 for(const side of ['main','probe']){
  if(outputs[side]===null)continue;
  const item=outputs[side];
  ok(exact(item,['raw','solverLog'])&&Array.isArray(item.solverLog)&&item.solverLog.length>=1&&item.solverLog.length<=160&&
  item.solverLog.every(x=>typeof x==='string'&&x.length<=1024&&!warning.test(x))&&item.solverLog.some(x=>x.includes(engineVersion)),'Incomplete solver evidence or convergence failure');
  const table=decode(item.raw,approval[side]);
  summaries[side]={samples:table.length,rawSha256:await digest(item.raw),logSha256:await digest(stable(item.solverLog)),
   tableSha256:await digest(stable(table)),firstTime:table[0][0],lastTime:table.at(-1)[0]};
 }
 const body={format:'ohmspire-repro-receipt-v1',approvalDigest:approval.digest,revision:approval.revision,
   runId:request.runId,startedAt:request.startedAt,finishedAt,outputs:summaries,status:'COMPLETED_DESCRIPTIVE_ONLY',performanceVerdict:'NOT_TESTED'};
 return {...body,digest:await digest(stable(body))};
}
async function makeBundle(request,outputs,finishedAt,bank){
 const p=await verifyRequest(request,bank);
 const body={format:'ohmspire-repro-bundle-v1',request,decks:p.decks,outputs,receipt:await receipt(request,outputs,finishedAt,bank)};
 const bundle={...body,digest:await digest(stable(body))};
 ok(enc.encode(stable(bundle)).length<=bundleLimit,'Evidence bundle outside byte budget');
 return bundle;
}
// Does not execute imported information. Only compare it with locally
// regenerated compiler outputs and the trusted, externally retained digests.
async function verifyBundle(bundle,expected,bank){
 ok(exact(bundle,['format','request','decks','outputs','receipt','digest'])&&bundle.format==='ohmspire-repro-bundle-v1'&&exact(expected,['approvalDigest','revision','runId','receiptDigest','bundleDigest'])&&
   ['approvalDigest','revision','receiptDigest','bundleDigest'].every(k=>sha(expected[k]))&&Number.isSafeInteger(expected.runId),'Missing trusted evidence identity');
 ok(enc.encode(stable(bundle)).length<=bundleLimit,'Evidence bundle outside byte budget');
 const p=await verifyRequest(bundle.request,bank);
 ok(eq(bundle.decks,p.decks),'Exported deck bytes differ from authoritative compilation');
 const reconstructed=await makeBundle(bundle.request,bundle.outputs,bundle.receipt.finishedAt,bank);
 ok(eq(reconstructed,bundle),'Raw result, receipt, or bundle digest mismatch');
 ok(bundle.request.approval.digest===expected.approvalDigest&&bundle.request.approval.revision===expected.revision&&
  bundle.request.runId===expected.runId&&bundle.receipt.digest===expected.receiptDigest&&bundle.digest===expected.bundleDigest,'Stale or substituted evidence identity');
 return structuredClone(reconstructed);
}
function binding(bundle){return {approvalDigest:bundle.request.approval.digest,revision:bundle.request.approval.revision,runId:bundle.request.runId,receiptDigest:bundle.receipt.digest,bundleDigest:bundle.digest};}
globalThis.ohmspireRepro=Object.freeze({version,engineVersion,sourceHashes,stable,digest,preflight,plan,verifyRequest,decode,makeBundle,verifyBundle,binding,warning});
})();
