// Uses the existing AC pilot's exact acceptance callback before any operation.
// The caller must supply the trusted acceptance function, not a provider reply.
// Estimates from finite frequency samples; never a qualified bandwidth or margin.
const insist=(x,m)=>{if(!x)throw Error(m);};
const finite=Number.isFinite;
export async function frequencyMetrics(request,raw,bank,accept,spec){
  insist(typeof accept==='function','Missing trusted AC verifier');
  const r=await accept(request,raw,bank);
  insist(r?.status==='DESCRIPTIVE_ONLY'&&r.performanceVerdict==='NOT_TESTED'&&Array.isArray(r.data)&&r.data.length>=3&&r.data.length<=301,'Invalid accepted AC trace');
  const data=r.data;
  let old=0;
  for(const d of data){
    insist(finite(d.frequencyHz)&&d.frequencyHz>old&&finite(d.gainDb)&&finite(d.phaseDeg)&&d.phaseDeg>=-180&&d.phaseDeg<=180,'Undefined phase/gain or invalid frequency');old=d.frequencyHz;
  }
  const result={status:'DESCRIPTIVE_ONLY',performanceVerdict:'NOT_TESTED',approvalDigest:r.approval.digest,sourceTableHash:r.tableHash};
  if(spec?.kind==='lowpass3dB'){
    insist(Object.keys(spec).length===2&&finite(spec.referenceGainDb),'Explicit low-frequency reference gain dB required');
    const level=spec.referenceGainDb-10*Math.log10(2);
    // Only a monotone sampled lowpass trace with one bracket. Arbitrary
    // multi-band or peaking responses require an explicit different method.
    insist(data[0].gainDb>level&&data.at(-1).gainDb<level&&data.every((x,i)=>!i||x.gainDb<=data[i-1].gainDb+1e-9),'No unique monotone sampled -3 dB bracket');
    const index=data.findIndex(x=>x.gainDb<=level);
    const a=data[index-1],b=data[index];
    insist(b.gainDb<a.gainDb,'Flat crossing');
    const frac=(level-a.gainDb)/(b.gainDb-a.gainDb);
    const hz=Math.exp(Math.log(a.frequencyHz)+frac*Math.log(b.frequencyHz/a.frequencyHz));
    return {...result,kind:spec.kind,unit:'Hz',value:hz,referenceGainDb:spec.referenceGainDb,thresholdDb:level,observedBracketHz:[a.frequencyHz,b.frequencyHz],
      method:'log-frequency interpolation in sampled dB curve; bracket is not a certified uncertainty interval'};
  }
  if(spec?.kind==='groupDelay'){
    insist(Object.keys(spec).length===1,'Unknown group-delay options');
    let previous=data[0].phaseDeg*Math.PI/180;
    const unwrapped=[previous];
    for(const d of data.slice(1)){
      const angle=d.phaseDeg*Math.PI/180;
      let delta=angle-previous;
      delta-=2*Math.PI*Math.round(delta/(2*Math.PI));
      // Don't make an estimate from samples near the ambiguous wrap branch.
      // This check cannot establish absence of undersampled whole rotations.
      insist(Math.abs(delta)<Math.PI/2,'Ambiguous or sparsely sampled phase step');
      unwrapped.push(unwrapped.at(-1)+delta);previous=angle;
    }
    const segments=data.slice(1).map((b,i)=>({
      fromHz:data[i].frequencyHz,toHz:b.frequencyHz,
      frequencyHz:Math.sqrt(data[i].frequencyHz*b.frequencyHz),
      delayS:-(unwrapped[i+1]-unwrapped[i])/(2*Math.PI*(b.frequencyHz-data[i].frequencyHz))
    }));
    insist(segments.every(x=>finite(x.delayS)),'Nonfinite delay');
    return {...result,kind:spec.kind,unit:'s',segments,method:'negative finite phase slope between observed frequency samples; not a pointwise uncertainty-qualified delay'};
  }
  throw Error('Unsupported frequency measurement; phase margin, gain margin and other responses not qualified');
}
