import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const scope=vm.createContext({});
vm.runInContext(readFileSync(new URL('../public/ohmspire/assets/engine/netlist-input.js',import.meta.url),'utf8'),scope);
const {parseNetlist}=scope.ohmspireCircuitInput;
const prefix='* test fixture\nV1 in 0 5\nR1 in out 390\n';

test('SPICE import keeps verified model identities and never executes custom model text',()=>{
 const run=s=>parseNetlist(prefix+s);
 assert.throws(()=>run('D1 out 0 REDGLOW\n.model REDGLOW D(IS=1e-21 N=2)'),/D1.*custom .model.*won’t replace/);
 assert.throws(()=>run('D1 out 0 1N4148\n.model 1N4148 D(IS=1e-21 N=2)'),/custom .model/);
 assert.throws(()=>run('D1 out 0 UNKNOWN'),/No generic model was substituted/);
 assert.throws(()=>run('M1 in out 0 in MNGEN'),/separate body connection/);
 assert.equal(run('D1 out 0 1N4148').graph.components.find(p=>p.ref==='D1').modelPart,'1N4148');
 assert.equal(run('D1 out 0 BAT54').graph.components.find(p=>p.ref==='D1').type,'schottky');
 assert.equal(run('D1 out 0 DGEN').graph.components.find(p=>p.ref==='D1').modelPart,undefined);
});

test('netlist run changes are disclosed and supported stop time remains exact',()=>{
 assert.equal(parseNetlist(prefix+'R2 out 0 1k\n.tran 10u 3.6m').graph.transientStopUs,3600);
 assert.match(parseNetlist(prefix+'R2 out 0 1k\n.tran 1m 6').notes[0],/couldn’t use the .tran stop time/);
 assert.match(parseNetlist(prefix+'R2 out 0 1k\n.op').notes[0],/not used/);
});

test('JSON graph import identifies missing ref, pin mapping, and duplicate names',()=>{
 const {parseGraph}=scope.ohmspireCircuitInput;
 const src={ref:'V1',type:'vdc',value:'5 V',pins:{P:'IN',N:'0'}};
 const res={ref:'R1',type:'resistor',value:'1 kΩ',pins:{one:'IN',two:'0'}};
 assert.throws(()=>parseGraph({components:[{type:'V',from:'in',to:'0',value:5},res]}),/Component 1 needs a ref/);
 assert.throws(()=>parseGraph({components:[src,{...res,pins:{one:'IN'}}]}),/R1 needs a pins object with one, two/);
 assert.throws(()=>parseGraph({components:[src,res,{...res,ref:'r1'}]}),/used more than once/);
 const graph=parseGraph({components:[src,res]});
 const exported=parseGraph({format:'ohmspire-schematic-project-v1',design_inputs:graph,simulation_status:'completed'});
 assert.equal(JSON.stringify(graph),JSON.stringify(exported));
});

test('unsupported first-line device is not silently consumed as SPICE title',()=>{
 const tail='V1 IN 0 DC 1\nR1 IN OUT 1k\nR2 OUT 0 1k\n.end';
 for(const device of ['X1 IN OUT UNKNOWN','B1 OUT 0 V={v(IN)}','E1 OUT 0 IN 0 1','F1 OUT 0 V1 2','G1 OUT 0 IN 0 1m','H1 OUT 0 V1 1k','S1 OUT 0 IN 0 SM','W1 OUT 0 V1 SM','XBUF IN OUT foo']){
  assert.throws(()=>parseNetlist(device+'\n'+tail),/explicit \.title/);
  assert.throws(()=>parseNetlist('Ordinary title\n'+device+'\n'+tail),/can’t draw the part/);
  assert.equal(parseNetlist('.title '+device+'\n'+tail).graph.components.length,4);
 }
 assert.equal(parseNetlist('Passive divider test\n'+tail).graph.components.length,4);
});
