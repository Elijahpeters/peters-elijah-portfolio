import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
import {pins,source,entry,catalogue} from '../scripts/catalogue-symbols/build-pilot.mjs';
import {readLegacyRectangle} from '../scripts/catalogue-symbols/legacy-kicad.mjs';
import {ohmspireApi} from '../worker/ohmspire-api.js';

const raw=readFileSync(source,'utf8');
const mpn='ICM7555IPAZ';
test('catalogue importer preserves all physical pins and fails closed for unreviewed data',()=>{
 assert.deepEqual(Object.values(entry.pins).map(p=>p.num),Object.keys(pins));
 assert.deepEqual(entry.pins.OUT.at,[500,0]);
 for(const invalid of [
   raw.replace('X OUT 3','X OUT 2'),raw.replace('X CONT 5','X SAMPLE 5'),
   raw.replace('X OUT 3 500','X OUT 3 501'),raw.replace('X OUT 3 500','X OUT 3 550'),
   raw.replace('X OUT 3','X OUT 3').replace('ENDDRAW','<script>\nENDDRAW')
 ])assert.throws(()=>readLegacyRectangle(invalid,mpn,pins));
});

const parts=[
 {type:'vdc',ref:'VBias',value:5,terminals:['VBIAS','0']},
 {type:'icm7555',ref:'UTimer',value:0,mpn,terminals:['0','RAMP','OUT','VBIAS','CTRL','RAMP','DISCH','VBIAS']},
 {type:'resistor',ref:'RUpper',value:12000,terminals:['VBIAS','DISCH']},
 {type:'resistor',ref:'RLower',value:27000,terminals:['DISCH','RAMP']},
 {type:'capacitor',ref:'CRamp',value:100e-9,terminals:['RAMP','0']},
 {type:'capacitor',ref:'CControl',value:10e-9,terminals:['CTRL','0']},
 {type:'resistor',ref:'ROut',value:10000,terminals:['OUT','0']},
];
test('catalogue timer survives chat validation and auto-layout but is never offered to ngspice',()=>{
 return verify(parts,'Sketch an '+mpn+' oscillator with a separate control pin bypass. I only need the schematic.',['2','6']);
});
test('catalogue timer draws a separately triggered one-shot with its real discharge pin',()=>{
 const oneShot=[
  parts[0],
  {...parts[1],terminals:['0','TRIGGER','OUT','VBIAS','CTRL','RAMP','RAMP','VBIAS']},
  {...parts[2],terminals:['VBIAS','RAMP']},
  ...parts.slice(4),
  {type:'vdc',ref:'VTrigger',value:5,terminals:['TRIGGER','0']},
 ];
 return verify(oneShot,'I want a schematic for a 7555 one-shot. Connect a separate trigger source, and put threshold and discharge on the same timing capacitor.', ['6','7']);
});
const freshCases={
 'LM555CN/NOPB':'Sketch the LM555CN/NOPB as a free-running timer. Keep a separate bypass on control and show the output load.',
 NE555DR:'Could you draw the NE555DR timer with two timing resistors and a capacitor, with RESET tied to the supply?',
 NE555P:'Give me a schematic for an NE555P oscillator, with the threshold and trigger shared, plus a load on the output.',
 TLC555CDR:'I need the CMOS TLC555CDR timer drawn in astable mode. Keep the supply, timing network and output load separate.',
 TLC555CP:'Draw the TLC555CP running as an RC oscillator and mark the capacitor node as RAMP.',
};
for(const [i,row] of catalogue.slice(1).entries())test('uses the exact catalogue drawing for '+row.mpn,()=>{
 const fresh=parts.map(p=>p.type==='icm7555'?{...p,mpn:row.mpn}:p.ref==='RUpper'?{...p,value:15000+i*1000}:p);
 return verify(fresh,freshCases[row.mpn],['2','6'],row);
});
async function verify(input,prompt,rampPins,{mpn,maker,type}=catalogue[0]){
 const slug=mpn.toLowerCase().replace(/[^a-z0-9]+/g,'-');

 const env={GEMINI_API_KEY:'test',LIB:{async get(key){return key==='parts/'+slug+'.json'?{json:async()=>({
   id:'timer',mpn,manufacturer:maker,description:'IC OSC SINGLE TIMER 8DIP',pins:Object.keys(pins).map(number=>({number}))
 })}:null;}}};
 const original=globalThis.fetch;let context, proposal=input;
 globalThis.fetch=async (_url,options)=>{
   context=JSON.parse(JSON.parse(options.body).input);
   return Response.json({status:'completed',output_text:JSON.stringify({kind:'proposal',title:'CMOS timing bench',
    message:'A CMOS timing circuit for review.',parts:proposal,requiredMpns:[mpn]})});
 };
 const ask=async()=>{
   const response=await ohmspireApi(new Request('https://studio.example/_preview/ask',{
     method:'POST',headers:{origin:'https://studio.example','sec-fetch-site':'same-origin','content-type':'application/json'},
     body:JSON.stringify({turns:[prompt]}),
   }),env);
   assert.equal(response.status,200);
   const last=(await response.text()).trim().split('\n').map(JSON.parse).at(-1);
   return last.answer??last;
 };
 try{
  const answer=await ask();
  assert.equal(answer.kind,'proposal',JSON.stringify(answer));
  assert.deepEqual(context.catalogCandidates,[{type:'icm7555',mpn,fittedModel:false}]);
  assert.equal(answer.library.UTimer.mpn,mpn);
  assert.match(answer.notes.join(' '),/Schematic only/);
  assert.equal(answer.graph.components[1].type,type);
  assert.equal(answer.graph.components[1].value,mpn);
  assert.ok(!answer.graph.components[1].modelPart);
  const scope=vm.createContext({performance,TextEncoder,crypto});
  for(const file of ['compiler-symbols.js','browser-compiler.js','auto-layout.js','fixture-policy.js','graph-admission.js','series-rl.js','simulation-profile.js','netlist-input.js']){
   vm.runInContext(readFileSync(new URL('../public/ohmspire/assets/engine/'+file,import.meta.url),'utf8'),scope);
  }
  const graph=scope.ohmspireCircuitInput.parseGraph(answer.graph),bank=scope.ohmspireCompilerSymbols;
  scope.ohmspireValidateElectricalGraph(JSON.stringify(graph),bank);
  const candidates=scope.ohmspireAutoLayout(graph,bank,scope.ohmspireCompile,performance.now()+4500,1500,4,false);
  assert.ok(candidates.length);
  let chosen=candidates[0];
  // Optional DOM pass with a separately installed jsdom; standard tests
  // exercise Worker, compiler and the independent graph reader without it.
  if(process.env.OHMSPIRE_DOM_MODULE){
   const {JSDOM}=await import(pathToFileURL(process.env.OHMSPIRE_DOM_MODULE));
   const {window}=new JSDOM('');
   // jsdom's native canvas treats CSS variable weights as font sizes.
   // Use supported 700/400 weights for this headless geometry check.
   const getContext=window.HTMLCanvasElement.prototype.getContext;
   window.HTMLCanvasElement.prototype.getContext=function(...args){
    const canvas=getContext.apply(this,args);
    return {set font(value){canvas.font=value.replace(/^650 /,'700 ').replace(/^490 /,'400 ');},
      measureText(text){return canvas.measureText(text);}};
   };
   Object.assign(scope,{document:window.document,DOMParser:window.DOMParser,NodeFilter:window.NodeFilter,structuredClone});
   vm.runInContext(readFileSync(new URL('../public/ohmspire/assets/engine/integrity-gate.js',import.meta.url),'utf8'),scope);
   const gate=scope.createSchematicIntegrityGate(scope.reviewPolicy);
   let error;
   chosen=null;
   function* layouts(){
    yield* candidates;
    yield* scope.ohmspireAutoLayout(graph,bank,scope.ohmspireCompile,performance.now()+4500,1500,4,true);
   }
   for(const candidate of layouts()){
    try{await gate.verify(candidate,{graph,layout:candidate.project.layout});chosen=candidate;break;}
    catch(err){error=err;}
   }
   assert.ok(chosen,error?.stack);
   const tampered={...chosen,svg:chosen.svg.replace('DISCH 7','DISCH 6')};
   await assert.rejects(()=>gate.verify(tampered,{graph,layout:chosen.project.layout}),/artwork/);
   const returnWire=chosen.svg.match(/<(?:line|path)[^>]*data-wire="[^"]+"[^>]*>/);
   assert.ok(returnWire,'The circuit must include a drawn wire');
   const detached={...chosen,svg:chosen.svg.replace(returnWire[0], '')};
   await assert.rejects(()=>gate.verify(detached,{graph,layout:chosen.project.layout}));
   window.close();
  }
  const {svg,project}=chosen;
  assert.ok(svg.includes('data-kind="'+type+'"'));
  assert.match(svg,/>DISCH 7<\/text>/);
  const admit=scope.createSchematicGraphAdmission(scope.reviewPolicy.symbols).admit;
  assert.ok(admit(project));
  assert.throws(()=>scope.ohmspireValidateElectricalGraph(JSON.stringify({...graph,components:graph.components.map(p=>p.ref==='UTimer'?{...p,value:'FAKE555'}:p)}),bank));
  const expectedTimer=input.find(p=>p.ref==='UTimer');
  const physicalPinNets=Array.from(project.circuit.nets).flatMap(net=>
   Array.from(net.connections).filter(c=>c.component_ref==='UTimer').map(c=>[c.pin_id, net.name]));
  physicalPinNets.sort((a,b)=>Number(a[0])-Number(b[0]));
  assert.deepEqual(physicalPinNets,expectedTimer.terminals.map((net,index)=>
   [String(index+1),net==='0'?'SCHEMATIC_RETURN':net]));
  const ramp=project.circuit.nets.find(n=>n.name==='RAMP');
  assert.deepEqual(Array.from(ramp.connections.filter(c=>c.component_ref==='UTimer'),c=>c.pin_id),rampPins);
  assert.equal(project.simulation_status,'not_supported');
  let rejected;
  assert.equal(scope.resolveStudioSimulation(graph,text=>{rejected=text;}),null);
  assert.match(rejected,/no supported simulation model for UTimer/);
  const tampered=structuredClone(project);
  tampered.circuit.components.find(p=>p.reference==='UTimer').pins[0].pin_id='8';
  assert.throws(()=>admit(tampered));
  proposal=input.map(p=>p.type==='icm7555'?{...p,mpn:mpn==='NE555P'?'TLC555CP':'NE555P'}:p);
  assert.ok(!(await ask()).graph);
 } finally {globalThis.fetch=original;}
}
