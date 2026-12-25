import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
const assets=new URL('../public/ohmspire/assets/engine/',import.meta.url),exp=new URL('../experiments/ohmspire-analysis-extra/',import.meta.url);
const copy=structuredClone,bytes=n=>fs.readFileSync(new URL(n,assets));
const inbox=[];let scope,engine,bank;
async function boot(){
 scope=vm.createContext({console,crypto,TextEncoder,TextDecoder,URL,performance,structuredClone,setTimeout,clearTimeout,
 WorkerGlobalScope:class{},location:{href:'http://localhost/extra-worker.js'},postMessage:m=>inbox.push(m),
 fetch:async name=>{assert.equal(name,'./ngspice.wasm');return {ok:true,arrayBuffer:async()=>Uint8Array.from(bytes('ngspice.wasm')).buffer}},
 importScripts(...names){for(const n of names){assert.match(n,/^\.\/[a-z-]+\.js$/);vm.runInContext(n==='./extra-profile.js'?fs.readFileSync(new URL('extra-profile.js',exp),'utf8'):bytes(n.slice(2)).toString(),scope,{filename:n})}}});
 scope.self=scope;vm.runInContext(fs.readFileSync(new URL('extra-worker.js',exp),'utf8'),scope);
 for(let i=0;i<200&&!inbox.length;i++)await new Promise(r=>setTimeout(r,10));assert.equal(inbox.shift()?.ready,true);
 for(const n of ['compiler-symbols.js','browser-compiler.js','auto-layout.js'])vm.runInContext(bytes(n).toString(),scope);
 engine=scope.ohmspireExtra;bank=scope.reviewPolicy.symbols;
}
function components({four=false,cap=false,upper=1000,lower=3000,amplitude=6,freq=1000}={}){
 return [{ref:'VOrchid',type:four?'vac':'vdc',value:amplitude+(four?' V peak':' V'),pins:{P:'CEDAR',N:'0'},...(four?{sineHz:freq}:{})},
 {ref:'RAmber',type:'resistor',value:upper+' Ω',pins:{one:'CEDAR',two:'ASH'}},{ref:'RIvory',type:'resistor',value:lower+' Ω',pins:{one:'ASH',two:'0'}},
 ...(cap?[{ref:'CRuby',type:'capacitor',value:typeof cap==='string'?cap:'100 nF',pins:{one:'ASH',two:'0'}}]:[]),
 {ref:'GND',type:'ground',value:'0 V',pins:{REF:'0'}}];
}
function candidate(parts){
 const graph={schema:1,title:'Extra analysis control',mode:'schematic-only',components:copy(parts)};
 const built=scope.ohmspireAutoLayout(graph,scope.ohmspireCompilerSymbols,scope.ohmspireCompile,performance.now()+8000,1500,1)[0];
 assert.ok(built,'Existing schematic compiler must succeed');return {svg:built.svg,project:built.project};
}
const spec=(mode,temperatureC=27)=>({mode,sourceRef:'VOrchid',inputNet:'CEDAR',outputNet:'ASH',temperatureC,...(mode==='noise'?{startHz:10,stopHz:10000,pointsPerDecade:5}:{})});
async function request(mode,options={},temperatureC=27,runId=1){
 const c=candidate(components(options)),a=spec(mode,temperatureC),p=await engine.plan(c,a,bank);
 return {p,req:{candidate:c,analysis:a,approval:p.approval,runId}};
}
const call=async req=>{await scope.onmessage({data:copy(req)});return inbox.shift()};
function capture(name,p,req,res){
 const dir=process.env.EXTRA_EVIDENCE_DIR;if(!dir)return;
 fs.writeFileSync(dir+'/'+name+'.cir',p.deck);
 fs.writeFileSync(dir+'/'+name+'.dat',res.result.raw);
 fs.writeFileSync(dir+'/'+name+'.log',res.result.log.join('\n')+'\n');
 fs.writeFileSync(dir+'/'+name+'.json',JSON.stringify({request:req,result:res.result,diagnostic:res.diagnostic},null,2));
}
function near(x,y,rel,abs=0){assert.ok(Math.abs(x-y)<=abs+rel*Math.abs(y),[x,y].join(' != '))}
test('actual shipped WASM and graphical compiler produce additional analyses',async t=>{
 await boot();
 for(const [name,mode,options,temp] of [
 ['tf','tf',{},27],['tf-cap','tf',{cap:true,upper:2300,lower:18000},27],
 ['sens','sens',{},27],['sens-different','sens',{upper:17000,lower:1100,amplitude:10},-40],
 ['noise-flat','noise',{},27],['noise-cold','noise',{cap:true},-40],['noise-hot','noise',{cap:true},125],
 ['pz','pz',{cap:true},27],['pz-other','pz',{cap:'37 nF',upper:11300,lower:2910},27],
 ['four','four',{four:true,amplitude:2},27],['four-high','four',{four:true,amplitude:1.12,freq:9100,upper:16000,lower:2000},27],
 ['temperature-cold','temperature',{},-40],['temperature-hot','temperature',{},125]
 ]){
  await t.test(name,async()=>{
   const {p,req}=await request(mode,options,temp);
   const response=await call(req);assert.ok(response.result,JSON.stringify(response));
   const result=await engine.accept(req,response.result,bank);assert.equal(result.status,'DESCRIPTIVE_ONLY');assert.equal(result.performanceVerdict,'NOT_TESTED');
   const u=options.upper??1000,b=options.lower??3000,v=options.amplitude??6,c=options.cap?(typeof options.cap==='string'?37e-9:100e-9):0;
   const g=b/(u+b),rth=u*b/(u+b);
   // Test oracle from original fixture parameters, separate from parser/compiler.
   if(mode==='tf'){near(result.data.gain,g,1e-10);near(result.data.inputOhms,u+b,1e-10);near(result.data.outputOhms,rth,1e-10)}
   else if(mode==='sens'){near(result.data.resistors[0].VPerOhm,-v*b/(u+b)**2,3e-6);near(result.data.resistors[1].VPerOhm,v*u/(u+b)**2,3e-6)}
   else if(mode==='noise'){for(const row of result.data)near(row.outputVPerSqrtHz,Math.sqrt(4*1.380649e-23*(temp+273.15)*rth/(1+(2*Math.PI*row.frequencyHz*rth*c)**2)),1e-6)}
   else if(mode==='pz')near(result.data.poles[0].realRadPerS,-1/(rth*c),1e-9);
   else if(mode==='four'){near(result.data.harmonics[1].peakV,v*g,1e-5);assert.ok(result.data.thdPercent<0.003)}
   else {near(result.data.outputV,v*g,1e-10);near(result.data.sourceEnteringPositiveA,-v/(u+b),1e-10)}
   assert.equal(createHash('sha256').update(p.deck).digest('hex'),req.approval.deckHash);
   capture(name,p,req,response);
   console.log(JSON.stringify({name,mode,deckHash:p.approval.deckHash,rows:result.raw.trim().split('\n').length-1,data: mode==='noise'?result.data.slice(0,1):result.data,diagnostic:response.diagnostic}));
  });
 }
});
test('strict mode and topology bounds; altered manifest and polarity fail closed',async()=>{
 const {req}=await request('tf');
 for(const mutation of [{mode:'tran'},{temperatureC:126},{temperatureC:-41},{sourceRef:'VUnknown'},{outputNet:'ASH\n.end'},{outputNet:'CEDAR'},{startHz:1},{mode:'four'}])
  await assert.rejects(engine.plan(req.candidate,{...req.analysis,...mutation},bank));
 for(const opts of [{upper:999},{lower:20001},{amplitude:13},{amplitude:0.9}])await assert.rejects(async()=>engine.plan(candidate(components(opts)),spec('tf'),bank));
 for(const mutate of [
  x=>x.approval.deckHash='0'.repeat(64),x=>x.approval.graphHash='0'.repeat(64),x=>x.analysis.temperatureC=50,x=>x.runId=0,
  x=>x.candidate.svg=x.candidate.svg+' ',x=>x.candidate.project.design_inputs.components[1].value='2 kΩ',x=>x.approval.columns.reverse()
 ]){const bad=copy(req);mutate(bad);assert.ok((await call(bad)).error)}
 const polarity=components();polarity[0].pins={P:'0',N:'CEDAR'};
 await assert.rejects(engine.plan(candidate(polarity),spec('tf'),bank));
 const {req:noise}=await request('noise',{cap:true});
 for(const m of [{stopHz:11},{pointsPerDecade:21},{startHz:0}])await assert.rejects(engine.plan(noise.candidate,{...noise.analysis,...m},bank));
});
test('reject forged output even if rehashed; reject missing samples, missing Fourier rows, false PASS',async()=>{
 for(const [mode,options] of [['tf',{}],['sens',{}],['noise',{cap:true}],['pz',{cap:true}],['four',{four:true}],['temperature',{}]]){
  const {req}=await request(mode,options);const {result}=await call(req);assert.ok(result,mode);
  for(const mutate of [
   x=>x.performanceVerdict='PASS',x=>x.runId++,x=>x.rawHash='0'.repeat(64),
   x=>x.approval.analysis.temperatureC=28,x=>x.data={fake:true},x=>x.log.push('stderr Error: fake failure'),
   x=>x.raw=x.raw.replace(/\d[eE][+-]\d+/, '9e+99')
  ]){const x=copy(result);mutate(x);await assert.rejects(engine.accept(req,x,bank))}
  const x=copy(result);const lines=x.raw.trimEnd().split('\n');let nums=lines[1].trim().split(/\s+/);nums[1]='999';lines[1]=nums.join(' ');x.raw=lines.join('\n')+'\n';x.rawHash=await engine.digest(x.raw);
  await assert.rejects(engine.accept(req,x,bank));
  const y=copy(result);y.log=y.log.filter(s=>!s.includes('Doing analysis at TEMP ='));y.logHash=await engine.digest(engine.stable(y.log));await assert.rejects(engine.accept(req,y,bank));
  const w=copy(result);w.log.push('stderr Warning: unknown solver warning');w.logHash=await engine.digest(engine.stable(w.log));await assert.rejects(engine.accept(req,w,bank),/unknown warning/);
  if(mode==='four'){const z=copy(result);z.log=z.log.filter(s=>!/^stdout 9\s+/.test(s));z.logHash=await engine.digest(engine.stable(z.log));await assert.rejects(engine.accept(req,z,bank));}
 }
});
test('session uses supplied structural gate and current graph, invalidates stale results/exports, terminates timed-out worker',async()=>{
 vm.runInContext(fs.readFileSync(new URL('extra-session.js',exp),'utf8'),scope);
 const c=candidate(components()),revision=await engine.digest(engine.stable({project:c.project,svg:c.svg,model:null,deck:null}));
 let row={...c,revision},gateCalls=0;
 // Intentional structural surrogate. Actual browser geometry gate remains NOT TESTED.
 const gate={verify:async c=>{gateCalls++;scope.createSchematicGraphAdmission(bank).admit(c.project);return {revision:await engine.digest(engine.stable({project:c.project,svg:c.svg,model:null,deck:null}))}}};
 const ses=scope.createOhmspireExtraSession({gate,current:()=>row,bank});
 const proposal=await ses.propose(spec('tf'));await ses.approve(proposal.approval);
 const req=await ses.begin(),{result}=await call(req);
 assert.ok(result);await ses.accept(result);assert.equal(await ses.exportResult('cir'),proposal.deck);
 const json=JSON.parse(await ses.exportResult('json'));assert.equal(json.deck,proposal.deck);assert.equal(json.result.rawHash,result.rawHash);
 ses.invalidate();await assert.rejects(ses.exportResult('json'));await assert.rejects(ses.accept(result));
 const next=await ses.propose(spec('tf'));await ses.approve(next.approval);row={...row};await assert.rejects(ses.begin(),/stale/);
 const latest=await ses.propose(spec('tf'));await ses.approve(latest.approval);
 let terminated=0;await assert.rejects(ses.run(()=>({terminate(){terminated++}}),10),/timed out/);
 assert.equal(terminated,1);assert.ok(gateCalls>=10);
});
