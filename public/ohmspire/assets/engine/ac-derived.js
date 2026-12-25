'use strict';
// Derived display-only estimates from a verified AC receipt. This does not
// qualify group delay, cutoff, gain margin or any mandatory performance target.
(() => {
 const ac=globalThis.ohmspireAC;
 const check=(x,m)=>{if(!x)throw Error(m);};
 function phaseDelta(a,b){
  if(a.magnitude<1e-12||b.magnitude<1e-12)return null;
  const re=a.transferReal*b.transferReal+a.transferImag*b.transferImag;
  const im=a.transferReal*b.transferImag-a.transferImag*b.transferReal;
  const d=Math.atan2(im,re);
  // Even small sample increments can hide whole rotations; never certify.
  return Math.abs(d)<Math.PI/2?d:null;
 }
 async function derive(request,receipt,bank,options){
  request=structuredClone(request);receipt=structuredClone(receipt);options=structuredClone(options);
  check(options&&Object.keys(options).length===1&&typeof options.referenceGainDb==='number'&&Number.isFinite(options.referenceGainDb)&&Math.abs(options.referenceGainDb)<=300,'Explicit reference gain required');
  const verified=await ac.accept(request,receipt,bank),rows=verified.data;
  const samples=rows.map((b,i)=>{
   let groupDelaySecondsEstimate=null;
   if(i>0&&i<rows.length-1){
    const a=rows[i-1],c=rows[i+1],d1=phaseDelta(a,b),d2=phaseDelta(b,c);
    const h1=b.frequencyHz-a.frequencyHz,h2=c.frequencyHz-b.frequencyHz;
    if(d1!==null&&d2!==null){
     const derivative=(h2/(h1+h2))*(d1/h1)+(h1/(h1+h2))*(d2/h2);
     groupDelaySecondsEstimate=-derivative/(2*Math.PI);
     check(Number.isFinite(groupDelaySecondsEstimate),'Invalid group delay estimate');
    }
   }
   return {frequencyHz:b.frequencyHz,groupDelaySecondsEstimate};
  });
  const thresholdDb=options.referenceGainDb-10*Math.log10(2),crossings=[],contacts=[];
  for(let i=0;i<rows.length;i++)if(rows[i].gainDb===thresholdDb)contacts.push({frequencyHz:rows[i].frequencyHz,kind:'SAMPLE_CONTACT'});
  for(let i=1;i<rows.length;i++){
   const a=rows[i-1],b=rows[i];
   if(a.gainDb===null||b.gainDb===null)continue;
   const x=a.gainDb-thresholdDb,y=b.gainDb-thresholdDb;
   // Exact equality is reported separately as contact, not a crossing.
   if((x>0&&y<0)||(x<0&&y>0)){
    const f=x/(x-y),estimate=verified.approval.analysis.sweep==='lin'?a.frequencyHz+f*(b.frequencyHz-a.frequencyHz):Math.exp(Math.log(a.frequencyHz)+f*(Math.log(b.frequencyHz)-Math.log(a.frequencyHz)));
    crossings.push({lowerHz:a.frequencyHz,upperHz:b.frequencyHz,interpolatedHz:estimate,direction:x>0?'falling':'rising'});
   }
  }
  const body={format:'ohmspire-ac-derived-v1',approvalDigest:verified.approval.digest,tableHash:verified.tableHash,options:{referenceGainDb:options.referenceGainDb},
   thresholdDb,samples,crossings,contacts,status:'SAMPLED_ESTIMATES_ONLY',performanceVerdict:'NOT_TESTED'};
  return {...body,digest:await ac.digest(ac.stable(body))};
 }
 async function accept(request,receipt,bank,result){
  result=structuredClone(result);
  const expected=await derive(request,receipt,bank,result?.options);
  check(ac.stable(result)===ac.stable(expected),'Altered AC-derived evidence');return expected;
 }
 globalThis.ohmspireAcDerived=Object.freeze({derive,accept});
})();
