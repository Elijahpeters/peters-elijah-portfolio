'use strict';
// Local-only proving harness, not a Studio UI or product route.
document.getElementById('run').addEventListener('click',async event=>{
 if(!event.isTrusted)return;
 const button=event.currentTarget,out=document.getElementById('status');button.disabled=true;
 let row=null,session;
 try {
  const graph={schema:1,title:'Local AC review',mode:'schematic-only',components:[
   {ref:'V1',type:'vdc',value:'0 V',pins:{P:'IN',N:'0'}},
   {ref:'R1',type:'resistor',value:'1 kΩ',pins:{one:'IN',two:'OUT'}},
   {ref:'C1',type:'capacitor',value:'100 nF',pins:{one:'OUT',two:'0'}},
   {ref:'GND',type:'ground',value:'0 V',pins:{REF:'0'}}]};
  const candidate=ohmspireAutoLayout(graph,ohmspireCompilerSymbols,ohmspireCompile,performance.now()+8000,1500,1)[0];
  if(!candidate)throw Error('Actual compiler did not return a layout');
  const gate=createSchematicIntegrityGate(reviewPolicy);
  row=await gate.verify(candidate,{graph,layout:candidate.project.layout});
  document.getElementById('schematic').replaceChildren(row.root.cloneNode(true));
  session=createOhmspireAcSession({gate,current:()=>row,bank:reviewPolicy.symbols});
  const {approval}=await session.propose({mode:'ac',sweep:'dec',startHz:10,stopHz:100000,pointsPerDecade:10,sourceRef:'V1',magnitudeV:1,phaseDeg:37,inputNet:'IN',outputNet:'OUT'});
  // The click is explicit approval of this fixed documented test, not a product workflow.
  await session.approve(approval);
  const result=await session.run(()=>new Worker('engine/ac-worker.js'));
  let maxError=0;
  for(const x of result.data){const w=2*Math.PI*x.frequencyHz*1e-4,den=1+w*w;
    maxError=Math.max(maxError,Math.hypot(x.transferReal-1/den,x.transferImag+w/den));}
  if(maxError>2e-8||result.data.length!==41)throw Error('Independent analytic comparison failed');
  const exported=JSON.parse(await session.exportResult('json'));
  if(exported.approval.digest!==approval.digest)throw Error('Export binding failed');
  session.invalidate();let stale=false;
  try{await session.exportResult('csv');}catch{stale=true;}
  if(!stale)throw Error('Stale export accepted');
  out.textContent=JSON.stringify({status:'PASS_LOCAL_SMOKE',samples:result.data.length,maxError,revision:row.revision,
    schematicEvidence:row.evidence,approval:approval.digest,staleExportRejected:stale},null,2);
 }catch(error){out.textContent='FAIL: '+error.message;}
 finally{session?.invalidate();button.disabled=false;}
});
