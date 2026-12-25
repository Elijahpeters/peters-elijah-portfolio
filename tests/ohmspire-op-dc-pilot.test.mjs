import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
const assets=new URL('../public/ohmspire/assets/engine/',import.meta.url);
const experiment=new URL('../experiments/ohmspire-op-dc/',import.meta.url);
const copy=x=>structuredClone(x),bytes=n=>fs.readFileSync(new URL(n,assets));
const run=(scope,n)=>vm.runInContext(bytes(n).toString(),scope,{filename:n});
const load=(scope,n)=>vm.runInContext(fs.readFileSync(new URL(n,experiment),'utf8'),scope,{filename:n});
const v=(ref,value,P,N='0')=>({ref,type:'vdc',value,pins:{P,N}});
const r=(ref,value,one,two)=>({ref,type:'resistor',value,pins:{one,two}});
const ground={ref:'GND',type:'ground',value:'0 V',pins:{REF:'0'}};
const divider=()=>[v('VSun','8 V','IN'),r('RFirst','3 kΩ','IN','OUT'),r('RLast','2 kΩ','OUT','0'),ground];
const twoSources=()=>[v('VNorth','3 V','A'),v('VSouth','4 V','B'),r('RTop','1 kΩ','A','MID'),r('RSide','2 kΩ','B','MID'),r('RBase','3 kΩ','MID','0'),ground];
const reverse=()=>[v('VNeg','4 V','0','N'),v('VPos','7 V','P'),r('RLeft','1 kΩ','N','M'),r('RRight','3 kΩ','M','P'),r('RLoad','2 kΩ','M','0'),ground];
const op=(temperatureC=27)=>({mode:'op',temperatureC});
const a=(kind,ref,unit,start,stop,step)=>({kind,ref,unit,start,stop,step});
const sweep=(axes,temperatureC=27)=>({mode:'dc',temperatureC,axes});
const inbox=[];let scope,dc,bank;
async function boot(){
 scope=vm.createContext({console,crypto,TextEncoder,TextDecoder,URL,performance,structuredClone,setTimeout,clearTimeout,
 WorkerGlobalScope:class{},location:{href:'http://localhost/dc-worker.js'},postMessage:m=>inbox.push(m),
 fetch:async name=>{assert.equal(name,'./ngspice.wasm');return {ok:true,arrayBuffer:async()=>Uint8Array.from(bytes('ngspice.wasm')).buffer};},
 importScripts(...names){for(const n of names){assert.match(n,/^\.\/[a-z-]+\.js$/);if(n==='./dc-profile.js')load(scope,'dc-profile.js');else run(scope,n.slice(2));}}});
 scope.self=scope;load(scope,'dc-worker.js');
 for(let j=0;j<200&&!inbox.length;j++)await new Promise(res=>setTimeout(res,10));
 assert.equal(inbox.shift()?.ready,true);
 for(const n of ['compiler-symbols.js','browser-compiler.js','auto-layout.js'])run(scope,n);
 load(scope,'dc-session.js');dc=scope.ohmspireDC;bank=scope.reviewPolicy.symbols;
}
function compile(parts,title='DC example'){
 const graph={schema:1,title,mode:'schematic-only',components:copy(parts)};
 const built=scope.ohmspireAutoLayout(graph,scope.ohmspireCompilerSymbols,scope.ohmspireCompile,performance.now()+8000,1500,1)[0];
 assert.ok(built,'Actual existing compiler returns schematic');return {svg:built.svg,project:built.project};
}
async function request(parts,analysis=op(),id=1){
 const candidate=compile(parts),p=await dc.plan(candidate,analysis,bank);
 return {p,req:{candidate,analysis,approval:p.approval,runId:id}};
}
async function call(req){await scope.onmessage({data:copy(req)});return inbox.shift();}
function capture(name,req,p,reply){
 const dir=process.env.DC_EVIDENCE_DIR;if(!dir)return;
 const {rawDat,...diagnostic}=reply.diagnostic;
 fs.writeFileSync(dir+'/'+name+'.cir',p.deck);fs.writeFileSync(dir+'/'+name+'.dat',rawDat);
 fs.writeFileSync(dir+'/'+name+'.json',JSON.stringify({request:req,result:reply.result,diagnostic},null,2));
 fs.writeFileSync(dir+'/'+name+'.csv',dc.csv(reply.result));
}
const near=(x,y,t=1e-9)=>assert.ok(Math.abs(x-y)<=t,'expected '+y+' got '+x);
const dev=(row,ref)=>row.devices.find(d=>d.ref===ref);
async function actual(name,parts,analysis,check){
 const {req,p}=await request(parts,analysis),reply=await call(req);assert.ok(reply.result,JSON.stringify(reply));
 const result=await dc.accept(req,reply.result,bank);const columns=dc.csv(result).split('\n')[0].split(',');assert.equal(new Set(columns).size,columns.length);assert.equal(result.status,'DESCRIPTIVE_ONLY');assert.equal(result.performanceVerdict,'NOT_TESTED');
 check(result);capture(name,req,p,reply);
 console.log(JSON.stringify({case:name,analysis,rows:result.data.length,maxVoltageError:result.maxVoltageError,maxCurrentError:result.maxCurrentError,maxKclResidual:result.maxKclResidual,maxPowerResidualW:result.maxPowerResidualW,solveMs:reply.diagnostic.solveMs,heapBytes:reply.diagnostic.heapBytes,deckHash:p.approval.deckHash,approval:p.approval.digest,log:reply.diagnostic.log}));
 return {req,p,result};
}
test('genuine operating point, signed currents and dissipated/supplied power',async()=>{
 await boot();await actual('op-divider',divider(),op(),x=>{
  assert.equal(x.data.length,1);const row=x.data[0];near(row.nodeVoltagesV.OUT,3.2);
  near(dev(row,'RFirst').currentA,.0016);near(dev(row,'VSun').currentA,-.0016);
  near(dev(row,'VSun').powerAbsorbedW,-.0128);near(dev(row,'RFirst').powerAbsorbedW,.00768);near(dev(row,'RLast').powerAbsorbedW,.00512);
 });
 await actual('op-reverse',reverse(),op(-40),x=>{
  const row=x.data[0],mid=(-4/1000+7/3000)/(1/1000+1/3000+1/2000);
  near(row.nodeVoltagesV.N,-4);near(row.nodeVoltagesV.M,mid);near(dev(row,'VNeg').currentA,(-4-mid)/1000);
  near(dev(row,'VPos').currentA,-(7-mid)/3000);
 });
});
test('native .dc voltage and resistor sweeps, including two distinct nested axes',async()=>{
 await actual('dc-voltage',divider(),sweep([a('voltage','VSun','mV',-24000,24000,480)]),x=>{
  assert.equal(x.data.length,101);x.data.forEach((row,i)=>{const vin=(-24000+i*480)/1000;near(row.nodeVoltagesV.OUT,vin*.4);near(dev(row,'VSun').currentA,-vin/5000);});
 });
 await actual('dc-resistance',divider(),sweep([a('resistance','RFirst','ohm',100,100000,9990)]),x=>{
  x.data.forEach((row,i)=>{const R=100+i*9990;near(row.nodeVoltagesV.OUT,8*2000/(2000+R));near(dev(row,'RFirst').effectiveResistanceOhm,R);});
 });
 await actual('dc-vv-nested',twoSources(),sweep([a('voltage','VNorth','mV',-1000,1000,500),a('voltage','VSouth','mV',0,2000,1000)]),x=>{
  assert.equal(x.data.length,15);x.data.forEach((row,i)=>{const va=-1+i%5*.5,vb=Math.floor(i/5);const m=(va/1000+vb/2000)/(1/1000+1/2000+1/3000);near(row.nodeVoltagesV.MID,m);near(row.nodeVoltagesV.B,vb);});
 });
 await actual('dc-vr-nested',twoSources(),sweep([a('voltage','VNorth','mV',0,2000,1000),a('resistance','RSide','ohm',1000,4000,1000)]),x=>{
  assert.equal(x.data.length,12);x.data.forEach((row,i)=>{const va=i%3,R=1000+Math.floor(i/3)*1000;near(row.nodeVoltagesV.MID,(va/1000+4/R)/(1/1000+1/R+1/3000));near(dev(row,'RSide').effectiveResistanceOhm,R);});
 });
 await actual('dc-rr-nested',twoSources(),sweep([a('resistance','RTop','ohm',1000,3000,1000),a('resistance','RSide','ohm',1000,3000,1000)]),x=>{
  assert.equal(x.data.length,9);x.data.forEach((row,i)=>{const ra=1000+(i%3)*1000,rb=1000+Math.floor(i/3)*1000;near(row.nodeVoltagesV.MID,(3/ra+4/rb)/(1/ra+1/rb+1/3000));near(dev(row,'RTop').effectiveResistanceOhm,ra);near(dev(row,'RSide').effectiveResistanceOhm,rb);});
 });
 await actual('dc-temperature',divider(),sweep([a('temperature',null,'degC',-40,85,25)]),x=>{
  assert.equal(x.data.length,6);x.data.forEach((row,i)=>{assert.equal(row.temperatureC,-40+i*25);near(row.nodeVoltagesV.OUT,3.2);near(dev(row,'RFirst').effectiveResistanceOhm,3000);});
 });
 await actual('dc-temp-voltage',divider(),sweep([a('temperature',null,'degC',-40,85,25),a('voltage','VSun','mV',1000,3000,1000)]),x=>{
  assert.equal(x.data.length,18);x.data.forEach((row,i)=>{assert.equal(row.temperatureC,-40+i%6*25);near(row.nodeVoltagesV.OUT,(1+Math.floor(i/6))*.4);});
 });
});
test('bounded 400-row nested sweep and independently calculated randomized unknown topologies',async()=>{
 await actual('dc-boundary400',twoSources(),sweep([a('voltage','VNorth','mV',-10000,9000,1000),a('voltage','VSouth','mV',-10000,9000,1000)]),x=>{
  assert.equal(x.data.length,400);x.data.forEach((row,i)=>{const va=-10+i%20,vb=-10+Math.floor(i/20);near(row.nodeVoltagesV.MID,(va/1000+vb/2000)/(1/1000+1/2000+1/3000));});
 });
 const mesh=[
  v('VLo','5 V','0','NEG'),v('VHi','8 V','POS'),v('VThird','3 V','MIDREF'),
  r('R1','470 Ω','POS','A'),r('R2','680 Ω','A','NEG'),r('R3','2 kΩ','A','B'),r('R4','5 kΩ','B','MIDREF'),
  r('R5','900 Ω','B','0'),r('R6','1 kΩ','B','POS'),ground];
 await actual('op-mesh',mesh,op(85),x=>{
  const row=x.data[0],aa=1/470+1/680+1/2000,bb=1/2000+1/5000+1/900+1/1000,ab=-1/2000;
  const f1=8/470-5/680,f2=3/5000+8/1000,det=aa*bb-ab*ab;
  near(row.nodeVoltagesV.A,(bb*f1-ab*f2)/det);near(row.nodeVoltagesV.B,(aa*f2-ab*f1)/det);
 });
 let seed=0xfad304;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let i=0;i<8;i++){
  const vs=1+Math.floor(rand()*23),r1=100+Math.floor(rand()*99000),r2=100+Math.floor(rand()*99000),r3=100+Math.floor(rand()*99000);
  const pr=[v('VNew'+i,vs+' V','A'),r('RNew'+i,r1+' Ω','A','B'),r('RExtra'+i,r2+' Ω','B','0'),r('RThird'+i,r3+' Ω','B','0'),ground];
  await actual('random-'+i,pr,op(),x=>{const rp=r2*r3/(r2+r3);near(x.data[0].nodeVoltagesV.B,vs*rp/(r1+rp));});
 }
});
test('malformed axes, component scope, units, limits, binding and raw parser fail closed',async()=>{
 const baseline=await request(divider());
 const invalid=[{mode:'tran',temperatureC:27},op(86),{...op(),axes:[]},sweep([]),
  sweep([a('voltage','VSun','V',0,3,1)]),sweep([a('voltage','RFirst','mV',0,1000,500)]),
  sweep([a('voltage','VSun','mV',0,1001,500)]),sweep([a('voltage','VSun','mV',0,1000,1)]),
  sweep([a('voltage','VSun','mV',-24001,0,24001)]),sweep([a('resistance','RFirst','ohm',99,999,900)]),
  sweep([a('voltage','VSun','mV',0,20000,1000),a('resistance','RFirst','ohm',1000,21000,1000)]),
  sweep([a('voltage','VSun','mV',0,1000,500),a('voltage','VSun','mV',0,1000,500)]),
  sweep([a('voltage','VSun','mV',0,1000,500),a('temperature',null,'degC',0,50,25)]),
  sweep([a('temperature','fake','degC',0,50,25)]),sweep([a('voltage','VSun\n.end','mV',0,1000,500)]),
  sweep([a('voltage','VSun','mV',.1,1000,100)]),sweep([a('voltage','VSun','mV',0,1000,0)])];
 for(const x of invalid)await assert.rejects(dc.plan(baseline.req.candidate,x,bank));
 for(const parts of [
  [v('V1','1 V','A','B'),r('R1','1 kΩ','B','0'),r('R2','1 kΩ','A','0'),ground],
  [v('V1','1 V','A'),v('V2','2 V','A'),r('R1','1 kΩ','A','0'),ground],
  [v('V1','1 V','A'),r('R1','99 Ω','A','0'),ground],
  [v('V1','25 V','A'),r('R1','1 kΩ','A','0'),ground],
  [v('V1','1 V','A'),{ref:'D1',type:'diode',value:'Silicon diode',pins:{A:'A',K:'0'}},ground],
  [v('V1','1 V','A'),r('R1','1 kΩ','A','B'),{ref:'C1',type:'capacitor',value:'1 µF',pins:{one:'B',two:'0'}},ground],
 ])await assert.rejects(async()=>dc.plan(compile(parts),op(),bank));
 const {req,p}=baseline;
 for(const mutate of [
  x=>x.analysis.temperatureC=26,x=>x.approval.deckHash='0'.repeat(64),x=>x.approval.solverPolicy.reltol=.1,x=>x.approval.columns.reverse(),
  x=>x.candidate.svg+=' ',x=>x.runId=0,x=>delete x.approval,x=>x.approval.engineHash='0'.repeat(64),
  x=>x.candidate.project.design_inputs.components[1].value='5 kΩ'
 ]){const bad=copy(req);mutate(bad);assert.ok((await call(bad)).error);}
 const reply=await call(req);assert.ok(reply.result);
 const raw=reply.diagnostic.rawDat;assert.equal(dc.decodeTable(raw,p.approval).length,1);
 for(const bad of [raw.replace('op_point','time'),raw.split('\n').slice(0,1).join('\n'),raw.replace(/\n/,'\nInfinity\n'),raw.replace(/0\.0000000000000000e\+00/,'0')+' 1\n']){
  assert.throws(()=>dc.decodeTable(bad,p.approval));
 }
 assert.equal(createHash('sha256').update(p.deck).digest('hex'),req.approval.deckHash);
 console.log('17 malformed axis controls; 6 excluded circuits; 9 binding mutations; 4 raw negatives');
});
test('rehashed altered sweep rows, signed currents, forged outputs and PASS rejected',async()=>{
 const {req,p}=await request(twoSources(),sweep([a('voltage','VNorth','mV',0,1000,500),a('resistance','RSide','ohm',1000,3000,1000)]));
 const {result}=await call(req);assert.ok(result);
 const cIdx=p.approval.columns.indexOf(p.approval.observations.find(o=>o.kind==='branch-current'&&o.ref==='VNorth').name);
 const rIdx=p.approval.columns.indexOf(p.approval.observations.find(o=>o.kind==='effective-resistance'&&o.ref==='RSide').name);
 for(const mutate of [x=>x.table.shift(),x=>x.table.splice(2,1),x=>x.table[1][0]=x.table[0][0],x=>x.table[1][cIdx]*=-1,
  x=>x.table[4][rIdx]*=1.5,x=>[x.table[1],x.table[4]]=[x.table[4],x.table[1]],x=>x.table[1][2]=NaN,x=>x.table[1].pop(),x=>delete x.table[2],x=>delete x.table[2][2],
  x=>x.data[0].devices[0].powerAbsorbedW=999,x=>x.performanceVerdict='PASS',x=>x.approval.analysis.mode='op',x=>x.format='wrong',x=>x.runId++ ]){
  const fake=copy(result);mutate(fake);fake.tableHash=await dc.digest(dc.stable(fake.table));
  await assert.rejects(dc.accept(req,fake,bank));
 }
});
test('adapter uses checked schematic revision, signed approval, stale results and exact deck export',async()=>{
 const candidate=compile(divider());
 const gate={verify:async c=>{scope.createSchematicGraphAdmission(bank).admit(c.project);return {revision:await dc.digest(dc.stable({project:c.project,svg:c.svg,model:null,deck:null}))};}};
 let row={...candidate,revision:(await gate.verify(candidate)).revision};
 const session=scope.createOhmspireDcSession({gate,current:()=>row,bank});
 const shown=await session.propose(op());const wrong=copy(shown.approval);wrong.analysis.temperatureC=5;
 await assert.rejects(session.approve(wrong),/altered/);
 await session.approve(shown.approval);
 const req=await session.begin(),{result}=await call(req);assert.ok(result);await session.accept(result);
 assert.equal(await session.exportResult('cir'),shown.deck);
 assert.equal(createHash('sha256').update(await session.exportResult('cir')).digest('hex'),shown.approval.deckHash);
 assert.match(await session.exportResult('csv'),/^temperatureC,nodeVoltage/);
 assert.equal(JSON.parse(await session.exportResult('json')).approval.digest,shown.approval.digest);
 // In-place mutation with a valid new revision must not reuse approval.
 const inPlace=compile(reverse());Object.assign(row,inPlace,{revision:(await gate.verify(inPlace)).revision});
 await assert.rejects(session.exportResult('cir'),/Stale/);
 await assert.rejects(session.begin(),/stale/);
 const changed=compile(reverse());row={...changed,revision:(await gate.verify(changed)).revision};
 await assert.rejects(session.exportResult('cir'),/Stale/);session.invalidate();
 await assert.rejects(session.accept(result),/stale/);
 await assert.rejects(session.approve(shown.approval),/altered/);
});
test('dedicated worker lifecycle timeout and cancellation terminate and clear evidence',async()=>{
 const candidate=compile(divider());
 const gate={verify:async c=>{scope.createSchematicGraphAdmission(bank).admit(c.project);return {revision:await dc.digest(dc.stable({project:c.project,svg:c.svg,model:null,deck:null}))};}};
 const row={...candidate,revision:(await gate.verify(candidate)).revision};
 const session=scope.createOhmspireDcSession({gate,current:()=>row,bank});
 const shown=await session.propose(op());await session.approve(shown.approval);
 let terminated=0,late;
 const factory=(behavior='ok')=>()=>{let killed=false;
  const w={terminate(){if(!killed){killed=true;terminated++;}},
   postMessage(req){if(behavior==='stall'){late=()=>call(req).then(data=>w.onmessage?.({data}));return;}
     call(req).then(data=>{if(!killed)w.onmessage?.({data});});}};
  setTimeout(()=>w.onmessage?.({data:{ready:true}}),0);return w;};
 assert.equal((await session.run(factory())).data.length,1);assert.equal(terminated,1);
 await assert.rejects(session.run(factory('stall'),20),/timed out/);assert.equal(terminated,2);
 await assert.rejects(session.exportResult('json'),/No current/);await late();await assert.rejects(session.exportResult('csv'),/No current/);
 const pending=session.run(factory('stall'));await new Promise(res=>setTimeout(res,30));session.invalidate();
 await assert.rejects(pending,/cancelled|invalidated|stale/i);assert.equal(terminated,3);
 await assert.rejects(session.exportResult('cir'),/No current/);
});
